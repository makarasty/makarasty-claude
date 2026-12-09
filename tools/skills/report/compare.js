"use strict";
/* The comparison shell of every page handed to the owner (owner, 2026-12-02): report.mts pages and LifeLines mockup
   choice pages. The one source is this file (built to compare.js) + compare.css; LifeLines kit/decide.js and decide.css
   are byte copies of compare.js and compare.css. Inlined before ask.js; runs after it (DOMContentLoaded), so ask.js owns
   picks and saving. check.mts beside it is the automatic check every page passes before it is sent.
   Markup: <div data-dv> holds <section class="dv-opt" data-dv-opt="now"|"A"|... data-title data-line [data-ak] [data-pick]>,
   each starting with its screen (a .frame of live HTML, a figure, img, video or iframe), then an optional <ol class="dv-notes">
   (li data-short is the chip, the li text the note on hover, li n matches .mk-pin n) and <p class="dv-sure">. The question is
   the .dv-q inside the block or the .ak-q around it. data-ak names the ask.js option (its data-v) a screen picks; with no
   data-ak at all, variant i picks option i and "now" the last ("keep as is"). Layout «Лента» (owner, 2026-12-09, picked
   from three prototypes): one stage (the halves, or the swipe card over them) and under it a ribbon of equal cards, one
   per option, each with its thumbnail, name, first sentence and its own pick; a click on a card puts its screen on the
   right, Shift+click or «слева» on the left. Options no screen picks are cards without a thumbnail. #B opens variant B
   on the right. html.dv-on without data-dv (a report without pictures) gets bar and foot. */
(() => {
    const D = document;
    const root = D.documentElement;
    const blocks = [...D.querySelectorAll('[data-dv]')];
    if (blocks.length === 0 && !root.classList.contains('dv-on'))
        return;
    root.classList.add('dv-pending', 'dv-on');
    // The page hides itself until measured; a throw before start() (a privacy add-on faking canvas, LifeLines 2026-12-07:
    // a blank page in the owner's Firefox) must never leave it hidden for good.
    const unhide = () => { root.classList.remove('dv-pending'); };
    addEventListener('error', unhide, { once: true });
    setTimeout(unhide, 5000);
    const ru = !/^en/iu.test(root.lang || 'ru');
    const L = ru
        ? { take: 'Выбрать', taken: 'Выбрано', left: 'слева', leftTip: 'Показать на шторке слева', cardHint: 'Щелчок — показать справа; Shift+щелчок или «слева» — слева.', rec: 'рекомендую', now: 'сейчас', keep: 'Оставить как сейчас', ref: 'Для сравнения', proof: 'Чем проверено', of: (a, b) => `${a} из ${b}`, block: (a, b) => `Блок ${a} из ${b}`, all: 'Все макеты', prev: 'Предыдущий блок', next: 'Следующий блок', prevPage: 'Предыдущий макет', nextPage: 'Следующий макет', side: 'Рядом', stacked: 'Друг под другом', swipe: 'Шторка', modes: 'Как сравнить', which: 'Какой вариант оставить?', marksOn: 'Рамки показаны · нажми, чтобы скрыть', marksOff: 'Рамки скрыты · нажми, чтобы показать', copyName: 'нажми, чтобы скопировать', divider: 'Граница шторки', playPause: 'Пуск или пауза для обеих половин', scrub: 'Время в обеих половинах', time: (t, n) => `${t.toFixed(1).replace('.', ',')} из ${n.toFixed(1).replace('.', ',')} с` }
        : { take: 'Take', taken: 'Taken', left: 'left', leftTip: 'Show on the left of the swipe', cardHint: 'Click: show on the right; Shift+click or «left»: on the left.', rec: 'recommended', now: 'now', keep: 'Keep as it is', ref: 'For comparison', proof: 'How it was checked', of: (a, b) => `${a} of ${b}`, block: (a, b) => `Block ${a} of ${b}`, all: 'All mockups', prev: 'Previous block', next: 'Next block', prevPage: 'Previous mockup', nextPage: 'Next mockup', side: 'Side by side', stacked: 'One above the other', swipe: 'Swipe', modes: 'How to compare', which: 'Which one stays?', marksOn: 'Marks shown · click to hide', marksOff: 'Marks hidden · click to show', copyName: 'click to copy', divider: 'Swipe divider', playPause: 'Play or pause both halves', scrub: 'Time in both halves', time: (t, n) => `${t.toFixed(1)} of ${n.toFixed(1)} s` };
    const el = (tag, cls = '', text) => {
        const e = D.createElement(tag);
        if (cls !== '')
            e.className = cls;
        if (text !== undefined)
            e.textContent = text;
        return e;
    };
    const svg = (paths, cls) => {
        const s = D.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('viewBox', '0 0 20 20');
        s.setAttribute('aria-hidden', 'true');
        s.setAttribute('class', cls);
        s.innerHTML = paths;
        return s;
    };
    // The shell's unit (--u, 16 px): a mockup's own root size (LifeLines draws at 0.87) never scales the shell (red team, round 4).
    const rem = () => parseFloat(getComputedStyle(root).getPropertyValue('--u')) || 16;
    const has = (s) => s !== undefined && s !== '';
    const PARTS = ['dv-line', 'dv-screen', 'dv-notes', 'dv-sure'];
    const part = (o, cls) => o.querySelector(`:scope > .${cls}`);
    /* A card's pick: «Выбрать», «Выбрано» and a tick once picked (owner, 2026-12-09, «Лента»; the card beside it names the
       option, so the button no longer has to). Both words share one cell and the tick's room is always there, so a pick
       resizes nothing (owner, round 3). */
    const pickButton = (name, onPick) => {
        const b = el('button', 'dv-pick');
        b.type = 'button';
        b.setAttribute('aria-label', `${L.take}: ${name}`);
        b.append(el('span', 'dv-pick-t', L.take), el('span', 'dv-pick-t dv-pick-on', L.taken), el('i', 'dv-tick'));
        b.onclick = (e) => {
            e.stopPropagation();
            onPick();
        };
        return b;
    };
    // A sentence ends at . ! ? not quoted as a symbol (the «?» icon's name is no end), before a capital or a digit.
    const firstSentence = (t) => /^.+?[^«\s][.!?][»")]?(?=\s+[«"(]?[А-ЯЁA-Z0-9])/u.exec(t)?.[0] ?? t;
    // Another view of the same question: called with the ids of the screens to show on its two sides.
    const peers = new WeakMap();
    /* Glyphs centred by their ink, not their line box (owner, round 3: «в круг нормально значок разместиться не может»): a
       digit or capital in a circle or pill, measured with canvas metrics in the element's own font, is moved by the
       difference between its ink centre and the box centre; a badge beside a label is moved onto the label's ink centre. */
    const pen = el('canvas').getContext('2d');
    const inkOf = (span) => {
        const text = span.textContent;
        if (pen === null || text.trim() === '' || span.getClientRects().length !== 1)
            return null;
        const cs = getComputedStyle(span);
        pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const m = pen.measureText(text);
        // The eye centres a word on its main band: cap height when it has a capital or a digit, else x-height.
        // Capitals or digits only: cap height; lowercase only: x-height; mixed («Выбрать A»): between the two, where the eye
        // puts a word's middle (red team, round 4: cap height alone left mixed words 1.3-2 px low).
        const capH = pen.measureText('H').actualBoundingBoxAscent;
        const xH = pen.measureText('x').actualBoundingBoxAscent;
        const up = /[\p{Lu}\d]/u.test(text);
        const low = /\p{Ll}/u.test(text);
        const band = up && low ? (capH + xH) / 2 : up ? capH : xH;
        const probe = el('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        span.append(probe);
        const base = probe.getBoundingClientRect().top;
        probe.remove();
        const r = span.getBoundingClientRect();
        return { x: r.left + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: base - band / 2 };
    };
    const GLYPHS = '.mk-pin, .dv-badge, .ak-n, .dv-notes li > b, .ak-rec, .dv-pick-t, .dv-modes > button, .dv-count, .dv-from > .ak-acct, .dv-from-l, .mk-top .ak-dock .ak-btn:not(.dv-mk-t) > span, .dv-all-t, .dv-all-s, .dv-proof > summary';
    // Buttons whose content (icon, letter, words) sits centred as one group: the visible part only, by its ink.
    const GROUPS = '.dv-side, .dv-pick, .dv-modes > button, .ak-pinic, .dv-all, .mk-top .ak-dock .ak-btn';
    // What a page keeps of its halves (which screens, swipe and its line) across a reload, beside ask.js's answers.
    const store = (k, v) => {
        try {
            const key = `dv:${location.pathname}|${k}`;
            if (v !== undefined)
                localStorage.setItem(key, JSON.stringify(v));
            const got = JSON.parse(localStorage.getItem(key) ?? 'null');
            return got;
        }
        catch {
            return null;
        }
    };
    /** Text rects of the words inside a live frame. */
    const wordsOf = (frame) => {
        const words = [];
        const walk = D.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
            // The frame's own pins are hidden (drawn again on the layer): their digits are no words.
            if (n.textContent === null || n.textContent.trim() === '' || n.parentElement?.closest('.mk-pin') != null || (n.parentElement !== null && getComputedStyle(n.parentElement).visibility === 'hidden'))
                continue;
            const range = D.createRange();
            range.selectNodeContents(n);
            // Only the part on show: a word scrolled out of a list or clipped by its box is no word on the picture.
            let clip = new DOMRect(-1e6, -1e6, 2e6, 2e6);
            for (let a = n.parentElement; a !== null && a !== frame.parentElement; a = a.parentElement) {
                const cs = getComputedStyle(a);
                if (cs.overflowX === 'visible' && cs.overflowY === 'visible')
                    continue;
                const c = a.getBoundingClientRect();
                const l = Math.max(clip.left, c.left);
                const t = Math.max(clip.top, c.top);
                clip = new DOMRect(l, t, Math.max(0, Math.min(clip.right, c.right) - l), Math.max(0, Math.min(clip.bottom, c.bottom) - t));
            }
            for (const r of range.getClientRects()) {
                const l = Math.max(r.left, clip.left);
                const t = Math.max(r.top, clip.top);
                const w = Math.min(r.right, clip.right) - l;
                const h = Math.min(r.bottom, clip.bottom) - t;
                if (w > 0 && h > 0)
                    words.push(new DOMRect(l, t, w, h));
            }
        }
        return words;
    };
    const cover = (r, list) => list.reduce((a, w) => a + Math.max(0, Math.min(r.right, w.right) - Math.max(r.left, w.left)) * Math.max(0, Math.min(r.bottom, w.bottom) - Math.max(r.top, w.top)), 0);
    const glyphOf = (box) => {
        let g = box.querySelector(':scope > .dv-gl');
        if (g === null) {
            if (box.textContent.trim() === '')
                return null;
            g = el('span', 'dv-gl');
            g.append(...box.childNodes);
            box.replaceChildren(g);
        }
        return g;
    };
    /** The ink box of what shows in a button: its words by canvas metrics, its icons and letter badges by their boxes. */
    const inkBox = (b) => {
        const parts = [];
        b.querySelectorAll('svg, .dv-key').forEach((x) => {
            const r = x.getBoundingClientRect();
            if (r.width > 0 && getComputedStyle(x).visibility !== 'hidden')
                parts.push(r);
        });
        const walk = D.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
            const p = n.parentElement;
            if (pen === null || p === null || n.textContent === null || n.textContent.trim() === '' || p.closest('.dv-key') !== null || getComputedStyle(p).visibility === 'hidden')
                continue;
            const range = D.createRange();
            range.selectNodeContents(n);
            const r = range.getBoundingClientRect();
            if (r.width === 0)
                continue;
            const cs = getComputedStyle(p);
            pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            // Leading spaces carry no ink.
            const lead = pen.measureText(n.textContent.slice(0, n.textContent.length - n.textContent.trimStart().length)).width;
            const m = pen.measureText(n.textContent.trim());
            parts.push({ left: r.left + lead - m.actualBoundingBoxLeft, right: r.left + lead + m.actualBoundingBoxRight, top: r.top, bottom: r.bottom });
        }
        if (parts.length === 0)
            return null;
        return { left: Math.min(...parts.map((r) => r.left)), right: Math.max(...parts.map((r) => r.right)), top: Math.min(...parts.map((r) => r.top)), bottom: Math.max(...parts.map((r) => r.bottom)) };
    };
    function centreGroups(scope) {
        scope.querySelectorAll(GROUPS).forEach((b) => {
            b.classList.add('dv-cx');
            b.style.removeProperty('--cx');
            const ink = inkBox(b);
            if (ink === null)
                return;
            const r = b.getBoundingClientRect();
            b.style.setProperty('--cx', `${(r.left + r.width / 2 - (ink.left + ink.right) / 2).toFixed(2)}px`);
        });
    }
    const centreGlyphs = (scope) => {
        scope.querySelectorAll(GLYPHS).forEach((box) => {
            const g = glyphOf(box);
            if (g === null || box.getClientRects().length === 0)
                return;
            g.style.left = '';
            g.style.top = '';
            const ink = inkOf(g);
            if (ink === null)
                return;
            const r = box.getBoundingClientRect();
            g.style.left = `${(r.left + r.width / 2 - ink.x).toFixed(2)}px`;
            g.style.top = `${(r.top + r.height / 2 - ink.y).toFixed(2)}px`;
        });
        centreGroups(scope);
        // A badge beside a label sits on the label's ink centre line.
        const PAIRS = [['.dv-head-w > .ak-rec', '.dv-head-w > .dv-head-t'], ['.ak-opt-h > .ak-rec', '.ak-opt-h > b'], ['.ak-q > h3 > .ak-n', '.ak-q > h3 > span:not(.ak-n)']];
        for (const [badgeSel, labelSel] of PAIRS) {
            scope.querySelectorAll(badgeSel).forEach((badge) => {
                const label = badge.parentElement?.querySelector(`:scope > ${labelSel.split('> ').pop() ?? ''}`) ?? null;
                if (label === null)
                    return;
                badge.style.removeProperty('--dy');
                const ink = inkOf(label);
                if (ink === null)
                    return;
                const r = badge.getBoundingClientRect();
                badge.style.setProperty('--dy', `${(ink.y - (r.top + r.height / 2)).toFixed(2)}px`);
            });
        }
    };
    /* Marks keep one calm pink dashed line on any background: the halo beside the line takes the background's lightness
       (owner, round 3: on a light screen a dark halo read as a black outline). */
    const lumOf = (rgb) => {
        const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+%?))?/u.exec(rgb);
        if (m === null)
            return null;
        const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
        if (a < 0.5)
            return null;
        return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
    };
    const backOf = (e) => {
        for (let x = e; x !== null; x = x.parentElement) {
            const l = lumOf(getComputedStyle(x).backgroundColor);
            if (l !== null)
                return l;
        }
        return 0;
    };
    /* Chips: number and short words, the full note on hover; hovering one lights its pins (the ones on show are drawn on
       the halves' top layer, found when the pointer comes). host holds the list, scope the pins it names. */
    const chipsOf = (host, scope) => {
        [...host.querySelectorAll('.dv-notes > li')].forEach((li, i) => {
            const full = li.textContent.trim();
            [...host.querySelectorAll('.mk-pin')].filter((p) => p.textContent.trim() === String(i + 1)).forEach((p) => { p.title = full; });
            li.title = full;
            li.replaceChildren(el('b', '', String(i + 1)), D.createTextNode(li.dataset['short'] ?? full));
        });
        hoverChips(host, (li) => li.closest('.dv-pane') ?? scope);
    };
    /** Hovering chip n lights pin n in the scope it names. */
    function hoverChips(host, scopeOf) {
        host.querySelectorAll('.dv-notes > li').forEach((li, i) => {
            const lit = (on) => {
                scopeOf(li).querySelectorAll('.dv-marks .mk-pin, .ak-mk .mk-pin').forEach((p) => {
                    if (p.textContent.trim() === String(i + 1))
                        p.classList.toggle('dv-hot', on);
                });
            };
            li.addEventListener('mouseenter', () => { lit(true); });
            li.addEventListener('mouseleave', () => { lit(false); });
        });
    }
    /* A size label outside its band goes above it, below, left or right, whichever covers no word of the frame (red team:
       «16 px» sat on «December»); when every side touches a word, the side that covers the least. */
    const SPOTS = [
        { bottom: 'calc(100% + 3px)', left: '50%', translate: '-50% 0' },
        { top: 'calc(100% + 3px)', left: '50%', translate: '-50% 0' },
        { right: 'calc(100% + 3px)', top: '50%', translate: '0 -50%' },
        { left: 'calc(100% + 3px)', top: '50%', translate: '0 -50%' },
    ];
    const putLabel = (b, s) => {
        b.style.cssText = '';
        Object.assign(b.style, { top: 'auto', bottom: 'auto', left: 'auto', right: 'auto' }, s);
    };
    /** Each label of host goes to the spot cost() finds cheapest. */
    const placeLabels = (host, cost) => {
        for (const b of host.querySelectorAll('.mk-out > b')) {
            let best = SPOTS[0] ?? {};
            let least = Infinity;
            for (const s of SPOTS) {
                putLabel(b, s);
                const c = cost(b.getBoundingClientRect());
                if (c < least) {
                    least = c;
                    best = s;
                }
                if (c === 0)
                    break;
            }
            putLabel(b, best);
        }
    };
    /* Marks on a live frame, drawn on a layer over it (a half, or the zoom): a box around each marked element whose edges
       keep off every word (red team: box 5 struck through «Claims»), its pin outside the box at the corner or edge that
       covers the least text (red team: pins sat on the text they marked), Figma-style pads and gaps with their size. */
    const drawLayer = (frame, layer) => {
        const base = layer.getBoundingClientRect();
        const k = parseFloat(getComputedStyle(frame).zoom) || 1;
        const words = wordsOf(frame);
        const out = [];
        const at = (cls, r, text = '') => {
            const w = r.right - r.left;
            const h = r.bottom - r.top;
            if (w <= 0 || h <= 0)
                return null;
            const d = el('i', cls);
            Object.assign(d.style, { left: `${r.left - base.left}px`, top: `${r.top - base.top}px`, width: `${w}px`, height: `${h}px` });
            if (text !== '')
                d.append(el('b', '', text));
            // A band too thin for its label carries the label outside, beside it, never over what it measures.
            if (text !== '' && (w < 40 || h < 18))
                d.classList.add('mk-out');
            out.push(d);
            return d;
        };
        // An edge is its 2px line plus the 1px halo each side; it moves outward (or a little in) until it crosses no word.
        const GROW = [4, 5, 3, 6, 7, 2, 8, 9, 10, 11, 12, 1, 13, 14, 0];
        const fitEdges = (r) => {
            // m: how far the band reaches past the line and its halo; a clear line with a pixel to spare wins, then a clear line.
            const best = (band) => {
                let pick = 3;
                let least = Infinity;
                for (const g of GROW) {
                    // A line on no word first, then a pixel to spare, then 4 px of clear space (red team, round 4: descenders touched).
                    const c = cover(band(g, 0), words) * 1e6 + cover(band(g, 1), words) * 1e3 + cover(band(g, 4), words);
                    if (c < least - 0.01) {
                        least = c;
                        pick = g;
                    }
                    if (c === 0)
                        break;
                }
                return pick;
            };
            // Twice: the top and bottom lines run as far as the sides went, the sides as far as the top and bottom went.
            let [t, b, l, rt] = [3, 3, 3, 3];
            const round = () => {
                t = best((g, m) => ({ left: r.left - l - m, right: r.right + rt + m, top: r.top - g - 1 - m, bottom: r.top - g + 3 + m }));
                b = best((g, m) => ({ left: r.left - l - m, right: r.right + rt + m, top: r.bottom + g - 3 - m, bottom: r.bottom + g + 1 + m }));
                l = best((g, m) => ({ left: r.left - g - 1 - m, right: r.left - g + 3 + m, top: r.top - t - m, bottom: r.bottom + b + m }));
                rt = best((g, m) => ({ left: r.right + g - 3 - m, right: r.right + g + 1 + m, top: r.top - t - m, bottom: r.bottom + b + m }));
            };
            round();
            round();
            return { left: r.left - l, top: r.top - t, right: r.right + rt, bottom: r.bottom + b };
        };
        const marks = [...frame.querySelectorAll('.mk-mark')];
        const boxes = marks.map((m) => fitEdges(m.getBoundingClientRect()));
        marks.forEach((m, i) => {
            const r = boxes[i];
            if (r === undefined)
                return;
            const d = at('dv-mk', r);
            d?.classList.toggle('dv-lt', backOf(m) > 0.55);
            if (d !== null)
                d.dataset['i'] = String(i);
        });
        const targets = marks.map((m) => m.getBoundingClientRect());
        const placed = [];
        const P = 24;
        // Card-like boxes of the frame (a border or a fill, at least 40x24): a pin never sits on one its own mark is not in.
        const cards = [...frame.querySelectorAll('*')].filter((e) => {
            const r = e.getBoundingClientRect();
            if (r.width < 40 || r.height < 24)
                return false;
            const cs = getComputedStyle(e);
            return (lumOf(cs.backgroundColor) !== null) || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && lumOf(cs.borderTopColor) !== null);
        });
        const dist = (x, y, r) => Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom));
        /* One rule for every pin (red team, round 4: pins sat by the neighbour's box or on the next card): the corners of its
           own box in a fixed order (top-right, top-left, bottom-right, bottom-left), then the middles of its edges; the first
           that covers no word, sits on no other card, stays in the half and is nearer to its own box than to any other. */
        frame.querySelectorAll('.mk-pin').forEach((p) => {
            const pr = p.getBoundingClientRect();
            if (pr.width === 0)
                return;
            const own = p.closest('.mk-mark');
            const oi = own === null ? -1 : marks.findIndex((m) => m === own);
            const bx = boxes[oi];
            const cx = (bx?.left ?? pr.left) / 2 + (bx?.right ?? pr.right) / 2;
            const cy = (bx?.top ?? pr.top) / 2 + (bx?.bottom ?? pr.bottom) / 2;
            const B = bx ?? { left: cx, right: cx, top: cy, bottom: cy };
            // Boxes that overlap its own (a mark inside a marked group) cannot be told apart by distance: only the others count.
            const others = boxes.filter((o, i) => i !== oi && (bx === undefined || cover(o, [bx]) === 0));
            // Its own card (the innermost box of at least 120x60 around the mark) and all inside it are home ground.
            const home = own === null ? null : (cards.filter((c) => c.contains(own) && c.getBoundingClientRect().width >= 120 && c.getBoundingClientRect().height >= 60).pop() ?? null);
            const foreign = own === null ? [] : cards.filter((c) => !c.contains(own) && !own.contains(c) && !(home?.contains(c) ?? false)).map((c) => c.getBoundingClientRect());
            const spots = [[B.right + 4, B.top - 4], [B.left - 4, B.top - 4], [B.right + 4, B.bottom + 4], [B.left - 4, B.bottom + 4], [cx, B.top - 10], [B.right + 10, cy], [cx, B.bottom + 10], [B.left - 10, cy]];
            const costAt = ([x, y]) => {
                const r = { left: x - P / 2, right: x + P / 2, top: y - P / 2, bottom: y + P / 2 };
                const halo = { left: r.left - 1, right: r.right + 1, top: r.top - 1, bottom: r.bottom + 1 };
                const outside = P * P - cover(r, [{ left: base.left, right: base.right, top: base.top, bottom: base.bottom }]);
                const nearer = others.every((o) => dist(x, y, B) < dist(x, y, o));
                return cover(halo, words) + 0.5 * cover(r, foreign) + 0.5 * cover(r, targets.filter((_t, i) => i !== oi)) + 1e4 * cover(r, placed) + 1e4 * outside + (nearer ? 0 : 500);
            };
            const costs = spots.map(costAt);
            let first = costs.findIndex((c) => c < 0.5);
            let best = spots[first] ?? spots[costs.indexOf(Math.min(...costs))] ?? [cx, cy];
            // None of the eight is clear: the nearest clear place within 14 px of the box, else within 44 px.
            if (first < 0) {
                const near = [];
                for (let dx = -40; dx <= 40; dx += 4)
                    for (let dy = -40; dy <= 40; dy += 4)
                        near.push([B.right + 4 + dx, B.top - 4 + dy], [B.left - 4 + dx, B.bottom + 4 + dy]);
                near.sort((p1, p2) => dist(p1[0], p1[1], B) - dist(p2[0], p2[1], B));
                first = near.findIndex((q) => costAt(q) < 0.5 && dist(q[0], q[1], B) <= 14);
                if (first < 0)
                    first = near.findIndex((q) => costAt(q) < 0.5);
                if (first >= 0)
                    best = near[first] ?? best;
            }
            placed.push({ left: best[0] - P / 2, right: best[0] + P / 2, top: best[1] - P / 2, bottom: best[1] + P / 2 });
            const c = el('span', 'mk-pin', p.textContent.trim());
            c.dataset['n'] = p.textContent.trim();
            c.title = p.title;
            Object.assign(c.style, { left: `${best[0] - base.left}px`, top: `${best[1] - base.top}px` });
            out.push(c);
        });
        const px = (v) => `${Math.round(v ?? 0)} px`;
        frame.querySelectorAll('[data-mk-pad]').forEach((e) => {
            const r = e.getBoundingClientRect();
            const st = getComputedStyle(e);
            const [t = 0, rt = 0, b = 0, lf = 0] = [st.paddingTop, st.paddingRight, st.paddingBottom, st.paddingLeft].map((v) => parseFloat(v));
            at('dv-pad', { left: r.left, top: r.top, right: r.right, bottom: r.top + t * k }, px(t));
            at('dv-pad', { left: r.right - rt * k, top: r.top, right: r.right, bottom: r.bottom }, px(rt));
            at('dv-pad', { left: r.left, top: r.bottom - b * k, right: r.right, bottom: r.bottom }, px(b));
            at('dv-pad', { left: r.left, top: r.top, right: r.left + lf * k, bottom: r.bottom }, px(lf));
        });
        frame.querySelectorAll('[data-mk-gap]').forEach((e) => {
            const kids = [...e.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
            kids.slice(1).forEach((n, i) => {
                const p = kids[i];
                if (p === undefined)
                    return;
                if (n.left >= p.right - 0.5)
                    at('dv-gap', { left: p.right, top: Math.max(p.top, n.top), right: n.left, bottom: Math.min(p.bottom, n.bottom) }, px((n.left - p.right) / k));
                else if (n.top >= p.bottom - 0.5)
                    at('dv-gap', { left: Math.max(p.left, n.left), top: p.bottom, right: Math.min(p.right, n.right), bottom: n.top }, px((n.top - p.bottom) / k));
            });
        });
        layer.replaceChildren(...out);
        placeLabels(layer, (r) => cover(r, words) + 1e4 * cover(r, placed));
    };
    /* PNG shots: a change box's edges move outward off any text or control (red team: the line struck through «Account
       status»): an edge is clear when the picture under its line is one flat colour. A size label outside its band goes to
       the side where the picture is flattest. The halo takes the picture's lightness along the box. */
    const pixels = new WeakMap();
    const pixelsOf = (img) => {
        const known = pixels.get(img);
        if (known !== undefined)
            return known;
        let px = null;
        const c = el('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        try {
            const g = c.getContext('2d', { willReadFrequently: true });
            g?.drawImage(img, 0, 0);
            px = g?.getImageData(0, 0, c.width, c.height).data ?? null;
        }
        catch {
            // a picture the canvas may not read keeps its marks as drawn
        }
        pixels.set(img, px);
        return px;
    };
    /** How many pixels of a picture's area are not its own colour (a period counts), every pixel looked at; Infinity when
        the area leaves the picture. */
    const busyAt = (img, x0, y0, x1, y1) => {
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        const px = pixelsOf(img);
        if (px === null)
            return 0;
        if (x0 < 0 || y0 < 0 || x1 > W || y1 > H)
            return Infinity;
        const ls = [];
        for (let x = Math.round(x0); x <= x1; x++) {
            for (let y = Math.round(y0); y <= y1; y++) {
                const i = (Math.round(Math.min(H - 1, y)) * W + Math.round(Math.min(W - 1, x))) * 4;
                ls.push((0.2126 * (px[i] ?? 0) + 0.7152 * (px[i + 1] ?? 0) + 0.0722 * (px[i + 2] ?? 0)) / 255);
            }
        }
        const med = [...ls].sort((a, b) => a - b)[ls.length >> 1] ?? 0;
        return ls.filter((l) => Math.abs(l - med) > 0.2).length;
    };
    const shotMarks = () => {
        D.querySelectorAll('.ak-frame > img').forEach((img) => {
            const mk = img.parentElement?.querySelector(':scope > .ak-mk') ?? null;
            const W = img.naturalWidth;
            const H = img.naturalHeight;
            // Done once, in the picture's own pixels, so every window width gets the same marks (red team, round 4).
            if (mk === null || W === 0 || mk.dataset['fit'] === '1')
                return;
            const px = pixelsOf(img);
            if (px === null)
                return;
            mk.dataset['fit'] = '1';
            const lum = (x, y) => {
                const i = (Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))) * 4;
                return (0.2126 * (px[i] ?? 0) + 0.7152 * (px[i + 1] ?? 0) + 0.0722 * (px[i + 2] ?? 0)) / 255;
            };
            const flat = (pts) => {
                const ls = pts.map(([x, y]) => lum(x, y));
                const med = [...ls].sort((a, b) => a - b)[ls.length >> 1] ?? 0;
                return ls.filter((l) => Math.abs(l - med) > 0.12).length / Math.max(1, ls.length);
            };
            const area = (x0, y0, x1, y1) => {
                if (x0 < 0 || y0 < 0 || x1 > W || y1 > H)
                    return 2;
                const pts = [];
                for (let x = x0; x <= x1; x += Math.max(1, (x1 - x0) / 12))
                    for (let y = y0; y <= y1; y += Math.max(1, (y1 - y0) / 8))
                        pts.push([x, y]);
                return flat(pts);
            };
            // CSS px in picture px: a 2x shot has two per CSS px.
            const dpr = W / (Number(img.getAttribute('width')) || W);
            // The line plus 4 CSS px of clear space each side (red team, round 4: descenders touched the dashes).
            const half = Math.ceil(5 * dpr);
            const line = (horiz, at, from, to) => {
                const pts = [];
                const step = Math.max(1, (to - from) / 160);
                for (let t = from; t <= to; t += step)
                    for (let o = -half; o <= half; o++)
                        pts.push(horiz ? [t, at + o] : [at + o, t]);
                return pts;
            };
            const maxG = Math.ceil(16 * dpr);
            // An edge may also step back in, up to the 5 CSS px report.mts drew it outside its spot.
            const inG = Math.round(5 * dpr);
            const r = 8 * Math.max(1, W / 1000);
            const pinHalf = 12 * dpr;
            mk.querySelectorAll('path.h.bx[data-box]').forEach((halo, i) => {
                let [a = 0, b = 0, c = 0, d = 0] = (halo.dataset['box'] ?? '').split(',').map(Number);
                const best = (test, room) => {
                    let pick = 0;
                    let least = Infinity;
                    const steps = [0];
                    for (let g = 1; g <= Math.max(maxG, inG); g++) {
                        if (g <= Math.min(maxG, room))
                            steps.push(g);
                        if (g <= inG)
                            steps.push(-g);
                    }
                    for (const g of steps) {
                        const v = test(g);
                        if (v < least - 0.001) {
                            least = v;
                            pick = g;
                        }
                        if (v < 0.01)
                            break;
                    }
                    return pick;
                };
                b -= best((g) => flat(line(true, b - g, a, c)), b);
                d += best((g) => flat(line(true, d + g, a, c)), H - d);
                a -= best((g) => flat(line(false, a - g, b, d)), a);
                c += best((g) => flat(line(false, c + g, b, d)), W - c);
                const p = `M${a + r} ${b}H${c - r}Q${c} ${b} ${c} ${b + r}V${d - r}Q${c} ${d} ${c - r} ${d}H${a + r}Q${a} ${d} ${a} ${d - r}V${b + r}Q${a} ${b} ${a + r} ${b}Z`;
                halo.setAttribute('d', p);
                halo.nextElementSibling?.setAttribute('d', p);
                halo.dataset['box'] = `${a},${b},${c},${d}`;
                // The pin: the corners of its box in a fixed order, then its edge middles; the first on a flat spot (red team:
                // pin 1 covered the period of «work.»).
                const pin = mk.querySelector(`.mk-pin[data-b="${i}"]`);
                if (pin !== null) {
                    const spots = [[c, b], [a, b], [c, d], [a, d], [(a + c) / 2, b], [c, (b + d) / 2], [(a + c) / 2, d], [a, (b + d) / 2]];
                    const busy = spots.map(([x, y]) => busyAt(img, x - pinHalf, y - pinHalf, x + pinHalf, y + pinHalf));
                    const first = busy.findIndex((v) => v <= 2);
                    const [x, y] = spots[first >= 0 ? first : busy.indexOf(Math.min(...busy))] ?? [c, b];
                    Object.assign(pin.style, { left: `${((x / W) * 100).toFixed(2)}%`, top: `${((y / H) * 100).toFixed(2)}%` });
                }
                const ring = [...line(true, b, a, c), ...line(true, d, a, c), ...line(false, a, b, d), ...line(false, c, b, d)];
                const light = ring.reduce((sum, [x, y]) => sum + lum(x, y), 0) / Math.max(1, ring.length);
                halo.classList.toggle('lt', light > 0.55);
            });
            /* A size label outside its band: beside a tall band (left, then right), over or under a flat one (above, then below),
               the first spot where the picture is flat, in picture pixels, so it is the same at every width. */
            mk.querySelectorAll(':scope > .mk-out').forEach((band) => {
                const lb = band.querySelector(':scope > b');
                if (lb === null)
                    return;
                const bx0 = (parseFloat(band.style.left) / 100) * W;
                const by0 = (parseFloat(band.style.top) / 100) * H;
                const bx1 = bx0 + (parseFloat(band.style.width) / 100) * W;
                const by1 = by0 + (parseFloat(band.style.height) / 100) * H;
                const lw = (lb.offsetWidth || lb.textContent.length * 7 + 12) * dpr;
                const lh = (lb.offsetHeight || 16) * dpr;
                const gap = 3 * dpr;
                const mx = (bx0 + bx1) / 2;
                const my = (by0 + by1) / 2;
                const at = {
                    0: [mx - lw / 2, by0 - gap - lh, mx + lw / 2, by0 - gap],
                    1: [mx - lw / 2, by1 + gap, mx + lw / 2, by1 + gap + lh],
                    2: [bx0 - gap - lw, my - lh / 2, bx0 - gap, my + lh / 2],
                    3: [bx1 + gap, my - lh / 2, bx1 + gap + lw, my + lh / 2],
                };
                const order = by1 - by0 > bx1 - bx0 ? [2, 3, 0, 1] : [0, 1, 2, 3];
                const busy = order.map((k) => { const q = at[k] ?? [0, 0, 0, 0]; return area(q[0], q[1], q[2], q[3]); });
                const first = busy.findIndex((v) => v < 0.02);
                const k = order[first >= 0 ? first : busy.indexOf(Math.min(...busy))] ?? 0;
                putLabel(lb, SPOTS[k] ?? {});
            });
        });
    };
    const clocks = new Map();
    const seen = (e) => e.isConnected && e.checkVisibility({ visibilityProperty: true });
    const animOf = async (img) => {
        if (typeof ImageDecoder === 'undefined' || !/^data:image\/(?:gif|webp)|\.(?:gif|webp)(?:[?#]|$)/iu.test(img.src))
            return null;
        try {
            const blob = await (await fetch(img.src)).blob();
            const guess = /webp/iu.test(img.src) ? 'image/webp' : 'image/gif';
            const type = blob.type === '' ? guess : blob.type;
            if (!(await ImageDecoder.isTypeSupported(type)))
                return null;
            const dec = new ImageDecoder({ data: blob.stream(), type });
            await dec.tracks.ready;
            const tr = dec.tracks.selectedTrack;
            if (tr === null || !tr.animated)
                return null;
            await dec.completed;
            const starts = [];
            let t = 0;
            for (let i = 0; i < tr.frameCount; i++) {
                const { image } = await dec.decode({ frameIndex: i });
                starts.push(t);
                // A GIF delay under 20 ms plays as 100 ms in every browser.
                const d = (image.duration ?? 0) / 1e6;
                t += d < 0.02 ? 0.1 : d;
                image.close();
            }
            return { dec, starts, total: t, idx: -1, frame: null, busy: false, drawn: new WeakMap() };
        }
        catch {
            return null;
        }
    };
    const lengthOf = (id, k) => {
        const v = [...D.querySelectorAll(`video[data-dv-c="${id}"]`)].map((x) => x.duration).filter((d) => Number.isFinite(d) && d > 0);
        return Math.max(0.1, ...v, ...k.anims.map((a) => a.total));
    };
    const seekAll = (id, t) => {
        const k = clocks.get(id);
        if (k === undefined)
            return;
        k.t = Math.max(0, Math.min(t, lengthOf(id, k) - 0.001));
        D.querySelectorAll(`video[data-dv-c="${id}"]`).forEach((v) => { v.currentTime = Math.min(k.t, Math.max(0, (Number.isFinite(v.duration) ? v.duration : k.t) - 0.04)); });
    };
    const stepClock = (id, k, dt) => {
        const total = lengthOf(id, k);
        const vids = [...D.querySelectorAll(`video[data-dv-c="${id}"]`)];
        const live = vids.filter(seen);
        for (const v of vids)
            if (!live.includes(v) && !v.paused)
                v.pause();
        // The first video on show leads: the clock reads its time, so the others follow one decoder, not a timer.
        const lead = live.find((v) => !v.paused && !v.seeking && v.readyState >= 2 && v.currentTime < v.duration - 0.05);
        if (k.playing)
            k.t = lead !== undefined && Math.abs(lead.currentTime - k.t) < 0.5 ? lead.currentTime : k.t + dt;
        if (k.t >= total - 0.02)
            seekAll(id, 0);
        for (const v of live) {
            const end = Number.isFinite(v.duration) ? v.duration : total;
            const want = Math.min(k.t, Math.max(0, end - 0.04));
            if (!v.seeking && Math.abs(v.currentTime - want) > (k.playing ? 0.12 : 0.02))
                v.currentTime = want;
            const run = k.playing && k.t < end - 0.04;
            if (run && v.paused)
                void v.play().catch(() => undefined);
            if (!run && !v.paused)
                v.pause();
        }
        D.querySelectorAll(`img[data-dv-a][data-dv-c="${id}"]`).forEach((img) => {
            if (img.nextElementSibling?.matches('canvas.dv-anim') === true)
                return;
            const c = el('canvas', 'dv-anim');
            c.dataset['dvA'] = img.dataset['dvA'] ?? '';
            c.dataset['dvC'] = id;
            img.after(c);
        });
        D.querySelectorAll(`canvas.dv-anim[data-dv-c="${id}"]`).forEach((c) => {
            const a = k.anims[Number(c.dataset['dvA'])];
            if (a === undefined || !seen(c))
                return;
            const tt = Math.min(k.t, a.total - 0.001);
            let i = 0;
            a.starts.forEach((s, j) => { if (s <= tt)
                i = j; });
            if (a.idx !== i && !a.busy) {
                a.busy = true;
                a.dec.decode({ frameIndex: i }).then(({ image }) => {
                    a.frame?.close();
                    a.frame = image;
                    a.idx = i;
                    a.busy = false;
                }, () => { a.busy = false; });
            }
            if (a.frame === null || a.drawn.get(c) === a.idx)
                return;
            c.width = a.frame.displayWidth;
            c.height = a.frame.displayHeight;
            c.getContext('2d')?.drawImage(a.frame, 0, 0);
            a.drawn.set(c, a.idx);
        });
        D.querySelectorAll(`.dv-play[data-dv-c="${id}"]`).forEach((bar) => {
            bar.querySelector('.dv-pp')?.setAttribute('aria-pressed', String(k.playing));
            const s = bar.querySelector('.dv-scrub');
            if (s !== null && D.activeElement !== s)
                s.value = String(Math.round((k.t / total) * 1000));
            const tx = bar.querySelector('.dv-time');
            if (tx !== null)
                tx.textContent = L.time(k.t, total);
        });
    };
    let lastTick = 0;
    const tick = (now) => {
        const dt = lastTick === 0 ? 0 : Math.min(0.1, (now - lastTick) / 1000);
        lastTick = now;
        clocks.forEach((k, id) => { stepClock(id, k, dt); });
        requestAnimationFrame(tick);
    };
    /** One play/pause and one scrubber for every moving screen of block `id`; the page and the zoom each get one. */
    const playBar = (id) => {
        const bar = el('div', 'dv-play');
        bar.dataset['dvC'] = id;
        const pp = el('button', 'dv-pp');
        pp.type = 'button';
        pp.title = L.playPause;
        pp.setAttribute('aria-label', L.playPause);
        pp.append(svg('<path d="M6 4l10 6-10 6z"/>', 'dv-pp-play'), svg('<path d="M6 4h3v12H6zM11 4h3v12h-3z"/>', 'dv-pp-pause'));
        pp.onclick = () => {
            const k = clocks.get(id);
            if (k !== undefined)
                k.playing = !k.playing;
        };
        const scrub = el('input', 'dv-scrub');
        Object.assign(scrub, { type: 'range', min: '0', max: '1000', step: '1', value: '0' });
        scrub.setAttribute('aria-label', L.scrub);
        scrub.addEventListener('input', () => {
            const k = clocks.get(id);
            if (k !== undefined)
                seekAll(id, (Number(scrub.value) / 1000) * lengthOf(id, k));
        });
        const time = el('span', 'dv-time', L.time(0, 0));
        bar.append(pp, scrub, time);
        // Inside the pair opened large a click on the bar must not close it.
        bar.addEventListener('click', (e) => { e.stopPropagation(); });
        return bar;
    };
    const setup = (dv, bi) => {
        const opts = [...dv.querySelectorAll(':scope > .dv-opt')];
        if (opts.length === 0)
            return null;
        const now = opts.find((o) => o.dataset['dvOpt'] === 'now');
        const vars = opts.filter((o) => o !== now);
        const order = now === undefined ? vars : [now, ...vars];
        const q = dv.querySelector(':scope > .dv-q') ?? dv.closest('.ak-q');
        const akOpts = () => [...(q?.querySelectorAll('.ak-opt') ?? [])];
        const named = order.some((o) => o.dataset['ak'] !== undefined);
        // A view of a question that is not its last (report.mts "~" views): its screens pick nothing, the last view has the picks.
        const nopick = dv.hasAttribute('data-dv-nopick');
        const akFor = (o) => {
            if (nopick)
                return undefined;
            if (named)
                return akOpts().find((a) => a.dataset['v'] === o.dataset['ak']);
            return o === now ? akOpts().at(-1) : akOpts()[vars.indexOf(o)];
        };
        const title = (s) => s.o.dataset['title'] ?? s.o.dataset['dvOpt'] ?? '';
        dv.classList.toggle('dv-one', order.length === 1);
        const all = order.map((o) => {
            const media = o.querySelector(':scope > :is(.frame, figure, img, video, iframe)');
            if (media?.classList.contains('frame') === true)
                media.querySelectorAll('a[href], button, input, select, textarea, [tabindex]').forEach((x) => { x.tabIndex = -1; });
            const opener = media?.matches('.frame') === true ? media : (media?.querySelector('.ak-frame') ?? null);
            if (opener !== null)
                opener.tabIndex = 0;
            const screen = el('div', 'dv-screen');
            if (media === null)
                o.prepend(screen);
            else {
                media.before(screen);
                screen.append(media);
            }
            const line = o.dataset['line'];
            if (has(line))
                o.prepend(el('p', 'dv-line', line));
            // The line shows two lines at most (the approved page of 2026-12-03 had one short line a half); the rest on hover.
            const lineEl = part(o, 'dv-line');
            if (lineEl !== null && lineEl.textContent.trim() !== '')
                lineEl.title = lineEl.textContent.trim();
            chipsOf(o, o);
            const ak = akFor(o);
            let pick;
            // data-ak="" is a screen that picks nothing on purpose (a chart, a scene): no «Для сравнения» label under it.
            if (ak === undefined)
                pick = nopick || o.dataset['ak'] === '' ? el('span', 'dv-nopick') : el('p', 'dv-ref', L.ref);
            else {
                pick = pickButton(o.dataset['pick'] ?? ak.dataset['v'] ?? '', () => { ak.click(); });
                // A before/after pair keeps what the button does and how sure the chat is on its hover (report.mts data-hint).
                if (has(o.dataset['hint']))
                    pick.title = o.dataset['hint'];
            }
            return { o, ak, pick };
        });
        // Every screen of a block has the same parts in the same order, so the halves line up whatever each one shows.
        for (const cls of ['dv-line', 'dv-notes', 'dv-sure']) {
            if (!all.some((s) => part(s.o, cls) !== null))
                continue;
            for (const s of all) {
                if (part(s.o, cls) !== null)
                    continue;
                const gap = cls === 'dv-notes' ? el('ol', cls) : el('p', cls);
                if (cls === 'dv-line')
                    s.o.prepend(gap);
                else if (cls === 'dv-notes')
                    part(s.o, 'dv-screen')?.after(gap);
                else
                    s.o.append(gap);
            }
        }
        all.forEach((s, i) => { s.ak?.setAttribute('data-ko', String(i + 1)); });
        const mapped = new Set(all.map((s) => s.ak));
        const extras = named && !nopick ? akOpts().filter((a) => !mapped.has(a)).map((ak) => ({ b: pickButton(ak.dataset['v'] ?? '', () => { ak.click(); }), ak })) : [];
        extras.forEach(({ ak }, i) => { ak.setAttribute('data-ko', String(all.length + i + 1)); });
        const tags = location.hash.slice(1).split(/[,&]/u);
        const [first, ...rest] = all;
        if (first === undefined)
            return null;
        const second = rest.find((s) => tags.includes(s.o.dataset['dvOpt'] ?? '')) ?? rest[0];
        const shown = second === undefined ? [first] : [first, second];
        // The halves come back as they were left (red team: a reload put them back on Сейчас / A).
        const kept = store(`b${bi}`);
        const keptRec = {};
        if (typeof kept === 'object' && kept !== null && !Array.isArray(kept))
            Object.assign(keptRec, kept);
        if (Array.isArray(keptRec['s']) && shown.length === 2) {
            keptRec['s'].forEach((k, side) => {
                const s = all.find((x) => x.o.dataset['dvOpt'] === k);
                if (s !== undefined && side < 2)
                    shown[side] = s;
            });
        }
        const keep = () => { store(`b${bi}`, { s: shown.map((x) => x.o.dataset['dvOpt'] ?? ''), sw: dv.classList.contains('dv-swiping'), x: xv }); };
        /* Each half says what it shows, in its side's colour (owner, 2026-12-09, «Лента»: the left side orange, the right one
           violet, as the cards that put a screen there are outlined). Which screen shows where is chosen on the ribbon of
           cards under the stage, so a half carries no switch of its own. */
        const panes = shown.map((_s, side) => {
            const pane = el('section', `dv-pane ${side === 0 ? 'dv-side-l' : 'dv-side-r'}`);
            const head = el('h3', 'dv-head');
            pane.append(head, el('div', 'dv-marks'));
            dv.append(pane);
            return { pane, head };
        });
        // Chips both shots share sit once under both halves, and stay there in swipe.
        const shared = dv.querySelector(':scope > ol.dv-shared');
        if (shared !== null) {
            chipsOf(shared, dv);
            dv.append(shared);
        }
        // Under the stage the ribbon of cards, then the comment (ask.js's, moved in by start()).
        const ribbon = el('div', 'dv-ribbon');
        const row = el('div', 'dv-row');
        // A view that is not its question's last picks nothing: its pair is set by the cards under the last view.
        if (!nopick)
            dv.append(ribbon);
        dv.append(row);
        // A chart of the block (report.mts: a .chart.json shot) sits under the halves, above the cards.
        (nopick ? row : ribbon).before(...dv.querySelectorAll(':scope > .dv-chart'));
        const shownAt = (side) => shown[side] ?? first;
        const pane0 = panes[0]?.pane ?? dv;
        // Which screen a card or a view's side means: the option it shows (report.mts data-shows), else its place.
        const idOf = (s) => (has(s.o.dataset['shows']) ? s.o.dataset['shows'] : (s.o.dataset['dvOpt'] ?? ''));
        /** Screen s goes on side `side`; when it was on the other side, the two swap, so one screen never shows twice. */
        const put = (s, side) => {
            if (shown.length < 2)
                return;
            if (shownAt(1 - side) === s)
                shown[1 - side] = shownAt(side);
            shown[side] = s;
        };
        const show = (s, left) => {
            put(s, left ? 0 : 1);
            render();
            keep();
            // The views of one question show the same pair (owner, 2026-12-09: a card sets the side of every view of it).
            const ids = shown.map(idOf);
            dv.closest('.dv-views')?.querySelectorAll('[data-dv]').forEach((x) => { if (x !== dv)
                peers.get(x)?.(ids); });
        };
        peers.set(dv, (ids) => {
            ids.forEach((id, side) => {
                const s = all.find((x) => idOf(x) === id);
                if (s !== undefined)
                    put(s, side);
            });
            render();
            keep();
        });
        /* A card (owner, 2026-12-09, «Лента»): the screen's thumbnail, its badge (letter, or «сейчас» / «было» / «стало»), its
           short name, the first sentence of what it changes (all of it and how sure on hover), «рекомендую», «слева» and its
           own pick. A click puts the screen on the right, Shift+click or «слева» on the left. */
        const PREFIX = /^(?:(?:Вариант|Variant)\s+)?([A-ZА-Я0-9]{1,2}):\s*/u;
        const said = (x) => (x?.textContent ?? '').replace(/\s+/gu, ' ').trim();
        const cardFor = (s, ak, pick) => {
            const card = el('div', 'dv-card');
            // Which screen the card puts on the stage, for check.mts.
            if (s !== undefined)
                card.dataset['key'] = s.o.dataset['dvOpt'] ?? '';
            const t = s === undefined ? '' : title(s);
            const key = s?.o.dataset['dvOpt'] ?? '';
            const label = s?.o.dataset['pick'] ?? ak?.dataset['v'] ?? '';
            // A short caption («Как сейчас», «Было», «Стало») is the badge; a long one leaves the badge to the screen's key.
            const short = (x) => (x.length <= 12 ? x.toLowerCase().replace(/^как\s+/u, '') : key === 'now' ? L.now : key);
            const m = s === undefined ? PREFIX.exec(label) : PREFIX.exec(t);
            let badge = '';
            let name = t;
            if (m !== null)
                [badge, name] = [m[1] ?? '', (s === undefined ? label : t).slice(m[0].length)];
            else if (s === undefined)
                name = label;
            else if (has(label) && label !== t)
                [badge, name] = [short(t), label.replace(PREFIX, '')];
            else
                badge = /^[A-Z]$/u.test(key) ? key : short(t);
            const lineEl = s === undefined ? null : part(s.o, 'dv-line');
            const line = said(lineEl) || said(ak?.querySelector(':scope > p:not(.ak-sure)'));
            const sureEl = s === undefined ? null : part(s.o, 'dv-sure');
            const sureCopy = sureEl?.cloneNode(true);
            if (sureCopy instanceof HTMLElement)
                sureCopy.querySelectorAll('.ak-rec').forEach((x) => { x.remove(); });
            const sure = said(sureCopy instanceof HTMLElement ? sureCopy : null) || said(ak?.querySelector(':scope > .ak-sure'));
            const rec = ak?.hasAttribute('data-rec') === true || sureEl?.querySelector('.ak-rec') != null || has(s?.o.dataset['rec']);
            const thumb = el('div', 'dv-thumb');
            thumb.inert = true;
            const text = el('div', 'dv-ctext');
            const head = el('div', 'dv-cname');
            if (badge !== '')
                head.append(el('b', 'dv-badge', badge));
            head.append(el('span', 'dv-cn', name));
            text.append(head);
            if (line !== '')
                text.append(el('p', 'dv-cline', firstSentence(line)));
            const foot = el('div', 'dv-cfoot');
            if (rec)
                foot.append(el('span', 'ak-rec', L.rec));
            foot.append(el('span', 'dv-cgap'));
            let side = null;
            const movable = s !== undefined && all.length > 1;
            if (movable) {
                side = el('button', 'dv-side', L.left);
                side.type = 'button';
                side.title = L.leftTip;
                side.onclick = (e) => {
                    e.stopPropagation();
                    show(s, true);
                };
                foot.append(side);
            }
            foot.append(pick);
            const tip = el('div', 'dv-tip');
            tip.setAttribute('role', 'tooltip');
            tip.append(el('b', '', label || t));
            if (line !== '')
                tip.append(el('p', '', line));
            if (sure !== '')
                tip.append(el('p', 'dv-tip-s', sure));
            if (movable)
                tip.append(el('p', 'dv-tip-h', L.cardHint));
            card.append(thumb, text, foot, tip);
            if (movable) {
                card.classList.add('dv-card-on');
                card.tabIndex = 0;
                card.addEventListener('click', (e) => {
                    if (e.target instanceof Element && e.target.closest('button') !== null)
                        return;
                    show(s, e.shiftKey);
                });
                card.addEventListener('keydown', (e) => {
                    if (e.target !== card || (e.key !== 'Enter' && e.key !== ' '))
                        return;
                    e.preventDefault();
                    show(s, e.shiftKey);
                });
            }
            return { card, s, ak, pick, side, thumb };
        };
        const cards = nopick ? [] : [...all.map((s) => cardFor(s, s.ak, s.pick)), ...extras.map(({ b, ak }) => cardFor(undefined, ak, b))];
        ribbon.append(...cards.map((c) => c.card));
        const on = (ak) => ak?.getAttribute('aria-checked') === 'true';
        // The picked card is filled; the cards on show are outlined in their side's colour.
        const paint = () => {
            for (const c of cards) {
                const p = on(c.ak);
                c.card.classList.toggle('dv-picked', p);
                if (c.pick instanceof HTMLButtonElement)
                    c.pick.setAttribute('aria-pressed', String(p));
                const two = shown.length > 1 && c.s !== undefined;
                c.card.classList.toggle('dv-is-l', two && shownAt(0) === c.s);
                c.card.classList.toggle('dv-is-r', two && shownAt(1) === c.s);
                c.side?.setAttribute('aria-pressed', String(two && shownAt(0) === c.s));
            }
        };
        if (q !== null)
            new MutationObserver(paint).observe(q, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
        /* Swipe (owner, 2026-12-02): one card in place of the two halves, the same outer box, so nothing below moves; the two
           screens on show one over the other at the halves' scale, cut at a line with a grip, their names above the picture's
           two ends. Dragging anywhere on the picture moves the line; with «Отметить место» on, a click puts the point on the
           screen under it (left of the line: the left one). */
        const sw = el('div', 'dv-swipe');
        const col = el('div', 'dv-sw-col');
        const labs = el('div', 'dv-sw-labs');
        const inner = el('div', 'dv-sw-in');
        const la = el('div', 'dv-sw-a');
        const lb = el('div', 'dv-sw-b');
        const ta = el('span', 'dv-sw-l');
        const tb = el('span', 'dv-sw-r');
        const bar = el('div', 'dv-sw-bar');
        const grip = el('span', 'dv-sw-grip');
        grip.append(svg('<path d="M8 6 4 10l4 4M12 6l4 4-4 4"/>', 'dv-sw-ic'));
        bar.append(grip);
        labs.append(ta, tb);
        inner.append(lb, la, bar);
        inner.tabIndex = 0;
        // Each screen's chips under the picture, across the card's width, one line each (red team: they wrapped and spilled).
        const chips = el('div', 'dv-sw-chips');
        col.append(labs, inner);
        sw.append(col, chips);
        sw.hidden = true;
        inner.setAttribute('role', 'slider');
        inner.setAttribute('aria-label', L.divider);
        inner.setAttribute('aria-valuemin', '0');
        inner.setAttribute('aria-valuemax', '100');
        // The line's place is kept as a number: 0 % is a place, not a missing value (red team: Home then → gave 55 %).
        let xv = 50;
        /* What shows on each side of the line follows its side: the owner's points of «Было» only where «Было» shows, and a
           box the line cuts keeps its pin on its part on show, on a flat spot (red team, round 4: a pin sat on «and w»). */
        const sidePins = () => {
            [[la, true], [lb, false]].forEach(([layer, left]) => {
                const f = layer.querySelector('.dv-sw-f');
                if (f === null)
                    return;
                f.querySelectorAll('.ak-pin').forEach((dot) => {
                    const x = parseFloat(dot.style.left);
                    dot.style.visibility = (left ? x < xv : x > xv) ? '' : 'hidden';
                });
                const img = f.querySelector('img');
                if (img === null || img.naturalWidth === 0)
                    return;
                const W = img.naturalWidth;
                const H = img.naturalHeight;
                const dpr = W / (Number(img.getAttribute('width')) || W);
                const cut = (xv / 100) * W;
                // The part of this screen on show: left of the line for the left one, right of it for the right one (drawn above).
                const [lo, hi] = left ? [0, cut] : [cut, W];
                const ph = 12 * dpr;
                const halos = [...f.querySelectorAll('path.h.bx[data-box]')];
                // Pins already on this side: a moved pin keeps off them (two pins once stood 9 px apart at the line).
                const taken = [];
                f.querySelectorAll('.mk-pin[data-b]').forEach((p) => {
                    p.dataset['l'] ??= p.style.left;
                    p.dataset['t'] ??= p.style.top;
                    const [a = 0, b = 0, c = 0, d = 0] = (halos[Number(p.dataset['b'])]?.dataset['box'] ?? '').split(',').map(Number);
                    const x0 = (parseFloat(p.dataset['l'] ?? '0') / 100) * W;
                    p.style.visibility = Math.min(c, hi) - Math.max(a, lo) < ph ? 'hidden' : '';
                    if (x0 - ph >= lo && x0 + ph <= hi) {
                        p.style.left = p.dataset['l'] ?? '';
                        p.style.top = p.dataset['t'] ?? '';
                        if (p.style.visibility === '')
                            taken.push([x0, (parseFloat(p.dataset['t'] ?? '0') / 100) * H]);
                        return;
                    }
                    const r = Math.min(c, hi - ph - 2 * dpr);
                    const l = Math.max(a, lo + ph + 2 * dpr);
                    /* The corners of the part on show, then any spot up to two pins off its top or bottom edge, nearest the edge
                       first: with the four corners alone a pin sat on the words of a screen whose box edges ran over a row of
                       buttons (2026-12-09, report check, 9 pixels of ink). */
                    const spots = [[r, b], [l, b], [r, d], [l, d]];
                    const band = [];
                    for (let y = b - 2 * ph; y <= d + 2 * ph; y += 4 * dpr)
                        for (let x = r; x >= l; x -= 4 * dpr)
                            band.push([x, y, Math.min(Math.abs(y - b), Math.abs(y - d))]);
                    spots.push(...band.sort((p1, p2) => p1[2] - p2[2]).map(([x, y]) => [x, y]));
                    const busy = [];
                    for (const [x, y] of spots) {
                        const v = taken.some(([tx, ty]) => Math.abs(tx - x) < 2 * ph && Math.abs(ty - y) < 2 * ph) ? Infinity : busyAt(img, x - ph, y - ph, x + ph, y + ph);
                        busy.push(v);
                        if (v <= 2)
                            break;
                    }
                    const ok = busy.findIndex((v) => v <= 2);
                    const [x, y] = spots[ok >= 0 ? ok : busy.indexOf(Math.min(...busy))] ?? [r, b];
                    if (p.style.visibility === '')
                        taken.push([x, y]);
                    Object.assign(p.style, { left: `${((x / W) * 100).toFixed(2)}%`, top: `${((y / H) * 100).toFixed(2)}%` });
                });
            });
        };
        const setX = (x) => {
            xv = Math.max(0, Math.min(100, x));
            inner.style.setProperty('--x', `${xv}%`);
            inner.setAttribute('aria-valuenow', String(Math.round(xv)));
            sidePins();
        };
        const xNow = () => xv;
        setX(typeof keptRec['x'] === 'number' ? keptRec['x'] : 50);
        const frameOf = (s) => part(s.o, 'dv-screen')?.querySelector('.ak-frame') ?? null;
        const copyOf = (s) => {
            const f = (frameOf(s) ?? s.o.querySelector('.dv-screen img'))?.cloneNode(true);
            if (!(f instanceof HTMLElement))
                return D.createTextNode('');
            f.className = 'dv-sw-f';
            f.removeAttribute('tabindex');
            f.querySelectorAll('img').forEach((i) => { i.draggable = false; });
            return f;
        };
        const place = () => {
            if (!dv.classList.contains('dv-swiping'))
                return;
            const d = dv.getBoundingClientRect();
            const p0 = panes[0]?.pane.getBoundingClientRect();
            // Stacked, the card takes the upper half's place (the lower one is out of the way); else it spans both halves.
            const p1 = dv.classList.contains('dv-stack') ? p0 : panes[1]?.pane.getBoundingClientRect();
            const sc = part(shownAt(0).o, 'dv-screen')?.getBoundingClientRect();
            if (p0 === undefined || p1 === undefined || sc === undefined)
                return;
            Object.assign(sw.style, { left: `${p0.left - d.left}px`, top: `${p0.top - d.top}px`, width: `${p1.right - p0.left}px`, height: `${p0.bottom - p0.top}px` });
            col.style.top = `${sc.top - p0.top}px`;
            chips.style.top = `${sc.top - p0.top + inner.offsetHeight}px`;
            // Under the picture when they fit there on one line each, else across the card.
            const pic = inner.getBoundingClientRect();
            Object.assign(chips.style, { left: `${pic.left - p0.left - 12}px`, right: `${p1.right - pic.right - 12}px` });
            // A list on two rows counts too: the halves keep no band for it, and its second row ran under the card into the
            // ribbon (2026-12-09, «Лента» moved each option's line out of the halves).
            const twoRows = [...chips.querySelectorAll(':scope > .dv-notes')].some((n) => n.offsetHeight > 1.5 * (n.querySelector('li')?.offsetHeight ?? Infinity));
            const tight = twoRows || [...chips.querySelectorAll('li')].some((li) => li.scrollWidth > li.clientWidth + 0.5) || chips.scrollWidth > chips.clientWidth + 0.5;
            if (tight)
                Object.assign(chips.style, { left: '0px', right: '0px' });
        };
        const fillSwipe = () => {
            const ca = copyOf(shownAt(0));
            const cb = copyOf(shownAt(1));
            // Two pictures within 2 % of one size are drawn in the left one's box, so the line cuts one picture, not two edges.
            const m0 = media().find((x) => x.s === shownAt(0));
            const [w0, h0] = m0 === undefined ? [0, 0] : size(m0);
            for (const c of [ca, cb]) {
                if (!(c instanceof HTMLElement) || !(ca instanceof HTMLElement) || w0 === 0 || h0 === 0)
                    continue;
                Object.assign(c.style, { width: ca.style.width, aspectRatio: `${w0} / ${h0}` });
                c.classList.add('dv-sw-fit');
            }
            la.replaceChildren(ca);
            lb.replaceChildren(cb);
            ta.textContent = title(shownAt(0));
            tb.textContent = title(shownAt(1));
            chips.replaceChildren(...[0, 1].map((side) => {
                const n = part(shownAt(side).o, 'dv-notes');
                const c = n !== null && n.children.length > 0 ? n.cloneNode(true) : el('ol', 'dv-notes');
                if (c instanceof HTMLElement) {
                    c.classList.add(side === 0 ? 'dv-sw-cl' : 'dv-sw-cr');
                    hoverChips(c, () => (side === 0 ? la : lb));
                }
                return c;
            }));
            place();
            sidePins();
        };
        const pinning = () => D.body.classList.contains('ak-pinning') && q?.classList.contains('ak-pinscope') === true;
        inner.addEventListener('dragstart', (e) => { e.preventDefault(); });
        /* A drag moves the line; a click without a drag opens the pair large, as a click on a half does (reader: a click on
           the picture did nothing visible). Only the main button: the right one keeps its menu (red team). */
        inner.addEventListener('pointerdown', (e) => {
            if (pinning() || e.button !== 0)
                return;
            e.preventDefault();
            inner.setPointerCapture(e.pointerId);
            const x0 = e.clientX;
            let dragged = false;
            const move = (ev) => {
                if (!dragged && Math.abs(ev.clientX - x0) < 4)
                    return;
                dragged = true;
                const r = inner.getBoundingClientRect();
                setX(((ev.clientX - r.left) / r.width) * 100);
            };
            const up = (ev) => {
                inner.removeEventListener('pointermove', move);
                inner.removeEventListener('pointerup', up);
                inner.removeEventListener('pointercancel', up);
                inner.removeEventListener('lostpointercapture', up);
                if (dragged)
                    keep();
                else if (ev.type === 'pointerup')
                    openPair(dv);
            };
            inner.addEventListener('pointermove', move);
            inner.addEventListener('pointerup', up);
            inner.addEventListener('pointercancel', up);
            inner.addEventListener('lostpointercapture', up);
        });
        inner.addEventListener('click', (e) => {
            if (!pinning())
                return;
            // The point goes on the original screen under the click, at the same place in percent; ask.js keeps it there.
            const r = inner.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width;
            const py = (e.clientY - r.top) / r.height;
            const target = frameOf(shownAt(px * 100 < xNow() ? 0 : 1));
            if (target === null)
                return;
            const t = target.getBoundingClientRect();
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: t.left + px * t.width, clientY: t.top + py * t.height }));
            requestAnimationFrame(fillSwipe);
        });
        inner.addEventListener('keydown', (e) => {
            const to = { ArrowLeft: xNow() - 5, ArrowRight: xNow() + 5, Home: 0, End: 100 };
            const x = to[e.key];
            if (x === undefined)
                return;
            e.preventDefault();
            e.stopPropagation();
            setX(x);
            keep();
        });
        let modes = null;
        /* A stacked pair in swipe shows one picture in place of two, so the block gets shorter: the switch just pressed
           stays where it was on the screen (owner, round 4: Шторка on every pair). */
        const setMode = (swiping) => {
            const before = modes?.getBoundingClientRect().top;
            sw.hidden = !swiping;
            dv.classList.toggle('dv-swiping', swiping);
            panes[1]?.pane.classList.toggle('dv-sw-gone', swiping && dv.classList.contains('dv-stack'));
            const after = modes?.getBoundingClientRect().top;
            if (before !== undefined && after !== undefined && Math.abs(after - before) > 0.5)
                scrollBy(0, after - before);
            modes?.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', String((b.dataset['mode'] === 'swipe') === swiping)); });
            if (swiping)
                fillSwipe();
        };
        const render = () => {
            dv.querySelectorAll('.dv-twin').forEach((t) => { t.remove(); });
            panes.forEach(({ pane, head }, side) => {
                const s = shownAt(side);
                const w = el('span', 'dv-head-w');
                w.append(el('span', 'dv-head-t', title(s)));
                head.replaceChildren(w);
                head.title = title(s);
                const marks = pane.querySelector(':scope > .dv-marks');
                if (side === 1 && s === shownAt(0))
                    pane.insertBefore(twin(s), marks);
                else if (s.o.parentElement !== pane)
                    pane.insertBefore(s.o, marks);
            });
            all.forEach((s) => {
                if (!shown.includes(s) && s.o.parentElement !== dv)
                    dv.append(s.o);
            });
            if (dv.classList.contains('dv-swiping'))
                fillSwipe();
            paint();
            drawMarks();
            centreGlyphs(dv);
        };
        // The same screen in both halves: the right one is a copy.
        function twin(s) {
            const c = s.o.cloneNode(true);
            if (!(c instanceof HTMLElement))
                return el('div');
            c.classList.add('dv-twin');
            return c;
        }
        /* Marks on live frames are drawn again on a top layer of each half, from the marked element's box, so nothing in the
           frame can cover or clip them (owner, round 2: «где-то она вообще обрывается»); pads and gaps likewise. Redrawn on
           every render and fit. */
        function drawMarks() {
            for (const { pane } of panes) {
                const layer = pane.querySelector(':scope > .dv-marks');
                const frame = pane.querySelector(':scope > .dv-opt > .dv-screen > .frame');
                if (layer === null)
                    continue;
                if (frame === null)
                    layer.replaceChildren();
                else
                    drawLayer(frame, layer);
            }
        }
        // Once the screens are loaded: the swipe switch when every screen is a picture of one size, then the scale.
        const media = () => all.map((s) => {
            const box = part(s.o, 'dv-screen');
            const frame = box?.querySelector(':scope > .frame') ?? null;
            // A chart (report.mts chartSvg) as a screen of its own is its figure, sized from its viewBox.
            const m = frame ?? box?.querySelector('img, video, iframe') ?? box?.querySelector('svg.rp-chart')?.closest('figure') ?? null;
            let kind = '';
            if (frame !== null)
                kind = 'frame';
            else if (m instanceof HTMLImageElement)
                kind = 'img';
            else if (m instanceof HTMLVideoElement)
                kind = 'video';
            else if (m instanceof HTMLIFrameElement)
                kind = 'iframe';
            else if (m?.matches('figure') === true)
                kind = 'chart';
            return { s, m, kind };
        });
        // An animated picture of this block and its decoded frames, found while the block loads (before anything is measured).
        const anims = new Map();
        const loaded = () => Promise.all(media().map(({ m }) => {
            if (m instanceof HTMLImageElement) {
                return m.decode().catch(() => undefined).then(() => animOf(m)).then((a) => {
                    if (a !== null)
                        anims.set(m, a);
                });
            }
            if (m instanceof HTMLVideoElement)
                m.preload = 'auto';
            if (m instanceof HTMLVideoElement && m.readyState < 1) {
                return new Promise((r) => {
                    m.addEventListener('loadedmetadata', r, { once: true });
                    setTimeout(r, 1500);
                });
            }
            return Promise.resolve();
        }));
        const size = ({ m }) => {
            // The width attribute is the picture's CSS size (report.mts halves a 2x shot); never draw it larger than that.
            if (m instanceof HTMLImageElement)
                return [Number(m.getAttribute('width')) || m.naturalWidth, Number(m.getAttribute('height')) || m.naturalHeight];
            if (m instanceof HTMLVideoElement)
                return [m.videoWidth || 640, m.videoHeight || 360];
            if (m instanceof HTMLIFrameElement)
                return [Number(m.getAttribute('width')) || 640, Number(m.getAttribute('height')) || 360];
            const vb = m?.querySelector('svg.rp-chart')?.viewBox.baseVal;
            if (vb !== undefined && vb.width > 0)
                return [vb.width, vb.height];
            return [0, 0];
        };
        const ready = () => {
            const list = media();
            const sizes = list.map(size);
            const [w0, h0] = sizes[0] ?? [0, 0];
            // Moving screens join one clock (one play/pause and scrubber under the halves); the shell drives them, so no own
            // controls or loop on a video.
            const id = String(bi);
            dv.dataset['dvC'] = id;
            const vids = list.flatMap((x) => (x.m instanceof HTMLVideoElement ? [x.m] : []));
            for (const v of vids) {
                v.controls = false;
                v.loop = false;
                v.autoplay = false;
                v.dataset['dvC'] = id;
                v.closest('.ak-frame')?.classList.add('dv-moving');
            }
            const k = { t: 0, playing: !matchMedia('(prefers-reduced-motion: reduce)').matches, anims: [] };
            for (const [img, a] of anims) {
                img.dataset['dvA'] = String(k.anims.push(a) - 1);
                img.dataset['dvC'] = id;
                img.closest('.ak-frame')?.classList.add('dv-moving');
            }
            if (vids.length + k.anims.length > 0) {
                clocks.set(id, k);
                if (clocks.size === 1)
                    requestAnimationFrame(tick);
                (panes.at(-1)?.pane ?? dv).after(playBar(id));
                stepClock(id, k, 0);
            }
            /* Swipe is where every pair opens (owner, 2026-12-03: «режим шторки я бы сделал базовым»); side by side is one click.
               Sizes within 2 % count as one (round 9: a 440 and a 439 px shot of one screen lost their swipe). */
            if (all.length > 1 && list.every((x) => x.kind === 'img' || x.kind === 'video') && sizes.every(([w, h]) => w > 0 && Math.abs(w - w0) <= 0.02 * w0 && Math.abs(h - h0) <= 0.02 * h0)) {
                const group = el('div', 'dv-modes');
                group.setAttribute('role', 'group');
                group.setAttribute('aria-label', L.modes);
                // «Шторка | Рядом»: the default first (owner, 2026-12-09, «Лента»).
                [[L.swipe, true], [L.side, false]].forEach(([t, swipe]) => {
                    const b = el('button', '', t);
                    b.type = 'button';
                    b.dataset['mode'] = swipe ? 'swipe' : 'side';
                    b.onclick = () => {
                        setMode(swipe);
                        keep();
                    };
                    group.append(b);
                });
                modes = group;
                dv.prepend(group);
                dv.append(sw);
                setMode(keptRec['sw'] !== false);
            }
            // Frames keep their width as drawn: measured with no zoom, each inside a half, as decide.js always did.
            const widths = list.map((x, i) => {
                if (x.kind !== 'frame' || x.m === null)
                    return sizes[i]?.[0] ?? 0;
                const home = x.s.o.parentElement;
                const next = x.s.o.nextSibling;
                pane0.append(x.s.o);
                x.m.style.zoom = '';
                const w = x.m.offsetWidth;
                home?.insertBefore(x.s.o, next);
                return w;
            });
            list.forEach((x, i) => {
                const c = cards.find((y) => y.s === x.s);
                if (c !== undefined)
                    c.thumb.replaceChildren(thumbOf(x, widths[i] ?? 0));
            });
            render();
            return { list, widest: Math.max(1, ...widths), frames: list.some((x) => x.kind === 'frame' || x.kind === 'iframe') };
        };
        /* A card's thumbnail is its screen, small: a picture as it is; a clip at 80 % of its length, after the action, where
           the options differ (owner, 2026-12-09, «Лента»: a poster frame); an animated picture's frame on show at load; a live
           frame or a chart as a copy, scaled in settle(). Copies carry no ids and no clock (data-dv-c), so the clock and the
           page's checks never take them for the screens on the stage. */
        const thumbOf = (x, w) => {
            const m = x.m;
            if (m instanceof HTMLImageElement) {
                if (anims.has(m) && m.naturalWidth > 0) {
                    const c = el('canvas');
                    c.width = m.naturalWidth;
                    c.height = m.naturalHeight;
                    c.getContext('2d')?.drawImage(m, 0, 0);
                    return c;
                }
                const i = el('img');
                i.src = m.currentSrc || m.src;
                i.alt = '';
                i.draggable = false;
                return i;
            }
            if (m instanceof HTMLVideoElement) {
                const v = el('video');
                v.muted = true;
                v.playsInline = true;
                v.preload = 'auto';
                v.addEventListener('loadedmetadata', () => { if (Number.isFinite(v.duration))
                    v.currentTime = v.duration * 0.8; }, { once: true });
                v.src = m.currentSrc || m.src;
                return v;
            }
            if (m === null || (x.kind !== 'frame' && x.kind !== 'chart'))
                return D.createTextNode('');
            const src = x.kind === 'frame' ? m : m.querySelector('svg.rp-chart');
            const f = src?.cloneNode(true);
            if (!(f instanceof Element))
                return D.createTextNode('');
            f.removeAttribute('id');
            f.querySelectorAll('[id]').forEach((e) => { e.removeAttribute('id'); });
            if (f instanceof HTMLElement) {
                f.style.zoom = '';
                if (w > 0)
                    f.style.width = `${w}px`;
            }
            f.classList.add('dv-thumb-f');
            return f;
        };
        /* One scale per block, from the widest screen of ALL its options, so a switch never resizes anything. A live frame is
           drawn at most 1:1 and stacks under 60% (decide.js's rule); a picture may grow up to its own pixels (a 2x shot to
           twice its CSS size: owner, round 4: «увеличение не так страшно, просто место можно было лучше организовать») while
           it fits its half and the window's height. Every part of every option takes the tallest one's height, so a tab moves
           nothing. Returns what the block needs of the page. */
        const fit = ({ list, widest, frames }) => {
            const room = () => {
                const st = getComputedStyle(pane0);
                return pane0.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
            };
            dv.classList.remove('dv-stack');
            dv.style.removeProperty('--dv-col');
            const dense = Math.min(...list.map((x) => (x.m instanceof HTMLImageElement ? x.m.naturalWidth / (size(x)[0] || 1) : 1)));
            const tallest = Math.max(1, ...list.map((x) => size(x)[1]));
            const scaleNow = () => {
                const fitW = room() / widest;
                const k0 = frames || fitW < 1 ? Math.min(1, fitW) : Math.max(1, Math.min(dense, fitW, (innerHeight - 20 * rem()) / tallest));
                // A clip plays as a whole: it fits the window's height with its play bar, so no part of the motion is out of view.
                return list.some((x) => x.kind === 'video') ? Math.min(k0, Math.max(0.4, (innerHeight - 16 * rem()) / tallest)) : k0;
            };
            let k = scaleNow();
            /* Stacked, one above the other at the block's full width: live frames under 60% (decide.js's rule); pictures that are
               wide (more than twice as wide as tall) or would draw under 0.8 side by side (red team, round 4: text shots drawn
               at 0.46 made the changed words 5 px tall). */
            const wideShot = !frames && widest / tallest > 2;
            if (all.length > 1 && (frames ? k < 0.6 : wideShot || k < 0.8 || room() < 20 * rem())) {
                dv.classList.add('dv-stack');
                k = scaleNow();
            }
            // The first mode says what it shows: side by side, or one above the other.
            const sideBtn = modes?.querySelector('[data-mode="side"]');
            if (sideBtn)
                sideBtn.textContent = dv.classList.contains('dv-stack') ? L.stacked : L.side;
            if (dv.classList.contains('dv-swiping'))
                setMode(true);
            dv.dataset['scale'] = k.toFixed(3);
            list.forEach((x) => {
                if (x.m === null)
                    return;
                if (x.kind === 'frame')
                    x.m.style.zoom = k < 1 ? String(Math.max(0.4, k)) : '';
                const w = `${Math.floor(size(x)[0] * k)}px`;
                if (x.kind === 'img' || x.kind === 'video' || x.kind === 'iframe')
                    (x.m.closest('.ak-frame') ?? x.m).style.width = w;
                if (x.kind === 'chart')
                    x.m.style.width = w;
                // A scene is a page: drawn smaller by zoom, like a live frame, so its layout stays the one it was made at.
                if (x.kind === 'iframe')
                    x.m.style.zoom = k < 1 ? String(k) : '';
            });
            /* A half needs its widest screen at this scale or 20rem; each block hugs its own screens (red team, round 4), small
               shots centred in their halves. */
            const st = getComputedStyle(pane0);
            const padX = parseFloat(st.paddingLeft) + parseFloat(st.paddingRight) + 2;
            const cw = Math.max(...list.map((x) => (x.kind === 'frame' && x.m !== null ? x.m.getBoundingClientRect().width : size(x)[0] * k)), 0);
            const half = Math.max(cw + padX, 20 * rem());
            const gap = parseFloat(getComputedStyle(dv).columnGap) || 0;
            const full = pane0.getBoundingClientRect().width;
            const one = dv.classList.contains('dv-one');
            return { col: one ? (half - gap) / 2 : half, max: one ? (full - gap) / 2 : full, stack: dv.classList.contains('dv-stack') };
        };
        /* The ribbon: equal cards in one row while each keeps 19rem (four on a 1440 px window), else in balanced rows, 4 as
           2 + 2, never 3 + 1 (the prototype the owner picked, 2026-12-09). Then each copied thumbnail is scaled into its box. */
        const fitRibbon = () => {
            if (cards.length === 0)
                return;
            const gap = parseFloat(getComputedStyle(ribbon).columnGap) || 0;
            const most = Math.max(1, Math.floor((ribbon.clientWidth + gap) / (19 * rem() + gap)));
            ribbon.style.setProperty('--dv-cols', String(Math.ceil(cards.length / Math.ceil(cards.length / most))));
            for (const { thumb } of cards) {
                const f = thumb.querySelector(':scope > .dv-thumb-f');
                if (f === null)
                    continue;
                f.style.zoom = '';
                const r = f.getBoundingClientRect();
                if (r.width > 0 && r.height > 0)
                    f.style.zoom = String(Math.min(thumb.clientWidth / r.width, thumb.clientHeight / r.height));
            }
        };
        /* Every part of every screen takes the tallest one's height, measured at the half's final width (round 9: measured
           before --dv-col narrowed the half, a two-line description outgrew its one-line height when a tab showed it). */
        const level = () => {
            for (const s of all)
                for (const p of s.o.children)
                    if (p instanceof HTMLElement)
                        p.style.minHeight = '';
            const tall = new Map();
            for (const s of all) {
                const home = s.o.parentElement;
                const next = s.o.nextSibling;
                if (home !== pane0)
                    pane0.append(s.o);
                for (const cls of PARTS) {
                    const p = part(s.o, cls);
                    if (p !== null)
                        tall.set(cls, Math.max(tall.get(cls) ?? 0, p.getBoundingClientRect().height));
                }
                if (home !== pane0)
                    home?.insertBefore(s.o, next);
            }
            for (const s of all) {
                for (const cls of PARTS) {
                    const p = part(s.o, cls);
                    const h = tall.get(cls) ?? 0;
                    if (p !== null && h > 0)
                        p.style.minHeight = `${h}px`;
                }
            }
        };
        /** The block's half width; then the parts levelled, the ribbon laid out, twins copied, marks drawn. */
        const settle = (half, need) => {
            if (!dv.classList.contains('dv-stack') && half < need.max - 1)
                dv.style.setProperty('--dv-col', `${Math.ceil(half)}px`);
            level();
            fitRibbon();
            render();
            place();
        };
        return { loaded, ready, fit, settle, q, dv, row, marks: drawMarks };
    };
    /* A shot in a block opens with its pair, each picture at its own pixels (one image pixel to one screen pixel; owner,
       2026-12-03: «просто видеть оригинальную картинку с отметками»), the overlay scrolling when they do not fit; laid out
       side by side, one above the other, or as a swipe (owner, round 4: «она может легко вставать или слева и справа»). The
       default follows the block (a stacked pair opens stacked); a choice holds for the whole page. Esc, × or a click closes it. */
    const ZOOMS = ['row', 'col', 'swipe'];
    function openPair(block) {
        const frames = [...block.querySelectorAll(':scope > .dv-pane > .dv-opt > .dv-screen .ak-frame')];
        const names = frames.map((f) => f.closest('.dv-pane')?.querySelector('.dv-head-t')?.textContent.trim() ?? '');
        const z = el('div', 'ak-zoom dv-zoom');
        const bar = el('div', 'dv-modes dv-zbar');
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', L.modes);
        const stage = el('div', 'dv-zstage');
        z.append(bar, stage);
        const kept = store('zoom');
        // A pair in swipe opens in swipe (owner, 2026-12-03: swipe is where every pair starts).
        let mode = ZOOMS.find((k) => k === kept) ?? (block.classList.contains('dv-swiping') ? 'swipe' : block.classList.contains('dv-stack') ? 'col' : 'row');
        const id = block.dataset['dvC'] ?? '';
        if (clocks.has(id))
            z.append(playBar(id));
        const big = (f, cls = '') => {
            const c = f.cloneNode(true);
            const b = c instanceof HTMLElement ? c : el('div');
            b.className = `ak-zoom-f${cls === '' ? '' : ` ${cls}`}`;
            // The half's fitted width goes: the swipe's pictures fill it, the others get their own pixels below.
            b.style.width = '';
            b.removeAttribute('tabindex');
            b.querySelectorAll('img').forEach((i) => { i.draggable = false; });
            // A scene opens at its own size, interactive (in the half a layer over it only opens it).
            b.querySelectorAll('iframe').forEach((i) => { i.style.zoom = ''; });
            return b;
        };
        // CSS width that puts one pixel of the picture on one device pixel; a picture not loaded keeps its size in the page.
        const natW = (f) => {
            const v = f?.querySelector('video');
            if (v !== null && v !== undefined && v.videoWidth > 0)
                return v.videoWidth / devicePixelRatio;
            const sc = f?.querySelector('iframe');
            if (sc !== null && sc !== undefined)
                return Number(sc.getAttribute('width')) || sc.getBoundingClientRect().width;
            const img = f?.querySelector('img');
            const w = img?.naturalWidth ?? 0;
            return w > 0 ? w / devicePixelRatio : (f?.getBoundingClientRect().width ?? 1);
        };
        const draw = () => {
            bar.querySelectorAll('button').forEach((b, i) => { b.setAttribute('aria-pressed', String(ZOOMS[i] === mode)); });
            stage.className = `dv-zstage dv-z-${mode}`;
            if (mode === 'swipe' && frames.length >= 2) {
                const width = natW(frames[0]);
                const wrap = el('figure', 'dv-zoom-s');
                const labs = el('figcaption', 'dv-zsw-labs');
                labs.append(el('span', '', names[0] ?? ''), el('span', '', names[1] ?? ''));
                const sw = el('div', 'dv-zsw');
                sw.style.width = `${width}px`;
                const line = el('div', 'dv-sw-bar');
                const grip = el('span', 'dv-sw-grip');
                grip.append(svg('<path d="M8 6 4 10l4 4M12 6l4 4-4 4"/>', 'dv-sw-ic'));
                line.append(grip);
                const [fa, fb] = frames;
                if (fa === undefined || fb === undefined)
                    return;
                sw.append(big(fb, 'dv-zsw-b'), big(fa, 'dv-zsw-a'), line);
                sw.tabIndex = 0;
                sw.setAttribute('role', 'slider');
                sw.setAttribute('aria-label', L.divider);
                sw.setAttribute('aria-valuemin', '0');
                sw.setAttribute('aria-valuemax', '100');
                let x = 50;
                const set = (v) => {
                    x = Math.max(0, Math.min(100, v));
                    sw.style.setProperty('--x', `${x}%`);
                    sw.setAttribute('aria-valuenow', String(Math.round(x)));
                };
                set(50);
                sw.addEventListener('pointerdown', (e) => {
                    if (e.button !== 0)
                        return;
                    e.preventDefault();
                    sw.setPointerCapture(e.pointerId);
                    const move = (ev) => {
                        const r = sw.getBoundingClientRect();
                        set(((ev.clientX - r.left) / r.width) * 100);
                    };
                    move(e);
                    const up = () => {
                        sw.removeEventListener('pointermove', move);
                        sw.removeEventListener('pointerup', up);
                        sw.removeEventListener('pointercancel', up);
                    };
                    sw.addEventListener('pointermove', move);
                    sw.addEventListener('pointerup', up);
                    sw.addEventListener('pointercancel', up);
                });
                sw.addEventListener('click', (e) => { e.stopPropagation(); });
                sw.addEventListener('keydown', (e) => {
                    const to = { ArrowLeft: x - 5, ArrowRight: x + 5, Home: 0, End: 100 };
                    const v = to[e.key];
                    if (v === undefined)
                        return;
                    e.preventDefault();
                    set(v);
                });
                wrap.append(labs, sw);
                stage.replaceChildren(wrap);
                sw.focus({ preventScroll: true });
                return;
            }
            stage.replaceChildren(...frames.map((f, i) => {
                const b = big(f);
                b.style.width = `${natW(f)}px`;
                const side = el('figure', 'dv-zoom-s');
                side.append(el('figcaption', '', names[i] ?? ''), b);
                return side;
            }));
        };
        ZOOMS.forEach((k, i) => {
            const b = el('button', '', [L.side, L.stacked, L.swipe][i]);
            b.type = 'button';
            b.onclick = (e) => {
                e.stopPropagation();
                mode = k;
                store('zoom', k);
                draw();
            };
            bar.append(b);
        });
        bar.addEventListener('click', (e) => { e.stopPropagation(); });
        D.body.append(z);
        draw();
        window.akModal(z, names.join(' · '));
    }
    /* A live frame opens at its own size, zoom 1 (owner, 2026-12-03: the 1.08-2x zoom scrolled sideways and an image inside
       the frame grew to its pixels). Its boxes are drawn again on the 1:1 layout (zoomed text does not scale exactly), and
       each pin keeps the corner and offset it has in the half: placed again, a pin took another corner (24 px is a larger
       share of a shrunk frame), so the zoom showed other marks than the page. */
    function openFrame(f) {
        const big = f.cloneNode(true);
        if (!(big instanceof HTMLElement))
            return;
        big.style.zoom = '';
        // offsetWidth is the frame's width before its zoom in the half: the width it is drawn at.
        Object.assign(big.style, { width: `${f.offsetWidth}px`, boxSizing: 'border-box' });
        big.removeAttribute('tabindex');
        big.classList.add('ak-zoom-f');
        const wrap = el('div', 'dv-zl');
        const layer = el('div', 'dv-marks');
        wrap.append(big, layer);
        const z = el('div', 'ak-zoom');
        z.append(wrap);
        // Inside the mockup's root, so the frame keeps the tokens and kit rules it is drawn with.
        (f.closest('.ll-mockup') ?? D.body).append(z);
        drawLayer(big, layer);
        const half = f.closest('.dv-pane')?.querySelector(':scope > .dv-marks');
        const pinsOf = (x) => [...x.querySelectorAll('.mk-pin')].filter((p) => p.getBoundingClientRect().width > 0);
        const marksIn = [...big.querySelectorAll('.mk-mark')];
        const shown = half === null || half === undefined ? [] : [...half.querySelectorAll(':scope > .mk-pin')];
        const lr = layer.getBoundingClientRect();
        const own = pinsOf(big);
        const words = wordsOf(big);
        [...layer.querySelectorAll(':scope > .mk-pin')].forEach((zp, j) => {
            const oi = marksIn.indexOf(own[j]?.closest('.mk-mark') ?? big);
            const pb = half?.querySelector(`:scope > .dv-mk[data-i="${oi}"]`)?.getBoundingClientRect();
            const zb = layer.querySelector(`:scope > .dv-mk[data-i="${oi}"]`)?.getBoundingClientRect();
            const pp = shown[j]?.getBoundingClientRect();
            if (pb === undefined || zb === undefined || pp === undefined)
                return;
            // Past an edge of its box: the same screen pixels past that edge (the pin is 24 px at both sizes); beside the box (an
            // edge's middle): the same share of its length.
            const along = (v, lo, hi, zlo, zhi) => (v < lo ? zlo - (lo - v) : v > hi ? zhi + (v - hi) : zlo + ((v - lo) / Math.max(1, hi - lo)) * (zhi - zlo));
            const zx = along(pp.left + pp.width / 2, pb.left, pb.right, zb.left, zb.right);
            const zy = along(pp.top + pp.height / 2, pb.top, pb.bottom, zb.top, zb.bottom);
            // Words are larger at 1:1, so the spot may touch one: the nearest clear spot within 12 px, else the spot itself.
            const near = [];
            for (let dx = -12; dx <= 12; dx += 2)
                for (let dy = -12; dy <= 12; dy += 2)
                    near.push([zx + dx, zy + dy]);
            near.sort((p, q) => Math.hypot(p[0] - zx, p[1] - zy) - Math.hypot(q[0] - zx, q[1] - zy));
            const [bx, by] = near.find(([x, y]) => cover({ left: x - 13, right: x + 13, top: y - 13, bottom: y + 13 }, words) < 0.5) ?? [zx, zy];
            Object.assign(zp.style, { left: `${bx - lr.left}px`, top: `${by - lr.top}px` });
        });
        window.akModal(z, f.closest('.dv-pane')?.querySelector('.dv-head-t')?.textContent.trim() ?? '');
    }
    const EYE = '<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><circle cx="10" cy="10" r="2.5"/>';
    const EYE_OFF = '<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><path d="M3 3l14 14"/>';
    const start = async () => {
        try {
            D.querySelector('.ll-mockup')?.classList.add('dark');
            const set = blocks.map(setup).filter((b) => b !== null);
            // The one top bar: pager, title and the chat that asks left, ask.js's answered count and copy button right.
            const bar = D.querySelector('.mk-top');
            const qs = [...D.querySelectorAll('.ak-q')];
            if (bar !== null) {
                const left = el('div', 'dv-bar-l');
                const links = [...D.querySelectorAll('.mk-switch a[href]')];
                const at = links.findIndex((a) => a.getAttribute('aria-current') === 'page');
                if (links.length > 1 && at >= 0) {
                    /* No dead controls (red team): a page opened as a file cannot see whether its neighbours or the index sit beside
                       it, so «N из M» is plain text; a served page asks the server and makes the arrows and the index link it finds. */
                    const pager = el('nav', 'dv-pager dv-pager-plain');
                    const served = /^https?:$/u.test(location.protocol);
                    const there = (href, made) => {
                        void fetch(href, { method: 'HEAD' }).then((r) => { if (r.ok)
                            made(); }, () => undefined);
                    };
                    const count = el('span', 'dv-count', L.of(at + 1, links.length));
                    pager.append(count);
                    const index = D.querySelector('.mk-index[href]');
                    if (served && index !== null) {
                        there(index.href, () => {
                            const a = el('a', 'dv-count', count.textContent);
                            a.href = index.href;
                            a.title = L.all;
                            count.replaceWith(a);
                            pager.classList.remove('dv-pager-plain');
                        });
                    }
                    if (served) {
                        [[links[at - 1], L.prevPage, '<path d="M12 5l-5 5 5 5"/>', true], [links[at + 1], L.nextPage, '<path d="M8 5l5 5-5 5"/>', false]].forEach(([a, label, d, before]) => {
                            if (a === undefined)
                                return;
                            const href = a.href;
                            there(href, () => {
                                const s = el('a', 'dv-step');
                                s.href = href;
                                s.title = `${label}: ${a.textContent.trim()}`;
                                s.append(svg(d, 'dv-chev'));
                                if (before)
                                    pager.prepend(s);
                                else
                                    pager.append(s);
                                pager.classList.remove('dv-pager-plain');
                            });
                        });
                    }
                    left.append(pager);
                }
                else if (qs.length > 1) {
                    // A report: the pager walks its blocks, and its count («Блок 2 из 7», never read as the answered count) follows
                    // the one in view.
                    const pager = el('nav', 'dv-pager');
                    const count = el('span', 'dv-count');
                    const inView = () => Math.max(0, qs.filter((x) => x.getBoundingClientRect().top < innerHeight * 0.4).length - 1);
                    const step = (d, label) => {
                        const s = el('button', 'dv-step');
                        s.type = 'button';
                        s.title = label;
                        s.onclick = () => { qs[Math.max(0, Math.min(qs.length - 1, inView() + d))]?.scrollIntoView({ block: 'start' }); };
                        return s;
                    };
                    const prev = step(-1, L.prev);
                    const next = step(1, L.next);
                    // At either end its arrow is off (red team, round 4: both stayed live and did nothing).
                    const show = () => {
                        const cur = inView();
                        count.textContent = L.block(cur + 1, qs.length);
                        if (prev instanceof HTMLButtonElement)
                            prev.disabled = cur === 0;
                        if (next instanceof HTMLButtonElement)
                            next.disabled = cur === qs.length - 1;
                    };
                    pager.append(prev, count, next);
                    pager.querySelectorAll('.dv-step').forEach((b, i) => { b.append(svg(i === 0 ? '<path d="M12 5l-5 5 5 5"/>' : '<path d="M8 5l5 5-5 5"/>', 'dv-chev')); });
                    // The count is as wide as its longest text, so nothing moves while the page scrolls.
                    count.style.minWidth = `${L.block(qs.length, qs.length).length + 1}ch`;
                    left.append(pager);
                    show();
                    let raf = 0;
                    addEventListener('scroll', () => {
                        cancelAnimationFrame(raf);
                        raf = requestAnimationFrame(show);
                    }, { passive: true });
                }
                const h = (D.querySelector('.mk-h1')?.textContent ?? D.title).trim();
                const t = el('h1', 'dv-title', h);
                t.title = h;
                left.append(t);
                // Which chat asks, always in sight (owner, 2026-12-02): the line from the bottom, its name copies on a click.
                const line = D.querySelector('.ak-chatbar');
                if (line !== null) {
                    const from = el('span', 'dv-from');
                    // Words in spans, so only the name is cut with … and the account always shows.
                    from.append(...[...line.childNodes].map((n) => (n instanceof Text ? el('span', 'dv-from-l', n.textContent.trim()) : n.cloneNode(true))).filter((n) => n.textContent !== ''));
                    from.querySelectorAll('.ak-name').forEach((n) => {
                        n.title = `${n.dataset['akName'] ?? ''} — ${L.copyName}`;
                        n.replaceChildren(el('span', 'dv-name-t', n.textContent));
                    });
                    bar.append(from);
                    // Said once (owner, round 2: «Ответ в чат 2 раза дублируется»): the bottom line goes.
                    line.remove();
                }
                const right = el('div', 'dv-bar-r');
                const takeAll = D.querySelectorAll('.ak-all');
                const one = takeAll[0];
                if (takeAll.length === 1 && one instanceof HTMLElement && D.querySelectorAll('.ak-chat').length === 1) {
                    const words = one.textContent.trim();
                    one.title = words;
                    // On a narrow window only its icon shows (its words on hover), so the chat's name keeps its room.
                    // Short of room it keeps a short word (red team, round 4: a bare ✓✓ was a riddle), never the icon alone.
                    one.replaceChildren(svg('<path d="M2 10.5l3.5 3.5L12 7.5M8 14l1 1 8-8.5"/>', 'dv-all-ic'), el('span', 'dv-all-t', words), el('span', 'dv-all-s', one.dataset['short'] ?? words));
                    one.classList.add('dv-all');
                    right.append(one);
                }
                const dock = D.querySelector('.ak-dock');
                if (dock !== null)
                    right.append(dock);
                // The marks switch: an eye in the bar, struck through when the marks are hidden, its state in words on hover.
                const mk = dock?.querySelector('.ak-btn.ak-sec') ?? null;
                if (mk !== null) {
                    mk.classList.remove('ak-two');
                    mk.classList.add('dv-mk-t');
                    const eye = () => {
                        const off = D.body.classList.contains('ak-nomk');
                        mk.replaceChildren(svg(off ? EYE_OFF : EYE, 'dv-mk-ic'));
                        mk.title = off ? L.marksOff : L.marksOn;
                        mk.setAttribute('aria-label', mk.title);
                        mk.setAttribute('aria-pressed', String(!off));
                    };
                    eye();
                    mk.addEventListener('click', eye);
                    right.prepend(mk);
                }
                const copy = dock?.querySelector('.ak-btn:not(.ak-sec)') ?? null;
                if (copy !== null)
                    copy.title = copy.querySelector('.ak-on')?.textContent ?? copy.textContent;
                bar.prepend(left);
                bar.append(right);
            }
            // A decision page says what is decided above its halves (its question's data-q).
            for (const b of set) {
                const ask = b.q?.dataset['q'];
                // A question that repeats the page title («4. Карточка на доске» / «Карточка на доске: какой вариант») says only what is asked.
                const core = (D.querySelector('.mk-h1')?.textContent ?? '').replace(/^\s*\d+[.)]\s*/u, '').trim().toLowerCase();
                const said = has(ask) && core !== '' && ask.toLowerCase().includes(core) ? L.which : ask;
                if (b.q?.classList.contains('dv-q') === true && has(said))
                    b.dv.before(el('p', 'dv-ask', said));
            }
            D.addEventListener('click', (e) => {
                const shot = e.target instanceof Element ? e.target.closest('.dv-pane .dv-screen .ak-frame') : null;
                const block = shot?.closest('[data-dv]');
                if (shot === null || shot === undefined || block === null || block === undefined || D.body.classList.contains('ak-pinning'))
                    return;
                openPair(block);
            });
            // A live frame opens large on a click; no hint for it (owner, round 3: «полностью мне бесполезны»).
            D.addEventListener('click', (e) => {
                const f = e.target instanceof Element ? e.target.closest('.dv-pane .dv-screen > .frame') : null;
                if (f === null || D.body.classList.contains('ak-pinning'))
                    return;
                openFrame(f);
            });
            // A picture is a Tab stop and opens on Enter or Space (red team: zoom was mouse-only).
            D.addEventListener('keydown', (e) => {
                const f = e.target instanceof Element ? e.target.closest('.dv-pane .dv-screen :is(.ak-frame, .frame)') : null;
                if (f === null || e.target !== f || (e.key !== 'Enter' && e.key !== ' '))
                    return;
                e.preventDefault();
                const r = f.getBoundingClientRect();
                f.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
            });
            // Each block's comment goes in the row with its picks; below everything, one centred column: the notes of a page
            // with several questions, the folded proof, the block's intro line.
            for (const b of set) {
                const cm = b.q?.querySelector(':scope > .ak-cm');
                // A question of several views keeps its comment with its picks, under the last view.
                if (cm !== null && cm !== undefined && !b.dv.hasAttribute('data-dv-nopick'))
                    b.row.append(cm);
            }
            const foot = el('div', 'dv-foot');
            const single = D.querySelectorAll('.ak-chat').length <= 1;
            for (const end of D.querySelectorAll('.ak-end')) {
                if (end.closest('[data-ak-end]') !== null || !single)
                    continue;
                if (qs.length === 1 && end.querySelector('.ak-cbtn') === null)
                    end.hidden = true;
                else
                    foot.append(end);
            }
            const proof = D.querySelector('.dv-proof');
            if (proof !== null) {
                const sum = proof.querySelector(':scope > summary');
                if (sum !== null && ru && sum.textContent.trim() === 'How it was checked')
                    sum.textContent = L.proof;
                foot.append(proof);
            }
            const intro = D.querySelector('.rp-intro');
            if (intro !== null)
                foot.append(intro);
            const chatbar = D.querySelector('.ak-chatbar');
            if (chatbar !== null)
                foot.append(chatbar);
            const only = set.length === 1 ? set[0] : undefined;
            if (only !== undefined && !root.classList.contains('rp'))
                only.dv.after(foot);
            else
                (D.querySelector('.mk-wrap') ?? D.querySelector('body > main') ?? D.body).append(foot);
            /* Measured after the fonts and the screens load, while the page is still hidden; again on a resize and when a face
               loads later. Every declared face is loaded first: one used only inside a hidden option has not started by
               fonts.ready, and the frame was measured in the fallback (LifeLines finding 554, 2026-12-03). */
            await Promise.race([Promise.all([D.fonts.ready, ...[...D.fonts].map((f) => f.load().catch(() => undefined)), ...set.map((b) => b.loaded())]), new Promise((r) => { setTimeout(r, 2500); })]);
            const done = set.map((b) => [b, b.ready()]);
            /* The top bar keeps the title (16ch) and the chat's name (14ch) readable (red team: the name shrank to «…»): when
               they do not fit, the bar's buttons become icons with their words on hover. */
            /* The top bar never cuts the title or the chat's name (red team, round 4): one row while both fit; else two rows
               (the pager and the title, then the chat and the buttons); else the buttons turn to icons. Set on load and resize
               only, so nothing moves while the page is used. */
            const tighten = () => {
                if (bar === null)
                    return;
                const cut = () => [...bar.querySelectorAll('.dv-title, .dv-name-t, .dv-bar-l, .dv-from')].some((e) => e.scrollWidth > e.clientWidth + 1);
                bar.classList.remove('dv-two', 'dv-tight');
                if (cut())
                    bar.classList.add('dv-two');
                if (cut())
                    bar.classList.add('dv-tight');
                root.style.setProperty('--dv-bar', `${bar.getBoundingClientRect().height}px`);
            };
            const fitAll = () => {
                // Each block hugs its own screens (red team, round 4: one width for all left 111-190 px gutters); one pick width.
                const need = done.map(([b, r]) => b.fit(r));
                done.forEach(([b], i) => {
                    const n = need[i];
                    if (n !== undefined)
                        b.settle(Math.min(n.col, n.max), n);
                });
                tighten();
                centreGlyphs(D);
                shotMarks();
            };
            fitAll();
            // Marks follow late layout (fonts and pictures inside frames): redrawn once all has loaded and whenever a frame resizes.
            const redraw = () => { done.forEach(([b]) => { b.marks(); }); };
            if (D.readyState !== 'complete')
                addEventListener('load', redraw, { once: true });
            const ro = new ResizeObserver(() => { requestAnimationFrame(redraw); });
            D.querySelectorAll('.dv-pane .frame, .dv-pane .frame .mk-mark').forEach((x) => { ro.observe(x); });
            // Points ask.js puts on a picture are centred too, once they are drawn.
            let raf = 0;
            new MutationObserver(() => {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(() => { centreGlyphs(D); });
            }).observe(D.body, { childList: true, subtree: true });
            let t = 0;
            addEventListener('resize', () => {
                clearTimeout(t);
                t = setTimeout(fitAll, 120);
            });
            // A face that finishes after the first measure (added late, or past the 2.5 s cap) changes widths: measure again.
            D.fonts.addEventListener('loadingdone', () => {
                clearTimeout(t);
                t = setTimeout(fitAll, 60);
            });
        }
        finally {
            root.classList.remove('dv-pending');
            /* Button contents are centred by their ink, and while the page is hidden no word has ink to measure: centred again
               once it shows, before it paints (2026-12-09: the card's pick, whose tick room pads its right side, sat 6 px off). */
            centreGroups(D);
        }
    };
    if (D.readyState === 'loading')
        D.addEventListener('DOMContentLoaded', () => { void start(); });
    else
        void start();
})();
