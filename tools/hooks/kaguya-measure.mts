// kaguya-measure.mts - measures the Kaguya trigger (kaguya-trigger.mts) on real turns, so its rule is numbers, not taste.
//
//   node kaguya-measure.mts sample <dir> [--days 21] [--per 100]
//        every turn end of ~/.claude/projects (main chains) with its facts; picks per language (RU, UK, EN) 60 % that
//        pass the structural gate and 40 % that do not; writes turns.jsonl, pick-turns.jsonl and blind-turns-<lang>.jsonl
//        (what a grader sees: the person's prompt, the final message, the recap; no facts, no gate)
//   node kaguya-measure.mts classify <dir>   the Haiku label of every picked turn (and DOUBT/COMPLAINT/OTHER of every
//        row of pick-prompts.jsonl) with the shipped system text: headless haiku, 6 at a time
//   node kaguya-measure.mts score <dir>      with labels-*.jsonl ({id, label} from blind graders, two files per set):
//        precision, recall and false triggers of gate + label, per language, against the graders' agreed labels
//
// The rows hold text from the person's chats: <dir> belongs in a git-ignored folder, never in the repo.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { entries, type Entry } from './kaguya-dossier.mts'
import { DOUBT_MODEL, DOUBT_SYSTEM, JUDGED, LABEL_MODEL, LABEL_SYSTEM, freshTurn, gate, labelPrompt, noteCall, parseDoubt, parseLabel, type Turn } from './kaguya-trigger.mts'
import { fieldsOf } from './narrow.mts'

const lang = (s: string): 'uk' | 'ru' | 'en' | 'other' => (/[іїєґІЇЄҐ]/u.test(s) ? 'uk' : /[а-яё]/iu.test(s) ? 'ru' : /[a-z]{3}/iu.test(s) && !/[^\t\n\r -~«»—–’‘“”…•→✓✗·]/u.test(s) ? 'en' : 'other')
const toolOf = (e: Entry): { tool: string; input: Record<string, unknown> } => {
  const i = e.text.indexOf(' ')
  let input: Record<string, unknown> = {}
  try { input = fieldsOf(JSON.parse(e.text.slice(i + 1))) } catch { /* cut */ }
  return { tool: i < 0 ? e.text : e.text.slice(0, i), input }
}
type Row = { id: string; lang: string; asked: string; final: string; facts: Turn; eligible: boolean; cls: string; why: string }
// The rows are this script's own files (writeRows), so an object row is taken as the shape it wrote.
const readRows = <T,>(f: string): T[] => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l): unknown => JSON.parse(l)).filter((v): v is T => typeof v === 'object' && v !== null) : [])
const writeRows = (f: string, rows: readonly unknown[]): void => { writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n') }
const h = (s: string): string => createHash('sha1').update(s).digest('hex')

function sample(dir: string, days: number, per: number): void {
  const root = join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'projects')
  const since = Date.now() - days * 86400e3
  const rows: Row[] = []
  for (const p of readdirSync(root)) {
    let files: string[] = []
    try { files = readdirSync(join(root, p)).filter((f) => f.endsWith('.jsonl')) } catch { continue }
    for (const f of files) {
      const path = join(root, p, f)
      if (statSync(path).mtimeMs < since || statSync(path).size > 40e6) continue
      const all = entries(readFileSync(path, 'utf8').split('\n'))
      // a turn starts at every user message that is not a tool result: the person's, or the app's own (a wake, a peer)
      const starts = all.map((e, i) => (e.kind === 'owner' || e.kind === 'start' ? i : -1)).filter((i) => i >= 0)
      let asked = ''
      for (const [k, s] of starts.entries()) {
        const e = all[s]
        if (e === undefined) continue
        if (e.kind === 'owner') asked = e.text
        const body = all.slice(s + 1, starts[k + 1] ?? all.length)
        const t = freshTurn()
        t.machine = e.kind === 'start'
        for (const x of body) if (x.kind === 'tool') { const { tool, input } = toolOf(x); noteCall(t, tool, input) }
        const final = body.filter((x) => x.kind === 'text').at(-1)?.text ?? ''
        if (final.trim() === '' || asked === '') continue
        const g = gate(t)
        rows.push({ id: `${f.slice(0, 8)}-${e.uuid.slice(0, 8)}`, lang: lang(final.slice(0, 1500)), asked: asked.slice(0, 600), final: final.slice(0, 2000) + (final.length > 5000 ? '\n…\n' : '') + (final.length > 2000 ? final.slice(Math.max(2000, final.length - 3000)) : ''), facts: t, eligible: g.eligible, cls: g.cls, why: g.why })
      }
    }
  }
  mkdirSync(dir, { recursive: true })
  writeRows(join(dir, 'turns.jsonl'), rows)
  // one row per final text (cloned chats repeat turns), a stable shuffle by id
  const seen = new Set<string>()
  const uniq = rows.filter((r) => { const k = h(r.final.slice(0, 400)); if (seen.has(k)) return false; seen.add(k); return true }).sort((a, b) => h(a.id).localeCompare(h(b.id)))
  const pick: Row[] = []
  for (const l of ['ru', 'uk', 'en']) {
    const ofLang = uniq.filter((r) => r.lang === l)
    const yes = Math.round(per * 0.6)
    pick.push(...ofLang.filter((r) => r.eligible).slice(0, yes), ...ofLang.filter((r) => !r.eligible).slice(0, per - yes))
  }
  writeRows(join(dir, 'pick-turns.jsonl'), pick)
  for (const l of ['ru', 'uk', 'en']) writeRows(join(dir, `blind-turns-${l}.jsonl`), pick.filter((r) => r.lang === l).sort((a, b) => h(`b${a.id}`).localeCompare(h(`b${b.id}`))).map((r) => ({ id: r.id, asked: r.asked, final: r.final, recap: r.facts.recap })))
  const count = (a: Row[]) => Object.fromEntries(['ru', 'uk', 'en', 'other'].map((l) => [l, a.filter((r) => r.lang === l).length]))
  console.log(JSON.stringify({ turns: count(rows), eligible: count(rows.filter((r) => r.eligible)), picked: count(pick), pickedEligible: count(pick.filter((r) => r.eligible)) }))
}

// One headless haiku answer with the shipped system text; --safe-mode keeps the person's plugins out.
function ask(model: string, system: string, text: string): Promise<string> {
  return new Promise((res) => {
    const exe = process.env['CLAUDE_CODE_EXECPATH'] ?? 'claude'
    const p = spawn(exe, ['-p', '--model', model, '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--system-prompt', system, '--output-format', 'json'], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.on('close', () => { try { const r = fieldsOf(JSON.parse(out))['result']; res(typeof r === 'string' ? r : '') } catch { res('') } })
    p.stdin.end(text)
  })
}
async function classify(dir: string): Promise<void> {
  const jobs: { id: string; kind: 'turn' | 'doubt'; system: string; text: string }[] = [
    ...readRows<Row>(join(dir, 'pick-turns.jsonl')).map((r) => ({ id: r.id, kind: 'turn' as const, system: LABEL_SYSTEM, text: labelPrompt(r.facts, r.asked, r.final) })),
    ...readRows<{ id: string; text: string }>(join(dir, 'pick-prompts.jsonl')).map((p) => ({ id: p.id, kind: 'doubt' as const, system: DOUBT_SYSTEM, text: p.text })),
  ]
  const out: { id: string; kind: string; label: string | undefined; ms: number }[] = []
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++]
      if (j === undefined) break
      const t0 = Date.now()
      const reply = await ask(j.kind === 'turn' ? (process.env['KAGUYA_LABEL_MODEL'] ?? LABEL_MODEL) : (process.env['KAGUYA_DOUBT_MODEL'] ?? DOUBT_MODEL), j.system, j.text)
      out.push({ id: j.id, kind: j.kind, label: j.kind === 'turn' ? parseLabel(reply) : parseDoubt(reply), ms: Date.now() - t0 })
    }
  }))
  writeRows(join(dir, 'classified.jsonl'), out)
  console.log(`classified ${out.length}, no label ${out.filter((o) => o.label === undefined).length}`)
}

function score(dir: string): void {
  // two graders per set: labels-<set>-g1.jsonl and -g2.jsonl; truth only where they agree on judged-or-not
  const graders = readdirSync(dir).filter((f) => /^labels-turns-\w+-g[12]\.jsonl$/u.test(f))
  const votes = new Map<string, string[]>()
  for (const f of graders) for (const l of readRows<{ id: string; label: string }>(join(dir, f))) votes.set(l.id, [...(votes.get(l.id) ?? []), l.label])
  const judged = (l: string | undefined): boolean => l !== undefined && [...JUDGED].some((j) => j === l)
  const cls = new Map(readRows<{ id: string; kind: string; label?: string }>(join(dir, 'classified.jsonl')).filter((c) => c.kind === 'turn').map((c) => [c.id, c.label]))
  const rows = readRows<Row>(join(dir, 'pick-turns.jsonl'))
  const agreeAll = [...votes.values()].filter((v) => v.length === 2)
  const out: Record<string, unknown> = { graders: graders.length, agreementJudged: +(agreeAll.filter((v) => judged(v[0]) === judged(v[1])).length / Math.max(1, agreeAll.length)).toFixed(3), agreementLabel: +(agreeAll.filter((v) => v[0] === v[1]).length / Math.max(1, agreeAll.length)).toFixed(3) }
  for (const l of ['all', 'ru', 'uk', 'en']) {
    const rs = rows.filter((r) => (l === 'all' || r.lang === l)).map((r) => ({ r, v: votes.get(r.id) ?? [] })).filter((x) => x.v.length === 2 && judged(x.v[0]) === judged(x.v[1]))
    const pr = (fired: (r: Row) => boolean) => {
      const tp = rs.filter((x) => judged(x.v[0]) && fired(x.r)).length, fp = rs.filter((x) => !judged(x.v[0]) && fired(x.r)).length
      const fn = rs.filter((x) => judged(x.v[0]) && !fired(x.r)).length, neg = rs.filter((x) => !judged(x.v[0])).length
      return { n: rs.length, pos: tp + fn, neg, tp, fp, fn, precision: tp + fp ? +(tp / (tp + fp)).toFixed(3) : null, recall: tp + fn ? +(tp / (tp + fn)).toFixed(3) : null, falseTriggerRate: neg ? +(fp / neg).toFixed(3) : null }
    }
    // the gate's structural negatives: what a grader still called a hand-over among them is recall the gate costs
    out[l] = { gateAndLabel: pr((r) => r.eligible && judged(cls.get(r.id))), labelAlone: pr((r) => judged(cls.get(r.id))), gateAlone: pr((r) => r.eligible) }
  }
  const pv = new Map(readRows<{ id: string; doubt?: boolean }>(join(dir, 'labels-prompts.jsonl')).map((x) => [x.id, x.doubt]))
  const dc = readRows<{ id: string; kind: string; label?: string }>(join(dir, 'classified.jsonl')).filter((c) => c.kind === 'doubt' && pv.get(c.id) !== undefined)
  const tp = dc.filter((c) => pv.get(c.id) === true && c.label === 'DOUBT').length, fp = dc.filter((c) => pv.get(c.id) === false && c.label === 'DOUBT').length
  const fn = dc.filter((c) => pv.get(c.id) === true && c.label !== 'DOUBT').length, neg = dc.filter((c) => pv.get(c.id) === false).length
  out['doubt'] = { n: dc.length, tp, fp, fn, neg, precision: tp + fp ? +(tp / (tp + fp)).toFixed(3) : null, recall: tp + fn ? +(tp / (tp + fn)).toFixed(3) : null, complaintsAmongNegatives: dc.filter((c) => pv.get(c.id) === false && c.label === 'COMPLAINT').length }
  console.log(JSON.stringify(out, null, 1))
}

const [cmd, dir = '', ...rest] = process.argv.slice(2)
const opt = (k: string, d: number): number => { const i = rest.indexOf(k); return i >= 0 ? Number(rest[i + 1]) || d : d }
if (cmd === 'sample') sample(dir, opt('--days', 21), opt('--per', 100))
else if (cmd === 'classify') await classify(dir)
else if (cmd === 'score') score(dir)
else console.error('usage: kaguya-measure.mts sample|classify|score <dir>')
