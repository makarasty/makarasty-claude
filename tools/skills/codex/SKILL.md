---
description: "Second opinion from OpenAI's Codex (GPT) on a plan, diff or result, and raster images (Claude has no image model). ask codex, check with GPT, draw an icon / спроси кодекс, проверь другой моделью, нарисуй картинку или фон. Not Kaguya, readme-art, video."
argument-hint: [what to check, or the picture to draw]
---

Codex runs on the person's ChatGPT plan, a usage pool apart from Claude's. It catches what Claude misses: on 7 past
commits of this repo with 9 bugs found later, one Codex review caught 7 and part of an 8th, while this plugin's review
caught 4.5 a run and its red team 5.5 [M132].

## When

- Unasked, when the budget lets it run: before a large build, on its plan; on a finished diff that touches money,
  security, deletion, consent or stored state (the `review` skill starts it itself for those). Otherwise when the
  person names Codex, GPT or another model.
- A raster picture: an icon, an illustration, a background, a texture. README cards are drawn from code by
  `readme-art`; screenshots of the app come from the browser.

## How

```
node "${CLAUDE_SKILL_DIR}/codex.mts" limits
node "${CLAUDE_SKILL_DIR}/codex.mts" ask --from <prompt file> [--cwd <repo>] [--image <screenshot>]
node "${CLAUDE_SKILL_DIR}/codex.mts" review --base <branch> | --commit <sha> | --uncommitted [--cwd <repo>]
node "${CLAUDE_SKILL_DIR}/codex.mts" image <folder>/<name>.png --from <prompt file>
```

- Run it from the Bash tool: Windows PowerShell 5.1 garbles a Russian answer. Write the prompt to a file in the
  scratchpad with the Write tool, since long quoted text breaks in a shell.
- `ask` is for a plan, a report or a question. Put the material in the prompt: the plan, the diff, or the report with
  the evidence it cites. Add one question: what is wrong, each item with where and why, or "nothing found". Add
  `--cwd <repo>` when Codex must read the code.
- `review` is Codex's own diff reviewer and takes 1-3 minutes. Start it with `run_in_background` and keep working; the
  completion notice brings the answer. Exit 0 is an answer, 1 means Codex failed or hit the 20-minute stop, 2 a
  refusal (the next sections), 3 no Codex installed.
- The script picks the newest model in Codex's model list, at high effort (images low). Pass `--model` or `--effort`
  only when the person names one.

## Data

Codex is another company's service. From any folder it can read every file on this disk. Its shell commands get no
network and no tokens from the environment, but a program that ignores proxy settings can still connect [M132]. The
script refuses (exit 2):
- `review`, `--cwd` or `--image` in a repo whose CLAUDE.md or AGENTS.md speaks of patient, personal or customer data;
- a prompt that holds a live-looking key or token, or, in such a repo, an e-mail address.

In such a repo, send only the code the question needs with `ask` and no `--cwd`. Never send records, logs or fixtures
with real people in them. Use `--private-ok` only on the person's word.

## The answer

Codex's points are another model's claims. Check each one in the code before acting on it, and drop the ones you cannot
point at; a reviewer model can argue correct code into worse code [M132]. Handle the ones that hold like your own
findings, and tell the person which came from Codex.

## Budget

Before each run the script reads the live limit. It refuses when this run, plus runs in other chats, would push the
5-hour window past 70%, or when the week is more than 15 points ahead of the share of it gone. That leaves the person
room for their own Codex work. A review costs about 4-7 points of the 5-hour window, an ask about 1. On a refusal,
carry on without Codex and say so in one line; pass `--force` only when the person asks.

## Pictures

They come back about 1,250 px square; the size follows only the words of the prompt. Resize when a size matters. Save
the picture where the project keeps its images, look at it, then use or show it.
