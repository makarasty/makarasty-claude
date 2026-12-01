#!/usr/bin/env node
// fleet-retro.mts - where a finished run's wall clock actually went, read from the workers' own transcripts.
//
// A run reports what it found. It does not report what it cost, and the questions that improve the next
// run are all about cost: how long a session stayed alive after its work was done, how many clocks nobody
// stopped, how much of a browser pane's life was spent driving a browser, how much of each worker's time
// was a gap where nothing happened. This reads those out of the host's session transcripts, so the answer
// is a measurement rather than fourteen chats' recollections.
//
//   node fleet-retro.mts <run-id>                     the table, for a run in the current project
//   node fleet-retro.mts <run-id> --dir <path>        transcripts elsewhere
//   node fleet-retro.mts <run-id> --json              machine readable
//
// HOST SPECIFIC. It assumes Claude Code's transcript layout: one JSONL per session under
// ~/.claude/projects/<slug>/, each line an object with a `timestamp`, assistant lines carrying
// `message.usage` and `message.content[].tool_use`. Every other script in this plugin is portable; this one
// is a forensics tool for this host, and `PORTING.md` names what a substitute would have to provide.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { arr, filled, isObj, nonEmpty, num, parseJson, rec, truthy } from '../hooks/safe.mts';
import type { Obj } from '../hooks/safe.mts';

// One session's line in the table; `spans` is the merged [start, end] ms intervals it spent driving a pane.
interface Row {
  chip: string; planner: boolean; lane: string;
  lifeMin: number; turns: number; outK: number; cacheM: number;
  paneDrivenMin: number; idleMin: number;
  afterDoneMin: number | null; afterDoneTurns: number | null;
  clocks: number; helperCalls: number; handClaims: number;
  ctxK: number; ctxMaxK: number; compactions: number;
  shellCalls: number; fileCalls: number; shellReads: number; editRefusals: number; limitFails: number;
  gateAfterMin: number | null; askAfterMin: number | null;
  spans: [number, number][];
}

const args = process.argv.slice(2);
// Not a flag, and not the value after one: `--dir <path> r1` named the path as the run.
const run = args.find((a, i) => !a.startsWith('--') && !['--dir', '--run-dir'].includes(args[i - 1] ?? ''));
const flag = (n: string, d: string | null = null): string | null => { const i = args.indexOf(n); return i === -1 ? d : (args[i + 1] ?? null); };
if (!nonEmpty(run)) { console.error('usage: node fleet-retro.mts <run-id> [--dir <transcripts>] [--json] [--run-dir <.fleet/run>]'); process.exit(2); }

// The host names a project's transcript directory after its path, with every separator and underscore
// flattened to a dash. Fall back to a search when that rule changes rather than telling the operator the
// directory does not exist.
// The config dir the host uses, as fleet-analyze and fleet-load read it.
const projects = path.join(filled(process.env['CLAUDE_CONFIG_DIR']) ?? path.join(os.homedir(), '.claude'), 'projects');
const slug = process.cwd().replace(/[\\/:_]/gu, '-');
let guess = path.join(projects, slug);
if (!fs.existsSync(guess) && fs.existsSync(projects)) {
  const want = path.basename(process.cwd()).replace(/[_-]/gu, '').toLowerCase();
  const hit = fs.readdirSync(projects).find((d) => d.replace(/[_-]/gu, '').toLowerCase().endsWith(want));
  if (nonEmpty(hit)) guess = path.join(projects, hit);
}
const dir = filled(flag('--dir')) ?? guess;
const runDir = filled(flag('--run-dir')) ?? path.join('.fleet', run);
if (!fs.existsSync(dir)) { console.error(`no transcript directory at ${dir} - pass --dir`); process.exit(2); }

// When a worker wrote its completion marker. Everything after that timestamp is a session that had nothing
// left to do, which is the single most expensive thing this tool measures. Beside it, the run's own chip
// register: `chips/<session-id>` is written at a worker's first claim, so it says which sessions belong to
// this run without reading a word of any prompt.
const doneAt: Record<string, number> = {};
const registered = new Map<string, string>();
const runDirHere = fs.existsSync(runDir);
if (runDirHere) {
  for (const f of fs.readdirSync(runDir)) {
    const m = f.match(/^([\w-]+)\.(done|blocked)$/u);
    if (m) doneAt[m[1] ?? ''] = fs.statSync(path.join(runDir, f)).mtimeMs;
  }
  try {
    const c = path.join(runDir, 'chips');
    for (const f of fs.readdirSync(c)) registered.set(f, fs.readFileSync(path.join(c, f), 'utf8').trim());
  } catch { /* nothing claimed yet */ }
}
// A run directory that is not there is not a run that wasted nothing. `--run-dir` defaults to a path under
// the cwd, so running this from anywhere but the project silently leaves every marker unread and every
// afterDone column measured against nothing, which prints as a clean run.
if (!runDirHere) console.error(`no run directory at ${path.resolve(runDir)}: pass --run-dir <path>. Without it there are no completion markers, and every afterDone number below is measured against nothing.`);
else if (!Object.keys(doneAt).length) console.error(`no .done or .blocked markers under ${path.resolve(runDir)}: every afterDone number below is measured against nothing.`);

// Date.parse of a transcript time stamp; a line without one has none.
const stampOf = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : Number.NaN);

// The run id has to match whole. As a substring, `2026-09-08-full-audit` also collects every session of
// `fix-2026-09-08-full-audit` and charges them against the parent run's completion markers, which is where
// this project's telemetry got its 1935 minutes of life after done.
const WHOLE_RUN = new RegExp(`(^|[^\\w-])${run.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}($|[^\\w-])`, 'u');
const BROWSER = /^mcp__(.*[Bb]rowser|claude-in-chrome)__/u;
const rows: Row[] = [];
let unattributed = 0;

// The parsed rows of a transcript's text; a torn line is skipped.
const parseRows = (text: string): Obj[] => {
  const objs: Obj[] = [];
  for (const line of text.split('\n')) { if (line !== '') try { const v = parseJson(line); if (isObj(v)) objs.push(v); } catch { /* torn line */ } }
  return objs;
};
// What the session was told first: its first user or queue row.
const seedOf = (objs: Obj[]): string => {
  const first = objs.find((o) => o['type'] === 'queue-operation' || o['type'] === 'user');
  const firstContent = first?.['content'];
  return first === undefined ? '' : typeof firstContent === 'string' && firstContent !== '' ? firstContent : JSON.stringify(truthy(first['message']) ? first['message'] : '');
};
// A main project folder holds thousands of transcripts, one of them over 100 MB (2026-12-01: 1726 files,
// 5.7 GB) and only the run's own are wanted, so whose a file is gets read from its first 256 KiB.
const HEAD = 256 * 1024;
const headOf = (p: string): { text: string; whole: boolean } => {
  const fd = fs.openSync(p, 'r');
  try {
    const b = Buffer.alloc(HEAD), n = fs.readSync(fd, b, 0, HEAD, 0);
    const text = b.toString('utf8', 0, n);
    // The line the read cut is torn; the ones before it are whole.
    return n < HEAD ? { text, whole: true } : { text: text.slice(0, text.lastIndexOf('\n') + 1), whole: false };
  } finally { fs.closeSync(fd); }
};

for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
  const p = path.join(dir, name);
  const head = headOf(p);
  let seed = seedOf(parseRows(head.text));
  // No first row inside the head (a giant first prompt): the whole file decides, as it always did.
  if (seed === '' && !head.whole) seed = seedOf(parseRows(fs.readFileSync(p, 'utf8')));
  const enrolled = registered.get(name.replace(/\.jsonl$/u, ''));
  if (!nonEmpty(enrolled) && !WHOLE_RUN.test(seed)) continue;
  const objs = parseRows(head.whole ? head.text : fs.readFileSync(p, 'utf8'));

  const planner = /fleet-plan|Interview the operator/u.test(seed);
  // A chip id is whatever the prompt said it was, and since 2026-09-03 that includes `cid-03`. The
  // register is the authority where it has an entry; the prompt is the fallback, and a session this run
  // claims whose chip neither can name is left out rather than filed under a number that collides.
  const m = seed.match(/chip id is `([\w-]+)`/u) ?? seed.match(/worker ([\w-]+)/u) ?? seed.match(/brief-([\w-]+)\.md/u);
  const chip = filled(enrolled) ?? filled(m?.[1]) ?? (planner ? 'plan' : '');
  if (chip === '') { unattributed++; continue; }
  // The lane is read from what the session did, not from what its prompt said: a paneless fix run's
  // prompt matched neither phrase the old heuristic looked for, and four repo workers printed as pane.
  let sawBrowser = false;

  const stamps = objs.flatMap((o) => { const ts = o['timestamp']; return typeof ts === 'string' && ts !== '' ? [Date.parse(ts)] : []; });
  const t0 = Math.min(...stamps), t1 = Math.max(...stamps);

  let asks = 0, cacheRead = 0, clocks = 0, handClaims = 0, helper = 0, out = 0, turns = 0;
  let firstAsk: number | null = null, firstGate: number | null = null;
  // The three costs M24-M26 named, which this tool could see all along and was not reading: the context
  // each turn carries, whether file work went through the shell or the file tools, and the calls that
  // failed for a reason that was not the command's fault.
  let ctxTotal = 0, editRefusals = 0, fileCalls = 0, limitFails = 0, shellCalls = 0, shellReads = 0;
  // Peak context and compactions: a worker whose context reached the ceiling was summarised and restarted
  // by the harness, and the two hundred turns before that were the most expensive in the run [M30].
  let compactions = 0, ctxMax = 0;
  const use = new Map<string, { name: string; t: number }>(); const spans: [number, number][] = []; const turnTimes: number[] = []; const seen = new Set<string>();

  for (const o of objs) {
    const message = o['message'];
    const stamp = stampOf(o['timestamp']);
    if (o['type'] === 'user') {
      // An async agent returns immediately and reports its real completion as a notification, so the span
      // that matters is tool_use to notification, not tool_use to tool_result.
      const txt = JSON.stringify(truthy(message) ? message : o);
      if (txt.includes('being continued from a previous conversation')) compactions++;
      const n = txt.match(/<tool-use-id>(toolu_[A-Za-z0-9]+)<\/tool-use-id>/u);
      const started = n === null ? undefined : use.get(n[1] ?? '');
      if (started?.name === 'Agent') spans.push([started.t, stamp]);
      for (const raw of arr(isObj(message) ? message['content'] : undefined)) {
        const c = rec(raw);
        const id = c['tool_use_id'];
        const u = typeof id === 'string' ? use.get(id) : undefined;
        if (c['type'] === 'tool_result' && u !== undefined) {
          if (BROWSER.test(u.name)) spans.push([u.t, stamp]);
          if (truthy(c['is_error'])) {
            const body = typeof c['content'] === 'string' ? c['content'] : JSON.stringify(truthy(c['content']) ? c['content'] : '');
            // Three round trips instead of one: the harness requires a `Read` before an `Edit`, and a
            // file read through the shell can never satisfy it [M25].
            if (/File has not been read yet/u.test(body)) editRefusals++;
            // Not the command's fault, and it lands on shell calls because those are what the
            // permission classifier judges [M26].
            if (/rate-limited|temporarily unavailable|usage limit|overloaded/iu.test(body)) limitFails++;
          }
        }
      }
      continue;
    }
    if (o['type'] !== 'assistant' || !truthy(message)) continue;
    const msg = rec(message);
    // The host writes one line per content block and repeats the message's usage on each, so a turn is a
    // message id, not a line. Counting lines read every turn and token total 1.5 to 1.9x high.
    const t = stamp;
    const mid = msg['id'];
    const msgId = typeof mid === 'string' && mid !== '' ? mid : undefined;
    if (msgId === undefined || !seen.has(msgId)) {
      if (msgId !== undefined) seen.add(msgId);
      turns++;
      const u = rec(msg['usage']);
      out += num(u['output_tokens']); cacheRead += num(u['cache_read_input_tokens']);
      const ctxNow = num(u['cache_read_input_tokens']) + num(u['cache_creation_input_tokens']) + num(u['input_tokens']);
      ctxTotal += ctxNow; if (ctxNow > ctxMax) ctxMax = ctxNow;
      turnTimes.push(t);
    }
    for (const raw of arr(msg['content'])) {
      const c = rec(raw);
      if (c['type'] !== 'tool_use') continue;
      const toolName = typeof c['name'] === 'string' ? c['name'] : '';
      use.set(typeof c['id'] === 'string' ? c['id'] : '', { name: toolName, t });
      if (BROWSER.test(toolName)) sawBrowser = true;
      if (toolName === 'Bash' || toolName === 'PowerShell') shellCalls++;
      if (['Read', 'Grep', 'Glob', 'Edit', 'Write'].includes(toolName)) fileCalls++;
      const input = JSON.stringify(truthy(c['input']) ? c['input'] : {});
      if (input.includes('requestAnimationFrame') && firstGate === null) firstGate = t;
      if (toolName === 'AskUserQuestion') { asks++; firstAsk ??= t; }
      const inp = c['input'];
      const cmdArg = isObj(inp) ? inp['command'] : undefined;
      const cmd = typeof cmdArg === 'string' ? cmdArg : '';
      if (cmd.includes('budget-elapsed')) clocks++;
      if (/(fleet\.sh|"\$f"|\$f)\s+(next|find|finish|drained|beat|clock|summary)/u.test(cmd)) helper++;
      if (/mkdir\s+[^|;]*tasks\/claimed/u.test(cmd)) handClaims++;
      // Reading a file through the shell. The cost is not the milliseconds - across a whole corpus the
      // shell is 13x slower for a plain read and FASTER for a `find` [M25] - it is that `cat` cannot
      // satisfy `Edit`'s precondition, so an edit that follows one pays three round trips. `grep`/`sed -n`
      // count too; `cat file | something` is a pipeline, not a read, so the pattern stops at the pipe.
      if (/(^|[;&]\s*)(cat|head|tail|sed -n|grep)\s+[^|]*$/u.test(cmd.replace(/^cd [^&]*&&\s*/u, ''))) shellReads++;
    }
  }

  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([...s]);
  }
  const driven = merged.reduce((a, [x, y]) => a + (y - x), 0) / 60000;

  let idle = 0;
  for (let i = 1; i < turnTimes.length; i++) { const g = ((turnTimes[i] ?? Number.NaN) - (turnTimes[i - 1] ?? Number.NaN)) / 60000; if (g >= 3) idle += g; }

  const d = doneAt[chip] ?? 0;
  rows.push({
    chip, planner, lane: sawBrowser ? 'pane' : 'repo',
    lifeMin: Math.round((t1 - t0) / 60000),
    turns, outK: Math.round(out / 1000), cacheM: Math.round(cacheRead / 1e6),
    paneDrivenMin: Math.round(driven),
    idleMin: Math.round(idle),
    afterDoneMin: d === 0 ? null : Math.round(Math.max(0, (t1 - d) / 60000)),
    afterDoneTurns: d === 0 ? null : turnTimes.filter((t) => t > d + 60000).length,
    clocks, helperCalls: helper, handClaims,
    ctxK: turns ? Math.round(ctxTotal / turns / 1000) : 0,
    ctxMaxK: Math.round(ctxMax / 1000), compactions,
    shellCalls, fileCalls, shellReads, editRefusals, limitFails,
    gateAfterMin: firstGate === null ? null : Math.round((firstGate - t0) / 60000),
    askAfterMin: firstAsk === null ? null : Math.round((firstAsk - t0) / 60000),
    spans: merged,
  });
}

if (unattributed) console.error(`${unattributed} session(s) name this run but no chip id: left out rather than guessed at.`);
if (!rows.length) { console.error(`no session transcripts for run ${run} under ${dir}`); process.exit(1); }
rows.sort((a, b) => (a.chip < b.chip ? -1 : 1));

if (args.includes('--json')) {
  console.log(JSON.stringify(rows.map(({ spans: _spans, ...r }) => r), null, 1));
  process.exit(0);
}

const col = (s: string | number | null, w: number) => String(s ?? '-').padStart(w);
console.log('chip lane  life  turns  outK cacheM  pane  idle  afterDone(min/turns) clocks helper hand gate ask  ctxK ctxMax cmp');
for (const r of rows) {
  console.log(
    `${col(r.chip, 4)} ${r.lane.padEnd(5)}${col(r.lifeMin, 5)}${col(r.turns, 7)}${col(r.outK, 6)}${col(r.cacheM, 7)}` +
    `${col(r.paneDrivenMin, 6)}${col(r.idleMin, 6)}${col(r.afterDoneMin, 12)}${col(r.afterDoneTurns, 7)}` +
    `${col(r.clocks, 7)}${col(r.helperCalls, 7)}${col(r.handClaims, 5)}${col(r.gateAfterMin, 5)}${col(r.askAfterMin, 4)}` +
    `${col(r.ctxK, 6)}${col(r.ctxMaxK, 7)}${col(r.compactions, 4)}`);
}

type NumKey = { [K in keyof Row]: Row[K] extends number | null ? K : never }[keyof Row];
const sum = (k: NumKey) => rows.reduce((a, b) => a + (b[k] ?? 0), 0);
console.log('');
console.log(`${rows.length} sessions, ${sum('turns')} turns, ${sum('outK')} K output tokens, ${sum('cacheM')} M cached reads`);
// A zero here reads as a run that wasted nothing, and it is the same zero a run whose markers were never
// found prints. Name the denominator so the two can be told apart.
const marked = rows.filter((r) => r.afterDoneMin !== null).length;
console.log(marked
  ? `after their own completion marker: ${sum('afterDoneMin')} minutes and ${sum('afterDoneTurns')} turns of session life, over the ${marked} of ${rows.length} sessions that have one`
  : `after their own completion marker: NOT MEASURED - no marker under ${path.resolve(runDir)} matches any of these ${rows.length} sessions`);
console.log(`clocks armed ${sum('clocks')}; helper calls ${sum('helperCalls')} against ${sum('handClaims')} hand rolled claims`);

// The bill is turns multiplied by context [M24], and the two habits that move it are visible from here.
const avgCtx = Math.round(rows.reduce((a, r) => a + r.ctxK * r.turns, 0) / Math.max(1, sum('turns')));
console.log(`context ${avgCtx} K per turn on average; ${sum('turns')} turns x that is what the run reads back`);
// A worker that compacted crossed the ceiling, and each task before that added 20-30 k it never gave
// back. The cure is delegating whole tasks once the worker holds a few, which `fleet.sh next` now asks for.
if (sum('compactions')) console.log(`${sum('compactions')} compaction(s): those workers reached the context ceiling working tasks inline; past the first few, each task belongs in its own subagent [M30]`);
console.log(`shell calls ${sum('shellCalls')} against ${sum('fileCalls')} file-tool calls, of which ${sum('shellReads')} read a file through the shell`);
if (sum('editRefusals')) console.log(`  ${sum('editRefusals')} Edit calls refused for a file read through the shell - three round trips each, and avoidable [M25]`);
// Shell calls are the ones a permission decision is made about, and a session in the classifier's slow
// mode pays 1.5-2 s on every one of them [M28]. The count is the exposure; the latency split that proves
// the mode is on lives in the host's own transcripts, not here.
if (sum('limitFails')) console.log(`${sum('limitFails')} tool calls failed on a rate limit or an unavailable model rather than on the command [M26]`);

// How many panes were being driven at once, minute by minute. This is the number that decides how many
// panes the next run should open, and it cannot be guessed from the task list.
const paneRows = rows.filter((r) => r.lane === 'pane' && r.spans.length > 0);
if (paneRows.length) {
  const lo = Math.min(...paneRows.map((r) => r.spans[0]?.[0] ?? Number.NaN));
  const hi = Math.max(...paneRows.map((r) => r.spans[r.spans.length - 1]?.[1] ?? Number.NaN));
  const hist: Record<number, number> = {}; let n = 0;
  for (let t = lo; t <= hi; t += 60000) {
    let busy = 0;
    for (const r of paneRows) if (r.spans.some(([a, b]) => t >= a && t <= b)) busy++;
    hist[busy] = (hist[busy] ?? 0) + 1; n++;
  }
  const drivenTotal = sum('paneDrivenMin');
  console.log('');
  console.log(`panes: ${rows.filter((r) => r.lane === 'pane').length} opened, ${drivenTotal} minutes driven over a ${Math.round((hi - lo) / 60000)} minute span`);
  for (const k of Object.keys(hist).map(Number).sort((a, b) => a - b)) {
    console.log(`  ${k} pane(s) driven at once: ${hist[k]} min (${Math.round(100 * (hist[k] ?? Number.NaN) / n)}%)`);
  }
  console.log(`  that is ${(drivenTotal / ((hi - lo) / 60000)).toFixed(2)} panes' worth of demand; open that many next time, plus one`);
}
