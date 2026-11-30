#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v) => v !== undefined && v !== '';
const asText = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const noBom = (s) => s.replace(/^\uFEFF/u, '');
// The JSON lines of a stream; a line that is not JSON is skipped.
const lines = (s) => s.split('\n').flatMap((l) => {
    try {
        const parsed = JSON.parse(l);
        return [parsed];
    }
    catch {
        return [];
    }
});
// The first skill the stream calls, or none; whether the model answered at all; whether the router's hint reached it.
export function read(stream) {
    let got = 'none';
    let answered = false;
    let cost = 0;
    for (const j of lines(stream)) {
        if (!isRecord(j))
            continue;
        if (j['type'] === 'assistant') {
            answered = true;
            const message = j['message'];
            const content = isRecord(message) ? message['content'] : undefined;
            const blocks = Array.isArray(content) ? content : [];
            for (const b of blocks) {
                if (got === 'none' && isRecord(b) && b['type'] === 'tool_use' && b['name'] === 'Skill')
                    got = asText(isRecord(b['input']) ? b['input']['skill'] : undefined);
            }
        }
        if (j['type'] === 'result')
            cost = typeof j['total_cost_usd'] === 'number' ? j['total_cost_usd'] : 0;
    }
    return { got, answered, cost, hinted: stream.includes('Automatic hint from the makarasty-tools skill router') };
}
// An allow-list, not a deny-list: a run with ListAgents and SendMessage once told two live chats to stop their agents.
export const argsFor = (model, plugins, budget) => ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', '--max-turns', '2',
    '--setting-sources', 'project', '--no-session-persistence', '--max-budget-usd', String(budget), ...plugins.flatMap((d) => ['--plugin-dir', d]),
    '--tools', 'Skill,Read,Grep,Glob', '--strict-mcp-config'];
export function summarize(rows) {
    const by = new Map();
    for (const r of rows) {
        const list = by.get(r.arm) ?? [];
        list.push(r);
        by.set(r.arm, list);
    }
    return [...by.entries()].map(([arm, rs]) => {
        const pos = rs.filter((r) => r.gold !== 'none');
        const neg = rs.filter((r) => r.gold === 'none');
        const sorted = rs.map((r) => r.ms).sort((a, b) => a - b);
        return {
            arm,
            runs: rs.length,
            top1: pos.length > 0 ? Number((100 * pos.filter((r) => r.got === r.gold).length / pos.length).toFixed(1)) : null,
            wrongSkill: pos.filter((r) => r.got !== 'none' && r.got !== r.gold).length,
            falseTrig: `${neg.filter((r) => r.got !== 'none').length}/${neg.length}`,
            hinted: rs.filter((r) => r.hinted === true).length,
            p50ms: sorted[Math.floor(rs.length / 2)] ?? 0,
            cost: Number(rs.reduce((s, r) => s + r.cost, 0).toFixed(2)),
        };
    });
}
// One argument for cmd.exe: quoted, inner quotes escaped (an npm-installed claude.cmd needs a shell).
const winArg = (a) => `"${a.replace(/"/gu, '\\"')}"`;
function selftest() {
    const tool = (name, input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
    const r = read([tool('Glob', {}), tool('Skill', { skill: 'x:commit' }), tool('Skill', { skill: 'x:ship' }), '{"type":"result","total_cost_usd":0.07}'].join('\n'));
    assert.deepEqual([r.got, r.answered, r.cost, r.hinted], ['x:commit', true, 0.07, false], 'first Skill call wins');
    assert.deepEqual([read(`not json\n${tool('Read', {})}`).got, read('').answered], ['none', false], 'no Skill call is none; no assistant line is no answer');
    assert.equal(read('{"type":"user","content":"Automatic hint from the makarasty-tools skill router (a small"}').hinted, true, 'hint seen');
    const a = argsFor('sonnet', ['C:/p'], 0.3);
    assert.equal(a[a.indexOf('--tools') + 1], 'Skill,Read,Grep,Glob', 'only four tools');
    assert.ok(a.includes('--strict-mcp-config') && !a.includes('--disallowedTools'), 'no MCP, no deny-list');
    const s = summarize([{ arm: 'A', gold: 'x:c', got: 'x:c', ms: 1, cost: 0.1 }, { arm: 'A', gold: 'x:c', got: 'x:s', ms: 3, cost: 0.1, hinted: true }, { arm: 'A', gold: 'none', got: 'x:c', ms: 2, cost: 0 }]);
    const sum = s[0];
    assert.deepEqual([sum?.top1, sum?.wrongSkill, sum?.falseTrig, sum?.hinted, sum?.p50ms], [50, 1, '1/1', 1, 2], 'summary');
    console.log('route.mjs selftest done');
}
function parseArms(j, only) {
    if (!isRecord(j))
        throw new TypeError('arms.json must be an object of arms');
    return Object.entries(j).filter(([k]) => only === null || only.includes(k)).map(([k, v]) => {
        const a = isRecord(v) ? v : {};
        const plugins = a['plugins'];
        const env = a['env'];
        return [k, {
                plugins: Array.isArray(plugins) ? plugins.map(asText) : [],
                env: isRecord(env) ? Object.fromEntries(Object.entries(env).map(([n, x]) => [n, asText(x)])) : {},
            }];
    });
}
function parseCases(j) {
    if (!Array.isArray(j))
        throw new TypeError('cases.json must be an array of cases');
    return j.map((c) => {
        if (!isRecord(c) || typeof c['id'] !== 'string' || typeof c['text'] !== 'string' || typeof c['gold'] !== 'string')
            throw new TypeError('every case needs a string "id", "text" and "gold"');
        const lang = c['lang'];
        return { id: c['id'], text: c['text'], gold: c['gold'], lang: typeof lang === 'string' ? lang : undefined };
    });
}
// A row this script wrote earlier, read back from --out; a line that is not one is skipped.
function rowOf(j) {
    if (!isRecord(j) || typeof j['arm'] !== 'string' || typeof j['gold'] !== 'string' || typeof j['got'] !== 'string')
        return undefined;
    const id = j['id'];
    return {
        arm: j['arm'], gold: j['gold'], got: j['got'], hinted: j['hinted'] === true,
        cost: typeof j['cost'] === 'number' ? j['cost'] : 0, ms: typeof j['ms'] === 'number' ? j['ms'] : 0,
        ...(typeof id === 'string' ? { id } : {}),
    };
}
// One case in one arm: a headless `claude -p` whose first Skill call is the answer.
function one({ c, arm, a }, model, budget, cwd, out) {
    return new Promise((res) => {
        const args = argsFor(model, a.plugins, budget);
        // No host-chat ids: a plugin hook that reads them would act on the chat that launched this script.
        const env = { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_HOST_SESSION_ID: '', CLAUDE_CODE_ACCOUNT_UUID: '', ...a.env };
        const t0 = Date.now();
        const start = (shell) => spawn(shell ? 'claude.cmd' : 'claude', shell ? args.map(winArg) : args, { cwd, env, windowsHide: true, shell });
        let buf = '';
        let tried = false;
        const run = (p) => {
            p.stdout.on('data', (d) => {
                buf += d.toString();
            });
            p.stdin.on('error', () => undefined);
            const kill = setTimeout(() => {
                p.kill();
            }, 180000);
            let broke = false;
            p.on('error', (err) => {
                clearTimeout(kill);
                broke = true;
                if (isRecord(err) && err['code'] === 'ENOENT' && process.platform === 'win32' && !tried) {
                    tried = true;
                    run(start(true));
                }
                else {
                    res({ arm, id: c.id, error: err.message });
                }
            });
            p.on('close', (code) => {
                clearTimeout(kill);
                // the spawn failed: the error handler answers or retries
                if (broke)
                    return;
                const r = read(buf);
                if (!r.answered) {
                    res({ arm, id: c.id, error: `no model reply (exit ${String(code)})` });
                    return;
                }
                const row = { arm, id: c.id, gold: c.gold, lang: c.lang, got: r.got, hinted: r.hinted, cost: r.cost, ms: Date.now() - t0 };
                appendFileSync(out, `${JSON.stringify(row)}\n`);
                res(row);
            });
            p.stdin.end(c.text);
        };
        run(start(false));
    });
}
async function main(argv) {
    const first = argv[0];
    if (first === '--selftest') {
        selftest();
        return;
    }
    const flag = (n, d) => {
        const i = argv.indexOf(n);
        return i < 0 ? d : (argv[i + 1] ?? '');
    };
    const second = argv[1];
    if (first === undefined || second === undefined || first.startsWith('--')) {
        console.error('usage: node route.mjs <arms.json> <cases.json> [--out f] [--par 6] [--model sonnet] [--only A,B] [--budget 0.3]');
        process.exit(2);
    }
    const onlyFlag = flag('--only', '');
    const only = filled(onlyFlag) ? onlyFlag.split(',') : null;
    const arms = parseArms(JSON.parse(noBom(readFileSync(first, 'utf8'))), only);
    const cases = parseCases(JSON.parse(noBom(readFileSync(second, 'utf8'))));
    const out = resolve(flag('--out', join(tmpdir(), `route-${Date.now()}.jsonl`)));
    const par = Number(flag('--par', '6'));
    const model = flag('--model', 'sonnet');
    const budget = flag('--budget', '0.3');
    const done = () => (existsSync(out) ? lines(readFileSync(out, 'utf8')) : []).flatMap((j) => rowOf(j) ?? []);
    const seen = new Set(lines(existsSync(out) ? readFileSync(out, 'utf8') : '').map((j) => (isRecord(j) ? `${asText(j['arm'])}|${asText(j['id'])}` : '')));
    const jobs = cases.flatMap((c) => arms.filter(([arm]) => !seen.has(`${arm}|${c.id}`)).map(([arm, a]) => ({ c, arm, a })));
    // One folder for every run: the cwd sits in the system prompt, so a folder per run would miss even the system's cache.
    const cwd = mkdtempSync(join(tmpdir(), 'route-'));
    let i = 0;
    let failed = 0;
    await Promise.all(Array.from({ length: par }, async () => {
        for (let job = jobs[i++]; job !== undefined; job = jobs[i++]) {
            const r = await one(job, model, budget, cwd, out);
            if ('error' in r) {
                failed++;
                console.error(`[${r.arm}] ${r.id} ERROR ${r.error}`);
            }
            else {
                console.error(`[${r.arm}] ${r.id} ${r.gold} -> ${r.got}${r.hinted === true ? ' (hinted)' : ''}`);
            }
        }
    }));
    console.table(summarize(done()));
    console.log(`runs: ${out}${failed > 0 ? `; ${failed} runs failed and were left out: run again with the same --out` : ''}`);
}
const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase())
    await main(process.argv.slice(2));
