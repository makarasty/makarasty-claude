# The merge train: finished cloud work to the main branch in about 20 minutes

Read from `cloud.md` when several cloud chats finish work for one branch, or when one waits for a long full test run. Before it (2026-12-29)
ready code took 92-103 minutes to reach the branch; two trains took 16 and 17 from the joined commit to the last green check [M146].
The time had gone to waiting: for the slowest branch of a batch, for a session that joined by hand, and for runs one after another.

## How it goes

1. **Builders say `CODE READY <full sha>` early**: in the State section of their report, as soon as the code, the tests of the touched files
   and the typecheck pass. The brief says so, and says the full suite, wide test folders and other checks are the train's. A builder that
   ran them itself took 27 minutes for three small fixes; one told not to took 5.
2. **Join what is ready now**, never wait for the rest: `git merge-tree --write-tree <base> <tip>`, then `git commit-tree` with both parents, once
   per branch. No checkout, so no other chat's files are touched. It prints a tree even for a conflict: go on only at exit 0. A conflict goes to a cloud
   chat that joins those branches and says CODE READY. Rebuild generated files that both sides changed.
3. **Push the joined commit** as `check/<name>`, then `node train.mts bodies <config> <sha> <branch> <joined branch>...` and start every
   printed `body` with RemoteTrigger `create`, all at once. About ten start in a minute; on 429 wait 20 s and send that one again.
4. **Wait with `node train.mts wait <config> <sha>`** in the background: it ends at the first red or when all is green, so nobody polls.
5. **Green: push the branch forward** (fast-forward only) and move the cards. **Red: fix it as a new commit and a new train.** Do not hold the
   good branches for the bad one: start a train without it.

## What never gives way to speed

- Every verdict names the exact commit. Green for its predecessor proves nothing, and a missing result is a wait, never a pass.
- The reviewer's APPROVED is needed on every train, with no time limit that turns silence into a yes: on 2026-12-29 it found two lists that lost a
  person's filters while every test was green.
- The checks session is needed: nobody else typechecks the joined tree.
- Trains enter the branch in the order they were cut. At most two overlap, and the second is cut on top of the first.
- A finding about rights, money, signatures or patients is fixed before the push, never after it.
- A check that is already red on the main branch hides new faults: fix it first, in a chat of its own.

## Config

`~/.claude/makarasty/trains/<project>.json`: `repo`, `url`, `main`, `environment` (cloud environment id), `coAuthor`, `judge` and `runner` (model
ids: a strong one reviews, a cheap one only starts commands), `install`, `checks` (commands), `runs` (`name`, `parts`, `command` with
`{k}` and `{n}`; each publishes its own result), `result` (a command that prints `{ "<run name>": { "result": "green" } }` for `{sha}`),
`minutes`. LifeLines has one. A project whose tests take under ten minutes in one session needs no train: one chat runs them.
