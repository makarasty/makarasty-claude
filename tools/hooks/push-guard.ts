import type { EngineInterface, Register } from 'claude-code'
import { gitSubs, plain } from './git-guard.ts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { flat, stripMarks } from './shell-words.ts'
import { isTelegramPrompt, telegramWords } from './telegram.ts'
import { configDir, deliveredPairs, inboxAnswer, type Heard } from './consent.ts'
import { itemId } from '../skills/inbox/core.mts'
import { must, asText, field, isRecord, fieldsOf } from './narrow.mts'
import { keyFile, repoKey, reposDir } from './push-repos.mts'
import { asked, asksPush, bareVeto, pushQ, sendQ, tellsAll, withdraws, yes, yesToPush } from './push-words.mts'
export { asksPush, commitPushQ, yesToPush } from './push-words.mts'

// A push leaves this machine: it runs only on the person's own word in this turn (2026-11-12, asked "block git push
// without my word in the turn?": «Да, хук»; three pushes nobody asked for on 11-10; docs/COMPLAINTS.md C13). His word:
//  - a prompt he typed (composer or the phone bridge) with a sentence that tells a push («запушь», «пушим», "push
//    it"): not a question, not negated in that sentence («пушить не надо», "don't push"), not a word about the guard;
//  - a "yes" he typed right after this chat's end-of-turn ask that named a push;
//  - his yes to an AskUserQuestion of this turn whose question names a push;
//  - his answer to this chat's push question given in the inbox chat or on the phone, as a dialog result or as the
//    prompt that starts this turn, only beside the hook's record of his act (consent.ts Heard), never on its text alone.
// A brief, another session's message, a paste, an app reminder or a standing answer is not his word. Typed during a
// turn, "stop, don't push" withdraws it. `--dry-run`/`-n` is no push. MAKARASTY_PUSH_GUARD=off drops it.
// 2026-11-16 «можешь спокойно сам пушить»: a plain push of a named branch runs without his word (a bare name that is a tag in
// the repository, or that git cannot say, needs it: pushesTag); force, delete, tags, mirror, any other flag, or a push with no
// branch named (it may be main) still needs it.
// 2026-12-11 (owner, AskUserQuestion pick; 368 push asks in 30 days, 13 refusals of about 205, none about file contents; «если мы
// пушим в этот проект 200 раз за день, это 200 бесполезных вопросов»): a plain push to main/master or the remote's default branch
// also runs with no word when the repository is known (push-repos.mts, read for every push URL of the remote, pushurl and pushInsteadOf
// applied: a remote his word once let a push go to, recorded only by the push his yes let through for its target, or one he said yes to
// in the 30 days before this rule, push-repos-seed.mts). An unknown repository asks as before, and the yes that lets the push run
// records it. Tags, a URL instead of a remote name, refspecs of other shapes, force and the rest are unchanged. Withdrawing one
// repository: he says «в X без спроса не пушить» / "ask before pushing" (a one-off «не пушь» does not) and the next shell
// call deletes its file; his next yes records it again.
// A push inside a script (`npm run release`), an alias from ~/.gitconfig or a GUI client is not seen; this
// stops a chat's own unasked `git push`, not a determined bypass.

export const MESSAGE =
  'Blocked by makarasty-tools push-guard: this push (a tag, a branch git does not know, a form that is not a plain ' +
  '`git push <remote> <branch>`, or main/master of a repository he has not yet allowed pushes to) needs the person\'s own word in this turn, and none came (his answer in the inbox or on the phone counts; a brief, ' +
  'another chat\'s message, a standing answer or a plugin message the inbox has no record of his answer for does not). A plain `git push <remote> <branch>` of a work branch, or of main/master in a repository he already allowed, needs no word. ' +
  '--force, +ref, --delete, :ref and --mirror are refused outright by git-guard: no yes lets them run. Ask with AskUserQuestion: the branch, the remote and the ' +
  'commits it sends, options "Да, пушь" / "Нет". His yes (or a typed «запушь») lets the push run, and the repository is remembered, so the next push there is not asked until he says «без спроса не пушить» (or "ask before pushing") for it. MAKARASTY_PUSH_GUARD=off turns this off.'
// A line that names a push and made the guard throw is not let through.
const CRASH = 'Blocked by makarasty-tools push-guard: the guard hit an internal error reading this line, and a line it cannot read is not let through. Split it into a plain `git push <remote> <branch>` on its own, or ask the person to run it themselves with `!`. MAKARASTY_PUSH_GUARD=off turns this off.'

// A path into the folder or a move into it, not the word: a grep or a commit message that names it runs.
const HEARD = /heard[-_]?answers["']?[\\/]|[\\/]heard[-_]?answers(?=["'\s;&|)]|$)|(?:^|[;&|\n(]\s*)(?:cd|pushd|chdir|sl|set-location|push-location)\s+(?:-\w+\s+)?["']?heard[-_]?answers(?![\w-])/iu
// The lexer joins a quoted word to the one before it with \u0002.
const ALIAS_PUSH = new RegExp(String.raw`^config\s.*\balias\.\S+\s+["']?!?(git[\s${'\u0002'}]+)?push\b`, 'u')
export const HEARD_MESSAGE =
  'Blocked by makarasty-tools push-guard: heard-answers is the inbox\'s record of the person\'s own answers, written only by ' +
  'the plugin at the moment he answers. A chat does not read around it or write it. To get his word, ask him (AskUserQuestion).'
// The folder of known repositories (push-repos.mts): a chat that writes it lets itself push to main unasked. The word itself is refused,
// wherever it stands in a command or a path (a folder made with mkdir, a Join-Path, a link), except the two source files that carry
// it in their names. Not seen: a link to the folder or to its parent under another name, a shell glob (push-r*), a path built at run
// time; resolving a link needs a stat per path of a command, which the hook does not do (checked 2026-12-11: no cheap realpath here).
const REPOS = /push-?repos/iu
const REPOS_SOURCE = /push-?repos(?:-seed)?\.mts/giu
const SEED_RUN = /push-?repos-seed/iu
export const SEED_MESSAGE =
  'Blocked by makarasty-tools push-guard: push-repos-seed with --write records repositories as allowed to push, which only the person decides. ' +
  'Tell him to run it himself in the prompt with ! (for example: ! node tools/hooks/push-repos-seed.mts --write). The dry run, without --write, may be run here.'
// What the seed reads: a chat that writes a transcript could forge the yes it finds.
const TRANSCRIPT = /[\\/]projects[\\/][^\\/\s"']+[\\/][^\\/\s"']*\.jsonl/iu
const WRITES = /(?<![=-])>|\btee\b|\bsed\s+(?:-\S+\s+)*-\w*i|\b(?:cp|mv|dd|truncate|install|ln)\b|Set-Content|Add-Content|Out-File|Copy-Item|Move-Item|WriteAllText|writeFile|appendFile/iu
export const TRANSCRIPT_MESSAGE =
  'Blocked by makarasty-tools push-guard: a session transcript (projects/<folder>/<session>.jsonl) is written by the app only; the person\'s push yes is read from it. ' +
  'This line names one and also writes (>, tee, cp, mv, sed -i, writeFile, Out-File...). Reading it is fine: read in a call of its own that prints to the screen, and write what you need in a separate call.'
const touchesRecord = (text: string): boolean => REPOS.test(text.replace(REPOS_SOURCE, ''))
const writesTranscript = (cmd: string): boolean => TRANSCRIPT.test(cmd) && WRITES.test(cmd.replace(/\d*>&\d+|\d*>\s*(?:\/dev\/null|nul\b)/giu, ' '))
export const REPOS_MESSAGE =
  'Blocked by makarasty-tools push-guard: push-repos is the record of the repositories the person allowed pushes to, written only by ' +
  'the plugin when his yes lets a push run. A chat does not read around it or write it. To get his word, ask him (AskUserQuestion).'


// The text of an inbox-delivered answer says yes to a push (framed by the app or not: consent.ts reads it). Text alone
// grants nothing: heardYes must hold for the same question.
export function deliveredYes(text: string): boolean {
  return deliveredPairs(text).some((p) => pushQ(p.question) && yes(p.answer))
}
// His answer on record (consent.ts Heard) says yes to this chat's push `question`; a question that is none has no yes. A typed or
// routed one must tell the push itself («да, пушь»): a bare «да» typed in the inbox chat, or written on the phone and tied to this
// question by a model, may answer something else he was shown. The way is judged per pick (a pair's own `via`), so a routed «да»
// on the push question stays routed when he taps another question of the same dialog afterwards.
export function heardYes(question: string, heard: Heard | undefined): boolean {
  if (!heard || !(pushQ(question) || sendQ(question))) return false
  return heard.pairs.some((p) => {
    const via = p.via ?? heard.via
    if (!(pushQ(p.question) || sendQ(p.question))) return false
    return tellsAll(p.answer) || (pushQ(question) && pushQ(p.question) && (via === 'typed' || via === 'routed' ? asksPush(p.answer) : yes(p.answer)))
  })
}

// `gh repo create --push` sends the whole repository out with no `git push` on the line. Quoted text only names it.
const ghPush = (cmd: string, tool: string): boolean => /(?:^|[;&|(\n])\s*gh\s+repo\s+create\b[^;&|\n]*\s--push(?![\w-])/u
  .test(plain(cmd, tool === 'PowerShell').replace(/"(?:[^"\\]|\\.)*"|'[^']*'/gu, '""'))

const MENTIONS = /\bgit\b|\$/iu
export function pushes(cmd: string, tool: string): boolean {
  const line = stripMarks(cmd)
  if (ghPush(line, tool)) return true
  // `g''it push` and `g\it push` are git to the shell: the prefilter reads the line as the guards' lexers join it.
  if (!MENTIONS.test(line) && !MENTIONS.test(flat(line))) return false
  // `git -c alias.p=push p`. Cut into commands first: one regex over the whole line was quadratic in its `git` words.
  if (line.split(/[;&|\n]/u).some((s) => { const at = s.search(/\bgit\b/iu); return at >= 0 && /\s-c\s*["']?alias\.[^\s=]+=["']?!?(git\s+)?push\b/iu.test(s.slice(at)) })) return true
  // A dry run: --dry-run, or -n in a cluster of push's own short flags (not `-onoop`, a push option).
  return gitSubs(line, tool).some(({ sub }) => (/^push(\s|$)/u.test(sub) && !/\s(--dry-run|-[fuqvd46]*n[fuqvd46]*)(\s|$)/u.test(must(sub.split(/\s--(\s|$)/u)[0]))) ||
    /^(subtree\s+push|send-pack)(\s|$)/u.test(sub) || ALIAS_PUSH.test(sub))
}


// A push that needs no word is an allowlist, decided with git and not guessed from the words (red team 2026-11-30: every regex
// for "a plain branch push" leaked a tag, a ref spelled another way, or a repository named in a form it did not read):
//  1. the text: one `git push` in the line, written `git [-C <path>] push [-u|--set-upstream|-q|--quiet] <remote> <branch>` (or
//     `<branch>:<branch>`, or HEAD); at most one static place (that -C, or one leading cd/Set-Location/pushd/Push-Location joined
//     by && or ;); no subshell, variable, backtick, heredoc, env prefix, alias, `bash -c`, and no `git tag`/`update-ref`/`branch`
//     /`config` in the same line (the line could make the ref it then pushes);
//  2. git (parsePlain's result is only the question; plainPushOk asks git, with GIT_OPTIONAL_LOCKS=0): the remote is a configured
//     one, the branch exists as refs/heads/<name> and not as a tag of that name, and it is neither main/master nor the remote's
//     default branch. A read that fails counts as no: he is asked.
// `src` is HEAD or a branch name, `dst` the branch it updates on the remote (the same name for `git push origin feature`);
// both are bare names, HEAD:Max being how a worktree that holds a detached HEAD pushes (the owner's daily form, measured).
export type PlainPush = { repo: string[]; remote: string; src: string; dst: string }

// The text with every quoted string lifted out, so what is left is the shell's own words: a double-quoted string that would
// run code ($( ), ${ }, a backtick) makes the line undefined; the others are kept in `quoted` and stand as \uE000<n>\uE000.
const BS = String.fromCharCode(92)
function mask(cmd: string): { text: string; quoted: string[] } | undefined {
  const quoted: string[] = []
  let text = ''
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i] ?? ''
    if (c === BS && (cmd[i + 1] === '"' || cmd[i + 1] === "'")) return undefined // an escaped quote: two readers may disagree where a string ends
    if (c !== '"' && c !== "'") { text += c; continue }
    let j = i + 1
    while (j < cmd.length && cmd[j] !== c) j += c === '"' && cmd[j] === '\\' ? 2 : 1
    if (j >= cmd.length) return undefined // an unclosed quote
    const inner = cmd.slice(i + 1, j)
    if (c === '"' && /\$[({]|`/u.test(inner)) return undefined
    text += `\uE000${quoted.length}\uE000`
    quoted.push(inner)
    i = j
  }
  return { text, quoted }
}
const TOKEN = String.raw`(\uE000\d+\uE000|[^\s;&|()\uE000<>]+)`
const CD = String.raw`(?:cd|pushd|Set-Location|Push-Location|sl)`
// A place named in the line: a cd of any kind, -C, --git-dir, --work-tree, or a git config override.
const PLACES = new RegExp(String.raw`(?:^|[;&|\s])(?:${CD}|popd|Pop-Location)(?=[\s;&|]|$)|\s-C\s|--git-dir|--work-tree`, 'giu')
const SEGMENT = new RegExp(String.raw`(?:^|[;&|\n])\s*(?:timeout\s+\d+[smhd]?\s+)?git\s+(?:-C\s+${TOKEN}\s+)?push((?:\s+[^\s;&|()\uE000<>]+)*)\s*(?=$|[;&|\n])`, 'u')
const LEADING_CD = new RegExp(String.raw`^\s*${CD}\s+(?:-(?:Literal)?Path\s+)?${TOKEN}\s*(?:&&|;)`, 'iu')
// Why a line is not a plain push, so the refusal can say it. `form`: the shape of the line is what failed (other commands, a
// variable, a flag), and the same push written alone might pass; otherwise the target itself needs his word.
// `unknown`: the push is to main/master or the default branch and its push URLs are not all known (push-repos.mts): the only refusal
// his yes turns into a record, and the URLs it records.
export type Why = { why: string; form: boolean; unknown?: string[] | undefined }
const form = (why: string): Why => ({ why, form: true })
const target = (why: string, unknown?: string[]): Why => ({ why, form: false, unknown })
// Case matters here: `git -c` (a config override) is not `git -C` (a path).
// What can run other code or make the ref it pushes. Characters count anywhere; a word (eval, export, xargs, sh -c, alias) only where a
// command starts, never inside a branch name (`feature/export-csv`, `fix/eval-harness`, `x/xargs`).
const CHARS: [RegExp, string][] = [
  [/[`$]/u, 'a variable or a command substitution on the line'],
  [/<</u, 'a heredoc on the line'],
  [/[()]/u, 'parentheses (a subshell or a group) on the line'],
]
const LEAD = String.raw`^\s*(?:(?:timeout\s+\d+\S*|time|nohup|command|env|sudo|exec)\s+)*`
const COMMANDS: [RegExp, string][] = [
  [new RegExp(String.raw`${LEAD}(?:(?:ba|z|da|k)?sh(?:\.exe)?\s+(?:-\w+\s+)*-\w*c\b|(?:pwsh|[Pp]ower[Ss]hell)(?:\.exe)?\b[^;&|\n]*-c|eval\b|iex\b|Invoke-Expression\b|cmd(?:\.exe)?\s*/c|xargs\b)`, 'u'), 'a nested shell or eval on the line'],
  [new RegExp(String.raw`^\s*\w+=|${LEAD}export\b`, 'u'), 'an environment variable set on the line'],
  [new RegExp(String.raw`${LEAD}alias\b|\bgit\s+-c\b`, 'u'), 'a git alias or config override on the line'],
  [/\bgit\s+(?:tag|update-ref|branch|config|symbolic-ref|replace|notes|fast-import|filter-branch|worktree|submodule)\b/u, 'a command on the line that can make or move the ref it pushes (git tag, update-ref, branch, ...)'],
]
const NAME = /^[A-Za-z0-9_][\w./@-]*$/u
const flagOk = (w: string): boolean => ['-u', '--set-upstream', '-q', '--quiet'].includes(w)

function readPlain(cmd: string, tool: string): PlainPush | Why {
  if (ghPush(cmd, tool)) return target('gh repo create --push sends this repository to GitHub')
  const m = mask(plain(cmd, tool === 'PowerShell'))
  if (!m) return form('a quoted string that runs code ($( ), a backtick) or an unclosed quote')
  // A redirection (2>&1, > log, PowerShell *> log) is no word of the command: taken out before the line is cut at & and >.
  // The exit status a line reports on (`$?`, `$LASTEXITCODE`, `$env:TEMP`) runs nothing; any other `$` still does or may.
  const text = m.text.replace(/\$(?:\?|LASTEXITCODE\b|env:\w+)/gu, 'V').replace(/[\d*]?>&\d+|[\d*]?>>?\s*(?:\uE000\d+\uE000|[\w./\\:-]+)/gu, ' ')
  const commands = text.split(/&&|\|\||[;&|\n]/u)
  const trick = CHARS.find(([re]) => re.test(text)) ?? COMMANDS.find(([re]) => commands.some((c) => re.test(c)))
  if (trick) return form(trick[1])
  // Each `git` followed by `push` in one command, counted word by word: a lazy regex over the line was quadratic, and a padded
  // push outran the hook's time limit.
  let pushesOnLine = 0
  for (const c of commands) {
    let git = false
    for (const [w] of c.matchAll(/\bgit\b|\b(?:push|send-pack)\b/gu)) {
      if (w === 'git') git = true
      else if (git) { pushesOnLine++; git = false }
    }
  }
  // The guard's own lexer counts pushes on the raw line as well: where the two readings differ (an escaped quote hid a push), no word
  // of the line is trusted.
  const lexed = gitSubs(stripMarks(cmd), tool).filter(({ sub }) => /^push(\s|$)|^(?:subtree\s+push|send-pack)(\s|$)/u.test(sub)).length
  if (lexed !== pushesOnLine) return form('the line reads differently to the shell lexer and to this guard (an escaped quote, nested quotes)')
  if (pushesOnLine > 1) return form('more than one push on the line')
  const seg = SEGMENT.exec(text)
  if (!seg) return form('the push is not written as `git [-C path] push ...` at the start of a command (a prefix, a wrapper or a different subcommand)')
  const places = text.match(PLACES)?.length ?? 0
  const lift = (t: string): string => t.replace(/^\uE000(\d+)\uE000$/u, (_all, n: string) => m.quoted[Number(n)] ?? '\uE001')
  let where: string | undefined
  if (places > 1) return form('more than one place named (cd, -C, --git-dir)')
  if (places === 1) {
    const named = seg[1] ?? LEADING_CD.exec(text)?.[1]
    where = named === undefined ? undefined : lift(named)
  }
  if (places === 1 && (where === undefined || where === '' || /[$`%~*?<>\uE001]/u.test(where))) return form('a folder (cd, -C) that is not a plain path in front of the push')
  const words = (seg[2] ?? '').split(/\s+/u).filter(Boolean)
  const badFlag = words.find((w) => w.startsWith('-') && !flagOk(w))
  if (badFlag !== undefined) return target(`flag ${badFlag} (only -u, --set-upstream, -q need no word)`)
  const args = words.filter((w) => !w.startsWith('-'))
  if (args.length < 2) return target('no branch named (`git push` alone may go to main)')
  if (args.length > 2) return target('more than one branch or ref named')
  const [remote = '', spec = ''] = args
  const sides = spec.split(':')
  const src = sides[0] ?? '', dst = sides[1] ?? src
  const branchName = (n: string): boolean => NAME.test(n) && !/\.\.|\/$|\.lock$|^(?:refs|heads|tags|remotes|notes)\//u.test(n)
  if (!/^[\w][\w.-]*$/u.test(remote)) return target(`"${remote}" is a URL or a path, not a configured remote name`)
  if (sides.length > 2 || (src !== 'HEAD' && !branchName(src)) || (sides.length === 2 && (dst === 'HEAD' || !branchName(dst)))) return target(`"${spec}" is not a plain branch name (a refs/... name, a tag, a delete, a force or a refspec of another shape)`)
  return { repo: where === undefined ? [] : ['-C', where], remote, src, dst }
}
export function parsePlain(cmd: string, tool: string): PlainPush | undefined {
  const r = readPlain(cmd, tool)
  return 'why' in r ? undefined : r
}
// The text half alone: main and master are never plain, so the rule registry's canary holds without a git read.
export const plainPush = (cmd: string, tool: string): boolean => {
  const p = parsePlain(cmd, tool)
  return p !== undefined && p.dst !== 'main' && p.dst !== 'master'
}

type Git = Pick<EngineInterface, 'process' | 'session' | 'env' | 'fs' | 'clock'>

// The record of known repositories (push-repos.mts). A missing folder, an unreadable record or a URL with no key is "not known": he is
// asked, never let through.
async function isKnownUrl($: Pick<Git, 'env' | 'fs'>, url: string | undefined): Promise<boolean> {
  const key = url === undefined ? undefined : repoKey(url)
  const config = await configDir($)
  return key !== undefined && config !== undefined && (await $.fs.exists(`${reposDir(config)}/${keyFile(key)}`).catch(() => false))
}
// A push goes to every push URL of the remote (`git remote get-url --push --all` applies pushurl and pushInsteadOf; the fetch URL does
// not, so `git config remote.origin.pushurl <elsewhere>` in an earlier call would otherwise be let through): all of them must be known.
export async function isKnownUrls($: Pick<Git, 'env' | 'fs'>, urls: readonly string[]): Promise<boolean> {
  for (const u of urls) if (!(await isKnownUrl($, u))) return false
  return urls.length > 0
}
export const urlLines = (out: string | undefined): string[] => (out ?? '').split(/\r?\n/u).map((l) => l.trim()).filter(Boolean)
const pushUrls = async (git: Read, remote: string): Promise<string[]> => urlLines(await git('remote', 'get-url', '--push', '--all', remote))
async function recordUrl($: Pick<Git, 'env' | 'fs'>, url: string | undefined, at: number): Promise<void> {
  const key = url === undefined ? undefined : repoKey(url)
  const config = await configDir($)
  if (key === undefined || config === undefined || (await isKnownUrl($, url))) return
  await $.fs.write(`${reposDir(config)}/${keyFile(key)}`, JSON.stringify({ key, at: new Date(at).toISOString() }))
}
type Read = (...args: string[]) => Promise<string | undefined>
// git run in the repository the line names (the session's folder, then the -C or cd the line holds), or why that cannot be told.
async function gitOf($: Git, p: PlainPush): Promise<Read | Why> {
  const cwd = await $.session.cwd().catch(() => undefined)
  if (cwd === undefined || cwd === '') return form('the session folder is unknown, so the repository cannot be read')
  // Git for Windows reads `-C /c/x` as C:\c\x: a path the shell wrote as /c/x goes to it as C:/x, and the session's own folder needs no -C.
  const named = p.repo[1] === undefined ? undefined : p.repo[1].replace(/^\/([A-Za-z])(?=\/|$)/u, (_m, d: string) => `${d.toUpperCase()}:`)
  const norm = (x: string): string => x.replaceAll(BS, '/').replace(/\/+$/u, '').toLowerCase()
  const repo = named === undefined || norm(named) === norm(cwd) ? [] : ['-C', named]
  return async (...args) => {
    const r = await $.process.run(['git', '-C', cwd, ...repo, ...args], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
    return r?.exitCode === 0 ? r.stdout : undefined
  }
}

// Whether git agrees that this push is of a work branch, or of main/master or the default branch of a repository he allowed
// pushes to (see 2 above): true, or why not.
export async function plainVerdict($: Git, cmd: string, tool: string): Promise<true | Why> {
  const p = readPlain(cmd, tool)
  if ('why' in p) return p
  const git = await gitOf($, p)
  if (typeof git !== 'function') return git
  // A read that fails is not a verdict on the push: the line was valid in form, so the same push run from its own folder may pass.
  const remotes = (await git('remote'))?.split(/\r?\n/u)
  if (remotes === undefined) return form('git could not read the repository the line names')
  if (!remotes.includes(p.remote)) return target(`"${p.remote}" is not a configured remote of this repository`)
  const refs = (await git('show-ref'))?.split(/\r?\n/u).map((l) => l.split(' ')[1] ?? '')
  if (refs === undefined) return form('git could not list the refs of the repository the line names')
  // A branch: refs/heads/<name> exists and no tag carries the name (`git push origin v1.2.0` could be either).
  const branch = (n: string | undefined): n is string => n !== undefined && n !== '' && refs.includes(`refs/heads/${n}`) && !refs.includes(`refs/tags/${n}`)
  const why = (n: string): Why => target(refs.includes(`refs/tags/${n}`) ? `"${n}" is also a tag` : `"${n}" is not an existing local branch`)
  const head = p.src === 'HEAD' ? (await git('symbolic-ref', '--short', 'HEAD'))?.trim() : undefined // undefined: detached
  if (p.src !== 'HEAD' && !branch(p.src)) return why(p.src)
  if (p.src === 'HEAD' && p.dst === 'HEAD' && !branch(head)) return target('HEAD is detached or not a branch')
  if (p.src === 'HEAD' && p.dst !== 'HEAD' && head !== undefined && !branch(head)) return why(head)
  const dst = p.dst === 'HEAD' ? head : p.dst
  if (!branch(dst)) return why(dst ?? 'HEAD')
  // A bare branch name does not always go to the branch of that name: push.default=upstream sends it to its upstream (a dry run
  // of `feature` tracking origin/main showed feature:main, 2026-12-22), and remote.<name>.push renames it.
  if (p.src === p.dst && p.dst !== 'HEAD') {
    if (((await git('config', '--get-all', `remote.${p.remote}.push`)) ?? '').trim() !== '') return target(`remote.${p.remote}.push is configured and may send "${dst}" elsewhere`)
    const mode = (await git('config', '--get', 'push.default'))?.trim()
    const merge = mode === 'upstream' || mode === 'tracking' ? (await git('config', '--get', `branch.${dst}.merge`))?.trim() : undefined
    if (merge !== undefined && merge !== '' && merge !== `refs/heads/${dst}`) return target(`push.default=${mode} sends "${dst}" to ${merge}`)
  }
  if (dst === 'main' || dst === 'master') {
    const urls = await pushUrls(git, p.remote)
    return (await isKnownUrls($, urls)) ? true : target(`${dst} needs his word in a repository he has not yet allowed pushes to`, urls)
  }
  // origin/HEAD is not set in a repository that was not cloned: then main and master above are all that is known.
  const dflt = (await git('symbolic-ref', `refs/remotes/${p.remote}/HEAD`))?.trim().replace(`refs/remotes/${p.remote}/`, '')
  if (dflt !== dst) return true
  const urls = await pushUrls(git, p.remote)
  return (await isKnownUrls($, urls)) ? true : target(`"${dst}" is the default branch of ${p.remote}, a repository he has not yet allowed pushes to`, urls)
}
export async function plainPushOk($: Git, cmd: string, tool: string): Promise<boolean> {
  return (await plainVerdict($, cmd, tool)) === true
}

// Withdrawal (his words: «в X без спроса не пушить»). Names the message gives: Latin words that are no push words, matched loosely
// (lower case, no - _ .) as part of the last part of a recorded key, so «lifelines» finds life-lines-app. With no name it is this
// session's own repository (the remote origin, or the only remote). A name that matches no record forgets nothing, and the chat is
// told so: it never falls back to this repository. Deleting is done by node, as gates.ts does: the engine has no fs delete.
const STOP = new Set(['push', 'pushing', 'pushed', 'without', 'asking', 'ask', 'before', 'never', 'dont', 'don', 'didn', 'doesn', 'not', 'word', 'permission', 'this', 'that', 'the', 'for', 'repo', 'repository', 'project', 'please', 'again', 'main', 'master', 'origin', 'github', 'any', 'and', 'you', 'okay', 'from', 'anymore'])
const squash = (x: string): string => x.toLowerCase().replace(/[-_.]/gu, '')
const safeDecode = (x: string): string => { try { return decodeURIComponent(x) } catch { return x } }
async function forget($: Git, text: string): Promise<string> {
  try {
    const config = await configDir($)
    if (config === undefined) return 'Push consent: the record of allowed repositories could not be located; nothing was forgotten.'
    const dir = reposDir(config)
    const records = (await $.fs.list(dir).catch(() => [])).filter((f) => f.kind === 'file' && f.name.endsWith('.json')).map((f) => ({ file: f.name, key: safeDecode(f.name.slice(0, -5)) }))
    const names = [...new Set(ownWords(text).toLowerCase().match(/[a-z][a-z0-9._-]{2,}/gu) ?? [])].filter((w) => !STOP.has(w) && squash(w).length >= 4)
    let victims = records.filter((r) => names.some((n) => squash(r.key.split('/').at(-1) ?? '').includes(squash(n))))
    if (names.length && !victims.length) {
      return 'Push consent: no recorded repository matches ' + names.map((n) => '«' + n + '»').join(', ') + '; nothing was forgotten (recorded: ' + (records.map((r) => r.key.split('/').at(-1)).slice(0, 12).join(', ') || 'none') + ').'
    }
    if (!names.length) {
      const cwd = await $.session.cwd().catch(() => '')
      const out: Read = async (...a) => { const r = await $.process.run(['git', '-C', cwd, ...a], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined); return r?.exitCode === 0 ? r.stdout : undefined }
      const remotes = ((await out('remote')) ?? '').split(/\r?\n/u).filter(Boolean)
      const remote = remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : undefined
      const keys = cwd === '' || remote === undefined ? [] : (await pushUrls(out, remote)).map(repoKey)
      victims = records.filter((r) => keys.some((k) => k !== undefined && r.file === keyFile(k)))
      if (!victims.length) return 'Push consent: this repository was not on the record of allowed ones; nothing to forget.'
    }
    for (const v of victims) await $.process.run(['node', '-e', 'require("fs").rmSync(process.argv[1],{force:true})', dir + '/' + v.file], { timeoutMs: 3000 }).catch(() => undefined)
    return 'Push consent: forgot ' + victims.map((v) => v.key).join(', ') + '; the next push to main/master there asks him again.'
  } catch { return 'Push consent: the record could not be read; nothing was forgotten.' }
}

// His word let this push run: the repository it goes to is allowed from now on, for every chat (push-repos.mts). Only the push that the
// guard refused for its target (main/master or the default branch of a repository not yet allowed) records anything, and it records
// the URLs that refusal named: a work-branch push, a tag or a push of another form says nothing about which repository he meant.
// A failure here records nothing and never stops the push.
async function remember($: Git, command: string, tools: string[]): Promise<void> {
  try {
    for (const t of tools) {
      if (!pushes(command, t)) continue
      const v = await plainVerdict($, command, t)
      if (v === true || v.unknown === undefined) continue
      for (const u of v.unknown) await recordUrl($, u, await $.clock.now())
      return
    }
  } catch { /* the push goes on; the next one asks again */ }
}

// What the guard says of a command line: true (nothing to hold), or the refusal. A line that names a push and makes the guard throw
// is refused: a crash is not permission. `next` is not called in here, so a failure beneath is not this guard's.
export async function verdictOf($: Git, command: string, tools: string[]): Promise<true | Why | string> {
  try {
    if (!tools.some((t) => pushes(command, t))) return true
    for (const t of tools) {
      const v = await plainVerdict($, command, t)
      if (v !== true) return v
    }
    return true
  } catch {
    return /push|send-pack/u.test(flat(stripMarks(command))) ? CRASH : true
  }
}

// The refusal says what stopped the push from being plain. A line that failed on its shape may well be a work branch: it leads
// with the rerun that needs no word, so the person is not asked for what a plain push does not need.
const RERUN = 'If it is a work branch (not main/master, no tag, no force or delete), do not ask him: run the push alone, as `git push <remote> <branch>` (or `git -C <path> push <remote> <branch>`), in its own Bash call; that runs without his word.'
export const refusal = (w: Why): string => `Not a plain push: ${w.why}.${w.form ? ` ${RERUN}` : ''}\n${MESSAGE}`


// ok: his word for a push in this turn; lastAsk: this chat's last end-of-turn ask. Fresh on every module load (a reload
// forgets a word: one more question, never a push).
let state = { ok: false, lastAsk: '' }

// His request to be asked again before pushes (2026-12-11, his pick: «в X без спроса не пушить» withdraws one repository): not a
// one-off «не пушь», which withdraws only this turn's word. A negation of the push, then «без спроса/меня/разрешения»; or «спрашивай
// перед пушем»; or "ask before pushing", "don't push without asking". «запушь без спроса» is the opposite and does not match.
const ASK_AGAIN = /(?<![a-zа-яёіїєґ])(?:без\s+(?:спроса|вопросов|разрешения|моего\s+(?:слова|разрешения))\s+не\s+(?:за)?пуш|не\s+(?:за)?пуш\w*[^.!?\n]*без\s+(?:спроса|меня|разрешения|моего\s+(?:слова|разрешения))|спрашивай[^.!?\n]*(?:перед|до)\s+пуш|ask\s+(?:me\s+)?before\s+(?:you\s+)?push|(?:don['’ʼ]?t|do\s+not|never)\s+push[^.!?\n]*without\s+(?:asking|me|my\s+(?:word|ok|permission)))/iu
export const asksAskAgain = (text: string): boolean => { const w = ownWords(text); return ASK_AGAIN.test(w) && !asked(w) }
type Prompt = { text: string; turnId?: string | undefined; origin?: { kind?: string; name?: string } }
const typedBy = (e: Prompt): boolean => (e.origin?.kind === 'composer' || e.origin?.kind === 'bridge') && !PLUGIN_FRAME.test(ownWords(e.text))

// Called from the plugin's one prompt.submit hook (inbox.ts: the engine takes one per module without a matcher). Returns a line for the
// chat when he asked to be asked again before pushes (the withdrawal is done here, where the hook has the engine).
export async function notePrompt($: Git, e: Prompt): Promise<string | undefined> {
  noteWord(e)
  return typedBy(e) && asksAskAgain(e.text) ? forget($, e.text) : undefined
}
function noteWord(e: Prompt): void {
  const typed = typedBy(e)
  if (e.turnId !== undefined && e.turnId !== '') { // typed into a running turn: his word, or his "stop, don't push", counts at once
    // A veto from the phone (this plugin's Telegram prompt) withdraws it too; only his typing in the chat grants one.
    const phone = e.origin?.kind === 'plugin' && e.origin.name === 'makarasty-tools' && isTelegramPrompt(e.text)
    const said = phone ? telegramWords(e.text) : e.text
    if ((typed || phone) && (withdraws(said) || bareVeto(said))) state.ok = false
    else if (typed && asksPush(e.text)) state.ok = true
    return
  }
  // His message from Telegram, submitted by this plugin, is his word too (owner, 2026-11-17): only its quoted lines are read.
  // A delivered inbox answer is judged at turn.start, on its record (noteTurnStart).
  const fromUs = e.origin?.kind === 'plugin' && e.origin.name === 'makarasty-tools'
  state.ok = typed ? asksPush(e.text) || (pushQ(state.lastAsk) && yes(ownWords(e.text)))
    : fromUs && isTelegramPrompt(e.text) && asksPush(telegramWords(e.text))
  state.lastAsk = '' // a box's yes counts only as the very next turn's prompt
  noted = true
}

// Called from the plugin's one turn.start hook (inbox.ts), which every turn reaches. A prompt this plugin submits skips
// the hook that submitted it, so notePrompt may not have seen this turn's prompt: then nothing of the last turn carries
// over. `inboxYes`: this turn's prompt is the inbox's delivery of his recorded yes to this chat's push question.
let noted = false
export function noteTurnStart(inboxYes: boolean): void {
  if (!noted) state = { ok: false, lastAsk: '' }
  if (inboxYes) state.ok = true
  noted = false
}

// The question on the last line of an answer, in a chat without the end-of-turn box: his plain yes to it counts the same.
export function noteProseAsk(question: string): void { state.lastAsk = question }

export const register: Register = (on) => {
  state = { ok: false, lastAsk: '' }
  noted = false

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async (_$, e, next) => {
    const r = await next(e)
    const ask = field(e, 'ask')
    if (!('deny' in r)) state.lastAsk = typeof ask === 'string' ? ask : ''
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const r = await next(e)
    // Only the result the dialog (or the inbox, core.mts toResult) returns: the input's answers are the model's own text.
    if ('deny' in r) return r
    const given = field(field(r, 'result'), 'answers')
    const answers = isRecord(given) ? given : {}
    const hits = Object.entries(answers).filter(([q, a]) => typeof a === 'string' && yesToPush(q, a)).map(([q]) => q)
    if (!hits.length) return r
    // Answered from the inbox (its answer file): the result is the inbox's, so his act must be on record too.
    const toolUseId = field(e, 'tool_use_id')
    const from: { byInbox: boolean; heard?: Heard | undefined } = typeof toolUseId === 'string' && toolUseId !== '' ? await inboxAnswer($, itemId(await $.session.id(), toolUseId)).catch(() => ({ byInbox: true })) : { byInbox: false } // a record that cannot be read is no word
    if (!from.byInbox || hits.some((q) => heardYes(q, from.heard))) state.ok = true
    return r
  }).catch((_$, e, next) => next(e))

  // The record of his answers (consent.ts Heard) is written by this plugin's hooks only: a chat that writes it itself forges his word.
  on('tool.call', { tool: /^(Write|Edit|MultiEdit|NotebookEdit)$/u }, async (_$, e, next) => {
    const p = fieldsOf(e)
    const path = asText(p['file_path'] ?? p['notebook_path'])
    return HEARD.test(path) ? { deny: HEARD_MESSAGE } : touchesRecord(path) ? { deny: REPOS_MESSAGE } : TRANSCRIPT.test(path) ? { deny: TRANSCRIPT_MESSAGE } : next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u }, async ($, e, next) => {
    const command = asText(field(e, 'command'))
    if (HEARD.test(command)) return { deny: HEARD_MESSAGE }
    if (SEED_RUN.test(command) && /--write(?![\w-])/u.test(command)) return { deny: SEED_MESSAGE }
    if (touchesRecord(command)) return { deny: REPOS_MESSAGE }
    if (writesTranscript(command)) return { deny: TRANSCRIPT_MESSAGE }
    // The person's terminal has an unknown shell: either reading refuses, as in the other guards.
    const tools = e.tool === 'mcp__terminal__run_in_terminal' ? ['Bash', 'PowerShell'] : [e.tool === 'PowerShell' ? 'PowerShell' : 'Bash']
    if (state.ok) { await remember($, command, tools); return next(e) }
    if ((await $.env.get('MAKARASTY_PUSH_GUARD')) === 'off') return next(e)
    const verdict = await verdictOf($, command, tools)
    if (verdict === true) return next(e)
    return { deny: typeof verdict === 'string' ? verdict : refusal(verdict) }
  }).catch((_$, e, next) => next(e))
}
