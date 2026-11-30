// Narrowing for a value the code knows is there (an index inside its loop bounds, a regex group that always takes
// part, a lookup after a `has`). It stands in for `x!`: the same value when the claim is true, a plain error naming it
// when it is not, instead of `undefined` travelling on.
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === undefined || value === null) throw new TypeError(`${what} is missing`)
  return value
}

// `a || b` on strings, where an empty string counts as missing: `filled(a) ?? b`.
export function filled(value: string | null | undefined): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : value
}
