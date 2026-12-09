#!/usr/bin/env node
// Self-check of report.mts: the example builds, each picture renders, and each broken input fails with its message.
// Usage: node selftest.mts   (exit 1 when any case behaves wrong)
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BuildOptions, BuildResult } from './report.mts';
import { build as rawBuild } from './report.mts';

const example = readFileSync(new URL('example.md', import.meta.url), 'utf8');
const head = '# Новость одной фразой\n\nВся история для того, кто ничего не знает.\n\n';
// Every page names its chat and ends with how it was checked; cases about other rules get both.
const PROOF = '\n\n## Чем проверено\n\n- проверено.\n';
const build = (md: string, dir = '.', o: BuildOptions = { chat: 'Тестовый чат' }): BuildResult => rawBuild(/## Чем проверено/u.test(md) ? md : md + PROOF, dir, o);
let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};
const errs = (md: string): string => build(md).errors.join(' | ');
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

const ex = build(example);
check('the example builds', ex.errors.length === 0, errs(example));
check('the example has a flow, bars, a code block and a note box', ['class="flow"', 'class="bars"', '<pre>', '<blockquote>'].every((s) => ex.html.includes(s)));
check('the title becomes the page title', ex.html.includes('<title>Ночная сборка снова проходит'));

const flow = build(`${head}\`\`\`flow\nА | Шаг -> Ещё (bad: упал)\n= подпись\n\`\`\`\n`).html;
check('flow: label, arrow, status and caption', flow.includes('flow-label') && flow.includes('step bad') && flow.includes('→') && flow.includes('<figcaption>подпись'));
const bars = build(`${head}\`\`\`bars\n* Новое: 14 мин\nСтарое: 28 мин\n= минуты сборки\n\`\`\`\n`).html;
check('bars: widths follow the numbers, the marked one is hot', bars.includes('width:50%') && bars.includes('width:100%') && bars.includes('bar hot'));
check('bars: thousands with a space parse', build(`${head}\`\`\`bars\nA: 2 400 KB\nB: 1 200 KB\n= размер\n\`\`\`\n`).html.includes('width:50%'));
const list = build(`${head}1. Открыть файл\n2. Запустить:\n\n   \`\`\`\n   npm test\n   \`\`\`\n3. Прислать результат\n`).html;
check('a numbered list keeps a code block inside its item and its numbering', /<ol><li>Открыть файл<\/li><li>Запустить:[\s\S]*<pre>[\s\S]*npm test[\s\S]*<\/li><li>Прислать/u.test(list), list);
check('a table renders', build(`${head}| a | b |\n|---|---|\n| 1 | 2 |\n`).html.includes('<td>1</td>'));
check('text is escaped', build(`${head}a <b>x</b> & \`<i>\`\n`).html.includes('a &lt;b&gt;x&lt;/b&gt; &amp; <code>&lt;i&gt;</code>'));

// Red-team cases: code may hold what the prose checks forbid; lists, bold and tables survive real Markdown.
const fenced = build(`${head}\`\`\`bash\n# install\nnpm i # TODO later {{ x }} <style>\n\`\`\`\nА \`<script>\` и \`{{ x }}\` в тексте.\n`);
check('a # comment, {{ }}, TODO and <style> inside code are not errors', fenced.errors.length === 0 && fenced.html.includes('# install'), fenced.errors.join(' | '));
check('a BOM before the title is ignored', build(`﻿${head}`).errors.length === 0);
const loose = build(`${head}1. один\n\n2. два\n\n3. три\n`).html;
const looseMain = loose.split('class="ak-proof"')[0] ?? '';
check('a loose numbered list stays one list', count(looseMain, /<ol/gu) === 1 && count(looseMain, /<li>/gu) === 3, looseMain);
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

// The fixed skeleton: chat bar, questions as cards on top, proof last, and each broken ask line named.
const F = '```';
const askMd = (body: string, info = ''): string => `${head}## Подробности\n\nниже.\n\n${F}ask${info}\n${body}\n${F}\n\n## Чем проверено\n\n- тест прошёл.\n- окно не открывал — не доказано.\n`;
const good = '? Перенести?\n* Да | станет рядом | высокая: прочитал код\n- Нет | как сейчас';
const page = build(askMd(good, ' Hub: cards'));
check('ask: builds', page.errors.length === 0, page.errors.join(' | '));
check('ask: the line at the bottom names where the answers go, the name copies itself (no separate button)', page.html.includes('<div class="ak-chatbar">Ответ в чат <b class="ak-name" data-ak-name="Hub: cards">«Hub: cards»</b></div>') && !page.html.includes('Скопировать название'));
check('ask: one block for the page\'s own chat: the bottom line names it as where the answers go', build(askMd(good)).html.includes('<div class="ak-chatbar">Ответ в чат <b class="ak-name" data-ak-name="Тестовый чат">«Тестовый чат»</b>'));
check('ask: the block names the chat its answers go to', page.html.includes('data-chat="Hub: cards"') && page.html.includes('<b class="ak-name" data-ak-name="Hub: cards">«Hub: cards»</b>'));
check('ask: questions sit above the details, proof is last', page.html.indexOf('class="ak-q"') < page.html.indexOf('<h2>Подробности') && page.html.indexOf('class="ak-proof"') > page.html.indexOf('<h2>Подробности'));
check('ask: recommended and confidence are shown', page.html.includes('data-rec') && page.html.includes('рекомендую') && page.html.includes('Уверенность: высокая'));
check('ask: an unproven line is marked and counted', page.html.includes('class="ak-un"') && page.html.includes('<span>Доказано: 1.</span> <span class="ak-un-n">Не доказано: 1.</span>'));
check('ask: the runtime is inlined on every page (the chat bar copy button needs it)', page.html.includes("'ak-dock'") && build(`${head}текст\n`).html.includes("'ak-dock'"));
// Review cases (2026-11-27): one chat in two blocks, text after the cards, proof headings and lists, odd image paths.
const two = build(`${head}${F}ask X\n${good}\n${F}\n\nсередина\n\n${F}ask X\n? Ещё?\n- А | а | вкус: x\n- Б | б\n${F}\n\nпосле карточек\n\n## Чем проверено\n\n- да.\n`);
check('ask: two blocks for one chat become one section numbered 1, 2', count(two.html, /class="ak-chat"/gu) === 1 && two.html.includes('data-n="2"') && !two.html.includes('в 2 чат'), two.errors.join(' | '));
check('ask: text after the cards stays below them when there is no other heading', two.html.indexOf('после карточек') > two.html.indexOf('class="ak-asks"'));
const acc = rawBuild(`${head}${F}ask Hub | dev2\n${good}\n${F}\n\n${F}ask Pulse\n${good}\n${F}\n\n${F}ask\n${good}\n${F}\n\n## Чем проверено\n\n- да.\n`, '.', { chat: 'Тестовый чат', account: 'dev', accountOf: (t) => (t === 'Pulse' ? 'main' : '') });
check('account: the chat line and each block name the account (given, looked up, or the page\'s own)', acc.html.includes('data-account="dev"') && acc.html.includes('Страницу сделал чат <b class="ak-name" data-ak-name="Тестовый чат">«Тестовый чат»</b><span class="ak-acct">аккаунт <b>dev</b>') && acc.html.includes('data-chat="Hub" data-account="dev2"') && acc.html.includes('data-chat="Pulse" data-account="main"') && acc.html.includes('data-chat="Тестовый чат" data-account="dev"'), acc.errors.join(' | '));
check('account: an unknown account shows no tag', build(askMd(good, ' Чужой')).html.includes('data-chat="Чужой" data-account=""'));
check('ask: Russian plural for chats', build(`${askMd(good, ' A')}\n${F}ask B\n${good}\n${F}\n`).html.includes('в 2 чатах'));
const nested = build(`${head}текст\n\n## Чем проверено\n\n- Тесты прошли\n  - e2e не проверено\n`);
check('proof: a nested unproven line marks the child, not its parent', nested.html.includes('<li class="ak-un" data-un="не доказано">e2e не проверено') && nested.html.includes('<li>Тесты прошли') && nested.html.includes('Не доказано: 1.'), nested.html.split('ak-proof"')[1]);
check('proof: "## Proof of concept" is not the proof section', /Чем проверено/u.test(rawBuild(`${head}## Proof of concept\n\n- x\n`, '.', { chat: 'x' }).errors.join(' ')));
check('proof: an empty proof section is refused', /has no list/u.test(rawBuild(`${head}## Чем проверено\n\nабзац.\n`, '.', { chat: 'x' }).errors.join(' ')));
check('proof: two proof sections are refused', /two "## Чем проверено"/u.test(rawBuild(`${head}## Чем проверено\n\n- а\n\n## Как проверено ещё\n\n- б\n`, '.', { chat: 'x' }).errors.join(' ')));
check('ask: a page without questions says nothing is needed', build(`${head}текст\n`).html.includes('От тебя ничего не нужно'));
check('ask: a fence without a name uses the page chat', build(askMd(good)).html.includes('data-chat="Тестовый чат"'));
check('ask: a taste call reads as one', build(askMd('? Какой?\n- А | одно | вкус: чат не советовал\n- Б | другое')).html.includes('Дело вкуса'));
const askCases: [string, () => BuildResult, RegExp][] = [
  ['no chat name anywhere', () => rawBuild(askMd(good), '.', {}), /must name the chat/u],
  ['no proof section', () => rawBuild(`${head}текст\n`, '.', { chat: 'x' }), /Чем проверено/u],
  ['one option only', () => build(askMd('? А?\n* Да | x | высокая: y')), /at least two options/u],
  ['two recommended', () => build(askMd('? А?\n* Да | x | высокая: y\n* Нет | z')), /one recommended/u],
  ['no confidence at all', () => build(askMd('? А?\n- Да | x\n- Нет | z')), /how sure/u],
  ['an option without what changes', () => build(askMd('? А?\n- Да | x | высокая: y\n- Нет')), /what changes/u],
  ['an unknown confidence word', () => build(askMd('? А?\n- Да | x | уверен: y\n- Нет | z')), /how sure/u],
  ['a line after the options', () => build(askMd('? А?\n- Да | x | высокая: y\n- Нет | z\nхвост')), /comes after its options/u],
  ['a box on a missing shot', () => build(askMd('? А?\n![до](nope.png#box=1,1,2,2)\n- Да | x | высокая: y\n- Нет | z')), /not found/u],
];
for (const [name, run, re] of askCases) {
  const e = run().errors.join(' | ');
  check(`ask error: ${name}`, re.test(e), e === '' ? '(no error)' : e);
}
const pngDir = mkdtempSync(join(tmpdir(), 'report-shot-'));
const png = Buffer.alloc(33);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
png.writeUInt32BE(10, 16);
png.writeUInt32BE(10, 20);
writeFileSync(join(pngDir, 's.png'), png);
const marked = build(askMd('? А?\n![до](s.png#box=1,1,5,5)\n- Да | x | высокая: y\n- Нет | z'), pngDir);
check('ask: a #box mark draws a dashed rounded box in image pixels of the PNG, 5 px outside the spot (clipped to the picture), no arrow', marked.html.includes('class="ak-mk"') && marked.html.includes('viewBox="0 0 10 10"') && marked.html.includes('class="bx" d="M5 0H5Q10 0 10 5') && marked.html.includes('data-box="0,0,10,10"') && count(marked.html, /<path class="h/gu) === 1, marked.errors.join(' | '));
check('ask: a PNG shot carries its size, so the page knows its box before it loads', marked.html.includes('width="10" height="10"'));
const dense = build(askMd('? А?\n![до](s.png#box=1,1,5,5&dpr=2)\n- Да | x | высокая: y\n- Нет | z'), pngDir).html;
check('density: #dpr=2 draws a 10x10 shot at 5x5, its marks still in its 10x10 pixels', dense.includes('<div class="ak-frame" style="width:5px"><img') && dense.includes('width="5" height="5"') && dense.includes('viewBox="0 0 10 10"'));
writeFileSync(join(pngDir, 'r@2x.png'), png);
check('density: "@2x" in the file name means 2x', build(askMd('? А?\n![до](r@2x.png)\n- Да | x | высокая: y\n- Нет | z'), pngDir).html.includes('width="5" height="5"'));
const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
writeFileSync(join(pngDir, 'p.png'), Buffer.concat([png.subarray(0, 8), u32(13), Buffer.from('IHDR'), u32(10), u32(10), Buffer.alloc(9), u32(9), Buffer.from('pHYs'), u32(5669), u32(5669), Buffer.from([1]), Buffer.alloc(4), Buffer.from('IDAT')]));
check('density: a pHYs of 144 dpi means 2x', build(askMd('? А?\n![до](p.png)\n- Да | x | высокая: y\n- Нет | z'), pngDir).html.includes('width="5" height="5"'));
check('density: a page picture takes its CSS size too', build(`${head}![снимок](r@2x.png)\n`, pngDir).html.includes('width="5" height="5" alt="снимок"'));
check('density: a dpr out of 1 to 4 is refused', /device pixel ratio/u.test(build(askMd('? А?\n![до](s.png#dpr=9)\n- Да | x | высокая: y\n- Нет | z'), pngDir).errors.join(' ')));
// Figma-style areas: a padding and a gap, hatched, their size written inside (the label, or the thickness in CSS px).
const areas = build(askMd('? А?\n![до](s.png#pad=0,0,10,4&gap=2,6,8,10:8 px)\n- Да | x | высокая: y\n- Нет | z'), pngDir);
check('marks: pad= draws a hatched area sized in percent with its thickness, gap= with its own label', areas.errors.length === 0 && areas.html.includes('<i class="ak-pad mk-out" style="left:0.00%;top:0.00%;width:100.00%;height:40.00%"><b>4 px</b></i>') && areas.html.includes('<i class="ak-gap mk-out" style="left:20.00%;top:60.00%;width:60.00%;height:40.00%"><b>8 px</b></i>'), areas.errors.join(' | '));
check('marks: a pad on a 2x shot says its size in CSS pixels', build(askMd('? А?\n![до](s.png#pad=0,0,10,4&dpr=2)\n- Да | x | высокая: y\n- Нет | z'), pngDir).html.includes('<b>2 px</b>'));
check('marks: a pad outside the image is refused', /#pad= and #gap=/u.test(build(askMd('? А?\n![до](s.png#pad=0,0,20,4)\n- Да | x | высокая: y\n- Нет | z'), pngDir).errors.join(' ')));
const twice = build(askMd('? А?\n![Было](s.png#box=1,1,5,5:полоса)\n* Оставить так | x | высокая: y\n  ![Стало](s.png#box=1,1,5,5:полоса)\n- Вернуть как было | z'), pngDir);
check('marks: a pair with the same labels on both shots shows the chips once, in one row under both halves', count(twice.html, /<li data-short="полоса">/gu) === 1 && twice.html.includes('<ol class="dv-notes dv-shared"><li data-short="полоса">'));
check('ask: a box outside the image is refused', /inside 10x10/u.test(build(askMd('? А?\n![до](s.png#box=1,1,50,5)\n- Да | x | высокая: y\n- Нет | z'), pngDir).errors.join(' ')));
const ruled = build(askMd('? А?\n![до](s.png#box=1,2,6,8:текст 16 px&dim=8,3,8,7:16 px)\n- Да | x | высокая: y\n- Нет | z'), pngDir);
check('ask: a box label becomes pin 1 on the box corner and chip 1 under the shot; a ruler keeps its text label and level lines', ruled.errors.length === 0 && ruled.html.includes('<span class="mk-pin" data-b="0" style="left:100.00%;top:0.00%">1</span>') && ruled.html.includes('<li title="текст 16 px"><b>1</b>текст 16 px</li>') && ruled.html.includes('ak-lab ak-lab-v') && ruled.html.includes('class="lv" d="M1 3H8M1 7H8"'), ruled.errors.join(' | '));

// The halves (compare.js): a report of done work, a choice between variants, one shot alone, the old before/after pair.
// The page's own markup, without the inlined CSS and runtimes (they name the same classes).
const markup = (r: BuildResult): BuildResult => ({ ...r, html: r.html.slice(r.html.indexOf('<body'), r.html.indexOf('<script>')) });
const halves = (body: string): BuildResult => markup(build(askMd(body), pngDir));
const slice = (html: string, from: string, to: string): string => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
const done = halves('? Календарь без пустой полосы\n![Было](s.png#box=1,1,5,5:полоса)\n* Оставить так | Остаётся как стало | высокая: снимки до и после\n  ![Стало](s.png)\n- Вернуть как было | Правка откатится');
const dv = slice(done.html, '<div class="dv" data-dv>', '<div class="ak-opts">');
check('halves: a before shot and an after option make "now" and "A", each picking its option', done.errors.length === 0 && dv.includes('<section class="dv-opt" data-dv-opt="now" data-title="Было" data-ak="Вернуть как было" data-pick="Вернуть как было"') && dv.includes('<section class="dv-opt" data-dv-opt="A" data-title="Стало" data-ak="Оставить так" data-pick="Оставить так"'), done.errors.join(' | ') + dv.slice(0, 300));
check('halves: a before/after pair shows no option line, no confidence and no «рекомендую» for keeping it; both stay on hover', !dv.includes('class="dv-line"') && !dv.includes('class="dv-sure') && !dv.includes('data-rec=') && dv.includes('data-hint="Остаётся как стало · Уверенность: высокая: снимки до и после"') && dv.includes('<li data-short="полоса">полоса</li>') && done.html.includes('<div class="ak-opt" data-v="Оставить так" data-rec>'), dv.slice(0, 600));
check('halves: a pair says «рекомендую» only when the chat recommends going back', halves('? А?\n![Было](s.png)\n- Оставить так | x | высокая: y\n  ![Стало](s.png)\n* Вернуть как было | z').html.includes('data-dv-opt="now" data-title="Было" data-ak="Вернуть как было" data-pick="Вернуть как было" data-hint="z" data-rec="рекомендую"'));
check('halves: no shot is printed twice (the options lose theirs to the halves)', count(done.html, /class="ak-shot"/gu) === 2);
const variants = halves('? Какая карточка?\n![Сейчас](s.png)\n- Компактная | меньше | вкус: x\n  ![A](s.png)\n- Сначала название | крупнее\n  ![B](s.png)\n- Оставить | как сейчас\n- Переделать | по комментарию');
check('halves: two variants and "now" make three screens; "now" is kept by the first option without a shot; a lone-letter caption gives way to the option name', count(variants.html, /class="dv-opt"/gu) === 3 && variants.html.includes('data-dv-opt="B" data-title="Сначала название" data-ak="Сначала название"') && variants.html.includes('data-dv-opt="now" data-title="Сейчас" data-ak="Оставить"') && !variants.html.includes('data-ak="Переделать"'), variants.errors.join(' | '));
const lone = halves('? Блок 3. Поиск\n![правка сделана до снимка](-)\n* Оставить так | Остаётся | средняя: снимка «до» нет\n  ![Стало](s.png)\n- Вернуть как было | Откатится');
check('halves: one shot alone is one screen with a visible "no before" line and its reason', lone.errors.length === 0 && count(lone.html, /class="dv-opt"/gu) === 1 && lone.html.includes('<p class="dv-nobefore">Снимка «как было» нет: правка сделана до снимка</p>'), lone.errors.join(' | '));
check('halves: one shot with no stated reason still says the before is missing', halves('? А?\n* Оставить так | x | высокая: y\n  ![Стало](s.png)\n- Вернуть | z').html.includes('<p class="dv-nobefore">Снимка «как было» нет</p>'));
const pair = halves('? Блок 1\n![Как было](s.png) ![Как стало](s.png)\n* Принять | Остаётся как стало | высокая: y\n- Переделать | по комментарию');
check('halves: two question shots are before and after, the first option keeps the after, the other one picks the before (no «Для сравнения»)', pair.html.includes('data-dv-opt="now" data-title="Как было" data-ak="Переделать"') && pair.html.includes('data-dv-opt="A" data-title="Как стало" data-ak="Принять"'), pair.errors.join(' | '));
const still = halves('? А?\n![Сейчас](s.png)\n- Да | x | высокая: y\n- Нет | z');
check('halves: a question with only its own shot has nothing to compare: the shot, then the option cards', !still.html.includes('data-dv') && still.html.includes('class="ak-shots"') && still.html.includes('class="ak-opt"'));
check('halves: a file path in a question is a note (the owner reads what changed, not where)', halves('? А?\nФайлы: `frontend/src/ui/DatePicker.vue`.\n- Да | x | высокая: y\n- Нет | z').notes.some((x) => /file path/u.test(x)));

// Free content: a sandboxed live HTML frame and a video, both embedded.
const live = build(`${head}\`\`\`html height=300\n<canvas id=c></canvas><script>c.width=9</script>\n\`\`\`\n\n\`\`\`html\n<p>auto</p>\n\`\`\`\n`);
check('html: a frame that runs scripts but not as the page, fixed height from height=', live.errors.length === 0 && live.html.includes('<iframe sandbox="allow-scripts" title="html" style="height:18.75rem" srcdoc="') && live.html.includes('&lt;canvas id=c&gt;'), live.errors.join(' | '));
check('html: without height= the frame reports its own and the page listens', live.html.includes('data-auto') && live.html.includes('rpH:document.body.scrollHeight') && live.html.includes("addEventListener('message'"));
check('html: an empty block is refused', /empty ```html/u.test(errs(`${head}\`\`\`html\n\n\`\`\`\n`)));
writeFileSync(join(pngDir, 'clip.webm'), Buffer.from('1a45dfa3', 'hex'));
const film = build(`${head}![Как работает](clip.webm)\n`, pngDir);
check('video: a .webm or .mp4 line is an embedded, muted, looping video with controls', film.errors.length === 0 && film.html.includes('<figure class="rp-video"><video controls muted loop playsinline preload="metadata" src="data:video/webm;base64,'), film.errors.join(' | '));
check('video: a video shot in a question is a screen; a mark on it is refused', halves('? А?\n- Да | x | высокая: y\n  ![клип](clip.webm)\n- Нет | z').html.includes('class="ak-frame ak-vid"><video') && /needs a PNG/u.test(halves('? А?\n![клип](clip.webm#box=1,1,2,2)\n- Да | x | высокая: y\n- Нет | z').errors.join(' ')));
const shell = build(askMd('? Календарь\n![Было](s.png)\n* Оставить так | x | высокая: y\n  ![Стало](s.png)\n- Вернуть как было | z'), pngDir).html;
check('shell: dark only, one top bar, compare.js inlined before ask.js, the proof folded with its count', shell.includes('<html lang="ru" class="dark dv-on rp">') && shell.includes('<header class="mk-top"></header>') && shell.indexOf('const PARTS') > 0 && shell.indexOf('const PARTS') < shell.indexOf("'ak-dock'") && /<details class="dv-proof"><summary>Чем проверено · <span>Доказано: 1\.<\/span> <span class="ak-un-n">Не доказано: 1\.<\/span><\/summary>/u.test(shell));
check('shell: one block on the page has no header, no intro and no "needed from you" box above the cards', shell.includes('class="ak-chat-h ak-quiet"') && !markup(build(askMd(`Интро блока.\n${good}`, ' Другой'))).html.includes('<p class="ak-intro">') && !markup(build(askMd(good, ' Другой'))).html.includes('class="ak-sum"'));
const twoChats = markup(build(`${askMd(good, ' A')}\n${F}ask B\nИнтро B.\n${good}\n${F}\n`));
check('shell: several blocks keep a slim header and intro each, and the "needed from you" box', !twoChats.html.includes('ak-quiet') && twoChats.html.includes('<p class="ak-intro">Интро B.</p>') && twoChats.html.includes('class="ak-sum"'));
check('shell: the one block\'s intro goes to the bottom, above the chat line', markup(build(askMd(`Интро блока.\n${good}`))).html.includes('<p class="rp-intro">Интро блока.</p><div class="ak-chatbar">'));
check('ask: a horizontal ruler without a box renders', build(askMd('? А?\n![до](s.png#dim=1,5,9,5:8 px)\n- Да | x | высокая: y\n- Нет | z'), pngDir).html.includes('ak-lab ak-lab-h'));
const markCases: [string, string, RegExp][] = [['a ruler without its size', 'dim=8,3,8,7', /says its size/u], ['a slanted ruler', 'dim=1,1,5,5:4 px', /x1=x2/u], ['a ruler outside the image', 'dim=8,3,8,70:4 px', /inside 10x10/u], ['an unknown mark', 'arrow=1,1,2,2', /unknown mark/u]];
for (const [n, frag, re] of markCases) {
  const e = build(askMd(`? А?\n![до](s.png#${frag})\n- Да | x | высокая: y\n- Нет | z`), pngDir).errors.join(' | ');
  check(`ask error: ${n}`, re.test(e), e === '' ? '(no error)' : e);
}
writeFileSync(join(pngDir, 'Screenshot 1 (2).png'), png);
const spaced = build(askMd('? А?\n![до](Screenshot 1 (2).png "t") ![после](Screenshot%201%20(2).png)\n- Да | x | высокая: y\n- Нет | z'), pngDir);
check('ask: a shot path with spaces, parentheses, %20 or a "title" embeds', count(spaced.html, /class="ak-shot"/gu) === 2 && !spaced.html.includes('!['), spaced.errors.join(' | '));
rmSync(pngDir, { recursive: true, force: true });

// check.mts: the judging is pure; the browser part runs it on built pages (SKILL.md section 3).
const { judge, moved, toFacts } = await import('./check.mts');
const clean = toFacts({ scroll: [1440, 1440], bar: { height: 64, lines: 1, overlap: false }, glyphs: [{ what: 'pin', dx: 0.3, dy: -0.4 }], badges: [{ what: 'rec', dy: 0.2 }], overlaps: [], marks: [{ what: 'm1', off: 0.8 }], twicePins: 0 });
check('check: a page within half a pixel everywhere passes', judge(clean).length === 0, judge(clean).join(' | '));
const dirty = toFacts({ scroll: [1460, 1440], bar: { height: 80, lines: 2, overlap: true }, glyphs: [{ what: 'pin', dx: 0, dy: 1.5 }], badges: [{ what: 'rec', dy: -4.25 }], overlaps: [{ what: 'a / b', area: 30 }], marks: [{ what: 'm7', off: 25 }], twicePins: 21, frameTabs: 65 });
check('check: scroll, a wrapped bar, an off-centre glyph, a crooked badge, text over text, a stray mark, doubled pins and Tab stops inside frames all fail', judge(dirty).length === 9, judge(dirty).join(' | '));
check('check: a box that moves past half a pixel is reported, one within it is not', moved({ a: [0, 0, 10, 10], b: [5, 5, 1, 1] }, { a: [0, 0.4, 10, 10], b: [5, 6, 1, 1] }).length === 1 && moved({ a: [1, 1, 1, 1] }, {}).some((x) => x.includes('gone')));
const limits = toFacts({ scroll: [1, 1], limits: [{ what: 'pin on words', v: 30, max: 4 }, { what: 'edge', v: 0.01, max: 0.04 }], flags: ['a dead control'] });
check('check: a measure over its limit and a flagged defect fail, one within its limit does not', judge(limits).length === 2, judge(limits).join(' | '));
check('check: odd input from the page reads as empty, never throws', toFacts(null).glyphs.length === 0 && toFacts({ glyphs: [3, { what: 'x' }] }).glyphs.length === 1);

// The command line: a JSON input from the old skill gets one clear message; a good input writes the file.
const dir = mkdtempSync(join(tmpdir(), 'report-selftest-'));
const script = fileURLToPath(new URL('report.mts', import.meta.url));
writeFileSync(join(dir, 'old.json'), '{}');
const old = spawnSync(process.execPath, [script, join(dir, 'old.json'), join(dir, 'o.html'), '--chat', 'x'], { encoding: 'utf8' });
check('an old JSON input is refused with a pointer to SKILL.md', old.status === 1 && /SKILL\.md/u.test(old.stderr), old.stderr);
writeFileSync(join(dir, 'a.md'), example);
const ok = spawnSync(process.execPath, [script, join(dir, 'a.md'), join(dir, 'a.html'), '--chat', 'Тест'], { encoding: 'utf8' });
check('the command writes the page', ok.status === 0 && readFileSync(join(dir, 'a.html'), 'utf8').startsWith('<!doctype html>'), ok.stderr);
const colon = spawnSync(process.execPath, [script, join(dir, 'a.md'), join(dir, 'Stedi: проверка?.html'), '--chat', 'Тест'], { encoding: 'utf8' });
check('a colon or ? in the file name becomes a dash', colon.status === 0 && existsSync(join(dir, 'Stedi - проверка.html')), colon.stdout + colon.stderr);
const noChat = spawnSync(process.execPath, [script, join(dir, 'a.md'), join(dir, 'b.html')], { encoding: 'utf8' });
check('the command without --chat writes nothing and says why', noChat.status === 1 && noChat.stderr.includes('--chat') && !existsSync(join(dir, 'b.html')), noChat.stderr);
rmSync(dir, { recursive: true, force: true });

// In a browser, when Playwright is at hand (where check.mts looks): the top bar count keeps one width from 0 to all
// answered on a 12-question page, and a «рекомендую» mark in a three-option card sits beside its title, never on it.
interface Pg { goto(u: string): Promise<unknown>; evaluate(e: string): Promise<unknown>; waitForTimeout(ms: number): Promise<void>; close(): Promise<void>; setViewportSize(s: { width: number; height: number }): Promise<void>; keyboard: { press(k: string): Promise<void> } }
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
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const field = (r: unknown, k: string): unknown => (isObj(r) ? r[k] : undefined);
const chromium = chromiumOf();
if (chromium === null) console.log('skip the browser cases: Playwright not found (run from a project that has it, or set REPORT_PLAYWRIGHT)');
else {
  // Playwright's own browser, else the newest Chromium in its cache (a Playwright newer than its download).
  const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
  const cached = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
  const browser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ headless: true, ...(cached === undefined ? {} : { executablePath: cached }) }));
  const qs = Array.from({ length: 12 }, (_, i) => `? Вопрос ${i + 1}: может ли автоматика вернуть кейс?\n* Только человек | Никакая автоматика не выводит кейс. | высокая: прочитал код\n- Оставить | Как сейчас.\n- Как Canceled | Конечный для всех.`).join('\n');
  const bdir = mkdtempSync(join(tmpdir(), 'report-selftest-b-'));
  const file = join(bdir, 'p.html');
  writeFileSync(file, build(askMd(qs)).html);
  const probe = `(async () => {
    const msg = document.querySelector('.mk-top .ak-msg'), widths = [msg.getBoundingClientRect().width], over = [];
    for (const o of document.querySelectorAll('.ak-q .ak-opts > .ak-opt:first-child')) { o.click(); await new Promise((r) => requestAnimationFrame(r)); widths.push(msg.getBoundingClientRect().width); }
    for (const b of document.querySelectorAll('.ak-opt-h > .ak-rec')) {
      const a = b.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(b.parentElement.querySelector(':scope > b'));
      const lines = [...r.getClientRects()], cy = a.top + a.height / 2;
      if (lines.some((t) => Math.min(a.right, t.right) > Math.max(a.left, t.left) && Math.min(a.bottom, t.bottom) > Math.max(a.top, t.top)) || !lines.some((t) => cy > t.top && cy < t.bottom)) over.push(b.parentElement.textContent);
    }
    return JSON.stringify({ widths, text: msg.textContent, over, marks: document.querySelectorAll('.ak-opt-h > .ak-rec').length });
  })()`;
  try {
    for (const [w, h] of [[1920, 1000], [1440, 900], [1280, 800]] as const) {
      const p = await browser.newPage({ viewport: { width: w, height: h } });
      await p.goto(pathToFileURL(file).href);
      await p.waitForTimeout(1500);
      const r: unknown = JSON.parse(String(await p.evaluate(probe)));
      const ws = field(r, 'widths');
      const widths = Array.isArray(ws) ? ws.map(Number) : [];
      const over = field(r, 'over');
      check(`browser ${w}: the answered count keeps one width from 0 to 12 of 12`, widths.length === 13 && Math.max(...widths) - Math.min(...widths) < 0.5, JSON.stringify(r));
      check(`browser ${w}: every «рекомендую» mark sits on a line of its title and on none of its words`, field(r, 'marks') === 12 && Array.isArray(over) && over.length === 0, JSON.stringify(r));
      await p.close();
    }
  } finally {
    await browser.close();
    rmSync(bdir, { recursive: true, force: true });
  }
}

// Round 7 (owner, 2026-12-03): charts from data, swipe by default, moving halves on one clock, motion shown as motion.
const { chartSvg } = await import('./report.mts');
const { judgeMedia, MEDIA_PROBE, toMedia, describedPairAnswers } = await import('./check.mts');
// Owner, 2026-12-03 («Да, правь check.mts»): only a before/after question's copied answer must drop its option's words.
const mixed = 'Head\n1. Календарь — Оставить так\n2. Письма пачкой — Один вопрос (Перед запуском пачка спрашивает один раз)';
check('copy check: a text question keeps its words beside a pair that dropped them', describedPairAnswers(mixed, ['1']).length === 0);
check('copy check: a pair answer that still carries its words is caught', describedPairAnswers('1. Календарь — Оставить так (Остаётся как стало)', ['1']).length === 1);
const line = chartSvg({ kind: 'line', x: 'мс', y: 'px', invert: true, series: [{ name: 'Было', points: [[0, 120], [600, 120], [610, null], [620, 430]] }, { name: 'Стало', points: [[0, 430], [2000, 430]] }] });
check('chart: a line chart draws one path per series, a gap splits a path, both names in the legend', 'svg' in line && count(line.svg, /class="rp-s rp-s\d"/gu) === 2 && count(line.svg, /M[\d.]+ [\d.]+/gu) >= 4 && line.svg.includes('>Было<') && line.svg.includes('>Стало<'), JSON.stringify(line).slice(0, 300));
const grouped = chartSvg({ kind: 'bars', unit: 'мс', series: ['Было', 'Стало'], rows: [{ label: 'Первый кадр', values: [1200, 600] }] });
check('chart: grouped bars scale to the largest value and say their unit', 'svg' in grouped && grouped.svg.includes('width="430.0"') && grouped.svg.includes('width="215.0"') && grouped.svg.includes('1 200 мс'), JSON.stringify(grouped).slice(0, 300));
check('chart: a wrong shape says what is wrong', ['error' in chartSvg({ kind: 'pie' }), 'error' in chartSvg({ kind: 'line', series: [] }), 'error' in chartSvg({ kind: 'bars', series: ['a'], rows: [{ label: 'x', values: [-1] }] })].every(Boolean));
const cdir = mkdtempSync(join(tmpdir(), 'report-selftest-c-'));
writeFileSync(join(cdir, 'y.chart.json'), JSON.stringify({ kind: 'line', series: [{ name: 'Было', points: [[0, 1], [1, 2]] }] }));
writeFileSync(join(cdir, 'bad.chart.json'), '{nope');
writeFileSync(join(cdir, 'clip.webm'), 'not a real clip');
const inBlock = build(askMd('? Шапка не прыгает\n![Было](clip.webm)\n![Где кнопка](y.chart.json)\n* Оставить так | x | высокая: y\n  ![Стало](clip.webm)\n- Вернуть как было | z'), cdir);
check('chart: a chart shot in a question is no half: it sits in the block under the halves', /<div class="dv" data-dv>[\s\S]*<figure class="dv-chart rp-chartfig"><figcaption>Где кнопка<\/figcaption><svg class="rp-chart"/u.test(inBlock.html) && count(inBlock.html, /<section class="dv-opt" data-dv-opt="[^"]*" data-title=/gu) === 2, inBlock.errors.join(' | '));
writeFileSync(join(cdir, 'px.chart.json'), JSON.stringify({ kind: 'line', x: 'мс', y: 'px', series: [{ name: 'Было', points: [[0, 1], [1, 2]] }] }));
// Owner, 2026-12-09: «зачем показывать разницу в пикселях графиком? ... Лучше показать на примере гифкой».
check('chart: a chart in screen pixels is an error that sends to a clip', /screen pixels; a move is shown as a clip/u.test(build(`${head}![Где кнопка](px.chart.json)\n`, cdir).errors.join(' ')));
check('chart: a chart on its own line is a figure; bad JSON is an error', build(`${head}![Где кнопка](y.chart.json)\n`, cdir).html.includes('<figure class="rp-chartfig">') && /not JSON/u.test(build(`${head}![x](bad.chart.json)\n`, cdir).errors.join(' ')));
const media = (o: Partial<{ text: string; stills: number; moving: number; modes: boolean; swiping: boolean }>): string[] => judgeMedia(toMedia([{ n: 1, text: '', stills: 0, moving: 0, modes: false, swiping: false, ...o }]));
check('media check: a block about a skeleton with only stills fails; with a video, or with no motion words, it passes', media({ text: 'Скелетон при загрузке', stills: 2 }).length === 1 && media({ text: 'Скелетон при загрузке', stills: 2, moving: 2 }).length === 0 && media({ text: 'Отступ 12 px', stills: 2 }).length === 0 && media({ text: 'header jumps while loading', stills: 1 }).length === 1);
check('media check: «скачать» is no motion word; a pair that opens side by side fails', media({ text: 'Кнопка «Скачать отчёт»', stills: 2 }).length === 0 && media({ modes: true, swiping: false }).some((x) => /opens side by side/u.test(x)) && media({ modes: true, swiping: true }).length === 0);

// In a browser, with ffmpeg at hand: video halves at 1920, 1440 and 1280 open in swipe, play in sync, keep playing while the
// line is dragged, pause and seek together, open large with both; GIF halves draw their frames; the media check fires on a
// stills-only motion block; then the whole check.mts passes on the video page.
const { findFfmpeg } = await import('./record.mts');
const ff = findFfmpeg();
if (chromium === null || ff === null) console.log(`skip the moving-halves browser cases: ${chromium === null ? 'Playwright' : 'ffmpeg'} not found`);
else {
  const mk = (args: string[]): boolean => spawnSync(ff, ['-loglevel', 'error', '-y', ...args], { encoding: 'utf8' }).status === 0;
  const made = mk(['-f', 'lavfi', '-i', 'testsrc=size=640x400:rate=25:duration=3', '-pix_fmt', 'yuv420p', '-g', '12', join(cdir, 'a.mp4')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=640x400:rate=25:duration=3', '-pix_fmt', 'yuv420p', '-g', '12', join(cdir, 'b.mp4')]) && mk(['-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=2', join(cdir, 'a.gif')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=320x200:rate=10:duration=2', join(cdir, 'b.gif')]) && mk(['-f', 'lavfi', '-i', 'color=c=gray:size=640x400', '-frames:v', '1', join(cdir, 's.png')]);
  check('moving halves: ffmpeg made the test clips', made);
  const pageAt = (body: string, name: string): string => {
    writeFileSync(join(cdir, name), build(askMd(body), cdir).html);
    return pathToFileURL(join(cdir, name)).href;
  };
  const vidUrl = pageAt('? Шапка больше не прыгает при загрузке\n![Было](a.mp4)\n![Где кнопка](y.chart.json)\n* Оставить так | Стоит на месте. | высокая: запись\n  ![Стало](b.mp4)\n- Вернуть как было | Прыгает.', 'v.html');
  const gifUrl = pageAt('? Анимация\n![Было](a.gif)\n* Оставить так | Так. | высокая: видно\n  ![Стало](b.gif)\n- Вернуть как было | Назад.', 'g.html');
  const stillUrl = pageAt('? Скелетон при загрузке\n![Было](s.png)\n* Оставить так | Так. | высокая: видно\n  ![Стало](s.png)\n- Вернуть как было | Назад.', 's.html');
  // The clock's view of the first block: the videos and animated frames on show, the swipe line, the zoom's clips.
  const state = `(() => { const d = document.querySelector('[data-dv]'); const id = d.dataset.dvC; const on = (e) => e.checkVisibility({ visibilityProperty: true });
    const v = [...document.querySelectorAll('video[data-dv-c="' + id + '"]')].filter(on); const c = [...document.querySelectorAll('canvas.dv-anim[data-dv-c="' + id + '"]')].filter(on);
    const sw = d.querySelector('.dv-sw-in'); const r = sw ? sw.getBoundingClientRect() : null;
    return JSON.stringify({ swiping: d.classList.contains('dv-swiping'), t: v.filter((x) => !x.closest('.ak-zoom')).map((x) => x.currentTime), paused: v.map((x) => x.paused ? 1 : 0), inSwipe: v.filter((x) => x.closest('.dv-sw-in')).length, drawn: c.filter((x) => x.width === 320).length, x: sw ? parseFloat(sw.style.getPropertyValue('--x')) : -1, rect: r ? [r.left, r.top, r.width, r.height] : [], zoom: v.filter((x) => x.closest('.ak-zoom')).map((x) => x.currentTime), bar: !!document.querySelector('.dv-play .dv-pp') }); })()`;
  const nums = (r: unknown, k: string): number[] => { const v = field(r, k); return Array.isArray(v) ? v.map(Number) : []; };
  const spread = (t: number[]): number => (t.length < 2 ? 99 : Math.max(...t) - Math.min(...t));
  const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
  const exe = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
  const mbrowser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ headless: true, ...(exe === undefined ? {} : { executablePath: exe }) }));
  // Playwright's mouse, read without widening the page type above.
  interface Mouse { move(x: number, y: number): Promise<unknown>; down(): Promise<unknown>; up(): Promise<unknown> }
  const isMouse = (m: unknown): m is Mouse => typeof m === 'object' && m !== null && 'move' in m && 'down' in m && 'up' in m && typeof m.move === 'function' && typeof m.down === 'function' && typeof m.up === 'function';
  /** Drags the swipe line from the middle to 20 % while the clips play: it moves, they keep playing, still in sync. */
  const dragWhilePlaying = async (mouse: Mouse, rect: number[], read: () => Promise<unknown>, pause: () => Promise<void>, w: number): Promise<void> => {
    const [x = 0, y = 0, rw = 0, rh = 0] = rect;
    await mouse.move(x + rw * 0.5, y + rh / 2);
    await mouse.down();
    for (let k = 1; k <= 6; k++) await mouse.move(x + rw * (0.5 - (0.3 * k) / 6), y + rh / 2);
    const mid = await read();
    await mouse.up();
    await pause();
    const e = await read();
    check(`moving ${w}: the swipe line drags while they play, and they keep playing in sync`, Math.abs(Number(field(e, 'x')) - 20) <= 3 && nums(mid, 'paused').every((q) => q === 0) && spread(nums(e, 't')) <= 0.15, JSON.stringify([mid, e]));
  };
  try {
    for (const [w, h] of made ? ([[1920, 1000], [1440, 900], [1280, 800]] as const) : []) {
      const p = await mbrowser.newPage({ viewport: { width: w, height: h } });
      const read = async (): Promise<unknown> => JSON.parse(String(await p.evaluate(state)));
      await p.goto(vidUrl);
      await p.waitForTimeout(1500);
      const a = await read();
      await p.waitForTimeout(600);
      const b = await read();
      check(`moving ${w}: a video pair opens in swipe with its play bar, both clips in the swipe`, field(a, 'swiping') === true && field(a, 'bar') === true && field(a, 'inSwipe') === 2, JSON.stringify(a));
      check(`moving ${w}: both halves play and stay within 0.15 s of each other`, nums(b, 't').length === 2 && nums(b, 't').every((t, i) => t !== nums(a, 't')[i]) && spread(nums(b, 't')) <= 0.15, JSON.stringify([a, b]));
      const mouse: unknown = Reflect.get(p, 'mouse');
      if (isMouse(mouse)) await dragWhilePlaying(mouse, nums(b, 'rect'), read, async () => { await p.waitForTimeout(300); }, w);
      else check(`moving ${w}: Playwright gives the page a mouse`, false);
      await p.evaluate('document.querySelector(".dv-play .dv-pp").click()');
      await p.waitForTimeout(400);
      const s1 = await read();
      await p.waitForTimeout(400);
      const s2 = await read();
      check(`moving ${w}: one pause stops both halves`, nums(s2, 'paused').every((q) => q === 1) && JSON.stringify(nums(s1, 't')) === JSON.stringify(nums(s2, 't')), JSON.stringify([s1, s2]));
      await p.evaluate('(() => { const s = document.querySelector(".dv-play .dv-scrub"); s.value = "500"; s.dispatchEvent(new Event("input", { bubbles: true })); })()');
      await p.waitForTimeout(400);
      const s3 = await read();
      check(`moving ${w}: the scrubber puts both halves on the same moment`, nums(s3, 't').length === 2 && nums(s3, 't').every((t) => Math.abs(t - 1.5) < 0.1), JSON.stringify(s3));
      await p.evaluate('document.querySelector(".dv-play .dv-pp").click()');
      await p.evaluate('(() => { const s = document.querySelector(".dv-sw-in"); s.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 })); s.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1 })); })()');
      await p.waitForTimeout(900);
      const z = await read();
      check(`moving ${w}: the pair opened large keeps both clips, playing together`, nums(z, 'zoom').length === 2 && spread(nums(z, 'zoom')) <= 0.15 && nums(z, 'zoom').every((t) => t > 0), JSON.stringify(z));
      const media0 = toMedia(JSON.parse(String(await p.evaluate(MEDIA_PROBE))));
      check(`moving ${w}: the media check passes a motion block shown as video`, judgeMedia(media0).length === 0, JSON.stringify(media0));
      await p.goto(gifUrl);
      await p.waitForTimeout(1800);
      const g = await read();
      check(`moving ${w}: a GIF pair opens in swipe and both halves draw their frames on the clock`, field(g, 'swiping') === true && Number(field(g, 'drawn')) === 2 && field(g, 'bar') === true, JSON.stringify(g));
      await p.goto(stillUrl);
      await p.waitForTimeout(1200);
      const media1 = toMedia(JSON.parse(String(await p.evaluate(MEDIA_PROBE))));
      check(`moving ${w}: the media check fires on a skeleton block shown as stills`, judgeMedia(media1).some((m) => /only still pictures/u.test(m)), JSON.stringify(media1));
      await p.close();
    }
  } finally {
    await mbrowser.close();
  }
  if (made) {
    const ck = spawnSync(process.execPath, [fileURLToPath(new URL('check.mts', import.meta.url)), join(cdir, 'v.html')], { encoding: 'utf8', timeout: 900000 });
    check('moving: check.mts passes the video page at 1920, 1440 and 1280', ck.status === 0 && ck.stdout.includes('all checks passed'), ck.stdout.slice(-1500) + ck.stderr.slice(-500));
  }
}
rmSync(cdir, { recursive: true, force: true });

// Round 8 (owner, 2026-12-03: «должно быть одним тейком»): every medium of one question in its one block, "~" views.
const { judgeSplit, SPLIT_PROBE, toSplit } = await import('./check.mts');
const kdir = mkdtempSync(join(tmpdir(), 'report-selftest-k-'));
writeFileSync(join(kdir, 'y.chart.json'), JSON.stringify({ kind: 'line', x: 'мс', y: 'запросов', series: [{ name: 'Было', points: [[0, 1240], [3800, 1240], [3810, 979], [6000, 979]] }, { name: 'Стало', points: [[0, 979], [6000, 979]] }] }));
writeFileSync(join(kdir, 'bars.chart.json'), JSON.stringify({ kind: 'bars', unit: 'мс', series: ['Было', 'Стало'], rows: [{ label: 'Первый кадр', values: [1200, 800] }, { label: 'Готово', values: [3400, 2100] }] }));
// The scene tries to reach the page and the network, then says what it got (the page cannot read it otherwise).
writeFileSync(join(kdir, 'scene.html'), '<canvas id="c" width="640" height="400"></canvas><script>let hacked="no",csp="none";document.addEventListener("securitypolicyviolation",()=>{csp="hit"});try{parent.document.title="HACKED";hacked="yes"}catch(e){}const g=document.getElementById("c").getContext("2d");let t=0;(function f(){t+=.04;g.fillStyle="#0a0e13";g.fillRect(0,0,640,400);g.fillStyle="#00daf6";g.fillRect(300+Math.cos(t)*200,180+Math.sin(t)*120,40,40);requestAnimationFrame(f)})();fetch("https://example.com/",{mode:"no-cors"}).then(()=>"net",()=>"blocked").then((net)=>setTimeout(()=>parent.postMessage({sceneProbe:{hacked,net,csp}},"*"),400))</script>');
const viewsMd = askMd('? Шапка не прыгает при загрузке\nЧто изменилось, одной строкой.\n~ Загрузка, видео\n![Было](a.mp4) ![Стало](b.mp4)\n![Где кнопка](y.chart.json)\n~ Кадр в середине\nРамка показывает место.\n![Было](s1.png#box=10,10,200,100:тут) ![Стало](s2.png#box=10,10,200,100:тут)\n~ Анимация гифкой\n![Было](a.gif) ![Стало](b.gif)\n~ Положение по времени\n![Где кнопка](y.chart.json)\n~ Сцена рядом со снимком\n![Снимок](s1.png) ![Сцена](scene.html#w=640&h=400)\n* Оставить так | Стоит на месте. | высокая: запись\n- Вернуть как было | Прыгает.\n? Живой макет\n![Было](s1.png)\n* Оставить так | Так. | высокая: видно\n  ![Стало](s2.png)\n- Вернуть как было | Назад.\n? Отступ и числа\n![Было](s1.png)\n![Время до готовности](bars.chart.json)\n* Оставить так | Быстрее. | высокая: замер\n  ![Стало](s2.png)\n- Вернуть как было | Медленнее.');
const vb = build(viewsMd, kdir);
check('views: a question of five "~" views is one block: five pairs or screens, numbered, one set of picks under the last', count(vb.html, /<section class="dv-view">/gu) === 5 && count(vb.html, /data-dv data-dv-nopick>/gu) === 4 && vb.html.includes('<span class="dv-vn">5/5</span>') && vb.html.includes('<p class="dv-vc">Рамка показывает место.</p>'), vb.errors.join(' | '));
check('views: a scene is a sandboxed frame with no origin and no network (CSP), sized from its #w and #h', vb.html.includes('<iframe sandbox="allow-scripts" title="Сцена" width="640" height="400" srcdoc="') && vb.html.includes('Content-Security-Policy') && vb.html.includes('default-src'), vb.errors.join(' | '));
check('views: a shot on the question or an option beside "~" views is an error; an empty view is an error', /every shot goes under a view/u.test(build(askMd('? А?\n![x](s1.png)\n~ Вид\n![Было](s1.png) ![Стало](s2.png)\n* Да | x | высокая: y\n- Нет | z'), kdir).errors.join(' ')) && /nothing to show/u.test(build(askMd('? А?\n~ Пусто\n* Да | x | высокая: y\n- Нет | z'), kdir).errors.join(' ')));
// Round 11 (owner, 2026-12-09: two views pairing other options over one row of four picks read as two questions).
const { judgeComparisons, toComparisons } = await import('./check.mts');
const vdir = mkdtempSync(join(tmpdir(), 'report-selftest-v-'));
writeFileSync(join(vdir, 's.png'), png);
const twoPairs = markup(build(askMd('? Как выглядит список\n~ Сейчас и рекомендованный\n![Сейчас](s.png) ![Карточка на месяц](s.png)\n~ Два других\n![Как в ветке](s.png) ![Как Audit log](s.png)\n* Карточка на месяц | Одна карточка. | вкус\n- Как в ветке | Карточка на проверку.\n- Как Audit log | Строки.\n- Оставить как сейчас | Плашки.'), vdir));
check('views: two views pairing different options become one comparison: no views, four screens on the halves\' switch, each option picked under its screen', twoPairs.errors.length === 0 && !twoPairs.html.includes('<section class="dv-view">') && count(twoPairs.html, /<section class="dv-opt"/gu) === 4 && ['Карточка на месяц', 'Как в ветке', 'Как Audit log', 'Оставить как сейчас'].every((l) => twoPairs.html.includes(`data-ak="${l}"`)), twoPairs.errors.join(' | '));
check('views: two views that cannot be one comparison (today twice beside two options) are an error naming both pairs', /compare 2 different pairs/u.test(build(askMd('? А?\n~ Один\n![Сейчас](s.png) ![Да](s.png)\n~ Два\n![Сейчас](s.png) ![Нет](s.png)\n* Да | x | высокая: y\n- Нет | z\n- Оставить как сейчас | w'), vdir).errors.join(' ')));
const tabView = build(askMd('? Б?\n~ Сверху\n![Сейчас](s.png) ![В ветке](s.png) ![На месте](s.png)\n~ Пролистан\n![Сейчас](s.png) ![В ветке](s.png) ![На месте](s.png)\n* На месте | x | высокая: y\n- В ветке | z\n- Оставить как сейчас | w'), vdir);
const lastView = tabView.html.split('<section class="dv-view">').at(-1) ?? '';
check('views: three screens in a view, each captioned with its option, pick that option under each half of the last view; states never pick', tabView.errors.length === 0 && ['На месте', 'В ветке', 'Оставить как сейчас'].every((l) => lastView.includes(`data-ak="${l}"`)) && count(tabView.html, /data-shows="На месте"/gu) === 2, tabView.errors.join(' | '));
const letterCap = build(askMd('? В?\n![Как сейчас](s.png)\n* A: статус одним словом | x | вкус\n  ![A](s.png)\n- B: цветной значок | y\n  ![B](s.png)\n- Оставить как сейчас | z'), vdir);
check('an option screen captioned with its letter alone is headed by the option\'s name (the switch read «A A»)', letterCap.html.includes('data-title="A: статус одним словом"') && letterCap.html.includes('data-title="B: цветной значок"'), letterCap.errors.join(' | '));
const { plan, parseClip } = await import('./clipfit.mts');
const fits = plan([{ path: 'a', event: 1, duration: 10 }, { path: 'b', event: 3, duration: 9 }]);
check('clipfit: the earlier event is held to the later one and every clip ends at one length', fits[0]?.head === 2 && fits[0].tail === 0 && fits[0].total === 12 && fits[1]?.head === 0 && fits[1].tail === 3 && JSON.stringify(parseClip('x.mp4@3.5')) === '{"path":"x.mp4","event":3.5}' && JSON.stringify(parseClip('y.webm')) === '{"path":"y.webm","event":0}', JSON.stringify(fits));
const mixedKinds = build(askMd('? Шапка не прыгает\n![Было](s.png)\n* Оставить так | x | высокая: y\n  ![Стало](s.png)\n- Вернуть как было | z\n? Какая строка?\n![Сейчас](s.png)\n* A | x | вкус\n  ![A](s.png)\n- Оставить как сейчас | z'), vdir);
check('two documents: a page with a done change and an open choice is refused', /two documents/u.test(mixedKinds.errors.join(' ')), mixedKinds.errors.join(' | '));
const lookOnly = build(askMd('? Новый вид карточки\nКарточка выглядит иначе: название сверху.\n![Было](s.png)\n* Оставить так | Новый вид. | вкус\n  ![Стало](s.png)\n- Вернуть как было | Старый вид.'), vdir);
const lookFix = build(askMd('? Шапка не прыгает\nВид тот же, шапка прыгала на 5 px при переходе.\n![Было](s.png)\n* Оставить так | Стоит. | высокая: замер\n  ![Стало](s.png)\n- Вернуть как было | Прыгает.'), vdir);
check('variants rule: keep-or-revert on a look the chat decided is refused; a fix that names what was broken passes', /2-3 variants/u.test(lookOnly.errors.join(' ')) && !/2-3 variants/u.test(lookFix.errors.join(' ')), `${lookOnly.errors.join(' | ')} || ${lookFix.errors.join(' | ')}`);
check('comparisons check: a question block with two different pairs fails, one pair (states of it included) passes', judgeComparisons(toComparisons([{ head: 'Список', pairs: ['a | b', 'c | d'] }])).length === 1 && judgeComparisons(toComparisons([{ head: 'x', pairs: ['a | b'] }, { head: 'y', pairs: [] }])).length === 0);
rmSync(vdir, { recursive: true, force: true });
check('split check: a «Было» / «Стало» pair outside the question fails; one inside, or a lone picture outside, passes', judgeSplit(toSplit([{ head: 'Видео', was: 1, became: 1 }])).length === 1 && judgeSplit(toSplit([{ head: 'Видео', was: 1, became: 0 }, { head: 'x', was: 0, became: 0 }])).length === 0);
if (chromium === null || ff === null) console.log(`skip the one-block browser cases: ${chromium === null ? 'Playwright' : 'ffmpeg'} not found`);
else {
  const mk = (args: string[]): boolean => spawnSync(ff, ['-loglevel', 'error', '-y', ...args], { encoding: 'utf8' }).status === 0;
  const made = mk(['-f', 'lavfi', '-i', 'testsrc=size=640x400:rate=25:duration=3', '-pix_fmt', 'yuv420p', '-g', '12', join(kdir, 'a.mp4')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=640x400:rate=25:duration=3', '-pix_fmt', 'yuv420p', '-g', '12', join(kdir, 'b.mp4')]) && mk(['-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=2', join(kdir, 'a.gif')]) && mk(['-f', 'lavfi', '-i', 'testsrc2=size=320x200:rate=10:duration=2', join(kdir, 'b.gif')]) && mk(['-f', 'lavfi', '-i', 'color=c=0x2a3540:size=640x400', '-frames:v', '1', join(kdir, 's1.png')]) && mk(['-f', 'lavfi', '-i', 'color=c=0x3a4650:size=640x400', '-frames:v', '1', join(kdir, 's2.png')]);
  check('one block: ffmpeg made the test media', made);
  // Question 2's pictures become live frames, as a mockup choice page draws them.
  const liveFrame = (word: string): string => `<div class="frame" style="width:600px;padding:24px;border-radius:12px;background:#131a21;color:#e9eef3;font:16px/1.5 system-ui"><h3 style="margin:0 0 8px">Живой макет</h3><p style="margin:0">${word}</p></div>`;
  const page2 = build(viewsMd, kdir).html.replace(/(<article class="ak-q" data-n="2"[\s\S]*?<\/article>)/u, (art) => { let k = 0; return art.replace(/<figure class="ak-shot">[\s\S]*?<\/figure>/gu, () => liveFrame(k++ === 0 ? 'Строка до правки.' : 'Строка после правки.')); });
  writeFileSync(join(kdir, 'k.html'), page2);
  writeFileSync(join(kdir, 'split.html'), build(askMd('? Шапка не прыгает\n![Было](s1.png)\n* Оставить так | x | высокая: y\n  ![Стало](s2.png)\n- Вернуть как было | z').replace('## Подробности', '## Видео\n\nБыло:\n\n![Было: прыгает](a.mp4)\n\nСтало:\n\n![Стало: стоит](b.mp4)\n\n## Подробности'), kdir).html);
  const probe = `(() => { const q1 = document.querySelector('.ak-q[data-n="1"]'); const box = (e) => e.getBoundingClientRect();
    const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    const ifr = document.querySelector('iframe[srcdoc]');
    return JSON.stringify({ rows: [...q1.querySelectorAll('.dv-row')].filter((r) => box(r).height > 0).length, pairs: [...q1.querySelectorAll('[data-dv]')].map((d) => [!!d.querySelector(':scope > .dv-modes'), d.classList.contains('dv-swiping')]),
      charts: [...document.querySelectorAll('svg.rp-chart')].map((s) => [box(s).width, box(s.querySelector('text')).height]), sandbox: ifr.getAttribute('sandbox'), ifrIn: inside(box(ifr), box(ifr.closest('.dv-pane'))) && box(ifr).width > 200,
      frames: [...document.querySelectorAll('.dv-pane .frame')].map((f) => inside(box(f), box(f.closest('.dv-pane'))) && box(f).width > 100), title: document.title, scene: window.__scene || null, scroll: [document.documentElement.scrollWidth, innerWidth] }); })()`;
  const kb = await chromium.launch({ headless: true }).catch(() => {
    const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
    const exe = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
    return chromium.launch({ headless: true, ...(exe === undefined ? {} : { executablePath: exe }) });
  });
  try {
    for (const [w, h] of made ? ([[1920, 1000], [1440, 900], [1280, 800]] as const) : []) {
      const p = await kb.newPage({ viewport: { width: w, height: h } });
      await p.goto(pathToFileURL(join(kdir, 'k.html')).href);
      await p.evaluate('addEventListener("message", (e) => { if (e.data && e.data.sceneProbe) window.__scene = e.data.sceneProbe; })');
      await p.waitForTimeout(2500);
      const r: unknown = JSON.parse(String(await p.evaluate(probe)));
      const arr = (k: string): unknown[] => { const v = field(r, k); return Array.isArray(v) ? v : []; };
      const scroll = arr('scroll').map(Number);
      check(`one block ${w}: no sideways scroll; five views, one row of picks (under the last)`, (scroll[0] ?? 1) <= (scroll[1] ?? 0) && field(r, 'rows') === 1 && arr('pairs').length === 5, JSON.stringify(r));
      check(`one block ${w}: each picture or clip pair (video, still, GIF) opens in swipe; the scene beside a still and the lone chart do not offer one`, JSON.stringify(arr('pairs')) === JSON.stringify([[true, true], [true, true], [true, true], [false, false], [false, false]]), JSON.stringify(arr('pairs')));
      check(`one block ${w}: every chart is at least 360 px wide with 10 px or taller labels`, arr('charts').length === 3 && arr('charts').every((c) => Array.isArray(c) && Number(c[0]) >= 360 && Number(c[1]) >= 10), JSON.stringify(arr('charts')));
      const sc = field(r, 'scene');
      check(`one block ${w}: the scene runs in its half, cannot reach the page and is refused the network by its CSP`, field(r, 'sandbox') === 'allow-scripts' && field(r, 'ifrIn') === true && field(r, 'title') !== 'HACKED' && field(sc, 'hacked') === 'no' && field(sc, 'csp') === 'hit' && field(sc, 'net') === 'blocked', JSON.stringify({ sc, t: field(r, 'title'), in: field(r, 'ifrIn') }));
      check(`one block ${w}: the live frames of a block sit whole inside their halves`, arr('frames').length === 2 && arr('frames').every((x) => x === true), JSON.stringify(arr('frames')));
      await p.goto(pathToFileURL(join(kdir, 'split.html')).href);
      await p.waitForTimeout(1200);
      const bad = judgeSplit(toSplit(JSON.parse(String(await p.evaluate(SPLIT_PROBE)))));
      await p.goto(pathToFileURL(join(kdir, 'k.html')).href);
      await p.waitForTimeout(1200);
      const fine = judgeSplit(toSplit(JSON.parse(String(await p.evaluate(SPLIT_PROBE)))));
      check(`one block ${w}: the split check fires on «Было:» / «Стало:» clips under their own heading, not on the one-block page`, bad.length === 1 && fine.length === 0, JSON.stringify({ bad, fine }));
      await p.close();
    }
  } finally {
    await kb.close();
  }
  if (made) {
    const ck = spawnSync(process.execPath, [fileURLToPath(new URL('check.mts', import.meta.url)), join(kdir, 'k.html')], { encoding: 'utf8', timeout: 1500000 });
    check('one block: check.mts passes the page of every combination at 1920, 1440 and 1280 (overlap, cut, swipe on each pair, clips on one clock, zoom)', ck.status === 0 && ck.stdout.includes('all checks passed'), ck.stdout.slice(-2500) + ck.stderr.slice(-500));
  }
}
rmSync(kdir, { recursive: true, force: true });

// 1.20.80 (owner, 2026-12-04: «Закрой»): the folded proof never lies over the intro line; a face that loads late, or only
// inside a hidden option, is measured in; two question shots give no «Для сравнения» caption.
const fdir = mkdtempSync(join(tmpdir(), 'report-selftest-f-'));
// A real 640x400 one-colour PNG (the browser decodes it), made here so the case needs no ffmpeg.
const chunk = (type: string, data: Buffer): Buffer => { const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const n = Buffer.alloc(4); n.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([n, td, c]); };
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(640, 0);
ihdr.writeUInt32BE(400, 4);
ihdr.set([8, 2, 0, 0, 0], 8);
const rowPx = Buffer.concat([Buffer.from([0]), Buffer.alloc(640 * 3, 0x3a)]);
writeFileSync(join(fdir, 's.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 400 }, () => rowPx)))), chunk('IEND', Buffer.alloc(0))]));
const proofMd = askMd('Этот чат чинит макеты и пересоберёт страницу после ответа.\n? Отступ\n![Было](s.png)\n* Оставить так | Так. | высокая: видно\n  ![Стало](s.png)\n- Вернуть как было | Назад.\n? Второй\n![Было](s.png)\n* Оставить так | Так. | высокая: видно\n  ![Стало](s.png)\n- Вернуть как было | Назад.').replace('- тест прошёл.', '- первая строка проверки, довольно длинная, чтобы занять место.\n- вторая строка.\n- третья строка.\n- тест прошёл.');
const twoMd = askMd('? Два снимка, два варианта\n![Было](s.png) ![Стало](s.png)\n* Оставить так | Так. | высокая: видно\n- Вернуть как было | Назад.\n? Два снимка, три варианта\n![Было](s.png) ![Стало](s.png)\n* Оставить так | Так. | высокая: видно\n- Вернуть как было | Назад.\n- Третий путь | Иначе.');
const twoShots = build(twoMd, fdir);
check('two shots: a two-option question gives the before half its other option; a three-option one gives it no caption, the rest stand as buttons', /data-dv-opt="now" data-title="Было" data-ak="Вернуть как было"/u.test(twoShots.html) && /data-dv-opt="now" data-title="Было" data-ak=""/u.test(twoShots.html), twoShots.errors.join(' | '));
const wide = 'C:/Windows/Fonts/courbd.ttf';
if (chromium === null) console.log('skip the 1.20.80 browser cases: Playwright not found');
else {
  writeFileSync(join(fdir, 'proof.html'), build(proofMd, fdir).html);
  writeFileSync(join(fdir, 'two.html'), twoShots.html);
  // A wide face for the shell's own font name, declared 1.2 s after load (a late face), and a face only a hidden element uses.
  const font = existsSync(wide) ? `data:font/ttf;base64,${readFileSync(wide).toString('base64')}` : '';
  const late = `<style>@font-face{font-family:"Hidden Face";src:url(${font})}</style><i style="display:none;font-family:'Hidden Face'">x</i><script>setTimeout(()=>{const s=document.createElement('style');s.textContent='@font-face{font-family:"Segoe UI Variable Text";src:url(${font})}';document.head.append(s)},1200)</script>`;
  if (font !== '') writeFileSync(join(fdir, 'font.html'), build(askMd('? Отступ\n![Было](s.png)\n* Оставить так | Так. | высокая: видно\n  ![Стало](s.png)\n- Вернуть как было | Назад.'), fdir).html.replace('</body>', `${late}</body>`));
  const fb = await chromium.launch({ headless: true }).catch(() => {
    const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
    const exe = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
    return chromium.launch({ headless: true, ...(exe === undefined ? {} : { executablePath: exe }) });
  });
  const over = `(() => { const box = (e) => e.getBoundingClientRect(); const intro = document.querySelector('.rp-intro'); if (!intro) return JSON.stringify({ intro: false });
    const i = box(intro); const hit = [...document.querySelectorAll('.dv-proof li')].filter((l) => { const r = box(l); return r.width > 0 && r.height > 0 && Math.min(r.bottom, i.bottom) > Math.max(r.top, i.top) && Math.min(r.right, i.right) > Math.max(r.left, i.left); }).length;
    return JSON.stringify({ intro: i.height > 0, hit }); })()`;
  try {
    for (const [w, h] of [[1920, 1000], [1440, 900], [1280, 800]] as const) {
      const p = await fb.newPage({ viewport: { width: w, height: h } });
      await p.goto(pathToFileURL(join(fdir, 'proof.html')).href);
      await p.waitForTimeout(1200);
      const closed: unknown = JSON.parse(String(await p.evaluate(over)));
      await p.evaluate('document.querySelector(".dv-proof").open = true');
      await p.waitForTimeout(200);
      const opened: unknown = JSON.parse(String(await p.evaluate(over)));
      check(`proof fold ${w}: the intro line shows and no line of «Чем проверено» lies over it, folded or open`, field(closed, 'intro') === true && field(closed, 'hit') === 0 && field(opened, 'hit') === 0, JSON.stringify({ closed, opened }));
      await p.goto(pathToFileURL(join(fdir, 'two.html')).href);
      await p.waitForTimeout(1200);
      const t: unknown = JSON.parse(String(await p.evaluate('JSON.stringify({ refs: document.querySelectorAll(".dv-ref").length, picks: [...document.querySelectorAll(".ak-q")].map((q) => [...q.querySelectorAll(".dv-card:has(> .dv-cfoot > button.dv-pick) .dv-cn")].map((b) => b.textContent.trim())) })')));
      check(`two shots ${w}: no «Для сравнения»; every option of both questions is a card with its pick`, field(t, 'refs') === 0 && JSON.stringify(field(t, 'picks')) === JSON.stringify([['Вернуть как было', 'Оставить так'], ['Оставить так', 'Вернуть как было', 'Третий путь']]), JSON.stringify(t));
      if (font !== '') {
        await p.goto(pathToFileURL(join(fdir, 'font.html')).href);
        await p.waitForTimeout(900);
        const widths = async (): Promise<number[]> => { const v: unknown = JSON.parse(String(await p.evaluate('JSON.stringify([...document.querySelectorAll(".dv-card button.dv-pick")].map((b) => b.getBoundingClientRect().width))'))); return Array.isArray(v) ? v.map(Number) : []; };
        const before = await widths();
        // Read before the late style lands: a new <style> rebuilds the CSS faces as new, unloaded objects.
        const hidden = String(await p.evaluate('[...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Hidden Face").map((f) => f.status).join()'));
        await p.waitForTimeout(2200);
        const after = await widths();
        // The card picks are sized by their words (2026-12-09, «Лента»): the late face changes their width (this Courier
        // is narrower for «Выбрано»), and they stay one width.
        check(`late font ${w}: a face that loads after the first measure resizes the picks and they stay one width`, after.length === 2 && Math.abs(Math.max(...after) - Math.max(...before)) > 0.5 && Math.abs((after[0] ?? 0) - (after[1] ?? 0)) < 0.5, JSON.stringify({ before, after }));
        check(`late font ${w}: a face only a hidden element uses is loaded before the shell measures`, hidden === 'loaded', hidden);
      }
      await p.close();
    }
  } finally {
    await fb.close();
  }
}
rmSync(fdir, { recursive: true, force: true });

// 1.20.82 (owner, 2026-12-04: «что за наркомания здесь произошла с макапом»): a lone shot and its cards share the shot's
// width and left edge, cards stand in balanced rows, a chip says its number once, a taste reason is not said twice.
const { judgeCards, CARDS_PROBE, toCards } = await import('./check.mts');
const ldir = mkdtempSync(join(tmpdir(), 'report-selftest-c-'));
const shotPng = (w: number, h: number, red: boolean): Buffer => {
  const hd = Buffer.alloc(13);
  hd.writeUInt32BE(w, 0);
  hd.writeUInt32BE(h, 4);
  hd.set([8, 2, 0, 0, 0], 8);
  const rows = Array.from({ length: h }, (_, y) => { const r = Buffer.alloc(1 + w * 3, 0x1a); r[0] = 0; for (let x = 0; x < w; x++) if (red && y >= 360 && y <= 392 && x >= 400 && x <= 1030 && (y < 363 || y > 389 || x < 403 || x > 1027)) r.set([255, 0, 0], 1 + x * 3); return r; });
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
};
writeFileSync(join(ldir, 'clean.png'), shotPng(1440, 900, false));
writeFileSync(join(ldir, 'red.png'), shotPng(1440, 900, true));
const loneMd = (file: string): string => askMd(`? Где точка лишняя?\n![Сейчас](${file}#box=345,236,380,271:1 фото профиля;33,700,61,729:2 меню слева)\n- На фото | Фото без точки. | вкус: решаешь ты\n- В меню | Меню без точки. | вкус: решаешь ты\n- На обеих | Нигде. | вкус: решаешь ты\n- Нигде | Другое место.`);
const loneB = build(loneMd('clean.png'), ldir);
check('lone shot: chips without their own number, the taste line once, the shot width on the question', loneB.html.includes('<li title="фото профиля"><b>1</b>фото профиля</li>') && !loneB.html.includes('</span>: решаешь ты') && loneB.html.includes('style="--rp-w:1440px"'), loneB.errors.join(' | '));
const cq = (o: Partial<{ frame: number[]; opts: number[]; rows: number[][]; look: boolean }>): string[] => judgeCards(toCards({ qs: [{ n: 1, frame: [], q: [0, 1000], opts: [], rows: [], look: false, ...o }], dups: [], chips: [], red: [] })).fails;
check('cards check: 3 + 1 rows, cards off the shot, a shot out of its block and a taller card in a row fail; 2 + 2 aligned passes', cq({ rows: [[90, 90, 90], [90]] }).length === 1 && cq({ frame: [0, 900], opts: [340] }).length === 1 && cq({ frame: [-300, 1140], opts: [-300] }).length === 1 && cq({ rows: [[90, 120]] }).length === 1 && cq({ frame: [0, 900], opts: [0], rows: [[90, 90], [80, 80]] }).length === 0);
const cr = judgeCards(toCards({ qs: [{ n: 1, frame: [], q: [0, 1], opts: [], rows: [], look: true }], dups: ['решаешь ты: решаешь ты'], chips: ['11 фото'], red: [{ loose: 1, marked: true }, { loose: 1, marked: false }] }));
check('cards check: a doubled phrase, a doubled chip number and a red box beside marks fail; an unmarked red box and a look choice without screens warn', cr.fails.length === 3 && cr.warns.length === 2, JSON.stringify(cr));
if (chromium === null) console.log('skip the 1.20.82 browser cases: Playwright not found');
else {
  writeFileSync(join(ldir, 'clean.html'), loneB.html);
  writeFileSync(join(ldir, 'red.html'), build(loneMd('red.png'), ldir).html);
  // The page as the 1.20.81 shell drew it: shot centred over a 60rem column, 3 cards a row, the number and the reason twice.
  writeFileSync(join(ldir, 'old.html'), loneB.html.replace(' style="--rp-w:1440px"', '').replace('</head>', '<style>.rp .ak-q>.ak-shots{grid-template-columns:repeat(auto-fit,minmax(20rem,1fr));justify-items:center}.rp .ak-q>.ak-shots>.ak-shot{max-width:none}.rp .ak-q>.ak-opts{--ak-cols:3!important;max-width:60rem}</style></head>')
    .replace('<b>1</b>фото профиля', '<b>1</b>1 фото профиля').replace('<span>Дело вкуса, решаешь ты</span>', '<span>Дело вкуса, решаешь ты</span>: решаешь ты'));
  const cb = await chromium.launch({ headless: true }).catch(() => {
    const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
    const exe = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
    return chromium.launch({ headless: true, ...(exe === undefined ? {} : { executablePath: exe }) });
  });
  const cardsAt = async (p: Awaited<ReturnType<typeof cb.newPage>>, f: string): Promise<{ fails: string[]; warns: string[] }> => {
    await p.goto(pathToFileURL(join(ldir, f)).href);
    await p.waitForTimeout(900);
    return judgeCards(toCards(JSON.parse(String(await p.evaluate(CARDS_PROBE)))));
  };
  try {
    for (const [w, h] of [[1920, 1000], [1440, 900], [1280, 800], [1160, 900], [900, 800]] as const) {
      const p = await cb.newPage({ viewport: { width: w, height: h } });
      const fine = await cardsAt(p, 'clean.html');
      check(`lone shot ${w}: the shot fits its block, the cards start at its left edge in balanced rows; only the look-choice warning`, fine.fails.length === 0 && fine.warns.length === 1, JSON.stringify(fine));
      const red = await cardsAt(p, 'red.html');
      check(`lone shot ${w}: a red box burned into the marked shot fails`, red.fails.length === 1 && /red box/u.test(red.fails[0] ?? ''), JSON.stringify(red));
      const was = await cardsAt(p, 'old.html');
      const want = [/runs out of the block/u, /off the shot's left edge/u, /3 \+ 1/u, /said twice/u, /number twice/u];
      check(`lone shot ${w}: the 1.20.81 shape fails on every defect the owner saw`, want.every((re) => was.fails.some((f) => re.test(f))), JSON.stringify(was.fails));
      await p.close();
    }
  } finally {
    await cb.close();
  }
}
rmSync(ldir, { recursive: true, force: true });

// 1.20.83 (check.mts at 1440x900 on the avatars page): Tab into a comment whose bottom is under the window's edge brings
// the whole field in; Chrome alone reveals only its caret line and leaves the bottom cut off.
if (chromium === null) console.log('skip the 1.20.83 browser case: Playwright not found');
else {
  const tdir = mkdtempSync(join(tmpdir(), 'report-selftest-t-'));
  writeFileSync(join(tdir, 't.html'), build(askMd('? Какой вариант?\n* Первый | Так. | высокая: видно\n- Второй | Иначе.')).html);
  const tb = await chromium.launch({ headless: true }).catch(() => {
    const cache = join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'ms-playwright');
    const exe = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))).map((d) => join(cache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p)) : undefined;
    return chromium.launch({ headless: true, ...(exe === undefined ? {} : { executablePath: exe }) });
  });
  try {
    for (const w of [1920, 1440, 1280]) {
      const p = await tb.newPage({ viewport: { width: w, height: 1400 } });
      await p.goto(pathToFileURL(join(tdir, 't.html')).href);
      await p.waitForTimeout(900);
      // The window ends 20 px into the field, as on the avatars page at 1440x900.
      const top = Number(await p.evaluate('document.querySelector(".ak-cm textarea").getBoundingClientRect().top'));
      await p.setViewportSize({ width: w, height: Math.round(top + 20) });
      await p.waitForTimeout(300);
      await p.evaluate('(() => { const ta = document.querySelector(".ak-cm textarea"); const t = [...document.querySelectorAll("a[href], button, textarea, [tabindex]")].filter((e) => e.tabIndex >= 0 && e.getBoundingClientRect().width > 0); t[t.indexOf(ta) - 1].focus({ preventScroll: true }); })()');
      await p.keyboard.press('Tab');
      await p.waitForTimeout(250);
      const r: unknown = JSON.parse(String(await p.evaluate('JSON.stringify({ tag: document.activeElement.tagName, bottom: document.activeElement.getBoundingClientRect().bottom, h: innerHeight })')));
      check(`tab into comment ${w}: the focused comment is whole inside the window`, field(r, 'tag') === 'TEXTAREA' && Number(field(r, 'bottom')) <= Number(field(r, 'h')) + 0.5, JSON.stringify(r));
      await p.close();
    }
  } finally {
    await tb.close();
  }
  rmSync(tdir, { recursive: true, force: true });
}

if (failed > 0) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
