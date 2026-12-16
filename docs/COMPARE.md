# Where the comparison comes from

Every cell of the table in the [README](../README.md) was read from the other project's own docs, README or source on
2026-12-15. None of them was installed or run for this. "partly" means the docs show some of it, "?" means they do not say.
If a cell is wrong or out of date, open an issue with a link and it will be fixed.

| Tool | Many agents, one job | No fix without a failing test | Real browser checks | Blocks dangerous commands | Source |
|---|---|---|---|---|---|
| makarasty | one queue on disk, a fresh agent per task | `finish` refuses a fix with no test that failed first | a headless browser per agent | guard hooks on git, delete, kill and more | [the README](../README.md) |
| gstack | parallel crews, in its own service or locally | `/qa` reproduces a bug and adds a test; no refusal described | `/qa` and `/browse` | a hook on destructive commands | [README](https://github.com/garrytan/gstack) |
| Superpowers | an agent per task, no shared queue | test-first is an instruction in a skill, not a hook | not said | its hooks file holds only a session start hook | [repository](https://github.com/obra/superpowers) |
| oh-my-claudecode | teams of workers | a verify and fix stage with evidence checks; no refusal described | not said | not said | [README](https://github.com/Yeachan-Heo/oh-my-claudecode) |
| Agent teams | teammates share one task list | hook points where you write the rule yourself | not said | ships none | [docs](https://code.claude.com/docs/en/agent-teams) |

The README of oh-my-claudecode was searched for these points, not read in full, so a "?" there may be a miss.
