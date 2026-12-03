---
description: "Builds an HTML report of UI work with numbered before and after screenshot blocks. before and after screenshots / покажи скриншотами, как было как стало, отчёт со скриншотами. Not text summaries (report)."
argument-hint: [what UI change to document]
---

The person reviews UI work as a report of numbered blocks, each with "было" on the left and "стало" on the
right, and answers "блок 23 сделано плохо, переделай". A block without a "было" shot is not a block: he
rejected a page of only "after" shots (2026-12-02: «я не вижу формата до-после… я хочу увидеть слева было,
справа стало»), and a page with much text and little to look at («много текста, мало дела»). The pane's own screenshot goes only into your context and
cannot be saved. So the pane renders the page to PNG itself (html-to-image) and POSTs it to a local
receiver, and you get back one small JSON line. A report of 30 blocks costs no image tokens.

**One take per change** (owner, 2026-12-03: «это выглядит как 2 разных тейка, а по факту должно быть одним тейком»):
everything that shows one change (the clip pair, the still pair, each state, its chart) goes into that change's one
block, never a second section of «Было:» / «Стало:» media after it (check.mts fails that). Several states are `~` views
of one question (report SKILL.md section 3): e.g. `~ Прокрутка` with the clip pair, `~ Кадр в середине` with the still
pair, `~ По времени` with the chart; the picks stand once under the last view.

**The medium follows the change** (owner, 2026-12-03: «скелетоны те можно было показать гифкой... я хочу, чтобы ты
записывал видео, гифки и другой контент»): a change of motion (loading, a skeleton, a jump or shift, an animation, a
transition, a flicker) is a short clip of before and after, played in sync in the swipe the page opens with; numbers (a
position over time, timings) are a chart; a static look is stills; one block may carry clips and a chart together. A
stills-only block whose words say motion fails the report's `check.mts`. Record a motion pair with one command:

`node "${CLAUDE_SKILL_DIR}/record.mts" --before <url> --after <url> --out <dir> [--viewport 1280x800] [--seconds 4] [--setup /?devLogin] [--setup-until '<js>'] [--wait-ms 0] [--track '<css selector>'] [--axis top|left] [--gif] [--format mp4|webm]`

Each side gets its own Chromium context at that viewport; `--setup` is opened first in the same context (sign-in carries
over) and dropped from the video; `--setup-until` is a page expression polled until true (a sign-in that lands seconds
later; LifeLines: `document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia?._s.get('auth')?.user?.id`); the recorded page starts on a marker frame the trim finds, so both clips start at
navigation start and last `--seconds` exactly. Out come `before.mp4` and `after.mp4` (H.264, a keyframe every 12 frames
so the scrubber is quick; `--format webm` for VP9; `--gif` adds GIF fallbacks), with `--track` a `track.chart.json` of
that element's top (or `--axis left`) edge on every frame, and the lines of an `ask` block (question shot = before,
`* Оставить так` carries the after, the chart under them). Playwright comes from the project (or `REPORT_PLAYWRIGHT`),
ffmpeg from `FFMPEG`, `D:\tools\ffmpeg-*\bin` or PATH. Before recording against two servers, check that each serves the
build you expect (a reused port can serve another build). Build the page with the report skill from those lines.

Shell variables do not survive between calls, so every command spells the full path: `node "${CLAUDE_SKILL_DIR}/proof.mts" <cmd> <dir> ...`. `<dir>` is a fresh
folder under the system temp dir for this task (it holds the PNGs, `blocks.jsonl`, `report.md`).

## Flow

1. Start the receiver in the background: `node "${CLAUDE_SKILL_DIR}/proof.mts" serve <dir>`. It prints `PORT=<n>`, writes `<dir>/.port`,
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
   - `node "${CLAUDE_SKILL_DIR}/proof.mts" snippet <dir> NN-before ['css-selector']` (single-quote the selector: a bare `#app` is a bash comment) prints one JS expression. Run it in the pane's
     `javascript_tool` BEFORE you edit. No selector: the visible viewport (the body clipped to
     innerWidth x innerHeight, scroll undone). With a selector: that whole element, however tall.
   - Edit. Wait on the condition that means rendered (a selector present, a flag flipped), not on a sleep.
   - The before-shot comes before the edit. If the edit is already made (a caller such as `finish`, or "покажи
     скриншотами" after the fact), the baseline is still required: build the old state and shoot it there (see
     "The baseline" below). Never skip it because the edit came first.
   - Run `snippet ... NN-after` the same way, in the same viewport and theme.
   - `node "${CLAUDE_SKILL_DIR}/proof.mts" block <dir> --title "..." --what "one line of what changed" --files a.vue,b.css --before NN-before --after NN-after --viewport 1280x720 --theme light --box 40,120,360,180`.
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
     `--note` too (the report shell warns when a question names one). The page shows each block's two shots as halves,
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
   `node "${CLAUDE_SKILL_DIR}/proof.mts" report <dir> --title "..." --out "<Desktop>/<Topic>.html" --chat-id ${CLAUDE_SESSION_ID}`
   (`--chat "<sidebar title>"` instead when the id has no Desktop title; neither flag is an error). It writes
   `<dir>/report.md` and renders it with the report skill, so the page has the same fixed shape as every report
   page: this chat's name on top, one question per block (title, one line of what changed, «Было» as the question's
   shot, «Стало» under the option «Оставить так»; the shots are embedded, so the file stands alone) and
   the buttons «Оставить так» / «Вернуть как было», «Скопировать ответы», and «Чем проверено» at the bottom. Give the person
   the path. The title names the subject; the lead line under it is by default only the count and what is asked, and the
   halves already say «Было» / «Стало», so say neither again. `--lead "one line"` replaces it with what the work was
   (not a repeat of the title). `--inline` is accepted and does nothing; a page over 15 MB prints a warning.
5. "блок N переделай ..." or the answer «Вернуть как было»: redo or revert only that block, take a new `NN-after`, `block <dir> --id N` with the changed
   fields, rebuild with the same `report` command to the same `--out`. Block numbers never change, so the
   person's references stay valid.
6. `node "${CLAUDE_SKILL_DIR}/proof.mts" stop <dir>` when the task is done.

## The baseline

A "было" shot that was not taken before the edit is taken now, from the old state, never left out:

1. The project's own way when it has one. LifeLines: `npm run check-server -- <port> --ref <commit>` (port 5191-5198)
   serves the tree as it was at `<commit>`.
2. Otherwise a git worktree at the commit before the change (for edits not committed yet that is `HEAD`):
   `node "${CLAUDE_SKILL_DIR}/proof.mts" baseline <dir> --ref <commit>` creates `<tmp>/pw-<sha8>` (a short path, a
   long one fails with "Filename too long"), records it in `<dir>/baseline.json` and prints the next steps. Install
   or link the dependencies there and run the project's usual dev server from that folder on its own port, never the
   one the person or another chat is using.
3. Shoot the same screens with the same viewport, theme and data as the after-shots (`NN-before`), then the pane
   goes back to the new state for the rest of the work.
4. Remove it with `proof.mts baseline <dir> --remove`. It unlinks every junction or symlink in the tree first (a
   `node_modules` junction in a LifeLines worktree: a recursive delete follows it and destroys the real
   `node_modules`) and stops if one is left. Never `rm -rf`, `Remove-Item -Recurse`, `rmdir /S` or
   `git worktree remove` on a worktree that has links. It only removes a folder it created (`pw-*`, listed in
   `baseline.json`).

`--note "no baseline: <why>"` stays only for a real impossibility, the old state cannot run at all (it does not
build, its data is gone), and the note says why. `report` warns for every block that has an after-shot and no
before-shot. A block with an after-shot and no before-shot is written with the shell's "no before shot" form on
the question, `![<the note, or the default line>](-)`, so the page says «Снимка «как было» нет: …» out loud.

## When the shot fails

The snippet returns `{"ok":false,"error":...}` when the page's CSP blocks the script, a cross-origin image
taints the canvas, the page is too large, or the render or upload takes over 20 s (it always returns JSON,
never hangs). Take one pane screenshot to look at it, and record the block
without an image: `block ... --note "no shot: <the error>"`. The report says the block has no image and
shows the note. Do not retry in a loop.

Fonts and images from another origin without CORS headers may render blank or fall back; the shot is a
re-render by html-to-image, not a pixel capture, so a pixel-exact claim needs the pane screenshot.

## Related

`/makarasty-tools:hold` (step 7), `blindtest` and `finish` can call this skill for UI changes; the caller
wires that. The report is in the person's language: `report --lang en` for a person who does not write Russian
(the default is Russian), and the titles and notes you write in that language too.

## Done when

Every UI change has a numbered block with a before and an after shot (or the reason there is none), the report
page is on the Desktop and its path given, any baseline worktree is removed, and the receiver is stopped.
