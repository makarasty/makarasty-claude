import { expect, test } from 'claude-code/testing'
import { boxOptions, phoneAsks, proseOptions, type Item, type PhoneAsk } from '../skills/inbox/core.mts'
import { collapsed, explainHtml, flatTables, headline, mdToTg, phoneKeyboard, rich, tgText } from '../skills/notify/render.mts'
import { STRINGS, langOf, t } from '../skills/notify/strings.mts'
import { must } from './narrow.mts'

// The one table of what the person reads on a phone channel, and the profile line that picks its language.
test('langOf: Russian only when the profile names it on its Language line', () => {
  expect(langOf(undefined)).toBe('en')
  expect(langOf('')).toBe('en')
  expect(langOf('Machine: 32 GB.')).toBe('en')
  expect(langOf('Language: English.\nNotes in Russian are fine.')).toBe('en')
  expect(langOf('Language: Russian')).toBe('ru')
  expect(langOf('\uFEFFLanguage: Russian, plain and short. Machine facts: x')).toBe('ru')
  expect(langOf('Language: русский')).toBe('ru')
  expect(langOf('Язык: русский')).toBe('ru')
  expect(langOf('Machine: x\nlanguage: RUSSIAN.')).toBe('ru')
})

test('t: the language, then English, then the key; {name} filled once, never re-read', () => {
  expect(t('ru', 'done')).toBe('готово')
  expect(t('en', 'done')).toBe('done')
  expect(t(undefined, 'done')).toBe('done')
  expect(t('de', 'done')).toBe('done')
  expect(t('ru', 'no.such.key')).toBe('no.such.key')
  expect(t('en', 'paused', { n: 2 })).toBe('paused: background jobs are still running (2)')
  expect(t('en', 'outNotSent', { pick: 'Yes', why: '{pick} $& x' })).toBe('Yes (not sent: {pick} $& x)')
  expect(t('en', 'paused')).toBe('paused: background jobs are still running ({n})')
})

test('both languages carry the same keys', () => {
  expect(Object.keys(STRINGS.ru).sort()).toEqual(Object.keys(STRINGS.en).sort())
})

const item = (extra: Partial<Item> = {}): Item => ({ id: 'c~1', kind: 'choice', at: 1_000_000, session: 'c', cwd: 'C:\\work\\proj', chat: '', ask: 'Push the branch?', actions: ['Yes', 'No'], ...extra })
const phoneAsk = (...a: Parameters<typeof phoneAsks>): PhoneAsk => must(phoneAsks(...a)[0])
const EN = '\n👇 Tap yes or no, or answer in your own words', RU = '\n👇 Нажми «да» или «нет» или ответь своими словами'

// 2026-12-01: a chat's «мои коммиты» and the Telegram assistant's «я» read as one speaker; the folder name said nothing.
test('a phone question opens with the chat that asks, by its title without the session suffix; no title, no line', () => {
  const at = 1_000_000 + 3 * 60000
  const named = item({ chat: 'Max: замена ESLint (1a2b3c4d)' })
  expect(phoneAsk(named, at, 'ru').html).toBe('<i>спрашивает чат «Max: замена ESLint»</i>\n<b>Push the branch?</b>\n<i>proj · да/нет · 3 мин назад</i>' + RU)
  expect(phoneAsk(named, at, 'en').message.from).toBe('chat "Max: замена ESLint" asks')
  const two = phoneAsks(item({ kind: 'ask', chat: 'Max: x', questions: [{ question: 'Q1' }, { question: 'Q2' }] }), at, 'ru')
  expect(two.every((a) => a.html.startsWith('<i>спрашивает чат «Max: x»</i>\n<b>Q'))).toBe(true)
  expect(phoneAsk(item(), at, 'ru').message.from).toBe('')
})

test('phoneAsk: English with no language, Russian with ru, the same decisions in both', () => {
  const en = phoneAsk(item(), 1_000_000 + 3 * 60000)
  const ru = phoneAsk(item(), 1_000_000 + 3 * 60000, 'ru')
  expect(en.html).toBe('<b>Push the branch?</b>\n<i>proj · yes/no · 3 min ago</i>' + EN)
  expect(ru.html).toBe('<b>Push the branch?</b>\n<i>proj · да/нет · 3 мин назад</i>' + RU)
  expect({ ...en, html: '', message: null }).toEqual({ ...ru, html: '', message: null })
  expect(en.message).toEqual({ from: '', question: 'Push the branch?', context: '', meta: 'proj · yes/no · 3 min ago', note: '', todo: EN.trim() })
  expect(en.options).toEqual(['Yes', 'No'])
  const card = (lang?: string) => phoneAsk(item({ kind: 'card', title: 'Log cleanup' }), 1_000_000 + 2 * 3600e3, lang)
  expect(card().html).toBe('<b>Start "Log cleanup"?</b>\n<i>proj · card · 2 h ago\nstart it from the inbox on the computer</i>')
  expect(card('ru').html).toBe('<b>Запустить «Log cleanup»?</b>\n<i>proj · карточка · 2 ч назад\nзапуск из инбокса на компьютере</i>')
})

// 2026-12-09: the desktop box showed its recap above the question, the phone showed the question alone, and the owner
// could not answer it.
test('a box carries its turn recap under the question on the phone; an ask or a card does not', () => {
  const at = 1_000_000 + 3 * 60000
  const box = phoneAsk(item({ recap: 'Max merged in `13955cd9ac`; cleanup waits for you.' }), at, 'ru')
  expect(box.html).toBe('<b>Push the branch?</b>\nMax merged in <code>13955cd9ac</code>; cleanup waits for you.\n<i>proj · да/нет · 3 мин назад</i>' + RU)
  expect(box.short).toBe('Push the branch?')
  // Over a screen of context the question stands again right above the buttons (owner, 2026-12-28: «я вопроса не вижу»).
  expect(phoneAsk(item({ recap: 'x'.repeat(2500) }), at).html).toMatch(/x{1300}…\n<i>proj · yes\/no · 3 min ago<\/i>\n\n<b>Push the branch\?<\/b>\n👇/u)
  const most = phoneAsk(item({ ask: `${'q'.repeat(599)}?`, recap: Array.from({ length: 40 }, () => 'w'.repeat(200)).join('\n\n') }), at).html
  expect(most.replace(/<[^>]+>/gu, '').length).toBeLessThan(4096)
  expect(phoneAsk(item({ kind: 'card', title: 'T', recap: 'r' }), at).html).not.toContain('\nr\n')
})

test('the account (profile name) is in every meta line and the collapsed line; unknown or empty is left out', () => {
  const at = 1_000_000 + 3 * 60000
  expect(phoneAsk(item(), at, 'ru', 'dev2').html).toBe('<b>Push the branch?</b>\n<i>proj · dev2 · да/нет · 3 мин назад</i>' + RU)
  expect(phoneAsk(item(), at, 'en', 'main').message.meta).toBe('proj · main · yes/no · 3 min ago')
  expect(phoneAsk(item(), at, 'en', 'main').account).toBe('main')
  expect(phoneAsk(item(), at, 'en', undefined).message.meta).toBe('proj · yes/no · 3 min ago')
  expect(phoneAsk(item(), at, 'en', '').account).toBeUndefined()
  const two = phoneAsks(item({ kind: 'ask', questions: [{ question: 'Q1' }, { question: 'Q2' }] }), at, 'en', 'dev')
  expect(two.map((a) => a.message.meta)).toEqual(['proj · dev · question 1 of 2 · 3 min ago', 'proj · dev · question 2 of 2 · 3 min ago'])
  expect(two.every((a) => a.account === 'dev')).toBe(true)
  expect(phoneAsk(item({ kind: 'card', title: 'T' }), at, 'ru', 'dev2').message.meta).toBe('proj · dev2 · карточка · 3 мин назад')
  expect(collapsed('Q?', 'Yes', 'dev2')).toBe('<i>dev2 · Q? — Yes</i>')
  expect(collapsed('Q?', 'Yes')).toBe('<i>Q? — Yes</i>')
  expect(collapsed('Q?', 'Yes', '')).toBe('<i>Q? — Yes</i>')
})

test('phoneKeyboard: the details button is in the language', () => {
  expect(must(must(phoneKeyboard(['Yes', 'No']).inline_keyboard[0]).at(-1)).text).toBe('❔ Details')
  expect(must(must(phoneKeyboard(['Yes', 'No'], true, 'ru').inline_keyboard[0]).at(-1)).text).toBe('❔ Подробнее')
  expect(phoneKeyboard(['Yes', 'No'], false, 'ru').inline_keyboard[0]).toHaveLength(2)
})

test('phoneKeyboard: "Later" on one of several questions; a multi-select question ticks and has Done', () => {
  const data = (k: { inline_keyboard: { callback_data: string }[][] }) => k.inline_keyboard.map((r) => r.map((b) => b.callback_data))
  expect(data(phoneKeyboard(['Yes', 'No'], true, 'ru', { later: true }))).toEqual([['a0', 'a1'], ['s', 'm']])
  expect(must(must(phoneKeyboard(['Yes', 'No'], true, 'ru', { later: true }).inline_keyboard[1])[0]).text).toBe('⏭ Позже')
  const multi = phoneKeyboard(['A', 'B'], true, 'en', { multi: true, sel: [1], later: true })
  expect(multi.inline_keyboard.map((r) => r.map((b) => b.text))).toEqual([['☐ A'], ['☑ B'], ['✅ Done', '⏭ Later', '❔ Details']])
})

test('phoneAsk/phoneAsks: a one-question multi-select ask has its options; each of several questions has "Later"', () => {
  const opts = [{ label: 'A' }, { label: 'B' }]
  const one = phoneAsk(item({ kind: 'ask', questions: [{ question: 'Which?', options: opts, multiSelect: true }] }))
  expect([one.options, one.reply, one.multi]).toEqual([['A', 'B'], true, true])
  const two = phoneAsks(item({ kind: 'ask', questions: [{ question: 'Q1', options: opts }, { question: 'Q2', options: opts, multiSelect: true }] }))
  expect(two.map((p) => [p.q, p.of, p.later, p.multi])).toEqual([['Q1', 2, true, undefined], ['Q2', 2, true, true]])
  expect(must(phoneAsks(item())[0]).later).toBeUndefined() // a single box or question waits as it is
})

// Paths, file names, code and commit hashes read as <code>: monospace, copied by a tap, never a link (Telegram linked
// "COMPLAINTS.md" as a domain, 2026-11-17). Plain words with a slash stay words.
test('rich: code-like parts become <code>, "yes/no" and HTML specials stay text', () => {
  expect(rich('записка в docs/COMPLAINTS.md, коммит 98118dc')).toBe('записка в <code>docs/COMPLAINTS.md</code>, коммит <code>98118dc</code>')
  expect(rich(String.raw`правит ` + '`push-guard`' + String.raw` в C:\Users\x\a.ts и tools/hooks/*.ts`)).toBe(String.raw`правит <code>push-guard</code> в <code>C:\Users\x\a.ts</code> и <code>tools/hooks/*.ts</code>`)
  expect(rich('yes/no, да/нет, a/b, 2026, decade')).toBe('yes/no, да/нет, a/b, 2026, decade')
  expect(rich('A & <b>')).toBe('A &amp; &lt;b&gt;')
  expect(rich('**bold** in `a*b*c`', true)).toBe('<b>bold</b> in <code>a*b*c</code>')
  expect(rich('**`git status` чистый**, **docs/a.md**, glob **/*.ts', true)).toBe('<b><code>git status</code> чистый</b>, <b><code>docs/a.md</code></b>, glob <code>**/*.ts</code>')
  expect(rich('[чат](#local_1), [файл](C:/a/b.md), [сайт](https://a.b/c?x=1&y="2")', true)).toBe('чат, файл, <a href="https://a.b/c?x=1&amp;y=&quot;2&quot;">сайт</a>')
})

// 2026-12-23, owner: «он скидывает мне таблички, еще что-то, и оно не форматировано». The recap went out as raw Markdown.
test('a recap is formatted, whole, its long part folded; a table is a table', () => {
  const at = 1_000_000 + 3 * 60000
  const recap = '**Готово.** Смотри [чат](#local_1).\n\n- раз\n- два\n\n**Чем проверено**\n\n| Проверка | Результат |\n|---|---|\n| `tsc` | **0** ошибок |\n\n' + 'Длинный абзац. '.repeat(50)
  const html = phoneAsk(item({ recap }), at, 'ru').html
  expect(html).toContain('<b>Готово.</b> Смотри чат.\n\n• раз\n• два')
  expect(html).toContain('<table bordered striped><tr><th>Проверка</th><th>Результат</th></tr><tr><td><code>tsc</code></td><td><b>0</b> ошибок</td></tr></table>')
  expect(html).toContain('<blockquote expandable>Длинный абзац.')
  expect(html).not.toContain('**')
  expect(html).not.toContain('|')
})

test('tgText: only a table needs a rich message, where a line break is <br> outside <pre>; flat gives the same words as lines', () => {
  const html = `<b>Q?</b>\n${mdToTg('a\n\n| A | B | C |\n|:--|:-:|--:|\n| 1 | 2 \\| 3 | 4 |\n| x | | y |\n\n```\nk\n\nz\n```')}\n<i>meta</i>`
  expect(tgText(html)).toEqual({ rich_message: { html: '<b>Q?</b><br>a<table bordered striped><tr><th>A</th><th>B</th><th>C</th></tr><tr><td>1</td><td>2 | 3</td><td>4</td></tr><tr><td>x</td><td></td><td>y</td></tr></table><pre>k\n\nz</pre><br><i>meta</i>' } })
  expect(tgText(html, true)).toMatchObject({ text: flatTables(html), parse_mode: 'HTML' })
  expect(flatTables(html)).toContain('• <b>1</b>: B: 2 | 3; C: 4\n• <b>x</b>: C: y')
  expect(tgText('<b>Q?</b>\nx')).toMatchObject({ text: '<b>Q?</b>\nx', parse_mode: 'HTML' })
})

// The same day: «там нет выбора, там есть только сам текст». The question had been written in the text only.
test('a question with no buttons of its own gets them from its words, or says to reply', () => {
  expect(proseOptions('Включить временный обход: прописать запасной адрес в `/etc/hosts` и перезапустить бота?')).toEqual(['Да', 'Нет'])
  expect(proseOptions('Совпал ли отпечаток с тем, что выше?')).toEqual(['Да', 'Нет'])
  expect(proseOptions("Лишаємо всі п'ять змін зі сторінки?")).toEqual(['Так', 'Ні'])
  expect(proseOptions('Push the branch?')).toEqual(['Yes', 'No'])
  expect(proseOptions('Обновишь BIOS сейчас или подождём записи?')).toEqual(['Обновишь BIOS сейчас', 'Подождём записи'])
  expect(proseOptions('Какой вариант строить: «Сохраняет сам» (рекомендую), «Строка с выбором» или «Окно»?')).toEqual(['Сохраняет сам', 'Строка с выбором', 'Окно'])
  for (const free of ['Какой снег и какой блок берём, например «1 и А»?', 'Ответьте по номерам от 1 до 5: ок или что не так?', 'Как вам новые экраны?', 'Когда сотрудник уходит, показывать приёмы?',
    '10 декабря заходили вы, и можно ли отключить вход по паролю?', 'Исправить баг, и можно ли удалить лог?', 'Какой верх берём (1, 2 или 3), и разрешаете запушить в main?',
    'Прокликайте звуки в окне расширения: какие оставить, а какие заменить?', 'Поставьте его и задайте по вопросу: в каком из них сигнала не было?',
    'Откройте страницу, нажмите «Accept recommendations» или выберите своё, затем «Copy answers» и вставьте сюда: что берём?']) expect(proseOptions(free)).toEqual([])
  // Real questions of 2026-12-28..30 that reached the phone with "Подробнее" alone.
  expect(proseOptions('Что сделать: запустить сводку или взяться за улучшения?')).toEqual(['Запустить сводку', 'Взяться за улучшения'])
  expect(proseOptions('Починить пункты 1, 2 и 4 сразу в общей ветке, а в пункте 3 исправить текст, оставив доступ как есть?')).toEqual(['Да', 'Нет'])
  expect(proseOptions('Исправить в форке плагина, чтобы песни играли и при упавшем yt-cipher, и выпустить новый релиз?')).toEqual(['Да', 'Нет'])
  expect(proseOptions('Влить работу Роста, когда её проверки станут зелёными, и отдать облачным чатам семь задач (например, паузы пациентов)?')).toEqual(['Да', 'Нет'])
  expect(proseOptions('Что показывать в списках на телефоне: 1, 2 или 3?')).toEqual(['1', '2', '3'])
  expect(proseOptions('Вопрос прежний: в каком браузере вы открываете чаты с ИИ, в Brave или в Firefox?')).toEqual(['В Brave', 'В Firefox'])
  expect(proseOptions('Кто пишет плагин: отдельный агент, которого ты разрешаешь запустить, или Claude прямо в этом чате?')).toEqual(['Отдельный агент', 'Claude прямо в этом чате'])
  expect(proseOptions('Колокольчик оставляем таким или что-то в нём поменять?')).toEqual(['Колокольчик оставляем таким', 'Что-то в нём поменять'])
  expect(proseOptions('Включите Remote Control у этого чата и напишите «готово», тогда я разошлю ответы?')).toEqual(['Готово'])
  // A box that offers less than its question.
  expect(boxOptions('Какой вид первого окна берём: 1, 2 или 3?', ['Вариант 2', 'Вариант 1'])).toEqual(['Вариант 2', 'Вариант 1', '3'])
  expect(boxOptions('Разрешаешь её там?', ['Я нажал там'])).toEqual(['Я нажал там', 'Нет'])
  expect(boxOptions('Какой кружок?', ['Жёлтый'])).toEqual(['Жёлтый'])
  expect(boxOptions('Запушить?', ['Да', 'Не сейчас'])).toEqual(['Да', 'Не сейчас'])
  const at = 1_000_000 + 3 * 60000
  const yes = phoneAsk(item({ ask: 'Удалить лог?', actions: [] }), at, 'ru')
  expect([yes.options, yes.message.meta, yes.message.todo]).toEqual([['Да', 'Нет'], 'proj · да/нет · 3 мин назад', RU.trim()])
  const free = phoneAsk(item({ ask: 'Какой снег берём?', actions: [] }), at, 'ru')
  expect([free.options, free.reply, free.message.meta, free.message.todo]).toEqual([[], true, 'proj · вопрос · 3 мин назад', '✍️ Кнопок нет: ответь на это сообщение своими словами'])
  expect(phoneAsk(item({ ask: 'Удалить лог?' }), at, 'ru').options).toEqual(['Yes', 'No']) // the chat's own buttons win
  expect(phoneAsk(item({ ask: 'Какой кружок?', actions: ['Жёлтый', 'Фиолетовый'] }), at, 'ru').message.meta).toBe('proj · вопрос · 3 мин назад')
})

// 2027-01-01, owner: «я не сразу понимаю, что мне делать … картинок он присылает в разы больше … очень сложно выбрать то, что
// нравится». The pictures came as separate messages, none of an option's words came at all.
test('a look to choose: one message, its pictures in a grid on top in the order of the options, their words, the pick starred, what to do last', () => {
  const at = 1_000_000 + 3 * 60000
  const file = (n: string) => ({ path: `C:/shots/${n}.png`, caption: 'Хаб: как сейчас, вариант 1, вариант 2, оба на телефоне' })
  const one = phoneAsk(item({ ask: 'Какой вид хаба оставить?', actions: ['2, платформа', '1, карточки'], lines: { '2, платформа': 'Одна широкая, по нажатию список.', '1, карточки': 'Семь карточек.' }, pictures: [file('0-now'), file('1-cards'), file('2-pad'), file('3-phone')] }), at, 'ru')
  expect(one.options).toEqual(['1, карточки', '2, платформа'])
  expect(one.best).toBe(1)
  expect(must(one.pictures).map((p) => [p.path.slice(9), p.title])).toEqual([['0-now.png', 'Как сейчас'], ['1-cards.png', '1, карточки'], ['2-pad.png', '2, платформа'], ['3-phone.png', 'Ещё']])
  expect(one.html.startsWith('<tg-collage><img src="tg://photo?id=p0"><img src="tg://photo?id=p1"><img src="tg://photo?id=p2"><img src="tg://photo?id=p3"></tg-collage>\n<i>По порядку: как сейчас, 1, 2, ещё</i>\n<b>')).toBe(true)
  expect(one.html).toContain('<b>Какой вид хаба оставить?</b>\n\n<b>1, карточки</b>\nСемь карточек.\n\n<b>2, платформа</b>\nОдна широкая, по нажатию список.\n')
  expect(one.html.endsWith('</i>\n👇 Нажми вариант или ответь своими словами')).toBe(true)
  expect(phoneKeyboard(one.options, false, 'ru', { best: one.best }).inline_keyboard.flat().map((b) => b.text)).toEqual(['1, карточки', '⭐ 2, платформа'])
  const all = phoneAsk(item({ ask: 'Какой вид ставим?', actions: ['1', '2'], pictures: [{ path: 'C:/shots/looks.png', caption: '1 слева, 2 справа' }] }), at, 'ru')
  expect(all.html.startsWith('<img src="tg://photo?id=p0">\n<b>Какой вид ставим?</b>\n\n1 слева, 2 справа\n')).toBe(true)
  const order = (names: string[], actions: string[]) => phoneAsk(item({ ask: 'Какой вид ставим?', actions, pictures: names.map((n) => file(n)) }), at, 'ru').message.order
  expect(order(['grand-A-map', 'grand-A', 'grand-B-map', 'grand-B'], ['A, арена', 'B, станция'])).toBe('По порядку: A ×2, B ×2')
  expect(order(['fox', 'owl'], ['Fox', 'Owl'])).toBe('По порядку: Fox, Owl')
  expect(order(['lis', 'sova'], ['Лис', 'Сова'])).toBe(undefined) // nothing ties them: no line that says nothing
  const sent = tgText(one.html, false, ['attach://p0', 'attach://p1'])
  expect(sent).toMatchObject({ rich_message: { media: [{ id: 'p0', media: { type: 'photo', media: 'attach://p0' } }, { id: 'p1', media: { type: 'photo', media: 'attach://p1' } }] } })
  expect(JSON.stringify(tgText(one.html, true))).not.toContain('<img')
})

test('an ask: the words of each option stand in the message, "(Recommended)" is a star, only the question itself is bold', () => {
  const q = { question: 'Удалить черновики, около 100 ГБ?\nЭто пробные кадры. Вернуть нельзя.', options: [{ label: 'Удалить (Recommended)', description: 'Claude удалит всё, чего нет в исходниках.' }, { label: 'Оставить', description: 'Ничего не удаляется.' }] }
  const one = phoneAsk(item({ kind: 'ask', questions: [q] }), 1_000_000, 'ru')
  expect(one.html.startsWith('<b>Удалить черновики, около 100 ГБ?</b>\nЭто пробные кадры. Вернуть нельзя.\n\n<b>Удалить</b> ⭐\nClaude удалит всё, чего нет в исходниках.\n\n<b>Оставить</b>\nНичего не удаляется.\n')).toBe(true)
  expect(one.options).toEqual(['Удалить (Recommended)', 'Оставить']) // a tap still answers with the chat's own label
  expect(must(phoneKeyboard(one.options, true, 'ru', { best: one.best }).inline_keyboard[0]).map((b) => b.text)).toEqual(['⭐ Удалить', 'Оставить', '❔ Подробнее'])
  expect(collapsed(one.short, 'Удалить (Recommended)')).toBe('<i>Удалить черновики, около 100 ГБ? — Удалить</i>')
  expect(headline('Одна строка? И ещё слова.')).toEqual(['Одна строка?', 'И ещё слова.'])
  expect(headline('Без вопроса')).toEqual(['Без вопроса', ''])
})

test('the longest question, recap and options stay under the 4096 characters Telegram takes, with the explanation too', () => {
  const long = (n: number, w: string) => w.repeat(Math.ceil(n / w.length)).slice(0, n)
  const labels = ['1', '2', '3', '4'].map((n) => `${n}, ${long(150, 'вариант ')}`)
  const html = phoneAsk(item({ ask: `${long(899, 'слово ')}?`, actions: labels, lines: Object.fromEntries(labels.map((l) => [l, long(400, 'описание ')])), recap: long(3000, 'итог ') }), 1_000_000, 'ru', 'dev2').html
  const size = (h: string): number => h.replace(/<[^>]+>/gu, '').length
  expect(size(html)).toBeLessThan(4096)
  expect(size(explainHtml('ru', html, long(1500, 'пояснение ')))).toBeLessThan(4096)
})
