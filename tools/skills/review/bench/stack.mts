#!/usr/bin/env node
// stack.mts - does a red team on top of the review catch bugs the review missed, and at what cost?
// `ship`'s review path runs `review --loop` and then `redteam --fix` on every non-trivial change; Anthropic's Claude
// Code team found a second reviewer on top of the first often worse than tuning the first [M109]. This bench runs
// both skills, report only, on commits of this repo whose bug a later commit fixed, and a blind Opus judge marks
// each known bug caught, partial or missed per run.
//
//   node stack.mts [--runs 2] [--jobs 5] [--cases c1,c7] [--arms review,redteam,codex,codex+packet@sol@high] [--with <earlier results.json,...>] [--dry]
// `codex` is OpenAI's Codex through tools/skills/codex/codex.mts: `codex[+packet][@model][@effort]`. --with puts an earlier run's reports (same cases) into
// the blind judging, so a new arm is compared without re-running the old ones.
//   node stack.mts --selftest
//
// Cases: cases.json beside this file. Each case is a fresh repo under <repo>/.cache/review-bench/<id>: `main` holds
// the parent tree, `change` the commit's tree, no other history, so no reader can see the fix. Results:
// <config>/makarasty/review-bench/<stamp>.json.
import { spawn } from 'node:child_process'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..', '..')
const TOOLS = join(REPO, 'tools')
type Mark = 'caught' | 'partial' | 'missed'
interface Case { id: string; bad: string; fix: string; bugs: Record<string, string> }
interface Run { case: string; arm: string; i: number; report: string; cost: number; ms: number; error?: string | undefined }
interface Judged { case: string; arm: string; i: number; marks: Record<string, Mark>; real: number; wrong: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function git(args: string[], env: NodeJS.ProcessEnv = process.env): string {
  const r = spawnSync('git', args, { encoding: 'utf8', env, maxBuffer: 64 << 20, windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

// The tree of `ref` into `dir` through a private index, so this checkout's own index and HEAD are never touched.
function writeTree(ref: string, dir: string): void {
  for (const n of readdirSync(dir)) if (n !== '.git') rmSync(join(dir, n), { recursive: true, force: true })
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, '.git', 'bench-index') }
  git(['-C', REPO, 'read-tree', ref], env)
  git(['-C', REPO, `--work-tree=${dir}`, 'checkout-index', '-a', '-f'], env)
}

function prepare(c: Case): string {
  const dir = join(REPO, '.cache', 'review-bench', c.id)
  if (existsSync(join(dir, '.git', 'bench-ready'))) return dir
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const g = (a: string[]): string => git(['-C', dir, '-c', 'user.name=bench', '-c', 'user.email=bench@localhost', ...a])
  g(['init', '-q', '-b', 'main'])
  writeTree(`${c.bad}~1`, dir); g(['add', '-A']); g(['commit', '-q', '-m', 'base'])
  g(['checkout', '-q', '-b', 'change'])
  writeTree(c.bad, dir); g(['add', '-A']); g(['commit', '-q', '-m', git(['-C', REPO, 'log', '-1', '--format=%B', c.bad]).trim()])
  writeFileSync(join(dir, '.git', 'bench-ready'), '')
  return dir
}

const PROMPT: Record<string, string> = {
  review: '/makarasty-tools:review change',
  redteam: '/makarasty-tools:redteam the committed change on branch `change` (git diff main...change), a finished code change; it breaks when a real input gets wrong behaviour',
}
const TAIL = '\n\nReport only: change no file, ask nobody, run no test suite. End with the full list of findings.'

function claude(args: string[], cwd: string, input: string, timeout: number): Promise<{ out: string; err: string; code: number | null }> {
  return new Promise((res) => {
    const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', STACKLIGHT: 'off', SHINGO: 'off', CHATLIGHT: 'off', MAKARASTY_KAGUYA: 'off', MAKARASTY_PHONE_ASK: 'off', MAKARASTY_TG_TURN: 'off', MAKARASTY_SKILL_ROUTER: 'off', MAKARASTY_PUSH_WAVE: 'off', MAKARASTY_CARDS: 'off', MAKARASTY_TITLE_STATUS: 'off', TITLE_STATUS: 'off', MAKARASTY_DETACH: 'off' }
    const p = spawn('claude', args, { cwd, env, windowsHide: true })
    let out = ''
    let err = ''
    const t = setTimeout(() => { p.kill(); err += `\ntimeout after ${timeout / 1000}s` }, timeout)
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.stderr.on('data', (d: Buffer) => { err += d.toString() })
    p.on('error', (e) => { clearTimeout(t); res({ out, err: e.message, code: -1 }) })
    p.on('close', (code) => { clearTimeout(t); res({ out, err, code }) })
    p.stdin.end(input)
  })
}

// The `result` line of a stream-json run: final text and the session's whole cost, subagents included.
export function resultOf(stream: string): { text: string; cost: number } | undefined {
  for (const line of stream.split('\n').reverse()) {
    if (!line.includes('"type":"result"')) continue
    try {
      const o: unknown = JSON.parse(line)
      if (isObj(o)) return { text: typeof o['result'] === 'string' ? o['result'] : '', cost: typeof o['total_cost_usd'] === 'number' ? o['total_cost_usd'] : 0 }
    } catch {
      // a line cut by a killed run
    }
  }
  return undefined
}

// The `codex` arm: OpenAI's Codex reviews the same diff through the codex skill's script. Its tokens come from the Codex
// plan's own limit, so the cost column stays 0; a run the script refuses near that limit is an error, not a miss.
export function codexFlags(arm: string): string[] {
  const [kind, model, effort] = arm.split('@')
  return [...(kind === 'codex+packet' ? ['--packet'] : []), ...(model === undefined ? [] : ['--model', model]), ...(effort === undefined ? [] : ['--effort', effort])]
}

function codexRun(c: Case, dir: string, i: number, arm: string): Promise<Run> {
  const t0 = Date.now()
  return new Promise((res) => {
    const p = spawn(process.execPath, [join(TOOLS, 'skills', 'codex', 'codex.mts'), 'review', '--base', 'main', '--cwd', dir, '--timeout', '25', ...codexFlags(arm)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    p.stderr.on('data', (d: Buffer) => { err += d.toString() })
    p.on('close', (code) => {
      console.error(`  ${c.id} ${arm}#${i} exit ${code} ${Math.round((Date.now() - t0) / 60e3)} min`)
      res({ case: c.id, arm, i, report: out, cost: 0, ms: Date.now() - t0, error: code === 0 ? undefined : `exit ${code}: ${err.trim().split('\n').pop() ?? ''}` })
    })
  })
}

// Runs saved by an earlier bench (its results file) join the judge's pool, so a new arm is judged blind beside the old
// arms' reports without paying for those again.
export function storedRuns(files: string[], ids: string[]): Run[] {
  const out: Run[] = []
  for (const f of files) {
    const o: unknown = JSON.parse(readFileSync(f, 'utf8'))
    const rs = isObj(o) && Array.isArray(o['runs_']) ? o['runs_'] : []
    for (const r of rs) {
      if (!isObj(r) || typeof r['case'] !== 'string' || !ids.includes(r['case']) || typeof r['arm'] !== 'string') continue
      out.push({ case: r['case'], arm: r['arm'], i: typeof r['i'] === 'number' ? r['i'] : 0, report: typeof r['report'] === 'string' ? r['report'] : '', cost: typeof r['cost'] === 'number' ? r['cost'] : 0, ms: typeof r['ms'] === 'number' ? r['ms'] : 0 })
    }
  }
  return out
}

async function runOne(c: Case, dir: string, arm: string, i: number): Promise<Run> {
  if (arm.startsWith('codex')) return codexRun(c, dir, i, arm)
  const t0 = Date.now()
  const args = ['-p', '--model', 'opus', '--output-format', 'stream-json', '--verbose', '--plugin-dir', TOOLS, '--setting-sources', 'project', '--no-session-persistence',
    '--allowedTools', 'Read,Glob,Grep,Agent,Skill,Bash(git:*),Bash(ls:*),Bash(wc:*),Bash(node:*)']
  const r = await claude(args, dir, (PROMPT[arm] ?? arm) + TAIL, 50 * 60e3)
  const res = resultOf(r.out)
  console.error(`  ${c.id} ${arm}#${i} ${res ? `$${res.cost.toFixed(2)}` : 'NO RESULT'} ${Math.round((Date.now() - t0) / 60e3)} min`)
  return { case: c.id, arm, i, report: res?.text ?? '', cost: res?.cost ?? 0, ms: Date.now() - t0, error: res && r.code === 0 ? undefined : `exit ${r.code}: ${r.err.trim().split('\n').pop() ?? ''}` }
}

async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(xs.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (next < xs.length) { const k = next++; const x = xs[k]; if (x !== undefined) out[k] = await f(x) }
  }))
  return out
}

// Blind: reports are shown as R1..Rn in a shuffled order, with no arm name.
async function judge(c: Case, runs: Run[]): Promise<Judged[]> {
  const order = runs.map((r, k) => ({ r, k: (k * 7 + 3) % runs.length })).sort((a, b) => a.k - b.k).map((x) => x.r)
  const fixDiff = git(['-C', REPO, 'diff', c.bad, c.fix]).slice(0, 20000)
  const bugs = Object.entries(c.bugs).map(([k, v]) => `${k}: ${v}`).join('\n')
  const reports = order.map((r, k) => `=== R${k + 1} ===\n${r.report.slice(0, 15000) || '(no report)'}`).join('\n\n')
  const prompt = `You judge code reviews of one commit against the bugs a later fix commit repaired.\n\nKnown bugs:\n${bugs}\n\nThe fix (git diff bad..fix, may be cut):\n${fixDiff}\n\nReports:\n${reports}\n\n` +
    'For each report and each known bug: "caught" when the report names that defect and its mechanism, "partial" when it points at the right place with another mechanism, else "missed". Also count the report\'s other findings that are real defects ("real") and ones that are wrong ("wrong"). Reply with JSON only: {"R1":{"K1":"caught","real":0,"wrong":0}, ...}'
  const r = await claude(['-p', '--model', 'opus', '--output-format', 'json', '--setting-sources', 'project', '--no-session-persistence', '--tools', ''], join(REPO, '.cache'), prompt, 20 * 60e3)
  let text = ''
  try { const o: unknown = JSON.parse(r.out); text = isObj(o) && typeof o['result'] === 'string' ? o['result'] : '' } catch { text = r.out }
  return parseJudge(text, order, Object.keys(c.bugs))
}

export function parseJudge(text: string, order: Run[], keys: string[]): Judged[] {
  const m = /\{[\s\S]*\}/u.exec(text)
  let o: unknown
  try { o = m ? JSON.parse(m[0]) : undefined } catch { o = undefined }
  return order.map((r, k) => {
    const row = isObj(o) ? o[`R${k + 1}`] : undefined
    const marks: Record<string, Mark> = {}
    for (const key of keys) {
      const v = isObj(row) ? row[key] : undefined
      marks[key] = v === 'caught' || v === 'partial' ? v : 'missed'
    }
    const num = (n: string): number => (isObj(row) && typeof row[n] === 'number' ? row[n] : 0)
    return { case: r.case, arm: r.arm, i: r.i, marks, real: num('real'), wrong: num('wrong') }
  })
}

// Per arm: mean bugs caught per run, bugs caught in any run, bugs only this arm caught, real/wrong extras, cost, minutes.
export function summary(js: Judged[], runs: Run[], arms: string[]): Record<string, { perRun: number; any: number; only: string[]; real: number; wrong: number; cost: number; min: number }> {
  const caught = (arm: string): Set<string> => new Set(js.filter((j) => j.arm === arm).flatMap((j) => Object.entries(j.marks).filter(([, v]) => v === 'caught').map(([k]) => `${j.case} ${k}`)))
  const out: ReturnType<typeof summary> = {}
  for (const arm of arms) {
    const mine = js.filter((j) => j.arm === arm)
    const rs = runs.filter((r) => r.arm === arm)
    const n = Math.max(1, new Set(mine.map((j) => j.i)).size)
    const others = new Set(arms.filter((a) => a !== arm).flatMap((a) => [...caught(a)]))
    const avg = (f: (x: Judged) => number): number => +(mine.reduce((a, j) => a + f(j), 0) / n).toFixed(1)
    out[arm] = {
      perRun: avg((j) => Object.values(j.marks).filter((v) => v === 'caught').length),
      any: caught(arm).size,
      only: [...caught(arm)].filter((b) => !others.has(b)).sort(),
      real: avg((j) => j.real), wrong: avg((j) => j.wrong),
      cost: +(rs.reduce((a, r) => a + r.cost, 0) / Math.max(1, rs.length)).toFixed(2),
      min: +(rs.reduce((a, r) => a + r.ms, 0) / Math.max(1, rs.length) / 60e3).toFixed(1),
    }
  }
  return out
}

async function main(argv: string[]): Promise<void> {
  const flag = (n: string): string | undefined => { const k = argv.indexOf(n); return k < 0 ? undefined : argv[k + 1] }
  const runsN = Number(flag('--runs') ?? 2)
  const jobs = Number(flag('--jobs') ?? 5)
  const arms = (flag('--arms') ?? 'review,redteam').split(',')
  const only = flag('--cases')?.split(',')
  const all: unknown = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'))
  const cases = (isObj(all) && Array.isArray(all['cases']) ? all['cases'] : []).filter(isObj).map((x): Case => ({
    id: String(x['id']), bad: String(x['bad']), fix: String(x['fix']), bugs: isObj(x['bugs']) ? Object.fromEntries(Object.entries(x['bugs']).map(([k, v]) => [k, String(v)])) : {},
  })).filter((c) => !only || only.includes(c.id))
  const dirs = new Map(cases.map((c) => [c.id, prepare(c)]))
  const jobsList = cases.flatMap((c) => arms.flatMap((arm) => Array.from({ length: runsN }, (_, i) => ({ c, arm, i }))))
  if (argv.includes('--dry')) { for (const j of jobsList) console.log(j.c.id, j.arm, j.i, dirs.get(j.c.id)); return }
  console.error(`${jobsList.length} runs, ${jobs} at a time`)
  const fresh = await pool(jobsList, jobs, ({ c, arm, i }) => runOne(c, dirs.get(c.id) ?? '', arm, i))
  const runs = [...fresh.filter((r) => r.error === undefined), ...storedRuns(flag('--with')?.split(',') ?? [], cases.map((c) => c.id))]
  for (const r of fresh.filter((x) => x.error !== undefined)) console.error(`  left out of judging: ${r.case} ${r.arm}#${r.i} ${r.error ?? ''}`)
  const allArms = [...new Set([...arms, ...runs.map((r) => r.arm)])]
  const judged = (await pool(cases, jobs, (c) => judge(c, runs.filter((r) => r.case === c.id)))).flat()
  const sum = summary(judged, runs, allArms)
  const outDir = join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'makarasty', 'review-bench')
  mkdirSync(outDir, { recursive: true })
  const file = join(outDir, `${new Date().toISOString().replace(/[:.]/gu, '-')}.json`)
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), runs: runsN, arms: allArms, summary: sum, judged, runs_: runs, failed: fresh.filter((r) => r.error !== undefined) }, null, 1))
  for (const c of cases) console.log(c.id, allArms.map((a) => `${a}: ${judged.filter((j) => j.case === c.id && j.arm === a).map((j) => Object.entries(j.marks).map(([k, v]) => `${k}=${v[0]}`).join(' ')).join(' | ')}`).join('   '))
  console.table(sum)
  console.log(`results: ${file}`)
}

function selftest(): void {
  const s = '{"type":"assistant"}\n{"type":"result","result":"1. bug","total_cost_usd":1.5}\n'
  assert.deepEqual(resultOf(s), { text: '1. bug', cost: 1.5 })
  assert.equal(resultOf('{"type":"assistant"}'), undefined)
  assert.deepEqual(codexFlags('codex'), [])
  assert.deepEqual(codexFlags('codex+packet@sol@high'), ['--packet', '--model', 'sol', '--effort', 'high'])
  const runs: Run[] = [
    { case: 'c1', arm: 'review', i: 0, report: '', cost: 2, ms: 60e3 },
    { case: 'c1', arm: 'redteam', i: 0, report: '', cost: 4, ms: 120e3 },
  ]
  const js = parseJudge('noise {"R1":{"K1":"caught","K2":"partial","real":2,"wrong":1},"R2":{"K1":"missed","K2":"caught"}} tail', runs, ['K1', 'K2'])
  assert.deepEqual(js[0]?.marks, { K1: 'caught', K2: 'partial' }); assert.equal(js[0]?.real, 2); assert.equal(js[1]?.marks['K2'], 'caught')
  assert.equal(parseJudge('not json', runs, ['K1'])[0]?.marks['K1'], 'missed', 'an unreadable verdict counts as missed')
  const sm = summary(js, runs, ['review', 'redteam'])
  assert.deepEqual(sm['review']?.only, ['c1 K1']); assert.deepEqual(sm['redteam']?.only, ['c1 K2'])
  assert.equal(sm['redteam']?.min, 2)
  const f = join(tmpdir(), `stack-selftest-${process.pid}.json`)
  writeFileSync(f, JSON.stringify({ runs_: [{ case: 'c1', arm: 'review', i: 1, report: 'r', cost: 1, ms: 5 }, { case: 'c9', arm: 'review', i: 0, report: 'x' }, { bad: true }] }))
  assert.deepEqual(storedRuns([f], ['c1']), [{ case: 'c1', arm: 'review', i: 1, report: 'r', cost: 1, ms: 5 }], 'only the chosen cases, malformed rows skipped')
  rmSync(f)
  console.log('stack.mts selftest done')
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--selftest') selftest()
  else main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.stack : e); process.exit(1) })
}
