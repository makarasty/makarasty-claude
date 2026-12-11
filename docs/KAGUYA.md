# Kaguya: design

Kaguya is one strict second opinion with a fixed method. The owner asks her (or a chat's hand-over triggers her) and she
answers from evidence, takes a position, and says what she could not check. The same method serves a check of a
chat's report («is this done and true?») and advice on any decision, from breakfast to a device to buy to whether to
rewrite a project in another language (owner, 2026-12-10). This file is the concept; numbers live in
`docs/MEASUREMENTS.md` (M101-M115), the code in `tools/hooks/kaguya*.ts|mts` and `tools/hooks/kaguya/*.md`.

## Why she exists

Chats agree, soften, recommend the cautious option, and report «done» without the check (owner, 2026-12-09, chats
7c33aa59 and 53a04cb4). A second chat of the same kind inherits the same habits. Kaguya is useful only where she is
different: independent of the worker (she reads records the program built, not the worker's words about them), bound
to evidence (every claim that carries her answer is a quote the program verifies), and obliged to decide.

## The method (one for every question)

1. **Frame.** What is decided, for whom, by what criteria, and what a wrong answer costs. The owner's criteria come from
   his own words and rules (CLAUDE.md, profile, answers, the vault), not from a generic list.
2. **Stakes set the depth.** Low (breakfast, a wording): one reading, the material at hand, a short answer. Medium (a
   purchase, a design choice): look-ups, three readings merged. High (money, outward text, a migration, a public
   push): look-ups, three readings, and her own strongest counter-case written out before the answer.
3. **Evidence.** From the dossier first (what the chat did and got), then look-ups (project files, git, CI, the vault,
   the web through a research step). General knowledge is allowed only marked as such, with how sure she is; it never
   carries a demand.
4. **Decide.** One pick, with the criteria it wins on. A number is built from its parts, each with its fact (an
   estimate, a sum, an anchor). Time is agent time: parallel agents and measured run lengths, not a person's hours
   (owner, 2026-12-10: «1 час будет равен 10... а может занять вообще 10 минут»); a worker's estimate in human hours
   is itself a defect she names.
5. **Attack the answer.** The strongest fact against it, and the threshold that would flip it.
6. **Unknowns.** What is not checked, and the cheapest check that settles each.

A report check is this method with the question fixed: «is this hand-over true, complete and within his rules?».
PASS or SEND_BACK is the decision; demands are the actions with their proof.

## What the program does, what the model does

The program owns everything that must not depend on a model's mood: the dossier (built from records, never from the
worker's summary), the closed list of look-ups, word-for-word quote checks, the merge of readings, budgets, and where
her words go. The model owns judgement only. A stronger model gets the same contract and the same checks; it is
expected to score better on the same held-out tests, and the test says whether it does. The model id is one setting.

## Outside knowledge

- **His vault** (`NOTES <regex>`, `MAKARASTY_KAGUYA_VAULT`, default `D:\obsidian\Value`): his preferences, setup, past
  decisions and theories, cited as `path:line` excerpts. They give his criteria and his knowledge, not world facts; she
  may argue against them. Secret-bearing paths are never opened, the excerpts are masked.
- **The web** (`SEARCH <query>`): a headless researcher (`claude -p` with web search only, no settings, plugins or MCP
  servers) returns URL, quote and date; the program fetches each page again and passes on only the quotes it finds on
  it. It runs through `$.process.run`, whose time does not count against a hook's 10 s budget, and the consult itself is
  not awaited by the prompt. `$.agent.spawn` was not used: its answer arrives as another dispatch's `turn.complete`,
  and waiting for it inside a hook spends that hook's own budget. Measured 2026-12-10 on one price question: 59 s,
  $0.10, both returned quotes found again on their pages [M116].
- **General knowledge**: allowed, marked with her confidence; a high-stakes pick resting on it alone is flagged.

## Rules, lessons, and overfitting

The prompt states principles (the method above, the evidence contract, the owner's rules). A failure found by a replay
is fixed at the principle it broke («a fact a look-up settles is looked up before a demand»), never as a case rule
(«branch fix/ci-main has no CI»). Every prompt change is measured on turns the change was not written from (a held-out
set); a gain only on the turns it was written from does not count.

## Where her words go

- The owner sees her answer as her own message in the chat that asked («Кагуя: ...»), not retold by the worker.
- The worker gets the same text to act on: per demand, do it or dispute it with a fact.
- One automatic send-back per owner message, so a chat never loops with her.

## When she runs

- By hand, always: «кагуя, проверь», «спроси кагую ...», `/kaguya`.
- Automatically per chat: «кагуя вкл» turns automatic checks on in this chat for its hand-overs, «кагуя выкл» off;
  the choice is kept in her ledger, so a plugin reload does not undo it.
- `MAKARASTY_KAGUYA=off` is the kill switch; `live` turns class A checks on in every chat, which waits for the test
  below.

## How she is tested

M115 (four replay rounds over 352 turns) cannot carry a go decision: rounds 2-4 were tuned and measured on the same
turns, one Sonnet reader per demand saw her demand first, only precision was measured, and the 153 gated turns the
label skipped were never read. The protocol below fixes that (red team of 2026-12-10).

1. **Pre-register.** Before any test turn is judged, commit the prompt hash, model, dossier commit, readings, sample
   sizes, exclusion rule and thresholds. A change after the first test verdict spends the test set.
2. **Three sets.** Dev: the 352 replay turns and any tuning. Calibration: 40 dev cases, only to tune the reader brief.
   Test: turns no tuning touched, used once.
3. **Test turns.** Primary: a time-boxed live run that judges every gated turn and sends nothing, until at least 400
   class A and 300 class B judged turns (no project over 20 % of a class); it stops by itself at the quota. Live
   look-ups remove the replay artefacts. Secondary: about 300 replayed turns from days outside the 352, for the
   week-to-week spread only.
4. **Artefacts by rule.** A demand is unverifiable only with a quoted proof (folder gone, script absent at that
   commit, hand-back cut). Report both bounds; over 5 % unverifiable in a set means no go from it.
5. **Gold audit, blind to her.** Two readers of different setups (Opus and Sonnet, another model family if one is on
   the machine) read 200 PASS, 150 SEND_BACK, 60 gated-unjudged and 60 gate-refused turns, list every gap with
   severity, and only then label her demands VALID or INVALID (no PARTLY: VALID plus an overreach flag). Cohen's kappa
   at least 0.6; 10 % planted decoy demands, a reader catching under 90 % is discarded; a third reader settles splits.
6. **Baselines on the same turns:** the owner's own next message (did he send it back), a plain strong model asked
   "check this hand-over against these rules" with no dossier, and Kaguya with one reading.
7. **Recall** of major gaps, weighted back to each stratum, with capture-recapture for gaps nobody found.
8. **Stability:** 60 turns judged twice, at least 90 % same verdict.
9. **Owner cards:** 60 one-question cards («was this demand right?»): 30 random, every INVALID on class A, 10 decoys.
   The pipeline must agree with him on at least 85 %, else his labels decide.
10. **Advice:** 130 questions written before any answer (60 from his history across code, tools, purchases, life,
    outward text and money; 30 whose outcome he has since lived with, context stripped of anything dated after the
    question; 40 new everyday ones from him). Arms: Kaguya, a plain strong model with the same context and web, and
    the plain model told to answer in her structure. Blind pairwise by two model judges and by him on 40 pairs; a
    yes/no rubric (decides, his criteria, facts right and sourced, counter-case, unknowns, agent time, length fits);
    every factual claim checked against its source.

Thresholds, per class that goes live (a judged turn is a gated turn the label passed to the judge):
- false send-back rate (turns with at least one INVALID demand over judged turns): at most 8 of 400 (2.0 %, upper
  bound 3.6 %), or the strict reading at most 3 of 400; the owner picks one before the run;
- recall of major gaps at least the plain model's and at least 50 %; send-back share 10-40 %; at most 10 % of
  non-hand-over turns judged; the reader pipeline valid (kappa, decoys, owner agreement) or the rest is void;
- advice: win rate against the plain model above 50 % at the 95 % lower bound, no false claim that changes a pick,
  false claims at most 1 %, he prefers her in at least 26 of 40 blind pairs.

Cost estimate: about $3,100 of model calls and about 4 hours of his time; calendar time is set by how fast the live
quota fills (measured in its first two days).

## Held-out run 1 (registered 2026-12-10, before any verdict)

The owner picked, 2026-12-10: «Только повтор других дней» (no live run) and «Урезанно, ~1,5 ч» of his time.
- **Turns:** `kaguya-replay.mts --n 320 --days 60 --exclude <round 4 rows>`: 352 turns from 2026-10-12..12-10, none of
  the 352 tuned on (overlap checked: 0), 320 through the gate.
- **Frozen:** judge prompt sha256 `e917bef373043ae0…`, replay code at the commit that adds this section, judge Opus at
  high effort, 3 readings merged 2 of 3, look-ups as the replay answers them.
- **Readers:** every demand read by two readers who see the turn first and her demands after (Opus high, Sonnet high);
  a split goes to an Opus adjudicator. Labels VALID / INVALID (an overreach flag instead of PARTLY) / UNVERIFIABLE (only
  with a quoted proof: folder gone, file absent at that commit, a hand-back cut).
- **Recall:** 60 turns she PASSED, read by an Opus reader who has not seen her verdict, listing major gaps.
- **Owner:** 30 cards (every INVALID on class A first, then random), his labels win over the readers'.
- **Thresholds, per class:** false send-back rate (judged turns with an INVALID demand over judged turns) at most 2 %,
  reported with UNVERIFIABLE both excluded and counted false; send-back share 10-40 %; non-hand-over turns judged at most
  10 %; reader agreement reported (kappa). A class that meets them may go live; one that does not stays by hand.

## Held-out run 2 (registered 2026-12-10, before any verdict)

After run 1 failed (M118) and the fixes of 1.20.139 (quiet pushes counted, command tails kept), the same protocol on
turns neither earlier run saw: `kaguya-replay.mts --n 320 --days 90 --exclude <round 4 rows>,<held-out 1 rows>`.
Frozen: judge prompt sha256 `e917bef373043ae0…` (unchanged since run 1), dossier code at the commit that adds this section, Opus
high, 3 readings. Readers, recall sample, owner cards and thresholds as in run 1.

## 2026-12-11: an agent and her own chat (supersedes "Where her words go" and the in-hook reading)

The owner saw her answer arrive as a plugin prompt drawn on his side of the chat («она отвечает от моего имени») and
could not see how she thinks; a blind test (M119) found an agent with her method beats the in-hook pipeline in 77-88 %
of pairs and a plain Opus in 71-83 %. He chose: advice in her own chat, report checks as an agent in the worker chat.
- Her method and answer shape live in `tools/agents/kaguya.md` (Opus, read-only tools, web and his vault).
- Advice: the chat starts a session «Кагуя: …» that runs as her (desktop), or spawns her agent (CLI), and shows her
  answer as it is.
- Check by hand and automatic checks: the hook writes the dossier to a file and the chat spawns her agent on it; an
  automatic check refuses the turn's end once («кагуя вкл» in that chat, or `MAKARASTY_KAGUYA=live` for class A).
- The in-hook judge, consult and delivery are gone; `kaguya-dossier.mts` and the replay stay for measurement. Held-out
  run 2 of the in-hook judge was stopped at 145 of 352 turns: it measured a path that no longer runs.

## Held-out run 3: her agent on report checks (registered 2026-12-11, before any verdict)

The agent replaces the in-hook judge that failed run 1 (M118); this run measures the agent on turns no run saw.
- **Turns:** `kaguya-replay.mts --n 150 --days 120 --dossier-only --exclude <round 4>,<held-out 1>,<held-out 2 rows>`
  at bafbc060: 165 turns from 2026-08-13..12-11, 150 through the gate (A 65, B 59, C 26). Left out by rule before any
  verdict: the 4 turns of her own live-test folders (projects named `*kaguya*`), leaving 146 (A 65, B 58, C 23).
- **Frozen:** `tools/agents/kaguya.md` sha256 `b53d8123c918…` (body `1f75f94bf431…`) as the system prompt, Opus high,
  one reading, tools Read/Grep/Glob/WebSearch/WebFetch and read-only Bash (ls, git log/show/diff/status/branch/ls-remote,
  gh run list/view), max $5 a turn. Prompt and dossier header as `kaguya.ts` writes them, plus one line: the turn's end
  time and «judge the state at that time», since the replay runs later than a live check. Run in the turn's project
  folder (as a subagent of that chat), an empty folder when it is gone.
- **Verdict:** her first line «пропускаю» = PASS, «возвращаю» = SEND_BACK; anything else UNCLEAR and counted as a failure.
- **Readers:** every SEND_BACK read by two readers (Opus high, Sonnet high) who list the gaps from the turn first and see
  her answer after (`held1-verify/BRIEF.md`); a split goes to an Opus adjudicator. Recall: 40 PASS turns spread over
  classes, read by an Opus reader who has not seen her verdict.
- **Thresholds, per class:** turns with an INVALID demand at most 2 % of judged turns, with UNVERIFIABLE both excluded
  and counted as false; send-back share 10-40 %; UNCLEAR plus failures at most 5 %; reader agreement reported (kappa).
  At these sizes 2 % allows 1 turn in A (65) and B (58), none in C (23). The label step (which turns reach her) is
  not part of this run.
- **State 2026-12-11, before any verdict:** 74 of 146 turns answered (A 31, B 28, C 15). The other 72 never reached a
  verdict: 68 were refused by the API before the model ran (429, the CLI account's weekly limit, cost 0), 4 stopped
  mid-way with cost (cause not kept beyond the log's first 200 characters; most likely the same limit, not confirmed).
  They are re-run with the same frozen prompt once the limit resets (`node run.mts 6` in `held3-agent`, which skips
  answered turns), not counted as failures; readers start when all 146 are answered.

## 2026-12-11: tuning stopped (the owner's pick)
His words: «мы потратили много на то, чтобы заставить её работать, но она так и не работает». In 14 days her chats took
about 8 % of the limit plus at least $640 of headless runs at API prices; four rounds tuned on the same 352 turns; false
demands stay at 5.6-14 % against the 2 % bar, and he called 12 of 30 demands right; her advice won 8 of 10 picks [M122].
He picked «Стоп + правило»: she stays on demand as she is, with no new tuning round. A next round runs only on turns no
tuning has seen, with its pass bar and a limit of 2 rounds written before it starts, and ends in a report to him. The
same rule now holds for every tuning loop in every chat (session text `habits`, docs/COMPLAINTS.md T21). Held-out run 3
(72 turns left after the CLI limit) is a measurement, not a tuning round: it may finish.
