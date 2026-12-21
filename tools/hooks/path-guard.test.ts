import { expect, mock, test } from 'claude-code/testing'
import { denial, eaten } from './path-guard.ts'

const REFUSED = ['cd C:\\Users\\mky\\x', 'ls D:\\tools\\helium', 'node C:\\a\\b.mjs', 'cd C:\\Users\\mky\\x && ls', 'FOO=1 node --require=C:\\a\\b.cjs x', 'cat "a" C:\\x\\y', 'dir C:\\']
const ALLOWED = ['cd "C:\\Users\\mky\\x"', "ls 'D:\\tools'", 'cd C:/Users/mky', "printf 'a\\nb'", 'echo a\\\\b', 'git log --format=%H', 'cd C:\\\\Users\\\\mky',
  "echo $'C:\\Users'", 'echo "say \\"hi\\" C:\\x"', "echo 'it''s C:\\x'", 'echo x # see C:\\Users\\x', 'cat <<EOF\ncd C:\\Users\\x\nEOF', 'grep -rn "C:\\\\x" .', 'ls foo:\\d']

test('an unquoted drive path with a backslash is refused, with how to write it', () => {
  expect(REFUSED.filter((c) => denial(c, false) === null)).toEqual([])
  expect(denial('cd C:\\Users\\mky\\x', false)).toContain('forward slashes (C:/Users/...) or in single quotes')
  expect(eaten('cd C:\\Users\\mky\\x && ls')).toBe('C:\\Users\\mky\\x')
})

test('quoted paths, written backslashes, comments, heredoc bodies and other backslash text pass', () => {
  expect(ALLOWED.filter((c) => denial(c, false) !== null)).toEqual([])
  expect(denial('cd C:\\Users\\mky\\x', true)).toBeNull()
})

test('hook: Bash only', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off' })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:/work/app' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  expect(await $.tool.call({ tool: 'Bash', command: 'cd C:\\Users\\mky' })).toEqual({ deny: expect.stringContaining('path-guard') })
  expect(await $.tool.call({ tool: 'Bash', command: 'cd C:/Users/mky' })).toEqual({ result: 'ok' })
  expect(await $.tool.call({ tool: 'PowerShell', command: 'cd C:\\Users\\mky' })).toEqual({ result: 'ok' })
})
