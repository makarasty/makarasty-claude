// tg-store.mts - the files of the Telegram side that the headless turn and the account commands share: where they are, how
// they are read (a torn or foreign file is nothing, never a crash) and written (a temp file and a rename), the chat log, the
// state (sessions, accounts, the last summary). Layout under <config>/makarasty/:
//   telegram/log.jsonl        everything said, inbound and outbound, with Telegram's message ids (notify.mts appends the outbound)
//   telegram/state.json       sessions per account, limits per account, the summary the last session ended with
//   telegram/retry-at         ms: the poller runs the turn again once this time has passed (a limit, a failed send)
//   telegram/media/<message id>/   what he sent, downloaded
//   accounts/<name>.json      one more subscription account: its long-lived token, readable only by the user
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import type { LogLine } from './tg-types.mjs'

export const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
export const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
export const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

export function configDir(): string {
  const set = process.env['CLAUDE_CONFIG_DIR']
  return set !== undefined && set !== '' ? set : join(homedir(), '.claude')
}
export const baseDir = (): string => join(configDir(), 'makarasty')
export const tgDir = (): string => join(baseDir(), 'telegram')
export const accountsDir = (): string => join(baseDir(), 'accounts')

/** JSON of a file, or undefined: missing, torn, or not JSON. */
export function readJson(path: string): unknown {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/u, ''))
    return parsed
  } catch { return undefined }
}
export function readText(path: string): string {
  try { return readFileSync(path, 'utf8').trim() } catch { return '' }
}

const sleepSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }

/** A temp file and a rename: a reader never sees half a file. A rename a reader holds open is retried, then written in place. */
export function writeJson(path: string, value: unknown, secret = false): void {
  mkdirSync(join(path, '..'), { recursive: true })
  const body = JSON.stringify(value, null, 1)
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, body, secret ? { mode: 0o600 } : {})
  for (let i = 0; i < 5; i++) {
    try { renameSync(tmp, path); return } catch { sleepSync(25) }
  }
  writeFileSync(path, body)
  rmSync(tmp, { force: true })
}

/** Only the owner may read the file: mode 600 where modes exist, a reduced ACL on Windows. */
export function lockDown(path: string): void {
  if (process.platform !== 'win32') { chmodSync(path, 0o600); return }
  const who = `${process.env['USERDOMAIN'] ?? ''}${process.env['USERDOMAIN'] === undefined ? '' : '\\'}${userInfo().username}`
  spawnSync('icacls', [path, '/inheritance:r', '/grant:r', `${who}:F`], { windowsHide: true, stdio: 'ignore' })
}

// ---- the chat log ----

export const logFile = (): string => join(tgDir(), 'log.jsonl')
export function logAppend(line: LogLine): void {
  mkdirSync(tgDir(), { recursive: true })
  appendFileSync(logFile(), `${JSON.stringify(line)}\n`)
}
const asLogLine = (value: unknown): LogLine | undefined => {
  if (!isObj(value)) return undefined
  const dir = value['dir']
  const id = num(value['id'])
  const at = num(value['at'])
  const text = str(value['text'])
  if ((dir !== 'in' && dir !== 'out') || id === undefined || at === undefined || text === undefined) return undefined
  const line: LogLine = { dir, id, at, text }
  const kind = str(value['kind'])
  if (kind !== undefined) line.kind = kind
  if (value['edited'] === true) line.edited = true
  const replyTo = num(value['replyTo'])
  if (replyTo !== undefined) line.replyTo = replyTo
  const files = value['files']
  if (Array.isArray(files)) line.files = files.filter((f): f is string => typeof f === 'string')
  return line
}
/** The log, oldest first; an edited message appears once, with its newest text. */
export function logRead(): LogLine[] {
  let raw = ''
  try { raw = readFileSync(logFile(), 'utf8') } catch { return [] }
  const out: LogLine[] = []
  for (const row of raw.split('\n')) {
    if (row === '') continue
    let parsed: unknown = undefined
    try { parsed = JSON.parse(row) } catch { continue }
    const line = asLogLine(parsed)
    if (line === undefined) continue
    const same = line.dir === 'in' && line.id > 0 ? out.findIndex((o) => o.dir === 'in' && o.id === line.id) : -1
    if (same >= 0) out[same] = line
    else out.push(line)
  }
  return out
}
/** Keeps the log small: past 2 MB only the newest 1500 lines stay. */
export function logTrim(): void {
  try {
    if (statSync(logFile()).size < 2 * 1024 * 1024) return
    const rows = readFileSync(logFile(), 'utf8').split('\n').filter((r) => r !== '')
    writeFileSync(logFile(), `${rows.slice(-1500).join('\n')}\n`)
  } catch {
    // No log yet.
  }
}

// ---- the state ----

export type SessionRec = { sid: string; lastAt: number; ctx: number; turns: number }
export type AccountState = { limitedUntil?: number; badUntil?: number; lastOk?: number }
export type State = { sessions: Record<string, SessionRec>; accounts: Record<string, AccountState>; summary?: { text: string; at: number }; notifiedUntil?: number; gapSeen?: number }

const stateFile = (): string => join(tgDir(), 'state.json')
export function stateRead(): State {
  const raw = readJson(stateFile())
  const state: State = { sessions: {}, accounts: {} }
  if (!isObj(raw)) return state
  const sessions = raw['sessions']
  if (isObj(sessions)) {
    for (const [name, rec] of Object.entries(sessions)) {
      if (!isObj(rec)) continue
      const sid = str(rec['sid'])
      if (sid !== undefined) state.sessions[name] = { sid, lastAt: num(rec['lastAt']) ?? 0, ctx: num(rec['ctx']) ?? 0, turns: num(rec['turns']) ?? 0 }
    }
  }
  const accounts = raw['accounts']
  if (isObj(accounts)) {
    for (const [name, rec] of Object.entries(accounts)) {
      if (!isObj(rec)) continue
      const acc: AccountState = {}
      const limitedUntil = num(rec['limitedUntil'])
      const badUntil = num(rec['badUntil'])
      const lastOk = num(rec['lastOk'])
      if (limitedUntil !== undefined) acc.limitedUntil = limitedUntil
      if (badUntil !== undefined) acc.badUntil = badUntil
      if (lastOk !== undefined) acc.lastOk = lastOk
      state.accounts[name] = acc
    }
  }
  const summary = raw['summary']
  if (isObj(summary) && str(summary['text']) !== undefined) state.summary = { text: str(summary['text']) ?? '', at: num(summary['at']) ?? 0 }
  const notifiedUntil = num(raw['notifiedUntil'])
  if (notifiedUntil !== undefined) state.notifiedUntil = notifiedUntil
  const gapSeen = num(raw['gapSeen'])
  if (gapSeen !== undefined) state.gapSeen = gapSeen
  return state
}
export const stateWrite = (state: State): void => { writeJson(stateFile(), state) }

export const retryFile = (): string => join(tgDir(), 'retry-at')
export const retrySet = (at: number): void => { mkdirSync(tgDir(), { recursive: true }); writeFileSync(retryFile(), String(Math.round(at))) }
export const retryClear = (): void => { rmSync(retryFile(), { force: true }) }
export const exists = (path: string): boolean => existsSync(path)
