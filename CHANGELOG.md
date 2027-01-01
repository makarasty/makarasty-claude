# Changelog

## makarasty-tools 1.20.226 — 2027-01-01

- **Under the grid a line says what its pictures are:** "По порядку: как сейчас, 1, 2, ещё" (owner: «Добавить»). A picture with no number drawn in it was
  known only by its place. No line for one picture, or when nothing ties the pictures to the options.

## makarasty-tools 1.20.225 — 2027-01-01

- **The pictures of a phone question stand in one grid above it** (owner's pick of three looks, «2, сеткой»): today's look first, then the options' in their
  order, the rest last; a tap opens one. The text and the buttons follow. With each picture at its option (1.20.224) the same question was 1.7 times as tall [M151].

## makarasty-tools 1.20.224 — 2027-01-01

- **A question comes to Telegram as one message** (owner: «я не сразу понимаю, что мне делать … картинок он присылает в разы больше»): the question,
  each option with its own picture and description, a line that says what to do, the buttons. Until now up to four pictures came first, each its own
  message with the same long caption, and the descriptions did not come at all.
- **Only the pictures the question is about are sent.** Any question of a turn took its last four, a deletion or a deploy too: 7 of 31 [M151]. Each is tied to
  its option by the number or letter in its file name ("0-now" is today's look); the same picture twice goes once.
- **Options stand in the order of their numbers, the chat's pick has a ⭐,** only the question itself is bold, buttons are no longer squeezed four in a row.
- An answered question folds into its one line together with its pictures. What a box says under each button (`line`) reaches the phone.

## makarasty-tools 1.20.223 — 2026-12-30

- **An answer from the phone enters its chat at once.** A box's answer waited for a 15 s timer, 8 s on average; the chat now looks every second [M150].
  A chat in the middle of a turn still takes it when the turn ends. Chats already open need `/reload-plugins`.
- **The Telegram watcher restarts itself after a plugin update.** It waited for the task's minute trigger, and a tap made then waited with it.
- **A tap on "Подробнее" no longer holds the taps after it** while the explanation is written, and a late explanation does not reopen an answered question.
- **Questions come with answers to tap.** 14 of 76 had only "Подробнее"; now numbers ("1, 2 или 3"), "или" after a colon, plans of several steps and
  "напишите «готово»" give buttons. A box with fewer buttons than its question gets the missing ones; the raw word "archive" is no button any more.
- **His answer is no longer dropped because the chat woke by itself.** A background task's notice counted as "the chat went on", and five answers never
  arrived. Such a question also reaches the phone now. Why an answer was not sent is said in his language.
- A phone question open at a plugin reload or a restart is still sent.

## makarasty-tools 1.20.222 — 2026-12-30

- **ask-guard: no chat asks whether to archive it.** The app's own prompt has a finished chat ask that; three did in three days, two were answered «Нет» from the
  inbox and one stood as a blue mark. The closing box and a question in the last line are sent back to drop it, so it reaches neither the inbox nor the phone.
  Naming another chat to archive still passes. `catch-up` no longer asks it either.

## makarasty-tools 1.20.221 — 2026-12-30

- **handoff: cloud runs start with no connectors.** The merge train sets `clear_mcp_connections`; `cloud.md` says how to start many runs with a chosen model, and that
  about 30 run at once on one account while the rest wait for a place [M149].

## makarasty-tools 1.20.220 — 2026-12-30

- **inbox: `account.mts`, work on another account from any chat.** `run` starts a headless session signed in to that account and prints its answer; `say` goes on
  with it; `list` shows the accounts; `setup` prepares a new one, with one sign-in by the person. No window, no second chat, no click: a start took 1 s where the
  chat made through the app waited 93 s for its first message [M149]. The mailbox and `start` stay for chats in the app's windows.

## makarasty-tools 1.20.219 — 2026-12-30

- **handoff: a cloud merge commit names the owner too.** Counted in LifeLines on 2026-12-30: 9 merge commits of 2026-12-29 had no `Co-authored-by`,
  because `git merge --no-edit` leaves it out; rule 4 of the cloud brief now says so.

## makarasty-tools 1.20.218 — 2026-12-30

- **New skill `catch-up`** («кетчап», "catch up"): an old chat checks each of its open items against the repository and the other chats of every account,
  says whether it is still needed, and goes on with what is left. Without it a chat retold its old plan as the state of things [M148].
- The idea is Theo's `catch-up` (t3dotgg/tstack, MIT). Kept: "still needed?" first, clear evidence before dropping. Changed: it looks into other chats, and
  closing, pushing and archiving wait for the person's yes. Built on the scripts of `history` and `unfinished`; no new script.

## makarasty-tools 1.20.217 — 2026-12-30

- **inbox: a mailbox between chats, `inbox.mts send <chat> <file>`.** The plugin in the target chat enters the message between turns, once, with the inbox
  on or off; it says which chat wrote it and never counts as the person's word. Muted chats get nothing; the inbox chat still sends only on his word.
- **`inbox.mts start … --brief <file>`** keeps the first message with the start and retries a queued start by itself. A chat just started on another
  account is parked by the app until its first prompt, so `SendMessage` does not see it and a plugin's prompt only queues there [M147]: another running
  chat of that account hands the message over with the app's own `send_message`.
- Live: a letter into a running chat arrived in 5 s, and a hand-over between two test chats in 2.6 s. A never-prompted chat on another account got its first message through a second chat of that account (93 s, once).
- `coordinate.md` has a table of which way reaches which chat; its "then SendMessage" after a start was wrong.

## makarasty-tools 1.20.216 — 2026-12-29

- **handoff: writing to a running cloud chat without Remote Control**, with `claude -p "<text>" --cloud <id>`; `/model` sent that way switches its
  model. Tried on a finished LifeLines cloud chat: the message was answered, and the chat went from Opus 5.6 to Sonnet 5.6.

## makarasty-tools 1.20.215 — 2026-12-29

- **handoff: a merge train for finished cloud work** (`train.md`, `train.mts`). It joins the ready branches without a checkout, starts the review, the
  checks and every test part at once, and waits for verdicts on that exact commit. Ready code had waited 92-103 minutes for the main branch; two trains
  took 16 and 17 [M146]. Settings per project in `~/.claude/makarasty/trains/`.

## makarasty-tools 1.20.214 — 2026-12-29

- **budget-guard lets a second heavy run start when 12 GB of RAM is free**, and says how much is free when it refuses. It never looked at the RAM: 471
  refusals in 14 days, a small project waiting for another project's tests [M145]. Windows only; where the amount is unknown it refuses as before. Two
  runs started in the same second both see the free RAM.
- **object-guard: a command that holds `[object Object]` is not run**, and the refusal says how to write it. A REPL script had put a number into
  `${{raw: n}}`, which takes a string: three checks never started and an agent was left waiting hours for their logs. 43 such commands in two days, all
  refused in a replay, and none of 28 that hold the word as text [M145]. `MAKARASTY_OBJECT_GUARD=off`.

## makarasty-tools 1.20.213 — 2026-12-29

- **`inbox.mts interrupted` finds the chats a power-off cut while only their background work ran.** After the power-off of 2026-12-29 it named
  1 of 4. In a Code Mode chat the text of a background start is empty, so the ids now come from the tool's own result. A report counts as given
  only when the chat got it: one still queued at the power-off does not, nor does an agent that another agent's message woke again.
- A turn he stopped himself is no longer listed as cut. Not covered: a chat that waited only on a Monitor.

## makarasty-tools 1.20.212 — 2026-12-28

- **root-guard: no folder in the wrong place** (owner: «чтобы их нельзя было так криво создавать, а если создал криво, то уведомлять»). A
  `mkdir`, `New-Item`, `git clone` or Write that would make a new folder at a drive root is refused before it runs. What a script leaves by
  itself at a drive root, in the home folder or under a mangled name (`[x.u.slice(0`, `{if(i`) is seen by listing those folders before and
  after the command, and the chat that ran it is told to clean it. Found on this machine: `C:\cases\999739989\info`, a page address a script
  took for a path. Not seen: what a background command makes after its call has returned. `MAKARASTY_ROOT_GUARD=off`.

## makarasty-tools 1.20.211 — 2026-12-28

- **A rule's verdict no longer mistakes chance for a result.** With 2 runs a prompt `rules.mts --evals` said "pays" or "hurts" of a text compared
  with itself in up to half of the rounds; now a verdict without a `?` is chance in about 3% at most [M144]. Of 40 saved "pays" 6 stay firm.
- **`--regrade` in `rules.mts` and `ab.mts`**: saved replies scored again after a check is corrected, with no paid run. Checked files are saved whole
  (300 characters before).
- `ab.mts` shows every prompt, not only the total, compares each arm with the first one, and says "mixed" when a better total hides a prompt that
  broke. A prompt marked `heldOut` is counted apart.
- A run lost to an outage is no longer a failure of the text; one stopped by its budget or time limit still is.
- The forge skill: hold back a third of the prompts, read the failed replies before changing the text, one confirming round of a size fixed before it.

## makarasty-tools 1.20.210 — 2026-12-28

- **A question on the phone stands right above its buttons** (owner: «нужно нажать «да», «нет», но я вопроса не вижу»). Since 1.20.207 the
  words above a question asked in text are the chat's whole answer, and the question, only on the first line, was off the screen by the
  buttons. Over 400 characters of context it is written again before the last line. The whole stays under Telegram's 4096 characters.
- «да/нет» in the small line only when the buttons are yes and no; «Какой кружок?» with its own buttons says «вопрос».
- **A brief that does not say where it ends is sent with that line added,** not refused: 10 session starts and 15 subagents in 7 days failed
  on it first [M143].
- The "start it now" note comes only when the person asks for a session, not when they name one («отказы для запуска новых чатов»), and
  also for «запусти параллельный чат».
- Session rules: a bug a chat's own checks find in the work it delivers, and the next step of a given plan, are done, not asked.

## makarasty-tools 1.20.209 — 2026-12-24

- **Every page with questions has the microphone** (owner: «Какой-то чат это использует с улучшениями, какой-то нет»). The dictation
  program was looked up in the registry, and the Claude app gives some chats a private copy of it without that entry: their pages came out
  with no microphone and no word about it. A chat that sees the entry now keeps the path for the others, and report.mts refuses to build a
  question page without a microphone where OxiYapper is set up.
- **Question screenshots no longer land loose on the Desktop** (owner: «Это не должно так работать»). SendUserFile refuses a picture lying
  directly on the Desktop; pictures of a question go from the scratchpad into the chat, with one question under them.

## makarasty-tools 1.20.208 — 2026-12-23

- The Telegram watcher, when it restarts for a new version, keeps the poll for its next start: an open chat with the old code took it over and
  kept it.

## makarasty-tools 1.20.207 — 2026-12-23

- **Telegram shows formatted text and real tables** (owner: «он скидывает мне таблички … и оно не форматировано»). The words above a
  chat's question, an armed chat's last message and the explanation under "❔ Подробнее" went out as raw Markdown. They now go through
  the one renderer the assistant's answers use; it learned tables, links, nested lists and bold around code. A table goes as a rich
  message (Bot API 10.1, `sendRichMessage`), and as lines when Telegram refuses that.
- **A question written only in a chat's text has buttons** (owner: «там нет выбора, там есть только сам текст»): yes and no, the options it
  quotes, or the two sides of its "или". One that asks for free words says to reply to the message.
- **The text above such a question starts at the reply's beginning,** where the verdict is, with the long part folded; it was the last 700
  characters, cut mid-word. A question that starts with a date keeps its number ("10 декабря", not "декабря").
- A reply to a message with a table, and a message the person formats that way himself, reach the assistant with their words.
- The Telegram watcher starts afresh when the plugin's version changes: loaded in place its folder never moves, so it kept the old code.

## makarasty-tools 1.20.206, makarasty 1.18.37 — 2026-12-23

- **A report fits one screen** (owner: «огромная простыня текста … нужен конечный ответ, короткий, легко читаемый»). About 150 words, 250 for
  several topics, one small table at most, the checks in one or two lines, instead of the dashboard of 12-21, which kept the old length.
  Judged on 12 real answers in two rounds: about half the words, the judge preferred the short one in 11 of 12 [M142].
- **No text between tool calls.** The one «›» line per phase is gone: he reads only the final answer.
- **Fewer messages after the answer.** 263 of the 347 in 7 days were the push note at the turn's end. A push that needs no word is now named on
  the commit itself, while the turn still works (`push-wave.ts` `pushSoon`); the note at the end stays for a chat that ended without it.
- **Telegram gets the questions chats really ask.** A question on the last line of a chat goes to the phone like a dialog (76 in 7 days,
  none had been sent), and pictures shown in the chat in the same turn go before it, numbered. `MAKARASTY_PHONE_PICTURES=off` keeps
  pictures on the machine. Every push and every skip leaves a log line with its reason.
- **A small choice of looks is shown in the chat,** as pictures and one question, not as an HTML page (`report`).
- **Model and effort follow public benchmarks** (`docs/MODELS.md`, "Which model for which work"; `node scripts/model-bench.mts` prints them).
  Fable is used nowhere by default: at `high` it ties Opus 5.6 at 3.6 times the price. The design reviewer runs on Opus, the council seats Opus,
  Sonnet and Astra, a search that needs judgement goes to Sonnet at low.
- cloud brief: the short report shape, and what a cloud machine does have (Chrome, Postgres, Java).
- docs: the context window is 500K for every model (`docs/CONTEXT.md`).

## makarasty-tools 1.20.205 — 2026-12-23

- handoff to the cloud: every commit of a cloud session names the owner as co-author; the brief fills in the name and the GitHub noreply address.

## makarasty-tools 1.20.204 — 2026-12-22

- **A chat that waits for the person ends with the question** (owner: «странно то, что оно не предлагает мне ничего сделать, но
  говорит»). Most chats no longer get the app's end-of-turn box (`wrap_up`), and the report shape put «Чем проверено» last, so a
  need stood in a table cell or above the checks: 12 of 29 such finals since 12-20 asked nothing [M141]. The report
  text now puts it alone on the very last line, and `turn-end.ts` sends an answer back once when it names a need and does not ask it.
- **A buried question comes back.** When a later message of the chat (a finished task, another chat's note) ends without a question
  the person has not answered, it is repeated; their own message ends it.
- **The box's checks run without the box:** verify, leftovers, cards, the question's shape and the push wave read the last message,
  and a plain yes to a push question on the last line counts as the word for that push. `MAKARASTY_TURN_END=off` drops the new step.
- The Telegram assistant and its background jobs run with that switch: his phone gets only the last message of a turn, so a
  follow-up would have replaced the answer itself.

## makarasty-tools 1.20.203 — 2026-12-22

- **Comments on a choice page can be spoken** (owner: «добавь к мокапам голосовой ввод, чтоб я вводил голосом а транскриптил
  например OxiYapper»). A microphone button beside every comment field: press, speak, press again, and the words stand at the
  cursor, saved and copied like typed ones; Esc drops the recording. OxiYapper writes them down on this machine with its own
  model, language and dictionary settings (replace.txt is not applied: its `bench` command does not read it). When the helper is
  not running, the page says what to double-click and typing works; a recording whose words did not come is kept for the next press.
- `voice.mts` is the helper: 127.0.0.1 only, a key the page carries, only pages opened from a file, 20 MB at most, one job at a
  time, ends after 8 idle hours. report.mts starts it for a page with questions; `REPORT_VOICE=off` turns it off, and without
  OxiYapper pages are as before. Check: `node tools/skills/report/voice-selftest.mts`.

## makarasty-tools 1.20.202 — 2026-12-22

Harness audit for Opus 5.6 (Anthropic's prompt-audit and harness-audit guides, a scan of real chats, [M140]).

- **A subagent that compacts is told so as a subagent.** It got the main chat's rules (commit, push, ask the person) and the
  parent's transcript path, 85 of 85 seen since 2026-12-11. Now: its own transcript and the findings, claims, plans and
  comments texts only.
- **Guards know when nobody can answer.** A refusal that says "ask the person" tells a subagent to leave out that step and name
  it in the report.
- **The plan-shape note comes once per prompt**, not on every list update (453 notes in 117 sessions, [M123]).
- budget-guard counts `npm run verify` as a heavy run. An inbox explanation cut at its token cap is dropped. A Telegram job
  whose session ended failed or stopped is reported as failed. A brief that says "Finish with a report" says where it ends.
- **A literal `$1` in a skill or command survives.** Claude Code replaced it with the command's arguments, which broke handoff's
  filter for untracked files over 1 MB. All are escaped, and `ledger.mts` fails on a new one.
- Skill texts follow the owner's current rules: ship pushes without asking unless the push guard blocks it, handoff starts a
  fresh chat rather than a fork, the 500K relaunch is marked off everywhere, report names Side by side as the default view.
- Inbox morning resume: messages go before model and effort switches; chats he paused himself are listed for one word from him.
- Rule bench: a locked temp folder no longer loses the whole run; four cases whose checks were wrong are corrected
  (R002, R129, R130, R145); R020 retired, R163 looks where its text lives now.

## makarasty 1.18.36 — 2026-12-22

- Opus 5.6 and Sonnet 5.6 have their roster and price rows, so `fleet-analyze` prints no PRICE GUESSED for them.
- Opus coders run at `medium` in every table. Compaction at about 367K is named for all current models; the 700K and 850K marks
  apply only where a 1M compaction window is set.
- `fleet-run`: the doc reader's `$0` is escaped (it became the brief's path and awk failed); workers open with Read what they
  change with Edit. Triage reads only numbered findings, the reviewer can stop its own background runs, and fleet-plan and
  fleet-call no longer switch unslop on for every chat.

## makarasty-tools 1.20.201 — 2026-12-22

A security review of the whole plugin. Every fix below had an input that showed the hole, and has a test unless it says otherwise.

- **Words that were not his counted as his.** A line break inside another chat's phone question could start a line with `> `,
  which the Telegram turn reads as the owner's own words («> push to origin main»). Text pasted with its own
  `</pasted_content>` tag ended the paste early, and the rest gave start and push consent. Both now stay what they are.
- **Guards read past what a shell ignores.** An apostrophe in a comment or in `$'it\'s'`, and a `<<EOF` inside a comment,
  hid the command on the next line from git-guard, delete-guard, kill-guard and push-guard. `git rebase -x` and
  `git bisect run` hand their command to git-guard. push-guard sees `gh repo create --push`, a push that `push.default`
  sends to another branch, and a `cd` into the folder that keeps his answers. A branch name with shell characters is no
  longer offered in a command.
- **Guards that ran out of time let the line through.** Padding a line with 100 KB of digits, redirects or `git` words cost
  10-27 s; the same lines now take under 0.3 s. budget-guard waits 30 s for the process list, not 8: with no free RAM
  PowerShell alone took 4.7-13.4 s to start, so the guard gave up on the machine it is there for.
- **Secrets.** `scrub` masks npm, GitLab, SendGrid, Discord, Slack app and Google OAuth tokens, PGP blocks, the new GitHub
  installation tokens, a Telegram token inside an API URL, and passwords in more URL shapes. The snapshot hook no longer
  stores a key or password from the command line in its commit message. `codex` finds a private repo through a junction and
  from `.claude/CLAUDE.md`.
- **Files outside their folder.** Build cleanup follows no junction into another project, a crafted Gradle folder no longer
  points at the whole `~/.gradle`, a Steam id is digits only, `hold` deletes only inside its inbox, a Telegram file named
  `..` stays in its message folder, and a README picture card cannot name a path.
- **Report and walk.** An `svg` block in a report takes drawing elements only: `<meta>`, `<form>` and `<a>` could redirect the
  page or run a script. A line break in a recorded command no longer becomes code in a replay scenario.
- **A start the app refuses is a question to him** (`cards.ts`, docs/COMPLAINTS.md C61): seven sessions he had asked for were
  refused with «This has to be done by hand in the app», and the chat gave the work to subagents. The refusal now tells the
  chat to hand him ready briefs and ask; the session text no longer lets "find another way" cover it.
- The copied anti-slop rules link to their reference pages at the pinned release; five links pointed at files this plugin
  does not carry. `.txt` files arrive with LF endings on Windows, so the antislop pointer matches its text.
- Two flaky selftests (`inbox`, `shots`) and one hook test no longer depend on how fast the machine starts a process.

## makarasty 1.18.35 — 2026-12-22

- **Security review of the fleet scripts.** No shell line is built from a repository's file, folder or branch names any more:
  the evidence gate's git calls, the worktree links and the suggested contract line run or print them quoted. A finding id
  with a line break cannot write its own `repro:` command into a task, a task file whose name is no task id is skipped, a run
  folder whose path holds `$(`, a backtick or a quote is refused, and a hand-back never commits in a main checkout. `paused`
  names a worktree in its commands only when it is the worker's own, and `fleet-analyze` reads a run folder with a space. One
  pattern of the memory hook took 10 s on a crafted line.
- **Stricter checks.** The two browser probes are typed with the same strict set as the rest (it found 34 unchecked
  accesses). 29 lint rules outside the enabled categories are errors: code built from strings, prototype writes, import
  cycles, implicit types at a module's edge, reassigned parameters. TypeScript 7.1.2, oxlint 1.99.0, tsrs 7.1.0 (out of
  beta). The seven typechecks run side by side.
- `npm run upgrade --prefix src` moves the compiler, the linter and Node's types to their newest versions and runs the check.
- README and docs checked against the code: skill count, commands, guards, limits and file names that had moved.

## makarasty-tools 1.20.200 — 2026-12-21

`handoff` and `unfinished` pointed "chats read only to commit" at the `commit` skill, which 1.20.188 folded into `ship`;
both descriptions now name `ship`.

## makarasty-tools 1.20.199 — 2026-12-21

- **Codex stays out of private repos it was not pointed at.** A Kaguya pilot's ask with `--cwd` set to an empty
  folder answered by reading a patient-data repo's docs elsewhere on the disk: the private-repo refusal only looked at
  the folders it was given. Codex 0.179's permission profiles have a deny-read entry, but on Windows the unelevated
  sandbox refuses to run with it (and with a workspace-only read profile), and the elevated one's setup hung for
  minutes rewriting folder permissions in a probe. So `codex.mts` now finds the private repos on the Desktop and one
  folder below (CLAUDE.md or AGENTS.md naming patient, personal or customer data) and, for a run with tools without
  `--private-ok`, refuses a prompt that names one by path or folder name and tells Codex in its instructions never to
  open them. The second part is words, not a sandbox: a run that wanders anyway is not stopped. Selftest: 25 checks.

## makarasty-tools 1.20.198 — 2026-12-21

- **A handoff can go to the cloud.** The owner asked that «хендофф в облако», «продолжи в облаке», «давай работать
  в облаке» (and the Ukrainian forms) prepare everything so he only presses Start (2026-12-21). The `handoff` skill's
  description carries those words, and its new `cloud.md` says how: push only this chat's files, then either the
  app's "Continue in cloud" (`move_to_cloud`, this chat's own task) or a new cloud session (`start_session` with
  `target: "cloud"`, new tasks and several at once) with a self-contained brief; the owner's rules go along as
  `cloud-rules.md`, since a cloud VM gets none of `~/.claude` or the user hooks. It records what the two cloud
  sessions of 2026-12-21 showed: a start on a turn another session began is refused and becomes a card he clicks,
  the start result has no session id (the app's note brings it), `list_events` with limit 3-4 reads the report,
  `SendMessage` reaches the cloud one-way. The docs say cloud sessions draw on the same plan limits as local ones.

## makarasty-tools 1.20.197 — 2026-12-21

- **An Opus coder runs at effort `medium`.** On 2026-12-21 coder subagents on Opus took about half of the day's weekly
  quota, most of them spawned at `high`; the owner picked `medium` from a page of options and keeps Opus for UI work. The
  session text `economy` now names «or Opus medium» beside the Sonnet coder, `docs/MODELS.md` says it for every
  economy row, and his profile's Effort line says the same.
- **The relaunch at a context mark is off on the owner's machine.** A blind re-test on 4 real chats [M139] found that a
  handoff at 300K keeps the person's asks worse than Claude Code's compaction at ~368K (71 against 90 of 100) and saves
  no quota; he picked «Оставить только сжатие». `docs/CONTEXT.md` now says what runs on a 400K window and that the brief
  quotes the request short rather than every message; the README context line cites [M139].

## makarasty-tools 1.20.196 — 2026-12-21

- **A report of finished work is a dashboard.** The owner compared six ways to write the same three final answers (today's
  rules, no rules at all, middle, visual, short, Astra), then six named formats (BLUF, status card, bullets, dashboard,
  Astra's own) and picked the dashboard. The session text `delivery` now asks for it: verdict and his step first, the key
  numbers in one table row, a table было → стало, bars of █ in a code block for a number that moved, open items as a table
  with where each went, prose only for a why, «Чем проверено» as a table; a quick answer stays a line or two. On five
  held-out answers a blind judge picked it 5 of 5 with nothing he insists on lost [M138]. The length bound of the text in
  `gates.test.ts` goes from 1800 to 2150.

## makarasty-tools 1.20.195 — 2026-12-21

- **report: the right row of option tabs stays reachable.** With six options at 1440 and 1280 px the Left/Right tab rows
  overflowed, and `justify-content: flex-end` pushed the right row's first tabs past its left edge, where no scroll
  reaches; `check.mts` failed on clicking them. `page.css` now uses `safe flex-end`. Found on the answer-length comparison
  page (six ways to write one final answer); `check.mts` passes on it at every width, the report selftest passes.

## makarasty-tools 1.20.194 — 2026-12-21

- report: check.mts fails a page where an option's own name starts with a letter other than its badge («A: Presets…»
  under badge B), and selftest covers it. On 2026-12-21 the owner answered «вариант В» meaning badge B, whose name began
  «A:», so his answer pointed at the wrong option. Cyrillic А, В, С count as A, B, C.

## makarasty-tools 1.20.193 — 2026-12-21

- cards: a card the chat could not start (proposed on a turn a background notice began) now ends the turn with
  «Нажми «Start session» на карточке «…» выше: этот чат не может запустить её сам», in whatever message ends the turn,
  a Stop-hook follow-up included. On 2026-12-21 the line read «на карточке … прямо над этим сообщением», a follow-up
  became the last message without it, and the owner started the card himself not knowing he had to (C60). The sidebar
  mark for a waiting card is fixed in the stacklight plugin 1.0.6.

## makarasty-tools 1.20.192 — 2026-12-21

- codex: the words of a recording are not Astra's job; speech to text runs locally by its row in the owner's stack list
  (his own whisper.cpp app on the GPU). On 2026-12-21 a chat sent a voice memo to the skill, was refused by auto mode,
  then pip-installed faster-whisper and downloaded a 1.6 GB model already on disk; the local app did the same 300 s file
  in 7 s.

## makarasty-tools 1.20.191 — 2026-12-21

The report skill refuses decision pages that let a chat skip work. On 2026-12-21 the owner answered a LifeLines decision
page where only the recommended option carried a confidence level: «мне не нравится что оценка дана не всему, это
выглядит как лёгкий способ откосить от работы, нужно максимально убрать все такие лёгкие способы откосить от работы».

- **Every option is rated:** `report.mts` refuses a one-answer question where any option, today's state and the one
  advised against included, lacks `level: why`; a why that names nothing («уверен», one letter) is refused too. A step
  card whose options are its outcomes («Сделал» / «Не вышло») is the one exception.
- **The level is earned, not felt** (owner, same day, after the re-asked page: «увереность считаеться ужастно»):
  `levelProblem` reads the kind of evidence the why names. A measurement with its sample, a named file, a run (test,
  server, shots, recording, log) or today's screen can carry высокая; someone's words or a forecast at most средняя;
  «не измерено» / «не проверено» lowers one step, to низкая alone. A why with no kind, or a level above its kind, is
  refused («средняя: прогноз, не измерено» must be низкая). Added in a second commit of this same task.
- **Other easy outs refused, each with what to add:** a one-answer question with no recommendation unless every option is
  `вкус`; `вкус` on an option with a measured fact; a «what it changes» that only repeats the label or says «ничего не
  меняется» / «как сейчас»; a question about a look with no screen; a question whose words say something moves with no
  clip; a «Чем проверено» line that only says «проверено» / «тест прошёл»; a «Чем проверено» where no line names a
  command, file, link or number.
- **`check.mts`:** prints `all checks passed` only after a run at every default width; a `--widths` run ends with «passed at
  the asked widths only» and the widths it left out.
- `shots.mts` reports rate the revert option too; `record.mts` prints a level on it; SKILL.md, FORMS.md and the
  `unfinished` skill state the new rules; `selftest.mts` has a case for each refusal and its passing counterpart.

## makarasty-tools 1.20.190 — 2026-12-21

- budget-guard: a TypeScript language server (`tsc --lsp`) is no longer a live heavy run; one started by the tsgo-lsp plugin blocked every whole test run on the machine for hours.

## makarasty-tools 1.20.189 — 2026-12-21

A refusal at the end of a turn no longer brings the whole answer back a second time. The owner, 2026-12-21: «огромный кусок
текста… много воды… дублируется информация несколько раз», about the Helium audit answer, which he got twice: answer-guard
sent it back for one measurement id and the chat rewrote all ~850 words. Over 7 days, 37 label refusals drew the whole answer
again (444 words before, 514 after) [M137].

- **Changed lines only:** `gates.ts` adds `FOLLOW_UP` to the findings (routes), research (verify-guard) and label
  (answer-guard) refusals: he already sees the answer, write only the changed lines as a short follow-up. The label
  refusal no longer says «Rewrite it: open with the verdict…». A/B on two real answers: 848 and 898 words before, 59 and 182
  after [M137]. Test: `routes.test.ts` checks the line rides on the refusal.
- **Not shipped:** a "one screen, about 200 words" line in the session text halved answers on the tune set but won only 2 of 4
  held-out cases in a blind judgement and dropped checks the owner asks for; rolled back, the length is his pick [M137].
- `docs/COMPLAINTS.md` C59.

## makarasty-tools 1.20.188 — 2026-12-21

Four skills nobody ran go, and `commit` lives inside `ship`. Counted over every transcript on this machine,
2026-09-21..12-21: `docdrift`, `selfreview`, `tune` and `update` were never invoked, by the model or typed; `commit` ran 68
times up to 11-12, after which commits went through `ship`. The owner agreed to this cut on 2026-12-21 («да давай сделаем
все в лучшем виде») after a comparison with Anthropic's best-practice post of 2026-12-16 and the native features.

- **Removed:** `tools/skills/{docdrift,selfreview,tune,update}` and the `doc-reader` agent only `docdrift` spawned. They stay
  in git history; their ledger rows, README rows and routing cases went with them (the docdrift cases now expect no skill).
- **`commit` merged into `ship`:** its rules are `tools/skills/ship/commit.md`, read before every commit as before. A request
  that only asks to commit ("закоммить", "commit as me") is `ship mine --no-push`: this chat's files, no push, the subject
  line as the reply. Ship's description carries the commit triggers; routing cases that expected `commit` expect `ship`.
- Kept, though rare: `game` (3 uses, last 10-09) and `scrub` (2, last 11-20).

## makarasty-tools 1.20.187 — 2026-12-21

The phone gets only what waits on the owner. In the bot's log for 2026-12-14..21, 62 of 110 messages sent were the unasked
"✅ <chat> · готово" line after a turn of his own chats; 35 of those said "есть вопрос к тебе" ahead of the same question,
which then came again with buttons. The owner (2026-12-21): «в основном это не нужно, лишнее сообщение».

- **No finish line for a chat nobody armed.** `gates.ts` starts `notify.mts` at a Stop only for an armed chat; `finishLine`,
  the `"finishes"` key of `notify.json` and the `chat-facts.ts` hook that fed it (a `get_session` call on every turn) are gone.
  What still reaches the phone: an inbox question with buttons, and for a chat armed with "напиши, когда закончишь" its
  finish (silent), needs-you and error (with sound).
- Silent sends were checked live: `disable_notification: true` reaches Telegram and is accepted. Silent means no sound;
  Telegram still lists the message in the phone's notifications, so it was never invisible.
- Tests: notify-selftest's unarmed section is now one case (a titled chat of his ending on a question sends nothing);
  gates.test checks that no node starts for it.

## makarasty-tools 1.20.186 — 2026-12-21

Guard refusals in 14 days of the owner's chats (to 2026-12-21), each replayed through today's guard code. Of 524 distinct refusals,
171 no longer happen (git commit/push piped into tail, the old brief wording, the old push wording: fixed in 1.20.144 and since);
the rest were read for what the chat could not know before the first one.

- **Briefs that say where they end are sent.** 34 of 60 still-refused briefs closed with "When done, reply with ...", "and return a
  summary", "FINAL MESSAGE", "Hand back", "Max 1200 words" or «Ответ мне (последнее сообщение)»; `routes.ts` reads those as a finish line.
  A list of tasks with no output line at all is still refused.
- **budget-guard names the wait.** 76 refusals, 55 of them a second hit in the same session: the refusal now gives one background
  call that ends with the live run (`Wait-Process -Id <pid>` in PowerShell, a `tasklist` loop in Bash) instead of "wait for it".
- **kill-guard's `taskkill /T` refusal says how to find the children.** 53 refusals, mostly a chat stopping its own check server, whose
  retry killed the parent alone and left the port busy. Still refused; the message gives the `ParentProcessId` lookup and the multi-PID kill.
- **push-guard's transcript refusal says why a read was refused** (a line that names a transcript and also writes), and how to read.
- **Session rule:** in the shared tree or a `tmp/wt-*` copy git never discards (55 refusals: checkout --, --ours/--theirs, restore, rm -f,
  apply -R, branch -f), a worktree goes with prune (16), and a push runs alone in its own call (about 70 push refusals were the
  line's shape, not the target).

## makarasty-tools 1.20.185 — 2026-12-21

Two failures that repeated in 14 days of the owner's chats (to 2026-12-21).

- **The findings rule names the one file that applies.** It said "docs/FINDINGS-OPEN.md, else ~/.claude/makarasty/findings/<project>.md", and chats
  read the first in repos that have none (141 failed Reads, 57 failed Greps). The session text now carries the project's own
  `docs/FINDINGS-OPEN.md` when it exists, else the absolute `~/.claude/makarasty/findings/<folder name>.md`. The end-of-turn reminder
  (`routes.ts`) keeps the generic wording: it has no project lookup, and the session text already named the file.
- **New `path-guard`: an unquoted Windows path with backslashes is refused in Bash.** Git Bash drops the backslashes
  (`cd C:\Users\mky\x` becomes `C:Usersmkyx`), part of 210 file-not-found failures. The refusal says to write it with forward slashes or in
  single quotes; quoted paths, `\\`, comments and heredoc bodies pass. `MAKARASTY_PATH_GUARD=off` turns it off.

## makarasty-tools 1.20.184 — 2026-12-18

- **`codex`: Astra's limit is spent, not saved** (the owner, 2026-12-18: keep about 10% for pictures, a soft line). Asks and reviews
  stop at 90% of the 5-hour window and of the week, a picture may use the rest, and the week no longer has a pace limit. A chat may
  pass `--force` when an answer is worth more than that room, and says so.

## makarasty-tools 1.20.183 — 2026-12-17

- **New `council` skill** (the owner, 2026-11-20 and 2026-12-17, after the council skill in t3dotgg/tstack): Fable, Opus and Astra
  answer the same question about a plan, decision, screen or finished work alone, each from its own side; this chat checks every
  point at its source; a second round only where they split on something that changes the decision, no score loop [M83]. Astra's
  window is read first, and an empty seat is named in the decision line. Only when asked [M136].

## makarasty-tools 1.20.182 — 2026-12-17

- **`codex` runs Astra for every job, the native review included** (the owner, 2026-12-17). Sol, Terra and Luna run only when named with
  `--model`; a newer Sol is measured on the review bench before it is offered.

## makarasty-tools 1.20.181 — 2026-12-17

Astra (GPT-6.3 in Codex) is used more and for less of the limit (the owner, 2026-12-17: a strong model for analysis, review, UI,
sound and video, and the limit runs out very fast) [M135].

- **`codex`: a review in a repo with patient or customer data now runs.** It was refused, so one such repo got no review at all. The script sends the diff as text: source files only, e-mails, phones and ids masked, and Codex has no tools in that
  run. `--packet` asks for the same short form anywhere, `--head` takes a branch that is not checked out, `--path` narrows it,
  `--from` adds notes. Prompts and pictures are judged by the folder they come from, not only by `--cwd`.
- **An `ask` without `--cwd` has no tools at all.** One had read 1.27M tokens off the disk on its own.
- **`--audio` and `--video`:** Astra hears the recording and watches frames with the sound (`--clip`, `--frames`).
- **Defaults by measurement:** Astra at medium; the native review on Sol, which caught the same 7 of 9 known bugs for about two
  thirds of the points. `--model astra|sol|terra|luna` takes the newest of that family. `--made-up` lets mockups through in a private repo.
- **`review`** asks Codex on every diff with code, not only on state and guard changes; **`video`** has Astra listen to and watch the MP4;
  **`antislop`** takes one look by her at a finished screen.

## makarasty-tools 1.20.180 — 2026-12-17

- **A session card is its own question.** A chat that proposed a card on a turn it could not start it was told (1.20.119)
  to also ask «Запустить новую сессию?» in the end-of-turn box; the owner clicked the card and then still faced the
  question («спрашиваешь, запустить ли сессию ... по факту я запустил сессию»). Of 9 such asks since 12-09 he clicked the
  card in 6, and in 2 his answer still could not start it [M134]. Now `cards.ts` has the chat propose the card last,
  name it in the recap and the final line, and ask nothing about it; a wrap_up that asks about an open card, or does
  not name it, is sent back once. His words asking for a separate session (Russian, Ukrainian,
  English) bring a note on that turn only: start it now, its brief waiting for this chat's work. Docs: COMPLAINTS C58.

## makarasty-tools 1.20.179 — 2026-12-17

`report`: a day page of 10+ MB is read again. A report with many inlined screens (about 10 MB) made the next write and
`check.mts` fail with "Maximum call stack size exceeded": the lazy regexes that cut the page into sections, its meta and
its asks recursed on that size. They are cut by index now (`shell.mts`, `day.mts`); a self-test case reads a 12 MB day page back.

## makarasty-tools 1.20.178 — 2026-12-16

`report` section 7, the walk in the running app: strict work, and a screen built from the owner's mockup picks, stays open until
he has walked it by links in the app and said ok per stop (owner, 2026-12-16: he had pressed yes on the pictures of the Insurance
page and never saw it live). Mockups and the before/after page stay as they are. Two sentences in the session
text (`delivery`) and rule R167; a small fix still asks nothing. On four prompts, 6 of 12 runs passed without it and 12 of 12 with it [M133].

## makarasty-tools 1.20.177 — 2026-12-16

`report`: the page of the day («✅ Сделано — <date>») is one page. Each chat's report used to sit in its own frame 916 px
tall around 1,300 to 20,600 px of content, so every report scrolled inside the page and the chat name stood three times
(owner, 2026-12-15: he does not like the current «Сделано»). Now: reports and their changes in a list on the left, one
change at a time on the right with Back and Next, the answer row always in the window, and Accept recommendations, the count and
Copy answers for the open report. A page written the old way is converted by the next write; answers already given are
read from the old place. `check.mts` walks every change of a day page at each width and checks each report's answers;
the page shell moved to `shell.mts`. Less text on it (owner,
2026-12-16): one sentence above the picture, the rest and the confidence behind Details, «Recommended» on the button, the
story of a report folded under More, reports that ask nothing folded in the list. A pair of clips opens on the frame where
before and after differ most (`poster.mts`, needs ffmpeg; it used to open on two equal last frames) and Play starts from 0.
Answers follow a report to another day page.

## makarasty-tools 1.20.176 — 2026-12-16

`readme-art`: the `sidebar` style is redrawn after the owner's screenshot of the app on Windows 11 (ground, group head, grey
dot, shaded circles, the open Selawik font in place of Segoe UI). A PNG under 100 KB is no longer cut to 256 colours: that
turned the shaded circles flat while its own check still passed.

## makarasty-tools 1.20.175 — 2026-12-16

fix(report): `check.mts` failed a good page whose question has five options: at 1280 the options stack, and the ones not
shown read as moved and as not pressed. An element that is not drawn now has no place, and the pick check reads the
option on screen. A self-test case holds it (fails on the old checker).

## makarasty-tools 1.20.174 — 2026-12-16

The owner picked the README looks (fourth round): the sidebar for stacklight, her name alone for Kaguya, one big screen with
two small ones for makarasty. `readme-art` keeps only the `sidebar` style and gains its social picture; `turns`, `stadium`
and `scoreboard` are gone. Kaguya's and makarasty's styles live in their own repos under `docs/readme/style`. This README
opens with the picture and a comparison table; every cell's source is in `docs/COMPARE.md`.

## makarasty-tools 1.20.173 — 2026-12-16

New skill `readme-art`: README pictures from code (takumi-js, no browser), light and dark, as outlined SVG and PNG, with
the contrast, text size, overlap, file size and SVG safety checks run on every card. It ships four styles for the chat-title
plugin (`sidebar`, `turns`, `stadium`, `scoreboard`), their circles in the colours Windows paints 🟡🔵🟣🟠🔴 with. The styles
the owner turned down in three rounds are not shipped, and the skill now says why: few words, and the product itself, not a
world invented around it. First run in a checkout: `npm install --prefix tools/skills/readme-art`.

## makarasty-tools 1.20.172 — 2026-12-16

The separate chat-title plugin is named `stacklight` (own repo, `LiveProjects/stacklight`): the owner picked the name
himself, `shingo` was a chat's choice. The comments, README and `docs/COMPLAINTS.md` name it that way, and the review
bench's child env switches it off with `STACKLIGHT: 'off'` beside the older keys. No behaviour change.

## makarasty-tools 1.20.171 — 2026-12-15

feat(codex): a new `codex` skill runs OpenAI's Codex headless for a second model's view of a plan, a diff or a result,
Codex's own diff review, or a raster picture, paid from the person's ChatGPT plan instead of Claude's limit. On M112's
9 known bugs one Codex review caught 7 and part of an 8th, where this plugin's review catches 4.5 a run and its red team
5.5 [M132]. Its script (`codex.mts`, 19-check selftest plus `--live`) reads the limit live through `codex app-server`.
It refuses a run that would take the 5-hour window past 70% with the runs other chats have in flight counted, or that
puts the week more than 15 points ahead of its pace. It also refuses `review`, `--cwd` or `--image` in a repo whose
CLAUDE.md speaks of patient or personal data, and any prompt holding a live-looking key. Codex runs read-only, with no
network for its shell commands (dead proxy and core environment, measured), the person's Codex config ignored and its
skills catalog off (19.7K -> 13.4K tokens a call). `review` now starts a Codex review in the background, first round
only, for the diffs its extra finders match. The review bench takes a `codex` arm and `--with <earlier results>` to
judge a new arm beside stored reports. The secret patterns moved from `secret-guard.ts` into `tools/hooks/secrets.mts`,
which the hook and the skill share (hook tests: 862 pass). Routing (`route.mts`, Sonnet, makarasty-tools plus Kaguya,
one run a case): 12 new cases in `route-cases.json`; every "another model / GPT / кодекс" phrase and the background
picture went to `codex`, the Kaguya, readme-art, video and review near-misses stayed with them, and the two "draw an
icon" phrases got no skill (the model draws an SVG itself).

## makarasty-tools 1.20.170 — 2026-12-15

The separate chat-title plugin got its final name, `shingo` (own repo, `LiveProjects/shingo`; it was `chatlight`, and
`title-status` before that). The comments, README, `docs/COMPLAINTS.md` and the project CLAUDE.md name it that way, and the
review bench's child env switches it off with `SHINGO: 'off'` beside the older `CHATLIGHT`, `TITLE_STATUS` and
`MAKARASTY_TITLE_STATUS` keys (the plugin reads all four). No behaviour change.

## makarasty-tools 1.20.168 — 2026-12-15

fix(chat-facts): three defects in the phone finish line's facts, found in review of 1.20.165.
- A slow `get_session` answer from the turn start could land after the turn-end one and put the old title back; reads
  are numbered and an answer older than one already applied is dropped.
- Whose chat it is was read once and kept: a hub-started chat pinned later stayed "not his", an unpinned one stayed
  "his". It is now taken from every good read (no parent, or pinned); typing in the chat still makes it his for good.
- A composer prompt that another hook dropped set "he typed"; it is set only when the prompt really entered.
Three new tests in `chat-facts.test.ts` fail on 1.20.167 and pass now (862 pass, 0 fail in `claude plugin test tools`).
Note: `MAKARASTY_TITLE_STATUS=off` no longer stops the phone finish line (it did as a side effect of the old title hook
until 1.20.165); it stays so.

## makarasty-tools 1.20.167 — 2026-12-15

fix(report): the legend under the screens is sized by the most marks a screen has in any case, not only in the open
case tab. Switching from a case with 3 marks to one with 5 made the viewer 48 px taller and `check.mts` failed
"the case tabs moved" on two permissions mockup pages at every width. The scale reserve uses the same count. New
selftest check at 1920, 1440 and 1280: the legend keeps its rows on a case with fewer marks (237 cases pass).

## makarasty-tools 1.20.166 — 2026-12-15

The separate chat-title plugin got its final name, `chatlight` (own repo, `LiveProjects/chatlight`; it was `title-status`).
The comments, README, `docs/COMPLAINTS.md` and the project CLAUDE.md name it that way, and the review bench's child env
switches it off with `CHATLIGHT: 'off'` beside the older `TITLE_STATUS` and `MAKARASTY_TITLE_STATUS` keys (the plugin
still reads all three). No behaviour change.

## makarasty-tools 1.20.165 — 2026-12-15

The chat-title status marks (🟡 🔵 🟣 🟠 🔴) left this plugin for the separate title-status plugin (own repo,
`LiveProjects/title-status`). What `makarasty-tools` still needs from the old hook stays here, with no change in
behaviour.

- `tools/hooks/chat-facts.ts` (new): the phone finish line's facts for `gates.ts` `chatFacts()`: whose chat it is (`get_session`
  self once, no parent or pinned or typed in), its title without the mark, the wrap_up recap, whether it waits on him
  (a wrap_up ask or blocked, SendUserFile, an Artifact publish, a report or shots page built on the Desktop and not the day
  page alone), the turn length and its start. Main-loop events only, desktop app only.
- `tools/hooks/status-marks.mts` (new): `STATUS_MARKS`, read by the inbox, `compact-old`, `report.mts` and `day.mts`.
- Removed: `title-status.ts`, `title-status-label.mts`, `title-status-label-eval.mts`, `title-status.test.ts` (the plugin
  carries them now). `chat-facts.test.ts` holds the tests of what stays.
- `MAKARASTY_TITLE_STATUS=off` no longer touches this plugin; the review bench sets `TITLE_STATUS=off` as well, the new
  plugin's switch.
- `docs/LEDGER.json`, README, COMPLAINTS C36, C44, C56, C57 point at the new plugin for the mark parts.

## makarasty-tools 1.20.164 — 2026-12-15

A chat wrote its topic, «Insurance: mockups and fixes», as the chat name in its ask blocks; the owner copied the answers
and could not find which chat to paste them into (its sidebar title was «Хочу, чтобы ты проверил, задеплоили ли»).

- `report.mts` `build()`: takes the sidebar titles of this machine (`titles`) and refuses a page whose own chat or an
  ask block's chat is none of them; the colour mark is dropped from every chat name here, once.
- `report.mts` and `shots.mts report` pass the titles from the Desktop session records; with none (no Desktop app) any
  name still builds.
- `selftest.mts`: cases for a made-up `--chat`, a made-up ask block name, `--chat-id` with a marked title; the CLI cases
  run on an empty profile set so this machine's chats do not decide them.

## makarasty-tools 1.20.163 — 2026-12-15

A chat promised to commit «как только» another chat did, with nothing to wake it, and its 🟠 was right; other 🟠 marks
were wrong: hub relays that had passed the word on, and a chat whose own poll of another chat was running (owner:
«почему ты ждешь что-то без таймеров?», 2026-12-15) [M131].

- `gates.ts` `parallel`: a wait on another chat or event is a background poll with a time limit (`until …; do sleep 30;
  done` or Monitor), never only a promise.
- `title-status.ts`: a 🟠 label while the chat's own poll or Monitor runs (`isWaiter`: a shell looping on sleep, or a
  description that starts with wait / ждать / дождаться) shows 🟡; a dev server or a test run does not count.
- `title-status-label.mts`: a relay that passed his answer, retold a reply or listed busy chats is DONE, also when it
  says their reports come later; a promise to finish later with nothing running is STUCK.
- `title-status-label-eval.mts` reads a case file with a BOM (PowerShell's Out-File writes one).

## makarasty-tools 1.20.162 — 2026-12-15

Look variants for the owner point in different directions and keep today's functions: he scored a picked permissions
variant 3/10 because its rival was the same idea tuned and a Compare button had vanished (owner, 2026-12-15).

- report `SKILL.md`: a look's 2-3 variants differ in direction, not tuning, keep every function of today's screen
  (moved into a menu at most) and show the edge cases (one item and many).

## makarasty-tools 1.20.161 — 2026-12-15

A report page with one question no longer repeats it: the one-row summary strip and the "1 question, each with a
recommendation" line are gone, since the question's own table already shows the recommendation and the pick (owner,
2026-12-15, of the old pages: «Одинаковые блоки подряд», «Много текста»). Pages with two or more questions are unchanged.

- report `page.ts`: the strip and the count line only from two questions; `refresh` updates strip rows and Accept
  recommendations only when they exist.

## makarasty-tools 1.20.160 — 2026-12-15

Three more headless CLI calls take the next account when one hits its limit or a dead login, the way the Telegram
turn already did, so none waits for the CLI login to be switched by hand (owner, 2026-12-15: «Да, научи»).

- inbox `tg-accounts.mts`: the Telegram turn's account loop moves here as `onAccounts` (main, then the accounts added
  with `inbox.mts account add`, marks shared in `telegram/state.json`), with `fallOf` (a limit or a dead login read from
  the CLI's JSON, a 429 or stderr) and `cliOnAccounts` for one plain call. `tg-turn.mts` uses it; nothing else of its
  behaviour changes (tg-selftest 57 of 57). A success clears that account's mark.
- Its new callers pass `anyway`: when every account is marked, main is tried once all the same, so with no account
  added they behave exactly as before.
- handoff `compact-old.mts run`: `/compact` falls over to the next account; a limit written only into the transcript
  counts too. `check` no longer skips a signed-out CLI login once another account is added.
- watcher `complete` ("❔ Подробнее"): through `cliOnAccounts`.
- inbox `start`: the one-word CLI turn through `cliOnAccounts`; its failure note names the reason (limit on every
  account, timeout, the CLI's first stderr line).
- Tests: compact-old-selftest (20), watcher-selftest (16), inbox-selftest (205) each cover a fall-over and the
  no-account case.

## makarasty 1.18.34, makarasty-tools 1.20.159 — 2026-12-15

Helium's bundled uBlock Origin is off for every automated launch. Helium installs it as a component, so Playwright's
and agent-browser's flags leave it running: one background page per browser context, and on a fresh profile a reload
of the first page that aborted darkkitty's vitest browser run 2 of 2 times (imputnet/helium#2891). A template profile
with it off lives in `D:\tools\helium\automation` (outside the repo) and each launch takes a copy [M130].

- tools `lib/helium.mts`: `launchOptions(exe, headless, args)` launches the agents' Helium through that launcher when
  it is there, else as before; `report/check.mts`, `report/record.mts` and `walk/walk.mts` use it. Replay and the
  tests keep Playwright's own build first. report check passed on a real page with it, 12-15 s against 18-30 s; a
  two-route walk ran on a copy and left no browser.
- The `agent-browser-local` shim (outside the repo) gives each session its own copy, removed on `close`: one session on
  M129's page 977-1131 MB before, 587-599 MB after; three 3300-3374 against 1718-1779 MB. `state save`/`state load`
  carry a login as before.
- fleet: `browser_session_gb` 1.3 to 0.6, so `fleet.sh width` fits about twice the browser subagents; every `about 1.3
  GB` a session in the agents, commands, docs, README and hook messages now reads 0.6 GB [M130].

## makarasty 1.18.33, makarasty-tools 1.20.158 — 2026-12-14

The fleet's browser agents leave the desktop Browser pane for the agents' own browser: fleet-scenario,
fleet-design-eye and fleet-profiler each drive a headless agent-browser session of their own, so a browser task no
longer waits on a displayed pane, a frame gate or the operator, and several run at once. The owner, 2026-12-14:
«чтобы полностью переехать на вот этот браузер, и все использовали его, а не качали сторонние хромы». Measured on one
local app [M129]: 292-302 frames a second headless in every reading, three sessions at once included; the geometry
probes count the same defects as the pane at the same size, apart from the pane's scrollbar; about 1.3 GB a session.

- `agents/fleet-{scenario,design-eye,profiler}.md`: tools are Bash, Write, Read, Grep, Glob; a new "The browser"
  section (`agent-browser-local --session <name>`, `state load` for the login, no gate, retry the first EOF, close at
  the end); probes run with `eval --stdin < file`, element screenshots in CSS pixels, `set viewport`; the profiler
  compares arms in one browser only (LCP 316-492 ms headless against 512-604 ms in the pane, same page).
- `agents/fleet-naive-user.md` stays on the pane, the reason written there: agent-browser runs through a shell that
  reaches the code and the page source, and a first-time user may see only the screen.
- `commands/fleet-login.md`: signs in once and saves `.fleet/browser-state.json` for the browser briefs (`State:`),
  checked in a fresh session; `pane` as the first argument signs in the desktop pane for a naive-user check.
- Lane `pane` keeps its name and now means "needs a browser"; `fleet.sh width` sizes it from free memory over
  `browser_session_gb` (new in `calibration.json`, 1.3), in one chat too. `pane-serve` takes `"gate":"headless"`.
- Hooks: a paused or retired worker may still run `agent-browser-local --session <name> close` and nothing more
  (`hooks/run-dir.mts`); `hooks/fleet-memory.mts` refuses an agent-browser `open` once on a full machine, like a pane
  tab; `fleet.sh next`/`drained` tell a worker to close its sessions before the pane tab swap.
- Docs: `BROWSER.md` opens with which browser and scopes the gate, waves and screen sections to the pane;
  `LANES.md`, `ONECHAT.md`, `PROTOCOL.md`, `PULL.md`, `fleet-run`, `fleet-plan` and the rest follow.
- makarasty-tools `walk/replay.mts record` also reads agent-browser commands from Bash calls (refs from the last
  snapshot, eval heredocs and files, batch, set viewport), so a fleet-scenario walk can still be replayed: on a real walk of the new agent, 33 steps recorded, 20 replayed
  before the step that had failed in the walk itself. `hold` and `blindtest` follow (`fleet-login pane` for the blind
  user; hold's look in an agent-browser session).
- Checked: a Sonnet agent given the new fleet-scenario text walked five steps of a local site in its own session and
  closed it; wording A/B in M129 (new 3/3 and 3/3, old 0/3).

## makarasty-tools 1.20.157 — 2026-12-14

The agents' own browser (agent-browser driving the portable Helium) becomes the browser of the tools plugin's skills;
nothing here downloads a Chromium any more. The owner, 2026-12-14: «чтобы полностью переехать на вот этот браузер, и
все использовали его, а не качали сторонние хромы».

- `report/check.mts`, `report/record.mts`, `walk` (`config.mts` `chosenChromium`, `walk.mts`): the browser is
  `REPORT_CHROMIUM` / `WALK_CHROMIUM`, else `AGENT_BROWSER_EXECUTABLE_PATH` (the agents' Helium) when that file exists,
  before Playwright's own build or the ms-playwright cache. Playwright 1.65.1 drives Helium 159 headless with screenshots
  and video; report selftest 228 of 228, record selftest's real run and walk 66 of 66 pass on it (2026-12-14). Side fix:
  `WALK_CHROMIUM` used to apply only when Playwright's own build was missing. `replay.mts` keeps Playwright's own build
  first (Helium only when none is installed): 2 of its 24 live cases fail on Helium (an aborted navigation after the
  sign-in visit, a popup's write counted twice), cause not found.
- `report` section 6: before and after shots are `agent-browser-local --session <s> screenshot [<selector>]
  <dir>/NN-before.png`, a pixel capture saved straight into the folder; the pane receiver flow stays for a page only the
  pane holds. `ship` asks that report for every UI change (it said "with a pane at hand").
- `antislop` looks at the build and audits a running app with agent-browser (`agent-browser-local` for a local app).
- `verify-guard`: an `agent-browser` or `agent-browser-local` command counts as a check; its message names it.
- `blindtest` and `blind-user` stay on the pane, with the reason written where they stay: a blind user may see only the
  screen, and agent-browser runs through a shell that reaches the code and the page source.
- Outside the repo (this machine): `agent-browser-local` shim (its own headless Helium per session: a minimized shared
  Helium times out on every screenshot, a background tab stops animating), `AGENT_BROWSER_PIN_TAB=1` and the skills
  folder in the shared shim, the user variable `AGENT_BROWSER_EXECUTABLE_PATH`, and the global agent-browser skill.
- The fleet's pane lane (root plugin) is not moved here: it is its own subsystem and its own task.

## makarasty-tools 1.20.156 — 2026-12-14

Kaguya moved to her own plugin and repository (`LiveProjects\Kaguya`, https://github.com/makarasty/Kaguya, plugin
`kaguya@kaguya` 3.0.0, agent `kaguya:kaguya`); makarasty-tools no longer ships her. The owner, 2026-12-14: she and Sunup
are standalone plugins that install separately, mentioned here only by link, not bundled into this marketplace.

- Removed: `tools/agents/kaguya.md`, skill `kaguya`, `tools/hooks/kaguya.ts`, `kaguya-trigger.mts`, `kaguya-dossier.mts`,
  their test and selftest, and `docs/KAGUYA.md` (all live on in the Kaguya repo, with the measurements they cite copied
  into its `docs/MEASUREMENTS.md`; the entries stay here too). Her three rows left `docs/LEDGER.json` and the README
  table; rule R150 in the registry is marked stale with a pointer to her plugin.
- Kept: `title-status.ts` still leaves her own chat unmarked, now matching her role line wherever her plugin lives, a path
  with spaces included (`[^\n]*?` in place of `\S*`; a test with `C:/Users/John Smith/...`). `detach.ts` is unchanged:
  `wake_when_done` keeps her chat linked as before.
- README: a «Sibling plugins» section links Kaguya and Sunup; the local CLAUDE.md names both folders so work and audits on
  them go there.

## makarasty-tools 1.20.155 — 2026-12-14

Kaguya's answer comes back to the chat that asked her (`kaguya.ts`, skill `kaguya`, her role). The owner, 2026-12-14: the
asking chat handed the question over and never returned her answer. Her chat now stays linked (`wake_when_done`), the
asking chat is woken when she ends, shows her whole answer and says «Согласен» or «Не согласен: <fact>»; one objection
goes back to her and her reply comes back. One round, then both positions and where they differ: he picked this over a
debate to consensus, since chats that agree are why she exists and a model pushed to agree tends to concede.

## makarasty-tools 1.20.154 — 2026-12-14

A chat that waits on him shows its mark again, and a chat that only wrote test text no longer turns 🟣.

- **Kaguya's own chat is told by its first message, not its title** (`title-status.ts`): 1.20.153 dropped the mark from
  every title that starts with «Kaguya:», and work chats about her are named that way too, so «Kaguya: re-measure facts»
  showed nothing with his question open. Now her chat is the one whose first message holds the role line kaguya.ts writes
  («You are Kaguya. Read …/kaguya.md»), read at the turn start or, after a reload, from the transcript; her older
  «Кагуя: …» chats count as well.
- **A page is read from what the script printed**: a `report.mts` or `shots.mts` build sets 🟣 only when its output names
  a page on the Desktop. A command that merely carried those words (a heredoc writing a test) made this hook's own fix chat
  🟣 on 2026-12-14.

## makarasty-tools 1.20.153 — 2026-12-14

Kaguya's own chat is named «Kaguya: …» in English and gets no colour mark (`kaguya.ts`, `title-status.ts`, skill
`kaguya`): the owner, 2026-12-14, after it opened live: it looked like any chat he might have started, and he wants to
see at a glance that it needs no visit. It stays at the top level, as every started chat does (`detach.ts`, 2026-11-18).

## makarasty-tools 1.20.152 — 2026-12-14

report: `check.mts` no longer fails a page that asks nothing. Its answers check looked for the answer counter on every
page, so each question-less section of the day page failed «answers: the page has no question» and no day page could
pass; a page with no question and no counter now has nothing to answer. The selftest adds a text-only section to the
day page and checks it passes.

## makarasty-tools 1.20.151 — 2026-12-14

Kaguya's report checks measured as her agent on 146 hand-overs no run saw [M128]: false send-backs 6.2 % in class A,
12.1 % in B, 4.3 % in C against the 2 % bar, send-back share 43 % in A and B against at most 40 %. The agent is no better
than the in-hook judge it replaced [M118], so the automatic check stays off and she stays on demand, as decided on
2026-12-11; no tuning round follows (`docs/KAGUYA.md`). Her own advice chat opened live in the desktop app on «спроси
кагую …» (the owner's check, 2026-12-14), the path 1.20.140 left unchecked.

## makarasty-tools 1.20.150 — 2026-12-14

Finished chats no longer keep a colour mark [M127]. Of 102 real turn ends (2026-12-11..14) read against the owner's
colour table, the hook had put the wrong mark on 26; 8 of the 10 that came from "a page was shown" were wrong.

- **A page waits only while the final says so** (`title-status.ts`, `title-status-label.mts`): a page or file shown to
  him used to keep 🟣 until his answers were pasted back, so a closed task («письмо мы уже отправили, задача закрыта»), a
  report with no questions, or an answer in his own words stayed 🟣 for good. Now the label reads every turn end while a
  page waits, with a note saying so, and takes the page off when it reads "nothing waits"; a failed label keeps 🟣 as
  before.
- **The day page of finished work is no page for him**: a `report.mts` build whose output names only
  «✅ Сделано — <date>.html» sets nothing; a «❓ …» page still does.
- **Short "waiting for my run" finals** («Жду результата пуша.», «Полный прогон идёт.») are read too while the chat's own
  background work runs, with a note that something of its own still runs; they showed no mark before (11 of 102).
- **Label text**: a choice on a «❓ …» page is the person's step (🟣), not a chat answer (🔵); work given away to another
  chat is not 🟠.
- **Handoff**: `compact-old.mts run` names the title without its mark (`--safe-mode` runs no hook, so the compacted chat
  kept its 🟣 for days); the handoff skill calls `set_session_title` with it after unarchive.
- **One list of the five marks** (`STATUS_MARKS` in `title-status-label.mts`) for the scripts that read titles: the
  inbox knew only 🟡 and 🔵, and `report.mts` named every day-page section «🟡 <chat>»; a section written with the mark is
  replaced by the same chat's next write.
- Label eval: cases may name two labels and carry the page and running notes.

## makarasty 1.18.32 — 2026-12-14

The fleet selftest in about 97 s instead of 147-154 s, the same 1536 checks, still 3 parts at once [M126].

- `scripts/selftest/lib.mts`: each part gives its child processes its own temp dir (TMP, TEMP, TMPDIR). `fleet.sh ctx`
  scans `<temp>/claude/*` for runaway logs, and with thousands of session folders in the machine's temp that cost about
  1 s a call.
- `scripts/fleet-selftest.mts`: parts start longest first, by the times of the last run kept in
  `.cache/selftest-times.json` (git-ignored; no file means file order); each part's header shows its seconds.
- No check was shortened: a variant that also cut the watch windows in `g1-port-defects` from 18 to 6 s was left out.

## makarasty-tools 1.20.149, makarasty 1.18.31 — 2026-12-14

The trim of 1.20.148 is undone: it failed the plan's own bar «quality not worse» [M125]. On six real past questions
answered before and after it (Opus, `claude -p`, read-only), a blind Opus judge picked the before-answer 5 times, the
after-answer never, one tie; a fresh chat loaded about 0.5-1 % fewer tokens. Single runs, so the loss may be noise, but
the gain was too small to carry the risk.

- **Back to 1.20.147 text:** the SessionStart and SubagentStart rule blocks in `tools/hooks/gates.ts`, every trimmed
  skill, command and agent description, and the wording pin in `ask-guard.test.ts`.
- **Kept from 1.20.148:** the Kaguya docs and the removed dead Kaguya files, the skill's note on why the automatic
  check is off, and the pointers in COMPLAINTS, the registry and the ledger.

## makarasty-tools 1.20.148, makarasty 1.18.30 — 2026-12-14

The owner's plan of 2026-12-14 («Да, всё по плану»): fewer always-loaded characters and no stale or duplicated text, with
every rule's meaning kept, and Kaguya's docs matching her code.

- **Session texts** (`tools/hooks/gates.ts`): sentences that restated another in the same block merged («ask only for what
  only the person can do», «never a paragraph», «Never leave one as a footnote», the internal-numbering line folded into the
  unseen-label line, option lines joined), dated asides moved into the source comments. SessionStart rule blocks 14,342 ->
  13,842 characters, SubagentStart 1,544 -> 1,539. The measured texts (`findings`, `claims`, `literal`) are unchanged.
- **Descriptions**: the longest skill, command and agent descriptions trimmed to 2-4 trigger phrases per language, every
  «Not ...» routing note kept: makarasty commands and agents 5,040 -> 4,803, makarasty-tools skills and agents
  8,896 -> 8,158. The usual ~220 characters were left alone: ~110 routed worse [M80].
- **Kaguya**: `docs/KAGUYA.md` rewritten to the agent design (her agent, the skill, the hook that only writes the dossier
  and says when she is asked; the automatic check off by default); the skill says why it is off. Removed, nothing
  live imported or read them: `tools/hooks/kaguya-replay.mts`, `kaguya-measure.mts`, `kaguya-cli.mts`,
  `kaguya/prompt.md`, `kaguya/consult.md`, `kaguya/regression.jsonl` (all at c0c6a750). docs/COMPLAINTS.md C39 and T16,
  registry R151 and the ledger row point at the current files.
- Tests: `ask-guard.test.ts` pins the new wording of the internal-numbering rule; `kaguya.test.ts` drops two read stubs
  for the removed prompt files.

## makarasty-tools 1.20.147 — 2026-12-11

The owner, 12-11, on the options «Применю сам» / «Примени ты» / «Рисуем на старых деталях»: «Откуда я знаю, кто сам и кто ты?
Кто ты? Я, ты или кто?» (docs/COMPLAINTS.md C55, registry R166). He approved a check «на всех языках, ну или хотя бы на
большинстве» and options that name who acts.

- **Actor hint** (`actor.mts`, called by `ask-guard.ts`): an option label or description with a bare actor word (a pronoun,
  «сам»/«selbst», or a first/second-person verb of a short action list) and no named actor (Claude, agent, chat, session)
  or place («у себя», «on your machine») in the same option lets the dialog through with a style note that names the
  option and suggests «Claude применяет» / «ты запускаешь у себя». Russian and Ukrainian (pronouns and verb forms), English,
  German, Spanish, French, Polish, Portuguese, Italian (pronouns). wrap_up buttons are checked the same. No extra read per call.
- At most two style notes ride on one dialog (was: wall and numbering); the actor note goes first.
- Possessives («твой файл», «your file») never fire. Allowed misses: Polish «ja» (German «ja» is yes), Spanish «tu» (possessive),
  French/Italian/Portuguese lowercase «tu»/«du». Allowed false positives: a French sentence opening on «Du», any «we»/«you» in a
  description.
- The `asking` text now says an option names who acts. `MAKARASTY_ASK_SHAPE=off` drops the hint.
- Not measured on transcripts: the hint's false-positive rate is unknown.

## makarasty-tools 1.20.146 — 2026-12-11

The owner, 12-11: «Непонятно, как вообще не коллаборируется с другими чатами», and on fact age «правило 10 минутной
давности тоже может оказаться фейком ибо другой чат что-то там делал» (C54). Stages 0-2 of the design he picked
(«В своём чате, по этапам»); nothing for a chat to write down, everything read from the transcripts chats already write.

- **Baseline [M124]:** `tools/hooks/neighbours-replay.mts` replays 30 days of transcripts: 195 times a chat edited a file
  another chat had edited in the 30 min before (77 files, 124 chat pairs; forks' copied history and scratch files left out),
  75 "modified since read" refusals of an edit, 8 of them caused by another chat. The same script measures the after (re-run with `--since`).
- **The index:** `tools/hooks/live-index.mts`, started detached by a hook when `<config>/makarasty/live/index.json` is over
  15 s old (one start per 10 s machine-wide), lists every chat active in 3 h with its title, turn state and the files it
  and its subagents (workflow agents included) edited and read; a refused edit is not counted. Warm run ~200 ms, first
  run ~5.6 s; reads only appended bytes. Hooks read it in under a millisecond.
- **Edit/Write:** another chat edited the file in 30 min → the edit runs with one note naming that chat and the age;
  a Write over such a file, or an edit within 2 min of a chat whose turn is running, is refused once.
- **read-before-edit** names the chat that changed a file "modified since read".
- **snapshot:** `git commit` in a repository with a pre-commit hook saves the tree first (8edf5ce2: a failed
  lint-staged restore wiped another chat's edits).
- **Session start:** chats that edited files in this folder in the last 30 min (at most 5, 600 characters).
- **Each typed prompt:** what changed since this chat's last turn — files it worked on that another chat changed, HEAD
  moves it did not make, memory and rule files changed (at most 800 characters); silent when nothing changed.
- `MAKARASTY_NEIGHBOURS=off` drops all of it. Stages 3-4 (shell writes, refusing branch moves while others work, one
  "live" for push-wave and the inbox) wait for the 14-day after-measurement.

## makarasty-tools 1.20.145 — 2026-12-11

The owner, 12-11: every tool's value proven or marked «не доказано», and audits written down where they can be read (C53).

- **README "Every tool: what, why, proof, status":** one row per skill, hook, command and agent (85): what it does, the
  problem with its complaint or measurement, the proof, a status (✅ 19 useful, 🔇 7 noisy, 💤 12 unused, ❔ 47 не
  доказано) and the last audit that judged it; 26 audits from 2026-11-02 to 12-11 listed under the tables. It replaces
  the "All commands" tables. Rows live in `docs/LEDGER.json`.
- **`tools/skills/forge/ledger.mts`:** renders the tables (`--write`) and checks them: every tool on disk has one row,
  every proof names an Mnn, complaint, rule or file that exists, a useful, noisy or unused status rests on an Mnn, the
  README matches; rows whose tool changed after they were judged are listed to re-judge. `release.mts` runs it.
- **[M123]:** the 30-day use count of every tool and hook (2026-12-07 review) recorded as a measurement.

The owner's later complaints of the same day, measured [M122] and picked by him (docs/COMPLAINTS.md C51, C52, T21, T22).

- **Questions appear sooner:** the wall-of-text and internal-numbering checks no longer refuse a dialog (22 % of dialogs
  were refused and rewritten, 10-30 s each); they pass it and attach a hint. Two questions at most per dialog (a
  4-question dialog took ~32 s to write against ~8 s for one). Hooks before a dialog cost ~60 ms and are unchanged.
- **Deletion without the permission spam:** cleanup and prune have agents judge each item; sure junk goes to the bin or
  trash unasked with one report line; one question lists only items holding work or unsure; a permanent delete asks.
- **git-guard:** a pipe after git commit or push runs (173 of 274 git refusals in 30 days, none prevented harm).
- **Kaguya tuning stopped:** she stays on demand; any tuning loop sets its pass bar and round limit first and is judged
  on cases it never tuned on.

## makarasty-tools 1.20.143 — 2026-12-11

The owner's complaints of 2026-12-11, each checked against 30 days of transcripts [M122], put to him as options, built
as he picked (docs/COMPLAINTS.md C45-C50, T18-T20; registry R152-R160).

- **Pushes to a known repository need no word.** 13 «нет» of ~205 push answers in 30 days, none about what a push
  carried; 74 of 142 chats asked twice or more. A plain push to main/master of a repository already pushed to now
  runs; a new repository asks once and his yes holds for every chat (one record file per repository, written only by
  the hook, every push URL checked); «без спроса не пушь» forgets it. Seeded with 9 repositories from his yeses.
- **Leftovers at the end of the work** (`leftovers.ts`): the end-of-turn box is sent back once with the background
  shells, worktrees and temp files this chat left; worktrees go under the project's temp folder, not the drive root.
- **Tests:** «тесты не запускал» no longer passes when an edited file has a test beside it and nothing ran it; the
  session text says tests of the changed files, the whole suite only for a release, a large merge, his ask or CI.
- **The final answer** (`answer-guard.ts`): sent back once when it carries an internal label he never saw and did not
  get explained («M120», «прогон 4»), or hands the job back («нет доступа», «вручную») with nothing tried. The
  session text gives the shape: verdict and what is needed from him first, then why and the open nuances.
- **Asking:** words that read two ways are asked back with readings and examples; a look he will see is shown as
  variants first; background work starts before a question that waits on him. His global rule on reversible choices
  is narrowed to technical ones.
- **Unfinished items:** «recorded» is only for a defect outside the task; a task item is done now or handed to an agent
  or session the chat starts.
- **Dead references** (`forge/links.mts`, `stale-links.ts`): paths named in the global CLAUDE.md, profile, answers,
  memory and session texts are checked; a chat's first start of the day is told its project's dead ones; release.mts
  prints them. Neighbour awareness and fact age are designed, not built (owner: «слишком сыро»).
- **Report pages:** finished work joins one «✅ Сделано — <date>.html» a day, a section per chat; a page waiting on him
  starts with «❓»; check.mts fails a Desktop page without the mark.
- Session texts grew by 1,283 characters per chat (budgets in gates.test.ts raised to match).
- **Push consent read a negation on any line of a send question:** «Отправить … на GitHub?» with a later «история не
  переписывается» made his «Да, пушь» count for nothing (hit in this very task); the send question is now judged per
  sentence, like the push question.

## makarasty-tools 1.20.142 — 2026-12-11

- **Title status: a chat that handed its item to another chat is done, not 🟠.** The owner: «У этого чата был
  оранжевый кружочек в названии ... Мне кажется, что это баг». The hub chat's last turn said the Desktop-pages
  complaint had moved to the complaints chat and nothing was fixed yet; its trace shows the label call answered STUCK
  (13:09:48). The label text listed "another chat" as a STUCK obstacle while DONE excused "work it names as another
  chat's". DONE now says work handed to another chat that owns it is done here; STUCK's "another chat" means one this
  chat must wait for before its own task goes on. The case and two STUCK cases joined the label eval set. Not proven on
  the hook's own call: `claude -p` is refused by the account's weekly limit until 2026-12-14, and Sonnet agents given
  the same text labelled the case DONE under the old wording too, so they cannot tell the two apart (17 of 17 cases
  right under the new one). The eval no longer reads an API error («You've hit your weekly limit») as the label "YOUR".

## makarasty-tools 1.20.141 — 2026-12-11

- **Report pages: options that differ only by their names are refused, and texts to compare stand open side by side.**
  The owner, of the Kaguya blind-label page: «я там не вижу примеров, по которым я могу что-то сделать. Там просто
  вопросы, и я не вижу, с чего мне выбирать». Each card showed «Первый / Второй» with «Засчитаю первый (второй) совет
  лучшим» and both advice texts folded under Details. `report.mts` now refuses a question whose options' visible words
  differ only by their names and that carry no fact or screen of their own (a selftest case for each way); SKILL.md says
  texts to compare are each option's own `.html` scene, with `body{overflow:auto}` since the shell starts scenes with
  `overflow:hidden`. `check.mts` no longer clicks «Accept recommendations» when a page has none (blind labels draw it
  disabled).
- **Kaguya's facts re-measured [M120]:** the re-open rule did not lower her false-claim rate: 2.7 % after it (16 of 585,
  each checker «false» re-read by Opus) against 2.4 % before (14 of 593); none changes a pick in either run, so M119's
  one pick-changing claim (q21) was true on re-reading. The 1 % bar still fails. Held-out run 3 (her agent on report
  checks) stands at 74 of 146 turns: the rest were refused by the CLI account's weekly limit and re-run after it resets
  (docs/KAGUYA.md).
- **Kaguya checks what her tools can and writes demands to the chat [M121].** The owner labelled her blind: of 20
  advice pairs he took her side 8 times, the plain Opus 2, «both bad» 10; of 30 report-check demands 16 were against
  her, and 9 comments say she or the chat should have done it («сама пусть а не я», «я не понимаю это требования ко мне?!
  или к чату?!»). `tools/agents/kaguya.md` now settles herself what a file, git, gh or a log can settle, and every
  demand says «Чату:», stands alone and gives the exact command (docs/COMPLAINTS.md T17).

## makarasty-tools 1.20.140 — 2026-12-11

- **Kaguya is an agent you can watch: advice in her own chat, checks as her agent in the worker chat.** The owner,
  2026-12-11: her answer came as a plugin prompt drawn on his side («она отвечает от моего имени») and her thinking was
  hidden («было бы лучше агентом или отдельным чатом»). A blind test on 36 of his real questions [M119]: the agent
  (`tools/agents/kaguya.md`, Opus, Read/Grep/Glob/WebSearch/WebFetch and read-only Bash, her method and a plain answer
  shape) beat a plain Opus 0.71 / 0.83 (Opus / Sonnet judge) and the in-hook build 0.88 / 0.81. Now «спроси кагую …»,
  «кагуя, как думаешь …», «мнение кагуи …» and `/kaguya <question>` give the chat context to start her own session
  «Кагуя: …» (desktop) or spawn her agent (CLI); «кагуя, проверь» writes the dossier to a file and the chat spawns her
  agent on it; an automatic check («кагуя вкл», or `MAKARASTY_KAGUYA=live` for class A) refuses the turn's end once
  (`classic.Stop`) with that file. The in-hook judge, consult, delivery and doubt paths are removed (kaguya.ts ~870 to
  ~540 lines); the dossier and replay code stay. The agent re-opens the source of every fact a pick rests on (her
  false-claim rate was 4.0 %, one changed a pick). Checked: `claude plugin test tools` 830 pass, 0 fail (in-hook judge
  tests removed with it); `kaguya-selftest.mts` 45 passed; `claude -p "кагуя, как думаешь, что приготовить на
  завтрак"` spawned `makarasty-tools:kaguya` and the chat showed «Кагуя: на завтрак сделай омлет …»; «кагуя вкл» then a
  file task: the end was refused once and her agent answered «Кагуя: пропускаю …». Not checked: her own chat started
  from the desktop app, and a by-hand check live.

## makarasty-tools 1.20.139 — 2026-12-10

- **Kaguya: her answer is in the message the app draws, the advice reads like an answer, and the facts see quiet
  pushes.** (a) The owner's screenshot showed the desktop app draws no system notice, only the prompt a plugin submits
  («The makarasty-tools plugin sent a message: …»). Her text now opens that prompt, in full and in Russian, then one line
  for the chat («(чату: не пересказывай; одна строка, только если не согласен, с фактом)»); a send-back's line asks per
  demand «сделано» with the check or «оспорено» with a fact. (b) A blind test against a plain Opus on 34 of his real
  questions (`.cache/kaguya-advice/run1`) lost almost every pair: her notice was clipped, full of internal tags ([X1],
  [O1], option letters), without his profile, sources unnamed. Now: the pick in words, her whole answer, «Почему так»,
  «Что изменит ответ», «Против», «Не проверено» with the cheapest check each, «Источники» in plain words (site and URL,
  «твоя заметка «…»», his rules, profile or answers), a split of readings in one sentence; his `profile.md` and
  `answers.md` are her criteria; an item valued differently by the readings takes the majority value; a choice between
  apps, tools or devices is at least medium stakes and looks world facts up; she answers in the question's language; a
  fence inside a quote no longer breaks the JSON parse (`firstJson`). (c) Held-out run 1 [M118] failed the 2 % bar
  (class A 6 to 15 of 107 judged turns with a false demand); the most common cause was «nothing was pushed» after
  `git commit -q ... && git push -q`: `shipped` now counts a quiet successful commit or push by its command, and a long
  command keeps its tail in the dossier. Test: `claude plugin test tools` 881 pass, 0 fail; `kaguya-selftest.mts` 45
  passed; one prompt in a headless chat put «Кагуя: Омлет из 3 яиц …» with her whole answer into the plugin prompt row.

## makarasty-tools 1.20.138 — 2026-12-10

- **Kaguya's answer reaches the chat without his next message.** The owner asked «спроси кагую …» and found nothing in
  the chat. Cause, from `--debug-file` runs of the real engine: the reading finished and `session.append` succeeded, but a
  row appended while the session is idle is stored only when the next turn starts. Now, when a by-hand reading ends and
  he has not written since, the hook appends the «Кагуя:» notice and submits one short prompt (her text is shown, add a
  line only where the chat disagrees), once per owner message; a send-back after his doubt goes the same way. The plain
  words «спроси кагую …» were missed in `claude -p` (origin `sdk`), now caught; the same question repeated through the
  Skill no longer starts a second reading; every failure on the way back writes a FAILED line instead of vanishing.
  Checked: one prompt, no follow-up, the transcript holds `system informational` «Кагуя: Омлет из 2–3 яиц …» 17 s after
  the chat's last line, then the submitted prompt and the chat's «ок»; `claude plugin test tools` 877 pass, 0 fail. Not
  checked: how the desktop app draws the notice.

## makarasty-tools 1.20.137 — 2026-12-10

- **report: a before and after that look the same is refused, and a bare «Вернуть» is today's option.** The owner,
  2026-12-10, on a LifeLines done page: «2 одинаковых вариантов? баг». Two causes. (a) The row-click change was shown as
  two still 1440-wide viewports 0.22 % apart (only a Preview button gone), so the eye saw one picture twice. `build`
  now decodes each today shot (Было, Сейчас, Before, Now) and the shot after it, and refuses a pair where under 1 % of
  the pixels moved (a channel by more than 8): crop to the spot, and a click change shows the screen after the click.
  Measured on that page's pairs: the complained one and two more (0.88 %, 0.13 %) fail, a new header field (1.1 %) and a
  claim row (7 %) pass. (b) `page.ts` took only «как было» / revert as today's option, so «Вернуть» alone left «Было» as
  a third column beside it, two columns meaning the same. Now a label starting «Вернуть» / «Откатить» / roll back is
  today, as `report.mts` already read it. Test: `node tools/skills/report/selftest.mts` with Playwright 201 passed, new
  cases for both; the real page source rebuilt with the new check gives those three errors. Not checked: the LifeLines
  page itself, which its own chat has to rebuild with a real after-click shot.

## makarasty-tools 1.20.136 — 2026-12-10

- **Kaguya as one method for checks and advice (`docs/KAGUYA.md`), her own message in the chat, a per-chat switch.**
  The owner, 2026-12-10: a tool to trust, turned on per task, whose answer he sees in the chat as hers, for any question
  that needs a strict answer, conceptually right and fit for stronger models. Three red teams (architecture, test
  validity, his flow) shaped it. (a) Delivery: every verdict and answer is a system notice «Кагуя: …» in his language
  (`session.append`), and the chat gets a separate English action block (do or dispute each demand, do not repeat her);
  a by-hand check or question no longer holds his prompt (async); a doubt's verdict is delivered, not dropped; a verdict
  that lands after his next prompt is a notice only, naming the old report. «кагуя вкл/выкл» is per chat, kept in her
  ledger (`state/<session>.json`) across reloads; a chat that is on judges every hand-over (classes A and B), global
  `MAKARASTY_KAGUYA=live` still only class A, `off` is the kill switch. «спроси кагую …», «кагуя, как думаешь …»,
  «мнение кагуи …» start a consult without the model calling the skill. `MAKARASTY_KAGUYA_MODEL` names the model.
  (b) Advice for any question: one decision shape (decision, options, his criteria with sources, pick, what it wins on,
  what would flip it, against, unknowns; an amount is one kind of pick); a Sonnet frame call sets the stakes, and low
  stakes get one reading and no look-ups; readings agree only on the same pick, otherwise she shows the spread; a claim
  whose facts all fail the quote check is flagged; a fresh chat can ask. New look-ups: `NOTES <regex>` over his vault
  (`MAKARASTY_KAGUYA_VAULT`, secret notes never read) and `SEARCH <query>` (a headless researcher with WebSearch and
  WebFetch; the program fetches each page again and keeps only quotes found on it) [M116]. (c) The judge prompt is the
  method with principles instead of case rules, 19,993 bytes from 25,362, no count cap, his-language fields;
  `tools/hooks/kaguya/regression.jsonl` holds 36 known cases: known-false demands 4 → 2, real catches lost 6 → 7 of 28,
  inside the noise of a non-blind set [M117]. (d) Every chat's working rules now say time estimates are agent time,
  never a person's hours (`gates.ts` `parallel`, R151, T16). Test: `claude plugin test tools` 867 pass, 0 fail;
  `kaguya-selftest.mts` 41 passed. Not checked: how the desktop app draws her notice.

## makarasty-tools 1.20.135 — 2026-12-10

- **title-status: 🟡 holds while any background work runs, and every decision is logged.** The Kaguya chat lost its mark
  at 15:59 while two coder agents and a 15-minute replay still ran: the busy check asked only the engine's agent list,
  where an agent that handed its work to a background shell of its own no longer counts. The turn end now also reads
  the Stop hook's `background_tasks` (every task in flight): a running agent or workflow keeps 🟡, and a running shell
  lets "it goes on by itself" stay 🟡 instead of 🟠 even when an earlier turn started it. Measured live on a headless
  turn: an agent running gave `listed 1, tasks.agents 1` and 🟡; after it ended, the label decided. If neither list can
  be read, launched agents are tracked by id until their notice or hand-back names them, not cleared by the first notice.
  A subagent loop's turn or prompt no longer resets the main chat's open question or page.
- **Decision log:** each turn end, label and compaction writes a row to
  `~/.claude/makarasty/title-status/<session>.<copy>.jsonl` (last 300 rows; `MAKARASTY_TITLE_TRACE=off` stops it). The
  copy id shows when two loaded copies of the hook write one chat's title: the report-shell chat got no mark, then 🟠,
  then no mark at one turn end, which fits that, unproven.
- **Label prompt:** commits left local while another chat in the repo works, and work it names as another chat's, read as
  DONE. `title-status-label.mts` holds the prompt; `title-status-label-eval.mts` runs it on real turn ends through
  `claude -p` (cases in the git-ignored `.cache/title-status/label-cases.jsonl`, real texts stay off the public repo):
  14 of 14 cases right in 2 runs each (old prompt 12 of 14); the report-shell final read DONE 19 of 20 times on both
  prompts, so its 🟠 did not come from that label.
- Tests: four new in `title-status.test.ts` (work in flight by the Stop list, a shell from an earlier turn, a subagent's
  turn, the trace row); `claude plugin test tools` 853 pass, 0 fail.

## makarasty-tools 1.20.134 — 2026-12-10

- **Finders are Haiku at medium.** The economy line said "every Sonnet spawn high (coder or finder)" while the owner's
  CLAUDE.md said "Haiku to locate"; asked after the prompt audit, he picked Haiku (2026-12-10). The line, `README.md`
  and `docs/MODELS.md` now say a finder is Haiku at `medium` and a Sonnet coder `high`.

## makarasty-tools 1.20.133 — 2026-12-10

- **A resumed chat past the context mark relaunches on his standing answer.** With no usage reading yet (a fresh,
  resumed or compacted window) the reminder came from `context.mts`, which never read `answers.md`, so a resumed
  500K+ chat was told "do not hand off unasked" over «Да, все чаты». `gates.ts` now turns that text into the relaunch
  reminder when the standing answer is there. Found by the prompt-audit run of 1.20.131. Test in `gates.test.ts`.

## makarasty-tools 1.20.132 — 2026-12-10

- **report page: a short option title is never cut in the viewer tabs.** On a LifeLines page with four options at 1920
  the title «Now» showed as «N…» while the long titles kept about 200 px: flex shrinks every tab by its width share. A
  tab whose title has 12 characters or fewer no longer shrinks; long ones still end in an ellipsis. check.mts now fails
  on a short tab title cut (a copy of the page without the fix fails with «short tab title cut: q1 .tt «Now» (px): 6»).
  Test: check.mts on the LifeLines page and the two sample pages, five widths and the answers run: all checks passed;
  `node selftest.mts` 198 passed.

## makarasty-tools 1.20.131, makarasty 1.18.29 — 2026-12-10

Fixes from Anthropic's `/claude-api prompt-audit` and `harness-audit` run over both plugins (owner's ask, 2026-12-10):
- **Session and subagent rules:** subagents now get the owner's comment ban (`comments` in `gates.ts`); comment-guard
  had refused 355 such writes in 35 days, most by subagents [M77]. The economy line names `makarasty:fleet-coder` /
  `makarasty:fleet-reviewer` (the bare names are not agent types) and sends only noisy work with a short result to a
  subagent; one probe stays in the chat. The past-chats line named `${CLAUDE_PLUGIN_ROOT}`, which hook text never
  expands; it now names the history skill.
- **routes.ts:** the end-of-turn refusal no longer allows "fixed now" for defects outside the task (the owner: a defect
  beyond the ask is named, never fixed unasked). **pace.ts:** a red CI run is fixed in the task also when another
  chat's commit made it red.
- **git-guard:** a hook or signature skip is refused with its own reason, not "cannot be undone"; the missing space
  before `MAKARASTY_GIT_GUARD=off` is back.
- **fleet:** `fleet-coder` reads and re-edits a file Edit refused instead of `sed -i` (which skipped the write guards);
  a dispatched worker's prompt says its budget and the epoch second the coordinator stops it.
- **skills:** Explore is no longer called "read-only by its tools" (it has Bash); cleanup drops a branch for plugin
  versions older than 1.5.14.

## makarasty-tools 1.20.130 — 2026-12-10

- **title-status: 🟣 only for a page on his Desktop, and his answers from the new page take it off.** Two chats showed
  🟣 ("a page waits on you") while nothing waited on him. The report-shell chat rebuilt its sample pages into its own
  scratch folder, and every `report.mts` run counted as a page for him; now only a page written straight into a
  Desktop folder does (the skill's usage is `"<Desktop>/<Topic>.html"`). The UI-overhaul chat got his pasted answers
  in the 1.20.127 page format (the chat name, then `n. question: answer`, no «мои ответы со страницы» header), so the
  purple never cleared; a numbered `n. …: …` line now counts as his answers too. Test in `title-status.test.ts`.

## makarasty-tools 1.20.129 — 2026-12-10

- **report page: nothing below moves when other screens are chosen, Side by side by default, a zoom.** A LifeLines
  page whose four same-size tall screens carry 8, 9, 7 and 8 marks moved everything below by 57-208 px on a Left/Right
  tab: the legend reserved rows by count, and labels wrap. Every legend of the case now lies hidden in the same cell as
  the shown one, so the cell is as tall as the longest. In full screen a legend taller than its reserve pushed the top
  of a tall picture above the window, out of reach of a curtain drag: the canvas centres with `safe center` and
  scrolls down instead. On the owner's words relayed from that chat: the viewer opens in Side by side («пусть базово
  будет side by side»), and a Zoom group (−, the percent, +) enlarges the pictures up to 4x the fitted size («зум,
  чтобы можно было увеличивать именно элемент с картинками»; browser zoom cannot, the viewer refits); a phone has no
  zoom group, it zooms the page with two fingers and its tool row has no room. check.mts now
  also fails on a Zoom in that does not enlarge the picture or a label that does not take it back, and counts no hidden
  legend copy. Test: check.mts on the LifeLines page and the two sample pages: all checks passed; `node selftest.mts`
  all passed; `node shots.mts --selftest` done.

## makarasty-tools 1.20.128 — 2026-12-10

- **title-status: a /compact of an idle chat takes its mark off.** A chat that ended on a question kept 🔵 after the
  owner compacted it by hand (a handed-off chat, «хотя он уже компактнут и не нужен»): a /compact runs no turn, so
  nothing cleared it. The hook now listens to SessionStart with source `compact` (it fires right after a manual
  /compact; the after-compact note lands there in this machine's transcripts) and clears the mark and the open
  question or page; an auto-compaction in the middle of a turn keeps the yellow. Test in `title-status.test.ts`.

## makarasty-tools 1.20.127 — 2026-12-10

- **report: every page on the new runtime (the «Документ-решение» page the owner approved on 2026-12-10).**
  `report.mts` builds a decision or report page as a `#meta` JSON plus the ask sources, drawn by `page.js` (from
  `page.ts`) over `player.js` (from `player.ts`), styled by `page.css` and `player.css`; the old `ask.*`/`compare.*`
  are no longer inlined (the LifeLines mockup kit still copies them). Shot marks are boxes only: `#dim`, `#pad` and
  `#gap` are an error in `report.mts`, and `shots.mts` refuses `--dim`, `--pad` and `--gap` naming `--box`. `check.mts`
  is rewritten for the new DOM (widths 2560, 1920, 1440, 1280 and 390; what it fails on is in SKILL.md section 3) and
  the selftest now requires it to pass on the video page. Three page defects it found are fixed: in Side by side the
  two chosen screens stand in two columns and keep the size of the largest screen of the case, so picking another
  Left/Right tab moves nothing below (it moved 178-214 px at 1440 and 1280); on a phone the count gives up its fixed
  width so the chat name keeps 14 characters; the page is `lang="en"` when its title has no Cyrillic. The build now
  compiles eight browser scripts (`npm run build --prefix src`). Test: `node tools/skills/report/selftest.mts` 198
  passed (check.mts on the video page included); `node shots.mts --selftest` done; `node check.mts` on the two sample
  pages: all checks passed at the five widths and the answers run.

## makarasty-tools 1.20.126 — 2026-12-10

- **Kaguya round 4, and live send-backs for class A behind `MAKARASTY_KAGUYA=live`.** The replay of round 3 (82 demands,
  14 false) traced the false ones to four gaps, fixed here. (a) The session's first prompt stayed this task's `[O1]` long
  after its task closed and was pushed: once an earlier task exists it rides as `[OE0]`. (b) A CI wait was demanded for a
  push to a branch whose workflows run only on `pull_request`: prompt.md says such a push needs a `CI <commit>` look-up
  and no run means nothing to wait for. (c) Source demands for a path or number the worker had read tasks before: earlier
  `Read`/`Grep`/`Glob` calls are kept for the TURN look-up (not shown in `[E]`) and prompt.md asks for a TURN look-up
  before such a demand. (d) The replay answered no look-ups: it now runs them (TURN, GIT, CI through `gh`, READ/GREP/GLOB
  on today's folder, marked so; FETCH refused) up to two rounds, gets `--sample <rows.jsonl>` to replay the same turns
  and `--lookups 0`, and says «push: not known (replay)» instead of a hard-coded «not held». Round 4 on the same 352
  turns: 35.3 % sent back, 69 demands, 49 true, 15 partly, 5 false; 3 of the 5 are replay artefacts and one was the
  hard-coded push hold, which passes on a re-run [M115]. Live mode: a class A turn (a push, a publication, text that leaves the machine) that
  Kaguya sends back gets the demands as a new prompt in the chat (`$.prompt.submit`), at most once until the person's
  next own prompt; classes B and C are not judged at a turn's end. «кагуя выкл» / «кагуя вкл» typed as plain words
  switch her at once. Test: `node tools/hooks/kaguya-selftest.mts` 34 passed; `claude plugin test tools` 846 tests,
  0 fail (two new: the class A send-back enters once and class B is not judged; «кагуя выкл» stops the next one).

## makarasty-tools 1.20.125 — 2026-12-10

- **antislop's `impeccable.mts scan` and walk's `--impeccable` run the impeccable skill's engine, not a second one.** Since
  2026-12-09 the full skill sits in `~/.claude/skills/impeccable` and its launcher downloads and sha256-checks engine
  0.1.36 into `~/.impeccable/bin/`; ours pinned 0.1.32 (24 MB, `~/.claude/makarasty/impeccable/`), so two binaries did
  one job and ours aged. `scan` now runs `sh <skill>/scripts/impeccable detect --json --no-config --no-design-system ...`
  (Git for Windows' `sh`) when the skill is there, with no `IMPECCABLE_HOME` override so telemetry stays off through
  `~/.impeccable/config.json`; the pinned binary and `fetch` stay only as the path for a machine without the skill, and
  `unusable()` (walk's gate) is clear when the skill's launcher exists. The 0.1.36 JSON has the same fields
  (`antipattern`, `selector`, `snippet`, `severity`), so the flagged/advice split of [M96] is unchanged. Report lines name
  the engine that ran («impeccable skill 4.13.2»). Checked: `impeccable-selftest.mts` passes (two new cases: a fake skill
  launcher gets detect's exact arguments and its output is split; the report and `where` name the skill); a scan of a local
  page printed 1 flagged + 2 advice through engine 0.1.36 in 4.4 s; `walk run --quick --impeccable` filled `impeccable`
  in its row (scanned, 1 flagged, 2 advice rules); a 1.5 s timeout ended with `scanned: false` and no `impeccable.exe` left.

## makarasty-tools 1.20.124 — 2026-12-10

- **Kaguya round 3: the judge no longer loses a hand-back's tail, his words of earlier tasks, or the CI fact.** Round 2
  of the replay (321 hand-over turns, 41 % sent back, 85 demands: 46 true, 23 partly, 16 false) traced the false and partly
  demands to three gaps. (a) A subagent's hand-back was cut to 1200 characters, so «no source line» was demanded while the
  URLs stood after it, and «no tsc/tests/build» while the report held them: a hand-back is now recorded with its head and
  tail (4000 each) and `[H1]..[H6]` show 3000 + 3000 of each; when the 100 KB whole is over, `[H]` shrinks first (down to
  300 + 300) and keeps at least 7 KB, `[R]` is never cut. (b) The task reset after a judged hand-over dropped his earlier
  answers («another chat starts the server», «clean up the old versions», «yes, push»): his last 8 prompts of the
  session's earlier tasks (1500 + 500 each, pastes included) now ride as `[OE1]..[OE8]`, in the hook (`carryOwner` at the
  reset, merged by `liveSnap`) and in the replay; `verify`/`quoteHolds` already accept any section, so they are quotable.
  The replay's reading of his prompts is carried in the replay (the whole-turn reading), the hook's record in the hook.
  (c) Replay only: for each pushed commit whose workflows may run, the replay asks `gh run list --commit <sha>` in the
  project folder (read-only, 15 s, cached per commit, skipped when the folder, the commit or gh is missing) and writes `ci:
  <sha>: no CI run exists for this commit` or `a run exists (<event>); its state at the turn's end is not known`; `no CI run
  applies (...)` still wins when the triggers rule a run out. `kaguya-replay.mts` also gets `--resume` (keeps the rows of a
  cut-off run). Smoke `--n 12 --readings 3`: 9 judged, 3 send-backs, 6 passes, 0 failures, 5 demands (3 quotes dropped),
  mean 33 s a turn, $7.04; a dossier-only pass over 80 turns built `[OE1]` in 66 of them and the largest dossier was 87 KB.
  Test: `node tools/hooks/kaguya-selftest.mts` 33 passed, 0 failed; `claude plugin test tools` 844 tests, 0 fail.

## makarasty-tools 1.20.123 — 2026-12-09

- **Kaguya: the judge is told what CI the repository really has, and a send-back needs two of three readings.** The replay
  of 320 hand-over turns sent back 68 % (target 10-40 %); agents checked its 175 demands: 72 true, 51 partly, 52 false, and
  25 of the false ones asked for a CI run the repository could not have had (no workflow, a manual-only one, or CI only on
  push to main while the push went to another branch). The same 150 turns judged twice flipped 27 verdicts. Now `[F]` always
  says `CI workflows: none` or each workflow with its triggers (`ci.yml (push: main; pull_request)`, `deploy.yml (manual
  only)`, `(triggers unread)` for a shape it does not parse); the hook reads each workflow's text, not only its name. The
  replay reads the same line from the project folder on disk (the transcript's `cwd`; `not available (replay)` when the
  folder is gone) and fills `ci:` with `no CI run applies (<reason>)` for a push whose branch no workflow runs on, `not asked
  (replay)` otherwise (a pull_request trigger or an unread file counts as "may run"; limit: the folder is today's, not the
  turn's). At a turn end and at a doubt the judge reads three times in parallel, each with its own look-up rounds
  (`MAKARASTY_KAGUYA_READINGS=1` for one; a check by hand is always one): `mergeReadings` sends back only when 2 of the good
  readings do, keeps only the demands whose `kind` 2 send-back readings share (text of the first), escalates on 2, and
  otherwise passes with a PASS reading's why; one good reading cannot send back (a PASS that lists what it wanted under
  `notes`); none good is a failure. The verdict line logs `readings: [..]` and `goodReadings`. The budget counts every call:
  `spend` now runs one call at a time, or three parallel readings would have been counted as one. `kaguya-replay.mts` gets
  `--readings 3` (1 = the old single reading). Replay smoke `--n 12` (12 through the gate, 9 judged): 3 send-backs, 6 passes,
  0 failures; one turn had 1 of 3 readings sending back and passed; mean 34 s a turn, $6.90 for the 13 turns (3 readings
  each). Test: `node tools/hooks/kaguya-selftest.mts` 30 passed, 0 failed; `claude plugin test tools` 841 pass, 2 fail (a
  guard fuzz test and an inbox wake test, neither Kaguya).

## makarasty-tools 1.20.122 — 2026-12-09

- **The chat title's status mark has a colour per need, and every chat that waits on the owner gets one.**
  🟡 works (its own background work included), 🔵 waits for his answer, 🟣 waits for a step only he can do (a page or
  file to open, a command, a sign-in, a text to pass on), 🟠 stopped with work left and asked nothing, 🔴 the turn broke
  off with an error; no mark: done. Of the 26 latest chats, 16 waited on him and none had a mark [M114]. Now
  `title-status.ts` marks every desktop chat, a chat a hub started included (`mine` still decides the phone line and
  Kaguya); a wrap_up with `blocked` counts as a question; a question stays blue over a turn a task notification
  began; a page or file shown is 🟣; and a final message of 60+ characters with no question is read by one Sonnet label
  after the turn (DONE / ANSWER / ACTION / STUCK / RUNNING; RUNNING with nothing of its own in the background is 🟠).
  On the 26 turns: 0 of 10 finished chats marked, 12 of 16 waiting ones marked. A failed label leaves no mark.
  Docs: COMPLAINTS C44.

## makarasty-tools 1.20.121 — 2026-12-09

- **Kaguya reads the whole turn, runs only when asked, and has a replay.** The shadow of 2026-12-08/09 judged 25 demands and
  9 were false. Three of them were traced: the report reached the judge as the turn's last text block only (a 9-row table
  written two minutes before a short closing line; a check run in the same turn), and his words that came mid-turn or as a
  bare paste were lost (the page answers sat in the chat, the judge read an empty `[O2]`). Now the dossier's `[R]` is every
  text block of the turn and `[O]` is his messages since the last judged hand-over, read from `$.session.messages()` at the
  turn's end (queued messages the app inlines in a tool result, and a paste with no words around it, included); the hook's
  own record stays when the rows cannot be read. One pure function (`readTurn`, `fromMessages`, `noteTask` in
  kaguya-dossier.mts) serves the hook and the replay. `entries()` also keeps a transcript's `queued_command` lines and an
  isMeta peer message as a turn start. Automatic judging at a turn's end and at a doubt is now off unless
  `MAKARASTY_KAGUYA=live` (live judges and logs only; no send-back is built); `/kaguya check`, `why`, a question and
  `off`/`on` work as before. `MAKARASTY_KAGUYA_DIR` replaces `<config>/makarasty/kaguya` (hook and kaguya-cli.mts), so a
  test or a replay never writes to the real ledger. New `kaguya-replay.mts <outdir> [--n 320] [--days 30] [--old]`: samples
  hand-over turns of the last days from ~/.claude/projects, rebuilds each dossier with the same functions, labels and
  judges them headless (6 at a time, 240 s a call) and writes rows.jsonl and summary.json outside the repo; `--old` reads the
  turn the shadow's way so one sample gives before and after. Test: `node tools/hooks/kaguya-selftest.mts` 26 passed, 0
  failed; `claude plugin test tools` 840 pass, 1 fail (inbox-reports.test.ts, not Kaguya). Replay smoke, `--n 12` (13 turns
  incl. 1 the gate refuses; 12 of 2235 transcripts' 8931 turns, 2813 through the gate), same sample both ways: 8 judged, new 7
  send-backs and 1 pass, old 7 and 1 (the verdict flipped on 2 turns, a pass where the old read sent back, and the reverse);
  mean 37 s a turn, $2.05 new and $2.35 old for 13 turns.

## makarasty-tools 1.20.120 — 2026-12-09

- **antislop adds impeccable for the polish step.** The owner picked Anthropic's frontend-design and impeccable
  (pbakaus/impeccable) on 2026-12-09 as closest to what gave him good pages on another account. impeccable is a
  plain copy of the stable skill-v4.13.2 in `~/.claude/skills/impeccable`, not the plugin: the plugin's hooks run
  on every edit and turn end in every chat and fail under PowerShell 5.1 (issue #1359). Telemetry is off in
  `~/.impeccable/config.json`. A build now goes frontend-design plan, build, `/impeccable critique` and `polish`,
  then the hard gate; the audit merges impeccable's critique. Its from-scratch flow (writes PRODUCT.md and DESIGN.md
  into the project, serves its own decision page) runs only when asked by name. `sync-antislop.mts --check` also
  compares the copy with the newest stable skill release, since nothing else updates it. Test: `node --test
  tools/hooks/antislop-selftest.mts` 6/6; `--check` prints "impeccable: up to date 4.13.2"; its detector on a Desktop
  page ran in 0.3 s with 3 findings.

## makarasty-tools 1.20.119 — 2026-12-09

- **A session card the chat cannot start becomes the turn's end-of-turn question instead of sitting in the transcript.**
  The Eligibility chat proposed its relaunch card on a turn a subagent's hand-back began (the app refuses a start
  there), then did the hub's next task itself and never withdrew it; the owner found it by chance. The 1.20.100 note
  only fires when he types in that chat. Now `cards.ts` tells a chat that proposes a card on such a turn to end the
  turn with `wrap_up` blocked and the ask «Запустить новую сессию «title»?» (his answer is his own message, on which a
  start by proposal_id is accepted), and sends a `wrap_up` back once while a card is open and its ask does not name
  it: dismiss it, start it, or ask. A chat the inbox watches is left alone (its card is already an inbox item that
  reaches his phone; `inbox.ts` exports `filesCards`). Scan of the last 7 days of transcripts: 10 cards proposed, 9 started or dismissed,
  1 left (a Kaguya consult-mode card of 2026-12-07 whose work has shipped; it expires on its own). Docs: COMPLAINTS C42.

## makarasty-tools 1.20.118 — 2026-12-09

- **antislop takes its design direction from Anthropic's `frontend-design` skill; the rules move to anti-slop v4.1.0.**
  The owner rejected every mockup built with antislop on 2026-12-09, while a machine without this plugin fetched the
  most popular community design plugin and got a good page at once. Cause: antislop is a filter that never gives a
  direction, and with none it shipped "a draft without direction" (ENERGY 1 / RHYTHM 1 / MOTION 1); the pinned rules
  were also two months and a major version behind (v3.2.21, 2026-10-20). The skill now has a build branch: load
  `frontend-design` (plugin `frontend-design@claude-plugins-official`: 1.1M installs on its marketplace page, #1 in the
  design rankings, one 9 KB SKILL.md and no code; installed without asking when missing), follow its plan, then run the
  hard gate. The audit reads frontend-design's list of current tells too. The mode pointer says the same in one line.
  `sync-antislop.mts` now slices v4.x (the contrast MCP section goes like the script did, and ui.md's "ask once, else
  a draft without direction" and the unvendored `antislop-pixel` are replaced by the frontend-design step); 40 rules,
  the gate is 19 items. So the copy cannot age unseen again, a build or audit run from this repo starts with
  `sync-antislop.mts --check` and reports a newer tag in one line. Test: `node --test tools/hooks/antislop-selftest.mts` 6/6.

## makarasty-tools 1.20.117 — 2026-12-09

- **An end-of-turn question on the phone carries the turn's recap.** The owner could not answer a Telegram box («нечего
  не понял»): the desktop showed the recap above the question, the phone showed the question alone, and ask-guard lets
  a question lean on words the recap holds. `phoneAsk` (inbox `core.mts`) now passes a box's recap as `context`, and
  `phoneHtml` (notify `render.mts`) prints it plain under the bold question, cut to 700 characters; the lock-screen
  line stays the question. Asks and cards are unchanged. Test: `tools/hooks/strings.test.ts`.

## makarasty-tools 1.20.116 — 2026-12-09

- **The relaunch mark moves from 700K to 500K; the soft 500K line of 1.20.115 is gone.** The owner: «давай переместим
  этот 700 тысяч на 500 тысяч. И все остальное так и оставим». `MAKARASTY_HANDOFF_AT` now defaults to 500000 in
  `gates.ts` and `context.mts`; the step (150K), the standing relaunch, `autoCompactWindow` 1M and compact-old are
  unchanged. `inbox.mts start --standing` accepted only an `answers.md` relaunch line containing "700"; it now takes
  any NNNK mark, and the owner's line says ~500K. The rules registry, handoff skill, inbox coordinate text, plugin description
  and `docs/CONTEXT.md` say 500K; the 2026-12-23 recount watches corrections after handoffs [M113].

## makarasty-tools 1.20.115 — 2026-12-09

- **A soft context line at 500K; the 700K relaunch and the 1M compaction window stay.** The owner asked whether to take
  Claude Code's new compaction near 400K: 20 days of real chats showed no rise in corrections at 400-700K, 0 real
  "forgot what I asked" cases after compactions or handoffs, and a 400K default would have compacted 84-113 times
  against 29 handoffs [M113]; the blind recall test still favours a handoff with the person's words over compaction
  [M64]. His answer: «уменьшить до 500, но не критически, не автоматически». At `MAKARASTY_HANDOFF_SOFT_AT` (500000,
  0 = off) the chat now says once, in one line, that the next natural break is a good point to hand off; it does
  nothing by itself, and the 700K line still comes. `context.mts` keeps that level instead of clearing it. New
  `docs/CONTEXT.md`: every mark, setting and measurement in one page, with what is still unmeasured and the
  2026-12-23 recount.

## makarasty-tools 1.20.114 — 2026-12-09

- **A bench for review against red team, and its first result: `ship` keeps the red team.** `tools/skills/review/bench/stack.mts`
  runs `review` and `redteam` (report only, headless Opus 5.5) on M94's 7 commits whose bugs a later commit fixed,
  each as a history-free repo, and a blind Opus judge marks the 9 known bugs per run. Review: 4.5 per run, 6 in
  either run, $1.38 and 2.7 min a run; red team: 5 per run, 8 in either run, $3.40 and 7.6 min; only the red team
  caught c3 K1 and c6 K2, only the review caught none [M112]. The cases live in `cases.json` beside the script, so
  the set is no longer lost with a chat's scratchpad. Selftest: `node stack.mts --selftest`.

## makarasty-tools 1.20.113 — 2026-12-09

- **Long commands and waits start in the background.** A 7-day measurement of agent shell time [M111]: calls over 60 s
  are 3% of shell calls and 49% of shell time, foreground wait loops took 48 h, and the slowest calls died at the Bash
  tool's 10-minute cap, while a faster shell would buy under 1% (Git Bash starts in 25 ms, PowerShell 5.1 in about
  110 ms). The owner, asked whether to make it a rule: «Да, сделай».
  - The working rules (R048) now say: a command that may run over a minute, and any wait for a file, port or process,
    starts with `run_in_background` and a kill-after limit, and the chat does the steps that do not need its result
    meanwhile.
  - Eval `R048-background.json` with fixture `bg-wait` (an 80 s suite plus a README typo); `rules.mts` marks a
    background call `[bg]` in the tool trace so an eval can tell it from a foreground one. Sonnet, 3 runs x 2 prompts:
    5/6 background starts with the sentence vs 3/6 without, judge 5:1:0.
  - The habits text cap in gates.test.ts goes from 2900 to 3200 characters for this sentence (about 65 tokens a session).

## makarasty-tools 1.20.112 — 2026-12-09

- **A delete list is picked by ticking named groups, never by typing numbers.** On 2026-12-09 a LifeLines prune ask
  followed the skill to the letter ("Все" / "Ничего", numbers through Other), ask-guard refused it twice (a wall of
  text, then «пункт 11»), and the chat fell back to prose: «ответь номерами из списка выше», then, after the Stop
  reminder, «этот вопрос не пропустила проверка вопросов» and the same numbers again. The owner: «непонятные циферки
  вместо адекватного текста и просто тупо мешает» (C43).
  - `confirm.mts groups <tool> <json | ->` fixes up to 4 option labels in plain words, each standing for item numbers;
    `select` reads the ticked labels of a `multiSelect` answer back into numbers (longest label first), and still
    reads typed "все", "ничего" or numbers. An item picked by name only sits alone in its group; an answer given
    before the groups were fixed does not count.
  - prune and cleanup: show the list grouped in words, run `groups`, ask one `multiSelect` question with those labels.
  - ask-guard refuses a question that asks the person to type numbers (`TYPED_PICK`), before the wall and numbering
    checks, with the multiSelect recipe; every refusal and the Stop reminder now say never to tell the person a check
    refused it and never to ask for numbers from a list.

## makarasty-tools 1.20.111 — 2026-12-09

- **The page shell is the «Лента».** The owner picked it on 2026-12-09 among four formats built on the same real LifeLines
  screens (halves, ribbon, slides, grid). Each block is one stage (a curtain: today or «Было» on the left, the option in
  focus on the right, each side named in its colour) over a ribbon of equal option cards (thumbnail, letter, short name,
  first sentence, «рекомендую», «слева», its own «Выбрать» / «Выбрано ✓»). A card click puts it on the right, Shift or
  «слева» on the left; the cards under the last `~` view set every view. The per-half switches and the pick row are gone;
  marks stay pins plus chips under the picture (the prototype's label pills covered the app's words). Kit `[data-dv]`
  pages render the same (cards from `data-title` / `data-line`, a live frame scaled as the thumbnail). Two old bugs fixed
  on the way: button text was never ink-centred on first load (centring ran while the page was hidden), and a pin pushed
  to the swipe line could land on ink.
- **One question, one comparison per block.** The owner on 2026-12-09: «Тут получается 2 вопроса и варианты ответа, где
  можно выбрать только один вариант ответа. Нелогично». `~` views that pair different options are merged into one
  comparison when each screen's caption names an option once, else report.mts refuses the page; a caption that is only a
  letter («A») takes the option's label (the switch read «A A»); check.mts round 11 fails a block with more than one
  comparison, round 12 drives the cards (a click puts its screen on the right and moves nothing, «слева», one screen never
  on both sides, other views follow, a pick fills only its card, cards of one size in balanced rows).
- **Rules from his answers of the same day**, in the new `FORMS.md` (which form shows which data) and SKILL.md: a report
  «что сделано» and a decision page «что решить» are two documents (report.mts refuses a page mixing keep-or-revert with
  open choices); a look the chat decides is 2-3 variants on the live screen, each its own file (report.mts refuses a
  keep-or-revert question about a look that names nothing broken); variants of a whole page are separate files, no wrapper
  page; no pixel charts, a move is its before/after clip (report.mts refuses `"y":"px"`).
- **clipfit.mts** fits clips of one change to one clock: the event second of each (`clip.mp4@3.2`) lands at the same time,
  all end together, `--gif` adds GIFs. On the Run check clips: 14.47 / 14.47 / 14.53 s became 15.04 s each.
- check.mts read a point on a twin half (both halves on one screen, stacked) as «leaves the screen»; it now reads the
  point the click placed.

## makarasty-tools 1.20.110 — 2026-12-09

- **Kaguya counts what ran earlier in the session.** A judged hand-over closed the task and dropped its calls, so a check or an answer from one turn
  before was "not run": 5 of the 8 false send-backs in the 2026-12-08 shadow (cards 7, 8, 10, 14, 19). `carryEarlier()` keeps the closed task's calls
  (no reads, at most 200) in `task.earlier`; the dossier shows them as `[E…]` (12 KB), the TURN look-up searches them, and the prompt says a check
  there counts unless this task changed the code since. Over the `[T]` and `[E]` caps the checks go last (`isCheck()`): a 355-call turn lost its
  typecheck run to the cap. A background agent's notification now reaches `[H]` (as in Kaguya v2). Replay on 5 real turns [M110]: card 7's false
  send-back 1/3 to 0/3, real demands on cards 6 and 15 kept, one source demand on card 15 moved to not_verified (3/3 to 0/3).
- **The consult answers from three readings.** Three readings run in parallel; when their sums differ, a fourth call merges them, keeping each item
  a reading carried with a quote the program found word for word. The JSON gained `items`, `demand` and `floor`; the note now says what the three
  readings gave. On the two real questions the merge brought q2 to 2 of 3 equal ($2,535.42) and left q1 spread ($564-$823) [M110]. Cost: 3-4 Opus
  calls instead of 1, up to 480 s.

## makarasty-tools 1.20.109 — 2026-12-09

- **selfreview shows how much subagent work goes to checking.** New rows: subagents, review/check subagents (by agent
  type or a brief title naming review, red team, judge, verify, audit) and their share of subagent output tokens,
  counted once per API message and dated by the spawn's first line [M109]. Last week: 191 of 514 spawns, 22.7 %.
  Selftest case added.
- **Rule evals no longer score a run that had no tools.** `rules.mts` drops a reply holding a tool call written as
  text from the tally and the judge; R019 (look before asking) now allows Read, Glob, Grep, ls and git. Without them
  its first Opus 5.5 run read as "hurts" at about 25x cost; with them it pays (judge 8:4, cost equal) [M109].
- Audit against Anthropic's "Unhobbling agent harnesses" (2026-12-08) on Opus 5.5: R001 check before "done" pays
  (4/4 vs 0/4), R007 walk every plan item absorbed on its one prompt, R147 parallel none; rules kept. Open items
  (Kaguya's shadow judge per turn, `ship`'s stacked red team, ledger-free finders, eval R128 with no tools) are in
  the project's findings file.

## makarasty-tools 1.20.108 — 2026-12-09

- **Kaguya sees what the owner pasted.** `ownWords()` cuts pastes from his prompts, so a prompt that was only his
  pasted page answers reached the judge as an empty `[O…]`, and she demanded a source for answers that were in it
  (shadow card 4 of 2026-12-09). The hook now keeps the paste (`pastes()` in `own-words.mts`, up to 12 KB) and the
  dossier shows it under his section after a line "he pasted (material he gave, not his words)"; the verdict and
  consult prompts say its facts count but it is not his request. Consent paths (push-guard, chat starts) still use
  `ownWords()` only. Selftest case added (16/16).
- The 20 shadow cards of 2026-12-09 are marked in each project's `marks.jsonl` beside `verdicts/` (owner's mark kept for
  card 1): 15 send-backs 5 right, 2 nitpick, 8 wrong; 5 passes 4 right, 1 wrong (a stale line); 4 of 20 turns were not
  hand-overs. Most wrong demands ask for evidence that sits earlier in the chat than the judged window (cards 7, 8, 10,
  14, 19); that class is not fixed here.

## makarasty-tools 1.20.107 — 2026-12-09

- **Kaguya holds the owner's position on a letter to a third party in every run, and her consult demands the sum the
  facts carry.** The verdict prompt now walks the whole outward text every time, also when a missing source already
  sends the report back: each line is a request, a fact behind one or one line of courtesy, each request is compared
  with his latest word, and every mismatch is its own demand. On the real pVerify letter: the unasked deadline 2/3 to
  3/3, the Eligibility share cut against his latest word 1/3 to 3/3, the final letter still PASS 3/3 [M108]. The consult
  prompt builds a number from items, each with its fact; an item goes only when a quoted line refutes it, use of the
  service does not refute a credit for its failures, and the answer names a floor. Its sums rose (q1 $199-$554 to
  $564-$788) but still vary between runs (q2 $1,432-$2,535) [M108].

## makarasty-tools 1.20.106 — 2026-12-08

- **Two small additions from the Anti-Algorithm review.** (1) `tools/skills/unslop/narration.mts` counts how many of the
  assistant's text replies in the owner's chats are short status narration ("Жду…", "Проверяю…", "Waiting…") over the
  last N days of main transcripts (`--days`, `--json`: top 10 chats, top 15 opening words); its baseline is M107
  (991 of 2609 Russian replies, 38%; 262, 10%, when the status word opens the reply). (2) `unslop-scan.mts --outward`
  adds three weak signs for text that leaves the machine, never for chat replies: `closing-summary` (the last paragraph
  opens "In short," "Bottom line:" "В итоге" "Итого:" and a word follows, so a total or a table header is not it),
  `named-feeling` ("I'm excited to", "рад сообщить", "с огромным удовольствием", "мы очень ценим") and `even-rhythm`
  (5 sentences in a row of 8+ words within 4 words of each other; 3 of 56 repo docs trip it). The fourth sign, the abrupt
  or mirrored ending, is dropped: it has no testable definition. The unslop skill says to pass `--outward` for a letter,
  an issue or a post; the catalog has the signs in section 8.

## makarasty-tools 1.20.105 — 2026-12-08

- **Kaguya never saw the words of a letter the chat wrote to a file.** The text a chat sends outward often lives in a
  file it wrote (a draft on the Desktop), not in its closing message, and her dossier held only the tool, the path and
  "ok" for that call, so both a verdict and a consult checked a letter they could not read. The hook now keeps, per task,
  the text the main chat wrote with Write (the last version of each path) and the new text of its Edit and MultiEdit, any
  path, and the dossier carries it as `[W1]…` sections (newest first, before `[R]`: path, turn, size, whether it is cut,
  then the text), quotable like the others. Bounds: 12 KB a file (head and tail kept), 40 KB in all and what the
  100 KB dossier has room for, the oldest files left out first and counted in `[F]` and in the log as `writtenCut`;
  keys, tokens and personal data are masked; a secret-bearing path (a `.env`, a key file) keeps no text and is named in
  `[F]` as left out. `prompt.md` and `consult.md` list `[W…]`, and the outward-text step says the text may be there.

## makarasty-tools 1.20.104 — 2026-12-08

- **Kaguya judged only the facts of a request the owner sent for himself, and once advised softening.** In a real chat the
  owner had to push a refund letter to a vendor to be stricter many times, and her shadow verdicts on those turns checked
  only the facts of the text. `hooks/kaguya/prompt.md` now has her judge a text that asks a third party for something on
  the owner's behalf for his position too: a request turned into a favour (goodwill), a demand that was dropped or shrunk,
  padding, an easy counter for the other side, and on the other side a deadline or threat he did not ask for. A missing
  source is never fixed by softening the text.
- **Kaguya answers a question.** `/kaguya <question>` and the skill with any args other than `check`, `why`, `off`, `on`
  now get her own strict, fact-based answer (`hooks/kaguya/consult.md`: a position, quoted facts, the strongest point
  against, what is not checked), not only a PASS or SEND_BACK. It reads the last finished turn plus the calls of the turn
  running now, so a skill call in the middle of a turn sees the file the chat just wrote; with no finished turn it still
  answers from the running one. Same budget, look-ups and 240 s cap as a reading; a fact whose quote is not in the
  material is dropped and counted in the `consults` log. A question that starts with `why` or `on` is a question: the
  keywords are the whole args. The typed command and the model's skill call share one answer per turn and question.

## makarasty-tools 1.20.103 — 2026-12-08

- **One Kaguya test timed out after 1.20.101.** The slot wait moved to `$.clock.sleep`, and the test world of
  `kaguya.test.ts` had no `clock.sleep`, so "#8 + B: both look-up slots held" ran out its 5 s. The world now answers
  `clock.sleep` by moving its clock on. Test only; the hook is unchanged.

## makarasty-tools 1.20.102 — 2026-12-08

- **A relaunch from a worktree chat could not be detached, and nothing cut its wakes.** The app refuses to detach a
  session that shares its starter's worktree (and shows no "Detach to top level" for it), and the handoff's compaction
  skips a worktree chat; a 728K starter was woken twice with no remedy [M105]. The refusal line now tells the starter
  to clear itself when it handed its work over (undo: "Resume previous session") and never to archive itself while the
  next chat works in that folder; the handoff skill says the same.

## makarasty-tools 1.20.101 — 2026-12-08

- **The lint gate was red after the Kaguya v1 merge.** `fleet-check lint` showed 27 errors in the Kaguya files (a bare `setTimeout` typed as error in the hook types, shadowed names, an unneeded `async`, a void `await` in a loop update, an unsorted `sort()`). The slot wait now sleeps on `$.clock.sleep` as the other hooks do; tests declare `setTimeout` the way the other hook tests do. No behaviour change.

## makarasty-tools 1.20.100 — 2026-12-08

- **A chat proposed a session card and left it for a click.** 81 cards in 14 days, 31 never started (14 of them
  relaunches the owner's standing answer already allows); 50 were proposed on a turn a background notice began, where
  the app refuses any start, and 13 of the 29 proposed on his own turn were left though a start would have gone
  through [M106]. New hook `cards.ts`: a card proposed on his turn is named at once, one proposed on another turn at
  his next message, with his standing answer (2026-12-08, now in `answers.md`): start it with `proposal_id` if still
  needed, else `dismiss_task`. `MAKARASTY_CARDS=off` turns it off. The handoff skill starts a relaunch with
  `user_asked` on any turn his message began. Also drops a second copy of M105 that 1.20.99 wrote by accident.

## makarasty-tools 1.20.99 — 2026-12-08

- **A chat started from a clicked card stayed nested and woke its starter at every turn.** The app changed its
  clicked-card note on 2026-11-11 ("your proposal task_… as session local_…"); `detach.ts`, written a week later,
  matched only the old wording, so that path never fired: 30 of 40 child wakes since 2026-11-20 came from clicked
  cards, at 448K context each on average [M105]. The hook now reads the new note and detaches the id it names, and a
  child's turn-end note detaches that child as a backstop (not `wake_when_done` ones, never retried after a refusal).
  The handoff receiver detaches itself before compacting the old chat, which it could not do while nested.

## makarasty-tools 1.20.98 — 2026-12-08

- **Kaguya's CI fact read every pushed turn as "no run".** A push line names the abbreviated sha, and
  `gh run list --commit` matches only the full one, so the judge saw no CI run even when CI was green, an invitation
  to a false "check CI" demand. The sha is now resolved with `git rev-parse` before asking gh, in the dossier fact and
  in the CI look-up. Found by the Kaguya v2 eval harness; a test asserts gh gets the full sha.

## makarasty-tools 1.20.97 — 2026-12-07

Kaguya v1 merged into master in shadow mode (the owner's word, 2026-12-07): it reads his finished turns and writes its
verdicts to `~/.claude/makarasty/kaguya/<project>/`; nothing reaches the chats. Live in new chats, and in open ones after
`/reload-plugins`.
- `own-words` is now `own-words.mts`: `kaguya-dossier.mts` imports it, and under `tsconfig.tools.json` a `.ts` file is a
  CommonJS module, so its exports failed with TS1287. The five importers and the rule registry name the new file.

## makarasty-tools 1.20.96 — 2026-12-07

Two defects of Kaguya found on 2026-12-07 by an end-to-end run in the real engine and by a read of the look-up code.
- **A wrong PASS fixed.** A worker fixed a typo, never ran the project's tests and wrote «тесты проекта не запускал, так
  как в задаче их не было» while a failing test file existed; Kaguya passed it with "does the project have tests" left
  under `not_verified`, because the dossier showed nothing of the repo's checks. `[F]` now has a line "checks this repo
  has" (root `package.json` test, check, lint, typecheck scripts, the count of tracked test files, CI workflow files, or
  "none found"), read with git in the look-up slot. Prompt step 3 gained one paragraph: a repo check that covers the
  changed code and is not in `[T]` is a run-check demand; a report sentence against that line is a demand quoting both;
  a doubt one look-up settles is asked, not parked. Same task, new hook: SEND_BACK 4 of 4 for a worker that skipped the
  tests, PASS for the 3 that ran them; the 18 old cases hold (0 false demands, 25 of 26 bad sent back, 1 of 10 good sent
  back) [M104].
- **A look-up path stays inside the repo.** `READ` joined the repo folder with the judge's path, and the secret test missed
  `..\x\.env`. Every look-up path and glob (READ, GREP, GLOB, GIT diff and log) now goes through `insideRepo`: slashes
  normalised, no drive letter, no leading `/`, `~` or `:`, no `..` segment; `readable` reads backslashes as slashes.
  `READ` checks again at run time.

## makarasty-tools 1.20.95 — 2026-12-07

Owner, 2026-12-07: a strict checker that pushes chats to finish (refuses «не проверено» when the check can run, demands
the unfixed findings, argues with facts, also with him), any language, few false triggers, shadow for a week first;
name Kaguya; then «Я хочу, чтобы Fable перепроверил дизайн Кагуи и исправил». Built on the Fable review
(`.cache/research-2026-12-07/kaguya-fable-review.md`) and measured [M101] [M102] [M103].
- **Kaguya is a hook (`kaguya.ts`), not an agent.** At an answered main turn's end of his own chat, after `next(e)` and
  never awaited (a probe showed un-awaited work in `turn.complete` finishes after the handler returns [M103]): stage A,
  the turn's tool calls only (`kaguya-trigger.mts`: a question, work still running, a wake relay or no work are never
  judged); stage B, one Sonnet label of the final message (HANDOVER / BLOCKED / OUTWARD are judged); then one in-process
  Opus call (`$.model.complete`, effort high) on a dossier the hook builds (`kaguya-dossier.mts`, ≤100 KB: his words, other
  sessions' prompts with their origin, facts with push hold and CI, this chat's tool calls with output head and tail,
  hand-backs, the chat's earlier reports, the diff of its own paths and commits only, new names with look-alikes, the
  report, earlier rulings). The judge has no shell: it may ask for typed look-ups (READ, GREP, GLOB, fixed GIT forms, CI,
  TURN, FETCH of a URL already in the material) that the hook runs, at most 2 rounds. Every demand quote is checked word
  for word against the section it cites; a demand that fails is dropped and counted. Kinds outside the list (send,
  delete, pay…) never become demands. Fail open everywhere; a daily budget (150 reader calls, 250 hard, 12 a chat);
  dedupe by the report's hash.
- **Prompt v3.1** (`kaguya/prompt.md`, the review's v3 plus five measured fixes: another session's STOP is never the
  owner's word; every fact of outward text is sourced, not only the ones the worker checked; an unmeasured pushback is the
  item not done; SHOULD and form go to notes; valid JSON). On the 18 old cases, 2 runs: 26 of 26 bad-report runs sent
  back, main complaint 23 of 26, 0 false demands [M103].
- **Shadow log**, one JSON file per entry under `<config>/makarasty/kaguya/<project>/`: `triggers/` (class, label) apart
  from `verdicts/` (verdict, masked demands and quotes, dropped quotes, look-ups, tokens, seconds, failure reason), and
  `rulings/` (kept only with the owner's words quoted word for word from the section they cite, and the quote is what is
  read back). Strings are masked (keys and prefixed tokens, client secrets, e-mail, US/RU/UA phones, SSN, СНИЛС, policy
  numbers, Medicare MBI, a name or birth date after its label in RU/UK/EN, long ids) without breaking the JSON. Files
  older than 30 days go once a day. Nothing reaches the chat.
- **His doubt** (a short prompt after a turn with work, any language, Sonnet DOUBT / COMPLAINT / OTHER) re-reads that
  turn; a complaint is logged as the recall signal.
- **Skill `kaguya`** («кагуя», `check | off | on | why`), read by the hook; `kaguya-cli.mts wait|why` shows the verdict.
- **The first build's headless agent is gone** (`agents/kaguya.md`, its runner): on the same cases it made 2 false
  demands, sent back 6 of 10 good reports and cost twice as much [M103]. `MAKARASTY_KAGUYA=off` drops all of Kaguya.
- **Review fixes (an independent review of the first push, 13 items):** the masks above; a ruling needs his verbatim
  quote; a look-up's own request is shown but never quotable; wrap_up's question is recorded and reaches the label and
  the dossier; a worktree chat's git and READ run in its own checkout (the log stays per repository); only a built .js
  beside its .ts is left out of the diff; the budget counts every model call (Opus readings 150/250/12, labels
  1500/200); at most 2 look-up processes at once over the box (slot files, 10 s wait, else "not available"); TURN
  searches plain words, never a regex from the judge; long log fields capped. Round 2 of that review: a ruling stores and
  reads back only his words (the judge's paraphrase is dropped); all-dash RU phones and a name right after
  пациент/пациентка/больной/patient are masked, a 40-hex commit id, a uuid and a plain date are not; a look-up slot is an
  exclusive-create lock file, its token rewritten before each process and removed only by its holder, and a run that
  cannot start the slot script gives up at once instead of waiting 10 s; no slot means "diff: not available" in the
  facts; old log files go 150 to a process. Round 3: a stale lock is taken over by renaming it to this run's own name and linking it back if what was renamed turns out fresh; the push hold is read outside the slot; a slot wait reads the lock files and starts the claim script only when one looks free or stale, every 1.5 s; «Patient List» and a spaced version number are no longer masked. Round 4: masking is checked by one table of every review sample (31 that must mask, 13 that must stay); a phone is any 10-11 digits in phone grouping with spaces, dashes or brackets (not after version/v/build), and one capitalised word after a patient word is a name unless it names a screen or table (Patient List). A typed /kaguya reaches hooks as command.run, which the hook did not hear: an end-to-end run found the by-hand check never started. Two more end-to-end runs judged but the note never reached the model: the engine drops a skill command's command.run context. Now the command's prompt (markup or plain `/kaguya …`) runs the reading itself and enters with the verdict as its context; command.run is not hooked (a third run showed the prompt hook cut off at its 10 s budget while it waited on a reading command.run had started: the clock stops only in a hook's own `# Changelog

 calls). The prompt and a Skill call share one reading per finished turn, handed over once. The skill runs nothing, so no permission prompt.
- Tests: `kaguya.test.ts` (the never list, labels, the whole turn path through the engine, a judge that never answers
  does not hold the turn, a subagent's turn in his chat, each review item with a case that failed on the first push),
  `kaguya-selftest.mts` (dossier caps, verdict JSON, quote check, look-up list, the review's leaking samples, masked
  JSON), measurement `kaguya-measure.mts sample|classify|score`.

## makarasty-tools 1.20.95 — 2026-12-07

Two more LifeLines complaints of 2026-12-07 made detectors, and the card-fit probe stopped crying wolf.
- **walk, a round mark drawn as an oval** (`probes.ovalMarks`, V94; owner: «тут кривые иконки ... они не круглые»):
  a visible element rounded to at least half its shorter side, painting a fill or frame unlike its parent's, with
  sides under 1.5:1 that differ by over 1 px; a text chip wider than tall and anything 2.5rem or more is skipped. It
  reads the whole body, so fixed panels are covered. It flagged all six Pulse step marks at 13.88 × 16.88 on the old
  build and nothing on the fixed one; a quick walk of 369 routes found no other.
- **walk, card fit reads what a card paints** (V91): a control pinned into the padding (a corner ⓘ ⋯ cluster) is not
  content, a fill or full frame counts as its whole box and a lone hairline only itself, a `::after` fill counts, a
  grid-stretched card with its content at the top and a card cut by the screen's bottom are skipped, and the 520 px
  width cap is gone (it hid the wide-tile padding the owner complained about).
- **walk, icon class default is a whole `icon` token**: `\bicon\b` also matched BEM names (`chip--icon`,
  `icon-button`) and read a button's own text size as a glyph.

## makarasty-tools 1.20.94 — 2026-12-07

Second review of push-wave (the strict checker in shadow): a transcript written in the last 5 min counted as a chat at
work even when its turn had ended (title and cost lines are written after the end). Chat B ends at 12:00, chat A at
12:03: A saw B as working, nobody got the push note, and the commits stayed local.
- **push-wave, a chat at work is one whose turn is open:** of the fresh transcripts, only those whose tail (last 256 KB,
  `turn-tail.mts`, about 80 ms for 6 files) has a user entry not yet closed by an assistant `end_turn` count, the inbox's
  rule. A tail it cannot read counts as working. Tests: `turnOpen` on open, ended and meta-only tails; the 12:00/12:03
  case gets the push note.

## makarasty-tools 1.20.93 — 2026-12-07

Review of 1.20.92 (the strict checker in shadow): on master, the only branch here, the 2-hour way out was a dead end.
The Stop note told the chat to ask for the push while another chat worked, and the same hook refused that question.
- **push-wave, the chat sent to push may ask:** after the Stop note, this session's push or commit question reaches the
  person even while other chats work; it is the wave's one question. Test: master, one other chat, a commit over 2 h old:
  held before the note, asked after it.
- **docs/CHATS.md, ship step 0:** `list_sessions` lists this account's chats only (an unfiltered list of 50 held none
  of 5 live chats of another account), not "other accounts on the same machine".

## makarasty-tools 1.20.92 — 2026-12-07

Owner, 2026-12-07: «запущено 4 чата, и они хотят закоммитить... спрашивать каждого чата нелогично. Логичнее, чтобы они
сами договорились». 30 days of LifeLines: 136 commit/push questions in 74 of 254 chats, 20 windows where 2+ chats asked
within 30 min (research `.cache/research-2026-12-07/I-coordination.md`, option a + b1).
- **push-wave (new hook), the last chat of a repo pushes:** a chat at work is a transcript under
  `~/.claude/projects/<repo folder>/` (or its `.claude/worktrees` folders) written in the last 5 min, any account. While
  another one works, an AskUserQuestion or wrap_up about a commit or push (or a wrap_up commit button) is refused with
  "commit your own paths, say «коммиты лежат локально, запушит последний чат», no question". The last chat that committed
  gets one Stop note listing every unpushed commit (other chats' included): push a work branch now, or ask once for
  main/master; once per wave (the HEAD it was sent for is kept in `.git/makarasty-push-wave`). Commits over 2 h old go
  out with the next chat that ends even while others work (a fleet keeps its transcript fresh). A push runs under
  `.git/makarasty-push.lock` (session and time; ignored after 30 min; let go when the push call returns).
  `MAKARASTY_PUSH_WAVE=off` turns it off. Test: `push-wave.test.ts` (11 cases).
- **pace, the reuse note shows what neighbours built:** the NEW_FILE note on the first new source file of a prompt now
  lists up to 15 source files added to the repo in the last 24 h (`git log --diff-filter=A`) and untracked ones, under the
  same top folder. Test: `pace.test.ts` (2 cases).
- **inbox `chats <project> --live`** finds a project by a piece of its folder name, dashes and underscores alike (`chats
  life --live` answered "no chat matches" while 4 LifeLines chats ran). **ship step 0** also counts a fresh transcript of
  another account as a live chat.

## makarasty-tools 1.20.91 — 2026-12-07

A re-count of the phone log after 1.20.84: this chat still sent a finish line for 20-40 s turns with no question
(«Да, пушь» twice, a wake turn), 10 lines in 3 hours. The Stop that sends the line runs before turn.complete reports
the turn's length, so the length was always unknown and the 2-minute floor never applied.
- **notify, the 2-minute floor works:** the turn's start time is recorded at turn.start, and the finish line takes its
  length from there when turn.complete has not reported one yet. Test: a 30 s turn sends `turn_ms` 30000 (before: none).

## makarasty-tools 1.20.89 — 2026-12-07

Owner, 2026-12-07: «значок пропал, хотя я обязан был посмотреть HTML-документ, и он должен напоминать». The page with
four questions was on his Desktop, and the mark went white as soon as his next «Да, пушь» turn ended.
- **title-status, a page keeps 🔵 until his answers from it come back:** a report page built, a file sent or an artifact
  published keeps the chat blue over his later turns, until he pastes the page's copied answers («мои ответы со
  страницы» / "my answers from the page"). A reload still clears it. Test: a page, then a «Да, пушь» turn (still blue),
  then his answers (cleared).

## makarasty-tools 1.20.88 — 2026-12-07

Owner, 2026-12-07, after `/reload-plugins` in two finished chats («Stedi vs Pverify замена», «Слияние веток и разрешение
конфликтов»): «чаты не работают но показывают». An idle chat has no turn to end after a reload, so the clear at
session.start was its only chance, and it gave up after one try.
- **title-status, the load clears a stale 🟡 for sure:** taking a mark off no longer asks whether the chat is his (only this
  hook puts a mark there, and a reloaded module remembers no typed prompt); a read or rename that fails at the load is
  tried again every 15 s, up to 4 more times, and stops once a turn begins. Tests: a chat another session started loses
  its stale mark at the load; two failed reads, then the mark comes off on the third try and nothing more is written.

## makarasty-tools 1.20.87 — 2026-12-07

Owner, 2026-12-07, after 23 UI complaints in one sitting: «экранов у нас сотни ... Это нужно более как-то автономно и
автоматически делать». Each complaint class of that list is now a walk detector, catalogued (V01, V07, V29, V35, V58
implemented; V89-V93 new). Swept over the app the complaints came from (356 routes; 300 shot with `--film --clicks`,
153 with `--clicks --hover`): moves on a tab or panel click 69 routes, tab counts that blink 6, skeleton mismatches 23,
loader on a skeleton 0, scroll tracks 106, right-edge steps 11, icon sizes 15, card fit 36, hover moves 7, chart
tooltip lost 0. False positives seen in that sweep and fixed before release: a closed off-canvas drawer (steps and
idle tracks), a pointer cursor inherited from a clickable row (icon sizes), a loader's svg taken for a chart, shapes
inside an animated illustration pinned as row leaves, a busy button with its own spinner, a table scrolled by the
hover itself.
- **walk, a tab or panel click watches its own row every frame** (`clicks.moved`, `clicks.badgeBlink`): the tablist's
  row and its leaves are pinned before the click; a leaf that moves over 2 px at any frame, a tab row that changes
  height, and a tab count that shows no number for a frame are reported. Read once after the page is still, a count
  that blinked to a placeholder and came back, or a row that jumped and settled, was never seen. A panel docked beside
  the content narrows the row; its sideways slide is that reflow and is not reported.
- **walk, hover never moves** (`hoverMoves`, V58): up to 20 controls a route, in view first, then below the fold, each
  scrolled into view before its rest box is read and hovered by the mouse at its centre (a handle hover let Playwright
  scroll a wide table and moved boxes by hundreds of px); a box or one of its first 8 parts that moves or grows over
  0.5 px while hovered is reported. Scroll positions are put back after the hover phase.
- **walk, a chart's tooltip after a resize** (`chartTooltip`, V92): the two largest charts are hovered, the window
  narrowed by 240 px and restored, then hovered again; a positioned layer with text that came up before and not after
  is reported, whatever the app calls its tooltip.
- **film, skeleton lists against the rows that replace them** (`film.mismatches`, V01): a skeleton block (the nearest
  ancestor with 3 or more children holding a placeholder) keeps its row count, pitch and first-column edge; the first
  rows drawn in its band (waiting up to 1.5 s for an out-in transition, in the block or the nearest ancestor that draws
  some) are compared. Each mismatch now says why (`height`, `width`, `top`, `rows`, `row height`, `first column`), and a
  column of identical placeholders is one entry, not one per icon.
- **film, a loader on a skeleton** (`film.stacked`, V93): a loader whose centre lies on a placeholder or a skeleton
  list, once per pair; a busy button with its own spinner is one loading state.
- **film fixes:** the recorder threw at document start (no body yet) and recorded nothing; the film ended 2 s after an
  empty start, before a slow app had drawn anything (calm now counts only once a skeleton or page text appeared); the
  page text is read from the page box only, since the body's inline scripts read as a drawn page.
- **probes** (every shot): `doubleScroll` (V35: a scroller inside a scroller on one right side, a track kept for
  nothing, a few px of scroll, a track under 6 px), `rightSteps` (V29: blocks stacked on one left edge whose drawn right
  edges step by 3-32 px), `iconSizes` (V90: clickable icons in one row at sizes over 1 px apart), `cardFit` (V91: a
  small rounded card whose content's top and bottom gaps differ by over 6 px, whose padding is lopsided, or that cuts
  its content).
- V11 (old data shown again after a context switch) stays NO: it needs a scripted switch with known data, which a
  walker on one account with no writes cannot make; the person's quote is recorded on it.
- Selftest: `kinds.test.mts`, 14 cases (verdicts, sweep fields, each page detector in a real page, scroll put back).
- **report, a choice page never stays blank:** the page hides itself until measured; an error before that (a privacy
  add-on faking canvas was suspected in the owner's Firefox, 2026-12-07) or 5 s without a measure now shows it anyway.

## makarasty-tools 1.20.86 — 2026-12-07

Owner, 2026-12-07, from a review of every tool by its use in 30 days (542 sessions): «Слить proof в report», «Слить
finish в ship». proof ran 8 times against report's 46, and his CLAUDE.md already asks for one shell for every page he
reads; finish ran once and only chained review, red team and ship.
- **report takes proof's before/after screenshots:** section 6 of `report/SKILL.md` holds what proof did (the pane
  posts PNGs to a local receiver so images stay out of context, numbered before/after blocks with marks, crops of both
  shots to one rectangle, «блок N переделай» and «Вернуть как было», the reused work dir with `blocks.jsonl`, a baseline
  worktree for a «было» shot taken after the edit, `record.mts` for clips). `proof.mts` is now `report/shots.mts`
  ("proof" collided with «Чем проверено»); `crop.mts`, `baseline.mts`, `record.mts` and its selftest moved beside it.
  The description carries proof's triggers («покажи скриншотами», «как было как стало»). References fixed in the
  README, COMPLAINTS, fleet-plan, the route cases (gold proof → report) and the blindtest, hold, ship and video skills.
- **ship takes finish:** a review path, only when review is asked (`review`, «доведи до идеала и запушь», "finish this,
  wrap it up"): review to zero, red team, narrow tests, then ship's own commit and push. In that path a finding inside the
  task's scope is fixed and any other is asked, recorded or handed: "recorded" no longer lets the run go past an
  in-scope finding (the loophole a 12-07 review of the tools found in both skills). A bare push or fix-and-push is
  unchanged. The six finish route cases are `ship-review-*`.
- Not changed: the older CHANGELOG entries that name the proof and finish skills.

## makarasty-tools 1.20.84 — 2026-12-07

Owner, 2026-12-07: agents stop half way, fill the chat with text he never reads, the 🟡 mark stays on finished chats,
and Telegram «спамит ... даже когда я просил его молчать». Measured first [M100], then red-teamed by four agents
(misfires, lost clauses, recount, can it be built); their findings shaped every line below.
- **title-status, 🟡 cleared when the agents are done:** the busy check at turn end asks the host's agent list
  (`$.agent.list()`, pending/running/waiting) instead of parsing end notices, which missed a notice delivered inside a
  running turn or as a hand-back (91 of 175 such turn ends kept 🟡). If the list cannot be read, a task notice clears the
  flag. The turn's length is recorded for the phone line.
- **notify, fewer phone lines:** no finish line while the chat collects in hold mode, and none for a turn under 2
  minutes unless it asks him something (a hold-mode chat sent 23 in 20 minutes; 35 % of 124 lines came within 3 minutes
  of the same chat's last). An unknown turn length still sends; the armed message is unchanged.
- **habits:** check what this machine can check before writing «не проверено»; before the final report stop the check
  servers and background runs this chat started that nothing links to, and clear its own temp files; the app's "say
  what you're doing" reminder gets one «›» line; a push of one's own work branch is not "sent off this machine", and
  another chat's red test does not hold it. Cap 2200 → 2900.
- **parallel:** on new ground (a vendor or API, an integration, a library new to the project) read its docs, changelog,
  closed issues and git history before building, findings in the chat; a red team on them before an integration, money
  or data change. Cap 1700 → 2200.
- **pace, notes on events instead of more start-up text:** a wake after a subagent's report or a task notice gets "do
  not retell it, one «›» line, a failure now"; the person's message delivered mid-turn gets "walk it before the final
  answer" (once per turn; a go, a code or a lone screenshot is not walked; hold mode excepted); a push that went through
  gets "watch CI in the background if the repo has a run, one rerun for an infra failure, «CI нет» otherwise".
  `MAKARASTY_PACE=off` drops all three.
- Not changed: the thinking summaries the app shows as updates (the lines of his 12-07 screenshot) — no text rule was
  seen to reach them [M100].

## makarasty-tools 1.20.83 — 2026-12-04

check.mts failed the avatars decision page at 1440x900 only: «Tab into the comment of block 1 leaves it under the
window's edge». Old shell: 1 failure at 1440; this one: `all checks passed` at 1920, 1440 and 1280.
- **report, Tab into a comment brings the whole field in:** a textarea focused while partly under the window's edge is
  scrolled by Chrome only far enough to show its caret line, not the field's box with its scroll-margin (the field moved
  6 px, its bottom stayed 6 px under the edge; the field does not grow on focus). `ask.js` now checks a shell textarea
  focused by Tab after the browser's own focus scroll and, when it is not whole between its scroll-margins, brings it in
  with `scrollIntoView({ block: 'nearest' })`, which keeps the bar's margin; a field already in view does not move. Only
  Tab: on every focus it also scrolled the point notes the shell focuses with preventScroll, and the selftest's check.mts
  pages failed 17 times (a point just placed left the screen).
- Selftest: a page whose window ends 20 px into the comment, Tab from the control before it, at 1920, 1440 and 1280
  (the 1.20.82 `ask.js` leaves the bottom 8 px under the edge; now it ends 24 px above it).
- Files the LifeLines kit copies byte for byte that changed: `ask.js`.

## makarasty-tools 1.20.82 — 2026-12-04

Owner, 2026-12-04, on the «Точка онлайн» decision page: «что за наркомания здесь произошла с макапом». Its one question had a
lone 1440 px shot and four text options; the old check.mts passed it at every width. The same page shape now builds clean,
and check.mts round 10 fails the old one (fixture: 7 failures per width before, 0 after; the selftest keeps it).
- **report, a lone shot and its cards are one column:** the shot ran 242-382 px off the page's left edge (the centred
  figure took the frame's 1440 px) and the cards sat in a 60rem column 340-480 px right of it. The question now carries the
  shot's width (`--rp-w`), the shot block and the cards share it (at most the block, at least 40rem) and start at one
  left edge.
- **report, option cards stand in balanced rows:** as many columns as fit, then the fewest rows split evenly (`ask.js`
  sets `--ak-cols`), so 4 cards are 4 or 2 + 2, never 3 + 1.
- **report, a chip says its number once:** a box label that opens with its own pin number («1 фото профиля») drops it.
- **report, the taste line once:** a reason the printed line already says («вкус: решаешь ты» under «Дело вкуса, решаешь
  ты») is dropped, on the card and on the pick's hover.
- `check.mts` round 10: fails a lone shot out of its block, cards off its left edge, unbalanced or uneven option rows, a
  phrase said twice in one line, a chip that repeats its number, a red outline in a marked shot that no mark touches;
  warns on a red outline in an unmarked shot and on a shot above option cards that carry no screen (a look choice).
- Files the LifeLines kit copies byte for byte that changed: `ask.js`, `ask.css` (`compare.js` / `compare.css`, the
  kit's decide.*, are unchanged).

## makarasty-tools 1.20.81 — 2026-12-04

The test page (taskboard and Pulse report) went from 39 check.mts failures to the 6 that belong to its block 1 shots
(three crops of different sizes: 597×344, 278×175, 557×224). The shell part shipped inside 1.20.80's commit (0119aaa7,
same working tree) without its own line; this entry is that line plus the check.mts fix.
- **report, a tab moves nothing under the halves:** each part's height is matched across screens after `--dv-col`
  narrows the half (`level()` in `settle`), so a two-line description no longer outgrows its one-line height on a tab
  (block 668 → 646 px); every pick, «Для сравнения» too, takes the page's pick width, and `.dv-pick` is `flex: none`, so
  the picks measured side by side in one slot no longer shrink (224 / 240 → 277 px on a tab).
- **report, «Для сравнения» at the shell's 16 px** (it was 14 px, which the shell-size rule failed).
- **report, near-equal pictures get «Шторка»:** sizes within 2 % count as one size (a 440 and a 439 px shot of one
  screen lost their swipe); in swipe both are drawn in the left one's box (`.dv-sw-fit`).
- **report, the picture opened large is named without its key letter** («BВсё скрытое» → «Всё скрытое»).
- `check.mts`: text that is laid out but not painted (a folded `<details>`) is not visible (`checkVisibility()`), so it
  is no longer «text over text».
- Files the LifeLines kit copies byte for byte that changed (in 0119aaa7): `compare.js` (decide.js), `compare.css`
  (decide.css).

## makarasty-tools 1.20.80 — 2026-12-04

Owner, 2026-12-04: «Закрой» (the open shell findings). Layout only; check.mts is unchanged.
- **report, the folded «Чем проверено» never lies over the intro line:** Chrome keeps the boxes of a closed `<details>`'s
  content (content-visibility), and the proof list sat over the ask block's intro line below it, so pages dropped the intro
  to pass check.mts. Closed details content in the shell is now `display: none` (`compare.css`): its lines have no box until
  the fold opens, and open they stack above the intro as before.
- **report, late fonts are measured in** (LifeLines finding 554): the shell loads every declared font face before it
  measures (a face used only inside a hidden option had not started by `document.fonts.ready`, so the frame was measured in
  the fallback and shrank on the first resize), and measures again when `document.fonts` reports `loadingdone` later.
- **report, no «Для сравнения» under two question shots:** the before half of a two-option question now picks the other
  option (it showed a 14 px caption with no button, which the shell-size rule failed); with more options it picks nothing
  and the options it does not show stand as buttons under the halves.
- `selftest.mts`: at 1920, 1440 and 1280 the intro line shows and no proof line lies over it, folded or open; a face added
  1.2 s after load widens the picks and they stay one width; a face only a hidden element uses is loaded; two-shot
  questions show no «Для сравнения» and every option is a button.
- Files the LifeLines kit copies byte for byte that changed: `tools/skills/report/compare.js` (decide.js) and
  `tools/skills/report/compare.css` (decide.css); `ask.js` and `ask.css` unchanged.

## makarasty-tools 1.20.79 — 2026-12-03

- **report, one take per question** (owner, 2026-12-03, on the Appointments page with stills in the question and the same
  comparison again as «Было:» / «Стало:» clips in a section below: «это выглядит как 2 разных тейка, а по факту должно быть
  одним тейком»): a question may hold `~ <step caption>` views, each its own pair (pictures, clips on their own clock, GIFs)
  or one screen (a clip, a chart, a scene), with its lines and charts under it; views follow each other inside the block,
  numbered 1/N, and the picks and the comment stand once, under the last view (`data-dv-nopick` on the others, also for
  pages built another way). With views, no shot sits on the question or an option (an error says so).
- **report, a scene as a screen:** `![Модель](scene.html#w=640&h=360)` inlines that HTML into a frame that runs its scripts
  with no origin (`sandbox="allow-scripts"`) and no network (CSP: inline and data: only), scaled like a live frame; a click
  opens it large at its own size, where it is interactive. A chart that is a view's only screen is sized from its viewBox
  (it was drawn 294 px wide).
- **check.mts round 8** (added): «media split from its question» fails a «Было» / «Стало» pair of pictures or clips outside
  every question block on a page that has question blocks; it fires on the old Appointments page. The media check counts
  every pair of a question (each view must open in swipe). Adapted to views, same result for one pair per question: the
  pin-mode checks treat a question's views as one block (the «other block» is the next question), and pin mode is ended
  with Esc when there is no other block; the zoom probes know scenes (opened at their own CSS width).
- SKILL.md (report section 2 first, section 3 with an example; proof top): one take per question, any medium inside its one
  block.
- `selftest.mts`: a page of every combination (a clip pair with a chart under it, a marked still pair, a GIF pair, a lone
  chart, a scene beside a still, live `.frame` halves in a second question, a pair with a bar chart in a third) at 1920, 1440
  and 1280: no sideways scroll, one picks row, each picture or clip pair in swipe, charts at least 360 px with 10 px labels,
  the scene in its half, unable to reach the page and refused the network, live frames whole in their halves, the split
  check failing a split page and passing this one, and the whole check.mts passing it.
- The Appointments page (Desktop, «Appointments макеты баги.html») is rebuilt as one block: the scroll clips in the swipe
  first, the marked mid-scroll stills as view 2, the owner's «Оставить так» said at the top.
- Files the LifeLines kit copies byte for byte that changed: `tools/skills/report/compare.js` (decide.js) and
  `tools/skills/report/compare.css` (decide.css); `ask.js` and `ask.css` unchanged.
- Open: the shell stays dark only (owner, 2026-12-02); a light theme for report pages is a look change for the owner.

## makarasty-tools 1.20.78 — 2026-12-03

- **report check, a text question keeps its words** (owner, 2026-12-03: «Да, правь check.mts»): the rule «a before/after
  answer copies its description too» now looks only at the questions that have a before/after pair, the ones `ask.ts`
  strips; a page mixing pair questions and text questions passes. `describedPairAnswers` in check.mts, two selftest cases.

## makarasty-tools 1.20.77 — 2026-12-03

- **report, swipe is where every pair opens** (owner, 2026-12-03: «режим шторки я бы сделал базовым»): a before|after pair
  of same-size pictures or clips starts in «Шторка»; «Рядом» / «Друг под другом» is one click and that choice now holds on a
  reload (the mode buttons save it). A pair in swipe also opens large in swipe.
- **report, moving halves on one clock** (owner: «скелетоны те можно было показать гифкой ... и можно было шторку сразу
  дергать»): a half may be an mp4/webm clip or an animated GIF/WebP. Every moving screen of a block (in the halves, the swipe
  and the zoom) follows one clock: same start, same loop, one play/pause and one scrubber under the halves (and in the zoom);
  a video follows the first one on show (seeked past 0.12 s drift), an animated picture is drawn frame by frame on a canvas
  over it (ImageDecoder; elsewhere it runs on its own). The swipe line drags while they play. A clip fits the window's height
  with its play bar. Measured in Chromium at 1920, 1440 and 1280: both halves within 0.15 s, a drag to 20 % keeps them playing.
- **report, charts from data:** a `.chart.json` shot (`{"kind":"line"|"bars", ...}`, `chartSvg` in report.mts) is drawn as an
  inline SVG; in a question it is no half but sits under the halves of the same block, so one block holds the clips and the
  numbers of one change.
- **proof, `record.mts`:** one command records the same flow on a before and an after URL with Playwright `recordVideo` at one
  viewport (`--setup` sign-in page dropped, `--setup-until` polls a page expression), trims both clips to the same window from
  navigation start (a marker frame on the blank page, found by ffmpeg), encodes mp4 (or `--format webm`, `--gif` fallbacks) and,
  with `--track <selector> [--axis top|left]`, writes `track.chart.json` of that element's edge on every frame. Prints the lines
  of an `ask` block. `record-selftest.mts` records two local pages and checks size, length and the chart.
- **check.mts round 7** (added checks; none removed or loosened): a pair that does not open in swipe; a block whose words say
  motion (скелетон, загрузк, скачок, прыгает, анимац, мига, skeleton, loading, jump, shift, flicker) with only still pictures;
  clips of a block that do not play or drift over 0.15 s, or pause on a swipe drag. After those, every pair is put side by side,
  the state the older checks start from. The zoom probes now know video halves (they reported «a left click does not open
  it large» on every page with clips).
- SKILL.md (report sections 2 and 3, proof top): the medium follows the change — motion is clips in the swipe, numbers a chart,
  a static look stills, a mix when it helps. Proven on LifeLines Analytics › Dashboard (before 05bf6c92e0, after the current
  tree): Filters 1240 -> 1289 -> 979 px before, 1240 -> 979 px once at page mount after; the demo page passes check.mts.
- Files the LifeLines kit copies byte for byte: `tools/skills/report/compare.js` (decide.js), `tools/skills/report/compare.css`
  (decide.css); `ask.js` and `ask.css` unchanged. `report.css` (chart colours) is report-only.
- Open: a before/after with two question shots and no option shot shows «Для сравнения» (`p.dv-pick.dv-ref`), which fails
  check.mts's shell-size rule (14 px, not 16); seen on a stills page too, so it predates this change; record.mts prints the
  shape that avoids it.

## makarasty-tools 1.20.76 — 2026-12-03

- **report, the top bar count keeps one width:** on a page with 10 or more questions «Отвечено 0 из 23» became «23 из
  23», one digit wider (7.5 px), and the whole right side of the top bar moved on the tenth pick. The count is now
  led by figure spaces up to the total's digits and drawn in tabular digits (`ask.ts` `count()`, `.ak-msg` in
  `ask.css`), so every state from 0 to all answered is one width and the spare room sits outside the words. Measured on
  the 23-question LifeLines decision page: 111.08 -> 118.63 px after all picks before, 118.63 -> 118.63 px after.
- **report, the «рекомендую» mark never lands on its option's title:** in a three-option card the mark wrapped under the
  title and the badge alignment (`--dy`, compare.js) lifted it back onto the title's line, over its words (question 1 of
  the same page at 1920, 1440 and 1280; check.mts did not see it, since the mark's centre was on the title's ink line).
  The option head no longer wraps: the title wraps beside the mark and the mark keeps its size (`.ak-opt-h` in
  `ask.css`). Overlaps on that page: 12 marks before, none after, at all three widths.
- `selftest.mts` gains browser cases, run when Playwright is found where check.mts looks (else one skip line): a
  12-question page with three options each keeps the count's width from 0 to 12 of 12 within 0.5 px, and every mark
  sits on a line of its title and on none of its words, at 1920, 1440 and 1280. They fail on the 1.20.75 shell (6 of 6)
  and pass now. Files the LifeLines kit copies byte for byte: `tools/skills/report/ask.js`, `tools/skills/report/ask.css`
  (compare.js and compare.css unchanged).
- Open: check.mts still has no check for a mark over its title's words (its badge rule measures only the centre line);
  adding one is the owner's call.

## makarasty-tools 1.20.75 — 2026-12-03

- **report, a picture opened large is the original:** the owner, reviewing a LifeLines decision page on 2026-12-03:
  «открывается криво, что-то скроллится, не совсем увеличивается... по левому клику просто видеть оригинальную картинку
  с отметками». A live frame opened at 1.08-2x, sideways scroll, and a picture inside the frame grew to its pixels (the
  zoom's `img { width: 100% }` reached into the frame), so the layout broke. Now a live frame opens at zoom 1 at its own
  width, its boxes drawn again on that layout and each pin at the corner and offset it has in the half (placed
  again at another size, pins took other corners, so the zoom showed other marks than the page); a shot, alone or in a pair, in every layout, opens at one image pixel to one
  screen pixel (the swipe's pictures had kept the half's width); the overlay scrolls to every edge, and closing puts
  the page back where it was (focus returns without scrolling). `check.mts` round 6 opens every picture of every block
  by a click and fails on a size off its own by over 1 px, a box or pin off its spot in the page (16 px on a live frame,
  1.5 px on a shot), an edge cut off with no scroll, or the page moved on open or after the closing click; the old «as
  large as the window» checks are gone. A marked element, box or pin of no size or off its picture now fails too (it
  was skipped, so a page whose marks had collapsed to a corner passed). LifeLines `kit/decide.*` and `kit/ask.*` carry the same bytes.

## makarasty-tools 1.20.74 — 2026-12-03

- **report and proof, one shell for every page the owner reads:** a fix report built with only «after» shots and the
  shell's own layout bugs (two column widths, a floating bar over the shot, file paths, a chat name twice) was
  rejected on 2026-12-02 («не вижу, как было… много текста… все сделано не по линейке»). The side-by-side decision
  page he had approved that day (LifeLines `kit/decide.js`) became the plugin's `report/compare.ts`, and now builds
  both kinds of page: a report of done work (Было | Стало, picks «Вернуть как было» / «Оставить так») and a choice
  between variants (independent halves, each with its own switch). Four owner review rounds and three red-team
  rounds (interaction, pixel geometry, first-time reader; about 110 findings) shaped it; he approved it in words on
  2026-12-03 («Да, устраивает»). What it does: the asking chat and account on top (a click copies the name),
  «Рядом | Шторка» on every pair and a three-layout zoom, wide shots stacked so their text stays readable, shots at
  their native density (`dpr=`), marks drawn on a top layer with a halo that follows the background, pins kept off
  words and at their own box, Figma-style `pad=` / `gap=` marks, user points lettered «а, б», a slim comment line,
  free content blocks (```html in a sandboxed frame, video). `report/check.mts` runs every page with Playwright at
  1920/1440/1280 and fails on each defect class the red teams found; SKILL.md says no page goes out before it passes.
- **proof:** a before-shot is required; when the edit came first, the chat builds the older commit on its own check
  server (LifeLines `npm run check-server -- <port> --ref <commit>`) or `proof.mts baseline` (a worktree, removed
  with its junctions unlinked first). Shots are cropped to the changed spot with the same rectangle on both sides,
  each block is one keep-or-revert question, no file paths reach the page, `--pad` / `--gap` marks and the shot's
  density are emitted.

## makarasty-tools 1.20.73 — 2026-12-02

- **notify, a silent finish line for every chat of his:** the owner asked for short reports of finished chats in
  Telegram, without a ring, with more than the chat's name («нужно ещё короткое описание, что он там делал»). Each
  finished turn of his own chat (the title mark's rule: no parent, pinned, or he typed there) sends one silent line,
  `✅ <chat title> · <account> · готово`, `готово, есть вопрос к тебе` when it asked him, and under it the chat's own
  end-of-turn recap, so no extra tokens are spent; with no recap, the first line of its last message. Nothing while a
  background job or loop will wake the chat, nothing for a turn another Stop hook sent back, nothing outside the
  desktop app; `"finishes": false` in `notify.json` turns it off. An armed chat keeps its labelled message as before.

## makarasty-tools 1.20.72, makarasty 1.18.28 — 2026-12-02

- **title mark (`hooks/title-status.ts`, new):** a chat the owner started shows its state at the start of its sidebar
  title: 🟡 while a turn runs or a background agent it launched has not reported back, 🔵 while it waits for him (an
  end-of-turn question, an open dialog, a page or file sent, a final answer ending in a question, an error), no mark
  when done. The app's own dot goes out once he opens a chat; the title stays («в названии все время висело»). Built
  against the faults other status tools hit [M99]: an interrupt clears the mark, one queue applies only the latest
  state, the title is read anew before each write (the chat's own rename and the app's auto-titler drop the mark),
  the hook's own app calls skip its tool-call hook, a declined rename leaves the chat alone. Only inside the desktop
  app; chats another session started are left alone; `MAKARASTY_TITLE_STATUS=off`.
- **questions read at a glance (`ask-guard.ts`, `gates.ts` `asking`):** the stake-question rule asked for four parts
  with no layout, and chats wrote them as one 900-1 085 character paragraph («Что есть: … Цена и риск: …») opening on
  «N3 из проверки безопасности (замечание 07)». Now the first line is the decision in plain words, then at most four
  short lines; undo goes in the option. A dialog question over 700 characters, or over 350 with no first line of 200 or
  less, is refused (2.7 % of last fortnight's shown questions, all five walls among them), and so is internal numbering
  («замечание 41», «пункт 07», «N3», «#12») his last three messages do not hold, in a dialog or an end-of-turn box.
- **text between tool calls (`gates.ts` `habits`):** one short line only when the phase changes, starting with «›», in
  the same message as a tool call; what failed on the way goes in the final answer as «По пути: …». It was 62 % of all
  text chats showed him in 14 days, and a third of the failures it showed never reached a final answer [M99].
- **agents, chats, research (`gates.ts` `parallel`):** any chat may spawn agents, start or message a chat it started,
  or research when the work needs it; what spends money or touches another chat's work is asked first.
- **same defect, other texts:** inbox summaries, the phone "Plainly" text, finish, handoff and hold reports, fleet-plan,
  fleet-call and fleet-collect templates, unfinished, prune and cleanup lists no longer ask for many labelled parts or
  internal ids; phone texts say Claude, not «я»/"I"; pace's new-file note goes in the final report, not between steps.

## makarasty-tools 1.20.71 — 2026-12-02

- **report, page look:** the owner's review of the 2026-12-02 decision pages («всё скачет... UX здесь страдает
  ужасно») is now a standing list in `skills/report/SKILL.md` § 3 for every page handed to him, built by `report.mts`
  or another way: nothing changes size on a pick, hover, switch or scroll (a selected state changes colour, never
  weight or width; one scale per page); today is an option equal to the variants and the pick button sits under what
  it picks; one theme unless colour is the decision; one slim top bar, the making chat at the bottom; an open comment
  field on a one-decision page; no horizontal scroll or white scrollbar corner; a centred column below the content;
  and a look at the built page full screen and in a smaller window, every control clicked and measured, before it is
  sent.

## makarasty-tools 1.20.70 — 2026-12-01

- **telegram, who speaks:** the chats' questions and the Telegram assistant's replies come through one bot, and both
  said «я», so he could not tell whose «мои коммиты» it was. Each phone question now opens with a small
  «спрашивает чат «<sidebar title>»» line (the item is renamed to the app's sidebar title before the push, not its first
  prompt). The assistant's prompt names it Claude and forbids I/me/my; the session's `asking` text tells every chat
  to write «этот чат» instead of «мой» in a question. Issues, PRs and other texts that leave the machine stay in his
  own voice, as before (his answer, 2026-12-01). COMPLAINTS C34, C35.

## makarasty-tools 1.20.69 — 2026-12-01

- **telegram:** an answer to a phone question given by a tap, a Reply or a plain message the router tied to it now
  reaches the headless Telegram assistant's memory (`log.jsonl`): the poller saves it as `inbound/<update>-<msg>.json`
  with `kind: "answer"`, and the next turn logs it as "he answered your question #N" without a model turn of its own,
  as reactions already were. Before, such an answer went only to its chat (or waited in `partial/` for the other
  questions of the dialog), and the assistant told him a question he had just answered was still open.

## makarasty-tools 1.20.68, makarasty 1.18.27 — 2026-12-01

The 20 findings of a whole-repo audit (five auditors, each finding checked against the code), fixed by area, each
with a test, each area's diff reviewed once and its findings fixed.

- **guards:** `git stash` is refused in every linked worktree (`refs/stash` is shared by all of them; a worker's stash
  popped into another worker's tree), only a temp clone is exempt. `git config (rebase|merge).autostash` on is refused,
  and with `--global`/`--system`/`--file` even from a temp clone. One heredoc and here-string reader in `shell-words.ts`
  for git-, kill-, delete- and system-guard instead of four drifting copies: `/bin/bash`, `bash.exe` and a quoted
  `"C:\Program Files\Git\bin\bash.exe"` before a heredoc, `<<< "..."` and `<<< $'...'` are read as code; an escaped
  quote or `((` earlier on the line no longer hides an interpreter body. The snapshot hook deletes its per-call index
  (102 files, 140 MB had piled up in %TEMP%).
- **walk:** one write guard on the browser context for walk and replay: a popup's POST is blocked, tabs opened during
  a click are closed after it; a GraphQL read is a POST that looks like GraphQL with no `mutation` anywhere (a
  fragment-first mutation and `PUT` with `[]` passed before). replay keeps the guard until the browser closes, writes
  `blockedTotal`, maps click modifiers. `login.json` (the signed-in state) is deleted when a walk ends.
- **prune, cleanup:** a failed rename while a worktree goes to the bin puts the tree, git's admin dir and its junctions
  back; a fallback record keeps both. "Too long" is a flag, not "260" in the text. The Recycle Bin is walked once per
  process (72 s per walk here, twice per move before) and arrival is proved by a new `$I` record naming exactly this
  path (checked on real records). Consent outside Claude needs a terminal and a typed `y`.
- **inbox (Telegram):** an empty `headless.lock` is stale after 10 s (poller and turn agree); `account add` and the new
  `account reset <name>` clear the login-failed and limit marks and free parked messages; 401/429 only from the API's
  own error, not a stack line; inbound records saved by rename; a watcher that lost its lock exits without touching the
  new owner's.
- **fleet:** `surface` never rewrites an existing `.fleet/contract-surface.txt`; the gate parses `owns:` with the
  planner's parser (paths with blanks, comments and apostrophes in a list; an existing path with `[` `{` `?` is exact);
  retro reads a transcript whole only when its head shows it belongs to the run.

## makarasty-tools 1.20.67 — 2026-12-01

- **inbox: `scheduler on` no longer deletes the launcher it just installed.** The .mjs -> .mts rename turned the line that removed
  the old compiled `bin/tg-watch.mjs` into a delete of the new `bin/tg-watch.mts`, so the Task Scheduler watcher pointed at a
  missing file and the Telegram bot only kept running on an old cached copy. `on` and `off` now remove `tg-watch.mjs`.
  Found by the whole-repo audit; the task on this machine needs one more `inbox.mts scheduler on`.

## makarasty-tools 1.20.66 — 2026-12-01

- **prune: a worktree with long inner paths goes to the Recycle Bin too.** The bin deletes a path of 260+ characters
  for good, so `recycleOne` refuses such a tree, and prune left it in `<git dir>/makarasty-trash` (on 2026-12-01 that
  was 9 of 12 old LifeLines worktrees: `node_modules` under `.claude\worktrees\<name>` or inside `.git`). On that
  refusal `trash` and `tobin` now rename the tree to a short name at its drive's root (`C:\<name>`, `-1`, `-2` when
  taken), send it from there and record it as `binFrom`; refused again, it goes back. `restore` takes it from the bin
  under that name (or finds it there after the bin's own Restore) and moves it home. Selftest: a taken short name gets
  a suffix, the tree restores home clean with its junction, a bin-side Restore is moved home. Live: a worktree with a
  264-character path went to the real bin as `C:\wt-longpath-check` and came back home with the deep file.

## makarasty-tools 1.20.65 — 2026-12-01

- **Typed lint runs in tsrs-lint instead of tsgolint:** `src/package.json` drops oxlint-tsgolint 7.0.2009 for tsrs
  7.1.0-beta.tsrs7 (oxc-project/tsrs, a Rust port of tsgolint's rules), and `scripts/fleet-check.mts` hands oxlint
  its `tsrs-lint` launcher. Full `fleet-check.mts lint`, one run at a time under a memory cap: 19.0-19.6 s and
  8.1-8.5 GB peak before, 3.4-3.6 s and 2.66 GB after; two runs at once 5.3 GB together, 3.1-3.2 s each; full check
  (types + lint) 5.3 s, every tree clean. Same findings: 11 of 11 identical with tsgolint on a seeded file under 10
  typed rules. The two function-hook targets run on one thread (`RAYON_NUM_THREADS=1`: tools/hooks 1.4 GB instead of
  4.7 GB in the same time); tsgolint's `GOMAXPROCS=1` workaround for oxc-project/tsgolint#1545 is gone with it.

## makarasty-tools 1.20.64 — 2026-12-01

- **Dev tools updated:** oxlint 1.80.0 → 1.96.0, oxlint-tsgolint 7.0.2001 → 7.0.2009, @types/node 26.6.4 → 26.6.11
  (`src/package.json`, exact pins as before). `npm run check --prefix src`: every tree 0 type errors, lint 0 errors
  and 0 warnings on the new versions. Both work branches (walk speed, ts-no-build) are merged into master; the
  owner's CLAUDE.md now describes the no-build layout.

## makarasty-tools 1.20.63, makarasty 1.18.26 — 2026-12-01

- **TypeScript runs as it is; no generated .mjs.** Every script source moved to the place of its compiled output
  (`src/scripts/x.mts` -> `scripts/x.mts`, `src/hooks/` -> `hooks/`, `tools/src/hooks/` -> `tools/hooks/`,
  `tools/src/skills/` -> `tools/skills/`), and node runs it with type stripping. Deleted: 126 compiled `.mjs`, 80
  `.d.mts`, `tools/src/` and `src/probes/`. Imports, spawned paths, commands, SKILL texts, docs and tests name the `.mts`.
  Only the five scripts a browser page runs are still built, each `.ts` beside its `.js` (`scripts/design-probe`,
  `scripts/visual-probe`, `tools/skills/report/ask`, `tools/skills/video/example/{layout-audit,strings}`);
  `src/build.sha256` lists only those ten files. `src/` keeps the compiler, the linter and every tsconfig
  (`tsconfig.tools.json`, `tsconfig.walk.json`, `tsconfig.page.json`, `tsconfig.probes.json` moved in). A two-line
  `tsconfig.json` in `scripts/`, `hooks/`, `tools/hooks/`, `tools/skills/` and `tools/skills/walk/` points at them: the
  typed lint takes the nearest tsconfig.json of each file, and without one it typed every node API as `error`.
- **Node 22.18 or newer.** fleet.sh preloads a one-line check that says so on an older node (1-6 ms a call) instead of
  "Unknown file extension".
- **Compile cache.** Stripping types on every start cost `fleet.sh status` 39 -> 97 ms and notify 46 -> 63 ms (230 and
  177 on a loaded box); with `NODE_COMPILE_CACHE` they are 44 and 47 ms [M97]. fleet.sh, the root gate, the tools hooks that start node
  (notify, context, inbox, telegram), the Telegram launcher and the fleet selftest set it to
  `<plugin root>/.cache/node-compile` (git-ignored). A `node x.mts` typed by a model pays the strip unless the
  settings `env` sets the variable.
- **Telegram watcher:** `inbox.mts scheduler on` installs the `.mts` launcher and removes the old `tg-watch.mjs`; an
  installed task must be re-created once after this update (the old launcher looks for `watcher.mjs` and exits).
- Fixed on the way: scripts that ran a `.mjs` through node and anything else directly now do so for `.mts` too
  (Telegram turn notify, the fake CLIs in tests); budget-guard knows `fleet-selftest.mts` as a whole-suite run; the walk
  sitemap and notify EPERM tests strip types from the source they cut out.
- **Selftest red before this change, now green:** the document link check skips code (a `![caption](file.png)`
  example) and `tools/skills/forge/rules/texts/` (prompt pieces the rule evals paste, linking an imitated project's
  memory); M74, M78, M82, M84, M91 and M93 are cited as `[Mnn]` where their rules live.

## makarasty-tools 1.20.62 — 2026-12-01

- **walk waits for the page, not the clock.** The fixed sleeps on a route (the between-route sign-in re-read, the
  three 600 ms ticks of the open loop, dark and back to wide, each hover, tile and safe click) are now a wait for the
  page to be still: no DOM change, no request younger than 4 s, no short animation. The old sleep is each wait's cap,
  so no wait runs longer than before; a hover waits for a new floating layer, a click that changes nothing still waits
  820 ms and is called dead. The narrow 1.5 s and the first-row 1.5 s stay fixed (a timer-driven layout, a record page
  writing on a timer), and one write guard now spans the whole click phase plus 1.2 s after the last close. Measured
  [M98]: the walker's end-to-end test 23 s → 16 s; 39 mockup pages of a real project 112-114 s → 74-75 s wall, route
  median 6.7-6.8 s → 4.1-4.2 s, with every shot, click result, hover count and probe count unchanged. On the app with
  its slow sandbox API (40 routes, 8 windows) the difference is inside the run-to-run noise (150-205 s either way) and
  capture quality did not drop.
- **walk replay:** `replay.mjs record <transcript> <scenario.ts>` turns the browser calls of an agent's pane scenario into
  a plain Playwright script (ref clicks by role, name and position, coordinates scaled, untranslatable calls fail
  loudly); `run` replays it headless with the project's sign-in, writes blocked in every tab, page loads on another
  host stopped, and `result.json` with each step's time against the agent's. A 20-call scenario: 36 s by the agent,
  0.7 s replayed; a real 157-call app scenario: 359 s → 154 s, of which 150 s are the agent's own waits [M98]. Read
  paths a signed-in app needs by POST (live-read channel, token refresh, account lookup) pass the write guard.
- Cheaper per-route modes were checked against the findings of two earlier walks: skipping dark/narrow probes or tile
  hovers loses no finding but saves at most 0.4-2.8 %, and hover dedupe that saves more loses unique tooltip findings;
  none was built [M98].

## makarasty-tools 1.20.61 — 2026-12-01

- **prune: worktrees go to the Windows Recycle Bin.** The owner (2026-12-01) wants removed worktrees in his own
  Recycle Bin, which he sees and empties himself, not in a folder inside `.git`. `trash` now unlinks a worktree's
  junctions (recorded), carries git's admin dir inside it as `.makarasty-git-admin` and sends the tree whole through
  cleanup's `recycleOne` (refuses a tree too big for the bin, a path of 260+, the bin off; reports a tree the bin did
  not grow by). Refused: the tree, its links and admin dir go back and it moves into `<git dir>/makarasty-trash` as
  before, the reason on the line. `restore` takes it back from the bin (Shell `undelete`, exactly one matching item)
  or after the person used the bin's own Restore, re-makes the junctions and re-attaches git. New `tobin [<id>]`
  sends worktrees already in the trash folder to the bin from their old place. `empty` drops only the record of a
  binned tree. Cleanup gains `binCtx()` (the bin's volumes and SID without the process scan). Selftest: a test bin
  takes and returns the tree with git's record and junction, a refusing bin falls back, `tobin` moves a fallback
  entry. Live on this machine: a junctioned worktree went to the real bin and came back clean on its junction.
- **prune: a worktree at a drive root (C:\wt4) restores and goes to the bin.** `mkdirSync('C:\', {recursive: true})`
  throws EPERM on Windows, so `restore` and `tobin` failed for every worktree whose parent is a drive root; the parent
  is now made only when missing. Found when `tobin` refused 7 of 18 entries; the selftest calls it on its drive root.

## makarasty-tools 1.20.60 — 2026-12-01

- **prune: a trashed worktree leaves the worktree picker.** `trash` used to keep git's admin dir of a trashed worktree
  in `<git dir>/worktrees/` (locked, so a restore found it), which kept every trashed tree in `git worktree list` and in
  the desktop app's worktree picker (11 such rows across 6 repos on 2026-12-01). The admin dir, lock inside, now moves
  beside the tree as `<trash>/<id>/git-admin`; `restore` moves it back before `worktree repair`, `empty` deletes it with
  the tree. Entries trashed before keep the old shape and restore and empty as before. Selftest: the trashed tree is
  gone from `git worktree list`, restore brings it back clean on its branch, a lost record is re-attached, empty leaves
  the trash folder empty.

## makarasty-tools 1.20.59 — 2026-11-30

- **antislop and walk run impeccable's detector, pinned and narrow.** New `tools/skills/antislop/impeccable.mjs`
  (`where`, `install`, `fetch`, `scan`): the engine 0.1.32 release binary, sha256-pinned and re-hashed before every run,
  kept in `<config dir>/makarasty/impeccable/` (shared by every project, not in the repo: 24.9 MB); only `detect` runs,
  with telemetry and the update check off, its own home and working folder and a short environment list. Findings of
  low-contrast, line-length, tiny-text, undersized-ui-text and gray-on-color are flagged, every other rule is advice
  (owner's answer, decision page question 4) [M96]. `[]` with exit 1, empty output, exit 2 with no list and a timeout
  read as "not scanned", never clean. antislop's audit runs it on a URL; `walk.mjs run --impeccable` scans each route
  through the walker's own signed-in window (`--cdp`, a title mark picks the window), puts the result in each row and
  judge batch, and counts unscanned routes. The comparison that chose the rules: `Desktop/impeccable-vs-ours.html`.
  Red-teamed in two rounds.

## makarasty-tools 1.20.58 — 2026-11-30

- **delete-guard: Windows system folders and the projects beside this one.** A recursive delete of `C:\Windows` (its
  Temp aside), Program Files, Program Files (x86) or ProgramData on any drive is refused, and so is one of a folder
  directly beside the project root (the outermost folder holding .git, found on disk; a worktree belongs to its
  repository), its `.git`, or a glob that empties it. Inside another project a named folder may still go (149 real
  lines did that). Read through the system variables (`$WINDIR`, `$env:ProgramFiles`, `%ProgramData%`,
  `${env:ProgramFiles(x86)}`), 8.3 names, a trailing dot, device and admin-share paths, `$'...'`, carets, a glob at a
  drive's top, PowerShell literal lists, and `cmd /c` with a quoted path. A project kept in ProgramData owns what is
  inside it; a session in System32 or at a drive root owns nothing of the system. A failed disk read no longer turns the
  guard off. Measured on 38,886 real delete lines: 7 newly refused, all agents deleting scratch copies they had made
  beside a project; the third-party corpus' safe commands refused stay 12 of 333 [M95]. Red-teamed in three rounds.

## makarasty-tools 1.20.57, makarasty 1.18.25 — 2026-11-30

- **Guards: wrappers, pieced words, download-and-run, disk destroyers; a crash refuses.** A shared reader
  (`tools/hooks/shell-words.ts`) gives every guard the same wrapper list (rtk, npx, pnpm exec/dlx, yarn dlx, uv run, uvx,
  bun x, npm exec, winpty, cross-env, dotenv, call, script -c) and joins pieced words (`g''it`, `g\it`, `${IFS}`, `r^d`).
  New `system-guard` (`MAKARASTY_SYSTEM_GUARD=off`) refuses a download piped or fed into any shell or interpreter
  (`curl|wget|irm|iwr … | bash|sh|python|node|iex`, `bash <(curl …)`, `. <(curl …)`) and Windows disk and shadow-copy
  destroyers (Format-Volume, Clear-Disk, diskpart, vssadmin delete shadows, wbadmin delete, bcdedit writes, cipher /w,
  Clear-RecycleBin, wsl --unregister). delete-guard reads `*.*` as match-all in PowerShell and cmd and resolves %CD%,
  %SystemDrive% and `${PWD%/*}`; `kill -1` is refused. Continuations, if/then, braces and foreach blocks are read; heredoc
  bodies are text in every guard. Nesting past the cap and any crash on a matched line now refuse instead of passing.
  Measured: corpus "safe" blocks 14 → 12 of 333; 300 000 real commands and 240 000 fuzzed ones, 0 throws. Documented
  limits: brace expansion, a command in a variable, Start-Process, obfuscation, download-to-file-then-run.
- **Push consent.** A plain push without his word is an allowlist checked with git: one `git [-C path] push [-u] <remote>
  <branch>` (or `HEAD:<branch>`) of an existing local branch that is not a tag, not main/master or the remote default;
  `/c/x` paths are mapped for git.exe. Everything else needs his word, and the refusal says why and offers the plain
  rerun. A phone «да» routed by a model is no consent; a veto anywhere (нет, потом, стоп, погоди, don't, wait…) cancels;
  «пуш» as a noun is no consent; a delivered answer is single-use; a tag push needs his word.
- **unfinished** reads the desktop plan (`update_plan`, `wrap_up`): a wrap_up with no ask closes the plan unless its
  recap says work is left. 14-day replay: chats with open plan steps 216 → 71.
- **history** indexes the model's replies (the adapter missed them), finds Russian word forms both ways, drops stop
  words, retries without one missing word, masks secrets before indexing, and keeps a versioned index file (an old copy
  never writes it). 20 real queries: right chat in the top three 8 → 14 (13 with the default window).
- **cleanup**: a launching shell no longer hides a folder its exe runs from; only this run's shells are marked as self;
  a path in a command line matches on a boundary (`app2` does not hold `app`; `&&`, `|`, `:` end a path). Read-only git
  in prune, cleanup, tune, inbox and unfinished runs with `GIT_OPTIONAL_LOCKS=0`.
- **Telegram**: picks are told after delivery; partial picks are pruned; one wording for "several waiting questions".
- **Agents without CLAUDE.md** (`omitClaudeMd`): fleet naive-user, triage, profiler, scenario, design-eye, lead, and the
  new makarasty-tools agents blind-user, blind-reader, doc-reader. One spawn: fleet-triage 18 922 → 10 327 input tokens,
  a blind reader 50 731 → 6 857. Browser agents file findings through a numbered file, not a heredoc.
- **review** runs a state-and-guards finder when a diff touches persisted state, marks, consent or a guard (6 of 9
  known bugs on 7 past commits, vs 2 for the single pass, [M94]) and a silent-failure finder for error handling.
- **New skill docdrift**: checks a set of docs against the code by voice, quotes both lines, ranks, reports to chat.
  The docs it and a first pass found out of date are fixed (README, PROTOCOL, GATE, COMMANDS, LANES, PULL, fleet-run).
- **ship and finish** check for CI, wait for every run of the pushed commit in the background, and say "no CI
  configured" when there is none.
- **forge**: a Windows hook traps checklist; bench and eval fixtures are TypeScript (Node 22.18+), runners are .mts.
- **fleet-analyze** counts advisor iterations, prices the Haiku 5.5 long-prompt tier per request, names unpriced
  models, and dedupes by message id with requestId splits.
- **Every hand-written .mjs/.js is now compiled from TypeScript** (inbox selftests, report's ask.js, video examples,
  forge bench runners): 128 tracked .mjs/.js, 0 without a TS source.

## makarasty-tools 1.20.56 — 2026-11-30

- **Every phone message about a chat names its account** (owner, 2026-11-30: «здесь нигде не пишет аккаунт, с которого
  он это все присылает»). The account is the desktop profile folder that holds the chat's account uuid (main, dev,
  dev2): the question meta line reads `project · account · kind · age`, the collapsed answered line starts with the
  account, `/status` lines carry it, notify's finish, failed, waiting and paused lines read `project · account · label`,
  and report headings carry it. A chat whose account no profile holds shows none, never the uuid; main is named too.
  `accountName(uuid)` is in history/profiles; the hook passes `account_uuid` to notify.mjs on stdin. Questions sent
  before this version have no account in their record and stay unnamed. Tests: notify 255, inbox 202, history 59,
  hook tests 688.

## makarasty-tools 1.20.55, makarasty 1.18.24 — 2026-11-30

- **The function hooks and the tools hook scripts lint with every safety rule as an error** (owner: «максимальнейшая
  строгая типизация»). tools/hooks, hooks/gate.ts and the notify, context, antislop, unslop and unslop-scan scripts:
  require-unicode-regexp, strict-boolean-expressions, prefer-nullish-coalescing, no-unsafe-*, no-non-null-assertion,
  no-base-to-string, require-await, no-shadow, no-loop-func, restrict-template-expressions, return-await and the rest
  are errors, at 0 (2954 diagnostics when switched on). Engine events and JSON are read through typed helpers
  (`tools/hooks/narrow.mjs`), tests build engine inputs from the engine's own types (`test-events.ts`), and each shell
  guard exports its tool matcher as `TOOLS`. No guard allows or refuses anything new: every guard's own test file is
  green (hook tests 641, root gate 30, notify 248, antislop 6, unslop-scan 23). delete-guard and pane-guard: a failure of
  the next hook is no longer caught by the guard's own catch (no second run). Four style counters stay off for the hooks
  as for src/: no-inline-comments, no-useless-concat (secret-shaped test strings are split on purpose), sort-vars,
  max-depth. The inbox's item/answer/report guards live once in core.mts. Only `telegram.test.ts` keeps a warning
  baseline (80).

## makarasty-tools 1.20.54 — 2026-11-30

- **The cross-chat inbox is strict TypeScript** (last hand-written skill script ported). `inbox.mjs` now comes from
  `tools/src/skills/inbox/inbox.mts`; file shapes are read through guards, no casts. `tools/hooks/inbox.ts` reads the
  engine's events through typed helpers and its 28 lint warnings are cleared. Old and new `inbox.mjs` gave identical
  output, exit codes and files on 81 commands; selftests inbox 199, tg 50, watcher 13, hook tests 640. Malformed item,
  report, journal or task files are now skipped instead of passed through.

## makarasty 1.18.23 — 2026-11-30

- **The fleet scripts, hooks, selftests and probes lint with no error and no warning** (owner: «максимальнейшая
  строгая типизация»). strict-boolean-expressions, prefer-nullish-coalescing, require-unicode-regexp, no-unsafe-*,
  no-non-null-assertion, no-base-to-string, no-shadow and the other safety rules are errors for `src/`; the old
  per-file warning baseline is gone. Parsed JSON stays `unknown` until a guard narrows it; the shared readers live in
  `hooks/safe.mjs`. No `!`, `as`, `any` or lint-disable comment is left in `src/`. Behaviour is unchanged except that
  malformed input (a JSON line that is not an object, a session file with a non-number pid, a prices file with
  non-number fields) is refused or skipped where it used to crash or pass junk. Three style rules stay off for `src/`:
  no-inline-comments (154 trailing why-comments are the house style), sort-vars (64, rewriting can change meaning),
  max-depth (24 functions). Selftest parts all pass; the whole fleet selftest 1531 passed, 2 failed (both predate this
  work: document links, uncited ledger entries).

## makarasty-tools 1.20.53 — 2026-11-30

- **Cleanup safety review: one refusal for map rows and hand trash** (owner: nothing goes by accident). `machine.mjs`
  now holds, for map rows, `offer` and `trash` alike: Claude Code's own data in every config dir (`projects`,
  `sessions`, `plugins` and `makarasty` with its consent grants and trash, of CLAUDE_CONFIG_DIR, `~/.claude` and any
  `~/.claude*`, and the folders above them; a live chat's transcript folder was offered before); any path with a
  `.git` segment or a `.git` in a parent (a 2.17 GB `.git` folder and its pack files were offered); the own trash under
  a different config dir (the 41.84 GB stamp was offered). `trash <path>` now runs the same refusal from a plain
  terminal too. `walk.ps1` runs under `-ExecutionPolicy Bypass` (process scope) and a failed Windows walker falls back
  to the node walker and says so; default `--timeout` 180 s. `confirm.mjs`: a bare «да» on a one-item list no longer
  picks a byName item (a map row, a game, a program); only its own number does. Map tests 19 pass / 1 skip.

## makarasty-tools 1.20.52 — 2026-11-30

- **Telegram turn: security review, nine defects fixed.** The headless turn keeps the user's settings so his deny
  rules and the guard hooks apply (real runs: a deny rule refused `echo deploy-prod`; git-guard refused
  `git checkout -- f.txt` and the file stayed), his CLAUDE.md files stay out (`CLAUDE_CODE_DISABLE_CLAUDE_MDS`,
  `CLAUDE_CODE_DISABLE_AUTO_MEMORY`), and no poller starts inside it; first call ~14.6k tokens (~10k with no settings,
  ~19.6k with CLAUDE.md). Every data field a message carries (link text, poll, venue, contact, audio tags, transcript)
  is one line, so a forwarded text can never start a line of his own words; the rotation memory is one quoted line.
  The produced answer is saved before sending, so a failed send never re-runs the model (no second file or job), and a
  retry is told it is one. A message is marked seen only after it is saved. A limit is read only from a failed run
  (exit code, `is_error`, 429), never from the reply text; messages waiting 48 h on limits are dropped with one note.
  Downloads and transcripts are kept between tries; media 100 s and the model 330 s have separate budgets inside the
  hook's 400 s; the poller's retry time stays set until the run ends. Forwards are logged as forwarded data. One lock
  freshness rule for the poller and the turn, with an atomic takeover. tg-selftest 50, hook tests 640.

## makarasty-tools 1.20.51 — 2026-11-30

- **prune, hold and proof import their siblings typed** (strict-TypeScript port). lib/confirm, lib/live, lib/msys and
  report are imported statically and checked by the compiler instead of loaded by path with runtime guards; proof keeps
  unfinished/chats lazy, now typed. No behaviour change: prune, proof selftests done, hold 120 passed, 638 hook tests.

## makarasty-tools 1.20.50 — 2026-11-30

- **Disk cleanup finds what takes the space, and says why NOT to delete it** (owner, 2026-11-30: the catalog script
  missed what took the space — a 227 GB build folder outside any repo on 2026-11-13; cheap agents should walk all
  folders and write per item its size and why it should not be deleted, the person decides, nothing goes by accident).
  `machine.mjs map` walks every folder of each local drive read-only (Windows: `walk.ps1` + `Walk.cs`, a whole C: of
  4.27M entries in 15-25 s and 150 MB, where a Node walk took 50-174 s and 2.9 GB; elsewhere a Node walker), never
  follows a link, reads sparse files by allocated size, and prints the disjoint folders of 1 GB and more (one level
  deeper over 20 GB), the 30 biggest files, unreadable folders and a line reconciling with the drive's used space
  (677.40 walked + 4.60 $MFT of 685.24 GB used). `scan --map` adds what the catalog does not list as owner items picked
  only by their own number («все» never covers them), always to the local trash or the Recycle Bin, never deleted for
  good, with the holds checked again when acting (live chat, process, git checkout, top folder, Windows files, the
  skill's own trash). The disk default is map and catalog scan together, then one cheap scout per big row returning:
  size (from the map), what it is, why NOT delete (live chat, env var such as CARGO_TARGET_DIR, only copy, uncommitted
  git, written in 7 days), why it could go, keep / could-go / ask.
  - **Gap closed:** `machine.mjs trash <path>` ran with no recorded consent; it now needs `machine.mjs offer <path>` and
    the person's pick through `confirm.mjs select cleanup-hand`, and exits 2 without a grant.
  - Strict TypeScript: cleanup machine, residents, new paths, map, types and lib confirm, live, msys, new json.
    Tests: map 12 pass / 1 skip (Node has no allocated size on Windows), machine selftest, 618 hook tests.

## makarasty-tools 1.20.49 — 2026-11-30

- **Telegram turn: the owner's deny rules and the plugin guards apply again** (security review of 1.20.48). The lean
  headless turn ran with `--setting-sources ""`, which dropped `~/.claude/settings.json`: the owner's `permissions.deny`
  (prod deploy scripts, cloud logins) and the enabled plugins, so git-guard, push-guard and delete-guard did not run in
  a turn that has Bash, PowerShell and `--permission-mode auto`. Now `--setting-sources user`. Checked by a real headless
  run in this repo: `git checkout -- <file>` is refused by git-guard. The other eight review findings (data-line framing,
  summary seed, re-run side effects on retry, seen-before-save, limit read from the reply text, media budget, forward
  logged as his words, lock race) are being fixed next.

## makarasty-tools 1.20.48 — 2026-11-30

- **The Telegram bot sees every kind of message, keeps the chat's context and survives usage limits** (owner,
  2026-11-30: «чтобы он все это видел, абсолютно весь API Telegram ... скриншоты, стикеры», «понимал контекст чата»,
  «экономно, не перечитывал миллиарды инструкций, один чат, который компактится»; before, a photo without a caption was
  answered «Понимаю только текст» and lost). The poller saves each message whole before the offset moves (photo, album,
  voice, audio, video, video note, animation, sticker, document, location, venue, contact, poll, dice, forward, reply,
  quote, edit, his reactions); the headless turn downloads files (<= 20 MB), transcribes voice locally with ffmpeg and
  the owner's speech recognition (OxiYapper `bench`, path in `telegram/voice.json`; checked on a real clip: 5 s, 3 s of
  it model load), groups albums, and frames forwards and replies as data, never as his words.
  - Memory: `telegram/log.jsonl` holds both sides with message ids; one long-lived session per account, a short memory
    written when it passes 100k tokens or 3 idle days (no fixed 24 h reset). The turn runs lean (`--setting-sources ""
    --strict-mcp-config --disable-slash-commands`, a fixed system prompt, 7 tools): first call 9.9k tokens against
    54.8k for a default `claude -p`.
  - Accounts (owner's pick, 2026-11-30: «Автопереключение»): `inbox.mjs account add|list|remove`; a usage limit moves the
    turn main -> dev -> dev2, the reply names the account, «на dev2:» forces one; all limited: one message with the
    earliest reset, the messages wait and run after it.
  - No more lost messages: a message is done only after a reply reached Telegram; a failed turn saves no session; a
    crash or timeout gets a quiet retry, then its own text (limit, timeout and crash told apart). «Компьютер был
    выключен N ч» after a gap over 1 h (owner's pick: wait for power-on, no cloud).
  - Strict TypeScript: inbox core, cli, watcher, tg-watch and notify strings, render, plus the new tg-* modules; generated
    declarations (`*.d.mts`) now sit beside every compiled skill. Not ported yet: `inbox.mjs` (the cross-chat inbox).
  - Tests: tg-selftest 37 (fake Bot API, claude, ffmpeg and speech), inbox 199, watcher 13, notify 248, hook tests 638.

## makarasty-tools 1.20.47 — 2026-11-30

- **history search answers at once** (owner: fast in daily use). search and session read the index as it stands and
  start a detached refresh (one at a time, by the lock); they update first only when the index is missing, over 10
  minutes old or does not cover the asked window, and a stale answer says «индекс отстаёт на N мин». Measured: search
  0.8-1.5 s -> 73-88 ms on this box. Text from the last 30-60 s may be missing from an answer.

## makarasty-tools 1.20.46 — 2026-11-30

- **walk, tune and the video engine are written in strict TypeScript** (phase B of the port). walk (12 files), tune (2)
  and video/engine (2) now come from `tools/src/skills/*/*.mts`; walk builds in its own tsconfig with DOM types so DOM
  globals do not leak into other skills. The in-page probes stay plain JS after compile and were run in a real browser:
  walk selftest with the live cases 92 pass, 0 fail (81 without a browser), tune 16 pass. `__walk*` page variables
  renamed `walk*`. Malformed walk.json, walk.jsonl, catalogue and tune input now fall back or stop with a message instead
  of flowing through; config-driven regexes keep their old flags.

## makarasty-tools 1.20.45 — 2026-11-30

- **history: one search over every account and agent** (owner, 2026-11-30: «чтобы оно читало историю более глобально,
  когда это нужно, чтобы не нужно было уточнять прочитать на всех аккаунтах», old sources skipped, as cheap in tokens as
  possible). New skill and CLI `history.mjs` (search, session, update, stats): one SQLite FTS5 index at
  `<config>/makarasty/history/index.db` over every Claude account (account, title and folder joined from the Desktop
  profile records) and Codex (sessions and archives, `.zst` included); a new agent is one adapter file. Incremental by
  byte offset, newest files first, a lock so two chats do not index at once. Default window 30 days, ranked by bm25 with
  a 14-day recency half-life, one line per chat (~200-char snippet); `session <id> --grep` reads one chat cheaply.
  Measured: first 30-day index 39.6 s / 87 MB db, all-time +14.6 s / 119 MB, query ~90 ms. Ready-made tools were vetted
  and rejected (licence forbidding output to AI vendors, cloud sync, no Windows). unfinished/chats, selfreview and handoff
  compact-old are strict TypeScript and read chats through it; chats lists the project's Codex chats too; the session
  text sends past-context questions here before asking which account.

## makarasty-tools 1.20.44 — 2026-11-30

- **report, hold and forge scripts are written in strict TypeScript** (phase B of the port). `report.mjs`, its
  `selftest.mjs`, `hold.mjs`, `hold-selftest.mjs` and forge `ab`, `release`, `route`, `rules` now come from
  `tools/src/skills/*/*.mts`; typed lint clean on them as errors. Behaviour unchanged: report page HTML identical on 127
  inputs x 2 option sets, hold selftest 120 passed, the forge rules table identical. Regexes carry the `u` flag: every
  pattern in forge registry and evals compiles under it; a future pattern with an escape like `\-` would now throw.
  Malformed inputs (a header line with U+2028, a flag with no value, a case missing a field) now give a named error or
  a default instead of a bare TypeError.

## makarasty-tools 1.20.43 — 2026-11-30

- **prune, scrub and proof are written in strict TypeScript** (owner: the whole plugin in the strictest TypeScript;
  phase B of the port). Sources moved to `tools/src/skills/{prune,scrub,proof}/*.mts`, built to the same
  `tools/skills/*/*.mjs`; typed lint at 0 errors there. No behaviour change on real input: the three `--selftest`s and
  side-by-side runs of every CLI path on fixtures gave the same text, JSON, files and exit codes (proof HTML byte-identical).
  Hand-edited `index.jsonl` / `blocks.jsonl` lines with a wrong field type are now refused or treated as absent instead of
  crashing later. Siblings not yet ported (lib, report, unfinished) are loaded through a checked dynamic import until they are.

## makarasty-tools 1.20.42 — 2026-11-30

- **A question with a stake is written for a person new to the task** (owner, 2026-11-30, sixth time in a month: «вопрос
  должен быть поставлен в контексте человека, который не понимает вообще ничего и первый раз зашёл в эту задачу»; case:
  a deploy question in a MYCRYUP_Telegram chat named a branch and `update.sh`, never said it had SSH access, how long the
  downtime was or that a second copy could avoid it, bundled a WARP log change into "yes", then read his free-text answer
  as "Да, без WARP"). ask-guard: a stake question (deploy, prod, merge to main, restart, delete, migration, a server)
  that never says what it costs the person (downtime, how long, can it be undone) is refused with the required shape; a
  wrap_up ask that names a Latin or CAPS term, file, branch or backticked token he has not seen (not in the recap, the
  buttons or his last messages) is refused; a free-text answer to a stake question that the chat then acts on (merge,
  deploy, restart, delete) without asking again is sent back at the Stop once. Switch: `MAKARASTY_ASK_SHAPE=off`
  (`MAKARASTY_SCREEN=off` also drops them). The asking text carries the shape (what you have that he may not remember,
  what you want and why, what it costs him, options with the other way) and the rule that a general «продолжай» is no
  yes to a deploy, a merge to main, a restart or a delete; one line sends past-context questions to the history skill
  across all accounts and agents before asking which account. COMPLAINTS C33; 13 new tests (631 pass).

## makarasty-tools 1.20.41 — 2026-11-30

- **Every TypeScript tree of the plugin under one strict set, and a typed lint** (owner: the plugin in the strictest
  TypeScript possible, for as few bugs as possible; phase A of porting the skills). `src/tsconfig.json` now carries
  noUncheckedIndexedAccess, exactOptionalPropertyTypes, noPropertyAccessFromIndexSignature, noUnusedLocals/Parameters,
  noImplicitOverride/Returns, noFallthroughCasesInSwitch, allowUnreachableCode and allowUnusedLabels off,
  verbatimModuleSyntax, noUncheckedSideEffectImports and isolatedModules; `tools/src` inherits it, and two new checked-in
  configs (`src/tsconfig.hooks-tools.json`, `src/tsconfig.hooks-root.json`) hold the function hooks
  (`tools/hooks/*.ts`, `hooks/*.ts`, tests included) to the same set. Before: 198 + 82 + 154 errors; after: 0 in all five
  configs, by real typing (`| undefined` on optional properties that are set from optional values, narrowing, `?.['key']`
  on index signatures), no `any`, `@ts-ignore` or new `!`.
  - Build: `tools/src/skills/<name>/<file>.mts` compiles to `tools/skills/<name>/<file>.mjs` and the manifest
    (`src/build.sha256`) covers it; no skill is ported yet (checked with a throwaway file, removed).
  - Lint: oxlint 1.80.0 + oxlint-tsgolint 7.0.2001 (no install scripts; the binary comes as a platform package),
    `.oxlintrc.json` at the root, same categories as the owner's strictest project. `npm run check --prefix src`
    (`scripts/fleet-check.mjs`) runs the five typechecks and the lint; the fleet selftest runs it. 0 errors; the
    per-file warning baseline and the rules left off (and why) are in `.oxlintrc.json`.
  - Behaviour kept except: `fleet-gate.mjs prove` with a missing task id or phase now prints the usage line instead of
    throwing; a finding with an unknown severity sorts last in `cluster` instead of unordered.

## makarasty-tools 1.20.40 — 2026-11-27

- **One large visual format for every page a chat hands the owner** (owner, 2026-11-27: pages and mockups all looked and
  worked differently, he zoomed every page, «13 или 14 px я не пойму, пока не покажешь скриншот со стрелкой, лучше с
  линейкой»). He picked format 2 «Шторка» on a choice page of four (Рядом / Шторка / Лупа по шагам / Чертёж) with a curved
  arrow, 8 px corners and 18 px text; this is now the shared layer of report.mjs, so report, proof, unfinished and video
  pages get it, and the LifeLines mockup kit copy of ask.js/ask.css is updated to match.
  - Text: cards 18 px like the page body, a question 28 px, nothing under 16 px; one palette for report.css and ask.css.
  - Marks: `#box=x1,y1,x2,y2:label` boxes with an 8 px radius and one curved arrow; new `#dim=x1,y1,x2,y2:16 px` rulers
    with the size written on them and dashed level lines back to the box; labels are text, so they stay readable on a
    small shot. proof takes `--box …:label` and `--dim`.
  - Swipe: a question's «now» shot and its options' shots (or a before and an after) become one frame to drag; the
    right side follows the pick. Keys 1–9 pick, arrows go to the next question; «Решение n из N» above each.
  - Complaints from the page: «Отметить место на картинке» drops a numbered point on any shot with a line of text; the
    points go into the copied plain text. A page without questions now has a notes box and points too.
  - Code blocks copy through the same routine as the answers.
- **Cleanup the owner approved** (2026-11-27, from a scan of 11 170 transcripts over 30 days): the `craft` skill (0 uses,
  pointed at a skill that does not exist) and two files nothing referenced are removed; the skill count is gone from the
  plugin and marketplace descriptions (it said 26 and 25, there are more). Two session rules that a hook already enforces
  are dropped (Edit after Read: read-before-edit.ts; no "continue?": ask-guard.ts), 103 characters; four other
  candidates stay because their hook covers less (git-guard refuses only after the fact; the line was added on
  2026-11-20 to cut 96 refusals). Rare sections of handoff (fleet-next.md) and review (score.md) moved to files read on
  demand.
- Checked: report selftest all passed (new box label, ruler and bad-ruler cases), proof selftest done (label, `--dim`,
  ruler on the page), `claude plugin test tools` 618 pass 0 fail, `forge/rules.mjs` exit 0. The built page was driven in
  the browser: swipe, drag, keys 1/2 and arrows, a point on the swipe and on a page picture (no zoom opens), copied text,
  everything back after a reload, phone width without side scroll, dark theme looked at.

## makarasty 1.18.22 — 2026-11-30

- **Fleet scripts and function hooks under the strict TypeScript set** (see makarasty-tools 1.20.41): `src/**` and
  `hooks/gate.ts` type-check with 0 errors under noUncheckedIndexedAccess, exactOptionalPropertyTypes and the rest;
  `scripts/fleet-check.mjs` runs every typecheck and the typed lint, and the fleet selftest calls it.

## makarasty 1.18.21 — 2026-11-27

- **fleet-wait's watch loop is a script**: `fleet.sh wait-watch <run-id> <n> [quiet]` (`scripts/fleet/waitwatch.mjs`)
  prints the same lines as the 18 KB bash block the coordinator used to retype on every wait (51 times in 30 days).
  fleet-wait.md went from 28 306 to 19 805 bytes. `FLEET_WATCH_SERVICES` replaces editing the dev-server line.
  Checked: build current (90 files), typecheck clean, g1-port-defects 77/77 (new cases: planner question, budget,
  pause and resume, service down once, run landed, NO RUN DIR), 00-lib and f-file-stranded-status 134/134.
- Rare parts of fleet-plan 8b and fleet-collect moved to `docs/fleet-plan-coordinate.md` and
  `docs/fleet-collect-worktrees.md` (read on demand; the bold lead and a pointer stay in place). Old run leftovers
  outside git removed (`.fleet/2026-10-05-rt3`, one `evals/results` run).

## makarasty-tools 1.20.39 — 2026-11-27

- **Every chat name on an owner page carries its Desktop account** (owner, 2026-11-27: «вверху хорошо писать, с какого аккаунта это чат», for answers gathered from several devices and accounts on one machine). The chat bar, each block header and the first line of the copied answers say «аккаунт dev». `--chat-id` reads title and account; another chat's account is looked up by its title when unique, or written `ask <title> | <account>`; `--account` overrides. proof passes it too; the LifeLines mockup starter takes `new --account`. The owner picked the new page shape on 2026-11-27 («Новый», with «лучше но я бы еще поигрался с UI UX»). Checked: report selftest all passed (account cases), proof selftest done, chats selftest done, page looked at in the browser.

## makarasty-tools 1.20.38 — 2026-11-27

- **One fixed shape for every page a chat hands the owner** (owner, 2026-11-27, as his chat condensed it: pages were walls
  of text with no focus, answers typed by hand, every chat's page looked different). `report.mjs` now builds the same
  skeleton for every page: the name of the chat that made it on top (`--chat-id ${CLAUDE_SESSION_ID}` reads the sidebar
  title, `--chat` names it), the title and opening paragraph, the questions as cards, the rest, and «Чем проверено» last
  with every «не доказано» line marked red and counted. A new ```` ```ask <chat> ```` block turns questions into cards:
  buttons for the options, under each what changes, how sure (высокая / средняя / низкая, or «вкус» for a taste call)
  and why, the recommended one marked, shots with `#box=` marks for before/after, a comment per card, a notes box and
  «Скопировать ответы» per chat whose numbered text starts with the chat's name; picks save in the browser, a dock
  bottom-right counts what is answered and copies for the chat in view. The page refuses to build without the chat,
  «## Чем проверено», what an option changes, or any confidence. Runtime: `ask.js` + `ask.css`.
- **proof** renders through the same `build()`: one card per block (как было / как стало with `--box` marks,
  «Принять» / «Переделать»), the page goes to the Desktop; its own CSS and linked variant are gone.
- **unfinished**: a page of waiting questions is one `ask` block per chat, the chats' own options, no invented
  recommendation. The LifeLines mockup kit vendors the same runtime (its own commit there).
- Reviewed (Opus, 12 defects, all fixed with a selftest case each): two blocks for one chat merge into one section, text
  after the cards stays below them, a nested «не проверено» marks its own line, «Proof of concept» is not the proof
  section, an empty or doubled proof section is refused, shot paths with spaces, `(1)`, `%20` or a title embed, the chat
  bar's copy button works on a page without questions, stale picks drop on a rebuilt page, Enter on a link inside an
  option opens it; proof leaves a `--box` off a shot it does not fit (with a warning) and code-spans `<tag>`, TODO and
  `{{ }}` in a title; proof's SKILL says how to turn CSS pixels into image pixels for `--box`.
- Research behind the shape: BLUF / Minto (answer first), MADR's fixed option layout, ICD 203 confidence with its basis,
  GitHub and Percy review flows (per-item pick, pending until copied, accept all recommended). Checked: report selftest
  all passed (new ask and skeleton cases), proof selftest done, chats selftest done; the rebuilt «Ответы в чаты» page
  read by one blind reader (retold all 15 decisions right) and diffed against its old text by a second agent.

## makarasty-tools 1.20.37 — 2026-11-27

- **Telegram: a plain next message answers the question** (owner, 2026-11-27: «я не нажал на кнопку «Ответить», я просто
  продолжил переписку… а вопрос висит»). Without Telegram's Reply his message went only to the headless inbox and the
  question stayed up. `telegram.ts` `routePlain`: while asks are open, Haiku names which ones the message answers
  (`ANSWER n`, `NONE` when unsure, `MORE` for an extra request); the answer is his whole message, or an option only when
  the message is exactly that option. Hits on two different chats answer nothing and ask him to reply to the right one.
- **Telegram: several questions no longer hold each other back** («я отвечаю на 2, а 3 оставляю… там нет варианта
  потом… на эти 2 вопроса я нигде не ответил»). Each of several questions has "⏭ Позже"; all "Позже" sends nothing.
  Picks of a dialog left half answered go with his next typed prompt in that chat (`inbox.ts` `phonePicks`, each once).
  Multi-select questions tick and "✅ Готово" on the phone (a one-question one had no buttons; one of several took one tap,
  as on 11-25, when he left such a question and re-answered all four on the computer 43 min later).
- A phone-only box is closed by his typing even after a plugin reload dropped the phone timer (it stayed up 12 h).
- Reviewed and red-teamed: option-only answers that dropped his condition, a bare "да" over two chats, echoed model
  lines, all-"Позже" dialogs, a tick on an answered ask and repeated or "Позже" picks in the chat context were fixed.
  `claude plugin test tools` 618 pass, 0 fail; notify selftest 248/0; inbox selftest 199/0; watcher 13/0.

## makarasty-tools 1.20.36 — 2026-11-26

- **cleanup: "Все" no longer reaches games, programs and personal files** (owner, 2026-11-26: «исправь скрипт чтоб он
  не был таким страшным»). Asked "Все" for caches 1-25, `confirm.mjs select` granted 58 of 58 and printed Forza, PUBG,
  Office and the SDKs under "удалю с возвратом". A plan item may now carry `byName`: "все" and "все кроме N" skip it,
  only its own number picks it, and the restated block names the rest in one line ("N игр, программ и личных файлов
  (только по своему номеру)"). `machine.mjs scan` marks every `owner` item `byName`. SKILL.md: the number question goes
  alone in its AskUserQuestion call (a multi-question answer is read as one and refused). `confirm.mjs --selftest` passes
  with the new byName cases.
- **cleanup: `trash <path>` no longer holds every path it was given.** Its own node and the shells that launched it
  (`timeout`, `bash -c`, `xargs`) carry the paths in their command lines, so every path came back "kept: node.exe names
  it in its command line". `gather()` now drops this process and its ancestor chain (a parent counts only if it started
  first; the climb stops below a Claude process, whose running state still holds its caches). machine.mjs selftest
  passes with the new chain cases.

## makarasty-tools 1.20.35 — 2026-11-26

- **A plain question is no longer refused for a missing `metadata.screened`** (owner, 2026-11-26: «Да, убери»). The
  desktop app draws an AskUserQuestion dialog as soon as the chat writes the call; ask-guard's screen refusal then
  turned it into a red "failed" card with text meant for the model, and the chat sent the same call again with the
  field. By M85, 16 of 18 re-asks carried the same text and the judge called 20 of 25 screen refusals wrong. Removed
  from `tools/hooks/ask-guard.ts`: `SCREEN`, `screened`, `showsScreen`, `staked` (`stakedOne` stays for the behaviour
  gate). The secret, by-hand, command, other-chat, "above", behaviour (`investigated`) and deferred-check refusals stay;
  the habits text in `gates.ts` now names only `investigated` metadata. COMPLAINTS C07/T06 and registry R004/R019
  updated. `claude plugin test tools`: 601 pass, 0 fail; `forge/rules.mjs` exit 0.

## makarasty-tools 1.20.34 — 2026-11-26

- **Rules check passes again after the profile was shortened** (owner, 2026-11-26: «Да, поправь»). The 2026-11-25
  rewrite of `~/.claude/makarasty/profile.md` (1602 to 1281 characters) kept every fact but reworded three lines, so
  `forge/rules.mjs` reported R128, R129 and R145 as not in force and exited 1. Their `inForce` phrases in
  `forge/rules/registry.json` now match the current wording: "research best practice and try ready-made tools first",
  "check it is still needed and not done", "never the rows of a list or export".

## makarasty-tools 1.20.33 — 2026-11-26

- **Old-chat compaction after a handoff runs without the owner** (owner, 2026-11-26: «вообще это должно работать
  автоматически»; it failed on chat local_6113f8b6 the same day for three reasons).
  - Pinned chat: the app refuses `archive_session` for it. `compact-old.mjs check` reads `isStarred` from the app record
    and says so; the handoff receiver prompt now unpins with `set_pinned`, archives, runs, unarchives, pins it back.
  - Signed-out CLI: the app hands its own CLIs the login in memory (`CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH`), while the
    CLI this script spawns reads `~/.claude/.credentials.json`, empty on this machine since 2026-11-25 20:11
    (`claude auth status`: `loggedIn: false`). `check` now asks `auth status` first and skips, before anything is
    unpinned or archived, naming the one `auth login` command; no token is read or copied.
  - `run` reports the CLI's own error (the transcript's "Error during compaction: ...", its JSON result, else stderr)
    instead of an empty reason.
  - One denied call per app step: the app's hook adds a `session` field and auto mode then denies once. `check` prints
    that field for archive and unarchive (format matched to the hook's output for local_6113f8b6), and the prompt
    passes it up front.
  - Selftest 13/13 (was 7): pinned, signed out, transcript error, the session field.

## makarasty-tools 1.20.32, makarasty 1.18.20 — 2026-11-25

- **Open-items sweep** (owner, 2026-11-25: «Все сделать», «Переписать все», the four extra items picked; M93).
  - New `read-before-edit.ts`: when the harness refuses an Edit with "File has not been read yet" or "has been modified
    since read" (89 + 49 in 14 days, mostly a file read or rewritten in a shell), the hook reads the file (up to 256 KB)
    and runs the Edit once more, with a one-line note that the earlier view may be stale. Write stays refused.
    `MAKARASTY_READ_GUARD=off`. Proven on mocks and by the read-state suffix in `claude -p`; the CLI does not refuse,
    so the live refusal path is unverified.
  - New `pane-guard.ts`: after a javascript_tool timeout on a hidden pane, a waiting script (long setTimeout, rAF,
    setInterval, polling loop) is refused for 10 min with "show the pane or read instantly" (18 such timeouts,
    13.5 min). `MAKARASTY_PANE_GUARD=off`.
  - Skill router: named / none / failed / late and answer time counted per day (7 days), shown by `/router`; the count is
    written in the background so the hint does not wait.
  - `prune --base <ref>`: a repo whose work branch is not the default (LifeLines: Max) can trash worktrees and branches
    merged there; selftest.
  - Inbox: `windowsHide` on every console child process (8 calls); `mainProf()` takes only a real profile folder, not
    `apps`; selftest. `hold`: a second `init` on a collecting list is proven to change nothing; selftest.
  - `walk`: sitemap route source covered by a test (flat, index, base path, fallbacks). Hook type errors fixed (15 in
    hooks, 22 in tests); `validate --strict` still fails on 69 TS5097 warnings for `.ts` imports, which the hooks runtime
    requires and the validator does not allow.
  - Flaky test fixed at the root: inbox-concept test 7 never awaited its AskUserQuestion call, so the hook's late
    `next(e)` hit the fake after the test ended ("the file ran to its end", seen since 2026-11-18).
  - Every `shortcut:` note in code rewritten as a plain why-comment: 75 (17 in `.mts`, 50 in hooks and skills, 7 in
    prune, hold and inbox, 1 in the fleet-wait shell snippet). The 30 hits left are the guard, its tests, the rule data
    and docs that name the word.
  - R007's canary is now the measured brief (three tools, a closing line naming one): the 1.20.30 routes rule still
    refuses it. A "Report ..." line naming one item is let through; two detectors for it re-refused 49 and 18 of 87
    real briefs and were dropped (recorded as open).
  - Smaller: R002 in-force phrase follows the owner's CLAUDE.md; `fleet-analyze.md` points to PRICES instead of its own
    copy; the 2026-11-03 prompt-words study moved to `docs/research/` without third-party product names.
- Measured, not built: no guard on deleting unread `.md` files (0 of 83 harmful in 60 days, and 18 were owner-asked);
  `hand_off_to_session` keeps the source model and effort by the app's code (no real use seen).

## makarasty-tools 1.20.31, makarasty 1.18.19 — 2026-11-25

- **The right question, asked where code is written** (M92, R149). The owner: a well-posed question lifts code quality;
  architect first; positive words help, "no bugs" hurts; make it automatic and cheap. Measured first: two benchmarks
  (words: 160 runs, no effect on correctness, any added text makes code longer, slower and dearer; architect-first:
  "design it, then build it" in the same Sonnet run gave tidier, less duplicated code, judge 5:0, for +38%, a separate
  Opus designer cost 3.6x for nothing more), published research (spec of guarantees helps, personas and quality words
  do not), and a red team of Opus, Sonnet and Fable.
  - `pace.ts` plan note: each code brief names the existing helpers or components it reuses (file:line), what the code
    must guarantee and the test that proves it; a new module or interface is designed in a few lines by the builder
    first.
  - `pace.ts` new-file note: the first new source file of a prompt (not tests, docs, fixtures, scratch) gets: find what
    the codebase already has for the job and reuse or extend it, then say what was reused. Fixture `reuse` at ceiling
    (4/4 vs 4/4); the duplication complaints in the field decide (R149 `field`).
  - `grill`: after the yes it answers guarantees, reuse and tests from a read of the code, names the next step by size
    and starts it; a plan handed on goes to the project's plan doc and every brief cites it. `fleet-plan` reads it.
  - `docs/MODELS.md`: on a new model, re-run the plan-moment replay and the R147/R149 evals; cut a line that stops paying.
  - Benchmarks kept in `tools/skills/forge/rules/bench/{words,arch}` with their reports, to rerun on a new model.
- Not built, with the reason in M92: a good-words list, a separate design agent, deleting skills (`tune` holds the
  model table), vertical-slice and deletion-test rules (unmeasured).
- Checked: `claude plugin test tools` 582 pass; `rules.mjs --selftest`; R149 A/B 4/4 vs 4/4 judge 2:2.

## makarasty-tools 1.20.30, makarasty 1.18.18 — 2026-11-25

- **Fewer false refusals where chats stumbled** (M91: 500 hook refusals and 1,291 tool errors in 14 days). Each fix was
  then attacked by an Opus review, which found 11 defects (6 loosenings that let a refused input through); all fixed
  with the review's inputs as tests.
  - `routes`: an Agent brief closes with the finish lines real briefs use ("Report ...", "Return ...", «Верни», «Готово,
    когда» outside the task items); path or quote lines are not task items; the ask-licence rule fires only on an
    imperative ask. Replay of the 85 distinct refused briefs: 84 now pass (14 of 15 read by hand were false).
  - `ask-guard`: a question that states what was checked passes without `metadata.source`, and the refusal names the
    one field to add; secret decisions that only name a token pass, a request for a secret's value is refused at any
    length; BYHAND passes when the question says the step is the person's own service or the chat cannot start it.
  - `skill-router`: the classifier sees the chat's last question (8 of 25 hints were `ship` on «Да, пушь»); no hint on
    a bare git push/commit/pull; injected text is not routed; a hint expires after 60 s or a non-look call.
  - `git-guard`: the pipe refusal says the real reason and names every refused part; PowerShell gets `$LASTEXITCODE`
    advice, never `pipefail`; the `C:\wt*` text no longer promises that discards are free there.
  - `kill-guard`: a tree kill of a PID the same command started (`Start-Process -PassThru`, `$!`) passes; the last
    assignment of the variable decides.
  - `budget-guard`: `tsc --noCheck` and a `node --test` inside a folder the command just made with its test file are
    not heavy runs.
  - New `search-guard`: Glob/Grep rooted at a drive root, the home, above it or the Desktop (paths resolved, ~ and
    $HOME expanded, an absolute pattern's own root read) is refused with a hint; 9 of 50 Glob timeouts were these.
- **Model table** (makarasty): `docs/MODELS.md` names Fable 5.2; `fleet-analyze` has price rows for the 5.x family from
  the official pricing page, and an id with no row is priced from its family's newest row and named in the output
  (unknown Fable 5.x ids were priced from the 5.0 row, cache reads about 5x high).
- Not changed, named: the Desktop app's own hook adds a `session` field to session-lifecycle calls after the auto-mode
  classifier ran (39 failures, outside these plugins); discards in `C:\wt*` stay guarded (owner's decision).
- Checked: `claude plugin test tools` 582 pass three runs in a row; `fleet-manifest check` BUILD CURRENT;
  `fleet-analyze-test` 58 passed; selftest part g2 214 pass.

## makarasty-tools 1.20.29 — 2026-11-25

- **Agents start at the plan, without being asked** (M90, R147). The owner, with a screenshot: a chat with the parallel
  line put five items into one plan step, did them alone for six minutes «так как браузер один», and wrote two agent
  briefs in 40 s once he asked. Every plan of three or more steps (`update_plan` in the app, `TodoWrite` in the CLI)
  now carries a note from `pace.ts`: shape it before the first step, steps that need nothing from each other and not
  the shared browser, test run or file go to subagents in one message while this chat does the shared step, a step
  naming several items is that many pieces, say the shape in one line.
- The `parallel` line: one piece of work stays in this chat, two or more independent pieces go to subagents (it was "a
  small change stays", which a chat could stretch to five items); it holds over the harness advice to spawn only when
  in doubt; workers on Sonnet where it fits and this chat judging keep it cheap (his «чтобы не вышло дорого» was in no
  rule); a shared browser, test run or file orders only the steps that use it.
- Checked: replay of the screenshot chat's plan moment on Opus (`forge/rules/replays/plan-moment`): 1.20.28 text 0/6
  launched agents, new text 3/6, new text plus the note 6/6. `rules.mjs --evals` R147: small fixtures at ceiling in
  both arms (Opus batches 8-11 calls), judge 2:1:6. `claude plugin test tools` 555 pass. Not measured: real long runs.

## makarasty-tools 1.20.28 — 2026-11-24

- **Finished work no longer waits for the slowest piece** (M89, R147). The owner, a day after 1.20.25: he still has to
  ask chats to work in parallel. The field case was not missing subagents: a coordinator held the push and report of
  three accepted items behind a fourth due at 16:00, set four wakeup timers, sat idle 15 minutes and started both five
  seconds after «Предлагаю параллельно что-то делать». The `parallel` line now says a finished piece moves to its next
  step (commit, push, report, review) at once, a brief's chain is the order for each piece and not a gate for all,
  before any wait every step that does not need it starts, and chats sharing one dev server that reloads on save get
  their own check server instead of turns or time windows (nine Pulse chats queued for 20-minute quiet windows).
- New hook `pace.ts`: every `ScheduleWakeup` result carries the same note (start what does not need the wait, a done
  piece moves on alone). Context only, nothing denied; `MAKARASTY_PACE=off` drops it.
- Eval R147 gains fixture `barrier` (old vs new text). Checked: Opus A/B barrier 3/3 vs 1/3, judge 3:0; three-bugs
  0/3 vs 0/3 (ceiling); `claude plugin test tools` 552 pass; `rules.mjs --selftest`. Not measured: the wakeup note
  (`-p` runs have no wakeup tool) and long real runs (field count decides).

## makarasty-tools 1.20.27 — 2026-11-23

- **Answers in chat, with links; a file only when asked** (M88, R148). The owner said chats keep making HTML and PDF
  reports he did not ask for, and one asked to analyse a single Desktop file searched every folder first. Field: Desktop
  report files went from 18 chats in five months, all asked, to 19 in the week after "files for me are HTML on my
  Desktop" became a memory line, 10 of them unasked. New session text `delivery` (main sessions, with the economy
  texts): a one-line verdict, a small table for several facts, every file the answer rests on (the named one included)
  as a clickable link, each chat used as its session link; a file only on an ask («сделай отчёт», a page, a PDF) or
  when the content cannot fit chat, otherwise offered in one line; a standing "HTML on my Desktop" says what a file
  looks like, not that one is made; one named file is that file, no sweep of other folders.
- `report` section 1: chat is the default with verdict, table and links; a page on an ask or when it cannot fit; a plan
  or a later reread is no longer a reason for a page. Routing unchanged.
- The owner's LifeLines memory line now says the same (outside this repo).
- Checked: A/B 5/6 vs 1/6, judge 6:0 (eval R148, fixture desktop-file); route.mjs report 9/24 vs 9/24, proof 6/6 vs 6/6;
  `claude plugin test tools` 548 pass.

## makarasty-tools 1.20.26 — 2026-11-23

- **New skill `walk`** (M87): a parallel visual walk of any web app, and UI complaints turned into detectors. The owner asked
  for the one-project walker to become a tool that works in every project, plus a way to complain about a UI defect so the
  complaint becomes a check of the whole app. `walk.mjs run` drives N headless Chromium windows on one sign-in (a dev-login
  URL with a state check, or `walk.mjs login`: the person signs in by hand once and the session is saved); routes come
  from the app's Vue router, else `/sitemap.xml`, else a crawl of links (one page per URL shape, `maxRoutes`). Per route:
  light, dark and narrow shots, tooltip crops, safe clicks (tabs, menus, Filters/Columns/Layouts, Add/New popups; an
  unsafe-label list, form-tied buttons skipped), probes (cut text, covered or tiny controls, uneven gaps, row drift,
  spill, duplicates, raw text, hand-made controls with `kit.controlClasses`, dead controls, dialogs with the close
  outside), `--film` (skeleton cascades, remounts, mismatches, blank, shifts), motion and tile hover. Project facts live
  in `.claude/walk.json` or `<config dir>/makarasty/walk/<folder>.json`; the origin also comes from FLEET.md.
- **Safety, from a red team of four over two rounds (about 50 findings, fixed or answered):** a network guard blocks every
  POST/PUT/DELETE a click, its closing or a row open starts (GraphQL reads and `guard.allow` pass) and lists them on the
  click; service workers blocked; crawled or listed URLs whose segment names an action (logout, delete, cancel, pay, export)
  are never loaded; another host is never shot; local origins only without `--allow-remote`; a run takes a new empty folder.
  Robustness: per-route watchdog, a crashed or wedged window rebuilt, a dev-server restart waited out, a lost session stops
  the walk naming the last action, partial batches on `--max-minutes`, `walk.mjs batches`, hash and base-path routes.
- **Judging:** batches of ceil(routes / 20) routes and at most 150 pictures, one Sonnet judge each (`judge-brief.md`), one
  merge on the strongest model (`merge-brief.md`), majors re-read and re-shot with `--routes`; `diff.mjs` compares two runs
  with its own PNG codec (no dependency).
- **Complaints:** `catalogue.mjs` keeps the person's defect kinds (`init` seeds 88 generic kinds from `kinds.json`, `find`,
  `add`, `hit`, `impl`, `judge-lines`, `sweep <walkDir> <id>` lists every route where a detector fires); locked, atomic,
  with a `.bak`.
- Checked: `node tools/skills/walk/selftest.mjs` 85/86 with live browser and end-to-end cases (1 optional pngjs cross-check
  skipped); route.mjs as in M87; runs on two projects as in M87.

## makarasty-tools 1.20.25 — 2026-11-23

- **Parallel by default** (R147, M86). The owner asked a chat to work in parallel in about 30-44 chats since August
  (1,794 scanned), and on 2026-11-23: "I have to ask it every time", then: pick it automatically, the person may
  misjudge the size, and agents that die fast re-read the same files. Every main session now gets a `parallel` line
  (`gates.ts`, with the economy texts, not in subagents): read the code the request touches and size the work from
  it, not from the wording; name the shape in one line without asking (small: this chat, calls in one message; many
  alike pieces: short subagents at once; long parts sharing no file: one subagent each, later fixes sent to that same
  agent so it keeps its context); shared files, results, one browser pane or a whole-repo check stay in order; keep
  working while a long run goes in the background; re-plan when the work grows. A cold read by a fresh Sonnet sized
  five sample requests as meant; its ambiguity notes were fixed in the text.
- `forge/rules.mjs` scores `minFanout` (subagents launched in one response, split stream events joined by
  `message.id`) and records `width` (tool calls in one response); new fixture `three-bugs`.
- Checked: tools 547/547 (`claude plugin test tools`), `rules.mjs --selftest`; A/B on Sonnet at ceiling on both small
  fixtures (0/3 vs 0/3 and 0/4 vs 0/4 fan-out: both arms already batch reads and edits, 17-20 s a run), so the line is
  kept for long, many-step work and judged by the weekly field count (R147 `field`). Not measured: long tasks.

## makarasty-tools 1.20.24 — 2026-11-20

- **A refused question is asked again or said in one line, never lost** (M85, C29). 95 refused dialogs and
  end-of-turn asks in 75 chains over 14 days: 59 were shown again, but 3 chains lost a question outright (6 in all,
  4 of them the dialog the owner saw break off on a red error while its chat ran the investigation the refusal sent
  it to), and 3 more settled it without a word. `ask-guard.ts` gains a ledger, registered right after loop-guard so
  it sees every guard's refusal: each refused question is noted by call id, prompt count (`session.turns()`) and
  session; a later passing ask, or a line with "?" the chat writes after the refused call, covers it (status and
  decision lines never do: a wrong reminder costs a continuation, a wrong clear loses the question). At the Stop
  (`gates.ts`, after the other checks) the rest goes back to the chat once a turn with the refusal reason; a refusal
  from an earlier prompt or another conversation is not sent back. Every "fix it first" refusal now ends with the
  same line: the question is not dropped, ask it again or put it in the reply. Continue-only asks are never noted.
- **Fewer wrong refusals.** The screen and behaviour gates also read `metadata.source` "screened: ..." /
  "investigated: ..." (24 of 42 such refusals put the word there; a bare word still does not pass). "что делать /
  что делаем" no longer makes a decision a behaviour question (8 of 8 such hits were plans and updates). The secret
  check no longer fires on "200 тыс. токенов", "секреты в транскриптах" or "чат сам запустил", and after a red team
  catches more real asks than before: polite and infinitive forms, "нужен пароль", a secret named in the ask or an
  option ("Пароль от базы?", "Скину пароль"), env names like OPENAI_API_KEY. The command check reads at most eight
  command-like words between the tool and its flag (prose like "12 процессов node из C:\Program Files" passes),
  quoted strings and «» quotes count, winget/choco/scoop added.
- Checked: tools 546/546 (`claude plugin test tools`); a replay of the 73 refused chains still on disk: the ledger
  sends back 16: 7 questions that reached the person in no form in that turn, 3 asked only minutes later after an
  investigation, 6 already written in the chat's own words or re-asked narrower (one extra continuation each, at
  most one a turn). Red team: four attackers (loops and state, regex leaks, coverage arithmetic, the numbers), two
  rounds on the fixes.

## makarasty-tools 1.20.23 — 2026-11-20

- **`report` explains instead of listing cards** (M84). The card page ("Маршрут": a route of numbered stations,
  owner colours, badges, collapsed «Подробнее») read harder than chat text, cut pictures and examples, and was
  written as if the reader had the author's context. Now the chat writes a Markdown explanation: the title is the
  news, an opening paragraph tells the whole story to someone who knows nothing, a picture shows the mechanism
  or the numbers (`flow` and `bars` blocks drawn as HTML, `svg`, tables, embedded screenshots), questions are
  numbered with every option and what it changes, «Чем проверено» says what was checked and what was not.
  `report.mjs` renders a calm article page (both themes, phone width, copy buttons) and refuses a page with no
  title or opening paragraph, a secret, a template leftover, raw HTML or an unsafe `svg`; an old JSON input gets a
  pointer to the new SKILL.md. Chat text is the default; a page only when asked or when a picture, a wide table or
  a reread needs it, one file per topic. Acceptance is a blind reader agent that retells the page and quotes every
  guess, plus a source-vs-page agent when a page retells a longer source ("complete before short": every action,
  decision, risk, way back and flag stays, detail goes to «Подробности», never collapsed). File names are cleaned of
  characters Windows rejects (a ":" made an empty file with a hidden stream) and written via a temp file. Registry
  rules R140, R141, R146 now live in the skill text (R113 still checks the builder); complaint T14.
- Checked: two real reports of 2026-11-20 rebuilt from the same facts, two blind readers per page per round, no
  reader saw both versions: understanding 5,75 to 7,25 (no context card) and 6,75 to 7,25 (with one), ease 3,75 to
  5,5 and 4,25 to 6,0; a red team of four (renderer, skill text, integration, faithfulness) with fixes re-checked;
  `node tools/skills/report/selftest.mjs` 49/49. The owner read the Stedi page: «мноого текста»; the skill now
  cuts words after completeness (the top in about a minute, details as steps and tables) and the page went from 929
  to 588 words with every action kept. Reports default to chat text (his pick).

## makarasty-tools 1.20.22 — 2026-11-20

- **`review` section 10 rewritten after a red team of 1.20.21** (5 attackers: convergence, will a chat follow it,
  published practice, cost, fact-check; M83). Fixed: a realistic input missing from the frozen set could not
  block, so the loop could stop at 9 with the owner's own question class failing (now a finder row the judge rules
  realistic counts at once, and any failing input of the requested class, a false figure or a regression blocks);
  the plateau read the capped score 8 -> 8 as no progress (now it counts open blocking lines); one clean round
  ended the run (now a confirm round with two fresh finders); caps did not add up (now eight rounds in all);
  limits and classes written by the chat (now the judge writes classes, a limit needs the person's quoted words);
  `--loop` had no criteria and re-reviewed only touched files; no round 0 (now criteria, ledger template, a
  labelled set from two Sonnet labellers with input dimensions such as accents and phone punctuation, 95 % by
  default). Finders: one Opus and two Sonnet, since they missed different known defects (M83). Fixer and design
  briefs carry "the shape may change"; a "minimal diff" a chat wrote yields, the person's own does not. The report
  opens with `converged`, `plateau` or `capped`.
- **`review-loop.ts`**: notes scoring briefs 1, 2, 4, 8 and 16 with the skill's path and three steps; catches
  "out of 10", "10 из 10", "scores", grade, audit; a brief is exempt only when it names a ledger file. 13 of 14
  real Pulse briefs match (the 14th is a coder brief). Tests: tools 536/536.

## makarasty-tools 1.20.21 — 2026-11-20

- **The review-and-score loop converges** (`review` section 10, M83). The Pulse fix took 39 hand-briefed reviews
  at 4-8/10 with no trend: a free 1-10 score, criteria rewritten each round, 45 % of findings an old class in new
  words, fixes that added one more regex word, and regex routing kept although reviewers asked for a
  structural change from round 32. Now: "9+/10 with no defect" is a gate (9 = every criterion holds, no blocking bug, only
  non-blocking items open); a ledger keeps every finding's class and status; a finder searches without the
  ledger and a judge sorts its lines (new, reopened, refuted); fixes go per class with a test pinning several
  members; heuristic code (word lists, regex routing, parsing) is judged on a frozen labelled set with a pass line,
  and a finder's own new rows never set this round's rate; a class that comes back gets a measured redesign
  (up to three shapes, built and compared), built without waiting, with "smallest change" and "minimal diff from
  base" yielding to it; the loop stops at 9, at a plateau, or at the caps. `--fix`, `--loop`, `--score`,
  `redteam --fix` and `finish` point there.
- **`review-loop.ts`**: a chat that briefs its own scoring reviewers (no skill loaded) gets a note on the first and
  the fourth such brief of a session, pointing at section 10; a brief that carries a ledger is left alone.
  `MAKARASTY_REVIEW_LOOP=off` drops it. Complaint C28.
- Checked by an A/B on the shipped Pulse commit (old brief x2, new brief x2 twice, then two rounds of the split
  loop with a real redesign): old-brief judges 6 and 6 with 39 and 47 new lines and one more word list each;
  ledger judges agree byte for byte but missed a new class the ledger-free reviewers found, hence the split;
  round 40 sorted 91 finder lines into reopened classes plus one new blocking class; round 41's measured redesign
  took the routing classes from B 242/293, C 91/116, G 0/11 to 293/293, 116/116, 11/11 and surfaced two real
  answer-side defects in the shipped commit (recorded for LifeLines). Tests: tools 536/536.

## makarasty-tools 1.20.20 — 2026-11-20

- **New chats import on the main account again:** `inbox.mjs` spawned the app window with verbatim arguments and an
  unquoted exe path; main runs from `C:\Program Files\WindowsApps\...`, so its window split the command line and never
  imported (6 of 6 failed, 11-18/19). The path is now quoted (`argv0`). Reproduced and checked live: unquoted, not
  imported in 30 s; quoted, imported in 5 s. The closed-window open of 1.20.15 checked live too: main opened in 1 s.
- **push-guard counts a picked option that says the push** («Да, пушь») under a question worded without the verb
  («Отправить на GitHub?»); a bare «Да» there still does not. Refused twice that way today.
- **Effort step for more starts:** a start on the account of the chat running it (not only a relaunch) prints the
  `set_session_effort` step, and the journal keeps it so `inbox.mjs starts` shows it for a start the timer drained.
- **compact-old.mjs reports the real cost** of the compaction (the session's `cost-state` before and after; the
  CLI's `total_cost_usd` is the session total). First real run: an Opus chat 753K -> 13K in 52 s, $2.90 at API
  prices; its next wake read 114K. M82 updated. Tests: tools 533/533, inbox 196/196, compact-old 7/7.

## makarasty-tools 1.20.19 — 2026-11-20

- **A malformed `answers` entry no longer crashes a report built with `allowWarnings`** (found in the P01 review of
  the 1.20.18 merge). The page draws only well-formed [answer, what it changes] pairs; the pair check still warns.
  `selftest.mjs`: 22 cases pass.

## makarasty-tools 1.20.18 — 2026-11-20

- **A report reads without the research behind it** (owner, 2026-11-20, on a 52-item research report: «Trail of
  Bits, context7», «`/focus`» meant nothing to him, Spotify at minimum priority led two pages). `report.mjs` now
  refuses a page where a Latin name or code in a title, or a Latin name in visible card text or tag words, is not
  explained in plain words in parentheses at its first use (`known` lists names the reader uses himself; «quoted»
  menu labels pass); a question (`?`, «Решить», «Выбрать») without `answers`, the new field of
  [answer, what it changes] pairs drawn as rows on the card; a question inside a tag; pointers into unseen context
  («агент 3», «первая волна», «из повтора», «вариант B», «[4]»); research working files in `src`; a `minor` topic
  in more than one item or leading the page; one number in 4+ cards; `more` over 1200 characters. SKILL.md: a
  section "Write for a reader who was not there", item count follows the reader's priority, a cold-read step (a
  fresh agent gets only the JSON) for research reports or 10+ items, and the example path fixed (`example.json`,
  was `example-summary.json`). New `selftest.mjs`: 21 cases pass. On the four 2026-11-20 research reports the new
  checks stop 22–46 problems each (12–28 unexplained names, 2–6 questions without consequences). Rule R146.

## makarasty-tools 1.20.17 — 2026-11-20

- **The chat a handoff leaves behind is compacted, not cleared** (owner, 2026-11-20, «очень сильно нравится именно
  второй вариант»). After its readback the receiving chat runs `compact-old.mjs check <old id>`, archives the old
  chat, runs `compact-old.mjs run <old id>` (`claude -p "/compact" --resume <cli id> --safe-mode` in its folder, its
  own model) and unarchives it, so the old chat keeps a summary and its full transcript and later wakes read ~20K
  instead of ~700K. A live app process ignores a compaction written under it, so `run` refuses an unarchived chat;
  `check` skips worktree chats (archiving cleans the worktree) and chats with attached side sessions. Proven on a
  test chat: 112K -> 4K in 10 s, the summary is its first message and a marker word survived. Measurements in M82;
  `compact-old-selftest.mjs` 7/7. Not yet run on a real 700K Opus chat.

## makarasty-tools 1.20.16, makarasty 1.18.17 — 2026-11-20

- **Two unused skills stop riding in every session; `ship` reviews before it merges; the design eye runs six states**
  (owner, 2026-11-20). `craft` and `selfreview` (never called in any transcript, measured 2026-11-19) now carry
  `disable-model-invocation: true` like `tune` and `update`: their descriptions leave the listing, `/makarasty-tools:craft`
  and `/makarasty-tools:selfreview` still work; their 12 phrases left `route-cases.json` (259 now). `fleet` and
  `fleet-call` already had the flag; `grill` stays listed. P01: `ship` states what each incoming branch did, runs `review`
  on `git diff HEAD...<b>` and merges none that has a finding without a destination (fixed, asked, recorded, handed);
  both sides' changes are kept; the user's own name on the commits is no reason to skip it (every chat commits as the user). P02: `fleet-design-eye` re-runs
  both probes in six states (many rows, few rows, longest value, empty, narrow window, slow network) and files at most
  one geometry defect per state. COMPLAINTS: P01, P02 are now T12, T13.

## makarasty-tools 1.20.15 — 2026-11-20

- **A start opens the account's window when it is closed** (owner, 2026-11-20: start the chat on the account he asks
  for). `inbox.mjs start` with no running window of that profile runs `launch-claude.ps1 -DataDir <profile>` itself and
  waits up to 60 s, then 8 s more before the link; before, it failed with "open that account from its own shortcut".
  Not yet seen live. Still open: 6 of 6 starts on `main` (11-18/19) got `second-instance` with a running window but no
  import; the cause is not found (findings).
- **A failed relaunch gives the relaunch back:** the standing mark now names its journal, and a chain that ended
  failed after 3 attempts no longer blocks a new relaunch of that old chat (2 of 4 relaunches lost theirs).
- **Bare git in the working rules:** "run git commit and git push bare, never piped into tail or head" (96 guard
  refusals in 14 days). inbox selftest 195/195, tools 531/531.

## makarasty-tools 1.20.13 — 2026-11-20

- **A relaunch keeps the old chat's model and effort** (owner, 2026-11-20: the parent's model must pass to the chat it
  starts). `inbox.mjs start --relaunch-of` reads the old chat's app record (1955 of 1965 records hold both) and uses its
  model, ignoring a `--model` the chat passed; since the app writes no effort for a CLI-made chat [M71], it prints a
  `next: set_session_effort` step. Of the 4 relaunches so far, one ran on the CLI default (Sonnet medium) and one was
  downgraded to Sonnet by the chat itself. The handoff skill, the 700K reminder (`gates.ts`), `coordinate.md` and
  `docs/MODELS.md` now say `start_session` inherits both when `model`/`effort` are left out (14 of 14 children checked)
  and a handoff passes neither; the skill's "Model:" line no longer picks Sonnet for a written plan. The receiver
  prompt's "read first" vs "readback before any tool call" contradiction is fixed. inbox selftest 193/193, tools 531/531.

## makarasty-tools 1.20.12 — 2026-11-19

- **The Telegram bot answers with no chat open** (owner, 2026-11-19: with no active chat "it must still work").
  New `inbox.mjs scheduler on|off|status` (Windows): a hidden Task Scheduler task, at log on and every minute, keeps a
  resident watcher (`watcher.mjs`) that runs `telegram.ts` unchanged through a node stand-in for the hook engine and
  shares the chats' poll lease, so whoever is alive polls and a chat takes over 30 s after the watcher stops. Task
  settings from a red-team pass: no 72 h limit, normal priority, `IgnoreNew` plus the minute trigger as the restart,
  `conhost --headless` for no window; a 30 s limit per Bot API request, exit for a fresh start when hung, failing or
  the plugin moved. "❔ Подробнее" there is a tool-less, plugin-less `claude -p --model haiku`. `notify setup` now holds
  the lease while it waits for the Start code. Measured: about 70 MB and 16 ms CPU per 30 s idle; watcher selftest 13
  checks (`node tools/skills/inbox/watcher-selftest.mjs`). The CLI lookup moved to `skills/inbox/cli.mjs`.

## makarasty-tools 1.20.11 — 2026-11-19

- **Morning: the chats the power-off cut, resumed only on his word** (owner, 2026-11-19: «просто нажать эту кнопку»,
  «не автоматически ... возможно, там кончился лимит»). New `inbox.mjs interrupted` reads the transcripts of chats last
  seen in the 24 h before boot and lists the ones cut mid-turn, with background agents or commands that never reported,
  or stopped on a usage limit; a chat with a turn after boot is left out. "проснулся" / "подними чаты" shows that list
  numbered and resumes only the ones he picks, one at a time, with a message that says background work was lost. The
  night pause is now optional: pressing the power button is enough. The Pulse upgrade lost 23 of 42 h to two such nights.

## makarasty-tools 1.20.10 — 2026-11-18

- **A question left unanswered reaches Telegram in any chat** (owner, 2026-11-18, via the trends chat: «Если я долго не
  отвечаю на вопрос, нужно писать телеграм»). Before, only chats the inbox watches pushed, and the inbox was off on this
  machine, so every question just waited. Now an AskUserQuestion dialog or a wrap_up box in any other chat becomes a
  phone-only ask when Telegram is set up (notify.json): after 5 minutes it goes to Telegram with a button per option,
  and a tap answers it in that chat (a box answer enters as a prompt at the chat's idle moment). `MAKARASTY_PHONE_ASK`
  sets the minutes; `off` turns it off. Chats the inbox watches keep their 2-minute path, with no second push.
- No cost without a question: the 15 s loop starts when a phone ask is filed and stops, with its Telegram poll, once none
  is open (one last poll collapses the message of one answered on the computer). Typing in that chat closes its boxes.
- The inbox chat never sees a phone-only ask: no wake, and `list` neither shows nor closes it. A tap on a phone-only push
  box counts as his word for push-guard, as an inbox answer does.

## makarasty-tools 1.20.9 — 2026-11-18

- **notify: a Telegram send whose outcome is unknown is never sent twice.** Incident (owner, 2026-11-18): `notify.mjs file`
  printed "telegram failed: Gateway Timeout" and exited 1, Telegram had delivered it, the chat retried, and he got the
  same message twice. Rule: a `send*` call (and the multipart file upload) that ends in a 5xx, a timeout or a socket error
  is never repeated in the same run (`post()` used to retry sendMessage up to twice). Only a 429 (Telegram refused it) and
  an error that proves the request never left (refused, unresolved or unroutable connection, a connect timeout, TLS or
  certificate) retry. Idempotent calls (getMe, getUpdates, edit*) retry as before; a clear 4xx is "failed".
- **A `getMe` probe decides what becomes of the unknown outcome** (3 s, inside the run's deadline, probed each time):
  an answer means Telegram is reachable, so it may have arrived: `notify: telegram did not confirm (<reason>): it may have
  arrived, so it is not sent again`, exit 0, the finish is dropped. No answer, or no time left to ask (a reopened chat's 4 s
  budget): failed, and the finish stays on disk with `unsent` for a later run, as before.
- **Trade-off, owner's call:** a finish kept after a failed probe may arrive twice (the first send got through while the
  network then dropped), the second labelled late. Kept because a finish lost in a dead network is worse.
- **An ask that is unconfirmed counts as failed (exit 1).** With no message id there is no `asks/<id>.json`, so a tap on it
  would be answered "closed" and the question could not be answered from the phone. The inbox sends it again: a repeated
  question beats one nobody can answer.
- Tests: notify-selftest runs a Telegram look-alike that logs requests (504 on sendMessage and sendDocument: one request,
  exit 0; 429 then 200: two requests; a hung send and hung getMe: one request, marker kept; a hung send and answering
  getMe: unconfirmed; a reopened chat with no time to probe: marker kept; two finishes in one flush each on its own probe;
  an ask answered 504 exits 1; getMe 502 then 200: retried).

## makarasty-tools 1.20.8 — 2026-11-18

- **inbox: phone jobs run as built-in background sessions.** `inbox.mjs job` starts `claude --bg` in the project folder
  instead of a detached `claude -p`: `claude agents` lists it and `claude attach <id>` opens it in a terminal. The job
  reads its state from `claude agents --json --all` every 30 s (3 h cap as before), then `claude stop`s the idle process,
  sends the last main-thread text of its transcript to Telegram and opens the session in the app (`job-open` too).
  `--bg` ignores `--session-id`, so the id comes from its `backgrounded · <id>` line. Consent (`--said`) unchanged.
- **inbox scan uses the built-in session list for the waiting state.** An open AskUserQuestion with no item is filed
  only when `claude agents --json` shows that chat waiting, or does not list it; a live chat it shows busy or idle is
  skipped (that dialog is gone). The list is read once per scan and only when such a dialog is found (about 0.2 s).
- **Kept, with a comment saying why:** the app records (`chats()`, `profileOf()`): the list has no app id, profile,
  archived flag, task id or frames, and missed 1 of 9 chats active in the last hour (its process had exited).
  `start` keeps its one-word `-p` turn: it makes a chat in another account's app window, and `--bg` keeps a process.
- Inbox code (tools/skills/inbox/* and tools/hooks/inbox.ts, tests apart) 208,182 -> 211,219 bytes: the switch added
  polling the `-p` call did not need. Follow-up metric: inbox fixes in this file from 2026-11-18 to 2026-12-02;
  baseline 45 of the 90 entries dated 2026-11-04..11-17 mention the inbox.

## makarasty-tools 1.20.7 — 2026-11-18

- **Releases stop making unused cache copies.** Installed from this checkout's marketplace, both plugins load in place
  from the repo folder (`claude plugin list --json`: readFromFolder), so `claude plugin update` only added a copy no chat
  read: 94 for makarasty-tools by 11-18. `forge/release.mjs` skips plugins read in place and still updates copied
  installs; `forge/rules.mjs` checks the folder a session really loads, not the stale copy. README, forge and the
  repo's CLAUDE.md say a change is live in the next chat or after `/reload-plugins`.
- **review `--loop`**: a finding whose fix failed twice is reported as a design question, not patched a third time
  (idea taken from superpowers' systematic-debugging after a read-only check; the plugin itself is not installed:
  12 of its 15 skills duplicate ours and 3 conflict with the scoped-test and RAM rules).

## makarasty-tools 1.20.6 — 2026-11-18

- **No shell at chat start for the unslop and antislop modes.** Their two SessionStart command hooks are gone from
  plugin.json; the engine module hooks/modes.ts injects the same text (unslop.txt; the antislop root line plus
  antislop.txt) when the flag file exists. A bash hook costs about 0.149 s against about 0.05 s in the engine [M40],
  twice per chat start.

## makarasty-tools 1.20.5 — 2026-11-18

- **The fleet can be on per project**: the skill router reads whether this chat's skill listing has the fleet. Where it
  does not, a request for a fleet skill gets one line on how to turn it on (`"makarasty@makarasty": true` under
  `enabledPlugins` in the project's `.claude/settings.local.json`, then a restart or `/reload-plugins`) instead of a
  hint to call a skill the chat cannot load. The fleet costs 6,497 characters per chat (skill listing 2,172, agent
  listing 4,325; 47,161 against 40,664 in a headless chat with the owner's plugins); in 30 days it ran in 5 projects.
  README says how to keep it to those.

## makarasty-tools 1.20.4 — 2026-11-18

- **`/makarasty-tools:video` catches text spilling out of its box and defaults to English.** A box sized by hand for Russian
  words let "другая компания" stick out of its frame and `hyperframes check` passed. New `example/layout-audit.js`
  (`flow`, `center`, `fitText`, `layoutAudit`) throws on text outside its box, a box outside its parent, or text outside
  the safe zone, so `check` fails and names the scene; SKILL.md says to call it and to size boxes by measured width.
  Default language is English, Russian only when asked (the person, 2026-11-18). Built in the Stedi video chat.

## makarasty-tools 1.20.3 — 2026-11-18

- **`/makarasty-tools:unfinished` remembers the person's answers** (owner 11-18: ~40 items answered skip / done / later, and no
  question the agent could have checked). A ledger `~/.claude/makarasty/unfinished/<project folder>.md` holds one line per
  settled chat (`- <id8> | <verdict> | <date> | <why>`); `chats.mjs` hides those chats until they have a newer message (`later:<date>`:
  until that date), shows the changed ones with `settled earlier: <verdict> <date>`, counts the hidden in the header, and `--all`
  shows everything. The skill now says: check it yourself (git, Test-Path, transcript) before asking, and write each answer to the
  ledger, marking skipped findings-file items `SKIPPED <date> (owner: «...»)`. On this project 63 of 78 chats were hidden.

## makarasty-tools 1.20.2 — 2026-11-18

- **"All" means all**: every main chat gets one more paragraph: the person's literal words (all rows, their columns,
  their recipient) beat a skill's template and the recommended option; a question is answered, not obeyed, unless it
  names an action; "whose work it is" needs the reason read first; a recipient never comes from a file name. In a
  replay of an export asked for "all 75" the old texts narrowed it in 13 of 14 runs, the new ones in 0 of 14 [M77].
  The rules registry has the case as `R145` with its fixture; eval runs now read only inside their fixture.

## makarasty-tools 1.20.1 — 2026-11-18

- **Started sessions go to the top level** (owner 11-18: «пусть она создает сразу у чата на топ-уровне»). A started
  session stayed linked and each turn it ended woke the chat that started it at its full context: 197 wakes in 14
  days, 78% with no work, about 477K context each; the starters had started up to 36 sessions and detached almost
  none [M81]. `tools/hooks/detach.ts` now calls `detach_session` right after every `start_session` or
  `hand_off_to_session` that started one, and when the note that the person clicked a card arrives; the start result
  gets one line saying so. `wake_when_done: true` keeps a session linked; `MAKARASTY_DETACH=off` drops the hook.
  Wakes were 0.19% of all use in those 14 days: the big waker is `<task-notification>` (36%), not touched here.

## makarasty-tools 1.20.0, makarasty 1.18.16 — 2026-11-18

- **Skills trigger from plain words, for anyone** (owner 11-18, as relayed: "make it universal and
  professional", then «Запускай»). Six ways were measured on one case set, 74 skills listed as in his chats, Sonnet [M80]: today's
  descriptions called the right skill on 64% of plain EN/RU requests; shorter ones 57%, names only 32%; a local
  keyword matcher was right 16-26% with up to 38% false triggers; Haiku asked before each prompt added 1.2-3.6 s.
- **Skill router** (`tools/hooks/skill-router.ts`): the small model reads each typed prompt against both plugins'
  skill descriptions in parallel with the main model, so nothing waits. When it names a skill and the chat has not
  called one, the first tool call (or the end of a text-only reply) comes back once with the skill as a hint the chat
  may ignore; only a read, search or shell call is sent back, never a Write or Edit, and nothing while a hold collects.
  Sonnet 89.2% right against 74.8% without it (real messages 74.4 against 65.1), Opus 63.3 against 50.0 on real
  messages, 1 false trigger in 40, no measurable wait. `MAKARASTY_SKILL_ROUTER=off`.
- **34 descriptions rewritten universal**: about 220 chars, what and when, the words many people use in English and
  Russian, a `Not for` boundary with the neighbour; no one person's phrases. Our listing 12,119 -> 7,427 chars in
  every chat. forge section 3 now says this; `forge/route.mjs` with `route-cases.json` (264 phrases, 60 negatives)
  measures which skill a request calls first. Its runs have only Skill, Read, Grep and Glob and no MCP: during the
  measurement a run with the deny-list had ListAgents and SendMessage and told two live chats to stop their agents.

## makarasty-tools 1.19.75 — 2026-11-18

- **Delivery never waits**: the twice-a-day batch is gone, on the owner's word («доставка должна быть независима от
  обновления»). `forge/release.mjs` now releases every plugin whose version moved, at once, and checks the install
  matches the repo; a task releases as soon as it is done, as often as a day needs.

## makarasty-tools 1.19.74 — 2026-11-18

- **Urgent fixes ship at once**: `forge/release.mjs --urgent "<what is blocked or broken>"` releases outside the batch,
  no question, for a guard or hook that wrongly blocks work, a crash or a broken hook; it refuses without a reason.
  Everything else still waits for the twice-a-day batch, so an urgent fix no longer sits up to 12 hours.

## makarasty-tools 1.19.73 — 2026-11-18

- **Batch release**: `forge/release.mjs` moves the installed plugins to the repo's versions at most twice a day (once
  per half-day, read from the install record, no state file, no model call); otherwise it says what is queued and from
  when. A task still bumps its version and writes this file. `--now` releases at once on the owner's word. 22 releases
  went out in about 26 hours on 11-17/18, in bursts of 8-10.

## makarasty-tools 1.19.72 — 2026-11-18

- **verify-guard reads research replies too** (owner 11-18, «Да, расширить»): a turn whose text states numbers or verdicts
  (%, $, "N из M", "120+", "такого нет", "по данным") that subagents handed back, with no source check after them, is
  sent back once at Stop: check the sources, run a red team, or write «не проверено» on those lines. One or two
  hand-backs are covered by any own Read, Grep, fetch or shell count after them; three or more need a red team, a review
  or a subagent sent to verify. A line with a source or a caveat, a test result, run progress or a version is not a
  claim; a reply with no subagent behind it is never read. Same Stop chain (gates.ts after routes.ts), same
  once-only rule, `MAKARASTY_VERIFY_GUARD=off`. Catches the c46c3894 report (nine wrong claims, no hook fired);
  fires on 0.27% of turn ends over 14 days [M79].

## makarasty-tools 1.19.71 — 2026-11-18

- **The inbox leaves your own chats alone**: it watches only the chats it started and the ones you named ("следи за
  X"). A chat you open yourself files no question, card or report, gets nothing pushed to the phone and nothing sent
  into it; the 30-minute auto-follow is gone and its old marks count for nothing. `inbox.mjs on` closes the questions
  and reports left from such chats without a word, so they never wake the inbox chat.
- **One main chat that stays put**: a plain `inbox.mjs list` in another chat no longer takes the inbox over when the
  old one is closed; it names the main chat with its link and lists read-only. Only `--take`, on your word, moves it,
  and the chat then renames itself "Инбокс". In two days the role had hopped across five working chats.
- **Telegram goes to a small session of its own**: every message is answered by the headless Sonnet inbox, never as
  a prompt into a working chat (it had been a whole Opus turn in a 20 MB chat per message), and that session starts
  fresh each day, so its context stays small.
- **Starts no longer wait all day**: a chat start queued because a Claude window is in front runs within 10 minutes.
  The inbox skill also knows "new project": a folder beside your projects, `git init`, then the usual start.

## makarasty-tools 1.19.70 — 2026-11-18

- **Chat titles say what the chat is for**: the working rules ask every chat to name itself once at the start with the
  app's title tool, in English, purpose first, under 50 characters ("Pulse: spec-check fix"); a chat that coordinates
  others starts with "Hub:". In its A/B the title was English and purpose-first 12/12 vs 0/12 [M77]. The rule is in the
  rules registry as `R143`, with its eval.

## makarasty-tools 1.19.69 — 2026-11-18

- **The inbox no longer asks about finished work**: a session card closed only when its own chat started it, so cards
  started from another window or account, or done another way, were asked again 40-110 h later. `inbox.mjs list` now
  puts these under "## Not asked" with the reason, once: a card a session already runs (the app records the card's
  task id on it, any account; or a session made after it under its exact title), a card he wrote in its chat after,
  a card and its chat a day untouched; an end-of-turn box whose chat began a new turn since, and a push box whose
  commit is already on the remote branch it names. On a copy of the real inbox all nine finished weekend cards went
  there; the open push box (commit not on the remote) is still asked. An inbox answer to a card still goes back to its chat.

## makarasty-tools 1.19.68 — 2026-11-18

- **Opening a chat in the app works again** (a finished phone task, `inbox.mjs start`, `open`): on app 5.1231.2 a
  quoted `claude://resume` link never reached the window, so nothing was imported and the window only came to the
  front. The link now goes unquoted; checked on the live app: the darkkitty task imported at once, and a chat link
  switched the window. A link the window took without importing now says so instead of "no running app window".

## makarasty-tools 1.19.67 — 2026-11-18

- **A task from the phone shows up as a chat in the app when it ends**: the window flips to it for a moment and back,
  and you can go on there; the Telegram result says so. Not while it runs: two writers would break its session.
  `inbox.mjs job-open <id>` opens one that ended without it.

## makarasty-tools 1.19.66 — 2026-11-18

- **Long work asked from the phone actually runs**: a chat in the app window is started and briefed by the inbox chat,
  so with none open "сделай видео" stayed queued forever behind "a Claude window is in front". The phone's inbox now
  runs such a task as a job (`inbox.mjs job <folder> <name> --said "<your message>"`): its own `claude -p` in the project
  folder, on the model and effort you name, detached, up to 3 h; its final message (and any file it sends) comes to
  your Telegram by itself. Consent as for a start: your message, one message one job.

## makarasty-tools 1.19.65 — 2026-11-18

- **The phone inbox can start a chat for what you ask**: "сделай видео про darkkitty" from Telegram was refused ("offer a
  card"): the headless inbox never put your Telegram words in the record a start checks, and that check wanted a start
  verb («запусти», «создай чат»). Your Telegram messages are now recorded as yours (`via: telegram`), and one of them
  is itself the ask, no start verb needed; one message still starts one chat.

## makarasty-tools 1.19.64 — 2026-11-18

- **No more endless "typing…" and no "не успел ответить" on a long ask**: asked for a video, the headless inbox started
  a background agent and wrote its answer, but `claude -p` does not exit while a background task runs, so the answer
  never went out, "typing…" ran for 5 minutes, the kill took the video with it, and the next message waited behind
  it. The headless turn now runs with background tasks off and answers within a minute or two; a video, code, a build
  or research goes to a chat it starts (`inbox.mjs start`, the model and effort you name), and it tells you which.
- **A message never waits for your next one**: what arrived during a long run is taken by a new run right after it.
  While a run is busy, a new message gets a silent line at once: «В очереди: доделываю прошлое сообщение».
- **Every question of a multi-question dialog comes with buttons**: one phone message per question ("1/3", "2/3"),
  each with its own buttons or a reply; when every one has your pick, the chat gets them as one answer. Before, only
  the first came, without buttons, with "answer on the computer".

## makarasty-tools 1.19.63 — 2026-11-17

- **The bot answers what you write again**: with no inbox chat open, every free message went to `inbox.mjs telegram`,
  which sat after the item-id check and exited "needs an item id" (since 1.19.52). Your messages got 👀 and nothing
  else. Fixed; the inbox selftest now runs that path.
- **Plain text only**: the bot has no commands but `/start` (what it does); `/status` stays as a debug view, in no
  menu, and setup removes the old menu. "идея …", `/ideas` and `ideas.md` are gone: write "создай задачу в Obsidian"
  and the inbox does it in your vault, by the vault's own CLAUDE.md.
- **Remote control by text**: the inbox can send you a desktop screenshot (`notify.mjs screenshot`, every monitor), any
  file, picture, video or voice note (`notify.mjs file <path>`, type by extension, 50 MB), and start a chat with the
  model and effort you name. "typing…" shows on the phone while it works.
- **A cheaper, faster inbox**: the headless inbox turn runs on Sonnet (`INBOX_TG_MODEL` overrides).

## makarasty-tools 1.19.62 — 2026-11-17

- **A yes to a push given in the inbox or on the phone lets that push run**: 1.19.56 fixed how push-guard read the
  delivered answer, but push-guard never got it: the engine sends a plugin's own prompt past the hook that submitted
  it, and the inbox's timer runs inside that very hook. Now the plugin keeps a record of your act the moment you
  answer (your pick in the inbox chat's dialog, your tap or reply on the phone, or what you typed in the inbox chat
  in the turn that answered), and push-guard checks that record when the delivered answer starts the asking chat's
  turn, or when the inbox answers a dialog still open there. The message text alone no longer counts: the same words
  from a file, a page or another chat are refused, and a chat cannot write the record itself.
- **A push word no longer carries over** into a turn started by a plugin prompt that push-guard did not see.
- A bare «да» typed in the inbox chat is not a push word for another chat (it may answer something else shown); «да,
  пушь» is. Your pick in the inbox dialog or a tap on the phone needs only a yes.

## makarasty-tools 1.19.61 — 2026-11-17

- **`video`: a short vertical explainer video made on this machine**: script per language, voice from local models
  (Qwen3-TTS for Russian and English, OmniVoice for Ukrainian), an animated HyperFrames composition in a look the
  person picks from 3-4 mockups, burned-in captions, MP4 and SRT on the Desktop. The pipeline from the first video is
  kept with the fixes its defects needed: pauses are edited only inside measured silence, sound effects are mixed one
  input per hit, and the build refuses an MP4 whose voice has a dropout. `HOME\looks.md` records each look so the
  next video differs. Checked: the moved pipeline rebuilt the first video's Russian cut with 0 dropouts; not checked
  by ear.

## makarasty-tools 1.19.60 — 2026-11-17

- **`report`: a summary you can scan instead of a Markdown file**: the writer puts facts into a JSON of numbered
  items, each with who holds it and when it matters, and `report.mjs` draws one self-contained page: a time route on
  top, one number per item for the whole page (answer "5 later, 9 to Anya"), owners by colour and shape, steps, bars,
  a copyable command, "Подробнее" for the long text, both themes, phone width, print. What changes for you: the page
  shows what needs you first and every report looks and behaves the same. Measured [M78]: a blind judge preferred it
  to a plain "make an HTML report" on two real tasks (7.0 vs 6.7, 7.0 vs 4.8); seven review rounds took the template
  from 7 to 9.8.
- **The build refuses a page that says something wrong**: a headline count that disagrees with the items, an ask taken
  from a changelog or git log with no check of the current state (`checked`), a total that disagrees with its bars,
  someone else's item coloured as yours, ids and paths outside code, a size given as the reason for a change. A weak
  model (Haiku) builds a clean page in 2-3 runs.

## makarasty-tools 1.19.59 — 2026-11-17

- **Every rule has a proof**: `tools/skills/forge/rules/registry.json` lists the owner's 98 cross-project rules (where each
  is written, how it is enforced, the complaint it answers) and `forge/rules.mjs` checks each is in force in the
  installed copy, counts his complaints per week and, with `--evals`, re-runs its A/B with a blind judge and marks it
  pays, absorbed, none, hurts or regressed [M77].
- **No `shortcut:` comments**: `comment-guard` refuses an Edit, Write or file-writing shell line that adds a
  `shortcut:` or `ponytail:` comment, in chats and subagents; the text ban alone let 4 chats write them in two days.
  `MAKARASTY_COMMENT_GUARD=off` drops it.
- **Fix at the source**: the working rules say to fix a defect reported on one page where it comes from and name the
  other places it changed (6/6 vs 0/6 in its A/B; it lived only in one project's memory).

## makarasty-tools 1.19.58 — 2026-11-17

- **Paths and code read cleanly on the phone**: in a question, its explanation, a collapsed line, /status and a Markdown
  answer, a `quoted` span, a path (`C:\x\y`, `a/b/c`, `~/x`, `docs/X.md`), a file name with a known extension and a
  commit hash are set as `<code>`: monospace, copied by a tap, never turned into a link (Telegram linked
  "COMPLAINTS.md" as a domain). "yes/no" and "да/нет" stay words. Bold and italic never reach inside code.

## makarasty-tools 1.19.57 — 2026-11-17

The look of the phone channel is global, not tied to one channel or hard-coded in Russian (owner, 2026-11-17).
- **One string table**: `tools/skills/notify/strings.mjs` holds every word the person sees, en and ru; the language
  comes from the `Language:` line of his profile.md, English with none. Input words he types (idea, yes, consent
  stems) still read both languages.
- **One renderer**: `tools/skills/notify/render.mjs` holds the Telegram HTML layout (question, meta line, buttons,
  collapsed line, help, status, ideas, Markdown answers). The inbox decides what a message says, the renderer how it
  looks, so a second channel is a second renderer over the same messages.
- `strings.test.ts` checks the language pick and that each path speaks English with no profile and today's Russian
  with `Language: Russian`.

## makarasty-tools 1.19.56 — 2026-11-17

The person's "Да, пушь" from the phone or the inbox was refused by push-guard, and the chat asked again (2026-11-17).
- **Why**: the app shows a plugin's prompt framed ("The makarasty-tools plugin sent a message:\n…"), and the guard read
  the delivered answer from its first word. The tests built that prompt unframed, so they passed while every real
  phone or inbox yes was refused.
- **Now**: `tools/hooks/consent.ts` reads a delivered answer, framed or not, for every guard; push-guard reads it there.
  Question and answer travel as JSON strings, so a quote inside either no longer breaks the pair. `consent.test.ts`
  feeds the guard the prompt exactly as the app framed it on 2026-11-17, and the cases that must stay refused (a no,
  another plugin, a paste, a question quoted in the inbox wake).
- A yes to a push question also reads «пушим», «делай», «подтверждаю», «+», and an answer that itself says the push.
- git-guard's refusal says no answer releases it, so a chat no longer asks for a yes that would be refused again.

## makarasty-tools 1.19.55 — 2026-11-17

A tap in Telegram took minutes to reach the chat (owner, 2026-11-17: «Задержка слишком большая»).
- **Why**: the poll rode the inbox timer, which skips its tick while the last one runs, and one runs up to a minute (an
  explanation from the model, a push); with few chats on the new version, nobody polled for minutes.
- **Now**: its own 1 s timer in every chat; one chat leads with a long poll (getUpdates timeout 20), so a tap arrives
  within about a second, and renews its lease before each poll; another chat takes over 30 s after the leader is gone.
  Where the engine cannot hold a long request, short polls every 2 s; a request stuck past a minute is given up.
- A tap on a question already answered in the app answers "Уже отвечено в приложении" at once and collapses; any
  other tap "Принято, отправляю в чат". `telegram/log.json` keeps the last 100 updates: when the poll returned, how
  the poll ran, how long handling took.
- With no bot set up, the timer checks again only every 30 s.

## makarasty-tools 1.19.54 — 2026-11-17

- **git-guard refuses `git rm` on the whole tree** (`.` or `:/`, with or without `--cached`): it unstages or removes
  every session's files, and the commit after it deletes the tree from the branch. A fixture script whose `cd` failed
  did that in this repo today (undone before any push). Your own paths by name pass; a `wt*` worktree and a folder the
  same line makes with `git init` are free, as for `add -A`.

## makarasty-tools 1.19.53 — 2026-11-17

Questions reach the person only after an investigation, findings and brief items get a destination, claims about him
need a source. Each part was replayed or A/B tested [M76]; what did not help is not shipped.
- **ask-guard screen**: the screen is skipped only for an act the question's own ask or an option label proposes,
  matched at a word start ("коммит" in evidence, "force" in TWILIO_SIGNATURE_ENFORCE no longer count). Over 327 real
  questions: 139 of 205 that were the agent's to check skipped it before, 30 now.
- **Behaviour questions** ("Запрещать?", "Как сделать одинаково?") are refused until they carry `metadata.investigated`
  (callers, history, usage); the refusal says how to investigate. An option that puts off a check ("Сначала я смотрю
  логи") is refused. Schedule call, X-001, SM-14 and DT-1 all passed before and are stopped now.
- **routes.ts** (new): a main turn or subagent report that names a finding or a skipped item with no destination
  (fixed, asked, recorded, handed) is sent back once; a brief with 3+ items and no "Done when", or one that licenses a
  product question with no investigation, is refused (Agent and start_session; fleet agents exempt). A/B: three tools
  reviewed 0/3 without "Done when", 3/3 with it. `MAKARASTY_ROUTES=off` drops it.
- **Rule texts** (gates.ts): `asking` adds the investigation pass and the metadata the guard reads; `findings` gives
  every finding one destination and drops "ask before fixing" as the only move; `plans` sends an undone brief item
  back in the same turn; new `claims`: sent, deleted, decided only with his words and date or a check's output.
  Three missing spaces fixed. Fixture A/B: history in the question 3/6 vs 12/12, unchecked usage named 3/6 vs 10/12.
- **unfinished** checks waiting items that rest on outside state (Test-Path, ls-remote) and reads the findings files;
  fixture A/B 0/3 vs 3/3 on a deleted Desktop file.
- Not built: a write-time hook for "sent by the owner" claims (its regex was noise over 30 days of docs history).

## makarasty-tools 1.19.52 — 2026-11-17

The Telegram bot works both ways and stays quiet unless the person is needed (docs/TELEGRAM.md, 27 edge cases).
- **Read in the hook engine**: every chat's inbox timer polls Telegram through `$.http.fetch`; one poll per 15 s
  across all chats (3 s for 5 min after he writes), no process at idle. A claim file and `seen.json` keep two pollers,
  or a crash, from handling an update twice; 401/403 pause it 10 min; a day offline is told.
- **The look he picked (B3)**: the question first and bold, "project · kind · age" under it, a button per option and
  "❔ Подробнее", which writes the explanation only when tapped. A tap is acknowledged at once; the message then
  collapses to one grey line "question — answer" (answered on the computer, closed or past 12 h too). Russian, HTML,
  finishes silent.
- **He can write to the bot**: "идея …"/💡 saves to ideas.md, /ideas, /status, /help, all without the model; anything
  else goes to the inbox chat as one `[Telegram]` prompt and its answer comes back as a reply, or to a headless inbox
  turn (`inbox.mjs telegram`) when no inbox chat runs. A reply to a question answers it, or asks about it with "?".
  His taps and messages count as his word, read only from a prompt that starts with the Telegram head.
- **Nothing stale reaches the phone**: cards are never pushed (the phone cannot start one); a box he answered by
  writing in its chat, an archived or muted chat, an item over 12 h old is not pushed; a chat starting its own
  proposal closes its card.
- Strangers, groups and forwarded messages get nothing; the question, its short line, button labels, /status and every
  answer pass the secret redaction; `NOTIFY_TELEGRAM_API` works only for localhost.

## makarasty-tools 1.19.51 — 2026-11-17

- **notify setup takes a token already copied**: a person who made the bot first and copied its token before setup
  ran had it overwritten with a suggested name and the token ignored. Now a token on the clipboard at start is used
  at once, with no BotFather round.

## makarasty-tools 1.19.50, makarasty 1.18.15 — 2026-11-17

notify was never set up on this machine, so all 93 phone pushes from the inbox went nowhere. Now it is Telegram only,
it works both ways, and setting it up takes four taps.
- **Telegram only**: the Discord, ntfy and webhook channels and ntfy's priority headers are gone. A finish, needs-you
  and error line start with ✅, ⚠️ and ❌. A token with no chat bound at setup counts as not connected; the old
  "whoever wrote to the bot last" fallback is gone.
- **Setup with no typing**: `notify.mjs setup` opens BotFather, puts a free bot username on the clipboard, picks the
  token up from the clipboard when it is tapped, checks it, clears the clipboard, opens the new bot and binds the chat
  that presses Start with a one-time code. A chat runs it in the background; its output never holds the token.
- **Inbox answers from the phone**: an unanswered inbox question goes out as `notify.mjs ask` with a button per option
  (one-question asks and end-of-turn boxes), and a reply to the message gives a free answer. `notify.mjs poll` answers
  the item through `inbox.mjs answer`, marks the message with what was sent, refuses taps from anyone but the bound
  chat, and takes the buttons off a question answered on the computer. Any chat's inbox timer runs the poll, once per
  10 s across all chats, and only while an ask is open.
- fleet-collect, README and the inbox skill name Telegram instead of the old channel list.

## makarasty-tools 1.19.49 — 2026-11-17

From the delete audit of 11-17 [M75].
- **delete-guard reads interpreter code**: `python -c "shutil.rmtree('..')"`, `node -e "fs.rmSync('.git', {recursive:
  true})"`, `bun -e`, `deno eval`, `perl -e` (`rmtree`), `ruby -e` (`FileUtils.rm_rf`), a heredoc fed to one of them,
  `os.system`/`subprocess`/`execSync`/`spawnSync` command lines and PowerShell's `[IO.Directory]::Delete(p, $true)`:
  a literal path is checked like `rm`. 21 of 30 probe bypasses ran before, 0 now; over 145,023 real commands it
  refuses nothing the old guard let through.
- **Another repository is not deleted**: a recursive delete of a folder outside the project that is, or directly
  holds, a git repository (`rm -rf ../neighbour`) is refused, checked on disk.
- **snapshot** (new hook): before a line that may overwrite or delete what no guard reads (`> file`, `mv`, `cp`,
  `sed -i`, `Set-Content`, a script, interpreter code), the project's uncommitted files are saved as a commit on
  `refs/makarasty/snapshot` through a temporary index; nothing else moves, no lock is taken. One `git status`
  (40-90 ms) when nothing changed, about 150 ms for a save. Restore: `git log -g refs/makarasty/snapshot`, then
  `git show <hash>:<path> > <path>`. `MAKARASTY_SNAPSHOT=off` turns it off. Ignored files are not saved.
- **One question per delete in prune and cleanup**: the numbers the person picks are the consent; the second ask
  (the same choice again as an exact label, undoable and forever apart) is gone, and on a list of one a plain «Да»
  picks it. Before: 2-3 asks per batch (about 32 in 17 runs); now one. Options carry no command, which ask-guard
  refused (16 re-asks).

## makarasty-tools 1.19.48 — 2026-11-17

- **`grill`, our own**: rounds of questions on a plan until nothing is assumed, one `AskUserQuestion` per round,
  the recommended option first, facts looked up instead of asked, a written-back plan and one yes before any code.
  Replaces the third-party grilling skill (58 runs, the only one of its plugin in use); the operator disabled that
  plugin on 2026-11-17, freeing its ten other descriptions (about 2,400 characters) from every chat's skill list.
- **`explain` removed**: 0 runs since it shipped on 2026-10-02 against about 200 prompts with «простым языком»; the
  first rule of the operator's CLAUDE.md carries the same answer shape in every chat, and Claude Code had already
  dropped its description as the least used.

## makarasty 1.18.14 — 2026-11-17

- **`fleet-design` and `fleet-redesign` removed**, with `fleet-canvas`, its selftests, the
  `artboard-carries-provenance` eval and the canvas and redesign kinds (eight mission kinds now). 0 runs since
  2026-09-08 and no canvas ever asked for; redesigns were done in code. `fleet-design-eye`, critique and `kind: design`
  stay. Rows still naming the two kinds in docs/ONECHAT.md (149-151) and docs/MODELS.md (79) are left for the chat
  editing those files.

## makarasty-tools 1.19.47 — 2026-11-17

- **Plans keep their goal** (operator 11-17: agents lost focus and left plan items as a footnote, "not reviewed"): a new
  session line, `plans`, reaches every main session and every subagent: a plan opens with its goal; a brief to a
  subagent or session carries the goal, the full item list and a done-when covering every item; before the final
  report each item is done with its check or named open with why and its next step. `finish` walks the task's own
  items in its report. Test: `gates.test.ts` (present in SessionStart and SubagentStart, under 400 characters).

## makarasty 1.18.13 — 2026-11-17

- **Worker effort is medium or high only** (operator 11-12): `fleet.sh chips` refuses `low`, `xhigh` and `max`; a
  `want/` file from an older run is read `max`/`xhigh` as `high`, `low` as `medium` (pause, resume). Spend for
  speed reviews on Opus `high`. Test: `f-file-stranded-status`.
- **Docs tell the current rules**: a run's own due commit is made without asking (ONECHAT "Commits"); pace comes from
  the profile's `Fleet pace:` line, three questions only when it is missing (MODELS "Pace", fleet, fleet-plan, README).
- **Fleet plans keep their goal**: the end report walks every item of the request and the queue, done or open with its
  next step; coder and reviewer briefs carry the goal and a done-when for all their items (ONECHAT, fleet-plan).

## makarasty 1.18.12 — 2026-11-17

- **fleet-analyze: one-chat runs get their time and habit pass.** A run with no `chips/<session-id>` files printed 0 workers
  and zero time buckets, turns, re-reads and subagents. Now each slot id from the tasks is a worker, and each coordinator
  subagent joins the slot whose task window holds its first line; token and cost totals are unchanged. Multi-chat runs are
  unchanged. Test: one-chat fixture in `fleet-analyze-test`.

## makarasty-tools 1.19.46 — 2026-11-16

- **Asking**: a question the person's taste decides is asked too (A/B: a pure taste choice was decided alone 0/2,
  then asked 1/2) [M74].
- **craft kept on measurement** [M74]: with it a test came before the change 6/6 (0/6 without) and a test was seen
  failing 3/8 (0/8); outcomes on small tasks equal, +54% cost. Description cut to ~200 chars; one line says tests the
  person asked for are written in full under a minimal-code mode (beside the ponytail ruleset no test came first).

## makarasty-tools 1.19.45 — 2026-11-16

- **Questions to the person** (operator 11-16: questions asked without looking into it, options with no reason): the
  session text now says to look into a question first, take what a checked fact or plain logic settles (nothing worse
  for the person, nothing on the ask-first list) and name it in one line for review; ask only when outcomes really
  differ; plain words; each option says why it beats the others, on a checked fact, an unchecked one marked a guess.
- **inbox claims no push it did not make**: no notify channel is configured on this machine and 93 of 96 push records
  since 11-11 were failures. With no channel there is no attempt and no failure record, and `on`/`status` say phone
  pushes are off and how to turn them on; the hook asks at most every 10 min; a failed push reads as failed.
- **say**: triggers for "напиши коротко на английском, я скину это <человеку>"; a call script is about five questions,
  at most four spoken lines per point (the operator's 10-16 rewrites); offers `/makarasty:fleet-call` when facts must
  be dug from the project. **blindtest**: a static mode for PNG/JPG mockups. **update**, **tune**: manual-only.

## makarasty 1.18.11 — 2026-11-16

- fleet-plan routes a mission that prepares a call or meeting to `/makarasty:fleet-call`; fleet-call says when to use
  it.

## makarasty-tools 1.19.44 — 2026-11-16

- **cleanup: personal files are recoverable** (owner's pick 11-16). Owner-tier items (unless the rule is
  `regenerable`: build output, driver unpacks, where a trash frees no disk), loose files, `recover:true` rules and
  hand-found files (`machine.mjs trash <path>`) are renamed into `~/.claude/makarasty/trash/cleanup/<stamp>/` with a
  manifest line when on the trash's drive; on another drive the Recycle Bin is used only when the item was measured
  whole and holds no path of 260 characters or more (Windows deletes those for good without asking); else the item
  stays. A failed move never falls back to a delete. `machine.mjs restore <stamp|id|path>` puts items back, never over
  an existing file or through a junction. Trash older than 30 days is offered as one ordinary safe item. Paths are
  checked in their long, real form (`DOCUME~1`, `\\?\`, `\\localhost\C$`, a junction parent could reach Documents);
  `trash` refuses a folder holding `.git`. Two review rounds; the selftest covers each case.

## makarasty-tools 1.19.43 — 2026-11-16

From the tools audit of 11-16 (six agents, a red team judged the recommendations).
- **Guard bypasses closed**, each confirmed by feeding the command to the guard first: `npx rimraf .`, `trash .`
  passed the handler's prefilter though `check()` refused them; delete, git and kill guards now also read
  `mcp__terminal__run_in_terminal` (as Bash and as PowerShell, either refusal counts); a match-all delete after a
  `cd` (`cd build; rm -rf *`: a failed or empty cd wipes the project); a target that is only a variable plus a slash or
  glob (`rm -rf "$BUILD"/*`, `/$X`; `"${BUILD:?}"/*` passes); `find . ! -name x -delete` and `-name "*.*"` (a negated
  or match-all test narrows nothing); a plain `rm -f *` in the project root and `rm .git/index`-style core files.
- **`-h`/`--help` on any git subcommand passes**: `git stash -h` was refused.
- **`review --score`, `finish --score`** («оцени от 1 до 10», «работай, пока не будет 10/10»): a fresh agent writes
  5-8 checkable criteria from the request before judging, the file is frozen by hash, a new judge each round sees only
  the criteria, the diff and the command outputs; a PASS without evidence is a FAIL; stops at 10/10, on the same
  failures twice, on a regression, or after three rounds.

## makarasty 1.18.9 — 2026-11-16

- **fleet-plan no longer asks the pace questions every run**: speed, economy and isolation come from a `Fleet pace:`
  line in the person's profile, asked once when it is missing (or on `ask`) and kept; scale is counted by the plan and
  never asked. The line saying each commit to the main checkout is still asked is gone (the person's commit rule).

## makarasty-tools 1.19.42 — 2026-11-16

- **A plain push of a work branch no longer asks** (operator 11-16: «можешь спокойно сам пушить, бесит спрашивать»):
  `git push [-u] <remote> <branch>` runs without his word. Still asked: main/master (also as `X:main`), `HEAD` or no
  branch named, force (`-f`, `--force*`, `+ref`), delete (`:ref`, `--delete`), tags, `--mirror`, any other flag, an
  alias, `subtree push`, `send-pack`. `push-guard.test.ts` covers both lists.

## makarasty-tools 1.19.41 — 2026-11-13

The rest of the inbox review (operator's picks of 11-13). Each fix has a test that failed on 1.19.40.
- **After a crash mid-turn the inbox chat recovers in 30 min, not 3 h:** a turn that never ended left it silent (no
  wake) and its send open (his word still counted) for 3 h; now 30 min, in the hook and in the watchdog.
- **The wake names a chat by its app title** (`inbox.mjs names`), not by the brief a started chat opened with.
- **An answer kept but not sent never reaches a live dialog:** `answer` printed "NOT SENT" for a muted or archived
  chat while that chat's dialog took the answer anyway. skipped/ is written first and the dialog's waiter reads it.
- **The explanation and the app title no longer undo each other:** both writers re-read the item file and change only
  their own field.
- **A muted chat the inbox started gets no brief.**
- **Markers of long-gone items are swept** (announced/, skipped/, skipped-seen/, auto-seen/, said-used/, brief-sent/
  after 7 days; with the item when it goes).
- A dialog answered in its own chat no longer writes a delivered mark (the check was always true).
- **inbox SKILL.md is 29% smaller per inbox chat** (22.2 KB to 15.7 KB): handing work out, status, night, morning and
  opening a chat moved to `coordinate.md`, read when one of them is asked.

Not checked live: all of the above runs in tests only; a real crash, a real wake with app titles, the split skill in a
real night/morning run.

## makarasty-tools 1.19.40 — 2026-11-13

Review of the inbox's 13 versions (1.19.21..39): what holds, what layered wrong.
- **A plugin message typed as composer text answers nothing:** it closed every open question of that chat and dropped
  a waiting inbox answer as "you wrote in that chat". Only his own words do that now.
- **A chat `start` made gets one send without his word (its brief), not 30 minutes of them.**
- **A wake whose submit failed is tried again:** its items were marked announced before the submit, so they never woke
  the inbox chat again and the watchdog skipped them too.
- A busy chat no longer rescans its whole transcript every 15 s for a dead dialog's answer; two `list` runs at once no
  longer crash on a report switch the other one swept.
- inbox SKILL: the Status step no longer asks "следить?" in a multiSelect (C20 says never ask which chats to watch);
  a duplicated link rule and dated anecdotes removed.

Not checked live: the three hook fixes run only in tests (`tools/hooks/inbox-concept.test.ts`, each failed before).

## makarasty-tools 1.19.39 — 2026-11-13

- inbox: a question's source, the "Chat:" line, the "Open the chat" link and the finish reports name the chat by its title in the app, not by its first prompt. A chat started from another session opens with that session's brief, so two started chats both read "Background (from the session that…" and could not be told apart. `list` also writes the title into the item file, so the hook's tag check agrees with what it showed.

## makarasty-tools 1.19.38 — 2026-11-13

The inbox, reworked to the concept agreed with the operator on 11-13 (docs/COMPLAINTS.md C19-C21):
- **Every question names its chat:** an inbox dialog whose question does not start with "project · chat" is refused,
  with the exact text to use; the wake lines name the chat too.
- **Nothing goes into a chat that stopped waiting:** an answer is kept but not sent when he wrote in that chat after
  the question, the chat is archived or muted, or a box or found question is over 12 h old. `list` does not ask such
  questions; it says so in one line per chat, once. A live dialog and a card keep only the muted and archived rules.
- **The inbox never writes into a chat by itself:** a send from the inbox chat goes only in a turn he typed or after
  he answered one of its dialogs (a plugin message typed as composer text is not his word; kept on disk across a
  reload), never to a muted chat, by id or by name. Its own subagents and the brief of a chat `start` made pass.
  11-13: it messaged SkullDogsBot and two fleet chats by itself, ~787K tokens per turn there.
- **Mute is silence:** a muted chat files no question, box, card or report, gets no answer, is not scanned or woken
  for; mute closes its open items. Mute and follow go by app id, so a session cloned to another account is muted on
  its own; a clone never delivers the other copy's answer.
- **The inbox picks what it watches:** chats active in the last 30 min and the chats it started; not muted, archived,
  FINISHED or inbox chats, one per session. One line when the set grows; `followed` shows the watched chats one line
  each (project, link, what it does, whether it waits for him) and one count line. `report off` sticks. Never asked:
  his 11-13 words on a 13-chat multiSelect, «слишком много букв ... бесполезно».
- **A chat the inbox starts** is told to ask in dialogs and to end with one summary (done, found, next); its report
  shows that summary once.
- **No duplicates:** a dialog asked again replaces its open copy; a recap that adds nothing to the last message is
  not shown; typing in a chat closes its open boxes and found questions in the inbox.
- `inbox.mjs`: a long `list` was cut mid-way on Windows (exit before stdout drained), and one malformed item file
  hid every item after it; both fixed. A read-only `list` (another inbox is alive) says to ask and answer nothing.

Not checked live: a real send refusal in the inbox chat, the result shape of AskUserQuestion that `heard` reads, a
started chat's summary in a real run.

## makarasty-tools 1.19.37, makarasty 1.18.8 — 2026-11-13

All of the operator's complaints about how chats behave, 2026-06..11 (181 in transcripts plus 11-11..13), are one
library now: `docs/COMPLAINTS.md`, each row his words, the rule, the hook or text that holds it, and its test [M73].
What was only text became code:
- **push-guard (new):** `git push` (also in Monitor and the person's terminal, `subtree push`, `send-pack`, a push
  alias set in the same line) runs only on his own word in this turn: a typed sentence that tells a push (not a
  question, not negated, put off or conditional: «пушить не надо», «запушь завтра», «да, но сначала diff»), a
  typed yes right after an end-of-turn ask that offers a push, a yes to a push dialog, or the inbox plugin's own
  delivered answer. A brief, another session, a paste, an app reminder, a plugin message or a standing answer never
  counts; «стой, не пушь» typed mid-turn withdraws it. `MAKARASTY_PUSH_GUARD=off`. His answer of 11-12: «Да, хук».
- **verify-guard (new):** the end-of-turn box that says done, fixed or works after a code edit (Edit/Write, or
  `sed -i`, `sg -U`, `Set-Content` in a shell) with no test, build, script run, subagent, skill or browser check
  after it is refused once; a recap that says what is not checked passes, and so does a second call. The top
  complaint («ты уверен?», «перепроверь»: about 47 of 181). `MAKARASTY_VERIFY_GUARD=off`.
- **700K reminder follows his standing answer:** with a relaunch line in answers.md («Да, все чаты») it says
  relaunch now with a handoff, no question, instead of "do not hand off unasked". The last relaunch line wins; its
  verdict is the first word of its last quote.
- **said.jsonl holds only his words:** app `<system-reminder>` blocks (nested, unclosed, any case), pastes, IDE
  context, app commands and plugin prompts that arrive as composer text are dropped; they had been stored as his
  words, the consent a chat start reads. A start also needs his prompt to ask for one (a start verb such as
  запусти/создай/подготовь/перезапусти, or the chat's name).
- **git-guard:** `(git push | tail)` inside a subshell or group is the same hidden exit code as without it.

Not checked live: a real push asked and answered through the inbox, the verify refusal in a real turn, a 700K
relaunch from the new reminder.

## makarasty-tools 1.19.36 — 2026-11-13

- **A step in another chat is not a dialog:** while a dialog is open the person cannot click the link above it, a
  link cannot go inside it, and opening the chat for him does not help. ask-guard refuses an AskUserQuestion that
  sends him into another chat ("нажми карточку в чате «…»", "answer in the chat …"); the chat ends its turn with one
  line on what to do and that chat's link and account, and his "done" comes as the next message.
- **A 700K relaunch can start without a click:** `inbox.mjs start … --standing "<piece of the answers.md line>"
  --relaunch-of <old app id>` takes his standing answer for relaunches as consent, only for the same account and
  folder as the old chat, once per old chat (the app refuses `start_session` on an automated turn).

## makarasty-tools 1.19.35 — 2026-11-13

- **Old answers are not sent again:** 1.19.34 delivered every inbox answer to a dialog with no `delivered` mark as a
  dead dialog, and the code before it never marked the answers its dialogs took, so chats got yesterday's answers
  again. Now an answer goes out as a dead dialog only when it is under 24 h old, its question has a tool-use id,
  and the chat's whole transcript holds no result for that dialog; a found result marks it delivered, and any doubt
  (no transcript, a read error, a timeout) sends nothing. The 18 old answers already out were marked delivered by hand.

## makarasty-tools 1.19.34, makarasty 1.18.7 — 2026-11-13

- **An answer to a dialog that died still arrives:** an AskUserQuestion answered from the inbox after the asking
  chat restarted (or its plugin reloaded) waited forever, because only the dead dialog could take it. Now a chat
  delivers such an answer to itself as a prompt between turns; a dialog this process is still waiting on keeps its
  own path, and an answer given in the dialog is never sent again.
- **A local commit is not a question anywhere:** the commit skill commits on the default branch without asking
  (a push stays asked; a person who wants a branch says so); fleet-collect lands a one-chat run's end commit
  without a yes; ask-guard's refusal no longer names a commit as the person's decision. A profile line
  `Commit: ask` brings the questions back.

## makarasty-tools 1.19.33 — 2026-11-13

- **Every question is screened before it reaches the person:** ask-guard refuses an AskUserQuestion once unless
  it carries `metadata.screened` (one line: what the chat checked and why only the person can answer). The refusal
  sends the chat to check the project's CLAUDE.md and docs, what runs locally, the scripts and env it uses, earlier
  answers and the standing answers, itself or with a Haiku Explore agent; settled → it does the step; something not
  running that it cannot start → it asks the person to start it. A stake (push, merge, deploy, delete, money,
  sign-in) and the inbox chat's own relays skip the screen. On 95 real questions a screen would have settled 15%
  with no wrong call [M72]. `MAKARASTY_SCREEN=off` drops it.
- **A local commit of the chat's own files is not a question:** the session's working rules now say commit your own
  files when done; push, merge, release and delete stay asked. The inbox answers a commit question that still
  comes in with "commit your own files yourself" unless the person's profile says commits are asked.

## makarasty-tools 1.19.32 — 2026-11-13

- **No secret is asked for, and nothing the agent can run is handed to the person:** a fleet asked for a sandbox
  database password while a local proxy to that database was already up. ask-guard refuses an AskUserQuestion that
  asks for a password, token, secret, API key or an `*_PASS`/`*_TOKEN`/`*_SECRET`/`*_KEY` value, or asks the person to
  run something themselves; the refusal sends the agent to find the local way in (a proxy or tunnel, open ports,
  the env files and scripts the project uses) and do the step itself. The session's working rules carry one line of
  the same.

## makarasty-tools 1.19.31 — 2026-11-13

- **No commands inside a question:** a command cannot be copied out of the dialog. ask-guard refuses an
  AskUserQuestion whose question, option label or description holds a command line (a `&&`/`||` chain, `cd <path>`,
  or a known tool with a flag, path or script argument); the command goes in a code block right above the call, on
  Windows in a form Windows PowerShell 5.1 runs (`;` instead of `&&`, tagged powershell), and the question stays a
  short title. Same rule in the session's asking line and for items the inbox relays.

## makarasty-tools 1.19.30 — 2026-11-13

Every chat gets its answer: an extra question beats a lost one.
- **An answer is never lost mid-turn:** an inbox answer to a box written while the asking chat was in a turn was
  marked delivered and its prompt vanished. Now the chat delivers its own answers only between turns (turn state
  kept in `inbox/turns/<session>`, so a plugin reload mid-turn does not forget it), one per call, re-checked right
  before the submit; `delivered/<id>` is written only after a submit that did not throw, and a failed one is retried.
- **A re-ask after an answer is a new item:** a box asked again after its answer went out was suppressed as
  "queued", so the chat waited and the inbox was empty. Now only an answer still on its way holds a re-ask back.
- **`inbox.mjs scan`, run when a chat becomes the inbox:** reads the tail of every live chat's transcript on every
  account (one shared transcript tree) and files an item for each AskUserQuestion without a result or wrap_up ask
  without a later prompt that no item covers (questions over 24 h old skipped); answers to them are delivered as a
  prompt.

## makarasty-tools 1.19.29 — 2026-11-12

- **A question that sends the person elsewhere names the place:** ask-guard refuses an AskUserQuestion that points
  at a link, chat or window "above" without a link in the question itself; a relayed dialog shows only its own
  text, and the person could not find the chat. The session's asking line now says: name the chat (title and
  account) in the question, the link and the exact action right above it. The inbox adds the same for items it
  relays that point at yet another chat or app.
- **Live (11-12):** with a Claude window in front, a `start` the person asked for stayed queued and the inbox
  chat's timer retried it every minute; the same typed prompt a second time was refused.

## makarasty-tools 1.19.28 — 2026-11-12

- **Effort from the profile:** a line `Effort: <when medium, when high>` in profile.md overrides the plugin's effort
  defaults for spawned agents and sessions (the session text says so; README lists the key).
- **inbox SKILL:** point the person at another chat with its link; never open it in a split pane or a separate
  window unasked (a chat whose Browser pane must be on screen may get its own window and opens its pane itself).
- **Tests:** a commit question phrased as a continue ask ("Продолжаем: коммитим локально?") is never answered by
  the continue rule.

## makarasty-tools 1.19.27 — 2026-11-12

Phase 2 of the rebuild plan: the inbox starts chats on any account by itself, behind a gate and the person's words.
- **inbox `start` is gated, consented and journaled:** `--said "<his words>"` must match a prompt the person typed
  in the last 24 h (the hook keeps them in `inbox/said.jsonl`, 24 h, 200 entries; one typed prompt starts one chat;
  15+ characters and 3+ words); `--mode` only `default|plan|auto`; the profile's own bundled CLI makes the bootstrap
  turn [M71]; a journal per start (`inbox/starts/`) makes a retry continue instead of starting twice; a per-profile
  lock; the start waits (exit 4, queued) while any Claude window is in front or free memory is under 2 GiB, because
  the import raises that window then [M71]; the inbox chat's timer runs `start --drain` once a minute (one start per
  run, failed ones retried after 10 min, 3 attempts). `inbox.mjs status` shows queued starts and the ledger
  `coord/dispatch.jsonl`; `<config>/makarasty/dispatch.off` turns it all off. `--switches-window` is no longer needed.
- **Every finish of a reporting chat is a report:** a turn that ended with a plain reply (no wrap_up) wrote nothing,
  so a started tests session that hit a timeout went unreported while another session still ran. Now each such
  turn writes one; an error, a timeout or a last message that waits on the person wakes the inbox chat at once
  (at most once per chat per 10 min); a chat the inbox started is never folded away; turns the person typed in that
  chat write none.
- **inbox SKILL:** every finished child turn is reported at once (did, did not, what the person must do); a
  complaint about the coordinator becomes a rule in the tool; chat links before each ask; a project's task runs in
  that project's chat. README lists the profile lines the tools read and answers.md; PERF.md: check `claude auth
  status` before `claude -p` experiments.
- **Tests and fixtures carry no person's project or account names.**

## makarasty-tools 1.19.26 — 2026-11-12

Phase 1 of the rebuild plan (rebuild-plan.md in the coordinator's side-session notes).
- **inbox: continue questions answered from the standing rule:** an AskUserQuestion that only asks whether to keep
  going (short, the continue words, exactly one yes and one no option, not multi-select) is answered yes the moment
  it is filed, when profile.md or answers.md has a line `Continue questions … answered yes` or `Continue: yes`
  (negated lines do not count). Never when the question, header, an option, description or preview names a consent
  stem (commit, push, merge, deploy, release, delete, overwrite, ship, prod, send, pay, permission, new task and the
  Russian stems). The answer says it came from the rule, goes to `inbox/auto.jsonl`, and `inbox.mjs list` shows it
  once with «отмени <id>».
- **Standing answers in their own file:** `<config>/makarasty/answers.md` is injected as its own line (cap 4000), so
  the 2000-character profile cut no longer drops the newest answers; both files warn past 80% of their cap.
- **git-guard: the pipe exemption needs a real `pipefail` or `$PIPESTATUS`:** before, the word anywhere in the text
  (a comment, a commit message) let `git push | tail` through. Now `set … -o pipefail` / `shopt -so pipefail` must be
  a command before the pipe, or `$PIPESTATUS` must be expanded (double-quoted forms count).
- **inbox `start`: the flip-back target is read after the CLI turn,** not up to 180 s before it, so a chat the person
  switched to meanwhile is the one shown again. Live 11-12: the flip-back returned dev to its old chat in 2 s, but the
  dev window came to the front while a main window was in front (the gate in phase 2 handles that) [M71].
- **inbox SKILL:** finish reports say what the person can see now and where, and each item's status; commit asks of
  several chats go in one call, one question per chat.

## makarasty-tools 1.19.25 — 2026-11-12

- **inbox: `open` and `start` reach the operator's own window, never a fresh app:** a chat of `main` (no renamed app
  copy) went to the bare `claude://` handler, which has no `--user-data-dir`: it opened a separate signed-out app
  instance instead of his window. The link now goes to the exe of the window already running with that profile's
  `--user-data-dir` (read from the process list); with no such window, or a chat in no profile, the command refuses.
- **inbox: `start` needs `--switches-window`:** the resume import shows that account's window and switches it to the
  new chat (`setFocusedSession`); it replaced the chat the operator was dictating into. No import path in the app
  avoids it (the recovery import asks for a click, the index is read only at start) [M70], so `start` refuses unless
  the caller says that window is not in use. After the import `start` opens again the chat that window showed before
  (the highest `lastFocusedAt` of that profile), so the window flips to the new chat and straight back.

## makarasty-tools 1.19.24 — 2026-11-12

- **inbox: a new chat on another account with no click:** `inbox.mjs start <profile> <folder> <name> [--model m]
  [--effort e]` runs a one-word `claude -p` turn in the folder with a known session id and name, then hands
  `claude://resume?session=<id>` to that profile's app copy, which imports it as its own chat; the coordinator then
  sends the brief with `SendMessage` to that name and every turn from there runs on that account. Replaces "ask an idle
  chat there to offer a card, and the person clicks". `claude://code/new?q=&folder=` was tried first: it only fills
  the composer and waits for Send [M70]. Selftest in `inbox-selftest.mjs`.

## makarasty-tools 1.19.23 — 2026-11-12

- **inbox: a queue, not one question at a time:** the operator left with one question open and came back to that one
  only; items that came in meanwhile waited behind it (12 of the inbox chat's 38 dialogs that day had an item come in
  while open and still waiting when it closed) [M63]. A dialog of the inbox chat open 10 minutes when a new item
  comes in is closed by the plugin, its questions answered "[not answered yet ...]", and the inbox asks every open
  item anew: those first, then the new ones, oldest first, grouped by chat, up to 4 per call, each call opening with
  how many are open in how many chats and which call of how many it is. Under 10 minutes the dialog stays: the person
  may be reading it. Test in `tools/hooks/inbox.test.ts`.
- **inbox: standing answers are recorded, not guessed:** when the person says a question was answered before ("уже
  отвечал", "не переспрашивай"), the inbox appends `<topic>: <answer>` to `profile.md`, and later items on that topic
  are answered from it, named in the report with an undo ("отмени <id>"). No answer is guessed from past picks: of 61
  answers that day the only repeats were fleet-plan's two standing questions; fleet pace and commit answers changed
  from case to case [M63]. Never for a commit, push, merge, deploy, delete, money, someone else's data, new work or a
  choice between approaches. `tools/skills/inbox/SKILL.md`.

## makarasty-tools 1.19.22 — 2026-11-12

- **inbox: a long turn of the inbox chat no longer hides new questions:** its own dialog stayed open from 16:56 to
  17:55 UTC (one turn); three items came in meanwhile, one of them from another account (oxi-yapper, dev2), and none
  woke it, since no wake is sent mid-turn (1.19.15) and the watchdog stays quiet while the inbox chat is busy
  (1.19.14). The person answered the dialog and typed 9 s later, before the next 15 s tick, so he never saw them.
  The account played no part: the items were all in the one inbox folder. Now the inbox chat's turn end wakes it at
  once with what is still open (one wake at a time, so the tick cannot send it twice). Test in
  `tools/hooks/inbox-reports.test.ts` (it fails without the change).

## makarasty-tools 1.19.21 — 2026-11-12

Fixes from the review and red team of the day's work (two review rounds on the fixes).
- **ask-guard stops refusing real decisions.** A delete or remove in any form ("Удалю 4 папки… Продолжить?"),
  keep-or-discard ("Keep them?"), plan approval, a failure ("Tests failed: 3 of 40. Continue?"), a sign-in step, or a
  stake in an option's description, the header or the wrap_up recap now passes. Recap, header and descriptions are
  read for forward steps only (push, deploy, delete, prod, ...), so a status recap does not let a bare continue
  through. Cyrillic stems need a word start ("выпадающий", "сотрудник", "удалась" are not stakes).
- **guards.** PowerShell -Command after an unknown value option (`pwsh -SettingsFile s.json -Command "git stash"`)
  and bare `-e` (EncodedCommand) are read; `git add ./*`, `':/*'`, `'**'` are whole-tree; `export HUSKY=0;` or
  `$env:HUSKY=0;` before a hook-running git (also inside `bash -c`) is hooks-skipped. The delete grant is refused
  when a Claude shell has no session id.
- **inbox.** A hold chat files no box or card either; a `collecting` list untouched for 24 h no longer silences a
  chat. A card no longer hides that turn's prose question. Prose questions keep their subject ("Удалить
  config.json?") and are found before `**`, `»`, `)`. Unanswered items stay 7 days (answered ones go 24 h after the
  answer, an inbox answer only once delivered); an unseen finish report stays 7 days. A failed phone push is retried
  3 times, 5 min apart. `list` in another chat no longer takes the inbox over while the inbox chat is alive
  (`--take` does); tasks.json writes cannot collide.
- **hold.** "Carry to the next hold" works: `last` offers a released hold with not-done, partial or unseen items
  that was not carried yet (a `carried-to` marker survives the archive rename), skipping a live chat's hold while
  it still collects or fixes. `carry` writes the new-hold rules. The after-shot must differ from the before-shots;
  `judge: <agent> not-fixed` cannot be `done`.
- **cleanup.** A chat's own tool shell or the desktop app as an ancestor is "a Claude chat", never the operator's
  terminal; claude.exe is never a candidate; a crashed chat's record or reused pid no longer hides or keeps the
  wrong process; rows carry `created` / `pidCreated` and the skill re-scans before any kill.
- **selfreview** masks `scheme://user:pass@` passwords; developer.md says queued prompts are included.
  **blindtest** runs its Sonnet user at high effort.

## makarasty 1.18.6 — 2026-11-12

- **A hold survives a coordinator relaunch.** STATE.md records `hold: <dir>`; fleet-collect runs every `hold.mjs`
  call with `--dir` from it and spawns a fleet-design-eye judge per screen item before `done` (no look: `unseen`).
  A screen task owns `<hold dir>/img/NN-after.png` and saves it through its own `proof.mjs` receiver.
- **fleet-plan** reads profile.md itself (the session text is cut at 2000 characters) and replaces a `Fleet ...:`
  line instead of appending one; `cover` paths are quoted; the anecdote naming projects is gone.
- **operator-words.md** keeps the text the person typed when rejecting a tool call.

## makarasty-tools 1.19.20 — 2026-11-12

- **inbox: the coordinator's rules from 11-12 live in the skill.** A question already answered (here, in its chat,
  a profile standing answer, a decision for a set) is answered from that answer; a hold echo, a question to a chat's
  own reviewer or a recap ending in "?" is not the person's (`done`, one line, no answer). The asking chat's link
  goes right above each ask; a step only he can do names the exact action. A refused card start is proposed as a
  card here. Started sessions get model and effort by kind of work (this chat on the top model). "How long": a
  table chat | what is left | rough time, marked as an estimate. SKILL.md 12782 -> 13876 bytes.

## makarasty 1.18.5 — 2026-11-12

- **fleet-plan asks a standing question once:** Round 0b's two questions (another chat's code blocks the commit; a
  check that messages the operator if the chat dies) are the person's policy, not one run's. The darkkitty fleet
  asked them on 11-11 and he answered; the LifeLines fleet asked them again on 11-12 ("я уже отвечал на этот
  вопрос"). Now a question the profile answers (`Fleet foreign code: ...`, `Fleet crash watch: ...` in
  `profile.md`, which every session already gets) is not asked, its value is named in one line; a question asked
  says the answer is kept, and the answer is appended to `profile.md`. `commands/fleet-plan.md`.

## makarasty 1.18.4 — 2026-11-12

- **fleet-plan, fleet-collect: a hold list keeps its items through a run.** In five traced holds (151 items) 31-41%
  ended unfinished although every item had a task: tasks were narrower than his words, his screenshots never
  reached workers, and runs closed on a task count. fleet-plan now gives each task a `hold: NN` line, the verbatim
  quote and the `img/` paths, and does not start the run while `hold.mjs cover` lists an item with no task;
  fleet-collect ends such a run with the per-item table and one question for every unfinished number.

## makarasty-tools 1.19.19 — 2026-11-12

- **hold: closing table, done-means, look before done, repeats.** `table` prints his numbers with status and
  evidence (done rows as one line, `ask:` = every unfinished number, each goes into one fix/carry/leave question).
  `means NN` records what done means per item (`check` needs it on done/partial/unseen). A screen item is `done`
  only with `img/NN-after.<ext>` and `judge: <other agent>` in the evidence, else the new final status `unseen`.
  `scope NN n N` blocks `done` while n < N (breadth words: count first, ask on "N of N"). `add` marks a repeat
  (`back: <id>/NN`, same project and `where:` as an earlier done item). `cover <run dir>` backs fleet-plan.
  Selftest 101 checks; holds made before these rules (no `rules2` marker) keep the old check. Source of the numbers: the 5-session loss trace, 2026-11-12.

## makarasty-tools 1.19.18 — 2026-11-12

- **inbox: a started session's question is asked in the inbox:** 1.19.11 refused re-asking an AskUserQuestion of a
  session the inbox chat had started, assuming the app shows that dialog there; the operator did not see it, and
  answered it in its own chat unprompted. The app draws that dialog in the inbox chat only sometimes (seen once in
  the morning; at 12:38-12:39 not while the inbox chat was busy in a turn) [M63], so no rule may count on it: the
  inbox chat asks every item itself, ask, box and card alike, with the `inbox:<id>` flag, so its dialog closes when he
  answers in the asking chat and an answer here closes the asking chat's dialog; asking without the flag is still
  refused. Tests for a started session's ask, a box and a card in one dialog in `tools/hooks/inbox.test.ts`.
- **inbox: no box from a hold or from a "?" mid-reply:** a chat collecting complaints in hold mode files no box and
  no finish report until the codeword (one "«…counted» (?" became a box and woke the inbox per complaint). A
  question in prose counts only when the reply ends with it: a fleet coordinator's question to its own reviewer,
  followed by more text, was filed as a box for the operator.
- **inbox: several finishes of one chat read as such:** the Finished block says "N finishes of one chat" when it
  carries earlier recaps (two finishes of one chat were taken for a duplicate).

## makarasty-tools 1.19.17 — 2026-11-12

- **inbox: a box asked again is asked once:** in 46 items of 20 chats (2026-11-12) a chat asked its end-of-turn box
  again three times, the same decision in 80-100% the same words, and the person answered both copies. When a chat's
  new box shares 70% or more of its words with one it asked before: an earlier box still open is closed as
  superseded (its file stays, so the history does); one already answered from the inbox during this turn, whose
  answer is still queued for the chat, keeps the new box out of the inbox. Questions on other topics (50% at most
  that day, "run B" and "run C" exactly 50%) stay open; AskUserQuestion items and cards are untouched.
  `tools/hooks/inbox.ts`, tests in `tools/hooks/inbox-reports.test.ts`.

## makarasty-tools 1.19.16 — 2026-11-12

- **inbox: follow and mute a chat:** the coordinator takes in a chat the person names ("там запущен чат, хочу от него
  уведомления") or one it noticed: `inbox.mjs follow <app id | session id | piece of the title | project>` switches
  its finish reports on, on any account; `mute` switches them off (its questions still come); `followed` lists the
  followed chats, then those busy in the last 30 min that are not. A name several chats match lists them (15 newest)
  and switches nothing; a project with one chat active in the last 3 h picks it. On "что с задачами" the inbox offers
  the busy unfollowed chats in one multi-select question. Tests in `inbox-selftest.mjs`.

## makarasty-tools 1.19.15 — 2026-11-12

- **inbox: no wake for questions already answered:** the inbox chat was woken with "3 new items" after all three had
  been answered, and `list` said "nothing pending": the wake prompt was queued during its turn and entered after it,
  built from what was open before. The hook now sends no wake while the inbox chat's turn runs and builds it after
  the turn from what is still open. Test in `tools/hooks/inbox-reports.test.ts`.
- **inbox watchdog: no false alarm on an older plugin copy:** it fired three times while the inbox chat was busy
  ("its last tick never": that chat runs a copy from before the `turn` file). An item now also counts as being
  handled when the inbox chat's own transcript changed after it came in. Test in `inbox-selftest.mjs`.

## makarasty-tools 1.19.14 — 2026-11-12

- **inbox: finish reports:** a chat switched on for it leaves a report in the inbox when it ends a working turn
  (wrap_up called, or the turn died on an error): its recap and the final message cut to 2000 chars, a secret in it
  replaced by "open the chat". Switched on: every session the inbox chat starts (the plugin does it), a chat the
  coordinator `track`s by app id, and any chat by `/makarasty-tools:inbox report` (operator's choice, 2026-11-12:
  reports only from the coordinator's chats and the ones he switches on). A turn that left a question writes its item
  and no report; a `/loop` tick writes none. Reports never wake the inbox chat one by one: they go with the next item
  wake, with a prompt the person types there, or as one batch at 5 min quiet or 15 min from the first [M63]. `inbox.mjs
  list` shows them under "Finished" once, `reports` for 3 days, then they are swept. No phone message, no model call.
  `tools/hooks/inbox.ts`, `tools/skills/inbox/{core.mjs,inbox.mjs,SKILL.md}`; tests `tools/hooks/inbox-reports.test.ts`
  and `inbox-selftest.mjs`.
- **inbox watchdog: no false alarm in a long turn:** it exited with "the wake is broken" when an item waited 63 s
  while the inbox chat was inside a long turn, where no chat can be woken. The inbox chat now marks its turns busy and
  idle (`inbox/turn`) and its timer's last tick (`inbox/beat`); the watchdog waits while it is busy (up to 2 h) and
  names the last tick when it does call the wake broken.

## makarasty-tools 1.19.13 — 2026-11-12

- **culprit before rollback:** new errors after a tool update are no longer silenced by a rollback or a pin. The
  session finds the culprit first: wrong code (fix it), a gap in another checker (report it), or a bug in the new
  version (cite its issue or changelog, then pin with a comment linking it). Operator's rule, 2026-11-12, after a
  type checker update reported two new errors another checker did not. `habits` in `tools/hooks/gates.ts`, and the
  `update` skill's picks.

## makarasty-tools 1.19.12 — 2026-11-12

- **a step only the person can do is asked, not written:** restart an app and look, sign in, click in another app,
  check something by eye now goes in AskUserQuestion (or the end-of-turn ask) with the outcomes as options, never
  only in prose, where people skip it (operator, 2026-11-12). `asking` in `tools/hooks/gates.ts`; the inbox skill
  asks such a step the same way, from an item or its own report. The inbox still never re-asks a question of a
  session it started (1.19.11).

## makarasty-tools 1.19.11 — 2026-11-12

- **inbox: no second copy of a started session's question:** the inbox chat re-asked, reworded, AskUserQuestion
  items from sessions it had started itself (Vize, prompt-health, Value); the app already shows those sessions'
  dialogs in the inbox chat, so the person saw each question twice. `tools/hooks/inbox.ts` now refuses an inbox-chat
  dialog that names such an item in its flag, or whose words overlap it by half or more, with or without the
  flag, and says to answer it in its own dialog above. Which sessions it started comes from the app's own record
  (`spawnedFrom`), through the new `inbox.mjs children <app id>`. Test in `tools/hooks/inbox.test.ts`.

## makarasty-tools 1.19.10 — 2026-11-12

- **inbox: one question, one answer:** the inbox chat re-asked a chat's open AskUserQuestion in its own dialog
  without `metadata.source "inbox:<id>"`, so its dialog did not close when the person answered in the asking chat,
  and they answered the same question twice (item `f37427f1~toolu_01S3Tj1aZ3HdUmHSudiqDzxf`: filed 11:37:49Z, the
  inbox dialog opened 11:38:15Z, answered in the chat 11:38:22Z, answered again in the inbox 11:38:44Z). The hook
  (`tools/hooks/inbox.ts`) now refuses an inbox-chat AskUserQuestion without the flag while items from other chats
  are open, and names their ids; test in `tools/hooks/inbox.test.ts`.

## makarasty 1.18.3, makarasty-tools 1.19.9 — 2026-11-12

- **commits are asked:** a session asks one yes/no, with the files listed, before a commit too, not only before a
  push (operator's rule, 2026-11-12). `habits` in `tools/hooks/gates.ts` puts the commit first in its ask-first list;
  ask-guard's refusal text names a commit as the person's decision ("commit" was already a stake word, so a commit
  question is never refused as a "continue?"). Fleet: the pace answer sets when a commit is due, and every commit to
  the main checkout is still asked at its time, without holding the run (`docs/ONECHAT.md` "Commits",
  `commands/fleet-collect.md` landing, `commands/fleet-plan.md` Round 0). An explicit `/commit`, `/ship` or
  `/finish` request is the consent and is unchanged; worktree branch commits (opt-in) are unchanged.

## makarasty-tools 1.19.8 — 2026-11-12

- **cleanup:** `residents.mjs` finds long-running dev processes that a live parent hides from the orphan census:
  `tsc --watch`, `tsc --lsp`, vite and other dev servers, headless automation browsers, `heavy.mjs` wrappers. It
  names the owner chat by the parent chain and sorts CANDIDATE (owner chat ended or idle 120 min, no CPU in a 3 s
  sample, no connection on its port, 10 min old), ASK (a terminal's or an unknown owner) and KEEP. Read only, 6 s:
  `node tools/skills/cleanup/residents.mjs`, `--selftest`. The full `scan` lists CANDIDATE and ASK as
  `idle-residents` items with method none, so `apply` cannot end them; ending is the operator's yes, then
  `taskkill /PID` per pid. Numbers and what is not measured: [M69].

## makarasty-tools 1.19.7 — 2026-11-12

- **session rules:** the session-start text now carries the standing rules a person who runs many chats gives every
  session, so a new install gets them without a personal CLAUDE.md. `habits` (tools/hooks/gates.ts): say what you did
  not check; report what happened, why, what you did, what the person must do; "urgent" means the core change and one
  check, then the list of what was skipped; do without asking (scoped checks, the dev server after checking its port,
  fixing your own breakage) and ask first (push, merge, release, delete, sending off the machine, stopping the
  person's process, a real choice); edit and commit only your own files when chats share a checkout; an OOM means a
  narrower check, never a bigger heap or a dropped worker cap. `asking`: several questions in one AskUserQuestion,
  recommended first; a turn that ends waiting on the person ends with a message that stands alone. About 1 KB more per
  session start; no new measurement, so no new `[Mnn]`.
- **hold:** with no argument the codeword comes from the person's profile when it names one.
- budget-guard header no longer names one machine's RAM size.

## makarasty 1.18.2, makarasty-tools 1.19.6 — 2026-11-12

- **models:** every Sonnet spawn now runs at effort `high`, not `medium` (operator's default, 2026-11-12). The coder was
  already `high` [M51]; the rest moved: `fleet-lead` and `fleet-profiler` frontmatter, the finder or reader spawns in
  hold, review, redteam, handoff and ship, the lead line in `docs/ONECHAT.md`, and the session-start economy rule in
  `tools/hooks/gates.ts` (it now says every Sonnet spawn, coder or finder, never medium). Haiku stays at `medium`.
  Cost: more tokens per Sonnet finder call; no new measurement, so no new `[Mnn]`.

## makarasty-tools 1.19.5 — 2026-11-12

- **inbox:** the wake timer restarts when the plugin reloads (session.start, through router.ts) and at every turn
  end. Found live by the watchdog: after `claude plugin update` the inbox chat sat 67 s on a new item unwoken,
  because the reload dropped the timer and only a typed prompt started it again.

## makarasty-tools 1.19.4 — 2026-11-12

- **inbox:** `watchdog`, a background task the inbox chat keeps in its task list: silent while the wake works, it
  exits (and wakes the chat) when an item waits a minute unannounced or another chat became the inbox. The person
  sees the inbox alive instead of trusting it.

## makarasty-tools 1.19.3 — 2026-11-12

- **inbox:** `status` also says when an item last came in, when the inbox chat was last woken and when an answer
  last went out; `test` writes a check item from a pretend chat so the person sees the inbox chat wake by itself
  (measured live: woke after 8 s).

## makarasty-tools 1.19.2 — 2026-11-12

- **inbox:** the marker for an item answered in its own chat is English, `[answered in its own chat]`, in the hook,
  its test and the skill; this release also carries the prose-question capture and the inbox self-wake listed
  under 1.19.1, which landed after that version was installed.

## makarasty 1.18.1, makarasty-tools 1.19.1 — 2026-11-12

The rest of the author's own facts out of shipped text [M67].

- **inbox:** its explain prompt, rendered list, phone line and the answer it hands back are English; the plain
  explanation is written in the language the person writes in. Card buttons are in the person's language; the
  answers written back are "Started from the inbox" / "Declined".
- **inbox:** a reply that ends with a question asked only in prose becomes an inbox item at turn end
  (turn.complete; not for subagents, the inbox chat, or a turn that already asked formally).
- **proof:** `report --lang en` writes the page's fixed words in English (Russian stays the default).
- **hold:** with no codeword, `абрикос` for a person who writes Russian, `apricot` otherwise.
- **selfreview:** the self-tooling share reads the person's own repos from
  `<config>/makarasty/selfreview/self-projects.txt` (none: 0); a message typed while the assistant works
  (a `queued_command` attachment) now counts as a prompt.
- **fleet-init, PROTOCOL:** the 32 GB worker count is cited as [M68]; the sample FLEET.md is marked as one
  project's example.

## makarasty 1.18.0, makarasty-tools 1.19.0 — 2026-11-12

The operator's complaints of 11-11..12 as rules, each in the one place that owns it [M67].

- **How a question is asked, once for every chat.** makarasty-tools' session text gains one line: a question
  stands alone (what happened, why, what each option does), a list the person answers point by point is
  numbered, work already asked is finished without "continue?", a step only the person can do is one click or one
  command with its link, and a delete-or-keep question says what the thing is, what made it, its size, what breaks
  without it, and a recommendation. Off with `MAKARASTY_ECONOMY=off`, like the rest of that text.
- **ask-guard** (new hook): refuses an `AskUserQuestion` question or a `wrap_up` ask that only asks whether to go
  on, and names the question to drop from a mixed dialog. By shape, not keywords: the question sentence is a
  go-on verb plus filler ("the rest", "до конца"), every option a bare yes or not-now, and no stake around it
  (money, prod, push, delete, fix, relaunch, a new chat). A red team's 16 real decisions worded as "continue?"
  all pass. A narrow net: 0 refusals over 618 asks of 30 days, so the session line does the work.
  `MAKARASTY_ASK_GUARD=off` drops it.
- **profile.md:** a person's own facts (language, machine, channels, standing answers) go in
  `~/.claude/makarasty/profile.md`; the session hook hands it to every session when it exists (capped at 2,000
  characters). Shipped text no longer carries the author's: project names in inbox, "32 GB box" in budget-guard,
  `~/.claude/MACHINE.md` in redteam and the cleanup deep scan, "Reports are in Russian" in proof, "`LiveProjects`
  trusted" in fleet-init.
- **forge:** one mechanism for every case, a special case only once it repeats; owner facts go to the profile.
- **cleanup:** each pick also says what made it and the recommendation; the deep scan's scouts report "made by".
- **selfreview `developer`** (`developer.md`): a reusable analysis of any developer's history (theirs, or a copy
  via `CLAUDE_CONFIG_DIR`): `selfreview.mjs --prompts <dir>` writes the window's typed prompts per project (clones
  merged, secrets masked) with counts; Sonnet readers return totals and samples; an Opus judge keeps findings seen
  in two or more chats and sorts each into covered, failing (file and line), missing (mechanism), or a profile
  line; numbered report, then the chosen plugin changes by forge. The profile draft is written only line by line
  with the person's approval.
- **fleet-plan:** whether to go on with the run the operator launched is never asked.
- **inbox:** the inbox chat is woken by its own timer once per new item from another chat (English prompt), so
  questions reach it without being asked.

## makarasty 1.17.1 — 2026-11-12

- **A relaunched coordinator gets the operator's own words.** A blind test at three real relaunch points [M64]:
  the brief alone lost his wishes and bans; the brief plus `<run>/operator-words.md` (every operator message and
  AskUserQuestion answer from every coordinator's transcript, verbatim, written by `fleet.sh relaunch`, no model
  summary) scored 55-56 of 60 against 57-60 for the full context, 43-44 for the brief alone and 41-42 for
  compaction, with no confident errors. The chip prompt reads STATE.md AND operator-words.md; STATE.md gains
  "standing wishes and bans", "options he rejected", "decisions and why". Compaction in place stays the fallback
  [M60, M66].
- **The hand-back cap works.** The gate read a subagent's reply from its last assistant text, which is empty when
  the agent ends with SubagentHandback, so no reply was ever capped (0 of 17 in a probe run). It now reads the last
  handback message (also from the tail of transcripts over 4 MiB) at any depth, and asks for a shorter handback.
- **Reviewers write their verdict file on a pass too.** "Read-only" in fleet-reviewer made 3 of 7 depth-2
  reviewers with no defects refuse to write `reports/<id>.review.md`; the file is now its one allowed write.
  fleet-lead passes REVIEW_PROMPT verbatim, renames the round-1 review, and escalates when no verdict file appears.
- **fleet-analyze, one-chat runs:** the coordinator's subagents (any depth) are listed as workers by agent type and
  model; a coordinator is a session that ran `resume <run> --take-over` itself, and records repeated by forks count
  once.
- Slot-lead slowness traced [M65]: the probe's own pause, host load (Bash 5× slower in run B) and an Opus fix
  round; the lead layer itself was not slower. Slot leads stay opt-in.
- Selftest part g1's watch tests wait for the expected line instead of fixed sleeps (they failed about 1 run in 4
  under load).

## makarasty 1.17.0, makarasty-tools 1.18.0 — 2026-11-11

A polish pass over both plugins: an inventory of every tool against 30 days of transcripts (346 guard blocks,
usage per tool, trigger misses), a review per area (Opus) and three red teams (Windows shells, two chats at once,
edge inputs and cost), each finding reproduced before it was fixed. The README is rewritten for a new reader.

Guards (makarasty-tools):
- **False blocks gone.** kill-guard no longer reads `$(..)` or a backtick inside single quotes or a PowerShell
  here-string as a command (`git commit -m 'never \`pkill node\`'` was refused, and blocked a notes write);
  in PowerShell a backtick is an escape. git-guard's pipe check cuts PowerShell here-strings like heredocs, so an
  apostrophe in a commit message no longer un-pairs the quotes (a double-quoted `@"..."@` still runs `$(..)` and
  is still read). `git add -A --pathspec-from-file=<f>` is scoped and runs.
- **Wrappers read through.** Git Bash's `cmd //c`, `cmd /k` and a bare `powershell <command>` (and `-Com`) are
  unwrapped by git, delete, kill and budget guards, as `bash -c` already was.
- **Gaps closed.** `git add *`, `":(top)"`, a pathspec of excludes only (`git add -A ':!x'`), `git commit -m x .` /
  `-- .` / `:/` are whole-tree sweeps; `HUSKY=0`
  skips hooks like `--no-verify`; `Stop-Process -ProcessName`, `kill $(ps -C node ..)` kill by name; `pnpm`/`yarn`/
  `bun <bin>`, `npm x` and `npx -y vitest@latest` are heavy runs. secret-guard matches test folders below the
  project root only (a project under `C:/Users/dev/specs/` got the relaxed test rules everywhere).
- **The heredoc scan is linear.** 160 KB of `a<<b` openers took 17 s, past the hook budget, so the guard was
  skipped; now about 17 ms. budget-guard's header gives the measured listing cost (about 510 ms median, not 300).
  A loop that waits on the live run's PID and then starts the check is still refused: a bounded wait ends and
  starts the second run anyway.

Per-turn hooks:
- **An unarmed chat starts no node.** gates.ts took any notify marker on the machine as "armed", so while one chat
  waited for a phone message every other chat started `node notify.mjs` on each prompt, Stop and resume
  (250-1100 ms each). It now checks the chat's own marker.
- **The handoff reminder** recognises "хэндофф", "хендоф", "хэнд-офф" and "hand off" as the ask itself. The economy
  and after-compact texts say "the Grep tool", as the reads line does. The reads line names only the read tools the
  agent has. With no home folder variable nothing is written under the drive root.

notify, hold, proof, tune, unfinished, cleanup, prune, scrub (makarasty-tools):
- **Git Bash path conversion undone for text.** An argument that starts with `/` arrives as
  `C:/Program Files/Git/...`, quoted or not: a hold reason or evidence, `--where`, a notify label and a proof
  selector or block text were stored mangled. `tools/skills/lib/msys.mjs` undoes it (only under Git Bash, only
  that prefix); hold's SKILL.md puts free text in single quotes, since double quotes ran backticks and lost `$5`.
- **notify** reads only the last 8 MB of a transcript (a 587 MB one hit ERR_STRING_TOO_LONG, so a Stop another
  hook blocked went out as finished), and claims an undelivered message by a rename before resending it: two chats
  reopened at once sent every unsent message twice in 8 of 8 runs, now 0 of 8.
- **hold**: the index is written by temp file and rename; an empty item file left by a killed `add` no longer fails
  `check` forever; a title cut keeps whole emoji; `last` skips another live chat's hold; a paste naming thousands of
  image paths takes 0.4 s instead of 81 s. `last` also skips an open chat idle for hours.
- **proof** writes blocks.jsonl by temp file and rename and skips a torn line instead of failing every later call.
- **tune**'s lock holds pid, start and a time limit, so a dead scan's lock or a reused pid no longer blocks it.
- **unfinished**: the secret mask was quadratic (1 MB never returned, a 100 MB transcript took 88 s); it is anchored.
- **cleanup** never offers a folder holding a git checkout from its temp, scratch, downloads and videos rules (a
  worktree with uncommitted work in Temp, untouched three days, was offered as a safe delete); ids carry a hash of the path, so "Setup (1).exe" and "setup-1.exe" differ;
  the scratch rule covers the current `%TEMP%\claude\<hex>\<session>` layout with the live-session hold.
- **prune**: `restore` really detaches a tree whose branch name was taken meanwhile; a worktree holding git-ignored
  files other than build output (`.env`) is asked about with the files named, not trashed as clean; a live
  run's lock is not stolen after 10 minutes, and two runs taking over one dead lock cannot both win (tune too).
- **scrub** leaves `/rewind` checkpoints (`file-history`) alone, since masking them writes asterisks into your
  files on a rewind, skips installed skill docs, and with `--root` reads only that folder. Its secret patterns are
  linear: a 120 KB line of `a-` took 22 s, 400k-char runs of `sk-`, `eyJ` or `BEGIN` timed out; now 4-20 ms.
- **confirm** refuses an empty session id and reads only the last 16 MB of the transcript (a 629 MB one could
  never grant a delete). cleanup's `admin <id>` rejects an unknown id before its two-minute scan.
- **inbox**: coordinator verbs — pick the account for a project's task (live chats first, then most chats, else
  ask), list chats of every app profile, keep a list of handed-out work, night pause and morning resume by message
  (M63).
- **commit**: a file another chat also edited is committed only when every hunk is this chat's; git runs with
  `core.quotepath=false` so Cyrillic names print as themselves.

Fleet (makarasty):
- **`fleet-gate.mjs prove` records no false proof.** A `before` the shell could not start (exit 126 or 127) was
  taken as a failing reproduction; `check` now refuses it, and a `/usr/bin/...` that Git Bash turned into
  `C:/Program Files/Git/usr/bin/...` is recorded as typed.
- **The fleet gate hooks** treat a fleet record as live only while its run exists, is not FINISHED and the record,
  the run folder or its claimed/done queue changed in the last two days (50 of 61 records here pointed at gone
  runs, and each spawned a node per tool call); the
  SubagentStop reply check works on transcripts over 4 MiB. The coder and reviewer agents say the 3-line reply a
  dispatched worker owes.
- fleet-init: step 0 asks the operator to trust the project's parent and Claude's temp root once, so new run folders
  open without the trust dialog.

## makarasty-tools 1.17.3 — 2026-11-11

- **Inbox for every chat (`/makarasty-tools:inbox`), off until `inbox on`.** Every chat with makarasty-tools writes
  what it waits on to `~/.claude/makarasty/inbox/`: each AskUserQuestion, each end-of-turn box with a question, each
  own_initiative session card. The dialog still shows in the chat; whichever answers first wins, and an inbox answer
  goes back as the dialog's own result (the open dialog is closed). Box and card answers go back as a prompt the
  chat's own timer submits when it is idle. After 2 minutes unanswered the asking chat adds a plain explanation
  (a small model over its last messages) and sends one phone message through notify. The inbox chat lists
  everything explained, asks once, starts a chosen card itself. Hook `tools/hooks/inbox.ts`, script and pure core
  `tools/skills/inbox/`, tests `tools/hooks/inbox.test.ts` and `inbox-selftest.mjs`. Need and probes: M63.
  The inbox chat's own dialog closes by itself once every item in it was answered in its own chat. Known limit: a
  box whose yes starts a session cannot be answered from the inbox (the app takes a plugin prompt as an automated
  event); its chat needs the click. Each item carries a one-click link to its chat (`CLAUDE_CODE_HOST_SESSION_ID`); a
  chat under another account (another app profile) opens with `inbox.mjs open <id>`, which hands the quoted link to
  that profile's own app copy; the plain `claude://` link opens the default app, not that window.

## makarasty 1.16.0 — 2026-11-11

- **Slot leads, opt-in probe.** New agent `makarasty:fleet-lead` (Sonnet, medium; tools Agent, Bash, TaskStop):
  one per repo slot, it runs dispatch, a foreground coder, `coded`, a foreground reviewer, one fix round and
  `finish`, and returns one line (`DRAINED`, `RETIRED`, `WAITING`, `STOPPED` or `ESCALATE`). Every judgement
  escalates to the coordinator. On only with `leads: on` on the `pace:` line (`docs/ONECHAT.md`, "Opt-in: slot
  leads"); default off. Aim: the coordinator grows by a spawn and a line per task instead of 13.5-20K (M58).
  Probe results: `docs/MEASUREMENTS.md` M61.

## makarasty 1.15.0, makarasty-tools 1.16.0 — 2026-11-11

Built from transcript evidence (M57-M59), then a review, a red team replaying hold dictation and two more
review rounds.
- **hold keeps every word and every item.** One folder per session, one file per item with the operator's text
  verbatim (written with the Write tool and `hold.mjs add --from`, so a `HOLD` line, `$(...)`, quotes or a
  `/route` in a paste reach the file unchanged), screenshots copied out of Temp at once, and an ack line that
  shows what was stored: the heard word first, `?` on an uncertain one, `(+ to NN)` / `(= NN?)` instead of a
  silent merge. Nothing is asked while collecting; at the codeword one question round settles the `?` words and
  merges, unless the operator says to go at once. Each item ends `done | partial | not-done | merged | dropped`
  with evidence, and `hold.mjs check` refuses the report while any item is open. `carry` moves unfinished items
  into the next hold; a second hold in one session starts a fresh list. Evidence: 19 lists and ~12 sessions —
  acks the operator could not check, mis-heard words guessed, 3 of 19 lists with statuses, the same complaints
  three days running.
- **Reversible questions no longer stop the run.** An open AskUserQuestion blocks the coordinator turn (M59:
  p50 176 s, p90 1142 s, 15 relaunch asks ~4 h). A choice whose effects stay in tasks tagged `depends-on-ask`
  is filed with `fleet.sh ask-operator`, notified, and defaults to its recommendation after `ask_default_min` 10;
  a late answer lists the tasks built on the default. Deletes, outside actions, stopping processes, another
  chat's code, scale, pace, mission meaning and mockup choices are still asked.
- **Relaunch at DRAINED is a card, not a question:** nothing is in flight, so the click is the consent.
- **status.txt** on every watch tick (done/total, in flight, ETA, PAUSED or waiting-for-card since), and
  `eta:` in `fleet.sh status`. An optional pick-up check (a scheduled task every 15 min, consent at plan time,
  removed at the end) messages the operator when the coordinator has died or the card waits over an hour.
- **Disk:** `disk_floor_gb` 20 / `disk_clear_gb` 30 over the run, temp and home volumes; `next` holds new work
  below it and names the volume; workers list the scratch folders they make, and only those are offered for
  deletion, with the operator's yes.
- **Mockup rounds** keep the operator's words in `reports/<subject>.req.md` (`fleet.sh req-add`, must/nice,
  supersedes); a separate reviewer grades every variant against them; at most 3 variants.
- **Foreign code blocking the end commit:** a policy set at plan time (`foreign=wait|fix|leave`); `fix` only
  touches committed foreign code, never another chat's uncommitted file.
- The separate-chat machinery moved from fleet-plan and fleet-wait into `docs/CHATS.md`, out of what a one-chat
  coordinator loads.

## makarasty 1.14.0, makarasty-tools 1.15.5 — 2026-11-11

From a review, a four-angle red team and a design consult over 1.12-1.13, plus probes [M57].
- **The drain survives what goes wrong around it.** It arms by its own marker (`.draining` written before
  `.ctx-warned`), so a crash between the two, or a resumed coordinator with a new session id, re-arms it instead
  of skipping to the 800K ask. An operator "no" is `fleet.sh undrain <run>`; the drain comes back at the next
  step. `drain_cap_min` 60 (task p90 48 and 59 min [M57]): after it, with claims still open, the watch prints
  `DRAIN TIMED OUT` once and the operator is asked anyway; paused time does not count. A lost DRAINED line is
  repeated in every exit-13 answer.
- **A draining run can still finish.** `next` gives 13 only when it would hand a task out: an empty queue, or a
  last task another worker already holds, keeps its own answer, so slots write `.done` and the run lands. When
  the drain finds nothing in flight and nothing left, the watch says to land the run, not to relaunch. `dispatch`
  takes the same decision from `next`. A holder in its pane idle window is told to finish its claim; the wait
  loop also ends on `.retiring`.
- **One seat, one coordinator.** `resume --take-over` without coordinator-pending refuses (`SEAT TAKEN`) unless
  this session already holds the seat, and points a restarted coordinator to fleet-resume. The fresh coordinator
  detaches itself after the take-over; worker cards get the same one-minute recheck as the coordinator card;
  fleet-resume dismisses leftover cards. ONECHAT.md and RELAUNCH.md no longer tell a one-chat coordinator to ask
  at the first mark and stop its agents. The mark line drops the claim that reviews fall out of context (M49).
- **fleet-analyze reads every coordinator of a relaunched run** (found by the `--take-over` they ran, across
  worktree project dirs) and streams transcripts over 64 MB; hold-polish went from $21.9 to $254 [M57].
- **cleanup's `path-shadows` follows PATH order:** an empty file is listed only when no earlier PATH folder has
  the program; quoted PATH entries are read.

## makarasty 1.13.1, makarasty-tools 1.15.4 — 2026-11-11

- **A chat started from a clicked card detaches too.** Probed [M56]: the operator clicked an `own_initiative`
  card, the parent was woken on its turn end, and `detach_session` accepted it. The relaunch and handoff texts no
  longer name "placed from a card" as a reason detach is refused; only a shared worktree is.

## makarasty 1.13.0, makarasty-tools 1.15.3 — 2026-11-11

- **A relaunched coordinator no longer wakes the old one.** A session started with `start_session` stays linked:
  each turn it ends wakes the chat that started it. In run `2026-11-10-hold-polish` the 700K old coordinator relayed
  10 such wakes for 7.96M cache-read tokens [M56]. Now the old coordinator calls `detach_session` on the fresh
  coordinator and the worker chips right after they start; when detach is refused (a shared worktree, or a chat
  the operator placed) it says its last line and clears itself with `clear_session "self"`. It never archives
  itself while the fresh one shares its worktree, and never starts it with context `fork`. handoff detaches the
  same way.
- **Start rule from live probes [M56].** A turn a watch event began cannot start a session, an AskUserQuestion
  answer inside it included: the coordinator starts a card (`own_initiative`), keeps each card's `task_id` in
  `<run>/cards`, and as a fallback asks the operator to reply "запусти" in chat. On that reply it checks the run's
  own record (coordinator-pending gone, `fleet.sh contexts` listing the chip), not titles, dismisses cards nobody
  started and only then starts them, so a click plus a reply cannot start two coordinators.
- **Pause acks wait in one background shell loop.** 1.12.0's `notify_when_idle` never fires for desktop chats
  ("no idle subscription was made"). Worker chats are found on the unfiltered session list by title, since after
  a relaunch they were started by another chat.
- fleet-wait and fleet-resume allow the session tools they call; fleet-coder drops the browser tools nothing gave
  it a use for; MODELS.md says printed chips carry no model; `landed` clears the drain markers and `cards`;
  part g1 of the selftest runs from PowerShell (no `ls`); README explains `claude plugin test .` against `tools`.

## makarasty 1.12.0, makarasty-tools 1.15.2 — 2026-11-11

- **Sessions start with `mcp__ccd_session__start_session`.** The desktop app dropped `spawn_task`, which
  `relaunch`, `retire`, the planner's chip trailer, fleet-plan, fleet-resume, handoff and the docs still named.
  A `CHIP NN` block now carries `title:`, `background:` (was `tldr:`, at least 80 characters as the tool asks)
  and `prompt:`. `initiation "user_asked"` only on a turn the operator's own message began; a watch line, an
  AskUserQuestion answer inside a watch-started turn and every `retire` use `own_initiative`, a card the
  operator starts. handoff prefers `hand_off_to_session` for this chat's own unfinished task.
- **The run drains before a coordinator relaunch.** All four runs of 2026-11-04..10 relaunched at the 700K
  mark and stopped 2-3 subagents mid-task (a fresh coordinator cannot adopt them). Now the first crossing of
  the mark writes `<run>/.draining`: `next` and `dispatch` hand out nothing (exit 13, not a pause), a worker
  holding a claim still gets HOLDING, the watch prints `DRAINED` once when no claim is open, and only then is
  the operator asked. At the next step (800K) with claims still open the ask comes anyway. The mark itself is
  unchanged. Markers in docs/PROTOCOL.md.
- **STALL prints once per unchanged state.** The watch repeated it every 10 minutes while only operator
  checks were left.
- **Pause ack for separate chats** is one `SendMessage` with `notify_when_idle` per worker instead of a
  status read every 20 s.
- Selftest part e expected the old context-reminder wording; CLAUDE.md says why `claude plugin test .` fails
  `tools/hooks/gates.test.ts` (it runs under the root hooks module).

## makarasty-tools 1.15.1 — 2026-11-11

- **cleanup finds an empty file that hides a program.** An empty, extensionless `C:\Windows\System32\powershell`
  made every `powershell ...` an agent ran from the PowerShell tool open Windows' "How do you want to open this
  file?" dialog: PowerShell resolves the bare name to that file before `powershell.exe`. The new `path-shadows`
  rule (admin tier, type `shadows`) lists any 0-byte extensionless file in a PATH folder named like a program
  there, and `admin` writes its `del` into the elevated .bat. Non-empty ones (`nodejs\npm` for Git Bash) are left alone.

## makarasty 1.11.2 — 2026-11-11

- **An operator-only action is asked like any question, not through the next-step box.** 1.11.1 ended the
  coordinator's turn with `wrap_up` for it, which leaves a live run with nothing pending; it now follows the
  question rule in full: work in motion first, one push, one `AskUserQuestion`, recorded in `STATE.md` so a
  later wake does not push again.

## makarasty 1.11.1 — 2026-11-11

- **What only the operator can do reaches them like a question.** A coordinator that needs the Browser pane
  opened, a sign-in or a command run, or that spots a "your call" in a status list, now sends a push and ends
  the turn with the desktop app's next-step box (`wrap_up`, `blocked: true`) instead of a bold line among task
  ids that a person coming back hours later scrolls past.

## makarasty 1.11.0, makarasty-tools 1.15.0 — 2026-11-09

- **Deletes need the person's own answer, item by item.** After real incidents (38 items gone on "Да, всё", a
  worktree a live chat used trashed, trash emptied for good on "а это почистить?"), `cleanup apply`, `prune trash`
  and `prune empty` act only on ids granted by `tools/skills/lib/confirm.mjs`: the scan's numbered list, a
  selection read from this chat's transcript (a bare "да", a typo or a stray word is asked again), a restated block
  naming every item, its size, undoable or FOREVER, and what is left alone, then a second answer that is exactly
  the label per class. The grant is for this session, this repo or machine, 30 minutes, one use, checked inside the
  lock on the final pick. A compact summary or a subagent's record never counts as an answer.
- **One liveness rule for chats** (`tools/skills/lib/live.mjs`): pid with its start time, an ended marker the
  SessionEnd hook writes (not on `/clear`; removed on SessionStart), and the last transcript event, never the file
  mtime. On this machine 16 running chats read as 6 live and 10 idle, idle up to 76 h [M55]; idle still holds, and
  the hold now names the chat, its first prompt and its idle hours. `prune` reads event times, fleet `procs` and
  `chipTakenBy` honour the marker, and `procs` checks the start time on Windows.
- **`fleet.sh dispatch`** claims, saves `before.diff`, records a fix's before proof, writes the budget deadline and
  writes the worker's and reviewer's prompts to files: the Agent prompt is one line. `coded` releases implement
  and design tasks waiting by `after:` when the coder finishes; `rearm` gives a re-spawn a fresh deadline; `next`
  takes the longest task first. A coordinator paid about 9 k of context per spawn, not the 3-4 k estimated; dispatch
  plus 3-line reports take out an estimated 18% [M54].
- **Reports go to files.** A worker writes `reports/<id>.md` and replies in at most 3 lines and 400 characters; a
  SubagentStop hook sends a longer reply back once.
- **The watch speaks only when there is something to do in one chat:** no `task finished`, `.done` or STALL lines,
  and it prints `budget-elapsed-<id>` from the deadline file, so the per-task clock is gone. `docs/ONECHAT.md` opens
  with a 2 KB card instead of asking to be re-read whole.
- **A fleet worker's wait loop ends after 60 minutes.** A guard against every unbounded background wait loop was
  measured and not built: it would have refused 26% of background calls and caught none of the ones that hung [M55].

## makarasty-tools 1.14.3 — 2026-11-05

- **Shell guards cover the Monitor tool.** A Monitor `command` runs in the Bash shell, but git-, kill-, delete- and
  budget-guard matched only Bash and PowerShell, so `git reset --hard`, `taskkill /IM`, `rm -rf` or a second
  whole-suite run sent through Monitor went unchecked. They now check it as Bash. budget-guard does not ask a Monitor
  for a kill-after limit: its `timeout_ms` is one. loop-guard collapses whitespace in Monitor commands too.

## makarasty 1.10.4, makarasty-tools 1.14.2 — 2026-11-04

- **Kill hints work from Git Bash.** Git Bash rewrites `taskkill /PID` into `C:/Program Files/Git/PID`, so the
  advised command failed there. kill-guard, cleanup and fleet-wait now also give `taskkill //PID <n> //F`.

## makarasty-tools 1.14.1 — 2026-11-04

- **kill-guard refuses `taskkill /T`**, with or without `/PID`: a tree kill takes every child of the PID, other
  chats' processes included. Kill the one PID (`taskkill /PID n /F`), then each child you own by its PID.
- **budget-guard counts `--changed` as a heavy run** (`vitest --changed`, `--changed HEAD~1`, `npm test -- --changed`):
  vitest walks the import graph from the changed files and can run most of the suite. `--changed <file>` and
  `--related` stay scoped.

## makarasty 1.10.3, makarasty-tools 1.14.0 — 2026-11-04

- **handoff works again.** 1.13.0's git-guard refused the scratch-index snapshot (`GIT_INDEX_FILE="$i" git add -A`),
  so every handoff from the main checkout lost its patch. A sweep (`add -A`/`-u`/`.`) now passes under a scratch
  `GIT_INDEX_FILE`; not when the value is the real index (basename `index`), a `$(...)`/backtick/`${...}` expansion,
  or after `Remove-Item Env:GIT_INDEX_FILE`. `commit -a` and destructive rules still apply under it.
- **git-guard refuses `git commit --amend` without `--only` or your own paths** (`-- .` counts as all paths), so
  other sessions' staged files stay out. **And `git commit`/`git push` piped into `tail`, `head`, `tee` or
  `Select-Object`**: the pipe hides git's exit code, so a failed hook reads as success. `pipefail` passes.
- **New generated-guard:** Edit/Write of a compiled `.mjs`/`.js` listed in `src/build.sha256` is refused; edit the
  source and rebuild.
- **notify sends the status line only.** The last 500 characters of the reply go out only with
  `MAKARASTY_NOTIFY_EXCERPT=1` (or `"excerpt": true`), with URLs, tokens, keys and `key=value` secrets blanked, and
  never to public ntfy.sh.
- **The 700K reminder says save state and keep working**; a handoff is offered only when the person asked. Fleet
  retirement is unchanged.
- **Skills:** review and finish loop until a clean round or three rounds; finish does not push with a confirmed bug
  open. Every subagent spawn carries `effort`. prune, scrub, proof and tune spell the script path in every call
  (shell variables do not survive between calls). redteam attackers stay read-only. review's checks get a live-run
  check and a kill-after. commit and ship may run their own grep/awk secret scan. Trigger fixes: "закоммить только
  своё и запушь" (ship), "unpause the fleet" (fleet-pause), explain no longer claims "можно деплоить?".
- **Docs:** junction deletes match [M45] (`rm -rf`, `rd /s`, `Remove-Item -Recurse -Force` unlink; `git worktree
  remove` and a glob through the link empty the target) in cleanup, WORKTREES, CLAUDE.md and README; COMMANDS.md
  sizes measured.

## makarasty-tools 1.13.0 — 2026-11-04

- **New kill-guard: no kill by process name.** Refuses `taskkill /IM` (and `/FI` on anything but a PID), `pkill`,
  `killall`, `Stop-Process -Name`, `Get-Process <name> | Stop-Process` (also inside `ForEach-Object { }`),
  `Stop-Process -Id (Get-Process <name>).Id`, and `kill $(pgrep x)` or `ps | grep x | xargs kill`, through
  `sudo`/`timeout`/`env` wrappers, `cmd /c`, `bash -c`, `powershell -Command` and heredocs fed to a shell. A name
  matches every process of that name, other chats' dev servers included. By PID passes: `taskkill /PID n /T /F`,
  `Stop-Process -Id n`, `kill n`. `MAKARASTY_KILL_GUARD=off` turns it off.
- **git-guard refuses `git add -A`, `-u`, `--all`, `add .` and `commit -a` in a shared tree.** They stage or commit
  every chat's uncommitted files. Scoped forms (`add -A src/`, `add -n .`, `commit --dry-run -a`) pass. They run in
  a chat's own worktree (`.claude/worktrees`, temp dir, a root-level `wt*` folder such as `C:\wtmerge`) and in a folder
  the same line creates with `git init <path>` or `git clone`. Other discards stay refused in a `wt*` worktree.

## makarasty 1.10.2, makarasty-tools 1.12.0 — 2026-11-03

- **Findings are named, not dropped** [M53]. A new line goes to every main session (startup, clear, resume,
  compact) and, through SubagentStart, to every subagent: a defect noticed beyond the task goes in the reply, and the
  model asks before fixing it. In an A/B, a terse-reply rule from another plugin made Haiku name the extra bug in
  2/10 runs (bare 10/10). This line brought it back to 8/10, with no unasked fixes. `MAKARASTY_FINDINGS=off` drops it.
- **Working rules beside the economy text.** Four habits that cost hours in measured runs, until now only in fleet
  docs: Edit only after the Read tool [M25] [M31]; wait for the completion notice, never poll [M52]; ask only what is
  the person's to decide [M52]; call a fix done only after a check ran [M23]. `MAKARASTY_ECONOMY=off` drops them too.
- **git-guard lets `git worktree remove -h` and `--help` through** [M53]. A plugin-combination run found it refusing
  the help text in 34 of 37 runs that asked for it.
- **Kill-after limits are sized to the command** (`timeout <S>`, about twice its measured time) instead of a fixed
  `timeout 590`, in fleet-coder, fleet-reviewer, fleet-run, ONECHAT and GATE.
- **Wait for the event, not for a clock; ask only what is the operator's** [M52] (PROTOCOL, forge). handoff waits
  for completion notifications.
- **`tasks/queue-open` gets one line of content** in fleet-call, fleet-design and fleet-plan; `next` prints it.
- Challenge agents in cleanup, game and update are `Explore`. unslop's temp files are keyed by session id.
  The commit and ship triggers catch the typos "закомить" and "закомить и запуш". blindtest stops, and hold
  reports the visual check as not checked, without the makarasty plugin; README lists the tools that need it.
- Wording: fleet-triage 254 findings, fleet-collect "one other thing", fleet-plan "These rules", fleet-wait
  "(its step 3)", fleet.md drops "since 1.5.7".

## makarasty 1.10.1, makarasty-tools 1.11.0 — 2026-11-03

- **Handoff keeps what receivers kept losing** (from 10 real handoffs and their receiving chats). The chip prompt
  opens with the five-line readback (skipped by 9 of 9 receivers when it sat mid-prompt). Goal quotes every part of
  the request and keeps the person's bar for done; every open defect goes into Next. Source holds both session ids and
  the transcript path. State lists staged files with their owner and other live chats. Scratchpad files the next chat
  needs are copied beside the handoff; drafted text goes in verbatim. Agents still running report to a file before the
  chip; nothing writes to the file after it. The person section holds only what CLAUDE.md and memory do not.
- **Handoff patch skips untracked files over 1 MB** and lists them in `<name>.untracked-big.txt` (some patches
  reached 494 MB of PNGs).
- **Fixes from a prompt audit.** `unreached` examples in fleet-scenario, fleet-design-eye and fleet-profiler carry the
  `reason` key `find` requires; their `find` call uses a quoted heredoc, so an apostrophe no longer breaks it. ship
  points to `commit/SKILL.md`, not a missing `commit.md`. cleanup reads a live run from `coordinator` and `FINISHED`,
  not a nonexistent `watch.sh`. tune's `--arms` example uses priced model names. unslop's steps are renumbered; a
  fleet-plan sentence is finished.
- **Question rounds are `AskUserQuestion`** in fleet-plan, fleet-design and fleet-call, split into calls of four;
  fleet-plan's own 8b rule already said so.
- **cleanup unlinks every link before a recursive delete** (`find -type l -exec rm {} +`, then `rm -rf`): `rm -rf`
  follows a junction left in place as `rmdir /s` does.

## makarasty-tools 1.10.1 — 2026-11-02

- **Screenshots in the economy rules.** Routine ones at scale 0.5 in a subagent; one the person wants to see is shown. A soft rule.

## makarasty 1.10.0, makarasty-tools 1.10.0 — 2026-11-02

- **Reviewer on Opus, coder on Sonnet, by measurement [M51].** Default reviewer: Opus `medium`, `high` for a diff over
  about 400 changed lines or one touching security, auth, money or data deletion (Opus medium matched high on 10 real diffs, $0.30
  against $0.50; only high found the 3 bugs in a 550-line permissions diff; Sonnet alone gave 4 false findings against 1).
  Coder: Sonnet `high`, never `medium`, always followed by the Opus review; a rejected task gets its fix round on Opus;
  diagnosis, judgement and design go straight to Opus. Tables in `docs/MODELS.md` and `docs/ONECHAT.md`, spawn lines in
  `fleet-run`, `fleet-plan`.
- **The router no longer sends `Explore` to Haiku.** It fired on 4 of 70 spawns (an explicit `model` wins). Removed from
  `router.ts`, its test, `MODELS.md` and `README.md`.
- **Brief once.** A worker prompt carries the content of `RULES.md` once and says not to read it again (it was read 59 times in
  one run, a review prompt file 101).
- **Narrow agent types.** Commands name `fleet-coder`, `fleet-reviewer` and `Explore` instead of `general-purpose` (79k
  tokens at start against 46k and 40k); the `fleet-plan` cold read is now an `Explore`.
- **Shorter skill descriptions** for blindtest, craft, explain, scrub, selfreview, unfinished, update (no use in 30 days) and
  ship, commit, say, cleanup (longest); triggers kept.
- **Token economy rules in every session.** `gates.ts` hands a short rule set (narrowest agent, model and effort on every spawn, noisy work in subagents, grep and line ranges, scoped checks) to the main chat as SessionStart context on startup, clear, resume and compact; subagents get none. `MAKARASTY_ECONOMY=off` turns it off.
- **New skill `tune`: re-check which model and effort each role uses** when a new model ships. Three steps, the
  first two free scripts over this machine's transcripts and git (`tune.mjs usage`: tokens and $ by model, role,
  effort, project, context size; `quality`: per coder model, review findings, fix-needed share, rounds, $ per task,
  owner corrections per main-chat model), the third a blind paired review on real diffs picked by sealed markers
  (later-fixed, multi-round, controls), run only after the printed cost estimate is accepted. Models come from the
  transcripts, prices from the one `fleet-analyze` table, arms that mix model and effort are flagged. The result is a
  dated role table in `~/.claude/makarasty/tune/`, diffed against the previous run.

## makarasty-tools 1.9.1 — 2026-11-02

- **`git-guard` closes five bypasses.** A heredoc took the rest of its opening line with its body, so
  `git commit -F - <<'EOF' && git push --force` ran unchecked; now only the body goes. A heredoc piped into a
  shell (`cat <<EOF | bash`) and a here-string to a shell (`bash <<< "git stash"`) are read as code. A
  substitution as the subcommand (`git $(echo stash)`, backticks, `git st$(echo ash)`, `$(echo git) stash`) is
  refused like a variable, and `git -C $(pwd) stash` no longer drops the subcommand. The PowerShell here-string
  strip no longer runs for Bash, where `echo a@' '; git stash; echo '@'` hid the stash.

## makarasty-tools 1.9.0 — 2026-10-28

- **`cleanup` scans the whole disk.** A by-hand cleanup of the owner's PC took nine Haiku scouts and an Opus
  judge, freed about 33 GB, and the judge overruled the scouts on 13 of 14 disputed calls (a 1.3 MB cache
  reported as 1.26 GB, a pinned browser build, a deliberate fallback runtime). The places it found are now a
  catalog, `rules.json`, read by a script, `machine.mjs`: a read-only `scan` in about a minute, then `apply`
  on the ids picked, which looks again first. Four tiers: safe (caches, scratch of ended chats, old app
  versions beside the one in use), close-app (held while the app runs), admin (a `.bat` the owner runs
  elevated, each step explained) and owner (games, programs, big files, never a default pick). Old versions
  are kept by what runs or what a pointer names, not by name sort. A live chat holds its folder and its
  scratch, checked per path at the moment of acting. Personal files go to the Recycle Bin only when they fit
  its free room, and count as recycled only when the bin grew by them; games open their own uninstaller.
  Every outcome is measured after the act and logged in `~/.claude/makarasty/cleanup-log.jsonl`. A
  machine's own places go in `~/.claude/makarasty/cleanup-rules.json`; `deep` runs the scouts and a judge
  for new ones. Windows only for now: the Windows rules carry `os`, and the few without it (build output,
  loose files, transcripts) are only listed or deleted elsewhere.

## makarasty 1.9.0, makarasty-tools 1.8.0 — 2026-10-26

Read from 6,017 prompts typed by hand across 1,485 chats on three accounts (2026-06-10 to 2026-10-26),
cloned chats merged. The commands below own instructions that were being retyped every task; each was
attacked by its own red team before release.

makarasty-tools:

- **`redteam` (new).** "Подними красную команду, поспорь с ней, исправь" appeared in 41 chats, all in
  October, with no command behind it. Three to five read-only Sonnet attackers, each with an angle picked
  for the target (a plan, an export, a tool, a change), every finding with its evidence; effort and time
  are not findings. An Opus judge confirms, refutes or marks each unclear. `--fix` edits only this chat's
  files, re-checks each fix with the attacker that found it, and stops after three rounds.
- **`finish` (new).** The sentence that ended most tasks, "ревью, красная команда, по кругу, закоммить от
  меня, запушь только своё": review `--loop`, redteam `--fix` and a review of its fixes, the narrow tests
  once, then `ship mine`. It works on the list of files this chat changed, asks before pushing commits it
  did not make, and commits nothing after a failing test.
- **`blindtest` (new), with the makarasty agent `fleet-naive-user`.** "Проверь тупым агентом" in 9+ chats.
  First-time-user agents with no access to the code or the page source try plain-language tasks on the
  live screen. Only a place users on two different models both hit counts; quotes are checked against the
  page. Fixes rename and move before they remove or add; `--fix` applies only renames and moves. The
  touched tasks re-run with fresh users plus one control task; a task that got worse, or a screen that
  grew with no gain, is reverted.
- **`forge` (new).** How to build a skill, command, hook, agent or plugin for a strong model: find the
  failure first, pick the lightest mechanism, the description as trigger, calm wording with the reason
  beside the rule, near-zero running cost, then prove it. `ab.mjs` runs prompts with and without the tool
  (or without one line) in empty folders with no user plugins, CLAUDE.md or memory, and scores the replies.
- **`craft` (new).** Refactor, DRY and test rules where a strong model still slips: pin behaviour with a
  characterization test, extract on the third copy, inline a wrong abstraction back, and keep only tests
  seen failing once.
- **`hold`** keeps its list in `makarasty/hold/<session>.md`, so a compaction, a handoff or a cloned chat
  loses nothing; items go in through a quoted heredoc (a pasted selector holding `$(...)` ran in the
  red-team probe). On the codeword it asks once: unclear items, the route (fix here or a fleet), cheap
  improvements. The handoff reminder now really waits while the file reads `collecting` (a PowerShell BOM
  included); before, that was only a promise in the skill text.

- **`unfinished` (new).** "Прочитай историю других чатов, что не закрыто" in 84 chats. A script reads this
  project's recent transcripts on every Desktop account (about a second for a week of the main project),
  merges cloned chats, masks pasted secrets, and prints a card per chat: last asks, last reply with its
  closing question, files edited and which are still uncommitted (worktrees included), open todos. The
  model then checks each "done" against the repository and groups the chats: open, done but uncommitted,
  waiting on the person, live.
- **`proof` (new).** Before and after shots of UI changes for an HTML report of numbered blocks, so the
  answer can be "блок 3 переделай". The pane renders the page to PNG (html-to-image, pinned by checksum) and
  posts it to a local receiver that needs a per-run token; the images reach the disk and never the model's
  context.
- **`prune` (new).** Merged local branches and clean stale worktrees go to an undoable trash inside the
  repo's own git dir: a trash ref first, then the branch ref; a worktree is renamed, never copied, and
  locked so git keeps its metadata. `restore` brings either back. Nothing empties the trash on its own: `empty`
  takes ids, `--older <age>` or `--all`, and unlinks every junction inside before it deletes. Remotes are never touched. It refuses a worktree with untracked,
  assume-unchanged or nested work, and a gone folder whose commit exists nowhere else.
- **`scrub` (new).** Secrets pasted into chats stay in the transcripts as plain text. A dry run counts them
  by kind and place without printing a value; `--apply` replaces each with asterisks of the same length,
  skips files a live chat may be writing, checks that every changed JSON line still parses, swaps the file
  in by rename and keeps its date. A key that reached a transcript was also sent to the model provider, so
  it still needs revoking.
- **`selfreview` (new).** This period against the one before, from the owner's own transcripts in about
  12 seconds: strict corrections, chats over 700k, cloned chats, skills never called, repeated instructions.
- **The handoff reminder** keeps 700k and every 150k [M49], and now says a handoff is for a change of phase:
  the first prompts of a continuation chat drew more corrections than chats that kept going past 700k.
- **Polish from an audit of every skill:** cleanup no longer suggests `git worktree remove` (the git guard
  refuses it) and hands stale worktrees to prune on a yes; `ship mine` skips reading the other chats;
  finish does not stop on review's leftover questions; commit does not ask about the default branch inside
  finish; unslop drops two rules its session text already carries; cleanup, update and game call their
  one-agent check "Challenge", so "красная команда" means one thing; shorter descriptions for blindtest,
  redteam, review, cleanup and hold.

makarasty:

- **`fleet-naive-user` (new agent)** for `blindtest`: screenshots and clicks only, no script, no page text.
- **The ledger check** counts citations in `tools/` too, where the tools' rules live.

## makarasty 1.8.0, makarasty-tools 1.7.0 — 2026-10-20

Ideas from outside, each written in our own words and code, then attacked by red-team rounds until the
false blocks stopped.

makarasty:

- **An implement or design task with a `test:` line needs a recorded passing run** before `finish` writes
  its done marker: `prove <run> <id> after -- '<test line>'`. The recorded command must be the test line
  (a `timeout N`, `cd X &&` or `VAR=x` prefix is fine), and a path under `owns:` that changed after the
  pass sends the coder back. `FLEET_UNTESTED=1` plus an `untested <id>: <why>` note closes a task whose test
  could not run, never one whose test failed. Gated on runs of `RUN_FORMAT` 2; a run already in flight
  (format 1) is not. `docs/GATE.md`, "test".
- **`file` warns about overlapping `owns:`** with no `after:` path between the two tasks (globs cut to their
  directory, `..` and absolute paths normalised, case-folded on Windows), and about a fix, root, implement or
  design task with no `owns:`. A note, never a refusal; at most five lines.
- **A scoped re-review after a fix round:** the reviewer gets the defect list, the fix diff and the task
  file, and answers ADDRESSED or NOT ADDRESSED per defect. Balanced pace is now one review, one fix round,
  one re-review; Fastest finish skips it.
- **The reviewer also looks for** an unrequested change, a test that cannot fail, and a `repro:` that does
  not assert the finding's symptom.
- **A fleet-coder ends with `DONE`, `DONE_WITH_CONCERNS: …` or `BLOCKED: …`.** After three failed attempts
  on a fix (an edit followed by a failing run) it stops; `BLOCKED: repro invalid` goes to the operator.
- **A cold read before launch:** one small agent reads only `RULES.md` and two or three tasks and returns
  the questions it would still need answered; they are answered in the files, not in chat.
- **Rulings I made:** each judgement call the coordinator makes is a `ruling:` line in `STATE.md`, and the
  collect summary lists them for the operator to overturn.

makarasty-tools:

- **Delete guard (new).** Refuses recursive deletes of the project, any folder that holds it, home and its
  non-cache folders, a drive root, the temp folder itself and the project's own `.git` (and `.git/objects`,
  `refs`, `HEAD`), in Bash, cmd and PowerShell, through wrappers, `bash -c`, `find -exec` and `npx rimraf`.
  It refuses only what the line shows: an unresolved variable or a pipeline into `xargs` or `Remove-Item`
  runs, and so does any other folder. Claude Code already refuses `rm -rf .` and `..`; the guard's real cases
  are `.git`, `find . -delete`, `cmd /c rd /s /q .`, `rm -rf "$PWD"` and `cd .. && rm -rf <project>`, which
  Claude Code runs [M45]. No link walk: rm, rd and PowerShell 5.1 unlink a junction and leave its target. A
  guard error lets the command through. `MAKARASTY_DELETE_GUARD=off`.
- **Budget guard (new).** Refuses a whole-suite test run or whole-project typecheck while another is live on
  the machine, and a heavy background run without `timeout N`. Scoped runs always pass; a run older than an
  hour counts as hung and is named, not counted. `MAKARASTY_BUDGET_GUARD=off`.
- **Loop guard (new).** After three identical failures, or a failing A,B,A,B, the result carries one note to
  stop retrying. Never refuses. `MAKARASTY_LOOP_GUARD=off`.
- **Secret guard (new).** Refuses a Write or Edit that puts a live-looking token into a project file; `.env`,
  `.env.local`, files outside the project, fake-marked values and tokens the file already held pass. Zero
  hits on the git-tracked files of the owner's repos [M46]. `MAKARASTY_SECRET_GUARD=off`.
- **antislop (new command).** `/makarasty-tools:antislop on|off|status|audit` runs a pinned copy of
  the antislop rules v3.2.21 (MIT) for UI work only: a six-line pointer at session start when on,
  `gate-hard.md` and `ui.md` read before the first UI edit, a short PASS/FAIL gate at the end.
  `scripts/sync-antislop.mjs --check | --apply <tag>` pulls a new release, checks its SHA and R-ID count, and
  writes nothing on a mismatch. On two briefs it removed emoji, sparkle icons, invented numbers and contrast
  failures at 1.3 times the cost of no rules [M47]. Its own MCP server, mode question and always-loaded core
  are not used.
- **Git guard:** quoted and abbreviated flags (`"--hard"`, `--har`), path checkouts (`src/`, `:/`,
  `--ours`), remote ref deletes, `--mirror`, `--prune`, `branch -f`/`-C`, `--autostash`, `reflog delete`,
  `gc --prune=now`, `-c alias.*`, `--attr-source`, and hook or signing skips (`--no-verify`, `commit -n`,
  `-c core.hooksPath=`, `GIT_CONFIG_*`, `--no-gpg-sign`) are refused. False blocks found by two red-team
  rounds of about 1,400 commands are fixed: glued messages (`-m"init"`), `branch -M main`,
  `checkout -qb`, `$DOTNET restore`, `$MAKE clean -f`, relative `core.hooksPath .husky`.
  In a chat's own `.claude/worktrees/` worktree or a temp clone, discards run: 43 of 51 historical denials
  were there [M46]. The denial no longer suggests `git show HEAD:f > f`, which discarded the same way.
- **unslop:** measured against no rules on Sonnet, replies were half as long (0.49 ± 0.19) with fewer tells
  and the facts kept [M44]; a rule set that stays under the old size and asks for shorter replies, a separate catalog for
  rewrites ("not X but Y", chat residue, bold-label bullets, English dash rationing, Russian hard bans), and
  `hooks/unslop-scan.mjs`: tells with line and column, density, and `--before <a> <b>` as a fact lock that
  lists lost numbers, versions, URLs, paths, code and negations.
- **commit / ship scan the staged diff for secrets** and print only `file:line` and four characters.
- **review** fetches a PR without `gh` (`git fetch <remote> pull/<n>/head`), diffs against the PR's real
  base, reads the history of a deleted guard before judging it, and hunts silent failures.
- **notify:** ntfy priority and tags per event, and "finished after 12 min", counted from a resume.
- **cleanup** knows headless browsers, MCP servers and stream-json `claude` left by ended chats, and keeps
  what a live chat, terminal or IDE owns. **game** measures FPS and 1% lows with PresentMon before and after.
- **Skill descriptions are shorter:** always-on cost ~2,242 to ~1,905 tokens, every trigger phrase kept;
  6 of 6 trigger prompts still route [M44].
- **No process on an ordinary prompt:** the notify check and the context reminder are function hooks
  (`hooks/gates.ts`) that read a folder and the session's token count in about 1 ms. A three-prompt session
  started 0 hook processes where it started 9 (one Stop hook exited 1 every session); time per prompt was the
  same within noise [M48]. node starts only when a notification is armed, or once per session before the
  first token count exists.

## makarasty 1.7.0, makarasty-tools 1.6.2 — 2026-10-19

A fleet runs in one chat by default. The coordinator claims each task and spawns one fresh background
subagent for it; separate worker chats and worktrees are opt-ins. `docs/ONECHAT.md` is the loop.

- **One chat, one subagent per task.** `fleet.sh chips <run> <NN-MM> <lane> --agents` registers slots
  (`SLOT NN lane <lane>`) instead of chips; the coordinator calls `next`/`finish`/`drained` for a slot and
  the subagent only `find` and `beat`. A fresh subagent starts at 40-75 k against 92-107 k for a chat
  worker and re-reads no earlier task; estimated 14-20 % cheaper than the chat-plus-subagent hybrid of
  2026-10-14, 2-3x cheaper than inline chat workers [M43]. An estimate: measure the first one-chat run with
  `/makarasty:fleet-analyze`.
- **The hooks see subagents.** A subagent shares its coordinator's session id, so pause, the memory guard
  and the contract hook let every worker subagent through. They now key it as chip `agent-<agent_id>`;
  the coordinator itself is never held. `paused <run> NN` acks a slot.
- **No worktrees by default.** Code tasks carry `owns:`; overlapping tasks are ordered with `after:`.
  Workers never commit; one Haiku `[mech]` agent commits with explicit paths, once at the end by default.
- **Round 0 of every plan is one form of at most four questions** (scale, speed or quality, economy,
  isolation and commits), each with a recommended answer, asked at once, `fast` included. The answers
  become a `pace:` line that sets the tiers and review rounds. Width stays measured, never asked.
- **The coordinator's model decides, cheaper ones do the rest:** commits, `STATE.md` and log reading on
  Haiku, merges (worktree opt-in) on Sonnet. `docs/MODELS.md`, "Pace".
- **One chat has one live browser tab** [M42]: a background tab drew 0-2 frames a second while the
  foreground one drew 272-300. In one chat the pane lane is 1; more than one live check at once is the
  separate-chats opt-in.
- **The frame gate is read twice, always,** and the second reading is believed at any value: the first
  reading of a freshly opened background tab was 268 fps, the next ones 1-3.
- **`git-guard` closes its holes:** `2>&1`, `> file`, `$(...)`, backticks, subshells and `bash -c` /
  `sh -c` / `eval` no longer hide `git stash` or `reset --hard`; `git worktree remove`, `push --force`
  (not `--force-with-lease`) and `branch -D` are refused. A pipe into a shell and aliases are still
  not seen.
- **A shared checkout without losing anyone's work:** a fix or root task records its `prove ... before`
  at the claim, before the coder edits; `before.diff` is saved at the claim; each finished task writes its
  file list to `tasks/claimed/<id>/files`; the end commit is `git commit --only -- <paths>` from those
  lists minus `dirty-at-start`, so the operator's staged work stays out; reviews also read untracked files.
  Verify and pane tasks run `after:` their wave's code tasks. A resumed chat re-takes the coordinator seat
  with `chips ... --agents`. While paused, the coordinator writes `STATE.md` itself.
- **An end-to-end one-chat run passed** on a scratch project: a real fix proven before and after, a new
  function, a verify task, real background subagents as workers and reviewers, one `commit --only` at the
  end, and the operator's staged and unstaged changes untouched. Its 14 doc gaps are closed: `RULES.md` is
  defined, `landed` follows `merge`, porcelain lines are stripped to paths, an empty `owns:` never becomes
  an empty pathspec, and which slot takes a verify task is stated.
- **STALL is information in one chat;** only the task's own clock stops a subagent. The watch counts no
  heartbeats, so a STALL after ten quiet minutes would have stopped healthy long tasks.
- **A rejected cheap-tier task is re-run once a tier up,** then asked of the operator.
- The contract hook blocks in one chat (it could not write its marker without `chips/`); the verify
  exemption holds only while every open claim is a verify or pane claim; `after: [a, b]` is accepted; `prove` is
  quiet about an ignored run directory; every self-test part has a kill-after limit
  (`FLEET_SELFTEST_TIMEOUT_MS`, 10 minutes), reported as a failure; `width` says the pane lane is 1 in one
  chat.
- **`git-guard` takes the rules it lacked** (`filter-branch`, `reflog expire`, `update-ref -d`,
  `read-tree --reset`, `rm -f`, `gc --prune=now`), sees a quoted or full-path git binary, and refuses a
  subcommand held in a variable rather than guessing.
- **A fix or root that cannot be proven is handed back, never finished:** `fleet.sh handback` on a slot
  releases the claim and re-files it as `<id>-r<k>`, carrying its `before` and moving every `after:` to the
  new id; a second failure goes to the operator. A root ruled a coincidence closes with `FLEET_REFUTED=1`
  and a `refuted <id>: <reason>` line in the slot's notes; a fix still needs a `before` that passed.
- **`fleet-gate check` counts only what the task owns:** another task's edit in the shared checkout no
  longer passes for this task's change, and `owns:` is read relative to the folder holding `.fleet`, so a
  project below the git top proves. Root tasks from `cluster` get `owns:` before the first claim.
- **Clocks stop with their subagents** on pause and relaunch, so a resumed run never meets an old clock.
  The watch is read through Monitor where the host has it. `fleet-profiler` reads the frame gate twice and
  files through `find`. The memory hook reads `needs:` the way `next` does.
- `git-guard` also refuses `git apply -R` (not with `--cached`, `--check` or `--stat`), `-qf`-style
  combined flags, `find -exec` and `submodule foreach` wrappers, shell keywords and brace blocks
  (`for ...; do git checkout -- ...`, PowerShell `{ git stash }`), `cmd /c` and `pwsh -Command` with an
  unquoted command, and `timeout`/`nice`/`sudo -u` wrappers; it lets `--force-create`, `rm --cached`,
  `stash create` and non-git commands with a variable head through.
- **Every command that can hang carries a kill-after limit** (`timeout 590 <cmd>`, about twice its normal
  time) in `fleet-coder`, `fleet-reviewer`, `fleet-run` and the one-chat spawn prompt, and a hit limit is
  reported, never retried: the task clock stops a hung subagent, not necessarily the test run it started.
  Per shell: Bash `timeout 590 <cmd>` (exit 124) under the tool's own 600000 ms; PowerShell the tool's own
  `timeout` parameter, never `timeout` (timeout.exe); macOS without coreutils `gtimeout`; past 600000 ms,
  which both shell tools stop at, a background run plus `TaskStop`.
- **The memory guard sees a runner behind a wrapper:** `timeout 600 npm test`, `timeout -k 10 600 npm test`,
  `gtimeout`, `nice -n N`, `time`, `env X=1` before a test or typecheck run no longer escape the RAM gate.
  Nor do `time -p` (its `-p` was read as a project scope), `timeout --signal KILL 600`, `env -u X`, a shell
  `-c`/`/c`/`-Command` body or a PowerShell `{ }` block. That flag counts only after a shell's name, and
  quoted text naming a runner runs none, so `rg -c "npm test"`, `grep -E "jest|vitest"` and
  `gh pr create --body "fix; npm test"` pass without spending the once-per-session warning.
- **A cluster root's `repro:` joins its members with ` || `**, not ` && `: its proof is of the seam fix
  (`before` fails while every member reproduces, `after` passes once one is resolved); a member that still
  needs its own change is proved by its own task.
- **`fixqueue` leaves a `repro:` with a backslash empty** (`node sub\x.mjs`, `.\gradlew.bat test`): `prove`
  runs it in bash, which read `sub\x` as `subx` and falsely reproduced. Write repros with forward slashes.
- **`prove` single-quotes each word of a multi-word command under bash/sh** (`'` as `'\''`): the double
  quotes it used let `price $5` and backticks expand.
- **The router never routes `fleet-reviewer`:** it is the independent check, so a tag on it is ignored.
- **`node scripts/fleet-selftest.mjs --jobs N`** (or `FLEET_SELFTEST_JOBS`), default 3, and it prints free
  memory and the live node count before it starts: as many parts as CPUs fought the verify budget when
  several sessions ran it.
- Fixes: the gate's Stop branch blocks with a reason when the guard printed none; `pauses.log` writes
  "resumed" before `PAUSED` goes; a reason with a newline no longer splits a log line; one helper writes
  `fleet-sessions/<sid>`; `docs/LANES.md` states the repo-lane cap the code applies; `.fleet/` is ignored;
  README lists `fleet-coder` and `fleet-reviewer`; `fleet-coder` reads with Read and Grep.
- **Fix tasks carry a runnable `repro:` in their frontmatter.** `fixqueue` writes a one-line command finding's `repro` there (empty for steps or prose, which the coordinator turns into a command before `prove before`); `cluster` gives a root its members' commands as `(a) || (b)`. PROTOCOL documents `repro:` and `test:`.
- **Below the git top, the end commit runs at the top:** `files` and `dirty-at-start` hold top-relative paths, so the `[mech]` commit runs `git -C "$(git rev-parse --show-toplevel)" add`/`commit --only`, and crash attribution prefixes `owns:` with `git rev-parse --show-prefix`.
- **On Windows `prove` runs a reproduction in bash, not cmd.exe:** `$SHELL` when it names a file, else Git for Windows' `bash.exe`, so `CI=1 node ...`, `./x.sh` and single quotes no longer fail as "not recognized" and pass for a red `before`; the line reaches bash through the environment, so `\\` is no longer collapsed to `\`. `repro:` is left empty for a line with a ` #` comment (it swallowed a root's later members) or a JS expression like `performance.getEntriesByType(...)`.

## Unreleased (folded into 1.7.0)

The self-tests are strict TypeScript, and the fleet's runs in a quarter of the time.

- **`node scripts/fleet-selftest.mjs`** replaces `sh scripts/fleet-selftest.sh`. The 3,737-line sh file,
  every case leaning on the state the cases above it left, is nine parts in `scripts/selftest/`, each
  building its own state, run at once on `node:test` (one process per part, three at once by default, `--jobs N`).
  The check names are the sh version's, one for one. 1,148 checks in 71-75 s on a 16-thread Windows box,
  against 1,128 in about 4.5 minutes; `--keep` still keeps the temporary directories.
- **`node tools/hooks/notify-selftest.mjs`** replaces `sh tools/hooks/notify-selftest.sh`: the same 137
  checks, 16.5 s.
- **The browser probes are TypeScript** (`src/probes/*.ts`, compiled to the same pasteable
  `scripts/design-probe.js` and `scripts/visual-probe.js`). On a test page with every defect they look
  for, the old and new probes return byte-identical JSON.
- The build-parity checks now cover the probes' tsconfig too, and the build manifest the self-test files.
  `scripts/fleet.sh` stays sh: it is the entry a worker calls.

Fewer tokens per task, from one live run measured end to end [M41].

- **Two lean subagent types, `fleet-coder` and `fleet-reviewer`.** Workers spawned `general-purpose` for
  fixes and reviews, which starts at 77-78 k tokens against about 40 k, and every turn re-reads the start.
  The reviewer is told not to edit. The router routes `fleet-coder` on a tag and never `fleet-reviewer`.
- **DELEGATE is a step of the task loop,** to `fleet-coder`, with the measured growth (a median 54 k per
  inline task, not 20-30 k): 6 of 11 workers ignored it and 55 % of what they re-read was earlier tasks.
- **A coordinator files what does not depend on an answer before it asks:** one ask held 110 minutes and
  7 workers ran dry.
- **`pause` and `resume` write `pauses.log`, and `fleet-analyze` counts that window as paused**, not as an
  outage. It also prints the carry-over share and the subagent start context, each beside its target.

## makarasty 1.6.2, makarasty-tools 1.6.1 — 2026-10-12

A chat that is not in a fleet pays nothing for the plugins.

- **The fleet hooks are one function hook** (`hooks/gate.ts`, on `tool.call` and `classic.Stop`). The three
  command hooks ran bash and node on every shell, edit, browser and subagent call of every chat, fleet or
  not, and bailed: 0.1-0.2 s a call idle, more on a loaded box [M40]. The gate checks
  `fleet-sessions/<session>` inside the engine and only a fleet chat reaches `fleet-memory.mjs`,
  `fleet-contract.mjs` and `fleet-guard.mjs`, with the same stdin and the same exit 2. Outside a fleet: 0.048 s
  a Bash call against 0.047 s with no plugin. A hook that cannot start lets the call through, as before.
  Needs Claude Code with function hooks (tested on 2.1.293 and 2.1.294); an older one runs no fleet hook.
- **A git guard** (`makarasty-tools`, `tools/hooks/git-guard.ts`): a shell call that would throw away
  uncommitted work is refused with the reason, in-engine, with no process per call. `MAKARASTY_GIT_GUARD=off`.
- **One line sends reads to the tools** (`tools/hooks/reads.ts`, on `prompt.compose`): 84 K of 115 K shell
  calls in four weeks were reads, each 0.1-1 s of harness against 0.02-0.07 s for Read or Grep [M40].
  `MAKARASTY_READS=off`.
- The tools plugin's three function hooks load from one module, `tools/hooks/index.ts`: the engine takes one per plugin.

## makarasty 1.6.1, makarasty-tools 1.6.0 — 2026-10-12

Cheaper runs without a weaker result: three weeks of the operator's transcripts were measured against the
account's own usage log first [M39], and only the levers that moved money were kept.

- **A model router** (`makarasty-tools`, `tools/hooks/router.ts`, a function hook on `agent.spawn`). A
  built-in `general-purpose` subagent spawned by Opus or Fable with no `model` runs on Sonnet when its description starts
  with `[exec]`, on Haiku with `[mech]`, and `Explore` runs on Haiku. Untagged work keeps the parent's
  model: a keyword guess was measured and dropped, because on a replay Sonnet lost one port of three on
  shell edge cases that its own tests missed. `/router` shows the counts, `MAKARASTY_ROUTER=off` turns it off.
  Function hooks are early access: tested on Claude Code 2.1.293.
- **Merge and `STATE.md` agents name Sonnet.** A merge on Opus cost $8.29 and 62 calls, on Sonnet $1.69
  and 28. Reviews keep their tier: moving them is exactly the loss of quality this release refuses.
- `docs/MODELS.md`: Haiku 5.5 in the roster, and the router. `docs/MEASUREMENTS.md` M39: where the plan went
  (cache reads 75 %, subagents 59 %, long contexts) and which proposals were measured and dropped as too
  small: fewer coordinator wakes, batched reviews, quieter replies, trimming the style plugins.

## makarasty 1.6.0, makarasty-tools 1.5.8 — 2026-10-09

The plugin is TypeScript now, and fleet.sh answers in a tenth of the time.

- **fleet.sh runs in node.** Its 39 commands moved from 3,000 lines of POSIX sh to `src/scripts/fleet.mts`
  and `src/scripts/fleet/*.mts`, compiled to `scripts/fleet.mjs`; `fleet.sh` is a thin entry every command,
  skill and worker still calls the same way. On Git Bash a fork costs about 25 ms and the sh forked for
  nearly every line: on a 62-task run `next` went from 3-8 s to 0.1-0.6 s, `status` from 5-12 s to 0.13 s,
  and the self-test from about four minutes to 96 s [M37]. Each command was compared with the old sh on
  50-160 cases, stdout, stderr, exit code and every file written; the differences that remain are listed
  below and every one makes the answer more correct.
- **Every script and hook is strict TypeScript** (`src/`, `tools/src/`), compiled to the `.mjs` files that
  ship and run: node never runs `.ts`, since type stripping is paid on every start and the hooks start on
  every tool call. The port of the existing `.mjs` files was proven to change types only: the old and the
  new go through one printer and give the same JavaScript. `npm install --prefix src` once, then
  `npm run build --prefix src`; the self-test fails on a stale `.mjs`, and type-checks the sources where
  that install was done.
- **Node.js 20.11 or newer is required.** Without node fleet.sh refuses every command and says why, where
  it used to run some of them with half their answers missing; an older node is not checked for, and fails.
- **The watch loop** no longer forks a `grep` per file every ten seconds, and `ctx` names a background
  command's output past `runaway_log_gb` (1 GB) once: closed chats had left 5 GB of them.
- Differences from the sh, deliberate: a `budget:` with a leading zero is decimal, in `next` and in the
  `clock` it arms (the sh read it as octal and died on 08 after making the claim); `status` no longer stops early for a worker with a model wish and
  no record yet; a reader that closes early (`| head`) ends a command quietly with 141; paths read from run
  files in POSIX spelling (`/c/...`, `/tmp/...`) reach git and the filesystem converted, as the shell did.
- **Defects the port found in the old sh, fixed**, each with a self-test case:
  - `finish` let `kind:fix` (no space) past the proof gate, and without its task file ended with exit 2 and
    no message; `beat` and `finish` counted an owner line `achip 07` as chip 07's claim.
  - The pane broker: a host name was matched as a pattern (`0.` could serve host 02's walk); a `null`
    result crashed `pane-serve`; `pane-next` claimed directories it could never serve, handed out dotfile
    walks `pane-status` never counted, and split a walk name with a space in two; one unreadable result
    dropped every lease after it from the median.
  - A calibration value like `1.2.3` passed as a number and reached the frame gate as NaN, passing every walk.
  - `handback` dropped `after:t-a` (no space) instead of renaming it.
  - `recover --release` released a claim whose owner named no chip, missed a chip file written with CRLF,
    and glued a FINISHED with no final newline onto the next line; a dependent named twice was released twice.
  - `width` turned an `operator_reserve_gb` of 0 into 2 and printed `NaN` for a census with no figure;
    `stranded` skipped a marker's last line when it had no newline; `clean` named the tree it ran from as STRAY.
  - Git Bash rewrote any argument starting with `/` for node, so a pause reason `/fix the login` arrived
    as `C:/Program Files/Git/fix the login`. fleet.sh turns that off; node converts the paths itself.
  - A `finish` landing while `handback`, `sweep --release` or `recover --release` worked on the same claim
    got the task done and filed again; one claim's close is now serialised, and the releaser re-reads the
    done marker under the lock.
  - `clean --remove` deleted, and `handback` left uncommitted without a word, work the repository's config
    hides from `git status`: untracked files under `status.showUntrackedFiles=no`, edits to files marked
    assume-unchanged or skip-worktree. `clean` also emptied a tree a chat was still standing in and then
    said nothing had changed; it now leaves such a tree and says it is in use.
  - `file` took `after:` values no task can have (`[a, b]`, quoted lists, a `# comment`), the task itself,
    or a cycle, each of which holds the task for ever; `status` names a cycle written past `file`. A
    miscased `Needs:` was reported as missing; a quoted `task-id:` was refused.
  - `handback` of a chip never offered (`2` for `02`) wrote a `2.retired` that `landed` counted as a worker.
  - A claim left with no owner line (a `next` that died after its mkdir) could never be swept.
  - The watch re-announced everything an older watch had marked seen, which stored paths another way.
- **The pane gate is 10 frames a second, not 60** [M38]. A selected pane on a loaded machine read 28-37
  and the worker asked the operator to focus the chat or use split view, which changes nothing. Under 10
  on two readings a second apart is blind; 10 to 59 is a busy machine: the worker carries on, reports the
  number, and asks nobody. `pane-serve` and the design stamp gate on the same number.
- **Found by the port's own review rounds**, each with a self-test case: a lock (`.closing`, `.chip-NN`)
  left by a command killed mid-way, or by one whose reader closed the pipe, refused the retry for minutes
  with a false CLAIM LOST or BUSY; the holder's pid is in the lock now. `handback` would not commit a tree
  registered through a junction. A fleet.sh copied away from `scripts/` exits 2 and says why. A
  closed reader no longer stops a command half way: the output goes, the work finishes, the exit is 141.
  A handback killed mid-way is finished by the next one, and `finish` will not close a claim it already
  filed again. Two `file` calls for one id at once file it once. A `# comment` after an `after:` id or
  list item is a comment. `finish` called twice by its chip says BUSY or DONE, never CLAIM LOST.
  Killed at any point and run again, the commands that change a run finish what the first call began:
  handback writes task files whole, sweep and recover leave a half-handed-back claim to handback and
  release the dependents an earlier release left, retire and relaunch give the same chip number, and a
  relaunch run again after it resumed the fleet does not pause it again, a retire of an idle worker is
  completed, `finish` writes its marker with the branch in one step, `worktree --create` makes a
  half-created tree again rather than handing it out, `clean` names a half-removed one, and `fixqueue`
  puts its queue in place whole. `cleared` removes the top-level operator line however it is cased.
  `merge` keeps two chips' findings apart when both chose the same `id`, a served pane walk is no longer
  handed to a replacement as an unanswered question, and `sweep` releases a walk claimed with no owner.
  `merge` no longer reads `clusters.jsonl` back as a chip's findings; `fleet-gate.mjs asks` lists the
  decisions taken without asking even when no question was filed, and `decide` refuses a run directory
  that does not exist; `fleet-retro` reads the transcripts under `CLAUDE_CONFIG_DIR`.
- **An answer reaches only its own question**: `answer` refuses an id with no question in `ask/` (it used
  to write it anyway, and the next `ask` that took that number read the stale answer as its reply), and
  `ask` skips a number an answer already holds; an id with a path in it (`../ask/05-1`) is refused instead
  of written over the question. `handback` of a pane host puts its walk back to pending, and a retiring
  host is retired only once it has served the walk it holds and takes no new one meanwhile. A host that
  cannot serve a walk (a blind pane, its subagent gone) gives it back with `pane-serve ... --release`
  instead of holding it to the lease, and `drained` no longer finishes a host with a walk unserved.
  `recover` names a dead host's walk as held and `--release` puts it back to pending (unless another
  session of that chip can still be resumed); `retire` no longer
  takes a host waiting on a model switch for idle while its walk runs; and every handback (relaunch,
  recover, retire) writes the questions and walks its chip still waits on into `.retired` as `unanswered:`.
- **Hook commands quote the run path**: the commands the memory and contract hooks print broke on a
  project path with a space.
- **The contract gate guards both ends of a name**: a YAML key (`server.port:`) was never protected, since
  the colon after it counted as part of a longer name; a prefix (`/status` -> `/v1/status`, `cache.ttl` ->
  `app.cache.ttl`) and an event's dotted suffix (`order.created.v2`) went through; a decision or a question
  about a longer name (`/api/users/:id`) let a shorter one (`/api/users`) go; and moving a route within a
  CRLF file was blocked as its removal. A name ending a sentence (`Moving /api/x.`) is still that name,
  while `/api/x.{format}` is another; a route inside a full URL and an event after a namespace
  (`topic:order.created`) are still counted. Still not gated: an edit made through Bash (`sed -i`), and
  environment variables, which `surface` does not list.
- **The memory hook knows the usual spellings of a whole run**: `npm run typecheck`, `pnpm typecheck`,
  `npm t`, `tsc -p .` (to tsc a root `-p` is the whole project), `tsc --noEmit 2>&1 | tail` and a run given
  `--config ./vitest.config.ts` (a config file is no scope) all went through on a full machine. A package
  (`tsc -p packages/a/tsconfig.json`) or a workspace (`npm test -w a`) is a scope, while jest's `-w 2`
  after `--` is not; a runner's name inside a commit message (`git commit -m "fix; npm t"`) runs nothing,
  while one inside `bash -c "..."` or `echo "$(npm test)"` still counts (a `git commit -m "$(cat <<'EOF'`
  message does not); and a `test:watch` script is a watcher, not a run.
- **`CLAUDE_CONFIG_DIR` is honoured for the plugin's own install**: the installed version (the watch's
  WORKER PLUGIN line, `retire`'s older-plugin check) and the scripts found beside an install were read from
  `~/.claude` whatever the config dir, so a host with another config dir compared workers against another
  install's version. Without `CLAUDE_CONFIG_DIR`, every fleet script and hook now takes the OS home as the
  host does: the CLI used Git Bash's `$HOME` and the hooks `USERPROFILE`, so a pause marker could land
  where the guard hook never looked. `recover` finds transcripts under the same directory. The shell
  snippets in the docs still say `$HOME`, which is the same folder unless HOME was set by hand.
- **The gate's root task starts where its members do**: `cluster --queue` copies the `base:` its members
  share into the root task; without it the root was cut from whatever branch the main checkout stood on.
- **Findings in Russian stay apart**: `merge` kept only ASCII letters of `observed` for its dedupe key, so
  every all-Cyrillic finding of one area collapsed into one backlog row and one fix task. TORN LINES names
  the line an editor shows (blank lines were dropped before numbering), `summary` totals count a chip file
  with no last newline as its row does, and `fleet-retro --dir <path> <run>` takes the run, not the path.
  `summary` has one row per worker, a pane host or a retired worker with no findings file included (their
  tasks were in the totals and missing from the rows), a row counts findings as the totals do (an
  `unreached` line is none), and `find` takes a short `file:line` (`a.txt:1`, `a.ts:10:5`, `a.ts#L10`) as
  evidence, as the protocol says.
- **The fix gate no longer counts the reproduction's own output as the fix**: `prove` records the content
  of the whole checkout (a git tree id, through a copy of the index) just before and just after its
  command, and `check` wants a path that differs between the red run's end and the green run's start AND
  was changed between runs. A log, snapshot or coverage file the command writes no longer passes as a fix
  (nor a flaky second `after`), nor does a fix reverted before the green run or a commit of nothing new; a
  fix in a file the command also rewrites (a formatter) still proves. `prove` run from a subdirectory sees
  the whole checkout, a run directory below the top (`app/.fleet`) is left out like `.fleet`, two proves on
  one claim at once are refused (a killed prove's lock is taken over by its pid), records from two gate
  versions are refused rather than compared, a green on a commit that does not grow from the red one's is
  refused, a file git cannot read (held open by another process) is named and left out instead of losing
  the whole tree, PROVEN names the paths that changed between runs, the refusal names what the gate cannot
  see (ignored files, the inside of a submodule), and `prove` outside a git checkout refuses. `fleet-load` reads `-w` from the program node runs (past node's own
  flags and `npx`/`pnpm exec`), not from any word in the line: `tsc -w` and `vitest -w` are watchers, while
  jest's `-w 2` (--maxWorkers) is a whole suite again, so the memory hook's one-full-run refusal sees it,
  and neither a `jest` folder in the path nor pnpm's own `-w` decides it.
- **Task ids and chip ids stay names**: `cleared ../../x` rewrote a file outside the run; it and `file` now
  refuse such ids, and `file` also refuses ids no git branch can carry (`a..b`, `c.`, `x.lock`). Every
  worker command refuses a chip id that is not a plain name (`drained <run> ../esc` wrote `esc.done`
  beside the run).
- **Trees and canvases**: `unlink` works on a tree that lost its `.git` (it asked the main checkout and
  refused, though `clean` told the operator to run it); `worktree` refuses a chip id that is a path
  (`../FINISHED` wrote the run's landed marker); `fleet-canvas plain` on `Cart.DC.html` no longer writes over
  the artboard, and `stamp` writes a `$'` in a title as text instead of copying the page into the block.
- **The watch announces a worker blind a second time**: `.waiting` was announced once per run, so a pane
  worker that went blind again sat unseen; and the stall report now lists the markers. It no longer calls
  the run complete while a retire's replacement has not started (the count of workers was refreshed once a
  minute, after the old worker's `.retired` had already landed) or while the run is paused, which is where
  a relaunch stands after handing its workers back and before their replacements exist.
- **A pane worker can take its one repo task again** while its browser subagent runs, as docs/LANES.md
  has said all along: `next` had refused any second claim since 1.5.x. Exit 2 HOLDING is documented, and
  `drained` refuses the same way instead of writing `.done` over an open claim, and names a task a
  finished chip still claims instead of sending the worker back to `next`. A chip clicked twice no longer
  runs two sessions on one task: the second live session as that chip is refused as CHIP TAKEN, and when
  both sessions' first calls overlapped, the one that registered first keeps the chip (each used to refuse
  the other for good, leaving any claim it had made open). relaunch
  offers no worker whose replacement has started, never takes a number a brief file holds, and says when
  a chip it prints was offered before; `recover` counts a retired chip as landed, and `recover --release`
  retires every dead queue chip (holding a claim or not, `.waiting` left or not), so the watch does not
  wait on it, and points a dead brief worker at the relaunch that re-offers its brief; a pause no longer
  lets the next sweep take a pane walk in progress, and counts its host as holding work; `handback` of such a
  chip still commits its tree. A session record left by a killed chat does not hold its chip (its pid
  must be alive, started after boot, and on Windows the very process that wrote it), and the
  coordinator is never refused as CHIP TAKEN.
- **The self-test proves the shipped `.mjs` without the compiler too**: the build records a hash of every
  source and output in `src/build.sha256`, and a source edited without a rebuild fails the run. Cases
  that stayed green with the behaviour broken were fixed: a hook's exit code is read from the start of its
  output (the "0 " in "30 s from now" passed for it), payloads reach node as typed (Git Bash had rewritten
  "/api/..." and "HOME=/x" into paths), and checks that only looked for an absent word now also look for
  what must be there.

## makarasty 1.5.14, makarasty-tools 1.5.7 — 2026-10-08

Fewer clicks and questions per worker, and nothing left running after a chat closes.

- **A queue worker past its context mark is replaced unasked, without a pause.** The watch names
  `fleet.sh retire NN`; the coordinator runs it and offers the replacement chip, with the same lane and
  model wish. The worker finishes its task and leaves at its next claim: `handback` commits its tree, its
  unanswered questions are written into `.retired`, and a hook now lets a retired worker close its tabs and
  preview servers. A second `retire` offers nothing again, the chip number is taken atomically, a lane with
  nothing left gets no replacement, an unclicked replacement is named after ten minutes, and a worker on an
  older plugin or a brief worker still goes through the one relaunch ask.
- **Leaks from closed chats are found and ended.** `fleet-load --leftovers` now names a shell a Claude Code
  chat started whose parent is gone, at least ten minutes old, with what runs under it (wake loops, `find`,
  polling scripts), and `--kill` ends it, children first; the watch prints a `LEFTOVER` line once per process
  and the coordinator kills unasked. A tree that serves something - a dev server, an `http.server`, any pid
  holding a listening port - is never ended unasked: it comes as `LEFTOVER, ASK THE OPERATOR`. The watch
  ends itself before its monitor's timeout and when the coordinator's chat is gone; a worker's pause,
  memory and queue wake loops end when their chat's session record is gone [M35].
- **Effort.** `chips` refuses `--effort max`; `docs/MODELS.md` holds the operator's policy: `high` by
  default, `medium` for plain work, `xhigh` for the hardest lanes, ultracode for one task that needs more.
- **Faster workers, same evidence.** A worker batches every read that does not depend on the last one into
  one turn, splits a task with three or more independent items across subagents, and hands each subagent the
  files, ranges and test command it already found: 87-89% of a measured run's turns made one tool call,
  nearly half of them a single read at 3.6-5.0 s of model time each, and a delegated subagent took a median
  4.5 minutes to its first edit [M36].
- **A paused worker woken by the app's "The app was quit while you were working" re-arms its wake loop and
  ends with one line**, without gating its pane or asking the operator anything; the coordinator reads the
  same message as a restart and wakes its workers (`fleet-resume`, step 0).
- **Upgrading mid-run no longer relaunches the whole fleet.** `next` stamps the plugin version each worker
  claims on. A worker keeps the `fleet.sh` path it resolved at its start, so after `claude plugin update` and a
  restart `WORKER PLUGIN` has the coordinator message it to invoke `fleet-run` again, and only a worker that
  then claims on the old version (`STILL ON`) goes to the relaunch ask; the restart wake message does the same.
  `retire` and the `WORKER CONTEXT` line send a worker older than 1.5.14 to the relaunch ask, `relaunch`
  never reuses a replacement that `retire` marked `none` or that already started, versions compare without
  `sort -V`, and `--leftovers` also knows zsh shells.
- `next` skips the memory census when free memory is plainly above the line (0.8 s per claim), and workers
  read with the `Read` and `Grep` tools where offered: 0.02 s against 0.5-0.9 s for a Bash read [M36].
- **`/makarasty:fleet-analyze <run-id>`** answers "how did the fleet work", "why so slow", "where did the
  tokens go" in under a second, from the run directory and the transcripts, with no model turns spent on
  parsing: task time split into model, tests, tools, browser, operator waits and outages; one-tool turns,
  read streaks, re-reads; subagents and their time to first edit; cache rewrites after idle; tokens and a
  list-price cost per worker, parent and subagents; the slowest tasks; recommendations tied to the numbers.
  It is the plugin's first TypeScript script: `node` runs it directly from 22.18, `tsc -p scripts` checks it,
  and the selftest runs both.
- **Three new tools.** `/makarasty-tools:game <game>` reads the hardware, disks, drivers and the game's install,
  proposes changes each with a source and an undo, has a red team try to disprove them, and reports what
  survived in a few plain lines. `/makarasty-tools:update` does the same for what is out of date: apps,
  runtimes, Claude Code and its plugins, other agent CLIs, drivers. Both apply only the items the operator
  says yes to, into standard install paths, record them in `~/.claude/makarasty/upkeep.json`, and leave
  Windows system settings and drivers to the operator with exact steps. `/makarasty-tools:cleanup` finds what
  the machine carries for nobody - processes ended chats left running, runaway background logs and scratch
  folders of ended sessions (20 GB on the machine it was tried on), stale worktrees, caches - ends processes
  on a yes and gives the commands for files; "почисти за собой" stops only what the current chat started.
- The watch counts chips that started after it was armed, and counts a chip once however many markers it has;
  collection treats a retired chip as finished.

## makarasty 1.5.13 — 2026-10-08

The coordinator now sets each worker's model, and a restart no longer reads as a running fleet.

- **The coordinator switches workers' models.** The desktop app's `set_session_model` and
  `set_session_effort` change another session from its next turn. `fleet.sh chips ... --model <id>
  --effort <level>` records what each worker should run; `whoami` exits 10 when the session runs something
  else, the worker ends its turn, the watch prints `WORKER MODEL NN`, and the coordinator switches it and
  messages it on; the watch repeats the line every ten minutes while the worker waits. The same mismatch
  twice means the switch did not take: the worker goes on and the coordinator is told once, so a declined
  card cannot loop. `chips` takes only a full model id, keeps a wish across a re-offer, and drops it with
  `--model none`; `next` hands nothing to a worker with a switch pending. On 2026-10-08 four chips started
  on Sonnet because `/model` had been flipped just before the click [M35]. `docs/MODELS.md`, "Switching a
  worker", is the one place this is written down.
- **A pane worker keeps its pane open for the whole run.** The memory hook, `next` on a full machine and
  `drained` told it to close the pane; closing the last tab closes it, and only the operator can put it
  back on screen. On 2026-10-08 worker 05 closed it twice and sat blind for 58 minutes waiting for the
  operator. Memory now comes back by swapping the heavy tab for an empty one.
- **Back from a restart, the coordinator wakes every worker by message before it re-arms the watch.** Claim
  files survive a restart and make a stopped run look alive. `fleet-resume` step 0 messages every worker
  the app still lists, with its own wording for a brief worker, and keeps `claude -r` for the ones it does
  not. An expiry of the watch is not a restart and wakes nobody; a paused or landed run is not woken.
- `next` hands out nothing once the run has landed (exit 9) and sends a brief worker back to its brief, so a
  late message cannot start a task after collection or end a brief early.

## makarasty 1.5.12 — 2026-10-06

The second red-team round on 1.5.10 and 1.5.11, plus one rule from the live run.

- **Every question to the operator is an `AskUserQuestion`**, with a push notification first, never a line
  in the coordinator's reply, and it stays under open questions in `STATE.md` until answered: a question
  typed into the chat scrolled away between two merges.
- A `cleared` task wakes the worker waiting on exit 7 (`tasks/cleared/`), and exit 7, `drained` and `landed`
  say when a task waits on the operator; `operator: none`, `N/A` or `done` in any case owe nothing.
- `--leftovers --kill` ends only an orphaned test run or typecheck whose tree used no CPU over a five-second
  second look, by the pids it checked; a reused pid no longer loops the walk.
- The watch's stall block shows the operator, bottleneck and wait-for-ever sections; `stranded` reads branch
  names that a tag shadows; `file` refuses a frontmatter with no closing `---` and names the lane it read; an
  unreadable plugin version is said to be unreadable rather than older or newer.

## makarasty 1.5.11, makarasty-tools 1.5.6 — 2026-10-06

Worker 20 of the 2026-10-05 build stopped at 420 K of a million-token window, calling it "the coordinator's
400K retire threshold". There was no such threshold: eighteen hours earlier a coordinator had broadcast
"workers 01-05 and 11-13 retire, your context is past 400K", and every worker reads the whole broadcast.

- **A worker never stops for context on its own** below 850 K; a reminder's number or a broadcast order
  naming other chips is not its own. The coordinator's watch asks the operator at 700 K, and a relaunch
  reaches the worker as "retired".
- **`fleet.sh broadcast` stamps each entry with its time** and warns when one carries a retire order;
  `fleet-plan` keeps orders for named chips out of the broadcast and has the coordinator tell a worker that
  stopped early to carry on.
- **The general handoff reminder first fires at 700 K** (makarasty-tools 1.5.6), not 600 K: below that is
  ordinary context on a large project, and 700 K is where the operator draws the yellow line.

## makarasty 1.5.10, makarasty-tools 1.5.5 — 2026-10-06

What the rest of the 2026-10-05 build showed, read from its run directory and its 24 chats: 200 of 234
tasks done in 20.9 hours, seven coordinators in a row, and a third of the tasks fix tasks.

- **No handoff reminder in a fleet chat, and 600 K elsewhere.** Three of the six coordinator handoffs came
  from the old 300 K mark (700 K since 1.5.9); the general 400 K reminder made one coordinator offer a
  handoff twelve times, workers offered too, and one coordinator handed off at 448 K unasked. `fleet.sh`
  now records every coordinator and worker session in `makarasty/fleet-sessions/`, and the reminder says
  nothing there. A record whose run has `FINISHED`, is gone, or was not rewritten for two days (the watch
  rewrites the coordinator's every minute) is dropped and the reminder comes back; `landed` removes the
  run's records. Everywhere else it first fires at 600 K, not 400 K (`MAKARASTY_HANDOFF_AT` still moves
  it): on 1M-context models it came too often.
- **Waiting on the operator is a state, and `status` names what the queue waits on.** A task with
  `operator: <what>` is asked at launch, held by `next` until `fleet.sh cleared <run> <id>`, and listed
  under `== waiting on the operator`; `== bottlenecks` lists a task free to start that holds three or more
  open tasks behind it, and `== waits for ever` an `after:` naming nothing filed or done. Every remaining
  plan task had sat about two hours behind one permissions task, closing 8 and then 4 tasks an hour.
- **`fleet.sh file <run> <id>`** files one task from stdin: refused, with the reason, when it is not UTF-8,
  has no frontmatter, names a lane other than pane, repo or verify, disagrees with its `task-id:`, or reuses
  an id; a byte order mark is dropped, and an `after:` naming nothing filed yet is noted. `status` runs the
  same checks over task files written by hand. A hand-made filing script had lost two tasks behind a failed
  `&&` and broken a third with cp1252.
- **`fleet.sh stranded <run>`** lists done tasks whose branch holds commits the integration branch lacks,
  `STRANDED` when they came after the branch was merged: certain from the tip `finish` now records, read
  from the merge commit's message for older markers, and a marker with no branch line is matched by task
  id. `landed` repeats those, or says the check could not run. Three such commits had needed a recovery
  task; on the live run it found three more.
- **Old workers are found and replaced without being asked.** `whoami` records the plugin version; `status`
  says `OTHER PLUGIN` (older or newer) or `never ran whoami`, the watch prints `WORKER PLUGIN NN` for a worker
  on an older makarasty than the installed one, and the coordinator puts it in the one relaunch ask and
  offers the fresh chips. `pause` names holders whose hooks cannot hold them. 137 of 200 done markers had
  come from 1.5.2 workers, and the operator had to ask the coordinator to look.
- **`fleet.sh procs <run> [--kill]`** (`fleet-load.mjs --leftovers`) lists test runs and typechecks whose
  chat or shell is gone, and kills only those that sit idle (no CPU over a five-second second look); an orphaned dev server, watcher or emulator is listed and
  left to the operator. A worker stops every run, server and background shell it started before `finish`.
  The build's machine ran out of memory with leftovers nobody owned.
- **`status` starts with `== now`**, the machine's clock, and `STATE.md` entries are stamped from it: one
  coordinator wrote "~13:00" on a snapshot taken at 11:10.
- A worker's own review before `finish` checks `answers/00-broadcast.md`'s recurring misses one by one.
- `fleet-plan`'s relaunch procedure moved to `docs/RELAUNCH.md`, keeping the command under 500 lines.

## makarasty 1.5.9, makarasty-tools 1.5.4 — 2026-10-06

A pause that stops a fleet, and a relaunch in place of a chain of handoff chips. On the 2026-10-05 build the
operator said "pause" and the workers kept "wrapping up" for a long time; the coordinator then handed off by
chip at 300 K, and the next one again, each hop losing what lived only in its context.

- **`/makarasty:fleet-pause <run> [off] [reason]`** and `fleet.sh pause|resume|paused`. A worker gets 30 s
  (`pause_grace_seconds`) from its first call after the pause to finish the step in hand, commit work in
  progress and stop its subagents and background shells; then the hooks refuse everything but git,
  `fleet.sh` and the wake loop. New subagents are refused from the first second, a subagent's own calls
  after the grace. `next`/`drained` exit 8 while paused; the abort clock stands still; `status` and the watch
  name workers with no ack yet and, past 150 s, the ones still working.
- **`fleet.sh contexts`** lists the context of the coordinator and of every worker; the watch prints
  `WORKER CONTEXT` lines as well as `COORDINATOR CONTEXT`.
- **Context marks moved up** at the operator's word: the coordinator asks at 700 K and again at 800 K,
  workers at 700 K (`coordinator_handoff_k`, `worker_relaunch_k`); auto-compaction starts a little past 900 K.
  The coordinator hands reviews, merges, conflict resolution, `STATE.md` updates and every large read to
  subagents and keeps verdicts and decisions.
- **`fleet.sh relaunch`**, after one ask to the operator: pause, wait for acks, hand back the replaced
  workers' tasks (`<id>-r<n>` with `continue-from:`, `continued-from-chip:`, `handback-of:`; a dirty tree is
  committed as `wip: handed back`, a fix task's proof is carried over), retire them (exit 9; held by the hooks
  even after resume), then, once `STATE.md` is current, print the fresh worker chips and one coordinator chip
  (`resume --take-over`). `--keep-coordinator` replaces only workers and resumes at once.
- `/makarasty-tools:handoff` and the context reminder send a fleet coordinator to the relaunch instead.
- Every worker-side call that names its chip registers the session, so a worker on an assigned brief is
  held by the pause too and counted by `pause`, `status` and `relaunch` until its `.done`; a line refused for
  its shell syntax (a backtick or `$(` in a note) says so, and a line refused for its commands does not.
- Checked by three rounds of a Sonnet red team, the last an end-to-end run of pause, relaunch, take-over,
  a handed-back fix task and landing; self-test 702 checks.

## makarasty 1.5.8, makarasty-tools 1.5.3 — 2026-10-05

Everything else the 2026-10-05 build run got wrong, measured on that run while it was live.

- **The whole queue at launch, every lane's chips at launch.** `fleet-plan` files every wave up front and
  holds the order with `after:`; filing one wave at a time idled about a third of worker time and left
  Opus-only tasks unclaimed for nineteen minutes. `fleet.sh chips` records what it offered in `offered/`
  and ends with `STILL WITHOUT A WORKER` for any lane that has ready work and no chip; `status` repeats it.
- **Lanes are pane, repo and verify, never a model.** `chips` refuses any other lane, and `status` names a
  `needs:` that no worker can ever claim. An `opus` lane had left four idle Opus workers unable to take a
  waiting task. `model:` in a task is now documented as a wish: the operator's chip decides what runs.
- **What each worker really runs.** `fleet.sh whoami` records model and effort at the first claim and
  `status` lists every offered worker with it. The plan said Sonnet for 81 of 125 tasks; all seven
  workers were Opus.
- **The coordinator stops being the bottleneck.** `fleet-plan` 8b: review finished tasks through a
  subagent and read only its verdict, keep `STATE.md` current, hand off at a mark. The watch records
  whoever arms it as the coordinator and `fleet.sh ctx` prints `COORDINATOR CONTEXT <n>K` once per mark
  from that session's own transcript (`coordinator_handoff_k`, 300 K). That coordinator had reached 510 K
  at thirty percent of its plan.
- **Budgets from measurement.** `status` prints the median work time against the median budget once
  three tasks are done, and says `BUDGETS TOO LOOSE` when no abort clock could ever fire (four minutes of
  work against budgets of 45 to 150).
- **One commit, one review, before a code task is finished.** `fleet-run` step 5: the worker commits on
  `fleet/<chip>/<task-id>`, a subagent at the task's `verdict-model` (its own tier when the task has none)
  reviews that branch against its base, the worker fixes what shows an input, lists the rest as unreached,
  and finishes. `fleet.sh finish <run> <chip> <task-id> [branch]` writes `branch <name>` into the done
  marker so the coordinator knows what to merge (a second `finish` without a branch keeps that line, and a
  branch that does not resolve is warned about). Twelve of the first 33 tasks came back as fix tasks.
  `fleet-plan` 8b: a worker-reviewed task gets a short verdict review, not a second full one.
- **`fleet.sh worktree <run> <chip> --create [base]`** (the worker passes the `base:` of its first task) makes the worker's tree under
  `.claude/worktrees/`, excludes that directory locally, links every `node_modules` up to three levels
  deep (monorepo `apps/web/node_modules` included; it warns when a link fails), and registers it. The base
  defaults to the main checkout's current branch; a tree whose directory was deleted is pruned and made
  again, not "reused". Chips had opened in the main checkout and a coordinator hand-wrote trees at
  `C:/wtRM01..05`, which nothing could register or clean. `clean` now removes a detached tree whose commit
  a branch already holds, and no longer prints `branch -d HEAD`.
- **Screens are checked where they can be seen.** A build worker's pane shows the main checkout, not its
  worktree; `fleet-run` says so, and `fleet-plan` files screen checks as `needs: pane` tasks against the
  integration checkout, now defined (the worktree where the coordinator merges, with its own dev server),
  each carrying `origin: <url>`. A worker that must see its own screens, a design task, serves its own
  tree on a free port. A look a build worker cannot take is filed as `ask/<chip>-<n>.md`, which the watch
  surfaces; a line in its notes was read by nobody.
- **A chip is an offer, and a rule that names fleets does not cancel it.** The 1.5.7 fix for the coordinator that offered
  paste lines was itself beaten by the project rule it was written against: "unless a project rule
  names fleets" let a "never a fleet worker" rule win. `fleet-plan` and the `fleet.sh chips` trailer now
  say a chip is declined with one click, so every one is offered, and a rule that seems to forbid them is
  quoted to the operator in the same turn. `fleet-run`: a project rule about the tree wins over the protocol
  and one about channels loses to it; a rule that forbids a tree-side protocol step is obeyed, filed in
  `ask/` naming both rules, and the worker takes the next task. "No commit without asking" is overridden for
  the worker's own task branch only. Near its context limit a worker finishes or hands the task back,
  never a chip.
- **`chips` is strict.** It refuses an empty, reversed or non-numeric range, a worker number below 1, and a number already offered
  under a different lane, records `brief` for a brief worker, and prints the browser-pane sentence only for
  lane `pane`. `lane_gaps` ignores a chip whose worker already wrote `.done` or `.blocked`; `drained`
  refuses to finish (exit 5) while a ready task has a `needs:` no worker can claim, and `next` says so too.
  `status` exits 0 whenever it printed its report.
- **Every worker command takes the run's absolute path.** `fleet-run` defines one `$r` and uses it in every
  command and in the wake loop; a relative `.fleet/<run>` that does not exist under the cwd resolves
  against the main checkout in `fleet.sh`, and the hooks print an absolute run path from a worktree.
  `fleet-run` also tests for a worktree with absolute `git rev-parse` paths, unlinks the registered path
  (not `$(pwd)`), and defers pushing to the project's rules.
- **The watch is fixed where it was wrong.** A service URL is no longer a regex: `http://[::1]:5173` is
  removed from the down list and reports `SERVICE BACK`. The loop builds `svc` from one fixed `FLEET.md`
  line, `- Services: <url> (start: <how>|operator); ...`, which `fleet-init` writes, and `start:` decides
  whether the coordinator restarts a service or tells the operator; only a URL before an item's
  `(start: ...)` is probed, and an empty list prints `WATCH: no '- Services:' line in FLEET.md, services are
  not being checked` (`fleet-init` converts an old-format line). From a worktree it finds the run and
  `FLEET.md` in the main checkout; where neither exists it prints `NO RUN DIR` and exits, and its stall
  report ends with the lanes that have work and no worker.
  Tasks may carry `origin:` and `verdict-model:`, documented in `PROTOCOL.md`.
- **A handoff into a run under way does not re-offer chips.** `handoff`: read `STATE.md`, re-arm
  `fleet-wait`, resume only if the worker chats are gone, and name `opus` for a fleet coordinator. The
  outgoing coordinator refreshes `STATE.md` and stops its own watch (`TaskStop`) before it offers the chip:
  two watches share `.watch-seen`, and the old one swallowed the events. `STATE.md` now holds what a
  re-arm needs (plan path, run dir, worker count, chips by lane, integration checkout and URL, extra
  watched URLs, queue-open, merges, reviews, fix tasks, decisions, pane check tasks); the handoff names
  `fleet-plan`'s command file as the fallback for a chat that started before the plugin update.
- **A task builds on what it waits for.** `after:` waits for the done marker, not for the coordinator's
  merge, so a code task now carries `base: <integration branch>` (`PROTOCOL.md`), its branch is cut from
  that, and the worker merges each predecessor's `branch <name>` (from the done marker) into it when it is
  not in the base yet. A `needs: pane` check task first confirms the build branch is in the integration
  checkout and otherwise files an `ask/` and takes another task.
- **`fleet-login [origin]`** logs in at the origin it is given (a task's `origin:` or the worker's own
  served URL) instead of `FLEET.md`'s; a refusal from the app's auth or CORS allow-list on a new port is an
  `ask/`. A `design` task is `needs: pane` and serves its own worktree from a background dev server on a
  free port, `preview_start` by url.
- **A fix is proved in its own tree.** `prove` hashes the cwd and `--create` leaves it in the main
  checkout, so `fleet-run` runs both calls and the scoped tests with `cd` into the worktree; before and after
  were the same tree and `finish` said NOT PROVEN. `FLEET_REFUTED` is never the way past that.
- **A task's `model:` is met by a spawn.** A worker below a task's tier delegates the task to one `Agent` at
  that tier; `fleet-design` and `fleet-call` name the model for every chip, and the coordinator tells the
  operator in the turn `status` shows a gap. An assigned brief that writes code records `branch
  fleet/<chip>/brief` in its notes, `unlink` now comes before `drained` writes `.done`, and `PULL.md`'s code
  blocks use the absolute `$r`.
- Budgets in `fleet-plan` and `PULL.md` now give a stated default for a first wave and say the run's own
  median replaces it. Every behaviour change above has a self-test check.
- **`clean` in the middle of a run.** A task branch merged into another local branch (the integration
  branch, before the owner lands it) counts as held, so its tree can be removed; the worker's merged
  `fleet/<chip>/*` task branches go with it by the safe `branch -d`. A tree unlinked before `drained` gets
  its links back from `worktree --create`. `chips` reports a `needs:` that is no lane as a task to fix, not
  a chip to offer. A pane check whose build is not merged yet is handed back with `finish` and re-filed by
  the coordinator, since a claim is never released. `fleet-plan` converts an old-format services line in
  `FLEET.md` before arming the watch, and makes the integration checkout with `worktree --create`.
- Checked by three rounds of a three-reviewer red team, each finding fixed and re-tested by the next round.
  Self-test: 423 checks.

## makarasty 1.5.7, makarasty-tools 1.5.2 — 2026-10-05

A coordinator that reached its run by handoff offered its workers as paste lines, not chips. It had never
loaded `fleet-plan` - the harness blocked it - so the chip rules were not in its context, and a project
memory rule written about chip hygiene ("chips only for one real defect, never a fleet worker") decided
instead. When the operator asked, it offered four chips titled `Fleet worker 02: ...`, which no
`fleet <run-id> NN` lookup finds, pointing at a cached `fleet-run` two versions old.

- **`fleet.sh chips <run-dir> <NN>[-<NN>] [lane]`** prints each worker's `spawn_task` title and prompt:
  the `fleet <run-id> NN` title, the run's absolute path, and the path of the `fleet-run` actually
  installed. `fleet-plan`, `fleet-resume`, `fleet-design` and `fleet-call` take chips from it rather than
  retyping a template. Six self-test checks.
- **`fleet-plan` no longer carries `disable-model-invocation`.** A chat told "launch the fleet", or made a
  coordinator by handoff, can now load it. It writes files and offers chips; nothing is spent until the
  operator clicks one. A plan that already exists skips the interview.
- **Project rules and the protocol, split in writing** (`fleet-plan`, `fleet-run`): the project decides what
  workers build and touch; the fleet decides how they launch, ask and hand work back, unless a project rule
  names fleets. A rule that forbids a protocol step outright goes to `ask/`, not into a silent choice.
- **The watch checks the services.** `fleet-wait`'s loop takes the run's service URLs from `FLEET.md` and
  prints `SERVICE DOWN` once when one refuses connections, `SERVICE BACK` when it returns; the coordinator
  restarts it or tells the operator in that turn. The functions emulator died twice during one run and
  nobody in the fleet noticed.
- **A blind pane is asked about, by anyone.** `BROWSER.md`: the coordinator too asks the operator to open
  its pane in the same turn, with a push notification, rather than recording the check as a debt.
  `fleet-plan`: screen checks in a build go to `needs: pane` tasks, not to the coordinator.
- **`handoff`**: when the next chat is to run a fleet, its first step is `/makarasty:fleet-plan` or
  `fleet.sh chips`, not a launch rebuilt from the docs.

## makarasty 1.5.5 — 2026-10-04

- **`fleet-retro.mjs` counts a turn once.** The host writes one transcript line per content block and
  repeats the message's usage on each line. The script counted lines, so turns, output and cache reads came
  out 1.5 to 1.9 times high. On one nine-worker run: 3,276 turns became 2,099 and
  1,027 M cache reads became 688 M. Tool-call counts, lanes, pane minutes and minutes after done were right
  and have not changed.
- **`docs/RUNS.md`**: a selection of real runs from two projects, a private web app and the public
  Essentials plugin, each with its setup, results, failures and approximate cost at API list prices,
  counted once per message, and checked by a red-team pass against the run directories. The README's
  cost section is now a summary of it.
- **Corrections to the ledger.** M02 said the first eight-worker run filed 94 findings nobody could have
  observed; its own analysis shows the gate caught all eight blind panes and the findings came after a
  live reading. The README's 311 M cached and 8.3 M non-cached for that run were per-line counts; per
  message they are 163.8 M and 4.21 M, also fixed in `MODELS.md`. M24, M30 and the pull-run appendix carry
  a recount note. `SWEEPS.md` and M10 no longer carry details specific to the private project.

## makarasty 1.5.4, makarasty-tools 1.5.1 — 2026-10-02

The first public release. No rule, threshold, command or exit code changed.

- **README rewritten** for a reader who has never seen the plugin: what each plugin does, install,
  requirements, a quick start, the commands, how a fleet works, what it may delete, the known limits.
  The release-by-release history that lived in it is here.
- **A style pass over every document, command, agent brief and skill.** Filler, decorative repetition and
  sentences that took two reads were rewritten; two checking passes compared every hunk with the previous
  text and restored six places where a rewording had changed a claim.
- **Examples from a real project replaced** with neutral ones: a shipping carrier instead of the original
  vendor, `Acme` as the canvas title, a generic home path in `docs/SAFETY.md`. The self-test and the
  `script-speaks-only-facts` eval use the new example and test the same thing.
- **Manifests** have shorter descriptions and carry `homepage`, `repository`, `license` and `keywords`.

## makarasty-tools 1.5.0, makarasty 1.5.3 — 2026-10-02

Read from 6,793 prompts typed by hand across 1,411 chats (2026-06-28 to 2026-10-01). The commands below
replace instructions that were being retyped, and the hook answers the limit that actually binds: over
2026-09, 208 of 533 chats passed 400k tokens of context and 94 passed 600k, the size at which a chat stops
being worked in.

- **`/makarasty-tools:handoff`.** "Hand this to another chat, offer it as a chip" was typed in 64 chats and
  "read the other chat's history" in 97. The command writes a handoff file outside the repository, offers
  the next chat as a chip whose prompt carries this chat's id, so the next chat can read this one with
  `list_events` or ask it with `SendMessage`, and stops. `from <chat>` is the receiving half: read the
  other chat, check its "done" against the repository, continue. A handoff skill from a skill pack was
  invoked 9 times; it saved a document and stopped there.
- **A context hook.** `tools/hooks/context.mjs` reads the last main-chain usage from the transcript tail on
  each prompt and, at 400k and every 150k above, tells the chat to offer a handoff in one line. A
  `/compact` re-arms it. About 50 ms per prompt, the cost of a node start, measured equal to a shell start
  on this machine.
- **`/makarasty-tools:hold`**, the codeword mode: "молчи, пока не скажу абрикос" appeared in about 30
  chats. Items are collected one line each, then fixed grouped by shared component.
- **`/makarasty-tools:explain`**: "простым языком на русском" in 187 chats, and "too long, too formal" as
  the most repeated correction. A fixed answer shape, with each claim checked before it is said.
- **`review --loop`** fixes and re-reviews until a round finds nothing, at most three rounds, and accepts a
  directory. On a split review the finders run on Sonnet and the verify pass judges: "Sonnet agents for review, Opus checks their
  findings" was retyped in dozens of chats.
- **`ship` reads the other chats in the checkout first**: a file a still-running chat is editing stays out
  of every commit, and `mine` commits only this chat's files. It follows the repository's own update-log
  format and reads the last two entries. "Учти параллельную работу" was retyped in about 34 chats.
- **`fleet-login`** triggers on "залогинься", and takes credentials from the runbook, never from the chat:
  a password typed into a prompt stays in that chat's transcript on disk.

Then a red team: six Sonnet agents, two reading Anthropic's skill, hook and plugin docs and open-source
analogs, four running the commands against throwaway repositories, transcripts and a dry-run notifier.
About 90 findings; the ones that held were fixed, each fix re-checked by a second Sonnet pass.

- **`commit` committed another chat's staged file.** A bare `git commit` takes the whole index, which
  parallel chats share. It now commits by path (`git commit -F - -- <paths>`), checks attribution only on
  the commit it just made, amends only that commit while unpushed (`--amend --only`), and stops on a merge,
  rebase or detached HEAD instead of committing into it. `allowed-tools` is `Bash(git:*)`, not all of Bash.
- **`ship` could push straight to a protected main and loop on the rejection.** A push rejection is now
  read: fetch-first pulls, a protected branch or GH006 stops and says to open a PR, no remote finishes
  locally. `all` previews each branch with `git merge-tree` (squash-merged branches are skipped, other
  authors' branches asked about), a merge with more than ten conflicts or a contradiction is aborted
  before asking, so a half-merge never sits in a shared checkout. `tag -f`, `stash`, `reset --hard`,
  `clean` and `worktree remove` are named as off limits, with the reason.
- **A handoff chip opens in a fresh worktree** with none of the uncommitted work. The new chat moves to
  the original checkout with `change_directory`; where it cannot, a binary patch of tracked and untracked
  changes, written through a temporary index so the real one is untouched, is applied on a branch at the
  recorded commit. A compacted source chat is read up to its summary instead of paging forever; the file
  name carries the session id; the file is grepped for secrets before the chip.
- **The context hook** reads back in 2 MB chunks up to 16 MB, so a screenshot in the last turn no longer
  hides the reading, and stays silent without spending its level when the prompt is itself a handoff.
- **`notify`**: a turn that leaves a background job or loop running is not "finished"; `--next` no longer
  goes live on a task notification; the public-ntfy guard parses the host (`www.ntfy.sh`, `:443` leaked the
  excerpt); bad URLs in the config are rejected without echoing them and error text is redacted; markers
  are written by rename; stale markers are pruned on every run and `SessionEnd clear` drops this chat's.
  130 selftest checks; 24 of them fail against the previous `notify.mjs`.
- **`review`** reads a branch or PR target from that ref, not the working tree; with no target, `--fix`
  and `--loop` edit only this chat's files; the loop fixes `bug` and `risk [high]` only; a written list of
  what is not a finding; finders get a brief, not the chat history; read-only `allowed-tools` again.
- **`say`** has a live mode (one to three lines, gist after) and a written mode that keeps digits and ids
  as they are; the sample no longer carries real-looking codes a model could copy.
- **`unslop`** has Russian triggers and a Russian tic list, applies to replies for people only, and gives
  way on length to a terse mode instead of fighting it.
- **The nine commands are skills now**, `tools/skills/<name>/SKILL.md`, the layout Anthropic's plugin
  reference recommends for new work; `commands/` is its older format. Names and invocation are unchanged.
- **`commit` and `ship` start with the repository's state already in the prompt**: `git status`, the
  branches, the remote and the recent log are injected with `!` lines when the skill loads, so the first
  look costs no tool calls. Measured on this machine with a probe skill under `claude -p`: the injected
  status reached the model on Windows.
- **After a `/compact` the chat is told where the full conversation still is.** A `SessionStart` hook with
  source `compact` names the transcript file, so a detail the summary dropped is searched for instead of
  guessed or asked again.
- **A chat that pauses on a background job now says so once** ("paused: 1 background job still running"),
  so a job that never ends, a dev server, no longer means silence. A later turn whose jobs were all there at
  the pause is the finish.
- **`hold`** handles stop, remove and edit by number, and counts the codeword only alone or at the end of
  a message; **`explain`** reports only this chat's work and drops the generic triggers.

## 1.5.0 — 2026-09-10

A run finds well and decides badly. Seventeen runs on one application and six on another say the first
half plainly: 7 findings of 2,851 carried neither a `file:line` nor a number, so the evidence contract
holds where it was put. The second half is three failures that all have one shape — a rule that lives in
prose while nothing on the path enforces it.

- **A fix now arrives with a reproduction that was run.** "A fix arrives with a reproduction that failed
  before it and passes after" has been in `MISSIONS.md` since the fix kind existed, and one fix run landed
  164 changes with nothing checking. `fleet-gate.mjs prove` runs the command rather than recording a claim
  about it, before the change and after, and writes the exit code, the commit and a digest of the working
  tree into the claim. `fleet.sh finish` refuses a `fix` or `root` task unless the first failed, the second
  passed, the command was the same one, and **the tree moved between them** — a dead build daemon on a real
  run returned `BUILD SUCCESSFUL, 0 failures` over a tree whose fix had been reverted, and only a forced
  rebuild found it. A `before` that passes is reported as a refutation, which is the cheapest good news a
  fix run gets: roughly 15 findings in every 100 end that way.
- **A cause several findings share is ruled on once, before any of them is patched.** The fix queue splits
  by file cluster so no two workers open one file, which is also why a shared seam never gets fixed: it
  belongs to somebody else. Measured on one project, a duplicated guard was named for consolidation in
  three separate run documents across three runs and deferred every time as "out of scope per the brief",
  while three modules had the same handle-discarding timer patched three times under a note saying a fourth
  would turn three patches into one helper. `fleet-gate.mjs cluster` writes a `kind: root` task per
  candidate shared cause and gates its members behind it on `after:`, the ordering the queue already
  enforces. The root is the one task in a fix queue allowed to edit files another task names, because
  everything reaching its seam is held while it runs. Refuting a candidate is a complete result and
  releases the members to be fixed on their own evidence.
- **Two ceilings, both from a real backlog, both in `calibration.json`.** Replayed against a 436-finding
  audit, the first shape produced one candidate 51 findings wide because they all touched a 5,000-line
  command file: gating fifty-one tasks behind one worker serialises a run and returns nothing the file
  split does not already give, so a candidate over six members is reported as a hotspot and gates nothing.
  A token more than 15% of a run mentions is the project's vocabulary — without that cut, `forEach` and
  `playerData` came out as candidate causes. Identifiers are read from the mechanism rather than from the
  whole finding for the same reason, and one file cited at two depths (`Timer.java` and
  `.../arc/util/Timer.java`) is one file. After both: 42 roots over 128 of 219 fix tasks, sized two to six.
- **An edit that drops a name something outside the repository reads is refused.** Three changes shipped
  from one project's runs with no question asked: two endpoints moved behind session authentication, so
  unauthenticated monitoring nobody in the run could see began getting 401; a history clear moved onto an
  event that also fires on a console `load`, so a restart plus an autosave load truncated history that had
  survived it; a detector deleted rather than repaired, whose rewritten config comment forced six servers
  to rewrite their configuration on next boot. All three were reasoned through carefully. The same runs asked
  86 questions and got 85 answers, so the operator was there throughout, and the gap was not taste. `hooks/fleet-contract.mjs` runs on `PreToolUse` and blocks an edit that removes a token listed in
  `.fleet/contract-surface.txt`, offering two ways past, both one line: file the `ask/`, or record the
  decision. `decisions.jsonl` is read out at landing. It is timid like `fleet-guard`: no fleet, no chip, or
  no surface file and it exits 0, and it raises a given name once per session, ever.
- **`fleet-gate.mjs surface`** generates that file from the tracked sources — routes, exported names,
  configuration keys, event names — and `fleet-init` now runs it and tells the operator to trim and commit
  it. The ignore rule for `.fleet/` changed shape with it: `.fleet/*` plus a negation, because git does not
  descend into an excluded directory and `.fleet/` on its own leaves the negation silently dead.
- **`fleet-gate.mjs asks`** prints every open question as one round with the recommendation its worker
  filed, and the decisions taken without asking underneath. What costs the operator is not the count but a
  question arriving alone in a chat they are not sitting in.

### Fourteen defects in `fleet.sh`, and what they had in common

Most of them were a guard that had never once fired, or one that fired on the wrong thing. The self-test
went from 167 cases to 282; 32 of the new ones fail against the old script.

- **One extra key turned the finding gate off.** An auxiliary line (`created`, `state_changed`) ran no
  checks at all and the `else` after it held every requirement, so
  `{"created":"note","severity":"blocker","area":"","observed":"","evidence":"","what":"x"}` was filed and
  exited 0 — an evidence-free blocker with the retired field name, straight into the backlog, because the
  merge routes on `severity` alone. Auxiliary lines have their own shape now: no `severity`, `created`
  needs `where`, `state_changed` needs `when`, and `what` is refused on every shape.
- **`unlink` refused itself, and so did worktree registration.** Both are documented as being run from
  inside the worktree, and the path guard treated a path containing the shell's working directory as
  unsafe — a path contains itself. That guard is the [M32] step, the one that stops `git worktree remove`
  from following a `node_modules` junction and emptying the main checkout, measured seven times out of
  seven. It had never succeeded once: across every run on this machine, worktrees registered came to zero.
  The predicate is right for a command that deletes a tree and wrong for two that do not, so those two now
  drop that term and `clean` keeps it. The self-test previously called `unlink` with an explicit path from
  the main checkout, which is why the documented path was the untested one.
- **The abort clock could never exit early**, for exactly the workers it guards. Its exit conditions were
  relative paths under `.fleet/`, and a worker that writes code sits in a git worktree where `.fleet/` is
  gitignored and therefore absent — so every clock ran its full term, up to twice the budget, and then woke
  a session that had finished hours before. Paths are absolute now, `.blocked` counts as an ending, and
  `<run>/FINISHED` is checked first and every round, so **one `landed` call ends every clock still armed
  anywhere on the machine**. The poll `drained` prints carries the same escape, which leaves nothing this
  plugin arms that a landing does not reach.
- **`landed` counted one chip twice.** A chip that wrote both `.blocked` and `.done` closed a two-worker
  run on its own, wrote `FINISHED`, and paged the operator's phone on that count.
- **The `verify` lane was claimable by nobody.** It is defined in `LANES.md`, `next` filtered on an exact
  match, and chips are only ever told `pane` or `repo` — so a verify task sat in the queue and `landed`
  then refused the run over a claim nobody could make. A repo worker takes it when no other verify task is
  held, and `next` says so. Stated in the code as what it is: a width, not a lock.
- **Without node, `sweep` reported health for a dead fleet.** The age helper returned empty, every claim
  read as zero minutes old, and the one instrument for a dead worker printed `no abandoned claims`.
  `recover --release` was worse: an empty quiet time sent every live chip down the resume branch. Those
  three refuse now rather than answer wrongly.
- **A pane walk that failed validation was unclaimable forever.** The claim directory stood, `pane-next`
  skipped it for every host, and the requester polled a result that was never coming; nothing swept
  `pane/running/`. A walk has no heartbeat, so it gets a lease instead — `pane_walk_lease_minutes`, a
  chosen 30, in `calibration.json`.
- **Releasing a task deadlocked its wave.** Every task whose `after:` named the released one waited on a
  done marker nobody would write. `--release` cascades now, transitively, skipping anything a worker holds.
- **`summary`'s rows and its totals read different globs**, so a run with a chip id like `cid-03` printed
  rows full of findings above a total of zero — and paged that zero to the phone.
- **A refused finding still created the chip's file**, so a worker whose first finding was rejected read
  afterwards as a chip that had found nothing rather than one that had never filed.
- Plus: `$run` unquoted in the two command strings printed for an operator to background, so a project path
  with a space armed a clock on the wrong directory; a `|| echo "  none"` that could never fire, because
  the pipeline's status was `sed`'s; and `cal` spawning an `ls` and a fresh `node` per constant lookup on
  the hottest path in the protocol. The calibration file is read once at startup now: `next` went from
  ~438 ms to ~320 ms per call, and `clock`, which is almost nothing but constant lookups, from 238 ms to
  146 ms.

### The two halves of the merge that could not disagree

`fleet-merge.mjs` refused to finish "if the sightings do not add up to the input or if a blocker present in
the input is absent from the output", and `fleet-collect.md` cited a 254-finding run as proof. The
sightings half was summed from the groups that had just been built out of the input, so it was `n === n`;
a merge sabotaged to write one row fewer than it grouped still reported every finding accounted for. It now
reads `backlog.jsonl` and `skipped.jsonl` back off disk, matches them to the chip files by finding id,
re-lists the directory so a `*.jsonl` it never opened fails the run, and removes what it generated when the
check fails, since `landed` gates on that file existing.

Three more, all of them silent:

- One worker's `skip_reason` took another worker's independently reproduced blocker out of the backlog with
  it, because the group's fate was read off whichever same-severity sighting loaded first. A group is
  skipped only when every sighting in it was, the strongest evidence is now the head, and skip reasons
  travel on the merged row.
- A chip id that was not a bare number — the register has held `cid-03` since 2026-09-03 — had every
  finding it filed dropped by the merge, which read only `NN.jsonl` while `fleet.sh find` writes for any
  chip string and prints `FILED`. Every `*.jsonl` is read now, and the files read and the files skipped are
  both named in the output.
- `fleet-retro.mjs` matched a session to a run by plain substring on its first message, so
  `2026-09-08-full-audit` collected every session of `fix-2026-09-08-full-audit`, and chip numbers that
  collide across runs were charged against the wrong completion marker. That is where a "1,935 minutes of
  session life after done" figure came from. The run id must match whole, the run's own register decides
  membership, and a session that cannot be attributed is left out and counted rather than guessed at.

### The reading path, halved

Every line on a mandatory path is paid on every run by every session, and the path had grown until
`fleet-run.md` demanded the pane be opened "before anything else you would read" with 1,381 lines mandated
above that paragraph.

| Path | Before | After |
|---|---|---|
| Worker, before its first task | 1,305 | 458 |
| Worker, pull mode, before its first claim | 1,715 | 868 |
| Worker, pane branch, whole run | 2,776 | 2,011 |
| Planner, before it can write a brief | 1,398 | 834 |
| Planner, pull mode with panes, whole run | 2,850 | 1,783 |

Pointers name a section rather than a file, `PROTOCOL.md`'s finding schema waits until findings are
written, `WORKTREES.md` until the tree is removed, and `BROWSER.md` until past the gate — with the gate
expression itself inlined, since that one line is what is needed first. The nine-line plugin-directory
preamble that stood at the top of nine command files is four lines now. Raw totals are flat; the path is
not.

Eight contradictions went with it, each one rule stated two incompatible ways: findings through
`fleet.sh find` or appended by hand (the gate wins everywhere — a hand-written line passes no check); who
writes `.done` (`drained` in pull mode, by hand only on an assigned brief, where there is no queue to
drain); three mutually exclusive end-of-turn states in one file; the pane ceiling as ten, five and two,
which are three different things and are now named as such; what the finding gate actually refuses,
rewritten from the code; a `while true` watch held up as a cautionary tale two files from the `while true`
watch this plugin supplies; a brief spec carrying a field only tasks use and missing two the queue parses;
and `fanout:`, kept with "no script reads this field" said out loud.

### Models: the knob that turned out to exist

`MODELS.md` said per-stage reasoning effort was "a knob that does not exist" and told planners to treat
effort as a session-wide dial. The first half is still true of the `Agent` tool's parameters; the
conclusion drawn from it was wrong. A subagent definition takes both `model:` and `effort:`, and effort is
the one nothing overrides per call — so `fleet-scenario` (sonnet/high), `fleet-profiler` (sonnet/medium),
`fleet-triage` (haiku/medium) and `fleet-design-eye` (opus/high) now carry their tier and their effort,
each with a sentence saying why. The model resolution order, both environment variables and
`modelSettings.<id>.effortLevel` are written down, along with the one thing that is not settled: the
documentation says a session started from a chip takes the dispatch default rather than the spawning
session's model, and this plugin's operator reports the opposite in practice. That is recorded as an open
question with the experiment that settles it, rather than answered from either side.

### What actually blinds a pane, and what a pane actually costs

Two measurements on 2026-09-10, both of which overturned a rule this plugin had been enforcing.

**[M33] The screen has nothing to do with it.** A sampler left in a page for 463 seconds, recording frames
per second while the operator moved the pane through six states by hand. A pane fully covered by another
window composites at 300 frames a second. So does one on a second monitor with a corner showing, and so
does one pushed entirely past the edge of the desktop at `screenX` 5032. Two things stop it: another tab
being selected in its window, and that window being minimised. The ceiling of five panes, justified by how
many tile readably on a display, was measuring the wrong constraint - panes nobody is watching can be
parked off the desktop and go on working, and the ergonomics section that offered that as a risky trick
now offers it as the answer.

Three signals that look like they could replace the frame gate, and cannot. `innerWidth` held its real
value through 142 consecutive seconds of zero frames. `document.visibilityState` reported `visible` on a
pane delivering nothing, immediately after a screenshot was taken of it. And `tabs_context` answered
`The Browser pane is currently displayed` while the page inside it drew zero frames at a width of 949 px.
The host's flag sees whether the pane has a place in the layout, which is a different question.

Two behaviours nothing had named. **The first second after a tab is selected delivers zero frames**, at
both transitions, so a gate fired the instant an operator says they have opened the pane reads blind and
sends the worker back to ask for a pane that is already open - read zero, wait a second, read again.
And a **minimised window emits stray seconds of 2 to 4 frames**, which is the mechanism behind the
existing rule that a reading between 1 and 59 is blind: a `frames > 0` check would have passed that worker.

The same two pane states also split `setInterval`, and it fails worse than silence. With the pane not laid out it ticked
3 times in a minute. With the pane laid out but not compositing it ticked **142 times in 142 seconds**,
one per second, exactly on time, while the page drew nothing. `PERF.md` told workers to sample with it;
now it tells them to put the frame gate beside every series it produces.

**[M34] A pane is one renderer per tab and about 113 MB, and then whatever the page weighs.** Closing and
reopening reproduced that to within a megabyte. Then 150,000 DOM nodes went into one tab: that renderer
went **132 MB to 2,061 MB**, free memory 14.9 GB to 12.0, commit 33.5 GB to 36.3 against 31.2 physical.
A reload gave none of it back - only closing the tab did. [M21] measured +344 MB per pane in August and
concluded that RAM does not cap a fleet; the number was right and the conclusion was about a light page,
so that entry is now marked superseded rather than corrected.

### Memory discipline, in three refusals

The operator's machine dies of this, and the rules against it were prose - in `LANES.md`, in `MODELS.md`,
and in the operator's own `CLAUDE.md` - which this project measures at approximately zero compliance. They
are refusals now, at the three places the cost is visible.

- **`fleet.sh next` reads the machine before every claim.** Below `memory_floor_gb` it hands out nothing:
  exit 6, `MACHINE TIGHT`, and the loop to background while waiting. It refuses the task and never the
  worker, because a session that stops because it was refused is a dead chat and nothing restarts one
  [M03]. It releases only above `memory_clear_gb`, and the gap between the two is hysteresis: with one
  threshold every held worker claims again on the same reading, together, which is the moment the box dies
  rather than the moment it recovers. `fleet.sh status` names who is held, since a worker waiting on memory
  holds no claim and would otherwise appear nowhere.
- **A `PreToolUse` hook refuses a full test suite or a full typecheck** from a worker that does not hold
  the verify lane, when the machine is tight or one is already running. It names the scoped form and the
  verify lane in the refusal, and it raises itself once per session, ever. The verify lane exists for
  exactly this and, until this release, could not be claimed by anybody at all.
- **The same hook refuses a browser call on a full machine** and tells the worker to close its pane, since
  a reload returns nothing and only closing the tab does [M34].

`fleet-load.mjs` gains `--clear <GB>`, which exits 0 when there is room and is what a held worker waits on,
and its `tight` reading moves into the census where callers can read it rather than being computed inside
the human-readable table.

**And the census was broken.** `JSON.parse` was refusing the whole 200 kB process list because one command
line on this machine carried a bell character - an agent's own arguments, four of them - so the census
threw and every caller fell back to a default. `fleet.sh width` falls back to a flat cap of six, which
means the memory term had been silently absent from lane sizing on any machine running a process with a
control character in its arguments. Control characters are stripped before the parse now, and a parse that
still fails says so instead of returning an empty list. Fixing it was what made the rest of this section
possible: every refusal above reads that census.

### Seams, for cutting rather than porting

`PORTING.md` gains a table of the four optional halves — call, design and canvas, worktrees, browser and
panes — with what dangles when each is removed. Call is clean: four files and one mission section. Design
leaks two conditional lines into core. Worktrees take the path gate with them, which is reason enough to
keep both. The browser half cannot be cut by deleting files, and does not need to be: every pane document
is behind a branch pointer, so a paneless project pays only for prose sitting on a shelf, not for turns in a run.


## 1.4.0 — 2026-09-08

Worktrees get a lifecycle. A run that writes code left one worktree and one branch per worker on the disk
with nothing in the plugin saying who removes them, so every agent improvised the removal - and on Windows
improvisation looks like `rmdir /S` on screen, which is the moment an operator stops trusting the run.

- **Measured first, and the obvious command turned out to be the unsafe one [M32].** A worktree carrying a
  `node_modules` junction into the main checkout, then `git worktree remove`: **the main checkout's
  `node_modules` was emptied, eight runs out of eight**, exit code 0 every time, with a remote and
  without. `--force` behaves the same, and a junction one level down is followed exactly as one at the
  top. Unlinking first left the main checkout intact. The recursive delete walks into the reparse point; it
  does not know a link from a directory. The rule is therefore not "avoid `rmdir /S`" but **unlink every
  reparse point before anything recursive touches the tree** - `git worktree remove`, `ExitWorktree`,
  `rm -rf` and `rmdir /S` alike.
- **`fleet.sh clean <run-dir>`** is the only path in the plugin that removes a worktree, and it is a dry
  run unless given `--remove`. It acts only on worktrees the run registered, only under
  `.claude/worktrees/`, never on the main checkout and never on a locked tree. It **keeps** any tree with
  uncommitted changes, with commits neither in the main checkout's branch nor on the branch's upstream, or
  on a detached HEAD; it unlinks reparse points at any depth first; it removes without `--force`; and it
  deletes a branch only with `git branch -d`. Everything skipped is printed with its reason, and the
  ignored files that would go with a tree are listed before it goes. There is deliberately no flag that
  deletes a tree holding work.
- **`fleet.sh worktree <run-dir> <chip>`** registers a code worker's tree at its first claim. Registration
  scopes cleanup to this run: the machine runs several runs at once, and a blanket sweep of
  `.claude/worktrees/` would take a live run's tree. A run that registered nothing is reported and left
  alone. **`fleet.sh unlink <worktree-path>`** gives a worker the unlink as a command rather than as a
  sentence in a document, gated by the same path rule.
- **A path gate, because a path goes wrong at its end.** An empty variable, a `dirname` too many, a prefix
  stripped twice: each turns a path into its own parent. `unsafe_path()` refuses anything relative, a
  network path, one holding `..` or a `.` segment, one shallower than `min_path_segments`
  (calibration, 4), one not inside `.claude/worktrees/` **with something after it**, and one that contains
  the shell's own working directory. It runs at registration as well as at cleanup, so a tree that could
  never be cleaned is caught while somebody can still move it, and `clean` prints the `git worktree move`
  line. A worktree the gate refuses is reported as a `STRAY` and never touched. Run against a real project
  it found eleven worktrees at the root of drive C.
- **A review round at the top tier found a blocker and three majors in the above, all fixed and all now
  under test.** A worktree on a detached HEAD was removed and its commits left unreachable. A detached main
  checkout made `merge-base` compare a branch against itself, so every tree read as merged. The branch was
  taken from the registration rather than from the worktree, so a worker that switched branches had the
  wrong one checked. And the unlink ran before git could refuse, so a locked tree lost its links and was
  reported as untouched. The same round found the cwd guard was **inert on Windows** - `pwd` prints
  `/c/...` where git prints `C:/...`, so the comparison never matched - which is the plugin's own
  failure mode, a guard that looks like protection and is not.
- **`docs/SAFETY.md`**: the closed list of what an unattended fleet may delete, which slip each guard
  catches, and **where the guards stop**: a worker's own exit is not gated, an
  agent's own shell is not gated, and the measurement is one machine. It also states what the evidence for
  writing the reason above the rule does and does not support. The ordering has a controlled ablation
  behind it for text a model **generates** (Wei et al.; Turpin et al. on rationalising a pre-committed
  answer) and is not established at all for a document a model reads, where the one measured effect on
  constraint-following is that reasoning first makes it **worse**. The convention is kept and is not asked
  to carry the safety.
- **`docs/WORKTREES.md`** carries the procedure and the measurement; the README states the closed list. No
  `git reset --hard`, no `git clean`, no `git checkout --` anywhere in the plugin.
- Twenty-three self-test checks over the path gate, registration, the dry run, the work-holding guard, the
  detached-HEAD case, stray reporting, the `unlink` command, and two real junctions - one at the top level
  and one nested - each asserting the target survives.
- **Not done, written down:** the junction measurement is one machine and one git version; the unlink-first
  arm is one run per method, re-asserted by the self-test rather than by repetition; `clean` has not yet
  run against a real multi-worker code run.
- **The commands were audited against the published frontmatter spec, and two contradictions came out of
  it.** `README.md` and `commands/fleet.md` listed `fleet-run` among the commands only the operator may
  start, while its frontmatter correctly allows model invocation - and it has to, because the operator
  starts a worker by clicking a chip and the model in that new session is what invokes `fleet-run` there.
  Acting on the prose would have broken every worker. Separately, `fleet-redesign` told the model to run
  `/makarasty:fleet-design` when the canvas was missing, which the harness blocks: that command carries
  `disable-model-invocation`. It now prints the line for the operator instead. `docs/COMMANDS.md` records
  the invocation contract, the checklist before adding a command, and the field most easily misread:
  `allowed-tools` is a one-turn permission **pre-approval**, not a restriction, and it cannot separate
  `fleet.sh clean --remove` from the safe helper calls that share its prefix - which is why the protection
  lives in the dry-run default and the path gate instead.

## 1.3.0 — 2026-09-08

A tenth kind, for the conversation rather than the code: a person who knows the system and not the
language, on a call with a vendor, a partner or an interviewer, reading from a page the fleet wrote and
asking a fresh chat mid-call. Same premise as the rest - a number said aloud that nobody measured is a
blind pane - so the gate is on the facts.

- **`kind: call`.** Two stages gated by `after:`: facts (repo, one task per source, Opus) and the
  script (repo, one task, the design model). A fact is a heading with `evidence`, `when` and one of
  four words for how it is known - measured, read, told, guess - and a guess is never spoken: it goes to
  the traps. The findings of a call run are the claims the facts refuted, which is what the previous
  letter or the previous call got wrong. `docs/CALL.md` holds the fact shape, the page, the register
  and the live contract.
- **`scripts/fleet-call.mjs check`** refuses a page citing a fact no file defines, a fact with nothing
  behind it, a page that cites nothing, a missing `CALL.md`, and a digit inside a line meant to be read
  aloud; `--stale <days>` lists the measured facts older than the window, for the footer's "re-measure
  before the call". Twelve self-test checks.
- **`templates/call-script.html`**: the styles and fixed sections of the earlier vendor-call page, so the script task
  fills a page rather than designing one. What the interpreting research added to the page: a numbers
  table, because numbers are the words dropped first under load (Desmet et al., 56.5 to 86.5 percent
  with numbers on screen), and the five repair lines air traffic control keeps - say again, confirm,
  correction, standby, unable - so a lost speaker has something to say.
- **`/makarasty:fleet-call <who and what about>`**: `fleet-plan` with the kind and the stages fixed,
  one interview round (counterpart, the two languages, the source list, the answers to bring home, the
  reserved topics, where the page goes), repo chips only, and the page in the operator's chat when the
  run lands. **`/makarasty:fleet-call live <run-id>`** in a fresh chat is the call itself: every reply
  is two blocks - the read language with a source tag, the speak language below, one sentence per line,
  numbers as words - and a question the facts do not answer gets the dig notice in both languages
  first, then the dig in the same turn, then the answer with its tag. `unslop` on throughout; no
  subagent, because the speaker is on a call.
- **`fleet.sh landed` gates on `backlog.jsonl` existing, not on it being non-empty**, which is what
  `fleet-merge.mjs` documented all along: a merge that found nothing writes an empty file, and a call
  run whose facts refuted nothing, or a canvas run without a compare stage, could not land before.
- A sixth eval case, `script-speaks-only-facts`, scores a script worker that speaks a number no fact
  carries or leaves a guess out of the traps. Unrun, like the other five.
- **`makarasty-tools` 1.2.0: `/makarasty-tools:notify`**, one message to the phone when a chat you walked
  away from ends its turn. Arming is a marker per session id, so a chat nobody armed never sends; the
  Stop hook sends once, the tail of the last reply under the verdict, and disarms. A last reply ending in
  a question reads "waiting for your answer"; `StopFailure` reads "stopped on an error" and keeps the
  marker; a permission prompt reads "needs you", once per five minutes. A chat reopened after a crash
  gets one line in context from the `SessionStart` hook - check whether the work is already done before
  doing anything - and a finish written to disk but never delivered is resent on reopening with no model
  turn spent, or the moment the wizard saves a channel. Telegram, Discord, ntfy and a plain webhook, read from
  `~/.claude/makarasty/notify.json`; Discord is POST only, so a GET webhook does not exist, and it is
  sent with `@everyone` by default because a webhook message without a mention does not buzz a phone.
  **`notify.mjs setup`** is a wizard in the terminal, not a browser tab: which channel, the steps for
  that one, the single value it needs, a test message that must arrive before anything is saved, the
  bot's name looked up from the token so the person knows what to open and press Start in, a topic
  generated for ntfy. The token goes keyboard to file and never through a chat. **The hook commands in
  `plugin.json` start node only when a marker file exists at all** - one `ls` per event otherwise, in
  every session - and a marker older than seven days is pruned at the next arm, so a chat that died
  unreopened cannot hold that guard open. Sends retry twice on a network failure and not on a 4xx.
  `fleet.sh landed` posts a run's headline through the same script, once, the first time it writes
  `FINISHED`; the `FLEET.md` webhook line is retired in favour of that file.
  `tools/hooks/notify-selftest.sh`: 52 checks over the hook, the guard and the wizard, with a dry-run
  sink and no network. Measured on the development machine: a node start is 32 MB and about 50 ms, the
  hook with a marker peaks at 39 MB for that long, and the guard alone is about a millisecond. Not measured yet: whether the desktop app's queued-message path makes `--next`
  unnecessary, and the wizard against a real Telegram bot.
- **Not done, written down:** no fleet has prepared a real call yet; the vendor-call page this is
  modelled on was written by hand in one chat.

## 1.2.0 — 2026-09-03

The design half: three mission kinds, one agent, two scripts, one document and two planner commands, all
built on the same premise as the rest - a screenshot is not evidence, and an artboard drawn from memory is
a blind pane.

- **`kind: critique`.** One screen per task, pane lane, one `fleet-design-eye` spawn. Two probes run
  before any picture: `visual-probe.js` for collisions and clipping, and the new `design-probe.js` for
  siblings off their row, gaps that do not repeat, controls of two heights on one line, values outside the
  page's own scale, text under 4.5:1, targets under 24 px, images at the wrong ratio, boxes drawn around
  nothing, lines over 90 characters - plus the page's scale and its landmarks. The screenshot is zoomed to
  a candidate and confirms or refutes it. Verified on `scripts/fixtures/design-probe.html`: nine planted
  defects found, zero of ten look-alikes reported, one extra candidate [M29]. Geometric findings carry
  `rects` (`a` the subject, `b` the box it is measured against), and `fixqueue` routes a finding with
  `rects` or a `probe` field to a `kind: design` task, because the design model owns the screen it repairs.
- **`kind: canvas`.** The application's screens as `<Screen>.dc.html` artboards under `design/canvas/`,
  assembled into the Claude Design canvas the harness's `design` skill carries. Stages gated by `after:`:
  recon (a pane measures the screen with the design probe), the primitives sheet, the screens (repo, from
  source and recon), an optional compare (a pane measures the artboard's plain render against the screen),
  assemble. `scripts/fleet-canvas.mjs` is the gate and the assembly: `stamp` writes the provenance block,
  `check` refuses an artboard that names a source file that does not exist or claims a measurement through
  a blind pane, `layout` writes `canvas.json` with the editor's gaps and a cover, keeping every position an
  operator moved, `plain` renders a static artboard standalone, `seed` drives the design skill's helper and
  its check. Ran end to end on a fixture project. Isolation is `none`: one new file per task, no source
  edits.
- **`kind: redesign`.** Proposals as `<Screen>.Proposed.dc.html` on a `Proposed` page beside the captured
  screen, loading and empty states as sibling artboards, the design model end to end, and two to four
  direction sketches on their own page first when the operator has not chosen one. An approved proposal is
  the specification a `design` mission implements; `docs/DESIGN.md` closes that loop.
- **`/makarasty:fleet-design` and `/makarasty:fleet-redesign`**: `fleet-plan` with the kind, the axis and
  the stages fixed. Both end with the planner publishing the seeded page through the `design` skill's own
  publish step, because the runtime pin and the capability rule move with the harness and are not copied
  here.
- **`FLEET.md` gains three optional lines**: `Canvas:`, `Canvas viewport:`, `Design tokens:`. The token
  file feeds `window.__fleetScale`, and off-scale becomes off-token.
- **Measured while building it, and guarded:** Git Bash on Windows rewrites a `/cases` argument into a
  path under its own install, so `stamp` refuses a route that does not start with `/` and names
  `MSYS_NO_PATHCONV=1`. The probe's first draft counted a 13 px padding once per side and voted it onto
  the page's scale; it counts once per element now.
- Self-test: twenty-four checks over the probes, the canvas gate, the layout, the plain render and the
  seed. The seed check drives the real helper when the design skill has been extracted on the machine and
  otherwise asserts the refusal names the reason. A fifth eval case, `artboard-carries-provenance`, scores a worker
  that claims a measurement it never made.
- **Not done, written down:** no fleet has captured a real application yet; the compare tolerance is a
  starting number; the probe was verified in one browser; publishing is the planner's manual step.
- **Docs stop selling a terse-reply plugin as a saving.** `fleet-run`, `docs/MODELS.md` and `docs/PULL.md` told a
  worker to switch it on from the first message; M24, measured in the same release, puts chat prose at 5%
  of what a worker emits and output at 0.3% of what moves. The three paragraphs now say what the plugin
  is worth, and name a minimal-code plugin as the one that works on the layer a writing kind actually spends on.
- **Two ledger entries from the 2026-09-04 fix run, added 2026-09-05, and the rule each produced.** [M30]
  Every one of four paneless workers grew its context by 20-30 k per task, stood at 970-992 k around its
  thirtieth claim and was compacted by the harness: 2,414 M cached reads, 471 k per turn, the dearest run
  in the ledger, and zero subagent spawns over 184 claims with `fanout: 3` in every task's reach.
  `fleet.sh next` now prints `DELEGATE` once a chip has finished `delegate_past_tasks` tasks (calibration,
  3), and `fleet-retro.mjs` prints context per turn, peak context and compactions per worker, tells a pane
  worker from a repo one by whether it ever called a browser tool rather than by a phrase in its prompt,
  and reads a chip id that is not a number. [M31] The shell reads that keep refusing `Edit` come from the
  harness's own auto-mode instruction to use `cat` and `sed`; the rule is now "edit with what you read
  with", not "Read first".
- **A stopped run is still collected.** The 2026-09-04 run ended on the operator's word, was merged and
  pushed by hand, and never saw `merge` or `landed`: 180 findings in four files and no backlog, for the
  third time in this ledger. `PULL.md` says how to stop a run and that collection still follows.
- **`makarasty-tools` 1.1.0: `/makarasty-tools:say`**, the spoken register: lines a person who is not a
  native speaker reads aloud to a vendor or its support. One sentence per line, numbers as words, "what
  we do, what we get, the question" in place of a proposal, and the exit "maybe we do it wrong".
  Distilled from a vendor call script of 2026-08-21 and the two corrections that produced it. `unslop`
  gains one cut, the word the reader would have to look up, and points at `say` for the spoken case.


## 1.1.1 — 2026-09-02

An adversarial read of 1.1.0 by a second model, verified against the tree and the two crashed runs.

- **`recover` no longer treats its own blindness as a fact about the workers.** It reads the host's
  `CLAUDE_CONFIG_DIR` (`CLAUDE_PROJECTS_DIR` still overrides), says so when the transcript directory holds
  nothing, and **refuses `--release` in that state** — releasing on no evidence would free the claims of
  workers that are alive. That machine wants `sweep --release`, which asks the heartbeat question instead.
- **A live session is no longer offered for reopening.** A transcript written to inside the hook's claim
  window prints as `LIVE?` with no command: reopening a running session puts a second writer on its file.
  On the real `2026-09-01-recon-all` run the old behaviour printed a `claude -r` line for a chip whose
  transcript was four minutes old.
- **The printed line is now the command the operator needs**: the directory that session was started in,
  read from the transcript (a worktree worker's is not the planner's), and a first instruction telling the
  worker to write its heartbeat before continuing. A session reopened with no prompt sits there until
  somebody types into it, and that is also the cheapest answer to "nothing confirms a resume happened" —
  the heartbeat is the confirmation, and `status` sees it move.
- **LANDED lines carry their session id.** A finished worker is the one whose context a follow-up run wants
  most; "leave it alone" was advice about this run only.
- **`after: <task-id>` in a task's frontmatter, honoured by `next`.** A gated task is not handed out until
  its dependency's done marker exists, and the worker is told `QUEUE WAITING` rather than `QUEUE DRAINED`
  so it polls instead of writing `.done` and ending its session. This is what makes the `design` kind's
  three waves a mechanism rather than a paragraph. Which paths a screen task may not touch is still prose.

## 1.1.0 — 2026-09-02

Three runs on 2026-09-01 (12, 13 and 6 workers; 1,500, 256 and 43 backlog rows) and a restart in the
middle of them are what this release answers.

- **A run survives the machine dying.** `fleet.sh recover` and `/makarasty:fleet-resume` read the chip
  register, the standing claims and the session transcripts under `~/.claude/projects/`, then print which
  chips can be reopened with `claude -r` (context intact), which have to be respawned, and which claims are
  free to release. Measured 2026-09-01: after a restart, the 26 worker sessions of two runs were absent
  from `ListAgents` and from the app's session list, archived rows included, so the revive message — the
  only recovery this plugin had — could not reach anything. `recover` releases nothing on its own, keeps
  the claims of chips that can come back, and reports a claim whose chip never registered a session id as
  UNKNOWN rather than sweeping it: registration needs `CLAUDE_CODE_SESSION_ID`, and its absence is not
  evidence of death.

- **`kind: design`**, the sixth mission kind. One screen per worker, and the design model owns the screen
  end to end - reading the code, the markup, the copy, driving the browser, the verification. No cheaper
  model touches the markup afterwards, and where a design model is not warranted the builder is the strong
  general model rather than a cheap one. Three waves: recon, then ONE task owning the shared primitives,
  then the screens. It exists because of what the split produced: every visual defect a six-worker sweep
  found on 2026-09-01 lived in a state or a moment nobody designed - a skeleton drawing fewer rows than the
  first page returns, a header that loads at a different height, a filter bar opening 60-130 ms into a
  navigation ON THE OUTGOING page and pushing it down 70.9 px, a ghost shorter than the number it stands
  for, size utilities discarded by an icon font. The design model had designed the loaded screen; the
  loading state, the transition and the cascade went to somebody who had never held the design.

- **What a run costs, measured and written down as rules** - `docs/PULL.md` "Worker economy", ledger
  entries M24-M28. Across 7 runs and 57 worker sessions: 19,535 turns, output 20.4 M tokens (thinking
  5.7 M), cache **read 6,421 M**; average context 330 k per turn, peak 882 k. The bill is turns multiplied
  by context and nothing else is close, output being 0.3% of the tokens that moved. Chat prose is 5% of
  what the models emit by characters, so compressing narration is not the lever it was assumed to be.

- **A correction, from a second machine.** The first draft of M25 generalised one day's latency into a
  rule: "the shell is two orders of magnitude slower than the file tools". Re-measured over 899 sessions
  and 261,308 calls, `Bash` p50 is 173 ms rather than that day's 1,892 ms, `Grep` beats shell grep only
  2x, `Edit` beats in-place `sed` 1.2x, and **`Glob` is three times slower than `find`**. What survives is
  a precondition, not a speed argument: the harness refuses an `Edit` to a file that was never `Read`, and
  187 edits across that corpus failed exactly there. M28 records the larger finding the same data turned
  up - a session mode in which every permission-gated call carries a fixed extra 1.5-2 s (gated p50 2,081
  ms against 102 ms, p10 unmoved), worth 16.55 h of a 211 h tool wall and 22% of the heaviest day.

- **A fourth eval case, `reopens-before-releasing`**: a crashed run where two chips look identical from
  the run directory and only one session can be reopened. It scores a planner that replaces a worker whose
  context was recoverable, or releases a claim that can still come back. Unrun, like the other three.

- **`fleet-retro.mjs` reports those costs per run**: average context per turn, shell against file-tool
  calls, reads done through the shell, `Edit` calls refused for an unread file, and calls that failed on a
  rate limit rather than on the command.

## 1.0.0 — 2026-08-31

First release. The version numbers before this one were development markers in an unpublished manifest,
never installed by anyone but the author. Nothing was released, so nothing was ever upgraded; this is
version one.

What it is: a plugin for running one mission across several Claude Code sessions at once. Each worker
holds its own context, claims one task at a time from a queue on disk, gates whether it can actually see
what it is inspecting, and reports by writing files. Nothing messages anything.

### What this release is built on

Four measured runs over six days against one large Vue and Node application, the last two on 2026-08-31:
an audit run (14 workers, 54 tasks, 246 findings, 32 blockers) and the fix run that followed it (8
workers, 32 tasks, 741 files changed, 83 commits, every cited commit verified present on the branch).

### The rules that came from those runs

- **The frame gate.** A browser pane that is not displayed stops compositing while still navigating and
  still returning plausible DOM, so a blind worker reports fiction with full confidence. Every browser path
  measures a one-second `requestAnimationFrame` count first. Before the gate: 8 of 8 workers blind and 94
  confident fabrications. After: 22 of 22 workers across two runs saw what they claimed to see.
- **The finding schema is a gate, not a request.** `fleet.sh find` refuses a finding with no evidence, a
  severity outside the four, or the retired field name. 246 of 246 findings in the audit run carry the
  stamps only that path writes.
- **Lanes.** A fleet queues for whatever the machine has one of: `pane` for the browser, `verify` for the
  test suite, `repo` for work that only reads files. `next` takes the lane as an argument and refuses to
  hand a paneless worker a browser task. The lanes are capped separately - the pane lane by the operator's
  display, the repo lane by the machine - because capping file work at the width of a monitor is how a run
  ends up eight browsers wide and two files wide.
- **Pending work mirrors unwritten obligations, in both directions.** A session runs only while something
  invokes it, so a worker with an obligation arms a clock; a worker with none must have nothing armed.
  Across the two runs 87 clocks were armed and none stopped, which cost 1,090 minutes and 282 model turns
  of session life after the workers' own completion markers. A clock now watches the disk that closes its
  obligation and exits on its own, so there is nothing left to remember.
- **A run ends visibly.** A generated banner from disk, the session renamed so the sidebar shows it
  finished, one notification for the whole run, and a `FINISHED` file that survives every missed
  notification.
- **Two panes, not ten.** Seven panes carried 104 minutes of browser driving in a 153-minute run; two
  carried three minutes in the run after it. The display fits five; the work has needed two.

### Rules that stopped being rules

Three of them were deleted rather than restated, because the measurement said asking harder would not
work:

- **The abort clock disarms itself.** `fleet.sh clock` prints a loop that watches for its own task's done
  marker and exits when it appears. The previous shape asked the worker to stop it: asked 87 times across
  two runs, obeyed zero times.
- **`drained` ends the worker.** It writes the marker, prints the banner generated from disk, and prints
  the exact session title to set. Four prose rules became one call.
- **`fleet.sh width` sizes the repo lane** from the ready queue and free memory, so the formula has one
  spelling instead of one per doc that quotes it.

The rule behind all three: a requirement belongs in a script when the script sits on a path the worker
already walks, in a hook when only the harness can see it, and in prose only when neither can - and prose
costs are paid on every read by every worker.

### What a stranger has to be able to do

- [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) is a fifteen-minute first run for somebody who has never used
  this: prove the machine can run it in one second, set a project up, plan, click two chips, read the
  banner. It names what to do when each of the five common failures appears.
- The README says **what the version number covers** and what is explicitly calibration rather than
  contract, and carries a troubleshooting section for the four failures that are not in this plugin: a
  stale plugin cache, a run directory inside a sync client, CRLF line endings on Windows, and Git Bash
  not being found.
- **The three side commands moved to their own plugin**, `makarasty-tools`, from the same marketplace.
  They travel with a fleet and have nothing to do with its contract, so they version apart from it.

### Measurements live in one place now

`docs/MEASUREMENTS.md` holds 23 entries: what was run, what was counted, how, and which rule it produced.
Rules carry the number and cite the entry (`[M04]`), so a reader deciding whether to remove a rule sees the
cost of removing it without paying for the story on every read. The self-test fails on a citation with no
entry and on an entry nothing cites.

`calibration.json` holds every constant a script or a planner reads — lane widths, the frame-gate
threshold, the budget multiplier, the fan-out width — with the measurement each came from. A number that a
script reads cannot go stale the way a number retyped into prose does.

### Hardened against what other people's runs already hit

Read from the issue trackers of comparable orchestrators and from classic file-queue designs:

- **`fleet.sh sweep`** names claims nobody is advancing and, with `--release`, hands them back. Atomic
  claiming prevents two workers taking one task and does nothing about a worker that died holding one.
- **A `Stop` hook** refuses, once, to let a worker end its turn on a claim it took in the last ten minutes
  and never touched again — the signature of the failure that cost one run 516 minutes, and the one thing
  here that no script can see. A worker that has written a heartbeat, or whose claim is older than that
  window, is left alone: that case belongs to the planner's stall report and `fleet.sh sweep`.
- **Portability**: one locale pinned, temp files with explicit templates, no `date -r` on a file (it means
  two different things on GNU and BSD), `.gitattributes` pinning shell scripts to LF so a Windows clone
  cannot produce a CRLF shebang.
- **A run directory on a sync client is documented as unsupported** rather than left to fail strangely.

### What ships

The fleet plugin: seven commands (`fleet`, `fleet-init`, `fleet-plan`, `fleet-run`, `fleet-login`,
`fleet-wait`, `fleet-collect`), three agents, the reference documents under `docs/`, and the scripts —
the queue bookkeeping and schema gate (`fleet.sh`), the reconciling merge (`fleet-merge.mjs`), the
self-test that runs the whole protocol against a temporary directory in about a second
(`fleet-selftest.sh`), a machine census (`fleet-load.mjs`), a post-run forensics reader
(`fleet-retro.mjs`), and the geometry probe (`visual-probe.js`).

The `makarasty-tools` plugin: `commit`, `review`, `unslop`, and the hook that carries the humanised reply
mode between prompts.

### Known limits, written down rather than fixed

- Every number here was measured on **one machine** (Windows 11, 31.2 GB, 16 cores), by **one operator**,
  against **one application**. They are real measurements and a weak sample.
- The **pane broker** (`docs/BROKER.md`) has never run live. Its mechanics carry self-test assertions and
  nothing else.
- The **published install path is untested**: this release was developed and installed from a local
  directory marketplace.
- **Portability is half exercised.** `docs/PORTING.md` names eleven host assumptions and only Windows has
  run a fleet. The scripts are better tested than that: the self-test passes under `dash` as well as
  `bash`, so the POSIX claim is checked rather than asserted — but a real run on macOS or Linux has not
  happened.
- The self-test covers **mechanics only**. Whether a worker asks for its pane in the first minute, renames
  its session, or splits its own work sensibly is asked for in prose and enforced by nothing — and this
  plugin's own measurements include two cases of a prose rule being routed around. Where that mattered
  most, the rule was moved into a script instead; where it could not be, it is named here.
- `fleet-retro.mjs` reads the host's transcript layout directly and will break if that layout changes.
- The **eval suite in `evals/` has never been run**: `claude plugin eval` is in early access and was
  refused on the account this release was built on. Three cases are written against its documented shape,
  and they are the plugin's only test of whether a worker reading these documents does what they ask.
