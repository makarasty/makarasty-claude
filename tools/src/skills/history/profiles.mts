// The Claude desktop app's per-chat records: which account (profile folder) a chat belongs to, its title, folder
// and times. The transcripts of all accounts share one tree, so this join is the only place the account shows.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { envFirst, isObj, num, orElse, str } from './util.mts'

export interface DesktopRecord {
  sessionId: string
  cliSessionId?: string | undefined
  title?: string | undefined
  titleSource?: string | undefined
  cwd?: string | undefined
  model?: string | undefined
  createdAt?: number | undefined
  lastActivityAt?: number | undefined
  isArchived?: boolean | undefined
  isStarred?: boolean | undefined
  worktreePath?: string | undefined
  worktreeName?: string | undefined
  lineageDetached?: boolean | undefined
  spawnedFromSessionId?: string | undefined
}
export interface Profile { name: string; dir: string }
export interface ProfileRecord { prof: Profile; rec: DesktopRecord }

export const profilesDir = (): string =>
  envFirst(['HISTORY_PROFILES_DIR', 'INBOX_PROFILES_DIR'], join(process.env['LOCALAPPDATA'] ?? '', 'Claude-Profiles'))

/** A profile's CLI the app bundled, newest version first; `claude` on PATH when there is none. INBOX_CLAUDE overrides it (tests). */
export function bundledCli(prof: Profile): string {
  const forced = envFirst(['INBOX_CLAUDE'], '')
  if (forced !== '') return forced
  const top = join(prof.dir, 'claude-code')
  const ver = (v: string): number[] => v.split('.').map((n) => Number(n) || 0)
  const byVersionDesc = (a: string, b: string): number => {
    const x = ver(a), y = ver(b)
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
    return 0
  }
  try {
    for (const v of readdirSync(top).sort(byVersionDesc)) for (const h of readdirSync(join(top, v))) { const exe = join(top, v, h, 'claude.exe'); if (existsSync(exe)) return exe }
  } catch {
    // no bundled CLI
  }
  return 'claude'
}

const ls = (d: string): string[] => { try { return readdirSync(d) } catch { return [] } }

function toRecord(raw: unknown, file: string): DesktopRecord | undefined {
  if (!isObj(raw)) return undefined
  const spawned = isObj(raw['spawnedFrom']) ? str(raw['spawnedFrom']['sessionId']) : undefined
  return {
    sessionId: orElse(str(raw['sessionId']), file.slice(0, -5)),
    cliSessionId: str(raw['cliSessionId']), title: str(raw['title']), titleSource: str(raw['titleSource']), cwd: str(raw['cwd']), model: str(raw['model']),
    createdAt: num(raw['createdAt']), lastActivityAt: num(raw['lastActivityAt']),
    isArchived: raw['isArchived'] === true, isStarred: raw['isStarred'] === true,
    worktreePath: str(raw['worktreePath']), worktreeName: str(raw['worktreeName']),
    lineageDetached: raw['lineageDetached'] === true, spawnedFromSessionId: spawned,
  }
}

/** Folders that hold `claude-code-sessions`: one per profile (account), or the app's single default folders when there are no profiles. */
function roots(): Profile[] {
  const base = profilesDir()
  if (envFirst(['HISTORY_PROFILES_DIR', 'INBOX_PROFILES_DIR'], '') !== '') return ls(base).map((name) => ({ name, dir: join(base, name) }))
  const out = ls(base).map((name): Profile => ({ name, dir: join(base, name) }))
  const defaults = [join(homedir(), 'Library', 'Application Support', 'Claude'), join(homedir(), '.config', 'Claude')]
  const app = process.env['APPDATA']
  if (app !== undefined) defaults.unshift(join(app, 'Claude'))
  for (const d of defaults) out.push({ name: 'default', dir: d })
  return out
}

/** The chat record files under one `claude-code-sessions` folder (account folder, organisation folder, record). */
function recordFiles(s: string): { p: string; name: string }[] {
  const out: { p: string; name: string }[] = []
  for (const acc of ls(s)) for (const org of ls(join(s, acc))) {
    for (const name of ls(join(s, acc, org))) if (/^local_[0-9a-f-]{36}\.json$/u.test(name)) out.push({ p: join(s, acc, org, name), name })
  }
  return out
}

function readRecord(p: string, name: string, sinceMs: number): DesktopRecord | undefined {
  try {
    if (sinceMs && statSync(p).mtimeMs < sinceMs) return undefined
    return toRecord(JSON.parse(readFileSync(p, 'utf8')), name)
  } catch { return undefined }
}

/** Every chat record of every profile (account folder) of the app; `sinceMs` skips records not touched since. */
export function profileRecords(sinceMs = 0): ProfileRecord[] {
  const out: ProfileRecord[] = []
  for (const prof of roots()) {
    const s = join(prof.dir, 'claude-code-sessions')
    if (!existsSync(s)) continue
    for (const f of recordFiles(s)) {
      const rec = readRecord(f.p, f.name, sinceMs)
      if (rec) out.push({ prof, rec })
    }
  }
  return out
}

export interface DesktopChat { title: string | null; account: string; archived: boolean }
/** CLI session id -> the app's title, account (profile folder) and archived flag, for pages that name chats. */
export function desktopChats(sinceMs = 0): Map<string, DesktopChat> {
  const m = new Map<string, DesktopChat>()
  for (const { prof, rec } of profileRecords(sinceMs)) if (rec.cliSessionId !== undefined) m.set(rec.cliSessionId, { title: rec.title ?? null, account: prof.name, archived: rec.isArchived === true })
  return m
}

// uuid -> profile name, scanned once a minute per profiles folder: the inbox's long-lived processes see a profile added meanwhile.
const ACCOUNT_TTL_MS = 60e3
let accountMap: { dir: string; at: number; names: Map<string, string> } | undefined

/**
 * The name of the account a chat runs under (its CLAUDE_CODE_ACCOUNT_UUID): the profile folder whose `claude-code-sessions`
 * holds that uuid. undefined when none does (unknown account, no profiles folder): callers leave the account out, never the uuid.
 */
export function accountName(uuid: string | undefined): string | undefined {
  if (uuid === undefined || uuid === '') return undefined
  const dir = profilesDir()
  const now = Date.now()
  if (accountMap?.dir !== dir || now - accountMap.at > ACCOUNT_TTL_MS) {
    const names = new Map<string, string>()
    for (const name of ls(dir)) for (const acc of ls(join(dir, name, 'claude-code-sessions'))) if (!names.has(acc)) names.set(acc, name)
    accountMap = { dir, at: now, names }
  }
  return accountMap.names.get(uuid)
}
