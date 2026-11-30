// Narrowing for a value the code knows is there (an index inside its loop bounds, a regex group that always takes
// part, a lookup after a `has`). It stands in for `x!`: the same value when the claim is true, a plain error naming it
// when it is not, instead of `undefined` travelling on.
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === undefined || value === null) throw new TypeError(`${what} is missing`)
  return value
}

// What `String(value ?? '')` gives for the values a tool input or an event can hold (JSON): the text itself, '' for a
// missing one, `String` of a number or boolean, the comma-joined items of an array, `[object Object]` for an object.
export function asText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  if (Array.isArray(value)) return value.map((item) => (item === undefined || item === null ? '' : asText(item))).join(',')
  if (typeof value === 'object') return '[object Object]'
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}

// `a || b` on strings, where an empty string counts as missing: `filled(a) ?? b`.
export function filled(value: string | null | undefined): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : value
}
