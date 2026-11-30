// What other skills import to read the index: open it, bring it up to date inside a time budget, say how stale it is.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { allAdapters } from './adapters/index.mts'
import { update, type UpdateResult } from './indexer.mts'
import { Store } from './store.mts'
import { envFlag, num, stamp } from './util.mts'

export const DEFAULT_BUDGET_MS = 3000

export interface Fresh { store: Store; res?: UpdateResult; note: string }

/**
 * Opens the index after an incremental update that stops at `budgetMs`. Past the budget the index is used as it is,
 * `note` says how much of the window is not read yet, and a detached update carries on for the next caller.
 */
export function openFresh(sinceMs: number, budgetMs = DEFAULT_BUDGET_MS, agents: string[] = []): Fresh {
  const store = new Store()
  if (envFlag('HISTORY_NO_UPDATE')) return { store, note: '' }
  const res = update(store, allAdapters(), { sinceMs, budgetMs, agents })
  const at = num(Number(store.getMeta('updated_ms'))) ?? 0
  const when = at ? stamp(at) : 'never'
  if (res.locked) return { store, res, note: `index: another chat is updating it right now, searched as of ${when}` }
  if (res.filesPending > 0) {
    if (!envFlag('HISTORY_NO_BG')) startBackgroundUpdate(sinceMs)
    return { store, res, note: `index: ${res.filesPending} of ${res.filesSeen} files in the window not read yet (newest were read first), a background update is finishing them; results may miss older text` }
  }
  return { store, res, note: '' }
}

function startBackgroundUpdate(sinceMs: number): void {
  const script = fileURLToPath(new URL('./history.mjs', import.meta.url))
  const since = sinceMs === 0 ? 'all' : `${Math.max(1, Math.ceil((Date.now() - sinceMs) / 864e5))}d`
  try { spawn(process.execPath, [script, 'update', '--since', since, '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true }).unref() } catch {
    // the next call tries again
  }
}
