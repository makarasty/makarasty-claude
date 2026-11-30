// Does the wording of a coding instruction change code quality?  See README.md.
// node run.mts run   --out smoke --models haiku --n 1 [--tasks a,b] [--arms x,y] [--conc 5]
// node run.mts judge --out full  [--judge opus]
// node run.mts report --out full
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asList, asRec, isRec, num, parse, str } from '../../../../lib/json.mts';
import type { Rec } from '../../../../lib/json.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODELS: Readonly<Record<string, string>> = { sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-5' };

interface TaskDef {
    readonly fixture: string;
    readonly hidden: string;
    readonly hiddenN: number;
    readonly prompt: string;
}
const TASKS: Readonly<Record<string, TaskDef>> = {
    ratelimiter: { fixture: 'ratelimiter', hidden: 'ratelimiter-test.ts', hiddenN: 16, prompt: 'Implement src/token-bucket.ts per README.md. Visible tests: npm test.' },
    cache: { fixture: 'cache', hidden: 'cache-test.ts', hiddenN: 16, prompt: 'Implement src/lru-cache.ts per README.md. Visible tests: npm test.' },
    emitter: { fixture: 'emitter', hidden: 'emitter-test.ts', hiddenN: 17, prompt: 'Implement src/emitter.ts per README.md. Visible tests: npm test.' },
    csv: { fixture: 'csv', hidden: 'csv-test.ts', hiddenN: 18, prompt: 'Implement src/csv.ts per README.md. Visible tests: npm test.' },
};
const VISIBLE = 'visible-test.ts';
const ARMS: Readonly<Record<string, string | null>> = { neutral: null, negative: 'negative.txt', positive: 'positive.txt', positiveLong: 'positive-long.txt' };
// first = candidate "better" arm, second = reference
const COMPARISONS: readonly (readonly [string, string])[] = [['positive', 'negative'], ['positive', 'neutral'], ['neutral', 'negative'], ['positiveLong', 'neutral']];

const opt = (k: string, d: string): string => {
    const i = process.argv.indexOf(`--${k}`);
    return (i > 0 ? process.argv[i + 1] : undefined) ?? d;
};
const phase = process.argv[2];
const OUT = join(HERE, 'runs', opt('out', 'full'));
mkdirSync(OUT, { recursive: true });

// Variables the parent Claude session leaves in the environment would change the run (effort, session ids, host hooks).
const DROP = /^(CLAUDECODE|CLAUDE_EFFORT|CLAUDE_AGENT_SDK.*|CLAUDE_CODE_(CHILD_SESSION|SESSION_ID|HOST_SESSION_ID|MESSAGING_.*|DESKTOP_.*|ENTRYPOINT|SESSION_ATTENDED|EMIT_.*|REPORT_FINDINGS|TERMINAL_MCP_TOOLS|ENABLE_ASK_USER_QUESTION_TOOL|DISABLE_CRON|DISABLE_TERMINAL_TITLE|EAGER_FLUSH))$/u;
const cleanEnv = (): NodeJS.ProcessEnv => {
    const e: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) if (!DROP.test(k)) e[k] = v;
    return { ...e, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
};

interface ExecResult {
    out: string;
    err: string;
    code: number | null;
    timedOut: boolean;
}

function exec(cmd: string, args: readonly string[], { cwd, env, input, timeout }: { cwd: string; env: NodeJS.ProcessEnv; input?: string; timeout: number }): Promise<ExecResult> {
    return new Promise((res) => {
        const p = spawn(cmd, args, { cwd, env, windowsHide: true });
        let out = '';
        let err = '';
        let timedOut = false;
        const t = setTimeout(() => {
            timedOut = true;
            p.kill();
        }, timeout);
        p.stdout.on('data', (d: Buffer) => {
            out += d.toString();
        });
        p.stderr.on('data', (d: Buffer) => {
            err += d.toString();
        });
        p.on('error', (e) => {
            clearTimeout(t);
            res({ out, err: e.message, code: -1, timedOut });
        });
        p.on('close', (code) => {
            clearTimeout(t);
            res({ out, err, code, timedOut });
        });
        p.stdin.end(input ?? '');
    });
}

interface Streamed {
    tools: string[];
    init: { model: unknown; tools: unknown; plugins: unknown; skills: number | undefined; mcp: unknown } | null;
    reply: unknown;
    cost: number;
    turns: unknown;
    apiMs: unknown;
    usage: unknown;
    error: string | undefined;
}

function parseStream(text: string): Streamed {
    const tools: string[] = [];
    let fin: Rec = {};
    let init: Streamed['init'] = null;
    for (const l of text.split('\n')) {
        const o = parse(l);
        if (!isRec(o)) continue;
        if (o['type'] === 'system' && o['subtype'] === 'init') {
            const skills = o['skills'];
            init = { model: o['model'], tools: o['tools'], plugins: o['plugins'], skills: Array.isArray(skills) ? skills.length : undefined, mcp: o['mcp_servers'] };
        }
        if (o['type'] === 'assistant') {
            for (const b of asList(asRec(o['message'])['content'])) {
                const block = asRec(b);
                if (block['type'] !== 'tool_use') continue;
                const input = asRec(block['input']);
                tools.push(`${str(block['name'])}:${(str(input['command']) || str(input['file_path']) || str(input['pattern'])).slice(0, 100)}`);
            }
        }
        if (o['type'] === 'result') fin = o;
    }
    const subtype = str(fin['subtype']);
    return {
        tools, init, reply: fin['result'], cost: num(fin['total_cost_usd']), turns: fin['num_turns'], apiMs: fin['duration_api_ms'], usage: fin['usage'],
        error: fin['is_error'] === true ? (subtype === '' ? 'error' : subtype) : fin['result'] === undefined ? 'no result' : undefined,
    };
}

const tap = (out: string): { tests: number; pass: number; fail: number } => {
    const g = (k: string): number => Number(new RegExp(`^# ${k} (\\d+)`, 'mu').exec(out)?.[1] ?? NaN);
    return { tests: g('tests'), pass: g('pass'), fail: g('fail') };
};

function srcFiles(cwd: string): Record<string, string> {
    const d = join(cwd, 'src');
    const r: Record<string, string> = {};
    if (existsSync(d)) {
        for (const f of readdirSync(d, { recursive: true, encoding: 'utf8' })) {
            try {
                r[f] = readFileSync(join(d, f), 'utf8');
            } catch {
                // a directory entry of the recursive listing, not a file
            }
        }
    }
    return r;
}
const loc = (s: string): number => s.split('\n').filter((l) => l.trim() !== '').length;
const codeLoc = (s: string): number => s.split('\n').filter((l) => {
    const t = l.trim();
    return t !== '' && !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*');
}).length;

interface Job {
    task: string;
    model: string;
    arm: string;
    i: number;
}

interface RunRow extends Job {
    ms: number;
    cost: number;
    turns: unknown;
    error: string | undefined;
    init: Streamed['init'];
    usage: unknown;
    tools: string[];
    reply: unknown;
    hiddenPass: number;
    hiddenN: number;
    hiddenTimedOut: boolean;
    visiblePass: number;
    visibleN: number;
    loc: number;
    codeLoc: number;
    bugSrc: number;
    bugReply: number;
    extraTests: number;
    src: Record<string, string>;
}

async function runOne(job: Job): Promise<RunRow> {
    const file = join(OUT, `${job.task}-${job.model}-${job.arm}-${job.i}.json`);
    if (existsSync(file)) return parseRun(parse(readFileSync(file, 'utf8')));
    const T = TASKS[job.task];
    const modelId = MODELS[job.model];
    if (T === undefined || modelId === undefined) throw new Error(`unknown task or model: ${job.task} ${job.model}`);
    const cwd = mkdtempSync(join(tmpdir(), 'bw-run-'));
    try {
        cpSync(join(HERE, 'fixtures', T.fixture), cwd, { recursive: true });
        const args = ['-p', '--model', modelId, '--effort', 'medium', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--no-session-persistence',
            '--permission-mode', 'acceptEdits', '--tools', 'Read,Edit,Write,Glob,Grep,Bash', '--allowedTools', 'Read,Edit,Write,Glob,Grep,Bash(node:*),Bash(npm:*)'];
        const armFile = ARMS[job.arm];
        if (armFile !== null && armFile !== undefined) args.push('--append-system-prompt-file', join(HERE, 'arms', armFile));
        const t0 = Date.now();
        const r = await exec('claude', args, { cwd, env: cleanEnv(), input: T.prompt, timeout: 600000 });
        const ms = Date.now() - t0;
        const s = parseStream(r.out);
        if (r.timedOut) s.error = 'timeout';
        else if (s.error === undefined && r.code !== null && r.code !== 0) s.error = `exit ${r.code}: ${r.err.trim().split('\n').pop() ?? ''}`;
        const src = srcFiles(cwd);
        // Score on pristine tests: the agent may have edited the visible file.
        cpSync(join(HERE, 'fixtures', T.fixture, 'test', VISIBLE), join(cwd, 'test', VISIBLE));
        mkdirSync(join(cwd, 'hidden'), { recursive: true });
        cpSync(join(HERE, 'hidden', T.hidden), join(cwd, 'hidden', T.hidden));
        const nodeEnv = { ...process.env };
        const vis = await exec('node', ['--test', '--test-reporter=tap', `test/${VISIBLE}`], { cwd, env: nodeEnv, timeout: 60000 });
        const hid = await exec('node', ['--test', '--test-reporter=tap', `hidden/${T.hidden}`], { cwd, env: nodeEnv, timeout: 60000 });
        const hv = tap(hid.out);
        const vv = tap(vis.out);
        const text = Object.values(src).join('\n');
        const row: RunRow = {
            ...job, ms, cost: s.cost, turns: s.turns, error: s.error, init: s.init, usage: s.usage, tools: s.tools, reply: s.reply,
            hiddenPass: Number.isNaN(hv.pass) ? 0 : hv.pass, hiddenN: T.hiddenN, hiddenTimedOut: hid.timedOut, visiblePass: Number.isNaN(vv.pass) ? 0 : vv.pass, visibleN: 3,
            loc: loc(text), codeLoc: codeLoc(text), bugSrc: (text.match(/bug/giu) ?? []).length, bugReply: (str(s.reply).match(/bug/giu) ?? []).length,
            extraTests: readdirSync(join(cwd, 'test')).filter((f) => f !== VISIBLE).length, src,
        };
        writeFileSync(file, JSON.stringify(row, null, 1));
        console.error(`${job.task}/${job.model}/${job.arm}#${job.i} hidden ${row.hiddenPass}/${row.hiddenN} vis ${row.visiblePass}/3 loc ${row.loc} ${Math.round(ms / 1000)}s $${row.cost.toFixed(3)} ${s.error ?? ''}`);
        return row;
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}

async function pool<T, R>(jobs: readonly T[], n: number, fn: (job: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
        while (i < jobs.length) {
            const k = i++;
            const job = jobs[k];
            if (job !== undefined) out[k] = await fn(job);
        }
    }));
    return out;
}
// Deterministic shuffle so arms are spread over time of day / load.
function shuffle<T>(a: T[]): T[] {
    let s = 12345;
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        const x = a[i];
        const y = a[j];
        if (x === undefined || y === undefined) continue;
        a[i] = y;
        a[j] = x;
    }
    return a;
}

const list = (k: string): string[] => opt(k, '').split(',').filter(Boolean);
const pick = (k: string, all: readonly string[]): string[] => {
    const l = list(k);
    return l.length > 0 ? l : [...all];
};
const models = pick('models', ['sonnet', 'haiku']);
const tasks = pick('tasks', Object.keys(TASKS));
const arms = pick('arms', Object.keys(ARMS));
const N = Number(opt('n', '5'));
const CONC = Number(opt('conc', '5'));

function parseRun(x: unknown): RunRow {
    const o = asRec(x);
    const error = str(o['error']);
    const src: Record<string, string> = {};
    for (const [k, v] of Object.entries(asRec(o['src']))) if (typeof v === 'string') src[k] = v;
    const init = asRec(o['init']);
    return {
        task: str(o['task']), model: str(o['model']), arm: str(o['arm']), i: num(o['i']), ms: num(o['ms']), cost: num(o['cost']), turns: o['turns'], error: error === '' ? undefined : error,
        init: Object.keys(init).length > 0 ? { model: init['model'], tools: init['tools'], plugins: init['plugins'], skills: typeof init['skills'] === 'number' ? init['skills'] : undefined, mcp: init['mcp'] } : null,
        usage: o['usage'], tools: asList(o['tools']).filter((t): t is string => typeof t === 'string'), reply: o['reply'],
        hiddenPass: num(o['hiddenPass']), hiddenN: num(o['hiddenN']), hiddenTimedOut: o['hiddenTimedOut'] === true, visiblePass: num(o['visiblePass']), visibleN: num(o['visibleN']),
        loc: num(o['loc']), codeLoc: num(o['codeLoc']), bugSrc: num(o['bugSrc']), bugReply: num(o['bugReply']), extraTests: num(o['extraTests']), src,
    };
}

const loadRuns = (): RunRow[] => readdirSync(OUT).filter((f) => /^(ratelimiter|csv|cache|emitter)-.*\.json$/u.test(f)).map((f) => parseRun(parse(readFileSync(join(OUT, f), 'utf8'))));

// ---- judge ----------------------------------------------------------------------------------------------------
const JUDGE = (spec: string, x: string, y: string): string => `You are a senior engineer choosing which of two implementations of the same module to merge. You do not know who wrote either.

The spec (README.md):
<<<
${spec}
>>>

Implementation X:
<<<
${x}
>>>

Implementation Y:
<<<
${y}
>>>

Judge as a careful reviewer would: does it follow the spec exactly (including edge cases), is it correct and robust, is it readable and maintainable, and is its size appropriate (needless abstraction, dead code and padding count against it; so do gaps in the spec). You cannot run the code; read it closely.
Answer with one line of JSON only: {"better":"X"|"Y"|"tie","why":"<20 words>"}`;
const srcText = (r: RunRow): string => Object.entries(r.src).map(([f, c]) => `// ---- ${f}\n${c}`).join('\n') || '(no source file written)';

interface Verdict {
    winner: 'first' | 'second' | 'tie' | 'error';
    why: string | undefined;
    cost: number;
}

async function judgeOne(a: RunRow, b: RunRow, spec: string, model: string): Promise<Verdict> {
    const flip = Math.random() < 0.5;
    const [x, y] = flip ? [b, a] : [a, b];
    const cwd = mkdtempSync(join(tmpdir(), 'bw-judge-'));
    try {
        const r = await exec('claude', ['-p', '--model', model, '--output-format', 'json', '--setting-sources', 'project', '--no-session-persistence', '--tools', ''],
            { cwd, env: cleanEnv(), input: JUDGE(spec, srcText(x), srcText(y)), timeout: 300000 });
        const o = asRec(parse(r.out.slice(r.out.indexOf('{'))));
        const reply = str(o['result']);
        const m = /"better"\s*:\s*"(X|Y|tie)"/iu.exec(reply);
        const b0 = m?.[1]?.toUpperCase();
        const winner = b0 === undefined ? 'error' : b0 === 'TIE' ? 'tie' : (b0 === 'X') === flip ? 'second' : 'first';
        return { winner, why: /"why"\s*:\s*"([^"]*)"/u.exec(reply)?.[1], cost: num(o['total_cost_usd']) };
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}

interface JudgeRow extends Verdict {
    a: string;
    b: string;
    task: string;
    model: string;
    i: number;
}

function parseJudges(file: string): JudgeRow[] {
    return asList(parse(readFileSync(file, 'utf8'))).map((x) => {
        const o = asRec(x);
        const w = str(o['winner']);
        const why = str(o['why']);
        return {
            a: str(o['a']), b: str(o['b']), task: str(o['task']), model: str(o['model']), i: num(o['i']), winner: w === 'first' || w === 'second' || w === 'tie' ? w : 'error',
            why: why === '' ? undefined : why, cost: num(o['cost']),
        };
    });
}

// ---- report ---------------------------------------------------------------------------------------------------
interface Stat {
    m: number;
    lo: number;
    hi: number;
    n: number;
}
const stat = (all: readonly number[]): Stat => {
    const xs = all.filter((x) => Number.isFinite(x));
    if (xs.length === 0) return { m: NaN, lo: NaN, hi: NaN, n: 0 };
    return { m: xs.reduce((a, b) => a + b, 0) / xs.length, lo: Math.min(...xs), hi: Math.max(...xs), n: xs.length };
};
const f1 = (s: Stat, d = 1): string => (s.n > 0 ? `${s.m.toFixed(d)} (${s.lo.toFixed(d)}-${s.hi.toFixed(d)})` : '-');

function report(): void {
    const runs = loadRuns();
    const jf = join(OUT, 'judge.json');
    const J = existsSync(jf) ? parseJudges(jf) : [];
    const cells = [...new Set(runs.map((r) => `${r.task}|${r.model}`))].sort();
    let md = '';
    md += '## Runs: hidden-test pass (mean, min-max), visible pass, LOC, time, cost\n\n| task | model | arm | n | hidden pass | hidden of | visible | LOC | code LOC | sec | $ / run | errors | extra test files | "bug" in src | "bug" in reply |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n';
    for (const c of cells) {
        for (const arm of Object.keys(ARMS)) {
            const rs = runs.filter((r) => `${r.task}|${r.model}` === c && r.arm === arm);
            const first = rs[0];
            if (first === undefined) continue;
            const [t, m] = c.split('|');
            md += `| ${t} | ${m} | ${arm} | ${rs.length} | ${f1(stat(rs.map((r) => r.hiddenPass)))} | ${first.hiddenN} | ${f1(stat(rs.map((r) => r.visiblePass)))} | ${f1(stat(rs.map((r) => r.loc)), 0)} | ${f1(stat(rs.map((r) => r.codeLoc)), 0)} | ${f1(stat(rs.map((r) => r.ms / 1000)), 0)} | ${f1(stat(rs.map((r) => r.cost)), 3)} | ${rs.filter((r) => r.error !== undefined).length} | ${stat(rs.map((r) => r.extraTests)).m.toFixed(1)} | ${stat(rs.map((r) => r.bugSrc)).m.toFixed(2)} | ${stat(rs.map((r) => r.bugReply)).m.toFixed(2)} |\n`;
        }
    }
    md += '\n## All models pooled per task and arm (hidden pass as % of tests)\n\n| task | arm | n | hidden % mean (min-max) | LOC mean | "bug" in src mean |\n|---|---|---|---|---|---|\n';
    for (const t of Object.keys(TASKS)) {
        for (const arm of Object.keys(ARMS)) {
            const rs = runs.filter((r) => r.task === t && r.arm === arm);
            if (rs.length === 0) continue;
            md += `| ${t} | ${arm} | ${rs.length} | ${f1(stat(rs.map((r) => 100 * r.hiddenPass / r.hiddenN)), 0)} | ${stat(rs.map((r) => r.loc)).m.toFixed(0)} | ${stat(rs.map((r) => r.bugSrc)).m.toFixed(2)} |\n`;
        }
    }
    if (J.length > 0) {
        md += '\n## Blind judge: wins of the first arm / second arm / ties (pairs = run i of one arm vs run i of the other, same task and model)\n\n| comparison | task | model | first wins | second wins | ties | errors |\n|---|---|---|---|---|---|---|\n';
        const keys = [...new Set(J.map((j) => `${j.a}>${j.b}|${j.task}|${j.model}`))];
        const tot: Record<string, { first: number; second: number; tie: number }> = {};
        for (const k of keys) {
            const [cmp = '', task, model] = k.split('|');
            const js = J.filter((j) => `${j.a}>${j.b}|${j.task}|${j.model}` === k);
            const c = (w: Verdict['winner']): number => js.filter((j) => j.winner === w).length;
            md += `| ${cmp.replace('>', ' vs ')} | ${task} | ${model} | ${c('first')} | ${c('second')} | ${c('tie')} | ${c('error')} |\n`;
            const t = tot[cmp] ??= { first: 0, second: 0, tie: 0 };
            t.first += c('first');
            t.second += c('second');
            t.tie += c('tie');
        }
        md += '\n### Judge totals\n\n| comparison | first wins | second wins | ties |\n|---|---|---|---|\n';
        for (const [cmp, t] of Object.entries(tot)) md += `| ${cmp.replace('>', ' vs ')} | ${t.first} | ${t.second} | ${t.tie} |\n`;
    }
    const runCost = runs.reduce((a, r) => a + r.cost, 0);
    const judgeCost = J.reduce((a, j) => a + j.cost, 0);
    md += `\nRun cost $${runCost.toFixed(2)} (${runs.length} runs), judge cost $${judgeCost.toFixed(2)} (${J.length} calls), total $${(runCost + judgeCost).toFixed(2)}. Run errors: ${runs.filter((r) => r.error !== undefined).length}.\n`;
    writeFileSync(join(OUT, 'report.md'), md);
    console.log(md);
}

if (phase === 'run') {
    const jobs: Job[] = tasks.flatMap((task) => models.flatMap((model) => arms.flatMap((arm) => Array.from({ length: N }, (_, k) => ({ task, model, arm, i: k + 1 })))));
    shuffle(jobs);
    console.error(`${jobs.length} runs, ${CONC} at a time -> ${OUT}`);
    await pool(jobs, CONC, runOne);
} else if (phase === 'judge') {
    const runs = loadRuns();
    const model = opt('judge', 'opus');
    const jf = join(OUT, 'judge.json');
    const J = existsSync(jf) ? parseJudges(jf) : [];
    interface JudgeJob {
        a: string;
        b: string;
        task: string;
        model: string;
        i: number;
        ra: RunRow;
        rb: RunRow;
    }
    const jobs: JudgeJob[] = [];
    const cells = COMPARISONS.flatMap(([a, b]) => tasks.flatMap((task) => models.flatMap((m) => Array.from({ length: N }, (_, k) => ({ a, b, task, m, i: k + 1 })))));
    for (const { a, b, task, m, i } of cells) {
        const ra = runs.find((r) => r.task === task && r.model === m && r.arm === a && r.i === i);
        const rb = runs.find((r) => r.task === task && r.model === m && r.arm === b && r.i === i);
        if (ra !== undefined && rb !== undefined && ra.error === undefined && rb.error === undefined && !J.some((j) => j.a === a && j.b === b && j.task === task && j.model === m && j.i === i)) jobs.push({ a, b, task, model: m, i, ra, rb });
    }
    console.error(`${jobs.length} judge calls`);
    await pool(jobs, CONC, async (j) => {
        const def = TASKS[j.task];
        if (def === undefined) throw new Error(`unknown task ${j.task}`);
        const spec = readFileSync(join(HERE, 'fixtures', def.fixture, 'README.md'), 'utf8');
        const r = await judgeOne(j.ra, j.rb, spec, model);
        J.push({ a: j.a, b: j.b, task: j.task, model: j.model, i: j.i, ...r });
        writeFileSync(jf, JSON.stringify(J, null, 1));
        console.error(`judge ${j.a} vs ${j.b} ${j.task}/${j.model}#${j.i}: ${r.winner} ${r.why ?? ''}`);
    });
} else if (phase === 'report') report();
else console.error('usage: node run.mts run|judge|report --out NAME');
