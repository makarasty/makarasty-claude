# Context: how long a chat runs, compaction and handoff

How the operator's chats deal with a growing context, and the measurements behind each choice. Fleet relaunches
(coordinator and workers) are `docs/RELAUNCH.md`; this page is about ordinary chats.

## What runs

| Context | What happens | Where | Setting |
|---|---|---|---|
| ~368K on Opus 5.5 and 5.6 | Claude Code's own auto-compaction (window 400K, compacts at 92 %). A new model id needs its own entry, else it gets the 1M row below. | `~/.claude/settings.json` | `modelSettings.<model id>.autoCompactWindow: 400000` |
| ~967K on other 1M models | Claude Code's own auto-compaction. | `~/.claude/settings.json` | `"autoCompactWindow": 1000000` |
| idle ~1 h at 200K+ | Claude Code's idle compaction (its default, left on). | Claude Code | `idleCompaction` |
| after any compaction | The chat is told where the full conversation is on disk, to search it instead of guessing. | `gates.ts` `afterCompact` | — |
| off on the operator's machine | The plugin's relaunch reminder: at the mark the chat writes a handoff and starts a fresh chat. Default mark 500K, again every 150K. | `tools/hooks/gates.ts` `remind()`, `tools/hooks/context.mts` | `MAKARASTY_HANDOFF_AT` (500000 by default; the operator sets 0 = off), `MAKARASTY_HANDOFF_STEP` |

The operator turned the relaunch off on 2026-12-21 («Оставить только сжатие») after [M139]; a handoff now runs only when
he asks for one. Before that it ran at 700K (2026-11-12), then 500K (2026-12-09), which a 400K window never reaches.

The handoff itself (`tools/skills/handoff/`): the brief quotes the person's request short (`SKILL.md`, "Goal"); it does
not carry all of their messages verbatim, which is what [M64] and [M139] found keeps their small asks. The new chat reads
it back, then compacts the old chat (`compact-old.mts`), so a later wake of the old chat reads a summary instead of the
whole context [M82]. A chat in a worktree or with linked side sessions is not compacted, since archiving it would clean
the worktree or archive the children [M105].

## Handoff or compaction

| Question | Answer | Source |
|---|---|---|
| Do answers get worse as the context grows? | No: strict corrections («перепроверь», «не работает») stay flat up to 800K; 7.2% at 400-700K against 7.6% for all prompts in the 20 days measured. | [M49] [M82] [M113] |
| What keeps the person's small asks at 720-742K? | Blind: full context 57/60, handoff brief plus the person's words 55/60 with 0 confidently wrong, compaction 42/60 with 1 confidently wrong, the brief alone 43/60. | [M64] |
| And at ~300K on a 400K window? | Blind, 4 real chats, 50 questions: full 100, brief plus the person's words 93, the app's compaction at ~368K 90, the brief alone (today's handoff) 71 with 1 confidently wrong. Compaction holds up at this size; today's handoff does not. | [M139] |
| Does a handoff at 300K save quota? | About nothing: the reminder fires on a typed prompt, which came between 300K and compaction in 12 of 71 compactions; the handoff costs about what it saves, and the new chat then reads ~42K more per call than a compacted one (105K against 63K). | [M139] |
| Did chats really forget asks after an event? | 0 real losses among 19 «я же просил / забыл / опять» hits after compactions and handoffs over all history; 2 unclear. Silent loss is not counted by this. | [M113] |
| Does a compaction lose the history for later analysis? | No. Every line before the compaction stays in the session's `.jsonl`; the history skill finds it. What is lost is what the model keeps in mind. | [M113] |

Claude Code 2.1.333 also stopped re-attaching uploaded files and saved tool results after a compaction, so a
compaction drops more than it did when [M64] was measured.

## Not measured yet

- Quality of the work after a compaction or a handoff, as against memory of the asks: [M139] measured recall only.
- [M139] ran each arm once, with questions written by one agent; a second sample would firm up 93 against 90.
