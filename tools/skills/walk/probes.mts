// In-page probes for walk.mts. Each probe is serialized into the page by page.evaluate, so it closes over nothing
// outside its own body and takes its project facts as one argument. A probe returns candidates, not verdicts: a judge
// reads the shot before calling one a defect.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DialogResult, ElBox, FloatingHit, ProbeResult, WalkRow } from './rows.mts';

const isRow = (v: unknown): v is WalkRow => typeof v === 'object' && v !== null && 'route' in v && typeof v.route === 'string';

/** One walk.jsonl line as a row; a line that is not a route row is an error naming it, not a crash further on. */
function parseRow(line: string): WalkRow {
    const v: unknown = JSON.parse(line);
    if (!isRow(v)) throw new Error(`walk: a line of walk.jsonl is not a route row: ${line.slice(0, 80)}`);
    return v;
}

/** The rows of a walk.jsonl text (a hand-cut file from Windows PowerShell 5.1 starts with a BOM). */
export function readRows(text: string): WalkRow[] {
    return text
        .replace(/^\uFEFF/u, '')
        .split('\n')
        .filter(Boolean)
        .map((l) => parseRow(l));
}

/**
 * Split walk.jsonl into `batch-NN.json` files, the unit one judge reads: at most `size` routes and at most `maxShots`
 * pictures, since a judge reads every picture and a full batch of click-heavy routes would not fit one context.
 */
export function writeBatches(outDir: string, jsonl: string, size: number, maxShots = 150): string[] {
    const rows = readRows(readFileSync(jsonl, 'utf8'));
    rows.sort((a, b) => a.route.localeCompare(b.route));
    const compact = (r: WalkRow): object => ({
        route: r.route,
        landed: r.landed,
        settled: r.settled,
        error: r.error,
        shots: r.shots,
        errors: r.errors,
        probes: { wide: r.probes, dark: r.probesDark, narrow: r.probesNarrow },
        custom: r.custom,
        // Flagged findings in full, advice as counts per rule: the judge confirms the flagged ones on the shot.
        // The first 20 flagged, each cut to 200 characters: a page with thousands keeps the batch readable.
        impeccable: r.impeccable === undefined ? undefined : {
            scanned: r.impeccable.scanned,
            why: r.impeccable.why,
            flaggedTotal: r.impeccable.flagged.length,
            flagged: r.impeccable.flagged.slice(0, 20).map(({ rule, selector, snippet }) => ({ rule, selector: selector.slice(0, 200), snippet: snippet.slice(0, 200) })),
            advice: Object.fromEntries(Object.entries(r.impeccable.advice).map(([k, v]) => [k, v.length])),
        },
        film: r.film,
        motion: r.motion,
        tileHover: r.tileHover,
        hoverMoves: r.hoverMoves,
        chartTooltip: r.chartTooltip,
        hover: (r.hover ?? []).map(({ name, trigger, text, cut, covered }) => ({ name, trigger, text, cut, covered })),
        clicks: (r.clicks ?? []).map(({ name, kind, label, layers, dialog, opening, moved, badgeBlink, dead, blocked, error }) => ({
            name,
            kind,
            label,
            layers: (layers ?? []).map(({ cut, covered, text }) => ({ cut, covered, text })),
            dialog,
            opening,
            moved,
            badgeBlink,
            dead,
            blocked,
            error,
        })),
    });
    const groups: WalkRow[][] = [];
    let cur: WalkRow[] = [];
    let shots = 0;
    for (const r of rows) {
        const n = (r.shots ?? []).length;
        if (cur.length > 0 && (cur.length >= size || shots + n > maxShots)) {
            groups.push(cur);
            cur = [];
            shots = 0;
        }
        cur.push(r);
        shots += n;
    }
    if (cur.length > 0) groups.push(cur);
    return groups.map((g, i) => {
        const file = join(outDir, `batch-${String(i + 1).padStart(2, '0')}.json`);
        writeFileSync(file, JSON.stringify(g.map(compact), null, 1));
        return file;
    });
}

export const slugOf = (route: string): string =>
    route
        .replace(/^\/+/u, '')
        .replace(/[^\w-]+/gu, '_')
        .slice(0, 120) || 'home';

/** Judges run at most 20 at once: a batch of ceil(routes / 20) keeps one wave; under 5 routes a judge is mostly start-up. */
export const autoBatch = (routes: number, slots = 20): number => Math.max(5, Math.ceil(routes / slots));

export interface ProbeOptions {
    pageSelector?: string | undefined;
    iconClass?: string | undefined;
    kitClasses?: readonly string[] | undefined;
}

/**
 * Geometry and text defects visible without interaction. Capped lists so one broken page cannot flood the log.
 * o = { pageSelector, iconClass, kitClasses }.
 */
export function probePage(o: ProbeOptions): ProbeResult {
    const W = innerWidth;
    const H = innerHeight;
    // The icon pattern is the person's own: compiled as written, without the `u` flag.
    const compile = (source: string, flags: string): RegExp => new RegExp(source, flags);
    const icon = compile(o.iconClass === undefined || o.iconClass === '' ? 'material-(symbols|icons)' : o.iconClass, '');
    const inner = (el: Element): string => (el instanceof HTMLElement ? el.innerText : '');
    const visible = (el: Element): DOMRect | null => {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1 || r.bottom < 0 || r.top > H || el.closest('.sr-only, .visually-hidden') !== null) return null;
        const s = getComputedStyle(el);
        return s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0 ? null : r;
    };
    // An SVG element's className is an object, not a string: read the attribute then.
    const cls = (el: Element): string => {
        const c: unknown = el.className;
        return typeof c === 'string' ? c : (el.getAttribute('class') ?? '');
    };
    // The visible words of a control: its text, else its aria-label.
    const words = (el: Element): string => (inner(el) || (el.getAttribute('aria-label') ?? '')).trim().replace(/\s+/gu, ' ');
    const label = (el: Element): string => {
        const c = cls(el).split(/\s+/u).filter(Boolean).slice(0, 2).join('.');
        const text = words(el).slice(0, 50);
        return `${el.tagName.toLowerCase()}${c ? '.' + c : ''}${text ? ` "${text}"` : ''}`;
    };
    const box = (r: DOMRect): ElBox => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
    const out: ProbeResult = {
        hscroll: null,
        clipped: [],
        overlaps: [],
        rowHeights: [],
        offscreen: [],
        badText: [],
        brokenImg: [],
        tiny: [],
        buttonHeights: [],
        unevenGaps: [],
        rowDrift: [],
        spill: [],
        duplicates: [],
    };

    const se = document.scrollingElement ?? document.documentElement;
    if (se.scrollWidth > se.clientWidth + 1) out.hscroll = { scrollWidth: se.scrollWidth, clientWidth: se.clientWidth };

    for (const el of document.querySelectorAll('body *')) {
        if (out.clipped.length >= 15) break;
        if (icon.test(cls(el)) || el.childNodes.length === 0 || ![...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')) continue;
        const r = visible(el);
        if (r === null) continue;
        const s = getComputedStyle(el);
        const hidesX = /hidden|clip/u.test(s.overflowX) && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
        const hidesY = /hidden|clip/u.test(s.overflowY) && !/\d/u.test(s.webkitLineClamp || '') && el.scrollHeight > el.clientHeight + 2;
        if (hidesX || hidesY) out.clipped.push({ el: label(el), box: box(r), axis: hidesX ? 'x' : 'y' });
    }

    const interactive: Array<{ el: Element; r: DOMRect }> = [];
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role="button"], [role="tab"], [role="checkbox"], [role="switch"]')) {
        const r = visible(el);
        if (r !== null) interactive.push({ el, r });
    }
    for (const { el, r } of interactive) {
        // Only a control cut by the edge: one wholly past it sits in a closed off-canvas drawer.
        if (out.offscreen.length < 10 && ((r.right > W + 1 && r.left < W) || (r.left < -1 && r.right > 0))) out.offscreen.push({ el: label(el), box: box(r) });
        if (out.tiny.length < 10 && (r.width < 16 || r.height < 16) && el.tagName !== 'INPUT') out.tiny.push({ el: label(el), box: box(r) });
        const atCenter = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (out.overlaps.length < 10 && atCenter !== null && !el.contains(atCenter) && !atCenter.contains(el) && r.top >= 0 && r.bottom <= H && r.left >= 0 && r.right <= W) {
            const cover = atCenter.closest('[class]') ?? atCenter;
            if (!/scrim|overlay|backdrop|tooltip|hint/iu.test(cls(cover))) out.overlaps.push({ el: label(el), coveredBy: label(cover), box: box(r) });
        }
    }

    const rows = new Map<string, Array<{ el: Element; r: DOMRect }>>();
    const parentIds = new Map<Element | null, number>();
    for (const { el, r } of interactive) {
        if (el.tagName !== 'BUTTON' || inner(el).trim() === '') continue;
        const p = el.parentElement;
        let pid = parentIds.get(p);
        if (pid === undefined) {
            pid = parentIds.size;
            parentIds.set(p, pid);
        }
        const key = `${pid}:${Math.round(r.top + r.height / 2)}`;
        const row = rows.get(key) ?? [];
        rows.set(key, row);
        row.push({ el, r });
    }
    for (const group of rows.values()) {
        const hs = [...new Set(group.map((g) => Math.round(g.r.height)))];
        if (group.length > 1 && hs.length > 1 && Math.max(...hs) - Math.min(...hs) > 2 && out.rowHeights.length < 8)
            out.rowHeights.push({ heights: hs, buttons: group.map((g) => label(g.el)).slice(0, 5) });
    }

    const bad =
        /\b(undefined|null|NaN|Invalid Date|\[object Object\])\b|\{\{|\}\}|\bTODO\b|lorem ipsum|\b[a-z]+(?:_[a-z]+){2,}\b|\b[a-z]+\.[a-z]+\.[a-z_]+\b|^\s*\{\s*"(error|message|status|code)"/u;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null && out.badText.length < 12; n = walker.nextNode()) {
        const host = n.parentElement;
        const full = n.textContent ?? '';
        const t = full.trim();
        if (host === null || t === '' || t.length > 300 || icon.test(cls(host)) || host.closest('script, style, code, pre, textarea, input') !== null) continue;
        const m = bad.exec(t);
        const doubled = /\S {2,}\S/u.test(full) && getComputedStyle(host).whiteSpace.startsWith('pre');
        if ((m !== null || doubled) && visible(host) !== null) out.badText.push({ text: t.slice(0, 120), match: m ? m[0] : 'double space', el: label(host) });
    }

    for (const img of document.images) if (out.brokenImg.length < 8 && img.complete && img.naturalWidth === 0 && visible(img) !== null) out.brokenImg.push(img.currentSrc.slice(0, 160));

    out.buttonHeights = [...new Set(interactive.filter((x) => x.el.tagName === 'BUTTON' && inner(x.el).trim() !== '').map((x) => Math.round(x.r.height)))].sort((a, b) => a - b);

    const pageBox = document.querySelector(o.pageSelector === undefined || o.pageSelector === '' ? 'body' : o.pageSelector) ?? document.body;
    for (const parent of pageBox.querySelectorAll('*')) {
        if (out.unevenGaps.length >= 8) break;
        const kids: Array<{ c: Element; r: DOMRect }> = [];
        for (const c of parent.children) {
            const r = visible(c);
            if (r !== null && r.height > 8) kids.push({ c, r });
        }
        const first = kids[0];
        if (first === undefined || kids.length < 3 || parent.closest('tbody, table, [role="row"], svg') !== null) continue;
        let stacked = true;
        const gaps: number[] = [];
        for (let i = 1; i < kids.length; i++) {
            const cur = kids[i];
            const prev = kids[i - 1];
            if (cur === undefined || prev === undefined) break;
            const g = cur.r.top - prev.r.bottom;
            if (g < -1 || Math.abs(cur.r.left - first.r.left) > 2) stacked = false;
            gaps.push(Math.round(g));
        }
        if (stacked && Math.max(...gaps) - Math.min(...gaps) > 4 && Math.max(...gaps) < 64) out.unevenGaps.push({ el: label(parent), gaps: gaps.slice(0, 8) });
    }
    for (const body of pageBox.querySelectorAll('tbody')) {
        const hs: number[] = [];
        for (const tr of body.children) {
            const r = visible(tr);
            if (r !== null) hs.push(Math.round(r.height));
        }
        if (hs.length > 2 && Math.max(...hs) - Math.min(...hs) > 2 && out.rowDrift.length < 5) out.rowDrift.push({ el: label(body.closest('table') ?? body), heights: [...new Set(hs)].slice(0, 6) });
    }
    for (const el of pageBox.querySelectorAll('*')) {
        if (out.spill.length >= 6) break;
        const s = getComputedStyle(el);
        if (s.maxHeight === 'none' || !/visible/u.test(s.overflowY) || el.scrollHeight <= el.clientHeight + 2 || visible(el) === null) continue;
        out.spill.push({ el: label(el), maxHeight: s.maxHeight, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });
    }
    const byText = new Map<string, number>();
    for (const { el } of interactive) {
        if (el.tagName !== 'BUTTON' || el.closest('tbody, [role="row"], [role="tablist"], nav') !== null) continue;
        const t = words(el);
        if (t.length >= 2) byText.set(t, (byText.get(t) ?? 0) + 1);
    }
    // Two or three copies of one labelled control; more is a repeated row, and icon-ligature-only labels are not words.
    for (const [text, n] of byText) if (n > 1 && n <= 3 && !/^[a-z_\s]+$/u.test(text) && out.duplicates.length < 6) out.duplicates.push({ text: text.slice(0, 40), n });

    const px = (v: string): number => parseFloat(v) || 0;
    const clear = (c: string): boolean => c === '' || c === 'transparent' || /rgba\([^)]*,\s*0\)$/u.test(c);
    // Draws a fill or a border: what a person reads as the edge of a block.
    const paints = (s: CSSStyleDeclaration): boolean =>
        !clear(s.backgroundColor) ||
        s.backgroundImage !== 'none' ||
        ([[s.borderTopStyle, s.borderTopWidth], [s.borderRightStyle, s.borderRightWidth], [s.borderBottomStyle, s.borderBottomWidth], [s.borderLeftStyle, s.borderLeftWidth]] as const).some(([st, w]) => st !== 'none' && px(w) > 0);
    const notInRows = (el: Element): boolean => el.closest('tbody, table, [role="row"], [role="dialog"], [role="listbox"], [role="menu"], svg') === null;

    // Scrollers: a second track beside the outer one, a track kept for nothing, a few px of scroll, a track too thin to grab.
    const doubleScroll: NonNullable<ProbeResult['doubleScroll']> = [];
    out.doubleScroll = doubleScroll;
    const scrollers: Array<{ el: Element; r: DOMRect; track: number; range: number }> = [];
    for (const el of document.querySelectorAll('body *')) {
        const s = getComputedStyle(el);
        if (!/auto|scroll/u.test(s.overflowY) || !(el instanceof HTMLElement)) continue;
        const r = visible(el);
        // Past the side edges: a closed off-canvas drawer's body, not a scroller anyone sees.
        if (r === null || r.width < 40 || r.height < 40 || r.left >= W - 1 || r.right <= 1) continue;
        scrollers.push({ el, r, track: Math.round(el.offsetWidth - el.clientWidth - px(s.borderLeftWidth) - px(s.borderRightWidth)), range: el.scrollHeight - el.clientHeight });
    }
    for (const sc of scrollers) {
        if (doubleScroll.length >= 8) break;
        if (!pageBox.contains(sc.el) || !notInRows(sc.el)) continue;
        const base = { el: label(sc.el), track: sc.track, range: sc.range };
        if (sc.range > 0 && sc.range <= 8) doubleScroll.push({ ...base, why: 'nothing' });
        else if (sc.track > 0 && sc.range <= 0) doubleScroll.push({ ...base, why: 'idle' });
        else if (sc.range > 8 && sc.track > 0 && sc.track < 6) doubleScroll.push({ ...base, why: 'thin' });
        // Both reach the same right side and both scroll or keep a track: two strips stand side by side. A track of 0 is
        // the headless window's overlay scrollbar; a person on Windows sees a classic one there.
        const outer = sc.track > 0 || sc.range > 8 ? scrollers.find((up) => up !== sc && up.el.contains(sc.el) && (up.track > 0 || up.range > 8) && sc.r.right >= up.r.right - up.track - 48) : undefined;
        if (outer !== undefined) doubleScroll.push({ ...base, why: 'nested', outer: label(outer.el) });
    }

    // The box a block draws: the union of its painted descendants down 3 levels, or null when it draws none.
    const drawn = (el: Element): { left: number; right: number } | null => {
        let left = Infinity;
        let right = -Infinity;
        let level: Element[] = [el];
        for (let d = 0; d < 4 && level.length > 0; d++) {
            const next: Element[] = [];
            for (const e of level) {
                const r = visible(e);
                if (r === null) continue;
                if (r.width >= 24 && r.height >= 16 && paints(getComputedStyle(e))) {
                    left = Math.min(left, r.left);
                    right = Math.max(right, r.right);
                }
                if (next.length < 200) next.push(...e.children);
            }
            level = next;
        }
        return right > left ? { left, right } : null;
    };
    const rightSteps: NonNullable<ProbeResult['rightSteps']> = [];
    out.rightSteps = rightSteps;
    for (const parent of [pageBox, ...pageBox.querySelectorAll('*')]) {
        if (rightSteps.length >= 6) break;
        const pr = visible(parent);
        // A closed off-canvas drawer sits past the right edge: its blocks are not on screen to step.
        if (pr === null || pr.width < 300 || pr.left < -1 || pr.right > W + 1 || parent.children.length < 2 || !notInRows(parent)) continue;
        const kids = [...parent.children].flatMap((c) => {
            const r = visible(c);
            return r !== null && r.width >= 200 && r.height >= 24 ? [{ c, r }] : [];
        });
        if (kids.length < 2 || kids.some((k, i) => i > 0 && k.r.top < (kids[i - 1]?.r.bottom ?? 0) - 1)) continue;
        const boxes = kids.flatMap((k) => drawn(k.c) ?? []);
        if (boxes.length < 2) continue;
        const lefts = boxes.map((b) => b.left);
        const rights = boxes.map((b) => Math.round(b.right));
        const spread = Math.max(...rights) - Math.min(...rights);
        if (Math.max(...lefts) - Math.min(...lefts) <= 2 && spread >= 3 && spread <= 32) rightSteps.push({ el: label(parent), rights });
    }

    // Clickable icons in one row (a card header's tools): the glyphs of one row are one size.
    const iconSizes: NonNullable<ProbeResult['iconSizes']> = [];
    out.iconSizes = iconSizes;
    const glyphs: Array<{ host: Element; r: DOMRect; size: number; name: string }> = [];
    for (const el of pageBox.querySelectorAll('svg, [class]')) {
        const isFont = icon.test(cls(el));
        if ((!isFont && el.tagName.toLowerCase() !== 'svg') || el.parentElement?.closest('svg') || !notInRows(el)) continue;
        const r = visible(el);
        if (r === null || r.width < 8 || r.width > 48) continue;
        // Only an icon that is the whole of a clickable thing: an icon beside a word is sized to the word.
        // A pointer cursor counts only when the icon sets it: one inherited from a clickable row makes every glyph look clickable.
        const ownPointer = getComputedStyle(el).cursor === 'pointer' && el.parentElement !== null && getComputedStyle(el.parentElement).cursor !== 'pointer';
        const host = el.closest('button, a[href], [role="button"], [tabindex]') ?? (ownPointer ? el : null);
        if (host === null || inner(host).replace(inner(el), '').trim() !== '') continue;
        glyphs.push({ host, r, size: Math.round((isFont ? px(getComputedStyle(el).fontSize) : Math.max(r.width, r.height)) * 2) / 2, name: (isFont ? inner(el) : 'svg').trim().slice(0, 20) });
    }
    const iconRows = new Map<Element, typeof glyphs>();
    for (const g of glyphs)
        for (let a = g.host.parentElement, d = 0; a !== null && d < 3; a = a.parentElement, d++) {
            const s = getComputedStyle(a);
            if (!/flex/u.test(s.display) || s.flexDirection.startsWith('column')) continue;
            iconRows.set(a, [...(iconRows.get(a) ?? []), g]);
            break;
        }
    for (const [row, list] of iconRows) {
        const first = list[0];
        if (first === undefined || list.length < 2 || iconSizes.length >= 6 || list.some((g) => Math.abs(g.r.top + g.r.height / 2 - (first.r.top + first.r.height / 2)) > 4)) continue;
        const sizes = list.map((g) => g.size);
        if (Math.max(...sizes) - Math.min(...sizes) > 1) iconSizes.push({ el: label(row), sizes, icons: list.map((g) => g.name) });
    }

    // Short cards (KPI tiles, at any width: a wide one drew 41px over its title and 25px under): the content's top gap
    // matches its bottom gap, and the card cuts nothing.
    // Not content: a control pinned out of flow into the card's padding (a corner ⓘ ⋯ cluster). An out-of-flow layer that
    // sits inside the content box (a tag editor's chip layer) is still read: a person sees it as part of the block.
    const pinned = (e: Element, card: Element, cr: DOMRect, cs: CSSStyleDeclaration): boolean => {
        let a: Element | null = e;
        while (a !== null && a !== card && !/absolute|fixed/u.test(getComputedStyle(a).position)) a = a.parentElement;
        if (a === null || a === card) return false;
        const er = e.getBoundingClientRect();
        return er.top < cr.top + px(cs.borderTopWidth) + px(cs.paddingTop) - 1 || er.bottom > cr.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom) + 1;
    };
    // A row that stretches its cards to one height on purpose leaves the shorter ones an empty bottom; with the content at
    // the top edge that is the row's layout, not the card's. Stretched = the card shrinks when it may sit at its own height.
    const stretched = (card: HTMLElement, height: number): boolean => {
        const was = card.style.alignSelf;
        card.style.alignSelf = 'start';
        const own = card.getBoundingClientRect().height;
        card.style.alignSelf = was;
        return own < height - 1;
    };
    const cardFit: NonNullable<ProbeResult['cardFit']> = [];
    out.cardFit = cardFit;
    for (const card of pageBox.querySelectorAll('*')) {
        if (cardFit.length >= 6) break;
        const r = visible(card);
        // A card cut by the fold is read whole or not at all: its lower half is not in view to measure.
        if (r === null || r.top < 0 || r.bottom > H || r.width < 120 || r.height < 60 || r.height > 200 || !notInRows(card) || card.matches('button, a, input, select, textarea, label')) continue;
        const s = getComputedStyle(card);
        if (!paints(s) || px(s.borderTopLeftRadius) === 0) continue;
        let top = Infinity;
        let bottom = -Infinity;
        for (const e of card.querySelectorAll('*')) {
            const er = visible(e);
            if (er === null || e.parentElement?.closest('svg') || pinned(e, card, r, s)) continue;
            const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
            let edge: [number, number] | null = ownText || e.matches('img, svg, canvas') ? [er.top, er.bottom] : null;
            // A painted box is drawn content by what it paints: a fill or a frame is its whole box (a loading bar, a bordered
            // choice), a lone hairline only itself (a row's top rule says nothing about the row's empty padding).
            const es = getComputedStyle(e);
            const pseudoFill = (which: string): boolean => {
                const ps = getComputedStyle(e, which);
                return ps.content !== 'none' && ps.content !== 'normal' && !clear(ps.backgroundColor);
            };
            // A fill painted by a pseudo-element counts too: a skeleton bar pulses its ::after, the element stays clear.
            if (edge === null && (!clear(es.backgroundColor) || pseudoFill('::after') || pseudoFill('::before'))) edge = [er.top, er.bottom];
            else if (edge === null && paints(es)) {
                const t = es.borderTopStyle !== 'none' ? px(es.borderTopWidth) : 0;
                const b = es.borderBottomStyle !== 'none' ? px(es.borderBottomWidth) : 0;
                const sides = (es.borderLeftStyle !== 'none' && px(es.borderLeftWidth) > 0) || (es.borderRightStyle !== 'none' && px(es.borderRightWidth) > 0);
                edge = sides || es.backgroundImage !== 'none' ? [er.top, er.bottom] : t > 0 ? [er.top, b > 0 ? er.bottom : er.top + t] : b > 0 ? [er.bottom - b, er.bottom] : null;
            }
            if (edge === null) continue;
            top = Math.min(top, edge[0]);
            bottom = Math.max(bottom, edge[1]);
        }
        if (bottom <= top) continue;
        const gapTop = Math.round(top - r.top - px(s.borderTopWidth));
        const gapBottom = Math.round(r.bottom - px(s.borderBottomWidth) - bottom);
        const base = { el: label(card), top: gapTop, bottom: gapBottom };
        // Unequal padding is a fault only when it shows: a card may give back the padding of a last row it holds.
        if (/hidden|clip/u.test(s.overflowY) && gapBottom < -1) cardFit.push({ ...base, why: 'clipped' });
        else if (Math.abs(gapTop - gapBottom) > 6 && !(gapTop - px(s.paddingTop) <= 2 && card instanceof HTMLElement && stretched(card, r.height)))
            cardFit.push({ ...base, why: Math.abs(px(s.paddingTop) - px(s.paddingBottom)) > 4 ? 'padding' : 'uneven' });
    }

    // A round mark drawn as an oval: radius at least half its shorter side, a fill or frame of its own, sides >1px apart
    // (Pulse step icons at 13.88 x 16.88, owner 2026-12-07 «они не круглые»). A text pill may run wide, never tall.
    const ovalMarks: NonNullable<ProbeResult['ovalMarks']> = [];
    out.ovalMarks = ovalMarks;
    const rem = px(getComputedStyle(document.documentElement).fontSize) || 16;
    for (const el of document.body.querySelectorAll('*')) {
        if (ovalMarks.length >= 6) break;
        const r = visible(el);
        if (r === null || r.width < 6 || r.height < 6 || r.right < 0 || r.left > W || Math.abs(r.width - r.height) <= 1) continue;
        const s = getComputedStyle(el);
        const radius = s.borderTopLeftRadius.endsWith('%') ? (parseFloat(s.borderTopLeftRadius) >= 50 ? Infinity : 0) : px(s.borderTopLeftRadius);
        const short = Math.min(r.width, r.height);
        if (radius < short / 2 - 0.5 || Math.max(r.width, r.height) / short > 1.5 || !paints(s)) continue;
        const ps = el.parentElement === null ? null : getComputedStyle(el.parentElement);
        if (ps !== null && ps.backgroundColor === s.backgroundColor && s.backgroundImage === 'none' && !/solid|dashed|dotted|double/u.test(s.borderTopStyle)) continue;
        const glyphText = [...el.querySelectorAll('*')].concat(el).filter((g) => icon.test(cls(g))).map((g) => g.textContent ?? '').join('');
        const text = (el.textContent ?? '').replace(glyphText, '').trim();
        const wide = r.width > r.height;
        if (text !== '' && (wide || Math.max(r.width, r.height) >= 2.5 * rem)) continue;
        ovalMarks.push({ el: label(el), w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 });
    }

    // Controls drawn by hand next to the project's own kit: only when the config names the kit's root classes.
    const kit = o.kitClasses ?? [];
    if (kit.length > 0) {
        const handmade: string[] = [];
        out.handmade = handmade;
        const fromKit = (el: Element): boolean => {
            for (let e: Element | null = el, i = 0; e !== null && i < 5; e = e.parentElement, i++) {
                const here = e;
                if (kit.some((k) => here.classList.contains(k))) return true;
            }
            return false;
        };
        for (const { el } of interactive) {
            if (handmade.length >= 10) break;
            if (!pageBox.contains(el) || el.tagName === 'A' || !el.matches('button, select, [role="button"]') || fromKit(el)) continue;
            handmade.push(label(el));
        }
    }
    return out;
}

/**
 * After a hover: floating layers that appeared (tooltip, menu, popover) and whether each is cut by the viewport or covered.
 * `mark` = true tags the layers already on screen before any hover, so later calls report only what a hover opened.
 */
export function probeFloating(mark: boolean): FloatingHit[] {
    const found: FloatingHit[] = [];
    const layers =
        '[role=tooltip],[role=menu],[role=listbox],[role=dialog],[class*="tip"],[class*="hint"],[class*="popover"],[class*="menu"],[class*="dropdown"],[class*="popper"],[class*="floating"]';
    for (const el of document.querySelectorAll(layers)) {
        if (el.hasAttribute('data-walk-base')) continue;
        const s = getComputedStyle(el);
        if (!/fixed|absolute/u.test(s.position) || s.zIndex === 'auto' || Number(s.opacity) === 0 || s.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || r.width > innerWidth * 0.9) continue;
        if (mark) {
            el.setAttribute('data-walk-base', '');
            continue;
        }
        if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue;
        const cut = r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
        // elementFromPoint skips pointer-events:none layers (most tooltips), so lift that for the one read.
        const pe = el.style.pointerEvents;
        el.style.pointerEvents = 'auto';
        const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
        el.style.pointerEvents = pe;
        found.push({
            el: `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}`,
            text: (el instanceof HTMLElement ? el.innerText : '').trim().slice(0, 80),
            box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
            cut,
            covered: top !== null && !el.contains(top),
            zIndex: s.zIndex,
        });
        if (found.length >= 3) break;
    }
    return found;
}

/**
 * The open dialog's box and its close controls: the close is an icon inside the card, never a "Close" text button or an X
 * outside it; the scrim is tinted, not near-black. Only closers on screen in the dialog's own layer (its full-window fixed
 * ancestor, else the dialog) count: a page's own "Close menu" toggle or a parked off-screen panel's X is not the popup's.
 */
export function probeDialog(): DialogResult | null {
    const inner = (el: Element): string => (el instanceof HTMLElement ? el.innerText : '');
    const node = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].find((x) => x.getBoundingClientRect().width > 20 && x.getBoundingClientRect().height > 20);
    if (node === undefined) return null;
    const d = node.getBoundingClientRect();
    const inside = (r: DOMRect): boolean => r.left >= d.left - 1 && r.right <= d.right + 1 && r.top >= d.top - 1 && r.bottom <= d.bottom + 1;
    let host: Element = node;
    for (let p = node.parentElement; p !== null && p !== document.body; p = p.parentElement) {
        const r = p.getBoundingClientRect();
        if (getComputedStyle(p).position === 'fixed' && r.width >= innerWidth - 2 && r.height >= innerHeight - 2) {
            host = p;
            break;
        }
    }
    const closers = [...host.querySelectorAll('button, [role="button"]')].filter((b) => {
        const r = b.getBoundingClientRect();
        const shown = r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
        return shown && (/^(close|×|✕)$/iu.test(inner(b).trim()) || /close/iu.test(b.getAttribute('aria-label') ?? ''));
    });
    const black = [...document.querySelectorAll('body *')].some((x) => {
        const s = getComputedStyle(x);
        const r = x.getBoundingClientRect();
        const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/u.exec(s.backgroundColor);
        return s.position === 'fixed' && r.width >= innerWidth - 2 && r.height >= innerHeight - 2 && m !== null && Number(m[1]) < 40 && Number(m[2]) < 40 && Number(m[3]) < 40 && (m[4] === undefined ? 1 : Number(m[4])) >= 0.5;
    });
    return {
        x: Math.round(d.x),
        y: Math.round(d.y),
        w: Math.round(d.width),
        h: Math.round(d.height),
        cut: d.left < 0 || d.top < 0 || d.right > innerWidth || d.bottom > innerHeight,
        closeOutside: closers.some((b) => !inside(b.getBoundingClientRect())),
        textClose: closers.some((b) => /^close$/iu.test(inner(b).trim())),
        noClose: !closers.some((b) => inside(b.getBoundingClientRect())),
        blackScrim: black,
    };
}

interface RowWatch {
    stop: boolean;
    row: Element;
    label: string;
    pins: Element[];
    at: Array<[number, number]>;
    max: Array<[number, number]>;
    rowH: number;
    rowW: number;
    rowChange: number;
    tablist: Element | null;
    was: Array<string | null>;
    names: string[];
    gone: number[];
}

declare global {
    interface Window {
        walkRowWatch?: RowWatch | undefined;
    }
}

/**
 * Before a tab or panel click: the row the clicked control stands in (its tablist, climbed while the parent stays one
 * row tall) and every leaf in it are pinned, then each animation frame records how far each moved and how tall the row
 * got, and which tab counts (a number before the click) showed no number. Frames, not one read after: a badge that
 * blinks to a placeholder or a row that jumps and comes back is gone by the time the page is still.
 */
export function watchRow(o: { clickId: string }): void {
    const clicked = document.querySelector(`[data-walk-click="${o.clickId}"]`);
    if (clicked === null) return;
    const start = clicked.closest('[role="tablist"]') ?? clicked;
    const h0 = start.getBoundingClientRect().height;
    let row: Element = start;
    for (let i = 0, p = start.parentElement; p !== null && p !== document.body && i < 4; p = p.parentElement, i++) {
        if (p.getBoundingClientRect().height > h0 * 2.5 + 8) break;
        row = p;
    }
    // A text-less layer laid over the row (a sliding selection marker, a focus ring) moves by design, and so do the shapes
    // inside an animated illustration: an svg is pinned as one leaf.
    const pins = [...row.querySelectorAll('*')]
        .filter((e) => {
            const r = e.getBoundingClientRect();
            const s = getComputedStyle(e);
            const leaf = e.tagName.toLowerCase() === 'svg' || (e.children.length === 0 && e.parentElement?.closest('svg') == null);
            return leaf && r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && !(/absolute|fixed/u.test(s.position) && (e.textContent ?? '').trim() === '');
        })
        .slice(0, 40);
    const num = /^\d[\d,.\s]*\+?$/u;
    const count = (tab: Element): string | null => {
        const w = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n !== null; n = w.nextNode()) {
            const t = (n.textContent ?? '').trim();
            const host = n.parentElement;
            if (num.test(t) && host !== null && host.getBoundingClientRect().width > 0 && getComputedStyle(host).visibility !== 'hidden') return t;
        }
        return null;
    };
    const tablist = start.matches('[role="tablist"]') ? start : null;
    const tabs = tablist === null ? [] : [...tablist.querySelectorAll('[role="tab"]')];
    const c = (row.getAttribute('class') ?? '').split(/\s+/u).filter(Boolean).slice(0, 2).join('.');
    const w: RowWatch = {
        stop: false,
        row,
        label: `${row.tagName.toLowerCase()}${c ? '.' + c : ''}`,
        pins,
        at: pins.map((e): [number, number] => [e.getBoundingClientRect().x, e.getBoundingClientRect().y]),
        max: pins.map((): [number, number] => [0, 0]),
        rowH: row.getBoundingClientRect().height,
        rowW: row.getBoundingClientRect().width,
        rowChange: 0,
        tablist,
        was: tabs.map(count),
        names: tabs.map((t) => (t instanceof HTMLElement ? t.innerText : '').replace(/\s+/gu, ' ').trim().slice(0, 30)),
        gone: tabs.map(() => 0),
    };
    window.walkRowWatch = w;
    const t0 = performance.now();
    const frame = (): void => {
        if (w.stop || performance.now() - t0 > 4000) return;
        w.pins.forEach((e, i) => {
            const a = w.at[i];
            const m = w.max[i];
            if (!e.isConnected || a === undefined || m === undefined) return;
            const r = e.getBoundingClientRect();
            if (Math.hypot(r.x - a[0], r.y - a[1]) > Math.hypot(m[0], m[1])) w.max[i] = [r.x - a[0], r.y - a[1]];
        });
        if (w.row.isConnected) {
            const dh = w.row.getBoundingClientRect().height - w.rowH;
            if (Math.abs(dh) > Math.abs(w.rowChange)) w.rowChange = dh;
        }
        if (w.tablist?.isConnected === true)
            [...w.tablist.querySelectorAll('[role="tab"]')].forEach((t, i) => {
                if (w.was[i] != null && count(t) === null) w.gone[i] = (w.gone[i] ?? 0) + 1;
            });
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
}

/** Stops watchRow and reports: leaves that moved over 2 px at their furthest, the row's height change, the blinked counts. */
export function readRow(): { moved: Array<{ el: string; dx: number; dy: number }>; rowChange: number; rowWidthChange: number; row: string; blinks: Array<{ tab: string; was: string; frames: number }> } | null {
    const w = window.walkRowWatch;
    if (w === undefined) return null;
    w.stop = true;
    window.walkRowWatch = undefined;
    const moved: Array<{ el: string; dx: number; dy: number }> = [];
    w.pins.forEach((e, i) => {
        const m = w.max[i];
        if (m === undefined || Math.hypot(m[0], m[1]) <= 2 || moved.length >= 10) return;
        const text = (e.textContent ?? '').trim().slice(0, 30);
        moved.push({ el: `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}${text ? ` "${text}"` : ''}`, dx: Math.round(m[0]), dy: Math.round(m[1]) });
    });
    const blinks = w.gone.flatMap((n, i) => (n > 0 ? [{ tab: w.names[i] ?? '', was: w.was[i] ?? '', frames: n }] : []));
    const rowWidthChange = w.row.isConnected ? Math.round(w.row.getBoundingClientRect().width - w.rowW) : 0;
    return { moved, rowChange: Math.round(w.rowChange), rowWidthChange, row: w.label, blinks };
}

/**
 * Marks up to `max` controls inside `root` for a hover each (data-walk-hov), those in view first, then those below the
 * fold (a card header's tools often sit there), and returns how many.
 */
export function markHoverTargets(o: { root: string; max: number }): number {
    for (const x of document.querySelectorAll('[data-walk-hov]')) x.removeAttribute('data-walk-hov');
    let n = 0;
    const all = [...document.querySelectorAll(`:is(${o.root}) :is(button, a[href], [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"]))`)];
    for (const inView of [true, false])
        for (const el of all) {
            if (n >= o.max) return n;
            const r = el.getBoundingClientRect();
            const disabled = 'disabled' in el && Boolean(el.disabled);
            const shown = r.top >= 0 && r.bottom <= innerHeight;
            if (shown !== inView || disabled || r.width < 8 || r.height < 8 || r.width > 600 || el.closest('[data-walk-hov]') !== null || el.querySelector('[data-walk-hov]') !== null) continue;
            el.setAttribute('data-walk-hov', String(n++));
        }
    return n;
}

declare global {
    interface Window {
        walkScroll?: Array<[Element, number]> | undefined;
    }
}

/** Keeps every scroll position, so a hover below the fold does not leave the page scrolled for the clicks after it. */
export function saveScroll(): void {
    window.walkScroll = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight).map((e): [Element, number] => [e, e.scrollTop]);
}

export function restoreScroll(): void {
    for (const [e, top] of window.walkScroll ?? []) e.scrollTop = top;
    window.walkScroll = undefined;
}

/** The boxes of a marked control and its first 8 descendants, with names, for a before/after hover comparison. */
export function lookHover(id: string): Array<{ part: string; x: number; y: number; w: number; h: number }> {
    const el = document.querySelector(`[data-walk-hov="${id}"]`);
    if (el === null) return [];
    return [el, ...[...el.querySelectorAll('*')].slice(0, 8)].map((e, i) => {
        const r = e.getBoundingClientRect();
        const c = (e.getAttribute('class') ?? '').split(/\s+/u)[0] ?? '';
        const text = i === 0 ? ((e instanceof HTMLElement ? e.innerText : '') || (e.getAttribute('aria-label') ?? '')).trim().replace(/\s+/gu, ' ').slice(0, 30) : '';
        return { part: `${e.tagName.toLowerCase()}${c ? '.' + c : ''}${text ? ` "${text}"` : ''}`, x: r.x, y: r.y, w: r.width, h: r.height };
    });
}

/** Marks every positioned layer now painted, so `newLayers` lists only what a later hover put up. */
export function markLayers(): void {
    for (const el of document.querySelectorAll('body *')) {
        el.removeAttribute('data-walk-tipbase');
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        // Only what is painted now: a tooltip kept mounted but hidden (display none) counts once a hover shows it.
        if (/fixed|absolute/u.test(s.position) && r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) !== 0) el.setAttribute('data-walk-tipbase', '');
    }
}

/** Positioned layers painted now that were not marked: a tooltip, wherever the app mounts it and whatever it is called. */
export function newLayers(): string[] {
    const out: string[] = [];
    for (const el of document.querySelectorAll('body *')) {
        if (el.hasAttribute('data-walk-tipbase') || el.closest('svg') !== null) continue;
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (!/fixed|absolute/u.test(s.position) || r.width < 30 || r.height < 16 || s.visibility === 'hidden' || Number(s.opacity) === 0 || s.display === 'none') continue;
        if ((el instanceof HTMLElement ? el.innerText : '').trim() === '') continue;
        out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}`);
        if (out.length >= 3) break;
    }
    return out;
}

/** Marks the two largest charts of the page (svg or canvas, 200x100 or more, in view or below it) as data-walk-chart; returns their labels. */
export function markCharts(root: string): string[] {
    for (const x of document.querySelectorAll('[data-walk-chart]')) x.removeAttribute('data-walk-chart');
    const found = [...document.querySelectorAll(`:is(${root}) :is(svg, canvas)`)]
        .filter((el) => {
            const r = el.getBoundingClientRect();
            // A loader's or an empty state's drawing is no chart: it has no data marks to hover.
            const decor = el.closest('[class*="loader"], [class*="spinner"], [class*="skeleton"], [class*="illo"], [aria-busy="true"]') !== null;
            return !decor && el.parentElement?.closest('svg, button, a') == null && r.width >= 200 && r.height >= 100;
        })
        .sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)
        .slice(0, 2);
    return found.map((el, i) => {
        el.setAttribute('data-walk-chart', String(i));
        const host = el.parentElement ?? el;
        return `${el.tagName.toLowerCase()} in ${host.tagName.toLowerCase()}.${(host.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}`;
    });
}
