import type { EngineInterface, Register } from 'claude-code'
import { field, filled, isList, nodeEnv } from './narrow.mts'

// The owner, 2026-12-11: chats obey stale context and rules «хотя все уже 200 раз поменялось». Once a day, at the first chat start,
// the chat is told which files and paths named by the texts every chat loads no longer exist, and fixes them.
// The check itself is skills/forge/links.mts (about 3 s: it walks the repo and the projects), so it never runs in the start-up:
// the start reads the snapshot it wrote, and starts a fresh run, detached and hidden, once that is a day old. A snapshot older
// than a day is not announced: its list may already be fixed, and a false "dead" costs the chat a wasted search.
// MAKARASTY_STALE_LINKS=off drops all of it.

// A chat is told the global texts' dead references and those in the memory of its own project (the session folder is the project
// folder or inside it), each group once a day: a LifeLines chat is not asked to fix another project's memory (the owner, 2026-12-11).

type Dollar = Pick<EngineInterface, 'env' | 'fs' | 'process' | 'plugin' | 'clock' | 'session'>

const DAY = 86400000
const HOUR = 3600000
const SHOW = 12

// Copied from gates.ts `base` (that file is not touched for this): where the state lives, or undefined with no config dir,
// USERPROFILE or HOME. A hooks module imports nothing but claude-code (no os.homedir()), and a path built from nothing would
// write under the drive root.
async function base($: Dollar): Promise<string | undefined> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg != null && cfg !== '') return `${cfg}/makarasty`
  const home = filled(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home != null && home !== '' ? `${home}/.claude/makarasty` : undefined
}

type Dead = { file: string; line: number; ref: string; hint?: string; project?: string }
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

// The snapshot links.mts --write made: when it was taken and what was dead then. Anything else in the file is no snapshot.
function parse(raw: string): { at: number; dead: Dead[] } | undefined {
  let j: unknown
  try { j = JSON.parse(raw) } catch { return undefined }
  const at = field(j, 'at')
  const list = field(j, 'dead')
  if (typeof at !== 'number' || !isList(list)) return undefined
  const dead: Dead[] = []
  for (const d of list) {
    const file = text(field(d, 'file'))
    const line = field(d, 'line')
    const ref = text(field(d, 'ref'))
    const hint = text(field(d, 'hint'))
    const project = text(field(d, 'project'))
    if (file !== undefined && typeof line === 'number' && ref !== undefined) dead.push({ file, line, ref, ...(hint === undefined ? {} : { hint }), ...(project === undefined ? {} : { project }) })
  }
  return { at, dead }
}

// Starts links.mts and does not wait: node starts it from a node that exits at once, so no console window flashes
// (windowsHide) and the chat's start-up never waits on the walk.
const SPAWN = 'require("child_process").spawn(process.execPath,[process.argv[1],"--json","--write",process.argv[2]],{detached:true,stdio:"ignore",windowsHide:true}).unref()'

async function refresh($: Dollar, dir: string, now: number): Promise<void> {
  const started = `${dir}/stale-links.started`
  const last = Number(await $.fs.read(started).catch(() => '0'))
  if (now - last < HOUR) return // a run that was started a moment ago is still walking
  await $.fs.write(started, String(now))
  await $.process.run(['node', '-e', SPAWN, `${$.plugin.root}/skills/forge/links.mts`, `${dir}/stale-links.json`], { timeoutMs: 5000, env: nodeEnv($.plugin.root) })
}

export const wording = (dead: readonly Dead[], day: string, script: string): string => {
  const shown = dead.slice(0, SHOW).map((d) => `- ${d.file}:${d.line} names ${d.ref}${d.hint === undefined ? '' : ` (${d.hint})`}`)
  return (
    `Dead references (the daily check of ${day}): ${dead.length} ${dead.length === 1 ? 'path' : 'paths'} named by the files every chat loads ${dead.length === 1 ? 'does' : 'do'} not exist on this machine:\n${shown.join('\n')}` +
    `${dead.length > SHOW ? `\n- and ${dead.length - SHOW} more` : ''}\n` +
    'Fix them early in this chat, before other work, and say in your report what you changed. A plugin file or a memory file: edit the line ' +
    "(the path was renamed or the thing is gone). The owner's own CLAUDE.md, profile.md or answers.md: fix the path when the file was only " +
    'renamed or moved, and say so; when the thing itself is gone, name the line in the report and leave his rule as it is. ' +
    `Full list: node ${script}. MAKARASTY_STALE_LINKS=off turns this off.`
  )
}

const GLOBAL = '*'

// The day each group was told, by project folder ('*' for the global texts); anything unreadable is nothing told.
function stamps(raw: string): Record<string, string> {
  try {
    const j: unknown = JSON.parse(raw)
    return Object.fromEntries(Object.entries(j !== null && typeof j === 'object' ? j : {}).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch { return {} }
}

const folder = (p: string): string => p.replaceAll('\\', '/').replace(/^\/([a-z])\//iu, '$1:/').replace(/\/+$/u, '').toLowerCase()
const within = (cwd: string, project: string): boolean => folder(cwd) === folder(project) || folder(cwd).startsWith(`${folder(project)}/`)

async function note($: Dollar): Promise<string | undefined> {
  if ((await $.env.get('MAKARASTY_STALE_LINKS')) === 'off') return undefined
  const dir = await base($)
  if (dir === undefined) return undefined
  const now = await $.clock.now()
  const raw = await $.fs.read(`${dir}/stale-links.json`).catch(() => undefined)
  const snap = raw === undefined ? undefined : parse(raw)
  if (snap === undefined || now - snap.at > DAY) {
    await refresh($, dir, now)
    return undefined
  }
  const cwd = await $.session.cwd().catch(() => '')
  const mine = snap.dead.filter((d) => d.project === undefined || (cwd !== '' && within(cwd, d.project)))
  if (mine.length === 0) return undefined
  const day = new Date(now).toISOString().slice(0, 10)
  const stamp = `${dir}/stale-links.stamp`
  const told = stamps(await $.fs.read(stamp).catch(() => ''))
  const fresh: Dead[] = []
  for (const group of [...new Set(mine.map((d) => d.project ?? GLOBAL))].sort()) {
    if (told[group] === day) continue
    told[group] = day
    fresh.push(...mine.filter((d) => (d.project ?? GLOBAL) === group))
  }
  if (fresh.length === 0) return undefined
  await $.fs.write(stamp, JSON.stringify(told))
  return wording(fresh, day, `${$.plugin.root}/skills/forge/links.mts`)
}

export const register: Register = (on) => {
  on('classic.SessionStart', { source: 'startup' }, async ($, e, next) => {
    const out = await next(e)
    const said = await note($).catch(() => undefined) // a check that fails must not cost the person their chat
    return said === undefined ? out : { ...out, additionalContext: [...(out.additionalContext ?? []), said] }
  })
}
