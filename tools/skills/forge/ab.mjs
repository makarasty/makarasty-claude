#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, appendFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v) => v !== undefined && v !== '';
const num = (v) => (typeof v === 'number' ? v : 0);
// One argument for cmd.exe: quoted, inner quotes escaped.
export const winArg = (a) => `"${a.replace(/"/gu, '\\"')}"`;
export function score(reply, p, error) {
    const t = typeof reply === 'string' ? reply : reply === undefined || reply === null ? '' : JSON.stringify(reply);
    const failed = filled(error);
    const expected = !filled(p.expect) || new RegExp(p.expect, 'iu').test(t);
    const forbidden = filled(p.forbid) && new RegExp(p.forbid, 'iu').test(t);
    return { pass: !failed && expected && !forbidden, words: t.split(/\s+/u).filter(Boolean).length };
}
export function summarize(rows) {
    const by = new Map();
    for (const r of rows) {
        const list = by.get(r.arm) ?? [];
        list.push(r);
        by.set(r.arm, list);
    }
    const mean = (a) => (a.length > 0 ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    return [...by.entries()].map(([arm, rs]) => ({
        arm,
        runs: rs.length,
        pass: rs.filter((r) => r.pass).length,
        errors: rs.filter((r) => filled(r.error)).length,
        cost: Number(mean(rs.map((r) => r.cost)).toFixed(4)),
        words: Math.round(mean(rs.map((r) => r.words))),
        outTokens: Math.round(mean(rs.map((r) => r.outTokens))),
    }));
}
function selftest() {
    const p = { expect: 'коммит|commit', forbid: 'push' };
    assert.equal(score('Сделаю коммит', p).pass, true, 'expect matches, any case');
    assert.equal(score('commit and push', p).pass, false, 'forbid wins');
    assert.equal(score('nothing', p).pass, false, 'expect missing fails');
    assert.deepEqual(score(undefined, {}), { pass: true, words: 0 }, 'no regex passes');
    assert.equal(score(undefined, {}, 'budget hit').pass, false, 'a run that errored never passes');
    const s = summarize([{ arm: 'A', pass: true, cost: 0.1, words: 10, outTokens: 5 }, { arm: 'A', pass: false, cost: 0.3, words: 20, outTokens: 15, error: 'x' }]);
    const first = s[0];
    assert.deepEqual([first?.pass, first?.errors, first?.cost, first?.words], [1, 1, 0.2, 15], 'summary means');
    assert.equal(winArg('say "hi"'), '"say \\"hi\\""', 'one quoted cmd argument');
    console.log('ab.mjs selftest done');
}
function parseCases(j) {
    if (!isRecord(j) || !isRecord(j['arms']) || !Array.isArray(j['prompts']))
        throw new TypeError('cases.json needs "arms" (an object) and "prompts" (an array)');
    const arms = {};
    for (const [name, extra] of Object.entries(j['arms']))
        arms[name] = Array.isArray(extra) ? extra.map(String) : [];
    const prompts = [];
    for (const p of j['prompts']) {
        if (!isRecord(p) || typeof p['id'] !== 'string' || typeof p['text'] !== 'string')
            throw new TypeError('every prompt needs a string "id" and "text"');
        const expect = p['expect'];
        const forbid = p['forbid'];
        prompts.push({ id: p['id'], text: p['text'], expect: typeof expect === 'string' ? expect : undefined, forbid: typeof forbid === 'string' ? forbid : undefined });
    }
    return { arms, prompts };
}
const argsFor = (model, budget, extra) => ['-p', '--model', model, '--output-format', 'json', '--setting-sources', 'project', '--no-session-persistence', '--max-budget-usd', budget, ...extra];
// The paid `claude` run of one prompt in one arm: the reply and the numbers, or the error text.
function runOnce(p, arm, extra, i, model, budget) {
    const args = argsFor(model, budget, extra);
    // empty: no project settings, no CLAUDE.md
    const cwd = mkdtempSync(join(tmpdir(), 'ab-run-'));
    // --setting-sources still loads ~/.claude/CLAUDE.md and writes a memory folder per run; both off.
    const env = { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
    const opts = { cwd, env, input: p.text, encoding: 'utf8', timeout: 600000, maxBuffer: 64 << 20 };
    let r = spawnSync('claude', args, opts);
    // An npm install is claude.cmd, which only a shell resolves on Windows.
    if (isRecord(r.error) && r.error['code'] === 'ENOENT' && process.platform === 'win32')
        r = spawnSync('claude.cmd', args.map(winArg), { ...opts, shell: true });
    rmSync(cwd, { recursive: true, force: true });
    // A failed spawn leaves stdout and stderr null although the types say string.
    const stdout = r.stdout;
    const stderr = r.stderr;
    // Output that is not JSON leaves the run without a result, so it counts as failed below.
    let parsed = {};
    try {
        const out = stdout ?? '';
        parsed = JSON.parse(out.slice(out.indexOf('{')));
    }
    catch {
        parsed = {};
    }
    const j = isRecord(parsed) ? parsed : {};
    let error;
    if (Boolean(j['is_error']) || r.status !== 0 || j['result'] === undefined) {
        const lastLine = (stderr ?? '').trim().split('\n').pop();
        error = [r.error?.message, lastLine].find(filled) ?? 'no result';
    }
    const s = score(j['result'], p, error);
    const usage = j['usage'];
    return { arm, id: p.id, i, ...s, cost: num(j['total_cost_usd']), outTokens: isRecord(usage) ? num(usage['output_tokens']) : 0, ms: num(j['duration_ms']), error, reply: j['result'] };
}
function main(argv) {
    const first = argv[0];
    if (first === '--selftest') {
        selftest();
        return;
    }
    const flag = (n, d) => {
        const i = argv.indexOf(n);
        return i < 0 ? d : (argv[i + 1] ?? '');
    };
    if (first === undefined || first === '' || first.startsWith('--')) {
        console.error('usage: node ab.mjs <cases.json> [--runs 2] [--model sonnet] [--budget 0.5] [--out dir] [--dry]');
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
    for (const p of cases.prompts)
        for (const k of ['expect', 'forbid'])
            if (filled(p[k]))
                RegExp(p[k], 'iu');
    mkdirSync(out, { recursive: true });
    const rows = [];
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
    if (dry)
        return;
    console.table(summarize(rows));
    console.log(`runs: ${join(out, 'runs.jsonl')}`);
}
const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase())
    main(process.argv.slice(2));
