// What other skills import to read the index: open it, bring it up to date inside a time budget, say how stale it is.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allAdapters } from './adapters/index.mjs';
import { lockHeld, needsRebuild, update } from './indexer.mjs';
import { Store } from './store.mjs';
import { envFlag, num, stamp } from './util.mjs';
export const DEFAULT_BUDGET_MS = 3000;
/** An index older than this, or one that never covered the asked window, is brought up to date before answering. */
export const STALE_MS = 10 * 60e3;
/** Within this age the index is current enough that no update is started at all. */
const FRESH_MS = 30e3;
/**
 * Opens the index for a read. A recent index that covers `sinceMs` answers at once and a detached update refreshes
 * it for the next caller (one at a time, the lock decides). Only a missing, old (over STALE_MS) or too narrow index
 * is updated first, inside `budgetMs`. `note` says when the answer came from an index that is behind.
 */
export function openFresh(sinceMs, budgetMs = DEFAULT_BUDGET_MS, agents = []) {
    const store = new Store();
    if (envFlag('HISTORY_NO_UPDATE'))
        return { store, note: '' };
    // Written by older adapters: the rows it has still answer, a detached update reads everything again, no search waits for it.
    if (needsRebuild(store)) {
        startBackgroundUpdate(sinceMs);
        return { store, note: 'индекс перестраивается (новый формат), результаты неполные: повторите поиск через минуту' };
    }
    const now = Date.now();
    const at = num(Number(store.getMeta('updated_ms'))) ?? 0;
    const coveredRaw = store.getMeta('covered_since_ms');
    const covered = coveredRaw === undefined ? undefined : Number(coveredRaw);
    const age = now - at;
    if (at > 0 && age <= STALE_MS && covered !== undefined && covered <= sinceMs) {
        if (age > FRESH_MS)
            startBackgroundUpdate(sinceMs);
        const min = Math.round(age / 60e3);
        return { store, note: min >= 1 ? `индекс отстаёт на ${min} мин (обновляется в фоне)` : '' };
    }
    const res = update(store, allAdapters(), { sinceMs, budgetMs, agents });
    const when = stamp(num(Number(store.getMeta('updated_ms'))) ?? 0);
    if (res.locked) {
        const min = at > 0 ? Math.round(age / 60e3) : undefined;
        return { store, res, note: min === undefined ? 'индекс ещё строится другим чатом, результатов пока может не быть' : `индекс отстаёт на ${min} мин (его сейчас обновляет другой чат, проверено на ${stamp(at)})` };
    }
    if (res.filesPending > 0) {
        startBackgroundUpdate(sinceMs);
        return { store, res, note: `индекс неполный: ${res.filesPending} из ${res.filesSeen} файлов окна ещё не прочитано (сначала читаются новые), дочитывается в фоне; на ${when}` };
    }
    return { store, res, note: '' };
}
function startBackgroundUpdate(sinceMs) {
    if (envFlag('HISTORY_NO_BG') || lockHeld())
        return;
    const script = fileURLToPath(new URL('./history.mjs', import.meta.url));
    const since = sinceMs === 0 ? 'all' : `${Math.max(1, Math.ceil((Date.now() - sinceMs) / 864e5))}d`;
    try {
        spawn(process.execPath, [script, 'update', '--since', since, '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
    catch {
        // the next call tries again
    }
}
