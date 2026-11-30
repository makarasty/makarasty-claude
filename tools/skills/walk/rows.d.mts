import type { Scan } from '../antislop/impeccable.mjs';
import type { FilmResult, MotionVerdict } from './film.mjs';
export interface ElBox {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** What probePage reports. Capped lists, so one broken page cannot flood the log. */
export interface ProbeResult {
    hscroll: {
        scrollWidth: number;
        clientWidth: number;
    } | null;
    clipped: Array<{
        el: string;
        box: ElBox;
        axis: 'x' | 'y';
    }>;
    overlaps: Array<{
        el: string;
        coveredBy: string;
        box: ElBox;
    }>;
    rowHeights: Array<{
        heights: number[];
        buttons: string[];
    }>;
    offscreen: Array<{
        el: string;
        box: ElBox;
    }>;
    badText: Array<{
        text: string;
        match: string;
        el: string;
    }>;
    brokenImg: string[];
    tiny: Array<{
        el: string;
        box: ElBox;
    }>;
    buttonHeights: number[];
    unevenGaps: Array<{
        el: string;
        gaps: number[];
    }>;
    rowDrift: Array<{
        el: string;
        heights: number[];
    }>;
    spill: Array<{
        el: string;
        maxHeight: string;
        scrollHeight: number;
        clientHeight: number;
    }>;
    duplicates: Array<{
        text: string;
        n: number;
    }>;
    handmade?: string[];
}
/** A floating layer (tooltip, menu, popover) seen after a hover or a click. */
export interface FloatingHit {
    el: string;
    text: string;
    box: ElBox;
    cut: boolean;
    covered: boolean;
    zIndex: string;
}
export interface DialogResult extends ElBox {
    cut: boolean;
    closeOutside: boolean;
    textClose: boolean;
    noClose: boolean;
    blackScrim: boolean;
}
export type ClickKind = 'tab' | 'menu' | 'panel' | 'popup';
export interface Opening {
    layer: string;
    animated: boolean;
}
export interface MovedResult {
    moved: Array<{
        el: string;
        dx: number;
        dy: number;
    }>;
    widthChange: number;
}
export interface ClickRow {
    name: string | null;
    kind: ClickKind;
    id: string;
    label: string;
    error?: string;
    layers?: FloatingHit[];
    dialog?: DialogResult | null;
    opening?: Opening | null;
    moved?: MovedResult | undefined;
    dead?: boolean;
    blocked?: string[] | undefined;
    probes?: ProbeResult | undefined;
}
export interface HoverRow extends FloatingHit {
    name: string;
    trigger: string;
}
export interface TileMove {
    tile: string;
    changed: string[];
    before: Record<string, string | number>;
    after: Record<string, string | number>;
}
/** One route of a walk. Every field but `route` is set as the walk reaches it, so a cut-short route holds fewer. */
export interface WalkRow {
    route: string;
    slug?: string;
    shots?: string[];
    film?: FilmResult | {
        error: string;
    };
    landed?: string;
    settled?: boolean;
    openMs?: number;
    probes?: ProbeResult;
    custom?: Record<string, unknown> | undefined;
    /** --impeccable: the pinned detector run on this route as shown (flagged rules and advice). */
    impeccable?: Scan;
    hover?: HoverRow[];
    hintHosts?: number;
    tileHover?: TileMove[];
    hoverMs?: number;
    probesDark?: ProbeResult;
    probesNarrow?: ProbeResult;
    clickMs?: number;
    clicks?: ClickRow[];
    error?: string;
    motion?: MotionVerdict;
    errors?: string[];
    ms?: number;
    signedOut?: boolean;
    wedged?: boolean;
    skipRow?: boolean;
}
