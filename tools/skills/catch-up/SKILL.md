---
description: "Brings an old chat up to date: re-checks what it knows against the repo and other chats, says whether this chat is still needed, goes on with what is left. catch up, is this still relevant / кетчап, много что поменялось, это ещё актуально, этот чат ещё нужен? Not all chats (unfinished), old talks (history)."
argument-hint: [what changed, or which part to check]
---

The person comes back to a chat that stood still while other chats, accounts and people worked. What this chat remembers
is a snapshot: items it calls open may be done, dropped or in someone's hands, and the chat itself may have no job left.
Asked to catch up, a model retells that snapshot without looking. So look first [M148].

## 1. What this chat holds

```bash
H="${CLAUDE_SKILL_DIR}/../history/history.mts"
node "$H" session ${CLAUDE_SESSION_ID} --tail 6
node "$H" session ${CLAUDE_SESSION_ID} --tail 0 --chars 200 | grep ' user\]' | grep -v 'system-reminder\|<task-notif'
```

The first prints the last messages with their times; the last one before the gap is "then". The second prints the person's own
words over the whole chat: read every order and every "wait" or "stop" in it, since a summary drops them. From both list the
goal, each item still open or promised, each question that waits on the person, and what this chat left running or
uncommitted. `$ARGUMENTS`, when given, is a lead to follow first, not a limit.

## 2. What moved since then

Idle for under an hour: `git status`, new commits and the first command below with `--days 1` are enough. Otherwise run together:

- The other chats of the project, with what each did and which are live:
  `node "${CLAUDE_SKILL_DIR}/../unfinished/chats.mts" --cwd "<main checkout, not a worktree>" --self ${CLAUDE_SESSION_ID} --days <days since then, 7 at most>`.
  Its header says how many it left out or hid as settled: before calling an item open, search for it as below.
- Each open item, in every account, project and agent: `node "$H" search "<two or three words of the item>" --since <days>d`.
  A decision often lives only in a chat: the person may have dropped or changed an item there and nothing in the repository
  shows it. Open the hit with `session <id> --grep <word>`; this chat turns up too, skip it.
- The repository: `git fetch`, `git status --short`, then what landed: `git log --oneline "<branch>@{<then>}..<branch>" -- <the
  files of the open items>` on the branch where the work lands, which is not always the default one. `--since` alone misses
  older commits merged later. The PRs and cloud branches this chat opened, with their checks and reviews.
- What this chat waited for or left behind: background runs, servers, sessions it started, a deploy, a reply.

A check that failed (no access, no such script or repository, as in a cloud session) leaves its item unclear, never "none":
use what is reachable and name what was not checked.

## 3. Judge every item

Each open item gets one state, from a check made now:

| State | When |
|---|---|
| done | the thing itself is there and works: read the code, run its narrow test. A commit message or a chat's "done" is a claim |
| dropped or changed | the person said so later; the newest words win. Quote them with the chat |
| in someone's hands | a chat it was handed to, live or not, or a live chat or uncommitted edits that are not this chat's: leave those files alone |
| still open | nobody did it, the problem is still there on the main branch, and the goal still needs it. Does the plan fit the code as it is now? |
| unclear | say what is missing, never guess |

A question that waited on the person may be answered elsewhere or by the repository: then it is closed, not asked again.
Files read before the gap are old text: read again before editing.

## 4. Act, then say it

Work the person had already ordered and that is still open: go on with it in this turn. A "wait", and any step that needs
their yes, still stand and become the one question at the end. A plan that no longer fits is said before it is replaced.
Closing a PR or issue, pushing over others' work, archiving, and stopping anything wait for the person's yes; "catch up"
asks for a look and approves none of those. The exception is a process this chat started: stop it by its recorded id, never by port or name.

The final message fits one screen and is for someone who forgot this chat. It opens with the verdict:

- **Needed**: what is left and what was done about it now.
- **Partly**: another chat has the rest. Name it, and keep here only what it does not hold.
- **Not needed**: who did the work and the check that shows it, what of this chat still lies around (uncommitted files, a
  server, a branch). Never ask whether to archive it. Only clear evidence closes a chat; on a borderline call it is needed.

Then one sentence on what the chat is for, what changed since then (item, was, now, who), and what is left, each open
item on its own line with what it waits for; done items share a line when there are many. Nothing moved: say so first, with
what was looked at, then the open items the same way. Link a chat
only by an id a listing printed in full (`local_…`); otherwise give its title and account.
