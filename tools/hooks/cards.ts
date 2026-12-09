import type { EngineInterface, Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { filesCards } from './inbox.ts'

// A card (start_session own_initiative) waits for the person's click. 81 cards in 14 days: 31 never started, 14 of
// them relaunches; 50 were proposed on a turn a background task's notice began, where the app refuses a start [M106].
// Owner, 2026-12-08: «карточка остается в чате, но сам ее не запускает ... лучше бы он сам ее запустил, если она
// нужна». The app accepts a start by proposal_id on a turn his own message began, so a card left on another turn is
// named again at his next message, and one proposed on his turn is named at once.
export const NOTE = (cards: [string, string][]) =>
  `Cards this chat proposed that nobody started: ${cards.map(([id, t]) => `"${t}" (${id})`).join(', ')}. The owner's ` +
  'standing answer (2026-12-08): a needed card is started by you, not left for his click. For each one: still needed ' +
  'and no other chat has it → start_session with proposal_id and nothing else, now; stale or done → dismiss_task.'

// A card proposed on a turn he did not begin waited in the transcript until he happened to type there: the Eligibility
// relaunch card of 2026-12-09 was proposed on a subagent's hand-back, the chat then did the hub's next task itself and
// left it, and he found it by chance («Я бы её никогда в жизни не нашёл ... лучше ... останавливаться и ждать меня»).
// So the turn's wrap_up is sent back once while a card is open and its ask does not name it: dismiss it, start it, or
// ask him in the end-of-turn box, which marks the chat as waiting on him; his answer there is his own message. A chat
// the inbox watches is left alone: its card is already an inbox item on his phone, and an ask would be the same twice.
const ask = (cards: [string, string][]) => cards.map(([, t]) => `«Запустить новую сессию «${t}»?»`).join(' / ')
export const PROPOSED = (title: string) =>
  `This turn did not begin with the owner's own message, so the app will not start "${title}" now and the card only ` +
  `waits in this transcript, where he does not look. End this turn with wrap_up blocked: true and the ask ${ask([['', title]])}, ` +
  'buttons «Запусти» first and «Не надо», and a recap naming the card and what that session will do; then start it with ' +
  'proposal_id when he says yes. If this chat does the work itself after all, or it goes stale, dismiss_task at once.'
export const BOX = (cards: [string, string][]) =>
  `Not finished: ${cards.map(([id, t]) => `"${t}" (${id})`).join(', ')} still wait${cards.length === 1 ? 's' : ''} for a click ` +
  'on a card the owner does not see. Before wrap_up, for each: done here or no longer needed → dismiss_task; needed and ' +
  "this turn began with his own message → start_session with proposal_id and nothing else; needed on any other turn (the app " +
  `refuses a start there) → wrap_up with blocked: true, the ask ${ask(cards)}, buttons «Запусти» first and «Не надо», and a ` +
  'recap naming the card and what that session will do.'

const pending = new Map<string, string>() // task_id → title, cards of this process not started or dismissed yet
const boxed = new Set<string>() // cards whose wrap_up was already sent back once: never a loop
let typed = false // the current turn began with the person's own message

const off = async ($: Pick<EngineInterface, 'env'>) => (await $.env.get('MAKARASTY_CARDS')) === 'off'

export const register: Register = (on) => {
  on('prompt.submit', { text: /[\s\S]*/u }, async ($, e, next) => {
    for (const m of e.text.matchAll(/The user started your proposal (task_\w+)/gu)) pending.delete(m[1] ?? '')
    if (e.turnId !== undefined) return next(e) // delivered into a running turn: the turn keeps its origin
    const kind = e.origin?.kind
    typed = (kind === 'composer' || kind === 'bridge') && ownWords(e.text) !== '' && !PLUGIN_FRAME.test(e.text)
    if (!typed || !pending.size || (await off($))) return next(e)
    return next({ ...e, context: [...(e.context ?? []), NOTE([...pending])] })
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^mcp__ccd_session__(start_session|dismiss_task)$/u }, async ($, e, next) => {
    const r = await next(e)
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
    if (e.agentId !== undefined || !pending.size) return next(e)
    const said = asText(field(e, 'ask')).toLowerCase()
    const open = [...pending].filter(([id, t]) => !boxed.has(id) && !(t && said.includes(t.toLowerCase())))
    if (!open.length || (await off($)) || (await filesCards($).catch(() => false))) return next(e)
    for (const [id] of open) boxed.add(id)
    return { deny: BOX(open) }
  }).catch((_$, e, next) => next(e))
}
