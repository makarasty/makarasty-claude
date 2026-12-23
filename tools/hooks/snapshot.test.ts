import { expect, mock, test } from 'claude-code/testing'
import { redact, risky, snapshot } from './snapshot.ts'
import { must } from './narrow.mts'

test('risky: lines that may overwrite or delete a file, and not reads, appends or /dev/null', () => {
  const yes = ['echo x > README.md', 'cat a 2> err.log', ': > src/a.ts', 'mv a b', 'cp x src/a.ts', 'sed -i s/a/b/ f', 'sed -E -i.bak s/a/b/ f',
    'perl -pi -e s/a/b/ f', 'tar -xf a.tar', 'rm -f a.txt', 'git checkout main', 'git -C x restore a', 'git stash', 'Set-Content a.txt x',
    "'' | Out-File a.txt", 'Move-Item a b', 'New-Item -ItemType File a.txt -Force', "[IO.File]::WriteAllText('a', 'b')", 'python -c "open(1)"',
    'node -e "x"', 'node scripts/build.mts', 'bash tools/x.sh', './deploy.sh', 'python - <<EOF\nx\nEOF', 'pwsh -File a.ps1']
  const no = ['git status', 'ls -la', 'cat a.txt', 'echo x >> log.txt', 'npm test 2>&1', 'grep x f > /dev/null', 'x 2>/dev/null',
    'Get-ChildItem > $null', 'cmd /c dir >nul', 'node --version', 'git log --oneline -5', 'a => b', 'echo "->"', 'git commit -m x']
  expect(yes.filter((c) => !risky(c))).toEqual([])
  expect(no.filter((c) => risky(c))).toEqual([])
})

type Call = { argv: readonly string[]; env?: Record<string, string>; stdin?: string; cwd?: string }
// A fake git: `status` prints what the test gives; every other call succeeds and prints a hash.
function fakeGit(status: () => string) {
  const calls: Call[] = []
  const run = (argv: readonly string[], i: { env?: Record<string, string>; stdin?: string; cwd?: string } = {}) => {
    calls.push({ argv, ...i })
    if (argv[1] === 'rev-parse') return Promise.resolve({ exitCode: 0, stdout: '/repo\n' })
    if (argv[1] === 'status') return Promise.resolve({ exitCode: 0, stdout: status() })
    return Promise.resolve({ exitCode: 0, stdout: `${argv[1]}-hash\n` })
  }
  return { calls, run }
}

test('a clean tree saves nothing and costs one status after the first look', async () => {
  const g = fakeGit(() => '')
  expect(await snapshot(g.run, () => Promise.resolve({ size: 1, mtimeMs: 1 }), '/clean', '/tmp/i', 'rm x')).toBeUndefined()
  expect(await snapshot(g.run, () => Promise.resolve({ size: 1, mtimeMs: 1 }), '/clean', '/tmp/i', 'rm x')).toBeUndefined()
  expect(g.calls.map((c) => c.argv[1])).toEqual(['rev-parse', 'status', 'status'])
})

test('a dirty tree is saved through a temporary index, with no optional locks, and the same state is not saved twice', async () => {
  let mtime = 1
  const g = fakeGit(() => ' M src/a.ts\0?? new.txt\0?? big.bin\0 D gone.ts\0')
  const stat = (p: string) => (p.endsWith('gone.ts') ? Promise.reject(new Error('ENOENT')) : Promise.resolve({ size: p.endsWith('big.bin') ? 50 * 1024 * 1024 : 10, mtimeMs: mtime }))
  expect(await snapshot(g.run, stat, '/dirty', '/tmp/i', 'echo x > src/a.ts')).toBe('commit-tree-hash')
  const add = must(g.calls.find((c) => c.argv[1] === 'add'))
  // The changed, the new and the deleted file; the 50 MB new file is left out.
  expect(must(add.stdin).split('\0')).toEqual(['src/a.ts', 'new.txt', 'gone.ts'])
  expect(add.env).toMatchObject({ GIT_INDEX_FILE: '/tmp/i', GIT_OPTIONAL_LOCKS: '0', GIT_LITERAL_PATHSPECS: '1' })
  expect(g.calls.every((c) => c.env?.['GIT_OPTIONAL_LOCKS'] === '0' && c.cwd === '/repo' || c.argv[1] === 'rev-parse')).toBe(true)
  expect(must(g.calls.find((c) => c.argv[1] === 'update-ref')).argv).toEqual(['git', 'update-ref', '--create-reflog', '-m', 'echo x > src/a.ts', 'refs/makarasty/snapshot', 'commit-tree-hash'])
  // Nothing changed on disk: one status, no save. A file touched again: saved again.
  const n = g.calls.length
  expect(await snapshot(g.run, stat, '/dirty', '/tmp/i', 'mv a b')).toBeUndefined()
  expect(g.calls.slice(n).map((c) => c.argv[1])).toEqual(['status'])
  mtime = 2
  expect(await snapshot(g.run, stat, '/dirty', '/tmp/i', 'mv a b')).toBe('commit-tree-hash')
})

test('outside git, or with no commit yet, nothing is saved and nothing fails', async () => {
  const none = () => Promise.resolve({ exitCode: 128, stdout: '' })
  expect(await snapshot(none, () => Promise.resolve({ size: 1, mtimeMs: 1 }), '/nogit', '/tmp/i', 'rm x')).toBeUndefined()
  const g = fakeGit(() => '?? a\0')
  const unborn = (argv: readonly string[], i?: object) => (argv[1] === 'read-tree' ? Promise.resolve({ exitCode: 128, stdout: '' }) : g.run(argv, i))
  expect(await snapshot(unborn, () => Promise.resolve({ size: 1, mtimeMs: 1 }), '/unborn', '/tmp/i', 'rm x')).toBeUndefined()
  expect(g.calls.some((c) => c.argv[1] === 'update-ref')).toBe(false)
})

test('hook: a risky line is saved for before it runs, a safe one is not, and a failing git never blocks the call', async ($, on) => {
  const order: string[] = []
  on('tool.call', () => { order.push('ran'); return { result: 'ok' } })
  mock.env(on, { TEMP: '/tmp' })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/hookrepo' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 3, mtimeMs: 7, isLink: false } }))
  on('fs.exists', () => ({ value: true }))
  let broken = false
  on('process.run', (_$, e) => {
    const argv = e.argv
    order.push(must(argv[1]))
    if (broken) return { deny: 'spawn git ENOENT' }
    return { value: { exitCode: 0, stdout: argv[1] === 'status' ? ' M a.ts\0' : argv[1] === 'rev-parse' ? '/hookrepo\n' : 'h\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  expect(await $.tool.call({ tool: 'Bash', command: 'git status' })).toEqual({ result: 'ok' })
  expect(order).toEqual(['ran'])
  order.length = 0
  expect(await $.tool.call({ tool: 'Bash', command: 'echo x > a.ts' })).toEqual({ result: 'ok' })
  // The scratch index is removed after the save (it was 102 files in %TEMP%), then the call runs.
  expect(order).toEqual(['rev-parse', 'status', 'read-tree', 'add', 'write-tree', 'commit-tree', 'update-ref', '-e', 'ran'])
  broken = true
  order.length = 0
  expect(await $.tool.call({ tool: 'PowerShell', command: 'Set-Content b.ts x' })).toEqual({ result: 'ok' })
  expect(order.at(-1)).toBe('ran')
})

test('hook: git commit is saved for when a pre-commit hook exists (8edf5ce2, 2026-12-02), and not when none does', async ($, on) => {
  mock.env(on, { TEMP: '/tmp', MAKARASTY_PUSH_WAVE: 'off' }) // push-wave asks git for the branch after a commit; only the snapshot's own calls count here
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/commitrepo' }))
  mock.clock(on, { now: 1_000_000 })
  let hook = true
  on('fs.stat', (_$, e) => (e.path.replaceAll('\\', '/').endsWith('hooks/pre-commit') && !hook ? { deny: 'ENOENT' } : { value: { kind: 'file', size: 3, mtimeMs: 9, isLink: false } }))
  on('fs.exists', () => ({ value: true }))
  on('tool.call', () => ({ result: 'ok' }))
  const order: string[] = []
  on('process.run', (_$, e) => {
    const argv = e.argv
    order.push(argv.includes('--git-path') ? 'git-path' : must(argv[1]))
    const out = argv.includes('--git-path') ? '/commitrepo/.git/hooks/pre-commit\n' : argv[1] === 'status' ? ' M a.ts\0' : argv[1] === 'rev-parse' ? '/commitrepo\n' : 'h\n'
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.tool.call({ tool: 'Bash', command: 'git commit -m "x" -- a.ts' })
  expect(order.slice(0, 3)).toEqual(['git-path', 'rev-parse', 'status'])
  expect(order).toContain('update-ref')
  hook = false
  order.length = 0
  await $.tool.call({ tool: 'Bash', command: 'git -C /commitrepo commit -m y' })
  expect(order).toEqual(['git-path'])
})

test('hook: each call has an index of its own, so one call never deletes the index another is building (2026-12-01)', async ($, on) => {
  mock.env(on, { TEMP: '/tmp' })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/idxrepo' }))
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 3, mtimeMs: mtime, isLink: false } }))
  on('fs.exists', () => ({ value: true }))
  const indexes: string[] = []
  on('tool.call', () => ({ result: 'ok' }))
  on('process.run', (_$, e) => {
    const argv = e.argv
    if (argv[1] === 'read-tree') indexes.push(must(e.init?.env?.['GIT_INDEX_FILE']))
    return { value: { exitCode: 0, stdout: argv[1] === 'status' ? ' M a.ts\0' : argv[1] === 'rev-parse' ? '/idxrepo\n' : 'h\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.tool.call({ tool: 'Bash', command: 'echo x > a.ts' })
  mtime = 2
  await $.tool.call({ tool: 'Bash', command: 'echo y > a.ts' })
  expect(indexes).toHaveLength(2)
  expect(new Set(indexes).size).toBe(2)
  expect(indexes.every((i) => /^\/tmp\/makarasty-snapshot-s1-\w+\.index$/u.test(i))).toBe(true)
})

test('a key or password on the line does not reach the commit message', async () => {
  const key = `ghp_${'Ab3dEf7hJk'.repeat(4)}`
  const g = fakeGit(() => '?? a\0')
  await snapshot(g.run, () => Promise.resolve({ size: 1, mtimeMs: 1 }), '/secret', '/tmp/i', `TOKEN=${key} curl -H "Authorization: Bearer abc.def" https://u:hunter2@host/x --password s3cr3t > out`)
  const msg = must(g.calls.find((c) => c.argv[1] === 'commit-tree')).argv.at(-1) ?? ''
  expect([key, 'abc.def', 'hunter2', 's3cr3t'].filter((s) => msg.includes(s))).toEqual([])
  expect(redact('mv src/token.ts b; echo "$TOKEN" > x')).toBe('mv src/token.ts b; echo "$TOKEN" > x')
})
