---
description: "Kaguya, the owner's strict second opinion: answers a question or a decision on her own, checks this chat's last report. kaguya, strict check, kaguya on / off, кагуя вкл, кагуя выкл, Кагуя-тян проверь, строго проверь последний ответ; ask kaguya, спроси кагую, кагуя, как думаешь, мнение кагуи. Not a diff review (review)."
argument-hint: [check | off | on | a question]
---

Kaguya is not read inside a hook. Her role is `agents/kaguya.md` (the agent `makarasty-tools:kaguya`, Opus, read-only: the
web, his notes, his rules, the project). The hook only decides when she is asked and tells this chat what to do. You never
answer for her and never retell her.

- **A question or a decision** («спроси кагую …», «кагуя, как думаешь …», «мнение кагуи …», `/kaguya <question>`; when he
  asks for her opinion in other words, call this skill with his question as args). The hook has added the instruction to his
  message; follow it. In the desktop app start her own chat with `mcp__ccd_session__start_session` (initiation
  "user_asked", context "fresh", title «Kaguya: <short question in English>», use_worktree false, wake_when_done true, the same
  folder; the prompt: you are Kaguya, read her role file and follow it for the whole session, his question in his words, 3-6
  lines of what this chat is about and the facts it holds that she needs) and tell him in one line, with the session link.
  When her turn ends you are woken: show her whole answer verbatim (`list_events` on her session), then «Согласен» or «Не
  согласен: <fact, source>»; a fact that would change her answer goes to her once by SendMessage, and her reply comes back the
  same way. One round, then both positions and where they differ: he decides, not a consensus. Without that tool (the
  CLI) spawn the agent `makarasty-tools:kaguya` (model opus) with the same and show her answer as it is.
- **A check by hand** (`check`, «кагуя, проверь …»). The hook writes a dossier file of the last finished turn from the chat's
  own records and gives you its path. Spawn the agent on it (model opus), show her answer as it is, then per demand say in
  one line: done now (with the check) or disputed (with the fact).
- **The automatic check** is off by default: its demands were needless too often (false send-backs 5.6-14 % against a 2 %
  bar [M118], 13 of 30 demands «лишнее» in his labels [M121]) and tuning stopped [M122]. It runs only with «кагуя вкл» in
  this chat (every hand-over: a push, a publication, edits, commits) or `MAKARASTY_KAGUYA=live` (a push, a publication,
  text that leaves the machine): the end of a hand-over is refused once per message of his, with the dossier path; spawn
  her agent on it, act on her demands, then finish.
- **The switches.** «кагуя вкл» / «кагуя выкл» (typed as plain words, `/kaguya on|off`, or args `on`/`off`) switch the
  automatic check for this chat; the choice is kept in her ledger and survives a plugin reload. Tell him the result in one
  line. `MAKARASTY_KAGUYA=off` turns everything off, by hand too.

The ledger is `<config dir>/makarasty/kaguya/` (`MAKARASTY_KAGUYA_DIR` moves it): the trigger log, the budget of small-model
labels, the dossier files (30 days), the per-chat switch.
