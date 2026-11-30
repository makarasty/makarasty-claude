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

// Whether the end of `s` is inside an open quote: a ' inside "..." or a " inside '...' does not count.
function inQuote(s: string): boolean {
  let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = must(s[i])
    if (q === '"' && c === '\\') i++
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
