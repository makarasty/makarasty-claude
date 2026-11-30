import type { LogLine } from './tg-types.mjs';
export declare const isObj: (value: unknown) => value is Record<string, unknown>;
export declare const str: (value: unknown) => string | undefined;
export declare const num: (value: unknown) => number | undefined;
export declare function configDir(): string;
export declare const baseDir: () => string;
export declare const tgDir: () => string;
export declare const accountsDir: () => string;
/** JSON of a file, or undefined: missing, torn, or not JSON. */
export declare function readJson(path: string): unknown;
export declare function readText(path: string): string;
/** A temp file and a rename: a reader never sees half a file. A rename a reader holds open is retried, then written in place. */
export declare function writeJson(path: string, value: unknown, secret?: boolean): void;
/** Only the owner may read the file: mode 600 where modes exist, a reduced ACL on Windows. */
export declare function lockDown(path: string): void;
export declare const logFile: () => string;
export declare function logAppend(line: LogLine): void;
/** The log, oldest first; an edited message appears once, with its newest text. */
export declare function logRead(): LogLine[];
/** Keeps the log small: past 2 MB only the newest 1500 lines stay. */
export declare function logTrim(): void;
export type SessionRec = {
    sid: string;
    lastAt: number;
    ctx: number;
    turns: number;
};
export type AccountState = {
    limitedUntil?: number;
    badUntil?: number;
    lastOk?: number;
};
export type State = {
    sessions: Record<string, SessionRec>;
    accounts: Record<string, AccountState>;
    summary?: {
        text: string;
        at: number;
    };
    notifiedUntil?: number;
    gapSeen?: number;
};
export declare function stateRead(): State;
export declare const stateWrite: (state: State) => void;
export declare const retryFile: () => string;
export declare const retrySet: (at: number) => void;
export declare const retryClear: () => void;
export declare const exists: (path: string) => boolean;
