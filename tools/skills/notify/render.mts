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

// A Markdown link. Only a web address stays a link on the phone: a chat's own (#local_...) and a path on this computer open
// nothing there, so their words alone are kept.
const LINK = /\[([^\]\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/u
const MD = new RegExp(`${LINK.source}|${CODE.source}`, 'gu')

/** A chat's plain words as Telegram HTML: escaped, code-like parts as <code>; with md, also **bold**, *italic* and links
 *  (never inside code). */
export function rich(s: string, md = false): string {
  const code = (x: string): string => `<code>${esc(x.startsWith('`') ? x.slice(1, -1) : x)}</code>`
  if (!md) {
    let out = ''
    let at = 0
    for (const m of s.matchAll(CODE)) {
      out += esc(s.slice(at, m.index)) + code(m[0])
      at = m.index + m[0].length
    }
    return out + esc(s.slice(at))
  }
  // Code and links are held out as marks (private-use characters), so **bold `code` bold** is one bold span.
  const held: string[] = []
  const hold = (html: string): string => `\uE000${held.push(html) - 1}\uE001`
  const marked = s.replace(/[\uE000\uE001]/gu, '').replace(MD, (all: string, label?: string, url?: string) => {
    if (label !== undefined && url !== undefined) {
      const words = label.replace(/`/gu, '')
      return /^https?:\/\//u.test(url) ? hold(`<a href="${esc(url).replace(/"/gu, '&quot;')}">${esc(words)}</a>`) : words
    }
    // "**docs/a.md**": the path pattern takes the stars for a glob's.
    const path = /^\*\*(?=[\w~.])/u.test(all) ? all.slice(2) : all
    const bare = path.replace(/(?<=\w)\*\*$/u, '')
    return (path === all ? '' : '**') + hold(code(bare)) + (bare === path ? '' : '**')
  })
  return esc(marked)
    .replace(/\*\*(?=\S)([^\n]+?)\*\*/gu, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/gu, '$1<i>$2</i>')
    .replace(/\uE000(\d+)\uE001/gu, (_all: string, i: string) => held[Number(i)] ?? '')
}

// A message longer than this pushes the question off a phone's screen (about 12 lines).
const SCREEN = 400

/** An option's words without the chat's "(Recommended)": the star says it. */
export const bare = (label: string): string => label.replace(/\s*\((?:recommended|рекоменд\p{L}*|советую)\)/giu, '').trim()
/** The question and what stands under it: its first line, or of one long line the part up to the first question mark. Only the
 *  first is bold; until 2027-01-01 the whole text was, up to 600 characters of it. */
export function headline(question: string): [string, string] {
  const q = question.trim()
  const line = q.indexOf('\n')
  const mark = /[?？](?=\s)/u.exec(line < 0 ? q : q.slice(0, line))
  const end = mark !== null && (line < 0 || line > 160) ? mark.index + 1 : line < 0 ? q.length : line
  return [q.slice(0, end).trim(), q.slice(end).trim()]
}
/** One option in the text: its name and the words the chat gave it. */
export type PhoneOption = { label: string; about?: string | undefined }

const PIC = /<img src="tg:\/\/photo\?id=p(\d+)">/gu
// The owner's pick of three looks (2027-01-01, «2, сеткой»): every picture small in one grid above the text, a tap opens it. With
// each at its option the same question was 1.7 times as tall [M151].
const grid = (n: number): string => {
  const imgs = Array.from({ length: n }, (_x, i) => `<img src="tg://photo?id=p${i}">`).join('')
  return n === 0 ? '' : n === 1 ? `${imgs}\n` : `<tg-collage>${imgs}</tg-collage>\n`
}
/** Each picture of a message replaced: by its name in the log and a dry run, by nothing where a message cannot hold one. */
export const withPictures = (html: string, as: (n: number) => string): string => html.replace(/<\/?tg-collage>/gu, '').replace(PIC, (_all: string, n: string) => as(Number(n)))

/**
 * The phone message of an inbox item, the owner's pick B3 (2026-11-17): the question first and bold, so a lock screen shows
 * it; "project · kind · age" small under it. Since 2027-01-01 its pictures and options stand in it too, each option with
 * the words the chat gave it, and the last line says what to do (owner: «я не сразу понимаю, что мне делать … картинок он
 * присылает в разы больше … очень сложно выбрать»).
 */
export function phoneHtml(m: { from?: string | undefined; question: string; context?: string | undefined; meta: string; note?: string | undefined; todo?: string | undefined; choices?: readonly PhoneOption[] | undefined; pictures?: number | undefined; order?: string | undefined; caption?: string | undefined }): string {
  // Who asks, above the question (owner, 2026-12-01: a chat's "мои коммиты" and the assistant's "я" read as one speaker).
  // The context (a box's turn recap) under the question: 2026-12-09 the owner could not answer a box whose recap the
  // desktop showed and the phone did not, and ask-guard counts the recap's words as seen.
  const [head, rest] = headline(cut(m.question, 900).replace(/\*\*/gu, ''))
  const option = (o: PhoneOption): string => `<b>${esc(cut(bare(o.label), 120))}</b>${bare(o.label) === o.label.trim() ? '' : ' ⭐'}\n${o.about === undefined || o.about === '' ? '' : `${rich(cut(o.about, 300))}\n`}`
  const listed = [...(m.caption === undefined || m.caption === '' ? [] : [`${rich(cut(m.caption, 300))}\n`]), ...(m.choices ?? []).map(option)].join('\n')
  const size = m.question.length + listed.replace(/<[^>]+>/gu, '').length
  const context = m.context === undefined || m.context === '' ? '' : `${mdToTg(m.context, 700, Math.max(300, 3100 - size))}\n`
  // The question once more, right above the buttons, when what stands between is long: its first line is off the screen by the
  // time the buttons show. Owner, 2026-12-28: «нужно нажать «да», «нет», но я вопроса не вижу».
  const again = rest.length + (m.context ?? '').length + listed.replace(/<[^>]+>/gu, '').length > SCREEN
  return [
    // Under the grid, what its pictures are (owner, 2027-01-01, «Добавить»): one without its number drawn in it is known only by its place.
    grid(m.pictures ?? 0), m.order === undefined ? '' : `<i>${esc(m.order)}</i>\n`, m.from === undefined || m.from === '' ? '' : `<i>${esc(m.from)}</i>\n`,
    `<b>${rich(head, true)}</b>\n`, rest === '' ? '' : `${rich(rest, true)}\n`, context, listed === '' ? '' : `\n${listed}\n`,
    `<i>${esc(m.meta)}${m.note === undefined || m.note === '' ? '' : esc(`\n${m.note}`)}</i>`,
    again ? `\n\n<b>${rich(cut(head, 200), true)}</b>` : '', m.todo === undefined || m.todo === '' ? '' : `\n${esc(m.todo)}`,
  ].join('')
}

/**
 * The inline keyboard: options in one row when short (up to 3, 26 characters together: Telegram cuts a narrow button), else one
 * per row; "Details" last, beside them only when they are very short.
 * `multi`: a multi-select question, one option per row, a tap ticks it (`sel` holds the ticked indexes) and "Done" sends
 * them. `later`: one question of several, "Later" answers it so the others need not wait for it. `best`: the option the chat
 * recommends, with a star.
 */
export function phoneKeyboard(options: readonly string[], more = true, lang = 'en', o: { multi?: boolean | undefined; sel?: readonly number[] | undefined; later?: boolean | undefined; best?: number | undefined } = {}): { inline_keyboard: { text: string; callback_data: string }[][] } {
  const btn = (text: string, data: string): { text: string; callback_data: string } => ({ text: cut(text, 40), callback_data: data })
  const wide = options.map(bare).join('').length
  const row = o.multi !== true && options.length <= 3 && wide <= 26
  const label = (x: string, i: number): string => `${o.multi === true ? `${o.sel?.includes(i) === true ? '☑' : '☐'} ` : ''}${o.best === i ? '⭐ ' : ''}${bare(x)}`
  const rows = row ? (options.length > 0 ? [options.map((x, i) => btn(label(x, i), `a${i}`))] : []) : options.map((x, i) => [btn(label(x, i), `a${i}`)])
  const tail = [...(o.multi === true ? [btn(t(lang, 'done1'), 'd')] : []), ...(o.later === true ? [btn(t(lang, 'later'), 's')] : []), ...(more ? [btn(t(lang, 'more'), 'm')] : [])]
  const first = rows[0]
  const only = tail[0]
  if (row && first !== undefined && only !== undefined && tail.length === 1 && more && first.length < 3 && wide <= 16) first.push(only)
  else if (tail.length > 0) rows.push(tail)
  return { inline_keyboard: rows }
}

/** What an answered message becomes: one grey line, no emoji, easy to scroll past and to read back later; it starts with
 *  the chat's account when known ("dev2 · question — answer"). Its pictures go with it. */
export const collapsed = (short: string, outcome: string, account?: string): string => `<i>${account === undefined || account === '' ? '' : `${esc(account)} · `}${rich(short)} — ${esc(cut(bare(outcome), 200))}</i>`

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
  // Telegram refuses an ordinary message over 4096 characters; the question above already takes its part.
  const room = Math.max(300, Math.min(2000, 3900 - question.replace(/<[^>]+>/gu, '').length))
  return text === undefined ? `${question}\n\n${note(t(lang, 'explainNone'))}` : `${question}\n\n<blockquote>${mdHtml(text, room)}</blockquote>\n${note(t(lang, 'explainHint'))}`
}

const ROW = /^\s*\|.*\|\s*$/u
const RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u
const cells = (l: string): string[] => l.trim().replace(/^\|/u, '').replace(/(?<!\\)\|$/u, '').split(/(?<!\\)\|/u).map((c) => rich(c.trim().replace(/\\\|/gu, '|'), true))

// One Markdown paragraph (or a ``` block) as Telegram HTML. A table stays a <table>: tgText below decides how it is sent.
function mdBlock(p: string): string {
  if (p.startsWith('```')) return `<pre>${esc(p.replace(/^```[^\n]*\n?/u, '').replace(/\n?```\s*$/u, ''))}</pre>`
  const lines = p.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? ''
    if (ROW.test(l) && RULE.test(lines[i + 1] ?? '')) {
      const rows = [cells(l)]
      for (i += 2; ROW.test(lines[i] ?? ''); i++) rows.push(cells(lines[i] ?? ''))
      i--
      out.push(`<table bordered striped>${rows.map((r, n) => `<tr>${r.map((c) => (n === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</table>`)
      continue
    }
    const h = /^#{1,6}\s+(.*)$/u.exec(l)
    const li = /^(\s*)[-*+]\s+(.*)$/u.exec(l)
    const head = h?.[1]
    const point = li?.[2]
    if (head === undefined && point === undefined) out.push(rich(l, true))
    else if (head === undefined) out.push(`${(li?.[1] ?? '').length > 1 ? '   ◦' : '•'} ${rich(point ?? '', true)}`)
    else out.push(`<b>${rich(head.replace(/\*\*/gu, ''), true)}</b>`)
  }
  return out.join('\n')
}

// Tables as lines, for the log, a dry run and a Telegram that refuses the rich form: "• first cell: second", and from three
// columns on each cell after the first with its column's name.
export const flatTables = (html: string): string => html.replace(/<table[^>]*>(.*?)<\/table>/gsu, (_all: string, inner: string) => {
  const rows = [...inner.matchAll(/<tr>(.*?)<\/tr>/gsu)].map((r) => [...(r[1] ?? '').matchAll(/<t[hd]>(.*?)<\/t[hd]>/gsu)].map((c) => c[1] ?? ''))
  const [head = [], ...body] = rows
  return body.map((r) => {
    const rest = r.slice(1).map((c, i) => (r.length > 2 && c !== '' && (head[i + 1] ?? '') !== '' ? `${head[i + 1] ?? ''}: ${c}` : c)).filter((c) => c !== '')
    return `• <b>${(r[0] ?? '').replace(/<\/?b>/gu, '')}</b>${rest.length > 0 ? `: ${rest.join('; ')}` : ''}`
  }).join('\n')
})

/** Whether the HTML holds what only a rich message shows: a table or a picture. */
export const needsRich = (html: string): boolean => html.includes('<table') || html.includes('<img ')

/**
 * The text fields of sendMessage and editMessageText. HTML with a table or a picture goes as a rich message (Bot API 10.1,
 * 2026-06-11: sendRichMessage, or `rich_message` in editMessageText), the only kind that shows a real table and the only one
 * that holds several pictures and a keyboard; there a line break is <br>, except in <pre>, and a block starts its own line.
 * `media`: what each picture is, in order: `attach://p0` at the send, its file_id at an edit. `flat`: the same words as an
 * ordinary message.
 */
export function tgText(html: string, flat = false, media: readonly string[] = []): { text: string; parse_mode: 'HTML'; link_preview_options: { is_disabled: true } } | { rich_message: { html: string; media?: { id: string; media: { type: 'photo'; media: string } }[] } } {
  if (flat || !needsRich(html)) return { text: flatTables(withPictures(html, () => '')), parse_mode: 'HTML', link_preview_options: { is_disabled: true } }
  const lines = html.split(/(<pre>.*?<\/pre>)/su).map((part) => (part.startsWith('<pre>') ? part
    : part.replace(/\n*(<table|<blockquote|<img |<tg-collage)/gu, '$1').replace(/(<\/table>|<\/blockquote>|<blockquote[^>]*>|<img [^>]*>|<\/tg-collage>)\n+/gu, '$1').replace(/\n/gu, '<br>'))).join('')
  return { rich_message: { html: lines, ...(media.length > 0 ? { media: media.map((m, i) => ({ id: `p${i}`, media: { type: 'photo' as const, media: m } })) } : {}) } }
}

// A fenced block is one paragraph whatever blank lines it holds; a rule (---) says nothing on a phone.
const paragraphs = (md: string): string[] => md.trim().replace(/\r\n/gu, '\n').split(/(```[\s\S]*?(?:```|$))/u).flatMap((part) => (part.startsWith('```') ? [part] : part.split(/\n{2,}/u))).map((p) => p.trim()).filter((p) => p !== '' && !/^([-*_])\1{2,}$/u.test(p))

// Paragraphs as HTML up to `max` characters, "…" for those left out. A first paragraph too long even alone (tags and escapes
// grow it) is cut until it fits, never dropped: an empty text is refused by Telegram and the answer would be lost.
function fit(ps: readonly string[], max: number): string {
  const out: string[] = []
  let len = 0
  for (const p of ps) {
    let h = mdBlock(cut(p, max))
    for (let k = max; out.length === 0 && h.length > max && k > 50; k = Math.floor(k * 0.7)) h = mdBlock(cut(p, k))
    if (len + h.length > max) { if (out.length > 0) out.push('…'); break }
    out.push(h)
    len += h.length + 2
  }
  return out.join('\n\n')
}

/** Markdown as Telegram HTML with nothing folded, for a text that already stands in a quote. */
export const mdHtml = (md: string, max: number): string => fit(paragraphs(md), max)

/**
 * A model's Markdown answer as Telegram HTML: **bold**, `code`, links, tables, ``` blocks, # headings as bold, - lists as •.
 * Short: the first paragraphs up to about `head` characters are shown, the rest folds into an expandable quote; the whole is
 * kept under `max` (Telegram refuses a message over 4096). Converted paragraph by paragraph, so a cut never lands inside a tag.
 */
export function mdToTg(md: string, head = 700, max = 3700): string {
  const shown: string[] = []
  const folded: string[] = []
  let n = 0
  for (const p of paragraphs(md)) { if (n + p.length <= head || shown.length === 0) shown.push(p); else folded.push(p); n += p.length }
  const top = fit(shown, Math.min(2000, max))
  const first = top === '' ? esc(cut(md.trim(), 1500)) : top
  const rest = folded.length > 0 ? fit(folded, max - first.length) : ''
  return rest === '' ? first : `${first}\n<blockquote expandable>${rest}</blockquote>`
}
