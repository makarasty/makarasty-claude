# Which form shows what (report skill, read before writing a page)

The owner reads every page cold, among other chats, and decides from it. A page works when each block asks one thing and
shows it on the real screen, in the one form that makes the answer obvious (owner, 2026-12-09: «просто какие-то
картинки, где непонятно, что выбирать и как работать с этим»). This file is the choice of form; SKILL.md has the markup.

## Two documents, never one

| Document | Holds | Options of every block |
|---|---|---|
| Report «что сделано» | done work, before beside after, what was checked | «Оставить так» / «Вернуть как было» |
| Decision page «что решить» | variants not built yet, today one of them | one per variant, «Оставить как сейчас» |

report.mts refuses a page that mixes the two: done work goes in its report, the open choices in their decision page, each
with its own link in the chat answer.

## A look the chat decides: 2-3 variants, never one

When the chat itself decides how something looks (a new screen, a changed layout, words, colours, an order), it does
not build one version and ask keep-or-revert: it builds 2-3 real variants on the live screen, today's look one of them,
each a separate file, and the owner picks a file (owner, 2026-12-09: «Я не понимаю, в чём проблема была именно создать
несколько вариантов интерфейса, чтобы я выбрал лучший?»). A single «было / стало» with «Оставить так / Вернуть как
было» is only for a pure fix: something broken in a look he already picked (a jump, a cut word, an overlap). The
question's context says what was broken; report.mts refuses a keep-or-revert question that talks about a look and
names nothing broken.

## A choice between whole pages: one file per variant

When the variants are whole pages, formats, flows or templates (not one part of a screen), each variant is its own full
file and the owner picks a file (owner, 2026-12-09: «не нужно было делать один файл, в котором я выбираю, а просто
несколько файлов — я выберу лучший, который мне понравится»). One folder on the Desktop, one file per variant named so
the names alone tell them apart (`1 Лента.html`, `2 Слайды.html`, never `variant-a.html`), every file complete on its
own and built on the same content. The chat message lists the files with their full links and asks which one; no page
that wraps them. A choice between variants of one part of a screen (a row, a header, a button) stays one decision page.

## One block, one question, one comparison

- A block compares one set of screens: today and the variants (or before and after). Its picks stand in the table
  under the viewer, today first and the recommendation right after it.
- Several states of the same comparison (top of the list, scrolled; five patients) are `~` cases of the one block, each
  case showing the SAME options.
- Two different comparisons are two questions. report.mts merges cases that pair different options when it can, and
  refuses otherwise.

## The form for the data

| What the owner must judge | Form | Why |
|---|---|---|
| A look: layout, words, colour, a mark that moved | stills of the real screen, one per option, marks boxed (`#box`) | the eye compares pictures, not descriptions |
| A small difference between two same-size screens | the Curtain viewer mode, or Overlay, or Difference (one click from Side by side, the default) | the line shows the change in place |
| Motion, a jump, a move, what happens after a click | a before/after clip pair (mp4/webm, or GIF) on the real screen, fitted with `clipfit.mts` | he sees it happen; a still cannot show a jump |
| Amounts, money, durations, counts the decision is about | a bar chart (`kind: bars`) | one glance, the unit on the axis |
| Several facts per option (price, risk, what breaks) | a table, one row per option | a paragraph per option is not read |
| What calls what, where it broke, a timeline | a `flow` block | arrows beat prose |
| A size or gap in pixels | a shot with the spot boxed (`#box`) and the measured size in its label | «13 или 14 px я не пойму, пока не покажешь» |

Never a chart of pixels: a jump, a shift or a header that grew is shown as the before and after clip of the real screen,
not as a line of positions over time (owner, 2026-12-09: «зачем показывать разницу в пикселях графиком? Это вообще
непонятно и ничего не даёт. Лучше показать на примере гифкой»). report.mts refuses a chart whose y axis is `px`. A
measurement still goes in «Чем проверено» as one line of words («высота шапки на каждом кадре: всегда 34,7 px»).

Words on the page: the question (at most about 12 words), one line of context, one short line per option (what changes),
the confidence on every option with what it rests on, today's state included. Everything else goes below the questions or
into «Чем проверено».

## Clips and their timing

1. Record both sides of one flow with `record.mts` (same viewport, same start), or take your own recordings.
2. Fit them: `node clipfit.mts <out> before.mp4@<event s> after.mp4@<event s> [--gif]`. The event second is the moment
   that matters in each clip (the click, the answer arriving); clipfit holds the first frame of the clip whose event
   comes earlier so the events coincide, and holds the last frames so all clips end together. Without `@`, the clips
   only get one length.
3. Put the fitted clips in one question: the page plays every clip of it on one clock with one play/pause and scrubber.
   A clip starts within about a second of its first change; trim an idle lead before fitting.
4. mp4 plays and pauses everywhere and is small (a 15 s 932 px clip: about 0.7 MB as mp4, 2-3 MB as GIF); `--gif` makes
   the GIF too when a GIF is asked for or the page goes somewhere mp4 does not play.

## The checks every page passes

- report.mts ERRORs: a question without options, an option of a one-answer question without a level and its why (today's
  state too), a level above the evidence its why names (a guess at most средняя, not measured низкая), a one-answer question with no recommendation unless all is taste, taste on a measured fact, a «what
  changes» that repeats the label, a look with no screen, motion with no clip, a proof line that only says «проверено» or
  a proof with nothing to re-run or open, a mixed report and decision page, cases that compare more than one pair, a
  pixel chart, a shot outside its picture's size. The full list is in SKILL.md section 3.
- check.mts on the built page; the list of its checks is in SKILL.md section 3. Fix until it ends with `all checks
  passed`, which it prints only for a run at every default width (a `--widths` run says what it left out), then look at
  every shot it wrote.
