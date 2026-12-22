import { expect, mock, test } from 'claude-code/testing'
import { check, denial, TOOLS } from './kill-guard.ts'
import { must } from './narrow.mts'

const BLOCK = ['taskkill /IM node.exe', 'taskkill /F /IM node.exe', 'taskkill /f /im node.exe /t', 'taskkill //F //IM node.exe', 'taskkill.exe /IM chrome.exe',
  'taskkill /FI "IMAGENAME eq node.exe"', 'taskkill /F /FI "WINDOWTITLE eq x"', 'pkill node', 'pkill -f vite', 'killall node', 'sudo killall -9 node',
  'kill $(pgrep node)', 'kill -9 `pidof node`', 'pgrep -f vite | xargs kill', 'pgrep node | xargs kill -9',
  'cmd /c "taskkill /F /IM node.exe"', 'cmd /c taskkill /IM node.exe', 'powershell -Command "Stop-Process -Name node -Force"', 'bash -c "pkill node"',
  "pwsh -c 'Get-Process node | Stop-Process'", 'echo $(pkill node)', 'cd x && pkill node', 'npm test; taskkill /IM node.exe', 'timeout 5 pkill node',
  'bash <<EOF\npkill node\nEOF', '"taskkill" /IM node.exe',
  // Review round 2: each of these once returned null.
  'cmd //c taskkill //IM node.exe', 'cmd /k taskkill /IM node.exe', 'taskkill /F /FI "IMAGENAME eq node.exe" /T',
  'ps aux | grep vite | awk \'{print $2}\' | xargs kill', 'kill $(ps aux | grep vite | awk \'{print $2}\')', 'kill "$(pgrep -f vite)"', 'kill -9 $(pidof node)',
  'cat <<EOF | sh\npkill node\nEOF', 'bash -s <<EOF\npkill node\nEOF', 'cat <<EOF | bash -s\ntaskkill /IM node.exe\nEOF',
  'pgrep node | xargs -r kill', 'pgrep -f vite | xargs -r kill -9', 'ps aux | grep vite | awk \'{print $2}\' | xargs -r kill -9', 'pgrep node | xargs -t kill',
  'xargs -r kill < <(pgrep node)', 'pgrep node | xargs -n 1 kill', 'pgrep node | xargs -I {} kill {}',
  'echo "a <<b"\npkill node', 'echo $((1<<2))\ntaskkill /IM node.exe', 'x=$((1<<3))\nkillall node', "echo 'a <<b'\npkill node", 'cat <<EOF\nno end\npkill node',
  'sudo -u root pkill node', 'timeout -s KILL 5 pkill node', 'timeout 5 taskkill /IM node.exe', 'env -u X pkill node', 'nice -n 5 killall node', 'FOO=1 sudo pkill node']
const BLOCK_PS2 = ['Stop-Process -Id (Get-Process node).Id -Force', 'Stop-Process -Id $(Get-Process node).Id', 'Stop-Process -Id (gps node).Id',
  'Get-Process node | ForEach-Object { Stop-Process -Id $_.Id }', 'Get-Process node | % { Stop-Process -Id $_.Id -Force }', 'gps node | foreach { spps $_.Id }',
  'Get-Process node | ForEach-Object { $_.Id } | Stop-Process', 'ps node | Stop-Process', 'taskkill /F /FI "IMAGENAME eq node.exe"', 'sudo -u x Stop-Process -Name node']
const BLOCK_PS = ['Stop-Process -Name node', 'Stop-Process -Name node -Force', 'Stop-Process -name:node', 'Stop-Process -N node', 'spps -Name node', 'kill -Name node',
  'Get-Process node | Stop-Process', 'Get-Process node | Stop-Process -Force', 'gps node | spps', 'Get-Process | Where-Object { $_.Name -like "node*" } | Stop-Process -Force',
  'Get-Process -Name node | Stop-Process', 'Get-Process node,chrome | Stop-Process', 'if ($x) { Stop-Process -Name node }', 'taskkill /IM node.exe', 'pkill node']
const TREE_BLOCK = ['taskkill /PID 4242 /T', 'taskkill /F /T /PID 4242', 'taskkill /pid 4242 /t /f', 'taskkill /PID 4242 /t', 'taskkill -T -PID 4242', 'taskkill //F //PID 4242 //T',
  'taskkill /FI "PID eq 4242" /T', 'cmd /c "taskkill /PID 4242 /T /F"', 'cmd //c taskkill //PID 4242 //T']
const ALLOW = ['taskkill /PID 4242', 'taskkill /PID 4242 /F', 'taskkill //F //PID 4242', 'taskkill /?', 'kill 4242', 'kill -9 4242',
  'kill -TERM 4242 4243', 'kill %1', 'kill -l', 'pgrep node', 'pgrep -f vite | head', 'ps aux | grep node', 'echo pkill node', 'echo "taskkill /IM node.exe"',
  "git commit -m 'stop using taskkill /IM'", 'git commit -F - <<EOF\ntaskkill /IM node.exe\nEOF', 'grep -rn pkill src', 'cat killall.txt', 'npm run kill-port', 'killport 3000',
  'cmd /c "taskkill /PID 4242 /F"', 'powershell -Command "Stop-Process -Id 4242 -Force"', 'bash -c "kill 4242"', 'cd x && kill 4242', 'netstat -ano | grep 3000',
  'taskkill /FI "PID eq 4242"', 'taskkill /F /FI "PID eq 4242"', 'taskkill /PID 4242 /FI "STATUS eq RUNNING"', 'cmd //c taskkill //PID 4242 //F', 'sudo -u root kill 4242',
  'timeout -s KILL 5 kill 4242', 'netstat -ano | grep :3000 | awk \'{print $5}\' | xargs kill', 'kill $(lsof -t -i:3000)', 'cat <<EOF | tee out.txt\npkill node\nEOF',
  'bash -s <<EOF\nkill 4242\nEOF',
  'echo "it\'s" && git commit -F - <<EOF\npkill node is the old way\nEOF', 'git commit -m "don\'t" && cat <<EOF > n.md\ntaskkill /IM node.exe was bad\nEOF',
  "echo 'say \"hi\"' && cat <<EOF > n.md\npkill node\nEOF"]
const ALLOW_PS = ['Stop-Process -Id 4242', 'Stop-Process -Id 4242 -Force', 'Stop-Process -Id:4242', 'Stop-Process 4242', 'Stop-Process -Id 4242, 4243', 'spps -Id 4242', 'kill 4242',
  'Get-Process -Id 4242 | Stop-Process', 'Get-Process -Id 4242 | Stop-Process -Force', '(Get-NetTCPConnection -LocalPort 3000).OwningProcess | Stop-Process',
  'Get-NetTCPConnection -LocalPort 3000 | Select-Object -ExpandProperty OwningProcess | Stop-Process -Id $_', 'Stop-Process -Id $pid', 'foreach ($p in $ids) { Stop-Process -Id $p }',
  'Get-Process node', 'Get-Process node | Select-Object Id,CommandLine', 'taskkill /PID 4242 /F', 'taskkill /F /PID 4242',
  'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | Select ProcessId,CommandLine', 'Write-Output "Stop-Process -Name node"',
  'Get-Process node | Where-Object { $_.Id -eq 4242 } | Stop-Process', 'Get-Process | ? { $_.Id -eq 4242 } | ForEach-Object { Stop-Process -Id $_.Id }',
  'Get-Process -Id 4242 | ForEach-Object { Stop-Process -Id $_.Id }', 'Stop-Process -Id (Get-Process -Id 4242).Id', 'taskkill /FI "PID eq 4242"',
  'Get-NetTCPConnection -LocalPort 3000 | ForEach-Object { Stop-Process -Id $_.OwningProcess }']

test('kill by name is refused, in Bash and PowerShell, direct or through a nested shell', () => {
  expect(BLOCK.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(BLOCK_PS.filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
  expect(BLOCK_PS2.filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
})

test('taskkill /T (tree kill) is refused even with a PID, in any case and dash form', () => {
  expect(TREE_BLOCK.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('taskkill /PID 4242 /T', 'PowerShell')).toContain('whole child tree')
  // The way out the refusal names runs.
  expect(check('taskkill /PID 4242 /T', 'PowerShell')).toContain('ParentProcessId=<n>')
  expect([check('taskkill //PID 4242 //PID 4243 //F'), check('taskkill /PID 4242 /PID 4243 /F', 'PowerShell'), check('Stop-Process -Id 4242,4243', 'PowerShell')]).toEqual([null, null, null])
  expect(denial('taskkill /PID 4242 /T /F', false)).toContain('taskkill /PID <n> /PID <child> /F')
  expect(denial('taskkill /PID 4242 /T /F', true)).toBeNull()
})

test('a long hostile line is read in linear time', () => {
  const t = Date.now()
  for (const c of ['<<a '.repeat(50000), '<<a\n'.repeat(20000), '$('.repeat(20000), '`a'.repeat(20000), '{ '.repeat(30000), '| '.repeat(30000)]) check(c)
  expect(Date.now() - t).toBeLessThan(6000) // quadratic here is minutes; 2 s flaked on a loaded box
})

test('kill by PID is allowed, and so is text that only mentions a kill command', () => {
  expect(ALLOW.filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(ALLOW_PS.filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
})

test('the refusal says how to kill by PID, and the switch turns the guard off', () => {
  const m = must(denial('taskkill /F /IM node.exe', false))
  expect(m).toContain('taskkill /PID <n> /F')
  expect(m).toContain('Stop-Process -Id <n>')
  expect(m).toContain('MAKARASTY_KILL_GUARD=off')
  expect(denial('taskkill /F /IM node.exe', true)).toBeNull()
  expect(denial('git status', false)).toBeNull()
  expect(denial('taskkill /PID 4242 /F', false)).toBeNull()
})

test('Monitor is a shell: its command is read like Bash', () => {
  expect(TOOLS.test('Monitor')).toBe(true)
  expect(denial('taskkill /IM node.exe', false, 'Monitor')).toContain('taskkill')
  expect(denial('taskkill //PID 12 //F', false, 'Monitor')).toBeNull()
})

// Review round 3: text that quotes a kill command is no command; the PowerShell positional form and by-name lookups are.
test('a kill command quoted in single quotes or a PowerShell here-string is text, a real substitution still runs', () => {
  const TEXT = ["git commit -m 'docs: never `pkill node`'", "echo '`taskkill /IM node.exe` is bad' >> notes.md", "git commit -m 'docs: never $(pkill node)'",
    "git commit -m \"it's\" -m 'x `pkill node`'"]
  expect(TEXT.filter((c) => (check(c) ?? '') !== '')).toEqual([])
  const TEXT_PS = ["$t = @'\nnotes: `Stop-Process -Name node` is refused\n'@", "Write-Output 'use `kill -Name x`'", "git commit -m @'\nit's `Stop-Process -Name node`\n'@",
    'git commit -m "docs: `Stop-Process -Name node`"']
  expect(TEXT_PS.filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
  expect(['echo $(pkill node)', 'echo "$(pkill node)"', 'echo "it\'s" `pkill node`', "echo 'a' $(pkill node)"].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('echo $(Stop-Process -Name node)', 'PowerShell')).not.toBeNull()
})

test('powershell with its command as the first bare word, or an abbreviated -Command, is read; -ProcessName and ps -C are by name', () => {
  expect(['powershell Stop-Process -Name node', 'powershell.exe "Stop-Process -Name node"', 'pwsh -NoProfile Stop-Process -Name node', 'powershell -Com "Stop-Process -Name node"',
    'powershell -ExecutionPolicy Bypass -NoProfile Stop-Process -Name node', 'cmd //c taskkill //IM node.exe',
    'kill -9 $(ps -C node -o pid=)', 'ps -C node -o pid= | xargs kill'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['Stop-Process -ProcessName node', 'Stop-Process -ProcessName:node', 'spps -Pr node'].filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
  expect(['powershell Stop-Process -Id 4242', 'powershell -File x.ps1', 'powershell -NoProfile -Command "Stop-Process -Id 4242"', 'ps -C node'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('taskkill /T on one explicit PID stays refused: the child tree can hold other sessions\' processes (the header\'s reason)', () => {
  expect(check('taskkill //PID 31396 //F //T')).toContain('child tree')
  expect(check('taskkill //PID 31396 //F')).toBeNull()
})

// The owner's kill-after limit on a long run: the tree it started itself (seen refused in four real transcripts).
const OWN_START = [
  "cd C:/x; $p = Start-Process node -ArgumentList 'tools/a.mjs','boot' -NoNewWindow -PassThru -RedirectStandardOutput C:/o.txt; if (-not $p.WaitForExit(1500000)) { taskkill /pid $p.Id /T /F; \"KILLED\" }; Get-Content C:/o.txt -Tail 25",
  "$p = Start-Process -FilePath node -ArgumentList 'a.mjs','--full' -NoNewWindow -PassThru -RedirectStandardOutput \"$env:TEMP/f.out\"; if (-not $p.WaitForExit(900000)) { taskkill /PID $p.Id /T /F | Out-Null; 'TIMEOUT' } else { \"EXIT $($p.ExitCode)\" }",
  "$p = Start-Process node -PassThru; if (!$p.WaitForExit(600000)) { Stop-Process -Id $p.Id -Force }",
  'npm test & pid=$!; sleep 600; kill $pid',
  'npm test & pid=$!; sleep 600; taskkill //PID $pid //T //F',
]
const OWN_NEAR = [
  '$p = Start-Process node -PassThru; taskkill /IM node.exe /F',
  '$p = Start-Process node -PassThru; taskkill /PID 4242 /T /F',
  '$p = Get-Process node; taskkill /PID $p.Id /T /F',
  '$p = Start-Process node; taskkill /PID $p.Id /T /F',
  '$p = Start-Process node -PassThru; taskkill /PID $q.Id /T /F',
  'taskkill /PID $p.Id /T /F',
  'npm test & pid=$!; taskkill //PID $other //T //F',
  '$p = Start-Process node -PassThru; $p = Get-Process node | Select-Object -First 1; taskkill /PID $p.Id /T /F',
  'npm test & pid=$!; pid=$(pgrep node); taskkill //PID $pid //T //F',
  'npm test & pid=$!; pid=$(pgrep node); kill -9 $pid',
  'npm test & pid=$!; pid=`pidof node`; kill "$pid"',
]

test('a tree kill of a process the same command started is allowed; by name, a literal PID or an unstarted variable stays refused', () => {
  expect(OWN_START.slice(0, 3).filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
  expect(OWN_START.slice(3).filter((c) => (check(c, 'Bash') ?? '') !== '')).toEqual([])
  expect(OWN_NEAR.filter((c) => (check(c, c.includes('$!') ? 'Bash' : 'PowerShell') ?? '') === '')).toEqual([])
})

test('only a PowerShell single-quoted here-string is text: an expandable @".."@ runs its subexpression, in either shell', () => {
  expect(check('git commit -m @"\nfix\n$(Stop-Process -Name node)\n"@', 'PowerShell')).not.toBeNull()
  expect(check('echo @"$(pkill node)"@')).not.toBeNull()
  expect(check('echo @"`pkill node`"@')).not.toBeNull()
  expect(check("git commit -m @'\nnotes `Stop-Process -Name node` $(pkill node)\n'@", 'PowerShell')).toBeNull()
})

test('an unknown PowerShell option with a value does not hide -Command', () => {
  expect(['pwsh -SettingsFile s.json -Command "Stop-Process -Name node"', 'powershell -PSConsoleFile x.psc1 -Command "Stop-Process -Name node"'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['pwsh -SettingsFile s.json -Command "Stop-Process -Id 4242"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Audit round: the person's terminal is guarded too.
test('hook: the terminal tool is read as Bash and as PowerShell', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off' })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:/work/app' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  const call = (command: string) => $.tool.call({ tool: 'mcp__terminal__run_in_terminal', command })
  expect(await call('taskkill /IM node.exe')).toEqual({ deny: expect.stringContaining('kill-guard') })
  expect(await call('Stop-Process -Name node')).toEqual({ deny: expect.stringContaining('kill-guard') })
  expect(await call('taskkill /PID 4242 /F')).toEqual({ result: 'ok' })
})

test('a package launcher, rtk or script in front of a kill by name does not hide it; the same wrappers in front of a kill by PID run', () => {
  expect(['rtk pkill node', 'rtk.exe taskkill /IM node.exe', 'npx pkill node', 'bunx killall node', 'pnpm exec taskkill /IM node.exe', 'yarn dlx pkill node', 'uv run pkill node', 'uvx pkill node',
    'bun x pkill node', 'poetry run pkill node', 'pipenv run killall node', 'script -qc "pkill node" /dev/null'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['rtk kill 4242', 'npx kill-port 3000', 'pnpm exec taskkill /PID 4242 /F', 'uv run pytest', 'script -qc "kill 4242" /dev/null', 'bun x vitest'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a kill word joined from quotes, backslashes or $IFS is read as the word it makes', () => {
  expect(["p''kill node", 'pk""ill node', 'p\\kill node', 'pkill${IFS}node', 'pkill$IFS$9node', 'task\\kill /IM node.exe'].filter((c) => (denial(c, false) ?? '') === '')).toEqual([])
  expect(["p''kill-not", 'echo p\\kill node', 'kill${IFS}4242', 'kill 4242'].filter((c) => (denial(c, false) ?? '') !== '')).toEqual([])
})

test('a kill after then, do, else or while is read; the same words around a kill by PID run; the lexer\'s control marks in the line are blanks', () => {
  expect(['if pgrep node; then pkill node; fi', 'if true; then killall node; else echo no; fi', 'while true; do pkill vite; done', 'for i in 1 2; do taskkill /IM node.exe; done'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['if pgrep node; then kill 4242; fi', 'while true; do kill 4242; done'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['pkill\u00010\u0001 node', '\u00019\u0001; pkill node'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

// Final red-team round: the depth cap, a heredoc in a commit message, npm exec, kill -1.
test('past the nesting cap a line that still names a kill command is refused; the same depth without one runs', () => {
  expect(['eval eval eval eval eval pkill node', ': $(: $(: $(: $(: $(pkill node)))))', 'eval eval eval eval eval taskkill /IM node.exe'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['eval eval eval eval eval echo hi', ': $(: $(: $(: $(: $(date)))))'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a commit-message heredoc inside "$( )" that quotes a kill is text; the same text in a heredoc fed to a shell is code', () => {
  expect(["git commit -m \"$(cat <<'EOF'\nfix: no more `taskkill /IM node.exe` or `pkill node`\nEOF\n)\"", "git commit -F - <<'EOF'\n`pkill node`\nEOF"].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(["echo \"$(bash <<'EOF'\npkill node\nEOF\n)\"", "git commit -m \"$(cat <<'EOF'\nx\nEOF\n)\" && pkill node"].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('npm exec and winpty in front of a kill by name do not hide it; kill -1 is every process', () => {
  expect(['npm exec -- pkill node', 'npm x pkill node', 'winpty taskkill /IM node.exe', 'cross-env A=1 pkill node', 'dotenv -- killall node', 'kill -9 -1', 'kill -1', 'kill -s KILL -1', 'kill -9 -- -1'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['npm exec -- tsc', 'npm run kill-port', 'winpty bash', 'kill 4242', 'kill -9 4242', 'kill -l', 'kill -0 4242'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// 2026-12-01: one shared heredoc reader. A shell named by path, with .exe or a closing quote, or fed a here-string, still runs its body.
test('a heredoc or here-string fed to a shell by path, .exe or a quoted path is code; fed to a non-shell it is text', () => {
  expect(["/bin/bash <<'EOF'\npkill -f node\nEOF", '/bin/sh <<EOF\npkill node\nEOF', '/usr/bin/bash <<EOF\npkill node\nEOF', 'bash.exe <<EOF\npkill node\nEOF',
    "\"C:\\Program Files\\Git\\bin\\bash.exe\" <<'EOF'\npkill -f node\nEOF", 'bash <<< "pkill node"', "sh <<<'taskkill /IM node.exe'", "cat <<< 'pkill node' | bash"].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['cat <<< "pkill node"', "cat <<'EOF'\npkill node\nEOF", 'bash x.sh <<< "pkill node"', 'bash -c "kill 4242" <<< "pkill node"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Reviewed 2026-12-01.
test('a quote or a title that merely ends in a shell name makes no shell; an ANSI-C here-string to a shell is code', () => {
  const body = (b: string): string[] => [`gh issue create --body-file - --title "Guard misses /bin/bash" <<'EOF'\n${b}\nEOF`, `grep -c 'sh' <<EOF\n${b}\nEOF`]
  expect(body('pkill node').filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(["bash <<< $'pkill node'", "'bash' <<'EOF'\npkill node\nEOF"].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('a comment apostrophe or $\'..\' does not pair with a later quote over the kill between them', () => {
  expect(["# don't\npkill node\necho 'done'", "echo $'it\\'s'; pkill node; echo 'x'"].filter((c) => check(c) === null)).toEqual([])
  expect(check("# don't pkill node\nkill 4242 # not 'pkill'")).toBeNull()
})
