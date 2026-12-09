#!/usr/bin/env node
// The automatic check of every page handed to the owner (owner, 2026-12-02, round 3: «почему эти все баги не ищутся
// автоматически?»). It opens the built page in Chromium at each width and fails on: horizontal scroll; a top bar that
// wraps or overlaps; a glyph off the centre of its circle, pill or button (ink measured with canvas metrics: cap height for
// capitals and digits, x-height for lowercase) or a badge off its label's line; text over text; a mark off its target or
// clipped, a pin drawn twice; anything that moves on a hover, pick, switch, swipe or comment focus; a button whose words
// change on a pick; a swipe drag that does not move the divider; pin mode that cannot place a point in swipe, lights other
// blocks or keeps a click elsewhere from doing its job. Round 4 (owner, 2026-12-02, after a second red team): a pin or a
// box edge on the words it marks (live frames: text rects; PNG shots: the picture is not one flat colour under the line or
// the size label); a digit fill under 4.5:1; a title or chat name squeezed below 16ch / 14ch (also with storage blocked);
// a pointer cursor on nothing to click; answer rows or block widths or pick widths that differ within a page; «Точка» off
// centre; a hidden dead hint; swipe keys, chips, picks, switches, right button and click; tabs that are not one Tab stop;
// pictures not reachable by keyboard; fast arrow paging; points that copy wrong, read as the chat's marks, do not grow or
// jump the page; halves and swipe not restored on reload; the eye with no state; the zoom see-through, small or with
// other pins; copy and «take recommended» that do not say where the answers stand. Round 5 (third red team): a shot drawn
// under 0.85 of its size or with an empty band beside it; a pin away from its own box, nearer another or on another card;
// a picture pin, box edge (4 px clear) or swipe pin on its content; a cut title or name; button content or flow words off
// centre; shell font and sizes; pager ends, pin mode on keys, points (hover, edge, swipe side), blank lines, the zoom
// (name, ×), Tab into a comment, and the copy button (quiet, one answer, «Скопировано» kept). Round 6 (owner, 2026-12-03:
// «открывается криво... по левому клику просто видеть оригинальную картинку с отметками»): every picture opened large by a
// click is at its own size (a shot one image pixel to one screen pixel, a live frame at zoom 1), its marks on the same
// spots as in the page, nothing cut off out of reach of the overlay's scroll, the page still on open and where it was
// after the click that closes it; a marked element, box or pin of no size or off its picture (a page whose marks had
// collapsed to a corner passed). Round 12 (owner, 2026-12-09, «Лента», the shell he picked from three prototypes): the
// halves carry no switch; a ribbon of option cards under the stage does it. Each card is checked: a click puts its screen
// on the right and moves nothing, «слева» puts it on the left, one screen never shows on both sides, its pick fills its
// card only and says «Выбрано»; the cards of a block are one width and one height in balanced rows, none over another.
// Usage: node check.mts <page.html>... [--widths 1920x1000,1440x900,1280x800] [--shots <dir>]
// Playwright is not a plugin dependency: it is taken from the current project (or a folder one level down), from
// REPORT_PLAYWRIGHT (a folder with its node_modules), or from <CLAUDE_CONFIG_DIR or ~/.claude>/makarasty/walk-deps;
// Chromium from REPORT_CHROMIUM, Playwright's own, or the newest in the ms-playwright cache.
import { existsSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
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
  return out;
}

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
    flags: list(r['flags']).filter((x): x is string => typeof x === 'string'),
  };
}
const toBoxes = (v: unknown): Boxes => {
  const out: Boxes = {};
  if (isRec(v)) for (const [k, b] of Object.entries(v)) out[k] = list(b).map(num);
  return out;
};

/* Round 7 (owner, 2026-12-03: «Ты не записываешь видео и гифки ... режим шторки я бы сделал базовым»): a pair opens in
   swipe, and a block whose own words describe motion shows it moving (a video or an animated picture), not stills. */
export const MOTION = /скелетон|загрузк|скач(?:ок|ка|ки|ет|ут)|прыга|анимац|мига|мерца|дёрга|дерга|skeleton|loading|\bjump|layout shift|\bshift(?:s|ed|ing)?\b|flicker|animat/iu;
export interface MediaBlock { readonly n: number; readonly text: string; readonly stills: number; readonly moving: number; readonly modes: boolean; readonly swiping: boolean }
/** Each block as the media checks see it: its own words, its still and moving pictures, its compare mode. */
export const MEDIA_PROBE = String.raw`(() => {
  const own = [...document.querySelectorAll('.ak-q'), ...[...document.querySelectorAll('[data-dv]')].filter((d) => !d.closest('.ak-q'))];
  return JSON.stringify(own.map((c, i) => {
    // Every pair of the block counts: a question of several views has one per view.
    const dvs = c.matches('[data-dv]') ? [c] : [...c.querySelectorAll('[data-dv]')];
    const paired = dvs.filter((d) => d.querySelector(':scope > .dv-modes') !== null);
    const words = [c.dataset.q || '', ...[...c.querySelectorAll('h3, .ak-ctx, .dv-line, .dv-notes li, .dv-ask, figcaption')].map((e) => e.textContent), ...[...c.querySelectorAll('.dv-opt[data-title]')].map((e) => e.dataset.title)];
    const imgs = [...c.querySelectorAll('.ak-frame img, .dv-screen img')].filter((im) => !im.closest('.dv-moving, .dv-swipe'));
    return { n: i + 1, text: words.join(' '), stills: imgs.length, moving: c.querySelectorAll('.dv-moving, video').length, modes: paired.length > 0, swiping: paired.every((d) => d.classList.contains('dv-swiping')) };
  }));
})()`;
/** The failures in what MEDIA_PROBE read at load, before anything was clicked. */
export function judgeMedia(blocks: readonly MediaBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.modes && !b.swiping) out.push(`block ${b.n} opens side by side: a before|after pair opens in swipe («Шторка»)`);
    const word = MOTION.exec(b.text)?.[0];
    if (word !== undefined && b.stills > 0 && b.moving === 0) out.push(`block ${b.n} says «${word}» but shows only still pictures: record the motion (record.mts) and show the clips in the swipe`);
  }
  return out;
}
/** Copied answer lines that still carry their option's words, among the questions with a before/after pair (`ask.ts` textFor drops them only there). */
export function describedPairAnswers(text: string, pairNs: readonly string[]): string[] {
  return text.split('\n').filter((l) => pairNs.includes(/^(\d+)\. .* — .*\(.+\)\s*$/u.exec(l)?.[1] ?? ''));
}
export const toMedia = (v: unknown): MediaBlock[] => list(v).filter(isRec).map((r) => ({ n: num(r['n']), text: str(r['text']), stills: num(r['stills']), moving: num(r['moving']), modes: r['modes'] === true, swiping: r['swiping'] === true }));
/* Round 8 (owner, 2026-12-03: «это выглядит как 2 разных тейка, а по факту должно быть одним тейком»): a «Было» / «Стало»
   pair of pictures or clips outside every question block, on a page that has question blocks, is the same comparison told
   twice; it belongs in its question's block. */
export interface SplitGroup { readonly head: string; readonly was: number; readonly became: number }
export const SPLIT_PROBE = String.raw`(() => {
  if (!document.querySelector('.ak-q')) return '[]';
  const WAS = /(?:^|[^\p{L}])(было|before)(?![\p{L}])/iu, BECAME = /(?:^|[^\p{L}])(стало|after)(?![\p{L}])/iu;
  const heading = (f) => { for (let e = f; e && e !== document.body; e = e.parentElement) for (let p = e.previousElementSibling; p; p = p.previousElementSibling) if (/^H[1-4]$/.test(p.tagName)) return p.textContent.trim(); return ''; };
  const groups = new Map();
  for (const f of document.querySelectorAll('figure')) {
    if (f.closest('.ak-q, .ak-zoom, .dv, .dv-foot') || !f.querySelector('img, video, iframe')) continue;
    const label = [f.querySelector('figcaption')?.textContent, f.querySelector('img')?.alt, f.previousElementSibling?.textContent].filter(Boolean).join(' ');
    const g = groups.get(heading(f)) ?? { head: heading(f), was: 0, became: 0 };
    if (WAS.test(label)) g.was++;
    if (BECAME.test(label)) g.became++;
    groups.set(g.head, g);
  }
  return JSON.stringify([...groups.values()]);
})()`;
/** The failures in what SPLIT_PROBE read. */
export function judgeSplit(groups: readonly SplitGroup[]): string[] {
  return groups.filter((g) => g.was > 0 && g.became > 0).map((g) => `media split from its question: «${g.head === '' ? 'no heading' : g.head}» shows Было / Стало outside its question block; put it in the block (one take per question)`);
}
export const toSplit = (v: unknown): SplitGroup[] => list(v).filter(isRec).map((r) => ({ head: str(r['head']), was: num(r['was']), became: num(r['became']) }));
/* Round 11 (owner, 2026-12-09, on a block of two «~» views that paired other options over one row of four picks: «Тут
   получается 2 вопроса и варианты ответа, где можно выбрать только один вариант ответа. Нелогично, неправильно сделано»):
   a question's block compares one pair. Each view (or the block) whose screens show two or more different things is a
   comparison, named by what its screens show (report.mts data-shows, else the screen's title); a question whose block
   holds more different comparisons than it has questions fails. */
export interface Comparisons { readonly head: string; readonly pairs: string[] }
export const COMPARE_PROBE = String.raw`(() => {
  const units = [...document.querySelectorAll('.dv-views'), ...[...document.querySelectorAll('[data-dv]')].filter((d) => !d.closest('.dv-views'))];
  return JSON.stringify(units.map((u) => {
    const blocks = u.matches('[data-dv]') ? [u] : [...u.querySelectorAll('[data-dv]')];
    const pairs = new Set();
    for (const dv of blocks) {
      const screens = [...dv.querySelectorAll('.dv-opt:not(.dv-twin)')].filter((o) => o.closest('[data-dv]') === dv);
      const ids = new Set(screens.map((o) => (o.dataset.shows || o.dataset.title || o.dataset.dvOpt || '').trim()).filter((s) => s !== ''));
      // report.mts says which option each screen shows; a view naming none («Было | Стало», «Снимок | Сцена») is states.
      const states = screens.some((o) => o.dataset.shows !== undefined) && !screens.some((o) => o.dataset.shows && o.dataset.shows !== 'now');
      if (ids.size > 1 && !states) pairs.add([...ids].sort().join(' | '));
    }
    const head = (u.closest('.ak-q')?.querySelector('h3')?.textContent ?? u.querySelector('.dv-vt')?.textContent ?? '').trim();
    return { head, pairs: [...pairs] };
  }));
})()`;
/** The failures in what COMPARE_PROBE read: one question per block, so more than one comparison fails. */
export function judgeComparisons(units: readonly Comparisons[]): string[] {
  return units.filter((u) => u.pairs.length > 1).map((u) => `${u.pairs.length} comparisons in one question's block «${u.head === '' ? 'no heading' : u.head}» (${u.pairs.join('; ')}) over one row of picks: one question compares one pair; put every option on the switch of each half, or split the questions`);
}
export const toComparisons = (v: unknown): Comparisons[] => list(v).filter(isRec).map((r) => ({ head: str(r['head']), pairs: list(r['pairs']).map(str) }));
/* Round 10 (owner, 2026-12-04: «что за наркомания здесь произошла с макапом»): a lone shot ran off the page's left edge
   and its option cards started 340 px right of it, 3 + 1; each chip said its number twice («1» «1 фото профиля»); every
   option read «Дело вкуса, решаешь ты: решаешь ты»; a red box burned into the shot looked like a third mark. */
export interface CardQ { readonly n: number; readonly frame: number[]; readonly q: number[]; readonly opts: number[]; readonly rows: number[][]; readonly look: boolean }
/** Red outlines found in one picture: how many the page's own marks do not cover, and whether the picture has marks. */
export interface RedShot { readonly loose: number; readonly marked: boolean }
export interface Cards { readonly qs: CardQ[]; readonly dups: string[]; readonly chips: string[]; readonly red: RedShot[] }
export const CARDS_PROBE = String.raw`(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility(); };
  const R = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; };
  const qs = [...document.querySelectorAll('.ak-q')].map((q, i) => {
    const frame = [...q.querySelectorAll(':scope > .ak-shots .ak-frame')].filter(vis);
    const opts = [...q.querySelectorAll(':scope > .ak-opts > .ak-opt')].filter(vis);
    const tops = new Map();
    for (const o of opts) { const r = o.getBoundingClientRect(); const k = Math.round(r.top); tops.set(k, [...(tops.get(k) || []), r.height]); }
    const box = q.querySelector(':scope > .ak-opts');
    return { n: i + 1, frame: frame.length ? R(frame[0]) : [], q: R(q), opts: opts.length && box ? [opts[0].getBoundingClientRect().left] : [], rows: [...tops.values()],
      look: q.querySelector('img, video, .frame') !== null && q.querySelector('[data-dv]') === null && opts.length >= 2 };
  });
  // A phrase said twice in a row inside one line («решаешь ты: решаешь ты»).
  const DUP = /(?<![\p{L}\d])((?:[\p{L}\d]+\s+)+[\p{L}\d]+)[\s\p{P}]+\1(?![\p{L}\d])/iu;
  const dups = [...document.querySelectorAll('p, li, h1, h2, h3, h4, figcaption, td, th, summary, .dv-line, .dv-sure')].filter(vis).map((e) => DUP.exec(e.textContent.replace(/\s+/g, ' ')))
    .filter(Boolean).map((m) => m[0]);
  const chips = [...document.querySelectorAll('.dv-notes li')].filter((li) => { const b = li.querySelector(':scope > b'); if (!b) return false; const rest = li.textContent.slice(b.textContent.length).trim(); return new RegExp('^' + b.textContent.trim() + '(?![\\d])').test(rest); }).map((li) => li.textContent.trim());
  // Strong red outlines inside a shot (the app's own or burned in, e.g. rgb(229,72,77) 2 px): a run of 24+ red pixels on a
  // row whose ends go down 12+ px, its inside not red. One the page's own boxes touch is the author's spot, not a stray.
  const red = [];
  const seenSrc = new Set();
  for (const img of document.querySelectorAll('.ak-q img')) {
    if (seenSrc.has(img.src) || !img.naturalWidth) continue;
    seenSrc.add(img.src);
    let px = null;
    try { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); px = g.getImageData(0, 0, c.width, c.height).data; } catch (e) { px = null; }
    if (!px) continue;
    const W = img.naturalWidth, H = img.naturalHeight;
    const isRed = (x, y) => { const k = (y * W + x) * 4; return px[k] >= 200 && px[k] - px[k + 1] >= 110 && px[k] - px[k + 2] >= 110; };
    const seen = [];
    for (let y = 0; y < H - 12; y++) {
      let run = 0;
      for (let x = 0; x <= W; x++) {
        if (x < W && isRed(x, y)) { run++; continue; }
        const x0 = x - run, x1 = x - 1;
        if (run >= 24 && !seen.some((s) => Math.abs(s[0] - x0) < 4 && y - s[1] < 8)) {
          let dl = 0, dr = 0;
          while (y + dl < H && isRed(x0, y + dl)) dl++;
          while (y + dr < H && isRed(x1, y + dr)) dr++;
          if (dl >= 12 && dr >= 12 && !isRed(x0 + 6, y + 6)) seen.push([x0, y, x1, y + Math.min(dl, dr)]);
        }
        run = 0;
      }
    }
    const marks = [...(img.closest('.ak-frame, .dv-screen')?.querySelectorAll('[data-box]') || [])].map((m) => m.dataset.box.split(',').map(Number));
    const loose = seen.filter((s) => !marks.some((m) => m[0] <= s[2] && m[2] >= s[0] && m[1] <= s[3] && m[3] >= s[1])).length;
    if (loose) red.push({ loose, marked: marks.length > 0 });
  }
  return JSON.stringify({ qs, dups, chips, red });
})()`;
export const toCards = (v: unknown): Cards => {
  const r = isRec(v) ? v : {};
  return {
    qs: list(r['qs']).filter(isRec).map((q) => ({ n: num(q['n']), frame: list(q['frame']).map(num), q: list(q['q']).map(num), opts: list(q['opts']).map(num), rows: list(q['rows']).map((x) => list(x).map(num)), look: q['look'] === true })),
    dups: list(r['dups']).map(str), chips: list(r['chips']).map(str), red: list(r['red']).filter(isRec).map((x) => ({ loose: num(x['loose']), marked: x['marked'] === true })),
  };
};
/** The failures and the warnings in what CARDS_PROBE read. */
export function judgeCards(c: Cards): { fails: string[]; warns: string[] } {
  const fails: string[] = [];
  const warns: string[] = [];
  for (const q of c.qs) {
    const [fl, fr] = q.frame;
    const [ql = 0, qr = 0] = q.q;
    if (fl !== undefined && fr !== undefined) {
      if (fl < ql - 1 || fr > qr + 1) fails.push(`question ${q.n}: its shot runs out of the block (${fmt(fl)}..${fmt(fr)} in ${fmt(ql)}..${fmt(qr)} px)`);
      const [ol] = q.opts;
      if (ol !== undefined && Math.abs(ol - fl) > 1) fails.push(`question ${q.n}: the option cards start ${fmt(ol - fl)} px off the shot's left edge`);
    }
    const counts = q.rows.map((r) => r.length);
    if (counts.length > 1 && Math.max(...counts) - Math.min(...counts) > 1) fails.push(`question ${q.n}: option rows of ${counts.join(' + ')} cards; rows are balanced (4 cards: 4 or 2 + 2)`);
    for (const r of q.rows) if (r.length > 1 && Math.max(...r) - Math.min(...r) > 1) fails.push(`question ${q.n}: option cards of one row differ in height (${r.map(fmt).join(', ')} px)`);
    if (q.look) warns.push(`question ${q.n}: a shot above option cards that carry no screen; a choice between looks shows each option as its screen (indent a shot under each option)`);
  }
  for (const d of c.dups) fails.push(`a phrase said twice in one line: «${d}»`);
  for (const t of c.chips) fails.push(`a chip says its number twice: «${t}»; the label goes without the number`);
  // Beside the page's own marks a stray red box reads as one more mark (owner, 2026-12-04: a third unexplained box); on an
  // unmarked shot it may be the point (an error outline), so it only warns.
  for (const r of c.red) (r.marked ? fails : warns).push(`a shot has ${r.loose} red box${r.loose > 1 ? 'es' : ''} in the picture itself that no mark of the page explains${r.marked ? ', beside its marks it reads as one more' : ''}; retake it without, or box that spot`);
  return { fails, warns };
}
/** Block b's videos on show: [current time, paused] each, and the swipe line's place. */
const PLAYING = (b: number): string => String.raw`(() => {
  const d = document.querySelectorAll('[data-dv]')[${b}];
  const v = [...document.querySelectorAll('video[data-dv-c="' + d.dataset.dvC + '"]')].filter((x) => x.checkVisibility({ visibilityProperty: true }));
  const sw = d.querySelector('.dv-sw-in');
  // A clip taller than the window: its middle is brought into view, where a pointer can reach it.
  if (sw && v.length > 1) { const r = sw.getBoundingClientRect(); if (r.top < 0 || r.top + r.height / 2 > innerHeight) sw.scrollIntoView({ block: 'center' }); }
  return JSON.stringify({ t: v.map((x) => x.currentTime), paused: v.map((x) => x.paused), x: sw ? parseFloat(sw.style.getPropertyValue('--x')) : -1, rect: sw ? (({ left, top, width, height }) => [left, top, width, height])(sw.getBoundingClientRect()) : [] });
})()`;
/** Plays block b's moving halves: they advance together (within 0.15 s) and keep playing while the swipe line is dragged. */
async function checkPlaying(page: Pg, b: number): Promise<string[]> {
  const read = async (): Promise<Record<string, unknown>> => {
    const r = parse(await page.evaluate(PLAYING(b)));
    return isRec(r) ? r : {};
  };
  const spread = (r: Record<string, unknown>): number => { const t = list(r['t']).map(num); return t.length < 2 ? 0 : Math.max(...t) - Math.min(...t); };
  const out: string[] = [];
  const a = await read();
  if (list(a['t']).length < 2) return out;
  await page.waitForTimeout(700);
  const c = await read();
  const ta = list(a['t']).map(num);
  const tc = list(c['t']).map(num);
  if (tc.every((t, i) => Math.abs(t - (ta[i] ?? 0)) < 0.05)) out.push(`block ${b + 1}: its videos do not play`);
  if (spread(c) > 0.15) out.push(`block ${b + 1}: its two halves are ${fmt(spread(c))} s apart, not in sync`);
  const [x = 0, y = 0, w = 0, h = 0] = list(c['rect']).map(num);
  if (w > 0) {
    await page.mouse.move(x + w * 0.5, y + h / 2);
    await page.mouse.down();
    for (let k = 1; k <= 6; k++) await page.mouse.move(x + w * (0.5 - (0.3 * k) / 6), y + h / 2);
    const mid = await read();
    await page.mouse.up();
    const e = await read();
    if (Math.abs(num(e['x']) - 20) > 3) out.push(`block ${b + 1}: a drag on the swipe while it plays left the line at ${fmt(num(e['x']))} % (wanted 20 %)`);
    if (list(mid['paused']).some((p) => p === true)) out.push(`block ${b + 1}: a drag on the swipe pauses its videos`);
    if (spread(e) > 0.15) out.push(`block ${b + 1}: after a drag on the swipe its halves are ${fmt(spread(e))} s apart`);
  }
  return out;
}

// ---- the in-page probe: plain browser JS, installed as window.__ck ----
const PROBE = String.raw`(() => {
  const D = document;
  // checkVisibility: the text of a folded <details> keeps its layout boxes but is not painted (round 9: «Чем проверено» read as over the intro).
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]') && e.checkVisibility(); };
  const all = (sel) => [...D.querySelectorAll(sel)].filter(vis);
  const name = (e) => (e.className && e.className.baseVal === undefined ? '.' + String(e.className).trim().split(/\s+/).join('.') : e.tagName.toLowerCase()) + ' «' + (e.textContent || '').trim().slice(0, 24) + '»';
  const pen = D.createElement('canvas').getContext('2d');
  const ink = (span) => {
    const text = span.textContent || '';
    if (!text.trim() || span.getClientRects().length !== 1) return null;
    const cs = getComputedStyle(span);
    pen.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const m = pen.measureText(text);
    const capH = pen.measureText('H').actualBoundingBoxAscent, xH = pen.measureText('x').actualBoundingBoxAscent;
    const up = /[\p{Lu}\d]/u.test(text), low = /\p{Ll}/u.test(text);
    const band = up && low ? (capH + xH) / 2 : up ? capH : xH;
    const probe = D.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    span.append(probe);
    const base = probe.getBoundingClientRect().top;
    probe.remove();
    const r = span.getBoundingClientRect();
    return { x: r.left + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: base - band / 2 };
  };
  const wordsIn = (frame) => { const w = []; const tw = D.createTreeWalker(frame, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (!n.textContent.trim() || n.parentElement.closest('.mk-pin') || getComputedStyle(n.parentElement).visibility === 'hidden') continue; const rg = D.createRange(); rg.selectNodeContents(n); let cl = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }; for (let a = n.parentElement; a && a !== frame.parentElement; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue; const q = a.getBoundingClientRect(); cl = { left: Math.max(cl.left, q.left), top: Math.max(cl.top, q.top), right: Math.min(cl.right, q.right), bottom: Math.min(cl.bottom, q.bottom) }; } for (const r of rg.getClientRects()) { const x = { left: Math.max(r.left, cl.left), top: Math.max(r.top, cl.top), right: Math.min(r.right, cl.right), bottom: Math.min(r.bottom, cl.bottom) }; if (x.right > x.left && x.bottom > x.top) w.push(x); } } return w; };
  const cover = (r, list) => list.reduce((s, w) => s + Math.max(0, Math.min(r.right, w.right) - Math.max(r.left, w.left)) * Math.max(0, Math.min(r.bottom, w.bottom) - Math.max(r.top, w.top)), 0);
  const rgb = (c) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(c); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const lumOf = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  // A PNG under a line or a label: the share of points off the band's own colour (0 is one flat colour).
  const pixels = new Map();
  const pixelsOf = (img) => { if (pixels.has(img)) return pixels.get(img); let px = null; try { const c = D.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); px = g.getImageData(0, 0, c.width, c.height).data; } catch (e) { px = null; } pixels.set(img, px); return px; };
  const busy = (img, pts) => { const px = pixelsOf(img); if (!px) return 0; const W = img.naturalWidth, H = img.naturalHeight; const ls = pts.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H).map(([x, y]) => { const i = (Math.round(Math.min(H - 1, y)) * W + Math.round(Math.min(W - 1, x))) * 4; return (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255; }); if (ls.length === 0) return 0; const med = [...ls].sort((a, b) => a - b)[ls.length >> 1]; return ls.filter((l) => Math.abs(l - med) > 0.12).length / ls.length; };
  const GLYPHS = '.mk-pin, .dv-badge, .ak-n, .dv-notes li > b, .ak-rec, .dv-pick-t, .dv-modes > button, .dv-count, .dv-from > .ak-acct, .dv-from-l, .mk-top .ak-dock .ak-btn:not(.dv-mk-t) > span, .dv-all-t, .dv-all-s, .dv-proof > summary';
  const GROUPS = '.dv-side, .dv-pick, .dv-modes > button, .ak-pinic, .dv-all, .mk-top .ak-dock .ak-btn';
  // What shows in a button, by ink: words by canvas metrics, icons and letter badges by their boxes.
  const inkBox = (b) => { const parts = []; b.querySelectorAll('svg').forEach((x) => { const r = x.getBoundingClientRect(); if (r.width > 0 && getComputedStyle(x).visibility !== 'hidden') parts.push(r); }); const tw = D.createTreeWalker(b, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) { const p = n.parentElement; if (!n.textContent.trim() || getComputedStyle(p).visibility === 'hidden') continue; const rg = D.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (!r.width) continue; const cs = getComputedStyle(p); pen.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const lead = pen.measureText(n.textContent.slice(0, n.textContent.length - n.textContent.trimStart().length)).width; const m = pen.measureText(n.textContent.trim()); parts.push({ left: r.left + lead - m.actualBoundingBoxLeft, right: r.left + lead + m.actualBoundingBoxRight, top: r.top, bottom: r.bottom }); } if (!parts.length) return null; return { left: Math.min(...parts.map((r) => r.left)), right: Math.max(...parts.map((r) => r.right)) }; };
  // Pixels of a picture that are not the area's own colour (a period counts): dense, in picture pixels.
  const inkCount = (img, x0, y0, x1, y1) => { const px = pixelsOf(img); if (!px) return 0; const W = img.naturalWidth, H = img.naturalHeight; const ls = []; for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) { const i = (Math.round(y) * W + Math.round(x)) * 4; ls.push((0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255); } if (!ls.length) return 0; const med = [...ls].sort((a, b) => a - b)[ls.length >> 1]; return ls.filter((l) => Math.abs(l - med) > 0.2).length; };
  const ICONS = '.dv-sw-grip > svg, .dv-mk-t > svg, .dv-step > svg';
  const PAIRS = [['.dv-head-w > .ak-rec', '.dv-head-t'], ['.ak-opt-h > .ak-rec', 'b'], ['.ak-q > h3 > .ak-n', 'span:not(.ak-n)']];
  const facts = () => {
    const f = { scroll: [D.documentElement.scrollWidth, innerWidth], bar: null, glyphs: [], badges: [], overlaps: [], marks: [], twicePins: 0, frameTabs: 0, limits: [], flags: [] };
    const lim = (what, v, max) => f.limits.push({ what, v: Math.round(v * 100) / 100, max });
    const flag = (what) => f.flags.push(what);
    const bar = D.querySelector('.mk-top');
    if (bar) {
      const right = bar.querySelector('.dv-bar-r');
      const items = [...bar.querySelectorAll('.dv-bar-l > *, .dv-bar-r > *, .dv-bar-r .ak-dock > *')].filter(vis);
      const lines = Math.max(1, ...items.map((e) => e.getClientRects().length), ...[...bar.querySelectorAll('.dv-title')].map((t) => Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight))));
      const rr = right && right.getBoundingClientRect();
      const overlap = rr ? [...bar.querySelectorAll('.dv-bar-l > *, .dv-from')].some((e) => { const q = e.getBoundingClientRect(); return q.right > rr.left + 0.5 && q.bottom > rr.top + 0.5 && q.top < rr.bottom - 0.5; }) : false;
      f.bar = { height: bar.getBoundingClientRect().height, lines, overlap };
      // The title and the chat's name keep 16ch and 14ch (or all of their words when shorter).
      // Neither the title nor the chat's name is cut (round 4: two rows before that).
      for (const [sel, what] of [['.dv-title', 'title'], ['.dv-name-t', 'chat name']]) {
        for (const e of all(sel)) lim('top bar: the ' + what + ' is cut (px)', e.scrollWidth - e.clientWidth, 1);
      }
      for (const a of all('.dv-all')) if (![...a.querySelectorAll('span')].some((x) => vis(x) && x.textContent.trim())) flag('top bar: «' + a.title + '» shows only its icon');
      // A pointer cursor only on something that does something (red team: «4 из 4» looked like a control).
      for (const e of bar.querySelectorAll('*')) { if (!vis(e) || getComputedStyle(e).cursor !== 'pointer') continue; if (!e.closest('a[href], button, [role=button], [tabindex], label, summary, input, select')) flag('top bar: ' + name(e) + ' has a pointer cursor and does nothing'); }
      const mk = bar.querySelector('.dv-mk-t');
      if (mk && !mk.hasAttribute('aria-pressed')) flag('top bar: the marks switch does not say whether it is on (aria-pressed)');
      const msg = bar.querySelector('.ak-msg');
      if (D.querySelectorAll('.ak-q').length === 1 && msg && /Отвечено|Answered/.test(msg.textContent)) flag('top bar: «' + msg.textContent.trim() + '» on a page with one question');
      const cnt = bar.querySelector('.dv-pager .dv-count');
      if (cnt && bar.querySelector('.dv-pager button.dv-step') && /^\s*\d+\s+(из|of)\s+\d+\s*$/.test(cnt.textContent)) flag('top bar: the block pager «' + cnt.textContent.trim() + '» reads like the answered count');
    }
    for (const box of all(GLYPHS)) {
      if (box.closest('.ak-zoom')) continue;
      const g = box.querySelector(':scope > .dv-gl') || box;
      const i = ink(g);
      if (!i) continue;
      const r = box.getBoundingClientRect();
      // A line box of text (a label inside a button) is centred vertically only; a circle or pill both ways.
      const span = box.matches('.dv-pick-t, .dv-count, .dv-from-l, .mk-top .ak-dock .ak-btn > span, .dv-all-t, .dv-all-s, .dv-proof > summary');
      f.glyphs.push({ what: name(box), dx: span ? 0 : r.left + r.width / 2 - i.x, dy: r.top + r.height / 2 - i.y });
    }
    for (const s of all(ICONS)) {
      const box = s.parentElement.getBoundingClientRect();
      const r = s.getBoundingClientRect();
      f.glyphs.push({ what: name(s.parentElement), dx: box.left + box.width / 2 - (r.left + r.width / 2), dy: box.top + box.height / 2 - (r.top + r.height / 2) });
    }
    for (const [b, l] of PAIRS) for (const badge of all(b)) {
      const label = badge.parentElement.querySelector(':scope > ' + l);
      if (!label) continue;
      const i = ink(label);
      if (!i) continue;
      const r = badge.getBoundingClientRect();
      f.badges.push({ what: name(badge), dy: r.top + r.height / 2 - i.y });
    }
    // «Точка»: its icon and word together centred in the button.
    for (const b of all('.ak-pinic')) {
      const parts = [...b.querySelectorAll('svg')].filter(vis).map((x) => x.getBoundingClientRect());
      const on = b.querySelector('.ak-on') || b;
      const tw = D.createTreeWalker(on, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (!n.textContent.trim()) continue; const rg = D.createRange(); rg.selectNodeContents(n); parts.push(...rg.getClientRects()); }
      if (parts.length === 0) continue;
      const l = Math.min(...parts.map((r) => r.left)), rt = Math.max(...parts.map((r) => r.right));
      const r = b.getBoundingClientRect();
      lim('off centre: ' + name(b) + ' (icon and word, px)', Math.abs((l + rt) / 2 - (r.left + r.width / 2)), 0.5);
    }
    for (const b of all(GROUPS)) { const i = inkBox(b); if (!i) continue; const r = b.getBoundingClientRect(); lim('off centre: the content of ' + name(b) + ' (px)', Math.abs((i.left + i.right) / 2 - (r.left + r.width / 2)), 1); }
    for (const st of all('.step')) { const rg = D.createRange(); rg.selectNodeContents(st); const t = rg.getBoundingClientRect(); const r = st.getBoundingClientRect(); const cs = getComputedStyle(st); const mid = r.top + parseFloat(cs.borderTopWidth) + (r.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)) / 2; lim('flow box ' + name(st) + ': its words off its middle (px)', Math.abs((t.top + t.bottom) / 2 - mid), 1); }
    // The shell's own words in one face and size on every page (round 4: a mockup page drew them in Lato at 0.87).
    const fam = new Set(); for (const [sel, px] of [['.dv-title', 18], ['.dv-pick', 15], ['.dv-notes li', 13], ['.dv-modes > button', 14]]) for (const e of all(sel).slice(0, 1)) { const cs = getComputedStyle(e); fam.add(cs.fontFamily); lim('shell size of ' + sel + ' (px off ' + px + ')', Math.abs(parseFloat(cs.fontSize) - px), 0.5); }
    if (fam.size > 1) flag('the shell uses ' + fam.size + ' font families: ' + [...fam].join(' / '));
    for (const lb of all('.dv-foot > .ak-end > label')) { const rg = D.createRange(); rg.selectNodeContents(lb); const t = rg.getBoundingClientRect(); const f = lb.parentElement.getBoundingClientRect(); lim('the notes heading is off the middle of its column (px)', Math.abs((t.left + t.right) / 2 - (f.left + f.right) / 2), 2); }
    for (const sum of D.querySelectorAll('.dv-proof > summary')) { const tw = D.createTreeWalker(sum, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) if (/(^|[^е] )Доказано:|^Доказано:|Proven:/.test(n.textContent) && n.parentElement.closest('.ak-un-n')) flag('«' + n.textContent.trim() + '» is red, like the unproven count'); }
    if (D.querySelector('.ak-cm .ak-msg')) flag('a hidden hint is left in a comment row (.ak-cm .ak-msg)');
    for (const p of D.querySelectorAll('.ak-pins')) if (getComputedStyle(p).listStyleType !== 'none') flag('the points list numbers its items, so a point reads «1. Точка 1»');
    // Digits on a fill: white at 4.5:1 at least.
    for (const e of all('.mk-pin, .dv-notes li > b')) {
      const fg = rgb(getComputedStyle(e).color), bg = rgb(getComputedStyle(e).backgroundColor);
      if (!fg || !bg || bg[3] < 1) continue;
      const a = lumOf(fg), b = lumOf(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      lim('digit contrast of ' + name(e) + ' under 4.5:1 (short by)', 4.5 - ratio, 0);
    }
    // Text over text, inside each group of controls and labels.
    for (const group of all('.mk-top, .dv-head, .dv-card, .dv-row, .dv-notes, .dv-foot, .ak-q > h3, .dv-sw-labs, .dv-sw-chips')) {
      const boxes = [];
      const walk = D.createTreeWalker(group, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.textContent.trim() || !vis(n.parentElement) || n.parentElement.closest('.dv-thumb')) continue;
        const range = D.createRange();
        range.selectNodeContents(n);
        let clip = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 };
        for (let a = n.parentElement; a && a !== D.body; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
            const c = a.getBoundingClientRect();
            clip = { left: Math.max(clip.left, c.left), top: Math.max(clip.top, c.top), right: Math.min(clip.right, c.right), bottom: Math.min(clip.bottom, c.bottom) };
          }
        }
        for (const t of range.getClientRects()) {
          const r = { left: Math.max(t.left, clip.left), top: Math.max(t.top, clip.top), right: Math.min(t.right, clip.right), bottom: Math.min(t.bottom, clip.bottom) };
          if (r.right - r.left > 0 && r.bottom - r.top > 0) boxes.push({ r, who: n.parentElement });
        }
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.who === b.who) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 1 && h > 1 && w * h > 4) f.overlaps.push({ what: name(a.who) + ' / ' + name(b.who), area: w * h });
      }
    }
    // Marks on the top layer: each box holds its target with 0 to 14 px around it, inside its half, its edges off every
    // word; each pin off every word; no pin is drawn twice.
    for (const pane of all('.dv-pane')) {
      const frame = pane.querySelector(':scope > .dv-opt > .dv-screen > .frame');
      if (!frame) continue;
      const words = wordsIn(frame);
      const targets = [...frame.querySelectorAll('.mk-mark')];
      const drawn = [...pane.querySelectorAll(':scope > .dv-marks > .dv-mk')];
      const byIndex = (i) => drawn.find((d) => d.dataset.i === String(i));
      const p = pane.getBoundingClientRect();
      const half = name(pane.querySelector('.dv-head-t') || pane);
      const fr = frame.getBoundingClientRect();
      // A mark of no size or off the picture fails (2026-12-03: a page whose marks collapsed to a corner passed, as a
      // zero-size mark was skipped).
      targets.forEach((t, i) => {
        const d = byIndex(i);
        const r = t.getBoundingClientRect();
        const tp = t.querySelector('.mk-pin');
        const who = 'mark ' + (i + 1) + (tp ? ' (pin ' + tp.textContent.trim() + ')' : '') + ' in ' + half;
        if (r.width === 0 || r.height === 0) { flag(who + ' has no size: it marks nothing on the screen'); return; }
        if (r.left < fr.left - 1 || r.top < fr.top - 1 || r.right > fr.right + 1 || r.bottom > fr.bottom + 1) flag(who + ' lies outside the picture');
        if (!d) { f.marks.push({ what: 'mark ' + (i + 1) + ' not drawn', off: 99 }); return; }
        const q = d.getBoundingClientRect();
        if (q.width < 1 || q.height < 1) flag(who + ': its box is drawn with no size');
        const gaps = [r.left - q.left, r.top - q.top, q.right - r.right, q.bottom - r.bottom];
        const off = Math.max(0, ...gaps.map((g) => (g < -1 ? -1 - g : g > 14 ? g - 14 : 0)));
        const out = Math.max(0, p.left - q.left, p.top - q.top, q.right - p.right, q.bottom - p.bottom);
        f.marks.push({ what: 'mark ' + (i + 1) + ' in ' + half, off: Math.max(off, out) });
        // The 2px dashed line itself (its 1px halo may touch a word by a subpixel unseen).
        // The 2px line and half a pixel each side: a live frame is often too dense for 4 px of clear space (pictures get it).
        const bands = [{ left: q.left, right: q.right, top: q.top - 0.5, bottom: q.top + 2.5 }, { left: q.left, right: q.right, top: q.bottom - 2.5, bottom: q.bottom + 0.5 }, { left: q.left - 0.5, right: q.left + 2.5, top: q.top, bottom: q.bottom }, { left: q.right - 2.5, right: q.right + 0.5, top: q.top, bottom: q.bottom }];
        lim('a box edge crosses words: mark ' + (i + 1) + ' in ' + half + ' (px²)', Math.max(...bands.map((b) => cover(b, words))), 2);
      });
      // Each pin by its own box: within 14 px of it, nearer to it than to any other box, on no other card (round 4).
      const inFrame = [...frame.querySelectorAll('.mk-pin')].filter((p) => p.getBoundingClientRect().width > 0);
      const drawnPins = [...pane.querySelectorAll(':scope > .dv-marks > .mk-pin')];
      const cards = [...frame.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); if (r.width < 40 || r.height < 24) return false; const cs = getComputedStyle(e); const bg = rgb(cs.backgroundColor); const bc = rgb(cs.borderTopColor); return (bg && bg[3] >= 0.5) || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && bc && bc[3] >= 0.5); });
      const dst = (x, y, r) => Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom));
      drawnPins.forEach((pin, j) => {
        const pr = pin.getBoundingClientRect();
        if (getComputedStyle(pin).visibility === 'hidden' || pin.getClientRects().length === 0) return;
        if (pr.width === 0 || pr.height === 0) { flag('pin ' + pin.textContent.trim() + ' in ' + half + ' is drawn with no size'); return; }
        if (pr.right < p.left || pr.left > p.right || pr.bottom < p.top || pr.top > p.bottom) flag('pin ' + pin.textContent.trim() + ' in ' + half + ' lies outside its half');
        lim('pin ' + pin.textContent.trim() + ' on the words in ' + half + ' (px²)', cover(pr, words), 4);
        const own = inFrame[j] && inFrame[j].closest('.mk-mark');
        const oi = own ? targets.indexOf(own) : -1;
        const ob = byIndex(oi);
        if (!ob) return;
        const B = ob.getBoundingClientRect(); const x = pr.left + pr.width / 2, y = pr.top + pr.height / 2;
        lim('pin ' + pin.textContent.trim() + ' in ' + half + ': distance to its own box (px)', dst(x, y, B), 14.5);
        const nearer = drawn.filter((d) => d !== ob && cover(d.getBoundingClientRect(), [B]) === 0).find((d) => dst(x, y, d.getBoundingClientRect()) <= dst(x, y, B));
        if (nearer) flag('pin ' + pin.textContent.trim() + ' in ' + half + ' sits nearer to mark ' + (Number(nearer.dataset.i) + 1) + ' than to its own');
        const home = cards.filter((c) => c.contains(own) && c.getBoundingClientRect().width >= 120 && c.getBoundingClientRect().height >= 60).pop();
        const foreign = cards.filter((c) => !c.contains(own) && !own.contains(c) && !(home && home.contains(c))).map((c) => c.getBoundingClientRect());
        lim('pin ' + pin.textContent.trim() + ' in ' + half + ' on another card (px²)', cover(pr, foreign), 4);
      });
      f.twicePins += [...frame.querySelectorAll('.mk-pin')].filter(vis).length;
      // A size label never sits on the frame's words.
      for (const b of pane.querySelectorAll(':scope > .dv-marks b')) { const area = cover(b.getBoundingClientRect(), words); if (area > 4) f.overlaps.push({ what: 'size label «' + b.textContent + '» on the words of the frame', area }); }
      f.frameTabs += [...frame.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter((e) => e.tabIndex >= 0).length;
    }
    // PNG shots: under each box edge and each size label outside its band, the picture is one flat colour.
    for (const img of all('.dv-pane .ak-frame > img')) {
      const mk = img.parentElement.querySelector(':scope > .ak-mk');
      if (!mk || !img.naturalWidth) continue;
      const shown = img.getBoundingClientRect();
      const s = shown.width / img.naturalWidth;
      const dpr = img.naturalWidth / (Number(img.getAttribute('width')) || img.naturalWidth);
      const half = Math.ceil(5 * dpr);
      // Drawn near its own size: the words it shows stay readable (round 4: wide text shots at 0.46).
      lim('a shot drawn small: scale of its own size in ' + name(img.closest('.dv-pane').querySelector('.dv-head-t') || img) + ' of block ' + ([...D.querySelectorAll('[data-dv]')].indexOf(img.closest('[data-dv]')) + 1) + ' (under 0.85 by)', 0.85 - s * dpr, 0);
      const line = (horiz, at, from, to) => { const pts = []; const step = Math.max(1, (to - from) / 160); for (let t = from; t <= to; t += step) for (let o = -half; o <= half; o++) pts.push(horiz ? [t, at + o] : [at + o, t]); return pts; };
      const where = name(img.closest('.dv-pane').querySelector('.dv-head-t') || img) + ' of block ' + ([...D.querySelectorAll('[data-dv]')].indexOf(img.closest('[data-dv]')) + 1);
      mk.querySelectorAll('path.h.bx[data-box]').forEach((pth, i) => {
        const [a, b, c, d] = pth.dataset.box.split(',').map(Number);
        if (!(c - a >= 1 && d - b >= 1)) { flag('box ' + (i + 1) + ' in ' + where + ' has no size'); return; }
        if (a < 0 || b < 0 || c > img.naturalWidth || d > img.naturalHeight) flag('box ' + (i + 1) + ' in ' + where + ' lies outside the picture');
        const worst = Math.max(busy(img, line(true, b, a, c)), busy(img, line(true, d, a, c)), busy(img, line(false, a, b, d)), busy(img, line(false, c, b, d)));
        lim('a box edge runs over the content of the picture: box ' + (i + 1) + ' in ' + where + ' (share of the line)', worst, 0.06);
      });
      for (const pin of mk.querySelectorAll(':scope > .mk-pin')) {
        const q0 = pin.getBoundingClientRect();
        if (getComputedStyle(pin).visibility === 'hidden' || pin.getClientRects().length === 0) continue;
        if (q0.width === 0 || q0.height === 0) flag('pin ' + pin.textContent.trim() + ' in ' + where + ' is drawn with no size');
        else if (q0.right < shown.left || q0.left > shown.right || q0.bottom < shown.top || q0.top > shown.bottom) flag('pin ' + pin.textContent.trim() + ' in ' + where + ' lies outside the picture');
      }
      for (const pin of mk.querySelectorAll(':scope > .mk-pin')) { if (!vis(pin)) continue; const q = pin.getBoundingClientRect(); lim('pin ' + pin.textContent.trim() + ' on the content of the picture in ' + where + ' (pixels)', inkCount(img, (q.left - shown.left) / s, (q.top - shown.top) / s, (q.right - shown.left) / s, (q.bottom - shown.top) / s), 2); }
      for (const lb of mk.querySelectorAll(':scope > .mk-out > b')) {
        if (!vis(lb)) continue;
        const q = lb.getBoundingClientRect();
        const x0 = (q.left - shown.left) / s, y0 = (q.top - shown.top) / s, x1 = (q.right - shown.left) / s, y1 = (q.bottom - shown.top) / s;
        const pts = [];
        for (let x = x0; x <= x1; x += (x1 - x0) / 12) for (let y = y0; y <= y1; y += (y1 - y0) / 6) pts.push([x, y]);
        lim('the size label «' + lb.textContent + '» sits on the content of the picture in ' + where + ' (share)', busy(img, pts), 0.1);
      }
    }
    // Every pair of pictures offers «Шторка», stacked ones too (owner, round 4: «шторка не везде доступна»).
    D.querySelectorAll('[data-dv]').forEach((dv, i) => {
      const shots = [...dv.querySelectorAll(':scope > .dv-pane .dv-screen')].filter(vis);
      if (shots.length >= 2 && shots.every((x) => x.querySelector('.ak-frame > img')) && !all('.dv-modes').some((m) => dv.contains(m))) flag('block ' + (i + 1) + ': a pair of pictures without «Шторка»');
    });
    // The comment is a slim quiet line while empty (owner, round 4: «огромный блок с комментариями»).
    for (const t of all('.dv-row .ak-cm-h > textarea')) if (!t.value) lim('an empty comment field is tall (px)', t.getBoundingClientRect().height, 36);
    for (const b of all('.dv-row .ak-pinic')) lim('the «Точка» button beside the comment is tall (px)', b.getBoundingClientRect().height, 36);
    // Under every block its ribbon of cards (round 12): one width and one height, balanced rows, none over another,
    // inside the block; then the comment centred under the halves, below the cards.
    D.querySelectorAll('[data-dv]').forEach((dv, i) => {
      if (!vis(dv)) return;
      const panes = [...dv.querySelectorAll(':scope > .dv-pane')].filter(vis).map((p) => p.getBoundingClientRect());
      if (panes.length === 0) return;
      const L = Math.min(...panes.map((r) => r.left)), R = Math.max(...panes.map((r) => r.right));
      const cards = [...dv.querySelectorAll(':scope > .dv-ribbon > .dv-card')].filter(vis).map((x) => x.getBoundingClientRect());
      const B = 'block ' + (i + 1);
      if (cards.length > 0) {
        lim('cards of ' + B + ' differ in width (px)', Math.max(...cards.map((r) => r.width)) - Math.min(...cards.map((r) => r.width)), 0.5);
        lim('cards of ' + B + ' differ in height (px)', Math.max(...cards.map((r) => r.height)) - Math.min(...cards.map((r) => r.height)), 0.5);
        const rows = new Map();
        for (const r of cards) rows.set(Math.round(r.top), (rows.get(Math.round(r.top)) || 0) + 1);
        const n = [...rows.values()];
        if (Math.max(...n) - Math.min(...n) > 1 || n.slice(0, -1).some((k) => k < (n.at(-1) || 0))) flag('cards of ' + B + ' stand in rows of ' + n.join(' + ') + '; rows are balanced (4 cards: 4 or 2 + 2)');
        for (let a = 0; a < cards.length; a++) for (let z = a + 1; z < cards.length; z++) if (cover(cards[a], [cards[z]]) > 1) flag('two cards of ' + B + ' overlap');
        const d = dv.getBoundingClientRect();
        if (cards.some((r) => r.left < d.left - 0.5 || r.right > d.right + 0.5)) flag('a card of ' + B + ' runs out of its block');
        if (cards.some((r) => r.top < Math.max(...panes.map((p) => p.bottom)) - 0.5)) flag('a card of ' + B + ' sits over the halves');
      }
      const cm = dv.querySelector(':scope > .dv-row > .ak-cm');
      if (!cm || dv.classList.contains('dv-stack')) return;
      const c = cm.getBoundingClientRect();
      const line = cm.querySelector('.ak-cm-h') || cm;
      const h = line.getBoundingClientRect();
      lim('answer row of ' + B + ': the comment is off the middle of the halves (px)', Math.abs((h.left + h.right) / 2 - (L + R) / 2), 1.5);
      if (h.width > R - L + 1) flag('answer row of ' + B + ': the comment is wider than the halves');
      if (cards.length > 0 && c.top < Math.max(...cards.map((r) => r.bottom)) - 0.5) flag('answer row of ' + B + ': the comment sits beside the cards, not under them');
    });
    // Halves hug their screens: no wide empty band beside a picture (round 4: 111-190 px).
    D.querySelectorAll('[data-dv]').forEach((dv, i) => {
      if (!vis(dv) || dv.classList.contains('dv-stack')) return;
      for (const pane of [...dv.querySelectorAll(':scope > .dv-pane')].filter(vis)) {
        const shots = [...pane.querySelectorAll(':scope > .dv-opt .dv-screen :is(.ak-frame, .frame)')].filter(vis).map((e) => e.getBoundingClientRect().width);
        if (!shots.length) continue;
        const cs = getComputedStyle(pane);
        const inner = pane.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const need = Math.max(...shots, 320 - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2);
        lim('block ' + (i + 1) + ': empty band beside the picture in its half (px)', inner - need, 4);
      }
    });
    const picks = all('.dv-card button.dv-pick');
    if (picks.length > 1) {
      const ws = picks.map((b) => b.getBoundingClientRect().width);
      lim('pick buttons of the page differ in width (px)', Math.max(...ws) - Math.min(...ws), 0.5);
      const looks = new Set(picks.filter((b) => b.getAttribute('aria-pressed') !== 'true').map((b) => getComputedStyle(b).backgroundColor + '|' + getComputedStyle(b).fontWeight));
      if (looks.size > 1) flag('pick buttons of the page come in ' + looks.size + ' styles');
    }
    return JSON.stringify(f);
  };
  const r4 = (e, fixed) => { const r = e.getBoundingClientRect(); return [r.left, r.top + (fixed ? 0 : scrollY), r.width, r.height].map((v) => Math.round(v * 2) / 2); };
  const measure = () => {
    const out = {};
    const laid = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const put = (k, e) => { if (e && laid(e)) out[k] = r4(e, !!e.closest('.mk-top')); };
    D.querySelectorAll('.mk-top .dv-bar-l > *, .mk-top .dv-bar-r > *, .mk-top .ak-dock > *').forEach((e, i) => put('bar' + i, e));
    D.querySelectorAll('[data-dv]').forEach((dv, i) => {
      put('d' + i, dv);
      dv.querySelectorAll(':scope > .dv-pane').forEach((p, j) => {
        put('d' + i + 'p' + j, p);
        p.querySelectorAll(':scope > .dv-head, :scope > .dv-opt > *').forEach((x, k) => put('d' + i + 'p' + j + 'c' + k, x));
      });
      dv.querySelectorAll(':scope > .dv-ribbon > .dv-card').forEach((x, k) => {
        put('d' + i + 'k' + k, x);
        x.querySelectorAll(':scope > :is(.dv-thumb, .dv-ctext), :scope > .dv-cfoot > *').forEach((y, j) => put('d' + i + 'k' + k + 'b' + j, y));
      });
      dv.querySelectorAll(':scope > .dv-ribbon, :scope > .dv-row > .ak-cm, :scope > .dv-modes > button, :scope > .dv-shared').forEach((x, k) => put('d' + i + 'r' + k, x));
    });
    D.querySelectorAll('.ak-q > h3, .dv-foot, .rp-text').forEach((x, k) => put('t' + k, x));
    return JSON.stringify(out);
  };
  const centre = (sel, i) => {
    const e = all(sel)[i];
    if (!e) return 'null';
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]);
  };
  const text = (sel, i) => { const e = all(sel)[i]; return e ? e.textContent.trim() : ''; };
  const count = (sel) => String(all(sel).length);
  const swipeX = () => { const s = all('.dv-sw-in')[0]; return s ? String(Number(s.getAttribute('aria-valuenow'))) : 'null'; };
  const pins = (b) => { const q = D.querySelectorAll('[data-dv]')[b]; const host = q && (q.closest('.ak-q') || q); return host ? String(host.querySelectorAll('.ak-pins > li').length) : '0'; };
  const unpin = (b) => { const q = D.querySelectorAll('[data-dv]')[b]; const host = q && (q.closest('.ak-q') || q); if (host) { for (let n = 0; n < 20 && host.querySelector('.ak-pin-x'); n++) host.querySelector('.ak-pin-x').click(); } return '"ok"'; };
  const blockOf = (sel, i) => { const e = all(sel)[i]; const dv = e && (e.closest('[data-dv]') || (e.closest('.ak-q') && e.closest('.ak-q').querySelector('[data-dv]'))); return String([...D.querySelectorAll('[data-dv]')].indexOf(dv)); };
  const pinic = (b) => { const q = D.querySelectorAll('[data-dv]')[b]; const host = q && (q.closest('.ak-q') || D); const p = host && [...host.querySelectorAll('.ak-pinic')].find(vis); if (!p) return 'null'; p.scrollIntoView({ block: 'center' }); const r = p.getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); };
  // A block is its question: the views of one question (report.mts "~") are one block; a pair outside a question is its own.
  const blockAt = (b) => { const d = D.querySelectorAll('[data-dv]')[b]; return d ? (d.closest('.ak-q') || d) : null; };
  const otherBlock = (b) => { const own = blockAt(b); return String([...D.querySelectorAll('[data-dv]')].findIndex((d) => !own || !own.contains(d))); };
  const lit = (b) => { const q = blockAt(b); let n = 0; D.querySelectorAll('.ak-frame, .ak-pf').forEach((f) => { if (q && q.contains(f)) return; const s = getComputedStyle(f); if (s.outlineStyle !== 'none' && s.outlineWidth !== '0px') n++; }); return String(n); };
  const state = () => JSON.stringify({ pinning: D.body.classList.contains('ak-pinning'), zoom: !!D.querySelector('.ak-zoom') });
  // A picture of block b (side: 0 left, 1 right), scrolled so its top part shows; the point at fx, fy of it.
  const frameIn = (b, side, fx, fy) => { const dv = D.querySelectorAll('[data-dv]')[b]; const fs = dv ? [...dv.querySelectorAll(':scope > .dv-pane .dv-screen :is(.ak-frame, .frame)')].filter(vis) : []; const f = fs[side || 0]; if (!f) return 'null'; f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect(); return JSON.stringify([r.left + r.width * (fx === undefined ? 0.5 : fx), r.top + r.height * (fy === undefined ? 0.5 : fy)]); };
  const focusComment = (i) => { const t = all('.dv-row textarea')[i]; if (!t) return 'null'; t.scrollIntoView({ block: 'center' }); const h = t.getBoundingClientRect().height; t.focus(); return JSON.stringify([h, t.getBoundingClientRect().height]); };
  const ready = () => String(!D.documentElement.classList.contains('dv-pending'));
  const modal = () => { const z = D.querySelector('.ak-zoom'); if (!z) return 'null'; const bg = rgb(getComputedStyle(z).backgroundColor); const imgs = [...z.querySelectorAll('.ak-zoom-f img')].map((i) => { const css = Number(i.getAttribute('width')) || i.naturalWidth; return [i.getBoundingClientRect().width / css, i.naturalWidth / css]; }); return JSON.stringify({ modal: z.getAttribute('aria-modal') === 'true', inert: [...D.body.children].filter((c) => c !== z && !c.contains(z) && c.tagName !== 'SCRIPT').every((c) => c.inert), focus: z.contains(D.activeElement), opaque: !!bg && bg[3] === 1, label: z.getAttribute('aria-label') || '', close: [...z.querySelectorAll('button')].some(vis), imgs }); };
  const keyOrder = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const q = dv && (dv.querySelector(':scope > .dv-q') || dv.closest('.ak-q')); if (!q) return 'null'; (dv.closest('.ak-q') || dv).scrollIntoView({ block: 'start' }); const o = q.querySelector('.ak-opt[data-ko="1"]'); return JSON.stringify(o ? [o.dataset.v] : []); };
  const picked = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const q = dv && (dv.querySelector(':scope > .dv-q') || dv.closest('.ak-q')); const o = q && q.querySelector('.ak-opt[aria-checked="true"]'); return JSON.stringify(o ? o.dataset.v : ''); };
  // The copy button: its words on show and its fill; what it copied (the clipboard is caught here).
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); } catch (e) { /* kept */ }
  const copyBtn = () => D.querySelector('.ak-dock .ak-btn:not(.ak-sec)');
  const copyLook = () => { const b = copyBtn(); if (!b) return 'null'; const on = b.querySelector('.ak-on'); return JSON.stringify([(on || b).textContent.trim(), getComputedStyle(b).backgroundColor]); };
  const copied = () => { window.__copied = ''; const b = copyBtn(); if (b) b.click(); return JSON.stringify(window.__copied || ''); };
  const takeAll = () => { const b = all('.ak-all')[0]; if (!b) return 'null'; if (b.disabled) return JSON.stringify({ was: 'disabled' }); b.click(); return JSON.stringify({ after: b.disabled }); };
  // Round 12: the screens block b shows on its two sides (their keys), its cards, and a point on one of them.
  const sides = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; if (!dv) return '[]'; return JSON.stringify([...dv.querySelectorAll(':scope > .dv-pane')].map((p) => { const o = p.querySelector(':scope > .dv-opt'); return o ? o.dataset.dvOpt || '' : ''; })); };
  const cardsOf = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; if (!dv) return '[]'; return JSON.stringify([...dv.querySelectorAll(':scope > .dv-ribbon > .dv-card')].filter(vis).map((c) => { const p = c.querySelector(':scope > .dv-cfoot > button.dv-pick'); const w = p ? [...p.querySelectorAll('.dv-pick-t')].filter(vis).map((x) => x.textContent.trim()).join('|') : ''; return { key: c.dataset.key || '', on: c.classList.contains('dv-card-on'), picked: c.classList.contains('dv-picked'), pressed: p ? p.getAttribute('aria-pressed') === 'true' : false, word: w, bg: getComputedStyle(c).backgroundColor, pick: !!p }; })); };
  const cardAt = (b, k, what) => { const dv = D.querySelectorAll('[data-dv]')[b]; const c = dv && [...dv.querySelectorAll(':scope > .dv-ribbon > .dv-card')].filter(vis)[k]; const e = c && c.querySelector({ text: ':scope > .dv-ctext', side: ':scope > .dv-cfoot > .dv-side', pick: ':scope > .dv-cfoot > .dv-pick' }[what]); if (!e || !vis(e)) return 'null'; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return JSON.stringify([r.left + Math.min(r.width / 2, 30), r.top + r.height / 2]); };
  // The views of block b's question that show another pair than b (each view holding both of b's screens): a card sets
  // the sides of every view of its question (owner, 2026-12-09).
  const viewsOff = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const vs = dv && dv.closest('.dv-views'); if (!vs) return '[]'; const id = (o) => o.dataset.shows || o.dataset.dvOpt || ''; const ids = (d) => [...d.querySelectorAll(':scope > .dv-pane > .dv-opt')].map(id); const mine = ids(dv); return JSON.stringify([...vs.querySelectorAll('[data-dv]')].filter((d) => d !== dv && mine.length === 2 && mine.every((m) => [...d.querySelectorAll('.dv-opt')].some((o) => id(o) === m))).map((d) => ids(d)).filter((x) => x.join('|') !== mine.join('|')).map((x) => x.join(' | '))); };
  // The last card that moves a screen, of the first block with three screens or more (else two).
  const lastCard = () => { const dvs = [...D.querySelectorAll('[data-dv]')]; const n = (d) => d.querySelectorAll(':scope > .dv-ribbon > .dv-card-on').length; const dv = dvs.find((d) => n(d) > 2) || dvs.find((d) => n(d) > 1); if (!dv) return 'null'; const cs = [...dv.querySelectorAll(':scope > .dv-ribbon > .dv-card-on')]; const t = cs[cs.length - 1].querySelector(':scope > .dv-ctext'); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); return JSON.stringify([r.left + 20, r.top + r.height / 2]); };
  const focusPicture = () => { const f = all('.dv-pane .dv-screen :is(.ak-frame, .frame)').find((x) => x.tabIndex >= 0); if (!f) return 'false'; f.scrollIntoView({ block: 'center' }); f.focus(); return String(D.activeElement === f); };
  const focusSlider = () => { const s = all('.dv-sw-in')[0]; if (!s) return 'false'; s.focus(); return String(D.activeElement === s); };
  // Swipe as laid out: chips one line inside the card; picks under the picture's ends; switches inside the card.
  const swipeLayout = () => {
    const sw = all('.dv-swipe')[0]; const inner = sw && sw.querySelector('.dv-sw-in'); if (!sw || !inner) return 'null';
    const out = []; const c = sw.getBoundingClientRect(); const shot = inner.getBoundingClientRect(); const dv = sw.closest('[data-dv]');
    for (const li of sw.querySelectorAll('.dv-sw-chips li')) { const r = li.getBoundingClientRect(); if (r.height > parseFloat(getComputedStyle(li).fontSize) * 2.4) out.push('a swipe chip wraps (' + Math.round(r.height) + ' px tall): ' + name(li)); if (r.bottom > c.bottom + 0.5 || r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push('a swipe chip leaves the card: ' + name(li)); }
    // The card over the halves covers no card of the ribbon (round 12: a second row of chips ran under it into the cards).
    for (const k of [...dv.querySelectorAll(':scope > .dv-ribbon > .dv-card')].filter(vis)) if (k.getBoundingClientRect().top < c.bottom - 0.5) out.push('swipe: the card over the halves reaches into the ribbon of cards');
    // A pin on the left screen where it shows (left of the line) sits on no content (round 4: «and w» under a pin).
    const lineX = inner.getBoundingClientRect().left + inner.getBoundingClientRect().width * Number(inner.getAttribute('aria-valuenow')) / 100;
    for (const img of sw.querySelectorAll('.dv-sw-f > img')) { const leftSide = !!img.closest('.dv-sw-a'); const shown = img.getBoundingClientRect(); const s = shown.width / img.naturalWidth; for (const pin of img.parentElement.querySelectorAll('.ak-mk > .mk-pin')) { const q = pin.getBoundingClientRect(); if (!vis(pin) || (leftSide && q.left >= lineX)) continue; if (!leftSide && q.left < lineX - 1) { out.push('swipe: pin ' + pin.textContent.trim() + ' of the right screen shows over the left one'); continue; } const ink = inkCount(img, (q.left - shown.left) / s, (q.top - shown.top) / s, (q.right - shown.left) / s, (q.bottom - shown.top) / s); if (ink > 2) out.push('swipe: pin ' + pin.textContent.trim() + ' sits on the content of its screen (' + ink + ' pixels)'); } }
    const li = sw.querySelector('.dv-sw-chips li');
    let hit = null;
    if (li) li.scrollIntoView({ block: 'center' });
    if (li) { const r = li.getBoundingClientRect(); const e = D.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); hit = { x: r.left + r.width / 2, y: r.top + r.height / 2, on: !!e && li.contains(e), n: li.querySelector('b') ? li.querySelector('b').textContent.trim() : '' }; }
    return JSON.stringify({ out, hit });
  };
  const hotPins = () => String(D.querySelectorAll('.dv-swipe .mk-pin.dv-hot').length);
  const swipePins = (n) => String([...D.querySelectorAll('.dv-swipe .mk-pin')].filter((p) => p.textContent.trim() === n).length);
  // A point just placed: its letter, whether it shows on screen, how many show in each half, its note field.
  // The point the click placed, not its copy on a twin half (both halves on one screen): stacked, the twin sits below the
  // window and the check read «leaves the screen» for a point in plain view (2026-12-09, four-option stacked blocks).
  const points = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; if (!dv) return 'null'; const dots = [...dv.querySelectorAll(':scope > .dv-pane .ak-pin')].filter(vis).filter((d) => !d.closest('.dv-twin')); const last = dots[dots.length - 1]; const r = last && last.getBoundingClientRect(); const perPane = [...dv.querySelectorAll(':scope > .dv-pane')].map((p) => p.querySelectorAll('.ak-pin').length); const frame = last && last.closest('.ak-frame'); const fr = frame && frame.getBoundingClientRect(); const pane = last && last.closest('.dv-pane'); const pr = pane && pane.getBoundingClientRect(); return JSON.stringify({ text: last ? last.textContent.trim() : '', seen: !!r && r.top >= 0 && r.bottom <= innerHeight, perPane, title: last ? last.title : '', x: r ? r.left + r.width / 2 : 0, y: r ? r.top + r.height / 2 : 0, inPane: !!r && !!pr && r.left >= pr.left - 0.5 && r.right <= pr.right + 0.5 && r.top >= pr.top - 0.5, hit: !!r && (() => { const e = D.elementFromPoint(r.left + r.width / 2, r.top + r.height * 0.3); return !!e && (e === last || last.contains(e)); })() }); };
  const modesAt = (i) => { const m = all('.dv-modes')[i]; if (!m) return 'null'; const r = m.getBoundingClientRect(); return JSON.stringify([r.left, r.top]); };
  const zoomBar = () => { const z = D.querySelector('.ak-zoom'); if (!z) return 'null'; const btns = [...z.querySelectorAll('.dv-zbar > button')]; const sw = z.querySelector('.dv-zsw'); return JSON.stringify({ pair: z.querySelectorAll('.ak-zoom-f').length + (sw ? 1 : 0), n: btns.length, pressed: btns.findIndex((b) => b.getAttribute('aria-pressed') === 'true'), sw: !!sw, val: sw ? Number(sw.getAttribute('aria-valuenow')) : null, nat: [...z.querySelectorAll('.ak-zoom-f > img')].filter(vis).filter((i) => !i.closest('.dv-zsw-b')).every((i) => Math.abs(i.getBoundingClientRect().width * devicePixelRatio - i.naturalWidth) <= 1), clip: clipOf(z) }); };
  const zoomPick = (i) => { const b = D.querySelectorAll('.ak-zoom .dv-zbar > button')[i]; if (b) b.click(); return '"ok"'; };
  const zoomSwipeRect = () => { const s = D.querySelector('.ak-zoom .dv-zsw'); if (!s) return 'null'; const r = s.getBoundingClientRect(); return JSON.stringify([r.left, r.top, r.width, r.height]); };
  const hotRows = () => String(D.querySelectorAll('.ak-pins > li.ak-hot').length);
  const closePop = () => { D.querySelectorAll('.ak-pin-pop').forEach((p) => p.blur()); return '"ok"'; };
  // The comment of block b with text in it (input event, as typing does).
  const setComment = (b, t) => { const dv = D.querySelectorAll('[data-dv]')[b]; const ta = dv && dv.querySelector('.dv-row textarea'); if (!ta) return 'false'; ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); return 'true'; };
  const pinTitle = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const p = dv && (dv.closest('.ak-q') || D).querySelector('.ak-pinic'); return JSON.stringify(p ? p.title : ''); };
  const bodyPinning = () => String(D.body.classList.contains('ak-pinning'));
  const swDot = () => JSON.stringify([...D.querySelectorAll('.dv-sw-a .ak-pin')].map((d) => getComputedStyle(d).visibility));
  const pagerEnds = () => { const s = [...D.querySelectorAll('.mk-top .dv-pager button.dv-step')]; return JSON.stringify(s.map((b) => b.disabled)); };
  // Tab into the comment of block b from what comes before it, with the field just under the window's edge.
  const tabFrom = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const ta = dv && dv.querySelector('.dv-row textarea'); if (!ta) return 'false'; const tabbable = [...D.querySelectorAll('a[href], button, textarea, input, select, [tabindex]')].filter((e) => e.tabIndex >= 0 && vis(e) && !e.disabled && !e.closest('[inert]')); const i = tabbable.indexOf(ta); const prev = tabbable[i - 1]; if (!prev) return 'false'; scrollBy(0, ta.getBoundingClientRect().top - innerHeight + 4); prev.focus({ preventScroll: true }); return 'true'; };
  const focusedInView = () => { const a = D.activeElement; if (!a) return 'null'; const r = a.getBoundingClientRect(); return JSON.stringify({ tag: a.tagName, inView: r.top >= 0 && r.bottom <= innerHeight + 0.5 }); };
  const noteGrows = (b) => { const dv = D.querySelectorAll('[data-dv]')[b]; const host = dv && (dv.closest('.ak-q') || dv); const t = host && [...host.querySelectorAll('.ak-pins textarea')].pop(); if (!t) return 'null'; t.focus(); t.value = 'a\nb\nc\nd\ne\nf'; t.dispatchEvent(new Event('input', { bubbles: true })); return JSON.stringify([t.scrollHeight, t.clientHeight]); };
  const eye = () => { const b = all('.dv-mk-t')[0]; if (!b) return 'null'; const before = [b.getAttribute('aria-pressed'), b.innerHTML, b.title]; b.click(); const after = [b.getAttribute('aria-pressed'), b.innerHTML, b.title]; const chip = all('.dv-notes li > b')[0]; const dim = chip ? Number(getComputedStyle(chip).opacity) < 1 : true; b.click(); return JSON.stringify({ changed: before[0] !== after[0] && before[1] !== after[1] && before[2] !== after[2], dim }); };
  const inViewQ = () => { const qs = [...D.querySelectorAll('.ak-q')]; return String(Math.max(0, qs.filter((x) => x.getBoundingClientRect().top < innerHeight * 0.4).length - 1)); };
  // The zoom of a live frame: its pins 24px and off the words.
  const zoomFrame = () => { const z = D.querySelector('.ak-zoom'); const f = z && z.querySelector('.frame'); if (!f) return 'null'; const words = wordsIn(f); const pins = [...z.querySelectorAll('.mk-pin')].filter(vis).map((p) => { const q = p.getBoundingClientRect(); return [q.width, cover(q, words), p.textContent.trim()]; }); return JSON.stringify({ pins }); };
  // Each picture opened large against the same picture in the page (round 6): what was drawn, and where its marks sit
  // as [name, shown, centre x, centre y] in fractions of the picture, so the two sizes compare.
  const picIn = (b, side) => { const dv = D.querySelectorAll('[data-dv]')[b]; return dv ? [...dv.querySelectorAll(':scope > .dv-pane .dv-screen :is(.ak-frame, .frame)')].filter(vis)[side || 0] || null : null; };
  const relTo = (q, r) => [(q.left + q.width / 2 - r.left) / r.width, (q.top + q.height / 2 - r.top) / r.height];
  const shotMarks = (host, r) => [...host.querySelectorAll('.ak-mk .mk-pin, .ak-mk path, .ak-mk > :is(.ak-pad, .ak-gap)')].map((m, i) => ['mark ' + (i + 1), vis(m)].concat(relTo(m.getBoundingClientRect(), r)));
  const layerMarks = (layer, r) => !layer ? [] : [...layer.querySelectorAll(':scope > .dv-mk')].map((m) => ['mark ' + (Number(m.dataset.i) + 1), vis(m)].concat(relTo(m.getBoundingClientRect(), r))).concat([...layer.querySelectorAll(':scope > .mk-pin')].map((m, j) => ['pin ' + m.textContent.trim() + ' (' + (j + 1) + ' in order)', vis(m)].concat(relTo(m.getBoundingClientRect(), r))));
  const zoomRef = (b, side) => {
    const f = picIn(b, side); if (!f) return 'null';
    if (f.matches('.frame')) {
      const r = f.getBoundingClientRect();
      const layer = f.closest('.dv-pane') && f.closest('.dv-pane').querySelector(':scope > .dv-marks');
      return JSON.stringify({ kind: 'frame', w: f.offsetWidth, marks: layerMarks(layer, r), x: scrollX, y: scrollY });
    }
    // A video half (round 7) opens large at its own pixels too.
    const vid = f.querySelector(':scope > video');
    if (vid) return JSON.stringify({ kind: 'video', src: vid.currentSrc || vid.src, x: scrollX, y: scrollY });
    // A scene (round 8) opens large at its own CSS size.
    const sc = f.querySelector(':scope > iframe');
    if (sc) return JSON.stringify({ kind: 'scene', src: sc.title, nat: Number(sc.getAttribute('width')), x: scrollX, y: scrollY });
    const img = f.querySelector(':scope > img'); if (!img) return 'null';
    return JSON.stringify({ kind: 'img', src: img.currentSrc || img.src, marks: shotMarks(f, img.getBoundingClientRect()), x: scrollX, y: scrollY });
  };
  // What is cut off in the overlay with no scroll to reach it: an edge past the start, or past the end with no scrollbar.
  const clipOf = (z) => {
    const items = [...z.querySelectorAll('.dv-zl, .ak-zoom-f')].filter(vis).map((e) => e.getBoundingClientRect());
    if (!items.length) return [];
    const zr = z.getBoundingClientRect(); const cs = getComputedStyle(z); const can = (o) => o === 'auto' || o === 'scroll';
    const L = Math.min(...items.map((q) => q.left)) - zr.left + z.scrollLeft, T = Math.min(...items.map((q) => q.top)) - zr.top + z.scrollTop;
    const R = Math.max(...items.map((q) => q.right)) - zr.left + z.scrollLeft, Bt = Math.max(...items.map((q) => q.bottom)) - zr.top + z.scrollTop;
    const endX = can(cs.overflowX) ? z.scrollWidth : z.clientWidth, endY = can(cs.overflowY) ? z.scrollHeight : z.clientHeight;
    const out = [];
    if (L < -0.5) out.push('on the left by ' + Math.round(-L) + ' px');
    if (T < -0.5) out.push('at the top by ' + Math.round(-T) + ' px');
    if (R > endX + 0.5) out.push('on the right by ' + Math.round(R - endX) + ' px');
    if (Bt > endY + 0.5) out.push('at the bottom by ' + Math.round(Bt - endY) + ' px');
    return out;
  };
  const zoomNow = () => {
    const z = D.querySelector('.ak-zoom'); if (!z) return 'null';
    const fr = z.querySelector('.dv-zl > .frame');
    const r = fr && fr.getBoundingClientRect();
    const frame = fr ? { w: r.width, h: r.height, marks: layerMarks(z.querySelector('.dv-zl > .dv-marks'), r) } : null;
    const imgs = [...z.querySelectorAll('.ak-zoom-f > img')].filter(vis).filter((i) => !i.closest('.dv-zsw-b')).map((i) => { const r = i.getBoundingClientRect(); return { src: i.currentSrc || i.src, w: r.width, h: r.height, dpr: devicePixelRatio, nat: i.naturalWidth, marks: shotMarks(i.parentElement, r) }; });
    const vids = [...z.querySelectorAll('.ak-zoom-f > video')].filter(vis).filter((v) => !v.closest('.dv-zsw-b')).map((v) => { const r = v.getBoundingClientRect(); return { src: v.currentSrc || v.src, w: r.width, dpr: devicePixelRatio, nat: v.videoWidth }; });
    const scenes = [...z.querySelectorAll('.ak-zoom-f > iframe')].filter(vis).map((i) => ({ src: i.title, w: i.getBoundingClientRect().width }));
    // Where a click closes it: the middle of the first picture's part on screen (not a swipe, whose click moves its line,
    // nor a scene, whose clicks are its own: since round 12 a card can put the scene first).
    const hit = [...z.querySelectorAll('.dv-zl, .ak-zoom-f')].filter(vis).filter((e) => !e.closest('.dv-zsw') && !e.querySelector('iframe')).map((e) => { const q = e.getBoundingClientRect(); const l = Math.max(q.left, 0), t = Math.max(q.top, 0), rr = Math.min(q.right, z.clientWidth), bb = Math.min(q.bottom, z.clientHeight); return rr > l && bb > t ? [(l + rr) / 2, (t + bb) / 2] : null; }).find(Boolean) || [4, innerHeight / 2];
    return JSON.stringify({ clip: clipOf(z), frame, imgs, vids, scenes, hit, x: scrollX, y: scrollY });
  };
  const restoreState = () => { const sw = D.querySelector('.dv-swiping'); const s = D.querySelector('.dv-sw-in'); return JSON.stringify({ swipe: !!sw, x: s ? Number(s.getAttribute('aria-valuenow')) : null, sides: [...D.querySelectorAll('[data-dv]')].map((_d, b) => sides(b)) }); };
  window.__ck = { otherBlock, modesAt, zoomBar, zoomPick, zoomSwipeRect, hotRows, closePop, setComment, pinTitle, bodyPinning, swDot, pagerEnds, tabFrom, focusedInView, facts, measure, centre, text, count, swipeX, pins, unpin, blockOf, pinic, lit, state, frameIn, focusComment, ready, modal, keyOrder, picked, copyLook, copied, takeAll, sides, cardsOf, cardAt, lastCard, viewsOff, focusPicture, focusSlider, swipeLayout, hotPins, swipePins, points, noteGrows, eye, inViewQ, zoomFrame, zoomRef, zoomNow, restoreState };
  return 'ok';
})()`;

// ---- driving the page ----
interface Pg {
  goto(url: string): Promise<unknown>;
  reload(): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  mouse: { move(x: number, y: number, o?: { steps: number }): Promise<void>; down(o?: { button: 'left' | 'right' }): Promise<void>; up(o?: { button: 'left' | 'right' }): Promise<void>; click(x: number, y: number): Promise<void>; wheel(dx: number, dy: number): Promise<void> };
  keyboard: { press(key: string): Promise<void> };
  screenshot(options: { path: string; fullPage?: boolean }): Promise<unknown>;
  on(event: 'pageerror', handler: (e: Error) => void): unknown;
}
interface Ctx { newPage(): Promise<Pg>; close(): Promise<void>; addInitScript(script: string): Promise<void> }
interface Br { newContext(options: { viewport: { width: number; height: number } }): Promise<Ctx>; close(): Promise<void> }
interface Pw { chromium: { executablePath(): string; launch(options: { headless: boolean; executablePath?: string }): Promise<Br> } }
const isPw = (m: unknown): m is Pw => isRec(m) && isRec(m['chromium']) && typeof m['chromium']['launch'] === 'function' && typeof m['chromium']['executablePath'] === 'function';

function findPlaywright(): Pw | null {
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

function chromiumPath(pw: Pw): string {
  const given = process.env['REPORT_CHROMIUM'];
  if (given !== undefined && given !== '') return given;
  if (existsSync(pw.chromium.executablePath())) return '';
  const cache = process.platform === 'win32' ? join(process.env['LOCALAPPDATA'] ?? '', 'ms-playwright') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return '';
  const exes = process.platform === 'win32' ? ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'] : process.platform === 'darwin' ? ['chrome-mac/Chromium.app/Contents/MacOS/Chromium'] : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const d of dirs) for (const e of exes) if (existsSync(join(cache, d, e))) return join(cache, d, e);
  return '';
}

const call = async (page: Pg, fn: string, ...args: (string | number)[]): Promise<unknown> => parse(await page.evaluate(`__ck.${fn}(${args.map((a) => JSON.stringify(a)).join(',')})`));
const point = (v: unknown): [number, number] | null => {
  const a = list(v).map(num);
  return a.length >= 2 ? [a[0] ?? 0, a[1] ?? 0] : null;
};

/** Waits until the page has laid itself out, then installs the probe. */
async function settled(page: Pg): Promise<void> {
  for (let i = 0; i < 50 && (await page.evaluate('!document.documentElement.classList.contains("dv-pending") && document.readyState === "complete"')) !== true; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(400);
  await page.evaluate(PROBE);
}

/** What checkOne found worth saying that fails nothing (a look choice without screens); printed under its run. */
const warned: string[] = [];
/** Every check on one page at one width; returns the failures. */
async function checkOne(page: Pg, url: string, shots: string, tag: string): Promise<string[]> {
  const fails: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => { errors.push(e.message); });
  await page.goto(url);
  await settled(page);
  if (shots !== '') {
    await page.screenshot({ path: join(shots, `${tag}-top.png`) });
    await page.screenshot({ path: join(shots, `${tag}-full.png`), fullPage: true });
  }
  fails.push(...judge(toFacts(await call(page, 'facts'))));
  // Round 7: swipe by default, motion shown moving and in sync; then every pair goes side by side, the state the
  // checks below were written from (each turns swipe on and off itself).
  fails.push(...judgeMedia(toMedia(parse(await page.evaluate(MEDIA_PROBE)))));
  fails.push(...judgeSplit(toSplit(parse(await page.evaluate(SPLIT_PROBE)))));
  fails.push(...judgeComparisons(toComparisons(parse(await page.evaluate(COMPARE_PROBE)))));
  const cards = judgeCards(toCards(parse(await page.evaluate(CARDS_PROBE))));
  fails.push(...cards.fails);
  warned.push(...cards.warns);
  const dvAll = num(await page.evaluate('document.querySelectorAll("[data-dv]").length'));
  for (let b = 0; b < dvAll; b++) fails.push(...(await checkPlaying(page, b)));
  await page.evaluate('document.querySelectorAll("[data-dv].dv-swiping > .dv-modes > [data-mode=side]").forEach((b) => b.click())');
  await page.waitForTimeout(300);
  const base = toBoxes(await call(page, 'measure'));
  const still = async (what: string, free: (k: string) => boolean = () => false): Promise<void> => {
    await page.waitForTimeout(220);
    const m = moved(base, toBoxes(await call(page, 'measure')), TOL, free);
    if (m.length > 0) fails.push(`moved on ${what}: ${m.slice(0, 4).join('; ')}${m.length > 4 ? ` (+${m.length - 4})` : ''}`);
  };
  const at = async (sel: string, i: number): Promise<[number, number] | null> => point(await call(page, 'centre', sel, i));
  const look = async (): Promise<[string, string] | null> => {
    const l = list(await call(page, 'copyLook')).map(str);
    return l.length === 2 ? [l[0] ?? '', l[1] ?? ''] : null;
  };
  const qCount = num(await page.evaluate('document.querySelectorAll(".ak-q").length'));
  // The copy button says where the answers stand: none yet, then all of them in the brand colour.
  const none = await look();
  const alpha = (c: string): number => { const m = /rgba?\(([^)]*)\)/u.exec(c); const p = (m?.[1] ?? '').split(/[ ,/]+/u).filter((x) => x !== ''); return p.length > 3 ? Number(p[3]) : 1; };
  if (none !== null && qCount > 0 && alpha(none[1]) >= 0.5) fails.push(`the copy button is a filled one while nothing is answered («${none[0]}»)`);
  // «Take recommended» fills what is open and then shows it is done; a before/after answer copies without its description.
  const took = await call(page, 'takeAll');
  if (isRec(took)) {
    if (took['after'] !== true) fails.push('«take recommended» stays active after it filled every answer');
    const text = str(await call(page, 'copied'));
    const pairNs = list(await page.evaluate('[...document.querySelectorAll(".ak-q")].filter((q) => q.querySelector(".dv-opt[data-hint]") !== null).map((q) => q.dataset.n ?? "")')).map(str);
    const noisy = describedPairAnswers(text, pairNs);
    if (noisy.length > 0) fails.push(`a before/after answer copies its description too: «${noisy[0] ?? ''}»`);
  }
  /* Round 12: every card of every block. A click on it puts its screen on the right, «слева» on the left, and moves
     nothing; one screen never shows on both sides; its pick fills that card alone, says «Выбрано» and moves nothing. */
  const cardsRead = async (b: number): Promise<Record<string, unknown>[]> => list(await call(page, 'cardsOf', b)).filter(isRec);
  const sidesOf = async (b: number): Promise<string[]> => list(await call(page, 'sides', b)).map(str);
  // A shown card: a click puts it on the right, «слева» on the left (its own function: inside the loop it nested too deep).
  const showCard = async (b: number, k: number, key: string, who: string): Promise<void> => {
    const t = point(await call(page, 'cardAt', b, k, 'text'));
    if (t !== null) {
      await page.mouse.move(t[0], t[1]);
      await still(`hover on ${who}`);
      await page.mouse.click(t[0], t[1]);
      await still(`a click on ${who}`);
      const sd = await sidesOf(b);
      if (sd[1] !== key) fails.push(`a click on ${who} («${key}») shows «${sd[1] ?? ''}» on the right`);
      if (sd.length === 2 && sd[0] === sd[1]) fails.push(`after a click on ${who} one screen shows on both sides`);
      for (const v of list(await call(page, 'viewsOff', b)).map(str)) fails.push(`after a click on ${who} another view of its question still shows «${v}»`);
    }
    const l = point(await call(page, 'cardAt', b, k, 'side'));
    if (l === null) return;
    await page.mouse.click(l[0], l[1]);
    await still(`«слева» on ${who}`);
    const sd = await sidesOf(b);
    if (sd[0] !== key) fails.push(`«слева» on ${who} («${key}») shows «${sd[0] ?? ''}» on the left`);
    if (sd.length === 2 && sd[0] === sd[1]) fails.push(`after «слева» on ${who} one screen shows on both sides`);
  };
  for (let b = 0; b < dvAll; b++) {
    const cs = await cardsRead(b);
    for (let k = 0; k < cs.length; k++) {
      const c = cs[k] ?? {};
      const key = str(c['key']);
      const who = `card ${k + 1} of block ${b + 1}`;
      if (c['on'] === true) await showCard(b, k, key, who);
      const p = point(await call(page, 'cardAt', b, k, 'pick'));
      if (p === null) continue;
      const word = str(c['word']);
      if (c['pressed'] !== true && !/^(Выбрать|Take)$/u.test(word)) fails.push(`the pick of ${who} says «${word}» before it is picked`);
      await page.mouse.move(p[0], p[1]);
      await still(`hover on the pick of ${who}`);
      await page.mouse.click(p[0], p[1]);
      await still(`the pick of ${who}`);
      const now = await cardsRead(b);
      const mine = now[k] ?? {};
      if (mine['picked'] !== true || mine['pressed'] !== true) fails.push(`the pick of ${who} does not fill its card`);
      if (!/^(Выбрано|Taken)$/u.test(str(mine['word']))) fails.push(`the pick of ${who} says «${str(mine['word'])}» once picked, not «Выбрано»`);
      const others = now.filter((_x, j) => j !== k);
      if (others.some((x) => x['picked'] === true)) fails.push(`the pick of ${who} leaves another card of its block filled`);
      if (others.some((x) => x['bg'] === mine['bg'])) fails.push(`the card picked by ${who}'s pick looks like the others`);
    }
  }
  const answeredN = num(await page.evaluate('document.querySelectorAll(".ak-q.ak-done").length'));
  const answeredAll = answeredN === qCount;
  const done = await look();
  if (none !== null && done !== null && answeredN > 0) {
    if (none[0] === done[0]) fails.push(`the copy button says «${none[0]}» with no answer and with answers alike`);
    if (answeredAll && none[1] === done[1]) fails.push('the copy button looks the same when every answer is given');
    if (/все 1\b|all 1\b/u.test(done[0])) fails.push(`one question, and the copy button counts it: «${done[0]}»`);
  }
  if (done !== null) {
    await call(page, 'copied');
    await page.waitForTimeout(3000);
    const after = await look();
    if (after !== null && !/Скопировано|Copied/u.test(after[0])) fails.push(`the copied state is gone within 3 s («${after[0]}»)`);
  }
  // A picture opens from the keyboard.
  if (num(await call(page, 'count', '.dv-pane .dv-screen :is(.ak-frame, .frame)')) > 0) {
    if ((await call(page, 'focusPicture')) === true) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      if (!isRec(await call(page, 'modal'))) fails.push('Enter on a picture does not open it large');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    } else fails.push('no picture is a Tab stop, so it cannot be opened large from the keyboard');
  }
  // Swipe: on, its layout, chips, keys, the right button, a click, a drag, a point in swipe, off.
  const modes = num(await call(page, 'count', '.dv-modes'));
  for (let m = 0; m < modes; m++) {
    const b = num(await call(page, 'blockOf', '.dv-modes', m));
    const on = await at('.dv-modes > [data-mode="swipe"]', m);
    if (on === null) continue;
    const stacked = (await page.evaluate(`document.querySelectorAll('[data-dv]')[${b}].classList.contains('dv-stack')`)) === true;
    const sw0 = list(await call(page, 'modesAt', m)).map(num);
    await page.mouse.click(on[0], on[1]);
    // A stacked pair gets shorter in swipe: only the switch just pressed must stay where it was on the screen.
    if (stacked) {
      await page.waitForTimeout(220);
      const sw1 = list(await call(page, 'modesAt', m)).map(num);
      if (Math.abs((sw0[0] ?? 0) - (sw1[0] ?? 0)) > 0.5 || Math.abs((sw0[1] ?? 0) - (sw1[1] ?? 0)) > 0.5) fails.push(`swipe on in block ${b + 1} moved its switch on the screen`);
    } else await still(`swipe on (block ${b + 1})`);
    const lay = await call(page, 'swipeLayout');
    if (isRec(lay)) {
      fails.push(...list(lay['out']).map((x) => `block ${b + 1}: ${str(x)}`));
      const hit = lay['hit'];
      if (isRec(hit) && hit['on'] !== true) fails.push(`block ${b + 1}: a chip in swipe cannot be hovered (something lies over it)`);
      if (isRec(hit) && hit['on'] === true) {
        await page.mouse.move(num(hit['x']), num(hit['y']));
        await page.waitForTimeout(80);
        if (num(await call(page, 'swipePins', str(hit['n']))) > 0 && num(await call(page, 'hotPins')) === 0) fails.push(`block ${b + 1}: hovering a chip in swipe lights no pin`);
      }
    }
    if ((await call(page, 'focusSlider')) === true) {
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      const x = num(await call(page, 'swipeX'));
      if (Math.abs(x - 5) > 0.5) fails.push(`swipe keys in block ${b + 1}: Home then ArrowRight put the line at ${fmt(x)} %, not 5 %`);
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
    }
    const s = list(await call(page, 'centre', '.dv-sw-in', 0)).map(num);
    if (s.length === 4) {
      const [cx = 0, cy = 0, w = 0] = s;
      const x0 = num(await call(page, 'swipeX'));
      await page.mouse.move(cx + w * 0.3, cy);
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      await page.keyboard.press('Escape');
      if (Math.abs(num(await call(page, 'swipeX')) - x0) > 0.5) fails.push(`swipe in block ${b + 1}: the right mouse button moves the line`);
      await page.mouse.click(cx, cy);
      await page.waitForTimeout(200);
      if (!isRec(await call(page, 'modal'))) fails.push(`swipe in block ${b + 1}: a click on the picture does not open it large`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      const s1 = list(await call(page, 'centre', '.dv-sw-in', 0)).map(num);
      const [dx = 0, dy = 0, dw = 0] = s1;
      await page.mouse.move(dx, dy);
      await page.mouse.down();
      for (let k = 1; k <= 5; k++) await page.mouse.move(dx - (dw * 0.25 * k) / 5, dy);
      await page.mouse.up();
      const x = num(await call(page, 'swipeX'));
      if (Math.abs(x - 25) > 3) fails.push(`swipe drag in block ${b + 1} left the divider at ${fmt(x)} % (wanted 25 %)`);
      const pin = point(await call(page, 'pinic', b));
      if (pin !== null) {
        const before = num(await call(page, 'pins', b));
        await page.mouse.click(pin[0], pin[1]);
        const s2 = list(await call(page, 'centre', '.dv-sw-in', 0)).map(num);
        await page.mouse.click((s2[0] ?? 0) + (s2[2] ?? 0) * 0.3, s2[1] ?? 0);
        await page.waitForTimeout(250);
        if (num(await call(page, 'pins', b)) <= before) fails.push(`pin mode in swipe placed no point in block ${b + 1}`);
        await call(page, 'unpin', b);
      }
    }
    const off = await at('.dv-modes > [data-mode="side"]', m);
    const sw2 = list(await call(page, 'modesAt', m)).map(num);
    if (off !== null) await page.mouse.click(off[0], off[1]);
    if (stacked) {
      await page.waitForTimeout(220);
      const sw3 = list(await call(page, 'modesAt', m)).map(num);
      if (Math.abs((sw2[1] ?? 0) - (sw3[1] ?? 0)) > 0.5) fails.push(`swipe off in block ${b + 1} moved its switch on the screen`);
    } else await still(`swipe off (block ${b + 1})`);
  }
  // A point: lettered, on screen after it is placed, its note grows; an empty note copies nothing after the point.
  // A number, not a string: num() reads a string as 0, and this check (and the pin-mode one below) never ran (round 4).
  const blocks = num(await page.evaluate('document.querySelectorAll("[data-dv]").length'));
  for (let b = 0; b < blocks; b++) {
    const pin = point(await call(page, 'pinic', b));
    if (pin === null) continue;
    await page.mouse.click(pin[0], pin[1]);
    const spot = point(await call(page, 'frameIn', b, 0, 0.3, 0.25));
    if (spot === null) continue;
    await page.mouse.click(spot[0], spot[1]);
    await page.waitForTimeout(250);
    const pt = await call(page, 'points', b);
    await call(page, 'closePop');
    if (isRec(pt)) {
      if (/^\d+$/u.test(str(pt['text']))) fails.push(`a point of yours is numbered «${str(pt['text'])}», like the chat's marks`);
      if (pt['seen'] !== true) fails.push('the picture with a point just placed leaves the screen');
      if (str(pt['title']) === '') fails.push('a point of yours says nothing on hover');
      await page.mouse.move(num(pt['x']), num(pt['y']));
      await page.waitForTimeout(80);
      if (num(await call(page, 'hotRows')) === 0) fails.push('hovering a point of yours does not light its row');
    }
    // At the picture's edge a point shows whole (round 4: at 2 % it was cut).
    const p1 = point(await call(page, 'pinic', b));
    if (p1 !== null) await page.mouse.click(p1[0], p1[1]);
    const edge = point(await call(page, 'frameIn', b, 0, 0.02, 0.5));
    if (edge !== null) await page.mouse.click(edge[0], edge[1]);
    await page.waitForTimeout(150);
    await call(page, 'closePop');
    const pe = await call(page, 'points', b);
    if (isRec(pe) && (pe['inPane'] !== true || pe['hit'] !== true)) fails.push('a point at the edge of a picture is cut or covered');
    await page.keyboard.press('Escape');
    // In swipe a point on the left screen hides where the line hides that screen.
    if (num(await call(page, 'count', '.dv-modes')) > 0 && num(await call(page, 'blockOf', '.dv-modes', 0)) === b) {
      const on = await at('.dv-modes > [data-mode="swipe"]', 0);
      if (on !== null) await page.mouse.click(on[0], on[1]);
      if ((await call(page, 'focusSlider')) === true) {
        await page.keyboard.press('Home');
        if (list(await call(page, 'swDot')).map(str).some((v) => v !== 'hidden')) fails.push('in swipe a point of the left screen still shows with the line at 0 %');
        await page.keyboard.press('End');
      }
      const off = await at('.dv-modes > [data-mode="side"]', 0);
      if (off !== null) await page.mouse.click(off[0], off[1]);
    }
    const text = str(await call(page, 'copied'));
    if (/: —\s*$/mu.test(text)) fails.push('a point with an empty note copies as «: —»');
    const g = list(await call(page, 'noteGrows', b)).map(num);
    if (g.length === 2 && (g[0] ?? 0) > (g[1] ?? 0) + 1) fails.push(`a point's note does not grow with its text (${fmt(g[1] ?? 0)} px for ${fmt(g[0] ?? 0)})`);
    await call(page, 'unpin', b);
    // A comment with a blank line copies it empty; in pin mode the button says what to do when the field holds text.
    if ((await call(page, 'setComment', b, 'a\n\nb')) === true) {
      const t = str(await call(page, 'copied'));
      if (/^[ \t]+$/mu.test(t)) fails.push('a blank line of a comment copies as spaces');
      const pi = point(await call(page, 'pinic', b));
      if (pi !== null) {
        await page.mouse.click(pi[0], pi[1]);
        if (!/Нажми|Click/u.test(str(await call(page, 'pinTitle', b)))) fails.push('in pin mode, with text in the comment, nothing says to click a picture');
        await page.keyboard.press('Escape');
      }
      await call(page, 'setComment', b, '');
    }
    break;
  }
  // Pin mode ends when the page goes to another block by the keys, as by the pager (round 4).
  if (qCount > 1) {
    const pi = point(await call(page, 'pinic', 0));
    if (pi !== null) {
      await page.mouse.click(pi[0], pi[1]);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      if ((await call(page, 'bodyPinning')) === true) fails.push('pin mode stays on after ArrowRight goes to the next block');
      await page.keyboard.press('Escape');
    }
  }
  // The pager's arrows are off at the ends.
  if (list(await call(page, 'pagerEnds')).length === 2) {
    await page.evaluate('window.scrollTo(0, 0)');
    await page.waitForTimeout(300);
    if (list(await call(page, 'pagerEnds'))[0] !== true) fails.push('at the first block the pager\'s back arrow is still on');
    await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
    await page.waitForTimeout(300);
    if (list(await call(page, 'pagerEnds'))[1] !== true) fails.push('at the last block the pager\'s next arrow is still on');
  }
  // Tab into a comment lands it inside the window.
  for (let b = 0; b < Math.min(blocks, 3); b++) {
    if ((await call(page, 'tabFrom', b)) !== true) continue;
    await page.keyboard.press('Tab');
    await page.waitForTimeout(250);
    const f = await call(page, 'focusedInView');
    if (isRec(f) && f['tag'] === 'TEXTAREA' && f['inView'] !== true) fails.push(`Tab into the comment of block ${b + 1} leaves it under the window's edge`);
  }
  // Pin mode stays in its block, and a click elsewhere ends it and does its own job.
  if (blocks > 1) {
    const pin = point(await call(page, 'pinic', 0));
    if (pin !== null) {
      await page.mouse.click(pin[0], pin[1]);
      const lit = num(await call(page, 'lit', 0));
      if (lit > 0) fails.push(`pin mode in block 1 lights ${lit} pictures in other blocks`);
      const ob = num(await call(page, 'otherBlock', 0));
      const other = ob > 0 ? point(await call(page, 'frameIn', ob)) : null;
      if (other !== null) {
        await page.mouse.click(other[0], other[1]);
        await page.waitForTimeout(200);
        const st = await call(page, 'state');
        if (isRec(st) && (st['pinning'] === true || st['zoom'] !== true)) fails.push('a click on a picture in another block while pin mode is on does not end it and open the picture');
      }
      // Ends the zoom that click opened, or pin mode when no other block was there to end it.
      await page.keyboard.press('Escape');
    }
  }
  // A picture opened large is a modal: the page behind is inert and does not scroll, focus is inside, Esc closes it; the
  // backdrop hides the page; a live frame fills the window and its pins keep 24 px, off the words.
  /** A drag on the zoom's swipe moves its line to 25 % and keeps the zoom open. */
  const zoomDrag = async (): Promise<void> => {
    const r = list(await call(page, 'zoomSwipeRect')).map(num);
    if (r.length !== 4) return;
    const [x = 0, y = 0, w = 0, h = 0] = r;
    await page.mouse.move(x + w / 2, y + h / 2);
    await page.mouse.down();
    await page.mouse.move(x + w * 0.25, y + h / 2, { steps: 4 });
    await page.mouse.up();
    const zd = await call(page, 'zoomBar');
    if (!isRec(zd) || Math.abs(num(zd['val']) - 25) > 3) fails.push('a drag on the swipe of a pair opened large does not move its line');
    if (!isRec(await call(page, 'modal'))) fails.push('a drag on the swipe of a pair opened large closes it');
  };
  const shot = point(await call(page, 'frameIn', 0));
  if (shot !== null) {
    await page.mouse.click(shot[0], shot[1]);
    await page.waitForTimeout(200);
    const y0 = await page.evaluate('scrollY');
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(150);
    const scrolled = (await page.evaluate('scrollY')) !== y0;
    const m = await call(page, 'modal');
    if (isRec(m) && (m['modal'] !== true || m['inert'] !== true || scrolled || m['focus'] !== true)) fails.push(`the picture opened large is not a modal (${JSON.stringify({ ...m, scrolled })})`);
    if (isRec(m) && m['opaque'] !== true) fails.push('the page shows through behind the picture opened large');
    if (isRec(m) && str(m['label']) === '') fails.push('the picture opened large has no name for a screen reader');
    if (isRec(m) && m['close'] !== true) fails.push('the picture opened large has no visible close button');
    const z = await call(page, 'zoomFrame');
    if (isRec(z)) {
      for (const p of list(z['pins']).map((x) => list(x))) {
        if (Math.abs(num(p[0]) - 24) > 0.5) fails.push(`pin ${str(p[2])} in the zoom is ${fmt(num(p[0]))} px, not 24`);
        if (num(p[1]) > 4) fails.push(`pin ${str(p[2])} in the zoom sits on the words (${fmt(num(p[1]))} px²)`);
      }
    }
    // A pair opened large: three layouts (side by side, one above the other, swipe), each at the pictures' own pixels
    // and scrollable to every edge (round 6); swipe works by keys and drag; the choice holds for the page (owner, round 4).
    const zb = await call(page, 'zoomBar');
    if (isRec(zb) && num(zb['pair']) >= 2) {
      if (num(zb['n']) !== 3) fails.push(`a pair opened large offers ${num(zb['n'])} layouts, not side by side / one above the other / swipe`);
      for (let i = 0; i < num(zb['n']); i++) {
        await call(page, 'zoomPick', i);
        await page.waitForTimeout(120);
        const zi = await call(page, 'zoomBar');
        if (isRec(zi) && zi['nat'] !== true) fails.push(`layout ${i + 1} of a pair opened large does not draw the pictures at their own pixels`);
        for (const c of list(isRec(zi) ? zi['clip'] : null)) fails.push(`layout ${i + 1} of a pair opened large is cut off ${str(c)} with no scroll to reach it`);
      }
      if (num(zb['n']) === 3) {
        await call(page, 'zoomPick', 2);
        await page.waitForTimeout(120);
        await page.keyboard.press('Home');
        await page.keyboard.press('ArrowRight');
        const zs = await call(page, 'zoomBar');
        if (!isRec(zs) || zs['sw'] !== true || num(zs['val']) !== 5) fails.push(`swipe in a pair opened large: Home then ArrowRight gave ${isRec(zs) ? str(String(zs['val'])) : 'nothing'} (wanted 5)`);
        await zoomDrag();
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      const again = point(await call(page, 'frameIn', 0));
      if (again !== null) await page.mouse.click(again[0], again[1]);
      await page.waitForTimeout(150);
      const zr = await call(page, 'zoomBar');
      if (num(zb['n']) === 3 && (!isRec(zr) || num(zr['pressed']) !== 2)) fails.push('the layout chosen for a pair opened large is not kept for the next one');
      await call(page, 'zoomPick', 0);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    if (isRec(await call(page, 'modal'))) fails.push('Esc does not close the picture opened large');
  }
  // Round 6: every picture of every block opened by a click and closed by a second click.
  // Marks as [name, shown, centre x, centre y] in fractions of the picture; tol is in screen pixels of the zoom.
  const marksOff = (what: string, a: unknown, z: unknown, w: number, h: number, tol: number): void => {
    const zm = new Map(list(z).map((x) => list(x)).map((x) => [str(x[0]), x]));
    for (const m of list(a).map((x) => list(x)).filter((x) => x[1] === true)) {
      const q = zm.get(str(m[0]));
      const dx = (num(q?.[2]) - num(m[2])) * w;
      const dy = (num(q?.[3]) - num(m[3])) * h;
      if (q?.[1] !== true) fails.push(`${what}: ${str(m[0])} is missing in the picture opened large`);
      else if (Math.hypot(dx, dy) > tol) fails.push(`${what}: ${str(m[0])} opened large sits ${fmt(dx)}, ${fmt(dy)} px off its spot in the page`);
    }
  };
  const sizeAndMarks = (what: string, ref: Record<string, unknown>, now: Record<string, unknown>): void => {
    if (ref['kind'] === 'frame') {
      const fr = now['frame'];
      if (!isRec(fr)) {
        fails.push(`${what}: the live frame does not open large`);
        return;
      }
      if (Math.abs(num(fr['w']) - num(ref['w'])) > 1) fails.push(`${what} opened large is ${fmt(num(fr['w']))} px wide, not its own ${fmt(num(ref['w']))} px`);
      // Boxes are drawn again on the 1:1 layout, their edges 3-14 px off the words at each size, and a pin keeps its
      // screen-pixel offset from its box: a centre may move by about that much; a pin on another corner moves far more.
      marksOff(what, ref['marks'], fr['marks'], num(fr['w']), num(fr['h']), 16);
      return;
    }
    if (ref['kind'] === 'scene') {
      const sc = list(now['scenes']).find((x) => isRec(x) && x['src'] === ref['src']);
      if (!isRec(sc)) fails.push(`${what}: the scene is not in what opened`);
      else if (Math.abs(num(sc['w']) - num(ref['nat'])) > 1) fails.push(`${what} opened large is ${fmt(num(sc['w']))} px wide, not its own ${num(ref['nat'])}`);
      return;
    }
    if (ref['kind'] === 'video') {
      const v = list(now['vids']).find((x) => isRec(x) && x['src'] === ref['src']);
      if (!isRec(v)) fails.push(`${what}: the video is not in what opened`);
      else if (Math.abs(num(v['w']) * num(v['dpr']) - num(v['nat'])) > 1) fails.push(`${what} opened large is ${fmt(num(v['w']) * num(v['dpr']))} device px wide, not its own ${num(v['nat'])}`);
      return;
    }
    const img = list(now['imgs']).find((x) => isRec(x) && x['src'] === ref['src']);
    if (!isRec(img)) {
      fails.push(`${what}: the picture is not in what opened`);
      return;
    }
    if (Math.abs(num(img['w']) * num(img['dpr']) - num(img['nat'])) > 1) fails.push(`${what} opened large is ${fmt(num(img['w']) * num(img['dpr']))} device px wide, not its own ${num(img['nat'])}`);
    marksOff(what, ref['marks'], img['marks'], num(img['w']), num(img['h']), 1.5);
  };
  /** Opens picture `side` of block `b`, checks it and closes it; false when the block has no such picture. */
  const zoomOne = async (b: number, side: number): Promise<boolean> => {
    const p = point(await call(page, 'frameIn', b, side));
    if (p === null) return false;
    await page.waitForTimeout(150);
    const ref = await call(page, 'zoomRef', b, side);
    await page.mouse.click(p[0], p[1]);
    await page.waitForTimeout(250);
    const now = await call(page, 'zoomNow');
    const what = `picture ${side + 1} of block ${b + 1}`;
    if (!isRec(ref) || !isRec(now)) {
      fails.push(`${what}: a left click does not open it large`);
      await page.keyboard.press('Escape');
      return true;
    }
    if (num(now['y']) !== num(ref['y']) || num(now['x']) !== num(ref['x'])) fails.push(`${what}: the page scrolled when it opened (${num(ref['y'])} -> ${num(now['y'])})`);
    for (const c of list(now['clip'])) fails.push(`${what} opened large is cut off ${str(c)} with no scroll to reach it`);
    sizeAndMarks(what, ref, now);
    const hit = point(now['hit']);
    if (shots !== '' && b === 0 && side === 0) await page.screenshot({ path: join(shots, `${tag}-zoom.png`) });
    await page.mouse.click(hit?.[0] ?? 4, hit?.[1] ?? 400);
    await page.waitForTimeout(200);
    if (isRec(await call(page, 'modal'))) {
      fails.push(`${what}: a second click does not close it`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    }
    const back = point(await page.evaluate('JSON.stringify([scrollX, scrollY])').then(parse));
    if (back === null || back[0] !== num(ref['x']) || back[1] !== num(ref['y'])) fails.push(`${what}: closing it leaves the page at ${back?.[1] ?? '?'}, not ${num(ref['y'])}`);
    return true;
  };
  const dvN = num(await page.evaluate('document.querySelectorAll("[data-dv]").length'));
  for (let b = 0; b < dvN; b++) for (let side = 0; side < 4 && (await zoomOne(b, side)); side++);
  // The marks switch shows its state and dims the chips' numbers with the marks.
  const eye = await call(page, 'eye');
  if (isRec(eye)) {
    if (eye['changed'] !== true) fails.push('the marks switch looks and reads the same on and off');
    if (eye['dim'] !== true) fails.push('marks hidden, the chips keep their numbers pointing at nothing');
    await still('the marks switch on and off');
  }
  // Digit keys pick the screens in their order: 1 the first (left) screen.
  const order = list(await call(page, 'keyOrder', 0)).map(str);
  const firstScreen = order[0] ?? '';
  if (firstScreen !== '') {
    await page.keyboard.press('1');
    await page.waitForTimeout(100);
    const got = str(await call(page, 'picked', 0));
    if (got !== firstScreen) fails.push(`key 1 picked «${got}», not the first screen's «${firstScreen}»`);
  }
  // Arrows pressed fast walk one question each (red team: 4 presses 40 ms apart went 2 steps).
  if (qCount >= 5) {
    await page.evaluate('window.scrollTo(0, 0)');
    await page.waitForTimeout(300);
    for (let k = 0; k < 4; k++) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(1500);
    const q = num(await call(page, 'inViewQ'));
    if (q !== 4) fails.push(`four fast ArrowRight presses ended on question ${q + 1}, not 5`);
  }
  // The comment: focus alone grows nothing.
  const sizes = list(await call(page, 'focusComment', 0)).map(num);
  if (sizes.length === 2 && Math.abs((sizes[0] ?? 0) - (sizes[1] ?? 0)) > TOL) fails.push(`the comment grows on focus alone (${fmt(sizes[0] ?? 0)} -> ${fmt(sizes[1] ?? 0)} px)`);
  const after = judge(toFacts(await call(page, 'facts'))).filter((x) => x.startsWith('horizontal scroll'));
  fails.push(...after.map((x) => `after the clicks: ${x}`));
  // A reload brings back swipe, its line and the screens in the halves (red team: back to Рядом, 50 % and Сейчас / A).
  const moving = num(await page.evaluate('document.querySelectorAll(".dv-card-on").length'));
  if (modes > 0 || moving >= 2) {
    if (modes > 0) {
      const on = await at('.dv-modes > [data-mode="swipe"]', 0);
      if (on !== null) await page.mouse.click(on[0], on[1]);
      if ((await call(page, 'focusSlider')) === true) {
        await page.keyboard.press('Home');
        for (let k = 0; k < 6; k++) await page.keyboard.press('ArrowRight');
      }
    }
    const lc = point(await call(page, 'lastCard'));
    if (lc !== null) await page.mouse.click(lc[0], lc[1]);
    const want = await call(page, 'restoreState');
    await page.reload();
    await settled(page);
    const got = await call(page, 'restoreState');
    if (JSON.stringify(want) !== JSON.stringify(got)) fails.push(`a reload does not bring back swipe, its line and the halves: ${JSON.stringify(want)} -> ${JSON.stringify(got)}`);
  }
  fails.push(...errors.map((e) => `page error: ${e}`));
  return [...new Set(fails)];
}

/** The top bar again in a window that may not keep anything (a private window): the title and the name keep their room. */
async function checkBlocked(page: Pg, url: string): Promise<string[]> {
  await page.goto(url);
  await settled(page);
  return judge(toFacts(await call(page, 'facts'))).filter((x) => x.startsWith('top bar')).map((x) => `storage blocked: ${x}`);
}

const entry = process.argv[1];
const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(real(entry)).href) {
  const args = process.argv.slice(2);
  const flag = (k: string): string | undefined => {
    const i = args.indexOf(k);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const widths = (flag('--widths') ?? '1920x1000,1440x900,1280x800').split(',').map((w) => w.split('x').map(Number));
  const shots = flag('--shots') ?? '';
  if (args.length === 0) {
    console.error('usage: node check.mts <page.html>... [--widths 1920x1000,1440x900,1280x800] [--shots <dir>]');
    process.exit(2);
  }
  const pw = findPlaywright();
  if (pw === null) {
    console.error('ERROR Playwright not found: run from a project that has it, or set REPORT_PLAYWRIGHT=<folder with its node_modules>');
    process.exit(2);
  }
  if (shots !== '') mkdirSync(shots, { recursive: true });
  const exe = chromiumPath(pw);
  const browser = await pw.chromium.launch({ headless: true, ...(exe === '' ? {} : { executablePath: exe }) });
  // One fresh context per page and width, so a pick or a point saved by one run never shows in the next.
  const one = async (file: string, w: number, h: number): Promise<number> => {
    const url = /^https?:/u.test(file) ? file : pathToFileURL(resolve(file)).href;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const fails = await checkOne(await ctx.newPage(), url, shots, `${basename(file, '.html')}-${w}`);
    await ctx.close();
    const blocked = await browser.newContext({ viewport: { width: w, height: h } });
    await blocked.addInitScript('Object.defineProperty(window, "localStorage", { get() { throw new Error("storage blocked"); } })');
    fails.push(...(await checkBlocked(await blocked.newPage(), url)));
    await blocked.close();
    console.log(`${fails.length === 0 ? 'ok  ' : 'FAIL'}  ${basename(file)} ${w}x${h}${fails.map((f) => `\n      ${f}`).join('')}`);
    for (const x of warned.splice(0)) console.log(`      warn: ${x}`);
    return fails.length;
  };
  let failed = 0;
  try {
    for (const file of args) for (const [w = 1920, h = 1000] of widths) failed += await one(file, w, h);
  } finally {
    await browser.close();
  }
  console.log(failed === 0 ? 'all checks passed' : `${failed} failures`);
  process.exit(failed === 0 ? 0 : 1);
}
