// Work on another Claude account from any chat, with no app window: a worker is a headless `claude -p` run signed in to that account.
// Usage: node account.mts list                                       the accounts, their sign-in, the last known weekly use
//        node account.mts run <account> <folder> <name> <brief.md> [--model <id>] [--effort <level>]   start it, wait, print its answer
//        node account.mts say <worker id> <message.md>               a finished worker goes on with this message, on its own account
//        node account.mts setup <account>                            make the account's folder; prints the one sign-in command
// `run` and `say` belong in a background command: its end wakes the chat that started them, so no address and no second chat is needed.
// Exit: 0 answered, 1 the worker failed, 2 usage or account not ready.
//
// An account is a config folder: ~/.claude is "main", ~/.claude-<name> any other. The other folders keep their own sign-in and link the rest
// (session list, history, plugins, skills) to ~/.claude, so ListAgents and SendMessage see workers and app chats of every account [M149].
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync, lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asRec, isRec, parse, str } from '../lib/json.mts'

const home = process.env['ACCOUNT_HOME'] ?? homedir()
const main = join(home, '.claude')
const LINKED = ['sessions', 'projects', 'plugins', 'skills', 'makarasty'] as const
const NAME = /^[a-z0-9][a-z0-9-]{0,30}$/u

const say = (s: string): void => { console.log(s) }
const readJson = (f: string): Record<string, unknown> => {
  try { return asRec(JSON.parse(readFileSync(f, 'utf8'))) } catch { return {} }
}

export const configOf = (account: string): string => (account === 'main' ? main : join(home, `.claude-${account}`))
const signedIn = (dir: string): boolean => existsSync(join(dir, '.credentials.json'))

export function accounts(): string[] {
  const more = readdirSync(home).flatMap((d) => /^\.claude-([a-z0-9][a-z0-9-]*)$/u.exec(d)?.[1] ?? [])
  return ['main', ...more]
}

/** The app hands its own sign-in and chat ids to every child; a worker that inherits them runs on this chat's account. */
export function workerEnv(env: NodeJS.ProcessEnv, account: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(env)) if (!/^(?:CLAUDE|ANTHROPIC)/iu.test(k)) out[k] = v
  // main without CLAUDE_CONFIG_DIR: with it, the CLI looks for its state file inside the folder instead of beside it
  if (account !== 'main') out['CLAUDE_CONFIG_DIR'] = configOf(account)
  out['MAKARASTY_WORKER'] = account
  // Its last message is the answer the starter reads: a follow-up asked for at the end of the turn would replace it.
  out['MAKARASTY_TURN_END'] = 'off'
  return out
}

interface Worker { readonly id: string; readonly account: string; readonly folder: string; readonly name: string; readonly model: string; readonly effort: string }

export function argsFor(w: Worker, resume: boolean): string[] {
  return ['-p', ...(resume ? ['--resume', w.id] : ['--session-id', w.id]), '--name', w.name, '--output-format', 'json', '--permission-mode', 'auto', '--permission-prompts', 'none',
    ...(w.model === '' ? [] : ['--model', w.model]), ...(w.effort === '' ? [] : ['--effort', w.effort]),
    ...(w.account === 'main' ? [] : ['--settings', join(main, 'settings.json')])]
}

/** What the run printed: its last JSON object with a result, or nothing when it died before one. */
export function answerOf(out: string): { ok: boolean; text: string } | undefined {
  for (const l of out.trim().split('\n').reverse()) {
    const j = parse(l)
    const r = Array.isArray(j) ? j.filter(isRec).findLast((x) => x['type'] === 'result') : j
    if (isRec(r) && r['type'] === 'result') return { ok: r['is_error'] !== true, text: str(r['result']) || str(r['subtype']) }
  }
  return undefined
}

const dirOf = (): string => join(main, 'makarasty', 'workers')

function go(w: Worker, prompt: string, resume: boolean): Promise<number> {
  const dir = configOf(w.account)
  if (!signedIn(dir)) { say(`account: ${w.account} has no sign-in; run: node account.mts setup ${w.account}`); return Promise.resolve(2) }
  mkdirSync(dirOf(), { recursive: true })
  writeFileSync(join(dirOf(), `${w.id}.json`), JSON.stringify(w))
  say(`account: worker ${w.id} "${w.name}" on ${w.account}; while it works: SendMessage to its name; after: account.mts say ${w.id} <file>`)
  const bin = process.env['ACCOUNT_CLI']
  const [exe, pre] = bin === undefined ? ['claude', []] : [process.execPath, [bin]]
  return new Promise((done) => {
    const p = spawn(exe, [...pre, ...argsFor(w, resume)], { cwd: w.folder, env: workerEnv(process.env, w.account), windowsHide: true })
    let out = ''
    let err = ''
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.stderr.on('data', (d: Buffer) => { err += d.toString() })
    p.on('error', (e) => { say(`account: the worker did not start: ${e.message}`); done(1) })
    p.on('close', () => {
      const a = answerOf(out)
      say(a === undefined ? `account: the worker ended without an answer: ${(err || out).trim().slice(-800)}` : a.text)
      done(a?.ok === true ? 0 : 1)
    })
    p.stdin.end(prompt)
  })
}

function setup(account: string): number {
  if (!NAME.test(account) || account === 'main') { say('account: a name of small letters, digits and "-", not "main"'); return 2 }
  const dir = configOf(account)
  mkdirSync(dir, { recursive: true })
  for (const d of LINKED) {
    const p = join(dir, d)
    const at = lstatSync(p, { throwIfNoEntry: false })
    if (at?.isSymbolicLink() === true) continue
    // kept beside it, never merged or removed: it can hold runs of this account
    if (at !== undefined) renameSync(p, `${p}.own`)
    symlinkSync(join(main, d), p, 'junction')
  }
  const rules = join(dir, 'CLAUDE.md')
  if (!existsSync(rules)) writeFileSync(rules, `@${join(main, 'CLAUDE.md').replaceAll('\\', '/')}\n`)
  say(signedIn(dir) ? `account: ${account} is ready`
    : `account: ${account} needs one sign-in by the person, in PowerShell:\n$env:CLAUDE_CONFIG_DIR="${dir}"; claude auth login; Remove-Item Env:CLAUDE_CONFIG_DIR`)
  return 0
}

function list(): number {
  for (const a of accounts()) {
    const dir = configOf(a)
    const state = readJson(a === 'main' ? join(home, '.claude.json') : join(dir, '.claude.json'))
    const who = str(asRec(state['oauthAccount'])['emailAddress'])
    const use = asRec(state['cachedUsageUtilization'])
    const week = asRec(asRec(use['utilization'])['seven_day'])['utilization']
    const at = use['fetchedAtMs']
    say(`${a}: ${signedIn(dir) ? who || 'signed in' : 'not signed in'}` +
      (typeof week === 'number' && typeof at === 'number' ? `, week ${week}% used (seen ${new Date(at).toISOString().slice(0, 16)}Z)` : ''))
  }
  return 0
}

const flag = (args: readonly string[], n: string): string => { const i = args.indexOf(n); return i < 0 ? '' : args[i + 1] ?? '' }

function cli(args: readonly string[]): number | Promise<number> {
  const [cmd = '', a = '', b = '', c = '', d = ''] = args
  if (cmd === 'list') return list()
  if (cmd === 'setup') return setup(a)
  if ((cmd === 'run' || cmd === 'say') && process.env['MAKARASTY_WORKER'] !== undefined) { say('account: a worker starts no workers; put the need in your answer'); return 2 }
  if (cmd === 'run' && d !== '' && existsSync(d)) {
    if (!accounts().includes(a)) { say(`account: no account "${a}"; there are ${accounts().join(', ')}`); return 2 }
    if (!existsSync(b)) { say(`account: no folder ${b}`); return 2 }
    return go({ id: randomUUID(), account: a, folder: resolve(b), name: c, model: flag(args, '--model'), effort: flag(args, '--effort') }, readFileSync(d, 'utf8'), false)
  }
  if (cmd === 'say' && b !== '' && existsSync(b)) {
    const w = readJson(join(dirOf(), `${a.replaceAll(/[^0-9a-f-]/gu, '')}.json`))
    if (str(w['id']) === '') { say(`account: no worker ${a}`); return 2 }
    return go({ id: str(w['id']), account: str(w['account']), folder: str(w['folder']), name: str(w['name']), model: str(w['model']), effort: str(w['effort']) }, readFileSync(b, 'utf8'), true)
  }
  say('usage: account.mts list | setup <account> | run <account> <folder> <name> <brief.md> [--model id] [--effort level] | say <worker id> <message.md>')
  return 2
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await cli(process.argv.slice(2))
