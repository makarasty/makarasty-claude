#!/usr/bin/env node
// compact-old.mts - compacts the chat a handoff left behind, so its later wakes read a summary instead of its whole context (500K and up).
//
//   node compact-old.mts check <local_id>   exit 0 "ok: ..." when the chat may be archived and compacted; 3 "skip: <why>"
//   node compact-old.mts run <local_id>     the chat must be archived (its process stopped); runs /compact on its
//                                           transcript with the bundled CLI and prints "ok: compacted <pre>K -> <post>K"
//
// The order is check, [unpin], archive_session, run, unarchive_session, [pin again] (the receiving chat does the app
// calls; the app refuses to archive a pinned chat). A live app process keeps its history in memory and writes past
// the boundary, so run refuses an unarchived chat; after unarchive the CLI loads the compacted view [M82]. Archiving
// cleans the chat's worktree and archives its finished side sessions, so check skips both cases.
// The app hands its own CLIs the login in memory; a CLI spawned here reads ~/.claude/.credentials.json, so check
// asks `claude auth status` first and skips while that login is gone and no other account is added (`inbox.mts account
// add`), before anything is archived. run takes the next added account when one hits its limit or a dead login.
// Chat records, accounts and transcripts come from the history skill (profiles.mts, adapters/claude.mts).
// Env for tests: INBOX_PROFILES_DIR (app profiles), INBOX_CLAUDE (the CLI), CLAUDE_CONFIG_DIR (transcripts).

import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { transcriptPath } from '../history/adapters/claude.mts'
import { bundledCli, profileRecords, type DesktopRecord, type ProfileRecord } from '../history/profiles.mts'
import { isObj, num, orElse, str } from '../history/util.mts'
import { STATUS_MARKS } from '../../hooks/title-status-label.mts'
import { accountEnv, accountsRead, fallOf, onAccounts, type Account } from '../inbox/tg-accounts.mts'
import { exec, type Ran } from '../inbox/tg-media.mts'

type Outcome = [number, string]

const boundaries = (f: string): string[] => readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('"compact_boundary"'))
// The session's running total (the CLI's own `total_cost_usd` is that total, not this turn's): the last cost-state line.
const spent = (f: string): number => {
  const l = readFileSync(f, 'utf8').split('\n').filter((x) => x.includes('"cost-state"')).at(-1)
  try { const o: unknown = JSON.parse(l ?? ''); return isObj(o) ? num(o['totalCostUSD']) ?? 0 : 0 } catch { return 0 }
}

function find(id: string): { all: ProfileRecord[]; hit: ProfileRecord | undefined } {
  const host = id.startsWith('local_') ? id : `local_${id}`
  const all = profileRecords()
  return { all, hit: all.find((r) => r.rec.sessionId === host) }
}

const cli = (exe: string, args: string[], cwd: string | undefined, timeout: number): SpawnSyncReturns<string> => {
  const [cmd, argv]: [string, string[]] = /\.m[jt]s$/u.test(exe) ? [process.execPath, [exe, ...args]] : [exe, args]
  return spawnSync(cmd, argv, { cwd, encoding: 'utf8', timeout, windowsHide: true })
}

function check(id: string): Outcome {
  const { all, hit } = find(id)
  if (!hit) return [3, `skip: no app record for ${id}`]
  const r = hit.rec
  if (r.cliSessionId === undefined) return [3, 'skip: the record has no CLI session id']
  if (r.worktreePath !== undefined || r.worktreeName !== undefined || /[\\/]\.claude[\\/]worktrees[\\/]/ui.test(String(r.cwd))) return [3, 'skip: it works in a worktree, and archiving would clean that worktree']
  const kids = all.filter((x) => x.rec.spawnedFromSessionId === r.sessionId && x.rec.lineageDetached !== true && x.rec.isArchived !== true)
  if (kids.length) return [3, `skip: archiving it would archive its side session(s) too: ${kids.map((k) => orElse(k.rec.title, k.rec.sessionId)).join(', ')}`]
  if (transcriptPath(r.cliSessionId) === undefined) return [3, `skip: no transcript ${r.cliSessionId}.jsonl`]
  const exe = bundledCli(hit.prof)
  const a = cli(exe, ['auth', 'status'], r.cwd, 60e3)
  let loggedIn: unknown
  try { const st: unknown = JSON.parse(a.stdout); loggedIn = isObj(st) ? st['loggedIn'] : undefined } catch {
    // an older CLI without JSON: let run find out
  }
  // With an account added (inbox.mts account add), run falls over to it, so a signed-out CLI login stops nothing.
  if (loggedIn === false && accountsRead().length === 1) return [3, `skip: the CLI this script starts is signed out (the app's own chats get their login in memory, a spawned CLI reads ~/.claude/.credentials.json); sign it in once in a terminal: & "${exe}" auth login`]
  const pin = r.isStarred === true ? ' It is pinned: set_pinned false first, set_pinned true after unarchive.' : ''
  return [0, `ok: ${r.sessionId} (${orElse(r.title, 'untitled')}) on ${r.model}; next archive_session, then run.${pin}${sessionLines(r)}`]
}

// The app's own hook fills a `session` field into archive/unarchive calls, and auto mode then denies the call once.
// Sending the same text up front skips that round. Format copied from the hook's output (2026-11-26); an unknown
// title source prints nothing and the old one-retry path stays.
function sessionLines(r: DesktopRecord): string {
  const label = r.titleSource === 'auto' ? 'auto-generated title' : r.titleSource === 'tool' ? 'title set by an agent' : undefined
  if (!label || r.title === undefined || r.lastActivityAt === undefined) return ''
  const day = new Date(r.lastActivityAt).toISOString().slice(0, 10)
  const s = (x: string): string => `"${r.title}" (${label}), folder ${r.cwd}, last active ${day}${x} (${r.sessionId})`
  return `\narchive session field: ${s('')}\nunarchive session field: ${s(', archived')}`
}

/** The first error the CLI left: its JSON result, a compaction error in the transcript, else stderr. */
function cliError(p: { stdout: string; stderr: string }, added: string): string {
  let j: unknown
  try { j = JSON.parse(p.stdout) } catch {
    // not JSON
  }
  const fromJson = isObj(j) && j['is_error'] === true ? str(j['result']) ?? '' : ''
  const fromLog = added.match(/Error during compaction:[^"\\<]*/u)?.[0] ?? ''
  const fromErr = p.stderr.split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  return (fromLog || fromJson || fromErr || 'the CLI printed no error').trim()
}

async function run(id: string): Promise<Outcome> {
  const [code, why] = check(id)
  if (code) return [code, why]
  const hit = find(id).hit
  const rec = hit?.rec
  if (!hit || rec?.cliSessionId === undefined) return [3, `skip: no app record for ${id}`]
  if (rec.isArchived !== true) return [2, 'refused: archive it first; a running chat keeps its old history in memory and writes past the summary']
  const f = transcriptPath(rec.cliSessionId)
  if (f === undefined) return [3, `skip: no transcript ${rec.cliSessionId}.jsonl`]
  const before = boundaries(f).length
  const usd0 = spent(f)
  const t0 = Date.now()
  const size0 = readFileSync(f, 'utf8').length
  // --safe-mode: no plugin hooks (no phone message, no reminders) in this one-off turn; the summary itself needs none.
  const args = ['-p', '/compact', '--resume', rec.cliSessionId, ...(rec.model === undefined ? [] : ['--model', rec.model]), '--safe-mode', '--output-format', 'json']
  const exe = bundledCli(hit.prof)
  // A limit or a dead login can show only in the transcript (the CLI exits 0), so each try reads what it added there.
  const tryOn = async (account: Account): Promise<{ p: Ran; added: string; ok: boolean }> => {
    const p = await exec(exe, args, { ...(rec.cwd === undefined ? {} : { cwd: rec.cwd }), env: accountEnv(account), timeoutMs: 600e3 })
    return { p, added: readFileSync(f, 'utf8').slice(size0), ok: !p.failed && !p.timedOut && p.code === 0 && boundaries(f).length > before }
  }
  const out = await onAccounts(tryOn, (x) => (x.ok ? undefined : fallOf(x.p.stdout, `${x.p.stderr}\n${x.added}`, true)), { anyway: true })
  const after = boundaries(f)
  const last = out.result
  if (out.kind === 'all-limited' || last === undefined || !last.ok) {
    const reason = last === undefined ? 'no account was tried' : cliError(last.p, last.added)
    const limited = out.kind === 'all-limited' ? `every account is at its limit or signed out (the first free: ${out.name} at ${new Date(out.until).toISOString()}); ` : ''
    return [1, `failed: ${limited}exit ${last?.p.timedOut === true ? 'timed out' : String(last?.p.code)}, boundaries ${before} -> ${after.length}; ${reason}`]
  }
  let meta: Record<string, unknown> = {}
  try { const b: unknown = JSON.parse(after.at(-1) ?? ''); const m = isObj(b) ? b['compactMetadata'] : undefined; if (isObj(m)) meta = m } catch {
    // the size is only for the report
  }
  const k = (n: unknown): string => (typeof n === 'number' ? `${Math.round(n / 1000)}K` : '?')
  const usd = spent(f) - usd0
  const cost = usd > 0 ? `; cost $${usd.toFixed(2)} at API prices` : ''
  // A handed-off chat waits on nobody, and --safe-mode ran no hook to take its colour mark off: 2026-12-11 the Kaguya chat
  // kept 🟣 «напиши здесь «запусти»» for three days after the chat it asked for had started and compacted it.
  const bare = (rec.title ?? '').replace(STATUS_MARKS, '').trim()
  const untitle = bare !== '' && bare !== (rec.title ?? '').trim() ? `, then set_session_title ${rec.sessionId} to "${bare}"` : ''
  return [0, `ok: compacted ${k(meta['preTokens'])} -> ${k(meta['postTokens'])} in ${Math.round((Date.now() - t0) / 1000)} s${cost}; next unarchive_session ${rec.sessionId}${untitle}`]
}

const [verb, id] = process.argv.slice(2)
const [code, line]: Outcome = verb === 'check' && id !== undefined ? check(id) : verb === 'run' && id !== undefined ? await run(id) : [2, 'usage: node compact-old.mts check|run <local_id>']
console.log(line)
process.exit(code)
