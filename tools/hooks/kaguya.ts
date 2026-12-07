import type { Register } from 'claude-code'
import { asText, fieldsOf, has, nodeEnv } from './narrow.mts'
import { ownWords } from './own-words.ts'
import { turnText } from './verify-guard.ts'

// Kaguya, the strict second reader (agents/kaguya.md), in shadow for its first week (owner, 2026-12-07): a turn of his
// own chat that ends saying done, pushed or ready, after it edited files, committed or pushed, ran subagents or sent
// something out, gets one headless Kaguya run (kaguya.mts) whose verdict goes to the area ledger only. Nothing reaches
// the chat. His doubt («все ок?», «ты уверен», «перепроверь») starts the same run on the turn before it.
// Why a judge and not one more regex: the regex guards (verify-guard, routes) take «не проверено» and «записал в
// findings» as an answer, the two exits behind most of his «не доделал» complaints (91 of 2,553 prompts in 45 days);
// on 18 real reports the v2 prompt on Opus sent back 19 of 20 bad-report runs with 0 false demands of 68 [M101].
// MAKARASTY_KAGUYA=off drops it.

// What the two entry points use of the engine: spelled out, so a test can hand in a stand-in.
type Dollar = {
  env: { get(k: string): Promise<string | undefined> }
  plugin: { root: string }
  process: { run(argv: [string, ...string[]], init: { stdin: string; timeoutMs: number; env: Record<string, string> }): Promise<unknown> }
  session: { messages(): Promise<readonly { role: string; text: string }[]> }
}

// A claim that the work is finished or may leave the machine; "не готово" and "not done yet" are none.
export const CLAIM = /(?<!(?:не|ещё не|еще не|not|not yet|n't)\s)(готово|готов(?![а-яё])|исправил|исправлен|починил|работает|сделано|сделал|запушил|запушен|закоммитил|можно\s+(отправлять|деплоить|мержить|выкатывать)|вс[её]\s+(в порядке|ок)|\bdone\b|\bfixed\b|\bworks\b|\bpushed\b|\bshipped\b|\bready\b|\bcompleted?\b)/iu
const TEMP = /[\\/](scratchpad|Temp|tmp)[\\/]/iu
// What makes a turn worth a judge: a file it changed, a commit or push, a subagent's work, or text sent out.
const GIT = /\bgit\s+(commit|push|merge|rebase|cherry-pick|tag)\b|\bgh\s+(pr|release|issue)\s+(create|merge|comment|edit)\b/u
const SEND = /^mcp__.*(send|post|reply|create_draft|publish|comment)/iu

export type Weight = { edited: boolean; git: boolean; agents: boolean; sent: boolean }
const fresh = (): Weight => ({ edited: false, git: false, agents: false, sent: false })
let weight = fresh()
export const weighty = (w: Weight): boolean => w.edited || w.git || w.agents || w.sent

/** What one tool call adds to the turn's weight. */
export function noteCall(w: Weight, tool: string, input: Record<string, unknown>): void {
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/u.test(tool)) { if (!TEMP.test(asText(input['file_path'] ?? input['notebook_path']))) w.edited = true }
  else if (/^(Bash|PowerShell|mcp__terminal__run_in_terminal)$/u.test(tool)) { if (GIT.test(asText(input['command']))) w.git = true }
  else if (/^(Agent|Task|Workflow)$/u.test(tool)) { if (!/^(Explore|claude-code-guide)$/u.test(asText(input['subagent_type']))) w.agents = true }
  else if (SEND.test(tool) || tool === 'SendUserFile') w.sent = true
}

/** Should this turn end be judged: a weighty turn whose own text claims it is finished. */
export const shouldJudge = (w: Weight, said: string): boolean => weighty(w) && CLAIM.test(said)
// His doubt about the turn before: a short prompt, so a long brief that quotes the words is not one.
export const DOUBT = /(?<![a-zа-яё])(вс[её]\s+(ок|окей|норм|в порядке)(?![a-zа-яё])|ты\s+уверен|перепровер)/iu
export const doubts = (prompt: string): boolean => { const own = ownWords(prompt).trim(); return own.length > 0 && own.length < 300 && DOUBT.test(own) }

// Function declarations, not arrows: the engine follows $ past a module only into a declaration.
async function off($: Pick<Dollar, 'env'>): Promise<boolean> { return (await $.env.get('MAKARASTY_KAGUYA')) === 'off' }

// kaguya.mts start queues the run detached and exits at once: the turn never waits on the judge.
function start($: Dollar, job: Record<string, unknown>): void {
  void $.process.run(['node', `${$.plugin.root}/hooks/kaguya.mts`, 'start'], { stdin: JSON.stringify(job), timeoutMs: 10000, env: nodeEnv($.plugin.root) }).catch(() => undefined)
}

/** The end of a main turn: gates.ts owns the one Stop hook and calls this once no guard sent the turn back. */
export async function kaguyaStop($: Dollar, e: { session_id?: string; transcript_path?: string; cwd?: string; last_assistant_message?: string }, mine: boolean): Promise<boolean> {
  const w = weight
  weight = fresh()
  if (!mine || (await off($)) || !has(e.session_id) || !has(e.transcript_path)) return false
  const said = turnText(await $.session.messages().catch(() => [])) || (e.last_assistant_message ?? '')
  if (!shouldJudge(w, said)) return false
  start($, { session_id: e.session_id, transcript_path: e.transcript_path, cwd: e.cwd ?? '', trigger: 'stop' })
  return true
}

/** His prompt: a doubt about the turn before starts a run on that turn. */
export async function kaguyaPrompt($: Dollar, e: { prompt?: string; session_id?: string; transcript_path?: string; cwd?: string }, mine: boolean): Promise<boolean> {
  weight = fresh()
  if (!mine || !doubts(e.prompt ?? '') || (await off($)) || !has(e.session_id) || !has(e.transcript_path)) return false
  start($, { session_id: e.session_id, transcript_path: e.transcript_path, cwd: e.cwd ?? '', trigger: 'doubt', cutoff: DOUBT.source, delayMs: 5000 })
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

