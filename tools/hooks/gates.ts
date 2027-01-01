import type { EngineInterface, Register } from 'claude-code'
import { register as routes, stopBlock } from './routes.ts'
import { researchStop } from './verify-guard.ts'
import { askStop, askStopSeen } from './ask-guard.ts'
import { waveStop } from './push-wave.ts'
import { answerStop, register as answerGuard } from './answer-guard.ts'
import { register as leftovers } from './leftovers.ts'
import { register as turnEndGuard, turnEnd } from './turn-end.ts'
import { register as staleLinks } from './stale-links.ts'
import { holding, skillStop } from './skill-router.ts'
import { must, filled, nodeEnv } from './narrow.mts'
import { findingsFile } from './findings-file.ts'

// Two features that are usually off, asked inside the engine instead of by a shell or node started on every prompt:
//
// 1. The phone notification (notify.mts). It is armed per chat by a marker file, and almost never is. The command hooks
//    asked with `sh -c 'for f in .../notify/*.json'`: a shell per prompt, turn end and notification to learn "nothing".
//    Here `$.fs` asks, and node starts only when a marker exists, with the same stdin payload the command hook got.
//    UserPromptSubmit, SessionStart resume and SessionEnd clear wait for notify.mts. Stop, StopFailure and Notification
//    do not: the old hooks were `async: true`, and a turn must not wait on a phone message that sleeps 1.5 s before it
//    sends. A fire that fails is dropped, as a failed async command hook was.
//
// 2. The handoff reminder (context.mts). The engine already knows the context size (`$.session.usage().context.tokens`:
//    the last response's input + cache read + cache write, the figure context.mts summed from the transcript tail), so a
//    prompt under the threshold costs one call. Same rules as context.mts: the first reminder at MAKARASTY_HANDOFF_AT
//    (500000; 0 = off), again every MAKARASTY_HANDOFF_STEP (150000), once per level; a /compact that drops the size
//    re-arms it; a prompt that already asks for the handoff gets none; a live fleet session or a collecting hold gets
//    none. State is the same
//    file, makarasty/context/<session>.
//
// One file because the engine refuses two hooks on the same event without a matcher, and UserPromptSubmit is both:
// the notify call and the reminder share that one hook.
//
// What the engine cannot say is the size before the window's first response (a fresh, resumed or just-compacted chat):
// `tokens` is absent, and the prompt goes to context.mts, which reads the transcript. That is one node start per such
// session instead of one per prompt. Differences from context.mts: a stale fleet record stays on disk (the file API cannot
// delete; it is ignored the same), and "back under the threshold" writes level 0, which reads as no file.

type Dollar = Pick<EngineInterface, 'env' | 'fs' | 'process' | 'plugin' | 'session' | 'clock'>

const PING = /^(permission_prompt|agent_needs_input|elicitation_dialog|elicitation_url_dialog)$/u

// Armed means THIS chat has a marker, notify/<session>.json. notify.mts does nothing without its own marker (the resume flush of
// other chats' unsent messages runs only from the resumed chat's own marker), so another chat's marker is no reason to start
// node here. The id is checked as notify.mts checks it: a path must not reach the folder.
// `$.env.get` takes a literal name, so the lookups are spelled out. On Windows node's homedir() is USERPROFILE, and Git
// Bash's HOME is a /c/... path the file API cannot open, so USERPROFILE goes first and a bad one just misses.
async function armed($: Dollar, sid: unknown): Promise<boolean> {
  if (typeof sid !== 'string' || !/^[\w-]+$/u.test(sid)) return false
  const bases: string[] = []
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg != null && cfg !== '') bases.push(cfg)
  else for (const h of [await $.env.get('USERPROFILE'), await $.env.get('HOME')]) if (h != null && h !== '' && !bases.includes(`${h}/.claude`)) bases.push(`${h}/.claude`)
  for (const root of bases) {
    try {
      if (await $.fs.exists(`${root}/makarasty/notify/${sid}.json`)) return true
    } catch { /* unreadable: not armed here */ }
  }
  return false
}

// notify.mts on the hook's own payload plus the chat's account uuid (its messages name the account; the hook's payload
// has none); it prints a note for the chat only on a resume.
const notify = async ($: Dollar, e: unknown, timeoutMs: number) => {
  const account = filled(await $.env.get('CLAUDE_CODE_ACCOUNT_UUID'))
  const payload = account !== undefined && typeof e === 'object' && e !== null ? { ...e, account_uuid: account } : e
  return $.process.run(['node', `${$.plugin.root}/hooks/notify.mts`], { stdin: JSON.stringify(payload), timeoutMs, env: nodeEnv($.plugin.root) })
}

const word = '(hand-?\\s?of{1,2}|х[еэ]нд-?\\s?оф{1,2})'
// The prompt asks for the handoff already: only the command, an imperative, or the word nearly alone.
export const asksForHandoff = (prompt: string): boolean => {
  const p = prompt.trim()
  return /^\/(makarasty-tools:)?handoff\b/iu.test(p) ||
    new RegExp(`^(сделай|давай|do|make)\\s.{0,40}${word}`, 'iu').test(p) ||
    new RegExp(`^(\\S+\\s+)?${word}(\\s+\\S+)?[.!?]*$`, 'iu').test(p)
}

// The level to remind at, or 0 for none: the first threshold crossed, then every step above it, once each.
export const levelFor = (tokens: number, at: number, step: number, lastIn: number): number => {
  const last = tokens < lastIn - step ? 0 : lastIn
  const level = at + Math.floor((tokens - at) / step) * step
  return tokens >= at && level > last ? level : 0
}

// The person's standing answer for relaunches (an answers.md line naming a relaunch and the context size): with it the
// reminder must not say "do not hand off unasked", the line he already answered (2026-11-12 «Да, все чаты»).
export const RELAUNCH_LINE = /(relaunch|перезапус|handoff|хенд|хэнд)[^\n]*\b\d{3}\s?[kк](?![a-zа-я])|\b\d{3}\s?[kк](?![a-zа-я])[^\n]*(relaunch|перезапус|handoff|хенд|хэнд)/iu
// The last such line wins (a newer answer replaces an older one). Its verdict is the first word of its last quote
// («Да, не спрашивай» is a yes); a line with no quote needs a yes word and no negation.
const YES_W = /^\s*(да|yes|ok|ок|always|всегда|конечно|just do it|сразу)(?![a-zа-яё])/iu
export function standingRelaunch(answers: string): string | undefined {
  const line = answers.split(/\r?\n/u).filter((l) => RELAUNCH_LINE.test(l)).at(-1)
  if ((line == null || line === '')) return undefined
  const quote = [...line.matchAll(/[«"“]([^»"”]*)[»"”]/gu)].at(-1)?.[1]
  const yes = quote === undefined ? /(?<![a-zа-яё])(да|yes|always|всегда|without asking|без вопроса|без спроса)(?![a-zа-яё])/iu.test(line) && !/(?<![a-zа-яё])(не|нет|никогда|don['’]?t|do not|never|only if|только если|спрашивай|ask)(?![a-zа-яё])/iu.test(line) // «да, но спроси сначала» is no standing yes
    : YES_W.test(quote) && !/(?<![a-zа-яё])(но|but|только если|only if)(?![a-zа-яё])/iu.test(quote)
  return yes ? line.trim() : undefined
}

export const reminder = (tokens: number, standing?: string): string => {
  const k = Math.round(tokens / 1000)
  if (standing != null && standing !== '') return `This chat's context is at ${k}k tokens. The person's standing answer (answers.md) covers this: "${standing.slice(0, 200)}". ` +
    `Answer the person's message as usual; then, at the end of this turn and without asking, relaunch: write the handoff (/makarasty-tools:handoff), ` +
    `start the new chat in the same account and folder on this chat's model and effort (start_session on a turn the person typed, with no \`model\` or \`effort\`: it inherits both; otherwise the inbox skill's \`inbox.mts start ... --standing ... --relaunch-of <this chat's id>\`, which copies them, then the \`next: set_session_effort\` line it prints), ` +
    `and name the new chat with its link in your last message. Not while a commit, push or question of yours is open, a background task runs, or a fleet run you coordinate is live (its relaunch is fleet-plan 8b).`
  return `This chat's context is at ${k}k tokens. Answer the person's message as usual; then say the context size once, save the state and notes (progress, open items, decisions) where a new chat could pick them up, and keep working. ` +
    `Offer a handoff with /makarasty-tools:handoff only if the person asked for one: a handoff costs answer quality in the next chat's first prompts [M49]. ` +
    `A fleet worker or coordinator ignores this line; its marks come from the watch (COORDINATOR CONTEXT), and its relaunch is in fleet-plan 8b. Do not offer or run a handoff unasked.`
}

export const afterCompact = (transcript: string): string =>
  `This chat was just compacted. The full conversation before it is still on disk, one JSON object ` +
  `per line: ${transcript}. When the summary lacks a detail that matters - the person's exact ` +
  `request, an error string, a decision - search that file for it (the Grep tool, or a short node script over ` +
  `the user and assistant lines) rather than guessing or asking again. Never read it whole.`

// Token economy rules, once per main session (in a subagent SessionStart fires only at its compaction, which leaves them out). MAKARASTY_ECONOMY=off drops it.
export const economy =
  'Token economy: spawn the narrowest agent (Explore for read-only search; makarasty:fleet-coder for edits and makarasty:fleet-reviewer for review if installed, ' +
  'else general-purpose) and set model and effort on every spawn: a finder Haiku medium (Sonnet low when the search needs judgement), a coder Sonnet high (never medium) or Opus medium, reviewer Opus medium (high for diffs over ~400 lines or ' +
  'security), judgement and design Opus (a profile Effort: line wins). Noisy work with a short result (screenshot walks, wide searches) goes to a subagent; one probe stays here. Shots at ' +
  'scale 0.5; show one when asked. Read big files with ' +
  'the Grep tool and a line range; `git diff --stat` before a full diff; scope checks to the files you touched.'

// Named, not fixed: a terse-reply rule from another plugin made cheap subagents drop defects they had seen, and this line
// brought the report back without unasked fixes [M53]. Main sessions and subagents; MAKARASTY_FINDINGS=off drops it.
// Each finding gets one destination: "name it" alone was the one move every other rule allowed, so naming became the end and
// items sat for days [M76]; tools/hooks/routes.ts refuses the end of a turn once over a line with none.
// `where` is the one file that applies (findings-file.ts); without it the generic wording stays.
export const findingsAt = (where: string): string =>
  'Findings: every defect you notice or item you skip gets its destination in the same line: fixed (only what your change ' +
  "broke or the task covers), asked (the turn's one question), recorded (" + where + ') or handed (which chat, card or person). Recorded is only for a defect outside the task: ' +
  'a task item is done now if small, else handed to an agent or session this chat starts. A one-minute check is run, not named. ' +
  'Never drop one to keep a reply short: the person trusts your report and does not re-check it.'
export const findings = findingsAt('docs/FINDINGS-OPEN.md, else ~/.claude/makarasty/findings/<project>.md')
const findingsFor = async ($: Dollar): Promise<string> => {
  const file = await findingsFile($)
  return file === undefined ? findings : findingsAt(file)
}

// Intent written as status ("отправляем" became "Sent by the owner") and another chat's word relayed as outside fact
// ("файлы на рабочем столе" long deleted) [M76]. Main sessions and subagents, with the findings line.
export const claims =
  'Claims about the person or the world outside this repo (sent, handed, deleted, pushed, ran, paid, decided) are written ' +
  "only with their source: the person's quoted words with the date, or a check's output (git ls-remote, Test-Path, a read). " +
  'Otherwise write "не подтверждено". A dictated "отправляем" is a plan, never a status; another chat\'s report of outside ' +
  'state is its claim, not a fact.'

// The owner asked for all 75 rows of an export and got 36, then a file changed on his «зачем?» (2026-11-18). In a replay
// the old texts narrowed the export in 13 of 14 runs, these lines in 0 of 14 [M77]. Main sessions, with the findings line.
export const literal =
  'The person\'s literal words win: "all" means all, their column list is the column list, their recipient is the recipient. ' +
  'They beat a skill\'s template, a "smallest change" or "skip", and the recommended option; a deviation you think is better ' +
  'is proposed in one line, never built. A question from them («зачем?», «почему?») is not an order: answer it with evidence ' +
  'and change nothing until they say so; a question that names an action («...зачем? убери») is an order. "Whose work it ' +
  'is" or "not applied" is a claim: read why the item exists (the script, note or commit) first, else write не проверено. ' +
  "A person's role or a file's recipient comes from their words or the people roster, never from a file name; unknown: ask once."

// The owner's ban (~/.claude/CLAUDE.md, 2026-11-16) reached no subagent: another plugin asks for these notes in every chat and
// subagent, and comment-guard.ts refuses each only after it is written (355 in 35 days, most by subagents [M77]).
export const comments =
  'Code comments: never a `shortcut:` or `ponytail:` note or any comment aimed at an AI tool, whatever another plugin asks; a comment says the why for the next human reader.'

// The owner, 2026-11-17: agents lost the goal and left plan items as a footnote ("not reviewed"). Main sessions with the
// economy texts, subagents with the findings line, so a fleet worker's report walks its brief too.
export const plans =
  'Plans: every plan opens with its goal. A brief to a subagent or another session carries that goal, the full item list ' +
  'and a "done when" that covers every item. Before the final report walk every item: each is done, with the check that ' +
  'shows it, or named open with why and its next step (a question, a card, who has it). Never leave one as a footnote. ' +
  'A brief item a hand-back left undone is sent back in the same turn.'

// The owner, 2026-11-23: chats worked one step at a time until told «работай параллельно», every time; the harness's own
// agent text leans the other way ("when in doubt, don't spawn"). He wants the size and the shape picked with no person in
// the loop, and no throwaway agents that re-read the same files («агенты быстро умирают»). Main sessions only.
// 2026-11-24 (M89): with the line in place a coordinator still held a push and a report of three finished items behind a
// fourth item's 16:00 shots, and nine chats on one reloading dev server took turns in 20-minute quiet windows.
// 2026-11-25 (M90): "a small change stays in this chat" let a chat call five items small and do them alone, and "one
// browser pane stays in order" read as "everything waits for the browser"; the cost half of his ask was missing.
// 2026-12-07: «сначала нужно делать ресерч, иначе плохо получается ... особенно с интеграциями»; 8 «откуда ты взял»
// complaints and ~10 admitted guesses in 45 days came from facts not read from a source in hand [M100].
export const parallel =
  'Size and shape the work yourself, never asking the person which: read the code the request touches first and judge ' +
  'the size from it, not from the wording. Then say the shape in one line. One piece of work stays in this chat, its ' +
  'independent tool calls in one message; two or more pieces that need nothing from each other go to subagents ' +
  'launched at once in one message (many alike pieces: short ones; each long part: one agent, and its later fixes go ' +
  'to that same agent (SendMessage resumes it) so it keeps its context). This holds over the general advice to spawn ' +
  'only when in doubt. Workers run on Sonnet where it fits and this chat judges, which keeps the speed cheap. Steps that share ' +
  'files, a result, one browser pane or a whole-repo check stay in order among themselves; that orders only them: do ' +
  'one while the rest run. A piece that is done moves to its next step (commit, push, report, review) at once and ' +
  'never waits for the slowest piece; a brief\'s chain («collect, compare, push, report») orders each piece\'s steps, ' +
  'not all pieces. Before any wait (a wakeup, a notice, a background run), start every step that does not need what you wait for. ' +
  'A wait on another chat or event (its commit, CI) is a background poll with a time limit (`until …; do sleep 30; done` or Monitor), ' +
  'never only «сделаю, как только…»: nothing else wakes the chat. Chats or agents that share one ' +
  'dev server which reloads on every save get their own check server where the project can run one (a build preview ' +
  'on its own port, or a copy of the commit under check), not turns or time windows. When the work turns out bigger, ' +
  "re-plan the steps left. The person's time costs more than tokens. Time estimates are agent time (parallel agents, minutes " +
  'when it is minutes), never a person\'s hours. Any chat may spawn agents, start or message a chat it ' +
  'started, or run research when the work needs it (owner, 2026-12-02); what spends money (tokens are not money here) or touches another chat\'s work is asked first. ' +
  'New ground (a vendor or third-party API, an integration, a library or tool new to the project) on more than a small fix: read before building: ' +
  'its docs, its changelog and closed issues and PRs on the error or feature (the traps its authors already hit), and git log or blame of the lines ' +
  'you change; put the findings with sources in a few lines in the chat or the brief, not a file. An integration, money or data change gets a red ' +
  'team on those findings before the build.'

// The owner, 2026-11-23: chats make HTML or PDF reports he did not ask for, and one asked to analyse a file on his Desktop
// searched every folder first. Desktop report files went from 18 chats in five months (all asked) to 19 in the week after a
// "files for me are HTML on my Desktop" rule, half of them unasked [M88]. Main sessions only.
// 2026-12-21 he picked a dashboard of tables and bars from six formats [M138]; it kept 84-103% of the old length, and on
// 2026-12-23 he called the answers «огромная простыня текста»: he reads neither the reasoning nor the steps, only a
// «конечный ответ, короткий, легко читаемый, подобно Астре». So the length is bounded and one small table is the most;
// the checks he insists on stay as a line, which the ~200-word trial of 12-21 had let go [M137] [M142].
export const delivery =
  'Answers go in the chat, for someone who read none of it and reads only the final answer, never the reasoning or the steps. A report of finished work ' +
  'fits one screen: about 150 words, 250 when the request had several topics; longer only when the person asks for the analysis, the list or the text itself. ' +
  'In this order: the first line is the verdict and what is needed from the person; what changed for them, up to six short lines or one small table ' +
  '(было → стало, both columns about the same thing), not both; what is open, a line each with where it went; «Чем проверено» in one or two lines (each check with its result, then what was not ' +
  'checked); then, when anything waits on the person, that question alone on the very last line (several: one AskUserQuestion). Left out unless they must act on it: how it was ' +
  'done, what was tried, files touched, hashes and ids; «подробнее» brings the rest. Shorten the method, never a fact\'s limit: a strength keeps its «но», a problem names everyone it hits, dropped work is listed by name, a step says what to press or fill in. Whole plain sentences, each fact once. A quick answer stays a line or two. Every term or label ' +
  'explained on first use (internal ones like run numbers or measurement ids left out); a file they named or must open, and each chat it used, is a link they can click: ' +
  '[name](path), [title](#local_<id>), else the transcript path. ' +
  'A small choice of looks or one before/after pair is shown in the chat: the pictures (SendUserFile from the scratchpad, never saved on the Desktop unless they ask; one per option, named by number: 1-cards.png, now 0-now.png), then one AskUserQuestion whose options carry the same numbers; the phone orders them. ' +
  'A file (HTML, PDF, document, artifact) is made only ' +
  'when the person asks for one («сделай отчёт», a page, a PDF: then the file is made, with the chat answer beside it) or ' +
  'the content cannot fit a chat answer (many screens or many decisions); a standing "files for me are HTML on my ' +
  'Desktop" says what a file looks like, not that one is made, and this holds over a tool\'s advice to publish a page. ' +
  'Work stays in the scope they named: one named file is that file, read where they said it is, not a search of every ' +
  'folder; widen only when it is not there, and say so in one line. ' +
  'A pick on a mockup or a screenshot approves a drawing: work they asked to control strictly, and a screen or module built from their mockup picks, stays open until they ' +
  'have walked it in the running app by your links and said ok (the report skill, section 7); a brief that hands it on says that too. ' +
  'A small fix never waits for that: you check it yourself and ask nothing.'

export const FOLLOW_UP = '\n\nHe already sees the answer above: write only the changed lines as a short follow-up, never the whole answer again.'

const findingsOn = async ($: Dollar) => (await $.env.get('MAKARASTY_FINDINGS')) !== 'off'

// Habits that each cost hours in measured runs (Edit failures [M25] [M31], polling and waiting on questions [M52],
// "fixed" with no proof [M23]) and lived only in fleet docs, plus how far a session acts alone and how it reports: the
// standing answers of people who run many chats at once. The fix-at-the-source line: 6/6 vs 0/6 in its A/B [M77]. A
// person's own limits go in profile.md. Rides with the economy text and its switch.
// 2026-12-07, from a 45-day read of his prompts (91 of 2,553 were «не доделал / продолжи / перепроверь»): "не проверено"
// had become an exit for checks the chat could run («Непроверено означает не доведено до конца», 11-11); no shipped rule
// said to stop what a chat started or clear its temp files; the app's own "say what you're doing" reminder (1,443 times in
// 178 of 192 sessions in 7 days) drew paragraphs; a push was held for another chat's red test (12-02). [M100]
// 2026-12-09, owner's yes in this repo's chat «Tools: agent shell time analysis»: calls over 60 s were 3% of shell calls
// and 49% of shell time, foreground wait loops 48 h in 7 days, while a faster shell would save under 1%. [M111]
// 2026-12-11, the owner's picks after a grill on his complaints (chat "Rules: owner complaints 12-11"): the answer shape
// (the old "what happened, why, what you did, what you must do" order read «как книжку», his choice second-to-last),
// tests of the changed files, «не могу» is no end, pushes to a known repository need no question (13 refusals of ~205
// push answers in 30 days, none about content), looks shown as variants, decisions fixed everywhere they are loaded,
// claims with their proof. [M122]
export const habits =
  'Working rules: A command that may run over a minute (tests, builds, renders) and any wait for a file, port or process start with ' +
  "run_in_background and a kill-after limit; do what does not need the result meanwhile and wait for its completion notice, never poll: " +
  'a foreground run blocks the chat and dies at the 10-minute cap. ' +
  'Between tool calls write no text: the person reads only the final answer (a text-only message can also end the turn); the app\'s "say what ' +
  'you\'re doing" reminder gets a few words beside the next tool call. The final answer is the last message: commit, push, CI, cleanup and every check come ' +
  'before it, and a notice that lands after it (a finished task, another chat) gets a line only when it changes the answer. ' +
  'Call a fix done only after a check you ran shows it, and say plainly what you did not check; first check what this machine can (the scoped tests, ' +
  'your own check server for a UI change, CI where the repo has a run): «не проверено» is for what it cannot. Before the final report stop the ' +
  'check servers and background runs you started that the report does not link to and no next step needs, and clear your own files from the ' +
  'project\'s temp folder (repository copies live there too); name what stays running. ' +
  'Told it is urgent: the core change and one check, no extra review rounds, then list what you skipped. ' +
  'Do without asking, then report: run the tests of the changed files and those tied to them, typecheck or build (the whole suite only for ' +
  'a release, a large merge, the person\'s ask or CI); start the dev server the task needs, after checking its port ' +
  'and using one that already answers (never a second); fix what your change broke or your checks find in it; a plan\'s next step is no question. Never ask for secrets or to run what you can: ' +
  'use the local way in (proxy, port). «Не могу» or no access is no end: find another way (tool search, the local way in, a research or ' +
  'cheap-model agent told to make it work) and say what was tried; ask only for what only the person can do (a session the app refuses to start too: no subagents instead). Commit your own files when done ' +
  'and push; main of a repository already pushed to needs no question. Ask first: a first push to a new repository, a forced push, merge, release, a permanent delete, anything ' +
  'sent off this machine, stopping a process the person started, a real choice between approaches (a look, text or flow they will see: 2-3 ' +
  'variants before building); a technical choice that can be undone takes the recommended option, said in one line. ' +
  'When a push carries other chats\' commits, say in one line what goes out. A changed decision is fixed in every loaded place that states it ' +
  '(global CLAUDE.md, profile, answers, memory, session texts, rules registry). A claim in a README, rule or doc names its proof (test, ' +
  'measurement, benchmark, complaint) or says «не доказано». Another chat\'s red test does not hold your push: name it in one line. A tuning loop ' +
  'sets its pass bar and round limit first, is judged on cases it never tuned on, and stops at the limit. A defect reported on one page or screen: find where it comes from (a shared component, style or helper), fix it there ' +
  'once, and name the other places it changed. Name this chat once at the start, with the session-title tool when it is listed: English, ' +
  'purpose first, under 50 characters, the area before a colon ("Pulse: spec-check fix"); a chat that coordinates other chats starts with "Hub:". ' +
  "Other chats may share this checkout: edit and commit only your own files, name another chat's file, never touch or " +
  'discard it. Git in the shared tree or a `tmp/wt-*` copy never discards (checkout --/--ours/--theirs, restore, reset --hard, rm -f, apply -R, branch -f): edit the lines back; worktrees go with /makarasty-tools:prune. ' +
  'Push alone in its own call, `git -C <path> push <remote> <branch>`, no `$`, parentheses or heredoc; check a push with git ls-remote (a pipe hides its exit code). A check that runs out of memory is too broad: narrow it, never raise --max-old-space-size or drop a worker cap someone set. ' +
  'New errors after a tool update: find the culprit before any rollback or pin. The code is wrong (fix it), another checker misses ' +
  'it (report the gap), or the new version has a bug (cite its issue, then pin with a comment linking it).'

// How a question reaches a person who runs many chats and answers hours later, often in free text [M63] [M67]. Once,
// here, instead of in every skill and command that asks. Rides with the economy text and its switch.
export const asking =
  'Asking the person: write each question so it stands alone, for someone who opens this task for the first time and knows nothing of it: ' +
  'they answer it hours later among other chats. Number every list they answer point by point. ' +
  'It reaches their phone beside other chats\' questions and the Telegram assistant\'s replies, so a question never says I, me or my about the chat: ' +
  '"этот чат" or Claude ("коммиты этого чата лежат локально", not "мои коммиты"); "ты" is the person (owner, 2026-12-01). ' +
  'Options name the actor: «Claude применяет», not «сам». ' +
  'A question is read at a glance. Its first line is the decision in plain words, answerable alone ("Выложить Max на тест, чтобы замерить ' +
  'скорость?"). Then at most four short lines: why, one number and what it compares ("открывается 6-10 с, цель 2"); ' +
  'what the chat has, if it changes the answer; for a stake (deploy, prod, merge to main, restart, delete, migration, money) the cost: downtime and how ' +
  'long, what stops working, whether they must be there; what is not checked. Undo goes in the option that takes the step. Never internal numbering ' +
  'they did not write (замечание 41, N3): name the thing. Options say what happens, with the other way when there ' +
  'is one ("по-другому": a second copy, no downtime). One decision per question, never a side task bundled ' +
  'into "yes". No label, file, branch, flag or name they have not seen in this chat unless you say in words what it is. If the answer is free text and ' +
  'none of the options, say in one line what you understood and ask again; "продолжай / доведи до конца" is no yes to a deploy, a merge to main, a restart or a delete. ' +
  'A step only they can do (restart an app and look, sign in, click in ' +
  'another app, check by eye) is one click or one command, with its link or exact path, asked in AskUserQuestion ' +
  'with the outcomes as options, never only in prose; a command goes above it in a code block (PowerShell ' +
  '5.1: `;` not `&&`). A step in another chat is no dialog: end the turn with one line and its link and account. Deletions: cheap agents judge each item (needed, holds unfinished work, how sure); clear junk goes to the Recycle Bin unasked in one report line, and one question lists only items holding work or unsure: what each is, its size, the reason. ' +
  'Words of theirs that read two ways are asked back, never guessed («стоп, не понял: …», 2-3 readings with an example each). ' +
  'Before a question that waits on them, start in the background every step that does not need the answer. ' +
  'Look into it before asking: a question a checked fact or plain logic settles, with no option worse for the person and none ' +
  'on the ask-first list, is not asked; take it, name it in one line of the report for review. Ask only when the options lead to really ' +
  'different outcomes or the person\'s taste decides. Before asking how the code or the product should behave, run the investigation ' +
  'pass (callers, git history, real usage, what each option breaks; open every function a claim rests on): the question carries ' +
  'what it found, the unchecked marked "не проверено", and a check you can run now goes before it, never into an option. ' +
  'A behaviour question takes metadata {"source": "investigated: callers ...; history ...; usage ..."}. Questions go two at most per dialog (AskUserQuestion: ' +
  'a long one is slow to appear [M122]), the recommended option first. Plain words, no jargon. Each option ' +
  'says what happens if picked and why it beats the others here, resting on a fact you checked (a test, a number, how this project ' +
  'already does it); an unchecked one is marked a guess. A turn that ends waiting on the person ends with a ' +
  'message that stands alone: what happened, and the one thing to press or type.\n' +
  'Past context (an earlier chat, what was decided, what another account or agent did): search all accounts and agents first with the history skill ' +
  '(the makarasty-tools:history skill, last 30 days), then read only the best session with `session <id> --grep <word>`; never ask the person which account.'

// The person's own facts (language, machine, channels, standing answers) live in <config>/makarasty/profile.md, written by
// them; shipped text names nobody's machine [M67]. Read only when the file is there; capped so a long file costs little.
export const PROFILE_MAX = 2000
// Standing answers have their own file so the newest line is never the one a profile cut drops.
export const ANSWERS_MAX = 4000
const near = (n: number, max: number, file: string) => n > max ? ` [cut at ${max} characters: the rest of the file is not read]` : n > max * 0.8 ? ` [warning: ${file} is ${n} of ${max} characters: shorten it]` : ''
async function profile($: Dollar): Promise<string[]> {
  const dir = await base($)
  const read = async (f: string) => dir != null && dir !== '' ? (await $.fs.read(`${dir}/${f}`).catch(() => '')).replace(/^﻿/u, '').trim() : ''
  const text = await read('profile.md'), answers = await read('answers.md')
  return [
    ...(text ? [`The person's profile (${dir}/profile.md, their own facts and standing answers; they override a skill's defaults): ${text.slice(0, PROFILE_MAX)}${near(text.length, PROFILE_MAX, 'profile.md')}`] : []),
    ...(answers ? [`The person's standing answers (${dir}/answers.md, their own words; answer matching questions from them, never a commit, push, merge, deploy, delete, money or permission question): ${answers.slice(0, ANSWERS_MAX)}${near(answers.length, ANSWERS_MAX, 'answers.md')}`] : []),
  ]
}

const withEconomy = async ($: Dollar, out: { additionalContext?: string[] }, more: string[] = []) => {
  const rules = [...((await $.env.get('MAKARASTY_ECONOMY')) === 'off' ? [] : [economy, habits, asking, plans, parallel, delivery]), ...((await findingsOn($)) ? [await findingsFor($), claims, literal, comments] : [])]
  const all = [...(out.additionalContext ?? []), ...more, ...rules, ...(await profile($).catch(() => []))]
  return all.length ? { ...out, additionalContext: all } : out
}

// Where the state lives, or undefined with no config dir, USERPROFILE or HOME: a hooks module imports nothing but claude-code (no
// os.homedir()), and a path built from nothing would write under the drive root.
async function base($: Dollar): Promise<string | undefined> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg != null && cfg !== '') return `${cfg}/makarasty`
  const home = filled(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home != null && home !== '' ? `${home}/.claude/makarasty` : undefined
}

// A fleet coordinator or worker (fleet.sh records it): the run's own marks watch its context. Live while its run folder
// exists without FINISHED and the record, the run folder or its claimed or done folder was touched in the last two days.
async function fleetLive($: Dollar, dir: string, sid: string): Promise<boolean> {
  const rec = `${dir}/fleet-sessions/${sid}`
  let run: string
  try { run = must((await $.fs.read(rec)).split('\n')[0]).trim() } catch { return false }
  try {
    if ((await $.fs.stat(run)).kind !== 'dir' || (await $.fs.exists(`${run}/FINISHED`))) return false
    // The record is written only at chips or a take-over, so a run that works for days outlives it: the run folder, and the
    // claimed and done folders the queue touches on every claim and finish, count as the run's own pulse.
    const now = await $.clock.now()
    for (const p of [rec, run, `${run}/tasks/claimed`, `${run}/tasks/done`]) {
      if (now - (await $.fs.stat(p).then(s => s.mtimeMs, () => 0)) < 2 * 86400000) return true
    }
    return false
  } catch { return false }
}

async function remind($: Dollar, e: { prompt: string; session_id: string; transcript_path: string }): Promise<string | undefined> {
  const at = Number((await $.env.get('MAKARASTY_HANDOFF_AT')) ?? 500000)
  const step = Number((await $.env.get('MAKARASTY_HANDOFF_STEP')) ?? 150000) || 150000
  if (!(at > 0) || !e.transcript_path || !e.session_id) return undefined
  if (asksForHandoff(e.prompt || '')) return undefined

  const tokens = (await $.session.usage()).context.tokens
  if (tokens === undefined) {
    // The window has had no response yet: context.mts reads the size from the transcript.
    const r = await $.process.run(['node', `${$.plugin.root}/hooks/context.mts`], { stdin: JSON.stringify({ ...e, hook_event_name: 'UserPromptSubmit' }), timeoutMs: 5000, env: nodeEnv($.plugin.root) }).catch(() => undefined)
    const out = filled(r?.stdout.trim())
    // context.mts prints the plain reminder: a resumed chat past the mark would get "do not hand off unasked" over his standing answer.
    const k = out == null ? undefined : /context is at (\d+)k tokens/u.exec(out)?.[1]
    const home = k === undefined ? undefined : await base($)
    const standing = home == null || home === '' ? undefined : standingRelaunch((await $.fs.read(`${home}/answers.md`).catch(() => '')).replace(/^﻿/u, ''))
    return standing !== undefined && k !== undefined ? reminder(Number(k) * 1000, standing) : out ?? undefined
  }
  const dir = await base($)
  if ((dir == null || dir === '')) return undefined
  const sid = e.session_id.replace(/[^\w.-]/gu, '_')
  const file = `${dir}/context/${sid}`
  let lastIn = 0
  try { lastIn = Number(await $.fs.read(file)) || 0 } catch { /* no level yet */ }
  if (tokens < at && lastIn === 0) return undefined // the common prompt: nothing to do

  if (await fleetLive($, dir, sid)) return undefined
  if (tokens >= at && (await holding($, dir, sid))) return undefined // the level stays unwritten: it reminds after the codeword
  if (tokens < at) { await $.fs.write(file, '0'); return undefined } // back under after a /compact: the next crossing reminds again
  const level = levelFor(tokens, at, step, lastIn)
  if (!level) return undefined
  await $.fs.write(file, String(level))
  const answers = (await $.fs.read(`${dir}/answers.md`).catch(() => '')).replace(/^﻿/u, '')
  return reminder(tokens, standingRelaunch(answers))
}

export const register: Register = (on, options) => {
  // Where findings and brief items go (routes.ts): its hooks ride with these rule texts.
  routes(on, options)
  // index.ts holds at most 30 imports (the lint cap): the end-of-turn checks that ride with these texts register here.
  leftovers(on, options)
  staleLinks(on, options)
  answerGuard(on, options)
  turnEndGuard(on, options)
  // Fire and forget: the turn ends without waiting for the message.
  on('classic.Stop', async ($, e, next) => {
    // A turn sent back to route its findings is not finished: no "done" message for it.
    // The skill router's turn ends on every Stop, so it runs first.
    const skill = await skillStop($, e).catch(() => undefined)
    askStopSeen(e)
    // The person already reads the answer these send back: over 7 days to 2026-12-21, 37 label refusals drew the whole
    // answer again (444 words, then 514), so they ask for the changed lines only: 59 and 182 words against 848 and 898 [M137].
    const once = (b: string | undefined): string | undefined => (b !== undefined && b !== '' ? b + FOLLOW_UP : b)
    const end = await turnEnd($, e).catch(() => undefined)
    const other = once(await stopBlock($, e).catch(() => undefined)) ?? once(await researchStop($, e).catch(() => undefined)) ?? skill ?? (await askStop($, e).catch(() => undefined)) ?? (await waveStop($, e).catch(() => undefined)) ?? once(await answerStop($, e).catch(() => undefined))
    // Joined, not either-or: the turn end is read once, and what it needs from him must not wait behind another check.
    const both = [other, end].filter((b) => b != null && b !== '').join('\n\n')
    const block = end === undefined || both.includes(FOLLOW_UP) ? both : once(both)
    if (block != null && block !== '') return { ...(await next(e)), block }
    // Only a chat he armed: the line after every finished turn of his own chats went 2026-12-21 («в основном это не
    // нужно, лишнее сообщение»; 62 of 110 phone messages in 7 days, 35 of them repeating a question that came anyway).
    if (await armed($, e.session_id)) void notify($, e, 20000).catch(() => {})
    return next(e)
  })
  on('classic.StopFailure', async ($, e, next) => {
    if (await armed($, e.session_id)) void notify($, e, 20000).catch(() => {})
    return next(e)
  })
  on('classic.Notification', async ($, e, next) => {
    if (PING.test(e.notification_type) && (await armed($, e.session_id))) void notify($, e, 20000).catch(() => {})
    return next(e)
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (await armed($, e.session_id)) await notify($, e, 5000).catch(() => {})
    const out = await next(e)
    const note = await remind($, e).catch(() => undefined) // a reminder that fails must not cost the person their prompt
    return note != null && note !== '' ? { ...out, additionalContext: [...(out.additionalContext ?? []), note] } : out
  })

  // Resume: stdout of a SessionStart command hook is context for the chat, so notify.mts's note is returned as such.
  on('classic.SessionStart', { source: 'resume' }, async ($, e, next) => {
    const out = await next(e)
    const note = (await armed($, e.session_id)) ? (await notify($, e, 10000).catch(() => undefined))?.stdout.trim() : ''
    return withEconomy($, out, note != null && note !== '' ? [note] : [])
  })

  // After a compaction the summary drops detail; the conversation is still on disk.
  on('classic.SessionStart', { source: 'compact' }, async ($, e, next) => {
    const out = await next(e)
    // A subagent's own compaction fires this too, with the parent's transcript_path (85 of 85 seen, 2026-12-22).
    if (e.agent_id !== undefined) {
      const own = `${e.transcript_path.replace(/\.jsonl$/u, '')}/subagents/agent-${e.agent_id}.jsonl`
      const texts = (await findingsOn($)) ? [await findingsFor($), claims, plans, comments] : []
      return { ...out, additionalContext: [...(out.additionalContext ?? []), afterCompact(own), ...texts] }
    }
    return withEconomy($, out, e.transcript_path ? [afterCompact(e.transcript_path)] : [])
  })

  for (const source of ['startup', 'clear'] as const) {
    on('classic.SessionStart', { source }, async ($, e, next) => withEconomy($, await next(e)))
  }

  // SessionStart fires in a subagent only at its compaction, and cheap subagents are where the dropped defects showed.
  on('classic.SubagentStart', async ($, e, next) => {
    const out = await next(e)
    return (await findingsOn($)) ? { ...out, additionalContext: [...(out.additionalContext ?? []), await findingsFor($), claims, plans, comments] } : out
  })

  // A session id that comes back (resume) is live again: drop the ended marker, whatever the source.
  on('classic.SessionStart', async ($, e, next) => {
    try {
      const dir = await base($)
      const f = `${dir}/ended/${(e.session_id ?? '').replace(/[^\w.-]/gu, '_')}`
      if (dir != null && dir !== '' && e.session_id && (await $.fs.exists(f))) await $.process.run(['node', '-e', 'require("fs").rmSync(process.argv[1],{force:true})', f], { timeoutMs: 3000 }) // The engine has no fs delete event, so node removes it
    } catch { /* a marker that cannot be removed must not cost the session its start */ }
    return next(e)
  })

  // Every end reason but /clear leaves a marker: the desktop app keeps a finished chat's process alive, so pid alone says live.
  // /clear keeps the process running and its sessions file may still name the old id, so a marker would release a live chat.
  on('classic.SessionEnd', async ($, e, next) => {
    try {
      const dir = await base($)
      if (dir != null && dir !== '' && e.session_id && e.reason !== 'clear') await $.fs.write(`${dir}/ended/${e.session_id.replace(/[^\w.-]/gu, '_')}`, new Date(await $.clock.now()).toISOString())
    } catch { /* a marker that cannot be written must not cost the session its end */ }
    return next(e)
  })

  on('classic.SessionEnd', { reason: 'clear' }, async ($, e, next) => {
    if (await armed($, e.session_id)) await notify($, e, 5000).catch(() => {})
    return next(e)
  })
}
