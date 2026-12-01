// map.test.mts - the size map and the consent on hand-found files. node --test tools/skills/cleanup/map.test.mts
// Everything runs on a temp tree with a temp home and config; nothing outside it is read for size or touched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asList, asRec, parse } from '../lib/json.mts';
import { makePlan, select } from '../lib/confirm.mts';
import { GB, MB, WIN } from './paths.mts';
import { DEFAULT_TIMEOUT_SEC, driveOf, format, listing, rootOf, runMap, walkCs, walkNode } from './map.mts';
import type { MapNode, WalkResult } from './map.mts';
import { handId, mapItems, planOf, refusal, trashPaths } from './machine.mts';
import type { Ctx } from './types.mts';

const MACHINE = join(dirname(fileURLToPath(import.meta.url)), 'machine.mts');
const saved = { ...process.env };
let tmp = '';
let home = '';
let config = '';

before(() => {
    tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'map-test-')));
    home = join(tmp, 'home');
    config = join(tmp, 'claude');
    mkdirSync(home, { recursive: true });
    mkdirSync(config, { recursive: true });
    Object.assign(process.env, { USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: config });
    delete process.env['CLAUDE_CODE_SESSION_ID'];
    delete process.env['CLAUDECODE'];
    delete process.env['CLAUDE_CODE_ENTRYPOINT'];
});
after(() => {
    for (const k of Object.keys(process.env)) {
        if (!(k in saved)) {
            delete process.env[k];
        }
    }
    Object.assign(process.env, saved);
    rmSync(tmp, { recursive: true, force: true });
});

const put = (f: string, bytes: number): void => {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, Buffer.alloc(bytes, 1));
};
const ctx0 = (): Ctx => ({ now: Date.now(), procs: [], uninstall: [], volumes: [], sid: '', steam: '', sessions: [] });

/** A tree under tmp: big (3 files of 2 MB), small, a junction back to big, and a sparse 48 MB file when the system can make one. */
function tree(name: string): { root: string; sparse: boolean } {
    const root = join(tmp, name);
    for (const n of ['a', 'b', 'c']) {
        put(join(root, 'big', `${n}.bin`), 2 * MB);
    }
    put(join(root, 'small', 'x.bin'), 100 * 1024);
    symlinkSync(join(root, 'big'), join(root, 'link-to-big'), 'junction');
    let sparse = false;
    const f = join(root, 'sparse', 'hole.bin');
    put(f, 48 * MB);
    if (WIN) {
        const a = spawnSync('fsutil', ['sparse', 'setflag', f], { encoding: 'utf8' });
        const b = spawnSync('fsutil', ['file', 'setzerodata', 'offset=0', `length=${48 * MB}`, f], { encoding: 'utf8' });
        sparse = a.status === 0 && b.status === 0;
    } else {
        sparse = spawnSync('truncate', ['-s', '0', f]).status === 0 && spawnSync('truncate', ['-s', String(48 * MB), f]).status === 0;
    }
    return { root, sparse };
}

const keys = { keepMin: MB, fileMin: MB, timeoutSec: 60 };

describe('the node walker', () => {
    it('does not follow a junction, counts it, and adds a big folder once', async () => {
        const { root } = tree('node-tree');
        const w = await walkNode(root, keys);
        assert.equal(w.links, 1, 'the junction is counted as a link');
        const big = w.nodes.find((n) => n.path === join(root, 'big'));
        assert.ok(big && big.bytes === 6 * MB, 'big holds its own 6 MB');
        assert.ok(!w.nodes.some((n) => n.path.includes('link-to-big')), 'nothing is walked through the junction');
        assert.ok(w.logical <= 6 * MB + 100 * 1024 + 48 * MB, `the total counts big once (${w.logical})`);
        const d = driveOf(w, { depth: 4, min: MB });
        const sum = d.rows.reduce((s, r) => s + r.alloc, 0);
        // small (100 KB) is under the minimum: what the rows leave out is below it
        assert.ok(sum <= w.alloc && w.alloc - sum <= 150 * 1024, `the rows are disjoint and add up to the walked size (${sum} of ${w.alloc})`);
        assert.ok(d.rows.some((r) => r.path === join(root, 'big') && r.kind === 'folder'));
        assert.ok(!d.rows.some((r) => r.path === join(root, 'small')), 'a folder under the minimum has no row');
        assert.ok(d.rows.every((r) => r.id.startsWith('map:')));
    });
    it('reads a sparse file by what the disk holds, not by its length', async (t) => {
        const { root, sparse } = tree('node-sparse');
        if (!sparse || WIN) {
            t.skip(WIN ? 'Node reports no allocated size on Windows: the Windows walker covers sparse files' : 'this system could not make a sparse file');
            return;
        }
        const w = await walkNode(root, keys);
        const hole = w.nodes.find((n) => n.path === join(root, 'sparse'));
        if (hole === undefined) {
            // the hole is so small on disk that the folder fell under the tree's minimum: that is the proof
            assert.ok(w.alloc < w.logical, 'allocated is below the logical size');
            return;
        }
        assert.ok(hole.alloc < hole.bytes, `allocated ${hole.alloc} is below length ${hole.bytes}`);
    });
});

describe('the Windows walker', () => {
    it('agrees with the node walker on the same tree, skips the junction, sees the sparse file small', async (t) => {
        if (!WIN) {
            t.skip('Windows only');
            return;
        }
        const { root, sparse } = tree('cs-tree');
        const cs = walkCs(root, keys);
        assert.ok(!('error' in cs), `walker ran: ${'error' in cs ? cs.error : ''}`);
        if ('error' in cs) {
            return;
        }
        assert.equal(cs.links, 1);
        assert.equal(cs.engine, 'cs');
        assert.ok(!cs.nodes.some((n) => n.path.includes('link-to-big')), 'nothing is walked through the junction');
        assert.equal(cs.nodes.find((n) => n.path === join(root, 'big'))?.bytes, 6 * MB);
        if (sparse) {
            const hole = cs.nodes.find((n) => n.path === join(root, 'sparse'));
            assert.ok(hole === undefined || hole.alloc < hole.bytes / 4, `sparse file: allocated ${hole?.alloc} of ${hole?.bytes}`);
            assert.ok(cs.alloc < cs.logical - 40 * MB, 'the totals count the hole as free space');
        }
        const node = await walkNode(root, keys);
        const names = (w: WalkResult): string[] => w.nodes.map((n) => n.path).filter((p) => !p.endsWith('sparse')).sort();
        assert.deepEqual(names(cs), names(node), 'the same folders are kept');
        // a future modified time reads as now, never later
        assert.ok(cs.nodes.every((n) => n.newest <= Date.now() + 1000));
    });
    it('reports a timeout and does not retry', (t) => {
        if (!WIN) {
            t.skip('Windows only');
            return;
        }
        const r = walkCs(tmp, { keepMin: MB, fileMin: MB, timeoutSec: 0.001 });
        assert.ok('error' in r && /TIMED OUT after/u.test(r.error), JSON.stringify(r).slice(0, 200));
    });
    it('runMap puts a failing drive in the report instead of throwing', async () => {
        const rep = await runMap({ drives: [join(tmp, 'no-such-folder')], depth: 4, min: MB, timeoutSec: 30, engine: 'node' });
        assert.equal(rep.drives.length, 1);
        assert.equal(rootOf('c'), WIN ? 'C:\\' : 'c');
    });
});

describe('the listing', () => {
    const n = (path: string, gb: number, kids: string[] = []): MapNode => ({ path, bytes: gb * GB, alloc: gb * GB, files: 1, newest: 1, kids });
    const w = (nodes: MapNode[]): WalkResult => ({
        root: '/r', engine: 'node', wallSec: 0, peakMB: 0, entries: 0, files: 0, dirs: 0, links: 0, denied: 0, deniedPaths: [], logical: 0, alloc: 0, driveTotal: 0, driveFree: 0, mft: 0, bigFiles: [], nodes
    });
    it('is disjoint and adds up, with a rest row for what the big children leave', () => {
        const rows = listing(w([n('/r', 100, ['/r/a', '/r/b']), n('/r/a', 60, ['/r/a/x', '/r/a/y']), n('/r/b', 2), n('/r/a/x', 30), n('/r/a/y', 10)]), { depth: 4, min: GB });
        assert.equal(rows.reduce((s, r) => s + r.alloc, 0), 100 * GB);
        assert.deepEqual(rows.map((r) => `${r.kind}:${r.path}`).sort(), ['folder:/r/a/x', 'folder:/r/a/y', 'folder:/r/b', 'rest:/r', 'rest:/r/a'].sort());
    });
    it('opens a folder over 20 GB one level beyond the depth, and no further', () => {
        const nodes = [n('/r', 100, ['/r/a']), n('/r/a', 90, ['/r/a/b']), n('/r/a/b', 80, ['/r/a/b/c']), n('/r/a/b/c', 70, ['/r/a/b/c/d']), n('/r/a/b/c/d', 60, ['/r/a/b/c/d/e']), n('/r/a/b/c/d/e', 50)];
        const rows = listing(w(nodes), { depth: 3, min: GB });
        // depth 3 stops at /r/a/b/c (70 GB, over 20): it opens one level, to d; d stays one row
        assert.ok(rows.some((r) => r.path === '/r/a/b/c/d' && r.kind === 'folder'), rows.map((r) => r.path).join());
        assert.ok(!rows.some((r) => r.path === '/r/a/b/c/d/e'));
        const small = listing(w([n('/r', 10, ['/r/a']), n('/r/a', 9, ['/r/a/b']), n('/r/a/b', 8)]), { depth: 1, min: GB });
        assert.ok(small.some((r) => r.path === '/r/a' && r.kind === 'folder') && !small.some((r) => r.path === '/r/a/b'), 'a folder under 20 GB at the limit stays one row');
    });
    it('gives the same id to the same path and different ids to different paths', () => {
        const a = listing(w([n('/r', 5, ['/r/a']), n('/r/a', 4)]), { depth: 4, min: GB });
        const b = listing(w([n('/r', 7, ['/r/a']), n('/r/a', 6)]), { depth: 4, min: GB });
        assert.equal(a[0]?.id, b[0]?.id);
        assert.notEqual(a[0]?.id, rowIdOf('/r/b'));
    });
});
const rowIdOf = (p: string): string => listing({ root: p, engine: 'node', wallSec: 0, peakMB: 0, entries: 0, files: 0, dirs: 0, links: 0, denied: 0, deniedPaths: [], logical: 0, alloc: 0, driveTotal: 0, driveFree: 0, mft: 0, bigFiles: [], nodes: [{ path: p, bytes: 2 * GB, alloc: 2 * GB, files: 1, newest: 1, kids: [] }] }, { depth: 4, min: GB })[0]?.id ?? '';

describe('map rows in the plan', () => {
    it('enter makePlan as owner items picked by their own number, undoable, never forever', async () => {
        const { root } = tree('plan-tree');
        const w = await walkNode(root, keys);
        const d = driveOf(w, { depth: 4, min: MB });
        const items = mapItems(d.rows, ctx0(), { measureParts: false });
        assert.ok(items.length > 0);
        assert.ok(items.every((i) => i.tier === 'owner' && i.method === 'recycle' && i.rule === 'map' && i.keepRepos === true));
        planOf(items, 'cleanup-t');
        const file = join(config, 'makarasty', 'confirm', 'nosid.cleanup-t.json');
        const plan = asRec(parse(readFileSync(file, 'utf8')));
        const listed = asList(plan['items']).map(asRec);
        assert.equal(listed.length, items.length);
        assert.ok(listed.every((i) => i['byName'] === true && i['how'] === 'undo'), 'every map row is byName and undo');
        // "все": a byName row is not covered by it; its own number picks it
        const tr = join(tmp, 'plan-answer.jsonl');
        const answer = (text: string, at: number): void => {
            writeFileSync(tr, `${JSON.stringify({ type: 'user', isSidechain: false, timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } })}\n`);
        };
        const p = makePlan('cleanup-t', items.map((i) => ({ id: i.id, what: i.title, bytes: i.bytes, how: 'undo' as const, byName: true })), { sid: 'S9' });
        answer('все', Date.now() + 1000);
        const all = select('cleanup-t', { sid: 'S9', transcript: tr });
        assert.match(all.out, /nothing chosen|ничего не выбрано|Выбрано 0|Chosen 0/u, `все picks no map row: ${all.out}`);
        answer('1', Date.now() + 2000);
        assert.match(select('cleanup-t', { sid: 'S9', transcript: tr }).out, new RegExp(`GRANTED: ${p.items[0]?.id.replace(/[^\w]/gu, '.')}`, 'u'));
    });
    it('hold the system files, a top folder and a git checkout instead of offering them', () => {
        const repo = join(tmp, 'plan-repo');
        put(join(repo, '.git', 'HEAD'), 10);
        put(join(repo, 'f.bin'), 2 * MB);
        const rows = [{ id: '', kind: 'folder' as const, path: repo, alloc: 2 * MB, bytes: 2 * MB, files: 1, newest: 1 }];
        const items = mapItems(rows.map((r) => ({ ...r, id: handLikeId(r.path) })), ctx0(), { measureParts: false });
        assert.equal(items.length, 0, 'an id that is not the path\'s own is refused');
        const own = listing({ root: repo, engine: 'node', wallSec: 0, peakMB: 0, entries: 0, files: 0, dirs: 0, links: 0, denied: 0, deniedPaths: [], logical: 0, alloc: 0, driveTotal: 0, driveFree: 0, mft: 0, bigFiles: [], nodes: [{ path: repo, bytes: 2 * MB, alloc: 2 * MB, files: 1, newest: 1, kids: [] }] }, { depth: 4, min: MB });
        const held = mapItems(own, ctx0(), { measureParts: false });
        assert.match(held[0]?.blockers[0] ?? '', /git checkout/u);
        const top = listing({ root: home, engine: 'node', wallSec: 0, peakMB: 0, entries: 0, files: 0, dirs: 0, links: 0, denied: 0, deniedPaths: [], logical: 0, alloc: 0, driveTotal: 0, driveFree: 0, mft: 0, bigFiles: [], nodes: [{ path: home, bytes: 2 * MB, alloc: 2 * MB, files: 1, newest: 1, kids: [] }] }, { depth: 4, min: MB });
        assert.match(mapItems(top, ctx0(), { measureParts: false })[0]?.blockers[0] ?? '', /top folder|own data/u);
    });
});
const handLikeId = (p: string): string => `map:wrong-${p.length}`;

describe('trash needs the person\'s numbers', () => {
    const run = (args: string[], env: Record<string, string> = {}): { code: number | null; out: string } => {
        const e: Record<string, string | undefined> = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: config, ...env };
        const r = spawnSync(process.execPath, [MACHINE, ...args], { encoding: 'utf8', env: e, timeout: 120e3 });
        return { code: r.status, out: `${r.stdout}${r.stderr}` };
    };
    const file = (name: string): string => {
        const f = join(tmp, 'hand', name);
        put(f, 4096);
        return f;
    };
    it('refuses inside a Claude session without a session id', () => {
        const f = file('no-sid.bin');
        const r = run(['trash', f], { CLAUDECODE: '1' });
        assert.equal(r.code, 2);
        assert.match(r.out, /missing or empty/u);
        assert.ok(existsSync(f), 'the file stays');
    });
    it('refuses with a session id and no grant, and the file stays', () => {
        const f = file('no-grant.bin');
        const r = run(['trash', f], { CLAUDE_CODE_SESSION_ID: 'S1', CLAUDECODE: '1' });
        assert.equal(r.code, 2);
        assert.match(r.out, /not confirmed by the person/u);
        assert.ok(existsSync(f), 'the file stays');
        // a grant for another path does not pass this one
        const other = file('other.bin');
        makePlan('cleanup-hand', [{ id: handId(other), what: other, bytes: 4096, how: 'undo', byName: true }], { sid: 'S1' });
        const tr = join(tmp, 'other-answer.jsonl');
        writeFileSync(tr, `${JSON.stringify({ type: 'user', isSidechain: false, timestamp: new Date(Date.now() + 1000).toISOString(), message: { role: 'user', content: '1' } })}\n`);
        assert.match(select('cleanup-hand', { sid: 'S1', transcript: tr }).out, /GRANTED/u);
        const r2 = run(['trash', f], { CLAUDE_CODE_SESSION_ID: 'S1', CLAUDECODE: '1' });
        assert.equal(r2.code, 2);
        assert.ok(existsSync(f) && existsSync(other));
    });
    it('moves a path the person picked from the offer, once, and restore puts it back', () => {
        const f = file('granted.bin');
        const sid = { CLAUDE_CODE_SESSION_ID: 'S2', CLAUDECODE: '1' };
        const offer = run(['offer', f], sid);
        assert.equal(offer.code, 0, offer.out);
        assert.match(offer.out, /1\./u);
        // the plan is written for session S2; the person answers "1" after it
        const tr = join(tmp, 'granted-answer.jsonl');
        const saveSid = process.env['CLAUDE_CODE_SESSION_ID'];
        process.env['CLAUDE_CODE_SESSION_ID'] = 'S2';
        writeFileSync(tr, `${JSON.stringify({ type: 'user', isSidechain: false, timestamp: new Date(Date.now() + 60e3).toISOString(), message: { role: 'user', content: '1' } })}\n`);
        const sel = select('cleanup-hand', { transcript: tr, now: Date.now() + 61e3 });
        if (saveSid === undefined) {
            delete process.env['CLAUDE_CODE_SESSION_ID'];
        } else {
            process.env['CLAUDE_CODE_SESSION_ID'] = saveSid;
        }
        assert.match(sel.out, /GRANTED: hand:/u, sel.out);
        const t = run(['trash', f], sid);
        assert.equal(t.code, 0, t.out);
        assert.match(t.out, /trashed/u);
        assert.ok(!existsSync(f), 'the file is in the trash');
        const again = run(['trash', f], sid);
        assert.equal(again.code, 2, 'a grant is used once');
        const stamp = /restore (\d{8}T\d{6}Z)/u.exec(t.out)?.[1];
        assert.ok(stamp !== undefined, t.out);
        const back = run(['restore', stamp ?? '']);
        assert.equal(back.code, 0, back.out);
        assert.ok(existsSync(f), 'restore puts it back');
    });
});

describe('what is never offered or moved', () => {
    const none = { sessions: [], procs: [] };
    const touch = (f: string): string => {
        put(f, 1024);
        return f;
    };
    it('holds every config dir\'s chats, plugins and makarasty state, and the folders above them', () => {
        const other = join(home, '.claude-other');
        const probes = [
            join(config, 'projects', 'C--Users-x-proj'),
            join(config, 'projects'),
            config,
            join(config, 'makarasty', 'confirm'),
            join(config, 'makarasty', 'trash', 'cleanup', '20261101T000000Z'),
            join(config, 'plugins', 'cache'),
            // another config dir than the current one: its trash and transcripts too
            join(other, 'makarasty', 'trash', 'cleanup', '20261101T000000Z', 'C', 'f.bin'),
            join(other, 'projects', 'p', 's.jsonl'),
            // the default ~/.claude, whatever CLAUDE_CONFIG_DIR says
            join(home, '.claude', 'projects', 'p'),
            join(home, '.claude', 'makarasty', 'trash')
        ];
        for (const p of probes) {
            mkdirSync(p, { recursive: true });
            assert.match(refusal(p, none) ?? '', /own data/u, `held as Claude's data: ${p}`);
        }
        assert.equal(refusal(touch(join(tmp, 'free', 'a.bin')), none), null, 'a path outside them is not held');
    });
    it('holds a .git folder, a file inside it, anything inside a checkout, and a worktree', () => {
        const repo = join(tmp, 'g', 'repo');
        touch(join(repo, '.git', 'objects', 'pack', 'pack-1.pack'));
        touch(join(repo, 'src', 'big.bin'));
        const wt = join(tmp, 'g', 'wt');
        touch(join(wt, '.git'));
        touch(join(wt, 'x.bin'));
        for (const p of [join(repo, '.git'), join(repo, '.git', 'objects', 'pack', 'pack-1.pack'), join(repo, 'src'), join(repo, 'src', 'big.bin'), repo, join(wt, 'x.bin'), join(wt, '.git')]) {
            assert.match(refusal(p, none) ?? '', /git checkout|\.git|prune/u, `held: ${p}`);
        }
        assert.equal(refusal(touch(join(tmp, 'g', 'plain', 'a.bin')), none), null);
    });
    it('is the same rule for trash by hand: Windows, Claude\'s data and a .git file are kept', () => {
        const fakeWin = join(tmp, 'fakewin');
        const prevRoot = process.env['SystemRoot'];
        process.env['SystemRoot'] = fakeWin;
        try {
            const w = touch(join(fakeWin, 'WinSxS', 'x.bin'));
            const c = touch(join(config, 'makarasty', 'confirm', 'S1.cleanup.json'));
            const g = touch(join(tmp, 'g2', 'repo', '.git', 'config'));
            const rows = trashPaths([w, c, g], ctx0(), '20261201T000001Z');
            assert.equal(rows.length, 3);
            for (const r of rows) {
                assert.ok(r.why !== undefined && r.done === undefined, `kept: ${r.path} (${r.why})`);
                assert.ok(existsSync(r.path), 'the file stays');
            }
            assert.match(rows[0]?.why ?? '', /Windows/u);
            assert.match(rows[1]?.why ?? '', /own data/u);
        } finally {
            if (prevRoot === undefined) {
                delete process.env['SystemRoot'];
            } else {
                process.env['SystemRoot'] = prevRoot;
            }
        }
    });
    it('the trash command with no session id and no terminal on stdin (env -u ...) is refused, and the files stay', () => {
        const c = touch(join(config, 'makarasty', 'confirm', 'T1.cleanup.json'));
        const e: Record<string, string | undefined> = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: config };
        delete e['CLAUDE_CODE_SESSION_ID'];
        delete e['CLAUDECODE'];
        delete e['CLAUDE_CODE_ENTRYPOINT'];
        const r = spawnSync(process.execPath, [MACHINE, 'trash', c], { encoding: 'utf8', env: e, timeout: 120e3 });
        assert.equal(r.status, 2, `${r.stdout}${r.stderr}`);
        assert.match(`${r.stdout}${r.stderr}`, /no terminal on stdin/u);
        assert.ok(existsSync(c));
    });
});

describe('the Windows walker is not a single point of failure', () => {
    it('a walker that cannot run falls back to the node walker and says so; a timeout does not fall back', async () => {
        const { root } = tree('fallback-tree');
        const failing = (): { error: string } => ({ error: 'the walker failed (powershell exit 1): execution policy' });
        const rep = await runMap({ drives: [root], depth: 4, min: MB, timeoutSec: 60, engine: 'auto', csWalker: failing });
        const d = rep.drives[0];
        assert.ok(d !== undefined && d.error === undefined, 'rows came back');
        assert.equal(d.engine, 'node');
        assert.match(d.note ?? '', /Windows walker failed.*execution policy.*Node walker/u);
        assert.ok(d.rows.length > 0);
        assert.match(format(rep).join('\n'), /NOTE: the Windows walker failed/u);
        const timed = await runMap({ drives: [root], depth: 4, min: MB, timeoutSec: 60, engine: 'auto', csWalker: () => ({ error: 'TIMED OUT after 60 s' }) });
        assert.match(timed.drives[0]?.error ?? '', /TIMED OUT/u);
        const forced = await runMap({ drives: [root], depth: 4, min: MB, timeoutSec: 60, engine: 'cs', csWalker: failing });
        assert.match(forced.drives[0]?.error ?? '', /execution policy/u, 'an explicit --engine cs does not fall back');
    });
    it('runs walk.ps1 under a Restricted execution policy', (t) => {
        if (!WIN) {
            t.skip('Windows only');
            return;
        }
        const { root } = tree('policy-tree');
        const prevPolicy = process.env['PSExecutionPolicyPreference'];
        process.env['PSExecutionPolicyPreference'] = 'Restricted';
        try {
            const w = walkCs(root, keys);
            assert.ok(!('error' in w), `walker ran under Restricted: ${'error' in w ? w.error : ''}`);
        } finally {
            if (prevPolicy === undefined) {
                delete process.env['PSExecutionPolicyPreference'];
            } else {
                process.env['PSExecutionPolicyPreference'] = prevPolicy;
            }
        }
    });
    it('gives a drive 180 seconds by default', () => {
        assert.equal(DEFAULT_TIMEOUT_SEC, 180);
        const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'machine.mts'), 'utf8');
        assert.ok(src.includes('DEFAULT_TIMEOUT_SEC'), 'machine.mts uses it for --timeout');
    });
});
