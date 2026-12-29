import { expect, mock, test } from 'claude-code/testing'
import { objectIn } from './object-guard.ts'

test('a command with an object in place of its text is found, as real scripts sent it', () => {
  for (const c of ["cd 'C:/x' && [object Object]", '[object Object]', "export A='b'; [object Object]",
    "cd 'C:/x' && (node tools/heavy.mts bash _tmp/fin'[object Object]'.sh > _tmp/fin'[object Object]'.log 2>&1; echo \"EXIT $?\") &",
    'echo [object Promise]', "grep -c x a.txt; node '[object Object]'"]) expect([c, objectIn(c, 'Bash') !== null]).toEqual([c, true])
  expect(objectIn('Set-Location "C:\\x\\"; node [object Object]', 'PowerShell')).toBe('[object Object]')
})

test('the word as text runs: double quotes, a heredoc, a longer or nested quoted text, a search', () => {
  for (const c of ['cat "fin[object Object].log"', "git commit -m 'fix: a sentence, not [object Object]'", "cat > a.md <<'EOF'\nshows [object Object]\nEOF",
    "rg -l '[object Object]' src", "cat a.log | grep -F '[object Object]'", 'git status', "agent-browser eval 'document.body.innerText.includes('\\''[object Object]'\\'')'",
    "agent-browser eval \"document.body.innerText.includes('[object Object]')\""]) expect([c, objectIn(c, 'Bash')]).toEqual([c, null])
})

test('hook: the call is refused with the way to write it; a clean one runs', async ($, on) => {
  mock.env(on, { OS: 'Linux' })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.root', () => ({ value: '/work' }))
  on('session.messages', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.list', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('tool.call', () => ({ result: 'ran' }))
  expect((await $.tool.call({ tool: 'Bash', command: "node check'[object Object]'.mjs" })).deny).toContain('String(n)')
  expect((await $.tool.call({ tool: 'Bash', command: 'node check1.mjs' })).deny).toBeUndefined()
})
