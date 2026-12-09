// kaguya-cli.mts - what the kaguya skill runs in a chat: the verdict of a check started by hand, or the last verdicts.
//
//   node kaguya-cli.mts wait   waits (up to 5 min) for the verdict of the check the skill call just started, prints it
//   node kaguya-cli.mts why    prints this chat's last three verdicts from the log
//
// The hook (kaguya.ts) does the judging; this only reads its log, <config>/makarasty/kaguya/<project>/.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const env = (k: string): string => process.env[k] ?? ''
const sid = env('CLAUDE_CODE_SESSION_ID')
const root = (): string => {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', windowsHide: true, timeout: 5000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  const common = r.status === 0 ? r.stdout.trim() : ''
  return /[\\/]\.git$/u.test(common) ? dirname(common) : process.cwd()
}
// MAKARASTY_KAGUYA_DIR replaces <config>/makarasty/kaguya, as in the hook (kaguya.ts): a test or a replay has its own ledger
const dir = join(env('MAKARASTY_KAGUYA_DIR') || join(env('CLAUDE_CONFIG_DIR') || join(homedir(), '.claude'), 'makarasty', 'kaguya'), basename(root()).replace(/[^\w.-]/gu, '_'))

type Line = Record<string, unknown>
const parse = (t: string): Line => { const v: unknown = JSON.parse(t); return typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v)) : {} }
const t = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const show = (l: Line): string => {
  const demands: unknown[] = Array.isArray(l['demands']) ? l['demands'] : []
  return [`${t(l['verdict']) || '?'} (${t(l['trigger'])}, ${t(l['seconds']) || '?'} s): ${t(l['why']) || t(l['fail'])}`,
    ...demands.map((d, i) => { const x: Line = typeof d === 'object' && d !== null ? Object.fromEntries(Object.entries(d)) : {}; return `${i + 1}. ${t(x['do'])} | proof: ${t(x['proof'])}` }),
    ...(t(l['question']) === '' ? [] : [`Question: ${t(l['question'])}`]), ...(t(l['offer']) === '' ? [] : [`Offer: ${t(l['offer'])}`])].join('\n')
}
const sleep = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }

const cmd = process.argv[2]
if (sid === '') { console.error('kaguya: CLAUDE_CODE_SESSION_ID is not set: run this from the chat'); process.exit(2) }
if (cmd === 'wait') {
  const f = join(dir, 'manual', `${sid.slice(0, 8)}.json`)
  const t0 = Date.now() - 30e3 // the hook may have started a moment before this command
  for (const end = Date.now() + 5 * 60e3; Date.now() < end;) {
    if (existsSync(f) && statSync(f).mtimeMs > t0) { console.log(show(parse(readFileSync(f, 'utf8')))); process.exit(0) }
    sleep(5e3)
  }
  console.log('kaguya: no verdict in 5 min (the model call may have failed; it never holds the chat). `why` shows the log.')
} else if (cmd === 'why') {
  const vd = join(dir, 'verdicts')
  const mine = existsSync(vd) ? readdirSync(vd).filter((n) => n.includes(`-${sid.slice(0, 8)}-`)).sort().slice(-3) : []
  console.log(mine.length ? mine.map((n) => show(parse(readFileSync(join(vd, n), 'utf8')))).join('\n\n') : 'kaguya: no verdict for this chat yet')
} else console.error('usage: kaguya-cli.mts wait | why')
