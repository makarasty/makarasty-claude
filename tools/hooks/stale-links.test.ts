import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

const DAY = 86400000
const NOW = 20000 * DAY + 3600000 // 01:00 UTC
const TODAY = new Date(NOW).toISOString().slice(0, 10)
const plain = (p: string): string => p.replace(/^[A-Za-z]:/u, '').replaceAll('\\', '/')
const DEAD = [
  { file: 'C:\\Users\\mky\\.claude\\makarasty\\answers.md', line: 2, ref: 'compact-old.mjs', hint: 'exists: tools/skills/handoff/compact-old.mts' },
  { file: 'tools/hooks/gates.ts', line: 131, ref: 'docs/FINDINGS-OPEN.md' },
]
const snapshot = (dead: unknown[], at = NOW - 3600000): string => JSON.stringify({ at, sources: 3, refs: 40, skippedProjects: 0, dead })

// An in-memory state folder under /cfg/makarasty: reads and writes go through `files`; every node start is kept.
function world(on: On, files: Record<string, string>, env: Record<string, string> = {}, cwd = '/work/app') {
  const runs: (readonly string[])[] = []
  on('classic.SessionStart', () => ({}))
  on('session.cwd', () => ({ value: cwd }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...env })
  const clock = mock.clock(on, { now: NOW })
  on('fs.read', (_$, e) => (plain(e.path) in files ? { value: files[plain(e.path)] ?? '' } : { deny: 'ENOENT' }))
  on('fs.write', (_$, e) => { files[plain(e.path)] = e.text; return { value: undefined } })
  on('fs.exists', (_$, e) => ({ value: plain(e.path) in files }))
  on('process.run', (_$, e) => {
    runs.push(e.argv)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { runs, clock }
}
const told = async ($: Engine, source: 'startup' | 'resume' | 'clear' = 'startup') =>
  ((await $.classic.SessionStart({ source })).additionalContext ?? []).filter((s) => s.startsWith('Dead references'))
const links = (runs: readonly (readonly string[])[]) => runs.filter((r) => r.some((a) => plain(a).endsWith('/skills/forge/links.mts')))

test('dead references in a fresh snapshot are told once on the first start of the day, with what to do', async ($, on) => {
  const files: Record<string, string> = { '/cfg/makarasty/stale-links.json': snapshot(DEAD) }
  const w = world(on, files)
  const [said, ...rest] = await told($)
  expect(rest).toEqual([])
  expect(said).toContain('2 paths')
  expect(said).toContain('answers.md:2 names compact-old.mjs (exists: tools/skills/handoff/compact-old.mts)')
  expect(said).toContain('tools/hooks/gates.ts:131 names docs/FINDINGS-OPEN.md')
  expect(said).toMatch(/Fix them early in this chat/u)
  expect(said).toMatch(/fix the path when the file was only renamed or moved/u)
  const stamp: unknown = JSON.parse(files['/cfg/makarasty/stale-links.stamp'] ?? '{}')
  expect(stamp).toEqual({ '*': TODAY })
  expect(links(w.runs)).toEqual([]) // the snapshot is fresh: nothing to start
})

test('a second start the same day says nothing, the next day tells again', async ($, on) => {
  const files: Record<string, string> = { '/cfg/makarasty/stale-links.json': snapshot(DEAD, NOW) }
  const w = world(on, files)
  expect(await told($)).toHaveLength(1)
  expect(await told($)).toEqual([])
  expect(await told($, 'clear')).toEqual([])
  await w.clock.advance(DAY - 1800000) // 00:30 the next day, the snapshot 23.5 h old: still fresh
  expect(await told($)).toHaveLength(1)
})

test('an empty snapshot says nothing and starts nothing', async ($, on) => {
  const files: Record<string, string> = { '/cfg/makarasty/stale-links.json': snapshot([]) }
  const w = world(on, files)
  expect(await told($)).toEqual([])
  expect(files['/cfg/makarasty/stale-links.stamp']).toBeUndefined()
  expect(links(w.runs)).toEqual([])
})

test('no snapshot, or one older than a day, starts links.mts detached and hidden, once an hour, and says nothing', async ($, on) => {
  const files: Record<string, string> = { '/cfg/makarasty/stale-links.json': snapshot(DEAD, NOW - 2 * DAY) }
  const w = world(on, files)
  expect(await told($)).toEqual([])
  const [argv] = links(w.runs)
  expect(argv?.slice(0, 2)).toEqual(['node', '-e'])
  expect(argv?.[2]).toContain('detached:true')
  expect(argv?.[2]).toContain('windowsHide:true')
  expect(plain(argv?.[4] ?? '')).toBe('/cfg/makarasty/stale-links.json')
  expect(await told($)).toEqual([])
  expect(links(w.runs)).toHaveLength(1) // the run started a moment ago is not started again
  await w.clock.advance(3700000)
  await told($)
  expect(links(w.runs)).toHaveLength(2)
  files['/cfg/makarasty/stale-links.json'] = 'not json'
  await w.clock.advance(3700000)
  expect(await told($)).toEqual([])
  expect(links(w.runs)).toHaveLength(3)
})

test('only a new chat is told: resume and clear are not', async ($, on) => {
  world(on, { '/cfg/makarasty/stale-links.json': snapshot(DEAD) })
  expect(await told($, 'resume')).toEqual([])
  expect(await told($, 'clear')).toEqual([])
})

test('MAKARASTY_STALE_LINKS=off: no word, no start, no stamp', async ($, on) => {
  const files: Record<string, string> = { '/cfg/makarasty/stale-links.json': snapshot(DEAD) }
  const w = world(on, files, { MAKARASTY_STALE_LINKS: 'off' })
  expect(await told($)).toEqual([])
  expect(files['/cfg/makarasty/stale-links.stamp']).toBeUndefined()
  expect(links(w.runs)).toEqual([])
})

test('a long list is cut to twelve with the count of the rest', async ($, on) => {
  const many = Array.from({ length: 30 }, (_, i) => ({ file: 'f.md', line: i + 1, ref: `gone-${i}.mts` }))
  world(on, { '/cfg/makarasty/stale-links.json': snapshot(many) })
  const [said] = await told($)
  expect(said).toContain('30 paths')
  expect(said).toContain('gone-11.mts')
  expect(said).not.toContain('gone-12.mts')
  expect(said).toContain('and 18 more')
})

// 2026-12-11: a LifeLines chat was not to be asked to fix another project's memory.
test('a chat is told the global ones and those of its own project, each group once a day, never another project\'s', async ($, on) => {
  const mem = (project: string, ref: string) => ({ file: `${project}/memory/m.md`, line: 3, ref, project })
  const files: Record<string, string> = {
    '/cfg/makarasty/stale-links.json': snapshot([DEAD[0], mem('C:/work/app', 'app-gone.md'), mem('/work/other', 'other-gone.md')]),
  }
  const w = world(on, files, {}, 'C:\\work\\app\\sub')
  const [said] = await told($)
  expect(said).toContain('compact-old.mjs')
  expect(said).toContain('app-gone.md')
  expect(said).not.toContain('other-gone.md')
  const stamp: unknown = JSON.parse(files['/cfg/makarasty/stale-links.stamp'] ?? '{}')
  expect(Object.keys(typeof stamp === 'object' && stamp !== null ? stamp : {}).sort()).toEqual(['*', 'C:/work/app'])
  expect(await told($)).toEqual([])
  expect(links(w.runs)).toEqual([])
})

test('a chat in another project is told its own memory, and not the global ones again the same day', async ($, on) => {
  const files: Record<string, string> = {
    '/cfg/makarasty/stale-links.json': snapshot([DEAD[0], { file: '/work/other/memory/m.md', line: 1, ref: 'other-gone.md', project: '/work/other' }]),
    '/cfg/makarasty/stale-links.stamp': JSON.stringify({ '*': TODAY }),
  }
  world(on, files, {}, '/work/other')
  const [said] = await told($)
  expect(said).toContain('other-gone.md')
  expect(said).not.toContain('compact-old.mjs')
})

test('a chat outside every project is told only the global ones', async ($, on) => {
  world(on, { '/cfg/makarasty/stale-links.json': snapshot([DEAD[1], { file: '/work/app/memory/m.md', line: 1, ref: 'app-gone.md', project: '/work/app' }]) }, {}, '/work/application')
  const [said] = await told($)
  expect(said).toContain('FINDINGS-OPEN.md')
  expect(said).not.toContain('app-gone.md')
})
