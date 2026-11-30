// Reading the index: ranked search over every agent, one chat's messages, and the chats of one project.
import { toSession, type SessionRow, type Store } from './store.mts'
import type { Hit } from './types.mts'
import { cut, num, oneLine, projectOf, str, tail2 } from './util.mts'

export interface SearchOpts {
  q: string
  sinceMs: number
  agents: string[]
  account?: string | undefined
  project?: string | undefined
  limit: number
  /** Include the messages subagents wrote. */
  sub: boolean
}
/** `all`: every word in one message. `soft`: some words were left out (see `dropped`). `any`: at least one word. */
export type Mode = 'all' | 'soft' | 'any' | 'none'
export interface SearchResult { hits: Hit[]; mode: Mode; terms: string[]; dropped: string[] }

const HALF_LIFE_DAYS = 14
const CANDIDATES = 300
/** An exact word counts this much more than the same word found only through its stem. */
const EXACT_BOOST = 1.3

/** Filler that never narrows a search; dropped before the words are joined, unless nothing else is left. */
const STOP = new Set((
  'и в во не на с со а но да к у же за бы по от из до о об для при про над под без через то это эти этот как что кто где когда почему зачем ли или ещё еще уже есть был была были быть будет мы вы он она они я ты мне нам вам его её ее их там тут так тоже также ' +
  'the a an of to in on for and or is are was were be how why what when where do does did we it this that with from at by').split(' '))

/** Russian endings, longest first: one is cut so that a Cyrillic word in another form meets the others on a shared stem. */
const ENDINGS = ('ться ется ится ются ятся ами ями ого его ому ему ыми ими ать ять еть ить оть уть ыть ешь ишь ает яет ует ают яют ой ей ий ый ая яя ое ее ые ие ом ем ам ям ах ях ов ев ою ею ию ия ья ью ть ти ет ут ют ит ат ят ли ла ло ал ял ил ел ул ся сь ым им ых их ую юю а я у ю е ы и о ь й')
  .split(' ').sort((a, b) => b.length - a.length)
const CYRILLIC = /^[Ѐ-ӿ]+$/u

/** The stem of a Cyrillic word of 5+ letters (4+ letters must be left after the ending is cut); any other word comes back as is. */
export function stem(word: string): string {
  const w = word.toLowerCase()
  if (w.length < 5 || !CYRILLIC.test(w)) return w
  for (const e of ENDINGS) if (w.endsWith(e) && w.length - e.length >= 4) return w.slice(0, -e.length)
  return w
}

export interface Term {
  /** As the person wrote it, for the heading. */
  word: string
  /** FTS5 expression for the word as written. */
  exact: string
  /** FTS5 expression that also matches other forms of a Cyrillic word; the same as `exact` for any other word. */
  stemmed: string
}

const quote = (t: string): string => `"${t.replace(/"/ug, ' ').trim()}"`

/** Words and "quoted phrases" -> terms. Every term is quoted, so the user's punctuation is never FTS syntax. */
export function terms(q: string): Term[] {
  const all: Term[] = []
  const kept: Term[] = []
  for (const m of q.matchAll(/"([^"]+)"|(\S+)/ug)) {
    const phrase = m[1] !== undefined
    const t = (m[1] ?? m[2] ?? '').replace(/"/ug, ' ').trim()
    if (!/[\p{L}\p{N}]/u.test(t)) continue
    const parts = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    const last = parts.at(-1) ?? ''
    const st = phrase ? last.toLowerCase() : stem(last)
    const stemmed = st === last.toLowerCase() ? quote(t) : `${quote([...parts.slice(0, -1), st].join(' '))}*`
    const term: Term = { word: t, exact: quote(t), stemmed }
    all.push(term)
    if (phrase || !STOP.has(t.toLowerCase())) kept.push(term)
  }
  return kept.length ? kept : all
}

/** Better (more negative) bm25 first; an older message counts for less, down to half its weight. */
export const blend = (bm25: number, ageDays: number): number => bm25 * (0.5 + 0.5 * 0.5 ** (Math.max(0, ageDays) / HALF_LIFE_DAYS))

function filters(o: SearchOpts): { sql: string; params: (string | number)[] } {
  const sql: string[] = ['m.ts >= ?']
  const params: (string | number)[] = [o.sinceMs]
  if (o.agents.length) { sql.push(`m.agent in (${o.agents.map(() => '?').join(',')})`); params.push(...o.agents) }
  if (o.account !== undefined) { sql.push('lower(s.account) = ?'); params.push(o.account.toLowerCase()) }
  if (o.project !== undefined) { sql.push("lower(s.cwd) like ? escape '\\'"); params.push(`%${o.project.toLowerCase().replace(/[\\%_]/ug, '\\$&')}%`) }
  if (!o.sub) sql.push('m.sub = 0')
  return { sql: sql.join(' and '), params }
}

/** How many messages hold the term, counted up to a cap: enough to tell a rare word from a common one, and cheap. */
function frequency(store: Store, t: Term): number {
  return Number(store.one('select count(*) n from (select rowid from msgs_fts where msgs_fts match ? limit 5000)', t.stemmed)?.['n'] ?? 0)
}

export function search(store: Store, o: SearchOpts, now = Date.now()): SearchResult {
  const ts = terms(o.q)
  if (!ts.length) return { hits: [], mode: 'none', terms: [], dropped: [] }
  const f = filters(o)
  const run = (match: string) => store.all(
    `select m.id, m.agent, m.sid, m.ts, m.sub, bm25(msgs_fts) bm, snippet(msgs_fts, 0, '[', ']', '…', 24) sn, s.account, s.cwd, s.title
     from msgs_fts join msgs m on m.id = msgs_fts.rowid left join sessions s on s.agent = m.agent and s.sid = m.sid
     where msgs_fts match ? and ${f.sql} order by bm25(msgs_fts) limit ${CANDIDATES}`, match, ...f.params)
  // Rows matching all (or, with OR, any) of `use` through the stems; the ones that also match the words as written rank higher.
  const gather = (use: Term[], op: 'AND' | 'OR') => {
    const rows = run(use.map((t) => t.stemmed).join(` ${op} `))
    if (use.every((t) => t.stemmed === t.exact)) return rows.map((r) => ({ r, exact: true }))
    const exactIds = new Set(run(use.map((t) => t.exact).join(` ${op} `)).map((r) => num(r['id'])))
    return rows.map((r) => ({ r, exact: exactIds.has(num(r['id'])) }))
  }
  let mode: Mode = 'all'
  let dropped: Term[] = []
  let rows = gather(ts, 'AND')
  if (!rows.length && ts.length > 1) {
    // Soft AND: a word no chat holds goes first, then (with three words or more) the most common one, one at a time;
    // only when none of that finds a chat does it fall back to any word.
    const freq = new Map(ts.map((t) => [t, frequency(store, t)]))
    const absent = ts.filter((t) => freq.get(t) === 0)
    const tries: Term[][] = []
    if (absent.length > 0 && absent.length < ts.length) tries.push(absent)
    if (ts.length >= 3) for (const t of [...ts].sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0))) if (!absent.includes(t)) tries.push([...absent, t])
    for (const drop of tries) {
      const got = gather(ts.filter((t) => !drop.includes(t)), 'AND')
      if (got.length) { rows = got; mode = 'soft'; dropped = drop; break }
    }
    if (!rows.length) { mode = 'any'; rows = gather(ts, 'OR') }
  }
  const best = new Map<string, Hit>()
  for (const { r, exact } of rows) {
    const agent = str(r['agent']) ?? ''
    const sid = str(r['sid']) ?? ''
    const at = num(r['ts']) ?? 0
    const score = blend((num(r['bm']) ?? 0) * (exact ? EXACT_BOOST : 1), (now - at) / 864e5)
    const key = `${agent}/${sid}`
    const prev = best.get(key)
    const matches = (prev?.matches ?? 0) + 1
    if (prev && score >= prev.score) { prev.matches = matches; continue }
    const cwd = str(r['cwd'])
    const hit: Hit = {
      agent, sid, ts: at, sub: num(r['sub']) === 1, score, matches,
      account: str(r['account']) ?? '', project: cwd === undefined ? '' : tail2(projectOf(cwd)), title: str(r['title']) ?? '', snippet: oneLine(str(r['sn']) ?? ''),
    }
    best.set(key, hit)
  }
  const hits = [...best.values()].sort((a, b) => a.score - b.score).slice(0, o.limit)
  for (const h of hits) if (!h.title) h.title = firstPrompt(store, h.agent, h.sid)
  return { hits, mode: rows.length ? mode : 'none', terms: ts.map((t) => t.word), dropped: dropped.map((t) => t.word) }
}

/** A chat with no title of its own is named by what it was first asked. */
export function firstPrompt(store: Store, agent: string, sid: string): string {
  const r = store.one("select text from msgs where agent=? and sid=? and role='user' and sub=0 order by ts limit 1", agent, sid)
  return cut(oneLine(str(r?.['text']) ?? ''), 60)
}

export interface MsgRow { ts: number; role: string; sub: boolean; text: string }
export interface SessionView { session: SessionRow; total: number; shown: MsgRow[]; first: number; last: number }

/** Chats whose id (CLI or app), or the start of it, is `id`. */
export function findSessions(store: Store, id: string): SessionRow[] {
  const like = `${id.replace(/[\\%_]/ug, '\\$&')}%`
  const seen = new Map<string, SessionRow>()
  for (const r of store.all("select agent, sid from msgs where sid like ? escape '\\' group by agent, sid", like)) {
    const agent = str(r['agent']) ?? ''
    const sid = str(r['sid']) ?? ''
    const s = store.one('select * from sessions where agent=? and sid=?', agent, sid)
    seen.set(`${agent}/${sid}`, s ? toSession(s) : { agent, sid, desktopId: '', account: '', cwd: '', title: '', createdMs: 0, lastMs: 0, archived: false })
  }
  for (const r of store.all("select * from sessions where desktop_id like ? escape '\\'", like)) { const s = toSession(r); seen.set(`${s.agent}/${s.sid}`, s) }
  return [...seen.values()]
}

export function sessionView(store: Store, s: SessionRow, o: { tail: number; grep: string[]; sub: boolean }): SessionView {
  const rows = store.all(`select ts, role, sub, text from msgs where agent=? and sid=? ${o.sub ? '' : 'and sub=0'} order by ts, id`, s.agent, s.sid)
  const all: MsgRow[] = rows.map((r) => ({ ts: num(r['ts']) ?? 0, role: str(r['role']) ?? '', sub: num(r['sub']) === 1, text: str(r['text']) ?? '' }))
  const words = o.grep.map((w) => w.toLowerCase())
  const kept = words.length ? all.filter((m) => words.every((w) => m.text.toLowerCase().includes(w))) : all
  return { session: s, total: all.length, shown: o.tail > 0 ? kept.slice(-o.tail) : kept, first: all[0]?.ts ?? 0, last: all.at(-1)?.ts ?? 0 }
}

/** The last thing a person asked and the last thing the agent answered in a chat (top level only). */
export function lastExchange(store: Store, agent: string, sid: string): { ask: string; reply: string } {
  const rows = store.all("select role, text from msgs where agent=? and sid=? and sub=0 order by ts desc limit 8", agent, sid)
  const pick = (role: string): string => str(rows.find((r) => r['role'] === role)?.['text']) ?? ''
  return { ask: pick('user'), reply: pick('assistant') }
}

/** Chats of one project (worktrees folded in), newest first, for any agent. */
export function projectSessions(store: Store, cwd: string, sinceMs: number): SessionRow[] {
  const root = projectOf(cwd).toLowerCase()
  const rows = store.all(
    `select s.*, (select max(ts) from msgs m where m.agent=s.agent and m.sid=s.sid) lastmsg from sessions s
     where s.cwd is not null and (lower(s.cwd) = ? or lower(s.cwd) like ? escape '\\' or lower(s.cwd) like ? escape '\\')`,
    root, `${root.replace(/[\\%_]/ug, '\\$&')}\\.claude\\worktrees\\%`, `${root.replace(/[\\%_]/ug, '\\$&')}/.claude/worktrees/%`)
  return rows.map((r) => ({ ...toSession(r), lastMs: Math.max(num(r['last_ms']) ?? 0, num(r['lastmsg']) ?? 0) }))
    .filter((s) => s.lastMs >= sinceMs).sort((a, b) => b.lastMs - a.lastMs)
}

