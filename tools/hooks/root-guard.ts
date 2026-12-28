import type { EngineInterface, Register } from 'claude-code'
import { asText, field } from './narrow.mts'
import { heredocs } from './shell-words.ts'

// Folders in the wrong place (the owner, 2026-12-28: «чтобы их нельзя было так криво создавать, а если создал криво, то уведомлять,
// чтобы ее почистить»). What lay on this machine then: C:\cases\999739989\info (a page address handed to a script as a folder: node on
// Windows reads `/cases/x` as C:\cases\x), files `[x.u.slice(0` in the home folder (`=>` in an unquoted script is a shell redirect) and
// a folder `UsersmkyDesktopprod-dumpDatabase` in a project (an eaten backslash path).
// Two halves: a line or a Write that names a new folder at a drive root is refused before it runs; what a script makes by itself is
// seen by listing the drive roots, the home folder and the working folder before and after the command, and told to the chat that ran it.
// A background command ends after its call returns, so what it makes later is not seen.

const DRIVES = ['C:', 'D:', 'E:']
const MAKES = /(?:^|[;&|({\n])\s*(?:sudo\s+)?(?:mkdir|md|New-Item|ni|git\s+clone)\s([^;&|\n]*)/giu
const WORDS = /"([^"]*)"|'([^']*)'|([^\s"']+)/gu

// `C:/cases` for any path on a drive, in either shell's spelling; undefined when the shell fills part of it in.
export function driveTop(path: string, tool: string): string | undefined {
  const s = path.replaceAll('\\', '/').replace(tool === 'Bash' ? /^\/([a-z])\//iu : /^\/(?=\w)/u, tool === 'Bash' ? '$1:/' : 'C:/')
  const m = /^([a-z]):\/+([^/]+)/iu.exec(s)
  if (m === null || /[$%`*?]/u.test(m[2] ?? '')) return undefined
  return `${(m[1] ?? '').toUpperCase()}:/${m[2] ?? ''}`
}

export function madeTops(command: string, tool: string): string[] {
  const out: string[] = []
  for (const line of heredocs(command, [], ' ').matchAll(MAKES)) {
    for (const w of (line[1] ?? '').matchAll(WORDS)) {
      const top = driveTop(w[1] ?? w[2] ?? w[3] ?? '', tool)
      if (top !== undefined) out.push(top)
    }
  }
  return [...new Set(out)]
}

// A name no person gives: a piece of code or a path whose separators were eaten (Git Bash writes a `:` in a name as a private-use character).
export const mangled = (name: string): boolean =>
  /^[[({$%=]|=>|^(?:undefined|null|NaN|\[object Object\])$|^[A-Z]?:?Users[a-z]+(?:Desktop|AppData|Documents|Downloads)|\p{Co}/u.test(name)

export const refusal = (top: string): string =>
  `Not created (root-guard): ${top} would be a new folder at the drive root, where nobody finds it again. Put it in the project's own temp ` +
  'folder (tmp/, git-ignored) or the chat scratchpad. A build that needs a short path: ask the person first. MAKARASTY_ROOT_GUARD=off turns this off.'

export const note = (left: readonly string[]): string =>
  `root-guard: while this command ran, this appeared in the wrong place:${left.map((p) => `\n- ${p}`).join('')}\n` +
  'If your command made it (a page address or a half-quoted script taken for a path does that), move what is needed into the project and remove ' +
  'the rest now, then fix the command. If another program made it, leave it and name it in your report.'

type Dollar = Pick<EngineInterface, 'env' | 'fs' | 'session'>
type Seen = Map<string, Set<string>>

const names = async ($: Dollar, dir: string): Promise<Set<string> | undefined> => {
  try { return new Set((await $.fs.list(dir)).map((x) => x.name)) } catch { return undefined }
}

async function look($: Dollar): Promise<Seen> {
  const home = asText(await $.env.get('USERPROFILE')).replaceAll('\\', '/')
  const cwd = (await $.session.cwd().catch(() => '')).replaceAll('\\', '/')
  const dirs = [...new Set([...DRIVES.map((d) => `${d}/`), home, cwd].filter((d) => d !== ''))]
  const seen: Seen = new Map()
  await Promise.all(dirs.map(async (d) => { const n = await names($, d); if (n !== undefined) seen.set(d, n) }))
  return seen
}

// New at a drive root: anything. In the home folder programs keep dot-files of their own. Anywhere else only a mangled name.
export function appeared(before: Seen, after: Seen, home: string): string[] {
  const out: string[] = []
  for (const [dir, now] of after) {
    const was = before.get(dir)
    if (was === undefined) continue
    const root = /^[A-Z]:\/$/u.test(dir)
    for (const n of now) {
      if (was.has(n)) continue
      if (root ? !/^[$.]|\.(?:sys|tmp)$/iu.test(n) : dir === home ? !/^\.|^ntuser/iu.test(n) : mangled(n)) out.push(`${dir.replace(/\/$/u, '')}/${n}`)
    }
  }
  return out
}

export const register: Register = (on) => {
  on('tool.call', { tool: /^(?:Bash|PowerShell|Write)$/u }, async ($, e, next) => {
    if ((await $.env.get('OS')) !== 'Windows_NT' || (await $.env.get('MAKARASTY_ROOT_GUARD')) === 'off') return next(e)
    const file = driveTop(asText(field(e, 'file_path')), e.tool)
    const tops = e.tool === 'Write' ? (file === undefined ? [] : [file]) : madeTops(asText(field(e, 'command')), e.tool)
    for (const top of tops) if (!(await $.fs.exists(top).catch(() => true))) return { deny: refusal(top) }
    if (e.tool === 'Write') return next(e)
    const before = await look($)
    const r = await next(e)
    if ('deny' in r) return r
    const home = asText(await $.env.get('USERPROFILE')).replaceAll('\\', '/')
    const left = await look($).then((after) => appeared(before, after, home)).catch(() => [])
    return left.length === 0 ? r : { ...r, context: [...(r.context ?? []), note(left)] }
  }).catch((_$, e, next) => next(e))
}
