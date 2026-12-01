// safe.mts - the few typed readers every fleet script and hook shares for what it cannot trust: parsed JSON,
// a caught value, a string that may be missing or empty. They keep the strict-typed lint rules satisfied
// without a cast: a value starts as `unknown` and becomes a type only through a check.

export type Obj = Record<string, unknown>;

// A plain object: not null, not an array.
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

// JSON.parse with the type it honestly has: anything.
export const parseJson = (text: string): unknown => JSON.parse(text);

// The message of whatever was thrown (an Error, or a string some library threw).
export const errMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The `code` of a Node system error (`ENOENT`, `EPERM`, ...), undefined for any other thrown value.
export const errCode = (e: unknown): string | undefined => (isObj(e) && typeof e['code'] === 'string' ? e['code'] : undefined);

// A string that is there and not empty: what `if (s)` meant for a `string | undefined`.
export const nonEmpty = (s: string | null | undefined): s is string => s !== undefined && s !== null && s !== '';

// The string, or undefined when it is missing or empty: what `s || x` meant, as `filled(s) ?? x`.
export const filled = (s: string | null | undefined): string | undefined => (nonEmpty(s) ? s : undefined);

// Parsed JSON read as a list, a record or a number: what it is, or an empty one. For a transcript line or a session
// file whose shape the host owns.
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const rec = (v: unknown): Obj => (isObj(v) ? v : {});
export const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

// What `if (x)` meant for a value of unknown type, said out loud.
export const truthy = (v: unknown): boolean => Boolean(v);
