import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import { asText, field, fieldsOf, has } from './narrow.mts'
import { STATUS_MARKS } from './status-marks.mts'

// What the phone's finish line (gates.ts, at the Stop) needs to know about a chat: whose it is, its name, what it did,
// whether it waits on him, how long the turn ran. These facts were kept by the title hook until the colour marks moved to
// the separate stacklight plugin (2026-12-15); the phone line stays here because it rides with the notify rules.
// Only the main loop's events count (a subagent's would reset what this chat's own turn asked and showed), and only in the
// desktop app: outside it there is no sidebar and no tool to ask.

const inSubagent = (e: unknown): boolean => { const a = field(e, 'agentId'); return typeof a === 'string' && a !== '' }

// One hook per event may go without a matcher in a module, and the inbox and the loop guard hold those: these match all.
const ANY = /[\s\S]*/u

type Text = { text?: string | undefined; result?: unknown }
const textOf = (r: Text): string => r.text ?? asText(r.result ?? '')
const passed = (r: ToolCallResult): boolean => r.deny === undefined && r.isError !== true
const failed = (): ToolCallResult => ({ deny: 'failed' })
type Dollar = Pick<EngineInterface, 'env' | 'tool' | 'clock'>

// What makes a finished turn wait on the person: a page to look at.
const PAGE = /\bnode\b[^\n|;&]*[\s"'/\\](?:report|shots)\.mts\b/u
// A page for him lands on the Desktop (the report skill's own usage: "<Desktop>/<Topic>.html"); a build into a scratch or
// test folder is the chat's own check (2026-12-10: the report-shell chat stayed waiting while rebuilding its sample pages).
// Read from what the script printed («wrote <path>», shots.mts «<path> (n blocks…)»), not from the command: a command
// that only carries the words (a heredoc writing a test) built nothing (2026-12-14).
const FOR_HIM = /[\\/]Desktop[\\/][^\\/"'\n]+\.html\b/u
// report.mts puts finished work into the shared day page and only a page with an open choice under «❓ …» (report
// SKILL.md); a build that wrote the day page alone waits on nobody (2026-12-14: «итог лежит в ✅ Сделано» counted as a wait).
const dayPageOnly = (out: string): boolean => /wrote [^\n]*✅ Сделано — \d{4}-\d{2}-\d{2}\.html/u.test(out) && !out.includes('❓')

// One chat per hooks process: its state lives here, as the inbox's does.
// His: no parent, pinned, or he typed in it. A chat a handoff relaunched has a parent and is his all the same
// (2026-12-02: «UI: polish pass, last 6 of 87», pinned, parent set, detached); a chat a hub started is not, until he writes there.
// Ownership is read again with every title read, so pinning (or unpinning) later is seen; typing stays his for good.
let owned: boolean | undefined // what the last good session read said: undefined until then
let typed = false
let waits = false // this turn asked him something or showed a page
let recap = '' // this turn's end-of-turn recap: the finish line on his phone says what the chat did with it
let turnMs: number | undefined // how long the turn that just ended ran; unknown until the turn ends
// When this turn began. The Stop that sends the finish line runs before turn.complete reports turnMs, so without it every
// short turn read as "length unknown" and was sent (2026-12-07: three lines of 20-40 s turns reached his phone after the fix).
let startedAt: number | undefined
let bareTitle = '' // the title as last read, without a status mark
// Reads overlap (the turn-start one is not awaited), and a slow older answer must not undo a newer one: each read takes a
// number when it asks, and an answer older than one already applied is dropped.
let asked = 0
let applied = 0

export const chatFacts = (): { mine: boolean; title: string; recap: string; waits: boolean; ms: number | undefined; startedAt: number | undefined } => ({ mine: owned === true || typed, title: bareTitle, recap, waits, ms: turnMs, startedAt })

// The title is read every time, never remembered: the chat's own rename and the app's auto-titler change it, and the
// stacklight plugin's mark in front of it is not part of the name.
async function read($: Dollar): Promise<void> {
  if (!has(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))) return
  const seq = ++asked
  // This hook's own tool.call handler looks at other tools only, so this call passes through it untouched.
  const r = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' }).catch(failed)
  let row: unknown
  try { row = passed(r) ? JSON.parse(textOf(r)) : undefined } catch { row = undefined }
  // a failed read is asked again next time, never remembered as "not mine"
  if (row === undefined || seq < applied) return
  applied = seq
  const title = asText(field(row, 'title') ?? '').replace(STATUS_MARKS, '').trim()
  if (title !== '') bareTitle = title
  const parent = field(row, 'parentSessionId')
  owned = typeof parent !== 'string' || parent === '' || field(row, 'pinned') === true
}

export const register: Register = (on) => {
  on('turn.start', { text: ANY }, async ($, e, next) => {
    if (inSubagent(e)) return next(e)
    waits = false
    recap = ''
    turnMs = undefined
    startedAt = await $.clock.now().catch(() => undefined)
    // Read at the start as well as at the end: a Stop that sends the chat back continues the turn with no turn.complete between.
    void read($).catch(() => undefined)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: ANY }, async (_$, e, next) => {
    if (inSubagent(e)) return next(e)
    const r = await next(e)
    if (!passed(r)) return r
    const i = fieldsOf(e)
    if (e.tool === 'mcp__ccd_turn__wrap_up') {
      recap = asText(i['recap'] ?? '').trim()
      if (asText(i['ask'] ?? '').trim() !== '' || i['blocked'] === true) waits = true
    }
    if (e.tool === 'SendUserFile' || (e.tool === 'Artifact' && (i['action'] === undefined || i['action'] === 'publish'))) waits = true
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && PAGE.test(asText(i['command'] ?? '')) && FOR_HIM.test(textOf(r)) && !dayPageOnly(textOf(r))) waits = true
    return r
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: ANY }, async (_$, e, next) => {
    if (inSubagent(e)) return next(e)
    const r = await next(e)
    // A prompt another hook dropped never reached the chat: it is no sign that he writes there.
    if (!('drop' in r) && (e.origin.kind === 'composer' || e.origin.kind === 'bridge')) typed = true
    return r
  }).catch((_$, e, next) => next(e))

  on('turn.complete', { reason: ANY }, async ($, e, next) => {
    if (has(e.agentId)) return next(e)
    // Before next: the Stop checks run under it and read these.
    turnMs = e.durationMs
    await read($)
    return next(e)
  }).catch((_$, e, next) => next(e))
}
