import type { Register } from 'claude-code'
import { asText, fieldsOf } from './narrow.mts'

// Two checks on the final answer of a turn, each sent back once (2026-12-11, the owner's complaints).
// A. Labels he never saw. He reads an answer like a book, not line by line: «M120», «прогон 4», «вариант B» are the chat's
//    own numbering from work he did not watch, and an answer built on them says nothing to him. The answer opens with the
//    verdict and what is needed from him; a label is either one he wrote in his last messages or is explained next to it.
// B. «Не могу» with nothing tried. A final answer that hands the job back («нет доступа», «сделай вручную») while the turn
//    spawned no agent, loaded no deferred tool, searched nothing and did little else had not looked for another way.
//    A step only he can do (sign-in, money, a physical step, his own decision) is not this.
// MAKARASTY_ANSWER_GUARD=off drops both.

// The chat's own ids: M120 (a measurement), R150 (a rule), C18, T05, P12 (a complaint, a task, a plan row). A bare token only:
// a path, a version, a section number (C10.1) or a hash holds the same letters and digits next to other characters.
const ID = /(?<![\p{L}\p{N}_\-./#])(?:[MR]\d{2,3}|[CT]\d{2}|P(?!50|75|90|95|99)\d{2})(?![\p{L}\p{N}_]|\.\d)/gu
// A numbered round of work the person did not watch: «прогон 4», «агент 3», «волна 2», "round 2". Over 8600 real final answers
// the same words also stood for a quantity («прогон 55 минут», «агент 3 мин», «прогон 30 из 30»), hence the unit list and two digits.
const ROUND = /(?<![\p{L}\p{N}_\-.])(?:прогон|раунд|агент|волн|round|wave|run|agent)\p{L}*\s?(?:№\s?)?\d{1,2}(?![\p{L}\p{N}_]|[.,/-]\d|\s?(?:(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр|мин|сек|час|шт|тест|вопрос|дн|min|sec|hour|test|question)\p{L}*|раз(?:а|ам)?|%|ч|из|ms|s|of)(?![\p{L}\p{N}_]))/giu
// A pointer into a list: «пункт 5», «замечание 41», «находка 7». The answer's own numbered list defines it, his words define it too.
const POINTER = /(?<![\p{L}\p{N}_\-.])(?:пункт|замечани|находк|finding)\p{L}*\s?(?:№\s?)?\d{1,2}(?![\p{L}\p{N}_]|[.,]\d)/giu
const LETTERED = /(?<![\p{L}\p{N}_])(?:[Вв]ариант|[Oo]ption|[Vv]ariant)\p{L}*\s?[A-DА-Г](?![\p{L}\p{N}_])/gu
// A term explained where it stands: a parenthesis, a dash, «то есть», «это», or a colon after a word label
// («Вариант A: ...» is its own definition, «M120: ...» is not, it is where the number starts).
const EXPLAINED = /^[^\n]{0,80}?(?:\s\(|\s[—–-]\s|,\s*то есть|\sэто\s|\sthat is\s|\smeans\s)/u
const DEFINED = /^\s?:/u

const key = (m: string): string => m.replace(/[\s№]/gu, '').toLowerCase().replace(/^(\p{L}{1,4})\p{L}*/u, '$1')
const digits = (m: string): string => m.replace(/\D/gu, '').replace(/^0+(?=\d)/u, '')
const letter = (m: string): string => m.slice(-1)

// Inline code, fenced code and link targets are where an answer legitimately names files and commands.
const strip = (t: string): string => t.replace(/```[\s\S]*?```/gu, ' ').replace(/`[^`\n]*`/gu, ' ').replace(/\]\([^)\n]*\)/gu, ']').replace(/https?:\/\/\S+/gu, ' ')

export function unseenLabels(text: string, seen: string): string[] {
  if (typeof text !== 'string' || text.length > 200000) return []
  const body = strip(text)
  const said = strip(seen)
  const seenKeys = new Set([ROUND, POINTER, LETTERED].flatMap((re) => [...said.matchAll(re)].map((m) => key(m[0]))))
  const seenIds = new Set([...said.matchAll(ID)].map((m) => m[0]))
  // The answer's own list or table row starting with that number or letter is the thing «пункт 3» / «вариант B» points at.
  const listed = (n: string): boolean => new RegExp(`^[ \\t]*(?:[-*|][ \\t]*)?\\**${n}\\**[.):|]`, 'mu').test(body)
  const out = new Map<string, true>()
  for (const [re, kind] of [[ID, 'id'], [ROUND, 'round'], [POINTER, 'pointer'], [LETTERED, 'letter']] as const) {
    for (const m of body.matchAll(re)) {
      const t = m[0]
      const tail = body.slice((m.index ?? 0) + t.length)
      if (kind === 'id' ? seenIds.has(t) : seenKeys.has(key(t))) continue
      if (EXPLAINED.test(tail) || ((kind === 'letter' || kind === 'pointer') && DEFINED.test(tail))) continue
      if (kind === 'pointer' && listed(digits(t))) continue
      if (kind === 'letter' && listed(letter(t))) continue
      out.set(t, true)
    }
  }
  return [...out.keys()]
}

// Things only the person can do or decide: one of them next to the phrase makes it an honest «не могу».
const ONLY_HIM = /(парол|логин|войд|вход[а-яё]* в|авториз|залогин|sign[ -]?in|log ?in|password|2fa|двухфактор|капч|captcha|код (?:из|от|в) |sms|смс|оплат|платеж|платёж|деньг|карт[аыу] |подписк|payment|billing|кабел|провод|физическ|руками|кнопк[ауи] на|включи|выключи|розетк|usb|hardware|устройств[оа]|телефон|на слух|услышать|твоё решение|твое решение|решаешь ты|решать тебе|решение за тобой|выбор за тобой|за (?:тебя|вас|него|неё)|your call|your decision|your choice|подтверд|согласуй|разреш|токен|api[ -]?key|ключ доступа|аккаунт|запрещ|заблокир|правил|policy|forbidden|blocked|только (?:он|пользователь|человек)|вводят|only the user|slash command)/iu
// «Что именно, я сказать не могу»: a limit of knowing, not a job handed back.
const KNOWING = /(?:сказать|знать|утверждать|обещать|гарантировать|судить|доказать|исключить|принять|решить|ответить)(?:[^.\n]{0,12})$/iu
// Phrases that hand the job back. «не могу не отметить» is a figure of speech, a quote of his words stands in «» or after «>».
const GIVE_UP = /(?<![\p{L}\p{N}_])(?:не могу(?! не(?![\p{L}])| (?:сказать|знать|утверждать|обещать|гарантировать|судить|доказать|исключить)(?![\p{L}]))|не имею доступа|(?:у меня|мне) нет (?:доступа|прав|возможности)|доступа (?:у меня )?нет|(?:сделай|сделайте)(?:те)? (?:это )?(?:сам|сама|вручную)|(?:поправь|поправьте|перенеси|перенесите|запусти|запустите|набери|наберите|введи|введите|нажми|нажмите|удали|удалите|добавь|добавьте|закрой|закройте|отправь|отправьте|вставь|вставьте)(?![\p{L}])[^.\n]{0,30}вручную|придётся (?:тебе |вам )?(?:самому|самим|вручную)|придется (?:тебе |вам )?(?:самому|самим|вручную)|i can['’]t(?! help)|i cannot|i['’]m unable to|i am unable to|i (?:don['’]t|do not) have access|you['’]ll need to|you will need to|do it yourself|please do it manually)(?![\p{L}\p{N}_])/giu

const TRIED = /^(Agent|Task|ToolSearch|WebSearch|WebFetch|mcp__ccd_session__start_session)$/u
// A turn that ran this many tool calls was working the problem, not handing it back at once (the second approach).
const WORKED = 6

export function giveUp(text: string, tried: boolean): string | undefined {
  if (tried || typeof text !== 'string' || text.length > 200000) return undefined
  const body = strip(text)
  for (const m of body.matchAll(GIVE_UP)) {
    const at = m.index ?? 0
    const line = body.slice(body.lastIndexOf('\n', at) + 1, (body.indexOf('\n', at) + 1 || body.length + 1) - 1)
    if (/^\s*>/u.test(line)) continue
    const before = body.slice(Math.max(0, at - 1), at)
    const open = body.slice(0, at).split('«').length - body.slice(0, at).split('»').length
    if (open > 0 || before === '"') continue
    const around = body.slice(Math.max(0, at - 120), at + m[0].length + 120)
    if (ONLY_HIM.test(around) || KNOWING.test(body.slice(Math.max(0, at - 25), at))) continue
    return m[0]
  }
  return undefined
}

export const LABELS =
  'Not finished: this answer leans on labels the person never saw: '
export const LABELS_TAIL =
  '. He reads an answer like a book, not line by line, and he did not watch the work, so these are noise to him. Rewrite it: open with the verdict and ' +
  'what you need from him (one line each), say each thing in plain words (not the label but what was measured and what came out), and keep only a term ' +
  'he used himself or one you explain where it stands. Files go as links and commands in code, not as the story.'
export const GAVE_UP =
  'Not finished: this answer hands the job back («{p}») and nothing else was tried this turn: no agent, no ToolSearch, no web search. ' +
  'Look for another way first: ToolSearch for a deferred tool that does it, local access (a file, a CLI, a logged-in browser), a research agent on how others get ' +
  'it done, a cheap-model agent told to get it working by any means. Ask the person only for what only he can do (sign in, money, a physical step, his own ' +
  'decision), and say which of those it is.'

let turn = { tried: false, calls: 0, recap: '' }

type Stop = {
  env: { get(k: string): Promise<string | undefined> }
  session: { messages(): Promise<readonly { role: string; text: string }[]> }
}

// The end of a main turn: one plugin gets one unmatched Stop hook, gates.ts owns it and calls this.
export async function answerStop($: Stop, e: { stop_hook_active?: boolean; last_assistant_message?: string }): Promise<string | undefined> {
  const t = turn
  turn = { tried: false, calls: 0, recap: '' }
  if (e.stop_hook_active === true || (await $.env.get('MAKARASTY_ANSWER_GUARD')) === 'off') return undefined
  const text = `${t.recap}\n${e.last_assistant_message ?? ''}`
  const said = (await $.session.messages().catch(() => [])).filter((m) => m.role === 'user').slice(-5).map((m) => m.text).join('\n')
  const labels = unseenLabels(text, said)
  const gave = giveUp(text, t.tried || t.calls >= WORKED)
  if (!labels.length && gave === undefined) return undefined
  return [
    labels.length ? `${LABELS}${labels.slice(0, 6).map((l) => `«${l}»`).join(', ')}${LABELS_TAIL}` : '',
    gave === undefined ? '' : GAVE_UP.replace('{p}', gave),
  ].filter(Boolean).join('\n\n')
}

export const register: Register = (on) => {
  turn = { tried: false, calls: 0, recap: '' }

  // Every call of the turn is counted; the ones that look for another way mark it tried. The engine takes one unmatched
  // tool.call hook per plugin (loop-guard holds it), so this one matches every tool name instead.
  on('tool.call', { tool: /^/u }, async (_$, e, next) => {
    const r = await next(e)
    if (!('deny' in r)) {
      turn.calls += 1
      if (TRIED.test(e.tool)) turn.tried = true
    }
    return r
  }).catch((_$, e, next) => next(e))

  // The recap of wrap_up is what the person reads when the turn ends through it.
  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async (_$, e, next) => {
    const i = fieldsOf(e)
    const r = await next(e)
    if (!('deny' in r)) turn.recap = `${asText(i['recap'])}\n${asText(i['ask'])}`
    return r
  }).catch((_$, e, next) => next(e))
}
