// tg-turn.mts - the headless Telegram turn: `inbox.mts telegram`. The poller (tools/hooks/telegram.ts) saves every message of
// his as telegram/inbound/<update>.json and starts this; it answers them with one lean `claude -p` turn of one long-lived
// session per account and sends the answer as a reply.
//   - nothing is lost: a record is done only once a reply reached Telegram; a limit, a crash, a failed send leave it pending
//     (retried after the reset, or after a pause), and a failed turn saves no session
//   - an album (media_group_id) waits ~1.5 s for its last part and goes as one message
//   - a limit moves the turn to the next account (main, then the accounts in the order they were added); a message that starts
//     "на dev2:" / "on dev2:" runs on that one
//   - a session that outgrows INBOX_TG_CTX_MAX tokens writes a short memory and a new one starts from it
// One run at a time (headless.lock); what arrives during a run is taken by the next round (3 at most), or by a new run.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, closeSync, linkSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { langOf, t } from '../notify/strings.mts'
import { mdToTg, note } from '../notify/render.mts'
import { MAIN, accountEnv, accountsRead, isAuthFailure, isAvailable, isLimit, parseReset } from './tg-accounts.mts'
import type { Account } from './tg-accounts.mts'
import { botOf, exec, fetchAll } from './tg-media.mts'
import type { Ran } from './tg-media.mts'
import { mergeAlbum, normalize } from './tg-normalize.mts'
import { SUMMARY_ASK, clock, contextLines, pathsOf, systemPrompt, turnPrompt, wordsOf } from './tg-prompt.mts'
import type { PromptRec } from './tg-prompt.mts'
import { baseDir, isObj, logAppend, logRead, logTrim, num, readJson, readText, retryClear, retrySet, stateRead, stateWrite, str, tgDir, writeJson } from './tg-store.mts'
import type { State } from './tg-store.mts'
import type { Inbound, InboundFile, TgMessage } from './tg-types.mts'
import { mainCli } from './cli.mts'

const here = dirname(fileURLToPath(import.meta.url))
const pluginRoot = join(here, '..', '..')
const notifyJs = join(pluginRoot, 'hooks', 'notify.mts')

const LOCK_STALE_MS = 10 * 60e3
const TAKEN_STALE_MS = 10 * 60e3
// The hook kills this process at 400 s: media gets MEDIA_MS, the model until MODEL_END_MS, delivery (40 s at most) the rest.
const MEDIA_MS = Number(process.env['INBOX_TG_MEDIA_MS']) || 100e3
const MODEL_END_MS = 330e3
const CALL_MS = 300e3
// If this run is killed, the poller starts the turn again once this long has passed.
const SAFETY_MS = 12 * 60e3
const ALBUM_MS = 1500
const GIVE_UP_MS = 48 * 3600e3
const SESSION_IDLE_MS = 3 * 24 * 3600e3
const BAD_LOGIN_MS = 6 * 3600e3
const TOOLS = 'Read,Glob,Grep,Bash,PowerShell,Write,WebFetch'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })
const ctxMax = (): number => Number(process.env['INBOX_TG_CTX_MAX']) || 100000
const lang = (): 'en' | 'ru' => langOf(readText(join(baseDir(), 'profile.md')))

// ---- the inbound files ----

type Pending = { file: string; rec: InboundFile }

function isTgMessage(value: unknown): value is TgMessage {
  return isObj(value) && typeof value['message_id'] === 'number' && isObj(value['chat'])
}

function asRecord(value: unknown): InboundFile | undefined {
  if (!isObj(value)) return undefined
  const id = num(value['id'])
  if (id === undefined) return undefined
  const raw = value['raw']
  const rec: InboundFile = { id, text: str(value['text']) ?? '', message_id: num(value['message_id']) ?? 0, at: num(value['at']) ?? 0 }
  if (isTgMessage(raw)) rec.raw = raw
  const kind = value['kind']
  if (kind === 'message' || kind === 'edit' || kind === 'reaction' || kind === 'answer') rec.kind = kind
  const about = value['about']
  if (isObj(about) && str(about['item']) !== undefined) rec.about = { item: str(about['item']) ?? '', short: str(about['short']) ?? '', ...(about['answered'] === true ? { answered: true } : {}) }
  for (const key of ['taken', 'done', 'fails', 'until'] as const) {
    const n = num(value[key])
    if (n !== undefined) rec[key] = n
  }
  const reply = value['reply']
  if (isObj(reply) && str(reply['html']) !== undefined && num(reply['to']) !== undefined) rec.reply = { html: str(reply['html']) ?? '', to: num(reply['to']) ?? 0 }
  const reaction = value['reaction']
  if (isObj(reaction) && isObj(reaction['chat']) && num(reaction['message_id']) !== undefined) {
    const emoji = Array.isArray(reaction['new_reaction']) ? reaction['new_reaction'].flatMap((r: unknown) => (isObj(r) && str(r['emoji']) !== undefined ? [str(r['emoji']) ?? ''] : [])) : []
    rec.text = emoji.join(' ')
    rec.message_id = num(reaction['message_id']) ?? rec.message_id
  }
  return rec
}

const inboundDir = (): string => join(tgDir(), 'inbound')
function readPending(now: number): Pending[] {
  const out: Pending[] = []
  let files: string[] = []
  try { files = readdirSync(inboundDir()).filter((f) => f.endsWith('.json')) } catch { return out }
  for (const f of files) {
    const file = join(inboundDir(), f)
    const rec = asRecord(readJson(file))
    if (rec === undefined || rec.done !== undefined) continue
    if (rec.taken !== undefined && now - rec.taken < TAKEN_STALE_MS) continue
    if (rec.until !== undefined && rec.until > now) continue
    out.push({ file, rec })
  }
  return out.sort((a, b) => a.rec.id - b.rec.id)
}
// Temp file and rename: the poller may read it at the same time, and a kill mid-write must not leave a torn record.
const save = (p: Pending): void => { writeJson(p.file, p.rec) }
function release(p: Pending, patch: Partial<InboundFile>): void {
  delete p.rec.taken
  Object.assign(p.rec, patch)
  save(p)
}

/** The lock holds the time of its last heartbeat; the poller (telegram.ts) judges it by the same content and the same ten minutes. */
const lockFresh = (lockFile: string, now: number): boolean => {
  const text = readText(lockFile)
  if (text !== '') return now - Number(text) < LOCK_STALE_MS
  // Empty: a run is writing it this very moment, or was killed between the truncate and the write (2026-12-01): only a young file is a live one.
  try { return now - statSync(lockFile).mtimeMs < 10e3 } catch { return false }
}
function takeLock(lockFile: string): boolean {
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(lockFile, 'wx')
      writeSync(fd, String(Date.now()))
      closeSync(fd)
      return true
    } catch (e) {
      if (!(e instanceof Error) || !('code' in e) || e.code !== 'EEXIST') throw e
      if (lockFresh(lockFile, Date.now())) return false
      // A stale lock goes by rename: of two runs that both found it stale, one rename wins. The loser may have moved a lock the
      // winner has just made, so what it moved is looked at, and a live one is put back.
      const gone = `${lockFile}.stale-${randomUUID()}`
      try { renameSync(lockFile, gone) } catch { return false }
      const live = lockFresh(gone, Date.now())
      if (live) {
        try { linkSync(gone, lockFile) } catch {
          // Someone made a lock meanwhile: that one stands.
        }
      }
      rmSync(gone, { force: true })
      if (live) return false
    }
  }
  return false
}

/** Done records older than 3 days and downloads older than a week go. */
function prune(): void {
  const now = Date.now()
  for (const f of readdirSync(inboundDir())) {
    if (!f.endsWith('.json')) continue
    const rec = asRecord(readJson(join(inboundDir(), f)))
    if (rec?.done !== undefined && now - rec.done > 3 * 24 * 3600e3) rmSync(join(inboundDir(), f), { force: true })
  }
  const media = join(tgDir(), 'media')
  let dirs: string[] = []
  try { dirs = readdirSync(media).filter((d) => /^\d+$/u.test(d)) } catch { return }
  for (const d of dirs) {
    try { if (now - statSync(join(media, d)).mtimeMs > 7 * 24 * 3600e3) rmSync(join(media, d), { recursive: true, force: true }) } catch {
      // Taken by another run.
    }
  }
  logTrim()
}

// ---- one claude call ----

type Call =
  | { kind: 'ok'; text: string; sid: string; ctx: number }
  | { kind: 'limit'; until: number | undefined }
  | { kind: 'auth' }
  | { kind: 'timeout' }
  | { kind: 'crash'; why: string }

function usageOf(value: unknown): number {
  if (!isObj(value)) return 0
  return (num(value['input_tokens']) ?? 0) + (num(value['cache_read_input_tokens']) ?? 0) + (num(value['cache_creation_input_tokens']) ?? 0)
}

/** What a finished `claude -p --output-format json` run means. */
export function classify(ran: Ran, sid: string, now: number): Call {
  if (ran.timedOut) return { kind: 'timeout' }
  if (ran.failed) return { kind: 'crash', why: 'it did not start' }
  let text = ran.stdout.trim()
  let failed = ran.code !== 0
  let used = 0
  let session = sid
  let status429 = false
  try {
    const parsed: unknown = JSON.parse(ran.stdout)
    if (isObj(parsed)) {
      text = str(parsed['result']) ?? ''
      status429 = num(parsed['api_error_status']) === 429
      failed = failed || parsed['is_error'] === true || status429
      used = usageOf(parsed['usage'])
      session = str(parsed['session_id']) ?? sid
    }
  } catch {
    // Not JSON: the plain text stands.
  }
  const said = `${text}\n${ran.stderr}`
  if (status429 || isLimit(said, failed)) return { kind: 'limit', until: parseReset(said, now) }
  if (isAuthFailure(said, failed)) return { kind: 'auth' }
  if (failed) return { kind: 'crash', why: (text === '' ? ran.stderr : text).replace(/\s+/gu, ' ').slice(0, 160) }
  if (text.trim() === '') return { kind: 'crash', why: 'an empty answer' }
  return { kind: 'ok', text, sid: session, ctx: used }
}

function argsFor(sid: string, resume: boolean, tools: string): string[] {
  return [
    '-p', '--output-format', 'json', '--model', process.env['INBOX_TG_MODEL'] ?? 'sonnet', '--permission-mode', 'auto',
    // User settings carry the owner's deny rules and the plugin guard hooks; a turn with Bash and PowerShell needs both. His CLAUDE.md
    // files stay out (CLAUDE_CODE_DISABLE_CLAUDE_MDS, below: 5k tokens a call), and the poller does not start inside the turn (MAKARASTY_TG_TURN).
    '--setting-sources', 'user', '--strict-mcp-config', '--disable-slash-commands', '--system-prompt', systemPrompt(pluginRoot), '--tools', tools,
    ...(resume ? ['--resume', sid] : ['--session-id', sid, '-n', 'Telegram inbox']),
  ]
}
const runClaude = (account: Account, args: readonly string[], prompt: string, timeoutMs: number): Promise<Ran> =>
  exec(mainCli(), args, { cwd: homedir(), env: { ...accountEnv(account), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', MAKARASTY_TG_TURN: '1' }, stdin: prompt, timeoutMs })

/** The memory a full session leaves for the next: a short note written by the session itself. */
async function summarize(account: Account, sid: string, deadline: number): Promise<string | undefined> {
  const left = deadline - Date.now()
  if (left < 30e3) return undefined
  const call = classify(await runClaude(account, argsFor(sid, true, ''), SUMMARY_ASK, Math.min(120e3, left)), sid, Date.now())
  return call.kind === 'ok' ? call.text.trim().slice(0, 2000) : undefined
}

// ---- a turn on one account ----

type Turn = { recs: PromptRec[]; ids: Set<number>; deadline: number; retry: boolean }

async function turnOn(account: Account, turn: Turn): Promise<Call> {
  const now = Date.now()
  let state = stateRead()
  const sess = state.sessions[account.name]
  const idle = sess === undefined || now - sess.lastAt > SESSION_IDLE_MS
  let resume = false
  let sid: string = randomUUID()
  if (sess !== undefined && !idle && sess.ctx < ctxMax()) { resume = true; sid = sess.sid }
  else if (sess !== undefined && !idle) {
    const memory = await summarize(account, sess.sid, turn.deadline)
    // The summary takes minutes: state is read again so an `account reset` made meanwhile is not written back over (2026-12-01).
    if (memory !== undefined) { state = stateRead(); state.summary = { text: memory, at: now }; stateWrite(state) }
  }
  const context = contextLines(logRead(), { since: resume && sess !== undefined ? sess.lastAt : 0, skip: turn.ids, now, budget: 6500 })
  const prompt = turnPrompt(turn.recs, { now, context, retry: turn.retry, ...(resume || state.summary === undefined ? {} : { seed: state.summary.text }) })
  const left = turn.deadline - Date.now()
  if (left < 20e3) return { kind: 'timeout' }
  const call = classify(await runClaude(account, argsFor(sid, resume, TOOLS), prompt, Math.min(CALL_MS, left)), sid, Date.now())
  state = stateRead()
  if (call.kind === 'ok') {
    // The session is kept only when the turn worked; the failure of a first turn leaves nothing behind.
    state.sessions[account.name] = { sid: call.sid, lastAt: Date.now(), ctx: call.ctx, turns: (resume ? (sess?.turns ?? 0) : 0) + 1 }
    state.accounts[account.name] = { ...state.accounts[account.name], lastOk: Date.now() }
  } else if (call.kind === 'limit') state.accounts[account.name] = { ...state.accounts[account.name], limitedUntil: call.until ?? Date.now() + 30 * 60e3 }
  else if (call.kind === 'auth') state.accounts[account.name] = { ...state.accounts[account.name], badUntil: Date.now() + BAD_LOGIN_MS }
  stateWrite(state)
  return call
}

type Outcome =
  | { kind: 'ok'; text: string; account: string; skipped: { name: string; until: number } | undefined }
  | { kind: 'all-limited'; name: string; until: number }
  | { kind: 'timeout' }
  | { kind: 'crash'; why: string }

/** "на dev2: ..." names the account for this turn. */
export function forcedOf(text: string, names: readonly string[]): { name: string; rest: string } | undefined {
  const m = /^\s*(?:на|on)\s+([a-z0-9_-]+)\s*[:,—–-]\s*([\s\S]*)$/iu.exec(text)
  const name = m?.[1]?.toLowerCase()
  const rest = m?.[2]
  return name !== undefined && rest !== undefined && names.includes(name) ? { name, rest } : undefined
}

async function runAccounts(turn: Turn, forced: string | undefined): Promise<Outcome> {
  const all = accountsRead()
  const first = forced === undefined ? undefined : all.find((a) => a.name === forced)
  const order = first === undefined ? all : [first, ...all.filter((a) => a !== first)]
  let skipped: { name: string; until: number } | undefined = undefined
  for (const account of order) {
    const st = stateRead().accounts[account.name]
    const now = Date.now()
    if (!isAvailable(st, now)) { skipped ??= { name: account.name, until: Math.max(st?.limitedUntil ?? 0, st?.badUntil ?? 0) }; continue }
    const call = await turnOn(account, turn)
    if (call.kind === 'ok') return { kind: 'ok', text: call.text, account: account.name, skipped }
    if (call.kind === 'timeout' || call.kind === 'crash') return call
    const until = call.kind === 'limit' ? (call.until ?? now + 30 * 60e3) : now + BAD_LOGIN_MS
    skipped ??= { name: account.name, until }
    // A limit can hit in the middle of a turn: the next account is told that an attempt came before it.
    turn.retry = true
  }
  const state = stateRead()
  let soonest: { name: string; until: number } | undefined = undefined
  for (const a of all) {
    const st = state.accounts[a.name]
    const until = Math.max(st?.limitedUntil ?? 0, st?.badUntil ?? 0)
    if (soonest === undefined || until < soonest.until) soonest = { name: a.name, until }
  }
  return { kind: 'all-limited', name: soonest?.name ?? MAIN, until: soonest?.until ?? Date.now() + 3600e3 }
}

// ---- sending ----

const typing = (): void => { spawn(process.execPath, [notifyJs, 'typing'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined) }
async function deliver(html: string, replyTo: number): Promise<boolean> {
  const ran = await exec(notifyJs, ['send', '--html', ...(replyTo > 0 ? ['--reply-to', String(replyTo)] : [])], { stdin: html, timeoutMs: 40000 })
  return !ran.failed && !ran.timedOut && ran.code === 0
}

function footerOf(out: Extract<Outcome, { kind: 'ok' }>): string {
  if (out.skipped !== undefined && out.account !== out.skipped.name) return note(t(lang(), 'viaAccountFallback', { name: out.account, first: out.skipped.name, time: clock(out.skipped.until, Date.now()) }))
  return out.account === MAIN ? '' : note(t(lang(), 'viaAccount', { name: out.account }))
}

// ---- the round ----

const logText = (i: Inbound): string => [wordsOf(i) === '' ? i.text : wordsOf(i), ...i.media.map((m) => `[${m.kind}${m.transcript === undefined ? '' : `: ${m.transcript}`}]`), ...i.facts].filter((p) => p !== '').join(' ')

async function ingest(batch: readonly Pending[], deadline: number): Promise<{ items: { p: Pending[]; inbound: Inbound; previous: string | undefined }[]; deferred: boolean }> {
  const bot = botOf()
  const botId = bot === undefined ? undefined : Number(bot.token.split(':')[0])
  const bots = new Set(botId === undefined || Number.isNaN(botId) ? [] : [botId])
  const owner = bot === undefined ? undefined : Number(bot.chat)
  const now = Date.now()
  const parsed: { p: Pending; inbound: Inbound }[] = []
  let deferred = false
  for (const p of batch) {
    const rec = p.rec
    if (rec.kind === 'reaction') {
      logAppend({ dir: 'in', id: 0, at: now, text: `he reacted ${rec.text} to #${rec.message_id}`, kind: 'reaction' })
      rec.done = now
      save(p)
      continue
    }
    // A tap or reply that answered a phone question went straight to its chat: without this line the turn thought it unanswered
    // and told him so (2026-12-01: "ты на него пока не ответил" a minute after he had replied to question 3 of 4).
    if (rec.kind === 'answer') {
      logAppend({ dir: 'in', id: 0, at: now, text: `he answered your question #${rec.message_id}${rec.about === undefined ? '' : ` "${rec.about.short}"`}: ${rec.text}`, kind: 'answer', replyTo: rec.message_id })
      rec.done = now
      save(p)
      continue
    }
    const inbound: Inbound = rec.raw === undefined
      ? { messageId: rec.message_id, updateId: rec.id, at: rec.at, edited: false, text: rec.text, links: [], media: [], facts: [] }
      : normalize(rec.raw, rec.id, rec.kind === 'edit', bots, owner)
    if (inbound.at === 0) inbound.at = rec.at
    const got = await fetchAll(inbound, bot, deadline)
    if ((got.transient || got.late) && (rec.fails ?? 0) < 2) {
      // The network failed, or the time for media ran out (what was fetched is kept): a little later, not "I cannot see the picture".
      const wait = got.late ? 5e3 : 60e3
      release(p, { fails: (rec.fails ?? 0) + 1, until: now + wait })
      retrySet(now + wait)
      deferred = true
      continue
    }
    parsed.push({ p, inbound })
  }
  // An album: the parts of one media group are one message.
  const items: { p: Pending[]; inbound: Inbound; previous: string | undefined }[] = []
  for (const entry of parsed) {
    const group = entry.inbound.mediaGroupId
    const last = items[items.length - 1]
    if (group !== undefined && last?.inbound.mediaGroupId === group) {
      last.p.push(entry.p)
      last.inbound = { ...mergeAlbum([last.inbound, entry.inbound]), messageId: entry.inbound.messageId }
    } else items.push({ p: [entry.p], inbound: entry.inbound, previous: undefined })
  }
  const log = logRead()
  for (const item of items) {
    const before = log.find((l) => l.dir === 'in' && l.id === item.inbound.messageId)
    if (item.inbound.edited && before !== undefined) item.previous = before.text
    logAppend({ dir: 'in', id: item.inbound.messageId, at: item.inbound.at > 0 ? item.inbound.at : now, text: logText(item.inbound), files: pathsOf(item.inbound), ...(item.inbound.edited ? { edited: true } : {}), ...(item.inbound.forward === undefined ? {} : { kind: 'forward' }) })
  }
  return { items, deferred }
}

/** His words go to said.jsonl so a chat this turn starts for him has its consent (the poller checked they came from his Telegram id). */
function remember(items: readonly { inbound: Inbound }[], now: number): void {
  const dir = join(baseDir(), 'inbox')
  mkdirSync(dir, { recursive: true })
  for (const { inbound } of items) {
    const words = wordsOf(inbound)
    if (words !== '') appendFileSync(join(dir, 'said.jsonl'), `${JSON.stringify({ at: now, session: 'telegram', via: 'telegram', text: words.slice(0, 4000) })}\n`)
  }
}

/** Settles an album: waits until its last part is older than ALBUM_MS (5 s at most). */
async function settle(now: () => number): Promise<Pending[]> {
  for (let i = 0; i < 12; i++) {
    const batch = readPending(now())
    const open = batch.some((p) => p.rec.raw?.media_group_id !== undefined && now() - p.rec.at < ALBUM_MS)
    if (!open) return batch
    await sleep(400)
  }
  return readPending(now())
}

/** An answer already produced but not delivered: sent again as it is. The model is never asked twice for it. */
async function resend(batch: readonly Pending[]): Promise<boolean> {
  const groups = new Map<string, Pending[]>()
  for (const p of batch) {
    if (p.rec.reply === undefined) continue
    const key = `${p.rec.reply.to}|${p.rec.reply.html}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  let any = false
  for (const group of groups.values()) {
    const reply = group[0]?.rec.reply
    if (reply === undefined) continue
    if (await deliver(reply.html, reply.to)) { for (const p of group) { p.rec.done = Date.now(); save(p) } any = true } else retryLater(group)
  }
  return any
}

async function round(t0: number): Promise<boolean> {
  const batch = await settle(Date.now)
  if (batch.length === 0) return false
  const now = Date.now()
  for (const p of batch) { p.rec.taken = now; save(p) }
  const resent = await resend(batch)
  const fresh = batch.filter((p) => p.rec.reply === undefined)
  if (fresh.length === 0) return resent
  const { items, deferred } = await ingest(fresh, Math.min(Date.now() + MEDIA_MS, t0 + MEDIA_MS + 20e3))
  if (items.length === 0) return !deferred && fresh.some((p) => p.rec.kind === 'reaction' || p.rec.kind === 'answer')
  remember(items, now)
  const names = accountsRead().map((a) => a.name)
  const firstWords = wordsOf(items[0]?.inbound ?? { messageId: 0, updateId: 0, at: 0, edited: false, text: '', links: [], media: [], facts: [] })
  const forced = forcedOf(firstWords, names)
  if (forced !== undefined && items[0] !== undefined) items[0].inbound.text = items[0].inbound.text.replace(/^\s*(?:на|on)\s+[a-z0-9_-]+\s*[:,—–-]\s*/iu, '')
  const recs: PromptRec[] = items.map((i) => ({ inbound: i.inbound, ...(i.p[0]?.rec.about === undefined ? {} : { about: i.p[0].rec.about }), ...(i.previous === undefined ? {} : { previous: i.previous }) }))
  const retry = items.some((i) => i.p.some((p) => (p.rec.fails ?? 0) > 0))
  const turn: Turn = { recs, ids: new Set(items.flatMap((i) => [i.inbound.messageId, ...i.p.map((p) => p.rec.message_id)])), deadline: t0 + MODEL_END_MS, retry }
  typing()
  const beat = setInterval(typing, 4500)
  let out: Outcome
  try { out = await runAccounts(turn, forced?.name) } finally { clearInterval(beat) }
  const all = items.flatMap((i) => i.p)
  const replyTo = items[items.length - 1]?.inbound.messageId ?? 0
  const finish = (): void => { for (const p of all) { p.rec.done = Date.now(); save(p) } }
  if (out.kind === 'ok') {
    const html = mdToTg(out.text) + (footerOf(out) === '' ? '' : `\n${footerOf(out)}`)
    // The answer is kept with the messages before it is sent: a send that fails is retried, the turn is not (its side effects happened once).
    for (const p of all) { p.rec.reply = { html, to: replyTo }; save(p) }
    if (await deliver(html, replyTo)) {
      finish()
      const state = stateRead()
      const sess = state.sessions[out.account]
      // The session has now heard its own answer: what is newer is news to it.
      if (sess !== undefined) { sess.lastAt = Date.now(); stateWrite(state) }
      return true
    }
    return retryLater(all)
  }
  if (out.kind === 'all-limited') {
    const state: State = stateRead()
    const stale = all.filter((p) => Date.now() - p.rec.at > GIVE_UP_MS)
    const waiting = all.filter((p) => !stale.includes(p))
    // One honest message per reset time; the messages stay pending and the poller retries after it, for 48 h at most.
    if (waiting.length > 0 && state.notifiedUntil !== out.until) {
      const said = await deliver(note(t(lang(), 'limitAll', { name: out.name, time: clock(out.until, Date.now()) })), replyTo)
      if (said) { state.notifiedUntil = out.until; stateWrite(state) }
    }
    if (stale.length > 0 && await deliver(note(t(lang(), 'limitExpired')), replyTo)) for (const p of stale) { p.rec.done = Date.now(); save(p) }
    for (const p of waiting) release(p, { until: out.until + 20e3 })
    if (waiting.length > 0) retrySet(out.until + 20e3)
    return false
  }
  // A timeout or a crash: one quiet retry, then he is told.
  if (all.every((p) => (p.rec.fails ?? 0) < 1)) {
    for (const p of all) release(p, { fails: (p.rec.fails ?? 0) + 1, until: Date.now() + 90e3 })
    retrySet(Date.now() + 90e3)
    return false
  }
  const text = out.kind === 'timeout' ? t(lang(), 'failTimeout', { min: Math.round(CALL_MS / 60e3) }) : t(lang(), 'failCrash', { why: out.why })
  if (await deliver(note(text), replyTo)) { finish(); return true }
  return retryLater(all)
}

/** A reply that did not reach Telegram: the messages stay pending, tried again with a growing pause (never for ever: after 48 h they go). */
function retryLater(all: readonly Pending[]): boolean {
  const now = Date.now()
  let next = Infinity
  for (const p of all) {
    const fails = (p.rec.fails ?? 0) + 1
    if (now - p.rec.at > GIVE_UP_MS) { p.rec.done = now; save(p); continue }
    const until = now + Math.min(30 * 60e3, 60e3 * 2 ** Math.min(fails, 5))
    release(p, { fails, until })
    next = Math.min(next, until)
  }
  if (next !== Infinity) retrySet(next)
  return false
}

/** When the poller must come back: the earliest time a message still waiting is ready (none waiting: never). */
function settleRetry(): void {
  const now = Date.now()
  let next = Infinity
  let files: string[] = []
  try { files = readdirSync(inboundDir()).filter((f) => f.endsWith('.json')) } catch { retryClear(); return }
  for (const f of files) {
    const rec = asRecord(readJson(join(inboundDir(), f)))
    if (rec === undefined || rec.done !== undefined) continue
    const ready = rec.until ?? (rec.taken === undefined ? now + 60e3 : rec.taken + TAKEN_STALE_MS)
    next = Math.min(next, ready)
  }
  if (next === Infinity) retryClear()
  else retrySet(next)
}

/** `inbox.mts telegram`. */
export async function telegramTurn(): Promise<number> {
  const tg = tgDir()
  const lockFile = join(tg, 'headless.lock')
  mkdirSync(inboundDir(), { recursive: true })
  if (!takeLock(lockFile)) return 0
  // Until this run has finished, the poller comes back after SAFETY_MS: a run the hook kills at 400 s leaves its messages taken.
  retrySet(Date.now() + SAFETY_MS)
  const t0 = Date.now()
  const touch = (): void => {
    try { writeFileSync(lockFile, String(Date.now())) } catch {
      // The lock is gone: the run ends soon.
    }
  }
  const keep = setInterval(touch, 30e3)
  try {
    prune()
    // A new round only while the run is young: the hook kills it at 400 s, and a round cut off mid-turn would leave its messages taken.
    for (let r = 0; r < 3 && (r === 0 || Date.now() - t0 < 60e3); r++) if (!(await round(t0))) break
    return 0
  } finally {
    clearInterval(keep)
    rmSync(lockFile, { force: true })
    settleRetry()
    // What came during a long round would wait for his next message: a new run takes it now, outside the hook's time limit.
    if (readPending(Date.now()).length > 0 && process.env['INBOX_TG_NO_RELAUNCH'] === undefined) spawn(process.execPath, [join(here, 'inbox.mts'), 'telegram'], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  }
}
