---
description: "Searches past chats of every Claude account and other agents (Codex), newest first, without reading transcripts. did we discuss this before, find it in history, other account / что было в прошлом чате, мы уже обсуждали, найди в истории, на другом аккаунте. Not open work (unfinished), not handoff."
argument-hint: <words to find>
---

Past chats of every account and agent are indexed in one place, so one search answers "did we already decide
this, where was that said, which chat did it". Transcripts are 1 GB a day and mostly tool output; the index keeps
only what the person and the model wrote. Search before asking the person to repeat themselves or before reading
any transcript, and do it in whatever account you run in: the index covers all of them.

## Search, then read the few best hits

```
node "${CLAUDE_SKILL_DIR}/history.mts" search "<words>" [--since 30d|all] [--agent claude,codex] [--account main] [--project <text>] [--limit 8] [--json]
node "${CLAUDE_SKILL_DIR}/history.mts" session <id> [--grep <word>] [--tail 40] [--chars 400] [--sub]
```

- `search` prints one line per chat: agent/account, project, title and id, time, a snippet around the match. Ranked
  by relevance, with recent chats ahead of old ones. The window is the last 30 days; when no chat there has all the
  words, the rest of the index is searched too and the heading says "nearest across the whole index" (an explicit
  `--since` is widened only when it finds nothing; a miss never reads older chats from disk, `update --since all`
  does). Filler words ("по", "как", "the") are ignored and a Cyrillic word of 4+ letters also finds its other forms
  (убрали finds убран, серверов finds сервер), the exact form ranking first; 3-letter words are exact. All the words
  must be in one message; when no chat has them all, the heading names the one word it left out ("matched without ...")
  or says it fell back to any word. Only the first 8 words are searched. Pasted keys and tokens are masked in the index.
- `session <id>` prints that chat's messages, each cut to 400 characters, last 40 by default. `--grep` keeps
  only messages with those words, which is the cheap way to read the one place that matters. The id is the first
  8 characters from the search line (13 for Codex), or the app's `local_...` id. `--sub` adds subagent messages (`--grep` always includes them).
- Search with the words the person would have used, in their language, and try the other language when nothing is
  found. A phrase in quotes matches as a phrase. Two or three words beat a sentence.
- The index updates itself: a search first reads what is new for about 3 seconds, newest files first. When it
  stops early it says how much is not read yet and finishes in the background; repeat the search after a minute
  if the first answer looks thin. `node "${CLAUDE_SKILL_DIR}/history.mts" update --since all` indexes everything
  old once (about 15 seconds on top of the 30 days); `stats` shows what is in the index. The index file is
  `makarasty/history/index-v<N>.db`: a new format gets a new file, built in the background (the first search after an
  upgrade says it is incomplete), and an older `index.db` or `index-v<N-1>.db` beside it is no longer used and can be deleted.

## What to say

Name the chat (title, account, date) when you use what it said, so the person can find it. A hit is what was
said then, not what is true now: check a path, a number or a decision against the repository before acting on it.
Never paste a whole transcript into this chat; quote the message that answers the question.
