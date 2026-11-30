export const round = (x: number): number => Math.round(x * 100) / 100
export const cents = (x: number): number => Math.round(x * 100)
export const format = (x: number): string => '$' + x.toFixed(2)
