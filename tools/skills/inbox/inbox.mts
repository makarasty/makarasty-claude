#!/usr/bin/env node
// inbox.mts - the file side of the cross-chat inbox. The hook in every chat (tools/hooks/inbox.ts) writes items; the
// inbox chat lists and answers them here; the asking chat's hook waits here for the answer. Layout: core.mts.
//
//   node inbox.mts on | off | status        switch the inbox for every chat of this Claude config dir; status says when it last got an item, woke, carried an answer
//   node inbox.mts test                     a check item from a pretend chat: the inbox chat should wake with it by itself
//   node inbox.mts watchdog                 run in the inbox chat in the background; exits (and wakes it) only when the wake broke
//   node inbox.mts list [--take]            pending items, explained, oldest first; marks this chat as the inbox only when there
//                                           is none yet, or with --take (his word); elsewhere it lists read-only
//   node inbox.mts scan                     file the questions waiting in watched chats of every account that have no item (list does it when this chat becomes the inbox)
//   node inbox.mts show <id>               the whole item as JSON (a card's full brief)
//   node inbox.mts answer <id> [text]       answer one item (text, or a JSON map on stdin); first answer wins
//   node inbox.mts done <id>                the chat answered it itself (dialog, box button, card click, Esc)
//   node inbox.mts wait <id>[,<id>...] <ms> block until every item is answered; prints the answer JSON (exit 3: timed out)
//   node inbox.mts push <id>                one phone message for the item through notify.mts, once; with no notify channel: no attempt, no record
//   node inbox.mts skipped <session> <why>  one line in telegram/push.jsonl: a question of that chat was kept off the phone (the hook runs it)
//   node inbox.mts telegram                 answer the person's waiting Telegram messages with one headless inbox turn (the hook runs it
//                                           when no inbox chat is running)
//   node inbox.mts scheduler on|off|status  Windows: a hidden Task Scheduler watcher polls Telegram while no chat is open (watcher.mts)
//   node inbox.mts job <folder> <name> --said "<his words>" [--model m] [--effort e]
//                                           long work he asked for from Telegram: a background session (`claude --bg`) in that folder
//                                           whose final message goes to his Telegram (jobs/<id>.json); consent as for start
//   node inbox.mts channels                 `channels: yes` or `channels: none` (notify.mts --status; a dry-run sink counts as yes)
//   node inbox.mts open <id>|local_<id>     bring that chat up in the app window of its own account (profile)
//   node inbox.mts start <profile> <folder> <name> --said "<his words>" [--model m] [--effort e] [--mode default|plan|auto]
//                                           a new chat in that folder on that profile's account, named <name>; then SendMessage
//                                           the brief to <name>. Refused (2) when <config>/makarasty/dispatch.off exists or --said
//                                           (15+ chars, 3+ words) is not in the person's own prompts of the last 24 h (said.jsonl; one prompt, one
//                                           start). Queued (4) while under 2 GiB RAM is free, or a Claude window is in front (10 min at most).
//                                           A closed window of that profile is opened first (launch-claude.ps1), up to 60 s.
//   node inbox.mts start <profile> <folder> <name> --standing "<words>" --relaunch-of <local_app id>
//                                           the other consent, for a chat relaunching itself at ~700K context: <words> (15+ chars) must be
//                                           in a line of <config>/makarasty/answers.md about a relaunch at a context mark (NNNK); the old chat must be live,
//                                           on <profile>, in <folder>; one standing start per old chat. Not together with --said.
//                                           --brief <file> (either form): the first message, entered through the mailbox once the chat is there;
//                                           then a queued start is tried again every 20 s for 12 min, so run it in the background.
//   node inbox.mts send <chat> [file|-] [--wait <s>] [--open]
//                                           a message into any chat of any account (app id, session id or title), one never prompted too:
//                                           its own plugin enters it between turns; into a chat never prompted, which the app
//                                           keeps parked, another chat of that account hands it over. Waits (90 s) and says: 0 delivered, 1 refused, 4 still
//                                           waiting (it stays for 12 h). --open: a chat with no process is opened in its window first, which
//                                           then goes back to the chat it showed. The inbox chat sends only on the person's word.
//   node inbox.mts start --drain            retry queued starts, oldest first (and failed ones under 3 tries, 10 min apart); stops after the first that runs
//   node inbox.mts starts                   queued and recent starts
//   node inbox.mts children <local_id>     app ids of the chats that chat started, one per line
//   node inbox.mts report on|off [chat id]  that chat (default: the one running this) sends finish reports, or stops
//   node inbox.mts reports                  every finish report of the last 3 days, shown or not
//   node inbox.mts follow <chat>            finish reports on for a chat of any account: app id, session id, a piece of
//                                           its title, or its project (several matches: the candidates, exit 1)
//   node inbox.mts mute <chat>              silence: nothing of it comes here, nothing goes into it, until follow
//   node inbox.mts followed                 one line per chat: followed, active not followed, muted
//   node inbox.mts names <id>...            "id<TAB>chat" by its app title (the hook's wake lines)
//
// Exit 0 ok, 1 refused (already answered, unknown id, bad answer), 2 bad arguments, 3 wait timed out.


import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync, readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { freemem, uptime } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asList, asRec, errCode, errMsg, isRec, num, parse, str, strList } from '../lib/json.mts'
import type { Rec } from '../lib/json.mts'
import { isMail, REPORT_TTL_MS, TTL_MS, UNSEEN_REPORT_TTL_MS, clean, contextOf, expired, itemId, normalizeAnswer, phoneAsks, questionsOf, render, renderReports, safe, sourceTag, STALE_MS, toItem, toReport, undeliverable } from './core.mts'
import type { Item, Mail, Report } from './core.mts'
import { mdToTg, note, phoneKeyboard } from '../notify/render.mts'
import { langOf, t } from '../notify/strings.mts'
// The colour mark a chat's own hook puts before its title (the separate stacklight plugin): the phone label, the "Инбокс"
// check and card matching read the bare title.
import { STATUS_MARKS as STATUS_MARK } from '../../hooks/status-marks.mts'
import { accountName } from '../history/profiles.mts'
import { bundledCli, mainCli, mainProf, profilesDir } from './cli.mts'
import { accountCmd, cliOnAccounts } from './tg-accounts.mts'
import { baseDir, configDir, readJson, readText, tgDir } from './tg-store.mts'
import { telegramTurn } from './tg-turn.mts'
import { schedulerCmd } from './watcher.mts'

const here = dirname(fileURLToPath(import.meta.url))
const base = baseDir()
const root = join(base, 'inbox')
const env = (name: string): string => process.env[name] ?? ''
const has = (s: string | undefined): s is string => s !== undefined && s !== ''
/** The first non-empty one of the strings, else ''. */
const some = (...xs: (string | undefined)[]): string => xs.find(has) ?? ''
const readOr = readText
const sleep = (ms: number): Promise<void> => new Promise<void>((done) => { setTimeout(done, ms) })
const sleepSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
// The person's language, for every word that goes to his phone: the Language: line of his profile.
const lang = (): 'en' | 'ru' => langOf(readOr(join(base, 'profile.md')))
const sub = (d: string): string => {
  const p = join(root, d)
  mkdirSync(p, { recursive: true })
  return p
}
const readRec = (p: string): Rec | undefined => {
  const v = readJson(p)
  return isRec(v) ? v : undefined
}
const say = (s: string): void => { process.stdout.write(`${s}\n`) }
const notifyJs = join(here, '..', '..', 'hooks', 'notify.mts')
/** Is a notify channel configured? Asked of notify's own --status (its config is not parsed here); unknown counts as yes, so a push is tried and a failure is reported. */
function hasChannel(): boolean {
  if (has(process.env['NOTIFY_DRY_RUN'])) return true
  try {
    return !/^channels: none/mu.test(execFileSync(process.execPath, [notifyJs, '--status', '--session', 'inbox'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 20000 }))
  } catch { return true }
}
const pushLine = (): string => (hasChannel() ? 'phone pushes: on (Telegram, with answer buttons)' : `phone pushes off: no notify channel; \`node ${notifyJs} setup\` connects Telegram (a chat can run it in the background)`)

// Created exclusively: two writers at once (two inbox chats, the inbox and the dialog) leave exactly one answer.
function create(path: string, text: string): boolean {
  try {
    const fd = openSync(path, 'wx')
    writeSync(fd, text)
    closeSync(fd)
    return true
  } catch (e) {
    if (errCode(e) === 'EEXIST') return false
    throw e
  }
}
const stdin = (): string => { try { return readFileSync(0, 'utf8').trim() } catch { return '' } }

// ---- what the files hold, read the typed way ----
const opt = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined)
const readItem = (p: string): Item | undefined => toItem(readRec(p))
const answered = (id: string): boolean => existsSync(join(root, 'answers', `${id}.json`))

function sweepable(it: Item, f: string): boolean {
  const now = Date.now()
  if (!answered(it.id)) return expired(it, now)
  // hard cap, delivered or not
  if (now - it.at > 14 * 24 * 3600e3) return true
  const ans = readRec(join(root, 'answers', f))
  const needsDelivery = ans?.['by'] === 'inbox' && it.kind !== 'ask'
  return now - (Number(ans?.['at']) || it.at) > TTL_MS[it.kind] && (!needsDelivery || existsSync(join(root, 'delivered', it.id)))
}

function items(): Item[] {
  const out: Item[] = []
  for (const f of readdirSync(sub('items'))) {
    if (!f.endsWith('.json')) continue
    // A torn or foreign file is no item: one of them used to throw in `list` and hide every item after it.
    const it = readItem(join(root, 'items', f))
    if (it === undefined) continue
    // Swept lazily: an unanswered one after 7 days (the night and the weekend); an answered one a day after its ANSWER (not
    // after the question: one answered late is still to be delivered), and an inbox answer to a box or card only once delivered.
    if (sweepable(it, f)) {
      for (const d of ['items', 'answers', 'heard-answers', 'pushed', 'delivered', 'announced', 'skipped', 'skipped-seen', 'auto-seen']) rmSync(join(root, d, d === 'items' || d === 'answers' || d === 'heard-answers' ? f : f.slice(0, -5)), { force: true })
      continue
    }
    out.push(it)
  }
  return out.sort((a, b) => a.at - b.at)
}
const normId = (id: string): string => id.split('~').map(safe).join('~')

type Prof = { name: string; dir: string }
// The desktop profile that holds a chat: <profiles>/<name>/claude-code-sessions/<account>/<org>/local_<id>.json.
// Kept: `claude agents --json` names no profile, and the app window that opens a chat is chosen by its profile.
function profileOf(host: string): (Prof & { rec: string }) | undefined {
  const top = profilesDir()
  if (!existsSync(top)) return undefined
  for (const name of readdirSync(top)) {
    const sessions = join(top, name, 'claude-code-sessions')
    if (!existsSync(sessions)) continue
    for (const acc of readdirSync(sessions)) {
      for (const org of readdirSync(join(sessions, acc))) {
        const rec = join(sessions, acc, org, `${host}.json`)
        if (existsSync(rec)) return { name, dir: join(top, name), rec }
      }
    }
  }
  return undefined
}
// The exe of the window already running with that profile's --user-data-dir (main runs the installed app, the others a
// renamed copy), given the link with the same flag: that window takes it. Never the bare claude:// handler: it has no
// --user-data-dir and opened a fresh signed-out app instead of the operator's window. The link unquoted: on app 5.1231.2
// (2026-11-18) a quoted resume link never reached the handler, unquoted resume and epitaxy links did (older apps wanted
// quotes). INBOX_PROCS (lines "exe|command line") stands in for the process list in tests.
function profileExe(prof: Prof): string | undefined {
  let procs = process.env['INBOX_PROCS']
  if (procs === undefined) {
    try {
      procs = execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name like 'Claude%'" | % { $_.ExecutablePath + '|' + $_.CommandLine }`], { encoding: 'utf8', windowsHide: true, timeout: 20e3 })
    } catch { procs = '' }
  }
  const flag = `--user-data-dir="${prof.dir}"`.toLowerCase()
  const row = procs.split(/\r?\n/u).find((l) => {
    const c = l.toLowerCase()
    return c.includes(flag) && !c.includes('--type=')
  })
  const exe = row?.split('|')[0]
  return has(exe) ? exe : undefined
}
function linkArgv(prof: Prof | undefined, url: string): [string, ...string[]] | undefined {
  if (prof === undefined) return undefined
  const exe = profileExe(prof)
  return exe === undefined ? undefined : [exe, `--user-data-dir="${prof.dir}"`, url]
}
function launch(prof: Prof | undefined, url: string): boolean {
  const argv = linkArgv(prof, url)
  if (argv === undefined) return false
  const [exe, ...args] = argv
  // Verbatim arguments leave the exe path unquoted too: main runs from C:\Program Files\WindowsApps\..., so its window
  // split the line and never imported (6 of 6 failed, 2026-11-18/19; quoted, imported in 5 s, 2026-11-20).
  spawn(exe, args, { argv0: `"${exe}"`, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
  return true
}
// The account's window is closed: open it the way its own shortcut does (launch-claude.ps1 beside the profiles) and wait
// for it, so a start lands on the account he asked for (owner, 2026-11-20). INBOX_LAUNCHER (a node script) stands in for tests.
async function openWindow(prof: Prof): Promise<boolean> {
  const ps1 = join(profilesDir(), 'launch-claude.ps1')
  const fake = env('INBOX_LAUNCHER')
  if (fake === '' && !existsSync(ps1)) return false
  const [cmd, args] = fake === '' ? ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-DataDir', prof.dir]] : [process.execPath, [fake, '-DataDir', prof.dir]]
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref() } catch { return false }
  const n = Math.ceil((Number(process.env['INBOX_OPEN_WAIT']) || 60e3) / 1e3)
  for (let i = 0; i < n; i++) {
    await sleep(1e3)
    if (profileExe(prof) !== undefined) {
      // the window takes a few seconds before it handles links
      await sleep(Number(process.env['INBOX_OPEN_SETTLE'] ?? 8e3))
      return true
    }
  }
  return false
}
const noWindow = (prof: { name: string } | undefined): string => `inbox: no running app window for ${prof ? `profile ${prof.name}` : 'that chat (it is in no profile)'}; open that account from its own shortcut first`

type ChatRec = { profile: string; acc: string; host: string; cli: string | undefined; cwd: string; last: number; focused: number; archived: boolean; parent: string | undefined; task: string | undefined; created: number; frame: number; title: string }
// Every chat of every profile, from the app's own records: profile, app id, CLI id, folder, last activity, archived.
// Kept beside `claude agents --json`: that list has no app id, profile, archived flag, task id or frames, and misses a chat whose process exited.
function chats(): ChatRec[] {
  const top = profilesDir()
  const out: ChatRec[] = []
  if (!existsSync(top)) return out
  for (const name of readdirSync(top)) {
    for (const { acc, d } of sessionFolders(top, name)) {
      let files: string[] = []
      try { files = readdirSync(d) } catch { continue }
      for (const f of files) {
        if (!/^local_[0-9a-f-]{36}\.json$/u.test(f)) continue
        const j = readRec(join(d, f))
        if (j === undefined) continue
        const from = asRec(j['spawnedFrom'])
        out.push({
          profile: name, acc, host: f.slice(0, -5), cli: opt(j['cliSessionId']), cwd: some(opt(j['cwd']), opt(j['originCwd'])), last: Number(j['lastActivityAt']) || 0,
          focused: Number(j['lastFocusedAt']) || 0, archived: Boolean(j['isArchived']), parent: opt(from['sessionId']), task: opt(from['taskId']),
          created: Number(j['createdAt']) || 0, frame: Number(j['latestUserFrameAt']) || 0, title: str(j['title']).replace(STATUS_MARK, ''),
        })
      }
    }
  }
  return out
}
// <profiles>/<name>/claude-code-sessions/<account>/<org>: the folders that hold a profile's chat records.
function sessionFolders(top: string, name: string): { acc: string; d: string }[] {
  const sessions = join(top, name, 'claude-code-sessions')
  if (!existsSync(sessions)) return []
  return readdirSync(sessions).flatMap((acc) => readdirSync(join(sessions, acc)).map((org) => ({ acc, d: join(sessions, acc, org) })))
}
// A chat belongs to a project when its folder is the project's or inside it (worktrees included).
// loose: a piece of a folder name also matches, dashes and underscores alike ("life" finds 5056_life_lines-app; on 2026-12-07 `chats life --live` answered "no chat matches" while 4 ran there).
const inProject = (cwd: string, project: string, loose = false): boolean => {
  const c = cwd.replace(/\\/gu, '/').toLowerCase()
  const p = project.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()
  const flat = (x: string): string => x.replace(/[-_ ]/gu, '')
  return c === p || c.startsWith(`${p}/`) || (!p.includes('/') && (c.split('/').includes(p) || (loose && flat(p) !== '' && c.split('/').some((seg) => flat(seg).includes(flat(p))))))
}
const LIVE_MS = 3 * 3600e3

// The chat a person names: its app id or session id, else a piece of its title or its project, among the chats not
// archived. Several by title or project: the ones active in the last 3 h, if that leaves one.
function findChats(q: string): ChatRec[] {
  const all = chats().filter((c) => !c.archived)
  const exact = all.filter((c) => c.host === q || c.cli === q)
  if (exact.length > 0) return exact
  if (/^local_[0-9a-f-]{36}$/u.test(q)) return [{ host: q, cli: undefined, title: '', profile: '?', acc: '', last: 0, cwd: '', focused: 0, archived: false, parent: undefined, task: undefined, created: 0, frame: 0 }]
  const needle = q.toLowerCase()
  const hits = all.filter((c) => c.title.toLowerCase().includes(needle) || inProject(c.cwd, q))
  const live = hits.filter((c) => Date.now() - c.last < LIVE_MS)
  return hits.length > 1 && live.length === 1 ? live : hits
}
const chatLine = (c: ChatRec): string => `${c.profile}\t${c.host}\t${c.last > 0 ? `${Math.round((Date.now() - c.last) / 60e3)} min` : '?'}\t${some(c.title, '(no title)')}\t${c.cwd}`

type Count = [string, number][]
const count = (list: readonly ChatRec[]): Count => {
  const m = new Map<string, number>()
  for (const c of list) m.set(c.profile, (m.get(c.profile) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}
// Which account a new task for a project goes to. The operator's rule: first the account where chats of that project
// run now (live in the last 3 h), then the one with the most chats of it; a tie or nothing found is the operator's call.
// Limits left on an account are not known here (another person may have spent them): the skill asks when unsure.
function pick(project: string, now = Date.now()): { profile: string | undefined; why: string; live: Count; all: Count } {
  const mine = chats().filter((c) => !c.archived && inProject(c.cwd, project))
  const live = count(mine.filter((c) => now - c.last < LIVE_MS))
  const all = count(mine)
  const [l0, l1] = live
  const [a0, a1] = all
  if (l0 !== undefined && l1 === undefined) return { profile: l0[0], why: `a chat of this project runs there now (${l0[1]})`, live, all }
  if (l1 !== undefined) return { profile: undefined, why: 'chats of this project run on several accounts now: ask', live, all }
  if (a0 !== undefined && (a1 === undefined || a0[1] > a1[1])) return { profile: a0[0], why: `most chats of this project (${a0[1]})`, live, all }
  return { profile: undefined, why: all.length > 0 ? 'a tie between accounts: ask' : 'no chat of this project yet: ask', live, all }
}

// The coordinator's list of work it handed out: which chat, where, what for, and what it last said. A file, so it
// outlives a /compact, a restart and the night.
type Task = { chat: string; profile: string; project: string; task: string; status: string; at: string; notes: string[] }
const tasksFile = (): string => join(base, 'coord', 'tasks.json')
const loadTasks = (): Task[] => asList(readJson(tasksFile())).filter(isRec).map((x): Task => ({ chat: str(x['chat']), profile: str(x['profile']), project: str(x['project']), task: str(x['task']), status: str(x['status']), at: str(x['at']), notes: strList(x['notes']) }))
function saveTasks(tasks: Task[]): void {
  mkdirSync(join(base, 'coord'), { recursive: true })
  const tmp = `${tasksFile()}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  writeFileSync(tmp, JSON.stringify(tasks, null, 1))
  renameSync(tmp, tasksFile())
}

// Finish reports, oldest first. Swept after 3 days (7 if never shown) with their markers; a chat's switch after 30 days untouched.
const shown = (id: string): boolean => existsSync(join(root, 'reports', 'seen', id))
function reports(): Report[] {
  const out: Report[] = []
  const d = sub('reports')
  const now = Date.now()
  for (const f of readdirSync(d)) {
    if (!f.endsWith('.json')) continue
    const r = toReport(readRec(join(d, f)))
    if (r === undefined) continue
    if (now - r.at > (shown(r.id) ? REPORT_TTL_MS : UNSEEN_REPORT_TTL_MS)) {
      for (const p of [f, join('seen', f.slice(0, -5)), join('announced', f.slice(0, -5))]) rmSync(join(d, p), { force: true })
      continue
    }
    out.push(r)
  }
  for (const f of readdirSync(sub(join('reports', 'on')))) {
    const p = join(d, 'on', f)
    let touched = now
    try { touched = statSync(p).mtimeMs } catch {
      // another `list` may have swept it already
    }
    if (now - touched > 30 * 24 * 3600e3) rmSync(p, { force: true })
  }
  return out.sort((a, b) => a.at - b.at)
}

// What names a chat in a file: its app id, session id or CLI id.
type Who = { host?: string | undefined; session?: string | undefined; cli?: string | undefined }
// Muted by the person: muted/<app id>. By the app id, not the session: one session cloned to two accounts is two chats, and
// muting the dead copy must not silence the live one. A chat with no app id (a bare CLI) by its session id.
const isMuted = (x: Who): boolean => {
  const k = some(x.host, x.session, x.cli)
  return k !== '' && existsSync(join(root, 'muted', safe(k)))
}
// He wrote in that chat after `at` (said.jsonl, the hook's record of his typing).
const typedSince = (session: string, at: number): boolean => readOr(join(root, 'said.jsonl')).split(/\r?\n/u).some((l) => {
  const s = parse(l)
  return isRec(s) && s['session'] === session && typeof s['at'] === 'number' && s['at'] > at
})
const squash = (s: string): string => s.toLowerCase().replace(/\s+/gu, ' ').trim()
// The session that runs a card's work: the app records the card's task id on a chat started from it (any account); or one made
// after the card under its exact title (started another way, by name).
const startedAs = (it: Item, byHost: ReadonlyMap<string, ChatRec>): ChatRec | undefined => [...byHost.values()].find((c) => c.host !== it.host &&
  ((has(it.taskId) && c.task === it.taskId) || (has(it.title) && c.created > it.at && squash(c.title) === squash(it.title))))
// The remote branch that already holds every commit a push box names, from the local remote-tracking refs (no fetch: a push from
// this machine updates them, and a stale ref only keeps the box). A branch the question names (local or remote) must hold it;
// one it names that the remote lacks keeps the box. Naming none, any remote branch counts.
function onRemote(it: Item): string | undefined {
  const ask = it.ask ?? ''
  const shas = ask.match(/\b[0-9a-f]{7,40}\b/gu)
  if (!/push|пуш/iu.test(ask) || shas === null || it.cwd === '' || !existsSync(it.cwd)) return undefined
  const git = (a: string[]): string[] | undefined => {
    try { return execFileSync('git', ['-C', it.cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 10e3, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).split(/\r?\n/u).filter((b) => b !== '' && !b.endsWith('/HEAD')) } catch { return undefined }
  }
  const remote = git(['branch', '-r', '--format=%(refname:short)']) ?? []
  const words = ask.split(/[\s«»"'`(),?:;]+/u)
  const short = (b: string): string => b.slice(b.indexOf('/') + 1)
  const names = new Set([...(git(['branch', '--format=%(refname:short)']) ?? []), ...remote.map(short)].filter((n) => words.includes(n)))
  const want = names.size > 0 ? remote.filter((b) => names.has(short(b))) : remote
  let hit: string | undefined
  for (const sha of shas) {
    hit = (git(['branch', '-r', '--contains', sha, '--format=%(refname:short)']) ?? []).find((b) => want.includes(b))
    if (hit === undefined) return undefined
  }
  return hit
}
// Why an answer to this item would not reach its chat, or why its work is done already, from what the disk and the app's records
// say now. A live dialog (the chat still waits in it; its answer returns into it, no new message) keeps only the muted and archived
// rules. A card has no age rule of its own: it leaves once a session runs it, he wrote in its chat after it, or it and its chat
// sat a day untouched (2026-11-18: cards started from another place, or done another way, were asked again 40-110 h later).
// `answering`: the card and new-turn rules are off, so an inbox answer to a card still goes back and its chat withdraws the card.
function stale(it: Item, byHost: ReadonlyMap<string, ChatRec>, answering = false): string | undefined {
  const card = it.kind === 'card' && !answering
  const live = it.kind === 'card' || (it.kind === 'ask' && it.found !== 'scan')
  const c = has(it.host) ? byHost.get(it.host) : undefined
  const run = card ? startedAs(it, byHost) : undefined
  return undeliverable(it, {
    muted: isMuted(it), archived: c?.archived === true, prompt: !live,
    started: run === undefined ? undefined : `${some(run.title, '(no title)')}, ${run.host} on ${run.profile}`,
    pushed: it.kind === 'choice' ? onRemote(it) : undefined,
    typedAfter: (!live || card) && typedSince(it.session, it.at),
    // its own turn's frames come before the box; 30 s of slack for the clocks. Never for his answer, nor for a question meant for his phone:
    // the new turn is a background task's notice or another chat's message (his own typing is `typedAfter`), and it answers nothing.
    // Five answers of his were dropped by it, 2026-12-23 to 12-28.
    later: !live && !answering && it.phone !== true && c !== undefined && c.frame > it.at + 30e3,
    idle: card && c !== undefined ? Date.now() - c.last : undefined,
  })
}
const hosts = (): Map<string, ChatRec> => new Map(chats().map((c): [string, ChatRec] => [c.host, c]))
// The chat's name as the app's sidebar shows it, not its first prompt: a chat started from another session opens with that
// session's brief ("Background (from the session that…"), so two started chats got one name (2026-11-13).
const named = <T extends { host?: string | undefined; session: string; chat: string }>(x: T, byHost: ReadonlyMap<string, ChatRec>): T => {
  const title = clean((has(x.host) ? byHost.get(x.host)?.title : undefined) ?? '')
  return title === '' ? x : { ...x, chat: `${title.length > 70 ? `${title.slice(0, 69)}…` : title} (${x.session.slice(0, 8)})` }
}
// The same, on disk too (the hook checks each question's tag against the item file). Only `chat` is written, onto the file as
// it is now: the hook's tick may have added the explanation since this item was read.
function rename(i: Item, byHost: ReadonlyMap<string, ChatRec>): Item {
  const n = named(i, byHost)
  const p = join(root, 'items', `${i.id}.json`)
  const cur = n.chat !== i.chat && /^[\w~-]+$/u.test(i.id) ? readRec(p) : undefined
  if (cur !== undefined) writeFileSync(p, JSON.stringify({ ...cur, chat: n.chat }))
  return n
}
// Markers of items swept long ago (announced/, skipped/ ... grew past the item count) and spent consent marks: 7 days.
function sweepOrphans(): void {
  const now = Date.now()
  for (const d of ['announced', 'skipped', 'skipped-seen', 'auto-seen', 'said-used', 'brief-sent']) {
    const p = join(root, d)
    for (const f of existsSync(p) ? readdirSync(p) : []) {
      if (existsSync(join(root, 'items', `${f}.json`))) continue
      try { if (now - statSync(join(p, f)).mtimeMs > 7 * 24 * 3600e3) rmSync(join(p, f), { force: true }) } catch {
        // swept by another run
      }
    }
  }
}

const project1 = (cwd: string): string => some(cwd.split(/[\\/]/u).filter(Boolean).pop(), '?')
// One line per chat, for the person: project, a link, what it does, whether it waits for him.
function boardLine(c: ChatRec, open: readonly Item[], reps: readonly Report[], account: string | undefined): string {
  const title = some(c.title, '(no title)').replace(/[[\]]/gu, '')
  const where = !has(c.acc) || !has(account) || c.acc === account ? `[${title}](#${c.host})` : `${title} (account ${c.profile}: inbox.mts open ${c.host})`
  const waits = open.filter((it) => it.session === c.cli || it.host === c.host)
  const last = reps.filter((r) => r.session === c.cli || r.host === c.host).at(-1)
  const doing = last === undefined ? `active ${Math.max(1, Math.round((Date.now() - c.last) / 60e3))} min ago` : some(last.recap, last.excerpt).replace(/\s+/gu, ' ').slice(0, 90)
  const first = waits[0]
  let q = ''
  if (first !== undefined) q = first.kind === 'ask' ? (first.questions?.[0]?.question ?? '') : first.kind === 'choice' ? (first.ask ?? '') : `card "${String(first.title)}"`
  return `${project1(c.cwd)} · ${where} — ${doing}${first === undefined ? '' : ` — WAITS FOR YOU: ${q.slice(0, 70)}`}${isMuted(c) ? ' — muted' : ''}`
}
// The inbox watches only the chats it started and the ones he named (follow, report on); the person is never asked which
// (owner, 2026-11-13). A chat he opened himself is his and is left alone (owner, 2026-11-18: «отдельно я работаю... он мне
// никак не должен мешать»): the 30-minute auto-follow is gone, and its `auto` marks count for nothing.
// Not: muted, archived, another inbox chat, a FINISHED one, a second copy of one session (cloned to another account).
// Another inbox chat (its title starts so), or one marked FINISHED (capitals only: "finished state bug" is work).
const notWatched = (title: string): boolean => /^[\s\p{P}]*(inbox|инбокс)(?!\p{L})/iu.test(title) || /\bFINISHED\b/u.test(title)
// Its switch in reports/on, by app id or session id ('' when none, or only an old `auto` one); the hook reads it the same way (inbox.ts `marked`).
const markOf = (c: Who): string => {
  for (const k of [c.host, c.cli ?? c.session]) {
    if (!has(k)) continue
    const p = join(root, 'reports', 'on', safe(k))
    if (!existsSync(p)) continue
    const m = some(readOr(p), 'on')
    if (!m.startsWith('auto')) return m
  }
  return ''
}
const notAsked = (id: string, why: string): boolean => create(join(sub('answers'), `${id}.json`), JSON.stringify({ id, at: Date.now(), by: 'chat', choice: why }))
// Open questions and unseen reports of chats it does not watch, left from before 1.19.71: closed and marked seen without a word
// when the inbox is switched on, so they never wake the inbox chat (the hook files nothing for such a chat any more).
function forgetUnwatched(): void {
  for (const i of items()) if (!answered(i.id) && i.session !== 'inboxcheck' && i.phone !== true && markOf(i) === '') notAsked(i.id, '[not asked: a chat the inbox does not watch]')
  for (const r of reports()) if (!shown(r.id) && markOf(r) === '') writeFileSync(join(sub(join('reports', 'seen')), r.id), '')
}
// What the inbox watches now: switched on, not muted, archived, FINISHED or an inbox, active in 3 h; one per session (its newest copy).
function watching(not: readonly string[] = []): ChatRec[] {
  const now = Date.now()
  const seen = new Set<string>()
  return chats().sort((a, b) => b.last - a.last).filter((c) => {
    if (c.archived || (c.cli !== undefined && not.includes(c.cli)) || isMuted(c) || notWatched(c.title)) return false
    if (markOf(c) === '' || now - c.last > LIVE_MS || (has(c.cli) && seen.has(c.cli))) return false
    if (has(c.cli)) seen.add(c.cli)
    return true
  })
}
function watchLine(w: readonly ChatRec[]): string {
  const p = [...new Set(w.map((c) => project1(c.cwd)))]
  return `watching ${w.length} chat${w.length === 1 ? '' : 's'}${p.length > 0 ? `: ${p.slice(0, 6).join(', ')}${p.length > 6 ? ` +${p.length - 6}` : ''}` : ''}`
}
// Questions the hook answered by the person's standing rule (auto.jsonl, one line per question) in the last 24 h, not shown yet.
type Auto = { id: string; chat: string; question: string; label: string; rule: string }
function autoAnswers(): Auto[] {
  const out: Auto[] = []
  const now = Date.now()
  for (const l of readOr(join(root, 'auto.jsonl')).split('\n')) {
    const e = parse(l)
    if (!isRec(e)) continue
    const id = e['id']
    if (typeof id === 'string' && id !== '' && now - Number(e['at']) < 24 * 3600e3 && !existsSync(join(root, 'auto-seen', id))) out.push({ id, chat: str(e['chat']), question: str(e['question']), label: str(e['label']), rule: str(e['rule']) })
  }
  return out
}

// ---- start: a new chat on another account, gated, consented, journaled ----
// Journal <root>/starts/<key>.json, key = sha1(profile|folder|name): queued -> cli-done -> imported -> done | failed. A start that
// finds its journal imported/done (updated in the last 24 h) only prints the host; cli-done skips the CLI turn. Consent: the words
// the person typed (<root>/said.jsonl, written by the hook), one typed prompt = one start. Gate: no Claude window of ours in front.
// Env for tests: INBOX_FG=claude|other|unknown (a comma list: the 1st, 2nd... read), INBOX_FREEMEM (bytes), INBOX_CLAUDE (the CLI).
const dispatchOff = (): boolean => existsSync(join(base, 'dispatch.off'))
const MIN_FREE = 2 * 1024 ** 3
const MODES = ['default', 'plan', 'auto']
// INBOX_START_WAIT_MIN: the selftest
const START_WAIT_MS = (Number(process.env['INBOX_START_WAIT_MIN']) || 10) * 60e3
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex')
type Journal = {
  key: string; profile: string; folder: string; name: string; said: string; saidId: string; standing?: string | undefined; relaunchOf?: string | undefined
  model: string; effort: string; mode: string; sid: string; state: string; at: string; updated: string; note: string
  attempts?: number | undefined; cliDone?: boolean | undefined; effortTodo?: string | undefined
  // The first message, kept until the chat is there (a queued start may be finished by another process), then the file it was posted as.
  brief?: string | undefined; from?: Mail['from'] | undefined; mail?: string | undefined
}
function toJournal(r: Rec | undefined): Journal | undefined {
  if (r === undefined) return undefined
  const { key, profile, folder, name, state } = r
  if (typeof key !== 'string' || typeof profile !== 'string' || typeof folder !== 'string' || typeof name !== 'string' || typeof state !== 'string') return undefined
  return {
    key, profile, folder, name, said: str(r['said']), saidId: str(r['saidId']), standing: opt(r['standing']), relaunchOf: opt(r['relaunchOf']),
    model: str(r['model']), effort: str(r['effort']), mode: str(r['mode']), sid: str(r['sid']), state, at: str(r['at']), updated: str(r['updated']), note: str(r['note']),
    attempts: typeof r['attempts'] === 'number' ? r['attempts'] : undefined, cliDone: r['cliDone'] === true ? true : undefined, effortTodo: opt(r['effortTodo']),
    brief: opt(r['brief']), from: toFrom(r['from']), mail: opt(r['mail']),
  }
}
const attemptsOf = (j: Journal): number => ((j.attempts ?? 0) > 0 ? (j.attempts ?? 1) : 1)
// A failed start is retried by --drain up to 3 attempts in all, 10 min apart; then it stays failed (status shows it).
const retryable = (j: Journal): boolean => j.state === 'queued' || j.state === 'cli-done' || (j.state === 'failed' && attemptsOf(j) < 3 && Date.now() - Date.parse(j.updated) > 10 * 60e3)
function journals(): Journal[] {
  try {
    return readdirSync(join(root, 'starts')).filter((f) => f.endsWith('.json')).flatMap((f): Journal[] => {
      const j = toJournal(readRec(join(root, 'starts', f)))
      return j === undefined ? [] : [j]
    })
  } catch { return [] }
}
function saveJournal(j: Journal): void {
  j.updated = new Date().toISOString()
  writeFileSync(join(sub('starts'), `${j.key}.json`), JSON.stringify(j, null, 1))
}
const ledgerFile = (): string => join(base, 'coord', 'dispatch.jsonl')
type Consent = { why?: string | undefined; id?: string | undefined; line?: string | undefined }
// The standing answer: {id, line} when `standing` is in a line of answers.md that is about a relaunch at a context mark (NNNK), and `old` is a live
// chat of this profile and folder that has not been relaunched yet (<root>/standing-used/<its app id>, one per old chat). Else {why}.
function standingConsent(standing: string, old: string, profile: string, folder: string, mark: boolean, key = ''): Consent {
  const q = squash(standing)
  const flat = (s: string): string => s.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()
  const line = q.length < 15 ? '' : readOr(join(base, 'answers.md')).split(/\r?\n/u).find((l) => /relaunch|перезапус/iu.test(l) && /\d{3}\s?[kк](?![a-zа-я])/iu.test(l) && squash(l).includes(q))
  if (!has(line)) return { why: 'no line of answers.md about a relaunch at a context mark (NNNK) contains those words (15+ characters): offer a card' }
  const chat = chats().find((c) => !c.archived && c.host === old)
  if (chat === undefined) return { why: `--relaunch-of ${old} is no live chat: offer a card` }
  if (chat.profile !== profile || flat(chat.cwd) !== flat(folder)) return { why: `${old} is in profile ${chat.profile}, folder ${chat.cwd}: a relaunch stays on its account and folder: offer a card` }
  const used = join(root, 'standing-used', sha1(old))
  if (mark) sub('standing-used')
  // A chain that ended failed (3 attempts) gives the relaunch back: 2 of 4 relaunches lost theirs that way (2026-11-19).
  const prev = readOr(used).split(' ')[1]
  const dead = has(prev) ? readRec(join(root, 'starts', `${prev}.json`)) : undefined
  if (dead?.['state'] === 'failed' && num(dead['attempts']) >= 3) rmSync(used, { force: true })
  if (mark ? !create(used, `${new Date().toISOString()} ${key}`) : existsSync(used)) return { why: `${old} was relaunched already (one standing start per chat): offer a card` }
  return { id: `standing|${old}`, line: line.trim() }
}
// {id} when the words are the person's own: a substring of a composer prompt of the last 24 h (15+ chars, 3+ words) that has
// not started a chat yet. The prompt is the unit, not the words: another cut of the same prompt is the same mark. Else {why}.
// `mark` false (a dry run) only looks.
// The prompt must ask for a start (a start verb) or name the chat: any sentence he typed is not consent (live 2026-11-12).
// The inbox SKILL's own start phrases count («подготовь X к деплою», «перезапусти чат»).
const START_VERB = /(?<![a-zа-яё])(запуст|запуск|перезапус|созда|начн|начин|откро|открой|заведи|подними|подготов|передай|поручи|стартан|нов(ый|ую|ого) (чат|сесси)|start|create|open|launch|relaunch|spin up|new (chat|session))/iu
function consent(said: string, mark: boolean, name = ''): Consent {
  const none = 'no matching words of the person in the last 24 h (15+ characters, 3+ words): offer a card'
  const q = squash(said)
  if (q.length < 15 || q.split(' ').length < 3) return { why: none }
  let reused = false
  let noVerb = false
  if (mark) sub('said-used')
  for (const l of readOr(join(root, 'said.jsonl')).split(/\r?\n/u)) {
    const e = parse(l)
    if (!isRec(e)) continue
    const at = typeof e['at'] === 'number' ? e['at'] : Date.parse(str(e['at']))
    const words = squash(str(e['text']))
    let id = ''
    // A message to the bot is itself an ask to act (owner, 2026-11-17: the inbox starts chats for his plain asks).
    if (Date.now() - at < 24 * 3600e3 && words.includes(q)) {
      if (e['via'] === 'telegram' || START_VERB.test(words) || (squash(name).length >= 5 && !q.includes(squash(name)) && words.includes(squash(name)))) id = `${String(e['at'])}|${String(e['session'])}`
      else noVerb = true
    }
    if (id === '') continue
    const used = join(root, 'said-used', sha1(id))
    if (mark ? create(used, new Date().toISOString()) : !existsSync(used)) return { id }
    reused = true
  }
  return { why: reused ? 'that typed prompt already started a chat (one prompt, one start): offer a card' : noVerb ? 'those are his words, but that prompt asks for no start (no start verb, no chat name): offer a card' : none }
}
// The window in front: 'other' = open; 'claude' = one of our app windows (--user-data-dir under the profiles folder); 'unknown' = the read failed.
const FG_PS = 'Add-Type \'using System;using System.Runtime.InteropServices;public class FG{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);}\'; $p=[uint32]0; [void][FG]::GetWindowThreadProcessId([FG]::GetForegroundWindow(),[ref]$p); $w=Get-CimInstance Win32_Process -Filter "ProcessId=$p"; $w.ExecutablePath+\'|\'+$w.CommandLine'
let fgCalls = 0
function gateVerdict(): string {
  // test override; a comma list answers the 1st, 2nd... call (the last repeats)
  const fg = env('INBOX_FG')
  if (fg !== '') {
    const seq = fg.split(',')
    return seq[Math.min(fgCalls++, seq.length - 1)] ?? fg
  }
  let out: string
  try { out = execFileSync('powershell', ['-NoProfile', '-Command', FG_PS], { encoding: 'utf8', windowsHide: true, timeout: 8e3, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return 'unknown' }
  const [exe = '', ...c] = out.split('|')
  if (exe === '') return 'unknown'
  if (!/^claude[^\\/]*\.exe$/iu.test(exe.split(/[\\/]/u).pop() ?? '')) return 'other'
  const m = /--user-data-dir=(?:"([^"]*)"|(\S+))/iu.exec(c.join('|'))
  const flat = (s: string): string => s.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()
  const udd = flat(m?.[1] ?? m?.[2] ?? '')
  const top = flat(profilesDir())
  return udd !== '' && (udd === top || udd.startsWith(`${top}/`)) ? 'claude' : 'other'
}
// One lock per profile, held from the gate check to the flip-back; stale after 5 min. The file holds a random token: after a
// takeover it is read back, and only the one whose token is in it goes on (two takeovers at once leave one winner).
function lockTake(profile: string): { f: string; token: string } | undefined {
  const f = join(sub('starts'), `${safe(profile)}.lock`)
  const token = randomUUID()
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(f, 'wx')
      writeSync(fd, `${token} ${process.pid} ${new Date().toISOString()}`)
      closeSync(fd)
      return readOr(f).startsWith(token) ? { f, token } : undefined
    } catch (e) { if (errCode(e) !== 'EEXIST') throw e }
    try {
      if (Date.now() - statSync(f).mtimeMs <= 5 * 60e3) return undefined
      const gone = `${f}.stale-${randomUUID()}`
      // one rename wins; a loser throws ENOENT
      renameSync(f, gone)
      rmSync(gone, { force: true })
    } catch {
      // busy: someone else is taking it over, or it is fresh
      return undefined
    }
  }
  return undefined
}
const nextLine = (host: string, profile: string): void => { say(`next: inbox.mts send ${host} <brief file> (SendMessage does not see it before its first prompt); that turn runs on ${profile}'s account`) }

// ---- the mailbox: a message into any chat (core.mts Mail; the chat's own hook enters it) ----
const toFrom = (x: unknown): Mail['from'] | undefined => (isRec(x) && typeof x['title'] === 'string' ? { title: x['title'], host: opt(x['host']), profile: opt(x['profile']) } : undefined)
const mailDir = (): string => join(base, 'mail')
const MAIL_KEEP_MS = 7 * 24 * 3600e3
function sender(): Mail['from'] {
  const host = env('CLAUDE_CODE_HOST_SESSION_ID')
  const c = host === '' ? undefined : chats().find((x) => x.host === host)
  return { title: some(c?.title, host, 'a chat without a name'), ...(host === '' ? {} : { host }), ...(c === undefined ? {} : { profile: c.profile }) }
}
/** Writes the letter and returns its path; its state lands beside it. */
function post(to: { host: string; session: string | undefined }, text: string, from: Mail['from'], more: Partial<Mail> = {}): string {
  const box = join(mailDir(), safe(to.host))
  mkdirSync(box, { recursive: true })
  const at = Date.now()
  const m: Mail = { id: `${at}-${randomUUID().slice(0, 8)}`, at, until: at + STALE_MS, host: to.host, session: to.session, from, text, ...more }
  const path = join(box, `${m.id}.json`)
  // renamed into place: the hook never reads half a letter
  writeFileSync(`${path}.tmp`, JSON.stringify(m))
  renameSync(`${path}.tmp`, path)
  return path
}
const mailState = (path: string): string => readOr(path.replace(/json$/u, 'state')).trim()
function sweepMail(): void {
  let boxes: string[] = []
  try { boxes = readdirSync(mailDir()) } catch { return }
  for (const b of boxes) for (const f of readdirSync(join(mailDir(), b))) {
    const p = join(mailDir(), b, f)
    if (Date.now() - (statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > MAIL_KEEP_MS) rmSync(p, { force: true })
  }
}
/** The chats a process holds now, by app id: Claude Code's own session records whose pid is alive. `spare`: parked until its first prompt. */
function liveHosts(): Map<string, { spare: boolean; started: number }> {
  const dir = join(configDir(), 'sessions')
  const out = new Map<string, { spare: boolean; started: number }>()
  let files: string[] = []
  try { files = readdirSync(dir) } catch { return out }
  for (const f of files) {
    if (!f.endsWith('.json')) continue
    const r = readRec(join(dir, f))
    const host = str(r?.['hostSessionId'])
    if (host === '') continue
    try { process.kill(num(r?.['pid']), 0) } catch (e) { if (errCode(e) !== 'EPERM') continue }
    out.set(host, { spare: r?.['spare'] === true, started: num(r?.['startedAt']) })
  }
  return out
}
/** That chat's running process reads its mailbox (the hook says so at its start and at a plugin reload). */
const readsMail = (host: string, live = liveHosts()): boolean => {
  const p = live.get(host)
  return p !== undefined && Number(readOr(join(base, 'mail-on', safe(host)))) >= p.started
}
// The chat that window shows (the app stamps lastFocusedAt), to send the window back to it after another was opened there.
function frontOf(profile: string): { host: string; url: string } | undefined {
  const front = chats().filter((c) => c.profile === profile).sort((x, y) => y.focused - x.focused)[0]
  return front !== undefined && front.focused > 0 ? { host: front.host, url: `claude://claude.ai/epitaxy/${front.host}` } : undefined
}
// A window is moved by the start's own rule: not while he has a Claude window in front, for 10 min at most.
const mayFlip = (since: number): boolean => gateVerdict() === 'other' || Date.now() - since >= START_WAIT_MS
/** Opens a chat in its window and sends the window back to the chat it showed once a process holds the new one (12 s at most). */
async function visit(prof: Prof, host: string): Promise<void> {
  const back = frontOf(prof.name)
  if (!launch(prof, `claude://claude.ai/epitaxy/${host}`)) return
  for (let i = 0; i < 24 && !liveHosts().has(host); i++) await sleep(500)
  await sleep(1e3)
  if (back !== undefined && back.host !== host) launch(prof, back.url)
}
/** Hands a letter for a parked chat to another chat of the same account: its hook passes it on with the app's own send_message. */
async function handOver(m: Mail, to: string, via: string): Promise<string> {
  const path = post({ host: via, session: undefined }, m.text, m.from, { forward: to, until: Date.now() + 20e3 })
  for (let i = 0; i < 60 && !/^(?:delivered|skipped)/u.test(mailState(path)); i++) await sleep(500)
  return mailState(path)
}
/** A letter for a parked chat, given to a running chat of its account that reads its mailbox (no other chat is opened for it). Returns why it did not go, if so. */
async function passOn(path: string, prof: Prof, host: string, tried: Set<string>, live: ReturnType<typeof liveHosts>): Promise<string | undefined> {
  const self = readOr(join(root, 'self')).trim()
  const via = chats().find((c) => c.profile === prof.name && c.host !== host && !tried.has(c.host) && readsMail(c.host, live) && c.cli !== self && !isMuted({ session: some(c.cli), host: c.host }))
  const m = readRec(path)
  if (via === undefined || !isMail(m)) return tried.size > 0 ? undefined : 'it was never prompted, and no running chat of its account reads the mailbox yet (one started or reloaded since plugin 1.20.217 does)'
  tried.add(via.host)
  const statePath = path.replace(/json$/u, 'state')
  writeFileSync(statePath, `taken ${Date.now()} by ${via.host}`)
  const got = await handOver(m, host, via.host)
  if (!got.startsWith('taken')) writeFileSync(statePath, got.startsWith('delivered') ? got : 'retry')
  return got === '' ? `${via.host} did not pick it up` : got
}
function whyWaiting(host: string): string {
  const live = liveHosts()
  if (!live.has(host)) return 'no process holds that chat; --open starts it'
  return readsMail(host, live) ? 'it is in a turn' : 'its plugin is older than the mailbox (/reload-plugins there; SendMessage works)'
}
/** Waits for the letter's state and says it. Exit: 0 delivered, 1 refused, 4 still waiting. */
async function awaitMail(path: string, host: string, waitMs: number, open = false): Promise<number> {
  const t0 = Date.now()
  const prof = profileOf(host)
  const tried = new Set<string>()
  let opened = false
  let looked = -Infinity
  let why: string | undefined
  for (;;) {
    const s = mailState(path)
    if (s.startsWith('delivered')) {
      say(`inbox: delivered to ${host} after ${Math.round((Date.now() - t0) / 1e3)} s`)
      return 0
    }
    if (s.startsWith('skipped')) {
      console.error(`inbox: not delivered to ${host}: ${s.slice(8)}`)
      return 1
    }
    if (Date.now() - t0 >= waitMs) break
    if (prof !== undefined && !s.startsWith('taken') && Date.now() - looked > 5e3) {
      looked = Date.now()
      const live = liveHosts()
      if (!live.has(host) && open && !opened && mayFlip(t0)) {
        opened = true
        await visit(prof, host)
      } else if (live.get(host)?.spare === true) why = (await passOn(path, prof, host, tried, live)) ?? why
    }
    await sleep(500)
  }
  if (mailState(path).startsWith('taken')) say(`inbox: ${host}: taken but not confirmed: look in that chat before sending it again`)
  else say(`inbox: not delivered yet to ${host}: ${why ?? whyWaiting(host)}. The message stays 12 h and goes in by itself; do not send it again`)
  return 4
}
function sendCmd(id: string | undefined, rest: readonly string[]): number | Promise<number> {
  let file: string | undefined
  let open = false
  let waitS = 90
  let bad = !has(id)
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? ''
    if (a === '--open') open = true
    else if (a === '--wait') {
      waitS = Number(rest[++i])
      if (!(waitS >= 0)) bad = true
    } else if (file === undefined && (a === '-' || !a.startsWith('--'))) file = a
    else bad = true
  }
  if (bad || id === undefined || (file !== undefined && file !== '-' && !existsSync(file))) {
    console.error('inbox: usage: send <app id | session id | title> [<file> | -] [--wait <seconds>] [--open]  (the text from an existing file, or stdin)')
    return 2
  }
  // The inbox chat writes into a chat only on his word (the hook holds SendMessage the same way; `heard` is his word of this turn).
  if (existsSync(join(base, 'inbox.on')) && readOr(join(root, 'self')).trim() === env('CLAUDE_CODE_SESSION_ID') && Date.now() - (Number(readOr(join(root, 'heard')).trim()) || 0) > 30 * 60e3) {
    console.error('inbox: this chat is the inbox: it writes into another chat only on the person\'s own command, and he has not given one in this turn')
    return 1
  }
  const all = chats().filter((c) => !c.archived)
  const q = id.toLowerCase()
  const by = [all.filter((c) => c.host === id || c.cli === id), all.filter((c) => c.title.toLowerCase() === q), all.filter((c) => c.title.toLowerCase().includes(q))].find((x) => x.length > 0) ?? []
  const [to] = by
  if (to === undefined || by.length > 1) {
    console.error(to === undefined ? `inbox: no chat matches ${id}` : `inbox: several chats match, name one by its app id:\n${by.map(chatLine).join('\n')}`)
    return 1
  }
  if (to.host === env('CLAUDE_CODE_HOST_SESSION_ID')) {
    console.error('inbox: that is this chat')
    return 1
  }
  if (isMuted({ session: some(to.cli), host: to.host })) {
    console.error(`inbox: the person muted ${to.host}: nothing goes into it`)
    return 1
  }
  const text = file === undefined || file === '-' ? stdin() : readFileSync(file, 'utf8').trim()
  if (text === '') {
    console.error('inbox: the message is empty')
    return 2
  }
  sweepMail()
  return awaitMail(post({ host: to.host, session: to.cli }, text, sender()), to.host, waitS * 1e3, open)
}

type StartArgs = { brief?: string | undefined; profile: string; folder: string; name: string; said?: string | undefined; standing?: string | undefined; relaunchOf?: string | undefined; model?: string | undefined; effort?: string | undefined; mode?: string | undefined }
// `stopped`: the start went past the gates (or hit a gate or RAM wait that holds for all): --drain stops there.
type Started = { code: number; stopped: boolean }
type Ledger = { at: string; verb: string; profile: string; folder: string; name: string; key: string; consent: string; relaunchOf: string; said: string; saidId: string; gate: string; freemem: number | string; result: string; ms: number }
async function startOne(a: StartArgs): Promise<Started> {
  const { profile, folder, name, model, effort, mode, relaunchOf } = a
  const said = a.said ?? ''
  const t0 = Date.now()
  const key = sha1(`${profile}|${folder}|${name}`)
  const dry = has(process.env['INBOX_DRY_OPEN'])
  let stopped = false
  // The ledger keeps the prompt's id and 60 characters of the words, not the words.
  const led: Ledger = { at: new Date().toISOString(), verb: 'start', profile, folder, name, key, consent: has(relaunchOf) ? 'standing' : 'said', relaunchOf: relaunchOf ?? '', said: said.slice(0, 60), saidId: '', gate: '', freemem: '', result: '', ms: 0 }
  const end = (code: number, result: string): Started => {
    led.result = result
    led.ms = Date.now() - t0
    if (!dry) {
      mkdirSync(join(base, 'coord'), { recursive: true })
      appendFileSync(ledgerFile(), `${JSON.stringify(led)}\n`)
      const rows = readOr(ledgerFile()).split(/\r?\n/u).filter(Boolean)
      if (rows.length > 2500) writeFileSync(ledgerFile(), `${rows.slice(-2000).join('\n')}\n`)
    }
    return { code, stopped }
  }
  if (dispatchOff()) {
    console.error('inbox: dispatch is off: offer a card')
    return end(2, 'refused: dispatch.off')
  }
  const prof: Prof = { name: profile, dir: join(profilesDir(), profile) }
  let prior = toJournal(readRec(join(root, 'starts', `${key}.json`)))
  if (prior !== undefined && (prior.state === 'imported' || prior.state === 'done')) {
    if (Date.now() - Date.parse(prior.updated) < 24 * 3600e3) {
      say(`inbox: already started local_${prior.sid} in profile ${profile}, folder ${folder} (${prior.state})`)
      if (prior.mail === undefined) nextLine(`local_${prior.sid}`, profile)
      else say(`inbox: its first message was sent already (${some(mailState(prior.mail), 'waiting')})`)
      return end(0, `already ${prior.state}`)
    }
    // a day later the same name is a new start
    prior = undefined
  }
  let j: Journal
  if (prior === undefined) {
    const c = has(relaunchOf) ? standingConsent(a.standing ?? '', relaunchOf, profile, folder, !dry, key) : consent(said, !dry, name)
    if (has(c.why)) {
      console.error(`inbox: ${c.why}`)
      return end(2, 'refused: consent')
    }
    led.saidId = c.id ?? ''
    led.said = (c.line ?? said).slice(0, 60)
    j = { key, profile, folder, name, said: led.said, saidId: c.id ?? '', ...(has(relaunchOf) ? { standing: led.said, relaunchOf } : {}), model: model ?? '', effort: effort ?? '', mode: mode ?? '', sid: randomUUID(), state: 'queued', at: new Date().toISOString(), updated: '', note: '', ...(has(a.brief) ? { brief: a.brief, from: sender() } : {}) }
    if (!dry) saveJournal(j)
  } else {
    j = prior
    if (j.mode !== '' && !MODES.includes(j.mode)) {
      console.error(`inbox: the journal of "${name}" has mode ${j.mode}: only ${MODES.join(', ')}`)
      if (!dry) {
        // no retry can fix it: out of attempts, so it blocks nobody
        j.state = 'failed'
        j.attempts = 3
        j.note = `mode ${j.mode} is not allowed`
        saveJournal(j)
      }
      return end(2, 'refused: mode')
    }
    if ((model ?? '') !== j.model || (effort ?? '') !== j.effort || (mode ?? '') !== j.mode) {
      console.error(`inbox: "${name}" is already ${j.state} with model "${j.model}", effort "${j.effort}", mode "${j.mode}"; the flags passed now differ: repeat it as it was, or use another name`)
      return end(2, 'refused: flags differ')
    }
    led.said = j.said
    led.saidId = j.saidId
  }
  const urlOf = (): string => `claude://resume?session=${j.sid}`
  // `-p`, not `--bg`: the start is a chat in that account's app window, made from a one-word turn that has ended; `--bg` picks its own id and keeps a process the app would write beside.
  const cliArgv = (): [string, ...string[]] => [bundledCli(prof), '-p', 'Reply with the single word READY.', '--session-id', j.sid, '-n', name, ...(j.model === '' ? [] : ['--model', j.model]), ...(j.effort === '' ? [] : ['--effort', j.effort]), ...(j.mode === '' ? [] : ['--permission-mode', j.mode])]
  // Opened again after the import, so the window flips to the new chat and straight back. Read after the CLI turn (up to
  // 180 s): the person may have switched chats meanwhile.
  const backOf = (): { host: string; url: string } | undefined => frontOf(profile)
  let argv = linkArgv(prof, urlOf())
  if (dry) {
    // writes nothing: no journal, no mark, no ledger row
    if (argv === undefined) {
      say(`would open the ${profile} window first (it is closed)`)
      return { code: 0, stopped }
    }
    say(`cd ${folder}`)
    say(cliArgv().join(' '))
    say(argv.join(' '))
    const b = backOf()
    if (b !== undefined) say(`back: ${b.url}`)
    return { code: 0, stopped }
  }
  const queue = (why: string): Started => {
    j.note = why
    if (j.state !== 'cli-done') j.state = j.cliDone === true ? 'cli-done' : 'queued'
    saveJournal(j)
    say(`inbox: queued: ${why}`)
    return end(4, `queued: ${why}`)
  }
  const lock = lockTake(profile)
  if (lock === undefined) return queue(`another start of ${profile} is running`)
  try {
    const host = (): string => `local_${j.sid}`
    const doneLine = (flip: string): void => {
      say(`inbox: started ${host()} in profile ${profile}, folder ${folder}${flip}`)
      // The app keeps the CLI turn's model but writes no effort [M71]; set_session_effort applies from the next turn. Only on
      // the account of the chat running this (a relaunch always is): another account's chat answers "not found" by app id
      // [M70]. Kept in the journal too: a start the hook's timer drained prints to nobody, `starts` shows it again.
      const mine = profileOf(env('CLAUDE_CODE_HOST_SESSION_ID'))?.name
      if (j.effort !== '' && (has(relaunchOf) || mine === profile)) {
        j.effortTodo = `mcp__ccd_session_mgmt__set_session_effort ${host()} ${j.effort}`
        saveJournal(j)
        say(`next: ${j.effortTodo} (before the brief; denied once by auto mode: send it again)`)
      }
      if (!has(j.brief)) {
        nextLine(host(), profile)
        return
      }
      j.mail = post({ host: host(), session: j.sid }, j.brief, j.from ?? sender())
      delete j.brief
      saveJournal(j)
    }
    const imported = (): void => {
      j.state = 'imported'
      saveJournal(j)
      // its finish reports come
      writeFileSync(join(sub(join('reports', 'on')), host()), `started ${new Date().toISOString()}`)
    }
    // A retry whose link already took effect (the import was only slow): done, and no link fired again.
    if ((j.state === 'cli-done' || j.cliDone === true) && profileOf(host())?.name === profile) {
      imported()
      j.state = 'done'
      j.note = 'imported meanwhile; no flip-back'
      saveJournal(j)
      doneLine('; no flip-back (imported meanwhile)')
      return end(0, 'done: imported meanwhile')
    }
    const free = process.env['INBOX_FREEMEM'] === undefined ? freemem() : Number(process.env['INBOX_FREEMEM'])
    led.freemem = free
    if (free < MIN_FREE) {
      stopped = true
      return queue(`only ${Math.round(free / 2 ** 20)} MiB of RAM free (floor ${MIN_FREE / 2 ** 20})`)
    }
    const closed = (g: string): string => `a Claude window is in front; it starts when none is, or in ${START_WAIT_MS / 60e3} min at the latest${g === 'unknown' ? ' (the foreground window could not be read)' : ''}`
    // He works in a Claude window most of the day, so a start waited hours (2026-11-17); after the wait the 2 s flip is the lesser harm.
    const due = Date.now() - (Date.parse(j.at) || Date.now()) >= START_WAIT_MS
    led.gate = gateVerdict()
    if (led.gate !== 'other' && !due) {
      stopped = true
      return queue(closed(led.gate))
    }
    if (argv === undefined && await openWindow(prof)) {
      argv = linkArgv(prof, urlOf())
      say(`inbox: opened the ${profile} window (it was closed)`)
    }
    if (argv === undefined) {
      j.state = 'failed'
      j.attempts = (j.attempts ?? 0) + 1
      j.note = noWindow(prof)
      saveJournal(j)
      console.error(j.note)
      return end(1, 'failed: no window')
    }
    // from here the start works (CLI turn or import)
    stopped = true
    if (j.state !== 'cli-done' && j.cliDone !== true) {
      // a failed turn may have left its id used: a new one each try
      j.sid = randomUUID()
      j.state = 'queued'
      saveJournal(j)
      const [cliExe, ...cliArgs] = cliArgv()
      // Any account can make the one-word turn: from the brief on the chat runs on the account of the window that imports it [M70].
      const turn = await cliOnAccounts(cliExe, cliArgs, { cwd: folder, timeoutMs: 180e3 })
      const r = turn.result
      if (turn.kind === 'all-limited' || r === undefined || r.failed || r.timedOut || r.code !== 0) {
        const why = turn.kind === 'all-limited' ? `every account is at its limit or signed out (the first free: ${turn.name} at ${new Date(turn.until).toISOString()})` : r === undefined ? 'no account was tried' : r.failed ? 'it did not start' : r.timedOut ? 'timed out after 180 s' : (r.stderr.trim().split('\n')[0] ?? '') || `exit ${String(r.code)}`
        j.state = 'failed'
        j.attempts = (j.attempts ?? 0) + 1
        j.note = `the CLI turn failed: ${why}`
        saveJournal(j)
        console.error(`inbox: ${j.note}`)
        return end(1, 'failed: cli')
      }
      j.state = 'cli-done'
      j.cliDone = true
      j.note = ''
      saveJournal(j)
    }
    const back = backOf()
    const g2 = gateVerdict()
    if (g2 !== 'other' && !due) {
      led.gate += `,${g2}`
      return queue(closed(g2))
    }
    launch(prof, urlOf())
    // INBOX_IMPORT_WAIT (ms): the selftest
    const polls = Math.ceil((Number(process.env['INBOX_IMPORT_WAIT']) || 30e3) / 500)
    for (let i = 0; i < polls && profileOf(host())?.name !== profile; i++) await sleep(500)
    if (profileOf(host())?.name !== profile) {
      // An attempt, like a failed CLI turn: the same 3 tries 10 min apart; a retry first looks whether it was imported after all.
      j.state = 'failed'
      j.cliDone = true
      j.attempts = (j.attempts ?? 0) + 1
      j.note = 'not imported in 30 s'
      saveJournal(j)
      console.error(`inbox: ${profile} did not import ${j.sid} within 30 s (is that account's window running?)`)
      return end(1, 'failed: import')
    }
    imported()
    // the flip-back always runs: it restores the chat that window showed (measured 2 s [M71])
    let flip = ''
    if (back !== undefined) {
      launch(prof, back.url)
      flip = `; window sent back to ${back.host}`
    }
    j.state = 'done'
    j.note = ''
    saveJournal(j)
    doneLine(flip)
    return end(0, 'done')
  } finally { if (readOr(lock.f).startsWith(lock.token)) rmSync(lock.f, { force: true }) }
}

const START_FLAGS = ['--brief', '--said', '--standing', '--relaunch-of', '--model', '--effort', '--mode']
async function startCmd(id: string | undefined, rest: readonly string[]): Promise<number> {
  if (dispatchOff()) {
    console.error('inbox: dispatch is off: offer a card')
    return 2
  }
  if (id === '--drain') {
    // Oldest first, up to the first start that gets past the gates: a run does one CLI turn at most, under the hook's time limit (180 s).
    const todo = journals().filter(retryable).sort((x, y) => (Date.parse(x.at) || 0) - (Date.parse(y.at) || 0))
    say(`inbox: ${todo.length} queued start${todo.length === 1 ? '' : 's'}${todo.length > 1 ? '; oldest first, this run stops after the first that gets past the gates' : ''}`)
    let code = 0
    // One that fails for its own reason (no window of its profile, a bad mode) is marked failed and the next is tried: it blocks nobody.
    for (const j of todo) {
      const r = await startOne(j)
      code = r.code
      if (r.stopped) break
    }
    return code
  }
  const [folder, ...args] = rest
  const words: string[] = []
  const o: Record<string, string> = {}
  for (let i = 0; i < args.length; i++) {
    const flag = args[i] ?? ''
    const value = args[i + 1]
    // accepted, ignored: the gate replaced it
    if (flag === '--switches-window') continue
    if (START_FLAGS.includes(flag) && value !== undefined) {
      o[flag.slice(2)] = value
      i++
    } else words.push(flag)
  }
  const name = words.join(' ').trim()
  const said = has(o['said'])
  const standing = has(o['standing'])
  const relaunch = has(o['relaunch-of'])
  if (!has(id) || !existsSync(join(profilesDir(), id, 'claude-code-sessions')) || !has(folder) || !existsSync(folder) || name === '' || !(said || (standing && relaunch)) || (said && (standing || relaunch)) || standing !== relaunch) {
    console.error('inbox: usage: start <profile> <folder> <chat name> --said "<his words>" | --standing "<words of answers.md>" --relaunch-of <app id> [--model m] [--effort e] [--mode default|plan|auto] [--brief <file>]  |  start --drain  (a profile under Claude-Profiles, an existing folder)')
    return 2
  }
  let model = o['model']
  let effort = o['effort']
  const mode = o['mode']
  if (has(mode) && !MODES.includes(mode)) {
    console.error(`inbox: --mode ${mode} refused: only ${MODES.join(', ')}`)
    return 2
  }
  const relaunchOf = o['relaunch-of']
  if (has(relaunchOf)) {
    // A relaunch continues the same work: the old chat's own model and effort, never a default or a cheaper pick (owner, 2026-11-20).
    const rec = profileOf(relaunchOf)?.rec
    const old = rec === undefined ? undefined : readRec(rec)
    const oldModel = str(old?.['model'])
    if (oldModel !== '') {
      if (has(model) && model !== oldModel) say(`inbox: --model ${model} ignored: a relaunch keeps ${oldModel}`)
      model = oldModel
    }
    const oldEffort = str(old?.['effort'])
    if (oldEffort !== '') effort = oldEffort
  }
  const file = o['brief']
  const brief = file === undefined ? undefined : readOr(file).trim()
  if (brief === '') {
    console.error(`inbox: --brief ${file ?? ''}: no such file, or it is empty`)
    return 2
  }
  const ask: StartArgs = { profile: id, folder, name, said: o['said'], standing: o['standing'], relaunchOf, model, effort, mode, brief }
  let { code } = await startOne(ask)
  if (brief === undefined) return code
  // One command from start to work: only a running inbox chat finishes a queued start, and there may be none.
  for (const t0 = Date.now(); code === 4 && Date.now() - t0 < START_WAIT_MS + 120e3; { code } = await startOne(ask)) await sleep(20e3)
  const j = toJournal(readRec(join(root, 'starts', `${sha1(`${id}|${folder}|${name}`)}.json`)))
  return code === 0 && j?.mail !== undefined ? awaitMail(j.mail, `local_${j.sid}`, 90e3) : code
}

// ---- job: long work he asked for from the phone ----
// The phone's inbox turn must answer within a minute or two, and a chat in the app window needs the inbox chat to start it
// and send it the brief. So a task from Telegram (a video, code, research) runs as a built-in background session
// (`claude --bg`) in the project folder: it outlives the turn, and its final message goes to his Telegram. Consent as for `start`.
const JOB_FLAGS = ['--said', '--model', '--effort']
function jobCmd(argv: readonly string[]): number {
  const o: Record<string, string> = {}
  const words: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i] ?? ''
    const value = argv[i + 1]
    if (JOB_FLAGS.includes(flag) && value !== undefined) {
      o[flag.slice(2)] = value
      i++
    } else words.push(flag)
  }
  const [folder, ...nameW] = words
  const name = nameW.join(' ').trim()
  const said = o['said']
  if (!has(folder) || !existsSync(folder) || name === '' || !has(said)) {
    console.error('inbox: usage: job <folder> <name> --said "<his words>" [--model m] [--effort e]')
    return 2
  }
  if (dispatchOff()) {
    console.error('inbox: dispatch is off')
    return 2
  }
  const c = consent(said, true, name)
  if (!has(c.id)) {
    console.error(`inbox: ${c.why ?? ''}`)
    return 2
  }
  const id = `${Date.now()}-${randomUUID().slice(0, 8)}`
  writeFileSync(join(sub('jobs'), `${id}.json`), JSON.stringify({ id, folder, name, said, model: some(o['model'], 'sonnet'), effort: o['effort'], state: 'running', at: new Date().toISOString() }, null, 1))
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'job-run', id], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  say(`inbox: job ${id} started in ${folder} as a background session (\`claude agents\` lists it); its result goes to his Telegram by itself`)
  return 0
}
const escHtml = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
// A finished job becomes a chat in the app's sidebar (owner, 2026-11-18: "Да, открывать"), only once its session is stopped:
// two writers on one session would break it. The window shows it for a moment, then goes back to the chat it showed.
function openInApp(profName: string, sid: string): true | string {
  const prof: Prof = { name: profName, dir: join(profilesDir(), profName) }
  const back = chats().filter((c) => c.profile === profName).sort((x, y) => y.focused - x.focused)[0]
  if (!launch(prof, `claude://resume?session=${sid}`)) return 'no window'
  for (let i = 0; i < 60 && profileOf(`local_${sid}`)?.name !== profName; i++) sleepSync(500)
  if (back !== undefined && back.focused > 0) launch(prof, `claude://claude.ai/epitaxy/${back.host}`)
  return profileOf(`local_${sid}`)?.name === profName || 'not imported in 30 s'
}
// His phone gets only the job's last message: a follow-up asked for by turn-end.ts would replace the answer itself.
const ANSWER_ONCE = '{"env":{"MAKARASTY_TURN_END":"off"}}'
function jobRun(id: string): number {
  const f = join(root, 'jobs', `${id}.json`)
  const j = readRec(f)
  if (j === undefined || j['state'] !== 'running') return 1
  const prof = mainProf()
  const said = str(j['said'])
  const folder = str(j['folder'])
  const effort = str(j['effort'])
  // The CLI takes an argument that starts with "-" for an option ("error: unknown option"), and a message can be a list.
  const prompt = `${said.startsWith('-') ? ' ' : ''}${said}\n\n(These are the person's own words, sent from Telegram; he is on the phone, not at this screen. Do it here. ` +
    `Ask no AskUserQuestion. Files, pictures, video, voice: \`node "${notifyJs}" file <path> [--caption "..."]\`. Your final message ` +
    'goes to his Telegram as is: his language, short, what was made and where.)'
  // A built-in background session (owner, 2026-11-18: «на встроенное»): `claude agents` lists it, `claude attach <id>` opens it in
  // a terminal. `--bg` picks its own session id (it ignores --session-id), so the id is read from its `backgrounded · <id>` line.
  const exe = mainCli()
  // a .mjs: the selftest's fake CLI
  const [bin = exe, ...pre] = /\.m[jt]s$/u.test(exe) ? [process.execPath, exe] : [exe]
  const cli = (a: string[]): string => spawnSync(bin, [...pre, ...a], { cwd: folder, encoding: 'utf8', timeout: 60e3, windowsHide: true }).stdout
  const bg = /backgrounded\W+([0-9a-f]{8})\b/u.exec(cli(['--bg', '--name', str(j['name']), '--model', str(j['model']), ...(effort === '' ? [] : ['--effort', effort]), '--permission-mode', 'auto', '--settings', ANSWER_ONCE, prompt]))?.[1]
  let row: Rec | undefined
  // The 3 h cap as before: its state from the built-in list until the turn is done, then `claude stop` ends the idle process.
  if (bg !== undefined) {
    for (const end = Date.now() + 3 * 3600e3; Date.now() < end;) {
      row = asList(parse(cli(['agents', '--json', '--all']))).filter(isRec).find((r) => r['id'] === bg) ?? row
      // waiting: it asks despite the brief; he answers in the app
      if ((has(opt(row?.['state'])) && row?.['state'] !== 'working') || row?.['status'] === 'waiting') break
      sleepSync(Number(process.env['INBOX_JOB_POLL_MS']) || 30e3)
    }
    cli(['stop', bg])
  }
  const sessionId = opt(row?.['sessionId'])
  const sid = has(sessionId) ? sessionId : str(j['sid'])
  // Its final message: the last assistant text of its transcript (`claude logs` is the terminal screen, escape codes and all).
  const projects = join(dirname(base), 'projects')
  let out = ''
  try {
    for (const d of readdirSync(projects)) {
      const p = join(projects, d, `${sid}.jsonl`)
      if (!existsSync(p)) continue
      for (const l of tailLines(p)) {
        const e = parse(l)
        const x = isRec(e) && e['type'] === 'assistant' && e['isSidechain'] !== true ? textOf(asRec(e['message'])['content']) : ''
        if (x !== '') out = x
      }
    }
  } catch {
    // no transcript tree
  }
  // The states are working, blocked, done, failed and stopped (code.claude.com/docs/en/agent-view, 2026-12-22); a failed or stopped
  // job left a half-way message, not a result.
  const ok = row !== undefined && !/^(?:failed|stopped)$/u.test(str(row['state'])) && (row['state'] !== 'working' || row['status'] === 'waiting') && out.trim() !== ''
  const opened = prof !== undefined && bg !== undefined ? openInApp(prof, sid) === true : false
  const head = `<b>${escHtml(str(j['name']))}</b>\n`
  const tail = opened ? `\n${note(t(lang(), 'jobOpened'))}` : ''
  try { execFileSync(process.execPath, [notifyJs, 'send', '--html'], { input: head + (ok ? mdToTg(out) : note(t(lang(), 'jobFailed'))) + tail, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 30000 }) } catch {
    // the result stays in the job's session
  }
  writeFileSync(f, JSON.stringify({ ...j, ...(has(sessionId) ? { sid } : {}), bg, state: ok ? 'done' : 'failed', ended: new Date().toISOString(), opened }, null, 1))
  return ok ? 0 : 1
}

// ---- scan: questions that wait in chats which filed no item ----
// Run when a chat becomes the inbox (list's first mark, or --take) and by `inbox.mts scan`. Every account's transcripts sit in the
// one shared <config>/projects tree. For each chat of the registry active in the last 24 h (not archived, not the inbox chat, not a
// hold chat) the tail of its transcript is read (never the whole file): the last AskUserQuestion with no tool_result after it, or
// the last wrap_up with an `ask` and no real user prompt after it, becomes an item through the normal path (found: 'scan').
function tailLines(path: string, n = 400, maxBytes = 2 * 1024 * 1024): string[] {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    const len = Math.min(size, maxBytes)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    const lines = buf.toString('utf8').split('\n')
    // the first line is cut
    if (size > len) lines.shift()
    return lines.filter(Boolean).slice(-n)
  } finally { closeSync(fd) }
}
const textOf = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? asList(c).filter((b) => isRec(b) && b['type'] === 'text').map((b) => str(asRec(b)['text'])).join('\n') : '')
// As the hook: a hold chat's list starts with `collecting` and was touched in the last day.
function holding(cli: string): boolean {
  for (const f of [join(base, 'hold', safe(cli), 'index.md'), join(base, 'hold', `${safe(cli)}.md`)]) {
    const text = readOr(f)
    if (text === '') continue
    if (!/^\s*collecting\b/u.test(text)) return false
    try { return Date.now() - statSync(f).mtimeMs < 86400e3 } catch { return true }
  }
  return false
}
function undelivered(cli: string): boolean {
  try {
    return readdirSync(join(root, 'items')).some((f) => {
      if (!f.endsWith('.json') || !f.startsWith(`${safe(cli)}~`)) return false
      const it = readRec(join(root, 'items', f))
      return it?.['kind'] === 'choice' && readRec(join(root, 'answers', f))?.['by'] === 'inbox' && !existsSync(join(root, 'delivered', str(it['id'])))
    })
  } catch { return false }
}
// Live sessions of every account (all share one config dir) from the built-in list: session id -> busy | idle | waiting. Empty
// when it cannot be read. INBOX_AGENTS (its JSON) stands in for it in tests.
function liveStatus(): Map<string, string> {
  const out = new Map<string, string>()
  const text = process.env['INBOX_AGENTS'] ?? spawnSync(mainCli(), ['agents', '--json'], { encoding: 'utf8', timeout: 20e3, windowsHide: true }).stdout
  for (const r of asList(parse(text)).filter(isRec)) {
    const sessionId = r['sessionId']
    const status = r['status']
    if (has(opt(sessionId)) && has(opt(status))) out.set(str(sessionId), str(status))
  }
  return out
}
// The session ids of every transcript under <config>/projects, with the file's path.
function transcripts(): Map<string, string> | undefined {
  const projects = join(dirname(base), 'projects')
  const where = new Map<string, string>()
  let dirs: string[]
  try { dirs = readdirSync(projects) } catch { return undefined }
  for (const d of dirs) {
    let files: string[] = []
    try { files = readdirSync(join(projects, d)) } catch {
      // not a folder
    }
    for (const f of files) if (f.endsWith('.jsonl')) where.set(f.slice(0, -6), join(projects, d, f))
  }
  return where
}
type Msg = { role: string; text: string }
type Waiting = { tool: Rec; at: number; ctx: Msg[] }
const isWaitTool = (b: Rec): boolean => b['type'] === 'tool_use' && (b['name'] === 'AskUserQuestion' || (b['name'] === 'mcp__ccd_turn__wrap_up' && str(asRec(b['input'])['ask']).trim() !== ''))
// The last question a transcript tail leaves open: the last AskUserQuestion or wrap_up with an `ask`, unless a real prompt came after it.
function lastWaiting(lines: readonly string[], lastActive: number): { wait: Waiting | undefined; results: Set<string>; msgs: Msg[] } {
  const results = new Set<string>()
  const msgs: Msg[] = []
  let wait: Waiting | undefined
  for (const l of lines) {
    const e = parse(l)
    // a subagent's turn is not the chat's
    if (!isRec(e) || e['isSidechain'] === true) continue
    const content = asRec(e['message'])['content']
    const blocks = Array.isArray(content) ? asList(content) : []
    if (e['type'] === 'user') {
      for (const b of blocks) if (isRec(b) && b['type'] === 'tool_result') results.add(str(b['tool_use_id']))
      if (e['isMeta'] === true || (Array.isArray(content) && blocks.every((b) => isRec(b) && b['type'] === 'tool_result'))) continue
      // a real prompt after the question: the chat went on
      wait = undefined
      const text = textOf(content)
      if (text !== '') msgs.push({ role: 'user', text })
    } else if (e['type'] === 'assistant' && Array.isArray(content)) {
      const text = textOf(content)
      if (text !== '') msgs.push({ role: 'assistant', text })
      for (const b of blocks.filter(isRec)) if (isWaitTool(b)) wait = { tool: b, at: Date.parse(str(e['timestamp'])) || lastActive, ctx: msgs.slice(-6) }
    }
  }
  return { wait, results, msgs }
}
function scan(selves: readonly string[]): string[] {
  const filed: string[] = []
  // read once, only when an open dialog is found (the call costs ~0.2 s)
  let live: Map<string, string> | undefined
  const where = transcripts()
  if (where === undefined) return filed
  for (const c of chats()) {
    const cli = c.cli
    if (c.archived || !has(cli) || selves.includes(cli) || Date.now() - c.last > 24 * 3600e3) continue
    const path = where.get(cli)
    // only the chats it watches: one he opened himself is his
    if (path === undefined || holding(cli) || isMuted(c) || markOf(c) === '') continue
    let lines: string[]
    try { lines = tailLines(path) } catch { continue }
    const { wait, results, msgs } = lastWaiting(lines, c.last)
    if (wait === undefined) continue
    const toolName = str(wait.tool['name'])
    const toolId = str(wait.tool['id'])
    const input = asRec(wait.tool['input'])
    if (toolName === 'AskUserQuestion' && results.has(toolId)) continue
    // a day-old question in a chat touched today: it would be swept as expired and filed again
    if (Date.now() - wait.at > 24 * 3600e3) continue
    const id = itemId(cli, toolId)
    if (existsSync(join(root, 'items', `${id}.json`)) || existsSync(join(root, 'answers', `${id}.json`))) continue
    // Its process runs and the built-in list says it waits for nothing: that dialog is gone (the chat was restarted or moved on).
    if (toolName === 'AskUserQuestion') {
      live ??= liveStatus()
      if (live.has(cli) && live.get(cli) !== 'waiting') continue
    }
    // As the hook's re-ask rule: a box of this chat that the inbox answered and the chat has not taken yet means the chat is about to get
    // that answer as a prompt; its newer wrap_up is not a new question.
    if (toolName !== 'AskUserQuestion' && undelivered(cli)) continue
    const title = clean(some(c.title, msgs.find((m) => m.role === 'user')?.text))
    const head = { id, at: wait.at, session: cli, cwd: c.cwd, chat: `${title.length > 70 ? `${title.slice(0, 69)}…` : title} (${cli.slice(0, 8)})`, host: c.host, account: c.acc, profile: c.profile, context: contextOf(wait.ctx), found: 'scan' }
    let item: Rec
    let first: string
    if (toolName === 'AskUserQuestion') {
      const questions = input['questions']
      if (!Array.isArray(questions) || questions.length === 0) continue
      item = { ...head, kind: 'ask', questions }
      first = questionsOf(questions)?.[0]?.question ?? ''
    } else {
      const ask = String(input['ask'])
      item = { ...head, kind: 'choice', ask, recap: input['recap'], actions: asList(input['actions']).map((x) => asRec(x)['label'] ?? asRec(x)['action'] ?? '').filter((x) => typeof x === 'string' && x !== '') }
      first = ask
    }
    if (create(join(sub('items'), `${id}.json`), JSON.stringify(item))) {
      filed.push(id)
      say(`inbox: found a waiting question in ${c.profile} / ${project1(c.cwd)}: ${first.slice(0, 80)} (${id})`)
    }
  }
  return filed
}

// The chats the last power-off cut mid-work, from their transcripts: last seen in the 24 h before boot, and either
// mid-turn (the last answer did not end the turn), or ended a turn while background agents or commands it started had
// not reported. Lists only; the resume is the person's word (owner, 2026-11-19: "не автоматически", a limit may be why).
const blockText = (b: unknown): string => {
  const r = asRec(b)
  const inner = r['content']
  if (typeof inner === 'string') return inner
  return Array.isArray(inner) ? asList(inner).map((x) => str(asRec(x)['text'])).join('') : str(r['text'])
}
function interrupted(selves: readonly string[], boot = Number(process.env['INBOX_BOOT']) || Date.now() - uptime() * 1e3): (ChatRec & { why: string })[] {
  const out: (ChatRec & { why: string })[] = []
  const where = transcripts()
  if (where === undefined) return out
  for (const c of chats()) {
    if (c.archived || !has(c.cli) || selves.includes(c.cli) || boot - c.last > 24 * 3600e3) continue
    const path = where.get(c.cli)
    if (path === undefined) continue
    let lines: string[]
    try { lines = tailLines(path, 6000, 8 * 1024 * 1024) } catch { continue }
    const started = new Set<string>()
    const ended = new Set<string>()
    let open = false
    let limit = false
    let at = 0
    for (const l of lines) {
      const e = parse(l)
      if (!isRec(e) || e['isSidechain'] === true) continue
      at = Date.parse(str(e['timestamp'])) || at
      const message = asRec(e['message'])
      const content = message['content']
      const text = typeof content === 'string' ? content : Array.isArray(content) ? asList(content).map(blockText).join('\n') : ''
      // Ids from the tool's own result, not the message text: in a Code Mode chat that text is empty (2026-12-29: three cut chats were missed).
      const result = asRec(e['toolUseResult'])
      const id = str(result['backgroundTaskId']) || (result['status'] === 'async_launched' ? str(result['agentId']) : '')
      if (id !== '') started.add(id)
      if (str(result['message']).startsWith('Successfully stopped task')) ended.add(str(result['task_id']))
      // A report counts once the chat got it (a prompt or an attachment); one only queued at the power-off was never read.
      const prompt = asRec(e['attachment'])['prompt']
      const got = `${text}\n${typeof prompt === 'string' ? prompt : asList(prompt).map(blockText).join('\n')}`
      for (const m of got.matchAll(/<task-id>([a-z0-9]+)<\/task-id>([\s\S]*?)<\/task-notification>/gu)) {
        const task = m[1] ?? ''
        if (/<status>(?:completed|killed|stopped|failed)<\/status>/u.test(m[2] ?? '')) ended.add(task)
        // another agent's message woke a finished one
        else if ((m[2] ?? '').includes('is working again')) { started.add(task); ended.delete(task) }
      }
      // He pressed stop himself: nothing was cut.
      if (e['type'] === 'user' && text.startsWith('[Request interrupted by user')) open = false
      else if (e['type'] === 'user' && e['isMeta'] !== true) open = true
      else if (e['type'] === 'assistant') {
        if (message['stop_reason'] === 'end_turn') open = false
        limit = e['isApiErrorMessage'] === true && /limit|429/iu.test(text)
      }
    }
    // The transcript's own last entry, not the app's lastActivityAt: a turn after boot means it already runs again.
    if (at === 0 || at >= boot || boot - at > 24 * 3600e3) continue
    const pending = [...started].filter((x) => !ended.has(x)).length
    if (!open && pending === 0 && !limit) continue
    out.push({ ...c, last: at, why: limit ? 'usage limit' : open ? 'mid-turn' : `${pending} background task(s) unreported` })
  }
  return out.sort((a, b) => b.last - a.last)
}

// ---- the commands ----
type Args = { id: string | undefined; rest: readonly string[] }
const lastWord = (cwd: string): string => some(cwd.split(/[\\/]/u).filter(Boolean).pop(), 'undefined')

function cmdOn(): number {
  mkdirSync(base, { recursive: true })
  writeFileSync(join(base, 'inbox.on'), `${new Date().toISOString()}\n`)
  say('inbox: on for every chat that loads makarasty-tools (running chats after their next restart or plugin reload)')
  say(`inbox: ${pushLine()}`)
  forgetUnwatched()
  return 0
}

function cmdStatus(): number {
  const on = existsSync(join(base, 'inbox.on'))
  const all = existsSync(join(root, 'items')) ? items() : []
  const ago = (at: number | undefined): string => (at === undefined || at === 0 ? 'never' : `${Math.round((Date.now() - at) / 60e3)} min ago`)
  // The newest file of a folder: when the inbox last got an item, woke the inbox chat, carried an answer.
  const newest = (d: string): number | undefined => { try { return Math.max(...readdirSync(join(root, d)).map((f) => statSync(join(root, d, f)).mtimeMs)) } catch { return undefined } }
  const last = all.at(-1)
  say(`inbox: ${on ? 'on' : 'off'}, ${all.filter((i) => !answered(i.id)).length} pending, folder ${root}`)
  say(`last item: ${last === undefined ? 'none' : `${ago(last.at)} from ${lastWord(last.cwd)} (${last.kind})`}`)
  say(`last wake of the inbox chat: ${ago(newest('announced'))}; last answer: ${ago(newest('answers'))}`)
  say(`inbox: ${pushLine()}`)
  say(`inbox chat: ${existsSync(join(root, 'self')) ? readFileSync(join(root, 'self'), 'utf8').trim() : 'none yet (run list once)'}`)
  say(`finish reports not shown yet: ${reports().filter((r) => !shown(r.id) && markOf(r) !== '').length}`)
  const rows = readOr(ledgerFile()).split(/\r?\n/u).filter(Boolean).slice(-10)
  say(`dispatch ledger, last ${rows.length}:`)
  for (const l of rows) {
    const e = parse(l)
    if (isRec(e)) say(`  ${str(e['at'])} ${str(e['verb'])} ${str(e['profile'])} ${str(e['name'])}: ${str(e['result'])} (gate ${some(opt(e['gate']), '-')}, ${num(e['ms'])} ms)`)
  }
  const q = journals().filter((j) => j.state === 'queued' || j.state === 'cli-done')
  say(`queued starts: ${q.length}${dispatchOff() ? ' (dispatch is off)' : ''}`)
  for (const j of q) say(`  ${j.state}\t${j.profile}\t${j.name}\t${j.note}`)
  for (const j of journals().filter((x) => x.state === 'failed')) say(`  failed (${attemptsOf(j)} attempt${attemptsOf(j) === 1 ? '' : 's'}${retryable(j) ? ', drain retries it' : ''})\t${j.profile}\t${j.name}\t${j.note}`)
  return 0
}

function cmdStarts(): number {
  // queued starts and the ones of the last day
  const all = journals().filter((j) => j.state === 'queued' || j.state === 'cli-done' || Date.now() - Date.parse(j.updated) < 24 * 3600e3)
  if (all.length === 0) say('inbox: no starts')
  for (const j of all.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))) say(`${j.state}\t${j.profile}\t${j.name}\t${j.folder}\t${j.updated}\t${j.note}${has(j.effortTodo) && j.state === 'done' ? `\tnext: ${j.effortTodo}` : ''}`)
  return 0
}

// Runs in the inbox chat as a background task the person can see. It prints nothing while the plugin's wake works;
// it exits, which wakes the chat, when an item from another chat sits unannounced for a minute (the wake is broken)
// or when another chat took over as the inbox. Not while the inbox chat is inside a turn (the hook's `turn` file):
// a chat cannot be woken mid-turn, and its wake runs once the turn ends, so an item waiting then is no broken wake.
// The hook's `turn` file is written only by a plugin copy that has it (1.19.14+), so a chat still on an older copy
// also counts as at work when its own transcript changed after the item came in: it is handling it, or was woken.
async function cmdWatchdog(): Promise<number> {
  const me = process.env['CLAUDE_CODE_SESSION_ID']
  say(`inbox watchdog: watching ${root} for ${String(me)}`)
  const projects = join(configDir(), 'projects')
  let transcript = ''
  const touched = (): number => {
    if (!has(me)) return 0
    if (transcript === '') {
      try { transcript = readdirSync(projects).map((d) => join(projects, d, `${me}.jsonl`)).find((p) => existsSync(p)) ?? '' } catch {
        // no projects folder
      }
    }
    try { return transcript === '' ? 0 : statSync(transcript).mtimeMs } catch { return 0 }
  }
  for (;;) {
    // the env: the selftest
    await sleep(Number(process.env['INBOX_WATCHDOG_MS']) || 10000)
    const self = existsSync(join(root, 'self')) ? readFileSync(join(root, 'self'), 'utf8').trim() : ''
    if (has(me) && self !== '' && self !== me) {
      say(`INBOX WATCHDOG: another chat (${self}) is the inbox now; this one is no longer woken`)
      return 1
    }
    for (const it of existsSync(join(root, 'items')) ? items() : []) {
      if (answered(it.id) || it.session === self || existsSync(join(root, 'announced', it.id))) continue
      const [state, since] = readOr(join(root, 'turn')).split(' ')
      // older: a lost end marker (a crash), as the hook's CRASH_MS
      if (state === 'busy' && Date.now() - Number(since) < 30 * 60e3) continue
      if (touched() > it.at) continue
      if (Date.now() - it.at > 60000) {
        const beat = Number(readOr(join(root, 'beat'))) || 0
        say(`INBOX WATCHDOG: item ${it.id} has waited ${Math.round((Date.now() - it.at) / 1000)} s and the inbox chat was not woken: the wake is broken (plugin not loaded in this chat, or its timer stopped; its last tick ${beat > 0 ? `${Math.round((Date.now() - beat) / 1000)} s ago` : 'never'})`)
        return 1
      }
    }
  }
}

// A check item from a pretend chat: the inbox chat's own timer should wake it within ~15 s with this question.
function cmdTest(): number {
  const id = `inboxcheck~t${Date.now()}`
  mkdirSync(join(root, 'items'), { recursive: true })
  writeFileSync(join(root, 'items', `${id}.json`), JSON.stringify({ id, kind: 'choice', at: Date.now(), session: 'inboxcheck', cwd: 'inbox-check', chat: 'inbox check', ask: 'Inbox check: did this reach the inbox chat by itself?', actions: ['Yes'], context: 'written by `inbox.mts test`' }))
  say(`inbox: check item ${id} written at ${new Date().toISOString()}; the inbox chat should wake with it within about 15 s`)
  return 0
}

// `chats [project] [--live]`: one line per chat, newest first. --live: active in the last 3 h.
function cmdChats({ id, rest }: Args): number {
  const live = rest.includes('--live') || id === '--live'
  const project = has(id) && id !== '--live' ? id : ''
  const list = chats().filter((c) => !c.archived && (project === '' || inProject(c.cwd, project, true)) && (!live || Date.now() - c.last < LIVE_MS)).sort((a, b) => b.last - a.last)
  for (const c of list) say(`${c.profile}\t${c.host}\t${Math.round((Date.now() - c.last) / 60e3)} min\t${c.cwd}`)
  if (list.length === 0) say('inbox: no chat matches')
  return 0
}

// `interrupted`: the chats the last power-off cut mid-work, newest first. Starts nothing.
function cmdInterrupted(): number {
  const list = interrupted([env('CLAUDE_CODE_SESSION_ID')])
  for (const c of list) say(`${c.profile}\t${c.host}\t${new Date(c.last).toISOString().slice(0, 16)}\t${c.why}\t${some(c.title, '(no title)')}\t${c.cwd}`)
  if (list.length === 0) say('inbox: no chat was cut mid-work by the last power-off')
  return 0
}

function cmdFollow(cmd: 'follow' | 'mute', { id, rest }: Args): number {
  const q = [id, ...rest].filter(has).join(' ')
  if (q === '') {
    console.error(`inbox: ${cmd} <app id | session id | piece of its title | project>`)
    return 2
  }
  const found = findChats(q)
  const [c] = found
  if (found.length !== 1 || c === undefined) {
    if (found.length === 0) {
      say(`inbox: no chat matches "${q}"`)
      return 1
    }
    say(`inbox: ${found.length} chats match "${q}"; name one by its app id:`)
    for (const m of found.sort((a, b) => b.last - a.last).slice(0, 15)) say(chatLine(m))
    if (found.length > 15) say(`... ${found.length - 15} more, older: a longer piece of the title narrows it`)
    return 1
  }
  // By the app id alone: a session cloned to another account keeps its other copy as it was.
  const on = sub(join('reports', 'on'))
  const mute = sub('muted')
  const k = safe(some(c.host, c.cli))
  // muted-cli/<session id> names it for a send by session id only; the copy on another account stays heard (isMuted reads muted/).
  const byCli = has(c.cli) && c.host !== '' ? join(sub('muted-cli'), safe(c.cli)) : ''
  if (cmd === 'follow') {
    writeFileSync(join(on, k), new Date().toISOString())
    rmSync(join(mute, k), { force: true })
    rmSync(join(root, 'reports', 'off', k), { force: true })
    if (byCli !== '') rmSync(byCli, { force: true })
  } else {
    rmSync(join(on, k), { force: true })
    writeFileSync(join(mute, k), c.title)
    // the title: the hook matches a send by name against it
    if (byCli !== '') writeFileSync(byCli, k)
    // Full silence (owner, 2026-11-13): its open questions leave the inbox (its own dialog and box stay in that chat), and an
    // answer already written for it is not sent.
    for (const it of items()) {
      if (!isMuted(it)) continue
      if (!answered(it.id)) notAsked(it.id, '[muted]')
      else if (!existsSync(join(root, 'delivered', it.id))) {
        writeFileSync(join(sub('skipped'), it.id), 'the chat is muted')
        writeFileSync(join(sub('skipped-seen'), it.id), '')
      }
    }
  }
  say(`inbox: ${cmd === 'follow' ? 'following' : 'muted'} ${some(c.title, c.host)} (${c.host}${c.profile === '?' ? '' : `, ${c.profile}`}): ${cmd === 'follow' ? 'its questions and finish reports come here' : 'nothing of it comes here, nothing goes into it, until `follow`'}`)
  return 0
}

// One line per chat: followed ones, then the active ones not followed, then the muted.
function cmdFollowed(): number {
  const me = process.env['CLAUDE_CODE_SESSION_ID']
  const self = readOr(join(root, 'self'))
  const acc = process.env['CLAUDE_CODE_ACCOUNT_UUID']
  const all = chats().filter((c) => !c.archived && c.cli !== me && c.cli !== self).sort((a, b) => b.last - a.last)
  const open = items().filter((i) => !answered(i.id))
  const reps = reports()
  // Only what it watches now, one line each; the rest is one count line (he asked for few letters).
  const followed = watching([me ?? '', self])
  // active in 30 min, his own: counted, never watched
  const busy = all.filter((c) => !followed.some((f) => f.host === c.host) && !isMuted(c) && Date.now() - c.last < 30 * 60e3)
  const quiet = all.filter((c) => isMuted(c) && Date.now() - c.last < LIVE_MS)
  say(followed.length > 0 ? `${watchLine(followed)}:` : 'inbox: watching no chat')
  for (const c of followed) say(`- ${boardLine(c, open, reps, acc)}`)
  if (busy.length > 0 || quiet.length > 0) say(`not watched: ${busy.length} active${busy.length > 0 ? ` (${busy.slice(0, 4).map((c) => project1(c.cwd)).join(', ')}${busy.length > 4 ? ', ...' : ''})` : ''}, ${quiet.length} muted`)
  return 0
}

function cmdReport({ id, rest }: Args): number {
  // No id: this chat by its app id, and off also by its session id (an older switch).
  const given = rest[0]
  const keys = (has(given) ? [given] : [process.env['CLAUDE_CODE_HOST_SESSION_ID'], process.env['CLAUDE_CODE_SESSION_ID']]).filter(has).map(safe)
  const who = keys[0]
  if ((id !== 'on' && id !== 'off') || !has(who)) {
    console.error('inbox: report on|off [session id or local_ app id]')
    return 2
  }
  if (id === 'on') {
    writeFileSync(join(sub(join('reports', 'on')), who), new Date().toISOString())
    for (const k of keys) rmSync(join(root, 'reports', 'off', k), { force: true })
  } else {
    for (const k of keys) {
      rmSync(join(root, 'reports', 'on', k), { force: true })
      writeFileSync(join(sub(join('reports', 'off')), k), '')
    }
  }
  say(`inbox: finish reports ${id} for ${who}`)
  return 0
}

function cmdReports(): number {
  const byHost = hosts()
  const all = reports().map((r) => named(r, byHost))
  say(all.length > 0 ? renderReports(all, Date.now(), process.env['CLAUDE_CODE_ACCOUNT_UUID'], accountName) : 'inbox: no finish reports in the last 3 days')
  return 0
}

function cmdPick({ id }: Args): number {
  if (!has(id)) {
    console.error('inbox: pick needs a project folder or name')
    return 2
  }
  const p = pick(id)
  say(`${p.profile ?? 'ASK'}: ${p.why}. live ${JSON.stringify(p.live)}, all ${JSON.stringify(p.all)}`)
  return 0
}

// `track <chat> <profile> <project> <task...>`
function cmdTrack({ id, rest }: Args): number {
  const [profile, project, ...task] = rest
  if (!has(id) || !has(profile) || !has(project) || task.length === 0) {
    console.error('inbox: track <chat> <profile> <project> <task>')
    return 2
  }
  const tasks = loadTasks().filter((x) => x.chat !== id)
  tasks.push({ chat: id, profile, project, task: task.join(' '), status: 'started', at: new Date().toISOString(), notes: [] })
  // handed work: it reports its finish (not "started": no started-chat brief for a chat the person runs)
  if (/^local_[0-9a-f-]{36}$/u.test(id)) writeFileSync(join(sub(join('reports', 'on')), id), `tracked ${new Date().toISOString()}`)
  saveTasks(tasks)
  say(`inbox: tracking ${id}`)
  return 0
}

// `note <chat> <status> [text...]`: status is one word (working, waiting, paused, done, failed ...).
function cmdNote({ id, rest }: Args): number {
  const tasks = loadTasks()
  const x = tasks.find((y) => y.chat === id)
  const [status] = rest
  if (x === undefined || !has(status)) {
    console.error(`inbox: ${x === undefined ? `no tracked chat ${String(id)}` : 'note needs a status'}`)
    return 1
  }
  x.status = status
  if (rest.length > 1) x.notes = [...x.notes, `${new Date().toISOString().slice(0, 16)} ${rest.slice(1).join(' ')}`].slice(-10)
  saveTasks(tasks)
  say(`inbox: ${String(id)} ${x.status}`)
  return 0
}

function cmdTasks({ id }: Args): number {
  const tasks = loadTasks().filter((x) => id === '--all' || x.status !== 'done')
  if (tasks.length === 0) {
    say('inbox: no tracked work')
    return 0
  }
  for (const x of tasks) say(`${x.status}\t${x.profile}\t${x.chat}\t${x.project}\t${x.task}${x.notes.length > 0 ? `\n\t\tlast: ${x.notes.at(-1) ?? ''}` : ''}`)
  return 0
}

// A job that ended before it could open itself (an older version, the window closed): open it now.
function cmdJobOpen({ id }: Args): number {
  const j = readRec(join(root, 'jobs', `${String(id)}.json`))
  if (j === undefined || j['state'] === 'running') {
    console.error('inbox: no such job, or it still runs (two writers would break its session)')
    return 1
  }
  const sid = str(j['sid'])
  if (sid === '') {
    console.error('inbox: that job never started a session: nothing to open')
    return 1
  }
  const r = openInApp(mainProf() ?? '', sid)
  say(r === true ? `inbox: job ${String(id)} is open in the app` : r === 'no window' ? noWindow(undefined) : `inbox: the window took the link but did not import session ${sid} in 30 s`)
  return r === true ? 0 : 1
}

// Files the questions that wait in live chats of every account and have no item (also run by the first list and by list --take).
function cmdScan(): number {
  if (scan([env('CLAUDE_CODE_SESSION_ID')]).length === 0) say('inbox: scan found no waiting question without an item')
  return 0
}

// A question its chat no longer waits for, or a card or box whose work is done, is not asked: closed here, once, one line per
// chat (owner, 2026-11-13; stale(): the rules). A muted chat's item leaves without a line (he asked for silence).
type PerChat = Map<string, Set<string>>
const perChat = (m: PerChat, it: Who & { cwd: string; chat: string }, why: string): void => { if (!isMuted(it)) m.set(sourceTag(it), (m.get(sourceTag(it)) ?? new Set<string>()).add(why)) }
const perChatLines = (m: PerChat): string => [...m].map(([tag, whys]) => `- ${tag}: ${[...whys].join('; ')}`).join('\n')

function cmdList({ id, rest }: Args): number {
  const self = process.env['CLAUDE_CODE_SESSION_ID']
  const take = rest.includes('--take') || id === '--take'
  // The inbox chat moves only on his word (`--take`), even when it is closed: a plain list in any chat used to take it
  // once the old one's beat was 2 min old, so the role hopped across five working chats in two days (2026-11-18).
  const was = readOr(join(root, 'self'))
  const beatAge = Date.now() - (Number(readOr(join(root, 'beat'))) || 0)
  const readOnly = was !== '' && was !== self && !take
  if (readOnly) {
    const c = chats().find((x) => x.cli === was)
    const name = c === undefined ? was : `[${some(c.title, '(no title)').replace(/[[\]]/gu, '')}](#${c.host})`
    say(`inbox: READ-ONLY, ask and answer nothing here: the inbox chat is ${name} (${beatAge < 120000 ? 'running' : 'not running now'}); \`inbox.mts list --take\` moves it here, only on the person's word`)
  } else if (has(self)) {
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'self'), self)
    // This chat just became the inbox: questions already waiting in other chats (they filed no item) enter the normal path now.
    if (was !== self || take) { try { scan([self]) } catch (e) { console.error(`inbox: scan failed: ${errMsg(e)}`) } }
  }
  // once, when this chat becomes the inbox
  if (!readOnly && (was !== self || take)) say(`inbox: ${pushLine()}`)
  const byHost = hosts()
  const closed: PerChat = new Map()
  if (!readOnly) sweepOrphans()
  const open = items().map((i) => (readOnly ? named(i, byHost) : rename(i, byHost))).filter((i) => {
    // a phone-only ask: Telegram's, never the inbox chat's
    if (answered(i.id) || i.session === self || i.phone === true) return false
    // An item of a chat it does not watch (filed before 1.19.71, or the chat lost its switch): closed silently, as a muted one's.
    if (i.session !== 'inboxcheck' && markOf(i) === '') {
      if (!readOnly) notAsked(i.id, '[not asked: a chat the inbox does not watch]')
      return false
    }
    // a leftover `test` item
    if (i.session === 'inboxcheck' && Date.now() - i.at > 10 * 60e3) {
      if (!readOnly) create(join(sub('answers'), `${i.id}.json`), JSON.stringify({ id: i.id, at: Date.now(), by: 'chat' }))
      return false
    }
    const why = stale(i, byHost)
    // the real inbox closes those; here they are only left out
    if (readOnly) return why === undefined
    if (why === undefined) return true
    notAsked(i.id, `[not asked: ${why}]`)
    perChat(closed, i, `${i.kind === 'card' ? `card "${String(i.title)}": ` : ''}${why.replace(/\d+ (h|min) old/u, 'over 12 h old')}`)
    return false
  })
  const done = reports().filter((r) => !shown(r.id) && r.session !== self && !isMuted(r) && markOf(r) !== '').map((r) => named(r, byHost))
  const auto = autoAnswers()
  // Answers written but not sent (he wrote there, it was archived or too old), once.
  const unsent: PerChat = new Map()
  for (const f of existsSync(join(root, 'skipped')) ? readdirSync(join(root, 'skipped')) : []) {
    if (existsSync(join(root, 'skipped-seen', f))) continue
    const it = readItem(join(root, 'items', `${f}.json`))
    perChat(unsent, it === undefined ? { cwd: '?', chat: f } : named(it, byHost), readOr(join(root, 'skipped', f)).replace(/\d+ (h|min) old/u, 'over 12 h old'))
    if (!readOnly) writeFileSync(join(sub('skipped-seen'), f), '')
  }
  if (open.length === 0 && done.length === 0 && auto.length === 0 && closed.size === 0 && unsent.size === 0) {
    say('inbox: nothing pending')
    return 0
  }
  if (closed.size > 0) say(`## Not asked: the chat no longer waits, or the work is done\n${perChatLines(closed)}\n`)
  if (unsent.size > 0) say(`## Answered but not sent to the chat\n${perChatLines(unsent)}\n`)
  if (open.length > 0) say(`inbox: ${open.length} pending\n`)
  for (const it of open) say(`${render(it, Date.now(), process.env['CLAUDE_CODE_ACCOUNT_UUID'])}\n`)
  if (done.length > 0) {
    // Shown once: the next list leaves them out (`reports` shows them again for 3 days).
    say(`## Finished: ${new Set(done.map((r) => r.session)).size} chats, ${done.length} reports\n`)
    say(`${renderReports(done, Date.now(), process.env['CLAUDE_CODE_ACCOUNT_UUID'], accountName)}\n`)
    if (!readOnly) for (const r of done) writeFileSync(join(sub(join('reports', 'seen')), r.id), '')
  }
  if (auto.length > 0) {
    // Shown once, like the finish reports. The chat took each answer as the person's own, so a wrong one is told to it by hand.
    say('## Answered by a standing rule (last 24 h)\n')
    for (const e of auto) say(`- ${e.chat}: "${e.question}" -> ${e.label}  (rule: "${e.rule}"; to undo say "отмени ${e.id}")`)
    say('')
    if (!readOnly) for (const autoId of new Set(auto.map((e) => e.id))) writeFileSync(join(sub('auto-seen'), autoId), '')
  }
  return 0
}

function cmdAnswer(id: string, rest: readonly string[]): number {
  const item = readItem(join(root, 'items', `${normId(id)}.json`))
  if (item === undefined) {
    console.error(`inbox: no item ${id} (answered and swept, or expired)`)
    return 1
  }
  const text = rest.length > 0 ? rest.join(' ') : stdin()
  const parsed = /^[{"]/u.test(text) ? parse(text) : undefined
  const raw: unknown = parsed === undefined ? text : parsed
  let normalized: ReturnType<typeof normalizeAnswer>
  try { normalized = normalizeAnswer(item, raw) } catch (e) {
    console.error(`inbox: ${errMsg(e)}`)
    return 1
  }
  const ans = { id: item.id, at: Date.now(), by: 'inbox', ...normalized }
  // Kept, so the item closes, but not sent into a chat that no longer waits for it (owner, 2026-11-13). skipped/ goes first:
  // a live dialog's waiter returns the answer the moment its file appears, and reads skipped/ to hold it back.
  const why = stale(item, hosts(), true)
  if (why !== undefined) {
    writeFileSync(join(sub('skipped'), item.id), why)
    writeFileSync(join(sub('skipped-seen'), item.id), '')
  }
  if (!create(join(sub('answers'), `${item.id}.json`), JSON.stringify(ans))) {
    if (why !== undefined) for (const d of ['skipped', 'skipped-seen']) rmSync(join(root, d, item.id), { force: true })
    const was = readRec(join(root, 'answers', `${item.id}.json`))
    say(`inbox: already answered ${was?.['by'] === 'chat' ? 'in the chat itself' : 'from the inbox'}; this answer was not used`)
    return 1
  }
  if (why !== undefined) {
    say(`inbox: answered ${item.id}, NOT SENT to the chat: ${why}`)
    return 0
  }
  say(`inbox: answered ${item.id}`)
  return 0
}

// The hook's wake: each item's chat by its app title, one "id<TAB>chat" line each, renamed on disk as `list` does.
function cmdNames({ id, rest }: Args): number {
  const byHost = hosts()
  for (const i of [id, ...rest].filter(has).map(normId)) {
    const it = readItem(join(root, 'items', `${i}.json`))
    if (it !== undefined) say(`${i}\t${rename(it, byHost).chat}`)
  }
  return 0
}

async function cmdWait(id: string, rest: readonly string[]): Promise<number> {
  // One id, or several joined by commas (the inbox chat's own dialog waits for all of its items).
  const ids = id.split(',').map(normId)
  const until = Date.now() + Math.min(Number(rest[0]) || 600000, 600000)
  while (Date.now() < until) {
    const got = ids.map((i) => readRec(join(root, 'answers', `${i}.json`)))
    if (got.every((g) => g !== undefined)) {
      say(JSON.stringify(ids.length === 1 ? got[0] : got))
      return 0
    }
    await sleep(500)
  }
  return 3
}

// What became of each question on its way to the phone: telegram/push.jsonl, one line per result. Not log.jsonl: the headless
// turn reads that one as what was said in the chat. No words of the question; written only where Telegram is set up.
function logPush(id: string, event: 'sent' | 'skipped' | 'failed', more: Rec = {}): void {
  if (!existsSync(join(base, 'notify.json')) && !has(process.env['NOTIFY_DRY_RUN'])) return
  try {
    mkdirSync(tgDir(), { recursive: true })
    appendFileSync(join(tgDir(), 'push.jsonl'), `${JSON.stringify({ at: Date.now(), id, event, ...more })}\n`)
  } catch {
    // a log that cannot be written loses no message
  }
}
// One notify.mts run. `said` is its own line: the HTTP status and Telegram's description, with URLs and tokens blanked there.
function notify(args: readonly string[], input: string, timeout: number): { ok: boolean; said: string } {
  const r = spawnSync(process.execPath, [notifyJs, ...args], { input, encoding: 'utf8', windowsHide: true, timeout })
  const said = r.error === undefined ? r.stderr.trim().split('\n').at(-1) ?? '' : errMsg(r.error)
  return { ok: r.status === 0, said: said.replace(/^notify: /u, '') }
}

// The item with the pictures that can go: one that is gone or over Telegram's 10 MB is logged and never holds the question.
function sendable(item: Item): Item {
  if (/^(off|0|no|false)$/iu.test(env('MAKARASTY_PHONE_PICTURES').trim())) return { ...item, pictures: undefined }
  return { ...item, pictures: item.pictures?.filter((p, i) => {
    const size = statSync(p.path, { throwIfNoEntry: false })?.size
    const why = size === undefined ? 'no such file' : size > 10 * 1048576 ? `${Math.round(size / 1048576)} MB: a photo is 10 MB at most` : undefined
    if (why !== undefined) logPush(item.id, 'failed', { picture: i + 1, why })
    return why === undefined
  }) }
}

function cmdPush(id: string): number {
  const item = readItem(join(root, 'items', `${normId(id)}.json`))
  // Nothing goes to the phone that no longer waits for him (owner, 2026-11-17: cards of sessions long started came):
  // a card (it starts only from the inbox chat, so the phone can do nothing with it), an answered item, or one an
  // answer could no longer reach (he wrote in that chat since, it is archived or muted, a box over 12 h old).
  if (item === undefined || item.kind === 'card' || answered(item.id)) return 0
  const byHost = hosts()
  const old = stale(item, byHost)
  if (old !== undefined) {
    writeFileSync(join(sub('pushed'), item.id), '')
    logPush(item.id, 'skipped', { why: old })
    say('inbox: no push, the item no longer waits')
    return 0
  }
  // The marker is empty once pushed; while notify has failed it holds {fails, at}: tried again after 5 min, 3 times at most.
  const mark = join(sub('pushed'), item.id)
  const now = Date.now()
  const prev = existsSync(mark) ? readRec(mark) : undefined
  if (existsSync(mark) && prev === undefined) return 0
  if (prev !== undefined && (num(prev['fails']) >= 3 || now - num(prev['at']) < 5 * 60e3)) return 0
  if (!hasChannel()) {
    // no attempt, no failure record
    say('inbox: no push, no notify channel')
    return 0
  }
  const attempt = { fails: num(prev?.['fails']) + 1, at: now }
  if (prev === undefined) {
    if (!create(mark, JSON.stringify(attempt))) return 0
  } else writeFileSync(mark, JSON.stringify({ ...prev, ...attempt }))
  const L = lang()
  // The sidebar title, not the first prompt: the phone message names the chat that asks.
  // A try that failed goes again without the pictures: a slow or broken upload must not keep the question from him.
  const asks = phoneAsks(rename(prev === undefined ? sendable(item) : { ...item, pictures: undefined }, byHost), Date.now(), L, accountName(item.account))
  for (const phone of asks) {
    const r = notify(['ask'], JSON.stringify({ ...phone, keyboard: phoneKeyboard(phone.options, true, L, { multi: phone.multi, later: phone.later, best: phone.best }) }), (phone.pictures?.length ?? 0) > 0 ? 220000 : 20000)
    if (r.ok) continue
    // the attempt record stays: a later tick retries
    logPush(item.id, 'failed', { why: r.said, attempt: attempt.fails })
    console.error(`inbox: push failed: ${r.said}`)
    return 1
  }
  writeFileSync(mark, '')
  // `of`: how many the chat had shown; the rest were not about the question.
  const of = item.pictures?.length ?? 0
  const pictures = asks.reduce((n, a) => n + (a.pictures?.length ?? 0), 0)
  logPush(item.id, 'sent', of > 0 ? { pictures, of } : {})
  say('inbox: pushed')
  return 0
}

function cmdOpen(id: string): number {
  const item = readItem(join(root, 'items', `${normId(id)}.json`))
  const host = id.startsWith('local_') ? id : item?.host
  if (!has(host) || !/^local_[0-9a-f-]{36}$/u.test(host)) {
    console.error(`inbox: no app id for ${id} (an item from before the link was kept)`)
    return 1
  }
  const url = `claude://claude.ai/epitaxy/${host}`
  const prof = profileOf(host)
  const argv = linkArgv(prof, url)
  if (argv === undefined) {
    console.error(noWindow(prof))
    return 1
  }
  if (has(process.env['INBOX_DRY_OPEN'])) {
    say(argv.join(' '))
    return 0
  }
  launch(prof, url)
  say(`inbox: opened ${host}${prof ? ` in profile ${prof.name}` : ''}`)
  return 0
}

function main(): number | Promise<number> {
  const [cmd, id, ...rest] = process.argv.slice(2)
  const args: Args = { id, rest }
  if (cmd === 'on') return cmdOn()
  if (cmd === 'off') {
    rmSync(join(base, 'inbox.on'), { force: true })
    say('inbox: off')
    return 0
  }
  if (cmd === 'status') return cmdStatus()
  if (cmd === 'starts') return cmdStarts()
  if (cmd === 'watchdog') return cmdWatchdog()
  if (cmd === 'test') return cmdTest()
  if (cmd === 'chats') return cmdChats(args)
  if (cmd === 'interrupted') return cmdInterrupted()
  if (cmd === 'children') {
    // `children <app id>`: the app ids of the chats that chat started (the app's spawnedFrom), one per line.
    for (const c of chats()) if (has(id) && c.parent === id && !c.archived) say(c.host)
    return 0
  }
  if (cmd === 'follow' || cmd === 'mute') return cmdFollow(cmd, args)
  if (cmd === 'followed') return cmdFollowed()
  if (cmd === 'report') return cmdReport(args)
  if (cmd === 'reports') return cmdReports()
  if (cmd === 'pick') return cmdPick(args)
  if (cmd === 'track') return cmdTrack(args)
  if (cmd === 'note') return cmdNote(args)
  if (cmd === 'tasks') return cmdTasks(args)
  if (cmd === 'channels') {
    say(`channels: ${hasChannel() ? 'yes' : 'none'}`)
    return 0
  }
  // Before the item-id check below: it takes no id (it sat after it from 1.19.52 and never ran).
  if (cmd === 'telegram') return telegramTurn()
  if (cmd === 'account') return accountCmd(id, rest)
  if (cmd === 'scheduler') return schedulerCmd(id)
  if (cmd === 'job') return jobCmd([id, ...rest].filter((x): x is string => x !== undefined))
  if (cmd === 'job-run') return jobRun(id ?? '')
  if (cmd === 'job-open') return cmdJobOpen(args)
  if (cmd === 'scan') return cmdScan()
  if (cmd === 'list') return cmdList(args)
  if (id === undefined || id === '') {
    console.error(`inbox: ${cmd ?? '(none)'} needs an item id`)
    return 2
  }
  if (cmd === 'show') {
    const raw = readRec(join(root, 'items', `${normId(id)}.json`))
    if (raw === undefined) {
      console.error(`inbox: no item ${id}`)
      return 1
    }
    say(JSON.stringify(raw, null, 2))
    return 0
  }
  if (cmd === 'answer') return cmdAnswer(id, rest)
  if (cmd === 'names') return cmdNames(args)
  if (cmd === 'done') {
    const ok = create(join(sub('answers'), `${normId(id)}.json`), JSON.stringify({ id: normId(id), at: Date.now(), by: 'chat', ...(has(rest[0]) ? { choice: rest.join(' ') } : {}) }))
    const it = ok && !existsSync(join(root, 'pushed', normId(id))) ? readItem(join(root, 'items', `${normId(id)}.json`)) : undefined
    if (it !== undefined && it.kind !== 'card') logPush(it.id, 'skipped', { why: has(rest[0]) ? rest.join(' ') : 'answered before the delay' })
    say(ok ? 'inbox: done' : 'inbox: already answered')
    return 0
  }
  if (cmd === 'wait') return cmdWait(id, rest)
  if (cmd === 'push') return cmdPush(id)
  if (cmd === 'skipped') {
    logPush(id, 'skipped', { why: rest.join(' ') })
    return 0
  }
  if (cmd === 'open') return cmdOpen(id)
  if (cmd === 'start') return startCmd(id, rest)
  if (cmd === 'send') return sendCmd(id, rest)
  console.error(`inbox: unknown command ${String(cmd)}`)
  return 2
}

// exitCode, not exit(): exit() cut a long `list` written to a pipe mid-way on Windows (the rest never reached the inbox chat).
Promise.resolve().then(main).then((c) => { process.exitCode = c }, (e: unknown) => {
  console.error(`inbox: ${errMsg(e)}`)
  process.exitCode = 1
})
