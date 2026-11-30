#!/usr/bin/env node
// history.mjs - search what was said in past chats, across every Claude account and every other agent installed
// here (Codex today), without reading transcripts.
//
//   node history.mjs search <words> [--since 30d|all] [--agent claude,codex] [--account main] [--project <text>]
//                                   [--limit 8] [--no-sub] [--json]
//   node history.mjs session <id> [--tail 40] [--grep <words>] [--chars 400] [--sub] [--json]
//   node history.mjs update [--since 30d|all] [--agent claude,codex] [--quiet]
//   node history.mjs stats
//
// The index is ${CLAUDE_CONFIG_DIR:-~/.claude}/makarasty/history/index.db. search and session first bring it up to date
// for about 3 s (newest files first); past that they use it as it is and say how stale it is.
import { statSync } from 'node:fs'
import { allAdapters } from './adapters/index.mts'
import { update } from './indexer.mts'
import { DEFAULT_BUDGET_MS, openFresh } from './lib.mts'
import { findSessions, search, sessionView, type Mode, type SearchResult } from './query.mts'
import { dbPath, Store, type SessionRow } from './store.mts'
import { cut, envFlag, num, oneLine, parseSince, projectOf, stamp, str, tail2 } from './util.mts'

interface Args { verb: string; words: string[]; flags: Map<string, string> }
const VALUE = new Set(['since', 'agent', 'account', 'project', 'limit', 'tail', 'grep', 'chars'])

function parseArgs(argv: string[]): Args {
  const [verb = '', ...rest] = argv
  const words: string[] = []
  const flags = new Map<string, string>()
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? ''
    if (!a.startsWith('--')) { words.push(a); continue }
    const k = a.slice(2)
    flags.set(k, VALUE.has(k) ? (rest[++i] ?? '') : 'true')
  }
  return { verb, words, flags }
}

const shortId = (agent: string, sid: string): string => sid.slice(0, agent === 'claude' ? 8 : 13)
const label = (s: { agent: string; account: string }): string => (s.account ? `${s.agent}/${s.account}` : s.agent)
const csv = (v: string | undefined): string[] => (v === undefined ? [] : v.split(',').map((x) => x.trim()).filter(Boolean))
const out = (s: string): void => { process.stdout.write(`${s}\n`) }
const fail = (s: string, code = 2): never => { process.stderr.write(`${s}\n`); process.exit(code) }

function sinceOf(a: Args): number {
  const v = a.flags.get('since') ?? '30d'
  return parseSince(v) ?? fail(`--since takes 30d, 12h, 2w or all, not "${v}"`)
}
const intFlag = (a: Args, k: string, d: number): number => {
  const v = a.flags.get(k)
  if (v === undefined) return d
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 ? n : fail(`--${k} takes a whole number`)
}

/** Smaller is a better answer: every word found, some words left out, any word, nothing. */
const MODE_RANK: Record<Mode, number> = { all: 0, soft: 1, any: 2, none: 3 }

function cmdSearch(a: Args): void {
  const q = a.words.join(' ')
  if (!q.trim()) fail('usage: history.mjs search <words> [--since 30d|all] [--agent claude,codex] [--account main] [--project <text>] [--limit 8] [--json]')
  const sinceMs = sinceOf(a)
  const agents = csv(a.flags.get('agent'))
  const run = (since: number): { r: SearchResult; note: string } => {
    const { store, note } = openFresh(since, DEFAULT_BUDGET_MS, agents)
    try {
      return { r: search(store, { q, sinceMs: since, agents, account: a.flags.get('account'), project: a.flags.get('project'), limit: intFlag(a, 'limit', 8), sub: !a.flags.has('no-sub') }), note }
    } finally { store.close() }
  }
  let { r, note } = run(sinceMs)
  // A window that has no chat with every word: older chats are looked at too, and a fuller match there wins; the answer says so.
  let widened = false
  if (sinceMs > 0 && r.mode !== 'all') {
    const w = run(0)
    if (MODE_RANK[w.r.mode] < MODE_RANK[r.mode]) { r = w.r; note = w.note; widened = true }
  }
  if (a.flags.has('json')) { out(JSON.stringify({ mode: r.mode, dropped: r.dropped, widened, hits: r.hits, note })); return }
  const window = widened ? 'all history, nothing in the last ' + (a.flags.get('since') ?? '30d') : (a.flags.get('since') ?? '30d')
  const how = r.mode === 'any' ? ', no chat had all the words' : r.mode === 'soft' ? `, no chat had all the words: matched without ${r.dropped.map((t) => `"${t}"`).join(', ')}` : ''
  out(`${r.hits.length} chats match ${r.terms.filter((t) => !r.dropped.includes(t)).map((t) => `"${t}"`).join(r.mode === 'any' ? ' or ' : ' ')} (${window}${how})`)
  for (const h of r.hits) {
    out(`${label(h)} | ${h.project || '-'} | "${cut(h.title || '(untitled)', 60)}" ${shortId(h.agent, h.sid)} | ${stamp(h.ts)}${h.sub ? ' | subagent' : ''}${h.matches > 1 ? ` | ${h.matches} msgs` : ''} | ${cut(h.snippet, 200)}`)
  }
  if (r.hits.length) out('read one: node history.mjs session <id> --grep <word>')
  if (note) out(note)
}

function describe(s: SessionRow): string {
  return `${label(s)} | ${s.cwd ? tail2(projectOf(s.cwd)) : '-'} | "${cut(s.title || '(untitled)', 60)}" ${shortId(s.agent, s.sid)}`
}

function cmdSession(a: Args): void {
  const id = a.words[0]
  if (id === undefined) fail('usage: history.mjs session <id> [--tail 40] [--grep <words>] [--chars 400] [--sub] [--json]')
  const { store, note } = openFresh(parseSince('30d') ?? 0, DEFAULT_BUDGET_MS)
  try {
    let found = findSessions(store, id ?? '')
    // An id from an older chat: widen the window once, newest files first, before giving up.
    if (!found.length && !envFlag('HISTORY_NO_UPDATE')) { update(store, allAdapters(), { sinceMs: 0, budgetMs: 8000 }); found = findSessions(store, id ?? '') }
    if (!found.length) { out(`no chat with an id starting "${id}" in the index${note ? `\n${note}` : ''}`); process.exit(1) }
    if (found.length > 1) { out(`${found.length} chats start with "${id}", give more of the id:`); for (const s of found.slice(0, 10)) out(describe(s)); process.exit(2) }
    const s = found[0]
    if (!s) return
    const chars = intFlag(a, 'chars', 400)
    const grepWords = (a.flags.get('grep') ?? '').split(/\s+/u).filter(Boolean)
    // A grep looks everywhere the search did, subagent messages included; a plain read shows the main chat only.
    const v = sessionView(store, s, { tail: intFlag(a, 'tail', 40), grep: grepWords, sub: a.flags.has('sub') || grepWords.length > 0 })
    if (a.flags.has('json')) { out(JSON.stringify({ session: s, total: v.total, messages: v.shown.map((m) => ({ ...m, text: cut(m.text, chars) })), note })); return }
    const grep = a.flags.get('grep')
    out(`${describe(s)} | ${stamp(v.first)} to ${stamp(v.last)} | ${v.total} messages${grep === undefined ? '' : `, ${v.shown.length} with "${grep}"`}${v.shown.length < v.total && grep === undefined ? `, last ${v.shown.length}` : ''}`)
    for (const m of v.shown) out(`[${stamp(m.ts)} ${m.role}${m.sub ? ' subagent' : ''}] ${cut(oneLine(m.text), chars)}`)
    if (note) out(note)
  } finally { store.close() }
}

function cmdUpdate(a: Args): void {
  const sinceMs = sinceOf(a)
  const t0 = Date.now()
  const store = new Store()
  try {
    const r = update(store, allAdapters(), { sinceMs, budgetMs: 10 * 60e3, agents: csv(a.flags.get('agent')) })
    if (a.flags.has('quiet')) return
    out(r.locked ? 'another update is running; nothing done' : `updated: ${r.filesSeen} files in the window, ${r.rowsAdded} new messages, ${r.filesReset} re-read from the start, ${r.filesDropped} dropped, ${r.filesPending} still pending, ${((Date.now() - t0) / 1000).toFixed(1)} s, peak memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`)
  } finally { store.close() }
}

function cmdStats(): void {
  const store = new Store()
  try {
    const at = num(Number(store.getMeta('updated_ms'))) ?? 0
    const windowSince = num(Number(store.getMeta('window_since_ms'))) ?? 0
    out(`index ${dbPath()}: ${(statSync(dbPath()).size / 1e6).toFixed(1)} MB, updated ${at ? stamp(at) : 'never'}, window since ${windowSince > 0 ? stamp(windowSince) : 'all'}`)
    for (const r of store.all('select agent, count(*) rows, count(distinct sid) chats, min(ts) oldest, max(ts) newest from msgs group by agent')) {
      const agent = str(r['agent']) ?? ''
      const files = store.files(agent).length
      out(`${agent}: ${files} files, ${num(r['chats'])} chats, ${num(r['rows'])} messages, ${stamp(num(r['oldest']) ?? 0)} to ${stamp(num(r['newest']) ?? 0)}`)
      const sk = store.getMeta(`skipped_${agent}`)
      if (sk !== undefined && sk !== '{}') out(`  skipped: ${sk}`)
    }
  } finally { store.close() }
}

const a = parseArgs(process.argv.slice(2))
switch (a.verb) {
  case 'search': cmdSearch(a); break
  case 'session': cmdSession(a); break
  case 'update': cmdUpdate(a); break
  case 'stats': cmdStats(); break
  default: fail('usage: history.mjs search <words> | session <id> | update | stats')
}
