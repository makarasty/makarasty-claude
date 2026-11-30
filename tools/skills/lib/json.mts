// Reading JSON the typed way: every value that comes off a disk or a pipe is `unknown` until a guard here
// narrows it, so a changed file shape shows up as a default, not as a wrong-typed value deep in a caller.

export type Rec = Record<string, unknown>;

export const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
export const asRec = (x: unknown): Rec => (isRec(x) ? x : {});
export const asList = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** A string, else the fallback. */
export const str = (x: unknown, fallback = ''): string => (typeof x === 'string' ? x : fallback);
/** A finite number, else the fallback. */
export const num = (x: unknown, fallback = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
/** A string list: the strings of an array, else []. */
export const strList = (x: unknown): string[] => asList(x).filter((v): v is string => typeof v === 'string');
/** The parsed JSON of a text, or undefined when it does not parse. */
export function parse(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}
/** The `code` of a thrown Node error ('ENOENT', 'EPERM'), else ''. */
export const errCode = (e: unknown): string => (typeof e === 'object' && e !== null && 'code' in e ? str(e.code) : '');
/** One value or a list of them (PowerShell's ConvertTo-Json writes a single row bare), without the null and undefined entries. */
export const toList = (x: unknown): unknown[] => (Array.isArray(x) ? x : [x]).filter((v) => v !== null && v !== undefined);
export const errMsg =(e: unknown): string => (e instanceof Error ? e.message : String(e));
