import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import { asText, field, fieldsOf, has } from './narrow.mts'
import { configDir } from './consent.ts'
import { STATUS_MARKS, STATUS_MODEL, STATUS_SYSTEM, statusPrompt } from './title-status-label.mts'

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
export const titled = (title: string, mark: Mark): string => {
  const bare = title.replace(STATUS_MARKS, '').trim()
  return mark === '' ? bare : `${mark} ${bare}`
}

// Whether a background agent is still working is asked of the engine at the turn's end (`$.agent.list()`), not worked out
// from notices: an end notice often arrives as a mid-turn attachment or a hand-back message with no task id, and a hook that
// counted only the notices it read kept 52 % of such chats yellow for good (2026-12-07, 175 turn ends measured in transcripts).
const BUSY = new Set<string>(['pending', 'running', 'waiting'])
// The engine's agent list is not enough: an agent that handed its work to a background shell of its own and stopped is no
// longer busy there, while the app still shows it and the shell runs (2026-12-10: the Kaguya chat lost 🟡 at 15:59 with
// two coder agents and a 15-minute replay still running). The Stop hook's `background_tasks` lists every task in flight.
const AGENT_TASK = /agent|workflow/iu
const LIVE_TASK = /^(running|pending)$/iu
// A shell that polls until something happens (another chat's commit, a CI run, a free test slot) wakes the chat when it
// ends, so a final that waits on it is not stuck whatever the label reads; a dev server or a test run is no such wait.
// 2026-12-14: «Wait until the other chat commits» (`until …; do sleep 20; done`) ran while the title showed 🟠.
const POLL = /\b(?:until|while)\b[^\n]*\b(?:sleep|Start-Sleep)\b/iu
const WAIT_WORDS = /^\s*(?:wait|жд|дожд)/iu
export const isWaiter = (command: string, description: string): boolean => POLL.test(command) || WAIT_WORDS.test(description)
type InFlight = { agents: number; shells: number; waiters: number }
export const inFlight = (tasks: unknown): InFlight | undefined => {
  if (!Array.isArray(tasks)) return undefined
  const live = tasks.filter((t) => LIVE_TASK.test(asText(field(t, 'status') ?? '')))
  const agents = live.filter((t) => AGENT_TASK.test(asText(field(t, 'type') ?? ''))).length
  const waiters = live.filter((t) => /monitor/iu.test(asText(field(t, 'type') ?? '')) || isWaiter(asText(field(t, 'command') ?? ''), asText(field(t, 'description') ?? ''))).length
  return { agents, shells: live.length - agents, waiters }
}
// Only if neither list can be read: an Agent result that says it launched in the background (a foreground agent's result
// also carries "agentId: …" and never reports an end), until the notice or hand-back that names its id.
const LAUNCHED = /^Async agent launched/u
export const launchedAsync = (text: string): boolean => LAUNCHED.test(text.trim())
export const launchedId = (text: string): string => /\bagentId:\s*(\w+)/u.exec(text)?.[1] ?? ''
export const endedIds = (text: string): string[] => [...text.matchAll(/<task-id>(\w+)<\/task-id>|<agent-message from="(\w+)"/gu)].map((m) => m[1] ?? m[2] ?? '')

// What makes a finished turn wait on the person: a question or a page to look at.
const PAGE = /\bnode\b[^\n|;&]*[\s"'/\\](?:report|shots)\.mts\b/u
// A page for him lands on the Desktop (the report skill's own usage: "<Desktop>/<Topic>.html"); a build into a scratch or
// test folder is the chat's own check (2026-12-10: the report-shell chat stayed 🟣 while rebuilding its sample pages).
// Read from what the script printed («wrote <path>», shots.mts «<path> (n blocks…)»), not from the command: a command
// that only carries the words (a heredoc writing a test) built nothing (2026-12-14: this hook's own fix chat went 🟣).
const FOR_HIM = /[\\/]Desktop[\\/][^\\/"'\n]+\.html\b/u
// report.mts puts finished work into the shared day page and only a page with an open choice under «❓ …» (report
// SKILL.md); a build that wrote the day page alone waits on nobody (2026-12-14: «итог лежит в ✅ Сделано» stayed 🟣).
export const dayPageOnly = (out: string): boolean => /wrote [^\n]*✅ Сделано — \d{4}-\d{2}-\d{2}\.html/u.test(out) && !out.includes('❓')
export const endsOnQuestion = (answer: string): boolean => /\?[\s*_)»"'`]*$/u.test(answer.trim().split('\n').filter((l) => l.trim() !== '').at(-1) ?? '')

const LABEL_MARK: Record<string, Mark> = { DONE: '', ANSWER, ACTION, STUCK, RUNNING: WORK }
/** The mark a label reply names, or undefined when the reply holds no label. */
export const markOfLabel = (reply: string): Mark | undefined => LABEL_MARK[/[A-Z]{4,}/u.exec(reply.trim().toUpperCase())?.[0] ?? '']
// A short final ("Готово.", "Запушено.") waits on nobody unless it asks, and a question is caught above without a call.
export const LABEL_MIN = 60

const inSubagent = (e: unknown): boolean => { const a = field(e, 'agentId'); return typeof a === 'string' && a !== '' }

// One hook per event may go without a matcher in a module, and the inbox and the loop guard hold those: these match all.
const ANY = /[\s\S]*/u

type Text = { text?: string | undefined; result?: unknown }
const textOf = (r: Text): string => r.text ?? asText(r.result ?? '')
const passed = (r: ToolCallResult): boolean => r.deny === undefined && r.isError !== true
const failed = (): ToolCallResult => ({ deny: 'failed' })
type Dollar = Pick<EngineInterface, 'env' | 'tool' | 'clock' | 'session'>
// The app's auto-titler can rename a chat during its first turn and drop the mark: a working chat re-reads its title
// at most this often while it calls tools.
const RECHECK_MS = 20_000
// Kaguya's own advice chat holds her answer and waits on nobody: no mark, so he can tell at a glance it needs no visit
// (owner, 2026-12-14: «не обязательно иметь кружочек … чтобы я точно знал»). Told by the role line the Kaguya plugin's hook
// (own repo, LiveProjects/Kaguya) writes in its first message, not by its title: work chats about her are named «Kaguya: …»
// too, and on 2026-12-14 «Kaguya: re-measure facts» showed no mark with his question open. The path in that line may hold
// spaces (a Windows profile name), hence the lazy `[^\n]*?`.
export const HER_ROLE = /\bYou are Kaguya\. Read [^\n]*?kaguya\.md\b/u
let hers: boolean | undefined // undefined until the chat's first message is read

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
let ownWaiter = false // this turn started a monitor or a polling shell (isWaiter); read only when the Stop hook listed nothing
let asked = '' // the prompt that began this turn, for the label
let turnNo = 0 // a label that comes back after a newer turn began is dropped
const launched = new Map<string, number>() // fallback only: background agents launched and not reported back, by id
// A notice can arrive inside a running turn, where no prompt carries its id: a fallback id this old is taken as ended.
const STALE_LAUNCH_MS = 3 * 3600_000
let stopTasks: { turn: number; f: InFlight } | undefined // what this turn's Stop hook listed in flight
let turnMs: number | undefined // how long the turn that just ended ran, for the phone's finish line; unknown until the turn ends
// When this turn began. The Stop that sends the finish line runs before turn.complete reports turnMs, so without it every
// short turn read as "length unknown" and was sent (2026-12-07: three lines of 20-40 s turns reached his phone after the fix).
let startedAt: number | undefined
let queue: Promise<void> = Promise.resolve()
let wroteAt = 0
let bareTitle = '' // the title as last read, without the mark
let recap = '' // this turn's end-of-turn recap: the finish line on his phone says what the chat did with it
let landed = false // the last write left the title as wished (read back or renamed)
// A page or file made for him to read keeps 🟣 over later turns until his answers from it come back or the label reads a
// final as "nothing waits": 2026-12-07 a report page with four questions went white after his next «Да, пушь» turn
// («я обязан был посмотреть HTML-документ»); 2026-12-14 five chats stayed 🟣 after «задача закрыта», as only pasted
// answers took it off.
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
  wroteAt = await $.clock.now().catch(() => 0)
  const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
  let title = ''
  try { title = passed(r) ? asText(field(JSON.parse(textOf(r)), 'title') ?? '') : '' } catch { title = '' }
  if (title.trim() === '') return
  bareTitle = titled(title, '')
  // A reloaded module has not seen the first prompt: the transcript has it.
  if (hers === undefined) {
    const first = (await $.session.messages().catch(() => undefined))?.find((m) => m.role === 'user')
    if (first !== undefined) hers = HER_ROLE.test(first.text)
  }
  // Read after the awaits: a newer wish set meanwhile is the one to write.
  const want = hers === true ? '' : wish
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
async function clearAtStart($: Dollar, left: number): Promise<void> {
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
// that fails leaves no mark, as before the colours, and a page still waiting stays purple.
// A page that waits is read by the label too, any length: only it can tell «открой страницу» from «ничего не нужно».
async function labelled($: Dollar & Pick<EngineInterface, 'model' | 'fs' | 'session'>, final: string, page = false, busy = 0): Promise<void> {
  const no = turnNo
  let mark: Mark = page ? ACTION : ''
  // Something of its own still runs: a short «Жду результата пуша.» is read too (it showed no mark before).
  const running = busy > 0 || ownBackground || (stopTasks?.turn === no && stopTasks.f.shells > 0)
  if ((page || running || final.length >= LABEL_MIN) && (await enabled($))) {
    const l = await $.model.complete({ model: STATUS_MODEL, effort: 'low', maxTokens: 8, timeoutMs: 15000, system: [{ text: STATUS_SYSTEM, cache: true }], prompt: statusPrompt(asked, final, page, running) }).catch(() => undefined)
    mark = (l?.isAnswered === true ? markOfLabel(l.text ?? '') : undefined) ?? mark
    // "it goes on by itself" with nothing of its own running would stay yellow for good: it is stuck instead
    if (mark === WORK && !running) mark = STUCK
    // and "stuck, waiting on another chat" with its own poll running goes on by itself when the poll ends
    const waiting = stopTasks?.turn === no ? stopTasks.f.waiters > 0 : ownWaiter
    if (mark === STUCK && waiting) mark = WORK
  }
  // The label read the page as dealt with, so it no longer holds 🟣 over his later turns.
  if (page && mark === '' && no === turnNo) pagePending = false
  if (no === turnNo) await show($, mark)
  void trace($, { at: 'label', turn: no, dropped: no !== turnNo, page, mark, final: final.slice(-160) })
}

// The last decisions, for the next wrong mark: ~/.claude/makarasty/title-status/<session>.<copy>.jsonl (2026-12-10: three wrong
// marks in a day could be explained only from transcripts, and one of them, the agent list's, not even from those).
const TRACE_MAX = 300
const traced: string[] = []
// Which loaded copy of this module wrote a row: the report-shell chat got "no mark", then 🟠, then "no mark" at one turn end,
// as two copies deciding apart would (not proven: the transcript does not say who wrote a title).
const instance = Math.random().toString(36).slice(2, 8)
async function trace($: Pick<EngineInterface, 'env' | 'fs' | 'session' | 'clock'>, row: Record<string, unknown>): Promise<void> {
  try {
    const dir = await configDir($)
    if (dir === undefined || (await $.env.get('MAKARASTY_TITLE_TRACE')) === 'off') return
    traced.push(JSON.stringify({ t: new Date(await $.clock.now()).toISOString(), instance, ...row }))
    traced.splice(0, Math.max(0, traced.length - TRACE_MAX))
    // One file per copy, so two copies in one chat cannot overwrite each other's rows.
    await $.fs.write(`${dir}/makarasty/title-status/${(await $.session.id()).replace(/[^\w.-]/gu, '_')}.${instance}.jsonl`, `${traced.join('\n')}\n`)
  } catch {
    // a trace that cannot be written never touches the mark
  }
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
    void trace($, { at: 'compact', wish })
    if (wish !== WORK) {
      questioned = pagePending = false
      void show($, '')
    }
    return next(e)
  }).catch((_$, e, next) => next(e))

  // The main loop's Stop runs inside turn.complete's next(e); a subagent's is SubagentStop. The matcher only keeps this
  // hook off the module's one matcher-less Stop slot (gates.ts holds it).
  on('classic.Stop', { stop_hook_active: [true, false] }, async (_$, e, next) => {
    const f = inFlight(field(e, 'background_tasks'))
    if (f !== undefined) stopTasks = { turn: turnNo, f }
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.start', { text: ANY }, async ($, e, next) => {
    // Only the main loop's turns: a subagent's would reset what this chat's own turn asked and showed.
    if (inSubagent(e)) return next(e)
    if (!notice) questioned = false
    waits = ownBackground = ownWaiter = false
    if (HER_ROLE.test(e.text)) hers = true
    asked = e.text
    turnNo++
    recap = ''
    turnMs = undefined
    startedAt = await $.clock.now().catch(() => undefined)
    void show($, WORK)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: ANY }, async ($, e, next) => {
    if (inSubagent(e)) return next(e)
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
    if (e.tool === 'Agent' && launchedAsync(textOf(r))) launched.set(launchedId(textOf(r)), await $.clock.now().catch(() => 0))
    const i = fieldsOf(e)
    if (e.tool === 'mcp__ccd_session_mgmt__set_session_title' && i['session_id'] === 'self') void show($, wish)
    if (e.tool === 'mcp__ccd_turn__wrap_up') recap = asText(i['recap'] ?? '').trim()
    if (e.tool === 'mcp__ccd_turn__wrap_up' && (asText(i['ask'] ?? '').trim() !== '' || i['blocked'] === true)) waits = questioned = true
    // What wakes this chat again by itself: a background shell or monitor ends, a session it started or messaged reports back.
    const shellBg = (e.tool === 'Bash' || e.tool === 'PowerShell') && i['run_in_background'] === true
    if (/^(Monitor|SendMessage|mcp__ccd_session__start_session)$/u.test(e.tool) || shellBg) ownBackground = true
    if (e.tool === 'Monitor' || (shellBg && isWaiter(asText(i['command'] ?? ''), asText(i['description'] ?? '')))) ownWaiter = true
    if (e.tool === 'SendUserFile' || (e.tool === 'Artifact' && (i['action'] === undefined || i['action'] === 'publish'))) waits = pagePending = true
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && PAGE.test(asText(i['command'] ?? '')) && FOR_HIM.test(textOf(r)) && !dayPageOnly(textOf(r))) waits = pagePending = true
    return r
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: ANY }, async (_$, e, next) => {
    if (inSubagent(e)) return next(e)
    notice = e.origin.kind === 'task-notification'
    for (const id of endedIds(e.text)) launched.delete(id)
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') { typed = true; if (PAGE_ANSWERS.test(e.text)) pagePending = false }
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('turn.complete', { reason: ANY }, async ($, e, next) => {
    if (has(e.agentId)) return next(e)
    turnMs = e.durationMs // before next: the Stop checks run under it and read this
    const r = await next(e)
    const decide = (mark: Mark | 'label', why: string, extra: Record<string, unknown> = {}, busy = 0): void => {
      void trace($, { at: 'end', turn: turnNo, why, mark, reason: e.reason, aborted: e.isAborted, questioned, pagePending, ...extra })
      if (mark === 'label') void labelled($, e.answer.trim(), why === 'page', busy).catch(() => undefined)
      else void show($, mark)
    }
    // A Stop check that sends the chat back keeps it working.
    if (field(r, 'block') !== undefined) { decide(WORK, 'sent back'); return r }
    if (e.isAborted) { decide('', 'interrupted'); return r }
    if (e.reason !== 'answer') { decide(ERROR, 'error'); return r }
    if (endsOnQuestion(e.answer)) questioned = true
    if (questioned) { decide(ANSWER, 'question'); return r }
    const listed = await $.agent.list().then((rows) => rows.filter((a) => a.parentId === undefined && BUSY.has(a.status)).length, () => undefined)
    const tasks = stopTasks?.turn === turnNo ? stopTasks.f : undefined
    const now = await $.clock.now().catch(() => 0)
    for (const [id, at] of launched) if (now - at > STALE_LAUNCH_MS) launched.delete(id)
    const fallback = listed === undefined && tasks === undefined ? launched.size : 0
    const seen = { listed, tasks, fallback }
    const busy = (listed ?? 0) + (tasks?.agents ?? 0) + fallback
    if (pagePending) { decide('label', 'page', seen, busy); return r }
    if (busy > 0) { decide(WORK, 'agents', seen); return r }
    decide('label', 'label', seen)
    return r
  }).catch((_$, e, next) => next(e))
}
