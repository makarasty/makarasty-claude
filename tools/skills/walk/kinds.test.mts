// Cases for the detectors added from the 2026-12-07 complaint list: scroll tracks, right-edge steps, icon sizes in a
// row, card padding, a tab row that moves or blinks its counts, hover that moves, a chart tooltip after a resize, a
// skeleton list that does not mirror its content, a loader over a skeleton. Pure verdicts always run; the page cases
// run when WALK_PLAYWRIGHT names a folder with Playwright.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import type { FilmInput } from './film.mts';

const root = mkdtempSync(join(tmpdir(), 'walk-kinds-test-'));
mkdirSync(join(root, 'claude'), { recursive: true });
process.env['CLAUDE_CONFIG_DIR'] = join(root, 'claude');
const { installedChromium } = await import('./config.mts');
const { filmRecorder, filmVerdict } = await import('./film.mts');
const { lookHover, markCharts, markHoverTargets, markLayers, newLayers, probePage, readRow, restoreScroll, saveScroll, watchRow } = await import('./probes.mts');
const { sweepRows } = await import('./catalogue.mts');
after(() => {
    rmSync(root, { recursive: true, force: true });
});

describe('filmVerdict on skeleton lists and stacked loaders', () => {
    const vp = { width: 1440, height: 900 };
    it('calls a 14-row skeleton list replaced by 4 taller rows a mismatch of rows and row height, without a box check', () => {
        const film: FilmInput = {
            frames: [{ t: 0, sk: [[1, 491, 361, 908, 434, 'div.ll-skeleton']] }, { t: 500, sk: [] }],
            shifts: [],
            swaps: [{ t: 500, id: 9, cls: 'div.list', parent: 'div.feed', dy: 0, sk: [491, 361, 908, 434], skRows: { n: 14, pitch: 31, x: 505 }, contentRows: { n: 4, pitch: 72, x: 491 }, rowsOnly: true }],
        };
        const [m] = filmVerdict(film, vp).mismatches;
        assert.deepEqual(m?.why, ['rows', 'row height', 'first column']);
    });

    it('keeps a skeleton list that mirrors its rows out, and reports one entry per kind of placeholder', () => {
        const same = { t: 500, id: 9, cls: 'div.list', parent: 'div.feed', dy: 0, sk: [0, 0, 100, 100] as [number, number, number, number], skRows: { n: 7, pitch: 50, x: 84 }, contentRows: { n: 7, pitch: 50, x: 84 }, rowsOnly: true };
        assert.deepEqual(filmVerdict({ frames: [], shifts: [], swaps: [same] }, vp).mismatches, []);
        const icon = (y: number): FilmInput['swaps'][number] => ({ t: 1, id: y, cls: 'div.nav-skeleton', parent: 'nav.rail', dy: 0, sk: [24, y, 52, 21], content: [14, y - 11, 52, 43] });
        assert.equal(filmVerdict({ frames: [], shifts: [], swaps: [icon(136), icon(179), icon(222)] }, vp).mismatches.length, 1);
    });

    it('passes the stacked loaders through', () => {
        const stacked = [{ t: 40, loader: 'div.default-loader', skeleton: 'div.list-skeleton', box: [700, 420, 40, 40] as [number, number, number, number] }];
        assert.deepEqual(filmVerdict({ frames: [], shifts: [], swaps: [], stacked }, vp).stacked, stacked);
    });
});

describe('sweepRows on the new fields', () => {
    it('fires on a blinked tab count, a hover move, a lost chart tooltip and a mismatched skeleton', () => {
        const rows = [
            { route: '/a', clicks: [{ name: 'click1', badgeBlink: [{ tab: 'System Log 7', was: '7', frames: 30 }] }, { name: 'click2' }] },
            { route: '/b', hoverMoves: [{ el: 'button', part: 'itself', dx: 0, dy: -2, dw: 0, dh: 0 }], chartTooltip: [] },
            { route: '/c', chartTooltip: [{ chart: 'svg in div.chart', tip: 'div.popup', after: false }] },
            { route: '/d', film: { mismatches: [{ why: ['rows'] }], stacked: [] } },
        ];
        assert.deepEqual(sweepRows(rows, 'clicks.badgeBlink').map((h) => [h.route, h.where]), [['/a', ['click1']]]);
        assert.deepEqual(sweepRows(rows, 'hoverMoves').map((h) => h.route), ['/b']);
        assert.deepEqual(sweepRows(rows, 'chartTooltip').map((h) => h.route), ['/c']);
        assert.deepEqual(sweepRows(rows, 'film.mismatches').map((h) => h.route), ['/d']);
        assert.deepEqual(sweepRows(rows, 'film.stacked'), []);
    });
});

interface KPage {
    setContent(html: string): Promise<void>;
    evaluate<R, A = undefined>(fn: (arg: A) => R, arg?: A): Promise<Awaited<R>>;
    waitForTimeout(ms: number): Promise<void>;
    hover(selector: string): Promise<void>;
    click(selector: string): Promise<void>;
    close(): Promise<void>;
}
interface KBrowser {
    newPage(options: { viewport: { width: number; height: number } }): Promise<KPage>;
    close(): Promise<void>;
}
interface KPlaywright {
    chromium: { executablePath(): string; launch(options: { headless: boolean; executablePath?: string }): Promise<KBrowser> };
}
const prop = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const isPw = (m: unknown): m is KPlaywright => typeof prop(prop(m, 'chromium'), 'launch') === 'function';
const pw = ((): KPlaywright | null => {
    const where = process.env['WALK_PLAYWRIGHT'];
    if (where === undefined || where === '') return null;
    try {
        const m: unknown = createRequire(join(where, 'package.json'))('playwright');
        return isPw(m) ? m : null;
    } catch {
        return null;
    }
})();

describe('the new page detectors in a real page', { skip: pw ? false : 'Playwright not loadable: set WALK_PLAYWRIGHT' }, () => {
    let browser: KBrowser | undefined;
    const open = async (body: string, head = ''): Promise<KPage> => {
        assert.ok(browser, 'the browser did not launch');
        const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
        await page.setContent(`<!doctype html><html><head><style>${head}</style></head><body style="margin:0;font:14px sans-serif"><main style="padding:8px">${body}</main></body></html>`);
        return page;
    };
    const opts = { pageSelector: 'main', iconClass: 'material-(symbols|icons)', kitClasses: [] };
    it('launches', async () => {
        assert.ok(pw);
        let exe = '';
        try {
            if (!existsSync(pw.chromium.executablePath())) exe = installedChromium();
        } catch {
            exe = installedChromium();
        }
        browser = await pw.chromium.launch({ headless: true, ...(exe === '' ? {} : { executablePath: exe }) });
    });
    after(async () => {
        await browser?.close();
    });

    it('finds a scroller with its own track inside a scroller with one, and a track kept for nothing', async () => {
        const tall = '<div style="height:900px">tall</div>';
        const page = await open(
            `<div id="outer" style="height:300px;overflow-y:scroll"><div id="inner" style="height:200px;overflow-y:scroll">${tall}</div>${tall}</div>` +
                '<div id="idle" style="height:100px;overflow-y:auto;scrollbar-gutter:stable;margin-top:8px">short</div>' +
                '<div style="position:fixed;left:1200px;top:0;width:300px;height:200px;overflow-y:auto;scrollbar-gutter:stable">drawer</div>',
        );
        const found = (await page.evaluate(probePage, opts)).doubleScroll ?? [];
        assert.ok(found.some((d) => d.why === 'nested' && /#?inner|div/u.test(d.el)), JSON.stringify(found));
        assert.ok(found.some((d) => d.why === 'idle'), JSON.stringify(found));
        assert.ok(!found.some((d) => d.el.includes('drawer')), JSON.stringify(found));
        await page.close();
    });

    it('finds blocks in one column whose drawn right edges step by a track width, not equal ones', async () => {
        const card = (inset: number): string => `<div><div style="height:60px;margin-right:${inset}px;background:#ddd">block</div></div>`;
        const page = await open(`<section style="width:600px">${card(0)}${card(12)}</section>`);
        const steps = (await page.evaluate(probePage, opts)).rightSteps ?? [];
        assert.equal(steps.length, 1);
        assert.deepEqual(steps[0]?.rights.map((r) => r - (steps[0]?.rights[0] ?? 0)), [0, -12]);
        await page.setContent(`<main style="padding:8px"><section style="width:600px">${card(0)}${card(0)}</section></main>`);
        assert.deepEqual((await page.evaluate(probePage, opts)).rightSteps, []);
        await page.close();
    });

    it('finds clickable icons in one row drawn at two sizes', async () => {
        const btn = (size: number): string => `<button style="border:0;background:none"><span class="material-symbols-rounded" style="font-size:${size}px">x</span></button>`;
        const glyph = (size: number): string => `<span class="material-symbols-rounded" style="font-size:${size}px">x</span>`;
        // A clickable row: its glyphs inherit the pointer and are parts of one control, not tools side by side.
        const row = `<div style="display:flex;cursor:pointer">${glyph(14)}<span>Provider</span>${glyph(21)}</div>`;
        const page = await open(`<div style="display:flex;gap:4px;align-items:center">${btn(20)}${btn(16)}</div><div style="display:flex">${btn(20)}${btn(20)}</div>${row}`);
        const sizes = (await page.evaluate(probePage, opts)).iconSizes ?? [];
        assert.equal(sizes.length, 1);
        assert.deepEqual(sizes[0]?.sizes, [20, 16]);
        await page.close();
    });

    it('finds a small card with an empty bottom, one with lopsided padding and one that cuts its content', async () => {
        const card = (style: string, inner: string): string => `<div style="width:200px;height:120px;border-radius:8px;background:#eee;margin:4px;${style}">${inner}</div>`;
        // One wrapping row, so every case sits inside the 800px viewport the probe reads.
        const page = await open(
            // The loading bar paints its ::after, as a skeleton that pulses does.
            '<style>.bar::after{content:"";position:absolute;inset:0;background:#ccc}</style>' +
            '<div style="display:flex;flex-wrap:wrap;align-items:flex-start">' +
                // A wide tile is still a tile: its empty bottom is found at any width.
                '<div style="width:700px;height:80px;border-radius:8px;background:#eee;padding:12px;margin:4px"><p style="margin:0">Wide</p></div>' +
                card('padding:12px', '<p style="margin:0">Total 5</p>') +
                card('padding:24px 12px 8px', '<p style="margin:0;height:88px">Total 5</p>') +
                card('padding:12px;overflow:hidden', '<p style="margin:0;height:140px">Total</p><p style="margin:0">cut</p>') +
                card('padding:12px;display:flex;align-items:center', '<p style="margin:0">Centred</p>') +
                // A corner cluster pinned out of flow over a centred block is not the block's top.
                card('padding:12px;display:flex;align-items:center;position:relative', '<span style="position:absolute;top:3px;right:6px"><b>i</b></span><p style="margin:0">Centred</p>') +
                // An out-of-flow layer inside the content box (a chip layer) is read like the rest of the block.
                card('padding:12px;position:relative', '<p style="margin:0">Top</p><span style="position:absolute;left:12px;bottom:12px">Bottom layer</span>') +
                // A bordered panel inside the padding is read by its border, not by the words inset in it.
                card('padding:12px;height:auto', '<div style="border:1px solid #999;padding:4px 8px 24px"><p style="margin:0">Inset</p></div>') +
                // Rows under hairlines, the last row's padding given back by the card: the gaps match, the paddings need not.
                card('padding:12px 12px 4px;height:auto', '<div style="padding:0 0 8px"><span>Row one</span></div><div style="padding:8px 0;border-top:1px solid #999"><span>Row two</span></div>') +
                // A centred loading block ends in a bar with no words: the bar is its bottom, not the text above it.
                card('padding:12px;display:flex;flex-direction:column;justify-content:center', '<p style="margin:0">Loading</p><i class="bar" style="display:block;height:30px;position:relative"></i>') +
                // A row stretches its short card beside a tall one, content at the top: the row's layout, not the card's.
                '<div style="display:grid;grid-template-columns:200px 200px;gap:4px">' +
                '<div style="padding:12px;border-radius:8px;background:#eee"><p style="margin:0">Short</p></div>' +
                '<div style="padding:12px;border-radius:8px;background:#eee"><p style="margin:0;height:120px">Tall</p></div></div></div>',
        );
        assert.ok(await page.evaluate(() => [...document.querySelectorAll('p')].every((p) => p.getBoundingClientRect().bottom < 800)), 'a case fell below the viewport');
        // A card the fold cuts is skipped, not read as an empty bottom.
        const cut = await open('<div style="height:760px"></div>' + card('padding:12px', '<p style="margin:0">Total</p><p style="margin:60px 0 0">below</p>'));
        assert.deepEqual((await cut.evaluate(probePage, opts)).cardFit, []);
        await cut.close();
        const fit = (await page.evaluate(probePage, opts)).cardFit ?? [];
        assert.deepEqual(
            fit.map((c) => c.why),
            ['uneven', 'uneven', 'padding', 'clipped'],
        );
        await page.close();
    });

    it('finds a round mark drawn as an oval, never a circle, a text pill or a bar', async () => {
        const mark = (w: number, h: number, inner: string, extra = ''): string =>
            `<span style="display:inline-flex;width:${w}px;height:${h}px;border-radius:50%;background:#2a6;margin:4px;${extra}">${inner}</span>`;
        const glyph = '<i class="material-symbols-rounded" style="font-style:normal;font-size:10px">check</i>';
        const page = await open(
            mark(13.88, 16.88, glyph) +
                mark(16, 16, glyph) +
                '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#2a6;margin:4px">12 cases</span>' +
                '<span style="display:inline-block;padding:0 4px;height:16px;border-radius:8px;background:#2a6;margin:4px;font-size:11px">12</span>' +
                '<div style="width:200px;height:8px;border-radius:4px;background:#2a6;margin:4px"></div>',
        );
        const ovals = (await page.evaluate(probePage, opts)).ovalMarks ?? [];
        assert.deepEqual(
            ovals.map((m) => [m.w, m.h]),
            [[13.88, 16.88]],
        );
        await page.close();
    });

    it('watches a tab row: a count that blinks to a placeholder and a row that grows are reported', async () => {
        const page = await open(
            `<div id="bar" style="display:flex;align-items:center;gap:8px"><div role="tablist" style="display:flex;gap:8px">` +
                `<button role="tab" data-walk-click="t1">Audit log <span class="n">14</span></button><button role="tab">System Log <span class="n">7</span></button></div><span id="extra"></span></div>`,
        );
        await page.evaluate(watchRow, { clickId: 't1' });
        await page.evaluate(() => {
            for (const n of document.querySelectorAll('.n')) n.innerHTML = '<i class="skeleton" style="display:inline-block;width:20px;height:10px"></i>';
            const extra = document.getElementById('extra');
            if (extra !== null) extra.style.cssText = 'display:inline-block;height:60px;width:10px';
            setTimeout(() => {
                document.querySelectorAll('.n').forEach((n, i) => {
                    n.textContent = i === 0 ? '14' : '7';
                });
                if (extra !== null) extra.style.cssText = '';
            }, 150);
        });
        await page.waitForTimeout(400);
        const w = await page.evaluate(readRow);
        assert.ok(w !== null);
        assert.deepEqual(
            w.blinks.map((b) => b.was),
            ['14', '7'],
        );
        assert.ok(w.rowChange > 30, String(w.rowChange));
        assert.equal(w.rowWidthChange, 0);
        await page.close();
    });

    it('sees a control whose icon grows on hover, and not one that only recolours', async () => {
        const page = await open(
            '<button id="grow" style="padding:8px"><span class="ic" style="display:inline-block;width:16px;height:16px;background:#333;transition:none">i</span></button>' +
                '<button id="tint" style="padding:8px">Tint</button>',
            '#grow:hover .ic{transform:scale(1.25)} #tint:hover{color:red}',
        );
        assert.equal(await page.evaluate(markHoverTargets, { root: 'main', max: 10 }), 2);
        const before = [await page.evaluate(lookHover, '0'), await page.evaluate(lookHover, '1')];
        await page.hover('[data-walk-hov="0"]');
        const grown = await page.evaluate(lookHover, '0');
        await page.hover('[data-walk-hov="1"]');
        const tinted = await page.evaluate(lookHover, '1');
        const moved = (a: typeof grown, b: typeof grown): boolean => a.some((p, k) => { const q = b[k]; return q !== undefined && Math.abs(p.w - q.w) > 0.5; });
        assert.equal(moved(before[0] ?? [], grown), true);
        assert.equal(moved(before[1] ?? [], tinted), false);
        await page.close();
    });

    it('marks controls below the fold after those in view, and puts every scroll back where it was', async () => {
        const page = await open('<div id="s" style="height:300px;overflow-y:auto"><button>In view</button><div style="height:1200px"></div><button>Below</button></div>');
        assert.equal(await page.evaluate(markHoverTargets, { root: 'main', max: 5 }), 2);
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-walk-hov]')].map((b) => [b.textContent, b.getAttribute('data-walk-hov')])), [['In view', '0'], ['Below', '1']]);
        await page.evaluate(saveScroll);
        await page.hover('[data-walk-hov="1"]');
        assert.ok((await page.evaluate(() => document.getElementById('s')?.scrollTop ?? 0)) > 0);
        await page.evaluate(restoreScroll);
        assert.equal(await page.evaluate(() => document.getElementById('s')?.scrollTop), 0);
        await page.close();
    });

    it('finds a chart and the tooltip layer a hover puts up, and nothing once the chart stops answering', async () => {
        const page = await open(
            '<div class="default-loader"><svg width="600" height="300"></svg></div><div class="chart"><svg id="c" width="400" height="200" style="display:block;background:#f4f4f4"></svg></div><div id="tip" style="position:fixed;display:none;left:10px;top:10px">Mar 3: 12 cases</div>',
        );
        await page.evaluate(() => {
            const tip = document.getElementById('tip');
            const show = (): void => {
                if (tip !== null) tip.style.display = 'block';
            };
            document.getElementById('c')?.addEventListener('mousemove', show);
            // The bug the check is for: a resize drops the listener.
            addEventListener('resize', () => document.getElementById('c')?.removeEventListener('mousemove', show));
        });
        assert.deepEqual(await page.evaluate(markCharts, 'main'), ['svg in div.chart']);
        await page.evaluate(markLayers);
        await page.hover('[data-walk-chart="0"]');
        assert.deepEqual(await page.evaluate(newLayers), ['div.']);
        await page.evaluate(() => {
            const tip = document.getElementById('tip');
            if (tip !== null) tip.style.display = 'none';
            dispatchEvent(new Event('resize'));
        });
        await page.evaluate(markLayers);
        await page.hover('main');
        await page.hover('[data-walk-chart="0"]');
        assert.deepEqual(await page.evaluate(newLayers), []);
        await page.close();
    });

    it('records a skeleton list block, the rows that replace it and a spinner laid over a skeleton, not a busy button with its own spinner', async () => {
        const rows = (n: number, h: number, cls: string): string => Array.from({ length: n }, () => `<div class="${cls}" style="height:${h}px;margin-bottom:4px;background:#ddd"></div>`).join('');
        const page = await open(`<div id="feed"><div id="sk">${rows(8, 20, 'x-skeleton')}</div><div class="x-spinner" style="position:absolute;left:100px;top:40px;width:30px;height:30px"></div></div><button aria-busy="true" style="margin-top:20px"><span class="x-spinner" style="display:inline-block;width:20px;height:20px"></span> Saving</button>`);
        await page.evaluate(filmRecorder, { sk: '[class*="skeleton"], [class*="spinner"], [aria-busy="true"]', page: 'main', loader: 'spinner' });
        await page.waitForTimeout(200);
        await page.evaluate(() => {
            const feed = document.getElementById('feed');
            if (feed !== null) feed.innerHTML = '<ol style="margin:0;padding:0">' + Array.from({ length: 3 }, (_, i) => `<li style="height:60px;list-style:none">row ${i}</li>`).join('') + '</ol>';
        });
        await page.waitForTimeout(300);
        const film = await page.evaluate(() => {
            const f = window.walkFilmData;
            if (f === undefined) throw new TypeError('the film recorder did not run');
            f.ended = true;
            return { swaps: f.swaps, stacked: f.stacked ?? [] };
        });
        const block = film.swaps.find((s) => s.rowsOnly === true);
        assert.equal(block?.skRows?.n, 8);
        assert.equal(block?.contentRows?.pitch, 60);
        assert.equal(film.stacked.length, 1);
        assert.match(film.stacked[0]?.loader ?? '', /spinner/u);
        await page.close();
    });
});
