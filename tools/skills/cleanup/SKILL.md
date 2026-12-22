---
description: "Finds what the computer holds for nobody (leftover processes, caches, old apps, big files) and removes what you pick. clean up after yourself, free disk / почисти комп, убери за собой, мало места, что жрёт диск и память. Not git branches (prune) or secrets (scrub)."
argument-hint: "[processes | disk | all | deep]"
allowed-tools: Bash, PowerShell, Read, Grep, Glob, Agent, Skill, ToolSearch, SendMessage, TaskStop, mcp__Claude_Browser__preview_stop, mcp__Claude_Browser__tabs_close
---

Find what this machine holds that nobody uses any more. The output is a short list with sizes, and the
operator decides what goes.

The disk part is a script with a catalog of places: `node "${CLAUDE_SKILL_DIR}/machine.mts"` (that path is
filled in when this skill loads; type it as shown in each call, since a shell variable set in one call is
gone in the next), rules in
`rules.json` beside it, this machine's own rules in `~/.claude/makarasty/cleanup-rules.json` on top. The
script measures, checks live chats and running programs, and acts only on the ids picked; the chat explains,
asks and reports. The catalog only knows places it was taught (a 227 GB build folder outside any repo went unseen), so a
disk question starts with the size map, `machine.mts map`: one read-only walk of every folder, with sizes on disk.
Reasoning each run from scratch was tried: a judge overruled cheap scouts on 13 of the 14
places they disagreed on, so a place enters the catalog only with its evidence (step 5).

The argument picks the areas: `processes` is call 1 below, `disk` is calls 2, 3 and 4 (with call 1's junction
line): the map and the catalog scan together, then scouts on the map's big rows. `all` is every call, `deep` adds step 5. With no argument the words decide: disk space ("мало
места", "что жрёт диск", "освободи место") is `disk`, memory or slowness is `processes`, "почисти комп" is
`all`.

## 0. "After yourself": only this chat's own

When the request is about this chat ("почисти за собой", "убери за собой", "clean up after yourself"), the
scope is what this session started, and nothing else on the machine:

1. `TaskStop` every background task of this session still running (shells, Monitors, servers, watches),
   except one the operator asked to keep.
2. `preview_stop` every preview server it started, and close its browser tabs.
3. Processes whose command line carries this session's id or its shell snapshot: end those exact pids,
   children first.
4. Its own scratch folder: name it and its size; deleting it is the operator's call.

No red team here: the operator asked, and nothing outside this session is touched. Report in two or three
lines what was stopped and what is left. Done when a second listing shows nothing of this session running
that the operator did not ask to keep.

## 1. Inventory, read only, in about three calls

**Live first.** A session is live when `~/.claude/sessions/<pid>.json` exists and that pid is running; read
only its `sessionId`, `pid` and `cwd` (`node -e` printing those fields). A fleet run is live when its
coordinator session (the id in `.fleet/<run>/coordinator`) is live or the run has no `FINISHED` file: its worktrees (`.fleet/<run>/worktrees`), dev servers
and watch are never picks, and package caches wait until it ends. The repositories to look at are the
parents of the live sessions' `cwd`s and the git repos one level below them.

**Call 1**: the census in Bash, then the top ten memory users and the junctions in PowerShell.

- Census (Bash): `f="${CLAUDE_PLUGIN_ROOT}/../scripts/fleet-load.mts"; [ -f "$f" ] || f="$(ls -d ~/.claude/plugins/cache/makarasty/makarasty/*/ | sort -V | tail -1)scripts/fleet-load.mts"; node "$f" --leftovers`
  (never `--kill` here). Without it (the makarasty plugin is not installed), also list by hand: only bash, sh, cmd, powershell, node or python processes at least ten
  minutes old, whose parent is gone or younger than them, whose command line carries `.claude/shell-snapshots`
  or `Temp/claude/<project>/<uuid>/` of a session that is not live, and that point into no live fleet run.
- Families the census may not name, found by command line, each older than ten minutes: headless Chrome or
  Chromium whose command line carries a playwright or puppeteer profile dir (`ms-playwright`,
  `playwright_chromiumdev_profile`, `puppeteer_dev_chrome_profile`; headed Chrome is out of scope); `npx ...
  mcp-*` and other MCP servers started by ended chats; `claude ... --output-format stream-json`, listed only
  when no live session matches it (SDK, IDE and live sessions run that way too). Keep-list: a process whose
  ancestor chain reaches a live `claude` or `Claude.exe`, an interactive shell or terminal, or an IDE
  (Cursor, VS Code) is its owner's, not a leak. A parent counts only if it was created before the child
  (PIDs get reused). No `PPID=1` orphan test: Git Bash breaks parent links on Windows.
- Residents with a live parent (Windows only: do not run it elsewhere; the census lists only orphans, and the desktop app keeps a finished chat's
  processes alive): `node "${CLAUDE_SKILL_DIR}/residents.mts"` (6 s, read only; `--all` adds KEEP rows). It finds
  `tsc --watch`, `tsc --lsp`, vite and other dev servers, headless automation browsers and `heavy.mjs` wrappers, names
  the owner chat by the parent chain, and sorts: CANDIDATE (owner chat ended or idle 120 min, tree used no CPU in a 3 s
  sample, nobody connected to its port, at least 10 min old), ASK (started from a terminal or IDE, or owner not found:
  the operator's, so only named; a shell of a Claude chat or any `claude`/`Claude.exe` ancestor is "a Claude chat or the
  desktop app (chat not identified)", also ASK), KEEP (live chat, CPU, a connection, a live chat in the same repo). The full `scan`
  lists CANDIDATE and ASK too, as `idle-residents` items (owner tier, no method: `apply` skips them). Memory is
  private working set and commit: Windows trims an idle process's working set, so read both. Ending one is a yes
  from the operator, then step 4's `taskkill /PID <n> /F` per pid, leaves first. Right before any `taskkill`, re-run
  `residents.mts --json` and kill only pids still in the same row with the same `created` (the row's) and `pidCreated[pid]` (each pid's creation time in ms; pids are reused).
- Top ten: `Get-CimInstance Win32_Process | Sort WorkingSetSize -Desc | Select -First 10
  ProcessId,ParentProcessId,Name,WorkingSetSize,CommandLine`, each with its parent chain, so a server the
  operator started from their terminal reads as theirs.
- Junctions: `cmd /c dir /AL /S /B` over each repo's `.claude\worktrees`.

**Call 2, Bash**: worktrees. Per repo `git worktree list --porcelain`, marking `prunable` ones and trees
merged into `origin/HEAD` (not into whatever the main checkout is on), with unpushed commits or uncommitted
files named; folders under `<repo>/.claude/worktrees/` that git does not list; a worktree living inside a
session's scratch folder.

**Call 3, Bash, two commands in the background at once** (disk questions): `node "${CLAUDE_SKILL_DIR}/machine.mts" map --json <scratch>/map.json`
(15-45 s a drive, read only, every local drive; `--drives C,D`, `--depth 4`, `--min 1GB`; a drive that passes 180 s (`--timeout`) is
reported as TIMED OUT, not retried) and `node "${CLAUDE_SKILL_DIR}/machine.mts" scan --map <scratch>/map.json`
(about 2 minutes, up to 3 with `--json`; read only; a 10-minute timeout; wait for it before the report). The map prints the
folders of 1 GB and more that have no big folder inside (their sizes add up to the walked total; a `rest` row is a
folder's own files and small folders), the top 30 files, the folders it could not read, and a line reconciling the walked
size and `$MFT` with the drive's used space, so a gap is visible. A row a catalog rule already names says
`[catalog rule: <id>]`. `scan --map` waits up to 2 minutes for the map file and adds its rows that no catalog item lists
as `owner` items: picked by their own number only ("все" never covers them), always to the local trash or the Recycle
Bin, never deleted for good; a system file (`pagefile.sys`, `C:\Windows`), a top folder, a git checkout or anything inside it (`.git` folders too), Claude Code's own data (chat transcripts, sessions, plugins, this skill's state and trash, in every config folder) and anything a
live chat or program holds is listed as held. Without a map the list is the catalog only, and says so. A timeout or empty output is reported as it is,
not retried. A non-zero exit prints why: the process list could not be read, PowerShell is in Constrained
Language Mode, another apply holds the lock, or a rules file is malformed (its path and rule are named).
For the operator's own `cleanup-rules.json`: say so, and on their yes run again with `--rules` pointing at a
file in the scratch folder that holds `{"rules": []}`, written with Bash, while they fix theirs; that file
stands in for theirs, so pass the same `--rules` to `apply` and `admin`, and their switched-off rules come
back for that run. The shipped `rules.json`: report it
and stop, since without it there is no catalog. An item `HELD: rule failed: ...` is reported as it stands.
One block per tier:

- `safe`: caches that refill, scratch of ended chats, old app versions beside the one in use, temp untouched
  for 2 days. On a yes they are deleted for good, by the tool's own command where it has one; the worst case
  is a download, a rebuild or an ended chat's task output, named in each item's `lose:` line.
- `close-app`: the same kind, but an app writes there; `HELD: <app> is running` until the operator closes it.
- `admin`: needs an elevated shell; the agent never runs these.
- `owner`: games, programs, big personal files, build output of repos with no commit for 30 days, the Recycle
  Bin, transcripts. Never a default pick. Build output is here because the script cannot see a server started
  with a relative path (`node dist/x.js`), so it cannot hold that output for it. Unlike `safe`, nothing here
  (and no loose file) is deleted for good, except what the next build or download makes again (rules marked
  `regenerable`: build output, driver unpacks), where a trash would free no disk: it goes by rename to the local trash `~/.claude/makarasty/trash/cleanup/<stamp>/` when it is on the same drive as `~/.claude`
  (always restorable, see step 4), else to the Recycle Bin only when its size was measured whole, every path in it is under 260 characters and it fits the bin; otherwise it is kept and the reason is reported.

Each item has an id, size, age of its newest file, the method, the path, its evidence and what is lost.
`held, nothing to do now` lists what a live chat or a running program holds. `scan --json` prints the full
record. Its own rule for sizes: links are never followed (`du -sk` and `Get-ChildItem -Recurse` disagree
because PowerShell 5.1 follows junctions and counts a main `node_modules` once per tree). Items marked
`[none]` are steps only the operator can take (in an app, in Explorer): give them as steps, never pass them
to `apply`, which answers `skipped ... yours to do` and exits 1.

Linux and macOS: the shipped rules are Windows-only for now (each has `os`); there only build output is
acted on, loose files (files lying beside the repos, outside any of them) are listed, and scratch (`$TMPDIR/claude/<project>/<uuid>/`, not live, over a day
old) and package caches (each tool's own clean command) are found by hand.

**Call 4, scouts** (disk questions; the map is the input): follow `deep-scan.md`: one cheap agent per big map row, each
returning one line per item with why it should NOT be deleted, why it could go, and a verdict with a confidence
(`junk`, `work`, `unsure` or `keep`, 0-100; `work` is a place that holds the operator's own unfinished work, a worktree with unpushed
commits or edits, a project, a document). The sizes in the report are the map's, never a scout's. The scouts are the judge for map rows
and hand-found paths (the operator's pick 2026-12-11: «были агенты Haiku, там была уверенность, с какой это удалять»; the liked run was
chat d363121f of 2026-11-13, eight Haiku scouts and a judge, and 72401649 of 2026-12-09, a page with a confidence per item); catalog items
carry the rule's own evidence. No second judge unless the operator asks.

Done when each area has a list or says "nothing found".

## 2. Picks

Per item: what it is and which program or tool made it, size or memory, age, why it is nobody's, the
command, what breaks if that is wrong, and your recommendation (remove or keep, with the reason): a name alone
leaves the person unable to decide. Rank by what it frees. Hundreds of folders of one kind are one pick with one generated command.
Commands that remove folders unlink every junction and symlink inside first, at any depth, then delete:
`find "<dir>" -type l -exec rm {} + && rm -rf "<dir>"` in Git Bash (`rm` on a link removes only the link).
Measured [M45]: `rm -rf`, `rmdir /s` and PS 5.1 `Remove-Item -Recurse -Force` unlink a link left in place and
spare its target; `git worktree remove` and a glob through the link (`Remove-Item -Recurse <dir>\link\*`)
empty it, and an unmeasured tool may too. Caches are cleaned by their own tool (`npm cache clean --force`,
`pip cache purge`, `uv cache clean`, `bun pm cache rm`). A stale worktree or merged branch of a repo is one pick whose command is `/makarasty-tools:prune`, run
only on the yes: it moves them to an undoable local trash and never follows a junction. A fleet run's own
worktree is removed through its run's `fleet.sh clean`.

Map items (owner, `map:` ids) are reported per item from the scouts' lines: the size from the map, what it is and which program made it, why to keep it (the evidence the scout checked), why it could go, how it comes back. Say `keep` ones too: the operator wants to see what is not touched and why, and decides by number through the same `select` step. A map item no scout covered is listed with its path and size and the words "not looked at". Catalog `safe` items keep the flow below.

Disk items from the scan are picks as they stand: the script already measured them and holds what is in
use, so their command is their script id. Group them the way the operator thinks: one line per `safe` and
`close-app` item, one per `owner` item, and `admin` items in a block of their own. Keep each number's id
beside it on the line, since `apply` takes ids. "Всё безопасное" means every `safe` id; HELD ones are
skipped by the script with their reason. An `owner` item is a pick only when the operator names it, or a scout judged it `junk` at 90 or more and it goes to the trash or the bin (step 1-2 of section 4).

## 3. Challenge

One `Agent` (`subagent_type: Explore`, `model: opus`, `effort: medium`, in the foreground; it has no Edit or Write but it has Bash, so the prompt must say read only), given the picks as a file
path, told: read only - end nothing, delete nothing, write nothing; defend each item against removal - a live
chat still uses it (Git Bash breaks parent links, so a live chat's `cmd &` can look orphaned), the operator's
own server or emulator, an MCP server or browser a live `claude`, terminal or IDE owns, a live fleet's worktree, unpushed commits, a cache a running build fills, a temp file
being written now; return `remove`, `keep` or `ask` per item with its evidence. Where it is wrong, answer
once with `SendMessage`. Scan items from the catalog skip this step: their evidence is the rule's, checked
again by the script at the moment it acts. Picks the chat found by hand do not.

## 4. Report, then act on a yes

Plain text in the chat, in the operator's language; the totals count only the hand-found picks the
challenge marked `remove` and the scan's `safe` and `close-app` items that are not HELD, never `owner` ones:

```
Frees about <N> GB RAM / <M> GB disk.
Processes:
1. pid <n> <what> - <MB>, <age> - <why it is nobody's>
Disk:
2. <what, in plain words> - <GB> - <why it is nobody's; what is lost> - <how>  [<scan id or command>]
Close first: <n>. <what> - close <app> - <how>  [<id>]
Admin (.bat): <n>. <what> - <GB or "size unknown without admin">  [<id>]
Yours to decide: <n>. <game, program or file> - <GB> - <last used, or "unknown"> - <how>  [<id>]
Held now: <what> - <the chat or program holding it>
Ask: <item> - <question>
Kept until the fleet ends: <item> - <why>
Cleaned without asking (sure junk, to the bin or trash): <n> items, <GB> - <what, in a few words>
Undo: what went to the Recycle Bin comes back from it; what went to the local trash comes back with `node machine.mts restore <stamp|id>`; a cache that was deleted does not. Log: ~/.claude/makarasty/cleanup-log.jsonl
```

The labels and every line are in the operator's language, the rule titles turned into plain words (no
`vendor`, `scratch`, `close-app`, no method tags); only the id in brackets stays as printed. `<how>` is one of:
deleted for good (caches only), to the Recycle Bin or the local trash, its uninstaller opens (one window per program), by hand. A null size
is "size unknown", never counted. `Yours to decide` shows the ten largest; the rest come on "покажи все".
The Recycle Bin line says not to empty it until the operator has checked what this run moved there.

Processes: ask once which numbers to act on. Processes on a yes: `CLOSED CHAT` and `ORPHANED RUN` census lines through
the census again with `--leftovers --kill --pid <the chosen pids, comma-separated>`, which ends only those
trees, children first. Every other chosen process - a `CLOSED CHAT SERVING` line the operator named, a line
the census left alone, a pid found by hand - is ended pid by pid with `taskkill /PID <n> /F` (`taskkill //PID <n> //F` from Git Bash), children first,
never `/T`, which follows reused pids. Then list again.
Files found by hand are the operator's to remove, and they stay recoverable. They need the same consent as a scan item: `node "${CLAUDE_SKILL_DIR}/machine.mts" offer <path ...>` prints the numbered list (its plan is `cleanup-hand`); a Haiku scout judges each path first (rules of `deep-scan.md`), sure junk goes through `verdicts` and `autogrant cleanup-hand` with no question, and the rest the operator answers once the same way as below (`groups cleanup-hand`, then the ask); `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" select cleanup-hand` reads it, and only then `node "${CLAUDE_SKILL_DIR}/machine.mts" trash <path ...>` runs for the granted paths (it refuses with exit 2 without that grant)
(the local trash on the `~/.claude` drive, else the Recycle Bin when it surely fits, else kept; it refuses a top folder, a held path and a folder that holds a `.git`: that is `/makarasty-tools:prune`; a path is judged by its real long form, junctions and 8.3 names resolved), never `rm` for personal files. Only a regenerable cache found by hand
may get a delete command. Map items go through `apply <map:id>` with the `cleanup` grant, like any scan item.

Nothing is deleted without the operator's consent, but the consent has two kinds (the operator's pick 2026-12-11: «некоторые файлы не такие
критические, чтобы на них спрашивать… не должно превращаться в спам разрешений»):

- **Sure junk goes without a question.** An item that goes to the Recycle Bin or the local trash (the list says «can be restored», not
  FOREVER) and that the scout judged `junk` with confidence 90 or more is moved on its own and reported in one line with the total size.
  Nothing is permanent there, so the person loses nothing by not being asked, and a wrong guess is `restore`.
- **Everything else is asked once, in one list:** items judged `work` or `unsure` (or junk under 90), items without a scout verdict (catalog
  items have the rule's evidence instead, and their permanent deletes), and every delete for good. `keep` items are listed, never offered.

Scan items are deleted only with consent read by a script from this chat, not reported by you: the operator's answer, or for sure junk the
grant `autogrant` writes from the scouts' verdicts. A bare "да" after a list of more than one item is never enough: the answer is ticked
options, or typed "все", "все кроме N", "ничего" or numbers. `apply` refuses an id none of the steps below granted. One question per batch.

1. Turn each scout line into `{"id","verdict","confidence","reason"}` (the id is the one in brackets on the list; a one-line reason in the
   operator's language: what it is, and for a worktree or branch the unmerged commits, the uncommitted changes, when it was last touched and
   whether its work landed elsewhere) and run `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" verdicts cleanup -` (the same for `cleanup-hand`).
   It prints three blocks, AUTO, ASK and KEEP. An item no scout judged is in ASK, never AUTO; a scout that failed or gave no confidence
   gives no verdict.
2. `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" autogrant cleanup`, then `apply` (or `trash` for hand-found paths) on the ids after
   `GRANTED:`. Report them as one line: what, the total size, where they went, the restore command. No question for these.
3. Show the ASK items in plain words, grouped the way the options will be, each with its size and the scout's reason and confidence; no
   numbers, no raw ids (the numbers are the script's: they go into `groups`). The list names the `keep` items last with their reason.
4. Fix the options: `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" groups cleanup -` with at most 4 groups of the ASK numbers (`groups` refuses
   an AUTO or `keep` number), each labelled in plain words with how many and the size (`[{"label":"Кэши сборок, 6 шт, 14 ГБ","nums":[1,2,3,4,5,6]}]`);
   an `owner` item (game, program, personal file) and every `work` item sits alone in its group, its label saying what holds the work. With
   more than four such items, the biggest get a group each and the rest go to one group named «Остальное, N шт». Then ask: one `AskUserQuestion`,
   `multiSelect: true`, the options exactly those labels, the recommended first and marked (Recommended), each description saying what it holds,
   the verdict reason and whether it comes back; the question says how many are deleted for good. `work` and `unsure` items are never marked
   Recommended. Never ask the person to type numbers: they cannot see a list from the dialog (owner, 2026-12-09), and ask-guard refuses it. It
   goes alone in its call: `select` reads every answer of that call as one. Typed "все" in Other covers the `safe` and `close-app` items only.
   Nothing to ask (every item was AUTO or `keep`): no question.
5. `node "${CLAUDE_SKILL_DIR}/../lib/confirm.mts" select cleanup`. Exit 2: ask again with its reason. Show its block as printed and act only
   on the ids after `GRANTED:` (they include the AUTO ones); do not ask again for the same choice (no "последнее подтверждение"). Nothing
   chosen, nothing more is deleted.

A git checkout (a `.git` file or folder at the top or within three levels) in temp or Downloads is never offered: it is kept with a hint to use `/makarasty-tools:prune`. A one-path item's id ends in a hash of its path, so consent never moves to another file of the same name.

A grant lasts 30 minutes and one `apply` per id. A group item (scratch, temp, crash dumps) is whatever matches
when `apply` runs, so when more than an hour has passed since the scan, scan again (the steps start over) and
show what changed before acting.

- `node "${CLAUDE_SKILL_DIR}/machine.mts" apply <id> ...`: looks again first, then per method: `delete` for
  good (caches, old versions, scratch), `vendor` through the tool's own command (`npm cache clean --force`),
  `recycle` (and every `owner` item not marked `regenerable` or loose-file item, even with method `delete`) renamed into the local trash with a manifest line
  (real original path, size, time) when on the same drive as `~/.claude`; on another drive to the Recycle Bin only when its size was measured whole (no unreadable
  folder), every path in it is under 260 characters and it fits the bin's free room (about 10% of a drive), else kept. A move that fails (a locked file) or is refused is reported and the item stays:
  there is no fallback to a permanent delete. A OneDrive file is kept: delete it there. `uninstall` opens the program's own uninstaller or
  `steam://uninstall` for the operator to confirm there (0 GB freed until they do; scan again after). It
  prints per id `deleted`, `partly deleted` (some part went for good, never shown as trashed), `recycled`, `trashed`, `opened`, `partly left` (files in use), `unchanged` or `skipped` with
  the reason, and the freed size from a measurement after the act (what went to the Recycle Bin is counted
  apart: it still takes the disk until the bin is emptied), plus each drive's free space before and after;
  it exits 1 when any id was skipped, unchanged or `error` (its note says why). Report those numbers, not the
  scan's, and each skipped id with its reason; do not retry it in the same turn. What went to the Recycle Bin
  frees the disk only when the bin is emptied: say that beside its size; the local trash likewise, and say
  its restore line from the apply output (`node "${CLAUDE_SKILL_DIR}/machine.mts" restore <stamp>` puts back a
  whole apply, `restore <id>` one item (hand-trashed items each get their own `hand-<stamp>-<pid>-<n>` id), `restore <original path>` one file; `restore` alone lists the trash;
  it refuses to overwrite a file already at the original path, a manifest line that does not point inside its stamp folder or back to a drive path, and an original path under a junction or symlink). A crash midway still leaves the log
  of every id done.
- The trash is never emptied by this skill on its own. Folders older than 30 days appear in the next scan as
  one ordinary `safe` item (`cleanup-trash-old`, deleted for good on the operator's yes like any cache), with
  its own `lose:` line saying they can no longer be restored.
- `admin` items: `node "${CLAUDE_SKILL_DIR}/machine.mts" admin <id> ...` writes
  `~/.claude/makarasty/cleanup-admin.bat` (a HELD item is left out and named; ids under `not admin items or
  not found` go back to the operator by name). Admin ids never go to `apply`. The operator right-clicks it,
  Run as administrator. Before they do, say in their language what Windows will show: the UAC prompt (yes =
  this file may change system folders), then each step's own line the file echoes (from the rule's
  `explain`). Never run it yourself.
- Every outcome is in `~/.claude/makarasty/cleanup-log.jsonl`: what went, how big, and how: `recycled` comes
  back from the Recycle Bin, `trashed` with `restore`, `deleted` (a cache) does not.

Done when the chosen processes are gone, confirmed by a second listing, every sure-junk id and every chosen scan id has its
outcome from `apply` or a written `.bat`, and the operator has the commands for the rest.

## 5. New places (`deep`)

The map and scouts of calls 3 and 4 already look at every folder. `deep` is for turning what they found into catalog rules: when the operator asks ("найди мусор везде", `deep`), or a drive is still over 90% full after the report, run `deep-scan.md` section 3 on the places the operator confirmed are junk, so the next ordinary scan finds them in a minute.
