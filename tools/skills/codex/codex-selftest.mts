#!/usr/bin/env node
// codex-selftest.mts - the parts of codex.mts that decide something, against a temporary Codex data folder. No network.
//   node tools/skills/codex/codex-selftest.mts           a few seconds
//   node tools/skills/codex/codex-selftest.mts --live    also one real `ask` through the Codex CLI (about 1 point of the 5-hour window)
// Exit 0 = every check passed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { codexArgs, describe, findCli, limitsFromLine, limitsFromRpc, merge, newestImage, overBudget, parseArgs, parseEvents, pickModel, privateRepo, promptLeak, readLimits, reserved, sessionUsage } from './codex.mts';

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

  check('the 5-hour stop counts this run and the runs in flight', () => {
    assert.equal(overBudget(limitsFromLine(rl(60, 1)), 6, 0), undefined);
    assert.match(overBudget(limitsFromLine(rl(65, 1)), 6, 0) ?? '', /5-hour window is at 65%.*about 6 more.*70%/u);
    assert.match(overBudget(limitsFromLine(rl(60, 1)), 1, 12) ?? '', /12 points held by runs in other chats/u);
    assert.equal(overBudget(undefined, 6, 0), undefined, 'no reading at all is no reason to refuse');
  });
  check('the week may run at most 15 points ahead of the share of it gone', () => {
    const weekAt = (used: number, goneShare: number): string | undefined => {
      const resets = Math.floor((now + (1 - goneShare) * 10080 * 60e3) / 1000);
      return overBudget(limitsFromRpc({ rateLimits: { secondary: { usedPercent: used, windowDurationMins: 10080, resetsAt: resets } } }, now), 1, 0, now);
    };
    assert.equal(weekAt(20, 0.1), undefined);
    assert.match(weekAt(26, 0.1) ?? '', /ahead of its pace \(25% at 10%/u);
    assert.match(weekAt(85, 0.99) ?? '', /\(85% at 99%/u, 'never past 85');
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
  });
  check('Codex arguments: read-only, no network for its commands, the prompt before the images', () => {
    const a = codexArgs('ask', opts(['--image', 'x.png']), 'gpt-x', 'high', 'last.md');
    const s = a.join(' ');
    for (const want of ['-s read-only', '--ignore-user-config', 'mcp_servers={}', 'shell_environment_policy.inherit="core"', 'HTTPS_PROXY="http://127.0.0.1:9"', 'NODE_USE_ENV_PROXY="1"', 'skills.include_instructions=false', '-m gpt-x']) assert.ok(s.includes(want), want);
    assert.ok(a.indexOf('-') < a.indexOf('-i'), '-i swallows what follows it');
    const r = codexArgs('review', opts(['--base', 'main']), undefined, 'high', 'last.md');
    assert.deepEqual(r.slice(r.indexOf('review')), ['review', '--base', 'main']);
    assert.ok(!r.includes('-'), 'review takes no prompt marker: it conflicts with --base');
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
  });
  // Built at run time so this file holds no token-shaped literal for the secret guard to stop.
  const token = `ghp_${Array.from({ length: 36 }, (_, i) => 'Zq8Lr2Vt7Kp4Nw9Hs3Jd6Fb1Gm5Xc0QyWu'.charAt((i * 7) % 34)).join('')}`;
  check('a prompt with a live-looking secret is refused; an e-mail only in a private project', () => {
    assert.match(promptLeak(`token = ${token}`, false) ?? '', /GitHub token/u);
    assert.equal(promptLeak('mail ann.lee@clinicmail.org about it', false), undefined);
    assert.match(promptLeak('mail ann.lee@clinicmail.org about it', true) ?? '', /e-mail address/u);
    assert.equal(promptLeak('see user@example.com and a@b.test', true), undefined, 'example addresses pass');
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
    const r = cli(['review', '--uncommitted'], fake, join(repo, 'src'));
    assert.equal(r.code, 2);
    assert.match(r.err, /patient data.*--private-ok/su);
    assert.equal(cli(['ask', '--from', promptFile, '--cwd', repo], fake).code, 2);
    const secret = join(tmp, 'secret.md');
    writeFileSync(secret, `why does ${token} fail?`);
    assert.equal(cli(['ask', '--from', secret], fake).code, 2);
    const full = join(tmp, 'full');
    mkdirSync(join(full, 'sessions', '2026', '12', '15'), { recursive: true });
    writeFileSync(join(full, 'sessions', '2026', '12', '15', 'rollout-x.jsonl'), `${rl(75, 10, new Date(now).toISOString())}\n`);
    const b = cli(['ask', '--from', promptFile], { CODEX_CLI: process.execPath, CODEX_HOME: full });
    assert.equal(b.code, 2);
    assert.match(b.err, /live reading failed.*refused: the 5-hour window is at 75%/su);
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
