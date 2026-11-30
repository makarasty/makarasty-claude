#!/usr/bin/env node
// history-selftest.mjs - the history index against fixture transcripts in a temp dir (Claude with a subagent file,
// a tool result, a meta line and Cyrillic text; a Desktop chat record; a Codex rollout and an archived one).
// Never reads the machine's real chats.
//
//   node tools/skills/history/history-selftest.mjs
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import * as zlib from 'node:zlib'

const tmp = mkdtempSync(join(tmpdir(), 'history-'))
const cfg = join(tmp, 'cfg')
const prof = join(tmp, 'profiles')
const codex = join(tmp, 'codex')
const proj = join(cfg, 'projects', 'C--work-app')
process.env['CLAUDE_CONFIG_DIR'] = cfg
process.env['HISTORY_PROFILES_DIR'] = prof
process.env['CODEX_HOME'] = codex
process.env['HISTORY_NO_BG'] = '1'
for (const d of [proj, join(prof, 'main', 'claude-code-sessions', 'acc', 'org'), join(prof, 'dev', 'claude-code-sessions', 'acc2', 'org'), join(codex, 'sessions', '2026', '11', '28'), join(codex, 'archived_sessions')]) mkdirSync(d, { recursive: true })

const { Store } = await import('./store.mts')
const { update, takeLock } = await import('./indexer.mts')
const { search, sessionView, findSessions, projectSessions } = await import('./query.mts')
const { claudeAdapter } = await import('./adapters/claude.mts')
const { codexAdapter } = await import('./adapters/codex.mts')
const { historyDir, dbPath } = await import('./store.mts')
import type { Adapter } from './types.mts'
import { isObj, jsonObj } from './util.mts'

let fail = 0
let pass = 0
const check = (name: string, ok: boolean, detail = ''): void => { if (ok) pass++; else fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`) }

const DAY = 864e5
const now = Date.now()
const iso = (ms: number): string => new Date(ms).toISOString()
const S1 = '11111111-1111-4111-8111-111111111111'
const S2 = '22222222-2222-4222-8222-222222222222'
const S3 = '33333333-3333-4333-8333-333333333333'
const S5 = '88888888-8888-4888-8888-888888888888'
const S6 = '77777777-7777-4777-8777-777777777777'
const C1 = '01a22451-0324-7821-b35f-6df618dc8fb3'
const C2 = '01a0a9ab-26da-75f0-8eb0-09f9de1bb1e9'
const j = (o: unknown): string => `${JSON.stringify(o)}\n`
const user = (uuid: string, text: unknown, ts: number, extra = {}): string => j({ parentUuid: null, isSidechain: false, type: 'user', message: { role: 'user', content: text }, uuid, timestamp: iso(ts), cwd: 'C:\\work\\app', ...extra })
const asst = (uuid: string, text: string, ts: number): string => j({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text }] }, uuid, timestamp: iso(ts) })
// How Claude Code really writes a reply: `type` comes after the whole `message`, past the first 400 bytes of the line.
const asstReal = (uuid: string, content: unknown[], ts: number): string => j({ parentUuid: null, isSidechain: false, message: { model: 'm', id: `msg_${uuid}`, type: 'message', role: 'assistant', content: [{ type: 'thinking', thinking: 't'.repeat(700), signature: 's'.repeat(300) }, ...content], usage: {} }, requestId: `req_${uuid}`, type: 'assistant', uuid, timestamp: iso(ts), cwd: 'C:\\work\\app' })

const f1 = join(proj, `${S1}.jsonl`)
writeFileSync(f1,
  j({ type: 'queue-operation', operation: 'enqueue' }) +
  user('u1', 'как работает handoff между аккаунтами? zebra', now - 3 * DAY) +
  asst('a1', 'Handoff передаёт чат на другой аккаунт через zebra-файл.', now - 3 * DAY + 1000) +
  user('u2', [{ type: 'tool_result', tool_use_id: 't', content: 'zebra-in-a-tool-result' }], now - 3 * DAY + 2000) +
  user('u3', 'meta line with zebra', now - 3 * DAY + 3000, { isMeta: true }) +
  j({ type: 'custom-title', customTitle: 'Handoff chat', sessionId: S1 }) +
  j({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: {} }] }, uuid: 'a2', timestamp: iso(now - 3 * DAY + 4000) }))
mkdirSync(join(proj, S1, 'subagents'), { recursive: true })
writeFileSync(join(proj, S1, 'subagents', 'agent-1.jsonl'), asst('s1', 'the subagent found a quokka in the logs', now - 3 * DAY + 5000))
writeFileSync(join(prof, 'main', 'claude-code-sessions', 'acc', 'org', 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'),
  JSON.stringify({ sessionId: 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cliSessionId: S1, title: 'Desktop title one', cwd: 'C:\\work\\app', createdAt: now - 4 * DAY, lastActivityAt: now - 3 * DAY, isArchived: false }))
writeFileSync(join(prof, 'dev', 'claude-code-sessions', 'acc2', 'org', 'local_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json'),
  JSON.stringify({ sessionId: 'local_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', cliSessionId: S2, title: 'Dev account chat', cwd: 'C:\\work\\app\\.claude\\worktrees\\agent-x' }))
// Same text, one a month old and one a day old: the recent one ranks first.
writeFileSync(join(proj, `${S2}.jsonl`), user('o1', 'ranking sample pelican', now - 2 * DAY))
writeFileSync(join(proj, `${S3}.jsonl`), user('o2', 'ranking sample pelican', now - 40 * DAY) +
  asstReal('r1', [{ type: 'text', text: 'the zeppelin decision was final' }], now - 40 * DAY + 1000) +
  asstReal('r2', [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'echo tool-only-gryphon' } }], now - 40 * DAY + 2000))
// Two chats of the same age that say "removed" in two Russian forms; another folder, so the project checks do not count them.
const FAKE_TOKEN = 'ghp_Q7xK2mP9vL4nR8tZ3cW6yB1dF5hJ0sA2eGuI'
writeFileSync(join(proj, `${S5}.jsonl`), user('k1', 'кузнечик убрали', now - 2 * DAY, { cwd: 'C:\\other' }) + user('k1b', 'нужен чат и сервер', now - 2 * DAY + 1000, { cwd: 'C:\\other' }) +
  user('k1c', `my token is ${FAKE_TOKEN} for hamster`, now - 2 * DAY + 2000, { cwd: 'C:\\other' }))
writeFileSync(join(proj, `${S6}.jsonl`), user('k2', 'кузнечик убран', now - 2 * DAY, { cwd: 'C:\\other' }) + user('k2b', 'много чатов и серверов', now - 2 * DAY + 1000, { cwd: 'C:\\other' }) +
  asstReal('k2c', [{ type: 'text', text: `export GITHUB_TOKEN=${FAKE_TOKEN} then the lynx` }], now - 2 * DAY + 2000))
// A file touched today that carries only old messages (a resumed chat): a window filters by message time.
const old = join(proj, '44444444-4444-4444-8444-444444444444.jsonl')
writeFileSync(old, user('o3', 'ancient marmot remark', now - 60 * DAY))
const rollout = (sid: string, ts: number, text: string): string =>
  j({ timestamp: iso(ts), ordinal: 0, type: 'session_meta', payload: { id: sid, cwd: 'C:\\work\\app', model_provider: 'openai' } }) +
  j({ timestamp: iso(ts), ordinal: 1, type: 'response_item', payload: { type: 'message', id: `msg_${sid}_0`, role: 'developer', content: [{ type: 'input_text', text: 'system rules' }] } }) +
  j({ timestamp: iso(ts), ordinal: 2, type: 'response_item', payload: { type: 'message', id: `msg_${sid}_1`, role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for C:\\work' }, { type: 'input_text', text: text }] } }) +
  j({ timestamp: iso(ts), ordinal: 3, type: 'response_item', payload: { type: 'function_call', name: 'shell' } }) +
  j({ timestamp: iso(ts + 1000), ordinal: 4, type: 'response_item', payload: { type: 'message', id: `msg_${sid}_2`, role: 'assistant', content: [{ type: 'output_text', text: 'codex answer about the gazelle migration' }] } })
const cx1 = join(codex, 'sessions', '2026', '11', '28', `rollout-2026-11-28T10-00-00-${C1}.jsonl`)
writeFileSync(cx1, rollout(C1, now - DAY, 'please plan the gazelle migration'))
const zsf = join(codex, 'archived_sessions', `rollout-2026-10-01T10-00-00-${C2}.jsonl.zst`)
writeFileSync(zsf, zlib.zstdCompressSync(Buffer.from(rollout(C2, now - 20 * DAY, 'archived platypus discussion'))))
writeFileSync(join(prof, 'main', 'claude-code-sessions', 'acc', 'org', 'not-a-record.json'), '{}')

const store = new Store()
const all = (): Adapter[] => [claudeAdapter(), codexAdapter()]
const opts = { sinceMs: now - 90 * DAY, budgetMs: 60_000 }
const r1 = update(store, all(), opts)
check('first update reads every file and is not locked', !r1.locked && r1.filesSeen === 9 && r1.filesPending === 0, JSON.stringify(r1))
const n = (sql: string): number => Number(store.one(sql)?.['n'])
check('rows: text only (no tool result, no meta, no tool_use-only)', n("select count(*) n from msgs where sid='" + S1 + "' and sub=0") === 2, String(n("select count(*) n from msgs where sid='" + S1 + "'")))
check('subagent row is flagged', n("select count(*) n from msgs where sid='" + S1 + "' and sub=1") === 1)
check('codex: injected block and developer message skipped, user + assistant kept, archive (zstd) read', n("select count(*) n from msgs where agent='codex'") === 4, String(n("select count(*) n from msgs where agent='codex'")))

const q = (words: string, extra: Partial<Parameters<typeof search>[1]> = {}) => search(store, { q: words, sinceMs: now - 30 * DAY, agents: [], limit: 8, sub: true, ...extra }, now)
const cyr = q('аккаунтами')
check('Cyrillic search finds the chat, joined with its account, title and project', cyr.hits.length === 1 && cyr.hits[0]?.account === 'main' && cyr.hits[0]?.title === 'Desktop title one' && cyr.hits[0]?.project === 'work/app', JSON.stringify(cyr.hits))
check('tool-result and meta text are not searchable', q('zebra').hits.every((h) => h.matches === 2) && q('zebra-in-a-tool-result').hits.length === 0)
const sub = q('quokka')
check('subagent hit is flagged, --no-sub hides it', sub.hits[0]?.sub === true && q('quokka', { sub: false }).hits.length === 0)
check('snippet is short with the match marked', (sub.hits[0]?.snippet.length ?? 999) <= 200 && (sub.hits[0]?.snippet ?? '').includes('[quokka]'), sub.hits[0]?.snippet)
const rank90 = q('pelican', { sinceMs: now - 90 * DAY })
check('equal text, window 90d: both found, recent first', rank90.hits.length === 2 && rank90.hits[0]?.sid === S2 && rank90.hits[1]?.sid === S3, JSON.stringify(rank90.hits.map((h) => h.sid)))
check('--since filters by message time, not file mtime', q('marmot').hits.length === 0 && q('marmot', { sinceMs: now - 90 * DAY }).hits.length === 1)
check('--account keeps only that account', q('pelican', { account: 'dev', sinceMs: now - 90 * DAY }).hits.length === 1 && q('pelican', { account: 'main', sinceMs: now - 90 * DAY }).hits.length === 0)
check('--project matches the folder, worktrees fold into the main project', q('pelican', { project: 'work\\app' }).hits.length === 1 && q('pelican', { project: 'nothing-here' }).hits.length === 0)
check('--agent codex searches Codex only', q('gazelle', { agents: ['codex'] }).hits.length === 2 && q('gazelle', { agents: ['claude'] }).hits.length === 0 && q('platypus').hits[0]?.agent === 'codex')
check('words not in one chat fall back to any-word mode', q('quokka gazelle').mode === 'any' && q('quokka gazelle').hits.length === 3)
const wide90 = { sinceMs: now - 90 * DAY }
check('a reply written the way Claude Code writes it (type after message) is indexed, a tool-call-only one is not', q('zeppelin', wide90).hits[0]?.sid === S3 && n("select count(*) n from msgs where sid='" + S3 + "' and role='assistant'") === 1 && q('tool-only-gryphon', wide90).hits.length === 0)
check('stem: a Cyrillic word finds its other forms', q('убрали', wide90).hits.length === 2 && q('убрать', wide90).hits.length === 2)
check('stem: the form written ranks above the other forms', q('убрали', wide90).hits[0]?.sid === S5, JSON.stringify(q('убрали', wide90).hits.map((h) => h.sid.slice(0, 2))))
check('stem: a Latin word is not stemmed', q('pelica', wide90).hits.length === 0)
check('stop words are dropped before the words are joined', q('почему убрали кузнечик', wide90).mode === 'all' && q('почему убрали кузнечик', wide90).hits.length === 2)
const soft = q('кузнечик убрали pelican', wide90)
check('soft AND: three words never together drop the most common one that still finds a chat', soft.mode === 'soft' && soft.dropped.join() === 'pelican' && soft.hits.length === 2, JSON.stringify(soft.dropped))
const absent = q('кузнечик zzzabsent', wide90)
check('soft AND: a word no chat holds is dropped at once, even with two words', absent.mode === 'soft' && absent.dropped.join() === 'zzzabsent' && absent.hits.length === 2)

// Incremental: an append is read from the old end only.
const calls: number[] = []
const spy = (a: Adapter): Adapter => ({ ...a, parse: (f, from, d, m) => { if (f.path === f1) calls.push(from); return a.parse(f, from, d, m) } })
const sizeBefore = statSync(f1).size
appendFileSync(f1, user('u9', 'новое сообщение про narwhal', now - 1000) + user('u10', 'second narwhal line', now - 500))
const r2 = update(store, [spy(claudeAdapter()), codexAdapter()], opts)
check('append: only the new lines are read, from the stored offset', r2.rowsAdded === 2 && calls.length === 1 && calls[0] === sizeBefore, `${JSON.stringify(r2)} ${calls.join()}`)
const r3 = update(store, all(), opts)
check('nothing changed: nothing read', r3.rowsAdded === 0 && r3.filesReset === 0)
// An unfinished last line is not consumed; once it is finished it is read.
appendFileSync(f1, '{"type":"user","message":{"role":"user","content":"half')
check('a half-written last line adds nothing', update(store, all(), opts).rowsAdded === 0)
appendFileSync(f1, `a line"},"uuid":"u11","timestamp":"${iso(now)}"}\n`)
check('the finished line is read next time', update(store, all(), opts).rowsAdded === 1)
// Truncated or replaced: that file is read again from the start.
writeFileSync(f1, user('t1', 'replacement text about a capybara', now - 3 * DAY))
const r4 = update(store, all(), opts)
check('shrunk file: re-read from the start, old rows gone', r4.filesReset === 1 && q('capybara', { sinceMs: now - 90 * DAY }).hits.length === 1 && q('narwhal', { sinceMs: now - 90 * DAY }).hits.length === 0, JSON.stringify(r4))
rmSync(old)
const r5 = update(store, all(), opts)
check('deleted file: its rows are dropped', r5.filesDropped === 1 && q('marmot', { sinceMs: now - 90 * DAY }).hits.length === 0, JSON.stringify(r5))
// A file of the same name that is a different file (a longer one with other content) is also read again.
writeFileSync(f1, user('t2', 'a different and much longer replacement text about a wombat '.repeat(8), now - 3 * DAY))
check('replaced by a longer different file: re-read', update(store, all(), opts).filesReset === 1 && q('wombat', { sinceMs: now - 90 * DAY }).hits.length === 1)

// Budget and lock.
const late = join(proj, '55555555-5555-4555-8555-555555555555.jsonl')
writeFileSync(late, user('l1', 'late file about an ibex', now - 1000))
const r6 = update(store, all(), { ...opts, budgetMs: 0 })
check('past the budget: nothing is read and the file is counted as pending', r6.filesPending >= 1 && q('ibex').hits.length === 0, JSON.stringify(r6))
mkdirSync(historyDir(), { recursive: true })
writeFileSync(join(historyDir(), 'index.lock'), JSON.stringify({ pid: process.pid, at: Date.now() }))
check('a live lock: the second indexer does not run', update(store, all(), opts).locked)
check('takeLock refuses while the lock is live', takeLock() === undefined)
writeFileSync(join(historyDir(), 'index.lock'), JSON.stringify({ pid: 2_000_000, at: Date.now() }))
const release = takeLock()
check('a lock of a dead process is taken over', release !== undefined)
release?.()
check('and released', !update(store, all(), opts).locked && q('ibex').hits.length === 1)

// Session view.
// A chat record the app changed is picked up by the next update without re-reading the unchanged ones.
writeFileSync(join(prof, 'main', 'claude-code-sessions', 'acc', 'org', 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'),
  JSON.stringify({ sessionId: 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cliSessionId: S1, title: 'Renamed in the app', cwd: 'C:\\work\\app', createdAt: now - 4 * DAY, lastActivityAt: now - 3 * DAY }))
update(store, all(), opts)
check('a renamed chat gets its new title on the next update', findSessions(store, S1.slice(0, 8))[0]?.title === 'Renamed in the app')
const sv = findSessions(store, S1.slice(0, 8))
check('session found by id prefix and by the app id', sv.length === 1 && findSessions(store, 'local_aaaa').length === 1, JSON.stringify(sv))
const first = sv[0]
if (first) {
  const v = sessionView(store, first, { tail: 40, grep: [], sub: false })
  check('session view: top-level messages only, tail applies', v.total === 1 && v.shown.length === 1)
  check('session view with the subagent', sessionView(store, first, { tail: 40, grep: [], sub: true }).total === 2)
  check('session grep keeps matching messages', sessionView(store, first, { tail: 40, grep: ['WOMBAT'], sub: false }).shown.length === 1 && sessionView(store, first, { tail: 40, grep: ['nope'], sub: false }).shown.length === 0)
}
check('project sessions: both agents, worktree folded into the project', projectSessions(store, 'C:\\work\\app', now - 90 * DAY).map((s) => s.agent).sort().join() === 'claude,claude,claude,codex,codex', projectSessions(store, 'C:\\work\\app', now - 90 * DAY).map((s) => s.agent + s.sid.slice(0, 2)).join())
store.close()

// The CLI end to end.
const cli = (args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, 'history.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, HISTORY_NO_UPDATE: '' } })
const c1 = cli(['search', 'quokka', '--since', '90d'])
check('CLI search: one line per chat with agent/account, project, title, id, time, snippet', c1.status === 0 && /^claude\/main \| work\/app \| "Renamed in the app" 11111111 \| \d{4}-\d\d-\d\d \d\d:\d\d \| subagent \| .*\[quokka\]/um.test(c1.stdout), c1.stdout + c1.stderr)
const c2 = jsonObj(cli(['search', 'platypus', '--json', '--agent', 'codex', '--since', '90d']).stdout)
const c2hits = Array.isArray(c2?.['hits']) ? c2['hits'].filter(isObj) : []
check('CLI search --json', c2hits.length === 1 && c2hits[0]?.['sid'] === C2, JSON.stringify(c2))
const c3 = cli(['session', '11111111', '--grep', 'wombat', '--chars', '40'])
const c4 = cli(['session', '11111111', '--grep', 'quokka'])
check('CLI session --grep also reads subagent messages', c4.stdout.includes('assistant subagent] the subagent found a quokka'), c4.stdout)
check('CLI session --grep truncates each message', c3.status === 0 && /^\[\d{4}-.* user\] .{1,40}$/um.test(c3.stdout) && c3.stdout.includes('with "wombat"'), c3.stdout + c3.stderr)
const w1 = cli(['search', 'zeppelin'])
check('CLI: nothing in the default 30 days, so older chats are searched and the answer says so', w1.status === 0 && w1.stdout.includes('no chat with all the words in the last 30d; nearest across the whole index') && w1.stdout.includes('[zeppelin]'), w1.stdout + w1.stderr)
const w2 = jsonObj(cli(['search', 'zeppelin', '--json']).stdout)
check('CLI --json says the window was widened', w2?.['widened'] === true && w2['mode'] === 'all', JSON.stringify(w2).slice(0, 200))
const w3 = cli(['search', 'кузнечик убрали pelican', '--since', '90d'])
check('CLI: a soft match names the words it left out', w3.stdout.includes('matched without "pelican"'), w3.stdout)
check('CLI: an explicit window that has hits is not widened', !cli(['search', 'quokka', '--since', '90d']).stdout.includes('all history'))
check('CLI bad --since is a usage error', cli(['search', 'x', '--since', 'soon']).status === 2)
check('CLI stats names both agents', /claude: .*\n.*codex: /us.test(cli(['stats']).stdout))
// Speed: a recent index answers at once and does not update first; an old one is updated before answering.
const fresh = join(proj, '66666666-6666-4666-8666-666666666666.jsonl')
writeFileSync(fresh, user('f1', 'brand new text about a lemur', Date.now() - 1000))
const ageIndex = (ms: number): void => { const st = new Store(); st.setMeta('updated_ms', String(Date.now() - ms)); st.close() }
ageIndex(5_000)
const quick = cli(['search', 'lemur'])
check('a recent index answers at once, without reading the new file', quick.status === 0 && quick.stdout.startsWith('0 chats'), quick.stdout)
ageIndex(120_000)
const behind = cli(['search', 'lemur'])
check('an index two minutes behind answers from itself and says how far behind', !behind.stdout.includes('[lemur]') && behind.stdout.includes('индекс отстаёт на 2 мин'), behind.stdout)
ageIndex(11 * 60_000)
const slow = cli(['search', 'lemur'])
check('an index over ten minutes old is updated before answering', slow.stdout.includes('[lemur]') && !slow.stdout.includes('отстаёт'), slow.stdout)
const wide = cli(['search', 'marmot', '--since', 'all'])
check('a window the index never covered is updated before answering', wide.status === 0, wide.stdout + wide.stderr)


// The index file is named by its format version; a file of an older format beside it is neither read nor changed.
const legacy = join(historyDir(), 'index.db')
writeFileSync(legacy, 'an index of the old format')
const lg = cli(['search', 'hamster', '--since', '90d'])
check('the index lives in a file named by its version; an older index.db is left alone', basename(dbPath()) === 'index-v2.db' && lg.status === 0 && readFileSync(legacy, 'utf8') === 'an index of the old format', lg.stdout + lg.stderr)

const st2 = new Store()
const q2 = (words: string, extra: Partial<Parameters<typeof search>[1]> = {}) => search(st2, { q: words, sinceMs: now - 90 * DAY, agents: [], limit: 8, sub: true, ...extra }, now)
const same4 = (w: string): number => q2(w).hits.length
check('stem: forms of a 4+ letter word find each other both ways (чата, чаты, чатов)', same4('чата') === 2 && same4('чаты') === 2 && same4('чатов') === 2, [same4('чата'), same4('чаты'), same4('чатов')].join())
check('stem: сервер and серверов find each other, the word written ranks first', same4('сервер') === 2 && same4('серверов') === 2 && q2('сервер').hits[0]?.sid === S5 && q2('серверов').hits[0]?.sid === S6)
check('stem: a 3-letter word stays exact', same4('чат') === 1 && q2('чат').hits[0]?.sid === S5)
const sf = q2('wombat pelican', { account: 'main' })
check('soft AND: a word absent under the same filters (account) is dropped; the same word exists in other accounts', sf.mode === 'soft' && sf.dropped.join() === 'pelican' && sf.hits[0]?.sid === S1, JSON.stringify([sf.mode, sf.dropped]))
check('soft AND never drops two words: two absent ones go to any-word mode', q2('zzzone zzztwo кузнечик').mode === 'any' && q2('zzzone zzztwo кузнечик').dropped.length === 0)
const many = q2('alpha beta gamma delta epsilon zeta eta theta iota kappa')
check('more than 8 words: the rest is ignored and named', many.terms.length === 8 && many.ignored.join() === 'iota,kappa', JSON.stringify(many.ignored))
check('stop words are found through punctuation', q2('Почему, убрали? кузнечик').mode === 'all' && q2('Почему, убрали? кузнечик').hits.length === 2)
check('secrets are masked before they enter the index: a user line and a model reply', Number(st2.one("select count(*) n from msgs where text like '%Q7xK2mP9%'")?.['n']) === 0 && q2('hamster').hits.length === 1 && q2('lynx').hits.length === 1 && !(q2('hamster').hits[0]?.snippet ?? '').includes('Q7xK2'), JSON.stringify(q2('hamster').hits.map((h) => h.snippet)))
st2.close()
const nearest = cli(['search', 'quokka', '--since', '1d'])
check('an explicit window with nothing in it is widened over the index, and the heading says so', nearest.stdout.includes('no chat with all the words in the last 1d; nearest across the whole index') && nearest.stdout.includes('[quokka]'), nearest.stdout)
check('an explicit window that has a (partial) answer is kept', !cli(['search', 'quokka', 'gazelle', '--since', '90d']).stdout.includes('nearest across'))
check('more than 8 words: the CLI says which were left out', cli(['search', 'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', '--since', '90d']).stdout.includes('only the first 8 words were searched; left out: iota kappa'))
// A miss must not start indexing: this chat is older than the window and its file is not in the index.
const S10 = '10101010-1010-4010-8010-101010101010'
const f10 = join(proj, `${S10}.jsonl`)
writeFileSync(f10, user('z1', 'a lone quetzal long ago', now - 60 * DAY))
utimesSync(f10, new Date(now - 60 * DAY), new Date(now - 60 * DAY))
const miss = cli(['search', 'quetzal'])
const idx = new Store()
check('a miss searches only what the index holds: it does not read older files, and says where the index starts', miss.stdout.startsWith('0 chats') && miss.stdout.includes('the index reaches back to') && Number(idx.one("select count(*) n from msgs where sid='" + S10 + "'")?.['n']) === 0, miss.stdout)
idx.close()
check('after update --since all the chat is found', cli(['update', '--since', 'all']).status === 0 && cli(['search', 'quetzal']).stdout.includes('[quetzal]'))
// The lock: only its owner removes it, and a stale one is removed by one breaker at a time.
const lockFile = join(historyDir(), 'index.lock')
const mine = takeLock()
writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: Date.now(), token: 'someone-else' }))
mine?.()
check('release never removes a lock another process made', mine !== undefined && existsSync(lockFile) && readFileSync(lockFile, 'utf8').includes('someone-else'))
unlinkSync(lockFile)
writeFileSync(lockFile, JSON.stringify({ pid: 2_000_000, at: Date.now() }))
writeFileSync(`${lockFile}.break`, JSON.stringify({ pid: process.pid, at: Date.now() }))
check('a stale lock is not taken over while another breaker is at work', takeLock() === undefined && existsSync(lockFile))
unlinkSync(`${lockFile}.break`)
const again = takeLock()
check('the same stale lock is taken over once the breaker is gone, and no break file is left', again !== undefined && !existsSync(`${lockFile}.break`))
again?.()

rmSync(tmp, { recursive: true, force: true })
console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
