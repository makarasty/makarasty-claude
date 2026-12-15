import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { ACTION, ANSWER, ERROR, STUCK, WORK, dayPageOnly, endsOnQuestion, isWaiter, launchedAsync, markOfLabel, titled } from './title-status.ts'
import { STATUS_MARKS } from './title-status-label.mts'
import { promptInput, turnInput } from './test-events.ts'
import { asText, fieldsOf } from './narrow.mts'

// Real texts from this chat, 2026-12-02: an Agent launch result and the notice of its end.
const LAUNCH = 'Async agent launched successfully. (This tool result is internal metadata.)\nagentId: a873b2eaf68736590 (internal ID - do not mention to user.)'
const BASH = 'Command running in background with ID: b7k2m9q1x. Output is being written to: C:\\x\\b7k2m9q1x.output'
const ENDED = '<task-notification>\n<task-id>a873b2eaf68736590</task-id>\n<tool-use-id>toolu_01T</tool-use-id>\n<output-file>C:\\x.output</output-file>\n<status>completed</status>\n<summary>Agent "Research" finished</summary>\n</task-notification>'

// Let the title queue and the fake app's answers run.
// Microtask turns, not time: each hook between the call and the rename adds a few. 300 ran out on 2026-12-11 when
// leftovers, answer-guard and stale-links joined the chain (removing any one alone did not help); the title was right, only later.
const settle = async (): Promise<void> => { for (let i = 0; i < 3000; i++) await Promise.resolve() }

// The desktop app beneath the hooks: one title, renamed as set_session_title asks; get_session answers like the app.
// agents: what $.agent.list() answers (a function, so a test can change it between turns), or 'deny' when the list fails.
function app(on: On, o: { label?: (prompt: string) => string | Promise<string>; out?: (tool: string) => string | undefined; first?: string; parent?: string; pinned?: boolean; decline?: boolean; env?: Record<string, string>; agents?: () => AgentInfo[] | 'deny'; title?: string; failGets?: number } = {}) {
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
  const files = new Map<string, string>()
  on('fs.write', (_$, e) => { files.set(e.path.replaceAll('\\', '/'), e.text); return { value: undefined } })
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
    // report.mts prints the page it wrote; the last quoted .html of the command is that page here
    const built = /(?:report|shots)\.mts\b/u.test(asText(c['command'] ?? '')) ? [...asText(c['command']).matchAll(/"([^"]+\.html)"/gu)].at(-1)?.[1] : undefined
    return { result: o.out?.(asText(c['tool'])) ?? (built === undefined ? 'ok' : `wrote ${built} (40 words, about 1 min to read)`) }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('session.messages', () => ({ value: o.first === undefined ? [] : [{ role: 'user' as const, text: o.first, toolUses: [] }] }))
  on('classic.SessionStart', () => ({}))
  on('classic.Stop', () => ({}))
  // The status label's reply; a test without one gets no answer, as when the model call fails.
  on('model.complete', async (_$, e) => (o.label === undefined ? { deny: 'no model in this test' } : { value: { isAnswered: true as const, text: await o.label(e.prompt), usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('agent.list', () => { const rows = o.agents?.() ?? []; return rows === 'deny' ? { deny: 'agent list unavailable' } : { value: rows } })
  return { titles, title: () => title, sets: () => sets, clock, files }
}

test('the mark replaces any old mark and keeps the title', () => {
  expect(titled('Chats: x', WORK)).toBe('🟡 Chats: x')
  expect(titled('🟡 🔵 🟠 Chats: x', ANSWER)).toBe('🔵 Chats: x')
  expect(titled('🔴 Chats: x', STUCK)).toBe('🟠 Chats: x')
  expect(titled('Chats: x', ERROR)).toBe('🔴 Chats: x')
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

test('a wrap_up question turns it blue, a page purple, until the person writes again', async ($, on) => {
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
  expect(a.title()).toBe('🟣 Chats: status icon')
})

// 2026-12-07: the report page's four questions were still open when his «Да, пушь» turn ended, and the mark went white.
test('a page stays purple over his other turns until his answers from it come back', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'дай отчёт', turnId: 't1' })
  await $.tool.call({ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Правила.html"' })
  await $.turn.complete(turnInput('Отчёт на рабочем столе.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
  await $.prompt.submit(promptInput({ text: 'Да, пушь', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'Да, пушь', turnId: 't2' })
  await $.turn.complete(turnInput('Запушено.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
  const answers = 'Чат «Rules» (аккаунт main): мои ответы со страницы «Чаты чаще доделывают работу»\n1. Отправить? — Да'
  await $.prompt.submit(promptInput({ text: answers, origin: { kind: 'composer' } }))
  await $.turn.start({ text: answers, turnId: 't3' })
  await $.turn.complete(turnInput('Принял ответы.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

// 2026-12-10: the report-shell chat rebuilt sample pages into its scratch folder and stayed 🟣; a chat that got his answers
// from the new page (chat name, then "n. question: answer") stayed 🟣 too.
test('a page build outside the Desktop is no page for him; answers in the new page format clear the purple', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'почини оболочку', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'S=C:/Users/me/AppData/Local/Temp/claude/x/scratchpad; R=C:/Users/me/Desktop/LiveProjects/mk/tools/skills/report; node $R/report.mts $MK/note.md "$S/ll/Протокол визита.html" --chat "x"' })
  await $.turn.complete(turnInput('Проверки зелёные, коммичу.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'дай макеты', turnId: 't2' })
  await $.tool.call({ tool: 'Bash', command: 'R=C:/Users/me/Desktop/LiveProjects/mk/tools/skills/report; node $R/report.mts a.md "C:/Users/me/Desktop/Протокол визита.html" --chat-id 2b5f' })
  await $.turn.complete(turnInput('Страница на рабочем столе.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
  const answers = '<pasted_content id="bc36">\nUI overhaul: findings merge, coverage, BP7\n1. Как выбирать период показаний на вкладке RPM и в окне: B: переключатель\n</pasted_content>'
  await $.prompt.submit(promptInput({ text: answers, origin: { kind: 'composer' } }))
  await $.turn.start({ text: answers, turnId: 't3' })
  await $.turn.complete(turnInput('Принял.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

// 2026-12-10: a handed-off chat he compacted by hand kept 🔵 from its last question.
test('his /compact of an idle chat clears its mark and the open question; a compaction mid-turn keeps the yellow', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Карточка выше.', ask: 'Запустить новый чат?', actions: [{ label: 'Да' }] })
  await $.turn.complete(turnInput('Нажми карточку выше.'))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  await $.classic.SessionStart({ source: 'compact', transcript_path: '/x/t.jsonl' })
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  // a task notification's turn after it no longer finds the old question open
  await $.prompt.submit(promptInput({ text: ENDED, origin: { kind: 'task-notification' } }))
  await $.turn.start({ text: ENDED, turnId: 't2' })
  await $.turn.complete(turnInput('Ок.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'дальше', turnId: 't3' })
  await settle()
  await $.classic.SessionStart({ source: 'compact', transcript_path: '/x/t.jsonl' })
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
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

// 2026-12-10, the Kaguya chat at 15:59: a coder agent had handed its work to a background replay of its own and stopped, so the
// engine's agent list showed nothing busy and the mark went off while the app showed two agents and the replay running.
const task = (type: string, status = 'running') => ({ id: `${type}-1`, type, status, description: type })
test('work in flight by the Stop hook keeps it yellow when the agent list shows nothing busy', async ($, on) => {
  const a = app(on, { agents: () => [agent('completed')], label: () => 'DONE' })
  await $.turn.start({ text: 'собери три части', turnId: 't1' })
  await $.tool.call({ tool: 'Agent', description: 'Kaguya delivery', prompt: 'p', run_in_background: true })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('subagent')] })
  await $.turn.complete(turnInput('Пока агенты работают, делаю правило про оценку времени. Жду три сборки.'))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.start({ text: ENDED, turnId: 't2' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('subagent'), task('shell'), task('shell', 'completed')] })
  await $.turn.complete(turnInput('Другой чат сейчас тоже правит gates.ts. При коммите возьму только свою вставку. Жду агентов.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.start({ text: ENDED, turnId: 't3' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('subagent', 'completed')] })
  await $.turn.complete(turnInput('Все три сборки пришли, проверки зелёные, всё закоммичено и описано в KAGUYA.md.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('"it goes on by itself" stays yellow while a shell from an earlier turn runs, and is orange with nothing in flight', async ($, on) => {
  const a = app(on, { label: () => 'RUNNING' })
  await $.turn.start({ text: 'жду прогон', turnId: 't1' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('shell')] })
  await $.turn.complete(turnInput('Прогон ещё идёт; результат придёт уведомлением, тогда продолжу сам.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.start({ text: 'ну что?', turnId: 't2' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await $.turn.complete(turnInput('Прогон ещё идёт; результат придёт уведомлением, тогда продолжу сам.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟠 Chats: status icon')
})

// Real background calls from chats' transcripts, 2026-12-14..15.
test('a poll or a "wait" shell is a waiter; a dev server, a preview or a test run is not', () => {
  expect(isWaiter(`timeout 1800 bash -c 'until [ -z "$(git status --short -- tools/hooks/title-status.ts)" ]; do sleep 20; done'`, 'Wait until the other chat commits its status hook edits')).toBe(true)
  expect(isWaiter('while ((git status --short -- a.vue) -ne $null) { Start-Sleep 30 }', 'Commit once the file is free')).toBe(true)
  expect(isWaiter('gh run watch 123', 'Дождаться CI')).toBe(true)
  expect(isWaiter('npm run dev', 'Start the dev server')).toBe(false)
  expect(isWaiter('timeout 1800 bun run preview --port 4173 --strictPort', 'Start a preview server')).toBe(false)
  expect(isWaiter('timeout 900 bun run check 2>&1 | tail -25', 'Run typecheck, lint, format check and unit tests')).toBe(false)
})

test('"stuck, waiting on another chat" is yellow while its own poll runs, orange with only a dev server, yellow after a Monitor call', async ($, on) => {
  const a = app(on, { label: () => 'STUCK' })
  const final = 'Жду, пока чат «Kaguya» закоммитит свою правку файла хука, ждать не больше 30 минут. После этого поправлю хук поверх его коммита.'
  await $.turn.start({ text: 'почини', turnId: 't1' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'Wait until the other chat commits', command: "bash -c 'until [ -z x ]; do sleep 20; done'" }] })
  await $.turn.complete(turnInput(final, { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.start({ text: 'ну что?', turnId: 't2' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'b2', type: 'shell', status: 'running', description: 'Start the dev server', command: 'npm run dev' }] })
  await $.turn.complete(turnInput(final, { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟠 Chats: status icon')
  await $.turn.start({ text: 'а теперь?', turnId: 't3' })
  await $.tool.call({ tool: 'Monitor', command: 'git log -1', description: 'commit of the other chat', timeout_ms: 1_800_000 })
  await $.turn.complete(turnInput(final, { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
})

test('a subagent loop\'s turn and prompt leave the main chat\'s question, page and mark alone', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Готово наполовину.', ask: 'Какой вариант оставить?', actions: [{ label: 'Первый' }] })
  await $.turn.complete(turnInput('Выбери вариант.'))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  const sub = { text: 'Brief for the coder', turnId: 's1', agentId: 'a1' }
  await $.turn.start(sub)
  await $.prompt.submit(promptInput({ text: 'Brief', origin: { kind: 'composer' } }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
})

test('each turn end leaves a trace row with what was seen and the mark chosen', async ($, on) => {
  const a = app(on, { agents: () => 'deny', env: { USERPROFILE: 'C:/Users/me' } })
  await launched($, a)
  await settle()
  const rows = ([...a.files.entries()].find(([k]) => /^C:\/Users\/me\/\.claude\/makarasty\/title-status\/me\.\w+\.jsonl$/u.test(k))?.[1] ?? '').trim().split('\n').map((l): unknown => JSON.parse(l))
  expect(rows.at(-1)).toMatchObject({ at: 'end', why: 'agents', mark: WORK, fallback: 1 })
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

test('an interrupted turn drops the mark; an error turns it red', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput('', { reason: 'aborted', isAborted: true }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'ещё раз', turnId: 't2' })
  await $.turn.complete(turnInput('', { reason: 'error', turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🔴 Chats: status icon')
})

// 2026-12-09: 7 of 18 chats that waited on him had no mark because a hub had started them.
// Her chat's first message, as the Kaguya plugin's hook has the asking chat write it (start_session adds the background before it).
const HER = 'Background (from the session that started this one): a personal question.\n\nYou are Kaguya. Read C:/x/Kaguya/agents/kaguya.md and follow it as your role for this whole session. The question, in his words: что на завтрак?'
test("Kaguya's own chat gets no mark, and loses one it had", async ($, on) => {
  const k = app(on, { parent: 'local_parent', title: '🟡 Kaguya: breakfast' })
  await $.turn.start({ text: HER, turnId: 't1' })
  await settle()
  expect(k.title()).toBe('Kaguya: breakfast')
  await $.turn.complete(turnInput('Какой вариант оставить?'))
  await settle()
  expect(k.title()).toBe('Kaguya: breakfast')
})

test('her chat is told by its first message when the plugin path has a space', async ($, on) => {
  const k = app(on, { parent: 'local_parent', title: '🟡 Kaguya: tea' })
  await $.turn.start({ text: HER.replace('C:/x/Kaguya', 'C:/Users/John Smith/Kaguya'), turnId: 't1' })
  await settle()
  expect(k.title()).toBe('Kaguya: tea')
})

test('her chat reloaded is told by its first message', async ($, on) => {
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  const k = app(on, { parent: 'local_parent', title: 'Кагуя: одеяло', first: HER })
  await $.session.start({ cwd: 'C:\\work', surface: null, isInteractive: true })
  await $.turn.start({ text: 'а если кровать 2 м?', turnId: 't1' })
  await settle()
  expect(k.title()).toBe('Кагуя: одеяло')
})

// 2026-12-14: «Kaguya: re-measure facts», a work chat about her, showed no mark with his question open.
test('a work chat named «Kaguya: …» is marked like any other', async ($, on) => {
  const w = app(on, { title: 'Kaguya: re-measure facts', first: 'Продолжение чата «Kaguya: one-off run»: перемерь факты' })
  await $.turn.start({ text: 'дальше', turnId: 't1' })
  await settle()
  expect(w.title()).toBe('🟡 Kaguya: re-measure facts')
  await $.turn.complete(turnInput('Появился ли чат «Kaguya: …» после «спроси кагую»?'))
  await settle()
  expect(w.title()).toBe('🔵 Kaguya: re-measure facts')
})

test('a chat another session started is marked as well', async ($, on) => {
  const kid = app(on, { parent: 'local_parent' })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await settle()
  expect(kid.title()).toBe('🟡 Chats: status icon')
  await $.turn.complete(turnInput('Какой вариант оставить?'))
  await settle()
  expect(kid.title()).toBe('🔵 Chats: status icon')
})

test('a question stays blue over a turn a task notification began, until he writes', async ($, on) => {
  const a = app(on, { label: () => 'DONE' })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Страница с макетами на рабочем столе.', ask: 'Ответишь на вопросы на странице с макетами?' })
  await $.turn.complete(turnInput('Жду ответов со страницы.'))
  await $.prompt.submit(promptInput({ text: ENDED, origin: { kind: 'task-notification' } }))
  await $.turn.start({ text: ENDED, turnId: 't2' })
  await $.turn.complete(turnInput('Агент закончил: ветка обновлена, в ней 26 коммитов, коллега берёт её последнюю версию.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
  await $.prompt.submit(promptInput({ text: 'первый вариант', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'первый вариант', turnId: 't3' })
  await $.turn.complete(turnInput('Готово: взял первый вариант, запушено, CI зелёный, больше ничего не осталось.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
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

// The 2026-12-09 chat he showed: work done, push left to another chat, nothing asked; it kept no mark.
const LEFT = 'Пуш: защита потребовала твоего слова на пуш в master, а потом не дала задать вопрос, потому что в этом репо работает ещё один чат. Коммиты лежат локально, их запушит последний чат, который закончит работу в репо.'

test('a label names the mark; a reply with no label names none', () => {
  expect(markOfLabel('STUCK')).toBe(STUCK)
  expect(markOfLabel(' action\n')).toBe(ACTION)
  expect(markOfLabel('DONE')).toBe('')
  expect(markOfLabel('RUNNING')).toBe(WORK)
  expect(markOfLabel('не знаю')).toBeUndefined()
})

test('a long final with nothing asked takes the colour its label names', async ($, on) => {
  let label = 'STUCK'
  const a = app(on, { label: () => label })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput(LEFT))
  await settle()
  expect(a.title()).toBe('🟠 Chats: status icon')
  label = 'ACTION'
  await $.turn.start({ text: 'дальше', turnId: 't2' })
  await $.turn.complete(turnInput('Запусти в своём терминале npm run login и войди под рабочим аккаунтом, дальше я подхвачу.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
  label = 'DONE'
  await $.turn.start({ text: 'ок', turnId: 't3' })
  await $.turn.complete(turnInput('Готово: три файла поправлены, тесты 12 из 12, запушено в ветку, CI зелёный.', { turnId: 't3' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('a short final or a failed label leaves no mark, as before', async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput(LEFT))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

test('"it goes on by itself" is yellow only when something of its own runs; otherwise it is stuck', async ($, on) => {
  const a = app(on, { label: () => 'RUNNING' })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput('Жду, пока соседний чат закончит слияние, потом продолжу и запушу всё сам.'))
  await settle()
  expect(a.title()).toBe('🟠 Chats: status icon')
  await $.turn.start({ text: 'дальше', turnId: 't2' })
  await $.tool.call({ tool: 'Bash', command: 'gh run watch 123', run_in_background: true })
  await $.turn.complete(turnInput('CI идёт, около десяти минут; как закончится, проверю результат и доложу.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
})

test('a wrap_up that says it is blocked on him is blue even without a question', async ($, on) => {
  const a = app(on, { label: () => 'DONE' })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Жду решения по базе.', blocked: true })
  await $.turn.complete(turnInput(LEFT))
  await settle()
  expect(a.title()).toBe('🔵 Chats: status icon')
})

test('a label that comes back after he wrote again does not overwrite the working mark', async ($, on) => {
  let release = (): void => undefined
  const a = app(on, { label: () => new Promise<string>((done) => { release = () => { done('STUCK') } }) })
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.turn.complete(turnInput(LEFT))
  await settle()
  await $.turn.start({ text: 'ещё', turnId: 't2' })
  await settle()
  release()
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
})

test('the mark pattern the scripts share knows every colour', () => {
  for (const m of [WORK, ANSWER, ACTION, STUCK, ERROR]) expect(`${m} ${m} Chat`.replace(STATUS_MARKS, '')).toBe('Chat')
})

// 2026-12-14: five finished chats kept 🟣 after «задача закрыта», since only pasted page answers took the page off.
test('a page waits until the label reads it as dealt with, and his own words can close it', async ($, on) => {
  const prompts: string[] = []
  let label = 'ACTION'
  const a = app(on, { label: (p) => { prompts.push(p); return label } })
  await $.turn.start({ text: 'дай письмо', turnId: 't1' })
  await $.tool.call({ tool: 'SendUserFile', files: ['C:/Users/me/Desktop/❓ Письмо.html'], status: 'normal' })
  await $.turn.complete(turnInput('Ок.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
  expect(prompts.at(-1)).toContain('a page or file for the person to open')
  label = 'DONE'
  const closed = 'Письмо мы уже отправили, задача закрыта.'
  await $.prompt.submit(promptInput({ text: closed, origin: { kind: 'composer' } }))
  await $.turn.start({ text: closed, turnId: 't2' })
  await $.turn.complete(turnInput('Понял, задача закрыта. От тебя ничего не нужно, ждём ответа.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  await $.turn.start({ text: 'а это как работает?', turnId: 't3' })
  await $.turn.complete(turnInput('Так, как ты описал: письмо уходит один раз, повтор не нужен, менять ничего не надо.', { turnId: 't3' }))
  await settle()
  expect(prompts.at(-1)).not.toContain('a page or file')
  expect(a.title()).toBe('Chats: status icon')
})

test('a page made while its own agent still runs is yellow when the label says the chat goes on', async ($, on) => {
  const a = app(on, { label: () => 'RUNNING', agents: () => [agent('running')] })
  await $.turn.start({ text: 'сделай страницу', turnId: 't1' })
  await $.tool.call({ tool: 'SendUserFile', files: ['page.html'], status: 'normal' })
  await $.turn.complete(turnInput('Жду слепого читателя страницы.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
})

const DAY = 'wrote C:\\Users\\me\\Desktop\\✅ Сделано — 2026-12-14.html (section of x; 120 words, about 1 min to read)'
test('a report that only joins the day page of finished work waits on nobody; a ❓ page does', async ($, on) => {
  expect(dayPageOnly(DAY)).toBe(true)
  expect(dayPageOnly(`${DAY}\nwrote C:\\Users\\me\\Desktop\\❓ Выбор.html (40 words)`)).toBe(false)
  let out = DAY
  const a = app(on, { out: (tool) => (tool === 'PowerShell' ? out : undefined) })
  await $.turn.start({ text: 'итог', turnId: 't1' })
  await $.tool.call({ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Итог.html"' })
  await $.turn.complete(turnInput('Итог в странице дня.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
  out = 'wrote C:\\Users\\me\\Desktop\\❓ Выбор.html (40 words, about 1 min to read)'
  await $.turn.start({ text: 'дай выбор', turnId: 't2' })
  await $.tool.call({ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Выбор.html"' })
  await $.turn.complete(turnInput('Выбор на рабочем столе.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟣 Chats: status icon')
})

test('a command that only carries the words of a page build (a heredoc writing a test) is no page', async ($, on) => {
  const a = app(on, { out: () => 'ok' })
  await $.turn.start({ text: 'допиши тест', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: "python - <<'PY'\ns += 'node \"C:/x/tools/skills/report/report.mts\" r.md \"C:/Users/me/Desktop/Итог.html\"'\nPY" })
  await $.turn.complete(turnInput('Тест дописан.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('Chats: status icon')
})

// 2026-12-11..14: 11 turns ended on «Жду результата пуша.», «Полный прогон идёт» with their own run in flight and showed no mark.
test('a short final is read while its own background work runs; a short final with nothing running is not', async ($, on) => {
  const prompts: string[] = []
  const a = app(on, { label: (p) => { prompts.push(p); return 'RUNNING' } })
  await $.turn.start({ text: 'прогони', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'node tools/test-scope.mjs --full > full.log', run_in_background: true })
  await $.turn.complete(turnInput('Жду прогон.', { turnId: 't1' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  expect(prompts.at(-1)).toContain('still running')
  await $.turn.start({ text: ENDED, turnId: 't2' })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('shell')] })
  await $.turn.complete(turnInput('Полный прогон идёт.', { turnId: 't2' }))
  await settle()
  expect(a.title()).toBe('🟡 Chats: status icon')
  await $.turn.start({ text: 'ок', turnId: 't3' })
  await $.turn.complete(turnInput('Готово.', { turnId: 't3' }))
  await settle()
  expect(prompts).toHaveLength(2)
  expect(a.title()).toBe('Chats: status icon')
})
