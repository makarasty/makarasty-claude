import type { Register } from 'claude-code'
import { fieldsOf } from './narrow.mts'

// Refuses a Write/Edit/MultiEdit/NotebookEdit of a compiled file. `<cwd>/src/build.sha256` (this plugin's build
// manifest, lines `<64 hex>  <relpath>`) lists the browser scripts the build compiles, each .ts and its .js; an edit of
// a .js is lost at the next build and leaves the manifest check STALE. The .ts sources are listed too and stay editable.
// No manifest in the folder (any other repo) = allow. A function hook: one small file read, only for these tools.
// The path match is case-insensitive on every OS (over-refuses a case alias on Linux, never lets one by).

export const MESSAGE = 'compiled browser script (listed in src/build.sha256): edit the .ts beside it, then npm run build --prefix src'

// Forward slashes, a long-path prefix and the Git Bash (/c/...) or WSL (/mnt/c/...) drive spelling read as c:/..., lower-cased.
const norm = (p: string): string => p.replace(/^\\\\\?\\/u, '').replace(/\\/gu, '/').replace(/^\/(?:mnt\/)?([A-Za-z])(?=\/|$)/u, '$1:').toLowerCase()

// `path` relative to `cwd`, `..` and `.` resolved; null when it lies outside.
function rel(path: string, cwd: string): string | null {
  const c = norm(cwd).replace(/\/+$/u, '')
  const w = norm(path)
  const out: string[] = []
  for (const s of (/^(?:[a-z]:)?\//u.test(w) ? w : `${c}/${w}`).split('/')) {
    if (s === '..') out.pop()
    else if (s && s !== '.') out.push(s)
  }
  const root = c.split('/').filter(Boolean)
  return root.length <= out.length && root.every((s, i) => out[i] === s) ? out.slice(root.length).join('/') : null
}

// null = let it be written, otherwise the message the model is told. `manifest`: the file's text, null when there is none.
export function check(path: string, cwd: string, manifest: string | null): string | null {
  if ((manifest == null || manifest === '') || !/\.m?js$/iu.test(path)) return null
  const r = rel(path, cwd)
  if ((r == null || r === '')) return null
  for (const line of manifest.split(/\r?\n/u)) {
    const m = /^[0-9a-f]{64}\s+(.+?)\s*$/iu.exec(line)
    if (m && norm((m[1] ?? '')) === r) return MESSAGE
  }
  return null
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export const register: Register = on => {
  on('tool.call', { tool: /^(Write|Edit|MultiEdit|NotebookEdit)$/u }, async ($, e, next) => {
    let deny: string | null = null
    try {
      const i = fieldsOf(e)
      const path = str(i['file_path']) || str(i['notebook_path'])
      if (/\.m?js$/iu.test(path)) {
        const cwd = await $.session.cwd()
        const manifest = await $.fs.read(`${cwd}/src/build.sha256`).catch(() => null)
        deny = check(path, cwd, typeof manifest === 'string' ? manifest : null)
      }
    } catch {
      // A bug in this guard (not a refusal) lets the write through rather than blocking every edit.
    }
    return deny != null && deny !== '' ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
