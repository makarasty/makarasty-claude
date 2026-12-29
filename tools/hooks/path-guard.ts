import type { Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { register as objectGuard } from './object-guard.ts'
import { heredocs } from './shell-words.ts'

// Git Bash eats the backslashes of an unquoted word: `cd C:\Users\mky\x` becomes `cd C:Usersmkyx` and fails with "cannot change to".
// 210 file-not-found failures in 14 days of the owner's chats (to 2026-12-21) were part of this. Refuses a Bash line with an
// unquoted drive path that has a single backslash; quotes keep the backslashes, `\\` is a written backslash, and a heredoc body is text.

const MESSAGE = (word: string): string =>
  `Blocked by makarasty-tools path-guard: Git Bash drops the backslashes of an unquoted Windows path, so ${word} would reach the command as a different path. Write it with forward slashes (C:/Users/...) or in single quotes. MAKARASTY_PATH_GUARD=off turns this off.`

const WORD_BEFORE = /[\w./\\:-]/u

// The unquoted drive path word (`C:\Users\x`) the shell would mangle, or null.
export function eaten(command: string): string | null {
  if (!/[A-Za-z]:\\/u.test(command)) return null
  const s = heredocs(command, [], ' ')
  let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i] ?? ''
    if (q === "'") { if (c === "'") q = ''; continue }
    if (q !== '') {
      if (c === '\\') i++
      else if (c === q.slice(-1)) q = ''
      continue
    }
    if (c === '\\') { i++; continue }
    if (c === "'" || c === '"') { q = c; continue }
    if (c === '$' && s[i + 1] === "'") { q = "$'"; i++; continue }
    if (c === '#' && (i === 0 || /\s/u.test(s[i - 1] ?? ''))) { const nl = s.indexOf('\n', i); i = nl === -1 ? s.length : nl; continue }
    if (/[A-Za-z]/u.test(c) && s[i + 1] === ':' && s[i + 2] === '\\' && s[i + 3] !== '\\' && !WORD_BEFORE.test(s[i - 1] ?? ' ')) {
      return /^\S{1,60}/u.exec(s.slice(i))?.[0] ?? `${c}:\\`
    }
  }
  return null
}

export function denial(command: string, off: boolean): string | null {
  if (off) return null
  const word = eaten(command)
  return word === null ? null : MESSAGE(word)
}

export const register: Register = (on, options) => {
  objectGuard(on, options)
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    let deny: string | null = null
    try { deny = denial(asText(field(e, 'command')), (await $.env.get('MAKARASTY_PATH_GUARD')) === 'off') } catch {
      // A bug in this guard (not a refusal) lets the call run rather than blocking every shell call.
    }
    return deny === null ? next(e) : { deny }
  }).catch((_$, e, next) => next(e))
}
