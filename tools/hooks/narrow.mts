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

// What an event or a tool input holds is only known to be JSON: these read it without a cast.
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
export const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value)
// One field of an event or input, `undefined` when it is not an object.
export const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)
// The fields of an event or input, none when it is not an object.
export const fieldsOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

// `a || b` on strings, where an empty string counts as missing: `filled(a) ?? b`.
export function filled(value: string | null | undefined): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : value
}

// `if (value)` on a string that may be missing: true for a text with something in it, and narrows to `string`.
export function has(value: string | null | undefined): value is string {
  return value !== undefined && value !== null && value !== ''
}

// The env for a `node <plugin script>.mts` a hook starts. Node strips the types again on every start unless it keeps a
// compile cache: notify.mts took 63 ms a start without one (177 on a loaded box) and 47 ms with it, against 46 ms for the old compiled .mjs [M97].
export const nodeEnv = (root: string, more: Record<string, string> = {}): Record<string, string> => ({ NODE_COMPILE_CACHE: `${root}/.cache/node-compile`, ...more })
