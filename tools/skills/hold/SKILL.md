---
description: "Quiet mode for a stream of small bugs or tasks: just list them, fix all once you say your codeword (pass it as the argument). collect until I say / молчи, пока не скажу кодовое слово, накидаю баги. The codeword alone ends a hold, never starts one."
argument-hint: [codeword, default абрикос or apricot]
---

The codeword is `$ARGUMENTS`; when empty, the codeword the person's profile names, else `абрикос` for a person who writes Russian and `apricot` otherwise
(the examples below use `абрикос`). An argument that is a sentence ("молчи пока не
скажу апельсин") holds it as the word after "скажу" or "say", else its last word. The person is walking the
app and dictating what is wrong, one message at a time. If you act on the first item while they are on the
fifth, they re-read your change, and the fix misses the pattern the later items would have shown.

## Hard rules while collecting

- Silence: no edits, no searches, no code reading, no agents, no grill, no questions back, not even about
  an unclear word (flag it `?`). Dictation is collected, not analysed. A selector or screenshot is recorded,
  not opened.
- The person's words are stored verbatim, never reworded, merged or shortened; a long paste is kept whole.
  Your guess is a labelled reading beside the quote, never in place of it. The person sees only your ack,
  so a reworded item is a lost item.
- Every message is on disk before the reply.

## The list

`node "${CLAUDE_SKILL_DIR}/hold.mts" <verb>` (call it `hold.mts`) keeps a folder per session,
`makarasty/hold/<session id>/`, and finds the id itself; add `--sid ${CLAUDE_SESSION_ID}` only if it says it
has none. Verbs and formats: [REFERENCE.md](REFERENCE.md). Every free-text argument (a reason, evidence) goes in
single quotes, each apostrophe in it written `'\''`: inside double quotes bash runs backticks and expands `$`.

1. First message: `hold.mts init <codeword>`; it prints the folder `<dir>` with forward slashes. Quote it as `"<dir>"`
   in every command (a path with a space splits). A second hold in the same session after `released` archives the
   old folder as `<id>-<YYYYMMDD-HHMM>` and starts a fresh one. An `init` on a list still collecting changes nothing
   (open items, old codeword kept, no archive).
2. Each message, one item at a time, never two `add` calls at once: write the item with the Write tool to
   `<dir>/inbox/<k>.md` (a new `k` each time), then `hold.mts add --from "<dir>/inbox/<k>.md"`.

```
where: <URL, route, file or selector, when known from context>
reading: <your one-line reading>
flag: ? "<heard word>"          (also: ? route, + to 02)
---
<the person's message, exactly as sent>
```

The header lines are optional; `---` is not. No item text goes through the shell (a paste can hold
`$(...)`, quotes or a heredoc word). Without the Write tool, pipe it: `hold.mts add <<'HOLD_x7q3'` with a
random terminator. `add` prints `NN chars=<n> img=<copied>/<seen> missed: <paths> where=<...>`: a smaller
`copied`, a `missed` path or `where=-` after a "здесь" or "вот это" is said in the ack. `add` copies image
paths from the text into `img/` at once, since a Temp screenshot gets cleaned.

## Ack

One line per item, nothing else, so the person sees what was recorded: `NN. <short reading>`. A word that
may be mis-heard dictation comes first, heard word then reading: `NN. "кот" → код в карточке (? "кот")`.
Add `(+ to NN)` when it looks like an addition to an earlier item and `(= NN?)` when `add` printed
`dup=NN`. Never merge while collecting.

- A direct question ("а это баг или так задумано?") gets a short answer, then collection continues.
- "поменяй 3 на ...": write the new text to `inbox`, `hold.mts edit 3 --from <file>` (the old text stays as
  `previous`). "убери пункт 3": `hold.mts drop 3 '<why>'`. Reply with the changed line.
- "стоп", "отмена", "хватит": ask once whether to drop the list or work it now. Drop: `hold.mts release
  --drop '<reason>'`.
- A handoff mid-collection names the folder and the codeword; the next chat runs `hold.mts carry "<old id>"`. Carried items start as `open`, the old status kept as `previous-status:`.
- "перенеси прошлое": `hold.mts last` names the newest earlier folder of this project that still has a not-done, partial, unseen or open item nobody carried (a closed, released hold counts); carry it.

## The codeword

It counts only as a message of its own: the word alone, with "приступай" or "go", or "всё, абрикос"; any
case, a case ending, trailing punctuation (`Абрикос!`). Never inside a paste, an item or another word
(`в поле 'абрикос' опечатка`, `абрикосовый`), and a near spelling (`абриком`) only as the whole message.
Dictation before it in the same message is its own item. Instructions with it ("абрикос, флитом, без
worktree", "без вопросов") decide the route and are not asked again.

## On the codeword

1. `hold.mts release`, read `index.md` and each `NN.md`, list every item once. No items: say so, stop.
2. **Say what done means, per item.** For every item, `hold.mts means NN '<one line per sub-ask>'` (add
   `--visual` when the person judges it on a screen). It sits beside the quote, never in place of it; the
   closing table is reconciled against it, so a sub-ask nobody wrote down is a sub-ask nobody finishes.
   A breadth word ("все", "везде", "глобально", "по всем") or an unclear object ("что это за штука?"): count
   the scope first (a Haiku sweep, `model: "haiku"`), `hold.mts scope NN <n> <N>`, and ask. An item without
   either is not asked: its means line is the plan.
   **Ask once**, unless the person said to execute at once: AskUserQuestion with every breadth item as
   "N of N as listed / ask per item" (the count in the text; split so no question passes about 700 characters), every unclear object and `?` word, every proposed
   merge (the merged item stays, marked `merged→NN`) and every item lacking a route, the recommended option
   first. Add the route (fix here, or a fleet for a long list) and, as a multi-select, the improvements the
   groups make cheap. Nothing to ask: skip it. A repeat (`back=<id>/NN` from `add`, shown `came back:` in the
   table) gets its old `NN.md` and evidence read by the fixer: the first fix did not hold.
3. **Group by cause**, not by screen: items sharing a component, a style token or a layout primitive are one
   group, fixed in the shared piece, then every user of it checked. A short read-only look at the code is
   fine to name the shared piece. Show a short plan by group.
4. **Route.** A fleet: write the groups into the folder's `index.md` as the mission and run
   `/makarasty:fleet-plan` with its path; every task it files names its items (`hold: 03, 07`), carries the
   quote and the `img/` paths, and `hold.mts cover <run dir>` must pass before the first claim. Here: steps 5-7.
5. **Reuse what the project has**: its own button, popup, table, skeleton and spacing primitives; no new
   global style overrides.
6. **Fan out**: one subagent per group (groups sharing a file run in one agent), `model: "sonnet"`,
   `effort: "high"` (a group that changes UI: `model: "opus"`, `effort: "medium"` where the project's rules say
   Opus builds UI). Its prompt is the paths of the verbatim `NN.md` files and their `img/` screenshots,
   never your paraphrase, plus the shared piece and the done-when.
7. **Review each item against its own record**: a reviewer (`model: "sonnet"`, `effort: "high"`) gets the
   same verbatim text and screenshot, checks that the named cause, files and tests exist, and for a visual
   item also tries empty, long and error data. The look goes to a `makarasty:fleet-scenario` agent
   (`model: "sonnet"`, `effort: "high"`) after `/makarasty:fleet-login`, in every theme, in its own agent-browser
   session (its brief carries `Session:` and the `State:` file fleet-login printed); without agent-browser a visual
   fix is reported as not checked. To show the person, `/makarasty-tools:report`.
8. Write each verdict: `hold.mts status NN done|partial|not-done|unseen|merged→NN '<evidence>'`. Evidence goes in single quotes (a `;` inside splits the command) and is an
   existing path (`file:line`) or three words or more; `partial` reads `<done part>; left: <rest>`.
   A screen item (it has `img:` or `--visual`) is `done` only with an "after" screenshot saved as
   `<dir>/img/NN-after.<ext>` and judged by a separate agent (`makarasty:fleet-design-eye` or
   `fleet-scenario`, never the worker that fixed it) given his quote, his `img/` shot and the after-shot; the
   evidence names both: `'<what changed>; img/NN-after.png judge: <agent> seen-fixed'` (one format: `judge: <agent> seen-fixed|not-fixed`; `not-fixed` is refused as `done`). No look, or no browser: `unseen`.
   A breadth item is `done` only when `scope` reads N of N. A "later", a compromise or a decision the
   coordinator made for the person is `partial ... left:` or `not-done`, never prose.

## Report

Not given until `hold.mts check` exits 0. Print `hold.mts table` first: his numbers, not the task count;
unfinished and repeated rows in full, done rows as one line. Then AskUserQuestion on every number
on the `ask:` line (partial, not-done, unseen, plus anything left or deferred): each item quoted in his own words,
options in plain words ("починить сейчас / оставить на потом (`hold.mts carry`) / не делать", in his language). No
single question passes about 700 characters: a long list is split into questions of a few items each, and may add
"all fix now / all carry / go one by one" as the first question. Say what was not looked at and offer
`/makarasty-tools:ship review`. Folders holding only a `collecting` line: `hold.mts clean`.

## Done when

`check` passes: every item is final with its evidence and a `means:` line, every fix made in the shared place with its users
checked, the index reads `released`, and the not-looked-at list is stated.
