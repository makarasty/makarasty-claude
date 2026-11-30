#!/usr/bin/env node
export declare const KINDS: string[];
interface Hit {
    kind: string;
    start: number;
    end: number;
    keep: number;
    pem: boolean;
}
export declare function findHits(s: string): Hit[];
export declare function maskWith(s: string, hits: readonly Hit[]): string;
export declare const scrubText: (s: string) => string;
export declare function same(a: unknown, b: unknown): boolean;
interface FileRec {
    file: string;
    loc: string;
    kinds: Record<string, number>;
    samples: string[];
    left: number;
    status: string | null;
}
interface Hook {
    mangle?: (s: string) => string;
    beforeRename?: (p: string) => void;
}
interface LocRec {
    scanned: number;
    files: number;
    kinds: Record<string, number>;
}
type ElseRec = Omit<FileRec, 'samples'>;
interface Report {
    mode: 'apply' | 'dry-run';
    cfg: string;
    minAgeMs: number;
    scanned: number;
    bytes: number;
    totals: Record<string, number>;
    byLoc: Record<string, LocRec>;
    files: FileRec[];
    left: number;
    scrubbed: number;
    done: number;
    live: string[];
    big: string[];
    busy: string[];
    changed: string[];
    failed: string[];
    binary: number;
    tmpLeft: string[];
    elsewhere: ElseRec[];
    elsewhereLoc: Record<string, LocRec>;
    unreadable: string[];
    elsewhereScanned: number;
    elsewhereBytes: number;
    ms: number;
    maxRssMB: number;
}
interface RunOpts {
    cfg: string;
    home?: string;
    env?: NodeJS.ProcessEnv;
    apply?: boolean;
    minAgeMs?: number;
    hook?: Hook;
    only?: boolean;
}
export declare function run({ cfg, home, env, apply, minAgeMs, hook, only }: RunOpts): Promise<Report>;
export declare function render(R: Report, home?: string): string;
export declare function parseAge(s: string | undefined): number | null;
export {};
