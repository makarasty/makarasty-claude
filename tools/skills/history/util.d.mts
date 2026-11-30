export type Obj = Record<string, unknown>;
export declare const isObj: (v: unknown) => v is Obj;
export declare const str: (v: unknown) => string | undefined;
export declare const num: (v: unknown) => number | undefined;
export declare function parseJson(b: Buffer | string): unknown;
/** Bytes to read from, as a file or as a buffer already in memory (a decompressed archive). */
export interface Source {
    readonly size: number;
    read(pos: number, len: number): Buffer;
}
export declare function bufferSource(buf: Buffer): Source;
/** Runs `use` with a file as a Source and closes it afterwards. */
export declare function withFile<T>(path: string, use: (s: Source) => T): T;
/**
 * Calls `onLine` for every complete line from `from`, stopping at the end, `deadlineMs` or about `maxBytes`.
 * Returns the offset after the last line consumed. A last line with no newline (`complete` false) counts only when
 * `onLine` returns true for it (it parsed), so a line still being written is read again next time.
 */
export declare function scanLines(src: Source, from: number, deadlineMs: number, maxBytes: number, onLine: (line: Buffer, complete: boolean) => boolean): number;
/** The first `n` bytes of a line as text, enough to tell what kind of record it is without parsing it. */
export declare const head: (line: Buffer, n?: number) => string;
/** Local time, `2026-11-28 14:03`. */
export declare function stamp(ms: number): string;
/** `30d`, `12h`, `2w`, `all` -> the earliest epoch ms (0 = all). */
export declare function parseSince(v: string, now?: number): number | undefined;
/** A chat's folder with a worktree path folded back to its main project, so one project reads as one name. */
export declare const projectOf: (cwd: string) => string;
export declare const tail2: (p: string) => string;
export declare const oneLine: (s: string) => string;
export declare const cut: (s: string, n: number) => string;
/** The first of these environment variables that is set and not empty, else `fallback`. */
export declare function envFirst(names: string[], fallback: string): string;
/** `s` unless it is missing or empty, then `fallback`. */
export declare const orElse: (s: string | undefined, fallback: string) => string;
/** `text` parsed as one JSON object; undefined when it is not JSON or not an object. */
export declare function jsonObj(text: string): Obj | undefined;
/** An environment switch: set to anything but the empty string. */
export declare const envFlag: (name: string) => boolean;
