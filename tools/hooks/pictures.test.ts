import { expect, test } from 'claude-code/testing'
import { choosePictures, fileMarks, optionMark, type Asked } from '../skills/inbox/pictures.mts'
import { must } from './narrow.mts'

const shot = (caption: string, ...names: string[]) => names.map((n) => ({ path: `C:\\shots\\${n}`, caption }))
const q = (question: string, ...labels: string[]): Asked => ({ question, options: labels.map((label) => ({ label })) })
// What goes with the question: the file and the option it draws ("now", a bare mark, or nothing).
const go = (shown: ReturnType<typeof shot>, ...asked: Asked[]): string[][] => choosePictures(shown, asked).map((ps, i) => ps.map((p) => `${must(p.path.split('\\').pop())}:${p.now === true ? 'now' : p.option === undefined ? p.mark ?? '' : must(must(asked[i]).options[p.option]).label}`))

// Real questions of 2026-12-23..2027-01-01 [M151].
test('a question about something else takes no picture of the turn', () => {
  expect(go(shot('Было и стало: гостиная, кухня, спальня; река, коробка, море', 'ba1.jpg', 'ba2.jpg'), q('Удалить насовсем черновики живых обоев darkkitty, около 100 ГБ на диске C? Это пробные кадры.', 'Удалить черновики', 'Пока оставить'))).toEqual([[]])
  expect(go(shot('Снег: 1 как сейчас, 2 пышные шапки, 3 иней', 'choice-top.png', 'choice-login.png'), q('Выкатить `dev` на сервер сейчас (бот и музыка пропадут на время)?', 'Да', 'Нет'))).toEqual([[]])
  expect(go(shot('Окно настроек расширения', 'popup.png'), q('В каком браузере вы открываете чаты с ИИ, в Brave или в Firefox?', 'В Brave', 'В Firefox'))).toEqual([[]])
})

test('of several groups shown in one turn the one the question names goes, however long ago in the turn', () => {
  const shown = [...shot('Снег: 1 как сейчас, 2 пышные шапки, 3 иней', 'choice-top.png', 'choice-login.png'), ...shot('Картинки к апдейт-логу 2.6.0', '4-заявки.png', '5-тикеты.png', '6-внизу.png', '7-игры.png')]
  expect(go(shown, q('Какой снег ставим: 1, 2, 3 или 4?', '1', '2', '3', '4'))).toEqual([['choice-top.png:', 'choice-login.png:']])
})

test('each picture is tied to its option by number, letter or the file the option names; today first', () => {
  expect(go(shot('Хаб TETHYS: как сейчас, вариант 1, вариант 2, оба на телефоне', '0-now.png', '1-cards.png', '2-pad.png', '3-phone.png'), q('Какой вид серверов в хабе TETHYS оставить?', '1, карточки', '2, одна платформа')))
    .toEqual([['0-now.png:now', '3-phone.png:', '1-cards.png:1, карточки', '2-pad.png:2, одна платформа']])
  expect(go(shot('Новый хаб', 'grand-A-map.png', 'grand-A.png', 'grand-B-map.png', 'grand-B.png'), q('Какой хаб строить?', 'A, арена', 'B, станция'))[0]).toEqual(['grand-A-map.png:A, арена', 'grand-A.png:A, арена', 'grand-B-map.png:B, станция', 'grand-B.png:B, станция'])
  const named: Asked = { question: 'Как показывать показания?', options: [{ label: 'Цветные метки', description: 'Файл B.png.' }, { label: 'Список', description: 'Файл A.png.' }] }
  expect(go(shot('Какие показания: А и Б', 'A.png', 'B.png'), named)).toEqual([['B.png:Цветные метки', 'A.png:Список']])
  expect(go(shot('Верх README: 1, 2', 'look1.png', 'look2.png'), q('Какой верх берём, и разрешаете запушить?'))).toEqual([['look1.png:1', 'look2.png:2']])
  // A second try of one picture with every option in it is no "option 2".
  expect(go(shot('Спящий кот: 1 свернулся, 2 вытянул лапы', 'poses-2.png'), q('Какая поза кота?', '1: свернулся', '2: лапы вперёд'))).toEqual([['poses-2.png:']])
})

test('a dialog of several questions: each picture once, to the question that names it', () => {
  expect(go(shot('Картинка 1: вызов игрока в матче. Картинка 2: матчи в Discord', 'call.png', 'discord.png'), q('Показывать матчи в Discord, и в каком виде?', '1. Всё', '2. Итог'), q('Что делать, когда игрок в матче? Варианты на картинке «Дуель».', '1. Как сейчас', '2. Видно'))).toEqual([['discord.png:'], ['call.png:']])
})

test('the same picture twice goes once; marks are read only where they are marks', () => {
  expect(go(shot('Готовый хаб TETHYS', 'show-hub.jpg', 'show-hub.png'), q('Ставить хаб TETHYS на серверы?', 'Да', 'Нет'))).toEqual([['show-hub.png:']])
  expect([optionMark('Вариант 2 (Recommended)'), optionMark('3: лапки'), optionMark('A, арена'), optionMark('В Brave'), optionMark('100 ГБ'), optionMark('Да')]).toEqual(['2', '3', 'A', undefined, undefined, undefined])
  expect(['hub-v1.png', 'final-1440.png', 'grand-B.png', 'looks.png', 'hub-v2-1.png'].map(fileMarks)).toEqual([['1'], [], ['B'], [], ['2', '1']])
  expect(choosePictures([], [q('Q?')])).toEqual([[]])
})

// Found by the review of 2027-01-01, none of them seen in the real questions yet.
test('looks without a caption, in two calls, with a version in the name, in two alphabets, named by a word', () => {
  const bare = ['1.png', '2.png', '3.png'].map((n) => ({ path: `C:\\shots\\${n}`, caption: '' }))
  expect(go(bare, q('Какой вариант берём?', '1', '2', '3'))).toEqual([['1.png:1', '2.png:2', '3.png:3']])
  expect(go([...shot('Карточки', '1-cards.png'), ...shot('Платформа', '2-pad.png')], q('Какой берём?', '1', '2'))).toEqual([['1-cards.png:1', '2-pad.png:2']])
  expect(go(shot('Вид хаба', 'now.png', 'hub-v2-1.png', 'hub-v2-2.png'), q('Какой вид хаба оставить?', '1, карточки', '2, платформа'))).toEqual([['now.png:now', 'hub-v2-1.png:1, карточки', 'hub-v2-2.png:2, платформа']])
  expect(go(shot('Новый хаб', 'grand-A.png', 'grand-B.png', 'grand-C.png'), q('Какой хаб строить?', 'А, арена', 'Б, станция', 'В, остров'))).toEqual([['grand-A.png:А, арена', 'grand-B.png:Б, станция', 'grand-C.png:В, остров']])
  expect(go(shot('Two candidates', 'fox.png', 'owl.png'), q('Which icon do we ship?', 'Fox', 'Owl'))).toEqual([['fox.png:Fox', 'owl.png:Owl']])
  expect(go(shot('Ось обидва', 'lys.png', 'sova.png'), q('Яку іконку ставимо?', 'Лис', 'Сова'))).toEqual([['lys.png:', 'sova.png:']])
})
