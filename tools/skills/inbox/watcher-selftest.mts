#!/usr/bin/env node
// Self-check of the Telegram watcher (watcher.mts): the node stand-in for the hook engine, the lock, the task XML, and
// telegram.ts polling through it against a local fake Bot API, in a temp config dir. `node watcher-selftest.mts`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { asList, asRec, isRec, str } from '../lib/json.mts';
import type { Rec } from '../lib/json.mts';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'watcher-selftest-'));
const cfg = join(tmp, 'cfg');
const tg = join(cfg, 'makarasty', 'telegram');
// The watcher reads the config dir when it loads, so the variable is set before the import.
process.env['CLAUDE_CONFIG_DIR'] = cfg;
const W = await import('./watcher.mts');
let passed = 0;
const check = async (name: string, f: () => unknown): Promise<void> => {
  await f();
  passed++;
  process.stdout.write(`ok ${name}\n`);
};
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const readJson = (p: string): Rec => asRec(JSON.parse(readFileSync(p, 'utf8')));
const TOKEN = '123456789:Zq8Lm3Vb7Nx2Wc5Rt9Yh4Js6';
mkdirSync(tg, { recursive: true });
writeFileSync(join(cfg, 'makarasty', 'notify.json'), JSON.stringify({ telegram: { token: TOKEN, chat_id: '42' } }));
writeFileSync(join(cfg, 'makarasty', 'profile.md'), 'Language: Russian');
writeFileSync(join(cfg, 'makarasty', 'inbox.on'), '1');
// A plugin root whose inbox.mts only records that the poll started it.
const fakeRoot = join(tmp, 'plugin');
mkdirSync(join(fakeRoot, 'skills', 'inbox'), { recursive: true });
writeFileSync(join(fakeRoot, 'skills', 'inbox', 'inbox.mts'), `import { appendFileSync } from 'node:fs'\nappendFileSync(${JSON.stringify(join(tmp, 'runs.txt'))}, process.argv.slice(2).join(' ') + '\\n')\n`);

// A fake Bot API: getUpdates hands out `queue` once, everything else succeeds.
let queue: object[] = [];
const calls: string[] = [];
const server = createServer((req, res) => {
  req.resume().on('end', () => {
    const method = String(req.url).split('/').pop() ?? '';
    calls.push(method);
    assert.ok(String(req.url).startsWith(`/bot${TOKEN}/`));
    const result = method === 'getUpdates' ? queue.splice(0) : method === 'sendMessage' ? { message_id: 7 } : true;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => { server.listen(0, '127.0.0.1', () => { r(undefined); }); });
const address = server.address();
const api = `http://127.0.0.1:${address !== null && typeof address === 'object' ? address.port : 0}`;

/** What the test uses of the engine the watcher builds: the file calls (the engine object is untyped there). */
interface FsEngine {
  read: (p: string) => Promise<string>;
  list: (p: string) => Promise<unknown[]>;
}
const fsOf = (engine: Rec): FsEngine => {
  const fs = engine['fs'];
  if (!isRec(fs) || typeof fs['read'] !== 'function' || typeof fs['list'] !== 'function') throw new Error('the engine has no fs.read or fs.list');
  const { read, list } = fs;
  return {
    read: async (p) => str(await Promise.resolve(Reflect.apply(read, fs, [p]))),
    list: async (p) => asList(await Promise.resolve(Reflect.apply(list, fs, [p]))),
  };
};
interface HttpEngine {
  fetch: (url: string, init: Rec) => Promise<Rec>;
}
const httpOf = (engine: Rec): HttpEngine => {
  const http = engine['http'];
  if (!isRec(http) || typeof http['fetch'] !== 'function') throw new Error('the engine has no http.fetch');
  const { fetch } = http;
  return { fetch: async (url, init) => asRec(await Promise.resolve(Reflect.apply(fetch, http, [url, init]))) };
};

try {
  await check('fs.write creates the folders, leaves no temp file', async () => {
    const p = join(tmp, 'a', 'b', 'c.json');
    await W.writeText(p, 'x1');
    await W.writeText(p, 'x2');
    assert.equal(readFileSync(p, 'utf8'), 'x2');
    assert.deepEqual(readdirSync(dirname(p)), ['c.json']);
  });
  await check('fs.read rejects a missing file; fs.list gives the engine shape', async () => {
    const fs = fsOf(W.engine({ root: fakeRoot }));
    await assert.rejects(fs.read(join(tmp, 'nope.txt')));
    const l = await fs.list(join(tmp, 'a', 'b'));
    const first = asRec(l[0]);
    assert.deepEqual(Object.keys(first).sort(), ['isLink', 'kind', 'mtimeMs', 'name', 'size']);
    assert.equal(first['kind'], 'file');
  });
  await check('process.run maps node, passes stdin and env, returns the engine shape', async () => {
    const r = await W.run(['node', '-e', 'process.stdin.on("data",d=>process.stdout.write(String(d)+process.env.WX))'], { stdin: 'hi', env: { WX: '!' } });
    assert.equal(r.exitCode, 0);
    assert.equal(r.stdout, 'hi!');
    assert.equal(r.isStdoutTruncated, false);
  });
  await check('model.complete falls over to an added account when main is at its limit; with none added, main alone as before', async () => {
    const fake = join(tmp, 'fake-claude.mjs');
    const log = join(tmp, 'fake-claude.log');
    writeFileSync(fake, `import { appendFileSync } from 'node:fs'
const tok = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? ''
appendFileSync(${JSON.stringify(log)}, tok + '\\n')
if (tok === '') { console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your usage limit · resets 3am (Europe/Kyiv)" })); process.exit(1) }
console.log(JSON.stringify({ type: 'result', is_error: false, result: 'explained on dev' }))`);
    const was = process.env['INBOX_CLAUDE'];
    process.env['INBOX_CLAUDE'] = fake;
    const tries = (): string[] => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').slice(0, -1) : []);
    try {
      const alone = await W.complete({ prompt: 'what is this' });
      assert.equal(alone.isAnswered, false);
      assert.deepEqual(tries(), ['']);
      const acc = join(cfg, 'makarasty', 'accounts');
      mkdirSync(acc, { recursive: true });
      writeFileSync(join(acc, 'dev.json'), JSON.stringify({ name: 'dev', token: 'sk-ant-fake-dev-token-0000000000', addedAt: 1 }));
      rmSync(join(tg, 'state.json'), { force: true });
      const both = await W.complete({ prompt: 'what is this' });
      assert.deepEqual(both, { isAnswered: true, text: 'explained on dev' });
      assert.deepEqual(tries(), ['', '', 'sk-ant-fake-dev-token-0000000000']);
      rmSync(acc, { recursive: true, force: true });
      rmSync(join(tg, 'state.json'), { force: true });
    } finally {
      if (was === undefined) delete process.env['INBOX_CLAUDE'];
      else process.env['INBOX_CLAUDE'] = was;
    }
  });
  await check('process.run kills at timeoutMs and rejects', async () => {
    const t = Date.now();
    await assert.rejects(W.run(['node', '-e', 'setTimeout(()=>{},60000)'], { timeoutMs: 500 }), /still running/u);
    assert.ok(Date.now() - t < 5000);
  });
  await check('http.fetch goes to a localhost API only, engine shape', async () => {
    const r = await httpOf(W.engine({ root: fakeRoot, api })).fetch(`https://api.telegram.org/bot${TOKEN}/getMe`, { method: 'POST', body: '{}' });
    assert.equal(r['status'], 200);
    assert.equal(r['ok'], true);
    assert.equal(typeof r['text'], 'string');
    for (const bad of ['http://evil.example', 'https://127.0.0.1', 'http://127.0.0.1.evil.example', 'http://localhost@evil.example']) assert.equal(W.localApi(bad), undefined, bad);
    assert.equal(W.localApi('http://localhost:8081'), 'http://localhost:8081');
  });
  await check('one watcher per config dir; a stale lock is taken over', () => {
    const other = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)']);
    const f = join(tg, 'watcher.lock');
    writeFileSync(f, `${other.pid} ${Date.now()}`);
    assert.equal(W.takeLock(tg), false);
    assert.equal(W.lockOwner(tg), other.pid);
    const old = new Date(Date.now() - 120000);
    utimesSync(f, old, old);
    assert.equal(W.takeLock(tg), true);
    assert.equal(readFileSync(f, 'utf8').split(' ')[0], String(process.pid));
    other.kill();
    rmSync(f, { force: true });
  });
  await check('holdsLock: another pid or no file is lost; a read that fails otherwise is not', () => {
    const f = join(tg, 'watcher.lock');
    rmSync(f, { force: true });
    assert.equal(W.holdsLock(tg), false);
    writeFileSync(f, `${process.pid + 1} 1`);
    assert.equal(W.holdsLock(tg), false);
    rmSync(f, { force: true });
    mkdirSync(f);
    assert.equal(W.holdsLock(tg), true);
    rmSync(f, { recursive: true });
  });
  await check('verdict: exits only when hung 3 min or 120 failed ticks', () => {
    assert.equal(W.verdict({ fails: 119, inflightMs: 179000 }), 'ok');
    assert.equal(W.verdict({ fails: 120, inflightMs: 0 }), 'exit-failing');
    assert.equal(W.verdict({ fails: 0, inflightMs: 181000 }), 'exit-hung');
  });
  await check('task XML: indefinite, IgnoreNew, normal priority, interactive, every minute, hidden console', () => {
    const x = W.taskXml({ user: 'PC\\me', node: 'C:\\Program Files\\nodejs\\node.exe', launcher: 'C:\\U\\a&b\\tg-watch.mts', config: 'C:\\U\\.claude', start: '2026-11-19T20:00:00' });
    for (const s of ['<ExecutionTimeLimit>PT0S<', '<MultipleInstancesPolicy>IgnoreNew<', '<Priority>5<', '<LogonType>InteractiveToken<', '<Interval>PT1M<', '<LogonTrigger>', '--headless', 'a&amp;b', '<DisallowStartIfOnBatteries>false<', '<StopIfGoingOnBatteries>false<']) assert.ok(x.includes(s), s);
    assert.ok(!x.includes('a&b'));
  });

  // telegram.ts is a function hook (TypeScript run by the host), so it is imported by URL, not typed here.
  const hook: unknown = await import(pathToFileURL(join(here, '..', '..', 'hooks', 'telegram.ts')).href);
  const tickOf = isRec(hook) ? hook['telegramTick'] : undefined;
  if (typeof tickOf !== 'function') throw new Error('hooks/telegram.ts exports no telegramTick');
  const $ = W.engine({ root: fakeRoot, api });
  const telegramTick = async (): Promise<void> => { await Promise.resolve(Reflect.apply(tickOf, undefined, [$])); };
  const polled = join(tg, 'polled');
  await check('a chat holding a fresh lease: the watcher does not poll', async () => {
    writeFileSync(polled, `${Date.now()} chatA`);
    calls.length = 0;
    await telegramTick();
    assert.equal(calls.length, 0);
  });
  await check('notify setup holding the lease ahead: the watcher does not poll', async () => {
    writeFileSync(polled, `${Date.now() + 16 * 60e3} setup`);
    calls.length = 0;
    await telegramTick();
    assert.equal(calls.length, 0);
  });
  await check('a stale lease: the watcher claims it, a message lands in inbound/ and starts the headless inbox', async () => {
    writeFileSync(polled, `${Date.now() - 60000} chatA`);
    calls.length = 0;
    queue = [{ update_id: 5001, message: { message_id: 77, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: 'добавь задачу в Obsidian' } }];
    await telegramTick();
    assert.equal(readFileSync(polled, 'utf8').split(' ')[1], 'watcher');
    assert.ok(calls.includes('getUpdates'));
    assert.equal(readJson(join(tg, 'inbound', '5001.json'))['text'], 'добавь задачу в Obsidian');
    assert.equal(readFileSync(join(tg, 'offset'), 'utf8'), '5002');
    for (let i = 0; i < 50 && !existsSync(join(tmp, 'runs.txt')); i++) await sleep(100);
    assert.equal(readFileSync(join(tmp, 'runs.txt'), 'utf8').trim(), 'telegram');
  });
  await check('a stranger is ignored and starts nothing', async () => {
    writeFileSync(join(tmp, 'runs.txt'), '');
    queue = [{ update_id: 5002, message: { message_id: 78, chat: { id: 99, type: 'private' }, from: { id: 99 }, text: 'hi' } }];
    await telegramTick();
    assert.ok(!existsSync(join(tg, 'inbound', '5002.json')));
    assert.equal(readFileSync(join(tmp, 'runs.txt'), 'utf8'), '');
  });
  await check('outdated: a move or a new version is a reason to start afresh, the same plugin is not', () => {
    const was = { root: 'a', version: '1' };
    assert.equal(W.outdated(was, was), undefined);
    assert.match(W.outdated(was, { root: 'a', version: '2' }) ?? '', /updated to 2/u);
    assert.match(W.outdated(was, { root: undefined, version: '1' }) ?? '', /moved/u);
  });
  await check('runWatcher: holds the lease, then on a plugin move exits 0 and keeps the lease a minute for the next watcher', async () => {
    writeFileSync(polled, '0 nobody');
    const script = `const W = await import(${JSON.stringify(pathToFileURL(join(here, 'watcher.mts')).href)}); const t0 = Date.now();
      process.exitCode = await W.runWatcher({ root: ${JSON.stringify(fakeRoot)}, api: ${JSON.stringify(api)}, pluginRoot: () => (Date.now() - t0 > 3000 ? 'elsewhere' : ${JSON.stringify(fakeRoot)}) })`;
    const c = spawn(process.execPath, ['--input-type=module', '-e', script], { env: process.env, stdio: 'ignore' });
    let held = false;
    for (let i = 0; i < 40 && !held; i++) {
      await sleep(250);
      try { held = readFileSync(polled, 'utf8').split(' ')[1] === 'watcher'; } catch { held = false; }
    }
    assert.ok(held, 'the watcher took the lease');
    assert.ok(existsSync(join(tg, 'watcher.lock')));
    const code = await new Promise((r) => { c.on('exit', r); });
    assert.equal(code, 0);
    const [until, who] = readFileSync(polled, 'utf8').split(' ');
    assert.equal(who, 'watcher');
    assert.ok(Number(until) > Date.now() && Number(until) <= Date.now() + 60000);
    assert.ok(!existsSync(join(tg, 'watcher.lock')));
    assert.match(readFileSync(join(tg, 'watcher.log'), 'utf8'), /plugin moved/u);
    assert.ok(!readFileSync(join(tg, 'watcher.log'), 'utf8').includes(TOKEN));
  });
  await check('runWatcher: a lock taken over by another pid stops the old one at its next beat, leaving the new owner\'s lock alone', async () => {
    writeFileSync(polled, '0 nobody');
    const script = `const W = await import(${JSON.stringify(pathToFileURL(join(here, 'watcher.mts')).href)}); process.exitCode = await W.runWatcher({ root: ${JSON.stringify(fakeRoot)}, api: ${JSON.stringify(api)} })`;
    const c = spawn(process.execPath, ['--input-type=module', '-e', script], { env: process.env, stdio: 'ignore' });
    const exited = new Promise((r) => { c.on('exit', r); });
    const f = join(tg, 'watcher.lock');
    for (let i = 0; i < 40 && !existsSync(f); i++) await sleep(250);
    assert.ok(existsSync(f), 'the watcher took the lock');
    writeFileSync(f, `${process.pid} ${Date.now()}`);
    const code = await Promise.race([exited, sleep(15000).then(() => 'still running')]);
    if (code === 'still running') c.kill();
    assert.equal(code, 0);
    assert.equal(readFileSync(f, 'utf8').split(' ')[0], String(process.pid));
    assert.match(readFileSync(join(tg, 'watcher.log'), 'utf8'), /watcher\.lock is not mine/u);
    rmSync(f, { force: true });
  });
  process.stdout.write(`${passed} passed, 0 failed\n`);
} finally {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
