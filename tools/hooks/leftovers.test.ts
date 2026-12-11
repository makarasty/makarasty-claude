import { expect, mock, test } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'
import { message, refusal, resolve, worktreePath } from './leftovers.ts'
import { mcpCall } from './test-events.ts'

const BASH = (id: string) => `Command running in background with ID: ${id}. Output is being written to: C:\\x\\${id}.output`
const task = (type: string, status = 'running', id = 'b1', command = 'npm run dev') => ({ id, type, status, description: command, command })

// exists: the paths the fake disk holds; messages: what the transcript holds.
function world(on: On, o: { env?: Record<string, string>; exists?: Set<string>; messages?: () => SessionMessage[] } = {}) {
  const exists = o.exists ?? new Set<string>()
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  mock.clock(on, { now: 1_000_000 })
  on('tool.call', (_$, e) => ({ result: e.tool === 'Bash' && 'run_in_background' in e ? BASH('b7k2') : 'ok' }))
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:\\work\\app' }))
  on('session.root', () => ({ value: 'C:\\work\\app' }))
  on('fs.exists', (_$, e) => ({ value: exists.has(e.path.replaceAll('\\', '/')) }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('session.messages', () => ({ value: o.messages?.() ?? [] }))
  on('classic.Stop', () => ({}))
  return exists
}
const bash = (command: string, extra: Record<string, unknown> = {}) => ({ tool: 'Bash' as const, command, ...extra })
const wrap = () => mcpCall('mcp__ccd_turn__wrap_up', { recap: 'Done.' })
const denied = (r: unknown): string => (typeof r === 'object' && r !== null && 'deny' in r && typeof r.deny === 'string' ? r.deny : '')

test('a worktree made in the temp folder: wrap_up is refused once with its path, the second call passes', async ($, on) => {
  const exists = world(on)
  expect(denied(await $.tool.call(bash('git worktree add -b feat tmp/wt1 HEAD')))).toBe('')
  exists.add('C:/work/app/tmp/wt1')
  const first = denied(await $.tool.call(wrap()))
  expect(first).toContain('C:/work/app/tmp/wt1')
  expect(first).toContain('git worktree remove')
  expect(first).toContain('/makarasty-tools:prune')
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('a worktree that is gone by wrap_up is not listed', async ($, on) => {
  world(on)
  await $.tool.call(bash('git -C /c/work/app worktree add /c/work/app/.tmp/wt2'))
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('nothing started: wrap_up passes', async ($, on) => {
  world(on)
  await $.tool.call(bash('npm test'))
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('a background subagent alone does not count; a running shell task is listed with its id and command', async ($, on) => {
  world(on)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('subagent', 'running', 'a1', 'Research')] })
  expect(denied(await $.tool.call(wrap()))).toBe('')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('subagent', 'running', 'a1'), task('shell'), task('shell', 'completed', 'b0', 'old')] })
  const text = denied(await $.tool.call(wrap()))
  expect(text).toContain('b1: npm run dev')
  expect(text).not.toContain('old')
  expect(text).not.toContain('a1')
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('a background command started this turn is listed until TaskStop or its end notice', async ($, on) => {
  let notice = false
  world(on, { messages: () => (notice ? [{ role: 'user', toolUses: [], text: '<task-notification>\n<task-id>b7k2</task-id>\n<status>completed</status>\n</task-notification>' }] : []) })
  await $.tool.call(bash('npm run dev', { run_in_background: true }))
  expect(denied(await $.tool.call(wrap()))).toContain('b7k2: npm run dev')
  notice = true
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('TaskStop clears a started command; the next Stop list replaces the tracked ones', async ($, on) => {
  world(on)
  await $.tool.call(bash('node server.js', { run_in_background: true }))
  await $.tool.call({ tool: 'TaskStop', task_id: 'b7k2' })
  expect(denied(await $.tool.call(wrap()))).toBe('')
  await $.tool.call(bash('node server.js', { run_in_background: true }))
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('a file written in the project temp folder is listed while it exists; a file elsewhere is not', async ($, on) => {
  const exists = world(on)
  await $.tool.call({ tool: 'Write', file_path: 'C:\\work\\app\\tmp\\patients.json', content: '{}' })
  await $.tool.call({ tool: 'Write', file_path: 'C:\\work\\app\\notes.md', content: '' })
  exists.add('C:/work/app/tmp/patients.json')
  exists.add('C:/work/app/notes.md')
  const text = denied(await $.tool.call(wrap()))
  expect(text).toContain('C:/work/app/tmp/patients.json')
  expect(text).not.toContain('notes.md')
})

test('a changed set is told again; the same set is not', async ($, on) => {
  world(on)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('shell')] })
  expect(denied(await $.tool.call(wrap()))).not.toBe('')
  expect(denied(await $.tool.call(wrap()))).toBe('')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('shell'), task('shell', 'running', 'b2', 'vite')] })
  expect(denied(await $.tool.call(wrap()))).toContain('b2: vite')
})

test('a worktree outside the project temp folder is refused with where to put it; .claude/worktrees and tmp pass', async ($, on) => {
  world(on)
  for (const line of ['git worktree add C:\\wt1 HEAD', 'git worktree add -b x /c/wtmerge', 'git worktree add ../app-copy', 'git worktree add copy', 'git -C C:/work/app worktree add /d/wt3 main']) {
    expect(denied(await $.tool.call(bash(line)))).toContain('outside the project')
  }
  for (const line of ['git worktree add tmp/a', 'git worktree add C:/work/app/temp/b HEAD', 'git worktree add .claude/worktrees/c', 'git worktree list', 'git worktree add $WT HEAD']) {
    expect(denied(await $.tool.call(bash(line)))).toBe('')
  }
})

test('a quoted path with a space inside the temp folder is allowed, one outside is refused', async ($, on) => {
  world(on)
  expect(denied(await $.tool.call(bash('git worktree add "C:/work/app/tmp/wt a" HEAD')))).toBe('')
  expect(denied(await $.tool.call(bash('git worktree add "C:/My Proj/wt a" HEAD')))).toContain('outside the project')
})

test('MAKARASTY_LEFTOVERS=off drops the refusal of a path and the list at wrap_up', async ($, on) => {
  world(on, { env: { MAKARASTY_LEFTOVERS: 'off' } })
  expect(denied(await $.tool.call(bash('git worktree add C:/wt1')))).toBe('')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('shell')] })
  expect(denied(await $.tool.call(wrap()))).toBe('')
})

test('the path readers: the add path past flags, relative against a base, a variable left alone', () => {
  expect(worktreePath('worktree add -b feat --detach C:/x/wt HEAD')).toBe('C:/x/wt')
  expect(worktreePath('worktree add -- tmp/a')).toBe('tmp/a')
  expect(worktreePath('worktree list')).toBeUndefined()
  expect(worktreePath('worktree add "C:/My\u0002Proj/tmp/wt-a" HEAD')).toBe('"C:/My Proj/tmp/wt-a"')
  expect(resolve('C:\\work\\app', '..\\x\\.\\y')).toBe('C:/work/x/y')
  expect(resolve('C:/work/app', '/c/wt1')).toBe('c:/wt1')
  expect(resolve('C:/work/app', '$HOME/wt')).toBeUndefined()
  expect(refusal('c:/wt1', 'C:/work/app')).toContain('C:/work/app/tmp/')
  expect(message([], [], ['a'])).toContain('This list comes once')
})
