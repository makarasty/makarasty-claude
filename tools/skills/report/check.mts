#!/usr/bin/env node
// The automatic check of every page report.mts builds, run before the owner sees it (owner, 2026-12-02: «почему эти все баги
// не ищутся автоматически?»; 2026-12-10: the page runtime is page.ts, so this file was rewritten for its DOM). It finds the
// questions, viewers, options and clips from the DOM, never by number, so it fits any page.
// Per page and width: horizontal scroll, anything sticking out, a console error, broken media, a glyph off the centre of
// its badge or button, text over text, a mark off its picture or with no legend line, option columns that are not one
// grid, and the page again with storage blocked. Per viewer (desktop widths): every enabled mode renders and a disabled
// one says why; marks show in every mode with a picture and the Marks switch hides them everywhere; a pick, Marks, a
// comment, Details, the Left/Right tabs and the case tabs move nothing; full screen opens with one click, covers the
// window and closes on Esc, on the same button and on an empty-space click, never after a curtain drag; clips play within
// 0.15 s of the clock, a timeline drag pauses at the release point, rapid clicks end in the last pressed state.
// Per page: the copied answers, a comment or Skip as an answer, a reload that keeps them, and no Cyrillic in the page's own
// labels (the chats' questions and options keep their language; owner 2026-12-10: the page UI is English).
// Usage: node check.mts <page.html>... [--widths 2560x1440,1920x1080,1440x900,1280x800,390x844] [--shots <dir>]
// Playwright is not a plugin dependency: it is taken from the current project (or a folder one level down), from
// REPORT_PLAYWRIGHT (a folder with its node_modules), or from <CLAUDE_CONFIG_DIR or ~/.claude>/makarasty/walk-deps;
// Chromium from REPORT_CHROMIUM, else AGENT_BROWSER_EXECUTABLE_PATH (the agents' browser), else a headless shell or
// Chromium in the ms-playwright cache (the headless shell first:
// the full chromium-1255 chrome.exe does not start on the owner's machine). REPORT_CHECK_JOBS (default 3) is how many
// page-and-width runs share the browser.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dayPages, nameProblem, onDesktop } from './day.mts';
import { launchOptions } from '../lib/helium.mts';
import type { LaunchOptions } from '../lib/helium.mts';
import { join, resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

/** What the page reports about itself; judge() turns it into failures. */
export interface Facts {
  readonly scroll: [number, number];
  readonly bar: { height: number; lines: number; overlap: boolean } | null;
  readonly glyphs: { what: string; dx: number; dy: number }[];
  readonly badges: { what: string; dy: number }[];
  readonly overlaps: { what: string; area: number }[];
  readonly marks: { what: string; off: number }[];
  readonly twicePins: number;
  readonly frameTabs: number;
  /** A measure and the most it may be. */
  readonly limits: { what: string; v: number; max: number }[];
  /** A defect found as is. */
  readonly flags: string[];
  /** Each option's badge letter and its own title, as the tabs and picks show them. */
  readonly labels: { badge: string; title: string }[];
}

export type Boxes = Record<string, number[]>;

const TOL = 0.5;
const fmt = (v: number): string => (Math.round(v * 100) / 100).toString();

/** The failures in what a page reports. */
export function judge(f: Facts): string[] {
  const out: string[] = [];
  if (f.scroll[0] > f.scroll[1]) out.push(`horizontal scroll: the page is ${f.scroll[0]} px wide in a ${f.scroll[1]} px window`);
  if (f.bar !== null) {
    if (f.bar.lines > 1) out.push(`top bar: ${f.bar.lines} lines, it must stay one`);
    if (f.bar.overlap) out.push('top bar: the left part runs under the controls');
  }
  for (const g of f.glyphs) if (Math.abs(g.dx) > TOL || Math.abs(g.dy) > TOL) out.push(`off centre: ${g.what} by ${fmt(g.dx)}, ${fmt(g.dy)} px`);
  for (const b of f.badges) if (Math.abs(b.dy) > TOL) out.push(`badge off its label's line: ${b.what} by ${fmt(b.dy)} px`);
  for (const o of f.overlaps) out.push(`text over text: ${o.what} (${fmt(o.area)} px²)`);
  for (const m of f.marks) if (m.off > 1) out.push(`mark off its target or clipped: ${m.what} by ${fmt(m.off)} px`);
  if (f.twicePins > 0) out.push(`${f.twicePins} pins drawn twice (in the frame and on the top layer)`);
  if (f.frameTabs > 0) out.push(`${f.frameTabs} Tab stops inside the pictured frames (Tab must go bar, switches, picks, comment)`);
  for (const l of f.limits) if (l.v > l.max) out.push(`${l.what}: ${fmt(l.v)} (at most ${fmt(l.max)})`);
  out.push(...f.flags);
  for (const l of f.labels) {
    const own = /^\s*([A-Za-zА-Яа-я])\s*[:.)]\s/u.exec(l.title)?.[1];
    if (own !== undefined && latin(own) !== latin(l.badge.trim())) out.push(`option «${l.title}» carries its own letter ${own} under badge ${l.badge.trim()}: drop the letter from the option's name`);
  }
  return out;
}

// Owner 2026-12-21: he answered «вариант В» for the option badged B whose own name began «A: …». Cyrillic А, В, С read as A, B, C.
const latin = (c: string): string => ({ А: 'A', В: 'B', С: 'C', Е: 'E' } as Record<string, string>)[c.toUpperCase()] ?? c.toUpperCase();

/** The boxes that moved between two measures, by more than tol px; sideways only counts when free() says no. */
export function moved(a: Boxes, b: Boxes, tol = TOL, free: (k: string) => boolean = () => false): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(a)) {
    const w = b[k];
    if (w === undefined) out.push(`${k} gone`);
    else if (v.some((x, i) => (i !== 0 || !free(k)) && Math.abs(x - (w[i] ?? 0)) > tol)) out.push(`${k} ${v.map(fmt).join(',')} -> ${w.map(fmt).join(',')}`);
  }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${k} appeared`);
  return out;
}

// ---- reading what the page returns (JSON strings) ----
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string');
const parse = (v: unknown): unknown => {
  if (typeof v !== 'string') return null;
  const out: unknown = JSON.parse(v);
  return out;
};
export function toFacts(v: unknown): Facts {
  const r = isRec(v) ? v : {};
  const bar = isRec(r['bar']) ? r['bar'] : null;
  const s = list(r['scroll']);
  return {
    scroll: [num(s[0]), num(s[1])],
    bar: bar === null ? null : { height: num(bar['height']), lines: num(bar['lines']), overlap: bar['overlap'] === true },
    glyphs: list(r['glyphs']).filter(isRec).map((g) => ({ what: str(g['what']), dx: num(g['dx']), dy: num(g['dy']) })),
    badges: list(r['badges']).filter(isRec).map((g) => ({ what: str(g['what']), dy: num(g['dy']) })),
    overlaps: list(r['overlaps']).filter(isRec).map((g) => ({ what: str(g['what']), area: num(g['area']) })),
    marks: list(r['marks']).filter(isRec).map((g) => ({ what: str(g['what']), off: num(g['off']) })),
    twicePins: num(r['twicePins']),
    frameTabs: num(r['frameTabs']),
    limits: list(r['limits']).filter(isRec).map((g) => ({ what: str(g['what']), v: num(g['v']), max: num(g['max']) })),
    flags: strs(r['flags']),
    labels: list(r['labels']).filter(isRec).map((g) => ({ badge: str(g['badge']), title: str(g['title']) })),
  };
}
const toBoxes = (v: unknown): Boxes => {
  const out: Boxes = {};
  if (isRec(v)) for (const [k, b] of Object.entries(v)) out[k] = list(b).map(num);
  return out;
};

// ---- the in-page probe: plain browser JS, installed as window.__ck. Template strings inside it are never used (this is one). ----
const PROBE = String.raw`(() => {
  const D = document;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && e.checkVisibility(); };
  const all = (sel, root) => [...(root || D).querySelectorAll(sel)].filter(vis);
  const name = (e) => { const q = e.closest('.q'); return (q ? 'q' + q.dataset.q + ' ' : '') + (e.className && e.className.baseVal === undefined && String(e.className).trim() ? '.' + String(e.className).trim().split(/\s+/).join('.') : e.tagName.toLowerCase()) + ' «' + (e.textContent || '').trim().slice(0, 24) + '»'; };
  const pen = D.createElement('canvas').getContext('2d');
  // Where the glyphs of one single-line text node really are: ink by canvas metrics (cap height for capitals and digits,
  // x-height for lowercase), the baseline from the font ascent the layout rounds the same way.
  const inkOf = (n, mixed) => {
    const raw = n.textContent, text0 = raw.trim();
    if (!text0) return null;
    const el = n.parentElement, cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') return null;
    const rg = D.createRange(); rg.selectNodeContents(n);
    const rects = [...rg.getClientRects()].filter((r) => r.width > 0);
    if (rects.length !== 1) return null;
    const tt = cs.textTransform, text = tt === 'uppercase' ? text0.toUpperCase() : tt === 'lowercase' ? text0.toLowerCase() : text0;
    pen.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    pen.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    const m = pen.measureText(text), capH = pen.measureText('H').actualBoundingBoxAscent, xH = pen.measureText('x').actualBoundingBoxAscent;
    const up = /[\p{Lu}\d]/u.test(text), low = /\p{Ll}/u.test(text);
    const band = mixed || (up && low) ? (capH + xH) / 2 : up ? capH : xH;
    const r = rects[0], lead = pen.measureText(raw.slice(0, raw.length - raw.trimStart().length)).width;
    return { x: r.left + lead + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: r.top + Math.round(m.fontBoundingBoxAscent) - band / 2 };
  };
  const textNodes = (root) => { const out = []; const tw = D.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) if (n.textContent.trim() && vis(n.parentElement)) out.push(n); return out; };
  const rgb = (c) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(c); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const lumOf = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  // Boxes whose one text is a badge or number: centred both ways in its own box.
  const BADGES = '.lt, .mn, .mk b, .case b, .rk';
  // Segoe UI sets its ink about 1 px below the middle of a centred line box (ascent 1.08 em, descent 0.25 em), so words and
  // digits in a control may sit up to 1.5 px off the geometric middle; a control more than that off is a defect.
  const OPT = 1.5;
  // Words in a control: centred in its box on the vertical, and, for the centred ones, on the horizontal too.
  const TEXTBOX = '.seg button, .tab, .case, .tool, .qk, .btn, .tg, .tgl, .pl-rate, .pick, .count';
  const CENTRED = '.seg button, .qk, .pl-rate, .tool:not(.wide)';
  const GROUPS = '.v-top, .v-sides, .qh, .qx, .foot, .v-cases, .pl-bar, .stackbar, .bar, .mast, .strip, .cmp .opt, .leg, .v-picks';
  const bar = () => {
    const b = D.querySelector('.bar'); if (!b) return null;
    const items = [...b.querySelectorAll('.chat b, .acc, .count, .copy .no')].filter(vis);
    const lines = Math.max(1, ...items.map((e) => { const rg = D.createRange(); rg.selectNodeContents(e); return new Set([...rg.getClientRects()].map((r) => Math.round(r.top))).size; }));
    const nm = b.querySelector('.chat'), rest = [b.querySelector('.count'), b.querySelector('.copy')].filter(Boolean).map((e) => e.getBoundingClientRect());
    const nb = nm && nm.querySelector('b');
    const tr = nm ? (() => { const rg = D.createRange(); rg.selectNodeContents(nm); const q = rg.getBoundingClientRect(); const c = nb ? nb.getBoundingClientRect() : q; return { left: q.left, top: q.top, bottom: q.bottom, right: nb && nb.scrollWidth > nb.clientWidth ? Math.min(q.right, c.right) : q.right }; })() : null;
    const overlap = !!tr && rest.some((q) => tr.right > q.left + 0.5 && tr.bottom > q.top + 0.5 && tr.top < q.bottom - 0.5);
    return { height: b.getBoundingClientRect().height, lines, overlap };
  };
  const facts = (scope) => {
    const root = scope ? D.querySelector(scope) : D;
    const f = { scroll: [D.documentElement.scrollWidth, innerWidth], bar: scope ? null : bar(), glyphs: [], badges: [], overlaps: [], marks: [], twicePins: 0, frameTabs: 0, limits: [], flags: [], labels: [] };
    const lim = (what, v, max) => f.limits.push({ what, v: Math.round(v * 100) / 100, max });
    const off = (what, dx, dy, mx) => { lim(what + ' off its middle (px)', Math.max(Math.abs(dy), mx === undefined ? 0 : Math.abs(dx)), OPT); };
    if (!root) return JSON.stringify(f);
    for (const box of all(BADGES, root)) {
      const t = textNodes(box).map(inkOf).find(Boolean) || null;
      if (!t) continue;
      const r = box.getBoundingClientRect();
      off('badge ' + name(box), r.left + r.width / 2 - t.x, r.top + r.height / 2 - t.y, 1);
    }
    for (const box of all(TEXTBOX, root)) {
      const r = box.getBoundingClientRect();
      for (const n of textNodes(box)) {
        if (n.parentElement.closest(BADGES)) continue;
        const t = inkOf(n);
        if (!t) continue;
        // a left-aligned label sits where the layout puts it; only its height must meet the box's middle
        off('words of ' + name(box), r.left + r.width / 2 - t.x, r.top + r.height / 2 - t.y, box.matches(CENTRED) && textNodes(box).length === 1 ? 1 : undefined);
      }
      // an icon beside words: on the words' own line
      const ic = [...box.querySelectorAll('svg')].filter(vis);
      const tx = textNodes(box).map(inkOf).find(Boolean) || null;
      for (const s of ic) {
        const q = s.getBoundingClientRect();
        if (tx) lim('icon of ' + name(box) + ' off the line of its words (px)', Math.abs(q.top + q.height / 2 - tx.y), OPT);
        else if (ic.length === 1 && !box.querySelector('.ico.on, .ico.off')) f.glyphs.push({ what: name(box) + ' icon', dx: r.left + r.width / 2 - (q.left + q.width / 2), dy: r.top + r.height / 2 - (q.top + q.height / 2) });
      }
    }
    // Digits on a fill: at 4.5:1 at least.
    for (const e of all('.mn, .mk b, .lt, .case b', root)) {
      const fg = rgb(getComputedStyle(e).color), bg = rgb(getComputedStyle(e).backgroundColor);
      if (!fg || !bg || bg[3] < 1) continue;
      const a = lumOf(fg), b = lumOf(bg);
      lim('digit contrast of ' + name(e) + ' under 4.5:1 (short by)', 4.5 - (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), 0);
    }
    // A mark lies on its picture, has a size, and the legend lists as many as are drawn.
    for (const fr of all('.frame', root)) {
      const p = fr.getBoundingClientRect();
      for (const m of fr.querySelectorAll('.mk')) {
        const r = m.getBoundingClientRect();
        if (!m.closest('.mks') || getComputedStyle(m.closest('.mks')).visibility === 'hidden') continue;
        if (r.width === 0 || r.height === 0) { f.flags.push('mark has no size: ' + name(m)); continue; }
        f.marks.push({ what: name(m), off: Math.max(0, p.left - r.left, p.top - r.top, r.right - p.right, r.bottom - p.bottom) });
      }
    }
    // Text over text, inside each group of controls and labels.
    for (const group of all(GROUPS, root)) {
      const boxes = [];
      for (const n of textNodes(group)) {
        const range = D.createRange(); range.selectNodeContents(n);
        let clip = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 };
        for (let a = n.parentElement; a && a !== D.body; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const c = a.getBoundingClientRect(); clip = { left: Math.max(clip.left, c.left), top: Math.max(clip.top, c.top), right: Math.min(clip.right, c.right), bottom: Math.min(clip.bottom, c.bottom) }; }
        }
        for (const t of range.getClientRects()) {
          const r = { left: Math.max(t.left, clip.left), top: Math.max(t.top, clip.top), right: Math.min(t.right, clip.right), bottom: Math.min(t.bottom, clip.bottom) };
          if (r.right - r.left > 0 && r.bottom - r.top > 0) boxes.push({ r, who: n.parentElement });
        }
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.who === b.who) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 1 && h > 1 && w * h > 4) f.overlaps.push({ what: name(a.who) + ' / ' + name(b.who), area: w * h });
      }
    }
    if (!scope) {
      // Badge and label of one row on one line (single-line labels only: a wrapped one has no one line to meet).
      for (const [b, l] of [['.ti > .lt', '.tt'], ['.lg h4 > .lt', null], ['.lg li > .mn', 'span'], ['.v-q .folio', 'b'], ['.tab > .lt', '.tt'], ['.pick > .lt', '.pl-t'], ['.case > b', 'span']]) for (const badge of all(b)) {
        const label = l ? badge.parentElement.querySelector(':scope > ' + l) : badge.nextSibling;
        const n = label && (label.nodeType === 3 ? label : textNodes(label)[0]);
        const t = n && n.textContent.trim() && inkOf(n, true);
        if (!t) continue;
        const r = badge.getBoundingClientRect();
        lim('badge ' + name(badge) + ' off the line of its label (px)', Math.abs(r.top + r.height / 2 - t.y), 2);
      }
      for (const [b, l] of [['.tab > .lt', '.tt'], ['.pick > .lt', '.pl-t']]) for (const badge of all(b)) {
        const t = badge.parentElement.querySelector(':scope > ' + l);
        if (t) f.labels.push({ badge: badge.textContent, title: t.textContent.trim() });
      }
      // Options of one question are one width, and the rows of the table line up across them.
      for (const g of all('.cmp[data-layout="grid"] > .grid')) {
        const opts = [...g.children].filter(vis).filter((o) => o.classList.contains('opt'));
        const ws = opts.map((o) => o.getBoundingClientRect().width);
        if (ws.length > 1) lim('option columns of ' + name(g) + ' differ in width (px)', Math.max(...ws) - Math.min(...ws), 1);
        const rows = Math.max(0, ...opts.map((o) => o.children.length));
        for (let i = 0; i < rows; i++) {
          const ts = opts.map((o) => o.children[i]).filter(Boolean).filter(vis).map((c) => c.getBoundingClientRect().top);
          if (ts.length > 1) lim('row ' + (i + 1) + ' of the table in ' + name(g) + ' does not line up across the options (px)', Math.max(...ts) - Math.min(...ts), 1);
        }
      }
      // The tab rows keep every tab in view.
      if (innerWidth <= 600) for (const t of all('.tabs .tab')) lim('tab past the window edge: ' + name(t) + ' (px)', t.getBoundingClientRect().right - innerWidth, 0);
      // A short title is never cut to an ellipsis beside long ones (owner 2026-12-10: «Now» showed as «N…»).
      for (const t of all('.tabs .tab .tt')) if ([...t.textContent].length <= 12) lim('short tab title cut: ' + name(t) + ' (px)', t.scrollWidth - t.clientWidth, 1);
    }
    // The name in the bar is not cut.
    for (const e of all('.bar .chat b', root)) {
      if (e.scrollWidth - e.clientWidth <= 1) continue;
      const cs = getComputedStyle(e); pen.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      lim('top bar: the chat name is squeezed below 14 characters (px short)', 14 * pen.measureText('0').width - e.clientWidth, 0);
    }
    return JSON.stringify(f);
  };
  // Anything past the window's edge that no clipping ancestor inside the window hides.
  const wide = () => {
    const iw = innerWidth, out = [];
    for (const e of D.querySelectorAll('body *')) {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || (r.right <= iw + 1 && r.left >= -1)) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.position === 'fixed' || e.closest('svg') && e.tagName !== 'svg') continue;
      let clipped = false;
      for (let a = e.parentElement; a && a !== D.body && a !== D.documentElement; a = a.parentElement) {
        if (getComputedStyle(a).overflowX === 'visible') continue;
        const q = a.getBoundingClientRect();
        if (q.right <= iw + 1 && q.left >= -1) { clipped = true; break; }
      }
      if (!clipped) out.push(name(e) + ' to ' + Math.round(r.right));
    }
    return JSON.stringify(out.slice(0, 6));
  };
  const media = () => {
    const out = [];
    for (const e of D.querySelectorAll('.broken, .pl-err')) out.push('broken media: ' + e.textContent.trim().slice(0, 80));
    for (const i of D.querySelectorAll('img')) if (i.complete && !i.naturalWidth && i.getAttribute('src')) out.push('picture did not load: ' + name(i.closest('.q') || i) + ' ' + (i.dataset.file || i.alt || ''));
    const keep = window.__r2keep || [];
    const bad = keep.filter((i) => i.complete && !i.naturalWidth).length;
    if (bad) out.push(bad + ' of ' + keep.length + ' pictures kept in the background did not load');
    for (const v of D.querySelectorAll('video')) if (v.error) out.push('video did not load: ' + name(v));
    return JSON.stringify([...new Set(out)]);
  };
  const pending = () => (window.__r2keep || []).some((i) => !i.complete) || [...D.querySelectorAll('img')].some((i) => !i.complete);
  const STILL = ['.q', '.viewer', '.v-top', '.v-sides', '.v-canvas', '.cmp .c.head', '.cmp .lead', '.foot', '.note', '.sr'];
  // An element that is not drawn has no place: its rect is 0,0 plus the scroll, which read as a move on every click of a
  // stacked table (five options at 1280, 2026-12-16).
  const boxes = (sels) => {
    const out = {};
    for (const s of sels || STILL) [...D.querySelectorAll(s)].forEach((e, i) => { const r = e.getBoundingClientRect(); out[s + '[' + i + ']'] = r.width || r.height ? [r.x, r.y + scrollY, r.width, r.height] : [0, 0, 0, 0]; });
    return JSON.stringify(out);
  };
  const viewers = () => JSON.stringify([...D.querySelectorAll('.q')].map((q) => {
    const v = q.querySelector('.viewer');
    return { n: +q.dataset.q, id: q.id, viewer: !!v, modes: v ? [...v.querySelectorAll('.seg [data-mode]')].map((b) => ({ mode: b.dataset.mode, disabled: b.disabled, title: b.title })) : [], player: !!(v && v.querySelector('.v-player.on')), cases: v ? v.querySelectorAll('.case').length : 0, picks: q.querySelectorAll('.cmp .opt .pick').length };
  }));
  const V = (n) => D.querySelector('#q' + n + ' .viewer');
  // The canvas as the owner sees it: pictures drawn and loaded, marks drawn and listed in the legend.
  const canvas = (n) => {
    const v = V(n), cv = v.querySelector('.v-canvas');
    const frames = all('.frame', cv).filter((f) => f.getBoundingClientRect().width >= 20 && f.getBoundingClientRect().height >= 20);
    const imgs = [...cv.querySelectorAll('img')];
    const drawn = (root) => [...root.querySelectorAll('.mk')].filter((m) => m.getBoundingClientRect().width > 0 && getComputedStyle(m.closest('.mks')).visibility !== 'hidden').length;
    const marks = [];
    for (const pane of cv.querySelectorAll('.pane')) marks.push([name(pane), drawn(pane), pane.querySelectorAll('.leg li:not(.ghost li)').length]);
    const wrap = cv.querySelector('.pairwrap');
    if (wrap) for (const side of ['l', 'r']) marks.push(['the ' + (side === 'l' ? 'left' : 'right') + ' screen', drawn(wrap.querySelector('.layer[data-side="' + side + '"]') || D.createElement('i')), wrap.querySelectorAll('.lg[data-side="' + side + '"] li:not(.ghost li)').length]);
    return JSON.stringify({ mode: cv.dataset.mode, frames: frames.length, none: !!cv.querySelector('.dim'), broken: cv.querySelectorAll('.broken').length, imgBad: imgs.filter((i) => !i.complete || !i.naturalWidth).length, vids: cv.querySelectorAll('video').length, vidBad: [...cv.querySelectorAll('video')].filter((x) => x.error).length, marks, drawnAll: drawn(cv), listed: cv.querySelectorAll('.leg li:not(.ghost li)').length });
  };
  const olds = {};
  const mark = (n) => { olds[n] = V(n).querySelector('.v-canvas').firstElementChild; return 'ok'; };
  const swapped = (n) => V(n).querySelector('.v-canvas').firstElementChild !== olds[n];
  const marksState = () => JSON.stringify({ attr: D.documentElement.dataset.marks, shown: [...D.querySelectorAll('.viewer .mks')].filter((m) => getComputedStyle(m).visibility !== 'hidden').length, total: D.querySelectorAll('.viewer .mks').length, pressed: [...D.querySelectorAll('.viewer .tg')].map((b) => b.getAttribute('aria-pressed')) });
  const rect = (sel) => { const e = D.querySelector(sel); if (!e) return 'null'; const r = e.getBoundingClientRect(); return JSON.stringify([r.x, r.y, r.width, r.height]); };
  const full = (n) => { const v = V(n); const r = v.getBoundingClientRect(); const f = all('.v-canvas .frame', v).map((e) => e.getBoundingClientRect()); const c = v.querySelector('.v-canvas').getBoundingClientRect(); const u = f.length ? { l: Math.min(...f.map((q) => q.left)), t: Math.min(...f.map((q) => q.top)), r: Math.max(...f.map((q) => q.right)), b: Math.max(...f.map((q) => q.bottom)) } : null; const img = v.querySelector('.v-canvas img'), cvs = v.querySelector('.v-canvas'); return JSON.stringify({ on: v.classList.contains('full'), rect: [r.x, r.y, r.width, r.height], canvas: [c.left, c.top, c.right, c.bottom], union: u && [u.l, u.t, u.r, u.b], scale: img && img.naturalWidth ? (u.r - u.l) / img.naturalWidth : 0, strip: getComputedStyle(v.querySelector('.v-picks')).display !== 'none' && v.querySelector('.v-picks').getBoundingClientRect().height > 0, noscroll: getComputedStyle(D.documentElement).overflow, scrolls: cvs.scrollHeight > cvs.clientHeight + 1, tall: D.documentElement.scrollHeight > innerHeight, label: v.querySelector('.tool.wide').textContent.trim() }); };
  // A point in the viewer's canvas on no picture, no button and no legend: where an empty-space click must close full screen.
  const spot = (n) => {
    const v = V(n), cv = v.querySelector('.v-canvas'), c = cv.getBoundingClientRect(), fr = all('.frame', cv).map((e) => e.getBoundingClientRect());
    for (let k = 0; k < 400; k++) {
      const x = c.left + 6 + ((k * 37) % Math.max(1, c.width - 12)), y = c.top + 6 + ((k * 53) % Math.max(1, c.height - 12));
      if (fr.some((q) => x > q.left - 3 && x < q.right + 3 && y > q.top - 3 && y < q.bottom + 3)) continue;
      const t = D.elementFromPoint(x, y);
      if (t && cv.contains(t) && !t.closest('button, a, input, textarea, .frame, .leg, .lg, figcaption, .v-picks, .tabs')) return JSON.stringify([x, y]);
    }
    return 'null';
  };
  const pl = (n) => { const q = window.__r2.D.qs.find((x) => x.n === n); return q && q.v && q.v.pl ? q.v.pl : null; };
  const plReady = (n) => { const p = pl(n); return !!p && p.state().ready; };
  // Every clip of the viewer on screen against the player's clock, read in one breath.
  const clips = (n) => { const p = pl(n); const s = p.state(); const v = [...V(n).querySelectorAll('.v-canvas video')].filter(vis); return JSON.stringify({ playing: s.playing, t: s.t, length: s.length, vids: v.map((x) => ({ t: x.currentTime, paused: x.paused })) }); };
  const ui = () => {
    const SEL = 'button:not(.pick):not(.case):not(.tab):not(.chat):not(.ri):not(.rt), .bar .count, .kind, .mast .sub, .strip-h, .sr.hd, .v-sides .hint, .v-note, .eb, .noscr, .refnote, .kindq, .why > b, .stackbar .pos, .pl-bar, .pick .recd, .proof > summary, .lab .c:not(.fact), .v-picks .recd, .pl-bar *';
    const out = [];
    for (const e of D.querySelectorAll(SEL)) {
      const txt = [e.innerText, e.getAttribute('aria-label'), e.getAttribute('title')].filter(Boolean).join(' | ');
      if (/[А-Яа-яЁё]/.test(txt)) out.push(name(e) + ': ' + txt.slice(0, 50));
    }
    // An attribute may carry an option's or a screen's own name, which is the chat's text; only the fixed part is checked.
    for (const e of D.querySelectorAll('[aria-label], [title], [placeholder]')) {
      if (e.closest('.qt, .qx .line, .mlead, .lead, .tabs, .case, .pick, .pl-t, figcaption, .lg, .sr, .chat, .frame, .opt, .ri, #rest, .v-q')) continue;
      const a = [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' | ');
      if (/[А-Яа-яЁё]/.test(a)) out.push('attribute of ' + name(e) + ': ' + a.slice(0, 50));
    }
    return JSON.stringify([...new Set(out)].slice(0, 6));
  };
  const chats = () => JSON.stringify([...D.querySelectorAll('script.ask-src')].map((s) => { const m = /^\s*\x60{3}ask\s*(.*)$/m.exec(s.textContent); return m ? m[1].split('|')[0].trim() : ''; }).filter(Boolean));
  // Switching to case k: no frame in between shows an empty or half-decoded picture (owner 2026-12-10, question 5 blinked).
  const blink = async (n, k) => {
    const v = V(n), cv = v.querySelector('.v-canvas');
    if (!cv.querySelector('img')) return JSON.stringify({ skip: true });
    let bad = 0, frames = 0;
    v.querySelectorAll('.case')[k].click();
    const t0 = performance.now();
    while (performance.now() - t0 < 500) { await new Promise((r) => requestAnimationFrame(r)); frames++; const imgs = [...cv.querySelectorAll('img')]; if (!imgs.length || imgs.some((i) => !i.complete || !i.naturalWidth)) bad++; }
    return JSON.stringify({ bad, frames });
  };
  const fv = (s) => [...D.querySelectorAll(s)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const attr = (s, a) => JSON.stringify(fv(s) ? fv(s).getAttribute(a) : null);
  const has = (s) => JSON.stringify(!!fv(s));
  const popIn = () => { const p = D.querySelector('.pop'); if (!p) return 'null'; const r = p.getBoundingClientRect(); return JSON.stringify([r.left, r.right, innerWidth]); };
  window.__ck = { facts, wide, media, pending, boxes, viewers, canvas, mark, swapped, marksState, rect, full, spot, plReady, clips, ui, chats, blink, attr, has, popIn };
  return 'ok';
})()`;

// ---- driving the page ----
interface Pg {
  goto(url: string): Promise<unknown>;
  reload(): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  waitForFunction(expression: string, arg?: unknown, options?: { timeout: number }): Promise<unknown>;
  click(selector: string, options?: { delay?: number; timeout?: number }): Promise<void>;
  fill(selector: string, text: string): Promise<void>;
  mouse: { move(x: number, y: number, o?: { steps: number }): Promise<void>; down(): Promise<void>; up(): Promise<void>; click(x: number, y: number): Promise<void> };
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> };
  screenshot(options: { path: string; fullPage?: boolean }): Promise<unknown>;
  on(event: 'pageerror', handler: (e: Error) => void): unknown;
  on(event: 'console', handler: (m: { type(): string; text(): string }) => void): unknown;
}
interface NewContext { viewport: { width: number; height: number }; hasTouch?: boolean; permissions?: string[] }
interface Ctx { newPage(): Promise<Pg>; close(): Promise<void>; addInitScript(script: string): Promise<void> }
interface Br { newContext(options: NewContext): Promise<Ctx>; close(): Promise<void> }
interface Pw { chromium: { executablePath(): string; launch(options: LaunchOptions): Promise<Br> } }
const isPw = (m: unknown): m is Pw => isRec(m) && isRec(m['chromium']) && typeof m['chromium']['launch'] === 'function' && typeof m['chromium']['executablePath'] === 'function';

export function findPlaywright(): Pw | null {
  const project = process.cwd();
  const roots = [project];
  try {
    for (const d of readdirSync(project, { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && existsSync(join(project, d.name, 'package.json'))) roots.push(join(project, d.name));
  } catch {
    // an unreadable folder: the other places still count
  }
  const extra = process.env['REPORT_PLAYWRIGHT'];
  if (extra !== undefined && extra !== '') roots.unshift(extra);
  const cfg = process.env['CLAUDE_CONFIG_DIR'];
  roots.push(join(cfg === undefined || cfg === '' ? join(homedir(), '.claude') : cfg, 'makarasty', 'walk-deps'));
  for (const root of roots) {
    for (const n of ['playwright', 'playwright-core']) {
      try {
        const found: unknown = createRequire(join(root, 'package.json'))(n);
        if (isPw(found)) return found;
      } catch {
        // not installed here
      }
    }
  }
  return null;
}

/** A browser that starts: REPORT_CHROMIUM, the agents' browser, else the newest headless shell in the cache, else the newest Chromium, else Playwright's own. */
export function chromiumPath(pw: Pw): string {
  const given = process.env['REPORT_CHROMIUM'];
  if (given !== undefined && given !== '') return given;
  // The one browser every agent on the owner's machine uses (owner, 2026-12-14), so no Playwright download is needed.
  const agents = process.env['AGENT_BROWSER_EXECUTABLE_PATH'];
  if (agents !== undefined && agents !== '' && existsSync(agents)) return agents;
  const cache = process.platform === 'win32' ? join(process.env['LOCALAPPDATA'] ?? '', 'ms-playwright') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright');
  const shell = process.platform === 'win32' ? ['chrome-headless-shell-win64/chrome-headless-shell.exe'] : process.platform === 'darwin' ? ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell'] : ['chrome-headless-shell-linux64/chrome-headless-shell'];
  const full = process.platform === 'win32' ? ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'] : process.platform === 'darwin' ? ['chrome-mac/Chromium.app/Contents/MacOS/Chromium'] : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  if (existsSync(cache)) {
    const newest = (re: RegExp): string[] => readdirSync(cache).filter((d) => re.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of newest(/^chromium_headless_shell-\d+$/u)) for (const e of shell) if (existsSync(join(cache, d, e))) return join(cache, d, e);
    if (existsSync(pw.chromium.executablePath())) return '';
    for (const d of newest(/^chromium-\d+$/u)) for (const e of full) if (existsSync(join(cache, d, e))) return join(cache, d, e);
  }
  return '';
}

const call = async (page: Pg, fn: string, ...args: unknown[]): Promise<unknown> => parse(await page.evaluate(`__ck.${fn}(${args.map((a) => JSON.stringify(a)).join(',')})`));
const nums = (v: unknown): number[] => list(v).map(num);
/** A pause after a click, for the .12 s transitions of the page to finish before a second measure. */
const SETTLE = 160;

/** Waits until the page has drawn itself and every picture is decoded, then installs the probe. */
async function settled(page: Pg): Promise<string> {
  try {
    await page.waitForFunction('document.body.dataset.ready === "1" || document.body.dataset.ready === "error"', undefined, { timeout: 20000 });
  } catch {
    return 'the page never finished drawing (body[data-ready] unset after 20 s)';
  }
  if ((await page.evaluate('document.body.dataset.ready')) === 'error') return `the page failed to open: ${str(await page.evaluate('document.getElementById("app").textContent.slice(0, 120)'))}`;
  await page.evaluate(PROBE);
  try {
    await page.waitForFunction('!__ck.pending()', undefined, { timeout: 10000 });
  } catch {
    // a picture that never finishes is reported by media()
  }
  await page.waitForTimeout(250);
  return '';
}

interface ViewerInfo { n: number; viewer: boolean; modes: { mode: string; disabled: boolean; title: string }[]; player: boolean; cases: number; picks: number }
const viewerInfo = (v: unknown): ViewerInfo[] => list(v).filter(isRec).map((r) => ({ n: num(r['n']), viewer: r['viewer'] === true, player: r['player'] === true, cases: num(r['cases']), picks: num(r['picks']), modes: list(r['modes']).filter(isRec).map((m) => ({ mode: str(m['mode']), disabled: m['disabled'] === true, title: str(m['title']) })) }));

/** Runs an action that repaints the canvas of question n and waits until the new picture is in. */
async function repaint(page: Pg, n: number, action: () => Promise<void>): Promise<boolean> {
  await page.evaluate(`__ck.mark(${n})`);
  await action();
  try {
    await page.waitForFunction(`__ck.swapped(${n})`, undefined, { timeout: 5000 });
  } catch {
    return false;
  }
  await page.waitForTimeout(40);
  return true;
}


const rec = (v: unknown): Record<string, unknown> => (isRec(v) ? v : {});
const has = async (page: Pg, sel: string): Promise<boolean> => (await call(page, 'has', sel)) === true;
const attrOf = async (page: Pg, sel: string, name: string): Promise<string | null> => {
  const v = await call(page, 'attr', sel, name);
  return typeof v === 'string' ? v : null;
};
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? '';

/** An action of a check that throws (a button that is not there, a click that never lands) is a failure, not a crash. */
async function step(fails: string[], what: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    fails.push(`${what}: ${message(e)}`);
  }
}

const STILL_CASE = ['.q', '.viewer', '.v-top', '.v-sides', '.cmp .c.head', '.foot'];

/** The boxes of the page before and after an action: anything that moved fails. */
async function stays(page: Pg, fails: string[], what: string, act: () => Promise<unknown>, sels?: readonly string[]): Promise<void> {
  const more = sels === undefined ? [] : [sels];
  const a = toBoxes(await call(page, 'boxes', ...more));
  await act();
  await page.waitForTimeout(SETTLE);
  const m = moved(a, toBoxes(await call(page, 'boxes', ...more)));
  if (m.length > 0) fails.push(`${what} moved: ${m.slice(0, 3).join(' ; ')}${m.length > 3 ? ` (+${m.length - 3} more)` : ''}`);
}

/** Full screen of question n: one click in, covers the window, fits the picture, closes three ways, never after a curtain drag. */
async function checkFull(page: Pg, n: number, W: number, H: number, fails: string[], warns: string[]): Promise<void> {
  const q = `#q${n}`;
  const f = (m: string): void => { fails.push(`question ${n} full screen: ${m}`); };
  const btn = `${q} .viewer .tool.wide`;
  const state = async (): Promise<Record<string, unknown>> => rec(await call(page, 'full', n));
  await page.click(btn, { timeout: 4000 });
  let s = await state();
  if (s['on'] !== true) { f('one click on the button did not open it'); return; }
  const r = nums(s['rect']);
  if (Math.abs(r[0] ?? 1) > 1 || Math.abs(r[1] ?? 1) > 1 || Math.abs((r[2] ?? 0) - W) > 1 || Math.abs((r[3] ?? 0) - H) > 1) f(`it covers ${r.map(Math.round).join(', ')} (x, y, width, height), not the window ${W}x${H}`);
  // The new picture replaces the old one once decoded, a few frames after the click.
  const fits = (x: Record<string, unknown>): boolean => {
    const u = nums(x['union']);
    const c = nums(x['canvas']);
    if (u.length < 4 || c.length < 4) return false;
    const ratio = Math.max(((u[2] ?? 0) - (u[0] ?? 0)) / Math.max(1, (c[2] ?? 0) - (c[0] ?? 0)), ((u[3] ?? 0) - (u[1] ?? 0)) / Math.max(1, (c[3] ?? 0) - (c[1] ?? 0)));
    return ratio >= 0.45 || num(x['scale']) >= 1.45;
  };
  for (let i = 0; i < 14 && !fits(s); i++) { await page.waitForTimeout(150); s = await state(); }
  const u = nums(s['union']);
  if (u.length < 4) f('no picture is drawn');
  else {
    if (!fits(s)) f('the picture is small in it: it does not fill the window nor sit at 1.5x');
    if ((u[0] ?? 0) < -1 || (u[2] ?? 0) > W + 1 || (s['scrolls'] !== true && ((u[1] ?? 0) < -1 || (u[3] ?? 0) > H + 1))) f(`the picture runs out of the window: ${u.map(Math.round).join(', ')}`);
  }
  if (s['strip'] !== true) f('no pick strip in it');
  if (s['tall'] === true && s['noscroll'] !== 'hidden') f('the page still scrolls under it');
  fails.push(...strs(await call(page, 'ui')).map((x) => `page label in Russian: ${x}`));
  fails.push(...judge(toFacts(await call(page, 'facts', q))));
  // A pick from the strip shows in the table.
  const strip = `${q} .v-picks .pick[aria-pressed="false"]`;
  if (await has(page, strip)) {
    const i = await attrOf(page, strip, 'data-i');
    await page.click(`${strip} >> visible=true >> nth=0`, { timeout: 4000 });
    if ((await attrOf(page, `${q} .cmp .opt .pick[data-i="${i}"]`, 'aria-pressed')) !== 'true') f('a pick from the strip does not show in the table');
  }
  const curtain = await has(page, `${q} .v-canvas .frame.curtain`);
  const spot = async (): Promise<number[] | null> => {
    const p = await call(page, 'spot', n);
    return Array.isArray(p) ? nums(p) : null;
  };
  if (curtain) {
    const fr = nums(await call(page, 'rect', `${q} .v-canvas .frame`));
    const handle = `${q} .v-canvas .handle`;
    const before = await attrOf(page, handle, 'aria-valuenow');
    const end = await spot();
    if (fr.length === 4 && end !== null) {
      const x = (fr[0] ?? 0) + (fr[2] ?? 0) * 0.2;
      const y = (fr[1] ?? 0) + (fr[3] ?? 0) / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(end[0] ?? 0, end[1] ?? 0, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(80);
      if ((await state())['on'] !== true) f('a curtain drag that ended on empty space closed it');
      if ((await attrOf(page, handle, 'aria-valuenow')) === before) f('a curtain drag did not move the line');
    } else warns.push(`question ${n} full screen: no empty spot to end a curtain drag on; the drag was not tried`);
  }
  const click = await spot();
  if (click === null) {
    warns.push(`question ${n} full screen: no empty spot to click; the empty-space close was not tried`);
    await page.click(btn, { timeout: 4000 });
  } else {
    await page.mouse.click(click[0] ?? 0, click[1] ?? 0);
    await page.waitForTimeout(60);
    if ((await state())['on'] === true) { f('a click on empty space did not close it'); await page.keyboard.press('Escape'); }
  }
  await page.click(btn, { timeout: 4000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
  if ((await state())['on'] === true) { f('Esc did not close it'); await page.click(btn, { timeout: 4000 }); }
  await page.click(btn, { timeout: 4000 });
  await page.click(btn, { timeout: 4000 });
  await page.waitForTimeout(60);
  if ((await state())['on'] === true) { f('the same button did not close it'); await page.keyboard.press('Escape'); }
}

/** Clips of question n: play keeps every clip within 0.15 s of the clock, a timeline drag pauses where it is released, rapid clicks end in the last state. */
async function checkClips(page: Pg, n: number, fails: string[]): Promise<void> {
  const f = (m: string): void => { fails.push(`question ${n} clips: ${m}`); };
  const pp = `#q${n} .v-player .pl-pp`;
  await page.evaluate(`document.querySelector('#q${n}').scrollIntoView()`);
  try {
    await page.waitForFunction(`__ck.plReady(${n})`, undefined, { timeout: 10000 });
  } catch {
    f('the player never got ready');
    return;
  }
  const read = async (): Promise<{ playing: boolean; t: number; length: number; vids: { t: number; paused: boolean }[] }> => {
    const c = rec(await call(page, 'clips', n));
    return { playing: c['playing'] === true, t: num(c['t']), length: num(c['length']), vids: list(c['vids']).filter(isRec).map((v) => ({ t: num(v['t']), paused: v['paused'] === true })) };
  };
  const apart = (c: { t: number; vids: { t: number }[] }): number => Math.max(0, ...c.vids.map((v) => Math.abs(v.t - c.t)));
  // A clip stands on its poster frame and plays from the start: the count starts there too.
  await page.evaluate(`window.__r2.D.qs.find((q) => q.n === ${n}).v.pl.seek(0)`);
  await page.waitForTimeout(200);
  const t0 = (await read()).t;
  await page.click(pp, { timeout: 4000 });
  await page.waitForTimeout(500);
  // Six reads over the next 0.7 s: a clip that drifts is off at some of them, one that resyncs is near the clock at all.
  let worst = 0;
  let a = await read();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(120);
    a = await read();
    worst = Math.max(worst, apart(a));
    if (a.vids.some((v) => v.paused)) f('a clip is paused while the clock plays');
  }
  if (!a.playing || a.t - t0 < 0.5) f(`play did not move the clock (${fmt(t0)} -> ${fmt(a.t)} s in 1.2 s)`);
  if (worst > 0.15) f(`a clip is ${fmt(worst)} s from the clock while playing (at most 0.15)`);
  const line = nums(await call(page, 'rect', `#q${n} .v-player [role="slider"]`));
  if (line.length === 4) {
    const y = (line[1] ?? 0) + (line[3] ?? 0) / 2;
    await page.mouse.move((line[0] ?? 0) + (line[2] ?? 0) * 0.3, y);
    await page.mouse.down();
    await page.mouse.move((line[0] ?? 0) + (line[2] ?? 0) * 0.6, y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    const b = await read();
    if (b.playing) f('it still plays after a drag on the timeline');
    else if (Math.abs(b.t / Math.max(0.001, b.length) - 0.6) > 0.03) f(`a drag on the timeline stopped at ${fmt(b.t)} of ${fmt(b.length)} s, not at the release point (60 %)`);
    if (b.vids.some((v) => !v.paused) || apart(b) > 0.15) f(`after a timeline drag the clips are not paused at the clock (${fmt(apart(b))} s apart)`);
  } else f('the player has no timeline slider');
  for (let i = 0; i < 15; i++) await page.click(pp, { delay: 0, timeout: 4000 });
  await page.waitForTimeout(400);
  const c = await read();
  if (!c.playing || c.vids.some((v) => v.paused)) f('15 rapid clicks on Play/Pause did not end playing');
  await page.click(pp, { timeout: 4000 });
  await page.waitForTimeout(400);
  const d = await read();
  await page.waitForTimeout(300);
  const e = await read();
  if (d.playing || e.t !== d.t || d.vids.some((v) => !v.paused) || apart(d) > 0.15) f('16 rapid clicks on Play/Pause did not end paused at one moment');
}

/** Everything one viewer promises, in the order a person would try it. */
async function checkViewer(page: Pg, v: ViewerInfo, W: number, H: number, fails: string[], warns: string[]): Promise<void> {
  const n = v.n;
  const q = `#q${n}`;
  const who = `question ${n}`;
  const f = (m: string): void => { fails.push(`${who}: ${m}`); };
  await page.evaluate(`document.querySelector('${q}').scrollIntoView()`);
  const first = str(await page.evaluate(`document.querySelector('${q} .seg [aria-pressed="true"]')?.dataset.mode ?? ''`));
  let last = first;
  const tryMode = async (m: ViewerInfo['modes'][number]): Promise<void> => {
    if (m.disabled) {
      if (!/\S/u.test(m.title)) f(`the ${m.mode} mode is off and says nothing about why (its title is empty)`);
      return;
    }
    if (!(await repaint(page, n, () => page.click(`${q} .seg [data-mode="${m.mode}"]`, { timeout: 4000 })))) { f(`${m.mode}: the picture did not repaint after the click`); return; }
    last = m.mode;
    if ((await attrOf(page, `${q} .seg [data-mode="${m.mode}"]`, 'aria-pressed')) !== 'true') f(`${m.mode}: the button is not shown pressed`);
    const c = rec(await call(page, 'canvas', n));
    if (num(c['frames']) === 0 || c['none'] === true) f(`${m.mode}: nothing is drawn`);
    if (num(c['broken']) + num(c['imgBad']) + num(c['vidBad']) > 0) f(`${m.mode}: a picture or clip did not load`);
    for (const r of list(c['marks'])) {
      const [name, drawn, listed] = [str(list(r)[0]), num(list(r)[1]), num(list(r)[2])];
      if (drawn !== listed) f(`${m.mode}: ${name} draws ${drawn} marks and its legend lists ${listed}`);
    }
    if (num(c['drawnAll']) > 0) {
      await page.click(`${q} .tg`, { timeout: 4000 });
      const off = rec(await call(page, 'marksState'));
      if (num(off['shown']) !== 0 || off['attr'] !== 'off' || list(off['pressed']).some((x) => x !== 'false')) f(`${m.mode}: with Marks off, ${num(off['shown'])} of ${num(off['total'])} mark layers on the page still show`);
      await page.click(`${q} .tg`, { timeout: 4000 });
      if (num(rec(await call(page, 'canvas', n))['drawnAll']) !== num(c['drawnAll'])) f(`${m.mode}: Marks back on does not bring the marks back`);
    }
    fails.push(...judge(toFacts(await call(page, 'facts', q))));
  };
  for (const m of v.modes) await step(fails, `${who} mode ${m.mode}`, () => tryMode(m));
  if (last !== first && first !== '') await repaint(page, n, () => page.click(`${q} .seg [data-mode="${first}"]`, { timeout: 4000 }));
  // Zoom enlarges the picture and the label takes it back (owner 2026-12-10: screens too small to read, browser zoom refits).
  await step(fails, `${who} zoom`, async () => {
    // A phone has no zoom group: it zooms the page itself.
    if ((await page.evaluate(`getComputedStyle(document.querySelector('${q} .seg.zoom')).display`)) === 'none') return;
    const width = async (): Promise<number> => nums(await call(page, 'rect', `${q} .v-canvas .frame`))[2] ?? 0;
    const w0 = await width();
    await repaint(page, n, () => page.click(`${q} .seg.zoom button[aria-label="Zoom in"]`, { timeout: 4000 }));
    const w1 = await width();
    if (!(w1 >= w0 * 1.2)) f(`Zoom in did not enlarge the picture (${Math.round(w0)} -> ${Math.round(w1)} px)`);
    await repaint(page, n, () => page.click(`${q} .seg.zoom .zl`, { timeout: 4000 }));
    if (Math.abs((await width()) - w0) > 1) f('the zoom label did not bring the fitted size back');
  });

  if (v.picks > 0) {
    await step(fails, `${who} pick`, async () => {
      // A stacked table keeps its other options laid out but hidden; the click lands on the one shown.
      const sel = `${q} .cmp[data-layout="grid"] .opt .pick, ${q} .cmp[data-layout="stack"] .opt.on .pick`;
      await stays(page, fails, `${who}: a pick`, () => page.click(`${sel} >> visible=true >> nth=0`, { timeout: 4000 }));
      if ((await attrOf(page, sel, 'aria-pressed')) !== 'true') f('a click on a pick does not show it pressed');
    });
  }
  await step(fails, `${who} Marks`, async () => {
    await stays(page, fails, `${who}: Marks off`, () => page.click(`${q} .tg`, { timeout: 4000 }));
    await stays(page, fails, `${who}: Marks on`, () => page.click(`${q} .tg`, { timeout: 4000 }));
  });
  if (await has(page, `${q} .foot .note`)) {
    await step(fails, `${who} comment`, async () => {
      await stays(page, fails, `${who}: typing a comment`, async () => { await page.click(`${q} .foot .note`, { timeout: 4000 }); await page.keyboard.type('check'); });
    });
  }
  for (const d of ['.qx .tgl', '.cmp .detc .tgl', '.foot .tgl']) {
    const sel = `${q} ${d}`;
    if (!(await has(page, sel))) continue;
    await step(fails, `${who} «${d}»`, async () => {
      await stays(page, fails, `${who}: opening «${d}»`, () => page.click(`${sel} >> visible=true >> nth=0`, { timeout: 4000 }));
      const at = nums(await call(page, 'popIn'));
      if (at.length === 0) { f(`«${d}» opened no popover`); return; }
      if ((at[0] ?? 0) < 0 || (at[1] ?? 0) > (at[2] ?? 0)) f(`the popover of «${d}» runs out of the window`);
      await stays(page, fails, `${who}: closing «${d}» with Esc`, () => page.keyboard.press('Escape'));
      if (await has(page, '.pop')) f(`Esc did not close the popover of «${d}»`);
      await page.click(`${sel} >> visible=true >> nth=0`, { timeout: 4000 });
      await stays(page, fails, `${who}: closing «${d}» with a click outside`, () => page.mouse.click(3, H - 3));
      if (await has(page, '.pop')) f(`a click outside did not close the popover of «${d}»`);
    });
  }
  for (const side of ['r', 'l']) {
    const sel = `${q} .tabs[data-side="${side}"]:not(.fixed) .tab[aria-pressed="false"]`;
    if (!(await has(page, sel))) continue;
    await step(fails, `${who} ${side} tab`, async () => {
      const k = await attrOf(page, sel, 'data-k');
      const other = side === 'r' ? 'l' : 'r';
      const before = await attrOf(page, `${q} .tabs[data-side="${other}"] .tab[aria-pressed="true"]`, 'data-k');
      let ok = true;
      await stays(page, fails, `${who}: the ${side === 'r' ? 'Right' : 'Left'} tab`, async () => { ok = await repaint(page, n, () => page.click(`${sel} >> visible=true >> nth=0`, { timeout: 4000 })); });
      if (!ok) f(`the ${side === 'r' ? 'Right' : 'Left'} tab did not repaint the picture`);
      if ((await attrOf(page, `${q} .tabs[data-side="${side}"] .tab[aria-pressed="true"]`, 'data-k')) !== k) f(`the ${side === 'r' ? 'Right' : 'Left'} tab click did not choose that screen`);
      if (before !== null && (await attrOf(page, `${q} .tabs[data-side="${other}"] .tab[aria-pressed="true"]`, 'data-k')) !== before) f('choosing one side changed the other side');
    });
  }
  if (v.cases > 1) {
    await step(fails, `${who} cases`, async () => {
      const at = num(await page.evaluate(`[...document.querySelectorAll('${q} .case')].findIndex((c) => c.getAttribute('aria-selected') === 'true')`));
      const to = at === v.cases - 1 ? 0 : v.cases - 1;
      let blink: Record<string, unknown> = {};
      await stays(page, fails, `${who}: the case tabs`, async () => { blink = rec(await call(page, 'blink', n, to)); await page.waitForTimeout(150); }, STILL_CASE);
      if (blink['skip'] !== true && num(blink['bad']) > 0) f(`switching case shows an empty or half-loaded picture in ${num(blink['bad'])} of ${num(blink['frames'])} frames`);
      await repaint(page, n, () => page.evaluate(`document.querySelectorAll('${q} .case')[${at}].click()`).then(() => undefined));
    });
  }
  await step(fails, `${who} full screen`, () => checkFull(page, n, W, H, fails, warns));
  if (v.player) await step(fails, `${who} clips`, () => checkClips(page, n, fails));
}

/** The copied answers, a comment or Skip as an answer, accept, and a reload that keeps them. */
async function checkAnswers(br: Br, url: string): Promise<string[]> {
  const fails: string[] = [];
  const open = async (): Promise<{ ctx: Ctx; page: Pg } | null> => {
    const ctx = await br.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    await page.goto(url);
    const bad = await settled(page);
    if (bad !== '') { fails.push(bad); await ctx.close(); return null; }
    return { ctx, page };
  };
  const count = async (page: Pg): Promise<string> => str(await page.evaluate('document.getElementById("count").textContent.trim()'));
  const answers = async (page: Pg): Promise<string> => str(await page.evaluate('window.__r2.answersText()'));
  const lineOf = (text: string, n: number): string => text.split('\n').find((l) => l.startsWith(`${n}. `)) ?? '';
  const A = await open();
  // A page that asks nothing (a report, a section of the day page) has no counter and nothing to answer.
  if (A !== null && viewerInfo(await call(A.page, 'viewers')).length === 0 && !(await has(A.page, '#count'))) {
    await A.ctx.close();
    return fails;
  }
  if (A !== null) {
    await step(fails, 'answers', async () => {
      const { page } = A;
      const qs = viewerInfo(await call(page, 'viewers')).filter((v) => v.picks > 0);
      const all = viewerInfo(await call(page, 'viewers')).length;
      const chats = strs(await call(page, 'chats'));
      for (const v of qs) {
        const sel = `#q${v.n} .cmp .opt .pick`;
        const rank = await has(page, `#q${v.n} .cmp .pick .rk`);
        const multi = await has(page, `#q${v.n} .cmp .pick .pm rect`);
        for (const i of rank ? [1, 0] : multi ? [0, 1] : [0]) if (i < v.picks) await page.click(`${sel} >> visible=true >> nth=${i}`, { timeout: 4000 });
      }
      if ((await count(page)) !== `${qs.length} of ${all}`) fails.push(`answers: after answering ${qs.length} of ${all} questions the counter reads «${await count(page)}»`);
      const t1 = await answers(page);
      await page.click('#copy', { timeout: 4000 });
      await page.waitForTimeout(300);
      const copied = str(await page.evaluate('navigator.clipboard.readText()')).replace(/\r\n/gu, '\n');
      if (copied !== t1) fails.push('answers: the copied text is not the page\'s own answers text');
      if (chats.length === 0) fails.push('answers: no chat name found in the page\'s ask blocks');
      else if (!copied.startsWith(chats[0] ?? '')) fails.push(`answers: the copy text does not start with the chat name «${chats[0]}»: ${JSON.stringify(copied.slice(0, 80))}`);
      let at = -1;
      for (const c of chats) {
        const i = copied.indexOf(c);
        if (i < 0) fails.push(`answers: the chat name «${c}» is missing from the copy text`);
        else if (i < at) fails.push(`answers: the chat «${c}» comes before an earlier chat in the copy text`);
        at = Math.max(at, i);
      }
      for (const v of qs) if (lineOf(copied, v.n) === '') fails.push(`answers: question ${v.n} has no line in the copy text`);
      if ((await page.evaluate('document.getElementById("copy").classList.contains("ready")')) !== true) fails.push('answers: the Copy button is not lit after answers');
      const pressed = await page.evaluate('document.querySelectorAll(".cmp .pick[aria-pressed=\\"true\\"]").length');
      await page.reload();
      const bad = await settled(page);
      if (bad !== '') { fails.push(`answers after a reload: ${bad}`); return; }
      if ((await answers(page)) !== t1) fails.push('answers: a reload changed or lost the answers');
      if ((await page.evaluate('document.querySelectorAll(".cmp .pick[aria-pressed=\\"true\\"]").length')) !== pressed) fails.push('answers: a reload does not keep the picks shown');
    });
    await A.ctx.close();
  }
  const B = await open();
  if (B !== null) {
    await step(fails, 'comment, Skip and accept', async () => {
      const { page } = B;
      const vs = viewerInfo(await call(page, 'viewers'));
      const total = vs.length;
      const firstQ = vs[0];
      if (firstQ === undefined) { fails.push('answers: the page has no question'); return; }
      if (await has(page, `#q${firstQ.n} .foot .note`)) {
        if ((await page.evaluate('document.getElementById("copy").classList.contains("ready")')) === true) fails.push('answers: the Copy button is lit before any answer');
        await page.fill(`#q${firstQ.n} .foot .note`, 'check comment');
        if ((await count(page)) !== `1 of ${total}`) fails.push(`answers: a comment alone does not count as an answer: the counter reads «${await count(page)}»`);
        if (!(await answers(page)).includes(`Comment: check comment`)) fails.push('answers: a comment alone is missing from the copy text');
        if ((await page.evaluate('document.getElementById("copy").classList.contains("ready")')) !== true) fails.push('answers: the Copy button is not lit after a comment');
      } else fails.push(`answers: question ${firstQ.n} has no comment field`);
      const skipQ = vs.find((v) => v.n !== firstQ.n);
      const skip = skipQ === undefined ? '' : `#q${skipQ.n} .foot .qk[data-kind="skip"]`;
      if (skipQ !== undefined && (await has(page, skip))) {
        await page.click(skip, { timeout: 4000 });
        if ((await count(page)) !== `2 of ${total}`) fails.push(`answers: Skip does not count as an answer: the counter reads «${await count(page)}»`);
        if (!/skip/iu.test(lineOf(await answers(page), skipQ.n))) fails.push(`answers: a skipped question ${skipQ.n} is not marked skipped in the copy text`);
        if (skipQ.picks > 0) {
          await page.click(`#q${skipQ.n} .cmp .opt .pick >> visible=true >> nth=0`, { timeout: 4000 });
          if (/skip/iu.test(lineOf(await answers(page), skipQ.n))) fails.push(`answers: a pick on question ${skipQ.n} does not clear its Skip`);
        }
      }
    });
    await B.ctx.close();
  }
  const C = await open();
  if (C !== null) {
    await step(fails, 'accept', async () => {
      const { page } = C;
      // a page with no recommendation (blind labels) draws Accept disabled, page.ts recLeft() === 0; nothing to click there
      if ((await has(page, '#accept')) && (await page.evaluate('document.getElementById("accept")?.disabled !== true')) === true) {
        await page.click('#accept', { timeout: 4000 });
        const miss = num(await page.evaluate('[...document.querySelectorAll(".cmp .opt .pick.rec")].filter((b) => b.getAttribute("aria-pressed") !== "true").length'));
        if (miss > 0) fails.push(`answers: Accept recommendations left ${miss} recommended picks unpressed`);
      }
    });
    await C.ctx.close();
  }
  return fails;
}

interface Res { readonly fails: string[]; readonly warns: string[] }

/** One line for each family of the same defect repeated over questions, names and numbers. */
function collapse(fails: readonly string[]): string[] {
  const groups = new Map<string, { first: string; n: number }>();
  for (const x of fails) {
    const key = x.replace(/«[^»]*»/gu, '«»').replace(/\bq\d+\b/gu, 'qN').replace(/question \d+/gu, 'question N').replace(/[\d.]+/gu, '#');
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { first: x, n: 1 });
    else g.n++;
  }
  return [...groups.values()].map((g) => (g.n > 1 ? `${g.first} (and ${g.n - 1} more like it)` : g.first));
}

/** One page at one width: the page as it opens, every viewer, the page again with storage blocked. */
// The day page itself (day.mts): every report is in the list, and each change, opened the way a person opens it (Next), keeps its
// title, both screens' tops and its answer buttons in the window, with nothing scrolling inside the page and the buttons in one
// place. The viewers' own promises are checked on each report's page (dayPages), which the same runtime draws.
const DAYPROBE = String.raw`(() => {
  const D = document, v = window.__r2.VIEWS.find((x) => !x.el.hidden), el = v.el, H = innerHeight, W = innerWidth;
  const r = (e) => { const q = e && e.getBoundingClientRect(); return q && (q.width || q.height) ? [q.left, q.top, q.right, q.bottom] : null; };
  const out = [], inWin = (b) => b && b[0] >= -1 && b[1] >= -1 && b[2] <= W + 1 && b[3] <= H + 1;
  if (window.__r2.VIEWS.filter((x) => !x.el.hidden).length !== 1) out.push('more than one change is shown at once');
  if (!inWin(r(el.querySelector('h2')))) out.push('its title is not in the window');
  if (D.querySelectorAll('[aria-current]').length !== 1) out.push('the list does not mark the open change');
  for (const e of el.querySelectorAll('*')) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0) out.push('a scroll inside the page: ' + e.className); }
  if (W >= 1000) {
    for (const b of el.querySelectorAll('.foot .btn, .cmp .pick, .foot .note')) if (!inWin(r(b))) out.push('out of the window: ' + (b.textContent || 'the comment').trim());
    const dock = r(el.querySelector('.qb'));
    const fr = [...el.querySelectorAll('.v-canvas .frame')].map(r).filter(Boolean);
    if (v.q && v.q.hasShots && !fr.length) out.push('no screen is drawn');
    for (const f of fr) if (dock && f[1] > dock[1] - 120) out.push('a screen starts under the answer row');
    if (fr.length === 2 && el.querySelector('.v-canvas').dataset.mode === 'side' && Math.abs(fr[0][1] - fr[1][1]) > 1) out.push('before and after are not side by side');
  }
  return JSON.stringify({ out: [...new Set(out)], next: r(el.querySelector('.nav .next')), id: v.id, q: v.q ? v.q.n : 0, sec: v.sec, asks: v.q !== null });
})()`;
async function checkDay(br: Br, url: string, w: number, h: number, shots: string, base: string): Promise<Res> {
  const fails: string[] = [];
  const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: w <= 600 });
  try {
    const page = await ctx.newPage();
    const errs: string[] = [];
    page.on('pageerror', (e) => { errs.push(`page error: ${e.message}`); });
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
    await page.goto(url);
    const bad = await settled(page);
    if (bad !== '') return { fails: [bad, ...errs], warns: [] };
    const reports = num(await page.evaluate('document.querySelectorAll("body > section[data-chat]").length'));
    const listed = num(await page.evaluate('document.querySelectorAll(".rail .rg").length'));
    const total = num(await page.evaluate('window.__r2.VIEWS.length'));
    if (reports === 0) fails.push('the page of the day has no chat section');
    if (listed !== reports) fails.push(`the list names ${listed} of ${reports} reports`);
    let place = '';
    for (let i = 0; i < total; i++) {
      await page.waitForTimeout(i === 0 ? 300 : 200);
      // A change that never draws its screen is DAYPROBE's to report.
      await page.waitForFunction('(() => { const v = window.__r2.VIEWS.find((x) => !x.el.hidden); return !v.q || !v.q.hasShots || v.el.querySelector(".v-canvas .frame") !== null; })()', undefined, { timeout: 5000 }).catch(() => undefined);
      const f = rec(parse(await page.evaluate(DAYPROBE)));
      const who = `change ${i + 1} of ${total}`;
      fails.push(...strs(f['out']).map((x) => `${who}: ${x}`));
      fails.push(...judge(toFacts(await call(page, 'facts', ''))).map((x) => `${who}: ${x}`));
      fails.push(...strs(await call(page, 'wide')).map((x) => `${who}: sticks out of the window: ${x}`));
      if (shots !== '') await page.screenshot({ path: join(shots, `${base}-${w}-${String(i + 1).padStart(2, '0')}.png`) });
      if (w >= 1000) {
        const next = JSON.stringify(nums(f['next']).map(Math.round));
        if (place !== '' && next !== place) fails.push(`${who}: the Next button moved from ${place} to ${next}`);
        place = next;
      }
      if (i < total - 1) await page.click('.nav .next:not(:disabled) >> visible=true >> nth=0', { timeout: 4000 });
    }
    fails.push(...strs(await call(page, 'media')), ...strs(await call(page, 'ui')).map((x) => `page label in Russian: ${x}`), ...errs);
  } catch (e) {
    fails.push(`the check crashed: ${message(e)}`);
  } finally {
    await ctx.close();
  }
  return { fails: collapse([...new Set(fails)]), warns: [] };
}

/** Answers on the day page: each report counts and copies only its own, under its own chat's name, and a reload keeps them. */
async function checkDayAnswers(br: Br, url: string): Promise<string[]> {
  const fails: string[] = [];
  const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    const bad = await settled(page);
    if (bad !== '') return [bad];
    const views = list(parse(await page.evaluate('JSON.stringify(window.__r2.VIEWS.map((v, i) => ({ i, sec: v.sec, ask: v.q !== null, chat: document.querySelectorAll("body > section[data-chat]")[v.sec].dataset.chat })))'))).filter(isRec);
    const secs = [...new Set(views.filter((v) => v['ask'] === true).map((v) => num(v['sec'])))];
    const open = async (i: number): Promise<void> => { await page.evaluate(`window.__r2.go(${i})`); await page.waitForTimeout(150); };
    const copied = async (): Promise<string> => { await page.click('#copy', { timeout: 4000 }); await page.waitForTimeout(250); return str(await page.evaluate('navigator.clipboard.readText()')).replace(/\r\n/gu, '\n'); };
    const texts = new Map<number, string>();
    for (const s of secs) {
      const mine = views.filter((v) => num(v['sec']) === s && v['ask'] === true);
      await open(num(mine[0]?.['i']));
      const pick = '.stage .q:not([hidden]) .cmp .pick >> visible=true >> nth=0';
      await stays(page, fails, 'a pick on the day page', () => page.click(pick, { timeout: 4000 }));
      const one = str(await page.evaluate('document.getElementById("count").textContent.trim()'));
      if (one !== `1 of ${mine.length}`) fails.push(`after one pick the count reads «${one}», not 1 of ${mine.length}`);
      if (mine.length > 1) await page.click('#accept', { timeout: 4000 });
      const all = str(await page.evaluate('document.getElementById("count").textContent.trim()'));
      if (all !== `${mine.length} of ${mine.length}`) fails.push(`Accept recommendations left the count at «${all}»`);
      const t = await copied();
      const chat = str(mine[0]?.['chat']);
      if (!t.startsWith(`${chat}\n1. `)) fails.push(`the copied answers do not start with the chat's name and its first change: «${t.slice(0, 80)}»`);
      if (t.split('\n').filter((l) => /^\d+\. /u.test(l)).length !== mine.length) fails.push(`the copied answers of «${chat}» hold another number of changes than ${mine.length}`);
      texts.set(s, t);
    }
    await page.reload();
    await settled(page);
    for (const s of secs) {
      await open(num(views.find((v) => num(v['sec']) === s && v['ask'] === true)?.['i']));
      if ((await copied()) !== texts.get(s)) fails.push('a reload lost or changed the answers of a report');
    }
  } catch (e) {
    fails.push(`the check crashed: ${message(e)}`);
  } finally {
    await ctx.close();
  }
  return [...new Set(fails)];
}

async function checkWidth(br: Br, url: string, w: number, h: number, shots: string, base: string): Promise<Res> {
  const fails: string[] = [];
  const warns: string[] = [];
  const phone = w <= 600;
  const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: phone });
  const errs: string[] = [];
  let questions = 0;
  try {
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', (e) => { errs.push(`page error: ${e.message}`); });
    await page.goto(url);
    const bad = await settled(page);
    if (bad !== '') fails.push(bad);
    if (bad === '') {
      fails.push(...judge(toFacts(await call(page, 'facts', ''))));
      fails.push(...strs(await call(page, 'wide')).map((x) => `sticks out of the window: ${x}`));
      fails.push(...strs(await call(page, 'media')));
      fails.push(...strs(await call(page, 'ui')).map((x) => `page label in Russian: ${x}`));
      const vs = viewerInfo(await call(page, 'viewers'));
      questions = vs.length;
      if (phone) {
        const loose = num(await page.evaluate('[...document.querySelectorAll(".cmp")].filter((c) => c.dataset.layout !== "stack").length'));
        if (loose > 0) fails.push(`${loose} option tables are not one option at a time on a phone`);
      }
      if (shots !== '') {
        try {
          await page.screenshot({ path: join(shots, `${base}-${w}.png`), fullPage: true });
        } catch (e) {
          warns.push(`screenshot: ${message(e)}`);
        }
      }
      for (const v of phone ? [] : vs.filter((x) => x.viewer)) await step(fails, `question ${v.n}`, () => checkViewer(page, v, w, h, fails, warns));
      await page.waitForTimeout(200);
      fails.push(...errs.map((e) => `console: ${e}`));
    }
  } catch (e) {
    fails.push(`the check crashed: ${message(e)}`);
  } finally {
    await ctx.close();
  }
  const normal = new Set(fails);
  const blocked = await br.newContext({ viewport: { width: w, height: h } });
  const blockedFails: string[] = [];
  try {
    await blocked.addInitScript('Object.defineProperty(window, "localStorage", { get() { throw new Error("storage blocked"); } })');
    const page = await blocked.newPage();
    const errs2: string[] = [];
    page.on('pageerror', (e) => { errs2.push(e.message); });
    page.on('console', (m) => { if (m.type() === 'error') errs2.push(m.text()); });
    await page.goto(url);
    const bad = await settled(page);
    if (bad !== '') blockedFails.push(bad);
    if (bad === '') {
      const qs = viewerInfo(await call(page, 'viewers')).length;
      if (qs !== questions) blockedFails.push(`${qs} questions drawn, ${questions} normally`);
      blockedFails.push(...judge(toFacts(await call(page, 'facts', ''))));
      blockedFails.push(...errs2.map((e) => `console: ${e}`));
    }
  } catch (e) {
    blockedFails.push(`the check crashed: ${message(e)}`);
  } finally {
    await blocked.close();
  }
  // What the normal run already said is not said again for the blocked run.
  fails.push(...blockedFails.filter((x) => !normal.has(x)).map((x) => `storage blocked: ${x}`));
  return { fails: collapse([...new Set(fails)]), warns: [...new Set(warns)] };
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const entry = process.argv[1];
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(real(entry)).href) {
  const args = process.argv.slice(2);
  const flag = (k: string): string | undefined => {
    const i = args.indexOf(k);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const all = '2560x1440,1920x1080,1440x900,1280x800,390x844';
  const widths = (flag('--widths') ?? all).split(',').map((w) => w.split('x').map(Number));
  // A run narrowed by --widths is fine while fixing, but its pass is not the pass a page is sent on (SKILL.md section 3).
  const unchecked = all.split(',').filter((d) => !widths.some(([w]) => w === Number(d.split('x')[0])));
  const shots = flag('--shots') ?? '';
  if (args.length === 0) {
    console.error('usage: node check.mts <page.html>... [--widths 2560x1440,1920x1080,1440x900,1280x800,390x844] [--shots <dir>]');
    process.exit(2);
  }
  const pw = findPlaywright();
  if (pw === null) {
    console.error('ERROR Playwright not found: run from a project that has it, or set REPORT_PLAYWRIGHT=<folder with its node_modules>');
    process.exit(2);
  }
  if (shots !== '') mkdirSync(shots, { recursive: true });
  const exe = chromiumPath(pw);
  const browser = await pw.chromium.launch(await launchOptions(exe, true));
  // One fresh context per page and width, so a pick or a comment saved by one run never shows in the next.
  const jobs: { label: string; run: () => Promise<Res> }[] = [];
  const scratch = mkdtempSync(join(tmpdir(), 'report-check-'));
  const addPage = (file: string, url: string, name: string): void => {
    const base = basename(file, '.html');
    for (const [w = 1920, h = 1000] of widths) jobs.push({ label: `${name} ${w}x${h}`, run: () => checkWidth(browser, url, w, h, shots, base) });
    jobs.push({ label: `${name} answers`, run: async () => ({ fails: await checkAnswers(browser, url), warns: [] }) });
  };
  for (const file of args) {
    if (/^https?:/u.test(file)) {
      addPage(file, file, basename(file));
      continue;
    }
    const url = pathToFileURL(resolve(file)).href;
    const html = readFileSync(file, 'utf8');
    // Pages on the Desktop are named by what the owner has to do with them (day.mts): the mark, and finished work only in the day page.
    const named = onDesktop(file) ? nameProblem(file, html) : '';
    if (named !== '') jobs.push({ label: `${basename(file)} name`, run: () => Promise.resolve({ fails: [named], warns: [] }) });
    if (!/<body data-day="/u.test(html)) {
      addPage(file, url, basename(file));
      continue;
    }
    // The page of the day is walked change by change at every width, and each chat's section is checked as the page it was built as.
    for (const [w = 1920, h = 1000] of widths) jobs.push({ label: `${basename(file)} ${w}x${h}`, run: () => checkDay(browser, url, w, h, shots, basename(file, '.html')) });
    jobs.push({ label: `${basename(file)} answers`, run: async () => ({ fails: await checkDayAnswers(browser, url), warns: [] }) });
    for (const [i, p] of dayPages(html).entries()) {
      const part = join(scratch, `section-${i + 1}.html`);
      writeFileSync(part, p.page);
      addPage(part, pathToFileURL(part).href, `${basename(file)} > ${p.chat}`);
    }
  }
  const limit = Math.max(1, Number(process.env['REPORT_CHECK_JOBS']) || 3);
  const done: Promise<Res>[] = [];
  let next = 0;
  const guard = async (j: { label: string; run: () => Promise<Res> }): Promise<Res> => {
    let timer: NodeJS.Timeout | undefined;
    const limitMs = 360000;
    const late = new Promise<Res>((ok) => { timer = setTimeout(() => { ok({ fails: [`TIMED OUT after ${limitMs / 1000} s`], warns: [] }); }, limitMs); });
    try {
      return await Promise.race([j.run().catch((e: unknown): Res => ({ fails: [`the check crashed: ${message(e)}`], warns: [] })), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  const gates: (() => void)[] = [];
  jobs.forEach((j, i) => { done[i] = new Promise<Res>((ok) => { gates[i] = () => { void guard(j).then((r) => { finished++; pump(); ok(r); }); }; }); });
  let finished = 0;
  const pump = (): void => { while (next < jobs.length && next - finished < limit) gates[next++]?.(); };
  let failed = 0;
  try {
    pump();
    for (const [i, j] of jobs.entries()) {
      const r = await done[i];
      if (r === undefined) continue;
      failed += r.fails.length;
      console.log(`${r.fails.length === 0 ? 'ok  ' : 'FAIL'}  ${j.label}${r.fails.map((x) => `\n      ${x}`).join('')}`);
      for (const x of r.warns) console.log(`      warn: ${x}`);
    }
  } finally {
    await browser.close();
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log(failed > 0 ? `${failed} failures` : unchecked.length === 0 ? 'all checks passed' : `passed at the asked widths only; not checked at ${unchecked.join(', ')}: run without --widths before sending`);
  process.exit(failed === 0 ? 0 : 1);
}
