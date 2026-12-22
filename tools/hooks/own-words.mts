// What the person typed in a prompt, without the text the app or a paste put around it: <system-reminder> blocks
// (a side session's first message, linked-session notes), pastes, IDE context. Used where his words are consent: a
// chat start (said.jsonl) and a push (push-guard). Innermost blocks first, so nested and unclosed ones go too.
const BLOCKS = [
  /<system-reminder\b[^>]*>(?:(?!<system-reminder\b)[\s\S])*?(?:<\/system-reminder\s*>|$)/giu,
  /<pasted[_-]content\b[^>]*\/>/giu,
  // A paste closes only with its own id: the pasted text may hold a closing tag of its own, and what follows it is
  // still the paste, not his words.
  /<pasted[_-]content\b[^>]*?\sid="([^"]*)"[^>]*>[\s\S]*?(?:<\/pasted[_-]content\s+id="\1"\s*>|$)/giu,
  /<pasted[_-]content\b(?![^>]*\sid=)[^>]*>[\s\S]*?(?:<\/pasted[_-]content[^>]*>|$)/giu,
  /<ide_[a-z_]+\b[^>]*>[\s\S]*?(?:<\/ide_[a-z_]+>|$)/giu,
  /\[Pasted text #\d+[^\]]*\]/gu,
]
// A plugin's prompt the app shows in the person's place (it can arrive as a composer prompt): never his word.
// Another session's message is not his word either.
export const PLUGIN_FRAME = /The [\w-]+ plugin sent a message:|how Claude Code surfaces a prompt a plugin submits|^\s*(<cross-session-message|Another Claude session sent a message)/u
/** What he pasted into a prompt: material he gave (page answers, a vendor's text), never his words or a consent. */
export const pastes = (text: string): string =>
  [...text.matchAll(/<pasted[_-]content\b[^>]*>([\s\S]*?)(?:<\/pasted[_-]content[^>]*>|$)/giu)].map((m) => (m[1] ?? '').trim()).filter((p) => p !== '').join('\n---\n')

export function ownWords(text: string): string {
  // A slash command: his words are its arguments (`/makarasty-tools:inbox подготовь shop к деплою`); app output is none.
  if (/^\s*<(command-name|command-message)/iu.test(text)) return /<command-args>([\s\S]*?)<\/command-args>/iu.exec(text)?.[1]?.trim() ?? ''
  if (/^\s*<(local-command-|task-notification)/iu.test(text)) return ''
  let t = text
  for (let prev = ''; prev !== t;) { prev = t; for (const b of BLOCKS) t = t.replace(b, '') }
  return t === text ? text : t.trim()
}
