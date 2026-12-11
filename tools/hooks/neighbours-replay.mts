import { closeSync, createReadStream, existsSync, openSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { lineFacts } from './neighbours.mts'
import { asText, field } from './narrow.mts'

// Stage 0 of the neighbours work (owner, 2026-12-11, «Непонятно, как вообще не коллаборируется с другими чатами»):
// how often chats on this machine edit one file within 30 minutes of each other, how often the owner says so, how often
// an edit is refused because another chat changed the file, and (after the hook stages ship) how often the hook's
// note reaches the chat. A chat is a top-level session id; its subagents (agent-*.jsonl under <session>/subagents,
// workflows included) are the same chat. Parsing is neighbours.mts's lineFacts, nothing is parsed twice.

export const WINDOW_MS = 30 * 60_000
export const NOTE_WITHIN_MS = 2 * 60_000
export const WORDS = /перезаписал|перезатер|перезатёр|затёр|затер|другой чат|другого чата|другим чатом/iu
export const MARKERS = ['Another chat, «', 'Since your last turn', 'Live here:'] as const
const NOTE_MARKER = MARKERS[0]

export type Edit = { at: number; chat: string; sub: boolean; path: string; file?: string | undefined }
export type Refusal = { at: number; chat: string; path: string | undefined; touch: number | undefined }
export type WordHit = { at: number; chat: string; text: string }
// hook: the line came from the machine (tool result, attachment, system), not the model's own text or the owner's typing
export type NoteHit = { at: number; chat: string; marker: string; hook: boolean }
// One transcript's edit, read and refusal facts in file order; `finalize` turns them into edits and refusals once every file's ids are known.
export type Event = { kind: 'edit' | 'read' | 'refused'; at: number; path: string; id: string }
export type Log = { chat: string; sub: boolean; file: string; events: Event[] }
export type Rules = { copies: boolean; scratch: boolean }
export type Scan = {
  files: number; lines: number; parsed: number; edits: Edit[]; refusals: Refusal[]; words: WordHit[]; notes: NoteHit[]
  logs: Log[]
  // tool_use id -> the chat whose top-level transcript was created first among the chats holding that id
  owner: Map<string, { chat: string; birth: number }>
  dropped: { copied: number; scratch: number }
}
export type Episode = { at: number; atA: number; fileA?: string | undefined; fileB?: string | undefined; path: string; a: string; b: string; subA: boolean; subB: boolean; repo: boolean; noteAfter: boolean }
export type Row = {
  collisions: { episodes: number; files: number; pairs: number; inRepo: number; elsewhere: number; withSub: number; noteAfter: number }
  words: { count: number; chats: number }
  refusals: { total: number; byOther: number; unjoined: number }
  notes: Record<string, number>
  notesTalk: Record<string, number>
}
export type Sample = { at: string; chat: string; text: string }
export type Report = {
  meta: { root: string; since: string; until: string; files: number; lines: number; parsed: number; elapsedMs: number }
  weeks: Record<string, Row>
  total: Row
  samples: Sample[]
}

// Per-chat scratch by design: the machine temp folder (session scratchpads live under it) and any /scratchpad/ folder. `.cache/` stays.
export const isScratch = (p: string): boolean => p.includes('/appdata/local/temp/') || p.includes('/scratchpad/')

// A forked or resumed chat repeats its parent's history with the same tool_use ids; the edit belongs to the oldest chat.
export function firstLineMs(file: string): number {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(65_536)
    const head = buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, 0))
    const m = /"timestamp":"([^"]+)"/u.exec(head.split('\n')[0] ?? '')
    const at = m?.[1] === undefined ? NaN : Date.parse(m[1])
    return Number.isFinite(at) ? at : 0
  } finally { closeSync(fd) }
}

export function makeRepoCheck(): (p: string) => boolean {
  const cache = new Map<string, boolean>()
  const walk = (dir: string): boolean => {
    const hit = cache.get(dir)
    if (hit !== undefined) return hit
    const up = dirname(dir)
    const r = existsSync(join(dir, '.git')) || (up !== dir && walk(up))
    cache.set(dir, r)
    return r
  }
  return (p) => walk(dirname(p))
}

// Monday of the local week, as YYYY-MM-DD
export function weekOf(ms: number): string {
  const d = new Date(ms)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export async function scanFile(file: string, chat: string, sub: boolean, since: number, until: number, out: Scan, birth = 0): Promise<void> {
  const events: Event[] = []
  const claim = (id: string): void => {
    const o = out.owner.get(id)
    if (o === undefined || birth < o.birth || (birth === o.birth && chat < o.chat)) out.owner.set(id, { chat, birth })
  }
  out.files++
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  for await (const line of rl) {
    out.lines++
    const marker = MARKERS.find((m) => line.includes(m))
    const wanted = line.includes('"tool_use"') || line.includes('odified since read') || marker !== undefined ||
      (line.includes('"type":"user"') && WORDS.test(line))
    if (!wanted) continue
    out.parsed++
    const facts = lineFacts(line)
    let typedPrompt = false
    for (const f of facts) {
      if (f.kind === 'edit' || f.kind === 'read') {
        events.push({ kind: f.kind, at: f.at, path: f.path, id: f.id })
        claim(f.id)
      } else if (f.kind === 'refused') {
        events.push({ kind: 'refused', at: f.at, path: '', id: f.id })
        claim(f.id)
      } else if (f.kind === 'prompt') {
        typedPrompt = f.typed
        const m = f.typed ? WORDS.exec(f.text) : null
        if (m !== null && f.at >= since && f.at < until) {
          const start = Math.max(0, m.index - Math.floor((160 - m[0].length) / 2))
          out.words.push({ at: f.at, chat, text: f.text.slice(start, start + 160).replace(/\s+/gu, ' ') })
        }
      }
    }
    if (marker !== undefined) {
      let e: unknown
      try { e = JSON.parse(line) } catch { continue }
      const at = Date.parse(asText(field(e, 'timestamp')))
      if (!Number.isFinite(at) || at < since || at >= until) continue
      const hook = field(e, 'type') !== 'assistant' && !typedPrompt
      for (const m of MARKERS) if (line.includes(m)) out.notes.push({ at, chat, marker: m, hook })
    }
  }
  out.logs.push({ chat, sub, file, events })
}

// Replays each transcript's events once ownership is known: an edit or read whose id another, older chat owns is not this chat's
// (neither an edit nor a touch), nor is a path under scratch. Sets scan.edits, scan.refusals and scan.dropped.
export function finalize(scan: Scan, since: number, until: number, rules: Rules): void {
  scan.edits = []
  scan.refusals = []
  scan.dropped = { copied: 0, scratch: 0 }
  for (const log of scan.logs) {
    const touch = new Map<string, number>()
    const pending = new Map<string, { path: string; at: number; prev: number | undefined }>()
    const edits: (Edit & { id: string })[] = []
    const refused = new Set<string>()
    const skipped = new Set<string>()
    for (const f of log.events) {
      if (rules.copies && scan.owner.get(f.id)?.chat !== log.chat) {
        if (f.kind === 'edit') scan.dropped.copied++
        skipped.add(f.id)
        continue
      }
      if (f.kind !== 'refused' && rules.scratch && isScratch(f.path)) {
        if (f.kind === 'edit') scan.dropped.scratch++
        skipped.add(f.id)
        continue
      }
      if (f.kind === 'edit') {
        pending.set(f.id, { path: f.path, at: f.at, prev: touch.get(f.path) })
        touch.set(f.path, f.at)
        if (f.at < until) edits.push({ at: f.at, chat: log.chat, sub: log.sub, path: f.path, file: log.file, id: f.id })
      } else if (f.kind === 'read') {
        touch.set(f.path, f.at)
      } else {
        if (skipped.has(f.id)) continue
        const p = pending.get(f.id)
        if (p !== undefined) {
          // the refused edit changed nothing: it is neither a touch nor an edit
          if (touch.get(p.path) === p.at) { if (p.prev === undefined) touch.delete(p.path); else touch.set(p.path, p.prev) }
          refused.add(f.id)
        }
        if (f.at >= since && f.at < until) scan.refusals.push({ at: f.at, chat: log.chat, path: p?.path, touch: p?.prev })
      }
    }
    for (const e of edits) if (!refused.has(e.id)) scan.edits.push({ at: e.at, chat: e.chat, sub: e.sub, path: e.path, file: e.file })
  }
}

const walkJsonl = (dir: string, into: string[]): void => {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) walkJsonl(p, into)
    else if (ent.name.endsWith('.jsonl')) into.push(p)
  }
}

export async function scanRoot(root: string, since: number, until: number): Promise<Scan> {
  const out: Scan = { files: 0, lines: 0, parsed: 0, edits: [], refusals: [], words: [], notes: [], logs: [], owner: new Map(), dropped: { copied: 0, scratch: 0 } }
  const jobs: { file: string; chat: string; sub: boolean }[] = []
  const topLevel = new Set<string>()
  for (const folder of readdirSync(root, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue
    const fdir = join(root, folder.name)
    for (const ent of readdirSync(fdir, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.endsWith('.jsonl')) jobs.push({ file: join(fdir, ent.name), chat: ent.name.slice(0, -'.jsonl'.length), sub: false })
      else if (ent.isDirectory() && existsSync(join(fdir, ent.name, 'subagents'))) {
        const found: string[] = []
        walkJsonl(join(fdir, ent.name, 'subagents'), found)
        for (const file of found) jobs.push({ file, chat: ent.name, sub: true })
      }
    }
  }
  // A chat's age is its top-level transcript's creation time (first line when the filesystem gives 0); a chat seen only through
  // subagent files takes its oldest subagent file.
  const births = new Map<string, number>()
  const mtimes = new Map<string, number>()
  for (const j of jobs) {
    let st
    try { st = statSync(j.file) } catch { continue }
    mtimes.set(j.file, st.mtimeMs)
    const b = st.birthtimeMs > 0 ? st.birthtimeMs : firstLineMs(j.file)
    const have = births.get(j.chat)
    if (!j.sub) { topLevel.add(j.chat); births.set(j.chat, b) } else if (!topLevel.has(j.chat) && (have === undefined || b < have)) births.set(j.chat, b)
  }
  for (const j of jobs) {
    if ((mtimes.get(j.file) ?? 0) < since) continue
    await scanFile(j.file, j.chat, j.sub, since, until, out, births.get(j.chat) ?? 0)
  }
  finalize(out, since, until, { copies: true, scratch: true })
  return out
}

// One episode per (file, A, B) per 30-minute window, the window starting at the episode's first edit by B.
export function collisions(edits: Edit[], since: number, isRepo: (p: string) => boolean, noteTimes: Map<string, number[]>): Episode[] {
  const byPath = new Map<string, Edit[]>()
  for (const e of edits) { const l = byPath.get(e.path); if (l === undefined) byPath.set(e.path, [e]); else l.push(e) }
  const out: Episode[] = []
  for (const [path, list] of byPath) {
    list.sort((x, y) => x.at - y.at)
    const lastStart = new Map<string, number>()
    for (let j = 0; j < list.length; j++) {
      const b = list[j]
      if (b === undefined) continue
      const seen = new Set<string>()
      for (let i = j - 1; i >= 0; i--) {
        const a = list[i]
        if (a === undefined || a.at < b.at - WINDOW_MS) break
        if (a.at >= b.at || a.chat === b.chat || seen.has(a.chat)) continue
        seen.add(a.chat)
        const key = `${a.chat}|${b.chat}`
        const last = lastStart.get(key)
        if (last !== undefined && b.at - last < WINDOW_MS) continue
        lastStart.set(key, b.at)
        if (b.at < since) continue
        const noteAfter = (noteTimes.get(b.chat) ?? []).some((t) => t > b.at && t <= b.at + NOTE_WITHIN_MS)
        out.push({ at: b.at, atA: a.at, fileA: a.file, fileB: b.file, path, a: a.chat, b: b.chat, subA: a.sub, subB: b.sub, repo: isRepo(path), noteAfter })
      }
    }
  }
  return out.sort((x, y) => x.at - y.at)
}

export type Judged = Refusal & { byOther: boolean }
// Caused by another chat: someone else edited the path after this chat last read or edited it (no earlier touch: in the 30 minutes before).
export function judgeRefusals(refusals: Refusal[], edits: Edit[]): Judged[] {
  const byPath = new Map<string, Edit[]>()
  for (const e of edits) { const l = byPath.get(e.path); if (l === undefined) byPath.set(e.path, [e]); else l.push(e) }
  return refusals.map((r) => {
    const lo = r.touch ?? r.at - WINDOW_MS
    const byOther = r.path !== undefined && (byPath.get(r.path) ?? []).some((e) => e.chat !== r.chat && e.at > lo && e.at <= r.at)
    return { ...r, byOther }
  })
}

const count = (hits: NoteHit[], hook: boolean): Record<string, number> => {
  const o: Record<string, number> = {}
  for (const m of MARKERS) o[m] = hits.filter((h) => h.marker === m && h.hook === hook).length
  return o
}
const row = (eps: Episode[], words: WordHit[], refs: Judged[], notes: NoteHit[]): Row => ({
  collisions: {
    episodes: eps.length,
    files: new Set(eps.map((e) => e.path)).size,
    pairs: new Set(eps.map((e) => [e.a, e.b].sort().join('|'))).size,
    inRepo: eps.filter((e) => e.repo).length,
    elsewhere: eps.filter((e) => !e.repo).length,
    withSub: eps.filter((e) => e.subA || e.subB).length,
    noteAfter: eps.filter((e) => e.noteAfter).length,
  },
  words: { count: words.length, chats: new Set(words.map((w) => w.chat)).size },
  refusals: { total: refs.length, byOther: refs.filter((r) => r.byOther).length, unjoined: refs.filter((r) => r.path === undefined).length },
  notes: count(notes, true),
  notesTalk: count(notes, false),
})

export function analyse(scan: Scan, since: number, until: number, root: string, elapsedMs: number, isRepo: (p: string) => boolean): Report {
  const noteTimes = new Map<string, number[]>()
  for (const n of scan.notes) {
    if (n.marker !== NOTE_MARKER || !n.hook) continue
    const l = noteTimes.get(n.chat)
    if (l === undefined) noteTimes.set(n.chat, [n.at]); else l.push(n.at)
  }
  const eps = collisions(scan.edits, since, isRepo, noteTimes).filter((e) => e.at < until)
  const refs = judgeRefusals(scan.refusals, scan.edits)
  const words = [...scan.words].sort((x, y) => x.at - y.at)
  const keys = new Set<string>([...eps.map((e) => e.at), ...words.map((w) => w.at), ...refs.map((r) => r.at), ...scan.notes.map((n) => n.at)].map(weekOf))
  const weeks: Record<string, Row> = {}
  for (const k of [...keys].sort()) {
    weeks[k] = row(eps.filter((e) => weekOf(e.at) === k), words.filter((w) => weekOf(w.at) === k), refs.filter((r) => weekOf(r.at) === k), scan.notes.filter((n) => weekOf(n.at) === k))
  }
  const samples: Sample[] = []
  const n = Math.min(25, words.length)
  for (let k = 0; k < n; k++) {
    const w = words[Math.floor((k * words.length) / n)]
    if (w !== undefined) samples.push({ at: new Date(w.at).toISOString(), chat: w.chat.slice(0, 8), text: w.text })
  }
  return {
    meta: { root, since: new Date(since).toISOString(), until: new Date(until).toISOString(), files: scan.files, lines: scan.lines, parsed: scan.parsed, elapsedMs },
    weeks,
    total: row(eps, words, refs, scan.notes),
    samples,
  }
}

export function render(r: Report): string {
  const L: string[] = []
  const cols = (label: string, c: (string | number)[]): string => label.padEnd(12) + c.map((x) => String(x).padStart(10)).join('')
  const weeks = Object.entries(r.weeks)
  const table = (title: string, head: string[], pick: (x: Row) => (string | number)[]): void => {
    L.push('', `== ${title} ==`, cols('week', head))
    for (const [k, v] of weeks) L.push(cols(k, pick(v)))
    L.push(cols('TOTAL', pick(r.total)))
  }
  L.push(`window ${r.meta.since} .. ${r.meta.until}`, `files scanned ${r.meta.files}, lines read ${r.meta.lines}, lines parsed ${r.meta.parsed}, elapsed ${r.meta.elapsedMs} ms`)
  table('1. collisions (edit within 30 min of another chat editing the same file)', ['episodes', 'files', 'pairs', 'inRepo', 'elsewhere', 'withSub', 'noteAfter'],
    (x) => [x.collisions.episodes, x.collisions.files, x.collisions.pairs, x.collisions.inRepo, x.collisions.elsewhere, x.collisions.withSub, x.collisions.noteAfter])
  table("2. owner's words (typed prompts)", ['count', 'chats'], (x) => [x.words.count, x.words.chats])
  table('3. stale refusals', ['total', 'byOther', 'unjoined'], (x) => [x.refusals.total, x.refusals.byOther, x.refusals.unjoined])
  table('4. notes seen (hook lines; talk = model text, typed prompts)', [...MARKERS.map((m) => m.slice(0, 9)), ...MARKERS.map((m) => 'talk ' + m.slice(0, 5))],
    (x) => [...MARKERS.map((m) => x.notes[m] ?? 0), ...MARKERS.map((m) => x.notesTalk[m] ?? 0)])
  const t = r.total.collisions
  L.push('', `note after collision: ${t.noteAfter} of ${t.episodes}${t.episodes > 0 ? ` (${Math.round((100 * t.noteAfter) / t.episodes)}%)` : ''}`, '', '== word samples ==')
  for (const s of r.samples) L.push(`${s.at.slice(0, 16)} ${s.chat}  ${s.text}`)
  return L.join('\n')
}

async function main(): Promise<void> {
  const a = process.argv.slice(2)
  const arg = (n: string): string | undefined => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined }
  const untilArg = arg('--until')
  const sinceArg = arg('--since')
  const until = untilArg === undefined ? Date.now() : Date.parse(untilArg)
  const since = sinceArg === undefined ? until - Number(arg('--days') ?? 30) * 86_400_000 : Date.parse(sinceArg)
  if (!Number.isFinite(since) || !Number.isFinite(until)) { console.error('bad --since/--until/--days'); process.exit(2) }
  const root = arg('--root') ?? join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'projects')
  const t0 = Date.now()
  const scan = await scanRoot(root, since, until)
  const isRepo = makeRepoCheck()
  const report = analyse(scan, since, until, root, Date.now() - t0, isRepo)
  console.log(render(report))
  const episodesWith = (rules: Rules): { eps: number; edits: number } => {
    finalize(scan, since, until, rules)
    return { eps: collisions(scan.edits, since, isRepo, new Map()).filter((e) => e.at < until).length, edits: scan.edits.length }
  }
  const none = episodesWith({ copies: false, scratch: false })
  const copiesOnly = episodesWith({ copies: true, scratch: false })
  const scratchOnly = episodesWith({ copies: false, scratch: true })
  const bothRules = episodesWith({ copies: true, scratch: true })
  console.log(['', '== rules (episodes / edits kept) ==',
    `no rule        ${none.eps} / ${none.edits}`,
    `copied history ${copiesOnly.eps} / ${copiesOnly.edits}  (rule alone removes ${none.eps - copiesOnly.eps} episodes)`,
    `scratch paths  ${scratchOnly.eps} / ${scratchOnly.edits}  (rule alone removes ${none.eps - scratchOnly.eps} episodes)`,
    `both           ${bothRules.eps} / ${bothRules.edits}  (together remove ${none.eps - bothRules.eps} episodes)`,
    `edits dropped with both rules: ${scan.dropped.copied} copied, ${scan.dropped.scratch} scratch`].join('\n'))
  const out = arg('--json')
  if (out !== undefined) writeFileSync(out, JSON.stringify(report, null, 1))
  const epOut = arg('--episodes')
  if (epOut !== undefined) {
    const iso = (ms: number): string => new Date(ms).toISOString()
    const lines = collisions(scan.edits, since, isRepo, new Map()).filter((e) => e.at < until).map((e) => JSON.stringify({
      file: e.path, chatA: e.a, chatB: e.b, editA: iso(e.atA), editB: iso(e.at), inRepo: e.repo, subA: e.subA, subB: e.subB, transcriptA: e.fileA, transcriptB: e.fileB,
    }))
    writeFileSync(epOut, lines.map((l) => `${l}\n`).join(''))
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
