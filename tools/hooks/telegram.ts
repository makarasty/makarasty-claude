import type { EngineInterface } from 'claude-code'
import { explainPrompt, isTelegramPrompt, STALE_MS, TG_PROMPT, telegramWords, type Item } from '../skills/inbox/core.mts'
import { collapsed, esc, explainHtml, helpHtml, needsRich, note, phoneKeyboard, statusHtml, tgText, withPictures } from '../skills/notify/render.mts'
import { STRINGS, langOf, t } from '../skills/notify/strings.mts'
import type { InboundFile, TgUpdate } from '../skills/inbox/tg-types.mts'
import { writeHeard, type Pair } from './consent.ts'
import { filled, has, nodeEnv } from './narrow.mts'

// The Telegram side of notify, read inside the hook engine: `$.http.fetch`, so polling starts no process. Every chat with
// the inbox on runs a 1 s timer here (startTelegram, from inbox.ts), its own: the inbox timer can be busy for a minute
// (an explanation, a push), and a tap waited minutes behind it (2026-11-17). One chat leads: it holds a long poll
// (getUpdates timeout 20), so a tap arrives within a second, and renews its lease before each one; another chat takes
// over once the lease is 30 s old (the leader closed or crashed). Where the engine cannot hold a long request, short
// polls every 2 s. The person's taps answer inbox items, "❔ Подробнее" writes the explanation on demand. A text he writes
// as a Reply to an open question answers it; a plain message while questions wait goes to a small model that says which
// question it answers (routePlain), and what no question takes goes to the headless inbox turn (`inbox.mts telegram`),
// never into a chat. /start and the debug /status are answered here with no model. Layout under <config>/makarasty/telegram/:
//   polled          "<ms> <session>": the lease; the writer reads it back and polls only if it is still his
//   offset, lastok  getUpdates offset; when a poll last worked (a gap over 23 h is told: Telegram keeps updates 24 h)
//   seen.json       the last 300 update ids, written before an update's effects, so a second poller skips them
//   log.json        the last 100 handled updates: when the poll returned, how long handling took (the latency record)
//   asks/<msg>.json an open ask on the phone (notify.mts ask writes it): item, html, short, options, reply, at; q + of (one of
//                   several questions, one message each), multi + sel (ticks), later (a "Later" button), best (the starred
//                   option), media (the file_id of each picture), more, closed (ms)
//   partial/<item>.json  the picks made so far on a dialog of several questions; <item>.json.told: those already told to the chat
//   inbound/<update>.json  a message for the headless inbox, saved as Telegram sent it (`raw`: every kind, edits and
//                   reactions included; the turn downloads the files and tells the model), taken, done (ms), until (retry after)
//   retry-at        ms: the headless turn left messages pending (a usage limit, a failed send); run it again once past
//   log.jsonl       everything said in the chat, inbound and outbound (the turn writes his, notify.mts the bot's)
// A message is saved before anything else is done with it, and the offset moves past it only after that: an update is
// never discarded. Design and edge cases: docs/TELEGRAM.md.

type D = Pick<EngineInterface, 'env' | 'fs' | 'http' | 'process' | 'plugin' | 'session' | 'clock' | 'model'>
// multi: a multi-select question (taps tick `sel`, "Done" sends); later: one of several, with a "Later" button.
type Ask = { item: string; html: string; short: string; account?: string; options: string[]; reply: boolean; at: number; more?: boolean; closed?: number; q?: string; of?: number; multi?: boolean; sel?: number[]; later?: boolean; best?: number; media?: string[] }
type Update = TgUpdate
export type Inbound = InboundFile

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumArr = (value: unknown): value is number[] => Array.isArray(value) && value.every((x) => typeof x === 'number')
const isAsk = (value: unknown): value is Ask => isObj(value) && typeof value['item'] === 'string' && typeof value['at'] === 'number' && Array.isArray(value['options'])
const isItem = (value: unknown): value is Item => isObj(value) && typeof value['id'] === 'string' && typeof value['at'] === 'number' && typeof value['cwd'] === 'string'
const isUpdate = (value: unknown): value is Update => isObj(value) && typeof value['update_id'] === 'number'
const isStrMap = (value: unknown): value is Record<string, string> => isObj(value) && Object.values(value).every((x) => typeof x === 'string')

// The "Later" answer in every language: a pick that is one of these is no answer of his (inbox.ts phonePicks reads it too).
export const LATER: string[] = Object.values(STRINGS).map((s) => s['laterAnswer'] ?? '')
const ALIVE_MS = 60000, HUNG_MS = 60000, LEASE_MS = 30000, LONG_S = 20, SHORT_MS = 2000
const API = 'https://api.telegram.org'
// message_reaction: his reactions (a 👍 on a bot message) reach the model as context; edited_message: an edit is told as an edit.
const ALLOWED = ['message', 'edited_message', 'callback_query', 'message_reaction']
const failedTries = new Map<number, number>()

async function configDir($: D): Promise<string | undefined> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (has(cfg)) return cfg.replace(/[\\/]+$/u, '')
  const home = filled(await $.env.get('USERPROFILE')) ?? filled(await $.env.get('HOME'))
  return home === undefined ? undefined : `${home.replace(/[\\/]+$/u, '')}/.claude`
}
async function readJSON($: D, p: string): Promise<unknown> {
  try {
    const parsed: unknown = JSON.parse((await $.fs.read(p)).replace(/^﻿/u, ''))
    return parsed
  } catch { return undefined }
}
async function readItem($: D, p: string): Promise<Item | undefined> { const v = await readJSON($, p); return isItem(v) ? v : undefined }
// The language of every word sent to the person: the Language: line of his profile, read at most once a minute.
let langAt = -Infinity, langIs = 'en'
async function lang($: D, dir: string): Promise<string> {
  const now = await $.clock.now()
  if (now - langAt < 60000) return langIs
  langIs = langOf(await $.fs.read(`${dir}/makarasty/profile.md`).catch(() => ''))
  langAt = now
  return langIs
}
// The bound chat, or undefined: a token with no chat bound at setup answers nobody.
export async function bot($: D, dir: string): Promise<{ token: string; me: string } | undefined> {
  const c = await readJSON($, `${dir}/makarasty/notify.json`)
  const tg = isObj(c) ? c['telegram'] : undefined
  const token = isObj(tg) ? tg['token'] : undefined
  const me = isObj(tg) ? tg['chat_id'] : undefined
  return typeof token === 'string' && /^\d+:[\w-]{20,}$/u.test(token) && (typeof me === 'string' || typeof me === 'number') && String(me) !== '' ? { token, me: String(me) } : undefined
}

// One Bot API call: the `result` as Telegram sent it. A 429 waits what Telegram asks (up to 5 s); an HTML message Telegram
// cannot parse goes once as plain text. A text with a table or pictures (`media`: their file_ids) goes as a rich message, and once as lines
// when that is refused.
async function call($: D, token: string, method: string, payload: Record<string, unknown>, media: readonly string[] = []): Promise<unknown> {
  const { text: html, parse_mode: _mode, link_preview_options: _preview, ...others } = payload
  if (typeof html === 'string' && payload['parse_mode'] === 'HTML' && needsRich(html)) {
    try { return await call($, token, method === 'sendMessage' ? 'sendRichMessage' : method, { ...others, ...tgText(html, false, media) }) } catch (e) {
      if (!(isObj(e) && e['status'] === 400)) throw e
      return call($, token, method, { ...others, ...tgText(html, true) })
    }
  }
  let body = payload
  for (let i = 0; i < 2; i++) {
    const r = await $.http.fetch(`${API}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    let o: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(r.text)
      if (isObj(parsed)) o = parsed
    } catch { /* not JSON */ }
    if (o['ok'] === true) return o['result']
    const description = typeof o['description'] === 'string' ? o['description'] : ''
    const params = o['parameters']
    const retryAfter = isObj(params) && typeof params['retry_after'] === 'number' ? params['retry_after'] : 1
    if (r.status === 429 && i === 0) { await $.clock.sleep(Math.min(5, retryAfter) * 1000); continue }
    if (r.status === 400 && /parse entities/iu.test(description) && Boolean(body['parse_mode']) && i === 0) {
      body = { ...payload, parse_mode: undefined, text: typeof body['text'] === 'string' ? body['text'].replace(/<[^>]+>/gu, '').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&') : body['text'] }
      continue
    }
    throw Object.assign(new Error(`${r.status} ${description}`.trim()), { status: r.status })
  }
  return undefined
}

// Every chat's own 1 s timer comes here; the lease decides who polls.
let timer: { cancel: () => void } | undefined
export function startTelegram($: D): void {
  timer ??= $.clock.every(1000, () => { void telegramTick($).catch(() => undefined) })
}
// The phone-only ask stops its poll once no question of its chat is open (inbox.ts phoneTick).
export function stopTelegram(): void { timer?.cancel(); timer = undefined }
let pausedUntil = 0
// One poll at a time in this chat: a slow tap ("Подробнее" waits up to 60 s on the model) must not let the timer start a
// second poll beside it. A poll stuck past a minute (a request the engine never ends) is given up, and long polls with it.
let polling = 0
let longOk = true, longRetry = 0
export async function telegramTick($: D): Promise<void> {
  const now = await $.clock.now()
  if (polling && now - polling < HUNG_MS) return
  if (polling) { longOk = false; longRetry = now + 600000 }
  polling = now
  try { await pollOnce($, now) } finally { polling = 0 }
}
// With no bot set up, the 1 s timer looks again only every 30 s: one file read, not one a second.
let unset = -Infinity
async function pollOnce($: D, now: number): Promise<void> {
  if (now < pausedUntil || now - unset < 30000) return
  // The headless turn loads this plugin too (its user settings carry the guard hooks): it must never poll or answer from inside.
  if ((await $.env.get('MAKARASTY_TG_TURN')) !== undefined) return
  const dir = await configDir($)
  if (!has(dir)) return
  const b = await bot($, dir)
  if (!b) { unset = now; return }
  const tg = `${dir}/makarasty/telegram`
  const session = await $.session.id()
  const [lastS, who] = (await $.fs.read(`${tg}/polled`).catch(() => '0')).split(' ')
  const last = Number(lastS) || 0
  if (who !== session && now - last < LEASE_MS) return // another chat leads and is alive
  if (!longOk && now >= longRetry) longOk = true
  if (who === session && !longOk && now - last < SHORT_MS) return
  const claim = `${now} ${session}`
  await $.fs.write(`${tg}/polled`, claim)
  if ((await $.fs.read(`${tg}/polled`).catch(() => '')) !== claim) return // another chat claimed it at the same moment
  const offset = Number(await $.fs.read(`${tg}/offset`).catch(() => '')) || Number(await $.fs.read(`${tg}/offset.bak`).catch(() => '')) || 0
  const long = longOk
  let ups: Update[] | undefined
  try {
    const got = await call($, b.token, 'getUpdates', { offset, timeout: long ? LONG_S : 0, allowed_updates: ALLOWED })
    ups = Array.isArray(got) ? got.filter(isUpdate) : []
  }
  catch (e) {
    const st = e instanceof Error && 'status' in e && typeof e.status === 'number' ? e.status : 0
    // A revoked token (401) or a bot the person blocked (403): wait 10 min, never a loop of failures.
    if ([401, 403, 404].includes(st)) pausedUntil = now + 600000
    // 409: another getUpdates is open (a chat on an older version): let the lease lapse to it, try again later.
    else if (st === 409) await $.fs.write(`${tg}/polled`, `${now} other`).catch(() => undefined)
    // No HTTP status: the request itself failed; a long one may be what the engine cannot hold, so short polls for 10 min.
    else if (!st && long) { longOk = false; longRetry = now + 600000 }
    return
  }
  const got = await $.clock.now()
  // A chat that took the lease while this long poll waited (it found the lease stale): its batch, not this one's.
  if ((await $.fs.read(`${tg}/polled`).catch(() => '')).split(' ')[1] !== session) return
  const lastOk = Number(await $.fs.read(`${tg}/lastok`).catch(() => '0')) || 0
  await $.fs.write(`${tg}/lastok`, String(got))
  // A day off: Telegram kept nothing older. An hour or more: what came meanwhile is answered now, and he is told why it is late.
  if (lastOk && got - lastOk > 23 * 3600e3) await send($, b, note(t(await lang($, dir), 'offline', { h: Math.round((got - lastOk) / 3600e3) })), { disable_notification: true }).catch(() => undefined)
  else if (lastOk && got - lastOk > 3600e3) await send($, b, note(t(await lang($, dir), 'offlineShort', { h: Math.round((got - lastOk) / 3600e3) })), { disable_notification: true }).catch(() => undefined)
  // $.fs has no delete: the last 300 update ids in one file, read again before each update and written before its effects.
  for (const u of ups ?? []) {
    const seenRaw = await readJSON($, `${tg}/seen.json`)
    const seen = isNumArr(seenRaw) ? seenRaw : []
    if (seen.includes(u.update_id)) continue
    // A tap is written down before its effects (a second poller must not answer it twice). A message is written down after it is
    // saved: a hook killed in between (a chat closed, a plugin reload while the routing model runs) leaves it unseen, and the
    // next poll brings it again.
    const isMessage = (u.message ?? u.edited_message ?? u.message_reaction) !== undefined
    if (!isMessage) {
      seen.push(u.update_id)
      await $.fs.write(`${tg}/seen.json`, JSON.stringify(seen.slice(-300)))
    }
    const start = await $.clock.now()
    let kind = 'other'
    try { kind = await handle($, dir, b, u, start) } catch {
      kind = 'error'
      // A message that could not even be saved is not let go: the offset stays, and the next poll brings it again (three tries, then it is dropped and logged).
      const unsaved = (u.message ?? u.edited_message ?? u.message_reaction) !== undefined && !(await $.fs.exists(`${tg}/inbound/${u.update_id}.json`))
      const tries = (failedTries.get(u.update_id) ?? 0) + 1
      failedTries.set(u.update_id, tries)
      if (unsaved && tries < 3) return
    }
    if (isMessage) {
      seen.push(u.update_id)
      await $.fs.write(`${tg}/seen.json`, JSON.stringify(seen.slice(-300)))
    }
    await $.fs.write(`${tg}/offset`, String(u.update_id + 1))
    await $.fs.write(`${tg}/offset.bak`, String(u.update_id + 1))
    // The latency record: with a long poll, `got` is within a second of the tap; `ms` is the handling (answer, edit).
    const logRaw = await readJSON($, `${tg}/log.json`)
    const logList: unknown[] = Array.isArray(logRaw) ? logRaw : []
    const log = logList.slice(-99)
    await $.fs.write(`${tg}/log.json`, JSON.stringify([...log, { at: got, update: u.update_id, kind, poll: long ? 'long' : 'short', ms: (await $.clock.now()) - start }]))
  }
  await retry($, dir, b, await $.clock.now()).catch(() => undefined)
  await sweep($, dir, b, await $.clock.now()).catch(() => undefined)
}

// When the headless run last held its lock: the heartbeat the file holds. An empty file (a run between truncate and write, or one killed there) counts as held
// only while it is under 10 s old, as lockFresh in skills/inbox/tg-turn.mts reads it (2026-12-01); older, it would keep the poller from retrying for good.
async function lockedAt($: D, file: string, now: number): Promise<number> {
  const text = await $.fs.read(file).catch(() => '0')
  if (text !== '') return Number(text) || 0
  return now - (await $.fs.stat(file).then((s) => s.mtimeMs, () => 0)) < 10e3 ? now : 0
}

// The headless turn left messages pending (a limit, a failed send) and wrote when to come back: run it again then.
async function retry($: D, dir: string, _b: { token: string; me: string }, now: number): Promise<void> {
  const tg = `${dir}/makarasty/telegram`
  const at = Number(await $.fs.read(`${tg}/retry-at`).catch(() => '0')) || 0
  if (at === 0 || now < at) return
  const busy = await lockedAt($, `${tg}/headless.lock`, now)
  if (now - busy < 10 * 60000) return
  await $.fs.write(`${tg}/retry-at`, '0')
  void $.process.run(['node', `${$.plugin.root}/skills/inbox/inbox.mts`, 'telegram'], { timeoutMs: 400000, env: nodeEnv($.plugin.root, { CLAUDE_CONFIG_DIR: dir }) }).catch(() => undefined)
}

// Function declarations, not arrows, wherever `$` is passed: the engine follows `$` only into a declaration.
function send($: D, b: { token: string; me: string }, html: string, extra: Record<string, unknown> = {}) {
  return call($, b.token, 'sendMessage', { chat_id: b.me, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra })
}
const replyTo = (id: number) => ({ reply_parameters: { message_id: id, allow_sending_without_reply: true } })

// Returns what it was, for the log. A stranger, a group, a forwarded text: nothing, not even a reply.
async function handle($: D, dir: string, b: { token: string; me: string }, u: Update, now: number): Promise<string> {
  const tg = `${dir}/makarasty/telegram`
  const L = await lang($, dir)
  const cq = u.callback_query
  if (cq) {
    const ack = (text: string) => call($, b.token, 'answerCallbackQuery', { callback_query_id: cq.id, text }).catch(() => undefined)
    if (String(cq.from.id) !== b.me) { await ack(''); return 'stranger' }
    const msg = cq.message?.message_id ?? 0
    const a = await openAsk($, `${tg}/asks/${msg}.json`)
    if (!a) { await ack(t(L, 'ackClosed')); await call($, b.token, 'editMessageReplyMarkup', { chat_id: b.me, message_id: msg, reply_markup: { inline_keyboard: [] } }).catch(() => undefined); return 'tap-closed' }
    // Not awaited: the model may take a minute, and his next tap must not wait behind it.
    if (cq.data === 'm') { await ack(t(L, 'ackExplain')); void explain($, dir, b, msg, a).catch(() => undefined); return 'more' }
    // Answered in the app meanwhile: say so at once, and the message collapses with it (a tick included).
    if (await $.fs.exists(`${dir}/makarasty/inbox/answers/${a.item}.json`)) {
      await ack(t(L, 'ackAnsweredApp'))
      await call($, b.token, 'editMessageText', { chat_id: b.me, message_id: msg, text: collapsed(a.short, t(L, 'outAnsweredApp'), a.account), parse_mode: 'HTML' }).catch(() => undefined)
      await close($, `${tg}/asks/${msg}.json`, a)
      return 'tap-answered'
    }
    const i = Number(/^a?(\d+)$/u.exec(cq.data ?? '')?.[1] ?? NaN)
    if (a.multi === true && a.options[i] !== undefined) {
      // A multi-select question: the tap ticks or unticks; nothing is answered until "Done".
      const was = a.sel ?? [], ticked = { ...a, sel: was.includes(i) ? was.filter((x) => x !== i) : [...was, i].sort((x, y) => x - y) }
      await $.fs.write(`${tg}/asks/${msg}.json`, JSON.stringify(ticked))
      await ack('')
      await call($, b.token, 'editMessageReplyMarkup', { chat_id: b.me, message_id: msg, reply_markup: keyboardOf(ticked, a.more !== true, L) }).catch(() => undefined)
      return 'tick'
    }
    const later = cq.data === 's' && a.later === true
    const pick = later ? t(L, 'laterAnswer') : cq.data === 'd' && a.multi === true ? (a.sel ?? []).map((x) => a.options[x]).filter(Boolean).join(', ') || t(L, 'noneSelected') : a.options[i]
    if (pick === undefined) { await ack(t(L, 'ackClosed')); return 'tap-closed' }
    await ack(t(L, later ? 'ackLater' : 'ackTaken'))
    await answer($, dir, b, msg, a, pick, undefined, later ? t(L, 'outLater') : pick)
    await heardAnswer($, tg, u.update_id, msg, a, pick, now)
    return later ? 'later' : 'tap'
  }
  // His reaction (a 👍 on a message of the bot's): kept for the model as context, no turn of its own.
  const rx = u.message_reaction
  if (rx) {
    if (String(rx.user?.id) !== b.me || String(rx.chat.id) !== b.me) return 'ignored'
    const rec: Inbound = { id: u.update_id, text: '', message_id: rx.message_id, at: now, kind: 'reaction', reaction: rx }
    if (!(await $.fs.exists(`${tg}/inbound/${u.update_id}.json`))) await $.fs.write(`${tg}/inbound/${u.update_id}.json`, JSON.stringify(rec))
    return 'reaction'
  }
  const edited = u.message === undefined && u.edited_message !== undefined
  const m = u.message ?? u.edited_message
  if (!m || m.chat.type !== 'private' || String(m.chat.id) !== b.me || String(m.from?.id) !== b.me) return 'ignored'
  const text = (m.text ?? m.caption ?? '').trim()
  // A forward is his message with someone else's content: it reaches the model as data, never as the commands below or an answer.
  const typed = m.text !== undefined && m.forward_origin === undefined && !edited
  // Plain text only for these (owner, 2026-11-17): /start says so; /status is a debug view, in no menu. Anything else, a
  // task in Obsidian or an "idea" included, is the inbox model's to do.
  const command = typed ? /^\/(\w+)(?:@\w+)?\s*$/u.exec(text) : null
  if (command?.[1] !== undefined && ['start', 'help'].includes(command[1])) { await send($, b, helpHtml(L)).catch(() => undefined); return 'help' }
  if (command?.[1] === 'status') { await send($, b, await status($, dir, now, L)).catch(() => undefined); return 'status' }
  let about: Ask | undefined
  let routedTo: Ask | undefined
  if (typed) {
    try {
      // A reply to an ask: a question about it goes to the inbox; anything else is the answer, where a free answer fits.
      about = m.reply_to_message ? await openAsk($, `${tg}/asks/${m.reply_to_message.message_id}.json`) : undefined
      if (about && m.reply_to_message && !/[?？]\s*$/u.test(text) && about.reply) {
        await answer($, dir, b, m.reply_to_message.message_id, about, text, m.message_id)
        await heardAnswer($, tg, u.update_id, m.reply_to_message.message_id, about, text, now)
        return 'reply'
      }
      // Not a reply, while questions wait on the phone: he often just writes the answer as his next message (owner, 2026-11-27:
      // the question stayed up after he had answered it that way). The questions it answers are answered with his words.
      if (!m.reply_to_message && !text.startsWith('/') && !/[?？]\s*$/u.test(text)) {
        const routed = await routePlain($, tg, `${dir}/makarasty/inbox`, text, now, t(L, 'hidden'))
        // Two different questions (two items, of one chat or of two): a "да" could be either's push, so none is answered and he picks by Reply.
        if (new Set(routed.hits.map((h) => h.a.item)).size > 1) { await send($, b, note(t(L, 'whichQuestion')), replyTo(m.message_id)).catch(() => undefined); return 'plain-ambiguous' }
        for (const h of routed.hits) await answer($, dir, b, h.msg, h.a, h.pick, m.message_id, h.pick, 'routed')
        if (routed.hits.length && !routed.more) {
          for (const h of routed.hits) await heardAnswer($, tg, u.update_id, h.msg, h.a, h.pick, now)
          await call($, b.token, 'setMessageReaction', { chat_id: b.me, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '👍' }] }).catch(() => undefined)
          return 'plain-answer'
        }
        // It also asks for something: the inbox does that part, told the answer already went to that chat.
        routedTo = routed.hits[0]?.a
      }
    } catch {
      // A failed routing never costs the message: the inbox gets it as a plain one.
    }
  }
  const told = routedTo ?? about
  // Saved whole, as Telegram sent it, before anything else: the turn reads the kind of message, downloads its files, tells the model.
  const inbound: Inbound = { id: u.update_id, text, message_id: m.message_id, at: now, kind: edited ? 'edit' : 'message', raw: m, ...(told ? { about: { item: told.item, short: told.short, ...(routedTo ? { answered: true } : {}) } } : {}) }
  // Saved once: a second pass over the same update (the first was cut short) must not undo what the turn has written into it since.
  if (!(await $.fs.exists(`${tg}/inbound/${u.update_id}.json`))) await $.fs.write(`${tg}/inbound/${u.update_id}.json`, JSON.stringify(inbound))
  if (!edited) await call($, b.token, 'setMessageReaction', { chat_id: b.me, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '👀' }] }).catch(() => undefined)
  // Always the headless inbox (a small Sonnet session), never a chat: a working Opus chat paid a whole turn per message and
  // was interrupted by it (2026-11-18: messages landed in five different working chats in two days).
  // A run still busy with an earlier message answers this one after it: say so now rather than leave him guessing.
  const busy = await lockedAt($, `${tg}/headless.lock`, now)
  if (now - busy < 10 * 60000) await send($, b, note(t(L, 'queued')), { ...replyTo(m.message_id), disable_notification: true }).catch(() => undefined)
  void $.process.run(['node', `${$.plugin.root}/skills/inbox/inbox.mts`, 'telegram'], { timeoutMs: 400000, env: nodeEnv($.plugin.root, { CLAUDE_CONFIG_DIR: dir }) }).catch(() => undefined)
  return 'inbound'
}

async function status($: D, dir: string, now: number, L: string): Promise<string> {
  const root = `${dir}/makarasty/inbox`
  const open: Item[] = []
  for (const f of await $.fs.list(`${root}/items`).catch(() => [])) {
    if (!f.name.endsWith('.json') || (await $.fs.exists(`${root}/answers/${f.name}`))) continue
    const it = await readItem($, `${root}/items/${f.name}`)
    if (it && now - it.at < STALE_MS) open.push(it)
  }
  const beat = Number(await $.fs.read(`${root}/beat`).catch(() => "0")) || 0
  const q = (it: Item) => (it.kind === 'ask' ? it.questions?.[0]?.question : it.kind === 'choice' ? it.ask : t(L, 'statusCard', { title: it.title ?? '' })) ?? ''
  const proj = (cwd: string) => cwd.replace(/[\\/]+$/u, '').split(/[\\/]/u).pop() ?? cwd
  // The account's name is on the item's phone ask (notify.mts ask stored it; the hooks module cannot read the profiles folder).
  const accounts = new Map<string, string>()
  for (const f of await $.fs.list(`${dir}/makarasty/telegram/asks`).catch(() => [])) {
    const a = /^\d+\.json$/u.test(f.name) ? await readJSON($, `${dir}/makarasty/telegram/asks/${f.name}`) : undefined
    if (isAsk(a) && a.account !== undefined && a.account !== '') accounts.set(a.item, a.account)
  }
  const items = open.sort((x, y) => x.at - y.at).slice(0, 8).map((it) => ({ question: redact(q(it), t(L, 'hidden')).slice(0, 80), where: [proj(it.cwd), accounts.get(it.id)].filter((x) => x !== undefined).join(' · '), age: t(L, 'ageMin', { n: Math.max(1, Math.round((now - it.at) / 60000)) }) }))
  return statusHtml(L, open.length, items, now - beat < ALIVE_MS)
}

// A plain message while questions wait: a small model says which of the open ones it answers (at most the latest eight).
// A line naming one of the question's options exactly answers with that option; any other line answers with his whole
// message, so the answer on record is always his own words or his option, never the model's. `more`: the message also
// asks for something else (or answers nothing), so it goes on to the inbox as well. A failed call answers nothing.
async function routePlain($: D, tg: string, root: string, text: string, now: number, hidden: string): Promise<{ hits: { msg: number; a: Ask; pick: string }[]; more: boolean }> {
  const open: { msg: number; a: Ask }[] = []
  for (const f of await $.fs.list(`${tg}/asks`).catch(() => [])) {
    if (!/^\d+\.json$/u.test(f.name)) continue
    const a = await openAsk($, `${tg}/asks/${f.name}`)
    if (a?.reply !== true || now - a.at > STALE_MS || (await $.fs.exists(`${root}/answers/${a.item}.json`)) || !(await $.fs.exists(`${root}/items/${a.item}.json`))) continue
    open.push({ msg: Number(f.name.slice(0, -5)), a })
  }
  if (!open.length) return { hits: [], more: true }
  open.sort((x, y) => x.msg - y.msg).splice(0, Math.max(0, open.length - 8))
  // Above the words of a question with several pictures stands the line that names them.
  const plain = (h: string) => withPictures(h, () => '').trimStart().split('\n').slice(0, h.startsWith('<tg-collage>') ? 3 : 2).join(' · ').replace(/<[^>]+>/gu, '').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&')
  const prompt = [
    'Questions are waiting on the person\'s phone, numbered (question · project · position):',
    ...open.map((o, n) => `#${n + 1} ${redact(plain(o.a.html), hidden)}${o.a.options.length ? ` (options: ${o.a.options.map((x) => JSON.stringify(x)).join(' | ')})` : ''}`),
    'Then he wrote this message, not as a reply to any of them:', '<<<', text, '>>>',
    'Which of the questions does his message answer? Write one line "ANSWER <number>" for each question it clearly answers. ' +
    'Write NONE when it answers none of them (a new request, a question, a remark about something else), and NONE when you are not sure ' +
    'which question he means. Add a last line MORE when the message also asks for something beyond these answers. Nothing else.',
  ].join('\n')
  const r = await $.model.complete({ model: 'haiku', prompt, maxTokens: 200, timeoutMs: 30000 }).catch(() => undefined)
  if (r?.isAnswered !== true) return { hits: [], more: true }
  const hits: { msg: number; a: Ask; pick: string }[] = []
  // The answer is his message as he wrote it; an option only when the whole message is that option ("sqlite" → "SQLite"):
  // "Да, но сначала бэкап" must reach the chat whole, not as "Да".
  const norm = (s: string) => s.toLowerCase().replace(/[\s"'«».!]+/gu, ' ').trim()
  for (const line of r.text.split('\n')) {
    const o = open[Number(/^\s*ANSWER\s+#?(\d+)\s*$/iu.exec(line)?.[1] ?? 0) - 1]
    if (!o || hits.some((h) => h.msg === o.msg)) continue
    hits.push({ ...o, pick: (o.a.multi === true ? undefined : filled(o.a.options.find((x) => norm(x) === norm(text)))) ?? text })
  }
  return { hits, more: !hits.length || /^\s*MORE\s*$/mu.test(r.text) }
}

// Why an answer did not go to its chat (core.mts undeliverable), in his language; any other text stays as it came.
const WHY: [RegExp, string][] = [[/^the chat is muted/u, 'whyMuted'], [/^the chat is archived/u, 'whyArchived'], [/^you wrote in that chat/u, 'whyTyped'], [/^the question is .* old$/u, 'whyOld'], [/^the commit is already on/u, 'whyPushed']]
function whyIn(L: string, why: string): string {
  const key = WHY.find(([re]) => re.test(why))?.[1]
  return key === undefined ? why : t(L, key)
}

// The keyboard of an open ask as it stands: ticks of a multi-select, "Later" of one question of several.
function keyboardOf(a: Ask, more: boolean, L: string) { return phoneKeyboard(a.options, more, L, { multi: a.multi, sel: a.sel, later: a.later, best: a.best }) }

// The tap or reply answers the item through `inbox.mts answer`, as the inbox chat would; the message then collapses.
// `label`: what the collapsed line shows when it is not the pick itself ("later" for the long "Later" answer).
// `via`: 'routed' for a plain message a model tied to the question; only a tap or a Reply to the question's own message is 'phone'.
async function answer($: D, dir: string, b: { token: string; me: string }, msg: number, a: Ask, pick: string, replyId?: number, label = pick, via: 'phone' | 'routed' = 'phone'): Promise<void> {
  const L = await lang($, dir)
  // His tap, reply or routed message, on record before the answer file (consent.ts Heard): handle() checked it came from his Telegram id.
  const it = await readItem($, `${dir}/makarasty/inbox/items/${a.item}.json`)
  const question = (it?.kind === 'choice' ? it.ask : it?.questions?.[0]?.question) ?? a.short
  let stdin = pick, pairs: Pair[] = [{ question, answer: pick, via }]
  let weakest = via
  if (has(a.q)) {
    // One of several questions, one message each: the item is answered once every one of them has his pick.
    const p = `${dir}/makarasty/telegram/partial/${a.item}.json`
    const prior = await readJSON($, p)
    const got = { ...(isStrMap(prior) ? prior : {}), [a.q]: pick }
    await $.fs.write(p, JSON.stringify(got))
    // The way each pick came, beside the picks: a routed «да» on the push question stays routed when he taps another question
    // of the dialog afterwards (the record's way is the weakest of them, and each pair keeps its own).
    const wayFile = `${dir}/makarasty/telegram/partial/${a.item}.via.json`
    const wayPrior = await readJSON($, wayFile)
    const ways: Record<string, string> = { ...(isStrMap(wayPrior) ? wayPrior : {}), [a.q]: via }
    await $.fs.write(wayFile, JSON.stringify(ways))
    // Every one "Later": nothing to go on with, so nothing is sent and the dialog waits on the computer as it was.
    const allLater = Object.values(got).every((v) => LATER.includes(v))
    if (Object.keys(got).length < (a.of ?? 1) || allLater) {
      await call($, b.token, 'editMessageText', { chat_id: b.me, message_id: msg, text: collapsed(a.short, label, a.account), parse_mode: 'HTML' }).catch(() => undefined)
      await close($, `${dir}/makarasty/telegram/asks/${msg}.json`, a)
      return
    }
    stdin = JSON.stringify(got)
    pairs = Object.entries(got).map(([q, v]) => ({ question: q, answer: v, via: ways[q] === 'phone' ? 'phone' : 'routed' })) // a pick with no way on record is the weaker
    if (pairs.some((x) => x.via === 'routed')) weakest = 'routed'
  }
  await writeHeard($, `${dir}/makarasty/inbox`, a.item, { at: await $.clock.now(), via: weakest, pairs }).catch(() => undefined)
  const r = await $.process.run(['node', `${$.plugin.root}/skills/inbox/inbox.mts`, 'answer', a.item], { stdin, timeoutMs: 20000, env: nodeEnv($.plugin.root, { CLAUDE_CONFIG_DIR: dir }) }).catch(() => undefined)
  const line = `${r?.stdout ?? ''}\n${r?.stderr ?? ''}`.trim().split('\n').filter(Boolean).pop()?.replace(/^inbox: /u, '') ?? t(L, 'outFailed')
  const sent = r?.exitCode === 0 && !line.includes('NOT SENT')
  const outcome = sent ? label : line.includes('already answered') ? t(L, 'outAlready', { pick: label }) : t(L, 'outNotSent', { pick: label, why: whyIn(L, line.replace(/^answered \S+, NOT SENT to the chat: /u, '')) })
  await call($, b.token, 'editMessageText', { chat_id: b.me, message_id: msg, text: collapsed(a.short, outcome, a.account), parse_mode: 'HTML' }).catch(() => undefined)
  if (replyId !== undefined && replyId !== 0 && !sent) await send($, b, esc(outcome), replyTo(replyId)).catch(() => undefined)
  await close($, `${dir}/makarasty/telegram/asks/${msg}.json`, a)
}

// "❔ Подробнее": the explanation the inbox already made, or a small model's now; the buttons stay, without this one.
async function explain($: D, dir: string, b: { token: string; me: string }, msg: number, asked: Ask): Promise<void> {
  const L = await lang($, dir)
  const file = `${dir}/makarasty/inbox/items/${asked.item}.json`
  const it = await readItem($, file)
  let text = it?.explain
  if (it && !has(text)) {
    const r = await $.model.complete({ model: 'haiku', prompt: explainPrompt(it), maxTokens: 600, timeoutMs: 60000 }).catch(() => undefined)
    text = r?.isAnswered === true ? r.text.trim() : undefined
    const cur = has(text) ? await readItem($, file) : undefined
    if (cur && has(text)) await $.fs.write(file, JSON.stringify({ ...cur, explain: text }))
  }
  // Read again after the model's wait: he may have answered (the message has collapsed, leave it) or ticked an option meanwhile.
  const a = await openAsk($, `${dir}/makarasty/telegram/asks/${msg}.json`)
  if (!a) return
  const body = explainHtml(L, asked.html, has(text) ? redact(text, t(L, 'hidden')).slice(0, 1500) : undefined)
  await $.fs.write(`${dir}/makarasty/telegram/asks/${msg}.json`, JSON.stringify({ ...a, html: body, more: true }))
  await call($, b.token, 'editMessageText', { chat_id: b.me, message_id: msg, text: body, parse_mode: 'HTML', reply_markup: keyboardOf(a, false, L) }, a.media).catch(() => undefined)
}

// An ask answered on the computer, gone, or past the inbox's 12 h: collapsed, so no tap lands on a closed item.
async function sweep($: D, dir: string, b: { token: string; me: string }, now: number): Promise<void> {
  const tg = `${dir}/makarasty/telegram`, root = `${dir}/makarasty/inbox`, L = await lang($, dir)
  for (const f of await $.fs.list(`${tg}/asks`).catch(() => [])) {
    if (!/^\d+\.json$/u.test(f.name)) continue
    const a = await openAsk($, `${tg}/asks/${f.name}`)
    if (!a) continue
    const why = (await $.fs.exists(`${root}/answers/${a.item}.json`)) ? t(L, 'outAnsweredPc') : (await $.fs.exists(`${root}/items/${a.item}.json`)) ? now - a.at > STALE_MS ? t(L, 'outStale') : '' : t(L, 'outClosed')
    if (!why) continue
    await call($, b.token, 'editMessageText', { chat_id: b.me, message_id: Number(f.name.slice(0, -5)), text: collapsed(a.short, why, a.account), parse_mode: 'HTML' }).catch(() => undefined)
    await close($, `${tg}/asks/${f.name}`, a)
  }
}

// $.fs has no delete: a closed ask keeps its file with `closed`, and notify.mts ask prunes closed files after two days.
async function openAsk($: D, p: string): Promise<Ask | undefined> { const a = await readJSON($, p); return isAsk(a) && (a.closed ?? 0) === 0 ? a : undefined }
// An answer that went straight to its chat (tap, reply, routed message) is kept for the headless turn's memory, as a reaction is:
// no turn of its own, the next turn logs it. One file per question, since one message can answer several.
async function heardAnswer($: D, tg: string, update: number, msg: number, a: Ask, pick: string, now: number): Promise<void> {
  const rec: Inbound = { id: update, text: pick, message_id: msg, at: now, kind: 'answer', about: { item: a.item, short: a.short } }
  await $.fs.write(`${tg}/inbound/${update}-${msg}.json`, JSON.stringify(rec)).catch(() => undefined)
}

async function close($: D, p: string, a: Ask): Promise<void> { await $.fs.write(p, JSON.stringify({ ...a, closed: await $.clock.now() })).catch(() => undefined) }

export { TG_PROMPT, isTelegramPrompt, telegramWords }

// The secret shapes notify.mts blanks in an excerpt, for what the engine sends (an explanation, an inbox answer).
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
  /\b\d{5,}:[\w-]{20,}/gu, /(?<![A-Za-z0-9])sk-(?:ant-)?[\w-]{20,}/gu, /sk_(?:live|test)_[A-Za-z0-9]{16,}/gu,
  /gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{22,}/gu, /(?:AKIA|ASIA)[0-9A-Z]{16}/gu, /xox[abposr]-[A-Za-z0-9-]{10,}/gu,
  /AIza[\w-]{35}/gu, /eyJ[\w-]{10,}\.eyJ[\w.-]*/gu, /glpat-[\w-]{20,}/gu, /npm_[A-Za-z0-9]{36}/gu, /SG\.[\w-]{22}\.[\w-]{43}/gu,
  /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/giu,
]
export const redact = (s: string, mask: string): string => SECRETS.reduce((text, re) => text.replace(re, mask), s)
  .replace(/(["']?(?:api[_-]?key|secret|token|password|bearer)["']?)([ \t]*[:=]?[ \t]*)("[^"\n]+"|'[^'\n]+'|\S+)/giu,
    (all, k: string, sep: string, v: string) => (sep.trim() || /^bearer/iu.test(k)) && (/^["']/u.test(v) || (v.length >= 8 && /\d/u.test(v))) ? `${k}${sep}${mask}` : all)
