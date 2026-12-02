---
description: "Whole end of a task in one: review the change in rounds, red team it, fix, run tests, commit as you, push. finish this, wrap it up / финализируй, доведи до идеала и запушь. Only when review is asked: a bare push or fix-and-push is ship."
argument-hint: [--no-push] [--no-redteam] [--score]
---

The person ends almost every task with the same sentence: review in a loop, red team, fix everything,
commit as me, push only mine. Each step is its own skill; this runs them in order and stops where one
cannot go on. Keep the steps below as a task list, and run each skill with the Skill tool
(`skill: makarasty-tools:review`, `args: --loop`), so the list survives a long nested step.

First write down the files this chat changed; every step works on that list and nothing else, since other
chats may have uncommitted work in the same checkout.

1. **Review**: `makarasty-tools:review` with `--loop`, on the list; with `--score` (or "до 10/10", "до 9+"
   in the request), `--score` instead, and its last score goes into the report. Its section 10 (gate,
   ledger, redesign, stop) governs every round, also when this chat writes its own reviewer briefs.
2. **Red team**: `makarasty-tools:redteam` with `--fix`, on the list, unless `--no-redteam` or the change
   is only a typo, a comment, a README line or a version bump. A changed skill or hook is a prompt for a
   model and gets the red team. When the red team changed files, run `makarasty-tools:review` once more,
   without `--loop`, on those files.
3. **Tests**: the test files that cover the changed files, never the whole suite, once, after checking no
   other test or typecheck is live on the machine, with a hard timeout of about twice their normal time.
   No covering test (a skill, a doc): say so and run nothing. A failure re-enters step 1 for the failing
   files only, once; a second failure stops here and is reported. Nothing is committed after a failing test.
4. **Ship**: `makarasty-tools:ship` with `mine` commits only the listed files under the person's name.
   Before it pushes, `git log --oneline @{u}..HEAD`: commits this run did not make would be pushed too, so
   name them and ask once. Invoking finish is not the person's word to push (the push guard reads only what
   they typed): ship pushes a work branch by name, and asks once for the default branch unless the request said "push".
   After the push ship waits for every CI run of that commit and reports each result (its step 4: "CI not checked: <reason>"
   or "no CI run appeared for this commit", never "green"; a red run is fixed in this task, three rounds at most). A protected-branch rejection is reported with ship's pull-request offer, never retried.
   With `--no-push` or "без пуша", `makarasty-tools:commit` instead. Also `commit` instead, and report it
   as open, when a confirmed `bug` is still open after step 1's last round or the red team's re-review: nothing
   is pushed with a known bug, on any path, `--no-redteam` included.

Steps 2 and 4 run once per finish. The questions and medium risks that review or the red team leave go into the report; they do not stop the run. A step that stops (a finding that needs a decision, a rejected push)
is asked or reported right there; the steps after it do not run on a half-finished change.

## Report

A change to UI files with a pane at hand gets a `/makarasty-tools:proof` report of before and after, linked here.
In the person's language: a verdict line first (done, or what stopped it). Then a small table, step | result:
review rounds and what they fixed, red-team findings kept and fixed, the test command and its result, the commit hash
and where it was pushed, the CI run's result. Then one line on what was not run.
Before it, walk the task's own goal and every item of its plan, not only these steps: each is done, with
its check, or named open with why and its next step; none is left as a footnote.

## Done when

Every step ran or the report says which stopped and why, nothing outside the list was edited or
committed, and nothing was committed after a failing test.
