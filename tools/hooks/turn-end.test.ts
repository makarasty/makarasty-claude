import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { FOLLOW_UP } from './gates.ts'
import { mcpCall, promptInput } from './test-events.ts'
import { unasked, unboxed } from './turn-end.ts'

// The plugin's hooks module (gates.ts calls turnEnd from its one Stop hook) runs above these stubs.
function world(on: On, o: { env?: Record<string, string>; said?: string[]; exists?: Set<string> } = {}) {
  on('classic.Stop', () => ({}))
  on('tool.call', (_$, e) => ({
    result: e.tool === 'mcp__ccd_session__start_session' ? 'Proposed "Follow-up" (task_id: task_t1).'
      : e.tool === 'Bash' && 'run_in_background' in e ? 'Command running in background with ID: b7k2. Output is being written to: C:\\x\\b7k2.output' : 'ok',
  }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('session.messages', () => ({ value: (o.said ?? ['Почини']).map((text) => ({ role: 'user' as const, text, toolUses: [] })) }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.root', () => ({ value: '/work' }))
  on('fs.exists', (_$, e) => ({ value: o.exists?.has(e.path.replaceAll('\\', '/')) ?? false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.stat', () => ({ deny: 'ENOENT' }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
}
const stop = async ($: Engine, text: string, active = false, tasks: { id: string; type: string; status: string; description: string; command: string }[] = []): Promise<string> =>
  (await $.classic.Stop({ stop_hook_active: active, last_assistant_message: text, background_tasks: tasks })).block ?? ''
const shell = { id: 'b7k2', type: 'shell', status: 'running', description: 'npm run dev', command: 'npm run dev' }
const his = (text: string) => promptInput({ text, origin: { kind: 'composer' } })
const peer = promptInput({ text: 'Another Claude session sent a message: pushed?', origin: { kind: 'task-notification' } })
const wrap = (recap: string, ask = '') => mcpCall('mcp__ccd_turn__wrap_up', { recap, ...(ask ? { ask } : {}) })

// The three endings of 2026-12-22 that the owner sent as screenshots.
const IN_A_CELL = 'Удаление старых пометок сделано.\n\n**Что осталось**\n\n| Пункт | Где |\n|---|---|\n| 0 попыток в обзвоне значит «без лимита» | Не менял: это изменит поведение кампаний, нужно ваше слово |\n| Рабочие копии | Не нужны, но оставил |'
const ABOVE_CHECKS = 'Обновление влито.\n\n**Нужно от тебя:**\n1. Отметки 28 серий.\n2. Две песни в папку music.\n\n**Чем проверено**\n\n| Проверка | Результат |\n|---|---|\n| Нарезка | совпала |'
const QUESTION = 'Подсказки в Max.\n\nОтправить туда же единый размер пустых экранов?'
const LATER = 'Сообщение координатора разминулось с отправкой, делать больше ничего не нужно.'

test('a need in a table cell or above the checks is sent back once, as a short follow-up', async ($, on) => {
  world(on)
  const r = await stop($, IN_A_CELL)
  expect(r).toContain('нужно ваше слово')
  expect(r).toContain('very last line')
  expect(r.split(FOLLOW_UP).length).toBe(2)
  expect(await stop($, 'Коротко: ничего.', true)).toBe('')
  expect(await stop($, ABOVE_CHECKS)).toContain('Нужно от тебя')
})

test('a need asked at the end passes: a question, a step on the last lines, a dialog in the turn', async ($, on) => {
  world(on, { env: { MAKARASTY_SCREEN: 'off' } }) // the dialog's own wording checks are ask-guard's
  expect(await stop($, `${IN_A_CELL}\n\nСчитать 0 попыток запретом звонить?`)).toBe('')
  await $.prompt.submit(his('ок'))
  expect(await stop($, 'Карточка готова, от тебя нужен клик.\n\nНажми «Start session» на карточке выше.')).toBe('')
  await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Считать 0 запретом?', header: 'Обзвон', multiSelect: false, options: [{ label: 'Да', description: 'Не звонить' }, { label: 'Нет', description: 'Без лимита' }] }] })
  expect(await stop($, IN_A_CELL)).toBe('')
})

test('no need of his now: denied, conditional, put off, quoted, in code, described', () => {
  for (const t of ['От тебя ничего не нужно.', 'Если нужно твоё слово, спрошу.', 'Нужно твоё решение, вопросы задам в конце одним разом.',
    'Чат писал «нужно ваше слово» и не спрашивал.', 'Искал `нужно твоё слово` в ответах.', 'Чат, который ждёт тебя, стоит первым.',
    'Приложение показывает карточку и ждёт твоего клика.', 'Сделал по твоему решению.', 'Nothing here needs your input.'])
    expect([t, unasked(`${t}\n\nЧем проверено: тесты.`)]).toEqual([t, undefined])
  for (const t of ['Решать тебе: менять или нет.', 'Жду твоего слова.', 'Решение за тобой.', 'Від тебе потрібно лише вибрати модель.', 'The rename needs your decision.', 'I am waiting for your answer.'])
    expect([t, unasked(`${t}\n\nЧем проверено: тесты.`) !== undefined]).toEqual([t, true])
})

test('a question he has not answered is repeated when a later message buries it, and only once', async ($, on) => {
  world(on)
  expect(await stop($, QUESTION)).toBe('')
  await $.prompt.submit(peer)
  const r = await stop($, LATER)
  expect(r).toContain('Отправить туда же единый размер пустых экранов?')
  expect(await stop($, 'Отправить туда же единый размер пустых экранов?', true)).toBe('')
  // Settled by the chat after the send-back: not raised a third time.
  await $.prompt.submit(peer)
  expect(await stop($, LATER)).not.toBe('')
  expect(await stop($, 'Размер экранов уже ушёл в Max вместе с подсказками.', true)).toBe('')
  await $.prompt.submit(peer)
  expect(await stop($, LATER)).toBe('')
})

test('his own message ends the question; a progress line does not raise it', async ($, on) => {
  world(on)
  expect(await stop($, QUESTION)).toBe('')
  await $.prompt.submit(peer)
  expect(await stop($, '› Жду прогон, минут десять.', false, [shell])).toBe('')
  await $.prompt.submit(his('Посмотри лучше логи'))
  expect(await stop($, 'Логи чистые.')).toBe('')
})

test('without the box, done after an unchecked edit is sent back; with a passed box it is not read again', async ($, on) => {
  world(on)
  await $.tool.call({ tool: 'Edit', file_path: '/work/app.ts', old_string: 'a', new_string: 'b' })
  const r = await stop($, 'Исправил баг, всё работает.')
  expect(r).toContain('edited code and ran no check')
  expect(r).not.toContain('wrap_up')
  expect(await stop($, 'В браузере не проверено.', true)).toBe('')
  await $.tool.call({ tool: 'Edit', file_path: '/work/app.ts', old_string: 'b', new_string: 'c' })
  await $.tool.call(wrap('Исправил.')) // refused once by the box's own check, passes the second time
  await $.tool.call(wrap('Исправил.'))
  expect(await stop($, 'Исправил.')).toBe('')
})

test('without the box, a shell left running and an unnamed card are named; a chat that waits for its run is left alone', async ($, on) => {
  world(on)
  expect(await stop($, 'Готово, жду прогон тестов.', false, [shell])).toBe('')
  expect(await stop($, 'Готово, страница открывается.', false, [shell])).toContain('b7k2: npm run dev')
  await $.prompt.submit(peer)
  await $.tool.call({ tool: 'mcp__ccd_session__start_session', initiation: 'own_initiative', title: 'Follow-up', prompt: 'p', background: 'b' })
  expect(await stop($, 'Разобрал ответ.')).toContain('"Follow-up" (task_t1)')
})

test('the question on the last line keeps the box checks: a bare "go on?" and an unseen name in backticks', async ($, on) => {
  world(on)
  expect(await stop($, 'Первая часть закрыта.\n\nПродолжать?')).not.toBe('')
  await $.prompt.submit(his('ок'))
  expect(await stop($, 'Настройка найдена.\n\nВключить `NOTES_DIR`?')).toContain('«NOTES_DIR»')
  await $.prompt.submit(his('ок'))
  expect(await stop($, 'Отчёт собран.\n\nСделать из него PDF на рабочем столе?')).toBe('')
})

test('a plain yes to a push question on the last line is his word for the push', async ($, on) => {
  world(on)
  expect(await stop($, 'Коммит готов.\n\nЗапушить его в main на GitHub?')).toBe('')
  await $.prompt.submit(his('да'))
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin main' })).deny).toBeUndefined()
})

test('MAKARASTY_TURN_END=off drops the step', async ($, on) => {
  world(on, { env: { MAKARASTY_TURN_END: 'off' } })
  expect(await stop($, ABOVE_CHECKS)).toBe('')
})

test('a refusal written for the box reads right without it', () => {
  expect(unboxed('Say it. Then call wrap_up again.')).toBe('Say it.')
  expect(unboxed('Clean up, then call wrap_up again. This list comes once.')).toBe('Clean up. This list comes once.')
  expect(unboxed('Go on. Call wrap_up again without the ask.')).toBe('Go on.')
  expect(unboxed('name it in the recap. Ask nothing about it in wrap_up: the card is the question')).toBe('name it in the answer. Ask nothing about it: the card is the question')
})
