---
description: "Moves leftover worktrees after merges to the Windows Recycle Bin and local branches into an undoable trash, never touches remotes. prune merged branches / почисти ветки, удали лишние ветки и worktree. Not machine junk (cleanup)."
argument-hint: "[scan | list | restore <id> | empty <id> | --older 30d | --all]"
allowed-tools: Bash(node:*), Bash(git:*), Read
---

A script does every git step; the chat reads its output, asks about the doubtful items and reports.
Shell variables do not survive between calls: spell the full script path each time. Every command takes `--repo <dir>` (default: the current directory)
and `--json`.

What it promises, so the reply can say it plainly: it is local only. Nothing is pushed, fetched or deleted
on any remote, because other developers may still use those branches. A trashed branch keeps its commits
under `refs/makarasty-trash/` (a git ref, no files). A trashed worktree goes to the person's own Windows Recycle
Bin, whole, with git's record of it inside, so it leaves `git worktree list` and the app's worktree picker; its
junctions are unlinked first and re-made on restore. A tree whose inner paths pass 260 characters (the bin would
delete those for good) goes from a short name at its drive's root, `C:\<name>`, and `trash` names it. One the bin
cannot take whole (too big for it, the bin off, not Windows) moves into `<git dir>/makarasty-trash/` instead, and
`trash` says why. Each entry comes back with `restore <id>`, a week or a month later; a worktree in the bin comes
back through the bin's own Restore too (it lands at the name the bin shows; then `restore <id>` moves it home and
re-attaches it to git).

## Flow

1. `node "${CLAUDE_SKILL_DIR}/prune.mts" scan`. Each candidate gets a verdict and a reason:
   - `trash`: a branch merged into the default branch (origin/HEAD, else main, else master) and checked out
     nowhere; a clean worktree on a merged commit; a worktree whose folder is already gone and whose commit
     is merged or on some branch, remote branch or tag.
   - `ask`: upstream gone with commits not in the default branch (the reason says when they look
     squash-merged); a worktree touched in the last 24 h or with a Claude chat active in it in the last
     2 h, since a chat may still use it; a branch made in the last 24 h; a worktree whose folder is gone
     and whose commit exists nowhere else (once trashed, a trash ref keeps that commit until `empty`); a clean
     worktree that holds git-ignored files `status` does not show (`.env`, a local config; a `node_modules`
     junction or build output does not count): the reason names them, `trash` moves them (`restore` brings them back),
     `empty` deletes them for good, so the person picks it knowing the files.
   - `keep`: unique work; changed or untracked files, whatever `status.showUntrackedFiles` or a
     submodule's `ignore` says; files marked assume-unchanged or skip-worktree (an edit there does not
     show in `git status`); a worktree that holds another worktree inside it; a locked worktree; a branch
     checked out in a live one.
   The scan marks every `trash` item for the grant of step 2; `ask` and `keep` get none.
2. Skip the rest when they only asked to look ("покажи", "что можно удалить"). The script is the judge here, so no agent is needed:
   its `trash` verdict is the sure junk, with the reason it printed (merged, clean, folder gone). Those go to the trash with no question
   (the owner's pick 2026-12-11: «не должно превращаться в спам разрешений»): `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" autogrant prune-trash`,
   then `node "${CLAUDE_SKILL_DIR}/prune.mts" trash --safe`. Everything it moves is undoable (`restore`), and a remote is never touched.
   A `trash` worktree is moved only when the scan says clean; `trash --safe` re-checks changes and nested worktrees at move time.
3. The `ask` items are the ones that may hold work or that the script could not settle: unmerged commits, a chat active in the last 2 h,
   a branch younger than 24 h, git-ignored files. Ask once, one list, and that answer is the whole consent. Show them in plain words
   (the language of the person), each with what it is, its last touch and the reason the scan printed; no numbers and no `b:`/`w:` ids
   (the numbers are the script's: they go into `groups`); `keep` items cannot be chosen and are only named. First fix the options:
   `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" groups prune-trash -` with at most 4 groups of the `ask` numbers (`groups` refuses a
   `trash` one: already granted), each labelled in plain words; an item with unmerged commits or uncommitted files sits alone in its group,
   the rest of a kind go together, and past four options the smallest merge into «Остальное, N шт». Then one `AskUserQuestion`,
   `multiSelect: true`, the options exactly those labels, each description saying what it holds, the reason, and that it comes back
   (`restore`). None is marked (Recommended): an `ask` item is one the script would not settle. The person may still type "все",
   "ничего" or numbers in Other. Never ask them to type numbers: they cannot see a list from the dialog (owner, 2026-12-09), and ask-guard
   refuses it. A list of one item: no groups, options "Да" and "Нет". No `ask` items: no question.
4. `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" select prune-trash` (it keeps the `autogrant` grant). Exit 2: ask again with its reason.
   Show its block as printed; do not ask again for the same choice (no "подтверди", no second question).
5. `node "${CLAUDE_SKILL_DIR}/prune.mts" trash <id> <id> ...` with only the ids after `GRANTED:` that `--safe` did not move; it refuses
   any other. Nothing granted: nothing more.
6. Report in a few lines: the sure-junk ones in one line (how many, which names, no question was asked), then what the person chose and where
   it went (worktree path to the Recycle Bin or the trash folder, branch name; each with its trash id), each
   `left in place` line with its reason, and the exact restore command with the real script path,
   `node "<path>/prune.mts" restore <id>`. Say that nothing on the remote was touched, that worktrees in the
   Recycle Bin are the person's to empty there, and that the trash folder stays until they empty it with `empty`.

A `left in place` worktree whose rename failed (`EBUSY`/`EPERM` on Windows) is held open by a process, a
shell, an editor or a dev server: name it; after it is closed, the same `trash` call moves it. Linux and
macOS would rename such a folder silently, so there `trash` first looks for a process whose working
directory is inside (`/proc`, else `lsof` when installed) and leaves the worktree in place with its pid.
`trash` also re-checks changes and nested worktrees at move time.

## Other commands

- `--base <ref>[,<ref>]` (on `scan` and `trash`, repeatable): also counts what is reachable from that ref as merged, and never offers its own branch. Use it in a repo whose work branch is not the default
  (e.g. `main` is prod, work happens on `Max`: `scan --base origin/Max`); pass the same `--base` to `trash`.

- `list` (this repo) or `list --all` (every repo on this machine that has trash).
- `restore <id>`: a branch whose name is taken now is refused; `--as <new name>` restores it beside. A
  worktree goes back to its old path, refused when that path exists, and brings its branch back with it; one
  in the Recycle Bin is taken back from there (the bin holding exactly one such item), or the person restores
  it from the bin first.
- `tobin [<id> ...]`: worktrees already in `<git dir>/makarasty-trash/` go to the Recycle Bin from their old
  place, so the bin's Restore puts them back there. It is a delete to the bin: list the items and get the
  person's yes first.
- `empty <id> ... | --older 30d | --all`: deletes for good (a worktree in the Recycle Bin only loses its record
  and ref; the person empties the bin), only when the person asks, and only what they
  chose. A bare `empty` deletes nothing and names the three choices. A question like "а это почистить?" is
  not the choice. Run `list` (it prints the numbered list and writes the plan), then the same steps as in
  Flow 3-4 with `prune-empty` (say "навсегда" in the one question; a permanent delete is always asked, never granted by `autogrant`); `empty` refuses ids that were not granted. A `list --all` plan is for `empty --all` only, and a grant is for
  the repo it was made in (a trash id like `20261104-131209-1` can exist in two repos; `list --all` holds those).
- `restore` and `empty` act only on an index line whose ref is its own `refs/makarasty-trash/<id>/...`
  and whose paths are its own trash folder (and, for `from`, a folder outside the git dir). Any other line
  is refused with its line number in `index.jsonl` and left as it is.

## Why not plain git

This replaces `git worktree remove` and `git branch -D`. `git worktree remove` follows a `node_modules`
junction and empties the main checkout's `node_modules` (docs/MEASUREMENTS.md M32, M45), which is why the
git guard refuses it. The script moves a worktree by rename, never by copy, and `empty` unlinks every
junction and symlink inside before it deletes the folder. A branch is deleted only after its trash ref is
verified, and only at the tip the scan saw.

## Done when

The `trash` items (with no question) and the chosen `ask` items are in the trash or reported as left in place with a reason,
the person has the restore command for each, and a second `scan` shows no `trash` item beyond those.
