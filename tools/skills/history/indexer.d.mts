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
    ms: number;
}
/** True while a live indexer holds the lock (a dead or very old one does not count). */
export declare function lockHeld(): boolean;
/**
 * One indexer at a time: a second chat finds the lock and searches the index as it is. Only the owner removes a live lock
 * (release checks the token). A lock left by a dead or very old process is removed by one breaker at a time, under its own
 * exclusive file, and only after reading it again under that file, so a lock another process has just made is never removed.
 */
export declare function takeLock(): (() => void) | undefined;
export declare function update(store: Store, adapters: Adapter[], opts: UpdateOpts): UpdateResult;
