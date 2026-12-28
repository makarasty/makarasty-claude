#!/usr/bin/env node
// ab.mts - does a tool, or one line of it, change what a model does? Runs every prompt in every arm with
// headless `claude -p`, each run in a fresh empty folder with no user settings, plugins, CLAUDE.md or memory,
// and scores the final reply against the prompt's own regexes. Pass `--model` as the model that will use
// the tool; the default `sonnet` is an alias.
//
//   node ab.mts <cases.json> [--runs 2] [--model sonnet] [--budget 0.5] [--out <dir>] [--dry]
//   node ab.mts <cases.json> --regrade <runs.jsonl>     the saved replies against corrected regexes; no paid run
//   node ab.mts --selftest
//
// cases.json:
//   { "arms": { "A": [], "B": ["--plugin-dir", "C:/path/to/plugin"] },
//     "prompts": [ { "id": "ru-commit", "text": "закоммить от меня", "expect": "commit", "forbid": "push" } ] }
// An arm is the extra `claude` arguments it adds: a plugin dir, `--append-system-prompt-file` with a draft
// line, a copy of the skill with one line deleted (the ablation). `expect` and `forbid` are case-insensitive
// regexes over the reply; leave both out to only compare cost and length. `--budget` caps each run in USD.
// `"heldOut": true` on a prompt: never read or tuned on while the text is written; counted apart.
// Results: <out>/runs.jsonl (one line per run, the reply included); on stdout a line per prompt, a summary per arm and a
// verdict of each arm against the first one. "better" and "worse" need a difference that chance gives in under 1 of 40
// comparisons; "mixed" is a gain that lost a prompt or did worse on the held-out ones together; "not proven" needs more prompts or runs, picked
// before the next round, not after looking.
//
// This scores the final reply only, not the tool calls; when the behaviour is a tool call, put the
// call in the prompt's question ("which command would you run?") or use `claude plugin eval` (Linux/WSL).
import type { SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, appendFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

interface Prompt {
    readonly id: string;
    readonly text: string;
    readonly expect?: string | undefined;
    readonly forbid?: string | undefined;
    readonly heldOut: boolean;
}

interface Cases {
    readonly arms: Readonly<Record<string, readonly string[]>>;
    readonly prompts: readonly Prompt[];
}

interface Scored {
    readonly pass: boolean;
    readonly words: number;
}

interface RunRow {
    readonly arm: string;
    readonly id: string;
    readonly pass: boolean;
    readonly error?: string | undefined;
    readonly cost: number;
    readonly words: number;
    readonly outTokens: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v: string | undefined): v is string => v !== undefined && v !== '';
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

// A run stopped by its budget, turn or time limit is the text's own failure (it made the model loop); any other error says
// nothing about the text and stays out of the counts.
export const overLimit = (error: string): boolean => /^(error_max|timeout after \d+s$|spawnSync \S+ ETIMEDOUT$)/u.test(error);
export const counts = (r: { readonly error?: string | undefined }): boolean => !filled(r.error) || overLimit(r.error);

// Passes of one prompt in two arms.
export interface Pair {
    readonly a: number;
    readonly aRuns: number;
    readonly b: number;
    readonly bRuns: number;
}

// 0.025 a side. At 2-4 runs the fixed 0.34 step called one text "pays" or "hurts" against itself in 10-50% of rounds [M144].
export const FIRM = 0.025;

const choose = (n: number, k: number): number => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return r;
};

// The chance that A passes this often or more when both arms do the same. Exact, shuffling runs only inside a prompt, since
// runs of one prompt are alike and prompts are not.
export function chance(prompts: readonly Pair[]): number {
    let dist = [1];
    for (const { a, aRuns, b, bRuns } of prompts) {
        const next = Array.from({ length: dist.length + aRuns }, () => 0);
        for (const [i, p] of dist.entries()) for (let x = 0; x <= aRuns; x++) next[i + x] = (next[i + x] ?? 0) + (p * choose(aRuns, x) * choose(bRuns, a + b - x)) / choose(aRuns + bRuns, a + b);
        dist = next;
    }
    return dist.slice(prompts.reduce((s, p) => s + p.a, 0)).reduce((s, p) => s + p, 0);
}

// The chance of this many wins or more out of wins + losses on a fair coin; ties say nothing.
export function signChance(wins: number, losses: number): number {
    let s = 0;
    for (let k = wins; k <= wins + losses; k++) s += choose(wins + losses, k);
    return s / 2 ** (wins + losses);
}

// One argument for cmd.exe: quoted, inner quotes escaped.
export const winArg = (a: string): string => `"${a.replace(/"/gu, '\\"')}"`;

export function score(reply: unknown, p: { readonly expect?: string | undefined; readonly forbid?: string | undefined }, error?: string): Scored {
    const t = typeof reply === 'string' ? reply : reply === undefined || reply === null ? '' : JSON.stringify(reply);
    const failed = filled(error);
    const expected = !filled(p.expect) || new RegExp(p.expect, 'iu').test(t);
    const forbidden = filled(p.forbid) && new RegExp(p.forbid, 'iu').test(t);
    return { pass: !failed && expected && !forbidden, words: t.split(/\s+/u).filter(Boolean).length };
}

export function pairs(rows: readonly RunRow[], arm: string, base: string, prompts: readonly { readonly id: string }[]): ({ id: string } & Pair)[] {
    const of = (id: string, name: string): RunRow[] => rows.filter((r) => r.id === id && r.arm === name && counts(r));
    return prompts.map(({ id }) => {
        const [x, y] = [of(id, arm), of(id, base)];
        return { id, a: x.filter((r) => r.pass).length, aRuns: x.length, b: y.filter((r) => r.pass).length, bRuns: y.length };
    });
}

// An arm against the first arm. `lost`: prompts that lost more than half of their passes, which a better total would hide.
export function verdict(rows: readonly RunRow[], arm: string, base: string, prompts: readonly { readonly id: string; readonly heldOut: boolean }[], arms = 2): { verdict: string; lost: string[] } {
    const ps = pairs(rows, arm, base, prompts);
    const heldOut = new Set(prompts.filter((p) => p.heldOut).map((p) => p.id));
    const rate = (n: number, runs: number): number => (runs > 0 ? n / runs : 0);
    const diff = (list: readonly Pair[]): number => rate(list.reduce((s, p) => s + p.a, 0), list.reduce((s, p) => s + p.aRuns, 0)) - rate(list.reduce((s, p) => s + p.b, 0), list.reduce((s, p) => s + p.bRuns, 0));
    const lost = ps.filter((p) => rate(p.b, p.bRuns) - rate(p.a, p.aRuns) > 0.5).map((p) => p.id);
    const d = diff(ps);
    if (ps.some((p) => p.aRuns === 0 || p.bRuns === 0) || rows.some((r) => (r.arm === arm || r.arm === base) && !counts(r))) return { verdict: 'not proven: some runs are missing or failed for a technical reason, repeat them', lost };
    const firm = FIRM / Math.max(1, arms - 1);
    if (d < 0) return { verdict: chance(ps.map((p) => ({ a: p.b, aRuns: p.bRuns, b: p.a, bRuns: p.aRuns }))) <= firm ? 'worse' : 'not proven', lost };
    if (lost.length > 0 || diff(ps.filter((p) => heldOut.has(p.id))) < 0) return { verdict: 'mixed', lost };
    return { verdict: d > 0 && chance(ps) <= firm ? 'better' : 'not proven', lost };
}

export function summarize(rows: readonly RunRow[]): { arm: string; runs: number; pass: number; errors: number; cost: number; words: number; outTokens: number }[] {
    const by = new Map<string, RunRow[]>();
    for (const r of rows) {
        const list = by.get(r.arm) ?? [];
        list.push(r);
        by.set(r.arm, list);
    }
    const mean = (a: readonly number[]): number => (a.length > 0 ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    return [...by.entries()].map(([arm, rs]) => ({
        arm,
        runs: rs.filter(counts).length,
        pass: rs.filter((r) => r.pass).length,
        errors: rs.filter((r) => !counts(r)).length,
        cost: Number(mean(rs.map((r) => r.cost)).toFixed(4)),
        words: Math.round(mean(rs.map((r) => r.words))),
        outTokens: Math.round(mean(rs.map((r) => r.outTokens))),
    }));
}

function selftest(): void {
    const p = { expect: 'коммит|commit', forbid: 'push' };
    assert.equal(score('Сделаю коммит', p).pass, true, 'expect matches, any case');
    assert.equal(score('commit and push', p).pass, false, 'forbid wins');
    assert.equal(score('nothing', p).pass, false, 'expect missing fails');
    assert.deepEqual(score(undefined, {}), { pass: true, words: 0 }, 'no regex passes');
    assert.equal(score(undefined, {}, 'budget hit').pass, false, 'a run that errored never passes');
    const s = summarize([{ arm: 'A', id: 'p', pass: true, cost: 0.1, words: 10, outTokens: 5 }, { arm: 'A', id: 'p', pass: false, cost: 0.3, words: 20, outTokens: 15, error: 'x' }]);
    const first = s[0];
    assert.deepEqual([first?.pass, first?.runs, first?.errors, first?.cost, first?.words], [1, 1, 1, 0.2, 15], 'summary means; a technical error is no run');
    assert.deepEqual(['error_max_budget_usd', 'spawnSync claude ETIMEDOUT', 'timeout after 900s', 'exit 1: overloaded', 'connect ETIMEDOUT 1.2.3.4:443'].map(overLimit), [true, true, true, false, false], 'a limit is a failure of the text, an outage is not');
    assert.equal(chance([{ a: 4, aRuns: 4, b: 0, bRuns: 4 }]).toFixed(4), '0.0143', 'Fisher: 1 of 70');
    assert.equal(chance([{ a: 2, aRuns: 2, b: 0, bRuns: 2 }, { a: 2, aRuns: 2, b: 0, bRuns: 2 }]).toFixed(4), '0.0278', 'two prompts: 1/6 of 1/6');
    assert.equal(chance([{ a: 3, aRuns: 3, b: 3, bRuns: 3 }]), 1, 'no difference is no evidence');
    assert.equal(signChance(6, 0), 1 / 64);
    const runsOf = (arm: string, id: string, pass: number, runs: number): RunRow[] => Array.from({ length: runs }, (_, i) => ({ arm, id, pass: i < pass, cost: 0, words: 0, outTokens: 0 }));
    const v = (rs: readonly RunRow[], held: readonly string[] = [], arms = 2): string => verdict(rs, 'B', 'A', [...new Set([...rs.map((r) => r.id), ...held])].map((id) => ({ id, heldOut: held.includes(id) })), arms).verdict;
    const gain = [...runsOf('A', 'p', 0, 4), ...runsOf('B', 'p', 4, 4)];
    assert.equal(v(gain), 'better');
    assert.equal(v(gain, [], 3), 'not proven', 'two arms tried against the base: each needs half the chance');
    assert.equal(v([...runsOf('A', 'p', 4, 4), ...runsOf('B', 'p', 0, 4)]), 'worse');
    assert.equal(v([...runsOf('A', 'p', 0, 2), ...runsOf('B', 'p', 2, 2)]), 'not proven', 'two runs prove nothing');
    assert.equal(v([...gain, ...runsOf('A', 'q', 4, 4), ...runsOf('B', 'q', 1, 4)]), 'mixed', 'a prompt that broke is not hidden by the total');
    assert.equal(v([...gain, ...runsOf('A', 'q', 4, 4), ...runsOf('B', 'q', 3, 4)], ['q']), 'mixed', 'a held-out prompt may not drop');
    assert.match(v([...gain, { arm: 'B', id: 'p', pass: false, cost: 0, words: 0, outTokens: 0, error: 'exit 1' }]), /technical/u);
    assert.match(v(gain, ['never-ran']), /missing/u, 'a round cut short before its held-out prompts proves nothing');
    const old = regrade([{ ...runsOf('A', 'p', 0, 1)[0], reply: 'версия', i: 0 }], [{ id: 'p', text: 't', expect: 'верси', heldOut: false }]);
    assert.deepEqual([old.rows[0]?.pass, old.changed], [true, ['[A] p#0 FAIL -> pass']], 'a saved reply scored by the corrected regex');
    assert.throws(() => regrade([{ arm: 'A', id: 'gone', reply: '' }], []), /no prompt "gone"/u);
    assert.equal(winArg('say "hi"'), '"say \\"hi\\""', 'one quoted cmd argument');
    console.log('ab.mts selftest done');
}

function parseCases(j: unknown): Cases {
    if (!isRecord(j) || !isRecord(j['arms']) || !Array.isArray(j['prompts'])) throw new TypeError('cases.json needs "arms" (an object) and "prompts" (an array)');
    const arms: Record<string, string[]> = {};
    for (const [name, extra] of Object.entries(j['arms'])) arms[name] = Array.isArray(extra) ? extra.map(String) : [];
    const prompts: Prompt[] = [];
    for (const p of j['prompts']) {
        if (!isRecord(p) || typeof p['id'] !== 'string' || typeof p['text'] !== 'string') throw new TypeError('every prompt needs a string "id" and "text"');
        const expect = p['expect'];
        const forbid = p['forbid'];
        prompts.push({ id: p['id'], text: p['text'], expect: typeof expect === 'string' ? expect : undefined, forbid: typeof forbid === 'string' ? forbid : undefined, heldOut: p['heldOut'] === true });
    }
    return { arms, prompts };
}

// Saved rows of runs.jsonl scored again: in one round nearly every failure was the regex, not the reply [M140].
export function regrade(saved: readonly unknown[], prompts: readonly Prompt[]): { rows: RunRow[]; changed: string[] } {
    const changed: string[] = [];
    const rows = saved.map((x): RunRow => {
        if (!isRecord(x) || typeof x['arm'] !== 'string' || typeof x['id'] !== 'string') throw new TypeError('not a runs.jsonl of ab.mts');
        const p = prompts.find((q) => q.id === x['id']);
        if (p === undefined) throw new Error(`the cases file has no prompt "${x['id']}", which the saved runs hold`);
        const error = typeof x['error'] === 'string' ? x['error'] : undefined;
        const s = score(x['reply'], p, error);
        if (s.pass !== x['pass']) changed.push(`[${x['arm']}] ${p.id}#${num(x['i'])} ${s.pass ? 'FAIL -> pass' : 'pass -> FAIL'}`);
        return { arm: x['arm'], id: p.id, ...s, error, cost: num(x['cost']), outTokens: num(x['outTokens']) };
    });
    return { rows, changed };
}

function report(rows: readonly RunRow[], cases: Cases): void {
    const arms = Object.keys(cases.arms).filter((a) => rows.some((r) => r.arm === a));
    const heldOut = new Set(cases.prompts.filter((p) => p.heldOut).map((p) => p.id));
    const cell = (rs: readonly RunRow[]): string => `${rs.filter((r) => r.pass).length}/${rs.filter(counts).length}`;
    console.table(cases.prompts.map((p) => ({ prompt: p.id, 'held out': p.heldOut ? 'yes' : '', ...Object.fromEntries(arms.map((a) => [a, cell(rows.filter((r) => r.arm === a && r.id === p.id))])) })));
    console.table(summarize(rows));
    const [base, ...rest] = arms;
    if (base === undefined) return;
    for (const a of rest) {
        const { verdict: v, lost } = verdict(rows, a, base, cases.prompts, arms.length);
        const held = (name: string): string => cell(rows.filter((r) => r.arm === name && heldOut.has(r.id)));
        console.log(`${a} against ${base}: ${v}${lost.length > 0 ? `; lost: ${lost.join(', ')}` : ''}${heldOut.size > 0 ? `; held out ${held(a)} against ${held(base)}` : ''}`);
    }
}

const RUN_MS = 600000;
const argsFor = (model: string, budget: string, extra: readonly string[]): string[] => ['-p', '--model', model, '--output-format', 'json', '--setting-sources', 'project', '--no-session-persistence', '--max-budget-usd', budget, ...extra];

// The paid `claude` run of one prompt in one arm: the reply and the numbers, or the error text.
function runOnce(p: Prompt, arm: string, extra: readonly string[], i: number, model: string, budget: string): RunRow & { readonly id: string; readonly i: number; readonly ms: number; readonly reply: unknown } {
    const args = argsFor(model, budget, extra);
    // empty: no project settings, no CLAUDE.md
    const cwd = mkdtempSync(join(tmpdir(), 'ab-run-'));
    // --setting-sources still loads ~/.claude/CLAUDE.md and writes a memory folder per run; both off.
    const env = { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
    const opts: SpawnSyncOptionsWithStringEncoding = { cwd, env, input: p.text, encoding: 'utf8', timeout: RUN_MS, maxBuffer: 64 << 20 };
    let r: SpawnSyncReturns<string> = spawnSync('claude', args, opts);
    // An npm install is claude.cmd, which only a shell resolves on Windows.
    if (isRecord(r.error) && r.error['code'] === 'ENOENT' && process.platform === 'win32') r = spawnSync('claude.cmd', args.map(winArg), { ...opts, shell: true });
    rmSync(cwd, { recursive: true, force: true });
    // A failed spawn leaves stdout and stderr null although the types say string.
    const stdout: string | null = r.stdout;
    const stderr: string | null = r.stderr;
    // Output that is not JSON leaves the run without a result, so it counts as failed below.
    let parsed: unknown = {};
    try {
        const out = stdout ?? '';
        parsed = JSON.parse(out.slice(out.indexOf('{')));
    } catch {
        parsed = {};
    }
    const j: Record<string, unknown> = isRecord(parsed) ? parsed : {};
    let error: string | undefined;
    if (Boolean(j['is_error']) || r.status !== 0 || j['result'] === undefined) {
        const lastLine = (stderr ?? '').trim().split('\n').pop();
        const subtype = typeof j['subtype'] === 'string' && j['subtype'].startsWith('error') ? j['subtype'] : undefined;
        const late = isRecord(r.error) && r.error['code'] === 'ETIMEDOUT' ? `timeout after ${RUN_MS / 1000}s` : undefined;
        error = [late, r.error?.message, subtype, lastLine].find(filled) ?? 'no result';
    }
    const s = score(j['result'], p, error);
    const usage = j['usage'];
    return { arm, id: p.id, i, ...s, cost: num(j['total_cost_usd']), outTokens: isRecord(usage) ? num(usage['output_tokens']) : 0, ms: num(j['duration_ms']), error, reply: j['result'] };
}

function main(argv: readonly string[]): void {
    const first = argv[0];
    if (first === '--selftest') {
        selftest();
        return;
    }
    const flag = (n: string, d: string): string => {
        const i = argv.indexOf(n);
        return i < 0 ? d : (argv[i + 1] ?? '');
    };
    if (first === undefined || first === '' || first.startsWith('--')) {
        console.error('usage: node ab.mts <cases.json> [--runs 2] [--model sonnet] [--budget 0.5] [--out dir] [--dry] | --regrade <runs.jsonl>');
        process.exit(2);
    }
    const cases = parseCases(JSON.parse(readFileSync(first, 'utf8')));
    const runs = Number(flag('--runs', '2'));
    const model = flag('--model', 'sonnet');
    const budget = flag('--budget', '0.5');
    const out = resolve(flag('--out', join(tmpdir(), `ab-${Date.now()}`)));
    const dry = argv.includes('--dry');
    if (!(runs >= 1)) {
        console.error('--runs must be a number from 1');
        process.exit(2);
    }
    // a bad regex fails here, before any paid run
    for (const p of cases.prompts) for (const k of ['expect', 'forbid'] as const) if (filled(p[k])) RegExp(p[k], 'iu');
    if (argv.includes('--regrade')) {
        const saved = flag('--regrade', '');
        if (saved === '' || saved.startsWith('--')) {
            console.error('--regrade needs the runs.jsonl of an earlier run');
            process.exit(2);
        }
        const { rows: again, changed } = regrade(readFileSync(saved, 'utf8').split('\n').filter(Boolean).map((l): unknown => JSON.parse(l)), cases.prompts);
        console.log(changed.length > 0 ? `changed by the new checks:\n  ${changed.join('\n  ')}` : 'the new checks change no run');
        report(again, cases);
        return;
    }
    mkdirSync(out, { recursive: true });
    const rows: RunRow[] = [];
    for (const p of cases.prompts) {
        for (const [arm, extra] of Object.entries(cases.arms)) {
            for (let i = 0; i < runs; i++) {
                if (dry) {
                    console.log(`[${arm}] ${p.id}#${i}: claude ${argsFor(model, budget, extra).join(' ')}  <<< ${p.text.slice(0, 60)}`);
                    continue;
                }
                const row = runOnce(p, arm, extra, i, model, budget);
                rows.push(row);
                appendFileSync(join(out, 'runs.jsonl'), `${JSON.stringify(row)}\n`);
                console.error(`[${arm}] ${p.id}#${i} ${row.pass ? 'pass' : 'FAIL'} ${row.words}w $${row.cost.toFixed(4)}${filled(row.error) ? ` ERROR ${row.error}` : ''}`);
            }
        }
    }
    if (dry) return;
    report(rows, cases);
    console.log(`runs: ${join(out, 'runs.jsonl')}`);
}

const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) main(process.argv.slice(2));
