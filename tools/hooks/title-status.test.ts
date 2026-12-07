import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { WAIT, WORK, endsOnQuestion, launchedAsync, titled } from './title-status.ts'
import { promptInput, turnInput } from './test-events.ts'
import { asText, fieldsOf } from './narrow.mts'

// Real texts from this chat, 2026-12-02: an Agent launch result and the notice of its end.
const LAUNCH = 'Async agent launched successfully. (This tool result is internal metadata.)\nagentId: a873b2eaf68736590 (internal ID - do not mention to user.)'
const BASH = 'Command running in background with ID: b7k2m9q1x. Output is being written to: C:\\x\\b7k2m9q1x.output'
const ENDED = '<task-notification>\n<task-id>a873b2eaf68736590</task-id>\n<tool-use-id>toolu_01T</tool-use-id>\n<output-file>C:\\x.output</output-file>\n<status>completed</status>\n<summary>Agent "Research" finished</summary>\n</task-notification>'

// Let the title queue and the fake app's answers run.
const settle = async (): Promise<void> => { for (let i = 0; i < 300; i++) await Promise.resolve() }

// The desktop app beneath the hooks: one title, renamed as set_session_title asks; get_session answers like the app.
// agents: what $.agent.list() answers (a function, so a test can change it between turns), or 'deny' when the list fails.
function app(on: On, o: { parent?: string; pinned?: boolean; decline?: boolean; env?: Record<string, string>; agents?: () => AgentInfo[] | 'deny'; title?: string; failGets?: number } = {}) {
  let title = o.title ?? 'Chats: status icon'
  let failGets = o.failGets ?? 0
  const titles: string[] = []
  let sets = 0
  mock.env(on, { CLAUDE_CODE_HOST_SESSION_ID: 'local_me', ...o.env })
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 'me' }))
  on('session.cwd', () => ({ value: 'C:\\work' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('tool.call', async (_$, e) => {
    const c = fieldsOf(e)
    // The fields get_session answered with on 2026-12-02 for a relaunched chat: parentSessionId, detached, pinned.
    if (c['tool'] === 'mcp__ccd_session_mgmt__get_session' && failGets > 0) { failGets--; return { deny: 'the app is busy' } }
    if (c['tool'] === 'mcp__ccd_session_mgmt__get_session') return { result: JSON.stringify({ sessionId: 'local_me', title, pinned: o.pinned === true, ...(o.parent === undefined ? {} : { parentSessionId: o.parent, detached: true }) }) }
    if (c['tool'] === 'mcp__ccd_session_mgmt__set_session_title') {
      sets++
      if (o.decline === true) return { result: 'The user declined the new title; the session was not renamed.' }
      title = asText(c['title'])
      titles.push(title)
      return { result: `Renamed this session to "${title}"` }
    }
    if (c['tool'] === 'AskUserQuestion') { await settle(); return { result: { answers: { q: 'Первая' } } } }
    if (c['tool'] === 'Agent') return { result: LAUNCH }
    return { result: 'ok' }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('session.messages', () => ({ value: [] }))
  on('agent.list', () => { const rows = o.agents?.() ?? []; return rows === 'deny' ? { deny: 'agent list unavailable' } : { value: rows } })
  return { titles, title: () => title, sets: () => sets, clock }
}

test('the mark replaces any old mark and keeps the title', () => {
  expect(titled('Chats: x', WORK)).toBe('🟡 Chats: x')
  expect(titled('🟡 🔵 Chats: x', WAIT)).toBe('🔵 Chats: x')
  expect(titled('🔵 Chats: x', '')).toBe('Chats: x')
  expect(titled('Chats: 🟡 in the middle', '')).toBe('Chats: 🟡 in the middle')
})

test('only an Agent result that says it launched in the background counts for the fallback', () => {
  expect(launchedAsync(LAUNCH)).toBe(true)
  expect(launchedAsync(BASH)).toBe(false) // a dev server never reports an end: it must not keep the chat yellow
  expect(launchedAsync('Готово: 3 правки.\nagentId: adf61e5ba59652f97 (use SendMessage with to: adf61e5ba59652f97)\n<usage>x</usage>')).toBe(false)
})

test('a turn that ends on a question waits on the person; a statement does not', () => {
  expect(endsOnQuestion('Готово.\n\nУдалить временный лог?\n')).toBe(true)
  expect(endsOnQuestion('Удалить? Нет, оставил.\nГотово.')).toBe(false)
})

test('yellow while the turn runs, no mark when it ends with nothing for the person', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.complete(turnInput('Готово.'))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('a wrap_up question or a page turns it blue until the person writes again', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Страница готова, ничего не закоммичено.', ask: 'Какой вариант оставить?', actions: [{ label: 'Первый' }, { label: 'Второй' }] })
  await $.turn.complete(turnInput('Выбери вариант.'))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  await $.turn.start({ text: 'первый', turnId: 't2' })
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.tool.call({ tool: 'SendUserFile', files: ['page.html'], status: 'normal' })
  await $.turn.complete(turnInput('Страница на рабочем столе.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
})

// 2026-12-07: the report page's four questions were still open when his «Да, пушь» turn ended, and the mark went white.
test('a page stays blue over his other turns until his answers from it come back', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'дай отчёт', turnId: 't1' })
  await $.tool.call({ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Правила.html"' })
  await $.turn.complete(turnInput('Отчёт на рабочем столе.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  await $.prompt.submit(promptInput({ text: 'Да, пушь', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'Да, пушь', turnId: 't2' })
  await $.turn.complete(turnInput('Запушено.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  const answers = 'Чат «Rules» (аккаунт main): мои ответы со страницы «Чаты чаще доделывают работу»\n1. Отправить? — Да'
  await $.prompt.submit(promptInput({ text: answers, origin: { kind: 'composer' } }))
  await $.turn.start({ text: answers, turnId: 't3' })
  await $.turn.complete(turnInput('Принял ответы.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('an open dialog is blue while it waits and yellow once answered', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Какую базу взять?', header: 'База', multiSelect: false, options: [{ label: 'Первая', description: 'Быстрее' }, { label: 'Вторая', description: 'Дешевле' }] }] })
  await settle()
  expect(a.titles).toContain('🔵 Chats: status icon')
  expect(a.title()).toBe('🟡 Chats: status icon')
})

const agent = (status: AgentInfo['status'], o: Partial<AgentInfo> = {}): AgentInfo => ({ id: 'a873b2eaf68736590', description: 'Research', type: 'general-purpose', status, ...o })

// The turn that launched a background agent has ended: the chat is yellow while the engine lists it as busy.
async function launched($: Engine, a: { title: () => string }) {
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'Agent', description: 'Research', prompt: 'p', run_in_background: true })
  await $.turn.complete(turnInput('Жду агента.'))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
}

test('a background agent keeps it yellow after the turn ends, until the engine says it is done', async ($, on) => {
  let status: AgentInfo['status'] = 'running'
  const a = app(on, { agents: () => [agent(status)] })
  await launched($, a)
  status = 'completed'
  await $.turn.start({ text: ENDED, turnId: 't2' })
  await $.turn.complete(turnInput('Агент закончил, всё готово.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('an end notice that reached the chat mid-turn or as a hand-back with no task id still clears it', async ($, on) => {
  let status: AgentInfo['status'] = 'running'
  const a = app(on, { agents: () => [agent(status)] })
  await launched($, a)
  await $.turn.start({ text: 'как дела?', turnId: 't2' })
  status = 'completed'
  await $.prompt.submit(promptInput({ text: ENDED, origin: { kind: 'task-notification' } })) // delivered into the running turn: no turn.start
  await $.turn.complete(turnInput('Агент закончил, всё готово.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'Another Claude session sent a message: <agent-message from="a873b2eaf68736590"> [Subagent hand-back] ...', turnId: 't3' })
  await $.turn.complete(turnInput('Принял отчёт.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('one agent of two still running keeps it yellow; waiting counts, idle and a subagent of a subagent do not', async ($, on) => {
  let rows: AgentInfo[] = [agent('completed'), agent('running', { id: 'b2' })]
  const a = app(on, { agents: () => rows })
  await launched($, a)
  rows = [agent('completed'), agent('waiting', { id: 'b2' })]
  await $.turn.start({ text: 'ещё', turnId: 't2' })
  await $.turn.complete(turnInput('Жду.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  rows = [agent('idle'), agent('running', { id: 'c3', parentId: 'b2' })]
  await $.turn.start({ text: 'ещё', turnId: 't3' })
  await $.turn.complete(turnInput('Готово.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('with the engine list failing, a background agent keeps it yellow until a task notification, and nothing crashes', async ($, on) => {
  const a = app(on, { agents: () => 'deny' })
  await launched($, a)
  await $.turn.start({ text: 'ещё', turnId: 't2' })
  await $.turn.complete(turnInput('Жду.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.prompt.submit(promptInput({ text: ENDED, origin: { kind: 'task-notification' } }))
  await $.turn.start({ text: ENDED, turnId: 't3' })
  await $.turn.complete(turnInput('Агент закончил.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('a background dev server, an agent id printed by a grep, or a grep of report.mts neither keep it yellow nor turn it blue', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true })
  await $.tool.call({ tool: 'Grep', pattern: 'agentId' })
  await $.tool.call({ tool: 'Bash', command: 'grep -n title tools/skills/report/report.mts' })
  await $.turn.complete(turnInput('Готово.'))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('an interrupted turn drops the mark; an error asks for the person', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput('', { reason: 'aborted', isAborted: true }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'ещё раз', turnId: 't2' })
  await $.turn.complete(turnInput('', { reason: 'error', turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
})

test('a chat another session started is left alone until he writes in it', async ($, on) => {
  const kid = app(on, { parent: 'local_parent' })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput('Готово.'))
  await settle()
  expect(kid.titles).toEqual([])
  await $.prompt.submit(promptInput({ text: 'а что с тестами?', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'а что с тестами?', turnId: 't2' })
  await settle()
  expect(kid.title()).toBe('🟡 Chats: status icon')
})

// 2026-12-07: after /reload-plugins two finished chats kept 🟡; the reloaded module remembers no typed prompt.
test('a load or reload takes off a stale mark, even in a chat another session started', async ($, on) => {
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  const kid = app(on, { parent: 'local_parent', title: '🟡 Слияние веток' })
  await $.session.start({ cwd: 'C:\\work', surface: null, isInteractive: true })
  await settle()
  expect(kid.title()).toBe('Слияние веток')
})

test('a read that fails at the load is tried again until the mark is off, and stops once a turn begins', async ($, on) => {
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  const a = app(on, { title: '🟡 Stedi vs Pverify', failGets: 2 })
  await $.session.start({ cwd: 'C:\\work', surface: null, isInteractive: true })
  await settle()
  expect(a.title()).toBe('🟡 Stedi vs Pverify')
  await a.clock.advance(15_000)
  await settle()
  expect(a.title()).toBe('🟡 Stedi vs Pverify')
  await a.clock.advance(15_000)
  await settle()
  expect(a.title()).toBe('Stedi vs Pverify')
  await a.clock.advance(60_000)
  await settle()
  expect(a.sets()).toBe(1)
})

test('a relaunched chat he pinned is his', async ($, on) => {
  const a = app(on, { parent: 'local_old', pinned: true })
  await $.turn.start({ text: 'продолжай', turnId: 't1' })
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
})

test('a declined rename is asked once, never again in this chat', async ($, on) => {
  const a = app(on, { decline: true })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await settle()
  await $.turn.complete(turnInput('Готово. Удалить лог?'))
  await $.turn.start({ text: 'ещё', turnId: 't2' })
  await settle()
  expect(a.sets()).toBe(1)
})

test('a foreground agent result and a bold closing question', () => {
  expect(endsOnQuestion('Готово.\n\n**Удалить лог?**')).toBe(true)
  expect(endsOnQuestion('Готово (или оставить?)')).toBe(true)
})

test('MAKARASTY_TITLE_STATUS=off leaves the title alone', async ($, on) => {
  const a = app(on, { env: { MAKARASTY_TITLE_STATUS: 'off' } })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await settle()
  expect(a.titles).toEqual([])
})
