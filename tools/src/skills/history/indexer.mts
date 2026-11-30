// Brings the index up to date, reading each transcript only from where the last run stopped.
import { closeSync, existsSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { historyDir, INDEX_VERSION, REREAD_AGENTS, type FileState, type Store } from './store.mts'
import type { Adapter, ParseResult, SourceFile } from './types.mts'
import { num, parseJson, isObj } from './util.mts'

export interface UpdateOpts {
  /** Earliest file mtime to read (0 = every file). */
  sinceMs: number
  /** Stop starting new work after this many ms; the index stays valid and the next run continues. */
  budgetMs: number
  /** Limit to these agents; all when empty. */
  agents?: string[]
}
export interface UpdateResult {
  locked: boolean
  filesSeen: number
  filesPending: number
  rowsAdded: number
  filesReset: number
  filesDropped: number
  /** This run was reading the index again because its version was old. */
  rebuilding: boolean
  ms: number
}

const SLICE = 32 << 20
const LOCK_STALE_MS = 15 * 60e3

const lockPath = (): string => join(historyDir(), 'index.lock')

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH') }
}

const readLock = (p: string): unknown => { try { return parseJson(readFileSync(p, 'utf8')) } catch { return undefined } }

/** True while a live indexer holds the lock (a dead or very old one does not count). */
export function lockHeld(): boolean {
  const cur = readLock(lockPath())
  if (!isObj(cur)) return false
  const pid = num(cur['pid'])
  const at = num(cur['at'])
  return at !== undefined && Date.now() - at <= LOCK_STALE_MS && (pid === undefined || pidAlive(pid))
}

/** One indexer at a time: a second chat finds the lock and searches the index as it is. */
export function takeLock(): (() => void) | undefined {
  const p = lockPath()
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(p, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' })
      return () => { try { unlinkSync(p) } catch {
        // already gone
      } }
    } catch {
      const cur = readLock(p)
      const pid = isObj(cur) ? num(cur['pid']) : undefined
      const at = isObj(cur) ? num(cur['at']) : undefined
      const stale = at === undefined || Date.now() - at > LOCK_STALE_MS || (pid !== undefined && !pidAlive(pid))
      if (!stale) return undefined
      try { unlinkSync(p) } catch { return undefined }
    }
  }
  return undefined
}

/** A hash of a file's first bytes: a file replaced by another of the same name no longer matches. */
function headOf(path: string): string {
  let fd: number
  try { fd = openSync(path, 'r') } catch { return '' }
  try {
    const b = Buffer.alloc(512)
    const n = readSync(fd, b, 0, 512, 0)
    return createHash('sha1').update(b.subarray(0, n)).digest('hex')
  } finally { closeSync(fd) }
}

/** True when the index was written by older adapters and still has to be read again (an empty one is just stamped). */
export function needsRebuild(store: Store): boolean {
  return store.getMeta('index_version') !== INDEX_VERSION && store.hasFiles()
}

/**
 * The earliest file time the re-read must reach, or undefined when the index is current. The files are queued once per
 * version, so a run cut short by its time budget goes on where it stopped instead of starting over.
 */
function startRebuild(store: Store): number | undefined {
  if (store.getMeta('index_version') === INDEX_VERSION) return undefined
  if (!store.hasFiles()) { store.setMeta('index_version', INDEX_VERSION); return undefined }
  if (store.getMeta('requeued_version') !== INDEX_VERSION) {
    const oldest = REREAD_AGENTS.map((a) => store.requeue(a)).filter((m): m is number => m !== undefined)
    store.setMeta('rebuild_since_ms', String(oldest.length ? Math.min(...oldest) : 0))
    store.setMeta('requeued_version', INDEX_VERSION)
  }
  return Number(store.getMeta('rebuild_since_ms') ?? 0)
}

export function update(store: Store, adapters: Adapter[], opts: UpdateOpts): UpdateResult {
  const t0 = Date.now()
  const deadline = t0 + opts.budgetMs
  const res: UpdateResult = { locked: false, filesSeen: 0, filesPending: 0, rowsAdded: 0, filesReset: 0, filesDropped: 0, rebuilding: false, ms: 0 }
  const unlock = takeLock()
  if (!unlock) { res.locked = true; res.ms = Date.now() - t0; return res }
  try {
    const rebuildSince = startRebuild(store)
    res.rebuilding = rebuildSince !== undefined
    const sinceMs = rebuildSince === undefined ? opts.sinceMs : Math.min(opts.sinceMs, rebuildSince)
    const use = adapters.filter((a) => opts.agents === undefined || opts.agents.length === 0 || opts.agents.includes(a.agent))
    // Chat records are read again only when they changed since the last refresh (a minute of slack for clock skew).
    for (const a of use) {
      const key = `sessions_ms_${a.agent}`
      const last = Number(store.getMeta(key) ?? 0)
      const since = Number.isFinite(last) && last > 0 ? Math.max(0, last - 60e3) : 0
      store.tx(() => { store.addSessions(a.agent, a.sessions(since), true) })
      store.setMeta(key, String(t0))
    }
    const found = new Map<string, { a: Adapter; f: SourceFile }>()
    for (const a of use) for (const f of a.discover(sinceMs)) found.set(f.path, { a, f })
    res.filesSeen = found.size
    // Files outside the window are not "deleted"; only a stored path that is gone from disk loses its rows.
    const stored = new Map(store.files().map((s) => [s.path, s]))
    for (const s of stored.values()) {
      if (!use.some((a) => a.agent === s.agent) || found.has(s.path) || existsSync(s.path)) continue
      store.tx(() =>{  store.dropFile(s.id); }); res.filesDropped++
    }
    // Newest first: the part of the index a search needs most is complete after the shortest wait.
    const todo = [...found.values()].sort((x, y) => y.f.mtimeMs - x.f.mtimeMs)
    for (const { a, f } of todo) {
      const had = stored.get(f.path)
      const current = had !== undefined && had.sizeDone === f.size && had.mtimeMs === f.mtimeMs
      if (current) continue
      if (Date.now() >= deadline) { res.filesPending++; continue }
      res.rowsAdded += indexFile(store, a, f, had, deadline, res)
      if (!isComplete(store, f)) res.filesPending++
    }
    for (const a of use) store.setMeta(`skipped_${a.agent}`, JSON.stringify(a.skipped()))
    store.setMeta('updated_ms', String(Date.now()))
    store.setMeta('window_since_ms', String(sinceMs))
    // The oldest start of any complete all-agent pass: the span a search can trust without updating first.
    if (res.filesPending === 0 && (opts.agents === undefined || opts.agents.length === 0)) {
      const was = store.getMeta('covered_since_ms')
      store.setMeta('covered_since_ms', String(was === undefined ? sinceMs : Math.min(Number(was), sinceMs)))
    }
    // Only a pass that read every file again (and the Claude adapter ran) ends the rebuild.
    if (rebuildSince !== undefined && res.filesPending === 0 && REREAD_AGENTS.every((g) => use.some((a) => a.agent === g))) store.setMeta('index_version', INDEX_VERSION)
    return res
  } finally { unlock(); res.ms = Date.now() - t0 }
}

function isComplete(store: Store, f: SourceFile): boolean {
  const s = store.file(f.path)
  return s !== undefined && s.sizeDone === f.size && s.mtimeMs === f.mtimeMs
}

/** Stores what one parse read and where the next one starts, in one transaction; returns the rows that were new. */
function commit(store: Store, a: Adapter, f: SourceFile, r: ParseResult, done: boolean, head: string): number {
  return store.tx(() => {
    const fid = store.upsertFile(a.agent, f.path, { sizeDone: done ? f.size : 0, mtimeMs: done ? f.mtimeMs : 0, offset: r.nextOffset, head })
    store.addSessions(a.agent, r.metas, false)
    return store.addRows(fid, a.agent, r.rows)
  })
}

function indexFile(store: Store, a: Adapter, f: SourceFile, stored: FileState | undefined, deadline: number, res: UpdateResult): number {
  const head = headOf(f.path)
  let offset = stored?.offset ?? 0
  let added = 0
  // Shrunk, replaced or (for an archive) rewritten: what is stored no longer describes this file.
  if (stored && (f.size < offset || stored.head !== head || f.path.endsWith('.zst'))) {
    store.tx(() => { store.dropFileRows(stored.id) })
    offset = 0
    res.filesReset++
  }
  for (;;) {
    const r = a.parse(f, offset, deadline, SLICE)
    // No progress before the deadline is a stop, not an end: only a read that ran out of lines is complete.
    const done = r.nextOffset >= f.size || (r.nextOffset <= offset && Date.now() < deadline)
    added += commit(store, a, f, r, done, head)
    offset = r.nextOffset
    if (done || Date.now() >= deadline) break
  }
  return added
}
