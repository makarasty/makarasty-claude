// render.mts - the Telegram HTML renderer: the one place the layout of a phone message lives. The words come from
// strings.mts (t); the decisions (which question, which options) come from the inbox's core.mts. Another channel is
// another renderer over the same messages. No imports but strings.mts: the hooks module runs without Node.
import { t } from './strings.mts'

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Text for Telegram's HTML mode: only &, < and > are special there. Cut fields as plain text first, then escape. */
export const esc = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')

// What reads as code in a chat's words: a `quoted` span, a path (C:\x\y, a/b/c, ~/x), a file name with a known
// extension, a commit hash. Set as <code>: monospace, copied by a tap, and never turned into a link (Telegram links
// "COMPLAINTS.md" as a domain, 2026-11-17).
const CODE = new RegExp([
  '`[^`\\n]+`',
  '[A-Za-z]:\\\\[^\\s"«»<>]+',
  // a path, not "yes/no": it starts at ~/ ./ ../ or /, or has three parts, or ends in a file name with an extension
  '(?<![\\w/.~])(?:~|\\.{1,2})?/[\\w.@*-]+(?:/[\\w.@*-]+)*/?',
  '[\\w.@*-]+(?:/[\\w.@*-]+){2,}/?',
  '[\\w.@*-]+/[\\w@*-]*\\.[A-Za-z]\\w{0,4}\\b',
  '[\\w.-]+\\.(?:md|ts|mts|mjs|cjs|js|jsx|tsx|json|jsonl|py|html|css|vue|sh|ps1|bat|yml|yaml|toml|txt|log|lock)\\b',
  '\\b(?=[0-9a-f]*\\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\\b',
].join('|'), 'gu')

/** A chat's plain words as Telegram HTML: escaped, code-like parts as <code>; with md, also **bold** and *italic* (never
 *  inside code). */
export function rich(s: string, md = false): string {
  const plain = (x: string): string => {
    const e = esc(x)
    return md ? e.replace(/\*\*([^*\n]+)\*\*/gu, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/gu, '$1<i>$2</i>') : e
  }
  let out = ''
  let at = 0
  for (const m of s.matchAll(CODE)) {
    out += plain(s.slice(at, m.index)) + `<code>${esc(m[0].startsWith('`') ? m[0].slice(1, -1) : m[0])}</code>`
    at = m.index + m[0].length
  }
  return out + plain(s.slice(at))
}

/**
 * The phone message of an inbox item, the owner's pick B3 (2026-11-17): the question first and bold, so a lock screen shows
 * it; "project · kind · age" small under it, and a note under that when the phone cannot answer it whole.
 */
export function phoneHtml(m: { from?: string | undefined; question: string; context?: string | undefined; meta: string; note?: string | undefined }): string {
  // Who asks, above the question (owner, 2026-12-01: a chat's "мои коммиты" and the assistant's "я" read as one speaker).
  // The context (a box's turn recap) under the question: 2026-12-09 the owner could not answer a box whose recap the
  // desktop showed and the phone did not, and ask-guard counts the recap's words as seen.
  const context = m.context === undefined || m.context === '' ? '' : `${rich(cut(m.context, 700))}\n`
  return `${m.from === undefined || m.from === '' ? '' : `<i>${esc(m.from)}</i>\n`}<b>${rich(cut(m.question, 600))}</b>\n${context}<i>${esc(m.meta)}${m.note === undefined || m.note === '' ? '' : esc(`\n${m.note}`)}</i>`
}

/**
 * The inline keyboard: options in one row when short (up to 3, 34 characters together), else one per row; "Details" last.
 * `multi`: a multi-select question, one option per row, a tap ticks it (`sel` holds the ticked indexes) and "Done" sends
 * them. `later`: one question of several, "Later" answers it so the others need not wait for it.
 */
export function phoneKeyboard(options: readonly string[], more = true, lang = 'en', o: { multi?: boolean | undefined; sel?: readonly number[] | undefined; later?: boolean | undefined } = {}): { inline_keyboard: { text: string; callback_data: string }[][] } {
  const btn = (text: string, data: string): { text: string; callback_data: string } => ({ text: cut(text, 40), callback_data: data })
  const row = o.multi !== true && options.length <= 3 && options.join('').length <= 34
  const label = (x: string, i: number): string => (o.multi === true ? `${o.sel?.includes(i) === true ? '☑' : '☐'} ${x}` : x)
  const rows = row ? (options.length > 0 ? [options.map((x, i) => btn(x, `a${i}`))] : []) : options.map((x, i) => [btn(label(x, i), `a${i}`)])
  const tail = [...(o.multi === true ? [btn(t(lang, 'done1'), 'd')] : []), ...(o.later === true ? [btn(t(lang, 'later'), 's')] : []), ...(more ? [btn(t(lang, 'more'), 'm')] : [])]
  const first = rows[0]
  const only = tail[0]
  if (row && first !== undefined && only !== undefined && tail.length === 1 && more) first.push(only)
  else if (tail.length > 0) rows.push(tail)
  return { inline_keyboard: rows }
}

/** What an answered message becomes: one grey line, no emoji, easy to scroll past and to read back later; it starts with
 *  the chat's account when known ("dev2 · question — answer"). */
export const collapsed = (short: string, outcome: string, account?: string): string => `<i>${account === undefined || account === '' ? '' : `${esc(account)} · `}${rich(short)} — ${esc(cut(outcome, 200))}</i>`

/** One small grey line: a note, an acknowledgement, a hint. */
export const note = (text: string): string => `<i>${esc(text)}</i>`

/** The bot's /help: a bold title, one bullet per line, a grey note at the end. */
export function helpHtml(lang: string | undefined): string {
  return [
    `<b>${esc(t(lang, 'helpTitle'))}</b>`,
    ...['helpAny', 'helpQuestions', 'helpMore'].map((k) => `• ${esc(t(lang, k))}`),
    note(t(lang, 'helpNote')),
  ].join('\n')
}

/** /status: the count in bold, a line per waiting question (already cut as plain text), the inbox's state in grey. */
export function statusHtml(lang: string | undefined, count: number, items: readonly { question: string; where: string; age: string }[], alive: boolean): string {
  return [
    `<b>${esc(t(lang, 'statusWaiting', { n: count }))}</b>`,
    ...items.map((i) => `• ${rich(i.question)} <i>${esc(i.where)} · ${esc(i.age)}</i>`),
    note(t(lang, alive ? 'inboxUp' : 'inboxDown')),
  ].join('\n')
}

/** The explanation under a question: the model's text in a quote, and the hint; or the "no explanation" line. */
export function explainHtml(lang: string | undefined, question: string, text: string | undefined): string {
  return text === undefined ? `${question}\n\n${note(t(lang, 'explainNone'))}` : `${question}\n\n<blockquote>${rich(text, true)}</blockquote>\n${note(t(lang, 'explainHint'))}`
}

/**
 * A model's Markdown answer as Telegram HTML: **bold**, `code`, ``` blocks, # headings as bold, - lists as •. Short: the first
 * paragraphs up to about `head` characters are shown, the rest folds into an expandable quote; the whole is kept under 3800.
 * Converted paragraph by paragraph, so a cut never lands inside a tag.
 */
export function mdToTg(md: string, head = 700): string {
  const inline = (s: string): string => rich(s, true)
  const para = (p: string): string => {
    if (p.startsWith('```')) return `<pre>${esc(p.replace(/^```[^\n]*\n?/u, '').replace(/\n?```\s*$/u, ''))}</pre>`
    return p.split('\n').map((l) => {
      const h = /^#{1,6}\s+(.*)$/u.exec(l)
      if (h?.[1] !== undefined) return `<b>${inline(h[1])}</b>`
      const li = /^\s*[-*+]\s+(.*)$/u.exec(l)
      return li?.[1] === undefined ? inline(l) : `• ${inline(li[1])}`
    }).join('\n')
  }
  // A fenced block is one paragraph whatever blank lines it holds.
  const paras = md.trim().replace(/\r\n/gu, '\n').split(/(```[\s\S]*?(?:```|$))/u).flatMap((part) => (part.startsWith('```') ? [part] : part.split(/\n{2,}/u))).map((p) => p.trim()).filter((p) => p !== '')
  const shown: string[] = []
  const folded: string[] = []
  let n = 0
  for (const p of paras) { if (n + p.length <= head || shown.length === 0) shown.push(p); else folded.push(p); n += p.length }
  // A first paragraph too long even alone (tags and escapes grow it) is cut until it fits, never dropped: an empty text
  // is refused by Telegram and the answer would be lost.
  const fit = (ps: readonly string[], max: number): string => {
    const out: string[] = []
    let len = 0
    for (const p of ps) {
      let h = para(cut(p, max))
      for (let k = max; out.length === 0 && h.length > max && k > 50; k = Math.floor(k * 0.7)) h = para(cut(p, k))
      if (len + h.length > max) break
      out.push(h)
      len += h.length + 2
    }
    return out.join('\n\n')
  }
  const top = fit(shown, 2000)
  const first = top === '' ? esc(cut(md.trim(), 1500)) : top
  const rest = folded.length > 0 ? fit(folded, 3700 - first.length) : ''
  return rest === '' ? first : `${first}\n<blockquote expandable>${rest}</blockquote>`
}
