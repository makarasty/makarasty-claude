import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { driveTop, madeTops, mangled } from './root-guard.ts'

const HOME = 'C:/Users/dev'
const CWD = 'C:/work/app'

// disk: folder -> names; made: what the command adds while it runs.
function world(on: On, made: [string, string][] = [], env: Record<string, string> = {}) {
  const disk: Record<string, string[]> = { 'C:/': ['Windows', 'Users', 'work', 't'], [HOME]: ['.claude'], [CWD]: ['src'] }
  const at = (p: string): string => p.replaceAll('\\', '/')
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\dev', ...env })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:\\work\\app' }))
  on('session.root', () => ({ value: 'C:\\work\\app' }))
  on('session.messages', () => ({ value: [] }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.exists', (_$, e) => ({ value: (disk['C:/'] ?? []).some((n) => at(e.path) === `C:/${n}`) }))
  on('fs.list', (_$, e) => {
    const list = disk[at(e.path)]
    return list === undefined ? { deny: 'ENOENT' } : { value: list.map((name) => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('tool.call', () => { for (const [dir, name] of made) disk[dir]?.push(name); return { result: 'ok' } })
}
const deny = (r: unknown): string => (typeof r === 'object' && r !== null && 'deny' in r && typeof r.deny === 'string' ? r.deny : '')
const context = (r: unknown): string => (typeof r === 'object' && r !== null && 'context' in r && Array.isArray(r.context) ? r.context.join('\n') : '')

test('the drive-root folder a line would make, in both shells', () => {
  expect(madeTops('mkdir -p /c/cases/1/info && ls', 'Bash')).toEqual(['C:/cases'])
  expect(madeTops('cd x; mkdir "C:/my dir/a" D:/b', 'Bash')).toEqual(['C:/my dir', 'D:/b'])
  expect(madeTops('git clone https://github.com/a/b.git C:/wt1', 'Bash')).toEqual(['C:/wt1'])
  expect(madeTops('New-Item -ItemType Directory -Path C:\\cases\\1', 'PowerShell')).toEqual(['C:/cases'])
  expect(madeTops('mkdir tmp/a "$S/x"; echo "see C:/cases"; cat <<EOF\nmkdir C:/x\nEOF', 'Bash')).toEqual([])
  expect(driveTop('/cases/1/info', 'PowerShell')).toBe('C:/cases')
})

test('names no person gives', () => {
  expect(['[a.textContent.trim()', '{if(i', 'UsersmkyDesktopprod-dumpDatabase', 'undefined', '[object Object]'].filter((n) => !mangled(n))).toEqual([])
  expect(['src', 'Users.vue', 'UsersPage', '__tests__', 'my dir', '-dash'].filter(mangled)).toEqual([])
})

test('a new folder at the drive root is refused; an existing one and the project run', async ($, on) => {
  world(on)
  expect(deny(await $.tool.call({ tool: 'Bash', command: 'mkdir -p C:/cases/1/info' }))).toContain('C:/cases would be a new folder at the drive root')
  expect(deny(await $.tool.call({ tool: 'Write', file_path: 'C:\\stuff\\a.txt', content: 'x' }))).toContain('C:/stuff')
  expect(deny(await $.tool.call({ tool: 'Bash', command: 'mkdir -p C:/t/oxi tmp/a' }))).toBe('')
})

test('what a script left at a drive root, in the home folder or under a mangled name is told to the chat', async ($, on) => {
  world(on, [['C:/', 'cases'], ['C:/', 'x.tmp'], [HOME, '[x.u.slice(0'], [HOME, '.newtool'], [CWD, '{if(i'], [CWD, 'dist']])
  const said = context(await $.tool.call({ tool: 'Bash', command: 'node walk.mjs /cases/1/info' }))
  for (const p of ['C:/cases', `${HOME}/[x.u.slice(0`, `${CWD}/{if(i`]) expect(said).toContain(`- ${p}`)
  for (const p of ['x.tmp', '.newtool', 'dist']) expect(said).not.toContain(p)
})

test('a clean command adds nothing; the switch and other systems turn it off', async ($, on) => {
  world(on)
  expect(context(await $.tool.call({ tool: 'Bash', command: 'ls' }))).not.toContain('root-guard')
})

test('off by its switch', async ($, on) => {
  world(on, [], { MAKARASTY_ROOT_GUARD: 'off' })
  expect(deny(await $.tool.call({ tool: 'Bash', command: 'mkdir C:/cases' }))).toBe('')
})
