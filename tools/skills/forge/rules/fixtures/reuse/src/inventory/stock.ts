export function reserve(stock: Map<string, number>, sku: string, qty: number): boolean {
  const have = stock.get(sku) ?? 0
  if (have < qty) return false
  stock.set(sku, have - qty)
  return true
}

export function lowStock(stock: Map<string, number>, threshold = 3): string[] {
  return [...stock].filter(([, n]) => n <= threshold).map(([sku]) => sku)
}
