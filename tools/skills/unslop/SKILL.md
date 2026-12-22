---
description: "Strips AI tics from writing so it reads as a person wrote it; also an on/off reply mode. unslop, de-AI, humanize this / очеловечь, убери нейростиль, сделай живее, без воды. Not UI look (antislop) or English for others (say)."
argument-hint: on | off | status | <text, file path, or nothing to rewrite the last reply>
allowed-tools: Bash(node:*), Bash(cat:*), Write
---

The core rules live in `${CLAUDE_PLUGIN_ROOT}/hooks/unslop.txt`. The mode's hook and this command both
read it. The long tell list is `${CLAUDE_PLUGIN_ROOT}/hooks/unslop-catalog.md`, read only by the rewrite.

## `on`, `off`, `status`: only when the argument is exactly that one word

```bash
node "${CLAUDE_PLUGIN_ROOT}/hooks/unslop.mts" --enable    # or --disable, or --status
```

The switch is a file in the Claude config dir, so it holds for every session and project under that dir,
not only this one. A SessionStart hook injects the rules once per session (also after `/clear` and after
a compaction), never per prompt.

- `on`: `--enable` prints the rules. They are now in this session's context: follow them from the next
  reply on.
- `off`: the rules already injected stay in context. Stop following them from the next reply, and say so
  in one line.
- Reply with the script's state line only.

## Anything else: a one-shot rewrite

A file path, pasted text, or nothing, which means your previous reply. `/unslop on the README` is a rewrite
of the README, not the toggle.

1. Read `${CLAUDE_PLUGIN_ROOT}/hooks/unslop.txt` (the core rules) and
   `${CLAUDE_PLUGIN_ROOT}/hooks/unslop-catalog.md` (the full tell list, the guard, the technical carve-out).
   Only this rewrite reads the catalog.
2. Pasted text or the last reply: save the original first, so the scanner can read it: with the Write tool, to
   `unslop-<session id>-orig.md` in the session's scratchpad or the system temp dir (the id keeps two chats
   apart; a shell heredoc can eat backslashes, and the fact-lock would compare against a damaged text). Save
   the rewrite to `unslop-<session id>-new.md` the same way.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/unslop-scan.mts" <file>` to mark the tells; add `--outward` when the text leaves the machine (a letter, an issue, a post), which also marks a closing summary, a named feeling and an even rhythm. If node says it cannot
   find that script, the scanner is absent: mark the tells by hand from the catalog, skip the scanner steps,
   and say in one line that it did not run.
4. Rewrite, keeping every claim. Then scan the result again and reread it by hand.
5. Fact-lock: run `node "${CLAUDE_PLUGIN_ROOT}/hooks/unslop-scan.mts" --before <original> <rewritten>`. It
   lists lost numbers, URLs, code spans and negations. Restore every lost item. A rewrite with a lost item
   has failed, and so has one that rounds a measurement. A negation that belonged to a removed "not X but Y"
   frame is not a loss when Y alone states the claim.
6. Stop rule: if the scan finds no tells and the reread finds none, return the text unchanged and say so in
   one line. Run at most two rewrite passes. Scans and rereads are not passes.
7. Keep length where the content earns it. A dense technical explanation is not slop because it is long.
8. Keep the writer's own voice when the text is someone else's. When the person gives a sample of their
   own writing, match its sentence length, punctuation and register.
9. Return the rewritten text only, with no note about what changed, except the one-line notes above. For a
   file, write it back and say which file in one line.

Lines someone will say aloud to a vendor or their support are a different register: use
`/makarasty-tools:say`.

## Done when

The text says the same things, keeps every fact, and no longer opens with a compliment, closes with a
summary, or announces its own structure. For the toggle, the reply is one state line.
