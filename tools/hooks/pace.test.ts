import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { MID_TURN, NEW_FILE, PLAN, PUSHED, WAIT, WAKE, isNewSourcePath, isPush, promptNote, recentFiles } from './pace.ts'
import { field, isList } from './narrow.mts'
import { promptInput } from './test-events.ts'

// The app beneath the hooks: a wakeup is scheduled, or refused.
function app(on: On, o: { refuse?: boolean; env?: Record<string, string> } = {}) {
  mock.env(on, { ...o.env })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('tool.call', (_$, e) => (e.tool === 'ScheduleWakeup' && o.refuse === true ? { deny: 'no loop' } : { result: 'Scheduled.' }))
}
const wake = (more: Record<string, unknown> = {}) => ({ tool: 'ScheduleWakeup' as const, delaySeconds: 1680, reason: 'Fallback if the 16:00 shots never arrive', prompt: 'p', ...more })
const ctx = (r: unknown): readonly unknown[] => { const c = field(r, 'context'); return isList(c) ? c : [] }

test('a scheduled wait carries the note to start what does not need the wait', async ($, on) => {
  app(on)
  expect(ctx(await $.tool.call(wake())).at(-1)).toBe(WAIT)
})

test('a stop and other tools stay quiet', async ($, on) => {
  app(on)
  expect(ctx(await $.tool.call(wake({ stop: true })))).not.toContain(WAIT)
  expect(ctx(await $.tool.call({ tool: 'Read', file_path: 'C:/x.md' }))).not.toContain(WAIT)
})

const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ content: `s${i}`, status: 'pending' as const }))
const plan = (n: number, tool: 'TodoWrite' | 'mcp__ccd_turn__update_plan' = 'mcp__ccd_turn__update_plan') => (tool === 'TodoWrite'
  ? { tool, todos: steps(n).map((s) => ({ ...s, activeForm: s.content })) }
  : { tool, items: steps(n), scope: 'first_task' })

test('the first plan of three or more steps in a prompt, in the app or the CLI, carries the shape note; a later one does not; a subagent has its own first', async ($, on) => {
  let turn = 1
  app(on)
  on('session.turns', () => ({ value: turn }))
  expect(ctx(await $.tool.call(plan(2)))).not.toContain(PLAN)
  expect(ctx(await $.tool.call(plan(5))).at(-1)).toBe(PLAN)
  expect(ctx(await $.tool.call(plan(3, 'TodoWrite')))).not.toContain(PLAN)
  const sub = { ...plan(3, 'TodoWrite'), agentId: 'a1' }
  expect(ctx(await $.tool.call(sub)).at(-1)).toBe(PLAN)
  expect(ctx(await $.tool.call(sub))).not.toContain(PLAN)
  turn = 2
  expect(ctx(await $.tool.call(plan(3, 'TodoWrite'))).at(-1)).toBe(PLAN)
})

test('a short plan, a step advance and the switch stay quiet', async ($, on) => {
  app(on)
  expect(ctx(await $.tool.call(plan(2)))).not.toContain(PLAN)
  expect(ctx(await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true }))).not.toContain(PLAN)
})

test('MAKARASTY_PACE=off drops the plan note', async ($, on) => {
  app(on, { env: { MAKARASTY_PACE: 'off' } })
  expect(ctx(await $.tool.call(plan(5)))).not.toContain(PLAN)
})

function files(on: On, existing: string[], turn: { n: number }, env: Record<string, string> = {}) {
  mock.env(on, env)
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.turns', () => ({ value: turn.n }))
  on('fs.exists', (_$, e) => ({ value: existing.includes(e.path.replaceAll('\\', '/').replace(/^[A-Za-z]:/u, '')) }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('tool.call', () => ({ result: 'ok' }))
}
const write = (file_path: string) => ({ tool: 'Write' as const, file_path, content: 'x' })

test('which paths count as new source: code yes; tests, docs, fixtures, scratch and data no', () => {
  for (const p of ['/r/src/invoices/summary.js', 'C:\\r\\frontend\\src\\components\\Pick.vue', '/r/server/api.ts', '/r/cmd/main.go']) expect(isNewSourcePath(p)).toBe(true)
  for (const p of ['/r/test/a.test.js', '/r/src/a.spec.ts', '/r/docs/x.md', '/r/tests/util.js', 'C:\\Users\\me\\AppData\\Local\\Temp\\x.js', '/r/fixtures/f.js', '/r/data.json', '/r/node_modules/a/i.js']) expect(isNewSourcePath(p)).toBe(false)
})

test('the first new source file of a prompt carries the reuse note; an edit of an existing file, a second new file and a test do not', async ($, on) => {
  const turn = { n: 1 }
  files(on, ['/r/src/orders/order.js'], turn)
  expect(ctx(await $.tool.call(write('/r/test/summary.test.js')))).not.toContain(NEW_FILE)
  expect(ctx(await $.tool.call(write('/r/src/orders/order.js')))).not.toContain(NEW_FILE)
  expect(ctx(await $.tool.call(write('/r/src/invoices/summary.js'))).at(-1)).toBe(NEW_FILE)
  expect(ctx(await $.tool.call(write('/r/src/invoices/due.js')))).not.toContain(NEW_FILE)
  turn.n = 2
  expect(ctx(await $.tool.call(write('/r/src/invoices/more.js'))).at(-1)).toBe(NEW_FILE)
})

test('the reuse note lists source files added in the last day under the same top folder, uncommitted ones first; tests, other folders and the new file itself stay out', () => {
  const log = 'frontend/src/utils/eligibility/vendorCompareResult.ts\nserver/src/services/vendorOverrideLog.ts\n\nfrontend/src/utils/cases/useEngineCheckRow.test.ts\nfrontend/docs/x.md\n'
  const status = ' M frontend/src/App.vue\n?? frontend/src/utils/cases/useEngineCheckRow.ts\n?? frontend/src/new/Thing.vue\n?? server/x.ts\n'
  expect(recentFiles('frontend/src/new/Thing.vue', log, status)).toEqual(['frontend/src/utils/cases/useEngineCheckRow.ts (uncommitted)', 'frontend/src/utils/eligibility/vendorCompareResult.ts'])
  expect(recentFiles('main.go', 'server/a.go\n', '')).toEqual(['server/a.go'])
})

test('the hook reads the repo with git and puts the list under the reuse note; a failed read leaves the note alone', async ($, on) => {
  files(on, [], { n: 1 })
  const done = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('process.run', (_$, e) => {
    const a = e.argv.join(' ')
    if (a.includes('--show-toplevel')) return done('C:/r\n')
    if (a.includes('--diff-filter=A')) return done('src/invoices/total.js\nlib/other.js\n')
    return done('?? src/invoices/summary.js\n')
  })
  const note = String(ctx(await $.tool.call(write('C:\\r\\src\\invoices\\summary.js'))).at(-1))
  expect(note.startsWith(NEW_FILE)).toBe(true)
  expect(note).toContain('\n- src/invoices/total.js')
  expect(note).not.toContain('lib/other.js')
  expect(note).not.toContain('summary.js (uncommitted)')
})

test('MAKARASTY_PACE=off drops the reuse note', async ($, on) => {
  files(on, [], { n: 1 }, { MAKARASTY_PACE: 'off' })
  expect(ctx(await $.tool.call(write('/r/src/x.js')))).not.toContain(NEW_FILE)
})

test('a refused wakeup gets no note', async ($, on) => {
  app(on, { refuse: true })
  expect(await $.tool.call(wake())).toEqual({ deny: 'no loop' })
})

test('MAKARASTY_PACE=off drops the note', async ($, on) => {
  app(on, { env: { MAKARASTY_PACE: 'off' } })
  expect(ctx(await $.tool.call(wake()))).not.toContain(WAIT)
})

test('a wake gets the no-retelling note; a mid-turn message from the person gets the walk note once per turn; a new turn gets none', () => {
  expect(promptNote({ origin: { kind: 'task-notification' } }, 'w1')).toBe(WAKE)
  expect(promptNote({ origin: { kind: 'peer' }, turnId: 't0' }, 'w1')).toBe(WAKE)
  expect(promptNote({ origin: { kind: 'composer' } }, 'w1')).toBeUndefined()
  expect(promptNote({ origin: { kind: 'composer' }, turnId: 't1' }, 'w1')).toBe(MID_TURN)
  expect(promptNote({ origin: { kind: 'bridge' }, turnId: 't1' }, 'w1')).toBeUndefined()
  expect(promptNote({ origin: { kind: 'composer' }, turnId: 't2' }, 'w1')).toBe(MID_TURN)
  expect(promptNote({ origin: { kind: 'plugin' }, turnId: 't3' }, 'w1')).toBeUndefined()
  expect(promptNote({}, 'w1')).toBeUndefined()
})

test('the prompt hook puts the wake note beside a task notice and the walk note beside a mid-turn message; a new prompt and the switch get none', async ($, on) => {
  const seen: unknown[] = []
  mock.env(on, {})
  on('session.id', () => ({ value: 's7' }))
  on('prompt.submit', (_$, e) => { seen.push(e.context ?? []); return { text: e.text } })
  await $.prompt.submit(promptInput({ text: 'task finished', origin: { kind: 'task-notification' } }))
  await $.prompt.submit(promptInput({ text: 'и ещё вот это', turnId: 't9', origin: { kind: 'composer' } }))
  await $.prompt.submit(promptInput({ text: 'новая задача', origin: { kind: 'composer' } }))
  expect(seen).toEqual([[WAKE], [MID_TURN], []])
})

test('MAKARASTY_PACE=off drops the prompt notes', async ($, on) => {
  const seen: unknown[] = []
  mock.env(on, { MAKARASTY_PACE: 'off' })
  on('session.id', () => ({ value: 's8' }))
  on('prompt.submit', (_$, e) => { seen.push(e.context ?? []); return { text: e.text } })
  await $.prompt.submit(promptInput({ text: 'task finished', origin: { kind: 'task-notification' } }))
  expect(seen).toEqual([[]])
})

test('which commands are a push', () => {
  for (const c of ['git push', 'git push origin Max', 'git -C /r push', 'cd /r && git push -u origin x', 'npm test; git push']) expect(isPush(c)).toBe(true)
  for (const c of ['git pull', 'git log --grep push', 'echo "push"', 'git commit -m "push it"', 'gitpush']) expect(isPush(c)).toBe(false)
})

test('a push that went through carries the CI note; a refused or failed push, a subagent push, another command and the switch do not', async ($, on) => {
  let deny = false, err = false
  mock.env(on, { MAKARASTY_PUSH_GUARD: 'off' }) // its own word on a push is push-guard.test's
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.turns', () => ({ value: 1 }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('tool.call', () => (deny ? { deny: 'guard' } : err ? { result: 'rejected', isError: true } : { result: 'ok' }))
  expect(ctx(await $.tool.call({ tool: 'Bash', command: 'git push' })).at(-1)).toBe(PUSHED)
  expect(ctx(await $.tool.call({ tool: 'PowerShell', command: 'git push origin Max' })).at(-1)).toBe(PUSHED)
  expect(ctx(await $.tool.call({ tool: 'Bash', command: 'git status' }))).not.toContain(PUSHED)
  const sub = { tool: 'Bash' as const, command: 'git push', agentId: 'a1' } // the envelope field a subagent's call carries
  expect(ctx(await $.tool.call(sub))).not.toContain(PUSHED)
  err = true
  expect(ctx(await $.tool.call({ tool: 'Bash', command: 'git push' }))).not.toContain(PUSHED)
  err = false; deny = true
  expect(await $.tool.call({ tool: 'Bash', command: 'git push' })).toEqual({ deny: 'guard' })
})

test('MAKARASTY_PACE=off drops the push note', async ($, on) => {
  mock.env(on, { MAKARASTY_PACE: 'off' })
  on('session.id', () => ({ value: 's1' }))
  on('tool.call', () => ({ result: 'ok' }))
  expect(ctx(await $.tool.call({ tool: 'Bash', command: 'git push' }))).not.toContain(PUSHED)
})
