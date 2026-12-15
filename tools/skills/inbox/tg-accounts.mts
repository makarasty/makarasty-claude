// tg-accounts.mts - the subscription accounts the headless CLI calls run on: the Telegram turn, the watcher's explain
// call, inbox start's one-word turn and handoff's compact-old (owner, 2026-12-15: «Да, научи», so no call waits on a hand-switched login). `main` is the CLI's own login (no token kept
// here); every other account is one file under <config>/makarasty/accounts/<name>.json holding the long-lived token that
// `claude setup-token` prints, used as CLAUDE_CODE_OAUTH_TOKEN for that one process. The token is never printed or logged.
//   node inbox.mts account add <name> [--token-stdin]   login in the browser once (or the token on stdin), stored for the user only
//   node inbox.mts account list | remove <name> | reset <name>   reset: forget a limit or a failed login (also for main)
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { mainCli } from './cli.mts'
import { exec } from './tg-media.mts'
import type { Ran } from './tg-media.mts'
import { accountsDir, isObj, lockDown, num, readJson, retrySet, stateRead, stateWrite, str, tgDir, writeJson } from './tg-store.mts'
import type { AccountState } from './tg-store.mts'

export type Account = { name: string; token?: string; addedAt: number }
export const MAIN = 'main'
const NAME = /^[a-z0-9][a-z0-9_-]{0,20}$/u

export function accountsRead(): Account[] {
  const out: Account[] = [{ name: MAIN, addedAt: 0 }]
  let files: string[] = []
  try { files = readdirSync(accountsDir()).filter((f) => f.endsWith('.json')) } catch { return out }
  const found: Account[] = []
  for (const f of files) {
    const raw = readJson(join(accountsDir(), f))
    if (!isObj(raw)) continue
    const name = str(raw['name'])
    const token = str(raw['token'])
    if (name === undefined || token === undefined || !NAME.test(name) || name === MAIN) continue
    found.push({ name, token, addedAt: num(raw['addedAt']) ?? 0 })
  }
  // The order he named: main, then the accounts in the order they were added (dev before dev2).
  return [...out, ...found.sort((a, b) => a.addedAt - b.addedAt || a.name.localeCompare(b.name))]
}

/** The child's environment on that account: a token for another account, none for main; never an API key (it would bill the API, not the subscription). */
export function accountEnv(account: Account, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base }
  delete env['ANTHROPIC_API_KEY']
  delete env['ANTHROPIC_AUTH_TOKEN']
  delete env['CLAUDE_CODE_OAUTH_TOKEN']
  if (account.token !== undefined) env['CLAUDE_CODE_OAUTH_TOKEN'] = account.token
  return env
}

export const isAvailable = (state: AccountState | undefined, now: number): boolean => Math.max(state?.limitedUntil ?? 0, state?.badUntil ?? 0) <= now

// ---- reading a limit out of a result ----

const LIMIT_ANY = /(?:hit|reached|exceeded) your .{0,50}limit|usage limit|rate[_ ]limit|limit reached|"type"\s*:\s*"rate_limit_error"|API Error: 429/iu
// A bare 401 or 429 also sits in crash stacks (`claude:401:17`); only the API's own wording counts (2026-12-01).
const AUTH_BAD = /invalid (?:api key|x-api-key|bearer token|token)|authentication_error|please run \/login|not logged in|oauth token .{0,40}(?:expired|revoked|invalid)|invalid_grant|API Error: 401/iu

/** Whether a finished headless run says the account ran out of usage: the CLI's own words, never the model's talk about limits. */
export function isLimit(text: string, failed: boolean): boolean {
  return failed && LIMIT_ANY.test(text)
}
export const isAuthFailure = (text: string, failed: boolean): boolean => failed && AUTH_BAD.test(text)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

type Wall = { y: number; mo: number; d: number; h: number; mi: number }
function zoneOffsetMs(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(at))
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - Math.floor(at / 1000) * 1000
}
function wallToEpoch(w: Wall, zone: string | undefined): number {
  if (zone === undefined) return new Date(w.y, w.mo, w.d, w.h, w.mi).getTime()
  const guess = Date.UTC(w.y, w.mo, w.d, w.h, w.mi)
  const first = guess - zoneOffsetMs(guess, zone)
  return guess - zoneOffsetMs(first, zone)
}
function wallNow(now: number, zone: string | undefined): Wall & { wd: number } {
  if (zone === undefined) { const d = new Date(now); return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), wd: d.getDay() } }
  const shifted = new Date(now + zoneOffsetMs(now, zone))
  return { y: shifted.getUTCFullYear(), mo: shifted.getUTCMonth(), d: shifted.getUTCDate(), h: shifted.getUTCHours(), mi: shifted.getUTCMinutes(), wd: shifted.getUTCDay() }
}

function knownZone(zone: string | undefined): string | undefined {
  if (zone === undefined) return undefined
  try { return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone } catch { return undefined }
}

/** When the limit lifts, from "resets 2:30am (Europe/Kyiv)", "resets Dec 3 at 2am", "resets Mon 9:00 AM", or the old
 *  "...limit reached|1700000000"; undefined when the text names no time. */
export function parseReset(text: string, now: number): number | undefined {
  const epoch = /limit reached\|(\d{10})/iu.exec(text)?.[1]
  if (epoch !== undefined) return Number(epoch) * 1000
  const m = /resets?\s+(?:on\s+|at\s+)?(?:(?:(?<mon>[a-z]{3})[a-z]*\.?\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s*(?:at\s+)?)|(?<wd>mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*(?:at\s+)?)?(?<h>\d{1,2})(?::(?<mi>\d{2}))?\s*(?<ap>[ap]\.?m\.?)?(?:\s*\((?<zone>[^)]+)\))?/iu.exec(text)
  const g = m?.groups
  if (g?.['h'] === undefined) return undefined
  let hour = Number(g['h'])
  const ap = g['ap']?.toLowerCase().replace(/\./gu, '')
  if (ap === 'pm' && hour < 12) hour += 12
  if (ap === 'am' && hour === 12) hour = 0
  if (hour > 23) return undefined
  const minute = Number(g['mi'] ?? 0)
  const zone = knownZone(g['zone'])
  const today = wallNow(now, zone)
  const at = (y: number, mo: number, d: number): number => wallToEpoch({ y, mo, d, h: hour, mi: minute }, zone)
  const mon = g['mon'] === undefined ? -1 : MONTHS.indexOf(g['mon'].toLowerCase())
  if (mon >= 0 && g['day'] !== undefined) {
    const day = Number(g['day'])
    const thisYear = at(today.y, mon, day)
    return thisYear > now ? thisYear : at(today.y + 1, mon, day)
  }
  const wd = g['wd'] === undefined ? -1 : DAYS.indexOf(g['wd'].toLowerCase())
  if (wd >= 0) {
    let ahead = (wd - today.wd + 7) % 7
    let when = at(today.y, today.mo, today.d + ahead)
    if (when <= now) { ahead += 7; when = at(today.y, today.mo, today.d + ahead) }
    return when
  }
  const todayAt = at(today.y, today.mo, today.d)
  return todayAt > now ? todayAt : at(today.y, today.mo, today.d + 1)
}

// ---- running on the first account not at its limit ----

export const BAD_LOGIN_MS = 6 * 3600e3
export type Fall = { kind: 'limit'; until: number | undefined } | { kind: 'auth' }
type Skip = { name: string; until: number }
export type Across<R> =
  | { kind: 'done'; result: R; account: string; skipped: Skip | undefined }
  | { kind: 'all-limited'; name: string; until: number; result: R | undefined }

/** Whether a finished `claude -p --output-format json` run hit the account's limit or a dead login, from its JSON result, a 429 or stderr. */
export function fallOf(stdout: string, stderr: string, failed: boolean, now = Date.now()): Fall | undefined {
  let text = stdout.trim()
  let bad = failed
  let status429 = false
  try {
    const parsed: unknown = JSON.parse(stdout)
    if (isObj(parsed)) {
      text = str(parsed['result']) ?? ''
      status429 = num(parsed['api_error_status']) === 429
      bad = bad || parsed['is_error'] === true || status429
    }
  } catch {
    // Not JSON: the plain text stands.
  }
  const said = `${text}\n${stderr}`
  if (status429 || isLimit(said, bad)) return { kind: 'limit', until: parseReset(said, now) }
  return isAuthFailure(said, bad) ? { kind: 'auth' } : undefined
}

function mark(name: string, fall: Fall, now: number): number {
  const state = stateRead()
  const until = fall.kind === 'limit' ? (fall.until ?? now + 30 * 60e3) : now + BAD_LOGIN_MS
  state.accounts[name] = { ...state.accounts[name], ...(fall.kind === 'limit' ? { limitedUntil: until } : { badUntil: until }) }
  stateWrite(state)
  return until
}

function unmark(name: string): void {
  const state = stateRead()
  const s = state.accounts[name]
  if (s?.limitedUntil === undefined && s?.badUntil === undefined) return
  delete s.limitedUntil
  delete s.badUntil
  stateWrite(state)
}

/** `attempt` on main, then on each added account not marked limited or signed out, until a result `fall` does not call a
 *  limit or a dead login; each such account is marked in telegram/state.json, which every caller shares. `anyway`: when
 *  every account was skipped as marked, main is tried once all the same (he may have switched the CLI login by hand). */
export async function onAccounts<R>(attempt: (account: Account) => Promise<R>, fall: (result: R) => Fall | undefined, o: { forced?: string; anyway?: boolean } = {}): Promise<Across<R>> {
  const all = accountsRead()
  const first = o.forced === undefined ? undefined : all.find((a) => a.name === o.forced)
  const order = first === undefined ? all : [first, ...all.filter((a) => a !== first)]
  let skipped: Skip | undefined = undefined
  let last: R | undefined = undefined
  let tried = false
  const tryOn = async (account: Account): Promise<Across<R> | undefined> => {
    tried = true
    const result = await attempt(account)
    last = result
    const f = fall(result)
    if (f === undefined) { unmark(account.name); return { kind: 'done', result, account: account.name, skipped } }
    const until = mark(account.name, f, Date.now())
    skipped ??= { name: account.name, until }
    return undefined
  }
  for (const account of order) {
    const st = stateRead().accounts[account.name]
    if (!isAvailable(st, Date.now())) { skipped ??= { name: account.name, until: Math.max(st?.limitedUntil ?? 0, st?.badUntil ?? 0) }; continue }
    const done = await tryOn(account)
    if (done !== undefined) return done
  }
  const main = all[0]
  if (o.anyway === true && !tried && main !== undefined) {
    const done = await tryOn(main)
    if (done !== undefined) return done
  }
  const state = stateRead()
  let soonest: Skip | undefined = undefined
  for (const a of all) {
    const st = state.accounts[a.name]
    const until = Math.max(st?.limitedUntil ?? 0, st?.badUntil ?? 0)
    if (soonest === undefined || until < soonest.until) soonest = { name: a.name, until }
  }
  return { kind: 'all-limited', name: soonest?.name ?? MAIN, until: soonest?.until ?? Date.now() + 3600e3, result: last }
}

/** One headless CLI call on the first free account; with no account added, the CLI login exactly as before. */
export function cliOnAccounts(exe: string, args: readonly string[], o: { cwd?: string; stdin?: string; timeoutMs: number }): Promise<Across<Ran>> {
  return onAccounts((a) => exec(exe, args, { ...o, env: accountEnv(a) }), (r) => fallOf(r.stdout, r.stderr, r.failed || r.timedOut || r.code !== 0), { anyway: true })
}

// ---- the commands ----

const say = (line: string): void => { process.stdout.write(`${line}\n`) }
const fail = (line: string): number => { process.stderr.write(`inbox: ${line}\n`); return 2 }
// eslint-disable-next-line no-control-regex
const ANSI = /\u001B\[[0-9;?]*[A-Za-z]/gu
const TOKEN = /sk-ant-[A-Za-z0-9_-]{20,}/u

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let buf = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (d: string) => { buf += d })
    process.stdin.on('end', () => { resolve(buf) })
    process.stdin.on('error', () => { resolve(buf) })
  })
}

/** Without echo: the token pasted by hand when `setup-token` printed it where this process could not read it. */
function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    process.stderr.write(prompt)
    const input = process.stdin
    if (!input.isTTY) { void readStdin().then((t) => { resolve(t) }); return }
    input.setRawMode(true)
    input.resume()
    input.setEncoding('utf8')
    let buf = ''
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') { input.setRawMode(false); input.pause(); input.off('data', onData); process.stderr.write('\n'); resolve(buf); return }
        if (ch === '\u0003') { input.setRawMode(false); process.exit(130) }
        if (ch === '\u007F' || ch === '\b') buf = buf.slice(0, -1)
        else buf += ch
      }
    }
    input.on('data', onData)
  })
}

/** `claude setup-token`: the browser login is the person's; its output is read for the token and never echoed. */
function captureToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const exe = mainCli()
    const [bin, args] = /\.m[jt]s$/u.test(exe) ? [process.execPath, [exe, 'setup-token']] : [exe, ['setup-token']]
    const env = accountEnv({ name: MAIN, addedAt: 0 })
    const child = spawn(bin ?? exe, args, { stdio: ['inherit', 'pipe', 'inherit'], env, windowsHide: false })
    let out = ''
    child.stdout.on('data', (d: Buffer) => { out += d.toString('utf8') })
    child.on('error', () => { resolve(undefined) })
    child.on('close', () => { resolve(TOKEN.exec(out.replace(ANSI, ''))?.[0]) })
  })
}

/** Messages the turn parked until a limit lifts (`until` = reset + 20 s) would wait hours after a reset: they are freed and the poller told to come now (2026-12-01). */
function freeParked(): void {
  const dir = join(tgDir(), 'inbound')
  let files: string[] = []
  try { files = readdirSync(dir).filter((f) => f.endsWith('.json')) } catch { return }
  let freed = false
  for (const f of files) {
    const rec = readJson(join(dir, f))
    if (!isObj(rec) || rec['done'] !== undefined || rec['until'] === undefined) continue
    delete rec['until']
    writeJson(join(dir, f), rec)
    freed = true
  }
  if (freed) retrySet(Date.now())
}

function clearMarks(name: string): void {
  const state = stateRead()
  const s = state.accounts[name]
  if (s === undefined) return
  delete s.badUntil
  delete s.limitedUntil
  stateWrite(state)
  freeParked()
}

async function addAccount(name: string | undefined, flags: readonly string[]): Promise<number> {
  if (name === undefined || !NAME.test(name) || name === MAIN) return fail(`account add <name>: a name of lowercase letters, digits, - or _ (not "${MAIN}", that is the CLI's own login)`)
  let token: string | undefined = undefined
  if (flags.includes('--token-stdin')) token = TOKEN.exec(await readStdin())?.[0]
  else {
    say(`inbox: signing in the account "${name}": log in to THAT account in the browser that opens (the token is kept, never shown)`)
    token = await captureToken()
    token ??= TOKEN.exec(await readHidden('inbox: the token was not read from the login; paste the sk-ant-... token it printed (not shown as you type): '))?.[0]
  }
  if (token === undefined) return fail('no token read: nothing stored')
  mkdirSync(accountsDir(), { recursive: true })
  const file = join(accountsDir(), `${name}.json`)
  const was = accountsRead().find((a) => a.name === name)
  writeJson(file, { name, token, addedAt: was?.addedAt ?? Date.now() }, true)
  lockDown(file)
  // A fresh token must not stay skipped for the hours the old one was marked bad or limited (2026-12-01).
  clearMarks(name)
  say(`inbox: account "${name}" stored (${file}, readable by you only). The Telegram turn tries main first, then the accounts in the order they were added.`)
  return 0
}

const when = (at: number): string => new Date(at).toLocaleString('ru-RU', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })

export function accountList(now = Date.now()): string[] {
  const state = stateRead()
  return accountsRead().map((a) => {
    const s = state.accounts[a.name]
    const limited = Math.max(s?.limitedUntil ?? 0, s?.badUntil ?? 0)
    const status = limited > now ? `${(s?.badUntil ?? 0) > now ? 'login failed' : 'limited'} until ${when(limited)}` : s?.lastOk === undefined ? 'not used yet' : `ok, last answered ${when(s.lastOk)}`
    return `${a.name}${a.token === undefined ? ' (the CLI login)' : ''}: ${status}`
  })
}

/** `inbox.mts account add|list|remove|reset`. */
function accountSync(sub: string | undefined, rest: readonly string[]): number {
  if (sub === 'list' || sub === undefined) { for (const line of accountList()) say(line); return 0 }
  if (sub === 'remove') {
    const name = rest[0]
    if (name === undefined || !NAME.test(name)) return fail('account remove <name>')
    const file = join(accountsDir(), `${name}.json`)
    if (!existsSync(file)) return fail(`no account "${name}"`)
    rmSync(file, { force: true })
    say(`inbox: account "${name}" removed`)
    return 0
  }
  if (sub === 'reset') {
    const name = rest[0]
    if (name === undefined || !accountsRead().some((a) => a.name === name)) return fail('account reset <name>')
    clearMarks(name)
    say(`inbox: account "${name}": limit and failed-login marks cleared`)
    return 0
  }
  return fail('account add <name> | list | remove <name> | reset <name>')
}

export function accountCmd(sub: string | undefined, rest: readonly string[]): Promise<number> {
  return sub === 'add' ? addAccount(rest[0], rest.slice(1)) : Promise.resolve(accountSync(sub, rest))
}
