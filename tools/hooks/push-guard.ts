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
const PUSH = /(?<![a-zа-яё])(за)?пуш(ь|и|им|ить|ни|нуть|ай|ьте|ите)?(?![a-zа-яё-])|(?<![a-z-])push(?![a-z-])(?!\s+notification)/iu
// A negation, a put-off or a condition in the same clause («пушить будем завтра», «да, но сначала diff», "push it after review"): not now.
// («закоммить, потом запушь» is an order of steps in this turn, not a put-off.)
const NEG = /(?<![a-zа-яё])(не|нет|без|нельзя|никогда|рано|пока не|завтра|позже|но|сначала|только|no|not|never|without|don['’]?t|do not|no need|later|tomorrow|but|first|only)(?![a-zа-яё])/iu
const YES = /^\s*(да|ага|угу|ок|ok|okay|yes|yep|yeah|давай|конечно|го|пушь|пуш|пушим|запушь|push|sure|делай|сделай|подтверждаю|ладно|\+)(?![a-zа-яё])/iu

// Clauses: «закоммить и запушь, без лишних вопросов» keeps its push; «закоммить, пушить не надо» does not.
const sentences = (t: string): string[] => t.split(/(?<=[.!?\n;,])\s*/u)
// A sentence that tells a push: has the verb, is not a question, holds no negation.
const tells = (s: string): boolean => PUSH.test(s) && !/\?\s*$/u.test(s.trim()) && !NEG.test(s)
export const asksPush = (text: string): boolean => sentences(ownWords(text)).some(tells)
const withdraws = (text: string): boolean => sentences(ownWords(text)).some((s) => PUSH.test(s) && NEG.test(s) && !/\?\s*$/u.test(s.trim()))
// A yes, or an answer that itself tells the push ("Пушим", "запушь сейчас", typed as the dialog's own answer).
const yes = (answer: string): boolean => (YES.test(answer) && !NEG.test(answer)) || tells(answer)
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
// may answer something else he was shown.
export function heardYes(question: string, heard: Heard | undefined): boolean {
  const free = heard?.via === 'typed' || heard?.via === 'routed'
  return !!heard && heard.pairs.some((p) => tells(p.answer) || (pushQ(question) && pushQ(p.question) && (free ? asksPush(p.answer) : yes(p.answer))))
}

export function pushes(cmd: string, tool: string): boolean {
  if (!/\bgit\b|\$/iu.test(cmd)) return false
  if (/\bgit\b[^;&|\n]*\s-c\s*["']?alias\.\S+=["']?!?(git\s+)?push\b/iu.test(cmd)) return true // `git -c alias.p=push p`
  // A dry run: --dry-run, or -n in a cluster of push's own short flags (not `-onoop`, a push option).
  return gitSubs(cmd, tool).some(({ sub }) => (/^push(\s|$)/u.test(sub) && !/\s(--dry-run|-[fuqvd46]*n[fuqvd46]*)(\s|$)/u.test(must(sub.split(/\s--(\s|$)/u)[0]))) ||
    /^(subtree\s+push|send-pack)(\s|$)/u.test(sub) || ALIAS_PUSH.test(sub))
}

// A push that needs no word: every push in the line is `push [-u|-q|-v] <remote> <branch>...`, no branch is main,
// master, HEAD, a tag, forced (+) or deleted (:), and no alias is in play.
const PLAIN_FLAG = /^(-u|--set-upstream|-q|--quiet|-v|--verbose)$/u
const plainRef = (r: string): boolean => /^[\w./@:-]+$/u.test(r) && !/^[:+]|^refs\/tags\/|(^|:)(refs\/heads\/)?(main|master|HEAD)$/u.test(r)
export function plainPush(cmd: string, tool: string): boolean {
  if (/alias\./iu.test(cmd)) return false
  const subs = gitSubs(cmd, tool).map(({ sub }) => sub).filter((s) => /^(push|subtree\s+push|send-pack)(\s|$)/u.test(s))
  return subs.length > 0 && subs.every((s) => {
    const words = s.split(/\s+/u).slice(1)
    const args = words.filter((w) => !w.startsWith('-'))
    return /^push\s/u.test(s) && words.every((w) => !w.startsWith('-') || PLAIN_FLAG.test(w)) && args.length >= 2 && args.slice(1).every(plainRef)
  })
}

// A bare name after the remote is a branch or a tag, and the text cannot say which: `git push origin v1.2.0` publishes a release.
// The names the plain pushes of this line send (the destination side of `src:dst`; a full refs/... name says what it is).
const plainNames = (cmd: string, tool: string): string[] => gitSubs(cmd, tool).map(({ sub }) => sub).filter((s) => /^push\s/u.test(s))
  .flatMap((s) => s.split(/\s+/u).slice(1).filter((w) => !w.startsWith('-')).slice(1).map((r) => r.split(':').pop() ?? r).filter((r) => !r.startsWith('refs/')))
// A command that names another tree (cd, -C, --git-dir, --work-tree): the refs to read are that tree's, not the session's.
// Agents push as `git -C <repo> push ...` or `cd <repo> && git push ...`; both read the named repository. A tree named any other way
// (a variable, a subshell, several of them) cannot be read from the text: undefined.
const LOCATORS = /(?:^|[;&|\s])(?:cd|pushd|Set-Location|sl)\s|\s-C\s|--git-dir|--work-tree/giu
const PATH = String.raw`("[^"]*"|'[^']*'|[^\s;&|"'()]+)`
const GIT_AT = new RegExp(String.raw`(?:^|[;&|])\s*git\s+(-C|--git-dir|--work-tree)(?:=|\s+)${PATH}\s+push\b`, 'u')
const CD_AT = new RegExp(String.raw`^\s*(?:cd|pushd|Set-Location|sl)\s+(?:-Path\s+)?${PATH}\s*(?:&&|;)`, 'iu')
const UNSTATIC = /[$`%~*?<>\u0002]/u
function repoArgs(cmd: string, tool: string): string[] | undefined {
  const named = cmd.match(LOCATORS)?.length ?? 0
  if (named === 0) return []
  if (named > 1) return undefined
  const at = GIT_AT.exec(cmd)
  const flag = at?.[1], found = at?.[2] ?? CD_AT.exec(cmd)?.[1]
  if (found === undefined || UNSTATIC.test(found) || (at !== null && gitSubs(cmd, tool).filter(({ sub }) => /^push(\s|$)/u.test(sub)).length > 1)) return undefined // a second push would run in the session's tree
  const path = found.replace(/^(["'])(.*)\1$/u, '$2')
  return flag === '--git-dir' ? [`--git-dir=${path}`] : ['-C', path]
}
// Whether a name of a plain push is a tag and no branch (local or remote-tracking) of that name. What cannot be read counts as a tag:
// the guard asks for his word rather than guess, like for a push with no branch named.
export async function pushesTag($: Pick<EngineInterface, 'process' | 'session'>, cmd: string, tool: string): Promise<boolean> {
  const repo = repoArgs(cmd, tool)
  if (repo === undefined) return true
  // `-C` adds up: the named path is read against the session's directory.
  const r = await $.process.run(['git', '-C', await $.session.cwd(), ...repo, 'show-ref'], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
  if (r?.exitCode !== 0 && r?.exitCode !== 1) return true // 1: a repository with no refs at all
  const refs = r.stdout.split(/\r?\n/u).map((l) => l.split(' ')[1] ?? '')
  return plainNames(cmd, tool).some((n) => refs.includes(`refs/tags/${n}`) && !refs.some((x) => x === `refs/heads/${n}` || (x.startsWith('refs/remotes/') && x.endsWith(`/${n}`))))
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
    const hits = Object.entries(answers).filter(([q, a]) => typeof a === 'string' && ((pushQ(q) && yes(a)) || tells(a))).map(([q]) => q)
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
    if (plainPush(command, tool) && !(await pushesTag($, command, tool))) return next(e)
    return { deny: MESSAGE }
  }).catch((_$, e, next) => next(e))
}
