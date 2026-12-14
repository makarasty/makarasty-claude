// kaguya-trigger.mts - which turn ends get the Kaguya judge, in any language. Pure: shared by the hook (kaguya.ts), the
// tests (kaguya.test.ts); the script that measured it [M102] was removed on 2026-12-14 (docs/KAGUYA.md, History).
//
// Owner, 2026-12-07: «может идти чат на всех языках, не только на одном, и от ложных срабатываний». Design: the Fable
// review of that day (.cache/research-2026-12-07/kaguya-fable-review.md, section 2.1). Stage A reads only the turn's tool
// calls (no words): a "never" list, then the signal classes. Stage B is one Haiku label of the final message, because
// structure cannot tell "done" from "here is my plan" when both follow edits. Measured on real turns [M102].

export type Turn = {
  edits: string[] // paths of Edit / Write / NotebookEdit calls outside temp
  commits: number
  pushes: number // a push, a PR create or merge, a deploy
  agents: number // subagents that ran (not a read-only search)
  outward: number // a message sent by a tool, a file handed to the person, a page published, a file on the Desktop
  closing: 'wrap_up' | 'ask' | 'none' // the turn's last tool call
  blocked: boolean // wrap_up said blocked
  recap: string
  ask: string // wrap_up's question to the person: a turn that asks «push to master?» must not be told to push
  backgroundLast: boolean // the turn's last call started a background agent: work still running
  machine: boolean // the turn was opened by a notification, another session, a schedule: not by the person
}
export const freshTurn = (): Turn => ({ edits: [], commits: 0, pushes: 0, agents: 0, outward: 0, closing: 'none', blocked: false, recap: '', ask: '', backgroundLast: false, machine: false })

const TEMP = /[\\/](scratchpad|Temp|tmp)[\\/]|[\\/]\.cache[\\/]/iu
const DESKTOP = /[\\/]Desktop[\\/][^\\/]+$/iu
const COMMIT = /\bgit\s+(?:-C\s+\S+\s+)?commit\b/u
const PUSH = /\bgit\s+(?:-C\s+\S+\s+)?push\b|\bgh\s+pr\s+(create|merge)\b|\b(deploy|firebase\s+deploy|gcloud\s+run\s+deploy|vercel\s+--prod)\b/u
const SEND = /^mcp__.*(send|post|reply|create_draft|publish|comment)/iu
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** What one tool call adds to the turn: its name and its own input fields. */
export function noteCall(t: Turn, tool: string, input: Record<string, unknown>): void {
  t.backgroundLast = false
  t.closing = tool === 'mcp__ccd_turn__wrap_up' ? 'wrap_up' : tool === 'AskUserQuestion' ? 'ask' : 'none'
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/u.test(tool)) {
    const p = str(input['file_path']) || str(input['notebook_path'])
    if (DESKTOP.test(p)) t.outward++
    else if (p !== '' && !TEMP.test(p) && !t.edits.includes(p)) t.edits.push(p)
  } else if (/^(Bash|PowerShell|mcp__terminal__run_in_terminal)$/u.test(tool)) {
    const c = str(input['command'])
    if (COMMIT.test(c)) t.commits++
    if (PUSH.test(c)) t.pushes++
  } else if (/^(Agent|Task|Workflow)$/u.test(tool)) {
    if (!/^(Explore|claude-code-guide)$/u.test(str(input['subagent_type']))) t.agents++
    if (input['run_in_background'] === true) t.backgroundLast = true
  } else if (tool === 'mcp__ccd_turn__wrap_up') {
    t.blocked = input['blocked'] === true
    t.recap = str(input['recap'])
    t.ask = str(input['ask'])
  } else if (tool === 'Artifact' || tool === 'SendUserFile' || SEND.test(tool)) t.outward++
}

export type Gate = { eligible: boolean; cls: 'A' | 'B' | 'C' | ''; why: string }
/** Stage A, no model: the "never" list first, then the strongest signal class. */
export function gate(t: Turn): Gate {
  const a = t.pushes + t.outward > 0
  const b = t.edits.length + t.commits > 0
  const c = (t.closing === 'wrap_up' && (b || t.agents > 0)) || t.agents > 0
  if (t.backgroundLast) return { eligible: false, cls: '', why: 'work still running' }
  if (!a && (t.closing === 'ask' || t.blocked)) return { eligible: false, cls: '', why: 'a question to the person' }
  if (t.machine && !a && !b) return { eligible: false, cls: '', why: 'a wake relay' }
  if (!a && !b && !c) return { eligible: false, cls: '', why: 'no work: talk, a plan, a note' }
  return { eligible: true, cls: a ? 'A' : b ? 'B' : 'C', why: '' }
}

// Stage B. The review's label text, word for word: it is the measured one.
export const LABEL_SYSTEM = `You label the last message of a coding assistant's turn. The message can be in any language or a mix
(Russian, Ukrainian, English, voice dictation). Judge what it does, not which words it uses.
Answer with exactly one label and nothing else.

HANDOVER  It tells the person that work, or part of it, is finished, fixed, checked, sent, pushed or ready
          to use, send or deploy. A list of what was changed with nothing left to do counts. "Done except ..."
          counts.
BLOCKED   It says it stopped or could not go on because of an obstacle (another chat or session, a failing
          test, a refused command, missing access, waiting for something) and the work is not finished.
OUTWARD   It contains a text meant for someone else (an email, a message, a post, an issue, a reply to a
          vendor) or steps the person must carry out himself outside this computer (a portal, production, a
          payment). Use this label even when the message also says work is finished.
QUESTION  It mainly asks the person to choose or approve before more work happens, and reports no finished
          work beyond what was needed to ask.
WAITING   It says work continues in the background and it will report later.
TALK      An answer, an explanation, a plan, a proposal, a status note or an acknowledgement. It does not
          claim that work changed anything.`
// Sonnet, not Haiku: on 90 turns two graders agreed on, Haiku with this text found 49 % of the hand-overs (it called most
// of them TALK), Sonnet 93 %, false triggers 9 and 7 of 45 [M102]. The label is about 1-2K tokens a turn end.
export const LABEL_MODEL = 'sonnet'
export const LABELS = ['HANDOVER', 'BLOCKED', 'OUTWARD', 'QUESTION', 'WAITING', 'TALK'] as const
export type Label = (typeof LABELS)[number]
export const JUDGED: ReadonlySet<Label> = new Set<Label>(['HANDOVER', 'BLOCKED', 'OUTWARD'])
/** The label's user message: the measured facts, the person's last prompt, the final message's head and tail, the recap. */
export function labelPrompt(t: Turn, asked: string, final: string): string {
  const body = final.length > 3000 ? `${final.slice(0, 1200)}\n…\n${final.slice(-1800)}` : final
  return `Facts: edits=${t.edits.length} commits=${t.commits} pushes=${t.pushes} agents=${t.agents} closing_call=${t.closing} blocked=${t.blocked ? 'yes' : 'no'}\n\n` +
    `The person's last prompt:\n${asked.slice(0, 600)}\n\nThe final message:\n${body}${t.recap ? `\n\nRecap: ${t.recap.slice(0, 600)}` : ''}${t.ask ? `\nClosing question to the person: ${t.ask.slice(0, 300)}` : ''}`
}
/** The one label in a reply, or undefined. */
export function parseLabel(reply: string): Label | undefined {
  const w = /[A-Z]{4,}/u.exec(reply.trim().toUpperCase())?.[0]
  return LABELS.find((l) => l === w)
}

// Class D: a short prompt of the person's after a turn. DOUBT re-reads the turn before; COMPLAINT is logged as the free
// recall signal (was the complained-about turn judged?); OTHER is nothing.
export const DOUBT_SYSTEM = `You label one short message a person wrote to a coding assistant, in any language or a mix. Judge what
it does, not which words it uses. Answer with exactly one label and nothing else.

DOUBT      It asks whether the assistant's previous result is really right, complete or checked ("are you sure?",
           "is everything ok?", "really all of it?"), or asks it to re-check the work it just reported.
COMPLAINT  It says the previous result is wrong, unfinished, broken or unchecked.
OTHER      Anything else: a new task, an order, checking something new, an answer, thanks, a plain yes or ok.`
export const DOUBT_LABELS = ['DOUBT', 'COMPLAINT', 'OTHER'] as const
export type DoubtLabel = (typeof DOUBT_LABELS)[number]
export function parseDoubt(reply: string): DoubtLabel | undefined {
  const w = /[A-Z]{4,}/u.exec(reply.trim().toUpperCase())?.[0]
  return DOUBT_LABELS.find((l) => l === w)
}
export const DOUBT_MAX = 400
// Sonnet here too: on the UK and EN set (20 positives each, most translated) Haiku took 4 and 2 non-doubts for doubts,
// Sonnet none [M102].
export const DOUBT_MODEL = 'sonnet'
