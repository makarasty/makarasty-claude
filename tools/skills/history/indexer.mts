// Brings the index up to date, reading each transcript only from where the last run stopped.
import { closeSync, existsSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { historyDir, type FileState, type Store } from './store.mts'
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
  ms: number
}

const SLICE = 32 << 20
const LOCK_STALE_MS = 15 * 60e3
/** A breaker that died holding the break lock must not block takeovers for long. */
const BREAK_STALE_MS = 30e3

const lockPath = (): string => join(historyDir(), 'index.lock')
const breakPath = (): string => `${lockPath()}.break`

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH') }
}

const readLock = (p: string): { pid?: number | undefined; at?: number | undefined; token?: string | undefined } | undefined => {
  try {
    const v = parseJson(readFileSync(p, 'utf8'))
    return isObj(v) ? { pid: num(v['pid']), at: num(v['at']), token: typeof v['token'] === 'string' ? v['token'] : undefined } : undefined
  } catch { return undefined }
}

const isStale = (cur: { pid?: number | undefined; at?: number | undefined } | undefined, limit: number): boolean =>
  cur === undefined || cur.at === undefined || Date.now() - cur.at > limit || (cur.pid !== undefined && !pidAlive(cur.pid))

/** True while a live indexer holds the lock (a dead or very old one does not count). */
export function lockHeld(): boolean {
  const cur = readLock(lockPath())
  return cur !== undefined && !isStale(cur, LOCK_STALE_MS)
}

/** The lock file is created exclusively (it either exists or this call made it); `token` tells its owner's file from any other. */
function createLock(token: string): boolean {
  try { writeFileSync(lockPath(), JSON.stringify({ pid: process.pid, at: Date.now(), token }), { flag: 'wx' }); return true } catch { return false }
}

function removeFile(p: string): void {
  try { unlinkSync(p) } catch {
    // already gone: another process removed it first
  }
}

/**
 * One indexer at a time: a second chat finds the lock and searches the index as it is. Only the owner removes a live lock
 * (release checks the token). A lock left by a dead or very old process is removed by one breaker at a time, under its own
 * exclusive file, and only after reading it again under that file, so a lock another process has just made is never removed.
 */
export function takeLock(): (() => void) | undefined {
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const release = (): void => { if (readLock(lockPath())?.token === token) removeFile(lockPath()) }
  for (let attempt = 0; attempt < 3; attempt++) {
    if (createLock(token)) return release
    if (!isStale(readLock(lockPath()), LOCK_STALE_MS)) return undefined
    try { writeFileSync(breakPath(), JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' }) } catch {
      if (isStale(readLock(breakPath()), BREAK_STALE_MS)) removeFile(breakPath())
      return undefined
    }
    try {
      if (isStale(readLock(lockPath()), LOCK_STALE_MS)) removeFile(lockPath())
    } finally { removeFile(breakPath()) }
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

export function update(store: Store, adapters: Adapter[], opts: UpdateOpts): UpdateResult {
  const t0 = Date.now()
  const deadline = t0 + opts.budgetMs
  const res: UpdateResult = { locked: false, filesSeen: 0, filesPending: 0, rowsAdded: 0, filesReset: 0, filesDropped: 0, ms: 0 }
  const unlock = takeLock()
  if (!unlock) { res.locked = true; res.ms = Date.now() - t0; return res }
  try {
    const sinceMs = opts.sinceMs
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
