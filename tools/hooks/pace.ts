import type { EngineInterface, Register } from 'claude-code'
import { must, asText, field, isList } from './narrow.mts'

// The owner, 2026-11-24: a coordinator held the push and the report of three finished items behind a fourth item's
// 16:00 shots, scheduled three wakeups in that time, and started both only after «Предлагаю параллельно что-то
// делать». The parallel line reaches a chat once, at its start; a wait is where it was lost, so the note rides on the
// wait itself (context on the result, nothing denied) [M89].
export const WAIT =
  'Before this wait: list the open steps that do not need what you are waiting for (a finished piece\'s commit, push, ' +
  'report or review; the next independent piece) and start them now, in one message, before ending the turn. A piece ' +
  'that is done moves on alone; it never waits for the slowest one.'

// 2026-11-25: a chat that had the parallel line wrote five items as one serial plan, did them alone for six minutes
// («так как браузер один») and wrote the two briefs in 40 s once the owner asked; no chat wrote the shape line [M90].
// The plan is where the shape is chosen, so the note rides on the first plan of three or more steps in a
// prompt: on every corrected list it said "before its first step" to work already under way (3.9 notes a session, M123).
export const PLAN =
  'Shape this plan now, before its first step: steps that need nothing from each other and not the one browser, test ' +
  'run or file another step holds go to subagents, all launched in one message, while you do the step that needs the ' +
  'shared thing. A shared browser, test run or another chat orders only the steps that use it, never the rest. Say the ' +
  'shape in one line: which steps run where. A step that names several items (03/07/09) is that many pieces. For code: ' +
  'each brief names the existing helpers or components the change reuses (found by a read, with file:line), what the ' +
  'code must guarantee, and the test that proves it; a new module or interface: the coder writes its design in a few ' +
  'lines first, then builds it.'
export const PLAN_MIN = 3

// 2026-11-25: the owner's structure complaints were duplicates of what the code already had («дублирование селекта ...
// он есть и у пульса», «кнопка ... сразу видно, что она не наша»), and only about 5 of 22 coder briefs named what to
// reuse [M92]. A new source file is where a duplicate starts, so the note rides on its creation, once per prompt.
export const NEW_FILE =
  'A new source file: before filling it out, find what this codebase already has for the same job (Grep the ' +
  'neighbours for the helper, component or pattern: formatting, validation, data access, UI controls) and reuse or ' +
  'extend it; write new code only for what nothing covers, and name the pieces you reused in the final report, not in chat between steps.'
// 2026-12-07: wake turns retold each subagent's report (2 992 text-only messages in 7 days), while a failure in a
// hand-back still has to reach the person at once [M99] [M100]. The note rides on the wake itself.
export const WAKE =
  'A background task or agent just reported. If work remains, go to the next step and write nothing about the report; only a ' +
  'failure that needs the person now gets a line. The turn that finishes the work gives the full final answer. If the final ' +
  'answer is already out, write only what this changes in it, or a word or two when nothing does.'

// 2026-12-07: 24 % of what the person asked for mid-turn was not done by the turn's end; updating the plan list did not
// change it [M100]. The note rides on the message itself, once per turn.
export const MID_TURN =
  'The person wrote while you work. If it asks for something to be done or answered, it joins this task: before the final ' +
  'answer say it is done (with its check) or open (why, next step). A go, a code, thanks or a lone screenshot is not walked; ' +
  'in hold mode the hold list is the walk. A message that changes the whole job gets one line on what happens to the original request.'

const midNoted = new Map<string, string>()
// The note for a prompt that reaches a session: a wake (a task notice or another session's hand-back) or the person's
// message delivered into a running turn. Undefined for a prompt that starts a turn of its own.
export const promptNote = (e: { origin?: { kind: string } | undefined; turnId?: string | undefined }, sid: string): string | undefined => {
  const kind = e.origin?.kind
  if (kind === 'task-notification' || kind === 'peer') return WAKE
  if ((kind === 'composer' || kind === 'bridge') && e.turnId !== undefined) {
    if (midNoted.get(sid) === e.turnId) return undefined
    midNoted.set(sid, e.turnId)
    if (midNoted.size > 50) midNoted.delete(must(midNoted.keys().next().value))
    return MID_TURN
  }
  return undefined
}

// 2026-12-07: a push reported done while CI was red (11-25), and a chat sat 78 minutes re-running a macOS runner that was
// never acquired; the main repo has no CI at all [M100]. The note rides on a push that went through.
export const PUSHED =
  'After this push: if the repo has CI for it (`gh run list -L 3` shows a run for this commit), run `gh run watch <id> ' +
  '--exit-status` in the background with a kill-after limit and act on its notice, never a polling loop. A red run: ' +
  'fix it in this task, also when a commit of another chat made it red (say which chat). A runner or network failure: one rerun, then one line. No run: write «CI нет» and move on.'
export const isPush = (cmd: string): boolean => /(?:^|[;&|]\s*|\s)git(?:\s+-C\s+\S+)?\s+push\b/u.test(cmd)

const SOURCE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|java|kt|swift|cs|rb|php)$/iu
const NOT_SOURCE = /(?:^|[\\/])(?:tests?|__tests__|spec|docs?|scratchpad|node_modules|dist|build|\.claude|fixtures?)(?:[\\/]|$)|\.(?:test|spec)\.[a-z]+$|[\\/](?:Temp|tmp)[\\/]/iu
export const isNewSourcePath = (p: string): boolean => SOURCE.test(p) && !NOT_SOURCE.test(p)
const noted = new Map<string, number>()
const planNoted = new Map<string, number>()

// 2026-12-07: a neighbour chat's helper built an hour earlier is invisible to the reuse note (one cross-chat duplicate in
// 30 days, caught by chance; 26 source files added in LifeLines in one day, `git log --diff-filter=A` 0.6 s,
// .cache/research-2026-12-07/I-coordination.md). The note lists the source files added in the last day, committed or not,
// under the same top folder as the new file.
export const RECENT_MAX = 15
export function recentFiles(rel: string, log: string, status: string): string[] {
  const top = rel.includes('/') ? rel.slice(0, rel.indexOf('/') + 1) : ''
  const untracked = status.split(/\r?\n/u).filter((l) => l.startsWith('?? ')).map((l) => l.slice(3).replace(/^"|"$/gu, ''))
  const seen = new Set<string>([rel.toLowerCase()])
  const out: string[] = []
  for (const [p, tag] of [...untracked.map((u) => [u, ' (uncommitted)'] as const), ...log.split(/\r?\n/u).map((l) => [l.trim(), ''] as const)]) {
    if (p === '' || !p.startsWith(top) || !isNewSourcePath(`/${p}`) || seen.has(p.toLowerCase())) continue
    seen.add(p.toLowerCase())
    out.push(`${p}${tag}`)
  }
  return out
}
type Git = Pick<EngineInterface, 'process'>
async function recentNote($: Git, path: string): Promise<string> {
  const file = path.replaceAll('\\', '/'), dir = file.slice(0, file.lastIndexOf('/'))
  const git = async (cwd: string, ...args: string[]): Promise<string> => {
    const r = await $.process.run(['git', '-C', cwd, '-c', 'core.quotePath=false', ...args], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
    return r?.exitCode === 0 ? r.stdout : ''
  }
  const root = (await git(dir, 'rev-parse', '--show-toplevel')).trim().replaceAll('\\', '/')
  if (root === '' || !file.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return ''
  const [log, status] = await Promise.all([git(root, 'log', '--since=24.hours', '--diff-filter=A', '--name-only', '--format='), git(root, 'status', '--porcelain', '--untracked-files=all')])
  const list = recentFiles(file.slice(root.length + 1), log, status)
  if (!list.length) return ''
  return `\nSource files added to this repo in the last 24 h${list.length > RECENT_MAX ? ` (${RECENT_MAX} of ${list.length})` : ''}, maybe by another chat; open the ones that sound like this job before writing your own:\n` +
    list.slice(0, RECENT_MAX).map((p) => `- ${p}`).join('\n')
}

export const register: Register = on => {
  on('tool.call', { tool: /^(mcp__ccd_turn__update_plan|TodoWrite)$/u }, async ($, e, next) => {
    const ran = await next(e)
    const planned = field(e, 'items') ?? field(e, 'todos')
    const n = isList(planned) ? planned.length : 0
    if (ran.deny !== undefined || n < PLAN_MIN || (await $.env.get('MAKARASTY_PACE')) === 'off') return ran
    const id = `${await $.session.id().catch(() => '')}|${e.agentId ?? ''}`, turn = await $.session.turns().catch(() => -1)
    if (planNoted.get(id) === turn) return ran
    planNoted.set(id, turn)
    if (planNoted.size > 50) planNoted.delete(must(planNoted.keys().next().value))
    return { ...ran, context: [...(ran.context ?? []), PLAN] }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const path = asText(field(e, 'file_path'))
    const fresh = isNewSourcePath(path) && !(await $.fs.exists(path).catch(() => true))
    const ran = await next(e)
    if (!fresh || ran.deny !== undefined || ran.isError || (await $.env.get('MAKARASTY_PACE')) === 'off') return ran
    const sid = await $.session.id().catch(() => ''), turn = await $.session.turns().catch(() => -1)
    if (noted.get(sid) === turn) return ran
    noted.set(sid, turn)
    if (noted.size > 50) noted.delete(must(noted.keys().next().value))
    return { ...ran, context: [...(ran.context ?? []), NEW_FILE + (await recentNote($, path).catch(() => ''))] }
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: /[\s\S]*/u }, async ($, e, next) => {
    const note = promptNote(e, await $.session.id().catch(() => ''))
    if (note === undefined || (await $.env.get('MAKARASTY_PACE')) === 'off') return next(e)
    return next({ ...e, context: [...(e.context ?? []), note] })
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^(Bash|PowerShell)$/u }, async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId !== undefined || ran.deny !== undefined || ran.isError || !isPush(asText(field(e, 'command')))) return ran
    if ((await $.env.get('MAKARASTY_PACE')) === 'off') return ran
    return { ...ran, context: [...(ran.context ?? []), PUSHED] }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'ScheduleWakeup' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || field(e, 'stop') === true || (await $.env.get('MAKARASTY_PACE')) === 'off') return ran
    return { ...ran, context: [...(ran.context ?? []), WAIT] }
  }).catch((_$, e, next) => next(e))
}
