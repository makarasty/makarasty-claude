import type { EngineInterface, Register } from 'claude-code'
import { asText, field, isList } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { deliveredPairs } from './consent.ts'
import { isTelegramPrompt } from './telegram.ts'
import { proseQuestion } from './inbox.ts'
import { noteProseAsk } from './push-guard.ts'
import { boxRefusal } from './ask-guard.ts'
import { cardsRefusal } from './cards.ts'
import { leftBehind } from './leftovers.ts'
import { pushHold } from './push-wave.ts'
import { claimsDone, settled, verifyRefusal } from './verify-guard.ts'

// The end of a turn that has no end-of-turn box. Until December 2026 the desktop app gave every chat `wrap_up`, a box with
// the question and its buttons; now most chats get none and are told to put the question on the last line. Owner,
// 2026-12-22, on three such chats: «странно то, что оно не предлагает мне ничего сделать, но говорит». «Нужно ваше слово» stood in a
// table cell, a request above the checks table, and a question under a later message that said nothing was left to do.
// Of 29 finals since 12-20 that named something waiting on him, 12 ended with no question [M141]. So:
// A. A need named in the answer and not asked at its end is sent back.
// B. A question he has not answered is repeated when a later message of the chat (a hand-back, another chat's note) buries it.
// C. The checks that listened to the box only (verify, leftovers, cards, the question's shape, the push wave) run here too.
// Sent back once a turn, all in one message. MAKARASTY_TURN_END=off drops A-C; each check in C keeps its own switch.

// He is needed: his word, his decision, a step of his. Read per sentence and table cell.
const NEED = /(?<!\p{L})(?:(?:нуж(?:но|ен|на|ны)|потріб(?:но|ен|на|ні))\s+(?:(?:от|від)\s+(?:тебя|вас|тебе)|(?:тво|ваш)\p{L}*)|(?:от|від)\s+(?:тебя|вас|тебе)\s+(?:\p{L}+\s+)?(?:нуж|потріб)\p{L}*|(?:жду|жд[её]т|ждут|чекаю|чекає)\s+(?:тебя|вас|тебе|(?:тво|ваш)\p{L}*)|(?:решать|вирішувати)\s+(?:тебе|вам|тобі)|(?:решение|слово|выбор|ход|рішення|вибір)\s+за\s+(?:тобой|вами|тобою)|needs?\s+your\s+(?:word|call|decision|answer|input|ok|approval|go-ahead)|waiting\s+(?:for|on)\s+you(?:r\s+(?:word|call|decision|answer|ok))?|(?:is|it['’]s)\s+your\s+(?:call|decision)|up\s+to\s+you)(?!\p{L})/iu
// «Ничего не нужно», «если нужно твоё слово»: no need of his now. «Спрошу в конце»: the question is coming.
const NOT_NOW = /(?<!\p{L})(?:ничего|нічого|не\s+(?:нуж|надо|потріб)\p{L}*|если|якщо|когда|коли|в конце|наприкінці|позже|пізніше|потом|nothing|no\s+need|not\s+need|don['’]t\s+need|if|unless|when|later|at\s+the\s+end)(?!\p{L})/iu
// A description, not a request: «чат, который ждёт тебя», «показывает карточку и ждёт твоего клика», «пишу так: вывод, что нужно от тебя».
const DESCRIBES = /(?<!\p{L})(?:котор\p{L}*|то,\s+что|клика)(?!\p{L})|\p{L}[,:]?\s+(?:и\s+)?что\s+(?:(?:нужно\s+)?от\s+(?:тебя|вас)|жд[её]т)/iu
// A line that opens with what he must do is an end he can act on («Нажми «Start session» ...», the line cards.ts asks for).
const STEP = /^[\s*_>\-\d.)]*(?:нажми|открой|закрой|перезапусти|запусти|отправь|положи|скажи|выбери|ответь|напиши|войди|проверь|натисни|відкрий|закрий|надішли|обери|press|click|open|close|restart|run|send|reply|tell\s+me|pick|choose|sign\s+in)(?:те)?(?!\p{L})/imu
// The chat's own run is going and the answer says so: the turn is not the last one.
const WAITS = /(?<!\p{L})(?:жду|дожидаюсь|ожидаю|ид[её]т|идут|в фоне|чекаю|триває|waiting|still running|in the background|in progress)(?!\p{L})/iu

export function unasked(answer: string): string | undefined {
  // Code and quoted words are not the chat's own need: an answer about this rule quotes «нужно ваше слово».
  const body = answer.replace(/```[\s\S]*?```/gu, '').replace(/`[^`\n]*`|«[^»\n]*»/gu, ' ').trim()
  const hit = body.split(/[.!?;\n|]+/u).find((s) => NEED.test(s) && !NOT_NOW.test(s) && !DESCRIBES.test(s))
  if (hit === undefined) return undefined
  const end = (body.split(/\n\s*\n/u).at(-1) ?? '').split('\n').filter((l) => !/^\s*\|/u.test(l)).join('\n')
  return end.includes('?') || NEED.test(end) || STEP.test(end) ? undefined : hit.replace(/[*_]/gu, '').trim().slice(0, 160)
}

export const UNASKED =
  'Not finished: the answer says something waits on the person («{p}») and does not ask it at the end. They run many chats and look at the end, so a need in a ' +
  'table, a list or above the checks is missed. One decision: write a follow-up whose very last line is that question, alone and clear without the text above. ' +
  'Several, or a step only they can do: AskUserQuestion with the outcomes as options. If nothing really waits on them, say in one line which way you went.'
export const BURIED =
  'Not finished: this chat asked «{p}», the person has not answered, and this later message ends without it, so they see nothing to answer. Write a follow-up ' +
  'that ends with that question again as the very last line. If it was settled since, say in one line how.'

// The guards' refusals were written for the box: here there is no recap and nothing to call again.
export const unboxed = (t: string): string => t
  .replace(/(?:, then|\.? (?:Then )?)\s?[Cc]all wrap_up again(?: without the ask)?\./gu, '.')
  .replace(/ in wrap_up(?=:)/gu, '').replace(/\bthe recap\b/gu, 'the answer')

type Dollar = Pick<EngineInterface, 'env' | 'fs' | 'process' | 'plugin' | 'session' | 'clock' | 'model' | 'prompt' | 'http'>
type Stop = { stop_hook_active?: boolean; last_assistant_message?: string }

let turn = { boxed: false, asked: false }
let open: string | undefined // the question he has not answered yet
let sentBack = false

const running = (e: Stop): boolean => {
  const tasks = field(e, 'background_tasks')
  return isList(tasks) && tasks.some((t) => /^(?:running|pending)$/iu.test(asText(field(t, 'status'))))
}

// gates.ts owns the plugin's one Stop hook and calls this beside the other checks, on every Stop.
export async function turnEnd($: Dollar, e: Stop): Promise<string | undefined> {
  if (e.stop_hook_active !== true) sentBack = false
  const t = turn
  const text = e.last_assistant_message ?? ''
  const q = proseQuestion(text)
  if (q !== undefined) noteProseAsk(q)
  if (sentBack || text.trim() === '' || (await $.env.get('MAKARASTY_TURN_END')) === 'off') {
    // Already sent back once: what the chat says now stands, a question dropped here was settled.
    open = q
    turn = { boxed: false, asked: false }
    return undefined
  }
  const waiting = /^\s*(?:›|No response requested)/u.test(text) || (running(e) && WAITS.test(text))
  const out: (string | undefined)[] = []
  if (!t.asked && q === undefined) {
    const need = unasked(text)
    if (need !== undefined) out.push(UNASKED.replace('{p}', () => need))
    else if (open !== undefined && !waiting) out.push(BURIED.replace('{p}', () => open ?? ''))
  }
  if (!t.boxed && !waiting) {
    const verify = await verifyRefusal($, text)
    out.push(verify, await cardsRefusal($, text, q ?? ''))
    if (claimsDone(text)) {
      out.push(await leftBehind($))
      if (verify === undefined) settled()
    }
    if (q !== undefined) out.push(await pushHold($, q) ?? await boxRefusal($, q, undefined, text.slice(0, text.lastIndexOf(q))))
  }
  if (q !== undefined) open = q
  const block = out.filter((x) => x !== undefined).join('\n\n')
  if (block === '') { turn = { boxed: false, asked: false }; return undefined }
  sentBack = true
  return unboxed(block)
}

export const register: Register = (on) => {
  turn = { boxed: false, asked: false }
  open = undefined
  sentBack = false

  on('tool.call', { tool: /^(?:AskUserQuestion|mcp__ccd_turn__wrap_up)$/u }, async (_$, e, next) => {
    const r = await next(e)
    if (r.deny !== undefined || r.isError === true || asText(field(e, 'agentId')) !== '') return r
    const box = e.tool !== 'AskUserQuestion'
    if (box) turn.boxed = true
    if (!box || asText(field(e, 'ask')).trim() !== '') { turn.asked = true; open = undefined }
    return r
  }).catch((_$, e, next) => next(e))

  // His own words answer the open question or pass it over; either way it is not repeated (the app says the same). His
  // answer from the inbox or the phone comes as this plugin's prompt.
  on('prompt.submit', { text: /[\s\S]*/u }, async (_$, e, next) => {
    if (e.turnId === undefined) turn = { boxed: false, asked: false }
    const kind = e.origin.kind
    const typed = (kind === 'composer' || kind === 'bridge') && ownWords(e.text) !== '' && !PLUGIN_FRAME.test(e.text)
    if (typed || (kind === 'plugin' && (isTelegramPrompt(e.text) || deliveredPairs(e.text).length > 0))) open = undefined
    return next(e)
  }).catch((_$, e, next) => next(e))
}
