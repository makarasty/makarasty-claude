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
export interface SearchResult {
  hits: Hit[]
  mode: Mode
  terms: string[]
  /** The one word `soft` mode left out. */
  dropped: string[]
  /** Words past the first MAX_TERMS, which were not searched. */
  ignored: string[]
}
/** More words than this are a sentence, not a search; each one is also a join. */
export const MAX_TERMS = 8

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

/**
 * What a Cyrillic word of 4+ letters is searched by, as a prefix: the word without its ending when one is cut (3+ letters
 * must stay), else the word itself. So чата, чаты and чатов meet on чат*, and сервер and серверов on сервер*; both
 * directions work because a word with no ending is a prefix of its own forms. Shorter words and other scripts come back
 * unchanged and are matched exactly.
 */
export function stem(word: string): string {
  const w = word.toLowerCase()
  if (w.length < 4 || !CYRILLIC.test(w)) return w
  for (const e of ENDINGS) if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length)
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
    const prefix = !phrase && last.length >= 4 && CYRILLIC.test(last)
    const stemmed = prefix ? `${quote([...parts.slice(0, -1), stem(last)].join(' '))}*` : quote(t)
    const term: Term = { word: t, exact: quote(t), stemmed }
    all.push(term)
    if (phrase || !STOP.has(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''))) kept.push(term)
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

export function search(store: Store, o: SearchOpts, now = Date.now()): SearchResult {
  const all = terms(o.q)
  const ts = all.slice(0, MAX_TERMS)
  const ignored = all.slice(MAX_TERMS).map((t) => t.word)
  if (!ts.length) return { hits: [], mode: 'none', terms: [], dropped: [], ignored }
  const f = filters(o)
  const from = 'from msgs_fts join msgs m on m.id = msgs_fts.rowid left join sessions s on s.agent = m.agent and s.sid = m.sid'
  const run = (match: string) => store.all(
    `select m.id, m.agent, m.sid, m.ts, m.sub, bm25(msgs_fts) bm, snippet(msgs_fts, 0, '[', ']', '…', 24) sn, s.account, s.cwd, s.title
     ${from} where msgs_fts match ? and ${f.sql} order by bm25(msgs_fts) limit ${CANDIDATES}`, match, ...f.params)
  // Counted under the same window, agent, account and project as the search, up to a cap: enough to tell a rare word from a common one.
  const frequency = (t: Term): number => Number(store.one(`select count(*) n from (select m.id ${from} where msgs_fts match ? and ${f.sql} limit 5000)`, t.stemmed, ...f.params)?.['n'] ?? 0)
  // Rows matching all (or, with OR, any) of `use` through the stems; the ones that also match the words as written rank higher.
  const gather = (use: Term[], op: 'AND' | 'OR') => {
    const rows = run(use.map((t) => t.stemmed).join(` ${op} `))
    if (use.every((t) => t.stemmed === t.exact)) return rows.map((r) => ({ r, exact: true }))
    const exactIds = new Set(run(use.map((t) => t.exact).join(` ${op} `)).map((r) => num(r['id'])))
    return rows.map((r) => ({ r, exact: exactIds.has(num(r['id'])) }))
  }
  let mode: Mode = 'all'
  let dropped: Term | undefined
  let rows = gather(ts, 'AND')
  if (!rows.length && ts.length > 1) {
    // Soft AND drops one word, never more: a word no chat holds first, then (with three words or more) the most common
    // one, one at a time. Only when none of that finds a chat does it fall back to any word.
    const freq = new Map(ts.map((t) => [t, frequency(t)]))
    const absent = ts.filter((t) => freq.get(t) === 0)
    const tries = absent.length > 0 ? (absent.length === 1 ? absent : []) : ts.length >= 3 ? [...ts].sort((x, y) => (freq.get(y) ?? 0) - (freq.get(x) ?? 0)) : []
    for (const drop of tries) {
      const got = gather(ts.filter((t) => t !== drop), 'AND')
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
  return { hits, mode: rows.length ? mode : 'none', terms: ts.map((t) => t.word), dropped: dropped ? [dropped.word] : [], ignored }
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

