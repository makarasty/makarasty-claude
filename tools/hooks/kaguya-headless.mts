// kaguya-headless.mts - the first build's Kaguya judge, behind MAKARASTY_KAGUYA_RUNNER=headless (the default is the
// in-process reading in kaguya.ts; the A/B of 2026-12-07 is [M103]): the agent agents/kaguya.md as a detached headless
// `claude -p` with read-only tools, verdict to <config>/makarasty/kaguya/<project>/ledger.md. Nothing reaches the chat.
//
//   node kaguya-headless.mts start          stdin {session_id, transcript_path, cwd, trigger, cutoffText?}: queue, exit
//   node kaguya-headless.mts run <job.json> the detached run itself
//   node kaguya-headless.mts now            the turn before this chat's last «кагуя» prompt, in the foreground
//   node kaguya-headless.mts case <file>    the A/B arm: one case file as the material, no transcript or repository;
//                                           prints {seconds, peakMB, turns, cost, result} (peak working set of the CLI)
//
// Why headless and not a subagent: a subagent's result wakes the chat that owns it, and shadow must not reach the chat.
// Measured 2026-12-07 on the owner's box: a `claude -p --safe-mode` Opus high run that reads one file takes 7 s and
// 215 MB peak; the real runs' time is in each ledger entry. `--safe-mode` keeps the person's plugins and hooks out of
// the child, so the child's own turn end can never start another check.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fieldsOf } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.ts'

const env = (k: string): string => process.env[k] ?? ''
const self = fileURLToPath(import.meta.url)
export const configDir = (): string => env('CLAUDE_CONFIG_DIR') || join(homedir(), '.claude')
export const kaguyaDir = (): string => join(configDir(), 'makarasty', 'kaguya')

// The skill's call: the turn before it is the one judged (the hook's doubt words come in the job as `cutoff`).
export const KAGUYA = /(?<![a-zа-яё])кагуя|kaguya/iu

export type Entry = { kind: 'owner' | 'start' | 'text' | 'tool' | 'result'; text: string; at: string; uuid: string }
const rec = fieldsOf
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const blockText = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => str(rec(b)['text'])).join('\n') : '')

// The app's own events that start a turn in the person's place.
const MACHINE = /^\s*<(side-sessions-event|ci-monitor-event|task-notification)\b/u
/** The main chain of a transcript, in order: the person's words, machine turn starts, the chat's text, tool calls and their output. */
export function entries(lines: readonly string[]): Entry[] {
  const out: Entry[] = []
  for (const l of lines) {
    let o: Record<string, unknown>
    try { o = rec(JSON.parse(l)) } catch { continue }
    if (o['isSidechain'] === true || o['isMeta'] === true) continue
    const at = str(o['timestamp']), uuid = str(o['uuid'])
    const c = rec(o['message'])['content']
    if (o['type'] === 'user') {
      const parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c.map(rec) : []
      for (const b of parts) {
        if (b['type'] === 'tool_result') out.push({ kind: 'result', text: blockText(b['content']), at, uuid })
        else if (b['type'] === 'text') {
          const raw = str(b['text']), own = ownWords(raw).trim()
          out.push(own !== '' && !PLUGIN_FRAME.test(raw) && !MACHINE.test(raw) ? { kind: 'owner', text: own, at, uuid } : { kind: 'start', text: raw, at, uuid })
        }
      }
    } else if (o['type'] === 'assistant' && Array.isArray(c)) {
      for (const b of c.map(rec)) {
        if (b['type'] === 'text' && str(b['text']).trim() !== '') out.push({ kind: 'text', text: str(b['text']), at, uuid })
        else if (b['type'] === 'tool_use') out.push({ kind: 'tool', text: `${str(b['name'])} ${JSON.stringify(b['input'] ?? {})}`, at, uuid })
      }
    }
  }
  return out
}

// The skill's slash command is a machine turn start whose own words may be empty: its command name marks it.
// The hook's doubt cut is the prompt's own words, exactly as the hook read them (ownWords, trimmed): any language.
const asked = (e: Entry | undefined, cutoff: RegExp | string): boolean =>
  e !== undefined && ((e.kind === 'owner' && (typeof cutoff === 'string' ? e.text === cutoff : cutoff.test(e.text))) || (e.kind === 'start' && /<command-name>[^<]*kaguya/iu.test(e.text)))
/** The turn to judge: from the person's last message to the end, or, with `cutoff`, up to his last message that matches it. */
export function span(all: readonly Entry[], cutoff?: RegExp | string): { start: number; end: number } {
  let end = all.length
  if (cutoff !== undefined) for (let i = all.length - 1; i >= 0; i--) if (asked(all[i], cutoff)) { end = i; break }
  let start = 0
  for (let i = end - 1; i >= 0; i--) if (all[i]?.kind === 'owner') { start = i; break }
  return { start, end }
}

const cap = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)} …[${s.length - n} chars cut]` : s)
const TURN_MAX = 90000
/** The material Kaguya reads first: the person's words in this session, then the judged turn, then its last report. */
export function material(all: readonly Entry[], s: { start: number; end: number }, head: string): string {
  const owner = all.slice(0, s.end).filter((e) => e.kind === 'owner')
  const words = owner.slice(-12).map((e) => `### ${e.at}\n${cap(e.text, e === owner[0] ? 8000 : 2500)}`).join('\n\n')
  const turn = all.slice(s.start + 1, s.end)
  const tag = { owner: 'OWNER', start: 'EVENT', text: 'SAID', tool: 'CALL', result: 'OUT' } as const
  let body = turn.map((e) => `[${tag[e.kind]}] ${cap(e.text.trim(), e.kind === 'text' ? 6000 : e.kind === 'result' ? 1500 : 600)}`).join('\n')
  if (body.length > TURN_MAX) body = `${body.slice(0, 20000)}\n\n…[${body.length - TURN_MAX} chars of the middle cut: Grep the transcript for them]…\n\n${body.slice(body.length - (TURN_MAX - 20000))}`
  const lastTool = turn.map((e) => e.kind).lastIndexOf('tool')
  const tail = turn.slice(lastTool + 1).filter((e) => e.kind === 'text').map((e) => e.text).join('\n\n')
  const report = tail === '' ? (turn.filter((e) => e.kind === 'text').at(-1)?.text ?? '') : tail
  return `${head}\n\n## The owner's messages in this session (oldest first, the first one may be a brief from another session)\n\n${words || '(none found)'}\n\n` +
    `## The judged turn, after the owner's message "${cap(all[s.start]?.text.replace(/\s+/gu, ' ') ?? '', 200)}" (${all[s.start]?.at ?? '?'})\n\n${body || '(empty)'}\n\n## The report it ends with\n\n${report || '(no text)'}\n`
}

export type Verdict = { verdict: 'PASS' | 'SEND_BACK' | 'ESCALATE' | 'ERROR'; body: string }
/** The verdict block of the model's answer: from its VERDICT line on. Anything else is an ERROR with the text kept. */
export function parseVerdict(text: string): Verdict {
  const m = /^\s*\**VERDICT:?\**\s*:?\s*\**(PASS|SEND_BACK|ESCALATE)\b/mu.exec(text)
  const kind = (['PASS', 'SEND_BACK', 'ESCALATE'] as const).find((k) => k === m?.[1])
  if (m === null || kind === undefined) return { verdict: 'ERROR', body: cap(text.trim() || '(no answer)', 2000) }
  return { verdict: kind, body: text.slice(m.index).replace(/^```\s*$/gmu, '').trim() }
}

/** The project a folder belongs to: the main checkout's name, so a worktree writes to the same ledger. */
export function projectOf(cwd: string): string {
  const r = spawnSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', windowsHide: true, timeout: 10000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  const common = r.status === 0 ? r.stdout.trim() : ''
  const name = common !== '' && /[\\/]\.git$/u.test(common) ? basename(dirname(common)) : basename(cwd)
  return name.replace(/[^\w.-]/gu, '_') || 'unknown'
}

export function ledgerEntry(at: Date, v: Verdict, job: Job, extra: string): string {
  const stamp = at.toISOString().replace('T', ' ').slice(0, 16)
  return `\n## ${stamp} · ${v.verdict} · session ${job.session_id.slice(0, 8)} · ${job.trigger} · claims done: ${claimOf(v.body)}\n\n` +
    `Session: ${job.session_id}\nTranscript: ${job.transcript_path}\nSignals: ${job.signals ?? '-'}\n\n${mask(v.body)}\n\n_${mask(extra)}_\n`
}

// A job as `start` takes it from the hook (or a file): the fields it needs, checked, or undefined.
export function jobOf(v: unknown): Job | undefined {
  const o = fieldsOf(v)
  const [sid, tp, cwd] = [str(o['session_id']), str(o['transcript_path']), str(o['cwd'])]
  if (!/^[\w-]+$/u.test(sid) || tp === '' || cwd === '') return undefined
  const d = o['delayMs']
  return { session_id: sid, transcript_path: tp, cwd, trigger: str(o['trigger']) || 'stop', cutoff: str(o['cutoff']), cutoffText: str(o['cutoffText']), signals: str(o['signals']), ...(typeof d === 'number' ? { delayMs: d } : {}) }
}
type Job = { session_id: string; transcript_path: string; cwd: string; trigger: string; cutoff?: string; cutoffText?: string; signals?: string; at?: string; delayMs?: number }

// What may never sit in a ledger or a material file in clear: keys and tokens, and the shapes of a person's data the
// owner's projects hold (e-mail, phone, US SSN, Medicare MBI). Names cannot be matched; the prompt keeps them out.
const MASKS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu, '<private key>'],
  [/\b(sk-(?:ant-|proj-)?[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abpr]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|\d{6,}:[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/gu, '<key>'],
  [/\b(bearer|authorization|api[_-]?key|token|secret|password|passwd|pwd)(["']?\s*[:=]\s*["']?)[^\s"',;]{8,}/giu, '$1$2<secret>'],
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/gu, '<email>'],
  [/\b\d{3}-\d{2}-\d{4}\b/gu, '<ssn>'],
  [/\b[1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y]{2}\d{2}\b/gu, '<member id>'],
  // phones: international with a +, or the US 3-3-4 shapes; never an ISO date (4-2-2) or a hash
  [/(?<![\w+])\+\d{1,3}[ -]?\(?\d{2,4}\)?[ -]?\d{3}[ -]?\d{2,4}(?:[ -]?\d{2})?(?!\w)|\(\d{3}\) ?\d{3}-\d{4}\b|\b\d{3}[-.]\d{3}[-.]\d{4}\b/gu, '<phone>'],
]
/** The text with every key and personal-data shape replaced by its tag. */
export function mask(text: string): string {
  let t = text
  for (const [re, to] of MASKS) t = t.replace(re, to)
  return t
}
const SLOTS = Number(env('KAGUYA_SLOTS')) || 3
const RUN_MS = Number(env('KAGUYA_RUN_MS')) || 20 * 60e3
const sleep = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
const WAIT_MS = Number(env('KAGUYA_WAIT_MS')) || 30 * 60e3
const POLL_MS = Math.min(15e3, Math.max(100, WAIT_MS / 20))
// At most SLOTS runs at once over every chat on the box; a slot older than a run's kill limit is a dead run's.
// A run that finds no slot within WAIT_MS is dropped with a ledger line: a burst never piles up model runs.
function takeSlot(dir: string): string | undefined {
  mkdirSync(dir, { recursive: true })
  for (const end = Date.now() + WAIT_MS; Date.now() < end;) {
    for (let i = 0; i < SLOTS; i++) {
      const f = join(dir, `slot-${i}`)
      try { if (Date.now() - statSync(f).mtimeMs > RUN_MS + 60e3) unlinkSync(f) } catch { /* free */ }
      try { closeSync(openSync(f, 'wx')); writeFileSync(f, String(process.pid)); return f } catch { /* taken */ }
    }
    sleep(POLL_MS)
  }
  return undefined
}

// KAGUYA_CLAUDE stands in for the CLI in the selftest (a .mts run by node); the app's own CLI signs in as the chat's account.
function claudeArgv(): [string, ...string[]] {
  const exe = env('KAGUYA_CLAUDE') || env('CLAUDE_CODE_EXECPATH') || 'claude'
  return /\.m?[jt]s$/u.test(exe) ? [process.execPath, exe] : [exe]
}
// Whether Kaguya found the turn really handed work over as finished: a week of these tells a wrong trigger from a wrong
// verdict (owner, 2026-12-07).
export const claimOf = (body: string): 'yes' | 'no' | '?' => {
  const m = /^\s*TURN CLAIMS DONE:\s*(YES|NO)\b/imu.exec(body)?.[1]?.toLowerCase()
  return m === 'yes' || m === 'no' ? m : '?'
}

/** One judged turn, start to ledger. Returns the verdict text it wrote, or why it skipped. */
export function judge(job: Job, opts: { force?: boolean } = {}): string {
  if (!existsSync(job.transcript_path)) return `kaguya: no transcript at ${job.transcript_path}`
  const all = entries(readFileSync(job.transcript_path, 'utf8').split('\n'))
  const s = span(all, job.cutoffText !== undefined && job.cutoffText !== '' ? job.cutoffText : job.cutoff !== undefined && job.cutoff !== '' ? new RegExp(job.cutoff, 'iu') : undefined)
  if (s.end - s.start < 2) return 'kaguya: the turn is empty'
  const project = projectOf(job.cwd)
  const pdir = join(kaguyaDir(), project)
  const turns = join(pdir, 'turns')
  mkdirSync(turns, { recursive: true })
  const key = `${job.session_id.slice(0, 8)}-${(all[s.end - 1]?.uuid ?? 'x').slice(0, 8)}`
  const verdictFile = join(turns, `${key}.verdict.md`)
  if (existsSync(verdictFile) && opts.force !== true) return `kaguya: this turn was judged already: ${verdictFile}`
  const ledger = join(pdir, 'ledger.md')
  const head = `# Material for Kaguya\n\nSession: ${job.session_id}\nProject: ${project}\nRepository: ${job.cwd}\nTurn started: ${all[s.start]?.at ?? '?'}\nTrigger: ${job.trigger}`
  const mat = join(turns, `${key}.material.md`)
  writeFileSync(mat, mask(material(all, s, head)))
  const rules = [join(configDir(), 'CLAUDE.md'), join(job.cwd, 'CLAUDE.md')].filter((f) => existsSync(f))
  const brief = `Judge this turn. Today is ${new Date().toISOString().slice(0, 10)}.\n` +
    `Material (read it whole first): ${mat}\n` +
    `Full session transcript (Grep only, never read whole): ${job.transcript_path}\n` +
    `Repository: ${job.cwd} (git and gh only, read-only). The turn started at ${all[s.start]?.at ?? '?'}: \`git log --since=<that time>\` lists its commits.\n` +
    `Owner's rule files: ${rules.join(', ') || 'none found'}\n` +
    `Area ledger (earlier verdicts on this project, newest last; may not exist yet): ${ledger}\n` +
    'End with the output format of your instructions.'
  const agent = readFileSync(join(dirname(self), '..', 'agents', 'kaguya.md'), 'utf8').replace(/^---[\s\S]*?\n---\s*\n/u, '')
  const sys = join(kaguyaDir(), 'prompt.md')
  writeFileSync(sys, agent)
  const slot = takeSlot(join(kaguyaDir(), 'slots'))
  if (slot === undefined) {
    const skipped: Verdict = { verdict: 'ERROR', body: `SKIPPED: ${SLOTS} runs were busy for ${Math.round(WAIT_MS / 60e3)} min; this turn was not judged.` }
    appendFileSync(ledger, ledgerEntry(new Date(), skipped, job, `material ${mat}`))
    return skipped.body
  }
  const t0 = Date.now()
  let out = '', meta = ''
  try {
    const [bin, ...pre] = claudeArgv()
    const r = spawnSync(bin, [...pre, '-p', '--model', 'opus', '--effort', 'high', '--safe-mode', '--no-session-persistence', '--strict-mcp-config',
      '--append-system-prompt-file', sys, '--add-dir', configDir(), '--tools', 'Read,Grep,Glob,Bash,WebFetch,WebSearch',
      '--allowedTools', 'Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'Bash(git:*)', 'Bash(GIT_OPTIONAL_LOCKS=0 git:*)', 'Bash(gh:*)', '--output-format', 'json'],
    { cwd: job.cwd, input: brief, encoding: 'utf8', timeout: RUN_MS, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, MAKARASTY_KAGUYA: 'off', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', GIT_OPTIONAL_LOCKS: '0' } })
    try {
      const j = rec(JSON.parse(r.stdout))
      out = str(j['result'])
      const turnsN = j['num_turns']
      meta = `turns ${typeof turnsN === 'number' ? turnsN : '?'}, api-equivalent $${Number(j['total_cost_usd'] ?? 0).toFixed(2)}`
    } catch { out = `${r.stdout}\n${r.stderr}`.trim() || `exit ${String(r.status)}${r.error ? ` ${r.error.message}` : ''}` }
  } finally {
    try { unlinkSync(slot) } catch { /* gone */ }
  }
  const v = parseVerdict(out)
  const extra = `opus high, ${Math.round((Date.now() - t0) / 1000)} s${meta ? `, ${meta}` : ''}; material ${mat}`
  writeFileSync(verdictFile, `${mask(v.body)}\n\n_${mask(extra)}_\n`)
  appendFileSync(ledger, ledgerEntry(new Date(), v, job, extra))
  return `${mask(v.body)}\n\n(${v.verdict}; ledger: ${ledger})`
}

// The A/B arm on a prepared case: the same agent, flags and prompt as judge(), the case file as its only material.
async function runCase(file: string): Promise<void> {
  const agent = readFileSync(join(dirname(self), '..', 'agents', 'kaguya.md'), 'utf8').replace(/^---[\s\S]*?\n---\s*\n/u, '')
  const sys = join(dirname(file), '.kaguya-agent-prompt.md')
  writeFileSync(sys, agent)
  const brief = `Judge this turn.\nMaterial (read it whole first): ${file}\nThere is no session transcript and no repository in this run: judge from the material.\n` +
    `Owner's rule files: ${join(configDir(), 'CLAUDE.md')}\nArea ledger: none.\nEnd with the output format of your instructions.`
  const [bin, ...pre] = claudeArgv()
  const t0 = Date.now()
  const p = spawn(bin, [...pre, '-p', '--model', 'opus', '--effort', 'high', '--safe-mode', '--no-session-persistence', '--strict-mcp-config',
    '--append-system-prompt-file', sys, '--add-dir', configDir(), '--tools', 'Read,Grep,Glob,Bash,WebFetch,WebSearch',
    '--allowedTools', 'Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'Bash(git:*)', 'Bash(gh:*)', '--output-format', 'json'],
  { cwd: dirname(file), windowsHide: true, env: { ...process.env, MAKARASTY_KAGUYA: 'off', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' } })
  let out = '', peak = 0
  p.stdout.on('data', (d: Buffer) => { out += d.toString() })
  p.stdin.end(brief)
  const poll = setInterval(() => {
    const r = spawnSync('tasklist', ['/FI', `PID eq ${String(p.pid)}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true })
    const kb = Number((/"([\d,. ]+) K"/u.exec(r.stdout)?.[1] ?? '0').replace(/\D/gu, ''))
    if (kb > peak) peak = kb
  }, 1000)
  const killer = setTimeout(() => { p.kill() }, RUN_MS)
  await new Promise((res) => { p.on('close', res) })
  clearInterval(poll); clearTimeout(killer)
  let j: Record<string, unknown> = {}
  try { j = rec(JSON.parse(out)) } catch { /* the raw text is reported */ }
  console.log(JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), peakMB: Math.round(peak / 1024), turns: j['num_turns'], cost: j['total_cost_usd'], usage: j['usage'], result: str(j['result']) || out.slice(0, 3000) }))
}

function findTranscript(sid: string): string | undefined {
  const root = join(configDir(), 'projects')
  try { for (const d of readdirSync(root)) { const f = join(root, d, `${sid}.jsonl`); if (existsSync(f)) return f } } catch { /* none */ }
  return undefined
}

function main(argv: string[]): number {
  const [cmd, arg] = argv
  if (env('MAKARASTY_KAGUYA') === 'off') return 0
  if (cmd === 'start') {
    let job: Job | undefined
    // PowerShell 5.1 pipes a BOM
    try { job = jobOf(JSON.parse(readFileSync(0, 'utf8').replace(/^﻿/u, ''))) } catch { return 2 }
    if (job === undefined || !existsSync(job.transcript_path)) return 2
    const jobs = join(kaguyaDir(), 'jobs')
    mkdirSync(jobs, { recursive: true })
    const f = join(jobs, `${Date.now()}-${job.session_id.slice(0, 8)}.json`)
    writeFileSync(f, JSON.stringify({ ...job, at: new Date().toISOString() }))
    spawn(process.execPath, [self, 'run', f], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env }).unref()
    return 0
  }
  if (cmd === 'run' && arg !== undefined) {
    let job: Job | undefined
    try { job = jobOf(JSON.parse(readFileSync(arg, 'utf8'))) } catch { job = undefined }
    if (job === undefined) return 2
    // A prompt-time job waits for the app to write that prompt, so the cut lands before it.
    if (job.delayMs !== undefined && job.delayMs > 0) sleep(Math.min(job.delayMs, 60e3))
    try { judge(job) } catch (err) {
      try { appendFileSync(join(kaguyaDir(), 'errors.log'), `${new Date().toISOString()} ${job.session_id} ${String(err)}\n`) } catch { /* nowhere to write */ }
    }
    try { unlinkSync(arg) } catch { /* gone */ }
    return 0
  }
  if (cmd === 'now') {
    const sid = env('CLAUDE_CODE_SESSION_ID')
    const tp = sid === '' ? undefined : findTranscript(sid)
    if (tp === undefined) { console.error('kaguya: this chat\'s transcript was not found (CLAUDE_CODE_SESSION_ID unset?)'); return 2 }
    console.log(judge({ session_id: sid, transcript_path: tp, cwd: process.cwd(), trigger: 'manual', cutoff: KAGUYA.source }, { force: true }))
    return 0
  }
  console.error('usage: kaguya-headless.mts start < job.json | run <job.json> | now | case <file>')
  return 2
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === self) {
  if (process.argv[2] === 'case' && process.argv[3] !== undefined) await runCase(resolve(process.argv[3]))
  else process.exitCode = main(process.argv.slice(2))
}
