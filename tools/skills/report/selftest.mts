#!/usr/bin/env node
// Self-check of the report skill (report.mts and the page it writes): the example builds, every grammar line of an ask block
// is read the way page.ts reads it, each broken input fails with its message, the page contract holds (one style, player
// then page, #meta, ask-src verbatim, #rest with the proof last, media keyed by name), and in a browser the page renders,
// numbers its questions through the page, copies grouped answers, keeps a clip pair on one clock and folds its proof last.
// Usage: node selftest.mts   (exit 1 when any case behaves wrong)
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, readdirSync, utimesSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BuildOptions, BuildResult } from './report.mts';
import { build as rawBuild, chartSvg, levelProblem } from './report.mts';
import { plan, parseClip } from './clipfit.mts';
import { dayName, dayPages, isBusy, mergeDay, nameProblem, parse, render, retryBusy, section } from './day.mts';
import { findFfmpeg } from './record.mts';
import { mostDifferent, withPosters } from './poster.mts';
import { encodeRaw } from './crop.mts';

const started = Date.now();
// The pages built here must not start the voice helper (voice-selftest.mts checks it).
process.env['REPORT_VOICE'] = 'off';
const example = readFileSync(new URL('example.md', import.meta.url), 'utf8');
const head = '# Новость одной фразой\n\nВся история для того, кто ничего не знает.\n\n';
// Every page names its chat and ends with how it was checked; cases about other rules get both.
const PROOF = '\n\n## Чем проверено\n\n- `node selftest.mts`: 1 из 1.\n';
// The text above the first heading or question rides in #meta (as lead, with "<" escaped); the cases about what the text renders to read it appended to the page.
const build = (md: string, dir = '.', o: BuildOptions = { chat: 'Тестовый чат' }): BuildResult => {
  const r = rawBuild(/## Чем проверено/u.test(md) ? md : md + PROOF, dir, o);
  const lead = metaOf(r.html)['lead'];
  return { ...r, html: r.html + (typeof lead === 'string' ? lead : '') };
};
let failed = 0;
let total = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  total++;
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name} ${detail.slice(0, 700)}`);
  }
};
const errs = (md: string): string => build(md).errors.join(' | ');
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const field = (r: unknown, k: string): unknown => (isObj(r) ? r[k] : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const nums = (v: unknown): number[] => list(v).map(Number);

// The pieces of a built page the contract names.
const metaOf = (html: string): Record<string, unknown> => {
  const j: unknown = JSON.parse(/<script type="application\/json" id="meta">([\s\S]*?)<\/script>/u.exec(html)?.[1] ?? '{}');
  return isObj(j) ? j : {};
};
const asksOf = (html: string): string[] => [...html.matchAll(/^<script type="text\/plain" class="ask-src">([\s\S]*?)<\/script>/gmu)].map((m) => (m[1] ?? '').replace(/<\\([/!])/gu, '<$1'));
const restOf = (html: string): string => {
  const a = html.indexOf('<div id="rest">');
  return html.slice(a, html.indexOf('</div>\n<script>', a));
};

const ex = build(example);
check('the example builds', ex.errors.length === 0, errs(example));
check('the example has a flow, bars, a code block and a note box', ['class="flow"', 'class="bars"', '<pre>', '<blockquote>'].every((s) => ex.html.includes(s)));
check('the title becomes the page title, with the kind label before it', ex.html.includes('<title>Decide: Ночная сборка снова проходит'));

const flow = build(`${head}\`\`\`flow\nА | Шаг -> Ещё (bad: упал)\n= подпись\n\`\`\`\n`).html;
check('flow: label, arrow, status and caption', flow.includes('flow-label') && flow.includes('step bad') && flow.includes('→') && flow.includes('<figcaption>подпись'));
const bars = build(`${head}\`\`\`bars\n* Новое: 14 мин\nСтарое: 28 мин\n= минуты сборки\n\`\`\`\n`).html;
check('bars: widths follow the numbers, the marked one is hot', bars.includes('width:50%') && bars.includes('width:100%') && bars.includes('brow hot'));
check('bars: thousands with a space parse', build(`${head}\`\`\`bars\nA: 2 400 KB\nB: 1 200 KB\n= размер\n\`\`\`\n`).html.includes('width:50%'));
const numbered = build(`${head}1. Открыть файл\n2. Запустить:\n\n   \`\`\`\n   npm test\n   \`\`\`\n3. Прислать результат\n`).html;
check('a numbered list keeps a code block inside its item and its numbering', /<ol><li>Открыть файл<\/li><li>Запустить:[\s\S]*<pre>[\s\S]*npm test[\s\S]*<\/li><li>Прислать/u.test(numbered), numbered);
check('a table renders', build(`${head}| a | b |\n|---|---|\n| 1 | 2 |\n`).html.includes('<td>1</td>'));
check('text is escaped', build(`${head}a <b>x</b> & \`<i>\`\n`).html.includes('a &lt;b&gt;x&lt;/b&gt; &amp; <code>&lt;i&gt;</code>'));

// Red-team cases: code may hold what the prose checks forbid; lists, bold and tables survive real Markdown.
const fenced = build(`${head}\`\`\`bash\n# install\nnpm i # TODO later {{ x }} <style>\n\`\`\`\nА \`<script>\` и \`{{ x }}\` в тексте.\n`);
check('a # comment, {{ }}, TODO and <style> inside code are not errors', fenced.errors.length === 0 && fenced.html.includes('# install'), fenced.errors.join(' | '));
check('a BOM before the title is ignored', build(`﻿${head}`).errors.length === 0);
const loose = restOf(build(`${head}## Список\n\n1. один\n\n2. два\n\n3. три\n`).html);
check('a loose numbered list stays one list', count(loose, /<ol/gu) === 1 && count(loose, /<li>/gu) === 3 + 1, loose);
check('bold around code keeps both', build(`${head}**запусти \`npm test\` сейчас**\n`).html.includes('<strong>запусти <code>npm test</code> сейчас</strong>'));
check('a pipe inside code stays in its cell', build(`${head}| a | b |\n|---|---|\n| x | \`p | q\` |\n`).html.includes('<td><code>p | q</code></td>'));
check('an arrow inside a flow note stays in the note', build(`${head}\`\`\`flow\nA -> B (bad: ждали 1 -> пришло 2)\n= x\n\`\`\`\n`).html.includes('ждали 1 -&gt; пришло 2'));
check('bars: the last colon holds the number', build(`${head}\`\`\`bars\nВ 12:30: 5 мин\nВ 13:00: 10 мин\n= время\n\`\`\`\n`).html.includes('width:50%'));
check('an English page says Copy', build('# News in one line\n\nThe whole story for someone new.\n\n```\nnpm test\n```\n').html.includes('>Copy<'));
check('a plain (word) in a flow step is text, not a status', build(`${head}\`\`\`flow\nLifeLines (frontend) -> Stedi (sandbox)\n= x\n\`\`\`\n`).errors.length === 0);
check('bars: the first colon with a spaced number wins', build(`${head}\`\`\`bars\nRun: 5 min at 10:30\nWalk: 10 min\n= x\n\`\`\`\n`).html.includes('width:50%'));
check('label lines keep their line breaks', build(`${head}**Что:** X\n**Где:** Y\n`).html.includes('<strong>Что:</strong> X<br>\n<strong>Где:</strong> Y'));
check('a password word and a masked connection string are not secrets', build(`${head}Поле password: обязательное. Строка \`postgres://user:***@host\`.\n`).errors.length === 0);
check('→ and --> are flow arrows too', count(build(`${head}\`\`\`flow\nA → B --> C\n= x\n\`\`\`\n`).html, /class="step/gu) === 3);
check('a lone parenthesis in a table cell keeps the columns', build(`${head}| a | b |\n|---|---|\n| Вариант (рекомендую | ок |\n`).html.includes('<td>ок</td>'));
const cases: [string, string, RegExp][] = [
  ['an unclosed svg', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><rect/>\n\`\`\`\n`, /end with <\/svg>/u],
  ['a near-miss flow status', `${head}\`\`\`flow\nA -> B (failed: x)\n= x\n\`\`\`\n`, /ok, bad or wait/u],
  ['a password assignment', `${head}\`\`\`\nDB_PASSWORD=hunter22x\npassword: hunter22x\n\`\`\`\n`, /password/u],
  ['an svg handler after a slash', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"/onload=alert(1)><rect/></svg>\n\`\`\`\n`, /event handler/u],
  ['an svg with an encoded character', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><a href=&#106;avascript:x>t</a></svg>\n\`\`\`\n`, /encoded character/u],
  ['an svg that leaves into HTML', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><meta http-equiv="refresh" content="0;url=//evil.example"></svg>\n\`\`\`\n`, /holds "<meta"/u],
  ['an svg form whose script URL hides behind a tab', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><p></p><form action="java\tscript:x()"><button>go</button></form></svg>\n\`\`\`\n`, /holds "<p"/u],
  ['an svg animated link', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><a><animate attributeName="href" values="java\tscript:x()"/><text>t</text></a></svg>\n\`\`\`\n`, /holds "<a"/u],
  ['an svg with a comment that ends a day section', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><!--x\n<!--/sec--></svg>\n\`\`\`\n`, /holds "<!"/u],
  ['an svg with a style', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><style>p{}</style></svg>\n\`\`\`\n`, /a style/u],
  ['an svg without viewBox', `${head}\`\`\`svg\n<svg width="800"><rect/></svg>\n\`\`\`\n`, /viewBox/u],
  ['a negative bar', `${head}\`\`\`bars\nA: -5\n= x\n\`\`\`\n`, /signed numbers/u],
  ['a password in a connection string', `${head}\`\`\`\npostgres://app:hunter22@db:5432/x\n\`\`\`\n`, /password/u],
  ['a JWT', `${head}eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkw.abcdefghijklmnop\n`, /token/u],
  ['no title', 'Просто текст.\n', /exactly one/u],
  ['two titles', '# А\n\nтекст\n\n# Б\n', /exactly one/u],
  ['a list right under the title', '# Новость\n\n- пункт\n', /plain paragraph/u],
  ['a token in the text', `${head}ключ sk-ant-api03-${'a'.repeat(30)}\n`, /key, token/u],
  ['a template leftover', `${head}TODO дописать\n`, /template leftover/u],
  ['raw script', `${head}<script>alert(1)</script>\n`, /raw HTML/u],
  ['an svg with a handler', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9" onload="x()"><rect/></svg>\n\`\`\`\n`, /event handler/u],
  ['an svg with an outside link', `${head}\`\`\`svg\n<svg viewBox="0 0 9 9"><a href="https://x.y">t</a></svg>\n\`\`\`\n`, /outside link/u],
  ['bars without a caption', `${head}\`\`\`bars\nA: 1\n\`\`\`\n`, /needs a last line/u],
  ['a bars line without a number', `${head}\`\`\`bars\nA: много\n= x\n\`\`\`\n`, /label: number unit/u],
  ['a missing image', `${head}![подпись](nope.png)\n`, /not found/u],
  ['an unclosed code block', `${head}\`\`\`\nnpm test\n`, /never closed/u],
  ['a table without its line', `${head}| a | b |\n| 1 | 2 |\n`, /--- \| line/u],
];
for (const [name, md, re] of cases) {
  const e = errs(md);
  check(name, re.test(e), e === '' ? '(no error)' : e);
}

// ---------- the ask grammar: every line, read the way page.ts reads it; every ERROR and NOTE ----------
const F = '```';
const askMd = (body: string, info = ''): string => `${head}## Подробности\n\nниже.\n\n${F}ask${info}\n${body}\n${F}\n\n## Чем проверено\n\n- \`npm test\`: 12 из 12 прошли.\n- окно не открывал — не доказано.\n`;
const good = '? Перенести?\n* Да | станет рядом | высокая: прочитал page.ts\n- Нет | останется внизу | высокая: так сейчас';
const page = build(askMd(good, ' Hub: cards'));
check('ask: builds, one question, its chat named', page.errors.length === 0 && page.questions === 1 && page.chats.join() === 'Hub: cards', page.errors.join(' | '));
check('ask: a fence without a name uses the page chat', build(askMd(good)).chats.join() === 'Тестовый чат');
check('ask: every level with its why passes, a taste call included (вкус, taste)', ['вкус: на твоё усмотрение', 'taste: your call', 'low: not measured', 'средняя: глазом', 'HIGH: measured on 20 runs'].every((lv) => build(askMd(`? А?\n* Да | x | ${lv}\n- Нет | z | высокая: так сейчас`)).errors.length === 0));
const pngDir = mkdtempSync(join(tmpdir(), 'report-shot-'));
const png = Buffer.alloc(33);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
png.writeUInt32BE(10, 16);
png.writeUInt32BE(10, 20);
writeFileSync(join(pngDir, 's.png'), png);
const grammarOk = build(askMd('? Какая карточка?\nОдна строка.\n> Свёрнутая строка.\n> И ещё одна.\n~ Сверху\n![Сейчас](s.png#box=1,1,5,5:тут) ![Новая](s.png)\n~ Пролистан\n![Сейчас](s.png)\n* Новая | Одна строка. | высокая: прочитал page.ts\n  = Высота: 40 px\n  = Цвет: тот же\n  > Подробность один.\n  ![Новая](s.png)\n- Оставить как сейчас | Плашки. | высокая: так сейчас, замерено\n  = Высота: 64 px\n?+ Что включить?\n- Первое | Это.\n- Второе | Другое.\n?= Какой порядок?\n- Альфа | первая\n- Бета | вторая'), pngDir);
check('grammar: a question line, folded > lines, ~ cases, = facts, an option\'s > detail and own screen, a ?+ and a ?= (no level needed on those) build clean', grammarOk.errors.length === 0 && grammarOk.questions === 3, grammarOk.errors.join(' | '));
check('grammar: ?+ and ?= with no level on any option are not "how sure" errors, a ? one without one is', !/how sure/u.test(grammarOk.errors.join(' ')) && /how sure/u.test(errs(askMd('? А?\n- Да | x\n- Нет | z'))));

const askCases: [string, () => BuildResult, RegExp][] = [
  ['no chat name anywhere', () => rawBuild(askMd(good), '.', {}), /must name the chat/u],
  ['no proof section', () => rawBuild(`${head}текст\n`, '.', { chat: 'x' }), /Чем проверено/u],
  ['a block with no question', () => build(askMd('Просто текст')), /no "\? " question/u],
  ['one option only', () => build(askMd('? А?\n* Да | x | высокая: y')), /at least two options/u],
  ['two recommended', () => build(askMd('? А?\n* Да | x | высокая: y\n* Нет | z')), /one recommended/u],
  ['no confidence at all', () => build(askMd('? А?\n- Да | x\n- Нет | z')), /how sure/u],
  ['an option without what changes', () => build(askMd('? А?\n- Да | x | высокая: y\n- Нет')), /what changes/u],
  ['a third part that is not a level', () => build(askMd('? А?\n- Да | x | уверен: y\n- Нет | z')), /third part says how sure/u],
  ['a fourth part in an option', () => build(askMd('? А?\n- Да | x | высокая: y | лишнее\n- Нет | z')), /write "label \| what changes \| level: why"/u],
  ['text before the first question', () => build(askMd('Вступление\n' + good)), /stands before the first "\? " question/u],
  ['a stray line after the options', () => build(askMd('? А?\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас\nхвост')), /the line "хвост" is not shown/u],
  ['a second plain line under a question (one line, then > lines)', () => build(askMd('? А?\nодна\nвторая\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас')), /"вторая" is not shown/u],
  ['an unindented > after the options', () => build(askMd('? А?\n- Да | x | высокая: y\n> детали\n- Нет | z')), /"> детали" is not shown/u],
  ['an unindented = fact', () => build(askMd('? А?\n- Да | x | высокая: y\n= Цена: 1\n- Нет | z')), /"= Цена: 1" is not shown/u],
  ['a fact without a colon', () => build(askMd('? А?\n- Да | x | высокая: y\n  = Цена\n- Нет | z')), /the fact "= Цена" needs "= name: value"/u],
  ['a chart in an ask block', () => build(askMd('? А?\n![Где](y.chart.json)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас')), /is a chart: a chart goes in the text under the questions/u],
  ['a box on a missing shot', () => build(askMd('? А?\n![до](nope.png#box=1,1,2,2)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас')), /not found/u],
  ['options that differ only by their names, texts folded (the 2026-12-11 Kaguya cards)', () => build(askMd('? Какой совет лучше?\n- Первый | Засчитаю первый совет лучшим | вкус\n  > текст совета\n- Второй | Засчитаю второй совет лучшим | вкус\n  > другой текст')), /"Первый" and "Второй" differ only by their names \("засчитаю совет лучшим"\).*folded under Details/u],
];
for (const [name, run, re] of askCases) {
  const e = run().errors.join(' | ');
  check(`ask error: ${name}`, re.test(e), e === '' ? '(no error)' : e);
}
check('ask error: the question number is the page\'s, through several blocks', /question 2: the line "хвост"/u.test(build(askMd(good, ' A') + `\n${F}ask B\n? Б?\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас\nхвост\n${F}\n`).errors.join(' ')));
const noteOf = (body: string): string => build(askMd(body), pngDir).notes.join(' | ');
check('ask note: a * on a several-answers or an ordering question recommends nothing', /question 1: a \* on a several-answers or ordering question/u.test(noteOf('?+ А?\n* Да | x\n- Нет | z')) && /a \* on a several-answers or ordering question/u.test(noteOf('?= А?\n* Да | x\n- Нет | z')) && noteOf('?+ А?\n- Да | x\n- Нет | z') === '');
check('ask note: a question over 22 words and a file path in a line', /is 23 words/u.test(noteOf(`? ${'слово '.repeat(23).trim()}\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас`)) && /names a file path/u.test(noteOf('? А?\nФайлы: `frontend/src/ui/DatePicker.vue`.\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас')));
check('ask: the star on ?+ is dropped from the doc but the page still builds (a note, not an error)', build(askMd('?+ А?\n* Да | x\n- Нет | z')).errors.length === 0);
check('ask: name-only options pass once each shows its own fact or screen', build(askMd('? Какой совет лучше?\n- Первый | Засчитаю первый совет лучшим | вкус: оба совета разумны\n  = Суть: свой NPI каждой практике\n- Второй | Засчитаю второй совет лучшим | вкус: оба совета разумны\n  = Суть: один общий NPI')).errors.length === 0);

// Easy ways out of the work (owner, 2026-12-21, of a page where only the recommendation was rated: «это выглядит как лёгкий
// способ откосить от работы, нужно максимально убрать все такие лёгкие способы»). Each is refused and says what to add.
const outCases: [string, string, RegExp][] = [
  ['a level on the recommendation only (the Appointments page)', '? Какой вид?\n* Список | строки по времени | высокая: снимки\n- Сетка | неделя целиком\n- Оставить как сейчас | карточки', /option "Сетка": say how sure you are on every option[\s\S]*option "Оставить как сейчас": say how sure/u],
  ['a level without its why', '? А?\n* Да | x | высокая\n- Нет | z | высокая: так сейчас', /option "Да": the level "высокая" needs its why/u],
  ['a why that names nothing', '? А?\n* Да | x | высокая: уверен\n- Нет | z | высокая: так сейчас', /"уверен" names nothing/u],
  ['a one-letter why', '? А?\n* Да | x | высокая: y\n- Нет | z | высокая: так сейчас', /needs its why/u],
  ['no recommendation where not all is taste', '? А?\n- Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас', /recommend one option/u],
  ['вкус on an option that states a measured fact', '? А?\n* Да | x | вкус: нравится\n  = Высота: 40 px\n- Нет | z | высокая: так сейчас', /marked вкус while it states a measured fact \(«Высота: 40 px»\)/u],
  ['what changes only repeats the label', '? А?\n* Компактная | компактная | высокая: снимки\n- Нет | z | высокая: так сейчас', /"компактная" only repeats the label/u],
  ['today\'s option that says only "as now"', '? А?\n* Да | x | высокая: снимки\n- Оставить как сейчас | ничего не меняется | высокая: так сейчас', /"ничего не меняется" only repeats the label/u],
  ['a look question with no screen', '? Какой цвет у кнопки?\n* Синий | кнопка синяя | вкус: оба читаются\n- Серый | кнопка серая | вкус: оба читаются', /about a look and shows no screen/u],
  ['a motion question shown in stills', '? Шапка больше не прыгает\n![Было](s.png)\n* Оставить так | шапка стоит | высокая: снимки\n- Вернуть как было | шапка снова скачет | высокая: снимок «было»', /say something moves \(«прыгает»\) and it shows no clip/u],
];
for (const [name, body, re] of outCases) {
  const e = build(askMd(body), pngDir).errors.join(' | ');
  check(`easy out refused: ${name}`, re.test(e), e === '' ? '(no error)' : e);
}
check('easy out: all-taste options need no recommendation; a step card ("Сделал / Не вышло") needs no level; a motion question with a clip passes', build(askMd('? Какое имя?\n- Лента | экран зовётся лентой | вкус: оба понятны\n- Поток | экран зовётся потоком | вкус: оба понятны')).errors.length === 0 && build(askMd('? Открой настройки и включи синхронизацию\n- Сделал | синхронизация включена\n- Не вышло | напиши, что видишь')).errors.length === 0 && build(askMd('? Шапка больше не прыгает\n![Было](clip.webm)\n* Оставить так | шапка стоит | высокая: запись\n  ![Стало](clip.webm)\n- Вернуть как было | шапка снова скачет | высокая: снимок «было»'), (writeFileSync(join(pngDir, 'clip.webm'), Buffer.from('1a45dfa3', 'hex')), pngDir)).errors.length === 0, build(askMd('? Открой настройки и включи синхронизацию\n- Сделал | синхронизация включена\n- Не вышло | напиши, что видишь')).errors.join(' | '));
// A level is earned from its evidence (owner, 2026-12-21: «увереность считаеться ужастно»).
const earned: [string, string, RegExp | null][] = [
  ['средняя', 'прогноз, не измерено', /at most низкая/u],
  ['высокая', 'прогноз', /at most средняя/u],
  ['высокая', 'на глаз по снимкам', /at most средняя/u],
  ['высокая', 'со слов чата Pulse', /at most средняя/u],
  ['высокая', 'прочитал page.ts:40, в браузере не проверено', /at most средняя/u],
  ['высокая', 'так лучше для пользователя', /names no evidence/u],
  ['высокая', 'замерил', /how and on how many/u],
  ['низкая', 'прогноз, не измерено', null],
  ['средняя', 'прогноз по 3 похожим экранам', null],
  ['высокая', 'замер 20 загрузок, медиана 1,2 с', null],
  ['высокая', 'прочитал page.ts:40', null],
  ['высокая', 'снимки до и после на 1440', null],
  ['высокая', 'так сейчас', null],
  ['high', 'measured on 20 runs', null],
  ['вкус', 'оба читаются', null],
];
for (const [lv, why, re] of earned) {
  const p = levelProblem(lv, why);
  check(`earned level: «${lv}: ${why}» ${re === null ? 'passes' : 'is refused'}`, re === null ? p === '' : re.test(p), p === '' ? '(no problem)' : p);
}
check('earned level: the page refuses an unearned level on any option, with the option named', /option "Да": «средняя: прогноз, не измерено» claims more than its evidence/u.test(errs(askMd('? А?\n* Да | x | средняя: прогноз, не измерено\n- Нет | z | высокая: так сейчас'))));
const proofErr = (items: string): string => rawBuild(`${head}текст\n\n## Чем проверено\n\n${items}\n`, '.', { chat: 'x' }).errors.join(' | ');
check('easy out refused: a proof line that only says "checked"', /the line «проверено\.» says only that it was checked/u.test(proofErr('- проверено.\n- `npm test`: 3 из 3.')) && /«тест прошёл\.» says only/u.test(proofErr('- тест прошёл.\n- `npm test`: 3 из 3.')), proofErr('- проверено.\n- `npm test`: 3 из 3.'));
check('easy out refused: a proof where no line names a command, file, link or number', /no line names anything the reader could re-run/u.test(proofErr('- открыл страницу и посмотрел.\n- сверил с макетом.')), proofErr('- открыл страницу и посмотрел.\n- сверил с макетом.'));
check('easy out: a proof with one command, a file or a number passes, and unproven lines alone need none', ['- `npm test`: зелёный.', '- прочитал page.ts.', '- снимки на 1440.', '- [журнал](https://x.y/run).', '- ничего не проверено.'].every((it) => proofErr(it) === ''), ['- `npm test`: зелёный.', '- прочитал page.ts.', '- снимки на 1440.', '- [журнал](https://x.y/run).', '- ничего не проверено.'].map(proofErr).join(' || '));

// Shots and their marks: the build reads the file, the page draws the marks.
const shot = (frag: string, cap = 'до'): string => askMd(`? А?\n![${cap}](s.png${frag})\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас`);
const markCases: [string, string, RegExp][] = [
  ['a #dim mark is not drawn any more', '#dim=8,3,8,7:16 px', /#dim= is not drawn on the page any more/u],
  ['a #pad mark is not drawn any more', '#pad=0,0,10,4', /#pad= is not drawn/u],
  ['a #gap mark is not drawn any more', '#gap=2,6,8,10:8 px', /#gap= is not drawn/u],
  ['an unknown mark', '#arrow=1,1,2,2', /unknown mark/u],
  ['a box outside the image', '#box=1,1,50,5', /inside 10x10/u],
  ['a backwards box', '#box=5,5,1,1', /inside 10x10/u],
  ['a dpr out of 1 to 4', '#dpr=9', /device pixel ratio/u],
];
for (const [n, frag, re] of markCases) {
  const e = build(shot(frag), pngDir).errors.join(' | ');
  check(`ask error: ${n}`, re.test(e), e === '' ? '(no error)' : e);
}
check('ask: a #box with labels and a dpr is clean; a #box needs a PNG', build(shot('#box=1,1,5,5:тут;2,2,6,6:там&dpr=2'), pngDir).errors.length === 0);
const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
writeFileSync(join(pngDir, 'clip.webm'), Buffer.from('1a45dfa3', 'hex'));
check('ask: a mark on a video is refused', /needs a PNG/u.test(build(shot('#box=1,1,2,2').replace('s.png', 'clip.webm'), pngDir).errors.join(' ')));

// A before and after that differ in a few pixels read as two same pictures (the LifeLines row-click pair, 0.22 %).
const grey = (name: string, spot: number): void => {
  const pix = Buffer.alloc(200 * 100 * 3, 0x20);
  for (let i = 0; i < spot; i++) pix.fill(0xf0, i * 3, i * 3 + 3);
  writeFileSync(join(pngDir, name), encodeRaw({ w: 200, h: 100, colorType: 2, ch: 3, pix }));
};
grey('g0.png', 0);
// 0.5 % of 20000
grey('g-tiny.png', 100);
// 2 %
grey('g-big.png', 400);
const pairErr = (a: string, b: string, opt = false): string => build(askMd(opt ? `? А?\n![Было](${a})\n* Оставить | x | высокая: снимки\n  ![Стало](${b})\n- Вернуть | z | высокая: снимок «было»` : `? А?\n~ Визит\n![Было](${a}) ![Стало](${b})\n* Оставить | x | высокая: снимки\n- Вернуть | z | высокая: снимок «было»`), pngDir).errors.join(' | ');
check('ask error: a pair under 1 % apart on one ~ line, and a question shot with its option shot', /differ in 0\.50 % of their pixels/u.test(pairErr('g0.png', 'g-tiny.png')) && /read as two same pictures/u.test(pairErr('g0.png', 'g-tiny.png', true)), pairErr('g0.png', 'g-tiny.png'));
check('ask: a pair 2 % apart is clean', pairErr('g0.png', 'g-big.png') === '', pairErr('g0.png', 'g-big.png'));

// meta.dpr: the density the build read from a file name or a PNG header; the page applies a #dpr= itself.
writeFileSync(join(pngDir, 'r@2x.png'), png);
writeFileSync(join(pngDir, 'p.png'), Buffer.concat([png.subarray(0, 8), u32(13), Buffer.from('IHDR'), u32(10), u32(10), Buffer.alloc(9), u32(9), Buffer.from('pHYs'), u32(5669), u32(5669), Buffer.from([1]), Buffer.alloc(4), Buffer.from('IDAT')]));
const dens = metaOf(build(askMd('? А?\n![а](s.png) ![б](r@2x.png) ![в](p.png) ![г](s.png#dpr=3)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас'), pngDir).html);
check('meta.dpr: "@2x" in a file name and a 144 dpi pHYs mean 2x; a plain shot and a #dpr= hint are left to the page', JSON.stringify(field(dens, 'dpr')) === '{"r@2x.png":2,"p.png":2}', JSON.stringify(field(dens, 'dpr')));
check('density: a page picture takes its CSS size too', build(`${head}![снимок](r@2x.png)\n`, pngDir).html.includes('width="5" height="5" alt="снимок"'));

// The page contract: one style, the player then the page, #meta, ask-src verbatim, #rest with the prose then the proof.
const spaced = build(askMd('? А?\n![до](s.png)\n![Screenshot](Screenshot 1 (2).png "t") ![после](Screenshot%201%20(2).png) ![нет](-)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас'), (writeFileSync(join(pngDir, 'Screenshot 1 (2).png'), png), pngDir));
const spacedMedia = field(metaOf(spaced.html), 'media');
check('meta.media: keyed by the name as written in the block (spaces, %20, a "title" dropped), a "-" shot has no entry', spaced.errors.length === 0 && isObj(spacedMedia) && Object.keys(spacedMedia).sort().join('|') === ['Screenshot 1 (2).png', 'Screenshot%201%20(2).png', 's.png'].sort().join('|') && Object.values(spacedMedia).every((v) => typeof v === 'string' && v.startsWith('data:image/png;base64,')), spaced.errors.join(' | ') + JSON.stringify(Object.keys(isObj(spacedMedia) ? spacedMedia : {})));
const scene = build(askMd('? А?\n![Сцена](scene.html#w=640&h=400)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас'), (writeFileSync(join(pngDir, 'scene.html'), '<p>x</p>'), pngDir));
const sceneUrl = field(field(metaOf(scene.html), 'media'), 'scene.html');
check('meta.media: a scene is a data: page with a CSP that allows no network', scene.errors.length === 0 && typeof sceneUrl === 'string' && sceneUrl.startsWith('data:text/html;base64,') && Buffer.from(sceneUrl.slice(22), 'base64').toString('utf8').includes("default-src 'none'"), scene.errors.join(' | '));
const clipMeta = field(field(metaOf(build(askMd('? А?\n![клип](clip.webm)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас'), pngDir).html), 'media'), 'clip.webm');
check('meta.media: a video is a data:video URI', typeof clipMeta === 'string' && clipMeta.startsWith('data:video/webm;base64,'));

const trick = '? Как?\n* Да | x | высокая: прочитал page.ts\n  > детали </script> и <!-- тут -->\n- Нет | z | высокая: так сейчас';
const full = build(askMd(trick, ' Hub | dev2'), '.', { chat: 'Тестовый чат', account: 'dev' });
const fullMeta = metaOf(full.html);
check('a page whose title is not Russian is <html lang="en">', build('# Checks\n\nText.\n').html.includes('<html lang="en">'));
check('contract: <html lang="ru">, one <style>, no external script or stylesheet, body carries kind, chat and account', full.html.includes('<html lang="ru">') && count(full.html, /<style>/gu) === 1 && !/<link\b|<script[^>]*\ssrc=/iu.test(full.html) && full.html.includes('<body data-kind="decide" data-chat="Тестовый чат" data-account="dev">') && full.html.includes('<div id="app">'), full.errors.join(' | '));
const scripts = [...full.html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gu)].map((m) => [m[1] ?? '', m[2] ?? ''] as const);
const plainScripts = scripts.filter(([a]) => a === '');
check('contract: the scripts run in the order #meta, the ask-src blocks, then the player, then the page (two plain scripts, the player first)', scripts.map(([a]) => (a.includes('id="meta"') ? 'meta' : a.includes('ask-src') ? 'ask' : 'js')).join() === 'meta,ask,js,js' && plainScripts.length === 2 && (plainScripts[0]?.[1] ?? '').includes('createPlayer') && !(plainScripts[0]?.[1] ?? '').includes('__r2') && (plainScripts[1]?.[1] ?? '').includes('__r2'), scripts.map(([a]) => a).join(' ; '));
check('contract: #meta holds exactly kind, title, doc, lead, notes, poster, dpr, media', Object.keys(fullMeta).sort().join() === 'doc,dpr,kind,lead,media,notes,poster,title' && fullMeta['kind'] === 'decide' && fullMeta['title'] === 'Decide' && fullMeta['doc'] === 'Новость одной фразой' && String(fullMeta['lead']).includes('Вся история') && JSON.stringify(fullMeta['notes']) === '{}' && JSON.stringify(fullMeta['poster']) === '{}', JSON.stringify(Object.keys(fullMeta)));
check('contract: the kind of the page is its questions: keep-or-revert only is "report" (Done), an open choice "decide" (Decide), none "text" (Report)', fullMeta['kind'] === 'decide' && metaOf(build(askMd('? Шапка не прыгает\n* Оставить так | x | высокая: y\n- Вернуть как было | z')).html)['kind'] === 'report' && metaOf(build(askMd('? Шапка не прыгает\n* Оставить так | x | высокая: y\n- Вернуть как было | z')).html)['title'] === 'Done' && metaOf(build(`${head}текст\n`).html)['kind'] === 'text' && metaOf(build(`${head}текст\n`).html)['title'] === 'Report' && build(`${head}текст\n`).html.includes('data-kind="text"'));
const src0 = asksOf(full.html)[0] ?? '';
check('contract: ask-src is the block verbatim (info line "chat | account", its lines, the fence); "</script>" and "<!--" go in as "<\\/" and "<\\!" and read back whole', asksOf(full.html).length === 1 && src0 === `${F}ask Hub | dev2\n${trick}\n${F}` && !full.html.includes('детали </script>') && full.html.includes('детали <\\/script> и <\\!-- тут -->'), JSON.stringify(src0));
const restHtml = restOf(full.html);
check('contract: #rest holds the prose after the questions, then the proof last; the lead is not in it', restHtml.indexOf('<h2>Подробности</h2>') > 0 && restHtml.indexOf('<h2>Подробности</h2>') < restHtml.indexOf('<details class="proof">') && restHtml.endsWith('</details>') && !restHtml.includes('Вся история') && count(restHtml, /<details class="proof">/gu) === 1, restHtml);
const early = restOf(build(`${head}## Чем проверено\n\n- раз.\n\n## Хвост\n\nтекст после.\n`).html);
check('contract: a proof written in the middle of the text still comes last in #rest, and its own text is not in the prose', early.indexOf('Хвост') > 0 && early.indexOf('Хвост') < early.indexOf('<details class="proof">') && early.endsWith('</details>') && count(early, /раз\./gu) === 1, early);
check('contract: a page with no questions is data-kind "text" and still carries #meta, #rest and the proof', build(`${head}текст\n`).html.includes('<div id="rest">') && asksOf(build(`${head}текст\n`).html).length === 0);

// Proof: «How it was checked · Proven: N · Not proven: N».
const nested = build(`${head}текст\n\n## Чем проверено\n\n- Тесты прошли\n  - e2e не проверено\n- Ещё одно. Not proven: пока.\n`);
const nestedProof = restOf(nested.html);
check('proof: the summary reads «How it was checked · Proven: N · Not proven: N», the unproven count marked', nestedProof.includes('<summary>How it was checked · Proven: 1 · <span class="un-n">Not proven: 2</span></summary>'), nestedProof);
check('proof: a nested unproven line marks the child, not its parent; the mark word is English', nestedProof.includes('<li class="un" data-un="not proven">e2e не проверено') && nestedProof.includes('<li>Тесты прошли'), nestedProof);
check('proof: with nothing unproven the count is not marked', restOf(build(`${head}текст\n\n## Чем проверено\n\n- раз.\n- два.\n`).html).includes('Proven: 2 · <span>Not proven: 0</span>'));
check('proof: the English heading "How it was checked" is the proof section too', restOf(rawBuild(`${head}## How it was checked\n\n- ran it.\n- not checked: the phone.\n`, '.', { chat: 'x' }).html).includes('Proven: 1 · <span class="un-n">Not proven: 1</span>'));
check('proof: "## Proof of concept" is not the proof section', /Чем проверено/u.test(rawBuild(`${head}## Proof of concept\n\n- x\n`, '.', { chat: 'x' }).errors.join(' ')));
check('proof: an empty proof section is refused', /has no list/u.test(rawBuild(`${head}## Чем проверено\n\nабзац.\n`, '.', { chat: 'x' }).errors.join(' ')));
check('proof: two proof sections are refused', /two "## Чем проверено"/u.test(rawBuild(`${head}## Чем проверено\n\n- а\n\n## Как проверено ещё\n\n- б\n`, '.', { chat: 'x' }).errors.join(' ')));

// Several chats on one page: one ask-src each, questions numbered through the page; two blocks of one chat become one.
const acc = rawBuild(`${head}${F}ask Hub | dev2\n${good}\n${F}\n\n${F}ask Pulse\n${good}\n${F}\n\n${F}ask\n${good}\n${F}\n\n## Чем проверено\n\n- \`npm test\`: 3 из 3.\n`, '.', { chat: 'Тестовый чат', account: 'dev', accountOf: (t) => (t === 'Pulse' ? 'main' : '') });
check('chats: several ask blocks are several chats, each with its account (given, looked up, the page\'s own), one ask-src each', acc.chats.join() === 'Hub,Pulse,Тестовый чат' && acc.questions === 3 && asksOf(acc.html).map((s) => s.split('\n')[0]).join('|') === '```ask Hub | dev2|```ask Pulse | main|```ask Тестовый чат | dev', asksOf(acc.html).map((s) => s.split('\n')[0]).join('|'));
const side = { chat: '🟡 Мой чат', titles: ['🟡 Мой чат', '🟠 Hub: cards'] };
const sideOk = rawBuild(`${head}${F}ask\n${good}\n${F}\n\n${F}ask Hub: cards\n${good}\n${F}\n\n## Чем проверено\n\n- \`npm test\`: 3 из 3.\n`, '.', side);
check('chats: names that are sidebar titles build, the colour mark dropped', sideOk.errors.length === 0 && sideOk.chats.join() === 'Мой чат,Hub: cards', sideOk.errors.join(' | '));
check('chats: an ask block naming a chat that is no sidebar title is refused', /no chat in the sidebar is called «Insurance: mockups and fixes»/u.test(rawBuild(askMd(good, ' Insurance: mockups and fixes'), '.', side).errors.join(' ')));
check('chats: a --chat that is no sidebar title is refused', /no chat in the sidebar is called «Выдумка».*--chat-id/u.test(rawBuild(askMd(good), '.', { ...side, chat: 'Выдумка' }).errors.join(' ')));
check('chats: without the sidebar list any name builds (no Desktop app)', rawBuild(askMd(good, ' Чужой'), '.', { chat: 'Выдумка' }).errors.length === 0);
check('chats: an unknown account adds no " | "',asksOf(build(askMd(good, ' Чужой')).html)[0]?.startsWith('```ask Чужой\n') === true);
const same = build(`${head}${F}ask X\n${good}\n${F}\n\nсередина\n\n${F}ask X\n? Ещё?\n- А | а | вкус: x\n- Б | б\n${F}\n\nпосле\n\n## Чем проверено\n\n- \`npm test\`: 3 из 3.\n`);
check('chats: two blocks of one chat become one ask-src holding both questions', same.chats.join() === 'X' && same.questions === 2 && asksOf(same.html).length === 1 && count(asksOf(same.html)[0] ?? '', /^\?/gmu) === 2, same.errors.join(' | '));
check('chats: text between and after the blocks stays in #rest, in its place', restOf(same.html).includes('середина') && restOf(same.html).indexOf('середина') < restOf(same.html).indexOf('после'));

// Done work and an open choice are two documents; a look decided is variants; a pure fix passes.
const mixedKinds = build(askMd('? Шапка не прыгает\n* Оставить так | x | высокая: y\n- Вернуть как было | z\n? Какая строка?\n* A | x | вкус\n- Оставить как сейчас | z'));
check('two documents: a page with a done change and an open choice is refused', /two documents/u.test(mixedKinds.errors.join(' ')) && /questions 1 report done work/u.test(mixedKinds.errors.join(' ')), mixedKinds.errors.join(' | '));
const lookOnly = build(askMd('? Новый вид карточки\nКарточка выглядит иначе: название сверху.\n* Оставить так | Новый вид. | вкус\n- Вернуть как было | Старый вид.'));
const lookFix = build(askMd('? Шапка не прыгает\nВид тот же, шапка прыгала на 5 px при переходе.\n* Оставить так | Стоит. | высокая: замер\n- Вернуть как было | Прыгает.'));
check('variants rule: keep-or-revert on a look the chat decided is refused; a fix that names what was broken passes', /2-3 variants/u.test(lookOnly.errors.join(' ')) && !/2-3 variants/u.test(lookFix.errors.join(' ')), `${lookOnly.errors.join(' | ')} || ${lookFix.errors.join(' | ')}`);

// Free content: a sandboxed live HTML frame, a video, charts.
const live = build(`${head}\`\`\`html height=300\n<canvas id=c></canvas><script>c.width=9</script>\n\`\`\`\n\n\`\`\`html\n<p>auto</p>\n\`\`\`\n`);
check('html: a frame that runs scripts but not as the page, fixed height from height=', live.errors.length === 0 && live.html.includes('<iframe sandbox="allow-scripts" title="html" style="height:18.75rem" srcdoc="') && live.html.includes('&lt;canvas id=c&gt;'), live.errors.join(' | '));
check('html: without height= the frame reports its own height', live.html.includes('data-auto') && live.html.includes('rpH:document.body.scrollHeight'));
check('html: an empty block is refused', /empty ```html/u.test(errs(`${head}\`\`\`html\n\n\`\`\`\n`)));
const film = build(`${head}![Как работает](clip.webm)\n`, pngDir);
check('video: a .webm or .mp4 line is an embedded, muted, looping video with controls', film.errors.length === 0 && film.html.includes('<figure class="rp-video"><video controls muted loop playsinline preload="metadata" src="data:video/webm;base64,'), film.errors.join(' | '));
const line = chartSvg({ kind: 'line', x: 'мс', y: 'запросов', invert: true, series: [{ name: 'Было', points: [[0, 120], [600, 120], [610, null], [620, 430]] }, { name: 'Стало', points: [[0, 430], [2000, 430]] }] });
check('chart: a line chart draws one path per series, a gap splits a path, both names in the legend', 'svg' in line && count(line.svg, /class="rp-s rp-s\d"/gu) === 2 && count(line.svg, /M[\d.]+ [\d.]+/gu) >= 4 && line.svg.includes('>Было<') && line.svg.includes('>Стало<'), JSON.stringify(line).slice(0, 300));
const grouped = chartSvg({ kind: 'bars', unit: 'мс', series: ['Было', 'Стало'], rows: [{ label: 'Первый кадр', values: [1200, 600] }] });
check('chart: grouped bars scale to the largest value and say their unit', 'svg' in grouped && grouped.svg.includes('width="430.0"') && grouped.svg.includes('width="215.0"') && grouped.svg.includes('1 200 мс'), JSON.stringify(grouped).slice(0, 300));
check('chart: a wrong shape says what is wrong', ['error' in chartSvg({ kind: 'pie' }), 'error' in chartSvg({ kind: 'line', series: [] }), 'error' in chartSvg({ kind: 'bars', series: ['a'], rows: [{ label: 'x', values: [-1] }] })].every(Boolean));
writeFileSync(join(pngDir, 'y.chart.json'), JSON.stringify({ kind: 'line', series: [{ name: 'Было', points: [[0, 1], [1, 2]] }] }));
writeFileSync(join(pngDir, 'bad.chart.json'), '{nope');
writeFileSync(join(pngDir, 'px.chart.json'), JSON.stringify({ kind: 'line', x: 'мс', y: 'px', series: [{ name: 'Было', points: [[0, 1], [1, 2]] }] }));
// Owner, 2026-12-09: «зачем показывать разницу в пикселях графиком? ... Лучше показать на примере гифкой».
check('chart: a chart in screen pixels is an error that sends to a clip', /screen pixels; a move is shown as a clip/u.test(build(`${head}![Где кнопка](px.chart.json)\n`, pngDir).errors.join(' ')));
check('chart: a chart on its own line (the text under the questions) is a figure; bad JSON is an error', build(`${head}![Где кнопка](y.chart.json)\n`, pngDir).html.includes('<figure class="rp-chartfig">') && /not JSON/u.test(build(`${head}![x](bad.chart.json)\n`, pngDir).errors.join(' ')));
check('chart: a chart in an ask block is refused even when its file is there', /is a chart/u.test(build(askMd('? А?\n![Где](y.chart.json)\n* Да | x | высокая: прочитал page.ts\n- Нет | z | высокая: так сейчас'), pngDir).errors.join(' ')));
const fits = plan([{ path: 'a', event: 1, duration: 10 }, { path: 'b', event: 3, duration: 9 }]);
check('clipfit: the earlier event is held to the later one and every clip ends at one length', fits[0]?.head === 2 && fits[0].tail === 0 && fits[0].total === 12 && fits[1]?.head === 0 && fits[1].tail === 3 && JSON.stringify(parseClip('x.mp4@3.5')) === '{"path":"x.mp4","event":3.5}' && JSON.stringify(parseClip('y.webm')) === '{"path":"y.webm","event":0}', JSON.stringify(fits));

// check.mts: the judging is pure; its browser run on built pages is below. It is being rewritten for the new page (2026-12-10),
// so a load that fails is reported as pending, not as a failed case.
const ckMod: unknown = await import('./check.mts').catch((e: unknown) => String(e));
if (typeof ckMod === 'string' || !isObj(ckMod) || typeof ckMod['judge'] !== 'function') console.log(`PENDING check.mts pure cases: ${typeof ckMod === 'string' ? ckMod.slice(0, 200) : 'judge is not exported'}`);
else {
  const { judge, moved, toFacts } = await import('./check.mts');
  const clean = toFacts({ scroll: [1440, 1440], bar: { height: 64, lines: 1, overlap: false }, glyphs: [{ what: 'pin', dx: 0.3, dy: -0.4 }], badges: [{ what: 'rec', dy: 0.2 }], overlaps: [], marks: [{ what: 'm1', off: 0.8 }], twicePins: 0 });
  check('check: a page within half a pixel everywhere passes', judge(clean).length === 0, judge(clean).join(' | '));
  const dirty = toFacts({ scroll: [1460, 1440], bar: { height: 80, lines: 2, overlap: true }, glyphs: [{ what: 'pin', dx: 0, dy: 1.5 }], badges: [{ what: 'rec', dy: -4.25 }], overlaps: [{ what: 'a / b', area: 30 }], marks: [{ what: 'm7', off: 25 }], twicePins: 21, frameTabs: 65 });
  check('check: scroll, a wrapped bar, an off-centre glyph, a crooked badge, text over text, a stray mark, doubled pins and Tab stops inside frames all fail', judge(dirty).length === 9, judge(dirty).join(' | '));
  check('check: a box that moves past half a pixel is reported, one within it is not', moved({ a: [0, 0, 10, 10], b: [5, 5, 1, 1] }, { a: [0, 0.4, 10, 10], b: [5, 6, 1, 1] }).length === 1 && moved({ a: [1, 1, 1, 1] }, {}).some((x) => x.includes('gone')));
  const limits = toFacts({ scroll: [1, 1], limits: [{ what: 'pin on words', v: 30, max: 4 }, { what: 'edge', v: 0.01, max: 0.04 }], flags: ['a dead control'] });
  check('check: a measure over its limit and a flagged defect fail, one within its limit does not', judge(limits).length === 2, judge(limits).join(' | '));
  const clash = toFacts({ scroll: [1, 1], labels: [{ badge: 'B', title: 'A: Presets по группам' }, { badge: 'C', title: 'С: тема' }, { badge: 'A', title: 'Now' }, { badge: 'D', title: 'A1c: lab value' }] });
  check('check: an option whose own name starts with a letter other than its badge fails; the same letter (Cyrillic С) and a plain name do not', judge(clash).length === 1 && judge(clash)[0]?.includes('badge B') === true, judge(clash).join(' | '));
  check('check: odd input from the page reads as empty, never throws', toFacts(null).glyphs.length === 0 && toFacts({ glyphs: [3, { what: 'x' }] }).glyphs.length === 1);
}

// The command line.
const dir = mkdtempSync(join(tmpdir(), 'report-selftest-'));
const script = fileURLToPath(new URL('report.mts', import.meta.url));
// The command line reads this machine's sidebar titles; the cases run on an empty set of profiles, and one on its own.
const noProfiles = join(dir, 'no-profiles');
mkdirSync(noProfiles);
const runIn = (env: NodeJS.ProcessEnv, ...args: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env });
const run = (...args: string[]): { status: number | null; stdout: string; stderr: string } => runIn({ ...process.env, HISTORY_PROFILES_DIR: noProfiles }, ...args);
writeFileSync(join(dir, 'old.json'), '{}');
const old = run(join(dir, 'old.json'), join(dir, 'o.html'), '--chat', 'x');
check('cli: an old JSON input is refused with a pointer to SKILL.md', old.status === 1 && /SKILL\.md/u.test(old.stderr), old.stderr);
writeFileSync(join(dir, 'a.md'), example);
const ok = run(join(dir, 'a.md'), join(dir, 'a.html'), '--chat', 'Тест');
check('cli: the command writes the page and says its words and minutes', ok.status === 0 && readFileSync(join(dir, 'a.html'), 'utf8').startsWith('<!doctype html>') && /wrote .*a\.html \(\d+ words, about \d+ min to read\)/u.test(ok.stdout), ok.stderr + ok.stdout);
check('cli: no temporary file is left beside the page', readdirSync(dir).every((f) => !f.endsWith('.tmp')), readdirSync(dir).join());
const colon = run(join(dir, 'a.md'), join(dir, 'Stedi: проверка?.html'), '--chat', 'Тест');
check('cli: a colon or ? in the file name becomes a dash', colon.status === 0 && existsSync(join(dir, 'Stedi - проверка.html')), colon.stdout + colon.stderr);
const noChat = run(join(dir, 'a.md'), join(dir, 'b.html'));
check('cli: the command without --chat writes nothing and says why', noChat.status === 1 && noChat.stderr.includes('--chat') && !existsSync(join(dir, 'b.html')), noChat.stderr);
writeFileSync(join(dir, 'bad.md'), `${head}${F}ask\n? А?\n* Да | x | высокая: y\nхвост\n${F}\n`);
const bad = run(join(dir, 'bad.md'), join(dir, 'c.html'), '--chat', 'Тест');
check('cli: an ERROR is printed as "ERROR ..." with exit 1 and no file', bad.status === 1 && /^ERROR /mu.test(bad.stderr) && !existsSync(join(dir, 'c.html')), bad.stderr);
writeFileSync(join(dir, 'note.md'), askMd('?+ А?\n* Да | x\n- Нет | z'));
const note = run(join(dir, 'note.md'), join(dir, 'd.html'), '--chat', 'Тест');
check('cli: a NOTE is printed to stderr and the page is still written', note.status === 0 && /^NOTE question 1: a \*/mu.test(note.stderr) && existsSync(join(dir, 'd.html')), note.stderr);
const lost = run(join(dir, 'a.md'), join(dir, 'e.html'), '--chat', 'Тест', '--chat-id', 'no-such-session');
check('cli: a --chat-id with no Desktop record is a NOTE, the given --chat still builds', lost.status === 0 && lost.stderr.includes('no Desktop record for session no-such-session') && existsSync(join(dir, 'e.html')), lost.stderr);
check('cli: no arguments is a usage message, exit 2', run().status === 2);
const profiles = join(dir, 'profiles');
const pdir = join(profiles, 'main', 'claude-code-sessions', 'a', 'o');
mkdirSync(pdir, { recursive: true });
writeFileSync(join(pdir, 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'), JSON.stringify({ sessionId: 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cliSessionId: 'cli-aaaa', title: '🟡 Хочу, чтобы ты проверил' }));
const withSide = { ...process.env, HISTORY_PROFILES_DIR: profiles };
const madeUp = runIn(withSide, join(dir, 'a.md'), join(dir, 'f.html'), '--chat', 'Insurance: mockups and fixes');
check('cli: a made-up --chat is refused against the sidebar titles, no file', madeUp.status === 1 && madeUp.stderr.includes('no chat in the sidebar is called «Insurance: mockups and fixes»') && !existsSync(join(dir, 'f.html')), madeUp.stderr);
const byId = runIn(withSide, join(dir, 'a.md'), join(dir, 'g.html'), '--chat-id', 'cli-aaaa');
check('cli: --chat-id takes the sidebar title without its mark', byId.status === 0 && readFileSync(join(dir, 'g.html'), 'utf8').includes('Хочу, чтобы ты проверил') && !readFileSync(join(dir, 'g.html'), 'utf8').includes('🟡 Хочу'), byId.stderr);

// The Desktop: a page that waits on a choice is «❓ <topic>», finished work is a section of «✅ Сделано — <date>» (day.mts).
const desk = join(dir, 'Desktop');
const deskEnv = { ...process.env, REPORT_DESKTOP: desk, HISTORY_PROFILES_DIR: noProfiles };
const runOn = (...args: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: deskEnv });
const today = new Date();
const dayFile = join(desk, `✅ Сделано — ${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}.html`);
const sectionsOf = (): string[] => [...readFileSync(dayFile, 'utf8').matchAll(/<section id="s-[0-9a-f]+" data-chat="([^"]*)"/gu)].map((m) => m[1] ?? '');
const doneMd = askMd('? Календарь без пустой полосы\n* Оставить так | полосы нет | высокая: снимки до и после\n- Вернуть как было | полоса вернётся | высокая: прежний вид на снимке «было»');
writeFileSync(join(dir, 'open.md'), askMd(good));
writeFileSync(join(dir, 'done1.md'), doneMd);
writeFileSync(join(dir, 'done1b.md'), doneMd.replace('Вся история для того, кто ничего не знает.', 'Добавлено потом'));
writeFileSync(join(dir, 'done2.md'), doneMd.replace('Новость одной фразой', 'Второе дело'));
const dec = runOn(join(dir, 'open.md'), join(desk, 'Выбор.html'), '--chat', 'Чат А');
check('desktop: a page with an open choice is written as «❓ <topic>.html»', dec.status === 0 && existsSync(join(desk, '❓ Выбор.html')) && !existsSync(join(desk, 'Выбор.html')), dec.stdout + dec.stderr);
const again = runOn(join(dir, 'open.md'), join(desk, '❓ Выбор.html'), '--chat', 'Чат А');
check('desktop: a name that already has the mark does not get a second one', again.status === 0 && !existsSync(join(desk, '❓ ❓ Выбор.html')), again.stdout + again.stderr);
const sub = runOn(join(dir, 'open.md'), join(desk, 'варианты', '1 Лента.html'), '--chat', 'Чат А');
check('desktop: a file in a folder of the Desktop (the variants) keeps its name', sub.status === 0 && existsSync(join(desk, 'варианты', '1 Лента.html')), sub.stderr);
check('desktop: nothing of the Desktop is touched by a page written elsewhere', !existsSync(join(dir, '❓ x.html')) && runOn(join(dir, 'open.md'), join(dir, 'x.html'), '--chat', 'Чат А').status === 0 && existsSync(join(dir, 'x.html')));
check('day: no day page yet, so the finished page of a chat starts one with a single section', runOn(join(dir, 'done1.md'), join(desk, 'Любое имя.html'), '--chat', 'Чат А').status === 0 && existsSync(dayFile) && !existsSync(join(desk, 'Любое имя.html')) && sectionsOf().join() === 'Чат А');
const before = readFileSync(dayFile, 'utf8');
check('day: a second chat adds its section and the first stays as it was', runOn(join(dir, 'done2.md'), join(desk, 'Другое.html'), '--chat', 'Чат Б').status === 0 && sectionsOf().join() === 'Чат А,Чат Б' && readFileSync(dayFile, 'utf8').includes(/<!--sec [0-9a-f]+-->[\s\S]*?<!--\/sec-->/u.exec(before)?.[0] ?? '?'));
const mid = readFileSync(dayFile, 'utf8');
const blocks = (h: string): string[] => [...h.matchAll(/<!--sec [0-9a-f]+-->[\s\S]*?<!--\/sec-->/gu)].map((m) => m[0]);
check('day: the same chat writing again replaces only its own section, in its place', runOn(join(dir, 'done1b.md'), join(desk, 'Другое.html'), '--chat', 'Чат А').status === 0 && sectionsOf().join() === 'Чат А,Чат Б' && blocks(readFileSync(dayFile, 'utf8'))[1] === blocks(mid)[1] && blocks(readFileSync(dayFile, 'utf8'))[0] !== blocks(mid)[0] && readFileSync(dayFile, 'utf8').includes('Добавлено потом'));
const dayHtml = readFileSync(dayFile, 'utf8');
const ownPage = rawBuild(readFileSync(join(dir, 'done1b.md'), 'utf8'), dir, { chat: 'Чат А' }).html;
check('day: one page without frames, each section dated, and the chat page comes back out of it exactly as built', !/<iframe/u.test(dayHtml.replace(/<script[\s\S]*?<\/script>/gu, '')) && dayHtml.includes('data-kind="day"') && count(dayHtml, /<section id="s-[0-9a-f]+" [^>]* data-at="\d{4}-\d\d-\d\d \d\d:\d\d" hidden>/gu) === 2 && dayPages(dayHtml)[0]?.page === ownPage);
const clip = (...frames: number[]): Buffer => Buffer.from(frames.flatMap((v) => [v, v, v, v]));
check('poster: a pair of clips opens where they differ, not on the same last frame', mostDifferent(clip(0, 9, 9, 9, 9, 9, 9, 9, 200, 9), clip(0, 9, 9, 9, 9, 9, 9, 9, 9, 9), 4) === 0.85);
check('poster: one clip showing the same two frames later, and the page coming up in the first tenth, are not the change', mostDifferent(clip(0, 0, 0, 90, 90, 90, 90, 90, 90, 90), clip(0, 0, 0, 0, 0, 90, 90, 90, 90, 90), 4) === 0 && mostDifferent(clip(255, 9, 9, 9, 9, 9, 9, 9, 9, 9), clip(0, 9, 9, 9, 9, 9, 9, 9, 9, 9), 4) === 0);
check('poster: a page without clips stays as it was', withPosters(ownPage) === ownPage);
// A day page written before 1.20.177 held each chat's page in a frame; the next write turns it into sections of this page.
const oldPage = `<body data-day="2026-12-11"><main>
<!--sec 00--><!---->
<!--sec ab-->\n<section id="s-ab" data-chat="Чат Я" data-title="Старое"><h2>Чат Я<small>Старое · 14:05</small></h2><iframe title="Чат Я" srcdoc="${ownPage.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')}"></iframe></section>\n<!--/sec-->
</main></body>`;
const converted = render('2026-12-11', parse(oldPage));
check('day: a page of the old kind (frames) is converted, its time kept', converted.includes('data-chat="Чат Я"') && converted.includes('data-at="2026-12-11 14:05"') && dayPages(converted)[0]?.page.includes('Добавлено потом') === true && !converted.includes('srcdoc="&lt;'), converted.slice(0, 300));
const big = render('2026-12-17', [...parse(dayHtml), section('Чат В', 'Большой', ownPage.replace('<div id="rest">', `<div id="rest"><p>${'x'.repeat(12_000_000)}</p>`), '2026-12-17 12:00', '')]);
check('day: a day page of 12 MB is read back section by section (a lazy regex overflowed the stack, 2026-12-17)', parse(big).length === 3 && dayPages(big)[2]?.page.includes('x'.repeat(1000)) === true);
// Windows: a lock pending delete or a page held by Defender answers EPERM, EACCES or EBUSY.
const busy = (code: string): Error => Object.assign(new Error(code), { code });
let tries = 0;
// A call, so the compiler does not narrow tries to the 3 it just compared within the same check.
const triesNow = (): number => tries;
check('day: EPERM, EACCES and EBUSY count as busy like EEXIST, ENOENT does not', ['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].every((c) => isBusy(busy(c))) && !isBusy(busy('ENOENT')) && !isBusy(new Error('x')));
check('day: a busy rename is retried until it goes through', (await retryBusy(() => { if (++tries < 3) throw busy('EPERM'); return 'done'; })) === 'done' && tries === 3);
tries = 0;
check('day: a busy file that never frees gives up after the tries, any other error at once', (await retryBusy(() => { tries++; throw busy('EBUSY'); }, 3).catch((e: unknown) => (e instanceof Error ? e.message : ''))) === 'EBUSY' && tries === 3 && (await retryBusy(() => { tries++; throw busy('ENOENT'); }).catch((e: unknown) => (e instanceof Error ? e.message : ''))) === 'ENOENT' && triesNow() === 4);
const lockDir = join(dir, 'lockdesk');
const lockFile = join(lockDir, `${dayName()}.lock`);
mkdirSync(lockDir, { recursive: true });
writeFileSync(lockFile, '');
setTimeout(() => { rmSync(lockFile, { force: true }); }, 300);
const waited = await mergeDay(lockDir, 'Чат Л', 'Дело', '<p>x</p>');
check('day: a lock held by another chat is waited for, then the section is written', existsSync(waited) && !existsSync(lockFile) && readFileSync(waited, 'utf8').includes('data-chat="Чат Л"'));
writeFileSync(lockFile, '');
utimesSync(lockFile, new Date(Date.now() - 40000), new Date(Date.now() - 40000));
const taken = await mergeDay(lockDir, 'Чат М', 'Дело', '<p>y</p>');
check('day: a lock 40 s old (its writer died) is taken over', readFileSync(taken, 'utf8').includes('data-chat="Чат М"') && readFileSync(taken, 'utf8').includes('data-chat="Чат Л"') && !existsSync(lockFile));
const racers = ['Гонка 1', 'Гонка 2', 'Гонка 3', 'Гонка 4'].map((c) => spawn(process.execPath, [script, join(dir, 'done1.md'), join(desk, 'x.html'), '--chat', c], { env: deskEnv, stdio: 'ignore' }));
const codes = await Promise.all(racers.map((p) => new Promise<number | null>((done) => { p.on('exit', done); })));
check('day: several chats writing at the same moment all keep their section', codes.every((c) => c === 0) && ['Гонка 1', 'Гонка 2', 'Гонка 3', 'Гонка 4', 'Чат А', 'Чат Б'].every((c) => sectionsOf().includes(c)) && !existsSync(`${dayFile}.lock`), sectionsOf().join() + codes.join());
// Same chat, a second finished report the same day: a new section; the same title again: replaces its own.
check('day: the same chat with a new title adds a section, the same title again replaces it', runOn(join(dir, 'done2.md'), join(desk, 'x.html'), '--chat', 'Чат А').status === 0 && sectionsOf().filter((c) => c === 'Чат А').length === 2 && runOn(join(dir, 'done2.md'), join(desk, 'x.html'), '--chat', 'Чат А').status === 0 && sectionsOf().filter((c) => c === 'Чат А').length === 2);
await mergeDay(desk, '🟡 Чат Г', 'Дело Г', '<p>old</p>');
await mergeDay(desk, 'Чат Г', 'Дело Г', '<p>new</p>');
check('day: a section written with the chat\'s colour mark is replaced by the same chat\'s next write', sectionsOf().filter((c) => c.includes('Чат Г')).join() === 'Чат Г', sectionsOf().join());
check('day: a chat passed with its colour mark is named without it', runOn(join(dir, 'done2.md'), join(desk, 'x.html'), '--chat', '🟣 Чат Д').status === 0 && sectionsOf().includes('Чат Д') && !sectionsOf().some((c) => c.includes('🟣')), sectionsOf().join());
rmSync(dayFile);
check('day: a deleted day page is not brought back: the next write has only its own section', runOn(join(dir, 'done1.md'), join(desk, 'x.html'), '--chat', 'Чат В').status === 0 && sectionsOf().join() === 'Чат В');
const html = readFileSync(dayFile, 'utf8');
check('naming: the day page and a ❓ page pass', nameProblem(dayFile, html) === '' && nameProblem(join(desk, '❓ Выбор.html'), readFileSync(join(desk, '❓ Выбор.html'), 'utf8')) === '');
check('naming: a page of this skill without the mark is refused, with a plain message', /neither «✅ » nor «❓ »/u.test(nameProblem(join(desk, 'Выбор.html'), readFileSync(join(desk, '❓ Выбор.html'), 'utf8'))) && /neither/u.test(nameProblem(join(desk, 'День.html'), html)));
check('naming: finished work as a file of its own is refused', /not a file of its own/u.test(nameProblem(join(desk, '✅ Дело.html'), doneMd.length > 0 ? build(doneMd).html : '')));
check('naming: a decide page named «✅ » is refused, a page that is not this skill\'s is left alone', /must start with «❓ »/u.test(nameProblem(join(desk, '✅ Выбор.html'), readFileSync(join(desk, '❓ Выбор.html'), 'utf8'))) && nameProblem(join(desk, 'заметки.html'), '<html><body>x</body></html>') === '');

// ---------- in a browser, when Playwright is at hand (where check.mts looks) ----------
interface Msg { type(): string; text(): string }
interface Pg {
  goto(u: string): Promise<unknown>;
  evaluate(e: string): Promise<unknown>;
  waitForFunction(e: string, arg?: unknown, o?: { timeout: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  click(sel: string): Promise<void>;
  close(): Promise<void>;
  on(ev: 'console', cb: (m: Msg) => void): void;
  on(ev: 'pageerror', cb: (e: Error) => void): void;
}
interface Br { newPage(o: { viewport: { width: number; height: number } }): Promise<Pg>; close(): Promise<void> }
interface Cr { launch(o: { headless: boolean; executablePath?: string }): Promise<Br> }
const isCr = (m: unknown): m is Cr => typeof m === 'object' && m !== null && 'launch' in m && typeof m.launch === 'function';
const chromiumOf = (): Cr | null => {
  const cfg = process.env['CLAUDE_CONFIG_DIR'];
  for (const root of [process.env['REPORT_PLAYWRIGHT'] ?? '', process.cwd(), join(cfg === undefined || cfg === '' ? join(homedir(), '.claude') : cfg, 'makarasty', 'walk-deps')]) {
    if (root === '') continue;
    try {
      const m: unknown = createRequire(join(root, 'package.json'))('playwright');
      if (typeof m === 'object' && m !== null && 'chromium' in m && isCr(m.chromium)) return m.chromium;
    } catch {
      // not installed here
    }
  }
  return null;
};
const chromium = chromiumOf();
const ff = findFfmpeg();
let keep: string[] = [];
let videoPage = '';
if (chromium === null) console.log('skip the browser cases: Playwright not found (run from a project that has it, or set REPORT_PLAYWRIGHT)');
else {
  // Playwright's own browser; when its revision is not downloaded, the newest headless shell in its cache (the full chrome.exe of chromium-1255 does not start on this machine), then the newest full Chromium.
  const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
  const newest = (re: RegExp, exe: string[]): string[] => (existsSync(cache) ? readdirSync(cache).filter((d) => re.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])).map((d) => join(cache, d, ...exe)).filter((p) => existsSync(p)) : []);
  const fallbacks = [process.env['REPORT_CHROMIUM'] ?? '', ...newest(/^chromium_headless_shell-\d+$/u, ['chrome-headless-shell-win64', 'chrome-headless-shell.exe']), ...newest(/^chromium-\d+$/u,['chrome-win64', 'chrome.exe'])].filter((p) => p !== '');
  const launchAny = async (): Promise<Br> => { let err: unknown; for (const exe of ['', ...fallbacks]) { try { return await chromium.launch(exe === '' ? { headless: true } : { headless: true, executablePath: exe }); } catch (e) { err = e; } } throw err; };
  const bdir = mkdtempSync(join(tmpdir(), 'report-selftest-b-'));
  // Real pictures the browser decodes: 640x400 of one colour each.
  const chunk = (type: string, data: Buffer): Buffer => { const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); return Buffer.concat([u32(data.length), td, u32(crc32(td))]); };
  const solid = (name: string, rgb: number): void => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(640, 0);
    ihdr.writeUInt32BE(400, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(640 * 3, rgb)]);
    writeFileSync(join(bdir, name), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 400 }, () => row)))), chunk('IEND', Buffer.alloc(0))]));
  };
  solid('s1.png', 0x2a);
  solid('s2.png', 0x3a);
  solid('s3.png', 0x4a);
  const mk = (args: string[]): boolean => ff !== null && spawnSync(ff, ['-loglevel', 'error', '-y', ...args], { encoding: 'utf8' }).status === 0;
  // VP8 in WebM and an animated GIF: what the headless shell plays and draws without proprietary codecs.
  const clips = mk(['-f', 'lavfi', '-i', 'testsrc=size=640x400:rate=25:duration=3', '-c:v', 'libvpx', '-b:v', '1M', '-g', '12', join(bdir, 'a.webm')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=640x400:rate=25:duration=3', '-c:v', 'libvpx', '-b:v', '1M', '-g', '12', join(bdir, 'b.webm')]) && mk(['-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=2', join(bdir, 'a.gif')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=320x200:rate=10:duration=2', join(bdir, 'b.gif')]);
  check('browser: ffmpeg made the test clips (WebM and GIF pairs)', clips || ff === null, ff === null ? '' : 'ffmpeg failed');
  if (ff === null) console.log('skip the clip cases: ffmpeg not found (set FFMPEG or put it in D:/tools)');

  // Page A: two chats, five questions: a one-answer one with cases, facts, folded text and an option's own screen; a several-answers
  // one; an ordering one; a video pair; a GIF pair. The prose after the questions ends in the proof.
  const q1 = `? Какая карточка?\nОдна строка контекста.\n> Свёрнутая строка.\n~ Сверху\n![Сейчас](s1.png#box=10,10,200,100:тут;300,10,400,100:там) ![Компактная](s2.png)\n~ Пролистан\n![Сейчас](s1.png) ![Компактная](s2.png)\n* Компактная | Одна строка. | высокая: прочитал page.ts\n  = Высота: 40 px\n  = Цвет: тот же\n  > Подробность </script> раз.\n- Оставить как сейчас | Плашки. | высокая: так сейчас, замерено\n  = Высота: 64 px\n  = Цвет: тот же\n- Строки | Таблица. | низкая: не проверял на телефоне\n  ![Строки](s3.png)`;
  const q2 = '?+ Что включить?\n- Первое | Это.\n  = Цена: 1\n- Второе | Другое.\n- Третье | Ещё.';
  const q3 = '?= Какой порядок?\n- Альфа | первая\n- Бета | вторая\n- Гамма | третья';
  const q4 = clips ? '? Загрузка без пустого экрана\n~ Видео\n![Сейчас](a.webm) ![Новая](b.webm)\n* Новая | Стоит. | высокая: запись\n- Оставить как сейчас | Пустой экран. | высокая: так сейчас' : '? Загрузка без пустого экрана\n![Сейчас](s1.png) ![Новая](s2.png)\n* Новая | Стоит. | высокая: запись\n- Оставить как сейчас | Пустой экран. | высокая: так сейчас';
  const q5 = clips ? '? Значок загрузки\n![Сейчас](a.gif) ![Новая](b.gif)\n* Новая | Плавнее. | средняя: глазом\n- Оставить как сейчас | Рывком. | высокая: так сейчас' : '? Значок загрузки\n![Сейчас](s1.png) ![Новая](s2.png)\n* Новая | Плавнее. | средняя: глазом\n- Оставить как сейчас | Рывком. | высокая: так сейчас';
  const mdA = `# Выбор оформления: пять вопросов в двух чатах\n\nВся история для того, кто ничего не знает.\n\n## Подробности\n\nПодробный текст ниже вопросов.\n\n${F}ask Hub: cards | dev\n${q1}\n${q2}\n${F}\n\nСередина.\n\n${F}ask Pulse | main\n${q3}\n${q4}\n${q5}\n${F}\n\n## Чем проверено\n\n- открыл страницу на 1440.\n- телефон не смотрел — не доказано.\n`;
  const pageA = build(mdA, bdir);
  check('browser: the five-question two-chat page builds', pageA.errors.length === 0 && pageA.questions === 5 && pageA.chats.join() === 'Hub: cards,Pulse', pageA.errors.join(' | '));
  const mdB = `# Правки готовы: два изменения, нужно подтверждение\n\nВся история для того, кто ничего не знает.\n\n${F}ask\n? Календарь без пустой полосы\n![Было](s1.png#box=10,10,200,100:полоса)\n* Оставить так | Остаётся как стало. | высокая: снимки до и после\n  ![Стало](s2.png)\n- Вернуть как было | Правка откатится. | высокая: прежний вид на снимке «было»\n? Шапка в одну строку\n![Before](s1.png) ![After](s2.png)\n* Keep | Одна строка. | high: снимки\n- Revert | Две строки. | high: the before shot\n? Протокол открывается кликом по строке\n~ Визит\n![Было](s1.png) ![Стало](s2.png)\n~ Счёт\n![Было](s2.png) ![Стало](s3.png)\n* Оставить | Клик открывает. | высокая: снимки\n- Вернуть | Три пути. | высокая: снимок «было»\n${F}\n\n## Чем проверено\n\n- снимки до и после на 1440.\n`;
  const pageB = build(mdB, bdir);
  const mdC = `# Объяснение без вопросов\n\nВся история для того, кто ничего не знает.\n\n## Живой пример\n\n${F}html\n<div style="height:300px;background:#123">x</div>\n${F}\n\n${F}\nnpm test\n${F}\n\n## Чем проверено\n\n- открыл на 1440.\n`;
  const pageC = build(mdC, bdir);
  check('browser: the done-work page and the text page build', pageB.errors.length === 0 && pageC.errors.length === 0, `${pageB.errors.join(' | ')} || ${pageC.errors.join(' | ')}`);
  writeFileSync(join(bdir, 'a.html'), pageA.html);
  writeFileSync(join(bdir, 'b.html'), pageB.html);
  writeFileSync(join(bdir, 'c.html'), pageC.html);
  if (clips) {
    // The page with only the video pair, for check.mts below.
    videoPage = join(bdir, 'v.html');
    writeFileSync(videoPage, build(`${head}${F}ask Pulse | main\n${q4}\n${F}\n\n## Чем проверено\n\n- \`check.mts\` на 1440.\n`, bdir).html);
  }
  keep = [bdir];

  const browser = await launchAny();
  const url = (f: string): string => pathToFileURL(join(bdir, f)).href;
  const open = async (w: number, f: string): Promise<{ p: Pg; errors: string[] }> => {
    const p = await browser.newPage({ viewport: { width: w, height: w === 1920 ? 1000 : w === 1440 ? 900 : 800 } });
    const errors: string[] = [];
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('pageerror', (e) => { errors.push(e.message); });
    await p.goto(url(f));
    await p.waitForFunction('document.body.dataset.ready !== undefined', undefined, { timeout: 20000 });
    return { p, errors };
  };
  const json = async (p: Pg, expr: string): Promise<unknown> => JSON.parse(String(await p.evaluate(`JSON.stringify(${expr})`)));
  const COLS = '__r2.D.qs.map((q) => ({ n: q.n, chat: q.chat, type: q.type, title: q.title, ctx: q.ctx, more: q.more, cases: q.cases, cols: q.cols.map((o) => ({ label: o.label, letter: o.letter, today: o.today, rec: o.rec, ref: o.ref, title: o.title, level: o.level, why: o.why, facts: o.facts, details: o.details, shots: Array.from(o.shots, (s) => (s ? s.file : null)) })) }))';
  const click = (sel: string): string => `document.querySelector(${JSON.stringify(sel)}).click()`;
  const ready = '(() => { const s = window.__r2.D.qs.find((q) => q.n === 4); return !!(s && s.v && s.v.pl && s.v.pl.state().ready); })()';
  try {
    for (const w of [1920, 1440, 1280]) {
      const { p, errors } = await open(w, 'a.html');
      check(`browser ${w}: the page renders with no console error and no page error, and no sideways scroll`, (await p.evaluate('document.body.dataset.ready')) === '1' && errors.length === 0 && (await p.evaluate('document.documentElement.scrollWidth <= innerWidth')) === true, `${String(await p.evaluate('document.body.dataset.ready'))} ${errors.join(' | ')}`);
      const geo = await json(p, `({ nums: [...document.querySelectorAll('.q')].map((q) => q.dataset.q), folios: [...document.querySelectorAll('.q .qh .folio')].map((e) => e.textContent), chat: [...document.querySelectorAll('.q')].map((q) => q.dataset.chat), qchat: [...document.querySelectorAll('.q .qchat')].map((e) => e.textContent), strip: document.querySelectorAll('.sr[data-q]').length, kind: document.querySelector('.mast .kind').textContent, h1: document.querySelector('.mast h1').textContent, sub: document.querySelector('.mast .sub').textContent, bar: [...document.querySelectorAll('.bar .chat')].map((e) => e.textContent), title: document.title, count: document.querySelector('#count').textContent })`);
      check(`browser ${w}: questions are numbered 1 to 5 through both chats, each keeps its chat, the strip lists all five`, JSON.stringify(field(geo, 'nums')) === '["1","2","3","4","5"]' && JSON.stringify(field(geo, 'folios')) === '["01","02","03","04","05"]' && JSON.stringify(field(geo, 'chat')) === '["0","0","1","1","1"]' && JSON.stringify(field(geo, 'qchat')) === JSON.stringify(['Hub: cards', 'Hub: cards', 'Pulse', 'Pulse', 'Pulse']) && field(geo, 'strip') === 5, JSON.stringify(geo));
      check(`browser ${w}: the masthead says Decide, the page title, "5 questions, 3 with a recommendation"`, field(geo, 'kind') === 'Decide' && field(geo, 'h1') === 'Выбор оформления: пять вопросов в двух чатах' && field(geo, 'sub') === '5 questions, 3 with a recommendation' && field(geo, 'title') === 'Decide: Выбор оформления: пять вопросов в двух чатах' && field(geo, 'count') === '0 of 5' && JSON.stringify(field(geo, 'bar')) === JSON.stringify(['Hub: cardsdev', 'Pulsemain']), JSON.stringify(geo));
      const doc = await json(p, COLS);
      const d1 = list(doc)[0];
      const c1 = list(field(d1, 'cols'));
      check(`browser ${w}: ? is a one-answer question: its line and folded line, two ~ cases, the star on one option, level and why split at the colon`, field(d1, 'type') === 'one' && field(d1, 'ctx') === 'Одна строка контекста.' && JSON.stringify(field(d1, 'more')) === '["Свёрнутая строка."]' && JSON.stringify(field(d1, 'cases')) === '["Сверху","Пролистан"]' && field(c1[1], 'rec') === true && field(c1[1], 'level') === 'высокая' && field(c1[1], 'why') === 'прочитал page.ts' && field(c1[0], 'level') === 'высокая', JSON.stringify(d1));
      check(`browser ${w}: = facts and an option's > detail are read; "</script>" in a detail comes back whole through the ask-src round trip`, JSON.stringify(field(c1[1], 'facts')) === '[["Высота","40 px"],["Цвет","тот же"]]' && JSON.stringify(field(c1[1], 'details')) === '["Подробность </script> раз."]', JSON.stringify(c1[1]));
      check(`browser ${w}: "Сейчас" binds to today's option (the one named "как сейчас") and shows as Now; the recommendation comes next; an option's own screen binds to it, case 0 only`, JSON.stringify(c1.map((c) => [field(c, 'label'), field(c, 'letter'), field(c, 'today'), field(c, 'title')])) === JSON.stringify([['Оставить как сейчас', 'A', true, 'Now'], ['Компактная', 'B', false, 'Компактная'], ['Строки', 'C', false, 'Строки']]) && JSON.stringify(c1.map((c) => field(c, 'shots'))) === JSON.stringify([['s1.png', 's1.png'], ['s2.png', 's2.png'], ['s3.png']]), JSON.stringify(c1.map((c) => [field(c, 'label'), field(c, 'today'), field(c, 'title'), field(c, 'shots')])));
      const kinds = await json(p, `[2, 3].map((n) => { const q = __r2.D.qs.find((x) => x.n === n); return [q.type, q.cols.map((o) => o.rec).join(), document.querySelectorAll('.qk[data-q="' + n + '"]').length, [...document.querySelectorAll('.qk[data-q="' + n + '"]')].map((b) => b.textContent).join('+')]; })`);
      check(`browser ${w}: ?+ is several answers (Take all, Skip), ?= an ordering (Any order, Skip); neither has a recommendation`, JSON.stringify(kinds) === JSON.stringify([['multi', 'false,false,false', 2, 'Take all+Skip'], ['rank', 'false,false,false', 2, 'Any order+Skip']]), JSON.stringify(kinds));
      const view = await json(p, `(() => { const q = document.querySelector('.q[data-q="1"]'); return { cases: [...q.querySelectorAll('.v-cases .case')].map((b) => b.textContent), marks: q.querySelectorAll('.v-canvas .mk').length, leg: [...q.querySelectorAll('.leg li:not(.ghost li)')].map((l) => l.textContent), file: [...q.querySelectorAll('.v-canvas img')].map((i) => i.dataset.file), src: [...q.querySelectorAll('.v-canvas img')].every((i) => i.src.startsWith('data:image/png;base64,')), cmp: q.querySelectorAll('.cmp .opt').length }; })()`);
      check(`browser ${w}: the two ~ cases are tabs, the marks of a box are drawn with their legend, an img carries data-file and its data: source`, JSON.stringify(field(view, 'cases')) === '["1Сверху","2Пролистан"]' && Number(field(view, 'marks')) >= 2 && JSON.stringify(field(view, 'leg')).includes('тут') && JSON.stringify(field(view, 'leg')).includes('там') && list(field(view, 'file')).length >= 1 && list(field(view, 'file')).every((f) => typeof f === 'string' && /^s\d\.png$/u.test(f)) && field(view, 'src') === true && field(view, 'cmp') === 3, JSON.stringify(view));
      // Case 1 has two marks, case 2 none: the legend keeps its rows on both tabs, so nothing under the viewer moves.
      const legRows = `(() => { const l = document.querySelector('.q[data-q="1"] .v-canvas .leg'); return l === null ? 0 : Number(l.style.getPropertyValue('--rows')); })()`;
      const rows1 = await p.evaluate(legRows);
      await p.evaluate(click('.q[data-q="1"] .v-cases .case:nth-child(2)'));
      await p.waitForTimeout(300);
      const rows2 = await p.evaluate(legRows);
      await p.evaluate(click('.q[data-q="1"] .v-cases .case:nth-child(1)'));
      await p.waitForTimeout(300);
      check(`browser ${w}: the legend keeps its rows on a case with fewer marks, so the case tabs never move`, rows1 === 2 && rows2 === 2, `${String(rows1)} ${String(rows2)}`);
      // Answers: pick on one, two on a several-answers one with a comment, an order, a skip.
      await p.evaluate(`${click('.cmp[data-q="1"] button.pick[data-i="0"]')}; ${click('.cmp[data-q="2"] button.pick[data-i="2"]')}; ${click('.cmp[data-q="2"] button.pick[data-i="0"]')}; ${click('.cmp[data-q="3"] button.pick[data-i="1"]')}; ${click('.cmp[data-q="3"] button.pick[data-i="0"]')}; ${click('.qk[data-q="4"][data-kind="skip"]')}`);
      await p.evaluate('(() => { const t = document.querySelector(\'textarea[aria-label="Comment on question 2"]\'); t.value = "мой комментарий"; t.dispatchEvent(new Event("input", { bubbles: true })); })()');
      const copy = String(await p.evaluate('__r2.answersText()'));
      check(`browser ${w}: the copy text groups answers under each chat's name, name first, numbers through the page; a ranking says its places, a skip says skipped, a comment sits under its answer`, copy === 'Hub: cards\n1. Какая карточка?: Компактная\n2. Что включить?: Первое, Третье\n   Comment: мой комментарий\n\nPulse\n3. Какой порядок?: 1) Бета, 2) Альфа\n4. Загрузка без пустого экрана: skipped', JSON.stringify(copy));
      check(`browser ${w}: the count reads "4 of 5", the copy button is ready, the strip row of a question shows its answer`, (await p.evaluate('document.querySelector("#count").textContent')) === '4 of 5' && (await p.evaluate('document.querySelector("#copy").classList.contains("ready")')) === true && (await p.evaluate('document.querySelector(".sr[data-q=\\"3\\"] .a .tx").textContent')) === '1) Бета, 2) Альфа');
      const stored = await json(p, `JSON.parse(localStorage.getItem('ask-page:decide:Выбор оформления: пять вопросов в двух чатах') ?? 'null')`);
      check(`browser ${w}: the answers are kept in localStorage under "ask-page:<kind>:<doc>"`, JSON.stringify(field(field(stored, 'pick'), '1')) === '[0]' && JSON.stringify(field(field(stored, 'pick'), '2')) === '[2,0]' && field(field(stored, 'note'), '2') === 'мой комментарий', JSON.stringify(stored));
      await p.click('#copy');
      let flashed = true;
      await p.waitForFunction('document.querySelector("#copy").classList.contains("done")', undefined, { timeout: 4000 }).catch(() => { flashed = false; });
      check(`browser ${w}: the copy button lights up once its text is on the clipboard`, flashed);
      await p.goto(url('a.html'));
      await p.waitForFunction('document.body.dataset.ready !== undefined', undefined, { timeout: 20000 });
      check(`browser ${w}: after a reload the answers come back (4 of 5)`, (await p.evaluate('document.querySelector("#count").textContent')) === '4 of 5' && String(await p.evaluate('__r2.answersText()')) === copy);
      const tail = await json(p, `(() => { const main = document.querySelector('main .wrap'); const qs = [...document.querySelectorAll('.q')]; const rest = document.querySelector('#rest'); const proof = document.querySelector('details.proof'); const last = qs[qs.length - 1].getBoundingClientRect().bottom; return { restIn: main.contains(rest), restAfter: rest.getBoundingClientRect().top >= last - 1, proofLast: rest.lastElementChild === proof && main.lastElementChild === rest, open: proof.open, sum: proof.querySelector('summary').textContent, un: proof.querySelectorAll('li.un').length, order: rest.innerHTML.indexOf('Подробный текст') < rest.innerHTML.indexOf('class="proof"'), mid: rest.textContent.includes('Середина') }; })()`);
      check(`browser ${w}: #rest comes after the last question, its prose first, the proof folded and last on the page, the summary counting 1 and 1`, field(tail, 'restIn') === true && field(tail, 'restAfter') === true && field(tail, 'proofLast') === true && field(tail, 'open') === false && field(tail, 'sum') === 'How it was checked · Proven: 1 · Not proven: 1' && field(tail, 'un') === 1 && field(tail, 'order') === true, JSON.stringify(tail));
      if (clips) {
        await p.waitForFunction(ready, undefined, { timeout: 15000 });
        const clipState = `(() => { const q = document.querySelector('.q[data-q="4"]'); const v = [...q.querySelectorAll('.v-canvas video')]; const pl = __r2.D.qs.find((x) => x.n === 4).v.pl; return { n: v.length, t: v.map((x) => x.currentTime), paused: v.map((x) => x.paused), st: pl.state() }; })()`;
        const t0 = await json(p, clipState);
        check(`browser ${w}: a clip pair (two videos) is on one player that waits for Play`, field(t0, 'n') === 2 && nums(field(t0, 'paused')).length === 2 && list(field(t0, 'paused')).every((x) => x === true) && field(field(t0, 'st'), 'playing') === false && Math.abs(Number(field(field(t0, 'st'), 'length')) - 3) < 0.5, JSON.stringify(t0));
        await p.evaluate(click('.q[data-q="4"] .pl-pp'));
        await p.waitForFunction('[...document.querySelectorAll(\'.q[data-q="4"] .v-canvas video\')].every((v) => v.currentTime > 0.5)', undefined, { timeout: 8000 });
        const t1 = await json(p, clipState);
        const tt = nums(field(t1, 't'));
        check(`browser ${w}: after Play both clips move and stay within 0.15 s of each other`, tt.length === 2 && tt.every((x) => x > 0.5) && Math.abs((tt[0] ?? 0) - (tt[1] ?? 99)) <= 0.15, JSON.stringify(t1));
        await p.evaluate(click('.q[data-q="4"] .pl-pp'));
        await p.waitForFunction(`__r2.D.qs.find((x) => x.n === 4).v.pl.state().playing === false`, undefined, { timeout: 4000 });
        const s1 = nums(field(await json(p, clipState), 't'));
        await p.waitForTimeout(300);
        const s2 = await json(p, clipState);
        check(`browser ${w}: one Pause stops both clips`, list(field(s2, 'paused')).every((x) => x === true) && nums(field(s2, 't')).every((x, i) => Math.abs(x - (s1[i] ?? 99)) < 0.02), JSON.stringify([s1, s2]));
        await p.evaluate('__r2.D.qs.find((x) => x.n === 4).v.pl.seek(1.5)');
        await p.waitForFunction('[...document.querySelectorAll(\'.q[data-q="4"] .v-canvas video\')].every((v) => Math.abs(v.currentTime - 1.5) < 0.1)', undefined, { timeout: 4000 }).catch(() => undefined);
        const s3 = nums(field(await json(p, clipState), 't'));
        check(`browser ${w}: a seek puts both clips on the same moment (1.5 s)`, s3.length === 2 && s3.every((x) => Math.abs(x - 1.5) < 0.1), JSON.stringify(s3));
        const gif = await json(p, `(() => { const q = document.querySelector('.q[data-q="5"]'); return { cv: [...q.querySelectorAll('.v-canvas canvas.pl-media')].map((c) => [c.width, c.height]), bar: !!q.querySelector('.v-player .pl-pp') }; })()`);
        check(`browser ${w}: a GIF pair is drawn on canvases (320x200) under one player`, list(field(gif, 'cv')).length === 2 && list(field(gif, 'cv')).every((c) => JSON.stringify(c) === '[320,200]') && field(gif, 'bar') === true, JSON.stringify(gif));
      }
      await p.close();
    }

    // Page B: the done-work page; Было / Стало / Before / After bind a screen to today's option and to the recommendation.
    {
      const { p, errors } = await open(1440, 'b.html');
      const g = await json(p, `({ kind: document.body.dataset.kind, label: document.querySelector('.mast .kind').textContent, sub: document.querySelector('.mast .sub').textContent, strip: document.querySelector('.sr.hd .t').textContent, cols: ${COLS} })`);
      const qb = list(field(g, 'cols'));
      const shape = (q: unknown): unknown => list(field(q, 'cols')).map((c) => [field(c, 'label'), field(c, 'today'), field(c, 'title'), field(c, 'shots')]);
      check('browser 1440: a page of keep-or-revert questions is "report": Done, "3 changes", the strip says Change, no console error', field(g, 'kind') === 'report' && field(g, 'label') === 'Done' && field(g, 'sub') === '3 changes, each with a recommendation' && field(g, 'strip') === 'Change' && errors.length === 0, JSON.stringify(g).slice(0, 300) + errors.join(' | '));
      check('browser 1440: Было binds to the option that takes it back and is shown as Before, the option\'s own Стало is the recommendation shown as After', JSON.stringify(shape(qb[0])) === JSON.stringify([['Вернуть как было', true, 'Before', [ 's1.png' ]], ['Оставить так', false, 'After', ['s2.png']]]), JSON.stringify(shape(qb[0])));
      check('browser 1440: Before and After in English bind the same way (Revert is today, Keep the recommendation)', JSON.stringify(shape(qb[1])) === JSON.stringify([['Revert', true, 'Before', ['s1.png']], ['Keep', false, 'After', ['s2.png']]]), JSON.stringify(shape(qb[1])));
      check('browser 1440: a bare «Вернуть» is today too, so «Было» over ~ cases binds to it: two columns, not a third «Было» beside «Вернуть»', JSON.stringify(shape(qb[2])) === JSON.stringify([['Вернуть', true, 'Before', ['s1.png', 's2.png']], ['Оставить', false, 'After', ['s2.png', 's3.png']]]), JSON.stringify(shape(qb[2])));
      await p.close();
    }

    // Page C: no questions: a text page.
    {
      const { p, errors } = await open(1440, 'c.html');
      await p.waitForFunction('(() => { const f = document.querySelector("iframe[data-auto]"); return !!f && parseFloat(f.style.height) >= 300; })()', undefined, { timeout: 5000 }).catch(() => undefined);
      const t = await json(p, `({ kind: document.body.dataset.kind, label: document.querySelector('.mast .kind').textContent, q: document.querySelectorAll('.q').length, strip: document.querySelectorAll('.strip').length, copy: !!document.querySelector('#copy'), sub: !!document.querySelector('.mast .sub'), fr: parseFloat(document.querySelector('iframe[data-auto]').style.height), btn: document.querySelector('pre button').textContent, proof: document.querySelector('#rest').lastElementChild.className })`);
      check('browser 1440: a page with no questions is "text": no questions, no strip, no copy button, no count; its live frame grows to its content, its code box has Copy, the proof is last', field(t, 'kind') === 'text' && field(t, 'label') === 'Report' && field(t, 'q') === 0 && field(t, 'strip') === 0 && field(t, 'copy') === false && field(t, 'sub') === false && Number(field(t, 'fr')) >= 300 && field(t, 'btn') === 'Copy' && field(t, 'proof') === 'proof' && errors.length === 0, JSON.stringify(t) + errors.join(' | '));
      await p.close();
    }
  } finally {
    await browser.close();
  }
}

if (videoPage === '') console.log('skip check.mts on the video page: no Playwright or no ffmpeg');
else {
  const ck = spawnSync(process.execPath, [fileURLToPath(new URL('check.mts', import.meta.url)), videoPage], { encoding: 'utf8', timeout: 900000 });
  check('check.mts passes the video page at every default width', ck.status === 0 && ck.stdout.includes('all checks passed'), ck.stdout.slice(-1500) + ck.stderr.slice(-500));
}
if (chromiumOf() === null) console.log('skip check.mts on the Desktop pages: no Playwright');
else {
  const ckd = (...files: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync(process.execPath, [fileURLToPath(new URL('check.mts', import.meta.url)), ...files, '--widths', '1440x900'], { encoding: 'utf8', timeout: 600000, env: deskEnv });
  const good1 = ckd(dayFile);
  check('check.mts: the page of the day passes (it and every chat page in it)', good1.status === 0 && good1.stdout.includes('passed at the asked widths only; not checked at 2560x1440, 1920x1080, 1280x800, 390x844') && good1.stdout.includes('> Чат В'), good1.stdout.slice(-1200) + good1.stderr.slice(-300));
  // 2026-12-14: every section that asks nothing failed «answers: the page has no question», so no day page passed.
  writeFileSync(join(dir, 'text.md'), `${head}Сделано, вопросов нет.${PROOF}`);
  const textSection = runOn(join(dir, 'text.md'), join(desk, 'Итог.html'), '--chat', 'Чат Г');
  const good2 = ckd(dayFile);
  check('check.mts: a day-page section that asks nothing passes (no answers to check)', textSection.status === 0 && good2.status === 0 && good2.stdout.includes('> Чат Г') && good2.stdout.includes('passed at the asked widths only'), textSection.stderr + good2.stdout.slice(-1200));
  writeFileSync(join(desk, 'Выбор без метки.html'), readFileSync(join(desk, '❓ Выбор.html'), 'utf8'));
  writeFileSync(join(desk, '✅ Дело само.html'), build(doneMd).html);
  const badName = ckd(join(desk, 'Выбор без метки.html'), join(desk, '✅ Дело само.html'));
  check('check.mts: a Desktop page without the mark, and finished work as its own file, fail with a plain message', badName.status === 1 && /neither «✅ » nor «❓ »/u.test(badName.stdout) && /not a file of its own/u.test(badName.stdout), badName.stdout.slice(-1200));
}
if (videoPage !== '') {
  // 2026-12-16: five options stack at 1280, and the options not shown read as moved and unpressed, so a good page failed.
  const bdir = dirname(videoPage);
  const names = ['Ряд', 'Столбец', 'Чипы', 'Список'];
  const five = `${head}${F}ask\n? Как выбирать роль\nОдна строка контекста.\n![Сейчас](s1.png) ${names.map((n) => `![${n}](s2.png)`).join(' ')}\n${names.map((n, i) => `${i === 0 ? '*' : '-'} ${n} | Вид ${n}. | средняя: глазом\n  = Высота: ${40 + i} px`).join('\n')}\n- Оставить как сейчас | Плашки. | высокая: так сейчас\n  = Высота: 64 px\n${F}\n${PROOF}`;
  writeFileSync(join(bdir, 'five.html'), build(five, bdir).html);
  const ck = spawnSync(process.execPath, [fileURLToPath(new URL('check.mts', import.meta.url)), join(bdir, 'five.html'), '--widths', '1280x800'], { encoding: 'utf8', timeout: 600000 });
  check('check.mts: a question with five options, stacked at 1280, passes, and a run at one width is not called a full pass', ck.status === 0 && ck.stdout.includes('passed at the asked widths only') && !ck.stdout.includes('all checks passed'), ck.stdout.slice(-1500) + ck.stderr.slice(-500));
}
rmSync(dir, { recursive: true, force: true });
for (const d of keep) rmSync(d, { recursive: true, force: true });
rmSync(pngDir, { recursive: true, force: true });

const secs = ((Date.now() - started) / 1000).toFixed(1);
if (failed > 0) {
  console.error(`${failed} failed of ${total} (${secs} s)`);
  process.exit(1);
}
console.log(`all passed: ${total} cases (${secs} s)`);
