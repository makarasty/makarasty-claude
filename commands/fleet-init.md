---
description: "Prepares a project for fleet runs: app address, services, agent login path, FLEET.md, lane widths. Before a first run. fleet init, set up fleet / подготовь проект к флиту, настрой флит. Not starting a run (fleet-plan)."
---

The `docs/*` and `scripts/*` files named below live in this plugin's own directory,
`${CLAUDE_PLUGIN_ROOT}`, not in the project you are working on.

Set this project up so a fleet can run against it. Discover everything here from the project and
confirm it with the operator; assume nothing.

Run it once per project, and again when the answers change.

## 0. Trust the root folders once

A session started in a folder nobody trusted stops on "Trust this workspace?" until the operator clicks it, and a
run that starts sessions in fresh folders (a relaunch, fixtures under the temp folder) raises it every time. Trust is
kept per folder in `~/.claude.json` (`projects.<path>.hasTrustDialogAccepted`) and covers every folder under a trusted
one: a trusted parent folder covers the projects inside it that have no entry of their own. So check that the
project's parent folder and Claude's own temp root (`%LOCALAPPDATA%\Temp\claude` on Windows) are trusted, and if one is
not, ask the operator to trust it once: open a session in that folder in the app, press "Trust workspace", archive
the session. One click covers every account that shares this config folder. Trusting is the operator's own security
setting: ask, never write the file yourself; and never suggest a folder others write into (Downloads, the whole Temp).

## 1. Find out what the project is

Read the project's own index, its build scripts and its dev server configuration. You are looking for four
facts a worker cannot proceed without: the origin the application serves on, the services that must
already be running, how a person signs in, and what the project calls its features.

Report what you found and what you could not find. A missing answer is a question for the operator, not a
guess: an origin guessed wrong lands on an error page whose title still looks correct, and that failure
takes an hour to notice.

## 2. Establish an agent login path

A fleet worker signs itself in. It never asks the operator for a password, and it never has one typed for
it.

Look for an existing runbook first, conventionally `docs/HOW_TO_LOGIN_AS_AI.md`. When there is none, the
project needs one, and writing it is most of what this command exists for:

- **Ask the operator for a throwaway account** the fleet may use, on a local or sandbox environment only.
  Never a production account, and never their own. If the project has no such environment, say so and stop:
  this plugin will not help set up a fleet against production.
- **Ask them to put the credentials in a gitignored file** and tell you its path. You do not handle the
  values; you name the file.
- **Work out the sign-in path by reading the code**, and prove it from the browser once. Scripted form
  filling frequently fails in silence, because framework inputs ignore synthetic events and validation then
  blocks submit with no message, so a runbook that has never been executed is a guess.
- **Write the runbook**: the origin and its literal host, the probe that says whether this session is
  already authenticated, the sign in call, and the assertion that proves it worked. Assert an identity from
  application state rather than a URL, since landing routes differ per account and per role.

Make the probe round-trip the server rather than only reading client state. A store hydrated from local
storage reads as signed in while its token is expired, and absence of a rejection is not proof of a
session.

Test the probe against a signed-out session before you write it down. A probe that reads an empty string
as a signed-in session is the single most expensive defect a runbook can carry, and it is easy to write by
accident.

## 3. Write FLEET.md

At the project root, in the shape `docs/PROTOCOL.md` gives. It carries the origin, the services that must
be running, the login runbook path, the naming rules, the controls reserved for the operator, and the cost
of the project's verification commands.

**Write the services as one line in one fixed shape**, because the watch reads it to probe each service
and to know who restarts it: `- Services: <url> (start: <how>|operator); <url> (start: ...)`. Each entry is
a URL a connection can be made to (an IPv6 literal such as `http://[::1]:5173` is fine), then the command
that starts it, or `operator` when only the operator may start it (anything holding data, credentials or
a vendor connection). Ask the operator which are which. Leave the line out when the project needs no
service beyond the app itself (the watch then prints a notice that no services are being checked, which for
such a project is the truth). **A `FLEET.md` that already lists its services in another shape** (a bullet
list, a sentence, a `Services:` line with no leading `- `) is converted to this one line: the watch reads
only this shape, and an old one looks like a project with no services.

**Get the reserved controls list right.** Walk the project for anything that leaves the
machine: telephony, payments, email and messaging, shipping, any vendor API, production writes and
migrations. List those controls by the label a person sees, not by a general warning. Ask the operator
whether the list is complete, because they know what costs money and you are guessing from imports.

## 4. Create the run directory and ignore it

Create `.fleet/` and ignore its contents. Runs are scratch, not history - but one file in there is not,
so write the rule with a star and a negation rather than as a directory:

```
.fleet/*
!.fleet/contract-surface.txt
```

`.fleet/` on its own would be wrong here, and silently: git does not descend into an excluded directory, so
the negation below it never applies and the file stays ignored with nothing reporting that it did.

## 4b. Generate the contract surface

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/fleet-gate.mts" surface .
```

It writes `.fleet/contract-surface.txt`: the routes, exported names, configuration keys and event names
this project has promised to something outside itself. A worker whose edit drops one of those is stopped
until a question or a recorded decision names it, and without this file that gate is off.

**Then read it, cut what does not belong, and commit that file** - it is the one thing in `.fleet/` that is
not scratch, which is what the ignore rule above is shaped around. It errs wide by design: a token in there
that nothing depends on costs a worker one question, and a token missing from it costs the outage the gate
exists to prevent. Tell the operator how many tokens it holds and that trimming it is theirs to do.

A run on a file that already exists never rewrites it: it prints `exists and was not touched; N generated token(s) are
not in it`. Then tell the operator the file was kept and N generated tokens are not in it; deleting the file and running
this again regenerates it.

## 5. Size the machine

Read total and free memory, core count, and whether the toolchain the project needs is present. Use the
command for this operating system from `docs/PORTING.md`.

Then say **two** numbers, one per lane, and write both on `FLEET.md`'s concurrency line:

- **The pane lane** (browser work), whose ceiling is memory, not monitors [M33] (`docs/BROWSER.md`): free memory
  less the operator's reserve, divided by the weight of this project's page; each browser subagent is its own
  headless agent-browser session, about 0.6 GB on a heavy page [M130], and `fleet.sh width` prints it. No
  display width is asked for it. Only `fleet-naive-user`, on the one desktop pane, is one at a time [M42]; with
  separate chats start those at two.
- **The repo lane**, which is a machine question: workers that never open a browser, sized from free physical
  memory and cores by `docs/LANES.md`. This number is usually larger than the pane number, and nothing
  makes them equal.

Ask once, here, and record the answers so no planner has to ask again: whether first-time-user
(`fleet-naive-user`) checks are wanted, which need the operator's desktop Browser pane and, with separate chats,
how many panes the screen shows at a readable size (five, or ten) as the comfort number: you cannot measure a
monitor, and it is no ceiling; and whether the operator's subscription tier makes rate limits a binding
constraint. Both change what a plan may spend and neither is discoverable from the repository.

Then say the third number: how many the operator should actually run.

**Those are two different numbers, and the second one is what matters.** A machine with memory compression
enabled will carry ten workers without complaint while leaving nothing for the person who owns it.
On one machine with compression, ten workers ran and its owner chose five so they could keep using the
computer [M68]. Recommend the number that leaves them their machine.

For desktop panes (`fleet-naive-user`) also report the ceiling that is not about memory at all: five browser
panes tile side by side at a readable width, further ones stack below at half height, and ten is where panes
stop being usable. Say it as a ceiling, and say the default beside it: two panes carried every measured run's
browser work, so a project that has never run a fleet starts at two, not at five.

## 5b. Inventory the accelerators

Check which of these the machine has, and record the answer in `FLEET.md` so no worker spends a turn
re-detecting it.

The rule for what belongs here: **prefer a tool that removes a round trip, not one that is faster at the
same round trip.** Every tool call is a model turn, and a model turn is seconds. Saving milliseconds
inside one call changes nothing; replacing four calls with one changes the run.

Worth having, in that order:

- **A structural search over the project's language.** `ast-grep` (`sg`) answers "where is this shape"
  in one call where grep plus three file reads answers it in four, and it does not match inside strings
  and comments.
- **A code knowledge graph**, where the project keeps one. One query returns a scoped subgraph instead of
  a fan of greps.
- **`rg`** for text search, which most harnesses already use underneath.
- **`fd`** for finding files by name.
- **`jq`** for reading a JSON result without writing a script.
- **`bun`**, when hooks are involved. Measured 2026-08-26: a node hook costs about 41 ms per prompt even
  when it does nothing, and that is paid on every prompt of every session.

Report the missing ones with the single command that installs each, and say that none of them are
required. This is an offer, not a gate: a fleet runs fine without any of them, and a worker that stops
because `fd` is absent has invented a dependency.

Where the project already has its own faster path, that beats a general tool: record it in `FLEET.md` by
name, because a worker cannot guess that a repository ships a query tool of its own.

## 6. Prove it once

Sign in through the runbook you just wrote, in this session, and report the identity you read back. An
untested runbook is what every worker in every future run will trust blindly.

## Done when

`FLEET.md` exists and every fact in it was discovered or confirmed rather than assumed, the login runbook
exists and has been executed successfully once, `.fleet/` is created and ignored with
`contract-surface.txt` kept out of that ignore, and the operator has both worker numbers with the reason
for the gap between them.
