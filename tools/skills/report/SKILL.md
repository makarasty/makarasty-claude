---
description: "Shows work to someone who saw none of it: before and after screenshots of a UI change, or a result, plan or decision as a chat answer or one HTML page with question cards. before and after screenshots, make a report / покажи скриншотами было и стало, сделай отчёт, сводка, объясни понятно. Not data exports (export)."
---

You hold all the context and the reader holds none: they saw no tool calls, files, agents or other chats, and they
switch in from other work. What reads as obvious to you reads as a riddle to them. The job is understanding,
not a summary: the reader finishes knowing what happened, why it matters to them and what to do, without
guessing. Long is fine when it explains; a short text that needs your hidden context is the failure.

## 1. Chat or file

- **Chat text** is the default for an answer in the conversation: a one-line verdict, a small table for several facts,
  a link to each file and chat it rests on. Sections 2 and 4 apply there too.
- **A small look is chat too**: a choice of 2-4 looks of one screen or element, or one before/after pair. Send the pictures
  with `SendUserFile` (`display: "render"`, one file per look, in order), then one AskUserQuestion whose options start with
  the pictures' numbers («1. ...», «2. ...»). Unanswered, both reach his Telegram as one message, the pictures in a grid above the question, in the order of the numbers that start their file names (`1-cards.png`; the look of today `0-now.png`). Never
  real patient or client data on such a picture.
- **A page** when the person asks for one (a report, «отчёт», a file, page, HTML or PDF), or when the answer cannot
  fit chat: many screens or many decisions, a clip or a chart, or many screens of text. A plan or an instruction for later is chat text
  unless they ask for its page.
- A standing rule like "files for me are HTML on my Desktop" says what a file looks like, not that every answer
  becomes a file.
- One topic is one file: the same subject the person asked about keeps its file name, and an update overwrites it.
  Never a new file per turn, never a file nobody asked for. The chat reply names the path and says why it is a page.
- **On the Desktop the name says what waits on the owner** (2026-12-11: «объединять в один отчет с другими чатами»). A page with an open choice is `❓ <Topic>.html`. Finished work is never a file of its own: it is this chat's section of the day's page `✅ Сделано — <YYYY-MM-DD>.html`, shared by every chat. Pass `<Desktop>/<Topic>.html` as usual; report.mts renames or merges (day.mts), and check.mts fails a Desktop page without the mark and finished work as its own file. The day page is one page, not pages in frames (2026-12-16): the list of reports and their changes on the left, one change at a time on the right with Back and Next, answers under the picture, «Accept recommendations», the count and Copy answers for the report that is open. It shows the first sentence of a question's context and keeps the rest under Details, so that sentence says what was wrong. Your title is the line the reader finds it by in that list, and each question's title is one line there, so both must be clear without the text around them.

## 2. How to write it

Order:
1. **Title**: the news in one plain sentence, what a person would say aloud: «Stedi на проде: проверка страховки
   работает, поиск Medicare ID пока нет», not «Сводка по Stedi».
2. **Opening paragraph**: the whole story in 3–6 sentences for someone who knows nothing about it: what this is,
   what happened, what it means for the reader, what is needed from them («от тебя нужно только...» or «от тебя
   ничего не нужно»), and the one unknown that would change that, if there is one. A reader who stops here has
   the essentials.
3. **The picture**, near the top. Most results have something to show: what calls what and where it broke, a
   timeline, a before/after, numbers side by side, the real screen, the real message or error text. Show the thing
   instead of describing it. **One take per question, any medium inside its one block** (owner, 2026-12-03: «это
   выглядит как 2 разных тейка, а по факту должно быть одним тейком»): everything that shows one question's change (the
   clips, the stills, each state, a scene) lives in that question's `ask` block, never in a second section
   after it; several states are `~` cases of the block (section 3). **The medium follows the change** (owner, 2026-12-03: «Ты не записываешь видео и гифки...
   что-то может быть графиком... можно скомбинировать»): motion (loading, a skeleton, a jump, a shift, an animation, a
   transition, a flicker) is a short video of before and after as a clip pair (`record.mts`, section 3); amounts the
   decision is about (money, counts, durations) are a chart from the data (`.chart.json`, in the text under the questions);
   a static look is stills.
   Never a chart of pixels or positions: a jump is its clip (owner, 2026-12-09: «зачем показывать разницу в пикселях
   графиком?.. Лучше показать на примере гифкой»; report.mts refuses `"y":"px"`). A question whose words say motion needs a clip, not stills. A picture that repeats a sentence, or numbers that compare nothing, is noise. In chat:
   a table, or a short arrow line in a code block (`LifeLines → Stedi → Medicare: ошибка 41`); when the picture is
   essential and chat cannot hold it, make the page.
4. **Explanation** in connected prose: why it happened, what each part means, with a concrete example for every
   abstract claim: the real error text, a real case, the real question a user typed, the exact number.
5. **What is needed from the reader**: on a page, every decision and every step only they can do is a card in an
   ```` ```ask ```` block (section 3), never a prose list: the page puts the cards right under the opening paragraph,
   whatever their place in the text, so the reader answers by pressing buttons and copying, not typing. A step only
   they can do is a card too, its outcomes as the options («Сделал» / «Не вышло»), its how (menu path, file, link)
   in the line under the question. No recommendation you cannot back; a taste call says so. In chat text: a numbered
   list, one item each, decisions as `### N. Question?` with every option as a bullet (what changes, «(рекомендую)»
   and why), one count straight through so the person can answer «3 две, 4 свернуть».
6. **Подробности** (when there is more): the full steps of later actions (who, where, what to click, what to undo
   after), the rest of the facts, smaller risks. Plain headings lower on the page, never collapsed: the important
   part is on top and the reader scrolls down for the rest. A later action the person may answer about continues
   the numbering of the questions above it.
7. **Чем проверено**, always, as a list, one claim per item: what you checked yourself now (a command and its result,
   a file read, a page looked at), what you took from someone else's report («со слов чата X»), and what nobody
   checked, written «не доказано» or «не проверено» in that item (the page marks those lines red and counts them).
   A confidence level you set yourself where the source gave none is said here. This is the one place for your process.

Complete, then short. Before writing, list every action (with who does it and how), decision, open question,
risk, way back and "not checked" flag in your facts; each one is on the page, on top or in Подробности, with its
exact steps and its flag. Shortening drops words, never one of these, and never turns "checked two of nine" into
"checked all" or adds a recommendation the facts do not make. Then cut words: the top part (title to «Что от тебя
нужно») reads in about a minute; Подробности are numbered steps, tables and one-line items, not paragraphs; a
sentence that only repeats, introduces or softens goes. A full page in long prose reads as "too much text".

Plain words:
- Every name, product, abbreviation, id or term on first use gets a plain explanation, in the same sentence or the
  next: «HETS-аттестация (подтверждение у подрядчика Medicare, что практика разрешает проверять её пациентов)».
  Terms you coined while working («флот», «раунд 42», «класс B», «судья») are replaced with what they are. Only
  names the person wrote themself need none.
- No pointers into context they never saw: «вариант B», «как нашёл агент 3», «как прошлое письмо», «другой чат»,
  a commit hash or file name as the reason for something. Say what it is instead.
- Prose for reasoning, lists for separate items and steps. A sentence over about 25 words or a paragraph over
  5 sentences usually hides two thoughts: split it. A long text gets headings that say what each part tells.
- Numbers come with what they count and compare to («4 из 13 вопросов не прошли ни разу»). A change is justified
  by its effect for the reader (measured: with method and sample; or a forecast, said so), never by its size
  in lines, files or tokens.
- Before asking the reader to act on history (a changelog, git log, another chat's report), look at the current
  state and say what you looked at.
- Never write that the reader did, sent or decided something without their words; never print a secret: to check
  a config, test that the key exists, never its value.
- Leave out what the reader will not use: the story of your process, ids nobody opens, the full list of done items
  when one sentence covers them, legends, badges, collapsed sections.

## 3. Build the page

Read `${CLAUDE_SKILL_DIR}/FORMS.md` first: which form (still, curtain, clip, chart, table, flow) shows which data, why a
report «что сделано» and a decision page «что решить» are two documents (report.mts refuses a page that mixes keep-or-go-
back questions with open choices), one comparison per block, and how clips are fitted to one clock with
`node "${CLAUDE_SKILL_DIR}/clipfit.mts" <out-dir> a.mp4@<event s> b.mp4@<event s> [--gif]` (the moment that matters
lands at the same second in every clip, all clips end together).
(One small look goes in the chat, section 1; the variants rule holds there too.)
**A look the chat decides gets 2-3 variants**, today's one of them, each a separate file on the live screen;
variants point in different directions, never one idea tuned twice, keep every function today's screen has (moved
into a menu at most) and show the edge cases (one item and many) (owner, 2026-12-15: «Роли в карточке ... просто
докрученный вариант Б», «почему пропал compare?»); one
«было / стало» with keep-or-revert is for a pure fix of a look already picked, and its context says what was broken
(owner, 2026-12-09: «в чём проблема была именно создать несколько вариантов интерфейса, чтобы я выбрал лучший?»;
report.mts refuses a keep-or-revert question about a look that names nothing broken). **Variants of a whole page, format or flow are separate files**, one full page per variant in one Desktop folder, named
so the names alone tell them apart; the chat lists their full links and asks which one, with no page wrapping them
(owner, 2026-12-09: «просто несколько файлов — я выберу лучший»). Variants of one part of a screen stay one decision page.

Write `<name>.md` in your scratchpad or the system temp dir (never on the Desktop) with the Write tool, which saves
UTF-8 (PowerShell 5.1 `Set-Content` turns Cyrillic into `?`), then:
`node "${CLAUDE_SKILL_DIR}/report.mts" <name>.md "<Desktop>/<Topic>.html" --chat-id ${CLAUDE_SESSION_ID}`
(on the Desktop, see section 1: a decision page becomes `❓ <Topic>.html`, a done or text page replaces this chat's section of the day page; a write takes a lock file beside it, so chats writing together keep every section; a day page the owner deleted starts again with this chat's section only; `REPORT_DESKTOP` names the Desktop folder when it is not `~/Desktop`)
(`--chat "<title as in the sidebar>"` when the id finds no title; a name that is no sidebar title, such as the topic of the work, is refused). The result is one self-contained HTML file (media
inlined) with a fixed skeleton built by the script, so no chat can drift from it: a top bar (kind «Decide», «Done» or «Report», the chat and its account, the answered
count, Copy answers), the title and opening paragraph, a summary strip (each question with its recommendation and the
reader's answer, and the «Accept recommendations» button), the question cards, the rest of the text, and the proof
folded last as «How it was checked · Proven: N · Not proven: N»; its source heading stays `## Чем проверено` and is
required [M78]. A page with no questions says «От тебя ничего не нужно». An ERROR names what is missing (the chat,
«## Чем проверено», what an option changes, how sure you are) and writes no file: fix the text and run again. A `NOTE`
is advice. `<Topic>` is a short name of the subject that stays the same across updates («Stedi на проде»), not the
title sentence. Desktop: `[Environment]::GetFolderPath('Desktop')` on Windows, `~/Desktop` elsewhere. Never hand-write
HTML or CSS; the look (dark only), window and phone width are solved by the page. **The page's own words (buttons,
modes, labels) are English; everything you write, the questions, options, facts, prose and proof items, stays in the
person's language** (owner, 2026-12-10). Markdown it reads, with pictures:

````
```flow
Broward, проверка | LifeLines -> Stedi -> Medicare (ok: покрытие активно)
Artisans, проверка | LifeLines -> Stedi -> Medicare (bad: ошибка 41)
= Где оборвался каждый запрос
```
````
`flow`: one row per line, an optional label before `|`, steps joined by `->`, a step may end with `(ok: note)`,
`(bad: note)` or `(wait: note)`; the last line `= caption`. Good for what calls what, where it broke, a timeline.

````
```bars
* Opus: 34 %
Sonnet: 61 %
= Доля ответов с ошибкой на 200 вопросах
```
````
### The `ask` block

One block per chat that gets the answers: ```` ```ask <sidebar title> | <account> ````, the account only when the script
cannot find that chat's Desktop account itself (every chat name on a page carries its account). Several blocks are
several chats: the questions are numbered straight through the page and Copy answers groups the answers under each
chat's name; two blocks naming one chat merge. Inside a block:

```
? question, at most 12 words        one answer
?+ question                         several answers
?= question                         put the options in order
first line after it                 context, shown
> more context                      folded, any number of lines (opens in a popover)
~ case caption                      a case of the same comparison
![Caption](file#box=x1,y1,x2,y2:label;...&dpr=2)   a screen
* label | what it changes | level: why            the recommendation: at most one (a `*` on ?+ or ?= is a NOTE, ignored)
- label | what it changes | level: why            the level is required on every option of a `?` question
  = Fact: value                     one fact, same Fact name on every option
  > detail                          folded
  ![Caption](file)                  this option's screen
```

**Facts and text are two kinds of content.** Facts are short typed values every option has, so the table lines them up:
`what it changes` at most 14 words, a fact value at most 6 words (`= Risk: low`, `= Time: 2 days`, `= Line length: 1 line`),
the third part is `level: why`, the level being `высокая` / `средняя` / `низкая` (how sure you are of the
facts behind it) or `вкус` (a taste call; `high` / `medium` / `low` / `taste` also read), the why naming what it rests on
(a measurement, the code read, a test run). **A single-answer question rates every option**, today's state and the one
you advise against included (owner, 2026-12-21, of a page where only the recommendation was rated: «выглядит как лёгкий
способ откосить от работы»); for today's state a few words do (`высокая: так сейчас`). Only a step card whose options are
its outcomes («Сделал» / «Не вышло») has no levels. **The level is earned from the kind of evidence the why names**
(owner, 2026-12-21: «увереность считаеться ужастно»): a measurement with how and on how many («замер 20 загрузок»), code
read in a named file («page.ts:40»), a run (a test, a server, shots, a recording, a log) or today's screen («так сейчас»)
can carry `высокая`; someone's words («со слов …») or a forecast or guess («прогноз», «на глаз») at most `средняя`; a why
that says «не измерено» / «не проверено» lowers it one step, to `низкая` when nothing stronger stands beside it. A why with
none of these is refused, and so is a level above its evidence («средняя: прогноз, не измерено» must be `низкая`). A single-answer question recommends one option (`*`), unless every
option is `вкус`. `вкус` is for what no measurement settles: an option with a measured fact (`= Height: 40 px`) says how sure
you are of it and puts the taste in the why. Every question has at least two options. Text explains: the question's context, an option's detail. Long text is folded with
`>`; never a paragraph where a fact fits. A row whose value is the same on every option is hidden (the page offers it).
Media: png, jpg, webp; mp4, webm, gif; an `.html` file is a live scene (a mockup), `![Model](scene.html#w=640&h=360)`
(size in CSS pixels), inlined in a sandboxed frame with no network. **A chart does not go in an `ask` block** (an
ERROR): `![Time to answer](wait.chart.json)` on its own line in the text under the questions. It is for amounts the
decision is about (money, counts, durations), never pixels or positions: a jump is its clip, and report.mts refuses
`"y":"px"` (owner, 2026-12-09). Chart JSON:
`{"kind":"bars","unit":"ms","series":["Before","After"],"rows":[{"label":"First frame","values":[1200,800]}]}` or
`{"kind":"line","x":"days","y":"$","series":[{"name":"Before","points":[[0,120],[1,null]]}]}` (null is a gap).

**A screen's caption binds it.** «Сейчас» / «Было» (Now / Before) is today, «Стало» (After) is the recommendation, a
caption naming an option (its label, or the start of it before «:») makes the screen that option's, and a shot on the
question itself is today's. An option that is today («Оставить как сейчас») needs no screen of its own. **One comparison
per question:** every option shows the same set of screens (per case under `~`); two different comparisons are two
questions.

**What report.mts refuses in an `ask` block** (the page would otherwise drop the line silently): text before the first
`?` (put it in the text above the block); under a question a second plain line (one line, then `>` lines); an unindented
line after an option; under an option anything but `= Fact: value`, `> detail` or a picture, all indented; a fact
without a colon; a third option part that is not a level; a fourth part (a `|` inside text goes in `code`); a question
with fewer than two options; more than one `*`; a chart; an unknown mark; options whose words differ only by their names
(«Первый | Засчитаю первый лучшим», «Второй | Засчитаю второй лучшим») with no fact or screen of their own.
**And the easy ways out** (owner, 2026-12-21: «нужно максимально убрать все такие лёгкие способы откосить от работы»): an
option of a `?` question with no level, a level with no why or a why that names nothing («уверен»), a level above the
evidence its why names; no `*` on a `?`
question where not every option is `вкус`; `вкус` on an option with a measured fact; a «what it changes» that only
repeats the label or says «ничего не меняется» / «как сейчас» (say what stays: the strip stays, the error goes on); a
question about a look with no screen; a question whose words say something moves («прыгает», «мигает», «анимация») with no
clip; a «Чем проверено» line that only says «проверено» / «тест прошёл», or a «Чем проверено» where no line names a
command in `code`, a file, a link or a number. Examples are
English; write yours in the person's language.

**The thing to choose between is on the card, never only under Details** (owner, 2026-12-11, of a page whose two texts
hid behind Details: «я там не вижу примеров ... Там просто вопросы, и я не вижу, с чего мне выбирать»). Texts to compare
(two answers, a demand beside a report) are each option's own `.html` scene, shown open side by side; a scene gets
`body{overflow:auto}` in its own style when its text is longer than the panel, since the shell starts every scene with
`overflow:hidden` for a mockup screen.

One answer, screens with marks:
````
```ask Hub: cards | main
? Calendar without the empty strip
Now an empty 40 px strip sits above the month.
> The strip shows on every month and on both themes; it comes from the old header's reserved height.
![Now](now.png#box=226,82,746,128:empty strip)
* Month right under the edge | The strip goes, the grid is 40 px higher | высокая: before and after shots in one window
  = Grid height: +40 px
  ![Month right under the edge](a.png#box=226,42,746,88:no strip)
- Keep as it is | The strip stays | высокая: today's screen
```
````
Several answers (`?+`, checkboxes; no recommendation):
````
? Which fixes go into the release
- Status in one word | New row in the check history
  ![Status in one word](q1-a.png)
- Labelled facts | New top of an opened check | вкус: both read well
````
Ordering (`?=`; the reader puts the options in order; no recommendation):
````
?= In which order to do the fixes
- Check row in the list | Every user sees it daily
- Top of an opened check | Builds on the new row
````
Text only, with facts (no screens at all is fine):
````
? How long to wait for the answer before an error
* 30 seconds | Error after 30 s of waiting | низкая: real wait time not measured
  = False errors: rare
  = Wait: up to 30 s
- 10 seconds | Error after 10 s | низкая: same unmeasured wait
  = False errors: often on a slow payer
  = Wait: up to 10 s
````
Cases (`~`: states of one comparison; each case holds a screen for every option, today first):
````
? Can the visit be billed (the block)
~ Aetna Medicare Advantage plan
![Now](now-managed.png) ![Answer on top](o1-managed.png)
~ Annual visit was recent
![Now](now-recent.png) ![Answer on top](o1-recent.png)
* Answer on top | One line per visit: «Can be billed now» | средняя: wording from rules.ts, not shown to a user
- Keep as it is | Grey chips and a table with dashes | высокая: today's screen
````
A report of done work (keep or go back; clips are fitted and one clock, see below):
````
? Header no longer jumps between tabs
The header grew 5 px on a tab switch and pushed everything down; the height is now constant.
![Before](hdr-before.mp4) ![After](hdr-after.mp4)
* Keep it | The header stands still on every tab | высокая: measured on every frame, about 3,100 measurements
- Revert | The header jumps 5 px again | высокая: the before clip shows it
````
A report option has no screen: «Было» is the question's first screen, «Стало» belongs to the recommendation. No before
shot: one screen and `![why there is none](-)` on the question; the page says «Снимка «как было» нет». A report page
carries only done work, a decision page only open choices (`FORMS.md`). The page kind follows the questions: «Done» when
every question has a revert option («Вернуть…», «Revert…», «Roll back…»), «Decide» otherwise, «Report» with no
questions; report.mts refuses a mix of keep-or-revert and open questions. Keep-or-go-back is for
a pure fix of a look already picked; a look the chat decides gets 2-3 variants (above).

**Screens, marks, motion.** A choice about a size, gap, alignment or colour is a shot of the real screen with the spot
boxed, never a description of pixels (owner, 2026-11-27: «13 или 14 px я не пойму, пока не покажешь скриншот со
стрелкой, лучше с линейкой»). Take the shots and measure first (`getBoundingClientRect`, `getComputedStyle`). Marks go
after `#` in image pixels of a PNG (CSS px times the shot's scale): `box=x1,y1,x2,y2[:label]` frames a spot (a label of
3-5 words becomes a numbered pin; a size goes in the label, `:16 px`), several joined with `;`. **Only `#box` and
`#dpr` are drawn; `#dim`, `#pad` and `#gap` are an ERROR.** A retina shot's density comes from `@2x` in its file name, the
PNG header, or `#dpr=2` (1 to 4). Crop a shot to the changed spot when the whole screen would show it small. Marks never cover the words they point
at; the page moves a box edge or a pin off text by itself. Motion (loading, a jump, a shift, an animation, a flicker) is
a clip pair of the real screen; **a clip starts within about a second of its first change** (trim the idle lead), and
clips of one question are fitted with `clipfit.mts` so the event lands at the same second and all end together. Prefer
a short mp4 or webm (a 4 s clip of 1280x800 is tens to hundreds of KB) over a GIF; keep the page under 15 MB.
**Recording a motion pair**: `node "${CLAUDE_SKILL_DIR}/record.mts" --before <url> --after <url> --out <dir>
[--viewport 1280x800] [--seconds 4] [--setup /?devLogin] [--setup-until '<js>'] [--wait-ms 0] [--track '<css selector>'] [--axis top|left]
[--gif] [--format mp4|webm]` records the same flow on both apps with Playwright at one viewport, cuts both clips to the
same window from navigation start, encodes them with ffmpeg (`D:\tools\ffmpeg-*` found by itself) and, with `--track`,
writes `track.chart.json`: where that element's top (or left) edge was on every frame; that is a measurement for
«Чем проверено» (one line of words), never a chart on the page. It prints the lines for an `ask` block; run it from a
project with Playwright, or set `REPORT_PLAYWRIGHT`. The browser is `AGENT_BROWSER_EXECUTABLE_PATH` (the agents' Helium)
when set, launched on a copy of a profile with its bundled uBlock Origin off when Helium's automation launcher is
there (`lib/helium.mts`); never download one (`playwright install`).

### What the reader sees

- **The viewer in every question**, modes **One** (one screen large), **Side by side** (the two chosen screens; «Show
  all N» on demand; the default for two or more screens, owner 2026-12-10), **Curtain** (two same-size screens, a
  drag line), **Overlay** (an opacity slider) and **Difference** (changed pixels
  painted over the screen, stills only). Curtain, Overlay and Difference need the same size (within 2 %); otherwise the
  question falls back to Side by side and says so. One mode for the whole page; one switch shows or hides marks on the
  whole page.
- **Left and Right are chosen apart**: two tab rows, one per side, the same option may sit on both. The side colours
  (cyan left, amber right) carry through the table and the full screen.
- **Full screen** fits the picture to the window with its legend and a strip of picks; the button that opened it, Esc
  or a click on empty space closes it. A screen opens at its own pixels (1:1) on request,
  and **Zoom** (−, the percent, +) enlarges the pictures up to 4x the fitted size; the canvas then scrolls.
- **The table**: one column per option, today first and the recommendation right after it; rows are what it changes,
  how sure, then your facts. Picks sit in the table and in the full-screen strip.
- **Clips** of one question run on one clock: play/pause, a scrubber with event markers, ← → one frame, Home/End, 0.5x,
  loop; the position survives a reload; a clip that fails shows an error in its place.
- **Answers**: a pick, a comment or Skip counts as an answer; quick answers are «Take all» on several answers, «Any
  order» on ordering, and, in the summary strip beside Copy answers, «Accept recommendations» (takes every recommended
  option). «Copy answers» is the filled accent button; its plain text starts with each chat's name and numbers
  each answer. Everything saves itself in the browser, so a reload keeps the answers.
- Width: up to 4 side by side at 2560, 2 at 1440 and 1280, one at a time on a tablet and a phone; no horizontal scroll,
  nothing moves on a pick, a hover or a switch.

`bars`: `label: number unit` per line (thousands with a space: `2 400`), `*` marks the one that matters,
`= what they count` is required; sizes only, signed numbers go in a table.
Also: tables (`| a | b |` with a `|---|` line) for side-by-side facts, `> ` for a warning or a way back,
```` ```svg ```` for a drawing nothing else fits (a `viewBox`, shapes and text only, `currentColor` for ink so it
reads in the dark theme),
`![caption](file.png)` for a real screenshot (embedded into the page), `![caption](clip.mp4)` or `.webm` for a screen
recording (embedded, muted, looping, with controls),
```` ```html height=420 ```` for anything else that shows the point (a chart, an animation, a three.js scene): its body is
a page of its own in a sandboxed frame, scripts run but cannot reach the page or the answers; without `height=` the frame
takes its content's height. Example: `${CLAUDE_SKILL_DIR}/example.md`.

### Every page handed to the owner

Built by `report.mts` from this source, never by hand, a mockup choice page included: each option's live `.html` file
is its screen, and each page is its own file straight on the Desktop (the LifeLines `kit/` copies of `compare.js` and
`ask.js` stay for the old pages until the kit moves; a new page does not use them). The page keeps what the owner
asked of every page («всё скачет... UX здесь страдает ужасно», 2026-12-02): nothing moves by itself, options are
equals (today is one option beside the variants, the pick sits on its own column), one dark theme, the page as wide as
the window with no horizontal scroll, the comment one line under the choice.

**Voice comments** (owner, 2026-12-22): when OxiYapper is on the machine, every comment field of a page with questions has a
microphone button, and report.mts starts the helper behind it (`voice.mts`: loopback only, ends after 8 idle hours or when the
app that started it closes). A page is not built without it where OxiYapper is set up. When the page says «Voice is off», run `node "${CLAUDE_SKILL_DIR}/voice.mts" start`; the owner
can double-click `voice.cmd` beside it. Nothing to write in the Markdown.

Before sending, the page passes `node ${CLAUDE_SKILL_DIR}/check.mts <page.html>... --shots <dir>` (widths
2560x1440, 1920x1080, 1440x900, 1280x800 and 390x844 unless `--widths` says otherwise; Playwright from the project,
`REPORT_PLAYWRIGHT=<folder with node_modules>` or `makarasty/walk-deps`; the browser as for record.mts). It prints `ok` or `FAIL` per page and width
and ends with `all checks passed`; anything else is not sent. A run narrowed by `--widths` ends with «passed at the asked
widths only» instead: good while fixing, not for sending. Look at every shot it writes. It fails on: horizontal
scroll or anything past the window edge, a console error, a picture or clip that does not load, a glyph off the centre
of its badge or button, text over text, the chat name in the bar squeezed below 14 characters, option columns that do
not line up, a mark off its picture or missing from the legend, a viewer mode that renders blank or is disabled without
a reason, Zoom in that does not enlarge the picture or a zoom label that does not take it back, Marks that do not hide or show everywhere, anything below moving when a pick, Marks, a comment, Details, the
Left/Right tabs or the case tabs change, full screen that does not cover the window or close on Esc, the same button
and an empty-space click (or closes after a curtain drag), clips off the shared clock by over 0.15 s or a scrub that
keeps playing, copied answers that miss a pick, comment or Skip, answers lost on reload or with storage blocked, and
Cyrillic in the page's own labels.

## 4. Blind reader (acceptance)

A page is done when a reader without your context understands it. Give one fresh agent (`model: "sonnet"`, `effort: "high"`) the `.md` path and
nothing about your work. If it needs to know who the reader is, give it a card written only from the person's own
messages and profile (their company, people, products), never from this work and never a term the page explains [M84].
Ask, in the page's language:
1. Retell in 3–6 sentences what this is about and what happened.
2. What must you do now, step by step, and which text goes into which chat?
3. Which decisions are asked, and what changes with each option, which is recommended and how sure?
4. What is not checked or unknown?
5. Every word, name, number or sentence you did not understand or had to guess, quoted.
Compare 1–4 with what you meant. Fix every miss and every quote in 5 that the person would not know either
(explain, replace or cut), rebuild, and ask one new reader. Stop when 1–4 are right and 5 holds nothing the person
lacks, or after three readers; «Чем проверено» then says how many readers ran and what they still could not follow.
For chat text that carries a decision or more than a few facts, reread it as that reader before sending.
The reader cannot see what the page left out: when the page retells a longer source (another report, a plan, a
log), also give one agent the source and the page and ask for every action, decision, risk and flag the page
dropped, weakened or added; fix each one. Neither agent gets a secret, a key or a patient's data: hand them the
page and source with those removed.

## 5. Reply

The exact path of the page, why it is a page, and one line on what the reader needs to do.

## 6. Before and after screenshots of UI work

One change is a pair in the chat (section 1). For several, or "отчёт со скриншотами": the same page as section 3, with one numbered
block per UI change, «Было» on the left and «Стало» on the right, and the answer «блок 23 сделано плохо, переделай».
A block without a «Было» shot is not a block: he rejected a page of only «after» shots (2026-12-02: «я не вижу
формата до-после… я хочу увидеть слева было, справа стало») and a page with much text and little to look at («много
текста, мало дела»). Shoot with `agent-browser-local` (the agent-browser skill): `agent-browser-local --session <s>
screenshot [<css selector>] <dir>/NN-before.png` saves a pixel capture at 1x straight into `<dir>` and costs no image
tokens, so steps 1-2 and the snippets below are skipped; `block`, `report` and the baseline are the same. The flow
below is for the browser pane, when only the pane holds the page (its sign-in): the pane's own screenshot goes only
into your context and cannot be saved, so the pane renders the page to PNG itself (html-to-image) and POSTs it to a
local receiver, and you get back one small JSON line. One take per change and the medium that fits it (still, clip pair, chart) are the
rules of sections 2 and 3; a motion pair is recorded with `record.mts` (section 3), and its `--setup` is opened first in
the same context (a sign-in carries over) and dropped from the video, `--setup-until '<js>'` is a page expression polled
until true (a sign-in that lands seconds later; LifeLines: `document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia?._s.get('auth')?.user?.id`).
Before recording against two servers, check that each serves the build you expect (a reused port can serve another build).

Shell variables do not survive between calls, so every command spells the full path: `node "${CLAUDE_SKILL_DIR}/shots.mts" <cmd> <dir> ...`. `<dir>` is a fresh
folder under the system temp dir for this task (it holds the PNGs, `blocks.jsonl`, `report.md`).

### Flow

1. Start the receiver in the background: `node "${CLAUDE_SKILL_DIR}/shots.mts" serve <dir>`. It prints `PORT=<n>`, writes `<dir>/.port`,
   and stops itself after 2 h without a valid shot, or on `stop`. It binds 127.0.0.1 only. `.port` holds
   `<port> <token>`: `/shot`, `/lib.js` and `/ping` answer 403 without that token (no web page can write
   into `<dir>`), and a Host other than `127.0.0.1:<port>` or `localhost:<port>` is refused. `snippet` bakes
   the token in, so always take the snippet from the command, never type the URL yourself. A dir holds at
   most 300 images and 500 MB. The html-to-image build is pinned by sha256; a mismatch deletes the cache
   and `/lib.js` answers 502.
2. Gate the pane before the first shot and again before each batch (`docs/BROWSER.md`, "The gate"): run the
   frame count twice, a second apart, and believe the second. Under ten frames the pane is blind and its
   render is a photo of a stopped page; ask the operator to display it, as that doc says.
3. For each UI change, number it `NN` and:
   - `node "${CLAUDE_SKILL_DIR}/shots.mts" snippet <dir> NN-before ['css-selector']` (single-quote the selector: a bare `#app` is a bash comment) prints one JS expression. Run it in the pane's
     `javascript_tool` BEFORE you edit. No selector: the visible viewport (the body clipped to
     innerWidth x innerHeight, scroll undone). With a selector: that whole element, however tall.
   - Edit. Wait on the condition that means rendered (a selector present, a flag flipped), not on a sleep.
   - The before-shot comes before the edit. If the edit is already made (a caller such as `ship`, or "покажи
     скриншотами" after the fact), the baseline is still required: build the old state and shoot it there (see
     "The baseline" below). Never skip it because the edit came first.
   - Run `snippet ... NN-after` the same way, in the same viewport and theme.
   - `node "${CLAUDE_SKILL_DIR}/shots.mts" block <dir> --title "..." --what "one line of what changed" --files a.vue,b.css --before NN-before --after NN-after --viewport 1280x720 --theme light --box 40,120,360,180`.
     Read the viewport from `innerWidth x innerHeight`; for a dark shot emulate the scheme first. `--box
     x1,y1,x2,y2[;x1,y1,x2,y2]` (image pixels of the shot) marks the changed spot on both shots; every before/after
     block gets one. Image pixels are CSS pixels times the shot's scale: take the rect with `getBoundingClientRect()`
     (as is for a viewport shot, minus the shot element's own rect for a selector shot) and multiply by
     `w / innerWidth` (the snippet returns `w`; on a 150 % display the PNG is 1.5x the CSS size). A shot the box does
     not fit gets no box and a warning. A box may carry a label (`--box 40,120,360,180:отступ 12 px`). A change of a
     size, gap or padding puts its measured number in the box label (`--box 40,120,360,180:padding 12 px`): the page draws
     only boxes; `--dim`, `--pad` and `--gap` are refused by shots.mts with an error that names `--box`, so leave them out. Measure with `getComputedStyle` and
     `getBoundingClientRect`, and multiply every coordinate by the shot scale.
     `--files` stays in `blocks.jsonl` for the chat and never reaches the page; keep paths out of `--title`, `--what` and
     `--note` too (the report shell warns when a question names one). The page shows each block's two shots in its viewer,
     «Было» left and «Стало» right, side by side by default with Curtain one click away, and a click opens them full screen.
   - Readable shots: `report` crops both shots of a block to the same rectangle, the `--box` marks plus 64 px
     of context (at least 480x270, inside the shot), and moves the marks to the crop (`crop-<N>-before.png`,
     `crop-<N>-after.png` in `<dir>`; the full shots stay in `<dir>`). A whole 1440-wide
     viewport at half the page width is 7 px text; a crop is not. No `--box`, a box that is most of the shot, or a
     PNG that is not 8-bit: the whole shot is shown. So every block gets a tight `--box` of the changed spot.
   - Density: the snippet renders at `min(devicePixelRatio, 2)` and the receiver keeps that beside the shot (`NN-before.dpr`);
     `report` adds `dpr=<scale>` to the mark fragment of every shot whose scale is not 1 (`#box=…&dpr=2`; marks stay in PNG
     pixels), so the shell draws a 2x shot at its CSS size. A shot made another way (Playwright on a scaled display) gets
     `block … --scale 2` instead.
4. After the work, write the page to the person's Desktop (`[Environment]::GetFolderPath('Desktop')`):
   `node "${CLAUDE_SKILL_DIR}/shots.mts" report <dir> --title "..." --out "<Desktop>/<Topic>.html" --chat-id ${CLAUDE_SESSION_ID}`
   (`--chat "<sidebar title>"` instead when the id has no Desktop title; neither flag is an error). It writes
   `<dir>/report.md` and renders it as in section 3, so the page has the same fixed shape as every report
   page: this chat's name on top, one question per block (title, one line of what changed, «Было» as the question's
   shot, «Стало» under the option «Оставить так»; the shots are embedded, so the file stands alone) and
   the buttons «Оставить так» / «Вернуть как было», Copy answers, and «Чем проверено» at the bottom. Give the person
   the path. The title names the subject; the lead line under it is by default only the count and what is asked, and the
   captions already say «Было» / «Стало», so say neither again. `--lead "one line"` replaces it with what the work was
   (not a repeat of the title). `--inline` is accepted and does nothing; a page over 15 MB prints a warning.
5. "блок N переделай ..." or the answer «Вернуть как было»: redo or revert only that block, take a new `NN-after`, `block <dir> --id N` with the changed
   fields, rebuild with the same `report` command to the same `--out`. Block numbers never change, so the
   person's references stay valid.
6. `node "${CLAUDE_SKILL_DIR}/shots.mts" stop <dir>` when the task is done.

### The baseline

A "было" shot that was not taken before the edit is taken now, from the old state, never left out:

1. The project's own way when it has one. LifeLines: `npm run check-server -- <port> --ref <commit>` (port 5191-5198)
   serves the tree as it was at `<commit>`.
2. Otherwise a git worktree at the commit before the change (for edits not committed yet that is `HEAD`):
   `node "${CLAUDE_SKILL_DIR}/shots.mts" baseline <dir> --ref <commit>` creates `<tmp>/pw-<sha8>` (a short path, a
   long one fails with "Filename too long"), records it in `<dir>/baseline.json` and prints the next steps. Install
   or link the dependencies there and run the project's usual dev server from that folder on its own port, never the
   one the person or another chat is using.
3. Shoot the same screens with the same viewport, theme and data as the after-shots (`NN-before`), then the pane
   goes back to the new state for the rest of the work.
4. Remove it with `shots.mts baseline <dir> --remove`. It unlinks every junction or symlink in the tree first (a
   `node_modules` junction in a LifeLines worktree: a recursive delete follows it and destroys the real
   `node_modules`) and stops if one is left. Never `rm -rf`, `Remove-Item -Recurse`, `rmdir /S` or
   `git worktree remove` on a worktree that has links. It only removes a folder it created (`pw-*`, listed in
   `baseline.json`).

`--note "no baseline: <why>"` stays only for a real impossibility, the old state cannot run at all (it does not
build, its data is gone), and the note says why. `report` warns for every block that has an after-shot and no
before-shot. A block with an after-shot and no before-shot is written with the shell's "no before shot" form on
the question, `![<the note, or the default line>](-)`, so the page says «Снимка «как было» нет: …» out loud.

### When the shot fails

The snippet returns `{"ok":false,"error":...}` when the page's CSP blocks the script, a cross-origin image
taints the canvas, the page is too large, or the render or upload takes over 20 s (it always returns JSON,
never hangs). Take one pane screenshot to look at it, and record the block
without an image: `block ... --note "no shot: <the error>"`. The report says the block has no image and
shows the note. Do not retry in a loop.

Fonts and images from another origin without CORS headers may render blank or fall back; the shot is a
re-render by html-to-image, not a pixel capture, so a pixel-exact claim needs the pane screenshot.

### Related

`/makarasty-tools:hold` (step 7), `blindtest` and `ship` can call this skill for UI changes; the caller
wires that. The report is in the person's language: `report --lang en` for a person who does not write Russian
(the default is Russian), and the titles and notes you write in that language too.

### Done when (section 6)

One change: its pair is in the chat. Several: every UI change has a numbered block with a before and an after shot (or the
reason there is none), the report page is on the Desktop and its path given, any baseline worktree is removed, and the receiver is stopped.

## 7. The walk in the running app

A pick on a mockup and «Оставить так» under a screenshot approve a drawing, not the app (owner, 2026-12-16: «я понажимал в
интерфейсе да ... но я не видел это в самом приложении»). So two kinds of work end one step later, after the mockups and
the page, which stay as they are: work the person asked to control strictly («строго», «не записывай как готово, пока не
согласуем»), and a screen or module built from their mockup picks. A small fix of a look already picked needs only section 6.

1. **Serve what will ship**: the merged commit on a port of its own, the project's own way (its CLAUDE.md says how), not
   your branch and not a server that reloads while others edit.
2. **Choose 4-10 stops**: every changed screen, each state the picks were about, and what a still cannot show (opening,
   switching, Back, reload). Each stop opens on a record that already shows the state; a missing one is seeded in the test
   environment, never «найди пациента, у которого...». What cannot be shown live is named with the reason.
3. **Walk every stop yourself first**, by the exact link, starting signed out: the right screen, what the stop promises
   happens, no console error. Fix what fails before the person sees it.
4. **The list goes in the chat**, not on a page: numbered, per stop the full link, what to press, what they should see. The
   first link signs them in. A button there that saves, sends or costs money is named. The last line: «ответьте по номерам:
   ок или что не так».
5. **The server stays up until they answer**; the message says so, and that one word here raises it again if a link is
   dead. A complaint is fixed, served on the same port, and only those stops come back.
6. **Until every stop has their ok the work is open**: no «готово», no «от тебя ничего не нужно», no card marked done. A
   brief that hands the work on says "the owner walks the running app by links"; "walks the page" lost this step once
   (T23 in `docs/COMPLAINTS.md`).
