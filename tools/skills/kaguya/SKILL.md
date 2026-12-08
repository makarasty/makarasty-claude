---
description: "Kaguya, a strict checker: re-reads this chat's last report against what was asked and the sources, PASS or send back with proofs. kaguya, strict check, kaguya off / кагуя, Кагуя-тян проверь, строго проверь последний ответ, кагуя выкл; ask kaguya, кагуя, как думаешь, мнение кагуи, спроси кагую. Not a diff review (review)."
argument-hint: [check | off | on | why | a question]
---

The kaguya hook answers this call itself: `check` (or nothing) has the judge re-read the report before the person's
message, `why` lists this chat's last verdicts, `off` and `on` switch it for this chat. The answer arrives as a note in
this turn (a reading takes 30-90 s); there is nothing to run. The judge reads a dossier the hook builds from this chat's
own records, so nothing this chat says now can steer it.

Anything else is a question (not `check`, `why`, `off`, `on`): it is passed as args and Kaguya answers it herself, strict
and from the facts of this chat's last finished turn, with a position, quoted facts, the strongest point against and
what is not checked. When the person asks in plain words for Kaguya's opinion or how she would answer, call this skill
with his question as args. Show her answer as it is; this chat may add one line under it where it disagrees, with a fact.

Give the person the note as it is. After a SEND_BACK, say per demand in one line whether this chat agrees and does it
now, or disputes it with a fact (a quoted line, a command's output). Do the agreed ones in this turn; a disputed one
waits for the person. An ESCALATE is the person's question: ask it as it stands. No note at all means the model call
failed: say so in one line (it never holds the chat).

Without this skill Kaguya runs in shadow: a turn of the person's own chat that hands work over (any language), and the
turn before a short doubt of his, are judged and logged to `<config dir>/makarasty/kaguya/<project>/`; nothing reaches
the chat. `MAKARASTY_KAGUYA=off` turns all of it off.
