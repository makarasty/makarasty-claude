---
description: "Kaguya, a strict checker: re-reads this chat's last report against what was asked and the sources, PASS or send back with proofs; also answers a question or a decision on her own. kaguya, strict check, kaguya on / off, кагуя вкл, кагуя выкл, Кагуя-тян проверь, строго проверь последний ответ; ask kaguya, спроси кагую, кагуя, как думаешь, мнение кагуи. Not a diff review (review)."
argument-hint: [check | off | on | why | a question]
---

The kaguya hook answers this call itself; there is nothing to run. Her answer is not written by this chat: it appears to
the person as her own message («Кагуя: …», a notice this chat never reads) when her reading ends, 30-90 s later or more,
and never holds his prompt. This call returns at once with "Kaguya is reading"; do not answer for her, do not retell her
message when it shows up.

- `check` (or nothing): she re-reads the report before the person's message, PASS or SEND_BACK with demands and proofs.
- `why`: her last verdicts in this chat. `on` / `off`: the switch for this chat («кагуя вкл», «кагуя выкл», typed as plain
  words too). The choice is kept in her ledger, so a plugin reload does not undo it. With `on`, every hand-over of the
  chat (a push, a publication, and edits or commits) is checked at the turn's end, and his doubt («ты уверен?») too.
  Without it nothing is checked on its own unless `MAKARASTY_KAGUYA=live`, which checks class A only (a push, a
  publication, text that leaves the machine). `MAKARASTY_KAGUYA=off` turns her off everywhere, by hand too.
- Anything else is a question or a decision for her («спроси кагую …», «кагуя, как думаешь …», «мнение кагуи …» are caught
  from his plain words without this skill): she answers from the facts of the last finished turn, with a position, up to
  3 facts, the strongest point against and what is not checked. When he asks for her opinion in other words, call this
  skill with his question as args.

When her answer to a check or a question comes after the turn ended, a short prompt starts a turn so her message reaches the chat at once (once per message of his); an automatic PASS, or an answer after he wrote again, is only shown and waits for his next prompt.

What this chat gets is a short English block, only when she sends a report back: her text is already shown to the person;
do not repeat it; per demand say in one line: done (with the check) or disputed (with the fact). Do the agreed ones in
this turn; a disputed one waits for the person. A send-back after a push comes in as a new prompt, at most once until his
next own message; one that arrives after he wrote again is only shown to him, naming the report it is about.

Verdicts are logged to `<config dir>/makarasty/kaguya/<project>/` (`MAKARASTY_KAGUYA_DIR` moves that folder); the judge
model is `MAKARASTY_KAGUYA_MODEL` (default opus). The judge reads the whole turn: every text block of it and his messages
since the last judged report, mid-turn ones included.
