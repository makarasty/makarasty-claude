// The index: one SQLite file with the messages, an FTS5 table over them, the files read so far and the chats' metadata.
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { Row, SessionMeta } from './types.mts'
import { envFirst, num, str } from './util.mts'

export const historyDir = (): string => join(envFirst(['CLAUDE_CONFIG_DIR'], join(homedir(), '.claude')), 'makarasty', 'history')
export const dbPath = (): string => join(historyDir(), 'index.db')

/**
 * What the index holds is only right for the adapters that wrote it. Raise this when an adapter starts keeping what it used
 * to skip (2: Claude model replies, which 1 never read): an index with another number is read again from the start of every
 * Claude file, in the background, while searches go on using the old rows.
 */
export const INDEX_VERSION = '2'
/** Agents whose files are read again when the version changes; the rows of the others are unchanged by it. */
export const REREAD_AGENTS = ['claude']

export interface FileState { id: number; path: string; agent: string; sizeDone: number; mtimeMs: number; offset: number; head: string }
export interface SessionRow { agent: string; sid: string; desktopId: string; account: string; cwd: string; title: string; createdMs: number; lastMs: number; archived: boolean }

const SCHEMA = `
create table if not exists files(id integer primary key, agent text not null, path text not null unique,
  size_done integer not null default 0, mtime_ms integer not null default 0, offset integer not null default 0, head text not null default '');
create table if not exists msgs(id integer primary key, fid integer not null, agent text not null, sid text not null, uid text,
  ts integer not null, role text not null, sub integer not null, text text not null);
create unique index if not exists msgs_uid on msgs(agent, uid) where uid is not null;
create index if not exists msgs_fid on msgs(fid);
create index if not exists msgs_sid on msgs(agent, sid, ts);
create index if not exists msgs_ts on msgs(ts);
create virtual table if not exists msgs_fts using fts5(text, content='msgs', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
create trigger if not exists msgs_ai after insert on msgs begin insert into msgs_fts(rowid, text) values (new.id, new.text); end;
create trigger if not exists msgs_ad after delete on msgs begin insert into msgs_fts(msgs_fts, rowid, text) values ('delete', old.id, old.text); end;
create table if not exists sessions(agent text not null, sid text not null, desktop_id text, account text, cwd text, title text,
  created_ms integer, last_ms integer, archived integer not null default 0, primary key(agent, sid));
create index if not exists sessions_desktop on sessions(desktop_id);
create table if not exists meta(k text primary key, v text not null);
`

type Params = SQLInputValue[]

export class Store {
  readonly db: DatabaseSync

  constructor(path = dbPath()) {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('pragma busy_timeout=5000; pragma journal_mode=wal; pragma synchronous=normal;')
    this.db.exec(SCHEMA)
  }

  close(): void { this.db.close() }

  all(sql: string, ...p: Params): Record<string, unknown>[] { return this.db.prepare(sql).all(...p) }
  one(sql: string, ...p: Params): Record<string, unknown> | undefined { return this.db.prepare(sql).get(...p) }
  run(sql: string, ...p: Params): void { this.db.prepare(sql).run(...p) }

  tx<T>(f: () => T): T {
    this.db.exec('begin')
    try { const r = f(); this.db.exec('commit'); return r } catch (e) { this.db.exec('rollback'); throw e }
  }

  hasFiles(): boolean { return this.one('select 1 x from files limit 1') !== undefined }

  /**
   * Makes every file of `agent` look unread, so the next update parses it from the first line (rows already stored are
   * skipped by their message id). Rows with no id would be stored twice, so they go first. Returns the oldest file time
   * among them, the window the re-read has to cover; undefined when there is none.
   */
  requeue(agent: string): number | undefined {
    return this.tx(() => {
      const oldest = num(this.one('select min(mtime_ms) m from files where agent=? and mtime_ms > 0', agent)?.['m'])
      this.run('delete from msgs where agent=? and uid is null', agent)
      this.run('update files set size_done=0, mtime_ms=0, offset=0 where agent=?', agent)
      return oldest
    })
  }

  getMeta(k: string): string | undefined { return str(this.one('select v from meta where k=?', k)?.['v']) }
  setMeta(k: string, v: string): void { this.run('insert into meta(k, v) values(?, ?) on conflict(k) do update set v=excluded.v', k, v) }

  file(path: string): FileState | undefined {
    const r = this.one('select id, path, agent, size_done, mtime_ms, offset, head from files where path=?', path)
    return r ? toFile(r) : undefined
  }
  files(agent?: string): FileState[] {
    return (agent === undefined ? this.all('select id, path, agent, size_done, mtime_ms, offset, head from files') : this.all('select id, path, agent, size_done, mtime_ms, offset, head from files where agent=?', agent)).map(toFile)
  }
  upsertFile(agent: string, path: string, f: { sizeDone: number; mtimeMs: number; offset: number; head: string }): number {
    this.run(
      `insert into files(agent, path, size_done, mtime_ms, offset, head) values(?, ?, ?, ?, ?, ?)
       on conflict(path) do update set size_done=excluded.size_done, mtime_ms=excluded.mtime_ms, offset=excluded.offset, head=excluded.head`,
      agent, path, f.sizeDone, f.mtimeMs, f.offset, f.head)
    return Number(this.one('select id from files where path=?', path)?.['id'])
  }
  dropFileRows(fid: number): void { this.run('delete from msgs where fid=?', fid) }
  dropFile(fid: number): void { this.dropFileRows(fid); this.run('delete from files where id=?', fid) }

  /** Rows already in the index (same agent and message id) are skipped, so a resumed chat's copy adds nothing. */
  addRows(fid: number, agent: string, rows: Row[]): number {
    const ins = this.db.prepare('insert or ignore into msgs(fid, agent, sid, uid, ts, role, sub, text) values(?, ?, ?, ?, ?, ?, ?, ?)')
    let n = 0
    for (const r of rows) n += Number(ins.run(fid, agent, r.sid, r.uid, r.ts, r.role, r.sub ? 1 : 0, r.text).changes)
    return n
  }

  /** `strong` metadata (the app's chat records) replaces what is stored; weak (read from a transcript) only fills gaps. */
  addSessions(agent: string, metas: SessionMeta[], strong: boolean): void {
    const [mine, theirs] = strong ? ['excluded', 'sessions'] : ['sessions', 'excluded']
    const col = (c: string) => `${c}=coalesce(${mine}.${c}, ${theirs}.${c})`
    const st = this.db.prepare(
      `insert into sessions(agent, sid, desktop_id, account, cwd, title, created_ms, last_ms, archived) values(?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(agent, sid) do update set ${['desktop_id', 'account', 'cwd', 'title', 'created_ms', 'last_ms'].map(col).join(', ')}${strong ? ', archived=excluded.archived' : ''}`)
    for (const m of metas) st.run(agent, m.sid, m.desktopId ?? null, m.account ?? null, m.cwd ?? null, m.title ?? null, m.createdMs ?? null, m.lastMs ?? null, m.archived === true ? 1 : 0)
  }
}

function toFile(r: Record<string, unknown>): FileState {
  return { id: num(r['id']) ?? 0, path: str(r['path']) ?? '', agent: str(r['agent']) ?? '', sizeDone: num(r['size_done']) ?? 0, mtimeMs: num(r['mtime_ms']) ?? 0, offset: num(r['offset']) ?? 0, head: str(r['head']) ?? '' }
}

export function toSession(r: Record<string, unknown>): SessionRow {
  return {
    agent: str(r['agent']) ?? '', sid: str(r['sid']) ?? '', desktopId: str(r['desktop_id']) ?? '', account: str(r['account']) ?? '', cwd: str(r['cwd']) ?? '', title: str(r['title']) ?? '',
    createdMs: num(r['created_ms']) ?? 0, lastMs: num(r['last_ms']) ?? 0, archived: num(r['archived']) === 1,
  }
}
