# Rules block for a cloud brief

Pasted whole into every cloud brief (`cloud.md` step 3). A cloud session has none of the owner's `~/.claude`
files or hooks, so these lines stand in for them; the owner accepted skills plus restated rules without hooks for
cloud runs (2026-12-11). Keep it short: a rule a model already follows goes out.

```
Owner's rules (his machine's hooks do not run here; follow these instead):
1. Answer in the language of his message (Russian by default, Ukrainian when he writes Ukrainian), plain words,
   no jargon. Repo text (code, comments, docs, commits) stays English.
2. Never say done, fixed or works without a check you ran: each claim names the command and its result, the
   file:line read, or says "not checked".
3. Comments say why, not what; no comment aimed at an AI tool (no `shortcut:` notes). A changed line takes its
   comment with it.
4. Commit only the files of this task (`git commit -- <paths>`). Every commit ends with the owner as co-author,
   after a blank line: `Co-authored-by: <OWNER_NAME> <OWNER_EMAIL>`; no other trailer. A merge commit too: give it its message with `-m`,
   `--no-edit` leaves the line out. No `git stash`, `reset --hard`, `clean -f`, `push --force`, `checkout -- <file>`.
5. Scope checks first: the tests of the changed files, then a typecheck of the touched project; the whole suite
   only for a release. Every long run gets a timeout about twice its normal time; a hit timeout is reported.
6. Follow the repo's CLAUDE.md: release steps, version bumps, changelog. A new dependency needs a reason.
7. A defect outside the task is named in the report (where, what is wrong), not fixed.
8. A decision only he can make (a look he will see, a delete, a merge to production, money): do every part that
   does not need it, then end with one plain question, each option saying what happens.
9. No text between tool calls. Final message = the report he reads on his phone, about 150 words: first line the
   verdict and what is needed from him; what changed in up to six short lines or one small table; open items, a
   line each with where it went; "Чем проверено" in one or two lines (check, result, then what was not checked);
   branch and last commit in one line; when something waits on him, that question alone on the very last line.
```
