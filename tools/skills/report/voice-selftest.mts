#!/usr/bin/env node
// Self-check of the voice comments: what voice.mts reads from OxiYapper, who may use the helper, and in a browser with a fake
// microphone the whole path on a file:// page: press, record, stop, text in the field, saved and copied. With OxiYapper on
// this machine and its sample models/jfk.wav the last case uses the real thing.
// Usage: node voice-selftest.mts   (exit 1 when any case behaves wrong; REPORT_PLAYWRIGHT names a folder with playwright)
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { OutgoingHttpHeaders, Server } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromiumPath, findPlaywright } from './check.mts';
import { build } from './report.mts';
import { render, section } from './day.mts';
import { benchArgs, findOxi, heard, helper, MAX_BYTES, oxi, setting, warmUp } from './voice.mts';
import type { Transcribe } from './voice.mts';
import { launchOptions } from '../lib/helium.mts';

let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name} ${detail.slice(0, 600)}`);
  }
};
const dir = mkdtempSync(join(tmpdir(), 'report-voice-test-'));
const KEY = 'a'.repeat(64);

// ---- where OxiYapper is ----
if (process.platform === 'win32') {
  // A chat whose registry has no entry (the Claude app gives some a private copy): reg.exe is out of reach here.
  const was = { root: process.env['SystemRoot'], claude: process.env['CLAUDE_CONFIG_DIR'], exe: process.env['OXIYAPPER_EXE'] };
  const put = (k: string, v: string | undefined): void => { if (v === undefined) Reflect.deleteProperty(process.env, k); else process.env[k] = v; };
  put('SystemRoot', dir);
  put('CLAUDE_CONFIG_DIR', dir);
  put('OXIYAPPER_EXE', undefined);
  const none = findOxi();
  mkdirSync(join(dir, 'makarasty'));
  writeFileSync(join(dir, 'makarasty', 'voice-app'), process.execPath);
  const last = findOxi();
  writeFileSync(join(dir, 'makarasty', 'voice-app'), join(dir, 'gone.exe'));
  check('program: without the registry entry the path another chat found is used, a dead one is not', none === '' && last === process.execPath && findOxi() === '', `${none} | ${last}`);
  put('SystemRoot', was.root);
  put('CLAUDE_CONFIG_DIR', was.claude);
  put('OXIYAPPER_EXE', was.exe);
}

// ---- what is read from OxiYapper ----
const toml = 'version = 2\n[audio]\nnormalize = false\ntrim = true\n\n[model]\nid = "podlodka" # mine\ncustom_path = \'C:\\m\\x.bin\'\nlanguage = "uk"\n[ui]\nid = "no"\n';
check('settings: a value comes from its own section, in either quotes', setting(toml, 'model', 'id') === 'podlodka' && setting(toml, 'model', 'custom_path') === 'C:\\m\\x.bin' && setting(toml, 'audio', 'normalize') === 'false' && setting(toml, 'audio', 'id') === '');
writeFileSync(join(dir, 'ggml-large-v3-russian-ties-podlodka-v1.2-f16.bin'), '');
writeFileSync(join(dir, 'dictionary.txt'), '');
check('settings: his model, language, dictionary and sound switches reach the command', benchArgs('d', toml, dir, join(dir, 'dictionary.txt'))?.join(' ') === `bench d --model ${join(dir, 'ggml-large-v3-russian-ties-podlodka-v1.2-f16.bin')} --lang uk --prompt-file ${join(dir, 'dictionary.txt')} --no-normalize`);
check('settings: no model on disk is no command', benchArgs('d', toml.replace('podlodka', 'turbo'), dir, '') === null);
check('output: the text, silence and a failure are told apart', heard('device: x\r\na.wav\tПривіт, deploy готовий.\tload 12 ms\ttranscribe 3 ms\r\nfiles 1\n') === 'Привіт, deploy готовий.' && heard('a.wav\t(nothing heard)\tload 1 ms\ttranscribe 2 ms\n') === '' && heard('a.wav\tskipped: too short\n') === '' && heard('error: x') === null);

// ---- who may use the helper ----
let jobs: Buffer[] = [];
let reply = 'готово';
let running = 0;
let most = 0;
let wavDir = '';
const fake: Transcribe = async (wav) => {
  running++;
  most = Math.max(most, running);
  wavDir = dirname(wav);
  jobs.push(readFileSync(wav));
  await new Promise((ok) => { setTimeout(ok, 60); });
  running--;
  if (reply === 'throw') throw new Error('OxiYapper could not write this down');
  return reply;
};
const listen = async (server: Server, port = 0): Promise<number> => {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const at = server.address();
  return typeof at === 'object' && at !== null ? at.port : 0;
};
let aheads = 0;
let server = helper(KEY, fake, undefined, () => { aheads++; });
const port = await listen(server);
const at = server.address();
check('helper: it listens on loopback only', typeof at === 'object' && at?.address === '127.0.0.1');
const good = { host: `127.0.0.1:${port}`, origin: 'null', 'x-voice-key': KEY };
const send = (method: string, headers: OutgoingHttpHeaders, body: Buffer | string = '', path = '/'): Promise<{ status: number; text: string; allow: string }> => new Promise((ok, no) => {
  const r = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (d: string) => { text += d; });
    res.on('end', () => { ok({ status: res.statusCode ?? 0, text, allow: res.headers['access-control-allow-origin'] ?? '' }); });
  });
  r.on('error', no);
  r.end(body);
});
const WAV = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(100)]);
const ok1 = await send('POST', good, WAV);
check('helper: a WAV with the key comes back as text', ok1.status === 200 && ok1.text === 'готово' && ok1.allow === 'null', JSON.stringify(ok1));
check('helper: the recording is deleted after the job', wavDir !== '' && !existsSync(wavDir), wavDir);
jobs = [];
const refused: [string, number, Awaited<ReturnType<typeof send>>][] = [
  ['no key', 403, await send('POST', { ...good, 'x-voice-key': '' }, WAV)],
  ['another key', 403, await send('POST', { ...good, 'x-voice-key': 'b'.repeat(64) }, WAV)],
  ['a site that learned the key', 403, await send('POST', { ...good, origin: 'https://example.com' }, WAV)],
  ['a site asking the browser first', 403, await send('OPTIONS', { host: good.host, origin: 'https://example.com' })],
  ['no origin', 403, await send('POST', { host: good.host, 'x-voice-key': KEY }, WAV)],
  ['a rebound host name', 403, await send('POST', { ...good, host: `evil.example:${port}` }, WAV)],
  ['another path', 404, await send('GET', good, '', '/x')],
  ['something that is no WAV', 415, await send('POST', good, 'hello')],
  ['a declared size over the limit', 413, await send('POST', { ...good, 'content-length': MAX_BYTES + 1 }).catch(() => ({ status: 413, text: '', allow: '' }))],
];
for (const [what, status, r] of refused) check(`helper: refuses ${what} (${status})`, r.status === status, JSON.stringify(r));
check('helper: a refused request never reaches OxiYapper, and a site gets no CORS pass', jobs.length === 0 && refused[2]?.[2].allow === '' && refused[3]?.[2].allow === '');
most = 0;
const burst = await Promise.all([1, 2, 3, 4].map(() => send('POST', good, WAV)));
check('helper: one job at a time, a fourth at once is told it is busy', most === 1 && burst.filter((r) => r.status === 200).length === 3 && burst.filter((r) => r.status === 429).length === 1, `${most} ${burst.map((r) => r.status).join()}`);
const short = helper(KEY, fake, 150);
await listen(short);
const slept = await Promise.race([once(short, 'close').then(() => true), new Promise<boolean>((ok) => { setTimeout(() => { ok(false); }, 3000); })]);
check('helper: it ends by itself when idle', slept);

// ---- the page ----
const md = '# Проверка голоса\n\nОдна строка.\n\n```ask Чат\n? Первый вопрос\nКонтекст.\n* Да | Будет так | высокая: замер 20 загрузок\n- Нет | Останется прежнее | высокая: так сейчас\n? Второй вопрос\nКонтекст.\n* Да | Будет иначе | высокая: замер 20 загрузок\n- Нет | Останется старое | высокая: так сейчас\n```\n\n## Чем проверено\n\n- `node voice-selftest.mts`: 1 из 1.\n';
const START = 'C:\\tools\\voice.cmd';
const made = build(md, '.', { chat: 'Чат', voice: { port, key: KEY, start: START } });
check('page: it builds with voice', made.errors.length === 0, made.errors.join(' | '));
const textOnly = build('# Текст\n\nОдна строка.\n\n## Чем проверено\n\n- `node x`: 1.\n', '.', { chat: 'Чат', voice: { port, key: KEY, start: START } });
check('page: one with no questions carries no key', !textOnly.html.includes(KEY));
const file = join(dir, 'voice.html');
writeFileSync(file, made.html);
writeFileSync(join(dir, 'day.html'), render('2026-12-22', [section('Чат', 'Проверка голоса', made.html, '2026-12-22 10:00', '')], { port, key: KEY, start: START }));
writeFileSync(join(dir, 'old.html'), build(md, '.', { chat: 'Чат' }).html);

const exe = findOxi();
const sample = join(dirname(exe), 'models', 'jfk.wav');
const real = exe !== '' && existsSync(sample);
const pw = findPlaywright();
if (pw === null) {
  console.log('skip the browser cases: Playwright not found (set REPORT_PLAYWRIGHT)');
} else {
  // Without the sample the browser's own beep is the fake microphone.
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(real ? [`--use-file-for-fake-audio-capture=${sample}`] : [])];
  const browser = await pw.chromium.launch(await launchOptions(chromiumPath(pw), true, args));
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => { errors.push(e.message); });
    const open = async (name: string): Promise<void> => {
      await page.goto(pathToFileURL(join(dir, name)).href);
      await page.waitForFunction('document.body.dataset.ready === "1"', undefined, { timeout: 10000 });
    };
    const js = async (code: string): Promise<string> => String(await page.evaluate(code));
    const state = (n: number, s: string, ms = 15000): Promise<boolean> => page.waitForFunction(`document.querySelector('#q${n} .say').dataset.voice === '${s}'`, undefined, { timeout: ms }).then(() => true, () => false);
    const value = (n: number): Promise<string> => js(`document.querySelector('#q${n} .note').value`);
    const line = (n: number): Promise<string> => js(`document.querySelector('#q${n} .mic-say').textContent`);
    const talk = async (n: number, ms: number): Promise<void> => {
      await page.click(`#q${n} .mic`);
      await state(n, 'rec');
      await page.waitForTimeout(ms);
    };

    await open('old.html');
    check('page: one built without voice has its comments and no microphone', await js('document.querySelectorAll(".note").length + " " + document.querySelectorAll(".mic").length') === '2 0');
    await open('day.html');
    check('page of the day: a microphone beside every comment too', await js('document.querySelectorAll(".note").length + " " + document.querySelectorAll(".mic").length') === '2 2');
    await open('voice.html');
    check('page: a microphone beside every comment', await js('document.querySelectorAll(".note").length + " " + document.querySelectorAll(".mic").length') === '2 2');

    jobs = [];
    reply = 'слова deploy';
    await page.fill('#q1 .note', 'начало конец');
    await js(`document.querySelector('#q1 .note').setSelectionRange(6, 6)`);
    const before = await js('JSON.stringify(document.querySelector("#q1 .foot").getBoundingClientRect())');
    await talk(1, 2300);
    const during = await line(1);
    check('press: recording shows with its time, nothing on the page moves, and the helper gets ready meanwhile', aheads === 1 && /Recording 0:0[12]/u.test(during) && before === await js('JSON.stringify(document.querySelector("#q1 .foot").getBoundingClientRect())'), during);
    if (process.argv[2] !== undefined) await page.screenshot({ path: process.argv[2] });
    await page.click('#q1 .mic');
    await state(1, 'idle');
    check('press again: the text stands at the cursor between what was there', await value(1) === 'начало слова deploy конец', await value(1));
    const wav = jobs[0];
    const secs = wav === undefined ? 0 : wav.readUInt32LE(40) / 32000;
    check('the recording arrives as 16 kHz mono 16-bit WAV of the time spoken', wav !== undefined && wav.readUInt16LE(22) === 1 && wav.readUInt32LE(24) === 16000 && wav.readUInt16LE(34) === 16 && wav.length === 44 + wav.readUInt32LE(40) && secs > 1.8 && secs < 3.5, String(secs));
    await page.click('#copy');
    check('the dictated comment is copied like a typed one', (await js('navigator.clipboard.readText()')).includes('Comment: начало слова deploy конец'));
    await page.reload();
    await page.waitForFunction('document.body.dataset.ready === "1"', undefined, { timeout: 10000 });
    check('and it survives a reload', await value(1) === 'начало слова deploy конец', await value(1));

    jobs = [];
    await talk(2, 400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    check('Esc: the recording is dropped, nothing is sent', await js(`document.querySelector('#q2 .say').dataset.voice`) === 'idle' && await value(2) === '' && jobs.length === 0);
    await talk(2, 500);
    await page.click('#q1 .mic');
    await state(1, 'rec');
    await state(2, 'idle');
    check('a second microphone ends the first, whose words go to its own field', await value(2) === 'слова deploy', await value(2));
    await page.keyboard.press('Escape');

    await page.fill('#q2 .note', '');
    reply = 'throw';
    await talk(2, 500);
    await page.click('#q2 .mic');
    await state(2, 'busy');
    await state(2, 'idle');
    check('OxiYapper failing is said in plain words, and the recording is kept', (await line(2)).includes('OxiYapper could not write this down') && (await line(2)).includes('recording is kept'), await line(2));
    reply = 'со второго раза';
    await page.click('#q2 .mic');
    await page.waitForFunction(`document.querySelector('#q2 .note').value !== ''`, undefined, { timeout: 10000 }).catch(() => undefined);
    check('the next press sends the same recording again', await value(2) === 'со второго раза', await value(2));

    server.closeAllConnections();
    server.close();
    await once(server, 'close').catch(() => undefined);
    await page.fill('#q2 .note', '');
    await page.click('#q2 .mic');
    await page.waitForFunction(`document.querySelector('#q2 .mic-say').textContent.startsWith('Voice is off')`, undefined, { timeout: 6000 }).catch(() => undefined);
    const off = await line(2);
    await page.click('#q2 .note');
    await page.keyboard.type('руками');
    check('no helper: one line says what to double-click, typing works', off.includes(START) && await value(2) === 'руками', off);

    if (real) {
      server = helper(KEY, oxi(exe), undefined, warmUp);
      await listen(server, port);
      const t0 = Date.now();
      await page.fill('#q2 .note', '');
      await talk(2, 11500);
      await page.click('#q2 .mic');
      await state(2, 'busy');
      const t1 = Date.now();
      await state(2, 'idle', 200000);
      const got = await value(2);
      check(`OxiYapper itself: speech from the microphone is text in the field (${((Date.now() - t1) / 1000).toFixed(1)} s after the second press)`, /what your country can do for you/iu.test(got), `${got} | ${await line(2)} | ${Date.now() - t0} ms`);
      server.closeAllConnections();
      server.close();
    } else {
      console.log('skip the case with OxiYapper itself: it or its models/jfk.wav is not on this machine');
    }
    check('no script error on the page', errors.length === 0, errors.join(' | '));
    await ctx.close();
  } finally {
    await browser.close();
  }
}
server.close();
rmSync(dir, { recursive: true, force: true });
check('no recording is left in the temp folder', !readdirSync(tmpdir()).some((d) => /^report-voice-(?!test-)/u.test(d)));
if (failed > 0) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
