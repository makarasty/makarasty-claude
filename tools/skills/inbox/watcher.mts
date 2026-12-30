// The Telegram poll with no chat open (owner, 2026-11-19): a resident node process, started by Task Scheduler through
// tg-watch.mts, runs tools/hooks/telegram.ts unchanged with a node stand-in for the hook engine's `$`. It polls as
// session "watcher" under the same lease as the chats, whose own timers take over 30 s after it stops (at once when it
// exits cleanly). Design, task settings and edge cases: docs/TELEGRAM.md "The watcher".
//   node inbox.mts scheduler on | off | status
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs'
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mainCli } from './cli.mts'
import { cliOnAccounts } from './tg-accounts.mts'

const here = dirname(fileURLToPath(import.meta.url))
export const TASK = 'makarasty Telegram watcher'
export const SESSION = 'watcher'
const FETCH_MS = 30000
const LOCK_STALE_MS = 60000
const HUNG_MS = 180000
const MAX_FAILS = 120
const LOG_MAX = 256 * 1024
const env = (name: string): string => process.env[name] ?? ''
const configDir = (): string => {
  const own = env('CLAUDE_CONFIG_DIR')
  return own === '' ? join(homedir(), '.claude') : own
}
const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })
const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const codeOf = (e: unknown): unknown => (isObj(e) ? e['code'] : undefined)

/** Kills a process and everything it started; Windows has no process groups to signal. */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  else try { process.kill(pid, 'SIGKILL') } catch {
    // Gone.
  }
}

export type RunResult = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }
/** One command, the whole output, killed at the time limit: `$.process.run`. It inherits this process's hidden console. */
export function run(argv: readonly string[], init: { cwd?: string; env?: Record<string, string>; stdin?: string; timeoutMs?: number } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const exe = argv[0] === 'node' ? process.execPath : (argv[0] ?? '')
    const cap = 4 << 20
    let out = ''
    let err = ''
    let settled = false
    const child = spawn(exe, argv.slice(1), { ...(init.cwd === undefined ? {} : { cwd: init.cwd }), env: { ...process.env, ...init.env }, windowsHide: true, stdio: 'pipe' })
    child.stdout.on('data', (d: Buffer) => { if (out.length <= cap) out += d.toString() })
    child.stderr.on('data', (d: Buffer) => { if (err.length <= cap) err += d.toString() })
    const ms = init.timeoutMs ?? 30000
    const kill = setTimeout(() => {
      if (settled) return
      settled = true
      killTree(child.pid)
      reject(new Error(`still running after ${ms} ms`))
    }, ms)
    child.on('error', (e) => {
      if (settled) return
      settled = true
      clearTimeout(kill)
      reject(e)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(kill)
      resolve({ exitCode: code ?? 1, stdout: out.slice(0, cap), stderr: err.slice(0, cap), isStdoutTruncated: out.length > cap, isStderrTruncated: err.length > cap })
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(init.stdin ?? '')
  })
}

/** Writes through a temp file and a rename; a reader holding the file (20-30 chats read `polled` each second) makes the
 *  rename fail on Windows, so it retries, then writes in place as the engine does. Creates the folders, as `$.fs.write`. */
export async function writeText(p: string, text: string): Promise<void> {
  await mkdir(dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  await writeFile(tmp, text)
  for (let i = 0; i < 5; i++) {
    try { await rename(tmp, p); return } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(String(codeOf(e)))) break
      await sleep(25)
    }
  }
  await writeFile(p, text)
  await unlink(tmp).catch(() => undefined)
}

type Completion = { isAnswered: true; text: string } | { isAnswered: false; reason: string; status?: number; error?: string }
/** `$.model.complete` with no tools, plugins, MCP, hooks or saved session, in an empty folder: the engine's call has none of
 *  them, and the prompt is another chat's text that must not reach a file or a tool. The first account not at its limit pays. */
export async function complete(req: { model?: string; prompt?: unknown; system?: string; timeoutMs?: number }): Promise<Completion> {
  const prompt = typeof req.prompt === 'string' ? req.prompt : Array.isArray(req.prompt) ? req.prompt.map((p: unknown) => (typeof p === 'string' ? p : isObj(p) && typeof p['text'] === 'string' ? p['text'] : '')).join('\n') : ''
  const cwd = mkdtempSync(join(tmpdir(), 'tg-explain-'))
  try {
    const args = ['-p', '--model', req.model ?? 'haiku', '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--output-format', 'json', ...(req.system === undefined ? [] : ['--system-prompt', req.system])]
    const ms = req.timeoutMs ?? 60000
    const r = (await cliOnAccounts(mainCli(), args, { cwd, stdin: prompt, timeoutMs: ms })).result
    if (r === undefined || r.failed || r.timedOut) return { isAnswered: false, reason: 'api-error', status: 0, error: r?.timedOut === true ? `still running after ${ms} ms` : 'the CLI did not start' }
    let parsed: unknown = undefined
    try { parsed = JSON.parse(r.stdout) } catch { return { isAnswered: false, reason: 'api-error', status: 0, error: (r.stderr === '' ? r.stdout : r.stderr).slice(0, 300) } }
    const text = isObj(parsed) && typeof parsed['result'] === 'string' ? parsed['result'].trim() : ''
    if (isObj(parsed) && parsed['is_error'] === true) return { isAnswered: false, reason: 'api-error', status: 0, error: text.slice(0, 300) }
    return text === '' ? { isAnswered: false, reason: 'empty-reply' } : { isAnswered: true, text }
  } catch (e) { return { isAnswered: false, reason: 'api-error', status: 0, error: e instanceof Error ? e.message : 'failed' } } finally { rmSync(cwd, { recursive: true, force: true }) }
}

/** A test Bot API is honoured only on this machine: an environment variable can never redirect the token elsewhere. */
export const localApi = (a: string | undefined): string | undefined => (a !== undefined && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/u.test(a) ? a : undefined)

type FileInfo = { name: string; kind: string; size: number; mtimeMs: number; isLink: boolean }
/** The node stand-in for the parts of the hook engine's `$` that telegram.ts uses. `api` (tests): a localhost Bot API. */
export function engine(o: { root: string; session?: string; api?: string | undefined }): Record<string, unknown> {
  const api = localApi(o.api)
  return {
    env: { get: (n: string): Promise<string | undefined> => Promise.resolve(env(n) === '' ? undefined : env(n)) },
    fs: {
      read: (p: string): Promise<string> => readFile(p, 'utf8'),
      write: writeText,
      exists: (p: string): Promise<boolean> => Promise.resolve(existsSync(p)),
      list: (p: string): Promise<FileInfo[]> => readdir(p).then((names) => Promise.all(names.map(async (name): Promise<FileInfo> => {
        const s = await lstat(join(p, name)).catch(() => undefined)
        return { name, kind: s?.isFile() === true ? 'file' : s?.isDirectory() === true ? 'directory' : 'other', size: s?.isFile() === true ? s.size : 0, mtimeMs: s?.isFile() === true ? s.mtimeMs : 0, isLink: s?.isSymbolicLink() === true }
      }))),
    },
    http: {
      // A time limit the engine has and fetch has not: after sleep or a dropped network a request waited 300 s for headers.
      fetch: async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; ok: boolean; headers: Record<string, string>; text: string }> => {
        const r = await fetch(api === undefined ? url : url.replace('https://api.telegram.org', api), { method: init.method ?? 'GET', ...(init.headers === undefined ? {} : { headers: init.headers }), ...(init.body === undefined ? {} : { body: init.body }), signal: AbortSignal.timeout(FETCH_MS) })
        return { status: r.status, ok: r.ok, headers: Object.fromEntries(r.headers), text: await r.text() }
      },
    },
    process: { run },
    plugin: { root: o.root },
    session: { id: (): Promise<string> => Promise.resolve(o.session ?? SESSION) },
    clock: {
      now: (): Promise<number> => Promise.resolve(Date.now()),
      sleep,
      every: (ms: number, f: () => void): { cancel: () => void } => { const h = setInterval(f, ms); return { cancel: () => { clearInterval(h) } } },
    },
    model: { complete },
  }
}

// ---- the resident loop ----

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true } catch (e) { return codeOf(e) === 'EPERM' }
}
/** One watcher per config dir: `watcher.lock` = "<pid> <start ms>", touched every 10 s; a lock untouched for a minute
 *  is a dead one's even if its pid was reused. */
export function takeLock(tg: string): boolean {
  const f = join(tg, 'watcher.lock')
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(f, 'wx')
      writeSync(fd, `${process.pid} ${Date.now()}`)
      closeSync(fd)
      return true
    } catch (e) {
      if (codeOf(e) !== 'EEXIST') throw e
      const pid = Number(readFileSync(f, 'utf8').split(' ')[0]) || 0
      let fresh = false
      try { fresh = Date.now() - statSync(f).mtimeMs < LOCK_STALE_MS } catch {
        // Gone meanwhile.
      }
      if (pid !== 0 && pid !== process.pid && fresh && alive(pid)) return false
      rmSync(f, { force: true })
    }
  }
  return false
}
/** Whether watcher.lock still names this process: after a long sleep a newer watcher may have taken it over (2026-12-01). Only a missing file or another pid is lost; a read that fails otherwise (EBUSY from a scanner) keeps the watcher running. */
export const holdsLock = (tg: string): boolean => {
  try { return Number(readFileSync(join(tg, 'watcher.lock'), 'utf8').split(' ')[0]) === process.pid } catch (e) { return codeOf(e) !== 'ENOENT' }
}
export const lockOwner = (tg: string): number => {
  try {
    const f = join(tg, 'watcher.lock')
    const pid = Number(readFileSync(f, 'utf8').split(' ')[0]) || 0
    return pid !== 0 && Date.now() - statSync(f).mtimeMs < LOCK_STALE_MS && alive(pid) ? pid : 0
  } catch { return 0 }
}

// The token travels in every Bot API URL; a log line never carries it.
const scrub = (s: string): string => s.replace(/bot\d{5,}:[\w-]{20,}/gu, 'bot<token>').replace(/\b\d{5,}:[\w-]{20,}/gu, '<token>')
function logger(tg: string): (line: string) => void {
  const f = join(tg, 'watcher.log')
  return (line) => {
    try {
      if (existsSync(f) && statSync(f).size > LOG_MAX) renameSync(f, `${f}.1`)
      appendFileSync(f, `${new Date().toISOString()} ${scrub(line)}\n`)
    } catch {
      // A log that cannot be written never stops the poll.
    }
  }
}

/** What the loop does after a tick: keep going, or exit so the task's 1-minute trigger starts a fresh process. */
export function verdict(s: { fails: number; inflightMs: number }): 'exit-hung' | 'exit-failing' | 'ok' {
  if (s.inflightMs > HUNG_MS) return 'exit-hung'
  if (s.fails >= MAX_FAILS) return 'exit-failing'
  return 'ok'
}

/** Why a running watcher must start afresh for new code, or undefined. A plugin loaded in place never moves when it is updated
 *  (2026-12-23: the watcher answered with code from before the day's releases), so its version counts too. */
export const outdated = (was: { root: string; version: string }, now: { root: string | undefined; version: string }): string | undefined =>
  now.root === was.root ? (now.version === was.version ? undefined : `plugin updated to ${now.version}`) : `plugin moved to ${now.root ?? '(none)'}`
const versionOf = (root: string): string => /"version"\s*:\s*"([^"]+)"/u.exec(readOr(join(root, '.claude-plugin', 'plugin.json'), ''))?.[1] ?? ''

// Starts the task again once this process is gone. The minute trigger alone left nobody polling for up to a minute after each plugin
// update, eight times in a day (2026-12-29 to 30 [M150]), and a tap waited. Not at once: IgnoreNew drops a start while this run still counts as running.
const AGAIN = "const [p,t]=process.argv.slice(1);let n=0;const f=()=>{try{process.kill(+p,0);if(n++<240)return void setTimeout(f,250)}catch{}setTimeout(()=>require('node:child_process').spawnSync('schtasks',['/Run','/TN',t],{windowsHide:true}),500)};f()"
export function startAgain(pid: number, task = TASK): void {
  spawn(process.execPath, ['-e', AGAIN, String(pid), task], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => undefined).unref()
}

/** The resident poll. Returns the exit code: 0 a clean stop (plugin moved or updated, signal), 1 hung or failing. */
export async function runWatcher(o: { root: string; pluginRoot?: () => string | undefined; api?: string }): Promise<number> {
  const cfg = configDir()
  const tg = join(cfg, 'makarasty', 'telegram')
  mkdirSync(tg, { recursive: true })
  if (!takeLock(tg)) return 0
  const log = logger(tg)
  const mod: unknown = await import(pathToFileURL(join(here, '..', '..', 'hooks', 'telegram.ts')).href)
  const tick: unknown = isObj(mod) ? mod['telegramTick'] : undefined
  if (typeof tick !== 'function') { log('telegram.ts has no telegramTick: exit'); return 1 }
  const $ = engine({ root: o.root, api: o.api ?? process.env['WATCHER_TELEGRAM_API'] })
  const version = versionOf(o.root)
  log(`start pid ${process.pid}, node ${process.version}, plugin ${o.root}`)
  let fails = 0
  let inflight = 0
  let lost = false
  let renewing = false
  let stop: (code: number) => void = () => undefined
  const done = new Promise<number>((resolve) => { stop = resolve })
  const timer = setInterval(() => {
    if (inflight !== 0) return
    if (!existsSync(join(cfg, 'makarasty', 'inbox.on'))) { fails = 0; return }
    inflight = Date.now()
    const ran: unknown = Reflect.apply(tick, undefined, [$])
    Promise.resolve(ran).then(() => { fails = 0 }, (e: unknown) => {
      fails++
      if (fails === 1 || fails % 30 === 0) log(`tick failed (${fails} in a row): ${e instanceof Error ? e.message : String(e)}`)
    }).finally(() => { inflight = 0 })
  }, 1000)
  const beat = setInterval(() => {
    // A lock now held by another watcher (or gone) means this one is the stray: touching it would keep the new owner's file alive and both would poll.
    if (!holdsLock(tg)) { log('watcher.lock is not mine: exit'); lost = true; stop(0); return }
    try { const now = new Date(); utimesSync(join(tg, 'watcher.lock'), now, now) } catch {
      // Gone between the check and the touch: the next beat finds it not mine.
    }
    const v = verdict({ fails, inflightMs: inflight === 0 ? 0 : Date.now() - inflight })
    if (v !== 'ok') { log(v === 'exit-hung' ? 'a tick has run 3 min: exit for a fresh start' : `${fails} failed ticks in a row: exit for a fresh start`); stop(1); return }
    if (o.pluginRoot === undefined) return
    const root = o.pluginRoot()
    const why = outdated({ root: o.root, version }, { root, version: versionOf(o.root) })
    renewing = why !== undefined && root !== undefined
    if (why !== undefined) { log(`${why}: exit for a fresh start`); stop(0) }
  }, 10000)
  const onSignal = (): void => { stop(0) }
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(sig, onSignal)
  const code = await done
  clearInterval(timer)
  clearInterval(beat)
  // Hand the lease to the chats now rather than in 30 s, but keep it a minute for the next watcher when this one leaves for new
  // code: an open chat still runs the old code and, once it leads, never gives the lease back (2026-12-23); a stray that lost the lock leaves the new owner's lease and lock alone.
  if (lost) { log(`stop, code ${code}`); return code }
  try { if (readFileSync(join(tg, 'polled'), 'utf8').split(' ')[1] === SESSION) writeFileSync(join(tg, 'polled'), `${renewing ? Date.now() + 60000 : 0} ${SESSION}`) } catch {
    // No lease.
  }
  rmSync(join(tg, 'watcher.lock'), { force: true })
  // A test gives its own api: no task of his is touched.
  if (renewing && process.platform === 'win32' && o.api === undefined) startAgain(process.pid)
  log(`stop, code ${code}`)
  return code
}

// ---- Task Scheduler ----

const xmlEsc = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
/** The task: at log on and every minute (IgnoreNew makes a running watcher skip it), in his session so screenshots work,
 *  no 72 h limit, normal priority (the default 7 is below normal and its children inherit it), no battery or idle stops. */
export function taskXml(o: { user: string; node: string; launcher: string; config: string; start: string }): string {
  const q = (s: string): string => `"${s}"`
  const args = `--headless ${q(o.node)} ${q(o.launcher)} --config ${q(o.config)}`
  const systemRoot = env('SystemRoot') === '' ? 'C:\\Windows' : env('SystemRoot')
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>makarasty-tools</Author><Description>Answers the owner's Telegram bot while no Claude chat is open. inbox.mts scheduler off removes it.</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger><Enabled>true</Enabled><UserId>${xmlEsc(o.user)}</UserId></LogonTrigger>
    <TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>${o.start}</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>${xmlEsc(o.user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEsc(join(systemRoot, 'System32', 'conhost.exe'))}</Command><Arguments>${xmlEsc(args)}</Arguments></Exec></Actions>
</Task>
`
}

const schtasks = (a: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync('schtasks', a, { encoding: 'utf8', windowsHide: true })
const ago = (ms: number): string => (ms < 120e3 ? `${Math.round(ms / 1000)} s` : ms < 7200e3 ? `${Math.round(ms / 60e3)} min` : `${Math.round(ms / 3600e3)} h`)
const readOr = (p: string, otherwise: string): string => { try { return readFileSync(p, 'utf8') } catch { return otherwise } }

/** `inbox.mts scheduler on|off|status`. */
export function schedulerCmd(sub: string | undefined, say: (s: string) => void = (s) => process.stdout.write(`${s}\n`)): number {
  const cfg = configDir()
  const base = join(cfg, 'makarasty')
  const tg = join(base, 'telegram')
  if (process.platform !== 'win32') { say('inbox: the scheduled watcher is Windows only; elsewhere the chats poll as before'); return 1 }
  if (sub === 'on') {
    const launcher = join(base, 'bin', 'tg-watch.mts')
    mkdirSync(dirname(launcher), { recursive: true })
    copyFileSync(join(here, 'tg-watch.mts'), launcher)
    // The compiled launcher before 2026-11-30 (tg-watch.mjs), which looked for watcher.mjs: the new task no longer runs it.
    // The .mjs -> .mts rename of 2026-12-01 once turned this into a delete of the launcher just copied above.
    rmSync(join(base, 'bin', 'tg-watch.mjs'), { force: true })
    const user = `${env('USERDOMAIN')}${env('USERDOMAIN') === '' ? '' : '\\'}${env('USERNAME')}`
    // The task reads the start as local time.
    const local = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19)
    const xml = taskXml({ user, node: process.execPath, launcher, config: cfg, start: local })
    const f = join(tmpdir(), `tg-watch-task-${process.pid}.xml`)
    // schtasks reads the XML as UTF-16.
    writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]))
    const c = schtasks(['/Create', '/TN', TASK, '/XML', f, '/F'])
    rmSync(f, { force: true })
    if (c.status !== 0) { say(`inbox: the task was not created: ${(c.stderr === '' ? c.stdout : c.stderr).trim()}`); return 1 }
    const r = schtasks(['/Run', '/TN', TASK])
    say(`inbox: scheduled task "${TASK}" created (at log on and every minute, hidden); ${r.status === 0 ? 'started now' : `not started now: ${(r.stderr === '' ? r.stdout : r.stderr).trim()}`}`)
    return 0
  }
  if (sub === 'off') {
    const had = schtasks(['/Query', '/TN', TASK]).status === 0
    if (had) { schtasks(['/End', '/TN', TASK]); schtasks(['/Delete', '/TN', TASK, '/F']) }
    // Only the watcher itself, by the pid in its lock: a reply it started finishes and is sent.
    const pid = lockOwner(tg)
    if (pid !== 0) { try { process.kill(pid) } catch {
      // Gone.
    } }
    try { if (readFileSync(join(tg, 'polled'), 'utf8').split(' ')[1] === SESSION) writeFileSync(join(tg, 'polled'), `0 ${SESSION}`) } catch {
      // No lease.
    }
    rmSync(join(tg, 'watcher.lock'), { force: true })
    rmSync(join(base, 'bin', 'tg-watch.mts'), { force: true })
    rmSync(join(base, 'bin', 'tg-watch.mjs'), { force: true })
    say(`inbox: ${had ? `scheduled task "${TASK}" removed` : 'no scheduled task'}${pid === 0 ? '' : `, watcher ${pid} stopped`}; the chats poll Telegram as before`)
    return 0
  }
  if (sub === 'status' || sub === undefined) {
    const q = schtasks(['/Query', '/TN', TASK, '/FO', 'LIST', '/V'])
    const field = (k: string): string | undefined => new RegExp(`^${k}:\\s*(.*)$`, 'imu').exec(q.stdout)?.[1]?.trim()
    const pid = lockOwner(tg)
    const [at = '0', who = ''] = readOr(join(tg, 'polled'), '0').split(' ')
    const lastok = Number(readOr(join(tg, 'lastok'), '0')) || 0
    say(q.status === 0 ? `task: ${field('Status') ?? '?'}, last run ${field('Last Run Time') ?? '?'}, last result ${field('Last Result') ?? '?'}` : 'task: none (`inbox.mts scheduler on` creates it)')
    say(`watcher: ${pid === 0 ? 'not running' : `running, pid ${pid}`}; inbox ${existsSync(join(base, 'inbox.on')) ? 'on' : 'off (nothing polls)'}`)
    say(`poll: lease ${who === '' ? '(none)' : who} ${Number(at) === 0 ? '' : `${ago(Date.now() - Number(at))} ago`}; last good poll ${lastok === 0 ? 'never' : `${ago(Date.now() - lastok)} ago`}`)
    const tail = readOr(join(tg, 'watcher.log'), '').trim().split('\n').slice(-3)
    if ((tail[0] ?? '') !== '') say(`log:\n  ${tail.join('\n  ')}`)
    return 0
  }
  say('inbox: scheduler on | off | status')
  return 2
}
