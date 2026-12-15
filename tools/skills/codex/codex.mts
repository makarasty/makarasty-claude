#!/usr/bin/env node
// codex.mts - runs OpenAI's Codex CLI headless for a second model's opinion or a picture, inside Codex's usage limit.
//
//   limits                                   the 5-hour and weekly use, and when each resets
//   ask    --from FILE [--cwd DIR] [--image F]...
//                                            the prompt in FILE; prints Codex's final answer. Without --cwd Codex starts in
//                                            an empty folder; it can still read other files on the disk when told to
//   review (--base BRANCH | --commit SHA | --uncommitted) [--cwd DIR]
//                                            Codex's own code review of a git repo (default: the current folder)
//   image  <out.png|.jpg|.webp> --from FILE  the picture FILE describes, copied to <out>
//   common: --model M (default: the first model Codex's picker lists) --effort minimal|low|medium|high|xhigh (default
//           high, image low) --timeout MIN (ask/review 20, image 10; at most 120) --force (run past the budget)
//           --private-ok (point review, --cwd or --image at a repo that keeps private data; only on the person's word)
//
// Exit 0 = done, 1 = Codex failed or timed out, 2 = refused (budget, a secret or private data), 3 = no Codex CLI,
// 4 = bad arguments.
//
// What Codex can do in a run (measured 2026-12-15 [M132]): read any file on the disk, write none (read-only sandbox),
// reach the network from Codex itself only. Its shell commands get a dead proxy and a core environment, so node, curl
// and git in them cannot connect and see no tokens from the environment; a program that ignores proxy settings still
// can. The person's Codex config is ignored (its plugins, MCP servers and hooks cost start-up and tokens).
// The CLI: $CODEX_CLI, else codex.exe on PATH, else the newest one bundled with the Codex desktop app. Codex's data
// folder: $CODEX_HOME, else ~/.codex. Self-check: node codex-selftest.mts
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { find as findSecret } from '../../hooks/secrets.mts';

type Env = Readonly<Record<string, string | undefined>>;

export interface Window {
  readonly used: number;
  readonly minutes: number;
  readonly resetsAt: number;
}

export interface Limits {
  readonly short?: Window | undefined;
  readonly week?: Window | undefined;
  readonly plan?: string | undefined;
  readonly seen: string;
  readonly source: 'live' | 'log';
}

export interface Usage {
  input: number;
  cached: number;
  output: number;
}

export interface Events extends Usage {
  threadId?: string;
  answer?: string;
  readonly errors: string[];
}

// The owner wants Codex's spare limit used, not his own Codex work starved (2026-12-15, «пока есть лимит ... экономно»).
// A run is let in only when the 5-hour window stays under 70% with this run's estimate and the runs other chats have in
// flight added, and the week is no further ahead than the share of the week gone plus 15 points.
export const BUDGET = { short: 70, weekLead: 15, weekCap: 85 } as const;
// Points of the 5-hour window per run: 7 native reviews moved it 31 points, the largest (1,523 lines) about 7 [M132].
export const COST: Readonly<Record<string, number>> = { review: 6, ask: 1, image: 2 };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export const codexHome = (env: Env = process.env): string => env['CODEX_HOME'] ?? join(homedir(), '.codex');

function newest(paths: readonly string[]): string | undefined {
  let best: string | undefined;
  let at = -1;
  for (const p of paths) {
    try {
      const t = statSync(p).mtimeMs;
      if (t > at) {
        at = t;
        best = p;
      }
    } catch {
      // vanished between listing and stat
    }
  }
  return best;
}

export function findCli(env: Env = process.env): string | undefined {
  const given = env['CODEX_CLI'];
  if (given !== undefined && given !== '') return existsSync(given) ? given : undefined;
  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';
  // Only absolute PATH entries: a relative one would run a codex.exe planted in whatever folder the chat is in.
  for (const dir of (env['PATH'] ?? env['Path'] ?? '').split(delimiter)) {
    if (isAbsolute(dir) && existsSync(join(dir, exe))) return join(dir, exe);
  }
  // The desktop app keeps its CLI in a folder named by a hash that changes with each app update.
  const bin = join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'OpenAI', 'Codex', 'bin');
  try {
    return newest(readdirSync(bin).map((d) => join(bin, d, exe)).filter((p) => existsSync(p)));
  } catch {
    return undefined;
  }
}

// models_cache.json is what Codex's model picker shows, newest flagship first; a hidden model is never picked.
export function pickModel(home: string): string | undefined {
  try {
    const o: unknown = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8'));
    const list = isObj(o) && Array.isArray(o['models']) ? o['models'] : [];
    for (const m of list) {
      if (isObj(m) && m['visibility'] === 'list' && typeof m['slug'] === 'string') return m['slug'];
    }
  } catch {
    // no cache yet: Codex picks its own default
  }
  return undefined;
}

function windowOf(used: unknown, minutes: unknown, resetsAt: unknown, now: number): Window | undefined {
  const u = num(used);
  const m = num(minutes);
  const r = num(resetsAt);
  if (u === undefined || m === undefined || r === undefined) return undefined;
  // A window that has reset since the reading is empty again.
  return { used: r * 1000 <= now ? 0 : u, minutes: m, resetsAt: r };
}

// Windows are told apart by length, not by their place in the answer: a day or less is the short one.
function sortWindows(ws: readonly (Window | undefined)[]): { short?: Window | undefined; week?: Window | undefined } {
  const out: { short?: Window | undefined; week?: Window | undefined } = {};
  for (const w of ws) {
    if (w === undefined) continue;
    if (w.minutes <= 1440) out.short = w;
    else out.week = w;
  }
  return out;
}

export function limitsFromLine(line: string, now = Date.now()): Limits | undefined {
  if (!line.includes('"rate_limits"')) return undefined;
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return undefined;
  }
  const payload = isObj(o) ? o['payload'] : undefined;
  const rl = isObj(payload) ? payload['rate_limits'] : undefined;
  if (!isObj(rl)) return undefined;
  const w = (v: unknown): Window | undefined => (isObj(v) ? windowOf(v['used_percent'], v['window_minutes'], v['resets_at'], now) : undefined);
  const seen = isObj(o) && typeof o['timestamp'] === 'string' ? o['timestamp'] : '';
  return { ...sortWindows([w(rl['primary']), w(rl['secondary'])]), plan: typeof rl['plan_type'] === 'string' ? rl['plan_type'] : undefined, seen, source: 'log' };
}

export function limitsFromRpc(result: unknown, now = Date.now()): Limits | undefined {
  const rl = isObj(result) ? result['rateLimits'] : undefined;
  if (!isObj(rl)) return undefined;
  const w = (v: unknown): Window | undefined => (isObj(v) ? windowOf(v['usedPercent'], v['windowDurationMins'], v['resetsAt'], now) : undefined);
  return { ...sortWindows([w(rl['primary']), w(rl['secondary'])]), plan: typeof rl['planType'] === 'string' ? rl['planType'] : undefined, seen: new Date(now).toISOString(), source: 'live' };
}

function tail(file: string, bytes: number): string {
  const buf = readFileSync(file);
  return buf.subarray(Math.max(0, buf.length - bytes)).toString('utf8');
}

// Session logs live in sessions/YYYY/MM/DD/rollout-<time>-<thread id>.jsonl; newest names first.
function logs(home: string, max: number): string[] {
  const root = join(home, 'sessions');
  const desc = (d: string): string[] => {
    try {
      return readdirSync(d).sort().reverse();
    } catch {
      return [];
    }
  };
  const out: string[] = [];
  const days = desc(root).flatMap((y) => desc(join(root, y)).flatMap((m) => desc(join(root, y, m)).map((d) => join(root, y, m, d))));
  for (const day of days) {
    out.push(...desc(day).filter((f) => f.endsWith('.jsonl')).map((f) => join(day, f)));
    if (out.length >= max) return out.slice(0, max);
  }
  return out;
}

// The fallback when the app server does not answer: the latest usage line by its own time across recent logs. A long
// thread started yesterday can hold a newer line than a log named this morning.
export function readLimits(home: string, now = Date.now()): Limits | undefined {
  let best: Limits | undefined;
  for (const f of logs(home, 40)) {
    let text: string;
    try {
      text = tail(f, 512 * 1024);
    } catch {
      continue;
    }
    for (const line of text.split('\n').reverse()) {
      const l = limitsFromLine(line, now);
      if (l === undefined) continue;
      if (best === undefined || l.seen > best.seen) best = l;
      break;
    }
  }
  return best;
}

// A window missing from the live answer is taken from the log, so a partial answer never switches the guard off.
export function merge(live: Limits | undefined, log: Limits | undefined): Limits | undefined {
  if (live === undefined) return log;
  return { ...live, short: live.short ?? log?.short, week: live.week ?? log?.week };
}

export function sessionUsage(home: string, sessionId: string, sinceMs = 0): Usage | undefined {
  const u: Usage = { input: 0, cached: 0, output: 0 };
  let found = false;
  // `codex exec review` writes the review into a child thread's log, whose session_meta names the parent, and its
  // --json stream reports 0 tokens; so a run's tokens are the last running total of every log of its session.
  for (const f of logs(home, 200)) {
    let text: string;
    try {
      if (statSync(f).mtimeMs < sinceMs) continue;
      text = readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    const nl = text.indexOf('\n');
    if (!(nl < 0 ? text : text.slice(0, nl)).includes(sessionId)) continue;
    for (const line of text.split('\n').reverse()) {
      if (!line.includes('"total_token_usage"')) continue;
      try {
        const o: unknown = JSON.parse(line);
        const info = isObj(o) && isObj(o['payload']) ? o['payload']['info'] : undefined;
        const t = isObj(info) ? info['total_token_usage'] : undefined;
        if (isObj(t)) {
          u.input += num(t['input_tokens']) ?? 0;
          u.cached += num(t['cached_input_tokens']) ?? 0;
          u.output += num(t['output_tokens']) ?? 0;
          found = true;
          break;
        }
      } catch {
        // a line cut mid-write
      }
    }
  }
  return found ? u : undefined;
}

// Runs in flight across chats: one file per running script, so parallel chats see each other's reservations.
const INFLIGHT = (env: Env = process.env): string => env['CODEX_INFLIGHT_DIR'] ?? join(tmpdir(), 'makarasty-codex-inflight');
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return isObj(e) && e['code'] === 'EPERM';
  }
};
export function reserved(dir: string, self: number, now = Date.now()): number {
  let sum = 0;
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const n of names) {
    const pid = Number.parseInt(n, 10);
    if (!Number.isFinite(pid) || pid === self) continue;
    try {
      const o: unknown = JSON.parse(readFileSync(join(dir, n), 'utf8'));
      // A record older than the longest run allowed is a crashed run's leftover, even if its PID was reused.
      if (isObj(o) && alive(pid) && now - (num(o['at']) ?? 0) < 125 * 60e3) sum += num(o['points']) ?? 0;
    } catch {
      // half-written or gone
    }
  }
  return sum;
}

export function overBudget(l: Limits | undefined, points: number, others: number, now = Date.now()): string | undefined {
  if (l?.short !== undefined && l.short.used + others + points > BUDGET.short) {
    return `the 5-hour window is at ${l.short.used}%${others > 0 ? ` with ${others} points held by runs in other chats` : ''}; this run needs about ${points} more and the stop is ${BUDGET.short}% (resets ${when(l.short.resetsAt)})`;
  }
  if (l?.week !== undefined) {
    const span = l.week.minutes * 60e3;
    const gone = Math.min(1, Math.max(0, (now - (l.week.resetsAt * 1000 - span)) / span));
    const cap = Math.min(BUDGET.weekCap, Math.round(gone * 100) + BUDGET.weekLead);
    if (l.week.used >= cap) return `the week is at ${l.week.used}%, ahead of its pace (${cap}% at ${Math.round(gone * 100)}% of the week gone); resets ${when(l.week.resetsAt)}`;
  }
  return undefined;
}

const pad = (n: number): string => String(n).padStart(2, '0');
export function when(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function describe(l: Limits | undefined): string {
  if (l === undefined) return 'limits: unknown (the app server did not answer and no session log has a reading)';
  const w = (name: string, x: Window | undefined): string => (x === undefined ? `${name} ?` : `${name} ${x.used}% used, resets ${when(x.resetsAt)}`);
  const src = l.source === 'live' ? 'live' : `from a session log of ${l.seen.slice(0, 16).replace('T', ' ')} UTC`;
  return `limits: ${w('5h', l.short)} · ${w('week', l.week)}${l.plan === undefined ? '' : ` · plan ${l.plan}`} (${src})`;
}

export function parseEvents(jsonl: string): Events {
  const ev: Events = { input: 0, cached: 0, output: 0, errors: [] };
  for (const line of jsonl.split('\n')) {
    if (line.trim() === '') continue;
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObj(o)) continue;
    if (o['type'] === 'thread.started' && typeof o['thread_id'] === 'string') ev.threadId = o['thread_id'];
    const item = o['item'];
    if (o['type'] === 'item.completed' && isObj(item)) {
      if (item['type'] === 'agent_message' && typeof item['text'] === 'string') ev.answer = item['text'];
      // Codex reports its own config notes (skills over budget, unstable features) as error items; they are not failures.
      if (item['type'] === 'error' && typeof item['message'] === 'string' && !/skills context budget|Under-development features/u.test(item['message'])) ev.errors.push(item['message']);
    }
    if ((o['type'] === 'turn.failed' || o['type'] === 'error') && isObj(o['error']) && typeof o['error']['message'] === 'string') ev.errors.push(o['error']['message']);
    if (o['type'] === 'error' && typeof o['message'] === 'string') ev.errors.push(o['message']);
    const u = o['usage'];
    if (o['type'] === 'turn.completed' && isObj(u)) {
      ev.input += num(u['input_tokens']) ?? 0;
      ev.cached += num(u['cached_input_tokens']) ?? 0;
      ev.output += num(u['output_tokens']) ?? 0;
    }
  }
  return ev;
}

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp']);
export function newestImage(home: string, threadId: string): string | undefined {
  const dir = join(home, 'generated_images', threadId);
  try {
    return newest(readdirSync(dir).filter((f) => IMAGE.has(extname(f).toLowerCase())).map((f) => join(dir, f)));
  } catch {
    return undefined;
  }
}

// A repo keeps private data when its CLAUDE.md or AGENTS.md says it holds patient or personal data. Codex reads what
// it likes inside a folder it is pointed at, and a screenshot of such an app may show real records.
const PRIVATE = /\b(PHI|HIPAA|GDPR)\b|patient (data|information|records)|personal data|customer data/iu;
export function privateRepo(dir: string): string | undefined {
  for (let d = resolve(dir); ; d = dirname(d)) {
    for (const f of ['CLAUDE.md', 'AGENTS.md']) {
      try {
        const m = PRIVATE.exec(readFileSync(join(d, f), 'utf8'));
        if (m) return `${join(d, f)} says "${m[0]}"`;
      } catch {
        // no such file here
      }
    }
    if (existsSync(join(d, '.git')) || dirname(d) === d) return undefined;
  }
}

const EMAIL = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/giu;
// What in a prompt must not reach another vendor: a live-looking secret anywhere (the secret-guard hook's patterns),
// and in a private-data project an e-mail address that is not an example one.
export function promptLeak(text: string, isPrivate: boolean): string | undefined {
  const hit = findSecret(text);
  if (hit !== null) return `the prompt holds what looks like a ${hit.kind} (${hit.mask})`;
  if (isPrivate) {
    for (const m of text.matchAll(EMAIL)) {
      if (!/@(example\.(com|org|net)|localhost|test\.|.*\.test$|.*\.invalid$)/iu.test(m[0])) return `the prompt holds an e-mail address (${m[0].slice(0, 3)}...) in a project that keeps private data`;
    }
  }
  return undefined;
}

interface Ran {
  readonly out: string;
  readonly err: string;
  readonly code: number | null;
  readonly timedOut: boolean;
  readonly ms: number;
}

let current: ChildProcess | undefined;
function killTree(p: ChildProcess | undefined): void {
  if (p?.pid === undefined || p.exitCode !== null) return;
  // Codex starts shells of its own; the whole tree goes, or they outlive the run.
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
  else p.kill('SIGKILL');
}

function runCli(cli: string, args: readonly string[], input: string, cwd: string, timeoutMs: number): Promise<Ran> {
  const t0 = Date.now();
  return new Promise((res) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let settled = false;
    let p: ChildProcess;
    try {
      // With no prompt to send, stdin is closed: Codex would wait on an open pipe for one.
      p = spawn(cli, args, { cwd, windowsHide: true, stdio: [input === '' ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    } catch (e) {
      res({ out, err: e instanceof Error ? e.message : String(e), code: -1, timedOut, ms: 0 });
      return;
    }
    current = p;
    const done = (code: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      current = undefined;
      res({ out, err, code, timedOut, ms: Date.now() - t0 });
    };
    const t = setTimeout(() => {
      timedOut = true;
      killTree(p);
      // A grandchild that survived the kill can hold the pipes open; the run ends anyway.
      setTimeout(() => {
        done(null);
      }, 5000);
    }, timeoutMs);
    p.stdout?.on('data', (d: Buffer) => {
      out += d.toString('utf8');
    });
    p.stderr?.on('data', (d: Buffer) => {
      err += d.toString('utf8');
    });
    p.stdin?.on('error', () => undefined);
    p.on('error', (e) => {
      err += `\n${e.message}`;
      done(-1);
    });
    // `codex exec` can stay alive holding its pipes while a process it started still runs (openai/codex#50141):
    // after Codex itself exits, the output it wrote is waited for a few seconds, not for that process.
    p.on('exit', (code) => {
      setTimeout(() => {
        done(code);
      }, 3000);
    });
    p.on('close', (code) => {
      done(code);
    });
    p.stdin?.end(input, 'utf8');
  });
}

// Read the limits through the app server: account/rateLimits/read answers from the account with no model call
// (about 1.6 s here). The session logs miss what the person spent in the app since the last logged run.
export function liveLimits(cli: string, timeoutMs = 15000): Promise<{ limits?: Limits | undefined; why?: string | undefined }> {
  return new Promise((res) => {
    let p: ChildProcess;
    try {
      p = spawn(cli, ['app-server', '-c', 'mcp_servers={}', '--disable', 'plugins', '--disable', 'apps', '--disable', 'hooks'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (e) {
      res({ why: e instanceof Error ? e.message : String(e) });
      return;
    }
    let buf = '';
    let done = false;
    const finish = (r: { limits?: Limits | undefined; why?: string | undefined }): void => {
      if (done) return;
      done = true;
      clearTimeout(t);
      killTree(p);
      res(r);
    };
    const t = setTimeout(() => {
      finish({ why: `no answer in ${timeoutMs / 1000} s` });
    }, timeoutMs);
    const send = (o: unknown): void => {
      if (p.stdin?.writable === true) p.stdin.write(`${JSON.stringify(o)}\n`);
    };
    p.stdin?.on('error', () => undefined);
    p.on('error', (e) => {
      finish({ why: e.message });
    });
    p.on('close', () => {
      finish({ why: 'the app server exited without an answer' });
    });
    p.stdout?.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let k = buf.indexOf('\n'); k >= 0; k = buf.indexOf('\n')) {
        const line = buf.slice(0, k);
        buf = buf.slice(k + 1);
        let o: unknown;
        try {
          o = JSON.parse(line);
        } catch {
          continue;
        }
        // A reply has an id and no method; a request or notification from the server has a method.
        if (!isObj(o) || o['method'] !== undefined) continue;
        if (o['id'] === 0) {
          send({ method: 'initialized' });
          send({ method: 'account/rateLimits/read', id: 1 });
        } else if (o['id'] === 1) {
          const l = limitsFromRpc(o['result']);
          finish(l === undefined ? { why: `the app server answered ${JSON.stringify(o['error'] ?? o['result']).slice(0, 200)}` } : { limits: l });
        }
      }
    });
    send({ method: 'initialize', id: 0, params: { clientInfo: { name: 'makarasty-codex', title: 'makarasty codex skill', version: '1' } } });
  });
}

async function readAll(cli: string, home: string): Promise<Limits | undefined> {
  const live = await liveLimits(cli);
  if (live.limits === undefined) console.error(`limits: live reading failed (${live.why ?? '?'}); using the newest session log`);
  return merge(live.limits, readLimits(home));
}

interface Opts {
  from?: string | undefined;
  cwd?: string | undefined;
  model?: string | undefined;
  effort?: string | undefined;
  timeout?: number | undefined;
  base?: string | undefined;
  commit?: string | undefined;
  uncommitted: boolean;
  force: boolean;
  privateOk: boolean;
  readonly images: string[];
  readonly rest: string[];
}

const VALUED = new Set(['--from', '--cwd', '--model', '--effort', '--base', '--commit', '--image', '--timeout']);
export function parseArgs(argv: readonly string[]): Opts | string {
  const o: Opts = { uncommitted: false, force: false, privateOk: false, images: [], rest: [] };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k] ?? '';
    if (a === '--force') o.force = true;
    else if (a === '--uncommitted') o.uncommitted = true;
    else if (a === '--private-ok') o.privateOk = true;
    else if (VALUED.has(a)) {
      const v = argv[k + 1];
      if (v === undefined || v.startsWith('--')) return `${a} needs a value`;
      k++;
      if (a === '--from') o.from = v;
      else if (a === '--cwd') o.cwd = v;
      else if (a === '--model') o.model = v;
      else if (a === '--effort') o.effort = v;
      else if (a === '--base') o.base = v;
      else if (a === '--commit') o.commit = v;
      else if (a === '--image') o.images.push(v);
      else o.timeout = Number(v);
    } else if (a.startsWith('--')) return `unknown flag ${a}`;
    else o.rest.push(a);
  }
  if (o.effort !== undefined && !['minimal', 'low', 'medium', 'high', 'xhigh'].includes(o.effort)) return `--effort must be minimal, low, medium, high or xhigh, not ${o.effort}`;
  if (o.timeout !== undefined && !(o.timeout > 0 && o.timeout <= 120)) return '--timeout takes minutes, from above 0 to 120';
  return o;
}

// Instructions every run carries. The sandbox and the dead proxy are on purpose; a secret Codex reads on the way stays
// out of its answer, which lands in a chat transcript.
const RULES = 'You are consulted for a second opinion from another coding agent. Your sandbox is read-only and your shell commands have no network on purpose: do not try to get around either. Never quote secrets you come across (keys, tokens, passwords, .env values) in your answer.';
const IMAGE_ASK = 'Make exactly one picture with your image generation tool for the request below. Run no shell command: the caller copies the picture itself. Then reply with one line saying what the picture shows.\n\nRequest:\n';
const DEAD = 'http://127.0.0.1:9';

export function codexArgs(verb: string, o: Opts, model: string | undefined, effort: string, last: string): string[] {
  const proxy = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'].map((k) => `${k}="${DEAD}"`).join(',');
  const args = ['exec', '--json', '--ignore-user-config', '--skip-git-repo-check', '-s', 'read-only',
    '-c', `model_reasoning_effort="${effort}"`,
    // The skills catalog off: 19.7K -> 13.4K input tokens on a one-word ask [M132].
    '-c', 'skills.include_instructions=false',
    '-c', 'mcp_servers={}',
    '-c', 'shell_environment_policy.inherit="core"',
    '-c', `shell_environment_policy.set={${proxy},NO_PROXY="",no_proxy="",NODE_USE_ENV_PROXY="1"}`,
    '-c', `developer_instructions=${JSON.stringify(RULES)}`,
    '--disable', 'plugins', '--disable', 'apps', '--disable', 'hooks', '-o', last];
  if (process.platform === 'win32') args.push('-c', 'windows.sandbox="unelevated"');
  if (model !== undefined) args.push('-m', model);
  if (verb === 'review') {
    args.push('review');
    if (o.base !== undefined) args.push('--base', o.base);
    if (o.commit !== undefined) args.push('--commit', o.commit);
    if (o.uncommitted) args.push('--uncommitted');
  } else {
    // -i takes every value after it, so the prompt marker goes first (openai/codex#30106, #40545).
    args.push('-');
    for (const img of o.images) args.push('-i', resolve(img));
  }
  return args;
}

function fail(code: number, msg: string): number {
  console.error(msg);
  return code;
}

async function main(argv: readonly string[]): Promise<number> {
  const verb = argv[0] ?? '';
  const home = codexHome();
  const cli = findCli();
  if (verb === 'limits') {
    console.log(describe(cli === undefined ? readLimits(home) : await readAll(cli, home)));
    return 0;
  }
  if (!['ask', 'review', 'image'].includes(verb)) return fail(4, 'usage: codex.mts limits | ask --from FILE [--cwd DIR] [--image F] | review --base B|--commit SHA|--uncommitted [--cwd DIR] | image <out.png> --from FILE');
  const o = parseArgs(argv.slice(1));
  if (typeof o === 'string') return fail(4, o);
  if (cli === undefined) return fail(3, 'no Codex CLI: install the Codex desktop app, or set CODEX_CLI to a codex.exe (an npm install keeps one under node_modules/@openai/codex/vendor)');
  if (verb === 'review' && [o.base, o.commit, o.uncommitted ? 'x' : undefined].filter((x) => x !== undefined).length !== 1) return fail(4, 'review needs exactly one of --base BRANCH, --commit SHA, --uncommitted (it takes no --from: steer a review with ask --cwd)');
  if (verb !== 'review' && o.from === undefined) return fail(4, `${verb} needs --from FILE with the prompt (write it with the Write tool: shell quoting breaks long text)`);
  if (o.cwd !== undefined && !existsSync(o.cwd)) return fail(4, `--cwd ${o.cwd} does not exist`);
  const out = verb === 'image' ? o.rest[0] : undefined;
  if (verb === 'image' && (out === undefined || !IMAGE.has(extname(out).toLowerCase()))) return fail(4, 'image needs the output path ending in .png, .jpg, .jpeg or .webp: codex.mts image <out.png> --from FILE');
  let prompt = '';
  if (o.from !== undefined) {
    try {
      prompt = readFileSync(o.from, 'utf8');
    } catch {
      return fail(4, `cannot read --from ${o.from}`);
    }
    if (prompt.trim() === '') return fail(4, `--from ${o.from} is empty`);
  }
  const where = o.cwd === undefined ? process.cwd() : resolve(o.cwd);
  const priv = privateRepo(where);
  if (priv !== undefined && !o.privateOk && (verb === 'review' || o.cwd !== undefined || o.images.length > 0)) {
    return fail(2, `refused: ${priv}. Codex would read this repo's files or a screenshot of its data. Send only the code the question needs with ask --from (no --cwd), or pass --private-ok when the person says so.`);
  }
  const leak = promptLeak(prompt, priv !== undefined);
  if (leak !== undefined) return fail(2, `refused: ${leak}. Take it out of the prompt file and run again.`);

  const before = await readAll(cli, home);
  const points = COST[verb] ?? 1;
  const inflight = INFLIGHT();
  const stop = overBudget(before, points, reserved(inflight, process.pid));
  if (stop !== undefined && !o.force) return fail(2, `refused: ${stop}. Carry on without Codex and say so in one line; --force only when the person asks.`);
  if (before === undefined) console.error('limits unknown: running without the budget check');

  const model = o.model ?? pickModel(home);
  const effort = o.effort ?? (verb === 'image' ? 'low' : 'high');
  const scratch = mkdtempSync(join(tmpdir(), 'codex-run-'));
  const mine = join(inflight, `${process.pid}.json`);
  const stopRun = (): void => {
    killTree(current);
    rmSync(mine, { force: true });
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    process.exit(130);
  };
  process.on('SIGINT', stopRun);
  process.on('SIGTERM', stopRun);
  process.on('SIGHUP', stopRun);
  try {
    mkdirSync(inflight, { recursive: true });
    writeFileSync(mine, JSON.stringify({ verb, points, at: Date.now() }));
    const cwd = verb === 'review' || o.cwd !== undefined ? where : scratch;
    const last = join(scratch, 'answer.md');
    const minutes = o.timeout ?? (verb === 'image' ? 10 : 20);
    const t0 = Date.now();
    const r = await runCli(cli, codexArgs(verb, o, model, effort, last), verb === 'image' ? IMAGE_ASK + prompt : prompt, cwd, minutes * 60e3);
    const ev = parseEvents(r.out);
    const file = existsSync(last) ? readFileSync(last, 'utf8').trim() : '';
    const answer = file === '' ? (ev.answer ?? '').trim() : file;
    const after = merge((await liveLimits(cli)).limits, readLimits(home));
    const logged = ev.threadId === undefined ? undefined : sessionUsage(home, ev.threadId, t0 - 5000);
    const used = logged !== undefined && logged.input >= ev.input ? logged : ev;
    const tokens = used.input + used.output > 0 ? `tokens in ${used.input} (cached ${used.cached}) out ${used.output}` : 'tokens not reported';
    const moved = before?.short !== undefined && after?.short !== undefined ? ` · 5h ${before.short.used}% -> ${after.short.used}% (other chats included)` : '';
    let code = 0;
    if (r.timedOut) code = fail(1, `Codex timed out after ${minutes} min and was stopped`);
    else if (r.code !== 0 || (answer === '' && verb !== 'image')) {
      const why = [...ev.errors, ...r.err.trim().split('\n').filter((x) => !/skills scan reached/u.test(x)).slice(-5)].filter((x) => x.trim() !== '').join('\n');
      code = fail(1, `Codex failed (exit ${r.code}): ${why || 'no answer and no error'}`);
      if (/model|version|upgrade|update/iu.test(why)) console.error('If the model was refused: update the Codex app (its CLI may be too old for this model), or pass --model with an older one.');
    }
    if (code === 0 && verb === 'image' && out !== undefined) {
      const pic = ev.threadId === undefined ? undefined : newestImage(home, ev.threadId);
      if (pic === undefined) code = fail(1, 'Codex made no picture this run');
      else {
        try {
          const dest = resolve(out);
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(pic, dest);
          console.log(`picture: ${dest}`);
        } catch (e) {
          code = fail(1, `the picture is at ${pic}, but copying it to ${out} failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    if (answer !== '') console.log(answer);
    console.log(`— codex ${model ?? '(its default model)'} ${effort} · ${Math.round(r.ms / 1000)} s · ${tokens}${moved} · ${describe(after)}`);
    return code;
  } finally {
    rmSync(mine, { force: true });
    try {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
    } catch {
      // a process Codex left behind still holds the folder; the OS temp cleanup takes it later
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
