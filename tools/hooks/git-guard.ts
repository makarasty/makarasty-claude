import type { Register } from 'claude-code'
import { must, asText, field } from './narrow.mts'
import { commandIndex, failClosed, flat, head as joined, heredocs, isWrapper, psStart, splitIfs, stripMarks, wrapperName } from './shell-words.ts'

// Refuses git commands that throw away uncommitted work. Several sessions often share one working tree, so
// "my changes" is never all the changes: a stash once wiped 171 files of other sessions' work. A function
// hook, so the check is a few regexes inside the engine and no shell call pays a process for it.
// Allowed on purpose: commit, branch switch without force, reset (mixed/soft), stash list/show, clean -n,
// restore --staged, push --force-with-lease, switch/checkout -c/-b/-C/-B (the reflog keeps an overwritten branch tip;
// this guard is about uncommitted work). The person can still run anything themselves with `!`.
// A discard (third element `true`) is allowed in a private tree: a fleet worker's own worktree under `.claude/worktrees/`
// or a clone under the OS temp dir, which no other session shares. A `wt*` worktree (<repo>/tmp/wt-x, or an old root-level C:\wtmerge, /c/wtRM01) is not one for a discard.
// `git stash` and the autostash config (third element `temp`) are allowed only in a temp clone: refs/stash and the config are shared by every worktree of a repo.
// Everything else is refused in every tree. `git add -A` / `add .` / `commit -a` sweep other sessions' files: refused in the shared tree.
// `'sweep'` (add -A, commit -a) also runs in a `wt*` worktree (<repo>/tmp|temp|.tmp/wt-x; the root-level C:\wt* ones stay recognised so their work is not blocked, but are no longer advised, see leftovers.ts) and in a folder this very line makes with `git init <path>`
// or `git clone`: no other session's files are there. Every other discard stays refused in a `wt*` worktree.
// A worktree elsewhere is not seen (no process read here; only a refused line has `.git` of the session's folder and its parents stat'ed, for `tmp/wt-x`); upgrade if one bites.
// `'tree'` is `'sweep'` without the scratch-index exemption: a commit rewrite still hits the real HEAD.
type Rule = [RegExp | ((s: string) => boolean), string, (boolean | 'sweep' | 'tree' | 'temp')?]
// Git takes any unambiguous prefix of a long option (`reset --har` is --hard); an ambiguous prefix fails in git,
// so over-matching it is harmless. `opt('force')` matches --force and its prefixes, never --force-with-lease.
const pre = (w: string): string => w[0] + Array.from(w.slice(1)).reduceRight((a, c) => `(?:${c}${a})?`, '')
const opt = (...names: string[]): string => `--(?:${names.map(pre).join('|')})(?=[\\s=]|$)`
// Config keys are case-insensitive in section and name (`-c Alias.x=..`); `-c` itself is not `-C`.
const ci = (w: string): string => Array.from(w).map((c) => (c === '.' ? '\\.' : `[${c}${c.toUpperCase()}]`)).join('')
// Words after an option that takes a value are that value, not flags: `branch --sort -refname`, `commit -m -n`.
// Only the exact flag words, not a cluster ending in the flag (`-am -n`); upgrade if that bites.
const noValues = (s: string, ...flags: string[]): string => s.replace(new RegExp(`\\s(?:${flags.join('|')})\\s+\\S+`, 'gu'), '')
// Hooks and signing are the repo owner's checks; the commit and ship skills forbid skipping them only in prose.
const SKIP = "hooks and signing are the repo owner's checks, and skipping them is the person's call: ask them to run it themselves with `!`"
// Where git runs. `cwd` is the session directory, `tmp` the OS temp dirs ($TMPDIR, $TEMP, $TMP).
// linked: the roots of the session's own linked worktrees (a folder whose `.git` is a file), read once for a refused line.
export type Where = { cwd?: string; tmp?: string[]; linked?: string[] }
// A directory a path leads to from `base`: '?' when it cannot be read (a variable, `~`, `cd -`), which counts as shared.
const TMPVAR = /^(\$\{?(TMPDIR|TEMP|TMP)\}?|\$env:(TMPDIR|TEMP|TMP)|%(TEMP|TMP)%)(?=\/|$)/iu
const resolveDir = (base: string, path: string): string => {
  let p = path.replace(/\\/gu, '/')
  const v = TMPVAR.exec(p)
  if (v) p = '/tmp' + p.slice(v[0].length)
  else if (/[$%`~*?]/u.test(p)) return '?'
  const root = /^(?:[a-zA-Z]:)?\//u.exec(p)?.[0] ?? ''
  if (!root && base === '?') return '?'
  const full = root || !base ? p : `${base}/${p}`
  const top = /^(?:[a-zA-Z]:)?\//u.exec(full)?.[0] ?? ''
  const out: string[] = []
  for (const seg of full.slice(top.length).split('/')) {
    if (!seg || seg === '.') continue
    if (seg !== '..') out.push(seg)
    else if (out.length && out[out.length - 1] !== '..') out.pop()
    else if (!top) out.push('..')
  }
  return top + out.join('/')
}
// Inside the OS temp dir, as Windows, Git Bash or /tmp spell it.
const isTemp = (dir: string, tmp: string[] = []): boolean => {
  const d = dir.toLowerCase()
  if (!d || d === '?') return false
  if (/^(\/[a-z]|[a-z]:)\/users\/[^/]+\/appdata\/local\/temp\/[^/]/u.test(d)) return true
  const roots = ['/tmp']
  for (const t of tmp) if (t) { const r = t.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase(); roots.push(r, r.replace(/^([a-z]):/u, '/$1')) }
  return roots.some((r) => d.startsWith(r + '/') && d.length > r.length + 1)
}
// A private tree: a fleet worker's `.claude/worktrees/<name>`, or a temp dir.
const isPrivate = (dir: string, tmp: string[] = []): boolean => /(^|\/)\.claude\/worktrees\/[^/]/u.test(dir.toLowerCase()) || isTemp(dir, tmp)
const operands = (s: string): string[] => s.split(' ').slice(1).filter((w) => w !== '' && !w.startsWith('-'))
// A boolean config value spelled false: false/no/off/0, or empty (`-c commit.gpgsign=`), in any case.
const FALSY = `=(?:${['false', 'no', 'off'].map(ci).join('|')}|0|)(?=\\s|$)`
// A short-flag cluster holds `c` before its first value-taking letter: in `-minit` the rest is the message, in
// `-m x` the next word is. `valued` letters take the next word, `attached` ones only the rest of the cluster.
// Nothing after a bare `--` is a flag.
const hasShort = (s: string, c: string, valued: string, attached: string): boolean => {
  const w = s.split(' ').slice(1)
  for (let k = 0; k < w.length; k++) {
    if (w[k] === '--') return false
    if (/^--(message|file|author|reuse-message|reedit-message|template|date|trailer|cleanup|fixup|squash)$/u.test(must(w[k]))) { k++; continue }
    if (!/^-[a-zA-Z]/u.test(must(w[k]))) continue
    for (let j = 1; j < must(w[k]).length; j++) {
      const l = must(must(w[k])[j])
      if (l === c) return true
      if (valued.includes(l) || attached.includes(l)) { if (valued.includes(l) && j === must(w[k]).length - 1) k++; break }
    }
  }
  return false
}
// The flags of a hook or signing check: no pathspec after `--`, no message text.
const flagsOf = (s: string): string => {
  const t = must(s.split(/\s--(?:\s|$)/u)[0])
  return /^(commit|merge|tag)\b/u.test(t) ? noValues(t, '-m', '--message', '-F', '--file') : t
}
// The key and value of `git config [options] <key> <value>`, or null for a read, an unset or an edit.
const cfgWrite = (s: string): [string, string] | null => {
  if (!/^config\b/u.test(s) || /\s(--get\S*|--list|-l|--unset\S*|--remove-section|--rename-section|--edit|-e|--name-only)(\s|$)/u.test(s)) return null
  let o = operands(noValues(s, '-f', '--file', '--blob', '--type', '--default', '--comment'))
  if (o[0] === 'set') o = o.slice(1)
  else if (/^(get|list|unset|edit|remove-section|rename-section)$/u.test(o[0] ?? '')) return null
  return o.length >= 2 ? [must(o[0]), must(o[1])] : null
}
// A lone checkout operand that can only be a path: `.`, `src/`, `./x`, `:/`, `C:\x`, a glob. `feature/x` may be a branch.
// -b/-B (alone or in a cluster: `-qb`, `-tb`) and --orphan take a start point as their second word.
const NEW_BRANCH = /\s(-[a-zA-Z]*[bB]|--orphan)(\s|$)/u
const PATHISH = /^(\.\.?|\.\.?[\\/].*|.*[\\/]|:.*|[\\/].*|[A-Za-z]:[\\/].*|.*[*?[].*)$/u
// gpg.program set to a stand-in that signs nothing; a real gpg path (`C:/Program Files/Git/usr/bin/gpg.exe`) is a setup.
const GPG_BAD = `(?:${['true', 'false', 'echo', 'cat'].map(ci).join('|')}|:|(?:/usr)?/bin/(?:${['true', 'false', 'echo', 'cat'].map(ci).join('|')}))`
// core.hooksPath that empties or leaves the repo's hooks (a relative `.husky` or `.githooks` only swaps them).
// The lexer marks an empty quoted word with \u0003, a quoted word's start with \u0001 and a space escaped by a backslash with \u0005.
const EMPTY_WORD = '\u0003'
const LIT = '\u0001'
const HOOKS_BAD = new RegExp(String.raw`^(${EMPTY_WORD}|\/.*|\\.*|~.*|[A-Za-z]:[\\/].*|nul)$`, 'iu')
// `git config [options] <key> <value>` that turns the repo's hooks or signing off for good.
const skipsConfig = (s: string): boolean => {
  const w = cfgWrite(s)
  if (!w) return false
  const [k, v] = w
  return (new RegExp(`^${ci('core.hookspath')}$`, 'u').test(k) && HOOKS_BAD.test(v))
    || (new RegExp(`^${ci('gpg.program')}$`, 'u').test(k) && new RegExp(`^(${GPG_BAD}|\\u0003)$`, 'u').test(v))
    || (new RegExp(`^(${ci('commit')}|${ci('tag')})${ci('.gpgsign')}$`, 'u').test(k) && new RegExp(`^(false|no|off|0|${EMPTY_WORD})$`, 'iu').test(v))
}
// `git config rebase.autoStash <value>` (or merge.autoStash) with any value but a falsy one.
const autostashConfig = (s: string): boolean => {
  const w = cfgWrite(s)
  return w != null && new RegExp(`^(${ci('rebase')}|${ci('merge')})${ci('.autostash')}$`, 'u').test(w[0]) && !new RegExp(`^${FALSY}`, 'u').test(`=${w[1].replaceAll(EMPTY_WORD, '')}`)
}
// A pathspec that means the whole tree: `.`, `./`, `:/`, `:/.`.
// `*` stages the whole top folder (the shell expands it, or git matches it); `:(top)` is the root by magic.
const ALLPATH = /^(\.\/?|:\/\.?|:|(?:\.\/|:\/)?\*+|:\((?:top|glob|literal|icase)(?:,[^)]*)?\)(?:\.\/?|\*)?)$/u
// A pathspec that only excludes (`:!x`, `:^x`, `:(exclude)x`) takes everything else: a list made of excludes alone is the whole tree.
const EXCL = /^:(?:[!^]|\((?:[^)]*,)?exclude(?:,[^)]*)?\))/u
const wholeTree = (ops: string[]): boolean => ops.some((o) => ALLPATH.test(o)) || (ops.length > 0 && ops.every((o) => EXCL.test(o)))
// A folder in one spelling: lower case, `/c/x` as `c:/x`.
// A scratch index: a value that is not empty, not the repo's own `index` file and not computed (`$(git rev-parse --git-path index)`).
const SCRATCH = (v: string): boolean => v.replace(/[\s.'"]+$/u, '').length > 0 && !/^\$null$/iu.test(v) && !/\$\(|`|\$\{/u.test(v) && !/(^|[\\/])index$/iu.test(v.replace(/[\s.'"]+$/u, ''))
// The last GIT_INDEX_FILE= among a command's leading words decides.
const lastIdx = (ws: string[]): boolean => { let v: string | undefined; for (const w of ws) { const m = /^(?:\$env:)?GIT_INDEX_FILE=([\s\S]*)$/iu.exec(w); if (m) v = (m[1] ?? '') } return v !== undefined && SCRATCH(v) }
const norm = (x: string): string => x.toLowerCase().replace(/^\/([a-z])\//u, '$1:/')
// A `tmp/wt-x` folder is a worktree only when its root has a `.git` FILE (`linked`, read by the hook for a refused line): a plain folder or a
// prune leftover there belongs to the shared tree, and `add -A` in it would stage the lot. The old root-level `C:\wt*` match stays as it was.
const TMP_WT = /\/(tmp|temp|\.tmp)\/wt[^/]*(\/|$)/u
const isWt = (dir: string, linked: string[] = []): boolean => {
  const d = norm(dir)
  return /^[a-z]:\/wt[^/]*(\/|$)/u.test(d) || (TMP_WT.test(d) && linked.some((r) => d === norm(r) || d.startsWith(`${norm(r)}/`)))
}
const RULES: Rule[] = [
  // Read-only stash subcommands pass, and create, which only writes a commit object; branch applies and
  // drops the stash, so it is refused too.
  // 'temp': refs/stash is one stack for every worktree of a repo, so in a worktree (.claude/worktrees, C:\wt*) worker A's stash pops into worker B's
  // tree (2026-12-01). Only a temp clone, which has a .git directory of its own, is exempt: a linked worktree cannot be told from a clone without reading the disk.
  [(s) => /^stash(\s|$)/u.test(s) && !/^stash\s+(list|show|create)(\s|$)/u.test(s), "git stash pulls every uncommitted change out of the tree, other sessions' included, and refs/stash is shared by every worktree of the repo", 'temp'],
  [new RegExp(`^reset\\b.*\\s${opt('hard', 'merge', 'keep')}`, 'u'), 'git reset --hard/--merge/--keep overwrites uncommitted changes', true],
  [(s) => /^clean\b/u.test(s) && new RegExp(`\\s(-\\w*f|${opt('force')})`, 'u').test(s) && !new RegExp(`\\s(-[a-z]*n[a-z]*|${opt('dry-run')})`, 'u').test(s),
    "git clean -f deletes untracked files, other sessions' new files included", true],
  // A trailing `--` with no path after it (`checkout main --`) only ends the options.
  [/^checkout\b.*\s(--\s+\S|\.(\s|$))/u, 'git checkout -- <path> / . discards uncommitted changes', true],
  // -b/-B take the rest of their cluster as the branch name (`checkout -bf x` makes branch f), so only letters before them count.
  [new RegExp(`^checkout\\b.*\\s(-[ac-zAC-Z]*f[a-zA-Z]*(?=\\s|$)|${opt('force')})`, 'u'), 'git checkout -f discards uncommitted changes', true],
  // --ours/--theirs rewrite the conflicted file from one side.
  [new RegExp(`^checkout\\b.*\\s${opt('ours', 'theirs')}`, 'u'), 'git checkout --ours/--theirs overwrites the conflicted file in the tree', true],
  // A tree-ish then a path (`checkout HEAD a.ts`) overwrites the file. One bare name could be a branch or a
  // path and stays allowed, unless it can only be a path (`src/`, `./`, `:/`); -b/-B/--orphan take a start point
  // as their second word.
  [(s) => /^checkout\b/u.test(s) && !NEW_BRANCH.test(s) && operands(s).length >= 2,
    'git checkout <tree-ish> <path> discards uncommitted changes', true],
  [(s) => /^checkout\b/u.test(s) && !NEW_BRANCH.test(s) && operands(s).length === 1 && PATHISH.test(must(operands(s)[0])),
    'git checkout <path> (src/, ./, :/) discards uncommitted changes', true],
  [new RegExp(`^switch\\b.*\\s(-[abd-zABD-Z]*f[a-zA-Z]*(?=\\s|$)|${opt('force', 'discard-changes')})`, 'u'), 'git switch --discard-changes discards uncommitted changes', true],
  [(s) => /^restore\b/u.test(s) && !(/\s(--staged|-S)\b/u.test(s) && !/\s(--worktree|-W)\b/u.test(s)), 'git restore without --staged discards uncommitted changes', true],
  // Staging or committing "everything" takes the files of every session that shares the tree. `add -A src/` is scoped.
  // -A/-u alone sweep; with paths they are scoped, unless one path is the whole tree (`add -A src .`).
  [(s) => /^add\b/u.test(s) && !new RegExp(`\\s(-[a-zA-Z]*n[a-zA-Z]*|${opt('dry-run')})(\\s|$)`, 'u').test(s)
    && (wholeTree(operands(s)) || (new RegExp(`\\s${opt('all', 'update')}`, 'u').test(s) || hasShort(s, 'A', '', '') || hasShort(s, 'u', '', '')) && operands(s).length === 0 && !/\s--pathspec-from-file(=|\s|$)/u.test(s)), // a pathspec file names its own paths
    "git add -A / -u / --all / . stages every session's uncommitted files, not only yours: git add your own paths by name", 'sweep'],
  [(s) => /^commit\b/u.test(s) && !new RegExp(`\\s${opt('dry-run')}`, 'u').test(s) && (new RegExp(`\\s${opt('all')}`, 'u').test(flagsOf(s)) || hasShort(s, 'a', 'mFCctU', 'uS')
    || wholeTree(operands(noValues(s, '-m', '--message', '-F', '--file', '-C', '--reuse-message', '-c', '--reedit-message', '-t', '--template', '--author', '--date', '--cleanup', '--trailer', '--fixup', '--squash')))),
    "git commit -a / commit . commits every session's modified files, not only yours: git add your own paths by name, then commit", 'tree'],
  // --only or your own paths keep other sessions' STAGED files out of the amend; that HEAD is still your commit is the commit skill's check.
  [(s) => /^commit\b/u.test(s) && new RegExp(`\\s${opt('amend')}`, 'u').test(flagsOf(s)) && ((t) => (!new RegExp(`\\s${opt('only')}`, 'u').test(flagsOf(s)) && !hasShort(s, 'o', 'mFCctU', 'uS') && t === null)
    || (t ?? []).some((p) => ALLPATH.test(p) || p === '*'))(/\s--\s+\S/u.test(s) ? s.split(/\s--\s+/u).slice(1).join(' ').split(' ') : null),
    "amend only with --only or your own paths, so other sessions' staged files stay out (git commit --amend --only -F -, or --amend -- <paths>, never . or :/); check HEAD is still your commit first", 'tree'],
  // A reversed patch (`git diff | git apply -R`) undoes every uncommitted change it lists in the tree;
  // only --cached keeps it to the index. --check, --stat, --numstat and --summary apply nothing, unless --apply.
  [(s) => /^apply\b/u.test(s) && new RegExp(`\\s(-[a-zA-Z0-9]*R[a-zA-Z0-9]*(\\s|$)|${opt('reverse')})`, 'u').test(s) && !/\s--cached(\s|$)/u.test(s)
    && (!/\s--(check|stat|numstat|summary)(\s|$)/u.test(s) || /\s--apply(\s|$)/u.test(s)),
    'git apply -R reverses uncommitted changes in the tree (git apply -R --cached, --check or --stat is allowed)', true],
  [(s) => /^worktree\s+remove\b/u.test(s), 'git worktree remove follows a node_modules junction and empties the main checkout: use /makarasty-tools:prune, or fleet.sh clean for the worktree of a fleet run'],
  [(s) => /^push\b/u.test(s) && (/\s--force(\s|$)/u.test(s) || /\s-[a-zA-Z]*f[a-zA-Z]*(\s|$)/u.test(s) || /\s\+\S/u.test(s)), 'git push --force overwrites commits on the remote (--force-with-lease is allowed)'],
  // A remote ref deleted (`--delete`, `-d`, `:ref`) or every ref overwritten (`--mirror`, `--prune`) is gone for everyone.
  [(s) => /^push\b/u.test(s) && (new RegExp(`\\s${opt('delete', 'mirror', 'prune')}`, 'u').test(s) || /\s-[a-zA-Z]*d[a-zA-Z]*(\s|$)/u.test(s) || /\s:\S/u.test(s)),
    'git push --delete/-d/:ref/--mirror/--prune deletes or overwrites remote branches, and the commits only they reach'],
  // -f/-M/-C move or overwrite an existing branch; -d and -m refuse when the target is unmerged or taken.
  // `-M main` with one name renames the current branch (GitHub's own first-push step); -M with two names overwrites.
  [(s) => /^branch\b/u.test(s) && ((t) => /\s-[a-zA-Z]*[DfC]/u.test(t) || (/\s-[a-zA-Z]*M/u.test(t) && operands(t).length >= 2) || new RegExp(`\\s${opt('force')}`, 'u').test(t))(noValues(s, '--sort', '--format', '--points-at', '--set-upstream-to', '-u')), 'git branch -D/-f/-M/-C deletes or overwrites a branch with commits that may be unmerged'],
  // --autostash is git stash plus pop, the same loss by another name.
  [new RegExp(`^(pull|rebase|merge)\\b.*\\s${opt('autostash')}`, 'u'), "git pull/rebase/merge --autostash stashes every uncommitted change, other sessions' included", true],
  // An alias hides what runs from this guard, so none may be defined (a read of one passes).
  [(s) => new RegExp(`^${ci('alias.')}`, 'u').test(cfgWrite(s)?.[0] ?? ''), 'git config alias.* defines an alias, and aliases hide the real subcommand from this guard'],
  [(s) => /^(commit|push|merge|am|rebase|pull)\b/u.test(s) && new RegExp(`\\s${opt('no-verify')}`, 'u').test(flagsOf(s)), SKIP],
  // Only commit and am read -n as --no-verify; on push, merge, rebase, clean, prune it means something else.
  [(s) => /^commit\b/u.test(s) && hasShort(s, 'n', 'mFCctU', 'uS'), SKIP],
  [(s) => /^am\b/u.test(s) && hasShort(s, 'n', '', 'CpS'), SKIP],
  [(s) => /^(commit|merge|rebase|cherry-pick|tag|pull|revert)\b/u.test(s) && new RegExp(`\\s${opt('no-gpg-sign')}`, 'u').test(flagsOf(s)), SKIP],
  // The same switches written into the config for good: hooksPath, gpg.program, signing off.
  [skipsConfig, SKIP],
  // The config belongs to the repo, every worktree reads it, so only a temp clone is exempt.
  [autostashConfig, "git config rebase.autoStash / merge.autoStash makes every later pull and rebase stash every uncommitted change, other sessions' included", 'temp'],
  // --global, --system and --file write a config outside the repo, which every repo reads: no clone is exempt (reviewed 2026-12-01).
  [(s) => autostashConfig(s) && /\s(--(gl|sy|fi)\w*|-f)(=|\s|$)/u.test(s), "git config --global/--system/--file rebase.autoStash turns autostash on for every repo, other sessions' uncommitted changes included"],
  [/^-deep$/u,'the line nests shells or substitutions deeper than this guard reads, and still names git: write the git command out on its own'],
  [/^-c hooks$/u, SKIP],
  [/^-c env$/u, 'GIT_CONFIG_* variables set config (hooksPath, gpgsign, aliases) where this guard cannot read it: ask the person to run it themselves with `!`'],
  [/^-c alias$/u, '-c alias.* defines an alias inline, and aliases hide the real subcommand from this guard'],
  [/^-c autostash$/u, "-c rebase.autoStash stashes every uncommitted change on pull/rebase, other sessions' included", true],
  // History and object store rewrites.
  [/^filter-branch\b/u, 'git filter-branch rewrites every commit of the branch and checks the rewritten tree out'],
  [/^reflog\s+(expire|delete)\b/u, 'git reflog expire/delete drops the reflog entries that are the only way back to a lost commit'],
  [/^update-ref\b.*\s(-d|--delete)(\s|$)/u, 'git update-ref -d deletes a ref, and the commits only it reaches'],
  [new RegExp(`^read-tree\\b.*\\s${opt('reset')}`, 'u'), 'git read-tree --reset overwrites the index, and with -u the files too'],
  // `git rm -r --cached .` unstages every session's staged files, and a commit after it deletes the whole tree from the
  // branch: a fixture script whose cd failed did exactly that in this repo on 2026-11-17. Your own paths by name pass.
  [(s) => /^rm\b/u.test(s) && wholeTree(operands(s)), "git rm on the whole tree (. or :/) unstages or removes every session's files: git rm your own paths by name", 'sweep'],
  // Plain `git rm` refuses a file with local changes; -f removes it anyway.
  [(s) => /^rm\b/u.test(s) && !new RegExp(`\\s${opt('cached')}`, 'u').test(s) && !new RegExp(`\\s(-[a-zA-Z]*n[a-zA-Z]*|${opt('dry-run')})(\\s|$)`, 'u').test(s) && new RegExp(`\\s(-[a-zA-Z]*f[a-zA-Z]*(\\s|$)|${opt('force')})`, 'u').test(s), 'git rm -f deletes files with uncommitted changes (plain git rm and git rm --cached are allowed)', true],
  // Git's own default is two weeks, so weeks, months, years and absolute dates pass.
  [new RegExp(`^gc\\b.*\\s--${pre('prune')}(=(now|all|0|yesterday|\\d+[.\\u0002](seconds?|minutes?|hours?|days?)[.\\u0002]ago)|\\s+(now|all))(?=\\s|$)`, 'iu'),
    'git gc --prune=now (or a date under a week) deletes unreachable objects at once, the last copy of a dropped stash or reset commit (plain git gc keeps two weeks)'],
  [(s) => /^prune(\s|$)/u.test(s) && !new RegExp(`\\s(-[a-zA-Z]*n[a-zA-Z]*|${opt('dry-run')})`, 'u').test(s), 'git prune deletes unreachable objects at once, the last copy of a dropped stash or reset commit (git prune -n only lists them)'],
]
// In place of git or its subcommand, a variable hides what runs; refused rather than guessed.
const VARIABLE = 'the command or its subcommand is a variable, so what it runs cannot be read before it runs: write git and the subcommand out'
// Global options that sit between `git` and the subcommand; these take a value.
// (--exec-path and --list-cmds only take `=value`, so they are one word.)
const GLOBAL_WITH_VALUE = /^(-C|-c|--git-dir|--work-tree|--namespace|--super-prefix|--attr-source|--config-env)$/u
// `su -c "..."` and `script -qc "..."` take their command line like a shell does.
const SHELL = /(^|[\\/])((ba|z|da|k)?sh|pwsh|powershell|cmd|su|script)(\.exe)?$/iu
// Subcommands a variable head is refused on. Words other tools share stay out (`"$DOCKER" rm -f web`, `$DOTNET restore`,
// `$SVN checkout url`, `$MAKE clean`): the cost is that `$g checkout -- .` and `$g restore .` through a variable run.
const VIA_GUARDED = /^(stash|reset|worktree|push|filter-branch|reflog|update-ref|read-tree|gc|submodule)$/u
const ENV_CONFIG = /^(\$env:)?GIT_CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)=/u
const GIT = /(^|[\\/])git(\.exe)?$/iu
// The flag after which a shell takes its command line: bash -c / -lc, powershell -Command, cmd /c.
const SHELL_CMD = /^-\w*c$|^-command$|^\/{1,2}[ck]$/iu
const WINPS = /(^|[\\/])(pwsh|powershell)(\.exe)?$/iu
const MARK = new RegExp(`^${LIT}(\\d+)${LIT}$`, 'u')
// Redirections (2>&1, > /dev/null, &>f, *> $null, < f) are not part of the command.
const REDIR = /[\d*]*(?:>>?|<)&?\s*[^\s;&|()<>]+|&>>?\s*[^\s;&|()<>]+/gu

// Index of the `)` that closes a paren whose body starts at `from`. `esc` is the shell's escape character.
function closing(s: string, from: number, esc: string): number {
  for (let d = 1, i = from; i < s.length; i++) {
    const c = s[i]
    if (c === esc) i++
    else if (c === "'") { const e = s.indexOf("'", i + 1); i = e < 0 ? s.length : e }
    else if (c === '(') d++
    else if (c === ')' && --d === 0) return i
  }
  return s.length
}

// Code hidden inside a double-quoted string runs too: $(...), and in Bash `...`. In PowerShell a backtick is
// the escape character, never a substitution.
function substs(body: string, into: string[], ps: boolean): void {
  const esc = ps ? '`' : '\\'
  for (let i = 0; i < body.length; i++) {
    if (body[i] === esc) i++
    else if (body[i] === '$' && body[i + 1] === '(') { const e = closing(body, i + 2, esc); into.push(body.slice(i + 2, e)); i = e }
    else if (!ps && body[i] === '`') { const e = body.indexOf('`', i + 1); if (e < 0) break; into.push(body.slice(i + 1, e)); i = e }
  }
}

// Replaces every quoted string with a numbered mark (kept in `lits`), pulls $(...) and backticks into `nested`,
// and turns subshell parens into separators.
// Quotes inside a $( ) that hold parens can mis-pair; upgrade to a real shell parser if that bites.
function lex(src: string, lits: string[], nested: string[], ps: boolean): string {
  const esc = ps ? '`' : '\\'
  let out = ''
  for (let i = 0; i < src.length; i++) {
    const c = must(src[i])
    if (c === esc) { out += src.slice(i, i + 2); i++ }
    else if (c === "'") {
      const e = src.indexOf("'", i + 1), end = e < 0 ? src.length : e
      out += `\u0001${lits.push(src.slice(i + 1, end)) - 1}\u0001`; i = end
    } else if (c === '"') {
      let end = i + 1
      while (end < src.length && src[end] !== '"') end += src[end] === esc ? 2 : 1
      const body = src.slice(i + 1, end)
      substs(body, nested, ps)
      out += `\u0001${lits.push(ps ? body.replace(/`(.)/gu, '$1') : body.replace(/\\(["\\$`])/gu, '$1')) - 1}\u0001`; i = end
    // A substitution runs on its own, and in its place stays a word that cannot be read: `git $(echo stash)`.
    } else if (c === '$' && src[i + 1] === '(') { const e = closing(src, i + 2, esc); nested.push(src.slice(i + 2, e)); out += '$(...)'; i = e }
    else if (!ps && c === '`') { const e = src.indexOf('`', i + 1), end = e < 0 ? src.length : e; nested.push(src.slice(i + 1, end)); out += '$(...)'; i = end }
    else out += c === '(' || c === ')' ? ';' : c
  }
  return out
}

// A git subcommand line, and the variable that stood in for git when one did.
type Sub = { sub: string; via?: string | undefined; dir: string; idx?: boolean }
// `cwd` is the tree a command runs in until a `cd`, `pushd` or `Set-Location` before it moves it.
// A cd inside a subshell `(cd x; git ..)` is read as lasting to the end of the line; upgrade if that bites.
function subcommands(cmd: string, ps: boolean, depth = 0, cwd = '', husky = false): Sub[] {
  // Too deep to read: a line that still names git is refused rather than guessed (`eval eval eval eval eval git stash`).
  if (depth > 4) return /\bgit\b/iu.test(cmd) ? [{ sub: '-deep', dir: cwd }] : []
  // A line continuation (PowerShell backtick, Bash backslash before the newline) is one command, not two.
  cmd = cmd.replace(ps ? /`\r?\n/gu : /\\\r?\n/gu, ' ')
  if (!ps) cmd = splitIfs(cmd)
  // The lexer's own marks are control characters 1-5; the line's own copies would be read as marks and throw, which fails open.
  if (depth === 0) cmd = stripMarks(cmd)
  const lits: string[] = [], nested: string[] = [], nestedDir: string[] = []
  let cur = cwd = cwd.replace(/\\/gu, '/') // the session directory in Windows spelling too
  // A heredoc on a shell's own stdin (`bash <<EOF`, flags only, or `cat <<EOF | bash`) is code; one fed to a script
  // (`sh x.sh <<EOF`) or any other command (commit messages) is that command's text. Only the body goes: the rest
  // of the opening line (`<<EOF && git push`) is still a command line.
  // A pipe into a wrapper (`| sudo bash`, `| xargs`) is not read as a shell; upgrade if that bites.
  let text = heredocs(cmd, nested, ' ', undefined, false)
  if (ps) text = text.replace(/@'[\s\S]*?'@|@"[\s\S]*?"@/gu, ' ') // PowerShell here-strings; in Bash `@'` is a quote after @
  // A here-string (`bash <<< "git stash"`) becomes one \u0004-led word, read below as a shell's stdin or dropped.
  const cleaned = lex(text, lits, nested, ps)
    .replace(/<<<\s*((?:\\.|[^\s;&|()<>\\])+)/gu, (_, w: string) => ` \u0004${w.replace(/\\(\s)/gu, '\u0005')} `).replace(REDIR, ' ')
  const out: Sub[] = []
  let idxPs = false, huskyOff = husky // huskyOff: an earlier segment (or the line this one is nested in) exported HUSKY=0
  // A quoted word as the shell hands it on: `"git"`, `& "C:\Program Files\Git\cmd\git.exe"`.
  // Spliced quotes (`st''ash`, `"st"ash`) are one word to the shell.
  const unq = (w: string): string => joined(w.replace(new RegExp(`${LIT}(\\d+)${LIT}`, 'gu'), (_, n) => lits[+n] ?? ''))
  // A word of the subcommand line: unquoted, its inner whitespace kept from splitting it into words.
  const arg = (w: string): string => unq(w).replace(/\s/gu, '\u0002') || '\u0003' // an empty quoted word stays a word
  // A word with its quoted parts put back in quotes, every one of them, glued to other text or not (`"$(cygpath -w "$d")"`): the nested line is lexed
  // afresh, and a mark left in it would point past its own list of strings.
  const quoted = (w: string): string => w.replace(new RegExp(`${LIT}(\\d+)${LIT}`, 'gu'), (_, n) => `'${(lits[+n] ?? '').replaceAll("'", ps ? "''" : "'\\''")}'`)
  // Words another command runs as a command line: one quoted word is a command line of its own; unquoted,
  // the words are, their quoted words put back in quotes.
  const handOn = (rest: string[]): void => {
    const from = nested.length
    if (rest[0] != null && rest[0] !== '' && !MARK.test(rest[0])) nested.push(rest.map(quoted).join(' '))
    else for (const w of rest) { const m = MARK.exec(w); if (m) nested.push(lits[+(m[1] ?? '')] ?? '') }
    for (let k = from; k < nested.length; k++) nestedDir[k] = cur
  }
  // A brace standing alone opens or closes a block (`% { git stash }`, `try { ... }`); `@{u}` and `-I{}` stay words.
  for (const seg of cleaned.split(/&&|\|\||[;|&\n]|(?:^|\s)[{}](?=\s|$)/u)) {
    const words = seg.trim().split(/\s+/u)
    // A closing brace glued to the last word (`{git stash}`) or standing alone ends a block, not an argument.
    // `{}` (find -exec's file, xargs -I{}) is a word, not a block.
    const last = must(words.pop()).replace(/(?<!\{)\}$/u, '')
    if (last) words.push(last)
    let at = 0, wrapped = false
    // `export HUSKY=0; git commit`, `$env:HUSKY=0; git commit`: the variable set in a segment before git turns the hooks off for it.
    if (/^(export\s+(\S+\s+)*|\$env:|set\s+)(HUSKY\s*=\s*(0|false)|HUSKY_SKIP_HOOKS\s*=\s*[^0\s]\S*)(\s|$)/iu.test(words.map(unq).join(' '))) huskyOff = true
    // PowerShell `$env:GIT_INDEX_FILE='x'` on its own line points every later git of the command at a scratch index.
    if (ps) {
      const t = words.map(unq).join(' ')
      const m = /^\$env:GIT_INDEX_FILE\s*=\s*([\s\S]*)$/iu.exec(t)
      if (m) idxPs = SCRATCH((m[1] ?? '').trim())
      // Any other segment that names the variable (Remove-Item Env:\GIT_INDEX_FILE, SetEnvironmentVariable(..., $null)) ends the exemption.
      else if (/GIT_INDEX_FILE/iu.test(t)) idxPs = false
    }
    // PS call operator, VAR=x prefixes, shell keywords before a command, env/command/sudo and their flags
    while (at < words.length) {
      const w = must(words[at])
      if (/^(&|\{|!|if|then|do|else|elif|while|until|\w+=\S*)$/u.test(w) || (wrapped && w.startsWith('-'))) at++
      // An opening brace glued to the command (`{git stash}`) opens a block.
      else if (w.length > 1 && w.startsWith('{')) words[at] = w.slice(1)
      // PowerShell captures output with `$x = git stash`, which still runs git.
      else if (/^\$[\w:]+$/u.test(w) && words[at + 1] === '=') at += 2
      // A wrapper's own arguments (`timeout 60`, `sudo -u bob`, `nice -n 10`) end where git or a shell starts.
      else if (isWrapper(wrapperName(unq(w)), unq(words[at + 1] ?? ''))) {
        // `env -S "git stash"` splits its one string into a command line.
        if (wrapperName(unq(w)) === 'env' && /^(-S|--split-string)$/u.test(words[at + 1] ?? '')) handOn(words.slice(at + 2))
        const from = at
        const g = commandIndex(words.map(unq), from, wrapperName(unq(w)), (x) => GIT.test(x) || SHELL.test(x))
        if (g > 0) { at = g; break }
        wrapped = true; at++
      }
      else break
    }
    const head = unq(words[at] ?? '')
    // A here-string is a shell's script when the shell has only flags and no -c; any other command's data.
    const hs = words.filter((w) => w[0] === '\u0004')
    if (hs.length) {
      words.splice(0, words.length, ...words.filter((w) => w[0] !== '\u0004'))
      if (SHELL.test(head) && words.slice(at + 1).every((w) => w.startsWith('-') && !SHELL_CMD.test(w)))
        for (const w of hs) nestedDir[nested.push(unq(w.slice(1).replace(/\\(.)/gu, '$1')).replaceAll('\u0005', ' ')) - 1] = cur
    }
    // cd / pushd / Set-Location moves the tree the git commands after it act on.
    if (/^(cd|pushd|chdir|set-location|sl|push-location)$/iu.test(head)) {
      let a = at + 1
      while (a < words.length && /^--?[a-zA-Z-]*$/u.test(unq(must(words[a]))) && unq(must(words[a])) !== '-') a++
      cur = a < words.length && unq(must(words[a])) !== '-' ? resolveDir(cur, unq(must(words[a]))) : '?'
      continue
    }
    // bash -c "..." / eval "..." / iex "...": the string is a command line of its own.
    // Unquoted (`cmd /c git stash`), the rest of the line is that command, its quoted words put back in quotes.
    const flags = /^(eval|iex|invoke-expression)$/iu.test(head) ? [at]
      : WINPS.test(head) ? psStart(words.map(unq), at + 1).map((s) => s - 1) : SHELL.test(head) ? [words.findIndex((w, k) => k > at && SHELL_CMD.test(w))] : []
    for (const flag of flags) if (flag >= 0) handOn(words.slice(flag + 1))
    // find -exec / -execdir runs the words after it, up to `\;` or `+`, once per file.
    const exec = words.findIndex((w, k) => k > at && /^-exec(dir)?$/u.test(w))
    if (exec >= 0) handOn(words.slice(exec + 1))
    // A bare variable head (`$g`, `"$DOCKER"`) may stand for git: only the very next word is read, as a subcommand,
    // so `$_ -match 'x'` or `"$d" rm -f web` pass. A path to a tool (`$env:X\dotnet.exe`) is that tool, not git.
    const via = head.startsWith('$') && !GIT.test(head) ? head : undefined
    if (via != null && via !== '' ? !/^\$(\{?[\w:]+\}?|\(\.\.\.\))$/u.test(via) : !GIT.test(head)) continue
    // GIT_CONFIG_* in front of git sets config out of sight: hooksPath, gpgsign, aliases.
    let dir = cur
    if (words.slice(0, at).some((w) => /^GIT_(DIR|WORK_TREE)=/u.test(w))) dir = '?'
    if ((via == null || via === '') && words.slice(0, at).some((w) => ENV_CONFIG.test(w))) out.push({ sub: '-c env', dir })
    // HUSKY=0 (or the old HUSKY_SKIP_HOOKS=1) turns the repo's husky hooks off for this one command, as --no-verify does.
    if ((via == null || via === '') && words.slice(0, at).some((w) => /^(HUSKY=(0|false)|HUSKY_SKIP_HOOKS=[^0\s]\S*)$/iu.test(unq(w)))) out.push({ sub: '-c hooks', dir })
    // A scratch index (`GIT_INDEX_FILE=x git add -A`) is not the tree's index: add -A there stages nobody's files.
    const idx = idxPs || lastIdx(words.slice(0, at).map(unq))
    let i = at + 1
    if (via != null && via !== '') { if (!VIA_GUARDED.test(unq(words[i] ?? ''))) continue }
    else {
      while (i < words.length && unq(must(words[i])).startsWith('-')) {
        const o = unq(must(words[i]))
        if (o === '-C' && i + 1 < words.length) dir = resolveDir(dir, unq(must(words[i + 1])))
        else if (/^--(git-dir|work-tree)/u.test(o)) dir = '?'
        i += GLOBAL_WITH_VALUE.test(o) ? 2 : 1
      }
      // Global options are not part of the subcommand line; the two that hide or add a stash are read here.
      const glob = words.slice(at + 1, i).map(arg).join(' ')
      if (new RegExp(`(^|\\s)(-c\\s*|--config-env[=\\s])${ci('alias.')}`, 'u').test(glob)) out.push({ sub: '-c alias', dir })
      if (/^(pull|rebase|merge)$/u.test(unq(words[i] ?? '')) && new RegExp(`(^|\\s)-c\\s*(${ci('rebase')}|${ci('merge')})${ci('.autostash')}(?!${FALSY})`, 'u').test(glob)) out.push({ sub: '-c autostash', dir })
      // core.hooksPath or a switched-off signing, set inline, skips the repo's hooks and signing on any subcommand.
      // Inline, hooksPath of any value is a one-off skip; gpg.program only when it is a stand-in.
      const hooks = `${ci('core.hookspath')}|${ci('gpg.program')}`, sign = `(${ci('commit')}|${ci('tag')})${ci('.gpgsign')}`
      if (new RegExp(`(^|\\s)(-c\\s*(${ci('core.hookspath')}|${ci('gpg.program')}=(${GPG_BAD}|\\u0003|)(?=\\s|$)|${sign}${FALSY})|--config-env[=\\s](${hooks}|${sign}))`, 'u').test(glob)) out.push({ sub: '-c hooks', dir })
      // HUSKY=0 exported earlier on the line matters only to a subcommand that runs hooks; `export HUSKY=0 && npm ci && git status` is fine.
      if (huskyOff && /^(commit|push|merge|am|rebase|pull|cherry-pick|revert|checkout|switch|worktree|clone|gc)$/u.test(unq(words[i] ?? ''))) out.push({ sub: '-c hooks', dir })
    }
    if (i < words.length) out.push({ sub: words.slice(i).map(arg).filter(Boolean).join(' '), via, dir, idx })
    // `git submodule foreach [--recursive] <command>` runs that command in every submodule.
    if (unq(words[i] ?? '') === 'submodule') {
      let f = words.findIndex((w, k) => k > i && unq(w) === 'foreach')
      if (f > 0) { f++; while (f < words.length && must(words[f]).startsWith('-')) f++; handOn(words.slice(f)) }
    }
  }
  // A string one shell hands another (`powershell -Command` from Bash) is lexed by the outer shell's
  // escapes; lex nested by the inner shell if that ever hides a command.
  for (const [k, n] of nested.entries()) out.push(...subcommands(n, ps, depth + 1, nestedDir[k] ?? cwd, huskyOff))
  return out
}

// The reason a refused pipe starts from; denial() tells it apart from a discard, which it is not.
const PIPE = "a pipe hides git's exit code"
// null = let it run, otherwise why it would destroy work. `tool` is the tool the command runs in.
// With no tool the command is read as Bash, so a PowerShell backtick counts as a substitution
// (over-blocks) and a backtick continuation is not joined; the hook always passes it, guess only for a new caller.
export function check(cmd: string, tool = 'Bash', where: Where = {}): string | null {
  const made = new Set<string>()
  const subs = subcommands(cmd, tool === 'PowerShell', 0, where.cwd ?? '')
  // A pipe hides git's exit code: a failed hook looks like success. Read from the raw text (the lexer splits pipes), quoted text blanked.
  // Heredoc bodies are message text, not commands: dropped first, as subcommands() does.
  const hd = heredocs(cmd, [])
  const raw = (tool === 'PowerShell' ? hd.replace(/@'[\s\S]*?'@|@"[\s\S]*?"@/gu, ' ') : hd)
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/gu, '""').replace(REDIR, ' ')
  // The git subcommand of one pipe stage: the first non-option word after git, skipping -C <dir> and -c k=v.
  const stageSub = (p: string): string => {
    const w = p.replace(/^[\s({]+/u, '').trim().split(/\s+/u), g = w.findIndex((x) => GIT.test(x)) // `(git push | tail)`: a group opener is no word
    if (g < 0) return ''
    let k = g + 1
    while (k < w.length && must(w[k]).startsWith('-')) k += GLOBAL_WITH_VALUE.test(must(w[k])) ? 2 : 1
    return w[k] ?? ''
  }
  // The exemption counts only live text, `# comments` blanked. $PIPESTATUS is read where the shell expands it, so double-quoted
  // text is kept (single-quoted is blanked); pipefail counts only as a `set`/`shopt` command in an earlier segment than the pipe.
  const nocomment = (t: string) => t.replace(/(^|\s)#.*/gmu, '$1')
  const rawc = nocomment(raw)
  // One left-to-right pass, so a `#` inside a double-quoted string is not a comment; only single-quoted text is blanked.
  const expands = /\$\{?PIPESTATUS\b/u.test(hd.replace(/'[^']*'|("(?:[^"\\]|\\.)*")|((?:^|\s)#.*)/gmu, (_m, dq?: string, c?: string) => c === undefined ? dq ?? '""' : /^\s/u.test(c) ? must(c[0]) : ''))
  const pipefail = (seg: string) => /^\s*(?:[({]\s*)*set\s+(?:\S+\s+)*?-[a-z]*o\s+pipefail\b/u.test(seg) || /^\s*(?:[({]\s*)*shopt\s+((?:-\w+\s+)+)pipefail\b/u.exec(seg)?.[1]?.match(/s.*o|o.*s/u) != null
  const segs = rawc.split(/&&|\|\||[;&\n]/u)
  // pipefail and $PIPESTATUS are Bash: in PowerShell `set` is Set-Variable, so nothing unlocks the pipe there but running git bare.
  const ps = tool === 'PowerShell'
  let pipe: { head: string; fix: string; part: string } | undefined
  if (ps || !expands) for (const seg of segs) {
    if (!ps && pipefail(seg)) break // a set/shopt segment before the pipe; one after it never gets here
    const st = seg.split(/(?<!\|)\|(?!\|)/u)
    const k = st.findIndex((p, n) => /^(commit|push)$/u.test(stageSub(p)) && st.slice(n + 1).some((q) => /^(tail|head|tee|select-object|select)\b/iu.test(q.trim())))
    if (k >= 0) {
      const sub = stageSub(must(st[k])), into = st.slice(k + 1).map((q) => must(q.trim().split(/\s+/u)[0])).find((w) => /^(tail|head|tee|select-object|select)$/iu.test(w))
      pipe = { head: `git ${sub} piped into ${into}: ${PIPE}, so a failed hook looks like success`, part: `git ${sub} ... | ${into}`,
        fix: ps ? 're-send it bare, then read $LASTEXITCODE (git push; if ($LASTEXITCODE) { ... })' : 're-send it bare, or with `set -o pipefail;` in front of it' }
      break
    }
  }
  // Every other part is checked too, so the pipe message never says the rest of the line is fine when it is not.
  const other = ((): string | null => {
  for (const { sub, via, dir, idx } of subs) {
    const name = must(sub.split(' ')[0])
    // A folder this line creates: `init <path>`, or `clone <url> [dir]`. A bare `git init` in an existing tree makes nothing.
    const mk = /^(init|clone)(\s|$)/u.exec(sub)?.[1]
    if (mk != null && mk !== '') {
      const o = operands(noValues(sub, '-b', '--branch', '--depth', '-o', '--origin', '--template', '-c', '--config', '--reference', '-j', '--jobs', '--separate-git-dir', '--initial-branch'))
      const t = mk === 'init' ? o[0] : o[1] ?? o[0]?.replace(/\/+$/u, '').replace(/^.*[/:]/u, '').replace(/\.git$/u, '')
      const d = t == null || t === '' ? t : resolveDir(dir, t)
      // The starting folder or one above it (`init .`, `clone u ..`) is an existing tree, not a new one.
      if (d != null && d !== '' && d !== '?' && norm(d) !== norm(dir) && !norm(dir).startsWith(norm(d).replace(/\/?$/u, '/'))) made.add(norm(d))
    }
    // `-h`/`--help` before any `--` only prints usage, whatever the subcommand (`stash -h`, `worktree remove -h`) [M53].
    // A `-h` that is the value of a short option (`commit -m -h`) is not told apart from help beyond -m/-F/-C/-c/-t; `--message -h` slips through.
    if (/(?<!\s-[a-zA-Z]*[mFCct])\s(-h|--help)(\s|$)/u.test(must(sub.split(/\s--(?:\s|$)/u)[0]))) continue
    const own = isPrivate(dir, where.tmp)
    if ((via == null || via === '') && name.includes('$')) return `git ${name}: ${VARIABLE}`
    // A bare `$var` before a guarded subcommand word is read as git, so `$pkg restore` is refused too.
    const temp = isTemp(dir, where.tmp)
    for (const [rule, why, discard] of RULES) if (!(discard === 'temp' ? temp : discard === 'sweep' ? own || isWt(dir, where.linked) || made.has(norm(dir)) || idx === true : discard === 'tree' ? own || isWt(dir, where.linked) || made.has(norm(dir)) : own && discard === true) && (typeof rule === 'function' ? rule(sub) : rule.test(sub))) return via != null && via !== '' ? `${via} ${name}: ${VARIABLE}` : `git ${name}: ${why}`
  }
  return null
  })()
  if (!pipe) return other
  return other != null && other !== '' ? `${other}. Also refused: ${pipe.part}, because ${PIPE} and a failed hook looks like success: ${pipe.fix}`
    : `${pipe.head}. Only that part (${pipe.part}) is refused: ${pipe.fix}. The other parts of the line need no change`
}
// The git subcommands a shell line runs (`push origin main`), with the same lexer the guard uses: quotes, chains,
// nested shells and heredocs read alike. `via` marks a variable standing in for git.
export function gitSubs(cmd: string, tool = 'Bash'): { sub: string; via?: string | undefined }[] {
  return subcommands(cmd, tool === 'PowerShell', 0, '').map(({ sub, via }) => ({ sub, via }))
}
// Worth lexing: names git, or holds a variable that may stand in for it.
const MAYBE = /\bgit\b|\$/iu
// Also on the line as the shell joins it: `g''it` has no `git` word until its quotes go.
const worth = (command: string): boolean => MAYBE.test(command) || MAYBE.test(flat(command))

// What a shell call is told, or null to let it run.
export function denial(command: string, off: boolean, tool = 'Bash', where: Where = {}): string | null {
  if (off || !worth(command)) return null
  const why = check(command, tool, where)
  if (why != null && why !== '' && /^git \S+ piped into /u.test(why)) return `Blocked by makarasty-tools git-guard: ${why}.`
  // A skipped hook or signature loses no work, so the work-loss reason below would name the wrong one.
  if (why === SKIP) return `Blocked by makarasty-tools git-guard: ${why}. MAKARASTY_GIT_GUARD=off turns this off.`
  // No command is named as a way round: a discard by another route (`git show HEAD:f > f`) loses the same work.
  return why == null || why === '' ? why : `Blocked by makarasty-tools git-guard: ${why}. It is refused because it cannot be undone and other chats' uncommitted work may share this tree. ` +
    'Safe ways: commit your own change or copy the file aside first; undo your own edit by changing only the lines you edited; ' +
    'or ask them to run it themselves with `!`. No answer in the chat releases this guard, so do not ask for a yes: it would be refused again (2026-11-17). A discard (reset --hard, checkout --) in your own `.claude/worktrees/` worktree or a temp clone is not guarded, and stash only in a temp clone (refs/stash is shared by every worktree); `add -A` and `commit -a` are also not guarded in a `<project>/tmp/wt-<name>` worktree (the project\'s temp folder is where a repository copy goes), but a discard there still is. ' +
    'MAKARASTY_GIT_GUARD=off turns this off.'
}

// The folder at or above `cwd` whose `.git` is a file is a linked worktree's root (a clone or the main checkout has a `.git` directory).
// Read only for a refused line, a few stats at most.
async function linkedRoots($: { fs: { stat(path: string): Promise<{ kind: string }> } }, cwd: string): Promise<string[]> {
  let d = cwd.replace(/\\/gu, '/').replace(/\/+$/u, '')
  for (let i = 0; i < 12 && d !== ''; i++) {
    const kind = (await $.fs.stat(`${d}/.git`).catch(() => undefined))?.kind
    if (kind === 'file') return [d]
    if (kind === 'dir') return []
    d = d.slice(0, Math.max(0, d.lastIndexOf('/')))
  }
  return []
}

// The tools it reads the command of.
export const TOOLS = /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u
export const register: Register = on => {
  on('tool.call', { tool: TOOLS }, async ($, e, next) => {
    const command = asText(field(e, 'command')) // a Monitor on a ws has no command
    // The person's terminal has an unknown shell (often PowerShell on Windows): either reading refuses.
    const tools = e.tool === 'mcp__terminal__run_in_terminal' ? ['Bash', 'PowerShell'] : [e.tool]
    const off = (await $.env.get('MAKARASTY_GIT_GUARD')) === 'off'
    const first = (where?: Where): string | null => failClosed('git-guard', () => tools.reduce<string | null>((d, t) => d ?? denial(command, off, t, where), null))
    let deny = worth(command) && first()
    const refused = (d: string | false | null): d is string => d !== false && d !== null && d !== ''
    // Only a refused command needs to know whether its tree is private.
    if (refused(deny)) {
      const tmp = [await $.env.get('TMPDIR'), await $.env.get('TEMP'), await $.env.get('TMP')].filter((t): t is string => t != null && t !== '')
      const cwd = await $.session.cwd()
      deny = first({ cwd, tmp, linked: await linkedRoots($, cwd) })
    }
    return refused(deny) ? { deny } : next(e)
  }).catch((_$, e, next) => next(e))
}
