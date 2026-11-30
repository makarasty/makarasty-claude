/** x, y, width, height in whole pixels. */
export type Box = [number, number, number, number];
/** A skeleton on screen in one tick: [id, x, y, width, height, class label]. */
export type SkeletonRow = [number, number, number, number, number, string];
export interface FilmFrame {
    t: number;
    sk: SkeletonRow[];
    txt?: number;
}
export interface FilmShift {
    t: number;
    v: number;
    src: Array<{
        el: string;
        from: Box | null;
        to: Box | null;
    }>;
}
export interface FilmSwap {
    t: number;
    id: number;
    cls: string;
    parent: string;
    dy: number;
    sk?: Box;
    content?: Box | null;
}
/** What the page-side recorder collects: window.walkFilmData. */
export interface Film {
    frames: FilmFrame[];
    shifts: FilmShift[];
    swaps: FilmSwap[];
    ended: boolean;
}
export interface MotionEntry {
    kind: 'transition' | 'animation';
    prop: string;
    el: string;
    n: number;
}
declare global {
    interface Window {
        walkFilmData?: Film;
        walkMotionData?: MotionEntry[];
    }
}
export interface FilmRecorderOptions {
    sk: string;
    page?: string | undefined;
}
/** In-page. o = { sk: skeleton/loader selector, page: page box selector }. Outermost skeletons per tick, swaps, shifts. */
export declare function filmRecorder(o: FilmRecorderOptions): void;
/** In-page, every page: each CSS transition/animation that starts, with what it animates, for `motionVerdict`. */
export declare function motionRecorder(): void;
/** What motionVerdict reads of an entry: `n` is absent from an entry counted once. */
export interface MotionInput {
    kind: string;
    prop: string;
    el: string;
    n?: number | undefined;
}
export interface MotionVerdict {
    total: number;
    layout: Array<{
        what: string;
        n: number;
    }>;
}
/** Node side. Transitions of layout properties make the page reflow every frame: motion that looks jerky. */
export declare function motionVerdict(list: readonly MotionInput[] | null | undefined): MotionVerdict;
/** A film as the recorder left it; `ended` only matters to the recorder. */
export type FilmInput = Omit<Film, 'ended'> & {
    ended?: boolean;
};
export interface FilmVerdictOptions {
    jumpPx?: number;
    gapMs?: number;
    loaderClass?: string;
}
interface FilmEdge {
    at: number;
    from: string;
    to: string;
    box: Box;
}
export interface FilmResult {
    skeletons: number;
    waves: number;
    settledMs: number;
    cls: number;
    topShifts: FilmShift[];
    cascades: FilmEdge[];
    remounts: number;
    remountKinds: string[];
    lingering: Array<{
        cls: string;
        box: Box;
        since: number;
    }>;
    jumps: Array<{
        t: number;
        cls: string;
        parent: string;
        dy: number;
    }>;
    mismatches: Array<{
        t: number;
        cls: string;
        sk: Box | undefined;
        content: Box | null | undefined;
    }>;
    blankMs: number;
    flashes: number;
    lateShifts: FilmShift[];
    offCentre: Array<{
        cls: string;
        box: Box;
    }>;
}
/**
 * Node side. `film` is window.walkFilmData, `vp` the viewport. Returns numbers plus findings:
 * cascade = a skeleton replaced in place by a different skeleton (the page seems to load twice); remount = the same
 * kind re-created in place (it blinks); jump = a container that changed height by more than `jumpPx` at a swap;
 * offCentre = a page loader (class matching `loaderClass`) whose centre is far from the window centre.
 */
export declare function filmVerdict(film: FilmInput, vp: {
    width: number;
    height: number;
}, { jumpPx, gapMs, loaderClass }?: FilmVerdictOptions): FilmResult;
export {};
