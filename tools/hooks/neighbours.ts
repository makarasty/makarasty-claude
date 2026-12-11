import type { EngineInterface, Register } from 'claude-code'
import { asText, field, filled, nodeEnv } from './narrow.mts'
import { PLUGIN_FRAME, ownWords } from './own-words.mts'
import { HOT_MS, RECENT_MS, changedBy, editNote, headMoves, liveHere, normPath, othersOn, parseIndex, refusal, sinceText, type Index, type Since, type Touch } from './neighbours.mts'

// Chats on this machine see each other's edits and know how old what they know is (the owner, 2026-12-11; design and
// numbers in neighbours.mts). Everything here reads the index live-index.mts writes and never waits for it: an index
// over 15 s old starts one detached rebuild (at most one per 10 s machine-wide) and the hook answers from what is on disk.
// - Edit/Write: another chat edited the file in the last 30 min → the edit runs and gets one note naming it and the age
//   (once per file and chat per 30 min). A Write over such a file, or any edit within 2 min of a chat whose turn is still
//   running, is refused once per change of the other chat; the same call sent again goes through.
// - SessionStart: other chats that edited files in this folder in the last 30 min (at most 5, 600 characters).
// - Each prompt the person types: what changed since this chat's last turn — files it worked on that another chat
//   changed, HEAD moves it did not make, memory and rule files changed (at most 800 characters). Silent when nothing did.
// MAKARASTY_NEIGHBOURS=off drops all of it.

// The rules registry's canary (forge/rules.mts) calls the note from this file.
export { editNote } from './neighbours.mts'

type D = Pick<EngineInterface,'env' | 'fs' | 'process' | 'plugin' | 'clock' | 'session'>

const STALE_MS = 15_000
const SPAWN_GAP_MS = 10_000
// An index this old at a chat's start is too incomplete to list who is working.
const START_MAX_AGE_MS = 5 * 60_000

async function configDir($: D): Promise<string | undefined> {
  const cfg = filled(await $.env.get('CLAUDE_CONFIG_DIR'))
  if (cfg !== undefined) return cfg.replaceAll('\\', '/')
  const home = filled(await $.env.get('USERPROFILE')) ?? filled(await $.env.get('HOME'))
  return home === undefined ? undefined : `${home.replaceAll('\\', '/')}/.claude`
}
// A function declaration: the engine follows $ past an import only into one.
async function off($: D): Promise<boolean> {
  return (await $.env.get('MAKARASTY_NEIGHBOURS')) === 'off'
}

// Starts live-index.mts from a node that exits at once, hidden, so no hook waits on the build and no console flashes.
const SPAWN = 'require("child_process").spawn(process.execPath,[process.argv[1],process.argv[2]],{detached:true,stdio:"ignore",windowsHide:true}).unref()'

async function refresh($: D, dir: string, now: number): Promise<void> {
  const marker = `${dir}/started`
  const last = Number(await $.fs.read(marker).catch(() => '0'))
  if (now - last < SPAWN_GAP_MS) return
  await $.fs.write(marker, String(now))
  await $.process.run(['node', '-e', SPAWN, `${$.plugin.root}/hooks/live-index.mts`, `${dir}/index.json`], { timeoutMs: 5000, env: nodeEnv($.plugin.root) })
}

let cache: { mtime: number; idx: Index } | undefined
// A config folder with no projects folder has no transcripts to index (a fresh install, a test world): nothing to build.
let projectsSeen = false
export async function readIndex($: D, maxAge = Infinity): Promise<Index | undefined> {
  const cfg = await configDir($)
  if (cfg === undefined) return undefined
  if (!projectsSeen) projectsSeen = (await $.fs.stat(`${cfg}/projects`).catch(() => undefined))?.kind === 'dir'
  if (!projectsSeen) return undefined
  const dir = `${cfg}/makarasty/live`
  const now = await $.clock.now()
  const st = await $.fs.stat(`${dir}/index.json`).catch(() => undefined)
  // Awaited: the start costs one short-lived node (~60 ms), at most once per 10 s across every chat.
  if (st === undefined || now - st.mtimeMs > STALE_MS) await refresh($, dir, now).catch(() => undefined)
  if (st === undefined || now - st.mtimeMs > maxAge) return undefined
  if (cache?.mtime !== st.mtimeMs) {
    const idx = parseIndex(await $.fs.read(`${dir}/index.json`))
    if (idx === undefined) return undefined
    cache = { mtime: st.mtimeMs, idx }
  }
  return cache.idx
}

// The key the index files a path under: where it lands, junctions followed; a new file keeps its own spelling.
async function keyOf($: D, path: string): Promise<string> {
  const st = await $.fs.stat(path, { resolve: true }).catch(() => undefined)
  return normPath(st?.realPath ?? path)
}

// The folder that holds `.git` above the session's folder (a worktree's own folder for a worktree) and its git dir.
async function repoTop($: D, cwd: string): Promise<{ top: string; gitDir: string } | undefined> {
  let dir = cwd.replaceAll('\\', '/').replace(/\/+$/u, '')
  for (let i = 0; i < 40 && dir.includes('/'); i++) {
    const st = await $.fs.stat(`${dir}/.git`).catch(() => undefined)
    if (st?.kind === 'dir') return { top: dir, gitDir: `${dir}/.git` }
    if (st?.kind === 'file') {
      const g = /^gitdir:\s*(.+?)\s*$/mu.exec(await $.fs.read(`${dir}/.git`).catch(() => ''))?.[1]
      return g === undefined ? undefined : { top: dir, gitDir: g.replaceAll('\\', '/') }
    }
    dir = dir.slice(0, dir.lastIndexOf('/'))
  }
  return undefined
}

// This chat's own doings the index has not caught up with yet, and its git calls (a HEAD move inside one is its own).
const ownEdits = new Map<string, number>()
const ownGit: [number, number][] = []
const noted = new Map<string, number>() // `${file}|${chat}` → when the note was given
const refused = new Set<string>() // `${file}|${chat}|${its edit time}`: refused once for that change of the other chat
let lastTurnEnd: number | undefined

export async function whoChanged($: D, path: string): Promise<string | undefined> {
  if (await off($)) return undefined
  const idx = await readIndex($)
  if (idx === undefined) return undefined
  const now = await $.clock.now()
  const t = othersOn(idx, await keyOf($, path), await $.session.id(), now)[0]
  return t === undefined ? undefined : changedBy(t, now)
}

const GIT_WRITE = /\bgit\b[^;&|\n]*?\s(commit|checkout|switch|merge|rebase|pull|reset|cherry-pick|revert|am|stash|restore)\b/u

async function since($: D, idx: Index, self: string, last: number, now: number, root: string, gitDir: string | undefined, cwd: string): Promise<string> {
  const me = idx.chats[self]
  const mine = new Map<string, number>()
  const put = (p: string, at: number) => mine.set(p, Math.max(mine.get(p) ?? 0, at))
  for (const [p, e] of Object.entries(me?.edits ?? {})) put(p, e.at)
  for (const [p, at] of Object.entries(me?.reads ?? {})) put(p, at)
  for (const [p, at] of ownEdits) put(p, at)
  const files: { path: string; t: Touch }[] = []
  for (const [p, myAt] of mine) {
    const t = othersOn(idx, p, self, now, now - last)[0]
    if (t !== undefined && t.at > last && t.at > myAt) files.push({ path: p, t })
  }
  files.sort((a, b) => b.t.at - a.t.at)
  const reflog = gitDir === undefined ? '' : await $.fs.read(`${gitDir}/logs/HEAD`).catch(() => '')
  const head = headMoves(reflog, last, ownGit)
  const cfg = await configDir($)
  const memory: { path: string; at: number }[] = []
  if (cfg !== undefined) {
    const enc = cwd.replace(/[^A-Za-z0-9]/gu, '-')
    const candidates: string[] = [`${cfg}/CLAUDE.md`, `${cfg}/makarasty/profile.md`, `${cfg}/makarasty/answers.md`, ...(root === '' ? [] : [`${root}/CLAUDE.md`])]
    for (const f of await $.fs.list(`${cfg}/projects/${enc}/memory`).catch(() => [])) if (f.kind === 'file' && f.name.endsWith('.md')) candidates.push(`${cfg}/projects/${enc}/memory/${f.name}`)
    const listed = new Set(files.map((f) => f.path))
    for (const c of candidates) {
      const st = await $.fs.stat(c).catch(() => undefined)
      const k = normPath(c)
      if (st === undefined || st.mtimeMs <= last || listed.has(k) || (ownEdits.get(k) ?? 0) >= st.mtimeMs - 5000) continue
      memory.push({ path: c, at: st.mtimeMs })
    }
  }
  const s: Since = { files, head, memory: memory.sort((a, b) => b.at - a.at) }
  return sinceText(s, last, now, root)
}

// The per-prompt text, '' for none: no index, no turn end known yet (a new chat: SessionStart covered it), or nothing changed.
async function sinceNote($: D): Promise<string> {
  if (await off($)) return ''
  const idx = await readIndex($)
  if (idx === undefined) return ''
  const self = await $.session.id()
  const now = await $.clock.now()
  const fromIndex = idx.chats[self]?.lastAt
  const last = lastTurnEnd ?? (fromIndex !== undefined && now - fromIndex > 60_000 ? fromIndex : undefined)
  if (last === undefined) return ''
  const cwd = await $.session.cwd()
  const repo = await repoTop($, cwd)
  const root = repo === undefined ? '' : await keyOf($, repo.top)
  return since($, idx, self, last, now, root, repo?.gitDir, cwd)
}

export const register: Register = (on) => {
  on('tool.call', { tool: /^(Edit|MultiEdit|Write|NotebookEdit)$/u }, async ($, e, next) => {
    // Decided first, the call run after: a failure of this hook must never run the call twice.
    let t: Touch | undefined
    let now = 0
    let file = ''
    try {
      const path = asText(field(e, 'file_path') ?? field(e, 'notebook_path'))
      const idx = path === '' || (await off($)) ? undefined : await readIndex($)
      if (idx !== undefined) {
        now = await $.clock.now()
        file = await keyOf($, path)
        ownEdits.set(file, now)
        t = othersOn(idx, file, await $.session.id(), now)[0]
      }
      if (t !== undefined) {
        const hot = t.chat.open && now - t.at < HOT_MS
        const overwrite = e.tool === 'Write' && (await $.fs.exists(path).catch(() => false))
        const once = `${file}|${t.chat.id}|${t.at}`
        if ((hot || overwrite) && !refused.has(once)) {
          refused.add(once)
          noted.set(`${file}|${t.chat.id}`, now)
          return { deny: refusal(t, now, e.tool) }
        }
      }
    } catch {
      t = undefined
    }
    const r = await next(e)
    if (t === undefined || r.deny !== undefined || r.isError) return r
    const k = `${file}|${t.chat.id}`
    if (now - (noted.get(k) ?? -RECENT_MS) < RECENT_MS || (r.context ?? []).some((c) => c.includes(`«${t.chat.title}»`))) return r
    noted.set(k, now)
    return { ...r, context: [...(r.context ?? []), editNote(t, now)] }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^(Bash|PowerShell)$/u }, async (_$, e, next) => {
    if (!GIT_WRITE.test(asText(field(e, 'command')))) return next(e)
    // The wall clock, not $.clock: these windows are compared with reflog times git wrote from that same clock.
    const start = Date.now()
    const r = await next(e)
    ownGit.push([start, Date.now()])
    if (ownGit.length > 50) ownGit.shift()
    return r
  }).catch((_$, e, next) => next(e))

  on('turn.complete', { reason: /^(answer|aborted|refusal|error)$/u }, async ($, e, next) => {
    if (e.agentId === undefined) lastTurnEnd = await $.clock.now()
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('prompt.submit', { text: /[\s\S]*/u }, async ($, e, next) => {
    const kind = e.origin?.kind
    const typed = e.turnId === undefined && (kind === 'composer' || kind === 'bridge') && ownWords(e.text) !== '' && !PLUGIN_FRAME.test(e.text)
    const text = typed ? await sinceNote($).catch(() => '') : ''
    return text === '' ? next(e) : next({ ...e, context: [...(e.context ?? []), text] })
  }).catch((_$, e, next) => next(e))

  on('classic.SessionStart', { source: /^(startup|resume|clear)$/u }, async ($, e, next) => {
    const out = await next(e)
    try {
      if (await off($)) return out
      const idx = await readIndex($, START_MAX_AGE_MS)
      const cwd = e.cwd ?? (await $.session.cwd())
      const repo = idx === undefined ? undefined : await repoTop($, cwd)
      if (idx === undefined || repo === undefined) return out
      const text = liveHere(idx, await keyOf($, repo.top), e.session_id ?? (await $.session.id()), await $.clock.now())
      return text === '' ? out : { ...out, additionalContext: [...(out.additionalContext ?? []), text] }
    } catch {
      return out
    }
  })
}
