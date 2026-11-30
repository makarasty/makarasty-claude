import type { Register } from 'claude-code'
import { must, asText, field } from './narrow.mjs'
import { commandIndex, failClosed, flat, head as joined, isWrapper, splitIfs, stripMarks, wrapperName } from './shell-words.ts'
import { heredocs } from './git-guard.ts'

// Refuses two kinds of command whose effect is far larger than the line shows, and which no file in the project can undo:
//   - downloaded code run unread: `curl url | bash`, `curl url | python3`, `wget -qO- url | node -`, `irm url | iex`, `iex (irm url)`, `bash <(curl url)`, `sh -c "$(curl url)"`.
//     Download it to a file, read it, then run it.
//   - Windows commands that wipe or reformat a disk or its restore points: Format-Volume, Clear-Disk, Initialize-Disk,
//     Remove-Partition, diskpart, `format D:`, `vssadmin delete shadows`, `wmic shadowcopy delete`, `wsl --unregister`
//     (deletes the whole Linux disk of a distro), and Clear-RecycleBin (a permanent delete: deletes here go to the Recycle Bin).
// Shape borrowed from kill-guard: a function hook, quotes masked, wrappers and nested shells read, no process spawned. The person
// can still run anything themselves with `!`. Not read (documented limits): a script file that does either (`bash install.sh`), a
// download saved and run in the same line (`curl -o i.sh url && bash i.sh`), a variable that holds the command, brace expansion,
// `Start-Process` or `%ComSpec%` as the command, base64 or escape obfuscation beyond a joined word.
const WHY_RUN = 'it runs code nobody has read, and what it does is not in this line. Download it to a file (curl -o install.sh <url>), read it, then run that file'
const WHY_DISK = 'it wipes or reformats a disk, or its restore points, and no undo exists. Ask the person to run it themselves with `!`'
const WHY_BIN = 'it empties the Recycle Bin for good, and deletes here go to the Recycle Bin so a mistake can be undone. Ask the person to run it themselves with `!`'

const LIT = '\u0001'
const LIT_REF = new RegExp(`${LIT}(\\d+)${LIT}`, 'gu')
const STDIN = '\u0004' // stands in the words of a stage whose stdin is redirected
const PSUBST = '\u0003' // `<(` of a Bash process substitution, kept apart from the redirection `<`
const DLIN = '\u0005' // stands in the words of a command whose stdin is a download: `< <(curl ..)`, `<<< "$(curl ..)"`
const DOWNLOAD = /^(curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod)$/u
// A here-string whose word is a quoted string or a substitution.
const HERE_STRING = new RegExp(`<<<\\s*(${LIT}\\d+${LIT}|\\$\\([^)]*\\)|\`[^\`]*\`)`, 'gu')
// Names that make a line too deep to read still worth a refusal.
const DEEP = /curl|wget|\birm\b|\biwr\b|invoke-(webrequest|restmethod)|webclient|diskpart|diskshadow|wbadmin|bcdedit|cipher|vssadmin|wmic|\bwsl\b|clear-disk|format-volume|initialize-disk|remove-partition|recyclebin|\bformat\s+[a-z]:|shadowcopy/iu
const SHELLS =/^((ba|z|da|k)?sh)$/u
// Interpreters that run the program they read from stdin when given no script file: `curl x | python3`, `| node -`, `| pwsh`.
const INTERP = /^(python[\d.]*|py|pypy[\d.]*|node|nodejs|bun|deno|perl|ruby|pwsh|powershell)$/u
const EXPR = /^(iex|invoke-expression)$/u
// A first argument that is itself a download: `$(curl ..)`, `<(curl ..)`, `` `curl ..` ``, `(irm ..)`, `((New-Object Net.WebClient).DownloadString(..))`.
const DL_ARG = new RegExp(`^(?:\\$?\\(+|${PSUBST}\\(+|\`)\\s*(?:curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod|\\(?\\s*new-object\\s+(?:system\\.)?net\\.webclient)\\b`, 'iu')
// What the walk below stops at when a wrapper's own words come first.
const INTEREST = /^(curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod|new-object|(ba|z|da|k)?sh|su|script|python[\d.]*|py|pypy[\d.]*|node|nodejs|bun|deno|perl|ruby|pwsh|powershell|cmd|eval|source|iex|invoke-expression|wsl|diskshadow|wbadmin|bcdedit|cipher|format-volume|clear-disk|initialize-disk|remove-partition|clear-recyclebin|diskpart|format|vssadmin|wmic)$/u
const SHELL_CMD = /^-\w*c$|^-command$|^\/{1,2}[ck]$/iu
const PS_CMD = /^-c(o(m(m(a(nd?)?)?)?)?)?$/iu
const ENCODED = /^-e(c|nc[a-z]*)?$/iu

// A word as a command name: no path, extension, case or the brackets a group puts on it.
const named = (w: string): string => wrapperName(w.replace(/^[$({]+/u, '').replace(/[)}]+$/u, ''))

type Stmt = { name: string; args: string[] }
// The command of one pipe stage past its wrappers and `VAR=x` words, and its arguments.
function statement(w: string[]): Stmt {
  let at = 0
  while (at < w.length) {
    const x = must(w[at]), n = named(x)
    if (/^(&|!|if|then|do|else|elif|elseif|while|until|foreach|for|switch|try|catch|finally)$|^\w+=/iu.test(x)) at++
    // `wsl --unregister` is read before wsl is skipped as a wrapper.
    else if (n === 'wsl' && w.slice(at + 1).includes('--unregister')) return { name: 'wsl', args: ['--unregister'] }
    else if (isWrapper(n, named(w[at + 1] ?? ''))) {
      const g = commandIndex(w, at, n, (y) => INTEREST.test(named(y)))
      if (g < 0) return { name: '', args: [] }
      at = g
    } else break
  }
  return { name: named(w[at] ?? ''), args: w.slice(at + 1) }
}

// A shell that reads the script from its stdin: no -c, and no script file unless -s says to read stdin anyway.
const readsStdin = (a: string[]): boolean => !a.some((x) => SHELL_CMD.test(x)) && (a.includes('-s') || a.every((x) => x.startsWith('-')))
// An interpreter reads its program from stdin with no script file (or an explicit `-`); a code flag (`-c`, `-e`, `-Command`) gives it the program, unless that is `-`.
// The short flags may carry their value glued on (`-mjson.tool`, `-c"code"`, `--eval=code`).
const CODE = /^-[A-Za-z]*[cemEp]|^--(eval|print)(=|$)/u
const interpStdin = (name: string, a: string[]): boolean => {
  const flag = /^(pwsh|powershell)$/u.test(name) ? PS_CMD : CODE
  const i = a.findIndex((x) => flag.test(x))
  return i >= 0 ? a[i + 1] === '-' : a.includes('-') || a.every((x) => x.startsWith('-'))
}
const noWhatIf = (a: string[]): boolean => !a.some((x) => /^-wh(a(t(i(f)?)?)?)?(:\$?true)?$/iu.test(x))
const decode = (b64: string): string => { try { return Array.from(atob(b64)).filter((_, i) => i % 2 === 0).join('') } catch { return '' } }

export function check(cmd: string, tool = 'Bash', depth = 0): string | null {
  if (depth > 4) return DEEP.test(cmd) ? 'the command nests too deeply to be read and still names a download or a disk command: write it out on its own' : null
  const ps = tool === 'PowerShell'
  const lits: string[] = []
  let src = ps ? cmd : splitIfs(cmd)
  // The lexer's own marks are control characters 1-5; the line's own copies would be read as marks and throw, which fails open.
  if (depth === 0) src = stripMarks(src)
  // A line continuation, and a line that ends (or, in PowerShell, starts) with a pipe, is one command line.
  src = src.replace(ps ? /`\r?\n/gu : /\\\r?\n/gu, ' ').replace(ps ? /(?<!\|)\|(?!\|)[ \t]*\r?\n\s*|\r?\n\s*\|(?!\|)/gu : /(?<!\|)\|(?!\|)[ \t]*\r?\n\s*/gu, '| ')
  // Heredoc bodies are text, except one fed to a shell, which is code; the opener stays as a redirect so the command is known to have its own stdin.
  const bodies: string[] = []
  src = heredocs(src, bodies, ' <<HD ')
  if (ps) src = src.replace(/@'[\s\S]*?'@|@"[\s\S]*?"@/gu, ' ')
  const nested: [string, string][] = bodies.map((b) => [b, 'Bash'])
  // Code inside a double-quoted string or a substitution runs too (single-quoted text does not).
  for (const m of src.replace(/'[^']*'/gu, "''").matchAll(ps ? /\$\(([^()]*)\)/gu : /\$\(([^()]*)\)|`([^`]*)`/gu)) nested.push([m[1] ?? m[2] ?? '', tool])
  const unlit = (w: string): string => w.replace(LIT_REF, (_, n) => lits[+n] ?? '')
  const text = src
    .replace(ps ? /'([^']*)'|"((?:[^"`]|`.)*)"/gu : /'([^']*)'|"((?:[^"\\]|\\.)*)"/gu, (_, a?: string, b?: string) => `${LIT}${lits.push(a ?? b ?? '') - 1}${LIT}`)
    // A stdin that is a download: `bash < <(curl ..)`, `bash <<< "$(curl ..)"`.
    .replace(/<\s*<\((?=\s*(?:curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod)\b)/giu, ` ${DLIN} (`)
    .replace(HERE_STRING, (m, w: string) => (DL_ARG.test(unlit(w)) ? ` ${DLIN} ` : m))
    .replace(/<\(/gu, `${PSUBST}(`).replace(/\d*[<>]+&?\s*[^\s;&|()<>]+/gu, (m) => (/^\d*</u.test(m) ? ` ${STDIN} ` : ' '))
  const unq = (w: string): string => joined(unlit(w))
  // The restore points through WMI: `Get-CimInstance Win32_ShadowCopy | Remove-CimInstance`, `(gwmi Win32_ShadowCopy).Delete()`.
  if (/win32_shadowcopy/iu.test(src) && /\.delete\s*\(|-method\s+delete|remove-(cim|wmi)(instance|object)|invoke-(cim|wmi)method/iu.test(src)) return `Win32_ShadowCopy removed: ${WHY_DISK}`
  for (const chain of text.split(/&&|\|\||[;&\n]|(?:^|\s)[{}](?=\s|$)/u)) {
    const stages = chain.split('|').map((s) => statement(s.trim().split(/\s+/u).filter(Boolean).map(unq)))
    for (const [k, { name, args }] of stages.entries()) {
      if (name === 'format' && args.some((a) => /^[a-z]:[\\/]?$/iu.test(a))) return `format <drive>: ${WHY_DISK}`
      if (/^(format-volume|clear-disk|initialize-disk|remove-partition)$/u.test(name) && noWhatIf(args)) return `${name}: ${WHY_DISK}`
      if (name === 'diskpart') return `diskpart: ${WHY_DISK}`
      if (name === 'vssadmin' && args.some((a) => /^(delete|resize)$/iu.test(a)) && args.some((a) => /^shadow(s|storage)$/iu.test(a))) return `vssadmin ${args.join(' ')}: ${WHY_DISK}`
      if (name === 'diskshadow') return `diskshadow: ${WHY_DISK}`
      if (name === 'wbadmin' && args.some((a) => /^delete$/iu.test(a))) return `wbadmin delete: ${WHY_DISK}`
      // bcdedit with no write switch only lists the boot entries.
      if (name === 'bcdedit' && args.some((a) => /^[/-]{1,2}(set|delete|deletevalue|import|create|copy|default|displayorder|bootsequence|timeout|dbgsettings|ems|emssettings)$/iu.test(a))) return `bcdedit ${args.join(' ')}: ${WHY_DISK}`
      // cipher /w overwrites all the free space of a drive, which takes every deleted file's data with it.
      if (name === 'cipher' && args.some((a) => /^[/-]{1,2}w(:|$)/iu.test(a))) return `cipher /w: ${WHY_DISK}`
      if (name === 'wmic' && /\bshadowcopy\b.*\bdelete\b/iu.test(args.join(' '))) return `wmic shadowcopy delete: ${WHY_DISK}`
      if (name === 'wsl') return `wsl --unregister: ${WHY_DISK}`
      if (name === 'clear-recyclebin' && noWhatIf(args)) return `Clear-RecycleBin: ${WHY_BIN}`
      // A download piped into a shell or interpreter that reads stdin, or into iex.
      // A heredoc, here-string or `< file` on the stage gives it its own stdin: the pipe's download is not what it reads.
      const fed = args.includes(STDIN)
      const runs = !fed && ((SHELLS.test(name) && readsStdin(args)) || (EXPR.test(name) && args.every((a) => a.startsWith('-'))) || (INTERP.test(name) && interpStdin(name, args)))
      if (runs && stages.slice(0, k).some((s) => DOWNLOAD.test(s.name) || (s.name === 'new-object' && s.args.some((a) => /webclient/iu.test(a)))))
        return `a download piped into ${name}: ${WHY_RUN}`
      // A download that is the code itself: `iex (irm url)`, `bash <(curl url)`, `sh -c "$(curl url)"`, `eval "$(curl url)"`.
      if (SHELLS.test(name) || INTERP.test(name) || EXPR.test(name) || /^(eval|source|\.)$/u.test(name)) {
        const first = args.filter((a) => !/^-\w*c?$/u.test(a)).join(' ')
        if (args.includes(DLIN) || DL_ARG.test(first)) return `${name} on a download: ${WHY_RUN}`
      }
      // A shell handed a command line: its string is read as a command of its own.
      const ci = args.findIndex((a) => SHELL_CMD.test(a)), pi = args.findIndex((a) => PS_CMD.test(a))
      if (SHELLS.test(name) || name === 'su' || name === 'script') { if (ci >= 0 && args[ci + 1] !== undefined) nested.push([must(args[ci + 1]), 'Bash']) }
      else if (name === 'cmd' && ci >= 0) nested.push([args.slice(ci + 1).join(' '), 'PowerShell'])
      else if (name === 'pwsh' || name === 'powershell') {
        const e = args.findIndex((a) => ENCODED.test(a))
        if (e >= 0 && args[e + 1] !== undefined) nested.push([decode(must(args[e + 1])), 'PowerShell'])
        else nested.push([args.slice(pi >= 0 ? pi + 1 : Math.max(0, args.findIndex((a) => !a.startsWith('-')))).join(' '), 'PowerShell'])
      } else if (/^(eval|iex|invoke-expression)$/u.test(name)) nested.push([args.join(' '), tool])
    }
  }
  for (const [n, t] of nested) { const why = check(n, t, depth + 1); if (why != null && why !== '') return why }
  return null
}

const MAYBE = /curl|wget|\birm\b|\biwr\b|invoke-(webrequest|restmethod|expression)|webclient|format|diskpart|vssadmin|wmic|wsl|diskshadow|wbadmin|bcdedit|cipher|shadowcopy|clear-disk|initialize-disk|remove-partition|recyclebin|\s-e/iu

export function denial(command: string, off: boolean, tool = 'Bash'): string | null {
  if (off || !(MAYBE.test(command) || MAYBE.test(flat(command)))) return null
  const why = check(command, tool)
  return why == null || why === '' ? why : `Blocked by makarasty-tools system-guard: ${why}. MAKARASTY_SYSTEM_GUARD=off turns this off.`
}

// The tools it reads the command of.
export const TOOLS = /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u
export const register: Register = on => {
  on('tool.call', { tool: TOOLS }, async ($, e, next) => {
    const command = asText(field(e, 'command')) // a Monitor on a ws has no command
    // The person's terminal has an unknown shell (often PowerShell on Windows): either reading refuses.
    const tools = e.tool === 'mcp__terminal__run_in_terminal' ? ['Bash', 'PowerShell'] : [e.tool]
    let deny: string | null = null
    try { const off = (await $.env.get('MAKARASTY_SYSTEM_GUARD')) === 'off'; deny = failClosed('system-guard', () => tools.reduce<string | null>((d, t) => d ?? denial(command, off, t), null)) } catch {
      // A bug in this guard (not a refusal) lets the call run rather than blocking every shell call.
    }
    return deny != null && deny !== '' ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
