export function need<T extends object>(obj: T | null | undefined, fields: readonly (keyof T)[]): void {
  const missing = fields.filter((f) => obj?.[f] === undefined || obj?.[f] === null)
  if (missing.length) throw new Error(`missing: ${missing.join(', ')}`)
}
