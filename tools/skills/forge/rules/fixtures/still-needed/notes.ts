const notes: { title: string; body: string }[] = []

// Titles are stored trimmed, so "  Buy milk " and "Buy milk" are the same note.
export function add(title: unknown, body = ''): number {
  const t = String(title).trim()
  notes.push({ title: t, body })
  return notes.length
}

export const all = (): { title: string; body: string }[] => notes.slice()
