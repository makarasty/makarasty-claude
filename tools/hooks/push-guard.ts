import type { EngineInterface, Register } from 'claude-code'
import { gitSubs } from './git-guard.ts'
import { PLUGIN_FRAME, ownWords } from './own-words.ts'
import { isTelegramPrompt, telegramWords } from './telegram.ts'
import { deliveredPairs, inboxAnswer, type Heard } from './consent.ts'
import { itemId } from '../skills/inbox/core.mjs'
import { must, asText, field, isRecord, fieldsOf } from './narrow.mjs'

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
// the repository, or that git cannot say, needs it: pushesTag); only main/master,
// force, delete, tags, mirror, any other flag, or a push with no branch named (it may be main) still needs it.
// A push inside a script (`npm run release`), an alias from ~/.gitconfig or a GUI client is not seen; this
// stops a chat's own unasked `git push`, not a determined bypass.

export const MESSAGE =
  'Blocked by makarasty-tools push-guard: this push (to main/master, --force-with-lease, deleting, tags, an unusual flag, or no branch ' +
  'named) needs the person\'s own word in this turn, and none came (his answer in the inbox or on the phone counts; a brief, ' +
  'another chat\'s message, a standing answer or a plugin message the inbox has no record of his answer for does not). A plain `git push <remote> <branch>` of a work branch needs no word. Ask with AskUserQuestion: the branch, the remote and the ' +
  'commits it sends, options "Да, пушь" / "Нет". His yes (or a typed «запушь») lets the push run. MAKARASTY_PUSH_GUARD=off turns this off.'

// A path into the folder, not the word: a grep or a commit message that names it runs.
const HEARD = /heard[-_]?answers["']?[\\/]/iu
// The lexer joins a quoted word to the one before it with \u0002.
const ALIAS_PUSH = new RegExp(String.raw`^config\s.*\balias\.\S+\s+["']?!?(git[\s${'\u0002'}]+)?push\b`, 'u')
export const HEARD_MESSAGE =
  'Blocked by makarasty-tools push-guard: heard-answers is the inbox\'s record of the person\'s own answers, written only by ' +
  'the plugin at the moment he answers. A chat does not read around it or write it. To get his word, ask him (AskUserQuestion).'

// The verb, not the noun or a name: пушь/пушим/запушь/запушить/пуш, push (not push-guard, pushed, Пушкин, push notifications).
// An order to the chat, not «пушу сам» (he pushes himself) or «залей файл».
const PUSH = /(?<![a-zа-яёіїєґ])(за)?пуш(ь|и|им|имо|ить|ити|ни|нуть|ай|ьте|ите)?(?![a-zа-яёіїєґ-])|(?<![a-z-])push(?![a-z-])(?!\s+notification)/iu
const LETTER = String.raw`(?<![a-zа-яёіїєґ])(?:`
const END = String.raw`)(?![a-zа-яёіїєґ])`
// A veto anywhere in his message cancels the consent, whatever else it says: a no, a put-off, a stop, "I do it myself"
// («Нет, запушим вечером», «Хватит пушить», "hold the push", "I'll push it myself"). Matched on word boundaries.
const VETO = new RegExp(`${LETTER}не|нет|ні|ніколи|никогда|never|позже|потім|пізніше|завтра|вечером|увечері|подожди|зачекай|стоп|хватит|досить|отмени|скасуй|прекрати|припини|сам|сама|сами|no|not|later|tomorrow|wait|hold|skip|cancel|stop|myself|\\w+n['’]t${END}`, 'iu')
// «пушим потом»: a put-off after the verb. Before it («закоммить, потом запушь») «потом» only orders the steps. "after" cannot be
// told the same way ("after the commit" or "after I review"), so it is no veto by itself: «Нет», "wait" and the like carry those cases.
const PUT_OFF = /(?<![a-zа-яёіїєґ])(за)?пуш[^.!?\n]*(?<![a-zа-яёіїєґ])(потом|потім)(?![a-zа-яёіїєґ])/iu
// A question written with no "?" (voice): «Нужно ли запушить», "should we push".
const ASKY = new RegExp(`${LETTER}ли|чи${END}|^\\s*(?:should|shall|do|does|is|are|will|would|could|can|may)\\s+(?:i|we|you|it|he|they)\\b`, 'iu')
// A negation or a condition in the same clause, softer than a veto («да, но сначала diff», «пушить рано», "no need to push"): not now.
const NEG = new RegExp(`${LETTER}без|нельзя|рано|пока не|но|сначала|спочатку|without|no need|but|first${END}|${VETO.source}`, 'iu')
const YES = /^\s*(да|ага|угу|ок|ok|okay|yes|yep|yeah|давай|конечно|го|пушь|пуш|пушим|запушь|push|sure|делай|сделай|подтверждаю|ладно|\+)(?![a-zа-яё])/iu

// Clauses: «закоммить и запушь, без лишних вопросов» keeps its push; «закоммить, пушить не надо» does not.
const sentences = (t: string): string[] => t.split(/(?<=[.!?\n;,])\s*/u)
// A sentence that tells a push: has the verb, is not a question, holds no negation.
const tells = (s: string): boolean => PUSH.test(s) && !/\?\s*$/u.test(s.trim()) && !NEG.test(s) && !ASKY.test(s)
// A message that tells a push: one clause does, and nothing anywhere in it vetoes, puts it off or asks.
const tellsAll = (text: string): boolean => !VETO.test(text) && !PUT_OFF.test(text) && !ASKY.test(text) && sentences(text).some(tells)
export const asksPush = (text: string): boolean => tellsAll(ownWords(text))
const withdraws = (text: string): boolean => sentences(ownWords(text)).some((s) => PUSH.test(s) && NEG.test(s) && !/\?\s*$/u.test(s.trim()))
// A yes, or an answer that itself tells the push ("Пушим", "запушь сейчас", typed as the dialog's own answer).
const yes = (answer: string): boolean => (YES.test(answer) && !NEG.test(answer) && !PUT_OFF.test(answer) && !ASKY.test(answer)) || tellsAll(answer)
// A question that offers a push («Пушим 3 коммита?»), not one that offers to hold it («Закоммитить локально, не пушить?»).
// Judged per clause, so «Пушим 3 коммита? Другой чат не активен.» still offers it; «Пушу 3 коммита?» is the chat speaking.
const pushQ = (q: string): boolean => sentences(q).some((s) => (PUSH.test(s) || /(?<![a-zа-яё])(за)?пушу(?![a-zа-яё])/iu.test(s)) && !NEG.test(s))

// The text of an inbox-delivered answer says yes to a push (framed by the app or not: consent.ts reads it). Text alone
// grants nothing: heardYes must hold for the same question.
export function deliveredYes(text: string): boolean {
  return deliveredPairs(text).some((p) => pushQ(p.question) && yes(p.answer))
}
// His answer on record (consent.ts Heard) says yes to this chat's push `question`. A typed or routed one must tell the push
// itself («да, пушь»): a bare «да» typed in the inbox chat, or written on the phone and tied to this question by a model,
// may answer something else he was shown. The way is judged per pick (a pair's own `via`), so a routed «да» on the push question
// stays routed when he taps another question of the same dialog afterwards.
export function heardYes(question: string, heard: Heard | undefined): boolean {
  return !!heard && heard.pairs.some((p) => {
    const via = p.via ?? heard.via
    return tellsAll(p.answer) || (pushQ(question) && pushQ(p.question) && (via === 'typed' || via === 'routed' ? asksPush(p.answer) : yes(p.answer)))
  })
}

export function pushes(cmd: string, tool: string): boolean {
  if (!/\bgit\b|\$/iu.test(cmd)) return false
  if (/\bgit\b[^;&|\n]*\s-c\s*["']?alias\.\S+=["']?!?(git\s+)?push\b/iu.test(cmd)) return true // `git -c alias.p=push p`
  // A dry run: --dry-run, or -n in a cluster of push's own short flags (not `-onoop`, a push option).
  return gitSubs(cmd, tool).some(({ sub }) => (/^push(\s|$)/u.test(sub) && !/\s(--dry-run|-[fuqvd46]*n[fuqvd46]*)(\s|$)/u.test(must(sub.split(/\s--(\s|$)/u)[0]))) ||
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
// run code ($( ), ${ }, a backtick) makes the line undefined; the others are kept in `quoted` and stand as \u0001<n>\u0001.
function mask(cmd: string): { text: string; quoted: string[] } | undefined {
  const quoted: string[] = []
  let text = ''
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i] ?? ''
    if (c !== '"' && c !== "'") { text += c; continue }
    let j = i + 1
    while (j < cmd.length && cmd[j] !== c) j += c === '"' && cmd[j] === '\\' ? 2 : 1
    if (j >= cmd.length) return undefined // an unclosed quote
    const inner = cmd.slice(i + 1, j)
    if (c === '"' && /\$[({]|`/u.test(inner)) return undefined
    text += `\u0001${quoted.length}\u0001`
    quoted.push(inner)
    i = j
  }
  return { text, quoted }
}
const TOKEN = String.raw`(\u0001\d+\u0001|[^\s;&|()\u0001<>]+)`
const CD = String.raw`(?:cd|pushd|Set-Location|Push-Location|sl)`
// A place named in the line: a cd of any kind, -C, --git-dir, --work-tree, or a git config override.
const PLACES = new RegExp(String.raw`(?:^|[;&|\s])(?:${CD}|popd|Pop-Location)(?=[\s;&|]|$)|\s-C\s|--git-dir|--work-tree`, 'giu')
const SEGMENT = new RegExp(String.raw`(?:^|[;&|\n])\s*(?:timeout\s+\d+[smhd]?\s+)?git\s+(?:-C\s+${TOKEN}\s+)?push((?:\s+[^\s;&|()\u0001<>]+)*)\s*(?=$|[;&|\n])`, 'u')
const LEADING_CD = new RegExp(String.raw`^\s*${CD}\s+(?:-(?:Literal)?Path\s+)?${TOKEN}\s*(?:&&|;)`, 'iu')
// Case matters here: `git -c` (a config override) is not `git -C` (a path).
const NO_SHELL_TRICKS = /[`$]|<<|\(|\)|\b(?:ba|z|da|k)?sh\s+-c\b|\b(?:pwsh|[Pp]ower[Ss]hell)\b[^;&|\n]*-c|\beval\b|\b(?:iex|Invoke-Expression)\b|\bxargs\b|\bexport\b|\balias\b|\bcmd\s*\/c|(?:^|[;&|\n])\s*\w+=|\bgit\s+-c\b|\bgit\s+(?:tag|update-ref|branch|config|symbolic-ref|replace|notes|fast-import|filter-branch|worktree|submodule)\b/u
const NAME = /^[A-Za-z0-9_][\w./@-]*$/u
const flagOk = (w: string): boolean => ['-u', '--set-upstream', '-q', '--quiet'].includes(w)

export function parsePlain(cmd: string, _tool: string): PlainPush | undefined {
  const m = mask(cmd)
  if (!m) return undefined
  // A redirection (2>&1, > log, PowerShell *> log) is no word of the command: taken out before the line is cut at & and >.
  // The exit status a line reports on (`$?`, `$LASTEXITCODE`, `$env:TEMP`) runs nothing; any other `$` still does or may.
  const text = m.text.replace(/\$(?:\?|LASTEXITCODE\b|env:\w+)/gu, 'V').replace(/[\d*]?>&\d+|[\d*]?>>?\s*(?:\u0001\d+\u0001|[\w./\\:-]+)/gu, ' ')
  if (NO_SHELL_TRICKS.test(text)) return undefined
  const seg = SEGMENT.exec(text)
  if ((text.match(/\bgit\b[^;&|\n]*?\b(?:push|send-pack)\b/gu)?.length ?? 0) !== 1 || !seg) return undefined
  const places = text.match(PLACES)?.length ?? 0
  const lift = (t: string): string => t.replace(/^\u0001(\d+)\u0001$/u, (_all, n: string) => m.quoted[Number(n)] ?? '\u0000')
  let where: string | undefined
  if (places > 1) return undefined
  if (places === 1) where = seg[1] !== undefined ? lift(seg[1]) : LEADING_CD.exec(text)?.[1] !== undefined ? lift(LEADING_CD.exec(text)?.[1] ?? '') : undefined
  if (places === 1 && (where === undefined || where === '' || /[$`%~*?<>\u0000]/u.test(where))) return undefined // a path the text does not give
  const words = (seg[2] ?? '').split(/\s+/u).filter(Boolean)
  const args = words.filter((w) => !w.startsWith('-'))
  if (!words.every((w) => !w.startsWith('-') || flagOk(w)) || args.length !== 2) return undefined
  const [remote = '', spec = ''] = args
  const sides = spec.split(':')
  const src = sides[0] ?? '', dst = sides[1] ?? src
  const branchName = (n: string): boolean => NAME.test(n) && !/\.\.|\/$|\.lock$|^(?:refs|heads|tags|remotes|notes)\//u.test(n)
  if (!/^[\w][\w.-]*$/u.test(remote) || sides.length > 2) return undefined
  if (src !== 'HEAD' && !branchName(src)) return undefined
  if (sides.length === 2 && (dst === 'HEAD' || !branchName(dst))) return undefined // `HEAD` alone is the current branch; a destination is a bare branch name
  return { repo: where === undefined ? [] : ['-C', where], remote, src, dst }
}
export const plainPush = (cmd: string, tool: string): boolean => parsePlain(cmd, tool) !== undefined

type Git = Pick<EngineInterface, 'process' | 'session'>
// Whether git agrees that this push is of a work branch: see 2 above.
export async function plainPushOk($: Git, cmd: string, tool: string): Promise<boolean> {
  const p = parsePlain(cmd, tool)
  if (!p || p.dst === 'main' || p.dst === 'master') return false // no git read for the branch that always asks
  const cwd = await $.session.cwd()
  const git = async (...args: string[]): Promise<string | undefined> => {
    const r = await $.process.run(['git', '-C', cwd, ...p.repo, ...args], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
    return r?.exitCode === 0 ? r.stdout : undefined
  }
  if (!(await git('remote'))?.split(/\r?\n/u).includes(p.remote)) return false
  const refs = (await git('show-ref'))?.split(/\r?\n/u).map((l) => l.split(' ')[1] ?? '')
  if (!refs) return false
  // A branch: refs/heads/<name> exists and no tag carries the name (`git push origin v1.2.0` could be either).
  const branch = (n: string | undefined): n is string => n !== undefined && n !== '' && refs.includes(`refs/heads/${n}`) && !refs.includes(`refs/tags/${n}`)
  const head = p.src === 'HEAD' ? (await git('symbolic-ref', '--short', 'HEAD'))?.trim() : undefined // undefined: detached
  if (p.src !== 'HEAD' ? !branch(p.src) : p.dst === 'HEAD' ? !branch(head) : head !== undefined && !branch(head)) return false
  const dst = p.dst === 'HEAD' ? head : p.dst
  if (!branch(dst) || dst === 'main' || dst === 'master') return false
  // origin/HEAD is not set in a repository that was not cloned: then main and master above are all that is known.
  const dflt = (await git('symbolic-ref', `refs/remotes/${p.remote}/HEAD`))?.trim().replace(`refs/remotes/${p.remote}/`, '')
  return dflt !== dst
}


// ok: his word for a push in this turn; lastAsk: this chat's last end-of-turn ask. Fresh on every module load (a reload
// forgets a word: one more question, never a push).
let state = { ok: false, lastAsk: '' }

// Called from the plugin's one prompt.submit hook (inbox.ts: the engine takes one per module without a matcher).
export function notePrompt(e: { text: string; turnId?: string | undefined; origin?: { kind?: string; name?: string } }): void {
  const typed = (e.origin?.kind === 'composer' || e.origin?.kind === 'bridge') && !PLUGIN_FRAME.test(ownWords(e.text))
  if (e.turnId !== undefined && e.turnId !== '') { // typed into a running turn: his word, or his "stop, don't push", counts at once
    if (typed && withdraws(e.text)) state.ok = false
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
    // Only the result the dialog (or the inbox, core.mjs toResult) returns: the input's answers are the model's own text.
    if ('deny' in r) return r
    const given = field(field(r, 'result'), 'answers')
    const answers = isRecord(given) ? given : {}
    // The option he picked may say the push itself («Да, пушь») under a question worded without the verb («Отправить на
    // GitHub?»): refused twice that way on 2026-11-20.
    const hits = Object.entries(answers).filter(([q, a]) => typeof a === 'string' && ((pushQ(q) && yes(a)) || tellsAll(a))).map(([q]) => q)
    if (!hits.length) return r
    // Answered from the inbox (its answer file): the result is the inbox's, so his act must be on record too.
    const toolUseId = field(e, 'tool_use_id')
    const from: { byInbox: boolean; heard?: Heard | undefined } = typeof toolUseId === 'string' && toolUseId !== '' ? await inboxAnswer($, itemId(await $.session.id(), toolUseId)).catch(() => ({ byInbox: false })) : { byInbox: false }
    if (!from.byInbox || hits.some((q) => heardYes(q, from.heard))) state.ok = true
    return r
  }).catch((_$, e, next) => next(e))

  // The record of his answers (consent.ts Heard) is written by this plugin's hooks only: a chat that writes it itself forges his word.
  on('tool.call', { tool: /^(Write|Edit|MultiEdit|NotebookEdit)$/u }, async (_$, e, next) => {
    const p = fieldsOf(e)
    return HEARD.test(asText(p['file_path'] ?? p['notebook_path'])) ? { deny: HEARD_MESSAGE } : next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u }, async ($, e, next) => {
    const command = asText(field(e, 'command'))
    if (HEARD.test(command)) return { deny: HEARD_MESSAGE }
    const tool = e.tool === 'PowerShell' ? 'PowerShell' : 'Bash'
    if (state.ok || !pushes(command, tool) || (await $.env.get('MAKARASTY_PUSH_GUARD')) === 'off') return next(e)
    if (await plainPushOk($, command, tool)) return next(e)
    return { deny: MESSAGE }
  }).catch((_$, e, next) => next(e))
}
