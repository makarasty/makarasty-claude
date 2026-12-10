import type { EngineInterface, Register } from 'claude-code'
import { asText, field, fieldsOf, filled } from './narrow.mts'
import { ownWords, pastes } from './own-words.mts'
import { chatFacts } from './title-status.ts'
import { liveChats } from './push-wave.ts'
import { DOUBT_MAX, DOUBT_MODEL, DOUBT_SYSTEM, JUDGED, LABEL_MODEL, LABEL_SYSTEM, freshTurn, gate, labelPrompt, noteCall, parseDoubt, parseLabel, type Turn } from './kaguya-trigger.mts'
import { SLOT_SCRIPT, carryEarlier, carryOwner, headTail, checksLine, mergeBlock, mergeReadings, dossier, fromMessages, insideRepo, freshTask, maskedJson, noteTask, parseLookup, quoteHolds, readTurn, shipped, turnMatches, parseConsult, parseVerdict, readable, verify, type Consult, type Lookup, type LookupResult, type Prompt, type SessionRow, type Task, type Verdict } from './kaguya-dossier.mts'
import { FRAME_MODEL, FRAME_SYSTEM, PAGE_SCRIPT, SECRET_PATH, VAULT_SCRIPT, RULE_PARTS, checkConsult, frameBlock, higher, majorityFlag, mask, withSources, onPage, pageText, parseFound, parseFrame, researchPrompt, searchResult, settle, type Frame, type Level } from './kaguya-dossier.mts'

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
// «кагуя вкл / выкл» in this chat: unset until he says it; kept in the ledger (state/<session id>.json), read once after a reload
type Chat = 'on' | 'off' | undefined
let chat: Chat
let chatRead = false
// his own prompts so far: a verdict that arrives after a newer one is shown, never submitted into the chat
let ownerSeq = 0
// send-backs since the person's last own prompt: at most one, so a chat that answers a send-back with another push is
// never sent back in a loop
let backs = 0
// wake-ups since his last own prompt: at most one (see `wake`)
let wakes = 0
const judged = new Set<string>()
// `final` is the turn's last answer (the label and the repeat check read it); `report` every text block of the turn, what the dossier's [R] holds; `owner`, when the session's rows gave it, replaces task.owner in the dossier.
type Snapshot = { turn: Turn; task: Task; final: string; asked: string; at: number; said: string[]; seq: number; owner?: Prompt[]; report?: string }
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
/** The ledger folder: log, budget, slots, per-chat state. */
async function ledger($: Pick<D, 'env'>): Promise<string | undefined> {
  const own = filled(await $.env.get('MAKARASTY_KAGUYA_DIR'))
  if (own !== undefined) return own.replaceAll('\\', '/')
  const b = await base($)
  return b === undefined ? undefined : `${b}/makarasty/kaguya`
}
async function stateFile($: Pick<D, 'env' | 'session'>): Promise<string | undefined> {
  const b = await ledger($)
  return b === undefined ? undefined : `${b}/state/${(await $.session.id().catch(() => 'x')).replace(/[^\w-]/gu, '_')}.json`
}
/** This chat's switch: from memory, or from the ledger once after a plugin reload (a reload starts the module empty). */
async function chatState($: Pick<D, 'env' | 'fs' | 'session'>): Promise<Chat> {
  if (!chatRead) {
    chatRead = true
    const f = await stateFile($)
    const v = f === undefined ? undefined : await $.fs.read(f).then((t) => asText(fieldsOf(JSON.parse(t))['chat'])).catch(() => undefined)
    chat = v === 'on' || v === 'off' ? v : undefined
  }
  return chat
}
async function setChat($: Pick<D, 'env' | 'fs' | 'session'>, v: 'on' | 'off'): Promise<void> {
  chat = v; chatRead = true
  const f = await stateFile($)
  if (f !== undefined) await $.fs.write(f, JSON.stringify({ chat: v })).catch(() => undefined)
}
// Automatic judging: MAKARASTY_KAGUYA=off never; «кагуя вкл» in this chat always; «кагуя выкл» never; otherwise only
// when MAKARASTY_KAGUYA=live (class A hand-overs, atTurnEnd).
async function mode($: Pick<D, 'env' | 'fs' | 'session'>): Promise<'off' | 'live'> {
  const env = await $.env.get('MAKARASTY_KAGUYA')
  if (env === 'off') return 'off'
  const c = await chatState($)
  return c === 'on' || (c === undefined && env === 'live') ? 'live' : 'off'
}
const judgeModel = async ($: Pick<D, 'env'>): Promise<string> => filled(await $.env.get('MAKARASTY_KAGUYA_MODEL')) ?? 'opus'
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

/** What one consult shares across its readings: the web searches started (one per query, at most 3) and what they cost. */
type Outside = { searches: Map<string, Promise<string>>; usd: number }
// ---- the look-ups the judge may ask for: the hook runs them, read-only, bounded. `out` is given by a consult only: the
// web search runs for a question to her, never for a report check.
async function runLookup($: D, repo: Repo, l: Lookup, t: Task, allowedUrls: string, out?: Outside): Promise<string> {
  if (l.op === 'NOTES') {
    // his vault: notes are walked in a process of their own (a pattern from the model never runs in the hook), secret-bearing
    // paths never opened, the excerpts masked as every logged text is
    const vault = (filled(await $.env.get('MAKARASTY_KAGUYA_VAULT')) ?? 'D:/obsidian/Value').replaceAll('\\', '/')
    const r = await $.process.run(['node', '-e', VAULT_SCRIPT, vault, l.re, SECRET_PATH.source], { timeoutMs: 10000 }).catch(() => undefined)
    return r?.exitCode === 0 ? mask(r.stdout) || 'no output' : 'notes not available (the search did not finish in 10 s)'
  }
  if (l.op === 'SEARCH') {
    if (out === undefined) return 'refused: a web search runs only for a question to Kaguya'
    if ((await $.env.get('MAKARASTY_KAGUYA_SEARCH')) === 'off') return 'not available: web search is off (MAKARASTY_KAGUYA_SEARCH=off)'
    const key = l.query.trim().toLowerCase()
    const had = out.searches.get(key)
    if (had !== undefined) return had
    if (out.searches.size >= 3) return 'refused: at most 3 web searches a question'
    // a headless researcher with web tools only (no settings, plugins or MCP servers: --restricted, --strict-mcp-config); its
    // quotes are not trusted: each page is fetched again here and a quote that is not on it never reaches the judge
    const run = (async (): Promise<string> => {
      const r = await $.process.run(['claude', '-p', '--restricted', '--strict-mcp-config', '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch', '--model', 'sonnet', '--no-session-persistence', '--output-format', 'json', researchPrompt(l.query)], { timeoutMs: 240000, env: { MAKARASTY_KAGUYA: 'off' }, ...(repo.top === '' ? {} : { cwd: repo.top }) }).catch(() => undefined)
      if (r?.exitCode !== 0) return 'web search not available (the researcher did not finish in 240 s)'
      let text = ''
      try { const o = fieldsOf(JSON.parse(r.stdout)); text = asText(o['result']); out.usd += Number(o['total_cost_usd']) || 0 } catch { return 'web search not available (the researcher answered no JSON)' }
      const found = parseFound(text)
      const checked = await Promise.all(found.map(async (f) => onPage(pageText((await $.process.run(['node', '-e', PAGE_SCRIPT, f.url], { timeoutMs: 20000 }).catch(() => undefined))?.stdout ?? ''), f.quote)))
      return mask(searchResult(found, checked))
    })()
    out.searches.set(key, run)
    return run
  }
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

/** His rule files for her system prompt. `own`: also his profile and standing answers (`<config>/makarasty/profile.md`,
 *  `answers.md`, 6000 characters each), his criteria for a question to her: in the advice test of 2026-12-10 she used his
 *  criteria in 53-55 % of answers against 99 % for a plain model that had his profile. The report judge reads the rules
 *  alone, as it was measured. The headers are RULE_PARTS, which names each part for him. */
async function rules($: D, repo: Repo, own = false): Promise<string> {
  const b = await base($)
  const read = async (p: string, n: number): Promise<string> => (await $.fs.read(p).catch(() => '')).replace(/^﻿/u, '').slice(0, n).trim()
  const global = b === undefined ? '' : await read(`${b}/CLAUDE.md`, 40000)
  const project = await read(`${repo.top}/CLAUDE.md`, 12000)
  const mine = own && b !== undefined ? [[RULE_PARTS[0]?.[0] ?? '', await read(`${b}/makarasty/profile.md`, 6000)], [RULE_PARTS[1]?.[0] ?? '', await read(`${b}/makarasty/answers.md`, 6000)]].filter(([, t]) => t !== '') : []
  return [`OWNER RULES\n\n${global}`, ...mine.map(([h, t]) => `${h}\n${t}`), `${RULE_PARTS[2]?.[0] ?? ''}\n${project}`].join('\n\n')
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
    const model = await judgeModel($)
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
        const r = await $.model.complete({ model, effort: 'high', maxTokens: 8000, timeoutMs: 150000, system, prompt: built.text }).catch((err: unknown) => ({ isAnswered: false as const, reason: String(err) }))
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

/** The owner's question answered by Kaguya herself, by the method of docs/KAGUYA.md. One cheap frame call first (the small
 *  model, FRAME_SYSTEM) rates the stakes, names the decision, its options and his criteria, and asks for his notes and the
 *  web; the stakes set the depth: low is one reading with no look-ups, medium and high three readings with look-ups while
 *  the question's token and time budget lasts, settled by `settle` (all the same pick, a majority, or a merge reading).
 *  A low frame whose reading rates the stakes higher gets the two more readings. His notes and the web quotes the frame
 *  asks for are fetched once, before the readings, so every reading has the same material. A chat with no work yet is
 *  fine: the question, his rules and his notes are the material. Never throws: the note says when there is no answer,
 *  and the log has the reason. */
async function consult($: D, s: Snapshot, question: string): Promise<string> {
  const t0 = await $.clock.now()
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  const q = question.slice(0, 4000)
  const line: Record<string, unknown> = { question: q.slice(0, 300) }
  const outside: Outside = { searches: new Map(), usd: 0 }
  let c: Consult | undefined, usage = 0, calls = 0, wCut = 0
  const lookedUp = new Set<string>()
  try {
    // nothing done in this chat yet: no git process is started to measure nothing
    const idle = s.task.calls.length === 0 && s.turn.edits.length === 0
    const m: Measured = idle ? { diff: '', names: '', ci: '', pushHeld: 0, commits: [], pushes: [], diffState: undefined, checks: 'not read (no work in this chat yet)' } : await measured($, repo, s)
    const rulingLines = await rulingsFor($, repo, s.turn.edits.map((p) => p.replaceAll('\\', '/').replace(`${repo.top}/`, '')))
    const ruleText = await rules($, repo, true)
    const system = [{ text: await $.fs.read(`${$.plugin.root}/hooks/kaguya/consult.md`), cache: true as const }, { text: ruleText, cache: true as const }]
    const model = await judgeModel($)
    const lookUp = async (req: string, text: string): Promise<LookupResult> => {
      lookedUp.add(req)
      const l = parseLookup(req)
      return { req, out: l === undefined ? 'refused: not a look-up this program runs' : await runLookup($, repo, l, s.task, text, outside).catch(() => 'failed') }
    }
    const first = dossierOf(s, m, 'D', 'CONSULT', rulingLines, [], 0)
    let frame: Frame | undefined
    if ((await spend($, 'D', 'small')) === undefined) {
      const r = await $.model.complete({ model: FRAME_MODEL, effort: 'low', maxTokens: 2000, timeoutMs: 60000, system: [{ text: FRAME_SYSTEM, cache: true }, { text: ruleText, cache: true }], prompt: `${headTail(first.text, 20000, 8000)}\n\n[Q] ${q}` }).catch(() => undefined)
      if (r?.isAnswered === true) { usage += r.usage.input_tokens + r.usage.output_tokens + (r.usage.cache_creation_input_tokens ?? 0); frame = parseFrame(r.text) }
    }
    // no frame (the call failed or answered no JSON): the stakes are not known, so the depth is the middle one
    let stakes: Level = frame?.stakes ?? 'medium'
    line['frame'] = frame === undefined ? 'failed' : { stakes: frame.stakes, why: frame.stakesWhy.slice(0, 200), options: frame.options.length, notes: frame.notes, search: frame.search }
    // budgets by what is at stake, in time and tokens; a look-up round leaves 3 minutes for the answer
    const deadline = (): number => (stakes === 'low' ? 180000 : 540000)
    const tokenCap = (): number => (stakes === 'low' ? 150000 : stakes === 'medium' ? 600000 : 1200000)
    const room = async (): Promise<boolean> => usage < tokenCap() && (await $.clock.now()) - t0 < deadline() - 180000
    // his notes always (a local read), the web only above low stakes
    const pre: LookupResult[] = []
    const fetchPre = async (web: boolean): Promise<void> => {
      const reqs = [...(frame !== undefined && frame.notes !== '' && !pre.some((x) => x.req.startsWith('NOTES ')) ? [`NOTES ${frame.notes}`] : []), ...(web ? (frame?.search ?? []).map((x) => `SEARCH ${x}`).filter((x) => !pre.some((y) => y.req === x)) : [])]
      pre.push(...(await Promise.all(reqs.map((req) => lookUp(req, first.text)))))
    }
    await fetchPre(stakes !== 'low')
    type Run = { c: Consult | undefined; sections: Map<string, string>; wCut: number; lookups: LookupResult[]; fail?: string }
    // one reading: the dossier, the question, the frame, look-up rounds while the budget lasts; `merge` is the [M] block
    const reading = async (merge: string, deep: boolean, from: readonly LookupResult[] = pre): Promise<Run> => {
      const lookups: LookupResult[] = [...from]
      const build = (left: boolean) => {
        const d = dossierOf(s, m, 'D', 'CONSULT', rulingLines, lookups, left ? 1 : 0)
        return { text: `${d.text}\n\n[Q] ${q}${frame === undefined ? '' : `\n\n${frameBlock(frame)}`}${merge === '' ? '' : `\n\n[M]\n${merge}`}`, sections: new Map(d.sections).set('Q', q).set('RULES', ruleText), wCut: d.wCut }
      }
      let left = deep && (await room()), built = build(left)
      // the loop ends by the budget; 6 rounds only guard against a model that never stops asking
      for (let round = 0; round < 6; round++) {
        if ((await $.clock.now()) - t0 > deadline()) return { c: undefined, ...built, lookups, fail: `time: ${deadline() / 1000} s` }
        const over = await spend($, 'D', 'opus')
        if (over !== undefined) return { c: undefined, ...built, lookups, fail: over }
        calls++
        const r = await $.model.complete({ model, effort: 'high', maxTokens: 8000, timeoutMs: 150000, system, prompt: built.text }).catch((err: unknown) => ({ isAnswered: false as const, reason: String(err) }))
        if ('usage' in r && r.usage !== undefined) usage += (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0)
        if (!r.isAnswered) return { c: undefined, ...built, lookups, fail: `model: ${'reason' in r ? r.reason.slice(0, 200) : 'no answer'}` }
        const got = parseConsult(r.text ?? '')
        if (got === undefined) return { c: undefined, ...built, lookups, fail: 'unparseable answer' }
        if (got.verdict !== 'LOOKUP') return { c: got, ...built, lookups }
        if (!left) return { c: undefined, ...built, lookups, fail: 'asked for look-ups with none left' }
        const asked = built.text
        lookups.push(...(await Promise.all(got.lookups.slice(0, 6).map((req) => lookUp(req, asked)))))
        left = await room()
        built = build(left)
      }
      return { c: undefined, ...built, lookups, fail: 'still asking for look-ups after 6 rounds' }
    }
    // M108 (2026-12-09): one reading gave $1,432 to $2,535 on the same question across runs; above low stakes three
    // readings, and their picks are compared before any one is believed
    let runs = await Promise.all(stakes === 'low' ? [reading('', false)] : [reading('', true), reading('', true), reading('', true)])
    const own = runs[0]?.c?.stakes
    if (runs.length === 1 && own !== undefined && own !== 'low') {
      stakes = higher(stakes, own)
      await fetchPre(true)
      runs = [...runs, ...(await Promise.all([reading('', true), reading('', true)]))]
    }
    const st = settle(runs.map((r) => r.c), frame?.options ?? [])
    let final = st.best === undefined ? undefined : runs[st.best], agreement = st.agreement
    if (final === undefined) line['fail'] = runs.find((r) => r.fail !== undefined)?.fail ?? 'no answer'
    else if (st.merge) {
      // the merge reading sees every reading's look-ups, each once
      const all = [...new Map(runs.flatMap((r) => r.lookups).map((x) => [x.req, x])).values()]
      const merged = await reading(mergeBlock(runs, frame?.options ?? []), false, all)
      if (merged.c === undefined) { agreement = 'split'; line['mergeFail'] = merged.fail ?? 'no answer' }
      else final = merged
    }
    if (final?.c !== undefined) {
      wCut = final.wCut
      const against = majorityFlag(final.c, st.spread, frame?.options ?? [])
      c = withSources(checkConsult({ ...final.c, stakes: higher(stakes, final.c.stakes), agreement, spread: st.spread, flags: against === undefined ? [] : [against] }, final.sections), final.sections, final.lookups)
    }
    line['readings'] = agreement === 'agree' || agreement === 'one' ? agreement : st.spread
    line['readingFails'] = runs.flatMap((r) => (r.fail === undefined ? [] : [r.fail])).slice(0, 3)
  } catch (err) { line['fail'] = String(err).slice(0, 300); c = undefined }
  Object.assign(line, {
    stakes: c?.stakes ?? '', agreement: c?.agreement ?? '', pick: (c?.pick ?? '').slice(0, 40), position: c?.position ?? '', answer: c?.answer ?? '', against: c?.against ?? '', unknown: c?.unknown ?? [], sources: [...new Set(c?.facts.map((f) => f.source) ?? [])],
    factsKept: c?.facts.length ?? 0, factsDropped: c?.dropped ?? 0, flags: c?.flags ?? [], lookups: [...lookedUp].map((x) => x.slice(0, 200)), writtenCut: wCut,
    tokens: usage, calls, searchUsd: Math.round(outside.usd * 1000) / 1000, seconds: Math.round(((await $.clock.now()) - t0) / 1000),
  })
  await logEntry($, repo, 'consults', line).catch(() => undefined)
  if (c === undefined) await logEntry($, repo, 'verdicts', { trigger: 'consult', verdict: 'FAILED', fail: line['fail'] ?? 'no answer' }).catch(() => undefined)
  return noteOfConsult(c)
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
  // the owner's plan of 2026-12-10: with MAKARASTY_KAGUYA=live alone only class A (a push, a publication, text that leaves
  // the machine) is judged at a turn's end; «кагуя вкл» in this chat adds class B (edits, commits). A check by hand reads any
  const chatOn = (await chatState($)) === 'on'
  if (!g.eligible || !(g.cls === 'A' || (chatOn && g.cls === 'B'))) return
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
  // a failed reading is shown only where he switched her on for this chat: there he expects an answer for every report
  if ((v === undefined && !chatOn) || (await mode($)) === 'off') return
  await deliver($, shownOf(v), s, 'submit')
}

/** His prompt after a turn: a doubt re-reads the turn before; a complaint is logged as the recall signal. */
async function atPrompt($: D, text: string): Promise<void> {
  const prev = previous, seq = ownerSeq
  // only after a turn that did work: a doubt about a plain answer has nothing to re-read, and it keeps the calls few
  if ((await mode($)) === 'off' || prev === undefined || !gate(prev.turn).eligible || !chatFacts().mine) return
  const own = ownWords(text).trim()
  if (own === '' || own.length > DOUBT_MAX || (await spend($, 'D', 'small')) !== undefined) return
  const r = await $.model.complete({ model: DOUBT_MODEL, effort: 'low', maxTokens: 8, timeoutMs: 15000, system: [{ text: DOUBT_SYSTEM, cache: true }], prompt: own }).catch(() => undefined)
  const label = r?.isAnswered === true ? parseDoubt(r.text ?? '') : undefined
  if (label === undefined || label === 'OTHER') return
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  await logEntry($, repo, 'triggers', { cls: 'D', label, judged: label === 'DOUBT', previousJudged: judged.has(hash(prev.final)), finalHash: hash(prev.final) })
  if (label !== 'DOUBT') return
  const v = await judge($, prev, 'D', 'DOUBT', 'doubt', 'his doubt')
  if ((v === undefined && (await chatState($)) !== 'on') || (await mode($)) === 'off') return
  await deliver($, shownOf(v), prev, 'submit', seq)
}

// ---- Kaguya's own message, plain Russian for someone who saw nothing of the chat (owner, 2026-12-10, after a blind test on 34 real
// questions in which her clipped notice with bare section tags lost every pair): no internal ids, no option letters, sources by
// name, her whole answer. It is the text of the prompt that reaches the chat, so the person reads it as a message in the thread.
// The words of `why`, demands, proof and question are the judge's own, in the owner's language (prompt.md): not translated here.
type Shown = { notice: string; action?: string }
const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
// what the chat is told under her text (Russian, as the owner reads the whole prompt)
const CHAT_LINE = '(чату: не пересказывай; одна строка, только если не согласен, с фактом)'
const BACK_LINE = '(чату: Кагуя вернула твой отчёт; отключить её в этом чате можно словами «кагуя выкл». По каждому пункту одной строкой: сделано (чем проверено) или оспорено (с фактом). Её текст не пересказывай)'
const LOOK_NAMES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^READ\s+(\S+)/u, (m) => `файл ${m[1] ?? ''}`], [/^GREP\s+(.+)/u, (m) => `поиск по проекту: ${clip(m[1] ?? '', 50)}`], [/^GLOB\b/u, () => 'список файлов проекта'],
  [/^GIT\b/u, () => 'история git'], [/^CI\b/u, () => 'проверки CI'], [/^TURN\b/u, () => 'ход работы чата'], [/^FETCH\s+(\S+)/u, (m) => hostOf(m[1] ?? '')],
  [/^NOTES\b/u, () => 'твои заметки'], [/^SEARCH\s+(.+)/u, (m) => `поиск в интернете: ${clip(m[1] ?? '', 50)}`],
]
const lookName = (req: string): string => { for (const [re, f] of LOOK_NAMES) { const m = re.exec(req.trim()); if (m !== null) return f(m) } return clip(req, 60) }
// what she checked, for «Чем проверено:»: the items she found done and checked, else her look-ups, by name
function checksOf(v: Verdict): string[] {
  const done = v.asked.map(fieldsOf).filter((a) => a['state'] === 'done-checked').map((a) => clip(asText(a['item']), 90)).filter((t) => t !== '')
  return (done.length ? done : v.lookups.map(lookName)).slice(0, 3)
}
function shownOf(v: Verdict | undefined): Shown {
  if (v === undefined) return { notice: 'Кагуя: не смогла проверить (модель не ответила или кончился дневной лимит). Причина записана в журнале.' }
  if (v.verdict === 'PASS') {
    const c = checksOf(v)
    return { notice: `Кагуя: ${v.why}\nЧем проверено: ${c.length ? c.join('; ') : 'прочитала отчёт и ход работы, сверх этого ничего не запускала.'}` }
  }
  const notice = [`Кагуя: ${v.why}`, ...v.demands.map((d, i) => `${i + 1}. ${d.do}\n   Чем доказать: ${d.proof}`),
    ...(v.question ? [`Вопрос: ${v.question}`] : []), ...(v.offer ? [`Предложение: ${v.offer}`] : [])].join('\n')
  return { notice, ...(v.verdict === 'SEND_BACK' && v.demands.length > 0 ? { action: BACK_LINE } : {}) }
}

const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./u, '') } catch { return url } }
// An option's letter is never shown: a «(B)» or «(вариант B)» after the words that already say what it is goes (the first live
// display put the option's text twice, in brackets), and «вариант B» in a sentence becomes «the option's words».
function plain(t: string, options: readonly { id: string; what: string }[]): string {
  const word = (id: string): string | undefined => options.find((o) => o.id === id)?.what
  return t.replace(/\s*\((?:вариант\p{L}*\s+)?([A-F])\)/gu, (m, id: string) => (word(id) === undefined ? m : ''))
    .replace(/(вариант\p{L}*)\s+([A-F])(?![\p{L}\p{N}])/gu, (m, v: string, id: string) => { const w = word(id); return w === undefined ? m : `${v} «${clip(w, 60)}»` })
}
const COUNT: Record<number, string> = { 2: 'двух', 3: 'трёх', 4: 'четырёх', 5: 'пяти' }
const WHICH: Record<number, string> = { 1: 'одно', 2: 'два', 3: 'три', 4: 'четыре', 5: 'пять' }
// a consult is her answer to him and nothing to act on: the pick in a line, her whole answer, why, what would change it, the
// point against, what is not checked, the sources by name, and how the readings split when they did
function noteOfConsult(c: Consult | undefined): string {
  if (c === undefined) return 'Кагуя: не смогла ответить (модель не ответила или кончился дневной лимит). Причина записана в журнале.'
  const opts = c.options, ru = (t: string): string => plain(t, opts)
  const pick = ru(([c.position, opts.find((o) => o.id === c.pick)?.what ?? '', c.answer].find((x) => x !== '') ?? '').replace(/^[A-F][:.)]\s+/u, ''))
  const answer = ru(c.answer.trim())
  const total = c.spread.reduce((n, x) => n + x.readings, 0)
  const name = (p: string): string => opts.find((o) => o.id === p)?.what ?? p
  // `fact.source` is the program's: a site and its URL, a note's title and path, his rules, a file (never the dossier's section id)
  const sources = [...new Set(c.facts.filter((f) => f.source !== '').map((f) => f.source))].slice(0, 6)
  const unknown = c.unknown.map(ru)
  return [`Кагуя: ${pick}`,
    ...(answer !== '' && answer !== pick ? ['', answer] : []),
    ...(c.amount === null ? [] : ['', `Сумма: ${c.amount.sum}${c.amount.unit ? ` ${c.amount.unit}` : ''}${c.amount.items.length ? `. Из чего: ${c.amount.items.map((x) => `${x.what} ${x.amount}`).join('; ')}` : ''}${c.amount.anchor === null ? '' : `. С чего начать: ${c.amount.anchor}`}${c.amount.floor === null ? '' : `. Не ниже: ${c.amount.floor}`}`]),
    '',
    ...(c.winsOn.length ? [`Почему так: ${c.winsOn.map(ru).join('; ')}`] : []),
    ...(c.flip ? [`Что изменит ответ: ${ru(c.flip)}`] : []),
    ...(c.against ? [`Против: ${ru(c.against)}`] : []),
    ...(unknown.length === 1 ? [`Не проверено: ${unknown[0] ?? ''}`] : unknown.length > 1 ? ['Не проверено:', ...unknown.map((u) => `- ${u}`)] : []),
    ...(sources.length ? [`Источники: ${sources.join('; ')}`] : []),
    // readings that did not pick the same thing are said in one plain sentence, never as one confident answer
    ...(c.spread.length > 1 ? [`Прочтения разошлись: из ${COUNT[total] ?? String(total)} прочтений ${c.spread.map((x) => `${WHICH[x.readings] ?? String(x.readings)} за «${name(x.pick)}»`).join(', ')}.`] : []),
    ...(c.dropped > 0 ? [`Отброшено фактов, которых не нашлось в источнике: ${c.dropped}`] : []),
    // the program's own flags (an answer with no source, a high-stakes pick on general knowledge): lines he must read
    ...(c.flags.length === 1 ? [`Внимание: ${c.flags[0] ?? ''}`] : c.flags.length > 1 ? ['Внимание:', ...c.flags.map((x) => `- ${x}`)] : [])].join('\n').replace(/\n{3,}/gu, '\n\n').trim()
}

// ---- delivery. A system notice the plugin appends is not drawn by the desktop app, and while the session is idle it reaches
// the transcript only with the next turn (a live run and the owner's own test, 2026-12-10). So her text travels INSIDE a prompt
// the plugin submits (the app draws it as a message in the thread, and it starts a turn): her text first, then one line for the
// chat. Once per message of his (`backs` for a send-back, `wakes` for what he asked for); the notice is appended instead when
// no prompt may go: a verdict that is only a PASS, one that came after he wrote again, one past its cap.
// A reading ends after the dispatch that started it, so every failure on the way back to the chat leaves a FAILED line in the
// ledger: the first live run (2026-12-10) lost a whole answer with no trace at all.
async function failed($: D, where: string, err: unknown): Promise<void> {
  const repo = await repoOf($).catch((): Repo => ({ top: '', main: '' }))
  await logEntry($, repo, 'verdicts', { trigger: where, verdict: 'FAILED', fail: String(err).slice(0, 300) }).catch(() => undefined)
}
async function append($: D, type: 'system' | 'user', text: string): Promise<void> {
  // a refusal by a plugin above comes back as { deny }, not as a rejection
  await $.session.append({ message: { type, content: [{ type: 'text', text }] } }).then((r) => (r.deny === undefined ? undefined : failed($, `append ${type}`, `refused: ${r.deny}`)), (err: unknown) => failed($, `append ${type}`, err))
}
const say = ($: D, text: string): Promise<void> => append($, 'system', text)
const firstLine = (s: Snapshot): string => clip((s.report ?? s.final).split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '', 80)
/** `submit`: an automatic verdict (a turn's end, his doubt), a prompt only when it sends the report back. `hand`: a check or a
 *  question he asked, always a prompt (the answer is what he waits for). */
async function deliver($: D, shown: Shown, s: Snapshot, how: 'submit' | 'hand', seq = s.seq): Promise<void> {
  const late = ownerSeq !== seq
  // a verdict that comes after he wrote again says which report it is about
  const notice = late ? shown.notice.replace(/^Кагуя:/u, `Кагуя: про отчёт «${firstLine(s)}» (ты уже писал после него):`) : shown.notice
  const prompt = how === 'submit' && shown.action === undefined ? undefined : `${notice}\n\n${shown.action ?? CHAT_LINE}`
  const room = how === 'hand' ? wakes === 0 : backs === 0 && (await mode($)) !== 'off'
  if (prompt === undefined || late || !room) { await say($, notice); return }
  if (how === 'hand') wakes++; else backs++
  await $.prompt.submit({ text: prompt })
}
async function lastVerdicts($: D): Promise<string> {
  const b = await ledger($), repo = await repoOf($).catch((): Repo => ({ top: '', main: '' })), sid = (await $.session.id().catch(() => '')).slice(0, 8)
  const dir = `${b ?? ''}/${projectName(repo.main)}/verdicts`
  const mine = (await $.fs.list(dir).catch(() => [])).map((f) => f.name).filter((n) => n.includes(`-${sid}-`)).sort().slice(-3)
  const lines: string[] = []
  for (const n of mine) {
    try { const o = fieldsOf(JSON.parse(await $.fs.read(`${dir}/${n}`))); lines.push(`${asText(o['ts'])} ${asText(o['verdict'])} (${asText(o['trigger'])}): ${asText(o['why']) || asText(o['fail'])}`) } catch { /* skipped */ }
  }
  return lines.length ? `Кагуя: последние вердикты в этом чате:\n${lines.join('\n')}` : 'Кагуя: в этом чате ещё не было вердиктов'
}
// One by-hand reading per finished turn: a typed /kaguya enters as a prompt and the model may also call the Skill. They
// share one reading and its note is handed over once, so the chat never reads the same verdict twice.
let reading: { snap: Snapshot | undefined, q: string, work: number, handed: boolean } | undefined
/** What a question is answered from: the last finished turn plus the work of the turn running now. A finished hand-over
 *  starts a new `task` object, so the calls of the running turn are not in `previous.task` (the real case: the chat called
 *  the skill mid-turn, right after writing the letter, and the reading saw only the progress line before it). The calls
 *  of this very Skill call are left out. A chat with no work yet gives the empty task: a question needs no turn before it
 *  (owner, 2026-12-10: she answers any question, a breakfast too). */
function liveSnap(): Snapshot {
  const p = previous
  const calls = task.calls.filter((c) => !(c.tool === 'Skill' && /kaguya$/u.test(c.target)))
  if (p?.task === task) return p
  const own = (xs: Task['owner']): Task['owner'] => xs.filter((x) => !(p?.task.owner.includes(x) ?? false))
  const merged: Task = p === undefined ? task : { ...((p.task.first ?? task.first) === undefined ? {} : { first: p.task.first ?? task.first }), owner: [...p.task.owner, ...own(task.owner)], other: [...p.task.other, ...task.other], calls: [...p.task.calls, ...calls], handbacks: [...p.task.handbacks, ...task.handbacks], plan: task.plan, earlier: p.task.earlier, ownerEarlier: p.task.ownerEarlier, files: [...p.task.files.filter((f) => !task.files.some((g) => g.path === f.path)), ...task.files] }
  return { turn: p === undefined ? turn : { ...p.turn, edits: [...p.turn.edits, ...turn.edits] }, task: merged, final: p?.final ?? '', ...(p?.report === undefined ? {} : { report: p.report }), asked: task.owner.at(-1)?.text ?? p?.asked ?? '', at: p?.at ?? 0, said: p?.said ?? said.slice(-4), seq: p?.seq ?? ownerSeq, ...(p?.owner === undefined ? {} : { owner: [...p.owner, ...own(task.owner)] }) }
}
/** The skill and the plain words: `kaguya` / `kaguya check` re-read the turn before; `why` lists the last verdicts; `off` and
 *  `on` switch this chat; anything else, or `asked` (his plain «спроси кагую …»), is the person's question for `consult`. The
 *  keywords are the whole args, so a question that starts with "why" or "on" is still a question. A reading is never awaited:
 *  the chat gets a context line at once and her answer arrives later as her own message (`deliver`). `notice` is what the
 *  person is told now, `context` what the model reads in the same call; undefined when the reading is already handed over. */
type Reply = { context: string; notice?: string }
const SHOWN = "Kaguya's reply is already shown to the person as her own message; do not repeat or retell it."
const replyOf = (notice: string): Reply => ({ notice, context: `${SHOWN} (${notice.split('\n')[0] ?? ''})` })
async function manual($: D, args: string, asked = false): Promise<Reply | undefined> {
  const a = args.trim().toLowerCase()
  const word = (w: string): boolean => !asked && new RegExp(`^(?:${w})[\\s.!?]*$`, 'u').test(a)
  const killed = (await $.env.get('MAKARASTY_KAGUYA')) === 'off'
  if (word('off|выкл\\p{L}*|вимк\\p{L}*')) { await setChat($, 'off'); return replyOf('Кагуя выключена в этом чате') }
  if (word('on|вкл\\p{L}*|увімк\\p{L}*')) {
    if (killed) return replyOf('Кагуя выключена переменной MAKARASTY_KAGUYA=off: в этом чате её не включить')
    await setChat($, 'on')
    return replyOf('Кагуя включена в этом чате: проверяет каждый отчёт о сдаче работы')
  }
  if (word('why')) return replyOf(await lastVerdicts($))
  if (killed) return replyOf('Кагуя выключена переменной MAKARASTY_KAGUYA=off')
  const check = !asked && (a === '' || word('check')), prev = previous
  const snap = check ? prev : liveSnap()
  if (snap === undefined) return replyOf('Кагуя: в этом чате ещё нет законченного хода, который можно перечитать')
  const q = check ? '' : args.trim()
  // the chat often repeats the question through the skill in its own spelling (case, a question mark): the same reading
  const same = q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  // the files written so far are part of the key: a question asked again after more writing in the same turn is a new reading; other calls (a tool search) are not
  const work = snap.turn.edits.length
  if (reading === undefined || reading.snap !== prev || reading.q !== same || reading.work !== work) {
    reading = { snap: prev, q: same, work, handed: false }
    const seq = ownerSeq
    // never awaited: the reading takes minutes and his prompt goes through at once
    void (check
      ? judge($, snap, 'D', 'MANUAL', 'manual', 'by hand').then(shownOf, () => shownOf(undefined)).then((s) => deliver($, s, snap, 'hand', seq))
      : consult($, snap, q).catch(() => noteOfConsult(undefined)).then((text) => deliver($, { notice: text }, snap, 'hand', seq))).catch((err: unknown) => failed($, 'reading', err))
  }
  const r = reading
  if (r.handed) return undefined
  r.handed = true
  return { context: 'Kaguya is reading; her answer will appear as her own message in this chat; do not answer for her.' }
}
// His plain words that ask her opinion, so it never depends on the model choosing to call the skill: «спроси кагую …»,
// «кагуя, как думаешь …», «мнение кагуи …» (Russian, Ukrainian, English). The rest of the message is the question.
const NAME = String.raw`(?:кагу\p{L}*|kaguya)`, SEP = String.raw`[\s,:—–-]+`
const ASKS = [
  new RegExp(String.raw`^\s*(?:спроси|спросите|спитай|спитайте|ask)\s+(?:у\s+)?${NAME}${SEP}([\s\S]+)$`, 'iu'),
  new RegExp(String.raw`^\s*${NAME}${SEP}(?:как\s+(?:ты\s+)?(?:думаешь|считаешь)|як\s+(?:ти\s+)?(?:думаєш|вважаєш)|what\s+do\s+you\s+think)${SEP}([\s\S]+)$`, 'iu'),
  new RegExp(String.raw`^\s*(?:мнение|мнения|думка|думку|opinion\s+of)\s+${NAME}${SEP}([\s\S]+)$`, 'iu'),
  new RegExp(String.raw`^\s*kaguya['’]s\s+opinion(?:\s+(?:on|about))?${SEP}([\s\S]+)$`, 'iu'),
]
const plainAsk = (text: string): string | undefined => ASKS.map((re) => re.exec(text)?.[1]?.trim()).find((q) => q !== undefined && q !== '')

export const register: Register = (on) => {
  task = freshTask(); turn = freshTurn(); turnNo = 0; previous = undefined; said = []; firstSeen = false; chat = undefined; chatRead = false; ownerSeq = 0; backs = 0; wakes = 0; lastEnd = 0; prunedDay = ''; judged.clear(); reading = undefined

  // Who opened the turn: only composer and bridge prompts are his words; the rest is data about the turn.
  on('prompt.submit', { text: /[\s\S]?/u }, async ($, e, next) => {
    const kind = e.origin?.kind ?? 'unclassified'
    // counted before any reading starts: a reading started by this prompt is not "late" for it
    if (ownerOrigin(kind)) ownerSeq++
    const slash = /<command-name>\/?(?:makarasty-tools:)?kaguya<\/command-name>/u.test(e.text) ? /<command-args>([\s\S]*?)<\/command-args>/u.exec(e.text)?.[1] ?? ''
      : /^\s*\/(?:makarasty-tools:)?kaguya(?:\s+([\s\S]*))?$/u.exec(e.text)?.[1] ?? (/^\s*\/(?:makarasty-tools:)?kaguya\s*$/u.test(e.text) ? '' : undefined)
        // «кагуя выкл» typed as plain words switches her off at once, not only when the model calls the skill
        ?? /^\s*(?:кагуя|kaguya)[\s,]+((?:выкл|вимк|off|вкл|увімк|on)\p{L}*)[\s.!]*$/iu.exec(ownWords(e.text))?.[1]
    // «спроси кагую …» and the like are a question for her, whatever the chat does with the skill
    const asked = slash === undefined && (ownerOrigin(kind) || kind === 'sdk') ? plainAsk(ownWords(e.text)) : undefined
    const cmd = slash ?? asked
    // A typed /kaguya: the context can only ride in with the prompt. The reading itself is not awaited (2026-12-10): the
    // prompt goes through at once and her answer is appended as her own message when the reading ends. The reading starts
    // here because command.run, run first, may not carry context (e2e runs of 2026-12-07: the engine drops it).
    const reply = cmd === undefined ? undefined : await manual($, cmd, asked !== undefined).catch(() => undefined)
    const out = await next(reply === undefined ? e : { ...e, context: [...(e.context ?? []), reply.context] })
    if (reply?.notice !== undefined) await say($, reply.notice)
    if (!('deny' in out)) {
      const at = await $.clock.now()
      if (!firstSeen) { firstSeen = true; task.first = { at, text: ownWords(e.text).slice(0, 8000), origin: kind } }
      if (ownerOrigin(kind)) {
        backs = 0; wakes = 0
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
      const reply = await manual($, asText(input['args'])).catch(() => undefined)
      if (reply?.notice !== undefined) await say($, reply.notice)
      if (reply !== undefined) return { ...r, context: [...(r.context ?? []), reply.context] }
    }
    return r
  }).catch((_$, e, next) => next(e))

  // The end of an answered main turn. The judgement starts after the turn is over and is never awaited.
  on('turn.complete', { reason: 'answer' }, async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined) return r
    const snap: Snapshot = { turn, task, final: e.answer, asked: task.owner.at(-1)?.text ?? task.first?.text ?? '', at: await $.clock.now().catch(() => 0), said: said.slice(-4), seq: ownerSeq }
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
