#!/usr/bin/env node
type Plain = Record<string, unknown>;
export declare const OUT_ROOT: string;
export declare function lockStale(txt: string, mtimeMs: number, now: number, isAlive?: (pid: number) => boolean): boolean;
export declare function stealLock(lock: string, txt: string): boolean;
export interface Price {
    in: number;
    out: number;
    cr: number;
    w5m: number;
    w1h: number;
}
export type Prices = Record<string, Price>;
export declare function parsePrices(src: string): Prices | null;
export declare function findAnalyze(): string | undefined;
export declare function loadPrices(): Prices;
export declare function priceOf(prices: Prices, model: string): Price | null;
export interface TokenCounts {
    model: string;
    in: number;
    out: number;
    cr: number;
    c5: number;
    c1: number;
    fast?: boolean;
}
export declare function costOf(prices: Prices, r: TokenCounts): number | null;
/** One transcript line, with the fields this tool reads (an absent one is empty). */
interface Rec {
    type: string;
    uuid: string;
    requestId: string;
    timestamp: string;
    sessionId: string;
    cwd: string;
    isSidechain: boolean;
    isMeta: boolean;
    effort: string;
    message: {
        id: string;
        model: string;
        usage: Plain | null;
        content: unknown;
    } | null;
}
export interface UsageRec extends TokenCounts {
    key: string;
    ts: number;
    fast: boolean;
}
export declare function usageOf(o: Rec): UsageRec | null;
export declare const median: (a: number[]) => number;
export declare const keyOf: (d: string | null | undefined) => string | null;
export declare function verdict(t: string | null | undefined): {
    n: number;
    pass: boolean;
};
export declare const normPath: (p: string) => string;
export declare const CORRECTION_RE: RegExp;
export interface TaskEvent {
    kind: 'C' | 'R';
    ts: number;
    key: string | null;
    efiles: string[];
    pfiles: string[];
}
export interface Task<E extends TaskEvent> {
    key: string | null;
    coders: E[];
    reviews: E[];
    efiles: Set<string>;
}
export declare function linkTasks<E extends TaskEvent>(events: readonly E[]): Array<Task<E>>;
export interface RoleRow {
    key: string;
    n: number;
    medianUsd: number;
}
export declare function parseU0(diff: string): Array<{
    file: string;
    start: number;
    count: number;
}>;
export interface Commit {
    sha: string;
    parent: string;
    ts: number;
    subject: string;
    files: string[];
    size: number;
}
export declare function parseLog(log: string): Commit[];
export declare function rng(seed: string): () => number;
export declare function selectCandidates<C extends {
    category: string;
}>(cands: readonly C[], n: number, rand: () => number): Array<C & {
    id: string;
}>;
export interface Arm {
    model: string;
    effort: string;
}
export declare function checkArms(arms: readonly Arm[]): string[];
export declare const parseArms: (s: string) => Arm[];
export declare function resolveModel(prices: Prices, name: string): string | null;
export declare function estimate(prices: Prices, roleRows: readonly RoleRow[], rolePat: RegExp, arm: Arm): {
    usd: number | null;
    from: string;
};
export declare function planEstimate(prices: Prices, roleRows: readonly RoleRow[], arms: readonly Arm[], judge: Arm, nDiffs: number, whole: number): {
    lines: string[];
    total: number;
    unpriced: string[];
};
export declare function sealMap(run: string, arms: readonly Arm[], forceNew: boolean, seed?: string): Record<string, Arm>;
export interface Defect {
    real?: string;
    severity?: string;
    found_by?: string[];
}
export interface Judge {
    defects?: Defect[];
    known_bug?: {
        caught_by?: string[];
    };
}
export interface Answers {
    items: Array<{
        id: string;
        category: string;
        known_bug: {
            file_line: string;
        } | null;
    }>;
}
export interface Tally {
    real: number;
    weighted: number;
    false: number;
    unsure: number;
    known: number;
    knownOf: number;
}
export declare function tally(judges: Readonly<Record<string, Judge>>, answers: Answers): Record<string, Tally>;
export declare function cloneDestProblem(repoTop: string, dest: string): string | null;
export declare function parseRoleTable(md: string): Map<string, Arm>;
export declare function diffTables(a: ReadonlyMap<string, Arm>, b: ReadonlyMap<string, Arm>): string[];
export {};
