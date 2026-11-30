// Load film for walk.mts (`--film`): how a cold load reaches its settled page. `filmRecorder` is installed with
// context.addInitScript and samples the page every 50 ms from document start; `filmVerdict` turns the samples into findings.
// Sampling the DOM, not screenshots: a screenshot burst throttles the renderer and invents stalled transitions.

import { runtimeRegex } from './config.mts';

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
    src: Array<{ el: string; from: Box | null; to: Box | null }>;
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

/** A layout-shift performance entry: the DOM typings do not know it. */
interface LayoutShiftEntry extends PerformanceEntry {
    hadRecentInput: boolean;
    value: number;
    sources?: Array<{ node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }>;
}

export interface FilmRecorderOptions {
    sk: string;
    page?: string | undefined;
}

/** In-page. o = { sk: skeleton/loader selector, page: page box selector }. Outermost skeletons per tick, swaps, shifts. */
export function filmRecorder(o: FilmRecorderOptions): void {
    if (window.walkFilmData !== undefined) return;
    const SK = o.sk;
    const f: Film = { frames: [], shifts: [], swaps: [], ended: false };
    window.walkFilmData = f;
    const t0 = performance.now();
    const ids = new WeakMap<Element, number>();
    let next = 1;
    const id = (el: Element): number => {
        const known = ids.get(el);
        if (known !== undefined) return known;
        ids.set(el, next++);
        return next - 1;
    };
    const boxOf = (r: DOMRectReadOnly): Box => [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    const box = (r: DOMRectReadOnly | null | undefined): Box | null => (r ? boxOf(r) : null);
    const label = (el: Node | null | undefined): string =>
        el instanceof Element
            ? `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '')
                  .split(/\s+/u)
                  .filter(Boolean)
                  .slice(0, 2)
                  .join('.')}`
            : '';
    const isShift = (e: PerformanceEntry): e is LayoutShiftEntry => 'hadRecentInput' in e && 'value' in e;
    try {
        new PerformanceObserver((list) => {
            for (const e of list.getEntries())
                if (isShift(e) && !e.hadRecentInput)
                    f.shifts.push({
                        t: Math.round(e.startTime),
                        v: Number(e.value.toFixed(4)),
                        src: (e.sources ?? []).slice(0, 3).map((s) => ({ el: label(s.node), from: box(s.previousRect), to: box(s.currentRect) })),
                    });
        }).observe({ type: 'layout-shift', buffered: true });
    } catch {
        /* no layout-shift API: the film still records skeletons */
    }
    interface Live {
        parent: Element | null;
        h: number;
        cls: string;
        box: Box;
    }
    let live = new Map<number, Live>();
    const tick = (): void => {
        if (f.ended || performance.now() - t0 > 30000) return;
        const now = new Map<number, Live>();
        const sk: SkeletonRow[] = [];
        for (const el of document.querySelectorAll(SK)) {
            if (el.parentElement?.closest(SK)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue;
            const key = id(el);
            const parent = el.parentElement;
            const b = boxOf(r);
            now.set(key, { parent, h: parent ? parent.getBoundingClientRect().height : 0, cls: label(el), box: b });
            sk.push([key, b[0], b[1], b[2], b[3], label(el)]);
        }
        const t = Math.round(performance.now() - t0);
        // A skeleton that left this tick: how much its container grew or shrank, and the box of what now fills its slot.
        for (const [key, was] of live) {
            if (now.has(key) || was.parent?.isConnected !== true) continue;
            const [sx, sy, sw, sh] = was.box;
            let content: Box | null = null;
            let best = 0;
            for (const c of was.parent.children) {
                const r = c.getBoundingClientRect();
                const ov = Math.max(0, Math.min(r.right, sx + sw) - Math.max(r.x, sx)) * Math.max(0, Math.min(r.bottom, sy + sh) - Math.max(r.y, sy));
                if (ov > best) [best, content] = [ov, [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]];
            }
            f.swaps.push({ t, id: key, cls: was.cls, parent: label(was.parent), dy: Math.round(was.parent.getBoundingClientRect().height - was.h), sk: was.box, content });
        }
        live = now;
        // Text in the page box tells a blank screen (no text, no skeleton) from a loading or loaded one.
        const page = (o.page === undefined || o.page === '' ? null : document.querySelector(o.page)) ?? document.body;
        f.frames.push({ t, sk, txt: (page.textContent ?? '').trim().length });
        setTimeout(tick, 50);
    };
    tick();
}

/** In-page, every page: each CSS transition/animation that starts, with what it animates, for `motionVerdict`. */
export function motionRecorder(): void {
    if (window.walkMotionData !== undefined) return;
    // One entry per kind+property+element, counted: skeleton shimmers alone fire hundreds of animationstart events.
    const seen: MotionEntry[] = [];
    window.walkMotionData = seen;
    const at = new Map<string, MotionEntry>();
    const label = (el: EventTarget | null): string =>
        el instanceof Element
            ? `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '')
                  .split(/\s+/u)
                  .filter(Boolean)
                  .slice(0, 2)
                  .join('.')}`
            : '';
    const note = (kind: MotionEntry['kind'], prop: string, target: EventTarget | null): void => {
        const m: MotionEntry = { kind, prop, el: label(target), n: 1 };
        const key = `${m.kind}|${m.prop}|${m.el}`;
        const known = at.get(key);
        if (known !== undefined && seen.includes(known)) {
            known.n++;
            return;
        }
        if (seen.length >= 300) return;
        at.set(key, m);
        seen.push(m);
    };
    addEventListener(
        'transitionstart',
        (e) => {
            note('transition', e.propertyName, e.target);
        },
        true,
    );
    addEventListener(
        'animationstart',
        (e) => {
            note('animation', e.animationName, e.target);
        },
        true,
    );
}

/** What motionVerdict reads of an entry: `n` is absent from an entry counted once. */
export interface MotionInput {
    kind: string;
    prop: string;
    el: string;
    n?: number | undefined;
}

export interface MotionVerdict {
    total: number;
    layout: Array<{ what: string; n: number }>;
}

/** Node side. Transitions of layout properties make the page reflow every frame: motion that looks jerky. */
export function motionVerdict(list: readonly MotionInput[] | null | undefined): MotionVerdict {
    const weight = (m: MotionInput): number => (m.n === undefined || m.n === 0 ? 1 : m.n);
    const layout = /^(width|height|max-height|max-width|min-height|top|left|right|bottom|margin|padding|inset|grid-template)/u;
    const key = (m: MotionInput): string => `${m.prop} on ${m.el}`;
    const counts = new Map<string, number>();
    for (const m of list ?? []) if (m.kind === 'transition' && layout.test(m.prop)) counts.set(key(m), (counts.get(key(m)) ?? 0) + weight(m));
    return {
        total: (list ?? []).reduce((s, m) => s + weight(m), 0),
        layout: [...counts]
            .map(([what, n]) => ({ what, n }))
            .sort((a, b) => b.n - a.n)
            .slice(0, 8),
    };
}

const overlap = (a: Box, b: Box): number => {
    const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
    return w > 0 && h > 0 ? (w * h) / Math.min(a[2] * a[3], b[2] * b[3]) : 0;
};

/** A film as the recorder left it; `ended` only matters to the recorder. */
export type FilmInput = Omit<Film, 'ended'> & { ended?: boolean };

export interface FilmVerdictOptions {
    jumpPx?: number;
    gapMs?: number;
    loaderClass?: string;
}

interface Life {
    key: number;
    first: number;
    last: number;
    box: Box;
    cls: string;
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
    lingering: Array<{ cls: string; box: Box; since: number }>;
    jumps: Array<{ t: number; cls: string; parent: string; dy: number }>;
    mismatches: Array<{ t: number; cls: string; sk: Box | undefined; content: Box | null | undefined }>;
    blankMs: number;
    flashes: number;
    lateShifts: FilmShift[];
    offCentre: Array<{ cls: string; box: Box }>;
}

/**
 * Node side. `film` is window.walkFilmData, `vp` the viewport. Returns numbers plus findings:
 * cascade = a skeleton replaced in place by a different skeleton (the page seems to load twice); remount = the same
 * kind re-created in place (it blinks); jump = a container that changed height by more than `jumpPx` at a swap;
 * offCentre = a page loader (class matching `loaderClass`) whose centre is far from the window centre.
 */
export function filmVerdict(film: FilmInput, vp: { width: number; height: number }, { jumpPx = 8, gapMs = 400, loaderClass = 'loader|spinner' }: FilmVerdictOptions = {}): FilmResult {
    const life = new Map<number, Life>();
    for (const { t, sk } of film.frames)
        for (const [key, x, y, w, h, cls] of sk) {
            const l = life.get(key) ?? { key, first: t, last: t, box: [x, y, w, h], cls };
            l.last = t;
            life.set(key, l);
        }
    const all = [...life.values()].sort((a, b) => a.first - b.first);
    const end = film.frames.at(-1)?.t ?? 0;
    const cascades: FilmEdge[] = [];
    const remounts: FilmEdge[] = [];
    for (const b of all)
        for (const a of all)
            if (a !== b && a.last < b.first && b.first - a.last <= 1500 && overlap(a.box, b.box) > 0.5) {
                (a.cls === b.cls ? remounts : cascades).push({ at: b.first, from: a.cls, to: b.cls, box: b.box });
                break;
            }
    const lingering = all.filter((l) => l.last === end && end - l.first > 5000).map(({ cls, box, first }) => ({ cls, box, since: first }));
    let waves = 0;
    let prev = -Infinity;
    for (const l of all) {
        if (l.first - prev > gapMs) waves++;
        prev = l.first;
    }
    const jumps = film.swaps.filter((s) => Math.abs(s.dy) > jumpPx).map(({ t, cls, parent, dy }) => ({ t, cls, parent, dy }));
    const loader = runtimeRegex(loaderClass, 'i');
    // A page loader only: a card's own spinner centres in its card, and a full-width bar is not a centred loader.
    const offCentre = all
        .filter((l) => loader.test(l.cls) && l.box[2] < vp.width * 0.5 && l.box[2] >= 24)
        .filter((l) => Math.abs(l.box[0] + l.box[2] / 2 - vp.width / 2) > 40 || Math.abs(l.box[1] + l.box[3] / 2 - vp.height / 2) > 60)
        .map(({ cls, box }) => ({ cls, box }));
    const lastSkeleton = all.filter((l) => !lingering.some((g) => g.cls === l.cls && g.since === l.first)).reduce((m, l) => Math.max(m, l.last), 0);
    const cls = film.shifts.reduce((s, e) => s + e.v, 0);
    const mismatches = film.swaps
        .filter((s) => !loader.test(s.cls))
        .filter((s) => {
            const { sk, content } = s;
            return sk !== undefined && content != null && (Math.abs(sk[3] - content[3]) > jumpPx || Math.abs(sk[2] - content[2]) > 2 * jumpPx || Math.abs(sk[1] - content[1]) > jumpPx);
        })
        .map(({ t, cls: c, sk, content }) => ({ t, cls: c, sk, content }));
    // The longest run with neither text nor a skeleton in the page box before it settled.
    let blankMs = 0;
    let runStart: number | null = null;
    for (const fr of film.frames) {
        const blank = fr.sk.length === 0 && (fr.txt ?? 1) < 20 && fr.t <= Math.max(lastSkeleton, 1);
        if (blank && runStart === null) runStart = fr.t;
        if (!blank && runStart !== null) {
            blankMs = Math.max(blankMs, fr.t - runStart);
            runStart = null;
        }
    }
    const flashes = all.filter((l) => l.last - l.first < 250 && !remounts.some((r) => r.to === l.cls)).length;
    const lateShifts = film.shifts.filter((s) => s.t > lastSkeleton + 500 && s.v >= 0.01);
    return {
        skeletons: all.length,
        waves,
        settledMs: lastSkeleton,
        cls: Number(cls.toFixed(3)),
        topShifts: [...film.shifts].sort((a, b) => b.v - a.v).slice(0, 3),
        cascades: cascades.slice(0, 10),
        remounts: remounts.length,
        remountKinds: [...new Set(remounts.map((r) => r.to))],
        lingering: lingering.slice(0, 5),
        jumps: jumps.slice(0, 10),
        mismatches: mismatches.slice(0, 10),
        blankMs,
        flashes,
        lateShifts: lateShifts.slice(0, 5),
        offCentre: offCentre.slice(0, 5),
    };
}
