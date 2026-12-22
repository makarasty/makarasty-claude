#!/usr/bin/env node
// codex.mts - runs OpenAI's Codex CLI headless for a second model's opinion or a picture, inside Codex's usage limit.
//
//   limits                                   the 5-hour and weekly use, and when each resets
//   ask    --from FILE [--cwd DIR] [--image F]... [--audio F]... [--video F [--frames N] [--clip A-B]]
//                                            the prompt in FILE; prints Codex's final answer. Without --cwd Codex gets no
//                                            tools at all: it sees the prompt and the attached media, nothing on the disk
//   review (--base BRANCH | --commit SHA | --uncommitted) [--cwd DIR] [--packet] [--head REF] [--path P]... [--from FILE]
//                                            Codex's own code review of a git repo (default: the current folder). In a repo
//                                            that keeps private data, or with --packet, Codex gets the diff as text and no
//                                            tools (packet.mts); --path narrows it, --from adds what the diff does not show,
//                                            --head with --base reads a branch that is not checked out
//   image  <out.png|.jpg|.webp> --from FILE  the picture FILE describes, copied to <out>
//   common: --model M (default: the newest Astra; astra, sol, terra or luna = the newest of that
//           family) --effort minimal|low|medium|high|xhigh (default medium, the native review high, image low) --timeout MIN (ask/review 20, image 10; at most 120) --force (run past the 90% stop)
//           --private-ok (let Codex read a repo that keeps private data, or see its pictures; only on the person's word)
//           --made-up (the attached pictures, sound or video show no real person's data: a mockup, seeded test data)
//
// Exit 0 = done, 1 = Codex failed or timed out, 2 = refused (budget, a secret or private data), 3 = no Codex CLI,
// 4 = bad arguments.
//
// What Codex can do in a run with tools (--cwd, the native review, image; measured 2026-12-15 [M132]): read any file on the disk, write none (read-only sandbox),
// reach the network from Codex itself only. Its shell commands get a dead proxy and a core environment, so node, curl
// and git in them cannot connect and see no tokens from the environment; a program that ignores proxy settings still
// can. Private repos elsewhere on the disk are kept out by words only (privateRoots: no sandbox setting works on
// Windows): a prompt naming one is refused, and Codex is told never to open them. The person's Codex config is ignored (its plugins, MCP servers and hooks cost start-up and tokens).
// The CLI: $CODEX_CLI, else codex.exe on PATH, else the newest one bundled with the Codex desktop app. Codex's data
// folder: $CODEX_HOME, else ~/.codex. Self-check: node codex-selftest.mts
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { find as findSecret } from '../../hooks/secrets.mts';
import { findFfmpeg } from '../report/record.mts';
import { buildPacket, mask, REVIEW_ASK } from './packet.mts';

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

// The owner, 2026-12-18: spend Astra's limit freely, keep about 10% for pictures, and the line is soft («не строгие правила,
// если надо можно больше»). So asks and reviews stop at 90% of the 5-hour window (this run and the runs other chats have in
// flight added) and of the week; a picture may use the rest; --force passes the stop when an answer is worth it.
export const BUDGET = { short: 90, week: 90, image: 100 } as const;
// Points of the 5-hour window per run: 7 native reviews moved it 31 points, the largest (1,523 lines) about 7 [M132].
export const COST: Readonly<Record<string, number>> = { review: 6, ask: 1, image: 2 };
// On the plan Sol is not four times cheaper, as its price list says, but about twice: OpenAI tripled Astra's share of
// the window on 2026-12-11. Measured: Astra about 48 points a million fresh input tokens, Sol about 25 [M135].
export const promptPoints = (chars: number, model: string | undefined): number => Math.ceil(1 + ((chars / 4) * (model?.includes('astra') === false ? 25 : 48)) / 1e6);
// About 100K tokens, 4-5 points on Astra: past this a reviewer skims and the window drains, so the diff is split.
export const PACKET_MAX = 400_000;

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
// A family name (sol) takes the first model of that family, which is its newest.
export function pickModel(home: string, family = ''): string | undefined {
  try {
    const o: unknown = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8'));
    const list = isObj(o) && Array.isArray(o['models']) ? o['models'] : [];
    for (const m of list) {
      if (isObj(m) && m['visibility'] === 'list' && typeof m['slug'] === 'string' && m['slug'].includes(family)) return m['slug'];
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

export function overBudget(l: Limits | undefined, points: number, others: number, image = false): string | undefined {
  const stop = image ? BUDGET.image : BUDGET.short;
  if (l?.short !== undefined && l.short.used + others + points > stop) {
    return `the 5-hour window is at ${l.short.used}%${others > 0 ? ` with ${others} points held by runs in other chats` : ''}; this run needs about ${points} more and the stop is ${stop}% (resets ${when(l.short.resetsAt)})`;
  }
  const weekStop = image ? BUDGET.image : BUDGET.week;
  if (l?.week !== undefined && l.week.used + points / 6 > weekStop) return `the week is at ${l.week.used}% and the stop is ${weekStop}%; resets ${when(l.week.resetsAt)}`;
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
function saysPrivate(d: string): string | undefined {
  // .claude/CLAUDE.md is a project's too; the one in the home folder is the person's own, above every project
  for (const f of ['CLAUDE.md', 'AGENTS.md', ...(d === homedir() ? [] : [join('.claude', 'CLAUDE.md')])]) {
    try {
      const m = PRIVATE.exec(readFileSync(join(d, f), 'utf8'));
      if (m) return `${join(d, f)} says "${m[0]}"`;
    } catch {
      // no such file here
    }
  }
  return undefined;
}
const realPath = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
};
export function privateRepo(dir: string): string | undefined {
  // As named and as it really is: a junction or symlink into a private repo shows none of its parents by its own path.
  for (const start of new Set([resolve(dir), realPath(resolve(dir))])) {
    // Past a .git too: a repo or worktree inside a private one holds that one's material.
    for (let d = start; ; d = dirname(d)) {
      const hit = saysPrivate(d);
      if (hit !== undefined) return hit;
      if (dirname(d) === d) break;
    }
  }
  return undefined;
}

// The private repos elsewhere on the disk, which a run with tools could wander into: on 2026-12-21 an ask from an empty
// folder read a patient-data repo's docs on its own. Codex's sandbox cannot fence them off on Windows (0.179): the
// unelevated sandbox refuses any deny-read or workspace-only profile, and the elevated one rewrites folder permissions
// in a setup that hung for minutes in our probe. Projects live on the Desktop and one folder below it here.
export function privateRoots(top = join(homedir(), 'Desktop')): string[] {
  const subdirs = (d: string): string[] => {
    try {
      // a linked project counts too: its CLAUDE.md is read through the link
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => join(d, e.name));
    } catch {
      return [];
    }
  };
  // both spellings of a linked repo are named to Codex and looked for in the prompt
  return [...new Set(subdirs(top).flatMap((d) => [d, ...subdirs(d)]).filter((d) => saysPrivate(d) !== undefined).flatMap((d) => [d, realPath(d)]))];
}

// A prompt that points a run with tools at a private repo, by its path or its folder name.
export function namesPrivate(text: string, roots: readonly string[]): string | undefined {
  const t = text.replaceAll('\\', '/').toLowerCase();
  return roots.find((r) => {
    const name = basename(r).toLowerCase();
    return t.includes(r.replaceAll('\\', '/').toLowerCase()) || new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}($|[^\\w-])`, 'u').test(t);
  });
}

// The local part is capped (64 is the mail limit): unbounded, a long run of letters with no @ is quadratic, minutes on 400K.
const EMAIL = /[\w.+-]{1,64}@([\w-]+\.)+[a-z]{2,}/giu;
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
  head?: string | undefined;
  uncommitted: boolean;
  force: boolean;
  privateOk: boolean;
  madeUp: boolean;
  packet: boolean;
  video?: string | undefined;
  frames?: number | undefined;
  clip?: readonly [number, number] | undefined;
  readonly images: string[];
  readonly audio: string[];
  readonly paths: string[];
  readonly rest: string[];
}

const VALUED = new Set(['--from', '--cwd', '--model', '--effort', '--base', '--commit', '--image', '--timeout', '--audio', '--video', '--frames', '--clip', '--path', '--head']);
export function parseArgs(argv: readonly string[]): Opts | string {
  const o: Opts = { uncommitted: false, force: false, privateOk: false, madeUp: false, packet: false, images: [], audio: [], paths: [], rest: [] };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k] ?? '';
    if (a === '--force') o.force = true;
    else if (a === '--uncommitted') o.uncommitted = true;
    else if (a === '--private-ok') o.privateOk = true;
    else if (a === '--made-up') o.madeUp = true;
    else if (a === '--packet') o.packet = true;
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
      else if (a === '--head') o.head = v;
      else if (a === '--image') o.images.push(v);
      else if (a === '--audio') o.audio.push(v);
      else if (a === '--path') o.paths.push(v);
      else if (a === '--video') o.video = v;
      else if (a === '--frames') o.frames = Number(v);
      else if (a === '--clip') {
        const m = /^([\d.]+)-([\d.]+)$/u.exec(v);
        const [from, to] = [Number(m?.[1]), Number(m?.[2])];
        if (!(to > from)) return '--clip takes seconds from-to, like 3.5-6';
        o.clip = [from, to];
      }
      else o.timeout = Number(v);
    } else if (a.startsWith('--')) return `unknown flag ${a}`;
    else o.rest.push(a);
  }
  if (o.effort !== undefined && !['minimal', 'low', 'medium', 'high', 'xhigh'].includes(o.effort)) return `--effort must be minimal, low, medium, high or xhigh, not ${o.effort}`;
  if (o.timeout !== undefined && !(o.timeout > 0 && o.timeout <= 120)) return '--timeout takes minutes, from above 0 to 120';
  if (o.frames !== undefined && !(Number.isInteger(o.frames) && o.frames >= 1 && o.frames <= 60)) return '--frames takes 1 to 60';
  if (o.head !== undefined && o.base === undefined) return '--head goes with --base';
  if (o.video === undefined && (o.frames !== undefined || o.clip !== undefined)) return '--frames and --clip go with --video';
  return o;
}

// Instructions every run carries. The sandbox and the dead proxy are on purpose; a secret Codex reads on the way stays
// out of its answer, which lands in a chat transcript.
const RULES = 'You are consulted for a second opinion from another coding agent. Your sandbox is read-only and your shell commands have no network on purpose: do not try to get around either. Never quote secrets you come across (keys, tokens, passwords, .env values) in your answer.';
const CLOSED = 'You are consulted for a second opinion from another coding agent. You have no tools in this run: answer from the message and its attachments, start no other agents, and say what is missing when the answer depends on it.';
const IMAGE_ASK = 'Make exactly one picture with your image generation tool for the request below. Run no shell command: the caller copies the picture itself. Then reply with one line saying what the picture shows.\n\nRequest:\n';
const DEAD = 'http://127.0.0.1:9';

// With the code-mode host off Codex has no shell, file, picture or web tool; asked to read a file by its full path it
// could not [M135]. This also ends runs like the ask that read 1.27M tokens off the disk on its own.
const NO_TOOLS = ['--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'code_mode_host'];

export function codexArgs(verb: string, o: Opts, model: string | undefined, effort: string, last: string, closed = false, deny: readonly string[] = []): string[] {
  const rules = deny.length === 0 ? RULES : `${RULES} Never open, list or search these folders or anything inside them, whatever the question: they hold private patient or customer data that may not leave this computer. If the answer needs them, say so instead: ${deny.join('; ')}`;
  const proxy = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'].map((k) => `${k}="${DEAD}"`).join(',');
  const args = ['exec', '--json', '--ignore-user-config', '--skip-git-repo-check', '-s', 'read-only',
    '-c', `model_reasoning_effort="${effort}"`,
    // The skills catalog off: 19.7K -> 13.4K input tokens on a one-word ask [M132].
    '-c', 'skills.include_instructions=false',
    '-c', 'mcp_servers={}',
    '-c', 'shell_environment_policy.inherit="core"',
    '-c', `shell_environment_policy.set={${proxy},NO_PROXY="",no_proxy="",NODE_USE_ENV_PROXY="1"}`,
    '-c', `developer_instructions=${JSON.stringify(closed ? CLOSED : rules)}`,
    '--disable', 'plugins', '--disable', 'apps', '--disable', 'hooks', ...(closed ? NO_TOOLS : []), '-o', last];
  if (process.platform === 'win32') args.push('-c', 'windows.sandbox="unelevated"');
  if (model !== undefined) args.push('-m', model);
  if (verb === 'review' && !closed) {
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

type Input = { readonly type: 'text'; readonly text: string } | { readonly type: 'localImage' | 'localAudio'; readonly path: string };

// A video goes as still frames, each after a line with its time, and its sound track. The times let Codex match the two.
function videoInputs(o: Opts, dir: string): Input[] | string {
  const src = resolve(o.video ?? '');
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfmpeg('ffprobe');
  if (ffmpeg === null || ffprobe === null) return 'no ffmpeg: set FFMPEG, or put it on PATH';
  const probe = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'csv=p=0', src], { encoding: 'utf8', windowsHide: true });
  const length = Number(/^[\d.]+$/mu.exec(probe.stdout)?.[0]);
  if (!(length > 0)) return `cannot read ${src}: ${probe.stderr.trim()}`;
  const [from, to] = [o.clip?.[0] ?? 0, Math.min(o.clip?.[1] ?? length, length)];
  if (!(to > from)) return `the video is ${length} s long: --clip starts after its end`;
  const count = o.frames ?? Math.min(24, Math.max(6, Math.ceil(to - from)));
  const out: Input[] = [];
  for (let k = 0; k < count; k++) {
    const at = from + ((k + 0.5) * (to - from)) / count;
    const path = join(dir, `f${k}.jpg`);
    spawnSync(ffmpeg, ['-v', 'error', '-ss', at.toFixed(3), '-i', src, '-frames:v', '1', '-vf', "scale='min(1024,iw)':-2", '-q:v', '4', path], { windowsHide: true });
    if (existsSync(path)) out.push({ type: 'text', text: `Frame at ${at.toFixed(2)} s:` }, { type: 'localImage', path });
  }
  if (out.length === 0) return `ffmpeg took no frame from ${src}`;
  if (probe.stdout.includes('audio')) {
    const path = join(dir, 'sound.mp3');
    const r = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(from), '-t', String(to - from), '-i', src, '-vn', '-ac', '1', '-b:a', '96k', path], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) return `the sound track failed: ${r.stderr.trim()}`;
    out.push({ type: 'text', text: `The sound track; its 0 s is ${from} s of the video:` }, { type: 'localAudio', path });
  }
  return out;
}

// The app server reads the person's config, and an empty mcp_servers does not clear the servers named there: each is
// switched off by name, and a run where one still offers a tool is refused before anything is sent.
export function serversOff(home: string): string[] {
  let toml = '';
  try {
    toml = readFileSync(join(home, 'config.toml'), 'utf8');
  } catch {
    // no config: no servers
  }
  const names = new Set([...toml.matchAll(/^\s*\[mcp_servers\.("[^"]+"|[\w-]+)/gmu)].map((m) => m[1] ?? ''));
  return [...names].flatMap((n) => ['-c', `mcp_servers.${n}.enabled=false`]);
}

// codex exec takes pictures but no sound, so a run with sound talks to the app server. No tools, nothing kept on disk.
export function runMedia(cli: string, input: readonly Input[], model: string | undefined, effort: string, cwd: string, timeoutMs: number): Promise<Ran & { usage: Usage }> {
  const t0 = Date.now();
  return new Promise((res) => {
    const usage: Usage = { input: 0, cached: 0, output: 0 };
    const p = spawn(cli, ['app-server', ...serversOff(codexHome()), '-c', 'notify=[]', '-c', 'service_tier="default"', '-c', 'skills.include_instructions=false', '-c', `developer_instructions=${JSON.stringify(CLOSED)}`, '--disable', 'plugins', '--disable', 'apps', '--disable', 'hooks', ...NO_TOOLS], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    current = p;
    let out = '';
    let buf = '';
    let settled = false;
    let threadId: unknown;
    const done = (code: number, err = '', timedOut = false): void => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      killTree(p);
      current = undefined;
      res({ out, err, code, timedOut, ms: Date.now() - t0, usage });
    };
    const t = setTimeout(() => {
      done(1, '', true);
    }, timeoutMs);
    const send = (m: unknown): void => {
      if (p.stdin.writable) p.stdin.write(`${JSON.stringify(m)}\n`);
    };
    p.stdin.on('error', () => undefined);
    p.on('error', (e) => {
      done(1, e.message);
    });
    p.on('close', () => {
      done(1, 'the app server exited without an answer');
    });
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let k = buf.indexOf('\n'); k >= 0; k = buf.indexOf('\n')) {
        const line = buf.slice(0, k);
        buf = buf.slice(k + 1);
        let m: unknown;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isObj(m)) continue;
        const params = isObj(m['params']) ? m['params'] : {};
        if (m['method'] === undefined) {
          const r = isObj(m['result']) ? m['result'] : undefined;
          if (r === undefined) done(1, JSON.stringify(m['error'] ?? m).slice(0, 500));
          else if (m['id'] === 0) {
            send({ method: 'initialized' });
            send({ id: 1, method: 'thread/start', params: { model, cwd, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true } });
          } else if (m['id'] === 1) {
            threadId = isObj(r['thread']) ? r['thread']['id'] : undefined;
            send({ id: 2, method: 'mcpServerStatus/list', params: {} });
          } else if (m['id'] === 2) {
            const servers = Array.isArray(r['data']) ? r['data'].filter(isObj) : undefined;
            const open = servers?.filter((x) => !isObj(x['tools']) || Object.keys(x['tools']).length > 0).map((x) => String(x['name']));
            if (open?.length === 0) send({ id: 3, method: 'turn/start', params: { threadId, effort, input } });
            else done(1, `stopped before sending: tools are still on (${open?.join(', ') ?? 'no server list'})`);
          }
        } else if (m['method'] === 'item/completed' && isObj(params['item']) && params['item']['type'] === 'agentMessage' && typeof params['item']['text'] === 'string') {
          out = params['item']['text'];
        } else if (m['method'] === 'thread/tokenUsage/updated' && isObj(params['tokenUsage']) && isObj(params['tokenUsage']['total'])) {
          const u = params['tokenUsage']['total'];
          usage.input = num(u['inputTokens']) ?? 0;
          usage.cached = num(u['cachedInputTokens']) ?? 0;
          usage.output = num(u['outputTokens']) ?? 0;
        } else if (m['method'] === 'turn/completed' && isObj(params['turn'])) {
          const e = params['turn']['error'];
          if (isObj(e)) done(1, typeof e['message'] === 'string' ? e['message'] : JSON.stringify(e));
          else done(0);
        }
      }
    });
    send({ id: 0, method: 'initialize', params: { clientInfo: { name: 'makarasty-codex', title: 'makarasty codex skill', version: '1' } } });
  });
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
  if (!['ask', 'review', 'image'].includes(verb)) return fail(4, 'usage: codex.mts limits | ask --from FILE [--cwd DIR] [--image F] [--audio F] [--video F] | review --base B|--commit SHA|--uncommitted [--cwd DIR] | image <out.png> --from FILE');
  const o = parseArgs(argv.slice(1));
  if (typeof o === 'string') return fail(4, o);
  if (cli === undefined) return fail(3, 'no Codex CLI: install the Codex desktop app, or set CODEX_CLI to a codex.exe (an npm install keeps one under node_modules/@openai/codex/vendor)');
  if (verb === 'review' && [o.base, o.commit, o.uncommitted ? 'x' : undefined].filter((x) => x !== undefined).length !== 1) return fail(4, 'review needs exactly one of --base BRANCH, --commit SHA, --uncommitted');
  if (verb !== 'review' && o.from === undefined) return fail(4, `${verb} needs --from FILE with the prompt (write it with the Write tool: shell quoting breaks long text)`);
  if (o.cwd !== undefined && !existsSync(o.cwd)) return fail(4, `--cwd ${o.cwd} does not exist`);
  const out = verb === 'image' ? o.rest[0] : undefined;
  if (verb === 'image' && (out === undefined || !IMAGE.has(extname(out).toLowerCase()))) return fail(4, 'image needs the output path ending in .png, .jpg, .jpeg or .webp: codex.mts image <out.png> --from FILE');
  const media = [...o.images, ...o.audio, ...(o.video === undefined ? [] : [o.video])];
  if (verb !== 'ask' && media.length > 0) return fail(4, 'pictures, sound and video go with ask');
  for (const m of media) if (!existsSync(m)) return fail(4, `${m} does not exist`);
  if (o.cwd !== undefined && (o.audio.length > 0 || o.video !== undefined)) return fail(4, 'sound and video go without --cwd: put the code they need into the prompt');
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
  // The material can come from a private project while --cwd names another one.
  const material = priv ?? [process.cwd(), ...[...(o.from === undefined ? [] : [o.from]), ...media].map((f) => resolve(f))].map(privateRepo).find((x) => x !== undefined);
  const packet = verb === 'review' && (o.packet || (priv !== undefined && !o.privateOk));
  if (verb === 'review' && !packet && (o.from !== undefined || o.paths.length > 0 || o.head !== undefined)) return fail(4, '--from, --path and --head go with --packet: the native review reads the checked-out repo itself');
  if (priv !== undefined && !o.privateOk && o.cwd !== undefined && !packet) {
    return fail(2, `refused: ${priv}. Codex would read this repo's files. Send only the code the question needs with ask --from (no --cwd), or pass --private-ok when the person says so.`);
  }
  const closed = packet || (verb === 'ask' && o.cwd === undefined);
  const deny = closed || o.privateOk ? [] : privateRoots();
  const named = namesPrivate(prompt, deny);
  if (named !== undefined) {
    return fail(2, `refused: the prompt names ${named}, a repo with private data that Codex can read in a run with tools. Leave out --cwd and send only the code the question needs, or pass --private-ok when the person says so.`);
  }
  if (material !== undefined && !o.privateOk && !o.madeUp && media.length > 0) {
    return fail(2, `refused: ${material}, and a picture, sound or video of it may show a real person. Pass --made-up when it is a mockup or seeded test data, or --private-ok when the person says so.`);
  }
  if (material !== undefined) {
    const m = mask(prompt);
    if (m.masked > 0) console.error(`${m.masked} contacts or ids masked in the prompt`);
    prompt = m.text;
  }
  if (packet) {
    let pk: ReturnType<typeof buildPacket>;
    try {
      pk = buildPacket(where, { base: o.base, head: o.head, commit: o.commit, paths: o.paths });
    } catch (e) {
      return fail(4, `git could not make the diff: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (pk.files.length === 0) return fail(4, `no source file in this diff${pk.skipped.length > 0 ? ` (left out: ${pk.skipped.join(', ')})` : ''}`);
    if (pk.secret !== undefined) return fail(2, `refused: ${pk.secret}. Review the other files with --path.`);
    if (pk.text.length > PACKET_MAX) return fail(4, `the diff is ${Math.round(pk.text.length / 1000)}K characters, past ${PACKET_MAX / 1000}K. Review it in parts with --path.`);
    console.error(`packet: ${pk.files.length} files, ${Math.round(pk.text.length / 1000)}K characters, ${pk.masked} contacts or ids masked${pk.skipped.length > 0 ? `; not sent: ${pk.skipped.join(', ')}` : ''}`);
    const note = promptLeak(prompt, false);
    if (note !== undefined) return fail(2, `refused: ${note}. Take it out of the notes and run again.`);
    prompt = `${REVIEW_ASK}${prompt === '' ? '' : `\nWhat the diff does not show:\n${prompt}\n`}\nThe diff:\n${pk.text}`;
  }
  // A packet was searched file by file above, where a test's made-up key passes.
  const leak = packet ? undefined : promptLeak(prompt, material !== undefined);
  if (leak !== undefined) return fail(2, `refused: ${leak}. Take it out of the prompt file and run again.`);

  const before = await readAll(cli, home);
  // Astra for every job: the owner does not want Sol for now (2026-12-17), though it measured as good on the native review [M135].
  const family = /^(astra|sol|terra|luna)$/u;
  if (o.model !== undefined && family.test(o.model) && pickModel(home, o.model) === undefined) return fail(4, `Codex lists no ${o.model} model now; leave --model out`);
  const want = o.model ?? 'astra';
  const model = family.test(want) ? (pickModel(home, want) ?? pickModel(home)) : want;
  const points = verb === 'ask' || packet ? promptPoints(prompt.length, model) : (COST[verb] ?? 1);
  const inflight = INFLIGHT();
  const stop = overBudget(before, points, reserved(inflight, process.pid), verb === 'image');
  if (stop !== undefined && !o.force) return fail(2, `refused: ${stop}. The last 10% is kept for pictures: carry on without Codex and say so in one line, or pass --force when this answer matters more, and say that.`);
  if (before === undefined) console.error('limits unknown: running without the budget check');

  const effort = o.effort ?? (verb === 'image' ? 'low' : verb === 'review' && !packet ? 'high' : 'medium');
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
    const cwd = closed || verb === 'image' ? scratch : where;
    const last = join(scratch, 'answer.md');
    const minutes = o.timeout ?? (verb === 'image' ? 10 : 20);
    const t0 = Date.now();
    const sound = o.audio.length > 0 || o.video !== undefined;
    const clip = o.video === undefined ? [] : videoInputs(o, scratch);
    if (typeof clip === 'string') return fail(1, clip);
    const r: Ran & { usage?: Usage } = sound
      ? await runMedia(cli, [{ type: 'text', text: prompt }, ...o.images.map((path) => ({ type: 'localImage' as const, path: resolve(path) })), ...clip, ...o.audio.map((path) => ({ type: 'localAudio' as const, path: resolve(path) }))], model, effort, cwd, minutes * 60e3)
      : await runCli(cli, codexArgs(verb, o, model, effort, last, closed, deny), verb === 'image' ? IMAGE_ASK + prompt : prompt, cwd, minutes * 60e3);
    const ev: Events = r.usage === undefined ? parseEvents(r.out) : { ...r.usage, answer: r.out, errors: [] };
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
