#!/usr/bin/env node
interface Canary {
    readonly fn: string;
    readonly args: readonly unknown[];
    readonly is?: unknown;
    readonly match?: string | undefined;
}
interface Check {
    readonly text?: string | undefined;
    readonly has?: string | undefined;
    readonly hook?: string | undefined;
    readonly via?: string | undefined;
    readonly env?: string | undefined;
    readonly canary?: Canary | undefined;
}
interface Field {
    readonly regex: string;
    readonly since?: string | undefined;
    readonly in?: string | undefined;
    readonly quick?: string | undefined;
}
interface FileCheck {
    readonly file: string;
    readonly has?: string | undefined;
    readonly not?: string | undefined;
}
interface ScoreSpec {
    readonly expect?: string | undefined;
    readonly forbid?: string | undefined;
    readonly expectTool?: string | undefined;
    readonly forbidTool?: string | undefined;
    readonly checkAfterEdit?: string | undefined;
    readonly files?: readonly FileCheck[] | undefined;
    readonly maxWords?: number | undefined;
    readonly minFanout?: number | undefined;
}
interface Prediction {
    readonly onMin?: number | undefined;
    readonly offMax?: number | undefined;
}
interface Streamed {
    readonly reply: unknown;
    readonly tools: readonly string[];
    readonly fanout?: number | undefined;
    readonly error?: string | undefined;
}
interface Scored {
    readonly pass: boolean;
    readonly why: string[];
}
interface Msg {
    readonly ts: string;
    readonly chat: string;
    readonly kind: string;
    readonly t: string;
    readonly old: string;
}
interface Tally {
    runs: number;
    pass: number;
    words: number;
}
interface Verdict {
    readonly verdict: string;
    readonly onRate: number;
    readonly offRate: number;
    readonly judgeOn: number;
}
interface Prev {
    readonly onRate: number;
    readonly onRuns?: number | undefined;
}
interface InForceResult {
    readonly ok: boolean;
    readonly checks: number;
    readonly fails: string[];
}
interface Counts {
    readonly weeks: Record<string, number>;
    readonly chatsSince: number | undefined;
}
export declare function inPlace(name: string, home?: string): string | undefined;
export declare function installed(name: string): string | undefined;
export declare function section(md: string, heading: string): string;
export declare function textOf(ref: string): Promise<string>;
export declare function inForce(rule: {
    readonly inForce?: readonly Check[] | undefined;
}): Promise<InForceResult>;
export declare function ownWords(o: unknown): string[];
export declare const week: (ts: string) => string;
export declare function editsAdded(o: unknown): {
    t: string;
    old: string;
}[];
export declare function fieldCounts(rule: {
    readonly field: Field;
}, msgs: readonly Msg[]): Counts;
export declare function parseStream(text: string): {
    reply: unknown;
    tools: string[];
    fanout: number;
    width: number;
    cost: number;
    error: string | undefined;
};
export declare function scoreRun(p: ScoreSpec, r: Streamed, files: Readonly<Record<string, string | null>>): Scored;
export declare function verdict(e: {
    readonly on: Pick<Tally, 'pass' | 'runs'>;
    readonly off: Pick<Tally, 'pass' | 'runs'>;
    readonly judge: {
        readonly on: number;
        readonly off: number;
        readonly tie: number;
    };
}, prev?: Prev): Verdict;
export declare function predictionHeld(pred: Prediction | undefined, v: {
    readonly onRate: number;
    readonly offRate: number;
}): boolean | undefined;
export {};
