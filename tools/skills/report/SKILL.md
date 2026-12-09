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
- **A page** when the person asks for one (a report, «отчёт», a file, page, HTML or PDF), or when the answer cannot
  fit chat: a picture chat cannot show, or many screens of text. A plan or an instruction for later is chat text
  unless they ask for its page.
- A standing rule like "files for me are HTML on my Desktop" says what a file looks like, not that every answer
  becomes a file.
- One topic is one file: the same subject the person asked about keeps its file name, and an update overwrites it.
  Never a new file per turn, never a file nobody asked for. The chat reply names the path and says why it is a page.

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
   clips, the stills, each state, the chart, a scene) lives in that question's `ask` block, never in a second section
   after it; several states are `~` views of the block (section 3). A «Было» / «Стало» pair outside its question fails
   `check.mts`. **The medium follows the change** (owner, 2026-12-03: «Ты не записываешь видео и гифки...
   что-то может быть графиком... можно скомбинировать»): motion (loading, a skeleton, a jump, a shift, an animation, a
   transition, a flicker) is a short video of before and after in the swipe (`record.mts`, section 3); amounts the
   decision is about (money, counts, durations) are a chart from the data (`.chart.json`); a static look is stills.
   Never a chart of pixels or positions: a jump is its clip (owner, 2026-12-09: «зачем показывать разницу в пикселях
   графиком?.. Лучше показать на примере гифкой»; report.mts refuses `"y":"px"`). A block whose words say motion and that shows only stills
   fails `check.mts`. A picture that repeats a sentence, or numbers that compare nothing, is noise. In chat:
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
**A look the chat decides gets 2-3 variants**, today's one of them, each a separate file on the live screen; one
«было / стало» with keep-or-revert is for a pure fix of a look already picked, and its context says what was broken
(owner, 2026-12-09: «в чём проблема была именно создать несколько вариантов интерфейса, чтобы я выбрал лучший?»;
report.mts refuses a keep-or-revert question about a look that names nothing broken). **Variants of a whole page, format or flow are separate files**, one full page per variant in one Desktop folder, named
so the names alone tell them apart; the chat lists their full links and asks which one, with no page wrapping them
(owner, 2026-12-09: «просто несколько файлов — я выберу лучший»). Variants of one part of a screen stay one decision page.

Write `<name>.md` in your scratchpad or the system temp dir (never on the Desktop) with the Write tool, which saves
UTF-8 (PowerShell 5.1 `Set-Content` turns Cyrillic into `?`), then:
`node "${CLAUDE_SKILL_DIR}/report.mts" <name>.md "<Desktop>/<Topic>.html" --chat-id ${CLAUDE_SESSION_ID}`
(`--chat "<title as in the sidebar>"` when the id finds no title). Every page has the same fixed skeleton, built by the
script so no chat can drift from it: the title in the top bar, the opening paragraph, the question cards, the rest of
the text, «Чем проверено» folded below, and the name of the chat that made it last (the reader pastes answers there) [M78]. A page with no
questions says «От тебя ничего не нужно». An ERROR names what is missing (the chat, «## Чем проверено», what an
option changes, how sure you are).
`<Topic>` is a short name of the subject that stays the same across updates («Stedi на проде»), not the title
sentence. Desktop: `[Environment]::GetFolderPath('Desktop')` on Windows, `~/Desktop` elsewhere. An `ERROR` writes no file:
fix the text and run again. A `NOTE` is advice. Never hand-write HTML or CSS; the look (dark only), window
and phone width are solved in the script. Markdown it reads, with pictures:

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
````
```ask Hub: cards, mockups, push (cont.)
Одна строка о том, что делает этот чат и что он сделает после ответа.
? Перенести ошибки «Cannot send…» во вкладку «Claim data»?
Сейчас они во вкладке «Other». ![Сейчас](before.png#box=410,62,610,118)
* Перенести | Ошибки про сумму лежат рядом с остальными ошибками претензии. | высокая: так сгруппированы остальные, прочитал код
- Оставить | Как сейчас.
  ![Станет](after.png#box=410,62,610,118)
```
````
````
```ask
? Календарь без пустой полосы
![Было](before.png#box=226,82,746,128:пустая полоса)
* Оставить так | Месяц сразу под краем. | высокая: до и после в одном окне
  ![Стало](after.png)
- Вернуть как было | Правка откатится.
```
````
`ask`: one block per chat that gets the answers, its sidebar title after `ask` (none: the page's own chat), and
`| <account>` after it when the script cannot find that chat's Desktop account itself (it looks the title up; one
machine can gather chats from several accounts and devices, so every chat name on the page carries its account). Lines
before the first `? ` are the block's one-line intro. `? question` (short; details on the next lines, with links and
shots); then options `* label | what changes if picked | level: why` (`*` = recommended, at most one) or `- label |
what changes`. Level is `высокая`, `средняя`, `низкая` (how sure you are of the facts behind it) or `вкус` for a
taste call; at least one option per question says it. Lines indented under an option add text or shots to it.

Whatever can be shown is shown: a choice about a size, gap, alignment or color is a shot of the real screen with the
spot boxed and its size on a ruler, never a description of pixels (the owner, 2026-11-27: «13 или 14 px я не пойму,
пока не покажешь скриншот со стрелкой, лучше с линейкой»). Take the shots and measure first (`getBoundingClientRect`,
`getComputedStyle`), however many it takes. Marks go after `#` in image pixels of a PNG (CSS px times the shot's scale):
`![Сейчас](now.png#box=56,146,420,226:текст 16 px&dim=434,154,434,170:16 px)`. `box=x1,y1,x2,y2[:label]` frames a spot
with a dashed box; a label (3–5 words) becomes a numbered pin on the box and a chip under the shot, the full words on
hover. `dim=x1,y1,x2,y2:size` is a ruler with its size written on it, vertical when x1=x2,
horizontal when y1=y2, with dashed level lines back to the first box (for font size: the letter box, top = line top +
(line-height − font-size)/2). Several of each join with `;`. Crop a shot to the changed spot when the whole screen would
show it small. A shot is measured at its size in the app: a 2x shot says `dpr=2` among its marks (`#box=…&dpr=2`),
or carries `@2x` in its file name or a 144 dpi pHYs; marks stay in its pixels. On the page it may grow up to its own
pixels (a 2x shot to twice that), and its half hugs it. A wide shot (more than twice as wide as tall, or one that side by
side would draw under 0.8 of its size) puts «было» above «стало» at the block's full width, so its words stay readable.
A box edge that would run over text or a control steps off it by itself, to 4 px of clear space (compare.js reads the
picture); its pin goes to the first corner of its box, in a fixed order, that covers nothing. Sizes the eye
cannot judge are shown as Figma does: `pad=x1,y1,x2,y2[:label]` hatches a padding (orange), `gap=x1,y1,x2,y2[:label]` the
space between two elements (violet), each with its size written inside (the label, or its thickness in CSS pixels). On
a live frame (a mockup) the same comes from the element: `data-mk-pad` draws its padding boxes from its computed style,
`data-mk-gap` the gaps between its children, sizes in the app's pixels; `.mk-mark` and `.mk-pin` are redrawn above the
frame, so nothing in it can cover or cut them: each box keeps its edges off every word; each pin goes to the first
corner of its own box (top-right, top-left, bottom-right, bottom-left, then the edge middles) that covers no word, sits on
no other card and is nearer to its own box than to any other; a size label goes beside a band too small for it. Keep a
pad or gap band between two visible edges and out from under a change box.

Shots to compare become the «Лента» (compare.js; owner's pick of 2026-12-09 among four formats): one **stage** per
block, the left side «Как сейчас» / «Было» named in orange above the picture's left end, the right side the option in
focus named in violet above its right end, «Шторка» (the default, owner 2026-12-03: «режим шторки я бы сделал базовым»)
or «Рядом» / «Друг под другом» above it. Under the stage a **ribbon of equal cards**, one per option (4 cards: 4 or
2 + 2): a thumbnail of its screen (a clip's frame at 80 %, a live frame scaled), letter badge, short name (the label
without «A: »), the first sentence of what changes (the rest and how sure you are on hover), «рекомендую» on the
recommended one, «слева» and its own «Выбрать» («Выбрано ✓» once picked). A click on a card puts it on the right, Shift
or «слева» on the left; the cards on show are outlined in their side's colour, the picked one filled. Options with no
screen are cards without a thumbnail. The question's own shot is «now/было», kept by the first option without a shot;
an option's shot is that option's screen, and one captioned with its letter alone (`![A](a.png)`) is named by the
option's label. A click on the stage (or Enter on a focused picture) opens the pair at the pictures' own pixels (one
image pixel to one screen pixel, never scaled), marks in place, the overlay scrolling to every edge, with its own switch
«Рядом | Друг под другом | Шторка»; a live frame opens at zoom 1; ×, Esc or a click closes it and the page is where it
was. In swipe a drag moves the line and each side shows only its own marks. A side may be a video (`.mp4`, `.webm`)
or an animated GIF or WebP: every moving screen of a block runs on one clock, so both sides start, loop, pause and seek
together, on the stage, in the card thumbnails' frame and the pair opened large, with one play/pause and one scrubber
under the stage; the line drags while they play. Which sides show what, swipe and its line come back on a reload.
Prefer a short mp4 or webm (a 4 s clip of a 1280x800 screen is tens to hundreds of KB) over a GIF (megabytes,
no pause on browsers without ImageDecoder); the page embeds clips, keep it under 15 MB.
A chart shot in a question, `![Время до ответа](wait.chart.json)`, is drawn under the stage of the same block, above
the cards; on its own line it is a figure. It is for amounts the decision is about (money, counts, durations), never
for pixels or positions: report.mts refuses a chart with `"y":"px"` (owner, 2026-12-09: a move is its clip). Its JSON is
`{"kind":"bars","unit":"мс","series":["Было","Стало"],"rows":[{"label":"Первый кадр","values":[1200,800]}]}` or
`{"kind":"line","x":"дни","y":"$","series":[{"name":"Было","points":[[0,120],[1,null],…]},…]}` (null is a gap).
**Several states of one change, one block**: a line `~ <step caption>` (unindented, after the question's lines, before
its options) starts a view; the shots, clips, GIFs, charts and scenes on the lines after it, and its text lines, belong
to that view. Two media in a view are its before and after (one swipe each, clips on their own clock); one is a single
screen; charts go under the view's pair (or are its screen when it has nothing else). Views follow each other inside the
block, numbered; the picks and the comment stand once, under the last view. With views, no shot sits on the question
or an option. **A question compares one pair** (owner, 2026-12-09: two views that each paired other options over one
row of four picks read as «2 вопроса и варианты ответа, где можно выбрать только один»): views are states of one
comparison, so every view shows the same screens. A caption that names an option (its label, its start before «:», or a
phrase only it holds; «Сейчас», «Было» for today) makes that screen the option's, and its pick stands under it. Views
pairing different options, each named once, become one comparison by themselves (the screens go onto their options and
every option gets its card); anything else is an ERROR. Cases times options: each view holds every option's screen
(the cards under the last view set the right side of every view), e.g. `~ Сверху` then `![Сейчас](a.mp4) ![Как в ветке](b.mp4)
![На своём месте](c.mp4)`. A small live scene is a shot too: `![Модель](scene.html#w=640&h=360)` inlines that HTML file into a frame
that runs its scripts with no origin and no network (CSP: inline and data: only), drawn like a live frame. Example:
````
```ask
? Подписи часов закреплены при прокрутке вбок
~ Прокрутка вправо и обратно
![Было](scroll-before.webm) ![Стало](scroll-after.webm)
~ Кадр в середине прокрутки
![Было](mid-before.png#box=2,24,72,400:часов не видно) ![Стало](mid-after.png#box=2,24,72,400:часы на месте)
* Оставить так | Час всегда виден. | высокая: видео до и после
- Вернуть как было | Часы снова уезжают.
```
````
A view may also hold a GIF pair, a scene beside a still (`![Было](a.png) ![Стало](scene.html)` is side by side; swipe
needs two pictures or clips of one size), or a chart of amounts under a clip pair. A page built another way (a mockup choice page)
nests its `[data-dv]` blocks in `<div class="dv-views"><section class="dv-view">…</section></div>` the same way, live
`.frame` screens included, and marks every block but the last with `data-dv-nopick`.
**Recording a motion pair**: `node "${CLAUDE_SKILL_DIR}/record.mts" --before <url> --after <url> --out <dir>
[--viewport 1280x800] [--seconds 4] [--setup /?devLogin] [--setup-until '<js>'] [--wait-ms 0] [--track '<css selector>'] [--axis top|left]
[--gif] [--format mp4|webm]` records the same flow on both apps with Playwright at one viewport, cuts both clips to the
same window from navigation start, encodes them with ffmpeg (`D:\tools\ffmpeg-*` found by itself) and, with `--track`,
writes `track.chart.json`: where that element's top (or left) edge was on every frame, before and after; that is a
measurement for «Чем проверено» (one line of words), never a chart on the page. It prints the
lines for an `ask` block; run it from a project with Playwright, or set `REPORT_PLAYWRIGHT`.
A report of done work: the question shot is the
before, `* Оставить так` carries the after, `- Вернуть как было` has none. No before: one screen and the line
«Снимка «как было» нет»; say why with `![why](-)` on the question. Two question shots and no option shots read as before
and after, the first option keeping the after. A question with only its own shot shows it whole above option cards, the cards one column of the shot's width from its left
edge, in balanced rows (4 cards: 4 or 2 + 2, never 3 + 1). A box label is just its words: the pin gives the number.

Each question's picks are its cards (keys 1–9, arrows to the next question), and under the ribbon a quiet one-line comment, narrower than the block and centred, with «Точка» as a small icon beside it (a
lettered point on any shot, «а», «б», never a digit like the chat's marks; its note is typed right beside it, and the
dot says it on hover; copied with the answers). One bar on top: «Блок N из M» (the block in view, its arrows off at the
ends; a mockup page: «N из M» as plain text), the title and «Ответ в чат «…» · аккаунт …» (never cut: when one row
would cut them, two rows, then the buttons turn to icons; the name copies itself on a click), the eye (marks shown or
hidden), the answered count (not on a one-question page), «Принять рекомендованные» («Оставить всё как стало», short
«Всё как стало», when every recommendation keeps the change; done until something changes), «Скопировать ответы» (quiet
while nothing is answered and saying so; «Скопировать ответ» on a one-question page; the brand colour with «все N» once
all are; «Скопировано» for 4 s), whose plain text starts with the chat's name and numbers each answer; everything saves
itself in the browser. The shell's words are one face and size on every page (a mockup frame keeps its own). Each side of the stage is headed by what it shows;
«Шторка» lays the two over each other in one box of the same size. Below everything, one centred column: the
notes box (pages with several questions, or none), «Чем проверено» folded with its proven and unproven counts, the
block's intro line and the same chat line. Several `ask` blocks keep a slim header and intro each, and the «Нужно от
тебя» line. Questions are numbered straight through the page.
Dark only; the page is the window's width.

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

**Every page handed to the owner, from this script or built another way (a mockup choice page), keeps these** (his
review of the 2026-12-02 decision pages: «всё скачет... UX здесь страдает ужасно»). The shell that keeps them is
`compare.js` + `compare.css` beside this file (LifeLines `kit/decide.js` and `decide.css` are byte copies); a page built
another way inlines them before `ask.js` instead of drawing its own:
- Nothing moves by itself. A pick, a hover, a card or mode switch, scrolling or loading never changes a size or a position: a
  selected state changes colour, never font weight or width (room for a mark is always reserved), and a scale is set
  once per page, not per view.
- Options are equals. What exists today is one option beside the variants, a card like the variants, viewable on either side of the stage.
  The button that picks is on the card of the thing it picks; never a row of answers for things that are not on screen.
- One theme (his dark) unless colour is the decision. One slim top bar: which page of how many, the title, the chat
  that asks and its account (its name copies on a click; no separate copy button), the answered count and «Скопировать
  ответы». The same chat line closes the page. Each side of the stage is headed by what it shows now.
- The comment is one line under the choice, opening when used, and there is no second notes box on a one-decision page.
- Page width is the window: no horizontal scroll, no white scrollbar corner (`color-scheme: dark`). Even gaps; what
  sits below the content (comment, folded proof, the chat line) is one centred column.
- Before sending, every page passes `node "${CLAUDE_SKILL_DIR}/check.mts" <page.html> --shots <dir>` (run from a project
  that has Playwright, or set `REPORT_PLAYWRIGHT`): at 1920, 1440 and 1280 it fails on horizontal scroll, a wrapping
  bar, a glyph or badge off centre by more than half a pixel, text over text, a mark off its target or drawn twice,
  anything that moves on a hover, pick, switch, swipe or comment focus, a button whose words change, a swipe drag that
  does not move the divider, pin mode that fails in swipe or leaks to other blocks; and on what the second red team
  found (the list heads check.mts): pins and box edges on words, digit contrast, a squeezed title or chat name, dead
  pointer cursors, answer rows, block and pick widths that differ, swipe keys, chips, picks and clicks, tablist keys,
  keyboard zoom, fast paging, points, reload, the eye, the zoom; and (round 7) a pair that does not open in swipe, a
  block whose words describe motion (скелетон, загрузк…, скачок, прыгает, анимац…, мига…, skeleton, loading, jump, shift,
  flicker) with only still pictures, clips of one block that do not play or drift apart over 0.15 s, and a swipe drag
  that pauses them; (round 8) a «Было» / «Стало» pair of media outside every question block on a page that has
  question blocks («media split from its question»); (round 10) a lone shot that runs out of its block, option cards off
  its left edge, option rows not balanced or of uneven height, a phrase said twice in one line, a chip that says its number
  twice, a red box in a marked shot that no mark explains; it warns (fails nothing) on a red box in an unmarked shot and on
  a shot above option cards that carry no screen (a choice between looks shows each option as its screen); (round 11) a
  question's block holding more than one comparison (views pairing different options over one row of picks); (round 12, the «Лента») a card click that does not put its screen on the right or moves
  anything, «слева» that does not put it on the left, one screen on both sides, other views not following, a pick that
  fills another card or says nothing, cards of uneven width or height or rows not balanced. Fix until `all checks passed`, then look at every shot it wrote.

## 4. Blind reader (acceptance)

A page is done when a reader without your context understands it. Give one fresh agent (Sonnet) the `.md` path and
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

For "покажи скриншотами", "как было, как стало", "отчёт со скриншотами": the same page as section 3, with one numbered
block per UI change, «Было» on the left and «Стало» on the right, and the answer «блок 23 сделано плохо, переделай».
A block without a «Было» shot is not a block: he rejected a page of only «after» shots (2026-12-02: «я не вижу
формата до-после… я хочу увидеть слева было, справа стало») and a page with much text and little to look at («много
текста, мало дела»). The pane's own screenshot goes only into your context and cannot be saved, so the pane renders
the page to PNG itself (html-to-image) and POSTs it to a local receiver, and you get back one small JSON line: a report
of 30 blocks costs no image tokens. One take per change and the medium that fits it (still, clip pair, chart) are the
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
   - The before-shot comes before the edit. If the edit is already made (a caller such as `finish`, or "покажи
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
     size, gap or alignment also gets `--dim x1,y1,x2,y2:14 px` (a ruler with its measured size: vertical when x1=x2,
     horizontal when y1=y2; several joined by `;`), so the owner sees the number on the picture instead of reading it.
     A change of a padding or of the space between two elements gets `--pad x1,y1,x2,y2[:label]` (hatched orange: the padding
     area) or `--gap x1,y1,x2,y2[:label]` (hatched violet: the space between the elements), several joined by `;`, the size
     written inside. Measure the padding with `getComputedStyle(el).paddingTop/Right/Bottom/Left` against
     `el.getBoundingClientRect()` (a top padding is the band `x1=rect.left, y1=rect.top, x2=rect.right, y2=rect.top+paddingTop`),
     a gap as the empty band between the two rects (`a.bottom` to `b.top` over their shared width), and multiply every
     coordinate by the shot scale. `report` carries pad and gap through the crop like the box.
     `--files` stays in `blocks.jsonl` for the chat and never reaches the page; keep paths out of `--title`, `--what` and
     `--note` too (the report shell warns when a question names one). The page shows each block's two shots on its stage,
     «Было» left and «Стало» right, opening as a drag-curtain («Шторка»; «Рядом» puts them side by side) and a click that opens
     a shot 1:1.
   - Readable shots: `report` crops both shots of a block to the same rectangle, the `--box`/`--dim`/`--pad`/`--gap` marks plus 64 px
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
   the buttons «Оставить так» / «Вернуть как было», «Скопировать ответы», and «Чем проверено» at the bottom. Give the person
   the path. The title names the subject; the lead line under it is by default only the count and what is asked, and the
   stage already says «Было» / «Стало», so say neither again. `--lead "one line"` replaces it with what the work was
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

`/makarasty-tools:hold` (step 7), `blindtest` and `finish` can call this skill for UI changes; the caller
wires that. The report is in the person's language: `report --lang en` for a person who does not write Russian
(the default is Russian), and the titles and notes you write in that language too.

### Done when

Every UI change has a numbered block with a before and an after shot (or the reason there is none), the report
page is on the Desktop and its path given, any baseline worktree is removed, and the receiver is stopped.
