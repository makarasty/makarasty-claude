import type { Register } from 'claude-code'
import { fieldsOf, has, nodeEnv } from './narrow.mts'
import { ownWords } from './own-words.ts'
import { DONE_SYSTEM, DOUBT_MAX, DOUBT_SYSTEM, decide, fresh, lastPart, noteCall, yes, type Weight } from './kaguya-trigger.mts'

// Kaguya, the strict second reader (agents/kaguya.md), in shadow for its first week (owner, 2026-12-07): a turn of his
// own chat that hands finished work over, and the turn before his doubt («все ок?», "are you sure?"), get one headless
// Kaguya run (kaguya.mts) whose verdict goes to the area ledger only. Nothing reaches the chat, and nothing here waits:
// both entry points are fired by gates.ts and never awaited, so a slow or failed model call costs the chat nothing.
// When a turn counts, in any language, is kaguya-trigger.mts [M102].
// Why a judge and not one more regex: the regex guards (verify-guard, routes) take «не проверено» and «записал в
// findings» as an answer, the two exits behind most of his «не доделал» complaints (91 of 2,553 prompts in 45 days);
// on 18 real reports the v2 prompt on Opus sent back 19 of 20 bad-report runs with 0 false demands of 68 [M101].
// MAKARASTY_KAGUYA=off drops it.

// What the two entry points use of the engine: spelled out, so a test can hand in a stand-in.
type Dollar = {
  env: { get(k: string): Promise<string | undefined> }
  plugin: { root: string }
  process: { run(argv: [string, ...string[]], init: { stdin: string; timeoutMs: number; env: Record<string, string> }): Promise<unknown> }
  model: { complete(r: { model: string; system: string; prompt: string; maxTokens: number; effort: 'low'; timeoutMs: number }): Promise<{ isAnswered: boolean; text?: string }> }
}

let weight = fresh()

// Function declarations, not arrows: the engine follows $ past a module only into a declaration.
async function off($: Pick<Dollar, 'env'>): Promise<boolean> { return (await $.env.get('MAKARASTY_KAGUYA')) === 'off' }

// One yes/no from the small model; no answer (offline, a refusal, a time-out) is a no: the chat never waits on it.
async function smallYes($: Pick<Dollar, 'model'>, system: string, text: string): Promise<boolean> {
  const r = await $.model.complete({ model: 'haiku', system, prompt: text, maxTokens: 5, effort: 'low', timeoutMs: 20000 }).catch(() => undefined)
  return r?.isAnswered === true && yes(r.text ?? '') === true
}

// kaguya.mts start queues the run detached and exits at once.
async function start($: Pick<Dollar, 'process' | 'plugin'>, job: Record<string, unknown>): Promise<void> {
  await $.process.run(['node', `${$.plugin.root}/hooks/kaguya.mts`, 'start'], { stdin: JSON.stringify(job), timeoutMs: 10000, env: nodeEnv($.plugin.root) }).catch(() => undefined)
}

const signals = (w: Weight): string => Object.entries(w).filter(([, v]) => v).map(([k]) => k).join(', ')

/** The end of a main turn: gates.ts owns the one Stop hook and calls this, unawaited, once no guard sent the turn back. */
export async function kaguyaStop($: Dollar, e: { session_id?: string; transcript_path?: string; cwd?: string; last_assistant_message?: string }, mine: boolean): Promise<boolean> {
  const w = weight
  weight = fresh()
  if (!mine || (await off($)) || !has(e.session_id) || !has(e.transcript_path)) return false
  if (decide(w) === 'skip' || !(await smallYes($, DONE_SYSTEM, lastPart(e.last_assistant_message ?? '')))) return false
  await start($, { session_id: e.session_id, transcript_path: e.transcript_path, cwd: e.cwd ?? '', trigger: 'stop', signals: `${signals(w)}, small model: done` })
  return true
}

/** His prompt: a short one that doubts the turn before starts a run on that turn, cut at this prompt. */
export async function kaguyaPrompt($: Dollar, e: { prompt?: string; session_id?: string; transcript_path?: string; cwd?: string }, mine: boolean): Promise<boolean> {
  weight = fresh()
  const own = ownWords(e.prompt ?? '').trim()
  if (!mine || own === '' || own.length > DOUBT_MAX || (await off($)) || !has(e.session_id) || !has(e.transcript_path)) return false
  if (!(await smallYes($, DOUBT_SYSTEM, own))) return false
  await start($, { session_id: e.session_id, transcript_path: e.transcript_path, cwd: e.cwd ?? '', trigger: 'doubt', cutoffText: own, signals: 'small model: doubt', delayMs: 5000 })
  return true
}

export const register: Register = (on) => {
  weight = fresh()
  // The engine allows one matcher-less tool.call hook per plugin (loop-guard's): name the tools that can add weight.
  on('tool.call', { tool: /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Agent|Task|Workflow|SendUserFile|mcp__.*)$/u }, async (_$, e, next) => {
    const r = await next(e)
    if (!('deny' in r) && !r.isError) noteCall(weight, e.tool, fieldsOf(e))
    return r
  }).catch((_$, e, next) => next(e))
}
