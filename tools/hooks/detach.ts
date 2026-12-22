import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import { field } from './narrow.mts'

// A started session stays linked: every turn it ends wakes the chat that started it, which re-reads its whole context
// to relay a line. 197 such wakes in 14 days, 78% with no work, about 477K context each; the starters had started up to
// 36 sessions and detached almost none [M81]. The operator wants started sessions at the top level («пусть создаёт
// сразу на топ-уровне», 2026-11-18), so each is detached at once. wake_when_done: true keeps one linked.
const DETACH = 'mcp__ccd_session_mgmt__detach_session'
export const startedId = (text: string): string | undefined => /session_id: (local_[0-9a-f-]{36})/u.exec(text)?.[1]
// A card the person clicked starts with no tool call here; the app says so in the next prompt, with the new id. The
// wording changed on 2026-11-11 (from "your suggested background task ... in a separate local session", no id), before
// this hook was written against the old one, so the card path never fired: 30 of 40 wakes 11-20..12-08 came from
// clicked cards [M105]. A started session's turn-end note is the backstop for any path or wording this misses.
export const clickedIds = (text: string): string[] =>
  [...text.matchAll(/The user started your proposal task_\w+ \("[^"]*"\) as session (local_[0-9a-f-]{36})/gu)].map((m) => m[1] ?? '')
export const wokeIds = (text: string): string[] =>
  [...text.matchAll(/The session "[^"]*" you started \((local_[0-9a-f-]{36})\) finished a turn/gu)].map((m) => m[1] ?? '')
export const DETACHED = (id: string): string =>
  `Detached ${id} to the top level (the operator's default): its turn ends will not wake this chat. Start a session with wake_when_done: true when this turn needs its result.`
// The app refuses to detach a session that shares its starter's worktree (archiving the starter would clean that folder
// under it) and hides "Detach to top level" for it; a handoff's compaction skips a worktree chat for the same reason.
// A relaunch from a worktree chat then woke its 728K starter at each turn with nothing to cut the cost (2026-12-08,
// "Search: result hover preview redesign" [M105]), so the line says what is left: clear the starter, which he can undo.
export const REFUSED = (id: string, why: string): string =>
  `Detach of ${id} refused (${why.slice(0, 160)}): it stays linked and wakes this chat at each turn it ends. If this chat ` +
  'handed its work to that session (a relaunch or a handoff), end this turn with mcp__ccd_session_mgmt__clear_session "self" ' +
  'so each wake reads an empty chat (the owner can bring this one back with "Resume previous session"); never archive ' +
  'this chat while that session works: it shares the folder.'

// Sessions this process started with wake_when_done, and ids already tried, so a wake note never retries a refusal.
const keep = new Set<string>()
const tried = new Set<string>()

async function off($: Pick<EngineInterface, 'env'>): Promise<boolean> {
  return (await $.env.get('MAKARASTY_DETACH')) === 'off'
}

async function detach($: Pick<EngineInterface, 'tool'>, id: string): Promise<string> {
  tried.add(id)
  const d = await $.tool.call({ tool: DETACH, session_id: id }).catch((err: unknown): ToolCallResult => ({ deny: String(err) }))
  return (d.deny != null && d.deny !== '') || d.isError ? REFUSED(id, d.deny ?? (d.text ?? '')) : DETACHED(id)
}

export const register: Register = (on) => {
  on('tool.call', { tool: /^mcp__ccd_session__(start_session|hand_off_to_session)$/u }, async ($, e, next) => {
    const r = await next(e)
    if (r.deny !== undefined || r.isError) return r
    const id = startedId(r.text ?? (typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? '')))
    if (id == null || id === '') return r // a proposal card or an offer: nothing started yet
    if (field(e, 'wake_when_done') === true) { keep.add(id); return r }
    if (await off($)) return r
    return { ...r, context: [...(r.context ?? []), await detach($, id)] }
  }).catch((_$, e, next) => next(e))

  // prompt.submit, not turn.start: the note can also arrive inside a running turn.
  on('prompt.submit', { text: /The user started your proposal task_|you started \(local_/u }, async ($, e, next) => {
    const ids = [...clickedIds(e.text), ...wokeIds(e.text)].filter((id) => !keep.has(id) && !tried.has(id))
    if (!ids.length || (await off($))) return next(e)
    const lines: string[] = []
    for (const id of new Set(ids)) lines.push(await detach($, id))
    return next({ ...e, context: [...(e.context ?? []), ...lines] })
  }).catch((_$, e, next) => next(e))
}
