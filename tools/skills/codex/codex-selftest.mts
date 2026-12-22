#!/usr/bin/env node
// codex-selftest.mts - the parts of codex.mts that decide something, against a temporary Codex data folder. No network.
//   node tools/skills/codex/codex-selftest.mts           a few seconds
//   node tools/skills/codex/codex-selftest.mts --live    also one real `ask` through the Codex CLI (about 1 point of the 5-hour window)
// Exit 0 = every check passed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { codexArgs, describe, findCli, limitsFromLine, limitsFromRpc, merge, namesPrivate, newestImage, overBudget, parseArgs, parseEvents, pickModel, privateRepo, privateRoots, promptLeak, promptPoints, readLimits, reserved, runMedia, serversOff, sessionUsage } from './codex.mts';
import { buildPacket, mask, sendable } from './packet.mts';

const script = join(resolve(import.meta.dirname), 'codex.mts');
const tmp = mkdtempSync(join(tmpdir(), 'codex-selftest-'));
let n = 0;
const check = (name: string, f: () => void): void => {
  f();
  n++;
  console.log(`ok ${name}`);
};
const now = Date.now();
const later = Math.floor(now / 1000) + 3600;
const rl = (short: number, week: number, at = '2026-12-15T19:47:37.591Z', resets = later): string =>
  JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 600, output_tokens: 50 } }, rate_limits: { primary: { used_percent: short, window_minutes: 300, resets_at: resets }, secondary: { used_percent: week, window_minutes: 10080, resets_at: resets }, plan_type: 'team' } } });
const meta = (id: string, session: string): string => JSON.stringify({ type: 'session_meta', payload: { id, session_id: session } });
const opts = (argv: string[]): Exclude<ReturnType<typeof parseArgs>, string> => {
  const o = parseArgs(argv);
  if (typeof o === 'string') assert.fail(o);
  return o;
};

try {
  check('a log line gives both windows and the plan', () => {
    const l = limitsFromLine(rl(23, 4));
    assert.deepEqual([l?.short?.used, l?.week?.used, l?.plan, l?.source], [23, 4, 'team', 'log']);
    assert.equal(limitsFromLine('{"type":"other"}'), undefined);
    assert.equal(limitsFromLine('{"rate_limits": broken'), undefined);
  });
  check('the app server answer reads the same; windows go by length, not by order', () => {
    const swapped = { rateLimits: { primary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: later }, secondary: { usedPercent: 42, windowDurationMins: 300, resetsAt: later }, planType: 'team' } };
    const l = limitsFromRpc(swapped);
    assert.deepEqual([l?.short?.used, l?.week?.used, l?.source], [42, 7, 'live']);
    assert.equal(limitsFromRpc({ error: 'x' }), undefined);
  });
  check('a window that reset since the reading counts as 0', () => {
    assert.equal(limitsFromLine(rl(90, 50, undefined, 1000))?.short?.used, 0);
  });
  check('a window missing from the live answer comes from the log', () => {
    const live = limitsFromRpc({ rateLimits: { primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: later } } });
    const m = merge(live, limitsFromLine(rl(55, 33)));
    assert.deepEqual([m?.short?.used, m?.week?.used, m?.source], [10, 33, 'live']);
    assert.equal(merge(undefined, undefined), undefined);
  });

  const home = join(tmp, 'home');
  const day = (d: string): string => {
    const p = join(home, 'sessions', '2026', '12', d);
    mkdirSync(p, { recursive: true });
    return p;
  };
  // The thread named yesterday still writes: its reading is the newest by time.
  writeFileSync(join(day('14'), 'rollout-2026-12-14T10-00-00-old.jsonl'), `${meta('old', 'old')}\n${rl(60, 9, '2026-12-15T20:00:00.000Z')}\n`);
  writeFileSync(join(day('15'), 'rollout-2026-12-15T09-00-00-aaa.jsonl'), `${meta('aaa', 'aaa')}\n${rl(41, 6, '2026-12-15T19:00:00.000Z')}\n{"type":"x"}\n`);
  writeFileSync(join(day('15'), 'rollout-2026-12-15T09-00-01-bbb.jsonl'), `${meta('bbb', 'aaa')}\n${rl(42, 6, '2026-12-15T19:01:00.000Z')}\n`);
  writeFileSync(join(day('15'), 'rollout-2026-12-15T09-00-02-ccc.jsonl'), `${meta('ccc', 'ccc')}\n`);
  check('the log fallback takes the newest reading by its time, not by file name', () => {
    assert.equal(readLimits(home)?.short?.used, 60);
    assert.equal(readLimits(join(tmp, 'none')), undefined);
    assert.match(describe(readLimits(home)), /5h 60% used.*week 9% used.*plan team \(from a session log/u);
    assert.match(describe(undefined), /unknown/u);
  });
  check('a session counts its own log and its child thread logs, nobody else', () => {
    assert.deepEqual(sessionUsage(home, 'aaa'), { input: 2000, cached: 1200, output: 100 });
    assert.equal(sessionUsage(home, 'ccc'), undefined, 'no total in its logs: not reported, not 0');
    assert.equal(sessionUsage(home, 'aaa', now + 60e3), undefined, 'logs older than the run are skipped');
  });

  check('the 5-hour stop is 90%, counting this run and the runs in flight; a picture may use the rest', () => {
    assert.equal(overBudget(limitsFromLine(rl(80, 1)), 6, 0), undefined);
    assert.match(overBudget(limitsFromLine(rl(85, 1)), 6, 0) ?? '', /5-hour window is at 85%.*about 6 more.*90%/u);
    assert.match(overBudget(limitsFromLine(rl(80, 1)), 1, 12) ?? '', /12 points held by runs in other chats/u);
    assert.equal(overBudget(limitsFromLine(rl(92, 1)), 2, 0, true), undefined, 'the last 10% is for pictures');
    assert.match(overBudget(limitsFromLine(rl(99, 1)), 2, 0, true) ?? '', /stop is 100%/u);
    assert.equal(overBudget(undefined, 6, 0), undefined, 'no reading at all is no reason to refuse');
  });
  check('the week stops at 90%, a picture at 100%', () => {
    const weekAt = (used: number, image = false): string | undefined =>
      overBudget(limitsFromRpc({ rateLimits: { secondary: { usedPercent: used, windowDurationMins: 10080, resetsAt: later } } }, now), 6, 0, image);
    assert.equal(weekAt(80), undefined, 'no pace limit: early heavy use is fine');
    assert.match(weekAt(90) ?? '', /week is at 90% and the stop is 90%/u);
    assert.equal(weekAt(90, true), undefined);
  });
  check('runs in flight: live records count, dead or stale ones and this run do not', () => {
    const dir = join(tmp, 'inflight');
    mkdirSync(dir);
    writeFileSync(join(dir, `${process.pid}.json`), JSON.stringify({ points: 6, at: now }));
    writeFileSync(join(dir, `${process.ppid}.json`), JSON.stringify({ points: 6, at: now }));
    writeFileSync(join(dir, '999999.json'), JSON.stringify({ points: 6, at: now }));
    writeFileSync(join(dir, `${process.ppid}9.json`), 'half');
    assert.equal(reserved(dir, process.pid, now), 6, 'the parent (alive) counts; self, a dead PID and a broken file do not');
    assert.equal(reserved(dir, process.pid, now + 130 * 60e3), 0, 'a record older than the longest run is a leftover');
    assert.equal(reserved(join(tmp, 'nodir'), 1), 0);
  });

  check('the model is the first one the picker lists, never a hidden one', () => {
    writeFileSync(join(home, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'secret', visibility: 'hide' }, { slug: 'gpt-x', visibility: 'list' }, { slug: 'gpt-y', visibility: 'list' }] }));
    assert.equal(pickModel(home), 'gpt-x');
    assert.equal(pickModel(join(tmp, 'none')), undefined);
    assert.equal(pickModel(home, '-y'), 'gpt-y', 'a family name takes its first model');
    assert.equal(pickModel(home, 'luna'), undefined);
  });
  check('a long prompt is booked by its length, a cheaper model for less', () => {
    assert.equal(promptPoints(2000, 'gpt-x-astra'), 2);
    assert.equal(promptPoints(400_000, 'gpt-x-astra'), 6);
    assert.equal(promptPoints(400_000, 'gpt-x-sol'), 4);
  });

  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';
  check('the CLI: CODEX_CLI, then an absolute PATH entry, then the newest app bundle', () => {
    const pathDir = join(tmp, 'path');
    mkdirSync(pathDir);
    writeFileSync(join(pathDir, exe), '');
    const bin = join(tmp, 'local', 'OpenAI', 'Codex', 'bin');
    for (const [h, t] of [['old', 1_000_000], ['new', 2_000_000]] as const) {
      mkdirSync(join(bin, h), { recursive: true });
      writeFileSync(join(bin, h, exe), '');
      utimesSync(join(bin, h, exe), t, t);
    }
    assert.equal(findCli({ CODEX_CLI: join(pathDir, exe) }), join(pathDir, exe));
    assert.equal(findCli({ CODEX_CLI: join(tmp, 'missing.exe') }), undefined, 'a named CLI that is missing is not replaced by a guess');
    assert.equal(findCli({ PATH: pathDir, LOCALAPPDATA: join(tmp, 'local') }), join(pathDir, exe));
    assert.equal(findCli({ PATH: `.${process.platform === 'win32' ? ';' : ':'}path`, LOCALAPPDATA: join(tmp, 'local') }), join(bin, 'new', exe), 'relative PATH entries are skipped');
    assert.equal(findCli({ PATH: '', LOCALAPPDATA: join(tmp, 'nothing') }), undefined);
  });

  check('events: thread, last answer, tokens; config notes are not errors', () => {
    const ev = parseEvents([
      '{"type":"thread.started","thread_id":"t1"}',
      '{"type":"item.completed","item":{"type":"error","message":"Exceeded skills context budget. All skill descriptions were removed"}}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"first"}}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"OK"}}',
      'not json',
      '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":5}}',
    ].join('\n'));
    assert.deepEqual([ev.threadId, ev.answer, ev.input, ev.cached, ev.output, ev.errors.length], ['t1', 'OK', 100, 40, 5, 0]);
    const bad = parseEvents('{"type":"turn.failed","error":{"message":"model not supported"}}\n{"type":"error","message":"stream closed"}');
    assert.deepEqual(bad.errors, ['model not supported', 'stream closed']);
  });

  check('the picture is the newest image of that thread', () => {
    const dir = join(home, 'generated_images', 't1');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.png'), 'a');
    writeFileSync(join(dir, 'b.png'), 'b');
    writeFileSync(join(dir, 'notes.txt'), 'x');
    utimesSync(join(dir, 'a.png'), 1_000_000, 1_000_000);
    assert.equal(newestImage(home, 't1'), join(dir, 'b.png'));
    assert.equal(newestImage(home, 'none'), undefined);
  });

  check('arguments', () => {
    const o = opts(['--image', 'a.png', '--image', 'b.png', '--effort', 'low', 'out.png']);
    assert.deepEqual([o.images, o.effort, o.rest], [['a.png', 'b.png'], 'low', ['out.png']]);
    assert.equal(typeof parseArgs(['--bogus']), 'string');
    assert.equal(typeof parseArgs(['--effort', 'max']), 'string');
    assert.equal(typeof parseArgs(['--timeout', '0']), 'string');
    assert.equal(typeof parseArgs(['--timeout', '500']), 'string', 'over two hours is refused (setTimeout would overflow far later)');
    assert.equal(typeof parseArgs(['--cwd']), 'string', 'a flag with no value is refused, not ignored');
    assert.equal(typeof parseArgs(['--from', '--force']), 'string');
    const v = opts(['--video', 'v.mp4', '--clip', '3.5-6', '--frames', '12', '--audio', 'a.mp3', '--path', 'src', '--packet', '--made-up']);
    assert.deepEqual([v.video, v.clip, v.frames, v.audio, v.paths, v.packet, v.madeUp], ['v.mp4', [3.5, 6], 12, ['a.mp3'], ['src'], true, true]);
    for (const bad of [['--video', 'v', '--clip', '6-3'], ['--video', 'v', '--frames', '61'], ['--frames', '3']]) assert.equal(typeof parseArgs(bad), 'string', bad.join(' '));
  });
  check('Codex arguments: read-only, no network for its commands, the prompt before the images', () => {
    const a = codexArgs('ask', opts(['--image', 'x.png']), 'gpt-x', 'high', 'last.md');
    const s = a.join(' ');
    for (const want of ['-s read-only', '--ignore-user-config', 'mcp_servers={}', 'shell_environment_policy.inherit="core"', 'HTTPS_PROXY="http://127.0.0.1:9"', 'NODE_USE_ENV_PROXY="1"', 'skills.include_instructions=false', '-m gpt-x']) assert.ok(s.includes(want), want);
    assert.ok(a.indexOf('-') < a.indexOf('-i'), '-i swallows what follows it');
    const r = codexArgs('review', opts(['--base', 'main']), undefined, 'high', 'last.md');
    assert.deepEqual(r.slice(r.indexOf('review')), ['review', '--base', 'main']);
    assert.ok(!r.includes('-'), 'review takes no prompt marker: it conflicts with --base');
    assert.ok(!s.includes('code_mode_host'), 'an ask with --cwd keeps its tools');
  });
  check('a closed run has every tool off and sends the diff as a prompt, not as a native review', () => {
    const a = codexArgs('review', opts(['--base', 'main']), 'gpt-x', 'high', 'last.md', true);
    for (const f of ['shell_tool', 'unified_exec', 'code_mode_host']) assert.equal(a[a.indexOf(f) - 1], '--disable', f);
    assert.ok(a.includes('-') && !a.includes('review'));
  });

  const repo = join(tmp, 'clinic');
  mkdirSync(join(repo, '.git'), { recursive: true });
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'CLAUDE.md'), '# Clinic\n## Rule 0 - user and patient data is KEPT\n');
  const plain = join(tmp, 'plain');
  mkdirSync(join(plain, '.git'), { recursive: true });
  writeFileSync(join(plain, 'CLAUDE.md'), '# Tools\nNo data here.\n');
  check('a repo whose CLAUDE.md speaks of patient or personal data is private, from any folder inside it', () => {
    assert.match(privateRepo(join(repo, 'src')) ?? '', /patient data/u);
    assert.equal(privateRepo(plain), undefined);
    mkdirSync(join(repo, 'tmp', 'other', '.git'), { recursive: true });
    assert.match(privateRepo(join(repo, 'tmp', 'other')) ?? '', /patient data/u, 'a repo nested in a private one is private');
  });
  check('private repos elsewhere on the disk: a prompt naming one is caught, and Codex is told to stay out of them', () => {
    assert.deepEqual(privateRoots(tmp), [repo]);
    const win = repo.replaceAll('/', '\\');
    for (const p of [`read ${win}\\docs\\a.md`, `read ${win.replaceAll('\\', '/').toUpperCase()}/a.md`, 'what does the clinic repo say?', 'see clinic/docs']) assert.equal(namesPrivate(p, [repo]), repo, p);
    for (const p of ['a clinical question', 'the clinic-old folder', 'nothing here']) assert.equal(namesPrivate(p, [repo]), undefined, p);
    const a = codexArgs('ask', opts(['--cwd', plain]), 'gpt-x', 'high', 'last.md', false, [repo]);
    assert.ok(a.some((x) => x.startsWith('developer_instructions=') && x.includes('Never open, list or search') && x.includes(JSON.stringify(repo).slice(1, -1))));
    assert.ok(!codexArgs('ask', opts([]), 'gpt-x', 'high', 'last.md', true, [repo]).join(' ').includes('Never open'), 'a run with no tools needs no fence');
  });
  check('a junction into a private repo is private, by the folder it is in and as a project of its own', () => {
    const desk = join(tmp, 'desk');
    mkdirSync(desk);
    symlinkSync(join(repo, 'src'), join(tmp, 'into-src'), 'junction');
    symlinkSync(repo, join(desk, 'linked'), 'junction');
    assert.match(privateRepo(join(tmp, 'into-src')) ?? '', /patient data/u);
    const roots = privateRoots(desk);
    assert.ok(roots.includes(join(desk, 'linked')), roots.join());
    assert.equal(namesPrivate('what is in desk/linked?', roots), join(desk, 'linked'));
  });
  check('a long run of letters is searched in linear time', () => {
    const run = 'A'.repeat(2e5);
    const t = Date.now();
    mask(run);
    assert.equal(promptLeak(run, true), undefined);
    assert.ok(Date.now() - t < 10e3, `${Date.now() - t} ms`);
  });
  check('a repo that says it in .claude/CLAUDE.md is private too', () => {
    const d = join(tmp, 'dotclaude');
    mkdirSync(join(d, '.claude'), { recursive: true });
    writeFileSync(join(d, '.claude', 'CLAUDE.md'), 'Holds patient records.\n');
    assert.match(privateRepo(d) ?? '', /patient records/u);
  });
  // Built at run time so this file holds no token-shaped literal for the secret guard to stop.
  const token = `ghp_${Array.from({ length: 36 }, (_, i) => 'Zq8Lr2Vt7Kp4Nw9Hs3Jd6Fb1Gm5Xc0QyWu'.charAt((i * 7) % 34)).join('')}`;
  check('a prompt with a live-looking secret is refused; an e-mail only in a private project', () => {
    assert.match(promptLeak(`token = ${token}`, false) ?? '', /GitHub token/u);
    assert.equal(promptLeak('mail ann.lee@clinicmail.org about it', false), undefined);
    assert.match(promptLeak('mail ann.lee@clinicmail.org about it', true) ?? '', /e-mail address/u);
    assert.equal(promptLeak('see user@example.com and a@b.test', true), undefined, 'example addresses pass');
  });

  check('a packet: source files only, context, masks, untracked files; nothing from data folders', () => {
    for (const [f, want] of [['server/src/a.ts', true], ['x/A.vue', true], ['db/1.sql', true], ['notes.md', false], ['a.json', false], ['p.csv', false], ['.env', false], ['test/fixtures/p.ts', false], ['tmp/a.ts', false]] as const) assert.equal(sendable(f), want, f);
    const all = (text: string, diff = false): string => mask(text, diff).text.replace(/ \d+>/gu, '>');
    assert.equal(all('ann.lee@clinicmail.org 123-45-6789 1EG4-TE5-MK73 user@example.com a@b.test 2026-12-17 1765990000000 v1.20.180'), '<email> <ssn> <medicare id> user@example.com a@b.test 2026-12-17 1765990000000 v1.20.180');
    for (const p of ['415-555-0134', '(415) 555-0134', '+14155550134', '+1(415) 555-0134', '+1415-555-0134', '+1 4155550134', '1-415-555-0134', '415.555.0134']) assert.equal(all(`x ${p} y`), 'x <phone> y', p);
    assert.equal(all("to: '4155550134', at: 4155550134, id: '1000000055'"), "to: '<phone>', at: 4155550134, id: '1000000055'", 'bare digits only inside quotes, with a real area code');
    assert.equal(all(String.raw`"Call:\n415-555-0134"`), String.raw`"Call:\n<phone>"`);
    assert.equal(all('1EG4 TE5 MK73 1eg4te5mk73'), '<medicare id> <medicare id>');
    assert.equal(all('postgres://app:pa55@10.0.0.5/db'), 'postgres://<login>@10.0.0.5/db');
    assert.equal(all('-415-555-0134\n-123-45-6789\n+@app.route("/x")', true), '-<phone>\n-<ssn>\n+@app.route("/x")', 'the sign of a diff line is no part of the value');
    assert.equal(mask("same('1EG4TE5MK73', '1EG4TE5MK72', '1EG4TE5MK73')").text, "same('<medicare id 1>', '<medicare id 2>', '<medicare id 1>')", 'distinct values stay distinct');
    const r = join(tmp, 'real');
    mkdirSync(join(r, 'src'), { recursive: true });
    const git = (...a: string[]): void => {
      assert.equal(spawnSync('git', ['-C', r, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', ...a], { windowsHide: true }).status, 0, a.join(' '));
    };
    git('init', '-q', '-b', 'main');
    const lines = Array.from({ length: 60 }, (_, i) => `const v${i} = ${i};`);
    writeFileSync(join(r, 'CLAUDE.md'), 'patient data is kept\n');
    writeFileSync(join(r, 'src', '[id].ts'), lines.join('\n'));
    writeFileSync(join(r, 'people.csv'), 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    lines[30] = "const owner = 'ann.lee@clinicmail.org';";
    writeFileSync(join(r, 'src', '[id].ts'), lines.join('\n'));
    writeFileSync(join(r, 'people.csv'), 'Ann Lee\n');
    writeFileSync(join(r, 'src', 'fresh.ts'), 'export const fresh = 1;\n');
    const un = buildPacket(join(r, 'src'), { paths: [] });
    assert.deepEqual([un.files, un.skipped, un.masked], [['src/[id].ts', 'src/fresh.ts'], ['people.csv'], 1]);
    assert.ok(un.text.includes('const v0 = 0;') && un.text.includes('fresh = 1') && un.text.includes("'<email 1>'"), un.text);
    assert.ok(!un.text.includes('Ann Lee') && !un.text.includes('clinicmail'));
    assert.deepEqual(buildPacket(r, { paths: ['src/fresh.ts'] }).files, ['src/fresh.ts']);
    mkdirSync(join(r, 'lib'));
    assert.deepEqual(buildPacket(join(r, 'lib'), { paths: [] }).files, un.files, 'untracked files count from the root, not from the folder');
    assert.deepEqual(buildPacket(join(r, 'src'), { paths: ['fresh.ts'] }).files, ['src/fresh.ts'], '--path is read from the folder');
    writeFileSync(join(r, 'dump.sql'), "insert into p values ('Ann Lee');\n");
    writeFileSync(join(r, 'src', 'wide.ts'), Buffer.from("const a = 'ann.lee@clinicmail.org';", 'utf16le'));
    assert.deepEqual([...buildPacket(r, { paths: [] }).skipped].sort(), ['dump.sql', 'people.csv', 'src/wide.ts'], 'an untracked dump and a UTF-16 file stay here');
    rmSync(join(r, 'dump.sql'));
    rmSync(join(r, 'src', 'wide.ts'));
    const pem = [`-----BEGIN ${['RSA', 'PRIVATE', 'KEY'].join(' ')}-----`, 'MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun', `-----END ${['RSA', 'PRIVATE', 'KEY'].join(' ')}-----`].join('\n');
    writeFileSync(join(r, 'src', 'key.ts'), pem);
    git('add', 'src/key.ts');
    git('commit', '-q', '-m', 'key', '--only', 'src/key.ts');
    rmSync(join(r, 'src', 'key.ts'));
    assert.match(buildPacket(r, { paths: [] }).secret ?? '', /src\/key\.ts.*private key/u, 'a key in a removed line is found');
    git('rm', '-q', 'src/key.ts');
    git('commit', '-q', '-m', 'no key', '--only', 'src/key.ts');
    git('checkout', '-q', '-b', 'change');
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    assert.deepEqual(buildPacket(r, { base: 'main', paths: [] }).files, buildPacket(r, { commit: 'HEAD', paths: [] }).files);
    assert.deepEqual(buildPacket(r, { base: 'main', paths: [] }).files, ['src/[id].ts', 'src/fresh.ts']);
    git('tag', '-a', 'v1', '-m', 'told by Ann Lee');
    assert.ok(!buildPacket(r, { commit: 'v1', paths: [] }).text.includes('Ann Lee'), 'a tag brings its commit, not its message');
    git('checkout', '-q', 'main');
    assert.deepEqual(buildPacket(r, { base: 'main', head: 'change', paths: [] }).files, ['src/[id].ts', 'src/fresh.ts'], 'a branch that is not checked out');
    git('checkout', '-q', 'change');
  });

  const cli = (args: string[], env: Record<string, string>, cwd = tmp): { code: number | null; err: string } => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: { ...process.env, CODEX_INFLIGHT_DIR: join(tmp, 'inflight2'), ...env }, windowsHide: true, timeout: 60e3 });
    return { code: r.status, err: r.stderr };
  };
  const promptFile = join(tmp, 'prompt.md');
  writeFileSync(promptFile, 'Is this plan sound?');
  const fake = { CODEX_CLI: process.execPath, CODEX_HOME: home };
  check('the script refuses before spending: no CLI 3, bad calls 4', () => {
    assert.equal(cli(['ask', '--from', promptFile], { CODEX_CLI: join(tmp, 'missing.exe'), CODEX_HOME: home }).code, 3);
    assert.equal(cli(['review'], fake).code, 4);
    assert.equal(cli(['ask'], fake).code, 4, 'ask needs --from');
    assert.equal(cli(['ask', '--from', join(tmp, 'nope.md')], fake).code, 4);
    assert.equal(cli(['ask', '--from', promptFile, '--cwd', join(tmp, 'nope')], fake).code, 4);
    assert.equal(cli(['image', 'src/app.ts', '--from', promptFile], fake).code, 4, 'an image never overwrites a non-image file');
  });
  check('private repos, secrets and the budget refuse with 2', () => {
    const full = join(tmp, 'full');
    mkdirSync(join(full, 'sessions', '2026', '12', '15'), { recursive: true });
    writeFileSync(join(full, 'sessions', '2026', '12', '15', 'rollout-x.jsonl'), `${rl(95, 10, new Date(now).toISOString())}\n`);
    const r = cli(['ask', '--from', promptFile, '--cwd', repo], fake);
    assert.equal(r.code, 2);
    assert.match(r.err, /patient data.*--private-ok/su);
    const shot = cli(['ask', '--from', promptFile, '--image', promptFile], fake, repo);
    assert.equal(shot.code, 2);
    assert.match(shot.err, /--made-up/u);
    assert.equal(cli(['ask', '--from', promptFile, '--image', join(repo, 'CLAUDE.md')], fake, plain).code, 2, 'a picture from a private folder counts wherever the chat is');
    const real = join(tmp, 'real');
    const pk = cli(['review', '--base', 'main'], { ...fake, CODEX_HOME: join(tmp, 'full') }, real);
    assert.match(pk.err, /packet: 2 files, .*1 contacts or ids masked; not sent: people\.csv/u, 'a review in a private repo goes as a packet, not refused');
    assert.equal(cli(['review', '--base', 'main', '--path', 'src'], fake, plain).code, 4, 'the native review cannot be narrowed');
    // The scan reads the real Desktop, so this part runs only where a private repo sits there.
    const there = privateRoots()[0];
    if (there !== undefined) {
      const probe = join(tmp, 'probe.md');
      writeFileSync(probe, `Read ${join(there, 'package.json')} and quote its first line.`);
      const empty = join(tmp, 'empty');
      mkdirSync(empty);
      const p = cli(['ask', '--cwd', empty, '--from', probe], fake, empty);
      assert.equal(p.code, 2);
      assert.match(p.err, /the prompt names .*--private-ok/su);
      // Without --cwd Codex gets no tools, so naming the repo is no refusal; the full budget stops it before spending.
      assert.match(cli(['ask', '--from', probe], { ...fake, CODEX_HOME: join(tmp, 'full') }, empty).err, /^(?![\s\S]*the prompt names)[\s\S]*5-hour window/u);
    }
    const secret = join(tmp, 'secret.md');
    writeFileSync(secret, `why does ${token} fail?`);
    assert.equal(cli(['ask', '--from', secret], fake).code, 2);
    const b = cli(['ask', '--from', promptFile], { CODEX_CLI: process.execPath, CODEX_HOME: full });
    assert.equal(b.code, 2);
    assert.match(b.err, /live reading failed.*refused: the 5-hour window is at 95%.*kept for pictures.*--force/su);
  });

  check('every MCP server of the config is switched off by name', () => {
    const h = join(tmp, 'cfg');
    mkdirSync(h);
    writeFileSync(join(h, 'config.toml'), '[mcp_servers.node_repl]\ncommand = "x"\n[mcp_servers.node_repl.env]\nA = "1"\n# [mcp_servers.off]\n[mcp_servers."two words"]\n');
    assert.deepEqual(serversOff(h), ['-c', 'mcp_servers.node_repl.enabled=false', '-c', 'mcp_servers."two words".enabled=false']);
    assert.deepEqual(serversOff(join(tmp, 'none')), []);
  });
  // node runs the file named "app-server" in its folder, so this stands in for `codex app-server`.
  const stub = join(tmp, 'stub');
  mkdirSync(stub);
  const media = (tools: string): ReturnType<typeof runMedia> => {
    writeFileSync(join(stub, 'app-server'), `require('readline').createInterface({ input: process.stdin }).on('line', (l) => {
      const m = JSON.parse(l); const say = (o) => console.log(JSON.stringify(o));
      if (m.method === 'initialize') say({ id: m.id, result: {} });
      if (m.method === 'thread/start') say({ id: m.id, result: { thread: { id: 't' } } });
      if (m.method === 'mcpServerStatus/list') say({ id: m.id, result: { data: [{ name: 'node_repl', tools: ${tools} }] } });
      if (m.method === 'turn/start') {
        say({ id: m.id, result: {} });
        say({ method: 'item/completed', params: { item: { type: 'agentMessage', text: 'heard ' + m.params.input.length + ' in ' + m.params.threadId } } });
        say({ method: 'thread/tokenUsage/updated', params: { tokenUsage: { total: { inputTokens: 9, cachedInputTokens: 4, outputTokens: 2 } } } });
        say({ method: 'turn/completed', params: { turn: { error: null } } });
      }
    });`);
    return runMedia(process.execPath, [{ type: 'text', text: 'hi' }, { type: 'localAudio', path: 'a.mp3' }], 'm', 'low', stub, 20e3);
  };
  const heard = await media('{}');
  const open = await media('{ js: {} }');
  check('a run with sound sends only when no server offers a tool', () => {
    assert.deepEqual([heard.code, heard.out, heard.usage], [0, 'heard 2 in t', { input: 9, cached: 4, output: 2 }]);
    assert.equal(open.out, '');
    assert.match(open.err, /stopped before sending.*node_repl/u);
  });

  if (process.argv.includes('--live')) {
    check('live: one real ask through the Codex CLI', () => {
      const p = join(tmp, 'live.md');
      writeFileSync(p, 'Reply with the single word OK.');
      const r = spawnSync(process.execPath, [script, 'ask', '--from', p, '--effort', 'low', '--force'], { encoding: 'utf8', windowsHide: true, timeout: 180e3 });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^OK$/mu);
      assert.match(r.stdout, /— codex .* tokens in \d+.*\(live\)/u);
    });
  }
  console.log(`codex-selftest: ${n} checks passed`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
