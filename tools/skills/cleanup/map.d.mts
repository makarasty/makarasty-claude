/** Seconds a drive may take before its walker is stopped and the drive reported as timed out (a whole C: took 44 s under load). */
export declare const DEFAULT_TIMEOUT_SEC = 180;
/** A folder smaller than this is not kept in the tree. */
export declare const KEEP_MIN: number;
/** A listed folder bigger than this is opened one level further than --depth. */
export declare const EXPAND_ABOVE: number;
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
    params: {
        depth: number;
        min: number;
        engine: string;
    };
    drives: DriveMap[];
}
/** The id of a map row: the folder's name for the person, a hash of its whole path so it never moves to another path. */
export declare const rowId: (path: string, kind?: MapRow['kind']) => string;
/** The Windows walker: walk.ps1 + Walk.cs in a child PowerShell, killed at timeoutSec (not retried). */
export declare function walkCs(root: string, o: {
    keepMin: number;
    fileMin: number;
    timeoutSec: number;
}): WalkResult | {
    error: string;
};
/** The fallback walker: Node's readdir with a bounded fan-out (a FIFO read by a head index; Array.shift on a queue of millions is O(n)). */
export declare function walkNode(root: string, o: {
    keepMin: number;
    fileMin: number;
    timeoutSec: number;
    concurrency?: number;
}): Promise<WalkResult>;
/** The disjoint rows of a walk: a folder with no big child is a row; a folder with big children lists them and, when
 * its own files and small folders are big enough, one rest row. A folder at the depth limit stays one row, unless it
 * is over EXPAND_ABOVE: then it is opened one level further. */
export declare function listing(w: WalkResult, o: {
    depth: number;
    min: number;
    expandAbove?: number;
}): MapRow[];
/** A walk cut into the drive's rows, the top files, the unread folders and the reconciliation with the drive's used space. */
export declare function driveOf(w: WalkResult, o: {
    depth: number;
    min: number;
    cover?: ((path: string) => string | undefined) | undefined;
}): DriveMap;
/** The fixed local drives. Windows: asked of .NET (a dead mapped network drive is not listed). Elsewhere: the root. */
export declare function localDrives(): string[];
/** `C`, `C:` and `C:\` are the drive C; anything else is a folder, as given. */
export declare function rootOf(d: string): string;
export declare function runMap(o: MapOpts): Promise<MapReport>;
export declare const mapFile: () => string;
export declare function saveMap(rep: MapReport, file: string): void;
/** Every row (folders, rests, files) of a saved map; [] when the file is missing or does not parse. */
export declare function loadRows(file?: string): MapRow[];
export declare function format(rep: MapReport): string[];
/** The map of this run as a size parser's input: `1GB`, `500MB`, `2G`, `0.5T`; a bare number is GB. */
export declare function parseSize(s: string): number | null;
