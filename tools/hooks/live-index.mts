// Builds the neighbours index (`<config>/makarasty/live/index.json`): for every chat on this machine active in the last
// 3 hours, its title, folder, whether its turn is running, and the files it and its subagents edited and read, each with
// the time. The hooks (neighbours.ts) only read this file and never wait for it: a hook starts this script detached when
// the index is over 15 s old. Each run reads only the bytes appended to each transcript since the last run (offsets are
// kept in the index), so a run costs tens of milliseconds once warm; a first run reads at most the last 4 MB of a file.
// Usage: node live-index.mts <index.json> [--projects <dir>] [--now <ms>]
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { lineFacts, normPath, parseIndex, type Chat, type Edit, type Index } from './neighbours.mts'
import { isRecord } from './narrow.mts'
import { profileRecords } from '../skills/history/profiles.mts'

export const WINDOW_MS = 3 * 3600_000
const FIRST_TAIL = 4 * 1024 * 1024
const MAX_READS = 300
const MAX_EDITS = 300

const empty = (): Index => ({ v: 1, at: 0, buildMs: 0, chats: {}, offsets: {}, seen: {} })

// The read offsets and edit owners live beside the index (`offsets.json`, `{ o, s }`), not in it: every hook parses
// index.json, and the offsets alone were three quarters of its bytes (976 transcripts, 2026-12-11).
const offsetsFile = (file: string): string => join(dirname(file), 'offsets.json')

export function loadIndex(file: string): Index {
  let idx: Index
  try { idx = parseIndex(readFileSync(file, 'utf8')) ?? empty() } catch { return empty() }
  try {
    const j: unknown = JSON.parse(readFileSync(offsetsFile(file), 'utf8'))
    const o = isRecord(j) ? j['o'] : undefined
    const s = isRecord(j) ? j['s'] : undefined
    if (isRecord(o)) for (const [f, n] of Object.entries(o)) if (typeof n === 'number') idx.offsets[f] = n
    if (isRecord(s)) for (const [t, c] of Object.entries(s)) if (typeof c === 'string') idx.seen[t] = c
  } catch { /* no state yet: the next run reads the tails again */ }
  return idx
}

// Where a path lands (a junction or a link followed), as one key; a path that is gone keeps its own spelling.
const real = new Map<string, string>()
function key(p: string): string {
  let r = real.get(p)
  if (r === undefined) {
    try { r = normPath(realpathSync.native(p)) } catch { r = p }
    real.set(p, r)
  }
  return r
}

// The bytes of `file` from `from` to its last complete line; a read started inside a line drops that partial line.
function appended(file: string, from: number): { text: string; end: number } {
  const fd = openSync(file, 'r')
  try {
    const size = fstatSync(fd).size
    if (size <= from) return { text: '', end: size < from ? 0 : from }
    const buf = Buffer.alloc(size - from)
    const n = readSync(fd, buf, 0, buf.length, from)
    const last = buf.lastIndexOf(10, n - 1)
    if (last < 0) return { text: '', end: from }
    return { text: buf.toString('utf8', 0, last), end: from + last + 1 }
  } finally { closeSync(fd) }
}

const CWD = /"cwd":"((?:[^"\\]|\\.)*)"/u
const unescape = (s: string): string => { try { return String(JSON.parse(`"${s}"`)) } catch { return s } }

function titleOf(projectDir: string, id: string, titles: Map<string, string>): string | undefined {
  try {
    const j: unknown = JSON.parse(readFileSync(join(projectDir, id, 'custom-title.json'), 'utf8'))
    if (isRecord(j) && typeof j['customTitle'] === 'string' && j['customTitle'] !== '') return j['customTitle']
  } catch { /* no title file */ }
  return titles.get(id)
}

const ls = (d: string) => { try { return readdirSync(d, { withFileTypes: true }) } catch { return [] } }

// Per-chat scratch (the machine temp folder, a session scratchpad) is nobody else's business: 28 of 210 genuine
// collisions in 30 days were test fixtures and scratch files [M124].
const SCRATCH = /\/appdata\/local\/temp\/|\/scratchpad\//u

// Which chat made an edit, by its tool_use id: a fork or resume copies the parent's lines, ids included. The chat whose
// transcript was created first made it; the copy is dropped. Files are read oldest chat first, so the original usually
// claims the id before its copy is read; a copy read first loses the edit when the original turns up.
function claim(chats: Record<string, Chat>, seen: Record<string, string>, c: Chat, id: string): boolean {
  const owner = id === '' ? undefined : seen[id]
  const o = owner === undefined || owner === c.id ? undefined : chats[owner]
  if (o !== undefined && o.born <= c.born) return false
  if (o !== undefined) for (const [p, e] of Object.entries(o.edits)) if (e.id === id) delete o.edits[p]
  if (id !== '') seen[id] = c.id
  return true
}

// Reads one transcript's new lines into its chat. `sub`: a subagent of that chat, whose turn lines say nothing about the chat's turn.
function ingest(idx: Index, c: Chat, text: string, sub: boolean, fromStart: boolean): void {
  const lines = text.split('\n')
  if (!fromStart) lines.shift()
  // An edit a guard or the harness refused changed nothing: its record is undone when its error result comes (the
  // result is the next line or two, so in the same read but at a cut).
  const pending = new Map<string, { k: string; prev: Edit | undefined }>()
  for (const line of lines) {
    if (!line.includes('"tool_use"') && !line.includes('"type":"user"') && !line.includes('"end_turn"')) continue
    if (c.cwd === '' && !sub) { const m = CWD.exec(line); if (m?.[1] !== undefined) c.cwd = normPath(unescape(m[1])) }
    for (const f of lineFacts(line)) {
      if (f.at > c.lastAt) c.lastAt = f.at
      if (f.kind === 'failed') {
        const p = pending.get(f.id)
        if (p) { if (p.prev) c.edits[p.k] = p.prev; else delete c.edits[p.k] }
      } else if (f.kind === 'edit') {
        if (SCRATCH.test(f.path) || !claim(idx.chats, idx.seen, c, f.id)) continue
        const k = key(f.path)
        pending.set(f.id, { k, prev: c.edits[k] })
        c.edits[k] = { at: f.at, ...(sub ? { sub: true as const } : {}), ...(f.id === '' ? {} : { id: f.id }) }
      }
      else if (f.kind === 'read' && !SCRATCH.test(f.path)) c.reads[key(f.path)] = f.at
      else if (f.kind === 'turn' && !sub) c.open = f.open
      else if (f.kind === 'prompt' && f.typed) c.lastPrompt = f.text.replace(/\s+/gu, ' ').trim().slice(0, 120)
    }
  }
}

function newest<T>(rec: Record<string, T>, at: (v: T) => number, since: number, max: number): Record<string, T> {
  return Object.fromEntries(Object.entries(rec).filter(([, v]) => at(v) >= since).sort((a, b) => at(b[1]) - at(a[1])).slice(0, max))
}

export function build(prev: Index, projects: string, now: number): Index {
  const t0 = performance.now()
  const since = now - WINDOW_MS
  const out: Index = { v: 1, at: now, buildMs: 0, chats: {}, offsets: {}, seen: { ...prev.seen } }
  const files: { file: string; id: string; sub: boolean; dir: string }[] = []
  const born = new Map<string, number>()
  for (const d of ls(projects)) {
    if (!d.isDirectory()) continue
    const dir = join(projects, d.name)
    for (const f of ls(dir)) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue
      const file = join(dir, f.name)
      let st
      try { st = statSync(file) } catch { continue }
      if (st.mtimeMs < since) continue
      const id = f.name.slice(0, -6)
      born.set(id, st.birthtimeMs || st.ctimeMs)
      files.push({ file, id, sub: false, dir })
      // A chat's subagents, and a workflow's agents one folder down (subagents/workflows/wf_*/), all count as that chat.
      const subDirs = [join(dir, id, 'subagents')]
      for (const w of ls(join(dir, id, 'subagents', 'workflows'))) if (w.isDirectory()) subDirs.push(join(dir, id, 'subagents', 'workflows', w.name))
      for (const sd of subDirs) {
        for (const s of ls(sd)) {
          const sf = join(sd, s.name)
          try { if (s.isFile() && s.name.endsWith('.jsonl') && statSync(sf).mtimeMs >= since) files.push({ file: sf, id, sub: true, dir }) } catch { /* gone */ }
        }
      }
    }
  }
  const titles = new Map<string, string>()
  try { for (const { rec } of profileRecords(since)) if (rec.cliSessionId !== undefined && rec.title !== undefined) titles.set(rec.cliSessionId, rec.title) } catch { /* no desktop records */ }
  // Oldest chat first, its own transcript before its subagents': the original of a copied edit claims it first.
  files.sort((a, b) => (born.get(a.id) ?? 0) - (born.get(b.id) ?? 0) || Number(a.sub) - Number(b.sub))
  for (const { file, id, sub, dir } of files) {
    const old = prev.chats[id]
    const c: Chat = out.chats[id] ?? (old ? { ...old, edits: { ...old.edits }, reads: { ...old.reads } } : { id, title: '', cwd: '', open: true, lastAt: 0, lastPrompt: '', born: born.get(id) ?? 0, edits: {}, reads: {} })
    if (c.born === 0) c.born = born.get(id) ?? 0
    out.chats[id] = c
    const known = prev.offsets[file]
    let size = 0
    try { size = statSync(file).size } catch { continue }
    const from = known !== undefined && known <= size ? known : Math.max(0, size - FIRST_TAIL)
    try {
      const r = appended(file, from)
      ingest(out, c, r.text, sub, from === 0 || known !== undefined)
      out.offsets[file] = r.end
    } catch { out.offsets[file] = from } // locked or gone: tried again next run
    if (!sub || c.title === '') c.title = titleOf(dir, id, titles) ?? c.title
  }
  for (const [id, c] of Object.entries(out.chats)) {
    if (c.lastAt < since) { delete out.chats[id]; continue }
    // The title-status plugin puts a colour mark (🟡 🔵 🟣 🟠 🔴) before the title; the name is what follows it.
    c.title = c.title.replace(/^[^\p{L}\p{N}«"(]+/u, '')
    if (c.title === '') c.title = c.lastPrompt.slice(0, 60) || `chat ${id.slice(0, 8)}`
    c.edits = newest(c.edits, (e) => e.at, since, MAX_EDITS)
    c.reads = newest(c.reads, (n) => n, since, MAX_READS)
  }
  for (const [tid, chat] of Object.entries(out.seen)) if (out.chats[chat] === undefined) delete out.seen[tid]
  out.buildMs = Math.round(performance.now() - t0)
  return out
}

// Temp file then rename, no lock: a hook reading meanwhile gets the old or the new file whole. A failed rename (a
// reader holding it on Windows) is tried once more, then the old index stays.
export function save(file: string, idx: Index): boolean {
  mkdirSync(dirname(file), { recursive: true })
  const put = (target: string, text: string): boolean => {
    const tmp = `${target}.${process.pid}.tmp`
    writeFileSync(tmp, text)
    for (let i = 0; i < 2; i++) {
      try { renameSync(tmp, target); return true } catch { if (i === 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50) }
    }
    try { unlinkSync(tmp) } catch { /* already gone */ }
    return false
  }
  // Offsets first: an index whose offsets were not saved would make the next run read those lines twice, which only
  // repeats facts already held (the newest time wins), so the order matters little either way.
  put(offsetsFile(file), JSON.stringify({ o: idx.offsets, s: idx.seen }))
  return put(file, JSON.stringify({ ...idx, offsets: {}, seen: {} }))
}

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const isMain = (process.argv[1] ?? '').replaceAll('\\', '/').endsWith('/live-index.mts')
if (isMain) {
  const file = process.argv[2]
  if (file === undefined || file.startsWith('--')) { console.error('usage: node live-index.mts <index.json> [--projects <dir>] [--now <ms>]'); process.exit(2) }
  const cfg = process.env['CLAUDE_CONFIG_DIR']
  const projects = arg('--projects') ?? join(cfg !== undefined && cfg !== '' ? cfg : join(homedir(), '.claude'), 'projects')
  const now = Number(arg('--now') ?? Date.now())
  if (existsSync(projects)) {
    const idx = build(loadIndex(file), projects, now)
    save(file, idx)
    if (process.argv.includes('--print')) console.log(JSON.stringify({ chats: Object.keys(idx.chats).length, files: Object.keys(idx.offsets).length, buildMs: idx.buildMs, live: Object.values(idx.chats).filter((c) => now - c.lastAt < 30 * 60_000).length }))
  }
}
