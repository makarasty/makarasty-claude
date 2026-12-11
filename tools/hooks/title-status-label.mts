// The status label of title-status.ts: the prompt one small-model call reads a turn's final message with. Its own file so
// title-status-label-eval.mts can run the same text through `claude -p` without loading the hooks module.

// The final message is read by one small-model label, in any language: words alone cannot tell "pushed" from "the commits
// wait locally for the last chat to push them" (the 2026-12-09 chat he showed kept no mark).
export const STATUS_SYSTEM = `You read the last message a coding assistant wrote to a person at the end of its turn. The message can be
in any language or a mix (Russian, Ukrainian, English, voice dictation). Decide what the chat needs from the person now.
Judge what it does, not which words it uses. Answer with exactly one label and nothing else.

DONE     The task is finished, or this is only an answer, an explanation or a note. Nothing waits on the person.
         Lines that say what was not checked do not change this, nor work it names as another chat's. Commits
         left local because another chat in the same repository is still working are done too: the last chat to
         finish pushes them or asks the person then. Work this chat handed to another chat, which now owns it,
         is done here too, even when nothing is fixed yet ("moved to chat X, it is analysing it, I leave it alone").
ANSWER   It asks the person to answer, choose, approve or confirm something before it goes on, even without a
         question mark ("say which one", "жду твоего слова"), or offers a next step and waits for his word
         ("if you want, I will ...", "say so and I will change it", "name the project and I will start it").
ACTION   The person must do a step himself: run a command, sign in, restart an app, open and look at a page,
         file or screen, press something in another app, send a text it wrote for him, tell someone something
         ("only you can tell him", "worth passing to Rost"), or run a cleanup it names ("can go to the bin with X").
STUCK    This chat's own task is not finished and nothing is asked: it stopped on an obstacle (another chat must
         finish something before this chat can go on, a refused or blocked command, a failing test or CI, missing
         access), left planned steps undone, or waits for something that is not running.
RUNNING  It says its own background work is still running and it will go on by itself when that ends.`
export const STATUS_MODEL = 'sonnet'
export const statusPrompt = (asked: string, final: string): string => {
  const body = final.length > 3000 ? `${final.slice(0, 1200)}\n…\n${final.slice(-1800)}` : final
  return `The person's last message:\n${asked.slice(0, 600)}\n\nThe assistant's last message:\n${body}`
}
