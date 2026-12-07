import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import { asText, field, fieldsOf, has } from './narrow.mts'

// A mark at the start of the chat's sidebar title: 🟡 while it works, 🔵 while it waits for the person, none when done.
// The app's own dots go out once the chat is opened; a title stays (owner, 2026-12-02: «в названии все время висело»;
// «шарик эмоджика ... неплох, если он будет правильно сделан»). Only his chats (see `mine`); off with MAKARASTY_TITLE_STATUS=off.
// Pitfalls other status tools hit, from their issues and changelogs (2026-12-02 research): an interrupt must clear the
// mark (turn.complete carries isAborted, unlike a Stop hook); a parent is not done while its background agents run;
// an older event must not overwrite a newer one (writes go through one queue and apply the latest wish); the app's
// auto-titler may rewrite the title (the mark is re-applied on the title read anew each time).
export const WORK = '🟡'
export const WAIT = '🔵'
type Mark = typeof WORK | typeof WAIT | ''
const MARKS = /^(?:(?:🟡|🔵)\s*)+/u
export const titled = (title: string, mark: Mark): string => {
  const bare = title.replace(MARKS, '').trim()
  return mark === '' ? bare : `${mark} ${bare}`
}

// Whether a background agent is still working is asked of the engine at the turn's end (`$.agent.list()`), not worked out
// from notices: an end notice often arrives as a mid-turn attachment or a hand-back message with no task id, and a hook that
// counted only the notices it read kept 52 % of such chats yellow for good (2026-12-07, 175 turn ends measured in transcripts).
const BUSY = new Set<string>(['pending', 'running', 'waiting'])
// Only if the engine's list is unavailable: an Agent result that says it launched in the background (a foreground agent's
// result also carries "agentId: …" and never reports an end), until a task-notification prompt arrives. One notice clears
// every agent then, which is the limit of this fallback.
const LAUNCHED = /^Async agent launched/u
export const launchedAsync = (text: string): boolean => LAUNCHED.test(text.trim())

// What makes a finished turn wait on the person: a question or a page to look at.
const PAGE = /\bnode\b[^\n|;&]*[\s"'/\\](?:report|shots)\.mts\b/u
export const endsOnQuestion = (answer: string): boolean => /\?[\s*_)»"'`]*$/u.test(answer.trim().split('\n').filter((l) => l.trim() !== '').at(-1) ?? '')

// One hook per event may go without a matcher in a module, and the inbox and the loop guard hold those: these match all.
const ANY = /[\s\S]*/u

type Text = { text?: string | undefined; result?: unknown }
const textOf = (r: Text): string => r.text ?? asText(r.result ?? '')
const passed = (r: ToolCallResult): boolean => r.deny === undefined && r.isError !== true
const failed = (): ToolCallResult => ({ deny: 'failed' })
type Dollar = Pick<EngineInterface, 'env' | 'tool' | 'clock'>
// The app's auto-titler can rename a chat during its first turn and drop the mark: a working chat re-reads its title
// at most this often while it calls tools.
const RECHECK_MS = 20_000

// One chat per hooks process: its state lives here, as the inbox's does.
// His: no parent, pinned, or he typed in it. A chat a handoff relaunched has a parent and is his all the same
// (2026-12-02: «UI: polish pass, last 6 of 87», pinned, parent set, detached); a chat a hub started is not, until he writes there.
let mine: boolean | undefined // asked once: undefined until then
let typed = false
let off = false // the person declined a rename, or the app refused one: leave this chat alone
let wish: Mark = ''
let writing = false // this hook's own get/set calls pass through its own tool.call hook (only the calling frame is skipped)
let waits = false // this turn asked or showed a page
let unreported = false // fallback only: a background agent was launched and no task notification has come since
let turnMs: number | undefined // how long the turn that just ended ran, for the phone's finish line; unknown until the turn ends
// When this turn began. The Stop that sends the finish line runs before turn.complete reports turnMs, so without it every
// short turn read as "length unknown" and was sent (2026-12-07: three lines of 20-40 s turns reached his phone after the fix).
let startedAt: number | undefined
let queue: Promise<void> = Promise.resolve()
let wroteAt = 0
let bareTitle = '' // the title as last read, without the mark
let recap = '' // this turn's end-of-turn recap: the finish line on his phone says what the chat did with it
let landed = false // the last write left the title as wished (read back or renamed)
// A page or file made for him to read keeps 🔵 over later turns until his answers from it come back: 2026-12-07 a report
// page with four questions went white after his next «Да, пушь» turn («я обязан был посмотреть HTML-документ»).
let pagePending = false
export const PAGE_ANSWERS = /мои ответы со страницы|my answers from the page/u

// What the phone's finish line needs (gates.ts, at the Stop): whose chat, its name, what it did, whether it waits on him, how long the turn ran.
export const chatFacts = (): { mine: boolean; title: string; recap: string; waits: boolean; ms: number | undefined; startedAt: number | undefined } => ({ mine: mine === true || typed, title: bareTitle, recap, waits, ms: turnMs, startedAt })

async function enabled($: Dollar): Promise<boolean> {
  if (off || (await $.env.get('MAKARASTY_TITLE_STATUS')) === 'off') return false
  // Outside the desktop app (a terminal, a headless run) there is no sidebar and no tool to ask.
  if (!has(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))) return false
  if (mine === undefined) {
    const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
    let row: unknown
    try { row = passed(r) ? JSON.parse(textOf(r)) : undefined } catch { row = undefined }
    if (row === undefined) return typed // a failed read is asked again next time, never remembered as "not mine"
    const parent = field(row, 'parentSessionId')
    mine = typeof parent !== 'string' || parent === '' || field(row, 'pinned') === true
  }
  return mine || typed
}

// The title is read every time, never remembered: the chat's own rename and the app's auto-titler both drop the mark.
// Taking a mark off needs no "his chat" check: only this hook puts one there. After /reload-plugins the module starts
// with nothing remembered (no typed prompt yet), and two chats he had finished kept 🟡 (owner, 2026-12-07).
async function allowed($: Dollar, want: Mark): Promise<boolean> {
  if (want !== '') return enabled($)
  return !off && (await $.env.get('MAKARASTY_TITLE_STATUS')) !== 'off' && has(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))
}

async function write($: Dollar): Promise<void> {
  landed = false
  if (!(await allowed($, wish))) return
  const want = wish // read after the await: a newer wish set meanwhile is the one to write
  wroteAt = await $.clock.now().catch(() => 0)
  const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
  let title = ''
  try { title = passed(r) ? asText(field(JSON.parse(textOf(r)), 'title') ?? '') : '' } catch { title = '' }
  if (title.trim() === '') return
  bareTitle = titled(title, '')
  const next = titled(title, want)
  if (next === title) { landed = true; return }
  const w = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__set_session_title', session_id: 'self', title: next }).catch(() => undefined)
  if (w === undefined) return // a call that threw (the app busy or gone) is tried again at the next write
  // The app answers a rename with «Renamed this session to "…"» (seen 2026-12-02); anything else is a refusal or a
  // decline, and asking again each turn would put its consent dialog in front of him every time.
  if (!passed(w) || !textOf(w).startsWith('Renamed')) off = true
  else landed = true
}

// A load or reload of the plugin in an idle chat has no turn to end, so the clear at session.start is its only chance: a
// read or rename that fails then (the app still busy with the reload) is tried again a few times, while no turn has begun.
export const CLEAR_RETRY_MS = 15_000
async function clearAtStart($: Pick<EngineInterface, 'env' | 'tool' | 'clock'>, left: number): Promise<void> {
  await show($, '')
  if (landed || wish !== '' || left <= 0) return
  $.clock.after(CLEAR_RETRY_MS, () => { if (wish === '') void clearAtStart($, left - 1) })
}

// One queue: each write applies the latest wish, so a late event never wins over a newer one.
function show($: Dollar, mark: Mark): Promise<void> {
  wish = mark
  queue = queue.then(async () => {
    writing = true
    try { await write($) } finally { writing = false }
  }).catch(() => undefined)
  return queue
}

export const register: Register = (on) => {
  on('session.start', { cwd: ANY }, async ($, e, next) => {
    // A chat reopened after a crash or a closed app, or reloaded idle, may still carry the mark of a turn that never ended.
    void clearAtStart($, 4)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.start', { text: ANY }, async ($, e, next) => {
    waits = false
    recap = ''
    turnMs = undefined
    startedAt = await $.clock.now().catch(() => undefined)
    void show($, WORK)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: ANY }, async ($, e, next) => {
    if (typeof field(e, 'agentId') === 'string' && field(e, 'agentId') !== '') return next(e)
    if (writing && /^mcp__ccd_session_mgmt__(get_session|set_session_title)$/u.test(e.tool)) return next(e)
    // A dialog open on the person: blue while it waits, yellow again once answered.
    if (e.tool === 'AskUserQuestion') {
      void show($, WAIT)
      const r = await next(e)
      void show($, WORK)
      return r
    }
    // A Stop-time check that sends the chat back continues the turn with no turn.start: any main-loop call is work.
    if (wish !== WORK || (mine === true && (await $.clock.now().catch(() => 0)) - wroteAt > RECHECK_MS)) void show($, WORK)
    const r = await next(e)
    if (!passed(r)) return r
    if (e.tool === 'Agent' && launchedAsync(textOf(r))) unreported = true
    const i = fieldsOf(e)
    if (e.tool === 'mcp__ccd_session_mgmt__set_session_title' && i['session_id'] === 'self') void show($, wish)
    if (e.tool === 'mcp__ccd_turn__wrap_up') recap = asText(i['recap'] ?? '').trim()
    if (e.tool === 'mcp__ccd_turn__wrap_up' && asText(i['ask'] ?? '').trim() !== '') waits = true
    if (e.tool === 'SendUserFile' || (e.tool === 'Artifact' && (i['action'] === undefined || i['action'] === 'publish'))) waits = pagePending = true
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && PAGE.test(asText(i['command'] ?? ''))) waits = pagePending = true
    return r
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: ANY }, async (_$, e, next) => {
    if (e.origin.kind === 'task-notification') unreported = false
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') { typed = true; if (PAGE_ANSWERS.test(e.text)) pagePending = false }
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.complete', { reason: ANY }, async ($, e, next) => {
    if (has(e.agentId)) return next(e)
    turnMs = e.durationMs // before next: the Stop checks run under it and read this
    const r = await next(e)
    // A Stop check that sends the chat back keeps it working.
    if (field(r, 'block') !== undefined) { void show($, WORK); return r }
    if (e.isAborted) { void show($, ''); return r }
    if (e.reason !== 'answer' || waits || pagePending || endsOnQuestion(e.answer)) { void show($, WAIT); return r }
    const busy = await $.agent.list().then((rows) => rows.some((a) => a.parentId === undefined && BUSY.has(a.status)), () => undefined)
    void show($, (busy ?? unreported) ? WORK : '')
    return r
  }).catch((_$, e, next) => next(e))
}
