import { must } from './narrow.mjs'

// What the shell guards (git, delete, kill, system) share when they read the first word of a command: which words only
// run another command, and how a word the shell joins from pieces reads (`g\it`, `r^d`, `rm${IFS}-rf`). One list, so a
// wrapper one guard knows is never a bypass in another.

// A command's name as the tool: no path, no extension, lower case.
export const wrapperName = (w: string): string => must(w.replace(/\\/gu, '/').split('/').pop()).toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/u, '')

// Words that run the command after their own arguments: process wrappers, and the launchers of package tools (`npx`, `uv run`,
// `pnpm exec`, `rtk`). `bun` is one only as `bun x` (see isWrapper): `bun -e` runs code of its own.
const WRAPPER = /^(env|command|sudo|nohup|time|exec|builtin|nice|xargs|timeout|watch|coproc|ionice|stdbuf|setsid|wsl|doas|runuser|flock|taskset|strace|chronic|busybox|npx|bunx|pnpx|pnpm|yarn|uv|uvx|poetry|pipenv|rtk)$/u
// `name` is wrapperName(word); `next` the word after it.
export const isWrapper = (name: string, next?: string): boolean => WRAPPER.test(name) || (name === 'bun' && next === 'x')

// The names a guard acts on. A word is rewritten by `head` only into one of them.
const HEADS = new RegExp(`^(${WRAPPER.source.slice(2, -2)}|bun|git|rm|rmdir|rd|del|erase|remove-item|ri|find|rimraf|(ba|z|da|k)?sh|su|script|pwsh|powershell|cmd|eval|iex|invoke-expression|` +
  'taskkill|pkill|killall|stop-process|spps|kill|curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod|format|diskpart|vssadmin|wmic|' +
  'format-volume|clear-disk|initialize-disk|remove-partition|clear-recyclebin)$', 'u')

// `$IFS`, `${IFS}`, `${IFS%?}`, `$IFS$9`: Bash splits words on it, so `rm${IFS}-rf` is `rm -rf`. Only outside PowerShell.
export const IFS = /\$\{IFS[^}]*\}(?:\$\d)?|\$IFS(?:\$\d)?(?!\w)/gu
export const splitIfs = (cmd: string): string => cmd.replace(IFS, ' ')

// A word as the shell joins it from pieces: a backslash before a letter (Bash `g\it`) and a caret (cmd `r^d`) vanish.
// Quotes are joined by each guard's lexer already.
const unpiece = (w: string): string => w.replace(/[\\^](?=[A-Za-z])/gu, '')
// The word to read in a command position: the joined spelling when that names a command the guards know. A path keeps its own
// spelling (`C:\tools\rm.exe` joined is `C:toolsrm.exe`, no command), so `g\it` becomes git and `bin\rimraf` stays.
export function head(w: string): string {
  const alt = unpiece(w)
  return alt !== w && HEADS.test(wrapperName(alt)) ? alt : w
}

// The command line as a prefilter reads it: no quotes, no escapes, IFS as a space, so `g''it` and `r\m` still show their word.
export const flat = (cmd: string): string => unpiece(splitIfs(cmd).replace(/['"]/gu, ''))
