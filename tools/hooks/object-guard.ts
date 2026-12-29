import type { Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { heredocs } from './shell-words.ts'

// A REPL script that puts a JS object into a command sends its name instead of its value: `fin${{raw: 1}}.sh` (raw takes a string, 1 is a
// number) became `fin'[object Object]'.sh`, three last checks never started and an agent was set to wait hours for their logs (2026-12-29,
// M145). With .nothrow() nobody sees such a failure, while a refusal is listed under the script's result.
// Only what the interpolation itself writes counts: the bare word, or the word alone in single quotes. In double quotes, a heredoc, a longer
// quoted text or a search it is text someone meant.

const NAME = String.raw`\[object [A-Z]\w*\]`
const BASH = new RegExp(String.raw`\\.|"(?:[^"\\]|\\.)*"|'[^']*'|${NAME}`, 'gsu')
const POWERSHELL = new RegExp(String.raw`\x60.|"[^"]*"|'[^']*'|${NAME}`, 'gsu')
const ALONE = new RegExp(`^'?(${NAME})'?$`, 'u')
const SEARCH = /(?:^|[\s/\\])(?:grep|egrep|fgrep|rg|sg|findstr|Select-String|sls)(?:\.exe)?\s[^;&|\n]*$/iu

// The object's name as the command holds it (`[object Object]`), or null.
export function objectIn(command: string, tool: string): string | null {
  if (!command.includes('[object ')) return null
  const s = heredocs(command, [], ' ')
  for (const m of s.matchAll(tool === 'PowerShell' ? POWERSHELL : BASH)) {
    const name = ALONE.exec(m[0])?.[1]
    const before = s.slice(0, m.index)
    // `'...'\''[object Object]'\''...'` is a quoted text that has the word in quotes of its own.
    if (name === undefined || (m[0].startsWith("'") && before.endsWith("\\'"))) continue
    if (!SEARCH.test(before)) return name
  }
  return null
}

export function denial(command: string, off: boolean, tool = 'Bash'): string | null {
  const name = off ? null : objectIn(command, tool)
  return name === null ? null
    : `Not run (object-guard): the command holds "${name}", a JS object where its text should be. ` +
      'In a REPL script ${{raw: x}} takes only a string: write ${{raw: String(n)}}, or plain ${n}; $(...) takes the whole command as a plain string; of a command result pass its text. ' +
      'Nothing of this command ran, so start no wait for its output. MAKARASTY_OBJECT_GUARD=off turns this off.'
}

export const register: Register = on => {
  on('tool.call', { tool: /^(?:Bash|PowerShell|Monitor)$/u }, async ($, e, next) => {
    const deny = denial(asText(field(e, 'command')), (await $.env.get('MAKARASTY_OBJECT_GUARD')) === 'off', e.tool)
    return deny === null ? next(e) : { deny }
  }).catch((_$, e, next) => next(e))
}
