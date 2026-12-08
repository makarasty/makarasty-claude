import type { EngineInterface, Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'

// A card (start_session own_initiative) waits for the person's click. 81 cards in 14 days: 31 never started, 14 of
// them relaunches; 50 were proposed on a turn a background task's notice began, where the app refuses a start [M106].
// Owner, 2026-12-08: «карточка остается в чате, но сам ее не запускает ... лучше бы он сам ее запустил, если она
// нужна». The app accepts a start by proposal_id on a turn his own message began, so a card left on another turn is
// named again at his next message, and one proposed on his turn is named at once.
export const NOTE = (cards: [string, string][]) =>
  `Cards this chat proposed that nobody started: ${cards.map(([id, t]) => `"${t}" (${id})`).join(', ')}. The owner's ` +
  'standing answer (2026-12-08): a needed card is started by you, not left for his click. For each one: still needed ' +
  'and no other chat has it → start_session with proposal_id and nothing else, now; stale or done → dismiss_task.'

const pending = new Map<string, string>() // task_id → title, cards of this process not started or dismissed yet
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
    if (!typed || (await off($))) return r
    return { ...r, context: [...(r.context ?? []), NOTE([[id, asText(field(e, 'title'))]])] }
  }).catch((_$, e, next) => next(e))
}
