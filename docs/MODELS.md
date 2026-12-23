# Which model runs which stage

A claim here that is a measurement says so and gives the number. Everything else is a judgement call, and
says so.

## The roster

Write the alias in a brief's `model:` line and in agent frontmatter; the alias follows the tier, the ID
pins one release. Lineup as of 2026-12-22. A new release is two edits: its row here, and its price row in
`PRICES` in `scripts/fleet-analyze.mts` (prices: `platform.claude.com/docs/en/about-claude/pricing`);
an id with no price row is priced from the newest row of its family and named in the analysis report. A price row
may carry a `long` tier: Haiku 5.5 bills a request whose prompt is over 100,000 tokens at higher rates, per request.
Then re-measure the framing that is tuned per model, since a line that paid on one release can do nothing or
cost tokens on the next: `node tools/skills/forge/rules/replays/plan-moment/run.mts 6` and
`node tools/skills/forge/rules.mts --evals --rule R147` and `--rule R149` on the new model; a line whose
on-arm no longer beats its off-arm is cut, with the run in `docs/MEASUREMENTS.md`.

| Alias | Model, ID | Fits |
|---|---|---|
| `fable` | Fable 5.2, `claude-fable-5-2` | Nothing by default since 2026-12-23: at `high` it ties Opus 5.6 in coding at 3.6 times the price (table below). Only when the person names it. |
| `opus` | Opus 5.6, `claude-opus-5-6` | Judgement and design. Deciding whether an observation is a defect, ranking severity, writing a brief another model will execute without supervision. |
| `sonnet` | Sonnet 5.6, `claude-sonnet-5-6` | Execution carrying judgement. Walking a scenario, noticing that something is wrong rather than merely different, following a spec that has gaps in it. |
| `haiku` | Haiku 5.5, `claude-haiku-5-5` (Haiku 4.5 on Bedrock, Vertex and Foundry) | Mechanical work under an exact contract. Fetching a value, running a fixed probe, reformatting, counting. |

## Which model for which work

The owner, 2026-12-23: the choice follows public benchmarks and is read again with every new model, never kept from habit.
Read on 2026-12-23: Artificial Analysis Coding Agent Index 2.1 (real command-line agents, 3 attempts a task) and CursorBench 4.1
(ambiguous multi-file tasks). A cell is the score and the API price of a task; a gap under about 4 points on the first is a tie.

| Model, effort | Coding Agent Index | CursorBench |
|---|---|---|
| Opus 5.6 `medium` / `high` / `xhigh` / `max` | 57.6 $1.64 / 58.7 $2.06 / 59.7 $3.11 / 59.8 $10.92 | 58.6 $2.56 / 61.0 $3.25 / 60.9 $4.62 / 63.9 $15.62 |
| Sonnet 5.6 `low` / `medium` / `high` / `xhigh` | 48.5 $0.51 / 50.2 $0.66 / 53.6 $1.00 / 57.2 $1.68 | 48.5 $0.72 / 51.1 $0.92 / 53.7 $1.57 / 57.0 $2.57 |
| Fable 5.2 `medium` / `high` | 53.0 $2.89 / 58.2 $7.51 | 54.2 $5.01 / 56.5 $10.51 |
| Astra 6.3 `medium` / `high` / `max` | 50.0 $1.05 / 53.6 $2.15 / 55.3 $6.20 | 56.5 $1.86 / 62.1 $4.27 / 67.7 $11.36 |
| Haiku 5.5 `medium` / `high` | no data | 34.2 $0.17 / 37.5 $0.31 |

| Work | Model, effort | Why |
|---|---|---|
| Find a known string or file | Haiku `medium` | the cheapest; no benchmark measures plain locating |
| Search that needs judgement | Sonnet `low` | 48.5 against Haiku's 34.2 on CursorBench |
| Routine edits | Sonnet `high` | `medium` loses 2.6-3.4 points; Opus `medium` costs 1.6 times more |
| Coding | Opus `medium` | Sonnet `xhigh` comes within 2 points at the same price or more |
| Hard debugging, architecture, a large or sensitive review | Opus `high` | 1.1-2.4 points for 1.3 times the price; `xhigh` adds up to 1 |
| Security, permissions, money | the same, plus Astra `high` | another maker misses other things: 7 of 9 known bugs [M135] |
| Design of a screen | Opus `medium`; for a real choice of look a second variant by Astra | Astra leads the human votes (Arena WebDev 1939 against 1820 for Opus 5.5 and 1817 for Fable); 5.6 has none yet |

`max` is never worth it by default: 3.4 times the price of `xhigh` for 0.1-3 points on Opus.

**A new model.** `node scripts/model-bench.mts` prints CursorBench by model and effort (Epoch AI's copy, no key, a few seconds)
and names a Claude model this page lacks. Then open artificialanalysis.ai/agents/coding-agents in a browser as the second
vote (its terms forbid reading it by script), change the two tables, the roster row, `economy` in `tools/hooks/gates.ts` and
the person's Effort line only where both agree and the gap beats the noise. The public numbers rank models, not
this plugin's prompts: those are re-measured as the roster says.

Older models with numbers, not in the roster on purpose: `claude-opus-5-5`, `claude-sonnet-5-5`.

## The delegation measurement

A Haiku subagent driving a live Browser pane, 2026-08-24: **45,775 tokens for 3 tool calls**, 16 seconds,
4 lines returned to the parent. Nearly all of that is fixed startup, being the system prompt plus the tool
schemas it had to fetch. It ran the mechanics correctly.

Two conclusions that point in different directions:

- **On context, delegation always wins.** A screenshot plus an accessibility tree can be tens of thousands
  of tokens that sit in the parent's context for the rest of the session. Delegated, roughly 80 come back.
  Parent context is the scarce resource, and it does not refill.
- **On cost, delegation wins only across a long burst,** because of the fixed overhead per spawn. A single
  probe is cheaper inline. Give a subagent a whole scenario, fifteen steps returning ten lines, rather than
  one step at a time.

The measurement does not show that Haiku can judge an interface. It ran a fixed probe and described a
login screen, so read it as evidence about mechanics alone.

Measured again on a real scenario rather than a probe, 2026-08-26: a Sonnet `fleet-scenario` executor
walking two screens spent **57,103 tokens over 33 tool calls in 219 seconds**, and returned roughly **750
tokens** to the parent. That is **1.3 percent**, the case the fixed overhead was always waiting for. The
screenshots, DOM reads and settle polling stayed in the subagent.

Confirmed at scale, 2026-08-26: executor return ratios across eight workers ran 0.96 to 2.04 percent,
bracketing that reference. The ratio is stable and is not the lever. **The denominator varies by an
order of magnitude**: the cheapest executor made 30 tool calls, took no screenshots and read 4.0 M cached
tokens; the most expensive made 194, took 51 screenshots and read 55.6 M (both counted per transcript
line, so about half that in absolute terms; the ratio holds). Both returned about the same
number of lines. What a run costs is decided by how much the executor looked at, never by how much it
said.

The same run read 163.8 M cached tokens against 4.21 M non-cached, a ratio of 39 to 1, so most of what a
fleet moves is cache rather than new context. (An earlier count per transcript line gave 311 M and 8.31 M;
every message spans about two lines.)

The parent then spent six inline probes ruling on what came back, which was cheaper than a second spawn.
The rule from the other side: one probe inline beats a spawn, and one scenario delegated beats running it
inline.

## How a stage picks its model

The brief carries the choice, in `model:` and `verdict-model:`. A single brief splitting the two is normal:
one model walks the scenario, another rules on what the walk produced.

Neither field changes the model of the session reading the brief: a session never switches itself. They
are honoured by dispatch, and in a queue the dispatch is the worker's: a task whose `model:` is above the
model `fleet.sh whoami` recorded for the worker is delegated to one `Agent` at that tier, and one at or
below it is worked in place. The worker's own model is the coordinator's to set, once, at its start
("Switching a worker", below); a queue task's `model:` is met by a spawn, never by switching the worker per task. `model:` is passed as the `Agent` call's per-invocation parameter,
which outranks the agent definition's own frontmatter, so a brief naming a tier gets it. `verdict-model:`
is honoured by spawning a second pass at that tier over the returned observations, and a definition whose
own frontmatter already carries the tier - `fleet-design-eye` on `opus` - honours it without the brief saying
anything. Effort travels the same way since Claude Code 2.1.292, as the call's `effort` parameter, below.

Guidance:

- **Dense state, unfamiliar domain, or a subtle correctness question**: Opus walks it. Weaker models do not
  fail loudly here. They fail by not noticing, and silence looks like a pass.
- **Clear spec, obvious pass or fail**: Sonnet walks it, Opus rules on the findings.
- **Fixed probe, extraction, counting, reformatting**: Haiku under an exact output contract.
- **A screen that has to look right, or a proposal for how it should**: `model: opus`, end to end: a proposal from a weaker model is a redesign
  the operator has to redo. Capturing a screen from source is not that job; the strong general model
  copies exact values well. Reviewing a screen for design defects is the same tier: `fleet-design-eye` runs
  the geometry probes and rules on what they return in one pass, on `opus`, because what is left after the
  probes is a taste verdict nobody downstream re-decides.
- **A page somebody will read aloud to a vendor**: Opus for the page and for the facts behind it, because "every number about this topic" is not a clear spec and a weaker
  model finishes it early and quietly. `CALL.md` has the stages.
- **Uncertain**: go one tier up. A missed defect costs a release and a tier costs cents.

## The router

`makarasty-tools` carries a function hook on `agent.spawn` (`tools/hooks/router.ts`) that moves a spawn to
a cheaper model only where the caller says that is safe. It touches only the built-in `general-purpose` agent, and the fleet's own `fleet-coder` (routed like `general-purpose`) and `fleet-reviewer` (never moved: a tag on it is ignored, because it is the check that makes a tag safe) [M41], spawned without
`model` from an Opus or Fable parent; a named model, any other agent (your own `Explore.md` included: the `agent.offer` event says where each type came from), a workflow agent and a fork go through
as written.

- `Explore` is never moved: an explicit `model` wins over the router, and it fired on 4 of 70 `Explore` spawns [M51].
- A description that starts with `[exec]` goes to `sonnet`, one that starts with `[mech]` to `haiku`.
- Anything else keeps the parent's model.

Tag `[exec]` only when something independent checks the result afterwards: an Opus review, or tests the
agent did not write. Replayed on three real ports [M39], Sonnet tied Opus twice at 26-40 % of the cost and
once closed a task the shell would have left open, which its own 146 test cases never exercised; only the
other side's tests and a blind review found it. A keyword guess was tried first and dropped for the same
reason: it would have sent that port to Sonnet. `/router` prints what it changed; `MAKARASTY_ROUTER=off`
turns it off.

## Pace

The `Fleet pace:` line of the operator's profile picks the tiers and the review rounds (`fleet-plan`,
Round 0); only when it is missing, or the mission says `ask`, are its three questions asked, in one
`AskUserQuestion`, and the answer written back to the profile. The words go to the `pace:` line of `STATE.md`. Width is never an answer: it is `fleet.sh width`. The loop that uses these is in
[`ONECHAT.md`](ONECHAT.md).

| Scale | What it edits in the plan |
|---|---|
| Let the plan count it (recommended) | the draft's own count; warn as for Large when it lands past about 150 tasks |
| Small (a few tasks) | a queue of a few tasks; no warning |
| Medium (an afternoon) | a queue of an afternoon's tasks; no warning |
| Large (a day+, queue it) | the whole queue filed at launch; tell the operator it may run overnight and that the coordinator compacts by itself at about 367 K; only with a 1M compaction window set is it relaunched instead, at each 700 K mark, about every 150 to 200 tasks (estimate, [M43]) |

One chat always works a queue: `chips --agents` refuses a slot that has a brief. Fixed briefs are for
separate chats, over a surface no larger than the plan (`fleet-plan` 3b). Scale sets no budget: the first
wave's default budget is replaced by the run's measured median once three tasks are done (`fleet-plan` 2b).

| Economy | Coder | Reviewer, the verdict |
|---|---|---|
| Maximum (recommended) | Sonnet, effort `high`, never `max`, never `medium`; diagnosis, judgement and design go straight to Opus | Opus, effort `medium`, spawned on every code task; `high` when the diff is over about 400 changed lines or touches security, auth or permissions, money or data deletion |
| Balanced | Sonnet, effort `high`; Opus on root and design | Opus, effort `high` |
| Spend for speed | Opus, `medium` | Opus, `high` |

An Opus coder runs at effort `medium` in every row and project, UI included (operator, 2026-12-21, picked from a page of
options after Opus coders took half of a day's quota, mostly at `high`). `high` stays for judgement, not for building.

| Speed against quality | Rounds |
|---|---|
| Fastest finish | one review; only blockers become fix tasks; one scoped verify at the end |
| Balanced (recommended) | one review, one fix round and one scoped re-review |
| Best quality | review until a round finds nothing, bounded by the 2x-budget clock |

**Economy flow.** The coordinator's top model decides and nothing else; every mechanical step goes to a
cheaper model. Commits, `STATE.md` updates and log reading go to Haiku, the description starting `[mech]`
(the router above sends it to `haiku`), except `STATE.md` while the run is paused: the hooks hold every
subagent then, so the coordinator writes it. Merges, which exist only with the opt-in worktrees, go to Sonnet
tagged `[exec]`. Design is the exception to all of it and stays on the top tier. A task the reviewer rejects
after a cheaper tier did it is re-spawned once on Opus (the fix round); a second reject goes to
the operator as one `AskUserQuestion` (`ONECHAT.md`, "Economy").

**Why it is cheaper.** A chat worker starts a task at about 92 to 107 k of context and re-reads its earlier
tasks, 27 to 54 % of its cache reads and 55 % in [M41]. A fresh subagent per task starts at about 40 to 75 k
with nothing carried over, and idle gaps over five minutes, which rewrote the cache for 4 to 6 % of spend,
do not occur. Estimated 14 to 20 % cheaper than the hybrid of the 2026-10-14 run ($735) and two to three
times cheaper than inline chat workers [M43]. **That is an estimate; no one-chat run has been measured end
to end.** The first one is analysed with `fleet-analyze`.

**Why Opus reviews and Sonnet codes** [M51]. Paired on 10 real diffs, Opus `medium` found what Opus `high` found (23 findings
against 23, weighted 33 against 33) at $0.30 against $0.50 a review; on the hardest diff, 550 lines of permissions, only `high` found
the 3 bugs, hence the `high` cases above. Sonnet as the only reviewer gave 4 false findings against 1 and missed known bugs. On 148
historical fleet tasks a Sonnet `high` coder matched an Opus coder on review findings (5.0 against 5.3) at $1.66 against $7.04 a
task; a lone Sonnet `medium` coder scored 5.5 of 10 against 8.75 for Opus `high` on 4 fresh tasks. So never Sonnet `medium`, and
never a Sonnet coder without the Opus review. The operator extended that on 2026-11-12: every Sonnet spawn, finders,
leads and the profiler included, runs at `high`; Anthropic's `medium` start for Sonnet is not the default here. On 2026-12-10
he moved locating to Haiku at `medium` (his answer after the prompt audit: «Haiku ищет»); a Sonnet finder stays `high`.

## Reasoning effort

**The operator's policy, 2026-11-12 (replaces 2026-10-08).** Only `medium` and `high`. Sonnet runs at
`high`. Opus runs at `medium`, always when it codes, UI included (2026-12-21); `high` on Opus is for hard
judgement only: a large or sensitive review, a subtle correctness question. Pass `chips --effort` explicitly:
without it a worker keeps the effort its chat started with. Never `low`, `xhigh` or `max` (the docs warn
`max` "can be prone to overthinking", and the operator saw it make workers do far more than asked), and no
ultracode. One exception since 2026-12-23, in ordinary chats: Sonnet `low` for a search that needs judgement (table above). `fleet.sh chips` refuses anything but `medium`, `high` or `any`; a `want/` file left by an older run
is read `max`/`xhigh` as `high`, `low` as `medium`. The agent files keep
their own effort, each with its reason. An effort change keeps the prompt cache on
Opus 5.5 and later, Sonnet 5.5 and later, Haiku 5.5 and Fable 5.1 and later; a model change does not (`code.claude.com/docs/en/prompt-caching`).

Effort is settable per subagent, in the definition file's frontmatter. The `effort` field is documented at
`code.claude.com/docs/en/sub-agents` as "Effort level when this subagent is active. Overrides the session
effort level. Default: inherits from session. Options: `low`, `medium`, `high`, `xhigh`, `max`; available
levels depend on the model." Six of the eight agents in `agents/` carry one, with its reason in the file; `fleet-coder` and `fleet-reviewer` carry neither `model:` nor `effort:`, because the caller sets both. In one chat every `Agent` call passes `effort` and `model` explicitly from the `pace:` line.

From Claude Code 2.1.292 the `Agent` call also takes a per-invocation `effort`, which outranks the
frontmatter; `CLAUDE_CODE_EFFORT_LEVEL` outranks both. With neither, a subagent runs at the session's
effort, and so does one the router moved to Sonnet or Haiku: `agent.spawn` carries no effort field. A
running session still cannot raise its own effort.

A subagent starts with the owner's CLAUDE.md files, the memory index and the git status in its context unless its
definition says `omitClaudeMd: true`. The frontmatter of `agents/*.md` honours it (probed 2026-11-30 on 2.1.329: a
heading of the user-level CLAUDE.md was seen by the agent without the field and not by the one with it). Six agents
carry it because they are blind, mechanical or measuring and take everything from the brief: `fleet-naive-user`,
`fleet-triage`, `fleet-profiler`, `fleet-scenario`, `fleet-design-eye`, `fleet-lead`. `fleet-coder` and
`fleet-reviewer` keep the files: they edit or review this repo and must follow its hard rules. Measured on
`fleet-triage` with a one-word task: 18,922 input tokens before, 10,327 after.

`makarasty-tools` ships two such agents in `tools/agents/` for the blind-test skill, which must work where the
`makarasty` plugin is not installed: `blind-user` (browser tools only) and `blind-reader` (`Read` only). Same
one-line task on Haiku, 2026-11-30: `general-purpose` 50,731 input tokens, `blind-reader` 6,857. The built-in
`Explore` agent does not see the user-level CLAUDE.md (same probe) and started at 26,343.

Anthropic's starting points (`platform.claude.com/docs/en/build-with-claude/effort`, 2026-10-12): Sonnet
5.5 `medium` for well-specified agentic work and `high` for harder or longer tasks; Haiku 5.5 `medium`, and
`high` for long agent tasks and strict instruction following, because at `low` it skips searches and checks;
nothing recommends `xhigh` for either. In Claude Code the 5.5 models default to `medium`. Measured here
[M39], effort changed cost per call by under 5 % at the same context; what it changes is how much a call
checks.

Model reaches a subagent through four places, in this order: the per-invocation `model` parameter, then the
definition's `model` frontmatter, where `inherit` selects the main conversation's model, then the
`CLAUDE_CODE_SUBAGENT_MODEL` environment variable, then the main conversation's model. Setting
`CLAUDE_CODE_SUBAGENT_MODEL_FORCE` to `1` moves that environment variable to the front, where it overrides
both the per-invocation parameter and the frontmatter; with `FORCE` set and no `CLAUDE_CODE_SUBAGENT_MODEL`
alongside it, every subagent runs on the main conversation's model. That ordering holds from Claude Code
v2.1.251. Before it the environment variable came first on its own.

What the ordering means for this plugin: `fleet-run` spawns its browser agents with the brief's `model:` as a
per-invocation parameter, which is the top of the order, so the `model:` line in `fleet-scenario`,
`fleet-profiler` and `fleet-design-eye` is the fallback for a brief that omits one, not the tier those
agents actually run at. `fleet-triage` is spawned by `fleet-collect` with no model, so its frontmatter is
what runs. The `effort:` line is what runs in all four of those unless a call passes its own `effort`.

## Switching a worker

**Opt-in chats only.** In one chat, the default, there is no worker session to switch: the coordinator names
the model on each `Agent` call. What follows is for a run that chose separate worker chats.

The coordinator sets each queue worker's model and effort; the operator does not [M35]. A session started
with `mcp__ccd_session__start_session` inherits the starting chat's model and effort when `model` and `effort`
are left out (14 of 14 checked, 2026-11-20), and only a cheaper `model` or a lower `effort` takes effect; the
printed CHIP blocks carry neither, so a worker that wants another one gets it by the procedure below.

The tools are the desktop app's session tools, deferred, so load them with ToolSearch first:

- `mcp__ccd_session_mgmt__set_session_model`: a `session_id` and a model id as `get_session` prints it.
  A wrong id is refused with the list of ids.
- `mcp__ccd_session_mgmt__set_session_effort`: the tool takes `low` to `max`; use only `medium` or `high`.
- `mcp__ccd_session_mgmt__list_sessions` turns the title `fleet <run-id> NN` into a `session_id`; resolve
  it right before each call, because handles are opaque.

What bounds them, per the tools' own descriptions (2026-10-08):

- **A switch lands on the next turn.** A turn in flight finishes on the old model, and a queue worker's loop
  is one long turn. That is why `whoami` ends the worker's turn on a mismatch: the wrong model runs only the
  `whoami` call.
- **Never this session.** No session switches itself. The operator picks the coordinator's model in the
  app's menu.
- **The approval card.** No card for a chip this coordinator started when the target is the coordinator's
  own model or a cheaper family, at its own effort or lower. A dearer model or effort, or a chip another
  chat started (a relaunch, a handoff), shows the operator one card per call.
- **The prompt cache does not carry over.** The next turn re-reads the whole context uncached on the new
  model, so switch at the worker's start, while its context is small. A heavier task later is an `Agent`
  spawn, never a switch.
- **Queue workers only.** A brief is one turn, which no switch reaches, and `chips` refuses `--model` for
  one: tell the operator which model to pick in the menu before starting a brief chip. A worker reopened
  in a terminal with `claude -r` is outside the app, and nothing switches it.

The loop:

1. Read your own pair with `get_session` on `self`. Pick each lane's pair at or below it, or say at
   hand-over that one approval card per switch is coming.
2. `fleet.sh chips <run> 01-04 repo --model <id> --effort <level>` writes `want/NN`. A re-offer without
   `--model` keeps the wish; `--model none` drops it.
3. The worker runs `whoami` before its first claim. On a mismatch it prints `SWITCH`, exits 10 and ends its
   turn; `next` claims nothing for it meanwhile. An effort the worker could not read passes.
4. The watch prints `WORKER MODEL NN` with the exact calls, and again every ten minutes while the worker
   waits. Make them on the session titled `fleet <run-id> NN`, then `send_message` it the line the watch
   gives, which has it run `whoami` with `switched` as its last argument. During a pause, wait for
   `RESUMED` first.
5. Done when `status` shows no `WAITS FOR A MODEL SWITCH` under NN. The same mismatch after `switched`
   means the switch did not take: the worker goes on with what it has, the watch prints `WORKER MODEL NN DID NOT
   TAKE` once, and you switch it again or accept it with `rm <run>/want/NN`. `RUNS OFF ITS WISH` in
   `status` is a worker that never compared, an older plugin or a skipped `whoami`: switch it the same way.

Effort, measured 2026-10-05: the plan said Sonnet for 81 of 125 tasks, every worker was Opus at medium,
and the one data point on effort did not favour high: the worker on high had all three of its first tasks
sent back for fixes, the workers on medium six of about eighteen, and every return came from the hardest
area of the plan. The operator's policy above stands; this one data point does not overturn it.

Outside a run, the operator still sets defaults once: `model` and `effortLevel` in settings for where
sessions start, `CLAUDE_CODE_SUBAGENT_MODEL` for every otherwise-unassigned subagent, and `model:` plus
`effort:` in the agent files that carry them for the work a fleet dispatches.

## Cost discipline that is not about models

Most waste is not the tier. In order of size:

1. **Raw page data in the parent's context.** One full accessibility tree on a dense list is a large,
   permanent cost. Return small JSON from a targeted expression, and let subagents hold the bulky reads.
2. **Many small spawns instead of one large one.** Fixed overhead each, measured above.
3. **Round trips.** Independent tool calls issued one per message cost a full model turn each. Send them
   in one message.
4. **Unscoped verification.** In a large repository a full test suite and a full typecheck dwarf every
   token decision on this page, and two of them at once put the machine this was written on into the page
   file. You do not need to remember this one: a hook refuses a full suite or a full typecheck from a
   worker that does not hold the verify lane, and names the scoped form in the refusal.

## Writing for the models you dispatch

A prompt sent to a subagent is read by a model, not a person. Leave out pleasantries and
history it does not need, write full sentences, and keep every technical term, number, unit and negation exact. Expect little from it in tokens:
M24 puts output at 0.3% of what a run moves.

Keep the part of a brief that states what correct looks like at full length. A dropped negation in an
assertion turns a passing screen into a defect report, and no token saving covers the hour spent chasing
it.
