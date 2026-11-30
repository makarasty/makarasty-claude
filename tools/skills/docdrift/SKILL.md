---
description: "Checks a repo's docs against its code and reports where they disagree: wrong numbers and limits, modes that do not exist, 'nobody reads X' claims, each with both lines quoted. check docs drift, are the docs true / проверь доки на расхождения, сверь документацию с кодом. Not fixing docs (ask after), not bugs in a diff (review)."
argument-hint: [folder or doc files, default the whole repo]
---

Docs go stale one true sentence at a time, and no test reads a sentence like "three rounds at most" or
"no script reads this field". This skill reads those sentences against the code and reports the ones
that are now false. Run it about once per release, not per commit: it costs a few hundred thousand
subagent tokens and several minutes. It changes nothing unless the person asks afterwards.

## 1. Scope and groups

`$ARGUMENTS`, else every doc the repo ships: README, the project instructions file, `docs/`, command and
skill texts, and the header comments that tell a reader how a part behaves. Note `git rev-parse --short
HEAD` now; the report is tied to it, because other chats commit while this runs.

Size the run before it starts: two docs and the code they name cost about $1.20 in readers; the whole repo in four groups
spent a $4 cap without a report. With no argument, start with the docs most likely stale (README, the protocol and
command texts) and say which ones were left for a later run. Split the docs into 2 to 5 groups, each a set of documents that describe the same part of the code (for
example: the top-level README and instructions; one subsystem's docs and the code it names; skills and
hooks). A group's code is what its documents name: a path, a command, a flag, a constant.

## 2. One fresh reader per group

One subagent per group, in parallel, `subagent_type: Explore`, `model: "sonnet"`, `effort: "high"`. Each
sees only its group's documents and the code they describe, never the other groups' findings, so a
claim is read as a stranger reads it. Brief:

- From each document take the checkable claims: names, flags, commands, counts, limits, defaults, order
  of steps, "always", "never", "only", "nobody reads", "at most".
- Find the code that decides each, read it, and list only the claims the code contradicts, plus behaviour
  the code has that a document says the opposite of. A document that merely omits something is not a drift.
- Each item quotes both sides: `doc path:line "<the sentence>"` and `code path:line "<the line>"`, and says in
  one sentence how a reader acting on the doc goes wrong. An item without both quotes is dropped.
- Read-only, no commands that run the project's whole suite or typecheck. Stop at 25 items and return what is
  found: a reader that runs out of budget returns nothing.

## 3. Check and sort

Re-open both lines of every item yourself: a reader that sees only one group reads a sentence wider than
it is written and misnumbers lines. A claim the quoted code does not contradict is refuted; one needing a
run to settle is `unclear`, with the run named.

Then sort by what a reader does wrong, most harmful first:

1. wrong numbers and limits (counts, caps, timeouts, sizes);
2. behaviour or a mode that does not exist, or a protection the code does not give;
3. "nobody reads X", "only Y does Z" claims the code contradicts;
4. a procedure that no longer works as written;
5. wording and stale comments.

Sizes of files, autocomplete hints and one-word comment slips go in one closing line, not as items.

## 4. Report

First line: `docdrift at <short hash>, <n> confirmed, <m> refuted, <k> unclear`. Then one line per confirmed
item, in the order above:

`<doc path:line> says "<...>"; <code path:line> shows "<...>". Reader goes wrong: <...>.`

Then the unclear ones with the run that settles each, and what no group covered. Where the code looks wrong
rather than the doc (the doc states the intended rule), say so on that item and leave the choice to the person.

Edit nothing. When the person asks for fixes, change the doc side, re-run the check on the changed
files only, and name the HEAD hash the new state is tied to.

## Done when

Every item quotes both lines and was re-opened by you, the report names the commit it describes, and
nothing was edited unasked.
