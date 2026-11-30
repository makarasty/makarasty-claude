---
description: "Ships the working tree: separate commits under your name, merges named branches and fixes conflicts, pushes, optionally tags a release; also a bare push or fix the tests and push. commit and push, merge branches / закоммить и запушь, стяни все ветки, залей. No push asked: commit."
argument-hint: [branch ... | all] [mine] [tag [<name>]] [notes]
allowed-tools: Bash(git:*), Bash(gh:*), Bash(grep:*), Bash(awk:*), Monitor, Read, Grep, Glob, Edit, Agent, ToolSearch, mcp__ccd_session_mgmt__list_sessions, mcp__ccd_session_mgmt__list_events
---

Ship does three things: commits the user's work as separate commits under their own name, merges the
requested branches in, and pushes everything. Before the first commit, Read `${CLAUDE_PLUGIN_ROOT}/skills/commit/SKILL.md`
and apply all of it to every commit: the state check, committing by path in the shared index, the secret
scan, the message, identity and hook rules, and the check and amend rule for the commit just made.

**Arguments.** `all`, `mine`, `tag`, `tag <name>` and `notes` are keywords only as separate words; every
other word is a branch, with a remote prefix (`origin/x`, any name `git remote` lists) stripped. A word
that is both a keyword and an existing branch: ask which. Nothing given: commit, then push a work branch; the default branch is asked once (step 4). A request that
only says to push ("запушь", "залей") skips step 1 unless the uncommitted files are this chat's own.

**Guardrails.** Pushes are fast-forward only (never `--force`, `--force-with-lease` or `+refspec`) and every
hook runs (never `--no-verify`, `-n` or `-c core.hooksPath=`). Other chats' uncommitted work lives in this checkout, so never
`git stash`, `git reset --hard`, `git clean`, `git checkout -- .`/`git restore .`, `git tag -f` or
`git tag -d` here, and never `git worktree remove` (the git guard refuses it; `/makarasty-tools:prune` does that
cleanup). A step that seems to need one of them stops and asks.

The state as this command was invoked, so the first look costs no tool calls:

!`git status --short --branch || true`

!`git branch -vv --no-color || true`

!`git remote -v || true`

!`git log --oneline -5 || true`

## 0. Other chats in this checkout

With `mine`, skip this step: commit only the files this chat changed and name the rest.

A file another chat is halfway through does not belong in this commit. The session tools are often
deferred: load them with ToolSearch `select:mcp__ccd_session_mgmt__list_sessions,mcp__ccd_session_mgmt__list_events`,
and use the fallback below only when that finds nothing. `list_sessions` with `limit: 50`, kept to the
ones whose `cwd` is this checkout and that were active in the last day. Give those to one `Agent` with
`model: "sonnet"`, `effort: "high"`: it reads each one's last 20 events with `list_events` and returns one line per chat -
the files it edited, and whether its last turn reported the work complete.

- A chat is finished only when it is not running and its last turn reported completion. One that stopped
  on a question or mid-task is in progress.
- A file a chat in progress is editing stays out of every commit; name it and the chat in the reply.
- A finished chat's files are committed, and its history is the best source for their commit messages.

Without the session tools, a changed file this chat cannot explain is asked about once, all such files
in one question.

## 1. Commit the tree

1. `git status`, `git diff --stat`, `git log --oneline -8`. A detached `HEAD` stops everything: name the
   sha from `git rev-parse --short HEAD`, push nothing, ask which branch.
2. Leave out, and name in the reply:
   - a file in HEAD (`git cat-file -e HEAD:<file>` exits 0) whose `git diff HEAD --ignore-cr-at-eol
     --quiet -- <file>` also exits 0: only its line endings changed, an editor's doing, not a change.
     Untracked files are never skipped this way (the diff is empty for them too);
   - a submodule (mode `160000` in `git ls-files -s -- <path>`) whose new commit is on no remote branch
     (`git -C <path> branch -r --contains HEAD` prints nothing): the pointer would name a commit nobody
     else can fetch.
3. Group the rest by intent: one logical change per commit (a fix, a feature, a doc update, a dependency
   bump), ordered so each commit leaves the tree working. A file that mixes two intents goes with its
   dominant one; say which in the reply.
4. Commit each group per commit/SKILL.md, by path.

Done when `git status --short` shows only the files step 0 and this step left out.

## 2. Merge the branches

Only when branches were named or `all` was given. `git fetch --all --prune` first.

**Candidates.** Each named branch: its remote one when it exists, plus the local one when that has
commits the remote lacks (`git log --oneline origin/<b>..<b>`). With `all`: `git branch --no-merged HEAD
--format='%(refname)'` and the same with `-r`, dropping `refs/remotes/*/HEAD` (the short form prints it
as a bare `origin`) and this branch's own upstream (step 4 pulls that), then shortened; a local branch
and its remote twin count once, as above.

**Preview each one** without touching the tree:

- `git merge-tree --write-tree --name-only HEAD <b>` (git 2.38 or newer). The first line is the tree the
  merge would make: equal to `git rev-parse HEAD^{tree}` means the branch adds nothing (merged,
  squash-merged or cherry-picked already), so skip it. `git cherry` and `--no-merged` both miss squash
  merges. The lines after it, up to a blank line, are the files that would conflict.
- `git shortlog -sne HEAD..<b>` for who wrote it.

List the candidates in one line each: branch, authors, commits, conflicting files. Branches the user
named, or `all` covered, go ahead. Ask once, all together, only about a branch found by `all` that holds
another author's commits (`--no-merged` also lists other developers' work in progress), and about any
branch that would conflict in more than ten files.

**Review the incoming work first.** Merging another chat's or branch's work blind is how its bugs land in
this branch. For each branch that passed the preview, in one line say what it did (`git log --oneline HEAD..<b>`)
and whether this branch needs it, then Read `${CLAUDE_PLUGIN_ROOT}/skills/review/SKILL.md` and review the
incoming diff `git diff HEAD...<b>` as for a branch (files read with `git show <b>:<path>`). Every
finding gets one destination before the merge: fixed (in the conflict resolution or a separate commit right after
the merge, never by dropping the branch's side), asked (the one question), recorded (the project's findings file,
else `~/.claude/makarasty/findings/<project>.md`) or handed (which chat, card or person). A branch with a finding
that has none is not merged: name the finding, merge the branches that are clean, report it. Both sides' changes
stay either way. Commits under the user's own name are no reason to skip: every chat commits as the user.

**Before each merge** `git diff --cached --name-only` must print nothing, and no dirty file may be one
the branch changes (`git diff --name-only HEAD...<b>` against `git status --short`); git refuses the
merge otherwise. Those files are another chat's: stop and name them. Do not stash or commit them.

Note the pre-merge sha (`git rev-parse HEAD`), then `git merge --no-edit <b>`. On a conflict, per file:

1. `git ls-files -u -- <path>` lists the stages present: 1 base, 2 ours, 3 theirs. With all three, read
   them (`git show :1:<path>`, `:2:`, `:3:`) and what each side meant:
   `git log --oneline HEAD...MERGE_HEAD -- <path>`. A missing stage is add/add or modify/delete; those,
   binary files, LFS pointers and submodules are decisions, not text edits: ask.
2. Write a resolution that keeps both sides' intent: both fixes, both new entries, the rename applied to
   the other side's new code.
3. Intents that contradict (one side deletes what the other changes, two values for one setting, two
   rewrites of the same logic), or more conflicted files than previewed: ask.
4. Run the narrowest check that covers the file (its test, or a typecheck of its project), respecting the
   machine's verify budget.

**Asking during a merge**: `git merge --abort` first, then show both sides in a few lines and ask. The
next commit any other chat makes in this checkout would finish a merge left open while waiting. After
the answer, merge again and apply it.

Then `git add -- <resolved paths>` and `git commit --no-edit`. A merge commit cannot be limited to paths,
so `git diff --cached --name-only` must hold only files the merge brought in; anything else is another
chat's, staged meanwhile: stop and ask. Done when `git diff --check <pre-merge sha> HEAD` is clean and
`git grep -nE '^(<<<<<<<|>>>>>>>)( |$)' -- <conflicted paths>` finds nothing.

## 3. Patch notes and update log

Only with `tag` or `notes`. This comes before the push, so the log entry travels with it and the tree is
clean after.

- Tag name: `tag <name>` as given. `tag` alone: take `git describe --tags --abbrev=0`, bump its last
  number, and ask. A name that `git rev-parse -q --verify refs/tags/<name>` already resolves: stop and ask.
- Range: `git log <last tag>..HEAD --no-merges --format='%an%x09%s'`; no tag means the whole history.
  Commits by other authors stay out unless the user asks: the notes are about this user's work.
- Format: when the repository has its own release how-to or update log (`git ls-files` names something
  like release, changelog or update log), follow it, and read the last two entries so the new one
  repeats neither their wording nor their items. Write the entry and commit it per commit/SKILL.md.
- Notes: a few lines grouped as new / fixed / other, each a plain sentence a user of the software would
  understand, no commit prefixes or hashes. In Russian when the user writes in Russian.

## 4. Push

The push guard lets a plain `git push <remote> <branch>` of a work branch run on its own. A push to the
default branch, one with no branch named, a tag or any other flag needs the person's own word in this
turn: a typed "push" / "запушь", or a yes to a question that names the push. Invoking ship, even with no
arguments, is not that word (the guard reads only what the person typed). So a request that said to push
settles it; without one, ask once with AskUserQuestion (branch, remote, the commits it sends) before the
first push to the default branch (commit/SKILL.md says how to find it). Name the remote and branch in the
command: `git push origin <branch>`, with `-u` when there is no upstream. Read the output:

- `! [rejected] ... (fetch first)` or `(non-fast-forward)`: the remote moved. `git fetch`, step 2's
  preview and review with `@{u}` as the branch, `git merge --no-edit @{u}`, resolve as in step 2, push again. Twice at
  most; a third rejection: stop and report.
- `! [remote rejected]`, `pre-receive hook declined`, `GH006` or "protected branch": the server will not
  take this branch, and pulling changes nothing. Stop and offer to push a branch and open a PR
  (`gh pr create`). When `command -v gh` finds nothing, say gh is missing and give the link
  instead: the `remote:` lines of the push often print it. Else build it from `git remote get-url origin`:
  ssh `git@host:o/r.git` becomes `https://host/o/r`, drop `.git` and any `user:token@`, then GitHub
  `/compare/<branch>?expand=1`, GitLab `/-/merge_requests/new?merge_request[source_branch]=<branch>`.
- `fatal: No configured push destination` (`git remote` prints nothing): everything stays committed and
  merged locally; the reply says "not pushed: no remote", and that is done.
- Anything else: stop and quote the line.

Done when `git status -sb` shows neither `ahead` nor `behind`, and the CI runs of the pushed commit have finished or the reply says "CI not checked: <reason>" (below).

**CI after the push.** A push that reached the remote is not done until its CI said so.

- No CI at all: `git ls-files .github/workflows` prints nothing and `gh workflow list` is empty. Say "no CI configured for
  this repo" at once and finish; do not poll.
- Not checkable: `gh` missing, `gh auth status` failing, or a remote that is not on GitHub. Say "CI not checked:
  <reason>" and finish; that is not a failure of this step.
- Find the runs of the pushed commit, not the branch's latest: `gh run list --commit <sha> --json
  databaseId,name,status,conclusion`. Right after a push the list is often empty, so wait for it without a turn per look and
  without a foreground `sleep` (the harness blocks one): start a Monitor (or a `run_in_background` Bash command) on an
  until-loop that runs that `gh run list --commit <sha>` every 10 s and prints the list when it is not `[]`, giving up
  after 60 s. Still empty: "no CI run appeared for this commit (CI not visible or not configured)"; that is never
  "green".
- Wait for every run of that commit, not one: `gh run watch <id> --exit-status` for each, started together with
  `run_in_background` (or Monitor), each under a kill-after of about twice the workflow's typical duration (from
  `gh run list --workflow <name> --limit 5 --json startedAt,updatedAt`), else 30 minutes. A hit limit is reported
  as "TIMED OUT, CI still running", not retried. Wait for each background completion notification: the turn does not
  end, and the reply is not written, before every run has finished or timed out.
- Report each run's name and conclusion. A red run is fixed in the same task: `gh run view <id> --log-failed`, fix,
  commit, push, look again, at most 3 rounds; then report the run still red with its failing lines. A fix push
  follows the rule above: a work branch pushes, the default branch needs the person's word.

## 5. Tag

Only with `tag`, after the push: `git tag -a <name> -F -` with the notes as the message, then
`git push origin <name>`. A tag push needs the person's word like any other (step 4); if the guard refuses it,
ask once.

After a merge of branches, one line offers `/makarasty-tools:prune` for the local branches and worktrees that are now merged; it never touches the remote.

## Done when

The tree is clean apart from the files named as left out, the branch is level with its remote (or the
reply says why not), and the tag, if asked for, is on the remote. The reply lists the commit subjects,
the branches merged and skipped, each conflict with its resolution in one line, and the notes if made.
