---
description: "Checks a repo's docs against its code and reports where they disagree: wrong numbers and limits, modes that do not exist, 'nobody reads X' claims, each with both lines quoted. check docs drift, are the docs true / проверь доки на расхождения, сверь документацию с кодом. Not fixing docs (ask after), not bugs in a diff (review)."
argument-hint: [folder or doc files, default the whole repo]
allowed-tools: Bash(git rev-parse:*), Bash(git check-ignore:*), Read, Grep, Glob, Agent, Write
disallowed-tools: Edit, MultiEdit, NotebookEdit
---

Docs go stale one true sentence at a time, and no test reads a sentence like "three rounds at most" or
"no script reads this field". This skill reads those sentences against the code and reports the ones
that are now false. Run it about once per release, not per commit: it costs a few hundred thousand
subagent tokens and several minutes. It changes nothing unless the person asks afterwards.

## 1. Scope, groups, report file

`$ARGUMENTS`, else every doc the repo ships: README, the project instructions file, `docs/`, command and
skill texts, and the header comments that tell a reader how a part behaves. Note `git rev-parse --short
HEAD` now; the report is tied to it, because other chats commit while this runs.

Open the report file first: `docdrift-<hash>.md` in the chat's scratchpad folder when the session names one, else in a
folder that exists and that `git check-ignore` confirms is ignored (for example `.fleet/`); never an untracked file in
the checkout. With neither, keep the report in chat only. Put the hash and the scope in its first lines and name its
path in your first chat line. A run that is cut off, by a budget or by the person, still leaves everything read so far.
The skill edits no doc (`disallowed-tools` above), and its one Write is this file.

Size the run before it starts, and say it in one line before any reader is spawned: the planned groups and the cost
estimate. Measured on this repo: one group of one doc $0.27, two docs $1.20, four groups $1.71; an earlier whole-repo
run without the reader cap spent $4. At most 5 groups per run, each a few documents (about 100 KB) that describe the same part
of the code. With no argument, take the docs most likely stale first (README, the protocol and command texts)
and name in the report which were left for a later run.

## 2. One fresh reader per group

One `makarasty-tools:doc-reader` agent per group, in parallel, `model: "sonnet"`, `effort: "medium"`: it has
only Read, Grep and Glob and no CLAUDE.md files, so each costs the documents and code and nothing else. Its prompt
carries only that group's document paths; it sees no other group's findings, so a claim is read as a stranger
reads it. Its own text holds the method and the 25-item cap.

As each reader returns, append its items to the report file at once, as raw lines under the group's name, before
waiting for the next. That is the partial report.

## 3. Check and sort

Re-open both lines of every item yourself: a reader that sees only one group reads a sentence wider than it is
written and misnumbers lines. A claim the quoted code does not contradict is refuted; one needing a run to
settle is `unclear`, with the run named.

Then rewrite the report file ranked by what a reader does wrong, most harmful first:

1. wrong numbers and limits (counts, caps, timeouts, sizes);
2. behaviour or a mode that does not exist, or a protection the code does not give;
3. "nobody reads X", "only Y does Z" claims the code contradicts;
4. a procedure that no longer works as written;
5. wording and stale comments.

Sizes of files, autocomplete hints and one-word comment slips go in one closing line, not as items.

## 4. Report

Your last message repeats the file's ranked part in chat: writing the file alone leaves the person with a path and no answer. First line: `docdrift at <short hash>, <n> confirmed, <m> refuted, <k>
unclear`. Then one line per confirmed item, in the order above:

`<doc path:line> says "<...>"; <code path:line> shows "<...>". Reader goes wrong: <...>.`

Then the unclear ones with the run that settles each, and what no group covered. Where the code looks wrong
rather than the doc (the doc states the intended rule), say so on that item and leave the choice to the person.

Edit no doc. When the person asks for fixes, change the doc side, re-run the check on the changed files only,
and name the HEAD hash the new state is tied to.

## Done when

The report file exists with every item read so far, each item quotes both lines and was re-opened by you, the
reply names the commit it describes, and no doc was edited unasked.
