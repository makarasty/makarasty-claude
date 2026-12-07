---
description: "Kaguya, a strict checker: re-reads this chat's last report against what was asked and the sources, PASS or send back with proofs. kaguya, strict check, kaguya off / кагуя, Кагуя-тян проверь, строго проверь последний ответ, кагуя выкл. Not a diff review (review)."
argument-hint: [check | off | on | why]
---

The kaguya hook acts on this call itself: `check` (or nothing) starts the judge on the report before the person's
message, `off` and `on` switch it for this chat, `why` only reads. The judge runs inside the hook on Opus with a
dossier the hook builds from this chat's own records, so nothing this chat says now can steer it.

For `check`, wait for its verdict in the background and give it to the person as it is (a run takes 30-90 s; never
poll):

```bash
node "${CLAUDE_PLUGIN_ROOT}/hooks/kaguya-cli.mts" wait
```

For `why`: `node "${CLAUDE_PLUGIN_ROOT}/hooks/kaguya-cli.mts" why`. For `off` / `on`: say in one line that Kaguya is
off / on for this chat.

After a SEND_BACK, say per demand in one line whether this chat agrees and does it now, or disputes it with a fact (a
quoted line, a command's output). Do the agreed ones in this turn; a disputed one waits for the person. An ESCALATE is
the person's question: ask it as it stands.

Without this skill Kaguya runs in shadow: a turn of the person's own chat that hands work over (any language), and the
turn before a short doubt of his, are judged and logged to `<config dir>/makarasty/kaguya/<project>/`; nothing
reaches the chat. `MAKARASTY_KAGUYA=off` turns all of it off.
