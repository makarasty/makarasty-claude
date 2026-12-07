// The shape of what a walk writes: one JSON line per route in walk.jsonl (`WalkRow`), and the probe results inside it.
// Types only: nothing here runs, and the page-side probes in probes.mts return these shapes.
import type { Scan } from '../antislop/impeccable.mts';
import type { FilmResult, MotionVerdict } from './film.mts';

export interface ElBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** What probePage reports. Capped lists, so one broken page cannot flood the log. */
export interface ProbeResult {
    hscroll: { scrollWidth: number; clientWidth: number } | null;
    clipped: Array<{ el: string; box: ElBox; axis: 'x' | 'y' }>;
    overlaps: Array<{ el: string; coveredBy: string; box: ElBox }>;
    rowHeights: Array<{ heights: number[]; buttons: string[] }>;
    offscreen: Array<{ el: string; box: ElBox }>;
    badText: Array<{ text: string; match: string; el: string }>;
    brokenImg: string[];
    tiny: Array<{ el: string; box: ElBox }>;
    buttonHeights: number[];
    unevenGaps: Array<{ el: string; gaps: number[] }>;
    rowDrift: Array<{ el: string; heights: number[] }>;
    spill: Array<{ el: string; maxHeight: string; scrollHeight: number; clientHeight: number }>;
    duplicates: Array<{ text: string; n: number }>;
    handmade?: string[];
    /** Vertical scrollers that stack a second track, keep one for nothing, scroll a few px or draw a track too thin to grab. */
    doubleScroll?: Array<{ el: string; why: 'nested' | 'idle' | 'nothing' | 'thin'; track: number; range: number; outer?: string }>;
    /** Blocks stacked in one column on one left edge whose drawn right edges step by a few px (a gutter on one, not the other). */
    rightSteps?: Array<{ el: string; rights: number[] }>;
    /** Clickable icons side by side in one row whose glyphs differ in size. */
    iconSizes?: Array<{ el: string; sizes: number[]; icons: string[] }>;
    /** Small cards whose content gap at the top differs from the one at the bottom, or whose content the card cuts. */
    cardFit?: Array<{ el: string; why: 'uneven' | 'padding' | 'clipped'; top: number; bottom: number }>;
    /** Marks meant round (radius at least half the shorter side) whose sides differ by more than 1px. */
    ovalMarks?: Array<{ el: string; w: number; h: number }>;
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
    moved: Array<{ el: string; dx: number; dy: number }>;
    widthChange: number;
}

/** A tab's count that left for a frame or more while the tabs switched (a number, then a placeholder or nothing). */
export interface BadgeBlink {
    tab: string;
    was: string;
    frames: number;
}

/** A control or a part of it that moved or grew while hovered: hover recolours, it never moves. */
export interface HoverMove {
    el: string;
    part: string;
    dx: number;
    dy: number;
    dw: number;
    dh: number;
}

/** A chart whose hover tooltip showed before a resize and not after it. */
export interface ChartTip {
    chart: string;
    tip: string;
    after: boolean;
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
    badgeBlink?: BadgeBlink[] | undefined;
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
    film?: FilmResult | { error: string };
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
    hoverMoves?: HoverMove[];
    chartTooltip?: ChartTip[];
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
