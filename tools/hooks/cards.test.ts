import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { BOX, NOTE, PROPOSED, REFUSED, START_NOW } from './cards.ts'
import { promptInput } from './test-events.ts'
import { fieldsOf } from './narrow.mts'

// The app beneath the hook: a card is proposed with a task id as the desktop app answered on 2026-12-08.
let n = 0
function app(on: On, env: Record<string, string> = {}) {
  mock.env(on, env)
  on('session.id', () => ({ value: 'parent' }))
  on('session.cwd', () => ({ value: 'C:\\work' }))
  mock.clock(on, { now: 1_000_000 })
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('tool.call', (_$, e) => {
    const c = fieldsOf(e)
    if (c['tool'] === 'mcp__ccd_session__start_session' && c['initiation'] === 'own_initiative')
      return { result: `Proposed "${String(c['title'])}" (task_id: task_c${++n}). The user sees a card and nothing runs until they start it.` }
    return { result: 'ok' }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text, ...(e.context ? { context: e.context } : {}) }))
}
const typed = (text: string) => promptInput({ text, origin: { kind: 'composer' } })
const notice = promptInput({ text: '<task-notification>\nsubagent finished\n</task-notification>', origin: { kind: 'task-notification' } })
const propose = (title: string) => ({ tool: 'mcp__ccd_session__start_session' as const, initiation: 'own_initiative', title, prompt: 'p', background: 'b' })

test('a card proposed on a turn a notice began is named at his next message, once he types', async ($, on) => {
  app(on)
  await $.prompt.submit(notice)
  const r = await $.tool.call(propose('Relaunch A'))
  expect(r.context?.at(-1)).toBe(PROPOSED('Relaunch A'))
  // 2026-12-21: «на карточке … прямо над этим сообщением» never told him he must press it
  expect(PROPOSED('Relaunch A')).toContain('Нажми «Start session» на карточке «Relaunch A»')
  const id = `task_c${n}`
  const next = await $.prompt.submit(typed('как дела?'))
  expect(next.context?.at(-1)).toBe(NOTE([[id, 'Relaunch A']]))
  // started by proposal_id: never named again
  await $.tool.call({ tool: 'mcp__ccd_session__start_session', proposal_id: id })
  expect((await $.prompt.submit(typed('ещё'))).context ?? []).toEqual([])
})

test('a card proposed on his own turn is named at once; a click, a dismiss and the off switch drop it', async ($, on) => {
  app(on)
  await $.prompt.submit(typed('сделай X'))
  const r = await $.tool.call(propose('Follow-up B'))
  const b = `task_c${n}`
  expect(r.context?.at(-1)).toBe(NOTE([[b, 'Follow-up B']]))
  await $.tool.call(propose('Follow-up C'))
  const c = `task_c${n}`
  await $.prompt.submit(promptInput({ text: `<system-reminder>\nThe user started your proposal ${b} ("Follow-up B") as session local_15eb08aa-4923-4bb3-9fc0-16d8a0dc2339.\n</system-reminder>`, origin: { kind: 'composer' } }))
  expect((await $.prompt.submit(typed('ok'))).context?.at(-1)).toBe(NOTE([[c, 'Follow-up C']]))
  await $.tool.call({ tool: 'mcp__ccd_session__dismiss_task', task_id: c })
  expect((await $.prompt.submit(typed('ok'))).context ?? []).toEqual([])
})

const wrap = (ask = '') => ({ tool: 'mcp__ccd_turn__wrap_up' as const, recap: 'r', ...(ask ? { ask } : {}) })

test('a wrap_up that leaves an open card unasked is sent back once; one that asks about it, a dismiss or a second try pass', async ($, on) => {
  app(on)
  await $.prompt.submit(notice)
  await $.tool.call(propose('Relaunch F'))
  const f = `task_c${n}`
  expect((await $.tool.call(wrap())).deny).toBe(BOX([[f, 'Relaunch F']]))
  expect((await $.tool.call(wrap())).deny).toBeUndefined()
  await $.tool.call(propose('Follow-up G'))
  const g = `task_c${n}`
  // an ask about the card is the same question twice: sent back; a recap that names it and asks nothing passes
  expect((await $.tool.call({ ...wrap('Запустить новую сессию «Follow-up G»?'), recap: 'Карточка Follow-up G ждёт.' })).deny).toBe(BOX([[g, 'Follow-up G']]))
  await $.tool.call(propose('Follow-up K'))
  const k = `task_c${n}`
  expect((await $.tool.call({ ...wrap(), recap: 'Карточка Follow-up K ждёт клика.' })).deny).toBeUndefined()
  await $.tool.call(propose('Follow-up H'))
  await $.tool.call({ tool: 'mcp__ccd_session__dismiss_task', task_id: `task_c${n}` })
  await $.tool.call({ tool: 'mcp__ccd_session__dismiss_task', task_id: g })
  await $.tool.call({ tool: 'mcp__ccd_session__dismiss_task', task_id: k })
  expect((await $.tool.call(wrap())).deny).toBeUndefined()
})

test('a reminder-only prompt, a plugin message and MAKARASTY_CARDS=off name nothing', async ($, on) => {
  app(on, { MAKARASTY_CARDS: 'off' })
  await $.prompt.submit(notice)
  expect((await $.tool.call(propose('D'))).context ?? []).toEqual([])
  expect((await $.prompt.submit(typed('привет'))).context ?? []).toEqual([])
  expect((await $.tool.call(wrap())).deny).toBeUndefined()
})

test('the reminder-only and plugin prompts are not his turn', async ($, on) => {
  app(on)
  await $.prompt.submit(notice)
  await $.tool.call(propose('E'))
  expect((await $.prompt.submit(promptInput({ text: '<system-reminder>\nLinked sessions now: x\n</system-reminder>', origin: { kind: 'composer' } }))).context ?? []).toEqual([])
  expect((await $.prompt.submit(promptInput({ text: 'The inbox plugin sent a message: hi', origin: { kind: 'composer' } }))).context ?? []).toEqual([])
})

test('his words asking for a separate session bring the start-now note on that turn only', async ($, on) => {
  app(on)
  expect((await $.prompt.submit(typed('исправление запустить в отдельной сессии, если лимита не хватит'))).context?.at(-1)).toBe(START_NOW)
  expect((await $.prompt.submit(typed('Run the fix in a separate session'))).context?.at(-1)).toBe(START_NOW)
  expect((await $.prompt.submit(typed('Можно составить план, а исправление запустить отдельно'))).context?.at(-1)).toBe(START_NOW)
  for (const t of ['можно на это просто отдельный чат запросить', 'Можно отдельными чатами, можно сам', 'Запусти параллельный чат со всем контекстом'])
    expect((await $.prompt.submit(typed(t))).context?.at(-1)).toBe(START_NOW)
  for (const t of ['сделай отдельный файл для отчёта', 'новая задача', 'в отдельном блоке', 'Очень часто refuse, отказы для запуска новых чатов', 'я не хочу новый чат создавать', 'Это именно отдельный чат для отдельных задач?'])
    expect((await $.prompt.submit(typed(t))).context ?? []).not.toContain(START_NOW)
  expect((await $.prompt.submit(promptInput({ text: '<task-notification>\nstart a separate session\n</task-notification>', origin: { kind: 'task-notification' } }))).context ?? []).not.toContain(START_NOW)
})

test('a start the app leaves to his hand tells the chat to ask him; another refusal stays as it is', async ($, on) => {
  let deny = 'This tool isn’t available in a Code Mode session that has been in Auto. This has to be done by hand in the app.'
  mock.env(on, {})
  on('session.id', () => ({ value: 'parent' }))
  on('session.cwd', () => ({ value: 'C:\\work' }))
  mock.clock(on, { now: 1_000_000 })
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('tool.call', () => ({ deny }))
  const start = { tool: 'mcp__ccd_session__start_session' as const, initiation: 'user_asked', title: 'A', prompt: 'p', background: 'b' }
  expect((await $.tool.call(start)).deny).toBe(deny + REFUSED)
  expect((await $.tool.call({ tool: 'mcp__ccd_session__dismiss_task', task_id: 'task_x' })).deny).toBe(deny)
  deny = 'worktree folder is busy'
  expect((await $.tool.call(start)).deny).toBe(deny)
})
