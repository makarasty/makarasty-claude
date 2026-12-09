# Context: how long a chat runs, compaction and handoff

How the operator's chats deal with a growing context, and the measurements behind each choice. Fleet relaunches
(coordinator and workers) are `docs/RELAUNCH.md`; this page is about ordinary chats.

## What runs

| Context | What happens | Where | Setting |
|---|---|---|---|
| 500K | The relaunch. With the standing answer in `~/.claude/makarasty/answers.md` the chat writes the handoff at the end of its turn and starts a fresh chat on the same model and effort itself; without it, it saves its notes and keeps working. | `tools/hooks/gates.ts` `remind()`, `tools/hooks/context.mts` | `MAKARASTY_HANDOFF_AT` (500000; 0 = off) |
| every 150K above | The same line again, once per level (650K, 800K, ...). | same | `MAKARASTY_HANDOFF_STEP` |
| ~967K | Claude Code's own auto-compaction. | `~/.claude/settings.json` | `"autoCompactWindow": 1000000` |
| idle ~1 h at 200K+ | Claude Code's idle compaction (its default, left on). | Claude Code | `idleCompaction` |
| after any compaction | The chat is told where the full conversation is on disk, to search it instead of guessing. | `gates.ts` `afterCompact` | — |

The mark moved from 700K to 500K on 2026-12-09 (owner: «давай переместим этот 700 тысяч на 500 тысяч. И все
остальное так и оставим»). A live fleet session and a collecting hold get no line. `inbox.mts start --standing`
accepts a relaunch line of `answers.md` that names any NNNK mark.

The handoff itself (`tools/skills/handoff/`): the brief carries the person's own messages verbatim, because that is
where a handoff lost points [M64]; the new chat reads it back, then compacts the old chat (`compact-old.mts`), so a
later wake of the old chat reads a summary instead of the whole context [M82]. A chat in a worktree or with linked
side sessions is not compacted, since archiving it would clean the worktree or archive the children [M105].

## Why a handoff and not Claude Code's compaction near 400K

Claude Code 2.1.334-ish moved its per-model auto-compaction to near 400K on 1M models and offers it once with a
prompt. The operator pinned the old window on 2026-12-07 and kept handoffs.

| Question | Answer | Source |
|---|---|---|
| Do answers get worse as the context grows? | No: strict corrections («перепроверь», «не работает») stay flat up to 800K; 7.2% at 400-700K against 7.6% for all prompts in the last 20 days. | [M49] [M82] [M113] |
| What keeps the person's small asks better? | At three real relaunch points (720-742K), blind: full context 57/60, handoff brief plus the person's words 55/60 with 0 confidently wrong, compaction 42/60 with 1 confidently wrong (it named a rejected option as chosen), the brief alone 43/60. | [M64] |
| Did chats really forget asks after an event? | 0 real losses among 19 «я же просил / забыл / опять» hits after compactions and handoffs over all history; 2 unclear. Silent loss is not counted by this. | [M113] |
| How often would a 400K default fire? | About 84-113 times in 20 days, against 29 handoffs and 7 compactions under the 700K scheme; 29% of the person's prompts were typed at 400-700K and would all land in a compacted chat. | [M113] |
| Does a compaction lose the history for later analysis? | No. Every line before the compaction stays in the session's `.jsonl`; the history skill finds it. What is lost is what the model keeps in mind. | [M113] |
| Why 500K and not 700K? | Quota: each turn re-reads the whole context from cache, so a turn at 700K reads 1.4 times a turn at 500K. Quality gave no reason either way. The cost is more handoffs: in the last 20 days 82 chats got owner prompts at 400-700K. | [M113] |

Claude Code 2.1.333 also stopped re-attaching uploaded files and saved tool results after a compaction, so a
compaction now drops more than it did when [M64] was measured.

## Not measured yet

- Silent loss of small asks at 400-500K: no chat on this machine was compacted there, and the blind recall test of
  [M64] ran at 720-742K. Re-run it on 2-3 real chats at about 450K when the weekly quota allows.
- What the earlier mark does. Recount on 2026-12-23: handoffs per day, strict corrections in the continuation chats'
  prompts 2-11 against M113's 8.9%, the person's «я же просил» after a handoff, and cache reads above 500K. If
  corrections after handoffs rise, move the mark back (`MAKARASTY_HANDOFF_AT=700000` or a release).
