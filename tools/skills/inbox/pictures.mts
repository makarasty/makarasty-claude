// pictures.mts - which of the pictures a chat showed belong to a question, and which option each of them draws.
// Pure, no imports of Node: core.mts (loaded by the hooks module) uses it. Until 2027-01-01 the last four pictures of the turn
// went out before any question of it, numbered in the order they were shown: of 31 such questions some asked about a deletion
// or a deploy, and "0-now, 1-cards, 2-pad" arrived as 1, 2, 3 beside the buttons "1" and "2" [M151].

export type Shown = { path: string; caption?: string | undefined }
export type Asked = { question: string; options: readonly { label: string; description?: string | undefined }[] }
/** A picture on its way to the phone: `option` is the index of the option it draws, `mark` its number or letter
 *  where the question has no such option, `now` the look as it is today. */
export type Chosen = Shown & { option?: number; now?: boolean; mark?: string }

const base = (path: string): string => path.split(/[\\/]/u).pop() ?? path
const stem = (path: string): string => base(path).replace(/\.\w+$/u, '')
const MARK = /^\s*(?:(?:вариант|варіант|вид|option|variant|look)\s+)?(?:№\s*)?(\d{1,2})(?![\p{L}\p{N}])/iu
const LETTER = /^\s*(?:(?:[Вв]ариант|[Вв]аріант|[Вв]ид|[Oo]ption|[Vv]ariant)\s+([A-ZА-Я])(?![\p{L}\p{N}])|([A-ZА-Я])(?=\s*(?:[.,:)—-]|$)))/u
/** "1, карточки", "Вариант 2", "3: лапки", "A, арена": the mark an option starts with. A letter needs a stop after it: "В Brave" has none. */
export const optionMark = (label: string): string | undefined => {
  const letter = LETTER.exec(label)
  return MARK.exec(label)?.[1] ?? letter?.[1] ?? letter?.[2]
}
/** The same marks in a file name, in order: "1-cards", "hub-v1", "look2", "grand-A-map"; "hub-v2-1" has two. */
export const fileMarks = (path: string): string[] => [...stem(path).matchAll(/(?<!\d)\d{1,2}(?!\d)|(?<![\p{L}\p{N}])[A-ZА-Я](?![\p{L}\p{N}])/gu)].map((m) => m[0])
// А, Б, В are the first, second and third letter, as A, B, C are; with no Б among them a Cyrillic В is a mistyped B.
const latin = (mark: string | undefined, all: readonly (string | undefined)[]): string | undefined => {
  if (mark === undefined) return undefined
  const at = (all.includes('Б') ? 'АБВГД' : 'АВСDЕ').indexOf(mark)
  return at < 0 ? mark : 'ABCDE'.charAt(at)
}
const isNow = (path: string): boolean => fileMarks(path)[0] === '0' || /(?<!\p{L})(?:now|current|before|было|сейчас)(?!\p{L})/iu.test(stem(path))

// Words that stand in any question about a look and tie nothing to anything.
const COMMON = /^(?:вариант|варіант|картин|рисун|сейчас|зараз|было|стало|телефон|экран|компьют|сверху|снизу|слева|справа|после|перед|который|котор|этот|этого|такой|новый|нового|новое|новая|новый|новых|можно|нужно|через|если|чтобы|всех|всего|каждо|кажды|пока|ещё|больше|ответ|сво[иёе]|только|будет|будут|claude|this|that|with|from|what|which|picture|phone|screen)/u
const words = (s: string): Set<string> => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !COMMON.test(w)).map((w) => w.slice(0, Math.max(4, w.length - 2))))
// The question itself speaks of pictures or of a look.
const LOOKS = /картин|скрин|рисун|зображ|макет|эскиз|иконк|іконк|логотип|обложк|дизайн|icon|logo|design|выгляд|вигляд|(?<!\p{L})(?:вид|вида|виды|видов|вариант|варіант)|picture|screenshot|image|mockup|(?<!\p{L})looks?(?!\p{L})/iu

// The mark that tells a picture from the others of the turn: in "hub-v2-1, hub-v2-2" the second number. One picture with a mark
// has it only when its caption opens with it: "poses-2.png" alone is a second try, not option 2.
const markIn = (p: Shown, all: readonly Shown[]): string | undefined => {
  const mine = fileMarks(p.path)
  const at = mine.findIndex((_m, i) => new Set(all.map((o) => fileMarks(o.path)[i]).filter((m) => m !== undefined)).size > 1)
  const mark = at < 0 ? mine.find((m) => optionMark(p.caption ?? '') === m) : mine[at]
  return latin(mark, all.flatMap((o) => fileMarks(o.path)))
}
const draws = (q: Asked, p: Shown, all: readonly Shown[]): number => {
  const named = q.options.findIndex((o) => `${o.label} ${o.description ?? ''}`.includes(base(p.path)))
  if (named >= 0 || q.options.some((o) => /\.(?:png|jpe?g|webp)\b/iu.test(o.description ?? ''))) return named
  const marks = q.options.map((o) => optionMark(o.label))
  const mark = markIn(p, all)
  const at = mark === undefined ? -1 : marks.findIndex((m) => latin(m, marks) === mark)
  if (at >= 0 || marks.some((m) => m !== undefined)) return at
  // "fox.png" for the option "Fox".
  const parts = new Set(stem(p.path).toLowerCase().split(/[^\p{L}]+/u))
  return q.options.findIndex((o) => (o.label.toLowerCase().match(/\p{L}{3,}/gu) ?? []).some((w) => parts.has(w)))
}
const names = (q: Asked, p: Shown): boolean => {
  const s = stem(p.path).toLowerCase()
  return s.length >= 4 && /\p{L}{4}/u.test(s) && !COMMON.test(s) && q.question.toLowerCase().includes(s)
}

// How surely a group (one caption) belongs to the question: 2 and more is a tie of its own. `all`: every picture of the turn, since
// two looks may come in two calls.
function score(q: Asked, group: readonly Shown[], all: readonly Shown[]): number {
  const text = `${q.question} ${q.options.map((o) => `${o.label} ${o.description ?? ''}`).join(' ')}`
  const options = (ps: readonly Shown[]): number => new Set(ps.map((p) => draws(q, p, all)).filter((i) => i >= 0)).size
  const has = words(text)
  const shared = [...words(group[0]?.caption ?? '')].filter((w) => has.has(w)).length
  return (group.some((p) => names(q, p)) ? 4 : 0) + (options(group) > 0 && options(all) > 1 ? 3 : options(group)) + Math.min(2, shared * 2)
}

/** For each question of one item, the pictures that go with it, in the order of its options: today's look first, what draws no
 *  option after it, then the options. A picture goes once, to one question. */
export function choosePictures(shown: readonly Shown[], asked: readonly Asked[], max = 10): Chosen[][] {
  // The same picture twice (a file shown again, show-hub.jpg beside show-hub.png under one caption): the last one stays.
  const twice = (a: Shown, b: Shown): boolean => a.path === b.path || (stem(a.path) === stem(b.path) && a.caption !== undefined && a.caption === b.caption)
  const last = shown.filter((p, i) => !shown.slice(i + 1).some((o) => twice(o, p)))
  const groups: Shown[][] = []
  for (const p of last) {
    const g = groups.at(-1)
    if (g !== undefined && g[0]?.caption === p.caption) g.push(p)
    else groups.push([p])
  }
  const out: Chosen[][] = asked.map(() => [])
  const sure = groups.some((g) => asked.some((q) => score(q, g, last) >= 2))
  groups.forEach((g, gi) => {
    const takes = asked.flatMap((q, qi) => {
      const s = score(q, g, last)
      return s >= 2 || (!sure && gi === groups.length - 1 && LOOKS.test(q.question)) ? [{ q, qi, s }] : []
    }).sort((a, b) => b.s - a.s)
    for (const p of g) {
      const mine = takes.find((x) => names(x.q, p)) ?? (takes.length > 1 && !takes.some((x) => draws(x.q, p, last) >= 0) ? takes.find((x) => LOOKS.test(x.q.question) && !g.some((o) => o !== p && names(x.q, o))) : undefined) ?? takes[0]
      if (mine === undefined) continue
      const option = draws(mine.q, p, last)
      // A number no option carries ("3-phone.png" beside options 1 and 2) would read as one more option.
      const mark = mine.q.options.some((o) => optionMark(o.label) !== undefined) ? undefined : markIn(p, last)
      out[mine.qi]?.push({ ...p, ...(option >= 0 ? { option } : isNow(p.path) ? { now: true } : mark === undefined ? {} : { mark }) })
    }
  })
  const rank = (p: Chosen): number => (p.now === true ? -2 : p.option ?? -1)
  return out.map((ps) => ps.slice(-max).sort((a, b) => rank(a) - rank(b)))
}
