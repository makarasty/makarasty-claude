export const total = (rows: { cents: number }[]): number => rows.reduce((s, r) => s + r.cents, 0)
