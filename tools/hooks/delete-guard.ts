import type { Register } from 'claude-code'
import { must, filled, asText, field } from './narrow.mjs'
import { commandIndex, failClosed, flat as spelled, head as joined, isWrapper, splitIfs } from './shell-words.ts'

// Refuses recursive deletes that reach past a named folder inside the project: `rm -rf ..`, `Remove-Item -Recurse *`,
// `rd /s C:\`, `find / -delete`. One mistyped or empty path takes the project, the home folder or a drive with it, and
// no undo exists. Shape borrowed from git-guard: a function hook, a small lexer, no process spawned. Allowed on
// purpose: a recursive delete of a path strictly inside the working directory or the OS temp folder
// (`rm -rf node_modules dist`), any non-recursive delete, `git rm -r` (git's own, guarded by git-guard). The person
// can still run anything themselves with `!`.
//
// Claude Code itself already refuses `rm -rf .`, `./*`, `*` and `..`; those rules stay here too (cheap, and other modes and
// agents do not have them). The real gaps this guard closes: `.git` and `.git/objects`, `find . -delete`, `cmd /c rd /s /q .`,
// `rm -rf "$PWD"`, and `cd .. && rm -rf <the folder the session runs in>`. `Get-ChildItem | Remove-Item -Recurse` is a gap
// that stays open on purpose: a pipeline's paths cannot be read, and refusing it blocks honest work.
//
// Links are not walked. Measured 2026-10-20 (Git Bash, cmd, PowerShell 5.1.26100): `rm -rf t`, `cmd /c rd /s /q t` and
// `Remove-Item -Recurse -Force t` all unlink a junction inside `t` and leave its target intact; only `git worktree remove`
// follows one (git-guard refuses that). A glob through a link (`Remove-Item -Recurse t\link\*`) does empty the target:
// out of scope.
//
// The ruling: refuse only what can be shown dangerous from the line itself. A path the line does not settle (an unset
// variable, `$1`, `$(ls)`, `$_`), a pipeline (`| xargs rm -rf`, `| Remove-Item -Recurse`) and a folder reached by a computed
// `cd` are allowed, because guessing at them blocks honest work; what the line does settle (`$HOME`, `$PWD`, `~`, literal
// loop lists, literal assignments, `mktemp`, Join-Path of those, `cd` and `pushd`/`popd` with literal folders) is resolved.
// `root`: the outermost folder holding .git at or above cwd (the project, its worktrees inside it), when the hook found one.
export type Env = { cwd: string; home: string; tmp: string; root?: string | undefined }
// Besides the delete commands, pseudo-commands keep what later words depend on, in order: `=` (a variable assignment:
// name, value), `for` (a loop variable and its literal items), `cd` (a change of folder), `deep` (the text past the
// nesting limit, when it holds a delete word), `scope`/`end` (a nested shell or substitution: its cd and assignments end
// with it).
//
// Inline interpreter code is read too (`python -c`, `node -e`, `bun -e`, `deno eval`, `perl -e`, `ruby -e`, a heredoc fed to
// one, PowerShell's `[IO.Directory]::Delete`): a delete call with a literal path (`shutil.rmtree('..')`, `fs.rmSync('.git',
// { recursive: true })`, `FileUtils.rm_rf`) is checked like `rm`, and a command line it hands a shell (`os.system`,
// `subprocess.run([...])`, `execSync`) is read as one. A recursive delete of a folder outside the project that is, or
// directly holds, another git repository is refused in the hook, which may read the disk (`../neighbour-repo`).
//
// Known limits (not code): a `cd` or assignment inside `( ... )` leaks to the commands after it; assignments in a branch
// or loop body are read as always run; `rsync --delete`, `git clean`, a delete inside a script file (`python clean.py`), a
// path the code computes, `mv x /dev/null`, `> file` truncation and `dd` are not deletes this guard reads (snapshot.ts
// saves the project's uncommitted files before such a line); `-exec` bodies are read once, not per file; a Git Bash
// cwd spelled `/c/...` is read as POSIX;
// an 8.3 short temp path (`C:\Users\LONGNA~1\...\Temp`) next to the long spelling of the same folder is two folders
// without a file-system call to join them.
type Cmd = { name: string; args: string[]; ps: boolean }

// Same set as git-guard: `su -c "..."` and `script -qc "..."` take their command line like a shell does.
const SHELL = /(^|[\\/])((ba|z|da|k)?sh|pwsh|powershell|cmd|su|script)(\.exe)?$/iu
const WINSH = /(^|[\\/])(pwsh|powershell|cmd)(\.exe)?$/iu
// bash -c / -lc, powershell -Command (and its prefixes), cmd /c; -EncodedCommand carries base64 UTF-16.
const SHELL_CMD = /^(-\w*c|-c(o(m(m(a(nd?)?)?)?)?)?|\/{1,2}[ck])$/iu // `cmd //c` is Git Bash's spelling of cmd /c
// Windows PowerShell runs the first word past its own options as the command (`powershell Remove-Item -Recurse -Force ..`); -c/-Command, any
// prefix, takes the rest. Returns where the command starts in `w`, or -1 (-File, -EncodedCommand: read apart).
const psStart = (w: string[], from = 0): number[] => {
  const out: number[] = []
  for (let k = from; k < w.length; k++) {
    if (/^-c(o(m(m(a(nd?)?)?)?)?)?$/iu.test(must(w[k]))) return [...out, k + 1] // the options end here; a later -c is the command's own
    if (/^-(f(ile)?|e(c|nc\w*)?)$/iu.test(must(w[k]))) return out
    if (!must(w[k]).startsWith('-')) return [...out, k]
    if (/^-(no\w*|sta|mta|l(ogin)?)$/iu.test(must(w[k]))) continue
    if (/^-(ex\w*|ep|w\w*|i(f|nputformat)|o(f|utputformat)|v(e\w*)?|conf\w*|settingsfile|psconsolefile|custompipename)$/iu.test(must(w[k]))) k++
    // An unknown option: its next word is its value or the command. Both are read; a guard that checks more is safe.
    else if (w[k + 1] !== undefined && !must(w[k + 1]).startsWith('-')) { out.push(k + 1); k++ }
  }
  return out
}
const ENCODED = /^-e(c|nc[a-z]*)?$/iu
// Node's rimraf and del-cli (and trash) delete recursively without a flag; they unlink links, as rm does.
const NODE_DEL = new Set(['rimraf', 'del-cli', 'trash'])
const DEL = new Set(['rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'find', ...NODE_DEL])
// What `find -exec` may run that deletes.
const RM = new Set(['rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'unlink', 'shred', ...NODE_DEL])
// cmd's rd/rmdir/del take `/s /q` switches; elsewhere `/c` is a path.
const CMD_SWITCH = new Set(['rd', 'rmdir', 'del', 'erase'])
// find tests that narrow what -delete reaches (`-type` alone does not; -maxdepth does with `-type f`, see check).
const NARROWS = /^-(i?name|i?path|i?wholename|i?regex|i?lname|[acm]time|[acm]min|newer\w*|empty|size|user|group|perm|samefile)$/u
// The narrowing tests that take a pattern; a pattern that matches everything narrows nothing.
const PATTERN_TEST = /^-(i?name|i?path|i?wholename|i?regex|i?lname)$/u
// Does a find expression's filter limit what -delete reaches? A test does, but not a negated one (`! -name x`, `-not -path y`
// still take everything else); -maxdepth does with `-type f`, a `( a -o b )` group does when every branch does; at the top
// level only the branch that holds the delete counts. A pattern that matches nearly everything (`*`, `.*`, `*.*`, `?*`) narrows nothing.
function findNarrowed(t: string[]): boolean {
  const andNarrows = (b: string[]): boolean => {
    for (let i = 0; i < b.length; i++) {
      const w = must(b[i])
      if (w === '(') {
        let d = 1, e = i + 1
        for (; e < b.length && d; e++) d += b[e] === '(' ? 1 : b[e] === ')' ? -1 : 0
        if (orNarrows(b.slice(i + 1, e - 1), true)) return true
        i = e - 1
      } else if (NARROWS.test(w) && !/^(!|-not)$/u.test(b[i - 1] ?? '') && (!PATTERN_TEST.test(w) || !/^(\.?\*+|\*\.\*|\?\*|\*\?|\[!\.\]\*|)$/u.test(b[i + 1] ?? ''))) return true
    }
    // `-type l` reaches links only (cleanup's "unlink links first").
    if (b.some((y, k) => y === '-type' && b[k + 1] === 'l' && !/^(!|-not)$/u.test(b[k - 1] ?? ''))) return true
    return b.includes('-maxdepth') && b.some((y, k) => y === '-type' && b[k + 1] === 'f')
  }
  const orNarrows = (b: string[], all: boolean): boolean => {
    const branches: string[][] = [[]]
    let d = 0
    for (const w of b) {
      if (w === '(') d++
      else if (w === ')') d--
      if (!d && /^(-o|-or)$/u.test(w)) branches.push([])
      else must(branches.at(-1)).push(w)
    }
    return all ? branches.every(andNarrows) : andNarrows(must(branches.at(-1)))
  }
  return orNarrows(t, false)
}
// A bare match-all operand (`*`, `./*`, `.\*`, `*.*`, and `.`, `./`): emptied folder after a cd that may have failed.
const MATCHALL = /^(\.[\\/]?|(\.[\\/])?\*(\.\*)?)$/u
// The files of one folder: `*`, `*.*`, `dist/*`.
const MATCHALL_FILES = /^(.*[\\/])?\*(\.\*)?$/u
const DELETISH = /\b(rm|rmdir|rd|del|erase|ri|remove-item|rimraf|del-cli|trash|rmtree|rmSync|rmdirSync|rm_rf|rm_r|remove_tree|removeSync)\b|-delete\b|::Delete\(/iu

// Interpreters whose inline code is read: the options before the code, and the option that carries it.
const INTERP = /^(python[\d.]*|py|pypy[\d.]*|node|nodejs|bun|deno|perl|ruby)$/u
const INTERP_VALUE = /^(-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--env-file|--input-type|-W|-X|-I)$/u
function inlineCode(b: string, rest: string[]): string[] {
  const py = /^(python|py|pypy)/u.test(b), js = /^(node|nodejs|bun)$/u.test(b)
  const carries = py ? /^-[A-Za-z]*c$/u : js ? /^(-e|--eval|-p|--print|-pe)$/u : /^-[A-Za-z]*[eE]$/u
  for (let i = 0; i < rest.length; i++) {
    const a = must(rest[i])
    const eq = js ? /^--(?:eval|print)=([\s\S]*)$/u.exec(a) : null
    if (eq) return [must(eq[1])]
    if (carries.test(a)) return rest[i + 1] === undefined ? [] : [must(rest[i + 1])]
    if (b === 'deno' && a === 'eval') { const c = rest.slice(i + 1).find((y) => !y.startsWith('-')); return c != null && c !== '' ? [c] : [] }
    // A script or module name ends the interpreter's own options: what follows is its argv.
    if (!a.startsWith('-') || a === '-m') return []
    if (INTERP_VALUE.test(a)) i++
  }
  return []
}
// A string literal as code writes it ('x', "x", r'x', a `template` without ${}), or a call that stands for the home folder or
// the working folder.
const LIT_RE = new RegExp(String.raw`\s*(?:[rRbBuU]{0,2}'((?:[^'\\\n]|\\.)*)'|[rRbBuU]{0,2}"((?:[^"\\\n]|\\.)*)"|` + '`([^`$\\\\]*)`' +
  String.raw`|(os\.path\.expanduser\(\s*['"]~['"]\s*\)|(?:pathlib\.)?Path\.home\(\)|(?:require\(\s*['"](?:node:)?os['"]\s*\)|os)\.homedir\(\)|os\.getcwd\(\)|process\.cwd\(\)|(?:pathlib\.)?Path\.cwd\(\)|Deno\.cwd\(\)|Dir\.(?:pwd|home)))\s*`, 'yu')
// The literal arguments at `from`, up to the first one that is not a literal; `end` is where reading stopped.
function literals(s: string, from: number): { vals: string[]; end: number } {
  const vals: string[] = []
  let end = from
  for (;;) {
    LIT_RE.lastIndex = end
    const m = LIT_RE.exec(s)
    if (!m) break
    vals.push(m[4] != null && m[4] !== '' ? (/home|expanduser/iu.test(m[4]) ? '~' : '.') : (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\\\/gu, '\\'))
    end = LIT_RE.lastIndex
    if (s[end] !== ',') break
    end++
  }
  return { vals, end }
}
// Calls that delete what their first argument names: the whole tree (true), one file (false), or the tree only when the code
// passes a recursive option (`fs.rmSync(p, { recursive: true })`, `Deno.remove(p, { recursive: true })`).
const DELETE_CALLS: [RegExp, boolean | 'opt'][] = [
  [/(?<![\w$])(?:shutil\.)?(?:rmtree|remove_tree)\s*\(/gu, true],
  [/\bFileUtils\.(?:rm_rf|rm_r|remove_dir|remove_entry(?:_secure)?|rmtree)\s*\(/gu, true],
  [/(?<![\w$])(?:[\w$]+\.)*(?:rmSync|rmdirSync|rm|rmdir)\s*\(|\bDeno\.remove(?:Sync)?\s*\(/gu, 'opt'],
  [/(?<![\w$])(?:os\.(?:remove|unlink)|(?:[\w$]+\.)*(?:unlinkSync|unlink))\s*\(/gu, false],
]
// Calls that hand a shell a command line, or a program and its argv list.
const SHELL_CALLS = /(?<![\w$])(?:os\.(?:system|popen)|subprocess\.(?:run|call|check_call|check_output|Popen)|(?:[\w$]+\.)*(?:execSync|exec|execFileSync|execFile|spawnSync|spawn)|(?:Kernel\.)?system)\s*\(/gu
function shellLine(s: string, from: number): string | undefined {
  const at = from + must(/^\s*/u.exec(s.slice(from)))[0].length
  if (s[at] === '[') { const l = literals(s, at + 1).vals; return l.length ? requote(l, false) : undefined }
  const first = literals(s, at)
  if (!first.vals.length) return undefined
  // spawn('rm', ['-rf', '..']): the program, then its argv.
  const list = /^\s*\[/u.exec(s.slice(first.end))
  return first.vals.length === 1 && list ? requote([must(first.vals[0]), ...literals(s, first.end + list[0].length).vals], false) : first.vals[0]
}
// Reads interpreter code for deletes; each found delete is pushed as the `rm` it amounts to.
function scanCode(code: string, out: Cmd[], depth: number): void {
  if (depth > 4) { if (DELETISH.test(code)) out.push(mk('deep', [code], false)); return }
  // `{ recursive: true }`, `{"recursive": true}` (JSON style), `recursive=True`, `!0`.
  const rec = /["']?recursive["']?\s*[:=]\s*(?:true\b|True\b|1\b|!0)/u.test(code)
  for (const [re, kind] of DELETE_CALLS) for (const m of code.matchAll(re)) {
    const { vals } = literals(code, m.index + m[0].length)
    if (!vals.length) continue
    // shelljs: rm('-rf', path) takes rm's own flags.
    out.push(mk('rm', must(vals[0]).startsWith('-') ? vals : [...((kind === 'opt' ? rec : kind) ? ['-r'] : []), '--', must(vals[0])], false))
  }
  for (const m of code.matchAll(SHELL_CALLS)) { const line = shellLine(code, m.index + m[0].length); if (line != null && line !== '') nest(line, false, out, depth + 1) }
  for (const m of code.matchAll(/(?<![\w$])(?:Bun\.)?\$`([^`]*)`/gu)) nest((m[1] ?? ''), false, out, depth + 1) // Bun shell, zx
}
// PowerShell's own .NET call: [IO.Directory]::Delete(path, $true) is Remove-Item -Recurse.
const NET_DELETE = /\[(?:System\.)?IO\.(Directory|File)\]::Delete\(\s*(?:'([^']*)'|"([^"]*)")\s*(,\s*\$true)?/giu
const strip = (w: string): string => w.replace(/^["']|["']$/gu, '')
const TEMP_PATH = /^\[(?:system\.)?io\.path\]::gettemppath\(\)$/iu
// What an expression stands for in a path word, or undefined when only the run knows: the working folder (`pwd`), a fresh
// temp folder (`mktemp`), the project root (`git rev-parse --show-toplevel`, the folder of `$0`), the temp folder, or a
// Join-Path of those with a literal name.
function special(inner: string): string | undefined {
  const t = inner.trim()
  if (/^(pwd|get-location)$/iu.test(t)) return '$PWD'
  if (/^mktemp\b/u.test(t)) return '$(mktemp)'
  if (/^git\s+rev-parse\s+--show-toplevel(\s+2>\S+)?$/u.test(t)) return '$(root)'
  // The folder of the running script: somewhere in the project, which one the line does not say.
  if (/\$0|BASH_SOURCE/u.test(t) && /^(dirname\b|cd\b[^;&|]*&&\s*pwd$)/u.test(t)) return '$(inproj)'
  // GetTempPath() ends in a separator, so whatever follows it is a name inside the temp folder.
  if (TEMP_PATH.test(t)) return '$env:TEMP/'
  const plus = /^\[(?:system\.)?io\.path\]::gettemppath\(\)\s*\+\s*(.+)$/iu.exec(t)
  if (plus) return `$env:TEMP/${strip(must(plus[1]))}`
  const j = /^join-path\s+(?:-path\s+)?(\S+)\s+(?:-childpath\s+)?(\S+)$/iu.exec(t)
  if (j) {
    const a = strip(must(j[1])).replace(/^\((.*)\)$/u, '$1')
    return `${/^get-location$/iu.test(a) ? '$PWD' : TEMP_PATH.test(a) ? '$env:TEMP' : a}/${strip(must(j[2]))}`
  }
  return undefined
}
const subst = (inner: string): string => special(inner) ?? '$()'
const mk = (name: string, args: string[], ps: boolean): Cmd => ({ name, args, ps })
// A nested shell's commands run in a scope of their own: its cd and assignments end with it.
function nest(src: string, ps: boolean, out: Cmd[], depth: number): void {
  out.push(mk('scope', [], ps)); lex(src, ps, out, depth); out.push(mk('end', [], ps))
}
// An argv handed on as a command line (find -exec): each word quoted again so a space or `$` in it stays inside the word.
const requote = (ws: string[], ps: boolean): string => ws.map((w) => /^[\w@%+=:,./{}-]+$/u.test(w) ? w : `'${w.replace(/'/gu, ps ? "''" : "'\\''")}'`).join(' ')
// A heredoc on a shell's own stdin is code; one fed to any other command is that command's text.
const SHELL_BEFORE = /(?:^|[\s;&|(/\\])(?:ba|z|da|k)?sh(?:\.exe)?(?:[ \t]+-[\w-]+)*[ \t]*$/u
const INTERP_BEFORE = /(?:^|[\s;&|(/\\])(?:python[\d.]*|py|pypy[\d.]*|node|nodejs|bun|deno(?:[ \t]+run)?|perl|ruby)(?:\.exe)?(?:[ \t]+-[\w-]*)*[ \t]*$/u
// Cuts every heredoc body out of `src` (what follows the marker on its line stays) and hands a body that feeds a shell to
// `code`, one that feeds an interpreter to `script`. The terminator is looked for from each `<<TAG`; after 50 openers
// (`cout << x << y` is one too) the rest is left in place, so a long input costs a bounded number of passes, and more text
// is read, never less.
function heredocs(src: string, code: (body: string) => void, script: (body: string) => void): string {
  let out = '', pos = 0, tries = 0
  const re = /(?<!<)<<(?!<)-?[ \t]*['"]?(\w+)['"]?/gu
  for (let m = re.exec(src); m && tries < 50; m = re.exec(src)) {
    tries++
    const nl = src.indexOf('\n', re.lastIndex)
    if (nl < 0) break
    const end = new RegExp(`\\n[ \\t]*${m[1]}\\b`, 'gu')
    end.lastIndex = nl
    const t = end.exec(src)
    if (!t) continue
    const before = src.slice(Math.max(pos, m.index - 120), m.index)
    if (SHELL_BEFORE.test(before)) code(src.slice(nl + 1, t.index))
    else if (INTERP_BEFORE.test(before)) script(src.slice(nl + 1, t.index))
    out += src.slice(pos, nl) + '\n'
    pos = t.index + t[0].length
    re.lastIndex = pos
  }
  return out + src.slice(pos)
}
const base = (w: string): string => must(w.replace(/\\/gu, '/').split('/').pop()).toLowerCase().replace(/\.(exe|cmd|bat)$/u, '')

// Index of the `)` that closes a paren whose body starts at `from`. `esc` is the shell's escape character.
function closing(s: string, from: number, esc: string): number {
  for (let d = 1, i = from; i < s.length; i++) {
    const c = s[i]
    if (c === esc) i++
    else if (c === "'") { const e = s.indexOf("'", i + 1); i = e < 0 ? s.length : e }
    else if (c === '(') d++
    else if (c === ')' && --d === 0) return i
  }
  return s.length
}

// Splits `src` into commands and pushes every delete command (and any shell string handed on) into `out`.
// A substitution's value is unknown, so it stands as `$()` (see `subst`).
// Quotes inside a $( ) that hold parens can mis-pair, as in git-guard; upgrade to a real parser if that bites.
function lex(src: string, ps: boolean, out: Cmd[], depth = 0): void {
  // Too deep to read: a delete word still in the text is refused rather than guessed.
  if (depth > 4) { if (DELETISH.test(src)) out.push(mk('deep', [src], ps)); return }
  src = src.replace(ps ? /`\r?\n/gu : /\\\r?\n/gu, ' ')
  if (!ps) src = splitIfs(src)
  if (ps) src = src.replace(/<#[\s\S]*?#>/gu, ' ') // PowerShell block comments
  src = heredocs(src, (body) =>{  nest(body, false, out, depth + 1); }, (body) =>{  scanCode(body, out, depth + 1); }).replace(/@'[\s\S]*?'@|@"[\s\S]*?"@/gu, ' ')
  if (ps) for (const m of src.matchAll(NET_DELETE)) out.push(mk('rm', [(m[1] ?? '').toLowerCase() === 'directory' && m[4] != null && m[4] !== '' ? '-r' : '-f', '--', m[2] ?? (m[3] ?? '')], true))
  const esc = ps ? '`' : '\\'
  let words: string[] = [], cur = '', has = false
  const word = (): void => { if (has) words.push(cur); cur = ''; has = false }
  const seg = (): void => { word(); if (words.length) oneCommand(words, ps, out, depth); words = [] }
  for (let i = 0; i < src.length; i++) {
    const c = must(src[i])
    if (c === esc) {
      // In Bash a backslash before an ordinary character stays, so an unquoted `C:\Users` still reads as a Windows path.
      const n = src[i + 1] ?? ''
      if (ps || '"\'\\;&|()<>$` *?~#'.includes(n)) { cur += n; i++ } else cur += c
      has = true
    } else if (c === "'") {
      const e = src.indexOf("'", i + 1), end = e < 0 ? src.length : e
      cur += src.slice(i + 1, end); has = true; i = end
    } else if (c === '"') {
      let end = i + 1, body = ''
      while (end < src.length && src[end] !== '"') {
        const d = must(src[end])
        if (d === esc) {
          const n = src[end + 1] ?? ''
          if (ps || '"\\$`'.includes(n)) { body += n; end += 2 } else { body += d; end++ }
        } else if (d === '$' && src[end + 1] === '(') {
          const e = closing(src, end + 2, esc), inner = src.slice(end + 2, e)
          nest(inner, ps, out, depth + 1); body += subst(inner); end = e + 1
        } else if (!ps && d === '`') {
          const e = src.indexOf('`', end + 1), stop = e < 0 ? src.length : e, inner = src.slice(end + 1, stop)
          nest(inner, ps, out, depth + 1); body += subst(inner); end = stop + 1
        } else { body += d; end++ }
      }
      cur += body; has = true; i = end
    } else if (c === '$' && src[i + 1] === '{' && src.indexOf('}', i) > 0 && !/[$`'"\\]/u.test(src.slice(i + 2, src.indexOf('}', i)))) {
      // ${NAME} and ${env:ProgramFiles(x86)} hold one name, parens included; one holding a substitution or a quote
      // (`${a:-'}'}`, where the quoted brace does not close it) is read char by char.
      const e = src.indexOf('}', i); cur += src.slice(i, e + 1); has = true; i = e
    } else if (!ps && c === '$' && (src[i + 1] === "'" || src[i + 1] === '"')) has = true // $'...' and $"..." quote as '...' and "..." do
    else if (c === '(' && /%\w+$/u.test(cur) && src.startsWith('(x86)%', i)) { cur += '(x86)'; i += 4 } // %ProgramFiles(x86)%
    else if (c === '$' && src[i + 1] === '(') {
      const e = closing(src, i + 2, esc), inner = src.slice(i + 2, e)
      nest(inner, ps, out, depth + 1); cur += subst(inner); has = true; i = e
    } else if (!ps && c === '`') {
      const e = src.indexOf('`', i + 1), end = e < 0 ? src.length : e, inner = src.slice(i + 1, end)
      nest(inner, ps, out, depth + 1); cur += subst(inner); has = true; i = end
    } else if (ps && c === '(' && (!has || cur === '@') && words.length && !/^(if|elseif|while|until|foreach|for|switch|catch)$/iu.test(must(words[0]))) {
      // A PowerShell (expression) or @(array) in argument position is an operand whose value only the run knows, unless
      // it is a list of plain strings: ('C:\x'), @('a', "b").
      const e = closing(src, i + 1, esc), inner = src.slice(i + 1, e)
      const lit = /^\s*(?:'[^']*'|"[^"$`]*")(?:\s*,\s*(?:'[^']*'|"[^"$`]*"))*\s*$/u.test(inner)
      if (cur === '@') cur = ''
      nest(inner, ps, out, depth + 1); cur += lit ? inner.split(',').map((y) => strip(y.trim())).join(',') : subst(inner); has = true; i = e
    } else if (ps && has && src.startsWith('()', i)) { cur += '()'; i++ } // a method call with no arguments: [IO.Path]::GetTempPath()
    else if ((c === '{' || c === '}') && !has && /\s/u.test(src[i + 1] ?? ' ')) seg() // a brace standing alone opens or closes a block
    else if (c === '\n' || c === ';' || c === '|' || c === '(' || c === ')') seg()
    else if (c === '&') {
      // `2>&1` and `&>file` are redirections; any other `&` ends the command.
      if (src[i - 1] === '>' || src[i - 1] === '<' || src[i + 1] === '>') { cur += c; has = true } else seg()
    } else if (/\s/u.test(c)) word()
    else if (c === '#' && !has) { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e - 1 }
    else { cur += c; has = true }
  }
  seg()
}

// A base64 -EncodedCommand is UTF-16LE; the ASCII letters sit at the even bytes.
const decode = (b64: string): string => { try { return Array.from(atob(b64)).filter((_, i) => i % 2 === 0).join('') } catch { return '' } }

// One command's words: strips redirections and prefixes, follows wrappers and shells, records a delete command.
function oneCommand(w: string[], ps: boolean, out: Cmd[], depth: number): void {
  const words: string[] = []
  for (let i = 0; i < w.length; i++) {
    const x = must(w[i])
    // `>file`, `2>&1`, `> file` are not arguments.
    if (/^[\d*&]*[<>]/u.test(x)) { if (/^[\d*&]*(>>?|<)&?$/u.test(x)) i++; continue }
    words.push(joined(x))
  }
  // A closing brace glued to the last word (`{ rm -rf x}`) ends a block, not an argument; `{}` is find's file.
  if (words.length && !must(words.at(-1)).includes('{')) words[words.length - 1] = must(words.at(-1)).replace(/\}$/u, '')
  let at = 0
  const assigns: Cmd[] = []
  const assign = (name: string, value: string): void => { assigns.push({ name: '=', args: [name, value], ps }) }
  while (at < words.length) {
    const x = must(words[at])
    if (/^(&|\{|\}|!|if|then|do|else|elif|while|until|)$/u.test(x)) at++
    else if (/^\w+=/u.test(x)) { assign(x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)); at++ }
    else if (x.length > 1 && x.startsWith('{')) words[at] = x.slice(1)
    // PowerShell captures output with `$x = Remove-Item ...`, which still deletes; `$x = 'dist'` is an assignment.
    else if (/^\$[\w:]+$/u.test(x) && words[at + 1] === '=') {
      const value = special(words.slice(at + 2).join(' ')) ?? (words.length === at + 3 ? must(words[at + 2]) : '$()')
      out.push(mk('=', [x.slice(1), value], ps))
      at += 2
    } else if (isWrapper(base(x), base(words[at + 1] ?? ''))) {
      // `env -S "rm -rf .."` splits its one string into a command line.
      if (base(x) === 'env' && /^(-S|--split-string)$/u.test(words[at + 1] ?? '')) nest(words.slice(at + 2).join(' '), ps, out, depth + 1)
      // A wrapper's own arguments (`timeout 60`, `sudo -u bob`) end where the command or a shell starts.
      const from = at
      const g = commandIndex(words, from, base(x), (y) => DEL.has(base(y)) || SHELL.test(y) || base(y) === 'git' || INTERP.test(base(y)))
      if (g < 0) return
      at = g
      break
    } else break
  }
  const head = words[at] ?? '', b = base(head), rest = words.slice(at + 1)
  // `X=1 rm -rf $X` scopes X to that one command; alone (`X=dist; rm -rf $X`) it lasts, and later words read it.
  if (at >= words.length) out.push(...assigns)
  if (/^(export|local|declare|typeset|readonly)$/u.test(b)) for (const a of rest) { const m = /^(\w+)=([\s\S]*)$/u.exec(a); if (m) out.push({ name: '=', args: [(m[1] ?? ''), (m[2] ?? '')], ps }) }
  // `for d in dist build` (bash) and `$d in 'dist','build'` (PowerShell, after `foreach (`) bind d to each literal item.
  if (!ps && head === 'for' && rest[1] === 'in') out.push(mk('for', [must(rest[0]), ...rest.slice(2)], ps))
  else if (ps && /^\$\w+$/u.test(head) && rest[0] === 'in') out.push(mk('for', [head.slice(1), ...rest.slice(1).flatMap((y) => y.split(','))], ps))
  // A change of folder moves where later relative paths land. popd goes somewhere the line does not say.
  if (/^(cd|chdir|pushd|set-location|sl|push-location)$/u.test(b)) out.push({ name: 'cd', args: [b, ...rest], ps })
  else if (/^(popd|pop-location)$/u.test(b)) out.push({ name: 'cd', args: [b, '$()'], ps })
  if (b === 'nix-shell') { const r = rest.findIndex((y) => /^--(run|command)$/u.test(y)); if (r >= 0 && (rest[r + 1] ?? '') !== '') nest(must(rest[r + 1]), ps, out, depth + 1) }
  if (SHELL.test(head)) {
    const inner = WINSH.test(head)
    const fs = /(^|[\\/])(pwsh|powershell)(\.exe)?$/iu.test(head) ? psStart(rest) : [((k) => k < 0 ? -1 : k + 1)(rest.findIndex((y) => SHELL_CMD.test(y)))]
    // cmd takes its command line as written, quotes kept, so a word the outer shell unquoted (`"C:\Program Files"`) is
    // one path there; PowerShell splits such a word (checked 2026-11-30: `powershell -Command Write-Output "a b"` prints two lines).
    const cmdq = /(^|[\\/])cmd(\.exe)?$/iu.test(head)
    for (const f of fs) if (f >= 0 && rest[f] !== undefined) nest(inner ? rest.slice(f).map((y, j) => cmdq && j > 0 && /\s/u.test(y) ? `"${y}"` : y).join(' ') : rest[f], inner, out, depth + 1)
    const e = rest.findIndex((y) => ENCODED.test(y))
    if (e >= 0 && rest[e + 1] !== undefined) nest(decode(must(rest[e + 1])), true, out, depth + 1)
  } else if (/^(eval|iex|invoke-expression)$/u.test(b)) lex(rest.join(' '), ps, out, depth + 1)
  else if (b === 'find') {
    // find -exec / -execdir runs the words after it, once per file.
    const x = rest.findIndex((y) => /^-(exec|execdir|ok|okdir)$/u.test(y))
    if (x >= 0) nest(requote(rest.slice(x + 1), ps), ps, out, depth + 1)
  } else if (INTERP.test(b)) for (const code of inlineCode(b, rest)) scanCode(code, out, depth + 1)
  if (DEL.has(b)) out.push({ name: b, args: rest, ps })
}

// Where `p` lands, absolute with `/` separators. The working directory's spelling decides Windows or POSIX rules;
// the Windows rules also read Git Bash's `/c/x` and Cygwin's `/cygdrive/c/x` as `C:/x`.
// A Git Bash cwd given as `/c/Users/x` reads as a POSIX path; the engine reports the Windows spelling.
function resolve(p: string, cwd: string, win: boolean): string {
  let s = win ? p.replace(/\\/gu, '/') : p
  const dir = win ? cwd.replace(/\\/gu, '/') : cwd
  if (win) {
    // Device, admin-share and provider spellings of a drive path: \\?\C:\x, \\localhost\c$\x, FileSystem::C:\x.
    s = s.replace(/^(?:microsoft\.powershell\.core\/)?filesystem::/iu, '').replace(/^\/\/[?.]\/unc\//iu, '//').replace(/^\/\/[?.]\/(?=[A-Za-z]:)/u, '')
      .replace(/^\/\/(?:localhost|127\.0\.0\.1)\/([A-Za-z])\$(?=\/|$)/iu, '$1:')
      .replace(/^\/\/(?:localhost|127\.0\.0\.1)\/admin\$(?=\/|$)/iu, () => `${dir.slice(0, 2)}/Windows`)
    s = s.replace(/^\/(?:cygdrive\/)?([A-Za-z])(?=\/|$)/u, '$1:')
    if (/^[A-Za-z]:$/u.test(s)) s += '/'
    if (!/^[A-Za-z]:\//u.test(s)) s = s.startsWith('/') ? dir.slice(0, 2) + s : `${dir}/${s}`
  } else if (!s.startsWith('/')) s = `${dir}/${s}`
  const root = win ? s.slice(0, 2) : ''
  const stack: string[] = []
  for (const seg of s.slice(root.length).split('/')) {
    if (seg === '..') stack.pop()
    else if (seg && seg !== '.') stack.push(seg)
  }
  return `${root}/${stack.join('/')}`
}

// Bash names are case-sensitive, so a user's $tmp or $home is not the OS temp or home; PowerShell's env: names and its
// automatic $HOME are not.
const HOME_B = /^(~|\$\{?(?:HOME|USERPROFILE)\}?|%(?:HOME|USERPROFILE)%)(?=$|[\\/])/u
const HOME_P = /^(~|\$\{?home\}?|\$\{?env:(?:HOME|USERPROFILE)\}?|%(?:HOME|USERPROFILE)%)(?=$|[\\/])/iu
const TMP_B = /^(\$\{?(?:TMPDIR|TEMP|TMP)(?::-[^}]*)?\}?|%(?:TEMP|TMP)%)(?=$|[\\/])/u
const TMP_P = /^(\$\{?env:(?:TMPDIR|TEMP|TMP)\}?|%(?:TEMP|TMP)%)(?=$|[\\/])/iu
const SYS_VARS: Record<string, string> = {
  programfiles: 'Program Files', programw6432: 'Program Files', 'programfiles(x86)': 'Program Files (x86)', programdata: 'ProgramData',
  allusersprofile: 'ProgramData', systemroot: 'Windows', windir: 'Windows', commonprogramfiles: 'Program Files/Common Files',
  commonprogramw6432: 'Program Files/Common Files', 'commonprogramfiles(x86)': 'Program Files (x86)/Common Files',
}
const SYS_NAME = '(programfiles(?:\\(x86\\))?|programw6432|programdata|allusersprofile|systemroot|windir|commonprogramfiles(?:\\(x86\\))?|commonprogramw6432)'
// %NAME%, $env:NAME, ${env:NAME}, $NAME, ${NAME}.
const SYS_VAR = new RegExp(`^(?:%${SYS_NAME}%|\\$\\{env:${SYS_NAME}\\}|\\$\\{?(?:env:)?${SYS_NAME}\\}?)(?=$|[\\\\/])`, 'iu')
const PWD_B = /^\$\{?PWD\}?(?=$|[\\/])/u
const PWD_P = /^\$pwd(?:\.(?:path|providerpath))?(?=$|[\\/])/iu

// A variable holds a list: one value from an assignment, each item of a literal `for` list.
// `outside`: the folders a recursive delete may take outside the project, temp and home, for the hook to check on disk.
type Ctx = { env: Env; win: boolean; ps: boolean; cur: string | undefined; vars: Map<string, string[]>; outside?: string[] | undefined }

// The path as the shell will see it, one string per value its variables can take, as far as the line says: assigned
// variables, $PWD, $(mktemp), the project root, home and temp.
function expand(typed: string, x: Ctx): string[] {
  let all = [typed]
  for (let n = 0; n < 3; n++) {
    let changed = false
    // Anywhere in the word: `C:/$d` after `d=Windows` is C:/Windows.
    all = all.flatMap((s) => {
      for (const m of s.matchAll(/\$\{?([A-Za-z_]\w*)\}?/gu)) {
        const v = x.vars.get(x.ps ? (m[1] ?? '').toLowerCase() : (m[1] ?? ''))
        if (v === undefined) continue
        changed = true
        return v.map((val) => s.slice(0, m.index) + val + s.slice(m.index + m[0].length))
      }
      return [s]
    })
    if (!changed) break
  }
  return all.map((s) => {
    // After a cd to a computed folder $PWD is unknown and stays a variable.
    if (x.cur !== undefined) s = s.replace(/^\$\{PWD%\/\*\}/u, () => must(x.cur).replace(/[\\/][^\\/]*$/u, '') || '/').replace(/^%CD%(?=$|[\\/])/iu, () => must(x.cur)).replace(x.ps ? PWD_P : PWD_B, () => must(x.cur))
    // The system drive: the one the home folder is on (on a Windows box, where the line's own paths live).
    const drive = /^[A-Za-z]:/u.exec(x.env.home)?.[0] ?? /^[A-Za-z]:/u.exec(x.env.cwd)?.[0] ?? ''
    if (drive !== '') {
      s = s.replace(/^(?:%(?:SystemDrive|HOMEDRIVE)%|\$\{?(?:env:)?(?:SystemDrive|HOMEDRIVE)\}?)(?=$|[\\/])/iu, () => drive)
      // Windows' own folder variables (Git Bash exports them too, some upper-cased, some not): their values are fixed.
      if (x.win) s = s.replace(SYS_VAR, (_, a?: string, b?: string, c?: string) => `${drive}/${must(SYS_VARS[(a ?? b ?? c ?? '').toLowerCase()])}`)
    }
    return s.replace(x.ps ? HOME_P : HOME_B, () => x.env.home).replace(x.ps ? TMP_P : TMP_B, () => x.env.tmp)
      .replace(/^\$\(mktemp\)/u, () => `${x.env.tmp}/mktemp.x`).replace(/^\$\(root\)/u, () => x.env.cwd)
      .replace(x.ps ? /^\$psscriptroot|^\$\(inproj\)/iu : /^\$\(inproj\)/u, () => `${x.env.cwd}/\u0001`)
      .replace(/^\[(?:system\.)?io\.path\]::gettemppath\(\)/iu, () => x.env.tmp)
      // Git Bash maps /tmp to the temp folder.
      .replace(x.win ? /^\/tmp(?=\/|$)/u : /^(?!)/u, () => x.env.tmp)
  })
}

// Could this glob name `.git` or `..`? (`.*`, `.[!.]*`, `.??*`, `.g*`, `.{git,x}`, `.gi?`)
function globSource(g: string): string {
  let re = ''
  for (let i = 0; i < g.length; i++) {
    const c = must(g[i])
    if (c === '*') re += '.*'
    else if (c === '?') re += '.'
    else if (c === '[' && g.indexOf(']', i + 2) > 0) {
      const e = g.indexOf(']', i + 2), body = g.slice(i + 1, e)
      re += `[${/^[!^]/u.test(body) ? '^' + body.slice(1) : body}]`.replace(/\\/gu, '\\\\'); i = e
    } else if (c === '{' && g.indexOf('}', i) > 0) {
      const e = g.indexOf('}', i)
      re += `(?:${g.slice(i + 1, e).split(',').map(globSource).join('|')})`; i = e
    } else re += c.replace(/[.+^$()|\\[\]{}]/gu, '\\$&')
  }
  return re
}
function globHits(seg: string, names: string[]): boolean {
  // Many wildcards make the regex backtrack for a long time in a synchronous hook: read them as a hit.
  if ((seg.match(/[*?]/gu)?.length ?? 0) > 8) return true
  try { const re = new RegExp(`^${globSource(seg)}$`, 'iu'); return names.some((n) => re.test(n)) } catch { return true }
}
const namesDotGit = (seg: string): boolean => globHits(seg, ['.git', '..'])

// null = the target may go, else what deleting it destroys. `search`: a find root; `narrowed`: a find test limits what it
// deletes, which frees the working folder, the home folder and the temp folder as roots.
// `flat`: a delete without -r, refused only for the project's .git core and for every file of the project folder.
function target(typed: string, x: Ctx, narrowed: boolean, flat = false): string | null {
  for (const s0 of expand(typed, x)) {
    const why = place(s0, x, narrowed, flat)
    if (why != null && why !== '') return why
  }
  return null
}

// What the project's own .git keeps that a repository cannot do without; .git/hooks and the rest may go.
const GIT_CORE = new Set(['objects', 'refs', 'logs', 'head', 'packed-refs', 'index', 'config', 'modules', 'worktrees'])
// Caches a person clears from home on purpose. Any other folder directly in home (.ssh, Documents, .config, a project) is
// theirs; below those is not this guard's business.
const HOME_CACHES = ['.cache', '.npm', '.pnpm-store', '.vite', '.turbo', '.expo', '.pub-cache']
// Scratch folders other tools use besides the session's own temp folder; below them may go, they themselves may not.
const SCRATCH = ['/var/tmp', '/dev/shm', '/private/tmp', 'C:/Windows/Temp', 'C:/temp', 'C:/tmp']

// A variable nobody resolved that is the whole target but for a slash or glob: empty, it is `/`, `/*` or the drive root.
const SYSTEM_DIR = /^\/(?:usr|etc|bin|sbin|lib|lib64|opt|var|proc|mingw(?:32|64)|ucrt64|clang(?:32|64|arm64))\/?$/u
// On any drive: Windows (its Temp below it aside), Program Files, Program Files (x86), ProgramData, their 8.3 names, a
// trailing dot or space Win32 drops, and a glob or brace list at the drive's top that can name one (`C:/Win*`).
const SYSTEM_NAMES = ['windows', 'program files', 'program files (x86)', 'programdata']
function systemFolder(p: string): boolean {
  if (/^[a-z]:\/windows\/temp\//iu.test(p)) return false
  const [, top = '', more] = /^[a-z]:\/([^/]+)(\/.)?/iu.exec(p) ?? []
  const seg = top.replace(/[. ]+$/u, '').toLowerCase()
  if (SYSTEM_NAMES.includes(seg) || /^progra~\d+$/u.test(seg)) return true
  // Only as the last segment: `D:/*/node_modules` is cleanup across projects.
  return more === undefined && /[*?[{]/u.test(seg) && globHits(seg, SYSTEM_NAMES)
}
const BARE_VAR =/^(?:[\\/]\$\{?[A-Za-z_]\w*\}?(?:[\\/]\*+)?|\$\{?[A-Za-z_]\w*\}?[\\/]\*?)$/u

function place(s0: string, x: Ctx, narrowed: boolean, flat: boolean): string | null {
  const { env, win } = x
  if (!s0) return null
  const free = narrowed
  if (!flat && !free && BARE_VAR.test(s0)) return `names a variable and nothing else (${s0}): if it is empty this deletes the drive or the folder above; write "\${VAR:?}" (bash) or test the variable first`
  // Only what can be shown dangerous is refused. A path that starts with a variable or substitution nobody resolved here
  // (`$f`, `$1`, `$(ls)`, `$_.FullName`), or a relative one after a cd to such a folder, is allowed.
  if (/^([^\\/]*\$|%\w+%)/u.test(s0) || (x.cur === undefined && !/^([A-Za-z]:|[\\/]|~)/u.test(s0))) return null
  const k = (a: string): string => (win ? a.toLowerCase() : a)
  const same = (a: string, b: string): boolean => k(a).replace(/\/$/u, '') === k(b).replace(/\/$/u, '')
  const under = (a: string, dir: string): boolean => k(a).startsWith(k(dir).replace(/\/$/u, '') + '/')
  const home = resolve(env.home, env.cwd, win), cwd = resolve(env.cwd, env.cwd, win)
  const base0 = x.cur ?? env.cwd
  // A glob whose last segment starts with a dot can name .git (and ..) when it sits in the project folder.
  const cut = Math.max(s0.lastIndexOf('/'), s0.lastIndexOf('\\'))
  const last = s0.slice(cut + 1)
  if (!flat && last.startsWith('.') && /[*?[{]/u.test(last) && namesDotGit(last) && same(resolve(cut < 0 ? '.' : s0.slice(0, cut + 1), base0, win), cwd))
    return `${last} can match .git and .., so it deletes the repository history and everything above this folder`
  // In PowerShell and cmd `*.*` is every file; Bash's `*.*` only dotted names, so it stays a name there.
  const globEnd = x.ps ? /[\\/]?(?:\*\.\*|\*+)$/u : /[\\/]?\*+$/u
  const glob = x.ps ? /(^|[\\/])(\*\.\*|\*+)$/u.test(s0) : /(^|[\\/])\*+$/u.test(s0)
  const s = glob ? s0.replace(globEnd, '') || (/^[\\/]/u.test(s0) ? '/' : '.') : s0
  // Git Bash's /usr, /mingw64 and the like are folders of its install, and resolve() would read them as C:/usr; the same names are the system on Linux.
  if (!flat && SYSTEM_DIR.test(s.replace(/\\/gu, '/'))) return 'deletes a system folder'
  const r = resolve(s, base0, win)
  // Only the project's own .git: a nested one (vendor/x/.git, node_modules/x/.git) is somebody else's checkout.
  const git = `${cwd.replace(/\/$/u, '')}/.git`
  // .git/modules and .git/worktrees hold one entry per submodule or worktree: one of those may go, the folders may not.
  const inGit = under(r, git) ? r.slice(git.length + 1).split('/') : []
  const core = inGit.length && GIT_CORE.has(must(inGit[0]).toLowerCase()) && !(inGit.length > 1 && /^(modules|worktrees)$/iu.test(must(inGit[0])))
    ? `deletes .git/${inGit[0]}, which the whole history of the repository lives in` : null
  if (flat) return core ?? (MATCHALL_FILES.test(s0) && !free && same(resolve(s0.replace(/[^\\/]*$/u, '') || '.', base0, win), cwd) ? 'deletes every file in this folder: name the files, or a folder (rm dist/*)' : null)
  const tmps = [env.tmp, ...(win ? [] : ['/tmp']), ...SCRATCH].map((t) => resolve(t, env.cwd, win))
  if (/^([A-Za-z]:)?\/$/u.test(r)) return 'deletes the whole drive'
  if (same(r, home) && free) return null
  if (same(r, home) || under(home, r)) return 'deletes your whole home folder (or the folder that holds it)'
  if (same(r, git)) return 'deletes .git, the whole history of the repository'
  if (core != null && core !== '') return core
  if (same(r, cwd)) return free ? null : glob ? 'deletes everything in this folder' : 'deletes the whole project folder'
  if (under(cwd, r)) return 'deletes everything above this folder'
  if (tmps.some((t) => same(r, t)) && free) return null
  // Owner's answer 2026-11-30 (decision page, question 3): Windows system folders and the other projects next to this one
  // are refused too. A find test narrows nothing in a system folder (`find C:/Windows/System32 -name '*.dll' -delete`);
  // beside the project it frees the folder, as it frees home and temp.
  const proj = env.root === undefined ? '' : resolve(env.root, env.cwd, win), shelf = proj.replace(/\/[^/]*$/u, '')
  // Spellings the shell undoes before the path reaches the disk: Bash drops a backslash before a letter or digit
  // (`/c/Win\dows`), cmd a caret (`C:\Win^dows`).
  // The backslash one only for a Bash word written with `/`: in `..\..\x` the backslashes are the separators.
  const rs = win ? [r, ...[/\^(?=[A-Za-z\d])/gu, ...(!x.ps && s.includes('/') ? [/\\(?=[A-Za-z\d])/gu] : [])].map((re) => resolve(s.replace(re, ''), base0, win))] : [r]
  // A project kept in ProgramData or Program Files owns what is inside it; a session started in C:\Windows\System32 or
  // at a drive root owns nothing of the system.
  const owns = (d: string): boolean => !!d && !/^[a-z]:(\/(windows(\/.*)?|program files( \(x86\))?|programdata)?)?\/?$/iu.test(d) && under(r, d)
  if (win && !owns(cwd) && !owns(proj) && !tmps.some((t) => under(r, t)) && rs.some(systemFolder)) return `deletes ${r}, a Windows system folder`
  if (tmps.some((t) => same(r, t) || under(t, r))) return "deletes the whole temp folder, where other sessions' scratch files live"
  if (tmps.some((t) => under(r, t))) return null
  // A shelf that is a drive root or home is no projects folder; home's own folders are refused below. Inside another
  // project a named folder may go (real lines clean scratch there [M95]); its .git, or a glob that empties it, may not.
  // A glob above the shelf (`../../Live*/x`) is not read: `../../*/dist` is honest cleanup and the line cannot tell them apart.
  const sibling = (p: string): boolean => {
    if (!under(p, shelf) || same(p, proj) || under(p, proj)) return false
    const segs = p.slice(shelf.length + 1).split('/').map((g) => g.replace(/[. ]+$/u, '') || g)
    const [, inner = '', next = ''] = segs
    // The project itself; a glob that can take any plain name in it (`*`, `?*`, `[!.]*`; not `*.log`); its .git or the core of it.
    const takesAny = (g: string): boolean => globHits(g, ['a', 'm', 'zz', 'src', '.git'])
    // `../*.log` beside the project names files, not projects.
    return (segs.length === 1 && (!/[*?[{]/u.test(must(segs[0])) || takesAny(must(segs[0])))) || (segs.length === 2 && /[*?[{]/u.test(inner) && takesAny(inner))
      || (globHits(inner, ['.git']) && (segs.length === 2 || GIT_CORE.has(next.toLowerCase())))
  }
  if (!free && proj && !/^([A-Za-z]:)?$/u.test(shelf) && !same(shelf, home) && rs.some(sibling))
    return `deletes ${r}, another project's folder beside this one (${proj}): its work may have no other copy (a file there: drop -r). A scratch copy belongs in this project's git-ignored temp folder or the OS temp folder, where it may go`
  // Directly in home, a cache goes and anything else does not. Anywhere else the line settles nothing more: it runs
  // (C:\scratch, another drive, a folder inside another project).
  const inHome = under(r, home) ? r.slice(home.replace(/\/$/u, '').length + 1) : ''
  if (inHome && !inHome.includes('/') && !HOME_CACHES.includes(inHome)) return 'deletes a folder directly in your home folder (.ssh, Documents, a project...): name a path inside it'
  if (!flat && !free && !under(r, cwd)) x.outside?.push(r)
  return null
}

// The rm family: recursive when its flags say so; the operands are the targets.
function removal(c: Cmd): { rec: boolean; paths: string[]; narrowed: boolean } {
  // PowerShell's Remove-Item takes -Recurse and any prefix of it; its aliases rm/ri/del/rd come with the same flags.
  const psy = (c.ps && !NODE_DEL.has(c.name)) || c.name === 'remove-item' || c.name === 'ri'
  let rec = NODE_DEL.has(c.name), dry = false, ended = false, narrowed = false
  const paths: string[] = []
  for (let i = 0; i < c.args.length; i++) {
    const a = must(c.args[i])
    if (!ended && a === '--') { ended = true; continue }
    if (!ended && a.length > 1 && a[0] === '-') {
      if (!psy) {
        if (/^-[a-zA-Z]+$/u.test(a) ? /[rR]/u.test(a) : a.length >= 3 && '--recursive'.startsWith(must(a.split('=')[0]))) rec = true
        continue
      }
      const n = must(a.slice(1).split(':')[0]).toLowerCase(), inline = a.includes(':') ? a.slice(a.indexOf(':') + 1) : undefined
      if ('recurse'.startsWith(n)) rec = !/^\$?(false|0)$/iu.test(inline ?? '')
      else if (/^r[fiv]+$/iu.test(n)) rec = true
      else if (n === 'wi' || (n.length >= 2 && 'whatif'.startsWith(n))) dry = !/^\$?(false|0)$/iu.test(inline ?? '')
      else if ('path'.startsWith(n) || 'literalpath'.startsWith(n) || n === 'lp' || n === 'pspath') {
        const v = inline ?? c.args[++i]
        if (v != null && v !== '') paths.push(...v.split(','))
      } else if (n.length >= 2 && ('include'.startsWith(n) || 'filter'.startsWith(n))) {
        // -Include/-Filter with a pattern other than `*` limits what goes, as a find test does.
        const v = inline ?? c.args[++i]
        // `*.*` is every file in PowerShell too.
        if (v != null && v !== '' && !v.split(',').some((p) => /^\*+(\.\*)?$/u.test(p))) narrowed = true
      } else if (!['force', 'confirm', 'verbose', 'debug', 'usetransaction'].some((l) => l.startsWith(n)) && inline === undefined
        && (['ea', 'wa', 'ia', 'ev', 'wv', 'iv', 'ov', 'ob', 'pv'].includes(n) || ['include', 'exclude', 'filter', 'erroraction', 'warningaction', 'informationaction',
          'errorvariable', 'warningvariable', 'informationvariable', 'outvariable', 'outbuffer', 'pipelinevariable', 'credential', 'stream'].some((l) => l.startsWith(n)))) i++
      continue
    }
    if (!ended && CMD_SWITCH.has(c.name) && /^\/{1,2}[a-z?](\/{1,2}[a-z?])*$/iu.test(a)) { if (/\/s/iu.test(a)) rec = true; continue }
    paths.push(...(psy ? a.split(',') : [a]))
  }
  return { rec: rec && !dry, paths, narrowed }
}

// Where a cd leaves later relative paths, or undefined when the line does not say (`cd -`, `cd $dir`, popd).
function chdir(c: Cmd, x: Ctx): string | undefined {
  const [name, ...a] = c.args
  const arg = a.find((y) => !y.startsWith('-') && !/^\/d$/iu.test(y))
  if (arg === undefined) return name === 'cd' && !c.ps ? resolve(x.env.home, x.env.cwd, x.win) : x.cur
  const all = expand(arg, x)
  const s = must(all[0])
  if (all.length !== 1 || /[$%`]/u.test(s) || (x.cur === undefined && !/^([A-Za-z]:|[\\/]|~)/u.test(s))) return undefined
  return resolve(s, x.cur ?? x.env.cwd, x.win)
}

// null = let it run, otherwise what the command would destroy. `tool` is the tool the command runs in. `outside` collects
// the folders outside the project a recursive delete in the line takes, which only the disk can tell apart.
export function check(cmd: string, tool: string, env: Env, outside?: string[]): string | null {
  const cmds: Cmd[] = []
  lex(cmd, tool === 'PowerShell', cmds)
  const win = /^[A-Za-z]:|^\\\\/u.test(env.cwd)
  const x: Ctx = { env, win, ps: false, cur: env.cwd, vars: new Map(), outside }
  const scopes: { cur: string | undefined; vars: Map<string, string[]> }[] = []
  const stack: (string | undefined)[] = []
  let prev: string | undefined
  let moved = false // a cd earlier in the line: it may fail or change nothing, and then a relative match-all wipes the project
  for (const c of cmds) {
    x.ps = c.ps
    // Past the nesting limit the rest is not read, only scanned for a word that is a dangerous target on its own.
    if (c.name === 'deep') {
      for (const w of must(c.args[0]).split(/[\s"'`();|&]+/u)) if (w && w[0] !== '-' && (target(w, x, false) ?? '') !== '') return `the command nests too deeply to be read, and its rest names ${w}, which a delete must not reach: split it into separate calls`
      continue
    }
    if (c.name === 'scope') { scopes.push({ cur: x.cur, vars: new Map(x.vars) }); continue }
    if (c.name === 'end') { const s = scopes.pop(); if (s) { x.cur = s.cur; x.vars = s.vars } continue }
    const key = (n: string): string => (c.ps ? n.toLowerCase() : n)
    if (c.name === '=') { x.vars.set(key(must(c.args[0])), [must(c.args[1])]); continue }
    if (c.name === 'for') { x.vars.set(key(must(c.args[0])), c.args.slice(1)); continue }
    if (c.name === 'cd') {
      moved = true
      // cd - goes back, pushd/popd keep a stack; a folder the line does not name is unknown (undefined).
      const [n, ...a] = c.args, old = x.cur
      if (/^(popd|pop-location)$/u.test(must(n))) x.cur = stack.pop()
      else { if (/^(pushd|push-location)$/u.test(must(n))) stack.push(old); x.cur = a.includes('-') ? prev : chdir(c, x) }
      prev = old
      continue
    }
    const shown = `\`${[c.name, ...c.args].join(' ')}\``
    if (c.name === 'find') {
      let i = 0
      while (i < c.args.length && /^-[HLP]$/u.test(must(c.args[i]))) i++
      const roots: string[] = []
      while (i < c.args.length && !/^(-|\(|!)/u.test(must(c.args[i]))) roots.push(must(c.args[i++]))
      const rest = c.args.slice(i)
      // What runs the delete: -delete, or an -exec of a delete command. Only what comes before it can narrow it.
      const del = rest.findIndex((y, k) => y === '-delete' || (/^-(exec|execdir|ok|okdir)$/u.test(y) && RM.has(base(rest[k + 1] ?? ''))))
      if (del < 0) continue
      const narrowed = findNarrowed(rest.slice(0, del))
      for (const p of roots.length ? roots : ['.']) {
        const why = target(p, x, narrowed)
        if (why != null && why !== '') return `${shown} ${why}`
      }
      continue
    }
    const { rec, paths, narrowed } = removal(c)
    for (const p of paths) {
      if (rec && moved && !narrowed && MATCHALL.test(p)) return `${shown} empties the folder it runs in, and after a cd that may have failed or changed nothing that is the project: name the folder (rm -rf build/*)`
      const why = target(p, x, narrowed, !rec)
      if (why != null && why !== '') return `${shown} ${why}`
    }
  }
  return null
}

// Worth lexing: names a delete command or call, a shell that may carry one, or eval.
const MAYBE = /\b(rm|rmdir|rd|del|erase|ri|remove-item|rimraf|del-cli|trash|find|eval|iex|invoke-expression|sh|bash|zsh|dash|ksh|su|cmd|pwsh|powershell|nix-shell|rmtree|rmSync|rmdirSync|rm_rf|rm_r|remove_tree|remove_dir|remove_entry\w*|removeSync|remove|unlinkSync|unlink|system|popen|subprocess|execSync|exec|execFileSync|execFile|spawnSync|spawn)\b|\s-e(c|nc)|::Delete\(|\$`/iu

// The hook's cheap test before it lexes; also on the line as the shell joins it (`r''m`, `r\m`, `rm${IFS}-rf`).
export const worth = (command: string): boolean => MAYBE.test(command) || MAYBE.test(spelled(command))

// A recursive delete outside the project, temp and home that the line settles: the folder, or one directly in it, that is a
// git repository. Its uncommitted work and unpushed commits have no other copy, and the snapshot covers only this project.
async function otherRepo($: { fs: { exists: (p: string) => Promise<boolean>; list: (p?: string) => Promise<{ name: string; kind: string; isLink?: boolean }[]> } }, paths: string[]): Promise<string | undefined> {
  for (const p of [...new Set(paths)].slice(0, 8)) {
    if (await $.fs.exists(`${p}/.git`)) return p
    const kids = await $.fs.list(p).catch(() => [])
    for (const k of kids.filter((kid) => kid.kind === 'dir' && kid.isLink !== true).slice(0, 40)) if (await $.fs.exists(`${p}/${k.name}/.git`)) return `${p}/${k.name}`
  }
  return undefined
}

// The outermost folder holding .git from cwd up, below home and the drive root: a worktree under .claude/worktrees belongs
// to the repository around it, so the projects beside that repository are the ones protected.
async function projectRoot($: { fs: { exists: (p: string) => Promise<boolean> } }, cwd: string, home: string): Promise<string | undefined> {
  const k = (p: string): string => p.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()
  let d = cwd.replace(/[\\/]+$/u, ''), root: string | undefined
  for (let i = 0; i < 16 && !/^([A-Za-z]:)?$/u.test(d) && k(d) !== k(home); i++) {
    if (await $.fs.exists(`${d}/.git`)) root = d
    const up = d.replace(/[\\/][^\\/]*$/u, '')
    if (up === d) break
    d = up
  }
  return root
}

const FIX = 'Name the folder you mean, inside this project (rm -rf dist, Remove-Item -Recurse .\\dist); a delete of the project, ' +
  'your home, a drive, .git, a Windows system folder or another project cannot be undone. Or ask the user to run the command themselves with `!` if it is truly needed. ' +
  'MAKARASTY_DELETE_GUARD=off turns this off.'

// What a shell call is told, or null to let it run.
export function denial(command: string, tool: string, env: Env, outside?: string[]): string | null {
  const why = check(command, tool, env, outside)
  return why == null || why === '' ? why : `Blocked by makarasty-tools delete-guard: ${why}. ${FIX}`
}

// The tools it reads the command of.
export const TOOLS = /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u
export const register: Register = on => {
  on('tool.call', { tool: TOOLS }, async ($, e, next) => {
    const command = asText(field(e, 'command')) // a Monitor on a ws has no command
    // The person's terminal has an unknown shell (often PowerShell on Windows): either reading refuses.
    const tools = e.tool === 'mcp__terminal__run_in_terminal' ? ['Bash', 'PowerShell'] : [e.tool]
    if (!worth(command)) return next(e)
    let deny: string | null = null
    // Awaiting next(e) inside the try would send a failure of the tool call to this guard's own catch.
    let off = false
    try {
      off = (await $.env.get('MAKARASTY_DELETE_GUARD')) === 'off'
      if (!off) {
        const cwd = await $.session.cwd()
        const win = /^[A-Za-z]:|^\\\\/u.test(cwd)
        // An unknown home reads as the root, so `~` is refused rather than guessed.
        const home = filled(await $.env.get('USERPROFILE')) ?? filled(await $.env.get('HOME')) ?? '/'
        const tmp = filled(await $.env.get('TMPDIR')) ?? filled(await $.env.get('TEMP')) ?? filled(await $.env.get('TMP')) ?? (win ? 'C:/Windows/Temp' : '/tmp')
        const outside: string[] = []
        // A failed disk read leaves no shelf; it must not switch the rest of the guard off.
        const root = await projectRoot($, cwd, home).catch(() => undefined)
        deny = failClosed('delete-guard', () => tools.reduce<string | null>((d, t) => d ?? denial(command, t, { cwd, home, tmp, root }, outside), null))
        const repo = (deny != null && deny !== '') || !outside.length ? undefined : await otherRepo($, outside)
        if (repo != null && repo !== '') deny = `Blocked by makarasty-tools delete-guard: this deletes ${repo}, another git repository; its uncommitted work and unpushed commits have no other copy. ${FIX}`
      }
    } catch {
      // A bug in this guard (not a refusal) lets the call run rather than blocking every shell call.
    }
    if (off) return next(e)
    return deny != null && deny !== '' ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
