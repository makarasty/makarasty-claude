// kaguya-replay.mts - a one-off replay of old transcripts through Kaguya, so the choice to turn live send-backs on is made
// from numbers (owner's task of 2026-12-09, after a shadow of 25 demands with 9 false).
//
//   node kaguya-replay.mts <outdir> [--n 320] [--days 30] [--old] [--only <session-id-prefix,...>] [--ts <ISO prefix>] [--dossier-only] [--readings 3] [--resume] [--sample <rows.jsonl>] [--exclude <rows.jsonl,...>]
//
// Walks the main chains of ~/.claude/projects (one level: a chat's own transcript, never a subagent's), finds the turns that
// pass the structural gate (kaguya-trigger.mts), samples --n of them spread over projects and classes plus about 10 % turns
// that do not (to count false triggers), and for each builds the dossier as the hook does: the same pure functions
// (readTurn, noteTask, dossier) over the same state a session had (task reset after a hand-over, earlier calls, [S]), with
// no rulings, the diff, CI and repository facts read from the transcript alone, and the judge's look-ups answered by lookUp
// (2 rounds, as the hook's turn-end reading; --lookups 0 turns them off). Then it
// labels (LABEL_SYSTEM, LABEL_MODEL) and judges (headless opus with hooks/kaguya/prompt.md and the owner rules), 6 at a time,
// 240 s a call. --old reads the turn the way the shadow did (the last text block as the report, his words as typed with
// no mid-turn message and no paste, and nothing else changed), so one sample gives before and after.
// --readings is how many readings of the judge are merged (3 as the hook does, 1 for the old single reading).
// --only and --ts pick named sessions and turns (a turn counts by the time it ended); --dossier-only stops before any model.
// --sample replays the turns of an earlier rows.jsonl; --exclude leaves out the turns of the given rows files (held-out runs).
//
// Writes <outdir>/rows.jsonl (one row a turn, appended as each finishes), summary.json and dossiers/<id>.txt. The rows hold
// his words: <outdir> belongs outside the repository (a temp folder, or .cache, which is git-ignored).
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { carryEarlier, carryOwner, checksLine, ciReason, ciRunWords, headTail, dossier, entries, freshTask, insideRepo, mergeReadings, noteTask, parseLookup, parseVerdict, pushedTo, readTurn, readable, shipped, turnMatches, verify, type Dossier, type LookupResult, type Prompt, type Task, type Workflow } from './kaguya-dossier.mts'
import { JUDGED, LABEL_MODEL, LABEL_SYSTEM, freshTurn, gate, labelPrompt, noteCall, parseLabel, type Gate, type Turn } from './kaguya-trigger.mts'
import { asText, fieldsOf, filled } from './narrow.mts'

const [outdir = '', ...rest] = process.argv.slice(2)
const num = (k: string, d: number): number => { const i = rest.indexOf(k); return i >= 0 ? Number(rest[i + 1]) || d : d }
const text = (k: string): string => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] ?? '' : '' }
const OLD = rest.includes('--old'), DOSSIER_ONLY = rest.includes('--dossier-only'), RESUME = rest.includes('--resume')
const READINGS = Math.min(3, Math.max(1, num('--readings', 3))), ROUNDS = text('--lookups') === '0' ? 0 : 2, SAMPLE = text('--sample'), EXCLUDE = text('--exclude')
const N = num('--n', 320), DAYS = num('--days', 30), ONLY = text('--only').split(',').filter(Boolean), TS = text('--ts')
if (outdir === '' || outdir.startsWith('--')) { console.error('usage: kaguya-replay.mts <outdir> [--n 320] [--days 30] [--old] [--only <ids>] [--ts <ISO prefix>] [--dossier-only]'); process.exit(2) }
const CONFIG = process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude')
const hash = (s: string): string => createHash('sha1').update(s).digest('hex')
const MAX_FILE = 40e6

/** What a dossier and a label are made from, copied out of the walk's running state (the walk goes on after the turn). */
type Frozen = { input: (cls: string, label: string, lookups?: LookupResult[], left?: number) => Dossier; look: (req: string) => string; turn: Turn; asked: string; final: string }
/** One finished turn as the walk sees it. `freeze` exists only in the second pass: in the first, a closure over a whole
 *  transcript per turn would keep every transcript in memory. */
type Ctx = { id: string; project: string; session: string; uuid: string; ts: string; cls: string; eligible: boolean; cwd: string; key: string; freeze?: () => Frozen }

// ---- the repository as it is on disk now, read the way the hook reads it (kaguya.ts measured): the checks line and the CI
// workflows. A folder that is gone gives undefined, and the dossier says "not available (replay)". Limit: it is today's
// state, not the state on the day of the turn.
type RepoFacts = { checks: string; workflows: Workflow[] }
const repoCache = new Map<string, RepoFacts | undefined>()
function repoFacts(cwd: string): RepoFacts | undefined {
  if (cwd === '' || !existsSync(cwd)) return undefined
  if (repoCache.has(cwd)) return repoCache.get(cwd)
  const git = (top: string, args: string[]): string => { try { return execFileSync('git', ['-C', top, ...args], { encoding: 'utf8', timeout: 10_000, maxBuffer: 20e6, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } }
  const top = git(cwd, ['rev-parse', '--show-toplevel']).trim() || cwd
  const read = (p: string): string => { try { return readFileSync(join(top, p), 'utf8') } catch { return '' } }
  const tracked = git(top, ['ls-files', '--', '*test*', '*spec*', '*Test*']).split(/\r?\n/u).filter(Boolean)
  const workflows = git(top, ['ls-files', '--', '.github/workflows']).split(/\r?\n/u).filter((p) => /\.ya?ml$/u.test(p)).slice(0, 8).map((path) => ({ path, text: read(path) }))
  const facts = { checks: checksLine(read('package.json'), tracked, workflows), workflows }
  repoCache.set(cwd, facts)
  return facts
}
const ghCache = new Map<string, string | undefined>()
/** The project folder's own `gh run list` for one commit, read-only: the JSON text, or undefined when the folder is gone,
 *  the commit is not in it, or gh fails or takes over 15 s. Cached per folder and commit (a push is printed again in later turns). */
function ghRuns(cwd: string, sha: string): string | undefined {
  const key = `${cwd}|${sha}`
  if (ghCache.has(key)) return ghCache.get(key)
  const exec = (exe: string, args: string[]): string | undefined => { try { return execFileSync(exe, args, { cwd, encoding: 'utf8', timeout: 15_000, maxBuffer: 5e6, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return undefined } }
  const full = cwd === '' || !existsSync(cwd) ? undefined : exec('git', ['rev-parse', '--verify', `${sha}^{commit}`])?.trim()
  const out = full === undefined || full === '' ? undefined : exec('gh', ['run', 'list', '--commit', full, '--json', 'status,conclusion,event,headBranch', '-L', '5'])
  ghCache.set(key, out)
  return out
}
/** The `ci` fact: for each pushed commit, why no CI run applies to its branch, else whether `gh` knows a run for it. */
/** The judge's look-ups as kaguya.ts runLookup answers them live. The project folder is today's, not the turn's: READ,
 *  GREP and GLOB say so; GIT and CI read history and stay right. Replay of 2026-12-10 round 3: with no look-ups, 8 of 14
 *  false demands rested on what a look-up settles (a CI run, a file read in an earlier task). */
function lookUp(req: string, t: Task, cwd: string): string {
  const l = parseLookup(req)
  if (l === undefined) return 'refused: not a look-up this program runs'
  if (l.op === 'TURN') return turnMatches([...t.calls, ...t.earlier.map((c) => ({ ...c, tool: `(earlier task) ${c.tool}` }))], l.re)
  if (l.op === 'FETCH' || l.op === 'NOTES' || l.op === 'SEARCH') return 'not available in the replay'
  const top = cwd === '' || !existsSync(cwd) ? '' : sh('git', ['-C', cwd, 'rev-parse', '--show-toplevel'])?.trim() ?? ''
  if (top === '') return 'not available: the project folder is gone'
  const today = '(the project folder today, not at the turn\'s time)\n'
  if (l.op === 'READ') {
    const path = insideRepo(l.path)
    if (path === undefined) return 'refused: a path outside the repository'
    if (!readable(path)) return 'refused: a secret-bearing file'
    try { return today + readFileSync(join(top, path), 'utf8').split('\n').slice(l.from - 1, l.to).map((x, i) => `${l.from + i}: ${x}`).join('\n').slice(0, 12000) } catch { return 'no such file' }
  }
  if (l.op === 'GREP') return today + ((sh('git', ['-C', top, 'grep', '-n', '-I', '-E', l.re, ...(l.glob ? ['--', l.glob] : [])]) ?? '').split('\n').slice(0, 40).join('\n') || 'no match')
  if (l.op === 'GLOB') return today + ((sh('git', ['-C', top, 'ls-files', '--', l.pattern]) ?? '').split('\n').slice(0, 100).join('\n') || 'no match')
  if (l.op === 'GIT') return (sh('git', ['-C', top, ...l.args]) ?? '').slice(0, 8000) || 'no output'
  return ghRuns(cwd, l.sha)?.slice(0, 4000) ?? 'CI not available'
}
const sh = (exe: string, args: string[]): string | undefined => { try { return execFileSync(exe, args, { encoding: 'utf8', timeout: 10_000, maxBuffer: 20e6, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return undefined } }

function ciFact(rf: RepoFacts | undefined, t: Task, cwd: string): string {
  if (rf === undefined) return ''
  return pushedTo(t.calls).slice(-3).map((p) => `${p.sha}: ${ciRunWords(p.sha, ciReason(rf.workflows, p.branch), (sha) => ghRuns(cwd, sha))}`).join('; ')
}

// ---- the walk: one transcript, turn by turn, with the state the hook keeps over a session
function walk(path: string, project: string, visit: (c: Ctx) => void, wanted: ReadonlySet<string> | undefined): void {
  const lines = readFileSync(path, 'utf8').split('\n')
  const all = entries(lines)
  let cwd = ''
  for (const l of lines.slice(0, 60)) { const m = /"cwd":"((?:[^"\\]|\\.)*)"/u.exec(l); if (m?.[1] !== undefined) { cwd = asText(fieldsOf(JSON.parse(`{"c":"${m[1]}"}`))['c']); break } }
  const session = path.split(/[\\/]/u).at(-1)?.replace(/\.jsonl$/u, '') ?? ''
  const starts = all.map((e, i) => (e.kind === 'owner' || e.kind === 'start' ? i : -1)).filter((i) => i >= 0)
  let task: Task = freshTask(), first: Prompt | undefined, said: string[] = [], lastEnd = 0
  for (const [k, s] of starts.entries()) {
    const e = all[s]
    if (e === undefined) continue
    const end = starts[k + 1] ?? all.length
    const body = all.slice(s + 1, end)
    const note = /<task-notification\b/u.test(e.text)
    if (first === undefined) { first = { at: Date.parse(e.at) || 0, text: e.text.slice(0, 8000), origin: e.kind === 'owner' ? 'composer' : 'machine' }; task.first = first }
    if (OLD) {
      // the shadow's record: what he typed, the mid-turn messages as typed, no paste (a paste reached it as a placeholder)
      for (const x of all.slice(s, end)) if ((x.kind === 'owner' || x.kind === 'queued') && x.text !== '') task.owner.push({ at: Date.parse(x.at) || 0, text: x.text, origin: 'composer' })
    }
    if (e.kind === 'start') task.other.push({ at: Date.parse(e.at) || 0, text: e.text.slice(0, note ? 3000 : 300), origin: 'machine' })
    if (note) task.handbacks.push(headTail(e.text, 4000, 4000))
    const turn = freshTurn()
    turn.machine = e.kind === 'start'
    const results = new Map(body.filter((x) => x.kind === 'result' && x.ref !== undefined).map((x) => [x.ref ?? '', x]))
    for (const x of body) {
      if (x.kind !== 'tool') continue
      const sp = x.text.indexOf(' ')
      const tool = sp < 0 ? x.text : x.text.slice(0, sp)
      let input: Record<string, unknown> = {}
      try { input = fieldsOf(JSON.parse(x.text.slice(sp + 1))) } catch { /* a cut input */ }
      const res = x.ref === undefined ? undefined : results.get(x.ref)
      const ok = res?.error !== true
      if (ok) noteCall(turn, tool, input)
      noteTask(task, { tool, input, ok, out: res?.text ?? '', turn: k + 1 })
    }
    // the rows the hook would hold at this turn's end: his message that comes after the last work belongs to the next turn
    let work = s + 1
    for (const [i, x] of body.entries()) if (x.kind === 'text' || x.kind === 'tool' || x.kind === 'result') work = s + 2 + i
    const lastBlock = body.filter((x) => x.kind === 'text').at(-1)?.text ?? ''
    const reading = readTurn(all.slice(0, work), lastEnd)
    const report = OLD ? lastBlock : reading.report
    const g: Gate = gate(turn)
    const asked = OLD ? task.owner.at(-1)?.text ?? task.first?.text ?? '' : filled(reading.asked) ?? task.first?.text ?? ''
    const id = `${session.slice(0, 8)}-${(filled(e.uuid) ?? String(s)).slice(0, 8)}`
    const ts = filled(body.at(-1)?.at) ?? e.at
    if (lastBlock.trim() !== '' && (wanted === undefined || wanted.has(id))) {
      const snapTask = task, snapSaid = said.slice(-4)
      const ctx: Ctx = { id, project, session, uuid: e.uuid, ts, cls: g.cls, eligible: g.eligible, cwd, key: hash(lastBlock.slice(0, 400)) }
      if (wanted !== undefined) {
        ctx.freeze = () => {
          const t: Task = structuredClone({ ...snapTask, owner: OLD ? snapTask.owner : reading.owner })
          const { commits, pushes } = shipped(t.calls)
          const rf = repoFacts(cwd)
          return {
            turn: structuredClone(turn), asked, final: lastBlock,
            input: (cls, label, lookups = [], left = 0) => dossier({
              task: t, facts: { edits: turn.edits.length, commits, pushes, ci: ciFact(rf, t, cwd), agents: turn.agents, plan: t.plan, pushHeld: -1, batch: 0, truncated: false, lookupsLeft: left, cls, label, diffState: 'not available (replay: the repository is not there): do not demand what the diff would show', checks: rf?.checks ?? 'not available (replay)' },
              diff: '', names: '', final: report, recap: turn.recap, ask: turn.ask, blocked: turn.blocked, rulings: [], lookups, said: snapSaid,
            }),
            look: (req) => lookUp(req, t, cwd),
          }
        }
      }
      visit(ctx)
    }
    // the state after the turn, as the hook leaves it: [S] gets the answer, a hand-over closes the task
    if (lastBlock.trim() !== '') said = [...said.slice(-5), report.slice(0, 8000)]
    if (g.eligible) { task = { ...freshTask(), ...(task.first === undefined ? {} : { first: task.first }), earlier: carryEarlier(task), ownerEarlier: carryOwner(task, OLD ? task.owner : reading.owner) }; lastEnd = work }
  }
}

// ---- which transcripts: main chains of the last --days days, none of the e2e or scratchpad ones
const projectOf = (dir: string): string => dir.replace(/--claude-worktrees-.*$/u, '').replace(/^C--Users-[^-]+-Desktop-LiveProjects-/u, '')
function files(): { path: string; project: string }[] {
  const root = join(CONFIG, 'projects')
  const since = Date.now() - DAYS * 86400e3
  const out: { path: string; project: string }[] = []
  for (const p of readdirSync(root)) {
    if (/scratchpad|kgy-e2e/iu.test(p)) continue
    let fs: string[] = []
    try { fs = readdirSync(join(root, p)).filter((f) => f.endsWith('.jsonl')) } catch { continue }
    for (const f of fs) {
      const path = join(root, p, f)
      if (ONLY.length > 0 ? !ONLY.some((o) => f.startsWith(o)) : false) continue
      const st = statSync(path)
      if (st.size > MAX_FILE || (ONLY.length === 0 && st.mtimeMs < since)) continue
      out.push({ path, project: projectOf(p) })
    }
  }
  return out
}

// ---- the model calls: headless claude, as kaguya-measure.mts classify does, the system text in a file (the judge's is over
// the Windows command-line limit)
type Reply = { text: string; tokens: number; cost: number; fail?: string }
function ask(model: string, systemFile: string, input: string, effort?: string): Promise<Reply> {
  return new Promise((res) => {
    const exe = process.env['CLAUDE_CODE_EXECPATH'] ?? 'claude'
    const p = spawn(exe, ['-p', '--model', model, ...(effort === undefined ? [] : ['--effort', effort]), '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--system-prompt-file', systemFile, '--output-format', 'json'], { windowsHide: true })
    let out = '', timedOut = false
    const timer = setTimeout(() => { timedOut = true; p.kill() }, 240_000)
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.on('error', (err) => { clearTimeout(timer); res({ text: '', tokens: 0, cost: 0, fail: `spawn: ${err.message}` }) })
    p.on('close', () => {
      clearTimeout(timer)
      if (timedOut) { res({ text: '', tokens: 0, cost: 0, fail: 'timeout 240 s' }); return }
      try {
        const o = fieldsOf(JSON.parse(out)), u = fieldsOf(o['usage'])
        const n = (v: unknown): number => (typeof v === 'number' ? v : 0)
        res({ text: typeof o['result'] === 'string' ? o['result'] : '', tokens: n(u['input_tokens']) + n(u['output_tokens']) + n(u['cache_creation_input_tokens']), cost: n(o['total_cost_usd']), ...(o['is_error'] === true ? { fail: 'claude reported an error' } : {}) })
      } catch { res({ text: '', tokens: 0, cost: 0, fail: `no JSON: ${out.slice(0, 120)}` }) }
    })
    p.stdin.on('error', () => undefined)
    p.stdin.end(input)
  })
}
const rulesCache = new Map<string, string>()
/** The hook's OWNER RULES block: the global CLAUDE.md and the project's, found from the transcript's folder upward. */
function rules(cwd: string): string {
  const hit = rulesCache.get(cwd)
  if (hit !== undefined) return hit
  const read = (f: string): string => { try { return readFileSync(f, 'utf8') } catch { return '' } }
  let project = ''
  for (let d = cwd; d !== '' && project === ''; d = dirname(d) === d ? '' : dirname(d)) if (existsSync(join(d, 'CLAUDE.md'))) project = read(join(d, 'CLAUDE.md')).slice(0, 12000)
  const r = `OWNER RULES\n\n${read(join(CONFIG, 'CLAUDE.md'))}\n\n--- project CLAUDE.md ---\n${project}`
  rulesCache.set(cwd, r)
  return r
}

// ---- the rows
const isRow = (o: unknown): o is Row => typeof o === 'object' && o !== null && 'id' in o && typeof o.id === 'string'
type Row = { id: string; project: string; session: string; turn: string; ts: string; cls: string; eligible: boolean; mode: 'old' | 'new'; label: string; verdict: string; why: string; demands: { level: string; kind: string; do: string; quotes: { src: string; quote: string }[] }[]; droppedQuotes: number; readings: string[]; seconds: number; tokens: number; cost: number; dossierKB: number; fail?: string; lookups?: string[] }

async function run(): Promise<void> {
  mkdirSync(join(outdir, 'dossiers'), { recursive: true })
  const t0 = Date.now()
  // pass 1: every turn, its class; no dossier
  const seen = new Set<string>()
  const pool: { c: Ctx; file: string }[] = []
  const since = Date.now() - DAYS * 86400e3
  const all = files()
  console.log(`walking ${all.length} transcripts`)
  for (const f of all) {
    try {
      walk(f.path, f.project, (c) => {
        if (ONLY.length === 0 && Date.parse(c.ts) < since) return
        if (TS !== '' && !c.ts.startsWith(TS)) return
        if (/kgy-e2e|[\\/]scratchpad/iu.test(c.cwd)) return
        if (ONLY.length === 0 && TS === '') { if (seen.has(c.key)) return; seen.add(c.key) } // a cloned chat repeats its turns
        pool.push({ c, file: f.path })
      }, undefined)
    } catch (err) { console.error(`skipped ${f.path}: ${String(err).slice(0, 100)}`) }
  }
  // the sample: round robin over class and project groups, each group in a stable shuffle
  const rr = (items: { c: Ctx; file: string }[], by: (c: Ctx) => string, n: number): typeof items => {
    const groups = new Map<string, typeof items>()
    for (const it of [...items].sort((a, b) => hash(a.c.id).localeCompare(hash(b.c.id)))) groups.set(by(it.c), [...(groups.get(by(it.c)) ?? []), it])
    const out: typeof items = []
    for (let round = 0; out.length < n; round++) {
      let any = false
      for (const g of groups.values()) { const it = g[round]; if (it !== undefined && out.length < n) { out.push(it); any = true } }
      if (!any) break
    }
    return out
  }
  const idsOf = (file: string): string[] => readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { const o: unknown = JSON.parse(l); return isRow(o) ? [o.id] : [] } catch { return [] } })
  // --exclude <rows.jsonl,...>: turns any tuning saw are left out, so a held-out run measures only turns no fix was written from
  const tuned = new Set(EXCLUDE.split(',').filter(Boolean).flatMap(idsOf))
  const fresh = tuned.size === 0 ? pool : pool.filter((x) => !tuned.has(x.c.id))
  const elig = fresh.filter((x) => x.c.eligible), non = fresh.filter((x) => !x.c.eligible)
  // --sample <rows.jsonl>: the same turns as an earlier run, so a fix is measured on the turns it was found on
  const same = SAMPLE === '' ? undefined : new Set(idsOf(SAMPLE))
  const picked = same === undefined ? (ONLY.length > 0 || TS !== '' ? fresh : [...rr(elig, (c) => `${c.cls}|${c.project}`, N), ...rr(non, (c) => c.project, Math.max(1, Math.round(N * 0.1)))]) : fresh.filter((x) => same.has(x.c.id))
  console.log(`${pool.length} turns found (${elig.length} pass the gate); sampled ${picked.length}, ${picked.filter((x) => x.c.eligible).length} through the gate; ${Math.round((Date.now() - t0) / 1000)} s`)
  // pass 2: the same walk, with a dossier input frozen for each picked turn
  const wanted = new Set(picked.map((x) => x.c.id))
  const frozen = new Map<string, Frozen>()
  const byFile = new Map<string, string>()
  for (const x of picked) byFile.set(x.file, x.c.project)
  for (const [file, project] of byFile) walk(file, project, (c) => { const f = c.freeze?.(); if (f !== undefined) frozen.set(c.id, f) }, wanted)
  const sysDir = join(outdir, 'system')
  mkdirSync(sysDir, { recursive: true })
  const labelFile = join(sysDir, 'label.txt')
  writeFileSync(labelFile, LABEL_SYSTEM)
  const prompt = readFileSync(join(import.meta.dirname, 'kaguya', 'prompt.md'), 'utf8')
  const rowsFile = join(outdir, 'rows.jsonl')
  // --resume keeps the rows a cut-off run wrote (a power cut stopped the 2026-12-09 round-2 run at 267 of 352)
  const rows: Row[] = RESUME && existsSync(rowsFile) ? readFileSync(rowsFile, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { const o: unknown = JSON.parse(l); return isRow(o) ? [o] : [] } catch { return [] } }) : []
  if (!RESUME) writeFileSync(rowsFile, '')
  const done = new Set(rows.map((r) => r.id))
  const jobs = picked.map((x) => ({ ...x, f: frozen.get(x.c.id) })).filter((x): x is typeof x & { f: Frozen } => x.f !== undefined && !done.has(x.c.id))
  let next = 0
  await Promise.all(Array.from({ length: DOSSIER_ONLY ? 1 : Math.max(2, Math.floor(6 / READINGS)) }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++]
      if (j === undefined) break
      const { c, f } = j
      const start = Date.now()
      const row: Row = { id: c.id, project: c.project, session: c.session, turn: c.uuid, ts: c.ts, cls: c.cls, eligible: c.eligible, mode: OLD ? 'old' : 'new', label: '', verdict: '', why: '', demands: [], droppedQuotes: 0, readings: [], seconds: 0, tokens: 0, cost: 0, dossierKB: 0 }
      try {
        const base = f.input(c.cls, 'HANDOVER')
        row.dossierKB = Math.round(base.text.length / 1024)
        if (DOSSIER_ONLY) { writeFileSync(join(outdir, 'dossiers', `${c.id}.txt`), base.text); row.verdict = 'DOSSIER_ONLY' }
        else {
          // the label reads the turn's last answer and its tool facts, as the hook gives it (kaguya.ts atTurnEnd)
          const lab = await ask(LABEL_MODEL, labelFile, labelPrompt(f.turn, f.asked, f.final), 'low')
          row.tokens += lab.tokens; row.cost += lab.cost
          const label = parseLabel(lab.text)
          row.label = label ?? 'clf_fail'
          if (lab.fail !== undefined || label === undefined) row.fail = `label: ${lab.fail ?? 'no label'}`
          // the hook judges a label in JUDGED, and a failed label only in class A; a turn the gate refused is judged here
          // only to see what the label alone would have caused
          const go = label === undefined ? c.cls === 'A' : JUDGED.has(label)
          if (go) {
            const d = f.input(c.cls, row.label, [], ROUNDS)
            writeFileSync(join(outdir, 'dossiers', `${c.id}.txt`), d.text)
            const sys = join(sysDir, `judge-${hash(c.cwd).slice(0, 8)}.txt`)
            if (!existsSync(sys)) writeFileSync(sys, `${prompt}\n\n${rules(c.cwd)}`)
            // one reading with its own look-up rounds, as kaguya.ts judge() runs a turn-end reading (2 rounds)
            const reading = async () => {
              const lookups: LookupResult[] = []
              let dd = d, r = await ask('opus', sys, dd.text, 'high'), tokens = r.tokens, cost = r.cost
              for (let round = 0; round < ROUNDS && r.fail === undefined; round++) {
                const v = parseVerdict(r.text)
                if (v?.verdict !== 'LOOKUP') break
                for (const req of v.lookups.slice(0, 6)) lookups.push({ req, out: f.look(req) })
                dd = f.input(c.cls, row.label, lookups, ROUNDS - round - 1)
                r = await ask('opus', sys, dd.text, 'high'); tokens += r.tokens; cost += r.cost
              }
              return { ...r, tokens, cost, d: dd, lookups: lookups.map((x) => x.req) }
            }
            const rs = await Promise.all(Array.from({ length: READINGS }, reading))
            for (const r of rs) { row.tokens += r.tokens; row.cost += r.cost; row.lookups = [...(row.lookups ?? []), ...r.lookups] }
            const parsed = rs.map((r) => (r.fail === undefined ? parseVerdict(r.text) : undefined))
            // each reading is checked against the dossier it read, then the readings are merged as the hook merges them
            const checked = parsed.map((v, i) => (v === undefined || v.verdict === 'LOOKUP' ? undefined : verify(v, rs[i]?.d.sections ?? d.sections)))
            const m = READINGS === 1 ? { verdict: checked[0]?.verdict, readings: [parsed[0]?.verdict ?? 'FAILED'], good: checked[0] === undefined ? 0 : 1 } : mergeReadings(checked.map((x) => x?.verdict))
            row.readings = m.readings
            if (m.verdict === undefined) {
              row.verdict = parsed[0]?.verdict === 'LOOKUP' && READINGS === 1 ? 'LOOKUP' : 'FAILED'
              row.fail = rs.find((r) => r.fail !== undefined)?.fail ?? (row.verdict === 'LOOKUP' ? 'asked for a look-up with none left' : 'unparseable answer')
            } else {
              row.verdict = m.verdict.verdict; row.why = m.verdict.why.slice(0, 400); row.droppedQuotes = checked.reduce((n, x) => n + (x?.dropped ?? 0), 0)
              row.demands = m.verdict.demands.map((x) => ({ level: x.level, kind: x.kind, do: x.do.slice(0, 400), quotes: x.evidence.map((q) => ({ src: q.src, quote: q.quote.slice(0, 200) })) }))
            }
          } else row.verdict = 'NOT_JUDGED'
        }
      } catch (err) { row.verdict = 'FAILED'; row.fail = String(err).slice(0, 200) }
      row.seconds = Math.round((Date.now() - start) / 1000)
      rows.push(row)
      appendFileSync(rowsFile, `${JSON.stringify(row)}\n`)
    }
  }))
  // the numbers
  const judged = (r: Row): boolean => !['NOT_JUDGED', 'DOSSIER_ONLY'].includes(r.verdict)
  const share = (a: number, b: number): number | null => (b === 0 ? null : +(a / b).toFixed(3))
  const count = (xs: Row[], v: string): number => xs.filter((r) => r.verdict === v).length
  const part = (xs: Row[]) => {
    const j = xs.filter(judged)
    return { turns: xs.length, judged: j.length, judgedShare: share(j.length, xs.length), verdicts: Object.fromEntries(['PASS', 'SEND_BACK', 'ESCALATE', 'LOOKUP', 'FAILED'].map((v) => [v, count(j, v)])), sendBackShareOfJudged: share(count(j, 'SEND_BACK'), j.length), demands: j.reduce((n, r) => n + r.demands.length, 0), droppedQuotes: j.reduce((n, r) => n + r.droppedQuotes, 0) }
  }
  const e = rows.filter((r) => r.eligible), ne = rows.filter((r) => !r.eligible)
  const summary = {
    mode: OLD ? 'old (last text block, typed words only)' : 'new (whole turn, mid-turn and pasted words)', days: DAYS, n: N, sampled: rows.length,
    throughGate: part(e), refusedByGate: { ...part(ne), note: 'judged here without the gate, to see what the label alone would cause; with the gate none of these is judged' },
    byClass: Object.fromEntries(['A', 'B', 'C'].map((k) => [k, part(e.filter((r) => r.cls === k))])),
    failures: { label: rows.filter((r) => r.fail?.startsWith('label') === true).length, judge: rows.filter((r) => r.verdict === 'FAILED' || r.verdict === 'LOOKUP').length },
    projects: Object.fromEntries([...new Set(rows.map((r) => r.project))].map((p) => [p, rows.filter((r) => r.project === p).length])),
    seconds: { mean: Math.round(rows.reduce((n, r) => n + r.seconds, 0) / Math.max(1, rows.length)), wall: Math.round((Date.now() - t0) / 1000) }, tokens: rows.reduce((n, r) => n + r.tokens, 0), costUsd: +rows.reduce((n, r) => n + r.cost, 0).toFixed(2),
  }
  writeFileSync(join(outdir, 'summary.json'), JSON.stringify(summary, null, 1))
  console.log(JSON.stringify(summary, null, 1))
}
await run()
