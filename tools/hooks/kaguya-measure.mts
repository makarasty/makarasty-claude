// kaguya-measure.mts - measures the Kaguya trigger (kaguya-trigger.mts) on real turns, so its rule is numbers, not taste.
//
//   node kaguya-measure.mts sample <dir> [--days 21]   real turns and short prompts from ~/.claude/projects into
//                                                       <dir>/turns.jsonl and <dir>/prompts.jsonl, by language
//   node kaguya-measure.mts classify <dir>              the small model's answer for each ('ask' turns, every prompt):
//                                                       headless haiku with the shipped system text, 6 at a time
//   node kaguya-measure.mts score <dir>                 with <dir>/labels.jsonl ({id, claim|doubt: true|false}, written
//                                                       blind by a judge that never sees the signals): precision and
//                                                       recall per language, false triggers on the negatives
//
// The rows hold text from the person's chats: <dir> belongs in a git-ignored folder, never in the repo.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { entries, type Entry } from './kaguya.mts'
import { DONE_SYSTEM, DOUBT_MAX, DOUBT_SYSTEM, decide, fresh, lastPart, noteCall, weighty, yes } from './kaguya-trigger.mts'
import { fieldsOf } from './narrow.mts'

const lang = (s: string): 'uk' | 'ru' | 'en' | 'other' => (/[іїєґІЇЄҐ]/u.test(s) ? 'uk' : /[а-яё]/iu.test(s) ? 'ru' : /^[\x20-\x7e\s«»—–’“”…]*$/u.test(s) && /[a-z]{3}/iu.test(s) ? 'en' : 'other')
const toolOf = (e: Entry): { tool: string; input: Record<string, unknown> } => {
  const i = e.text.indexOf(' ')
  let input: Record<string, unknown> = {}
  try { input = fieldsOf(JSON.parse(e.text.slice(i + 1))) } catch { /* cut */ }
  return { tool: i < 0 ? e.text : e.text.slice(0, i), input }
}
type Turn = { id: string; lang: string; asked: string; last: string; weight: ReturnType<typeof fresh>; decision: string }
type Prompt = { id: string; lang: string; text: string }
// The rows are this script's own files (writeRows), so an object row is taken as the shape it wrote.
const readRows = <T,>(f: string): T[] => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l): unknown => JSON.parse(l)).filter((v): v is T => typeof v === 'object' && v !== null) : [])
const writeRows = (f: string, rows: readonly unknown[]): void => { writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n') }

function sample(dir: string, days: number): void {
  const root = join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'projects')
  const since = Date.now() - days * 86400e3
  const turns: Turn[] = [], prompts: Prompt[] = []
  for (const p of readdirSync(root)) {
    let files: string[] = []
    try { files = readdirSync(join(root, p)).filter((f) => f.endsWith('.jsonl')) } catch { continue }
    for (const f of files) {
      const path = join(root, p, f)
      if (statSync(path).mtimeMs < since || statSync(path).size > 40e6) continue
      const all = entries(readFileSync(path, 'utf8').split('\n'))
      const owners = all.map((e, i) => (e.kind === 'owner' ? i : -1)).filter((i) => i >= 0)
      for (const [k, start] of owners.entries()) {
        const end = owners[k + 1] ?? all.length
        const e = all[start]
        if (e === undefined) continue
        // a side session's brief is a long first prompt: a turn, but no doubt
        if (e.text.length <= DOUBT_MAX && k > 0) prompts.push({ id: `${f.slice(0, 8)}-${e.uuid.slice(0, 8)}`, lang: lang(e.text), text: e.text })
        const w = fresh()
        for (const t of all.slice(start + 1, end)) if (t.kind === 'tool') { const { tool, input } = toolOf(t); noteCall(w, tool, input) }
        const last = all.slice(start + 1, end).filter((t) => t.kind === 'text').at(-1)?.text ?? ''
        if (last === '') continue
        turns.push({ id: `${f.slice(0, 8)}-${e.uuid.slice(0, 8)}`, lang: lang(`${e.text.slice(0, 400)} ${last.slice(0, 400)}`), asked: e.text.slice(0, 600), last: lastPart(last), weight: w, decision: decide(w) })
      }
    }
  }
  mkdirSync(dir, { recursive: true })
  writeRows(join(dir, 'turns.jsonl'), turns)
  writeRows(join(dir, 'prompts.jsonl'), prompts)
  const count = (rows: { lang: string }[]) => Object.fromEntries(['ru', 'uk', 'en', 'other'].map((l) => [l, rows.filter((r) => r.lang === l).length]))
  console.log(JSON.stringify({ turns: count(turns), weighty: count(turns.filter((t) => weighty(t.weight))), decisions: Object.fromEntries(['judge', 'ask', 'skip'].map((d) => [d, turns.filter((t) => t.decision === d).length])), prompts: count(prompts) }))
}

// One headless haiku answer with the shipped system text; --safe-mode keeps the person's plugins out.
function ask(system: string, text: string): Promise<boolean | undefined> {
  return new Promise((res) => {
    const exe = process.env['CLAUDE_CODE_EXECPATH'] ?? 'claude'
    const p = spawn(exe, ['-p', '--model', 'haiku', '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--system-prompt', system, '--output-format', 'json'], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.on('close', () => { try { const r = fieldsOf(JSON.parse(out))['result']; res(yes(typeof r === 'string' ? r : '')) } catch { res(undefined) } })
    p.stdin.end(text)
  })
}
async function classify(dir: string): Promise<void> {
  const jobs: { id: string; kind: 'done' | 'doubt'; text: string }[] = [
    ...readRows<{ id: string; text: string }>(join(dir, 'pick-prompts.jsonl')).map((p) => ({ id: p.id, kind: 'doubt' as const, text: p.text })),
    ...readRows<{ id: string; last: string }>(join(dir, 'pick-turns.jsonl')).map((t) => ({ id: t.id, kind: 'done' as const, text: t.last })),
  ]
  const out: { id: string; kind: string; yes: boolean | undefined; ms: number }[] = []
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++]
      if (j === undefined) break
      const t0 = Date.now()
      out.push({ id: j.id, kind: j.kind, yes: await ask(j.kind === 'done' ? DONE_SYSTEM : DOUBT_SYSTEM, j.text), ms: Date.now() - t0 })
    }
  }))
  writeRows(join(dir, 'classified.jsonl'), out)
  console.log(`classified ${out.length}, no answer ${out.filter((o) => o.yes === undefined).length}`)
}

function score(dir: string): void {
  const labels = new Map(readRows<{ id: string; claim?: boolean; doubt?: boolean }>(join(dir, 'labels.jsonl')).map((l) => [l.id, l]))
  const cls = new Map(readRows<{ id: string; kind: string; yes?: boolean }>(join(dir, 'classified.jsonl')).map((c) => [`${c.kind}:${c.id}`, c.yes]))
  const turns = readRows<Turn>(join(dir, 'pick-turns.jsonl')), prompts = readRows<Prompt>(join(dir, 'pick-prompts.jsonl'))
  const pr = (rows: { truth: boolean; fired: boolean }[]) => {
    const tp = rows.filter((r) => r.truth && r.fired).length, fp = rows.filter((r) => !r.truth && r.fired).length, fn = rows.filter((r) => r.truth && !r.fired).length, neg = rows.filter((r) => !r.truth).length
    return { n: rows.length, pos: tp + fn, neg, tp, fp, fn, precision: tp + fp ? +(tp / (tp + fp)).toFixed(2) : null, recall: tp + fn ? +(tp / (tp + fn)).toFixed(2) : null, falseTriggerRate: neg ? +(fp / neg).toFixed(3) : null }
  }
  const out: Record<string, unknown> = {}
  for (const l of ['all', 'ru', 'uk', 'en']) {
    const ts = turns.filter((t) => (l === 'all' || t.lang === l) && labels.get(t.id)?.claim !== undefined)
    // truth: work that matters and a message that hands it over as finished
    // the shipped rule: work that matters, and the small model reads the last message as a hand-over
    const rows = ts.filter((t) => weighty(t.weight)).map((t) => ({ truth: labels.get(t.id)?.claim === true, fired: decide(t.weight) === 'ask' && cls.get(`done:${t.id}`) === true }))
    const words = rows
    // the rejected rule, for the record: a hand-over act (end-of-turn box, push, send) alone
    const acts = ts.filter((t) => weighty(t.weight) && (t.weight.wrapped || t.weight.pushed || t.weight.sent)).map((t) => ({ truth: labels.get(t.id)?.claim === true, fired: true }))
    const ps = prompts.filter((p) => (l === 'all' || p.lang === l) && labels.get(p.id)?.doubt !== undefined).map((p) => ({ truth: labels.get(p.id)?.doubt === true, fired: cls.get(`doubt:${p.id}`) === true }))
    out[l] = { trigger: pr(rows), byAct: pr(acts), bySmallModel: pr(words), doubt: pr(ps) }
  }
  console.log(JSON.stringify(out, null, 1))
}

const [cmd, dir = '', ...rest] = process.argv.slice(2)
const days = Number(rest[rest.indexOf('--days') + 1]) || 21
if (cmd === 'sample') sample(dir, days)
else if (cmd === 'classify') await classify(dir)
else if (cmd === 'score') score(dir)
else console.error('usage: kaguya-measure.mts sample|classify|score <dir>')
