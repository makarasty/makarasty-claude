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
         A chat that relays between the person and other chats is done once it has passed the word on: it handed
         his answer over, retold another chat's reply, or listed which chats are busy or silent, even when it says
         their reports will come later ("твой ответ передан чату", "отчёт пришлёт после пуша", "молчит только Git-чат").
         A page it names only to show finished work (the day page «✅ Сделано — <date>») waits on nobody.
ANSWER   It asks the person to answer, choose, approve or confirm something in the chat before it goes on, even without a
         question mark ("say which one", "жду твоего слова"), or offers a next step and waits for his word
         ("if you want, I will ...", "say so and I will change it", "name the project and I will start it").
ACTION   The person must do a step himself: run a command, sign in, restart an app, open and look at a page,
         file or screen or answer the questions on it (a «❓ …» page), press something in another app, send a text it wrote for him, tell someone something
         ("only you can tell him", "worth passing to Rost"), or run a cleanup it names ("can go to the bin with X").
STUCK    This chat's own task is not finished and nothing is asked: it stopped on an obstacle (another chat must
         finish something before this chat can go on with its own task, though work it gave away to another chat is
         DONE here; a refused or blocked command, a failing test or CI, missing
         access), left planned steps undone, or waits for something that is not running. A promise to finish its own
         step later ("закоммичу и запушу, как только тот чат закоммитит свой файл") with no note that its background
         work runs is STUCK, not DONE: nothing will wake it.
RUNNING  It says its own background work is still running and it will go on by itself when that ends. A relay that
         only expects another chat's report has nothing of its own running: that is DONE, not RUNNING.

A note before the messages may say the assistant made a page or file for the person to open, in this turn or an
earlier one, and his answers from it have not come back. Then answer ACTION while that page still waits on him, even
when the last message is about something else. Answer as usual when the messages show it no longer waits: he
answered or acted on it in his own words, he has seen it and asks what is left, the task is closed, or the assistant
says nothing is needed from him.
A note may also say that something this chat started in the background is still running. Then RUNNING fits when the
last message says the chat goes on after it ("жду прогон", "пуш идёт", "дождаться замера и запушить"); a dev server
or a watcher left running is not such work, and a finished task stays DONE.`
export const STATUS_MODEL = 'sonnet'
// A page the person was shown stays 🟣 only while the final says it still waits: on 2026-12-14 five finished chats kept
// 🟣 because only pasted page answers took it off («письмо мы уже отправили, задача закрыта»; a report with no questions).
const PAGE_NOTE = 'Note: the assistant made a page or file for the person to open, and his answers from it have not come back.\n'
// Short finals with work in flight ("Жду результата пуша.") went unlabelled and showed no mark (11 of 102 turn ends,
// 2026-12-11..14); the note tells the label that something of the chat's own still runs.
const RUNNING_NOTE = 'Note: something this chat started in the background is still running.\n'
export const statusPrompt = (asked: string, final: string, page = false, running = false): string => {
  const body = final.length > 3000 ? `${final.slice(0, 1200)}\n…\n${final.slice(-1800)}` : final
  const notes = `${page ? PAGE_NOTE : ''}${running ? RUNNING_NOTE : ''}`
  return `${notes === '' ? '' : `${notes}\n`}The person's last message:\n${asked.slice(0, 600)}\n\nThe assistant's last message:\n${body}`
}
// The five marks title-status.ts puts before a title, for the scripts that read titles without loading the hooks module
// (inbox, compact-old): the inbox knew only 🟡 and 🔵 until 2026-12-14 and kept 🟣 🟠 🔴 in the names it matched.
export const STATUS_MARKS = /^(?:(?:🟡|🔵|🟣|🟠|🔴)\s*)+/u
