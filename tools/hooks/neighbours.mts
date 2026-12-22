import { asText, field, isList, isRecord } from './narrow.mts'

// What other chats on this machine did to shared files, read from the transcripts every chat already writes: the owner,
// 2026-12-11, «Непонятно, как вообще не коллаборируется с другими чатами», and on fact age «правило 10 минутной давности
// тоже может оказаться фейком ибо другой чат что-то там делал». Nothing for the model to write down: a claim board was
// rejected (chats forget it). Design: side-session notes neighbours-design-2026-12-11.md; baseline and cost [M124].
// This file is pure (no node imports) so the hooks module, live-index.mts and neighbours-replay.mts share one parser.

// A transcript path or a tool's file_path, compared as one key: forward slashes, lower case (Windows paths are
// case-blind), `/c/x` (Git Bash) as `c:/x`, no trailing slash. Junctions are resolved by live-index.mts, not here.
export const normPath = (p: string): string =>
  p.replaceAll('\\', '/').replace(/^\/([a-z])\//iu, '$1:/').replace(/\/{2,}/gu, '/').replace(/\/+$/u, '').toLowerCase()

// The index live-index.mts writes and the hooks read (`<config>/makarasty/live/index.json`). Paths are normPath keys of
// where the file lands (junctions followed); times are epoch ms of the machine's one clock.
// `id`: the tool_use id. A fork, resume or handoff copies the parent's lines, ids included, into a new transcript: one
// edit then shows in two chats. In a hand-read sample, 14 of 20 would-be notes were such copies [M124].
export type Edit = { at: number; sub?: true; id?: string }
export type Chat = {
  id: string; title: string; cwd: string; open: boolean; lastAt: number; lastPrompt: string
  // When its transcript was created: of two chats holding one edit, the older one made it.
  born: number
  edits: Record<string, Edit>; reads: Record<string, number>
}
// `offsets` (bytes read per transcript) and `seen` (tool_use id → the chat that made the edit) are live-index.mts's own
// state, kept beside the index in offsets.json; index.json holds them empty.
export type Index = { v: 1; at: number; buildMs: number; chats: Record<string, Chat>; offsets: Record<string, number>; seen: Record<string, string> }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

// One chat of a parsed index, checked field by field: the file is shared by every chat and may come from an older build.
export function chatOf(id: string, c: unknown): Chat | undefined {
  if (!isRecord(c) || !isRecord(c['edits']) || !isRecord(c['reads'])) return undefined
  const edits: Record<string, Edit> = {}
  for (const [p, e] of Object.entries(c['edits'])) {
    if (!isRecord(e) || typeof e['at'] !== 'number') continue
    const editId = str(e['id'])
    edits[p] = { at: e['at'], ...(e['sub'] === true ? { sub: true as const } : {}), ...(editId === '' ? {} : { id: editId }) }
  }
  const reads: Record<string, number> = {}
  for (const [p, n] of Object.entries(c['reads'])) if (typeof n === 'number') reads[p] = n
  return { id, title: str(c['title']), cwd: str(c['cwd']), open: c['open'] === true, lastAt: num(c['lastAt']), lastPrompt: str(c['lastPrompt']), born: num(c['born']), edits, reads }
}

export function parseIndex(text: string): Index | undefined {
  try {
    const j: unknown = JSON.parse(text)
    if (!isRecord(j) || j['v'] !== 1 || !isRecord(j['chats']) || !isRecord(j['offsets'])) return undefined
    const chats: Record<string, Chat> = {}
    for (const [id, c] of Object.entries(j['chats'])) { const ch = chatOf(id, c); if (ch) chats[id] = ch }
    const offsets: Record<string, number> = {}
    for (const [f, o] of Object.entries(j['offsets'])) if (typeof o === 'number') offsets[f] = o
    return { v: 1, at: num(j['at']), buildMs: num(j['buildMs']), chats, offsets, seen: {} }
  } catch { return undefined }
}

export const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

export const MIN = 60_000
// An edit within this window counts; past it the other chat is gone or done (design §1, "Other chats' intent").
export const RECENT_MS = 30 * MIN
// An edit this fresh by a chat whose turn is still running is refused once: that chat is likely mid-change.
export const HOT_MS = 2 * MIN

export const ago = (ms: number): string => {
  const m = Math.floor(Math.max(0, ms) / MIN)
  if (m < 1) return 'under a minute ago'
  if (m < 60) return `${m} min ago`
  return `${Math.floor(m / 60)} h ${m % 60} min ago`
}
const two = (n: number): string => String(n).padStart(2, '0')
export const clock = (at: number): string => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }

export type Touch = { chat: Chat; at: number; sub: boolean }
// Other chats that edited `key` in the last `windowMs`, newest first. `self` and its subagents are this chat.
export function othersOn(idx: Index, key: string, self: string, now: number, windowMs = RECENT_MS): Touch[] {
  const out: Touch[] = []
  for (const c of Object.values(idx.chats)) {
    const e = c.edits[key]
    if (c.id !== self && e !== undefined && now - e.at < windowMs && e.at <= now + MIN) out.push({ chat: c, at: e.at, sub: e.sub === true })
  }
  return out.sort((a, b) => b.at - a.at)
}

const who = (t: Touch, now: number): string =>
  `«${t.chat.title}» edited this file ${ago(now - t.at)} (${clock(t.at)}${t.sub ? ', by its subagent' : ''}${t.chat.open ? '; its turn is still running' : ''})`

// The note a passing Edit gets. Every line names the chat and the age and ends in one action.
export const editNote = (t: Touch, now: number): string =>
  `Another chat, ${who(t, now)}; run git diff on it to check both changes survive.`

export const refusal = (t: Touch, now: number, tool: string): string =>
  `Not ${tool === 'Write' ? 'written' : 'edited'} yet: another chat, ${who(t, now)}, and may be in the middle of its change. ` +
  `Read the file again and make your change on top of it; sending the same ${tool} again goes through.`

// read-before-edit.ts: the file changed since this chat read it; this says who changed it, when the index knows.
export const changedBy = (t: Touch, now: number): string => `It was changed by another chat, ${who(t, now)}.`

const short = (p: string, root: string): string => (root !== '' && p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p)
const cap = (lines: string[], max: number): string => {
  let s = ''
  for (const l of lines) { if (s.length + l.length + 1 > max) break; s += (s ? '\n' : '') + l }
  return s
}

// SessionStart: chats that edited files under `root` (this worktree) in the last 30 min, at most 5, at most 600 characters.
export function liveHere(idx: Index, root: string, self: string, now: number): string {
  const lines: string[] = []
  const chats = Object.values(idx.chats).filter((c) => c.id !== self).map((c) => {
    const mine = Object.entries(c.edits).filter(([p, e]) => p.startsWith(`${root}/`) && now - e.at < RECENT_MS).sort((a, b) => b[1].at - a[1].at)
    return { c, mine }
  }).filter((x) => x.mine.length > 0).sort((a, b) => (b.mine[0]?.[1].at ?? 0) - (a.mine[0]?.[1].at ?? 0)).slice(0, 5)
  for (const { c, mine } of chats) {
    const [p, e] = mine[0] ?? ['', { at: now }]
    const more = mine.length > 1 ? `, +${mine.length - 1} more file${mine.length > 2 ? 's' : ''}` : ''
    lines.push(`- «${c.title}» (${c.open ? 'turn running' : 'idle'}; edited ${short(p, root)} ${ago(now - e.at)}${e.sub === true ? ' by a subagent' : ''}${more})`)
  }
  if (!lines.length) return ''
  return cap(['Live here: other chats that edited files in this folder in the last 30 min (from their transcripts):', ...lines], 600)
}

export type Since = { files: { path: string; t: Touch }[]; head: { n: number; last: string; at: number } | undefined; memory: { path: string; at: number }[] }
// UserPromptSubmit: what changed since this chat's last turn, in at most 800 characters; '' when nothing did.
export function sinceText(s: Since, lastAt: number, now: number, root: string): string {
  const lines: string[] = []
  const idle = now - lastAt
  for (const { path, t } of s.files.slice(0, 5)) lines.push(`- ${short(path, root)}, which this chat worked on, was changed ${ago(now - t.at)} by «${t.chat.title}»${t.sub ? ' (its subagent)' : ''}; read it again before relying on what you saw.`)
  if (s.files.length > 5) lines.push(`- and ${s.files.length - 5} more such files.`)
  if (s.head) lines.push(`- HEAD moved ${s.head.n} time${s.head.n > 1 ? 's' : ''} outside this chat, last ${ago(now - s.head.at)} (${s.head.last.slice(0, 90)}); check git log before git work.`)
  for (const m of s.memory.slice(0, 4)) lines.push(`- ${m.path} changed ${ago(now - m.at)}; read it again before relying on it.`)
  if (!lines.length) return ''
  const head = idle > 2 * 3600_000
    ? `Since your last turn: this chat was idle ${ago(idle).replace(' ago', '')}, so treat what it knows of the repo as that old.`
    : `Since your last turn (${ago(idle).replace(' ago', '')}):`
  return cap([head, ...lines], 800)
}

// Reflog lines (`old new name <mail> <epoch> <tz>\tmessage`) written after `since` and outside this chat's own git calls.
export function headMoves(reflog: string, since: number, own: readonly (readonly [number, number])[]): { n: number; last: string; at: number } | undefined {
  let n = 0, last = '', at = 0
  for (const line of reflog.split('\n')) {
    const m = /^[0-9a-f]+ [0-9a-f]+ .*? (\d{9,11}) [+-]\d{4}\t(.*)$/u.exec(line)
    if (!m) continue
    const t = Number(m[1]) * 1000
    if (t <= since || own.some(([a, b]) => t >= a - 2000 && t <= b + 2000)) continue
    n++; last = m[2] ?? ''; at = t
  }
  return n ? { n, last, at } : undefined
}
export const STALE_READ = /has been modified since read/iu

export type Fact =
  | { kind: 'edit' | 'read'; at: number; path: string; id: string; tool: string }
  | { kind: 'refused' | 'failed'; at: number; id: string }
  | { kind: 'prompt'; at: number; text: string; typed: boolean }
  | { kind: 'turn'; at: number; open: boolean }

// A prompt the person typed: the app marks it turnOrigin "human" (older builds left turnOrigin out and set promptSource
// "sdk"); a task notification, a side-session event, a plugin's message or a compaction summary is a machine's text.
// Measured on 2 days of transcripts (2026-12-11): human 788, unset+sdk 593, task_notification 756, sdk 264, host_synthetic 63.
const MACHINE_TEXT = /^\s*(<|This session is being continued|Caveat:|The makarasty-tools plugin sent|\[Request interrupted)/u
export function isTyped(e: Record<string, unknown>, text: string): boolean {
  const origin = e['turnOrigin']
  const src = e['promptSource']
  const human = origin === 'human' || (origin === undefined && (src === 'sdk' || src === 'typed'))
  return human && e['isSidechain'] !== true && !MACHINE_TEXT.test(text)
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!isList(content)) return ''
  return content.map((c) => (field(c, 'type') === 'text' ? asText(field(c, 'text')) : '')).join('\n')
}
const resultText = (c: unknown): string => {
  const v = field(c, 'content')
  return typeof v === 'string' ? v : textOf(v)
}

// The facts one transcript line holds, in the order they happened. The turn rule is turn-open.mts's: a user entry
// that is not meta opens a turn, an assistant entry that ended with end_turn closes it.
export function lineFacts(line: string): Fact[] {
  if (!line.startsWith('{')) return []
  let e: unknown
  try { e = JSON.parse(line) } catch { return [] }
  if (!isRecord(e)) return []
  const at = Date.parse(asText(e['timestamp']))
  if (!Number.isFinite(at)) return []
  const out: Fact[] = []
  const msg = e['message']
  const content = field(msg, 'content')
  if (e['type'] === 'assistant') {
    for (const c of isList(content) ? content : []) {
      if (field(c, 'type') !== 'tool_use') continue
      const tool = asText(field(c, 'name'))
      const input = field(c, 'input')
      const path = asText(field(input, 'file_path') ?? field(input, 'notebook_path'))
      if (path === '') continue
      if (EDIT_TOOLS.has(tool)) out.push({ kind: 'edit', at, path: normPath(path), id: asText(field(c, 'id')), tool })
      else if (tool === 'Read') out.push({ kind: 'read', at, path: normPath(path), id: asText(field(c, 'id')), tool })
    }
    if (field(msg, 'stop_reason') === 'end_turn') out.push({ kind: 'turn', at, open: false })
  } else if (e['type'] === 'user' && e['isMeta'] !== true) {
    out.push({ kind: 'turn', at, open: true })
    if (isList(content) && content.some((c) => field(c, 'type') === 'tool_result')) {
      // Any tool's result can quote the refusal text (a grep, a cat): a reader joins `refused` to an edit by its id.
      for (const c of content) {
        if (field(c, 'type') !== 'tool_result') continue
        const id = asText(field(c, 'tool_use_id'))
        if (STALE_READ.test(resultText(c))) out.push({ kind: 'refused', at, id })
        if (field(c, 'is_error') === true) out.push({ kind: 'failed', at, id })
      }
    } else {
      const text = textOf(content)
      if (text.trim() !== '') out.push({ kind: 'prompt', at, text, typed: isTyped(e, text) })
    }
  }
  return out
}
