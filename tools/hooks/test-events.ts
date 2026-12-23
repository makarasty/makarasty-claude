import { field, fieldsOf, isList, isRecord } from './narrow.mts'
import type { Item, Option, Question, Report } from '../skills/inbox/core.mts'
import type { PromptOrigin, PromptSubmitInput, TurnCompleteInput } from 'claude-code'

// The inputs a test raises on the engine, built in the engine's own types so that a test cannot pass a shape the engine
// never raises. Shared by the tests; the hooks do not load it.

// A prompt as `prompt.submit` carries it: not waiting, and from the SDK (nobody typed it) unless the test names the origin.
export const promptInput = (o: { text: string; origin?: PromptOrigin; turnId?: string }): PromptSubmitInput => ({
  origin: { kind: 'sdk' },
  wait: false,
  ...o,
})

// A finished turn, answered in 5 s, unless the test says otherwise.
export const turnInput = (answer: string, extra: { turnId?: string; agentId?: string; reason?: 'answer' | 'aborted' | 'error'; isAborted?: boolean; durationMs?: number } = {}): TurnCompleteInput => ({
  answer,
  reason: 'answer',
  durationMs: 5000,
  isAborted: false,
  turnId: 't1',
  ...extra,
})

// What a hook wrote to disk as JSON, read field by field: a test names the fields it looks at.
export type Json = Record<string, unknown>
export const parsed = (text: string): Json => fieldsOf(JSON.parse(text))
export const parsedLines = (text: string): Json[] => text.split(/\r?\n/u).filter(Boolean).map(parsed)
// The `answers` of a dialog's result.
export const answersOf = (result: unknown): Record<string, string> => {
  const given = field(result, 'answers')
  return isRecord(given) ? Object.fromEntries(Object.entries(given).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}
}
export const num = (v: unknown): number => (typeof v === 'number' ? v : Number.NaN)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const maybeText = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const maybeFlag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)
const questionOf = (q: unknown): Question => {
  const f = fieldsOf(q)
  const options = f['options']
  return {
    question: text(f['question']),
    header: maybeText(f['header']),
    multiSelect: maybeFlag(f['multiSelect']),
    options: isList(options) ? options.map((o): Option => ({ label: text(field(o, 'label')), description: maybeText(field(o, 'description')) })) : undefined,
  }
}
// The inbox items and finish reports a hook filed on disk, read back as the inbox's own types.
export const itemOf = (json: string): Item => {
  const f = parsed(json)
  const kind = f['kind']
  const questions = f['questions']
  const actions = f['actions']
  return {
    id: text(f['id']), kind: kind === 'choice' || kind === 'card' ? kind : 'ask', at: num(f['at']), session: text(f['session']), cwd: text(f['cwd']), chat: text(f['chat']),
    questions: isList(questions) ? questions.map(questionOf) : undefined,
    ask: maybeText(f['ask']), actions: isList(actions) ? actions.map(text) : undefined, recap: maybeText(f['recap']), title: maybeText(f['title']), brief: maybeText(f['brief']),
    background: maybeText(f['background']), taskId: maybeText(f['taskId']), context: maybeText(f['context']), explain: maybeText(f['explain']), host: maybeText(f['host']),
    account: maybeText(f['account']), found: maybeText(f['found']), phone: maybeFlag(f['phone']),
    ...(isList(f['pictures']) ? { pictures: f['pictures'].map((p) => ({ path: text(field(p, 'path')), caption: maybeText(field(p, 'caption')) })) } : {}),
  }
}
export const reportOf = (json: string): Report => {
  const f = parsed(json)
  return {
    id: text(f['id']), at: num(f['at']), session: text(f['session']), cwd: text(f['cwd']), chat: text(f['chat']), recap: maybeText(f['recap']), excerpt: maybeText(f['excerpt']),
    error: maybeFlag(f['error']), urgent: maybeFlag(f['urgent']), started: maybeFlag(f['started']), host: maybeText(f['host']), account: maybeText(f['account']),
  }
}

// A call of an MCP tool of the host: the tool by its full name, its arguments beside it.
export const mcpCall = <T extends `mcp__${string}__${string}`>(tool: T, args: Record<string, unknown> = {}): { tool: T } & Record<string, unknown> => ({ ...args, tool })

// A push-guard refusal opens with the reason the push was not a plain one; the tests that mean the refusal itself look past that line.
export const noReason = (result: unknown): unknown => {
  const deny = field(result, 'deny')
  return typeof deny === 'string' && deny.startsWith('Not a plain push: ') ? { ...fieldsOf(result), deny: deny.slice(deny.indexOf('\n') + 1) } : result
}
