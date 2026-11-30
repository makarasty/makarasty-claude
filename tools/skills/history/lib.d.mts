import { type UpdateResult } from './indexer.mts';
import { Store } from './store.mts';
export declare const DEFAULT_BUDGET_MS = 3000;
/** An index older than this, or one that never covered the asked window, is brought up to date before answering. */
export declare const STALE_MS: number;
export interface Fresh {
    store: Store;
    res?: UpdateResult;
    note: string;
}
/**
 * Opens the index for a read. A recent index that covers `sinceMs` answers at once and a detached update refreshes
 * it for the next caller (one at a time, the lock decides). Only a missing, old (over STALE_MS) or too narrow index
 * is updated first, inside `budgetMs`. `note` says when the answer came from an index that is behind.
 */
export declare function openFresh(sinceMs: number, budgetMs?: number, agents?: string[]): Fresh;
