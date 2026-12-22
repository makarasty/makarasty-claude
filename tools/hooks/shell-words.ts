import { must } from './narrow.mts'

// What the shell guards (git, delete, kill, system) share when they read the first word of a command: which words only
// run another command, and how a word the shell joins from pieces reads (`g\it`, `r^d`, `rm${IFS}-rf`). One list, so a
// wrapper one guard knows is never a bypass in another.

// A command's name as the tool: no path, no extension, lower case.
export const wrapperName = (w: string): string => must(w.replace(/\\/gu, '/').split('/').pop()).toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/u, '')

// Words that run the command after their own arguments: process wrappers, and the launchers of package tools (`npx`, `uv run`,
// `pnpm exec`, `rtk`, `winpty`, `cross-env`, `dotenv --`, cmd's `call`). `bun` is one only as `bun x`, `npm` only as `npm exec` (see isWrapper): `bun -e` runs code of its own.
const WRAPPER = /^(env|command|sudo|nohup|time|exec|builtin|nice|xargs|timeout|watch|coproc|ionice|stdbuf|setsid|wsl|doas|runuser|flock|taskset|strace|chronic|busybox|npx|bunx|pnpx|pnpm|yarn|uv|uvx|poetry|pipenv|rtk|winpty|cross-env|dotenv|call)$/u
// `name` is wrapperName(word); `next` the word after it.
export const isWrapper = (name: string, next?: string): boolean => WRAPPER.test(name) || (name === 'bun' && next === 'x') || (name === 'npm' && (next === 'exec' || next === 'x'))

// The names a guard acts on. A word is rewritten by `head` only into one of them.
const HEADS = new RegExp(`^(${WRAPPER.source.slice(2, -2)}|bun|npm|git|rm|rmdir|rd|del|erase|remove-item|ri|find|rimraf|(ba|z|da|k)?sh|su|script|pwsh|powershell|cmd|eval|iex|invoke-expression|` +
  'taskkill|pkill|killall|stop-process|spps|kill|curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod|format|diskpart|vssadmin|wmic|' +
  'format-volume|clear-disk|initialize-disk|remove-partition|clear-recyclebin)$', 'u')

// `$IFS`, `${IFS}`, `${IFS%?}`, `$IFS$9`: Bash splits words on it, so `rm${IFS}-rf` is `rm -rf`. Only outside PowerShell.
// `${IFS_DIR}` is another variable: after IFS only a modifier (`%`, `:`, `#`...) may follow, never a name character.
export const IFS = /\$\{IFS(?!\w)[^}]*\}(?:\$\d)?|\$IFS\$\d|\$IFS(?!\w)/gu
export const splitIfs = (cmd: string): string => cmd.replace(IFS, ' ')

// A word as the shell joins it from pieces: a backslash before a letter (Bash `g\it`) and a caret (cmd `r^d`) vanish.
// Quotes are joined by each guard's lexer already. A caret counts only between letters: a leading one is a regex anchor
// (`grep '^rm'`), not a cmd escape.
const unpiece = (w: string): string => w.replace(/\\(?=[A-Za-z])|(?<=[A-Za-z])\^(?=[A-Za-z])/gu, '')
// The word to read in a command position: the joined spelling when that names a command the guards know. A path keeps its own
// spelling (`C:\tools\rm.exe` joined is `C:toolsrm.exe`, no command), so `g\it` becomes git and `bin\rimraf` stays.
export function head(w: string): string {
  const alt = unpiece(w)
  return alt !== w && HEADS.test(wrapperName(alt)) ? alt : w
}

// The command line as a prefilter reads it: no quotes, no escapes, IFS as a space, so `g''it` and `r\m` still show their word.
export const flat = (cmd: string): string => unpiece(splitIfs(cmd).replace(/['"]/gu, ''))

// Package tools and rtk run the command after their own subcommand word and options: `pnpm exec git stash`, `uv run --with x git
// stash`, `rtk proxy git stash`. Their first other word is a script or tool name (`pnpm vitest run tools/hooks/git`), and no later
// word is the command: the walk stops there.
const PKG = /^(bunx?|npm|npx|pnpx|pnpm|yarn|uvx?|poetry|pipenv|rtk)$/u
const PKG_SUB = /^(run|exec|dlx|x|tool|proxy)$/u
// The index after `from` of the command a wrapper runs, or -1: the first word `hit` accepts. For a package tool only the first word
// that is not an option or a subcommand counts, or the one after an option that may take it as its value.
export function commandIndex(words: string[], from: number, wrapper: string, hit: (w: string) => boolean): number {
  if (!PKG.test(wrapper)) return words.findIndex((w, k) => k > from && hit(w))
  let valued = false
  for (let k = from + 1; k < words.length; k++) {
    const w = must(words[k])
    if (w.startsWith('-')) { valued = !w.includes('='); continue }
    if (PKG_SUB.test(w)) { valued = false; continue }
    if (hit(w)) return k
    if (!valued) return -1
    valued = false
  }
  return -1
}

// The guards' lexers mark quoted words with control characters 1 to 5; a line that carries its own copies would be read as marks
// and throw, which fails open. They are blanks to a shell too.
export const stripMarks = (cmd: string): string => Array.from(cmd, (c) => (c >= '\u0001' && c <= '\u0005' ? ' ' : c)).join('')

// A guard that throws on a line must not let it through: a crash would then be permission. `run` is the guard's own check, already
// past its prefilter (a line it does not name is never lexed, so never throws); the denial names the guard and its off switch.
export function failClosed(guard: string, run: () => string | null): string | null {
  try { return run() } catch {
    return `Blocked by makarasty-tools ${guard}: the guard hit an internal error reading this line, and a line it cannot read is not let through. Split it into simpler commands, or ask the person to run it themselves with \`!\`. MAKARASTY_${guard.replaceAll('-', '_').toUpperCase()}=off turns this off.`
  }
}

// Whether the end of `s` is inside an open quote: a ' inside "..." or a " inside '...' does not count, and a backslash escapes the next
// character outside quotes too (`echo it\'s; python3 <<EOF` opens no quote, reviewed 2026-12-01).
function inQuote(s: string): boolean {
  let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = must(s[i])
    if (c === '\\' && q !== "'") i++
    else if (q) { if (c === q) q = '' }
    else if (c === '"' || c === "'") q = c
  }
  return q !== ''
}
// Whether the end of `before` is inside an open quote of its own command: a `$(` opened inside a double quote starts a command
// where quotes begin afresh (`git commit -m "$(cat <<'EOF'`), so only what follows that `$(` counts.
export function inQuoteAt(before: string): boolean {
  const sub = before.lastIndexOf('$(')
  return inQuote(sub >= 0 && sub > before.lastIndexOf(')') ? before.slice(sub + 2) : before)
}

// Whether the end of `before` is inside a comment: a `<<EOF` there opens nothing, so the lines under it are commands.
function inComment(before: string): boolean {
  return [...before.matchAll(/(?:^|[\s;&|(])#/gu)].some((m) => !inQuoteAt(before.slice(0, m.index)))
}

// Windows PowerShell runs the first word past its own options as the command (`powershell git stash`); -c/-Command, any prefix, takes the
// rest. Returns where the command starts in `w`, or -1 (-File, -EncodedCommand: nothing readable). One copy for every guard: the copies had drifted.
export const psStart = (w: string[], from = 0): number[] => {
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

// What stands before a heredoc or here-string that makes it code: a command word that is a shell (or an interpreter) by name or by path
// (`/bin/bash`, `bash.exe`), or the same in quotes in command position (`"C:\Program Files\Git\bin\bash.exe"`), flags only. A quote counts only
// around the whole command word: `--title "misses /bin/bash" <<EOF` and `grep 'sh' <<EOF` run no shell (reviewed 2026-12-01). Before that day
// each guard had its own copy, and the `.exe`, the path or the quote defeated one or another.
const SH = String.raw`(?:ba|z|da|k)?sh(?:\.exe)?`
const INTERP = String.raw`(?:python[\d.]*|py|pypy[\d.]*|node|nodejs|bun|deno(?:[ \t]+run)?|perl|ruby)(?:\.exe)?`
const precedes = (names: string): RegExp => new RegExp(String.raw`(?:(?:^|[\s;&|(/\\])${names}|(?:^|[;&|(])\s*["'](?:[^"']*[\\/])?${names}["'])(?:[ \t]+-[\w-]*)*[ \t]*$`, 'iu')
const SHELL_BEFORE = precedes(SH)
const INTERP_BEFORE = precedes(INTERP)
// `cat <<EOF | bash`: the shell is on the other side of a pipe.
const SHELL_AFTER = new RegExp(String.raw`^[^;&|]*\|\s*(?:"[^"]*[\\/]|\S*[\\/])?${SH}['"]?(?:\s+-[\w-]+)*\s*(?:$|[;&|])`, 'iu')
// A bash ANSI-C string ($'...') is one word, spaces and all.
const HERE_STRING = /<<<[ \t]*(\$'(?:[^'\\]|\\.)*'|'[^']*'|"(?:[^"\\]|\\.)*"|[^\s;&|()<>]+)/gu

// Heredoc bodies and here-strings, cut from `cmd`. One fed to a shell's own stdin (`bash <<EOF`, flags only, or `cat <<EOF | bash`) is code and goes to
// `nested`; one fed to an interpreter (`python <<EOF`) goes to `scripts` when the caller wants them; one fed to a script (`sh x.sh <<EOF`) or any
// other command (commit messages) is that command's text and is dropped. Only the body goes: the rest of the opening line (`<<EOF && git push`)
// is still a command line. A `<<` inside quotes or `$(( ))` is no heredoc, and one with no terminator line leaves its lines as commands. Linear:
// each line is read once, at most 20 openers per line and a scan budget in total (a regex over 160 KB of `a<<b` took 17 s, past the hook's time
// limit, and the guard was skipped). A here-string stays in the text (a caller that lexes it itself passes `strings = false`).
// A pipe into a wrapper (`| sudo bash`, `| xargs`) is not read as a shell; upgrade if that bites.
// `opener` is what stays in place of each real heredoc's `<<TAG` (a caller that must know the command has its own stdin passes a redirect).
export function heredocs(cmd: string, nested: string[], opener = ' ', scripts?: string[], strings = true): string {
  const lines = cmd.split('\n'), out: string[] = []
  let budget = 100000
  for (let i = 0; i < lines.length; i++) {
    const line = must(lines[i])
    let n = 0, p = i + 1, from = 0, text = ''
    if (strings) for (const m of line.matchAll(HERE_STRING)) {
      if (++n > 20) break
      const lead = line.slice(0, m.index)
      if (inQuoteAt(lead) || lead.lastIndexOf('((') > lead.lastIndexOf('))')) continue
      const w = must(m[1])
      if (SHELL_BEFORE.test(lead.slice(-80)) || SHELL_AFTER.test(line.slice(m.index + m[0].length, m.index + m[0].length + 200))) nested.push(w.startsWith("$'") ? w.slice(2, -1) : w[0] === "'" ? w.slice(1, -1) : w[0] === '"' ? w.slice(1, -1).replace(/\\(["\\$`])/gu, '$1') : w)
    }
    for (const m of line.matchAll(/(?<!<)<<-?[ \t]*['"]?(\w+)['"]?/gu)) {
      if (++n > 20) break
      const lead = line.slice(0, m.index)
      if (inComment(lead.slice(-2000))) break // the comment runs to the end of the line, any later opener with it
      // A heredoc this reader takes for quoted text (an unclosed `((` fools it) is not cut, but an interpreter's script is still read: the old
      // delete-guard copy did, and `grep -c '((' a; python3 <<EOF` hid a delete from it (2026-12-01).
      const skip = inQuoteAt(lead) || lead.lastIndexOf('((') > lead.lastIndexOf('))')
      const tag = (m[1] ?? '')
      let j = p
      while (j < lines.length && budget-- > 0) {
        const t = must(lines[j]).trim()
        if (t.startsWith(tag) && !/\w/u.test(t[tag.length] ?? '')) break
        j++
      }
      if (j >= lines.length || budget <= 0) continue
      const before = line.slice(Math.max(0, m.index - 80), m.index), rest = line.slice(m.index + m[0].length, m.index + m[0].length + 200)
      if (skip) { if (scripts && INTERP_BEFORE.test(before)) scripts.push(lines.slice(p, j).join('\n')); continue }
      if (SHELL_BEFORE.test(before) || SHELL_AFTER.test(rest)) nested.push(lines.slice(p, j).join('\n'))
      else if (scripts && INTERP_BEFORE.test(before)) scripts.push(lines.slice(p, j).join('\n'))
      text += line.slice(from, m.index) + opener; from = m.index + m[0].length // only a real heredoc's opener goes
      p = j + 1
    }
    out.push(text + line.slice(from))
    i = p - 1
  }
  return out.join('\n')
}
