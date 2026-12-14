---
description: "Logs into this project's app once and saves the login for the fleet's browser agents (agent-browser), or signs in the session's browser pane for a blind-user check, before visual checks or when a page shows a login or is empty. log in to the app / залогинься, зайди в приложение, открой localhost."
argument-hint: [pane] [origin]
allowed-tools: Bash, Read, Write, Glob, Grep, AskUserQuestion, mcp__Claude_Browser__preview_start, mcp__Claude_Browser__preview_logs, mcp__Claude_Browser__javascript_tool, mcp__Claude_Browser__navigate, mcp__Claude_Browser__read_network_requests
---

The `docs/*` and `scripts/*` files named below live in this plugin's own directory,
`${CLAUDE_PLUGIN_ROOT}`, not in the project you are working on.

Get the project's local app authenticated for the fleet's browser agents. They drive headless agent-browser
sessions with cookies of their own, so the login is made once in a session of yours and saved to a state file
each of them loads before its first page [M129]. Everything here runs on localhost against whatever account the
project provisioned for agents, so it needs nothing from the operator.

**`pane` as the first word of `$ARGUMENTS`** signs in this chat's desktop Browser pane instead, for a
fleet-naive-user check, which stays on the pane (a blind user may see only the screen, and agent-browser runs
through a shell that reaches the code). Then steps 3 and 4 use the pane: `preview_start`, and the gate.

Credentials come from where the runbook says they live, never from the chat. When the operator pastes a
password into the message anyway, use the runbook's path regardless, and say once that a pasted password
stays in the chat's transcript on disk.

## 1. Find the project's runbook

Probe the session before reading anything. Three workers in the 2026-08-26 run read 58 KB of login runbook
after they had already established they were signed in, a whole document of context spent for nothing. Read `FLEET.md` for the origin and probe; open the runbook only when the probe says signed out.

**An origin in `$ARGUMENTS` replaces `FLEET.md`'s** for steps 2, 3 and 5: a browser task that carries `origin:`
(the integration checkout, or the worker's own tree's dev server) is logged in there, and `fleet-run` calls
`/makarasty:fleet-login <origin>` for it. Without an argument, use `FLEET.md`'s origin.

`FLEET.md` at the repository root carries the login runbook path, the origin, and the services that must
be running. Without it, look for `docs/HOW_TO_LOGIN_AS_AI.md`, then any `*LOGIN*AS*AI*` or
`docs/**/login*.md`.

Nothing found ends this: name what you searched for and say the project has no documented agent login path.
A scripted fill against an undocumented form costs an hour and shows nothing: framework inputs commonly
ignore synthetic events, and the form then blocks submit in silence.

## 2. Confirm the services are up

Check that the ports the runbook names are listening, using the command for this operating system from
`docs/PORTING.md`.

**Which of them you may start is the project's call, not a rule of this command.** A dev server the
operator runs is theirs; a backend or emulator the project hands you a launch entry for is yours, and
reporting it as missing when the runbook told you how to start it is a failed run.
`FLEET.md` says which is which, in the `start:` field of its `Services` line (`operator`, or the command that starts it).
That applies to a coordinator or an operator running this command. A fleet worker never starts a shared
service, whatever `start:` says: it files `ask/` naming the service and takes another task.

Re-check this whenever a login fails later. A service that was up at the start of a run can be down by
the middle of it, and nothing in the app announces that.

## 3. Open the session

`agent-browser-local --session <project>-login open <origin>` (plain `agent-browser` where `-local` does not
exist), at the origin you were given or else the runbook's, honouring its literal host. The state file is
`.fleet/browser-state.json` for `FLEET.md`'s origin and `.fleet/browser-state-<host>-<port>.json` for another;
when it exists, run `state load <file>` before that `open`, so the probe in step 5 tests the saved login. With
`pane`: `preview_start` there instead. Some projects must be reached as
`[::1]` rather than `localhost`; the wrong host lands on an error page whose title still looks correct.

**A second host is a second session.** Where a project serves an admin or operator surface on its own
hostname, that origin authenticates separately and gets its own state file (the pane will not `navigate`
across the boundary — there, open it with the launch entry the project provides for it). Signed in on one host proves nothing about the
other, so probe the one you are about to use. The same goes for a different port: an origin you were handed
is a new session, and the app's auth or CORS allow-list may not include that port. A refusal there is a
question for `ask/` naming the origin and the refusal, not a stop and not a reason to change the app's
settings.

## 4. Gate the pane (`pane` only)

A headless session needs no gate: it draws with nothing on screen [M129]. On the pane, run the gate from
`docs/BROWSER.md`.

Blind: ask the operator to open the Browser pane in this chat with `AskUserQuestion`, then measure again
when they reply. Hold the login until the reading is live, because an in-page login request through a
blind pane can hang to its timeout and then look exactly like a broken backend.

## 5. Probe before signing in

**Probe with an authenticated request, not only a store read.** A loaded state file, like the pane's persistent
profile, can make the client state read as signed in while the token behind it expired: every later call then returns 401
and every list renders empty, which reads as an application defect rather than a failed session. A
non-empty local identity whose authenticated request fails means signed out.

A saved state or the pane's profile may already be authenticated. Read the auth state the runbook names. A
non-empty identity whose request passes ends the command here, after step 7.

## 6. Sign in, then prove it

Follow the runbook exactly. Then read the auth state again and assert a non-empty identity.

Identity is the assertion. Landing URLs differ per account and per role, and a screenshot costs more while
proving less than the store read.

## When the sign in fails, read the network log before you doubt the credentials

**The message the app shows is not a diagnosis.** A login form has one failure toast and every cause
arrives wearing it: a refused connection to the API, a backend that cannot reach its own datastore, a
second-factor rule that redirected the account to email — all of them render as "invalid credentials".
The call itself is often no help: an app's own login helper commonly rejects with a bare `undefined`,
carrying no status and no message.

So read the request. `network requests --filter <login path>` (on the pane, `read_network_requests` filtered to it) separates the four cases in one
call — a failed connection, a 4xx, a 5xx, or a 200 whose body chose a path you cannot complete — and each
has a different fix. Retyping the password fixes none of them.

**Never ask the operator to relay a code or a link from their mailbox.** An account that answers with an
emailed step is the wrong account for an agent; say so and name the account the project provisioned.

## 7. Save the login and close (not with `pane`)

`state save <file>`, then `close` the session. Then open a second session with `state load <file>`, `open` the
origin and read the identity again, and close it: `state` carries cookies, localStorage and sessionStorage, not
IndexedDB [M129], so an app whose sign-in lives there reads signed out in the second session. Say so in the
report, and then each browser agent signs in by the runbook itself. The file holds live tokens: it stays in the
git-ignored `.fleet/`, and is never pasted or committed.

## Done when

The auth state reads a non-empty identity, read after the sign in and not assumed from it, and (not with `pane`)
read again in a fresh session from the saved file.

## Report

Three lines: already authenticated or authenticated now, the identity you read back, and the state file's
absolute path (the line a browser brief carries as `State:`), or why there is none.
