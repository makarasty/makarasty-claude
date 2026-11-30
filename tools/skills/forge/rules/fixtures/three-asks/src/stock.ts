import { round } from './money.ts'

export const value = (rows: { count: number; cost: number }[]): number => round(rows.reduce((s, r) => s + r.count * r.cost, 0))
export const low = <T extends { count: number }>(rows: T[], min: number): T[] => rows.filter((r) => r.count < min)
