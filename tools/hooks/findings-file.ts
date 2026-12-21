import type { EngineInterface } from 'claude-code'
import { filled } from './narrow.mts'
import { projectRoot } from './delete-guard.ts'

// The one findings file that applies to this session's project, as a path the agent can open. Chats guessed it from "docs/FINDINGS-OPEN.md,
// else ~/.claude/makarasty/findings/<project>.md" and read a file the repo never had (141 failed Reads in 14 days to 2026-12-21).
// <project> is the repository folder's name: the skill `unfinished` and the files already written use that naming.
// Undefined when the project cannot be told; the caller then keeps the generic wording.
export async function findingsFile($: Pick<EngineInterface, 'env' | 'fs' | 'session'>): Promise<string | undefined> {
  try {
    const slash = (p: string): string => p.replace(/\\/gu, '/').replace(/\/+$/u, '')
    const cwd = slash(await $.session.cwd())
    const home = filled(await $.env.get('USERPROFILE')) ?? filled(await $.env.get('HOME'))
    const root = slash((await projectRoot($, cwd, home ?? '/')) ?? cwd)
    const own = `${root}/docs/FINDINGS-OPEN.md`
    if (await $.fs.exists(own)) return own
    const name = root.split('/').pop() ?? ''
    return home === undefined || name === '' || name.endsWith(':') ? undefined : `${slash(home)}/.claude/makarasty/findings/${name}.md`
  } catch {
    return undefined
  }
}
