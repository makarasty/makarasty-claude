// machine-selftest.mts - `node machine.mts --selftest`: the cleanup scan and act paths on a temp tree (Windows only for now:
// it backdates creation times through PowerShell). Loaded by machine.mts on demand.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { asRec, parse } from '../lib/json.mts';
import { HOUR, MB, WIN, canon, expand, forbidden, lst, measure, read, state } from './paths.mts';
import { SILENT, TRASH, TYPES, admin, apply, arrived, binNames, binUsed, evaluate, holdOf, loadRules, outcomeOf, prep, recycleOne, restore, running, sessions, soft, stampNow, markSelf, parsePs, trashPaths } from './machine.mts';
import type { Ctx, Item, PProc, RawProc, Rule } from './types.mts';

const R = (id: string, o: Partial<Rule> = {}): Rule => ({ id, title: id, tier: 'safe', method: 'delete', ...o });

export function selftest(): void {
    const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'cleanup-selftest-')));
    const saved = { ...process.env };
    try {
        const home = join(tmp, 'home');
        const local = join(tmp, 'local');
        const temp = join(tmp, 'temp');
        const outside = join(tmp, 'outside');
        Object.assign(process.env, { USERPROFILE: home, HOME: home, LOCALAPPDATA: local, TEMP: temp, CLAUDE_CONFIG_DIR: join(tmp, 'claude') });
        const old = Date.now() / 1000 - 3 * 86400;
        const put = (f: string, bytes = 1024, t = old): void => {
            mkdirSync(dirname(f), { recursive: true });
            writeFileSync(f, Buffer.alloc(bytes));
            utimesSync(f, t, t);
        };
        const U = (n: number): string => `0000000${n}-0000-0000-0000-000000000000`;
        // live
        put(join(temp, 'claude', 'C--p', U(1), 'a'));
        // ended, old
        put(join(temp, 'claude', 'C--p', U(2), 'a'), 4096);
        // ended, young (its file comes after the backdating)
        mkdirSync(join(temp, 'claude', 'C--p', U(3)), { recursive: true });
        // empty
        mkdirSync(join(temp, 'claude', 'C--p', U(4)), { recursive: true });
        for (const v of ['app-1.2.9', 'app-1.9.0', 'app-1.10.0']) {
            put(join(local, 'App', v, 'App.exe'));
        }
        put(join(local, 'Hash', 'bin', 'code'), 10);
        writeFileSync(join(local, 'Hash', 'bin', 'code'), 'VSCODE_PATH=..\\bbbbbbbbbb\\');
        for (const v of ['aaaaaaaaaa', 'bbbbbbbbbb']) {
            put(join(local, 'Hash', v, 'x'));
        }
        put(join(outside, 'keep.txt'), 5 * MB);
        put(join(local, 'cache', 'blob'), 2048);
        put(join(local, 'brave', 'Cache', 'f'));
        put(join(local, 'vend', 'f'));
        // the current scratch layout: Temp\claude\<16 hex>\<session uuid>
        const H = '0123456789abcdef';
        // live
        put(join(temp, 'claude', H, U(1), 'a'));
        // ended, old
        put(join(temp, 'claude', H, U(5), 'a'), 4096);
        // a worktree: .git is a file
        put(join(temp, 'wt', '.git'), 20);
        put(join(temp, 'wt', 'f'));
        // a clone two levels down
        put(join(temp, 'deep', 'a', 'b', '.git', 'HEAD'));
        put(join(temp, 'deep', 'a', 'f'));
        put(join(temp, 'junk', 'f'));
        // an ended chat's scratch holding a clone
        put(join(temp, 'claude', H, U(6), 'proj', '.git', 'HEAD'));
        put(join(local, 'dl', 'Setup (1).exe'));
        mkdirSync(join(local, 'fut'), { recursive: true });
        // measure() also reads creation times, which utimes cannot set: backdate every file and folder made so far.
        if (!WIN) {
            console.log('machine.mts selftest: Windows only for now (it backdates creation times through PowerShell)');
            return;
        }
        const bd = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
            '$t = (Get-Date).AddDays(-3); Get-ChildItem -LiteralPath $env:T -Recurse -Force | % { $_.CreationTime = $t; $_.LastWriteTime = $t }; Get-ChildItem -LiteralPath $env:T -Directory -Force | % { $_.CreationTime = $t; $_.LastWriteTime = $t }'],
        { encoding: 'utf8', env: { ...process.env, T: tmp } });
        assert.equal(bd.status, 0, `backdating failed: ${bd.stderr}`);
        symlinkSync(outside, join(local, 'cache', 'link'), 'junction');
        // like Local\Application Data
        symlinkSync(join(local, 'brave'), join(local, 'Alias'), 'junction');
        for (const d of ['d1', 'd2']) {
            put(join(local, d, 'same', 'f'));
        }
        spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', "$t = (Get-Date).AddDays(-3); 'd1','d2' | % { Get-ChildItem -LiteralPath (Join-Path $env:L $_) -Recurse -Force | % { $_.CreationTime = $t; $_.LastWriteTime = $t } }"], { env: { ...process.env, L: local } });
        put(join(temp, 'claude', 'C--p', U(3), 'a'), 1024, Date.now() / 1000);
        // 2100-01-01
        put(join(local, 'fut', 'f'), 1024, 4102444800);
        mkdirSync(join(tmp, 'claude', 'sessions'), { recursive: true });
        writeFileSync(join(tmp, 'claude', 'sessions', '1.json'), JSON.stringify({ pid: process.pid, sessionId: U(1), cwd: join(home, 'proj') }));

        const ctx: Ctx = { fixed: true, now: Date.now(), procs: prep([{ pid: 4242, name: 'App.exe', exe: join(local, 'App', 'app-1.2.9', 'App.exe'), cmd: '' }, { pid: 4243, name: 'brave.exe', exe: '', cmd: '' }]), uninstall: [], volumes: [], sid: '', steam: '', sessions: [] };
        ctx.sessions = sessions(ctx);
        assert.equal(ctx.sessions[0]?.live, true, 'own pid with no procStart is live');
        const rules: Rule[] = [
            R('t-scratch', { title: 's', type: 'scratch', paths: ['%TEMP%\\claude\\*\\*'], minAgeHours: 24, minMB: 0, keepRepos: true }),
            R('t-ver', { title: 'v', type: 'versions', parents: ['%LOCALAPPDATA%\\App'], match: '^app-(\\d.*)$', minMB: 0 }),
            R('t-hash', { title: 'h', type: 'versions', parents: ['%LOCALAPPDATA%\\Hash'], match: '^([0-9a-f]{10})$', keepIn: 'bin\\code', minMB: 0 }),
            R('t-cache', { title: 'c', paths: ['%LOCALAPPDATA%\\cach*'], minMB: 0 }),
            R('t-fut', { title: 'f', paths: ['%LOCALAPPDATA%\\fut'], minAgeHours: 24, minMB: 0 }),
            R('t-brave', { title: 'b', tier: 'close-app', paths: ['%LOCALAPPDATA%\\brave\\*'], running: ['^brave\\.exe$'], minMB: 0 }),
            R('t-temp', { title: 't', paths: ['%TEMP%'], children: true, exclude: ['claude'], keepRepos: true, minAgeHours: 48, minMB: 0 }),
            R('t-none', { title: 'n', paths: ['%NO_SUCH_VAR%\\x'] }),
            R('t-alias', { title: 'a', paths: ['%LOCALAPPDATA%\\*\\Cache'], minMB: 0 }),
            R('t-dup', { title: 'd', each: true, paths: ['%LOCALAPPDATA%\\d*\\same'], minMB: 0 }),
            R('t-vendor', { title: 'vd', method: 'vendor', vendor: 'node -e 0', paths: ['%LOCALAPPDATA%\\vend'], minMB: 0 }),
            R('t-notool', { title: 'nt', method: 'vendor', vendor: 'no-such-tool-x1 clean', paths: ['%LOCALAPPDATA%\\Hash\\bin'], minMB: 0 })
        ];
        const rule = (id: string): Rule => {
            const r = rules.find((x) => x.id === id);
            assert.ok(r, `rule ${id}`);
            return r;
        };
        const s = evaluate(rules, ctx);
        const by = new Map(s.items.map((i) => [i.id, i]));
        const I = (id: string): Item => {
            const i = by.get(id);
            assert.ok(i, `item ${id}`);
            return i;
        };
        assert.deepEqual([...I('t-scratch').paths].sort(), [join(temp, 'claude', 'C--p', U(2)), join(temp, 'claude', H, U(5))].sort(), 'scratch: only the ended, old, non-empty chats, in the old and the current layout (a live chat\'s uuid dir in the new layout is held)');
        assert.ok(!I('t-scratch').paths.some((p) => p.includes(U(6))) && I('t-scratch').held.some((h) => h.path.includes(U(6)) && /prune/u.test(h.why)), 'scratch: an ended chat\'s folder holding a .git is kept');
        assert.deepEqual(I('t-temp').paths, [join(temp, 'junk')], 'temp: a worktree (.git file) and a clone two levels down are kept, not offered');
        assert.ok(I('t-temp').held.length === 2 && I('t-temp').held.every((h) => /prune/u.test(h.why)), 'temp: the kept checkouts say use prune');
        assert.equal(evaluate([{ ...rule('t-temp'), keepRepos: false }], ctx).items[0]?.paths.length, 3, 'without keepRepos the same temp offers the checkouts');
        const dl = R('t-dl', { title: 'dl', tier: 'owner', method: 'recycle', each: true, children: true, paths: ['%LOCALAPPDATA%\\dl'], minMB: 0 });
        const dl1 = evaluate([dl], ctx).items[0]?.id ?? '';
        rmSync(join(local, 'dl', 'Setup (1).exe'));
        put(join(local, 'dl', 'setup-1.exe'));
        const dl2 = evaluate([dl], ctx).items[0]?.id ?? '';
        assert.ok(/^t-dl:setup-1-exe-[0-9a-z]+$/u.test(dl1) && dl1 !== dl2, `a one-path item's id carries its path hash, so a same-slug file is never the consented one (${dl1} vs ${dl2})`);
        assert.deepEqual(I('t-ver:app').paths, [join(local, 'App', 'app-1.9.0')], 'versions: 1.10.0 is newest by number, 1.2.9 is in use');
        assert.deepEqual(I('t-hash:hash').paths, [join(local, 'Hash', 'aaaaaaaaaa')], 'versions: keepIn names the current build');
        assert.equal(I('t-cache').bytes, 2048, 'size skips what a junction points at');
        assert.equal(I('t-cache').parts[0]?.links, 1);
        assert.ok(!by.has('t-fut') && s.omitted.young >= 2, 'a future-dated file reads as new');
        assert.match(I('t-brave').blockers[0] ?? '', /brave\.exe/u);
        assert.ok(![...by.keys()].some((k) => k.startsWith('t-none')), 'an unknown variable matches nothing');
        assert.ok(forbidden(home) && forbidden(tmp) && forbidden(local) && !forbidden(join(local, 'cache')), 'top folders refused');
        assert.ok(forbidden(join(home, '.ssh', 'old')), 'nothing inside .ssh');
        assert.ok(!by.has('t-alias'), 'a * does not enter a junction: brave\\Cache is claimed by t-brave, Alias\\Cache is never seen');
        const dups = s.items.filter((i) => i.rule === 't-dup').map((i) => i.id);
        assert.ok(dups.length === 2 && dups.every((i) => /^t-dup:same-[0-9a-z]+$/u.test(i)) && dups[0] !== dups[1], `same name twice: both ids carry a path hash (${dups.join()})`);
        assert.ok(expand('relative\\x').length === 0, 'a relative pattern matches nothing');
        assert.equal(TYPES.paths(R('x', { paths: ['%TEMP%'], within: '%LOCALAPPDATA%' })).length, 0, 'a TEMP outside LOCALAPPDATA (D:\\, a RAM disk) is not cleaned');
        const shadowPaths = (): string[] => TYPES.shadows(R('x', { title: 'x' })).flatMap((g) => g.paths);
        const sa = join(tmp, 'pa');
        const sb = join(tmp, 'pb');
        put(join(sa, 'tool'), 0);
        put(join(sa, 'npm'), 10);
        put(join(sa, 'lonely'), 0);
        put(join(sb, 'tool.exe'), 10);
        put(join(sb, 'npm.cmd'), 10);
        process.env['PATH'] = `${sa};${sb}`;
        assert.deepEqual(shadowPaths(), [join(sa, 'tool')], 'shadows: only an empty extensionless file named like a program');
        process.env['PATH'] = `"${sa}";${sb}`;
        assert.deepEqual(shadowPaths(), [join(sa, 'tool')], 'shadows: a quoted PATH entry is read as the folder');
        const sc = join(tmp, 'pc');
        const sd = join(tmp, 'pd');
        put(join(sc, 'where.exe'), 10);
        put(join(sd, 'where'), 0);
        put(join(sd, 'same'), 0);
        put(join(sd, 'same.exe'), 10);
        process.env['PATH'] = `${sc};${sd}`;
        assert.deepEqual(shadowPaths(), [join(sd, 'same')], 'shadows: a program in an earlier folder wins, so that empty file is left; one in its own folder is flagged');
        const se = join(tmp, 'pe');
        const sf = join(tmp, 'pf');
        const sg = join(tmp, 'pg');
        put(join(se, 'where.exe'), 10);
        put(join(sf, 'where'), 0);
        put(join(sg, 'where.exe'), 10);
        process.env['PATH'] = `${se};${sf};${sg}`;
        assert.deepEqual(shadowPaths(), [], 'shadows: a program in an earlier folder wins even when a later one has it too');
        process.env['PATH'] = saved['PATH'] ?? '';
        // an unzip: old modified date, created now
        put(join(local, 'unzipped', 'f'), 1024, old);
        assert.ok(measure(join(local, 'unzipped', 'f')).newest > Date.now() - HOUR, 'a file created now is new whatever its modified date');
        // named by a running pid, as Claude Code names them
        const tornFile = join(tmp, 'claude', 'sessions', `${process.pid}.json`);
        // torn mid-write
        writeFileSync(tornFile, '{"pid": 1, "sessio');
        const torn: Ctx = { ...ctx, sessions: sessions(ctx) };
        assert.ok(evaluate([rule('t-scratch')], torn).items.length === 0, 'a session file that does not read holds every scratch folder');
        rmSync(tornFile);
        assert.equal(holdOf(join(home, 'proj', 'build'), ctx)?.startsWith('chat '), true, 'a live chat holds its cwd');
        writeFileSync(join(tmp, 'bad.json'), JSON.stringify({ rules: [{ id: 'x', title: 'x', tier: 'maybe', method: 'delete', paths: [] }] }));
        assert.throws(() => loadRules(join(tmp, 'bad.json')), /tier must be/u);
        // The shipped catalog: every pattern starts at ~, a %VAR% or a drive, and holds no control character (a \r or \v
        // a shell made of "\registry" or "\v3-cache"), and every running regex compiles.
        for (const r of loadRules()) {
            if (['claude-scratch', 'temp-old', 'downloads-big', 'videos-big'].includes(r.id)) {
                assert.ok(r.keepRepos === true, `rules.json ${r.id}: a glob that can hold a checkout needs keepRepos`);
            }
            for (const p of [...(r.paths ?? []), ...(r.parents ?? [])]) {
                assert.ok(/^(~[\\/]|%[^%]+%([\\/]|$)|[A-Za-z]:[\\/]|\/)/u.test(p) && !Array.from(p).some((c) => c.charCodeAt(0) < 32), `rules.json ${r.id}: bad path ${JSON.stringify(p)}`);
            }
            for (const x of r.running ?? []) {
                assert.ok(new RegExp(x.replace(/^cmd:/u, ''), 'iu') instanceof RegExp);
            }
            if (r.match !== undefined) {
                assert.ok(new RegExp(r.match, 'iu') instanceof RegExp, `rules.json ${r.id}: match compiles`);
            }
        }
        const res = loadRules().find((r) => r.id === 'idle-residents');
        assert.ok(res !== undefined && res.method === 'none' && res.tier === 'owner' && res.type === 'residents', 'idle-residents lists processes only: it must never carry a method that acts');
        const gitBash = `bash /${(local[0] ?? '').toLowerCase()}/${local.slice(3).replaceAll('\\', '/')}/cache/watch.sh`;
        assert.ok(holdOf(join(local, 'cache'), { sessions: [], procs: prep([{ pid: 7, name: 'bash.exe', cmd: gitBash }]) }) !== null, 'a Git Bash /c/... path holds its folder');
        // 2026-11-26: `trash <path>` held every path because its own node and launching shell name them
        const chain = [{ pid: 1, ppid: 0, name: 'Claude.exe', start: '1' }, { pid: 2, ppid: 1, name: 'bash.exe', start: '2' }, { pid: 3, ppid: 2, name: 'node.exe', start: '3' },
            { pid: 4, ppid: 9, name: 'bash.exe', start: '4' }, { pid: 5, ppid: 3, name: 'x.exe', start: '0' }];
        const ids = (l: readonly { pid: number; self?: boolean | undefined }[]): number[] => l.filter((q) => q.self === true).map((q) => q.pid);
        assert.deepEqual(ids(markSelf(chain, 3)), [2, 3], 'self and its shell are marked; a Claude ancestor, a stranger and a child are not');
        assert.deepEqual(markSelf(chain, 3).map((q) => q.pid), [1, 2, 3, 4, 5], 'a marked process stays in the list');
        assert.deepEqual(ids(markSelf([{ pid: 3, ppid: 2, name: 'node.exe', start: '5' }, { pid: 2, ppid: 0, name: 'bash.exe', start: '9' }], 3)), [3], 'a reused parent pid (younger) is not marked');
        // 2026-11-30: the marked shell must not hold a folder by naming it, but must hold the folder its exe runs from
        const dir = join(local, 'selfhold');
        mkdirSync(dir, { recursive: true });
        const launch = [{ pid: 3, ppid: 2, name: 'node.exe', exe: join(dir, 'node.exe'), cmd: `node trash ${dir}`, start: '3' },
            { pid: 2, ppid: 0, name: 'bash.exe', cmd: `bash -c "trash ${dir}"`, start: '2' }];
        const shellOnly = (l: readonly RawProc[]): PProc[] => prep(l).filter((q) => q.pid === 2);
        assert.match(holdOf(dir, { sessions: [], procs: shellOnly(launch) }) ?? '', /names it in its command line/u, 'an unmarked shell naming the path holds it');
        assert.equal(holdOf(dir, { sessions: [], procs: shellOnly(markSelf(launch, 3)) }), null, 'a launching shell naming the path holds nothing');
        assert.match(holdOf(dir, { sessions: [], procs: prep(markSelf(launch, 3)) }) ?? '', /node\.exe \(pid 3\) runs from it/u, 'a launching process whose exe is inside the folder still holds it');
        assert.equal(running({ app: 'bash' }, prep(markSelf(launch, 3))).length, 0, 'a marked process is not an app running');
        const ps = parsePs('  10     1 /usr/bin/zsh zsh -l\n 11    10 node node /x/machine.mts trash /tmp/a\n bad line\n');
        assert.deepEqual(ps.map((q) => [q.pid, q.ppid, q.name]), [[10, 1, 'zsh'], [11, 10, 'node']], 'ps lines parse with the parent pid');
        assert.deepEqual(ids(markSelf(ps, 11)), [10, 11], 'ppid from ps lets the launching shell be found');
        // An npm-installed Claude CLI is `node cli.js`: the climb stops there, so the terminal above it stays a normal process.
        const tree = [{ pid: 10, ppid: 0, name: 'WindowsTerminal.exe', start: '1' }, { pid: 11, ppid: 10, name: 'pwsh.exe', start: '2' },
            { pid: 12, ppid: 11, name: 'node.exe', cmd: 'node C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js', start: '3' },
            { pid: 13, ppid: 12, name: 'bash.exe', start: '4' }, { pid: 14, ppid: 13, name: 'node.exe', cmd: 'node machine.mts trash x', start: '5' }];
        assert.deepEqual(ids(markSelf(tree, 14)), [13, 14], 'the climb stops at a node CLI: the terminal above it is not self');
        assert.deepEqual(ids(markSelf([{ pid: 5, ppid: 4, name: 'node.exe', cmd: 'node machine.mts', start: '2' }, { pid: 4, ppid: 0, name: 'explorer.exe', start: '1' }], 5)), [5], 'a non-shell parent is not self');
        // a command line naming C:\...\app2 does not hold C:\...\app
        const app = join(local, 'app');
        mkdirSync(app, { recursive: true });
        assert.equal(holdOf(app, { sessions: [], procs: prep([{ pid: 8, name: 'x.exe', cmd: `x ${app}2\\y` }]) }), null, 'app2 does not hold app');
        assert.match(holdOf(app, { sessions: [], procs: prep([{ pid: 8, name: 'x.exe', cmd: `x "${app}\\y" -v` }]) }) ?? '', /names it/u, 'a path inside app holds app');
        assert.match(holdOf(app, { sessions: [], procs: prep([{ pid: 8, name: 'x.exe', cmd: `x ${app}` }]) }) ?? '', /names it/u, 'the path itself, at the end of the line, holds it');
        // a shell operator or a docker volume colon ends the path as well as a space does
        for (const tail of ['&&npm run dev', '|more', '>out.txt', '<in.txt', ':/data', ';x', '"', "'"]) {
            assert.match(holdOf(app, { sessions: [], procs: prep([{ pid: 8, name: 'x.exe', cmd: `cmd /c cd /d ${app}${tail}` }]) }) ?? '', /names it/u, `${tail} ends the path`);
        }
        for (const tail of ['2', '.old', '_x', '-b']) {
            assert.equal(holdOf(app, { sessions: [], procs: prep([{ pid: 8, name: 'x.exe', cmd: `x ${app}${tail}\\y` }]) }), null, `${app}${tail} is another folder`);
        }
        mkdirSync(join(tmp, 'claude', 'makarasty', 'hold'), { recursive: true });
        writeFileSync(join(tmp, 'claude', 'makarasty', 'hold', 'n.md'), `see ${join(temp, 'claude', 'C--p', U(2), 'images', '1.png')} and ${join(temp, 'claude', H, U(5), 'x.png')}`);
        assert.ok(evaluate([rule('t-scratch')], ctx).items.length === 0, 'a scratch folder a hold note cites is kept');
        rmSync(join(tmp, 'claude', 'makarasty', 'hold', 'n.md'));
        assert.equal(running({ running: ['cmd:pnpm'] }, prep([{ pid: 9, name: 'bash.exe', cmd: 'bash -c "node machine.mts apply pnpm-store"' }])).length, 0, 'the shell that runs apply is not a hold');
        writeFileSync(join(tmp, 'bom.json'), '\uFEFF{"rules": []}');
        assert.doesNotThrow(() => loadRules(join(tmp, 'bom.json')), 'a rules file PowerShell 5.1 wrote with a BOM loads');
        const un = TYPES.uninstall(R('u', { minMB: 0 }), { ...ctx, uninstall: [{ key: 'HKCU\\x\\ClickOnce', name: 'ClickOnce app', kb: 2048, loc: '', date: '', un: 'rundll32.exe dfshim.dll,ShArpMaintain x' }] });
        assert.ok(un.length === 1 && un[0]?.method !== 'none', 'rundll32.exe is on PATH, not a ghost');
        for (const w of ['MsiExec.exe /X{1} /qb-', 'x.exe --silent=true', 'x.exe --mode=unattended', 'unins000.exe /VERYSILENT']) {
            assert.ok(SILENT.test(w), `silent: ${w}`);
        }
        assert.ok(!SILENT.test('"C:\\Program Files\\App\\unins000.exe"') && !SILENT.test('MsiExec.exe /X{4391AF95}'), 'an interactive uninstaller is not silent');

        const a = apply(['t-scratch', 't-cache', 't-brave', 't-gone', 't-vendor', 't-notool', 't-temp'], rules, ctx);
        const o = new Map(a.rows.map((r) => [r.id, r]));
        const O = (id: string): NonNullable<ReturnType<typeof o.get>> => {
            const r = o.get(id);
            assert.ok(r, `apply row ${id}`);
            return r;
        };
        assert.equal(O('t-scratch').outcome, 'deleted');
        assert.ok(!existsSync(join(temp, 'claude', 'C--p', U(2))) && existsSync(join(temp, 'claude', 'C--p', U(1))), 'live scratch survives');
        assert.ok(existsSync(join(temp, 'claude', H, U(6), 'proj', '.git', 'HEAD')), 'scratch with a clone survives apply');
        assert.ok(existsSync(join(temp, 'claude', H, U(1))) && !existsSync(join(temp, 'claude', H, U(5))), 'new layout: live chat\'s dir survives, the ended one goes');
        assert.ok(!existsSync(join(temp, 'junk')) && existsSync(join(temp, 'wt', 'f')) && existsSync(join(temp, 'deep', 'a', 'b', '.git', 'HEAD')), 'apply deletes the plain temp entry and keeps the checkouts');
        assert.equal(O('t-cache').outcome, 'deleted');
        assert.ok(existsSync(join(outside, 'keep.txt')), 'deleting a folder leaves the junction target intact');
        assert.equal(O('t-brave').outcome, 'skipped');
        assert.ok(O('t-brave').before > 0 && O('t-brave').after === O('t-brave').before, 'a held item frees nothing');
        assert.equal(O('t-gone').outcome, 'skipped');
        assert.ok(O('t-vendor').outcome === 'unchanged' && existsSync(join(local, 'vend', 'f')), 'a vendor clean that removed nothing is not followed by a delete');
        assert.ok(O('t-notool').outcome === 'skipped' && /not installed/u.test(O('t-notool').notes.join()) && existsSync(join(local, 'Hash', 'bin', 'code')), 'a vendor rule whose tool is missing is held and deletes nothing');
        assert.equal(read(join(tmp, 'claude', 'makarasty', 'cleanup-log.jsonl')).trim().split('\n').length, 7, 'every outcome is logged');

        // Recoverable: personal items (owner, loose) go to the local trash with a manifest line, caches stay permanent.
        assert.ok(soft({ method: 'delete', tier: 'safe', type: 'loose' }) && soft({ method: 'delete', tier: 'owner' }) && soft({ method: 'recycle', tier: 'safe' })
            && !soft({ method: 'delete', tier: 'safe' }) && !soft({ method: 'delete', tier: 'close-app' }) && !soft({ method: 'vendor', tier: 'owner' })
            && !soft({ method: 'delete', tier: 'owner', regenerable: true }), 'soft: owner, loose and recycle items are recoverable, caches, vendor cleans and regenerable owner items are not');
        assert.ok(loadRules().filter((r) => /^(build-outputs|driver-unpack)$/u.test(r.id)).every((r) => r.regenerable === true), 'build outputs and driver unpacks are deleted for good: a trash would free no disk');
        put(join(local, 'mine', 'draft.txt'), 2048);
        put(join(local, 'perm', 'f'), 2048);
        const mineR = R('t-mine', { title: 'm', tier: 'owner', method: 'recycle', each: true, children: true, paths: ['%LOCALAPPDATA%\\mine'], minMB: 0 });
        const permR = R('t-perm', { title: 'p', paths: ['%LOCALAPPDATA%\\perm'], minMB: 0 });
        const mineId = evaluate([mineR], ctx).items[0]?.id ?? '';
        const draft = join(local, 'mine', 'draft.txt');
        const tr = apply([mineId, 't-perm'], [mineR, permR], ctx);
        const tro = new Map(tr.rows.map((r) => [r.id, r]));
        assert.equal(tro.get(mineId)?.outcome, 'trashed', `an owner item goes to the local trash when the bin cannot take it (${tro.get(mineId)?.notes.join('; ')})`);
        assert.ok(!existsSync(draft) && tr.trash !== undefined && tr.toTrash === 2048, 'the file left its place and the trash is counted apart from freed');
        const trashStamp = tr.trash ?? '';
        const manifest = read(join(TRASH(), trashStamp, 'manifest.jsonl')).trim().split('\n');
        const man = asRec(parse(manifest[0] ?? ''));
        assert.ok(manifest.length === 1 && man['id'] === mineId && man['from'] === draft && man['bytes'] === 2048 && typeof man['at'] === 'string' && existsSync(join(TRASH(), trashStamp, String(man['to']))), 'one manifest line: id, original path, size, time; the file lies under its relative path');
        assert.equal(tro.get('t-perm')?.outcome, 'deleted', 'a safe cache is still deleted for good');
        assert.ok(!existsSync(join(local, 'perm')), 'the cache is gone, not in the trash');
        assert.equal(restore().length, 1, 'the trash lists the item');
        const rs = restore(trashStamp);
        assert.ok(rs.length === 1 && rs[0]?.restored === true && lst(draft)?.size === 2048 && restore().length === 0, 'restore puts it back and it leaves the list');
        assert.ok(restore(trashStamp).length === 0, 'a second restore finds nothing');
        // a move that fails leaves the file: the trash root is a file here, so no folder can be made in it
        rmSync(join(state(), 'trash'), { recursive: true, force: true });
        writeFileSync(join(state(), 'trash'), 'x');
        const fl = apply([mineId], [mineR], ctx).rows[0];
        assert.ok(fl?.outcome === 'unchanged' && existsSync(draft) && /left where it is/u.test(fl.notes.join()), `a failed move keeps the file and says so, no delete (${fl?.outcome}: ${fl?.notes.join('; ')})`);
        rmSync(join(state(), 'trash'));
        // trash older than 30 days is one ordinary safe item; a young one is not offered
        const oldT = join(TRASH(), '20200101T000000Z');
        const youngT = join(TRASH(), stampNow());
        put(join(oldT, 'C', 'x', 'f'), 1024);
        put(join(youngT, 'C', 'x', 'f'), 1024);
        const trRules = loadRules().filter((r) => r.id === 'cleanup-trash-old');
        const ot = evaluate(trRules, ctx).items;
        assert.ok(ot.length === 1 && ot[0]?.tier === 'safe' && ot[0].method === 'delete' && !soft(ot[0]) && ot[0].paths.length === 1 && ot[0].paths[0] === oldT, 'old trash is offered as one safe item');
        assert.equal(apply([ot[0]?.id ?? ''], trRules, ctx).rows[0]?.outcome, 'deleted');
        assert.ok(!existsSync(oldT) && existsSync(youngT), 'only the offered, old trash is deleted');

        // Review fixes. 1+2: a path is judged, held and recorded by its real form (junction in a parent, 8.3 name, \\?\, \\localhost\C$).
        const docs = join(home, 'Documents');
        const jn = join(tmp, 'jn');
        const wman = (st: string, rows: readonly unknown[]): void => {
            mkdirSync(join(TRASH(), st), { recursive: true });
            writeFileSync(join(TRASH(), st, 'manifest.jsonl'), `${rows.map((x) => JSON.stringify(x)).join('\n')}\n`);
        };
        mkdirSync(docs, { recursive: true });
        symlinkSync(home, jn, 'junction');
        put(join(local, 'okdir', 'f'));
        assert.ok(forbidden(join(jn, 'Documents')) && forbidden(join(jn, '.ssh', 'x')) && !forbidden(join(local, 'okdir')), 'a top folder reached through a junction in its parent is still refused');
        assert.ok(forbidden(join(tmp, 'no-such-folder')) && canon(join(tmp, 'no-such-folder')) === null && canon('relative') === null, 'a path that cannot be resolved is refused');
        const hctx = { sessions: [], procs: prep([{ pid: 7, name: 'x.exe', cmd: `x.exe ${join(home, 'proj')}` }]) };
        mkdirSync(join(home, 'proj'), { recursive: true });
        assert.ok(holdOf(join(home, 'proj'), hctx) !== null && holdOf(join(jn, 'proj'), hctx) !== null, 'a hold on a folder also holds it under a junction');
        const dl0 = docs[0] ?? '';
        assert.ok(forbidden(`\\\\?\\${docs}`) && forbidden(`\\\\localhost\\${dl0}$${docs.slice(2)}`), '\\\\?\\ and \\\\localhost\\C$ forms of a top folder are refused');
        const unc = canon(`\\\\localhost\\${dl0}$${docs.slice(2)}`);
        assert.ok(unc === null || unc === docs, `\\\\localhost\\C$ reads as the drive path (${unc})`);
        const short = (p: string): string => spawnSync('cmd.exe', ['/d', '/c', `for %I in ("${p}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).stdout.trim();
        const sd83 = short(docs);
        const mineLong = join(local, 'mine-long-folder-name');
        put(join(mineLong, 'f.txt'));
        const sm = short(mineLong);
        if (!/~\d/u.test(sd83) || !/~\d/u.test(sm)) {
            console.log(`selftest note: 8.3 names are off on ${tmp.slice(0, 2)} (${sd83} | ${sm}), the 8.3 cases are skipped`);
        } else {
            assert.ok(forbidden(sd83) && canon(sd83) === docs, `an 8.3 name of a top folder is refused (${sd83})`);
            const t83 = trashPaths([sm], ctx, '20261116T000083Z')[0];
            assert.ok(t83?.done === 'trashed' && !existsSync(mineLong), `an item given by its 8.3 name is trashed (${t83?.why})`);
            assert.equal(asRec(parse(read(join(TRASH(), '20261116T000083Z', 'manifest.jsonl'))))['from'], mineLong, 'the manifest holds the long path, so a restore lands there');
            assert.ok(restore('20261116T000083Z')[0]?.restored === true && lst(join(mineLong, 'f.txt')) !== null, 'restore recreates the long name, not the 8.3 one');
        }
        // 3: the Recycle Bin is for another volume only, and only for a part measured whole with short paths; the same volume renames
        const cb: Ctx = { ...ctx, volumes: [{ drive: tmp.slice(0, 2), maxMB: 1e6, nuke: 0, local: true }], sid: 'S-1-selftest' };
        const part = { path: join(outside, 'keep.txt'), bytes: 1, links: 0 };
        assert.match(recycleOne({ ...part, denied: 1 }, cb).why ?? '', /not measured whole/u, 'a part with folders it could not read is not sent to the bin');
        assert.match(recycleOne({ ...part, partial: true }, cb).why ?? '', /not measured whole/u);
        assert.match(recycleOne({ ...part, maxPath: 260 }, cb).why ?? '', /260/u, 'a path of 260 characters or more is not sent to the bin');
        put(join(local, 'mine2', 'd.txt'), 2048);
        const m2 = { ...mineR, id: 't-mine2', paths: ['%LOCALAPPDATA%\\mine2'] };
        const m2id = evaluate([m2], cb).items[0]?.id ?? '';
        assert.equal(apply([m2id], [m2], cb).rows[0]?.outcome, 'trashed', 'a soft item on the trash volume is renamed into the trash even when the bin is on and roomy');
        // 4: a part gone for good is never "trashed"
        assert.deepEqual([{ trashed: 1 }, { trashed: 1, lost: 1 }, { lost: 1, toBin: 1 }, { lost: 1 }, { soft: true }, { left: 1, trashed: 1 }].map(outcomeOf), ['trashed', 'partly deleted', 'partly deleted', 'deleted', 'recycled', 'partly left'], 'outcome of mixed parts');
        // 5: a git checkout is not trashed by hand
        put(join(local, 'repo', '.git', 'HEAD'));
        put(join(local, 'repo', 'f'));
        put(join(local, 'nest', 'a', 'wt', '.git'), 20);
        const rp = trashPaths([join(local, 'repo'), join(local, 'nest')], ctx, '20261116T000005Z');
        assert.ok(rp.every((r) => /prune/u.test(r.why ?? '')) && existsSync(join(local, 'repo', '.git', 'HEAD')) && existsSync(join(local, 'nest', 'a', 'wt', '.git')), 'trash refuses a folder that holds .git, and says prune');
        // 6: every hand-trashed item has its own id, so restore <id> puts back one
        const h1 = join(local, 'hand', 'a.txt');
        const h2 = join(local, 'hand', 'b.txt');
        const hs = '20261116T000006Z';
        put(h1);
        put(h2);
        assert.ok(trashPaths([h1, h2], ctx, hs).every((r) => r.done === 'trashed'), 'both hand items are trashed');
        const hid = restore().filter((r) => r.stamp === hs).map((r) => r.id);
        assert.ok(hid.length === 2 && new Set(hid).size === 2 && hid.every((i) => i.startsWith('hand-')), `hand items get distinct ids (${hid.join()})`);
        const r1 = restore(hid[0]);
        assert.ok(r1.length === 1 && [h1, h2].filter((f) => existsSync(f)).length === 1 && restore().filter((r) => r.stamp === hs).length === 1, `restore <id> puts back one item only (${JSON.stringify(r1)})`);
        // 7: a manifest line that points outside its stamp folder, or at a share, is not restorable
        const st7 = '20261116T000007Z';
        const okTo = join('ok', 'f');
        const back = join(tmp, 'restored', 'f');
        put(join(TRASH(), st7, okTo));
        put(join(TRASH(), 'elsewhere', 'f'));
        wman(st7, [{ id: 'bad-empty', to: '', from: join(tmp, 'x1') }, { id: 'bad-dot', to: '.', from: join(tmp, 'x2') }, { id: 'bad-up', to: join('..', 'elsewhere', 'f'), from: join(tmp, 'x3') },
            { id: 'bad-share', to: okTo, from: '\\\\host\\share\\x' }, { id: 'bad-rel', to: okTo, from: 'relative\\x' }, { id: 'good', to: okTo, from: back }]);
        assert.deepEqual(restore().filter((r) => r.stamp === st7).map((r) => r.id), ['good'], 'only the line inside its stamp folder, back to a drive path, is listed');
        assert.ok(restore('good')[0]?.restored === true && existsSync(back) && !existsSync(join(tmp, 'x1')), 'the good line restores');
        // 8: a parent of the original path that is a junction now stops the restore
        const st8 = '20261116T000008Z';
        const via = join(tmp, 'jp');
        mkdirSync(join(outside, 'room'), { recursive: true });
        symlinkSync(join(outside, 'room'), via, 'junction');
        put(join(TRASH(), st8, 'ok', 'f'));
        wman(st8, [{ id: 'linked', to: okTo, from: join(via, 'sub', 'f') }]);
        const lk = restore('linked')[0];
        assert.ok(lk?.restored !== true && /junction or symlink/u.test(lk?.why ?? '') && !existsSync(join(outside, 'room', 'sub')), `restore refuses a parent that is a junction (${lk?.why})`);
        rmSync(jn, { recursive: true, force: true });
        rmSync(via, { recursive: true, force: true });
        rmSync(TRASH(), { recursive: true, force: true });

        const c2: Ctx = { ...ctx, volumes: [{ drive: tmp.slice(0, 2), maxMB: 1, nuke: 0, local: true }], sid: 'S-1-selftest' };
        assert.match(recycleOne({ path: join(outside, 'keep.txt'), bytes: 5 * MB, links: 0 }, c2).why ?? '', /does not fit/u);
        assert.match(recycleOne({ path: outside, bytes: 1, links: 1 }, c2).why ?? '', /holds a link/u);
        // the bin is walked once per process, and an item is proved in it by a new $I record naming it, not by a second walk
        let walks = 0;
        const fakeBin = join(tmp, 'fake-bin');
        const walk = (): number => ++walks * 100;
        assert.ok(binUsed(fakeBin, walk) === 100 && binUsed(fakeBin, walk) === 100 && walks === 1, 'the bin is walked once');
        assert.match(recycleOne({ path: join(outside, 'keep.txt'), bytes: 1, links: 0, maxPath: 260 }, c2).why ?? '', /260/u);
        assert.equal(recycleOne({ path: join(outside, 'keep.txt'), bytes: 1, links: 0, maxPath: 260 }, c2).long, true, 'a too-long path is flagged for the caller, not matched by text');
        assert.equal(recycleOne({ path: join(outside, 'keep.txt'), bytes: 5 * MB, links: 0 }, c2).long, undefined, 'a full bin ("260 MB free") is not a long path');
        const gone = join(outside, 'moved.txt');
        mkdirSync(fakeBin, { recursive: true });
        writeFileSync(join(fakeBin, '$IOLD123.txt'), Buffer.from(`${'\0'.repeat(12)}${gone}`, 'utf16le'));
        const before = new Set(readdirSync(fakeBin));
        assert.equal(arrived(fakeBin, gone, before), false, 'a record that was there before proves nothing');
        writeFileSync(join(fakeBin, '$INEW456.txt'), Buffer.from(`${'\0'.repeat(12)}${gone.toUpperCase()}\0`, 'utf16le'));
        assert.equal(arrived(fakeBin, gone, before), true, 'a new $I record naming the path proves it is in the bin');
        assert.equal(arrived(fakeBin, join(outside, 'other.txt'), before), false, 'a new record for another path does not');
        const v2 = (name: string): Buffer => Buffer.concat([Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([name.length + 1, 0, 0, 0]), Buffer.from(name + String.fromCharCode(0), 'utf16le')]);
        const seen = new Set(readdirSync(fakeBin));
        writeFileSync(join(fakeBin, '$IV2PFX.txt'), v2(`${gone}0`));
        assert.equal(arrived(fakeBin, gone, seen.add('$INEW456.txt')), false, 'a new record for a longer name (wt40 for wt4) is not this path');
        writeFileSync(join(fakeBin, '$IV2OK.txt'), v2(gone));
        assert.equal(arrived(fakeBin, gone, seen.add('$IV2PFX.txt')), true, 'a version 2 record names it');
        assert.equal(binNames(join(tmp, 'no-such-bin'))?.size, 0, 'a bin folder that does not exist yet is an empty one, not unknown');
        assert.equal(binNames(join(fakeBin, '$INEW456.txt')), undefined, 'a bin that cannot be read as a folder is unknown');
        process.env['OneDrive'] = outside;
        assert.match(recycleOne({ path: join(outside, 'keep.txt'), bytes: 1, links: 0 }, { ...c2, volumes: [{ drive: tmp.slice(0, 2), maxMB: 1e6, nuke: 0, local: true }] }).why ?? '', /OneDrive/u, 'nothing inside OneDrive goes through the local bin');
        assert.match(recycleOne({ path: outside, bytes: 1, links: 0 }, { ...c2, volumes: [{ drive: tmp.slice(0, 2), maxMB: 1, nuke: 1, local: true }] }).why ?? '', /off or unknown/u);
        // a junction in a repo: git lists the other project's build folder as this repo's
        const jrepo = join(tmp, 'jrepo');
        const other = join(tmp, 'other-project');
        put(join(other, 'build', 'a'));
        put(join(jrepo, 'build', 'a'));
        writeFileSync(join(jrepo, '.gitignore'), 'build/\n');
        for (const args of [['init', '-q'], ['add', '.gitignore'], ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x']]) {
            assert.equal(spawnSync('git', ['-C', jrepo, ...args]).status, 0, `git ${args.join(' ')}`);
        }
        symlinkSync(other, join(jrepo, 'pkg'), 'junction');
        const built = TYPES.builds(R('t-build', { names: ['build'], minAgeHours: 0 }), { ...ctx, now: Date.now() + 5000 }, { roots: [], repos: [jrepo] });
        assert.deepEqual(built.flatMap((g) => g.paths), [join(jrepo, 'build')], 'builds: a folder reached through a junction out of the repo is not offered');
        put(join(home, '.gradle', 'wrapper', 'dists', 'gradle-..-bin', 'f'));
        put(join(home, '.gradle', 'wrapper', 'dists', 'gradle-8.1-bin', 'f'));
        const gr = TYPES.gradle(R('t-gradle'), { ...ctx, sessions: [] }, { roots: [], repos: [jrepo] });
        assert.deepEqual(gr.map((g) => g.slug), ['8.1'], 'gradle: a dists folder whose "version" is .. would take the whole ~/.gradle');
        const acf = (n: number, appid: string): void => {
            const apps = join(tmp, 'steam', 'steamapps');
            mkdirSync(apps, { recursive: true });
            writeFileSync(join(apps, `appmanifest_${n}.acf`), `"AppState" { "appid" "${appid}" "name" "G${n}" "installdir" "G${n}" "SizeOnDisk" "5000000000" }`);
        };
        acf(1, '440');
        acf(2, '1&calc');
        const games = TYPES.steam(R('t-steam'), { ...ctx, steam: join(tmp, 'steam') });
        assert.deepEqual(games.flatMap((g) => (g.uninstall === undefined ? [] : [g.uninstall])), ['steam://uninstall/440'], 'steam: an appid that is not a number never reaches cmd');
        const adm = [R('t-adm', { title: 'a', tier: 'admin', paths: ['%LOCALAPPDATA%\\vend'], minMB: 0 })];
        const t0 = Date.now();
        // no ctx: it must not gather (a process list and a scan) for an id no admin rule owns
        const none = admin(['no-such-rule'], adm);
        assert.ok(Date.now() - t0 < 3000 && none.ids.length === 0 && none.missing.join() === 'no-such-rule', 'admin: an unknown id is rejected before any scan');
        assert.deepEqual(admin(['t-adm'], adm, ctx).ids, ['t-adm'], 'admin: a known admin id still gets its .bat lines');
        console.log(`machine.mts selftest done (${process.platform}, node ${process.version})`);
    } finally {
        for (const k of Object.keys(process.env)) {
            if (!(k in saved)) {
                delete process.env[k];
            }
        }
        Object.assign(process.env, saved);
        rmSync(tmp, { recursive: true, force: true });
    }
}
