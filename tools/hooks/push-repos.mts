// The repositories the person has allowed pushes to (owner, 2026-12-11, AskUserQuestion pick: pushes to an allowed repository,
// main/master included, go with no question; an unknown repository asks once and his yes is remembered for every chat).
// One small file per repository under <config>/makarasty/push-repos/, named by the repository key: a record is "the file exists",
// so there is no read-modify-write for two chats to race on and no half-written list. Written only by this plugin's hooks
// (push-guard.ts refuses a chat's own write to the folder, and holds isKnownUrl and recordUrl) and by push-repos-seed.mts. This
// file is plain .mts so the seed script can import it: a script may not import a function hook (.ts).

// ssh and https of one host are one repository, credentials, port, `.git`, a trailing slash and case do not tell two apart.
// A local path (`../x`, `C:\x`, file://) has no key: it names no remote repository, and is never known.
const URL_FORM = /^(?:https?|ssh|git|git\+ssh|ssh\+git):\/\/(?:[^@/\s]*@)?([^/:\s]+)(?::\d+)?\/(.+)$/iu
// `git@github.com:owner/repo.git`; the host has 2+ characters so `C:/x` (a drive) is not read as a host.
const SCP_FORM = /^(?:[^@/\s]+@)?([^/:\s]{2,}):(?!\/\/)\/?(.+)$/u
export function repoKey(url: string): string | undefined {
  const u = url.trim()
  const m = URL_FORM.exec(u) ?? (/^[a-z]:[\\/]/iu.test(u) ? null : SCP_FORM.exec(u))
  if (!m) return undefined
  const host = (m[1] ?? '').toLowerCase().replace(/^ssh\.github\.com$/u, 'github.com')
  const path = (m[2] ?? '').replace(/[\\/]+$/u, '').replace(/\.git$/iu, '').replace(/^\/+/u, '').toLowerCase()
  return host === '' || path === '' ? undefined : `${host}/${path}`
}

// encodeURIComponent keeps two keys from sharing a file name; `*` is the one character it leaves that Windows refuses.
export const keyFile = (key: string): string => `${encodeURIComponent(key).replaceAll('*', '%2A')}.json`
export const reposDir = (config: string): string => `${config}/makarasty/push-repos`
