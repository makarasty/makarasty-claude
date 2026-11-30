export type Rec = Record<string, unknown>;
export declare const isRec: (x: unknown) => x is Rec;
export declare const asRec: (x: unknown) => Rec;
export declare const asList: (x: unknown) => unknown[];
/** A string, else the fallback. */
export declare const str: (x: unknown, fallback?: string) => string;
/** A finite number, else the fallback. */
export declare const num: (x: unknown, fallback?: number) => number;
/** A string list: the strings of an array, else []. */
export declare const strList: (x: unknown) => string[];
/** The parsed JSON of a text, or undefined when it does not parse. */
export declare function parse(text: string): unknown;
/** The `code` of a thrown Node error ('ENOENT', 'EPERM'), else ''. */
export declare const errCode: (e: unknown) => string;
/** One value or a list of them (PowerShell's ConvertTo-Json writes a single row bare), without the null and undefined entries. */
export declare const toList: (x: unknown) => unknown[];
export declare const errMsg: (e: unknown) => string;
