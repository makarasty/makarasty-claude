// map.mjs - the size map behind `machine.mjs map`: one read-only walk of every folder of a drive, so what takes the space is
// found by looking at the disk, not by asking a catalog of known places. READ ONLY: nothing here changes a file.
//
// The walk is Walk.cs (Windows PowerShell 5.1 compiles it through walk.ps1: a whole C: of 4.25M entries in about 16 s) or,
// where there is no PowerShell, a Node walker. Both return the same tree: every folder holding at least KEEP_MIN bytes with
// its big children, the biggest files, the folders it could not read, and the drive's own numbers. Links (junctions,
// symlinks) are counted and never followed, so nothing is counted twice. This file cuts the listing from that tree.
//
// A row is a folder (or a file) with no big child of its own, or a folder's remainder ("rest": its own files and small
// folders). The rows are disjoint: their sizes add up to the walked total. Sizes are bytes on disk.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asList, asRec, num, parse, str, strList } from '../lib/json.mjs';
import { GB, MB, WIN, day, gb, hash, norm, state } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Seconds a drive may take before its walker is stopped and the drive reported as timed out (a whole C: took 44 s under load). */
export const DEFAULT_TIMEOUT_SEC = 180;
/** A folder smaller than this is not kept in the tree. */
export const KEEP_MIN = 256 * MB;
/** A listed folder bigger than this is opened one level further than --depth. */
export const EXPAND_ABOVE = 20 * GB;

export interface MapNode {
    path: string;
    bytes: number;
    alloc: number;
    files: number;
    /** ms since the epoch; the newest modified time of a file inside; never later than the walk */
    newest: number;
    kids: string[];
}
export interface BigFile {
    path: string;
    bytes: number;
    alloc: number;
    mtime: number;
}
/** What a walker returns for one root. */
export interface WalkResult {
    root: string;
    engine: 'cs' | 'node';
    wallSec: number;
    peakMB: number;
    entries: number;
    files: number;
    dirs: number;
    links: number;
    denied: number;
    deniedPaths: string[];
    logical: number;
    alloc: number;
    driveTotal: number;
    driveFree: number;
    mft: number;
    nodes: MapNode[];
    bigFiles: BigFile[];
    /** the walk was cut short (the node walker's time limit): the sizes are lower bounds */
    partial?: boolean;
}
export interface MapRow {
    /** map:<name>-<hash of the real path>; the same id for the same path, whatever the size */
    id: string;
    kind: 'folder' | 'rest' | 'file';
    /** a folder's or file's path; for a rest row the folder whose own files and small folders it stands for */
    path: string;
    alloc: number;
    bytes: number;
    files: number;
    newest: number;
    /** the id of a catalog rule that already names this place */
    covered?: string;
}
export interface Gap {
    used: number;
    walked: number;
    mft: number;
    unread: number;
}
export interface DriveMap {
    root: string;
    engine: string;
    wallSec: number;
    peakMB: number;
    entries: number;
    links: number;
    denied: number;
    deniedPaths: string[];
    alloc: number;
    driveTotal: number;
    driveFree: number;
    gap: Gap | null;
    rows: MapRow[];
    files: MapRow[];
    /** what stopped this drive: the time limit or the walker's own failure; no rows then (or a lower bound, when partial) */
    error?: string;
    partial?: boolean;
    /** said beside the drive's line: the walker that ran instead of the default one, and why */
    note?: string;
}
export interface MapOpts {
    drives: string[];
    /** how deep the listing goes below a root before a folder is one row */
    depth: number;
    /** the smallest folder or file that gets a row, in bytes */
    min: number;
    /** per drive; the PowerShell walker is killed at this, the node walker stops at it */
    timeoutSec: number;
    engine: 'auto' | 'cs' | 'node';
    /** which catalog rule, if any, already covers this path */
    cover?: (path: string) => string | undefined;
    /** the Windows walker; a test puts a failing one here */
    csWalker?: typeof walkCs;
}
export interface MapReport {
    at: number;
    params: { depth: number; min: number; engine: string };
    drives: DriveMap[];
}

// ---- ids ------------------------------------------------------------------------------------------------------

const slugOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 24);
/** The id of a map row: the folder's name for the person, a hash of its whole path so it never moves to another path. */
export const rowId = (path: string, kind: MapRow['kind'] = 'folder'): string => {
    const name = slugOf(basename(path) === '' ? path : basename(path));
    return `map:${kind === 'rest' ? 'rest-' : ''}${name === '' ? 'root' : name}-${hash(norm(path) + (kind === 'rest' ? '|rest' : ''))}`;
};

// ---- the walkers ------------------------------------------------------------------------------------------------

const isRootPath = (root: string): boolean => (WIN ? /^[A-Za-z]:[\\/]?$/u.test(root) : root === '/');

function toWalk(raw: unknown, engine: 'cs' | 'node'): WalkResult {
    const r = asRec(raw);
    return {
        root: str(r['root']),
        engine,
        wallSec: num(r['wallSec']),
        peakMB: num(r['peakWSMB']),
        entries: num(r['entries']),
        files: num(r['files']),
        dirs: num(r['dirs']),
        links: num(r['links']),
        denied: num(r['denied']),
        deniedPaths: strList(r['deniedPaths']),
        logical: num(r['logical']),
        alloc: num(r['alloc']),
        driveTotal: num(r['driveTotal']),
        driveFree: num(r['driveFree']),
        mft: num(r['mft']),
        nodes: asList(r['nodes']).map((x): MapNode => {
            const n = asRec(x);
            return { path: str(n['path']), bytes: num(n['bytes']), alloc: num(n['alloc']), files: num(n['files']), newest: num(n['newest']), kids: strList(n['kids']) };
        }),
        bigFiles: asList(r['bigFiles']).map((x): BigFile => {
            const f = asRec(x);
            return { path: str(f['path']), bytes: num(f['bytes']), alloc: num(f['alloc']), mtime: num(f['mtime']) };
        })
    };
}

/** The Windows walker: walk.ps1 + Walk.cs in a child PowerShell, killed at timeoutSec (not retried). */
export function walkCs(root: string, o: { keepMin: number; fileMin: number; timeoutSec: number }): WalkResult | { error: string } {
    const dir = mkdtempSync(join(tmpdir(), 'cleanup-map-'));
    const out = join(dir, 'walk.json');
    try {
        const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'walk.ps1'), '-Root', root, '-Out', out,
            '-KeepMB', String(Math.floor(o.keepMin / MB)), '-FileMB', String(Math.floor(o.fileMin / MB))], { encoding: 'utf8', timeout: o.timeoutSec * 1000, maxBuffer: 16 << 20, windowsHide: true });
        if (r.error !== undefined) {
            const timedOut = 'code' in r.error && r.error.code === 'ETIMEDOUT';
            return { error: timedOut ? `TIMED OUT after ${o.timeoutSec} s (killed, not retried); use --drives with a folder, or --timeout` : `could not start powershell: ${r.error.message}` };
        }
        if (r.status !== 0 || !existsSync(out)) {
            const why = `${r.stderr}${r.stdout}`.trim().split('\n')[0] ?? '';
            return { error: `the walker failed (powershell exit ${r.status}): ${why.slice(0, 200)}` };
        }
        const j: unknown = parse(readFileSync(out, 'utf8'));
        return j === undefined ? { error: 'the walker wrote no JSON' } : toWalk(j, 'cs');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** The fallback walker: Node's readdir with a bounded fan-out (a FIFO read by a head index; Array.shift on a queue of millions is O(n)). */
export async function walkNode(root: string, o: { keepMin: number; fileMin: number; timeoutSec: number; concurrency?: number }): Promise<WalkResult> {
    const t0 = Date.now();
    const deadline = t0 + o.timeoutSec * 1000;
    const limit = o.concurrency ?? 16;
    let free = limit;
    let waiters: (() => void)[] = [];
    let head = 0;
    const acquire = async (): Promise<void> => {
        if (free > 0) {
            free--;
            return;
        }
        await new Promise<void>((resolve) => {
            waiters.push(resolve);
        });
    };
    const release = (): void => {
        const w = waiters[head];
        if (w === undefined) {
            free++;
            return;
        }
        waiters[head++] = () => undefined;
        if (head > 1e5) {
            waiters = waiters.slice(head);
            head = 0;
        }
        w();
    };
    const gated = async <T,>(fn: () => Promise<T>): Promise<T> => {
        await acquire();
        try {
            return await fn();
        } finally {
            release();
        }
    };
    const now = Date.now();
    const tot = { entries: 0, denied: 0, links: 0, files: 0, dirs: 0, logical: 0, alloc: 0 };
    const deniedPaths: string[] = [];
    const nodes: MapNode[] = [];
    let bigFiles: BigFile[] = [];
    let partial = false;
    const deny = (p: string): void => {
        tot.denied++;
        if (deniedPaths.length < 200) {
            deniedPaths.push(p);
        }
    };
    const walk = async (dir: string, depth: number): Promise<MapNode> => {
        const me: MapNode = { path: dir, bytes: 0, alloc: 0, files: 0, newest: 0, kids: [] };
        if (Date.now() > deadline) {
            partial = true;
            return me;
        }
        let ents;
        try {
            ents = await gated(() => readdir(dir, { withFileTypes: true }));
        } catch {
            deny(dir);
            return me;
        }
        const subs: Promise<MapNode>[] = [];
        await Promise.all(ents.map(async (e) => {
            tot.entries++;
            if (e.isSymbolicLink()) {
                tot.links++;
                return;
            }
            const p = join(dir, e.name);
            if (e.isDirectory()) {
                tot.dirs++;
                subs.push(walk(p, depth + 1));
                return;
            }
            try {
                const st = await gated(() => lstat(p));
                // a file with blocks: what the disk holds (a sparse file less than its length); a file system without them: its length
                const a = st.blocks > 0 ? st.blocks * 512 : st.size;
                me.bytes += st.size;
                me.alloc += a;
                me.files++;
                me.newest = Math.max(me.newest, Math.min(st.mtimeMs, now));
                tot.files++;
                tot.logical += st.size;
                tot.alloc += a;
                if (a >= o.fileMin) {
                    bigFiles.push({ path: p, bytes: st.size, alloc: a, mtime: Math.min(st.mtimeMs, now) });
                    if (bigFiles.length > 400) {
                        bigFiles = bigFiles.sort((x, y) => y.alloc - x.alloc).slice(0, 200);
                    }
                }
            } catch {
                deny(p);
            }
        }));
        for (const r of await Promise.all(subs)) {
            me.bytes += r.bytes;
            me.alloc += r.alloc;
            me.files += r.files;
            me.newest = Math.max(me.newest, r.newest);
            if (r.alloc >= o.keepMin) {
                me.kids.push(r.path);
            }
        }
        if (me.alloc >= o.keepMin || depth === 0) {
            nodes.push(me);
        }
        return me;
    };
    await walk(root, 0);
    let driveTotal = 0;
    let driveFree = 0;
    if (isRootPath(root)) {
        try {
            const s = statfsSync(root);
            driveTotal = s.blocks * s.bsize;
            driveFree = s.bavail * s.bsize;
        } catch {
            // no numbers for this volume: the gap line is left out
        }
    }
    const res: WalkResult = {
        root, engine: 'node', wallSec: (Date.now() - t0) / 1000, peakMB: Math.round(process.resourceUsage().maxRSS / 1024), ...tot,
        deniedPaths, driveTotal, driveFree, mft: 0, nodes, bigFiles: bigFiles.sort((x, y) => y.alloc - x.alloc).slice(0, 200)
    };
    if (partial) {
        res.partial = true;
    }
    return res;
}

// ---- the listing ------------------------------------------------------------------------------------------------

/** The disjoint rows of a walk: a folder with no big child is a row; a folder with big children lists them and, when
 * its own files and small folders are big enough, one rest row. A folder at the depth limit stays one row, unless it
 * is over EXPAND_ABOVE: then it is opened one level further. */
export function listing(w: WalkResult, o: { depth: number; min: number; expandAbove?: number }): MapRow[] {
    const by = new Map(w.nodes.map((n) => [n.path, n]));
    const top = by.get(w.root);
    const rows: MapRow[] = [];
    if (top === undefined || top.alloc < o.min) {
        return rows;
    }
    const expandAbove = o.expandAbove ?? EXPAND_ABOVE;
    const row = (n: MapNode, kind: MapRow['kind'], alloc: number, bytes: number, files: number, newest: number): MapRow => ({ id: rowId(n.path, kind), kind, path: n.path, alloc, bytes, files, newest });
    const emit = (n: MapNode, depth: number, expanded: boolean): void => {
        const kids = n.kids.map((k) => by.get(k)).filter((k): k is MapNode => k !== undefined && k.alloc >= o.min);
        const atLimit = depth >= o.depth;
        const opens = atLimit && !expanded && n.alloc > expandAbove && kids.length > 0;
        if (kids.length === 0 || (atLimit && !opens)) {
            rows.push(row(n, 'folder', n.alloc, n.bytes, n.files, n.newest));
            return;
        }
        let rest = n.alloc;
        let restBytes = n.bytes;
        for (const k of kids) {
            emit(k, depth + 1, atLimit);
            rest -= k.alloc;
            restBytes -= k.bytes;
        }
        if (rest >= o.min) {
            rows.push(row(n, 'rest', rest, restBytes, 0, 0));
        }
    };
    emit(top, 0, false);
    return rows.sort((a, b) => b.alloc - a.alloc);
}

function gapOf(w: WalkResult): Gap | null {
    if (w.driveTotal <= 0) {
        return null;
    }
    const used = w.driveTotal - w.driveFree;
    return { used, walked: w.alloc, mft: w.mft, unread: used - w.alloc - w.mft };
}

/** A walk cut into the drive's rows, the top files, the unread folders and the reconciliation with the drive's used space. */
export function driveOf(w: WalkResult, o: { depth: number; min: number; cover?: ((path: string) => string | undefined) | undefined }): DriveMap {
    const mark = <T extends MapRow>(r: T): T => {
        const c = o.cover?.(r.path);
        return c === undefined || r.kind === 'rest' ? r : { ...r, covered: c };
    };
    const rows = listing(w, o).map(mark);
    const files = w.bigFiles.filter((f) => f.alloc >= o.min).sort((a, b) => b.alloc - a.alloc).slice(0, 30)
        .map((f): MapRow => mark({ id: rowId(f.path, 'file'), kind: 'file', path: f.path, alloc: f.alloc, bytes: f.bytes, files: 1, newest: f.mtime }));
    const d: DriveMap = {
        root: w.root, engine: w.engine, wallSec: w.wallSec, peakMB: w.peakMB, entries: w.entries, links: w.links, denied: w.denied, deniedPaths: w.deniedPaths,
        alloc: w.alloc, driveTotal: w.driveTotal, driveFree: w.driveFree, gap: gapOf(w), rows, files
    };
    if (w.partial === true) {
        d.partial = true;
    }
    return d;
}

// ---- running it -------------------------------------------------------------------------------------------------

/** The fixed local drives. Windows: asked of .NET (a dead mapped network drive is not listed). Elsewhere: the root. */
export function localDrives(): string[] {
    if (!WIN) {
        return ['/'];
    }
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', "[IO.DriveInfo]::GetDrives() | ? { $_.DriveType -eq 'Fixed' -and $_.IsReady } | % { $_.Name }"], { encoding: 'utf8', timeout: 20e3 });
    const list = r.stdout.split(/\r?\n/u).map((l) => l.trim()).filter((l) => /^[A-Za-z]:\\$/u.test(l));
    return list.length > 0 ? list : ['C:\\'];
}

/** `C`, `C:` and `C:\` are the drive C; anything else is a folder, as given. */
export function rootOf(d: string): string {
    if (WIN && /^[A-Za-z]:?\\?$/u.test(d)) {
        return `${d.slice(0, 1).toUpperCase()}:\\`;
    }
    return d;
}

export async function runMap(o: MapOpts): Promise<MapReport> {
    const keepMin = Math.min(o.min, KEEP_MIN);
    const drives: DriveMap[] = [];
    for (const drive of o.drives.map(rootOf)) {
        const args = { keepMin, fileMin: o.min, timeoutSec: o.timeoutSec };
        let walked: WalkResult | { error: string };
        const useCs = o.engine === 'cs' || (o.engine === 'auto' && WIN);
        let note: string | undefined;
        if (useCs) {
            walked = (o.csWalker ?? walkCs)(drive, args);
            // a walker that could not run (policy, no PowerShell, compile failure) is not a reason to show no rows; a timeout is, since the node walker is slower
            if ('error' in walked && o.engine === 'auto' && !walked.error.startsWith('TIMED OUT')) {
                note = `the Windows walker failed (${walked.error}); this is the Node walker, which reads sizes without sparse or compressed files accounted`;
                walked = await walkNode(drive, args);
            }
        } else {
            walked = await walkNode(drive, args);
        }
        if ('error' in walked) {
            drives.push({ root: drive, engine: useCs ? 'cs' : 'node', wallSec: 0, peakMB: 0, entries: 0, links: 0, denied: 0, deniedPaths: [], alloc: 0, driveTotal: 0, driveFree: 0, gap: null, rows: [], files: [], error: walked.error });
            continue;
        }
        const d = driveOf(walked, { depth: o.depth, min: o.min, cover: o.cover });
        if (note !== undefined) {
            d.note = note;
        }
        drives.push(d);
    }
    return { at: Date.now(), params: { depth: o.depth, min: o.min, engine: o.engine }, drives };
}

// ---- the file the other commands read ------------------------------------------------------------------------------

export const mapFile = (): string => join(state(), 'cleanup-map.json');

export function saveMap(rep: MapReport, file: string): void {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(rep, null, 1));
    renameSync(tmp, file);
}

/** Every row (folders, rests, files) of a saved map; [] when the file is missing or does not parse. */
export function loadRows(file = mapFile()): MapRow[] {
    let text = '';
    try {
        text = readFileSync(file, 'utf8');
    } catch {
        return [];
    }
    const j = asRec(parse(text));
    return asList(j['drives']).flatMap((d) => [...asList(asRec(d)['rows']), ...asList(asRec(d)['files'])]).map((x): MapRow => {
        const r = asRec(x);
        const k = r['kind'];
        const kind: MapRow['kind'] = k === 'rest' || k === 'file' ? k : 'folder';
        const row: MapRow = { id: str(r['id']), kind, path: str(r['path']), alloc: num(r['alloc']), bytes: num(r['bytes']), files: num(r['files']), newest: num(r['newest']) };
        if (typeof r['covered'] === 'string') {
            row.covered = r['covered'];
        }
        return row;
    });
}

// ---- the text ----------------------------------------------------------------------------------------------------

const count = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const rowLine = (r: MapRow, w: number): string => {
    const name = r.kind === 'rest' ? `${r.path}  (rest: its own files and small folders)` : r.path;
    const files = r.kind === 'rest' ? '' : String(r.files);
    const newest = r.newest > 0 ? day(r.newest) : '';
    return `  ${gb(r.alloc).padStart(9)}  ${newest.padEnd(10)}  ${files.padStart(8)}  ${r.id.padEnd(w)}  ${name}${r.covered === undefined ? '' : `   [catalog rule: ${r.covered}]`}`;
};

export function format(rep: MapReport): string[] {
    const L: string[] = [];
    for (const d of rep.drives) {
        if (d.error !== undefined) {
            L.push(`map ${d.root}: ${d.error}`);
            continue;
        }
        const used = d.driveTotal > 0 ? `; used ${gb(d.driveTotal - d.driveFree)} of ${gb(d.driveTotal)} (${Math.round(100 - (100 * d.driveFree) / d.driveTotal)}% full)` : '';
        L.push(`map ${d.root}: ${count(d.entries)} entries in ${d.wallSec.toFixed(1)} s (${d.engine} walker, ${d.peakMB} MB)${used}; ${d.links} links skipped${d.partial === true ? '; TIME LIMIT HIT: sizes are lower bounds' : ''}`);
        if (d.note !== undefined) {
            L.push(`NOTE: ${d.note}`);
        }
        const w = Math.max(...[...d.rows, ...d.files].map((r) => r.id.length), 4);
        L.push(`folders from ${gb(rep.params.min)} (disjoint: they add up to the walked size)`, `  ${'size'.padStart(9)}  ${'newest'.padEnd(10)}  ${'files'.padStart(8)}  ${'id'.padEnd(w)}  path`, ...d.rows.map((r) => rowLine(r, w)));
        if (d.files.length > 0) {
            L.push('', `files from ${gb(rep.params.min)} (top ${d.files.length}; each is also inside a folder row above)`, ...d.files.map((r) => rowLine(r, w)));
        }
        if (d.denied > 0) {
            L.push('', `not read (no access): ${d.denied} folders, e.g. ${d.deniedPaths.slice(0, 6).join('; ')}${d.deniedPaths.length > 6 ? '; ...' : ''}`);
        }
        if (d.gap !== null) {
            const g = d.gap;
            L.push('', `used ${gb(g.used)} = walked ${gb(g.walked)} + $MFT ${gb(g.mft)} + not accounted ${gb(g.unread)} (unread folders, System Volume Information and shadow copies, cluster slack, files created during the walk)`);
        }
        L.push('');
    }
    return L;
}

/** The map of this run as a size parser's input: `1GB`, `500MB`, `2G`, `0.5T`; a bare number is GB. */
export function parseSize(s: string): number | null {
    const m = /^(\d+(?:\.\d+)?)\s*(b|k|kb|m|mb|g|gb|t|tb)?$/iu.exec(s.trim());
    if (m?.[1] === undefined) {
        return null;
    }
    const unit = (m[2] ?? 'g').toLowerCase().replace(/b$/u, '') || 'b';
    const mult: Record<string, number> = { b: 1, k: 1024, m: MB, g: GB, t: GB * 1024 };
    return Math.round(Number(m[1]) * (mult[unit] ?? GB));
}
