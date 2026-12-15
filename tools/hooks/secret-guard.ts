import type { Register } from 'claude-code'
import { filled, fieldsOf, isList, isRecord } from './narrow.mts'

// Refuses a Write/Edit/MultiEdit/NotebookEdit that puts a live-looking secret (API key, bot token, webhook URL,
// private key) into a file inside the project. A file in the project is committed, pasted into chats and read by
// every other session on the tree; the same value in the config dir or an environment variable is not. A function
// hook: a few regexes over the NEW text only (Write content, Edit new_string, each MultiEdit edit's new_string,
// NotebookEdit new_source), no process. The person can still write the value themselves.
//
// Every pattern needs a real value body after its prefix, so the pattern text in docs and source does not match
// itself (the commit skill's scan works the same way); a test runs this file and its test through `check`.
//
// Allowed on purpose:
//  - any file outside the working directory tree: the config dir (notify keeps its real tokens in
//    ${CLAUDE_CONFIG_DIR:-~/.claude}/makarasty/notify/*.json, and that folder passes even when the session runs in ~),
//    scratch and temp folders;
//  - inside the tree, the files git ignores by convention: `.env`, `.env.local`, `.env.<name>.local` and
//    `.claude/settings.local.json`. The project's own .gitignore is NOT read (no $.fs call, so a custom
//    ignore list is not honoured); `.env.example`, `.env.production`, `*.pem` and the rest are scanned, because
//    they are committed;
//  - a value that is obviously fake, judged on the token body after the prefix (a prefix like `sk_test_` is
//    not a marker): it contains xxxx, your_, example, dummy, fake, decoy or test (any case), a placeholder run
//    (123456789, abcdefghij) or ten of one character (AAAAAAAAAA). In a test path (a test, tests, __tests__, spec,
//    fixtures folder, or a *.test.* / *.spec.* file) mock, sample, demo, placeholder, abcdef, 123456,
//    987654, 9f8e7d, six ascending or descending characters in a row and Stripe's public docs key count too.
//    `<` and `>` are not markers: they never occur in a token body, so `sk-<your key>` is no token to begin
//    with. The markers stay few: a real key containing one by chance is a one-in-a-million event;
//  - a token that is not new: an Edit/MultiEdit whose old_string already holds it, or a Write/NotebookEdit over a
//    file that already holds it (read with $.fs after a hit; unreadable or missing = new). The guard stops NEW
//    secrets, not edits near an old fixture.
// Deviations from the plain patterns: an OpenAI-style `sk-` body must be 32+ characters with a digit and an
// upper-case letter, and without a hyphen after its first 8 (a `sk-proj-` key keeps its hyphens), so a kebab-case
// CSS class or word is no key. A Google API key (AIza prefix) is NOT matched: Firebase and Maps web keys are
// public by design and sit in committed config. A Twilio SK SID is NOT matched either: it is an identifier, and
// its secret is a bare 32-hex string no pattern can tell from a hash. No Bearer or JWT pattern: too noisy.
// Git Bash (/c/...) and WSL (/mnt/c/...) paths are read as c:/... for the inside-the-project test.
// A secret split over two edits, or encoded, is not seen; widen the scan if that bites.

// The patterns and the fake markers live in secrets.mts, shared with the codex skill's prompt check.
import { find } from './secrets.mts'
export { find, KINDS } from './secrets.mts'
export type { Hit, Kind } from './secrets.mts'

const TEST_DIR = /^(tests?|__tests__|__fixtures__|fixtures?|specs?)$/iu
const IGNORED = /^(\.env(\.local|\.[^/]*\.local)?)$/iu

// A path with forward slashes only, a long-path prefix (backslash, backslash, ?, backslash) dropped: it is not a folder.
const slash = (p: string): string => p.replace(/^\\\\\?\\/u, '').replace(/\\/gu, '/').replace(/^\/(?:mnt\/)?([A-Za-z])(?=\/|$)/u, '$1:')
// Segments of `p` resolved against `base`, lower-cased (a case alias is read as the same folder: over-refuses, never lets one by).
function segs(p: string, base: string): string[] {
  const w = slash(p)
  const out: string[] = []
  for (const s of (/^(?:[A-Za-z]:)?\//u.test(w) ? w : `${slash(base)}/${w}`).split('/')) {
    if (s === '..') out.pop()
    else if (s && s !== '.') out.push(s.toLowerCase())
  }
  return out
}
const under = (root: string[], p: string[]): boolean => root.length > 0 && root.length <= p.length && root.every((s, i) => p[i] === s)

// Where a write lands: `cwd` the session's folder, `safe` folders that always pass (the config dir).
export type Env = { cwd: string; safe: string[] }

// null = let it be written, otherwise the message the model is told.
export function check(path: string, text: string, env: Env, old = ''): string | null {
  const p = segs(path, env.cwd)
  const name = path.replace(/\\/gu, '/').split('/').pop() ?? ''
  // Test folders count below the project root only: a session folder `C:/Users/dev/specs/proj` is no test folder.
  const inTests = p.slice(segs(env.cwd, env.cwd).length, -1).some((s) => TEST_DIR.test(s)) || /\.(test|spec)\./iu.test(name)
  const hit = find(text, inTests, old)
  if (!hit) return null
  if (!under(segs(env.cwd, env.cwd), p) || env.safe.some((s) => s !== '' && under(segs(s, env.cwd), p))) return null
  if (IGNORED.test(name) || (name.toLowerCase() === 'settings.local.json' && p.at(-2) === '.claude')) return null
  return `Blocked by makarasty-tools secret-guard: ${path} would get a ${hit.kind} (${hit.mask}). A file in the project is committed, ` +
    'pasted and read by other chats. Put the value in .env (gitignored) or the config dir and read it from the environment; ' +
    "if this is a fake test value, mark it fake: include 'fake' or 'example' in it. The person can write the real value " +
    'themselves, by hand or with `!`. MAKARASTY_SECRET_GUARD=off turns this off.'
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
// The path, the new text and the replaced text of each tool: Write content, Edit new_string/old_string,
// MultiEdit edits[].new_string/old_string, NotebookEdit new_source.
export function fields(e: object): { path: string; text: string; old: string } {
  const i = fieldsOf(e)
  const edits = isList(i['edits']) ? i['edits'].map((x) => (isRecord(x) ? x : null)) : []
  return {
    path: str(i['file_path']) || str(i['notebook_path']),
    text: [str(i['content']), str(i['new_string']), str(i['new_source']), ...edits.map((x) => str(x?.['new_string']))].join('\n'),
    old: [str(i['old_string']), ...edits.map((x) => str(x?.['old_string']))].join('\n'),
  }
}

export const register: Register = on => {
  on('tool.call', { tool: /^(Write|Edit|MultiEdit|NotebookEdit)$/u }, async ($, e, next) => {
    let deny: string | null = null
    try {
      const { path, text, old } = fields(e)
      // Cheap first: no hit even under the strictest reading (not a test path), no env or cwd call.
      if (path && find(text, false, old) && (await $.env.get('MAKARASTY_SECRET_GUARD')) !== 'off') {
        const home = filled(await $.env.get('USERPROFILE')) ?? filled(await $.env.get('HOME')) ?? ''
        const cfg = filled(await $.env.get('CLAUDE_CONFIG_DIR')) ?? (home === '' ? '' : `${home}/.claude`)
        const file = path.startsWith('~') && home ? home + path.slice(1) : path
        // A Write or notebook edit over a file that already holds the token adds nothing new.
        const was = e.tool === 'Write' || e.tool === 'NotebookEdit' ? await $.fs.read(file).catch(() => '') : ''
        deny = check(file, text, { cwd: await $.session.cwd(), safe: [cfg] }, `${old}\n${typeof was === 'string' ? was : ''}`)
      }
    } catch {
      // A bug in this guard (not a refusal) lets the write through rather than blocking every edit.
    }
    return deny != null && deny !== '' ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
