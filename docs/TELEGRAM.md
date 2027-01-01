# Telegram: the phone channel

The person's own bot (`/makarasty-tools:notify setup`) carries, both ways:

- **out**: a question a chat asked and nobody answered for 2 minutes (inbox on), with a button per option and
  "❔ Подробнее"; a finish he armed (`notify --arm`), silent; needs-you and errors, with sound; the inbox's answers to
  his messages.
  In any other chat, the inbox on or off, after 5 minutes; since 2026-12-23 also a question on the last line of a reply
  (76 in 7 days, none had reached the phone [M142]), with the start of that reply above it. Pictures the chat showed in the same turn
  (`SendUserFile`) stand inside the question, each under the name of its option ("One message" below);
  `MAKARASTY_PHONE_PICTURES=off` keeps them on the machine. What was sent, skipped or failed, and why: `telegram/push.jsonl`;
- **in**: a tap (answers the item), a reply to a question (a free answer, or a question about it when it ends in "?"),
  a plain message while questions are open (a small model says which ones it answers, edge case 38), and any other
  plain text, which the inbox model does: answers, starts a chat, sends a desktop screenshot, a file, a
  picture, a video or a voice note (`notify.mts file|screenshot`), adds a task to Obsidian. The only command is
  `/start` (what the bot does); `/status` is a debug view in no menu (owner, 2026-11-17: no commands, everything is
  text; the ideas list is gone, "create a task in Obsidian" replaces it).

Nothing else is sent: no per-edit or per-agent noise (owner, 2026-11-17). The owner picked the compact look B3:
the question bold, "project · kind · age" small under it; since 2026-12-01 a small «спрашивает чат «<sidebar title>»» line
above it, so a chat's question is never read as the assistant's (C35); since 2026-12-28 the question again right above the buttons
when the context is over 400 characters (C67). An answered message collapses to one grey line
"question — answer", kept rather than deleted so history scrolls back easily; its pictures go with it.

## One message

Since 2027-01-01 (C73) a question is one message whatever it holds: its pictures in one grid on top (the owner's pick, 2027-01-01:
today's look, the options' in their order, the rest) and a line that names them («По порядку: как сейчас, 1, 2»), the question in bold, its details, each option with its name and the words the
chat gave it (`description` of a dialog's option, `line` of a box's button), in a long message the question again, one line that says what to do («👇 Нажми вариант…», or «✍️ Кнопок нет…»), the buttons. Options marked 1, 2, 3 or A, B stand in that order, the
chat's pick has a ⭐ in place of "(Recommended)". With pictures it is a rich message (`sendRichMessage`): an album takes no buttons and
a photo's caption ends at 1024 characters. Local files go as `attach://p0`, in the form itself; the Bot API page says nothing of that, the live
bot took it and kept the pictures on an edit that names their `file_id` (`media` in the ask file) [M151]. Refused: the question goes alone at once,
then each picture in reply to it. An upload that failed: the next try, five minutes on, sends the question without them.

Which pictures: `tools/skills/inbox/pictures.mts`, no model. A group (pictures sent in a row with one caption) belongs to a question that
names a file, has options with the marks or words of the file names (`1-cards.png`, `hub-v2.png`, `grand-A.png`, `fox.png` for "Fox"), or
shares words with the caption; the marks are compared over the whole turn, so looks sent in two calls count together. When no group does, the last one goes if the question speaks of a picture or a look. `0-now`, `before`, `сейчас` in a name is the look as it is today.
The rest stays on the computer, and `push.jsonl` says how many of how many went.

## Who does what

| Part | Where | Cost when idle |
|---|---|---|
| Poll, taps, replies, /start, /status, collapse | `tools/hooks/telegram.ts`, inside the hook engine (`$.http.fetch`) on every chat's own 1 s timer, or in the watcher (below) | one long poll (20 s) at a time across all chats; one file read per chat per second |
| Ask message (text, buttons) | `tools/skills/inbox/core.mts` `phoneAsks`, `pictures.mts`, `render.mts` `phoneHtml`, `phoneKeyboard`; sent by `notify.mts ask` | only when an item is due |
| Finish, needs-you, error | `notify.mts` hook mode (armed chats only) | none: no marker, no node |
| His free message, of any kind | the poller saves it whole (`telegram/inbound/<update>.json`, field `raw`: text, photo, album part, voice, audio, video, video note, animation, sticker, document, location, venue, contact, poll, dice, forward, reply, quote, edit; a reaction of his too) before the offset moves, so no update is dropped. `inbox.mts telegram` (`tools/skills/inbox/tg-turn.mts`) then downloads the files (`getFile`, up to 20 MB; larger is said so) to `telegram/media/<message id>/`, turns a voice note or video note into text (ffmpeg, then the owner's local speech-recognition program (`bench` mode), `telegram/voice.json` or `TG_VOICE_EXE`/`TG_VOICE_MODEL`; missing: "not transcribed", the file is kept), waits ~1.5 s for the rest of an album, and runs one lean `claude -p` turn (below). Never a prompt into the inbox chat or any other (2026-11-18: five chats in two days) | only per message |
| Memory and cost | `telegram/log.jsonl` holds both sides with Telegram's message ids (`notify.mts` appends what the bot sends). A turn's prompt carries only the new messages, the one replied to and what the session has not heard (about 6.5k characters at most); the rules sit in a fixed system prompt. One long-lived session per account (`telegram/state.json`), resumed every turn, idle for 3 days or past `INBOX_TG_CTX_MAX` (100000 tokens) it writes a short memory and a new session starts from it. Flags: `--setting-sources user --strict-mcp-config --disable-slash-commands --system-prompt … --tools Read,Glob,Grep,Bash,PowerShell,Write,WebFetch --permission-mode auto --output-format json`; User settings stay loaded on purpose: his permission deny rules and the plugin guard hooks apply in the turn, which has Bash and PowerShell (checked with a real run: a discard in a shared tree refused, a denied command refused; with no settings both ran). His CLAUDE.md files stay out (`CLAUDE_CODE_DISABLE_CLAUDE_MDS`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY`), and `MAKARASTY_TG_TURN` stops the poller starting inside the turn. First call measured 14.6k tokens with the seven tools and user settings (19.6k with his CLAUDE.md, 10k with no settings; the plain `claude -p` was 54.8k) | per turn |
| Accounts and limits | `inbox.mts account add <name>` (he runs it once; `claude setup-token`, the token kept in `accounts/<name>.json`, readable by him only), `account list`, `account remove`. A turn runs on `main` (the CLI's login), on a usage limit on the next account in the order added; the limited one is skipped until its reset time. "на dev2: …" runs on that one. The reply says which account answered when it is not `main`. Every account limited: one message with the earliest reset, the messages stay pending, the poller (`telegram/retry-at`) runs the turn again after the reset | none |
| A turn that fails | never marks a message done without a reply that reached Telegram. A limit waits for the reset; a crash or timeout is retried once quietly, then he is told (its own text for limit, timeout, crash); the produced answer is kept in the message, so a send that fails is retried without asking the model again (a crash or a mid-turn limit gets a retry note in the prompt); a reply that could not be sent is retried with a growing pause, for 48 h at most; all accounts limited for 48 h drops the message with one note; a failed turn saves no session; downloads and transcripts are kept between tries, media gets 100 s and the model the time up to 330 s, and retry-at stays set until the run has finished. Anything a message carries (link text, poll, venue, names) is put on one line, so it can never look like his own words; the lock is one file whose time inside decides, for the poller and the turn alike | none |
| The computer was off | first poll after a gap over 1 h: one silent line "Компьютер был выключен N ч"; over 23 h the older line (Telegram keeps updates a day). What came meanwhile is answered normally; each message carries its time, and the model is told when it is hours old | none |
| Files, screenshot, typing | `notify.mts file <path>` (photo, video, voice, audio, animation or document by extension, `--as` overrides; 50 MB), `notify.mts screenshot` (every monitor, Windows), `notify.mts typing` | only when the model calls them |
| "❔ Подробнее" | Haiku via `$.model.complete`, only on the tap | only per tap |

Files: `~/.claude/makarasty/notify.json` (token, chat), `~/.claude/makarasty/telegram/` (layout in the header of
`telegram.ts`). His taps and messages count as his word, like typing (owner, 2026-11-17): a `[Telegram]` prompt's
quoted lines are read by push-guard and the start consent, and nothing else in that prompt is.

## The watcher: answering with no chat open

The chats poll only while one is open. `inbox.mts scheduler on` (Windows, his explicit yes: a persistent change) adds a
resident node process that runs `telegram.ts` unchanged with a node stand-in for `$` (`tools/skills/inbox/watcher.mts`;
session id `watcher`, the same lease). Chosen over a Windows service (session 0: no screenshots, wrong profile), a
one-shot task per minute (up to 90 s late, a process each minute), a Run key or Startup shortcut (no restart), a
VBScript launcher (being removed from Windows) and a webhook (needs a public address). Measured 2026-11-19 on this
box: about 61 MB for node plus 10 MB for the hidden console, 0 ms CPU over 20 s idle.

- Task "makarasty Telegram watcher": at log on and every minute; `IgnoreNew` makes a running watcher skip the minute,
  so that trigger is the restart (RestartOnFailure fires only when the launch itself fails). Interactive session,
  `ExecutionTimeLimit PT0S` (the default kills at 72 h), priority 5 (the default 7 is below normal and the headless
  Sonnet would inherit it), no battery or idle stops. Action: `conhost.exe --headless node <config>/makarasty/bin/tg-watch.mts`;
  no window, and every process it starts shares that hidden console.
- `tg-watch.mts` is copied to the config dir, so the task never names a plugin version; it finds the plugin where
  Claude Code loads it (a folder marketplace in place, else the install cache) and runs nothing when it is disabled.
- `watcher.lock` ("<pid> <ms>", touched every 10 s): one watcher per config dir; a lock untouched for a minute is dead.
- Exits for a fresh start: the plugin moved (update) or its version changed (loaded in place, it never moves), a tick ran 3 min, or 120 ticks failed in a row; a clean exit
  writes `polled` = `0 watcher`, so a chat takes over at once; an exit for new code keeps the lease a minute for the next watcher and starts the task again itself (`startAgain`), not at the next minute. Inbox off: it idles and holds no lease.
- Each Bot API request has a 30 s limit (node's own would wait 300 s for headers after sleep or a dropped network).
- "❔ Подробнее" in the watcher is a `claude -p --model haiku` with `--safe-mode --tools "" --strict-mcp-config
  --no-session-persistence` in an empty temp folder: the engine's call has no tools either, and the prompt is another
  chat's text. About 3 000 tokens and 3 s (measured 2026-11-19); it is paid by the CLI login, like the headless inbox,
  and on a limit or a dead login it takes the next account added with `inbox.mts account add` (2026-12-15).
- `watcher.log` beside the lease: start, stop, failures; the token never appears in it. `inbox.mts scheduler status`
  shows the task, the watcher, the lease and the last good poll.
- `notify setup` dates `polled` 16 min ahead while it waits for the Start code, so no poller takes the code as a message.

## Edge cases

Network and Telegram
1. Network or Telegram down: no offset move; the next tick retries. Node-side sends keep their marker (flushUnsent).
2. 429: waits `retry_after` (engine up to 5 s, node up to 10 s), once.
3. HTML Telegram cannot parse: the same words once as plain text. A text with a table goes as a rich message
   (`sendRichMessage`, or `rich_message` in an edit; `render.mts` `tgText`); refused with a 400, the table goes as lines.
4. Over 4096: fields are cut as plain text before escaping; a long answer shows its head and folds the rest into an
   expandable quote, 3800 at most.
5. Editing a message over 48 h old, or deleted: the edit fails quietly; the ask still closes.
6. A late `answerCallbackQuery`: it is sent first, before any slow work, so the spinner stops at once.
7. Token revoked or bot blocked (401/403/404): the poller waits 10 minutes; no loop of failures.
8. Computer off over 23 h: one line says older messages were lost (Telegram keeps updates a day).
Restarts and concurrency
9. Two chats poll at once: `polled` is claimed ("<ms> <session>") and read back; only the writer polls.
10. The same batch twice, or a crash before the offset: `seen.json` (the last 300 update ids), written before effects.
11. A half-written offset: `offset.bak` beside it.
12. Messages that arrive while a headless run is busy wait in `inbound/`; the next round takes them as one prompt.
13. Whether an inbox chat runs does not matter: the headless inbox always answers.
14. The headless session is resumed until it has been idle 3 days or outgrows `INBOX_TG_CTX_MAX` ("Memory and cost"
    above), then a new one starts.
15. A run that failed or timed out: a short "не получилось ответить".
16. Headless already running: a lock (10 min stale); a run takes what arrives meanwhile, up to three rounds; a 5 min
    timeout says so.
17. A plugin update moves `${CLAUDE_PLUGIN_ROOT}`: nothing on disk is keyed by it.
Environment
18. Each config dir is its own setup; one dir serves every account that shares it.
19. A second computer on the same bot steals updates from the first: run setup there with a new bot.
20. Inbox off: no timer, no poll. `/status` then goes unanswered until it is on.
21. `NOTIFY_TELEGRAM_API` (tests) is honoured only for 127.0.0.1/localhost: a repository's env cannot redirect the token.
Security
22. Only his private chat, from his account, not forwarded; anything else gets no answer at all.
23. Everything sent passes the secret-shape redaction; the explanation goes out only when he taps for it.
24. A tap is an index into the ask on disk; an unknown or closed ask answers "уже закрыто" and loses its buttons.
UX
25. Answered on the computer, gone, or past 12 h (inbox `STALE_MS`): collapsed with that reason.
26. A second tap on an answered ask: "уже закрыто".
27. A voice note, sticker or picture without a caption is taken like any message ("His free message" above).
29. A dialog of several questions: one ask per question (`q`, `of` in the ask file); a tap or reply records its pick
    in `telegram/partial/<item>.json`, collapses that message, and the last one answers the item with the whole map.
    Each has "⏭ Later" (`later`, callback `s`): it answers that question with "later, go on with the rest", so the
    picks he made are not held back by one he cannot answer yet (owner, 2026-11-27). "Later" on every question sends
    nothing: the dialog waits on the computer. Picks of a dialog left half answered reach the chat with the next prompt
    he types there (inbox.ts `phonePicks`; each pick once, `<partial>.told` lists them; a "Later" is never told).
30. The headless turn runs with `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`: `claude -p` waits for its background tasks,
    so one started there held the answer and "typing…" until the kill (2026-11-18). Long work goes to a started chat.
31. A run busy with an earlier message: a new one gets a silent "in the queue" line; what is left after a run is taken
    by a new detached run at once.
32. A chat started for a Telegram message: the run writes his messages to `inbox/said.jsonl` with `via: telegram`
    (the inbox chat's capture does too), and `start`'s consent takes such a line with no start verb: a message to the
    bot is the ask. One message, one start, as for typed prompts.
33. Long work from the phone is a job, not a started app chat (that needs the inbox chat to drain the queue and send the
    brief): `inbox.mts job` writes `inbox/jobs/<id>.json` and runs a detached `claude -p` in the folder (3 h cap, model
    and effort as asked); its final message goes to Telegram, a failure as one line. Once `-p` has ended (never before:
    two writers break a session) it opens in the app as a chat of the same name (`claude://resume`, the window flips
    back to the chat it showed); `inbox.mts job-open <id>` does it for a job that ended without.
Watcher
34. No chat open and the watcher off, or the computer asleep: nobody polls; Telegram keeps updates 24 h (8).
35. The watcher dies mid-reply: the hidden console lives until that reply's processes end (at most about 7 min), and
    `IgnoreNew` holds the minute trigger until then; an open chat takes the lease after 30 s meanwhile.
36. A chat on an older version that ignores `polled` gets 409s beside the watcher, as beside any other poller (9);
    it stops when that chat restarts.
37. The watcher runs headless turns with the Task Scheduler user environment, not the app's: `CLAUDE_CONFIG_DIR` is
    passed to it with `--config`, and the CLI login in that dir pays, as for every headless turn.
Answers in his own way
38. A plain message, not a Telegram reply, while questions are open (owner, 2026-11-27: he answered by writing his next
    message, and the question stayed up): Haiku gets the open asks (the latest eight, each with its project line,
    secrets blanked) and the message, and answers only `ANSWER <n>` lines, `NONE` when unsure, `MORE` when the message
    also asks for something. The answer is his whole message, or an option only when the whole message is that option
    ("sqlite" → "SQLite"; "Да, но сначала бэкап" goes whole): the record is his words or his option, never the model's.
    Hits on asks of two different items answer nothing and he is asked to reply to the right one (a bare "да" could
    approve the wrong chat's push). `MORE`: the inbox does the rest, told the answer already went to its chat. No match:
    the inbox as before. A message starting with `/` or ending in "?", or no open ask: no model call. A failed call
    answers nothing. The poll waits for the call (up to 30 s; about 3 s in the watcher) before the next update.
39. A multi-select question (`multi`): a tap ticks or unticks (`sel` in the ask file, the keyboard redrawn), "✅ Done"
    (callback `d`) sends the ticked labels joined by ", ". Until 1.20.37 a one-question multi-select had no buttons and
    one of several took a single tap.
41. A box's answer enters its chat within a second or two of the tap (`inbox.ts` `soonTick`: one look a second at the time of
    `answers/`); a chat in the middle of a turn takes it when the turn ends. Until 1.20.223 it waited for the 15 s tick [M150].
42. A question written only in a reply's text gets its buttons from its words (`core.mts` `proseOptions`), and a box that offers
    less than its question ("1, 2 или 3?" with two buttons) gets the rest (`boxOptions`). A question that asks for free words has none.
43. A background task's notice or another chat's message starts a new turn in the asking chat: his answer still goes there, and a
    question not yet sent still reaches his phone. Only his own typing in that chat, a mute, the archive or 12 h stop it.
40. Asks saved before 1.20.37 have no `multi` or `later`: their taps work as before, and `s`/`d` on them are "closed".
28. Until 1.19.63 `inbox.mts telegram` sat after the item-id check and exited "needs an item id": no free message was
    ever answered with the inbox chat closed. The inbox selftest now runs it.
