---
description: "Kaguya, a strict checker: judges this chat's last finished turn against what was asked and the sources, PASS or send back with proofs. kaguya, strict check of the last turn / кагуя, Кагуя-тян проверь, строго проверь последний ответ. Not a diff review (review)."
---

Run the check on this chat's turn before the person's message that called it, in the background, and wait for its
completion notice (a run takes minutes, never poll):

```bash
node "${CLAUDE_PLUGIN_ROOT}/hooks/kaguya.mts" now
```

Give the person its output as it is: the verdict block, then the ledger path it names. Kaguya runs headless on Opus
with read-only tools and its own copy of the turn, so this chat's view cannot steer it.

Then, for a SEND_BACK, say per demand in one line whether this chat agrees and will do it, or disputes it with a fact
(a quoted line, a command's output). Do the agreed ones in this turn; a disputed one waits for the person. An
ESCALATE is the person's question: ask it as it stands.

The verdict is also in the area ledger, `<config dir>/makarasty/kaguya/<project>/ledger.md`, beside the verdicts
the automatic shadow runs wrote: turns with real work whose last message hands it over as finished, and turns before a
short message of the person's that doubts them («все ок?», "are you sure?"), in any language. Those never reach the chat.
`MAKARASTY_KAGUYA=off` turns every run off.
