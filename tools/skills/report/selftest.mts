#!/usr/bin/env node
// Self-check of report.mts: the example builds, each picture renders, and each broken input fails with its message.
// Usage: node selftest.mts   (exit 1 when any case behaves wrong)
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
check('ask: the chat bar names the chat that made the page', page.html.includes('Страницу сделал чат <b>«Тестовый чат»</b>'));
check('ask: the block names the chat its answers go to', page.html.includes('data-chat="Hub: cards"') && page.html.includes('<b>«Hub: cards»</b>'));
check('ask: questions sit above the details, proof is last', page.html.indexOf('class="ak-q"') < page.html.indexOf('<h2>Подробности') && page.html.indexOf('class="ak-proof"') > page.html.indexOf('<h2>Подробности'));
check('ask: recommended and confidence are shown', page.html.includes('data-rec') && page.html.includes('рекомендую') && page.html.includes('Уверенность: высокая'));
check('ask: an unproven line is marked and counted', page.html.includes('class="ak-un"') && page.html.includes('Доказано: 1. Не доказано: 1.'));
check('ask: the runtime is inlined on every page (the chat bar copy button needs it)', page.html.includes("'ak-dock'") && build(`${head}текст\n`).html.includes("'ak-dock'"));
// Review cases (2026-11-27): one chat in two blocks, text after the cards, proof headings and lists, odd image paths.
const two = build(`${head}${F}ask X\n${good}\n${F}\n\nсередина\n\n${F}ask X\n? Ещё?\n- А | а | вкус: x\n- Б | б\n${F}\n\nпосле карточек\n\n## Чем проверено\n\n- да.\n`);
check('ask: two blocks for one chat become one section numbered 1, 2', count(two.html, /class="ak-chat"/gu) === 1 && two.html.includes('data-n="2"') && !two.html.includes('в 2 чат'), two.errors.join(' | '));
check('ask: text after the cards stays below them when there is no other heading', two.html.indexOf('после карточек') > two.html.indexOf('class="ak-asks"'));
const acc = rawBuild(`${head}${F}ask Hub | dev2\n${good}\n${F}\n\n${F}ask Pulse\n${good}\n${F}\n\n${F}ask\n${good}\n${F}\n\n## Чем проверено\n\n- да.\n`, '.', { chat: 'Тестовый чат', account: 'dev', accountOf: (t) => (t === 'Pulse' ? 'main' : '') });
check('account: the chat bar and each block name the account (given, looked up, or the page\'s own)', acc.html.includes('data-account="dev"') && acc.html.includes('Страницу сделал чат <b>«Тестовый чат»</b><span class="ak-acct">аккаунт <b>dev</b>') && acc.html.includes('data-chat="Hub" data-account="dev2"') && acc.html.includes('data-chat="Pulse" data-account="main"') && acc.html.includes('data-chat="Тестовый чат" data-account="dev"'), acc.errors.join(' | '));
check('account: an unknown account shows no tag', build(askMd(good, ' Чужой')).html.includes('data-chat="Чужой" data-account=""'));
check('ask: Russian plural for chats', build(`${askMd(good, ' A')}\n${F}ask B\n${good}\n${F}\n`).html.includes('в 2 чатах'));
const nested = build(`${head}текст\n\n## Чем проверено\n\n- Тесты прошли\n  - e2e не проверено\n`);
check('proof: a nested unproven line marks the child, not its parent', nested.html.includes('<li class="ak-un" data-un="не доказано">e2e не проверено') && nested.html.includes('<li>Тесты прошли') && nested.html.includes('Доказано: 1. Не доказано: 1.'), nested.html.split('ak-proof"')[1]);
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
check('ask: a #box mark draws a rounded box in image pixels of the PNG, with the arrow', marked.html.includes('class="ak-mk"') && marked.html.includes('viewBox="0 0 10 10"') && marked.html.includes('d="M3 1H3Q5 1 5 3') && count(marked.html, /<path class="h"/gu) === 2, marked.errors.join(' | '));
check('ask: a box outside the image is refused', /inside 10x10/u.test(build(askMd('? А?\n![до](s.png#box=1,1,50,5)\n- Да | x | высокая: y\n- Нет | z'), pngDir).errors.join(' ')));
const ruled = build(askMd('? А?\n![до](s.png#box=1,2,6,8:текст 16 px&dim=8,3,8,7:16 px)\n- Да | x | высокая: y\n- Нет | z'), pngDir);
check('ask: a box label and a ruler render as text labels, with level lines back to the box', ruled.errors.length === 0 && ruled.html.includes('ak-lab ak-lab-box') && ruled.html.includes('>текст 16 px<') && ruled.html.includes('ak-lab ak-lab-v') && ruled.html.includes('class="lv" d="M1 3H8M1 7H8"'), ruled.errors.join(' | '));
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

if (failed > 0) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
