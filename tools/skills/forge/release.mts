#!/usr/bin/env node
// release.mts - install the repo's plugin versions now, and check that the install matches the repo.
//
//   node release.mts           release every plugin whose repo version differs from the installed one
//   node release.mts --selftest
//
// Delivery never waits (the owner, 2026-11-18: «доставка должна быть независима от обновления»): a task bumps its
// version, writes the CHANGELOG entry and releases at once, as often as a day needs. Running chats keep their copy
// and move to the new one when /reload-plugins is typed in them by hand, or on restart.
// A plugin installed from this folder's marketplace loads in place from the repo (`claude plugin list --json` shows
// readFromFolder), so `plugin update` would only add an unused cache copy: 94 piled up by 2026-11-18. Those are skipped.
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

interface PluginState {
    readonly name: string;
    readonly repo: string | undefined;
    readonly installed?: string | undefined;
    readonly inPlace?: boolean | undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const filled = (v: string | undefined): v is string => v !== undefined && v !== '';

const CONFIG_DIR = process.env['CLAUDE_CONFIG_DIR'];
const HOME = filled(CONFIG_DIR) ? CONFIG_DIR : join(homedir(), '.claude');
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MARKET = 'makarasty';
const PLUGINS: Readonly<Record<string, string>> = { 'makarasty': '.claude-plugin/plugin.json', 'makarasty-tools': 'tools/.claude-plugin/plugin.json' };

// The plugins whose installed version is not the repo's; one read in place from the repo is never waiting.
export const waiting = <T extends PluginState>(s: readonly T[]): T[] => s.filter((p) => p.inPlace !== true && p.repo !== p.installed);
const same = (a: string | undefined, b: string | undefined): boolean => filled(a) && filled(b) && resolve(a).toLowerCase() === resolve(b).toLowerCase();

function claude(args: readonly string[]): string {
    const opts: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 };
    try {
        return execFileSync('claude', args, opts);
    } catch (e) {
        if (isRecord(e) && e['code'] === 'ENOENT' && process.platform === 'win32') return execFileSync('claude.cmd', args, { ...opts, shell: true });
        throw e;
    }
}

function inPlace(): Record<string, boolean> {
    try {
        const j: unknown = JSON.parse(claude(['plugin', 'list', '--json']));
        const listed = isRecord(j) ? j['plugins'] : undefined;
        const rows: unknown[] = Array.isArray(j) ? j : Array.isArray(listed) ? listed : [];
        return Object.fromEntries(Object.entries(PLUGINS).map(([name, file]) => {
            const row = rows.find((r) => isRecord(r) && (r['id'] ?? r['name']) === `${name}@${MARKET}`);
            return [name, same(isRecord(row) ? text(row['readFromFolder']) : undefined, join(REPO, dirname(dirname(file))))];
        }));
    } catch {
        return {};
    }
}

// The version a user-scope install of one plugin has in installed_plugins.json, or none.
function installedVersion(j: unknown, key: string): string | undefined {
    const rows = isRecord(j) ? (j['plugins'] ?? j) : j;
    const list = isRecord(rows) ? rows[key] : undefined;
    const entries: unknown[] = Array.isArray(list) ? list : [];
    const mine = entries.find((x) => isRecord(x) && x['scope'] === 'user');
    return isRecord(mine) ? text(mine['version']) : undefined;
}

function state(): PluginState[] {
    const j: unknown = JSON.parse(readFileSync(join(HOME, 'plugins', 'installed_plugins.json'), 'utf8'));
    const live = inPlace();
    return Object.entries(PLUGINS).map(([name, file]) => {
        const manifest: unknown = JSON.parse(readFileSync(join(REPO, file), 'utf8'));
        return {
            name,
            repo: isRecord(manifest) ? text(manifest['version']) : undefined,
            installed: installedVersion(j, `${name}@${MARKET}`),
            inPlace: live[name] === true,
        };
    });
}

function selftest(): void {
    assert.deepEqual(waiting([{ name: 'a', repo: '1.2', installed: '1.2' }]), [], 'installed = repo: nothing to do');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3', installed: '1.2' }]).map((p) => p.name), ['a'], 'a newer repo version is released');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3' }]).map((p) => p.name), ['a'], 'a plugin never installed is released');
    assert.deepEqual(waiting([{ name: 'a', repo: '1.3', installed: '1.2', inPlace: true }]), [], 'a plugin read in place needs no copy');
    console.log('release.mts selftest done');
}

function main(argv: readonly string[]): void {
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
    for (const p of w) claude(['plugin', 'update', `${p.name}@${MARKET}`]);
    const bad = waiting(state());
    if (bad.length > 0) {
        console.error(`release incomplete: ${bad.map((p) => `${p.name} installed ${p.installed}, repo ${p.repo}`).join(', ')}`);
        process.exitCode = 1;
        return;
    }
    console.log(`released: ${list}. Check the change in the installed copy (node rules.mts); a chat runs the new copy once /reload-plugins is typed in it by hand, or after a restart.`);
}

// The owner, 2026-12-11: a release also checks that the texts every chat loads name no path that is gone (links.mts). It only
// reports: a dead reference in his memory is no reason to leave the release half done.
function staleLinks(): void {
    const r = spawnSync(process.execPath, [join(REPO, 'tools', 'skills', 'forge', 'links.mts')], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    const out = `${r.stdout}${r.stderr}`.trim();
    console.log(out === '' ? 'links.mts printed nothing (timed out or failed to start)' : `links.mts: ${out}`);
}

// The owner, 2026-12-11: the README row of every tool names its proof, and a release catches a stale row (ledger.mts). The
// plugins are already released by then, so a failure only sets the exit code and says what to fix.
function ledger(): void {
    const r = spawnSync(process.execPath, [join(REPO, 'tools', 'skills', 'forge', 'ledger.mts')], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    const out = `${r.stdout}${r.stderr}`.trim();
    console.log(out === '' ? 'ledger.mts printed nothing (timed out or failed to start)' : out);
    if (r.status !== 0) process.exitCode = 1;
}

const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    const args = process.argv.slice(2);
    main(args);
    if (!args.includes('--selftest')) {
        staleLinks();
        ledger();
    }
}
