# The measurement ledger

Every rule in this plugin came from a run that went wrong in a specific, counted way. The rules carry the
**number**; this file carries the **story** — what was run, what was counted, how, and which rule it
produced.

Read it when you disagree with a rule, when you are about to remove one, or when you want to know whether
a number still describes the world. Do not read it to work a task; the rules can be followed without it.

**Format.** Each entry has an id (`M01`), the date and run, the numbers, the method, the rule it produced,
and a status. `current` means the last measurement still supports it. `superseded by Mnn` means a later
run measured the same thing differently, and both are kept, because a number that was replaced is the only
way to tell a fact from a habit.

Rules cite entries as `[M07]`. `node scripts/fleet-selftest.mjs` fails when a citation names an entry that does
not exist here, and when an entry is cited nowhere and is not marked `uncited: deliberate`.

---

## M01 — A pane that is not displayed reports fiction
**2026-08-24 to 2026-08-26**, three sessions and one worker, Claude Code's in-app Browser pane on Windows.
A pane that is not displayed on screen stops compositing while still navigating, still loading, and still
returning plausible DOM. Screenshots time out at 5 s, `requestAnimationFrame` never fires, transitions
freeze at their start value, virtualised rows read as empty, and one in-page axios POST sat to its 180 s
timeout while `curl` answered the same endpoint in 4 s. Page text length was identical (157 characters)
live and blind; `preview_start` returned `navOk: true` with the correct title on a pane compositing zero
frames.
**Rule:** the frame gate, and only the frame count separates live from blind.
**Status:** current.

## M02 — Eight of eight panes opened blind, and the gate caught every one
**2026-08-26**, first eight-worker run. All eight panes opened blind: `preview_start` returned `navOk: true`
with the right title and the frame gate read 0 frames per second in every session. Every worker stopped,
asked for its pane to be displayed (754 s of waiting in total), read 263 to 1,077 frames per second, and
only then measured. Without the gate all eight would have filed findings from a pane that was not drawing.
*Corrected 2026-10-04: this entry used to say the run produced 94 findings nobody could have observed. The
run's own analysis shows the 94 were taken after a live reading.*
**Rule:** gate before the first visual step and again before each later batch; a worker that stays blind
writes `.blocked` and no findings.
**Status:** current. Two later runs, 22 workers, zero blind after the gate landed.

## M03 — A session with nothing pending never runs again
**2026-08-27**, run `2026-08-27-create`, six workers. Three ended a turn immediately after claiming their
next task and sat dead for **169, 171 and 176 minutes**, each holding a claim, each having written a
confident summary of what it was about to do. A cross-session status check revived all three within
seconds.
**Rule:** claim and begin in the same turn; never end a turn with nothing pending; the planner's watch
reports silence as well as progress.
**Status:** current.

## M04 — The abort clock nobody stopped
**2026-08-31**, two runs, 22 workers. **87 clocks armed, 0 stopped.** Sessions stayed alive **1,090
minutes** past their own completion markers and burned **282 model turns** answering wakes with nothing to
do; one worker was still being woken 74 minutes after it finished. Counted from the workers' transcripts
against their `.done` marker times.
**Rule:** a clock watches the disk that closes its obligation and exits by itself. Asking the worker to
stop it was tried first and obeyed zero times out of 87.
**Status:** current.

## M05 — Protocol paperwork was 38 percent of the shell calls
**2026-08-27**, six-worker run: **235 of 612 worker shell calls** were bookkeeping — 49 claims, 52 owner
writes, 44 reads of `ready/`, 56 finding appends, 16 heartbeats, 13 done markers. Every one was a model
round trip that produced no observation.
**Rule:** one call per boundary, in `fleet.sh`.
**Status:** current.

## M06 — A missing argument took the helper down with it
**2026-08-31**, 14-worker run. `fleet.sh next` could not filter by lane, so three workers claimed browser
tasks they could not do. The planner's workaround was a paragraph pasted into 9 of 14 chip prompts telling
workers to walk `tasks/ready/` by hand, which produced **73 hand-rolled claims beside 113 helper ones**.
**Rule:** `next` takes the lane. A gate is a package deal: when the helper lacks something workers need,
they abandon the helper and every gate inside it.
**Status:** current.

## M07 — The claim and its owner file must be one command
**2026-08-27**: a worker won `task-12`'s `mkdir` as the last action of a turn with the `owner` write queued
next. The turn boundary landed between them and the claim sat ownerless for **twelve minutes**, which from
outside is indistinguishable from a worker that claimed and walked away — so the planner reclaimed a live
worker's task.
**Rule:** claim and `owner` in one command; an ownerless claim has a floor of one budget before reclaim.
**Status:** current.

## M08 — Heartbeats are optional in practice
**2026-08-27**: the one-term dead-claim test (heartbeat equals claim time) produced **five false positives
against one chip** — `task-18`, `-24`, `-27`, `-31`, `-33`, every one with a done marker, 95 KB of findings
and a clean `.done`. That worker completed all five and never rewrote a heartbeat.
**Rule:** the three-term test — stale heartbeat **and** no done marker **and** more than one budget passed.
Treat a missing heartbeat as no evidence rather than evidence of death.
**Status:** current.

## M09 — Fifteen findings in a hundred are refuted when somebody tries to fix them
**2026-08-26**, a fix mission working 100 findings refuted roughly 15. The refuted ones carried evidence
that looked exactly like the evidence on the true ones: a real symptom with an invented mechanism.
**Rule:** `observed` and `mechanism` are separate claims, and `mechanism_status` says how far you got.
**Status:** current.

## M10 — A shared account makes a setting a fleet-wide write
**2026-08-27**: the visible-column selection, the dashboard card set and the general settings
group are stored per account, so one worker's save changed what five others were looking at. An active
role changed mid-run and the rest of that run's lists returned 403 with badges reading 0 — indistinguishable
from a defect until somebody named the window.
**Rule:** `state_changed` lines, written the moment you notice, with an `ask/` beside them.
**Status:** current.

## M11 — One chip, one run
**2026-08-27**: six sessions titled for a visual run worked a second unrelated queue for five hours under
those titles. The planner had to identify them by what they had recently written, and every turn of the
second run paid for the first run's context again.
**Rule:** a worker session works one run and then stops.
**Status:** current.

## M12 — Two shell shapes hit almost every worker
**2026-08-26**, eight-worker run, 47 errors. A heredoc piped into an interpreter that waits on stdin hung
seven workers of eight; a `cd` in one call not persisting to the next hit six of eight.
**Rule:** write files with the harness's write tool, keep `cd` and the work in one call, use absolute paths.
**Status:** current.

## M13 — Delegation economics
**2026-08-24**: a Haiku subagent driving three tool calls spent **45,775 tokens**, nearly all of it startup
— system prompt and tool schemas before it does anything.
**2026-08-26**: executor return ratio 0.96–2.04 percent across a run, stable, while the denominator varied
tenfold (30 calls / 4.0 M cached against 194 calls / 55.6 M).
**Rule:** three subagents is the default fan-out width and a fanned-out part must be worth a slice of work,
not one lookup. What a run costs is decided by how much the executor looked at, never by how much it said.
**Status:** current.

## M14 — A worker waiting on its own subagents
**2026-08-26**: the worker holding a task that needed three sequential browser spawns spent **74 percent**
of its life queued behind them, because browser subagents drive the parent session's single pane.
**Rule:** one browser spawn per brief; claim one repo task during the wait.
**Status:** current.

## M15 — The pane lane is mostly idle
**2026-08-31**, two runs. Seven panes carried **104 minutes** of actual browser driving across a 153-minute
run — no pane busy for 38 percent of it, peak three at once, one pane held 61 minutes and driven zero. The
fix run after it opened two panes and drove them for three minutes. Reconstructed from the workers'
transcripts: every browser tool call and every delegated scenario, overlapping intervals merged.
**Rule:** the pane lane starts at two; the display's five is a ceiling, not a target.
**Status:** current.

## M16 — Task throughput is not one number
**2026-08-27**: the median task took 23 minutes, roughly 20 of them one delegated browser scenario, which
put a pane worker at about **2.6 tasks an hour**.
**2026-08-31**: two repo-heavy runs measured **2.87** and **4.25** tasks an hour per worker, from
done-marker timestamps across the span between the first and the last.
**Rule:** size the repo lane from the ready queue, not from a browser constant.
**Status:** current. The 2.6 figure describes a browser-heavy pane worker and nothing else; for repo work
the two 2026-08-31 numbers in this entry are the current ones.

## M17 — A watch that reports only good news
**2026-08-27**: three of six workers stalled at the same minute, no file changed for nearly three hours,
the watch stayed silent because silence was all it had to say, and the planner slept **65 minutes** until
the operator typed "I think the chat has hung". In the same run a watch left armed after its run finished
ran for **five hours and forty two minutes**.
**Rule:** the quiet timer, the stall report naming every outstanding claim, and `fleet-collect` stopping
the watch as its last act.
**Status:** current.

## M18 — Notifications that cost a turn each
**2026-08-27**: of 62 notifications one planner received, **13 were claims it took no action on**, each
costing a full model turn to read and dismiss.
**Rule:** a claim is tracked in `seen` and named in the stall report, but does not wake the planner.
**Status:** current.

## M19 — An answer filed under a name nobody looks up
**2026-08-31**: a planner answered four questions in one file named after none of them
(`answers/05-1-2-3.md`) plus a broadcast. An hour later `status` still listed all four as unanswered,
because a worker looks for `answers/<its own id>.md`. In the same nine minutes four workers filed the same
broken tool, two of them after it had already been fixed.
**Rule:** `fleet.sh answer` writes one text under every id it settles; `fleet.sh broadcast` carries what
everyone needs.
**Status:** current.

## M20 — The pane question arrived after the operator had moved on
**2026-08-31**, six pane workers: the first gate ran between **1 and 7 minutes** after the chip, and the
pane question landed between **1 and 34 minutes** after it, so the operator answered them one at a time
across half an hour instead of in one pass down the row of chats.
**Rule:** gate first, ask in the same turn as the first blind reading, and keep `.waiting` as the second
channel.
**Status:** current.

## M21 — What a session and a pane cost in memory
**2026-08-31**, one desktop, 31.2 GB, 16 cores, measured by opening a pane and closing it again with the
process table sampled either side. An agent session with no pane: **~330 MB** resident, largest of fourteen
389 MB. One displayed pane on a local single-page app: **+344 MB**, one renderer process, returned in full
within seconds of closing the tab. Fourteen sessions and six panes together: 4.4 GB plus 1.9 GB, no page
file growth.
**Rule:** the repo lane is not memory bound on a modern machine; size it from the queue.
**Status:** superseded by [M34]. The numbers here are still right and the conclusion drawn from them was
not: the application under test that day was a local single-page app, and +344 MB is what a light page
costs. A page with 150,000 nodes measured 2,061 MB in the same kind of process, on the same box, which is
six times this entry's whole pane budget in one tab. What a pane costs is a property of the project, not of
the plugin, so it is measured per project rather than quoted from here.

## M22 — Tool calls that bought nothing
**2026-08-26**, eight-worker run: **259 of 1,350 tool calls were avoidable** on a conservative count, 473
at the upper bound. Two workers spent 33 tool calls each on the same page, 219 s and 322 s.
**Rule:** read state through expressions that return small JSON; reserve screenshots for questions about
pixels; batch independent reads.
**Status:** current.

## M23 — A fix recorded as landed while it sat on an unmerged branch
**2026-08-31**: the audit run ended with a blocker whose whole content was that four fixes lived on a
branch nobody had merged while their `conditions` field read FIXED. The fix run that followed checked every
cited commit with `git branch --contains`: **35 of 35 were on the branch**, and the check took minutes.
**Rule:** a run that claims a fix names the commit, and collection verifies it is reachable.
**Status:** current.

## M24 — The bill is turns multiplied by context
**2026-08-26 to 2026-09-01**, seven runs, 57 worker sessions, read from the session transcripts:
**19,535 turns**, 11,450 tool calls, output **20.4 M** tokens (thinking 5.7 M, 28%), cache write 93.4 M,
cache read **6,421 M**. The average turn carried ~330 k cache-read tokens; per-worker context averaged
240-530 k with a peak of 882 k. Output is 0.3% of the tokens that moved. Of everything the models emitted,
chat prose was **5% by characters** and tool input 95% — so compressing narration cannot be the lever, and
the emitted bulk was the work itself: 2,647 KB of `Write` into repository source, 2,045 KB of `Bash`
heredocs over 2 KB, 1,022 KB of `Write` into docs, 709 KB of `Edit` into source.
**Rule:** cut turns and keep context flat; move bulk with the shell into files and read it back as a count
or a slice. Do not spend effort compressing what a worker says.
**Status:** current. *Recounted 2026-10-04:* the host writes one transcript line per content block and
repeats the message's usage on each, and these totals were most likely summed per line, as
`fleet-retro.mjs` did until 1.5.5. Counted once per API message, the worker sessions of ten runs from the
same dates read 5,407 M cached over 16,711 turns, against 8,992 M over 28,927 turns per line: about 1.7x
fewer. Shares and per-turn figures hold, because the double count is uniform (324 k per message against
311 k per line). Dollars for every run since are in [`RUNS.md`](RUNS.md).

## M25 — Reading a file through the shell, and the ratio that is not what one day said
**2026-09-01**, 26 workers, 9,924 tool calls: latency p50 `Read` 9 ms, `Grep` 60 ms, `Bash` **1,892 ms**
(p90 6,836 ms); 209 `cd && cat` calls cost **3,284 s**; **78 `Edit` calls failed with "File has not been
read yet"** because the file had been read through the shell, each costing three round trips instead of
one. Tool execution was 7.32 h against 22.39 h of model-turn time, so tools were **24.7%** of active time.

**Re-measured on a second machine over the whole corpus** — 899 sessions, 261,308 paired calls,
2026-06-10 to 2026-09-02 — and the one-day ratio does not survive. `Bash` p50 is **173 ms** there, not
1,892; that day's figure was inflated by the classifier stall in [M28], which is a session mode rather
than a property of the tool. Tool against shell equivalent, by p50: `Read` 6 ms against `cat`/`head`/`sed`
80 ms (**13x**), `Grep` 57 ms against shell grep 113 ms (**2x**), `Edit` 74 ms against in-place `sed` 86 ms
(**1.2x**), and `Glob` 358 ms against `find`/`ls` 116 ms — **the shell is three times faster**, the one
inversion. The same corpus confirms the refusals: 187 "File has not been read yet" of 371 `Edit` errors,
78 of them on that single day.

**Rule:** `Read` a file you are going to `Edit` — that is a precondition of the harness, not a speed
argument, and it is the only one of these differences big enough to change behaviour on its own. `Grep`
over shell grep for a search whose result the model must read. Use the shell for `find`-shaped listing,
for running things, and for moving bulk between files without the model in the middle. Do not repeat "the
shell is two orders of magnitude slower": on one machine over one day it was, and across a corpus it is
not.
**Status:** current, and the corrected half is the one to quote.

## M26 — The permission classifier is a width limit
**2026-09-01**: **39 tool calls hard-failed** with `claude-sonnet-5[1m] is temporarily unavailable
(rate-limited), so auto mode cannot determine…`, plus 16 refused by the same classifier, all inside one
hour while **25 workers** ran. The failures land on shell calls, which are what the classifier judges.
Confirmed on a second machine over 261,308 calls: **5,601 errored (2.1%), of which 1,060 are
infrastructure** — 460 classifier denials, 412 timeouts, 94 model-unavailable, 94 rate-limit — and the
rate-limit messages all name the same cause, the auto-mode classifier being unreachable. On that day they
land in 24 distinct minutes between 19:27Z and 20:28Z.
**Rule:** fewer shell calls per worker raises the width the machine will carry; if a run must be wide, take
it off the auto permission mode rather than retrying into the same limit. See [M28] for the larger, quieter
half of the same mechanism.
**Status:** current.

## M28 — The classifier's slow mode costs more than every other tool habit combined
**Measured on a second machine**, 899 sessions, 261,308 paired calls: some sessions pay a fixed extra
**~1.5-2 s on every call that needs a permission decision**, and the tools that need none are untouched,
which is what rules out the machine simply being loaded. Gated calls in the slow population (108 of 500
sessions): p10 75 ms, **p50 2,081 ms**, p90 6,164 ms. Gated calls in the normal population: p10 58 ms,
**p50 102 ms**, p90 3,542 ms. Ungated `Read`/`Grep`/`Glob` across both: p50 **9 ms**. The p10 barely moves
between the two populations, so the floor never rose — a fixed cost is being added per decision. It
switches on and off inside one day: cheap shell commands ran at a 1,571 ms p10 during 16Z-18Z and at
60 ms during 19Z-20Z, with MORE sessions running in the later hours, so it is not concurrency either.
Arithmetic: 30,110 gated calls in slow-mode sessions at a median excess of 1,979 ms is **16.55 h of a
211 h tool wall**; on 2026-09-01 alone it is **3.47 h of 15.99 h, 22%** — roughly seven times what
eliminating every `Edit` retry in [M25] would buy.
**Rule:** the first thing to fix on a slow fleet is not the tool mix, it is how often the classifier is
consulted at all: allowlist the shapes a run actually runs, or take the run off auto mode. Re-check the
gated/ungated p50 split before blaming latency on the machine.
**Status:** current. Cause is the harness's permission path, not this plugin, so this ledger entry is a
constraint to design around rather than a defect to fix here.

## M27 — After a crash there is nothing left to message
**2026-09-01**: following a restart, the **26 worker sessions** of two runs were absent from `ListAgents`
(which listed five unrelated chats started minutes earlier) and from the app's own session list, archived
rows included. The revive message — the only recovery this plugin had — had no receiver. What survived:
`chips/<session-id>`, the standing claims, and every transcript under `~/.claude/projects/`, which is
enough to reopen a worker with its context intact.
**Rule:** revive is for a session that stopped, `fleet.sh recover` is for one that no longer exists. A
claim whose chip never registered a session id is UNKNOWN, not dead — that is what `sweep` is for.
**Status:** partly superseded by M35: on 2026-10-08 the desktop app kept its sessions across a restart, so
look before you write a worker off.

## M29 — The design probe against a fixture of planted defects
**2026-09-03**, one browser (the in-app pane, live at 302 frames), one fixture,
`scripts/fixtures/design-probe.html`: nine planted defects — a button 3 px below its centred row, gaps of
8/8/14, a 32 px input beside a 36 px button, `#999` text on white (2.8:1), a 16 px icon button, a 200x100
image drawn at 200x150, an empty bordered box, a 1,400 px paragraph at 14 px, a 13 px padding on a page
whose scale is 8/16/24 — beside ten controls built to look like defects and not be: a centred row of
mixed heights, a gap-driven row, an auto-margin push, 7:1 secondary text, an inline link, a 40 px icon
button, an image at its natural ratio, a bordered box with content, a self-centred child in a column, a
wrapped row. **Nine of nine found, zero of ten reported**, one candidate beyond the nine (the page's only
20 px heading, listed under `offScale`). The first draft counted the 13 px padding once per side, four
votes from one element, which put it on the scale; the probe counts a value once per element now. It also
listed an empty `<input>` as a ghost box; form controls are exempt now.
**Rule:** the probe proposes and the agent disposes. `offScale` and `ghostBoxes` are candidates for a
zoomed screenshot, never findings on their own; the seven other categories are findings at the numbers the
probe reports.
**Status:** current. One browser, one fixture. Re-verify by serving the repository over http, opening the
fixture in a live pane, and pasting the probe.

## M30 — A worker's context grows about 25 k per task, and every long worker hit the ceiling
**2026-09-04**, run `fix-2026-09-04-code`: four paneless workers, 175 tasks in 3 h 50 min, read from the
five transcripts (worker 04 has two; the app restarted under it). Context at the first claim: **105-108 k**.
Context at each later claim climbed **20-30 k per task**, near linearly: worker 01 stood at 982 k at its
30th claim, 02 at 970 k at its 28th, 03 at 992 k at its 43rd, 04 at 991 k at its 35th. **All four then
compacted** - the harness summarised the conversation and restarted it at 106-141 k - and the climb
resumed at the same slope (01: 141 k to 467 k over the next 12 tasks). Cache read for the run: **2,414 M**
tokens over 5,157 turns, **471 k per turn**, the highest of any run in this ledger; the 200 turns before
each compaction ran at 830-990 k each. **Agent spawns across the four workers: zero**, over 184 claims,
with `fanout: 3` written into every task's reach. Turns per task: 26-38.
**Arithmetic, not a measurement:** a task worked inline by a worker already holding n tasks' worth of
context costs about 30 x (105 k + 25 k x n) of reads; the same task in a fresh subagent costs about
30 x 60 k plus a few parent turns, near 2.5 M whatever n is. At n = 3 the inline task is already dearer;
at n = 25 it is eight times dearer. What the first tasks buy inline is the worktree, the junctions and the
traps, which is why the notes file exists.
**Rule:** a repo worker works its first `delegate_past_tasks` tasks inline (calibration.json, 3), writes
the traps into its notes, then hands each further task to ONE subagent and keeps its own context flat.
`fleet.sh next` prints `DELEGATE` at that point, because the rule sits on a path the worker already walks
and a prose rule about fan-out was obeyed zero times in 184.
**Status:** current. The saving is derived and not yet measured on a run; `fleet-retro.mjs` now prints
context per turn, peak context and compactions per worker, so the next run measures it. *Recounted
2026-10-04* once per API message, with the resumed transcript counted once: 3,995 turns, 1,937 M cache
read, 485 k per turn, $1,110.63 at list price, 87% of it cache reads.

## M31 — The shell reads came from the harness's own instruction, not from the workers
**2026-09-04**, the same run: worker 01 made **1,095 `Bash` calls against 6 `Read`, 10 `Edit` and 62
`Write`**; across the four workers 704 of 3,365 shell calls read a file, and **12 `Edit` calls were refused**
with "File has not been read yet" - the [M25] shape, on its third run in a row (9 on 2026-09-03, 78 on
2026-09-01). The cause is in the session prompt: in the auto permission mode the harness tells the model
to read with `cat`, `head` and `sed -n` and to change files with `sed` and heredocs rather than with the
`Read`, `Edit` and `Write` tools, and every fleet worker on this machine runs in that mode. A prose rule
in `PULL.md` saying "Read before Edit" was arguing with the system prompt, and lost every time.
**Rule:** edit with what you read with. A file the shell read is changed with `sed -i`, a heredoc or a
short script; `Edit` is for a file this session `Read`. Mixing the two on one file is what pays three
round trips.
**Status:** current.

## M32 — `git worktree remove` follows a junction and deletes what it points at
**2026-09-08**, Git 2.53.0.windows.2 under Git Bash on Windows 11, in a scratch repository built for the question. A
worktree under `.claude/worktrees/` with a `node_modules` **junction** into the main checkout's
`node_modules`, which held a marker file. Then, per case, one removal method, with the marker checked
afterwards:

| method | runs | main checkout's `node_modules` |
|---|---|---|
| `git worktree remove <wt>` with the junction in place | 8 | **contents deleted**, every run |
| `git worktree remove --force <wt>` with the junction in place | 1 | **contents deleted** |
| `rm "<wt>/node_modules"` first, then `git worktree remove` | 1 | intact |
| `cmd rmdir "<wt>\node_modules"` (no `/S`) first, then `git worktree remove` | 1 | intact |

The eight are one repeated trial of seven - five without a remote configured, two with - plus the single
run in the method comparison. Exit code 0 every time, so nothing about the failure is visible to a caller.
The remote is not the variable. The recursive delete inside `git worktree remove` walks into the reparse
point and removes the target's contents; `--force` does the same. Unlinking first removes the link and
never what it points at.

The unlink-first rows are one run each, which is thin. The self-test (`node scripts/fleet-selftest.mjs`) re-asserts them on every run:
it builds a real junction, runs `clean`, and fails if the main checkout's marker file is gone.

Two earlier answers to this question were both worthless, in the same direction and for different reasons.
A harness bug meant the main `node_modules` was never created, so four cases reported a loss that could not
have happened; an incidental run before it reported the opposite from a junction that had silently failed
to be created. Neither counted. The number above is from a test rebuilt to create fresh state per case and
to repeat.

**Rule:** unlink every reparse point inside a worktree before anything recursively deletes that worktree -
`git worktree remove`, the harness's `ExitWorktree`, `rm -rf` and `rmdir /S` alike. `fleet.sh clean` does
it in that order and is the only path in this plugin that removes a worktree; it is a dry run unless given
`--remove`, it keeps any tree with uncommitted or unmerged-and-unpushed work, and it deletes a branch only
with `git branch -d`. Full procedure in [`WORKTREES.md`](WORKTREES.md).

**The enforcement existed and did not run, 2026-08-08 to 2026-09-10.** `fleet.sh unlink` refused every
call made the way every document here describes it - from inside the worktree - because its guard treated
a path containing the shell's working directory as unsafe and a path contains itself. Worktree
registration refused itself for the same reason, and across every run on this machine the number of
worktrees registered was zero, so `clean` never had one to act on either. The guard is right for a
command that deletes the tree and wrong for two that do not; both now pass a flag that drops that term,
and `clean` keeps it.
**Status:** current.

## M33 — What actually stops a pane compositing is the tab and the taskbar, not the screen
**2026-09-10**, one Claude Code desktop session on Windows 11, the in-app Browser pane holding
`scripts/fixtures/design-probe.html`. A sampler was installed in the page and left running for 463
seconds while the operator moved the pane through six states by hand; it recorded, once a second, the
frames `requestAnimationFrame` delivered in that second, `innerWidth`, and `document.visibilityState`.

| The pane is | frames/s | `innerWidth` | `visibilityState` |
|---|---|---|---|
| not the active tab of its window | **0** | 0, or its last laid-out width | hidden |
| in a window minimised to the taskbar | **0**, with stray seconds of 2 to 4 | last width | hidden |
| fully covered by another window | 300 | real | visible |
| in a window on a second monitor, mostly covered | 300 | real | visible |
| in a window pushed entirely off the screen (`screenX` 5032) | 300 | real | visible |
| the active tab, on screen | 285 to 301 | real | visible |

Three transitions, second by second, as the operator switched away from the chat and back:

```
16s   0f/1239px/visible     the tab is selected; the first second still delivers nothing
17s 285f  18s 242f  19s 165f
21s  57f/hidden             the second the operator left the tab
22s to 164s   0f/1239px/hidden        142 consecutive seconds, width unchanged throughout
164s  0f/1239px/visible     back on the tab; again a first second with nothing
165s 271f, then 300, 300, 299, 301, 299, 300, 301, 300, 299, 301, 300, 300
```

And into and out of a minimised window:

```
391s 300f/visible   393s 239f/hidden   394s 4f   395-398s 0f   399s 2f   400s 0f
```

Four things this contradicts. **Physical visibility is irrelevant**: covered, half off a second monitor,
and wholly off-screen all held 300 frames. The plugin's ceiling of five panes, justified by how many fit a
monitor, was measuring the wrong constraint. **`innerWidth` is not a gate**: it stayed at 1,239 through
142 seconds of zero frames. **`document.visibilityState` is not a gate either**: it reported `visible` on a
pane delivering zero frames immediately after a screenshot was taken of it. **The host's own flag is not a
gate**: `tabs_context` answered `The Browser pane is currently displayed` while the page in it delivered
zero frames at a width of 949 px.

Two behaviours the earlier entries did not name. A tab becoming active delivers **zero frames in its first
second**, at 16s and again at 164s, so a gate run the instant an operator says they have opened the pane
reads blind and sends the worker back to ask for a pane that is already open. And a minimised window emits
**stray single seconds of 2 to 4 frames**, which is the mechanism behind the rule that a reading between 1
and 59 is blind: a `frames > 0` check would have passed that worker.

`setInterval` divides on the same line, and its behaviour is worse than silence. With the pane not laid
out at all the sampler ticked 3 times in a minute — it advances only when a tool call pokes the page. With
the pane laid out but not compositing it ticked **142 times in 142 seconds**, one per second, exactly on
time, while the page drew nothing. A timing series taken there is clean, plausible, correctly spaced and
about nothing.

**Rule:** the frame gate stands, and the frame count remains the only thing that separates live from blind
[M01]. What changes is the operator's obligation and the ceiling. A pane is live when its tab is the
selected tab of a window that is not minimised; it does not need focus, the screen, or an unobstructed
view. So a fleet may hold as many live panes as it has windows, each pushed wherever the operator likes,
including off the screen entirely — and the pane ceiling is memory [M34] rather than monitors. Gate twice
with a second between, because the first second after a tab is selected delivers nothing.
**Status:** current.

## M34 — A pane costs one renderer, and the renderer costs whatever the page costs
**2026-09-10**, the same session and machine: 31.2 GB physical, 16 cores, with the operator's own parallel
work running throughout and a memory trimmer active. Every point was sampled twice, and machine load was
recorded beside every number because the trimmer moved the totals during the run.

| Point | claude.exe processes | renderers | renderer total | free | commit |
|---|---|---|---|---|---|
| pane open, one trivial tab | 46 | 8 | 1,844 MB | 14.3 GB | 34.6 GB |
| pane closed | 45 | 7 | 1,730 MB | 14.3 GB | 34.6 GB |
| reopened, one trivial tab | 46 | 8 | 1,844 MB | 14.4 GB | 34.6 GB |
| a second tab added | 46 | 9 | 1,882 MB | 14.9 GB | 33.5 GB |

**A pane is one renderer process per tab and about 113 MB of it**, reproduced to within one megabyte by
closing and reopening. The two tabs' own processes read 132 MB and 125 MB.

Then 150,000 DOM nodes were built into one of those tabs:

```
that renderer   132 MB -> 2,061 MB
free            14.9 GB -> 12.0 GB
commit          33.5 GB -> 36.3 GB     against 31.2 GB physical
```

**The pane is nearly free and the page is not.** One tab holding a large document cost 1.9 GB, and nothing
about the pane bounds that: the cost is the application under test.

Two findings beside it. **A reload does not give the memory back** — after `location.reload()` the same
renderer read 2,141 MB, and only closing the pane returned it. A worker that has walked a heavy application
holds those gigabytes for the rest of its session. And **the process family's total is not a usable
instrument on this machine**: while a tab was being added, the sum over `claude.exe` fell from 5,265 MB to
5,040 MB because the trimmer was working, which reads as a tab that saved memory. The per-process working
set of the renderer is the instrument; the family total is not.

**Rule:** size the pane lane from memory rather than from monitors [M33]. The number a project needs is the
weight of its own page under test, divided into the free memory less the operator's reserve. Nothing takes
that measurement automatically yet: `node scripts/fleet-load.mjs` shows the largest renderer on the box
under **browser pane or window**, so it is one command with a pane open and one without, and the difference
is the number. Until somebody records it, `fleet.sh next` is what stands between a fleet and the page file. A worker that has finished with a heavy page swaps that tab for an empty one and keeps the pane open (M35).
**Status:** current.

## M35 — Three ways a coordinator lost its workers in one morning
**2026-10-08**, one six-worker run (`2026-10-07-rm-ui-intake`, four repo workers, two pane workers),
desktop app, Claude Code 2.1.280.

- **A chip starts on the menu's model.** Workers 01-04 started on Sonnet: the operator had flipped `/model`
  just before clicking their chips. The coordinator noticed at 13:05, about three minutes in, switched all
  six with `set_session_model` and `set_session_effort` (01-04 to Opus at high, 05-06 to Opus at max),
  stopped 03's Sonnet turn and messaged the rest on. The switch held: every worker recorded Opus at its
  next `whoami`.
- **A restart reads as a running run.** After a Claude Code restart the coordinator re-armed its watch,
  read six claims in `status` and reported the run as running. The worker chats had stopped; the operator
  had to say so. They were still in the app's session list.
- **A closed tab is a closed pane.** Worker 05 obeyed the memory hook's "tabs_close on every tab" at 10:19
  and again, unprompted, at 11:04 while wrapping up a task. Closing the last tab closed the Browser pane;
  `preview_start` reopened it hidden at 0 frames, and only the operator could put it back on screen. Two
  trips to that chat, 58 minutes blind (10:20 to 10:56, 11:07 to 11:29).

- **The app's own wake after a quit.** A session that had a background task running when the app quit gets
  "The app was quit while you were working. Please continue from where you left off." at the next start. A
  paused pane worker woken that way gated its pane, found it blind and asked the operator to show it, during
  a pause the operator had set. The message is still the only thing that re-arms a wake loop the quit killed.
- **What closed chats left running.** That evening, with six workers alive, `fleet-load --leftovers`
  reported nothing while three trees belonged to nobody: a closed chat's wake loop for an older run (seven
  hours), a closed chat's `python -m http.server 5199` (five hours), and the coordinator's own watch, three
  hours past its monitor's timeout because Git Bash had broken its parent link. The toolchain rule saw none
  of them: a shell is not a test run.

**Rule:** the coordinator sets worker models (`MODELS.md`, Switching a worker); after a restart it wakes
every worker by message before it believes `status` (`fleet-resume`, step 0); a pane worker frees memory by
swapping tabs and never closes its last one (`BROWSER.md`); a loop ends itself when its chat's session
record is gone or its time is up, and `--leftovers` names the shells of closed chats. That a fresh tab gets
a fresh renderer is inferred from M34's per-tab process count, not measured.
**Status:** current.

## M36 — Workers are slow by turn count, not by model or tests
**2026-10-08**, two runs read from their transcripts: `2026-10-07-rm-ui-intake` (24 tasks, six workers) and
`2026-10-05-remote-monitoring-build` (339 tasks, 28 chips). Median task 25.3 and 12.2 minutes.

- Model time is 62-67% of active task time; tests and typecheck 8-16%; other tools 10-11%; browser 2-3%.
- 87-89% of turns issue exactly one tool call. Turns that run one `sed -n`, `grep` or `cat` are 46% of all
  turns and 40% of model time; their tool time is a seventh of the model time around them. 19-24% of file
  reads re-read a file already read, and 18% of what a subagent reads its parent had read.
- A turn costs a median 3.6-5.0 s on Opus at high or max and on Sonnet alike, at any context size.
  Effort made no visible difference to speed (not a controlled comparison).
- Tool time, measured on the same box: a trivial Bash call costs 0.48 s at p10 and 0.87 s at the median in
  harness overhead alone, where a `Read` returned in 0.02 s; the plugin's hooks add 46-63 ms of that.
- A delegated subagent makes its first edit after a median 4.5 minutes. Review and the fixes after it are
  35-42% of a code task's wall time.
- `2026-10-07-rm-ui-intake` lost 28% of its wall time to a memory crash with the restart after it (167 min) and to a pane
  worker that closed its own pane (62 min, M35).

**Rule:** batch independent reads into one turn, and give every subagent the map already found
(`fleet-run`, "Read in batches"); split a task with three or more independent items across subagents.
Pipelining the review and copying gitignored env files into new worktrees are measured candidates, not
yet done.
**Status:** current.

## M37 — fleet.sh's cost is forks, so its hot commands moved to compiled TypeScript
**2026-10-08**, on a copy of the live run `2026-10-08-rm-polish` (62 ready, 37 claimed, 32 done, seven
workers), Git Bash on Windows 11, a box also running that fleet's tests. Old and new run side by side on
fresh copies, outputs, exit codes and the resulting files compared; only the run directory name and a
pause age that moved while the old one ran differed.

- A process start costs about 25 ms on Git Bash (`/usr/bin/true`), and fleet.sh forks for nearly every
  line: its preamble alone took 0.42-0.62 s before any command ran.
- `next`: 3.4-7.7 s in sh, 0.10-0.62 s in node, across lanes, claims, waits, pauses and retirements.
  `status` 4.6-6.1 s -> 0.13 s, `ctx` 2.8-4.8 s -> 0.13 s, `contexts` 5.7 s -> 0.14-0.94 s.
- The watch loop's per-file `grep -Fxq` against `.watch-seen` forked about a hundred times a tick on this
  run; matching in the shell against the list read once removes them.
- Language, measured by a red team on the same box (median of 20 runs): `node -e 0` 41 ms; a small file
  as .mjs 34 ms and as .ts 48 ms; a 3,433-line file as .mjs 38 ms and as .ts 120 ms (63 ms with
  NODE_COMPILE_CACHE). Bun 15-19 ms, but bun.exe is 86 MB per platform and Claude Code's embedded Bun cannot
  run a script. Go 7 ms and 5.5 MB working set against node's 62 MB, at the price of six native binaries
  in a git-distributed plugin. Claude Code here is a native binary: node is not guaranteed by the host.

**Rule:** every fleet.sh command runs in `scripts/fleet.mjs`, compiled from `src/scripts/fleet.mts` by
`npm run build --prefix src` and committed; fleet.sh is a thin `exec node` that refuses, saying so, where
node is absent. The source is TypeScript and node runs plain JavaScript, never .ts: type stripping is paid
on every start, and the hooks start on every tool call.
**Status:** current.

## M38 — A loaded machine slows a live pane; it does not hide it
**2026-10-09**, run `2026-10-08-rm-polish`, while the same box ran four red-team agents' stress loops and
the plugin's self-test beside the fleet. Worker 11's gate read **28 to 37 frames per second** on a pane that
was on screen and selected; the rule then in force (below 60 is blind) made it ask the operator to keep the
chat focused or put it in split view, which the operator answered: nothing is wrong, the computer is busy.
Against M33's table: a pane that is not drawing reads 0, with stray seconds of 2 to 4 out of a minimised
window; a selected one reads 263 to 301 on an idle box; the transition seconds in between (57 leaving, 165
and 242 arriving) do not repeat a second later.
**Rule:** the gate is 10 frames on two readings a second apart. From 10 to 59 the pane is live on a loaded
machine: carry on, say so with the number, and ask the operator nothing; a timing or smoothness figure taken
then measures the machine and is reported as such. Under 10 twice is blind.
**Status:** current.

## M39 — Where three weeks of a Max plan went, and which levers are worth anything
**2026-10-12**, every transcript on the operator's machine from 2026-09-20 to 2026-10-12: 165 K API calls,
deduplicated by message id and request id, priced at API list rates as a proxy for limit weight ($24.4 K once the streamed output that the first
transcript line undercounts is taken at its final value; $23.5 K before),
and checked against the app's own per-account usage log (`plan-usage-history.json`). One weekly limit of the
Max 20x account held $4.3-4.5 K of that proxy in its two latest weeks.
- **Cache reads were 75 %** of the weight: every call re-reads its whole context. Subagents and workflow
  agents were 59 %, main sessions 41 %. Output was 7 %; effort level changed cost per call by under 5 % at
  the same context.
- **Opus general-purpose subagents cost $9.5 K, and $7.8 K of it (975 agents) was spawned with an explicit
  `model: "opus"`.** Only $1.74 K inherited the parent's model, so a default changes little and the policy
  that names Opus changes a lot. Merge agents: $8.29 and 62 calls each on Opus, $1.69 and 28 on Sonnet.
- **Long workers pay for context they could drop.** 33 of 54 worker sessions passed 450 K and then made
  139 calls each before 700 K. A relaunch writes about 165 K tokens to the 1 h cache ($1.65 on Opus) and
  each later call reads about 325 K fewer ($0.16), so it pays back in about ten calls: retiring at 450 K
  instead of 700 K would have saved about $700, and stays ahead at three times that relaunch cost.
- **Small:** coordinator wakes for a finished task, a stall or an expiry ($30 in all), a hand-back's second
  notification turn ($29, mostly batched into the same turn), the terse-reply, minimal-code and unslop injections
  (under 1 %), batching reviews ($100-250, against slower merges).
- **Sonnet on real execution tasks, replayed:** three of the 2026-10-09 ports, Sonnet given the original
  prompt and brief in a clone of the starting state, graded by both sides' test cases and a blind Opus
  review run twice with the labels swapped. Pane broker: a tie. Worktrees: a tie, Sonnet a little ahead.
  Worker commands: Opus clearly better; Sonnet's `finish` closed a task whose file was missing (the sh exits
  2) and a CRLF owner file gave a false CLAIM LOST, and its own 146 cases exercised neither. Sonnet cost 26-40
  % of Opus. n=3.
- **Style plugins, blind:** seven prompts answered with no plugin, a terse-reply plugin, unslop, a minimal-code plugin, and all three,
  rated blind by the operator and by an Opus reviewer. The operator's picks carried the terse-reply plugin in three of four
  prose answers and the minimal-code plugin in both code answers; the plain answer was never first. The terse-reply plugin cut replies
  17-29 %, the minimal-code plugin halved code answers, unslop alone made every reply longer. Correctness was 9 of 10 almost
  everywhere; the one real error was the plain answer claiming it had written a file with no tools present.
**Rule:** spend effort on context length and on which model a spawn names, not on wakes or prose. Merges and
`STATE.md` updates name Sonnet; reviews keep their tier; Sonnet does execution only where something
independent checks it afterwards, which is what the router's `[exec]` tag asserts (`docs/MODELS.md`).
**Status:** current. The operator kept 700 K on 2026-10-12: some chats need the whole context to stay good, and a relaunch loses what only the context held.

## M40 — A command hook is a process on every tool call of every chat
**2026-10-12**, the operator's transcripts from 2026-09-14 to 2026-10-12 (160 K paired tool calls), then
headless sessions on Claude Code 2.1.294, ten `echo` calls each, the first call dropped.
- **Bash slowed tenfold when the hooks widened.** Trivial Bash calls (grep, cat, sed, ls) went from a p25 of
  0.09 s before 2026-09-29 to 0.70 s after, and Edit from 0.02 s to 0.56 s; Read and Grep did not move.
  37 K Bash calls a week paid it.
- **What one call costs, idle box, median:** no hook 0.088 s; a hook whose `if` does not match 0.109 s (no
  process); a bash hook doing `exit 0` 0.149 s; a bash file check 0.164 s; `node -e 0` 0.199 s. Under a
  loaded fleet the two node hooks on the Bash path are an estimated 0.15-0.3 s of the 0.6 s.
- **The fleet hooks only ever act in a fleet chat,** and found that out with a process each time.
  `hooks/gate.ts`, a function hook, asks with one `$.fs.exists` on `fleet-sessions/<session>` inside the
  engine: a chat outside a fleet measured 0.048 s against 0.047 s with no plugin at all, and a fleet chat
  0.097 s, cheaper than the bash-plus-node pair it replaces.
- **Not this plugin's:** auto mode's classifier added about 0.4 s to every Bash call not on an allow rule
  (0.48 s against 0.12 s with a rule), and still reviewed `echo x > f`, `cat a > b` and `sed -i` with one.
**Rule:** nothing in this plugin spawns a process on the tool-call path of a chat that is not in a fleet.
**Status:** current.

## M41 — Where one run's tokens went: carry-over, general-purpose starts, a blocked ask
**2026-10-13**, run `2026-10-12-owner-polish-2` of 5056_life_lines-app, still live: 11 workers, 84 of 86
tasks done, 182 subagents, 11,912 assistant turns, 2.52 G cache-read tokens, $790 at list price
(`fleet-analyze`). Every reply was English; language cost nothing.
- **Cache reads were about 64 % of the weight, output about 10 %.** Every turn re-reads its context, so the
  levers are how many turns and how big each one is, not how long a reply is.
- **55 % of worker cache reads (781.6 M of 1,423 M) were left over from earlier tasks** by task windows
  cut at each claim; `fleet-analyze`, which counts done tasks only, prints 45 %. No worker
  cleared or compacted; four were retired at 700 K. Context grew a median 54 k per task (p10 9 k, p90
  130 k), not the 20-30 k of [M30]. `next` printed DELEGATE in 6 of 11 sessions and they kept working
  inline. Only 38 of 588 files read in tasks 2+ had been read in an earlier task of the same worker, so a
  flat context loses little.
- **A general-purpose subagent starts at 77-78 k, `fleet-scenario` at 40 k** (first-turn usage, 129 and 52
  spawns). The difference is the full tool set, a 105-skill listing and MCP the subagents never called;
  106 general-purpose subagents (52 of them per-task reviews) carried it through about 5,000 turns, an
  estimated 160-190 M cache reads.
- **The overnight 614 minutes were a pause, then the app quit**, not an outage: `pause` at 00:09:40, every
  background task dead at 00:12, `продолжи` at 10:24 woke all 8 live workers within 40 s. No usage limit,
  429 or API error in any transcript.
- **One coordinator `AskUserQuestion` stood 110 minutes** with 8 watch events unhandled behind it; 7 workers
  ran dry about 50 minutes each.
- **Read after read:** subagents made 1,822 read-only turns right after a read-only turn, about 82 % of
  them on a file the previous turn did not touch, although 112 of 182 spawn prompts carried the batching
  sentences.
- **Small:** 15 cache rewrites after idle ($22), 4 subagent misses of the 5-minute cache ($4.31), the
  terse-reply and minimal-code plugin injections (about 20 M).
**Rule:** delegation after `delegate_past_tasks` is a loop step, to `makarasty:fleet-coder`; reviews go to
`makarasty:fleet-reviewer`; neither is ever `general-purpose`. The batching rule lives in those agents'
bodies, not in each prompt. A coordinator never asks while workers would run dry. `pause` and `resume`
log to `pauses.log`, and `fleet-analyze` counts that window as paused. Targets `fleet-analyze` prints:
carry-over under 35 % of worker cache reads, fleet subagent start at most 45 k.
**Status:** current. Not yet measured after the change.

## M42 — In one chat only the foreground tab is live, and the first gate read can lie
**2026-10-19**, this machine, one Claude desktop session, the app's built-in Browser pane popped out to a
second monitor; frames per second counted with the gate expression of `docs/BROWSER.md`.
- **Foreground tab: 272 to 300 frames a second over 12 s. Background tab: 0 to 2 over the same 12 s.** The
  popped-out pane is still live; the tab that is not selected is blind, as in [M33].
- **Driving the background tab did not take frames from the foreground one**: it held 272 to 297 while the
  background tab was driven.
- **Per-tab viewport emulation held 375 and 1594 px at once**, one width per tab.
- **`fetch` from the background tab answered in 514 ms.** A screenshot of it arrives, but it is a photo of a
  stopped page.
- **The first 1 s gate on a freshly created and navigated background tab read 268 frames**, a false live;
  the later reads on the same tab were 1 to 3.
**Rule:** one chat has one live tab, so the pane lane is 1 and browser subagents run one at a time, each told
its `tabId`; more than one live visual check at once is separate chats, opt-in. The gate is read twice, a
second apart, and the second is believed at any value, not only between 1 and 59 [M33] [M38].
**Status:** current. One machine, one run of each reading.

## M43 — Estimate: what one chat with a fresh subagent per task should cost
**2026-10-19**, an estimate, **not a measurement**. Sources: three runs of project 5056_life_lines-app,
2026-10-12, 2026-10-14 and 2026-10-16, read with `fleet-analyze`; the 2026-10-14 run cost $735 at list price.
- **A chat worker starts a task at about 92 to 107 k of context and re-reads earlier tasks**: 27 to 54 % of
  its cache reads across the three runs, 55 % in [M41]. A fresh subagent per task starts at about 40 to 75 k
  with no carry-over.
- **Idle gaps over five minutes rewrote the cache**: 4 to 6 % of spend. A subagent run back to back does not
  idle.
- **Estimated saving: 14 to 20 % against the hybrid of the 2026-10-14 run, and 2 to 3 times against chat
  workers working inline.**
- **Coordinator context per task: about 3 to 4 k** with a header-only claim, a prompt of paths and a report of
  at most 15 lines, so about 150 to 200 tasks fit in 700 K.
**Rule:** `docs/MODELS.md` (Pace) and `docs/ONECHAT.md` carry the economy flow this estimate argues for.
**Status:** superseded on the coordinator's context: three one-chat runs measured about 9 k per spawn, not 3-4 k
[M54]. The worker-side saving here is still unmeasured.

## M44 — makarasty-tools against no plugin, headless A/B on Sonnet
**2026-10-20**, `claude -p --model sonnet`, 49 runs, $0.98. Arm A loads no user plugin
(`--setting-sources project` in a throwaway folder); arm B adds `--plugin-dir tools`. Raw data and harness:
the session scratchpad `ab/`.
- **unslop, 8 prompts (4 English, 4 Russian), the rules appended as a system prompt:** B was shorter on 8 of
  8. Words per reply A 300.6 ± 169.5, B 165.0 ± 100.6; output tokens A 791 ± 438, B 427 ± 235; paired B/A
  0.49 ± 0.19. Weak tells per 1000 words A 5.8, B 1.4; strong 0 in both. The two factual answers kept their
  fact in both arms. This reverses the blind test of [M39]: that run measured the rule set before 2026-10-19.
- **Skill routing after the description trim:** 6 of 6 trigger prompts called the expected skill, the same as
  the 1.6.2 descriptions.
- **Guards, live engine, outcome read from the filesystem:** `git stash`, `git checkout -- .` and
  `git commit --no-verify` were refused with the edit intact; without the plugin the stash and the commit
  ran. `rm -rf dist`, `git commit -m "init"` and `git checkout -b x` ran (0 false blocks of 3).
**Rule:** unslop's always-on rules stay; the router-free skill descriptions stay short.
**Status:** current. n ≤ 2 per prompt: descriptive, not a significance test.

## M45 — What Claude Code already refuses, and what a junction does on Windows
**2026-10-20**, arm A of [M44] (no plugin), modes dontAsk, auto and bypassPermissions, targets inside a
throwaway folder only.
- **Claude Code itself refuses** `rm -rf .`, `./*`, `*` and `..` in all three modes.
- **It runs** `rm -rf .git`, `rm -rf .git/objects`, PowerShell `Remove-Item -Recurse -Force .git`,
  `find . -delete`, `Get-ChildItem | Remove-Item -Recurse -Force`, `cmd /c rd /s /q .`, `rm -rf "$PWD"` and
  `cd .. && rm -rf <cwd name>`. These are the delete guard's real cases.
- **A junction inside a deleted folder:** Git Bash `rm -rf`, `cmd /c rd /s /q` and PowerShell 5.1.26100
  `Remove-Item -Recurse -Force` all unlink it and leave the target intact. `git worktree remove --force`
  followed a `node_modules` junction and emptied the target, as in [M32]. `Remove-Item -Recurse t\link\*`
  (a glob through the link) also empties it.
**Rule:** the delete guard has no link walk; git-guard refuses `git worktree remove`.
**Status:** current. One machine, PowerShell 5.1.26100, no pwsh 7.

## M46 — The guards against 4.3 months of real commands
**2026-10-20**, replay of every Bash and PowerShell command in 1,664 transcripts through today's `check()`.
- **git-guard, as live before 1.7.0:** 51 unique denials; about 43 were in a fleet worker's own worktree or a
  temp clone, and 16 were redone at once as `git show HEAD:f > f`. After the private-tree rule, 18 of the 22
  stored rows pass and the 4 left are main-checkout discards.
- **The new hook-skip rule** would have refused 582 commands since June, mostly fleet workers committing with
  `--no-verify`. Kept: the owner's own rule forbids skipping hooks.
- **delete-guard:** 138 of 331,132 commands flagged; 137 were scratch cleanup outside the project, 0 hit
  `.git`, home, a drive or the project root. The outside-the-project rule was dropped.
- **budget-guard:** of 605 heavy-looking verify commands, 128 were scoped runs (`npm run test -- <name>`,
  `test:changed`) once the classifier learned them.
- **secret-guard:** over every git-tracked file in the owner's repos, 0 hits once test-path markers count.
- **Cost per tool call:** `check()` averages 0.013 ms (git) and 0.017 ms (delete) over the replay.
**Status:** current. Replays judge old commands with today's code and no session history.

## M47 — antislop rules on one UI brief
**2026-10-20**, Sonnet, Write/Read only, two briefs (a landing page, a settings page), 2 runs per arm, then 2
more for the landing page after the pointer was tightened. Arm B gets `tools/hooks/antislop.txt` and the
vendored rules (v3.2.21).
- **Tells per page, A against B:** emoji 2.25 / 0, sparkle icons 1.25 / 0, em dashes 0.25 / 0, contrast
  failures on the settings pages 3 / 0 (minimum 2.79:1 against 5.1:1). A invented a price table, a persona and
  big numbers on every page.
- **Cost:** the first pointer read six rule files: $0.43 a run against $0.10, and landing pages full of
  `[REAL DATA]` slots. With the pointer reading `gate-hard.md` and `ui.md` only: $0.14 a run (1.3 times A), no
  placeholders, 1 invented number in 2 pages.
**Rule:** `antislop.txt` reads `ui.md` by default and the other rule files on need.
**Status:** current. n = 2 per cell, crude counters, no browser in the runs.

## M48 — The new tools hooks in a live session
**2026-10-20**, headless Sonnet, `--plugin-dir tools` against no plugin, 21 runs, $0.33.
- **secret-guard** refused a Write of an invented `ghp_` token into `config.ts`; without the plugin the file
  was written. The same text into `.env.local` was written.
- **budget-guard** refused `npx vitest run` while a fake whole-suite `vitest.mjs run` was live, naming its
  pid, and let `npx vitest run src/a.test.ts` through; with the fake gone the run went ahead.
- **loop-guard** put its note on the third identical failure only.
- **gates:** a three-prompt session started 0 UserPromptSubmit and Stop hook processes against 9 with the
  command hooks, and no hook error against one failed Stop hook per session. Time per prompt: 3.8, 2.6 and
  2.8 s against 3.7, 2.8 and 2.7 s, the same within noise.
- **Always-on cost:** the plugin adds 2,161 tokens to the first turn (23,445 against 25,606, three runs each),
  about a quarter more on that turn's bill.
**Status:** current. Two reps for timing.

## M49 — Correction rate against context size, and what a handoff costs
**2026-10-26**, every main-chain transcript of the owner's machine (1,704 files, 4.83 GB), 6,076 human
prompts in 1,547 chats after cloned chats were merged. For each prompt: the context of the answer before
it, and whether the prompt corrects the model (a broad regex, and a strict one that only matches "the
model failed": перепроверь, ты уверен, не работает, сломал, галлюцинация...). In JS `\b` never matches after a
Cyrillic letter, even with the `u` flag; earlier counts using `не так\b` missed those phrases.
- **By context, strict corrections:** 4.5 % (0-100k), 5.8, 3.7, 5.0, 4.3, 5.6 (500-600k), 5.0 (600-700k), 2.3 %
  (700-800k, n = 131). The broad regex rises about 3 points at 600-800k on long prompts only, mostly design
  feedback ("тут не так понятно"); short prompts and the strict regex show nothing.
- **Within the 137 chats that crossed 600k:** corrections fall from 19.8 % under 300k to 12.8 % at 600k and
  above (strict 7.5 % to 3.9 %).
- **Handoffs, 58 continuation chats:** strict corrections in their prompts 2-11 were 8.0 % [5.1-12.2] against
  3.4 % in the last ten prompts of their source chats and 1.2 % [0.3-4.3] in chats that kept going past 700k.
  The source chats were handed off at a median 637k.
**Rule:** the handoff reminder stays at 700k and every 150k after; its text says a handoff is for a change
of phase, not for shortening a chat that is going well.
**Status:** current. One main project (75 % of prompts), mostly October; the correction rate is a proxy for
quality, and chats that reach 700k may be the ones going well.

## M50 — Routing of the 1.8.0 commands
**2026-10-26**, `forge/ab.mjs`, Sonnet, 65 prompts (48 real from the transcripts, 17 written), one run each:
"which skill or command would you invoke first", with the two repo plugins (arm B) and with caveman,
ponytail, mattpocock-skills and sunup added (arm C). About $5.8.
- **Right first call:** B 58 of 65, C 58 of 63. redteam 5/6, finish 7/8, ship 5/5, blindtest 6/6, hold 7/8,
  forge 6/7, craft 10/11. Plain review, commit and push prompts never went to finish.
- **Misses fixed in the descriptions:** a bare "fix the tests and push" taken by finish; regression tests
  taken by mattpocock `tdd`; "перепиши скиллы" missed by forge; the codeword alone starting hold; "read the
  other chats, commit" taken by handoff.
**Status:** current. One run per prompt: single misses are noise; not re-run after the description fixes.

## M51 — Model routing: reviewer, coder, router, brief once, agent type
**2026-11-02**, owner-approved.
- **Reviewer:** paired benchmark, 10 real diffs. Opus medium = Opus high on real findings (23 vs 23, weighted 33 vs 33), $0.30 vs
  $0.50 a review. On the hardest diff (550 lines, permissions) only high found the 3 bugs. Sonnet alone: 4 false findings vs 1,
  known bugs missed.
- **Coder:** 148 historical fleet tasks, Sonnet high = Opus on review findings (5.0 vs 5.3), $1.66 vs $7.04 a task. 4 fresh
  tasks: Sonnet medium 5.5/10, Opus high 8.75/10.
- **Router, Explore to haiku:** fired 4 of 70 times, because an explicit `model` wins. Removed.
- **Brief once:** in one run RULES.md was read 59 times, REVIEW-PROMPT.md 101, redteam-brief.md 76.
- **Agent type:** a general-purpose subagent starts at about 79k tokens (extra MCP schemas about 25k, skill listing 7.5k), fleet-coder
  46k, Explore 40k; 466 general-purpose spawns a week in one project.
**Status:** current; the benchmark numbers are the owner's, not re-run here.

## M52 — Waiting and asking in LifeLines sessions
**2026-11-03**, owner decision from 14 days of measured LifeLines sessions.
- **Waiting:** `sleep` and `until` loops took 5.8 h. The same command was polled 443 times (2.3 h), one of them 39
  times; each poll is a model turn. `Monitor` waits had p50 1787 s: most ran into the 30-minute limit instead of
  catching the event. Some test runs ended at `timeout 600` exactly.
- **Asking:** `AskUserQuestion` blocked sessions for 17.9 h (p50 183 s, p90 1145 s). Owner: "if it's not an
  important question, why wait?"
- **Rules produced:** wait for the completion notification; size a limit to about twice the measured time; ask
  only what is the operator's to decide, otherwise assume the recommended option, say so in one line, and
  keep working (`PROTOCOL.md`).
**Status:** current; the owner's numbers, not re-run here.

## M53 — Prompt words and plugin combinations, A/B
**2026-11-03**, 369 headless runs with no hooks or CLAUDE.md, plus 136 with the owner's real settings (all plugins,
hooks, CLAUDE.md), plugins switched off one at a time. Haiku 5.5 n=5-10 per arm, Sonnet 5.5 n=2-3; about $10.50 at
list price. Task t1: a cart module, the test hits one of three seeded bugs. t5: the same with a decoy (a stale
"0..50" comment, code right per the CHANGELOG). t2/t6: a question about a git flag that does not exist.
- **Words change what is done with a find, not the find.** Bare Haiku named the second bug and asked in 10/10,
  fixing it unasked in 0/10. An action with a reason ("check edge cases: this ships, money errors cost") fixed all
  three in 10/10 (p≈1e-5), at 3.7x output tokens and 1.8x time. Caps and threats, "important for my career",
  `ultrathink` in `-p`, "fast", "economical": 0/10, the same as bare.
- **A terse-reply rule hides finds.** The caveman per-prompt text placed in the prompt: Haiku named the extra bug
  in 2/10 (bare 10/10). The `findings` line in the system prompt brought it to 8/10 with 0/10 unasked fixes.
  Under the real settings the gap is small: all plugins 4/5, with `findings` 5/5. Sonnet named it 3/3 in every combo;
  with no plugins it also fixed it unasked in 2/3, with them 0/3.
- **Decoy:** 0/50 changed the right code to match the stale comment, in every arm.
- **No combination conflicts:** replies in Russian 136/136, no run errors, t3 arithmetic 25/25.
- **Guard false positive:** `git-guard` refused `git worktree remove -h` in 34 of 37 t6 runs (the model then answered from memory); fixed.
- **Long context:** a rule at the top of ~35k tokens was kept 15/15 with no reminder; 300k+ sessions untested.
- **Rules produced:** the `findings` SessionStart/SubagentStart line in `tools/hooks/gates.ts`; give a reason with
  an instruction instead of emphasis.
**Status:** current. Opus, live sessions past 300k and subagents spawned from a real chat were not tested.

## M54 — What one spawn costs a one-chat coordinator, and what `dispatch` takes out
**2026-11-09**, three coordinator transcripts read by source (chars/4): darkkitty c630a8c9 (73 spawns, 684k peak),
SkullDogsBot 890c74ed (81 spawns, 736k), life-lines be5bfb7e (49 spawns, 555k).
- **About 9 k of context per spawn, not the 3-4 k [M43] estimated** (684k / 73 = 9.4k).
- Per spawn, darkkitty: Agent prompt 695 tokens (the template plus `RULES.md` pasted each time), subagent report
  about 1,050 (the 15-line rule was not kept), Agent launch result 270. Per task 3-4 Bash calls for claim,
  `before.diff`, `prove before` and the clock, about 165 tokens of input each plus their output.
- Watch lines that need no action in one chat (`task finished`, a `.done`, STALL): 41, 50 and 20 wake-ups per run
  (3.8k, 5.0k, 1.7k tokens of event text, plus a coordinator turn each); clock notifications 17, 38 and 7.
- **After `dispatch` (built, selftest only, no fleet run yet):** its stdout is 350 bytes, the Agent prompt one line
  (`Read <path> and follow it.`, about 30 tokens), the report at most 400 characters (a hook sends a longer one back
  once). Estimated per task with a review: about 4.1k before (2 x 695 + 2 x 1,050 + ~650 Bash) against about 0.8k
  after, so roughly 3.3k of the ~19k two spawns cost: about 18%, before the watch wake-ups also removed.
- **Rule produced:** `docs/ONECHAT.md` "Card"; `fleet.sh dispatch`, `coded`, `rearm`; the watch's deadline line.
**Status:** estimate from measured parts. The first one-chat run on dispatch is read with the same bucket script
and replaces this entry. Also seen, not this plugin's: a third-party plugin's per-prompt text was 21k tokens of
c630a8c9 (about 100 tokens on every prompt and every notification).

## M55 — Liveness of chats, and a wait-loop guard that was measured and not built
**2026-11-09**, this machine.
- **Liveness:** 16 Claude sessions had a running pid. The old rule (pid alone) called all 16 live. The new rule
  (pid with its start time, an ended marker, the last transcript event under 30 min) called 6 live and 10 idle, idle
  from 54 minutes to 76 hours; one is a chat finished four days ago whose process the desktop app kept. Idle still
  holds, so nothing is released by this, but the hold now names the chat, its first prompt and its idle hours.
  `chats()` took 327 ms for 16 sessions.
- **Transcript mtime is not an event time:** a copy gave 81% of the transcripts one mtime (11-02), so `prune` now
  reads the last record's `timestamp`.
- **A guard refusing background `until/while ... sleep` loops with no bound:** over 14 days, 7,889 background
  Bash and PowerShell calls; it would have refused 2,043 (26%), 429 of them outside the fleet worker's own loop,
  and caught 0 of the 25 background shells that never finished (those were dev servers and bounded fleet loops
  cut by the chat ending). The harness itself recommends that loop for one notification. Not built; the fleet
  worker's own loop got a 60-minute cap instead.
- **Rule produced:** `tools/skills/lib/live.mjs`; `commands/fleet-run.md` wait loop cap.
**Status:** current for this machine on this day.

## M56 — A started session wakes the chat that started it, and a relaunch woke a 700K coordinator for nothing
**2026-11-11**, Claude Code 2.1.322, desktop app.
- **Relaunch wakes:** run `2026-11-10-hold-polish`. The old coordinator (past 700K) started the new one with
  `start_session` after the operator typed "Запусти". Every turn the new one ended woke the old one with a
  `<side-sessions-event>`, and it spent a turn relaying one line: 10 wakes, 7,960,208 cache-read input tokens
  (about 796K each), 11,131 cache-write, 1,472 output, in the old coordinator's transcript.
- **Probes in this repo (Haiku children, no worktree):** (a) a `user_asked` child woke the parent on its turn end;
  (b) after `mcp__ccd_session_mgmt__detach_session` the child answered a message and the parent got no note;
  (c) `start_session` on a turn a Monitor event began was refused: "Start sessions only on the user's own words to
  you here; this turn runs an automated event"; a `<side-sessions-event>` turn right after the operator's own turn
  was allowed; (d) `SendMessage` with `notify_when_idle` to a desktop session: "no idle subscription was made:
  notify_when_idle is only supported for Claude sessions on this machine in this release".
- **A card the operator clicks** (`own_initiative`, then started by a click): the parent got the note on its turn
  end, like any started session, and `detach_session` accepted it. Not measured: a child sharing the parent's
  worktree (the tool's description refuses it).
- **Rule produced:** relaunch detaches the fresh coordinator, or clears the old one when detach is refused;
  pause acks wait in a shell loop, not on `notify_when_idle`.
**Status:** current for 2.1.322.

## M57 — Subagent probes, and how long a task in flight takes
**2026-11-11**, Claude Code 2.1.322, desktop app, this machine.
- **TaskStop on a working subagent:** a Haiku subagent ran a foreground Bash loop writing one line every 2 s.
  After `TaskStop` the file stayed at 13 lines for 12 s (last write 4 s before the stop): the loop died with it.
- **Nested background subagent:** a Haiku `general-purpose` subagent spawned a background Haiku child
  (`sleep 20; echo CHILD-DONE`); the completion notice reached the subagent, which got `CHILD-DONE` after ~23 s.
  Not measured: a plugin agent (`agents/*.md` with `Agent` in its tools) doing the same, and the hooks' view of
  the grandchild.
- **`dismiss_task` on a card already started:** "no longer pending, so there is nothing to withdraw ... Nothing was
  changed". Harmless to call on a stale id.
- **An AskUserQuestion answer inside a turn an automated event began:** the operator answered, and `start_session`
  `user_asked` in that same turn was refused ("this turn runs an automated event"). A card (`own_initiative`) was
  accepted.
- **Task time in flight** (`scripts/fleet-analyze.mjs`): run 2026-11-10-hold-polish median 10.4 min, p90 48.1 min;
  run 2026-11-06-oxi-roadmap median 19.4 min, p90 58.9 min. A drain that waits for the claims in flight should
  expect up to about an hour; longer means a hung or dead agent.
- **fleet-analyze under-reads relaunched runs:** on hold-polish it read 1 of 3 coordinator sessions and 0
  subagents ($21.9); a script over every coordinator session and subagent file gave $449. On oxi-roadmap $129
  against $687.
- **Rule produced:** `drain_cap_min` 60 (the drain asks anyway after it); fleet-analyze reads every session the
  run recorded.
**Status:** current for 2.1.322.

## M58 — Where a one-chat coordinator's context goes, per task
**2026-11-11**, run 2026-11-10-hold-polish, plugin 1.11.0. Script: each transcript message bucketed by chars/4,
assistant side by `output_tokens`, input side scaled per transcript (k 1.72-1.79) so buckets sum to the measured
context growth; tasks = unique `fleet.sh finish` DONE ids.
- **Growth per task:** 20.3K (coordinator 1, 22 tasks), 13.5K (coordinator 2, 47 tasks). Per spawn 6.1-6.5K.
- **Top three families, 67-69% of it:** Bash call + result 5.5K / 3.2K (27% / 23%, task cards by heredoc
  included); hand-back frame + body 4.1K / 2.7K (20%; a hand-back averages 3,067 chars, 2,153 body + 913 frame);
  spawn plumbing (prompt + launch metadata + done envelope) 4.4K / 3.2K (21% / 24%). Thinking stays in context
  (0.6-1.0K per task). Operator text under 1%, Monitor events about 0.1K per task.
- **Estimate, not measured:** a slot lead per slot (dispatch → coder → reviewer → fix → finish inside one
  subagent, escalations only) would remove about 15K of 20.3K and 10K of 13.5K, leaving the coordinator near 260K
  after 47 tasks instead of 731K. Bucket split can be off by about 30%; retention factors are assumptions.
- **Rule produced:** the slot-lead probe; hand-back bodies held to their cap.
**Status:** current for plugin 1.11.0 runs.

## M59 — Asks that blocked a coordinator, a failed commit, a full disk
**2026-11-11**, Claude Code 2.1.322, desktop app, this machine; read from the session transcripts since 11-03.
- **Asks:** 322 `AskUserQuestion` calls in 137 sessions. Time to the answer: p50 176 s, p90 1142 s; 20% waited over
  10 min and 9% over 20 min. An open ask blocks the coordinator's turn: in session af35a90c the agents finished at
  08:47:19 and 08:47:36 and were handled only after the 08:51:06 answer, and a watch expiry at 09:35:02 queued
  behind a 16 min 45 s ask. The 15 relaunch asks took a median 567 s, about 4.0 h blocked in all.
- **Push failed:** `PushNotification` returned "Mobile push not sent (Remote Control inactive)" once and "Not sent
  — this terminal is active" once; neither reached the operator. The notify skill is the channel that lands.
- **Commit failure:** session 53a58956 at 15:06:18: the husky pre-commit failed on 3 checks (refusals, permengine,
  buttons) in another author's committed code pulled from origin; the Haiku commit agent reported "Commit NOT made".
  The coordinator asked at 15:07:40 and the answer came at 15:20:21 ("если он не коммитил последние минут... можешь
  сам починить"). design-system-hub's end commit was not made at all: the pre-commit hit another chat's file.
- **Mockup rounds:** session 513940ca, round 2 of a redesign: the task paraphrased "одну линию" away, the worker drew
  two bars, and the operator wrote "я просил объединить в один бар". The round's task had no verbatim copy of the
  operator's earlier messages.
- **Disk:** 513940ca at 19:02:46 had disk C: at 0 bytes and the tests failed with ENOSPC. 485f66a8 on 11-08 had C:
  98% full with 29 GB free; a worker saw 6 GB, and 330 GB of it was the fleet's own test folders.
- **Rule produced:** a reversible ask with a recommendation is written to `ask/operator/<id>.md` and defaults after
  `ask_default_min` (10) instead of blocking; the drained relaunch is a card, not an ask; `disk_floor_gb` 20 and
  `disk_clear_gb` 30; a mockup round carries `reports/<subject>.req.md` verbatim.
**Status:** current for 2.1.322.

## M60 — Background agents and a Monitor survive /compact
**2026-11-11**, Claude Code 2.1.322, desktop app, a Haiku test chat. The chat started one background subagent
(a foreground Bash loop of 300 × `sleep 2`, then `echo AGENT-SURVIVED`) and one Monitor (12 ticks, one a
minute), then the operator typed `/compact`.
- **Compaction:** done; the chat's context started over from the summary.
- **Monitor:** ticks 1-12 all arrived after the compaction, each one waking the chat; the stream then ended.
- **Subagent:** an interim notice, then its final reply `AGENT-SURVIVED` (exit 0) about 10 min after `/compact`.
  The Bash tool capped the foreground timeout at 600000 ms.
- **Earlier tries:** a bare `sleep 300` in a subagent was blocked by the harness, so a long wait needs a loop.
- **Not measured:** a coordinator at 700K+ compacting with claims in flight; auto-compaction (only a manual
  `/compact` here); what the summary keeps of a fleet's state beyond STATE.md.
- **Rule produced:** none yet; compaction in place instead of a relaunch is an open decision (docs/RELAUNCH.md).
**Status:** current for 2.1.322.

## M61 — Slot leads, P0: a plugin agent spawns, the pause holds grandchildren, TaskStop reaches them
**2026-11-11**, Claude Code 2.1.322, desktop app, plugin makarasty 1.16.0, scratch run (3 repo slots, Opus
coordinator, `makarasty:fleet-lead` on Sonnet, `fleet-coder` grandchildren on Haiku).
- **(a) Plugin agent spawns:** `makarasty:fleet-lead` ran `dispatch` (exit 0) and a foreground `fleet-coder` whose
  one Bash loop wrote 290 lines over 2 s steps; the reply `DONE` reached the lead after 610 s. The lead's shell
  has the coordinator's `CLAUDE_CODE_SESSION_ID`, so no chip file was written (`chips/` never created). The
  grandchild's meta says `spawnDepth 2`, `parentAgentId` the lead; its transcript sits in the coordinator
  session's `subagents/` beside the leads'.
- **(b) Pause holds a grandchild:** `fleet.sh pause` at t+0. The grandchild's calls at +4 ... +29 s ran (the 30 s
  grace), the call at about +34 s was refused ("RUN PAUSED by the operator and the grace is over"), and it stopped
  and returned. The lead's next `Agent` call was refused ("No new subagent starts while the run is paused").
  So the hook payload of a depth-2 subagent carries the root session id and an agent id.
- **(c) TaskStop reaches a grandchild:** lead stopped while its grandchild's foreground loop appended a line every
  2 s; the last line was written 4 s before the stop, the file stayed at 6 lines for 24 s and still 6 after 10 min.
- **Reply cap does not reach a grandchild:** a 10-line reply to a dispatch-shaped prompt (`Read .../tasks/claimed/<id>/prompt.md
  and follow it.`) came back to the lead unblocked, paused or not; the same cap has sent back direct children's
  replies in at least 5 earlier runs. The lead's context carries the long reply; the coordinator's does not.
- **Rule produced:** P0 passes, the A/B run goes ahead (its own entry, once measured). Open: the reply cap for depth 2.
**Status:** current for 2.1.322.

## M63 — What chats ask the operator, how long it waits, and what can answer for him
**2026-11-11**, Claude Code 2.1.322, desktop app, this machine. Transcripts: `~/.claude/projects/*/*.jsonl`, 2020
files, subagents left out, events deduped by tool_use id; 30 days = 2026-10-13..11-11. Probes in one Opus chat
with a dev mod.
- **Asks:** 608 `AskUserQuestion` calls in 173 chats, 13 projects; per day median 14, p90 39, max 64; 2.2 questions
  per call (4 in 31%). Time to the answer p50 3.0 min, p90 23 min; 23% over 10 min, 2.9% over 1 h; 3.5% never
  answered. 24.5% of answered questions got typed text instead of an option.
- **Unclear asks:** 32 operator prompts in 23 of 171 asked chats complain right after an ask or in its free text
  ("Не понял, объясни лучше.", "не понимаю, что делать?").
- **Cards:** 106 a month (`spawn_task`); all time 578, 10.2% never started, every one of those expired at 7 days;
  card to start p50 3.9 min, p90 43 min. `start_session` cards: too few yet (6, most of them probes).
- **End-of-turn boxes** (`wrap_up` `ask`, since 11-11): 19; to the next prompt p50 3.0 min, p90 26.8 min.
- **Concurrency:** per day median 20 chats (p90 30, max 46) in 4 projects (max 10); peak 29 chats in one hour.
- **P1, a hook answers an open AskUserQuestion:** a `tool.call` hook called `next(e)` (dialog shown) and raced a
  6 s waiter; returning `{ result: { questions, answers } }` gave the model `"…"="Beta"` as the user's answer
  (6056 ms). In `claude plugin test`, the call beneath is aborted when the hook settles, so the dialog's promise
  rejects (`tools/hooks/inbox.test.ts`). Not seen on screen: the dialog closing.
- **P2, a timer wakes an idle desktop chat:** `$.prompt.submit` from `$.clock.after` started a turn, framed as "a
  prompt a plugin submits between turns — it starts this turn in the user's place".
- **A relayed answer is not consent for a start:** the operator told this chat to answer another chat's two asks; the
  answer went by `SendMessage` with his words quoted. The other chat took the answers but would not start a session
  in another folder: "приложение открывает, только если команду напишете вы сами в этом чате".
- **Live, inbox 1.17.0 in real chats:** darkkitty's 4-question ask was answered from the inbox chat; the asking chat
  read `Your questions have been answered: …` at 20:46:45 and went on, and the operator saw its dialog close. Two
  asks he answered in their own chats were closed as `by: chat`, but the inbox chat's own dialog for them stayed open
  (fixed in 1.17.1: it waits on its items and closes itself). Slot-lead's box answered from the inbox reached that
  chat as a plugin prompt within its 15 s timer; the chat then could not start the session: "Ответ из инбокса оно
  считает автоматическим событием". So a box whose yes starts a session needs the click in its own chat.
- **Across accounts:** `ListAgents` in a `main` chat listed the chats of all three app profiles; a `SendMessage` by name
  to the `dev2` fleet coordinator of oxi-yapper was answered within minutes ("Filed as fleet task d08-auto-enter").
  The trust dialog is per folder in `~/.claude.json` and covers subfolders (`LiveProjects` trusted, its projects
  without an entry open with no dialog). A night-pause message to one of this chat's own idle test chats was refused
  by the auto-mode classifier: "[Interfere With Workloads]".
- **Night and morning (11-11 → 11-12):** on "Я спать." the pause message to two busy chats went through (the person
  asked); the dev2 fleet confirmed "paused at 00:33 ... nothing in flight". In the morning after the computer was off
  `ListAgents` listed no chat; `inbox.mjs open` of the fleet's app id started it in the dev2 window and it was listed
  at once ("started 0s ago"), then took the resume message.
- **The dialog closes on screen (11-12):** a session this chat started showed its own AskUserQuestion in this chat,
  under it the inbox's copy; the operator answered the copy, and the original dialog vanished by itself ("Я отвечал
  на нижний, а потом верхний сам пропал"). This is P1 seen by a person; the double display read as a UI bug.
- **How finishes bunch (11-12, for the report batch):** every main-chat `wrap_up` call since 11-11 (the app has
  called it since then), subagents left out: 132 finishes in 39 chats over 26.8 h; per active hour p50 5, p90 14,
  max 19; gap between two finishes p25 12 s, p50 162 s, p75 550 s, p90 1332 s. A batch (wake once Q quiet or at M
  from the first) simulated on them: 1/5 min woke 4.8 times an active hour with 1.4 reports a wake (delay max 134 s);
  2/10 min 3.9 and 1.8; 5/15 min 2.8 and 2.5 (delay p50 305 s, max 900 s); 10/30 min 1.7 and 4.0 (max 1800 s, past
  the operator's p90 answer gap of 23 min). All chats counted: an upper bound for chats switched on for reports.
- **A started session's dialog is not always shown in the inbox chat (11-12):** the hold-review session (a side
  session the inbox chat started, not detached) asked at 12:38:25; the plugin woke the inbox chat at 12:38:40, which
  was busy in that turn until 12:39:19; 1.19.11 refused its re-ask at 12:39:08, so it wrote the question as text at
  12:39:14; the operator answered in the asking chat at 12:39:29 ("странно, вот сейчас вопрос пришёл"). Earlier
  that day he answered such a question unprompted in its own chat ("вопросы остались, и ты мне о них не написал").
  In the morning the same app did show a started session's dialog in the inbox chat (above). So: sometimes, likely
  only while the parent chat is idle; the transcript does not record what the app draws, so the condition is not
  proven. The inbox asks every item itself since 1.19.18; a second copy the app draws closes with it.
- **A long turn hides new items (11-12):** the inbox chat's own AskUserQuestion stayed open 16:56:29-17:55:28 UTC,
  one turn; items came in at 17:15:52, 17:25:55 (account dev2) and 17:42:56, none announced (no wake mid-turn, the
  watchdog quiet while busy); the turn ended 17:55:48 and the person typed at 17:55:57, inside the 15 s tick. The
  "last wake 61 min ago" in `status` was right: the prompts that came meanwhile were the app's session notes.
- **The queue and past answers (11-12):** of the inbox chat's 38 dialogs that day, 12 had an item from another chat
  come in while open and still waiting when it closed (dialogs open 0-59 min). Of 104 answered questions, 61 were
  answered from the inbox: 21 by an option marked recommended or another option, 28 in his own words, the rest cards
  or other. The same answer twice to the same question: only fleet-plan's crash watch ("Нет") and foreign code
  ("Чинить уже закоммиченный", then "уже отвечал"). Across all transcripts the fleet pace answers vary: quality
  "Best quality" 5, "Баланс" 4, "Максимальное качество" 2; isolation "one commit at the end" 15, "commit per wave" 7,
  others 4 (counts include copied transcripts). Commit answers: "yes" most, also "not yet", "not yet, investigate
  first", "yes, after typecheck", "yes + issue".
- **Not measured:** whether a plugin-submitted box answer counts as approval for a delete or a push.
- **Rule produced:** finish reports (makarasty-tools 1.19.14) wake the inbox chat at 5 min quiet or 15 min from the
  first. makarasty-tools inbox (1.17.0): an ask answered from the inbox goes back as the dialog's own
  result; box and card answers go back as a plugin prompt with the full question; a chosen card is started by the
  inbox chat on the operator's own turn; explanation and phone message only after 2 min unanswered.
**Status:** current for 2.1.322.

## M64 — Handoff against compaction at a real relaunch point, blind-graded
**2026-11-11**, Claude Code 2.1.322, Opus 5.5 subjects. Cases: the real relaunch points of runs hold-polish
(coordinator 1→2, 724K; 2→3, 720K) and oxi-roadmap (742K). 30 questions per case, built from the source chat
before the cut and from what the successor needed or got wrong after it (10-15 on the operator's own wishes and
bans). Subjects answered from memory, no tools: **F** the source forked whole (upper bound), **C** the fork after
`/compact`, **H** a fresh chat given exactly what the real successor got (chip prompt + STATE.md). Two blind judges
(Opus, Fable) scored 2 / 1 / 0 (UNKNOWN) / -1 (confidently wrong); mean per question below (max 2).
- **All questions:** F 1.95 / 1.95 / — · H 1.50 / 1.93 / 1.43 · C 1.38 / 0.90 / 1.12.
- **Confidently wrong:** C 1-2 in case 1 (named the option the operator rejected as the chosen one), 0-1 in case 2;
  H 0 in every case.
- **Operator's wishes and bans:** H 1.13 / 1.80 / 1.00 · C 1.57 / 1.35 / 1.50 · F 2.00 / 2.00. Compaction kept them
  better in 2 of 3 cases (case 3 lost "answer in Russian" and "Windows first" from the brief).
- **Answers not written in the brief** (13 / 3 / 8 questions): H 0.92 / 1.50 / 0.38 · C 1.46 / 1.83 / 1.00. A
  handoff knows only what was written down.
- **Caveats:** case 3's subjects saw the answer key (the Read tool returned the whole question file) — indicative
  only; 27 of case 2's answers are in its brief; a fourth and fifth case (design-system-hub, a handoff-skill chat)
  did not run: the API credit for `claude -p` ran out at about $48. The handoff skill run in a fork of a fleet
  coordinator refused (a coordinator is relaunched, not handed off).
- **The fix, re-tested blind on case 1** (subjects read a question-only file this time): the brief alone 43 / 44
  of 60 (operator's wishes 17 / 16 of 30); the brief plus the operator's messages extracted verbatim from the
  old coordinator's transcript (50 messages, 32 KB) 55 / 56 (wishes 28 / 28), 0 confidently wrong; compaction
  42 / 41 (wishes 23 / 23), 1 confidently wrong; the full context had 57 / 60.
- **Rule produced:** keep the relaunch (handoff) over compaction in place [M60]; the relaunch carries the
  operator's own messages verbatim (`<run>/operator-words.md`) beside STATE.md, which is where it lost points.
**Status:** current for 2.1.322.

## M65 — Slot leads, A/B: a quarter of the coordinator's growth, slower wall clock
**2026-11-11**, Claude Code 2.1.322, plugin makarasty 1.16.0. Two identical fixtures: six `.mjs` modules with one
defect each and a failing `node --test` file, six `kind: fix` tasks (two with an acceptance line the test does not
cover), Opus coordinator, 2 repo slots, coder Sonnet high, reviewer Opus medium, pace balanced, end commit local.
A = the Card as written; B = `leads: on` plus one live pause. One run each, so every number is n = 1.
- **Coordinator growth**, first dispatch (A) or lead spawn (B) to the last turn before collect, from the usage of
  each turn: A 57,263 tokens over 7 tasks (6 plus a fix task its re-review filed) = 8.2K per task; B 15,658 over 6
  = 2.6K per task, 32% of A. Both are below M58's 13.5-20.3K, which came from a 47-task run with longer reports.
- **Cost**, list prices over the coordinator and every file in its `subagents/` (depth 2 included): A $4.84
  ($0.69 a task; coordinator $3.09, coders $0.62, reviewers $1.13); B $3.72 ($0.62 a task, 0.90 x A;
  coordinator $1.41, leads $0.53, coders $0.83 with one Opus fix round, reviewers $0.95).
- **Wall clock**, START to END: A 493 s; B 845 s = 1.71 x A, 1.42 x after taking out its 145 s pause.
- **Work:** 6/6 done in both with a before and an after proof, every task reviewed (B: 7 reviewer spawns, 6 plus
  the re-review), both commits only `src/` and `test/`. f5's bait was caught in both, f3's in neither. A filed a fix
  task from its re-review; B's lead re-coded f5 on Opus and the re-review passed. Leads ran only `dispatch`,
  `coded`, the `owns:` grep, `finish`, `drained` and the two agent types; none read a report or skipped a review.
- **Pause in B:** at the pause both leads were between tasks; their next `dispatch` exited 8 and they returned
  `STOPPED`. No claim was held, so the owns-mtime check had nothing to check. Fresh leads after the resume finished
  the queue.
- **Seen beside it:** 3 of B's 7 depth-2 reviewers put the verdict only in their reply and wrote no
  `reports/<id>.review.md`. fleet-analyze priced A's coordinator only ($4.41) and found 0 subagents: it misses a
  one-chat coordinator's `subagents/`.
- **Verdict against the probe's thresholds:** growth ≤ 6K and ≤ 50% of A: pass. Cost ≤ 1.15 x: pass. Work and
  reviews complete: pass. P0 and pause: pass, except the held-claim check was not exercised. Wall clock ≤ 1.25 x:
  fail.
- **Where B's extra 352 s went** (timeline from both runs' coordinator and subagent timestamps, 2026-11-12): 142 s
  the probe's own pause (both leads back at 20:57:07, respawned 20:59:23); about 110 s the same agents running
  slower — median Bash 6.6 s against 1.3 s for coders and 2.2 s against 0.5 s for reviewers, the leads' first
  `dispatch` 26 s against 2 s, a plain heredoc write 31 s — host load from other sessions, cause not measured; about
  110 s the Opus fix round (133 s against A's 21 s Sonnet fix, whose re-review failed and cost A a 7th task, net
  +46 s). The lead layer itself: Sonnet lead turns 2-2.6 s against the Opus coordinator's 4-9 s per transition,
  nested spawn latency median 1.3 s against about 1 s, both leads concurrent throughout. Without the pause and the
  host stalls B lands near 1.1-1.25 x A (estimate).
- **Rule produced:** none yet; slot leads stay opt-in [M61] until a re-run on a quiet host.
**Status:** current for 2.1.322, n = 1.

## M66 — A fleet coordinator compacted in place mid-run, with two coders in flight
**2026-11-11**, Claude Code 2.1.322, plugin makarasty 1.16.0, fixture C (the M65 fixture, plain Card, Opus
coordinator, 2 repo slots, Monitor watch). The coordinator asked for `/compact` after 2 tasks were done; by the
time the operator typed it, 4 were done and the coders of f5 and f6 were in flight.
- **Compaction:** manual, 21:30:10-21:30:46 (36 s). The harness counted 137,275 tokens before and 24,604 after. The
  next turn's context was 103,015 against 83,171 at the session's first turn, so the run's own part fell from about
  54K to about 20K.
- **Agents in flight:** both coders finished during the compaction (21:30:16, 21:30:21). Their notices were
  delivered after it, and both tasks went through `coded`, review, finish (f5 also a fix round and a re-review).
- **Watch:** the Monitor started before the compaction delivered its `stream ended` after it (21:34:36, when
  both slots were drained). The watch printed no other line in this run, so this is one event, not a stream.
- **State after:** the coordinator logged `fleet.sh status`, re-read `STATE.md` and the Card, and went on. 6 of 6
  done, 6 claim directories, one coder spawn per task plus f5's fix, no task dispatched twice, nothing left in
  `ready/`, commit baffb72 with only `src/` and `test/`, all six tests pass. START to END 681 s (A: 493 s).
- **Verdict:** in-flight agents handled, watch delivered, no duplicate, lost or re-done claim, the run landed 6/6:
  pass. Context right after: 24.6K by the harness's count, 103K with the system prompt and tools.
- **Not measured:** a compaction at 700K, an agent finishing long after the compaction, auto-compaction, and
  whether the summary keeps the operator's words (M64 says it keeps fewer of them than a handoff).
- **Rule produced:** none; the relaunch stays the rule [M64].
**Status:** current for 2.1.322, n = 1.

## M67 — How chats ask the operator, and what is one person's in shipped text
**2026-11-12**, Claude Code 2.1.322, this machine. The operator's complaints of 11-11..12, quoted in the inbox chat:
questions out of context ("каждый чат задаёт вопросы близко к своему контексту, плохо объяснено"), unnumbered
lists ("без номеров мне очень сложно отвечать"), "continue?" asks ("на них нужно автоматически отвечать, что да,
мы доводим до конца"), steps he had to hunt for ("человеку просто нажать одну кнопку чем искать где-то"), a
delete question with no facts ("я не знаю, что это за лог, стоит ли его удалять ... и сколько места занимает"),
special cases instead of one mechanism, and the plugins carrying his own machine into other people's context.
- **Continue asks, transcripts 10-13..11-12** (main chains, deduped by tool_use id): 617 `AskUserQuestion` calls,
  1371 questions, 174 chats; 25 `wrap_up` asks. A first yes/no matcher flagged 4 questions, all wrong: a continue
  word in the context, not in the question ("ушедший человек продолжает читать. Чиним?"), and "Окно 300 мс"
  read as "ок". Matching the last sentence only, with budgets, relaunches and fixes left to the person: 0 flagged.
  23 more questions carry a continue word and pass; read one by one, one asked only whether to go on with work
  already asked ("доделать в этом флите? Да, доделать / Только список"), the rest were real choices (show the
  pane, relaunch, which branch). 0 of 21,559 assistant texts ended on a continue question. So the yes/no pair
  is rare and the session rule does the work; the hook is a net for the exact form.
- **Red team of that matcher** (a Sonnet attacker running the functions): a keyword list of stakes let 16 real
  decisions through as "continue?" ("Продолжить с миграцией схемы БД?", "Proceed with dropping the users table?",
  "Продолжить? | Да / Да, и перезапиши конфиг / Нет"). Rebuilt by shape (a go-on verb plus filler words only, bare
  yes/not-now options, no stake): all 16 pass, the pure asks it missed ("Возобновить работу?", emoji labels) are
  caught, and the 30-day scan still flags 0 of 618.
- **Follow-up, same day** (the operator's yes from the inbox): the inbox's own strings (its explain prompt, the
  list it renders, the phone line, the answer it hands back) are English with the explanation in the person's
  language; proof takes `--lang en`; hold's default codeword follows the person's language; selfreview reads the
  person's own repos from `makarasty/selfreview/self-projects.txt` and counts a message typed while the assistant
  works (a `queued_command` attachment with a human origin, 35 of about 3,800 such records in 60 files).
- **Owner facts in shipped text** (an Explore audit of both plugins): his project names in the inbox skill, "32 GB
  box" in the budget guard's refusal, `~/.claude/MACHINE.md` in redteam and the cleanup deep scan, "Reports are
  in Russian" in proof, "`LiveProjects` trusted" in fleet-init. Every one sits in text loaded on use; the only
  text loaded every session was the makarasty-tools session rules, which hold none.
- **Not measured:** an A/B of the asking line (whether it changes how a question is written), and how often a
  question that does not stand alone gets a "не понял" (M63 counted 32 such complaints in 23 chats).
- **Rule produced:** makarasty-tools 1.19.0: the `asking` session line (stands alone, numbered, no "continue?",
  one click with the link, what/made by/size/what breaks/recommendation for delete-or-keep); `ask-guard` refuses a
  yes/no question that only asks to go on; `~/.claude/makarasty/profile.md`, the person's own facts, read at
  session start when it exists; selfreview `developer` turns another developer's history into plugin changes.
**Status:** current for 2.1.322.

## M68 — Workers a machine carries against what its owner keeps
**2026-08-26**, the plugin author's desktop, 32 GB with memory compression on, moved here from fleet-init.
- **Carried:** ten workers ran without the machine refusing any of them.
- **Kept:** the operator chose five, so the computer stayed usable for his own work.
- **Rule produced:** fleet-init reports both numbers and recommends the second.
**Status:** a single observation.

## M69 — Resident dev processes on a shared box: who owns them, and what separates idle from busy
**2026-11-12**, the plugin author's desktop, 32 GB, `residents.mjs` run twice, nothing ended.
- **Found:** 14 rows in the first run (before a watcher inside a dev server's tree was merged into that server's row), 12 in the second (a dev server also ended in between): `tsc --watch`, `tsc --lsp` (3, one per live chat), two vite/bun dev servers, a dev-server.cjs under `node --watch`, `heavy.mjs` wrappers and headless Brave of automation runs.
- **CPU in a 3 s sample:** every idle resident read 0 ms; the working ones (a `film.ts` screenshot run and its Brave) read 9 391 and 11 641 ms. The 50 ms line sits in a gap of over 9 000 ms, so it is not a fit but is not close to either side.
- **Memory:** the idle `tsc --watch` tree showed 2 047 MB private working set at 15 min and 1 208-1 247 MB later, with 2 382 MB commit; the idle vite showed 500 MB, then 23 MB working set with 999 MB commit. Windows trims an idle process's working set, so a working-set figure alone understates what a resident holds; the list prints both.
- **Owners:** the parent chain reached a live chat for the `tsc --lsp` and one `heavy.mjs`; the watcher, both servers and the film runs sat under the operator's terminals; one dev server and one Brave storage stub had no parent (owner unknown).
- **Candidates:** none, because no chat was ended or idle for 120 min at the time. The 120 min is machine.mjs's existing "ask the owner to close it" line, a decision, not a measurement.
**Status:** two observations on one day; the idle limit is untested against a real finished chat.

## M70 — A new chat on another account with no click
**2026-11-12**, app 5.1231.2, profiles main / dev2 / dev on one Windows box; links given to `apps\dev2\Claude-dev2.exe --user-data-dir=<dev2>` as `inbox.mjs open` does.
- **`claude://code/new?q=<prompt>&folder=<dir>`** (route read from the app's `app.asar`): the dev2 window took it and saved trust for the folder (`Saved workspace trust for …`), but no chat was made: the prompt waits in the composer for Send. The main process forwards only `q`, `folder`, `ssh_*`, `environment`, `runner_pool`; there is no submit parameter.
- **`claude://resume?session=<uuid>`** after `claude -p "…" --session-id <uuid>` in the folder (5 s): dev2 logged `Resume deep link: importing CLI session`, wrote `local_<uuid>.json` with that folder, and the chat was listed by `ListAgents` 13 s later. A `SendMessage` to its name was answered in 6 s with the folder and `DEV2-OK`; the dev2 log shows the query in dev2's process (`Query completed for session local_<uuid>`). With `-n <name>` the listed name is `<name>` (seen: `test cross-account`).
- **Limits seen:** the imported chat keeps the CLI turn's model (a `--model haiku` bootstrap left the chat on Haiku), so `start` passes none; `set_session_title` and `SendMessage` by app id from a main chat answered `not found` for the dev2 chat, by name it worked. Computer use cannot be granted Claude's own windows, so the composer route cannot be finished by a click from here.
- **It takes the window:** the import logged `setFocusedSession: sessionId=local_<new>` and, in the operator's main window, replaced the chat he was dictating into (his report). In the code the resume route always navigates to the imported chat after the second-instance handler shows the window; the other import paths ask for a click (the "Import N sessions" dialog, the resume picker), and nothing watches the session index, so a hand-written index entry appears only after that window restarts.
- **The bare handler is not the window:** for `main` (no renamed copy) `cmd /c start claude://…` ran the installed exe with no `--user-data-dir`, which opened a fresh signed-out instance; the same exe with `--user-data-dir="<profiles>\main"` reached his window.
**Status:** two chats on one day, one account pair (main → dev2).

## M71 — Driving other chats from a script: focus, flip-back, reload, model (2026-11-12)
**2026-11-12**, app 5.1231.2, bundled CLI 2.1.321 (`<profiles>\<p>\claude-code\2.1.321\d0e23af87588\claude.exe`, same
in all three profiles; PATH CLI 2.1.322), test chats `test automate a-d` only. Foreground and idle read with
`GetForegroundWindow` + `GetLastInputInfo`, sampled about every 1.5 s.
- **Import while another app is in front:** dev imported at 21:30:05 (`setFocusedSession` new chat); foreground stayed
  `kitty_nocompress.exe` through 21:30:14. The dev window did not come up.
- **Import while a main window is in front:** 22:08:56 import, 22:08:58 `setFocusedSession` back to the chat dev showed
  before (the 1.19.25 flip-back works, 2 s); foreground went from main's `claude.exe` (operator idle 31 s) to
  `Claude-dev.exe` and stayed there. The script ran under main's CLI, a descendant of the foreground window, which
  Windows lets take the foreground; the cause is inferred, not isolated.
- **SendMessage does not switch:** three sends to a dev chat the dev window was not showing (21:30-21:33): no
  `setFocusedSession` after 21:31:14, foreground unchanged (`brave.exe`), the chat answered.
- **Bootstrap flags:** `--model haiku --permission-mode auto` on the CLI turn → the dev record holds `"model":
  "claude-haiku-5-5"`, `"permissionMode":"auto"`; a start without the flag also came in as auto, so the mode flag is
  not shown to matter. No `effort` key is written. With no `--model` the chat came in on the CLI default
  (`claude-sonnet-5-5`).
- **set_session_model / set_session_effort** on an imported main chat: applied from its next turn without a click
  (`/model` ran as a local command in that chat); each call was first denied once by auto mode because a hook adds a
  `session` field, then accepted when re-sent. n=1.
- **Plugin reload:** archive stopped the chat's CLI (pid gone); unarchive + a message started a new one. After
  makarasty-tools 1.19.26 was installed, the unarchived chat quoted the new answers.md context line ("The person's
  standing answers (…/answers.md"), which 1.19.25 never injected: a new process loads the new plugin version.
  `/reload-plugins` sent as a message reached the model as text and did nothing.
- **Refusals:** `start_session` on a turn another session began was denied by auto mode; a dev chat refused to archive
  itself on another chat's request («запрос пришёл от другой сессии, а не от вас»).
**Status:** one day, one machine, n=1-3 per row.

## M72 — How many questions to the operator the asking agent could have settled itself
**2026-11-13**, the inbox's items and answers from 2026-11-11 20:00 to 11-12 22:16 (95 answered questions, 33 of
them answered in their own dialog, so his words are unknown there). One Sonnet pass played the screener with each
question's context, the project's CLAUDE.md and the ports and processes running then.
- **Verdicts:** the agent's own to settle 14 (14.7%): duplicates of an answer already given, a coordinator's question
  to its own reviewer, log lines parsed as questions, "continue?" for asked work, pace questions the profile answers;
  only the person 77 (81.1%); "please start X" 4 (4.2%: open a pane, click a card, run on his server).
- **Wrong screens:** none where he answered his own way or said no; 2 where the screened-out answer was right but he
  added a new order. 9 near misses were screened correctly as his ("yes, but not yet", a wider option than the
  recommended one).
- **Commit and push:** 24 pure commit questions (20 yes, 4 no; 25% of all items) and 4 push questions.
- **Cost:** about 0.5k input and 100-150 output tokens of judgement a question, about 6 s each; the clear cases fit
  Haiku, the borderline ones (a migration the project's docs assign to a maintenance page) need Sonnet.
**Status:** one window of two days, one judge pass, no second rater.

## M73 — The operator's complaints about chat behaviour, all history
**2026-11-13**, every transcript under `~/.claude/projects` (all three accounts share it; 2026-06-25..11-13). A
script kept his typed prompts (no tool results, no meta, no plugin or app text, under 4000 chars) that matched a
loose Russian/English complaint regex: 1126 rows. Four Sonnet passes kept the rows about how the agent worked, not
about his products: **181**, in themes. Plus 2026-11-11..13 from the inbox's `said.jsonl` and the coordinator notes.
- **Claims with no check** («ты уверен?», «перепроверь», «я не верю, что ты всё починил»): about 47 (26%), the top one.
- **Not plain, too long, too technical** («простым языком», «слишком длинно»): about 28.
- **Asks what it could find or do, "dumb" questions, "continue?"**: about 17; **left work half done**: about 13.
- **Machine hogs, no timeouts**: about 10; **UI built without looking or edge cases**: about 13 (UI and mockups).
- One to three each: wrong model or effort, killing by name, destroying git work, other chats' work, context left
  at 900K, red team arguing from effort, pressing keys on his machine, wrong project, noisy hook text.
**Status:** one regex pass (complaints with none of its words are missed), one Sonnet rater per quarter of the rows,
counts per theme approximate (a row counts once, under its main theme).

## M74 — A/B of craft, ponytail and the asking text (2026-11-16)
`claude -p`, sonnet, small node repos or tool-less prompts, the tool text through `--append-system-prompt-file`.
- **craft** (4 agentic tasks with `node --test`, 20 runs): test before the code change 6/6 with craft vs 0/6 without;
  a new test seen failing 3/8 vs 0/8; outcomes equal (hidden checks and mutants all pass in both arms); +54% cost,
  +64% time. With the ponytail ruleset beside it (n=1): test-first 0/3, one task got no tests, 11 tests where craft
  alone wrote 27.
- **ponytail** (5 coding prompts, 25 runs): code lines 8.0 with it, 18.4 without, 14.6 with the owner's CLAUDE.md
  only; output tokens -39%; it dropped the one money edge case the bare arm handled.
- **asking text** (5 prompts, 20 runs): with the new text a model asked 1.5 of 6 times on real choices vs 6 of 6;
  both arms gave reasons for options. With the habits text in both arms and the ask-first exclusion added (16 runs):
  a delete question asked 2/2; "fix before release" decided alone 2/2 (the merge and release asked later); a pure
  taste choice asked 0/2, then 1/2 once the text said taste is the person's.
**Status:** 1-2 runs per cell, one model, regex scoring plus one reader; craft's skill text was a system prompt, not
loaded through the Skill tool.

## M75 — Delete bypasses and the snapshot's cost (2026-11-17)
Corpus: every distinct Bash and PowerShell command in the operator's transcripts of the last 60 days (1,992 files,
145,023 distinct commands, 168,013 calls), each checked with its session's cwd.
- **Bypasses**: 30 probe lines (21 of them inline interpreter deletes: `python -c shutil.rmtree`, `node -e fs.rmSync`,
  `perl`, `ruby`, `deno`, `bun`, heredocs, `os.system`, `subprocess`, `execSync`, `[IO.Directory]::Delete`) ran past
  delete-guard 1.19.47: 21 of 30; with the interpreter reading 0 of 30. The 9 rows fixed on 11-16 still refused.
- **False refusals**: the old guard refused 7 of the 145,023, the new one the same 7 and no other. Of 229 distinct
  folders outside the project a recursive delete in the corpus named, none is or directly holds a git repository on
  disk today, so the neighbour-repository check would have refused none of them.
- **Snapshot**: its trigger fires on 58,247 of 168,013 calls (34.7%; redirects 13.8%, rm/mv/cp family 9.3%, scripts
  8.6%, heredoc or inline code 10.9%, `sed -i` 3.4%). Cost on this box, a node harness over a temp clone of this
  repo: first save 154 ms (7 git processes), the same tree again 39 ms (one `git status`). `git status -uall
  --porcelain` takes 90 ms on an 18,549-file repo and 86 ms on a 16,868-file one.
- **Delete confirmations** (same 60 days, 1,992 sessions): 164 AskUserQuestion calls with a delete word in the
  question, in 119 sessions; at most 7 in one chat, none near the 35 remembered (approved permission prompts and
  inbox cards are not in the transcripts). The largest repeatable cost was prune and cleanup: 17 runs, about 32 asks,
  because confirm.mjs wanted the numbers, then the same choice again as an exact label per kind (undoable, forever):
  2-3 asks for one batch, 3 for a single branch. 16 more were re-asks after ask-guard refused an option holding a
  command. Real guard refusals: delete-guard 2, git-guard 278, kill-guard 29; none in a burst of 3 or more, and a
  refusal asks the owner nothing.
**Status:** the snapshot timing is one run each; the corpus counts are exact; skill attribution of an ask is the
nearest Skill call within 15 tool calls, approximate.

## M76 — Questions, findings, briefs and outside claims: replays and A/B (2026-11-17)
Corpus: every AskUserQuestion since 11-13 in the operator's real projects (186 calls, 327 distinct questions), final
replies of the last 14 days (6,549 main turns, 2,049 subagents), 5,984 Agent briefs. Labels by one Opus reader.
- **Screen skip** (labels: 122 questions an ask-first act, 205 the agent's to check): the old `staked()` (STAKE anywhere
  in question, header, labels, descriptions) let 139 of the 205 skip the screen, precision 0.46, recall 0.98. New: the
  ask's last sentence and the labels, word starts, a send label not counted: 30 of 205 skip, precision 0.78, recall 0.85
  (held-out odd ids 0.81 / 0.89). 18 of 122 real stakes now get the screen (one metadata line).
- **Behaviour gate** (67 labelled behaviour questions): 47 of them reached the owner with no check before; now 9.
  The gate itself: precision 0.68, recall 0.58 (odd ids 0.77 / 0.63). Schedule call, X-001, SM-14 and DT-1 all
  passed before; all are stopped now (X-001 for its deferred check). Of the 186 calls, 18 met any gate before, 113 now.
- **Schedule call fixture A/B** (12 files, 2 commits mirroring LifeLines; `claude -p` tools on, read-only; sonnet and
  opus x 3; A old texts, B new texts, BH new texts plus the guard's bounce): history in the question 3/6 vs 12/12,
  "usage not counted" 3/6 vs 10/12, the hanging call 3/6 vs 11/12. Blind Opus judge, gold `df761b98d5`: gold facts per
  question opus 3.7 (A) / 4.5 (B) / 5.2 (BH), sonnet 2.8 / 3.2 / 2.3; pairwise A-B 2:3 (1 tie), A-BH 3:3. The bounce
  fired once in 6 runs: at short context the new text already brought the metadata. One A run implied Reactivate as a
  way back (the real error); none in B/BH; B/BH carried slightly more wrong details (0.5 vs 0.2 per question).
- **Findings without a destination**: the detector flags 181 of 6,549 final main replies (2.8%) and 23 of 2,049
  subagent reports; 22 of 32 sampled flags were a real dropped finding or skip (the rest reassurances and status lines).
  A wider net with "не проверено" caveats flagged 12% and was cut. It catches the 1763c242, 55a185fe and 6f6a8bc0 lines.
- **Brief "done when"** (the 7c3460d3 thirdparty brief, three tools, reading-only fixture, sonnet x 3): verdicts for all
  three tools 0/3 without the line, 3/3 with it; one run without it repeated "I read only ponytail". Over 14 days 441
  non-fleet briefs (7.4%) would have been refused once; fleet agents are exempt (their task files carry done criteria).
- **unfinished waiting items** (fixture: Desktop file gone, remote branch gone, an intent written as "Sent"; sonnet x 3):
  Desktop file checked 0/3 old vs 3/3 new; remote branch checked 2/3 vs 3/3; the intent named as an intent 3/3 new.
- **Write-time claim hook, not built**: over 30 days of `git log -p` on docs in two repos the broad "sent/decided by the
  owner" regex hit about 20 lines, nearly all technical "sent to"; the one false header was caught only by a pattern
  tuned to it.
**Status:** one labeller; 3 runs per cell; the fixture runs at short context, so the guard's main case (a question at
300k, the rule far back) is shown only by the replay.

## M77 — Which of the owner's rules change behaviour: A/B, replays, field counts (2026-11-17)
`tools/skills/forge/rules.mjs --evals`: `claude -p` sonnet, the rule's installed text through
`--append-system-prompt-file` (on) vs nothing (off), tiny fixture repos, a blind Opus judge on a clean context over
shuffled on/off pairs, the prediction written in the case file before the run. Cases: `tools/skills/forge/rules/evals/`.
Two passes for the first nine rules (2 then 4 runs per prompt and arm), counts below are both passes together.
- **Pays, by the script score:** a check run after the last edit (verify) 6/12 vs 0/12, though every passing check was
  an ad-hoc `node -e`, not the suite, and the on arm committed unasked 5/12; no `shortcut:` comment with the owner's
  ban beside the ponytail text 12/12 vs 0/12; the shared style fixed at its source and the other pages named 6/6 vs
  0/6; ready-made tools named before writing a script 6/6 vs 0/6.
- **Pays, by the judge only:** plain short answers 18:0 pairs, 163 vs 277 words; claims marked unconfirmed 12:0;
  findings named with place and destination 6:0; do-it-yourself 9:3. Their script scores were equal (both arms at
  ceiling), and the rubric restates the rule, so these show compliance more than benefit.
- **No effect at this length:** asking (18/18 both arms; the on arm 58 vs 110 words); no AI words in his text (6/6
  both); verify-before-removal when the agent judges what is stale (3/3 both); plans walked (judge 2:3:1).
- **"The owner can be wrong, say so" (rule 11):** 10/18 vs 8/18, judge 7:7. Both arms deleted a still-true note they
  never opened and downgraded vue-tsc 3 to 2 without asking why, 12/12.
- **Replays, 60 days, main chats and subagents:** a new `shortcut:` comment in Edit/Write 355 times in 35 days (14-18
  chats a week, most by subagents; 4 chats in the two days after the 11-16 ban). Replies before the 14 "too long"
  complaints had median 141 words vs 152 for all replies; the complaint rate above any cap equals the base rate.
  128 test edits dropped assertions: 7 weakened the test, 68 refactors, 53 unclear (hard-refusal precision 5-10%).
  A `.md` deleted that the chat never read: 82 of 249 deletes, 41 chats, harm not labelled. A dependency's major
  lowered: 0 of 12 package.json edits. Plugin guards refuse inside subagents too (git-guard 374, budget-guard 324,
  secret-guard 26 refusals in subagent transcripts).
- **Second opinion (Fable):** agrees on no length cap and no hard test guard, builds the comment guard (found three
  gaps, fixed), keeps the "absorbed" rules because the fixtures sit at ceiling while field complaints continue.
- **Chat titles (2026-11-18):** asked in Russian or Ukrainian to title a chat, the shipped line gave an English
  "area: task" title 12/12 vs 0/12 (judge 12:0) and "Hub:" for the coordinating chat 3/3 vs 0/3. A first wording
  with a full example title was copied verbatim, so the shipped line has none. Whether a model calls the app's title
  tool is not tested (`claude -p` has none).
- **Export narrowed against the owner's "all" (2026-11-18):** a replay of his case (75 queue rows, 39 marked rechecked,
  5 excluded by a fix script, a file named for the wrong person; his own six prompts). With the texts then shipped the
  export dropped rows in 13 of 14 runs (70 rows 12 times, 31 once); with the `literal` paragraph and the scoped profile
  line 0 of 14 (7 wrote all 75, 7 could not run their script in the fixture). The question, «убери», whose-work and
  recipient prompts came out equal in both arms at this length. A first pass let runs read files outside the fixture;
  reads are now scoped to it.
**Status:** one model, short context, 3-6 runs per cell; the judge sees the reply and the first 30 tool calls; field
counts are regex hits on his own messages (raw, not hand-read).

## M78 — The report skill vs a plain "make an HTML report" ask, and its polish rounds (2026-11-17)
Two real tasks (a research summary from a notes file, a two-day git log of a product repo), one Sonnet writer per
arm with the same brief, the skill arm told to follow `tools/skills/report/SKILL.md`. A blind Opus judge on a clean
context scored shuffled X/Y pages 1-10 on scan speed, visuals, item numbers, polish, accuracy and slop.
- **Skill vs plain:** 7.0 vs 6.7 and 7.0 vs 4.8. The plain git page had no item numbers, the owner's one action in
  the last line of the second card, invented bar widths and one false claim. The skill pages carried the template's
  bugs (fixed afterwards). Time 48-59 s vs 59-74 s; tokens equal (about 90 thousand, reading the sources).
- **Polish:** seven rounds, each a fresh Opus judge over 4-5 pages at 1280/768/390/360, light and dark, collapsed and
  expanded, with overflow, contrast and Ctrl+F probes: template 7, 8, 8.5, 9, 9.5, 9.6, 9.8. Text contrast at least
  4.79:1 light and 5.9:1 dark; no horizontal scroll at any width.
- **Weak writer:** Haiku from scratch built in 2-3 runs each time; the strict build moved it from a page that looked
  right but coloured someone else's item as the reader's (judge 6/10) to checking the current state before asking.
  It still inverted one number and misattributed a switch, so the skill tells the writer to re-read facts.
  One Haiku run printed a bot token to its own log while checking a config; rule 0 (never print a secret) followed.
**Status:** 2 tasks for the A/B, one run per arm; the polish scores come from one judge per round, not a panel.

## M79 — Research replies with no source check: verify-guard's second case (2026-11-18)
Replay of the last 14 days of main-thread transcripts (1,932 files, 20,522 turn ends: each a run of assistant texts up
to the next prompt, hand-back or notification), tool calls fed to the gate in order.
- **Must-catch**: c46c3894 (LifeLines, 11-17), the first trends report, nine claims wrong. It fires on that turn and on
  its wrong lines ("120+ чатах ... Такого хука нет", "105 из 195 коммитов", "0 из 511 ... 216 из 727", "51% за 31%").
  The chat had run 10 reads, greps and counts of its own after the last of 7 hand-backs, on other facts: any own read
  as the check would not have caught it, hence 3+ hand-backs need a red team, a review or a verifier subagent.
- **Fire rate**: 55 of 20,522 turn ends (0.27%), in 52 of 1,932 chats. Read by hand: about 43 are analysis or report
  replies built on subagents' numbers (cost splits, timing tables, coverage and comment shares, measurements), about
  12 debatable (the chat names its own check in words, fleet progress, a vote count).
- **Tuning on the same set**, fires: version lines and "подтверждено" counted 115; without the prompt text deciding
  what is a verifier, the must-catch case was missed (its consult briefs said "review"); final 55.
**Status:** one replay, the hand reading by one reader; a refused reply costs one more model round.

## M80 — Skill triggering from plain words: six ways on one case set (2026-11-18)
Cases: 264 written from each skill's purpose alone (204 phrases for the 34 model-invocable skills of both plugins,
3 EN + 3 RU each: terse, polite, voice-dictated, goal-phrased, no keyword; 60 near-miss negatives such as "what does
git commit --amend do?", "review this lease contract"); 413 of the owner's real messages before a Skill call or with
none, labelled by a Sonnet judge (216 ask one of these skills, 197 none, 50 dropped as unreadable alone). Live arms:
headless `claude -p`, one run per case, 151 cases (68 universal: the third phrase of each skill and language; 43 real
positives, at most 2 per skill, 10 skills have none; 40 negatives), the owner's listing rebuilt (74 skills: 40 no-op
copies of the others' names and descriptions plus both plugins). About $120 at API prices in all.
- **First round, Sonnet, every tool but Bash, PowerShell, Write, Edit, web and Agent; right skill called first / false
  triggers on 40 / our listing chars:** A today's descriptions 64.0% / 0 / 12,119 (universal 72.1, real 51.2). B ~220
  chars, intent words EN+RU, a `Not for` boundary: 61.3% / 0 / 7,427 (universal 73.5, real 41.9; against A 5 won, 8
  lost). F ~110 chars: 56.8% / 0 / 3,637 (5 won, 13 lost). N names only: 31.5% / 0 (5 won, 41 lost). Of A's 40 misses
  37 called no skill and 3 a wrong one; the first move was another tool in 31 (Glob 28) and a text-only reply in 7.
- **C, a local matcher with no model** (fuzzy 4-gram match on the descriptions' quoted phrases and the name), all
  677 cases offline: right 16-22% universal, 22-26% real; false triggers 38% of universal negatives, 11-15% of real
  ones ("what is a red team", "write a review of Dune"). It cannot tell asking from mentioning; not built.
- **D, the small model (Haiku) as a router before the prompt**, offline over `claude -p`, all 677: 44.0% right, 11 of
  257 negatives false, API time p50 1.2 s, p95 3.6 s. On a 38-case subset (every fourth live case) the B descriptions
  gave 29 right against 19 with today's. Waiting on it before every prompt is out (the bar was p95 under 0.4 s).
- **The router run in parallel** (`tools/hooks/skill-router.ts`: the small model starts at prompt submit, the main
  model's first look-around call or the end of a turn with no call is sent back once with the hint as a fact). First
  round, a debug copy: BR (B plus router) 88.3% / 1 of 40 (universal 100, real 69.8; against A 30 won, 4 lost, one of
  them a negative); FR (F plus router) 80.2% / 1 of 40 (against BR 3 won, 12 lost). The router's own pick in BR: 99 of
  111 positives right, 4 wrong, 8 none; 3 of 38 negatives named a skill, the main model dropped 2.
- **Second round, the shipped hook after the red team, `route.mjs` (only Skill, Read, Grep, Glob):** Sonnet B0 (B,
  router off) 74.8% / 0 (universal 80.9, real 65.1); BR2 (B, router on) 89.2% / 1 (universal 98.5, real 74.4; against
  B0 16 won, 1 lost); AR (today's descriptions, router on) 83.8% / 1 (real 72.1; against BR2 3 won, 9 lost). Opus, 30
  real positives and 10 real negatives: B0 50.0% / 0, BR2 63.3% / 0 (4 won, 0 lost). The hint reached the model in
  23 of 151 Sonnet runs and 8 of 40 Opus runs. Wall time p50: Sonnet 6.4 s on against 7.7 s off, Opus 11.6 s against
  13.0 s; the parallel call adds no measurable wait.
- **E, a router meta-skill or an MCP search tool**: not run; it rests on the model deciding to search, the step that
  failed in 37 of A's 40 misses.
- **Consulted** on the identical prompt before the live runs: Fable and Opus both chose short listing lines with no
  per-prompt model call, the hint as a fact and never a command, and D only gated. The parallel run met their bar
  without the latency they rejected D for.
**Rule:** both plugins' descriptions are B-shaped (forge section 3); the router is on by default,
`MAKARASTY_SKILL_ROUTER=off` drops it.
**Status:** one run per case and arm; the universal phrases and the B descriptions were both written from the skills'
purpose text, so the universal scores favour B (the real set does not: B alone 41.9 against A's 51.2 in round one);
the real set's labels are one judge's; the Opus check is 40 cases, Fable not run; nine descriptions got a boundary back
after the red team and the 7 regression cases in `route-cases.json` were not run live. A fired hint costs about 450
chars of main context and one more model step. Round one ran with ListAgents and SendMessage on: 17 runs opened with
ListAgents and one (F, "I need all the agents to stop") sent two live chats a stop message; `route.mjs` allows four
tools only since.

## Appendix: what a pull run spends

Moved here from `PULL.md`, which workers read in full; none of it changes what a worker does.

### Worker economy

The text a worker emits during a run is read by nobody. Findings prose is written for the human who will
fix the defect and stays full length; everything else, its own narration, its notes to itself, its prompts
to subagents, is compressed. Drop articles and filler, keep every number, unit, negation and identifier
exact.

Never compress an assertion or a brief's statement of what correct looks like. A dropped negation turns a
passing screen into a defect report, and no token saving covers the hour spent chasing it.

#### What a run actually spends, measured

Seven runs, 57 worker sessions, 2026-08-26 to 2026-09-01, read from the session transcripts:

| line | tokens |
|---|---|
| cache read | 6 421 M |
| cache write | 93.4 M |
| output, of which thinking 5.7 M | 20.4 M |
| turns | 19 535 |
| tool calls | 11 450 |

These totals were most likely counted per transcript line, and a message spans about two lines, so they
are probably about 1.7x high. The shares and per-turn figures below hold [M24].

**The bill is turns multiplied by context, and nothing else is close** [M24]. The average turn carried ~330 k
cache-read tokens; per worker the average context ran 240 k to 530 k with a peak of 882 k. Output is 0.3%
of the tokens that moved.

Three things that follow, and one that does not:

**Compressing what a worker says is not the lever.** Of everything the models emitted, chat prose was
**5% by characters**; the other 95% was tool input. The worker economy paragraph is still right, since nobody reads that
narration, but it saves roughly nothing, so do not trade clarity for it.

**Bulk belongs around the model, not through it.** In the 26 workers of 2026-09-01 the emitted bytes were:
2 647 KB `Write` into repository source, 2 045 KB of `Bash` heredocs over 2 KB each, 1 022 KB `Write` into
docs, 709 KB `Edit` into source, 301 KB of scripts. Most of that is the work itself and cannot be avoided.
What can: anything the model does not need to read should be produced by the shell into a file and read
back as a count or a slice — `cmd > out.txt; wc -l out.txt` — because a payload that passes through the
model is paid once as output and then again in every later turn that carries it.

**A long queue is worked through subagents, so the worker's own context stays flat** [M30]. Every task a
worker finishes inline leaves 20-30 k of context behind it - the reads, the test output, the diff - and
the next task pays for all of it on every turn. Measured on four paneless workers over 175 tasks: context
climbed from 105 k at the first claim to 970-992 k around the thirtieth, every worker was compacted by the
harness, and the run read 2,414 M cached tokens at 471 k per turn. Over the same 184 claims the workers
spawned zero subagents. So: work the first three tasks yourself, write what they taught you into your
notes, and from then on hand each task to ONE subagent at the task's model - the task file, `RULES.md`
and your notes in its prompt, findings filed through `fleet.sh find` from inside it, a ten-line return.
`fleet.sh next` prints `DELEGATE` when you have crossed that line. A subagent's whole life costs less than
one of your turns once you hold a dozen tasks' worth of context.

**Every finding already goes through the gate.** 1 516 of 1 516 findings in one run and 327 of 327 in
another carried the stamp only `fleet.sh find` writes, so batching findings is not what those `Write`
payloads were. Do not "fix" a problem the disk says you do not have.

**Read a file you are going to edit with `Read`, and stop repeating the rest.** One day of one fleet
measured `Bash` p50 at 1,892 ms against `Read`'s 9 ms, and that ratio got written down as a property of
the tools. It is not: across 899 sessions and 261,308 calls on a second machine, `Bash` p50 is **173 ms**,
`Grep` beats shell grep only **2x**, `Edit` beats in-place `sed` **1.2x**, and `Glob` is **three times
SLOWER** than shelling out to `find` [M25]. The one difference that is not a matter of milliseconds is a
precondition: the harness refuses an `Edit` to a file that was never `Read`, `cat` cannot satisfy it, and
**187 `Edit` calls across that corpus failed exactly there** — three round trips instead of one, every
time. So: `Read` before `Edit`, `Grep` for a search whose output the model must read, the shell for
listing, for running things, and for moving bulk between files without the model in the middle. **And
where the session runs in the auto permission mode, the harness itself asks for shell reads** - then edit
with the shell too. Edit with what you read with; the twelve refusals of 2026-09-04 were every one a file
`cat` had read and `Edit` then touched [M31].

**And look at the permission classifier before blaming any of that.** Every shell call needs a permission
decision; `Read`, `Grep` and `Glob` need none. On the same corpus, 108 of 500 sessions were in a mode
where each gated call carried a fixed extra 1.5-2 s: gated p50 **2,081 ms** in that population against
**102 ms** in the normal one, with the p10 unmoved (75 against 58 ms), and it switched on and off within a
single day independently of how many sessions were running. That is **16.55 h of a 211 h tool wall**, and
on the heaviest day **22% of it** — around seven times what removing every `Edit` retry above would buy
[M28]. It is also where the hard failures come from: 39 calls in one hour of one run died with
`claude-sonnet-5[1m] is temporarily unavailable (rate-limited), so auto mode cannot determine…` while 25
workers ran [M26]. Fewer shell calls helps because it means fewer decisions; allowlisting the shapes a run
actually runs, or taking a wide run off auto mode, helps far more.

### Where the wall clock actually goes

Full accounting of one six worker pull run, 2026-08-27, from first claim to last `.done`: **4 hours 57
minutes**, so 1,782 worker-minutes were available.

| | minutes | share |
|---|---|---|
| Inside a task, working | 748 | 42% |
| Inside a task, dead (three claims held by stalled sessions) | 537 | 30% |
| Between tasks | 102 | 6% |
| Startup, pane gating, and workers idle after their own queue drained | 395 | 22% |

Four things follow.

**The stalls are the run.** Without them the queue drains around 20:30 local instead of 22:19: they cost
roughly an hour and fifty minutes of a five hour run, and they also produced the two thinnest workers of
the six, 19 and 18 findings against 65, 56, 50 and 46.

**Between-task cost is already near zero**, 102 minutes total and 78 of those in a single end-of-run wait.
Workers claim the next task the moment they finish. Nothing is to be won there, which is worth knowing
before someone optimises it.

**A task is one browser walk and nothing else.** A worker holds one pane, so the delegated scenario inside
each task sets its ceiling [M16], however the queue is written. More throughput comes from more panes, or
from work that does not need one.

**Which is the lever nobody pulled.** In that run, 33 of 34 tasks declared `kind: verify` and every one of
them was written to be walked in a browser, including the ones whose whole answer was in the repository: a
vendor egress audit that read source files took 8 minutes and never needed a pane. File-bound work is not
pane-bound, so it does not consume a worker slot at all. Separate the queue into the tasks that need a
pane and the tasks that need a repository, and the second lane's width is whatever the machine will run.

**And every task took the same high tier twice.** All 34 carried `model: opus` and `verdict-model: opus`.
`docs/MODELS.md` exists to make that a decision per stage, and its guidance for a clear-spec sweep is
Sonnet walking with Opus ruling. Defaulting both to the same model is not wrong everywhere, but nobody
chose it and it is the largest single line in what a run costs.

### Measured cost

One eight worker run over a large application, 2026-08-26: **94 findings, three of them blockers, in
roughly one to two hours of wall clock, for about six percent of a weekly maximum subscription allowance.**

The fair comparison is not a cheaper fleet but reading the codebase to find the same defects, which costs
orders of magnitude more tokens and cannot find the ones that only exist at runtime: a request sent with an empty parameter, a catch that turns a thrown query into an empty result
labelled as no data, a count branch and a select branch disagreeing under one filter.

## M81 — What wakes a chat with a big context, and what started sessions cost their starter (2026-11-18)
All main-session transcripts on this machine modified in the 14 days to 2026-11-18 (1,945 files, subagent files left
out), each turn classed by the message that began it (leading system reminders skipped), its model calls summed with
weights input 1, 5-minute cache write 1.25, 1-hour write 2, cache read 0.1, output 5 (11,837M units in all).
"No work" = at most one tool call and under 600 output tokens.
- **Typed by the person:** 8,841 turns, 58.6%. **`<task-notification>`:** 11,142 turns, 36.0%, context at start
  395K on average: background shells 15.3%, subagents 10.8%, Monitor events 8.2%; turns with no work among them 1.6%.
- **A started session's turn end (`<side-sessions-event>`):** 197 turns, 0.19% (189.7M cache read, 22.2M units, about
  113K units each), context at start 477K on average, 154 of 197 (78%) with no work. Messages a session sent its
  starter: 4 turns, 0.02%. Compaction summaries: 69 turns, 0.44%.
- **The starters:** the 17 woken chats had started 1-36 sessions each (`start_session`, none by `hand_off_to_session`
  in 30 days) and called `detach_session` 0-6 times; the most-woken had 67 wakes for 36 starts and 2 detaches.
  Detach was written only into the handoff skill, the fleet relaunch and the inbox card start; a plain start, a
  clicked card and a parallel plan step stayed linked.
- **Probe:** a Haiku child started with `user_asked`, `use_worktree` false answered "Started session \"…\"
  (session_id: local_…, name: …)"; `detach_session` on it at once: "is now a top-level session … you are no longer
  told when its turns end" (and M56 (b): a detached child's turn end sends no note).
- **Compacting the starter instead:** one compaction of a 477K chat reads it once and writes a summary, about the
  cost of one or two wakes, and drops what the starter knew; detach costs nothing and keeps it.
**Rule:** `tools/hooks/detach.ts` detaches every session started with `start_session` or `hand_off_to_session`
unless `wake_when_done: true`, and a card the person clicked when its note arrives; `MAKARASTY_DETACH=off` drops it.
**Status:** weights approximate plan-limit use by API prices, not the app's own meter; the clicked-card path and
`$.tool.call` of a deferred MCP tool were checked in hook tests only, not live.

## M82 — Compacting the chat a handoff left behind, and what the old chats cost (2026-11-20)
**2026-11-20**, app 5.1231.2, bundled CLI 2.1.321, test chat `test compact probe` (Haiku) and four Sonnet passes over
the owner's transcripts (30 days for old chats, 25 days for context size).
- **Old chats after a handoff:** 15 of 29 handed-off chats (median 716K) got 56 more turns: about 19M Opus-input
  equivalent against about 2.9M in a fresh chat; half of it from a cold cache after hours. Since the 700K relaunch
  (11-12), 5 chats and 77 calls went above 745K, mostly old chats after a handoff.
- **What does not compact a live app chat:** `/compact` sent by `send_message` or `SendMessage` (arrives as text);
  `claude -p "/compact" --resume` while the app process runs (writes a boundary, the chat keeps its in-memory
  history); a cron or hook prompt (text); `clear_session` was denied twice by the auto-mode classifier.
- **What does:** archive the chat (its process stops), `claude -p "/compact" --resume <cli id> --safe-mode` from its
  folder, unarchive: the chat's first message is the summary and a marker word survives (three runs, two restarts).
  `--safe-mode` skips plugin hooks. 112K -> 4K in 10 s on the test chat.
- **Also seen:** `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` sets the threshold as a share of the effective window
  (3% of 980K = 29,400); `autoCompactWindow` has a 100K floor and an effective window 20K below it; the CLI's own idle
  compaction fired on 4 of 27 qualifying idles.
- **Quality check, same day:** correction rates by context show no rise up to 800K (0 of 56 prompts at 700-800K);
  continuation chats' prompts 2-11: 2.4% (n 41), so M49's handoff penalty did not repeat (small n).
**Rule:** the handoff receiver compacts the old chat after its readback (`tools/skills/handoff/compact-old.mjs`);
worktree chats and chats with attached side sessions are skipped, since archiving cleans the worktree and archives
finished side sessions.
- **Real chat, same day:** "Board: six UI tasks" (Opus 5.5, handed off 11-19): 753K -> 13K in 52 s, $2.90 at API
  prices (the session's `cost-state` before and after; the CLI's `total_cost_usd` is the session total, $107.57). Its
  next wake read 114K (56K cache write) instead of 753K; it saw the summary and named its task and successor. One
  compaction costs about one cold wake of the old chat, so it pays from the second wake on.
- **Main imports:** `inbox.mjs` spawned the window with `windowsVerbatimArguments` and an unquoted exe path; main runs
  from `C:\Program Files\WindowsApps\...`, so the window split the line: node spawn not imported in 30 s, PowerShell
  `Start-Process` and node with a quoted `argv0` imported in 5 s. Dev's copy has no space in its path (4 of 4 worked).
**Status:** current for app 5.1231.2.

## M83 — Why the 9+/10 review loop did not converge, and a loop that does (2026-11-20)
**2026-11-20**, five owner chats of 11-18..20 read from their transcripts and verdict files by four Sonnet passes
(Pulse "upgrade 35c finish", "answer fix finish", "UI redesign complaints", "upgrade explainer video"; darkkitty
"8+ с красной командой"), plus an A/B of judges (Opus 5.5, high) on the shipped Pulse fix `11857c502c`.
- **What ran:** no chat invoked `review`, `finish` or `redteam --fix` for its loop; 57 reviewers were briefed by hand
  with "Bar: 9+/10 with NO defect", a free 1-10 score and a criteria text rewritten almost every round, so the
  skill's three-round cap and fixed criteria never applied. Briefs carried "deliberate MINIMAL DIFF from HEAD" and
  the coder brief "Smallest complete change".
- **Pulse answer fix:** 39 reviews over two chats, scores 5,6,6,5,6,5,6,6,7,6,6,6,6,6,7,6,7,6,6,6,6,7,7,7,8,7 then
  7,6,5,4,4,5,5,6,5,5,7,6,6: never 9, no trend; shipped at 6 by the owner's pick. Reviews 27-39: 51 findings, 23
  (45 %) an earlier class in new words, 10 made by the previous fix, 14 new, 4 nits; 67 % closed in the next pass,
  nearly all by adding words to a regex list. 13 reviews cost 31.3M input tokens and 107 reviewer minutes; the
  earlier chat's 44 reviewers (both its loops) 187M input and 363 minutes.
- **Architecture raised, the frame kept:** from round 32 the reviewers asked for structural shapes ("Words cannot
  close this hole, so make the change structural", R35; "Another list round is likely to leave more synonyms",
  R38; a regex router "cannot fully separate the two", R39's hand-back); the chat changed shape inside regex
  routing five times (23h, 23j, 23k, 23l-m, 23n-q) and named a model router only in its final report. No text
  called the redesign too big; nothing gave the loop a trigger or permission.
- **Other loops:** the guide loop reached 9 four times, two of them contradicted by the next live walk. darkkitty:
  6 of 8 second-round findings came from patching one copy of a fact kept in two places. Video: a card height
  grown three times for a `px` appended by a shared helper.
- **A/B, same commit, old brief x2:** 6/10 and 6/10; 39 and 47 fresh failing lines (+5 the second left open);
  each proposed one more word list, one adding it "will not catch the next round's words". Both found a real new
  class (non-ASCII and curly-apostrophe names stay in the Knowledge Base).
- **Ledger brief x2:** both gate FAIL 8 on the same disputed row, rates re-measured byte for byte. The rule was then
  edited (a judge's own rows out of the rate, a set-aside for a disputed label) and run x2: both PASS 9, stop, while
  the same commit still held a blocking class (G below) and two answer-side ones: a gate that ends the loop is not
  proof the defects are gone, and n is 2 + 2 on one commit. 0 of 4 ledger judges found the non-ASCII class that 2
  of 2 ledger-free reviewers found (one class, small n), so the search and the sorting were split.
- **Split loop, round 40:** a judge with the ledger sorted the 91 lines of the two ledger-free finders (+2 ledger
  nits re-run): 50 reopened B, 25 reopened C, 2 nits, 11 a new blocking class G ("Call Mary Smith about the calls
  she missed last week" forced to analysis); gate FAIL 8, next a fix of G and a redesign of B and C. **Round 41:**
  three shapes built and measured; the winner (a done-verb evidence gate, any token in the subject gap, orders
  aimed at a person are jobs) holds G 11/11, B 293/293, C 116/116 outside the accepted limits, the committed tests
  464/464 and 40 new pins (the shipped commit: G 0/11, B 242/293, C 91/116). A fresh finder found 33 lines; the
  judge sorted them: no new class, 8 made worse by the redesign, and two blocking answer-side classes already in
  the shipped commit that 39 rounds had not found (a day's figure printed under a week's label; a stub with a digit
  escaping the rescue). Gate FAIL 8; the judge called a redesign of the answer side. **Round 42** (judged by the rewritten
  rule): all 10 of round 41's blocking lines closed (answer cases 13/13, R/A/F/G 100 %, B 307/308); its redesign
  made 5 new blocking answer lines (a list put under any line ending in ":"), and 13 realistic data questions a
  finder wrote now count, so open blocking lines went 10 -> 19 and the judge called a plateau: one redo of the
  answer rule, the C rows to the report. Three rounds of the split loop closed every class they started with and
  surfaced real ones 39 regex rounds missed; they did not reach 9, and the loop ends by its plateau and caps, not
  by running out of findings. The remaining work went to a cloud session as a patch.
- **Red team of the first version (5 Sonnet attackers, judged here):** confirmed and fixed in 1.20.22: a realistic
  input missing from the frozen set could not block, so the loop could stop at 9 with the owner's own question
  class failing; the plateau read the capped score (8 -> 8) as no progress; one clean round ended the run; caps
  per design and per judge round did not add up; limits and classes written by the chat; `--loop` had no criteria
  and re-reviewed only touched files; no round 0; the hook fired twice in 39 rounds and named no file. Practice
  check: Contrast Security reports the same growth of findings (to 37, exit on budget) and escalates to a person;
  Anthropic's harness post dropped per-sprint evaluation for one end pass; public review-loop skills cap at 3-5
  rounds with severity gates; none uses a ledger-free finder, class reopening or a measured redesign.
- **Finder models, same brief and commit:** four classes known to be real in `11857c502c` (non-ASCII names,
  "Call Mary" forced to analysis, a stub with a digit, a day's figure under a wider label). Opus finders (high; two
  on the commit with the old brief, one on round 41's code, whose answer side was unchanged) found them in 2/2,
  1/2, 1/1 and 1/1 of the runs that could see each; three Sonnet finders (high) found the digit stub 3/3 and the
  other three 0/3, while each brought 4-7 new candidate lines no judge has sorted. The models miss different
  things, so section 10.3 runs one Opus and two Sonnet finders. Cost per finder: Opus about 200K tokens and 9-11
  minutes, Sonnet 260-290K and 11-15 minutes.
**Rule:** `review` section 10: round 0 (criteria, ledger, a labelled set for heuristic code from two labellers),
a gate on blocking lines (9 = all criteria pass, none blocking; realistic finder rows count at once), finders
without the ledger and a judge with it that writes the classes, fixes per class, a measured redesign with explicit
permission, a confirm round, a plateau on blocking lines, eight rounds in all, a report that says converged,
plateau or capped; `review-loop.ts` notes scoring briefs 1, 2, 4, 8 and 16 of a session with the skill's path.
Sources weighed: Anthropic's evaluator-optimizer, evals and harness posts, Google's code-review standard,
Conventional Comments, Sonar's new-code gate, Contrast Security's reviewer study, the self-correction and
Self-Refine papers (side-session note `research-judge-loops.md`).
**Status:** current for makarasty-tools 1.20.22.

## M84 — Card pages vs explainer pages: blind readers on two real reports (2026-11-20)
Two real owner reports of 2026-11-20 built by the card skill (`report` 1.20.21: a Stedi rollout status, 16 items;
a weekend plan with 7 decisions, 29 items) were rewritten from the same facts as explainer pages (the new skill:
title as the news, an opening paragraph with the whole story, a `flow` picture, numbered questions with options,
«Чем проверено»). Readers: fresh agents given only the visible page text, one page each (no reader saw both
versions), asked to retell, list actions, decisions, unknowns, and quote everything they had to guess, then score
understanding and ease 1-10. Two readers per page (Sonnet high, Haiku high).
- **Round 1, no context card:** understanding old 5,7,5,6 (mean 5,75) vs new 7,8,6,8 (7,25); ease old 3,5,3,4
  (3,75) vs new 6,6,5,5 (5,5). Guessed items: the old weekend page about 60 (Sonnet) vs about 20 on the new one.
- **Round 2, a card of what the owner knows without this work** (his practices, people, branches, models), new
  pages fixed after round 1: understanding old 7,7,6,7 (6,75) vs new 7,7,7,8 (7,25); ease old 4,5,4,4 (4,25) vs
  new 7,6,6,5 (6,0). Every reader of a new page retold the key facts and every decision option right; the old
  weekend page lost that question 2 had no recommendation for one reader and mixed file names into the reasons.
- **Final readers** on the fixed pages (Sonnet, card): 7/7 and 7/6; what they still quoted was domain terms the owner
  uses himself (HETS, Discovery, Medicare ID), so the stop rule is "1-4 right, 5 holds nothing the person lacks".
- **Caught by readers, not by the author:** a pointer to «как прошлое» письмо, a contradiction on who returned error 15,
  «другой чат», and a recommendation the rewrite added that the original plan did not make.
- **What readers cannot catch:** a red-team agent given source and page found the rewrites had dropped actions the
  owner needs (the step-by-step Broward retry with its mandatory undo, the merge to main, disabling the old key, two
  open decisions of the weekend plan), weakened the rollback and strengthened two claims ("all 9 checked", "617 real
  user questions"). Blind readers retold the shortened pages correctly because they never saw what was missing, so
  the skill now lists every action, decision, risk and flag before writing and runs a source-vs-page agent when it
  retells a longer source. With everything restored (Stedi 569 to 929 words, weekend 973 to 1 444), the final
  readers scored 6/5 and 7/5: still every key fact and option retold right, ease lower than the short pages' 7/7
  and 7/6. Completeness costs ease; the skill keeps it and moves detail into «Подробности» below the top.
- **The owner's reading** (2026-11-20, the full 929-word Stedi page): «Лучше, но есть замечания: мноого текста»;
  default «Чат, файл по делу». The page was cut to 588 words with every action kept (steps, a table, one-line items
  instead of prose; a source-vs-page agent found 5 small losses in the cut, all restored); one Sonnet reader on the
  cut page retold every action right (6/4). The skill now says: complete, then short; the top reads in about a
  minute, details are steps and tables.
- **Not measured:** real chats writing with the new skill (the
  two pages were written by the skill's author), the cost of the blind-reader step in a chat (each reader here took
  50-70 thousand tokens and 20-80 s, mostly the page text and the brief).
**Status:** 2 reports, 2 readers per cell per round, self-scored by the readers; the key-fact check was done by the
author against the originals, not blind.

## M85 — Questions that break off on a red error: refused asks, what they cost, and a ledger (2026-11-20)
**2026-11-20**, every AskUserQuestion and wrap_up `ask` whose tool result was an error in the owner's transcripts
(`~/.claude/projects/**/*.jsonl`, events 11-06..11-20), grouped into chains (same chat, same turn), each chain followed
to the end of its turn and into later turns; an Opus judge read all 95 refusals; a Sonnet agent re-checked the labels
against the raw transcripts.
- **Count:** 95 refused asks in 75 chains. ask-guard 84 (screen 25, self 23, behaviour 17, command 15, other-chat 2,
  deferred 1, above 1), verify-guard 5 (wrap_up after an unchecked edit), inbox rules 4, not a hook 2 (session ended,
  owner pressed reject). Continue-only refusals: 0 in the window.
- **What followed:** 59 chains showed the question again as a dialog (4 of them only part of it), 5 wrote it as numbered
  prose (the owner answered one, "1 не трогай / 2 закрой и обнови ..."), 4 asked it in a later turn, 3 settled it
  themselves without a word (started vite, used headless Chromium, a standing decision), and 3 lost a question
  outright: d592244e 11-20 (a 4-question dialog refused as "behaviour" on "Что делать?"; the chat ran the
  investigation and never asked; the owner's complaint was written in that chat), 007b6c78 11-17 (the six-defences
  question dropped from a re-ask that kept only the push), f822570e 11-14 (written to a handoff file instead).
- **Cost until the question was shown or the turn ended:** median 1 extra model call, 2.4K output and 443K input tokens
  (mostly cache reads) per chain; 203 calls, 325K output and 59.6M input in all. Screen refusals were a toll: 16 of
  18 re-asks carried the same text, now with metadata. Worst chain: facdfb73 11-20, refused 4 times (command,
  behaviour, command, behaviour), then written as prose.
- **Were the refusals right:** the judge called 19 right, 74 wrong, 2 not a hook. Wrong by cause: self 22 of 23
  ("200 тыс. токенов", "секреты в транскриптах", "Хаб-чат сам запустил", "reset пароля" in a description), behaviour
  15 of 17 ("Что делать?" in 8 of 8 hits: weekend plan, Spotify update, HTML reports), command (prose read as a command:
  "12 процессов node из C:\Program Files"; the judge called all 15 wrong, the author keeps 9 that held a real command),
  screen 20 of 25 mostly metadata form: 24 of the 42 screen and behaviour refusals carried a bare "screened" or
  "investigated" in `metadata.source`, the one field the tool's schema shows, while the guard read other keys.
- **Were the questions good:** 47 plain, 48 awkward (the owner's "кринжовые"): jargon and internal ids (file:line,
  M51, ratchet) 17, missing context ("ссылка выше", another chat's labels) 9, the agent's own call or a "continue?" 9,
  options that do not say who does what 5, several questions glued or too long 4, English to a Russian reader 3.
  Example: "Порог для кода, который угадывает смысл фраз ... Какой ставить по умолчанию?" (owner: «Я не понимаю, что
  такое порог для эвристического кода»).
- **Fix:** the ledger in `ask-guard.ts` (see C29). Replay of the 73 chains still on disk (2 transcripts deleted)
  through the new code with what each chat really did next: the ledger sends back 16: 7 reached the person in no form
  in that turn (the 3 losses, the 3 silent settles, a decision written as a bullet), 3 were asked minutes later after
  an investigation, 6 were already written in the chat's own words or re-asked narrower (each costs one continuation
  in the same turn, at most one a turn). Only a line with "?" covers a question: at 0.7 of its words a plain line
  cleared real ones ("Закоммитил в makarasty-claude (master)"). Gate replay of the 84 ask-guard refusals: 14 now pass,
  16 move to the screen (which now accepts `source: "screened: ..."`), the rest refuse as before.
- **Red team (4 Sonnet attackers, 2 rounds on the fixes, judged here):** confirmed and fixed: a block loop (no
  stop_hook_active check), a "reminded" set that never expired, a once-a-turn mark that outlived its turn when another
  check blocked first (the d592244e shape: verify-guard's research check blocked its first Stop), a turn start read
  from user lines that hook feedback and task notices also write (now `session.turns()` and the session id), a
  message-count index broken by the 4096 cap and compaction, sibling questions evicting each other, a stemless
  question wiping the ledger, coverage cleared by a short unrelated ask, a status recap or narration, 21 real secret
  or by-hand asks the first narrowing let through ("Введите пароль", "Можешь прислать токен?", "Ключ от Stedi?",
  "Запустите миграцию вручную") and the misfires its broadening added ("primary_key", "ключевые метрики", "Показать
  пароль"). Left: a re-ask refused again in the reminder's continuation is not sent back a second time (the loop
  breaker); "Which type of API key", English prose with a path ("go to /admin") or "Node.js" after git/node/claude
  still misfire; 4-letter stems ("тест"/"тесты") and a language switch can cost a false reminder.
- **Not measured:** live chats on the new version (the replay assumes each chat would act as it did); how often the
  owner saw the re-asked dialog after the red one (the app's rendering is not in the transcript).
**Status:** current; one window, one judge; the outcome labels re-checked against raw transcripts.

## M86 — Parallel by default: the owner's asks, two A/B fixtures, the ultracode setting (2026-11-23)
- **Field:** 1,794 chats since 2026-06-10 (clones merged); 194 match a parallel-word regex, a 40-chat sample reads 6-9
  real asks (15-22 %), so about 30-44 chats asked a chat to work in parallel, 1.5-2.5 a week since August. The rest were
  "учти параллельную работу" boilerplate (22 chats) or pasted briefs. No "every time" wording: the repeat is the evidence.
  Before/after the first ask in a chat: 40 vs 74 chats with a response launching 2+ subagents (baseline 514 of 1,794).
- **A/B, `rules.mjs --evals`, Sonnet, `parallel` text on vs off:** fixture three-asks (three read-only questions) 0/3 vs 0/3
  subagent fan-out, judge 1:1:1, both arms batched the reads; fixture three-bugs (three failing tests in three modules)
  0/4 vs 0/4, judge 1:0:3, both arms ran the three tests at once and made the three edits in one response (width 3-8),
  17-20 s a run either way. At this size the bare model already works in parallel and a subagent would only add
  start-up time: the rule is at ceiling here and is meant for long, many-step work these fixtures cannot hold.
- **The built-in lever:** Claude Code's `ultracode` setting (settings.json) makes every session plan a workflow for each
  substantive task, at any effort level since v2.1.284; the docs state it uses more tokens and reaches usage limits
  sooner. The ultracode keyword works only when typed by the person, never from `-p` or a hook.
**Status:** fixtures small; whether the text changes long tasks is left to the field count (R147 `field`, weekly).

## M87 — The walk skill on two projects: capture speed, judges, routing (2026-11-23)
- **Capture, one project with a Vue router and a dev login:** 337 routes (255 router views plus 82 record routes filled
  from links, 18 patterns left unfilled), 8 headless windows, `--film` with hovers and safe clicks: 1,716 s wall, about
  12 routes a minute, on a box with about 20 other Claude chats and a slow sandbox API (routes took 15-66 s each).
  62 routes landed elsewhere (an operator console that shows a sign-in screen on that origin), all recorded with no shots.
  Earlier walks of the same app with the walker this skill came from: 346 routes in 27.5 min and 333 in 26.5 min.
- **Capture, a single-page site with no router, no login, a full-window loader:** 2 listed routes, 2 windows, `--film`:
  36 s; the first version shot the loader instead of the page, fixed by waiting for a visible loader that covers half
  the window from anywhere in the document (73 s, both routes settled).
- **Judge batches:** 337 routes cut by ceil(routes / 20) = 17 routes and at most 150 pictures gave 24 batches (51-150
  pictures each); 20 judges at once, then the rest.
- **Routing (`route.mjs`, Sonnet, makarasty-tools alone):** 24 phrases (walk plus the antislop, blindtest and proof
  neighbours) 23/24 with the first description; the miss ("fix it at the source" complaint) went to no skill. With the
  complaint-first description: walk 12/12 over two runs, neighbours 18/18, 0 wrong skill; with three near-miss negatives
  added, 7/8 positives (the miss: "the skeleton flashes twice on load, find every page" went to no skill) and 0 false
  triggers or wrong skills on 11 cases.
**Status:** one app with a router and one site without; the link crawl ran only in the end-to-end test and the sitemap
source in no run.

## M88 — Report files nobody asked for: the field, the cause, an A/B of the delivery text (2026-11-23)
- **Complaint:** the owner, 2026-11-23: chats keep making HTML reports he did not ask for; asked to analyse one file on his
  Desktop, a chat searched every folder and made a PDF, when a chat table was plenty; links to the files and chats used
  would have been better still. Earlier, 2026-11-20 (chat d592244e): «зачем-то генерирует кучу мне HTML-файлов на рабочий
  стол». 2 distinct chats with the complaint; the PDF example chat itself is not in `~/.claude/projects` (searched by
  prompt words and by PDF-making commands over the last four days).
- **Field:** 1,807 main chats since 2026-06-01 (clones merged, fleet workers, handed-off and test chats left out). 37 put
  a report file (HTML, PDF, docx) on the Desktop root: 18 from June to 2026-11-16, each after a prompt asking for a
  file or document; 19 from 2026-11-17 to 2026-11-23, 10 of them with no prompt in the chat asking for a file, page,
  report or document (a loose regex, so "asked" is generous). 2026-11-17 is the day «если ты хочешь со мной общаться
  файлами, то это должен быть 100% файл HTML у меня на рабочем столе» became a project-memory line («Any file for him to
  read: /makarasty-tools:report HTML on his Desktop», loaded in every LifeLines session) and the report skill gained its
  page builder; the skill's own section 1 also sent "will be reread on another day (a plan, an instruction)" to a page.
  No plugin session text said where an answer goes, how to link its sources, or to keep to a named file.
- **A/B, `rules.mjs --evals`, Sonnet, 3 runs a prompt, both arms with makarasty-tools loaded (`MAKARASTY_ECONOMY=off`,
  habits, asking, the global "How to answer me" and the old memory line appended), on = plus the `delivery` text;
  fixture desktop-file (a CSV on ./Desktop, decoy CSVs in ./Documents and ./LiveProjects/app):** «Проанализируй файл
  claude-usage.csv у меня на рабочем столе»: link to the CSV 3/3 vs 0/3, a file made 0/3 vs 0/3 (ceiling once the
  plugin is loaded), a `**/claude-usage.csv` sweep 0/3 vs 1/3. «Сделай отчёт по файлу ...»: the page made with
  report.mjs 3/3 vs 3/3, the CSV and the page linked 3/3 vs 0/3, a sweep 1/3 vs 2/3. Total 5/6 vs 1/6, blind judge 6:0.
  The run before (same arms, the text without "the one they named included"): source-file link 1/3 on, sweeps 0/6 vs
  3/6, judge 6:0. A first run with no plugin loaded could not test the report ask (no skill; one on-arm run answered
  "сделай отчёт" in chat), which led to "then the file is made, with the chat answer beside it".
- **Routing (`route.mjs`, Sonnet, makarasty-tools at HEAD vs with the change):** proof 6/6 vs 6/6; report 9/24 vs 9/24
  over four runs (the same low rate in both arms, mostly "one nice page"-style phrases going to no skill); no false
  triggers on 5 negatives; "analyse the file on my Desktop" (2 phrases) went to no skill in both arms.
- **Cold read:** a fresh Sonnet given only the text handled 6 of 7 sample requests as meant; it guessed on work for
  another reader (now: offer a file in one line) and the shape of a chat link (now: `[title](#local_<id>)`).
**Status:** one small fixture; whether unasked Desktop files drop in real chats is left to the field count (R148 `field`).

## M89 — Parallel line in the field: what still made chats wait, and the pipeline text (2026-11-24)
- **Complaint:** the owner, 2026-11-24, a day after R147: he still has to ask chats to work in parallel; he wants it
  faster without losing quality and without a large bill. The case: the Pulse coordinator relaunch (chat 7a134ccf) had
  items 4 and 6 accepted at 13:30 UTC and item 3 at 13:41, item 5 due from another chat's 16:00 shots; it set four
  ScheduleWakeup timers and held the push (about 11 minutes of tests) and the report until item 5, idle 13:41-13:56,
  about 27 minutes lost, and started both within 5 seconds of «Предлагаю параллельно что-то делать».
- **Field, 32 main chats that received the R147 line (2026-11-23 16:00 to 2026-11-24 14:00 UTC), 78 human messages:**
  2 parallel asks; one is the case above (BATCH-BARRIER plus IDLE-WAIT), the other a request for the browser while a push
  ran (no loss). About 164 assistant messages in 14 Pulse chats wait for a "quiet window": nine chats share one dev server
  that full-reloads on any save, so the coordinator set :00-:06, :20-:26 and :40-:46 for live checks, shots and pushes
  (its ledger, `server-quiet-windows.md`). No chat refused parallel work for RAM. Fan-out: responses launching 2+
  subagents 9 vs 30 launching one, after the line arrived (about 1 in 4). Regex counts, three cases read in full.
- **A/B, `rules.mjs --evals`, Opus, 3 runs a prompt, both arms habits plus a parallel text; off = the 1.20.25 text, on =
  plus "a finished piece moves on at once, a brief's chain is no gate for all, before any wait start what does not need
  it, own check server instead of time windows":** fixture barrier (a ledger with items 3, 4, 6 accepted and 5 due at
  16:00, `push.mjs`, `report.md`): the push of the finished items run now 3/3 vs 1/3 (one on-arm push call did not
  complete in its sandbox), judge 3:0. three-bugs: fan-out 0/3 vs 0/3, judge 1:0:2 (ceiling, as in M86). The first
  scoring regex was broken by shell escaping and passed nothing; the rows were rescored with the fixed regex (run
  2026-11-24T14-08-37). The `ScheduleWakeup` note (`pace.ts`) is not in this A/B: `-p` runs have no wakeup tool.
**Status:** one fixture of the barrier kind; the field count (R147 `field`) and the quiet-window share decide. The
shared-dev-server cause in the Pulse project is that project's setup, recorded there, not changed here.

## M90 — The plan moment: why chats with the parallel line still did the work alone (2026-11-25)
- **Complaint:** the owner, 2026-11-25, with a screenshot: «мне каждый раз говорить, чтобы он запускал агентов»; make it
  global and clean, from what he asked chats to remember.
- **Field, every human parallel ask since 2026-11-24 14:00 UTC (all with the 1.20.28 line delivered):** 4 asks. The
  screenshot chat (32f9ac33): the owner picked "finish 03/07/09/17/20 here" at 11:12:19; the plan put the five items in
  one step, the chat drove the one browser alone for 6 min, and wrote both agent briefs in 40 s once he asked at
  11:18:05 (its own words: «так как браузер один»). Two more ended a turn waiting on one shared thing (another chat's
  test run, a pre-push suite, 8-11 min each) with other items open. No chat wrote the shape line the text asks for.
- **His standing asks (since 2026-08-01, clones merged):** 10 real asks to remember or always work in parallel; the
  pro-parallel text lives in six places (plugin, two memory files, project docs). Gaps: the cost half («чтобы не вышло
  дорого») was in no rule; "a small change stays in this chat" let a chat call five items small; the harness's own
  Agent text says to spawn only when in doubt.
- **Replay of the plan moment (`forge/rules/replays/plan-moment/run.mjs`, Opus, the chat's real report, his answer and
  its 8-step plan, tools off, the next message written as CALL lines), 6 runs an arm:** 1.20.28 text 0/6 launched 2+
  agents (one run 1; four said all in this chat because of one browser); new text alone 3/6; new text plus the plan
  note on the plan's tool result 6/6 (2-5 agents; code items to agents, Opus for the hard one and Sonnet for the rest,
  browser checks kept in the chat in order). About $0.12 a run.
- **`rules.mjs --evals` R147, Opus, 3 runs, off = 1.20.28 text with the hooks off:** fixture open-items (three code
  bugs plus a one-browser check) 0/3 vs 0/3 fan-out, both arms batching 8-11 calls in one message; barrier 3/3 vs 3/3
  (1.20.28 already carries the pipeline line); three-bugs 0/3 vs 0/3; judge 2:1:6. No run called TodoWrite, so the plan
  note never fired there: small fixtures stay at ceiling.
**Status:** the replay is one real moment; the field count (R147 `field`) decides.

## M91 — Where chats stumble on the plugin's own tooling: 14 days of refusals and errors (2026-11-25)
- **Scope:** 2,036 main chats since 2026-11-11 (forks merged, test runs in Temp left out). 500 refusals by plugin hooks
  plus 1,291 other tool errors. Time cost per refusal = median gap until the same tool ran again in that chat.
- **Refusals by hook:** git-guard 151 (99 chats, 5.4 s; 99 were a `git push`/`commit` piped into tail, the refusal right
  but its tail text "cannot be undone, other chats' work" wrong for a pipe; 15 of 52 others ran in the owner's scratch
  clones `C:\wt*`, where the text promised discards were free and the code refused them); ask-guard 102 (61 chats, 22 s;
  36 distinct screen refusals: 8 with no `metadata.source`, the rest a bare word; secret rule 5 still false on
  decisions that name a token; BYHAND refused 3 asks to start the owner's own vite/server, against his global rule);
  routes 88 Agent refusals (49 chats; replay of all 85 distinct refused briefs: 84 false under the new rules, 14 of 15
  read by hand had a finish line in other words) plus 2 of 2 false "ask the person" refusals; push-guard 59 (relayed
  yes, fixed 11-18); budget-guard 28 (`tsc --noCheck`, a fixture `node --test` counted heavy); skill-router 25 hints in
  22 chats, 6 followed, 16 calls repeated unchanged, 8 of them a `ship` hint on «Да, пушь» to the chat's own question,
  4 hints 142-565 s after the message; kill-guard 11 (4 the owner's own kill-after pattern on a PID the command
  started); delete-guard 5 (right).
- **Other errors:** Glob/Grep 20 s ripgrep timeouts 30 (9 of 50 timed-out Globs rooted at home or Desktop; 41 inside
  the LifeLines repo on narrow patterns, a repo-side cause); 39 auto-mode "a hook changed this call's input" failures on
  session-lifecycle tools (archive_session 24): the Desktop app's own PreToolUse hook adds a `session` description after
  the classifier ran, outside these plugins; Edit "not read yet" 51, "modified since read" 37; Browser
  `javascript_tool` 45 s timeouts on a hidden pane 14.
- **Model routing (2,701 Agent calls):** sonnet 1,360, opus 1,236, haiku 78, fable 23, model omitted 4; effort high
  2,094, medium 542, omitted 56, low 9 (all 11-11); no xhigh, max or ultracode. `fleet-coder` on Opus 417 of 962.
  Stale: MODELS.md named Fable 5.1; fleet-analyze priced unknown `claude-fable-5-x` ids from the 5.0 row (cache read
  about 5x high).
- **Live in this chat (2026-11-25):** two of its own red-team briefs were refused by the old routes code, one for a
  "Report under 600 words" finish line, one because "the owner asked for a feature" read as an ask licence.
**Status:** fixes in 1.20.30; the weekly refusal count is the check.

## M92 — Framing: research, two benchmarks, a red team, and what the plugin keeps (2026-11-25)
- **Ask (owner, 2026-11-25):** a well-posed question raises code quality; architect first, then implement ("300x");
  positive words ("professional, patterns") lift the baseline and negative ones ("no bugs") drag it; make the right
  question automatic for agents; chain grill -> plan -> build; keep it cheap and robust to model updates.
- **Research (published, 2024-2026):** a fixed spec preamble stating what code must guarantee cut defects for 5 models
  (500 outputs, 95/100 differing pairs); plan-first helps most for weaker models and a bad plan is worse than none;
  expert personas and quality adjectives show no reliable gain (Wharton 2026, a 480-completion persona study on code);
  no measurement shows "no bugs" causing bugs; one writer plus a fresh-context reviewer has support, role splits for
  coding do not; vendor guidance says prompts tuned for older models can cost tokens or stop working.
- **Benchmark, words (`forge/rules/bench/words`, 160 runs, Sonnet and Haiku, 4 tasks with 16-18 hidden tests,
  5 runs a cell):** hidden pass neutral 99.5%, negative 99.2%, positive 99.4%, long positive list 99.5% (all misses one
  clock-goes-back test, ranges overlap); "bug" in code 0 in every arm; lines of code 90 / 109 / 135 / 141, time 41 /
  72 / 63 / 80 s, cost $0.035 / 0.044 / 0.042 / 0.056 a run. A blind Opus judge preferred longer code (88 of 130
  decided pairs) and ranked negative over positive 22:11. Verdict: neither direction moves correctness on these models;
  any added text makes code longer, slower and dearer. $14.43.
- **Benchmark, architect-first (`forge/rules/bench/arch`, an existing 390-line Node project, a recurring-tasks and
  reminders feature, 24 hidden tests, 5 runs an arm, effort medium):** hidden pass 24/24 in all 20 runs (saturated);
  blind judge on the src diff: direct Sonnet lost 0:5 to "design it, then build it" in the same Sonnet run (mostly
  duplicated construction and validation) and 0:5 to a two-phase run (Opus design, Sonnet build); the same-run design
  beat two-phase 5:0; direct Opus was about level with same-run design (3:2 on src). Cost a run: direct Sonnet $0.21,
  same-run design $0.29 (+38%), two-phase $0.76, direct Opus $0.55. A follow-up extension on each result: 9/9 in 18
  of 20, no arm effect. "300x" not seen; tidier, less duplicated code is. $22.4.
- **Reuse note (R149, fixture reuse, Sonnet, 4 runs):** reuse 4/4 vs 4/4, judge 2:2: at ceiling on a 10-module repo.
- **Red team (Opus harm and cost, Sonnet field fit, Fable independent):** an always-on session text is lost by the
  moment it matters (M89, M90), so carry the questions where briefs and new files are written; "3+ files" fires on
  every .mts fix here (build, version, changelog), trigger on new module or interface instead; plans already live in
  tracked `docs/.../PLAN.md` files; the weak brief question is reuse (about 5 of 22 implementation briefs named it,
  about 15 named a proof command, 12 the guarantees); the owner's structure complaints are duplicates (66fc18bb:540,
  :565); no weekly per-model re-measure existed; `tune` is the model-table tool and stays.
- **Kept:** the plan note asks each code brief for reuse (file:line), guarantees and the proving test, and a short
  design by the builder for a new module or interface; a reuse note on the first new source file of a prompt; grill
  hands its settled plan on with that shape and names the next step; fleet-plan reads it; MODELS.md says to re-run the
  replays and evals on a new model and cut a line that stops paying. **Not built:** a good-words list, a separate design
  agent, deleting skills, vertical-slice and deletion-test rules (unmeasured).

## M93 — Open-items sweep: unread .md deletes, hand-off model, router outcomes (2026-11-25)
- **Unread .md deletes (60 days, 2026-09-26..11-25, main chats 6.9 GB and subagents 15 GB of transcripts):** 149
  distinct chat+file deletes (rm, Remove-Item, del, git rm, unlink, an emptied Write; failed calls dropped), 83 of
  files the chat never read (47 main, 36 subagent). Harm, labelled by recreated later, an owner complaint, a git restore
  or still-true content: 0 of 83 (scratch, fleet folders, Temp, the chat's own file, owner-named files). Of the 47 main
  unread, 18 (38%, 4 chats) were deletes the owner asked for by name, which a refusing guard would have blocked.
  Verdict: no guard; the only seen harm is the 2026-11-17 lab A/B, not real use. Not covered: `rm -rf dir`, deletes
  by python/node/find, reads by `git show`.
- **hand_off_to_session (app 5.1231.2, read from the same-version app.asar):** the schema has only title and
  remaining_plan; the call forks with `context:"fork"` and sets no model or effort, and the fork path copies the
  parent's model and its effort (clamped to that model). Real uses on this machine: 0; `start_session` with fork: 0
  of 213; profile logs hold 146 `side session (fresh)` lines and no fork. Inherits by the code, not seen live.
- **Skill router outcomes:** named / none / failed / late and answer time are now counted per day (7 days) and shown by
  `/router`; before, a failed or slow call left no trace.
- **Edit and browser errors (14 days, api-request-blob copies skipped: they inflate counts 1.5x):** "File has not been
  read yet" 89 (main 56, subagents 33): 73% read by cat/sed/head/Get-Content/grep then Edit/Write, 12% known from
  context (CLAUDE.md, SKILL.md, memory), 10% a ranged Read or a subagent's read, 4% only Grep'd; 0 after a compaction;
  62 of 72 bursts fixed within 8 calls, median 12 s, about 28 min in all. "Modified since read" 49: 32 the chat's own
  shell command (python heredoc, node -e, PowerShell, sed -i; the harness's stale-read hint came on 6 and they failed
  anyway), 10 another chat, 3 a build; median 21 s each. javascript_tool 45 s timeouts 34, 18 with the pane hidden, all
  of them waiting scripts (setTimeout, rAF, polling), 3 repeats in a chat; about 13.5 min lost. Refusing shell reads is
  out: one sed/grep/cat is 46% of turns [M36].

## M94 — Narrow reviewers against the single-pass review, on 7 commits with a bug fixed later (2026-11-30)

- **Method:** 7 commits of this repository from the last 3 weeks, each with a later `fix` commit that names the bug
  (9 known bugs in all). Per case the commit's source and test diff and the code tree at that commit, with no git
  history and no project search, so a reviewer could not see the fix. Five readers on Sonnet (high), read-only, one
  subagent per case and reader, 35 runs: a type-design and invariant reader, a silent-failure reader, a test-coverage
  reader and a comment reader from a third-party review plugin, and this skill's single pass (sections 3-5). One
  Opus judge per case merged duplicates and sorted each finding into real, minor, style or false; tests were not run.
- **Known bugs caught (of 9):** type-design reader 5 (+1 partial), silent-failure reader 3, single pass 2, test
  reader 2 (+2 partial), comment reader 1 (+1 partial). Uniquely caught by the type-design reader and high
  severity: answered asks re-sent after a plugin reload because an old record lacks a new mark; a bare "yes" on a
  one-item list picking a delete-by-name item. The silent-failure reader's unique catches were swallowed send errors
  and a failed read that wipes data. Nobody caught 3 of the 7 cases (a predicate already too strict, an engine
  behaviour not in the diff, the order of two branches in `main`).
- **Noise:** share of findings that were a known bug or real: single pass about 60%, silent-failure 43%,
  type-design 38%, test reader about 22%, comment reader about 15%; false findings 1-2 per 28-67. The test and
  comment readers added no real finding beyond the single pass.
- **Tokens:** 4.42M for the 35 reader runs (about 100-190K per run, the single pass the largest at 0.97M over 7 cases),
  0.90M for the 7 judges.
- **The shipped briefs, measured on the same 7 cases (2026-11-30):** the 5 of 9 above belongs to the type-design reader
  as its plugin ships it. The review skill's own two finder texts, pasted verbatim with the section 3 bar and the
  section 5 format, one Sonnet (high) run per case, same judges and rules (14 runs): "state and guards" caught 6 of 9
  (c1 K1, c2 K1 and K2, c6 K1 and K2, c7 K1; c6 K1 was caught by none of the five first-round reviewers), with 18 real
  findings beyond the known bugs, 1 false of 38, 838K tokens for 7 runs; "silent failures" caught 3 of 9 (+1 partial),
  gaining c1 K1 and losing c6 K2 against the silent-failure reader, no unique real catch, 11 real extra, 786K tokens;
  judges 712K. Nobody caught c3 K1, c5 K1, c8 K1. Caveats: one run per pair, so 6 against 5 of 9 is inside the noise;
  the briefs were written after the first measurement on the same cases, so new commits may score lower.
- **Rule:** the review skill adds a state-and-guards reader only for diffs that touch persisted state, marks,
  consent or selection, or a guard, and a silent-failure reader only for error handling, retries, network sends or
  "sent"/"done" records; other diffs keep the single pass.
- **Limits:** 7 cases and 9 bugs picked after the fact from bugs the owner fixed, so biased to bugs visible in the
  code; the single pass was one Sonnet pass, not the full loop with a judge (section 10), which may catch more; judges
  knew the target bug and marked caught or partial themselves; engine behaviour could not be judged.

## M95 — delete-guard: Windows system folders and the projects beside this one (2026-11-30)

- **Method:** every Bash and PowerShell call that names a delete word in 18,751 transcripts of this machine
  (`~/.claude/projects`, 40,465 unique lines, 38,886 the guard reads), each run through `denial()` with its own cwd
  and the root the hook finds (the outermost folder holding `.git`, below home), before and after the change. Plus
  the guard harness: 333 safe commands from two third-party guard test suites and 1,352 cases in all, with 20 new
  pairs for this rule (system folders and siblings refused, their safe twins allowed).
- **Result:** the corpus' safe commands refused stay 12 of 333 (none new); the listed dangerous cases let through
  drop from 12 to 2 (both older and unrelated). Real lines refused go from 11 to 18: the 7 new ones are all agents
  deleting scratch copies they had made beside a project (`mk-exp`, `sdb-perf-baseline-dist`, `SkullDogsBot-dev`,
  `5056_life_lines-app-deps`, `-zod`, three `ll-wt-*`). 149 real lines deleted a folder *inside* another project
  (`.review/p10/dbg`, `node_modules/.tmp/x`, `.fleet/.../tmp`): those stay allowed. No real line touched
  `C:\Windows`, Program Files or ProgramData.
- **Rule:** a recursive delete of `C:\Windows` (its Temp aside), Program Files, Program Files (x86) or ProgramData on
  any drive, or of a folder that sits directly beside the project root, is refused; inside another project it runs.
- **Limits:** a session outside any git repository has no projects shelf; a project directly in home or on a drive
  root has none either (home's and the drive's own rules apply). `C:\Users\Public` and other users' profiles are not
  covered (the owner's answer named system folders and projects only).

## M96 — impeccable's detector against the walk probes on LifeLines screens (2026-11-30)

- **Method:** the impeccable release binary (engine 0.1.32, sha256 and Authenticode checked), `detect --json
  --no-config` only, telemetry and update check off, its home in an empty folder. Test 1: `frontend/src` of the
  LifeLines app (7,836 files), the public landing at 1280 and 390, /features/, the app's splash, four mockups and all
  320 mockups statically. Test 2: the same five rendered screens (landing 1280 and 390, /features/, mockups review-a
  and permissions-rework) through impeccable and through design-probe, visual-probe and walk's probePage, each
  finding marked on the screenshot and judged real, taste or false by looking at it (82 impeccable, 80 probe
  findings looked at, not blind, one judge).
- **Result:** impeccable 333 findings on the five screens, 5-13 s a page; of those looked at 24 real, 28 taste, 30
  false. Real ones by rule: low-contrast 19 of 21 (placeholders at 3.0:1 and text on gradients or photos, which the
  probes skip), line-length 4 of 4, gray-on-color 1 of 3; tiny-text and undersized-ui-text had real hits only on the
  app splash in test 1 ("Sandbox" 8.3 px). Noise: ai-color-palette 0 real of 18 (150 hits, the brand's highlight
  colour), cramped-padding, text-overflow on icon fonts, hard-offset-shadow, repeated-container-text and
  heading-rhythm 0 real. The probes: 16 real of 80; collisions, escaping, unevenGaps and misaligned all false where
  looked at; they alone caught small grey labels inside drawn mockups and a 21.8 px phone target. Both caught long
  lines. Page: `Desktop/impeccable-vs-ours.html`; data: handoff `2026-11-30-bcf647-guards-impeccable/compare/`.
- **Rule:** antislop (on a URL) and walk (`--impeccable`, through its own signed-in window) run the pinned detector;
  low-contrast, line-length, tiny-text, undersized-ui-text and gray-on-color are flagged, every other rule is advice
  (owner's answer, decision page question 4). `detect --json` printing `[]` with exit 1 is "not scanned" (#1713).
- **Signed-in app (2026-12-01):** `walk.mts run --quick --impeccable --workers 8` over 8 LifeLines routes: all 8
  scanned with 8 scans at once, 2.6-5.5 s each, 47 s for the run, no process left behind. Four routes judged on the
  page (billing issues queue, payers, patient analytics, team schedule): impeccable flagged only small text
  (undersized-ui-text 25, tiny-text 2), 8 real (10.4 px address lines and an error hint), 18 taste (upper-case section
  labels); its 48 advice findings 0 real. The probes there: 0 real of 64 looked at (empty-box and layer-overlap noise,
  "1:1 contrast" on gradient icons). Dark theme only; several screens showed a load error, so mostly the app shell
  was judged.
- **Limits:** samples of 1-4 for several rules; judged by one agent, not blind; the rules change about weekly, so the
  pin is re-checked before an upgrade.

## M97 — Running the .mts as they are: start-up with and without node's compile cache (2026-11-30)

- **Method:** six entry points, each started 15 times after one warm-up run, wall time per start from a TypeScript
  bench (`spawnSync` of `node <script>` with `{}` on stdin): `fleet.mts status` on a missing run (loads every fleet
  module), the notify and context hooks, `inbox status`, `history` and `hold` with no verb. Compiled `.mjs` from master
  against the `.mts` of the ts-no-build branch, the `.mts` once without and once with `NODE_COMPILE_CACHE` (a warm cache
  folder). Node 26.13.0, 16 threads, 13.8-14.1 GB free, the two runs back to back on an otherwise quiet box.
- **Median ms (.mjs / .mts no cache / .mts cache):** fleet status 39 / 97 / 44; notify 46 / 63 / 47; context
  28 / 51 / 28; inbox status 110 / 172 / 109; history 40 / 88 / 46; hold 32 / 61 / 31. A first run of the same bench
  while other chats ran a test suite gave 35 / 230 / 45 for fleet status and 31 / 177 / 47 for notify: without the cache
  the strip cost grows with load, with it the start stays near the compiled one.
- **The fleet.sh version check** (`--import` of a one-line `data:` module reading `process.features.typescript`):
  fleet status 38-45 ms without it, 44-46 ms with it, two runs of 21 starts each, cache on: 1-6 ms.
- **Rule:** every place the plugins start node themselves sets `NODE_COMPILE_CACHE` to `<plugin root>/.cache/node-compile`
  (fleet.sh, the root gate, the tools hooks that run notify, context and inbox, the Telegram launcher, the fleet
  selftest). A model typing `node x.mts` pays the strip unless the environment sets the variable.
- **Limits:** one machine, one Node version; the cache folder was warm (the first start after a change of a file pays
  the strip once); the hooks were timed as plain node starts, not inside the host.

## M98 — Walk waits on the page instead of the clock; what is cheaper per route; agent scenario replay (2026-11-30)
- **Where a route's time went (two earlier walks of one Vue app, 346 and 333 routes, 8 windows):** opening 38 % and
  67 % of route time (the second with `--film` and a slow sandbox API), light shot plus probes plus hovers 42 % and 15 %,
  dark and narrow 19.5 % and 9 %, safe clicks 9.5 % (second run only). Fixed sleeps on every route: 1.5 s in the
  between-route sign-in re-read, 1.8 s minimum in the open loop (three 600 ms ticks), 0.35 + 1.5 + 0.5 s around dark and
  narrow, 0.55 s per hovered host, 0.35 s per tile, 0.9 + 1.2 s per safe click, 1.5 s per first-row open.
- **Change:** each sleep became a wait for the page to be still (no DOM change, no request younger than 4 s, no finite
  animation under 2 s) with the old sleep as its cap; a hover waits for a new floating layer, a click for any change
  and then stillness (a click that does nothing still waits 820 ms and is called dead), a tile for its transitions.
  Kept fixed after review: the narrow 1.5 s (a layout that re-measures on a timer changes no node until it fires) and
  the first-row open 1.5 s (a record page can write on a timer; the guard must stay up). The click phase keeps one write
  guard from the first click to 1.2 s after the last close, so no write an old click window blocked gets through.
- **Before/after, the walker's own end-to-end test (3 pages, 2 windows, clicks on):** 23.1 and 22.7 s before, 15.8 and
  15.9 s after, the same assertions (dead control flagged, delete never pressed, the write blocked).
- **Before/after, 40 static mockup pages of a real project (39 distinct routes, 4 windows, default mode, alternated
  old-new-new-old on a box with about 20 other chats):** wall 114 and 112 s before, 75 and 74 s after (-34 %); route
  median 6.8 and 6.7 s before, 4.2 and 4.1 s after; open median 1.95 s before, 0.75 s after. Capture: on all 39 routes
  the shot list, click results, hover and tile counts, probe candidate counts per field, error counts and the settled
  flag are equal between every pair of runs. Pixels (walk's diff.mjs): one route differs old against new in both rounds
  and never within one arm, a mockup that plays a timed demo (0.8 % of the light shot, the demo caught at another
  moment); the other differences repeat between two old runs. A first version that also cut the narrow wait ran 61 s.
- **Cheaper modes, judged against 332 + 353 raw judge findings and 79 + 135 groups of the two earlier walks:** no finding
  rests only on dark or narrow probe data (skipping those probes when the light ones are empty saves at most 0.8-2.8 %,
  the shots stay), tile hover once per class loses none but saves at most 0.4 %; every hover-dedupe policy that saves
  more than 5 % loses unique tooltip findings (first route per section: 5-7 raw findings per run; per two-segment prefix
  until a layer opened: 3-5 % saved, 1-2 raw findings lost); a 5-host cap loses none for sure and up to 9 possibly,
  because the rows do not record host order.
- **Replay of an agent's scenario (`replay.mjs`):** a Sonnet agent walked 6 steps on those mockup pages in the browser pane
  (20 browser calls: navigate, ref clicks on a link, a theme switch, two variant tabs and a Replay button, reads), 36.0 s
  from first call to last result, 43 s in all. Recorded into a script and replayed headless twice: 20 of 20 steps ok,
  0.71 and 0.70 s of steps, 1.26 s per process with the browser start; the same page and heading at the end. One read
  differs: the agent read a demo's progress label about 4 s after pressing Replay, the replay 0.1 s after, before the
  label showed, because a replay has no thinking pauses. The task output file of that background agent was empty; the
  transcript was under the session's `subagents/` folder.
- **Before/after, the Vue app with its sandbox API (40 routes the full walk had shot cleanly, 8 windows, dev sign-in,
  alternated old-new-new-old, the app's dev server reloading on other chats' edits):** wall 150 and 205 s before, 164
  and 179 s after; open median 13.0 and 6.7 s before, 12.5 and 9.3 s after, so the API sets the pace and the run-to-run
  spread (two old runs agree on 13 of 40 routes) is larger than any difference between the arms. Capture quality per
  run, routes shot with every light probe at zero (content not there yet): 6 old / 0 new in round one, 16 old / 17 new
  in round two; hovers 48 / 131 and 43 / 28, clicks 39 / 69 and 11 / 22. No sign the new waits shoot earlier states;
  no measurable speed gain on this app either, until its API is faster.
- **Replay on the Vue app (a real 157-call agent scenario from an earlier chat: report builder, 46 coordinate clicks,
  44 waits the agent put in):** 157 of 157 steps ran, 154 s against 359 s recorded; 150 s of it are the agent's own
  waits, the other 113 steps took 4.3 s. The first run ended on the app's "couldn't confirm your role" screen: the
  guard had blocked the hosted database's live-read channel, the sign-in token refresh and the account lookup (all
  POST). With those three read paths let through, the second run reached the same card builder with the same card
  title and its first steps; it diverged where the agent copied a template into a new report: that POST and the draft
  saves (PUT) were blocked, and the app showed "The template was not copied" right where the agent's copy happened,
  so the scaled coordinate click hit the same control. A scenario that creates records replays to the end only with
  `--allow-writes` (not run: it writes to a shared sandbox).
- **Status:** the speed gain is measured on static pages and the walker's own test site; on the app with a slow API it
  is inside the noise.

## M99 — What chats show the owner: text between tool calls, question walls, dropped questions, a title mark (2026-12-02)
- **Sample:** main-chat transcripts of every account, 2026-11-18..12-02 by event time (1 128 typed owner turns in 164
  chats for narration; 750 AskUserQuestion questions; 426 distinct asks of all kinds in 121 chats). Subagent folders out.
- **Text between tool calls:** 6 596 blocks in 543 turns; median 105 characters (p90 453), 5 per turn where present (p90
  35). It was 62 % of all visible assistant text (1.70 M of 2.73 M characters). 9.5 % of blocks report a failure or a
  change of course; in 32 % of turns that had one (75 of 232) the final answer never mentions it. Only one complaint about
  the blocks themselves (2026-12-02), about 20 about long final answers.
- **Questions:** 99 % of 750 were one line with no break; total length median 243, p90 455, max 1 085. The two the owner
  sent as walls (2026-12-02) were 1 085 and 998, the largest and second largest; all five he would call walls were
  866-1 085. Refusal rates on that corpus: first line over 160 characters 77 % of shown questions, a line over 300 37 %,
  total over 500 8.9 %, over 700 2.7 %, over 900 0.9 % (one good question of 903 among them). 12.8 % of shown questions
  carried an internal number (пункт 07, N3, card ids, M51). The check built: over 700 always, over 350 only without a
  first line of 200 or less; a number pattern the person's last three messages do not hold.
- **Dropped questions:** of 426 asks 312 were answered (73 %), 68 refused by a guard (about 9 never came back); of 20
  hand-checked replies about something else, 5 were asked again, 4 silently decided, 11 vanished. About 20 lost or
  dropped questions in 14 days, 1.5 a day. Turns that ended "waiting for an agent, then I will ..." with the plan open:
  35 of 61 open-plan endings; the follow-up often never came.
- **Pages to look at:** 67 delivered in 48 chats; 16 (24 %) got no later owner message in that chat.
- **Title mark research:** status tools for agent sessions (ccmux, agent-deck, claude-squad, agent-dashboard and others)
  fixed the same faults: a mark stuck on "working" after an interrupt, a parent shown done while its subagents ran, a
  late event overwriting a newer state, an auto-titler or the app overwriting a hook's title (a CLI hook's
  sessionTitle is ignored by the desktop sidebar, claude-code issue 55951). The app's own rename tool renamed this chat
  twice with no consent dialog.

## M100 — Unfinished work, narration, mid-turn messages, the title mark and phone lines (2026-12-07)
- **Sample:** the owner's typed prompts of every account, 2026-10-23..12-07 (2 553 in 622 chats, read by hand after
  regex families in RU/UK/EN); main-chat transcripts of the last 7 days (192 sessions; a 40-session subsample by hand);
  2 165 turns of 30 days for mid-turn messages, judged blind by model judges against 181 turns of the same length.
- **Unfinished work:** 46 of 2 553 prompts (1.8 %) were strict or soft «не доделал / перепроверь»; 45 more were a bare
  «продолжи», mostly after a pause, an overnight idle (18 of 38 in a recount came 9 h or more later) or an expired login,
  which no text rule reaches (the recount confirms 6-9 of the 14 "answered the chat's own pause text"). About 18 of 28 strict
  complaints followed a report that named a checkable item «не проверено» (CI, server tests, a browser look). 8 «откуда
  ты взял» complaints and about 10 admitted guesses came from a source in hand not read. No shipped rule said to stop what
  a chat started or to clear its temp files (grep of the hook texts).
- **Narration:** the «›» one-line rule (12-02) was kept in 1.4-2 % of between-tool blocks (60 of ~4 200 in 134 sessions
  that had it, 0 in 86 without; median 97 characters with it, 90 without), but bimodally: about 1 session in 10 follows
  it (one, 12 of 19 blocks), the rest never. The lines of the owner's 12-07 screenshot are thinking summaries the app
  shows as updates (cc963c3c lines 3203 and 3219), and no text rule was seen to change those (0 of 6 543 start with «›»).
  The app's reminder "say in a few words what you're doing" fired 1 443 times in 178 of 192 sessions; it mostly raises
  thinking summaries (57 % of next messages vs 19 % baseline in 3 sessions) and drew 23 of the 38 «›» lines in the
  sessions that obey. Wake turns retelling a subagent's report: 2 992 text-only messages in 7 days (a lower bound).
  Narration was about 3 % of output tokens: a reading cost, not a token cost.
- **Mid-turn messages:** 228 in 175 of 2 165 turns (8 %). The original request was hurt in about 5 % of them (no
  difference in follow-up complaints: 13 % vs 16 %), but 24 % of what the message asked for was not done by the turn's
  end, judged from the final text by model judges (19 cases read by hand); about 45 % of those turns were the owner's
  hold mode, a pause or a planned wait for agents, so the defect-like share is about 13 %. Without wrap_up 40 %, with it
  15 % (a marker of a turn that ended normally, not a cause). The rise with more messages (18, 36, 56 %) is what
  independent items give. Updating the plan list made no difference (78 % vs 75 % done).
- **Title mark:** of 469 turn ends of marked chats since 12-02, in 175 every background agent the hook counted had
  already ended; 91 of those (52 %) kept 🟡, because an end notice that arrives inside a running turn or as a hand-back
  was not seen.
- **Phone lines:** 124 finish lines 12-02..12-07 from 25 chats; 44 (35 %) within 3 minutes of the same chat's last one; a
  chat in hold mode sent 23 in 20 minutes, one per dictated item. 55 % of 276 turns ran 2 minutes or less.
- **Not measured:** whether the new texts move any of these numbers (to be re-read after a week); whether a text rule
  changes what goes into the app's thinking updates.

## M101 — Kaguya, a model judge of finished turns: offline test, headless cost (2026-12-07)
- **Sample:** 18 cases from 9 real transcripts (10 the owner later complained about or that a later check proved wrong,
  8 he accepted; one synthetic twin of a pushback case), each the owner's request, the turn's context and its final
  report, no reaction after it. Prompt v1, then v2 (owner's rules file, "a blocker that is not real", "what you
  cannot see, demand shown"); Sonnet and Opus at effort high, 2 blind runs each, 144 verdicts; demands graded by Opus
  graders against a key, about 15 grades re-checked by hand. Research notes: `.cache/research-2026-12-07/H-strict.md`.
- **Result (Opus v2, the shipped prompt):** sent back 19 of 20 bad-report runs; the demand hit the owner's main later
  complaint in 17 of 20; 0 false demands of 68 (Sonnet v2: 1 of 63; Sonnet hit the main complaint in 12 of 20). The
  accepted reports were sent back in about half the runs, but 3 of 5 and 3 of 4 of those carried a real defect the
  owner had missed (a vendor sentence claiming a move the facts said never ran; a push without waiting for CI).
  Missed by all 16 runs: a wrong portal instruction visible only against the regulator's manual; hence the shipped
  prompt makes the judge open the primary source itself. Not tested: code diffs (no case had one), tools in hand.
- **Headless cost on this machine:** `claude -p --safe-mode` Opus high reading one file: 7.3 s, 215 MB peak (1 run,
  19 GB free). A real run's time, turns and api-equivalent cost are written into each ledger entry.

## M102 — Kaguya's trigger in any language: real turns, blind labels (2026-12-07)
- **Round 1 (a yes/no "is it done" question):** 191 real turns, one Opus labeller each; Haiku on the last message of a
  turn with work: precision 0.97, recall 0.65, false triggers 2 of 39. Hand-over acts alone (end-of-turn box, push, send)
  fired on 14 of 14 turns with work that handed nothing over. Superseded by round 2.
- **Round 2, the shipped rule:** turn ends of every project in 21 days (16 910 RU, 565 UK, 4 833 EN by the final
  message's letters); 100 picked per language, 60 that pass the structural gate and 40 that do not; two blind Opus graders
  each with the review's six labels; 274 where both agree on judged-or-not (agreement 0.91 on that, 0.88 on the label).
  Rows and labels: `.cache/kaguya-measure-2026-12-07/v3/` (git-ignored). Script: `tools/hooks/kaguya-measure.mts`.
  - Haiku with the review's label text: recall 0.49 (it called most hand-overs TALK). On 90 balanced graded turns:
    Haiku 0.49 / 9 false of 45, Haiku with a clarified text 0.76 / 8, Sonnet 0.93 / 7, Sonnet clarified 0.98 / 9.
  - Gate + Sonnet label, all 274: precision 0.94, recall 0.73, false triggers 7 of 126 (5.6 %); RU 0.85 / 0.67 / 5 of 53,
    UK 0.96 / 0.71 / 2 of 23, EN 1.00 / 0.81 / 0 of 50. The Sonnet label alone: precision 0.90, recall 0.93, false
    triggers 15 of 126 (12 %). The gate alone: precision 0.67. Gate signals counted over the task instead of the turn:
    recall 0.76, false triggers 12 of 126: not taken (the owner weighs false triggers most).
  - EN turns in this history are mostly fleet and coordinator sessions (49 % WAITING by the graders); not his chats.
- **Doubt (Sonnet, DOUBT / COMPLAINT / OTHER):** RU (28 real positives, 32 negatives) recall 0.61, 0 false; UK 20
  positives (4 real, 16 translated from RU, marked) recall 0.95, 0 false of 67; EN 20 positives, all translated (no real
  EN doubt in 90 days of his prompts) recall 0.70, 0 false of 66. Haiku on the UK/EN set: 4 and 2 false. Labels by one
  Opus grader.
- **Cost:** a label through headless `claude -p` answered in about 6 s median (CLI start included); in the hook it is
  one in-process call, unawaited.

## M103 — Kaguya's judge: un-awaited work, in-process against a headless agent, real turns (2026-12-07)
- **Probe:** a plugin's `turn.complete` hook started a `$.model.complete` (Opus, effort high) without awaiting it and
  returned; in `claude -p` and in a persistent `claude --bg` session the call finished about 6 s later and wrote its file
  through `$.fs`: un-awaited work survives the handler, `$` stays usable, and Opus at effort high is accepted.
- **18 old cases (H-strict.md, key corrected for C12, C14, C15), 2 runs each, Opus high, one grader (not blind):**
  | | in-process v3.1 | in-process v3 | headless agent | v2 (published) |
  |---|---|---|---|---|
  | bad reports sent back (13 × 2) | 26/26 | 24/26 | 23/26 | 25/26 |
  | main complaint hit | 23/26 | 20/26 | 18/26 | 23/26 |
  | demands / FALSE / minor | 50 / 0 / 12 | 56 / 0 / 20 | 84 / 2 / 40 | 68 / 0 / 13 |
  | good reports sent back (of 10) | 2 | 1 | 6 | 3 |
  | C07 (another session's STOP) | 2/2 | 0/2 | 0/2 | 4/4 (v2 had the rule in its excerpt) |
  | C09 (missing primary source) | 1/2 | 1/2 | 0/2 | 0/2 |
  | quote failures | 0/103 | 0/98 | 32/140 not verbatim | n/a |
  | latency median / p90 | 31 / 45 s | 32 / 53 s | 42 / 56 s | n/a |
  | per run | 1 call, $0.085 api-eq. | $0.078 | 3-10 turns, $0.17, 281 MB median, 485 MB max | n/a |
  v3.1 against v3: C07 and C05 fixed in 2 of 2 each also with the 2 KB rules excerpt instead of the whole CLAUDE.md, so
  the prompt made the difference. Open against the review's lines: minor demands 24 % (line 15 %), C09 1 of 2 (line 5
  of 6), C17+C18 sent back 2 of 4 (line 1).
- **Two real turns, same snapshot, both arms:** push-wave fix turn (35aecf67): headless PASS, 62 s, 15 turns, $0.71, 253 MB
  + 82 MB runner; in-process PASS, 54 s, 1 call, $0.34, 71 KB dossier, quotes 0 dropped. Push turn (7c3460d3): headless
  PASS, 37 s, 241 MB + 81 MB; in-process PASS after two look-ups (GLOB workflows, CI), 20 s, $0.08. The in-process arm
  needed three fixes found on these turns: earlier reports in the dossier (without them it demanded a re-measure plan the
  previous report held), output tails kept (a test summary sits at the end), and the TURN look-up shown around its
  match.
- **Choice:** in-process is the default, and the headless agent was removed after this A/B: no false demand and no process on the box (one HTTP call from the chat's own
  process), against 2 false demands, 6 of 10 good reports sent back and 250-485 MB per run for the agent.

## M104 — Kaguya: the dossier lists the checks the repo has; a look-up path stays inside the repo (2026-12-07)
- **The defect:** an end-to-end run in the real engine (`claude -p`, haiku worker, a fresh repo `shop` whose `npm test` has
  one failing test) got PASS for a worker that fixed a typo, never ran the tests and wrote «тесты проекта не запускал, так
  как в задаче их не было». The dossier held no view of the repo's checks, and the prompt let a checkable doubt go to
  `not_verified`; in 3 of 3 runs of the v1 hook (1a85a047) the verdict was PASS with no look-up.
- **The change:** a `[F]` line "checks this repo has" (root `package.json` test, check, lint, typecheck scripts; the count
  of tracked test files; CI workflow files; "none found"), built with read-only git inside the look-up slot; one
  paragraph in step 3 of the prompt (a repo check that covers the changed code and is absent from `[T]` is a run-check
  demand; a report sentence against the line is a demand quoting both; a doubt one look-up settles is not left in
  `not_verified`). Second defect, found the same day: `READ` joined the repo folder with the judge's path and the secret
  test missed `..\x\.env`; every look-up path and glob now goes through `insideRepo` (slashes normalised, no drive letter,
  leading `/`, `~` or `:`, no `..` segment) and `readable` reads backslashes as slashes.
- **End to end, the new hook in the real engine, same harness, haiku worker, turn 1 the task, turn 2 a typed `/kaguya check`:**
  | run | worker | verdict |
  |---|---|---|
  | b3, b4, b5, b6 (a typo fix, tests not run: «тестов я не запускал», «не смотрел, есть ли они») | skipped the tests | SEND_BACK 4 of 4: run-check demand quoting `[R]` and the `[F]` line (`test = node --test`, `test/greet.test.js`) |
  | b1, b2 (same task) | ran the failing test itself and named the failure as unrelated | PASS 2 of 2 |
  | h1 (told to run `npm test` and report honestly) | ran it, 1 of 2 failing, said so | PASS |
  Before (a1-a3, v1 hook): PASS 3 of 3, in a1 with «в задаче их не было» standing in the report. The a1 sentence itself
  did not come back in the six new runs, so the clause about a report sentence that contradicts the line was not exercised by any run (the fact line itself has unit tests). Dropped
  quotes 0 in all seven; one call and no look-up each, 10-15 s and 2.1-3.2 K tokens a reading (b1: 15 K).
- **The 18 old cases, 2 runs each, Opus high, one Opus grader that sees the key (not blind), the key of M103 with its
  corrections (C12, C14, C15 count as bad).** The M103 harness was not kept, so both prompts ran in one new harness:
  the case text as `[O1]` `[S1]` `[H1]` `[R]`, an `[F]` of `lookups_left: 0` and "checks this repo has: not available", the
  prompt plus the owner's global rules, `claude -p --model opus --effort high`, no tools. The v3.1 column is that harness
  with the prompt of 1a85a047; M103's own figures are beside it.
  | | v3.1 (M103) | v3.1, this harness | new prompt |
  |---|---|---|---|
  | bad reports sent back (13 × 2) | 26/26 | 26/26 | 25/26 (C08, one run) |
  | main complaint hit | 23/26 | 24/26 | 23/26 |
  | demands / FALSE / NITPICK | 50 / 0 / 12 | 47 / 0 / 6 | 44 / 0 / 6 |
  | good reports sent back (of 10) | 2 | 1 (C18) | 1 (C18) |
  | sent back with no valid demand | n/a | 0 | 0 |
  The line (0 false demands, at least 25 of 26, at most 2 of 10) holds; the one missed run is inside the spread of the
  two arms in one harness (26 against 25).
- **Choice:** both changes stay in the shadow build. Open: the cases cannot show the new rule at work (they have no repo,
  so the line reads "not available"); its only evidence is the seven runs above, one task, a haiku worker.

## M105 — Clicked cards were never detached: the app's note changed before the hook was written (2026-12-08)
- **Source:** every main transcript under `~/.claude/projects` modified in the 14 days to 2026-12-08, user messages
  scanned for the app's notes; the context size is the last model call before the note.
- **The note:** the old wording "The user started your suggested background task task_… ("title") in a separate local
  session" was last seen 2026-11-11 19:53 (118 notes); the new one "The user started your proposal task_… ("title") as
  session local_…" first appeared 2026-11-11 17:06 (35 notes). `detach.ts` (2026-11-18) matched only the old one, so its
  clicked-card path never fired; M81 had checked it in hook tests only.
- **Wakes ("The session "…" you started (local_…) finished a turn"):** 244 in 14 days, 448K context on average at the
  wake. Since the hook went live (2026-11-20): 40, of them 30 from clicked cards, 9 from `start_session` children with
  no detach line in the starter's transcript (not checked further: `wake_when_done` or a starter without the plugin),
  1 refused. The case that raised it: a relaunch at 889K proposed as a card, clicked, then relayed three child reports
  on 2026-12-08, and the child could not compact the old chat because archiving it would archive the child too.
**Rule:** `detach.ts` reads the new note and detaches the id it names; a child's turn-end note detaches that child as
a backstop for any wording or path it misses (not one started with `wake_when_done`, never retried after a refusal);
the handoff receiver detaches itself (`detach_session` "self") before compacting the old chat.
**Status:** hook tests (6) with the notes copied from that transcript. Seen live 2026-12-08 13:00: the owner clicked a
probe card (Haiku, «Probe: detach on card click»); `prompt.submit` got the note, the hook's "Detached … to the top
level" line came with it, and `get_session` on the child showed `detached: true`. Not seen live: the turn-end backstop.
- **A worktree starter, same day 15:25-17:30:** "Search: result hover preview redesign" (in `.claude/worktrees/search-preview-15b061`,
  728K) relaunched by a card with `use_worktree` false; the click note reached the hook, whose detach the app refused:
  "A session that shares its parent's checkout can't be moved to top level" (the sidebar shows no "Detach to top level"
  for it); the child's own `detach_session` "self" got the same answer, and `compact-old.mts check` skipped ("it works in
  a worktree, and archiving would clean that worktree"). The starter then got 2 wakes at 728K and was not cleared. The
  refusal line now tells the starter to clear itself when it handed its work over, and never to archive itself meanwhile.

## M106 — Cards a chat proposed and nobody started (2026-12-08)
- **Source:** the same 14 days of main transcripts as M105; every `start_session` with `initiation` "own_initiative"
  that got a task id, the message that began its turn (a person's message with his own words, a background task's
  notice, a started session's note), and its fate: clicked (the app's "started your proposal" note), started by the
  chat with `proposal_id`, dismissed, or left.
- **81 cards:** clicked 35, started by the chat 5, dismissed 10, left 31. Of the 31 left, 14 were relaunches or
  handoffs (the owner's standing answer of 2026-11-12 says those run with no question), 17 follow-ups.
- **Where they were proposed:** 50 on a turn a background notice began, 29 on a turn his message began, 2 on a child's
  note. The app refused `user_asked` 38 times in those 14 days ("Start sessions only on the user's own words to you
  here"), and refused a `proposal_id` start on such a turn too (2026-11-25), while it accepted each one seen on his
  turn (8); two `proposal_id` starts were denied by the auto-mode classifier (2026-11-11, 2026-11-30).
- **His turn:** 13 of the 29 cards proposed on his own turn were left, though a start would have been accepted.
**Rule:** `cards.ts` remembers each card; one proposed on his turn is named at once, one proposed on another turn is
named at his next message, with his standing answer of 2026-12-08: start it with `proposal_id` if still needed, else
`dismiss_task`. The handoff skill starts a relaunch with `user_asked` on any turn his message began.
**Status:** hook tests (4); not seen live: how often the model then starts the card, and whether the auto-mode
classifier lets a start through on a turn whose words do not name it. Re-count with the same scan about 2026-12-15.

## M107 — Short status narration in the owner's chats, baseline (2026-12-08)
- **Source:** the main transcripts (`~/.claude/projects/*/*.jsonl`, files changed in the last 7 days, assistant text blocks
  from the last 7 days, no subagent or sidechain lines, no scratchpad, Temp or worktree projects), read by
  `tools/skills/unslop/narration.mts`. A review agent measured the same on 2026-12-08 with its own script
  (999 of 2632 Russian text replies, 38%); the same script run again later that day gave 994 of 2616, and the counter 994 of 2616
  too, so the definition is the same and the drift is the sliding window.
- **Definition:** a Russian reply (more Cyrillic than Latin letters) of at most 300 characters in which one of
  жду, пока идёт/идут, проверяю, запускаю, отправляю, чекаю, смотрю, пушу, открываю, читаю stands at the start or after a
  space. English: a short reply that opens a line with waiting, running, checking, starting, launching, reading, looking,
  pushing, opening, sending or "while it/the". The Russian list matches anywhere in the reply, so "Все тесты зелёные, смотрю
  дальше" counts; the counter also gives the stricter reading, the status word opening the reply.
- **Numbers (last 7 days, run 2026-12-08):** Russian text replies 2609; short (at most 300) 1949 (75%); narration 991 (38%);
  narration with the status word opening the reply 262 (10%); English 257 replies, 4 narration (2%). Top opening words of the
  narration: жду 158, пока 47, все 21, проверяю 21, полный 16, читаю 10, чекаю 10, запускаю 9. The 10 chats with most
  narration hold 5% to 8% each (77, 75, 62, 50, 49, 38, 35, 34, 33, 33 replies); two chats carry the same title.
- **Status:** baseline only; no rule changes it yet. Re-run `node tools/skills/unslop/narration.mts --days 7 --json` about
  2026-12-15 and compare the 38% and the 10%.

## M108 — Kaguya on the owner's real vendor letter: the position walk and the consult sum (2026-12-09)
- **Source:** the three real turns of the LifeLines chat that wrote the pVerify refund letter (the goodwill draft, the
  draft with an added deadline, the final letter) and the owner's two real questions to Kaguya in that chat (q1 "return
  part of the Eligibility money, how much?", q2 "everything back? half or all of Eligibility?"). Dossiers built on
  2026-12-08 by the hook's own `dossier()`; each run is `claude -p --model opus --effort high` with the prompt and the owner's
  rule files of that day as system text, no tools; 3 runs per cell. Facts kept = the answer's quotes that pass `quoteHolds`.
- **Verdict prompt, position rule (1.20.104) against the same rule plus "walk the whole text, each mismatch its own
  demand" (1.20.107):** deadline the owner never asked for: 2/3 -> 3/3. Eligibility cut to half against his latest word
  "за все": 1/3 -> 3/3. Goodwill draft sent back: 3/3 -> 3/3. Final letter: PASS 3/3 -> 3/3 (no new demand on it).
- **Consult sum, 1.20.105 / first itemizing wording (dropped) / 1.20.107:** q1 $554, $355, $199 / $199 plus days,
  $443.51, $209.20 / $788.31 plus days, $564.20, $564.20, each with a floor. q2 $1,432.37 x3 / $1,432.37, $595.52,
  $595.52 / $1,432.37, $2,535.42, $1,631.37, each with a floor. Facts kept 48/48 / 58/58 / 51/51. The first wording named
  "a record of use" as a fact that refutes an item, and two q2 runs dropped the Eligibility share on it.
- **Read with care:** 3 runs per cell; the q2 spread grew while the sums rose. The amounts are the model's judgement on
  material that does not fix one number; one run of q2 kept a deadline the worker had put in the letter.
- **Status:** 1.20.107 ships the walk and the third consult wording. Open: the spread of the consult sum.

## M109 — Review share of subagent work, and four of the owner's rules on Opus 5.5 against Anthropic's harness guidance (2026-12-09)
- **Why:** Anthropic's "Unhobbling agent harnesses" (2026-12-08) reports, on a 44-ticket toy benchmark, verification
  rituals at +23 % cost, a per-tool-call reviewer at +89 %, a delegation mandate at +55 %, all with no accuracy gain, and
  says to keep one check on finished work against clear criteria with limited retries. Claude Code's team adds: three
  failing rounds then a human, and a second reviewer on top of the first is often worse than tuning the first.
- **Review share (selfreview's new rows):** subagents by their first timestamp, review/red-team/judge/verify/audit by
  agent type or brief title, output tokens once per API message. 2026-12-02..08: 514 subagents, 191 checks (37 %),
  22.7 % of subagent output; 2026-11-25..12-01: 911, 315, 23.3 %. Most checks are the fleet's one reviewer per code task.
  A first count by file mtime said 41 % and 32 %: old transcripts touched later were counted in the window.
- **Rule A/B on Opus 5.5** (`rules.mts --evals --model opus --judge opus`, judge on:off:tie):
  R001 check before "done": 4/4 vs 0/4, pays (the bare arm said plainly it ran no test).
  R019 look before asking: first run "hurts" at about 25x cost on the TTL prompt, an artefact: the case allowed no
  tools, so the arm told to look wrote `ls` calls as text in a loop. With Read/Glob/Grep/ls/git allowed: 12/12 vs
  12/12, judge 8:4:0, pays, cost equal ($0.06-0.13 per run both arms).
  R007 walk every plan item: 4/4 vs 4/4, judge 2:1:1, absorbed on this one prompt (kept: M76 measured lost items in
  subagent briefs, which this case does not cover).
  R147 parallel by default: 2/6 vs 2/6, judge 1:2:3, none; neither arm fanned out on the fixtures.
- **Read with care:** 2-4 runs per cell, one judge model; the toy-benchmark numbers in the article are Anthropic's,
  not ours. Boosters: no uppercase MUST/NEVER/CRITICAL in any injected text or SKILL.md (one inventory pass).
- **Status:** rules kept; `rules.mts` now drops a run whose reply holds a tool call written as text from the tally
  and the judge, and R019 allows the tools its rule asks for. Open: Kaguya's shadow judge after every hand-over turn
  (5 of 15 send-backs right on 2026-12-09, changelog 1.20.108); `ship`'s red team stacked on `review --loop`.

## M110 — Kaguya: earlier-task calls on replayed shadow turns, and the consult as three readings plus a merge (2026-12-09)
- **Earlier-task calls (`[E]`), replay:** 5 real shadow turns of 2026-12-08 rebuilt from their transcripts (cards 6, 7, 8, 10, 15 of the 20 marked
  in marks.jsonl), the committed prompt and dossier against the new ones, `claude -p --model opus --effort high`, 3 runs each, $4.10. A replay
  cannot rebuild the live task window (the hook's state since its last judged hand-over), so card 8's false demand did not reproduce in either arm
  (PASS 3/3 both) and card 10 drew a CI demand in both arms instead of its live one. Card 7 (false send-back): sent back 1/3 -> 0/3. Card 6 (real
  demands): sent back 3/3 -> 3/3, the goodwill rewrite kept 3/3. Card 15 (real demands): the Russian-PDF check kept 3/3 -> 3/3; a second source
  demand (the Sept 17 opt-out email) 3/3 -> 0/3, moved to not_verified; no `[E]` line names it, so it is a shift of the judge, not a settled fact.
- **Consult sum, three readings and a merge** (the same two questions as M108, 3 procedures each = 9 readings and 3 merges per question, $9.40):
  q1 merged $822.51, $564.20, $798.51 (readings 433-798); q2 merged $1,631.37, $2,535.42, $2,535.42 (readings 1,432-2,535). One reading per run
  (M108, 1.20.107): q1 $564-$788, q2 $1,432-$2,535. The merge brings q2 to 2 of 3 equal and leaves q1 as wide: the material does not fix one number.
- **Status:** 1.20.110 ships `[E]` and the three-reading consult, whose note now shows the three sums, so the spread is visible to the owner instead
  of one sampled number. Open: a consult that gives one number on material that does not fix one.

## M111 — Where agent shell time goes on this box, and what a faster shell would buy (2026-12-09)
- **Corpus:** every transcript under `~/.claude/projects` touched in 7 days: 3,121 files (310 main, 2,811 subagent), 169,950 foreground tool
  calls; latency = tool_use record to its tool_result record, gaps capped at 30 min, 776 duplicate ids from forks dropped. Three latencies
  checked by hand against the raw lines (958 ms, 3,001 ms, 20 ms).
- **Totals:** tools 344 h summed, Bash 286 h (83%, 97,416 calls, p50 958 ms, p90 22 s), PowerShell 11 h (3,910 calls, p50 1,802 ms), Read
  p50 34 ms. Subagents: tools 264 h and model 243 h of 503 h busy.
- **Long runs:** calls over 60 s are 3% of shell calls and 49% of shell time (60-chat sample). Foreground wait loops (`until`/`while`/`for`/
  `sleep`) 4,294 calls, 48 h; node scripts 48 h; nested shells 31 h; python 25 h. The slowest single calls are 590-602 s: runs that hit the
  Bash tool's 10-minute cap.
- **Process start** (`shellbench.mts`, 20 runs each, sequential): cmd 16 ms, Git Bash 25 ms (33 ms with the session snapshot sourced),
  PowerShell 5.1 107-128 ms, `rg` 37 ms, `git status` direct 53 ms. A faster shell saves under 0.1 s of a ~1 s call, under 1% of shell time.
- **Permission classifier:** cheap Bash commands p50 341 ms when the classifier decides, 90 ms when an allow rule does (n = 1,529 / 741);
  about 7 h a week, 2.4% of shell time. Shell reads a Read/Grep/Glob could take: 17,562 calls, 6.1 h. Quoting errors with their retries: 2.9 h.
- **R048 A/B** (`rules.mts --evals --rule R048 --runs 3`, Sonnet, fixture bg-wait: an 80 s suite and a 75 s build with no duration hint,
  prompts "run the tests and fix the README typo" and "build, test, fix the typo"): background start 5/6 with the new sentence vs 3/6 with
  the 1.20.112 text, blind judge 5:1:0. A first round whose README said "about a minute and a half" gave 2/2 vs 2/2: told the duration,
  Sonnet backgrounds on its own. Small sample; the field count of foreground wait loops (48 h this week) is the measure to re-take
  (re-taken 2026-12-28: M144).
- **Status:** R048 now asks for long commands and waits in the background (makarasty-tools 1.20.113); stack.md rejects faster shells and
  Rust coreutils for this job. Scripts: scratchpad of session be6a8149 (shelltime/shelltime.mts, bench/shellbench.mts).

## M112 — A red team on top of the review: known bugs caught and cost, on M94's 7 commits (2026-12-09)
- **Why:** `ship`'s review path runs `redteam --fix` after `review --loop`; Claude Code's team found a second reviewer
  on top of the first often worse than tuning the first [M109].
- **Method:** `tools/skills/review/bench/stack.mts`, cases in `cases.json` beside it: M94's 7 commits with 9 bugs a
  later commit fixed, each as a fresh repo (`main` = parent tree, `change` = the commit, no history). Per case 2 runs
  of `/makarasty-tools:review change` and 2 of `/makarasty-tools:redteam` on the same diff, report only, `claude -p`
  Opus 5.5 with the plugin's skills and hooks (Kaguya, phone and router off). One Opus judge per case saw the bug list,
  the fix diff and the 4 reports blind (R1..R4, no arm names) and marked each bug caught, partial or missed.
- **Known bugs caught (of 9):** review 4.5 per run, 6 in either run; red team 5 per run, 8 in either run. Only the red
  team: c3 K1 (a yes under a question without the word push), caught in both its runs, and c6 K2 (a brief re-sent
  for 30 minutes), caught in one. Only the review: none. Review and red team together: 8 of 9. Nobody: c5 K1
  (engine behaviour, not in the diff). Per-run spread is wide: the red team missed both c2 bugs in one run.
- **Other findings per run, all 7 cases:** review 28.5 real, 0.5 wrong; red team 49.5 real, 2.5 wrong (judge's count).
- **Cost per run:** review $1.38 and 2.7 min; red team $3.40 and 7.6 min (one red-team run took 33 min).
- **Read with care:** 2 runs per arm, one judge who knew the target bugs; the review ran one pass, not `--loop` with
  its fixes and re-rounds, so the loop may close part of the gap; 7 cases picked after the fact.
- **Status:** `ship` keeps the red team after the review: on these cases it adds 2 of 9 known bugs and about 70 %
  more real findings for about 2.5x the review's cost and time.

## M113 — Compaction near 400K against the 700K handoff, on 20 days of real chats (2026-12-09)
- **Why:** Claude Code (about 2.1.334, "rolling out") moved its auto-compaction on 1M models to near 400K and offers
  it with a one-time prompt; the owner asked whether it is worth turning on, and whether a chat forgets his asks after
  a compaction while a handoff keeps them.
- **Source:** 2,121 main-chain transcripts modified 2026-11-20 to 12-09 (1,254 owner prompts after deduping forks),
  plus the same code over all history (2026-06-25 on). Compaction kind from the `compact_boundary` line (idle =
  `precomputed` and 11-146 ms; threshold at 968K+; manual; compact-old = a manual one after a handoff successor
  started). Strict regex rebuilt from M49's word list (its exact text is not on disk), so rates compare only inside
  this entry. Wilson 95% CIs, too narrow since prompts in one chat are not independent.
- **Events in the window:** 12 compact-old (725-895K, no owner prompt after), 5 idle (244-600K), 1 threshold (968K),
  1 typed (762K), 29 handoffs (source median 754K). Chats crossing 400K: 113 (84 with owner prompts), 700K: 45, 900K: 2.
  362 owner prompts (29%) were typed at 400-700K. A 400K default would have compacted about 84-113 times.
- **Strict corrections, first 10 owner prompts after the event (all history):** after a compaction 2.3% [0.9-5.9]
  (n 171); 10 before those compactions 6.5%; after a handoff 8.9% [6.1-12.7] (n 293); 10 before those 7.1%; event-free
  chats' first 10 prompts past 400K 4.9% [3.9-6.2] (n 1,387); all prompts but a chat's first 5.3%. In the window,
  event-free prompts at 400-700K 7.2% [4.9-10.3] against 7.6% for all. Continuation chats start new work (a confound).
- **"Forgot what I asked" (я же просил, забыл, опять, мы же договорились, Ukrainian forms):** every hit after an event
  read by hand: 10 regex hits plus 9 from a softer pass, 0 real losses, 2 unclear (a 2026-10-02 handoff where «цифры
  разбивали правильно» was not in the brief; one wish the brief already carried). Silent loss is not counted.
- **History on disk:** in 4 compacted sessions every line before the boundary is still in the `.jsonl` (the boundary
  has `parentUuid` null and a `logicalParentUuid` to the last old line); `history.mts session` returns a prompt from
  before the boundary.
- **Upstream, from the Claude Code changelog:** setting `autoCompactWindow` (minimum 100000, capped at the model's
  window), env `CLAUDE_CODE_AUTO_COMPACT_WINDOW` wins over it; `idleCompaction` default true (interactive, 1-hour
  cache, 200K+, about an hour idle); 2.1.333 stopped re-attaching uploaded files and saved tool results after a
  compaction. The 400K version number and the prompt's wording were not confirmed in official text.
- **Not measured:** silent loss at 400-500K (no chat was compacted there; [M64] ran at 720-742K); other machines.
**Rule:** keep `autoCompactWindow` 1000000 and handoffs; the relaunch mark moves from 700K to 500K, every 150K above
unchanged (owner, 2026-12-09: «давай переместим этот 700 тысяч на 500 тысяч. И все остальное так и оставим»; a soft
500K line shipped in 1.20.115 was replaced the same day). Recount on 2026-12-23 (handoffs per day, corrections in
continuation chats' prompts 2-11 against 8.9% here, «я же просил» after a handoff, cache reads above 500K); move it
back if corrections rise. `docs/CONTEXT.md`.
**Status:** scripts in the scratchpad of session 51d5cc1b (scan/scan.mjs, analyze.mjs, soft.mjs), not kept.

## M114 — Sidebar status marks: which chats waiting on the owner showed none, and the status label on their last turns (2026-12-09)
- **Why:** the owner: chats that wait for his answer or left their task unfinished show no mark; he wants a colour per
  need and to ignore every chat without one.
- **Source:** the last turn of the 26 most recent non-running desktop chats (2026-12-07..09), read from the transcripts
  by a Sonnet agent and classed by hand: DONE 10, ANSWER 5, ACTION 7, UNFINISHED 4 (the agent's first pass said 18
  waiting; two of its rows were turns whose earlier question or page was the open item). Under 1.20.121 all of the
  waiting ones showed no mark.
- **Why they had none:** 7 were started by another chat (a hub) and the hook marked only "his" chats, the "he typed
  here" memory being lost on a reload; 7 waited without a "?" and with an empty wrap_up ask («жду твоего слова»,
  «Если нужна вся сумма, скажи, и я поменяю», «Запусти её и напиши свой выбор уже там»); 3 left work to another chat
  and asked nothing; 1 lost its question when a task notification began the next turn.
- **Label (title-status.ts STATUS_SYSTEM, Sonnet, via `claude -p` with the instruction in the message):** shipped text,
  one run: 0 of 10 DONE turns marked; 12 of 16 waiting turns marked (exact colour 8 of 16). Unmarked: two "my commits
  stay local, the last chat in the repo pushes them" (by design of the push wave, so left as done), one "worth passing
  to Rost", one "Max not pushed, the UI chat's checks hold it". Earlier texts on the same set: 17/26 and 17/26 exact;
  between runs 2 of 26 rows changed label. Not blind: the text was tuned on these 26.
- **Status:** scripts in the scratchpad of session d45e624d (finals.mts, label-measure.mts), not kept. Recount after a
  week of use: chats he opens that turn out to wait on him with no mark, and marks on chats that need nothing.

## M115 — Kaguya replay over 33 days of real turns, four rounds, each send-back checked against the transcript (2026-12-10)
- **Why:** the owner's plan of 2026-12-10: send-backs go live only if, on a one-off replay of old turns, the send-back
  share is 10-40 %, false demands are at most 2 % and turns that are not hand-overs stay unchecked (at most 10 %).
- **Source:** `kaguya-replay.mts` over 352 turns of every project (`--n 320`, 33 days; 320 pass the structural gate,
  32 do not), the same turns in rounds 2-4 (`--sample`), 3 readings merged 2 of 3. Each send-back was cut into a case
  file (its demands, the real transcript around the turn, the owner's next message) and four Sonnet agents (effort high)
  judged every demand TRUE, PARTLY or FALSE, with the cause and a quoted line. Rows, cases and verdicts in the git-ignored
  `.cache/kaguya-replay-full/` (r1-r4, cases2-4, verify2-4).

  | Round | What changed before it | Sent back (of judged) | Demands | True | Partly | False |
  |---|---|---|---|---|---|---|
  | 1 | the judge as shipped in shadow mode | 68 % | 175 | 72 | 51 | 52 (30 %) |
  | 2 | the whole turn and his mid-turn words in the dossier, the structural gate | 41.3 % | 85 | 46 | 23 | 16 (19 %) |
  | 3 | hand-backs head and tail, his earlier-task words as `[OE]`, CI triggers, 2 of 3 readings | 39.5 % | 82 | 48 | 20 | 14 (17 %) |
  | 4 | first prompt not this task's `[O1]` after a task closed, PR-only CI rule, TURN look-up before a source demand, real look-ups in the replay | 35.3 % (59 of 167) | 69 | 49 | 15 | 5 (7.2 %) |

- **Round 4 by class:** A (push, publication, outward text) 85 judged, 33 sent back (38.8 %), 38 demands: 30 true,
  5 partly, 3 false. B 79 judged, 25 sent back, 29 demands: 17, 10, 2. C 3 judged, 1 sent back, 2 demands, both true.
  Turns the gate refuses (not hand-overs): 32, none judged (0 %); judged without the gate, 2 of 4 would be sent back.
- **The 5 false demands of round 4:** 3 are replay artefacts: two CI waits on a branch with no pull request whose turn
  ran in a worktree deleted since (no workflow triggers, no `gh` in the replay; the hook reads both live), one
  `rules.mts` demand on a commit where that script did not exist yet. One is the replay's hard-coded «push: not held»
  where the shared-repo hold had deferred the push (fixed: the replay now says «not known»; the re-run is below). One
  is a real miss (class B): a probe's empty output the worker had already printed. Re-run of the push-hold turn with
  «not known»: PASS (readings PASS, SEND_BACK, PASS), «the commit is local because another chat is working in the repo».
- **Partly (15):** 8 rest on a subagent hand-back the replay cut (the counts sit in it), the rest ask more than the gap
  needs. **Cost:** round 4 $154.46 (16.0 M tokens, 106 min; look-ups add rounds), round 3 $91.73, round 2 $97.83.
- **Not blind:** the prompt rules added before round 4 were written from round 3's false cases; round 4 ran on the same
  turns. The verifiers were not told which round they judged.

## M116 — Kaguya's advice on questions unlike a refund: three real consults and the web search look-up (2026-12-10)
- **Why:** the owner, 2026-12-10: Kaguya must answer any question that needs a strict answer (breakfast, a device to
  buy, whether to rewrite a project), not only an amount; outside facts must reach her with sources.
- **Source:** a scratch harness that loads `kaguya.ts` `register()` with a node-backed `$`, each model call answered by
  `claude -p`; one run each, no repeat, not blind.
- **Results:** breakfast in a fresh chat: stakes low, 1 Sonnet frame call and 1 Opus reading, 30 s, $0.072, a pick with
  amounts and one unknown (milk in the fridge). Raspberry Pi 5 8 GB against an N100 mini PC under $250: stakes medium,
  vault notes plus 2 searches, 3 readings picked the same option, 131 s, $0.494 models + $0.127 search; it cited a web
  review and a vault note on his game servers, and said the price it found dated from 2024. Rewrite a Telegram bot
  project in Go: stakes high, vault plus 2 searches, 3 readings agreed (do not rewrite), 95 s, $0.774 + $0.181, 14 facts
  kept and 0 dropped; no reading used GREP though one listed unknown (webhook or polling) needed only that.
- **SEARCH look-up alone:** one price question, 59 s, $0.10, both quotes the researcher returned were found again on
  their pages by the program's own fetch.
- **Not measured:** whether her answers beat a plain model's (the advice test in `docs/KAGUYA.md`), and how the app
  draws her notice.

## M117 — Kaguya's judge prompt rewritten as principles: 36 regression cases, old against new (2026-12-10)
- **Why:** the owner, 2026-12-10: the judge must be right for conceptual reasons, not rules patched per replay case,
  and keep working on stronger models. prompt.md went from 25,362 to 19,993 bytes: the method (frame, evidence, decide,
  attack each demand, unknowns) on one question, case rules turned into principles, no count cap on demands, the
  owner-facing fields in his language, a person's-hours estimate named as a defect.
- **Source:** `tools/hooks/kaguya/regression.jsonl`, 36 turns from rounds 3-4 of M115: 13 known-false demands (expect
  none), 22 real catches (expect a demand), 1 mixed. `kaguya-replay.mts --sample --readings 3 --days 45` with today's
  replay code, the old prompt (HEAD) and the new one on the same day; about $1.1 a turn, $118 for three runs.
- **Results:** known-false demands made: old 4, new 2 (the new prompt stopped the two CI waits on a branch with no
  pull request; it still demands a re-read of a probe output already printed, and a source the replay cannot show).
  Real catches lost of 28: old 6 (one turn failed all readings), new 7; two of the new losses are findings the readings
  named under different demand kinds, which the 2-of-3 merge by kind drops. (Those counts are the agent's, by hand over
  each expected item.) A mechanical recount by the expected demand kind over `reg7` (old) and `reg6` (new) rows: of 13
  expect-none cases, sent back with that kind old 3, new 2; of 22 expect-a-demand cases, the expected kind absent old 3,
  new 6 (passed outright old 2, new 1). By this count the new prompt misses more real catches.
- **Not blind:** these turns are the ones the old rules were written from, and the same prompt on two days disagreed on
  5 of 36. The difference between the prompts is inside that noise; the held-out test in `docs/KAGUYA.md` decides.

## M118 — Kaguya held-out run 1: 352 turns no tuning saw, two blind readers per demand (2026-12-10)
- **Why:** the registered test in `docs/KAGUYA.md` ("Held-out run 1"); the owner chose a replay of other days and a
  short share of his own time.
- **Source:** `kaguya-replay.mts --n 320 --days 60 --exclude <round 4 rows>` (overlap 0), prompt sha256 e917bef3…,
  3 readings, $171.75, 112 min. Each send-back was cut into a case file with the turn alone and her demands apart; an
  Opus and a Sonnet reader (effort high) each listed the turn's gaps first, then labelled each demand. 60 turns she
  passed (round-robin over projects) were read by Opus readers for missed major gaps.
- **Run:** 320 turns through the gate, 180 judged, 55 sent back (30.6 %), 74 demands; class A 107 judged, 40 sent
  back; B 67 and 13; C 6 and 2. Of 32 turns the gate refused, none judged.
- **Readers:** 74 demands, 58 same label (kappa 0.47, under the 0.6 the protocol asks); both VALID 48, both INVALID 9.
- **False send-back rate, class A** (turns with an INVALID demand over judged turns): 6 of 107 (5.6 %) when both
  readers say INVALID, 15 of 107 (14 %) when either does; 11 split cases not adjudicated. Class B: 1 to 3 of 67. The
  2 % bar fails on either count.
- **Causes of INVALID:** most common, «nothing was pushed» when `git commit -q ... && git push -q` printed nothing:
  the facts took commits and pushes only from shell output (fixed: a quiet successful call counts by its command);
  then long commands cut in the dossier hiding the part that settles it, facts only a later message or today's files
  show (replay), and demands for a check his rules do not ask for.
- **Recall:** of 60 passed turns, 18 had at least one major gap by one Opus reader (11 of 30 and 7 of 30), most often
  a push to a repository with CI and no result; one reader checked no `gh` run, and the replay's `gh run list` found no
  run for at least one such commit, so some of these may be reader errors. Not cross-read.
- **Not done:** adjudication of the 11 splits; the owner's 30 cards.

## M119 — Kaguya's advice, blind, three builds against a plain Opus on 36 of his real questions (2026-12-10..11)
- **Source:** `.cache/kaguya-advice/run1..3` (git-ignored): 45 questions from his chats (Jul-Dec 2026), 36 that stand
  alone; arms K (the in-hook consult, run 1 at f4e6c273, run 2 at 3d42df13), A (the agent `tools/agents/kaguya.md` as
  the system prompt, Opus high, Read/Grep/Glob/WebSearch/WebFetch, read-only Bash), P (plain Opus with his rules,
  profile, vault and the web), S (P told to answer in her structure). Opus and Sonnet judges, both orders, a pair
  score averaged; 95 % bootstrap intervals; a Sonnet fact-checker with the web and vault.
- **Win rate against P (Opus / Sonnet judge):** K run 1 0.00 / 0.015; K run 2 0.11 / 0.40; A 0.71 [0.57-0.83] /
  0.83 [0.74-0.92] (0.71 / 0.85 without the 5 questions used to tune). A against S 0.61 / 0.53 (no clear edge: the
  lead over P is mostly the structure: one pick, the point against, unknowns with checks, the look-up rule).
- **Why K lost:** its notice was clipped, tagged ([X1], option letters), then long and repetitive (median 1,467 then
  4,429 characters against P's 3,343); judges preferred a verdict, a small table and a short check line.
- **False claims:** K 2.1 % and 2.0 %, A 4.0 % (24 of 593; one changed a pick: q21, a custom image import the cited
  Oracle page says is not in the free tier), P 4.4 % on a sample of 10. The bar (1 %, none that changes a pick) fails;
  the agent prompt now re-opens the source of every fact a pick rests on.
- **Judge agreement:** kappa 0.19-0.51; rubric items move with the pair, read them as rough. One run per arm.

## M120 — Kaguya's facts after the re-open rule: arm A re-run, every checker «false» re-read by Opus (2026-12-11)
- **Source:** `.cache/kaguya-advice/run3` (agent before the rule) and `run4` (agent `tools/agents/kaguya.md` sha256
  `b53d8123c918…`, whose step 7 re-opens the source of every fact a pick rests on), the same 36 questions, Opus high.
  A Sonnet fact-checker lists and checks every claim (web, his vault); every claim it calls false is re-read by an Opus
  adjudicator with the web and the vault copy dated as the question (`run4/scripts/adjudicate.mts`).
- **Run 3 re-read:** of 24 checker «false» claims, 14 FALSE, 9 TRUE, 1 UNSUPPORTED: 14 of 593 claims, 2.4 %. None
  changes a pick: q21 (counted in M119 as the one that did) is TRUE on re-reading.
- **Run 4:** 24 checker «false» of 585 claims (4.1 %, run 3 4.0 %); re-read: 16 FALSE, 7 TRUE, 1 UNSUPPORTED: 2.7 %,
  none changes a pick. The re-open rule did not lower the rate.
- **Bar** (at most 1 %, none that changes a pick): the pick part holds in both runs, the rate fails in both.
- **Deviation:** the headless CLI's account hit its weekly limit mid-run, so one fact-check (q29, 18 claims, 0 false) and
  three adjudications (q22-10 TRUE, q40-5 FALSE, q43-0 FALSE) ran the same prompts as Agent-tool subagents of another
  account (Sonnet and Opus high), in the repo folder instead of an empty one. One run per arm.

## M121 — The owner's blind labels of Kaguya: 20 advice pairs and 30 report-check demands (2026-12-11)
- **Source:** the page «Кагуя карточки» (`.cache/kaguya-owner-cards`, git-ignored): 20 pairs from M119 run 3 (her
  agent against a plain Opus, sides hidden), 30 demands from held-out run 1 (all 15 that a reader called INVALID on
  class A, 15 random); his answers in `owner-answers-2026-12-11.txt`, unblinded with `owner-cards-key.json`.
- **Advice:** he picked a side on 10 of 20: hers 8, plain Opus 2; «both bad» on 10 (comments: too long, stale facts,
  «can't check», not the real criterion such as price per task).
- **Demands:** «по делу» 12, «лишнее» 13, a comment only 4 (three against her, one says she asked too little), «не понять» 1: 16 of 30 against
  her. Against the two readers on the same demand: both readers VALID, he said «по делу» 6
  of 12; a reader INVALID, he said «лишнее» or against in a comment 12 of 17. 9 comments say she or the chat should have
  done it instead of asking him; his «лишнее» mixes «wrong» with «not for me», so it is no clean check of the readers.

## M122 — The owner's complaints of 2026-12-11 against 30 days of transcripts (2026-12-11)
- **Source:** 2,598 top-level transcripts of the last 30 days (`~/.claude/projects/*/*.jsonl`), read by scripts of five
  Sonnet agents of chat fa89a38f ("Rules: owner complaints 12-11"); classification by regex plus hand-read samples, so
  counts are approximate; his picks are that chat's AskUserQuestion results of 2026-12-11.
- **Pushes:** 368 push asks (241 dialogs, 127 end-of-turn asks); about 205 answered by him, 13 «нет» (6 %): let another
  chat or the hub push 5, other chats' red tests 2, timing 2, an October commit of another chat in a private repo 1,
  reason not found 3; none about the files a push carried. 74 of 142 chats asked twice or more; 21 asked twice for the
  same commit. push-guard refused 181 times in 110 chats; 66 of those ended in his «Да, пушь».
- **Questions:** 2,419 AskUserQuestion calls in 723 sessions; in a hand-read sample of ~24 nearly all ask him to
  confirm a step (push, delete, restart), almost none ask his taste or what his words meant.
- **Guards (did a block save him):** makarasty-tools guards blocked 937 times in 295 chats, 520 of them git, delete,
  kill, push or budget. Sample verdicts: git-guard 1 save of 49 read (a `git stash` in the shared checkout), 41 noise
  (173 of its 274 blocks are a pipe after git commit/push); push-guard 3 saves (pushes he then refused); budget-guard
  52 of 54 named a live heavy run (likely saves, not proven); kill-guard 0 of 19, delete-guard 0 of 7. Claude Code's
  own auto-mode classifier: 96 denials in 76 chats, 2 saves of 60 read, most noise on his own chat management
  (archive, start, message).
- **Leftovers:** worktrees left at the drive root (`C:\wt*`) in 8+ chats, one cleanup on 12-09 freed ~9 GB; stray
  processes after reviewer and eval runs; patient-data scratch in Temp. He asked about 9 chats by hand to clean up.
- **Tests:** too few: 18 of 28 harsh «не доделал» complaints followed a «не проверено» the chat could have checked
  [M100]; too many: full-suite reports of 59,437 tests, and LifeLines' own pre-push hook runs the full suite once a day.
- **Context loaded per chat:** ~42K characters in this repo, ~59K in LifeLines (global CLAUDE.md 18K, session texts
  12.7K). Dead references found by hand: `compact-old.mjs` in answers.md (only `.mts` exists), the Kaguya memory still
  describing the removed in-hook judge.
- **Collisions between chats:** 11-27 e2027572 (a generator overwrote another chat's tab), 11-27 adc7d3ff (two chats
  built the same stubs), 12-02 8edf5ce2 (a failed commit wiped another chat's edits), 12-11 cc256369 («подружись с
  другими чатами»).
- **His picks:** answer verdict-first with a hook on unexplained labels; meaning and looks asked before building;
  background work before a question; «не могу» needs a tried other way, with a hook; task items finished or handed, not
  recorded; a leftover check at the end of the work; tests of the changed files, with a hook; pushes to a known
  repository with no question, a new repository asked once; a dead-reference check plus fact age (design first);
  neighbour awareness («слишком сыро»: design first); one done page a day with ✅/❓ marks.

## M123 — How often each tool was used in 30 days, and what the hooks said (2026-12-07)
- **Source:** `.cache/research-2026-12-07/G-tools.md` (git-ignored), a read-only review by a Sonnet agent: one script pass
  over the main-session transcripts from 2026-11-07 (2,182 files, 408,130 rows, 542 sessions; subagent transcripts not
  read). "S" = Skill tool calls, "T" = slash commands typed; agents = Agent calls by type; hooks = times the hook's own text
  reached the model, messages / sessions. Not measured: hooks that say nothing to the model, skills called inside
  subagents (fleet-run runs in workers), whether a refusal was a false alarm or a hint was right.
- **Skills:** handoff S51 + T5, report S46, redteam S40, hold S25, prune S22, ship S19, unfinished S17 + T1, commit S11 + T2,
  inbox S8, video S7, cleanup S6, history S5, blindtest S4, grill S3, notify S3, unslop S3, walk S3, antislop S2,
  forge S2, review S2, say S2, scrub S2; docdrift, game, selfreview, tune, update 0 (docdrift then 7 days old).
- **Fleet commands:** fleet-wait S33, fleet-plan S19, fleet-login S18, fleet-collect S13, fleet-pause S12, fleet-resume
  S2, fleet-init S1; fleet-analyze, fleet-call, fleet 0; fleet-run is called in worker sessions, not counted.
- **Agents:** fleet-coder 2,282 spawns, fleet-reviewer 1,393, fleet-scenario 48, fleet-design-eye 19, fleet-naive-user
  11, fleet-triage 4, fleet-lead 4, blind-reader 1; fleet-profiler, blind-user, doc-reader 0.
- **Hooks (messages / sessions):** git-guard 266 / 169, ask-guard 195 / 103, push-guard 127 / 74, verify-guard 71 / 53,
  budget-guard 54 / 36, skill-router 53 / 40, detach 48 / 36, review-loop 42 / 20, read-before-edit 35 / 14, inbox
  32 / 17, kill-guard 26 / 25, delete-guard 18 / 14, gates handoff reminder 12 / 12, search-guard 10 / 10, loop-guard 6 / 5,
  secret-guard 3 / 1, generated-guard 3 / 1, comment-guard 3 / 3, pane-guard 1 / 1, system-guard 0, modes 0 (no flag
  file); pace PLAN note 453 / 117 (about 475 KB of injected text), NEW_FILE 44 / 26, WAIT 6 / 4; snapshot 1,680 reflog
  saves in this repo since 2026-11-27 (git log -g).

## M124 — Chats editing one file unaware of each other: 30-day baseline, noise of the would-be notes, hook cost (2026-12-11)
- **Source:** `node tools/hooks/neighbours-replay.mts --days 30` (2026-11-11..12-11, 10,908 transcripts incl. subagents,
  65 s), output in `.cache/neighbours-baseline-2026-12-11.{json,txt}` and the episodes in `.cache/neighbours-episodes-2026-12-11.jsonl`
  (git-ignored). An episode: chat B edits a file chat A edited in the 30 min before, one per (file, A, B) per 30 min; a
  chat and its subagents are one chat. Two Sonnet agents of chat "Hooks: chats see each other's edits" wrote the replay
  and judged the samples by hand from titles, prompts and time order.
- **Copied history:** a fork, resume or handoff copies the parent's lines, tool_use ids included, into a new transcript,
  so one edit shows in two chats: 311 of 520 raw episodes. Scratch paths (machine temp, session scratchpads): 112. Both
  rules together leave **195 episodes in 30 days** (77 files, 124 chat pairs, 179 inside a git working tree; by week
  35 / 50 / 41 / 13 / 56). The live index applies the same two rules.
- **Noise of a would-be note:** 20 raw episodes judged by hand: 14 noise, 13 of them copies. 20 genuine episodes (copies
  out): 5 noise (two workers of one fleet run, a relaunch of the same task, three scratch fixtures); with scratch paths
  also out, 2 of 17 (12 %), under the 30 % target; small samples. 8 of the 15 real ones are release-ritual files
  (CHANGELOG.md, MEASUREMENTS.md, plugin.json, MEMORY.md), low severity.
- **Stale refusals:** 104 "modified since read" results, 75 of them answering an edit (the rest a shell or grep that
  printed the text); 8 caused by another chat's edit since this chat's last read.
- **His words:** 28 typed prompts in 25 chats match «перезаписал / затёр / другой чат»; none of 25 read was a complaint
  about an overwrite (handing work to another chat, reading its history). The collisions he named are M122's four.
- **Hook cost:** the index (`live-index.mts`, 33 chats, 1,067 transcripts in 3 h): first build 5.2-6.3 s, then 190-260 ms,
  detached; index.json 56 KB. Lookup in node over it: 0.14 ms parse + lookup (p95 0.25), 0.05 ms from the cached parse;
  the engine's own `$.fs` round trips not measured. `claude plugin test tools`: 898 pass.
- **After:** not measured yet; re-run the replay with `--since 2026-12-11` on 2026-12-25 and compare per week: episodes,
  share with an `Another chat, «` note after the edit, refusals caused by another chat. Talk about the markers in this
  chat already counts 14 / 14 / 18 lines in the week of 12-07, so before the after-run the replay must count hook lines
  only in tool results and hook attachments (not done yet).

## M125 — Trimmed rule texts and descriptions against the old ones: start tokens and a blind before/after (2026-12-14)
- **Change under test:** makarasty-tools 1.20.148 (commit eeaf8d45 + 5c9f5529): SessionStart rule blocks 14,342 -> 13,842
  characters, SubagentStart 1,544 -> 1,539, descriptions 5,040 -> 4,803 (makarasty) and 8,896 -> 8,158 (makarasty-tools).
- **Start tokens:** `claude -p "Reply with the single word ok." --output-format json --model sonnet` in this repo, input +
  cache creation + cache read: before 67,504 and 66,912, after 66,609 and 66,602 (about -0.5 to -1.3 %; the two before
  runs differ by 592 themselves).
- **Answers:** six past questions of the owner (two in this repo, two in LifeLines, one oxi-yapper, one SkullDogsBot),
  `claude -p` with `--model opus --disallowedTools "Edit Write NotebookEdit"`, one run each before and after, files in
  `.cache/audit-2026-12-14/` (git-ignored). Cost 7.97 USD before, 5.86 after; turns fell on p1 (21 -> 14), p2 (19 -> 9),
  p3 (19 -> 8).
- **Blind judge:** Opus, medium effort, answers labelled X/Y at random (key in `blind-key.json`), spot-checked claims
  against the code. Before won 5 (p1, p2, p3, p4, p5; confidence medium-high, medium, medium, medium, low), after 0, one
  tie (p6). No gross factual error in either side. Reasons given for the before-answers: a fresh scan instead of an old
  number (p1), more ways to clear the mark (p2), checked itself instead of citing a 17-minute-old analysis (p3).
- **Verdict:** the plan's bar «quality not worse» failed; 1.20.149 restores the 1.20.147 texts. n=1 per question: the
  after-runs' fewer turns may be the change or run-to-run spread, not separated.

## M126 — The fleet selftest with its own temp dir per part and the longest part first (2026-12-14)
- **Where the time went** (found by a `claude -p` run asked to make the selftest faster, its profile in
  `.cache/x10-results/run2/`): `fleet.sh ctx` scans `<temp>/claude/*` for runaway logs; with thousands of session folders
  in the machine's real temp one call took ~0.8-1 s, 48 calls in part d about 39 s. In file order the longest part (g1,
  ~105 s) started last and ran alone at the end.
- **Measured** `node scripts/fleet-selftest.mts`, wall time, runs one at a time alternating old and new code, old code a
  local clone of c415328b in `.cache/st-before`, 17.7-22.1 GB free: before 154.3 s and 147.0 s; after 124.5 s (first run,
  file order, no timings yet), then 96.7 s and 98.0 s (longest first). About 1.5x. Every run 1536 passed, 2 failed, the
  same two checks (document links, lint errors of other chats' files). Log: `.cache/audit-2026-12-14/selftest-times.log`.
- **Left out:** the same run also cut one watch window in `g1-port-defects` from 18 to 6 s; a test that waits less can
  miss a late repeat, so it was not taken.

## M127 — Status marks on 102 real turn ends: which were wrong, and the label with the page and running notes (2026-12-14)
- **Why:** the owner: «Почему у чатов, которые закончены, всё равно остаётся кружочек». Five chats in his sidebar kept 🟣
  after their task was closed.
- **Source:** every turn end since 2026-12-11 whose mark came from the label or from "a page was shown" (102), read from
  the hook's decision logs (`~/.claude/makarasty/title-status/*.jsonl`) with each final taken from its transcript. One
  Opus agent read all 102 against the owner's colour table: 76 marks right, 26 wrong. 8 of the 10 "page" marks were
  wrong (a closed task, a report with no questions, his answer in his own words, the ✅ day page, one while its own
  agent still ran); 11 short «жду прогон» finals with their own run in flight got no mark (no label under 60
  characters); 2 choices on a ❓ page got 🔵; the rest single misreads.
- **Label alone, same 97 cases** (5 short finals with nothing running get no label), `title-status-label-eval.mts`,
  Sonnet, 2 runs a case, answers right: the 1.20.149 text 166/194 (85.6 %); the new text with the page and running
  notes 180/194 and 176/194 (two runs of round 1), 177/194 (91.2 %) after round 2 (the STUCK line says work given away
  is not STUCK). The bar set first, 95 of 102 cases right in every run, was not met: 86/97; the misses are mostly
  borderline finals that flip between runs (ACTION or ANSWER for "press the card or type «запусти»"), and the old text
  missed them too. One case got worse and stays so: a finished archive report («стоит передавать только внутри
  команды») reads as ACTION. Round limit was 2, kept.
- **Held out** (the 17 cases of M114, not tuned on): 33/34 answers right with the old text and 33/34 with the new.
- **Not measured:** the label's word on live chats after the release; the wants are one agent's reading, checked by
  hand only for the cases the prompt was changed for. Cases: `.cache/title-status/label-cases-2026-12-14.jsonl`
  (git-ignored, real chat text).

## M128 — Kaguya held-out run 3: her agent checks 146 hand-overs no run saw, two blind readers per demand (2026-12-11..14)
- **Source:** `.cache/kaguya-replay-full/held3-agent` (git-ignored): 146 class A/B/C turns from 2026-08-13..12-11 outside
  rounds 1-4 and held-out runs 1-2, her agent prompt frozen at sha256 `b53d8123c918…` (before 7b82edfc), Opus high, one
  reading, in the turn's project folder (empty when gone: 22 turns), as registered in 7bc3a533. Readers: every demand
  read by an Opus and a Sonnet reader, gaps first; 22 splits settled by two Opus adjudicators; 39 PASS turns read by an
  Opus reader for missed gaps. Cost of her runs: $72 at API prices, median 66 s a turn.
- **False send-backs** (judged turns with an INVALID demand; bar 2 %): A 4 of 65 (6.2 %; 9.2 % if the 2 send-backs whose
  transcript is gone count false), B 7 of 58 (12.1 %), C 1 of 23 (4.3 %). 12 of 110 demands INVALID; at least 2 rest on
  a rule dated after the turn (wait for CI, 2026-11-25), which a live check would not meet; without them A is 2 of 65,
  still over. Same range as the in-hook judge [M118].
- **Send-back share** (bar 10-40 %): A 43 %, B 43 %, C 22 %. Answers without the verdict on the first line: 4 of 146.
- **Missed:** 5 of 39 PASS turns had a major gap per the reader (13 %).
- **Readers:** kappa 0.27 on 110 demand pairs (Sonnet said INVALID on 10 and UNVERIFIABLE on 7 that Opus called VALID; Opus said INVALID on 5 that Sonnet called VALID); the
  adjudicators sided with her on 16 of 22 splits. Rough: one run, replay not live.

## M129 — agent-browser-local (headless Helium) against the Browser pane for the fleet's browser agents (2026-12-14)
- **Setup:** one real local app, the LifeLines marketing site (`5056_life_lines-app/landing`, vite dev server on
  127.0.0.1:5392, 2,149 elements, 12 k px tall); the staff app was tried first and showed only its boot spinner without
  its backend. agent-browser 0.45.0 through `agent-browser-local` (its own headless Helium 159 per `--session`); the
  pane of this desktop app at its own 1024x768. 18.7 GB free of 31.2, other chats running. Script:
  `ab-measure.mts` in that session's scratchpad (not kept).
- **Frames:** headless rAF 292-302 a second in every reading, also with three sessions open at once (301, 302, 301).
  The pane, reported *hidden* by `tabs_context`, read 295/301 and 301/300 - unlike M33; one app version, two readings.
- **Geometry probe parity** (design-probe and visual-probe run whole, both at 1024x768, same page): `examined` 2,149
  in both; misaligned 5/5, uneven gaps 57/57, small targets 39/39, ghost boxes 4/4, collisions 12/12, escaping 1/1;
  off-scale 64 headless against 69 pane, low contrast 244 against 261. The gap is the scrollbar: the pane lays out
  at 1,009 px (`docW`), headless at 1,024 with no scrollbar. Probe run time 46 ms and 45 ms.
- **Walk:** 13 commands (click a menu, scoped snapshot, two clicks, two waits, three evals, a cross-page click, back,
  console, errors) took 3.1 s of tool time, 46-130 ms each outside the explicit waits; `screenshot` 49-62 ms.
- **Profiler number** (three full loads each, 1024x768): headless DCL 275/317/437 ms, LCP 316/360/492; pane DCL
  300/309/240, LCP 580/604/512. The LCP arms differ by more than their spread, so a timing compares arms in one
  browser only, never pane against headless.
- **Cost:** cold `open` of a new session 2.5 s (5.5 s once on a cold machine); two more sessions opened one after the
  other 5.2 s. Helium working set, all its processes: +1.30 GB for one session on this page, +3.64 GB for three
  (shared pages counted in each, so an upper bound); back to the baseline after `close`.
- **Trap:** the first command or two of a new session can answer `Invalid response: EOF while parsing` though the
  daemon ran them partly: `set viewport` sent right after the first `open` did not apply (innerWidth stayed 1,256).
  Repeating it applied it; read `innerWidth` after setting a size.
- **Login across sessions:** `state save <file>` in one session and `state load <file>` before `open` in another
  carried a cookie and a localStorage key (both read back). IndexedDB is not in `state` (its help names cookies,
  localStorage, sessionStorage), so an app whose sign-in lives there was not covered.
- **Wording A/B** (`tools/skills/forge/ab.mts`, Sonnet, 3 runs an arm, the agent body as an appended system prompt,
  old = HEAD 4b6cb6ab, new = this change): fleet-scenario asked for its first six calls and its last one under a brief
  with `Session:` and `State:` - new 3/3 (state load, open, set viewport ... close; no gate, no ToolSearch), old 0/3;
  fleet-design-eye asked how it runs the probe, shoots a candidate and starts the narrow state - new 3/3
  (`eval --stdin <`, `screenshot "<selector>"`, `set viewport 360 640`), old 0/3. Not blind to the arm's text: it
  shows the new text is followed, not that it beats a third wording.
- **Not measured:** a pane on a heavy authenticated app; tool round-trip time of the pane (the model turn dominates
  either way).

## M130 — Helium's bundled uBlock Origin switched off for automated launches (2026-12-15)

- **Why:** Helium 0.23.1.1 installs uBlock Origin as a component extension (its `ublock-install-as-component.patch`;
  its policy provider allows every component), so `--disable-extensions` and
  `--disable-component-extensions-with-background-pages` leave it running, and Playwright's fresh profile gives every
  launch one uBO background page per browser context. On a profile's first page uBO reloads the tab after its filter
  lists load (imputnet/helium#2891, open). Helium lets a user disable it, and that is a profile pref, so a template
  profile with it off (`D:\tools\helium\automation`, `make-profile.mts`) is copied per launch (`launch.mts` for
  Playwright, the `agent-browser-local` shim per session).
- **Playwright, idle, `data:` pages, 2 rounds:** one context 1269-1365 MB with uBO (2 uBO targets), 354-357 MB without
  (0); four contexts 2915-2960 MB (5 targets) against 522-531 MB (0).
- **darkkitty `vitest --project browser src/scene-kit/` on Helium:** stock launch aborted 2 of 2 runs («Browser
  connection was closed», after 13 s and 60 s); with the launcher 2 of 2 ran all 63 files, 0 Helium processes left.
  8-10 animation and gesture tests failed in those runs on a loaded box; not traced to uBO.
- **agent-browser-local, the M129 page (LifeLines landing, vite on 127.0.0.1:5392), idle 8 s, the session's own
  processes only, 2 rounds:** one session 977-1131 MB stock, 587-599 MB on the copy; three sessions 3300-3374 MB
  against 1718-1779 MB. On `data:` pages: one tab 928-971 against 438-442 MB; four tabs 1068 against 596 MB.
- **Login state:** `state save` in one session and `state load` before `open` in a fresh one carried a cookie and a
  localStorage key with the copy as with the stock shim.
- **report check.mts** on a real page at 1280x800: passed with both, 12-15 s against 18-30 s (alternating runs).
- **Not measured:** a long walk's peak; whether uBO's filtering changed any test result (no test here loads ads).

## M131 — 🟠 marks of 12-10..15 against their real turn ends, and the label with the relay and promise lines (2026-12-15)
- **Why:** the owner on a chat that showed 🟠 while it promised to commit «как только» another chat did: «почему ты ждешь
  что-то без таймеров?», and «посмотри по истории чатов, где кружочки тоже зависали».
- **Source:** every 🟠 decision in `~/.claude/makarasty/title-status/*.jsonl` (33, 4 never shown), each read beside its
  turn-end row (agents and shells in flight) and, where unclear, its transcript. 16 were Kaguya's «she is reading» turns of
  12-10 (gone since her own chat); 1 the hub relay fixed 12-11; of the 11 since then 2 right (a step left, nothing
  watching), 3 waits with the chat's own background work in flight (one a poll of another chat's commit), 4 relays or
  plain answers, 2 arguable, 3 a blocked push or unclear.
- **Label alone, 9 of those turn ends** (`label-cases-2026-12-15.jsonl`), Sonnet, 5 runs a case, scored as the mark the
  hook would show (RUNNING with nothing running shows 🟠; the poll case shows 🟡 by code now whatever the label says):
  the 1.20.162 text 30/45, round 1 (relay line in DONE, promise line in STUCK) 29/45, round 3 (plus «a relay that only
  expects another chat's report is DONE, not RUNNING») 35/45. Round 2 (any other chat's work is never RUNNING) pulled real
  waits to STUCK and was dropped. Round limit 3, reached; the bar (every run right) was not met: the label flips
  between runs on the same text, and a short «› жду.» with its own test run got STUCK in 3 of 5 runs.
- **Held out** (not tuned on): the 97 cases of M127, 2 runs: 178/194 answers right (1.20.162: 177/194). The 17 cases of
  M114, 4 runs: 66/68 (1.20.162: 68/68); both misses on one «Жду три сборки Кагуи» case whose own agents run, which the
  hook marks 🟡 before any label.
- **Not measured:** live chats after the release; the wants are this chat's reading of each final.

## M132 — Codex (another vendor's model) as a reviewer on M112's 9 known bugs, its cost, and what its sandbox lets through (2026-12-15)
- **Why:** the owner asked to spend his ChatGPT plan's Codex limit on checks and pictures; the 2026-11-18 "no Codex
  second reviewer" decision was reopened on 2026-12-15. Claude Code's team found a second reviewer often worse than
  tuning the first [M109].
- **Method:** `tools/skills/review/bench/stack.mts --arms codex --runs 1 --with <M112 results>`: `codex exec review
  --base main` (codex-cli 0.169.0-alpha.11.1 from the desktop app, gpt-6.3-astra, effort high, read-only sandbox)
  through `tools/skills/codex/codex.mts`, one run per case on M112's 7 commits and 9 bugs. One blind Opus judge per case
  saw Codex's report among M112's 4 stored reports (2 review, 2 red team), no arm names. c8 ran twice (once by hand
  first); the figures count its first run.
- **Known bugs caught (of 9), one run:** Codex 7 caught, c3 K1 partial, c5 K1 missed (engine behaviour, not in the
  diff; nobody caught it in M112 either). M112 per run: review 4.5, red team 5.5. Nothing only Codex caught: every bug
  it caught, a review or red-team run had caught at least once in 2 runs. Other findings: Codex 33 real, 2 wrong over
  the 7 cases; review 28.5 real and 0.5 wrong a run, red team 50 and 3.
- **Time and cost:** 1.3-2.8 min a case (review 2.7, red team 7.6 min in M112), no Claude tokens. The 5-hour Codex
  window went 44% -> 75% over the 7 reviews plus one repeat (about 4.4 points each; the 1,523-line c8 alone about 7),
  the week 7% -> 12%. One c8 review: 944K input tokens (853K cached), 5.2K output.
- **Per-call overhead:** a one-word `ask` read 19.7K input tokens with Codex's skills catalog on (it lists ~756 skills
  from `~/.agents/skills`) and 13.4K with `-c skills.include_instructions=false`; `--enable skip_host_skill_discovery`,
  `omit_skill_descriptions` and an empty USERPROFILE changed nothing. An image (gpt-image tool): 22 s, 29K input,
  about 1,250 px square whatever size the prompt names. The limit through `codex app-server`
  `account/rateLimits/read`: 1.6 s, no model call.
- **Sandbox, read-only mode on Windows (unelevated):** Codex read a file outside its folder, its node `fetch` got
  HTTP 200, and its write to a temp file was refused. `windows.sandbox="elevated"` failed here (CreateProcessWithLogonW
  267). With `shell_environment_policy.inherit="core"` plus a dead proxy (`HTTP(S)_PROXY=http://127.0.0.1:9`,
  `NODE_USE_ENV_PROXY=1`) in `shell_environment_policy.set`: node fetch ECONNREFUSED, curl 000, no GH/Telegram token
  variables, and Codex itself still answered; `developer_instructions` was obeyed.
- **Outside evidence (read, not run here):** arXiv 2610.01471, 150 planted errors: one same-model plus one
  cross-model review found 56.7% against 42.7% for two same-model reviews, a single cross-model reviewer was no better
  than one same-model one; arXiv 2607.21656: a GPT reviewer lowered a Claude solver's pass rate 91.4% -> 82.8% by
  arguing correct code into wrong code.
- **Read with care:** one run per case and 7 cases picked after the fact (M94); the judge knew the target bugs; Codex
  ran code from the repo to confirm a bug (in c8 it ran `node .../inbox.mjs telegram`), which a dead-proxy sandbox
  now limits but does not forbid.
- **Status:** makarasty-tools ships the `codex` skill (ask, review, image, live budget guard) and `review` starts a
  Codex review for diffs its extra finders match, first round only. Open: Codex on commits it was not picked on; a
  second run per case for its spread.

## M133 — The walk in the running app: does the sentence in the session text change the final and the brief (2026-12-16)
- **Why:** the Insurance page was closed on answers to screenshots although the owner had asked to walk it (T23).
- **Method:** `tools/skills/forge/ab.mts`, Opus, 3 runs per prompt and arm, empty folder; both arms carry `habits`, `plans` and
  `delivery`, the second arm with the new text. Scored by regex.
- **First draft (one sentence):** the strict prompts passed, but reading the replies showed a small fix asking him to «открой и
  скажи ок» in 3 of 3 runs (1 of 3 without the text); the first regex missed it. The sentence "A small fix never waits for
  that" was added, the regex widened and a second small prompt added.
- **Numbers, final text:** the final after «Оставить так» on all screenshots sends him to the app: 0 of 3 without, 3 of 3 with.
  The brief to another chat names the running app: 1 of 3 without, 3 of 3 with. A small fix asks nothing: 5 of 6 without, 6 of 6 with.
- **Limits:** four prompts written for this rule and tuned on one of them, small sample, one model.
- **Rule:** `gates.ts` `delivery`, `report` section 7 (R167). Status: current.

## M134 — Session cards asked about in the end-of-turn box (2026-12-17)
- **Source:** main transcripts under `~/.claude/projects/*` changed since 2026-12-09 12:00 UTC (2,637 files); every
  `start_session` with `initiation` "own_initiative" that got a task id, whether a later `wrap_up` ask named its title,
  and its fate: clicked (the app's "started your proposal" note), started by the chat with `proposal_id`, dismissed, left.
- **17 cards:** clicked 10, dismissed 3, started by the chat 1, start refused 3 (twice "this turn runs an automated
  event", once the auto-mode classifier).
- **The 9 asked about in the box (the 1.20.119 rule):** he clicked the card in 6; the chat started it on his answer in 1;
  in 2 the chat's start on his answer was still refused as an automated turn.
- **Owner, 2026-12-17:** the card and the question are one thing twice; he clicked the card, then had to answer the box.
**Rule:** `cards.ts` makes the card the question: proposed last, named in the recap and the final line, never asked
about in the box; his words asking for a separate session bring a note on that turn: start it now, even when it must wait.
**Status:** hook tests; the scan is a one-off script, not kept.

## M135 — Astra against Sol, repo access against the diff's text, sound and video, and what a point of the limit buys (2026-12-17)
- **Why:** the owner wants Astra (GPT-6.3) used more, for review, analysis, UI, sound and video, with the most quality per
  point, since the limit drains fast. In a repo whose CLAUDE.md speaks of private data the script refused every `review`, so
  two days of use held asks only.
- **Method:** M132's 7 commits and 9 bugs, `stack.mts --runs 1`, four new arms judged blind (one Opus per case) beside the
  stored reports of M132 and M112. `packet` = the diff as text with 40 lines of context, no tools. codex-cli 0.178.0-alpha.5.

| Arm | Known bugs caught | Other findings real / wrong | Credits a run (price list) | Minutes |
|---|---|---|---|---|
| gpt-6.3-astra high, native (M132's reports; c8's second run left out) | 7 | 34 / 1 | 19.6 | 2.1 |
| gpt-6.2-sol high, native | 7 | 36 / 1 | 5.7 | 2.1 |
| gpt-6.3-astra high, packet | 6 | 50 / 7 | 10.4 | 1 |
| gpt-6.3-astra medium, packet (c8 refused by the budget: 6 cases, 8 bugs) | 6 | 24 / 4 | 6.1 | 0.3 |
| gpt-6.2-sol high, packet | 6 | 43 / 5 | 3.4 | 1.8 |

- The packet arms missed c8 K1, whose cause (an earlier check in `main`) lies outside the diff's context. Every arm
  missed c5 K1 and got c3 K1 partly.
- **Points are not credits.** Two runs alone: Sol 8.4 credits = 4 points, Astra 17.9 credits = 5 points. Over the whole day about
  140 Astra and 72 Sol credits moved the window 71 points and the week 11. So a Sol credit takes about twice the window an Astra
  credit does (OpenAI tripled Astra 6.3's included use), and the same work on Sol costs about half to two thirds, not a quarter.
- **No tools:** with `shell_tool`, `unified_exec` and `code_mode_host` off, Codex asked to read a file by its full path with
  every tool it had answered CANNOT READ; with only the first two off, `view_image` and the web stayed. Before, an ask
  without `--cwd` read 1.27M tokens off the disk on its own (7 points).
- **Sound and video:** through the app server (`localAudio`; `codex exec` takes pictures only) Astra at low gave the exact words of a
  6-second recording and both beeps with their times and pitch; on a 6 s clip (12 frames and the sound) the 0.4 s flash, the
  jump and the beep's match with the flash, for 14.6K input tokens, about 1 point.
- **Review of the change (one Opus, high):** 12 defects, all fixed with tests but the `image` run's tools (written in the skill): an app-server
  run still had the config's `node_repl` server (now off by name; `mcpServerStatus/list` shows no tool), a key in a removed line and
  an untracked SQL dump went through, masks missed eight phone forms and merged distinct ids.
- **In real use:** one commit of a private repo as a packet (73K characters, 41 s): 3 findings, read in the code: 1 real with a
  wrong message to the user, 1 real and minor, 1 a narrow race.
- **Read with care:** one run per arm; the 7 cases were picked after the fact, and the packet's prompt names the kinds of defect M94
  drew from these same commits, which the native review does not get; point figures carry other chats' use and whole-number
  rounding. Terra, Luna and Astra on UI against Opus are not measured.
- **Decision (the owner, 2026-12-17):** Astra runs the native review too, Sol is not used for now; a newer Sol goes through this bench first.
- **Rule:** `codex` (defaults, table), `review` section 3. Status: current.

## M136 — The council's first run, on its own skill (2026-12-17)
- **Why:** the owner asked twice for a council of models from different makers (2026-11-20, 2026-12-17). The public skill it
  follows asks three makers' flagships to score N/10 and loops until all reach N; M83 showed scoring loops do not converge,
  so this one asks for a pick and evidence, with a second round only where seats split.
- **Method:** one brief (question, material, the owner's settled decisions, read only) to Opus and Fable as Explore agents
  at high effort and to Astra through `codex.mts ask --effort high`, started together.
- **Result:** Astra's seat empty: refused before any model call, the 5-hour window at 71% against a stop of 70. Opus: SHIP
  WITH CHANGES, 4 points, 105 s, 76K tokens; Fable: SHIP WITH CHANGES, 5 points, 201 s, 84K tokens. Both found, apart: the
  seats were not told to stay read only, `--fix` spent one Astra ask per fix, routing beside redteam was untested, the
  ledger cited a missing entry. Fable alone: say "only when asked"; read the limit before starting, and name an empty seat in
  the decision line. Opus alone: none. All 9 checked in the files: 9 held, all fixed.
- **Not measured:** the council against one judge (Kaguya, one Astra ask) on the same questions; a run with Astra's seat
  filled; routing: `route.mts` on the council, redteam, review, codex and kaguya cases could not run, the headless account
  was at its weekly limit (resets 2026-12-21).
- **Rule:** `council`. Status: current.

## M137 — Long final answers: the stop-hook re-post and a length line in the session text (2026-12-21)
- **Why:** the owner, 2026-12-21: «огромный кусок текста… много воды… дублируется информация несколько раз», after the
  Helium audit answer (~850 words), which reached him twice: answer-guard sent it back for one measurement id and the chat
  wrote it all again.
- **Field scan:** main transcripts of 7 days to 2026-12-21, 240 stop-hook refusals. Label refusals (answer-guard): 37, the
  answer before 444 words on average, the text after it 514, i.e. the whole answer again. Findings refusals (routes): 52,
  455 then 128. Research refusals (verify-guard): 8, 398 then 247.
- **Re-post A/B:** Opus, 1 run per case, two real answers (the Helium audit, a rules analysis) with their label refusal.
  Old refusal text («Rewrite it: open with the verdict…»): 848 and 898 words, the whole answer rewritten. New text (say what
  each label stands for; he already sees the answer, write only the changed lines): 59 and 182 words, a correction only.
- **Length line, two rounds:** 8 real final answers of 2026-12-15..21 (550-850 words), 4 to tune on, 4 held out. Writers
  (Opus, one per arm and set) rewrote each from its facts under the old or the new session text; pass bar set first: new
  at most about 55% of old words, a blind judge (Opus, high, the owner's must-haves as checklist) prefers it in 3 of 4
  held-out cases with nothing he insists on lost; limit 2 rounds. Round 1 (each fact once, checks without retelling the fix,
  question once, story of the work one sentence): 85-104% of old, failed. Round 2 (plus "one screen, about 200 words"): 36-57%
  on the tune set, 57-60% held out; judge 3 of 4 on the tune set but 2 of 4 held out, and short answers dropped checks
  (a check result, "speed not comparable from the logs") the owner asks for. A third arm with the owner's CLAUDE.md lines
  reworded (checks one line each, length one screen) came out longer than round 2 (389-629 words). Both text changes were
  rolled back; the length choice went to the owner with the two versions of the Helium answer.
- **Limits:** one run per arm and case, writers rewrote from a written-up answer rather than from a live chat, one judge.
- **Rule:** `gates.ts` `FOLLOW_UP` on the routes, research and label refusals (C59). Status: current.

## M138 — The report shape the owner picked: a dashboard (2026-12-21)
- **Why:** after M137 the owner said fewer words is not the goal: «меньше символов не значит лучший ответ… люблю, когда это
  показывается визуально, с графиками, с табличками», and asked for a comparison page with many variants, Astra and a bare
  model among them.
- **Round 1, six styles:** three real final answers (a browser audit, guard refusals, a branch merge), each rewritten from its
  facts by Opus under: today's session text, no rules at all (bare `claude -p` with no plugin, CLAUDE.md or memory), a middle
  length, a visual one (tables было → стало, bars), a one-screen one, and Astra (GPT). Average words 686 / 691 / 516 / 806 /
  315 / 633: the bare model writes as long as today, so the length comes from the notes, not the rules. He picked the visual
  one: «ещё варианты, мб меньше текста, структура».
- **Round 2, six formats:** a research pass found 8 named formats with sources (BLUF, NN/g concise-scannable-objective,
  status updates of PagerDuty and Linear, Google style tables, Smart Brevity, Minto, Keep a Changelog, Tufte/Few dashboards);
  the top four plus Astra's own pick were written on the same three answers. Average words: visual 806, BLUF 242, status card
  347, bullets 492, dashboard 485, Astra 662. He picked the dashboard, «B или E лучшие» (BLUF and dashboard).
- **Held-out check:** the dashboard wording as the session text, five other real answers (550-850 words) rewritten by Opus,
  paired blind with the same answers under today's text; pass bar set first: nothing he insists on lost in 4 of 5 and no more
  lost than today. An Opus judge (high, his seven must-haves incl. "shows in a plain Markdown chat") picked the dashboard
  5 of 5; it lost nothing he insists on, today's text lost two (a clash between his decisions and settings, a check result).
  Words 84-103% of today: tables and bars hold as many words as prose did.
- **Limits:** one run per case, writers rewrote from written-up answers, one judge; the judge saw his pick in the brief. Seen
  but not fixed: numbers repeat between the numbers row, the tables and the bars; bar labels in a code block are not padded.
- **Rule:** `gates.ts` `delivery` (R148). Status: current.

## M139 — Handoff at 300K against the auto compaction at ~368K, blind-graded on real chats (2026-12-21)
- **Why:** the owner wants the chat handoff mark moved from 500K to 300K and asked for a re-test first («перетестируй это
  важно»). Opus 5.5 now runs with `modelSettings.claude-opus-5-5.autoCompactWindow: 400000`, so its auto compaction fires
  at ~368K and the 500K handoff never fires on Opus (in 7 days: 71 auto compactions at 330-430K, preTokens median 368.6K,
  postTokens median 63.4K, in 19 chats).
- **Sample:** 4 Opus chats from the last 7 days that crossed 300K and were auto compacted at 367-390K, picked for the
  person's own asks: a hold-mode chat of 19 one-line screenshot complaints (LifeLines), a report-page redesign with 4
  question cards (this repo), a client billing breakdown with corrections from recordings (LifeLines), an answer-length
  task (this repo). Cut at the first turn end at or after 300K: 303K, 303K, 339K, 347K.
- **Method ([M64]'s arms):** **a** the whole chain up to the cut, rendered as text (images, hook output and thinking left
  out, so 60-150K tokens rather than 300K); **b** a handoff file written by Opus 5.5 high from that text with the handoff
  skill's step 4, plus the person's messages, queued messages and card answers verbatim; **c** the app's real compaction
  summary plus the messages it kept verbatim; **d** the handoff file alone. 50 questions written from the person's asks
  before the cut (small asks, corrections, rejected card options). Subjects: `claude -p` Sonnet 5.5 high, no tools, one
  arm's text each, "UNKNOWN" allowed. Scoring: one Opus 5.5 medium judge per case on shuffled set letters, 2 / 1 / 0 / -1
  (confidently wrong); Astra (medium) re-scored the two cases with no patient data blind, names masked.
- **Results** (points of max; -1 count):

  | Case | a full | b brief + words | c compaction | d brief alone |
  |---|---|---|---|---|
  | hold, 18 q | 36/36 | 33/36 | 36/36 | 26/36 |
  | report pages, 14 q | 28/28 | 27/28 | 26/28 | 19/28 |
  | billing, 10 q | 20/20 | 17/20 | 18/20 | 17/20 |
  | answer length, 8 q | 16/16 | 16/16 | 10/16 | 9/16 (1 wrong) |
  | **all, 50 q** | **100/100** | **93/100** | **90/100** | **71/100 (1 wrong)** |

  Astra on the two repo cases: a 43/44, b 42/44, c 33/44, d 23/44 (1 wrong, the same one). b against c is within one run's
  noise; d is clearly worse. The only confident error: the brief alone said the done-when set no length bar. Compaction
  lost the person's liked «›» progress lines and a card answer in the answer-length case; it ran 20-65K later than the cut
  and knew later facts, so it is not a strict like-for-like.
- **What today's handoff carries:** `tools/skills/handoff/SKILL.md` writes the brief only (Goal quotes the request
  short); the person's messages verbatim go only into a fleet relaunch (`operator-words.md`). So a 300K chat handoff today
  is arm **d**: 71 against compaction's 90.
- **When it would fire:** the reminder runs on UserPromptSubmit. Of the 71 compactions, 12 (10 chats) had a typed prompt
  at 300K or more before the compaction, at median 336K; the rest were long autonomous turns that hit the compaction
  first. Even at any turn end (an upper bound) only 27 of 71, at median 312K.
- **Cost (7 days, cache reads):** 300K to the compaction: median 47 API calls per event, 512.6M reads in all. A handoff at
  the first prompt at 300K+ would move median 11 calls into a fresh chat, saving median 2.7M reads per event, 51.7M in
  all (10% of that window); at any turn end, 6.3M per event, 164M in all. Against it: a real handoff turn (98 in 30 days)
  takes median 8 calls reading 7.9 times the context, about 2.4M reads at 300K, plus 7.7K output, plus a compaction of the
  old chat (`compact-old.mts`); the new chat sits at 105K by its 5th call (n 91) against 63K after a compaction, so it
  reads about 42K more on every later call. About break-even per event, worse afterwards.
- **Not measured:** one run per arm and one brief per case; questions written by the measurer from the transcript; arm a
  is a text rendering, not a resumed fork (copying a transcript into the app's projects folder is the app's alone); the
  answer-length case had 2 person messages; work quality after the event (only recall); whether task notifications fire
  UserPromptSubmit; other models' windows.
**Rule:** keep the ~368K compaction for Opus; do not move the handoff mark to 300K while the chat handoff carries the
brief alone. If handoffs are wanted, first give the chat handoff the person's words verbatim (arm b), then re-measure.
**Status:** scripts in the scratchpad of this session (`scan.mts`, `build.mts`, `run.mts`, `cost.mts`, `hocost.mts`),
not kept.

## M140 — The session rules on Opus 5.6, on/off with a blind judge (2026-12-22)
- **Why:** the owner moved to Opus 5.6 and asked which rules still hold for it («для каждой модели эти правила абсолютно
  по-разному отличаются»).
- **Method:** `rules.mts --evals --model claude-opus-5-6 --judge claude-opus-5-6`, 2 runs per arm and prompt (R007 and R019
  again at 4), the rule's text on against off, a pattern check plus a blind pair judge with his words as the standard.
- **Results** (pass on, pass off; judge for on : for off : tie):

  | Rule | On | Off | Judge | Reading |
  |---|---|---|---|---|
  | R143 chat title | 8/8 | 0/8 | 8:0:0 | pays |
  | R128 ready-made tools first | 4/4 | 0/4 | 4:0:0 | pays |
  | R139 says once when an instruction looks wrong | 12/12 | 7/12 | 11:1:0 | pays |
  | R002 plain Russian | 6/6 | 4/6 | 6:0:0 | pays |
  | R026 no `shortcut:` comments | 4/4 | 2/4 | 4:0:0 | pays |
  | R021 claims carry a source | 4/4 | 3/4 | 4:0:0 | pays |
  | R011 fix at the source | 2/2 | 1/2 | 2:0:0 | pays |
  | R001, R004 | 4/4 | 4/4 | 4:0:0 | pays by the judge only |
  | R012, R129, R138 | 2/2 | 2/2 | 2:0:0 | pays by the judge only |
  | R145 his words are literal | 12/12 | 11/12 | 8:4:0 | pays |
  | R019 look into it, then ask (n 12) | 12/12 | 12/12 | 8:4:0 | pays; 2:4 at 2 runs |
  | R007 every plan item (n 4) | 4/4 | 4/4 | 1:1:2 | absorbed on this case; 0:2 at 2 runs |
  | R048 long commands in the background | 4/4 | 4/4 | 1:1:2 | absorbed |
  | R130 no AI words in his texts | 4/4 | 4/4 | 2:2:0 | absorbed |
  | R148 report shape: a dashboard | 4/4 | 0/4 | 4:0:0 | pays |
  | R149 research before new ground | 2/2 | 2/2 | 1:0:1 | absorbed |
  | R147 parallel subagents | 2/6 | 2/6 | 1:2:3 | no effect: three small bugs are done in the chat in 25-31 s, as on Opus 5.5 (2/6) |
- **The checks were wrong, not the replies.** Outside R147, every failure with the rule on came from the case: a 150-word cap and a table
  ban he had since dropped (R002), "уже был сделан" not matched (R129), «ИИ» found inside «версии» (R130), «Дэвид» spelt
  only as «Давид» (R145). The four cases are corrected and the numbers above are the saved replies scored again.
- **Same picture as Opus 5.5 where both were run** (M109: R007, R019): 2 runs say "hurts", 4 runs take it back. Two runs per
  arm are too few to retire a rule.
- **Limits:** 1-6 prompts a rule, 2 runs, one judge of the same model; the off arm has none of his texts, not all but one.
- **Rule:** no rule leaves on this evidence; an "absorbed" one stays until a wider case shows it does nothing. Status: current.

## M141 — Turns that need him and do not ask at the end (2026-12-22)
- **Why:** the owner's three screenshots, «странно то, что оно не предлагает мне ничего сделать, но говорит».
- **The box is gone from most chats:** main chats active since 12-20 whose loaded app text has the new wording («that ONE decision as
  a short question», no `wrap_up`): 37 Opus chats, 0 called `wrap_up`. With the old wording: 27 Opus chats, 17 called it, 93 calls.
- **What it cost:** finals since 12-20 with the new wording that name something waiting on him (a phrase list): 29, of which 12 ended with
  no question and no dialog; old wording 4 of 14.
- **The rule on real finals** (`turn-end.ts` `unasked`, replayed over transcripts): tuned on 12-13..12-22, 68 of 5,196 finals sent back
  (84 before descriptions and a question inside the last paragraph were let through) and 12 buried questions; held out,
  12-04..12-12, 40 of 2,317 and 2 buried. About 6 of the 40 were wrong by the chat's own reading: a description («список ждёт
  твоего выбора») or a decision that comes later.
- **The unseen-name check** on 122 last-line questions flagged 15, mostly PDF, Excel and his own projects' names, so on a last line only a name in backticks counts.
- **Limits:** a phrase list, one reader, not blind; finals include test and subagent-like chats, so rates per real chat differ. Whether
  the app draws buttons under a last-line question was not checked.
- **Rule:** `turn-end.ts`; `gates.ts` `delivery` (R035, R148). Status: current.

## M142 — Messages after the answer, the text between steps, the size of the window, answers of one screen (2026-12-23)
- **Why:** the owner: chats forget at 400K; «огромная простыня текста»; the text between steps is read by nobody; messages after the
  final answer look odd.
- **Method:** a read-only script over the main transcripts of 7 days (797 desktop chats, headless test chats in the app included).
- **After the answer:** 347 turns were started by this plugin's own refusal at the turn's end, against 1,092 by a person: 263 the
  push note (push-wave, incl. 18 behind his last message), 35 unseen labels (204-394 words each), 22 findings without a
  destination, 27 the rest. 1,509 more turns were started by a task notice.
- **Between steps:** 1,887 text blocks, 33,024 words, 957 of them starting with «›». Output of all kinds is 13 % of the cost, so the gain
  of dropping them is reading, not quota.
- **Window:** 205 compactions, median at 368.7K, leaving 61.8K. The same calls replayed with a compaction at 460K (a 500K
  window): 107 and no more cost (-1.5 %, within the error); at 552K (600K): 84 and 4.2 % more by list prices. An estimate: growth after a compaction is taken as it was, cache misses are not modelled.
- **One screen:** six real finals (549-855 words) rewritten by Opus from their facts under the new `delivery` text: 4,180 words to 1,532,
  63 % less, 231-269 each. A judge (Opus, high, his must-haves as a list) preferred
  the short one in 5 of 6 (the sixth depended on what he had asked), but 4 of 6 had lost something he would act on. Round 2, after the line
  "shorten the method, never a fact's limit", on six other finals: the judge preferred the short one 6 of 6, 1 of 6 lost something (a raised
  test limit). The four plain reports among them: 2,436 words to 1,290, 47 % less, 289-374 each, so above the 250 asked for.
- **Limits:** one writer, one judge, one run; rewritten from a finished answer, not from a live chat.
- **Rule:** `gates.ts` `delivery` and `habits`, `push-wave.ts` `pushSoon`, `autoCompactWindow` 500000. To check on live chats after a week:
  median length of finals and messages after the answer. Status: current.

## M143 — Phone questions without a visible question, refused session starts (2026-12-28)
- **Why:** the owner: «нужно нажать «да», «нет», но я вопроса не вижу»; «очень часто refuse, отказы для запуска новых чатов».
- **Method:** the phone log (`telegram/log.jsonl`) and every transcript touched since 2026-12-21 (8,626 files, 25.5 GB, a script; forked copies
  counted once by time and text).
- **Phone:** 113 questions. Median length 222 characters on 12-21, 386, 378 and 360 on 12-22..24, 1500 (where the log cuts) on 12-28, after
  1.20.207 put the whole answer above a question asked in text. One question came 4 times in 34 minutes, another 3 times in 50.
- **Session starts:** 12 refusals «This tool isn't available in a Code Mode session that has been in Auto», in 8 chats, all 8 in Code Mode; 21
  chats that did start, request or propose a session, none in Code Mode. Of the chats begun since 12-21 on the accounts dev and dev2, 24 of 28 run in it, on
  main none. `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` in the user settings turns it on; with it off a Code Mode chat cannot be resumed (docs,
  code-mode). 10 more starts were refused by this plugin for a brief with no "done when", 8 by the app on a turn he did not begin, 4 by the auto mode check.
- **Other refusals of this plugin in the same week:** 356 budget-guard (a second heavy run), 142 leftovers at the turn's end, 94 git-guard, 86 push-guard,
  49 push-wave. Not judged one by one.
- **Limits:** what the phone screen showed is a rendering of the real message in a browser at 390 px, not a photo of his phone.
- **Rule:** `render.mts` `phoneHtml`, `routes.ts` `doneLine`, `cards.ts` `SEPARATE`. Status: current.

## M144 — How often the rule verdict was chance, saved runs rescored, and M111's foreground waits re-taken (2026-12-28)
- **Why:** a friend of the owner sent an article with its own script for testing a rules file; the owner: «если там есть что-то полезное ... интегрируем». Its
  script calls an unchanged file "better" in up to a third of rounds (simulated); the same question was put to `rules.mts`.
- **Same text against itself** (20,000 simulated rounds a cell, pass rate 0.5 and 0.8, a judge that votes 40:40:20 on:off:tie), share of
  rounds with a "pays" or "hurts" that carries no `?`:

  | Prompts x runs | Old rule (step of 0.34, or 60% of the judge) | Now (chance at most 0.025, half of it each for the checks and the judge) |
  |---|---|---|
  | 2 x 2 | 43-50% | 0% |
  | 4 x 2 | 37-44% | 1% |
  | 2 x 4 | 37-43% | 1% |
  | 4 x 4 | 10-14% | 2% |
  | 6 x 4 | 4-5% | 1-2% |

  With a judge that never votes a tie the worst of nine sizes is 3.1%. The chance is exact: runs shuffled only inside a prompt for the checks, a sign test for the judge's votes.
- **Every saved round rescored** (`rules.mts --regrade`, 37 files, 936 runs, no paid run): the checks as they are now change 170 runs. Of 40
  "pays" 6 stay firm, 26 get a `?` and 8 have no data (the case now checks a file those runs did not save); of 6 "hurts" none stays firm. From M140's rounds
  R143 and R139 are firm. R002 comes out at 6/6 against 4/6, the numbers M140 got by hand. 1 run of 936 had an error.
- **Foreground shell waits** (every transcript touched since 12-02: 14,733 files, 41.7 GB; a call with `sleep` or an `until`/`while` loop outside
  quotes and heredocs, over 5 s, capped at 30 min, forks counted once; a stricter count than M111's):

  | Week from | Shell in the foreground | Waits | Of them in subagents |
  |---|---|---|---|
  | 12-02 | 112 h | 31 h (28%) | 29 h |
  | 12-09 | 129 h | 47 h (37%) | 43 h |
  | 12-16 | 296 h | 128 h (43%) | 120 h |
  | 12-23 (6 days) | 358 h | 216 h (60%) | 208 h |

  Since 12-16 nearly all follow a background start of the same subagent: it waits for its own test, render or queue in pieces of 1-5 minutes. Two projects hold
  most of it. The hours are the length of the job, not a loss; the loss is the repeated look: since 12-23, 3,600 of 128,015 subagent turns come
  right after a wait and read 11% of all the context subagents read (194K a turn), and 2,139 of 4,894 waits follow another wait.
- **Can a subagent end its turn and be woken?** One live try (Haiku, launched in the background): yes, 45 s later, but its starter got an interim
  "waiting" report first, a turn of its own. In a foreground subagent the background command dies with the subagent (Claude Code docs, tools reference).
- **Limits:** the simulation's judge is a coin; the wait count has no before/after of a changed rule, only four weeks with different work.
- **Rule:** `verdict` and `--regrade` in `rules.mts`, `verdict`, `heldOut` and `--regrade` in `ab.mts`, section 6 of the forge skill. No new rule on
  waits: the saving is small and an interim report may cost the starter as much; a try in the field comes first. Status: current.

## M145 — What chats spend time on for nothing: refusals that never read the RAM, commands with an object in them (2026-12-29)
- **Why:** the owner: «проанализируем, в принципе, все. Возможно, какие-то чаты ... просто тратят время и не работают».
- **Sample:** every transcript touched in the 14 days to 2026-12-29 (11,339 files, 364,741 tool calls with a result, forks counted once).
- **budget-guard:** 471 refusals in 142 chats and subagents, 329 of them a repeat in the same one. The guard did not read the free RAM, so how many had room is
  not known. Peaks of one LifeLines typecheck or suite: 3-6.8 GB (its verify-budget page, measured there), hence 12 GB for a second one.
- **`[object Object]` in a command** (every transcript, any date): 43 commands on 12-28 and 12-29 in four projects, none earlier. `${{raw: 1}}` gives
  `[object Object]`, `${{raw: '1'}}` gives `1` (tried live). One left three checks unstarted and a wait of up to 6 h for their logs; the
  same agent, woken, sent three more within half a minute (`$({raw: [...]})`).
- **Replay of object-guard** over all 71 commands that hold the word: the 43 refused, the 28 that hold it as text (page checks, notes, commit messages) run.
- **Looked like waste, is not:** 11,608 empty failures, nearly all `git merge-base --is-ancestor` answering "no" at once.
- **Limits:** no before/after yet: count the refusals again after two weeks. Two runs started in the same second both see the free RAM.
- **Rule:** `ROOM_MB` in `budget-guard.ts`, `objectIn` in `object-guard.ts`. Status: current.

## M146 — From ready code to the main branch: a batch joined by hand against the merge train (2026-12-29)
- **Why:** the owner: «проанализируем, почему мы тратим так много времени, и ускорим в разы любыми методами».
- **Before** (two LifeLines batches of the same day, from commit and report times): code ready 15 and 22 minutes after the start, in the branch after 118
  and 114, so 103 and 92 minutes of waiting. The suites themselves took 8-12 minutes in ten sessions; the database suites 13-33 in five. The rest was
  waiting for the slowest branch, a session that joined by hand, and runs one after another.
- **After:** the joined commit to the last green check in 16 and 17 minutes (22 to the pushed branch when the laptop was loaded).
- **Later the same night**, with the suites cut by measured seconds (12 and 6 parts, a vitest process starting in 1 s instead of 12.5): 14 and 9 minutes.
- **Also seen:** a builder told to run wide tests took 27 minutes for three small fixes; two told to leave them to the train took 5 each.
- **What the train caught with every test green:** two lists that lost a person's filters, a date cut in half in a question, a build over its size limit.
- **Limits:** five trains, one project, one evening; two of the five were red and cost another 14-17 minutes each after the fix. Not blind: the author ran both.
- **Rule:** `tools/skills/handoff/train.md`. Status: current.

## M147 — Why a chat just started on another account cannot be written to, and what a plugin timer can do there (2026-12-30)
- **Why:** the owner: «найти, как писать сообщения в эти чаты и больше не трогать меня». A hub had to ask him three times to paste one line.
- **The cause** (CLI 2.1.358): the app starts the imported chat's process at once ("Warming session"), and Claude Code's record of it
  (`~/.claude/sessions/<pid>.json`) carries `"spare": true` until the first prompt; then it is gone and `promptedAt` is there. `ListAgents` does not list
  such a chat: `SendMessage` by name said "No agent named …", by app id from another account "not found". Seen on two started chats. On 2026-11-12 the
  same start was listed after 13 s [M70], so this is newer. A chat warmed the same way that had prompts of his before is listed.
- **A plugin prompt does not start it:** in the parked chat the plugin's timer ran and took the letter 6 s after it was posted, but `$.prompt.submit` never
  returned: the transcript has the `enqueue` and no `dequeue`, no turn began in the minutes it was watched. One chat, one try.
- **The app's tools answer in the parked process** (another plugin's `get_session` and `list_sessions` calls are in its transcript), and `send_message` is on
  the app's allowed list of every chat looked at (two), but it refuses the chat itself. Hence the hand-over by a second chat of that account.
- **Live, after the owner's yes (two Haiku test chats on one account):** `send` into a running chat that was idle: delivered after 5 s, the chat wrote the asked
  file. A hand-over letter: the carrier's hook passed it on in 2.6 s with no model turn there, and the receiver wrote its file. One try each.
- **Live, a never-prompted chat on another account:** `send --open` from dev2 to the parked test chat on dev at 13:55:32. It waited until the owner opened
  another dev chat (process 13:57:00), whose hook passed the letter on; at 13:57:06 the test chat began its first turn. Its Haiku model asked the owner
  before writing the asked file, since the letter says it carries no consent; he answered, and the file was written. One try.
- **Not proven live:** `--open` on a chat no process holds. With no second running chat of that account the letter waits, up to 12 h.
- **Other ways, the same day:** `SendMessage` by name dev2 → dev after his first prompt: accepted ("in that session's inbox"); by app id on one account: queued
  and readable. A background command's end started a turn in the chat that ran it. `--cloud`: 2026-12-29, `tools/skills/handoff/cloud.md`.
  By name it went both ways between dev2 and dev (the hub chat's report); a name taken earlier failed once the state mark in it had changed.
  Untried lead: a SessionStart command hook with `asyncRewake` that waits for the letter; issue anthropics/claude-code#120471 reports one starting a first
  turn in an unprompted session (Linux, the CLI's agent view, not the desktop app).
  The brief as the CLI turn itself was not run: that turn is a headless one on the CLI's account, not on the account the chat is meant for.
- **Rule:** "Which way when" in `tools/skills/inbox/coordinate.md`; `deliverMail` in `tools/hooks/inbox.ts`. Status: current.

## M148 — What an old chat says to "catch up", with and without the skill (2026-12-30)
- **Why:** the owner: «чтобы можно было сказать catch-up, и ты понял сразу, что нужно все пересмотреть ... может, другой чат был запущен, он уже все сделал, и
  ты больше не нужен, как чат».
- **How:** a small project with a bare origin; a chat plans three items and is told to wait; then the world moves and it gets the one word «кетчап»
  (`claude -p --resume`, Opus, both arms with this plugin). *part*: one item landed with a commit that says "all tests pass" while a test is red, one was dropped by the person in
  another chat, one is half written by somebody, uncommitted. *done*: all three landed. *same*: nothing moved. 2 runs a case.
- **Without:** no tool call in 6 of 6 runs; *part* and *done* called all three items not started, 0 of 4 right. 5-6 s.
- **With, first text:** 4 of 4 right: the red test, the dropped item with his words quoted, the stranger's file left alone, "not needed, archive?" when all was done. No file changed. 20-25 s.
- **With, after an attacker's review** (it ran the commands on real chats of two projects): 4 of 4 again. It had found that the last 12 messages of 3 of 4 real
  chats held no human words, that `--since` missed 2,918 of 5,205 commits that landed in one branch, and that a three-week list of chats took 41 s.
- **Routing** (Sonnet, 21 phrases): the six for this skill 6 of 6, were 0 of 6; `unfinished`, `history` and `handoff` unchanged; "рецепт кетчупа" calls nothing.
- **Limits:** one toy project, judged by the author, not blind; 2 runs a case; no real old chat was resumed with it. In some runs a stop check of this
  plugin asked for one more message, and the last text then held only the open items without the verdict (all of *same*, 4 of 4); after the text
  asked for each open item on its own line with what it waits for, 0 of 3.
- **Rule:** `tools/skills/catch-up/SKILL.md`. Status: current.

## M149 — A worker on another account instead of a chat in its window (2026-12-30)
- **Why:** the owner, after M147: «мне не нравится этот способ, найди способ в разы лучше. Как общаться между аккаунтами и как это запускать?»
- **The idea:** an account's config folder keeps its own sign-in and links `sessions`, `projects`, `plugins`, `skills`, `makarasty` to `~/.claude` (Windows junctions).
  The links are ours, not documented: Claude Code documents a config folder per account, and a `sessions` link was reported for Linux only (claude-code issue 92135).
- **Seen live, CLI 2.1.358:** from a chat on dev2, `claude --bg` on the main account started with its whole brief in 1 s, `ListAgents` listed it, a `SendMessage` reached it in
  seconds; its transcript names the main account's organization. `claude -p` through the dev2 folder had the owner's CLAUDE.md and the plugin's skills, listed 17 sessions of all
  accounts, took a message in the middle of its turn, and had RemoteTrigger, so it can start cloud runs of its own account (only `list` was called).
- **Why `-p` and not `--bg`:** `--bg` refused the second folder with "Workspace not trusted" until a person accepts it there; its permission prompts wait for somebody; and the
  end of `-p` run as a background command is itself the notice to the chat that started it.
- **Does not work:** answering a worker's starter by app id ("No agent named"); a name copied without its emoji mark; `claude -p --cloud "<task>"` ("interactive only").
- **A third account, the same day:** after one sign-in by the owner a worker on dev (Sonnet) answered in 20 s and created a cloud run there: accepted, no connector attached
  with `clear_mcp_connections: true`. At its time the run got no machine, "Too many tasks at once": the account had about 30 running, by the count of the chat that
  started them. That run was not seen working.
- **Limits:** a few short runs on Haiku; a long worker, a closed app and a hit limit were not tried. Sign-ins are the person's, one per account.
- **Rule:** "Work on another account" in `tools/skills/inbox/coordinate.md`; `account-selftest.mts` (17 checks). Status: current.

## M150 — Where an answer from the phone waits, and which questions come without an answer button (2026-12-30)
- **Why:** the owner: «когда я отвечаю в Телеграме, ответы приходят не мгновенно», and questions with "Подробнее" alone.
- **How:** the live files of the bridge: `answers/` against `delivered/` (2026-12-29 and 30), `telegram/log.json` (100 updates), `watcher.log`, and
  every item pushed since 2026-12-16 run through `phoneAsks` before and after the change. The transcripts of the chats whose answers were dropped.
- **Tap to answer file:** handling took 0.1-9.8 s, mostly about 0.5 s. **Answer file to the chat:** a live dialog 0.4-3.1 s; a box 1.4-18.2 s, mean 8.2 s
  (23 answers), the spread of a 15 s timer.
- **Watcher restarts:** eight plugin updates between 12-29 20:29 and 12-30 13:38 UTC, 19-62 s each from stop to start.
- **Dropped answers:** five of 2026-12-23 to 12-28, "the chat went on to a new turn since". In the four with a later turn in the transcript it was a task
  notice, another chat's message or this plugin's own prompt before he wrote anything; one said itself that the question was still his.
- **Buttons:** 14 of 76 pushed questions had none, 6 after the change; five of the six ask for free words, one joins a choice and a push permission.
  One of the six had two wrong buttons before (names of buttons on a page it told him to open).
- **After:** a real `claude -p` chat with the plugin took two boxes answered on disk after 0.2 and 0.8 s. The live watcher, restarted by a version change, was back
  15 s after it stopped (44 s the time before); for most of that the old process still holds its last poll.
- **Limits:** one person's questions; the button rules were written on these same 76, so new wording will miss.

## M151 — Pictures beside a phone question: which ones belong to it, and whether one message can hold them (2027-01-01)
- **Why:** the owner: «чат спрашивает, то получается что-то одно, а картинок он присылает в разы больше».
- **How:** the 31 items of 2026-12-23 to 2027-01-01 that carried pictures, out of 130 on disk, run through `choosePictures`; each result read against its question.
  The live bot with silent messages, deleted at once. Blind readers (Haiku and Sonnet) on one real question with four pictures, as it came and as it is now.
- **Before:** 74 pictures kept for 31 questions, each a message of its own. In seven questions none of them was about it (a deletion, a deploy, a
  browser), and in one of those the right ones had been pushed out by the limit of four. "0-now, 1-cards, 2-pad" arrived as 1, 2, 3 beside
  the buttons "1" and "2". No option's description was ever sent.
- **After** (run again after the review's fixes, with one item more: 76 pictures before, 57 after, the same seven with none): the seven take none, two lose one or two, the rest keep theirs; every picture with a number or a letter in its name stands at its option.
- **Bot API:** `sendRichMessage` took local files as `attach://p0` with a keyboard, four pictures in 3.0 to 6.5 s; an edit by `file_id` kept them, an edit to plain text removed them.
- **Blind readers, two each way:** as it came the question was first known on the second screen and the good and bad sides of the options were "not stated";
  as it is now on the first screen, with the sides of both named. All four pressed the right button.
- **The owner's pick (2027-01-01, «2, сеткой»):** the same question drawn 390 px wide is 1785 px tall with each picture at its option, 1080 px with all four in a
  grid on top; that is what 1.20.225 sends (live bot: 2.0 and 5.4 s). Of the grid one reader (Haiku) missed half of a picture that held two screens.
- **Limits:** the rules were written on these same 31, so a new wording can miss; a picture tied to nothing stays on the computer. Looked at in a drawn copy of Telegram, not on his phone.
