import type { EngineInterface, Register } from 'claude-code'
import { asText, field, fieldsOf, isList, isRecord, nodeEnv } from './narrow.mts'
import { isPush } from './pace.ts'
import { commitPushQ, isKnownUrls, urlLines } from './push-guard.ts'

// The owner, 2026-12-07: «запущено 4 чата, и они хотят закоммитить... спрашивать каждого чата нелогично». In 30 days
// LifeLines had 136 commit/push questions in 74 of 254 chats, 20 windows where 2+ chats asked within 30 min, and 33 pushes
// held by another chat's red test (.cache/research-2026-12-07/I-coordination.md). Chats may not message each other, so the
// wave is read from what all of them already leave on disk: every account writes its transcript under
// ~/.claude/projects/<repo folder>/; one written in the last 5 min whose turn is still open (turn-open.mts) is a chat at
// work. While others work, a commit or push question is refused (commit your own paths, one line, no question); the last
// chat to finish gets one Stop note
// to push everything, or, for main/master of a repository he has not yet allowed pushes to (push-repos.mts, 2026-12-11), to ask once
// naming every commit that goes out. MAKARASTY_PUSH_WAVE=off drops it.
// 2026-12-23: that Stop note was 263 of the 347 messages in 7 days that came after a finished answer («приходит какое-то
// сообщение после финального вывода, это выглядит странно») [M142]. So a push that needs no word is named on the commit
// itself, while the turn still works; the Stop note stays for a chat that ended without it.
export const LIVE_MS = 5 * 60_000
// A push holds the lock only while its own call runs; a lock older than this is from a chat that died mid-push.
export const STALE_LOCK_MS = 30 * 60_000
// A fleet or an hours-long eval keeps its transcript fresh: commits older than this go out with the next chat that finishes.
export const OLD_MS = 2 * 3600_000
export const LIST_MAX = 15

type Dollar = Pick<EngineInterface, 'process' | 'session' | 'fs' | 'env' | 'clock' | 'plugin'>

// The transcript folder name the app derives from a cwd: every character that is not a letter or digit becomes '-'.
export const encode = (p: string): string => p.replace(/[^A-Za-z0-9]/gu, '-')

async function git($: Dollar, cwd: string, ...args: string[]): Promise<string | undefined> {
  const r = await $.process.run(['git', '-C', cwd, ...args], { timeoutMs: 5000, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => undefined)
  return r?.exitCode === 0 ? r.stdout : undefined
}
// The main checkout's folder and its .git, the same for every worktree of it. Read from the .git entry above the cwd, not
// from git: a question passes here, and a process per question would cost every chat ~100 ms.
async function repoOf($: Dollar, cwd: string): Promise<{ root: string; common: string } | undefined> {
  let dir = cwd.replaceAll('\\', '/').replace(/\/+$/u, '')
  for (let i = 0; i < 40 && dir !== ''; i++) {
    const st = await $.fs.stat(`${dir}/.git`).catch(() => undefined)
    if (st?.kind === 'dir') return { root: dir, common: `${dir}/.git` }
    if (st?.kind === 'file') { // a worktree: "gitdir: <main>/.git/worktrees/<name>"
      const g = /^gitdir:\s*(.+?)\s*$/mu.exec(await $.fs.read(`${dir}/.git`).catch(() => ''))?.[1]?.replaceAll('\\', '/') ?? ''
      const cut = g.search(/\/\.git\/worktrees\//u)
      return cut > 0 ? { root: g.slice(0, cut), common: `${g.slice(0, cut)}/.git` } : undefined
    }
    if (dir.lastIndexOf('/') <= 0) break
    dir = dir.slice(0, dir.lastIndexOf('/'))
  }
  return undefined
}
async function projectsDir($: Dollar): Promise<string | undefined> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg != null && cfg !== '') return `${cfg}/projects`
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home != null && home !== '' ? `${home}/.claude/projects` : undefined
}

// Other chats at work in this repo: a top-level transcript of its folder or of one of its .claude/worktrees, written in the
// last LIVE_MS, not this session's own. Subagent transcripts live one folder down and are not counted.
export async function liveChats($: Dollar, root: string, self: string): Promise<number> {
  const dir = await projectsDir($)
  if (dir === undefined) return 0
  const enc = encode(root).toLowerCase(), now = await $.clock.now()
  const fresh: string[] = []
  for (const d of await $.fs.list(dir).catch(() => [])) {
    const name = d.name.toLowerCase()
    if (d.kind !== 'dir' || (name !== enc && !name.startsWith(`${enc}--claude-worktrees-`))) continue
    for (const f of await $.fs.list(`${dir}/${d.name}`).catch(() => [])) {
      if (f.kind === 'file' && f.name.endsWith('.jsonl') && f.name !== `${self}.jsonl` && now - f.mtimeMs < LIVE_MS) fresh.push(`${dir}/${d.name}/${f.name}`)
    }
  }
  if (!fresh.length) return 0
  // Of those, the ones whose turn is still running (turn-tail.mts): a chat that ended its turn is not at work.
  const r = await $.process.run(['node', `${$.plugin.root}/hooks/turn-tail.mts`, ...fresh], { timeoutMs: 10000, env: nodeEnv($.plugin.root) }).catch(() => undefined)
  const open = Number(r?.stdout.trim())
  return r?.exitCode === 0 && Number.isInteger(open) ? open : fresh.length // a failed read counts every fresh one, as before
}
async function othersHere($: Dollar): Promise<number> {
  const cwd = await $.session.cwd().catch(() => '')
  const repo = cwd === '' ? undefined : await repoOf($, cwd)
  return repo === undefined ? 0 : liveChats($, repo.root, await $.session.id().catch(() => ''))
}

export const hold = (n: number, tail: string): string =>
  `Not asked: ${n} other chat${n === 1 ? ' is' : 's are'} working in this repo right now (a turn still running, its transcript written in the last 5 min), so a commit or push ` +
  'question is not the person\'s to answer one chat at a time. Commit your own paths (`git commit -- <paths>`), say in one line ' +
  '«коммиты лежат локально, запушит последний чат», and finish without this question: the last chat to finish pushes everything, ' +
  `and a push to main/master of a repository he has not yet allowed pushes to is asked once then, naming every chat's commits. ${tail}`
const ASK_TAIL = 'Ask the other questions again without it, if there are any.'
const BOX_TAIL = 'Call wrap_up again without the ask.'

type Unpushed = { hash: string; at: number; subject: string }
export function parseLog(out: string): Unpushed[] {
  return out.split(/\r?\n/u).filter(Boolean).map((l) => {
    const [hash = '', at = '0', ...rest] = l.split('\t')
    return { hash, at: Number(at) * 1000, subject: rest.join('\t') }
  })
}
// A ref or remote name may hold `;`, `$(..)` or `&`, and the note below asks the chat to run it in a shell.
const PLAIN_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_./@+-]*$/u
// `known`: the repository is one he already allowed pushes to (push-repos.mts), so main/master is pushed now like a work branch.
export function waveNote(branch: string, upstream: string, commits: readonly Unpushed[], others: number, known = false): string {
  const cut = upstream.indexOf('/')
  const remote = cut > 0 ? upstream.slice(0, cut) : 'origin', dst = cut > 0 ? upstream.slice(cut + 1) : branch
  const list = commits.slice(0, LIST_MAX).map((c) => `- ${c.hash.slice(0, 8)} ${c.subject}`).join('\n') + (commits.length > LIST_MAX ? `\n- and ${commits.length - LIST_MAX} more` : '')
  const why = others === 0 ? 'this chat is the last one working in this repo (no other chat here has a turn running)' : 'the oldest unpushed commit is over 2 h old while other chats still work'
  const main = dst === 'main' || dst === 'master'
  return `Push wave: ${why}, and ${commits.length} commit${commits.length === 1 ? '' : 's'} on ${branch} ${commits.length === 1 ? 'is' : 'are'} not on ${upstream}, other chats' included:\n${list}\n` +
    ([remote, dst, branch].some((n) => !PLAIN_NAME.test(n))
      ? 'The branch or remote name holds characters a shell reads as commands, so no push command is given here: do not type the name into a shell; tell the person that these commits stay local and why.'
      : main && !known
      ? `A push to ${dst} needs the person's word: ask once with AskUserQuestion, naming these commits, options «Да, пушь» / «Нет» (this repository is new to him; his yes is remembered for every chat). Without his yes, do not push; say in one line that they stay local.`
      : `Push them now with \`git push ${remote} ${branch === 'HEAD' ? `HEAD:${dst}` : branch}\` in its own call (${main ? `${dst} of a repository he already allowed pushes to` : 'a work branch'} needs no word) and say in one line what went out.`) +
    ' Another chat\'s red test does not hold this push: name it in one line.'
}

// Sessions that committed: only they are sent to push at their end (a chat that only read the repo is not).
const committed = new Set<string>()
// Sessions this hook sent to push: their push question is the wave's one question, so it is asked even while others work
// (the 2 h way out on master, the only branch some repos have: Kaguya review of 2d304e7c, 2026-12-07).
const waved = new Set<string>()
// A declaration, not a const: past an import the engine follows `$` only into one, and turn-end.ts imports from here.
async function sentToPush($: Dollar): Promise<boolean> { return waved.has(await $.session.id().catch(() => '')) }
const COMMIT = /(?:^|[;&|]\s*|\s)git(?:\s+-C\s+\S+)?\s+commit\b/u

// At a Stop of a chat that committed: the push note when it is the last one, once per wave (the wave file in .git holds the
// HEAD it was given for, so the next chat that ends on the same HEAD is not sent again, whatever the person answered).
export async function waveStop($: Dollar, e: { session_id?: string }): Promise<string | undefined> {
  const sid = e.session_id ?? (await $.session.id().catch(() => ''))
  if (!committed.has(sid) || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off') return undefined
  const cwd = await $.session.cwd().catch(() => '')
  const repo = cwd === '' ? undefined : await repoOf($, cwd)
  if (repo === undefined) return undefined
  const [branch, upstream] = ((await git($, cwd, 'rev-parse', '--abbrev-ref', 'HEAD', '@{u}')) ?? '').trim().split(/\r?\n/u)
  if (branch === undefined || upstream === undefined || upstream === '') return undefined // no upstream: nothing to compare with
  const commits = parseLog((await git($, cwd, 'log', '--format=%H%x09%ct%x09%s', '@{u}..HEAD')) ?? '')
  const head = commits[0]
  if (head === undefined) { committed.delete(sid); waved.delete(sid); return undefined }
  const others = await liveChats($, repo.root, sid)
  const now = await $.clock.now()
  if (others > 0 && now - (commits.at(-1)?.at ?? now) < OLD_MS) return undefined
  const wave = `${repo.common}/makarasty-push-wave`
  if ((await $.fs.read(wave).catch(() => '')).trim() === head.hash) return undefined
  await $.fs.write(wave, head.hash)
  waved.add(sid)
  const remote = upstream.slice(0, Math.max(upstream.indexOf('/'), 0)) || 'origin'
  return waveNote(branch, upstream, commits, others, await isKnownUrls($, urlLines(await git($, cwd, 'remote', 'get-url', '--push', '--all', remote))))
}

export const pushSoon = (remote: string, ref: string): string =>
  `Committed. When it is the last commit of this task, push before the final answer, alone in its own call: \`git push ${remote} ${ref}\`. ` +
  'A push left for the end of the turn comes under the answer as one more message.'

// The push line for a commit that just went through; undefined where the push needs his word, has no upstream, or a shell would read the name.
async function soonNote($: Dollar): Promise<string | undefined> {
  const cwd = await $.session.cwd().catch(() => '')
  if (cwd === '') return undefined
  const [branch, upstream] = ((await git($, cwd, 'rev-parse', '--abbrev-ref', 'HEAD', '@{u}')) ?? '').trim().split(/\r?\n/u)
  const cut = upstream?.indexOf('/') ?? -1
  if (branch === undefined || upstream === undefined || cut <= 0) return undefined
  const remote = upstream.slice(0, cut), dst = upstream.slice(cut + 1)
  if ([remote, dst, branch].some((n) => !PLAIN_NAME.test(n))) return undefined
  const main = dst === 'main' || dst === 'master'
  if (main && !(await isKnownUrls($, urlLines(await git($, cwd, 'remote', 'get-url', '--push', '--all', remote))))) return undefined
  return pushSoon(remote, branch === 'HEAD' ? `HEAD:${dst}` : branch)
}

const questionsOf = (qs: unknown): string[] => (isList(qs) ? qs : []).map((q) => (isRecord(q) ? asText(q['question']) : ''))
const sourceOf = (meta: unknown): string => (isRecord(meta) ? asText(meta['source']) : '')

export const busy = (s: number): string =>
  `Blocked by makarasty-tools push-wave: another chat started a push of this repo ${s} s ago and has not finished. Do not ask the person: ` +
  'wait for it (one short wait), then `git status -sb`; if this branch is still ahead, push again. A lock older than 30 min is ignored. MAKARASTY_PUSH_WAVE=off turns this off.'

// A commit or push question on the last line of an answer (a chat without the end-of-turn box, turn-end.ts) waits as well.
export async function pushHold($: Dollar, question: string): Promise<string | undefined> {
  if (!commitPushQ(question) || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off' || (await sentToPush($))) return undefined
  const n = await othersHere($)
  return n > 0 ? hold(n, 'Write the follow-up without this question.') : undefined
}

export const register: Register = (on) => {
  committed.clear() // fresh on every load, as push-guard's word: a reload forgets, at worst one push note less
  waved.clear()
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (asText(field(e, 'agentId')) !== '' || /^inbox/u.test(sourceOf(field(e, 'metadata')))) return next(e)
    if (!questionsOf(field(e, 'questions')).some(commitPushQ) || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off' || (await sentToPush($))) return next(e)
    const n = await othersHere($)
    return n > 0 ? { deny: hold(n, ASK_TAIL) } : next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const i = fieldsOf(e)
    const commitButton = (isList(i['actions']) ? i['actions'] : []).some((a) => isRecord(a) && a['action'] === 'commit')
    if (asText(i['agentId']) !== '' || !(commitButton || commitPushQ(asText(i['ask']))) || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off' || (await sentToPush($))) return next(e)
    const n = await othersHere($)
    return n > 0 ? { deny: hold(n, BOX_TAIL) } : next(e)
  }).catch((_$, e, next) => next(e))

  // A push runs under a short lock in .git, so two chats that both think they are last do not run the pre-push checks at once.
  on('tool.call', { tool: /^(Bash|PowerShell)$/u }, async ($, e, next) => {
    const command = asText(field(e, 'command'))
    const sid = await $.session.id().catch(() => '')
    const run = async (): Promise<Awaited<ReturnType<typeof next>>> => {
      const r = await next(e)
      if (!COMMIT.test(command) || r.deny !== undefined || r.isError === true) return r
      committed.add(sid)
      // A subagent's commit is pushed by the chat that started it.
      if (isPush(command) || asText(field(e, 'agentId')) !== '' || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off') return r
      const note = await soonNote($).catch(() => undefined)
      return note === undefined ? r : { ...r, context: [...(r.context ?? []), note] }
    }
    if (!isPush(command) || (await $.env.get('MAKARASTY_PUSH_WAVE')) === 'off') return run()
    const cwd = await $.session.cwd().catch(() => '')
    const repo = cwd === '' ? undefined : await repoOf($, cwd)
    if (repo === undefined) return run()
    const lock = `${repo.common}/makarasty-push.lock`
    const read = async (): Promise<[string, number]> => { const [who = '', at = '0'] = (await $.fs.read(lock).catch(() => '')).trim().split('\t'); return [who, Number(at)] }
    const now = await $.clock.now()
    const [who, at] = await read()
    if (who !== '' && who !== sid && now - at < STALE_LOCK_MS) return { deny: busy(Math.round((now - at) / 1000)) }
    // A lock that cannot be written holds nothing: the push runs as it would without this hook.
    if (!(await $.fs.write(lock, `${sid}\t${now}`).then(() => true, () => false))) return run()
    const [mine] = await read()
    if (mine !== sid) return { deny: busy(0) } // another chat took it in the same instant
    try { return await run() } finally { await $.fs.write(lock, '').catch(() => undefined) }
  }).catch((_$, e, next) => next(e))
}
