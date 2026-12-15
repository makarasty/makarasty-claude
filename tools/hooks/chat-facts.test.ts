import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { promptInput, turnInput, parsed } from './test-events.ts'
import { asText, fieldsOf } from './narrow.mts'

// The facts the phone's finish line reads (gates.ts at the Stop) are seen through the payload it hands notify.mts.
const settle = async (): Promise<void> => { for (let i = 0; i < 3000; i++) await Promise.resolve() }

// The desktop app beneath the hooks: get_session answers like the app; the Stop is raised by the test after the turn ends.
function app(on: On, o: { title?: string; parent?: string; pinned?: boolean; failGets?: number; out?: string; env?: Record<string, string>; replies?: { title: string; hold?: Promise<void> }[]; drop?: boolean } = {}) {
  let failGets = o.failGets ?? 0
  const sent: Record<string, unknown>[] = []
  mock.env(on, { CLAUDE_CODE_HOST_SESSION_ID: 'local_me', CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 'me' }))
  on('session.cwd', () => ({ value: 'C:\\work' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.stat', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('process.run', (_$, e) => {
    sent.push(parsed(e.init?.stdin ?? '{}'))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', async (_$, e) => {
    const c = fieldsOf(e)
    if (c['tool'] === 'mcp__ccd_session_mgmt__get_session') {
      if (failGets > 0) { failGets--; return { deny: 'the app is busy' } }
      const reply = o.replies?.shift()
      if (reply?.hold !== undefined) await reply.hold
      return { result: JSON.stringify({ sessionId: 'local_me', title: reply?.title ?? o.title ?? 'Rules: x', pinned: o.pinned === true, ...(o.parent === undefined ? {} : { parentSessionId: o.parent, detached: true }) }) }
    }
    return { result: o.out ?? 'ok' }
  })
  on('prompt.submit', (_$, e) => (o.drop === true ? { drop: 'another hook' } : { text: e.text }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('classic.Stop', () => ({}))
  on('classic.SessionStart', () => ({}))
  return { lines: () => sent.filter((p) => p['chat_title'] !== undefined) }
}

// One turn: start, the tool calls, end; the finish lines sent so far.
async function turn($: Engine, text: string, calls: Parameters<Engine['tool']['call']>[0][] = [], turnId = 't1') {
  await $.turn.start({ text, turnId })
  for (const c of calls) await $.tool.call(c)
  await $.turn.complete(turnInput('Готово.', { turnId, durationMs: 45_000 }))
  await $.classic.Stop({ session_id: 's1', stop_hook_active: false })
  await settle()
}

test('his own chat sends a finish line with its title and the turn length; a hub-started chat sends none until he writes', async ($, on) => {
  const a = app(on, { parent: 'local_hub' })
  await turn($, 'сделай')
  expect(a.lines()).toEqual([])
  await $.prompt.submit(promptInput({ text: 'продолжай', origin: { kind: 'composer' } }))
  await turn($, 'продолжай', [], 't2')
  expect(a.lines().map((p) => [p['chat_title'], p['turn_ms']])).toEqual([['Rules: x', 45_000]])
})

test('a chat with no parent is his', async ($, on) => {
  const own = app(on)
  await turn($, 'сделай')
  expect(own.lines()).toHaveLength(1)
})

test('a relaunched chat he pinned is his', async ($, on) => {
  const a = app(on, { parent: 'local_old', pinned: true })
  await turn($, 'продолжай')
  expect(a.lines()).toHaveLength(1)
})

test('a read that failed is asked again at the next turn, never remembered as not his', async ($, on) => {
  const a = app(on, { failGets: 2 })
  await turn($, 'сделай')
  expect(a.lines()).toEqual([])
  await turn($, 'ещё', [], 't2')
  expect(a.lines()).toHaveLength(1)
})

test("the title is the chat's own name, without the status mark in front of it", async ($, on) => {
  const a = app(on, { title: '🟡 🔵 Rules: x' })
  await turn($, 'сделай')
  expect(a.lines().map((p) => p['chat_title'])).toEqual(['Rules: x'])
})

test('outside the desktop app there is no title and no line', async ($, on) => {
  const a = app(on, { env: { CLAUDE_CODE_HOST_SESSION_ID: '' } })
  await turn($, 'сделай')
  expect(a.lines()).toEqual([])
})

test('what the chat did is the wrap_up recap of this turn, and the next turn starts with none', async ($, on) => {
  const a = app(on)
  await turn($, 'сделай', [{ tool: 'mcp__ccd_turn__wrap_up', recap: 'Страница готова, ничего не закоммичено.' }])
  await turn($, 'ещё', [], 't2')
  expect(a.lines().map((p) => p['recap'])).toEqual(['Страница готова, ничего не закоммичено.', ''])
})

test('a wrap_up ask, a sent file and a published artifact wait on him; a plain wrap_up and a draft do not', async ($, on) => {
  const a = app(on)
  await turn($, 'один', [{ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Какой вариант оставить?', actions: [{ label: 'Первый' }] }], 't1')
  await turn($, 'два', [{ tool: 'SendUserFile', files: ['page.html'], status: 'normal' }], 't2')
  await turn($, 'три', [{ tool: 'Artifact', action: 'publish' }], 't3')
  await turn($, 'четыре', [{ tool: 'mcp__ccd_turn__wrap_up', recap: 'r' }], 't4')
  await turn($, 'пять', [{ tool: 'Artifact', action: 'read' }], 't5')
  expect(a.lines().map((p) => p['waits'])).toEqual(['1', '1', '1', undefined, undefined])
})

test('a report page built on the Desktop waits on him', async ($, on) => {
  const build = 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Выбор.html"'
  const desk = app(on, { out: 'wrote C:\\Users\\me\\Desktop\\❓ Выбор.html (40 words, about 1 min to read)' })
  await turn($, 'дай выбор', [{ tool: 'PowerShell', command: build }])
  expect(desk.lines().map((p) => p['waits'])).toEqual(['1'])
})

test('a page built outside the Desktop is no page for him', async ($, on) => {
  const a = app(on, { out: 'wrote C:\\work\\scratch\\Выбор.html (40 words, about 1 min to read)' })
  await turn($, 'проверь', [{ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/work/scratch/Выбор.html"' }])
  expect(a.lines().map((p) => p['waits'])).toEqual([undefined])
})

test('a build that wrote only the day page of finished work waits on nobody', async ($, on) => {
  const day = 'wrote C:\\Users\\me\\Desktop\\✅ Сделано — 2026-12-15.html (40 words, about 1 min to read)'
  const a = app(on, { out: day })
  await turn($, 'итог', [{ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Итог.html"' }])
  expect(a.lines().map((p) => p['waits'])).toEqual([undefined])
})

test('a day page build that also wrote a ❓ page waits on him', async ($, on) => {
  const day = 'wrote C:\\Users\\me\\Desktop\\✅ Сделано — 2026-12-15.html (40 words, about 1 min to read)'
  const b = app(on, { out: `${day}\nwrote C:\\Users\\me\\Desktop\\❓ Выбор.html (40 words)` })
  await turn($, 'выбор', [{ tool: 'PowerShell', command: 'node "C:/x/tools/skills/report/report.mts" r.md "C:/Users/me/Desktop/Выбор.html"' }])
  expect(b.lines().map((p) => p['waits'])).toEqual(['1'])
})

test('a command that only carries the words of a page build (a heredoc writing a test) is no page', async ($, on) => {
  const a = app(on, { out: 'ok' })
  await turn($, 'допиши тест', [{ tool: 'Bash', command: "python - <<'PY'\ns += 'node \"C:/x/tools/skills/report/report.mts\" r.md \"C:/Users/me/Desktop/Итог.html\"'\nPY" }])
  expect(a.lines().map((p) => p['waits'])).toEqual([undefined])
})

test("a subagent's turn and tool calls leave this chat's facts alone", async ($, on) => {
  const a = app(on)
  await $.turn.start({ text: 'сделай', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'главный', ask: 'Вопрос?', actions: [{ label: 'Да' }] })
  await $.turn.complete(turnInput('агент закончил', { turnId: 't2', agentId: 'a1', durationMs: 1 }))
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'чужой', agentId: 'a1' })
  await $.turn.complete(turnInput('Готово.', { turnId: 't1', durationMs: 45_000 }))
  await $.classic.Stop({ session_id: 's1', stop_hook_active: false })
  await settle()
  expect(a.lines().map((p) => [p['recap'], p['waits'], p['turn_ms']])).toEqual([['главный', '1', 45_000]])
  expect(asText(a.lines()[0]?.['chat_title'])).toBe('Rules: x')
})

test('a slow older title read never undoes a newer one', async ($, on) => {
  let release = (): void => undefined
  const hold = new Promise<void>((r) => { release = r })
  const a = app(on, { replies: [{ title: 'Old', hold }, { title: 'New' }] })
  await $.turn.start({ text: 'сделай', turnId: 't1' }) // its read waits on the app
  await $.turn.complete(turnInput('Готово.', { turnId: 't1', durationMs: 45_000 })) // reads New
  release()
  await settle()
  await $.classic.Stop({ session_id: 's1', stop_hook_active: false })
  await settle()
  expect(a.lines().map((p) => p['chat_title'])).toEqual(['New'])
})

test('a hub-started chat he pins later becomes his, and one he unpins stops being his', async ($, on) => {
  const o = { parent: 'local_hub', pinned: false }
  const a = app(on, o)
  await turn($, 'сделай')
  expect(a.lines()).toEqual([])
  o.pinned = true
  await turn($, 'ещё', [], 't2')
  expect(a.lines()).toHaveLength(1)
  o.pinned = false
  await turn($, 'и ещё', [], 't3')
  expect(a.lines()).toHaveLength(1)
})

test('a composer prompt another hook dropped does not make a hub-started chat his', async ($, on) => {
  const a = app(on, { parent: 'local_hub', drop: true })
  await $.prompt.submit(promptInput({ text: 'продолжай', origin: { kind: 'composer' } }))
  await turn($, 'продолжай')
  expect(a.lines()).toEqual([])
})
