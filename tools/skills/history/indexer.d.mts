import { type Store } from './store.mts';
import type { Adapter } from './types.mts';
export interface UpdateOpts {
    /** Earliest file mtime to read (0 = every file). */
    sinceMs: number;
    /** Stop starting new work after this many ms; the index stays valid and the next run continues. */
    budgetMs: number;
    /** Limit to these agents; all when empty. */
    agents?: string[];
}
export interface UpdateResult {
    locked: boolean;
    filesSeen: number;
    filesPending: number;
    rowsAdded: number;
    filesReset: number;
    filesDropped: number;
    /** This run was reading the index again because its version was old. */
    rebuilding: boolean;
    ms: number;
}
/** True while a live indexer holds the lock (a dead or very old one does not count). */
export declare function lockHeld(): boolean;
/** One indexer at a time: a second chat finds the lock and searches the index as it is. */
export declare function takeLock(): (() => void) | undefined;
/** True when the index was written by older adapters and still has to be read again (an empty one is just stamped). */
export declare function needsRebuild(store: Store): boolean;
export declare function update(store: Store, adapters: Adapter[], opts: UpdateOpts): UpdateResult;
