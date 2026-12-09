#!/usr/bin/env node
// selfreview.mts - are the owner's chats with Claude getting better? Streams every main-chain transcript once
// and prints, for a window and the same-length window before it, the numbers that answer that: corrections,
// context size, clones, agents, skill use, installed-but-unused skills, instructions typed again and again.
// It judges nothing; the skill's prose does.
//
//   node selfreview.mts [--since 2026-09-26] [--until today] [--json] [--save]
//   node selfreview.mts --selftest
//
// Transcripts: ${CLAUDE_CONFIG_DIR:-~/.claude}/projects/*/*.jsonl (project dirs of AppData-Local-Temp and the
// <session>/subagents subfolders are skipped). --save writes <config>/makarasty/selfreview/<until>.json and the
// report then also shows the change since the latest earlier saved file. Windows are UTC days, `until` included.
// The account of a chat is the Desktop profile that holds it (the history skill's profile join).
//
// Assistant lines are read with regexes, not JSON.parse (field order of the transcript writer);
//   upgrade to parse if the writer changes order.
// A clone's own skill calls and context size are not counted, only its new human prompts.
// A file untouched since before the previous window is read only up to its first prompt (clone owner).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { desktopChats } from '../history/profiles.mts'
import { envFirst, isObj, jsonObj, str, type Obj } from '../history/util.mts'

const DAY = 864e5
const NOISE = /<(system-reminder|command-[a-z]+|local-command-[a-z]+|task-notification)>[\s\S]*?<\/\1>/ug
const SKIP = /^(Caveat:|\[Request interrupted|<local-command|<task-notification|<ci-monitor-event|<user-prompt-submit-hook|This session is being continued)/u
const MACHINE = /^(Continue work handed off|You are the coordinator|Run the brief|You are worker|The owner asked on|Work the brief at|You deliver the sunup|<scheduled-task)/u
// `\b` never matches after Cyrillic, so word ends use a lookahead
const STRICT = /перепровер|ты уверен|я же (сказал|просил|говорил)|зачем ты|снова не|не работает|ничего не (изменилось|поменялось)|сломал|галюцин|нагалюц|ты не сделал|не исправил|doesn'?t work|you broke|still (broken|not)/iu
const BROAD = /перепровер|ты уверен|я же (сказал|просил|говорил)|не так(?![\p{L}\p{N}])|зачем ты|опять|снова не|не работает|не то(?![\p{L}\p{N}])|ничего не (изменилось|поменялось)|сломал|не понял|непонятно|не нравит|ужасн|бред|галюцин|нагалюц|хуйн|хуй|бля|пиздец|нахуй|заебал|ебан|ты не сделал|не исправил|wtf|what the|doesn'?t work|you broke|still (broken|not)/iu
const PLAIN = /простым языком|короче|слишком много текста|много букв|проще объясни|не понял|не понятно|непонятно|plain (english|language|words)|too (long|much text)|explain (it )?simply|eli5/iu
// The person's own tool repos, one project name per line in <config>/makarasty/selfreview/self-projects.txt; none: 0%.
const selfProjects = (cfg: string): string[] => { try { return readFileSync(join(cfg, 'makarasty', 'selfreview', 'self-projects.txt'), 'utf8').split(/\r?\n/u).map((x) => x.trim().toLowerCase()).filter(Boolean) } catch { return [] } }
const CMD_BUILTIN = new Set(['model', 'compact', 'doctor', 'insights', 'goal', 'auto-mode-setup', 'clear', 'resume', 'config', 'context', 'cost', 'usage', 'login', 'logout', 'help', 'exit', 'init', 'permissions', 'status', 'agents', 'mcp', 'plugin', 'memory', 'rewind', 'fast', 'effort', 'terminal-setup', 'ide', 'vim', 'bug', 'export', 'review', 'rename'])
const SK_BUILTIN = /^(loop|simplify|code-review|security-review|review|init|run|schedule|batch|claude-api|update-config|keybindings-help|fewer-permission-prompts|plugin-authoring|workflow-authoring|dataviz|debug|artifact-[\w-]+)$/u

// Secrets never reach the output: masked before anything is clipped or stored.
const SECRETS = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/ug, /\bgh[pousr]_[A-Za-z0-9]{16,}/ug, /\bgithub_pat_[A-Za-z0-9_]{16,}/ug, /\bxox[abprs]-[A-Za-z0-9-]{8,}/ug,
  /\bAKIA[0-9A-Z]{12,}/ug, /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/ugi,
  // scheme://user:pass@ up to the last '@' before the host (a password may hold '@' or '/')
  /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s]*@(?=[^\s@]*(?:[\s/]|$))/ugi,
  /\b(?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*\S+/ugi,
  /[A-Za-z0-9+/=_-]{32,}/ug,
]
export const mask = (s: string | null | undefined): string => SECRETS.reduce((t, r) => t.replace(r, '[redacted]'), s ?? '')
export const clip = (s: string | null | undefined, n: number): string => { const t = (s ?? '').replace(/\s+/ug, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t }
export const safe = (s: string | null | undefined, n = 120): string => clip(mask(s), n)

const hash = (t: string): string => createHash('sha1').update(t).digest('base64').slice(0, 12)
const median = (a: number[]): number => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2
}
const projOf = (d: string): string => d.replace(/--claude-worktrees-.*/u, '')

type Kind = 'h' | 'm' | 'p'
export interface Prompt { text: string; cmd: string | undefined; kind: Kind }
// The prompt a user line carries: {text, cmd, kind: 'h' human | 'm' machine | 'p' element pick}, or null.
export function promptOf(o: Obj): Prompt | null {
  if (o['isMeta'] === true || o['isCompactSummary'] === true || o['isSidechain'] === true) return null
  const c = isObj(o['message']) ? o['message']['content'] : undefined
  let raw: string
  if (typeof c === 'string') raw = c
  else if (Array.isArray(c)) {
    if (c.some((b) => isObj(b) && b['type'] === 'tool_result')) return null
    raw = c.filter((b): b is Obj => isObj(b) && b['type'] === 'text').map((b) => String(b['text'])).join('\n')
  } else return null
  raw = raw.trim()
  if (SKIP.test(raw)) return null
  const cmd = /<command-name>\s*\/?([^<\s]+)\s*<\/command-name>/u.exec(raw)?.[1]
  let text = raw.replace(NOISE, '').trim()
  if (cmd !== undefined) text = `/${cmd} ${/<command-args>([\s\S]*?)<\/command-args>/u.exec(raw)?.[1] ?? ''}`.trim()
  if (!text || SKIP.test(text)) return null
  return { text, cmd, kind: text.startsWith('<launch-selected-element>') ? 'p' : MACHINE.test(text) ? 'm' : 'h' }
}

export interface Ev { ts: string; key: string; kind: Kind; strict: boolean; broad: boolean; plain: boolean; text: string }
export interface Scan { id: string; file: string; maxCtx: number; agents: number; calls: Record<string, number>; cmds: Record<string, number>; events: Ev[] }
const bump = (m: Record<string, number>, k: string, by = 1): void => { m[k] = (m[k] ?? 0) + by }

// Streams one transcript. headOnly stops after the first prompt (only its start and clone key are needed).
export async function scanFile(file: string, headOnly = false): Promise<Scan> {
  const s: Scan = { id: file.replace(/^.*[\\/]/u, '').replace(/\.jsonl$/u, ''), file, maxCtx: 0, agents: 0, calls: {}, cmds: {}, events: [] }
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  for await (const line of rl) {
    if (line.includes('"isSidechain":true')) continue
    const queued = line.includes('"queued_command"') && line.includes('"type":"attachment"')
    if (queued || line.includes('"type":"user"')) {
      if (!queued && line.includes('"type":"tool_result"')) continue
      let parsed: unknown
      try { parsed = JSON.parse(line) } catch { continue }
      if (!isObj(parsed)) continue
      let o: Obj = parsed
      // A message typed while the assistant works: a queued_command attachment whose origin is a human.
      if (queued) {
        const a = o['attachment']
        if (!isObj(a) || a['type'] !== 'queued_command' || !isObj(a['origin']) || a['origin']['kind'] !== 'human' || typeof a['prompt'] !== 'string') continue
        o = { timestamp: o['timestamp'], message: { content: a['prompt'] } }
      }
      const p = promptOf(o)
      const ts = str(o['timestamp'])
      if (!p || ts === undefined) continue
      if (p.cmd !== undefined && !CMD_BUILTIN.has(p.cmd)) bump(s.cmds, p.cmd)
      const h = p.kind === 'h'
      s.events.push({
        ts, key: ts.slice(0, 19) + '\0' + hash(p.text), kind: p.kind,
        strict: h && STRICT.test(p.text), broad: h && BROAD.test(p.text), plain: h && PLAIN.test(p.text),
        text: h && !p.text.startsWith('/') && p.text.length <= 1500 ? clip(mask(p.text), 400) : '',
      })
      if (headOnly) break
    } else if (!headOnly && line.includes('"type":"assistant"')) {
      const u = line.indexOf('"usage":{')
      if (u >= 0) {
        const w = line.slice(u, u + 500)
        const n = (k: string): number => +(new RegExp(`"${k}":(\\d+)`, 'u').exec(w)?.[1] ?? 0)
        const c = n('input_tokens') + n('cache_read_input_tokens') + n('cache_creation_input_tokens')
        if (c > s.maxCtx) s.maxCtx = c
      }
      if (!line.includes('"type":"tool_use"')) continue
      for (const m of line.matchAll(/"type":"tool_use","id":"[^"]*","name":"(Skill|Agent|Task)"(?:,"input":\{[^}]{0,400}?"skill":"([^"]+)")?/ug)) {
        if (m[1] !== 'Skill') s.agents++
        else if (m[2] !== undefined) bump(s.calls, m[2])
      }
    }
  }
  return s
}

// Skills installed: plugin skills (installPaths of installed_plugins.json) and personal ~/.claude/skills.
export function installedSkills(cfg: string): string[] {
  const out = new Set<string>()
  const add = (prefix: string, dir: string): void => {
    let ents
    try { ents = readdirSync(join(dir, 'skills'), { withFileTypes: true }) } catch { return }
    for (const e of ents) if (e.isDirectory() && existsSync(join(dir, 'skills', e.name, 'SKILL.md'))) out.add(prefix + e.name)
  }
  try {
    const j: unknown = JSON.parse(readFileSync(join(cfg, 'plugins', 'installed_plugins.json'), 'utf8'))
    const plugins = isObj(j) && isObj(j['plugins']) ? j['plugins'] : {}
    for (const [k, v] of Object.entries(plugins)) for (const i of Array.isArray(v) ? v : [v]) if (isObj(i) && typeof i['installPath'] === 'string') add((k.split('@')[0] ?? '') + ':', i['installPath'])
  } catch {
    // no plugin list
  }
  add('', cfg)
  return [...out].sort()
}

const catOf = (n: string): string => n.startsWith('makarasty-tools:') ? 'makarasty-tools' : n.startsWith('makarasty:') ? 'makarasty' : SK_BUILTIN.test(n) ? 'built-in' : 'third-party'

interface Sess extends Scan { proj: string; birth: number; start: string; key: string; born: string }
interface Pr extends Ev { sid: string; proj: string }
interface Data { chats: Sess[]; clones: Sess[]; prompts: Pr[]; accounts: Map<string, string> }
type Metrics = Record<string, number>
interface Measured { m: Metrics; sk: Record<string, number>; per: Record<string, number>; acct: Record<string, number>; hp: Pr[] }

// Everything the report needs from [from, to) ISO strings, given the deduped sessions and prompts.
function measure(D: Data, from: string, to: string, mine: string[] = []): Measured {
  const inW = (ts: string): boolean => ts >= from && ts < to
  const chats = D.chats.filter((s) => inW(s.born))
  const clones = D.clones.filter((s) => inW(s.born))
  const ps = D.prompts.filter((p) => inW(p.ts))
  const hp = ps.filter((p) => p.kind === 'h')
  const pct = (n: number, d: number): number => d ? +(100 * n / d).toFixed(1) : 0
  const ctx = chats.filter((s) => s.maxCtx > 0)
  const c4 = ctx.filter((s) => s.maxCtx > 4e5).length
  const c7 = ctx.filter((s) => s.maxCtx > 7e5).length
  const sk: Record<string, number> = {}
  const per: Record<string, number> = {}
  for (const s of chats) {
    const names = new Set([...Object.keys(s.calls), ...Object.keys(s.cmds)])
    // a command and its Skill call are one use
    for (const n of names) { bump(sk, n, Math.max(s.calls[n] ?? 0, s.cmds[n] ?? 0)); bump(per, n) }
  }
  const bycat: Record<string, number> = { makarasty: 0, 'makarasty-tools': 0, 'third-party': 0, 'built-in': 0 }
  for (const [n, v] of Object.entries(sk)) bump(bycat, catOf(n), v)
  const acct: Record<string, number> = {}
  for (const p of hp) bump(acct, D.accounts.get(p.sid) ?? 'cli')
  const m: Metrics = {
    chats: chats.length, prompts: hp.length, ppc: +(hp.length / (chats.length || 1)).toFixed(1), projects: new Set(hp.map((p) => p.proj)).size,
    strict: pct(hp.filter((p) => p.strict).length, hp.length), broad: pct(hp.filter((p) => p.broad).length, hp.length), plain: pct(hp.filter((p) => p.plain).length, hp.length),
    clone: pct(clones.length, chats.length + clones.length),
    c400: c4, c400p: pct(c4, ctx.length), c700: c7, c700p: pct(c7, ctx.length),
    agents: median(chats.map((s) => s.agents)), skills: Object.values(bycat).reduce((a, b) => a + b, 0),
    'sk:makarasty': bycat['makarasty'] ?? 0, 'sk:makarasty-tools': bycat['makarasty-tools'] ?? 0, 'sk:third-party': bycat['third-party'] ?? 0, 'sk:built-in': bycat['built-in'] ?? 0,
    self: pct(hp.filter((p) => mine.some((x) => p.proj.toLowerCase().includes(x))).length, hp.length),
    machine: ps.filter((p) => p.kind === 'm').length, picks: ps.filter((p) => p.kind === 'p').length,
  }
  return { m, sk, per, acct, hp }
}

// Phrases of 6+ words typed in at least `minChats` different chats; overlapping ones are merged into the commonest.
export function repeated(hp: { sid: string; text: string }[], { n = 6, minChats = 3, top = 10 } = {}): { phrase: string; chats: number }[] {
  const seen = new Map<string, { n: number; last: number }>()
  let cur: string | null = null
  let ci = -1
  for (const p of [...hp].sort((a, b) => (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0))) {
    if (!p.text || p.text.startsWith('/')) continue
    if (p.sid !== cur) { cur = p.sid; ci++ }
    // urls, paths and key=value pairs are pasted data, not instructions
    const w = p.text.toLowerCase().replace(/\S*[\\/:=]\S*/ug, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 60)
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n)
      if (new Set(g).size < 4 || g.filter((x) => /^\d+$/u.test(x)).length > 1 || g.includes('redacted')) continue
      const k = g.join(' ')
      const e = seen.get(k)
      if (!e) seen.set(k, { n: 1, last: ci }); else if (e.last !== ci) { e.n++; e.last = ci }
    }
  }
  const cand = [...seen].filter(([, e]) => e.n >= minChats).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))
  const picked: { phrase: string; chats: number; ws: Set<string> }[] = []
  for (const [k, e] of cand) {
    const ws = new Set(k.split(' '))
    if (picked.some((q) => [...ws].filter((x) => q.ws.has(x)).length / ws.size >= 0.5)) continue
    picked.push({ phrase: safe(k), chats: e.n, ws })
    if (picked.length >= top) break
  }
  return picked.map(({ phrase, chats }) => ({ phrase, chats }))
}

// --prompts <dir>: the window's human prompts for readers (selfreview developer.md), one JSONL per project, clones already
// merged, secrets masked, each cut to 400 characters; index.json lists the files biggest first with their counts.
function writePrompts(dir: string, D: Data, from: string, to: string): void {
  mkdirSync(dir, { recursive: true })
  const by = new Map<string, { chat: string; at: string; strict: boolean; broad: boolean; text: string }[]>()
  for (const p of D.prompts) {
    if (p.kind !== 'h' || !p.text || p.ts < from || p.ts >= to) continue
    const rows = by.get(p.proj) ?? []
    by.set(p.proj, rows)
    rows.push({ chat: p.sid, at: p.ts, strict: p.strict, broad: p.broad, text: p.text })
  }
  const index = [...by].sort((a, b) => b[1].length - a[1].length).map(([proj, rows], i) => {
    const file = `${String(i + 1).padStart(3, '0')}-${proj.replace(/[^\w.-]/ug, '_').slice(-60)}.jsonl`
    writeFileSync(join(dir, file), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
    return { proj, file, prompts: rows.length, chats: new Set(rows.map((r) => r.chat)).size, strict: rows.filter((r) => r.strict).length, broad: rows.filter((r) => r.broad).length }
  })
  writeFileSync(join(dir, 'index.json'), JSON.stringify(index, null, 1))
}

export interface Report {
  generated: string; since: string; until: string; prevSince: string; prevUntil: string; window: Metrics; previous: Metrics
  topSkills: { name: string; uses: number; chats: number | undefined; cat: string }[]; unusedSkills: string[]; installedSkills: number
  accounts: Record<string, number>; repeated: { phrase: string; chats: number }[]; scanned: { files: number; full: number; head: number; sessions: number }
}
export interface CollectOpts { cfg: string; since: string; until: string; log?: (m: string) => void; prompts?: string | null | undefined }

export async function collect({ cfg, since, until, log = () => {}, prompts }: CollectOpts): Promise<Report> {
  const from = since + 'T00:00:00.000Z'
  const to = new Date(Date.parse(until + 'T00:00:00Z') + DAY).toISOString()
  const span = Date.parse(to) - Date.parse(from)
  const pFrom = new Date(Date.parse(from) - span).toISOString()
  const root = join(cfg, 'projects')
  const sessions: Sess[] = []
  let dirs: string[] = []
  try { dirs = readdirSync(root) } catch {
    // no projects folder
  }
  const files: { p: string; proj: string; mtime: number; birth: number }[] = []
  for (const d of dirs) {
    if (d.includes('AppData-Local-Temp')) continue
    let ents
    try { ents = readdirSync(join(root, d), { withFileTypes: true }) } catch { continue }
    for (const e of ents) {
      if (!e.isFile() || !e.name.endsWith('.jsonl')) continue
      const p = join(root, d, e.name)
      try { const st = statSync(p); files.push({ p, proj: projOf(d), mtime: st.mtimeMs, birth: st.birthtimeMs || st.mtimeMs }) } catch {
        // gone meanwhile
      }
    }
  }
  const cut = Date.parse(pFrom) - DAY
  let full = 0
  let head = 0
  let i = 0
  for (const f of files) {
    const h = f.mtime < cut
    let s: Scan
    try { s = await scanFile(f.p, h) } catch { continue }
    // the first event is the first prompt
    s.events.sort((a, b) => (a.ts < b.ts ? -1 : 1))
    const first = s.events[0]
    if (!first) continue
    if (h) head++; else full++
    sessions.push({ ...s, proj: f.proj, birth: f.birth, start: first.ts, key: first.key, born: '' })
    if (++i % 300 === 0) log(`${i}/${files.length} files`)
  }
  // the earliest session owns a prompt (ts to the second + text); clones copy history, so their copies are not theirs
  sessions.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.birth - b.birth || (a.id < b.id ? -1 : 1)))
  const seen = new Set<string>()
  const firstKeys = new Set<string>()
  const D: Data = { chats: [], clones: [], prompts: [], accounts: new Map() }
  for (const s of sessions) {
    const clone = firstKeys.has(s.key)
    firstKeys.add(s.key)
    let born: string | null = null
    for (const e of s.events) {
      if (seen.has(e.key)) continue
      seen.add(e.key); born ??= e.ts
      D.prompts.push({ ...e, sid: s.id, proj: s.proj })
    }
    if (clone) { s.born = born ?? s.events.at(-1)?.ts ?? s.start; D.clones.push(s) } else { s.born = s.start; D.chats.push(s) }
  }
  if (prompts !== undefined && prompts !== null) writePrompts(prompts, D, from, to)
  for (const [id, c] of desktopChats(Date.parse(pFrom))) D.accounts.set(id, c.account)
  const mine = selfProjects(cfg)
  const cur = measure(D, from, to, mine)
  const prev = measure(D, pFrom, from, mine)
  const sp = await spawns(root, pFrom)
  Object.assign(cur.m, checkShare(sp, from, to))
  Object.assign(prev.m, checkShare(sp, pFrom, from))
  const installed = installedSkills(cfg)
  const used = new Set(Object.keys(cur.sk))
  const bare = new Set([...used].filter((n) => !n.includes(':')))
  const top = Object.entries(cur.sk).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 15).map(([name, uses]) => ({ name, uses, chats: cur.per[name], cat: catOf(name) }))
  const total = Math.max(1, cur.m['prompts'] ?? 0)
  return {
    generated: new Date().toISOString(), since, until, prevSince: pFrom.slice(0, 10), prevUntil: new Date(Date.parse(from) - DAY).toISOString().slice(0, 10),
    window: cur.m, previous: prev.m, topSkills: top,
    unusedSkills: installed.filter((n) => !used.has(n) && !bare.has(n.slice(n.indexOf(':') + 1))), installedSkills: installed.length,
    accounts: Object.fromEntries(Object.entries(cur.acct).map(([a, n]) => [a, +(100 * n / total).toFixed(1)])),
    repeated: repeated(cur.hp), scanned: { files: files.length, full, head, sessions: sessions.length },
  }
}

// A review, red-team, judge or verify spawn, by agent type or brief title. 2026-12-02..08: 191 of 514 spawns and 22.7 % of
// subagent output tokens, while Anthropic's harness guidance measured per-step reviewers at +89 % cost for no
// accuracy gain [M109]; the row makes that share visible week by week.
const CHECK_SPAWN = /review|ревью|red ?team|judge|verif|провер|audit|re-?check|critique|grade/iu
type Spawn = { at: string; check: boolean; out: number }

// One subagent: its first timestamp, whether it checks other work, and its output tokens (one count per API message:
// a message's content blocks are written as lines that repeat its usage).
async function spawnOf(meta: Obj | undefined, jf: string): Promise<Spawn> {
  const per = new Map<string, number>()
  let at = ''
  for await (const line of createInterface({ input: createReadStream(jf), crlfDelay: Infinity })) {
    if (!at) at = /"timestamp":"([^"]+)"/u.exec(line)?.[1] ?? ''
    const u = /"id":"(msg_[^"]+)"[\s\S]*?"usage":\{[^}]*?"output_tokens":(\d+)/u.exec(line)
    if (u?.[1] !== undefined && u[2] !== undefined) per.set(u[1], Number(u[2]))
  }
  const check = (str(meta?.['agentType']) ?? '').includes('reviewer') || CHECK_SPAWN.test(str(meta?.['description']) ?? '')
  return { at, check, out: [...per.values()].reduce((a, b) => a + b, 0) }
}

const ls = (p: string): string[] => { try { return readdirSync(p) } catch { return [] } }

// Every subagent of a main chat whose transcript changed since `from`.
export async function spawns(root: string, from: string): Promise<Spawn[]> {
  const out: Spawn[] = []
  const since = Date.parse(from)
  const metas = ls(root).filter((d) => !d.includes('AppData-Local-Temp'))
    .flatMap((d) => ls(join(root, d)).map((s) => join(root, d, s, 'subagents')))
    .flatMap((sd) => ls(sd).filter((n) => n.endsWith('.meta.json')).map((n) => join(sd, n)))
  for (const m of metas) {
    const jf = m.slice(0, -'.meta.json'.length) + '.jsonl'
    try { if (statSync(jf).mtimeMs < since) continue } catch { continue }
    out.push(await spawnOf(jsonObj(readFileSync(m, 'utf8')), jf))
  }
  return out
}

function checkShare(all: Spawn[], from: string, to: string): Metrics {
  const w = all.filter((x) => x.at >= from && x.at < to)
  const tot = w.reduce((a, x) => a + x.out, 0)
  const chk = w.filter((x) => x.check)
  return { spawns: w.length, chkn: chk.length, chk: tot ? +(100 * chk.reduce((a, x) => a + x.out, 0) / tot).toFixed(1) : 0 }
}

type RowKind = 'n' | 'x' | 'pct'
const ROWS: [string, string, RowKind][] = [
  ['chats', 'chats', 'n'], ['prompts', 'human prompts', 'n'], ['ppc', 'prompts per chat', 'x'], ['projects', 'projects', 'n'],
  ['strict', 'strict corrections %', 'pct'], ['broad', 'broad corrections %', 'pct'], ['plain', 'plain-language asks %', 'pct'], ['clone', 'clone %', 'pct'],
  ['c400', 'chats over 400k', 'n'], ['c400p', '  as % of chats', 'pct'], ['c700', 'chats over 700k', 'n'], ['c700p', '  as % of chats', 'pct'],
  ['agents', 'median agents per chat', 'x'], ['spawns', 'subagents', 'n'], ['chkn', '  review/check subagents', 'n'], ['chk', '  their share of subagent output %', 'pct'],
  ['skills', 'skill calls', 'n'],
  ['sk:makarasty', '  makarasty', 'n'], ['sk:makarasty-tools', '  makarasty-tools', 'n'], ['sk:third-party', '  third-party', 'n'], ['sk:built-in', '  built-in', 'n'],
  ['self', 'self-tooling share of prompts %', 'pct'], ['machine', 'machine prompts (excluded)', 'n'], ['picks', 'element picks (excluded)', 'n'],
]
const HEAD = ['strict', 'c700', 'c700p', 'clone']

const delta = (a: number, b: number, kind: RowKind): string => {
  const d = +(a - b).toFixed(1)
  const sg = d > 0 ? '+' : ''
  if (kind === 'pct') return `${sg}${d} pp`
  if (kind === 'x') return `${sg}${d}`
  return `${sg}${d}` + (b ? ` (${sg}${Math.round(100 * (a - b) / b)}%)` : '')
}

export function render(r: Report, saved?: Saved | null): string {
  const W = r.window
  const P = r.previous
  const S = saved?.window
  const v = (m: Metrics, k: string): number => m[k] ?? 0
  const cell = (m: Metrics, k: string, kind: RowKind): string => kind === 'pct' ? v(m, k) + '%' : String(v(m, k))
  const L = [`# Self review: ${r.since} to ${r.until} vs ${r.prevSince} to ${r.prevUntil}`, '']
  L.push('Headline: ' + HEAD.map((k) => { const row = ROWS.find((x) => x[0] === k) ?? [k, k, 'n']; return `${row[1].trim()} ${cell(W, k, row[2])} (${delta(v(W, k), v(P, k), row[2])})` }).join('; '), '')
  const rows: string[][] = [['metric', 'now', 'before', 'change', ...(S ? [`vs saved ${saved?.until}`] : [])]]
  for (const [k, name, kind] of ROWS) rows.push([name, cell(W, k, kind), cell(P, k, kind), delta(v(W, k), v(P, k), kind), ...(S ? [kind === 'n' || S[k] == null ? '-' : delta(v(W, k), v(S, k), kind)] : [])])
  const w = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((x) => (x[i] ?? '').length)))
  rows.forEach((x, j) => { L.push('| ' + x.map((c, i) => c.padEnd(w[i] ?? 0)).join(' | ') + ' |'); if (!j) L.push('|' + w.map((n) => '-'.repeat(n + 2)).join('|') + '|') })
  L.push('', `Prompts by account: ${Object.entries(r.accounts).sort((a, b) => b[1] - a[1]).map(([a, x]) => `${a} ${x}%`).join(', ') || '-'}`)
  L.push('', 'Top skills (now):', ...(r.topSkills.length ? r.topSkills.map((s, i) => `${String(i + 1).padStart(2)}. ${s.name}  ${s.uses} uses in ${s.chats} chats  [${s.cat}]`) : ['  none']))
  L.push('', `Installed but not called in the window (${r.unusedSkills.length} of ${r.installedSkills}): ${r.unusedSkills.join(', ') || 'none'}`)
  L.push('', 'Most repeated instructions (6+ words, 3+ chats):', ...(r.repeated.length ? r.repeated.map((x, i) => `${String(i + 1).padStart(2)}. ${x.chats} chats: "${x.phrase}"`) : ['  none']))
  L.push('', `Read ${r.scanned.full} transcripts in full and ${r.scanned.head} to their first prompt (${r.scanned.files} files, ${r.scanned.sessions} with a prompt).`)
  return L.join('\n')
}

/** The two fields of an earlier saved report that render compares against. */
export interface Saved { until: string; window: Metrics }
function savedOf(j: unknown): Saved | null {
  if (!isObj(j) || !isObj(j['window'])) return null
  const window: Metrics = {}
  for (const [k, v] of Object.entries(j['window'])) if (typeof v === 'number') window[k] = v
  return { until: str(j['until']) ?? '', window }
}

function latestSaved(dir: string, until: string): Saved | null {
  let names: string[] = []
  try { names = readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/u.test(n) && n < until + '.json').sort() } catch {
    // no saved reports
  }
  const last = names.at(-1)
  if (last === undefined) return null
  try { return savedOf(JSON.parse(readFileSync(join(dir, last), 'utf8'))) } catch { return null }
}

const isDate = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/u.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'))

export async function run(argv: string[], cfg: string): Promise<string> {
  const flag = (n: string): string | undefined => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1] }
  const today = new Date().toISOString().slice(0, 10)
  let until = flag('--until') ?? 'today'
  if (until === 'today') until = today
  let since = flag('--since')
  if (!isDate(until)) throw new Error(`--until must be YYYY-MM-DD or today, got ${until}`)
  since ??= new Date(Date.parse(until + 'T00:00:00Z') - 30 * DAY).toISOString().slice(0, 10)
  if (!isDate(since) || since > until) throw new Error(`--since must be YYYY-MM-DD and not after --until, got ${since}`)
  const prompts = flag('--prompts')
  if (argv.includes('--prompts') && prompts === undefined) throw new Error('--prompts needs a folder')
  const r = await collect({ cfg, since, until, log: (m) => { process.stderr.write(m + '\n') }, prompts })
  const dir = join(cfg, 'makarasty', 'selfreview')
  const saved = latestSaved(dir, until)
  if (argv.includes('--save')) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, until + '.json'), JSON.stringify(r, null, 1)) }
  return argv.includes('--json') ? JSON.stringify(r, null, 1) : render(r, saved)
}

async function selftest(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'selfreview-st-'))
  try {
    const cfg = join(root, 'cfg')
    const pdir = join(cfg, 'projects', 'C--x-makarasty-claude')
    const odir = join(cfg, 'projects', 'C--x-other')
    process.env['HISTORY_PROFILES_DIR'] = join(root, 'profiles')
    for (const d of [pdir, odir, join(cfg, 'projects', 'C--x-AppData-Local-Temp-scratch'), join(pdir, 'sub', 'subagents')]) mkdirSync(d, { recursive: true })
    const U = (text: string, ts: string, extra: Obj = {}): string => JSON.stringify({ type: 'user', isSidechain: false, timestamp: ts, message: { role: 'user', content: text }, ...extra })
    const A = (content: unknown[], ts: string, ctx = 1000): string => JSON.stringify({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content, usage: { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: ctx - 2, output_tokens: 5 } } })
    const T = (name: string, input: Obj): Obj => ({ type: 'tool_use', id: 'toolu_1', name, input })
    const phrase = 'всегда сначала покажи мне план перед правками'
    // window 2026-10-10..2026-10-20 (11 days), previous 2026-09-29..2026-10-09
    const a = [U('привет сделай задачу один', '2026-10-12T10:00:00.000Z'),
      A([T('Skill', { skill: 'makarasty-tools:forge' }), T('Agent', { description: 'x' }), T('Agent', { description: 'y' })], '2026-10-12T10:01:00.000Z', 750000),
      U('ты уверен? перепроверь', '2026-10-12T10:05:00.000Z'),
      U('это не то, переделай', '2026-10-12T10:06:00.000Z'),
      U('простым языком объясни', '2026-10-12T10:07:00.000Z'),
      U('Continue work handed off from the chat x', '2026-10-12T10:08:00.000Z'),
      U('<launch-selected-element>div</launch-selected-element>', '2026-10-12T10:09:00.000Z'),
      U('my key sk-abcdefghijklmnopqrstuvwxyz123456 and password=hunter2 ' + phrase, '2026-10-12T10:10:00.000Z'),
      U('<command-name>/makarasty-tools:unfinished</command-name><command-args>3</command-args>', '2026-10-12T10:11:00.000Z'),
      U('', '2026-10-12T10:12:00.000Z', { message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } })].join('\n')
    writeFileSync(join(pdir, 'a.jsonl'), a)
    writeFileSync(join(pdir, 'a-clone.jsonl'), a.split('\n').slice(0, 3).join('\n') + '\n' + U('новый вопрос после клона', '2026-10-15T09:00:00.000Z'))
    // a reviewer whose one message is written as two lines (30 output tokens, counted once) and a coder with 70
    const SA = (id: string, n: number): string => JSON.stringify({ type: 'assistant', timestamp: '2026-10-12T11:01:00.000Z', message: { id, role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: n } } })
    const sub = join(pdir, 'sub', 'subagents')
    writeFileSync(join(sub, 'agent-1.jsonl'), [U('subagent prompt', '2026-10-12T11:00:00.000Z'), SA('msg_a', 30), SA('msg_a', 30)].join('\n'))
    writeFileSync(join(sub, 'agent-1.meta.json'), JSON.stringify({ agentType: 'makarasty:fleet-reviewer', description: 'Task 3' }))
    writeFileSync(join(sub, 'agent-2.jsonl'), [U('fix it', '2026-10-12T11:00:00.000Z'), SA('msg_b', 70)].join('\n'))
    writeFileSync(join(sub, 'agent-2.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'Fix the parser' }))
    writeFileSync(join(cfg, 'projects', 'C--x-AppData-Local-Temp-scratch', 't.jsonl'), U('temp project prompt', '2026-10-12T11:00:00.000Z'))
    writeFileSync(join(odir, 'b.jsonl'), [U('второй чат ' + phrase, '2026-10-13T10:00:00.000Z'), U('doesn\'t work, still broken', '2026-10-13T10:01:00.000Z'), A([T('Skill', { skill: 'foo' })], '2026-10-13T10:02:00.000Z', 450000)].join('\n'))
    writeFileSync(join(odir, 'c.jsonl'), U('третий чат ' + phrase + ' пожалуйста', '2026-10-14T10:00:00.000Z'))
    writeFileSync(join(odir, 'old.jsonl'), [U('старый чат', '2026-10-01T10:00:00.000Z'), U('зачем ты это сделал', '2026-10-01T10:01:00.000Z')].join('\n'))
    // the app's record puts chat c on the "dev" account
    const rdir = join(root, 'profiles', 'dev', 'claude-code-sessions', 'a', 'o'); mkdirSync(rdir, { recursive: true })
    writeFileSync(join(rdir, 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'), JSON.stringify({ sessionId: 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cliSessionId: 'c', title: 'C' }))
    const plug = join(root, 'plug'); mkdirSync(join(plug, 'skills', 'forge'), { recursive: true }); mkdirSync(join(plug, 'skills', 'idle'), { recursive: true })
    writeFileSync(join(plug, 'skills', 'forge', 'SKILL.md'), '---\n---\n'); writeFileSync(join(plug, 'skills', 'idle', 'SKILL.md'), '---\n---\n')
    mkdirSync(join(cfg, 'skills', 'foo'), { recursive: true }); writeFileSync(join(cfg, 'skills', 'foo', 'SKILL.md'), '---\n---\n')
    mkdirSync(join(cfg, 'plugins'), { recursive: true })
    mkdirSync(join(cfg, 'makarasty', 'selfreview'), { recursive: true })
    writeFileSync(join(cfg, 'makarasty', 'selfreview', 'self-projects.txt'), 'makarasty-claude\r\n\r\n')
    // a message typed while the assistant works counts; a queued notification from a tool does not
    const qf = join(root, 'q.jsonl')
    const Q = (kind: string, prompt: string): string => JSON.stringify({ type: 'attachment', isSidechain: false, timestamp: '2026-10-12T10:00:00.000Z', attachment: { type: 'queued_command', prompt, origin: { kind } } })
    writeFileSync(qf, [Q('human', 'стоп, ты уверен?'), Q('task-notification', 'agent finished')].join('\n'))
    const qs = await scanFile(qf)
    assert.deepEqual(qs.events.map((e) => [e.kind, e.strict]), [['h', true]], 'queued human message read, notification skipped')
    writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'makarasty-tools@m': [{ installPath: plug }] } }))

    const r = await collect({ cfg, since: '2026-10-10', until: '2026-10-20' })
    const W = r.window
    const P = r.previous
    assert.equal(W['chats'], 3, 'a, b, c are chats; the clone, subagent and temp project are not')
    assert.equal(W['clone'], 25, 'one clone of four sessions')
    assert.equal(W['prompts'], 10, 'human prompts after dedupe, machine/pick/tool_result out: ' + W['prompts'])
    assert.equal(W['machine'], 1); assert.equal(W['picks'], 1)
    assert.equal(W['strict'], 20, 'ты уверен + doesn\'t work of 10')
    assert.equal(W['broad'], 30, 'strict two plus "не то"')
    assert.equal(W['plain'], 10)
    assert.equal(W['c400'], 2); assert.equal(W['c700'], 1); assert.equal(W['c700p'], 50, 'two chats have usage: 750k and 450k')
    assert.equal(W['agents'], 0, 'median of 2,0,0'); assert.equal(W['sk:makarasty-tools'], 2, 'forge call and unfinished command'); assert.equal(W['sk:third-party'], 1)
    assert.equal(W['self'], 70, 'seven of ten prompts are in makarasty-claude')
    assert.equal(P['chats'], 1); assert.equal(P['strict'], 50)
    assert.deepEqual([W['spawns'], W['chkn'], W['chk'], P['spawns']], [2, 1, 30, 0], 'reviewer 30 of 100 output tokens, its two lines counted once')
    assert.ok(CHECK_SPAWN.test('Red team: Stedi NPI order') && !CHECK_SPAWN.test('Fix the parser'))
    assert.deepEqual(r.unusedSkills, ['makarasty-tools:idle'], 'forge and foo were called')
    assert.equal(r.accounts['dev'], 10, 'the one prompt of chat c is on the dev account; the rest have no app record')
    assert.equal(r.repeated.length, 1); assert.ok(r.repeated[0]?.chats === 3 && r.repeated[0].phrase.length <= 120, JSON.stringify(r.repeated))
    const text = render(r, null)
    assert.ok(!/sk-abcdef|hunter2|abcdefghijklmnopqrstuvwxyz123456/u.test(text + JSON.stringify(r)), 'secrets are masked')
    assert.ok(text.includes('strict corrections %') && text.includes('Headline'))
    assert.equal(mask('Authorization: Bearer abcdefgh12345678 ghp_' + 'a'.repeat(20) + ' AKIA' + 'B'.repeat(16)).includes('abcdefgh12345678'), false)
    assert.equal(mask('see postgres://admin:p4ss@db.prod:5432/x'), 'see [redacted]db.prod:5432/x', 'URL credentials go, host stays')
    assert.equal(mask('postgres://u:p@ss@db/x'), '[redacted]db/x', "an '@' in the password")
    assert.equal(mask('https://u:ab/cd@host'), '[redacted]host', "a '/' in the password")
    assert.ok(safe('x'.repeat(300)).length <= 120)
    // end to end: --save twice, the second shows the change since the first
    const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg }
    const me = fileURLToPath(import.meta.url)
    const go = (args: string[]) => spawnSync(process.execPath, [me, ...args], { encoding: 'utf8', env })
    const o1 = go(['--since', '2026-09-29', '--until', '2026-10-09', '--save'])
    assert.equal(o1.status, 0, o1.stderr); assert.ok(existsSync(join(cfg, 'makarasty', 'selfreview', '2026-10-09.json')) && !o1.stdout.includes('vs saved'))
    const o2 = go(['--since', '2026-10-10', '--until', '2026-10-20', '--save'])
    assert.ok(o2.stdout.includes('vs saved 2026-10-09'), o2.stdout)
    const win = jsonObj(go(['--since', '2026-10-10', '--until', '2026-10-20', '--json']).stdout)?.['window']
    assert.equal(isObj(win) ? win['chats'] : undefined, 3)
    assert.notEqual(go(['--since', 'junk']).status, 0, 'bad date fails')
    // --prompts: per-project files for readers, clones merged, machine prompts and commands out, secrets masked
    const pd = join(root, 'prompts')
    assert.equal(go(['--since', '2026-10-10', '--until', '2026-10-20', '--json', '--prompts', pd]).status, 0)
    const idxRaw: unknown = JSON.parse(readFileSync(join(pd, 'index.json'), 'utf8'))
    const idx = (Array.isArray(idxRaw) ? idxRaw : []).filter(isObj).map((x) => ({ file: str(x['file']) ?? '', prompts: x['prompts'], chats: x['chats'] }))
    assert.deepEqual(idx.map((x) => [x.prompts, x.chats]), [[6, 2], [3, 2]], JSON.stringify(idx))
    const rows = idx.flatMap((x) => readFileSync(join(pd, x.file), 'utf8').trim().split('\n').map((l) => jsonObj(l)).filter(isObj).map((row) => ({ text: str(row['text']) ?? '', strict: row['strict'] === true })))
    assert.equal(rows.filter((x) => x.text === 'привет сделай задачу один').length, 1, 'a prompt the clone copied is listed once')
    assert.ok(!rows.some((x) => /Continue work handed off|sk-abcdef|hunter2|unfinished/u.test(x.text)), 'no machine prompt, command or secret')
    assert.equal(rows.filter((x) => x.strict).length, 2)
    assert.notEqual(go(['--prompts']).status, 0, '--prompts with no folder fails')
    console.log('selfreview.mts selftest done')
  } finally { rmSync(root, { recursive: true, force: true }) }
}

async function main(argv: string[]): Promise<void> {
  if (argv[0] === '--selftest') return selftest()
  const cfg = envFirst(['CLAUDE_CONFIG_DIR'], join(homedir(), '.claude'))
  const t0 = Date.now()
  console.log(await run(argv, cfg))
  if (!argv.includes('--json')) console.error(`time ${((Date.now() - t0) / 1000).toFixed(1)}s, peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.stack : e); process.exit(1) })
}
