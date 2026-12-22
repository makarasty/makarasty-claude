import type { EngineInterface, Register } from 'claude-code'
import { asText, field, isList } from './narrow.mts'
import { gitSubs } from './git-guard.ts'

// Cleaning up after itself: the owner asked "каждый раз напоминать агенту почистить за собой" in about nine chats by
// hand (2026-12-11), while the same rule had stood as text in gates.ts `habits` since 2026-12-07 and held nothing.
// The end-of-turn box (wrap_up) is refused once per distinct leftover set, listing what this chat started and left:
// background shell commands still running, repository copies (git worktrees) it created that still exist, and files it
// wrote in the project's temp folder that still exist. A second call passes: it asks for a clean-up or a reason, it never
// traps a turn. A chat with no such box is asked at its Stop by turn-end.ts, when the answer claims done and does not say it
// waits for its own run.
// Repository copies are also refused anywhere but the project's temp folder (or .claude/worktrees/): `C:\wt*` copies
// piled up in 8+ chats and one clean-up on 2026-12-09 freed about 9 GB. The path-length limit is no reason for them:
// nothing in the repo's history says a chat needed a short path (the only drive-root trees on record, C:/wtRM01..05 of
// 2026-10-05, were a coordinator's own setup, CHANGELOG 1.18). Until 2026-12-11 git-guard's text said `add -A` is not guarded in a
// `C:\wt*` tree, which may have taught chats the path (a guess, not confirmed; it now names tmp/wt-<name> and still
// recognises the old trees); the 260-character limit does bite deep trees,
// but only at delete time (prune's binFrom), and a path under tmp/ is short enough for that.
// MAKARASTY_LEFTOVERS=off drops both.

const SHELLS = /^(Bash|PowerShell)$/u
const WRITES = /^(Write|Edit|MultiEdit|NotebookEdit)$/u
const TOOLS = /^(Bash|PowerShell|TaskStop|KillShell|Write|Edit|MultiEdit|NotebookEdit|mcp__ccd_turn__wrap_up)$/u
const TEMP_DIRS = ['tmp', 'temp', '.tmp']
const LIST_MAX = 8

type Held = { id: string; what: string }

const slash = (p: string): string => p.replace(/\\/gu, '/').replace(/^\/([a-z])(?=\/|$)/iu, '$1:')
// The absolute form of a path, or undefined when a variable, `~` or a wildcard stands in it (the shell decides it, not us).
export function resolve(base: string, p: string): string | undefined {
  const s = slash(p.trim().replace(/^['"]|['"]$/gu, ''))
  if (s === '' || /[$%`~*]/u.test(s)) return undefined
  const joined = /^([a-z]:)?\//iu.test(s) || /^[a-z]:/iu.test(s) ? s : `${slash(base)}/${s}`
  const out: string[] = []
  for (const seg of joined.split('/')) {
    if (seg === '' && out.length === 0) out.push('')
    else if (seg === '' || seg === '.') continue
    else if (seg === '..') { if (out.length > 1) out.pop() }
    else out.push(seg)
  }
  return out.join('/')
}
// Inside the project's temp folder (tmp, temp or .tmp directly under the project root) or a host-made worktree folder.
export const inTemp = (root: string, abs: string): boolean => {
  const r = root.toLowerCase(), n = abs.toLowerCase()
  return TEMP_DIRS.some((d) => n.startsWith(`${r}/${d}/`))
}
const inWorktrees = (abs: string): boolean => abs.toLowerCase().includes('/.claude/worktrees/')

// The lexer stands \u0002 for a space inside a quoted word, so the path is one word again here.
const unmark = (x: string | undefined): string | undefined => x?.split('\u0002').join(' ')
// The path a `git worktree add` line makes, from the subcommand text gitSubs gives (`worktree add -b x <path> HEAD`).
export function worktreePath(sub: string): string | undefined {
  const w = sub.trim().split(/\s+/u)
  if (w[0] !== 'worktree' || w[1] !== 'add') return undefined
  for (let i = 2; i < w.length; i++) {
    const x = w[i] ?? ''
    if (x === '--') return unmark(w[i + 1])
    if (/^(-b|-B|--reason)$/u.test(x)) i++
    else if (!x.startsWith('-')) return unmark(x)
  }
  return undefined
}
// `git -C <dir> worktree add`: the folder a relative path is read from.
const CDIR = /\s-C\s+(?:"([^"]+)"|'([^']+)'|(\S+))[^|;&\n]*\bworktree\s+add\b/u
const cDir = (command: string): string | undefined => { const m = CDIR.exec(command); return m?.[1] ?? m?.[2] ?? m?.[3] }

export const refusal = (path: string, root: string): string =>
  `Not created: ${path} is outside the project's temp folder. Repository copies (git worktrees) go only under ${root}/tmp/wt-<name> ` +
  `(or temp/ or .tmp/ in place of tmp/; git-ignored; add the folder to .gitignore first) or under .claude/worktrees/, never at a drive root ` +
  'or beside the project: copies at C:\\wt* piled up in 8+ chats and one clean-up freed 9 GB. Run it again with a path there, and remove ' +
  'the copy before the final report. MAKARASTY_LEFTOVERS=off turns this off.'

const ENDED = /<task-id>(\w+)<\/task-id>[\s\S]{0,400}?<status>(?:completed|failed|killed|stopped)<\/status>/gu
const TASK_ID = /with ID:\s*(\w+)/u
const shown = (items: string[]): string => items.slice(0, LIST_MAX).map((x) => `\n- ${x}`).join('') + (items.length > LIST_MAX ? `\n- and ${items.length - LIST_MAX} more` : '')

export function message(shells: Held[], trees: string[], files: string[]): string {
  const parts = [
    'Not wrapped up: this chat left things behind. Clean up what no next step needs, or say in the final answer why each one stays ' +
    '(a next step needs it, or the report links to it), then call wrap_up again. This list comes once.',
  ]
  if (shells.length) parts.push(`Background commands still running (stop each with TaskStop and its id):${shown(shells.map((s) => `${s.id}: ${s.what.slice(0, 120)}`))}`)
  if (trees.length) {
    parts.push(`Repository copies (git worktrees) you made that still exist:${shown(trees)}\n` +
      'Never remove one with `git worktree remove` (it follows the node_modules junction and empties the main checkout; the git-guard refuses it): ' +
      'use /makarasty-tools:prune (it unlinks the junctions and sends the copy to the Recycle Bin), or `fleet.sh clean` for a fleet run. Work on a branch there is committed or pushed first.')
  }
  if (files.length) parts.push(`Your files in the project's temp folder:${shown(files)}\nDelete your own; scratch files may hold real data.`)
  return parts.join('\n')
}

let shells = new Map<string, string>()
let trees = new Map<string, string>()
let files = new Set<string>()
let told = ''

// The refusal for what is still there, once per distinct set.
export async function leftBehind($: Pick<EngineInterface, 'env' | 'fs' | 'session'>): Promise<string | undefined> {
  if ((await $.env.get('MAKARASTY_LEFTOVERS')) === 'off') return undefined
  const seen = await $.session.messages().catch(() => [])
  const ended = new Set<string>()
  for (const m of isList(seen) ? seen : []) for (const hit of asText(field(m, 'text')).matchAll(ENDED)) ended.add(hit[1] ?? '')
  const running = [...shells].filter(([id]) => !ended.has(id)).map(([id, what]): Held => ({ id, what }))
  const alive: string[] = []
  for (const t of [...trees.values()].slice(0, 20)) if (await $.fs.exists(t)) alive.push(t)
  const kept: string[] = []
  for (const f of [...files].slice(0, 40)) if (await $.fs.exists(f)) kept.push(f)
  if (!running.length && !alive.length && !kept.length) return undefined
  const key = [...running.map((x) => x.id), ...alive, ...kept].sort().join('|')
  if (key === told) return undefined
  told = key
  return message(running, alive, kept)
}

export const register: Register = (on) => {
  shells = new Map()
  trees = new Map()
  files = new Set()
  told = ''

  // The engine's list at a turn's end is the truth for shells; what starts after it is added below.
  on('classic.Stop', { stop_hook_active: [true, false] }, async (_$, e, next) => {
    const tasks = field(e, 'background_tasks')
    if (isList(tasks)) {
      shells = new Map()
      for (const t of tasks) {
        if (/^shell$/iu.test(asText(field(t, 'type'))) && /^(running|pending)$/iu.test(asText(field(t, 'status')))) shells.set(asText(field(t, 'id')), asText(field(t, 'command') ?? field(t, 'description')))
      }
    }
    return next(e)
  }).catch((_$, e, next) => next(e))

  // One handler for every tool this reads, not one per tool: each registered tool.call hook adds engine ticks to every call of the
  // chat, and the title hook's tests (a 300-tick settle) failed on 2026-12-11 once the plugin held a few more of them.
  on('tool.call', { tool: TOOLS }, async ($, e, next) => {
    if (e.tool === 'mcp__ccd_turn__wrap_up') {
      const deny = await leftBehind($)
      return deny === undefined ? next(e) : { deny }
    }
    if (WRITES.test(e.tool)) {
      const r = await next(e)
      if ('deny' in r) return r
      const root = await $.session.root().catch(() => undefined)
      const p = asText(field(e, 'file_path') ?? field(e, 'notebook_path'))
      const abs = root === undefined || p === '' ? undefined : resolve(root, p)
      if (root !== undefined && abs !== undefined && inTemp(slash(root), abs)) files.add(abs)
      return r
    }
    if (!SHELLS.test(e.tool)) {
      const r = await next(e)
      if (!('deny' in r)) shells.delete(asText(field(e, 'task_id') ?? field(e, 'shell_id')))
      return r
    }
    const command = asText(field(e, 'command'))
    const off = (await $.env.get('MAKARASTY_LEFTOVERS')) === 'off'
    const subagent = asText(field(e, 'agentId')) !== ''
    let made: string | undefined
    if (!off && /worktree/u.test(command)) {
      const root = await $.session.root().catch(() => undefined)
      const cwd = await $.session.cwd().catch(() => root)
      if (root !== undefined && cwd !== undefined) {
        for (const { sub } of gitSubs(command, e.tool)) {
          const raw = worktreePath(sub)
          const abs = raw === undefined ? undefined : resolve(cDir(command) ?? cwd, raw)
          if (abs === undefined) continue
          if (!inTemp(slash(root), abs) && !inWorktrees(abs)) return { deny: refusal(abs, slash(root)) }
          made = abs
        }
      }
    }
    const r = await next(e)
    if ('deny' in r) return r
    if (made !== undefined) trees.set(made.toLowerCase(), made)
    if (field(e, 'run_in_background') === true && !subagent) {
      const id = TASK_ID.exec(asText(field(r, 'result')))?.[1] ?? `bg${shells.size + 1}`
      shells.set(id, command)
    }
    return r
  }).catch((_$, e, next) => next(e))
}
