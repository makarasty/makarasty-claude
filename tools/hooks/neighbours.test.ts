import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { editNote, headMoves, liveHere, lineFacts, othersOn, sinceText, type Chat, type Index } from './neighbours.mts'
import { NOTE } from './read-before-edit.ts'
import { promptInput, turnInput } from './test-events.ts'
import { asText, field, isList } from './narrow.mts'

const MIN = 60_000
const NOW = 1_800_000_000_000
const ROOT = 'c:/work/app'
const FILE = `${ROOT}/src/a.ts`
const chat = (id: string, o: Partial<Chat> = {}): Chat => ({ id, title: `T-${id}`, cwd: ROOT, open: false, lastAt: NOW - MIN, lastPrompt: '', born: 0, edits: {}, reads: {}, ...o })
const index = (chats: Chat[], at = NOW - 1000): Index => ({ v: 1, at, buildMs: 5, chats: Object.fromEntries(chats.map((c) => [c.id, c])), offsets: {}, seen: {} })

test('othersOn: other chats in the window, newest first; this chat and old edits are left out', () => {
  const idx = index([
    chat('me', { edits: { [FILE]: { at: NOW - MIN } } }),
    chat('b', { edits: { [FILE]: { at: NOW - 6 * MIN } } }),
    chat('c', { edits: { [FILE]: { at: NOW - 2 * MIN, sub: true } } }),
    chat('old', { edits: { [FILE]: { at: NOW - 31 * MIN } } }),
  ])
  expect(othersOn(idx, FILE, 'me', NOW).map((t) => [t.chat.id, t.sub])).toEqual([['c', true], ['b', false]])
  const [t] = othersOn(idx, FILE, 'me', NOW)
  if (t === undefined) throw new Error('no touch')
  expect(editNote(t, NOW)).toMatch(/^Another chat, «T-c» edited this file 2 min ago \(\d\d:\d\d, by its subagent\); run git diff/u)
})

test('liveHere: chats that edited this folder in 30 min, at most 5 and 600 characters; silent otherwise', () => {
  const many = Array.from({ length: 8 }, (_, i) => chat(`c${i}`, { open: i === 0, edits: { [`${ROOT}/f${i}.ts`]: { at: NOW - (i + 1) * MIN }, [`${ROOT}/g${i}.ts`]: { at: NOW - 40 * MIN } } }))
  const text = liveHere(index([...many, chat('elsewhere', { edits: { 'c:/other/x.ts': { at: NOW - MIN } } })]), ROOT, 'me', NOW)
  expect(text.startsWith('Live here:')).toBe(true)
  expect(text.length).toBeLessThanOrEqual(600)
  expect((text.match(/^- /gmu) ?? []).length).toBeLessThanOrEqual(5)
  expect(text).toContain('«T-c0» (turn running; edited f0.ts 1 min ago)')
  expect(text).not.toContain('elsewhere')
  expect(liveHere(index([chat('me', { edits: { [FILE]: { at: NOW } } })]), ROOT, 'me', NOW)).toBe('')
})

test('sinceText: silent with nothing; files, HEAD and memory each one line; idle hours named; capped at 800', () => {
  expect(sinceText({ files: [], head: undefined, memory: [] }, NOW - 10 * MIN, NOW, ROOT)).toBe('')
  const t = { chat: chat('b'), at: NOW - 4 * MIN, sub: false }
  const s = sinceText({ files: [{ path: FILE, t }], head: { n: 3, last: 'pull: Fast-forward', at: NOW - 2 * MIN }, memory: [{ path: '/cfg/CLAUDE.md', at: NOW - 9 * MIN }] }, NOW - 12 * MIN, NOW, ROOT)
  expect(s).toContain('Since your last turn (12 min):')
  expect(s).toContain('src/a.ts, which this chat worked on, was changed 4 min ago by «T-b»')
  expect(s).toContain('HEAD moved 3 times outside this chat')
  expect(s).toContain('/cfg/CLAUDE.md changed 9 min ago')
  expect(sinceText({ files: [{ path: FILE, t }], head: undefined, memory: [] }, NOW - 190 * MIN, NOW, ROOT)).toContain('idle 3 h 10 min')
  const lots = Array.from({ length: 30 }, (_, i) => ({ path: `${ROOT}/${'x'.repeat(80)}${i}.ts`, t }))
  expect(sinceText({ files: lots, head: undefined, memory: [] }, NOW - MIN, NOW, ROOT).length).toBeLessThanOrEqual(800)
})

test('headMoves: reflog entries after the last turn, outside this chat\'s own git calls', () => {
  const at = (ms: number, msg: string) => `a1 b2 Me <m@x> ${Math.floor(ms / 1000)} +0200\t${msg}`
  const log = [at(NOW - 30 * MIN, 'commit: old'), at(NOW - 5 * MIN, 'commit: mine'), at(NOW - 3 * MIN, 'pull: theirs')].join('\n')
  expect(headMoves(log, NOW - 10 * MIN, [[NOW - 5 * MIN - 500, NOW - 5 * MIN + 500]])).toEqual({ n: 1, last: 'pull: theirs', at: Math.floor((NOW - 3 * MIN) / 1000) * 1000 })
  expect(headMoves(log, NOW - MIN, [])).toBeUndefined()
})

test('lineFacts: edits, reads, typed and machine prompts, turn ends, stale refusals and failed calls', () => {
  const ts = new Date(NOW).toISOString()
  const edit = JSON.stringify({ type: 'assistant', timestamp: ts, message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u1', name: 'Edit', input: { file_path: 'C:\\Work\\App\\src\\a.ts' } }, { type: 'tool_use', id: 'u2', name: 'Read', input: { file_path: '/c/work/app/b.md' } }] } })
  expect(lineFacts(edit)).toEqual([{ kind: 'edit', at: NOW, path: FILE, id: 'u1', tool: 'Edit' }, { kind: 'read', at: NOW, path: `${ROOT}/b.md`, id: 'u2', tool: 'Read' }])
  const typed = JSON.stringify({ type: 'user', timestamp: ts, turnOrigin: 'human', message: { content: 'затёр мой файл' } })
  const machine = JSON.stringify({ type: 'user', timestamp: ts, turnOrigin: 'task_notification', message: { content: '<task-notification>затёр</task-notification>' } })
  expect(lineFacts(typed).find((f) => f.kind === 'prompt')).toMatchObject({ typed: true })
  expect(lineFacts(machine).find((f) => f.kind === 'prompt')).toMatchObject({ typed: false })
  const refused = JSON.stringify({ type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 'u1', is_error: true, content: '<tool_use_error>File has been modified since read</tool_use_error>' }] } })
  expect(lineFacts(refused).map((f) => f.kind)).toEqual(['turn', 'refused', 'failed'])
  expect(lineFacts(JSON.stringify({ type: 'assistant', timestamp: ts, message: { stop_reason: 'end_turn', content: [] } }))).toEqual([{ kind: 'turn', at: NOW, open: false }])
})

// The engine beneath the hooks: an in-memory config folder under /cfg with the index; every node start is kept.
function world(on: On, o: { idx?: Index; files?: Record<string, { text?: string; mtime?: number }>; env?: Record<string, string>; now?: number; answer?: (tool: string) => string | undefined } = {}) {
  const files: Record<string, { text?: string; mtime?: number }> = { ...o.files }
  if (o.idx) files['/cfg/makarasty/live/index.json'] = { text: JSON.stringify(o.idx), mtime: o.idx.at }
  const runs: (readonly string[])[] = []
  const calls: string[] = []
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  const clock = mock.clock(on, { now: o.now ?? NOW })
  on('session.id', () => ({ value: 'me' }))
  on('session.cwd', () => ({ value: 'C:\\work\\app' }))
  // The engine resolves `/cfg` against the drive (`C:\cfg`); the work folder keeps its drive.
  const norm = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:(?=\/cfg(\/|$))/u, '').replace(/^C:/u, 'c:')
  on('fs.read', (_$, e) => { const f = files[norm(e.path)]; return f?.text === undefined ? { deny: 'ENOENT' } : { value: f.text } })
  on('fs.write', (_$, e) => { files[norm(e.path)] = { text: e.text, mtime: NOW }; return { value: undefined } })
  on('fs.exists', (_$, e) => ({ value: norm(e.path) in files }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('fs.stat', (_$, e) => {
    const p = norm(e.path)
    if (p === 'c:/work/app/.git' || p === '/cfg/projects') return { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false } }
    const f = files[p]
    return f === undefined ? { deny: 'ENOENT' } : { value: { kind: 'file' as const, size: f.text?.length ?? 1, mtimeMs: f.mtime ?? 0, isLink: false, ...(e.resolve ? { realPath: p } : {}) } }
  })
  on('process.run', (_$, e) => { runs.push(e.argv); return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('tool.call', (_$, e) => { calls.push(e.tool); const res = o.answer?.(e.tool) ?? 'ok'; return { result: res, text: res } })
  on('prompt.submit', (_$, e) => ({ text: e.text, ...(e.context ? { context: e.context } : {}) }))
  on('turn.complete', (_$, e) => ({ text: e.answer ?? '' }))
  on('classic.SessionStart', () => ({}))
  return { files, runs, calls, clock }
}
const ctx = (r: unknown): string[] => { const c = field(r, 'context'); return isList(c) ? c.map(asText) : [] }
const deny = (r: unknown): string => asText(field(r, 'deny'))
const edit = { tool: 'Edit' as const, file_path: 'C:\\work\\app\\src\\a.ts', old_string: 'x', new_string: 'y' }
const indexer = (runs: readonly (readonly string[])[]) => runs.filter((r) => r.some((a) => a.endsWith('/hooks/live-index.mts')))

test('Edit: another chat edited the file 6 min ago → the edit runs with one note naming it and the age, once per 30 min', async ($, on) => {
  const w = world(on, { idx: index([chat('b', { edits: { [FILE]: { at: NOW - 6 * MIN } } })]) })
  const r = await $.tool.call(edit)
  expect(w.calls).toEqual(['Edit'])
  expect(ctx(r).filter((c) => c.startsWith('Another chat, «T-b» edited this file 6 min ago'))).toHaveLength(1)
  expect(ctx(await $.tool.call(edit)).some((c) => c.startsWith('Another chat'))).toBe(false)
  expect(indexer(w.runs)).toEqual([]) // a fresh index starts no rebuild
})

test('Edit: no other chat on the file, or MAKARASTY_NEIGHBOURS=off → no note', async ($, on) => {
  world(on, { idx: index([chat('me', { edits: { [FILE]: { at: NOW - MIN } } }), chat('b', { edits: { [`${ROOT}/other.ts`]: { at: NOW - MIN } } })]) })
  expect(ctx(await $.tool.call(edit)).some((c) => c.startsWith('Another chat'))).toBe(false)
})

test('Edit: within 2 min of a chat whose turn runs → refused once naming it; the same edit again goes through', async ($, on) => {
  const w = world(on, { idx: index([chat('b', { open: true, edits: { [FILE]: { at: NOW - MIN } } })]) })
  const first = await $.tool.call(edit)
  expect(deny(first)).toMatch(/^Not edited yet: another chat, «T-b» edited this file 1 min ago .*its turn is still running/u)
  expect(w.calls).toEqual([])
  const again = await $.tool.call(edit)
  expect(deny(again)).toBe('')
  expect(w.calls).toEqual(['Edit'])
})

test('Write over an existing file another chat edited in 30 min → refused once; a new file is not', async ($, on) => {
  const w = world(on, { idx: index([chat('b', { edits: { [FILE]: { at: NOW - 10 * MIN }, [`${ROOT}/new.ts`]: { at: NOW - 10 * MIN } } })]), files: { [FILE]: { text: 'old', mtime: NOW - 10 * MIN } } })
  const write = { tool: 'Write' as const, file_path: 'C:\\work\\app\\src\\a.ts', content: 'z' }
  expect(deny(await $.tool.call(write))).toMatch(/^Not written yet: another chat, «T-b»/u)
  expect(deny(await $.tool.call(write))).toBe('')
  expect(deny(await $.tool.call({ tool: 'Write' as const, file_path: 'C:\\work\\app\\new.ts', content: 'z' }))).toBe('')
  expect(w.calls).toEqual(['Write', 'Write'])
})

test('no index yet → silent, one detached rebuild started; a stale one starts at most one per 10 s', async ($, on) => {
  const w = world(on)
  expect(ctx(await $.tool.call(edit))).toEqual([])
  await $.tool.call(edit)
  expect(indexer(w.runs)).toHaveLength(1)
  await w.clock.advance(11_000)
  await $.tool.call(edit)
  expect(indexer(w.runs)).toHaveLength(2)
})

test('read-before-edit: a "modified since read" retry names the chat that changed the file', async ($, on) => {
  let first = true
  const answer = (tool: string) => {
    if (tool !== 'Edit' || !first) return undefined
    first = false
    return 'File has been modified since read, either by the user or by a linter.'
  }
  world(on, { idx: index([chat('b', { edits: { [FILE]: { at: NOW - 3 * MIN } } })]), answer, files: { [FILE]: { text: 'x', mtime: NOW - 3 * MIN } } })
  const r = await $.tool.call(edit)
  const notes = ctx(r)
  expect(notes.some((c) => c.startsWith(NOTE) && c.includes('It was changed by another chat, «T-b» edited this file 3 min ago'))).toBe(true)
  expect(notes.some((c) => c.startsWith('Another chat'))).toBe(false) // named once, not twice
})

test('SessionStart lists the chats editing this folder; nothing when none or the index is old', async ($, on) => {
  world(on, { idx: index([chat('b', { open: true, edits: { [FILE]: { at: NOW - 3 * MIN } } })]) })
  const said = (await $.classic.SessionStart({ source: 'startup', session_id: 'me', cwd: 'C:\\work\\app' })).additionalContext ?? []
  expect(said.filter((s) => s.startsWith('Live here:'))).toEqual(['Live here: other chats that edited files in this folder in the last 30 min (from their transcripts):\n- «T-b» (turn running; edited src/a.ts 3 min ago)'])
})

test('SessionStart with an index older than 5 min says nothing', async ($, on) => {
  world(on, { idx: index([chat('b', { edits: { [FILE]: { at: NOW - 3 * MIN } } })], NOW - 6 * MIN) })
  expect(((await $.classic.SessionStart({ source: 'startup', session_id: 'me' })).additionalContext ?? []).some((s) => s.startsWith('Live here'))).toBe(false)
})

test('typed prompt after a turn: a file this chat read and another chat changed since is named; a machine prompt gets nothing', async ($, on) => {
  const w = world(on, { idx: index([chat('me', { reads: { [FILE]: NOW - 20 * MIN } }), chat('b', { edits: { [FILE]: { at: NOW - 4 * MIN } } })]) })
  await $.turn.complete(turnInput('done', { turnId: 't1' }))
  await w.clock.advance(0)
  // The turn ended at NOW; the other chat's edit 4 min before it is older than the turn: nothing to say yet.
  expect(ctx(await $.prompt.submit(promptInput({ text: 'дальше', origin: { kind: 'composer' } })))).toEqual([])
  // Its next edit, after this chat's turn ended.
  w.files['/cfg/makarasty/live/index.json'] = { text: JSON.stringify(index([chat('me', { reads: { [FILE]: NOW - 20 * MIN } }), chat('b', { edits: { [FILE]: { at: NOW + 2 * MIN } } })], NOW + 3 * MIN)), mtime: NOW + 3 * MIN }
  await w.clock.advance(4 * MIN)
  const said = ctx(await $.prompt.submit(promptInput({ text: 'а теперь?', origin: { kind: 'composer' } })))
  expect(said.filter((s) => s.startsWith('Since your last turn (4 min):'))).toHaveLength(1)
  expect(said.join('\n')).toContain('src/a.ts, which this chat worked on, was changed 2 min ago by «T-b»')
  expect(ctx(await $.prompt.submit(promptInput({ text: '<task-notification>done</task-notification>', origin: { kind: 'task-notification' } }))).some((s) => s.startsWith('Since'))).toBe(false)
})
