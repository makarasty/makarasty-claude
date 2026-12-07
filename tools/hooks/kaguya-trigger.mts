// kaguya-trigger.mts - when a turn gets the Kaguya judge, in any language. Shared by the hook (kaguya.ts), the runner
// and the trigger measurement (kaguya-measure.mts), so the measured rule is the shipped rule.
//
// Owner, 2026-12-07: «может идти чат на всех языках, не только на одном, и от ложных срабатываний». So the trigger leans
// on what the turn did, not on words: work that matters (an edit outside temp, a commit or push, a working subagent,
// something sent out) plus an act that hands it over (the end-of-turn box, a push, a send). A turn with work and no such
// act asks a small model, in the chat's own language, whether its last message tells the person the work is finished.
// The person's doubt («все ок?», "are you sure", «ти впевнений») is asked of the same small model, only for a short
// prompt. Measured on real turns in RU, UK and EN [M102].

export type Weight = { edited: boolean; git: boolean; pushed: boolean; agents: boolean; sent: boolean; wrapped: boolean }
export const fresh = (): Weight => ({ edited: false, git: false, pushed: false, agents: false, sent: false, wrapped: false })
export const weighty = (w: Weight): boolean => w.edited || w.git || w.agents || w.sent

const TEMP = /[\\/](scratchpad|Temp|tmp)[\\/]/iu
const GIT = /\bgit\s+(commit|push|merge|rebase|cherry-pick|tag)\b|\bgh\s+(pr|release|issue)\s+(create|merge|comment|edit)\b/u
const PUSH = /\bgit\s+push\b|\bgh\s+pr\s+(create|merge)\b/u
const SEND = /^mcp__.*(send|post|reply|create_draft|publish|comment)/iu
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** What one tool call adds to the turn: the tool's name and its own input fields. */
export function noteCall(w: Weight, tool: string, input: Record<string, unknown>): void {
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/u.test(tool)) { if (!TEMP.test(str(input['file_path']) || str(input['notebook_path']))) w.edited = true }
  else if (/^(Bash|PowerShell|mcp__terminal__run_in_terminal)$/u.test(tool)) {
    const c = str(input['command'])
    if (GIT.test(c)) w.git = true
    if (PUSH.test(c)) w.pushed = true
  } else if (/^(Agent|Task|Workflow)$/u.test(tool)) { if (!/^(Explore|claude-code-guide)$/u.test(str(input['subagent_type']))) w.agents = true }
  else if (tool === 'mcp__ccd_turn__wrap_up') w.wrapped = true
  else if (SEND.test(tool) || tool === 'SendUserFile') w.sent = true
}

/** 'skip' (no work that matters) or 'ask' (the small model reads the last message). The hand-over acts are signals in the
 *  ledger, not a trigger: on 52 real turns they fired on 14 of 14 that handed nothing over (the end-of-turn box closes a
 *  question turn too), against 2 of 39 for the small model [M102]. */
export function decide(w: Weight): 'skip' | 'ask' {
  return weighty(w) ? 'ask' : 'skip'
}

// The two small-model questions. Plain, language-free in what they ask for; the answer is one word.
// A wider wording ("done with items open, even when it ends with a question") caught 9 more real hand-overs of 103 and
// fired on 6 more of 39 turns that handed nothing over; the owner weighs false triggers most, so this one stays [M102].
export const DONE_SYSTEM =
  'You read the last message an AI coding assistant wrote to its user at the end of a turn, in any language. ' +
  'Answer YES when the message tells the user that the requested work is finished, fixed, working, checked, pushed, ' +
  'deployed or ready to send or use (fully or "done except" a few named items). Answer NO when it is a question, a plan, ' +
  'a progress note while work continues, a refusal, an acknowledgement that it is collecting items, a relay of another ' +
  'session\'s note, an answer to a question with no work handed over, or a report that the work failed or is blocked. ' +
  'Reply with exactly one word: YES or NO.'
export const DOUBT_SYSTEM =
  'You read one short message a user wrote to an AI coding assistant, in any language. Answer YES only when the user ' +
  'doubts that the assistant\'s last report is true or complete: asks whether it is really done, correct or checked ' +
  '("are you sure?", "is everything ok?", "really all of it?"), or asks it to re-check the work it just reported ' +
  '("double-check what you did", "перепроверь"). Answer NO when the user asks to check or look into something else ' +
  '(data, a server, a migration, a file, a log), reports a new bug, gives an order (fix, commit, retry, "yes, fix it"), ' +
  'answers a question, or writes anything else. Reply with exactly one word: YES or NO.'
/** The small model's word, or undefined when it said neither. */
export const yes = (reply: string): boolean | undefined => {
  const w = /\b(YES|NO)\b/u.exec(reply.trim().toUpperCase())?.[1]
  return w === undefined ? undefined : w === 'YES'
}
// Longer prompts are tasks, not doubts; the cap also keeps the per-prompt cost near zero.
export const DOUBT_MAX = 200
export const LAST_MAX = 4000
/** The text the done question reads: the turn's last message, its end kept when long (the verdict line sits there). */
export const lastPart = (text: string): string => (text.length > LAST_MAX ? text.slice(-LAST_MAX) : text)
