---
description: "Pauses a fleet run so every worker really stops, or lifts the pause. pause the fleet, stop the workers, unpause / поставь флит на паузу, останови воркеров, сними с паузы. Not all chats at night (inbox)."
argument-hint: <run-id> [off] [reason]
allowed-tools: Bash, Read, Glob, Grep, TaskStop, mcp__ccd_session_mgmt__list_sessions, mcp__ccd_session_mgmt__send_message
---

## One chat, the default

Run the Pause below as written; the coordinator is never blocked. Then stop spawning: claim nothing and
start no `Agent`. The hooks hold each subagent of the coordinator as chip `agent-<agent_id>`, 30 s
(`pause_grace_seconds`) from the pause. `TaskStop` every subagent not back by then and every clock you backgrounded (a clock ends only on
`FINISHED`, a done marker or `NN.done`/`.blocked`/`.retired`, and a pause writes none, so after the resume a
fresh clock would run beside the old one and stop a healthy agent), and ack its slot with
`sh "$f" paused "$r" NN` so `status` and a relaunch count it stopped. Their partial edits stay in the
tree. On resume, re-spawn one subagent per held claim, told the edits in its `owns:` are its predecessor's
to continue (`docs/ONECHAT.md`, "Pause, crash, relaunch"). No `send_message`: there are no worker chats.
The rest of this file holds for both modes; its status messages by title are for opt-in separate chats.

## How the pause holds a worker

A pause that is only a sentence to the workers does not stop them: on 2026-10-05 the coordinator said
"pause", and the workers went on "wrapping up" for a long time. This command makes the pause a file the
hooks enforce. While `<run>/PAUSED` exists, a worker's edit, browser action or shell command is refused,
except `fleet.sh`, `git` and a wake loop, so it commits what it has, stops its subagents and background
tasks, acknowledges, and waits.

It is not an instant wall. A worker's grace, `pause_grace_seconds` (30 as shipped, in `calibration.json`),
starts at its first call after the pause, not at the pause: a worker inside one long call still gets it. That
first call is refused once, with a notice that says what to do, how many seconds are left and that the call
did not run (repeat it if it is part of finishing). Calls pass for the rest of the grace. A worker that never
calls again is held anyway from the pause plus four times the grace (120 s); that ceiling is only for a
worker that never calls. A subagent whose parent has not called yet (the normal case: the parent is blocked
inside `Agent`) gets 30 s counted from the pause. After the grace the hard rule applies
until resume: a subagent's own tool calls are refused too, a new subagent (`Agent`, `Task`) is refused from
the first call, and so are `Skill` and `NotebookEdit`; `Monitor` is gated like `Bash`. The browser tools
gated are the Claude Browser pane and Claude in Chrome only; `agent-browser` runs through Bash, so a pause
holds it like any shell command, except `agent-browser-local --session <name> close`, which stays allowed so a
paused or retired worker can give its memory back [M129]; other browser MCPs (Playwright, chrome-devtools,
puppeteer, computer-use) and every other MCP tool are not gated. The shell check is a drift guard for a
cooperative worker, not a sandbox: it is an allow-list of `fleet.sh`, `git` and a wake loop, and it refuses
what could run something else. That is `$(...)`, backticks, a lone `&`, an unquoted `>` (but not `2>&1`,
`>/dev/null`, `2>/dev/null`, `2>$null`), a `(` or `@(` that does not start a segment (PowerShell `(npm t)`),
a quote or backslash inside the first three words of a `git` command (`git "-c" ...`), `git -c`,
`--exec-path`, `--ext-diff`, `rebase -x`, `bisect run`, `submodule foreach`, `filter-branch`, `config`,
`difftool`, `--upload-pack`, `grep -O`, and the variables `PAGER`, `EDITOR`, `VISUAL`, `GIT_EDITOR`, `HOME`
and `XDG_*` set in front of a command.

`$ARGUMENTS` is `<run-id>`, then optionally `off`, then an optional reason. `off` lifts the pause. The run
is `.fleet/<run-id>`, in the main checkout when the cwd is a worktree.

```bash
f="${CLAUDE_PLUGIN_ROOT}/scripts/fleet.sh"
r=<absolute path of .fleet/<run-id>>
```

## Pause

```bash
printf '%s\n' "<reason>" | sh "$f" pause "$r" -
```

(`sh "$f" pause "$r" "<reason>"` does the same; with no reason, leave out the last argument. The reason is
read from stdin only when that argument is a lone `-`: piped without it, the reason is silently dropped.) It writes `$r/PAUSED` and a marker under
`${CLAUDE_CONFIG_DIR:-$HOME/.claude}/makarasty/paused/` that the hooks read, then prints how many workers
hold claims and the line to watch for. The coordinator itself is never blocked: its own tools keep working.

Then check that they stopped, and report in plain words, in the person's language:

```bash
sh "$f" status "$r" | grep -A12 '^== PAUSED'
```

The line reads `== PAUSED since <time>: <k> of <n> workers holding claims have stopped` and lists the
workers that have not. A holder that has not acknowledged reads "no ack yet"; 150 seconds
after `PAUSED` (`pause_still_working_seconds`) it reads "still working", and the watch says so too. Workers
legitimately sleep 90 to 120 seconds, so an earlier word would send you after the wrong ones. In one chat
(subagent workers) repeat the check about every 20 seconds, for at most 3 minutes, until `k` equals `n`. With
separate worker chats do not poll by model turns (`SendMessage`'s `notify_when_idle` is refused for desktop
sessions, measured 2026-11-11). Message each worker (text below), then wait for the acks with one background
shell loop (Bash `run_in_background`): it ends when every holder has its `$r/stopped/NN` or after 3 minutes,
and prints who has not acked:

```bash
n=0; until ! sh "$f" status "$r" | grep -q '^  worker .*: \(no ack yet\|still working\)' || [ $n -ge 9 ]; do sleep 20; n=$((n+1)); done; sh "$f" status "$r" | grep -A12 '^== PAUSED'
```

Each worker commits its work in progress on its task branch, stops its
subagents and background tasks, runs `fleet.sh paused <run> <chip>` (which writes `$r/stopped/<chip>`) and
waits. Say how many stopped. Find the chats with `mcp__ccd_session_mgmt__list_sessions` unfiltered, raising `limit` until its oldest row predates the run's start (after a relaunch the old coordinator started the workers and `{linked:true}` lists only sessions this chat started), matching titles
`fleet <run-id> NN` and send each one `mcp__ccd_session_mgmt__send_message`
("the run is paused: finish the step, commit, run fleet.sh paused, wait"), before the loop above; for each
worker still working after 3 minutes, name it by number. A worker inside one long tool
call stops at its next one.

While paused, `next` hands out nothing and exits 8, `drained` writes no `.done`, the abort clocks stand
still, and `sweep` reclaims nothing: heartbeats stop during a pause on purpose.

## Resume

```bash
sh "$f" resume "$r"
```

It removes `$r/PAUSED` and the global marker. Each worker's wake loop prints `resumed` and the worker goes
back to the claim it holds (it calls `next` only if it holds none). Say so in one line. If a watch is armed,
it prints `RESUMED` once. A worker a relaunch retired stays held: its first call after the resume is refused
with "you were retired: end this turn with one line, commit nothing, start nothing". A retired chat is not
reused; the hold ends only when the run lands (`FINISHED`, or the run directory is gone).

A plain `resume` never takes the coordinator seat, so lifting a relaunch's pause from this chat does not make
it the coordinator. Only `resume "$r" --take-over`, which ends the new coordinator's chip prompt, does.

This is not `/makarasty:fleet-resume`, which brings a run back after the machine died. Use that one when the
chats are gone.

## When a pause is part of a relaunch

A coordinator relaunch (`fleet.sh relaunch`, `fleet-plan` section 8b) pauses the run itself. It resumes it
only with `--keep-coordinator`; otherwise the new coordinator does, with `--take-over`. Run this command for
a plain pause the operator asked for, and for lifting the pause a relaunch left when nobody else has.
