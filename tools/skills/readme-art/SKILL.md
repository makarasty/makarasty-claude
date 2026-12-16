---
description: "Renders README pictures from code: hero, feature grid, comparison, flow, terminal frame and social preview as outlined SVG and PNG, light and dark, in a chosen style. README images, social preview / картинки для README, обложка репозитория, перекрась картинки. Not UI screens (antislop) or report pages (report)."
argument-hint: <content.json> [--style <name>] [--out <dir>]
---

A README picture is read at 838 px wide, in light and dark, through GitHub's image proxy: no fonts, no scripts, no
external files. The script renders HTML templates with takumi-js (no browser, about 10 ms a card) and checks every
file before you show it, so a card that fails a check is not handed to anyone.

## Run

First time in this folder: `npm install --prefix "${CLAUDE_SKILL_DIR}"` (takumi-js and the OFL fonts, git-ignored).

```
node "${CLAUDE_SKILL_DIR}/readme-art.mts" <repo>/docs/readme/content.json [--style <name|dir>] [--out <dir>] [--cards hero,compare] [--themes light,dark]
node "${CLAUDE_SKILL_DIR}/readme-art.mts" --selftest
```

Writes `<out>/<card>.<light|dark>.svg` and `.png` (PNG at 2x; `social` is PNG only, 1280x640, opaque), default `<out>`
is the folder of content.json. It prints one `ok` or `FAIL` line per check and ends with `all checks passed`; anything
else is not done. Look at every PNG it wrote before showing it: the checks cannot see a shape drawn over text.

## Inputs

- `content.json`: the repo's words. `name`, `style`, `palette` (optional `{light:{..}, dark:{..}}` overrides: the
  re-colour), and one object per card: `hero` (`lead` plus one scene: `sidebar`, `exchange` or `pipeline`),
  `features`, `compare`, `flow`, `terminal`, `social`; an optional `guards` (same shape as `compare`) draws a second
  table in the compare look, for rivals that meet yours on one axis only. The three in
  `.cache/readme-art/*/content.json` of this repo show every field.
- A style is a folder: `theme.json` (fonts as files, `light` and `dark` palettes, `vars` for shape) and optional
  `style.css`; a `cards/` or `cards/partials/` file there replaces the shared one in `${CLAUDE_SKILL_DIR}/cards/`.
  Styles here: sidebar (the Claude desktop sidebar with its circles explained), turns (one chat in four moments), stadium and
  scoreboard (LED boards). A repo keeps its own style folder and names its path: Kaguya's name, bubble and stamps and
  makarasty's strip, lead and callouts live in `.cache/readme-art/<repo>/styles/` until the owner picks (2026-12-16).
- A picture (character art, a key visual): `"images": { "<key>": "art/file.jpg" }` in theme.json, named in a template as
  `<img src="<key>">`. Size and compress it for the card first (JPEG, or WebP with alpha): the SVG embeds the bytes.
- Templates use only `var(--...)` for colour and `{{field}}`, `{{#list}}..{{/list}}`, `{{^x}}..{{/x}}`, `{{> partial}}`,
  `{{@n}}`. Their first line sets the size: `<!-- card 1200x600 -->` or `1200xauto`.

## Content rules

- Few words: a name, one scene and captions of two to four words. The owner turned down three rounds of cards with
  paragraphs ("много текста", 2026-12-15); the detail goes in the README text or a native markdown table of at most five rows.
- Show the product itself (its screen, its real output trimmed), not an invented world around it.
- The comparison shows real alternatives, never our own older version. A cell is `yes`, `half`, `no`, `?` (not
  verified) or short text; `?` wherever the project's own docs do not settle it. The caption names the source and the
  date. Bars only from measured numbers with their source.
- Rows are not sorted by stars. Say "no other tool found" only with the search behind it, never "unique".
- Demo names and data are invented and look it (no real people, clients or chats).

## Checks the script runs

Contrast of every text pair at least 4.5:1 per theme (`contrast` in theme.json, default fg, muted, onAccent); text
at least about 16 px tall at 838 px, none off the card, out of its column or over other text; SVG under 100 KB (a card with a picture: 100 KB of drawing plus up to 300 KB of picture, PNG up to 2 MB) with no
`<text>`, `<foreignObject>`, `@font-face`, `<script>`, event handler or external URL; PNG under 300 KB (a 256-colour
palette is used when it moves under 0.1 % of pixels visibly); social background opaque.

## In the README

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero.dark.svg">
  <img alt="<what the picture says, in one sentence>" src="docs/readme/hero.light.svg" width="838">
</picture>
```

Traps: takumi's `width`/`height` are output pixels (the script multiplies by the DPR); fonts must be files listed in
theme.json; emoji are off (they would be fetched), so draw marks with CSS; the round
ones are flat discs in Windows: 🟡 #fcd53f, 🔵 #0074ba, 🟣 #8d65c5, 🟠 #ff6723, 🔴 #f8312f.
