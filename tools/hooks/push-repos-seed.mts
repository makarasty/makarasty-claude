// One run, 2026-12-11: the repositories he said yes to a push question in the last 30 days count as known at once (owner's pick,
// push-repos.mts). Reads the top-level transcripts <config>/projects/*/*.jsonl, finds each AskUserQuestion result whose question
// offers a push and whose answer is a yes (push-guard's own reading), takes the session folder's `origin` and records its key.
//   node tools/hooks/push-repos-seed.mts           dry run: prints what would be recorded
//   node tools/hooks/push-repos-seed.mts --write   records it (re-running adds nothing already there)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { yesToPush } from './push-words.mts'
import { keyFile, repoKey, reposDir } from './push-repos.mts'

const DAYS = 30
const write = process.argv.includes('--write')
const fromEnv = process.env['CLAUDE_CONFIG_DIR']
const config = fromEnv === undefined || fromEnv === '' ? join(homedir(), '.claude') : fromEnv
const since = Date.now() - DAYS * 86_400_000
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// cwd -> the newest yes it saw there
const yesAt = new Map<string, number>()
let files = 0
for (const proj of readdirSync(join(config, 'projects'), { withFileTypes: true })) {
  if (!proj.isDirectory()) continue
  for (const f of readdirSync(join(config, 'projects', proj.name), { withFileTypes: true })) {
    if (!f.isFile() || !f.name.endsWith('.jsonl')) continue
    const path = join(config, 'projects', proj.name, f.name)
    if (statSync(path).mtimeMs < since) continue
    files++
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line.includes('"toolUseResult":{"questions"')) continue
      let o: unknown
      try { o = JSON.parse(line) } catch { continue }
      if (!isObj(o) || !isObj(o['toolUseResult']) || !isObj(o['toolUseResult']['answers'])) continue
      const at = Date.parse(String(o['timestamp']))
      const cwd = o['cwd']
      if (!(at >= since) || typeof cwd !== 'string' || cwd === '') continue
      if (Object.entries(o['toolUseResult']['answers']).some(([q, a]) => typeof a === 'string' && yesToPush(q, a))) yesAt.set(cwd, Math.max(yesAt.get(cwd) ?? 0, at))
    }
  }
}

const keys = new Map<string, string>() // key -> a folder that gave it
const gone: string[] = []
for (const cwd of yesAt.keys()) {
  if (!existsSync(cwd)) { gone.push(cwd); continue }
  let url = ''
  try { url = execFileSync('git', ['-C', cwd, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim() } catch { gone.push(cwd); continue }
  const key = repoKey(url)
  if (key === undefined) { gone.push(cwd); continue }
  if (!keys.has(key)) keys.set(key, cwd)
}

const dir = reposDir(config)
let added = 0
for (const [key, cwd] of keys) {
  const file = join(dir, keyFile(key))
  const had = existsSync(file)
  if (write && !had) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify({ key, at: new Date().toISOString(), seededFrom: cwd }))
    added++
  }
  console.log(`${had ? 'known ' : write ? 'added ' : 'would add '} ${key}`)
}
console.log(`${files} transcripts, ${yesAt.size} folders with a push yes, ${keys.size} repositories, ${gone.length} folders skipped (gone or no origin); ${write ? `${added} recorded` : 'dry run, nothing written (--write)'}`)
