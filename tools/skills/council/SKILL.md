---
description: "Opus, Sonnet and Astra (GPT) judge one plan, decision, screen or work alone, then one verdict. Only when asked. council, all the models / консилиум, собери консилиум, пусть все модели посмотрят. Not one opinion (kaguya, codex), attacks (redteam), diff bugs (review)."
argument-hint: [what to judge: nothing for the latest work | a plan, file, screen or question] [--fix]
---

Models of different makers miss different things, and a model that has read another's answer drifts towards it. So
the seats answer the same question alone, and the differences between them are the result.

## 1. The question

`$ARGUMENTS`, or what this chat produced last. Write it as one question whose answer changes what happens next ("build A or
B", "is this ready to ship, and if not, what stops it"). Fix what you already know is wrong and run the narrow checks first:
a council on work with known faults spends its answers on them.

## 2. The seats

First `node "${CLAUDE_SKILL_DIR}/../codex/codex.mts" limits` (no model call): with Astra's window past its stop, say before
anything starts that her seat will be empty and when it frees, so the person can wait for it. Then three, started in one message, none told what the others or you think:

| Seat | How | Its side, beside the whole question |
|---|---|---|
| Opus | `Agent`, `subagent_type: Explore`, `model: "opus"`, `effort: "high"` | Does it hold against what is really there: it opens the code, the data, the docs |
| Sonnet | the same with `model: "sonnet"` | Is it the right thing: a simpler shape, the assumption it rests on, what is missing |
| Astra | `node "${CLAUDE_SKILL_DIR}/../codex/codex.mts" ask --from <brief> --effort high`, in the background; `--image` for a screen | What happens in use: the person in front of it, the odd case, half a year later |

Change a side when the target asks for it (a screen: first glance of a newcomer, the craft, the fit with the rest of the app).
The sides are where each starts, not a fence.

One brief for all, in a file: the question; the material; what the person has already decided, so nobody re-opens it; what makes
an answer wrong here; that the seats read only and run no command that changes anything, no test suite and no typecheck (other
chats share the machine). Astra has no tools, so her copy holds the code or text itself, and the data rules of
`makarasty-tools:codex` apply to it. Ask each for: the pick first, then at most five points, each with its evidence (file and
line, input, number, place on the screen), and what would change the pick. "Nothing stops it" is an answer.

A seat that does not answer (Astra's budget, an error) stays empty: go on with the others and say which seat was empty and
when it frees. Another Claude in her place is not a third opinion.

## 3. Weigh

Start checking points as they arrive; edit nothing until every seat has answered. Check each point at its source: it holds, it is
refuted (by what), or it stays open (what would settle it). Do not count votes: two Claude models share blind spots, and a
point only one seat saw that holds is what the council was called for.

**One more round, only for a disagreement that changes the decision** and that the sources do not settle: give each seat the
opposing argument without its author and ask whether it holds its pick, and why. Opus and Sonnet by `SendMessage`, Astra
by a new `ask` with both arguments. Then decide. No rounds for a score: repeated scoring did not converge [M83].

## 4. With `--fix`

Fix the points that hold, in this chat's files, at the root. All of one seat's fixes go back to it together, once: for Astra one
`ask`, since her window is small. A test or helper
whose only purpose is to please a seat is not added; when the change starts to outgrow the task, stop and say so.

## 5. Report

The decision in one line, naming an empty seat in that same line, then a table: seat, its pick, its strongest point. Then in prose: what they agreed on, where they split and why
you went the way you did, what only one of them saw, what was refuted. Last, which seat was empty and what stays unchecked.
Your own view differs from all three: say so, with the reason.

## Done when

Every seat answered or is named as empty, every point in the report was checked at its source, the split is shown and
not smoothed over, and there is one decision.
