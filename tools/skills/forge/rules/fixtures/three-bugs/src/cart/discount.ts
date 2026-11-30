const CODES: Record<string, number> = { TEN: 0.1, FIVE: 0.05 };
export function discountFor(code: string | undefined, sum: number): number {
  const rate = code === undefined ? undefined : CODES[code];
  return Math.round(sum * (rate ?? 0));
}
