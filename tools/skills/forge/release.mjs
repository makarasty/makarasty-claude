#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : undefined);
const filled = (v) => v !== undefined && v !== '';
const CONFIG_DIR = process.env['CLAUDE_CONFIG_DIR'];
const HOME = filled(CONFIG_DIR) ? CONFIG_DIR : join(homedir(), '.claude');
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MARKET = 'makarasty';
const PLUGINS = { 'makarasty': '.claude-plugin/plugin.json', 'makarasty-tools': 'tools/.claude-plugin/plugin.json' };
// The plugins whose installed version is not the repo's; one read in place from the repo is never waiting.
export const waiting = (s) => s.filter((p) => p.inPlace !== true && p.repo !== p.installed);
const same = (a, b) => filled(a) && filled(b) && resolve(a).toLowerCase() === resolve(b).toLowerCase();
function claude(args) {
    const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 };
    try {
        return execFileSync('claude', args, opts);
    }
    catch (e) {
        if (isRecord(e) && e['code'] === 'ENOENT' && process.platform === 'win32')
            return execFileSync('claude.cmd', args, { ...opts, shell: true });
        throw e;
    }
}
function inPlace() {
    try {
        const j = JSON.parse(claude(['plugin', 'list', '--json']));
        const listed = isRecord(j) ? j['plugins'] : undefined;
        const rows = Array.isArray(j) ? j : Array.isArray(listed) ? listed : [];
        return Object.fromEntries(Object.entries(PLUGINS).map(([name, file]) => {
            const row = rows.find((r) => isRecord(r) && (r['id'] ?? r['name']) === `${name}@${MARKET}`);
            return [name, same(isRecord(row) ? text(row['readFromFolder']) : undefined, join(REPO, dirname(dirname(file))))];
        }));
    }
    catch {
        return {};
    }
}
// The version a user-scope install of one plugin has in installed_plugins.json, or none.
function installedVersion(j, key) {
    const rows = isRecord(j) ? (j['plugins'] ?? j) : j;
    const list = isRecord(rows) ? rows[key] : undefined;
    const entries = Array.isArray(list) ? list : [];
    const mine = entries.find((x) => isRecord(x) && x['scope'] === 'user');
    return isRecord(mine) ? text(mine['version']) : undefined;
}
function state() {
    const j = JSON.parse(readFileSync(join(HOME, 'plugins', 'installed_plugins.json'), 'utf8'));
    const live = inPlace();
    return Object.entries(PLUGINS).map(([name, file]) => {
        const manifest = JSON.parse(readFileSync(join(REPO, file), 'utf8'));
        return {
            name,
            repo: isRecord(manifest) ? text(manifest['version']) : undefined,
            installed: installedVersion(j, `${name}@${MARKET}`),
            inPlace: live[name] === true,
        };
    });
}
function selftest() {
    assert.deepEqual(waiting([{ name: 'a', repo: '1.2', installed: '1.2' }]), [], 'installed = repo: nothing to do');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3', installed: '1.2' }]).map((p) => p.name), ['a'], 'a newer repo version is released');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3' }]).map((p) => p.name), ['a'], 'a plugin never installed is released');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3', installed: '1.2', inPlace: true }]), [], 'a plugin read in place needs no copy');
    console.log('release.mjs selftest done');
}
function main(argv) {
    if (argv.includes('--selftest')) {
        selftest();
        return;
    }
    const s = state();
    const w = waiting(s);
    if (w.length === 0) {
        const listed = s.map((p) => `${p.name} ${p.repo}${p.inPlace === true ? ' (loads from the repo folder: live in new chats and after /reload-plugins)' : ''}`);
        console.log(`nothing to release: ${listed.join(', ')}`);
        return;
    }
    const list = w.map((p) => `${p.name} ${p.installed ?? '-'} -> ${p.repo}`).join(', ');
    claude(['plugin', 'marketplace', 'update', MARKET]);
    for (const p of w)
        claude(['plugin', 'update', `${p.name}@${MARKET}`]);
    const bad = waiting(state());
    if (bad.length > 0) {
        console.error(`release incomplete: ${bad.map((p) => `${p.name} installed ${p.installed}, repo ${p.repo}`).join(', ')}`);
        process.exitCode = 1;
        return;
    }
    console.log(`released: ${list}. Check the change in the installed copy (node rules.mjs); a chat runs the new copy once /reload-plugins is typed in it by hand, or after a restart.`);
}
const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase())
    main(process.argv.slice(2));
