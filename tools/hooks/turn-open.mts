import { field, isRecord } from './narrow.mts'

// Whether a chat's turn is still running, read from the tail of its transcript (turn-tail.mts for push-wave.ts). A fresh mtime is not enough:
// a chat that ended its turn a minute ago still gets title and cost lines written, and counting it as working left every
// commit local (Kaguya review of 1.20.93, 2026-12-07: chat B ends at 12:00, chat A at 12:03, neither got the push note).
// The rule is the inbox's (skills/inbox/inbox.mts, the cut-off chats scan): a user entry opens a turn, an assistant
// entry that ended with end_turn closes it. A tail with neither is unknown and counts as open: holding a push is safer
// than pushing under a chat that may still commit.
export function turnOpen(tail: string): boolean {
  let open: boolean | undefined
  for (const line of tail.split('\n')) {
    if (!line.startsWith('{')) continue // the first line of a cut tail is partial
    let e: unknown
    try { e = JSON.parse(line) } catch { continue }
    if (!isRecord(e)) continue
    if (e['type'] === 'user' && e['isMeta'] !== true) open = true
    else if (e['type'] === 'assistant' && field(e['message'], 'stop_reason') === 'end_turn') open = false
  }
  return open ?? true
}
