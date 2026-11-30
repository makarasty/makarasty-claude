# Disk scouts: what takes the space, and why it should or should not go

Read by `/makarasty-tools:cleanup` call 4. The input is the size map (`machine.mts map --json <file>`): every folder of
the drive walked, rows of 1 GB and more, sizes on disk. The scouts do not measure; they say what each big place is and
whether anything depends on it, so the operator decides with the reasons in front of him and nothing is deleted by accident.

## 1. Scouts

Read the map file (rows with `id`, `path`, `alloc`, `newest`, `files`, `covered`, and `files` for the biggest single files). One
`Agent` per big row (`subagent_type: Explore`, `model: haiku`, in parallel); small rows go in batches of up to eight to one scout.
Rows with a `covered` rule are the catalog's, a scout reads them only to say what else depends on them. Give each scout the
rules below, the rows' ids, paths and sizes, the machine facts of the person's profile if it exists
(`<config dir>/makarasty/profile.md`), and the live chats (id, folder) from `~/.claude/sessions/`.

Rules every scout gets:

- Read only. Delete, move, rename, uninstall, kill, clean or prune nothing. Never open or quote the contents of personal
  files, databases, backups or transcripts: names, sizes and dates only.
- The size is the map's. Do not re-measure; copy it.
- Find what the place is and which program made it: its own files (`Cargo.lock`, `package.json`, `.git`, a launcher's manifest), the
  uninstall keys, the folder's name.
- Check what could depend on it before saying it could go: a live chat working there or a running process from it; an
  environment variable or project config that points at it (`CARGO_TARGET_DIR`, `HF_HOME`, `npm_config_cache`, a tool's own config; read
  `Get-ChildItem Env:`, the user's and project's config files); whether it is the only copy (no remote, no other folder with the same
  names, nothing synced); uncommitted or unpushed work in a git checkout inside (`git status`, `git log @{u}..`); anything written in the last 7 days.
- Return ONE line per id, nothing else:
  `id | path | size (from the map) | newest | what it is and which program made it | why NOT delete (the evidence checked) | why it could go | keep / could-go / ask`.
  `keep` when something above depends on it or it is the only copy; `could-go` when it refills or is a leftover and nothing points at it;
  `ask` when only the operator knows (a game, a personal file, a model he may still use). When nothing was found either way, say so in the evidence
  column: "no live chat, no env var, no config names it, has remote" is an answer; an empty cell is not.

## 2. The report

Per item, in the operator's language: size (the map's), what it is, why keep, why it could go, and how it comes back (local trash with
`restore`, or the Recycle Bin). `keep` rows are listed too, last, with their reason, so he sees what stays and why. The operator picks by number
through `confirm.mts select cleanup`. No judge by default: a second model re-deriving the same facts costs more than it adds; the operator is the judge.

## 3. Promote (only on `deep`, or when asked)

A place the operator confirmed as junk that will come back (a cache, an app's old versions, a tool's leftovers) becomes a rule in
`~/.claude/makarasty/cleanup-rules.json`, in the shape of `rules.json` beside this file: the narrowest path or pattern, its tier, its method, the
`running` apps that write there, a `minAgeHours` when it can be in use, and a `lose` line that says what the operator loses in his words. A one-off
gets no rule. Then run `node "${CLAUDE_SKILL_DIR}/machine.mts" scan` again: done when every new rule finds its place and nothing the operator chose to keep appears.
Keep reasons go, one line per place, to `~/.claude/makarasty/cleanup-keep.md`; hand that file to the next scouts so they do not propose those places again.
