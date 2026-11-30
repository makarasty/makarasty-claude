#!/usr/bin/env node
export declare const DETECTOR_KINDS: string[];
export interface Evidence {
    complaints?: number | undefined;
    chats?: number | undefined;
    projects?: string[] | undefined;
    first?: string | null | undefined;
    last?: string | null | undefined;
}
/** One defect kind. A catalogue file edited by hand or imported from an older shape can lack the optional fields. */
export interface Kind {
    id: string;
    title: string;
    category?: string | undefined;
    evidence?: Evidence | undefined;
    quotes?: string[] | undefined;
    detector?: {
        kind?: string | undefined;
        spec?: string | undefined;
    } | undefined;
    impl?: string | null | undefined;
    judge?: string | null | undefined;
}
export interface Catalogue {
    version?: number;
    kinds: Kind[];
}
interface OldCatalogue {
    entries: Kind[];
}
export declare function defaultCataloguePath(env?: NodeJS.ProcessEnv): string;
export declare function today(now?: Date): string;
export declare function tokenize(text: string | null | undefined): string[];
export declare function rank(kinds: readonly Kind[], words: readonly string[]): Kind[];
export declare function nextId(kinds: readonly Kind[]): string;
export declare function freshEvidence(): Evidence;
export declare function writeAtomic(path: string, data: unknown): void;
/** Runs fn while holding <file>.lock, so load-modify-write cycles from parallel chats do not interleave. */
export declare function withLock<T>(file: string, fn: () => T): T;
export declare function buildFromSeed(seedKinds: readonly Kind[]): Catalogue;
export declare function mergeOld(old: OldCatalogue, seedKinds: readonly Kind[]): Catalogue;
export interface SweepHit {
    route: string;
    where: unknown[];
    evidence: string;
}
/** Routes of a walk where the field fires, with the evidence: the whole-app check for one defect kind. */
export declare function sweepRows(rows: ReadonlyArray<Record<string, unknown>>, field: string): SweepHit[];
export declare function run(argv: readonly string[], env?: NodeJS.ProcessEnv): string;
export {};
