---
description: "Astra and the other GPT models of OpenAI's Codex: second opinion on a plan, diff, screen or analysis; listens to sound and watches video (Claude cannot); raster images. ask Astra, ask codex, check with GPT, draw an icon / спроси Астру, спроси кодекс, проверь другой моделью, послушай звук, посмотри видео, нарисуй картинку. Not Kaguya, readme-art, making a video."
argument-hint: [what to check, hear or watch, or the picture to draw]
---

Astra is OpenAI's strongest model, on the level of Fable, and runs on the person's ChatGPT plan, a usage pool apart from
Claude's. The owner wants her used often, for the calls where a strong second judgement pays, because that pool is small
(2026-12-17). She judges; Claude explores the repo, builds and tests.

## When, unasked, while the budget lets it run

| Job | Call |
|---|---|
| The plan of a large or hard-to-undo build; an architecture choice | `ask` |
| A finished diff | the `review` skill starts her itself |
| A screen or mockup before it goes to the person; a choice between looks | `ask --image`, all variants in one call |
| A sound, a voice take, music; a clip, an animation, a screen recording | `ask --audio` / `--video` |
| An analysis that is costly when wrong: an incident's cause, a migration, a contested finding | `ask --effort high` |
| A raster picture: icon, illustration, background, texture | `image` |

Not for what a test, a grep or one read of the code settles, nor for building. README cards are drawn from code by
`readme-art`; screenshots of the app come from the browser.

## How

```
node "${CLAUDE_SKILL_DIR}/codex.mts" limits
node "${CLAUDE_SKILL_DIR}/codex.mts" ask --from <prompt file> [--image <png>]... [--audio <file>]... [--video <file> [--clip 3.5-6] [--frames 24]]
node "${CLAUDE_SKILL_DIR}/codex.mts" ask --from <prompt file> --cwd <repo>
node "${CLAUDE_SKILL_DIR}/codex.mts" review --base <branch> | --commit <sha> | --uncommitted [--cwd <repo>] [--packet [--head <ref>] [--path <dir>]... [--from <notes>]]
node "${CLAUDE_SKILL_DIR}/codex.mts" image <folder>/<name>.png --from <prompt file>
```

- Run it from the Bash tool: Windows PowerShell 5.1 garbles a Russian answer. Write the prompt to a file in the
  scratchpad with the Write tool, since long quoted text breaks in a shell.
- `ask` without `--cwd` has no tools: she sees the prompt and the attachments, nothing else. Put in the one question
  whose answer changes what you do, the rules that make an answer wrong, and the material itself (the code, the plan, the
  labelled pictures). Leave out the chat's history, your own answer and other reviewers' findings. Ask for the
  verdict first, then at most N findings, each with where, what breaks and the smallest fix; "nothing found" is allowed.
- `--video` sends still frames with their times plus the sound track. Look at the whole clip first, then `--clip` the
  seconds in doubt with more `--frames`: an event between two frames is missed.
- `review` takes 1-3 minutes: start it with `run_in_background` and keep working. `--packet` has Astra read the diff as
  text with 40 lines around each change: half the points and under a minute, but wrong more often, since she cannot open
  the rest.
- Exit 0 is an answer; 1: Codex failed or hit the time limit; 2: a refusal (the next sections); 3: no Codex installed;
  4: fix the call as the message says (a diff too large for one packet is split with `--path`; a diff with no source file
  has nothing to review).

## Model and effort

Leave both out: the script runs Astra at medium, and the native review on Sol at high. Of 9 known bugs, one run each [M135]:

| Run | Caught | Other findings real / wrong | Points of the 5-hour window |
|---|---|---|---|
| Sol high, native review | 7 | 36 / 1 | about 3 |
| Astra high, native review | 7 | 34 / 1 | about 4.5 |
| Astra high, packet | 6 | 50 / 7 | about 2.5 |
| Astra medium, packet (8 bugs: one case not run) | 6 | 24 / 4 | about 1.5 |
| Sol high, packet | 6 | 43 / 5 | about 1.5-2 |

`--effort high` for money, permissions, security, deletion, patient data, or a question you could not settle yourself.
`--model astra` on a native review only for a contested or very costly change. Terra and Luna are cheaper and not measured here: `--model luna` for bulk
sorting or extraction when Claude's own limit is the problem. Never a fast tier (the owner, 2026-12-17).

## Data

Codex is another company's service. With `--cwd`, and in a native review, it can read every file on this disk; its shell
commands get no network and no tokens from the environment [M132]. In a repo whose CLAUDE.md or AGENTS.md speaks of
patient, personal or customer data the script:
- sends a `review` as a packet by itself: source files only (no documents, data files, fixtures, logs, untracked `.sql`);
- masks e-mails, phones, SSNs and Medicare ids in the packet and in every prompt. No mask sees a person's name, a birth date
  or an address: read what you paste;
- refuses `--cwd`;
- refuses pictures, sound and video without `--made-up`. Pass that flag only when you know the material is a mockup or
  seeded test data. Never send a recording of a real call or a screen of production, whatever flag would let it through.

A live-looking key or token is refused everywhere. `--private-ok` only on the person's word. An `image` run keeps the tools of
a `--cwd` run, so its prompt is the description of the picture and nothing from the project.

## The answer

Codex's points are another model's claims. Check each one in the code before acting on it, and drop the ones you cannot
point at; a reviewer model can argue correct code into worse code [M132]. Handle the ones that hold like your own
findings, and tell the person which came from Astra.

## Budget

Before each run the script reads the live limit. It refuses when this run, plus runs in other chats, would push the
5-hour window past 70%, or when the week is more than 15 points ahead of the share of it gone. That leaves the person
room for their own Codex work. An ask costs about 1-2 points; a full window is about a sixth of the week. On a refusal,
carry on without Codex and say so in one line; pass `--force` only when the person asks.

## Pictures

They come back about 1,250 px square; the size follows only the words of the prompt. Resize when a size matters. Save
the picture where the project keeps its images, look at it, then use or show it.
