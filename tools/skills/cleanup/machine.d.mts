#!/usr/bin/env node
import type { MapRow } from './map.mjs';
import type { Ctx, Env, Group, Item, Method, Part, PProc, RawProc, Rule, Session, Summary } from './types.mjs';
export { canon, expand, forbidden, measure, wipe } from './paths.mjs';
export declare const prep: (procs: readonly RawProc[]) => PProc[];
export declare function markSelf<T extends RawProc>(procs: readonly T[], self?: number): T[];
export declare function namesPath(c: string, k: string): boolean;
export declare function parsePs(out: string): RawProc[];
export declare function binCtx(): Pick<Ctx, 'volumes' | 'sid'>;
export declare function gather(): Ctx;
export declare function sessions(ctx: Pick<Ctx, 'procs'>): Session[];
export declare function holdOf(p: string, ctx: Pick<Ctx, 'sessions' | 'procs'>): string | null;
export declare const holdsGit: (p: string, depth?: number) => boolean;
declare const TYPES: {
    paths(r: Rule): Group[];
    versions(r: Rule, ctx: Ctx): Group[];
    scratch(r: Rule, ctx: Ctx): Group[];
    builds(r: Rule, ctx: Ctx, env: Env): Group[];
    gradle(r: Rule, ctx: Ctx, env: Env): Group[];
    steam(r: Rule, ctx: Ctx): Group[];
    uninstall(r: Rule, ctx: Ctx): Group[];
    epic(r: Rule): Group[];
    loose(r: Rule, _ctx: Ctx, env: Env): Group[];
    shadows(r: Rule): Group[];
    bins(r: Rule, ctx: Ctx): Group[];
    command(): Group[];
    trash(_r: Rule, ctx: Ctx): Group[];
    residents(r: Rule): Group[];
};
export { TYPES };
export declare function loadRules(extra?: string): Rule[];
export declare const slug: (s: string) => string;
export declare function running(r: {
    running?: string[] | undefined;
    app?: string | undefined;
}, procs: readonly PProc[]): string[];
export declare function evaluate(rules: readonly Rule[], ctx: Ctx): Summary;
export declare function configDirs(): string[];
/** Why a path found by size or by hand is not offered or moved, or null: Windows and Claude's own data, a top folder, a hold of a
 * live chat or program, a git checkout. One rule for the list (map, offer) and for the act (apply, trash). */
export declare function refusal(p: string, ctx: Pick<Ctx, 'sessions' | 'procs'>): string | null;
/** Map rows as items: tier owner, picked by their own number only, always recoverable (the local trash or the Recycle Bin), never
 * a delete for good. The holds and the top-folder refusal are looked at here, when the item is made: at scan for the list, at apply for the act. */
export declare function mapItems(rows: readonly MapRow[], ctx: Ctx, o: {
    measureParts: boolean;
}): Item[];
/** The catalog rule that names a path (the path is a rule's own, or inside one), for the map's "covered" mark. */
export declare function coverOf(rules: readonly Rule[]): (path: string) => string | undefined;
/** What one act on one part came to: why not, or what was done. */
export interface Moved {
    why?: string;
    done?: 'recycled' | 'deleted' | 'trashed';
    to?: string;
    warn?: string;
}
export declare function recycleOne(part: Pick<Part, 'path' | 'bytes' | 'links' | 'denied' | 'partial' | 'maxPath'>, ctx: Pick<Ctx, 'volumes' | 'sid'>): Moved;
export declare const TRASH: () => string;
export declare const stampNow: () => string;
export declare const soft: (i: Pick<Item, 'method' | 'tier'> & {
    regenerable?: boolean | undefined;
    type?: string | undefined;
    recover?: boolean | undefined;
}) => boolean;
export declare function trashOne(part: Pick<Part, 'path' | 'bytes'>, stamp: string, id: string): Moved;
export interface TrashRow extends Moved {
    path: string;
}
export declare function trashPaths(paths: readonly string[], ctx: Ctx, stamp: string): TrashRow[];
/** The id the person's consent for a hand-found path is recorded under: its name, and a hash of its real path. */
export declare const handId: (path: string) => string;
export interface RestoreRow {
    stamp: string;
    id: string;
    from: string;
    bytes: number;
    at: string;
    held: string;
    why?: string;
    restored?: boolean;
}
export declare function restore(key?: string): RestoreRow[];
export declare const SILENT: RegExp;
export interface ApplyRow {
    at: string;
    id: string;
    rule?: string | undefined;
    method?: Method | undefined;
    before: number;
    after: number;
    toBin: number;
    toTrash: number;
    outcome: string;
    notes: string[];
}
export interface ApplyResult {
    rows: ApplyRow[];
    freed: number;
    toBin: number;
    toTrash: number;
    trash: string | undefined;
    free: [Record<string, number>, Record<string, number>];
}
export declare function apply(ids: readonly string[], rules: readonly Rule[], ctx?: Ctx): ApplyResult;
export declare const outcomeOf: (r: {
    unchanged?: boolean;
    left?: number;
    lost?: number;
    trashed?: number;
    toBin?: number;
    soft?: boolean;
}) => string;
export interface AdminResult {
    file: string;
    ids: string[];
    held: string[];
    missing: string[];
}
export declare function admin(ids: readonly string[], rules: readonly Rule[], ctx?: Ctx): AdminResult;
export declare function show(s: Summary): string[];
/** Writes the plan of these items (the numbers the person picks by) and sets each item's n. */
export declare function planOf(items: Item[], tool?: string): void;
