import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyse, collisions, finalize, makeRepoCheck, scanRoot } from './neighbours-replay.mts'

// A fake projects tree under the repo's git-ignored .cache; every number the replay prints is asserted on a case built by hand.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const base = join(repoRoot, '.cache', `neighbours-selftest-${randomBytes(4).toString('hex')}`)
const T = Date.parse('2026-12-09T12:00:00Z')
const ts = (min: number): string => new Date(T + min * 60_000).toISOString()
const edit = (min: number, id: string, path: string): string =>
  JSON.stringify({ type: 'assistant', timestamp: ts(min), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path: path } }] } })
const read = (min: number, id: string, path: string): string =>
  JSON.stringify({ type: 'assistant', timestamp: ts(min), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: path } }] } })
const result = (min: number, id: string, text: string): string =>
  JSON.stringify({ type: 'user', timestamp: ts(min), message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } })
const prompt = (min: number, text: string, origin: string): string =>
  JSON.stringify({ type: 'user', timestamp: ts(min), turnOrigin: origin, message: { content: text } })
const talk = (min: number, text: string): string =>
  JSON.stringify({ type: 'assistant', timestamp: ts(min), message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] } })
const STALE = 'File has been modified since read, either by the user or by a linter. Read it again.'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const C = 'cccccccc-0000-4000-8000-000000000003'
const O = 'dddddddd-0000-4000-8000-000000000004'
const K = 'eeeeeeee-0000-4000-8000-000000000005'
const S1 = 'ffffffff-0000-4000-8000-000000000006'
const S2 = 'ffffffff-0000-4000-8000-000000000007'
const F = `${base.replaceAll('\\', '/')}/repo/f.txt`.toLowerCase()
const G = `${base.replaceAll('\\', '/')}/repo/g.txt`.toLowerCase()
const H = `${base.replaceAll('\\', '/')}/repo/h.txt`.toLowerCase()
const Q = `${base.replaceAll('\\', '/')}/repo/q.txt`.toLowerCase()
const X = `${base.replaceAll('\\', '/')}/scratchpad/x.txt`.toLowerCase()
const P = `${base.replaceAll('\\', '/')}/loose/page.html`.toLowerCase()

const put = (rel: string, lines: string[]): void => {
  const file = join(base, 'projects', 'proj', rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, lines.join('\n') + '\n')
}

let passed = 0
const check = (name: string, fn: () => void): void => {
  try { fn(); passed++ } catch (e) { console.error(`FAIL ${name}`); throw e }
}

try {
  mkdirSync(join(base, 'repo', '.git'), { recursive: true })
  mkdirSync(join(base, 'loose'), { recursive: true })
  put(`${A}.jsonl`, [
    edit(0, 'a1', F),
    prompt(60, 'ты затёр мой файл', 'human'),
    prompt(61, 'ты затёр мой файл', 'task_notification'),
    read(120, 'a2', G),
    edit(130, 'a3', G),
    result(131, 'a3', STALE),
    edit(200, 'a4', P),
  ])
  put(`${B}.jsonl`, [edit(15, 'b1', F), edit(125, 'b2', G), edit(205, 'b3', P)])
  put(`${B}/subagents/agent-1.jsonl`, [
    edit(10, 's1', F),
    result(11, 'zz', 'Another chat, «a1» edited f.txt'),
    talk(12, 'Another chat, «a1» is a text I wrote myself'),
  ])
  put(`${C}.jsonl`, [edit(50, 'c1', F), read(300, 'c2', H), edit(305, 'c3', H), result(306, 'c3', STALE)])

  // K is a fork of O: the same tool_use ids and timestamps, written later. S1 and S2 edit one file under a scratchpad folder.
  put(`${O}.jsonl`, [edit(0, 'o1', Q), edit(5, 'o2', Q)])
  put(`${K}.jsonl`, [edit(0, 'o1', Q), edit(5, 'o2', Q)])
  put(`${S1}.jsonl`, [edit(0, 'x1', X)])
  put(`${S2}.jsonl`, [edit(5, 'x2', X)])

  const since = T - 3_600_000
  const until = T + 86_400_000
  const scan = await scanRoot(join(base, 'projects'), since, until)
  const rep = analyse(scan, since, until, 'selftest', 0, (p) => p.includes('/repo/'))
  const t = rep.total

  check('files scanned: seven chats plus one subagent', () => { assert.equal(rep.meta.files, 8) })
  check('collisions: F 10 min apart counts, 40 min apart does not, P counts, the refused edit on G does not', () => { assert.equal(t.collisions.episodes, 2) })
  check('collisions: two files', () => { assert.equal(t.collisions.files, 2) })
  check('collisions: one pair (A, B)', () => { assert.equal(t.collisions.pairs, 1) })
  check('collisions: split repo / elsewhere', () => { assert.deepEqual([t.collisions.inRepo, t.collisions.elsewhere], [1, 1]) })
  check('collisions: one episode involves a subagent', () => { assert.equal(t.collisions.withSub, 1) })
  check('collisions: B edit at +15 is deduplicated into the +10 episode', () => { assert.equal(t.collisions.episodes, 2) })
  check('collisions: note after the edit reaches 1 of 2 (inside the subagent transcript)', () => { assert.equal(t.collisions.noteAfter, 1) })
  check('words: only the typed prompt counts', () => { assert.deepEqual(t.words, { count: 1, chats: 1 }) })
  check('words: one sample, session id cut to 8, text around the match', () => {
    assert.equal(rep.samples.length, 1)
    assert.equal(rep.samples[0]?.chat, 'aaaaaaaa')
    assert.ok(rep.samples[0]?.text.includes('затёр'))
  })
  check('refusals: two, one caused by another chat', () => { assert.deepEqual(t.refusals, { total: 2, byOther: 1, unjoined: 0 }) })
  check('notes: one hook line, one model line', () => {
    assert.equal(t.notes['Another chat, «'], 1)
    assert.equal(t.notesTalk['Another chat, «'], 1)
    assert.equal(t.notes['Live here:'], 0)
  })
  check('weeks: everything falls in one local week', () => { assert.equal(Object.keys(rep.weeks).length, 1) })
  const isRepo = (p: string): boolean => p.includes('/repo/')
  const episodesWith = (copies: boolean, scratch: boolean): number => {
    finalize(scan, since, until, { copies, scratch })
    return collisions(scan.edits, since, isRepo, new Map()).length
  }
  check('copied history: a fork repeating the older chat edit ids makes no episode', () => {
    assert.equal(episodesWith(true, true), 2)
    assert.equal(episodesWith(false, true), 4)
  })
  check('scratchpad paths make no episode', () => {
    assert.equal(episodesWith(true, true), 2)
    assert.equal(episodesWith(true, false), 3)
    assert.equal(episodesWith(false, false), 5)
  })
  check('a .cache path is kept (the fixtures themselves live under .cache)', () => { assert.equal(F.includes('/.cache/'), true) })
  check('a folder with .git is a repo', () => { assert.equal(makeRepoCheck()(F), true) })
} finally {
  rmSync(base, { recursive: true, force: true })
}
console.log(`neighbours-replay selftest: ${passed} passed`)
