import { expect, test } from 'claude-code/testing'
import { denial as gitDenial } from './git-guard.ts'
import { denial as deleteDenial } from './delete-guard.ts'
import { denial as killDenial } from './kill-guard.ts'
import { denial as systemDenial } from './system-guard.ts'
import { denial as pathDenial } from './path-guard.ts'
import { denial as objectDenial } from './object-guard.ts'

// Commands from real sessions that once made a guard throw (and the hook then let the line through), and the shapes around them.
const REAL = [
  'cd C:/wtRM20; for d in "" frontend server; do src="C:/x/$d/node_modules"; dst="C:/wtRM20/$d/node_modules"; cmd //c mklink //J "$(cygpath -w "$dst")" "$(cygpath -w "$src")"; done; ls C:/wtRM20/node_modules/.bin | wc -l',
  'cd /c/repo; H=$(git rev-parse HEAD); git worktree add /c/wtpush/a $H >/dev/null 2>&1; echo "wt rc=$?"; R=$(pwd -W); for d in a b; do cmd //c mklink //J "C:\\\\wtpush\\\\$d\\\\node_modules" "$(cygpath -w "$R/node_modules")" >/dev/null 2>&1; done',
  'cmd /c "dir /a /-c C:\\ | findstr /i ""sys pagefile hiberfil swapfile"""; Get-CimInstance Win32_PageFileUsage | Select Name; vssadmin list shadowstorage 2>$null | Select-String "Used|Allocated"',
  'node -e "const o=require(\'os\');console.log(o.freemem())"; powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'node.exe\'\\" | Where-Object { $_.CommandLine -match \'tsc\' }"',
  'bash -c "echo \\"$(git status) \\"$(date)\\"\\""', "sh -c 'x=\"$(echo \"a b\")\"; git status'", 'git stash && cmd //c "echo \\"$(cygpath -w \\"$x\\")\\""',
]
const BITS = ["'", '"', '`', '$(', ')', '(', '{', '}', '|', ';', '&', '<<', '<<<', '\n', '\u0001', '\u00010\u0001', '\u0002', '\u0003', '\u0004', '\u0005', '\\', '<(', '$', '${IFS}', ' -c ', ' cmd //c ', ' bash -c ', ' git ', ' <<EOF\n', '\nEOF\n', '[object Object]']
const ENV = { cwd: 'C:\\Users\\dev\\proj', home: 'C:\\Users\\dev', tmp: 'C:\\Users\\dev\\AppData\\Local\\Temp' }

// Every guard on one line, in both shells; the names of the ones that threw.
function threw(c: string): string[] {
  const out: string[] = []
  for (const tool of ['Bash', 'PowerShell']) {
    for (const [name, run] of [['git', () => gitDenial(c, false, tool, { cwd: ENV.cwd, tmp: [ENV.tmp] })], ['delete', () => deleteDenial(c, tool, ENV, [])],
      ['kill', () => killDenial(c, false, tool)], ['system', () => systemDenial(c, false, tool)], ['path', () => pathDenial(c, false)], ['object', () => objectDenial(c, false, tool)]] as const) {
      try { run() } catch { out.push(`${name}/${tool}`) }
    }
  }
  return out
}

test('no guard throws on the real commands that once made one throw, or on random edits of them', () => {
  expect(REAL.flatMap(threw)).toEqual([])
  let seed = 7
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const bad: string[] = []
  for (let i = 0; i < 1500; i++) {
    let c = REAL[rnd(REAL.length)] ?? ''
    for (let k = 0, m = 1 + rnd(4); k < m; k++) {
      const at = rnd(c.length + 1)
      c = rnd(3) === 0 ? c.slice(0, at) + c.slice(at + 1 + rnd(5)) : c.slice(0, at) + (BITS[rnd(BITS.length)] ?? '') + c.slice(at)
    }
    if (threw(c).length) bad.push(c)
  }
  expect(bad.slice(0, 3)).toEqual([])
})

test('the nested mklink line is still read: a git discard after it is refused', () => {
  expect(gitDenial(`${REAL[0] ?? ''}; git stash`, false, 'Bash', {})).toContain('git-guard')
  expect(gitDenial(REAL[0] ?? '', false, 'Bash', {})).toBeNull()
  expect(gitDenial(REAL[1] ?? '', false, 'Bash', {})).toBeNull()
})
