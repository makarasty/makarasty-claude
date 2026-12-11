import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, loadIndex, save } from './live-index.mts'
import { normPath } from './neighbours.mts'

// A fake projects tree under the repo's git-ignored .cache: two chats, a subagent, a workflow agent, a refused edit, a
// title file, and a second build that must read only what was appended.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const base = join(repoRoot, '.cache', `live-index-selftest-${randomBytes(4).toString('hex')}`)
// The build skips transcripts by their real mtime, so the fake clock is the real one.
const NOW = Math.floor(Date.now() / 60_000) * 60_000
const ts = (min: number): string => new Date(NOW + min * 60_000).toISOString()
const use = (min: number, id: string, name: string, path: string): string =>
  JSON.stringify({ type: 'assistant', timestamp: ts(min), cwd: 'C:\\work\\app', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input: { file_path: path } }] } })
const result = (min: number, id: string, error: boolean): string =>
  JSON.stringify({ type: 'user', timestamp: ts(min), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: error, content: error ? 'Refused by a guard' : 'ok' } ] } })
const prompt = (min: number, text: string): string => JSON.stringify({ type: 'user', timestamp: ts(min), turnOrigin: 'human', cwd: 'C:\\work\\app', message: { content: text } })
const end = (min: number): string => JSON.stringify({ type: 'assistant', timestamp: ts(min), message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } })

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const C = 'cccccccc-0000-4000-8000-000000000003'
const projects = join(base, 'projects')
const dir = join(projects, 'C--work-app')
const put = (rel: string, lines: string[]): void => { const f = join(dir, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, lines.join('\n') + '\n') }
const F = join(base, 'f.ts')
const G = join(base, 'g.ts')
mkdirSync(base, { recursive: true })
writeFileSync(F, 'x')

let passed = 0
const check = (name: string, fn: () => void): void => {
  try { fn() } catch (err) { throw new Error(`live-index selftest: ${name}`, { cause: err }) }
  passed++
}
try {
  put(`${A}.jsonl`, [prompt(-20, 'поправь вкладки'), use(-10, 'a1', 'Edit', F), result(-10, 'a1', false), use(-9, 'a2', 'Edit', G), result(-9, 'a2', true), end(-8)])
  put(`${A}/custom-title.json`, [JSON.stringify({ customTitle: 'Pulse: tab icons' })])
  put(`${B}.jsonl`, [prompt(-5, 'проверь'), use(-4, 'b1', 'Read', F)])
  put(`${B}/subagents/agent-x.jsonl`, [use(-3, 's1', 'Write', G), result(-3, 's1', false)])
  put(`${B}/subagents/workflows/wf_1/agent-y.jsonl`, [use(-2, 'w1', 'Edit', F)])
  // A fork of A, created after it: A's lines copied with their ids, then one edit of its own; and a scratchpad edit.
  put(`${C}.jsonl`, [prompt(-20, 'поправь вкладки'), use(-10, 'a1', 'Edit', F), result(-10, 'a1', false), prompt(-1, 'дальше'), use(-1, 'c1', 'Edit', join(base, 'scratchpad', 'x.mts'))])
  const file = join(base, 'live', 'index.json')
  const idx = build(loadIndex(file), projects, NOW)
  save(file, idx)
  const a = idx.chats[A], b = idx.chats[B]
  check('both chats', () => { assert.ok(a); assert.ok(b) })
  check('title from custom-title.json, else the typed prompt', () => { assert.equal(a?.title, 'Pulse: tab icons'); assert.equal(b?.title, 'проверь') })
  check('turn state: A ended its turn, B is mid-turn', () => { assert.equal(a?.open, false); assert.equal(b?.open, true) })
  check('a refused edit is undone', () => { assert.deepEqual(Object.keys(a?.edits ?? {}), [normPath(F)]) })
  check('subagent and workflow agent edits count as the parent, marked sub', () => {
    assert.deepEqual(b?.edits[normPath(G)], { at: NOW - 3 * 60_000, sub: true, id: 's1' })
    assert.deepEqual(b?.edits[normPath(F)], { at: NOW - 2 * 60_000, sub: true, id: 'w1' })
  })
  check('reads kept', () => { assert.equal(b?.reads[normPath(F)], NOW - 4 * 60_000) })
  check('cwd from the lines', () => { assert.equal(a?.cwd, 'c:/work/app') })
  check('a fork keeps none of the edits it copied, and scratchpad edits are nobody\'s', () => {
    assert.deepEqual(idx.chats[C]?.edits, {})
    assert.ok(a?.edits[normPath(F)])
  })
  // Second run: only appended lines are read; a line already counted is not read again.
  appendFileSync(join(dir, `${B}.jsonl`), use(1, 'b2', 'Edit', G) + '\n' + end(2) + '\n')
  const idx2 = build(loadIndex(file), projects, NOW + 3 * 60_000)
  check('appended edit seen, turn closed', () => { assert.deepEqual(idx2.chats[B]?.edits[normPath(G)], { at: NOW + 60_000, id: 'b2' }); assert.equal(idx2.chats[B]?.open, false) })
  check('offsets kept beside the index, not in it', () => { assert.equal(Object.keys(loadIndex(file).offsets).length, 5) })
  // Three hours on, nothing new: every chat is dropped.
  check('chats older than the window are dropped', () => { assert.deepEqual(Object.keys(build(loadIndex(file), projects, NOW + 4 * 3600_000).chats), []) })
  console.log(`live-index selftest: ${passed} passed`)
} finally {
  rmSync(base, { recursive: true, force: true })
}
