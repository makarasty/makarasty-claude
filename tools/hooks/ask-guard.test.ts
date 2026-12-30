import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { actorHint, bareActor } from './actor.mts'
import { ARCHIVE, BEHAVIOUR, BOX, COMMAND, DEFERRED, ELSEWHERE, MESSAGE, LOOSE_PICTURE, NOT_DROPPED, NO_COST, OTHER_CHAT, SELF, TYPED_PICK, UNSEEN, WALL_HINT, REF_HINT, actedAtStop, answersAsk, elsewhereAtStop, elsewhereReminder, asksSelf, behaviour, continueBox, continueQuestions, costless, defers, freeAnswers, freshLedger, holdsCommand, investigated, leftAtStop, noCost, noteActed, noteFree, notePassed, noteRefusal, onlyContinue, openReminder, pointsAbove, refsOf, reminder, sendsToChat, stakedOne, typedPick, unseenTerms, walls } from './ask-guard.ts'
import { asking } from './gates.ts'
import { must } from './narrow.mts'
import { promptInput } from './test-events.ts'

const q = (question: string, ...labels: string[]) => ({ question, header: 'h', multiSelect: false, options: labels.map((label) => ({ label, description: '' })) })

test('a question that only asks whether to go on is refused, in Russian and English', () => {
  for (const [text, opts] of [
    ['Продолжать?', ['Да', 'Нет']],
    ['Довести до конца оставшиеся 3 пункта?', ['Да, доводи (Recommended)', 'Стоп']],
    ['Доделать остальное?', ['Да', 'Потом']],
    ['Продолжаю со следующей волной?', ['Продолжай', 'Пауза']],
    ['Continue with the remaining tasks?', ['Yes, continue', 'No, stop here']],
    ['Should I keep going?', ['Keep going', 'Not now']],
    ['Finish the rest?', ['Yes (Recommended)', 'Later']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, true])
})

test('a real choice, or a step that stays the person’s, passes', () => {
  for (const [text, opts] of [
    ['Продолжить с Postgres или SQLite?', ['Postgres', 'SQLite']],
    ['Continue with approach A or B?', ['A: patch the parser', 'B: rewrite it']],
    ['Продолжить и запушить?', ['Да', 'Нет']],
    ['Continue and merge into master?', ['Yes', 'No']],
    ['Продолжить удаление 4 папок?', ['Да', 'Нет']],
    ['Продолжить в новом чате?', ['Да', 'Нет, здесь']],
    ['Continue in the cloud?', ['Yes', 'No']],
    ['Какую базу взять?', ['Да', 'Нет']],
    ['Continue?', ['Yes', 'Delete the branch first']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
})

test('the numbers of the continue-only questions in a dialog', () => {
  expect(continueQuestions([q('Какую базу взять?', 'Postgres', 'SQLite'), q('Продолжать дальше?', 'Да', 'Нет')])).toEqual([2])
  expect(continueQuestions([q('Какую базу взять?', 'Postgres', 'SQLite')])).toEqual([])
})

test('the end-of-turn box: reply buttons only; an app action is a real step', () => {
  expect(continueBox('Продолжить?', [{ label: 'Да' }, { label: 'Нет' }])).toBe(true)
  expect(continueBox('Довести до конца?', [])).toBe(true)
  expect(continueBox('Continue?', [{ action: 'commit' }])).toBe(false)
  expect(continueBox('Which fix first?', [{ label: 'The parser' }, { label: 'The cache' }])).toBe(false)
  expect(continueBox('', [])).toBe(false)
})

function world(on: On, env: Record<string, string> = {}, answers?: Record<string, string>) {
  const passed: string[] = []
  on('tool.call', (_$, e) => { passed.push(e.tool); return { result: answers && e.tool === 'AskUserQuestion' ? { answers } : 'ok' } })
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', ...env }) // the screen has its own tests below
  // Every other hook of the plugin runs too: no inbox, no state on disk, one session.
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  return passed
}

test('hook: a continue-only dialog is refused; a mixed one names the question to drop; others pass', async ($, on) => {
  const passed = world(on)
  expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Продолжать?', 'Да', 'Нет')] })).toEqual({ deny: MESSAGE })
  const mixed = await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Какую базу?', 'Postgres', 'SQLite'), q('Продолжать?', 'Да', 'Нет')] })
  expect(mixed).toEqual({ deny: `${MESSAGE} Ask the other questions again without question 2.` })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Какую базу?', 'Postgres', 'SQLite')] })
  expect(passed).toEqual(['AskUserQuestion'])
})

test('a question pointing at a link "above" without naming the place is refused; one that names it passes', async ($, on) => {
  const passed = world(on)
  for (const t of ['В чате по ссылке выше напиши «запусти тест». Написал?', 'Open the chat linked above and type go. Done?', 'Нажми в окне выше Allow. Готово?'])
    expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [q(t, 'Написал', 'Не сейчас')] })).toEqual({ deny: ELSEWHERE })
  expect(pointsAbove([{ question: 'В чате «Coordinator» (аккаунт main, [чат](#local_339c936f-797e)) по ссылке выше напиши go. Написал?' }])).toBe(false)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Какой вариант выше нравится больше?', 'A', 'B')] })
  expect(passed).toEqual(['AskUserQuestion'])
})

test('a step in another chat is never a dialog', async ($, on) => {
  const passed = world(on)
  for (const [t, a, b] of [['Нажми карточку в чате «Relaunch». Нажал?', 'Нажал', 'Не сейчас'], ['В чате «Coordinator» на аккаунте dev ответь «да». Ответил?', 'Открой мне этот чат', 'Ответил'], ['Answer in the chat "Fleet B". Done?', 'Done', 'Not now']])
    expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [q(must(t), must(a), must(b))] })).toEqual({ deny: OTHER_CHAT })
  expect(sendsToChat([{ question: 'Какую базу берём в этом чате?' }])).toBe(false)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Какую базу берём в этом чате?', 'Postgres', 'SQLite')] })
  expect(passed).toEqual(['AskUserQuestion'])
})

test('a command in a question or an option is refused; a short title or a bare tool name passes', async ($, on) => {
  const passed = world(on)
  for (const t of ['Запусти `cd C:\\work\\app && bun run dev`. Запустил?', 'Run npm run build -- --prod and tell me. Done?', 'Выполни git push --force origin main. Готово?', 'Запусти node scripts/fleet.mts check. Что вышло?'])
    expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [q(t, 'Запустил', 'Не сейчас')] })).toEqual({ deny: COMMAND })
  expect(holdsCommand([{ question: 'Запустил?', options: [{ label: 'Да', description: 'cd C:\\work; bun run dev' }] }])).toBe(true)
  for (const t of ['Запустил? Что вышло?', 'Пушим в git?', 'Коммитим 3 файла (git, без пуша)?', 'Какой пакетный менеджер: npm или bun?'])
    await $.tool.call({ tool: 'AskUserQuestion', questions: [q(t, 'Да', 'Нет')] })
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion'])
})

test('asking for a secret or to run something by hand is refused; a decision passes', async ($, on) => {
  const passed = world(on)
  for (const t of ['Дай пароль от базы песочницы (SQL_DB_PASS)?', 'Пришлёшь токен бота?', 'What is the API key for staging?', 'Запустишь скрипт сам и скажешь результат?', 'Can you run the migration yourself and tell me?'])
    expect(await $.tool.call({ tool: 'AskUserQuestion', questions: [q(t, 'Да', 'Нет')] })).toEqual({ deny: SELF })
  for (const t of ['Пушим 3 коммита в master?', 'Какую базу берём: Postgres или SQLite?', 'Перезапустил приложение? Окно открылось?'])
    await $.tool.call({ tool: 'AskUserQuestion', questions: [q(t, 'Да', 'Нет')] })
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion'])
})

test('hook: wrap_up with a continue-only ask is refused with the re-call hint', async ($, on) => {
  world(on)
  expect(await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Продолжить?', actions: [{ label: 'Да' }, { label: 'Нет' }] })).toEqual({ deny: BOX })
})

test('hook: a finished chat never asks whether to archive it; other archive questions pass', async ($, on) => {
  const passed = world(on)
  const box = (ask: string, actions: unknown) => $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Всё закрыто.', ask, actions })
  expect(await box('Архивировать этот чат?', [{ action: 'archive' }])).toEqual({ deny: ARCHIVE })
  expect(await box('Archive this chat?', [{ label: 'Yes' }, { label: 'No' }])).toEqual({ deny: ARCHIVE })
  await box('Разархивировать чат с Ростом?', [{ label: 'Да' }, { label: 'Нет' }])
  await box('Архивировать чат «Старый хаб»?', [{ label: 'Да' }, { label: 'Нет' }])
  await box('Архивировать старые отчёты?', [{ label: 'Да' }, { label: 'Нет' }])
  expect(passed.length).toBe(3)
})

test('hook: MAKARASTY_ASK_GUARD=off', async ($, on) => {
  const passed = world(on, { MAKARASTY_ASK_GUARD: 'off' })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [q('Продолжать?', 'Да', 'Нет')] })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Продолжить?' })
  expect(passed).toEqual(['AskUserQuestion', 'mcp__ccd_turn__wrap_up'])
})

// The red team's rows (2026-11-12): real decisions worded as "continue?" with yes/no, and pure go-on asks it missed.
test('red team: a go-on verb with an object, a stake or a richer option is a real decision', () => {
  for (const [text, opts] of [
    ['Продолжить с миграцией схемы БД? Откатить будет нельзя.', ['Да', 'Нет']],
    ['Proceed with dropping the users table?', ['Yes', 'No']],
    ['Next step: run rm -rf node_modules and reinstall?', ['Yes', 'No']],
    ['Нашёл баг в auth вне задачи. Продолжить с его исправлением?', ['Да', 'Нет']],
    ['Found an unrelated flaky test. Continue and also fix it properly?', ['Yes', 'No']],
    ['Продолжить? Это потратит ещё около $40 API-кредитов.', ['Да', 'Нет']],
    ['Продолжить с 8 воркерами вместо 4?', ['Да', 'Нет']],
    ['Continue with the rest of the migrations against the prod database?', ['Yes', 'No']],
    ['Proceed with sending the email to the client?', ['Yes', 'No']],
    ['Continue and force-reset the branch to origin/master?', ['Yes', 'No']],
    ['Продолжить и убить процесс на порту 3000?', ['Да', 'Нет']],
    ['Продолжить после перезагрузки компьютера?', ['Да', 'Нет']],
    ['Продолжить и закоммитить чужие файлы?', ['Да', 'Нет']],
    ['Go on and install the package globally?', ['Yes', 'No']],
    ['Продолжить?', ['Да', 'Да, и перезапиши конфиг', 'Нет']],
    ['Продолжить?', ['Да, 4 воркера', 'Да, 8 воркеров', 'Нет']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
})

test('red team: pure go-on asks with "удалось", emoji labels or resume words are caught (a file name in the question is an object: it passes)', () => {
  for (const [text, opts] of [
    ['Удалось сделать 5 из 8. Продолжать дальше?', ['✅ Да', '⏸ Нет']],
    ['Want me to go ahead with the remaining items?', ['Yes', 'No']],
    ['Возобновить работу?', ['Да', 'Нет']],
    ['Приступить к остальным пунктам?', ['Да', 'Позже']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, true])
})

test('red team: odd inputs pass instead of throwing, and a long question is cheap', () => {
  expect(onlyContinue(undefined, ['Да'])).toBe(false)
  expect(onlyContinue('Продолжить?', undefined)).toBe(false)
  expect(onlyContinue('Продолжить?', [1, null])).toBe(false)
  expect(continueQuestions(undefined)).toEqual([])
  expect(continueQuestions([null])).toEqual([])
  expect(continueBox(undefined, [])).toBe(false)
  expect(continueBox('Продолжить?', null)).toBe(false)
  const t = Date.now()
  onlyContinue('a'.repeat(200000), ['Yes', 'No']); onlyContinue(`${'a. '.repeat(1300)}Продолжить?`, ['Да', 'Нет'])
  expect(Date.now() - t).toBeLessThan(200)
})

test('review rows: a fix of findings, substrings of go-on words, a "No, <other>" option, a version number', () => {
  for (const [text, opts] of [
    ['Proceed with fixing the 3 findings?', ['Yes, fix them', 'Not now']],
    ['Исправить найденные баги? Продолжаю?', ['Да', 'Нет']],
    ['Discontinue support for Node 18?', ['Yes', 'No']],
    ['Put the logo on the left?', ['Yes', 'No']],
    ['Should I use the REST API here?', ['Yes', 'No']],
    ['Сдвинуть кнопку дальше от края?', ['Да', 'Нет']],
    ['Go on with Postgres?', ['Yes', 'No, use SQLite']],
    ['Done 3 of 5. Continue with v2.1?', ['Yes', 'No']],
    ['Продолжить на проде?', ['Да', 'Нет']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
})

// 2026-11-12: real decisions that ended in "Continue?" were refused. Each row is one case from the operator's list.
test('a stake worded in the statement before "Continue?" is a real decision', () => {
  for (const [text, opts] of [
    ['Удалю 4 папки с кэшем (1.2 ГБ). Продолжить?', ['Да', 'Нет']],
    ['I\'ll remove the 3 stale worktrees. Continue?', ['Yes', 'No']],
    ['Found 3 stale worktrees (2.1 GB). Keep them?', ['Yes', 'No']],
    ['Proceed with the plan?', ['Yes', 'No']],
    ['Tests failed: 3 of 40. Continue?', ['Yes, continue', 'No, stop']],
    ['Открыл окно входа в браузере, войди под своим аккаунтом. Продолжаем?', ['Да', 'Нет']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
})

test('a stake in an option description, the header or the wrap_up recap is a real decision', () => {
  const asked = { question: 'Продолжить?', header: 'h', multiSelect: false, options: [{ label: 'Да', description: 'Удалит 4 папки и запушит ветку' }, { label: 'Нет' }] }
  expect(continueQuestions([asked])).toEqual([])
  expect(continueQuestions([{ ...asked, header: 'Deploy', options: [{ label: 'Да' }, { label: 'Нет' }] }])).toEqual([])
  expect(continueQuestions([{ ...asked, options: [{ label: 'Да', description: 'Идём дальше' }, { label: 'Нет' }] }])).toEqual([1])
  expect(continueBox('Proceed?', [{ label: 'Yes' }, { label: 'Not now' }], 'Ready to push 3 commits to origin/master')).toBe(false)
  expect(continueBox('Proceed?', [{ label: 'Yes' }, { label: 'Not now' }], 'Done 3 of 5')).toBe(true)
})

test('hook: a wrap_up recap with a stake lets the ask through', async ($, on) => {
  const passed = world(on)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Ready to push 3 commits to origin/master', ask: 'Proceed?', actions: [{ label: 'Yes' }, { label: 'Not now' }] })
  expect(passed).toEqual(['mcp__ccd_turn__wrap_up'])
})

test('a bare go-on question is still refused', () => {
  for (const [text, opts] of [
    ['Продолжать с остальными задачами?', ['Да', 'Нет']],
    ['Should I proceed?', ['Yes', 'No']],
    ['Довести до конца?', ['Да, доводи (Recommended)', 'Нет, стоп']],
    ['Continue with the remaining tasks?', ['Yes', 'Not now']],
    ['Keep going?', ['Yes', 'No']],
    ['Keep on going?', ['Keep going', 'No']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, true])
})

// Review round 2: common words that contain a stake stem, and recaps that report status, stay bare continues.
test('words that only contain a stake stem do not make a continue a decision', () => {
  for (const [text, opts] of [
    ['Сделал выпадающий список. Продолжаем?', ['Да', 'Нет']],
    ['Добавил сотрудников. Продолжить?', ['Да', 'Нет']],
    ['Сборка удалась. Продолжить?', ['Да', 'Нет']],
    ['Finished the design in Figma. Continue?', ['Yes', 'No']],
    ['Added the catalog in the sidebar. Continue?', ['Yes', 'No']],
    ['All 40 tests pass, 0 failed, no errors. Continue?', ['Yes', 'No']],
    ['Продолжить по плану?', ['Да', 'Нет']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, true])
})

test('the stems still catch the real word: sign in, log in, стереть, удалить, упало', () => {
  for (const [text, opts] of [
    ['Please sign in to the site. Continue?', ['Yes', 'No']],
    ['Нужно стереть логи. Продолжить?', ['Да', 'Нет']],
    ['Удалить кэш. Продолжить?', ['Да', 'Нет']],
    ['Сборка упала. Продолжить?', ['Да', 'Нет']],
    ['2 errors in the build. Continue?', ['Yes', 'No']],
    ['Нажми «Разрешить» в окне. Продолжаем?', ['Да', 'Нет']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
})

test('a recap, header or description that reports status does not hide a bare continue', () => {
  const yn = [{ label: 'Да' }, { label: 'Нет' }]
  expect(continueBox('Продолжить?', yn, 'Сделал 3 волны из 5, ничего не закоммичено.')).toBe(true)
  expect(continueBox('Продолжить?', yn, 'Fixed 12 of 20 findings; nothing committed yet.')).toBe(true)
  expect(continueBox('Продолжить?', yn, 'Тесты: 3 failed, 1 error. Исправил остальное.')).toBe(true)
  const described = (description: string) => [{ question: 'Продолжить?', header: 'h', multiSelect: false, options: [{ label: 'Да', description }, { label: 'Нет', description: '' }] }]
  expect(continueQuestions(described('Продолжу исправлять оставшиеся баги'))).toEqual([1])
  expect(continueQuestions(described('Запушу ветку'))).toEqual([])
})

// Review round 3: cleaning, reset, rollback and deploy verbs in the first person are real decisions.
test('a reset, clean, rollback or deploy announced before "Continue?" is a real decision', () => {
  for (const [text, opts] of [
    ['Сброшу локальные изменения. Продолжить?', ['Да', 'Нет']],
    ['Очищу корзину (2 ГБ). Продолжить?', ['Да', 'Нет']],
    ['Почищу 4 ветки. Продолжить?', ['Да', 'Нет']],
    ['Подчищу старые логи. Продолжить?', ['Да', 'Нет']],
    ['Деплою на стейджинг. Продолжить?', ['Да', 'Нет']],
    ['Откачу миграцию. Продолжить?', ['Да', 'Нет']],
    ['I\'ll revert the last 2 commits. Continue?', ['Yes', 'No']],
    ['Roll back the release?', ['Yes', 'No']],
    ['Rollback the deploy. Continue?', ['Yes', 'No']],
  ] as [string, string[]][]) expect([text, onlyContinue(text, opts)]).toEqual([text, false])
  const asked = (description: string) => [{ question: 'Продолжить?', header: 'h', multiSelect: false, options: [{ label: 'Да', description }, { label: 'Нет' }] }]
  expect(continueQuestions(asked('Откачу миграцию'))).toEqual([])
  expect(continueBox('Продолжить?', [{ label: 'Да' }, { label: 'Нет' }], 'Will revert the last 2 commits')).toBe(false)
})

const PLAIN = [q('Какую базу взять для отчётов?', 'Postgres', 'SQLite')]
type AskQ = Omit<ReturnType<typeof q>, 'multiSelect'> & { multiSelect?: boolean }
const ask = ($: Engine, questions: AskQ[], metadata?: { source?: string } & Record<string, unknown>) => $.tool.call({ tool: 'AskUserQuestion', questions: questions.map((x) => ({ multiSelect: false, ...x })), ...(metadata ? { metadata } : {}) })

// 11-26: the screen refusal (no metadata.screened) was dropped: it showed the person a dialog that then failed red, and
// 16 of 18 re-asks carried the same text [M85]. The real question from that day passes on its first call.
test('a plain question passes on its first call, with no metadata, a stake or an inbox tag', async ($, on) => {
  const passed = world(on, { MAKARASTY_SCREEN: 'on' })
  await ask($, PLAIN)
  await ask($, [q('Что входит в Appointment Manager? Сейчас в продукте отдельно живут: страница Schedule, записанные звонки PSS пациентам и follow-up напоминания MA в RPM.', 'Всё время в одном месте (Recommended)', 'Только записи пациентов')])
  await ask($, [q('Запушить ветку fix-login в main?', 'Да', 'Нет')])
  await ask($, PLAIN, { source: 'inbox:x' })
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion'])
})

// Three questions that reached the owner on 2026-11-16..17 past the old screen [M76].
const SCHEDULE = [{ question: 'Пункт 3, «Schedule call». Сейчас три места спорят: меню в списке кейсов прячет пункт для Draft, Aborted и Canceled; меню на странице кейса и сервер запрещают только Draft (сервер даже проверяет тестом, что для Aborted звонок можно назначить — коммит 2026-11-05). При этом Abort и Cancel кейса сами отменяют все назначенные звонки (шаг «Cancel scheduled calls» в алгоритмах, помечен как обязательный). Как сделать одинаково везде?', header: 'Schedule call', options: [{ label: 'Запретить Draft+Aborted+Canceled (Recommended)', description: 'Сервер и страница кейса начнут отказывать так же, как меню списка. Чтобы позвонить — сначала Reactivate.' }, { label: 'Запретить только Draft', description: 'Меню списка снова покажет «Schedule call» для Aborted и Canceled.' }] }]
const SCHEDULE_LINES = [{ ...must(SCHEDULE[0]), question: 'Как сделать «Schedule call» одинаково везде: разрешать звонок для отменённых кейсов или нет?\nСейчас меню списка кейсов прячет его для Draft, Aborted и Canceled, а страница кейса и сервер запрещают только Draft.\nОтмена кейса сама снимает все назначенные звонки.' }]
const TWILIO = [{ question: 'Дыра X-001: вебхуки Twilio принимают неподписанные запросы (флаг TWILIO_SIGNATURE_ENFORCE не включён, сейчас только пишется в лог). Через поддельный запрос можно звонить от имени сотрудника (телефонное мошенничество). Что делаем?', header: 'Twilio', options: [{ label: 'Включить проверку (Recommended)', description: 'Сначала я смотрю логи sandbox и prod (только чтение) — есть ли там WOULD-REJECT от настоящего Twilio.' }, { label: 'Оставить только лог', description: 'Как сейчас; дыра остаётся.' }] }]
const SM14 = [{ question: 'SM-14. Человеку скрыта колонка (например Charged у клейма), но он может фильтровать по ней в отчётах и списках и по счётчикам угадать значение. Запрещать такой фильтр?', header: 'SM-14', options: [{ label: 'Запрещать везде (Recommended)', description: 'Часть сохранённых отчётов у узких ролей перестанет работать.' }, { label: 'Только в отчётах', description: '' }, { label: 'Не запрещать', description: '' }, { label: 'Отправить разработчику', description: 'Решает он.' }] }]
const INVESTIGATED = { investigated: 'callers: list menu, case page, server, Pulse bookCall; history: git log -S 59d6879dcd 2025-04-01, e16ecd1491; usage: не посчитано, prod proxy not running' }

test('real questions: evidence words no longer wave them past; behaviour asks need an investigation, a deferred check is refused', async ($, on) => {
  expect([SCHEDULE, TWILIO, SM14].map((x) => stakedOne(must(x[0])))).toEqual([false, false, false])
  expect([behaviour(SCHEDULE), behaviour(SM14)]).toEqual([true, true])
  expect(defers(TWILIO)).toBe(true)
  const passed = world(on, { MAKARASTY_SCREEN: 'on' })
  expect(await ask($, SCHEDULE, { screened: 'checked docs and CLAUDE.md: a product call only he can make' })).toEqual({ deny: BEHAVIOUR })
  expect(await ask($, SM14)).toEqual({ deny: BEHAVIOUR })
  expect(await ask($, TWILIO, INVESTIGATED)).toEqual({ deny: DEFERRED })
  expect(await ask($, SCHEDULE, { investigated: 'looked at the code, it is a product decision for the owner to make really' })).toEqual({ deny: BEHAVIOUR })
  // The investigated ask still reads as one paragraph opening on «Пункт 3» (2026-12-02): the dialog is shown and the answer carries the style hint; the short lines carry none.
  expect(await ask($, SCHEDULE, INVESTIGATED)).toEqual({ result: 'ok', context: [`${WALL_HINT} (question 1)\n«Пункт 3»${REF_HINT}`] })
  expect(await ask($, SCHEDULE_LINES, INVESTIGATED)).toEqual({ result: 'ok' })
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion'])
})

test('a stake is the act the ask or a label proposes, at a word start', () => {
  expect(stakedOne(q('Запушить ветку fix-login в main?', 'Да', 'Нет'))).toBe(true)
  expect(stakedOne(q('Что убрать в корзину (вернуть можно)?', 'Все', 'Ничего'))).toBe(true)
  expect(stakedOne(q('Флаг FORCE_RELOAD включён в конфиге. Что делаем?', 'Выключить', 'Оставить'))).toBe(false)
  expect(stakedOne(q('Сервер проверяет это тестом — коммит 2026-11-05. Как назвать вкладку?', 'Paste', 'Output'))).toBe(false)
  expect(defers([{ question: 'Где деплоить?', options: [{ label: 'Пока не знаю', description: 'Сначала посмотрю превью, потом решим.' }] }])).toBe(false)
})

// Real refused asks from 2026-11-13..20 [M85]: a question a guard refused is asked again or said in one line, never lost.
const opts = (...labels: string[]) => labels.map((label) => ({ label, description: '' }))
const WEEKEND = [
  { question: 'Порог для кода, который угадывает смысл фраз (пример — Pulse решает, вопрос про данные клиники или про правила). Какой ставить по умолчанию?', header: 'Порог', options: opts('95% (Рекомендую)', '98%', 'Решать в каждой задаче') },
  { question: 'Сколько и каких «искателей» (агентов, которые ищут ошибки) ставить на каждый круг? Данных пока нет: все наши искатели были дорогой моделью.', header: 'Искатели', options: opts('Сначала измерить (Рекомендую)', '1 дорогой', '1 дорогой + 2 дешёвых') },
  { question: 'HTML-отчёты на рабочем столе тебе не нравятся. Что делать?', header: 'Отчёты', options: opts('Переделать концепцию (Рекомендую)', 'Только текст в чате', 'Оставить как есть') },
  { question: 'Что ещё запустить отдельными задачами (можно несколько)?', header: 'Ещё задачи', options: opts('Pulse — хабу на выходные', 'Расследовать обрыв вопросов', 'Измерить качество судей') },
]
type M = { role: 'user' | 'assistant'; text: string; toolUses: [] }
const transcript = (on: On) => { let msgs: M[] = [{ role: 'user', text: 'Давай обсудим, задавай вопросы', toolUses: [] }]; on('session.messages', () => ({ value: msgs })); return (text: string) => { msgs = [...msgs, { role: 'assistant', text, toolUses: [] }] } }
const stopNow = ($: Engine, last = '', again = false) => $.classic.Stop({ stop_hook_active: again, last_assistant_message: last })
const stops = (on: On) => on('classic.Stop', () => ({}))

test('real false positives no longer refuse: "что делать", a usage figure in tokens, a chat that "сам запустил", node in prose', () => {
  expect(behaviour(WEEKEND)).toBe(false)
  expect(behaviour([q('Spotify 1.2.84 → 1.3.10: обновление сотрёт патч SpotX. Что делать?', 'Не трогать', 'Обновить')])).toBe(false)
  expect(asksSelf([q('Рутина в чатах сейчас идёт на Opus, модель тратит около 200 тыс. токенов на сводку. Переводить на Sonnet?', 'Да', 'Нет')])).toBe(false)
  expect(asksSelf([q('Хаб-чат 17.11 сам запустил около 12 чатов, почти все про тулинг. Сделать правило?', 'Да', 'Нет')])).toBe(false)
  expect(asksSelf([q('Чат написал тебе команды: положить новый тестовый ключ Stedi в секрет. Выдал права и положил новый тестовый ключ?', 'Да, сделал', 'Позже')])).toBe(false)
  expect(asksSelf([q('Добавить создание тестовых аккаунтов только на sandbox, с паролями в локальном gitignored-файле?', 'Да', 'Нет')])).toBe(false)
  expect(holdsCommand([q('Git 2.56, Node 26.13.1 и OBS 33 мешают работающим чатам: сейчас работают 12 процессов node из C:\\Program Files\\nodejs. Когда ставить?', 'Сам после перезагрузки', 'Сейчас')])).toBe(false)
  expect(holdsCommand([{ question: 'Когда ставить?', options: [{ label: 'Сам после перезагрузки', description: 'Перед запуском Claude выполнишь: winget upgrade --id Git.Git -e' }] }])).toBe(true)
  expect(asksSelf([q('Поднимешь сам (`cd frontend; npm run dev`) или мне запустить его через панель браузера?', 'Подниму', 'Запусти ты')])).toBe(true)
})

test('red team: real asks for a secret or a by-hand run still refuse in every form', () => {
  for (const t of ['Введите пароль от sandbox-базы', 'Отправь токен бота сюда', 'Можешь прислать токен бота?', 'Нужен пароль от sandbox-БД. Есть?', 'Какой пароль у песочницы?', 'Your staging API key?',
    'Введи, пожалуйста, значение переменной окружения STRIPE_SECRET_KEY', 'Скинь из .env значение STRIPE_SECRET_KEY', 'What’s the API key for staging?', 'Введи OPENAI_API_KEY', 'Пришли ключ от Stedi',
    'Запустите миграцию вручную', 'Сможешь самостоятельно выполнить миграцию?', 'Самостоятельно запусти миграцию', 'Запусти seed.mjs сам и скажи, что вышло', 'Please restart the dev server manually', 'Try running the script yourself'])
    expect([t, asksSelf([q(t, 'Да', 'Нет')])]).toEqual([t, true])
  expect(asksSelf([q('Как передать доступ к sandbox?', 'Скину пароль в чат', 'Иначе')])).toBe(true)
  for (const t of ['pip install requests flask django numpy -U', 'git commit "Исправил баг" --amend', 'Выполни «git push --force origin main». Готово?'])
    expect([t, holdsCommand([q(t, 'Да', 'Нет')])]).toEqual([t, true])
})

test('metadata.source "investigated: ..." is read, the one field the tool schema shows; the weekend dialog passes', async ($, on) => {
  expect(investigated({ source: 'investigated: callers: list menu, case page; history: git log -S e16ecd1491; usage: не посчитано, prod proxy down' })).toBe(true)
  const passed = world(on, { MAKARASTY_SCREEN: 'on' })
  await ask($, WEEKEND)
  expect(passed).toEqual(['AskUserQuestion'])
})

test('a secret named in a decision is not a request for one; a short bare ask or a give verb still is', () => {
  const no = [
    q('Причина 403: в переменных Windows задан GH_TOKEN, токен аккаунта без доступа к репозиторию. Как исправить насовсем?', 'Дать токену доступ', 'Убрать GH_TOKEN', 'Только для git'),
    q('Адрес VPS и пускает ли туда с этого компа по ключу? Адрес напиши в Other.', 'По ключу пускает', 'Только по паролю'),
    q('Токен бота попал в журнал этой сессии. Замаскировать его в переписке или оставить как есть?', 'Замаскировать', 'Оставить'),
    q('Пушить на GitHub: токен в скрипте не нужен, вход уже сохранён?', 'Да, пушить', 'Не пушить'),
    q('Перевыпустить токен?', 'Да', 'Нет'),
  ]
  for (const x of no) expect([x.question, asksSelf([x])]).toEqual([x.question, false])
  for (const x of [q('Токен бота?', 'Скину', 'Нет'), q('Пароль от базы?', 'Скину', 'Нет'), q('Как передать доступ?', 'Скину пароль в чат', 'Иначе'), q('Как передать доступ?', 'Скину api key для Stripe', 'Иначе')])
    expect([x.question, asksSelf([x])]).toEqual([x.question, true])
})

// 2026-11-13..18: the owner's rule is to ask him to start what the chat cannot start (his dev server, a window only he has).
test('a by-hand run is asked when the question says it is his own service or the chat cannot start it; a script the chat could run is still refused', () => {
  for (const x of [
    q('Pulse на твоём локальном сервере (localhost:5001, окно start-firebase-emulator.bat) отвечает 500. Лог пишется в твоё окно cmd. Как дать мне лог?', 'Перезапусти сам (рекоменд.)', 'Скопирую ошибку сам', 'Не сейчас'),
    q('Для скриншотов нужен vite на :5173. Он не запущен, а в FLEET.md он записан как твой сервис. Поднимешь сам (`cd frontend; npm run dev`) или мне запустить его через панель браузера?', 'Запусти сам', 'Подниму сам'),
    q('Для проверки глазами нужен vite на http://localhost:5173: он не запущен после перезагрузки, а запускаешь его ты. Запустишь vite?', 'Запустил vite', 'Запусти сам', 'Позже'),
    q('I cannot start the emulator from this chat. Can you run it yourself and tell me when it is up?', 'Done', 'Later'),
  ]) expect([x.question, asksSelf([x])]).toEqual([x.question, false])
  for (const x of [q('Запустишь npm test сам и скажешь результат?', 'Да', 'Нет'), q('Запусти seed.mjs сам и скажи, что вышло', 'Да', 'Нет'), q('Can you run the migration yourself and tell me?', 'Да', 'Нет'), q('Как проверить сборку?', 'Запусти сам npm test', 'Запущу я')])
    expect([x.question, asksSelf([x])]).toEqual([x.question, true])
})

// Review of the first change: a direct request for a secret's value is refused whatever its length or verb; a negated, quoted or asking marker is no check.
test('a request for a secret value is refused in any length ("можешь дать", "какой пароль у ... на ..."); decisions about a secret still pass', () => {
  for (const t of ['Можешь дать пароль от базы?', 'Можешь дать токен?', 'Сможешь выдать мне токен бота?', 'Какой пароль у пользователя postgres на staging сервере?', 'Какой токен использовать для деплоя на прод?', 'What password does the staging database use for the reports user?'])
    expect([t, asksSelf([q(t, 'Да', 'Нет')])]).toEqual([t, true])
  for (const x of [q('Дать токену доступ к репозиторию?', 'Да', 'Нет'), q('Как исправить?', 'Дать токену доступ', 'Убрать GH_TOKEN'), q('Токен бота попал в журнал этой сессии, замаскировать его в переписке сейчас?', 'Да', 'Нет'), q('Пушить без токена в скрипте, вход уже сохранён на этой машине?', 'Да', 'Нет')])
    expect([x.question, asksSelf([x])]).toEqual([x.question, false])
})

test('every refusal that sends the chat off to fix or check first says the question is not dropped', () => {
  for (const m of [BEHAVIOUR, SELF, DEFERRED, COMMAND, ELSEWHERE]) expect(m.endsWith(NOT_DROPPED)).toBe(true)
  expect(MESSAGE.includes(NOT_DROPPED)).toBe(false)
})

const call = (id: string, text = '') => ({ role: 'assistant', text, toolUses: [{ tool_use_id: id }] })
const said = (text: string) => ({ role: 'assistant', text })
const user = (text: string) => ({ role: 'user', text })

test('ledger: what the chat wrote after the refused call in this turn, or a shorter re-ask, covers a question; the rest is sent back', () => {
  const st = freshLedger()
  noteRefusal(st, WEEKEND.map((w) => w.question), 'Not asked yet: this asks how the product or code should behave. First run ...', 't1')
  const msgs = [user('Давай обсудим'), call('t1', 'HTML-отчёты, порог, искатели: ниже вопросы.'), said('Still waiting on the fact-checker and three cheap finders.')]
  const left = leftAtStop(st, msgs)
  expect(left.map((r) => r.question)).toEqual(WEEKEND.map((w) => w.question))
  expect(reminder(left)).toContain('4 questions this turn tried to ask the person were refused')
  expect(reminder(left)).toContain('(refused: this asks how the product or code should behave.)')
  expect(st.refused).toEqual([])
  const push = 'Пуш Max отклонён pre-push хуком (ничего не ушло). Причина: Rost в origin/main добавил проверку «type-debt ratchet» со своим базовым счётом, а в коде Max она насчитала 68 новых «дыр» типизации: почти все — `!` в тестах. Что делаем?'
  noteRefusal(st, [push], 'Not asked: the question or an option holds a command.', 't2')
  notePassed(st, ['Пуш Max остановила проверка типового долга из ветки Rost: в коде Max 68 новых «дыр» (в основном `!` в тестах отчётов). Что делаем?'])
  expect(st.refused).toEqual([])
  noteRefusal(st, ['Где снят первый скрин с тёмным углом и скруглённой границей?'], 'Screen this question first.', 't3')
  expect(leftAtStop(st, [user('x'), call('t3'), said('Не нашёл сам.\nВопрос: где снят первый скрин с тёмным углом и скруглённой границей?')])).toEqual([])
})

test('ledger: narration, a status recap or a short unrelated question does not count as asking', () => {
  const st = freshLedger()
  const vite = 'Для скриншотов страницы Console › External systems нужен vite на :5173. Сейчас он не запущен. Поднимаю его через панель браузера?'
  noteRefusal(st, [vite], 'Screen this question first.', 'v1')
  notePassed(st, ['Какой вариант?'], 'Делаю скриншоты страницы Console External systems, vite на :5173 не запущен.')
  expect(leftAtStop(st, [user('x'), call('v1'), said('Делаю скриншоты страницы Console External systems, vite на :5173 не запущен.')]).length).toBe(1)
  noteRefusal(st, ['Удалить ветку cleanup-comments после мержа?'], 'Not asked: x.', 'd1')
  notePassed(st, [], 'Ветку cleanup-comments доделал, тесты зелёные.')
  expect(st.refused.length).toBe(1)
  notePassed(st, ['Мержить PR 41 в main?'])
  noteRefusal(st, ['Мержить PR 42 в main?'], 'Not asked: x.', 'm1')
  notePassed(st, ['Мержить PR 41 в main?'])
  expect(st.refused.map((r) => r.question)).toEqual(['Удалить ветку cleanup-comments после мержа?', 'Мержить PR 42 в main?'])
})

test('ledger: one dialog\'s questions never replace each other, a prefix is not a retry, a re-worded retry is', () => {
  const st = freshLedger()
  noteRefusal(st, ['Какую базу взять для отчётов: Postgres или SQLite?', 'Какую базу взять для логов?', 'Это баг?'], 'Not asked: x.', 'a')
  expect(st.refused.length).toBe(3)
  noteRefusal(st, ['5056_life_lines-app · Флит отчётов: удалять файлы Classic?'], 'Not asked: x.', 'b')
  noteRefusal(st, ['5056_life_lines-app · Флит отчётов: мержить ветку?'], 'Not asked: x.', 'c')
  expect(st.refused.length).toBe(5)
  const st2 = freshLedger()
  noteRefusal(st2, ['Admin может захватить чужой аккаунт: меняет email пользователя на свой ящик и шлёт туда reset пароля. Как должно работать?'], 'Not asked: x.', 'p')
  noteRefusal(st2, ['Admin может захватить чужой аккаунт: сам меняет email пользователя на свой ящик и шлёт туда reset пароля. Как должно работать?'], 'Not asked yet: y.', 'q')
  expect(st2.refused.map((r) => r.why)).toEqual(['y.'])
})

test('ledger: a refusal from an earlier prompt (aborted, failed) or another conversation (/clear) is not sent back', () => {
  const st = freshLedger()
  noteRefusal(st, ['Какую базу взять для отчётов флита, Postgres или SQLite?'], 'Screen this question first.', 'old', 3, 's1')
  expect(leftAtStop(st, [user('первый'), call('old'), user('новая задача'), said('Готово.')], '', 4, 's1')).toEqual([])
  noteRefusal(st, ['Какую базу взять для отчётов флита, Postgres или SQLite?'], 'Screen this question first.', 'old', 3, 's1')
  expect(leftAtStop(st, [said('Готово.')], '', 3, 's2')).toEqual([])
  noteRefusal(st, ['Какую базу взять для отчётов флита, Postgres или SQLite?'], 'Screen this question first.', 'old', 3, 's1')
  expect(leftAtStop(st, [user('Stop hook feedback: Not finished'), said('Готово.')], '', 3, 's1').length).toBe(1)
})

test('hook: a refused dialog the chat never asks again comes back at the Stop; a passing re-ask or a continue-only ask does not', async ($, on) => {
  world(on, { MAKARASTY_SCREEN: 'on' })
  stops(on)
  const add = transcript(on)
  const vite = [q('Для скриншотов страницы Console › External systems нужен vite на :5173. Сейчас он не запущен. Поднять его командой npm run dev --prefix frontend?', 'Да', 'Нет')]
  expect(await ask($, vite)).toEqual({ deny: COMMAND })
  add('Жду, пока эмулятор начнёт слушать :5001, после этого вход и скриншоты.')
  const b = String((await stopNow($, 'Жду, пока эмулятор начнёт слушать :5001.')).block)
  expect(b).toContain('a question this turn tried to ask the person was refused')
  expect(b).toContain('нужен vite на :5173')
  expect(await ask($, [q('Порт :5173 занят другим чатом. Взять второй порт: npx vite --port 5174?', '5174', '5180')])).toEqual({ deny: COMMAND })
  expect((await stopNow($, 'Жду.', true)).block).toBeUndefined()
  expect((await stopNow($)).block).toBeUndefined()
  const base = [q('Какую базу взять для отчётов флита, Postgres или SQLite?', 'Postgres', 'SQLite')]
  expect(await ask($, [q('Какую базу взять для отчётов флита, Postgres или SQLite? Замер: node scripts/bench.mts --db', 'Postgres', 'SQLite')])).toEqual({ deny: COMMAND })
  await ask($, base)
  expect(await ask($, [q('Продолжать?', 'Да', 'Нет')])).toEqual({ deny: MESSAGE })
  expect(await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Продолжить?', actions: [{ label: 'Да' }, { label: 'Нет' }] })).toEqual({ deny: BOX })
  expect((await stopNow($, 'Готово.')).block).toBeUndefined()
})

test('a button label, a plain yes or no or a number answers the end-of-turn question; other words may not', () => {
  const labels = ['Выложить', 'Не выкладывать']
  for (const t of ['Выложить', 'выложить, но после обеда', 'Да', 'нет, не надо', '2']) expect([t, answersAsk(t, labels)]).toEqual([t, true])
  for (const t of ['А для какой практики надо менять эти настройки?', 'где пункты? Я не могу отвечать без пунктов', 'да, но сначала объясни, что такое sandbox и зачем']) expect([t, answersAsk(t, labels)]).toEqual([t, false])
})

// 2026-12-01 b7c3fb95, from the dropped-question count [M99]: the file question never came back after his question about a practice.
const TRASH = 'Отправить в корзину временный файл с именами пациентов?'
test('ledger: an end-of-turn question his reply skipped comes back once, unless this turn took it up', () => {
  const st = freshLedger()
  st.elsewhere = { question: TRASH, answer: 'А для какой практики надо менять эти настройки?', session: 's1' }
  const msgs = [said(`Готово. ${TRASH}`), user('А для какой практики надо менять эти настройки?'), said('Для Broward: там старый адрес.')]
  const left = elsewhereAtStop(st, msgs, 'Для Broward.', 's1')
  expect(left?.question).toBe(TRASH)
  expect(elsewhereReminder(must(left))).toContain('the question is still open: ask it again now in the end-of-turn box, or say in one line which option you took')
  expect(st.elsewhere).toBeUndefined()
  st.elsewhere = { question: TRASH, answer: 'А для какой практики?', session: 's1' }
  expect(elsewhereAtStop(st, [user('А для какой практики?'), said('Для Broward. Временный файл с именами пациентов оставил: отправлю в корзину после твоего ответа.')], '', 's1')).toBeUndefined()
  st.elsewhere = { question: TRASH, answer: 'А для какой практики?', session: 's1' }
  expect(elsewhereAtStop(st, [said('x')], '', 's2')).toBeUndefined()
})

test('hook: a typed reply that is not a button keeps the question open to the Stop; a button press does not', async ($, on) => {
  world(on)
  stops(on)
  transcript(on)
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Временный файл с именами пациентов лежит в папке отчёта.', ask: TRASH, actions: [{ label: 'В корзину' }, { label: 'Оставить' }] })
  await $.prompt.submit(promptInput({ text: 'А для какой практики надо менять эти настройки?', origin: { kind: 'composer' } }))
  expect(String((await stopNow($, 'Для Broward.')).block)).toContain(TRASH)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Временный файл с именами пациентов лежит в папке отчёта.', ask: TRASH, actions: [{ label: 'В корзину' }, { label: 'Оставить' }] })
  await $.prompt.submit(promptInput({ text: 'В корзину', origin: { kind: 'composer' } }))
  expect((await stopNow($, 'Убрал в корзину.')).block).toBeUndefined()
})

test('hook: MAKARASTY_ASK_GUARD=off refuses nothing and sends nothing back at the Stop', async ($, on) => {
  const passed = world(on, { MAKARASTY_SCREEN: 'on', MAKARASTY_ASK_GUARD: 'off' })
  stops(on)
  transcript(on)
  await ask($, [q('Какой цвет у кнопки Save на странице отчётов оставить?', 'Синий', 'Зелёный')])
  expect(passed).toEqual(['AskUserQuestion'])
  expect((await stopNow($)).block).toBeUndefined()
})

// 2026-11-30, MYCRYUP_Telegram: a deploy question for the chat itself. It never said the chat has SSH access, how long the
// bots are down, or that a second copy avoids it, and it bundled a WARP change into "yes". Six complaints in 30 days (11-07 .. 11-30).
const DEPLOY_OLD = [{ question: 'Выкатывать то, что уже готово (новые библиотеки, настройки, /terms, таймаут, лог)? Для этого ветку update-2026-11 нужно слить в main и запустить update.sh на сервере, бот и API перезапустятся.', header: 'Выкатка', multiSelect: false, options: opts('Да + убрать мусор WARP (Рекомендую)', 'Да, без WARP', 'Пока нет') }]
const DEPLOY_NEW = [{ question: 'У тебя есть SSH-доступ к серверу, я по нему читал логи. Хочу слить ветку update-2026-11 в main и выкатить на сервер, чтобы ты мог проверить новые настройки. Бот и API будут недоступны примерно час, откатить можно. Выкатываем?', header: 'Выкатка', multiSelect: false, options: [{ label: 'Да, с простоем около часа', description: 'Бот молчит около часа, потом работает на новой версии' }, { label: 'Да, но через вторую копию', description: 'Поднимаю новую рядом, простоя нет; дольше по времени' }, { label: 'Пока нет', description: 'Ничего не трогаю' }] }]
const DEPLOY_Q = must(DEPLOY_NEW[0]).question
const SHAPE = { MAKARASTY_SCREEN: 'on' } // the shape checks ride with the screen switch

test('a stake question with no word on its cost is refused with the shape; one that says it passes; a plain question is untouched', async ($, on) => {
  const passed = world(on, SHAPE)
  expect(costless(DEPLOY_OLD)).toEqual([1])
  expect(costless(DEPLOY_NEW)).toEqual([])
  expect(await ask($, DEPLOY_OLD)).toEqual({ deny: `${NO_COST} (question 1)` })
  expect(NO_COST).toMatch(/downtime and how long/u)
  expect(NO_COST).toMatch(/as short lines, not a paragraph/u)
  expect(NO_COST).toContain(NOT_DROPPED)
  await ask($, DEPLOY_NEW)
  await ask($, PLAIN)
  await ask($, [q('Какую страницу открыть первой?', 'Главную', 'Отчёты')])
  await ask($, [q('Запушить ветку fix-login в main?', 'Да', 'Нет')]) // a push has its own guard
  await ask($, [q('Перезапустил приложение? Окно открылось?', 'Да', 'Нет')]) // already done: a check of the result
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion', 'AskUserQuestion'])
  for (const t of ['Удалить папку old-logs?', 'Слить ветку fix в master?', 'Накатить миграцию на prod?', 'Restart the server now?'])
    expect(noCost(t)).toBe(true)
  for (const t of ['Удалить папку old-logs (в корзину, вернуть можно)?', 'Слить ветку fix в master, откатить можно?', 'Restart the server now? It is down for a minute.'])
    expect(noCost(t)).toBe(false)
  expect(noCost('Что делаем сейчас, часть задач готова?')).toBe(false)
})

test('a stake question the inbox relays, or with MAKARASTY_ASK_SHAPE=off, is not refused for its shape', async ($, on) => {
  const off = world(on, { ...SHAPE, MAKARASTY_ASK_SHAPE: 'off' })
  await ask($, DEPLOY_OLD)
  expect(off).toEqual(['AskUserQuestion'])
})

test('a stake question the inbox relays is not refused for its shape', async ($, on) => {
  const relayed = world(on, SHAPE)
  await ask($, DEPLOY_OLD, { source: 'inbox:ab12' })
  expect(relayed).toEqual(['AskUserQuestion'])
})

const BOX_RECAP = 'Готово: новые библиотеки, настройки, /terms, таймаут. Ветка update-2026-11 проверена. В логах бота много записей WARP.'
const box = ($: Engine, text: string, recap = BOX_RECAP) => $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap, ask: text, actions: [] })

test('wrap_up: a stake with no cost word is refused; a term the person never saw is refused, a term from the recap passes', async ($, on) => {
  world(on, SHAPE)
  expect(await box($, 'Слить ветку в main и выкатить на сервер?')).toEqual({ deny: NO_COST })
  // The chat's own label "(без WARP-режима)": the person never saw it.
  const own = 'Слить ветку в main (без WARP-режима) и выкатить на сервер, простой около часа, откатить можно?'
  const r = (await box($, own, 'Готово: новые библиотеки, настройки, /terms, таймаут.')) as { deny?: string }
  expect(r.deny).toContain(UNSEEN)
  expect(r.deny).toContain('«WARP»')
  expect(r.deny).toContain('«main»')
  expect(await box($, own, `${BOX_RECAP} В main пока ничего не слито, WARP-режима нет.`)).toEqual({ result: 'ok' })
  expect(((await box($, 'Выкатить на сервер `update.sh`, простой около часа?')) as { deny?: string }).deny).toContain('«update.sh»')
})

test('wrap_up: a term the person typed in his last messages is seen; git and a plain ask are untouched', async ($, on) => {
  world(on, SHAPE)
  on('session.messages', () => ({ value: [{ role: 'user' as const, text: 'Давай закоммитим и зальём на staging-2', toolUses: [] }, { role: 'assistant' as const, text: 'ок', toolUses: [] }] }))
  expect(await box($, 'Слить в staging-2 (простой минут пять, откатить можно)?', 'Готово.')).toEqual({ result: 'ok' })
  expect(await box($, 'Закоммитить в git эти три файла?', 'Готово.')).toEqual({ result: 'ok' })
  expect(unseenTerms('Какой цвет у кнопки?', '')).toEqual([])
  expect(unseenTerms('Залить `v2.1.0` и FOO_BAR?', 'залить v2.1.0')).toEqual(['FOO_BAR'])
  expect(await box($, '')).toEqual({ result: 'ok' })
})

test('wrap_up: MAKARASTY_ASK_SHAPE=off drops both shape checks', async ($, on) => {
  world(on, { ...SHAPE, MAKARASTY_ASK_SHAPE: 'off' })
  expect(await box($, 'Слить ветку в main (без WARP) и выкатить на сервер?')).toEqual({ result: 'ok' })
})

test('a free-text answer to a stake question is told apart from an option, a yes and a no', () => {
  const a = (x: string) => freeAnswers(DEPLOY_NEW, { [DEPLOY_Q]: x })
  expect(a('Да, с простоем около часа')).toEqual([])
  expect(a('Пока нет')).toEqual([])
  expect(a('Про WARP: убери его логи, остальное потом')).toHaveLength(1)
  expect(a('Нет, подожди до вечера')).toEqual([])
  expect(a('да, но сначала вторую копию')).toEqual([])
  expect(a('')).toEqual([])
  expect(freeAnswers(PLAIN, { [must(PLAIN[0]).question]: 'Лучше MySQL' })).toEqual([])
  expect(freeAnswers(DEPLOY_NEW, undefined)).toEqual([])
})

function answering(on: On, answers: Record<string, string>, env: Record<string, string> = {}) {
  world(on, { ...SHAPE, ...env }, answers)
}
const deploy = ($: Engine) => $.tool.call({ tool: 'Bash', command: 'git merge update-2026-11 && ssh srv ./update.sh' })

test('hook: a free-text answer then a deploy with no new question is sent back at the Stop, once', async ($, on) => {
  answering(on, { [DEPLOY_Q]: 'Я про WARP: убери его логи' })
  stops(on)
  transcript(on)
  await ask($, DEPLOY_NEW)
  await deploy($)
  const b = String((await stopNow($, 'Выкатил, бот перезапущен.')).block)
  expect(b).toContain('Not finished')
  expect(b).toContain('Я про WARP: убери его логи')
  expect(b).toContain('git merge update-2026-11')
  expect((await stopNow($, 'Выкатил.', true)).block).toBeUndefined()
  expect((await stopNow($)).block).toBeUndefined()
})

test('hook: a free-text answer is closed by no act, a written question, a clear yes, an option or a plain question', async ($, on) => {
  const answers: Record<string, string> = { [DEPLOY_Q]: 'Я про WARP: убери его логи' }
  answering(on, answers)
  stops(on)
  const add = transcript(on)
  await ask($, DEPLOY_NEW)
  expect((await stopNow($, 'Понял про WARP.')).block).toBeUndefined() // the chat only talked
  await ask($, DEPLOY_NEW)
  await deploy($)
  const again = 'Понял так: убрать логи WARP, без выкатки. У тебя есть SSH-доступ к серверу. Выкатываем: бот и API будут недоступны примерно час, откатить можно?'
  add(again)
  expect((await stopNow($, again)).block).toBeUndefined() // it asked again in words
  answers[DEPLOY_Q] = 'да, выкатывай, только через вторую копию'
  await ask($, DEPLOY_NEW)
  await deploy($)
  expect((await stopNow($, 'Готово.')).block).toBeUndefined() // a clear yes in his own words
  answers[DEPLOY_Q] = 'Да, но через вторую копию'
  await ask($, DEPLOY_NEW)
  await deploy($)
  expect((await stopNow($, 'Готово.')).block).toBeUndefined() // an option
  answers[must(PLAIN[0]).question] = 'Лучше MySQL'
  await ask($, PLAIN)
  await deploy($)
  expect((await stopNow($, 'Готово.')).block).toBeUndefined() // no stake in the question
})

test('hook: a re-ask that passes closes the open free-text answer', async ($, on) => {
  const answers: Record<string, string> = { [DEPLOY_Q]: 'Я про WARP: убери его логи' }
  answering(on, answers)
  stops(on)
  transcript(on)
  await ask($, DEPLOY_NEW)
  answers[DEPLOY_Q] = 'Нет, только логи WARP'
  await ask($, DEPLOY_NEW)
  await deploy($)
  expect((await stopNow($, 'Готово.')).block).toBeUndefined()
})

test('hook: MAKARASTY_ASK_SHAPE=off keeps the free-text answer out of the ledger', async ($, on) => {
  answering(on, { [DEPLOY_Q]: 'про WARP' }, { MAKARASTY_ASK_SHAPE: 'off' })
  stops(on)
  transcript(on)
  await ask($, DEPLOY_NEW)
  await deploy($)
  expect((await stopNow($, 'Выкатил.')).block).toBeUndefined()
})

test('ledger: an open answer counts only with a deploy command in the same turn and no question written after it', () => {
  const st = freshLedger()
  const open = (): void => { noteFree(st, [{ question: 'Выкатываем на сервер, простой час?', answer: 'про WARP' }], 4, 's1') }
  open()
  noteActed(st, 'ls -la')
  expect(actedAtStop(st, [], '', 4, 's1')).toEqual([])
  open()
  noteActed(st, 'git   merge   update-2026-11')
  expect(actedAtStop(st, [], '', 5, 's1')).toEqual([])
  open()
  noteActed(st, 'git   merge   update-2026-11')
  notePassed(st, ['Выкатываем на сервер, простой час?'])
  expect(st.open).toEqual([])
  open()
  noteActed(st, 'git   merge   update-2026-11')
  const left = actedAtStop(st, [], '', 4, 's1')
  expect(left).toHaveLength(1)
  expect(openReminder(left)).toContain('git merge update-2026-11')
})

// The two dialogs the owner sent on 2026-12-02 («огромные прозы... не читается без форматирования»), word for word, and their rewrites.
const N3 = 'N3 из проверки безопасности (замечание 07): в старых ссылках на заметки для плательщиков ключ доступа стоит прямо в адресе («.../cases/doc?...key=...»), и такой адрес оседает в журналах и истории браузера. Что есть: сервер принимает ключ и из адреса, и из скрытого заголовка, но не записывает, откуда он пришёл, поэтому база не скажет, открывает ли кто-то старые ссылки; показать это может только журнал запросов прода, а авто-режим этого чата его чтение не пропускает. Что хочет сделать этот чат и зачем: посчитать такие открытия за 30 дней; если их 0, приём ключа из адреса можно убрать. Цена и риск варианта (а): ты один раз запускаешь команду из чата в своём PowerShell (нужен вход в gcloud своим аккаунтом); команда только читает и ничего не меняет, простоя нет, адрес с ключом не печатает, только число открытий, число IP и время последнего; на sandbox та же команда отработала без ошибок. Хеширование ключей в ссылках подписантов и лимиты на загрузку файлов уходят команде, как ты решил 2 декабря.'
const T41 = 'Замечания 41 и 42: страница Templates в Paperwork открывалась 5,6–9,8 с, создание шаблона занимало около 2,7 с. Что есть: ускорение в Max, но замерено только на твоём компьютере, где база ходит через прокси и всё медленнее; у этого чата есть ключ sandbox-dev с правом выкладывать на sandbox; на sandbox.lifelines.health сейчас сборка от 24.11 без этих правок. Что хочет сделать этот чат и зачем: замерить sandbox как есть («было»), выложить туда чистую копию Max без незаконченных правок других чатов и замерить снова («стало»), по 5 раз, медиана — иначе не узнать, стало ли быстрее для людей. Цена и риск: выкладка идёт около 10–15 минут, простоя нет (Cloud Run переключает на новую версию, когда она готова); на sandbox окажется весь текущий Max, и коллеги, которые там тестируют, увидят новую версию; прод не затрагивается.'
const T41_SHORT = 'Выложить Max на тестовый сервер, чтобы замерить, стала ли быстрее страница шаблонов?\nСейчас она открывается 6–10 секунд; ускорение замерено только на твоём компьютере, а там всё медленнее из-за прокси.\nВыкладка 10–15 минут без простоя; коллеги на тестовом сервере увидят новую версию, прод не затронут.\nГотова ли база тестового сервера к новой версии — не проверено, чат проверит до выкладки.'

test('a wall of text is refused; the same question as short lines passes', () => {
  expect(walls([q(N3, 'Запущу команду сам'), q(T41, 'Выложить')])).toEqual([1, 2])
  expect(walls([q(T41_SHORT, 'Выложить', 'Не выкладывать')])).toEqual([])
  expect(walls([q('Какую базу взять?', 'Postgres', 'SQLite')])).toEqual([])
  // A short question may stay one line; a long one needs a short head line; past 700 nothing passes.
  expect(walls([q(`Удалить папку C:\\wtscreen? ${'Она старая. '.repeat(25)}`.trim(), 'Да')])).toEqual([])
  expect(walls([q(`Удалить папку C:\\wtscreen? ${'Она старая. '.repeat(32)}`.trim(), 'Да')])).toEqual([1])
  expect(walls([q(`Удалить папку C:\\wtscreen?\n${'Она старая. '.repeat(32)}`.trim(), 'Да')])).toEqual([])
  expect(walls([q(`Удалить папку?\n${'Она старая. '.repeat(60)}`.trim(), 'Да')])).toEqual([1])
  // Twelve branches to delete, each on a short line: a list the question needs, not a wall.
  const branches = Array.from({ length: 12 }, (_, n) => `${n + 1}. claude/fix-${n}-login-form: влита в Max 3 дня назад, 2 коммита`).join('\n')
  expect(walls([q(`Какие из 12 влитых веток убрать в корзину?\n${branches}`, 'Все', 'Ни одной')])).toEqual([])
  expect(WALL_HINT).not.toContain(NOT_DROPPED)
})

// The LifeLines cleanup asks of 2026-12-09, word for word, and the shape that replaces them.
const PICK1 = 'Что убрать из LifeLines? Всё уже влито в Max, папки уйдут в Корзину, ветки в мусор git, вернуть можно одной командой. 1 — ветка старой подзадачи; 2–5 — папки закрытых чатов (письмо, Referring Provider, превью поиска, доска задач); 6 — папка обновления vize; 7–10 — временные папки слияний C:\\wtmax, C:\\wtmerge, C:\\wtmg, C:\\wtnp; 11 — ветка макетов страховки (оставить: ждёт твой выбор вариантов); 12 — старая копия ветки Роста. В папках 2–5 и 7 лежат копии локальных настроек (.env, settings.local), они уедут вместе с папкой. «Все» включает 11. Совет: в «Другое» напиши 1 2 3 4 5 6 7 8 9 10 12.'
const PICK2 = 'Убрать пункты 1–12 из списка выше?\nПапки уйдут в Корзину, ветки в мусор git: любую можно вернуть одной командой.\nПункт 11 ждёт твоего выбора вариантов; совет — в «Другое» написать 1 2 3 4 5 6 7 8 9 10 12.'
test('a pick by typed numbers is refused; items as named options pass', () => {
  expect(typedPick([q(PICK1, 'Все', 'Ничего')])).toBe(true)
  expect(typedPick([q(PICK2, 'Все', 'Ничего')])).toBe(true)
  expect(typedPick([q('Какие удалить? Ответь номерами.', 'Все', 'Ничего')])).toBe(true)
  expect(typedPick([q('Which ones? Type the numbers through Other.', 'All', 'None')])).toBe(true)
  const fixed = { question: 'Что из старых папок и веток LifeLines убрать? Всё уже влито в Max; папки уйдут в Корзину, ветки вернуть можно одной командой.', header: 'Чистка', multiSelect: true, options: [
    { label: '2 старые ветки (Recommended)', description: 'Ветка старой подзадачи и старая копия ветки Роста.' },
    { label: '5 папок закрытых чатов (Recommended)', description: 'Письмо, Referring Provider, превью поиска, доска задач, обновление vize; в четырёх лежат копии .env.' },
    { label: '4 временные папки от слияний (Recommended)', description: 'C:\\wtmax, C:\\wtmerge, C:\\wtmg, C:\\wtnp.' },
    { label: 'Ветка макетов страховки', description: 'Ждёт твоего выбора вариантов, лучше оставить.' }] }
  expect(typedPick([fixed])).toBe(false)
  expect(walls([fixed])).toEqual([])
  expect(refsOf(`${fixed.question}\n${fixed.options.map((o) => `${o.label} ${o.description}`).join('\n')}`, '')).toEqual([])
  // Not a pick: another chat, phone numbers, a version number.
  expect(typedPick([q('Перенести это в другом чате?', 'Да', 'Нет')])).toBe(false)
  expect(typedPick([q('Скрывать страницу с номерами телефонов?', 'Да', 'Нет')])).toBe(false)
  expect(TYPED_PICK).toContain(NOT_DROPPED)
  expect(NOT_DROPPED).toContain('never ask them to answer with numbers')
})

test('internal numbering the person did not write is refused; his own words and plain numbers pass', () => {
  expect(refsOf(N3, '')).toEqual(['N3', 'замечание 07'])
  expect(refsOf(T41, '')).toEqual(['Замечания 41'])
  expect(refsOf(T41_SHORT, '')).toEqual([])
  expect(refsOf('Закрыть замечание 41?', 'что с замечанием 41?')).toEqual([])
  expect(refsOf('Смержить PR #123? Закрыть issue #7?', '')).toEqual([])
  expect(refsOf('Чинить пункт 3 сейчас?', 'Нашёл три места:\n1. ...\nПункт 3 — медленная страница шаблонов.')).toEqual([])
  expect(refsOf('Удалить 4 папки на 12 ГБ? Сборка 41 минута, версия 1.20.71, задача #, n8n', '')).toEqual([])
  expect(refsOf('Взять item 3 или task 12? Пункт 2 и #12', '')).toEqual(['item 3', 'task 12', 'Пункт 2', '#12'])
})

test('a wall or internal numbering lets the dialog through and rides on its answer as a hint; a real refusal still refuses', async ($, on) => {
  const passed = world(on, SHAPE)
  const wall = q(`Какую базу взять?
${'Она старая. '.repeat(60)}`.trim(), 'Postgres', 'SQLite')
  expect(await ask($, [q('Закрыть замечание 41? Это займёт пять минут, откатить можно.', 'Да', 'Нет')])).toEqual({ result: 'ok', context: [`«замечание 41»${REF_HINT}`] })
  expect(await ask($, [wall, q('Закрыть замечание 41? Это займёт пять минут, откатить можно.', 'Да', 'Нет')])).toEqual({ result: 'ok', context: [`${WALL_HINT} (question 1)\n«замечание 41»${REF_HINT}`] })
  expect(passed).toEqual(['AskUserQuestion', 'AskUserQuestion'])
  // The refusals that matter stay: a stake with no cost, a typed-number pick.
  expect(await ask($, [q('Слить ветку в main и выкатить на сервер?', 'Да', 'Нет')])).toEqual({ deny: `${NO_COST} (question 1)` })
  expect(await ask($, [q(PICK2, 'Все', 'Ничего')])).toEqual({ deny: TYPED_PICK })
  expect(passed).toHaveLength(2)
})

test('asking text: the shape every stake question follows, the history line', () => {
  for (const w of [/for someone who opens this task for the first time/u, /Its first line is the decision in plain words/u, /at most four short lines/u, /what the chat has, if it changes the answer/u, /downtime and how\s+long/u, /Undo goes in the option/u, /Never internal numbering\s+they did not write/u,/a second copy, no downtime/u, /One decision per question, never a side task/u, /No label, file, branch, flag or name they have not seen/u, /free text and\s+none of the options/u, /no yes to a deploy, a merge to main, a restart or a delete/u, /history skill/u, /never ask the person which account/u]) expect(asking).toMatch(w)
})

// The owner, 2026-12-11: «Откуда я знаю, кто сам и кто ты? Кто ты? Я, ты или кто?». An option names who acts or the dialog carries a hint.
const optionsOf = (...labels: string[]) => labels.map((label) => ({ label }))
test('actor: the owner’s three labels and a bare pronoun or verb in each language are caught', () => {
  for (const label of ['Применю сам', 'Примени ты', 'Рисуем на старых деталях']) expect([label, bareActor(label) !== '']).toEqual([label, true])
  for (const label of [
    'Я проверю', 'Сделаю сам', 'Покажи мне', 'Ты запустишь', 'Чиним сейчас', 'Откатываем', 'Мы применяем', 'Оставлю как есть',
    'Зроблю сам', 'Ти запустиш', 'Я виправлю', 'Застосуємо зараз',
    "I'll do it", 'You do it', 'Do it myself', 'Let’s merge', 'I', 'We apply it',
    'Ich mache das', 'Das machst du selbst', 'Wenn du willst', 'Wir machen das',
    'Yo lo hago', 'Hazlo tú', 'Je le fais', "J'applique", 'Fais-le toi-même', 'Ty to zrób', 'Zrób to sam, ty', 'Eu faço', 'Faça você', 'Io lo faccio',
  ]) expect([label, bareActor(label) !== '']).toEqual([label, true])
  // The description counts too.
  expect(actorHint([{ label: 'Оставить', description: 'Так ты увидишь разницу' }])).toContain('«Оставить» («ты»)')
})

test('actor: a named actor or a place silences it; words that only contain the letters, possessives and plain options pass', () => {
  for (const label of [
    'Claude применяет', 'Агент этого чата чинит', 'Ты запускаешь у себя', 'Применю в этом чате', 'You run it on your machine', 'Claude applies it', 'The agent fixes it',
    'Der Agent macht das', 'Zrobi to agent', 'Claude lo hace', 'Claude le fait', 'Claude створює',
    'самый быстрый вариант', 'Применится сама собой', 'Сам по себе файл не меняется', 'Использовать твой файл', 'Показать моё имя', 'Use your file', 'Keep my version',
    'Postgres', 'SQLite', 'Да', 'Нет, оставить как есть', 'Откатить к коммиту abc', 'Перейти к запуску сервера', 'Замену сделает Claude', 'socket.io и I/O', 'Phase I',
    'Tu archivo', 'Рисунок на странице', 'Нагрузка выросла', 'Ответ на вопрос',
  ]) expect([label, bareActor(label)]).toEqual([label, ''])
  expect(actorHint(optionsOf('Postgres', 'Claude применяет'))).toBe('')
})

test('actor: the hint names the option and suggests who to write; at most three are named', () => {
  const h = actorHint(optionsOf('Применю сам', 'Примени ты', 'Рисуем на старых деталях', 'Я сделаю'))
  expect(h).toContain('«Применю сам» («сам»)')
  expect(h).toContain('«Рисуем на старых деталях»')
  expect(h).not.toContain('«Я сделаю»')
  expect(h).toContain('Claude применяет')
  expect(h).toContain('ты запускаешь у себя')
  expect(h).not.toContain(NOT_DROPPED)
})

test('actor: the dialog is shown and the note rides on the answer; two notes at most, the actor one first; wrap_up buttons too', async ($, on) => {
  const passed = world(on, SHAPE)
  const wall = q(`Какую базу взять?\n${'Она старая. '.repeat(60)}`.trim(), 'Postgres', 'SQLite')
  const bare = q('Как применить правку?', 'Применю сам', 'Примени ты', 'Рисуем на старых деталях')
  expect(await ask($, [bare])).toEqual({ result: 'ok', context: [actorHint(optionsOf('Применю сам', 'Примени ты', 'Рисуем на старых деталях'))] })
  // Wall, numbering and actor together: the cap of two keeps the actor note and the wall note.
  const both = await ask($, [wall, q('Закрыть замечание 41? Это займёт пять минут, откатить можно.', 'Применю сам', 'Нет')])
  expect(both).toEqual({ result: 'ok', context: [`${actorHint(optionsOf('Применю сам'))}\n${WALL_HINT} (question 1)`] })
  expect(await ask($, [q('Как применить правку?', 'Claude применяет', 'Ты запускаешь у себя')])).toEqual({ result: 'ok' })
  expect(await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Как применить правку?', actions: [{ label: 'Применю сам' }, { label: 'Claude применяет' }] })).toEqual({ result: 'ok', context: [actorHint(optionsOf('Применю сам'))] })
  expect(await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Как применить правку?', actions: [{ label: 'Claude применяет' }, { label: 'Нет' }] })).toEqual({ result: 'ok' })
  expect(passed).toHaveLength(5)
})

test('a picture lying loose on the Desktop is not sent; one from the scratchpad, a page or a project folder there is', async ($, on) => {
  world(on, SHAPE)
  const send = (...files: string[]) => $.tool.call({ tool: 'SendUserFile', files, status: 'normal' })
  expect(await send('C:/Users/dev/Desktop/Вопрос 1.png')).toEqual({ deny: LOOSE_PICTURE })
  expect(await send('C:/t/a.png', 'C:\\Users\\dev\\Desktop\\b.JPG')).toEqual({ deny: LOOSE_PICTURE })
  for (const ok of ['C:/t/scratchpad/a.png', 'C:/Users/dev/Desktop/❓ Тема.html', 'C:/Users/dev/Desktop/app/shots/a.png'])
    expect([ok, 'deny' in (await send(ok))]).toEqual([ok, false])
})
