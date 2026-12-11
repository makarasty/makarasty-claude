import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { GAVE_UP, LABELS, giveUp, unseenLabels } from './answer-guard.ts'

// The plugin's hooks module (index.ts registers answer-guard, gates.ts calls it from its one Stop hook) runs above these stubs.
function world(on: On, said: string[] = ['Что с замерами?'], env: Record<string, string> = {}) {
  on('classic.Stop', () => ({}))
  on('tool.call', () => ({ result: 'ok' }))
  on('session.messages', () => ({ value: said.map((text) => ({ role: 'user' as const, text, toolUses: [] })) }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', ...env })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.stat', () => ({ deny: 'ENOENT' }))
}
const stop = async ($: Engine, text: string, active = false): Promise<string> =>
  (await $.classic.Stop({ stop_hook_active: active, last_assistant_message: text })).block ?? ''

// The shape of the 2026-12-11 answer that sent the owner to the keyboard (chat f0f30f85).
const LABELLED = 'Готово. M120 и M121 записаны, прогон 4 дал 74 из 146, held-out ещё не гонял. Проверки зелёные, check.mts отдельно.'
const NO_ACCESS = 'У меня нет доступа к серверу, сделай вручную.'
const GAVE_UP_HEAD = GAVE_UP.slice(0, GAVE_UP.indexOf('(«{p}»)') - 1)

test('an answer built on labels the person never saw is sent back once', async ($, on) => {
  world(on)
  const r = await stop($, LABELLED)
  expect(r).toContain(LABELS)
  expect(r).toContain('«M120»')
  expect(r).toContain('«прогон 4»')
  expect(await stop($, LABELLED, true)).toBe('')
})

test('a label he wrote himself passes, the others still count', async ($, on) => {
  world(on, ['Что с M120 и M121?'])
  const r = await stop($, 'Готово. M120 и M121 записаны, прогон 4 дал 74 из 146.')
  expect(r).toContain('«прогон 4»')
  expect(r).not.toContain('«M12')
})

test('the same answer passes when each label is explained where it stands', async ($, on) => {
  world(on)
  expect(await stop($, 'Готово. M120 (замер скорости ответа) и M121 (замер памяти) записаны, прогон 4 (последний полный) дал 74 из 146.')).toBe('')
})

test('files as links, commands in code, versions and percentiles are not labels', () => {
  expect(unseenLabels('Правка в [check.mts](tools/check.mts), запуск `node M120.mts`, версия 1.20.141, P95 вырос, раздел C10.1, agent 3 мин.', '')).toEqual([])
  expect(unseenLabels('Вариант A: быстрее, но дороже. Вариант B: медленнее.\n\nA. Быстрый путь\nB. Медленный путь', '')).toEqual([])
  expect(unseenLabels('Нужен твой выбор: вариант B.', 'Давай вариант B')).toEqual([])
  expect(unseenLabels('Нужен твой выбор: вариант B.', 'Давай')).toEqual(['вариант B'])
})

test('«нет доступа» with nothing tried is sent back; an agent spawn lets it pass', async ($, on) => {
  world(on)
  expect(await stop($, NO_ACCESS)).toContain(GAVE_UP_HEAD)
  await $.tool.call({ tool: 'Agent', description: '', prompt: 'Find a way in. Done when: logged in or the blocker named.' })
  expect(await stop($, NO_ACCESS)).toBe('')
  // the state is per turn: the next turn starts with nothing tried
  expect(await stop($, NO_ACCESS)).toContain(GAVE_UP_HEAD)
})

test('a turn that ran six tool calls was working on it, not handing it back', async ($, on) => {
  world(on)
  for (let i = 0; i < 6; i++) await $.tool.call({ tool: 'Bash', command: `echo ${i}` })
  expect(await stop($, NO_ACCESS)).toBe('')
})

test('what only the person can do, a negation and a quote of his words are not a hand-back', async ($, on) => {
  world(on)
  for (const ok of ['Пароль от почты я ввести не могу, войди сам.', 'Не могу ввести твой пароль.', 'Не могу не отметить, что тесты зелёные.',
    'Ты написал: «не могу открыть страницу». Открыл, всё работает.', '> У меня нет доступа к серверу', 'Оплатить подписку за тебя я не могу.',
    'Что именно сломалось, сказать не могу: логов нет.', 'I can\'t sign in for you: you need to type the code from the SMS.'])
    expect(giveUp(ok, false), ok).toBeUndefined()
  expect(giveUp('Сам зайти не могу, сделай вручную.', false)).toBe('не могу')
  expect(giveUp('I cannot reach the staging box.', false)).toBe('I cannot')
  expect(await stop($, 'Не могу ввести твой пароль.')).toBe('')
})

test('MAKARASTY_ANSWER_GUARD=off lets the answer end', async ($, on) => {
  world(on, ['Что с замерами?'], { MAKARASTY_ANSWER_GUARD: 'off' })
  expect(await stop($, `${LABELLED} ${NO_ACCESS}`)).toBe('')
})

test('both findings share one block text', async ($, on) => {
  world(on)
  const r = await stop($, `${LABELLED}\n\n${NO_ACCESS}`)
  expect(r).toContain(LABELS)
  expect(r).toContain(GAVE_UP_HEAD)
})

test('a wrap_up recap is read as part of the answer', async ($, on) => {
  world(on)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Прогон 4 дал 74 из 146, M121 записан.', ask: '' })
  expect(await stop($, 'Готово.')).toContain('«M121»')
})
