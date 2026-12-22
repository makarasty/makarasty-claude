#!/usr/bin/env node
// fleet-analyze.mts - how a fleet run spent its wall clock and its tokens, read from the session transcripts.
//
// The three questions an operator asks after a run - "how did the fleet work", "why was it slow", "where
// did the tokens go" - used to cost a chat dozens of model turns of ad-hoc parsing, and every answer was a
// different script. This is that parsing done once, in the shell, for free: it splits every task's wall
// time into model, tests, other tools, browser, waits and outages, counts the turn habits that M36 found
// make workers slow, and prices the tokens per worker, per subagent and per task.
//
//   node fleet-analyze.mts <run-dir>                         plain-text report, under ~40 lines
//   node fleet-analyze.mts <run-dir> --json                  the full structure
//   node fleet-analyze.mts <run-dir> --projects <dir>        transcripts somewhere other than the default
//   node fleet-analyze.mts <run-dir> --prices <file.json>    override the list-price table
//
// Node runs it as it is (type stripping); no dependencies.
//
// Inputs: chips/<session-id> names each worker session's chip, `coordinator` names the coordinator's
// session, tasks/claimed/<id>/owner holds `chip NN` and `claimed <iso time>`, and the mtime of
// tasks/done/<id> is when that task finished. A run with briefs instead of a queue has no claims; each
// worker then counts as one task, from its first transcript line to its NN.done / .blocked / .retired.
// Transcripts are <projects>/<session-id>.jsonl plus every .jsonl under <projects>/<session-id>/
// (subagents, workflow agents). Projects dir default: ${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<slug>,
// where the slug is the project root (the run dir's grandparent) with every non-alphanumeric character
// replaced by '-'; a session not found there is searched for in every project folder.
// `coordinator` holds only the latest coordinator, so earlier ones (after a relaunch, often in a worktree's
// project folder `<slug>--claude-worktrees-<name>`) are found by the tool call that ran `<run> --take-over` (forks and quotes do not count): all are priced.
//
// How a task's time is split (ported from the 2026-10-08 speed analysis behind M36): the gap before an
// assistant line is model time (over five minutes it is a stall), the gap before a tool result is that
// tool's time, a background test run counts from its launch to its notification, and a gap that ends in a
// plain user line is a wait, named by what woke the session. Overlapping work - parent and subagents at
// once - is shared fractionally, so the parts sum to the wall clock. An idle stretch longer than 45 minutes
// is an outage, not a wait, except where it lies in a pause the operator called: that part is "paused".
// Pause windows come from <run>/pauses.log (`paused <ts> <reason>` / `resumed <ts>`, written by fleet.sh);
// a run older than that log falls back to each chip's `stopped (paused <ts>)` notes line paired with the
// next `resumed` its wake loop printed, and to none at all when a pairing is not clear-cut.
// Only tasks that did not overlap another task of the same chip enter the split.
//
// HOST SPECIFIC, like fleet-retro.mts: it assumes Claude Code's transcript layout. Assistant lines repeat
// one message across several lines (one per content block), so usage is deduplicated by message.id.
// Subagent transcripts often keep only the usage from the start of the stream (stop_reason null), whose
// output_tokens is a few tokens; for those messages output is estimated from the text and tool input the
// message carried (chars / 4), still a lower bound because thinking is not in the transcript.

import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { arr, errMessage, filled, isObj, nonEmpty, parseJson } from '../hooks/safe.mts';

// ---------------------------------------------------------------------------------------------- types

interface Usage {
  input_tokens?: unknown;
  output_tokens?: unknown;
  cache_read_input_tokens?: unknown;
  cache_creation_input_tokens?: unknown;
  cache_creation?: { ephemeral_5m_input_tokens?: unknown; ephemeral_1h_input_tokens?: unknown } | null;
  speed?: unknown;
  iterations?: unknown;
}
interface ToolInput { command?: unknown; file_path?: unknown; offset?: unknown; limit?: unknown }
interface Block {
  type?: unknown;
  text?: unknown;
  id?: unknown;
  name?: unknown;
  input?: ToolInput | null;
  tool_use_id?: unknown;
  content?: unknown;
}
interface Line {
  type?: unknown;
  timestamp?: unknown;
  uuid?: unknown;
  requestId?: unknown;
  operation?: unknown;
  content?: unknown;
  message?: { id?: unknown; model?: unknown; stop_reason?: unknown; usage?: Usage | null; content?: unknown } | null;
}
interface SubMeta { description?: unknown; agentType?: unknown; model?: unknown }
const isLine = (v: unknown): v is Line => isObj(v);
const isBlock = (v: unknown): v is Block => isObj(v);
const isSubMeta = (v: unknown): v is SubMeta => isObj(v);

type Tag = 'parent' | 'sub';
type Iv = [start: number, end: number, kind: string, real: boolean, tag: Tag];
interface Tok { in: number; out: number; outRecorded: number; cr: number; cw: number; c5: number; c1h: number }
interface ToolRec {
  id: string; ts: number; name: string; kind: string; cmd: string; fp: string; off: number; lim: number;
  dur: number | null; bgdur: number | null;
}
// An advisor call made inside a turn: another model's tokens, billed on top of the turn's own usage.
interface Adv { model: string; u: Tok; cost: number }
interface Msg {
  id: string; ts: number; end: number; model: string; tools: ToolRec[]; u: Tok; stop: string | null;
  chars: number; fast: boolean; cost: number; adv: Adv[]; iters: Adv[]; // iters: the turn's own requests, when it made several
}
interface Transcript {
  file: string; tag: Tag; iv: Iv[]; msgs: Msg[]; tools: ToolRec[]; first: number | null; last: number | null;
  badLines: number; meta: SubMeta; resumes: number[];
}
interface Session { sid: string; parent: Transcript; subs: Transcript[] }
// Rows of the report's per_task and per_worker lists; the fields read back for the text summary are named, the rest travel as they are.
interface TaskRow { id: string; chip: string; done: boolean; min: number; buckets_min: Record<string, number>; [extra: string]: unknown }
interface WorkerRow { chip: string; cost: number; tasks_done: number; parent: TokTotals; subs: TokTotals; [extra: string]: unknown }
interface Task {
  id: string; chip: string; start: number; end: number; done: boolean; kind: string; needs: string; budget: number;
}
interface Rates { in: number; out: number; cr: number; w5m: number; w1h: number }
// `long` replaces the rates for a request whose whole prompt (input + cache reads + cache writes) is over `over` tokens.
interface Price extends Rates { long?: Rates & { over: number } }

// ---------------------------------------------------------------------------------------------- prices

// THE model table: the next model release is one new row here and one line in docs/MODELS.md.
// List prices in $ per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing
// (read 2026-12-22). Cache writes are 1.25x (5 minute) and 2x (1 hour) of input; cache read is 0.1x of input
// except Fable 5.1 and later (0.025x) and Opus and Sonnet 5.5 and 5.6 (0.05x). ESTIMATES: what the tokens would
// cost on the API at list price, not what a subscription is billed. Override with --prices, a JSON object
// of the same shape keyed by model-id prefix. A row may carry a `long` tier for requests over a prompt length (Haiku 5.5). An id with no row is priced from the newest row of its family
// (claude-<family>-...) and named in the report, see priceOf.
const PRICES: Record<string, Price> = {
  'claude-fable-5-2': { in: 8, out: 40, cr: 0.2, w5m: 10, w1h: 16 },
  'claude-fable-5-1': { in: 10, out: 50, cr: 0.25, w5m: 12.5, w1h: 20 },
  'claude-fable-5': { in: 10, out: 50, cr: 1, w5m: 12.5, w1h: 20 },
  'claude-opus-5-6': { in: 4, out: 20, cr: 0.2, w5m: 5, w1h: 8 },
  'claude-opus-5-5': { in: 4, out: 20, cr: 0.2, w5m: 5, w1h: 8 },
  'claude-opus-5': { in: 5, out: 25, cr: 0.5, w5m: 6.25, w1h: 10 },
  'claude-opus-4-8': { in: 5, out: 25, cr: 0.5, w5m: 6.25, w1h: 10 },
  'claude-opus-4-7': { in: 5, out: 25, cr: 0.5, w5m: 6.25, w1h: 10 },
  'claude-opus-4-6': { in: 5, out: 25, cr: 0.5, w5m: 6.25, w1h: 10 },
  'claude-opus-4-5': { in: 5, out: 25, cr: 0.5, w5m: 6.25, w1h: 10 },
  'claude-opus-4-1': { in: 15, out: 75, cr: 1.5, w5m: 18.75, w1h: 30 },
  'claude-opus-4': { in: 15, out: 75, cr: 1.5, w5m: 18.75, w1h: 30 },
  'claude-sonnet-5-6': { in: 2, out: 10, cr: 0.1, w5m: 2.5, w1h: 4 },
  'claude-sonnet-5-5': { in: 2, out: 10, cr: 0.1, w5m: 2.5, w1h: 4 },
  'claude-sonnet-5': { in: 2, out: 10, cr: 0.2, w5m: 2.5, w1h: 4 },
  'claude-sonnet-4-6': { in: 3, out: 15, cr: 0.3, w5m: 3.75, w1h: 6 },
  'claude-sonnet-4-5': { in: 3, out: 15, cr: 0.3, w5m: 3.75, w1h: 6 },
  'claude-sonnet-4': { in: 3, out: 15, cr: 0.3, w5m: 3.75, w1h: 6 },
  // The only row with a long-context tier (pricing page, "Long context pricing", read 2026-11-30): every other
  // Claude 4.6+ model bills its whole 1M window at the standard rate, so there is no >200K tier to apply.
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cr: 0.01, w5m: 0.125, w1h: 0.2,
    long: { over: 100000, in: 0.5, out: 2.5, cr: 0.05, w5m: 0.625, w1h: 1 } },
  'claude-haiku-4-5': { in: 1, out: 5, cr: 0.1, w5m: 1.25, w1h: 2 },
};
const FALLBACK_MODEL = 'claude-opus-5-6'; // a family with no row at all
const unpriced = new Map<string, string>(); // model id -> the row its price was assumed from
const NO_MODEL = '(no model id)'; // a record whose model is null or missing is counted, and named as unpriced

const versionOf = (key: string): number[] => (/^claude-[a-z]+-(\d+(?:-\d{1,2})?)$/u.exec(key)?.[1] ?? '0').split('-').map(Number);
function newerRow(a: string, b: string): boolean {
  const [x, y] = [versionOf(a), versionOf(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

// A row matches an id that is the row, the row plus a date or a context suffix (`claude-opus-5-5[1m]`,
// `claude-sonnet-4-5-20250929`), never the row plus one more version number: `claude-fable-5-3` is not Fable 5.
function priceOf(model: string, prompt = 0): Rates {
  let best = '';
  for (const k of Object.keys(PRICES)) if (model.startsWith(k) && k.length > best.length && !/^-\d{1,2}(?!\d)/u.test(model.slice(k.length))) best = k;
  if (!best) {
    const family = /^claude-[a-z]+-/u.exec(model)?.[0] ?? '';
    best = Object.keys(PRICES).filter((k) => family !== '' && k.startsWith(family)).reduce((n, k) => (n && !newerRow(k, n) ? n : k), '') || FALLBACK_MODEL;
    unpriced.set(model || NO_MODEL, best);
  }
  const row = PRICES[best];
  if (!row) return { in: 0, out: 0, cr: 0, w5m: 0, w1h: 0 };
  return row.long && prompt > row.long.over ? row.long : row;
}

// Each request is priced on its own prompt length, which counts cache reads and writes too.
const promptOf = (u: Tok): number => u.in + u.cr + u.cw;
function usdOf(model: string, u: Tok): number {
  const p = priceOf(model, promptOf(u));
  return (u.in * p.in + u.out * p.out + u.cr * p.cr + u.c5 * p.w5m + u.c1h * p.w1h) / 1e6;
}

// The requests a turn billed. The top-level usage of a multi-request turn is the sum of its requests and the
// long-prompt tier is per request, so the iterations are used when they add up to it (within a token per field);
// a stream start or a record with a missing iteration falls back to the top-level usage. Cost and cache misses both read this.
function requestsOf(m: Msg): Tok[] {
  const keys: (keyof Tok)[] = ['in', 'outRecorded', 'cr', 'cw', 'c5', 'c1h'];
  const adds = m.iters.length > 1 && keys.every((k) => Math.abs(m.iters.reduce((c, i) => c + i.u[k], 0) - m.u[k]) <= 1);
  return adds ? m.iters.map((i) => i.u) : [m.u];
}

function costOf(m: Msg): number {
  const usd = requestsOf(m).reduce((c, u) => c + usdOf(m.model, u), 0);
  return (m.fast ? usd * 2 : usd) + m.adv.reduce((c, a) => c + a.cost, 0); // fast mode is listed at twice the standard rate
}

// ---------------------------------------------------------------------------------------------- tool kinds

const WAIT_RE = /\bsleep \d|\buntil \[|\buntil \(|Start-Sleep|for i in \$\(seq/u;
const FLEET_RE = /fleet\.sh|fleet-gate|"\$f" |\$f |\bsh "\$\{?f/u;
const TEST_RE = /vitest|run test\b|test:changed|test:full|test-scope|playwright|\bjest\b|npm (--prefix \S+ )?test\b/u;
const TYPE_RE = /\btsc\b|typecheck|vue-tsc/u;
const GITW_RE = /\bgit\b[^|;&]*\b(commit|merge|rebase|cherry-pick)\b/u;
const BUILD_RE = /run (build|dev)\b|\bvite\b|npx vite|http\.server|serve\b/u;
const GIT_RE = /(^|[;&|(]\s*)git\b/u;
const MEM_RE = /Get-CimInstance|freemem|Get-Process/u;
const READ_RE = /^(sed -n|cat|grep|rg|head|tail|ls|find|wc|awk|nl|diff|file|stat|echo|printf|test|\[)\b/u;
const EDIT_RE = /sed -i|cat >|> "?\S+\.(ts|vue|js|mjs|md|json)|tee /u;
const PREFIX_RE = /^(cd\s+("[^"]*"|\S+)\s*(&&|;)\s*|[A-Za-z_]+=("[^"]*"|\S*)\s*;?\s*)/u;

function stripPrefix(cmd: string): string {
  let c = cmd.trim();
  for (;;) {
    const m = PREFIX_RE.exec(c);
    if (!m || !m[0]) return c;
    c = c.slice(m[0].length);
  }
}

function bashKind(cmd: string): string {
  if ((WAIT_RE.test(cmd) || /clock|clk\d/u.test(cmd)) && !TEST_RE.test(cmd)) return 'wait';
  if (/fleet\.sh"?\s+(paused|clock)/u.test(cmd)) return 'wait';
  if (TEST_RE.test(cmd)) return 'tests';
  if (TYPE_RE.test(cmd)) return 'typecheck';
  if (FLEET_RE.test(cmd)) return 'fleet.sh';
  if (GITW_RE.test(cmd)) return 'git-commit/merge';
  if (BUILD_RE.test(cmd)) return 'build/serve';
  const s = stripPrefix(cmd);
  if (GIT_RE.test(s) || cmd.trimStart().startsWith('git')) return 'git';
  if (MEM_RE.test(cmd)) return 'ram-check';
  if (EDIT_RE.test(cmd)) return 'bash-edit';
  if (READ_RE.test(s)) return 'bash-read';
  return 'bash-other';
}

function toolKind(name: string, cmd: string): string {
  if (name === 'Bash' || name === 'PowerShell') return bashKind(cmd);
  if (name === 'Read' || name === 'Grep' || name === 'Glob') return 'read';
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return 'edit';
  if (name.includes('Browser') || name.includes('claude-in-chrome')) return 'browser';
  if (name === 'Agent' || name === 'Task') return 'agent-spawn';
  if (name === 'Monitor' || name === 'TaskOutput') return 'wait';
  if (name === 'AskUserQuestion') return 'ask-operator';
  return 'meta'; // ToolSearch, Skill, SendMessage, TaskStop, ...
}

const READONLY = new Set(['read', 'bash-read', 'git', 'ram-check']);
const NONREAL = new Set(['wait', 'agent-spawn-sync', 'ask-operator']);
const BG_REAL = new Set(['tests', 'typecheck', 'git-commit/merge']); // clocks, wake loops, servers are not work
const STALL = 300;
const OUTAGE = 45 * 60;
const MISS_GAP = 300;
const MISS_MIN = 20000;
const CARRY_TARGET = 0.35; // report lines, not gates: parent carry-over share, and a fleet subagent's first prompt
const SUB_START_TARGET = 45000;
// The wake loop's last line when a pause lifts (lib wakeLoop): the fallback's resume evidence.
const RESUMED_RE = /(?:^|\n)resumed\s*$/u;
const PRIO = ['ask-operator', 'model-stall', 'idle:coordinator', 'idle:operator', 'idle:wait-subagent',
  'agent-spawn-sync', 'idle', 'wait', 'bg:'];

// ---------------------------------------------------------------------------------------------- parsing

const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const TASK_ID_RE = /<task-id>([^<]+)<\/task-id>/gu;

function wakeReason(text: string, bg: Map<string, [number, string]>): string {
  if (text.includes('Stop hook feedback')) return 'idle:stop-hook';
  if (text.includes('<task-notification>')) {
    const kinds = [...text.matchAll(TASK_ID_RE)].map((m) => m[1] ?? '').filter((i) => !i.startsWith('__'))
      .map((i) => bg.get(i)?.[1] ?? 'agent');
    if (kinds.includes('agent')) return 'idle:wait-subagent';
    if (kinds.includes('wait')) return 'idle:wake-loop/clock';
    return 'idle:bg-' + (kinds[0] ?? 'other');
  }
  if (text.includes('agent-message') && text.includes('Subagent hand-back')) return 'idle:wait-subagent';
  if (text.includes('cross-session-message') || text.includes('Another Claude session')) return 'idle:coordinator-msg';
  return 'idle:operator/prompt';
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return arr(content).map((b) => (isBlock(b) ? str(b.text) : '')).join(' ');
}

async function parse(file: string, tag: Tag, meta: SubMeta = {}): Promise<Transcript> {
  const iv: Iv[] = [];
  const msgs = new Map<string, Msg>();
  const reqOf = new Map<string, string>(); // message id -> the first requestId it carried
  const tools: ToolRec[] = [];
  const seenTool = new Set<string>();
  const pending = new Map<string, ToolRec>();
  const bg = new Map<string, [number, string]>();
  const bgRec = new Map<string, ToolRec>();
  const enq = new Map<string, number[]>();
  let prev: number | null = null;
  let first: number | null = null;
  let last: number | null = null;
  let badLines = 0;
  const resumes: number[] = [];

  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const raw of rl) {
    if (!raw) continue;
    let parsed: unknown;
    try { parsed = parseJson(raw); } catch { badLines++; continue; }
    if (!isLine(parsed)) continue;
    const o = parsed;
    const now = Date.parse(str(o.timestamp)) / 1000;
    if (!Number.isFinite(now)) continue;
    const type = o.type;
    if (type === 'queue-operation') {
      if (o.operation === 'enqueue') {
        for (const m of str(o.content).matchAll(TASK_ID_RE)) {
          const id = m[1] ?? '';
          const list = enq.get(id) ?? [];
          list.push(now);
          enq.set(id, list);
        }
      }
      continue;
    }
    if (type !== 'assistant' && type !== 'user') continue;
    const m = o.message && typeof o.message === 'object' ? o.message : {};
    first ??= now;
    last = now;

    if (type === 'assistant') {
      // One response is one message id, and not every line of it carries a requestId (nor do copies in other
      // transcripts). A line with a requestId other than the one the id first had is a second request on a reused id.
      const base = str(m.id) || str(o.uuid) || `line-${now}`;
      const rid = str(o.requestId);
      const firstRid = reqOf.get(base);
      if (firstRid === undefined && rid) reqOf.set(base, rid);
      const id = firstRid !== undefined && rid && rid !== firstRid ? `${base}|${rid}` : base;
      const model = str(m.model);
      let d = msgs.get(id);
      if (!d) {
        d = { id, ts: now, end: now, model, tools: [], stop: null, chars: 0, fast: false, cost: 0, adv: [], iters: [],
          u: { in: 0, out: 0, outRecorded: 0, cr: 0, cw: 0, c5: 0, c1h: 0 } };
        msgs.set(id, d);
      }
      d.end = now;
      d.model ||= model; // the first line may lack it
      const u = m.usage && typeof m.usage === 'object' ? m.usage : {};
      const cc = u.cache_creation && typeof u.cache_creation === 'object' ? u.cache_creation : {};
      // One message spans several lines; take the largest value each field reached rather than adding.
      d.u.in = Math.max(d.u.in, num(u.input_tokens));
      d.u.outRecorded = Math.max(d.u.outRecorded, num(u.output_tokens));
      d.u.cr = Math.max(d.u.cr, num(u.cache_read_input_tokens));
      d.u.cw = Math.max(d.u.cw, num(u.cache_creation_input_tokens));
      d.u.c5 = Math.max(d.u.c5, num(cc.ephemeral_5m_input_tokens));
      d.u.c1h = Math.max(d.u.c1h, num(cc.ephemeral_1h_input_tokens));
      if (u.speed === 'fast') d.fast = true;
      // usage.iterations lists the requests of a turn: type `message` ones are the turn itself (its top-level usage is
      // their sum, and each is priced on its own prompt length), `advisor_message` ones are the advisor's own tokens
      // under its model, on top. The array repeats on each line of the message; keep the largest value per field.
      const seen = { message: 0, advisor_message: 0 };
      for (const it of arr(u.iterations)) {
        const kind = isObj(it) ? it['type'] : null;
        if (!isObj(it) || (kind !== 'message' && kind !== 'advisor_message')) continue;
        const list = kind === 'message' ? d.iters : d.adv;
        const slot = list[seen[kind]] ?? { model: '', u: { in: 0, out: 0, outRecorded: 0, cr: 0, cw: 0, c5: 0, c1h: 0 }, cost: 0 };
        list[seen[kind]++] = slot;
        const icc = isObj(it['cache_creation']) ? it['cache_creation'] : {};
        slot.model = str(it['model']) || slot.model;
        slot.u.in = Math.max(slot.u.in, num(it['input_tokens']));
        slot.u.out = slot.u.outRecorded = Math.max(slot.u.outRecorded, num(it['output_tokens']));
        slot.u.cr = Math.max(slot.u.cr, num(it['cache_read_input_tokens']));
        slot.u.cw = Math.max(slot.u.cw, num(it['cache_creation_input_tokens']));
        slot.u.c5 = Math.max(slot.u.c5, num(icc['ephemeral_5m_input_tokens']));
        slot.u.c1h = Math.max(slot.u.c1h, num(icc['ephemeral_1h_input_tokens']));
      }
      if (typeof m.stop_reason === 'string') d.stop = m.stop_reason;
      if (prev !== null && now > prev) {
        const lab = now - prev < STALL && model !== '<synthetic>' ? 'model' : 'model-stall>5min';
        iv.push([prev, now, lab, lab === 'model', tag]);
      }
      for (const b of arr(m.content)) {
        if (!isBlock(b)) continue;
        if (b.type === 'text') d.chars += str(b.text).length;
        else if (b.type === 'tool_use') {
          const tid = str(b.id);
          if (!tid || seenTool.has(tid)) continue;
          seenTool.add(tid);
          const inp: ToolInput = b.input && typeof b.input === 'object' ? b.input : {};
          d.chars += JSON.stringify(inp).length;
          const name = str(b.name);
          const cmd = str(inp.command);
          const rec: ToolRec = { id: tid, ts: now, name, kind: toolKind(name, cmd), cmd, fp: str(inp.file_path),
            off: num(inp.offset), lim: num(inp.limit), dur: null, bgdur: null };
          pending.set(tid, rec);
          tools.push(rec);
          d.tools.push(rec);
        }
      }
      prev = now;
      continue;
    }

    // user line: tool results, or something that woke the session
    const c = m.content;
    const results = arr(c).filter(isBlock).filter((b) => b.type === 'tool_result');
    if (results.length) {
      const ks: string[] = [];
      for (const b of results) {
        const tid = str(b.tool_use_id);
        const rec = pending.get(tid);
        pending.delete(tid);
        let k = rec ? rec.kind : 'meta';
        if (rec) {
          const txt = blockText(b.content);
          rec.dur = now - rec.ts;
          if (RESUMED_RE.test(txt)) resumes.push(now);
          const bgm = /running in background with ID: (\w+)/u.exec(txt);
          if (bgm && nonEmpty(bgm[1])) { bg.set(bgm[1], [now, k]); bgRec.set(bgm[1], rec); }
          if (rec.name === 'Agent' || rec.name === 'Task') {
            k = txt.includes('Async agent launched') || (txt.includes('agentId') && rec.dur < 5) ? 'agent-spawn' : 'agent-spawn-sync';
          }
        }
        ks.push(k);
      }
      if (prev !== null) {
        const from = prev, span = (now - prev) / ks.length;
        for (const [j, k] of ks.entries()) iv.push([from + j * span, from + (j + 1) * span, k, !NONREAL.has(k), tag]);
      }
    } else if (prev !== null) {
      iv.push([prev, now, wakeReason(blockText(c), bg), false, tag]);
    }
    prev = now;
  }

  // A background shell ends when its notification is queued, not when its launch call returned.
  for (const [id, [start, k]] of bg) {
    const end = (enq.get(id) ?? []).find((t) => t > start);
    const rec = bgRec.get(id);
    if (end === undefined || !rec) continue;
    rec.bgdur = end - start;
    iv.push([start, end, 'bg:' + k, BG_REAL.has(k), tag]);
  }

  const list = [...msgs.values()].filter((x) => x.model !== '<synthetic>').sort((a, b) => a.ts - b.ts);
  for (const x of list) {
    const u = x.u;
    // Without the TTL breakdown, a cache write is counted at the cheaper 5 minute rate.
    if (u.c5 + u.c1h < u.cw) u.c5 += u.cw - u.c5 - u.c1h;
    u.out = x.stop === null ? Math.max(u.outRecorded, Math.round(x.chars / 4)) : u.outRecorded;
    for (const a of [...x.iters, ...x.adv]) if (a.u.c5 + a.u.c1h < a.u.cw) a.u.c5 += a.u.cw - a.u.c5 - a.u.c1h;
    for (const a of x.adv) a.cost = usdOf(a.model, a.u);
    x.cost = costOf(x);
  }
  return { file, tag, iv, msgs: list, tools, first, last, badLines, meta, resumes };
}

// ---------------------------------------------------------------------------------------------- run dir

function nativePath(p: string): string {
  // Git Bash hands node /c/Users/...; on Windows node would read that as C:\c\Users.
  const m = process.platform === 'win32' ? /^\/([a-zA-Z])(\/.*)?$/u.exec(p) : null;
  return m ? `${m[1]}:${m[2] ?? '/'}` : p;
}

function readText(p: string): string {
  try { return readFileSync(p, 'utf8'); } catch { return ''; }
}

function listDir(p: string): string[] {
  try { return readdirSync(p); } catch { return []; }
}

function mtime(p: string): number | null {
  try { return statSync(p).mtimeMs / 1000; } catch { return null; }
}

function isDir(p: string): boolean {
  try { return statSync(p).isDirectory(); } catch { return false; }
}

const SID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

function readChips(run: string): Map<string, string> {
  const chips = new Map<string, string>();
  for (const f of listDir(join(run, 'chips'))) {
    if (!SID_RE.test(f)) continue;
    const chip = readText(join(run, 'chips', f)).split(/\r?\n/u)[0]?.trim() ?? '';
    if (chip) chips.set(f, chip);
  }
  return chips;
}

function frontMatter(file: string): Record<string, string> {
  const fm: Record<string, string> = {};
  const parts = readText(file).split(/^---\s*$/mu);
  for (const l of (parts[1] ?? '').split(/\r?\n/u)) {
    const i = l.indexOf(':');
    if (i > 0) fm[l.slice(0, i).trim()] = l.slice(i + 1).replace(/#.*$/u, '').trim();
  }
  return fm;
}

function readTasks(run: string): Task[] {
  const tasks: Task[] = [];
  const claimed = join(run, 'tasks', 'claimed');
  for (const id of listDir(claimed)) {
    if (id.includes('.') || !isDir(join(claimed, id))) continue;
    const own = readText(join(claimed, id, 'owner'));
    const chip = /chip (\S+)/u.exec(own)?.[1];
    const cl = /claimed (\S+)/u.exec(own)?.[1];
    if (!nonEmpty(chip) || !nonEmpty(cl) || chip.startsWith('planner')) continue;
    const start = Date.parse(cl) / 1000;
    if (!Number.isFinite(start)) continue;
    const doneAt = mtime(join(run, 'tasks', 'done', id));
    const fm = frontMatter(join(run, 'tasks', 'ready', `${id}.md`));
    tasks.push({ id, chip, start, end: doneAt ?? Date.now() / 1000, done: doneAt !== null,
      kind: fm['kind'] ?? '?', needs: fm['needs'] ?? '?', budget: Number(fm['budget']) || 0 });
  }
  return tasks;
}

type Window = [start: number, end: number];

// The operator's pauses. A pause still standing (PAUSED present) runs to now; a pause line with no resume
// after it and no PAUSED is a log cut short and is dropped.
function readPauses(run: string, byChip: Map<string, Session[]>): { source: string; windows: Window[] } {
  const log = readText(join(run, 'pauses.log'));
  const ws: Window[] = [];
  if (log) {
    let open: number | null = null;
    for (const l of log.split(/\r?\n/u)) {
      const m = /^(paused|resumed) (\S+)/u.exec(l);
      const t = m ? Date.parse(m[2] ?? '') / 1000 : NaN;
      if (!m || !Number.isFinite(t)) continue;
      if (m[1] === 'paused') open ??= t;
      else if (open !== null) { if (t > open) ws.push([open, t]); open = null; }
    }
    if (open !== null && existsSync(join(run, 'PAUSED'))) ws.push([open, Date.now() / 1000]);
    return { source: 'pauses.log', windows: merge(ws) };
  }
  // Fallback: each ack to its chip's next `resumed`. Two acks before one resume, or none after an ack, is a
  // guess either way: then no window at all, and the idle time stays where it was.
  let any = false;
  for (const [chip, ss] of byChip) {
    const stops = [...readText(join(run, `${chip}.notes.md`)).matchAll(/^stopped \(paused (\S+)\)/gmu)]
      .map((m) => Date.parse(m[1] ?? '') / 1000).filter(Number.isFinite).sort((a, b) => a - b);
    if (!stops.length) continue;
    any = true;
    const ev = ss.flatMap((s) => s.parent.resumes).sort((a, b) => a - b);
    for (const [i, st] of stops.entries()) {
      const end = ev.find((t) => t > st);
      const next = stops[i + 1];
      if (end === undefined || (next !== undefined && next < end)) return { source: 'notes, ambiguous: not used', windows: [] };
      ws.push([st, end]);
    }
  }
  return { source: any ? 'notes' : 'none', windows: merge(ws) };
}

function merge(ws: Window[]): Window[] {
  const out: Window[] = [];
  for (const [a, b] of [...ws].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

function projectsRoot(): string {
  return join(filled(process.env['CLAUDE_CONFIG_DIR']) ?? join(homedir(), '.claude'), 'projects');
}

function locateSessions(sids: string[], primary: string): Map<string, string> {
  const found = new Map<string, string>();
  const missing: string[] = [];
  for (const sid of sids) {
    if (existsSync(join(primary, `${sid}.jsonl`))) found.set(sid, primary); else missing.push(sid);
  }
  if (missing.length) {
    const root = projectsRoot();
    for (const d of listDir(root)) {
      for (const sid of missing) {
        if (!found.has(sid) && existsSync(join(root, d, `${sid}.jsonl`))) found.set(sid, join(root, d));
      }
    }
  }
  return found;
}

// A relaunch overwrites `coordinator`, so the earlier coordinators are found by what they ran: the relaunch prompt
// `resume <run> --take-over`, run by the fresh coordinator in a Bash call or handed to it by the relaunching one in a start_session/spawn_task prompt (`fleet.sh|fleet.mts resume`). Text that
// merely quotes it (a chat, a tool result) does not count. They may sit in the project folder of a worktree
// (`<slug>--claude-worktrees-<name>`), so scan the project folder and those siblings. A fork (`claude --resume --fork-session`)
// copies the source's whole history, take-over call included, so a call counts for the session that has it first by file
// birth time (ties by session id); a session owning none of its calls is no coordinator. Transcripts older than the run dir are skipped.
// No fork marker exists in the jsonl, so "first by birth time" stands in for "the source"; on a filesystem
// without birth time it falls back to mtime. Lines are read one at a time: a transcript can pass ~512 MB.
async function takeOverCalls(file: string, re: RegExp): Promise<string[]> {
  const uuids: string[] = [];
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('--take-over')) continue;
    let o: unknown;
    try { o = parseJson(line); } catch { continue; }
    if (!isLine(o)) continue;
    const blocks = o.type === 'assistant' ? arr(o.message?.content).filter(isBlock) : [];
    if (blocks.some((b) => b.type === 'tool_use' && re.test(JSON.stringify(b.input ?? {})))) {
      uuids.push(str(o.uuid) || `line-${uuids.length}-${file}`);
    }
  }
  return uuids;
}

// Returns session id -> project dir, ordered oldest file first (the source before its forks).
async function findCoordinators(run: string, primary: string): Promise<Map<string, string>> {
  // Syntax characters only: under `u`, escaping a space or `~` is itself a SyntaxError.
  const name = basename(run).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const re = new RegExp(String.raw`fleet\.(?:sh|mjs)\b[^\n]*?\bresume\b[^\n]*?(?<![A-Za-z0-9_-])${name}\W{0,8}--take-over`, 'u');
  const since = statSync(run).birthtimeMs || 0;
  const root = dirname(primary), base = basename(primary);
  const cands: { sid: string; dir: string; born: number; uuids: string[] }[] = [];
  for (const d of listDir(root)) {
    if (d !== base && !d.startsWith(`${base}--claude-worktrees-`)) continue;
    for (const f of listDir(join(root, d))) {
      const sid = f.slice(0, -'.jsonl'.length);
      if (!f.endsWith('.jsonl') || !SID_RE.test(sid)) continue;
      try {
        const st = statSync(join(root, d, f));
        if (st.mtimeMs < since) continue;
        const uuids = await takeOverCalls(join(root, d, f), re);
        if (uuids.length) cands.push({ sid, dir: join(root, d), born: st.birthtimeMs || st.mtimeMs, uuids });
      } catch { /* unreadable: not ours */ }
    }
  }
  cands.sort((a, b) => a.born - b.born || a.sid.localeCompare(b.sid));
  const owner = new Map<string, string>();
  for (const c of cands) for (const u of c.uuids) if (!owner.has(u)) owner.set(u, c.sid);
  return new Map(cands.filter((c) => c.uuids.some((u) => owner.get(u) === c.sid)).map((c) => [c.sid, c.dir]));
}

function walkJsonl(dir: string, out: string[] = []): string[] {
  let entries: Dirent[];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'tool-results') walkJsonl(p, out); } else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

function readMeta(jsonl: string): SubMeta {
  try { const v = parseJson(readFileSync(jsonl.replace(/\.jsonl$/u, '.meta.json'), 'utf8')); return isSubMeta(v) ? v : {}; } catch { return {}; }
}

async function loadSession(sid: string, dir: string): Promise<Session> {
  const subFiles = walkJsonl(join(dir, sid));
  const [parent, ...subs] = await Promise.all([
    parse(join(dir, `${sid}.jsonl`), 'parent'),
    ...subFiles.map((f) => parse(f, 'sub', readMeta(f))),
  ]);
  return { sid, parent: parent, subs: subs.filter((s) => s.msgs.length > 0) };
}

// ---------------------------------------------------------------------------------------------- analysis

const add = (m: Map<string, number>, k: string, v: number): void => { m.set(k, (m.get(k) ?? 0) + v); };

function sweep(ivs: Iv[], a: number, b: number, paused: Window[] = []): { res: Map<string, number>; where: Map<string, number> } {
  const use: Iv[] = [];
  const ev: [number, boolean, number][] = [];
  for (const iv of ivs) {
    const [s, e, k, real, tag] = iv;
    if (!(e > a && s < b && e > s) || (!real && tag !== 'parent')) continue;
    const x: Iv = [Math.max(s, a), Math.min(e, b), k, real, tag];
    ev.push([x[0], true, use.length], [x[1], false, use.length]);
    use.push(x);
  }
  ev.sort((p, q) => p[0] - q[0]);
  const res = new Map<string, number>();
  const where = new Map<string, number>();
  const realOn = new Map<number, Iv>();
  const idleOn = new Map<number, Iv>();
  let idleRun: [number, number, string][] = [];
  const inPause = (x: number, y: number): number => paused.reduce((t, [p, q]) => t + Math.max(0, Math.min(y, q) - Math.max(x, p)), 0);
  // Idle inside a pause is paused; only what is left of the stretch can make it an outage.
  const flush = (): void => {
    const total = idleRun.reduce((t, [x, y]) => t + y - x - inPause(x, y), 0);
    for (const [x, y, lab] of idleRun) {
      const p = inPause(x, y);
      if (p) add(res, 'paused', p);
      if (y - x > p) add(res, total > OUTAGE ? 'outage(idle run>45m)' : lab, y - x - p);
      add(where, 'idle', y - x);
    }
    idleRun = [];
  };
  const seg = (x: number, y: number): void => {
    if (y <= x) return;
    if (realOn.size) {
      flush();
      const share = (y - x) / realOn.size;
      for (const v of realOn.values()) {
        add(res, v[2].startsWith('bg:') ? v[2].slice(3) : v[2], share);
        add(where, v[4], share);
      }
      return;
    }
    const cov = [...idleOn.values()].map((v) => v[2]);
    let lab = 'idle:no-record';
    for (const p of PRIO) {
      const hit = cov.find((k) => k.startsWith(p));
      if (nonEmpty(hit)) { lab = hit.startsWith('idle') ? hit : 'idle:' + hit; break; }
    }
    idleRun.push([x, y, lab]);
  };
  let cur = a;
  for (let i = 0; i < ev.length;) {
    const t = ev[i]?.[0] ?? 0;
    seg(cur, t);
    cur = Math.max(cur, t);
    for (let e = ev[i]; e !== undefined && e[0] === t; e = ev[i]) {
      const [, start, idx] = e;
      const x = use[idx];
      i++;
      if (x === undefined) continue;
      const on = x[3] ? realOn : idleOn;
      if (start) on.set(idx, x); else on.delete(idx);
    }
  }
  seg(cur, b);
  flush();
  return { res, where };
}

function bucket(k: string): string {
  if (k === 'model') return 'model';
  if (k === 'tests' || k === 'typecheck') return 'tests/typecheck';
  if (k === 'browser') return 'browser';
  if (k.startsWith('outage')) return 'outages >45m';
  if (k === 'paused') return 'paused';
  if (k === 'idle:ask-operator' || k === 'idle:operator/prompt') return 'waits on operator';
  if (k.startsWith('idle')) return 'other waits';
  return 'other tools';
}
const BUCKETS = ['model', 'tests/typecheck', 'other tools', 'browser', 'waits on operator', 'other waits', 'outages >45m', 'paused'];

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.min(lo + 1, s.length - 1);
  const a = s[lo] ?? 0, b = s[hi] ?? 0;
  return a + (b - a) * (i - lo);
}

function emptyTok(): Tok & { cost: number; msgs: number } {
  return { in: 0, out: 0, outRecorded: 0, cr: 0, cw: 0, c5: 0, c1h: 0, cost: 0, msgs: 0 };
}
type TokTotals = ReturnType<typeof emptyTok>;
const TOK_KEYS: (keyof TokTotals)[] = ['in', 'out', 'outRecorded', 'cr', 'cw', 'c5', 'c1h', 'cost', 'msgs'];
function addTok(t: Tok & { cost: number; msgs: number }, m: Msg): void {
  for (const u of [m.u, ...m.adv.map((a) => a.u)]) {
    t.in += u.in; t.out += u.out; t.outRecorded += u.outRecorded; t.cr += u.cr; t.cw += u.cw; t.c5 += u.c5; t.c1h += u.c1h;
  }
  t.cost += m.cost; t.msgs++;
}

const SED_RE = /sed -n\s+['"]?(\d+)(?:,(\d+))?p['"]?\s+['"]?([^\s'"|;]+\.[A-Za-z0-9]+)/u;
const CAT_RE = /^(?:cat(?: -n)?|head(?: -n)?(?: -?(\d+))?)\s+['"]?([^\s'"|;]+\.[A-Za-z0-9]+)/u;

// Which lines of which file a read covered. Paging through a file is not re-reading it, so a read counts
// as a re-read only when its range overlaps one this transcript already read.
function readSpan(x: ToolRec): [file: string, from: number, to: number] | null {
  const norm = (p: string): string => p.replace(/\\/gu, '/').toLowerCase();
  if (x.name === 'Read' && x.fp) {
    const from = Math.max(1, x.off || 1);
    return [norm(x.fp), from, from + (x.lim || 2000) - 1];
  }
  if (x.kind !== 'bash-read') return null;
  const s = stripPrefix(x.cmd);
  const sed = SED_RE.exec(s);
  if (sed) { const a = Number(sed[1]); return [norm(sed[3] ?? ''), a, nonEmpty(sed[2]) ? Number(sed[2]) : a]; }
  const cat = CAT_RE.exec(s);
  if (cat) return [norm(cat[2] ?? ''), 1, s.startsWith('head') ? Number(cat[1] ?? 10) : Infinity];
  return null;
}

// Turn habits of one transcript (M36): one-tool turns, read-only turns that could have been batched with
// the one before, long streaks of single reads, re-reads of a file range already read, repeated tests.
type Habits = ReturnType<typeof habits>;
const HAB_KEYS: (keyof Habits)[] = ['turns', 'oneTool', 'mergeable', 'streaks', 'streakTurns', 'reads', 'rereads', 'sameFile', 'repTests', 'repTestSec'];
function habits(t: Transcript) {
  let mergeable = 0, oneTool = 0, run = 0, single = 0, streakTurns = 0, streaks = 0, turns = 0;
  for (const m of t.msgs) {
    turns++;
    if (m.tools.length === 1) oneTool++;
    const only = m.tools.length === 1 ? m.tools[0] : undefined;
    const ro = only !== undefined && READONLY.has(only.kind);
    run = ro ? run + 1 : 0;
    if (run >= 2) mergeable++;
    const sr = only !== undefined && (only.kind === 'read' || only.kind === 'bash-read');
    if (sr) single++;
    else { if (single >= 8) { streaks++; streakTurns += single; } single = 0; }
  }
  if (single >= 8) { streaks++; streakTurns += single; }
  const seen = new Map<string, [number, number][]>();
  const testSeen = new Set<string>();
  let reads = 0, repTestSec = 0, repTests = 0, rereads = 0, sameFile = 0;
  for (const x of t.tools) {
    const span = readSpan(x);
    if (span) {
      const [file, a, b] = span;
      const prior = seen.get(file) ?? [];
      reads++;
      if (prior.length) sameFile++;
      if (prior.some(([pa, pb]) => a <= pb && pa <= b)) rereads++;
      prior.push([a, b]);
      seen.set(file, prior);
    }
    if (x.kind === 'tests' || x.kind === 'typecheck') {
      const k = stripPrefix(x.cmd).replace(/\s+/gu, ' ');
      if (testSeen.has(k)) { repTests++; repTestSec += x.bgdur ?? x.dur ?? 0; }
      testSeen.add(k);
    }
  }
  return { turns, oneTool, mergeable, streaks, streakTurns, reads, rereads, sameFile, repTests, repTestSec };
}

// Cache rewrites after idle: a message that wrote a large prefix after more than five minutes of silence in
// its own transcript. What it cost over a cache read of the same tokens is the price of the gap.
function cacheMisses(t: Transcript) {
  const out: { at: number; gapMin: number; tokens: number; extra: number; tag: Tag }[] = [];
  let prevEnd: number | null = null;
  for (const m of t.msgs) {
    if (prevEnd !== null && m.ts - prevEnd > MISS_GAP && m.u.cw >= MISS_MIN) {
      const extra = requestsOf(m).reduce((c, u) => {
        const p = priceOf(m.model, promptOf(u));
        return c + (u.c5 * (p.w5m - p.cr) + u.c1h * (p.w1h - p.cr)) / 1e6;
      }, 0);
      out.push({ at: m.ts, gapMin: (m.ts - prevEnd) / 60, tokens: m.u.cw, extra, tag: t.tag });
    }
    prevEnd = m.end;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- main

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (n: string): string | null => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1] ?? null; };
  const valued = new Set(['--projects', '--prices']);
  const runArg = args.find((a, i) => !a.startsWith('--') && !valued.has(args[i - 1] ?? ''));
  if (!nonEmpty(runArg)) {
    console.error('usage: node fleet-analyze.mts <run-dir> [--projects <dir>] [--json] [--prices <file>]');
    process.exit(2);
  }
  const run = resolve(nativePath(runArg));
  if (!isDir(run)) { console.error(`fleet-analyze: no run directory at ${run}`); process.exit(2); }
  const pricesFile = flag('--prices');
  if (nonEmpty(pricesFile)) {
    try {
      const extra = parseJson(readFileSync(nativePath(pricesFile), 'utf8'));
      for (const [k, v] of Object.entries(isObj(extra) ? extra : {})) {
        const base = PRICES[k] ?? { in: 0, out: 0, cr: 0, w5m: 0, w1h: 0 }, row = isObj(v) ? v : {};
        const pick = (f: keyof Rates): number => { const x = row[f]; return typeof x === 'number' ? x : base[f]; };
        PRICES[k] = { in: pick('in'), out: pick('out'), cr: pick('cr'), w5m: pick('w5m'), w1h: pick('w1h'), ...(base.long ? { long: base.long } : {}) };
      }
    } catch (e) { console.error(`fleet-analyze: could not read --prices ${pricesFile}: ${errMessage(e)}`); process.exit(2); }
  }
  const projectRoot = resolve(run, '..', '..');
  const projArg = flag('--projects');
  const primary = nonEmpty(projArg) ? resolve(nativePath(projArg)) : join(projectsRoot(), projectRoot.replace(/[^A-Za-z0-9]/gu, '-'));

  const chips = readChips(run);
  const coord = readText(join(run, 'coordinator')).split(/\r?\n/u)[0]?.trim() ?? '';
  const sids = [...chips.keys()];
  const scanned = await findCoordinators(run, primary);
  const coords = new Set([...(SID_RE.test(coord) ? [coord] : []), ...scanned.keys()].filter((s) => !chips.has(s)));
  sids.push(...coords);
  const where = locateSessions(sids.filter((s) => !scanned.has(s) || chips.has(s)), primary);
  for (const [s, d] of scanned) if (coords.has(s)) where.set(s, d);
  const missing = sids.filter((s) => !where.has(s));
  const sessions = new Map<string, Session>();
  await Promise.all([...where].map(async ([sid, dir]) => { sessions.set(sid, await loadSession(sid, dir)); }));
  // A fork repeats the source's records, so one API message can sit in several sessions: count it once, in the
  // oldest session first (workers, then coordinators source-first). Ids made up for lines with none are not compared.
  const seenMsg = new Set<string>();
  const firstSight = (id: string): boolean => { if (seenMsg.has(id)) return false; seenMsg.add(id); return true; };
  for (const sid of new Set([...chips.keys(), ...scanned.keys(), ...coords])) {
    const s = sessions.get(sid);
    if (s) for (const t of [s.parent, ...s.subs]) t.msgs = t.msgs.filter((m) => m.id.startsWith('line-') || firstSight(m.id));
  }

  // chip -> its sessions (a relaunched or compacted worker can have several)
  const byChip = new Map<string, Session[]>();
  for (const [sid, chip] of [...chips].sort((a, b) => a[1].localeCompare(b[1]))) {
    const s = sessions.get(sid);
    if (s) byChip.set(chip, [...(byChip.get(chip) ?? []), s]);
  }

  let tasks = readTasks(run);
  const briefMode = tasks.length === 0;
  if (briefMode) {
    for (const [chip, ss] of byChip) {
      const firsts = ss.map((s) => s.parent.first).filter((x): x is number => x !== null);
      const lasts = ss.flatMap((s) => [s.parent.last, ...s.subs.map((x) => x.last)]).filter((x): x is number => x !== null);
      if (!firsts.length) continue;
      const marker = ['done', 'blocked', 'retired'].map((m) => mtime(join(run, `${chip}.${m}`))).find((x) => x !== null) ?? null;
      tasks.push({ id: `brief-${chip}`, chip, start: Math.min(...firsts), end: marker ?? Math.max(...lasts), done: marker !== null,
        kind: 'brief', needs: '?', budget: 0 });
    }
  }
  tasks = tasks.sort((a, b) => a.start - b.start);
  if (!tasks.length && !byChip.size) {
    console.error(`fleet-analyze: nothing to analyze in ${run}: no chips/<session-id> with a transcript and no claimed tasks` +
      (missing.length ? ` (${missing.length} session ids had no transcript under ${primary})` : ''));
    process.exit(1);
  }
  const done = tasks.filter((t) => t.done);
  const pauses = readPauses(run, byChip);
  const coordSessions = [...coords].map((s) => sessions.get(s)).filter((s): s is Session => !!s);
  // One-chat run (no worker chats): the coordinator's own subagents, at any depth, are the workers.
  const oneChat = byChip.size === 0;
  if (oneChat) {
    // One pseudo-worker per slot id; a subagent goes to the slot whose task window (latest claimed) holds its first line.
    // A subagent that starts outside every task window (planning, merging) joins no slot, only the token totals.
    const seen = new Set<string>();
    for (const cs of coordSessions) for (const t of cs.subs) {
      if (seen.has(resolve(t.file)) || t.first === null) continue;
      seen.add(resolve(t.file));
      let owner: Task | null = null;
      for (const k of tasks) if (k.start <= t.first && t.first <= k.end) owner = k;
      if (!owner) continue;
      const empty: Transcript = { file: '', tag: 'parent', iv: [], msgs: [], tools: [], first: null, last: null, badLines: 0, meta: {}, resumes: [] };
      const ss = byChip.get(owner.chip) ?? [{ sid: `slot-${owner.chip}`, parent: empty, subs: [] }];
      ss[0]?.subs.push(t);
      byChip.set(owner.chip, ss);
    }
  }

  // ---- per chip: intervals, task splits, tokens, habits
  const taskRows: TaskRow[] = [];
  const total = new Map<string, number>();
  const totalWhere = new Map<string, number>();
  const workers: WorkerRow[] = [];
  const workerTok = emptyTok(), parentTok = emptyTok(), subTok = emptyTok();
  const hab: Record<keyof Habits, number> = { turns: 0, oneTool: 0, mergeable: 0, streaks: 0, streakTurns: 0, reads: 0, rereads: 0, sameFile: 0, repTests: 0, repTestSec: 0 };
  const misses: ReturnType<typeof cacheMisses> = [];
  const subRows: { chip: string; desc: string; model: string; min: number; firstEditMin: number | null; cost: number }[] = [];
  const models = new Map<string, number>();
  let badLines = 0;
  const taskTok = new Map<string, ReturnType<typeof emptyTok>>();
  // A turn's context is its whole prompt: input + cache read + cache write.
  const ctxOf = (m: Msg): number => m.u.in + m.u.cr + m.u.cw;
  let carry = 0;
  const subStart = new Map<string, number[]>();

  for (const [chip, ss] of byChip) {
    const ivs: Iv[] = [];
    const ptok = emptyTok(), stok = emptyTok();
    const chipMsgs: Msg[] = [];
    let nsub = 0;
    for (const s of ss) {
      for (const t of [s.parent, ...s.subs]) {
        badLines += t.badLines;
        ivs.push(...t.iv);
        const h = habits(t);
        for (const k of HAB_KEYS) hab[k] += h[k];
        misses.push(...cacheMisses(t));
        for (const m of t.msgs) {
          addTok(t.tag === 'parent' ? ptok : stok, m);
          // One-chat subagents are totalled once, in the coordinator pass below.
          if (!oneChat) { addTok(t.tag === 'parent' ? parentTok : subTok, m); addTok(workerTok, m); add(models, m.model, 1); }
          chipMsgs.push(m);
        }
        if (t.tag === 'sub') {
          nsub++;
          const start = t.iv.length ? Math.min(...t.iv.map((x) => x[0])) : (t.first ?? 0);
          const firstEdit = t.tools.find((x) => x.kind === 'edit' || x.kind === 'bash-edit');
          const st = str(t.meta.agentType) || '?';
          if (t.msgs[0]) subStart.set(st, [...(subStart.get(st) ?? []), ctxOf(t.msgs[0])]);
          subRows.push({ chip, desc: str(t.meta.description) || basename(t.file), model: str(t.meta.model),
            min: ((t.last ?? start) - start) / 60, firstEditMin: firstEdit ? (firstEdit.ts - start) / 60 : null,
            cost: t.msgs.reduce((c, m) => c + m.cost, 0) });
        }
      }
    }
    const ctasks = tasks.filter((t) => t.chip === chip);
    // Each message goes to at most one task: the latest-claimed task whose window holds it.
    for (const m of chipMsgs) {
      let owner: Task | null = null;
      for (const t of ctasks) if (t.start <= m.ts && m.ts <= t.end) owner = t;
      if (owner) { const tt = taskTok.get(owner.id) ?? emptyTok(); addTok(tt, m); taskTok.set(owner.id, tt); }
    }
    // Carry-over: what each later task of a session re-read of the tasks before it, every turn. Per session,
    // since a fresh session starts from nothing.
    for (const s of ss) {
      const per = new Map<Task, { first: number; turns: number }>();
      for (const m of s.parent.msgs) {
        let owner: Task | null = null;
        for (const t of ctasks) if (t.start <= m.ts && m.ts <= t.end) owner = t;
        if (!owner) continue;
        const p = per.get(owner);
        if (p) p.turns++; else per.set(owner, { first: ctxOf(m), turns: 1 });
      }
      const [t1, ...later] = [...per.values()];
      for (const p of later) carry += Math.max(0, p.first - (t1?.first ?? 0)) * p.turns;
    }
    for (const t of ctasks) {
      const { res, where: w } = sweep(ivs, t.start, t.end, pauses.windows);
      const overlaps = ctasks.filter((o) => o !== t && o.start < t.end && o.end > t.start).map((o) => o.id);
      if (t.done && !overlaps.length) { for (const [k, v] of res) add(total, k, v); for (const [k, v] of w) add(totalWhere, k, v); }
      const buckets = new Map<string, number>();
      for (const [k, v] of res) add(buckets, bucket(k), v);
      const tk = taskTok.get(t.id) ?? emptyTok();
      taskRows.push({ id: t.id, chip, done: t.done, kind: t.kind, needs: t.needs, budget: t.budget,
        start: new Date(t.start * 1000).toISOString(), min: (t.end - t.start) / 60,
        buckets_min: Object.fromEntries([...buckets].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / 60).toFixed(1)])),
        split_min: Object.fromEntries([...res].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / 60).toFixed(1)])),
        where_min: Object.fromEntries([...w].map(([k, v]) => [k, +(v / 60).toFixed(1)])),
        overlaps, tokens: tk, cost: +tk.cost.toFixed(2) });
    }
    workers.push({ chip, sessions: ss.map((s) => s.sid), tasks_done: ctasks.filter((t) => t.done).length,
      tasks_open: ctasks.filter((t) => !t.done).length, subagents: nsub, parent: ptok, subs: stok,
      cost: +(ptok.cost + stok.cost).toFixed(2) });
  }

  // ---- coordinator
  const coordTok = emptyTok();
  // One-chat subagents are grouped by agent type and model; a file reached twice (any session, any depth) is counted once.
  const coordSubTok = emptyTok();
  const coordSubBy = new Map<string, { type: string; model: string; agents: Set<string>; tok: ReturnType<typeof emptyTok> }>();
  const seenSub = new Set<string>(oneChat ? [] : [...byChip.values()].flat().flatMap((s) => s.subs.map((t) => resolve(t.file))));
  for (const cs of coordSessions) {
    for (const m of cs.parent.msgs) { addTok(coordTok, m); add(models, m.model, 1); }
    for (const t of cs.subs) {
      if (seenSub.has(resolve(t.file))) continue;
      seenSub.add(resolve(t.file));
      const type = str(t.meta.agentType) || '?';
      for (const m of t.msgs) {
        add(models, m.model, 1);
        if (!oneChat) { addTok(coordTok, m); continue; }
        addTok(coordSubTok, m);
        const key = `${type}\t${m.model}`;
        const g = coordSubBy.get(key) ?? { type, model: m.model, agents: new Set<string>(), tok: emptyTok() };
        g.agents.add(t.file); addTok(g.tok, m); coordSubBy.set(key, g);
      }
    }
  }
  // They are the workers now: fold into the worker totals (no separate-chat workers exist in this mode).
  for (const dst of [workerTok, subTok]) for (const k of TOK_KEYS) dst[k] += coordSubTok[k];
  const coordSubRows = [...coordSubBy.values()].sort((a, b) => b.tok.cost - a.tok.cost)
    .map((g) => ({ type: g.type, model: g.model, agents: g.agents.size, msgs: g.tok.msgs, cost: g.tok.cost, tokens: g.tok }));
  const coordSubCount = new Set([...coordSubBy.values()].flatMap((g) => [...g.agents])).size;

  // ---- span
  const allT = [...byChip.values()].flat().flatMap((s) => [s.parent.first, s.parent.last]).filter((x): x is number => x !== null);
  const spanA = Math.min(...tasks.map((t) => t.start), ...allT);
  const spanB = Math.max(...tasks.map((t) => t.end), ...allT);

  const totalSec = [...total.values()].reduce((a, b) => a + b, 0);
  const bucketsTotal = new Map<string, number>();
  for (const [k, v] of total) add(bucketsTotal, bucket(k), v);
  const share = (b: string): number => (totalSec ? (bucketsTotal.get(b) ?? 0) / totalSec : 0);
  const mins = done.map((t) => (t.end - t.start) / 60);
  const firstEdits = subRows.map((s) => s.firstEditMin).filter((x): x is number => x !== null);
  const missTok = misses.reduce((a, m) => a + m.tokens, 0);
  const missUsd = misses.reduce((a, m) => a + m.extra, 0);
  const totalUsd = workerTok.cost + coordTok.cost;
  const perTask = done.length ? workerTok.cost / done.length : 0;

  // ---- recommendations: only where a number crosses a line, biggest first
  const recs: [number, string][] = [];
  const m1 = (b: string): string => `${((bucketsTotal.get(b) ?? 0) / 60).toFixed(0)} min (${(share(b) * 100).toFixed(0)}%)`;
  // An operator's pause is not lost time: it has its own bucket and no recommendation.
  const pausedNote = (bucketsTotal.get('paused') ?? 0) === 0 ? '' : ` (pauses the operator called, ${m1('paused')}, are not counted here)`;
  if (share('outages >45m') >= 0.1) recs.push([share('outages >45m'), `Idle stretches over 45 min took ${m1('outages >45m')} of task time${pausedNote}: nothing was recorded then, so find what stopped the workers (crash, restart, blind pane; M35) before blaming speed.`]);
  if (share('waits on operator') >= 0.05) recs.push([share('waits on operator'), `Workers waited on the operator ${m1('waits on operator')}: settle the open questions in the brief or a decisions file before launch.`]);
  if (share('tests/typecheck') >= 0.15) recs.push([share('tests/typecheck'), `Tests and typecheck took ${m1('tests/typecheck')}; ${hab.repTests} identical runs were repeated: scope runs to the changed files and keep one full run per task.`]);
  const mergeShare = hab.turns ? hab.mergeable / hab.turns : 0;
  if (hab.turns && hab.oneTool / hab.turns >= 0.8 && mergeShare >= 0.1) recs.push([mergeShare * share('model'), `${(hab.oneTool / hab.turns * 100).toFixed(0)}% of turns call exactly one tool and ${hab.mergeable} read-only turns followed another: batch independent reads into one turn (fleet-run, "Read in batches"; M36).`]);
  const reShare = hab.reads ? hab.rereads / hab.reads : 0;
  if (reShare >= 0.15) recs.push([reShare * 0.2, `${(reShare * 100).toFixed(0)}% of file reads re-read a range the same chat had read: hand subagents the file map the parent already has (M36).`]);
  if (totalUsd && missUsd / totalUsd >= 0.03) recs.push([missUsd / totalUsd, `${misses.length} cache rewrites after more than 5 min idle cost ~$${missUsd.toFixed(0)} (${(missUsd / totalUsd * 100).toFixed(0)}% of spend): a chat left idle past its cache TTL re-pays its whole prefix.`]);
  const fe = pct(firstEdits, 0.5);
  if (firstEdits.length >= 3 && fe >= 4) recs.push([0.05, `Subagents made their first edit after a median ${fe.toFixed(1)} min: pass them the files and line numbers already found instead of a bare goal (M36).`]);
  recs.sort((a, b) => b[0] - a[0]);
  const carryShare = parentTok.cr ? carry / parentTok.cr : 0;
  const subStartBy = Object.fromEntries([...subStart].sort((a, b) => b[1].length - a[1].length)
    .map(([k, v]) => [k, { n: v.length, median: pct(v, 0.5) }]));

  const report = {
    run: basename(run), run_dir: run, projects_dir: primary, brief_mode: briefMode,
    span: { start: new Date(spanA * 1000).toISOString(), end: new Date(spanB * 1000).toISOString(), hours: (spanB - spanA) / 3600 },
    workers_seen: byChip.size, one_chat: oneChat,
    coordinator_subagents: { count: coordSubCount, cost: coordSubTok.cost, by_type_model: coordSubRows },
    coordinator: coord || null, coordinator_found: coordSessions.length > 0, coordinator_sessions: coordSessions.length,
    missing_transcripts: missing.map((s) => ({ sid: s, chip: chips.get(s) ?? 'coordinator' })), bad_lines: badLines,
    tasks: { claimed: tasks.length, done: done.length, median_min: pct(mins, 0.5), p90_min: pct(mins, 0.9) },
    time: { total_min: totalSec / 60, buckets_min: Object.fromEntries(BUCKETS.map((b) => [b, +((bucketsTotal.get(b) ?? 0) / 60).toFixed(1)])),
      split_min: Object.fromEntries([...total].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / 60).toFixed(1)])),
      by_actor_min: Object.fromEntries([...totalWhere].map(([k, v]) => [k, +(v / 60).toFixed(1)])) },
    habits: { ...hab, one_tool_share: hab.turns ? hab.oneTool / hab.turns : 0, reread_share: reShare },
    subagents: { count: subRows.length, median_min: pct(subRows.map((s) => s.min), 0.5), p90_min: pct(subRows.map((s) => s.min), 0.9),
      median_first_edit_min: firstEdits.length ? fe : null, list: subRows },
    pauses: { source: pauses.source, paused_min: +((bucketsTotal.get('paused') ?? 0) / 60).toFixed(1),
      windows: pauses.windows.map(([a, b]) => ({ start: new Date(a * 1000).toISOString(), end: new Date(b * 1000).toISOString() })) },
    context: { carry_over: { share: carryShare, tokens: carry, parent_cache_read: parentTok.cr, target_max: CARRY_TARGET },
      subagent_start: { by_type: subStartBy, target_max: SUB_START_TARGET } },
    cache_misses: { count: misses.length, tokens: missTok, extra_usd: missUsd, list: misses.map((m) => ({ ...m, at: new Date(m.at * 1000).toISOString() })) },
    tokens: { workers: workerTok, workers_parent: parentTok, workers_subagents: subTok, coordinator: coordTok },
    cost: { total_usd: totalUsd, workers_usd: workerTok.cost, coordinator_usd: coordTok.cost, per_done_task_usd: perTask },
    models: Object.fromEntries(models),
    per_worker: workers, per_task: taskRows,
    prices: { table: PRICES, note: 'list-price estimates, $ per million tokens; cache writes 1.25x (5m) / 2x (1h) input', price_assumed_from: Object.fromEntries(unpriced) },
    recommendations: recs.slice(0, 5).map((r) => r[1]),
  };

  if (args.includes('--json')) { process.stdout.write(JSON.stringify(report, null, 1) + '\n'); return; }

  // ---- the human report
  const L: string[] = [];
  const f0 = (x: number): string => Math.round(x).toLocaleString('en-US');
  const usd = (x: number): string => `$${x >= 100 ? f0(x) : x.toFixed(2)}`;
  const Mt = (x: number): string => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : `${(x / 1e3).toFixed(0)}k`);
  const clock = (t: number): string => {
    const d = new Date(t * 1000);
    const p = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  L.push(`fleet-analyze ${report.run}: ${byChip.size} workers, span ${clock(spanA)} -> ${clock(spanB)} (${report.span.hours.toFixed(1)} h)`);
  if (missing.length) L.push(`  no transcript for ${missing.map((s) => `${chips.get(s) ?? 'coordinator'} (${s.slice(0, 8)})`).join(', ')}`);
  // A missing coordinator transcript is named above; this is the file naming something that is no session at all.
  if (coord && !sessions.has(coord) && !missing.includes(coord)) L.push(`  note: the coordinator file names "${coord.slice(0, 40)}", which is not among the sessions found`);
  L.push(`tasks done ${done.length} of ${tasks.length}${briefMode ? ' (briefs: one per worker)' : ''}; median ${pct(mins, 0.5).toFixed(1)} min, p90 ${pct(mins, 0.9).toFixed(1)}`);
  L.push(`where task time went (${f0(totalSec / 60)} min over done tasks that did not overlap):`);
  const bl = BUCKETS.map((b) => `${b} ${f0((bucketsTotal.get(b) ?? 0) / 60)} (${(share(b) * 100).toFixed(0)}%)`);
  L.push(`  ${bl.slice(0, 4).join(' | ')}`);
  L.push(`  ${bl.slice(4).join(' | ')}`);
  L.push(`turns ${f0(hab.turns)}: one tool call ${(report.habits.one_tool_share * 100).toFixed(0)}%, read-only turns after another ${f0(hab.mergeable)}, streaks of 8+ single reads ${hab.streaks} (${f0(hab.streakTurns)} turns)`);
  L.push(`re-reads ${f0(hab.rereads)} of ${f0(hab.reads)} file reads (${(reShare * 100).toFixed(0)}%) overlap lines already read; ${f0(hab.sameFile)} reopen a file already read`);
  L.push(`subagents ${subRows.length}: median ${report.subagents.median_min.toFixed(1)} min, first edit after median ${firstEdits.length ? fe.toFixed(1) : '-'} min; identical test/typecheck re-runs ${hab.repTests} (${(hab.repTestSec / 60).toFixed(1)} min)`);
  L.push(`parent context carry-over: ${(carryShare * 100).toFixed(0)}% of parent cache reads (${Mt(carry)} of ${Mt(parentTok.cr)}); target < ${CARRY_TARGET * 100}%`);
  const ssl = Object.entries(subStartBy).slice(0, 4).map(([k, v]) => `${k} ${Mt(v.median)} (${v.n})`);
  L.push(`subagent first-turn context, median: ${ssl.join(', ') || '-'}; fleet subagent target <= ${Mt(SUB_START_TARGET)}`);
  if (pauses.source !== 'none') L.push(`pauses (${pauses.source}): ${pauses.windows.length}, ${f0((bucketsTotal.get('paused') ?? 0) / 60)} min of idle task time paused, not lost`);
  L.push(`cache rewrites after >5 min idle: ${misses.length}, ${Mt(missTok)} tokens, ~${usd(missUsd)} over a cache read`);
  L.push(`tokens (workers): cache read ${Mt(workerTok.cr)}, cache write ${Mt(workerTok.cw)}, input ${Mt(workerTok.in)}, output ${Mt(workerTok.out)}`);
  L.push(`cost, list-price estimate: total ${usd(totalUsd)} = workers ${usd(workerTok.cost)} (parents ${usd(parentTok.cost)}, subagents ${usd(subTok.cost)}) + coordinator ${usd(coordTok.cost)}${coordSessions.length ? (coordSessions.length > 1 ? ` (${coordSessions.length} sessions)` : '') : ' (not found)'}`);
  L.push(`  per done task ${usd(perTask)} (worker spend / tasks done)`);
  if (oneChat && coordSubRows.length) {
    const sl = coordSubRows.slice(0, 8).map((g) => `${g.type.replace(/^makarasty:/u, '')} ${g.model.replace(/^claude-/u, '')} ${usd(g.cost)} (${g.agents})`);
    L.push(`  one-chat workers = coordinator subagents ${coordSubCount}: ${sl.join('; ')}${coordSubRows.length > 8 ? ` ... ${coordSubRows.length - 8} more in --json` : ''}`);
  }
  const wsorted = [...workers].sort((a, b) => b.cost - a.cost);
  const wl = wsorted.slice(0, 8).map((w) => {
    return `${w.chip} ${usd(w.cost)} (${usd(w.parent.cost)}+${usd(w.subs.cost)} sub, ${w.tasks_done} done)`;
  });
  for (let i = 0; i < wl.length; i += 4) L.push(`  ${i ? '' : 'per worker: '}${wl.slice(i, i + 4).join('; ')}`);
  if (workers.length > 8) L.push(`  ... ${workers.length - 8} more in --json`);
  L.push('slowest tasks:');
  for (const row of [...taskRows].filter((r) => r.done).sort((a, b) => b.min - a.min).slice(0, 5)) {
    const [top, v] = Object.entries(row.buckets_min)[0] ?? ['-', 0];
    L.push(`  ${row.chip} ${row.id.slice(0, 44).padEnd(44)} ${row.min.toFixed(1).padStart(6)} min, most ${top} ${v} min`);
  }
  if (report.recommendations.length) { L.push('recommendations:'); for (const r of report.recommendations) L.push(`  - ${r}`); }
  const assume = [`prices are list-price estimates from the table in fleet-analyze (docs/MODELS.md), cache writes 1.25x/2x input`];
  if (unpriced.size) assume.push(`PRICE GUESSED, no row for these models (the newest row of the family, else ${FALLBACK_MODEL}): ${[...unpriced].map(([m, row]) => `${m} -> ${row}`).join(', ')}`);
  if (badLines) assume.push(`${badLines} unreadable lines skipped`);
  L.push(`note: ${assume.join('; ')}; subagent output tokens partly estimated (chars/4)`);
  process.stdout.write(L.join('\n') + '\n');
}

main().catch((e: unknown) => { console.error(`fleet-analyze: ${e instanceof Error ? e.stack ?? e.message : String(e)}`); process.exit(1); });
