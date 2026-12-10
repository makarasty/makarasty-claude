import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import { asText, field, fieldsOf, has } from './narrow.mts'

// A mark at the start of the chat's sidebar title, one colour for what the chat needs from him, none when it is done.
// The app's own dots go out once the chat is opened; a title stays (owner, 2026-12-02: «в названии все время висело»;
// «шарик эмоджика ... неплох, если он будет правильно сделан»). Every desktop chat (see `enabled`); off with MAKARASTY_TITLE_STATUS=off.
// Colours per need (owner, 2026-12-09: «чтобы я не обращал никакого внимания на чаты, которые не имеют этого кружочка»;
// yellow works, red is an urgent error): a chat that stopped with work left and asked nothing kept no mark before.
// Pitfalls other status tools hit, from their issues and changelogs (2026-12-02 research): an interrupt must clear the
// mark (turn.complete carries isAborted, unlike a Stop hook); a parent is not done while its background agents run;
// an older event must not overwrite a newer one (writes go through one queue and apply the latest wish); the app's
// auto-titler may rewrite the title (the mark is re-applied on the title read anew each time).
export const WORK = '🟡' // works, its own background work included
export const ANSWER = '🔵' // waits for his answer in the chat: a question, a choice, an approval
export const ACTION = '🟣' // waits for a step only he can do: open a page or file, run a command, sign in, send a text
export const STUCK = '🟠' // stopped with work left and asked nothing: another chat, a refused push, red CI, open steps
export const ERROR = '🔴' // the turn broke off with an error: it needs a «продолжай»
type Mark = typeof WORK | typeof ANSWER | typeof ACTION | typeof STUCK | typeof ERROR | ''
const MARKS = /^(?:(?:🟡|🔵|🟣|🟠|🔴)\s*)+/u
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
// A page for him lands on the Desktop (the report skill's own usage: "<Desktop>/<Topic>.html"); a build into a scratch or
// test folder is the chat's own check (2026-12-10: the report-shell chat stayed 🟣 while rebuilding its sample pages).
const FOR_HIM = /[\\/]Desktop[\\/][^\\/"'\n]+\.html\b/u
export const endsOnQuestion = (answer: string): boolean => /\?[\s*_)»"'`]*$/u.test(answer.trim().split('\n').filter((l) => l.trim() !== '').at(-1) ?? '')

// The rest is read from the final message by one small-model label, in any language: words alone cannot tell "pushed"
// from "the commits wait locally for the last chat to push them" (the 2026-12-09 chat he showed kept no mark).
export const STATUS_SYSTEM = `You read the last message a coding assistant wrote to a person at the end of its turn. The message can be
in any language or a mix (Russian, Ukrainian, English, voice dictation). Decide what the chat needs from the person now.
Judge what it does, not which words it uses. Answer with exactly one label and nothing else.

DONE     The task is finished, or this is only an answer, an explanation or a note. Nothing waits on the person.
         Lines that say what was not checked do not change this.
ANSWER   It asks the person to answer, choose, approve or confirm something before it goes on, even without a
         question mark ("say which one", "жду твоего слова"), or offers a next step and waits for his word
         ("if you want, I will ...", "say so and I will change it", "name the project and I will start it").
ACTION   The person must do a step himself: run a command, sign in, restart an app, open and look at a page,
         file or screen, press something in another app, send a text it wrote for him, tell someone something
         ("only you can tell him", "worth passing to Rost"), or run a cleanup it names ("can go to the bin with X").
STUCK    The task is not finished and nothing is asked: it stopped on an obstacle (another chat, a refused or
         blocked command, a failing test or CI, missing access), left planned steps undone, or waits for
         something that is not running.
RUNNING  It says its own background work is still running and it will go on by itself when that ends.`
export const STATUS_MODEL = 'sonnet'
const LABEL_MARK: Record<string, Mark> = { DONE: '', ANSWER, ACTION, STUCK, RUNNING: WORK }
/** The mark a label reply names, or undefined when the reply holds no label. */
export const markOfLabel = (reply: string): Mark | undefined => LABEL_MARK[/[A-Z]{4,}/u.exec(reply.trim().toUpperCase())?.[0] ?? '']
// A short final ("Готово.", "Запушено.") waits on nobody unless it asks, and a question is caught above without a call.
export const LABEL_MIN = 60
export const statusPrompt = (asked: string, final: string): string => {
  const body = final.length > 3000 ? `${final.slice(0, 1200)}\n…\n${final.slice(-1800)}` : final
  return `The person's last message:\n${asked.slice(0, 600)}\n\nThe assistant's last message:\n${body}`
}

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
// A question to him stays open over turns a task notification began: on 2026-12-09 two chats asked him, a background
// agent's end began the next turn, and that turn ended with no question and took the mark off.
let questioned = false // a wrap_up asked him something or said it is blocked on him, or a final ended on a question
let notice = false // the prompt that begins the next turn is a task notification, not his or another chat's message
let ownBackground = false // this turn started a background shell or a monitor: a "will go on by itself" can be true
let asked = '' // the prompt that began this turn, for the label
let turnNo = 0 // a label that comes back after a newer turn began is dropped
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
// A page or file made for him to read keeps 🟣 over later turns until his answers from it come back: 2026-12-07 a report
// page with four questions went white after his next «Да, пушь» turn («я обязан был посмотреть HTML-документ»).
let pagePending = false
// The page runtime of 1.20.127 (page.ts answersText) copies "<chat name>\n<n>. <question>: <answer>" with no header phrase,
// so the numbered "n. …: …" line counts too (2026-12-10: his pasted answers left a chat 🟣 for good).
export const PAGE_ANSWERS = /мои ответы со страницы|my answers from the page|^\s*\d+\.\s[^\n]*:\s*\S/mu

// What the phone's finish line needs (gates.ts, at the Stop): whose chat, its name, what it did, whether it waits on him, how long the turn ran.
export const chatFacts = (): { mine: boolean; title: string; recap: string; waits: boolean; ms: number | undefined; startedAt: number | undefined } => ({ mine: mine === true || typed, title: bareTitle, recap, waits, ms: turnMs, startedAt })

// Every chat in his sidebar gets the mark, a chat another session started included: on 2026-12-09, 7 of the chats
// that waited on him showed none because a hub had started them and the "he typed here" memory was lost on a reload [M114].
// `mine` still decides the phone's finish line and Kaguya (chatFacts); it is asked here, on the first write.
async function enabled($: Dollar, lookup = true): Promise<boolean> {
  if (off || (await $.env.get('MAKARASTY_TITLE_STATUS')) === 'off') return false
  // Outside the desktop app (a terminal, a headless run) there is no sidebar and no tool to ask.
  if (!has(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))) return false
  if (lookup && mine === undefined) {
    const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
    let row: unknown
    try { row = passed(r) ? JSON.parse(textOf(r)) : undefined } catch { row = undefined }
    // a failed read is asked again next time, never remembered as "not mine"
    if (row !== undefined) {
      const parent = field(row, 'parentSessionId')
      mine = typeof parent !== 'string' || parent === '' || field(row, 'pinned') === true
    }
  }
  return true
}

// The title is read every time, never remembered: the chat's own rename and the app's auto-titler both drop the mark.
// Taking a mark off asks nothing more: the clear at a load retries a failed read, and an extra read there spent its tries.
async function write($: Dollar): Promise<void> {
  landed = false
  if (!(await enabled($, wish !== ''))) return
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

// The label is asked after the turn has ended, never holding it; the title stays yellow the few seconds it takes. A label
// that fails leaves no mark, as before the colours.
async function labelled($: Dollar & Pick<EngineInterface, 'model'>, final: string): Promise<void> {
  const no = turnNo
  let mark: Mark = ''
  if (final.length >= LABEL_MIN && (await enabled($))) {
    const l = await $.model.complete({ model: STATUS_MODEL, effort: 'low', maxTokens: 8, timeoutMs: 15000, system: [{ text: STATUS_SYSTEM, cache: true }], prompt: statusPrompt(asked, final) }).catch(() => undefined)
    mark = (l?.isAnswered === true ? markOfLabel(l.text ?? '') : undefined) ?? ''
    // "it goes on by itself" with nothing of its own running would stay yellow for good: it is stuck instead
    if (mark === WORK && !ownBackground) mark = STUCK
  }
  if (no === turnNo) await show($, mark)
}

export const register: Register = (on) => {
  on('session.start', { cwd: ANY }, async ($, e, next) => {
    // A chat reopened after a crash or a closed app, or reloaded idle, may still carry the mark of a turn that never ended.
    void clearAtStart($, 4)
    return next(e)
  }).catch((_$, e, next) => next(e))

  // A compaction of an idle chat is his /compact: he dealt with the chat, so its question or page no longer waits
  // (2026-12-10: a handed-off chat he compacted kept 🔵 «хотя он уже компактнут и не нужен»). An auto-compaction mid-turn
  // leaves the yellow alone.
  on('classic.SessionStart', { source: 'compact' }, async ($, e, next) => {
    if (wish !== WORK) {
      questioned = pagePending = false
      void show($, '')
    }
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.start', { text: ANY }, async ($, e, next) => {
    if (!notice) questioned = false
    waits = ownBackground = false
    asked = e.text
    turnNo++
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
      void show($, ANSWER)
      const r = await next(e)
      void show($, WORK)
      return r
    }
    // A Stop-time check that sends the chat back continues the turn with no turn.start: any main-loop call is work.
    if (wish !== WORK || (await $.clock.now().catch(() => 0)) - wroteAt > RECHECK_MS) void show($, WORK)
    const r = await next(e)
    if (!passed(r)) return r
    if (e.tool === 'Agent' && launchedAsync(textOf(r))) unreported = true
    const i = fieldsOf(e)
    if (e.tool === 'mcp__ccd_session_mgmt__set_session_title' && i['session_id'] === 'self') void show($, wish)
    if (e.tool === 'mcp__ccd_turn__wrap_up') recap = asText(i['recap'] ?? '').trim()
    if (e.tool === 'mcp__ccd_turn__wrap_up' && (asText(i['ask'] ?? '').trim() !== '' || i['blocked'] === true)) waits = questioned = true
    // What wakes this chat again by itself: a background shell or monitor ends, a session it started or messaged reports back.
    if (/^(Monitor|SendMessage|mcp__ccd_session__start_session)$/u.test(e.tool) || ((e.tool === 'Bash' || e.tool === 'PowerShell') && i['run_in_background'] === true)) ownBackground = true
    if (e.tool === 'SendUserFile' || (e.tool === 'Artifact' && (i['action'] === undefined || i['action'] === 'publish'))) waits = pagePending = true
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && PAGE.test(asText(i['command'] ?? '')) && FOR_HIM.test(asText(i['command'] ?? ''))) waits = pagePending = true
    return r
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: ANY }, async (_$, e, next) => {
    notice = e.origin.kind === 'task-notification'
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
    if (e.reason !== 'answer') { void show($, ERROR); return r }
    if (endsOnQuestion(e.answer)) questioned = true
    if (questioned) { void show($, ANSWER); return r }
    if (pagePending) { void show($, ACTION); return r }
    const busy = await $.agent.list().then((rows) => rows.some((a) => a.parentId === undefined && BUSY.has(a.status)), () => undefined)
    if (busy ?? unreported) { void show($, WORK); return r }
    void labelled($, e.answer.trim()).catch(() => undefined)
    return r
  }).catch((_$, e, next) => next(e))
}
