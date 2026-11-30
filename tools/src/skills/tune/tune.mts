#!/usr/bin/env node
// tune.mjs - data for re-choosing the model and effort of each role. Reads this machine's transcripts and git;
// spends no model turns. Every command has a hard timeout (--timeout <s>) and the transcript scans hold one lock,
// so two heavy scans never run at once.
//
//   node tune.mjs usage   [--days 7 | --from YYYY-MM-DD --to YYYY-MM-DD]   step 1: where tokens and $ went
//   node tune.mjs quality [--days 30] [--coder <re>] [--reviewer <re>]      step 2: coder models judged by their reviews
//   node tune.mjs pick    [--n 10] [--days 60] [--repos a,b]                step 3a: blind review set, markers fixed first
//   node tune.mjs plan    <run> --arms opus:high,opus:medium,sonnet:high [--judge opus:high] [--whole 0]
//   node tune.mjs cost    <run>                                             $ per benchmark subagent (tune-run=<id>)
//   node tune.mjs score   <run>                                             unseal and tabulate, objective columns first
//   node tune.mjs open    <repo> --since YYYY-MM-DD [--files a,b] [--grep word]   is a whole-task candidate still open
//   node tune.mjs clone   <repo> <sha> <dest>                               isolated clone for a whole-task arm
//   node tune.mjs diff    [new.md] [old.md]                                 role table against the previous run
//
// Output lands in ~/.claude/makarasty/tune/ (dated). Prices come from the PRICES table of the makarasty plugin's
// scripts/fleet-analyze.mjs, the one table; --prices <file.json> adds or overrides entries for a new model.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A property of an object; anything else has none. */
const prop = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const text = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
/** `v || 0` for a JSON number that may be absent. */
const count = (v: unknown): number => (typeof v === 'number' && !Number.isNaN(v) ? v : 0);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(prop(e, 'message')));
/** A pattern the person typed on the command line: compiled as typed, without the `u` flag. */
const userRegex = (source: string, flags: string): RegExp => new RegExp(source, flags);
const errCode = (e: unknown): unknown => prop(e, 'code');

const SKILL_DIR = path.dirname(fileURLToPath(import.meta.url));
const configDir = process.env['CLAUDE_CONFIG_DIR'];
const HOME = configDir === undefined || configDir === '' ? path.join(os.homedir(), '.claude') : configDir;
const PROJECTS = path.join(HOME, 'projects');
const tuneOut = process.env['TUNE_OUT'];
export const OUT_ROOT = tuneOut === undefined || tuneOut === '' ? path.join(HOME, 'makarasty', 'tune') : tuneOut;
const DAY = 864e5;

// ------------------------------------------------------------------------------------------------ args

const argv = process.argv.slice(2);
function flag(n: string): string | undefined;
function flag(n: string, d: string | number): string;
function flag(n: string, d?: string | number): string | undefined {
  const i = argv.indexOf(n);
  const next = argv[i + 1];
  if (i >= 0 && next !== undefined) return next;
  return d === undefined ? undefined : String(d);
}
const positional = (): string[] => {
  const out: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i]?.startsWith('--') === true) {
      i++;
      continue;
    }
    out.push(argv[i] ?? '');
  }
  return out;
};
const today = (): string => new Date().toISOString().slice(0, 10);
function windowOf(defDays: number): { t0: number; t1: number } {
  const from = flag('--from');
  const to = flag('--to');
  const t1 = to === undefined || to === '' ? Date.now() : Date.parse(to) + DAY;
  const t0 = from === undefined || from === '' ? t1 - Number(flag('--days', defDays)) * DAY : Date.parse(from);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) die('bad --from/--to/--days');
  return { t0, t1 };
}
function die(msg: string, code = 2): never {
  console.error(`tune: ${msg}`);
  process.exit(code);
}

// ------------------------------------------------------------------------------------------------ guards

let lockHeld = false;
// Hard end of this run. Sync git calls cannot be interrupted by the timer, so each one gets at most the time left.
let HARD_END = Infinity;
const START = Date.now();
const LOCK = path.join(OUT_ROOT, 'scan.lock');
function guard(sec: number): void {
  HARD_END = Date.now() + sec * 1000;
  const t = setTimeout(() => {
    console.error(`TIMED OUT tune ${argv[0]} after ${sec}s`);
    releaseLock();
    process.exit(124);
  }, sec * 1000);
  t.unref();
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errCode(e) === 'EPERM';
  }
};
const orDefault = (v: number | undefined, d: number): number => (v === undefined || Number.isNaN(v) || v === 0 ? d : v);
// A lock is stale when its scan is dead, or older than twice the scan's own time limit (a hard kill leaves the file and
// Windows reuses pids). Content is "pid start ttlMs", linked into place whole so a reader never sees it empty.
export function lockStale(txt: string, mtimeMs: number, now: number, isAlive: (pid: number) => boolean = alive): boolean {
  const [pid, start, ttl] = txt.trim().split(/\s+/u).map(Number);
  // Empty or garbage: a writer may be mid-write, so only an old one is stale.
  if (pid === undefined || Number.isNaN(pid) || pid === 0) return now - mtimeMs > 10000;
  if (now - orDefault(start, mtimeMs) > orDefault(ttl, 30 * 60000)) return true;
  return !isAlive(pid);
}
// Takes the lock file judged stale while its text was `txt`: renamed to a name of ours and read; if it is not what was judged,
// another scan linked its own lock in between, so it goes back (a link never overwrites) and nothing is stolen.
// For that moment the owner's lock is missing; a third scan in that instant could take it.
export function stealLock(lock: string, txt: string): boolean {
  const mine = `${lock}.${process.pid}.${Date.now()}.stale`;
  try {
    fs.renameSync(lock, mine);
  } catch (e) {
    if (errCode(e) === 'ENOENT') return true;
    throw e;
  }
  let same = false;
  try {
    same = fs.readFileSync(mine, 'utf8') === txt;
  } catch {
    // unreadable: counts as not the lock that was judged
  }
  if (!same) {
    try {
      fs.linkSync(mine, lock);
    } catch {
      // someone linked a lock in the meantime: theirs stays
    }
  }
  fs.rmSync(mine, { force: true });
  return same;
}
function takeLock(): void {
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const tmp = `${LOCK}.${process.pid}.tmp`;
  const ttl = HARD_END === Infinity ? 30 * 60000 : 2 * (HARD_END - Date.now());
  fs.writeFileSync(tmp, `${process.pid} ${Date.now()} ${Math.round(ttl)}`);
  try {
    for (let i = 0; i < 2; i++) {
      try {
        fs.linkSync(tmp, LOCK);
        lockHeld = true;
        process.on('exit', releaseLock);
        return;
      } catch (e) {
        if (errCode(e) !== 'EEXIST') throw e;
        let txt = '';
        let m = 0;
        try {
          txt = fs.readFileSync(LOCK, 'utf8');
          m = fs.statSync(LOCK).mtimeMs;
        } catch {
          continue;
        }
        if (!lockStale(txt, m, Date.now())) {
          const owner = Number(txt.trim().split(/\s+/u)[0]);
          die(`another tune scan is running (pid ${owner === 0 || Number.isNaN(owner) ? '?' : owner}); wait for it to finish`, 3);
        }
        // A stale lock of a dead or overdue scan.
        if (!stealLock(LOCK, txt)) die('another tune scan took the lock just now; wait for it to finish', 3);
      }
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  die('could not take the scan lock', 3);
}
function releaseLock(): void {
  if (lockHeld) {
    lockHeld = false;
    try {
      fs.rmSync(LOCK, { force: true });
    } catch {
      // already gone
    }
  }
}

const left = (ms: number): number => Math.max(1000, Math.min(ms, HARD_END - Date.now()));
const git = (repo: string, args: string[], timeout = 60000): string =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: left(timeout), maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
const gitBuffer = (repo: string, args: string[], timeout = 60000): Buffer =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'buffer', timeout: left(timeout), maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
// Soft end for loops that can stop with a partial result: 85% of the hard limit, the rest is for writing it out.
const softEnd = (): number => (HARD_END === Infinity ? Infinity : START + (HARD_END - START) * 0.85);

// ------------------------------------------------------------------------------------------------ prices

export interface Price {
  in: number;
  out: number;
  cr: number;
  w5m: number;
  w1h: number;
}
export type Prices = Record<string, Price>;
const isPrice = (v: unknown): v is Price => isPlain(v) && ['in', 'out', 'cr', 'w5m', 'w1h'].every((k) => typeof v[k] === 'number');

export function parsePrices(src: string): Prices | null {
  const start = src.indexOf('const PRICES');
  if (start < 0) return null;
  const block = src.slice(start, src.indexOf('\n};', start));
  const re = /'([\w.-]+)':\s*\{\s*in:\s*([\d.]+),\s*out:\s*([\d.]+),\s*cr:\s*([\d.]+),\s*w5m:\s*([\d.]+),\s*w1h:\s*([\d.]+)\s*\}/gu;
  const p: Prices = {};
  for (const m of block.matchAll(re)) p[m[1] ?? ''] = { in: Number(m[2]), out: Number(m[3]), cr: Number(m[4]), w5m: Number(m[5]), w1h: Number(m[6]) };
  return Object.keys(p).length > 0 ? p : null;
}
const semverDesc = (a: string, b: string): number => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (orDefault(y[i], 0) !== orDefault(x[i], 0)) return orDefault(y[i], 0) - orDefault(x[i], 0);
  return 0;
};
export function findAnalyze(): string | undefined {
  const c: Array<string | undefined> = [process.env['TUNE_FLEET_ANALYZE'], path.resolve(SKILL_DIR, '../../../scripts/fleet-analyze.mjs')];
  const cache = path.join(HOME, 'plugins', 'cache', 'makarasty', 'makarasty');
  try {
    for (const v of fs
      .readdirSync(cache)
      .filter((d) => /^\d+\.\d+\.\d+$/u.test(d))
      .sort(semverDesc))
      c.push(path.join(cache, v, 'scripts', 'fleet-analyze.mjs'));
  } catch {
    // no plugin cache: the checkout's own copy is the one
  }
  return c.find((f): f is string => f !== undefined && f !== '' && fs.existsSync(f));
}
export function loadPrices(): Prices {
  const src = findAnalyze();
  const prices = src === undefined ? {} : (parsePrices(fs.readFileSync(src, 'utf8')) ?? {});
  const extra = flag('--prices');
  if (extra !== undefined && extra !== '') {
    const added: unknown = JSON.parse(fs.readFileSync(extra, 'utf8'));
    if (isPlain(added))
      for (const [model, price] of Object.entries(added)) {
        if (!isPrice(price)) die(`--prices ${extra}: "${model}" needs numbers in, out, cr, w5m and w1h`);
        prices[model] = price;
      }
  }
  if (Object.keys(prices).length === 0) die('no price table: install the makarasty plugin or pass --prices <file.json>');
  return prices;
}
export function priceOf(prices: Prices, model: string): Price | null {
  let best = '';
  for (const k of Object.keys(prices)) if (model.startsWith(k) && k.length > best.length) best = k;
  return best === '' ? null : (prices[best] ?? null);
}
export interface TokenCounts {
  model: string;
  in: number;
  out: number;
  cr: number;
  c5: number;
  c1: number;
  fast?: boolean;
}
// null = unpriced model: shown with its tokens and listed, never priced as some other model.
export function costOf(prices: Prices, r: TokenCounts): number | null {
  const p = priceOf(prices, r.model);
  if (!p) return null;
  const usdOf = (r.in * p.in + r.out * p.out + r.cr * p.cr + r.c5 * p.w5m + r.c1 * p.w1h) / 1e6;
  // Fast mode is listed at twice the standard rate.
  return r.fast === true ? usdOf * 2 : usdOf;
}

// ------------------------------------------------------------------------------------------------ transcripts

function* jsonlFiles(dir: string, sinceMs: number): Generator<string> {
  let ents: fs.Dirent[];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'tool-results') yield* jsonlFiles(p, sinceMs);
    } else if (e.name.endsWith('.jsonl')) {
      try {
        if (fs.statSync(p).mtimeMs >= sinceMs) yield p;
      } catch {
        // gone while listing
      }
    }
  }
}

/** One transcript line, with the fields this tool reads (an absent one is empty). */
interface Rec {
  type: string;
  uuid: string;
  requestId: string;
  timestamp: string;
  sessionId: string;
  cwd: string;
  isSidechain: boolean;
  isMeta: boolean;
  effort: string;
  message: { id: string; model: string; usage: Plain | null; content: unknown } | null;
}
const recOf = (o: Plain): Rec => {
  const m = o['message'];
  const usage = prop(m, 'usage');
  return {
    type: text(o['type']),
    uuid: text(o['uuid']),
    requestId: text(o['requestId']),
    timestamp: text(o['timestamp']),
    sessionId: text(o['sessionId']),
    cwd: text(o['cwd']),
    isSidechain: o['isSidechain'] === true,
    isMeta: o['isMeta'] === true,
    effort: text(o['effort']),
    message: isPlain(m) ? { id: text(m['id']), model: text(m['model']), usage: isPlain(usage) ? usage : null, content: m['content'] } : null,
  };
};
async function* records(file: string): AsyncGenerator<Rec> {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const l of rl) {
    if (l === '' || !(l.includes('"type":"assistant"') || l.includes('"type":"user"'))) continue;
    try {
      const o: unknown = JSON.parse(l);
      if (isPlain(o)) yield recOf(o);
    } catch {
      // a line cut off mid-write
    }
  }
}
const isSubFile = (f: string): boolean => f.split(path.sep).includes('subagents');
interface Meta {
  effort: string;
  agentType: string;
  toolUseId: string;
}
const readMeta = (f: string): Meta => {
  try {
    const m: unknown = JSON.parse(fs.readFileSync(f.replace(/\.jsonl$/u, '.meta.json'), 'utf8'));
    return { effort: text(prop(m, 'effort')), agentType: text(prop(m, 'agentType')), toolUseId: text(prop(m, 'toolUseId')) };
  } catch {
    return { effort: '', agentType: '', toolUseId: '' };
  }
};
const noMeta: Meta = { effort: '', agentType: '', toolUseId: '' };

export interface UsageRec extends TokenCounts {
  key: string;
  ts: number;
  fast: boolean;
}
export function usageOf(o: Rec): UsageRec | null {
  const m = o.message;
  if (o.type !== 'assistant' || m === null || m.usage === null || m.model === '' || m.model === '<synthetic>') return null;
  const u = m.usage;
  const cc = prop(u, 'cache_creation');
  const c1 = prop(cc, 'ephemeral_1h_input_tokens');
  const c5 = prop(cc, 'ephemeral_5m_input_tokens');
  const c1n = typeof c1 === 'number' ? c1 : 0;
  return {
    key: `${m.id === '' ? o.uuid : m.id}|${o.requestId}`,
    model: m.model,
    in: count(u['input_tokens']),
    out: count(u['output_tokens']),
    cr: count(u['cache_read_input_tokens']),
    c5: typeof c5 === 'number' ? c5 : Math.max(0, count(u['cache_creation_input_tokens']) - c1n),
    c1: c1n,
    fast: u['speed'] === 'fast',
    ts: Date.parse(o.timestamp),
  };
}
interface Block {
  type: string;
  text: string;
  name: string;
  id: string;
  input: Plain;
}
const blocksOf = (c: unknown): Block[] =>
  Array.isArray(c)
    ? c.filter(isPlain).map((b) => ({ type: text(b['type']), text: text(b['text']), name: text(b['name']), id: text(b['id']), input: isPlain(b['input']) ? b['input'] : {} }))
    : [];
const textOf = (c: unknown): string =>
  typeof c === 'string'
    ? c
    : blocksOf(c)
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
const short = (m: string): string => m.replace(/^claude-/u, '');
const sum = <T,>(a: readonly T[], f: (x: T) => number | null | undefined): number =>
  a.reduce((s, x) => {
    const v = f(x);
    return s + (v === null || v === undefined || Number.isNaN(v) ? 0 : v);
  }, 0);
export const median = (a: number[]): number => {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 === 1 ? (s[h] ?? 0) : ((s[h - 1] ?? 0) + (s[h] ?? 0)) / 2;
};
const usd = (x: number | null | undefined): string => (x === null || x === undefined ? 'n/a' : `$${x.toFixed(2)}`);
const mtok = (x: number): string => `${(x / 1e6).toFixed(1)}M`;
const group = <T, K>(arr: readonly T[], fn: (r: T) => K): Map<K, T[]> => {
  const g = new Map<K, T[]>();
  for (const r of arr) {
    const k = fn(r);
    const bucket = g.get(k);
    if (bucket === undefined) g.set(k, [r]);
    else bucket.push(r);
  }
  return g;
};
function writeOut(name: string, data: unknown): string {
  const dir = path.join(OUT_ROOT, today());
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 1));
  return f;
}

// ------------------------------------------------------------------------------------------------ step 1: usage

interface Call extends UsageRec {
  side: boolean;
  project: string;
  sid: string;
  agent: string;
  effort: string;
  role: string;
  usd: number | null;
  ctx: number;
}

async function cmdUsage(): Promise<void> {
  takeLock();
  const prices = loadPrices();
  const { t0, t1 } = windowOf(7);
  const recs = new Map<string, Call>();
  let files = 0;
  for (const f of jsonlFiles(PROJECTS, t0)) {
    files++;
    const project = path.relative(PROJECTS, f).split(path.sep)[0] ?? '';
    const sub = isSubFile(f);
    const meta = sub ? readMeta(f) : noMeta;
    for await (const o of records(f)) {
      const r = usageOf(o);
      if (!r || !(r.ts >= t0 && r.ts < t1)) continue;
      const old = recs.get(r.key);
      if (old) {
        old.out = Math.max(old.out, r.out);
        continue;
      }
      const side = sub || o.isSidechain;
      recs.set(r.key, {
        ...r,
        side,
        project,
        sid: o.sessionId,
        agent: sub ? f : o.sessionId,
        effort: (sub ? meta.effort : o.effort) || o.effort || 'default',
        role: side ? meta.agentType || 'subagent' : 'main',
        usd: null,
        ctx: 0,
      });
    }
  }
  const all = [...recs.values()];
  const unpriced = new Set<string>();
  for (const r of all) {
    r.usd = costOf(prices, r);
    if (r.usd === null) unpriced.add(r.model);
    r.ctx = r.in + r.cr + r.c5 + r.c1;
  }
  const tot = sum(all, (r) => r.usd);
  const byUsd = <K,>(a: [K, Call[]], b: [K, Call[]]): number => sum(b[1], (r) => r.usd) - sum(a[1], (r) => r.usd);
  const L = [`tune usage ${new Date(t0).toISOString().slice(0, 10)}..${new Date(t1 - 1).toISOString().slice(0, 10)}: ${files} files, ${all.length} calls, ${usd(tot)} API-equivalent`];
  if (unpriced.size > 0) L.push(`UNPRICED (tokens shown, $ missing; add to PRICES in fleet-analyze or --prices): ${[...unpriced].join(', ')}`);
  L.push('', 'model | in | write 5m | write 1h | cache read | out | $ | share');
  for (const [m, a] of [...group(all, (r) => r.model)].sort(byUsd))
    L.push(`${short(m)} | ${mtok(sum(a, (r) => r.in))} | ${mtok(sum(a, (r) => r.c5))} | ${mtok(sum(a, (r) => r.c1))} | ${mtok(sum(a, (r) => r.cr))} | ${mtok(sum(a, (r) => r.out))} | ${usd(sum(a, (r) => r.usd))} | ${((sum(a, (r) => r.usd) / (tot || 1)) * 100).toFixed(1)}%`);
  L.push('', 'role | model | effort | calls | sessions or agents | $ | median $ per session or agent');
  const roles = [...group(all, (r) => `${r.role}|${short(r.model)}|${r.effort}`)].sort(byUsd);
  for (const [k, a] of roles.slice(0, 30)) {
    const per = [...group(a, (r) => r.agent).values()];
    L.push(`${k.replace(/\|/gu, ' | ')} | ${a.length} | ${per.length} | ${usd(sum(a, (r) => r.usd))} | ${usd(median(per.map((p) => sum(p, (r) => r.usd))))}`);
  }
  L.push('', 'main vs subagent: $');
  L.push(`main ${usd(sum(all.filter((r) => !r.side), (r) => r.usd))} | subagent ${usd(sum(all.filter((r) => r.side), (r) => r.usd))}`);
  L.push('', 'project (top 10) | $ | share');
  for (const [p, a] of [...group(all, (r) => r.project)].sort(byUsd).slice(0, 10)) L.push(`${p.slice(-50)} | ${usd(sum(a, (r) => r.usd))} | ${((sum(a, (r) => r.usd) / (tot || 1)) * 100).toFixed(1)}%`);
  L.push('', 'main-call context | calls | $ | share');
  const main = all.filter((r) => !r.side);
  const bands: Array<[number, number, string]> = [[0, 1e5, '<100k'], [1e5, 2e5, '100-200k'], [2e5, 4e5, '200-400k'], [4e5, 7e5, '400-700k'], [7e5, Infinity, '>700k']];
  for (const [lo, hi, n] of bands) {
    const a = main.filter((r) => r.ctx >= lo && r.ctx < hi);
    L.push(`${n} | ${a.length} | ${usd(sum(a, (r) => r.usd))} | ${((sum(a, (r) => r.usd) / (tot || 1)) * 100).toFixed(1)}%`);
  }
  L.push('', 'day | $ | main $');
  const day = (r: Call): string => new Date(r.ts).toISOString().slice(0, 10);
  for (const [d, a] of [...group(all, day)].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) L.push(`${d} | ${usd(sum(a, (r) => r.usd))} | ${usd(sum(a.filter((r) => !r.side), (r) => r.usd))}`);
  const out = L.join('\n');
  console.log(out);
  console.log(`\nwritten: ${writeOut('usage.md', out)}`);
}

// ------------------------------------------------------------------------------------------------ step 2: quality

export const keyOf = (d: string | null | undefined): string | null => {
  if (d === undefined || d === null || d === '') return null;
  const m = /\btask-([0-9a-z]+)/iu.exec(d) ?? /\b(t\d+[a-z]?)\b/iu.exec(d) ?? /\b(w\d+-p\d+)\b/iu.exec(d) ?? /\b(p\d+[a-z]?)\b/iu.exec(d);
  return m?.[1] === undefined ? null : m[1].toLowerCase().replace(/(\d)[a-z]$/u, '$1');
};
// A review's verdict from its final text: findings counted as numbered or file:line bullets.
export function verdict(t: string | null | undefined): { n: number; pass: boolean } {
  if (t === undefined || t === null || t === '') return { n: 0, pass: false };
  const none = /\b(no defects|found no defects|nothing found|no findings|0 defects|zero defects)\b/iu.test(t.slice(0, 800));
  let n = 0;
  for (const l of t.split('\n')) if (/^\s*(\d+[.)]\s|[-*]\s+[`*]*[\w./:-]+\.[a-z]+:\d+|[-*]\s+\*\*)/u.test(l)) n++;
  const pass = none || (/(verdict:?\s*\**\s*(pass|accept)|^\W*(pass|accept))/iu.test(t.slice(0, 300)) && n <= 3);
  return { n: none ? 0 : n, pass };
}
export const normPath = (p: string): string => p.replace(/\\/gu, '/').split('/').filter(Boolean).slice(-3).join('/');
// Owner pushback in a main chat; an objective-ish signal that the model there got something wrong.
export const CORRECTION_RE = /не то(?![а-яё])|ты уверен|перепровер|неправильн|опять|не так(?![а-яё])|\bwrong\b|\bincorrect\b|are you sure/iu;
const SYS_RE = /^<(system-reminder|command-|local-command|task-notification|user-prompt-submit)|^\[Request interrupted|^Caveat:/u;

interface Spawn {
  ts: number;
  id: string;
  type: string;
  desc: string;
}
interface Slim {
  f: string;
  sub: boolean;
  meta: Meta;
  spawns: Spawn[];
  efiles: Set<string>;
  pfiles: string[];
  users: string[];
  final: string;
  cwd: string;
  sid: string;
  first: number;
  last: number;
  model: string;
  cost: number;
  turns: number;
  effort: string;
  dominance: number;
}

/** The first of the values that is not empty, as `a || b || c` read them. */
const firstText = (...values: Array<string | undefined>): string => values.find((v) => v !== undefined && v !== '') ?? '';
const dominant = (a: string[]): string | undefined => [...group(a, (x) => x)].sort((x, y) => y[1].length - x[1].length)[0]?.[0];
const inter = (a: Iterable<string>, b: Iterable<string>): number => {
  const s = new Set(a);
  let c = 0;
  for (const x of b) if (s.has(x)) c++;
  return c;
};

async function slimFile(f: string, prices: Prices): Promise<Slim> {
  const sub = isSubFile(f);
  const meta = sub ? readMeta(f) : noMeta;
  const msgs = new Map<string, UsageRec & { effort: string }>();
  const spawns: Spawn[] = [];
  const efiles = new Set<string>();
  const users: string[] = [];
  let pfiles: string[] = [];
  let final = '';
  let cwd = '';
  let sid = '';
  let first = 0;
  let last = 0;
  let firstUser = true;
  for await (const o of records(f)) {
    const ts = Date.parse(o.timestamp);
    if (ts) {
      if (!first) first = ts;
      last = ts;
    }
    if (sid === '' && o.sessionId !== '') sid = o.sessionId;
    if (cwd === '' && o.cwd !== '') cwd = o.cwd;
    if (o.type === 'assistant') {
      const u = usageOf(o);
      if (u) {
        const old = msgs.get(u.key);
        if (old) old.out = Math.max(old.out, u.out);
        else msgs.set(u.key, { ...u, effort: o.effort });
      }
      for (const b of blocksOf(o.message?.content)) {
        if (b.type === 'text' && b.text !== '') final = b.text;
        if (b.type !== 'tool_use') continue;
        const i = b.input;
        if (b.name === 'SubagentHandback') final = text(i['message']);
        const filePath = text(i['file_path']);
        if (/^(Edit|Write|NotebookEdit)$/u.test(b.name) && filePath !== '') efiles.add(normPath(filePath));
        if (b.name === 'Agent' || b.name === 'Task') spawns.push({ ts, id: b.id, type: text(i['subagent_type']), desc: text(i['description']) });
      }
    } else if (o.type === 'user' && o.message !== null && !o.isMeta) {
      const c = o.message.content;
      if (blocksOf(c).some((b) => b.type === 'tool_result')) continue;
      const t = textOf(c);
      if (firstUser && t !== '') {
        firstUser = false;
        pfiles = [...new Set((t.match(/[\w@.-]*(?:[\\/][\w@.[\]-]+)+\.[a-z]{1,5}\b/giu) ?? []).map(normPath))].slice(0, 200);
      }
      if (!sub && t !== '' && !SYS_RE.test(t.trim())) users.push(t.slice(0, 300));
    }
  }
  const ms = [...msgs.values()];
  const byModel = group(ms, (m) => m.model);
  const model = [...byModel].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? '';
  const effort = firstText(sub ? meta.effort : '', dominant(ms.map((m) => m.effort || 'default')), 'default');
  return {
    f,
    sub,
    meta,
    spawns,
    efiles,
    pfiles,
    users,
    final: final.slice(0, 5000),
    cwd,
    sid,
    first,
    last,
    model,
    cost: sum(ms, (m) => costOf(prices, m)),
    turns: ms.length,
    effort,
    dominance: ms.length > 0 ? ms.filter((m) => m.model === model).length / ms.length : 0,
  };
}

export interface TaskEvent {
  kind: 'C' | 'R';
  ts: number;
  key: string | null;
  efiles: string[];
  pfiles: string[];
}
export interface Task<E extends TaskEvent> {
  key: string | null;
  coders: E[];
  reviews: E[];
  efiles: Set<string>;
}

// Coder runs grouped into tasks, each task's reviews attached: same task key in the description, or edited-file overlap.
export function linkTasks<E extends TaskEvent>(events: readonly E[]): Array<Task<E>> {
  const tasks: Array<Task<E>> = [];
  const keyHit = (e: E, t: Task<E>): number => (e.key !== null && e.key !== '' && t.key === e.key ? 100 : 0);
  for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
    let best: Task<E> | null = null;
    let bs = 0;
    if (e.kind === 'C') {
      for (const t of tasks) {
        const lastReview = t.reviews.at(-1);
        // A fix round follows a review.
        if (lastReview === undefined || lastReview.ts > e.ts) continue;
        const ov = inter(e.efiles, t.efiles);
        const sc = keyHit(e, t) + ov * 3 + Math.min(inter(e.pfiles, t.efiles), 5);
        if (sc > bs && (sc >= 100 || ov >= 2 || (e.efiles.length > 0 && ov / e.efiles.length >= 0.5))) {
          bs = sc;
          best = t;
        }
      }
      if (best) {
        best.coders.push(e);
        const target = best;
        e.efiles.forEach((x) => {
          target.efiles.add(x);
        });
      } else tasks.push({ key: e.key, coders: [e], reviews: [], efiles: new Set(e.efiles) });
    } else {
      for (const t of tasks) {
        const lastCoder = t.coders.at(-1);
        if (lastCoder === undefined || lastCoder.ts > e.ts) continue;
        const sc = keyHit(e, t) + inter(e.pfiles, t.efiles) * 2;
        if (sc > bs) {
          bs = sc;
          best = t;
        }
      }
      if (best && bs >= 2) best.reviews.push(e);
    }
  }
  return tasks;
}

export interface RoleRow {
  key: string;
  n: number;
  medianUsd: number;
}
interface QualityTask {
  cwd: string;
  efiles: string[];
  first: number;
  last: number;
  nR: number;
  nC: number;
  desc: string;
}
interface QualityEvent extends TaskEvent {
  desc: string;
  sub: Slim;
}

async function cmdQuality(): Promise<void> {
  takeLock();
  const prices = loadPrices();
  const { t0 } = windowOf(30);
  const coderRe = userRegex(flag('--coder', 'coder'), 'i');
  const reviewerRe = userRegex(flag('--reviewer', 'review'), 'i');
  const mains: Slim[] = [];
  const byTool = new Map<string, Slim>();
  for (const f of jsonlFiles(PROJECTS, t0)) {
    const r = await slimFile(f, prices);
    if (r.sub) {
      if (r.meta.toolUseId !== '') byTool.set(r.meta.toolUseId, r);
    } else mains.push(r);
  }
  const reviewed: Array<{ arm: string; rev: string; n: number; fix: boolean; rounds: number; usd: number; files: number }> = [];
  const allTasks: QualityTask[] = [];
  for (const mn of mains) {
    const ev: QualityEvent[] = [];
    for (const s of mn.spawns) {
      const sub = byTool.get(s.id);
      if (!sub) continue;
      const kind = coderRe.test(s.type) ? 'C' : reviewerRe.test(s.type) ? 'R' : null;
      if (kind) ev.push({ kind, ts: s.ts, key: keyOf(s.desc), desc: s.desc, efiles: [...sub.efiles], pfiles: sub.pfiles, sub });
    }
    for (const t of linkTasks(ev)) {
      const firstCoder = t.coders[0];
      const firstReview = t.reviews[0];
      const lastEvent = t.reviews.at(-1) ?? t.coders.at(-1);
      if (firstCoder === undefined || lastEvent === undefined) continue;
      allTasks.push({ cwd: mn.cwd, efiles: [...t.efiles], first: firstCoder.ts, last: lastEvent.ts, nR: t.reviews.length, nC: t.coders.length, desc: firstCoder.desc });
      if (firstReview === undefined) continue;
      const c0 = firstCoder.sub;
      const v = verdict(firstReview.sub.final);
      reviewed.push({
        arm: `${short(c0.model)}|${c0.effort}`,
        rev: `${short(firstReview.sub.model)}|${firstReview.sub.effort}`,
        n: v.n,
        fix: !v.pass,
        rounds: t.reviews.length,
        usd: sum(t.coders, (c) => c.sub.cost) + sum(t.reviews, (r) => r.sub.cost),
        files: c0.efiles.size,
      });
    }
  }
  const L = [`tune quality, last ${flag('--days', 30)} days: ${mains.length} main chats, ${byTool.size} subagents, ${reviewed.length} reviewed coder tasks`];
  L.push('', 'coder model|effort | first reviewer | tasks | findings in first review (mean ± se) | fix needed | review rounds (mean) | median $ per task | median files');
  for (const [k, a] of [...group(reviewed, (r) => `${r.arm} | ${r.rev}`)].sort((x, y) => y[1].length - x[1].length)) {
    const ns = a.map((r) => r.n);
    const mean = sum(ns, (x) => x) / ns.length;
    const se = ns.length > 1 ? Math.sqrt(sum(ns, (x) => (x - mean) ** 2) / (ns.length - 1) / ns.length) : 0;
    L.push(`${k} | ${a.length} | ${mean.toFixed(1)} ± ${se.toFixed(1)} | ${Math.round((a.filter((r) => r.fix).length / a.length) * 100)}% | ${(sum(a, (r) => r.rounds) / a.length).toFixed(2)} | ${usd(median(a.map((r) => r.usd)))} | ${median(a.map((r) => r.files))}`);
  }
  L.push('', 'subagent role | model | effort | runs | median $ | median turns');
  const subs = [...byTool.values()];
  const roleRows: RoleRow[] = [];
  for (const [k, a] of [...group(subs, (s) => `${s.meta.agentType || 'subagent'}|${short(s.model)}|${s.effort}`)].sort((x, y) => y[1].length - x[1].length)) {
    roleRows.push({ key: k, n: a.length, medianUsd: median(a.map((s) => s.cost)) });
    L.push(`${k.replace(/\|/gu, ' | ')} | ${a.length} | ${usd(median(a.map((s) => s.cost)))} | ${median(a.map((s) => s.turns))}`);
  }
  L.push('', 'main chat model | effort | chats | owner messages | corrections per 100 messages (chats with >=50 turns, one model+effort on >=80% of them)');
  const longMains = mains.filter((m) => m.turns >= 50 && m.dominance >= 0.8 && m.users.length >= 3);
  for (const [k, a] of group(longMains, (m) => `${short(m.model)} | ${m.effort}`)) {
    const msgs = sum(a, (m) => m.users.length);
    const corr = sum(a, (m) => m.users.filter((u) => CORRECTION_RE.test(u)).length);
    L.push(`${k} | ${a.length} | ${msgs} | ${((corr / Math.max(1, msgs)) * 100).toFixed(1)}`);
  }
  L.push('', 'Bias check: compare median files per task between arms; a model given the mechanical tasks looks better than it is.');
  const out = L.join('\n');
  console.log(out);
  writeOut('quality.json', { roleRows, tasks: allTasks.filter((t) => t.nR >= 2), repos: [...new Set(mains.map((m) => m.cwd).filter(Boolean))] });
  console.log(`\nwritten: ${writeOut('quality.md', out)}`);
}

/** What `quality` wrote to quality.json; an entry that is not of the shape it wrote is left out. */
function readQuality(file: string): { tasks: QualityTask[]; repos: string[]; roleRows: RoleRow[] } {
  const q: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = (key: string): unknown[] => {
    const v = prop(q, key);
    return Array.isArray(v) ? v : [];
  };
  const tasks = list('tasks').flatMap((t): QualityTask[] =>
    isPlain(t) && typeof t['cwd'] === 'string' && isStrings(t['efiles']) && typeof t['first'] === 'number' && typeof t['last'] === 'number'
      ? [{ cwd: t['cwd'], efiles: t['efiles'], first: t['first'], last: t['last'], nR: count(t['nR']), nC: count(t['nC']), desc: text(t['desc']) }]
      : [],
  );
  const roleRows = list('roleRows').flatMap((r): RoleRow[] => (isPlain(r) && typeof r['key'] === 'string' ? [{ key: r['key'], n: count(r['n']), medianUsd: count(r['medianUsd']) }] : []));
  const repos = list('repos').filter((r): r is string => typeof r === 'string');
  return { tasks, repos, roleRows };
}

// ------------------------------------------------------------------------------------------------ step 3a: pick

const FIX_RE = /\b(fix(e[sd])?|bug|hotfix|regression|broke|crash)\b|исправ|почин|баг/iu;
// Prose and data files: a later edit there is rarely a bug fix, so blame skips them.
const PROSE_RE = /\.(md|mdx|txt|rst|json|ya?ml|toml|csv|svg|png|jpe?g|gif|sha256)$/iu;
const NOISE_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|composer\.lock)$|\.min\.|(^|\/)(dist|build|vendor|node_modules)\//u;

// Old-side ranges each hunk of a `git diff -U0` changed or deleted: the lines whose origin `git blame` can name.
export function parseU0(diff: string): Array<{ file: string; start: number; count: number }> {
  const out: Array<{ file: string; start: number; count: number }> = [];
  let file: string | null = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('--- ')) file = l === '--- /dev/null' ? null : l.slice(4).replace(/^a\//u, '');
    const m = file === null ? null : /^@@ -(\d+)(?:,(\d+))? \+/u.exec(l);
    if (file !== null && m !== null) {
      const n = m[2] === undefined ? 1 : Number(m[2]);
      if (n > 0) out.push({ file, start: Number(m[1]), count: n });
    }
  }
  return out;
}
export interface Commit {
  sha: string;
  parent: string;
  ts: number;
  subject: string;
  files: string[];
  size: number;
}
export function parseLog(log: string): Commit[] {
  const commits: Commit[] = [];
  let c: Commit | null = null;
  for (const l of log.split('\n')) {
    if (l.startsWith('@@')) {
      const [sha, parents, ct, ...subj] = l.slice(2).split('\t');
      c = { sha: sha ?? '', parent: (parents ?? '').split(' ')[0] ?? '', ts: Number(ct) * 1000, subject: subj.join('\t'), files: [], size: 0 };
      commits.push(c);
    } else if (c !== null && /^\d+\t\d+\t/u.test(l)) {
      const [a, d, ...p] = l.split('\t');
      const file = p.join('\t');
      if (!NOISE_RE.test(file)) {
        c.files.push(file);
        c.size += Number(a) + Number(d);
      }
    }
  }
  return commits;
}
export function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
function swap(a: unknown[], i: number, j: number): void {
  const x = a[i];
  const y = a[j];
  if (x !== undefined && y !== undefined) {
    a[i] = y;
    a[j] = x;
  }
}
type Category = 'fix' | 'multi' | 'control';
const CATEGORIES: Category[] = ['fix', 'multi', 'control'];
// Quotas fixed before any result: 40% later-fixed, 30% multi-round, the rest controls; a short category is filled from the others.
export function selectCandidates<C extends { category: string }>(cands: readonly C[], n: number, rand: () => number): Array<C & { id: string }> {
  const shuffle = (list: readonly C[]): C[] => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) swap(a, i, Math.floor(rand() * (i + 1)));
    return a;
  };
  const pools: Record<Category, C[]> = {
    fix: shuffle(cands.filter((c) => c.category === 'fix')),
    multi: shuffle(cands.filter((c) => c.category === 'multi')),
    control: shuffle(cands.filter((c) => c.category === 'control')),
  };
  const fixWant = Math.ceil(n * 0.4);
  const multiWant = Math.ceil(n * 0.3);
  const want: Record<Category, number> = { fix: fixWant, multi: multiWant, control: Math.max(0, n - fixWant - multiWant) };
  const picked: C[] = [];
  for (const k of CATEGORIES) picked.push(...pools[k].splice(0, want[k]));
  for (const k of CATEGORIES) {
    while (picked.length < n) {
      const next = pools[k].shift();
      if (next === undefined) break;
      picked.push(next);
    }
  }
  return shuffle(picked)
    .slice(0, n)
    .map((c, i) => ({ ...c, id: String(i + 1).padStart(2, '0') }));
}

interface KnownBug {
  file_line: string;
  fix_sha: string;
  fix_subject: string;
}
interface Candidate {
  repo: string;
  sha: string;
  parent: string;
  files: string[];
  size: number;
  subject: string;
  category: Category;
  known_bug: KnownBug | null;
}

function candidatesOf(repo: string, days: number, min: number, max: number, multiTasks: readonly QualityTask[], note: string[]): Candidate[] {
  const commits = parseLog(git(repo, ['log', '--no-merges', `--since=${days} days ago`, '--format=@@%H%x09%P%x09%ct%x09%s', '--numstat'], 120000));
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const known = new Map<string, KnownBug>();
  // Later-fixed: a fix commit's changed lines blame back to an earlier commit of the window.
  for (const fx of commits.filter((c) => FIX_RE.test(c.subject) && c.parent !== '').slice(0, 150)) {
    if (Date.now() > softEnd()) {
      note.push(`${path.basename(repo)}: blame scan cut at the time limit; some later-fixed commits count as controls`);
      break;
    }
    let hunks: ReturnType<typeof parseU0> = [];
    try {
      hunks = parseU0(git(repo, ['diff', '-U0', '--no-color', fx.parent, fx.sha, '--', ...fx.files.slice(0, 40)]));
    } catch {
      continue;
    }
    for (const h of hunks.filter((x) => !PROSE_RE.test(x.file)).slice(0, 20)) {
      let out = '';
      try {
        out = git(repo, ['blame', '-l', '-s', '-L', `${h.start},+${h.count}`, fx.parent, '--', h.file], 20000);
      } catch {
        continue;
      }
      for (const sha of new Set((out.match(/^\^?[0-9a-f]{40}/gmu) ?? []).map((s) => s.replace('^', '')))) {
        if (sha !== fx.sha && bySha.has(sha) && !known.has(sha)) known.set(sha, { file_line: `${h.file}:${h.start}`, fix_sha: fx.sha, fix_subject: fx.subject });
      }
    }
  }
  // Reverted commits count as later-fixed too.
  for (const m of git(repo, ['log', `--since=${days} days ago`, '--grep=This reverts commit', '--format=%H %b']).matchAll(/^([0-9a-f]{40}) [\s\S]*?This reverts commit ([0-9a-f]{40})/gmu)) {
    const [, fixSha = '', reverted = ''] = m;
    if (bySha.has(reverted) && !known.has(reverted)) known.set(reverted, { file_line: '(whole commit)', fix_sha: fixSha, fix_subject: 'reverted' });
  }
  const multi = new Set<string>();
  for (const t of multiTasks) {
    const files = new Set(t.efiles);
    let best: Commit | null = null;
    let bo = 0;
    for (const c of commits)
      if (c.ts >= t.first - 36e5 && c.ts <= t.last + DAY) {
        const ov = inter(c.files.map(normPath), files);
        if (ov > bo) {
          bo = ov;
          best = c;
        }
      }
    if (best) multi.add(best.sha);
  }
  return commits
    .filter((c) => c.parent !== '' && c.size >= min && c.size <= max)
    .map((c) => ({
      repo,
      sha: c.sha,
      parent: c.parent,
      files: c.files,
      size: c.size,
      subject: c.subject,
      category: known.has(c.sha) ? 'fix' : multi.has(c.sha) ? 'multi' : 'control',
      known_bug: known.get(c.sha) ?? null,
    }));
}
const topLevel = (dir: string): string | null => {
  try {
    return path.resolve(git(dir, ['rev-parse', '--show-toplevel'], 10000).trim());
  } catch {
    return null;
  }
};

function render(tpl: string, vars: Record<string, string>): string {
  return fs.readFileSync(path.join(SKILL_DIR, tpl), 'utf8').replace(/\{\{(\w+)\}\}/gu, (_: string, k: string) => vars[k] ?? `{{${k}}}`);
}

function cmdPick(): void {
  const n = Number(flag('--n', 10));
  const days = Number(flag('--days', 60));
  const qf = path.join(OUT_ROOT, today(), 'quality.json');
  const q = fs.existsSync(qf) ? readQuality(qf) : { tasks: [], repos: [], roleRows: [] };
  if (!fs.existsSync(qf)) console.error('tune: no quality.json for today; multi-round markers skipped (run `quality` first)');
  const given = flag('--repos');
  const repoList = given === undefined || given === '' ? q.repos : given.split(',');
  const repos = [...new Set(repoList.map(topLevel).filter((r): r is string => r !== null))];
  if (repos.length === 0) die('no git repos: pass --repos a,b or run `quality` first');
  const cands: Candidate[] = [];
  const note: string[] = [];
  for (const r of repos) {
    if (Date.now() > softEnd()) {
      note.push(`time limit: repos not scanned: ${repos.slice(repos.indexOf(r)).map((x) => path.basename(x)).join(', ')}`);
      break;
    }
    const tasks = q.tasks.filter((t) => t.cwd !== '' && topLevel(t.cwd) === r);
    try {
      cands.push(...candidatesOf(r, days, Number(flag('--min', 30)), Number(flag('--max', 600)), tasks, note));
    } catch (e) {
      console.error(`tune: skipped ${r}: ${errMsg(e).split('\n')[0]}`);
    }
  }
  const run = `bench-${today()}`;
  const seed = flag('--seed', run);
  const picked = selectCandidates(cands, n, rng(seed));
  const dir = path.join(OUT_ROOT, run, 'review');
  if (fs.existsSync(path.join(dir, 'sealed'))) die(`${dir} exists; move it away or pass --seed and a fresh day`);
  fs.mkdirSync(path.join(dir, 'sealed'), { recursive: true });
  const blind = path.join(OUT_ROOT, run, 'blind');
  for (const c of picked) {
    const diff = git(c.repo, ['diff', '--no-color', c.parent, c.sha, '--', ...c.files]);
    const body = git(c.repo, ['log', '-1', '--format=%B', c.sha]).trim();
    // Judges get the repo and sha to check findings; reviewers get only the change and a snapshot, so they cannot see the later fix.
    fs.writeFileSync(path.join(dir, `${c.id}.diff`), diff);
    fs.writeFileSync(path.join(dir, `${c.id}.json`), JSON.stringify({ id: c.id, repo: c.repo, sha: c.sha, parent: c.parent, changed_lines: c.size, files: c.files.length, task: body }, null, 1));
    const b = path.join(blind, c.id);
    fs.mkdirSync(b, { recursive: true });
    fs.writeFileSync(path.join(b, 'change.diff'), diff);
    const tree = snapshot(c.repo, c.sha, c.files, path.join(b, 'tree'));
    fs.writeFileSync(path.join(b, 'change.json'), JSON.stringify({ id: c.id, changed_lines: c.size, files: c.files, tree, task: body }, null, 1));
  }
  fs.writeFileSync(
    path.join(dir, 'sealed', 'answers.json'),
    JSON.stringify(
      {
        seed,
        note,
        rule: 'quotas 40% later-fixed (blame of a later fix, or reverted), 30% multi-round review, rest controls; size within --min..--max changed lines, lockfiles and build output not counted',
        items: picked.map((c) => ({ id: c.id, repo: path.basename(c.repo), sha: c.sha, category: c.category, changed_lines: c.size, known_bug: c.known_bug })),
      },
      null,
      1,
    ),
  );
  fs.writeFileSync(path.join(dir, 'judge-task.md'), render('judge-task.md', { DIR: dir, BLIND: blind }));
  const cat = group(picked, (c) => c.category);
  console.log(`picked ${picked.length} of ${cands.length} candidates from ${repos.length} repos: fix ${cat.get('fix')?.length ?? 0}, multi ${cat.get('multi')?.length ?? 0}, control ${cat.get('control')?.length ?? 0}`);
  for (const line of note) console.log(`PARTIAL: ${line}`);
  console.log(`run: ${path.join(OUT_ROOT, run)}  (categories are sealed in review/sealed/answers.json; do not read it before scoring)`);
}

// Files of the touched directories at the commit, written out with `git show`: enough context to review without the live repo.
// Capped at 300 files / 8 MB, then only the touched files; raise the caps if reviewers report missing context.
function snapshot(repo: string, sha: string, files: string[], out: string): string {
  const dirs = [...new Set(files.map((f) => path.posix.dirname(f)))];
  const touchedOnly = (): Array<{ path: string; size?: number }> => files.map((p) => ({ path: p }));
  let list: Array<{ path: string; size?: number }> = [];
  let kind = 'touched directories';
  if (dirs.includes('.')) {
    list = touchedOnly();
    kind = 'touched files only';
  } else {
    list = git(repo, ['ls-tree', '-r', '-l', sha, '--', ...dirs])
      .split('\n')
      .filter(Boolean)
      .flatMap((l) => {
        const m = /^\S+ blob \S+\s+(\d+)\t(.+)$/u.exec(l);
        return m?.[2] !== undefined && !NOISE_RE.test(m[2]) ? [{ size: Number(m[1]), path: m[2] }] : [];
      });
    if (list.length > 300 || sum(list, (x) => x.size) > 8e6) {
      list = touchedOnly();
      kind = 'touched files only';
    }
  }
  for (const { path: p } of list) {
    let buf: Buffer;
    try {
      buf = gitBuffer(repo, ['show', `${sha}:${p}`], 20000);
    } catch {
      // deleted by the commit
      continue;
    }
    fs.mkdirSync(path.join(out, path.dirname(p)), { recursive: true });
    fs.writeFileSync(path.join(out, p), buf);
  }
  return `${kind}, ${list.length} files, at the commit`;
}

// ------------------------------------------------------------------------------------------------ step 3b: plan, cost, score

export interface Arm {
  model: string;
  effort: string;
}
// Arms that differ in model AND effort with no arm between them confound the two.
export function checkArms(arms: readonly Arm[]): string[] {
  const warn: string[] = [];
  for (const [i, a] of arms.entries())
    for (const b of arms.slice(i + 1)) {
      if (a.model === b.model || a.effort === b.effort) continue;
      const bridged = arms.some((c) => (c.model === a.model && c.effort === b.effort) || (c.model === b.model && c.effort === a.effort));
      if (!bridged) warn.push(`${a.model}:${a.effort} vs ${b.model}:${b.effort} differ in model and effort; add ${a.model}:${b.effort} or ${b.model}:${a.effort} to separate them`);
    }
  return warn;
}
export const parseArms = (s: string): Arm[] =>
  s
    .split(',')
    .filter(Boolean)
    .map((x) => {
      const [model = '', effort = 'default'] = x.split(':');
      return { model, effort };
    });
// A rough review-sized run when history has none.
const FALLBACK_TOKENS = { in: 0, out: 8000, cr: 1e6, c5: 40000, c1: 0 };

// A price-table key for an arm name: the exact id, else the newest key containing it (highest version numbers).
export function resolveModel(prices: Prices, name: string): string | null {
  if (name in prices) return name;
  const ver = (k: string): number[] => (k.match(/\d+/gu) ?? []).map(Number);
  const cmp = (a: string, b: string): number => {
    const x = ver(a);
    const y = ver(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? -1) !== (x[i] ?? -1)) return (y[i] ?? -1) - (x[i] ?? -1);
    return 0;
  };
  return Object.keys(prices).filter((k) => k.includes(name)).sort(cmp)[0] ?? null;
}
const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
export function estimate(prices: Prices, roleRows: readonly RoleRow[], rolePat: RegExp, arm: Arm): { usd: number | null; from: string } {
  const model = resolveModel(prices, arm.model);
  // A dated id counts as its model.
  const same = model === null ? null : userRegex(`^${escRe(short(model))}(-\\d{8})?$`, '');
  const hit =
    same === null
      ? []
      : roleRows.filter((r) => {
          const [role = '', m = '', e] = r.key.split('|');
          return rolePat.test(role) && same.test(m) && e === arm.effort && r.n >= 3;
        });
  if (hit.length > 0 && model !== null) return { usd: median(hit.map((r) => r.medianUsd)), from: `history ${short(model)}, ${sum(hit, (r) => r.n)} runs` };
  const c = model === null ? null : costOf(prices, { ...FALLBACK_TOKENS, model });
  return { usd: c, from: c === null || model === null ? 'UNPRICED' : `rough default for ${short(model)}, no history` };
}
// The cost table shown before consent. `unpriced` non-empty = the total is incomplete and must not be offered.
export function planEstimate(prices: Prices, roleRows: readonly RoleRow[], arms: readonly Arm[], judge: Arm, nDiffs: number, whole: number): { lines: string[]; total: number; unpriced: string[] } {
  const lines = ['arm | per review | reviews $ | per whole task | whole $ | estimate from'];
  const unpriced: string[] = [];
  let total = 0;
  for (const a of arms) {
    const er = estimate(prices, roleRows, /review/iu, a);
    const ew = estimate(prices, roleRows, /coder/iu, a);
    if (er.usd === null || (whole > 0 && ew.usd === null)) unpriced.push(`${a.model}:${a.effort}`);
    const rv = (er.usd ?? 0) * nDiffs;
    // A whole task runs about three review-sized coder rounds.
    const wh = (ew.usd ?? 0) * whole * 3;
    total += rv + wh;
    lines.push(`${a.model}:${a.effort} | ${usd(er.usd)} | ${usd(rv)} | ${whole > 0 ? usd((ew.usd ?? 0) * 3) : '-'} | ${whole > 0 ? usd(wh) : '-'} | ${er.from}`);
  }
  const ej = estimate(prices, roleRows, /review/iu, judge);
  if (ej.usd === null) unpriced.push(`judge ${judge.model}:${judge.effort}`);
  // A judge sees about three reviewers' output per review-sized run.
  const judges = (ej.usd ?? 0) * ((nDiffs * arms.length) / 3 + whole);
  total += judges;
  lines.push(`judges | ${usd(judges)}`);
  return { lines, total, unpriced };
}
// Codes per arm, written once per run: a second plan would reshuffle them and score would credit the wrong arm.
// forceNew moves the old map and the reviewer folders into old-<time>/ first, so nothing is scored against the new map.
export function sealMap(run: string, arms: readonly Arm[], forceNew: boolean, seed = `${run}|${Date.now()}`): Record<string, Arm> {
  const mapFile = path.join(run, 'review', 'sealed', 'map.json');
  if (fs.existsSync(mapFile)) {
    if (!forceNew) throw new Error(`${mapFile} exists: this run is planned already. A new plan voids its reviews; pass --force-new-run to start over`);
    const old = path.join(run, `old-${Date.now()}`);
    fs.mkdirSync(old, { recursive: true });
    fs.renameSync(mapFile, path.join(old, 'map.json'));
    const blind = path.join(run, 'blind');
    for (const d of fs.existsSync(blind) ? fs.readdirSync(blind) : []) if (/-[A-Z]$/u.test(d)) fs.renameSync(path.join(blind, d), path.join(old, d));
    const judge = path.join(run, 'review', 'judge');
    if (fs.existsSync(judge)) fs.renameSync(judge, path.join(old, 'judge'));
  }
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ'.split('');
  const r = rng(seed);
  for (let i = letters.length - 1; i > 0; i--) swap(letters, i, Math.floor(r() * (i + 1)));
  const map = Object.fromEntries(arms.map((a, i) => [letters[i] ?? '', a]));
  fs.mkdirSync(path.dirname(mapFile), { recursive: true });
  fs.writeFileSync(mapFile, JSON.stringify(map, null, 1), { flag: 'wx' });
  return map;
}

function cmdPlan(): void {
  const [run] = positional();
  if (run === undefined || run === '') die('plan <run dir>');
  const dir = path.resolve(run);
  const arms = parseArms(flag('--arms', ''));
  if (arms.length < 2) die('--arms needs two or more model:effort pairs');
  const judge = parseArms(flag('--judge', 'opus:high'))[0];
  if (judge === undefined) die('--judge needs a model:effort pair');
  const whole = Number(flag('--whole', 0));
  const prices = loadPrices();
  const qf = [...fs.readdirSync(OUT_ROOT)].filter((d) => /^\d{4}-\d\d-\d\d$/u.test(d) && fs.existsSync(path.join(OUT_ROOT, d, 'quality.json'))).sort().at(-1);
  const roleRows = qf === undefined ? [] : readQuality(path.join(OUT_ROOT, qf, 'quality.json')).roleRows;
  const ids = fs.readdirSync(path.join(dir, 'review')).filter((f) => /^\d+\.diff$/u.test(f)).map((f) => f.slice(0, -5));
  const runId = path.basename(dir);
  const est = planEstimate(prices, roleRows, arms, judge, ids.length, whole);
  const L = [`plan ${runId}: ${ids.length} diffs x ${arms.length} arms${whole > 0 ? `, ${whole} whole tasks x ${arms.length} arms` : ''}, judge ${judge.model}:${judge.effort}`];
  for (const w of checkArms(arms)) L.push(`CONFOUND: ${w}`);
  L.push('', ...est.lines);
  if (est.unpriced.length > 0) {
    console.log(L.join('\n'));
    die(`UNPRICED: ${est.unpriced.join(', ')}. The total would leave them out, so it is no consent figure; pass --prices <file.json> and plan again`, 4);
  }
  L.push(`TOTAL estimate ${usd(est.total)} API-equivalent (history medians; effort changes the spread, treat as +-50%)`);
  let map: Record<string, Arm>;
  try {
    map = sealMap(dir, arms, argv.includes('--force-new-run'));
  } catch (e) {
    die(errMsg(e), 5);
  }
  // One folder per reviewer with only its inputs: no sealed answers, no other arm's output inside it.
  const blind = path.join(dir, 'blind');
  const prompts: string[] = [];
  for (const id of ids)
    for (const code of Object.keys(map)) {
      const d = path.join(blind, `${id}-${code}`);
      fs.cpSync(path.join(blind, id), d, { recursive: true });
      fs.writeFileSync(path.join(d, 'review-task.md'), render('review-task.md', { DIR: d }));
      prompts.push(d);
    }
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ runId, arms: arms.length, codes: Object.keys(map), judge, whole, nDiffs: ids.length, estimate: Number(est.total.toFixed(2)), created: Date.now() }, null, 1));
  console.log(L.join('\n'));
  console.log(`\nreviewer prompt (one per folder blind/<NN>-<CODE>): Follow <folder>/review-task.md. tune-run=${runId} NN=<NN>, CODE=<CODE>`);
  console.log(`judge prompt: Follow ${path.join(dir, 'review', 'judge-task.md')} for diffs <NN list>. tune-run=${runId} JUDGE=<j1..>`);
  console.log('codes per arm are in review/sealed/map.json; read it only to spawn reviewers, never pass it to a judge');
}

interface CostRow {
  kind: string;
  item: string;
  code: string;
  model: string;
  calls: number;
  usd: number;
}

async function cmdCost(): Promise<void> {
  const [run] = positional();
  if (run === undefined || run === '') die('cost <run dir>');
  const dir = path.resolve(run);
  const plan: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  const runId = prop(plan, 'runId');
  const created = prop(plan, 'created');
  if (typeof runId !== 'string' || typeof created !== 'number') die(`${path.join(dir, 'plan.json')} has no runId and created: plan the run again`);
  takeLock();
  const prices = loadPrices();
  const rows: CostRow[] = [];
  for (const f of jsonlFiles(PROJECTS, created - DAY)) {
    if (!isSubFile(f)) continue;
    let first: string | null = null;
    const msgs = new Map<string, UsageRec>();
    for await (const o of records(f)) {
      if (first === null && o.type === 'user') {
        first = textOf(o.message?.content);
        if (!first.includes(`tune-run=${runId}`)) break;
      }
      const u = usageOf(o);
      if (u) {
        const old = msgs.get(u.key);
        if (old) old.out = Math.max(old.out, u.out);
        else msgs.set(u.key, u);
      }
    }
    if (first === null || !first.includes(`tune-run=${runId}`)) continue;
    const m = /\b(NN|TASK)=([\w-]+),\s*CODE=([A-Z])/u.exec(first) ?? /\b(JUDGE)=([\w-]+)/u.exec(first);
    const ms = [...msgs.values()];
    rows.push({ kind: m?.[1] ?? '?', item: m?.[2] ?? '?', code: m?.[3] ?? '', model: short(ms[0]?.model ?? ''), calls: ms.length, usd: Number(sum(ms, (x) => costOf(prices, x)).toFixed(4)) });
  }
  fs.writeFileSync(path.join(dir, 'cost.json'), JSON.stringify(rows, null, 1));
  for (const [k, a] of group(rows, (r) => `${r.kind} ${r.code}`)) console.log(`${k}: n=${a.length} total ${usd(sum(a, (r) => r.usd))}`);
}

const W: Record<string, number> = { high: 3, medium: 2, low: 1 };
export interface Defect {
  real?: string;
  severity?: string;
  found_by?: string[];
}
export interface Judge {
  defects?: Defect[];
  known_bug?: { caught_by?: string[] };
}
export interface Answers {
  items: Array<{ id: string; category: string; known_bug: { file_line: string } | null }>;
}
export interface Tally {
  real: number;
  weighted: number;
  false: number;
  unsure: number;
  known: number;
  knownOf: number;
}
// Per code: real findings (weighted), false, unsure and known bugs caught, from judge files and the sealed answers.
export function tally(judges: Readonly<Record<string, Judge>>, answers: Answers): Record<string, Tally> {
  const t: Record<string, Tally> = {};
  const row = (c: string): Tally => {
    const have = t[c];
    if (have !== undefined) return have;
    const made: Tally = { real: 0, weighted: 0, false: 0, unsure: 0, known: 0, knownOf: 0 };
    t[c] = made;
    return made;
  };
  const knownIds = new Set(answers.items.filter((i) => i.known_bug !== null).map((i) => i.id));
  for (const [id, j] of Object.entries(judges)) {
    for (const d of j.defects ?? [])
      for (const c of d.found_by ?? []) {
        const r = row(c);
        if (d.real === 'REAL') {
          r.real++;
          r.weighted += W[d.severity ?? ''] ?? 1;
        } else if (d.real === 'FALSE') r.false++;
        else r.unsure++;
      }
    if (knownIds.has(id)) for (const c of j.known_bug?.caught_by ?? []) row(c).known++;
  }
  for (const r of Object.values(t)) r.knownOf = knownIds.size;
  return t;
}

const toJudge = (v: unknown): Judge => {
  const defects = prop(v, 'defects');
  const caught = prop(prop(v, 'known_bug'), 'caught_by');
  return {
    defects: Array.isArray(defects) ? defects.filter(isPlain).map((d) => ({ real: text(d['real']), severity: text(d['severity']), found_by: isStrings(d['found_by']) ? d['found_by'] : [] })) : [],
    known_bug: { caught_by: isStrings(caught) ? caught : [] },
  };
};
const toAnswers = (v: unknown): Answers => {
  const items = prop(v, 'items');
  return {
    items: Array.isArray(items)
      ? items.filter(isPlain).map((i) => {
          const kb = i['known_bug'];
          return { id: text(i['id']), category: text(i['category']), known_bug: isPlain(kb) ? { file_line: text(kb['file_line']) } : null };
        })
      : [],
  };
};
const toMap = (v: unknown): Record<string, Arm> =>
  Object.fromEntries(Object.entries(isPlain(v) ? v : {}).map(([code, a]) => [code, { model: text(prop(a, 'model')), effort: text(prop(a, 'effort')) }]));
const toCost = (v: unknown): CostRow[] =>
  Array.isArray(v)
    ? v.filter(isPlain).map((c) => ({ kind: text(c['kind']), item: text(c['item']), code: text(c['code']), model: text(c['model']), calls: count(c['calls']), usd: count(c['usd']) }))
    : [];

function cmdScore(): void {
  const [run] = positional();
  if (run === undefined || run === '') die('score <run dir>');
  const dir = path.resolve(run);
  const rv = path.join(dir, 'review');
  const map = toMap(JSON.parse(fs.readFileSync(path.join(rv, 'sealed', 'map.json'), 'utf8')));
  const answers = toAnswers(JSON.parse(fs.readFileSync(path.join(rv, 'sealed', 'answers.json'), 'utf8')));
  const judges: Record<string, Judge> = {};
  for (const f of fs.existsSync(path.join(rv, 'judge')) ? fs.readdirSync(path.join(rv, 'judge')) : [])
    if (/^\d+\.json$/u.test(f)) judges[f.slice(0, -5)] = toJudge(JSON.parse(fs.readFileSync(path.join(rv, 'judge', f), 'utf8')));
  const cost = fs.existsSync(path.join(dir, 'cost.json')) ? toCost(JSON.parse(fs.readFileSync(path.join(dir, 'cost.json'), 'utf8'))) : [];
  const t = tally(judges, answers);
  const L = [`score ${path.basename(dir)}: ${Object.keys(judges).length} judged diffs`, '', '| Arm | Known bugs caught | Real findings (weighted h3/m2/l1) | False | Unsure | $ reviews |', '|---|---|---|---|---|---|'];
  for (const [code, arm] of Object.entries(map)) {
    const r = t[code] ?? { real: 0, weighted: 0, false: 0, unsure: 0, known: 0 };
    L.push(`| ${arm.model}:${arm.effort} | ${r.known}/${answers.items.filter((i) => i.known_bug !== null && judges[i.id] !== undefined).length} | ${r.real} (${r.weighted}) | ${r.false} | ${r.unsure} | ${usd(sum(cost.filter((c) => c.kind === 'NN' && c.code === code), (c) => c.usd))} |`);
  }
  const wf = path.join(dir, 'whole', 'results.json');
  if (fs.existsSync(wf)) {
    const parsed: unknown = JSON.parse(fs.readFileSync(wf, 'utf8'));
    const res = (Array.isArray(parsed) ? parsed : []).filter(isPlain);
    L.push('', '| Arm | Whole tasks | Tests pass | Judge score (mean /10) | $ |', '|---|---|---|---|---|');
    for (const [code, arm] of Object.entries(map)) {
      const a = res.filter((x) => x['code'] === code);
      L.push(`| ${arm.model}:${arm.effort} | ${a.length} | ${a.filter((x) => Boolean(x['tests_pass'])).length} | ${a.length > 0 ? (sum(a, (x) => count(x['score'])) / a.length).toFixed(1) : '-'} | ${usd(sum(cost.filter((c) => c.kind === 'TASK' && c.code === code), (c) => c.usd))} |`);
    }
  }
  const per = answers.items.map((i) => {
    const caught = (judges[i.id]?.known_bug?.caught_by ?? []).map((c) => {
      const a = map[c];
      return a ? `${a.model}:${a.effort}` : c;
    });
    return `${i.id} ${i.category}${i.known_bug ? ` known ${i.known_bug.file_line}` : ''}: caught by ${caught.join(', ') || '-'}`;
  });
  const jc = cost.filter((c) => c.kind === 'JUDGE');
  L.push('', `judges: ${jc.length} runs, ${usd(sum(jc, (c) => c.usd))}${cost.length > 0 ? '' : ' (no cost.json: run `cost` first)'}`, '', ...per);
  const out = L.join('\n');
  fs.writeFileSync(path.join(dir, 'score.md'), out);
  console.log(out);
}

// ------------------------------------------------------------------------------------------------ helpers for whole-task arms

function cmdOpen(): void {
  const [repo] = positional();
  const since = flag('--since');
  if (repo === undefined || repo === '' || since === undefined || since === '') die('open <repo> --since YYYY-MM-DD [--files a,b] [--grep word]');
  const fileList = flag('--files');
  const files = fileList === undefined || fileList === '' ? [] : fileList.split(',');
  const word = flag('--grep');
  const touched = files.length > 0 ? git(repo, ['log', `--since=${since}`, '--format=%h %ad %s', '--date=short', '--', ...files]).trim() : '';
  const named = word === undefined || word === '' ? '' : git(repo, ['log', `--since=${since}`, '-i', `--grep=${word}`, '--format=%h %ad %s', '--date=short']).trim();
  console.log(touched !== '' || named !== '' ? `MAYBE DONE: commits since ${since}\n${[touched, named].filter(Boolean).join('\n')}` : `OPEN: no commit since ${since} touches those files or names it`);
  console.log("Then run the task's reproduction at HEAD: a passing reproduction drops the task.");
}

// Why a clone destination is unsafe, or null. A junction or symlink on the way would put the clone (and a later
// cleanup of it) somewhere else; a destination inside the source repo would nest a clone in the owner's checkout.
export function cloneDestProblem(repoTop: string, dest: string): string | null {
  const abs = path.resolve(dest);
  const parent = path.dirname(abs);
  const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (fs.existsSync(abs)) return `exists: ${abs}`;
  if (!fs.existsSync(parent)) return `parent folder missing: ${parent}`;
  const real = fs.realpathSync.native(parent);
  if (!same(path.resolve(real), parent)) return `parent folder resolves elsewhere (junction or symlink): ${parent} -> ${real}`;
  const top = path.resolve(fs.realpathSync.native(repoTop));
  const rel = path.relative(top, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return `inside the source repo ${top}`;
  return null;
}

function cmdClone(): void {
  const [repo, sha, dest] = positional();
  if (repo === undefined || repo === '' || sha === undefined || sha === '' || dest === undefined || dest === '') die('clone <repo> <sha> <dest>');
  const top = topLevel(repo);
  if (top === null) die(`not a git repo: ${repo}`);
  const problem = cloneDestProblem(top, dest);
  if (problem !== null) die(problem);
  const abs = path.resolve(dest);
  execFileSync('git', ['-c', 'core.longpaths=true', 'clone', '-q', top, abs], { timeout: left(600000), stdio: 'inherit' });
  try {
    git(abs, ['remote', 'remove', 'origin']);
    git(abs, ['checkout', '-q', '-b', 'tune-bench', sha]);
  } catch (e) {
    // A half-made clone still has origin pointing at the owner's repo: remove it rather than leave it for an agent to push from.
    fs.rmSync(abs, { recursive: true, force: true });
    die(`clone set-up failed, ${abs} removed: ${errMsg(e).split('\n')[0]}`);
  }
  console.log(`ready: ${abs} at ${sha.slice(0, 10)}, no remote`);
}

// ------------------------------------------------------------------------------------------------ diff of role tables

export function parseRoleTable(md: string): Map<string, Arm> {
  const rows = new Map<string, Arm>();
  for (const l of md.split('\n')) {
    const c = l.split('|').map((x) => x.trim());
    const role = c[1];
    if (c.length < 5 || role === undefined || role === '' || /^(-+|role)$/iu.test(role)) continue;
    rows.set(role, { model: c[2] ?? '', effort: c[3] ?? '' });
  }
  return rows;
}
export function diffTables(a: ReadonlyMap<string, Arm>, b: ReadonlyMap<string, Arm>): string[] {
  const out: string[] = [];
  for (const [role, r] of a) {
    const o = b.get(role);
    if (!o) out.push(`+ ${role}: ${r.model} ${r.effort}`);
    else if (o.model !== r.model || o.effort !== r.effort) out.push(`~ ${role}: ${o.model} ${o.effort} -> ${r.model} ${r.effort}`);
  }
  for (const [role, o] of b) if (!a.has(role)) out.push(`- ${role}: was ${o.model} ${o.effort}`);
  return out;
}

function cmdDiff(): void {
  const given = positional();
  let a = given[0];
  let b = given[1];
  if (a === undefined || a === '' || b === undefined || b === '') {
    const runs = fs.existsSync(OUT_ROOT) ? fs.readdirSync(OUT_ROOT).filter((f) => /^\d{4}-\d\d-\d\d\.md$/u.test(f)).sort() : [];
    const newest = runs.at(-1);
    const previous = runs.at(-2);
    a ??= newest === undefined ? undefined : path.join(OUT_ROOT, newest);
    b ??= previous === undefined ? undefined : path.join(OUT_ROOT, previous);
  }
  if (a === undefined || a === '') die(`no role table in ${OUT_ROOT} yet`);
  if (b === undefined || b === '') {
    console.log(`first run: ${a}; nothing to compare`);
    return;
  }
  const d = diffTables(parseRoleTable(fs.readFileSync(a, 'utf8')), parseRoleTable(fs.readFileSync(b, 'utf8')));
  console.log(`${path.basename(b)} -> ${path.basename(a)}: ${d.length > 0 ? `\n${d.join('\n')}` : 'no change'}`);
}

// ------------------------------------------------------------------------------------------------ main

const CMDS: Record<string, [() => Promise<void> | void, number]> = {
  usage: [cmdUsage, 300],
  quality: [cmdQuality, 420],
  pick: [cmdPick, 540],
  plan: [cmdPlan, 60],
  cost: [cmdCost, 300],
  score: [cmdScore, 60],
  open: [cmdOpen, 60],
  clone: [cmdClone, 600],
  diff: [cmdDiff, 30],
};
const entry = process.argv[1];
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(path.resolve(entry)).href) {
  const c = CMDS[argv[0] ?? ''];
  if (!c) die(`usage: node tune.mjs ${Object.keys(CMDS).join('|')} ... (see the header of ${fileURLToPath(import.meta.url)})`);
  guard(Number(flag('--timeout', c[1])));
  Promise.resolve().then(() => c[0]()).then(
    () => {
      releaseLock();
      process.exit(0);
    },
    (e: unknown) => {
      console.error(`tune ${argv[0]}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      releaseLock();
      process.exit(1);
    },
  );
}
