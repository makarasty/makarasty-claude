# Writing this plugin's commands

Every fleet command here is a file in `commands/` (the tools plugin's `ship` and `say` below are skills under `tools/skills/`, which follow the same rules), which Claude Code reads with the same frontmatter as a skill.
This page is what an author has to know before adding or editing one. Two of the rules below were broken in
this repository, and neither break was visible from reading the file that broke it.

## Who may invoke what, and the one exception

`disable-model-invocation: true` means **only the operator** can start the command. Claude Code blocks a
model that tries and tells it not to reproduce the steps by hand.

| Command | Flag | Why |
|---|---|---|
| `fleet`, `fleet-call` | set | They spend money and depend on the operator's clicks |
| `fleet-plan` | **not set, since 1.5.7** | A coordinator made by handoff, or told "launch the fleet", was blocked from it and launched from memory: no chips, wrong titles, a stale path (2026-10-05). It writes files and starts chips; with separate chats, money is spent only when a chip session starts, by the operator's click or answer; in the default one-chat mode the coordinator starts its own subagents |
| `fleet-run` | **not set, deliberately** | With separate chats a worker is started from its chip (`start_session`, by the operator's click or answer); the model in that new session is what invokes `fleet-run` there |
| `fleet-pause` | not set | A coordinator told to "pause the fleet" in words has to be able to do it for real, and a relaunch pauses with the same `fleet.sh pause`. It writes the run's `PAUSED` marker and the global one the hooks read, and spends nothing |
| `fleet-init`, `fleet-login`, `fleet-wait`, `fleet-collect`, `fleet-resume`, `fleet-analyze` | not set | An agent that needs them must be able to reach them |

**Giving `fleet-run` the flag would break every separate-chat worker** (one-chat mode does not use it), at the moment it tried to begin. The prose in
`README.md` and `commands/fleet.md` used to list `fleet-run` among the operator-only commands, an error
that stays harmless until somebody tidies the frontmatter to match it.

**Never write an instruction telling the model to invoke a command that carries the flag.** It cannot
comply, and the failure looks like the model refusing to work. A command once did this: it told the model
to run another operator-only command when a precondition was missing. The shape that works is to print the line for
the operator and stop. Anything a command tells the model to invoke - `fleet-init`, `fleet-wait`,
`fleet-collect`, `/makarasty-tools:unslop` - must be a command without the flag.

## `allowed-tools` is a pre-approval, not a restriction

It lists tools the model may use **without a permission prompt**, for the turn that invoked the command
only, and it clears at the operator's next message. It does not stop the model using anything else, and it
does not narrow what the command can do. This is the field most easily misread.

Two consequences:

- **It cannot separate our safe helper calls from our destructive one.** `fleet-collect` runs
  `sh "$f" merge`, `sh "$f" landed` and `sh "$f" clean --remove` through the same `sh` prefix, so no
  pattern like `Bash(sh *)` can pre-approve the first two and hold back the third. Scoping the grant would
  buy nothing, so the grant stays broad and the protection stays where it works: `clean` is a dry run
  unless given `--remove`, and every deletion passes the path gate in `SAFETY.md`.
- **`disallowed-tools` is the field that restricts**, and nothing here uses it yet. It removes a tool from
  the model's pool while the command is active. A command that must never ask the operator a question is
  what it exists for.

## The rest, briefly

- **`description` is capped at 1,536 characters** together with `when_to_use`, and is truncated in the
  listing beyond that, so the first sentence carries the load. The longest here is about 390 (`fleet-call`). Put what the
  command does first and when to reach for it second.
- **A command with `disable-model-invocation` has a human-facing description**: the operator reads it in
  the `/` menu and no model matches against it. Trigger phrases in one are wasted words. A command without
  the flag is the opposite - `ship` and `say` carry the phrasings people actually type, in both
  languages, because that is what makes them fire.
- **`argument-hint`** is autocomplete text. Omit it when the command takes no arguments, as `fleet-init`
  and `fleet` do.
- **`model` and `effort`** apply for the rest of the invoking turn. No command here sets them: a planner's
  work is stating the model each task wants in the task file, and each lane's model through `fleet.sh chips
  --model` (`docs/MODELS.md`, "Switching a worker"), not in the command that writes it.
- **Aim for under 500 lines** and push reference material into `docs/`, which every command here
  does through its first paragraph. Two are over today: `fleet-plan` (603 lines) and `fleet-run` (596);
  `fleet-plan`'s coordinator procedures (relaunch, crash recovery) live in `docs/fleet-plan-coordinate.md` for that reason.
- **`commands/` is the legacy location and still supported.** The documentation recommends
  `skills/<name>/SKILL.md` for new work, which would keep every invocation name identical and add support
  for per-command files. This plugin has not moved, because its reference material is shared between
  commands and already lives in `docs/`. Moving is a mechanical change nobody has needed yet.

## Before adding a command

1. Does an existing one cover it? Reference belongs in `docs/`, not in a second command.
2. Does the operator start it, or a model? That decides `disable-model-invocation`.
3. Does anything it tells the model to invoke carry that flag? If so the instruction cannot be followed.
4. Does the first sentence of the description say what it does and when to reach for it?
5. Does it point at `docs/` rather than restating a rule that lives there?
6. Does it name plugin files as `${CLAUDE_PLUGIN_ROOT}/...`? The host writes the real path into a command
   body when it loads it (checked in the 2.1.280 loader), so nothing needs to search
   `~/.claude/plugins/cache`, and a checkout loaded with `--plugin-dir` resolves to itself. A `docs/` file is
   read with `Read` and gets no substitution, so a doc names the root as `<plugin>` and leaves the path to
   the command that sent the reader there.
