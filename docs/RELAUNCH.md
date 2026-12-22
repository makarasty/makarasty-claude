# Relaunch

Compaction in place (background subagents and the watch's Monitor survive a `/compact` [M60]) lost on state and
gave confident wrong answers; the relaunch wins overall [M64]. What the relaunch used to lose, the operator's own
wishes and bans, it now carries in `<run>/operator-words.md`: his messages and answers, verbatim, read from the
coordinators' transcripts (no summary) at call 1 of step 3 and again at call 2.

## One chat

The 700 K mark is reached only where the person has set a 1M compaction window; else Claude Code compacts at about 367 K first.
Only the coordinator crosses it: every subagent starts fresh per task, so there is no
`WORKER CONTEXT` line and no worker to replace. `COORDINATOR CONTEXT` starts a drain (`fleet.sh next` and `dispatch` hand out nothing; let the agents in flight
finish). **At `DRAINED` (nothing in flight, work left) you do not ask**: no agent is stopped, so steps 2 to 4 run at once and the click on the coordinator card is the consent [M56]. **Ask** (step 1) only at `DRAIN TIMED OUT` (a claim open past `drain_cap_min`, 60 minutes [M57]) or when
the drain ran out at the next step: both stop agents. When the operator asks for a relaunch, that is the consent too.

1. Only when agents are still in flight: `PushNotification`, then one `AskUserQuestion` with your number and the options
   "Relaunch now (recommended)" and "Not now", and say that the relaunch stops those agents. On "Not now" run `fleet.sh undrain <run>`.
2. On yes: stop spawning, and start call 1 of step 3 below in the background, **naming no chips**: it
   pauses the run, and the claims stay held for the new coordinator.
3. While it waits for acks: `TaskStop` every subagent still running (after a drain, usually none) and every clock you backgrounded (a clock ends only
   on `FINISHED`, a done marker or `NN.done`/`.blocked`/`.retired`, none of which a relaunch writes, so
   this chat's clocks would wake it and re-spawn claims the new coordinator works), and ack each slot that holds a claim with
   `sh "${CLAUDE_PLUGIN_ROOT}/scripts/fleet.sh" paused <absolute run dir> NN`. When call 1 stops on
   "STATE.md NOT CURRENT", update `STATE.md` yourself, naming the claims whose subagent was stopped
   mid-task, then run call 2. Not a Haiku `[mech]` agent: while the run is paused the hooks hold every
   subagent of yours as `agent-<id>`, that one too.
4. Step 4 below: `TaskStop` your watch, start the one coordinator chip (`mcp__ccd_session__start_session`, hand-over as in step 4 below: `user_asked` or a card, then `detach_session`), stop. The new coordinator takes the
   seat with `resume --take-over` (refused with SEAT TAKEN when another coordinator holds it), detaches itself
   (`detach_session` "self" [M56]; your detach is the backup), re-arms the watch with the slot count, and re-spawns one subagent per
   held claim, as after a crash (`docs/ONECHAT.md`).
5. **At `DRAINED` the card is the whole ask.** Offer it as `own_initiative` (step 4 says why), notify once with
   `/makarasty-tools:notify` (arm plainly: the message goes out when this turn ends; `PushNotification` when the
   skill is absent), and background one shell wait that ends itself:
   `for i in $(seq 180); do [ -e "<run>/coordinator-pending" ] || { echo started; exit 0; }; sleep 10; done; echo NOT-STARTED-30-MIN`.
   On `NOT-STARTED-30-MIN` notify once more, then end the turn; on `started` do nothing more. Never a third notice.

## Opt-in: separate chats

The procedure `fleet-plan` section 8b points at, read when the watch prints `COORDINATOR CONTEXT`, a
`WORKER CONTEXT` for a brief worker, when `fleet.sh retire` refuses a worker on an older plugin, or when the
operator asks for a relaunch. A queue worker on 1.5.14 or later is retired instead (`fleet-wait`). `${CLAUDE_PLUGIN_ROOT}` is the makarasty plugin's
directory.

1. `PushNotification` first, one line, so the ask below is seen from another chat (skip it when the
   tool does not exist).
2. Ask **one** `AskUserQuestion`, in the operator's language, with the numbers in it. Say what you
   propose: pause the run; a fresh coordinator; fresh workers for the chips over the mark, named; the
   other workers keep running after the resume. For example: "Coordinator at 720K, worker 03 at 710K;
   auto-compaction comes at about 967K. Relaunch: pause the run, a fresh coordinator and fresh
   workers 03 and 05, the rest keep running." Options: **"Relaunch now (recommended)"**, **"Only the
   coordinator"**, **"Not now"**. **When only workers are over their mark, add a fourth, "Replace workers
   NN only"** (name them), and recommend that one: the coordinator keeps its seat and context. On "Not
   now" carry on, and ask again only at the next mark.
3. Run `relaunch` **in the background** (`run_in_background`: it waits for acks, minutes at most, and a
   foreground call dies at the shell's two-minute timeout):
   `sh "${CLAUDE_PLUGIN_ROOT}/scripts/fleet.sh" relaunch <absolute run dir> [--wait N] [--keep-coordinator] [NN ...]`
   `NN` are chip numbers exactly as offered (`03`; a bare `3` or anything else is exit 2), `--wait N` the
   minutes to wait for acks (default 5), and `--keep-coordinator` is "Replace workers NN only". On
   "Relaunch now" name the chips over the mark; on "Only the coordinator" name none. **It runs in two
   calls.** Call 1 pauses the run, waits for every worker holding a claim to stop (naming any that never
   does; say so), and hands back the open claims of the named chips: each dirty worktree is committed on its
   own branch as `wip: handed back` (the files are printed), each claim is re-filed as a ready task
   `<id>-r<n>` carrying `handback-of: <id>`, `continued-from-chip: <NN>` and, for a code task whose worker
   was on `fleet/<NN>/<id>`, `continue-from: <that branch>`, and each chip gets `<NN>.retired` (which ends
   its wake loop; the retired worker is refused every call afterwards, resume or not). Then, when
   `STATE.md` is not newer than the pause, it prints "STATE.md NOT CURRENT: ..." (naming the file and why)
   and **exits 1 on purpose**: that is the expected stop, not a failure. Update `STATE.md` (fleet-plan 8b),
   listing the handed-back ids and what replaced them, with the sections "Operator's standing wishes and bans (quote him)",
   "Options he rejected" and "Decisions and why" (his words quoted; `operator-words.md` already holds his messages). Call 2, the same command again, is idempotent, does
   not wait for acks again (`acks: <k> of <n> (not waited again)`) and prints the chips: fresh workers
   numbered after the highest offered, in the same lanes, and one coordinator chip titled
   `fleet <run-id> coordinator`.
4. Do what call 2 prints. `TaskStop` your own watch (two watches share `.watch-seen`, and the old one would
   swallow the events the new coordinator needs), start **every printed chip in one turn** (each its own `start_session`, the coordinator first, `context` "fresh" with the `STATE.md` brief, never "fork": it would carry the 700K over), then tell the
   operator in one line: start the coordinator chip first, then the worker chips; the run stays paused
   until the new coordinator resumes it. Do not resume the run yourself. Who starts the chip [M56]:
   - Where a card is started (here and at a retire), follow the start rule `fleet.sh relaunch` prints: it is built from the live probes and wins over this paragraph, which only explains it. `initiation` `user_asked` works only on a turn the operator's own message began (or a
     `<side-sessions-event>` turn right after one). On a turn a watch event began it is refused, an
     AskUserQuestion answer received inside such a turn included. So try `user_asked` when the operator's own
     message began this turn; otherwise, or when the call is refused, start it as `own_initiative` (a card)
     and PushNotification the operator to start the card titled `fleet <run> coordinator` (and the worker
     cards). Each `own_initiative` `start_session` returns a `task_id`: append `<task_id> <title>` as a line to
     `<run>/cards` at once (hours or a compaction later nothing else remembers it). The fallback when the card is not
     started, which needs no click: end the turn asking the
     operator to reply "запусти" or "start" in chat; their reply is their own turn and `user_asked` works. On that
     reply first check each card did not start already (the operator may have clicked it too) by the run's own
     record, not by title (an earlier relaunch's chats, this one among them, carry the same titles): the
     coordinator card started when `coordinator-pending` is gone from the run dir (if it is still there, look once
     more after a minute: the fresh coordinator may still be reading); a worker card started when
     `fleet.sh contexts <run>` lists its chip. Started: start nothing for it. Not started: `mcp__ccd_session__dismiss_task`
     its `task_id` from `<run>/cards`, then start it with `user_asked`.
   - A started session stays linked: every turn it ends wakes this chat. A 700K old coordinator relayed 10
     such wakes for 7.96M cache-read tokens. So as soon as the fresh coordinator has started (the
     `start_session` result names its session id; for a card, the first note naming it, or
     `mcp__ccd_session_mgmt__list_sessions {linked:true}`), call `mcp__ccd_session_mgmt__detach_session`
     with that id (and the worker chips' ids). Detach also keeps the fresh coordinator from being archived
     together with this chat.
   - If detach is refused (the fresh coordinator shares this session's worktree; a card the operator clicked
     detaches fine [M56]): say your last line (run state is in `STATE.md`, the new coordinator owns the run) and call
     `mcp__ccd_session_mgmt__clear_session` with "self" as your last call. The app keeps waking this chat, and
     an empty chat costs almost nothing per wake. The operator approves that card.
   - Never archive this chat while the fresh coordinator shares its worktree: archiving stops it, cleans up
     the worktree, and archives finished side sessions with it.
   - Worker chats started by a coordinator stay linked on purpose: each turn they end wakes the coordinator
     (with `--keep-coordinator` you stay, so do not detach them).
**With `--keep-coordinator`** the same two calls print only the fresh worker chips, write no
`coordinator-pending`, and **resume the run themselves at the end**: you carry on as coordinator. Start the
chips in one turn, then re-arm the watch (`TaskStop` the old one first) with `n` = every chip ever offered,
retired ones included (`ls <run>/offered | wc -l`), since the fresh chips raise the count.
A worker has `pause_grace_seconds` (30), counted from its first call after the pause, to finish its step,
then commits, stops its subagents and background shells and acknowledges; `status` shows a holder as "no
ack yet" and, from 150 seconds after the pause (`pause_still_working_seconds`), as "still working", and
you can message it by title.
The new coordinator's chip prompt tells it to read `STATE.md` AND `operator-words.md` in full (a wish or ban there outranks `STATE.md`) and sections 3b and 8b of fleet-plan and this file (without
re-running the interview or offering any chip `STATE.md` does not list as pending), run
`fleet.sh resume <abs run> --take-over` (**only `--take-over` takes the coordinator seat**; a plain
`resume`, from the operator's chat for instance, never does), and arm `/makarasty:fleet-wait <run-id> <n>`
with the `n` in the chip prompt, which counts retired chips too, not the workers still active. The workers
you did not replace wake on the resume and carry on with the context they have.
