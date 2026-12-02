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

// A background agent this chat started, and the notices that say it ended. Only an Agent result that says it launched in
// the background counts: a foreground agent's result also ends on "agentId: …" and never gets a notice, and a background
// shell (a dev server, a watcher) never reports an end; either would keep the chat yellow for good.
const LAUNCHED = /agentId: ([A-Za-z0-9_-]{6,})/gu
const ENDED = /<task-id>([A-Za-z0-9_-]{6,})<\/task-id>[\s\S]{0,400}?<status>(?:completed|failed|killed|stopped|cancelled|error)<\/status>/gu
export const launchedIn = (text: string): string[] => (/^Async agent launched/u.test(text.trim()) ? [...text.matchAll(LAUNCHED)].map((m) => m[1] ?? '').filter((id) => id !== '') : [])
export const endedIn = (text: string): string[] => [...text.matchAll(ENDED)].map((m) => m[1] ?? '').filter((id) => id !== '')

// What makes a finished turn wait on the person: a question or a page to look at.
const PAGE = /\bnode\b[^\n|;&]*[\s"'/\\](?:report|proof)\.mts\b/u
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
const running = new Set<string>() // background agents and commands this chat started that have not reported back
let queue: Promise<void> = Promise.resolve()
let wroteAt = 0
let bareTitle = '' // the title as last read, without the mark
let recap = '' // this turn's end-of-turn recap: the finish line on his phone says what the chat did with it

// What the phone's finish line needs (gates.ts, at the Stop): whose chat, its name, what it did, whether it waits on him.
export const chatFacts = (): { mine: boolean; title: string; recap: string; waits: boolean } => ({ mine: mine === true || typed, title: bareTitle, recap, waits })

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
async function write($: Dollar): Promise<void> {
  if (!(await enabled($))) return
  const want = wish
  wroteAt = await $.clock.now().catch(() => 0)
  const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
  let title = ''
  try { title = passed(r) ? asText(field(JSON.parse(textOf(r)), 'title') ?? '') : '' } catch { title = '' }
  if (title.trim() === '') return
  bareTitle = titled(title, '')
  const next = titled(title, want)
  if (next === title) return
  const w = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__set_session_title', session_id: 'self', title: next }).catch(() => undefined)
  if (w === undefined) return // a call that threw (the app busy or gone) is tried again at the next write
  // The app answers a rename with «Renamed this session to "…"» (seen 2026-12-02); anything else is a refusal or a
  // decline, and asking again each turn would put its consent dialog in front of him every time.
  if (!passed(w) || !textOf(w).startsWith('Renamed')) off = true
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
    // A chat reopened after a crash or a closed app may still carry the mark of a turn that never ended.
    void show($, '')
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.start', { text: ANY }, async ($, e, next) => {
    waits = false
    recap = ''
    for (const id of endedIn(e.text)) running.delete(id)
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
    if (e.tool === 'Agent') for (const id of launchedIn(textOf(r))) running.add(id)
    const i = fieldsOf(e)
    if (e.tool === 'mcp__ccd_session_mgmt__set_session_title' && i['session_id'] === 'self') void show($, wish)
    if (e.tool === 'mcp__ccd_turn__wrap_up') recap = asText(i['recap'] ?? '').trim()
    if (e.tool === 'mcp__ccd_turn__wrap_up' && asText(i['ask'] ?? '').trim() !== '') waits = true
    if (e.tool === 'SendUserFile' || (e.tool === 'Artifact' && (i['action'] === undefined || i['action'] === 'publish'))) waits = true
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && PAGE.test(asText(i['command'] ?? ''))) waits = true
    return r
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: ANY }, async (_$, e, next) => {
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') typed = true
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.complete', { reason: ANY }, async ($, e, next) => {
    const r = await next(e)
    if (has(e.agentId)) return r
    // A Stop check that sends the chat back keeps it working.
    if (field(r, 'block') !== undefined) { void show($, WORK); return r }
    if (e.isAborted) { void show($, ''); return r }
    if (e.reason !== 'answer' || waits || endsOnQuestion(e.answer)) { void show($, WAIT); return r }
    // A notice delivered into the running turn raises no turn.start: read this turn's messages for the ends.
    if (running.size) for (const m of await $.session.messages().catch(() => [])) for (const id of endedIn(m.text)) running.delete(id)
    void show($, running.size ? WORK : '')
    return r
  }).catch((_$, e, next) => next(e))
}
