---
description: "Commits this chat's work under your name (no AI trailer), or ships the tree: separate commits, merges branches and fixes conflicts, pushes, tags; also fix the tests and push, or finish first (review, red team, fix, tests). commit this, commit and push, merge branches / закоммить, сделай коммит от меня, закоммить и запушь, стяни все ветки, залей, доведи до конца и запушь."
argument-hint: [branch ... | all] [mine] [tag [<name>]] [notes] [review] [--no-push] [--no-redteam] [--score]
allowed-tools: Bash(git:*), Bash(gh:*), Bash(grep:*), Bash(awk:*), Monitor, Read, Grep, Glob, Edit, Agent, ToolSearch, mcp__ccd_session_mgmt__list_sessions, mcp__ccd_session_mgmt__list_events
---

Ship does three things: commits the user's work as separate commits under their own name, merges the
requested branches in, and pushes everything. Before the first commit, Read `${CLAUDE_SKILL_DIR}/commit.md`
and apply all of it to every commit: the state check, committing by path in the shared index, the secret
scan, the message, identity and hook rules, and the check and amend rule for the commit just made.

**Commit only.** A request that asks to commit and says nothing of a push or a merge ("закоммить", "commit as
me", "закоммить только своё") is `mine --no-push`: step 1 for this chat's own files (or the paths named), no
step 0, no push, and the reply commit.md gives.

**Arguments.** `all`, `mine`, `review`, `tag`, `tag <name>` and `notes` are keywords only as separate words; every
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

## Review path (only when review is asked)

Taken when the request says `review`, or asks to review, red-team or bring it to perfection before the push
("finish this, wrap it up", "финализируй", "доведи до идеала и запушь"). A bare push, fix-and-push or commit is
not this path: skip it, steps 0 to 5 below stay as they are. The path implies `mine`, so step 0 is skipped.

Keep R1 to R3 and then steps 1 to 5 as a task list and run each skill with the Skill tool
(`skill: makarasty-tools:review`, `args: --loop`), so the list survives a long nested step. First write down
the files this chat changed; every step works on that list and nothing else, since other chats may have
uncommitted work in the same checkout.

- **R1 Review**: `makarasty-tools:review` with `--loop` on the list; with `--score` (or "до 10/10", "до 9+"
  in the request), `--score` instead, and its last score goes into the report. Its section 10 (gate, ledger,
  redesign, stop) governs every round, also when this chat writes its own reviewer briefs.
- **R2 Red team**: `makarasty-tools:redteam` with `--fix` on the list, unless `--no-redteam` or the change is
  only a typo, a comment, a README line or a version bump. A changed skill or hook is a prompt for a model and
  gets the red team. When it changed files, run `makarasty-tools:review` once more, without `--loop`, on those files.
- **R3 Tests**: the test files that cover the changed files, never the whole suite, once, after checking no
  other test or typecheck is live on the machine, with a hard timeout of about twice their normal time. No
  covering test (a skill, a doc): say so and run nothing. A failure re-enters R1 for the failing files only,
  once; a second failure stops here and is reported. Nothing is committed after a failing test.

**Findings.** One inside the task's scope (the changed files and what the request asked for) is fixed in the
round that found it. Any other takes one destination, named in the report: asked (the turn's one question),
recorded (the project's findings file, else `~/.claude/makarasty/findings/<project>.md`, path given), or
handed (which chat, card or person). "Recorded" is never a way to carry on past an in-scope finding, and none
is dropped. Questions and medium risks that review or the red team leave go into the report and do not stop
the run; a finding that needs a decision is asked right there, and the steps after it do not run on a
half-finished change.

**Then** step 1 commits the list under the person's name (no push asked or `--no-push` / "без пуша": step 1 and
the report only). Before step 4 pushes, `git log --oneline @{u}..HEAD`: commits this run did not make would go
too, so name them and ask once. A confirmed `bug` still open after R1's last round or the red team's
re-review means commit only, reported as open: nothing is pushed with a known bug, `--no-redteam` included.
A red CI run is fixed in this task (step 4). R2 and the push run once per request.

**Report**, in the person's language: a verdict line first (done, or what stopped it), then a small table,
step | result: review rounds and what they fixed, red-team findings kept and fixed, the test command and its
result, the commit hash and where it was pushed, the CI result; then one line on what was not run. A change to
UI files gets a `/makarasty-tools:report` report of before and after (shots with `agent-browser-local`), linked here. Before
the report walk the task's own goal and every item of its plan: each is done with its check, or named open
with why and its next step; none is left as a footnote.

## 0. Other chats in this checkout

With `mine`, skip this step: commit only the files this chat changed and name the rest.

A file another chat is halfway through does not belong in this commit. The session tools are often
deferred: load them with ToolSearch `select:mcp__ccd_session_mgmt__list_sessions,mcp__ccd_session_mgmt__list_events`,
and use the fallback below only when that finds nothing. `list_sessions` with `limit: 50`, kept to the
ones whose `cwd` is this checkout and that were active in the last day. Give those to one `Agent` with
`model: "sonnet"`, `effort: "high"`: it reads each one's last 20 events with `list_events` and returns one line per chat -
the files it edited, and whether its last turn reported the work complete. Chats of other accounts: a
`*.jsonl` under `~/.claude/projects/<this repo's folder>/` written in the last 5 min is a live chat too
(every account writes transcripts there; `list_sessions` lists this account's chats only, checked 2026-12-07).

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
4. Commit each group per commit.md, by path.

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
  repeats neither their wording nor their items. Write the entry and commit it per commit.md.
- Notes: a few lines grouped as new / fixed / other, each a plain sentence a user of the software would
  understand, no commit prefixes or hashes. In Russian when the user writes in Russian.

## 4. Push

The push guard lets a plain `git push <remote> <branch>` of a work branch run on its own. A push to the
default branch, one with no branch named, a tag or any other flag needs the person's own word in this
turn: a typed "push" / "запушь", or a yes to a question that names the push. Invoking ship, even with no
arguments, is not that word (the guard reads only what the person typed). So a request that said to push
settles it; without one, ask once with AskUserQuestion (branch, remote, the commits it sends) before the
first push to the default branch (commit.md says how to find it). Name the remote and branch in the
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
