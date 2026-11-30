#!/usr/bin/env node
interface Scored {
    readonly pass: boolean;
    readonly words: number;
}
interface RunRow {
    readonly arm: string;
    readonly pass: boolean;
    readonly error?: string | undefined;
    readonly cost: number;
    readonly words: number;
    readonly outTokens: number;
}
export declare const winArg: (a: string) => string;
export declare function score(reply: unknown, p: {
    readonly expect?: string | undefined;
    readonly forbid?: string | undefined;
}, error?: string): Scored;
export declare function summarize(rows: readonly RunRow[]): {
    arm: string;
    runs: number;
    pass: number;
    errors: number;
    cost: number;
    words: number;
    outTokens: number;
}[];
export {};
