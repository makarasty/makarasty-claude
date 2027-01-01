import type { EngineInterface, Next, Register, ToolCallInput, ToolCallResult } from 'claude-code'
import { PUSH_AFTER_MS, STALE_MS, body, clean, contextOf, continueAnswer, deliveryText, dueReports, excerptOf, explainPrompt, isAnswer, isItem, isMail, isRec, isReport, itemId, mailText, namesSource, overlaps, ownedBy, safe, sourceTag, toResult, undeliverable, type Answer, type Item, type Picture, type Report } from '../skills/inbox/core.mts'
import { find as secretIn } from './secret-guard.ts'
import { deliveredYes, heardYes, notePrompt, noteTurnStart } from './push-guard.ts'
import { configDir as claudeDir, deliveredPairs, readHeard, unframe, writeHeard, type Pair } from './consent.ts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { LATER, bot, isTelegramPrompt, startTelegram, stopTelegram, telegramTick, telegramWords } from './telegram.ts'
import { noteSkillPrompt } from './skill-router.ts'
import { filled, has, nodeEnv } from './narrow.mts'

// The cross-chat inbox (skill /makarasty-tools:inbox, layout in skills/inbox/core.mts). Off unless
// <config>/makarasty/inbox.on exists. In every watched chat (one the inbox started or he named: `marked`) it:
//   1. AskUserQuestion: writes the item, shows the dialog as before, and races it against the inbox; whichever answers
//      first wins. An inbox answer is returned as the tool's own result, so the model reads it as the dialog's [M63].
//   2. wrap_up with an `ask`, and an own_initiative session card: writes the item after the call; an inbox answer comes
//      back as a prompt this chat's timer submits once the chat is idle [M63].
//   3. Every 15 s (own items only): after 2 min unanswered, a plain explanation by a small model and, only if Telegram is
//      connected (notify.mts), one phone message with a button per option. Every chat's timer also polls Telegram
//      (telegram.ts, one poll per interval across chats); his messages go to the headless inbox, never into a chat.
//   4. A prompt the person types here closes this chat's open boxes; a started card closes its card item.
//   5. A chat switched on for finish reports (reports/on/<id>: every session the inbox chat starts, or `inbox.mts report
//      on`) writes one report per working turn it ends: wrap_up called, or the turn died on an error. Not when the turn
//      left a question (its item carries the recap), not for a /loop tick. The inbox chat is woken about reports in
//      batches (core.mts QUIET_MS / MAX_MS), with the next item wake, or when the person types there.
// Measured need: 608 asks a month, p90 wait 23 min, 24.5% answered in free text, 32 "unclear" complaints [M63].

type D = Pick<EngineInterface, 'env' | 'fs' | 'http' | 'process' | 'plugin' | 'session' | 'clock' | 'model' | 'prompt'>

const TICK_MS = 15000
const WAIT_MS = 590000 // one waiter lives at most this long, then is started again: $.process.run refuses over 600000

// The inbox's folder when it is on and this chat is not the inbox itself, else undefined.
async function active($: D): Promise<{ dir: string; root: string; session: string } | undefined> {
  const dir = await claudeDir($)
  if (!has(dir) || !(await $.fs.exists(`${dir}/makarasty/inbox.on`))) return undefined
  const root = `${dir}/makarasty/inbox`, session = await $.session.id()
  const self = await $.fs.read(`${root}/self`).catch(() => '')
  return self.trim() === session ? undefined : { dir, root, session }
}

// A question the person leaves unanswered goes to his Telegram in ANY chat (owner, 2026-11-18: «Если я долго не отвечаю на
// вопрос, нужно писать телеграм»), not only in chats the inbox watches: the inbox's folder when Telegram is set up
// (notify.json) and the full inbox path does not take this chat (off, or a chat it does not watch), not the inbox chat,
// muted or a hold chat. MAKARASTY_PHONE_ASK: minutes before the push (default 5), `off` turns it off.
// A dialog, a box, and since 2026-12-23 a question on the last line of a reply: 76 of those in 7 days, none reached him.
export const PHONE_ASK_MIN = 5
async function phoneAfterMs($: D): Promise<number | undefined> {
  const v = ((await $.env.get('MAKARASTY_PHONE_ASK')) ?? '').trim()
  if (/^(off|0|no|false)$/iu.test(v)) return undefined
  return (Number(v) > 0 ? Number(v) : PHONE_ASK_MIN) * 60000
}
type Chat = { dir: string; root: string; session: string }
async function phoneOnly($: D): Promise<Chat | undefined> {
  return (await phoneGate($)).to
}
// `why`: he or a setting keeps this chat off the phone. No Telegram, the inbox chat and a watched chat are no skip.
async function phoneGate($: D): Promise<{ to?: Chat; why?: string; dir?: string }> {
  const dir = await claudeDir($)
  if (!has(dir) || !(await bot($, dir).catch(() => undefined))) return {}
  const root = `${dir}/makarasty/inbox`, session = await $.session.id()
  if ((await $.fs.read(`${root}/self`).catch(() => '')).trim() === session) return {}
  const a = { dir, root, session }
  const full = await active($).catch(() => undefined)
  if (full && (await enrolled($, full).catch(() => false))) return {} // the inbox path asks it, and pushes it itself
  if ((await phoneAfterMs($)) === undefined) return { dir, why: 'MAKARASTY_PHONE_ASK=off' }
  if (await muted($, a).catch(() => false)) return { dir, why: 'the chat is muted' }
  if (await holding($, a).catch(() => false)) return { dir, why: 'a hold chat' }
  return { to: a }
}
// The same for a question he is being asked now: a skip gets its line in telegram/push.jsonl. Not awaited, the dialog must not wait for it.
async function phoneFor($: D): Promise<Chat | undefined> {
  const g = await phoneGate($)
  if (has(g.why) && has(g.dir)) void cli($, g.dir, ['skipped', await $.session.id(), g.why]).catch(() => undefined)
  return g.to
}
// A question on the last line comes from any process that ends a turn. Not his chat: the headless turn that answers his Telegram
// messages (its text is sent to him as it is), and a fleet worker (its coordinator asks him), known by its chip in a live run.
async function nobodysChat($: D, a: Chat): Promise<boolean> {
  if ((await $.env.get('MAKARASTY_TG_TURN')) !== undefined) return true
  const run = ((await $.fs.read(`${a.dir}/makarasty/fleet-sessions/${a.session}`).catch(() => '')).split('\n')[0] ?? '').trim()
  return run !== '' && (await $.fs.exists(`${run}/chips/${a.session}`)) && !(await $.fs.exists(`${run}/FINISHED`))
}

// The pictures this main turn showed him (SendUserFile), for a question of the same turn: cleared
// when the next turn starts. Which of them the question is about is decided where they are sent (pictures.mts), and
// MAKARASTY_PHONE_PICTURES=off is read there too (inbox.mts push).
const PICTURES = 30
let pictures: Picture[] = []

// The same folder when the inbox is on and this chat IS the inbox (the last chat that ran `inbox.mts list`).
async function inboxSelf($: D): Promise<{ dir: string; root: string; session: string } | undefined> {
  const dir = await claudeDir($)
  if (!has(dir) || !(await $.fs.exists(`${dir}/makarasty/inbox.on`))) return undefined
  const root = `${dir}/makarasty/inbox`, session = await $.session.id()
  const self = await $.fs.read(`${root}/self`).catch(() => '')
  return self.trim() === session ? { dir, root, session } : undefined
}

// Function declarations, not arrows: router.ts imports this file, and the engine follows `$` past an import only into
// a function declaration.
function cli($: D, dir: string, args: string[], timeoutMs = 20000) {
  return $.process.run(['node', `${$.plugin.root}/skills/inbox/inbox.mts`, ...args], { timeoutMs, env: nodeEnv($.plugin.root, { CLAUDE_CONFIG_DIR: dir }) })
}

// The person's standing rule that "continue?" questions are answered yes: the line of profile.md or answers.md that says so, or
// undefined. Narrow on purpose: "Continue questions: ... answered yes", or "Continue: yes"; a line with a negation is no rule.
async function continueRule($: D, dir: string): Promise<string | undefined> {
  for (const f of ['profile.md', 'answers.md']) {
    const text = (await $.fs.read(`${dir}/makarasty/${f}`).catch(() => ''))
    // Sentence by sentence (a profile line often holds several): the rule and the negation are judged in the same sentence.
    for (const raw of text.split(/[.;!?\n]+/u)) {
      const l = raw.replace(/^[\s\-*•>]+/u, '').trim()
      if ((/\bcontinue questions?\b[^\n]*\banswered yes\b/iu.test(l) || /^continue:\s*yes\b/iu.test(l)) && !/never|не |нет|ask me|спрашивай/iu.test(l)) return l
    }
  }
  return undefined
}

// What the files hold, read the guarded way: a torn or foreign file is nothing, never a wrong-shaped value.
type Rec = Record<string, unknown>
async function readJSON($: D, path: string): Promise<unknown> {
  try { return JSON.parse((await $.fs.read(path)).replace(/^﻿/u, '')) } catch { return undefined }
}
async function readRec($: D, path: string): Promise<Rec | undefined> {
  const v = await readJSON($, path)
  return isRec(v) ? v : undefined
}
async function readItem($: D, path: string): Promise<Item | undefined> {
  const v = await readJSON($, path)
  return isItem(v) ? v : undefined
}
async function readAnswer($: D, path: string): Promise<Answer | undefined> {
  const v = await readJSON($, path)
  return isAnswer(v) ? v : undefined
}
async function readReport($: D, path: string): Promise<Report | undefined> {
  const v = await readJSON($, path)
  return isReport(v) ? v : undefined
}

// Where an item or a report comes from: the chat (its first prompt), its folder, the desktop app's own id for it (a link
// opens it) and the account it runs under.
async function origin($: D, a: { session: string }, msgs: readonly { role: string; text: string }[]) {
  const first = msgs.map((m) => (m.role === 'user' ? clean(m.text) : '')).find(Boolean) ?? ''
  return {
    session: a.session, cwd: await $.session.cwd(), chat: `${first.slice(0, 70)}${first.length > 70 ? '…' : ''} (${a.session.slice(0, 8)})`,
    host: filled(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')), account: filled(await $.env.get('CLAUDE_CODE_ACCOUNT_UUID')),
  }
}

// `before` runs once the id is known and before the item file is written (an answer written there is never seen as open).
async function newItem($: D, a: { root: string; session: string }, toolUseId: string | undefined, fields: Pick<Item, 'kind'> & Partial<Item>, before?: (id: string) => Promise<void>): Promise<Item> {
  const now = await $.clock.now()
  const msgs = await $.session.messages().catch(() => [])
  const item = { id: itemId(a.session, toolUseId ?? String(now)), at: now, ...(await origin($, a, msgs)), context: contextOf(msgs), ...(pictures.length && fields.kind !== 'card' ? { pictures } : {}), ...fields }
  await before?.(item.id)
  await $.fs.write(`${a.root}/items/${item.id}.json`, JSON.stringify(item))
  return item
}

// The timer starts with the chat's first prompt or watched tool call: session.start is router.ts's (one unmatched hook per
// event and module). A chat restarted with a delivered-to-it answer waiting gets it after its next prompt.
// Ask items this process has a live dialog and waiter for; an answered ask not in it is a dead dialog (chat restarted, plugin reloaded).
const waited = new Set<string>()
// The text of each answer this module delivered to its chat, with the item it came from: a delivered prompt is his word only for
// that item's record (deliveredHeard), never for another item that happens to ask the same question.
const deliveredFrom = new Map<string, string>()
let timer: ReturnType<D['clock']['every']> | undefined
// This main turn's wrap_up recap (set once the call went through, cleared when the turn starts and ends) and where the
// turn's prompt came from. A plugin reload between the wrap_up and the turn's end loses the mark, so that one
// finish is not reported; upgrade to a file if reports are seen missing.
let wrapRecap: string | undefined
let turnOrigin: string | undefined
// The main turn is running. The inbox chat sends no wake then: a prompt queued mid-turn enters only after it, by when
// the person has often answered its items (2026-11-12: "3 new items" woke it, all three answered, list "nothing pending").
let inTurn = false
// The inbox chat: the person spoke in this turn (typed it, or answered one of its dialogs). Only then may it write into a chat.
let heard = false
// The inbox chat: what he typed in this turn (his own words), the answer on record for an item the turn answers.
let typedHere: string | undefined
// How long the inbox chat's "busy" and "he spoke" files count once this copy has not seen the turn (a reload mid-turn, or a
// crash that never ended it): after a crash the wake stays silent and a send stays open this long (owner, 2026-11-13: 30 min, not 3 h).
const CRASH_MS = 30 * 60000
// A chat the inbox started got its brief on how to report (once per plugin load).
let briefed = false
export const STARTED_BRIEF = 'This chat was started from the person\'s inbox, and he reads it there, not here: put every question to him in AskUserQuestion (it reaches his inbox), and end your last turn with one summary in his language of at most 5 short lines, no labels, the decision he must take first. Nothing else after it, and do not repeat it.'
// Called from router.ts's session.start too (one unmatched hook per event and module): it runs again when the plugin
// reloads (an update), which drops this timer, so the inbox chat is not left without its wake.
export async function startInboxTimer($: M): Promise<void> {
  startMail($)
  if (!timer && ((await active($).catch(() => undefined)) || (await inboxSelf($).catch(() => undefined)))) startTimer($)
  // A phone question left open by the copy before a reload or a restart: without its loop it never went to the phone.
  if (phoneTimer) return
  const a = await phoneOnly($).catch(() => undefined)
  if (!a) return
  const now = await $.clock.now()
  if ((await openItems($, a)).some((it) => it.phone === true && now - it.at < STALE_MS)) startPhone($)
}
function startTimer($: D): void {
  startTelegram($) // its own 1 s timer: this one can be busy for a minute, and a tap must not wait behind it
  startSoon($)
  if (timer) return
  let busy = false
  timer = $.clock.every(TICK_MS, () => {
    if (busy) return
    busy = true
    void tick($).catch(() => undefined).finally(() => { busy = false })
  })
}

// His answer enters the chat within a second or two of his tap: a new file changes the time of answers/, one look a second. The 15 s
// tick alone held a box's answer 1-18 s, 8 s on average (23 answers of 2026-12-29 and 30 [M150]). A chat that is busy just then takes it at its
// turn's end, or on the tick.
const SOON_MS = 1000
let soonTimer: ReturnType<D['clock']['every']> | undefined
let answersAt: number | undefined
function startSoon($: D): void {
  soonTimer ??= $.clock.every(SOON_MS, () => { void soonTick($).catch(() => undefined) })
}
async function soonTick($: D): Promise<void> {
  const dir = await claudeDir($)
  if (!has(dir)) return
  const at = await $.fs.stat(`${dir}/makarasty/inbox/answers`).then((s) => s.mtimeMs, () => 0)
  if (at === answersAt) return
  answersAt = at
  const a = (await active($)) ?? (await phoneOnly($))
  if (a) await deliverOnce($, a)
}

// The phone-only loop runs only while this chat has a phone ask open, or an answer from the phone still to enter it; then it
// stops with its Telegram poll (a chat with no open question has no timer). It starts the poll once an ask is pushed.
let phoneTimer: ReturnType<D['clock']['every']> | undefined
function startPhone($: D): void {
  startSoon($)
  if (phoneTimer) return
  let busy = false
  phoneTimer = $.clock.every(TICK_MS, () => {
    if (busy) return
    busy = true
    void phoneTick($).catch(() => undefined).finally(() => { busy = false })
  })
}
async function phoneTick($: D): Promise<void> {
  const a = await phoneFor($) // muted since it was asked: the loop ends below, with a line that says why
  const after = (await phoneAfterMs($)) ?? Infinity
  let left = false
  if (a) {
    await deliverOnce($, a).catch(() => undefined)
    const now = await $.clock.now()
    for (const it of await openItems($, a)) {
      if (it.phone !== true) continue
      left = true
      if (now - it.at < after || !(await pushDue($, a.root, it.id, now))) continue
      await cli($, a.dir, ['push', it.id], PUSH_MS).catch(() => undefined)
      phonePushed = true
      startTelegram($) // his tap comes back through the poll
    }
    left ||= await phoneUndelivered($, a)
  }
  if (left) return
  phoneTimer?.cancel(); phoneTimer = undefined
  if (timer) return
  soonTimer?.cancel(); soonTimer = undefined
  stopTelegram()
  // One last poll: its sweep collapses the phone message of a question answered here, so no tap lands on it later.
  if (phonePushed) { phonePushed = false; await telegramTick($).catch(() => undefined) }
}
let phonePushed = false
const PUSH_MS = 590000 // a dialog's messages, up to 220 s for one with pictures (inbox.mts); the engine refuses over 600000
// An answer from the phone to a phone box that has not entered this chat yet (it waits for the chat's idle moment).
async function phoneUndelivered($: D, a: { root: string; session: string }): Promise<boolean> {
  for (const f of await $.fs.list(`${a.root}/answers`).catch(() => [])) {
    const id = f.name.slice(0, -5)
    if (!f.name.endsWith('.json') || !ownedBy(f.name, a.session) || (await $.fs.exists(`${a.root}/delivered/${id}`)) || (await $.fs.exists(`${a.root}/skipped/${id}`))) continue
    const it = await readItem($, `${a.root}/items/${id}.json`)
    if (it?.phone === true && it.kind === 'choice' && (await readAnswer($, `${a.root}/answers/${f.name}`))?.by === 'inbox') return true
  }
  return false
}
// pushed/<id> is empty once pushed, or {fails, at} after a failed try (inbox.mts push: 3 tries, 5 min apart).
async function pushDue($: D, root: string, id: string, now: number): Promise<boolean> {
  if (!(await $.fs.exists(`${root}/pushed/${id}`))) return true
  const m = await readRec($, `${root}/pushed/${id}`)
  return m !== undefined && typeof m['fails'] === 'number' && typeof m['at'] === 'number' && m['fails'] < 3 && now - m['at'] >= 300000
}

// The arguments of a tool the engine's table does not type (an MCP tool's are `[argument: string]: unknown`), read the guarded way.
const fieldOf = (e: object, key: string): unknown => (isRec(e) ? e[key] : undefined)
const textOf = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
// A box whose only buttons are the app's own (`action: "archive"`) has no words of its chat: the phone makes its own from the question
// (2026-12-30: «Архивировать этот чат?» came with one button, "archive").
const labelsOf = (v: unknown): string[] => {
  const xs = Array.isArray(v) ? v.filter(isRec) : []
  return xs.some((x) => has(textOf(x['label']))) ? xs.map((x) => filled(textOf(x['label'])) ?? textOf(x['action'])).filter(has) : []
}
// What the box says under each button (`line`): the phone shows it beside the option.
const linesOf = (v: unknown): Record<string, string> | undefined => {
  const lines = (Array.isArray(v) ? v.filter(isRec) : []).flatMap((x) => { const [label, line] = [textOf(x['label']), textOf(x['line'])]; return has(label) && has(line) ? [[label, line] as const] : [] })
  return lines.length ? Object.fromEntries(lines) : undefined
}

function parseAnswer(text: string): Answer | undefined {
  try {
    const v: unknown = JSON.parse(text)
    return isAnswer(v) ? v : undefined
  } catch { return undefined }
}

export const register: Register = (on) => {
  chan = { at: -Infinity, yes: true } // a reload asks again
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (e.tool !== 'AskUserQuestion') return next(e)
    const source = e.metadata?.source ?? ''
    const flagged = source.startsWith('inbox:') ? source.slice(6).split(',').filter(Boolean) : []
    const me = await inboxSelf($).catch(() => undefined)
    if (me) {
      const deny = (await inboxChatDeny($, me, source)) ?? (await sourceDeny($, me, e.questions, flagged))
      if (has(deny)) return { deny }
    }
    if (me || source === 'inbox' || source.startsWith('inbox:')) {
      const r = await (me && !source ? next(e) : inboxAsk($, e, next, flagged))
      if (me && personAnswered(r)) {
        await hear($, me.root) // his pick in this turn: a send he asks for in it is his command
        await heardDialog($, me.root, flagged, r).catch(() => undefined)
      }
      return r
    }
    const full = await active($)
    const watched = full && !(await muted($, full).catch(() => false)) && (await enrolled($, full).catch(() => false)) ? full : undefined
    const phone = watched ? undefined : await phoneFor($).catch(() => undefined)
    const a = watched ?? phone
    if (!a) return next(e)
    if (phone) startPhone($); else startTimer($)
    const questions = e.questions.map((q) => ({ ...q, options: [...q.options] }))
    await supersede($, a, questions).catch(() => undefined)
    // A "continue?" for work already under way, and the person said continue questions are answered yes: answered at once.
    // The value says who answered, so the asking chat does not take it for the person's own words; auto.jsonl is what `list` shows him.
    const standing = phone ? undefined : continueAnswer({ id: '', kind: 'ask', at: 0, session: '', cwd: '', chat: '', questions }) // an inbox rule: a phone-only ask only waits
    const rule = standing ? await continueRule($, a.dir) : undefined
    const got: { auto?: Answer } = {} // set in the callback: a bare `let` is narrowed to undefined after it
    const item = await newItem($, a, e.tool_use_id, { kind: 'ask', questions, ...(phone ? { phone: true } : {}) }, async (id) => {
      if (!standing || !has(rule) || (await $.fs.exists(`${a.root}/answers/${id}.json`))) return
      const by = (label: string) => `${label} [answered by the person's standing rule: "${rule}"]`
      got.auto = { id, at: await $.clock.now(), by: 'inbox', answers: Object.fromEntries(Object.entries(standing).map(([q, l]) => [q, by(l)])), standing: true }
      await $.fs.write(`${a.root}/answers/${id}.json`, JSON.stringify(got.auto))
    })
    const auto = got.auto
    if (auto && standing && has(rule)) {
      // Read-and-rewrite (no append in $.fs); two chats auto-answering within milliseconds can lose a line.
      const old = (await $.fs.read(`${a.root}/auto.jsonl`).catch(() => ''))
      const lines = Object.entries(standing).map(([question, label]) => JSON.stringify({ at: auto.at, id: item.id, chat: item.chat, question, label, rule }))
      await $.fs.write(`${a.root}/auto.jsonl`, `${old}${old && !old.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`).catch(() => undefined)
      await $.fs.write(`${a.root}/delivered/${item.id}`, String(await $.clock.now())).catch(() => undefined) // returned here, not to be delivered again
      return { result: toResult(item, auto) }
    }
    const state = { settled: false }
    waited.add(item.id)
    try {
    const dialog = next(e).then((r) => { state.settled = true; return { r } }, (err: unknown) => { state.settled = true; return { err } })
    const inbox = (async (): Promise<Answer | undefined> => {
      while (!state.settled) {
        const r = await cli($, a.dir, ['wait', item.id, String(WAIT_MS - 10000)], WAIT_MS).catch(() => undefined)
        // An inbox answer `answer` kept but did not send (muted, archived: skipped/ is written first) never reaches the dialog.
        if (r?.exitCode === 0) return (await $.fs.exists(`${a.root}/skipped/${item.id}`)) ? undefined : parseAnswer(r.stdout)
        if (!r || r.exitCode !== 3) return undefined // the waiter cannot run: the dialog alone answers, as without the inbox
      }
      return undefined
    })()
    const won = await Promise.race([dialog.then((d) => ({ d })), inbox.then((ans) => ({ ans }))])
    if ('ans' in won && won.ans && won.ans.by === 'inbox') {
      await $.fs.write(`${a.root}/delivered/${item.id}`, String(await $.clock.now())).catch(() => undefined) // the chat has it: the tick must not send it again
      return { result: toResult(item, won.ans) }
    }
    const d = 'd' in won ? won.d : await dialog
    // Answered here (or Esc): the item leaves the inbox; the waiter sees the answer file and exits.
    await cli($, a.dir, ['done', item.id]).catch(() => undefined)
    // An inbox answer that landed as the dialog closed is not the chat's answer: mark it taken so the tick does not deliver it.
    if ((await readAnswer($, `${a.root}/answers/${item.id}.json`))?.by === 'inbox') await $.fs.write(`${a.root}/delivered/${item.id}`, String(await $.clock.now())).catch(() => undefined)
    if ('err' in d) throw d.err
    return d.r
    } finally { waited.delete(item.id) }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const r = await next(e)
    const input = { ask: textOf(fieldOf(e, 'ask')), recap: textOf(fieldOf(e, 'recap')), actions: labelsOf(fieldOf(e, 'actions')), lines: linesOf(fieldOf(e, 'actions')), tool_use_id: e.tool_use_id, agentId: e.agentId }
    if (!r.isError && !has(r.deny) && !has(input.agentId)) wrapRecap = (input.recap ?? '').trim()
    if (input.ask === undefined || input.ask.trim() === '' || r.isError || has(r.deny)) return r
    const full = await active($)
    if (full) startTimer($)
    const watched = full && !(await silent($, full)) ? full : undefined
    const phone = watched ? undefined : await phoneFor($).catch(() => undefined)
    const a = watched ?? phone
    if (a && (await reasked($, a, input.ask).catch(() => 'new')) === 'new') {
      await newItem($, a, input.tool_use_id, { kind: 'choice', ask: input.ask, recap: input.recap, actions: input.actions, ...(input.lines ? { lines: input.lines } : {}), ...(phone ? { phone: true } : {}) }).catch(() => undefined)
      if (phone) startPhone($)
    }
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'SendUserFile' }, async ($, e, next) => {
    const r = await next(e)
    if (e.tool !== 'SendUserFile' || has(e.agentId) || r.isError || has(r.deny)) return r // one he was not shown here goes nowhere else
    const cwd = await $.session.cwd().catch(() => '')
    const shown = e.files.filter((f) => /\.(png|jpe?g|webp)$/iu.test(f)).map((f): Picture => ({ path: /^(?:[a-z]:)?[\\/]/iu.test(f) ? f : `${cwd}/${f}`, ...(has(e.caption) ? { caption: e.caption } : {}) }))
    pictures = [...pictures, ...shown].slice(-PICTURES)
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_session__start_session' }, async ($, e, next) => {
    const r = await next(e)
    const input = { initiation: textOf(fieldOf(e, 'initiation')), title: textOf(fieldOf(e, 'title')), prompt: textOf(fieldOf(e, 'prompt')), background: textOf(fieldOf(e, 'background')), tool_use_id: e.tool_use_id, proposal_id: textOf(fieldOf(e, 'proposal_id')) }
    const text = r.text ?? (typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? ''))
    const taskId = /task_id:\s*(task_\w+)/u.exec(text)?.[1]
    // The chat started its own proposal (start_session with its proposal_id, on his word here): its card is done, not
    // left open to reach the inbox and his phone later (2026-11-17: three started cards came to Telegram).
    if (has(input.proposal_id) && !r.isError && !has(r.deny)) {
      const a0 = await active($).catch(() => undefined)
      if (a0) for (const it of await openItems($, a0).catch(() => [])) if (it.kind === 'card' && it.taskId === input.proposal_id) await cli($, a0.dir, ['done', it.id]).catch(() => undefined)
    }
    // A session the inbox chat starts reports its finishes here (the operator's rule: reports from the coordinator's chats).
    const started = !r.isError && !has(r.deny) && input.initiation !== 'own_initiative' ? /local_[0-9a-f]{8}-[0-9a-f-]{27}/u.exec(text)?.[0] : undefined
    const me = has(started) ? await inboxSelf($).catch(() => undefined) : undefined
    if (me && has(started)) await $.fs.write(`${me.root}/reports/on/${started}`, `started ${await $.clock.now()}`).catch(() => undefined)
    if (input.initiation !== 'own_initiative' || !has(taskId) || r.isError || has(r.deny)) return r
    const a = await active($)
    if (a) startTimer($)
    if (a && !(await silent($, a))) await newItem($, a, input.tool_use_id, { kind: 'card', title: input.title, brief: input.prompt, background: input.background, taskId }).catch(() => undefined)
    return r
  }).catch((_$, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    noteTurnStart(deliveredYes(e.text) && (await deliveredHeard($, e.text).catch(() => false))) // push-guard's turn word
    pictures = []
    wrapRecap = undefined // a subagent's run raises no turn.start: this is the main loop's
    inTurn = true
    await markTurn($, 'busy').catch(() => undefined)
    const me = await inboxSelf($).catch(() => undefined)
    if (me) await $.fs.write(`${me.root}/turn`, `busy ${await $.clock.now()}`).catch(() => undefined) // the watchdog reads it
    return next(e)
  }).catch((_$, e, next) => next(e))

  // A turn that ends with a question in prose only: it becomes a box item, unless the turn already asked formally.
  // A working turn of a chat switched on for reports, with no question left: one finish report.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    const recap = has(e.agentId) ? undefined : wrapRecap
    const turnFrom = has(e.agentId) ? undefined : turnOrigin
    if (!has(e.agentId)) { wrapRecap = undefined; turnOrigin = undefined; inTurn = false; heard = false; typedHere = undefined }
    await startInboxTimer($).catch(() => undefined)
    if (has(e.agentId)) return r
    const me = await inboxSelf($).catch(() => undefined)
    if (me) {
      await $.fs.write(`${me.root}/turn`, `idle ${await $.clock.now()}`).catch(() => undefined)
      await $.fs.write(`${me.root}/heard`, '').catch(() => undefined) // his word was for that turn only
      // At once, not at the next tick: items that came in while this turn ran (2026-11-12: a dialog here stayed open an
      // hour, three items arrived, and the person typed his next prompt 9 s after it closed, before any tick) [M63].
      void wakeOnce($, me).catch(() => undefined)
      return r
    }
    turnCompleted = true
    void mailOnce($).catch(() => undefined) // a letter that came in while this turn ran
    const mine = await markTurn($, 'idle').catch(() => undefined)
    if (mine) void deliverOnce($, mine).catch(() => undefined) // answers that came in while this turn ran
    if (e.isAborted || (e.reason !== 'answer' && e.reason !== 'error')) return r
    const a = await active($).catch(() => undefined)
    const q = e.reason === 'answer' ? proseQuestion(e.answer ?? '') : undefined
    const since = (await $.clock.now()) - (e.durationMs ?? 0) - 1000
    if (!a || (await silent($, a))) {
      // A chat the inbox does not watch: the question is the phone's, as its dialogs and boxes are.
      const phone = has(q) ? await phoneFor($).catch(() => undefined) : undefined
      if (phone && has(q) && !(await nobodysChat($, phone)) && !(await askedSince($, phone, since))) {
        await fileProse($, phone, e, q, true)
        startPhone($)
      }
      return r
    }
    // Every working turn of an enrolled chat: a plain reply with no wrap_up is a finish too (2026-11-12: a started tests session's second finish, a 6 min timeout, wrote nothing).
    // Not a turn the person typed (he is in that chat and sees it), not a /loop tick, and not a one-word reply with no recap.
    const quiet = e.reason !== 'error' && !has(recap) && (e.answer ?? '').trim().split(/\s+/u).filter(Boolean).length < 2
    const reports = turnFrom !== 'scheduled-trigger' && turnFrom !== 'composer' && turnFrom !== 'bridge' && !quiet && (await enrolled($, a))
    if (!has(q) && !reports) return r
    const asked = await askedSince($, a, since)
    if (has(q) && !asked) {
      startTimer($)
      await fileProse($, a, e, q, false)
    } else if (reports && !asked) {
      const started = await startedBy($, a)
      await finishReport($, a, e, recap, started || e.reason === 'error' || waitsOnPerson(e.answer ?? ''), started).catch(() => undefined)
    }
    return r
  }).catch((_$, e, next) => next(e))

  // The person answered here, or a card was started by a click: close those items so the inbox stops showing them.
  on('prompt.submit', async ($, submitted, next) => {
    const pushNote = await notePrompt($, submitted) // push-guard's turn word: the engine takes one prompt.submit hook per module, and this is it
    const e = pushNote === undefined ? submitted : { ...submitted, context: [...(submitted.context ?? []), pushNote] } // his withdrawal for a repository: what was forgotten
    await noteSkillPrompt($, e).catch(() => undefined) // starts the skill router's small model; never waits for it
    if (!timer && ((await active($).catch(() => undefined)) || (await inboxSelf($).catch(() => undefined)))) startTimer($)
    if (!has(e.turnId)) turnOrigin = e.origin?.kind // a prompt that starts a turn (one delivered into a running turn does not)
    const started = /started your suggested background task (task_\w+)/u.exec(e.text)?.[1]
    const typed = e.origin?.kind === 'composer' || e.origin?.kind === 'bridge'
    if (typed) await capture($, e.text).catch(() => undefined)
    // His message from Telegram is his word (owner, 2026-11-17: «Да, как с клавиатуры»): a start's consent and a send's.
    if (e.origin?.kind === 'plugin' && e.origin.name === 'makarasty-tools' && isTelegramPrompt(e.text)) {
      const me = await inboxSelf($).catch(() => undefined)
      if (me) { await capture($, telegramWords(e.text), 'telegram').catch(() => undefined); await hear($, me.root) }
    }
    if (typed) {
      // The person writes to the inbox chat: the finish reports waiting for their batch go with this prompt.
      const me = await inboxSelf($).catch(() => undefined)
      if (me && hisWords(e.text)) { await hear($, me.root); typedHere = ownWords(e.text) } // a plugin message can arrive as a composer prompt: not his word
      const waiting = me ? await waitingReports($, me).catch(() => []) : []
      if (me && waiting.length) {
        for (const w of waiting) await $.fs.write(`${me.root}/reports/announced/${w.id}`, '').catch(() => undefined)
        return next({ ...e, context: [...(e.context ?? []), `Inbox: ${finishedLine(waiting)} Show them with the makarasty-tools inbox skill (inbox.mts list) along with what the person asks.`] })
      }
    }
    const his = typed && hisWords(e.text) // a plugin message typed as composer text answers nothing
    // A phone-only ask open here: his typing answers it too. Read on his own typing as well, not only while the phone timer
    // runs: a plugin reload drops the timer, and the ask then stayed on the phone 12 h after he had answered here.
    const a = (await active($).catch(() => undefined)) ?? (phoneTimer || his ? await phoneOnly($).catch(() => undefined) : undefined)
    let phone: { text: string; told: () => Promise<void> } | undefined
    if (a && (his || has(started))) {
      const open = await openItems($, a)
      if (his) phone = await phonePicks($, a, open).catch(() => undefined)
      for (const it of open) {
        // He writes here: every question of this chat but a card (it stays a proposal) and a dialog still open here is
        // answered by what he writes, so the inbox stops asking it.
        if ((his && it.kind !== 'card' && !waited.has(it.id)) || (has(started) && it.kind === 'card' && it.taskId === started)) await cli($, a.dir, ['done', it.id]).catch(() => undefined)
      }
      // An inbox answer still waiting for this chat's idle moment is not sent once he wrote here himself (owner, 2026-11-13).
      if (his) await skipUndelivered($, a, 'you wrote in that chat after the question').catch(() => undefined)
    }
    // A chat the inbox started: it reports into the inbox, so its questions and its last message are what the person reads there.
    if (a && !briefed && !typed && (await startedBy($, a).catch(() => false)) && !(await muted($, a).catch(() => false))) {
      briefed = true
      return next({ ...e, context: [...(e.context ?? []), STARTED_BRIEF] })
    }
    const r = await next(phone ? { ...e, context: [...(e.context ?? []), phone.text] } : e)
    // Marked only once the prompt went on (not refused by a later hook): a failed write tells a pick twice, never loses one. The list
    // is per item (partial/<item>.json.told), so a question of the same words in another item is its own.
    if (r.drop === undefined) await phone?.told()
    return r
  }).catch((_$, e, next) => next(e))

  // The inbox writes into another chat only on the person's command (owner, 2026-11-13: a finished chat asked him for X, the
  // inbox sent it a message, the chat redid its work and burned tokens). A send from the inbox chat goes only in a turn he
  // typed, or after he answered one of its dialogs in this turn; never to a muted chat.
  for (const tool of ['SendMessage', 'mcp__ccd_session_mgmt__send_message'] as const) {
    on('tool.call', { tool: [tool] }, async ($, e, next) => {
      const me = await inboxSelf($).catch(() => undefined)
      if (!me) return next(e)
      const to = textOf(fieldOf(e, 'to')) ?? textOf(fieldOf(e, 'session_id')) ?? ''
      // Not a chat: this chat's own subagents and its main loop. Agent ids are a + 15-17 hex; a teammate by another name is gated.
      if (to === 'main' || /^a[0-9a-f]{15,17}$/u.test(to)) return next(e)
      if (to && (await mutedTarget($, me.root, to))) return { deny: `The person muted ${to}: the inbox writes nothing into it. Say so in one line.` }
      // The brief of a chat `inbox.mts start` made (a relaunch, a start drained later): that start had his word or his standing answer.
      if (await startedName($, me.root, to)) return next(e)
      if (!(await heardNow($, me.root))) return { deny: 'This chat is the inbox: it writes into another chat only on the person\'s own command, and he has not given one in this turn (a report, a wake or a session event is not his command). Show him what that chat said and stop; if a send would help, ask him in one AskUserQuestion with the exact text, and send only on his yes.' }
      return next(e)
    }).catch((_$, e, next) => next(e))
  }

  // The inbox chat answers an item with `inbox.mts answer <id>` in a turn the person typed: what he typed is the answer on
  // record (consent.ts Heard), written before the answer file. The model's own answer text is never the record.
  on('tool.call', { tool: /^(Bash|PowerShell)$/u }, async ($, e, next) => {
    const said = typedHere
    const ids = has(said) ? [...(textOf(fieldOf(e, 'command')) ?? '').matchAll(/inbox\.mts["']?\s+answer\s+["']?([\w~-]+)/gu)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])) : []
    const me = ids.length ? await inboxSelf($).catch(() => undefined) : undefined
    if (me && has(said)) {
      const now = await $.clock.now()
      for (const id of ids) {
        const it = await readItem($, `${me.root}/items/${id.split('~').map(safe).join('~')}.json`)
        if (it) await writeHeard($, me.root, it.id, { at: now, via: 'typed', pairs: questionsOf(it).map((question) => ({ question, answer: said })) }).catch(() => undefined)
      }
    }
    return next(e)
  }).catch((_$, e, next) => next(e))

}

// The turn already left a dialog or a box open: its last line is not filed a second time. A card is no question and no finish.
async function askedSince($: D, a: Chat, since: number): Promise<boolean> {
  return (await openItems($, a)).some((it) => it.at >= since && it.kind !== 'card')
}
// A question asked in the text only, as a box with no buttons: the question, and the reply above it from its start (the verdict
// comes first). Its last 700 characters were kept before: they began mid-word and held mostly the checks (owner, 2026-12-23).
async function fileProse($: D, a: Chat, e: { answer?: string; turnId: string }, q: string, phone: boolean): Promise<void> {
  const answer = (e.answer ?? '').trim(), at = answer.lastIndexOf(q)
  const tail = (at < 0 ? answer : answer.slice(0, at)).replace(/[\s*_]+$/u, '')
  if ((await reasked($, a, q).catch(() => 'new')) === 'new') await newItem($, a, `turn-${e.turnId}`, { kind: 'choice', ask: q, recap: tail.length > 3000 ? `${tail.slice(0, 2999)}…` : tail, actions: [], ...(phone ? { phone: true } : {}) }).catch(() => undefined)
}

// The inbox chat's own dialog (metadata.source `inbox:<id>,<id>`): when the person answers every one of those items in
// its own chat first, the dialog here closes by itself instead of hanging on a question nobody waits for any more.
export const ANSWERED_THERE = '[answered in its own chat]'
// The queue: a dialog here that has waited REFRESH_MS when a new item comes in is closed and asked again with every open
// item, so a person who comes back sees all of them at once, not the one asked before he left (2026-11-12: 12 of the
// inbox chat's 38 dialogs had an item come in while open and still waiting when it closed; one stayed open 59 min) [M63].
export const REFRESH_MS = 10 * 60 * 1000
export const NOT_YET = '[not answered yet: more items came in while this dialog waited; ask again with every open item, these first]'
let openDialog: { since: number; refresh: () => void } | undefined
type AskCall = Extract<ToolCallInput, { tool: 'AskUserQuestion' }>
type AskResult = ToolCallResult<'AskUserQuestion'>
type AskNext = Next<'tool.call', AskCall>
async function inboxAsk($: D, e: AskCall, next: AskNext, ids: string[]): Promise<AskResult> {
  const dir = await claudeDir($)
  if (!ids.length || !has(dir)) return next(e)
  const refreshed = new Promise<true>((r) => { void $.clock.now().then((since) => { openDialog = { since, refresh: () => { r(true) } } }) })
  try { return await inboxDialog($, e, next, ids, dir, refreshed) } finally { openDialog = undefined }
}
async function inboxDialog($: D, e: AskCall, next: AskNext, ids: string[], dir: string, refreshed: Promise<true>): Promise<AskResult> {
  const state = { settled: false }
  const dialog = next(e).then((r) => { state.settled = true; return { r } }, (err: unknown) => { state.settled = true; return { err } })
  const there = (async (): Promise<boolean> => {
    while (!state.settled) {
      const r = await cli($, dir, ['wait', ids.join(','), String(WAIT_MS - 10000)], WAIT_MS).catch(() => undefined)
      if (r?.exitCode === 0) return true
      if (!r || r.exitCode !== 3) return false
    }
    return false
  })()
  const won = await Promise.race([dialog.then((d) => ({ d })), there.then((t) => ({ t })), refreshed.then((f) => ({ f }))])
  if ('f' in won) { state.settled = true; return { result: { questions: e.questions, answers: Object.fromEntries(e.questions.map((q) => [q.question, NOT_YET])) } } }
  if ('t' in won && won.t) return { result: { questions: e.questions, answers: Object.fromEntries(e.questions.map((q) => [q.question, ANSWERED_THERE])) } }
  const d = 'd' in won ? won.d : await dialog
  if ('err' in d) throw d.err
  return d.r
}

// The inbox chat asked a chat's question without the inbox flag, so its dialog stayed open after the person answered in
// the asking chat, and they answered twice (2026-11-12): refused here, not left to SKILL.md. A question of a session the
// inbox chat started is asked here like any other (1.19.11 refused it, assuming the app shows that session's dialog in
// this chat; the operator did not see it there and answered it in its own chat unprompted).
async function inboxChatDeny($: D, me: { dir: string; root: string; session: string }, source: string): Promise<string | undefined> {
  if (source) return undefined
  const open = await openItems($, me, false)
  if (!open.length) return undefined
  const ids = open.map((it) => it.id)
  return `This chat is the inbox and ${ids.length} item${ids.length > 1 ? 's' : ''} from other chats ${ids.length > 1 ? 'are' : 'is'} open (${ids.join(', ')}). If this dialog asks any of them, call AskUserQuestion again with metadata {"source": "inbox:<the ids it asks, comma-separated>"}, so it closes by itself once the person answers in the asking chat. A question of this chat's own: metadata {"source": "inbox"}.`
}

// The inbox chat rewords a question when it asks it, so compare words, not text: at least half of the shorter side's
// words of 4+ letters appear in the other. Word overlap, misses a full paraphrase; upgrade if one slips by.
export function sameQuestion(a: string, b: string, min = 0.5): boolean {
  return overlaps(a, b, min)
}

// Muted by the person (`inbox.mts mute`): by its session id or its app id. A muted chat is silent: no item, no report, no
// answer delivered into it. Only his explicit mute: never guessed from his typing there (owner, 2026-11-13).
// By the app id when there is one: a session cloned to another account is a second chat, muted on its own.
async function muted($: D, a: { root: string; session: string }): Promise<boolean> {
  const host = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  return $.fs.exists(`${a.root}/muted/${safe(filled(host) ?? a.session)}`)
}
// A declaration, not an arrow: cards.ts reaches it through filesCards, and the hook bundler follows $ across files only
// into function declarations.
async function silent($: D, a: { dir: string; root: string; session: string }): Promise<boolean> {
  return (await muted($, a).catch(() => false)) || (await holding($, a).catch(() => false)) || !(await enrolled($, a).catch(() => false))
}
// This chat's session cards already go to the inbox and on to his phone (cards.ts then asks nothing a second time).
export async function filesCards($: D): Promise<boolean> {
  const a = await active($).catch(() => undefined)
  return a !== undefined && !(await silent($, a))
}

// The chat asks the same dialog again (an Esc, a retry): its earlier open copy leaves the inbox, so the person sees it once.
async function supersede($: D, a: { dir: string; root: string; session: string }, questions: readonly { question: string }[]): Promise<void> {
  const text = questions.map((q) => q.question).join(' ')
  for (const it of await openItems($, a)) {
    if (it.kind === 'ask' && !waited.has(it.id) && overlaps(text, (it.questions ?? []).map((q) => q.question).join(' '), SAME_ASK)) await cli($, a.dir, ['done', it.id, '[superseded: the chat asked it again]']).catch(() => undefined)
  }
}

// The inbox chat asks an item: every question starts with its source (core.mts sourceTag), and every item it names is asked.
async function sourceDeny($: D, me: { root: string }, questions: readonly { question: string }[], ids: string[]): Promise<string | undefined> {
  const items = (await Promise.all(ids.map((id) => readItem($, `${me.root}/items/${id.split('~').map(safe).join('~')}.json`)))).filter((x): x is Item => !!x)
  if (!items.length) return undefined
  const bad = questions.filter((q) => !items.some((it) => namesSource(q.question, it)))
  const missed = items.filter((it) => !questions.some((q) => namesSource(q.question, it)))
  if (!bad.length && !missed.length) return undefined
  return `Every inbox question starts with where it comes from, so the person knows which chat asks. Start each question with its item's source, exactly: ${items.map((it) => `"${sourceTag(it)}: " (${it.id})`).join(', ')}; then call AskUserQuestion again with the same metadata. Put each chat's [title](#local_id) link in your text right above the call.`
}

// He spoke in this turn: a file, so a plugin reload mid-turn keeps it (written on his prompt or dialog answer, cleared at the turn's end).
async function hear($: D, root: string): Promise<void> { heard = true; await $.fs.write(`${root}/heard`, String(await $.clock.now())).catch(() => undefined) }
async function heardNow($: D, root: string): Promise<boolean> {
  const at = Number((await $.fs.read(`${root}/heard`).catch(() => '')).trim()) || 0
  return heard || (at > 0 && (await $.clock.now()) - at < CRASH_MS) // the file outlives a reload; a turn that died before its end leaves it
}
// A muted chat, named by its app id, session id, or its title (SendMessage takes a name; mute keeps the title in its file).
async function mutedTarget($: D, root: string, to: string): Promise<boolean> {
  // A broadcast reaches a muted chat too, so none goes while any chat is muted; send one by one
  if (to.trim() === '*') return (await $.fs.list(`${root}/muted`).catch(() => [])).length > 0
  if (safe(to) && ((await $.fs.exists(`${root}/muted/${safe(to)}`)) || (await $.fs.exists(`${root}/muted-cli/${safe(to)}`)))) return true
  const t = to.trim().toLowerCase()
  if (t.length < 4) return false
  for (const f of await $.fs.list(`${root}/muted`).catch(() => [])) {
    const title = (await $.fs.read(`${root}/muted/${f.name}`).catch(() => '')).trim().toLowerCase()
    if (title.length >= 4 && !/^\d{4}-\d\d-\d\d/u.test(title) && title === t) return true
  }
  return false
}
// A name `inbox.mts start` gave a new chat in the last 30 min (its journal in starts/): its one brief goes then, once.
async function startedName($: D, root: string, to: string): Promise<boolean> {
  if (!to) return false
  const now = await $.clock.now()
  for (const f of await $.fs.list(`${root}/starts`).catch(() => [])) {
    if (!f.name.endsWith('.json') || (await $.fs.exists(`${root}/brief-sent/${f.name}`))) continue
    const j = await readRec($, `${root}/starts/${f.name}`)
    if (j?.['name'] === to && (j['state'] === 'imported' || j['state'] === 'done') && now - (Date.parse(String(j['updated'])) || 0) < 30 * 60000) {
      await $.fs.write(`${root}/brief-sent/${f.name}`, String(now)).catch(() => undefined)
      return true // the brief, right after the start; later sends need his word
    }
  }
  return false
}

// The dialog's result holds at least one real answer of his (not a closed-by-itself marker).
function answersOf(r: unknown): Rec {
  const result = isRec(r) ? r['result'] : undefined
  const answers = isRec(result) ? result['answers'] : undefined
  return isRec(answers) ? answers : {}
}
function personAnswered(r: unknown): boolean {
  return Object.values(answersOf(r)).some((v) => typeof v === 'string' && v.trim() !== '' && v !== NOT_YET && v !== ANSWERED_THERE)
}

const questionsOf = (it: Item): string[] => (it.kind === 'ask' ? (it.questions ?? []).map((q) => q.question) : it.kind === 'choice' ? [it.ask ?? ''] : [])

// His pick in the inbox chat's dialog, on record (consent.ts Heard) for each item the dialog asked, before the model
// writes the answer file. A question goes to the one item whose source it names (two items of one chat: the one it
// overlaps), with that source tag taken off, so the record holds the question as he read it.
async function heardDialog($: D, root: string, ids: string[], r: unknown): Promise<void> {
  const answers = Object.entries(answersOf(r))
    .filter((x): x is [string, string] => typeof x[1] === 'string' && x[1].trim() !== '' && x[1] !== NOT_YET && x[1] !== ANSWERED_THERE)
  const items = (await Promise.all(ids.map((id) => readItem($, `${root}/items/${id.split('~').map(safe).join('~')}.json`)))).filter((x): x is Item => !!x)
  const now = await $.clock.now()
  for (const it of items) {
    const pairs: Pair[] = []
    for (const [q, answer] of answers) {
      const named = items.filter((o) => namesSource(q, o))
      const near = named.length > 1 ? named.filter((o) => overlaps(q, body(o), 0.5)) : named
      if (near.length !== 1 || near[0] !== it) continue
      let cut = 1
      while (cut < q.length && !namesSource(q.slice(0, cut), it)) cut++
      pairs.push({ question: q.slice(cut).replace(/^[\s:·—-]+/u, ''), answer })
    }
    if (pairs.length) await writeHeard($, root, it.id, { at: now, via: 'dialog', pairs })
  }
}

// In an asking chat: this turn's prompt is the inbox's delivery of an answer to one of its push questions, and his act
// behind that answer is on record (consent.ts Heard), at most STALE_MS old: the age an answer may still be delivered at.
async function deliveredHeard($: D, text: string): Promise<boolean> {
  const a = (await active($)) ?? (await phoneOnly($).catch(() => undefined)) // his tap on a phone-only box counts as well
  if (!a) return false
  const pairs = deliveredPairs(text)
  const now = await $.clock.now()
  // The item this very text was delivered from: another item's record is never read for it (no replay across items).
  // Single use: the text this module itself submitted is looked up once (turn.start carries no origin; the registered text is the
  // proof the plugin sent it), so a copy of it pasted later finds nothing.
  const key = unframe(text).text.trim()
  const id = deliveredFrom.get(key)
  deliveredFrom.delete(key)
  if (id === undefined || !ownedBy(id, a.session)) return false
  const heardOf = await readHeard($, a.root, id)
  if (!heardOf || now - heardOf.at > STALE_MS) return false
  const it = await readItem($, `${a.root}/items/${id}.json`)
  return !!it && questionsOf(it).some((q) => pairs.some((p) => p.question === q) && heardYes(q, heardOf))
}

// He wrote in this chat after the question (said.jsonl, what the hook keeps of his typing).
async function typedAfter($: D, a: { root: string; session: string }, at: number): Promise<boolean> {
  for (const l of (await $.fs.read(`${a.root}/said.jsonl`).catch(() => '')).split(/\r?\n/u)) {
    try {
      const s: unknown = JSON.parse(l)
      if (isRec(s) && s['session'] === a.session && typeof s['at'] === 'number' && s['at'] > at) return true
    } catch { /* torn line */ }
  }
  return false
}

// Picks he made on the phone for part of a dialog of several questions, the rest left there: without this they reached the
// chat only once every question had a pick, and were lost when he came back and wrote in the chat instead (owner,
// 2026-11-27). They go with what he types now, each pick once (`<partial>.told` lists the questions told); a "Later" is no
// pick of his and is never told. `told` records them, and is called only after the prompt carrying them went on.
async function phonePicks($: D, a: { dir: string }, open: Item[]): Promise<{ text: string; told: () => Promise<void> } | undefined> {
  const parts: string[] = [], marks: [string, string[]][] = []
  for (const it of open) {
    if (it.kind !== 'ask') continue
    const p = `${a.dir}/makarasty/telegram/partial/${it.id}.json`
    const toldRaw = await readJSON($, `${p}.told`)
    const told = Array.isArray(toldRaw) ? toldRaw.filter((q): q is string => typeof q === 'string') : []
    const fresh = Object.entries((await readRec($, p)) ?? {}).filter((x): x is [string, string] => typeof x[1] === 'string').filter(([q, v]) => !LATER.includes(v) && !told.includes(q))
    if (!fresh.length) continue
    marks.push([`${p}.told`, [...told, ...fresh.map(([q]) => q)]])
    parts.push(fresh.map(([q, v]) => `${JSON.stringify(q)}: ${JSON.stringify(v)}`).join('; '))
  }
  return parts.length ? { told: async () => { for (const [file, qs] of marks) await $.fs.write(file, JSON.stringify(qs)).catch(() => undefined) }, text: `Answers from his phone: before this message the person answered part of your open questions in Telegram and left the rest unanswered there. Take these as his answers, together with what he writes now: ${parts.join('; ')}.` } : undefined
}

// Inbox answers of this chat not delivered yet are dropped: skipped/<id> holds why, and `list` shows that line once.
async function skipUndelivered($: D, a: { root: string; session: string }, why: string): Promise<void> {
  for (const f of await $.fs.list(`${a.root}/answers`).catch(() => [])) {
    const id = f.name.slice(0, -5)
    if (!f.name.endsWith('.json') || !ownedBy(id, a.session) || waited.has(id) || (await $.fs.exists(`${a.root}/delivered/${id}`)) || (await $.fs.exists(`${a.root}/skipped/${id}`)) || !(await thisCopy($, id, a.root))) continue
    if ((await readAnswer($, `${a.root}/answers/${f.name}`))?.by === 'inbox' && (await readItem($, `${a.root}/items/${id}.json`))?.kind !== 'card') await $.fs.write(`${a.root}/skipped/${id}`, why)
  }
}

// The hold command is collecting in this chat (its list starts with `collecting`, as gates.ts reads it): each turn only
// files a complaint, so its reply is neither a question for the person nor a finish (2026-11-12: a hold chat's
// "«123 patients counted» (?" filed as a box and woke the inbox per complaint).
async function holding($: D, a: { dir: string; session: string }): Promise<boolean> {
  for (const f of [`${a.dir}/makarasty/hold/${a.session}/index.md`, `${a.dir}/makarasty/hold/${a.session}.md`]) {
    const t = await $.fs.read(f).catch(() => '')
    if (!t) continue
    if (!/^\s*collecting\b/u.test(t)) return false
    const m = await $.fs.stat(f).then((s) => s.mtimeMs, () => undefined) // as gates.ts: a list untouched for a day is stale
    return m === undefined || (await $.clock.now()) - m < 86400000
  }
  return false
}

// A chat the inbox chat started (reports/on/<id> holds "started ..." when `start` or a start_session child wrote it, not a
// timestamp alone as `report on` and `follow` leave): its finishes are urgent (the person asked to hear of each at once) and
// never folded into an earlier one when shown. The per-chat limit (urgentRecently) keeps a chat that finishes on every
// notification, a fleet coordinator, from waking more than once in 10 min.
async function startedBy($: D, a: { root: string; session: string }): Promise<boolean> {
  for (const id of [a.session, await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')]) {
    if (has(id) && (await $.fs.read(`${a.root}/reports/on/${safe(id)}`).catch(() => '')).startsWith('started')) return true
  }
  return false
}

// A last message that waits on the person: it ends in a question, or names a step only he can do. A few
// phrases in English and Russian over the last 500 chars; upgrade if a waiting finish is seen going to the batch.
const HIS_STEP = /(?<!\p{L})(you need to|you must|your turn|please run|run (this|it) (yourself|in your)|waiting for you|need(s)? your|нужно (тебе|вам|от тебя)|тебе нужно|твой ход|ваш ход|жду (тебя|твоего|вас)|запусти(те)? (сам|у себя)|сделай(те)? сам)/iu
// Said of nobody's duty: "nothing you need to do", "if you must", «если тебе нужно», «ничего делать не нужно».
const NOT_HIS_STEP = /(?<!\p{L})(nothing|no need|not need|don't need|do not need|if|unless|when|whether|ничего|не нужно|не надо|если|когда)(?!\p{L})/iu
function waitsOnPerson(answer: string): boolean {
  return proseQuestion(answer) !== undefined || answer.slice(-500).split(/[.;!?\n]+/u).some((sentence) => HIS_STEP.test(sentence) && !NOT_HIS_STEP.test(sentence))
}

// One urgent wake per chat per 10 min: its later urgent reports in the window wait for the batch.
const URGENT_EVERY_MS = 10 * 60 * 1000
async function urgentRecently($: D, a: { root: string; session: string }, now: number): Promise<boolean> {
  for (const f of await $.fs.list(`${a.root}/reports`).catch(() => [])) {
    if (!f.name.endsWith('.json') || !ownedBy(f.name, a.session)) continue
    const r = await readReport($, `${a.root}/reports/${f.name}`)
    if (r?.urgent === true && now - r.at < URGENT_EVERY_MS) return true
  }
  return false
}

// Watched: the inbox started it, or he named it (follow, report on), by its session id or its app id. A chat he opened
// himself is his: the inbox chat sees nothing of it, and no button, focus or prompt of the inbox goes into it (owner, 2026-11-18:
// «отдельно я работаю... он мне никак не должен мешать»). Its questions still reach his phone (phoneOnly), the ones on the last
// line too since 2026-12-23: «Мне в Telegram не приходит вообще абсолютно все, что я хочу увидеть». An `auto` mark, left by the old 30-minute rule, counts for nothing.
async function marked($: D, root: string, ids: (string | undefined)[]): Promise<boolean> {
  for (const id of ids) {
    const m = has(id) ? await $.fs.read(`${root}/reports/on/${safe(id)}`).then(String, () => undefined) : undefined
    if (m !== undefined && !m.startsWith('auto')) return true
  }
  return false
}
async function enrolled($: D, a: { root: string; session: string }): Promise<boolean> {
  return marked($, a.root, [a.session, await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')])
}

// One file per finish, written once: the wrap_up recap and the final message cut short. A reply that holds a secret is
// not copied: the report says to open the chat.
async function finishReport($: D, a: { root: string; session: string }, e: { answer?: string; turnId: string; reason: string }, recap: string | undefined, urgent: boolean, started: boolean): Promise<void> {
  const answer = e.answer ?? ''
  const now = await $.clock.now()
  const ring = urgent && !(await urgentRecently($, a, now).catch(() => false))
  const hit = secretIn(`${recap ?? ''}\n${answer}`)
  const rep: Report = {
    id: itemId(a.session, `turn-${e.turnId}`), at: now, ...(await origin($, a, await $.session.messages().catch(() => []))),
    ...(hit ? { excerpt: `[a ${hit.kind} in the reply: open the chat]` } : { recap: filled(recap), excerpt: excerptOf(answer) || undefined }),
    ...(e.reason === 'error' ? { error: true } : {}), ...(ring ? { urgent: true } : {}), ...(started ? { started: true } : {}),
  }
  await $.fs.write(`${a.root}/reports/${rep.id}.json`, JSON.stringify(rep))
}

// Reports from other chats the inbox chat was not woken about and has not shown yet.
async function waitingReports($: D, me: { root: string; session: string }): Promise<Report[]> {
  const names = async (d: string) => new Set((await $.fs.list(d).catch(() => [])).map((f) => f.name))
  const [told, seen] = [await names(`${me.root}/reports/announced`), await names(`${me.root}/reports/seen`)]
  const out: Report[] = []
  for (const f of await $.fs.list(`${me.root}/reports`).catch(() => [])) {
    const id = f.name.slice(0, -5)
    if (!f.name.endsWith('.json') || ownedBy(id, me.session) || told.has(id) || seen.has(id)) continue
    const r = await readReport($, `${me.root}/reports/${f.name}`)
    if (r && !(await $.fs.exists(`${me.root}/muted/${safe(r.session)}`)) && !(has(r.host) && (await $.fs.exists(`${me.root}/muted/${safe(r.host)}`)))) out.push(r)
  }
  return out
}

function finishedLine(reports: Report[]): string {
  const projects = [...new Set(reports.map((r) => r.cwd.split(/[\\/]/u).filter(Boolean).pop()))].join(', ')
  const chats = new Set(reports.map((r) => r.session)).size
  return `${chats} chat${chats > 1 ? 's' : ''} finished work (${reports.length} finish report${reports.length > 1 ? 's' : ''}: ${projects}).`
}

// A box this chat asks again, its words 70% or more those of one it asked before (2026-11-12, 46 items of 20 chats:
// 3 such re-asks, and the person answered twice each time; different questions of one chat overlapped 50% at most):
// - its earlier box still open: that one is closed as superseded (kept on disk, so the history stays), 'new';
// - its earlier box answered from the inbox and that answer not yet delivered (it waits for the turn's end): the answer is
//   delivered, so the new one is not filed, 'queued';
// - answered and delivered: the chat has read it and asks anew, so the new box is always filed, 'new'.
// Only boxes: an AskUserQuestion item lives as long as its dialog, a card until it is started or declined.
export const SAME_ASK = 0.7
async function reasked($: D, a: { dir: string; root: string; session: string }, ask: string): Promise<'new' | 'queued'> {
  const names = await $.fs.list(`${a.root}/items`).catch(() => [])
  let queued = false
  for (const f of names) {
    if (!f.name.endsWith('.json') || !ownedBy(f.name, a.session)) continue
    const it = await readItem($, `${a.root}/items/${f.name}`)
    if (!it || it.kind !== 'choice' || !has(it.ask) || !sameQuestion(ask, it.ask, SAME_ASK)) continue
    const ans = await readAnswer($, `${a.root}/answers/${it.id}.json`)
    if (!ans) await cli($, a.dir, ['done', it.id, '[superseded: the chat asked it again]']).catch(() => undefined)
    else if (ans.by === 'inbox' && !(await $.fs.exists(`${a.root}/delivered/${it.id}`))) queued = true
  }
  return queued ? 'queued' : 'new'
}

// A session cloned to another account runs as two chats with one session id: an item belongs to the copy whose app id it carries.
async function thisCopy($: D, id: string, root: string): Promise<boolean> {
  const host = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  if (!has(host)) return true
  const it = await readItem($, `${root}/items/${id}.json`)
  return it?.host === undefined || it.host === '' || it.host === host
}

// Unanswered items of this chat (mine) or of every other chat (!mine).
async function openItems($: D, a: { root: string; session: string }, mine = true): Promise<Item[]> {
  const names = await $.fs.list(`${a.root}/items`).catch(() => [])
  const out: Item[] = []
  for (const f of names) {
    if (!f.name.endsWith('.json') || ownedBy(f.name, a.session) !== mine) continue
    if (mine && !(await thisCopy($, f.name.slice(0, -5), a.root))) continue
    const id = f.name.slice(0, -5)
    if (await $.fs.exists(`${a.root}/answers/${id}.json`)) continue
    const it = await readItem($, `${a.root}/items/${f.name}`)
    if (it) out.push(it)
  }
  return out
}

// A question asked only in prose at the end of a reply ("Удалить лог?", "нашёл ещё X, сделать?"): the reply's last
// sentence, when it ends with "?", code left out. A "?" earlier in the reply is not one: 2026-11-12 a fleet coordinator's
// question to its own reviewer, followed by more text, and a hold chat's «…counted» (?" were filed as boxes.
export function proseQuestion(answer: string): string | undefined {
  // Trailing markdown, quotes, brackets and emoji after the "?" do not hide it; a "." inside a word ("config.json") is no
  // sentence end: only [.!?] followed by whitespace is.
  const text = answer.replace(/```[\s\S]*?```/gu, ' ').trim().replace(/(?:[\s*_~`"'»”’)\]}>\p{Extended_Pictographic}]|\u200d|\ufe0f)+$/u, '')
  if (!text.endsWith('?')) return undefined
  let start = 0
  for (const m of text.slice(0, -1).matchAll(/[.!?]\s|\n/gu)) start = m.index + m[0].length
  const q = text.slice(start).replace(/^(?:[\s*_-]|\d+[.)](?=\s))+/u, '').trim() // a list mark goes, the "10" of "10 декабря" stays
  return q && /\p{L}{2,}/u.test(q) && q.length > 3 ? q.slice(0, 400) : undefined
}

// One wake at a time: the tick and a turn's end may both call it, and two would announce and submit the same items.
let waking: Promise<void> | undefined
function wakeOnce($: D, me: { dir: string; root: string; session: string }): Promise<void> {
  waking ??= wake($, me).finally(() => { waking = undefined })
  return waking
}

// The inbox chat itself: wake it once per new item from another chat, so nothing waits for the person to ask. The
// prompt is English on purpose: the inbox chat answers him in his own language, and the plugin serves other people too.
async function wake($: D, me: { dir: string; root: string; session: string }): Promise<void> {
  const now = await $.clock.now()
  if (inTurn && !(openDialog && now - openDialog.since >= REFRESH_MS)) return // built when it is sent, from what is still open then
  // A reload mid-turn loses inTurn: the turn file says busy (as the watchdog reads it), so no prompt is queued behind it.
  const t = /^busy (\d+)/u.exec((await $.fs.read(`${me.root}/turn`).catch(() => '')).trim())
  if (!inTurn && t && now - Number(t[1]) < CRASH_MS) return
  const fresh: Item[] = []
  for (const f of await $.fs.list(`${me.root}/items`).catch(() => [])) {
    if (!f.name.endsWith('.json')) continue
    const id = f.name.slice(0, -5)
    if (ownedBy(id, me.session) || (await $.fs.exists(`${me.root}/answers/${id}.json`)) || (await $.fs.exists(`${me.root}/announced/${id}`))) continue
    const it = await readItem($, `${me.root}/items/${f.name}`)
    // No wake for what `list` would only close: a muted chat's item, or a box or found question over 12 h old. A phone-only ask is the phone's.
    if (!it || it.phone === true || (await $.fs.exists(`${me.root}/muted/${safe(it.session)}`)) || (has(it.host) && (await $.fs.exists(`${me.root}/muted/${safe(it.host)}`))) || ((it.kind === 'choice' || it.found === 'scan') && has(undeliverable(it, { now })))) continue
    fresh.push(it)
  }
  if (inTurn) {
    // Its dialog has waited long enough: the new items join it in one ask, in this same turn (no prompt to queue).
    if (!fresh.length || !openDialog) return
    for (const it of fresh) await $.fs.write(`${me.root}/announced/${it.id}`, '')
     openDialog.refresh(); return;
  }
  // Finish reports never wake one by one: they go with an item's wake, or as one batch once due (core.mts dueReports).
  const reports = await waitingReports($, me)
  if (!fresh.length && !dueReports(reports, now)) return
  // Each chat by its app title (`inbox.mts names` renames the item files as `list` does): the first prompt of a started chat is its brief.
  if (fresh.length) {
    const r = await cli($, me.dir, ['names', ...fresh.map((it) => it.id)]).catch(() => undefined)
    for (const l of r?.exitCode === 0 ? r.stdout.split('\n') : []) { const [id, chat] = l.split('\t'); const it = fresh.find((x) => x.id === id); if (it && chat !== undefined && chat.trim() !== '') it.chat = chat.trim() }
  }
  const lines = fresh.map((it) => `- ${sourceTag(it)}: ${it.kind === 'ask' ? it.questions?.[0]?.question : it.kind === 'choice' ? it.ask : `card "${it.title}"`}`)
  await $.prompt.submit({ text: fresh.length
    ? `Inbox: ${fresh.length} new item${fresh.length > 1 ? 's' : ''} waiting for the person:\n${lines.join('\n')}${reports.length ? `\nAlso: ${finishedLine(reports)}` : ''}\nReview them now with the makarasty-tools inbox skill.`
    : `Inbox: ${finishedLine(reports)} Show them now with the makarasty-tools inbox skill (inbox.mts list).` })
  // Marked only once the wake went: a failed submit is tried again at the next tick, not lost.
  for (const it of fresh) await $.fs.write(`${me.root}/announced/${it.id}`, '')
  for (const r of reports) await $.fs.write(`${me.root}/reports/announced/${r.id}`, '')
}

// What the person types in a chat where the inbox is on (the inbox chat too: it is where he asks for a start) goes to said.jsonl, the inbox chat's source for who he is and what he
// answered. Only his own typing: not what the plugin submits and not a message from another session.
export const SAID_KEEP_MS = 86400000
const SAID_MAX = 200
// The plugin's own prompts and other sessions' messages, read on his words (a paste or reminder that quotes them is gone by then).
const NOT_SAID = /^\s*(Inbox: \d|The person answered your|<cross-session-message|Another Claude session sent a message)/u
function hisWords(raw: string): boolean {
  const text = ownWords(raw)
  return !!text.trim() && !NOT_SAID.test(text) && !PLUGIN_FRAME.test(text)
}
async function capture($: D, raw: string, via?: 'telegram'): Promise<void> {
  const text = ownWords(raw) // app reminders and pastes are not his word, so never a start's consent
  if (!text.trim() || NOT_SAID.test(text) || PLUGIN_FRAME.test(text)) return
  const a = (await active($)) ?? (await inboxSelf($))
  if (!a) return
  const now = await $.clock.now()
  // Read-and-rewrite (no append in $.fs); two chats typing within milliseconds can lose a line.
  const old = (await $.fs.read(`${a.root}/said.jsonl`).catch(() => '')).split(/\r?\n/u).filter((l) => {
    try {
      const s: unknown = JSON.parse(l)
      return isRec(s) && typeof s['at'] === 'number' && now - s['at'] < SAID_KEEP_MS
    } catch { return false }
  })
  old.push(JSON.stringify({ at: now, session: a.session, text: text.slice(0, 4000), ...(via ? { via } : {}) }))
  await $.fs.write(`${a.root}/said.jsonl`, `${old.slice(-SAID_MAX).join('\n')}\n`)
}

// Chats started for the person leave a journal in starts/; the inbox chat's timer finishes the queued ones (`start --drain`),
// at most once a minute and never two at once.
const DRAIN_EVERY_MS = 60000
const RETRY_AFTER_MS = 600000 // a failed start is tried again (attempts < 3) once its journal is this old
let lastDrain: number | undefined
let draining = false
async function drainStarts($: D, me: { dir: string; root: string }): Promise<void> {
  if (draining) return
  const now = await $.clock.now()
  if (lastDrain !== undefined && now - lastDrain < DRAIN_EVERY_MS) return
  let queued = false
  for (const f of await $.fs.list(`${me.root}/starts`).catch(() => [])) {
    if (!f.name.endsWith('.json')) continue
    const j = await readRec($, `${me.root}/starts/${f.name}`)
    const updated = j?.['updated']
    const upd = Number(updated) || (typeof updated === 'string' ? Date.parse(updated) : 0) || 0
    const attempts = typeof j?.['attempts'] === 'number' ? j['attempts'] : 0
    if (j?.['state'] === 'queued' || j?.['state'] === 'cli-done' || (j?.['state'] === 'failed' && attempts < 3 && now - upd > RETRY_AFTER_MS)) { queued = true; break }
  }
  if (!queued) return
  draining = true
  lastDrain = now
  try { await cli($, me.dir, ['start', '--drain'], 300000) } finally { draining = false }
}

// The inbox's answers to this chat's boxes and cards, entered as prompts. Not while this chat is in a turn (2026-11-12: one sent
// mid-turn never reached it, and was marked delivered): they go at the turn's end or the next idle tick, and delivered/<id>
// is written only after a submit that did not throw, so a failed one is tried again at the next tick. One run at a time.
let delivering: Promise<void> | undefined
function deliverOnce($: D, a: { dir: string; root: string; session: string }): Promise<void> {
  delivering ??= deliverAnswers($, a).finally(() => { delivering = undefined })
  return delivering
}

// The chat's turn state is on disk (<root>/turns/<session>: "busy <ms>" from turn.start, "idle <ms>" from turn.complete), so a
// plugin reload in the middle of a turn does not lose it. No file yet: busy until this module has seen a turn end, or for 30 min.
const BUSY_MAX_MS = 3 * 3600000 // a "busy" older than this is a chat that died, not a turn
const UNKNOWN_BUSY_MS = 30 * 60000
const SUBMIT_GAP_MS = 10000
let lastSubmit = -Infinity
let turnCompleted = false
let firstSeen: number | undefined
async function markTurn($: D, state: 'busy' | 'idle'): Promise<{ dir: string; root: string; session: string } | undefined> {
  const dir = await claudeDir($) // in every chat, the inbox on or off: the mailbox waits for a turn's end too
  if (has(dir)) await $.fs.write(`${dir}/makarasty/inbox/turns/${safe(await $.session.id())}`, `${state} ${await $.clock.now()}`)
  return active($)
}
async function chatBusy($: D, a: { root: string; session: string }): Promise<boolean> {
  if (inTurn) return true
  const now = await $.clock.now()
  if (now - lastSubmit < SUBMIT_GAP_MS) return true // an answer and a letter must not go in together: the second would land mid-turn
  const m = /^(busy|idle) (\d+)/u.exec((await $.fs.read(`${a.root}/turns/${safe(a.session)}`).catch(() => '')).trim())
  if (m) return m[1] === 'busy' && now - Number(m[2]) < BUSY_MAX_MS
  firstSeen ??= now
  return !turnCompleted && now - firstSeen < UNKNOWN_BUSY_MS
}

// Exit 0: this chat's transcript (<config>/projects/*/<session>.jsonl), streamed whole, holds a tool_result for the tool use; 1: it does not; 2: no readable transcript.
const TOOL_RESULT_SEEN = "const fs=require('fs'),p=require('path'),rl=require('readline'),[d,s,t]=process.argv.slice(1);let f;try{for(const x of fs.readdirSync(d+'/projects')){const c=p.join(d,'projects',x,s+'.jsonl');if(fs.existsSync(c)){f=c;break}}}catch{}if(!f)process.exit(2);const n='\"tool_use_id\":\"'+t+'\"',i=fs.createReadStream(f);i.on('error',()=>process.exit(2));const r=rl.createInterface({input:i});r.on('line',l=>{if(l.includes(n))process.exit(0)});r.on('close',()=>process.exit(1))"

// One answer per call (the next goes when its turn ends or at a later idle tick), and the turn state is read again just
// before the submit.
async function deliverAnswers($: D, a: { dir: string; root: string; session: string }): Promise<void> {
  for (const f of await $.fs.list(`${a.root}/answers`).catch(() => [])) {
    if (!f.name.endsWith('.json') || !ownedBy(f.name, a.session)) continue
    const id = f.name.slice(0, -5)
    if ((await $.fs.exists(`${a.root}/delivered/${id}`)) || (await $.fs.exists(`${a.root}/skipped/${id}`)) || !(await thisCopy($, id, a.root))) continue
    const [ans, it] = [await readAnswer($, `${a.root}/answers/${f.name}`), await readItem($, `${a.root}/items/${id}.json`)]
    if (!ans || !it || ans.by !== 'inbox' || (it.kind === 'ask' && it.found !== 'scan' && waited.has(id))) continue // a live dialog's answer goes back through its own hook
    // Into a chat that no longer waits for it (muted, he wrote there since, or the question is over 12 h old) it does not go.
    const card = it.kind === 'card' // a proposal: its answer only withdraws it, at any age (left standing it could be started twice)
    const why = undeliverable(it, { now: await $.clock.now(), prompt: !card, muted: await muted($, a).catch(() => false), typedAfter: !card && (await typedAfter($, a, it.at).catch(() => false)) })
    if (has(why)) { await $.fs.write(`${a.root}/skipped/${id}`, why).catch(() => undefined); if (why.includes('muted')) await $.fs.write(`${a.root}/skipped-seen/${id}`, '').catch(() => undefined); continue }
    if (await chatBusy($, a)) return // before the transcript scan below: a busy chat would rescan every tick for nothing
    if (it.kind === 'ask' && it.found !== 'scan') {
      // A dead dialog only if the chat never got the answer: older waiter paths wrote no delivered/<id>, so look for the dialog's tool_result.
      if ((await $.clock.now()) - (ans.at || 0) > 86400000) continue
      if (/^\d+$/u.test(id.slice(id.indexOf('~') + 1))) continue // a time-based id (the dialog had no tool use id) cannot be looked up: uncertain, skip
      const seen = await $.process.run(['node', '-e', TOOL_RESULT_SEEN, a.dir, a.session, id.slice(id.indexOf('~') + 1)], { timeoutMs: 60000 }).catch(() => undefined)
      if (seen?.exitCode === 0) await $.fs.write(`${a.root}/delivered/${id}`, String(await $.clock.now())).catch(() => undefined)
      if (seen?.exitCode !== 1) continue // seen, or the transcript cannot be read: never deliver on uncertainty
    }
    const text = deliveryText(it, ans)
    deliveredFrom.set(text.trim(), id)
    try { await $.prompt.submit({ text }) } catch { deliveredFrom.delete(text.trim()); return }
    lastSubmit = await $.clock.now()
    await $.fs.write(`${a.root}/delivered/${id}`, String(await $.clock.now())).catch(() => undefined)
    return
  }
}

// The mailbox (core.mts Mail): letters other chats left for this one with `inbox.mts send`. Runs in every chat from session.start, the
// inbox on or off, also in a chat the app has only warmed up: that one can hand letters over, but takes its own only after its first prompt.
type M = D & Pick<EngineInterface, 'tool'>
const MAIL_MS = 5000
let mailTimer: ReturnType<D['clock']['every']> | undefined
let mailing: Promise<void> | undefined
function startMail($: M): void {
  if (mailTimer) return
  mailTimer = $.clock.every(MAIL_MS, () => { void mailOnce($).catch(() => undefined) })
  void mailOn($).catch(() => undefined)
}
// "This chat reads its mailbox": `send` picks a chat to hand a letter over by this file.
async function mailOn($: D): Promise<void> {
  const dir = await claudeDir($)
  const id = filled(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))
  if (has(dir) && has(id) && (await $.env.get('CLAUDE_CODE_CHILD_SESSION')) !== '1') await $.fs.write(`${dir}/makarasty/mail-on/${safe(id)}`, String(await $.clock.now()))
}
// The app parked this process until its first prompt (Claude Code's own session record says `spare`): a prompt submitted here would only queue.
async function parked($: D, dir: string, session: string): Promise<boolean> {
  for (const f of await $.fs.list(`${dir}/sessions`).catch(() => [])) {
    if (!f.name.endsWith('.json')) continue
    const r = await readRec($, `${dir}/sessions/${f.name}`)
    if (r?.['sessionId'] === session && r['spare'] === true) return true
  }
  return false
}
// The app's tool says what happened: "(delivery: delivered | queued | unconfirmed | undelivered; ...)". Unconfirmed may still arrive, so it stays taken.
async function forwardMail($: M, to: string, text: string): Promise<string | undefined> {
  const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__send_message', session_id: to, message: text })
  const said = r.deny ?? r.text ?? (typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? ''))
  const how = /\(delivery: (\w+)/u.exec(said)?.[1]
  return how === 'delivered' || how === 'queued' ? `delivered ${await $.clock.now()}` : how === 'unconfirmed' ? undefined : `skipped ${said.replace(/\s+/gu, ' ').slice(0, 300)}`
}
function mailOnce($: M): Promise<void> {
  mailing ??= deliverMail($).finally(() => { mailing = undefined })
  return mailing
}
async function deliverMail($: M): Promise<void> {
  const dir = await claudeDir($)
  if (!has(dir)) return
  const session = await $.session.id(), host = filled(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))
  const a = { root: `${dir}/makarasty/inbox`, session }
  for (const box of new Set([host, session].filter(has).map((x) => `${dir}/makarasty/mail/${safe(x)}`))) {
    const names = (await $.fs.list(box).catch(() => [])).map((f) => f.name)
    for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
      const state = `${box}/${name.slice(0, -5)}.state`
      const mark = (what: string): Promise<void> => $.fs.write(state, what)
      if (names.includes(name.replace(/json$/u, 'state')) && !(await $.fs.read(state).catch(() => '')).startsWith('retry')) continue
      const m = await readJSON($, `${box}/${name}`)
      if (!isMail(m)) continue
      // A `claude -p` run from this chat inherits its app id: a letter to the chat is not for that child.
      if (m.session !== session && (host === undefined || m.host !== host || (await $.env.get('CLAUDE_CODE_CHILD_SESSION')) === '1')) continue
      const now = await $.clock.now()
      if (now > m.until) { await mark('skipped expired'); continue }
      const text = mailText(m, `${$.plugin.root}/skills/inbox/inbox.mts`)
      if (has(m.forward)) {
        await mark(`taken ${now}`)
        const what = await forwardMail($, m.forward, text).catch((err: unknown) => `skipped ${String(err)}`)
        if (what !== undefined) await mark(what)
        continue
      }
      if (await muted($, a)) { await mark('skipped the chat is muted'); continue }
      if ((await chatBusy($, a)) || (await parked($, dir, session))) return
      // Taken before it goes in: a reload between the two leaves it taken, so it is never entered twice.
      await mark(`taken ${now}`)
      try {
        const r = await $.prompt.submit({ text })
        lastSubmit = await $.clock.now()
        await mark(r.drop === undefined ? `delivered ${lastSubmit}` : 'skipped a hook of that chat refused it')
      } catch { await mark(`retry ${now}`) }
      return
    }
  }
}

// The last answer to "is a notify channel configured?" and when it was asked (tick keeps it 10 min).
let chan = { at: -Infinity, yes: true }
// An explanation that used up its tokens ends mid-sentence. The item is remembered, or every 15 s tick would ask for it again.
const EXPLAIN_TOKENS = 600
const explainCut = new Set<string>()
export async function tick($: D): Promise<void> {
  const me = await inboxSelf($)
  if (me) {
    await $.fs.write(`${me.root}/beat`, String(await $.clock.now())).catch(() => undefined) // the watchdog's sign the timer runs
    void drainStarts($, me).catch(() => undefined) // not awaited: it can run minutes, and the beat and the wake must not wait for it
    await wakeOnce($, me)
    return
  }
  const a = await active($)
  if (!a || !(await enrolled($, a).catch(() => false))) return
  const now = await $.clock.now()
  let channel: boolean | undefined
  await deliverOnce($, a).catch(() => undefined)
  for (const it of await openItems($, a)) {
    if (now - it.at < PUSH_AFTER_MS || !(await pushDue($, a.root, it.id, now))) continue
    if (!has(it.explain) && !explainCut.has(it.id)) {
      const r = await $.model.complete({ model: 'haiku', prompt: explainPrompt(it), maxTokens: EXPLAIN_TOKENS, timeoutMs: 60000 }).catch(() => undefined)
      const cut = r?.isAnswered === true && r.usage.output_tokens >= EXPLAIN_TOKENS
      if (cut) explainCut.add(it.id)
      // Re-read after the model's wait (up to 60 s): `list` may have renamed the chat meanwhile, and an old copy would undo it.
      const explain = r?.isAnswered === true && !cut ? r.text.trim() : ''
      const cur = explain ? await readItem($, `${a.root}/items/${it.id}.json`) : undefined
      if (cur) await $.fs.write(`${a.root}/items/${it.id}.json`, JSON.stringify({ ...cur, explain }))
    }
    // No notify channel: no attempt and no failure record. Asked only when an item is due, and an answer is kept 10 min,
    // since with no channel an open item stays due on every 15 s tick.
    if (channel === undefined) {
      if (now - chan.at >= 600000) chan = { at: now, yes: !/^channels: none/mu.test(((await cli($, a.dir, ['channels']).catch(() => undefined))?.stdout ?? '')) }
      channel = chan.yes
    }
    if (channel) await cli($, a.dir, ['push', it.id], PUSH_MS).catch(() => undefined)
  }
}
