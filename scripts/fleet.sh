#!/bin/sh
# fleet.sh - the protocol bookkeeping of a pull mode run, one call per boundary.
#
# Measured 2026-08-27 over a six worker run: 235 of 612 worker shell calls, 38 percent, were protocol
# paperwork done by hand - walk ready, mkdir the claim, write owner, read the task, append a finding,
# touch the done marker. Every one of them is a model round trip. This collapses them to one call each,
# and validates the finding schema on the way in, which is the only place a contract can be enforced
# rather than requested.
#
# Usage, from anywhere:
#   fleet.sh next    <run-dir> <chip> [lane]       claim the first free task in that lane, print it. exit 3 =
#                                                  drained, nothing left and nothing waiting. exit 7 = waiting:
#                                                  tasks exist but an `after:`, a held verify lane or `operator:` holds them.
#                                                  exit 8 = the run is paused. exit 9 = this chip was retired.
#                                                  exit 6 = the machine is short of memory: wait as it prints.
#                                                  exit 10 = a model switch is pending: run whoami
#                                                  exit 13 = DRAINING before a relaunch: hold nothing new, wait as it prints
#                                                  exit 2 = HOLDING, this chip holds a claim already (a pane
#                                                  chip may hold one pane and one repo task); BUSY, another
#                                                  next of this chip is claiming; or a lane it does not know
#   fleet.sh dispatch <run-dir> <chip> [lane]      coordinator: next plus everything before the spawn: before.diff, the
#                                                  failing `prove ... before` of a fix, deadline, prompt.md, review.md; prints
#                                                  DISPATCHED/AGENT/PROMPT lines. Next's exit codes; 12 = no owns:/repro:
#                                                  (fix the task file, run it again), 11 = refuted: repro passes already
#   fleet.sh rearm   <run-dir> <chip> <task-id>    rewrite the claim's deadline to now + budget x multiplier: REARMED <id> <epoch>.
#                                                  exit 1 = the chip does not hold it. Run it when a hung subagent is re-spawned
#   fleet.sh coded   <run-dir> <chip> <task-id>    the coder is done: an `after:` task (not verify/pane) may start
#   fleet.sh beat    <run-dir> <chip> <task-id>    refresh heartbeat. exit 4 = claim lost, take another
#   fleet.sh clock   <run-dir> <chip> <task-id> [budget-min]   print the self-disarming abort clock to background
#   fleet.sh finish  <run-dir> <chip> <task-id> [branch]   mark the task done; its clock then exits on its own.
#                                                  A branch is written into the marker as `branch <name>`
#   fleet.sh find    <run-dir> <chip>              read one JSON finding on stdin, validate, append
#   fleet.sh ask     <run-dir> <chip>              worker: read a question on stdin, file it, print the path
#   fleet.sh answer  <run-dir> <id> [id...]        planner: one answer on stdin, filed under every id it settles
#   fleet.sh ask-operator <run-dir> <id> <recommended...>  coordinator: a reversible question for the operator, on stdin, with
#                                                  your recommended answer; it defaults at ask_default_min (10) and the watch
#                                                  prints ASK DEFAULTED <id>. Never blocks you [M59]
#   fleet.sh answer-operator <run-dir> <id> <text...>  the operator's answer to one of those, before or after the deadline
#   fleet.sh req-add <run-dir> <subject> [must|nice] [supersedes Rn]  coordinator: append one operator message on a mockup subject,
#                                                  verbatim from stdin, as the next Rn in reports/<subject>.req.md
#   fleet.sh broadcast <run-dir>                   planner: append something every worker reads at its next boundary
#   fleet.sh file    <run-dir> <task-id> [path|-]  planner: file one task (stdin by default), checked: UTF-8,
#                                                  frontmatter, lane, task-id, no duplicate id. FILED or REFUSED
#   fleet.sh stranded <run-dir> [branch]           done tasks whose branch has commits integration lacks
#   fleet.sh cleared <run-dir> <task-id>           planner: the operator did a task's `operator:` part; next hands it out
#   fleet.sh procs   <run-dir> [--kill]            orphaned test runs and typechecks, and shells ended chat
#                                                  processes left; --kill ends those, never a tree serving something
#   fleet.sh wait-watch <run-id> <n> [quiet]       the coordinator's watch loop (commands/fleet-wait.md): prints one line per event until the run
#                                                  completes or lands. Run it with Monitor. Takes the run id, not a run dir
#   fleet.sh drained <run-dir> <chip> [lane]       queue empty: write <chip>.done. exit 5 = queue still open,
#                                                  or a ready task in that lane nobody holds yet. exit 2 =
#                                                  HOLDING, this chip still holds a claim. 8 paused, 9 retired
#   fleet.sh chips   <run-dir> <NN>[-<NN>] [lane] [--model <id> [--effort <level>]]
#                                                  coordinator: the exact start_session title, background and prompt per worker,
#                                                  and the model and effort each should run on (want/<NN>)
#   fleet.sh chips   <run-dir> <NN>[-<NN>] <lane> --agents
#                                                  one chat: register subagent slots (SLOT NN lane <lane>), no chip,
#                                                  no want/; the coordinator runs next/finish for each slot
#   fleet.sh status  <run-dir>                     planner view: claims, ages, markers, questions, lane gaps,
#                                                  workers and their models, budgets, coordinator context
#   fleet.sh whoami  <run-dir> <chip> <model> [effort]  worker: record the model, effort and plugin version it
#                                                  runs on. exit 10 = not what want/<chip> says: end the turn
#   fleet.sh ctx     <run-dir>                     one line per session whose context crosses its mark: the
#                                                  coordinator (coordinator_handoff_k) or a worker (worker_relaunch_k)
#   fleet.sh undrain <run-dir>                     the operator said no to the relaunch: end the drain (never rm .draining);
#                                                  ctx drains again at the next step
#   fleet.sh contexts <run-dir>                    every session the run knows: context in K, claim held, OVER
#   fleet.sh pause   <run-dir> [reason|-]          stop the run: next hands out nothing, hooks hold the workers.
#                                                  `-` reads the reason from stdin
#   fleet.sh resume  <run-dir> [--take-over]       lift the pause. Only --take-over (the new coordinator's chip
#                                                  prompt) takes the coordinator seat after a relaunch
#   fleet.sh paused  <run-dir> <chip>              worker ack: committed and stopped; prints the wake loop
#   fleet.sh retire  <run-dir> <chip>              coordinator: a queue worker past its context mark leaves at its
#                                                  next claim, its tree committed; prints the chip for its lane
#   fleet.sh handback <run-dir> <chip>             commit the chip's unsaved work, release its open claims, re-file
#                                                  each as <id>-r<n> (`continue-from:` its branch), write <chip>.retired
#   fleet.sh relaunch <run-dir> [--wait N] [--keep-coordinator] [NN...]  pause, wait for acks, hand the named
#                                                  chips' work back; run it again once STATE.md is current and it
#                                                  prints the chips. Run it in the background: it can wait minutes
#   fleet.sh sweep   <run-dir> [--release]         claims and pane walks nobody is advancing; --release
#                                                  moves the claim, its task and anything whose `after:`
#                                                  named it aside, for the planner to re-file under new ids
#   fleet.sh recover <run-dir> [--release]         cold start after a crash: which chips reopen with
#                                                  `claude -r`, which must be respawned, what is unheld
#   fleet.sh width   <run-dir>                     how many repo workers this queue and this machine want
#   fleet.sh pane-ask   <run-dir> <chip>           file a browser walk for a pane host to run, on stdin
#   fleet.sh pane-next  <run-dir> <host>           claim the oldest pending walk. exit 3 = none pending,
#                                                  8 = the run is paused, 9 = this host retired or the run landed,
#                                                  2 = this host is retiring
#   fleet.sh pane-serve <run-dir> <host> <id>      answer one walk with JSON on stdin, gate reading included;
#                                                  with --release, give it back to pending unanswered
#   fleet.sh pane-status <run-dir>                 backlog depth, oldest wait, median lease
#   fleet.sh summary <run-dir> [chip]              the end banner: counts from disk, plus one JSON line
#   fleet.sh worktree <run-dir> <chip> [path]      a worktree worker registers its tree (default cwd);
#                                                  `--create [base]` makes one first, base defaulting to the
#                                                  main checkout's current branch
#   fleet.sh unlink  <worktree-path>               unlink every junction/symlink in it, targets untouched
#   fleet.sh clean   <run-dir> [--remove]          remove THIS run's worktrees safely; dry run without --remove
#   fleet.sh landed  <run-dir> <expected-chips>    is the run genuinely finished? exit 0 yes, 1 no
#   fleet.sh merge   <run-dir>                     findings -> backlog.jsonl, reconciled or refused
#   fleet.sh render  <run-dir>                     backlog.jsonl -> backlog.md and skipped.md
#   fleet.sh fixqueue <run-dir>                    backlog.jsonl -> a queue a second fleet can claim
#
# The run directory carries a RUN_FORMAT file naming the layout's major version. A newer format is
# refused rather than misread.
#
# The commands run in fleet.mts beside this file, TypeScript that node runs as it is (type stripping, Node
# 22.18 or newer). This was 3,000 lines of POSIX sh until 2026-10-09, and on Git Bash a fork
# costs about 25 ms: `next` on a 62-task queue took 3-8 s and `status` 5-12 s, against 0.1-0.6 s and 0.13 s
# in node [M37]. This file stays the one stable entry every command, skill and worker calls, in plain sh.

case $0 in */*|*\\*) _here=${0%[/\\]*} ;; *) _here=. ;; esac
command -v node >/dev/null 2>&1 || {
  echo "fleet.sh needs Node.js 22.18 or newer (https://nodejs.org): its commands run in $_here/fleet.mts." >&2
  exit 2
}
# A node that cannot strip types would fail on fleet.mts with "Unknown file extension"; this preload says why
# instead, for 1-6 ms a call [M97].
_need='data:text/javascript,if(!process.features.typescript){process.stderr.write(`fleet.sh needs Node.js 22.18 or newer, with type stripping on (this is ${process.version}): https://nodejs.org\n`);process.exit(2)}'
# node.exe under a Git Bash terminal sees a pipe where the shell sees a terminal; `file` asks which it is.
FLEET_STDIN_TTY=; if [ -t 0 ]; then FLEET_STDIN_TTY=1; fi; export FLEET_STDIN_TTY
# Git Bash rewrites any argument that looks like a POSIX path for a native program, so a pause reason or a
# note that starts with `/` reached node as `C:/Program Files/Git/...`. Off for this one exec; fleet.mts
# converts the arguments that are paths itself and puts the old setting back for what it runs.
FLEET_ARG_CONV_PREV=${MSYS2_ARG_CONV_EXCL-__unset__}; MSYS2_ARG_CONV_EXCL='*'; export FLEET_ARG_CONV_PREV MSYS2_ARG_CONV_EXCL
# The one path node itself has to open, in its own spelling: `pwd -W` where the shell is MSYS (whatever
# started it), plain `pwd` elsewhere, where a POSIX path is already node's.
case $_here in /*) _here=$(cd "$_here" && { pwd -W 2>/dev/null || pwd; }) ;; esac
# Stripping the types again on every start cost `status` 39 -> 97 ms (230 on a loaded box); node's compile cache keeps it at 44 [M97].
# Absolute, as fleet.mts starts children in other folders; Git Bash hands node a /c/... $PWD as C:/... .
case $_here in /*|[A-Za-z]:*) _cache=$_here ;; *) _cache=$PWD/$_here ;; esac
NODE_COMPILE_CACHE=${NODE_COMPILE_CACHE:-$_cache/../.cache/node-compile}; export NODE_COMPILE_CACHE
# A copy away from scripts/ has no fleet.mts to run: say so, rather than with a node stack trace.
[ -f "$_here/fleet.mts" ] || { echo "fleet.sh: no fleet.mts beside it in $_here: run the fleet.sh in the plugin's scripts/ folder" >&2; exit 2; }
# `file <run> <id> /dev/stdin` or `<(...)`: the shell can open those, node.exe cannot, so the shell does.
case "${1:-}:${4:-}" in file:/dev/*)
  _src=$4; set -- "$1" "$2" "$3" -; FLEET_STDIN_TTY=; export FLEET_STDIN_TTY
  exec node --import "$_need" "$_here/fleet.mts" "$0" "$@" < "$_src" ;;
esac
exec node --import "$_need" "$_here/fleet.mts" "$0" "$@"
