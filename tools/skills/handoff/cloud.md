# Handoff to the cloud

Read from `SKILL.md` when the person asks to go on in the cloud: «хендофф в облако», «продолжи в облаке»,
«давай работать в облаке», «перенеси в облако», «запусти в облаке N задач», Ukrainian «продовж у хмарі»,
«давай працювати в хмарі», «перенеси в хмару», English "continue in the cloud", "hand off to the cloud".
The goal: he says the words and at most presses Start on one card; everything before that is this chat's job.

## What a cloud session is

A Claude Code session on an Anthropic VM (Ubuntu, about 4 vCPU, 16 GB RAM, 30 GB disk) that clones the
repository from GitHub; this computer may sleep while it works. It costs the same plan usage as a local chat
("cloud sessions share rate limits with all other Claude and Claude Code usage", parallel ones spend it
proportionately; no separate VM charge): https://code.claude.com/docs/en/claude-code-on-the-web. The three
LifeLines cloud sessions of 2026-12-11 stopped early when the weekly limit ran out. Say so when he expects free
hardware. What it gains is this machine's RAM and CPU and a run that outlives the app, not quota.

It sees only what is pushed: the branch that is on GitHub, the repo's `CLAUDE.md`, `.claude/skills|agents|commands`,
repo `.claude/settings.json` hooks and deny rules. It does not get `~/.claude` (his CLAUDE.md, profile, answers,
memory), user hooks, user-scope plugins (makarasty-tools among them, unless added to his claude.ai account at
claude.ai/customize/plugins), local MCP servers, the handoff dir, transcripts or ignored files:
https://code.claude.com/docs/en/cloud-environments#what-carries-over-from-your-setup. So the brief carries
everything, as text.

## 1. Push what the cloud must see

`git status --short`. Commit this chat's own files only (`git commit -- <paths>`), never another chat's, and push
the branch alone (`git -C <path> push origin <branch>`), then `git ls-remote origin <branch>` equals `git rev-parse HEAD`.
Another chat's uncommitted file stays behind: name it in the brief as not there. A file the work needs that is
git-ignored or only in the scratchpad: its text goes into the brief when short; otherwise say it is missing.
A repository with no GitHub remote cannot go to the cloud: say so in one line and offer the local handoff.

## 2. Pick the move

- **This chat's own task** («продолжи в облаке», «хендофф в облако»): `mcp__ccd_session__move_to_cloud` (the
  app's "Continue in cloud"). The app posts a summary of this conversation, so `summary` (at most 4000 characters)
  holds what a summary drops: the brief below, cut to fit, the person's words first. Pass `skip_push: true`
  after step 1's push: the app refuses a move while any file is uncommitted, and in a shared checkout other
  chats' files usually are. It archives this chat when the turn ends; one line with the link, then end the turn.
- **New work** («запусти в облаке …», several tasks, or a move the app refused): `mcp__ccd_session__start_session`
  with `target: "cloud"`, `context: "fresh"`, `prompt` = the brief, `background` = one paragraph in the person's
  language of why. The cloud starts from the repository's default branch (or this worktree's pushed branch): a
  brief for another branch says `git fetch origin <branch> && git switch <branch>` first. `repository`
  ("owner/name") only for a repository he named. `mcp__ccd_session__list_start_targets` first: its `cloud` part
  says whether a start can work (`available`, the environments, or why not: `no_github_remote`, `not_on_screen`,
  seen 2026-12-21 for a chat started by another chat, which then got no repository either; a card still went up).
- **Many tasks, or a chosen model**: RemoteTrigger `create` (the `schedule` skill's tool), one entry per task with `run_once_at` a few minutes ahead; the shape of
  the body is `body()` in `train.mts`. `clear_mcp_connections: true` beside `name`, or every connector of the account is attached, the writing ones too [M149].
  About 30 run at once on one account; the rest get "Too many tasks at once" and wait for a place, so a started entry is not yet a working one: read `list_runs`
  and `get_run_log`. More than that is split over accounts, each through a worker there (`../inbox/coordinate.md`, "Work on another account").

Who presses what: on a turn his own message started, `initiation: "user_asked"` starts it at once (his standing
answer: a needed card is started, not left, 2026-12-08). On a turn a background notice or another session
started, the app refuses a start ("Start sessions only on the user's own words to you here", seen 2026-12-21):
propose with `"own_initiative"`, and he presses Start on the card. When he says «запусти» in chat instead, a
cloud card cannot be started by `proposal_id`: `dismiss_task` it and call `start_session` anew with the same
title, prompt and background, `"user_asked"`. When the app cannot start it (no environment, window not on
screen) the task stays as a card for him.

## 3. The brief

In English, self-contained, under about 150 lines; a model reads it with nothing else:

- **Owner's words**: every message of his that set the task, verbatim, dated. Never a paraphrase only.
- **Goal and done-when**: his bar, not a smaller one.
- **Done / Next / Decided / Traps**: as in a local handoff file (SKILL.md step 4), each Next step with its
  done-when; Traps with the exact working command.
- **Start**: repository, branch and HEAD sha it must see (`git log -1` checks it), what is not there (step 1).
- **Branch and push**: `git fetch origin <base> && git switch -c cloud/<slug> origin/<base>`, one commit per item,
  push the branch after each (an idle VM can be reclaimed and unpushed work is lost). It never pushes the default
  or a production branch: a local chat reviews `origin/<base>...origin/cloud/<slug>` and merges (the LifeLines
  runs of 2026-12-21 worked this way).
- **What the VM lacks**: local secrets, sandbox logins, real data. It has Chrome, Postgres and Java, so screens and
  database tests run there when the repository can seed its own data. A step that needs what is missing is left for a local chat and named in the report (a kit sync and a vendor-name screen stayed half done on
  2026-12-21 for this reason). Pick cloud work that code and tests alone can finish.
- **Co-author**: a cloud machine commits as `Claude`, so every cloud commit names the owner as co-author (owner,
  2026-12-23). Fill `<OWNER_NAME> <OWNER_EMAIL>` in rule 4 from `git config user.name` and `user.email` of the
  repository; the email is his GitHub noreply address, never a private one.
- **Rules**: the block in `cloud-rules.md` beside this file, pasted whole; it stands in for the hooks and the
  owner's CLAUDE.md the cloud lacks. In this repository (makarasty-claude) add: "the makarasty-tools skills are
  files here: read `tools/skills/<name>/SKILL.md` when a step needs one". Elsewhere, name only skills the cloud has.
- **Report**: the last message is the final report in his language, the shape `cloud-rules.md` names; a local
  chat relays it as it is.

Check it for secrets as in SKILL.md step 5: a cloud brief leaves this machine.

## 4. After the start

`move_to_cloud` returns the cloud session's link: one line with it, end the turn. A `start_session` cloud result
prints no session id; it comes in the app's note when the session's first turn ends (35 and 70 minutes on
2026-12-21), while the app is open. For a new session this chat is its contact:

- Read what it said with `mcp__claude-code-remote__list_events` (`session_id` from the note, `limit` 3 or 4: the
  final report; 8 and more is mostly tool output). Later turns send no note unless this chat messaged it; read
  them when the person asks or a branch watch fires. Never poll `list_events` in a loop.
- A follow-up (review findings, a next item, an answer) goes with `claude -p "<text>" --cloud <session_… id> --output-format json`: no Remote Control
  needed, `"ok":true` means queued, and the answer is read as above. `/model <id>` sent the same way switches a running chat's
  model (both seen working 2026-12-29). In Git Bash put `MSYS_NO_PATHCONV=1` in front, or `/model` arrives as a Windows path.
  The CLI must be signed in to the account that owns the chat, or it says "Session not found": `claude auth status`, and a
  `CLAUDE_CONFIG_DIR` per extra account. To start cloud work on another account: a worker there (`../inbox/coordinate.md`, "Work on another account"). `SendMessage` reaches only chats that `ListAgents` lists, which needs Remote Control.
- To wake on its pushes without a note: a background loop with a time limit on `git ls-remote origin
  cloud/<slug>` that ends when the head is still for 20 minutes.
- Its pushed branch is checked before "done" is relayed: `git fetch origin`, `git log origin/<branch>`, the scoped
  tests locally when the change is code.

## Coordinator: several cloud tasks

«запусти в облаке N задач»: one `start_session` per independent task, all in one message (one card each when
the turn cannot start them), each with its own brief and branch `cloud/<slug>`; two tasks that touch the same
files are one task. Track them in a short table in the chat (task, session link, state). Each note or his
question: `list_events` on that session, relay its report in full, review its branch (`git diff
origin/<base>...origin/cloud/<slug>`, an Opus reviewer for a large one), send findings back by `SendMessage`, and
merge what passes as the repository's own rules allow (a repository where he lets chats push the default branch,
like this one, needs no question; a production branch always does). Cloud sessions spend his plan usage in parallel: say the count before
starting more than three.

Several of them finish work for one branch, or its full test run is long: join and prove it with the merge train, `train.md` beside this file.
