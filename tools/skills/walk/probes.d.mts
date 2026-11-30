import type { DialogResult, FloatingHit, ProbeResult, WalkRow } from './rows.mjs';
/** The rows of a walk.jsonl text (a hand-cut file from Windows PowerShell 5.1 starts with a BOM). */
export declare function readRows(text: string): WalkRow[];
/**
 * Split walk.jsonl into `batch-NN.json` files, the unit one judge reads: at most `size` routes and at most `maxShots`
 * pictures, since a judge reads every picture and a full batch of click-heavy routes would not fit one context.
 */
export declare function writeBatches(outDir: string, jsonl: string, size: number, maxShots?: number): string[];
export declare const slugOf: (route: string) => string;
/** Judges run at most 20 at once: a batch of ceil(routes / 20) keeps one wave; under 5 routes a judge is mostly start-up. */
export declare const autoBatch: (routes: number, slots?: number) => number;
export interface ProbeOptions {
    pageSelector?: string | undefined;
    iconClass?: string | undefined;
    kitClasses?: readonly string[] | undefined;
}
/**
 * Geometry and text defects visible without interaction. Capped lists so one broken page cannot flood the log.
 * o = { pageSelector, iconClass, kitClasses }.
 */
export declare function probePage(o: ProbeOptions): ProbeResult;
/**
 * After a hover: floating layers that appeared (tooltip, menu, popover) and whether each is cut by the viewport or covered.
 * `mark` = true tags the layers already on screen before any hover, so later calls report only what a hover opened.
 */
export declare function probeFloating(mark: boolean): FloatingHit[];
/**
 * The open dialog's box and its close controls: the close is an icon inside the card, never a "Close" text button or an X
 * outside it; the scrim is tinted, not near-black. Only closers on screen in the dialog's own layer (its full-window fixed
 * ancestor, else the dialog) count: a page's own "Close menu" toggle or a parked off-screen panel's X is not the popup's.
 */
export declare function probeDialog(): DialogResult | null;
