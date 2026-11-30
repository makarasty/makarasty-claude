import type { Register } from 'claude-code'
import { startInboxTimer } from './inbox.ts'
import { skillStatsText } from './skill-router.ts'
import { isRecord, isList } from './narrow.mts'

// Picks a cheaper model for a subagent only where the caller says it is safe.
// Untagged work keeps the parent's model: on three replayed ports Sonnet tied twice
// and once closed a task the shell left open, which its own tests did not catch [M39].
export type Route = { to?: 'sonnet' | 'haiku'; why: string }

export type SpawnFacts = {
  model?: string | undefined
  parentModel: string
  subagentType: string
  description: string
  plugin: string
  builtIn: boolean
  workflow: boolean
  fork: boolean
}

const TOP = /opus|fable/iu
// The fleet's own coder and reviewer: their prompt carries the task file, so a tag is as safe as on general-purpose
// for the coder; the reviewer is the check, so it is never routed down.
const FLEET = /^(makarasty:)?fleet-(coder|reviewer)$/u

export function route(f: SpawnFacts): Route {
  if (f.model != null && f.model !== '') return { why: 'model named' }
  // provider.plugin may carry the marketplace (makarasty@...): only the name before it is checked.
  const fleet = /^makarasty(@|$)/u.test(f.plugin) && FLEET.test(f.subagentType)
  if ((!f.builtIn && !fleet) || f.workflow || f.fork) return { why: 'not a plain built-in spawn' }
  if (!TOP.test(f.parentModel)) return { why: 'parent below the top tier' }
  if (f.subagentType !== 'general-purpose' && !fleet) return { why: 'other agent' }
  // The reviewer is the independent check that makes a tag safe, so it keeps the parent's model [M41].
  if (fleet && /fleet-reviewer$/u.test(f.subagentType)) return { why: 'reviewer is the check' }
  if (/^\s*\[mech\]/iu.test(f.description)) return { to: 'haiku', why: 'tagged mech' }
  if (/^\s*\[exec\]/iu.test(f.description)) return { to: 'sonnet', why: 'tagged exec' }
  return { why: 'untagged' }
}

type Stats = { routed: Record<string, number>; kept: Record<string, number>; last: string[] }
const statsOf = (v: unknown): Stats | undefined => (isRecord(v) && isRecord(v['routed']) && isRecord(v['kept']) && isList(v['last']) ? { routed: numbers(v['routed']), kept: numbers(v['kept']), last: v['last'].filter((l): l is string => typeof l === 'string') } : undefined)
const numbers = (v: Record<string, unknown>): Record<string, number> => Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number'))

export const register: Register = on => {
  // Parallel spawns would each read the old stats and overwrite each other: one writer at a time.
  let writes = Promise.resolve()
  // A user's own general-purpose.md also reports provider "engine"; only the offer says where it came from.
  const ownNames = new Set<string>()
  on('agent.offer', (_$, e, next) => {
    if (e.source !== 'built-in') ownNames.add(e.agent)
    return next(e)
  })
  on('agent.spawn', async ($, e, next) => {
    if ((await $.env.get('MAKARASTY_ROUTER')) === 'off') return next(e)
    const r = route({
      model: e.model,
      parentModel: e.parentModel,
      subagentType: e.subagentType,
      description: e.description,
      plugin: e.provider.plugin,
      builtIn: e.provider.plugin === 'engine' && !ownNames.has(e.subagentType),
      workflow: e.workflow !== undefined,
      fork: e.fork,
    })
    const line = `${new Date().toISOString().slice(0, 16)} ${r.to ?? 'keep'} (${r.why}) ${e.subagentType}: ${e.description}`
    writes = writes.then(async () => {
      const s = statsOf(await $.store.get('stats')) ?? { routed: {}, kept: {}, last: [] }
      if (r.to) s.routed[r.to] = (s.routed[r.to] ?? 0) + 1
      else s.kept[r.why] = (s.kept[r.why] ?? 0) + 1
      s.last = [line, ...s.last].slice(0, 50)
      await $.store.set('stats', s)
    }).catch(() => {})
    return next(r.to ? { ...e, model: r.to } : e)
  }).catch((_$, e, next) => next(e))

  on('session.start', async ($, e, next) => {
    await startInboxTimer($).catch(() => undefined) // first: a failed register must not leave the inbox without its wake
    await $.command.register({ name: 'router', description: 'What the model router changed: counts and the last 50 spawns; skill router calls per day' })
    return next(e)
  })

  on('command.run', { command: 'router' }, async $ => {
    const s = statsOf(await $.store.get('stats'))
    const skills = await skillStatsText($)
    if (!s) return { text: `The router has not seen a spawn yet.\n${skills}` }
    return { text: `routed ${JSON.stringify(s.routed)}, kept ${JSON.stringify(s.kept)}\n${skills}\n${s.last.join('\n')}` }
  })
}
