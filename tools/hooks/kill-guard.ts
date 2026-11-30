import type { Register } from 'claude-code'
import { must, asText, field } from './narrow.mjs'
import { failClosed, flat, head as joined, inQuoteAt, isWrapper, splitIfs, stripMarks, wrapperName } from './shell-words.ts'

// Refuses killing a process BY NAME: `taskkill /IM`, `Stop-Process -Name`, `Get-Process x | Stop-Process`, `pkill`,
// `killall`, `kill $(pgrep x)`. A name matches every process of that name, and on a shared box that includes other
// sessions' dev servers, test runners and the person's own tools (a `taskkill /IM node.exe` once killed a sandbox proxy
// that another chat was using). Allowed: by PID (`taskkill /PID 4242 /F`, `Stop-Process -Id 4242`, `kill 4242`). `taskkill /T` is refused: it takes the whole child tree.
// Exception: `taskkill /PID $p.Id /T` (or `kill $pid` after `cmd & pid=$!`) when the same command started that process, `$p = Start-Process ... -PassThru`
// or `$!`: the tree is the one it launched, the kill-after limit every long run needs.
// Look the PID up first (Get-CimInstance Win32_Process, `netstat -ano`, `ps`), check it is yours, then kill that PID.
// Shape borrowed from git-guard and delete-guard: a function hook, quotes masked, no process spawned. The person can
// still run anything themselves with `!`.
// Not read: wmic/CIM Terminate, `.Kill()` on a Get-Process object, and a variable or foreach loop that holds the name
// (`$p = Get-Process node; Stop-Process -Id $p.Id`); widen if one bites.
const WHY = 'it kills every process of that name, other sessions\' and the person\'s own included. Find the PID first (`Get-CimInstance Win32_Process`, `netstat -ano`, `ps`), check it is yours, then kill that PID: `taskkill /PID <n> /F` (from Git Bash `taskkill //PID <n> //F`: it rewrites `/PID` into a path), `Stop-Process -Id <n>`, `kill <n>`'
const TREE = 'taskkill /T kills the whole child tree, which can include other sessions\' processes: kill the one PID (`taskkill /PID n /F`; from Git Bash `taskkill //PID n //F`), then each child you own by its PID'
// The lexer swaps each quoted word for this mark and its index.
const LIT = '\u0001'
const LIT_REF = new RegExp(`${LIT}(\\d+)${LIT}`, 'gu')
const SHELL = /^((ba|z|da|k)?sh|pwsh|powershell|cmd|script)$/u
const SHELL_CMD = /^-\w*c$|^-command$|^\/{1,2}[ck]$/iu
// Wrappers whose own options (and the values of some) come before the command they run.
// (the shared list of wrappers, plus the two Windows launchers) and the subcommand word of a package tool that runs one: `pnpm exec`, `uv run`, `bun x`.
const LAUNCH = /^(call|start)$/u
const PKG = /^(bun|npm|pnpm|yarn|uv|poetry|pipenv)$/u
const PKG_SUB = /^(run|exec|dlx|x|tool)$/u
// The options of each wrapper that take the next word as their value (`xargs -r kill` has none: -r is a flag).
const VALUED: Record<string, RegExp> = {
  xargs: /^-[adEILnPs]$/u, sudo: /^(-[ughpCrtU]|--user|--group)$/u, doas: /^-[uC]$/u, runuser: /^-[ugc]$/u, timeout: /^(-[sk]|--signal|--kill-after)$/u,
  nice: /^-n$/u, env: /^-[uCS]$/u, ionice: /^-[cnp]$/u, stdbuf: /^-[ioe]$/u,
}
const ID = /^-id(:|$)/iu
const GET_PROC = /^(get-process|gps)$/u
// A word as the tool name: no quote marks, path or extension, lower case.
const base = (w: string): string => w.replace(/^\$?[({]+/u, '').replace(/^.*[\\/]/u, '').replace(/\.(exe|cmd|bat)$/iu, '').toLowerCase()

// Heredoc bodies. One fed to a shell (`bash <<EOF`, `bash -s <<EOF`, `cat <<EOF | sh`) is code and goes to `nested`; any
// other (a commit message) is text and is dropped. A `<<` inside quotes or `$(( ))` is no heredoc, and one with no
// terminator line leaves its lines as commands. Each line is read once, with a window around each `<<` and a scan budget.
function heredocs(cmd: string, nested: [string, string][]): string {
  const lines = cmd.split('\n'), out: string[] = []
  let budget = 100000
  for (let i = 0; i < lines.length; i++) {
    const line = must(lines[i])
    let n = 0, p = i + 1
    for (const m of line.matchAll(/(?<!<)<<-?[ \t]*['"]?(\w+)['"]?/gu)) {
      if (++n > 20) break
      const head = line.slice(0, m.index)
      if (inQuoteAt(head) || head.lastIndexOf('((') > head.lastIndexOf('))')) continue
      const tag = (m[1] ?? '')
      let j = p
      while (j < lines.length && budget-- > 0) {
        const t = must(lines[j]).trim()
        if (t.startsWith(tag) && !/\w/u.test(t[tag.length] ?? '')) break
        j++
      }
      if (j >= lines.length || budget <= 0) continue
      const before = line.slice(Math.max(0, m.index - 80), m.index), rest = line.slice(m.index + m[0].length, m.index + m[0].length + 200)
      const code = /(?:^|[\s;&|(])(?:ba|z|da|k)?sh(?:[ \t]+-[\w-]+)*[ \t]*$/u.test(before) || /^[^;&|]*\|\s*(?:\S*[/])?(?:ba|z|da|k)?sh(?:\s+-[\w-]+)*\s*(?:$|[;&|])/u.test(rest)
      if (code) nested.push([lines.slice(p, j).join('\n'), 'Bash'])
      p = j + 1
    }
    out.push(line.replace(/(?<!<)<<-?[ \t]*['"]?\w+['"]?/gu, ' '))
    i = p - 1
  }
  return out.join('\n')
}

// The text where a substitution can still run: the body of a single-quoted string is inert in Bash and in PowerShell
// (a backtick there is text, or PowerShell's escape). An unclosed quote hides nothing.
function live(s: string, ps: boolean): string {
  const esc = ps ? '`' : '\\'
  let out = '', q = ''
  for (let i = 0; i < s.length; i++) {
    const c = must(s[i])
    if (c === esc) { out += s.slice(i, i + 2); i++ }
    else if (q) { if (c === q) q = ''; out += c }
    else if (c === "'") { const e = s.indexOf("'", i + 1); if (e < 0) { out += s.slice(i); break } out += "''"; i = e }
    else { if (c === '"') q = c; out += c }
  }
  return out
}

// Where the command of a `powershell`/`pwsh` line starts in its arguments: after -c/-Command (any prefix) or, Windows PowerShell's
// positional form, at the first word past its own options. -File and -EncodedCommand run no readable text.
function psStart(args: string[]): number[] {
  const out: number[] = []
  for (let k = 0; k < args.length; k++) {
    const a = must(args[k])
    if (/^-c(o(m(m(a(nd?)?)?)?)?)?$/iu.test(a)) return [...out, k + 1] // the options end here; a later -c is the command's own
    if (/^-(f(ile)?|e(c|nc\w*)?)$/iu.test(a)) return out
    if (!a.startsWith('-')) return [...out, k]
    if (/^-(no\w*|sta|mta|l(ogin)?)$/iu.test(a)) continue
    if (/^-(ex\w*|ep|w\w*|i(f|nputformat)|o(f|utputformat)|v(e\w*)?|conf\w*|settingsfile|psconsolefile|custompipename)$/iu.test(a)) k++
    // An unknown option: its next word is its value or the command. Both are read; a guard that checks more is safe.
    else if (args[k + 1] !== undefined && !must(args[k + 1]).startsWith('-')) { out.push(k + 1); k++ }
  }
  return out
}

export function check(cmd: string, tool = 'Bash', depth = 0): string | null {
  // Too deep to read: a line that still names a kill command is refused rather than guessed.
  if (depth > 4) return /taskkill|pkill|killall|stop-process|spps|\bkill\b/iu.test(cmd) ? 'the command nests too deeply to be read and still names a kill command: write it out on its own' : null
  if (tool !== 'PowerShell') cmd = splitIfs(cmd)
  // The lexer's own marks are control characters 1-5; the line's own copies would be read as marks and throw, which fails open.
  if (depth === 0) cmd = stripMarks(cmd)
  const lits: string[] = [], nested: [string, string][] = []
  const ps = tool === 'PowerShell'
  // A PowerShell single-quoted here-string (`@'..'@`) is text; `@".."@` still runs its `$(..)`, and in Bash `@'` is a quote after @.
  let text = heredocs(cmd, nested)
  if (ps) text = text.replace(/@'[\s\S]*?'@/gu, ' ')
  for (const m of live(text, ps).matchAll(ps ? /\$\(([^()]*)\)|[<>]\(([^()]*)\)/gu : /\$\(([^()]*)\)|[<>]\(([^()]*)\)|`([^`]*)`/gu)) nested.push([m[1] ?? m[2] ?? (m[3] ?? ''), tool])
  text = text.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/gu, (_, a?: string, b?: string) => `${LIT}${lits.push(a ?? b ?? '') - 1}${LIT}`)
    .replace(/\d*[<>]+&?\s*[^\s;&|()<>]+/gu, ' ')
  const unq = (w: string): string => joined(w.replace(LIT_REF, (_, n) => lits[+n] ?? ''))
  // The command word of one statement and its arguments, past wrappers (`sudo -u root`, `timeout -s KILL 5`, `VAR=x`).
  const parse = (s: string): { head: string; args: string[] } => {
    const w = s.trim().split(/\s+/u).filter(Boolean).map(unq)
    let at = 0, wrap = ''
    for (; at < w.length; at++) {
      const x = must(w[at]).replace(/^\$?[({]+/u, ''), name = wrapperName(x)
      if (isWrapper(name, wrapperName(w[at + 1] ?? '')) || LAUNCH.test(name)) wrap = name
      else if (PKG.test(wrap) && PKG_SUB.test(x)) continue
      else if (/^(&|!|if|then|do|else|elif|while|until)$|^\w+=/u.test(x)) continue
      else if (wrap && x.startsWith('-')) { if (VALUED[wrap]?.test(x) === true) at++ }
      else if (!(wrap && /^(\d+[smhd]?|\/[a-z])$/iu.test(x))) break
    }
    return { head: base(w[at] ?? ''), args: w.slice(at + 1) }
  }
  // Each variable's LAST assignment decides: `$p = Start-Process ... -PassThru` (PowerShell) and `pid=$!` (Bash) make it ours, any later one (`$p = Get-Process node`, `pid=$(pgrep node)`) takes that back.
  const assigns = [...text.matchAll(/\$(\w+)\s*=\s*([^;\n]*)/gu), ...text.matchAll(/(?:^|[\s;&|(])(\w+)=([^\s;&|]*)/gu)].sort((a, b) => a.index - b.index)
  const last = new Map(assigns.map((m) => [(m[1] ?? '').toLowerCase(), (m[2] ?? '').trim()]))
  const started = new Set([...last].filter(([, v]) => v === '$!' || /^(start-process|saps|start)\b[^|]*-passthru\b/iu.test(v)).map(([k]) => k))
  // A Bash variable holding what a name lookup found.
  const named = new Set([...last].filter(([, v]) => /^(\$\(|`)\s*(pgrep|pidof)\b/u.test(v)).map(([k]) => k))
  // `$p.Id` or `$pid` of such a variable, or `$!` itself.
  const own = (w: string): boolean => { const m = /^\$(?:\(\$(\w+)\.id\)|(\w+)\.id|\{?(\w+)\}?)$/iu.exec(w); return w === '$!' || (!!m && started.has((m[1] ?? m[2] ?? (m[3] ?? '')).toLowerCase())) }
  for (const chain of text.split(/&&|\|\||[;&\n]/u)) {
    const stages = chain.split('|'), whole = unq(chain)
    for (let i = 0; i < stages.length; i++) {
      // A brace block belongs to the pipe stage it sits in: `Get-Process x | % { Stop-Process -Id $_.Id }` is fed by Get-Process.
      for (const stmt of must(stages[i]).split(/[{}]/u)) {
        const { head, args } = parse(stmt)
        if (/^(eval|iex|invoke-expression)$/u.test(head)) nested.push([args.join(' '), tool])
        else if (SHELL.test(head)) {
          const win = /^(pwsh|powershell)$/u.test(head), fs = win ? psStart(args) : [args.findIndex((w) => SHELL_CMD.test(w)) + 1]
          for (const f of fs) if (f > 0 || (win && f === 0)) nested.push([args.slice(f).join(' '), win ? 'PowerShell' : 'Bash'])
        } else if (head === 'taskkill') {
          // By PID, or filtered on a PID, is fine; a name (/IM, or a /FI on anything but PID) is not.
          const pid = args.some((w) => /^[/-]{1,2}pid$/iu.test(w))
          const fi = args.flatMap((w, k) => (/^[/-]{1,2}fi$/iu.test(w) ? [args[k + 1] ?? ''] : []))
          if (args.some((w) => /^[/-]{1,2}im$/iu.test(w)) || (!pid && fi.some((f) => !/^\s*pid\s+eq\s+\d+\s*$/iu.test(f)))) return `taskkill /IM (or /FI on a name): ${WHY}`
          const target = args[args.findIndex((w) => /^[/-]{1,2}pid$/iu.test(w)) + 1]
          if (args.some((w) => /^[/-]{1,2}t$/iu.test(w)) && !(pid && target !== undefined && own(target))) return TREE
        } else if (head === 'pkill' || head === 'killall') return `${head}: ${WHY}`
        else if (head === 'stop-process' || head === 'spps' || (head === 'kill' && tool === 'PowerShell')) {
          // -ProcessName is -Name's alias.
          if (args.some((w) => /^-(n(a(m(e)?)?)?|pr(o(c(e(s(s(n(a(m(e)?)?)?)?)?)?)?)?)?)(:|$)/iu.test(w))) return `Stop-Process -Name: ${WHY}`
          const feeders = stages.slice(0, i).map((s) => parse(must(s.split(/[{}]/u)[0])))
          // Fed by a Get-Process that names no Id, the pipeline chose the processes by name, whatever -Id says after it.
          // ... unless a later stage narrows it to one Id (`| Where-Object { $_.Id -eq 4242 } |`).
          const narrowed = /\$_\.id\s+-eq\s+\d+/iu.test(unq(stages.slice(0, i).join('|')))
          if (!narrowed && feeders.some((f) => (GET_PROC.test(f.head) || (tool === 'PowerShell' && f.head === 'ps')) && !f.args.some((w) => ID.test(w)))) return `Get-Process <name> | Stop-Process: ${WHY}`
          // Fed by anything else with no -Id: only a feeder asking for an Id shows it is by PID.
          if (i > 0 && !args.some((w) => ID.test(w)) && !/-id\b|\.id\b|owningprocess/iu.test(unq(stages.slice(0, i).join('|')))) return `<pipeline> | Stop-Process: ${WHY}`
          const sub = /-id[:\s]+\$?\(+\s*(?:get-process|gps)\b([^)]*)/iu.exec(whole)
          if (sub && !/-id\b/iu.test(must(sub[1]))) return `Stop-Process -Id (Get-Process <name>).Id: ${WHY}`
        } else if (head === 'kill' && tool !== 'PowerShell' && args.some((w) => w === '-1')) return "kill -1: pid -1 is every process the user may signal, other sessions' and the person's own included. Kill the one PID you own (kill <n>)"
        else if (head === 'kill' && (/\b(pgrep|pidof)\b/u.test(whole) || (/\b(ps|tasklist)\b/u.test(whole) && /\b(grep|findstr|awk)\b/u.test(whole)) || /\bps\s[^|;&)]*-C\b/u.test(whole) || args.some((w) => named.has(/^\$\{?(\w+)\}?$/u.exec(w)?.[1]?.toLowerCase() ?? '')))) return `kill with a PID looked up by name: ${WHY}`
      }
    }
  }
  for (const [n, t] of nested) { const why = check(n, t, depth + 1); if (why != null && why !== '') return why }
  return null
}

const MAYBE = /taskkill|pkill|killall|stop-process|spps|\bkill\b/iu

export function denial(command: string, off: boolean, tool = 'Bash'): string | null {
  if (off || !(MAYBE.test(command) || MAYBE.test(flat(command)))) return null
  const why = check(command, tool)
  return why == null || why === '' ? why : `Blocked by makarasty-tools kill-guard: ${why}. MAKARASTY_KILL_GUARD=off turns this off, or ask the person to run it themselves with \`!\`.`
}

// The tools it reads the command of.
export const TOOLS = /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u
export const register: Register = on => {
  on('tool.call', { tool: TOOLS }, async ($, e, next) => {
    const command = asText(field(e, 'command')) // a Monitor on a ws has no command
    // The person's terminal has an unknown shell (often PowerShell on Windows): either reading refuses.
    const tools = e.tool === 'mcp__terminal__run_in_terminal' ? ['Bash', 'PowerShell'] : [e.tool]
    let deny: string | null = null
    try { const off = (await $.env.get('MAKARASTY_KILL_GUARD')) === 'off'; deny = failClosed('kill-guard', () => tools.reduce<string | null>((d, t) => d ?? denial(command, off, t), null)) } catch {
      // A bug in this guard (not a refusal) lets the call run rather than blocking every shell call.
    }
    return deny != null && deny !== '' ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
