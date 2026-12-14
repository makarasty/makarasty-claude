# Kaguya

Kaguya is one strict second opinion: advice on any decision (from breakfast to a purchase to a rewrite) and a check of a
chat's «done» report. Chats agree, soften, pick the cautious option and report «done» without the check (owner,
2026-12-09); she is useful only where she differs: independent of the worker, bound to evidence, obliged to decide.

## Where she lives

- `tools/agents/kaguya.md`: her method and answer shape (frame, stakes set the depth, evidence she looks up, one pick,
  the strongest fact against it, unknowns with their cheapest check; time in agent time). Opus, read-only: Read, Grep,
  Glob, WebSearch, WebFetch and read-only Bash; his Obsidian vault and the web.
- `tools/skills/kaguya/SKILL.md`: what a chat does when he asks for her.
- `tools/hooks/kaguya.ts` with `kaguya-trigger.mts` (which turn ends count as a hand-over) and `kaguya-dossier.mts` (the
  masked dossier of a turn, built from the chat's own records): when she is asked and what the chat is told. No model
  reads anything inside the hook.

## How she runs

- **Advice** («спроси кагую …», «кагуя, как думаешь …», `/kaguya <question>`): the chat starts her own session «Kaguya: …»
  (desktop app; no status mark, so he sees it needs no visit) or spawns the agent `makarasty-tools:kaguya` (CLI). Her chat
  stays linked to the asking chat (`wake_when_done`), which is woken when she ends, shows her whole answer and says
  «Согласен» or «Не согласен: <fact>»; one objection goes back to her, her reply comes back, and he sees both positions
  and where they differ. One round, not a debate to consensus (owner's pick, 2026-12-14): agreeing chats are why she
  exists.
- **Check by hand** («кагуя, проверь», `/kaguya check`): the hook writes a dossier of the last finished turn; the chat
  spawns her agent on it, shows her answer, then per demand says done (with the check) or disputed (with the fact).
- **Automatic check: off by default.** It runs only with «кагуя вкл» in a chat (kept in her ledger, «кагуя выкл» turns it
  off) or `MAKARASTY_KAGUYA=live` (class A: a push, a publication, text that leaves the machine). Then the end of a
  hand-over is refused once per message of his, with the dossier path. `MAKARASTY_KAGUYA=off` turns everything off.
- The ledger is `<config dir>/makarasty/kaguya/` (`MAKARASTY_KAGUYA_DIR` moves it).

## Why this design

Until 2026-12-11 an Opus judge read the dossier inside the hook, with a headless web researcher, and the plugin submitted
her answer into the chat. He saw it drawn on his own side («она отвечает от моего имени») and could not see her reason. In
a blind test her agent beat that pipeline in 77-88 % of pairs and a plain Opus in 71-83 % [M119]; he chose advice in her
own chat and checks as her agent.

## Where she stands

- Advice: his blind picks 8 for her, 2 for a plain Opus [M121]; false facts 2.4-2.7 % against a 1 % bar, none that
  changes a pick [M120].
- Report checks: false send-backs 5.6-14 % against a 2 % bar on held-out turns, in-hook judge [M118], and 4.3-12.1 % for
  her agent [M128]; he called 13 of 30 of her demands needless [M121]. This is why the automatic check stays off.
- **2026-12-11, tuning stopped** (his pick «Стоп + правило», [M122]): «мы потратили много на то, чтобы заставить её
  работать, но она так и не работает». She stays on demand as she is. A next round runs only on turns no tuning has seen,
  with its pass bar and a limit of 2 rounds written before it starts, and ends in a report to him; the same rule holds
  for every tuning loop (session text `habits`, docs/COMPLAINTS.md T21). Held-out run 3 (her agent on 146 turns) finished on 2026-12-14 and
  failed the bar in every class [M128]; no tuning followed.

## History

The in-hook design, the full test protocol and the registered held-out runs 1-3 are in this file before the rewrite:
`git show c0c6a750:docs/KAGUYA.md`. The replay and trigger-measurement scripts and the in-hook judge and consult prompts
they used (`tools/hooks/kaguya-replay.mts`, `kaguya-measure.mts`, `kaguya-cli.mts`, `kaguya/prompt.md`,
`kaguya/consult.md`, `kaguya/regression.jsonl`) were removed with it; they are at the same commit.
