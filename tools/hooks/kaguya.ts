import type { EngineInterface, Register } from 'claude-code'
import { asText, field, fieldsOf, filled } from './narrow.mts'
import { ownWords, pastes } from './own-words.mts'
import { chatFacts } from './title-status.ts'
import { liveChats } from './push-wave.ts'
import { DOUBT_MAX, DOUBT_MODEL, DOUBT_SYSTEM, JUDGED, LABEL_MODEL, LABEL_SYSTEM, freshTurn, gate, labelPrompt, noteCall, parseDoubt, parseLabel, type Turn } from './kaguya-trigger.mts'
import { SLOT_SCRIPT, agree, carryEarlier, carryOwner, headTail, checksLine, mergeBlock, mergeReadings, dossier, fromMessages, insideRepo, freshTask, maskedJson, noteTask, parseLookup, quoteHolds, readTurn, shipped, turnMatches, parseConsult, parseVerdict, readable, verify, type Consult, type Lookup, type LookupResult, type Prompt, type SessionRow, type Task, type Verdict } from './kaguya-dossier.mts'

// Kaguya, the strict second reader of a hand-over (owner, 2026-12-07: a checker that refuses «не проверено» when the
// check can run, demands the unfixed findings, argues with facts, also with him). Shape from the Fable review of that day
// (.cache/research-2026-12-07/kaguya-fable-review.md): a hook, not an agent. At a turn's end it decides by the turn's
// tool calls and one Sonnet label whether the turn hands work over (kaguya-trigger.mts), builds a bounded dossier from
// what this hook recorded (kaguya-dossier.mts), and asks Opus in process through $.model.complete; the judge has no
// shell, only a closed list of look-ups the hook runs, at most 2 rounds. Every quote is checked word for word before a
// demand counts. The judge reads the whole turn (every text block of it, and his messages since the last judged hand-over,
// the ones that came mid-turn too), not the last block: the shadow of 2026-12-08/09 judged 25 demands and 9 were false, for
// that reason. Automatic judging at a turn's end and at his doubts is OFF by default since 2026-12-09 (a permanent
// shadow costs Opus calls and its false demands made it a poor measure; kaguya-replay.mts measures old transcripts in one
// run instead); MAKARASTY_KAGUYA=live switches it on: class A hand-overs only, and a send-back enters the chat as a new
// prompt, at most once until his next own prompt (the owner's plan of 2026-12-10, replay numbers in [M115]). By hand (`/kaguya check`, a question, why) works either way. Everything automatic
// is started after `next(e)` and never awaited; a failure of any kind is a log line, never a held turn (a probe of
// 2026-12-07: un-awaited work in turn.complete finishes after the handler returns, $ still usable [M103]).
// The first build's headless agent was dropped after the A/B of that day: 2 false demands and 6 of 10 good reports sent
// back against 0 and 2 for this reading, at twice the cost and 250-485 MB a run [M103].
// MAKARASTY_KAGUYA=off drops all of it, by hand too; `kaguya off` (the skill) drops the automatic part for one chat.
// MAKARASTY_KAGUYA_DIR replaces <config>/makarasty/kaguya (log, budget, slots): tests and replays never touch the real one
// (2026-12-07: e2e runs wrote the projects "repo" and "shop" into it).

type D = Pick<EngineInterface, 'env' | 'fs' | 'process' | 'plugin' | 'session' | 'clock' | 'model' | 'prompt'>

// ---- per-session state, as this module instance holds it (a reload starts empty: the next turn is judged without history)
let task: Task = freshTask()
let turn: Turn = freshTurn()
let firstSeen = false
let turnNo = 0
let sessionOff = false
// send-backs since the person's last own prompt: at most one, so a chat that answers a send-back with another push is
// never sent back in a loop
let backs = 0
const judged = new Set<string>()
// `final` is the turn's last answer (the label and the repeat check read it); `report` every text block of the turn, what the dossier's [R] holds; `owner`, when the session's rows gave it, replaces task.owner in the dossier.
type Snapshot = { turn: Turn; task: Task; final: string; asked: string; at: number; said: string[]; owner?: Prompt[]; report?: string }
// The answers of this session's earlier main turns: the dossier's [S] (what was already reported).
let said: string[] = []
let previous: Snapshot | undefined
let turnOrigin = 'composer'
// where the chain of the session's rows stood when the last hand-over was judged: his words since then are the dossier's [O]
let lastEnd = 0
let prunedDay = ''

const hash = (s: string): string => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }
const ownerOrigin = (k: string): boolean => k === 'composer' || k === 'bridge'

async function base($: Pick<D, 'env'>): Promise<string | undefined> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg != null && cfg !== '') return cfg
  const home = filled(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home != null && home !== '' ? `${home}/.claude` : undefined
}
// Automatic judging only when MAKARASTY_KAGUYA=live and «кагуя выкл» was not said in this chat.
async function mode($: Pick<D, 'env'>): Promise<'off' | 'live'> {
  return (await $.env.get('MAKARASTY_KAGUYA')) === 'live' && !sessionOff ? 'live' : 'off'
}
/** The ledger folder: log, budget, slots. */
async function ledger($: Pick<D, 'env'>): Promise<string | undefined> {
  const own = filled(await $.env.get('MAKARASTY_KAGUYA_DIR'))
  if (own !== undefined) return own.replaceAll('\\', '/')
  const b = await base($)
  return b === undefined ? undefined : `${b}/makarasty/kaguya`
}
async function git($: Pick<D, 'process'>, dir: string, args: string[], ms = 5000): Promise<string> {
  const r = await $.process.run(['git', '-C', dir, ...args], { timeoutMs: ms, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
  return r?.exitCode === 0 ? r.stdout : ''
}
// `top` is the checkout this chat works in (a worktree's own folder): every git command and READ runs there, so a
// worktree chat's diff is its own. `main` is the main checkout: the log and the push hold are per repository.
type Repo = { top: string; main: string }
async function repoOf($: Pick<D, 'process' | 'session'>): Promise<Repo> {
  const cwd = (await $.session.cwd().catch(() => '')).replaceAll('\\', '/')
  const top = (await git($, cwd, ['rev-parse', '--show-toplevel'])).trim().replaceAll('\\', '/') || cwd
  const common = (await git($, cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim().replaceAll('\\', '/')
  return { top, main: /\/\.git$/u.test(common) ? common.slice(0, -5) : top }
}
const projectName = (root: string): string => (root.split('/').filter(Boolean).at(-1) ?? 'unknown').replace(/[^\w.-]/gu, '_')

// ---- the log: one file per entry, so two chats never write the same file; files older than 30 days go once a day
const KEEP_MS = 30 * 86400000
async function prune($: D, dir: string, now: number): Promise<void> {
  const old = (await $.fs.list(dir).catch(() => [])).filter((f) => f.kind === 'file' && now - f.mtimeMs > KEEP_MS).map((f) => `${dir}/${f.name}`)
  // the engine's file API has no delete: node removes them, as gates.ts does for its markers
  // 150 paths a process: a Windows command line holds 32 K characters
  for (let i = 0; i < Math.min(old.length, 600); i += 150) await $.process.run(['node', '-e', 'for (const f of process.argv.slice(1)) require("fs").rmSync(f, { force: true })', ...old.slice(i, i + 150)], { timeoutMs: 10000 }).catch(() => undefined)
}
async function logEntry($: D, repo: Repo, kind: 'triggers' | 'verdicts' | 'rulings' | 'manual' | 'consults', entry: Record<string, unknown>): Promise<void> {
  const b = await ledger($)
  if (b === undefined) return
  const now = await $.clock.now()
  const sid = (await $.session.id().catch(() => 'x')).slice(0, 8)
  const dir = `${b}/${projectName(repo.main)}`
  const name = kind === 'manual' ? `${sid}.json` : `${new Date(now).toISOString().replace(/[:.]/gu, '-')}-${sid}-${hash(JSON.stringify(entry)).slice(0, 6)}.json`
  await $.fs.write(`${dir}/${kind}/${name}`, maskedJson({ ts: new Date(now).toISOString(), session: await $.session.id().catch(() => ''), ...entry })).catch(() => undefined)
  const day = new Date(now).toISOString().slice(0, 10)
  if (prunedDay !== day) {
    prunedDay = day
    for (const k of ['triggers', 'verdicts', 'consults']) await prune($, `${dir}/${k}`, now)
    await prune($, `${b}/budget`, now)
  }
}

// ---- the daily budget, machine-wide (review 2.4), counted per model call: Opus readings 150 a day, then only the
// outward class and doubts, 250 hard, 12 a chat; the small model's labels 1500 a day, 200 a chat. A read-modify-write
// without a lock: two chats at the same second may both pass, which costs one call.
// Readings run in parallel (judge, consult): one call at a time through the read-modify-write below, or three readings
// would be counted as one.
let spendQueue: Promise<unknown> = Promise.resolve()
function spend($: D, cls: string, kind: 'opus' | 'small'): Promise<string | undefined> {
  const p = spendQueue.then(() => spendOnce($, cls, kind))
  spendQueue = p.catch(() => undefined)
  return p
}
async function spendOnce($: D, cls: string, kind: 'opus' | 'small'): Promise<string | undefined> {
  const b = await ledger($)
  if (b === undefined) return undefined
  const day = new Date(await $.clock.now()).toISOString().slice(0, 10)
  const f = `${b}/budget/${day}.json`
  const sid = await $.session.id().catch(() => '')
  let o: Record<string, unknown> = {}
  try { o = fieldsOf(JSON.parse(await $.fs.read(f))) } catch { /* the day's first call */ }
  const c = fieldsOf(o[kind]), total = Number(c['total']) || 0, per = fieldsOf(c['sessions']), mine = Number(per[sid]) || 0
  if (kind === 'small') {
    if (total >= 1500 || mine >= 200) return `budget: ${total} labels today, ${mine} this chat`
  } else {
    const soft = Number(await $.env.get('MAKARASTY_KAGUYA_BUDGET')) || 150
    if (total >= Math.max(soft, 250) || mine >= 12) return `budget: ${total} readings today, ${mine} this chat`
    if (total >= soft && cls !== 'A' && cls !== 'D') return `budget: past ${soft}, only outward and doubt`
  }
  await $.fs.write(f, JSON.stringify({ ...o, [kind]: { total: total + 1, sessions: { ...per, [sid]: mine + 1 } } })).catch(() => undefined)
  return undefined
}

// ---- at most 2 look-up processes (git, gh, a fetch) at once over every chat on the box. A slot is a lock file taken by
// an exclusive create (SLOT_SCRIPT: the engine's file API has no such create, and a write-then-read lets two chats both
// win); the holder rewrites its token before each process it starts, so a long measuring never looks dead (stale after
// 30 s untouched); the release removes the lock only if it still holds this run's token. No slot in 10 s: "not
// available", said as such to the judge.
type Slot = { touch: () => Promise<void> }
async function withSlot<T>($: D, fallback: T, run: (slot: Slot) => Promise<T>): Promise<T> {
  const b = await ledger($)
  if (b === undefined) return run({ touch: () => Promise.resolve() })
  const dir = `${b}/slots`
  const me = `${await $.session.id().catch(() => 'x')}-${hash(`${await $.clock.now()}-${Math.random()}`)}`
  const node = async (args: string[]): Promise<string> => (await $.process.run(['node', '-e', SLOT_SCRIPT, ...args], { timeoutMs: 5000 }).catch(() => undefined))?.stdout.trim() ?? ''
  // a wait looks at the lock files through the engine first: a node start only when a slot looks free or stale, at most
  // one try every 1.5 s (20 waiting chats starting node every 300 ms was ~5 starts a second, a review found)
  const looksOpen = async (): Promise<boolean> => {
    for (const k of [0, 1]) {
      const st = await $.fs.stat(`${dir}/lookup-${k}.lock`).catch(() => undefined)
      if (st === undefined || (await $.clock.now()) - st.mtimeMs > 30000) return true
    }
    return false
  }
  const nap = async (): Promise<void> => { await $.clock.sleep(1500) }
  for (const end = (await $.clock.now()) + 10000; (await $.clock.now()) < end;) {
    if (!(await looksOpen())) { await nap(); continue }
    const i = await node(['claim', dir, me, '30000'])
    // only "-1" (both slots busy) is worth waiting on; no answer at all means the script cannot run: no look-up then
    if (i === '-1') { await nap(); continue }
    if (i !== '0' && i !== '1') return fallback
    const f = `${dir}/lookup-${i}.lock`
    const touch = async (): Promise<void> => { if ((await $.fs.read(f).catch(() => '')) === me) await $.fs.write(f, me).catch(() => undefined) }
    try { return await run({ touch }) } finally { await node(['release', dir, me, i]) }
  }
  return fallback
}

// ---- the look-ups the judge may ask for: the hook runs them, read-only, bounded
async function runLookup($: D, repo: Repo, l: Lookup, t: Task, allowedUrls: string): Promise<string> {
  if (l.op === 'READ') {
    // checked again here, whoever built the look-up: the path leaves the repository or names a secret-bearing file
    const path = insideRepo(l.path)
    if (path === undefined) return 'refused: a path outside the repository'
    if (!readable(path)) return 'refused: a secret-bearing file'
    const text = await $.fs.read(`${repo.top}/${path}`).catch(() => undefined)
    return text === undefined ? 'no such file' : text.split('\n').slice(l.from - 1, l.to).map((x, i) => `${l.from + i}: ${x}`).join('\n').slice(0, 12000)
  }
  if (l.op === 'TURN') return turnMatches([...t.calls, ...t.earlier.map((c) => ({ ...c, tool: `(earlier task) ${c.tool}` }))], l.re)
  if (l.op === 'FETCH' && !allowedUrls.includes(l.url)) return 'refused: the URL is not in the material'
  return withSlot($, 'not available: two look-ups of other chats are running', async () => {
    // one process each, well inside the 30 s stale line
    if (l.op === 'GREP') return (await git($, repo.top, ['grep', '-n', '-I', '-E', l.re, ...(l.glob ? ['--', l.glob] : [])])).split('\n').slice(0, 40).join('\n') || 'no match'
    if (l.op === 'GLOB') return (await git($, repo.top, ['ls-files', '--', l.pattern])).split('\n').slice(0, 100).join('\n') || 'no match'
    if (l.op === 'GIT') return (await git($, repo.top, l.args)).slice(0, 8000) || 'no output'
    if (l.op === 'CI') {
      const full = (await git($, repo.top, ['rev-parse', '--verify', '--quiet', `${l.sha}^{commit}`])).trim() || l.sha
      const r = await $.process.run(['gh', 'run', 'list', '--commit', full, '--json', 'status,conclusion,name,url', '-L', '5'], { timeoutMs: 10000, cwd: repo.top }).catch(() => undefined)
      return r?.exitCode === 0 ? r.stdout.slice(0, 4000) : 'CI not available'
    }
    if (l.op !== 'FETCH') return 'not a look-up this program runs'
    // FETCH: only a URL that stands in the dossier word for word; the judge never composes one
    const r = await $.process.run(['node', '-e', 'fetch(process.argv[1]).then(r=>r.text()).then(t=>{const i=t.indexOf(process.argv[2]);process.stdout.write(i<0?"not found on the page":t.slice(Math.max(0,i-4000),i+4000))}).catch(e=>process.stdout.write("fetch failed: "+e.message))', l.url, l.find], { timeoutMs: 15000 }).catch(() => undefined)
    return (r?.stdout ?? 'fetch failed').slice(0, 8000)
  })
}

// A built .js beside its .ts is noise; a hand-written .js is code and stays in the diff.
async function generated($: D, top: string, p: string): Promise<boolean> {
  if (/(^|\/)(package-lock\.json|bun\.lockb?|pnpm-lock\.yaml|yarn\.lock)$/u.test(p)) return true
  return /\.js$/u.test(p) && (await $.fs.exists(`${top}/${p.replace(/\.js$/u, '.ts')}`).catch(() => false))
}

// ---- the dossier's program-measured parts: this chat's own diff and new names, CI, the push hold
type Measured = { diff: string; names: string; ci: string; pushHeld: number; commits: string[]; pushes: string[]; diffState: string | undefined; checks: string }
async function measured($: D, repo: Repo, s: Snapshot): Promise<Measured> {
  const top = repo.top
  const rel: string[] = []
  for (const p of s.turn.edits.map((x) => x.replaceAll('\\', '/'))) {
    if (!p.toLowerCase().startsWith(`${top.toLowerCase()}/`)) continue
    const r = p.slice(top.length + 1)
    if (!(await generated($, top, r))) rel.push(r)
  }
  const { commits, pushes } = shipped(s.task.calls)
  // the push hold needs no slot (push-wave's own check): read it first, so no slot never reads as "not held"
  const pushHeld = await liveChats($, repo.main, await $.session.id().catch(() => '')).catch(() => 0)
  return withSlot<Measured>($, { diff: '', names: '', ci: '', pushHeld, commits, pushes, diffState: 'not available (no look-up slot in 10 s): do not demand what the diff would show', checks: 'not available (no look-up slot in 10 s)' }, async (slot) => {
    const g = async (args: string[]): Promise<string> => { await slot.touch(); return git($, top, args) }
    let diff = ''
    for (const sha of commits.slice(-6)) diff += await g(['show', '--format=commit %h %s', '--stat', '--patch', sha, '--', ...(rel.length ? rel : ['.'])])
    if (rel.length) diff += await g(['diff', 'HEAD', '--', ...rel])
    if (diff.length > 40000) diff = `${(await g(['diff', '--stat', 'HEAD', '--', ...rel])).slice(0, 4000)}\n${diff.slice(0, 36000)}\ndiff_truncated: yes`
    // new files and exported names, each with up to 3 look-alike paths the project already has
    const added = [...diff.matchAll(/^\+\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_]\w{3,})/gmu)].map((m) => m[1] ?? '')
    const newFiles = [...diff.matchAll(/^--- \/dev\/null\n\+\+\+ b\/(\S+)/gmu)].map((m) => m[1] ?? '')
    const lines: string[] = []
    for (const n of [...new Set([...added, ...newFiles.map((f) => (f.split('/').at(-1) ?? '').replace(/\.\w+$/u, ''))])].filter((name) => name.length > 3).slice(0, 8)) {
      const stem = n.replace(/([a-z])([A-Z])/gu, '$1.?$2').slice(0, 40)
      const like = (await g(['grep', '--untracked', '-l', '-i', '-E', stem])).split('\n').filter((p) => p !== '' && !rel.includes(p)).slice(0, 3)
      lines.push(`${n}: ${like.length ? like.join(', ') : 'no look-alike'}`)
    }
    let ci = ''
    const short = pushes.at(-1)
    if (short !== undefined) {
      // a push line names the abbreviated sha, and `gh run list --commit` matches only the full one: with the short
      // one every pushed turn read "no run" while CI was green (found by the Kaguya eval, 2026-12-08)
      const head = (await g(['rev-parse', '--verify', '--quiet', `${short}^{commit}`])).trim() || short
      await slot.touch()
      const r = await $.process.run(['gh', 'run', 'list', '--commit', head, '--json', 'status,conclusion,name', '-L', '5'], { timeoutMs: 10000, cwd: top }).catch(() => undefined)
      ci = r?.exitCode === 0 ? `${head}: ${r.stdout.trim().slice(0, 600) || 'no run'}` : `${head}: not available`
    }
    // the checks the repository has, read-only: the worker's claim "no tests" is read against this line [M104]
    const manifest = await $.fs.read(`${top}/package.json`).catch(() => '')
    const tracked = (await g(['ls-files', '--', '*test*', '*spec*', '*Test*'])).split('\n').filter(Boolean)
    const paths = (await g(['ls-files', '--', '.github/workflows'])).split('\n').filter((p) => /\.ya?ml$/u.test(p))
    const workflows = await Promise.all(paths.slice(0, 8).map(async (path) => ({ path, text: await $.fs.read(`${top}/${path}`).catch(() => '') })))
    return { diff, names: lines.join('\n'), ci, pushHeld, commits, pushes, diffState: undefined, checks: checksLine(manifest, tracked, workflows) }
  })
}

async function rules($: D, repo: Repo): Promise<string> {
  const b = await base($)
  const global = b === undefined ? '' : await $.fs.read(`${b}/CLAUDE.md`).catch(() => '')
  const project = (await $.fs.read(`${repo.top}/CLAUDE.md`).catch(() => '')).slice(0, 12000)
  return `OWNER RULES\n\n${global}\n\n--- project CLAUDE.md ---\n${project}`
}
async function rulingsFor($: D, repo: Repo, paths: string[]): Promise<string[]> {
  const b = await ledger($)
  if (b === undefined) return []
  const dir = `${b}/${projectName(repo.main)}/rulings`
  const out: string[] = []
  for (const f of (await $.fs.list(dir).catch(() => [])).slice(-200)) {
    try {
      const r = fieldsOf(JSON.parse(await $.fs.read(`${dir}/${f.name}`)))
      const scope = asText(r['scope']), quote = asText(r['quote'])
      // only a ruling that carries his own words is read back; his words, not the paraphrase, are what binds
      if (quote === '') continue
      if (scope === '' || paths.length === 0 || paths.some((p) => p.startsWith(scope))) out.push(`(${scope || 'project'}) the owner's words: "${quote}"`)
    } catch { /* a broken line is skipped */ }
  }
  return out.slice(-40)
}

function dossierOf(s: Snapshot, m: Measured, cls: string, label: string, rulings: string[], lookups: LookupResult[], left: number) {
  return dossier({ task: s.owner === undefined ? s.task : { ...s.task, owner: s.owner }, facts: { edits: s.turn.edits.length, commits: m.commits, pushes: m.pushes, ci: m.ci, agents: s.turn.agents, plan: s.task.plan, pushHeld: m.pushHeld, batch: 0, truncated: false, lookupsLeft: left, cls, label, ...(m.diffState === undefined ? {} : { diffState: m.diffState }), checks: m.checks }, diff: m.diff, names: m.names, final: s.report ?? s.final, recap: s.turn.recap, ask: s.turn.ask, blocked: s.turn.blocked, rulings, lookups, said: s.said })
}

/** One judgement, start to log. Never throws; every way out is a log line. */
async function judge($: D, s: Snapshot, cls: string, label: string, trigger: 'stop' | 'doubt' | 'manual', signals: string): Promise<Verdict | undefined> {
  const t0 = await $.clock.now()
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  const line: Record<string, unknown> = { trigger, cls, label, signals }
  try {
    const m = await measured($, repo, s)
    const rel = s.turn.edits.map((p) => p.replaceAll('\\', '/').replace(`${repo.top}/`, ''))
    const rulingLines = await rulingsFor($, repo, rel)
    const system = [{ text: await $.fs.read(`${$.plugin.root}/hooks/kaguya/prompt.md`), cache: true as const }, { text: await rules($, repo), cache: true as const }]
    const rounds = trigger === 'stop' ? 2 : 3
    // replay 2026-12-09: the same 150 turns judged twice flipped 27 verdicts; a turn-end or doubt judgement is three
    // readings in parallel and a send-back needs two of them (MAKARASTY_KAGUYA_READINGS=1 for one, as a check by hand is)
    const want = trigger === 'manual' ? 1 : Math.min(3, Math.max(1, Number(await $.env.get('MAKARASTY_KAGUYA_READINGS')) || 3))
    let usage = 0, calls = 0
    const lookedUp: string[] = []
    // one reading: its own dossier, its own look-up rounds; every model call is counted against the budget
    const reading = async () => {
      const lookups: LookupResult[] = []
      const build = (left: number) => dossierOf(s, m, cls, label, rulingLines, lookups, left)
      let v: Verdict | undefined, fail: string | undefined, dropped = 0, against = 0, mine = 0, skipped = false
      let built = build(rounds)
      for (let round = 0; round <= rounds; round++) {
        if ((await $.clock.now()) - t0 > 240000) { fail = 'time: 240 s'; v = undefined; break }
        const over = await spend($, trigger === 'stop' ? cls : 'D', 'opus')
        if (over !== undefined) { fail = over; skipped = mine === 0; v = undefined; break }
        mine++; calls++
        const r = await $.model.complete({ model: 'opus', effort: 'high', maxTokens: 8000, timeoutMs: 150000, system, prompt: built.text }).catch((err: unknown) => ({ isAnswered: false as const, reason: String(err) }))
        if ('usage' in r && r.usage !== undefined) usage += (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0)
        if (!r.isAnswered) { fail = `model: ${'reason' in r ? r.reason.slice(0, 200) : 'no answer'}`; v = undefined; break }
        v = parseVerdict(r.text ?? '')
        if (v === undefined) { fail = 'unparseable answer'; break }
        if (v.verdict !== 'LOOKUP') break
        if (round === rounds) { fail = 'still asking for look-ups after the last round'; v = undefined; break }
        for (const req of v.lookups.slice(0, 6)) {
          const l = parseLookup(req)
          lookups.push({ req, out: l === undefined ? 'refused: not a look-up this program runs' : await runLookup($, repo, l, s.task, built.text).catch(() => 'failed') })
        }
        built = build(rounds - round - 1)
      }
      lookedUp.push(...lookups.map((x) => x.req))
      if (v !== undefined) { const checked = verify(v, built.sections); v = checked.verdict; dropped = checked.dropped; against = checked.against }
      return { v, built, dropped, against, fail, skipped }
    }
    const rs = await Promise.all(Array.from({ length: want }, reading))
    const first = rs[0]
    const merged = want === 1 ? { verdict: first?.v, readings: [first?.v?.verdict ?? 'FAILED'], good: first?.v === undefined ? 0 : 1 } : mergeReadings(rs.map((r) => r.v))
    const v = merged.verdict
    const built = (rs.find((r) => r.v === v) ?? first)?.built ?? dossierOf(s, m, cls, label, rulingLines, [], 0)
    const dropped = rs.reduce((n, r) => n + r.dropped, 0), against = rs.reduce((n, r) => n + r.against, 0)
    if (v === undefined) { line['fail'] = rs.find((r) => r.fail !== undefined)?.fail ?? 'no answer'; if (rs.every((r) => r.skipped)) line['verdict'] = 'SKIPPED' }
    else if (rs.some((r) => r.fail !== undefined)) line['readingFails'] = rs.map((r) => r.fail ?? '').slice(0, 3)
    // a ruling is kept as the owner's own words only, word for word from the [O] section it cites: the judge's paraphrase
    // is not stored, so a reading ("the owner allows pushing without CI") can never bind other chats; his words bind as
    // far as they say, and a later reading weighs them itself
    const seen = new Set<string>()
    for (const rd of rs) {
      for (const r of (rd.v?.rulings ?? []).filter((x) => /^O\d+$/u.test(x.src) && quoteHolds({ src: x.src, quote: x.quote }, rd.built.sections))) {
        if (seen.has(`${r.scope}|${r.quote}`)) continue
        seen.add(`${r.scope}|${r.quote}`)
        await logEntry($, repo, 'rulings', { scope: r.scope, quote: r.quote.slice(0, 300), source: `owner, ${r.src}` })
      }
    }
    Object.assign(line, {
      readings: merged.readings, goodReadings: merged.good,
      verdict: line['verdict'] ?? v?.verdict ?? 'FAILED', why: v?.why.slice(0, 400) ?? '', question: (v?.question ?? '').slice(0, 400), offer: (v?.offer ?? '').slice(0, 300),
      claimsDone: label === 'HANDOVER' || label === 'OUTWARD',
      demands: (v?.demands ?? []).map((d) => ({ level: d.level, kind: d.kind, do: d.do.slice(0, 400), proof: d.proof.slice(0, 200), quotes: d.evidence.map((q) => ({ src: q.src, quote: q.quote.slice(0, 200) })) })),
      droppedQuotes: dropped, againstRulings: against, lookups: lookedUp.map((x) => x.slice(0, 200)), notVerified: (v?.not_verified ?? []).slice(0, 5).map((x) => x.slice(0, 300)),
      tokens: usage, calls, seconds: Math.round(((await $.clock.now()) - t0) / 1000), dossierKB: Math.round(built.text.length / 1024), writtenCut: built.wCut,
    })
    await logEntry($, repo, 'verdicts', line)
    if (trigger === 'manual') await logEntry($, repo, 'manual', line)
    return v
  } catch (err) {
    await logEntry($, repo, 'verdicts', { ...line, verdict: 'FAILED', fail: String(err).slice(0, 300) }).catch(() => undefined)
    return undefined
  }
}

/** The owner's question answered by Kaguya herself, from the last finished turn's dossier plus `[Q]`. Same budget, look-ups
 *  and 240 s cap as `judge`; every fact whose quote is not in the dossier is dropped. Never throws: the note says when
 *  there is no answer, and the log has the reason. */
async function consult($: D, s: Snapshot, question: string): Promise<string> {
  const t0 = await $.clock.now()
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  const q = question.slice(0, 4000)
  const line: Record<string, unknown> = { question: q.slice(0, 300) }
  let c: Consult | undefined, usage = 0, calls = 0, kept = 0, dropped = 0, wCut = 0
  try {
    const m = await measured($, repo, s)
    const rulingLines = await rulingsFor($, repo, s.turn.edits.map((p) => p.replaceAll('\\', '/').replace(`${repo.top}/`, '')))
    const system = [{ text: await $.fs.read(`${$.plugin.root}/hooks/kaguya/consult.md`), cache: true as const }, { text: await rules($, repo), cache: true as const }]
    // one reading: the dossier, the question, look-up rounds; `merge` is the [M] block of three earlier readings
    const reading = async (merge: string): Promise<{ c: Consult | undefined; sections: Map<string, string>; wCut: number; fail?: string }> => {
      const lookups: LookupResult[] = []
      const rounds = merge === '' ? 3 : 0
      const build = (left: number) => { const d = dossierOf(s, m, 'D', 'CONSULT', rulingLines, lookups, left); return { text: `${d.text}\n\n[Q] ${q}${merge === '' ? '' : `\n\n[M]\n${merge}`}`, sections: new Map(d.sections).set('Q', q), wCut: d.wCut } }
      let built = build(rounds), r1: Consult | undefined
      for (let round = 0; round <= rounds; round++) {
        if ((await $.clock.now()) - t0 > 480000) return { c: undefined, ...built, fail: 'time: 480 s' }
        const over = await spend($, 'D', 'opus')
        if (over !== undefined) return { c: undefined, ...built, fail: over }
        calls++
        const r = await $.model.complete({ model: 'opus', effort: 'high', maxTokens: 8000, timeoutMs: 150000, system, prompt: built.text }).catch((err: unknown) => ({ isAnswered: false as const, reason: String(err) }))
        if ('usage' in r && r.usage !== undefined) usage += (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0)
        if (!r.isAnswered) return { c: undefined, ...built, fail: `model: ${'reason' in r ? r.reason.slice(0, 200) : 'no answer'}` }
        r1 = parseConsult(r.text ?? '')
        if (r1 === undefined) return { c: undefined, ...built, fail: 'unparseable answer' }
        if (r1.verdict !== 'LOOKUP') return { c: r1, ...built }
        if (round === rounds) return { c: undefined, ...built, fail: 'still asking for look-ups after the last round' }
        for (const req of r1.lookups.slice(0, 6)) {
          const l = parseLookup(req)
          lookups.push({ req, out: l === undefined ? 'refused: not a look-up this program runs' : await runLookup($, repo, l, s.task, built.text).catch(() => 'failed') })
        }
        built = build(rounds - round - 1)
      }
      return { c: undefined, ...built, fail: 'no answer' }
    }
    // M108 (2026-12-09): one reading gave $1,432 to $2,535 on the same question across runs; three readings and a merge
    // that keeps every item a holding quote carries make the same material give one answer
    const three = await Promise.all([reading(''), reading(''), reading('')])
    const got = three.filter((x) => x.c !== undefined)
    let built = three[0] ?? { c: undefined, sections: new Map<string, string>(), wCut: 0 }
    if (got.length === 0) line['fail'] = three.find((x) => x.fail !== undefined)?.fail ?? 'no answer'
    else if (agree(three.map((x) => x.c))) { built = got[0] ?? built; c = built.c; line['readings'] = 'agree' }
    else {
      const merged = await reading(mergeBlock(three.map((x) => x.c), built.sections))
      line['readings'] = three.map((x) => x.c?.demand ?? null)
      built = merged.c === undefined ? (got[0] ?? built) : merged
      c = built.c
      if (merged.c === undefined) line['mergeFail'] = merged.fail ?? 'no answer'
    }
    wCut = built.wCut
    if (c !== undefined) {
      const sections = built.sections
      const facts = c.facts.filter((f) => quoteHolds(f, sections))
      kept = facts.length; dropped = c.facts.length - facts.length
      c = { ...c, facts }
    }
  } catch (err) { line['fail'] = String(err).slice(0, 300); c = undefined }
  Object.assign(line, { position: (c?.position ?? '').slice(0, 300), answer: (c?.answer ?? '').slice(0, 1500), factsKept: kept, factsDropped: dropped, lookups: [], writtenCut: wCut, tokens: usage, calls, seconds: Math.round(((await $.clock.now()) - t0) / 1000) })
  await logEntry($, repo, 'consults', line).catch(() => undefined)
  if (c === undefined) await logEntry($, repo, 'verdicts', { trigger: 'consult', verdict: 'FAILED', fail: line['fail'] ?? 'no answer' }).catch(() => undefined)
  return noteOfConsult(c, Array.isArray(line['readings']) ? line['readings'].map((x: unknown) => (typeof x === 'number' ? x : null)) : [])
}

/** The snapshot's report and his words from the session's rows (`$.session.messages()`): every text block of the turn, and
 *  his messages since the last judged hand-over, those that came mid-turn and a bare paste too. The hook's own record of
 *  his prompts (task.owner) stays when the rows give none: a prompt it saw placeholder-only ("[Pasted text #1]") is whole in
 *  the rows (shadow 2026-12-08: the judge read an empty [O2] and demanded the answers it held). Never throws. */
async function wholeTurn($: D, snap: Snapshot, answer: string, closes: boolean): Promise<void> {
  const rows: unknown = await $.session.messages().catch(() => undefined)
  if (!Array.isArray(rows)) return
  const all = fromMessages(rows.filter((m): m is SessionRow => typeof m === 'object' && m !== null && 'role' in m && 'text' in m))
  const read = readTurn(all, lastEnd)
  // the rows may not hold the closing answer yet: it is part of the report either way
  const tail = answer.trim()
  const report = tail === '' || read.report.includes(tail) ? read.report : `${read.report}\n\n${tail}`.trim()
  if (report !== '') snap.report = report
  if (read.owner.length > 0) { snap.owner = read.owner; if (read.asked !== '') snap.asked = read.asked }
  if (said.at(-1) === answer.slice(0, 8000) && report !== '') said = [...said.slice(0, -1), report.slice(0, 8000)]
  if (closes) lastEnd = all.length
}

/** A turn of his chat ended with an answer: the gate, the label, and the judge, all after the turn is over. */
async function atTurnEnd($: D, s: Snapshot): Promise<void> {
  if ((await mode($)) === 'off' || !chatFacts().mine) return
  const g = gate(s.turn)
  // the owner's plan of 2026-12-10: send-backs go live for class A (a push, a publication, text that leaves the machine)
  // first; B and C are not judged at a turn's end, a check by hand still reads them
  if (!g.eligible || g.cls !== 'A') return
  const key = hash(s.final)
  if (judged.has(key)) return
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  const signals = `edits ${s.turn.edits.length}, commits ${s.turn.commits}, pushes ${s.turn.pushes}, agents ${s.turn.agents}, outward ${s.turn.outward}, closing ${s.turn.closing}`
  const over = await spend($, g.cls, 'small')
  const r = over === undefined ? await $.model.complete({ model: LABEL_MODEL, effort: 'low', maxTokens: 8, timeoutMs: 15000, system: [{ text: LABEL_SYSTEM, cache: true }], prompt: labelPrompt(s.turn, s.asked, s.final) }).catch(() => undefined) : undefined
  const label = r?.isAnswered === true ? parseLabel(r.text ?? '') : undefined
  // a label that failed: the outward class is judged anyway, the rest is a counted skip (fail open, visible in the numbers)
  const go = label === undefined ? g.cls === 'A' : JUDGED.has(label)
  await logEntry($, repo, 'triggers', { cls: g.cls, label: label ?? (over ?? 'clf_fail'), judged: go, signals, finalHash: key })
  if (!go) return
  judged.add(key)
  const v = await judge($, s, g.cls, label ?? 'clf_fail', 'stop', signals)
  if (v?.verdict !== 'SEND_BACK' || backs > 0 || (await mode($)) === 'off') return
  backs++
  // a new prompt into the chat after its turn: the send-back reaches the chat, and through it the person
  await $.prompt.submit({ text: backOf(v) })
}

/** His prompt after a turn: a doubt re-reads the turn before; a complaint is logged as the recall signal. */
async function atPrompt($: D, text: string): Promise<void> {
  const prev = previous
  // only after a turn that did work: a doubt about a plain answer has nothing to re-read, and it keeps the calls few
  if ((await mode($)) === 'off' || prev === undefined || !gate(prev.turn).eligible || !chatFacts().mine) return
  const own = ownWords(text).trim()
  if (own === '' || own.length > DOUBT_MAX || (await spend($, 'D', 'small')) !== undefined) return
  const r = await $.model.complete({ model: DOUBT_MODEL, effort: 'low', maxTokens: 8, timeoutMs: 15000, system: [{ text: DOUBT_SYSTEM, cache: true }], prompt: own }).catch(() => undefined)
  const label = r?.isAnswered === true ? parseDoubt(r.text ?? '') : undefined
  if (label === undefined || label === 'OTHER') return
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  await logEntry($, repo, 'triggers', { cls: 'D', label, judged: label === 'DOUBT', previousJudged: judged.has(hash(prev.final)), finalHash: hash(prev.final) })
  if (label === 'DOUBT') await judge($, prev, 'D', 'DOUBT', 'doubt', 'his doubt')
}

// The verdict as a note the chat reads in the same turn: the person asked for it, so it must reach him.
const noteOf = (v: Verdict | undefined): string => v === undefined
  ? 'Kaguya: no verdict (the model call failed or the budget is spent; it never holds the chat). The shadow log has the reason.'
  : [`Kaguya's verdict on the report before the person's call: ${v.verdict}. ${v.why}`,
    ...v.demands.map((d, i) => `${i + 1}. ${d.do} (proof wanted: ${d.proof})`),
    ...(v.question ? [`Question for the person: ${v.question}`] : []), ...(v.offer ? [`Offer: ${v.offer}`] : []),
    'Give this to the person as it is; for each demand say in one line whether this chat does it now or disputes it with a fact.'].join('\n')
const backOf = (v: Verdict): string => [
  `Kaguya sends your last report back (the automatic check of a push, a publication or outward text; the person turns it off with «кагуя выкл»). ${v.why}`,
  ...v.demands.map((d, i) => `${i + 1}. ${d.do} (proof wanted: ${d.proof})`),
  ...(v.question ? [`Question for the person: ${v.question}`] : []),
  'For each demand: do it now, or dispute it with a fact in one line. Then tell the person in one line what Kaguya demanded and what you did.'].join('\n')
const noteOfConsult = (c: Consult | undefined, readings: readonly (number | null)[] = []): string => c === undefined
  ? 'Kaguya: no answer (the model call failed or the budget is spent). The log has the reason.'
  : [`Kaguya's answer to the person's question: ${c.position}`, '', c.answer, '',
    ...(c.facts.length ? ['Facts:', ...c.facts.map((f) => `- ${f.shows} [${f.src}: "${f.quote}"]`)] : []),
    ...(readings.length ? [`Three independent readings gave ${readings.map((x) => (x === null ? 'no sum' : String(x))).join(', ')}; this answer merges them${c.floor === null ? '' : `, floor ${c.floor}`}.`] : []),
    ...(c.against ? [`Strongest point against: ${c.against}`] : []), ...(c.unknown.length ? [`Not checked: ${c.unknown.join('; ')}`] : []),
    'Give this to the person as it is. This chat may add one line under it where it disagrees, with a fact.'].join('\n')
async function lastVerdicts($: D): Promise<string> {
  const b = await ledger($), repo = await repoOf($).catch((): Repo => ({ top: '', main: '' })), sid = (await $.session.id().catch(() => '')).slice(0, 8)
  const dir = `${b ?? ''}/${projectName(repo.main)}/verdicts`
  const mine = (await $.fs.list(dir).catch(() => [])).map((f) => f.name).filter((n) => n.includes(`-${sid}-`)).sort().slice(-3)
  const lines: string[] = []
  for (const n of mine) {
    try { const o = fieldsOf(JSON.parse(await $.fs.read(`${dir}/${n}`))); lines.push(`${asText(o['ts'])} ${asText(o['verdict'])} (${asText(o['trigger'])}): ${asText(o['why']) || asText(o['fail'])}`) } catch { /* skipped */ }
  }
  return lines.length ? `Kaguya's last verdicts in this chat:\n${lines.join('\n')}` : 'Kaguya: no verdict in this chat yet.'
}
// One by-hand reading per finished turn: a typed /kaguya enters as a prompt and the model may also call the Skill. They
// share one reading and its note is handed over once, so the chat never reads the same verdict twice.
let reading: { snap: Snapshot | undefined, q: string, p: Promise<string>, handed: boolean } | undefined
/** What a question is answered from: the last finished turn plus the work of the turn running now. A finished hand-over
 *  starts a new `task` object, so the calls of the running turn are not in `previous.task` (the real case: the chat called
 *  the skill mid-turn, right after writing the letter, and the reading saw only the progress line before it). The calls
 *  of this very Skill call are left out. */
function liveSnap(): Snapshot | undefined {
  const p = previous
  const calls = task.calls.filter((c) => !(c.tool === 'Skill' && /kaguya$/u.test(c.target)))
  if (p === undefined && calls.length === 0 && turn.edits.length === 0) return undefined
  if (p?.task === task) return p
  const own = (xs: Task['owner']): Task['owner'] => xs.filter((x) => !(p?.task.owner.includes(x) ?? false))
  const merged: Task = p === undefined ? task : { ...((p.task.first ?? task.first) === undefined ? {} : { first: p.task.first ?? task.first }), owner: [...p.task.owner, ...own(task.owner)], other: [...p.task.other, ...task.other], calls: [...p.task.calls, ...calls], handbacks: [...p.task.handbacks, ...task.handbacks], plan: task.plan, earlier: p.task.earlier, ownerEarlier: p.task.ownerEarlier, files: [...p.task.files.filter((f) => !task.files.some((g) => g.path === f.path)), ...task.files] }
  return { turn: p === undefined ? turn : { ...p.turn, edits: [...p.turn.edits, ...turn.edits] }, task: merged, final: p?.final ?? '', ...(p?.report === undefined ? {} : { report: p.report }), asked: task.owner.at(-1)?.text ?? p?.asked ?? '', at: p?.at ?? 0, said: p?.said ?? said.slice(-4), ...(p?.owner === undefined ? {} : { owner: [...p.owner, ...own(task.owner)] }) }
}
/** The skill: `kaguya` / `kaguya check` re-reads the turn before and answers with the verdict; `why` lists the last
 *  verdicts; `off` and `on` switch this chat; anything else is the person's question, answered by `consult`. The keywords
 *  are the whole args, so a question that starts with "why" or "on" is still a question. The answer is a note for the
 *  chat, or undefined when there is none. */
async function manual($: D, args: string): Promise<string | undefined> {
  const a = args.trim().toLowerCase()
  const word = (w: string): boolean => new RegExp(`^(?:${w})[\\s.!?]*$`, 'u').test(a)
  if (word('off|выкл\\p{L}*|вимк\\p{L}*')) { sessionOff = true; return 'Kaguya is off for this chat.' }
  if (word('on|вкл\\p{L}*|увімк\\p{L}*')) { sessionOff = false; return `Kaguya is on for this chat.${(await $.env.get('MAKARASTY_KAGUYA')) === 'live' ? '' : " Automatic judging at a turn's end is off (MAKARASTY_KAGUYA is not live); a check by hand works."}` }
  if (word('why')) return lastVerdicts($)
  if ((await $.env.get('MAKARASTY_KAGUYA')) === 'off') return 'Kaguya is off (MAKARASTY_KAGUYA=off).'
  const check = a === '' || word('check'), prev = previous
  const snap = check ? prev : liveSnap()
  if (snap === undefined) return check ? 'Kaguya: there is no finished turn in this chat to read yet.' : 'Kaguya: this chat has no finished turn yet to take facts from.'
  const q = check ? '' : args.trim()
  if (reading === undefined || reading.snap !== prev || reading.q !== q) reading = { snap: prev, q, p: (check ? judge($, snap, 'D', 'MANUAL', 'manual', 'by hand').then(noteOf) : consult($, snap, q)).catch(() => noteOf(undefined)), handed: false }
  const r = reading
  const note = await r.p
  if (r.handed) return undefined
  r.handed = true
  return note
}

export const register: Register = (on) => {
  task = freshTask(); turn = freshTurn(); turnNo = 0; previous = undefined; said = []; firstSeen = false; sessionOff = false; backs = 0; lastEnd = 0; prunedDay = ''; judged.clear(); reading = undefined

  // Who opened the turn: only composer and bridge prompts are his words; the rest is data about the turn.
  on('prompt.submit', { text: /[\s\S]?/u }, async ($, e, next) => {
    const cmd = /<command-name>\/?(?:makarasty-tools:)?kaguya<\/command-name>/u.test(e.text) ? /<command-args>([\s\S]*?)<\/command-args>/u.exec(e.text)?.[1] ?? ''
      : /^\s*\/(?:makarasty-tools:)?kaguya(?:\s+([\s\S]*))?$/u.exec(e.text)?.[1] ?? (/^\s*\/(?:makarasty-tools:)?kaguya\s*$/u.test(e.text) ? '' : undefined)
        // «кагуя выкл» typed as plain words switches her off at once, not only when the model calls the skill
        ?? /^\s*(?:кагуя|kaguya)[\s,]+((?:выкл|вимк|off|вкл|увімк|on)\p{L}*)[\s.!]*$/iu.exec(ownWords(e.text))?.[1]
    // A typed /kaguya: the note can only ride in with the prompt, so the reading is awaited before it enters (e2e runs of
    // 2026-12-07: the engine drops a skill command's command.run context). This hook must start the reading itself: a hook
    // has 10 s of its own time and the clock stops only in its own $ calls, so waiting on a reading another dispatch
    // started (command.run, run first) cut it off at 10 s. The look-up slot wait sleeps on that clock: a reading that
    // waits 10 s for a slot loses its note (fail open, the verdict is still logged).
    const note = cmd === undefined ? undefined : await manual($, cmd).catch(() => undefined)
    const out = await next(note === undefined ? e : { ...e, context: [...(e.context ?? []), note] })
    if (!('deny' in out)) {
      const kind = e.origin?.kind ?? 'unclassified'
      const at = await $.clock.now()
      if (!firstSeen) { firstSeen = true; task.first = { at, text: ownWords(e.text).slice(0, 8000), origin: kind } }
      if (ownerOrigin(kind)) {
        backs = 0
        const paste = pastes(e.text).slice(0, 12000)
        task.owner.push({ at, text: ownWords(e.text).slice(0, 8000), origin: kind, ...(paste === '' ? {} : { pasted: paste }) })
      }
      else if (e.turnId === undefined) {
        // what a background agent hands back arrives as a notification: kept for [H], not cut to a line (as Kaguya v2)
        const isNote = /<task-notification\b/u.test(e.text)
        task.other.push({ at, text: e.text.slice(0, isNote ? 3000 : 300), origin: kind })
        if (isNote) task.handbacks.push(headTail(e.text, 4000, 4000))
      }
      if (e.turnId === undefined) turnOrigin = kind
      if (cmd === undefined && ownerOrigin(kind) && e.turnId === undefined) void atPrompt($, e.text).catch(() => undefined)
    }
    return out
  }).catch((_$, e, next) => next(e))

  on('turn.start', { text: /[\s\S]?/u }, async (_$, e, next) => {
    turn = freshTurn()
    turnNo++
    turn.machine = !ownerOrigin(turnOrigin)
    return next(e)
  }).catch((_$, e, next) => next(e))

  // Every call of the main loop: the turn's facts, and one line of the task's record the judge reads.
  on('tool.call', { tool: /[\s\S]+/u }, async ($, e, next) => {
    const r = await next(e)
    if (asText(field(e, 'agentId')) !== '') return r
    const input = fieldsOf(e)
    const ok = !('deny' in r) && r.isError !== true
    if (ok) noteCall(turn, e.tool, input)
    // the call's line, the text the chat wrote (an outward letter lives in a file, not in the report), hand-backs, the plan
    noteTask(task, { tool: e.tool, input, ok, out: 'deny' in r ? `refused: ${asText(r.deny)}` : asText(r.text ?? r.result ?? ''), turn: turnNo })
    // the model called the skill: the reading's verdict rides back on the call's result, for the chat to show
    if (ok && e.tool === 'Skill' && /kaguya$/u.test(asText(input['skill']))) {
      const note = await manual($, asText(input['args'])).catch(() => undefined)
      if (note !== undefined) return { ...r, context: [...(r.context ?? []), note] }
    }
    return r
  }).catch((_$, e, next) => next(e))

  // The end of an answered main turn. The judgement starts after the turn is over and is never awaited.
  on('turn.complete', { reason: 'answer' }, async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined) return r
    const snap: Snapshot = { turn, task, final: e.answer, asked: task.owner.at(-1)?.text ?? task.first?.text ?? '', at: await $.clock.now().catch(() => 0), said: said.slice(-4) }
    if (e.answer.trim() !== '') said = [...said.slice(-5), e.answer.slice(0, 8000)]
    previous = snap
    turn = freshTurn()
    // a judged hand-over closes the task: the next one starts from the person's next words
    const closes = gate(snap.turn).eligible
    if (closes) task = { ...freshTask(), ...(task.first === undefined ? {} : { first: task.first }), earlier: carryEarlier(task), ownerEarlier: carryOwner(task) }
    void (async () => {
      // the whole turn is read from the session's own rows once the turn is over; the answer stays the report when they fail
      await wholeTurn($, snap, e.answer, closes)
      await atTurnEnd($, snap)
    })().catch(() => undefined)
    return r
  }).catch((_$, e, next) => next(e))
}
