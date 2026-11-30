#!/usr/bin/env node
// antislop-selftest.mjs - the antislop switch, its pointer and the vendored rule files, against a
// temporary config dir. No network, about a second.
//
//   node tools/hooks/antislop-selftest.mjs         the compiled test
//   node tools/src/hooks/antislop-selftest.mts     the same, the TypeScript run directly by node
//
// Both test the shipped tools/hooks/, never tools/src/: the .mjs is what a plugin user runs.
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { must, asText, field, isRecord } from './narrow.mjs';
const fwd = (p) => p.split('\\').join('/');
const self = resolve(import.meta.dirname);
const tools = fwd(basename(dirname(self)) === 'src' ? resolve(self, '..', '..') : resolve(self, '..'));
const hooks = `${tools}/hooks`;
const vendored = `${hooks}/antislop`;
const cfg = fwd(mkdtempSync(join(tmpdir(), 'antislop-selftest-')));
const flag = `${cfg}/makarasty/antislop.on`;
const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg, CLAUDE_PLUGIN_ROOT: tools };
const read = (p) => readFileSync(p, 'utf8').split('\r\n').join('\n');
const sha = (p) => createHash('sha256').update(read(p)).digest('hex');
const run = (file, args) => {
    const r = spawnSync(file, args, { env, encoding: 'utf8' });
    return { out: (r.stdout ?? '').replace(/\n+$/u, ''), err: r.stderr ?? '', code: r.status ?? 128 };
};
const node = (arg) => run(process.execPath, [`${hooks}/antislop.mjs`, ...(arg != null && arg !== '' ? [arg] : [])]);
const upstreamJson = JSON.parse(read(`${vendored}/UPSTREAM.json`));
const rulesJson = field(upstreamJson, 'rules'), filesJson = field(upstreamJson, 'files');
const upstream = {
    tag: asText(field(upstreamJson, 'tag')), commit: asText(field(upstreamJson, 'commit')),
    rules: { count: Number(field(rulesJson, 'count')), ids: asText(field(rulesJson, 'ids')) },
    files: Object.fromEntries(isRecord(filesJson) ? Object.entries(filesJson).map(([k, v]) => [k, { sha256: asText(field(v, 'sha256')) }]) : []),
};
const pointer = read(`${hooks}/antislop.txt`);
const BANNER = /^antislop: ON - rules v\d+\.\d+\.\d+ - UI work runs the hard gate - off: \/makarasty-tools:antislop off$/u;
test('enable, status, disable print the state lines and move the flag', () => {
    rmSync(flag, { force: true });
    assert.match(node('--status').out, /^antislop: off - rules v\d+\.\d+\.\d+ \([0-9a-f]{7}\) - files ok$/u);
    assert.equal(node().out, '', 'off: the bare call prints nothing');
    const on = node('--enable');
    assert.equal(on.code, 0);
    const lines = on.out.split('\n');
    assert.match(must(lines[0]), BANNER);
    assert.equal(must(lines[0]).includes(upstream.tag), true, 'the banner names the pinned tag');
    assert.ok(lines.includes(`antislop root: ${dirname(hooks).split('\\').join('/')}`), 'the root line is printed');
    assert.ok(on.out.endsWith(pointer.replace(/\n+$/u, '')), 'the pointer follows the root line');
    assert.ok(existsSync(flag));
    assert.match(node('--status').out, /^antislop: on - rules v\d+\.\d+\.\d+ \([0-9a-f]{7}\) - files ok$/u);
    assert.ok(node().out.startsWith('antislop root: '), 'on: the bare call prints the root line and the pointer');
    assert.equal(node('--disable').out, 'antislop: off');
    assert.ok(!existsSync(flag));
    assert.equal(node('--bogus').code, 1);
});
const isRegister = (v) => typeof v === 'function';
// The in-engine start hook (hooks/modes.ts) run on a real config dir and plugin root: the context a SessionStart adds.
async function modesContext(root, cfgDir) {
    const mod = await import(__rewriteRelativeImportExtension(pathToFileURL(`${root}/hooks/modes.ts`).href));
    const register = field(mod, 'register');
    if (!isRegister(register))
        throw new Error('hooks/modes.ts has no register');
    const handlers = [];
    register((ev, matcher, fn) => { if (ev === 'classic.SessionStart' && matcher.source === 'startup')
        handlers.push(fn); }, {});
    const $ = {
        env: { get: (n) => Promise.resolve(n === 'CLAUDE_CONFIG_DIR' ? cfgDir : undefined) },
        fs: { exists: (p) => Promise.resolve(existsSync(p)), read: (p) => Promise.resolve(readFileSync(p, 'utf8')) },
        plugin: { root: resolve(root) },
    };
    return (await must(handlers[0])($, { source: 'startup' }, () => Promise.resolve({}))).additionalContext ?? [];
}
test('plugin.json has no SessionStart hook; the in-engine hooks/modes.ts injects the root line and the pointer only while the flag exists', async () => {
    const plugin = JSON.parse(read(`${tools}/.claude-plugin/plugin.json`));
    assert.equal(field(field(plugin, 'hooks'), 'SessionStart'), undefined, 'no shell starts on session start');
    rmSync(flag, { force: true });
    assert.deepEqual(await modesContext(tools, cfg), []);
    mkdirSync(dirname(flag), { recursive: true });
    node('--enable');
    const ctx = await modesContext(tools, cfg);
    assert.equal(ctx.length, 1);
    assert.equal(must(ctx[0]).split('\r\n').join('\n').replace(/\n+$/u, ''), `antislop root: ${tools}\n${pointer.replace(/\n+$/u, '')}`);
    node('--disable');
    assert.deepEqual(await modesContext(tools, cfg), []);
});
test('the pointer is short and every file it names exists', () => {
    assert.ok(pointer.replace(/\n+$/u, '').split('\n').length <= 8, 'at most 8 lines');
    assert.ok(Buffer.byteLength(pointer) <= 1200, 'at most 1,200 bytes');
    assert.ok(!pointer.includes('\u2014'), 'no em dash in our own text');
    const names = [...pointer.matchAll(/\b([a-z][a-z-]*\.md)\b/gu)].map((m) => (m[1] ?? ''));
    assert.ok(names.includes('gate-hard.md'));
    for (const n of names)
        assert.ok(existsSync(`${vendored}/${n}`), `${n} is named by the pointer but not vendored`);
    const ids = [...pointer.matchAll(/\bR-\d\d\b/gu)].map((m) => m[0]);
    const index = read(`${vendored}/rule-index.md`);
    for (const id of ids)
        assert.ok(index.includes(`\n${id} |`), `${id} is named by the pointer but not in rule-index.md`);
});
test('UPSTREAM.json hashes match the vendored files, and nothing else sits in the folder', () => {
    const listed = Object.keys(upstream.files).sort();
    assert.deepEqual(readdirSync(vendored).filter((f) => f !== 'UPSTREAM.json').sort(), listed);
    for (const [name, f] of Object.entries(upstream.files)) {
        assert.equal(sha(`${vendored}/${name}`), f.sha256, `${name} was edited after the sync`);
        if (name.endsWith('.md')) {
            const first = must(read(`${vendored}/${name}`).split('\n')[0]);
            assert.ok(first.includes('scripts/sync-antislop.mjs'), `${name}: header line`);
        }
    }
    assert.match(read(`${vendored}/LICENSE-antislop`), /Copyright \(c\) 20\d\d \S/u);
    assert.match(upstream.commit, /^[0-9a-f]{40}$/u);
});
test('rule-index.md lists exactly the R-IDs that rules.md defines', () => {
    const defined = [...read(`${vendored}/rules.md`).matchAll(/^#### (R-\d\d) /gmu)].map((m) => (m[1] ?? '')).sort();
    const indexed = [...read(`${vendored}/rule-index.md`).matchAll(/^(R-\d\d) \| (hard|purpose|quality) \| /gmu)].map((m) => (m[1] ?? ''));
    assert.equal(defined.length, upstream.rules.count);
    assert.deepEqual(indexed, defined);
    assert.equal(defined.join(','), upstream.rules.ids);
    const known = new Set(defined);
    for (const f of ['gate-hard.md', 'gate.md', 'ui.md', 'layoutmobile.md', 'human.md']) {
        for (const m of read(`${vendored}/${f}`).matchAll(/\bR-\d\d\b/gu))
            assert.ok(known.has(m[0]), `${f} cites ${m[0]}, which rules.md does not define`);
    }
});
test('the skill points at files that exist', () => {
    const skill = read(`${tools}/skills/antislop/SKILL.md`);
    for (const m of skill.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/(hooks\/[\w./-]+)/gu)) {
        const p = (m[1] ?? '').replace(/[.,]+$/u, '');
        assert.ok(existsSync(`${tools}/${p}`), `SKILL.md names ${p}`);
    }
    assert.match(skill, /^description: .{40,400}$/mu);
});
after(() => { rmSync(cfg, { recursive: true, force: true }); });
