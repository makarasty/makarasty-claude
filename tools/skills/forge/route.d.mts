#!/usr/bin/env node
interface Row {
    readonly arm: string;
    readonly id?: string;
    readonly gold: string;
    readonly lang?: string | undefined;
    readonly got: string;
    readonly hinted?: boolean;
    readonly cost: number;
    readonly ms: number;
}
export declare function read(stream: string): {
    got: string;
    answered: boolean;
    cost: number;
    hinted: boolean;
};
export declare const argsFor: (model: string, plugins: readonly string[], budget: number | string) => string[];
export declare function summarize(rows: readonly Row[]): {
    arm: string;
    runs: number;
    top1: number | null;
    wrongSkill: number;
    falseTrig: string;
    hinted: number;
    p50ms: number;
    cost: number;
}[];
export {};
