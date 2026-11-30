import { discountFor } from './discount.ts';

// Total in cents: line prices, then the order discount, then VAT on the discounted sum.
export function total(lines: { price: number; qty: number }[], code?: string): number {
  const sum = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const off = discountFor(code, sum);
  const net = sum - off;
  return Math.round((net - off) * 1.2);
}
