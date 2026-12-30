# makarasty

Two plugins for Claude Code: a fleet of agents, and everyday tools with guards.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero.dark.svg">
  <img alt="Three screens. A report page with a cart before and after a fix and the buttons Revert and Keep it. A chat where git push --force is blocked by git-guard. A terminal with the fleet status: 1 of 5 done, 4 in flight." src="docs/readme/hero.light.svg" width="838">
</picture>
</p>

| | Many agents, one job | No fix without a failing test | Real browser checks | Blocks dangerous commands |
|---|:---:|:---:|:---:|:---:|
| **makarasty** | ✅ | ✅ | ✅ | ✅ |
| gstack | partly | partly | ✅ | ✅ |
| Superpowers | partly | partly | ? | ❌ |
| oh-my-claudecode | ✅ | partly | ? | ? |
| Agent teams | ✅ | partly | ? | ❌ |

<sub>? means their docs do not say. Checked 2026-12-15, [sources](docs/COMPARE.md).</sub>

Install one or both; they are versioned separately.

- **`makarasty`** (the fleet) runs one job across subagent workers from one chat: a test sweep of a live
  app, a fix run over a backlog, a refactor, a research sweep, a design pass. The coordinator keeps a task
  queue on disk and spawns a fresh subagent per task. Every finding goes through an evidence gate, a fix is
  refused without a reproduction that failed first, and a browser check counts frames before it trusts
  the page. Separate worker chats are opt-in.
- **`makarasty-tools`** is twenty-five everyday skills that need no fleet (commit under your name, ship,
  review, red team, hand off a chat, collect bugs until a codeword, phone notifications, disk cleanup)
  plus guard hooks that refuse commands which lose uncommitted work, kill other chats' processes or
  delete the project.

A few tools use the fleet plugin when it is installed: `blindtest` and the visual check in `hold` use its
browser agents, and `handoff` of a coordinator uses its relaunch.

## Install

In Claude Code:

```
/plugin marketplace add makarasty/makarasty-claude
```

```
/plugin install makarasty@makarasty
```

```
/plugin install makarasty-tools@makarasty
```

Restart Claude Code; plugins load at session start. To install from a local checkout, pass its path to
`marketplace add`. To pick up a new version:

```bash
claude plugin marketplace update makarasty
claude plugin update makarasty@makarasty
claude plugin update makarasty-tools@makarasty
```

Chats that are already running keep the old copy until they restart or `/reload-plugins` is typed in them. Installed
from a local checkout, the plugins load in place from it: there is nothing to update, a change is live in the next
chat.

The fleet adds about 6,500 characters (its skills and agents) to every chat [M80]. To have it only in the projects
that run fleets, turn it off for your user (`"makarasty@makarasty": false` under `enabledPlugins` in
`~/.claude/settings.json`) and on in each such project's `.claude/settings.local.json`
(`"enabledPlugins": { "makarasty@makarasty": true }`; the file is local, so other developers are not touched). In
a project without it, a request for a fleet skill gets one line from makarasty-tools' skill router on how to turn it on.

### Requirements

- Claude Code with function hooks. This release ran on 2.1.322 [M65]. The hooks run inside the engine, so a
  chat outside a fleet starts no process for them [M40].
- Browser checks run in each subagent's own headless browser through the `agent-browser` CLI (0.45 or newer) on PATH
  [M129]; where the machine's default `agent-browser` attaches to a shared browser, an `agent-browser-local` command
  that launches its own is used instead. Only the first-time-user checks (`fleet-naive-user`, `blindtest`) use the
  desktop app's built-in browser pane. A run with no browser tasks works anywhere Claude Code does.
- A POSIX shell. On Windows that is Git Bash, which Claude Code already needs. The self-test passes under
  `bash` and `dash`.
- Node.js 22.18 or newer. `scripts/fleet.sh` is a short shim; its commands are TypeScript (`.mts`) that node runs
  as it is, by stripping the types. Nothing is installed or built on your machine. Setting `NODE_COMPILE_CACHE` to a
  folder for every `node` Claude Code starts (the `env` block of its `settings.json`) makes each start of a plugin
  script about as fast as compiled JavaScript; the shim and the hooks set it for their own starts.
- Nothing else is required. `fleet-init` offers `rg`, `sg`, `jq` and similar tools.

### Check that it works on your machine

```bash
node scripts/fleet-selftest.mts
```

Run it from a checkout, or from the plugin's `installPath` in `~/.claude/plugins/installed_plugins.json`.
It runs the whole protocol (claims, lanes, the schema gate, clocks, markers, the landing check) in
temporary directories, with no sessions, no browser and no tokens. It takes about 75 seconds on a
16-thread Windows machine and ends with `N passed, 0 failed`. One part only:
`node --test scripts/selftest/<part>.test.mts`. `--jobs N` sets how many parts run at once (3 by default).

## Five minutes with each main command

You type a slash command or plain words in either language; most commands also fire on phrasing such as
"запусти флит на это" or "commit as me". Blocks marked **real** are trimmed output of the scripts, run in
a scratch repository on 2026-11-11 (absolute paths shortened). Blocks marked **shape** are a model's reply:
the format is fixed by the command, the content depends on your project.

### Fleet

**`/makarasty:fleet-init`**, once per project. It finds the app's origin and services, sets up a login an
agent can use on its own, writes `FLEET.md` at the root ([`examples/FLEET.md`](examples/FLEET.md)) and adds
`.fleet/` to your ignore file. A project with no app answers "no app" and skips the browser half.

**`/makarasty:fleet-plan <mission> [fast]`** plans and launches the run.

```
/makarasty:fleet-plan найди все места, где логируется секрет, без браузера
```

It drafts a plan, then asks four questions in one window, the recommended option first: scale, speed
against quality, economy, and isolation and commits ("One chat, main checkout, one commit at the end" is
the default). The answers become one `pace:` line in `STATE.md`. Worker count is never a question: it comes
from `fleet.sh width`. The planner then files the queue and starts working it. Under the hood every
step is one `fleet.sh` call; you do not type these, the coordinator does. **Real:**

```
$ sh scripts/fleet.sh file .fleet/2026-11-11-logging-sweep t01-log-scan < task.md
FILED t01-log-scan lane repo
$ sh scripts/fleet.sh file .fleet/2026-11-11-logging-sweep t02-env-dump < task2.md
FILED t02-env-dump lane repo after t01-log-scan
$ sh scripts/fleet.sh chips .fleet/2026-11-11-logging-sweep 01-02 repo --agents
SLOT 01 lane repo
SLOT 02 lane repo
spawn one background subagent per claimed task; see docs/ONECHAT.md
$ sh scripts/fleet.sh next .fleet/2026-11-11-logging-sweep 01 repo
CLAIMED t01-log-scan
LANE repo
BUDGET_MIN 15
ABORT_AFTER_SEC 1800
...
$ sh scripts/fleet.sh next .fleet/2026-11-11-logging-sweep 02 repo      # t02 waits for t01 (exit 7)
QUEUE WAITING for lane repo: 1 task(s) held by an unfinished `after:` dependency, a held verify lane, or an `operator:` line not yet cleared
```

A finding reaches the findings file only through the gate. **Real:**

```
$ echo '{"area":"app.js","severity":"major","observed":"...","repro":"node app.js","evidence":"app.js:1"}' | sh scripts/fleet.sh find .fleet/2026-11-11-logging-sweep 01
REFUSED: missing mechanism_status                                     # exit 1
$ echo '{..., "mechanism":"console.log of the env var","mechanism_status":"established","conditions":"any"}' | sh scripts/fleet.sh find .fleet/2026-11-11-logging-sweep 01
FILED 1 lines in 01.jsonl
```

A sample task file is [`examples/task.md`](examples/task.md); the full format is in
[`docs/PROTOCOL.md`](docs/PROTOCOL.md), "Task format".

**`/makarasty:fleet-wait <run-id> [n]`** waits without spending model turns: a background loop prints a
line only when something needs the coordinator (a service down, low disk, a hung subagent, the run
complete). `fleet-plan` arms it for you. When the run lands it prints the end banner. **Real:**

```
==============================================================
 RUN FINISHED - 2026-11-11-logging-sweep
==============================================================
  01   done     tasks 1   findings 1     blocker 0   major 1   minor 0   polish 0   unreached 0
  02   done     tasks 1   findings 0     blocker 0   major 0   minor 0   polish 0   unreached 0
--------------------------------------------------------------
  workers done 2, blind 0, waiting on the operator 0
  tasks 2 of 2 finished, findings 1, blockers 0, majors 1
  backlog: .fleet/2026-11-11-logging-sweep/backlog.md
```

**`/makarasty:fleet-collect <run-id>`** merges every worker's findings into one ranked backlog, enforces
the evidence contract and dedupes. **Real** (the two scripts it runs):

```
$ sh scripts/fleet.sh merge .fleet/2026-11-11-logging-sweep
chip files read  1: 01.jsonl
input findings   1  (0 blocker / 1 major / 0 minor / 0 polish)
merged entries   1  (0 blocker / 1 major / 0 minor / 0 polish)
skipped entries  0
deduped away     0
reconciled: 1 findings off 1 chip file(s), 1 carried by 1 rows read back off disk
$ sh scripts/fleet.sh render .fleet/2026-11-11-logging-sweep
rendered backlog.md (1 entries) and skipped.md (0)
$ sh scripts/fleet.sh landed .fleet/2026-11-11-logging-sweep 2
LANDED: 2 workers, every claim closed, backlog written, FINISHED written
```

The result is [`examples/backlog.md`](examples/backlog.md); the run directory it leaves is
[`examples/run-directory.txt`](examples/run-directory.txt). `sh scripts/fleet.sh fixqueue <run-dir>` turns
the blockers and majors into a fix queue for a second run.

**`/makarasty:fleet-login [origin]`** opens the project's app in an `agent-browser` session and signs in with
the login runbook named in `FLEET.md`, never with credentials from the chat, then saves the session's state to
`browser-state.json` so every browser brief passes it as `State:` (cookies, localStorage and sessionStorage; not
IndexedDB [M129]). `/makarasty:fleet-login pane [origin]` signs in this chat's desktop pane instead, for
`fleet-naive-user`. Say "залогинься" or "log in
as AI". **Shape:** the reply names the origin, the state file (or, for the pane, the frame count it read), and either the signed-in screen or
the step that failed.

**`/makarasty:fleet-pause <run-id> [off] [reason]`** really stops every worker: after a 30 s grace the hooks
refuse their edits, browser and shell calls until the pause is lifted. "Поставь флит на паузу" or "pause
the fleet" fires it. **Real** (the script it runs, trimmed):

```
$ sh scripts/fleet.sh pause .fleet/2026-11-11-logging-sweep "lunch"
PAUSED 2026-11-11-logging-sweep: 2026-11-11T23:31:28+02:00 - lunch
  0 worker(s) hold claims
  Each worker gets 30 s from its first call after this to finish the step in hand (120 s from now at the latest, for one that never calls); then the hooks refuse everything but git, fleet.sh and the wake loop.
$ sh scripts/fleet.sh resume .fleet/2026-11-11-logging-sweep
RESUMED 2026-11-11-logging-sweep: workers wake within 30 s; resumed: carry on with the claim you hold, call next only if you hold none (a pane worker may still take its one repo task)
```

**`/makarasty:fleet-run <brief or run dir>`** is what a worker chat runs. In the default one-chat run you
never type it; with opt-in separate chats, each worker chat starts it from its card.

### Tools

**`/makarasty-tools:ship`** for a commit only — "закоммить от меня". Commits only this chat's files, by path,
under `git config user.name` and `user.email`, with a short message and no AI trailer. No push. **Shape:** the
reply is the subject line, plus one line naming any file left out because another chat is editing it.

**`/makarasty-tools:ship [branches|all] [mine] [review] [tag <name>]`** — "закоммить от моего имени отдельными
коммитами и запушь". Splits the tree into separate commits, merges the named branches and resolves
conflicts, pushes, and tags with notes if asked. **Shape:** the commit subjects, the branches merged and
skipped, each conflict and its resolution in one line, the notes if made. With `review` (or "доведи до идеала и запушь", "finish this, wrap it up") it first reviews until a
round finds nothing (the review loop's eight-round cap), red-teams, fixes what holds in scope (any other finding is asked, recorded or handed, never dropped), runs the narrow tests, then commits and pushes the work branch (the default branch is asked once) and waits for the push's CI; `--no-push`, `--no-redteam`, `--score`. Nothing is committed after a failing test.

**`/makarasty-tools:handoff [focus] | cloud [focus] | from <chat>`** — "сделай хенд-офф". Writes
`~/.claude/makarasty/handoff/<yyyy-mm-dd>-<id6>-<slug>.md` plus a patch of the uncommitted files, outside
every repository, and offers the next chat as a card. `from "<chat title>"` takes over another chat's work
and checks each of its claims first. `cloud` ("continue in the cloud", «продолжи в облаке») hands the work to a
cloud session instead, or starts tasks there. **Shape:** the file path, the card, and the claims marked checked or
unchecked.

**`/makarasty-tools:catch-up [what changed]`** — "кетчап", "этот чат ещё нужен?". For a chat that stood still while others
worked: checks each open item against the repository and the project's other chats of every account, then goes on with what is
left. The idea is Theo's `catch-up` skill (t3dotgg/tstack, MIT); the look into other chats is ours. **Shape:** needed, partly
or not needed; what changed since then and who did it; what is left. It closes, pushes and archives nothing without your yes.

**`/makarasty-tools:hold [codeword]`** — "молчи, пока не скажу абрикос". The chat stops acting and stores
each bug you dictate verbatim, one file per item. On the codeword it asks once about unclear items, then
fixes them grouped by shared cause, here or as a fleet. **Real** (the list script, run by the skill):

```
$ node tools/skills/hold/hold.mts --sid demo-sid init абрикос
.../makarasty/hold/demo-sid
$ printf 'where: /settings\n---\nкнопка Сохранить не реагирует на второй клик\n' | node tools/skills/hold/hold.mts --sid demo-sid add
01 chars=44 img=0/0 where=/settings
$ node tools/skills/hold/hold.mts --sid demo-sid check          # exit 1 until every item is final
01 open: кнопка Сохранить не реагирует на второй клик
02 open: the date picker opens off screen on 1366x768
index.md still reads "collecting абрикос": run release
2 of 2 items not final
```

The whole list before and after is in [`examples/hold-list.md`](examples/hold-list.md).

**`/makarasty-tools:review [target] [--fix|--loop]`** — "проведи ревью и исправь все находки". Reviews a
diff, branch, PR number, file or folder for bugs. Each finding is checked by a pass that tries to disprove
it. `--loop` fixes and re-reviews until a round finds nothing, eight rounds at most (plateau and redesign rules in the skill). **Shape**, one line per
finding:

```
path:line: <bug|risk|q> [high|med]: <problem>. breaks on: <the input or sequence>. fix: <the change>.
```

**`/makarasty-tools:redteam [target] [--fix]`** — "подними красную команду". Three to five cheap read-only
attackers hit a plan, export, tool or change from different angles; a strong judge keeps only findings with
evidence. **Shape:** confirmed findings one line each with evidence and whether fixed; refuted ones as a
count; open ones with what would settle each; what no attacker looked at.

**`/makarasty-tools:council [target] [--fix]`** — "собери консилиум". Opus, Sonnet and Astra (OpenAI's GPT through the `codex`
skill) answer the same question about a plan, decision, screen or finished work alone, each from its own side; one more
round only where they split on something that changes the decision. **Shape:** the decision in one line, a table of each
seat's pick and strongest point, then what they agreed on, where they split, what only one saw, which seat was empty.

**`/makarasty-tools:cleanup [processes|disk|all|deep]`** — "почисти за собой", "что жрёт диск". Finds
processes that ended chats left running, stale worktrees, caches, old app versions, scratch folders, unused
games and big files, and acts only on the numbers you pick. **Shape:**

```
Frees about <N> GB RAM / <M> GB disk.
Processes:
1. pid <n> <what> - <MB>, <age> - <why it is nobody's>
Disk:
2. <what> - <GB> - <why it is nobody's; what is lost> - <how>  [<scan id>]
Yours to decide: <n>. <game, program or file> - <GB> - <last used> - <how>  [<id>]
Undo: what went to the Recycle Bin comes back from it; what was deleted does not.
```

Caches are deleted; personal files go to the Recycle Bin; a game opens its own uninstaller; admin items go
into a `.bat` you run. Your own places go in `~/.claude/makarasty/cleanup-rules.json`.

**`/makarasty-tools:prune [scan|list|restore <id>|empty <id>]`** — "почисти ветки". Moves merged local
branches and clean stale worktrees into an undoable trash inside the repo's git directory. It never
touches a remote and never follows a junction. Nothing is deleted until you empty the trash. **Real:**

```
$ node tools/skills/prune/prune.mts scan
...\demo  default master
  1. ask    b:fix/old-login  in master, but made or moved in the last 24 h: maybe new work
     keep   b:feat/wip       unique work: 1 commit not in master, last "wip", on no remote
trash 0, ask 1, keep 1
```

**`/makarasty-tools:notify [what you wait for]`** — "скинь в телеграм когда закончишь". Sends one Telegram
message when this chat, another chat or a fleet run finishes, and with the inbox on, sends its questions with a
button per option that answers the chat from the phone. Say "настрой уведомления": the chat runs setup, which
opens BotFather, puts a bot name on the clipboard, picks the token up from the clipboard when you tap it, and
binds your chat when you press Start in the new bot. Four taps, nothing typed, and the token never passes
through a chat (it lands in `~/.claude/makarasty/notify.json`). By hand: `node <makarasty-tools installPath>/hooks/notify.mts setup`.

**Real**, before setup:

```
$ node tools/hooks/notify.mts --arm --session demo-sid "tests on the billing branch"
notify: armed - "tests on the billing branch"
channels: none yet. Run "notify.mts setup" (a chat can run it in the background); the marker waits, and a finish that happens before that is delivered when Telegram is connected.
$ node tools/hooks/notify.mts --status --session demo-sid
notify: armed (tests on the billing branch, since 2026-11-11T21:32:50.101Z)
```

A chat that ends on a question is reported as waiting for you; one that leaves a background job running is
not finished and stays armed.

### Guards (always on, makarasty-tools)

Function hooks, so no tool call pays a process for them [M40]. Each prints why and a safe way round it, and
each but `generated` has an off switch. **Real** refusals from this machine:

```
Blocked by makarasty-tools git-guard: git add: git add -A / -u / --all / . stages every session's uncommitted files, not only yours: git add your own paths by name. ...
Blocked by makarasty-tools kill-guard: taskkill /IM (or /FI on a name): it kills every process of that name, other sessions' and the person's own included. Find the PID first ...
```

| Guard | Refuses | Off |
|---|---|---|
| git | Discarding uncommitted work (`git stash`, `reset --hard`, `clean -f`, `checkout -- <path>`, `restore` without `--staged`, a forced switch), `push --force` (`--force-with-lease` runs), `add -A`, skipping hooks or signing (`--no-verify`, `commit -n`, `-c core.hooksPath=`, `HUSKY=0`, `--no-gpg-sign`), deleting remote refs, `--autostash`, `git worktree remove`. Discards in a chat's own `.claude/worktrees/` tree or a temp clone run [M46] | `MAKARASTY_GIT_GUARD=off` |
| delete | A recursive delete of the project, its `.git`, your home, a drive root, the temp folder or a folder holding the project, in Bash, cmd and PowerShell. Only what the command line shows: a path in a variable runs. `rm -rf dist` runs [M45] | `MAKARASTY_DELETE_GUARD=off` |
| path | A Bash line with an unquoted Windows path written with single backslashes (`cd C:\Users\x`): Git Bash drops them. Quoted paths and forward slashes run | `MAKARASTY_PATH_GUARD=off` |
| root | A new folder at a drive root (`mkdir C:/x`, `New-Item`, `git clone`, a Write), and a note to the chat when its command left something there, in the home folder or under a mangled name. Windows only | `MAKARASTY_ROOT_GUARD=off` |
| object | A command that holds `[object Object]` bare or alone in single quotes: a script put a JS object where a text should be. In double quotes, a heredoc or a search it runs [M145] | `MAKARASTY_OBJECT_GUARD=off` |
| kill | Killing by name (`taskkill /IM`, `Stop-Process -Name`, `pkill`, `killall`) and `taskkill /T`. By PID runs | `MAKARASTY_KILL_GUARD=off` |
| system | Downloaded code run unread (`curl url \| bash`, `curl url \| python3`, `irm url \| iex`, `iex (irm url)`, `bash <(curl url)`), and Windows commands that wipe a disk or its restore points (`Format-Volume`, `Clear-Disk`, `diskpart`, `format D:`, `vssadmin delete shadows`, `wmic shadowcopy delete`, `wsl --unregister`, `Clear-RecycleBin`). Saving the download to a file and running that file runs | `MAKARASTY_SYSTEM_GUARD=off` |
| budget | A whole-suite test run or whole-project typecheck while another one is live on the machine and less than 12 GB of RAM is free (the RAM is read on Windows; elsewhere any live one refuses), and a heavy run in the background with no `timeout`. Scoped runs always run [M46] | `MAKARASTY_BUDGET_GUARD=off` |
| secret | A Write or Edit that puts a live-looking token into a project file. `.env`, files outside the project and values marked fake are allowed [M46] | `MAKARASTY_SECRET_GUARD=off` |
| generated | An edit of a compiled file listed in `src/build.sha256` (only in a repo that has that file) | — |
| search | A Glob or Grep rooted at a drive root, the home folder or its Desktop (or at a folder that holds every project, when recursive or unfiltered): it walks every `node_modules` and times out after 20 s | `MAKARASTY_SEARCH_GUARD=off` |
| comment | An edit that adds a `shortcut:` or `ponytail:` comment, a note aimed at an AI tool; old ones that stay pass [M77] | `MAKARASTY_COMMENT_GUARD=off` |
| pane | A browser script that waits (a timer over 1 s, `requestAnimationFrame`, a polling loop) while the pane is known hidden: it would time out after 45 s | `MAKARASTY_PANE_GUARD=off` |
| loop | Never refuses. After the same failure three times it tells the chat to change approach | `MAKARASTY_LOOP_GUARD=off` |
| ask | An `AskUserQuestion` question or end-of-turn box that only asks whether to go on with work you already asked for ("Continue?" with yes/stop answers). A push, delete, budget, relaunch or a real choice is still asked [M67] | `MAKARASTY_ASK_GUARD=off` |
| push | `git push` with no word of yours in this turn: a typed "push", or a yes to the chat's push question, in the chat itself, in the inbox or on the phone. An inbox or phone answer counts by the record the plugin writes when you answer, never by the message text; a brief, another chat's message or a standing answer is not your word. `gh repo create --push` counts as a push, and no tool call writes the inbox's record of your answers. `--dry-run` runs | `MAKARASTY_PUSH_GUARD=off` |
| verify | Once per turn, an end-of-turn box that says done, fixed or works after a code edit with no test, build or run after it; a recap that says what is not checked passes [M73] | `MAKARASTY_VERIFY_GUARD=off` |
| turn end | Once per turn, an answer that says something waits on you and does not ask it at its end, or that buries a question you have not answered. In a chat with no end-of-turn box it also runs the ask, push, verify, leftovers and card checks on the last message [M141] | `MAKARASTY_TURN_END=off` |

Every guard and the complaint behind it: `docs/COMPLAINTS.md`.

The shell guards read the command inside `bash -c`, `cmd /c` (and Git Bash's `cmd //c`), `powershell -Command`
and a bare `powershell <command>`, and behind a wrapper (`sudo`, `env`, `npx`, `uv run`, `pnpm exec`, `rtk`,
`script -c`). A word the shell joins from pieces (`g''it`, `g\it`, `rm${IFS}-rf`, cmd's `r^d`) is read as the word
it makes. Text in single quotes, a heredoc or a PowerShell here-string is text: a
commit message that quotes `pkill node` runs. They stop accidents, not someone set on getting round them:
brace expansion, a variable that holds the command, `Start-Process` or `%ComSpec%` as the command, base64 or
other escape obfuscation, and a download saved and run in the same line (`curl -o i.sh url && bash i.sh`) get through.

More hooks change behaviour without refusing:

- **Snapshot.** Before a shell line that may overwrite or delete what no guard can read (`> file`, `mv`, `sed -i`,
  an interpreter's code), changed and untracked project files are saved as one commit on `refs/makarasty/snapshot`;
  the tree, index, branches and stash are not touched. `git log -g refs/makarasty/snapshot` lists the saves.
  `MAKARASTY_SNAPSHOT=off`.
- **Read before edit.** An Edit the harness refuses with "File has not been read yet" or "modified since read" is retried
  once after the hook reads the file; a Write is never touched. `MAKARASTY_READ_GUARD=off`.
- **Detach.** A session this chat starts is detached at once, so its turn ends do not wake the chat and re-read its
  whole context; `wake_when_done: true` keeps one linked [M81]. `MAKARASTY_DETACH=off`.
- **Pace.** The first plan of three or more steps, and each wait, carries one note: start the steps that need nothing
  from each other in parallel, now [M89] [M90]. `MAKARASTY_PACE=off`.
- **Review loop.** A hand-briefed "review, score, fix, repeat" loop gets a pointer to the review skill's section 10 (ledger,
  plateau, eight-round cap) at its 1st, 2nd, 4th, 8th and 16th scoring brief [M83]. `MAKARASTY_REVIEW_LOOP=off`.

- **Context.** Past 500k tokens, and every 150k above, the chat saves its notes and, with your standing answer in
  `answers.md`, relaunches itself with a handoff. `MAKARASTY_HANDOFF_AT`, `MAKARASTY_HANDOFF_STEP`;
  `MAKARASTY_HANDOFF_AT=0` turns it off. On a 400k window (Opus 5.5 and 5.6 here) Claude Code compacts first, and a handoff at 300k
  kept the person's asks no better than that compaction [M139]; when to keep which, with the numbers: `docs/CONTEXT.md`
  [M49] [M64] [M113] [M139].
- **Model router.** A subagent that Opus or Fable spawns without naming a model runs on Sonnet when its
  description starts with `[exec]` and on Haiku with `[mech]`. Untagged work and a named model are never
  changed; `Explore` and `fleet-reviewer` are never moved. `/router` shows what it changed;
  `MAKARASTY_ROUTER=off`.
- **Skill router.** Each prompt you type is also read by the small model (Haiku) against the descriptions of this
  plugin's and the fleet's skills, in parallel, so no prompt waits for it. When it names a skill and the chat has not
  called one, the chat's first tool call (or the end of a text-only reply) comes back once with that skill as a hint
  it may ignore. With 74 skills listed, Sonnet called the right skill on 89% of plain English and Russian requests
  against 75% without it (on one person's real messages 74% against 65%), Opus 63% against 50% on real messages,
  with 1 false trigger in 40 and no measurable wait [M80]. `MAKARASTY_SKILL_ROUTER=off`.
- **Reads through tools.** One system-prompt line sends file reads to Read, Grep and Glob instead of `cat`
  or `grep` in the shell [M40]. `MAKARASTY_READS=off`.
- **How questions are asked.** At session start, one line: a question stands alone, a list you answer point by
  point is numbered, a step left to you comes with its link, a delete-or-keep question says what the thing is,
  what made it, its size, what breaks and a recommendation [M67]. Rides with `MAKARASTY_ECONOMY=off`.
- **Your profile.** Facts about you that no shipped tool should guess (the language you want, your machine,
  your notify channels, standing answers such as "always run the tests") go in
  `~/.claude/makarasty/profile.md` (under `CLAUDE_CONFIG_DIR` when that is set), plain text. Every session start reads it when it exists, first 2,000
  characters. Subagents do not see it; a skill that briefs one passes what it needs. Lines the tools read:
  `Language: <name>, plain and short` (replies in that language, short), `Continue questions about work already
  asked are answered yes` (the inbox answers such asks itself; never a commit, push, delete or money question),
  `Fleet foreign code: wait|fix|leave` and `Fleet crash watch: yes|no` (fleet-plan asks once, then reads them),
  `Effort: <when medium, when high>` (overrides the plugin's effort defaults for spawned agents and sessions; the
  default is medium for Haiku finders, high for Sonnet coders, medium for Opus reviewers), `Commit: ask` (a chat asks before
  its local commit; by default it commits its own files when its task is done, and only a push is asked).
  With no line, each tool asks or uses its own default. Standing answers the inbox records go in
  `~/.claude/makarasty/answers.md` (one `<topic>: <answer> (<date>)` line each, first 4,000 characters read).

## Every tool: what, why, proof, status

One row per skill, hook, command and agent, so after any change each can be re-checked by eye: what it does, the problem it exists for (with the complaint or measurement that shows the problem is real), the test or measurement that shows it works, a status, and the last audit that judged it. A claim with no proof says «не доказано». The rows live in [`docs/LEDGER.json`](docs/LEDGER.json); [`tools/skills/forge/ledger.mts`](tools/skills/forge/ledger.mts) renders them here and every release checks them (a tool with no row, a proof naming a missing entry, a row whose tool changed since it was judged).

<!-- ledger:begin generated by tools/skills/forge/ledger.mts from docs/LEDGER.json: edit the JSON, then node tools/skills/forge/ledger.mts --write -->
**83 tools: ✅ 17 useful · 🔇 6 noisy · 💤 7 unused · ❔ 53 не доказано.**

✅ useful: a measurement shows it does its job. 🔇 noisy: a measurement shows it mostly misfires (for a guard: the blocks that were read saved nothing). 💤 unused: measured at no use in 30 days (a guard that never fires is not counted unused). ❔ не доказано: no measurement of its value, or the measurements disagree; a use count or a unit test in the proof shows it runs, not that it helps.

Mnn is an entry in [`docs/MEASUREMENTS.md`](docs/MEASUREMENTS.md); Cnn (held by code) and Tnn (held by text only) are complaints with the owner's words in [`docs/COMPLAINTS.md`](docs/COMPLAINTS.md); Rnnn is a rule in [`registry.json`](tools/skills/forge/rules/registry.json). In use counts, S is a call by the model and T a command you typed. "Caused by" marks a problem an earlier tool of this repo made. In the last audit, "(open)" is not fixed yet and "(owner decision)" waits on you; versions like 1.20.144 are makarasty-tools releases ([`CHANGELOG.md`](CHANGELOG.md)). Audits are listed under the tables.

### Skills (makarasty-tools, `/makarasty-tools:<name>`)

| | Tool | What it does | Why it exists | Proof | Last audit |
|---|---|---|---|---|---|
| ❔ | `antislop` | Builds or audits UI so it does not look AI-made | model-made UI carries AI tells (emoji, sparkles, invented numbers) · T03, M47 | M47: rule-only build, n=2: emoji 2.25 to 0, contrast failures 3 to 0; M96: its polish detector: 24 real of 82 findings looked at; M123: used S2 in 30 days | 2026-12-10 prompt audit: volatile figures in the skill body, to move out (open) |
| ❔ | `blindtest` | Agents with no code access try plain tasks like a newcomer | people who read the code cannot see where a newcomer gets lost · T03 | M50: routing only: called first 6 of 6; M123: used S4 in 30 days; no run shows a screen got better | 2026-12-10 prompt audit: leans on the fleet plugin it should work without (open) |
| ❔ | `catch-up` | Re-checks an old chat against the repo and other chats, and whether it is still needed | an old chat reports its own stale plan as the state of things; the owner asked for it (2026-12-30) · M148 | M148: asked to catch up after others had worked: right in 8 of 8 runs with it, 0 of 4 without; routing 6 of 6 | none |
| ❔ | `cleanup` | Finds machine junk and removes what you pick | dead chats, caches and test temp fill the disk (357 GB once) · C46, C52, M59, M122 · caused by `fleet-plan` | [`machine-selftest.mts`](tools/skills/cleanup/machine-selftest.mts): unit: scan and act on a temp tree; M123: used S6 in 30 days; freed space is in a local log, not measured here | 2026-12-10 prompt audit: two wrong statements fixed |
| ❔ | `codex` | A second model's review of a plan, diff, screen or result, sound and video, and raster pictures, from Codex's own limit | a second model misses other bugs; Claude has no image model and cannot hear; the owner's Codex limit went unused · M132, M135 | M132: one Codex review caught 7 of 9 known bugs (review 4.5, red team 5.5 a run); M135: Sol caught the same 7 for two thirds of the points; the diff's text alone 6; [`codex-selftest.mts`](tools/skills/codex/codex-selftest.mts): unit: 24 checks (budget, private repo, packet, masks, secrets, limits); --live one real ask | 2026-12-15 Codex as second reviewer, red team of its skill: red team, 4 attackers, 40 points: confirmed ones fixed, 3 refuted; open: Codex reads any file on the disk, a program that ignores proxies has network, names in a prompt are not detected |
| ❔ | `council` | Opus, Sonnet and Astra judge the same plan, decision, screen or work alone from different sides; one verdict | the owner asked twice for a council of models from different makers (2026-11-20, 2026-12-17) · M135 | M136: first run on itself: two seats, 9 points, all held; Astra's seat empty, routing and an A/B against one judge not run | none |
| ✅ | `forge` | How to write skills, hooks, agents; routing, rules and release scripts | the right skill was called on 64% of plain requests · C26, M80 | M80: with its route.mts: right skill first 64.0% to 89.2%; M50: ab.mts: 58 of 65 right first call; M144: a rule verdict without a ? is chance in about 3% of rounds at most, was up to 50% | 2026-12-10 prompt audit: says hooks never inject model text, but its hint hooks do (open) |
| 💤 | `game` | Tunes this PC for one named game | a game lags; the fix is spread over driver, power and settings | M123: 0 uses in 30 days; no before/after fps recorded | 2026-12-07 use count of every tool: remove or merge: replaced by a PC-mode script (ask owner) |
| ❔ | `grill` | Rounds of questions on a plan before any code | a guess made before building becomes code to undo · T18 | M92: design-then-build beat direct build 5:0, a hand-off, not the questions; M123: used S3 in 30 days | 2026-12-10 prompt audit: cost figures in the skill body, to move out (open) |
| ✅ | `handoff` | Hands this chat's work to a fresh chat, or takes another over | chats past 500K degrade; 'hand off' typed in 64 chats · C12, M49, M113 | M64: blind-graded at 720-742K: handoff 55-56, compaction 41-42, full 57-60; M113: corrections after handoff 8.9% vs 2.3% after compaction (confounded); M123: most used: S51 + T5 in 30 days | 2026-12-09 compaction vs handoff: more corrections after handoff than compaction, confounded; kept |
| ❔ | `history` | Searches past chats of every account through one local index | decisions sit in 1 GB a day of transcripts across accounts · R019 | CHANGELOG.md: 1.20.57: right chat in top three 8 to 14 of 20 queries (no Mnn); M123: used S5 in 30 days | 2026-11-30 review, guard, docs research: beat a public search tool 14 vs 12 of 20; index gap fixed |
| ❔ | `hold` | Collects dictated bugs until your codeword, then fixes them | a chat acting on the first bug misses the pattern of later ones | [`hold-selftest.mts`](tools/skills/hold/hold-selftest.mts): unit: 120 checks, every verb; M123: used S25 in 30 days | 2026-11-12 red team of one day's work: carry-over never found closed holds; fixed |
| ✅ | `inbox` | One coordinator chat for every chat's questions; night pause | questions get lost and duplicated among 20-30 chats · C10, C11, M63 | M63: on 11-12, 61 of 104 answers went through it; M72: 14.7% of its questions the agent could settle itself | 2026-12-10 prompt audit: renames the chat in Russian against the English-title rule (open) |
| ✅ | `notify` | Phone message when a chat or fleet run finishes | you walk away from long runs; the app's push did not reach you · C11, C38, M59 | M59: the app push failed twice; this channel lands; C38: 2026-12-21: 62 of 110 phone messages in 7 days were unasked finish lines; removed, armed chats only | 2026-11-16 tools audit by real use: was not configured, 93 pushes failed then |
| ❔ | `prune` | Merged branches and stale worktrees into an undoable trash | worktrees pile up; git worktree remove deletes through junctions · M32, C46 | M123: used S22 in 30 days; space saved not measured; M75: its old ask flow: ~32 asks over 17 runs (fixed 1.20.144, not re-measured) | 2026-12-01 whole-repo audit: failed bin move left a broken tree; fixed |
| ❔ | `readme-art` | README pictures drawn from code: light and dark, checked before anyone sees them | READMEs were walls of text; the owner asked for pictures first (2026-12-15) | [`readme-art.mts`](tools/skills/readme-art/readme-art.mts): unit: --selftest covers templates, contrast, text size, overlap, SVG safety, PNG palette | none |
| ✅ | `redteam` | Attacker agents hit a plan or change; a judge keeps proven findings | you asked for a red team by hand in 41 chats · T04 | M112: after a review: +2 of 9 known bugs, ~70% more real findings, $3.40 a run; M123: used S40 in 30 days | 2026-12-09 rules A/B on Opus 5.5: red team after review kept |
| ✅ | `report` | Shows work to a reader who saw none of it: answer or one page | walls of flat text and a new page look in every chat · C32, T14, C50 | M84: blind readers: understanding 5.75 to 7.25, ease 3.75 to 5.5; M78: blind judge: 7.0 vs 4.8 on a real task; M123: used S46 in 30 days | 2026-12-10 prompt audit: names one machine's ffmpeg path in shipped text (open) |
| ✅ | `review` | Bugs in a diff, branch or file, each with the input that breaks it | hand-run review loops never converged; one pass missed bugs · C28, M83, M94 | M94: 7 commits, 9 known bugs: its narrow finder caught 6, 1 false of 38; M112: one pass caught 4.5 of 9 for $1.38 | 2026-12-09 rules A/B on Opus 5.5: --loop finders run without the ledger, not benchmarked (open) |
| ❔ | `say` | Simple English for a vendor call, ticket or email | a vendor call script needed two corrections to be sayable | M123: used S2 in 30 days; quality of the lines not measured | 2026-11-16 tools audit by real use: missed a trigger, call script 1 of 10; fixed |
| ❔ | `scrub` | Masks secrets pasted into this machine's transcripts | a pasted key stays in plain text in transcripts · R142 | M123: used S2 in 30 days; [`scrub.mts`](tools/skills/scrub/scrub.mts): selftest turns each safety guard off and sees it fail | 2026-11-16 tools audit by real use: masked 1,059 secrets in 249 files, recheck 0; keys not revoked |
| ❔ | `ship` | Commits this chat's own files, or commits, merges, pushes, tags; can review and red-team first | chats merged other chats' branches blind · T12, R013 | M112: only its red-team step is measured; M123: used S19 in 30 days | 2026-11-30 review, guard, docs research: CI wait could not run as written; fixed |
| ❔ | `unfinished` | What this project's recent chats left open | you lost track of undone work across chats · T02, T11, M100 | M76: fixture: checks outside state 3/3 vs 0/3; M123: used S17 + T1 in 30 days | 2026-11-30 review, guard, docs research: missed desktop plan steps; fixed, 216 to 71 false open chats |
| ❔ | `unslop` | Strips AI tics from text; also an on/off reply mode | «слишком длинно» was your most repeated correction · T01, R002 | M44: shorter on 8 of 8 prompts, 300.6 to 165.0 words (not blind); M39: your blind pick: older rules made replies longer | 2026-12-07 what chats show the owner: narration is 38% of Russian replies; no rule moves it (open) |
| ❔ | `video` | Short vertical explainer video with voice and captions | you wanted explainer videos made on this machine | M123: used S7 in 30 days; no rating of the videos recorded | 2026-12-07 use count of every tool: keep |
| 🔇 | `walk` | A UI complaint becomes a detector swept over the whole app | UI defects fixed page by page came back elsewhere · T03, T13, M87 | M96: probes: 16 real of 80 findings, 0 of 64 on a signed-in app; M87: 337 routes in 1,716 s | 2026-11-30 UI detector vs walk probes: most probe findings false where looked at (open) |

### Hooks (always on; `fleet-gate` is the fleet plugin's, the rest makarasty-tools')

| | Tool | What it does | Why it exists | Proof | Last audit |
|---|---|---|---|---|---|
| 🔇 | `git-guard` | Refuses git commands that lose uncommitted work | another chat's uncommitted work erased by stash, reset, add -A · C02, R050, M45 | M44: live: stash, checkout -- . refused, edit intact; M122: 1 save of 49 blocks read, 41 noise (173 of 274 were pipes, allowed since 1.20.144); [`git-guard.test.ts`](tools/hooks/git-guard.test.ts): unit | 2026-12-11 complaints vs 30 days: pipe noise removed; not re-measured |
| 🔇 | `delete-guard` | Refuses recursive deletes of the project, .git, home, a drive | Claude Code runs rm -rf .git and rd /s /q on the project · C05, M45 | M46: replay of 331,132 commands: 138 flagged, none a real target; M122: 0 saves of 7 blocks read; [`delete-guard.test.ts`](tools/hooks/delete-guard.test.ts): unit | 2026-12-11 complaints vs 30 days: 0 saves in 7 blocks; no decision |
| 🔇 | `kill-guard` | Refuses killing processes by name or tree | a kill by name took your sandbox and other chats' servers · C03, R032 | M122: 0 saves of 19 blocks read; M91: 4 of 11 refusals false, fixed 1.20.30; [`kill-guard.test.ts`](tools/hooks/kill-guard.test.ts): unit | 2026-12-11 complaints vs 30 days: 0 saves in 19 blocks; no decision |
| ❔ | `system-guard` | Refuses downloaded code run unread and disk-wiping commands | no complaint or measurement; added on the size of the harm | M123: 0 blocks in 30 days; [`system-guard.test.ts`](tools/hooks/system-guard.test.ts): unit | 2026-12-10 harness audit: denial tells unattended callers to ask for '!' (owner decision) |
| ✅ | `budget-guard` | Refuses a second whole-suite run when under 12 GB of RAM is free, or one with no timeout | stacked test runs hung the machine, one for two hours · C04, R009 | M122: 52 of 54 blocks named a live heavy run; M48: live: refused while a run was live, scoped run passed; M145: 471 refusals in 14 days never looked at the RAM; it does since 1.20.214, not re-measured | 2026-12-11 complaints vs 30 days: likely saves, not proven one by one |
| ❔ | `secret-guard` | Refuses writing a live-looking token into a project file | no complaint; a key in a project file is committed and pasted | M48: live: refused a fake token in config.ts, allowed .env; M46: 0 false hits over every tracked file | 2026-12-10 harness audit: denial wording for unattended callers (owner decision) |
| ❔ | `generated-guard` | Refuses editing a compiled .js listed in src/build.sha256 | an edit of this repo's generated .js is lost at the next build | [`generated-guard.test.ts`](tools/hooks/generated-guard.test.ts): unit; M123: 3 blocks in 30 days | 2026-12-07 use count of every tool: keep |
| ❔ | `search-guard` | Refuses a Glob or Grep from a drive root, home or Desktop | such searches walk every node_modules and time out at 20 s · M91 | M123: 10 blocks in 30 days; timeouts after it not counted; [`search-guard.test.ts`](tools/hooks/search-guard.test.ts): unit | 2026-12-07 use count of every tool: keep |
| ❔ | `comment-guard` | Refuses adding a shortcut: or ponytail: comment | a third-party text asks every chat for them; 355 in 35 days · C24, M77 | M123: 3 blocks in 30 days; new comments after it not counted; [`comment-guard.test.ts`](tools/hooks/comment-guard.test.ts): unit | 2026-12-10 harness audit: subagents were not told the ban; fixed |
| ❔ | `pane-guard` | Refuses waiting browser scripts while the pane is hidden | they time out after 45 s; 14 such timeouts in 14 days · M91 | M123: 1 block in 30 days; [`pane-guard.test.ts`](tools/hooks/pane-guard.test.ts): unit | 2026-12-07 use count of every tool: keep, watch |
| ❔ | `path-guard` | Refuses an unquoted Windows drive path with backslashes in a Bash command | Git Bash eats the backslashes (cd C:\Users\x becomes C:Usersx); part of 210 file-not-found failures in 14 days | [`path-guard.test.ts`](tools/hooks/path-guard.test.ts): unit | none |
| ❔ | `root-guard` | Refuses a new folder at a drive root and tells the chat what its command left there, in the home folder or under a mangled name | C:\cases\999739989\info and files named like code lay for weeks (owner, 2026-12-28) · C69 | [`root-guard.test.ts`](tools/hooks/root-guard.test.ts): unit | none |
| ❔ | `object-guard` | Refuses a command that holds [object Object] where its text should be | three checks never started and an agent waited hours for their logs (2026-12-29) · C70 | M145: replay: 43 of 43 broken commands refused, 0 of 28 that hold the word as text; [`object-guard.test.ts`](tools/hooks/object-guard.test.ts): unit | none |
| ❔ | `loop-guard` | After the same failure three times, tells the chat to change approach | agents retry one failing command again and again · R063 | M48: live: note on the third identical failure only; M123: 6 notes in 30 days; loops broken not counted | 2026-12-07 use count of every tool: keep |
| 🔇 | `ask-guard` | Refuses questions that ask a secret, a go-on, or what the chat can settle; hints when an option leaves who acts bare | chats asked «continue?», passwords, commands in dialogs · C06, C07, C08, C09, C22, C55, M72 | M85: 74 of 95 refusals judged wrong; 3 questions lost; M122: 22% of dialogs rewritten for style; style checks hint since 1.20.144 | 2026-12-11 complaints vs 30 days: style refusals turned into hints; not re-measured |
| 🔇 | `push-guard` | Refuses git push without your word; a known repo needs none | three pushes nobody asked for on 11-10 · C13, C45, R018 | M122: 181 refusals, 3 saves; 13 «нет» of ~205 push answers; [`push-guard.test.ts`](tools/hooks/push-guard.test.ts): unit | 2026-12-11 complaints vs 30 days: known repos need no word since 1.20.143; not re-measured |
| ❔ | `push-wave` | Holds commit or push questions while other chats still work | four chats on one repo each asked you to push · C45 · caused by `push-guard` | CHANGELOG.md: 1.20.92: 136 push questions in 74 of 254 chats before it (no Mnn); [`push-wave.test.ts`](tools/hooks/push-wave.test.ts): unit | 2026-12-10 harness audit: denial names its off switch (owner decision) |
| ❔ | `verify-guard` | Sends a 'done' box back once when nothing was checked after an edit | your top complaint: «ты уверен?», 47 of 181 · C01, R001, M73 | M79: replay: fires on 0.27% of turn ends, must-catch case caught; M77: the rule text, not the hook: 6/12 vs 0/12 | 2026-12-09 rules A/B on Opus 5.5: the rule pays on Opus 5.5, 4 of 4 vs 0 of 4 |
| ❔ | `answer-guard` | Sends a final answer back once for unexplained labels or a give-up | finals used chat-only labels and «нет доступа» with nothing tried · C48, R155, M122 | [`answer-guard.test.ts`](tools/hooks/answer-guard.test.ts): unit; added 12-11, no field count yet | 2026-12-11 complaints vs 30 days: built from this audit |
| ❔ | `router` | Runs [exec] subagents on Sonnet and [mech] on Haiku | Opus subagents with a named model cost $7.8K of $9.5K · C15, M39 | M91: only 4 of 2,701 Agent calls named no model, so it rarely decides | 2026-11-02 token spend and model bench: an older routing rule fired 4 of 70, removed |
| ❔ | `reads` | One line: read files with Read, Grep, Glob, not the shell | shell reads are slower (cat 80 ms vs Read 6 ms) · M25 | M111: still 17,562 avoidable shell reads in a week | 2026-12-10 harness audit: measure shell-read share with and without (open) |
| ❔ | `snapshot` | Saves uncommitted files to a hidden ref before risky shell lines | lines no guard can read can overwrite another chat's work · C02, R061 | M75: cost: fires on 34.7% of shell calls, 39-154 ms; M123: 1,680 saves in 10 days; no restore recorded | 2026-12-01 whole-repo audit: temp index files piled up; fixed |
| ❔ | `gates` | Session rule texts, context reminder, phone notify, end-of-turn checks | rules kept only in prose are forgotten when they matter · C12, C16, M49 | M77: lab A/B: some texts pay (verify 6/12 vs 0/12); M100: field: the narration line kept in 1.4-2% of blocks | 2026-12-10 prompt audit: parallel line stated 4 times, no measured effect (open) |
| ✅ | `inbox` | Relays questions and finish reports to the inbox and Telegram | with 20-30 chats, questions pile up unseen · C10, C11, M63 | M63: 61 of 104 answers on one day went through it; [`inbox.test.ts`](tools/hooks/inbox.test.ts): unit | 2026-12-10 harness audit: small reply cap, no count of cut replies (open) |
| ❔ | `skill-router` | A small model names the skill a prompt wants; one hint | with 74 skills, the right one was called on 64% of requests · C26, M80 · caused by `forge` | M80: lab: 89.2% vs 74.8% right first skill; M91: field: 6 of 25 hints followed | 2026-12-10 harness audit: win measured on older models; re-measure (open) |
| ✅ | `detach` | Detaches sessions this chat starts so they stop waking it | each child's turn end woke the starter at 477K, 78% for nothing · C27, M81 | M105: seen live; wakes 244 in 14 days before, 40 in 21 days after | 2026-12-10 harness audit: refusal text tells the model to clear its chat (owner decision) |
| ❔ | `cards` | Names session cards nobody started; start or dismiss them, and keeps the card as the only question | 31 of 81 cards in 14 days were never started; an ask beside a card was answered by the click in 6 of 9 · C40, C58, M106, M134 | [`cards.test.ts`](tools/hooks/cards.test.ts): unit; M134: 17 cards since 12-09: 10 clicked, 1 started by the chat | none |
| 💤 | `modes` | Adds the unslop or antislop mode text while its flag is on | two shell hooks paid a process per chat just to learn it was off · M40 · caused by `unslop` | M123: 0 uses in 30 days, no flag file | 2026-12-07 use count of every tool: dormant by design, keep |
| ❔ | `review-loop` | Points hand-run score-and-fix loops at the review skill's stop rules | 39 reviews of one fix, scores 4-8, never converging · C28, M83 | M83: the loop design closed every class in 3 rounds; M123: 42 notes in 30 days; effect not counted | 2026-12-07 use count of every tool: keep, tie to the review decision |
| ❔ | `pace` | Short notes at plans and waits: start independent steps now | chats worked one step at a time and held finished pieces · T15, R147, M89 · caused by `gates` | M90: plan replay: 6/6 launched 2+ agents vs 0/6; M123: 453 plan notes, ~475 KB of text in 30 days | 2026-12-09 rules A/B on Opus 5.5: parallel rule: 2/6 vs 2/6, no effect (open) |
| ❔ | `read-before-edit` | Reads the file and retries an Edit the harness refused as unread | 138 such refusals in 14 days, 12-21 s each · M91, M93 | [`read-before-edit.test.ts`](tools/hooks/read-before-edit.test.ts): unit on mocks; never seen on a live refusal | 2026-12-10 harness audit: retry on 'modified since read' hides a staleness check (open) |
| ❔ | `routes` | Sends back a turn end that drops a finding, or a brief with no finish line | named defects and skipped items were dropped for days · C23, R012, M76 | M76: 22 of 32 flags were a real dropped finding; M91: brief gate: 84 of 85 refusals false, fixed, not recounted | 2026-12-10 harness audit: kept; measure fire rate on Opus 5.5 (open) |
| ❔ | `leftovers` | Sends the end box back once while shells, worktrees or temp files remain | you asked for clean-up by hand in ~9 chats; 9 GB of stray worktrees · C46, R153, M122 | [`leftovers.test.ts`](tools/hooks/leftovers.test.ts): unit; added 12-11, no field count yet | 2026-12-11 complaints vs 30 days: built from this audit |
| ❔ | `turn-end` | Sends back once an answer that waits on you without asking at its end, or that buries an open question | 12 of 29 such answers in new chats asked nothing · C62, R035, M141 | [`turn-end.test.ts`](tools/hooks/turn-end.test.ts): unit; M141: held-out replay: 40 of 2,317 answers sent back, about 6 wrongly | none |
| ❔ | `stale-links` | Once a day lists dead paths in the texts every chat loads | chats obeyed rules naming files that were gone · C49, R156, M122 | [`stale-links.test.ts`](tools/hooks/stale-links.test.ts): unit; added 12-11, no field count yet | 2026-12-11 complaints vs 30 days: built from this audit |
| ❔ | `fleet-gate` | Fleet-only hooks: stop guard, contract, memory, report length | workers ended turns holding claims and sat dead 169-176 min · C18, M03 | M40: cost: 0.048 s outside a fleet, same as no plugin; [`gate.test.ts`](hooks/gate.test.ts): unit; no count of what it blocked | 2026-12-07 use count of every tool: keep |

### Fleet commands (`/makarasty:<name>`)

| | Tool | What it does | Why it exists | Proof | Last audit |
|---|---|---|---|---|---|
| 💤 | `fleet` | Lists the fleet commands and when to use each | eleven commands, two only you can start | M123: 0 uses in 30 days | 2026-12-07 use count of every tool: keep |
| 💤 | `fleet-analyze` | Where a run's time, tokens and money went, from transcripts | working this out by hand took a dozen ad-hoc scripts · M36, M41 | M57: read 1 of 3 sessions and no subagents ($21.9 vs $449); M123: 0 uses in 30 days | 2026-11-16 tools audit by real use: one-chat runs showed 0 workers; fixed |
| 💤 | `fleet-call` | Facts for a vendor call and a bilingual script to read | an unmeasured number said to a vendor is a blind claim | M123: 0 uses in 30 days; no real call written up | 2026-12-07 use count of every tool: merge into say or remove |
| ✅ | `fleet-collect` | Merges a run's findings into one ranked backlog | findings sit in one file per worker; fixes may be unmerged · M09, M17 | M23: 35 of 35 cited commits found on the branch; M123: used S13 in 30 days | 2026-12-07 use count of every tool: keep |
| ❔ | `fleet-init` | Prepares a project for fleet runs | without origin, login and worker count, workers stall asking · M68 | M123: used S1 in 30 days | 2026-12-07 use count of every tool: keep |
| ❔ | `fleet-login` | Signs in to the app once in an `agent-browser` session and saves the state (`pane` argument: this chat's pane) | browser workers find the app logged out | M123: used S18 in 30 days; success rate not measured | 2026-12-07 use count of every tool: keep |
| ✅ | `fleet-pause` | Stops every worker for real, or lifts the pause | on 10-05 workers kept going long after 'pause' | M41: real night pause: all tasks dead in 3 min, resumed in 40 s; M61: held a depth-2 subagent | 2026-12-07 use count of every tool: keep |
| ✅ | `fleet-plan` | Plans a run, queues tasks, one subagent per task, watches | workers spent 38% of shell calls on paperwork and sat dead · M03, M05, M54 | M65: 6/6 tasks done with proof and review, n=1; M66: survived compaction with two coders in flight, n=1; M123: used S19 in 30 days | 2026-12-10 prompt audit: names one machine's path in shipped text (open) |
| ❔ | `fleet-resume` | Brings a run back after a crash or restart | after a restart 26 workers had no receiver; a dead run read as running · M27, M35 | [`a-queue.test.mts`](scripts/selftest/a-queue.test.mts): unit: the recover script, not the command; M123: used S2 in 30 days | 2026-12-07 use count of every tool: keep |
| ✅ | `fleet-run` | A worker works one brief or the task queue | 235 of 612 worker shell calls were paperwork · M03, M05 | M05: paperwork moved into one call per boundary; M41: real run drained; batching rule weakly obeyed | 2026-12-07 use count of every tool: keep; 3,675 worker spawns show daily use |
| ✅ | `fleet-wait` | Waits for workers with no model turns, then collects | three stalled workers sat 65 min unnoticed · M17, M03 | M41: 8 watch events delivered during a 110-min ask; M54: 20-50 no-action wake lines per run; M123: used S33 in 30 days | 2026-12-07 use count of every tool: keep; check if the built-in Monitor can thin it |

### Agents (`tools-` ones ship with makarasty-tools, the rest with the fleet)

| | Tool | What it does | Why it exists | Proof | Last audit |
|---|---|---|---|---|---|
| ✅ | `fleet-coder` | Does one code task: read, edit, scoped tests | a general-purpose subagent starts at ~79K tokens · M41, M51 | M51: starts at 46K vs 79K; Sonnet high $1.66 vs Opus $7.04 a task; M123: 2,282 spawns in 30 days | 2026-12-10 harness audit: told to use sed -i when Edit refuses; fixed |
| ❔ | `fleet-design-eye` | Design defects of one screen, by geometry first, in its own headless browser | UI shipped without edge states; asked for in 22 messages · T13 | M29: its probe: 9 of 9 planted defects, 0 of 10 look-alikes (fixture); M123: 19 spawns in 30 days | 2026-11-03 prompt audit, handoff replay: broken example fixed |
| ❔ | `fleet-lead` | Runs one fleet slot end to end (leads: on) | a one-chat coordinator grew 9K per spawn to 555-736K · M54, M58 · caused by `fleet-plan` | M65: growth 2.6K vs 8.2K per task, but 1.71x wall clock (bar 1.25x: fail), n=1 | 2026-12-07 use count of every tool: keep, watch |
| ❔ | `fleet-naive-user` | A first-time user on the live pane, no code access | 'check with a dumb agent' typed in 9+ chats · T03 | M123: 11 spawns in 30 days; nothing shows its findings are right | 2026-12-10 prompt audit: duplicate of blind-user with no caller (open) |
| 💤 | `fleet-profiler` | Load and jank timings with spread and machine load, in its own headless browser | timings on a loaded box mislead, and arms from two browsers differ (compare in one) · M38, M14, M129 | M123: 0 spawns in 30 days | 2026-12-07 use count of every tool: park, remove on owner's yes |
| ✅ | `fleet-reviewer` | Reviews one diff read-only, defects with an input | per-task reviews as general-purpose agents started at 77-78K · M41, M51 | M51: 10 real diffs: Opus medium = high, 23 vs 23 findings; M123: 1,393 spawns in 30 days | 2026-12-09 rules A/B on Opus 5.5: checks are 22.7% of subagent output; kept |
| ❔ | `fleet-scenario` | Walks a browser scenario in its own headless browser, returns bounded JSON | a browser walk floods its parent's context · M14, M41 | M41: starts at 40K vs 77-78K; M123: 48 spawns in 30 days; finding quality not measured | 2026-11-03 prompt audit, handoff replay: broken example fixed |
| ❔ | `fleet-triage` | Mechanical merge and rank of a run's findings | hundreds of raw findings with duplicates and torn lines · M09 | M123: 4 spawns in 30 days; its prompt records two miscounts | 2026-12-07 use count of every tool: keep |
| ❔ | `tools-blind-reader` | A first-time user on mockup images only | mockups need a newcomer's read too · T03 | M123: 1 use in 30 days | 2026-12-07 use count of every tool: keep |
| 💤 | `tools-blind-user` | A first-time user on the live pane (tools copy) | blindtest must work without the fleet plugin · T03 · caused by `fleet-naive-user` | M123: 0 spawns in 30 days | 2026-12-10 harness audit: body identical to fleet-naive-user (open) |

### Audits

| Id | Date | What | Source |
|---|---|---|---|
| A-2026-12-15-codex | 2026-12-15 | Codex as second reviewer, red team of its skill | M132 |
| A-2026-12-11-complaints | 2026-12-11 | complaints vs 30 days | M122 |
| A-2026-12-11-rules-run | 2026-12-11 | rules in force | rules.mts: 123 of 123 in force |
| A-2026-12-10-harness | 2026-12-10 | harness audit | ~/.claude/makarasty/findings/audit-2026-12-10/plugin-harness.report.md (local) |
| A-2026-12-10-prompt | 2026-12-10 | prompt audit | ~/.claude/makarasty/findings/audit-2026-12-10/plugin-prompt.report.md (local) |
| A-2026-12-09-unhobbling | 2026-12-09 | rules A/B on Opus 5.5 | M109, M112 |
| A-2026-12-09-shell | 2026-12-09 | agent shell time | M111 |
| A-2026-12-09-compaction | 2026-12-09 | compaction vs handoff | M113 |
| A-2026-12-07-tools | 2026-12-07 | use count of every tool | M123 |
| A-2026-12-07-chat-text | 2026-12-07 | what chats show the owner | M99, M100, M107, M114 |
| A-2026-12-01-repo | 2026-12-01 | whole-repo audit | chat 56d829a1; CHANGELOG 1.20.68 |
| A-2026-11-30-ecosystem | 2026-11-30 | review, guard, docs research | chats 6705b9a2, 229a95ca |
| A-2026-11-30-narrow | 2026-11-30 | narrow vs single-pass review | M94 |
| A-2026-11-30-walk | 2026-11-30 | UI detector vs walk probes | M96, M98 |
| A-2026-11-25-refusals | 2026-11-25 | 14 days of refusals and errors | M91 |
| A-2026-11-25-framing | 2026-11-25 | prompt framing bench | M92 |
| A-2026-11-20-handoff | 2026-11-20 | handoff and 700K audit | M82; chat e18058b5 |
| A-2026-11-18-router | 2026-11-18 | skill triggering, six methods | M80 |
| A-2026-11-17-delete | 2026-11-17 | delete bypasses, snapshot cost | M75 |
| A-2026-11-17-rules-ab | 2026-11-17 | rule A/B and 60-day replay | M77 |
| A-2026-11-16-tools | 2026-11-16 | tools audit by real use | chat 7c3460d3; CHANGELOG 1.19.43-1.19.46 |
| A-2026-11-12-rules | 2026-11-12 | owner rules vs plugin | chat 9ca3358c |
| A-2026-11-12-redteam | 2026-11-12 | red team of one day's work | chat d246212f |
| A-2026-11-03-prompt | 2026-11-03 | prompt audit, handoff replay | chat 48bad87f; CHANGELOG 1.11.0 |
| A-2026-11-02-economy | 2026-11-02 | token spend and model bench | M51 |
<!-- ledger:end -->

"You only" fleet commands (`fleet`, `fleet-call`) carry `disable-model-invocation: true`: they start paid work and wait on your clicks.
`fleet-run` must never get that flag, because the worker's own model invokes it ([`docs/COMMANDS.md`](docs/COMMANDS.md)).

## How a fleet works

**One chat by default.** The coordinator claims a task, spawns one fresh background subagent for it, gets
a three-line reply, spawns a reviewer, and marks the task done. Everything is in the main checkout on its
current branch, and one commit lands at the end. Separate worker chats and worktrees are opt-in
([`docs/ONECHAT.md`](docs/ONECHAT.md), [`docs/CHATS.md`](docs/CHATS.md)).

**Lanes.** Each task declares `needs: pane` (the browser), `verify` (the test suite and typechecker) or
`repo` (files only), and each lane has its own cap. The pane lane is as wide as free memory allows, about 0.6 GB a
browser session [M130] (`fleet.sh width`); only `fleet-naive-user`, on the one desktop pane, runs one at a time,
because only the foreground tab draws [M42]. A run with no pane tasks still has a gate; the evidence changes to a failing
reproduction, a quoted source or a test count ([`docs/LANES.md`](docs/LANES.md)).

**Mission kinds.** Each task has a `kind` that sets how the job splits: `verify` by screen, `fix` by file
cluster, `investigate` by hypothesis, `implement` by seam, `research` by source, and `design`, `critique`,
`call` by screen or source ([`docs/MISSIONS.md`](docs/MISSIONS.md)). Two workers on one
slice cost twice and then agree with each other, which looks like corroboration and is not.

**The pane gate.** For a worker on the desktop pane (`fleet-naive-user`) only: the headless `agent-browser`
sessions of the other browser agents draw 292-302 frames a second whatever is on screen [M129] and need no gate.
A browser pane that is not displayed stops drawing and says nothing: screenshots time
out, `requestAnimationFrame` never fires, virtual lists read empty, yet navigation still reports the right
title. So a worker counts frames for one second before it looks:

```js
new Promise(res => { let f = 0; requestAnimationFrame(function t(){ f++; requestAnimationFrame(t); }); setTimeout(() => res(f), 1000); })
```

Ten or more is live. Under ten, the worker asks you to show the pane and measures again; one that stays
blind writes `.blocked` and no findings, and collection names it ([`docs/BROWSER.md`](docs/BROWSER.md)).

**A session with nothing pending stops.** A worker that ends a turn with no subagent and no background
command running never runs again [M03]. So a worker claims and starts in the same turn, and the watch
reports silence as well as progress ([`docs/PROTOCOL.md`](docs/PROTOCOL.md)).

**The gate between a finding and a fix.** A `fix` task is refused by `finish` unless a reproduction ran
through `fleet-gate.mts prove`, failing before the change and passing after [M09]. A cause several
findings share is ruled on once. An edit that drops a name something outside the repo reads (a route, a
config key) is blocked until a question or a recorded decision names it ([`docs/GATE.md`](docs/GATE.md)).

**Relaunch past the context mark.** A coordinator or worker near 700k tokens (`coordinator_handoff_k`,
`worker_relaunch_k` in `calibration.json`) drains the run and hands its state to a fresh one in one ask
([`docs/RELAUNCH.md`](docs/RELAUNCH.md)).

## Measured vs claimed

Measured: each number has an entry in [`docs/MEASUREMENTS.md`](docs/MEASUREMENTS.md). All come from one
machine and one operator.

| What | Number | Entry |
|---|---|---|
| Panes that opened blind in the first eight-worker run; the gate caught each | 8 of 8 | [M02] |
| Workers that ended a turn after a claim and sat dead | 3 of 6, for 169-176 min each | [M03] |
| Findings refuted once somebody tried to fix them | about 15 of 100 | [M09] |
| Where the tokens go | output 0.3% of tokens moved; 6,421 M cache read over 19,535 turns | [M24] |
| `git worktree remove` with a `node_modules` junction inside | emptied the main checkout's folder 8 of 8 runs | [M32] |
| `fleet.sh next` / `status`, sh against node | 3.4-7.7 s to 0.10-0.62 s / 4.6-6.1 s to 0.13 s | [M37] |
| One tool call, no hook against a node command hook | 0.088 s against 0.199 s median | [M40] |
| One chat's browser tabs | foreground 272-300 fps, background 0-2 | [M42] |
| Guards in a live engine | stash, `checkout -- .`, `--no-verify` refused, edit intact; 0 false blocks of 3 | [M44] |
| Guards replayed over 4.3 months of commands | delete-guard flagged 138 of 331,132, none was a real project, home or `.git` target; 0.013-0.017 ms a check | [M46] |
| Skill routing, right first call | 58 of 65 prompts | [M50] |
| Context per spawn in a one-chat coordinator | about 9 k, against a 3-4 k estimate | [M54] |
| Handoff against `/compact` at real relaunch points | confidently wrong answers: handoff 0, compact up to 2 per case | [M64] |
| Slot leads on a six-task fixture | 2.6K against 8.2K coordinator growth per task, 1.71 x the wall clock, n = 1 | [M65] |
| Design probe on a fixture | 9 of 9 planted defects, 0 of 10 look-alikes | [M29] |

Claimed by design, not measured:

- The memory throttle in `next` and the hooks that refuse heavy runs on a full machine. Their thresholds in
  `calibration.json` were chosen; they never fired in a real run.
- The contract hook (an edit that drops a route or config key). No live worker has been stopped by it.
- The finding-to-fix gate on a real project. It ran on two fixture runs [M65], not on a live backlog.
- The pane broker ([`docs/BROKER.md`](docs/BROKER.md)). Never run live.
- Any fleet on macOS or Linux. Only the self-test runs there.

## Real runs, and what they cost

A selection of real runs, not all of them. They come from two different projects, a large private
TypeScript web app and the public Kotlin plugin [Essentials](https://github.com/makarasty/Essentials), and
cover different scenarios: browser sweeps of a running app, audits, fix runs, refactors and performance
measurement. Each one is written up in [`docs/RUNS.md`](docs/RUNS.md) with how it was set up, what it
produced, what went wrong, and the cost.

| Run | Workers | Wall clock | Result | Worker cost |
|---|---|---|---|---|
| First eight-worker browser sweep | 8 pane | 104 min | 94 findings, 3 blockers; all 8 panes opened blind and the gate caught every one | ~$140 |
| Pull run, 34 tasks | 6 pane | 4 h 57 min | 254 findings; three workers sat dead for about 3 h each | not separable |
| Audit, then fix | 14, then 8 | 132 + 80 min | 246 findings, then 38 fixed and merged, 3 refuted | ~$560 + ~$430 |
| Eighty tasks across three lanes | 13 | 4 h 6 min | 80 tasks; third verify round green at about 37,000 tests | ~$1,600 |
| Read-only sweep, then a fix run | 12, then 4 | ~90 min active, then 3 h 51 min | 1,500 findings, then 175 tasks worked, 93 fixed | ~$740 + ~$1,110 |
| Refactor, then shrink | 9, then 10 | 71 + 107 min | 96 fixed, 32 refuted; then about 27,000 lines removed (−17.6% against a −25% target) | ~$480 + ~$740 |
| Essentials, audit to green | 4-10 per run | ~50 h calendar | 436 findings; 251 tests with 20 failing to 383 with 0, ten green runs of ten | ~$1,400, plus ~$820 planners |

Every number here is approximate and rounded; the point is the order of magnitude. Dollars are API list
prices for the same tokens; the runs themselves were made on a subscription, and the first one above used
about 6% of a weekly maximum allowance. Across 21 runs and 186 sessions the total is at most about
$11,000, and **74% of it is cache reads**. What a run costs is turns multiplied by the context each turn
carries: in one fix run the workers held about 500 k of context per turn and 87% of the money went on
reading it back, while a broad sweep that fanned its reading out to subagents came to about 50 cents a
finding. What a worker says costs almost nothing next to what it reads. The full ledger, with every
measurement a rule cites, is [`MEASUREMENTS.md`](docs/MEASUREMENTS.md).

Every defect those runs exposed in the plugin itself is in [`CHANGELOG.md`](CHANGELOG.md), with the fix.

## What it may delete

A fleet runs unattended, so what it may remove is a closed list:

1. Its own scratch, under `.fleet/<run-id>/`.
2. The worktrees its own workers created under `.claude/worktrees/`, only through `fleet.sh clean`.

There is no `git reset --hard`, `git clean` or `git checkout --` in the plugin, and no recursive delete of
a path it did not create. `fleet.sh clean` is a dry run unless given `--remove`. It touches only worktrees
this run registered, keeps any tree with uncommitted changes or unmerged, unpushed commits, and deletes a
branch only with `git branch -d`. Every deletion passes a path gate: absolute, no `..` or `.` segments, at
least four levels deep, inside `.claude/worktrees/`, never a directory holding the shell's working
directory. It unlinks every junction and symlink inside a worktree first, because `git worktree remove`
follows a junction and deletes its target [M32]. A plain `rm -rf` unlinks a junction and spares the target
[M45]. See [`docs/WORKTREES.md`](docs/WORKTREES.md) and [`docs/SAFETY.md`](docs/SAFETY.md).

The tools that delete ask first: `cleanup` acts only on the numbers you pick and sends personal files to
the Recycle Bin, `prune` moves into a trash you empty yourself, `scrub` is a dry run until `--apply`.

## What the version number covers

Under semver, 1.x will not break:

- **The run directory layout**: `tasks/ready`, `tasks/claimed/<id>/owner`, `tasks/claimed/<id>/proof`,
  `tasks/done`, `ask/`, `answers/`, `pane/`, `decisions.jsonl`, `clusters.jsonl`, the `<chip>.jsonl`,
  `.notes.md`, `.done`, `.blocked`, `.waiting`, `.retiring` and `.retired` files, `PAUSED`,
  `stopped/<chip>`, `want/<chip>`, `replaced/<chip>`, and `.fleet/contract-surface.txt` beside the runs.
  Each run stamps `RUN_FORMAT`; a `fleet.sh` that reads an older format refuses a newer run.
- **`fleet.sh` subcommands and exit codes**: 0 done; 1 refused by the schema gate, a walk from a blind
  pane, or a run not landed; 2 wrong usage or an unreadable run; 3 the lane is drained; 4 the claim is no
  longer yours; 5 from `drained`, not finished; 6 free memory under the floor; 7 from `next`, tasks held by
  `after:` or the verify lane; 8 paused; 9 retired, or the run has landed; 10 the session runs another model
  or effort than `want/<chip>`; 13 draining before a coordinator relaunch. `dispatch` adds 11 (refuted: the
  repro already passes) and 12 (no `owns:` or `repro:`).
- **The four line shapes** a findings file may hold (a finding, `unreached`, `created`, `state_changed`)
  and the fields the gate enforces on each.
- **The markers**: `.done` finished, `.blocked` never saw, `.retired` replaced, `.waiting` stopped on a
  person, `PAUSED` paused, `FINISHED` landed.

Everything else is calibration: prose rules, agent briefs, the numbers in `calibration.json` and in this
README. [`scripts/fleet-selftest.mts`](scripts/fleet-selftest.mts) and [`scripts/selftest/`](scripts/selftest/)
are the contract in executable form.

## Known limits

- **Every number comes from one machine, one operator and a few projects.** Only Windows has run a real
  fleet.
- **The pane states in [M33] were driven by hand, once, on Windows.** macOS and Linux may stop a pane for
  other reasons.
- **The heavy-page figure (2,061 MB) came from a synthetic page of 150,000 DOM nodes** [M34]. Measure your
  own app with `node scripts/fleet-load.mts`, once with it open and once without.
- **The contract surface is a regular expression over text.** It misses a route built by concatenation
  and a config key read through a variable. Edit `.fleet/contract-surface.txt` by hand and commit it.
- **The design probe was checked in one browser on one fixture** [M29]. It cannot see an overlapping
  sibling when it reads contrast; its `offScale` and `ghostBoxes` results are candidates, not findings.
- **`recover` cannot confirm a resume.** It prints the command and you run it. A resumed session has no
  browser pane, so repo-lane workers come back and a pane-lane worker that drives the desktop pane does not.
- **The evals in [`evals/`](evals/) have not been run against this release.** They need Linux or macOS:
  `claude plugin eval` cannot sandbox a shell tool on Windows.
- **The largest cost measured is not this plugin's to fix.** A permission mode that adds 1.5-2 s to every
  gated call cost 16.55 h of a 211 h tool wall [M28]. Only an allowlist or another permission mode removes it.
- **No session-to-session messaging in the normal path.** Session handles change and can reach another
  account's chat; files have addresses, sessions do not. Messaging is used only to revive a stalled worker.

## When something looks broken

**A change to the plugin did not take effect.** From a local checkout: start a new chat or type `/reload-plugins`.
From GitHub the install is a cached copy, and `claude plugin update` can say "already at latest version" while the
source moved. Bump the version, or run
`claude plugin uninstall makarasty@makarasty` and install again.

**`.fleet/` is in a cloud-synced folder or on a network share.** The atomic claim is `mkdir`, which means
nothing once a sync client copies the folder behind you. Keep `.fleet/` on a local disk.

**"bad interpreter" on Windows.** A `.sh` file checked out with CRLF endings. `.gitattributes` pins LF; a
clone made before that needs a fresh checkout.

**Git Bash not found.** Set `CLAUDE_CODE_GIT_BASH_PATH`.

**A path or a word that starts with `/` arrives as `C:/Program Files/Git/...`.** Git Bash rewrites every argument
that starts with a slash before a program sees it, quoted or not, and also inside a `node -e` script.
`fleet.sh` switches that off for its own commands, and the hold, notify, proof and `fleet-gate.mts prove`
scripts undo it for text arguments. Your own scripts need `MSYS_NO_PATHCONV=1` with a Windows-form or relative
script path (with `/c/...` as the script path node then looks for `C:c...`).

**Every `fleet.sh` command exits 2 with "fleet.sh needs Node.js 22.18 or newer".** Node is not on the
shell's `PATH`, or it is older than 22.18 and cannot run TypeScript. The shim refuses rather than guess, because a dead fleet that reads healthy is worse than
a refusal.

**A worker holds a claim and nothing moves.** `sh scripts/fleet.sh sweep <run-dir>` lists quiet claims;
`--release` hands them back. More cases: [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md), "What to do when it
goes wrong".

## Changing the code

The scripts and hooks are TypeScript, and node runs the `.mts` files as they are: there is no build for them.
Only the eight scripts a browser page runs are compiled, each `.ts` to the `.js` beside it: `scripts/design-probe.ts`,
`scripts/visual-probe.ts`, `tools/skills/report/page.ts`, `player.ts`, `ask.ts` and `compare.ts`, and the two in `tools/skills/video/example/`. Edit the `.ts`,
never that `.js` (the `generated` guard refuses it). `src/` holds the compiler, the linter and the tsconfigs.
`npm run check --prefix src` type-checks every tree under the full strict set and runs the typed lint:

```bash
npm install --prefix src
npm run check --prefix src
npm run build --prefix src
node scripts/fleet-manifest.mts check
```

The first line is once. The build is needed only after a browser `.ts` changed: it compiles the eight and rewrites
`src/build.sha256`; commit the `.ts`, the `.js` and that file together. The last line prints `BUILD CURRENT` or `STALE`.
`npm run upgrade --prefix src` moves the compiler, the linter and Node's types to their newest versions and runs the check.

Hook tests (`*.test.ts`) run with `claude plugin test tools` (tools) and `claude plugin test .` (fleet).
The second also picks up `tools/**/*.test.ts` under the wrong hooks module, so read only its `hooks/`
results. Skill scripts have their own self-tests, for example `node tools/hooks/notify-selftest.mts`.

A change reaches users only with a version bump in the plugin's `plugin.json` and a `CHANGELOG.md` entry.

## Documentation

| Page | What is in it |
|---|---|
| [`WALKTHROUGH`](docs/WALKTHROUGH.md) | A first fleet in fifteen minutes, two workers, no browser |
| [`ONECHAT`](docs/ONECHAT.md) | The default run: coordinator plus one subagent per task |
| [`CHATS`](docs/CHATS.md) | Opt-in separate worker chats |
| [`PROTOCOL`](docs/PROTOCOL.md) | Run layout, task and brief format, finding schema, `FLEET.md` |
| [`PULL`](docs/PULL.md) | The queue, claims, heartbeats, budgets, asking the planner |
| [`RELAUNCH`](docs/RELAUNCH.md) | Replacing the coordinator or workers past their context mark |
| [`LANES`](docs/LANES.md) | What a fleet queues for; a run with no browser |
| [`MISSIONS`](docs/MISSIONS.md) | The eight kinds and the axis each splits along |
| [`GATE`](docs/GATE.md) | The stage between a finding and a change |
| [`BROWSER`](docs/BROWSER.md) | `agent-browser` for agents; the pane and its frame gate for first-time-user checks; viewports |
| [`DESIGN`](docs/DESIGN.md) | Critique by geometry, implementing a design |
| [`CALL`](docs/CALL.md) | Vendor-call facts, the page read aloud, the live chat |
| [`SWEEPS`](docs/SWEEPS.md) | Checks that catch a class of defect |
| [`MOCKING`](docs/MOCKING.md) | Reaching states the sandbox data will not produce |
| [`WORKTREES`](docs/WORKTREES.md) | Registration, the junction measurement, the one path that deletes |
| [`SAFETY`](docs/SAFETY.md) | What an unattended fleet may delete, and the path gate |
| [`COMMANDS`](docs/COMMANDS.md) | Who may invoke each command, what `allowed-tools` grants |
| [`MODELS`](docs/MODELS.md) | Which model per stage, pace, the router |
| [`PERF`](docs/PERF.md) | Measuring speed on a loaded machine |
| [`BROKER`](docs/BROKER.md) | The pane as a shared instrument (never run live) |
| [`PORTING`](docs/PORTING.md) | Every assumption about the host, and its substitute |
| [`RUNS`](docs/RUNS.md) | Real runs: setup, results, failures, cost |
| [`MEASUREMENTS`](docs/MEASUREMENTS.md) | The ledger every `[Mnn]` cites |
| [`CHANGELOG`](CHANGELOG.md) | Every version, and every defect a run exposed, with the fix |

## Sibling plugins

Two standalone plugins live in their own repos and install separately; they are not in this marketplace.

- **Kaguya**: a strict second opinion on a decision, in her own chat (local checkout `LiveProjects\Kaguya`,
  <https://github.com/makarasty/Kaguya>, private). The separate stacklight plugin (local checkout `LiveProjects\stacklight`) still leaves her own chat unmarked.
- **Sunup**: a daily morning brief of security holes and updates in local projects (local checkout
  `LiveProjects\sunup`, <https://github.com/makarasty/sunup>).

## License

[MIT](LICENSE)
