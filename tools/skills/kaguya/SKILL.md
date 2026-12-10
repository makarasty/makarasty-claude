---
description: "Kaguya, a strict checker: re-reads this chat's last report against what was asked and the sources, PASS or send back with proofs; also answers a question or a decision on her own. kaguya, strict check, kaguya on / off, кагуя вкл, кагуя выкл, Кагуя-тян проверь, строго проверь последний ответ; ask kaguya, спроси кагую, кагуя, как думаешь, мнение кагуи. Not a diff review (review)."
argument-hint: [check | off | on | why | a question]
---

The kaguya hook answers this call itself; there is nothing to run. Her answer is not written by this chat: when her reading
ends (30-90 s later or more, never holding his prompt) the hook submits it as a prompt that opens with «Кагуя: …», her
whole text in Russian, then one line for this chat. This call returns at once with "Kaguya is reading"; do not answer for
her, and do not retell her text when it arrives.

- `check` (or nothing): she re-reads the report before the person's message, PASS or SEND_BACK with demands and proofs.
- `why`: her last verdicts in this chat. `on` / `off`: the switch for this chat («кагуя вкл», «кагуя выкл», typed as plain
  words too). The choice is kept in her ledger, so a plugin reload does not undo it. With `on`, every hand-over of the
  chat (a push, a publication, and edits or commits) is checked at the turn's end, and his doubt («ты уверен?») too.
  Without it nothing is checked on its own unless `MAKARASTY_KAGUYA=live`, which checks class A only (a push, a
  publication, text that leaves the machine). `MAKARASTY_KAGUYA=off` turns her off everywhere, by hand too.
- Anything else is a question or a decision for her («спроси кагую …», «кагуя, как думаешь …», «мнение кагуи …» are caught
  from his plain words without this skill): she answers from the facts of the last finished turn, in plain words for
  someone who saw nothing: the pick, her whole answer, why, what would change it, the point against, what is not checked,
  the sources by name. When he asks for her opinion in other words, call this skill with his question as args.

The prompt is the one place her text reaches him: a system notice row is not drawn by the app and, while the chat is idle,
reaches the transcript only with the next turn. So an answer to a check or a question, and a send-back after a push or
after his doubt, are prompts (once per message of his); an automatic PASS, or any answer that comes after he wrote again, is
only a notice and waits for his next prompt.

What this chat reads under her text is one line in Russian. After a send-back: per demand one line, done (with the check)
or disputed (with the fact); do the agreed ones in this turn, a disputed one waits for the person. After an answer: do not
retell it; one line, only where this chat disagrees, with a fact.

Verdicts are logged to `<config dir>/makarasty/kaguya/<project>/` (`MAKARASTY_KAGUYA_DIR` moves that folder); the judge
model is `MAKARASTY_KAGUYA_MODEL` (default opus). The judge reads the whole turn: every text block of it and his messages
since the last judged report, mid-turn ones included.
