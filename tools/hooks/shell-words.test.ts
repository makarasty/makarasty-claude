import { expect, test } from 'claude-code/testing'
import { commandIndex, failClosed, flat, head, isWrapper, splitIfs, stripMarks, wrapperName } from './shell-words.ts'

test('wrapperName strips path, extension and case; isWrapper knows package launchers and `bun x` only', () => {
  expect(['C:\\tools\\RTK.exe', '/usr/bin/env', 'npx.cmd', 'Sudo'].map(wrapperName)).toEqual(['rtk', 'env', 'npx', 'sudo'])
  expect(['rtk', 'npx', 'bunx', 'pnpx', 'pnpm', 'yarn', 'uv', 'uvx', 'poetry', 'pipenv', 'sudo', 'env'].filter((n) => !isWrapper(n))).toEqual([])
  expect(isWrapper('bun', 'x')).toBe(true)
  expect(isWrapper('bun', 'test')).toBe(false)
  expect(isWrapper('git')).toBe(false)
})

test('head joins a pieced word into a command the guards know, and leaves a path or an anchor alone', () => {
  expect(['g\\it', 'r^d', 'p\\kill', '/usr/bin/g\\it'].map(head)).toEqual(['git', 'rd', 'pkill', '/usr/bin/git'])
  expect(['C:\\tools\\rm.exe', 'bin\\rimraf', '^rm', '\\rm', 'plain', 'x^y'].map(head)).toEqual(['C:\\tools\\rm.exe', 'bin\\rimraf', '^rm', 'rm', 'plain', 'x^y'])
})

test('IFS is a separator only as $IFS or ${IFS...}; ${IFS_DIR} is another variable', () => {
  expect(splitIfs('rm${IFS}-rf${IFS%?}x$IFS$9y$IFS')).toBe('rm -rf x y ')
  expect(splitIfs('a${IFS_DIR}b $IFSX ${IFSx}')).toBe('a${IFS_DIR}b $IFSX ${IFSx}')
  expect(flat("g''it${IFS}r\\m")).toBe('git rm')
})

test('stripMarks blanks the control characters 1 to 5 and nothing else', () => {
  expect(stripMarks('a\u0001b\u0002c\u0003d\u0004e\u0005f\u0006g\tx')).toBe('a b c d e f\u0006g\tx')
})

test('commandIndex: a package tool runs the first word past its options and subcommand; any other wrapper finds the command anywhere after it', () => {
  const git = (w: string): boolean => w === 'git'
  expect(commandIndex(['pnpm', 'exec', 'git', 'stash'], 0, 'pnpm', git)).toBe(2)
  expect(commandIndex(['pnpm', 'vitest', 'run', 'git'], 0, 'pnpm', git)).toBe(-1)
  expect(commandIndex(['uv', 'run', '--with', 'x', 'git'], 0, 'uv', git)).toBe(4)
  expect(commandIndex(['uv', 'run', '--with=x', 'git'], 0, 'uv', git)).toBe(3)
  expect(commandIndex(['rtk', 'grep', 'git'], 0, 'rtk', git)).toBe(-1)
  expect(commandIndex(['rtk', 'proxy', 'git'], 0, 'rtk', git)).toBe(2)
  expect(commandIndex(['sudo', '-u', 'bob', 'git'], 0, 'sudo', git)).toBe(3)
  expect(commandIndex(['timeout', '60', 'x', 'git'], 0, 'timeout', git)).toBe(3)
})

test('failClosed passes a verdict through and turns a crash into a denial that names the guard and its off switch', () => {
  expect(failClosed('git-guard', () => null)).toBeNull()
  expect(failClosed('git-guard', () => 'refused')).toBe('refused')
  const crashed = failClosed('kill-guard', () => { throw new TypeError('value is missing') })
  expect(crashed).toContain('Blocked by makarasty-tools kill-guard')
  expect(crashed).toContain('MAKARASTY_KILL_GUARD=off')
})
