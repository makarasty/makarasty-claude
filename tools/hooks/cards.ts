import type { EngineInterface, Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { filesCards } from './inbox.ts'

// A card (start_session own_initiative) waits for the person's click. 81 cards in 14 days: 31 never started, 14 of
// them relaunches; 50 were proposed on a turn a background task's notice began, where the app refuses a start [M106].
// Owner, 2026-12-08: «карточка остается в чате, но сам ее не запускает ... лучше бы он сам ее запустил, если она
// нужна». The app accepts a start by proposal_id on a turn his own message began, so a card left on another turn is
// named again at his next message, and one proposed on his turn is named at once.
export const NOTE = (cards: [string, string][]): string =>
  `Cards this chat proposed that nobody started: ${cards.map(([id, t]) => `"${t}" (${id})`).join(', ')}. The owner's ` +
  'standing answer (2026-12-08): a needed card is started by you, not left for his click. For each one: still needed ' +
  'and no other chat has it → start_session with proposal_id and nothing else, now; stale or done → dismiss_task.'

// A card proposed on a turn he did not begin cannot be started by the chat (the app refuses). The 2026-12-09 fix had the
// chat ask about it in the end-of-turn box; owner, 2026-12-17: «спрашиваешь, запустить ли сессию ... хотя по факту я
// запустил сессию», the card and the ask are one thing twice. Of 9 such asks since 12-09 he clicked the card in 6, and
// in 2 his answer still could not start it [M134]. So the card is the question: proposed last, named in the recap and the
// final line, never asked about. A chat the inbox watches is left alone: its card is already an inbox item on his phone.
// 2026-12-21 «мне нечего не сказали что надо запустить»: the line read «на карточке … прямо над этим сообщением», not that
// he must press it, and a Stop-hook follow-up became the last message without it; so the line says who presses what and
// goes in whatever message ends the turn.
const named = (title: string) =>
  'name it in the recap, and end the last message of this turn (a follow-up a Stop hook asks for included) with ' +
  `«Нажми «Start session» на карточке «${title}» выше: этот чат не может запустить её сам, приложение не даёт.» Ask ` +
  'nothing about it in wrap_up: the card is the question, and his click on it starts the session'
export const PROPOSED = (title: string): string =>
  `This turn did not begin with the owner's own message, so the app will not start "${title}" now. Make the card the ` +
  `last thing of this turn and ${named(title)}. If this chat does the work itself after all, or it goes stale, ` +
  'dismiss_task at once.'
export const BOX = (cards: [string, string][]): string =>
  `Not finished: ${cards.map(([id, t]) => `"${t}" (${id})`).join(', ')} still wait${cards.length === 1 ? 's' : ''} for a click. ` +
  'For each: done here or no longer needed → dismiss_task; needed and this turn began with his own message → ' +
  'start_session with proposal_id and nothing else; needed on any other turn (the app refuses a start there) → ' +
  named(cards.map(([, t]) => t).join('», «')) + '.'

// His words asking for a separate session are the one turn the app lets a chat start it; on 2026-12-17 the chat put it
// off to a turn a subagent began, the start was refused, and he had to click a card [M134].
// He asks for one: a verb of starting within a few words of it, or «в отдельном чате». Naming a chat is no request: on
// 2026-12-28 «отказы для запуска новых чатов», a complaint, told this chat to start a session.
const CHAT = String.raw`(?:отдельн|нов|окрем|параллельн|паралельн)\S*\s+(?:сесси|сесі|чат)`
const START = String.raw`(?<!не\s+(?:хочу|надо|нужно|треба)\s+)(?<!\p{L})(?:запуст|запрос|созда|створ|откр[оы]|відкр|сдела|зроб|вынес|переда)\S*`
export const SEPARATE = new RegExp([
  String.raw`${START}(?:\s+\S+){0,4}?\s+${CHAT}`, // «запусти на это отдельный чат»
  String.raw`(?<!не\s+хочу\s+)${CHAT}\S*\s+(?:запуст|запрос|созда|створ|откр[оы])`, // «отдельный чат запросить»
  String.raw`(?<!\p{L})(?:[ву]\s+(?:отдельн|окрем)\S*|отдельными|окремими)\s+(?:сесси|сесі|чат)`, // «в отдельном чате», «отдельными чатами»
  String.raw`запуст\S*\s+(?:отдельно|окремо)`,
  String.raw`\b(?:start|run|open|do|in|as)\b(?:\s+\S+){0,5}?\s+(?:separate|new|side)\s+(?:session|chat)`,
].join('|'), 'iu')
export const START_NOW =
  'He asks here for work in a separate session. Start it on this turn (start_session, initiation "user_asked"), even ' +
  "when it needs this chat's work first: its brief says what to wait for (a commit on a branch, a file) and polls for it in the " +
  'background. A later turn a notice begins cannot start it, and a card left there costs him a click.'

// 2026-12-22: the app answered seven starts he had asked for with «This tool isn’t available in a Code Mode session that has
// been in Auto. This has to be done by hand in the app», and the chat gave the work to subagents without a word to him,
// while he sat at the computer. A deny carries no context, so the note goes into its text.
export const BY_HAND = /has to be done by hand in the app/iu
export const REFUSED =
  '\nThe owner can do it by hand, so he is asked, not worked around: write each brief whole to a file in the project ' +
  "(git-ignored) and link it, one per session, then ask in AskUserQuestion: he starts them himself (New session, the project's " +
  'folder, paste the brief), or Claude does the same work here with subagents. Until he answers, do only what neither choice repeats.'

const pending = new Map<string, string>() // task_id → title, cards of this process not started or dismissed yet
const boxed = new Set<string>() // cards whose wrap_up was already sent back once: never a loop
let typed = false // the current turn began with the person's own message

// A declaration, not a const: past an import the engine follows `$` only into one, and turn-end.ts imports from here.
async function off($: Pick<EngineInterface, 'env'>): Promise<boolean> { return (await $.env.get('MAKARASTY_CARDS')) === 'off' }

// Open cards this end of a turn does not name (or asks about), once per card: `told` is the box's recap, or the last
// message in a chat without the box (turn-end.ts).
export async function cardsRefusal($: Parameters<typeof filesCards>[0], told: string, asked: string): Promise<string | undefined> {
  const has = (hay: string, t: string): boolean => hay.toLowerCase().includes(t.toLowerCase())
  const open = [...pending].filter(([id, t]) => !boxed.has(id) && t !== '' && (!has(told, t) || has(asked, t)))
  if (!open.length || (await off($)) || (await filesCards($).catch(() => false))) return undefined
  for (const [id] of open) boxed.add(id)
  return BOX(open)
}

export const register: Register = (on) => {
  on('prompt.submit', { text: /[\s\S]*/u }, async ($, e, next) => {
    for (const m of e.text.matchAll(/The user started your proposal (task_\w+)/gu)) pending.delete(m[1] ?? '')
    if (e.turnId !== undefined) return next(e) // delivered into a running turn: the turn keeps its origin
    const kind = e.origin?.kind
    typed = (kind === 'composer' || kind === 'bridge') && ownWords(e.text) !== '' && !PLUGIN_FRAME.test(e.text)
    if (!typed || (await off($))) return next(e)
    const notes = [...(pending.size ? [NOTE([...pending])] : []), ...(SEPARATE.test(ownWords(e.text)) ? [START_NOW] : [])]
    return notes.length ? next({ ...e, context: [...(e.context ?? []), ...notes] }) : next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^mcp__ccd_session__(start_session|dismiss_task)$/u }, async ($, e, next) => {
    const r = await next(e)
    if (r.deny !== undefined && e.agentId === undefined && BY_HAND.test(r.deny) && e.tool === 'mcp__ccd_session__start_session' && !(await off($))) return { deny: r.deny + REFUSED }
    if (r.deny !== undefined || r.isError || e.agentId !== undefined) return r
    const gone = asText(field(e, 'proposal_id') ?? field(e, 'task_id'))
    if (gone) { pending.delete(gone); return r }
    if (field(e, 'initiation') !== 'own_initiative') return r
    const id = /task_id: (task_\w+)/u.exec(r.text ?? (typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? '')))?.[1]
    if (id == null) return r
    pending.set(id, asText(field(e, 'title')))
    if (await off($)) return r
    if (typed) return { ...r, context: [...(r.context ?? []), NOTE([[id, asText(field(e, 'title'))]])] }
    return (await filesCards($).catch(() => false)) ? r : { ...r, context: [...(r.context ?? []), PROPOSED(asText(field(e, 'title')))] }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const deny = e.agentId === undefined ? await cardsRefusal($, asText(field(e, 'recap')), asText(field(e, 'ask'))) : undefined
    return deny === undefined ? next(e) : { deny }
  }).catch((_$, e, next) => next(e))
}
