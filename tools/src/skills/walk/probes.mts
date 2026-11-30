// In-page probes for walk.mjs. Each probe is serialized into the page by page.evaluate, so it closes over nothing
// outside its own body and takes its project facts as one argument. A probe returns candidates, not verdicts: a judge
// reads the shot before calling one a defect.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DialogResult, ElBox, FloatingHit, ProbeResult, WalkRow } from './rows.mjs';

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
        hover: (r.hover ?? []).map(({ name, trigger, text, cut, covered }) => ({ name, trigger, text, cut, covered })),
        clicks: (r.clicks ?? []).map(({ name, kind, label, layers, dialog, opening, moved, dead, blocked, error }) => ({
            name,
            kind,
            label,
            layers: (layers ?? []).map(({ cut, covered, text }) => ({ cut, covered, text })),
            dialog,
            opening,
            moved,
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
