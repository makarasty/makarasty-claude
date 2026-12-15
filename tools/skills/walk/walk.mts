#!/usr/bin/env node
// Parallel visual walk of a running web app: N headless Chromium windows share one sign-in and walk every route.
//   node walk.mts run <outDir> [--project <dir>] [--config <file>] [--origin <url>] [--workers 6] [--filter <substr> | --routes /a,/b]
//        [--limit <n>] [--quick] [--film] [--hover] [--clicks] [--no-hover] [--no-clicks] [--batch <n>] [--max-minutes 40] [--allow-remote]
//        [--impeccable]   also run the impeccable detector on each route as shown (antislop/impeccable.mts, flagged rules + advice)
//   node walk.mts login [--project <dir>]   a visible window opens; the person signs in by hand; the session is saved
//   node walk.mts batches <outDir>          rebuilds batch-NN.json and summary.json from a walk.jsonl (a cut-short run)
//   node walk.mts config [--project <dir>]  prints the resolved config
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:net';
import { scan as impeccableScan, unusable as impeccableUnusable } from '../antislop/impeccable.mts';
import type { Scan } from '../antislop/impeccable.mts';
import { ACTION_SEGMENT, CONFIG_HOME, VIEW_SKIP, chosenChromium, findPlaywright, installedChromium, isLocalOrigin, landedElsewhere, loadConfig, routeKey, runtimeRegex, shapeOf, unsafeRegex } from './config.mts';
import { installGuard } from './guard.mts';
import { launchOptions } from '../lib/helium.mts';
import { filmRecorder, filmVerdict, motionRecorder, motionVerdict } from './film.mts';
import type { Film, FilmResult } from './film.mts';
import { autoBatch, lookHover, markCharts, markHoverTargets, markLayers, newLayers, probeDialog, probeFloating, probePage, readRow, readRows, restoreScroll, saveScroll, slugOf, watchRow, writeBatches } from './probes.mts';
import type { ProbeOptions } from './probes.mts';
import type { PwBrowser, PwContext, PwContextOptions, PwHandle, PwPage, PwRequest, PwScreenshotOptions } from './pw.mts';
import type { BadgeBlink, ChartTip, ClickKind, ClickRow, DialogResult, FloatingHit, HoverMove, HoverRow, MovedResult, Opening, TileMove, WalkRow } from './rows.mts';

// What the page-side callbacks below keep on `window` between two evaluate calls.
declare global {
    interface Window {
        walkAddedDark?: boolean;
        walkMutations?: number;
        walkObserver?: MutationObserver;
        walkResources?: number;
        walkFocus?: Element | null;
        walkHref?: string;
        walkLastMutation?: number;
    }
}

/** Init script: when the DOM last changed (not counting the walker's own data-walk marks), for the settle waits. */
function quietRecorder(): void {
    if (window.walkLastMutation !== undefined) return;
    window.walkLastMutation = performance.now();
    new MutationObserver((list) => {
        if (list.some((m) => !(m.type === 'attributes' && String(m.attributeName).startsWith('data-walk')))) window.walkLastMutation = performance.now();
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
}

/** A Vue 3 app as the page exposes it: only what the walk reads. */
interface VueRoute {
    path: string;
    redirect?: unknown;
    components?: unknown;
}
interface VueRouter {
    getRoutes(): VueRoute[];
    push(path: string): Promise<unknown>;
}
interface VueApp {
    config: { globalProperties: { $router?: VueRouter | null } };
}

type Plain = Record<string, unknown>;
/** A property of an object; anything else has none. */
const get = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const messageOf = (e: unknown): string => String(get(e, 'message'));
// A self-signed dev certificate still means the server answers.
const CERT_FAULT = /certificate|self.signed|CERT_/iu;
const isCertFault = (e: unknown): boolean => {
    const cause = get(e, 'cause');
    const code = get(cause, 'code');
    const message = get(cause, 'message');
    return CERT_FAULT.test(typeof code === 'string' && code !== '' ? code : typeof message === 'string' ? message : '');
};

const args = process.argv.slice(2);
const opt = (name: string, dflt: string): string => {
    const i = args.indexOf(name);
    return i >= 0 ? (args.splice(i, 2)[1] ?? '') : dflt;
};
const flag = (name: string): boolean => {
    const i = args.indexOf(name);
    if (i < 0) return false;
    args.splice(i, 1);
    return true;
};
const USAGE = 'usage: node walk.mts run <outDir> [--project <dir>] [--workers 6] [--filter <s> | --routes /a,/b] [--quick] [--film] ... | login | batches <outDir> | config';
const num = (name: string, dflt: number, min: number): number => {
    const v = Number(opt(name, String(dflt)));
    if (!Number.isInteger(v) || v < min) {
        console.error(`walk: ${name} takes a whole number >= ${min}.`);
        process.exit(2);
    }
    return v;
};
const project = resolve(opt('--project', process.cwd()));
const originArg = opt('--origin', '');
const cfg = loadConfig(project, opt('--config', ''), originArg === '' ? {} : { origin: originArg });
const workers = num('--workers', 6, 1);
const filter = opt('--filter', '');
const only = opt('--routes', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const limit = num('--limit', 0, 0);
const maxMinutes = Math.min(num('--max-minutes', 40, 1), 30000);
const batchArg = num('--batch', 0, 0);
// --quick is the light shot and probes; a detector that needs a film, hovers or clicks asks for them by name.
const quick = flag('--quick');
const film = flag('--film');
const hover = quick ? flag('--hover') : !flag('--no-hover');
const clicks = quick ? flag('--clicks') : !flag('--no-clicks');
const allowRemote = flag('--allow-remote');
const impeccable = flag('--impeccable');
const [cmd, outArg] = args;
// --impeccable attaches to the walk's browser through a DevTools port on 127.0.0.1, open for the walk's length: any local
// process could drive the signed-in windows meanwhile. Only for `run`, never for the sign-in window of `login`; checked
// before the run folder is made, so a missing binary leaves no half-made folder.
if (impeccable && cmd === 'run') {
    const why = impeccableUnusable();
    if (why !== undefined) {
        console.error(`walk: --impeccable: ${why}`);
        process.exit(1);
    }
}
const CDP_PORT = impeccable && cmd === 'run' ? await freePort() : 0;
const ORIGIN = cfg.origin;
let HOST = '';
let BASE = '';
try {
    HOST = ORIGIN === '' ? '' : new URL(ORIGIN).origin;
    BASE = ORIGIN === '' ? '' : new URL(ORIGIN).pathname.replace(/\/+$/u, '');
} catch {
    console.error(`walk: ${ORIGIN} is not a URL.`);
    process.exit(2);
}
const WIDE = { width: cfg.viewports.wide[0], height: cfg.viewports.wide[1] };
const NARROW = { width: cfg.viewports.narrow[0], height: cfg.viewports.narrow[1] };
// Two projects can share a folder name: the saved session is keyed by the full path too.
const STATE_HOME = join(CONFIG_HOME, 'walk', 'state', `${basename(project)}-${createHash('sha1').update(project.toLowerCase()).digest('hex').slice(0, 8)}.json`);
const savedState = cfg.signIn.state === '' ? STATE_HOME : resolve(project, cfg.signIn.state);

interface Summary {
    routes: number;
    shot: number;
    errors: number;
    impeccableNotScanned?: number;
    batch: number;
    batches: number;
}

const failed = (r: WalkRow): boolean => r.error !== undefined && r.error !== '';

function finish(outDir: string, extra: Plain = {}): Summary {
    const jsonl = join(outDir, 'walk.jsonl');
    const summaryFile = join(outDir, 'summary.json');
    const earlier: unknown = existsSync(summaryFile) ? JSON.parse(readFileSync(summaryFile, 'utf8')) : {};
    const before: Plain = typeof earlier === 'object' && earlier !== null ? { ...earlier } : {};
    // Batch files of an earlier split would send a judge the same routes twice.
    for (const f of readdirSync(outDir)) if (/^batch-\d+\.json$/u.test(f)) rmSync(join(outDir, f), { force: true });
    const rows = existsSync(jsonl) ? readRows(readFileSync(jsonl, 'utf8')) : [];
    const batch = batchArg === 0 ? autoBatch(rows.length) : batchArg;
    const batches = rows.length > 0 ? writeBatches(outDir, jsonl, batch) : [];
    // --impeccable: a route with no scan, or a failed one, is counted, so "0 flagged" is never read off routes it did not see.
    const impNot = impeccable ? rows.filter((r) => !failed(r) && r.impeccable?.scanned !== true).length : undefined;
    const summary = { ...before, routes: rows.length, shot: rows.filter((r) => !failed(r) && (r.shots?.length ?? 0) > 0).length, errors: rows.filter(failed).length, ...(impNot === undefined ? {} : { impeccableNotScanned: impNot }), batch, batches: batches.length, ...extra };
    writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
    return summary;
}

if (cmd === 'config') {
    console.log(JSON.stringify({ ...cfg, savedState, savedStateExists: existsSync(savedState) }, null, 2));
    process.exit(0);
}
if (cmd === 'batches') {
    if (outArg === undefined || outArg === '' || !existsSync(join(resolve(outArg), 'walk.jsonl'))) {
        console.error('walk: batches needs a folder holding walk.jsonl.');
        process.exit(2);
    }
    const s = finish(resolve(outArg), { rebuilt: true });
    console.log(`walk: ${s.routes} routes, ${s.batches} judge batches of ${s.batch} (summary.json).`);
    process.exit(0);
}
if (ORIGIN === '') {
    console.error('walk: no app origin. Pass --origin, set "origin" in .claude/walk.json, or write "- App origin: <url>" in FLEET.md.');
    process.exit(2);
}
if (!allowRemote && !isLocalOrigin(ORIGIN)) {
    console.error(`walk: ${ORIGIN} is not a local dev host. A walk signs in and clicks; pass --allow-remote only for a test environment the person named.`);
    process.exit(2);
}
if (cmd !== 'run' && cmd !== 'login') {
    console.error(USAGE);
    process.exit(2);
}
const badRoute = only.find((r) => !r.startsWith('/') || r.startsWith('//'));
if (badRoute !== undefined) {
    console.error(`walk: a route starts with one "/" and stays on the app (${badRoute}).`);
    process.exit(2);
}

const ev = <A, R>(page: PwPage, fn: (arg: A) => R, arg?: A): Promise<Awaited<R>> => page.evaluate(fn, arg);

function freePort(): Promise<number> {
    return new Promise((done, fail) => {
        const srv = createServer().listen(0, '127.0.0.1', () => {
            const a = srv.address();
            srv.close(() => { done(typeof a === 'object' && a !== null ? a.port : 0); });
        }).on('error', fail);
    });
}
// impeccable picks the page by a text in its URL or title: a mark in the title names this window alone among the
// workers' pages. One scan per window, no queue: a queue's wait would count against the route's time limit. A page
// whose title changed by itself before the scan ended (a router) is reported as not scanned.
async function scanHere(page: PwPage): Promise<Scan> {
    const mark = `walk-imp-${Math.random().toString(36).slice(2, 10)}`;
    let title = '';
    try {
        title = await ev(page, (m: string) => { const t = document.title; document.title = `${m} ${t}`; return t; }, mark);
        // 30 s: attaching to an open page took 1-6 s on 2026-11-30, and the route's 75 s include its load and shots.
        const s = await impeccableScan({ cdp: String(CDP_PORT), target: mark }, 30_000);
        const kept = await ev(page, (m: string) => document.title.startsWith(m), mark).catch(() => false);
        return kept ? s : { scanned: false, why: 'the page changed its title or navigated during the scan', ms: s.ms, flagged: [], advice: {} };
    } catch (e) {
        return { scanned: false, why: `walk could not mark the page: ${String(e).slice(0, 120)}`, ms: 0, flagged: [], advice: {} };
    } finally {
        await ev(page, ({ m, t }: { m: string; t: string }) => { if (document.title.startsWith(m)) document.title = t; }, { m: mark, t: title }).catch(() => undefined);
    }
}
// The page box: the first selector of the config list that matches, so "main, #app, body" never picks body first.
const pickPage = (list: string): string => {
    for (const s of list.split(/,(?![^(]*\))/u)) {
        try {
            if (document.querySelector(s.trim()) !== null) return s.trim();
        } catch {
            /* an invalid selector in the config is skipped */
        }
    }
    return 'body';
};
const landedOf = (page: PwPage): Promise<string> => ev(page, () => location.pathname + location.search + (location.hash.startsWith('#/') ? location.hash : ''));
const onSignInScreen = (page: PwPage): Promise<boolean> =>
    ev(
        page,
        ({ sel, base }: { sel: string; base: string }) => {
            if (sel !== '') return document.querySelector(sel) !== null;
            const pw = [...document.querySelectorAll('input[type="password"]')].some((i) => i.getBoundingClientRect().width > 0);
            const path = (location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname).slice(location.hash.startsWith('#/') ? 0 : base.length);
            return pw || /(^|\/)(log[-_]?in|sign[-_]?in)(\/|$)|^\/auth(\/|$)/iu.test(path);
        },
        { sel: cfg.signIn.screen, base: BASE },
    ).catch(() => false);
const signedInOnce = async (page: PwPage): Promise<boolean> => {
    if (page.isClosed()) return false;
    if (cfg.signIn.check !== '') return Boolean(await page.evaluate(`(async () => { try { return !!(${cfg.signIn.check}); } catch { return false; } })()`).catch(() => false));
    return page.url().startsWith(HOST) && (await ev(page, () => document.readyState !== 'loading').catch(() => false)) && !(await onSignInScreen(page));
};
// A sign-in form can paint a moment after the first check: two calm reads 1.5 s apart, not one. A page up for 1.5 s
// already had that moment (every route after the first), so its one read is enough.
const signedIn = async (page: PwPage): Promise<boolean> => {
    if (!(await signedInOnce(page))) return false;
    const age = await ev(page, () => performance.now()).catch(() => 0);
    if (age >= 1500) return true;
    await page.waitForTimeout(1500 - age);
    return signedInOnce(page);
};

// Requests each window has open, and when its network last started or ended one; kept on the Node side, so every
// request counts (scripts, images, API), not only the ones a page script makes.
interface Net {
    open: Map<PwRequest, number>;
    last: number;
}
const nets = new WeakMap<PwPage, Net>();
function watchNet(page: PwPage): void {
    const n: Net = { open: new Map(), last: Date.now() };
    nets.set(page, n);
    page.on('request', (r) => {
        n.open.set(r, Date.now());
        n.last = Date.now();
    });
    const end = (r: PwRequest): void => {
        n.open.delete(r);
        n.last = Date.now();
    };
    page.on('requestfinished', end);
    page.on('requestfailed', end);
}
// A request open longer than this is a live channel (long poll, event stream), not a load: it holds no wait.
const LIVE_MS = 4000;
const netQuietFor = (page: PwPage): number => {
    const n = nets.get(page);
    if (n === undefined) return Infinity;
    const now = Date.now();
    for (const t of n.open.values()) if (now - t < LIVE_MS) return 0;
    return now - n.last;
};

interface Still {
    now: number;
    last: number;
    anim: boolean;
}
/** The page clock, when its DOM last changed, and whether a short animation (a fade, a slide, not a spinner) still runs. */
const stillOf = (page: PwPage): Promise<Still> =>
    ev(page, (): Still => {
        const now = performance.now();
        const anim = document.getAnimations().some((a) => {
            const end = a.effect?.getComputedTiming().endTime;
            const at = a.currentTime;
            return a.playState === 'running' && typeof end === 'number' && typeof at === 'number' && end - at > 0 && end - at < 2000;
        });
        return { now, last: window.walkLastMutation ?? 0, anim };
    }).catch((): Still => ({ now: 0, last: 0, anim: true }));

/**
 * Waits until the page has had no DOM change, no request and no short animation for `quietMs` since the wait began,
 * or `capMs` passed: the fixed pause each call replaces is its cap, so a wait never runs longer than it did.
 */
async function settle(page: PwPage, quietMs: number, capMs: number): Promise<void> {
    const t0 = Date.now();
    let from = -1;
    for (;;) {
        const s = await stillOf(page);
        // A new document restarts the page clock: the quiet time counts from there.
        if (from < 0 || s.now < from) from = s.now;
        if (Date.now() - t0 >= capMs) return;
        if (!s.anim && s.now - Math.max(s.last, from) >= quietMs && netQuietFor(page) >= quietMs) return;
        await page.waitForTimeout(Math.min(50, capMs - (Date.now() - t0)));
    }
}

async function launch(headed: boolean): Promise<PwBrowser> {
    const pw = findPlaywright(project);
    if (pw === null) {
        console.error(`walk: Playwright not found in ${project} or one folder down. Install it outside the project: npm i --prefix "${join(CONFIG_HOME, 'walk-deps')}" playwright`);
        process.exit(1);
    }
    let exe = chosenChromium();
    try {
        if (exe === '' && !existsSync(pw.chromium.executablePath())) exe = installedChromium();
    } catch {
        exe = installedChromium();
    }
    return pw.chromium.launch(await launchOptions(exe, !headed, CDP_PORT ? [`--remote-debugging-port=${CDP_PORT}`] : []));
}
// Service workers are blocked: a request a worker makes is invisible to the click guard.
const context = (browser: PwBrowser, extra: PwContextOptions = {}): Promise<PwContext> => browser.newContext({ viewport: WIDE, ignoreHTTPSErrors: true, serviceWorkers: 'block', ...extra });

try {
    await fetch(ORIGIN, { signal: AbortSignal.timeout(15000) });
} catch (e) {
    if (!isCertFault(e)) {
        console.error(`walk: nothing answers on ${ORIGIN}. Start the project's dev server (or ask whoever owns it); never a second copy on another port.`);
        process.exit(1);
    }
}

if (cmd === 'login') {
    const browser = await launch(true);
    const page = await (await context(browser)).newPage();
    const visit = cfg.signIn.visit[0];
    await page.goto(ORIGIN + (visit === undefined || visit === '' ? '/' : visit), { waitUntil: 'domcontentloaded' });
    console.log('walk: sign in in the window that opened; it closes by itself once signed in (10 min limit).');
    const startUrl = page.url();
    // Saved only after the sign-in screen was seen and then left, so a slow first paint is never saved as a session.
    let sawSignIn = cfg.signIn.check !== '' && !(await signedInOnce(page));
    for (let i = 0; i < 300 && !page.isClosed(); i++) {
        await page.waitForTimeout(2000);
        // A passwordless or SSO sign-in shows no password field: leaving the host or the start URL counts as seeing it.
        if (!sawSignIn) sawSignIn = (await onSignInScreen(page)) || !page.url().startsWith(HOST) || page.url() !== startUrl;
        else if (await signedIn(page)) {
            mkdirSync(dirname(savedState), { recursive: true });
            const tmp = `${savedState}.${process.pid}.tmp`;
            await page.context().storageState({ path: tmp, indexedDB: true });
            if (existsSync(savedState)) copyFileSync(savedState, `${savedState}.bak`);
            renameSync(tmp, savedState);
            console.log(`walk: signed in; session saved to ${savedState}`);
            await browser.close();
            process.exit(0);
        }
    }
    console.error(sawSignIn ? 'walk: no sign-in within 10 minutes; nothing saved.' : 'walk: no sign-in screen appeared, so there is nothing to save; set signIn.screen or signIn.check in the config.');
    await browser.close();
    process.exit(1);
}

if (outArg === undefined || outArg === '') {
    console.error(USAGE);
    process.exit(2);
}
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });
// A folder with files in it is someone's evidence (an earlier run, a project, the Desktop): a run takes a new one.
if (readdirSync(outDir).length > 0) {
    console.error(`walk: ${outDir} is not empty. Give each run a new folder (diff.mts compares two).`);
    process.exit(2);
}
const STATE = join(outDir, 'login.json');
const JSONL = join(outDir, 'walk.jsonl');
writeFileSync(JSONL, '', { flag: 'wx' });
const started = Date.now();
// A wedged call has no timeout of its own: the walk stops loudly, with batches of what it finished.
setTimeout(() => {
    rmSync(STATE, { force: true });
    finish(outDir, { partial: true, wallMs: Date.now() - started });
    console.error(`walk: hit --max-minutes ${maxMinutes}; batches and summary.json hold the routes finished so far.`);
    process.exit(3);
}, maxMinutes * 60000).unref();

const UNSAFE = unsafeRegex(cfg.unsafe);
const FILE = /\.(pdf|zip|csv|xlsx?|docx?|png|jpe?g|gif|svg|mp4|webm|exe|dmg|apk)$/iu;
const extraSkip = cfg.routes.skip === '' ? null : runtimeRegex(cfg.routes.skip, 'i');
// Sign-in plumbing is no screen to judge, and a segment naming an action can act when opened, a router view on mount included.
const skipped = (path: string): boolean => FILE.test(path.split(/[?#]/u)[0] ?? '') || VIEW_SKIP.test(path) || ACTION_SEGMENT.test(path) || extraSkip?.test(path) === true;
const GUARD_ALLOW = cfg.guard.allow === '' ? null : runtimeRegex(cfg.guard.allow, 'i');
type CustomProbe = (o: ProbeOptions) => unknown;
const isCustomProbe = (fn: unknown): fn is CustomProbe => typeof fn === 'function';
const custom: Array<[string, CustomProbe]> = [];
for (const p of cfg.probes) {
    const m: unknown = await import(pathToFileURL(p).href);
    if (typeof m !== 'object' || m === null) continue;
    for (const name of Object.keys(m)) {
        const fn: unknown = Reflect.get(m, name);
        if (isCustomProbe(fn)) custom.push([name, fn]);
    }
}

/** One sign-in for every window: a session saved by `login`, else the config's visit URLs (a dev login), else none. */
async function signIn(browser: PwBrowser): Promise<PwPage> {
    const saved = existsSync(savedState);
    const page = await (await context(browser, saved ? { storageState: savedState } : {})).newPage();
    if (saved) {
        await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' });
        for (let i = 0; i < 10; i++) {
            if (await signedIn(page)) {
                await page.context().storageState({ path: STATE, indexedDB: true });
                return page;
            }
            await page.waitForTimeout(1000);
        }
        throw new Error(`walk: the saved session in ${savedState} no longer signs in; run "node walk.mts login" again.`);
    }
    for (const url of cfg.signIn.visit.length > 0 ? cfg.signIn.visit : ['/']) {
        await page.goto(ORIGIN + url, { waitUntil: 'domcontentloaded' });
        for (let i = 0; i < 15; i++) {
            if (await signedIn(page)) {
                await page.context().storageState({ path: STATE, indexedDB: true });
                return page;
            }
            await page.waitForTimeout(1500);
        }
    }
    throw new Error('walk: the app shows a sign-in screen. Run "node walk.mts login" once and sign in by hand, or set signIn.visit / signIn.check in the config.');
}

interface SitemapRead {
    index: boolean;
    locs: string[];
}

/** Same-origin sitemap paths, following one level of a sitemap index. */
async function sitemap(page: PwPage): Promise<string[]> {
    const read = (url: string): Promise<SitemapRead> =>
        ev(
            page,
            async (u: string): Promise<SitemapRead> => {
                const res = await fetch(u).catch(() => null);
                if (res?.ok !== true || !/xml/u.test(res.headers.get('content-type') ?? '')) return { index: false, locs: [] };
                const text = await res.text();
                return { index: /<sitemapindex/iu.test(text), locs: [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gu)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])) };
            },
            url,
        ).catch((): SitemapRead => ({ index: false, locs: [] }));
    const top = await read(ORIGIN + '/sitemap.xml');
    let locs = top.locs;
    if (top.index) locs = (await Promise.all(top.locs.slice(0, 10).map((u) => read(u)))).flatMap((r) => r.locs);
    const out: string[] = [];
    for (const u of locs) {
        try {
            const url = new URL(u);
            if (url.origin === HOST && (url.pathname + '/').startsWith(BASE + '/')) out.push(url.pathname.slice(BASE.length) + url.search || '/');
        } catch {
            /* a malformed loc is skipped */
        }
    }
    return out;
}

interface Harvest {
    source: string;
    fixed: string[];
    params: string[];
    crawl?: boolean;
}

/** Routes from the app's own router (Vue), else the sitemap, else a crawl of links from the start pages. */
async function harvest(page: PwPage): Promise<Harvest> {
    const src = cfg.routes.source;
    if (src === 'auto' || src === 'vue-router') {
        const r = await ev(page, (skip: { source: string; flags: string }): { fixed: string[]; params: string[] } | null => {
            const isApp = (a: unknown): a is VueApp => typeof a === 'object' && a !== null && 'config' in a;
            const appOf = (e: Element | null): VueApp | undefined => {
                const a: unknown = e === null ? undefined : Reflect.get(e, '__vue_app__');
                return isApp(a) ? a : undefined;
            };
            const truthy = (v: unknown): boolean => Boolean(v);
            const app = appOf(document.querySelector('#app')) ?? [...document.querySelectorAll('body > *')].map(appOf).find((a) => a !== undefined);
            const router = app?.config.globalProperties.$router;
            if (router === undefined || router === null) return null;
            const re = new RegExp(skip.source, skip.flags);
            const all = router.getRoutes().filter((x) => x.path.startsWith('/') && !truthy(x.redirect) && truthy(x.components) && !re.test(x.path));
            // A parent and its '' child share one path: walk it once.
            const paths = (keep: (x: VueRoute) => boolean): string[] => [...new Set(all.filter(keep).map((x) => x.path))];
            return { fixed: paths((x) => !x.path.includes(':')), params: paths((x) => x.path.includes(':')) };
        }, { source: VIEW_SKIP.source, flags: VIEW_SKIP.flags }).catch(() => null);
        if (r) return { source: 'vue-router', ...r };
        if (src === 'vue-router') throw new Error('walk: routes.source is vue-router but no Vue router was found on the page.');
    }
    if (src === 'auto' || src === 'sitemap') {
        const paths = await sitemap(page);
        if (paths.length > 0) return { source: 'sitemap', fixed: paths, params: [], crawl: true };
    }
    if (src === 'list') return { source: 'list', fixed: [], params: [] };
    return { source: 'crawl', fixed: cfg.routes.start, params: [], crawl: true };
}

/**
 * SPA push (Vue) or a plain load, then calm: no visible busy element in the page box and no route transition, and the
 * page still (no DOM change, request or short animation for 400 ms). A page that never stops changing (a clock, a live
 * feed) counts as calm after 1.8 s with nothing busy, the three 600 ms ticks this wait replaced.
 */
async function open(page: PwPage, route: string): Promise<{ landed: string; settled: boolean }> {
    if (nav === 'push')
        // A guard awaiting a dead API never resolves the push: the settle loop below decides, not the promise.
        await Promise.race([
            ev(
                page,
                (p: string): Promise<unknown> => {
                    const isApp = (a: unknown): a is VueApp => typeof a === 'object' && a !== null && 'config' in a;
                    const appOf = (e: Element | null): VueApp | undefined => {
                        const a: unknown = e === null ? undefined : Reflect.get(e, '__vue_app__');
                        return isApp(a) ? a : undefined;
                    };
                    const app = appOf(document.querySelector('#app')) ?? [...document.querySelectorAll('body > *')].map(appOf).find((a) => a !== undefined);
                    // The same errors the unguarded property reads gave when the app or its router was missing.
                    if (app === undefined) throw new TypeError("Cannot read properties of undefined (reading 'config')");
                    const router = app.config.globalProperties.$router;
                    if (router === undefined || router === null) throw new TypeError("Cannot read properties of undefined (reading 'push')");
                    return router.push(p).catch(() => {});
                },
                route,
            ),
            page.waitForTimeout(10000),
        ]);
    else await page.goto(ORIGIN + route, { waitUntil: 'domcontentloaded' });
    const deadline = Date.now() + 30000;
    let calmSince = 0;
    let settled = false;
    let from = -1;
    while (!settled && Date.now() < deadline) {
        await page.waitForTimeout(150);
        const busy = await ev(
            page,
            ({ list, busySel }: { list: string; busySel: string }) => {
                const pageBox = (): Element | null => {
                    for (const s of list.split(/,(?![^(]*\))/u)) {
                        try {
                            const found = document.querySelector(s.trim());
                            if (found !== null) return found;
                        } catch {
                            /* an invalid selector in the config is skipped */
                        }
                    }
                    return null;
                };
                const box = pageBox();
                const shown = (el: Element): boolean => {
                    const r = el.getBoundingClientRect();
                    const s = getComputedStyle(el);
                    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
                };
                let spinning = false;
                try {
                    // Busy inside the page box, or a loader covering half the window from anywhere (a splash or a portal).
                    const big = (el: Element): boolean => {
                        const r = el.getBoundingClientRect();
                        return r.width * r.height >= innerWidth * innerHeight * 0.5;
                    };
                    spinning = (box !== null && [...box.querySelectorAll(busySel)].some(shown)) || [...document.querySelectorAll(busySel)].some((el) => shown(el) && big(el));
                } catch {
                    /* an invalid busy selector counts as nothing busy */
                }
                // A route transition still leaving paints two pages in one shot.
                return box === null || document.querySelector('[class*="-leave-active"], [class*="-enter-active"]') !== null || spinning;
            },
            { list: cfg.pageSelector, busySel: cfg.busySelector },
        ).catch(() => true);
        const now = Date.now();
        calmSince = busy ? 0 : calmSince === 0 ? now : calmSince;
        const s = await stillOf(page);
        // A new document restarts the page clock: the quiet time counts from there.
        if (from < 0 || s.now < from) from = s.now;
        const still = !s.anim && s.now - Math.max(s.last, from) >= 400 && netQuietFor(page) >= 400;
        settled = calmSince !== 0 && (still || now - calmSince >= 1800);
    }
    return { landed: await landedOf(page), settled };
}

async function setTheme(page: PwPage, dark: boolean): Promise<void> {
    if (cfg.dark.media) await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await ev(
        page,
        ({ c, attr, d }: { c: string; attr: string; d: boolean }) => {
            // Only a class the walker added is taken off again: a dark-by-default app keeps its own.
            const html = document.documentElement;
            if (c !== '' && d && !html.classList.contains(c)) {
                html.classList.add(c);
                window.walkAddedDark = true;
            }
            if (c !== '' && !d && window.walkAddedDark === true) {
                html.classList.remove(c);
                window.walkAddedDark = false;
            }
            // "data-theme=dark": the attribute is set for dark and removed for light.
            if (attr !== '') {
                const [name = '', value = 'dark'] = attr.split('=');
                if (d) document.documentElement.setAttribute(name, value);
                else document.documentElement.removeAttribute(name);
            }
        },
        { c: cfg.dark.htmlClass, attr: cfg.dark.attr, d: dark },
    );
}

interface Pattern {
    path: string;
    re: RegExp;
    filled: boolean;
}

const queue: string[] = [];
const seen = new Set<string>();
const shapes = new Map<string, number>();
const known = new Map<string, string>();
let patterns: Pattern[] = [];
let crawling = false;
let nav = 'goto';
let firstRoute = true;
let aborted = '';
let fixedViews = new Set<string>();
const requeued = new Set<string>();

/** Queue a page once, within maxRoutes, and in a crawl one page per URL shape; `kept` = a router path or a listed route. */
function enqueue(path: string, kept = false): void {
    // A listed route keeps its query (`/?seed=1` and `/?seed=1&x` are two screens); a crawled one is one page per path.
    const key = routeKey(path) + ((kept || !crawling) && path.includes('?') ? (path.slice(path.indexOf('?')).split('#')[0] ?? '') : '');
    if (seen.has(key) || seen.size >= cfg.routes.maxRoutes || skipped(path)) return;
    if (crawling && !kept) {
        const shape = shapeOf(key);
        if ((shapes.get(shape) ?? 0) >= cfg.routes.perShape) return;
        shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
    }
    seen.add(key);
    queue.push(path.includes('#/') ? path : key);
}

// A param learned from /users/42 must not fill /orders/:id: values are keyed by the static segment before the param.
const paramKey = (path: string, name: string): string => {
    const segs = path.split('/');
    const i = segs.findIndex((s) => runtimeRegex(`^:${name}(\\(|\\?|$)`, '').test(s));
    return `${segs[i - 1] ?? ''}/${name}`;
};

/** The values a record path holds for the params of each pattern it fits. */
function learnParams(path: string): void {
    for (const p of patterns) {
        const m = p.re.exec(path);
        if (m === null) continue;
        for (const [k, v] of Object.entries(m.groups ?? {})) {
            if (v !== '' && !/^(new|create|add|edit)$/iu.test(v) && !known.has(paramKey(p.path, k))) known.set(paramKey(p.path, k), v);
        }
    }
}

/** Learn param values from any URL seen and queue each record route whose params are all known; in a crawl, queue new pages. */
function learn(urls: readonly string[]): void {
    for (const url of urls) {
        if (!url.startsWith('/')) continue;
        const path = routeKey(url);
        // `/orders/pending` is a screen of its own, not an id for `/orders/:id`.
        if (!fixedViews.has(path)) learnParams(path);
        if (crawling && only.length === 0) enqueue(url.includes('#/') ? url : path);
    }
    for (const p of patterns) {
        if (p.filled) continue;
        const path = p.path.replace(/:(\w+)(\(([^)]*)\))?\??/gu, (_: string, name: string, _g: string | undefined, rx: string | undefined) => known.get(paramKey(p.path, name)) ?? (rx !== undefined && rx !== '' && /^[\w|-]+$/u.test(rx) ? (rx.split('|')[0] ?? '') : '\0'));
        if (path.includes('\0') || seen.has(path) || only.length > 0 || (filter !== '' && !path.includes(filter))) continue;
        p.filled = true;
        enqueue(path, true);
    }
}

const links = (page: PwPage): Promise<string[]> =>
    ev(
        page,
        ({ origin, base }: { origin: string; base: string }) => {
            const out: string[] = [];
            for (const a of document.querySelectorAll('a[href]')) {
                // An <a> inside an SVG has an SVGAnimatedString href: read the attribute.
                let u: URL;
                try {
                    u = new URL(a.getAttribute('href') ?? '', location.href);
                } catch {
                    continue;
                }
                if (u.origin !== origin || !u.protocol.startsWith('http')) continue;
                const p = u.pathname.startsWith(base + '/') || u.pathname === base ? u.pathname.slice(base.length) || '/' : '';
                if (p) out.push(p + u.search + (u.hash.startsWith('#/') ? u.hash : ''));
            }
            return out;
        },
        { origin: HOST, base: BASE },
    ).catch((): string[] => []);

/**
 * Blocks every request that could write (anything but GET/HEAD/OPTIONS, unless guard.allow names it) while a click or
 * a row open is in flight: a label list can miss a "Create backup"; the network cannot. The guard is on the context, so a
 * tab the click opens is covered for the same window.
 */
async function guarded(page: PwPage, act: () => Promise<void>): Promise<string[]> {
    const blocked: string[] = [];
    const remove = await installGuard(page.context(), { allow: GUARD_ALLOW, onBlock: (line) => {
            blocked.push(line);
        },
    });
    try {
        await act();
    } finally {
        await remove();
    }
    return blocked;
}

/** On a list with rows, open the first record by a plain first cell to learn its id; never a row that can call, mail or toggle. */
async function openFirstRow(page: PwPage, pageSel: string): Promise<void> {
    const cell = await page.$(`:is(${pageSel}) :is(tbody tr, [role="row"]):not(:has(th)) :is(td, [role="cell"]):first-child`);
    if (!cell) return;
    const safe = await cell
        .evaluate((c) => {
            const row = c.closest('tr, [role="row"]') ?? c;
            const live = 'a[href^="tel"], a[href^="mailto"], a[href^="sms"], a[href^="callto"], button, input, select, label, [role="button"], [role="switch"], [role="checkbox"]';
            // A phone number has separators; a bare record id does not. Dates (2024-01-15, 01/15/2024) are not phones.
            const text = (row instanceof HTMLElement ? row.innerText : '').replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/gu, ' ');
            return c.querySelector(live) === null && row.querySelector('a[href^="tel"], a[href^="sms"], a[href^="callto"]') === null && !/(\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]\d{2,4}[\s.-]\d{2,4}/u.test(text);
        })
        .catch(() => false);
    if (!safe) return;
    const before = await landedOf(page);
    lastAction.set(page, `open the first row on ${routeKey(before, BASE)}`);
    // The full 1.5 s under the guard: a record page can write on a timer after it mounts, and this is the route's last act.
    await guarded(page, async () => {
        await cell.click({ timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(1500);
    });
    const after = await landedOf(page);
    if (new URL(page.url()).origin === HOST && routeKey(after, BASE) !== routeKey(before, BASE)) learn([routeKey(after, BASE)]);
}

/** A dev-server reload (another chat's edit) unmounts every window at once: wait for the app to come back signed in. */
async function ready(page: PwPage): Promise<boolean> {
    // A dev server restarting (another chat's edit) answers nothing for a while: that is waited out, up to 3 minutes.
    for (let i = 0; i < 36; i++) {
        if (await fetch(ORIGIN, { signal: AbortSignal.timeout(4000) }).then(() => true, (e: unknown) => isCertFault(e))) break;
        await new Promise<void>((r) => {
            setTimeout(r, 5000);
        });
    }
    for (let i = 0; i < 30; i++) {
        if (await signedIn(page)) return true;
        if (i === 10 || i === 20) await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
        await page.waitForTimeout(500);
    }
    return false;
}

const LAYERS = '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [class*="dropdown"], [class*="popover"], [class*="menu"]';

type Shot = (name: string, opts?: PwScreenshotOptions) => Promise<void>;

interface ClickTarget {
    kind: ClickKind;
    id: string;
    label: string;
}

/**
 * Opens what a person opens without committing anything: tabs, menus, Filters/Columns/Layouts panels, "Add/New" popups
 * outside table rows and forms. Each open layer is shot and probed, then closed with Escape; a layer that will not close
 * sends the window home. A label matching the unsafe list is never pressed, and the network guard blocks any write.
 * Returns false when the window had to leave the route.
 */
async function safeClicks(page: PwPage, row: WalkRow, shot: Shot, pageSel: string, origin: number): Promise<boolean> {
    // The caller keeps one write guard over this whole phase. Each close used to hold its own guard for 1.2 s; the
    // last one is topped up to that, so a write a close sets off late is stopped as before (earlier closes are
    // covered by the clicks after them).
    let lastClose = 0;
    const guardTail = (): Promise<void> => page.waitForTimeout(Math.max(0, 1200 - (Date.now() - lastClose)));
    const done: ClickRow[] = [];
    row.clicks = done;
    const scope = cfg.barSelector === '' ? pageSel : `${pageSel}, ${cfg.barSelector}`;
    const targets = await ev(
        page,
        ({ unsafe, flags, root }: { unsafe: string; flags: string; root: string }): ClickTarget[] => {
            for (const x of document.querySelectorAll('[data-walk-click]')) x.removeAttribute('data-walk-click');
            const caps: Record<ClickKind, number> = { tab: 6, menu: 4, panel: 3, popup: 3 };
            const re = new RegExp(unsafe, flags);
            const out: ClickTarget[] = [];
            const inner = (el: Element): string => (el instanceof HTMLElement ? el.innerText : '');
            // The first non-empty of these, as `a || b || c` read them.
            const firstOf = (...v: Array<string | null | undefined>): string => v.find((x) => x !== undefined && x !== null && x !== '') ?? '';
            for (const el of document.querySelectorAll(`:is(${root}) :is(button, [role="tab"], [role="button"])`)) {
                const r = el.getBoundingClientRect();
                if (r.width <= 4 || r.height <= 4 || r.top < 0 || r.bottom > innerHeight) continue;
                // `form` is set for a button inside a form or tied to one by its form attribute: such a button submits it.
                const formOwner = 'form' in el && Boolean(el.form);
                const disabled = 'disabled' in el && Boolean(el.disabled);
                if (el.closest('tbody, [role="row"], [aria-disabled="true"], form') !== null || formOwner || disabled || el.getAttribute('aria-selected') === 'true') continue;
                if (el instanceof HTMLAnchorElement && el.href !== '' && new URL(el.href, location.href).origin !== location.origin) continue;
                const named = [
                    inner(el),
                    el.textContent,
                    el.getAttribute('aria-label'),
                    el.getAttribute('title'),
                    ...(el.getAttribute('aria-labelledby') ?? '').split(/\s+/u).map((id) => (id === '' ? '' : document.getElementById(id)?.textContent)),
                ];
                if (named.some((t) => t !== undefined && t !== null && t !== '' && re.test(t))) continue;
                const raw = firstOf(inner(el), el.getAttribute('aria-label'), el.getAttribute('title')).trim().replace(/\s+/gu, ' ');
                // Icon-font ligatures ("add", "more_vert", "tune") lead the visible label: drop them before reading the words.
                const label = raw.replace(/^(?:[a-z]+(?:_[a-z]+)*\s+)+/u, '');
                const kind: ClickKind | '' =
                    el.getAttribute('role') === 'tab'
                        ? 'tab'
                        : /^(more_vert|more_horiz|⋮|…|\.\.\.)$/u.test(raw) || /^more/iu.test(el.getAttribute('aria-label') ?? '') || /^(true|menu|listbox)$/u.test(el.getAttribute('aria-haspopup') ?? '')
                          ? 'menu'
                          : /^(Filters?|Layouts?|Columns?)$/iu.test(label)
                            ? 'panel'
                            : /^(Add|New|\+)\b/u.test(label)
                              ? 'popup'
                              : '';
                if (kind === '' || caps[kind] === 0) continue;
                caps[kind]--;
                const id = kind + out.length;
                el.setAttribute('data-walk-click', id);
                out.push({ kind, id, label: label.slice(0, 40) || raw.slice(0, 40) });
            }
            return out;
        },
        { unsafe: UNSAFE.source, flags: UNSAFE.flags, root: scope },
    );
    // Side panels last: closing one reflows the page for a while, and the next click would read that as "opening moved it".
    const order: Record<ClickKind, number> = { menu: 0, popup: 1, tab: 2, panel: 3 };
    targets.sort((a, b) => order[a.kind] - order[b.kind]);
    for (const t of targets) {
        const el = await page.$(`[data-walk-click="${t.id}"]`);
        if (!el) continue;
        lastAction.set(page, `click "${t.label}" on ${row.route}`);
        const before = await landedOf(page);
        await ev(page, probeFloating, true);
        // Where the page's own elements sit before a menu or popup opens; opening one must not move them.
        const pinned = await ev(
            page,
            ({ clickId, root, layerSel }: { clickId: string; root: string; layerSel: string }) => {
                for (const x of document.querySelectorAll('[data-walk-pos]')) x.removeAttribute('data-walk-pos');
                const skip = document.querySelector(`[data-walk-click="${clickId}"]`);
                const els = [...document.querySelectorAll(`:is(${root}) *`)]
                    .filter((e) => skip?.contains(e) !== true && e.closest('col, colgroup') === null && e.children.length === 0 && e.getBoundingClientRect().width > 4 && e.getBoundingClientRect().height > 4)
                    .slice(0, 30);
                els.forEach((e, i) => {
                    e.setAttribute('data-walk-pos', String(i));
                });
                for (const x of document.querySelectorAll(layerSel)) x.setAttribute('data-walk-pre', '');
                window.walkMutations = 0;
                window.walkObserver?.disconnect();
                const obs = new MutationObserver((l) => {
                    window.walkMutations = (window.walkMutations ?? 0) + l.filter((m) => !(m.type === 'attributes' && String(m.attributeName).startsWith('data-walk'))).length;
                });
                window.walkObserver = obs;
                obs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
                window.walkResources = performance.getEntriesByType('resource').length;
                window.walkFocus = document.activeElement;
                window.walkHref = location.href;
                return { cw: document.documentElement.clientWidth, pos: els.map((e): [number, number] => [Math.round(e.getBoundingClientRect().x), Math.round(e.getBoundingClientRect().y)]) };
            },
            { clickId: t.id, root: scope, layerSel: LAYERS },
        );
        let opening: Opening | null = null;
        let dead = false;
        let left = '';
        let layerHits: FloatingHit[] = [];
        let dialog: DialogResult | null = null;
        let moved: MovedResult | undefined;
        let badgeBlink: BadgeBlink[] | undefined;
        let probes: ClickRow['probes'];
        // A tab or a side panel changes the page below it; what stands in its own row must not move (V07).
        const rowWatch = t.kind === 'tab' || t.kind === 'panel';
        if (rowWatch) await ev(page, watchRow, { clickId: t.id });
        const name = `click${done.length}`;
        const blocked = await guarded(page, async () => {
            await el.click({ timeout: 1500 }).catch(() => {});
            await page.waitForTimeout(80);
            // A layer that is up 80 ms after the click with nothing animating on it or its parents appeared abruptly.
            opening = await ev(
                page,
                ({ kind, layers }: { kind: ClickKind; layers: string }): Opening | null => {
                    const pre = [...document.querySelectorAll('[data-walk-pre]')];
                    const layer =
                        kind === 'menu' || kind === 'popup'
                            ? ([...document.querySelectorAll(layers)].find((x) => {
                                  const r = x.getBoundingClientRect();
                                  const s = getComputedStyle(x);
                                  return r.width > 40 && r.height > 20 && !x.hasAttribute('data-walk-pre') && s.visibility !== 'hidden' && /fixed|absolute/u.test(s.position);
                              }) ?? null)
                            : null;
                    pre.forEach((x) => {
                        x.removeAttribute('data-walk-pre');
                    });
                    if (layer === null) return null;
                    const chain = [layer, layer.parentElement, layer.parentElement?.parentElement].filter((x): x is HTMLElement => x !== null && x !== undefined);
                    return { layer: `${layer.tagName.toLowerCase()}.${(layer.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}`, animated: chain.some((x) => x.getAnimations().length > 0) };
                },
                { kind: t.kind, layers: LAYERS },
            ).catch((): Opening | null => null);
            // Anything the click did (a node changed, a load, focus or address moved) is waited out until the page is
            // still; a click that did nothing waits the whole 820 ms before it is called dead.
            const changed = (id: string): boolean => {
                const clicked = document.querySelector(`[data-walk-click="${id}"]`);
                const focus = document.activeElement === window.walkFocus || document.activeElement === clicked;
                return !(window.walkMutations === 0 && performance.getEntriesByType('resource').length === window.walkResources && location.href === window.walkHref && focus);
            };
            const t1 = Date.now();
            let moved1 = false;
            while (!moved1 && Date.now() - t1 < 820) {
                await page.waitForTimeout(50);
                moved1 = await ev(page, changed, t.id).catch(() => true);
            }
            if (moved1) await settle(page, 250, Math.max(0, 820 - (Date.now() - t1)));
            // A click that changed no node, loaded nothing, moved no focus and opened nothing is a dead control.
            dead = await ev(
                page,
                (id: string) => {
                    window.walkObserver?.disconnect();
                    const clicked = document.querySelector(`[data-walk-click="${id}"]`);
                    const focus = document.activeElement === window.walkFocus || document.activeElement === clicked;
                    return window.walkMutations === 0 && performance.getEntriesByType('resource').length === window.walkResources && location.href === window.walkHref && focus;
                },
                t.id,
            ).catch(() => false);
            if (new URL(page.url()).origin !== HOST) {
                left = new URL(page.url()).origin;
                return;
            }
            // The shot and probes run under the guard too: with the wait cut short, a write the click set off a moment
            // later still lands on this click's list instead of reaching the server.
            if ((await ev(page, () => performance.timeOrigin).catch(() => 0)) !== origin) throw new Error('walk: the page reloaded mid-route');
            await shot(name);
            layerHits = await ev(page, probeFloating, false);
            dialog = await ev(page, probeDialog);
            moved =
                t.kind === 'menu' || t.kind === 'popup'
                    ? await ev(
                          page,
                          (p: { cw: number; pos: Array<[number, number]> }): MovedResult => {
                              const out: MovedResult['moved'] = [];
                              for (const e of document.querySelectorAll('[data-walk-pos]')) {
                                  const was = p.pos[Number(e.getAttribute('data-walk-pos'))];
                                  const r = e.getBoundingClientRect();
                                  if (was !== undefined && (Math.abs(r.x - was[0]) > 2 || Math.abs(r.y - was[1]) > 2) && out.length < 5)
                                      out.push({ el: `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}`, dx: Math.round(r.x - was[0]), dy: Math.round(r.y - was[1]) });
                                  e.removeAttribute('data-walk-pos');
                              }
                              return { moved: out, widthChange: document.documentElement.clientWidth - p.cw };
                          },
                          pinned,
                      )
                    : undefined;
            if (rowWatch) {
                const w = await ev(page, readRow).catch(() => null);
                if (w !== null) {
                    // A tab's row may not change height (an action button that comes and goes); a panel may grow below it.
                    const rowMove = t.kind === 'tab' && Math.abs(w.rowChange) > 1 ? [{ el: `row ${w.row}`, dx: 0, dy: w.rowChange }] : [];
                    // A panel docked beside the content narrows the row: its items sliding sideways is that reflow, not a jump.
                    const own = t.kind === 'panel' && Math.abs(w.rowWidthChange) > 2 ? w.moved.filter((m) => Math.abs(m.dy) > 2) : w.moved;
                    moved = { moved: [...rowMove, ...own].slice(0, 5), widthChange: (await ev(page, () => document.documentElement.clientWidth)) - pinned.cw };
                    badgeBlink = w.blinks.length > 0 ? w.blinks : undefined;
                }
            }
            probes = dialog !== null || layerHits.length > 0 ? await ev(page, probePage, probeOpts(pageSel)) : undefined;
        });
        if (left !== '') {
            done.push({ name: null, ...t, error: `left the app for ${left}` });
            await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
            return false;
        }
        done.push({ name, ...t, layers: layerHits, dialog, opening, moved, badgeBlink, dead, blocked: blocked.length > 0 ? blocked.slice(0, 5) : undefined, probes });
        // A side panel is a toggle and its open state outlives the route: press it again rather than trust Escape.
        // Closing can write too (a save-on-close draft): the guard stays on through the re-click, Escape and a settle.
        lastClose = Date.now();
        const closing = await guarded(page, async () => {
            if (t.kind === 'panel') await el.click({ timeout: 1500 }).catch(() => {});
            for (let i = 0; i < 2; i++) {
                await page.keyboard.press('Escape');
                await settle(page, 150, 250);
            }
            await settle(page, 250, 700);
        });
        const last = done.at(-1);
        if (closing.length > 0 && last !== undefined) last.blocked = [...(last.blocked ?? []), ...closing].slice(0, 8);
        if (await ev(page, () => document.querySelector('[role="dialog"], [aria-modal="true"]') !== null)) {
            await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' });
            return false;
        }
        if (routeKey(await landedOf(page)) !== routeKey(before)) {
            await guardTail();
            return false;
        }
    }
    await guardTail();
    return true;
}

type Look = Record<string, string | number>;

/** Cards or tiles that lift, grow, gain a shadow or blur on hover. */
async function tileHover(page: PwPage, pageSel: string): Promise<TileMove[]> {
    const look = (id: string): Promise<Look | null> =>
        ev(
            page,
            (tileId: string): Look | null => {
                const el = document.querySelector(`[data-walk-tile="${tileId}"]`);
                if (el === null) return null;
                const s = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return { transform: s.transform, shadow: s.boxShadow, filter: s.filter, w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.y) };
            },
            id,
        );
    const tiles = await ev(
        page,
        ({ root, tileSel }: { root: string; tileSel: string }) => {
            for (const x of document.querySelectorAll('[data-walk-tile]')) x.removeAttribute('data-walk-tile');
            return [...document.querySelectorAll(`:is(${root}) :is(${tileSel})`)]
                .filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width >= 120 && r.height >= 60 && r.width <= 720 && r.height <= 520 && r.top >= 0 && r.bottom <= innerHeight && !el.parentElement?.closest(tileSel);
                })
                .slice(0, 5)
                .map((el, i) => {
                    el.setAttribute('data-walk-tile', String(i));
                    return { id: String(i), label: `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(/\s+/u)[0] ?? ''}` };
                });
        },
        { root: pageSel, tileSel: cfg.tileSelector },
    );
    const moved: TileMove[] = [];
    for (const t of tiles) {
        const before = await look(t.id);
        const el = await page.$(`[data-walk-tile="${t.id}"]`);
        if (before === null || !el) continue;
        await el.hover({ timeout: 1000 }).catch(() => {});
        // The hover look is read once its transitions end (two frames start them), within the 350 ms the fixed pause gave.
        await ev(
            page,
            async (tileId: string): Promise<void> => {
                await new Promise<void>((r) => {
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => {
                            r();
                        });
                    });
                });
                const tile = document.querySelector(`[data-walk-tile="${tileId}"]`);
                if (tile === null) return;
                const finite = tile.getAnimations({ subtree: true }).filter((a) => {
                    const end = a.effect?.getComputedTiming().endTime;
                    return typeof end === 'number' && Number.isFinite(end);
                });
                await Promise.race([
                    Promise.allSettled(finite.map((a) => a.finished)),
                    new Promise<void>((r) => {
                        setTimeout(r, 300);
                    }),
                ]);
            },
            t.id,
        ).catch(() => {});
        const after = await look(t.id);
        await page.mouse.move(1, 1);
        if (after === null) continue;
        const differs = (k: string): boolean => {
            const b = before[k];
            const a = after[k];
            return typeof b === 'number' && typeof a === 'number' ? Math.abs(b - a) > 1 : b !== a;
        };
        const diff = Object.keys(before).filter(differs);
        if (diff.length > 0) {
            const pickOf = (from: Look): Look => {
                const out: Look = {};
                for (const k of diff) {
                    const v = from[k];
                    if (v !== undefined) out[k] = v;
                }
                return out;
            };
            moved.push({ tile: t.label, changed: diff, before: pickOf(before), after: pickOf(after) });
        }
    }
    return moved;
}

/** Waits two frames (they start a hover's transitions) and then for the finite animations under `selector`, at most 300 ms. */
const hoverDone = (page: PwPage, selector: string): Promise<void> =>
    ev(
        page,
        async (sel: string): Promise<void> => {
            await new Promise<void>((r) => {
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        r();
                    });
                });
            });
            const el = document.querySelector(sel);
            if (el === null) return;
            const finite = el.getAnimations({ subtree: true }).filter((a) => {
                const end = a.effect?.getComputedTiming().endTime;
                return typeof end === 'number' && Number.isFinite(end);
            });
            await Promise.race([
                Promise.allSettled(finite.map((a) => a.finished)),
                new Promise<void>((r) => {
                    setTimeout(r, 300);
                }),
            ]);
        },
        selector,
    ).catch(() => {});

/** Controls that move or grow while hovered (V58): each control in view, up to 20, its box and its parts' boxes before and after. */
async function controlHover(page: PwPage, pageSel: string): Promise<HoverMove[]> {
    const n = await ev(page, markHoverTargets, { root: pageSel, max: 20 }).catch(() => 0);
    const out: HoverMove[] = [];
    for (let i = 0; i < n && out.length < 8; i++) {
        const sel = `[data-walk-hov="${i}"]`;
        // Scrolled into view first: the hover's own scroll (a wide table, a control below the fold) is not a hover move.
        await ev(page, (s: string) => document.querySelector(s)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }), sel).catch(() => {});
        await page.waitForTimeout(60);
        const before = await ev(page, lookHover, String(i)).catch(() => []);
        const own = before[0];
        if (own === undefined || own.x + own.w / 2 < 0 || own.y + own.h / 2 < 0 || own.x + own.w / 2 > WIDE.width || own.y + own.h / 2 > WIDE.height) continue;
        // The mouse, not a handle hover: Playwright scrolls a handle it thinks is hidden (a wide table under a sticky column),
        // and that scroll moved boxes by hundreds of px.
        await page.mouse.move(own.x + own.w / 2, own.y + own.h / 2);
        await hoverDone(page, sel);
        const after = await ev(page, lookHover, String(i)).catch(() => []);
        // Over half a pixel: a scale of 1.05 on a 16 px icon is 0.8 px, and a hover alone never moves a box by layout rounding.
        const part = before.findIndex((b, k) => {
            const a = after[k];
            return a !== undefined && a.part === b.part && [a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h].some((d) => Math.abs(d) > 0.5);
        });
        const b = before[part];
        const a = after[part];
        if (b !== undefined && a !== undefined) {
            const r1 = (v: number): number => Math.round(v * 10) / 10;
            out.push({ el: before[0]?.part ?? '', part: part === 0 ? 'itself' : b.part, dx: r1(a.x - b.x), dy: r1(a.y - b.y), dw: r1(a.w - b.w), dh: r1(a.h - b.h) });
        }
    }
    await page.mouse.move(1, 1);
    return out;
}

/**
 * Charts whose tooltip stops after a resize (the person opened the sidebar): hover the chart's centre, a positioned
 * layer with text must come up; narrow the window by 240 px and back; hover again, it must come up again. A chart
 * with no tooltip before the resize is not this check's.
 */
async function chartAfterResize(page: PwPage, pageSel: string): Promise<ChartTip[]> {
    const charts = await ev(page, markCharts, pageSel).catch((): string[] => []);
    const out: ChartTip[] = [];
    const tipAt = async (i: number): Promise<string[]> => {
        await page.mouse.move(1, 1);
        await page.waitForTimeout(150);
        await ev(page, (n: number) => document.querySelector(`[data-walk-chart="${n}"]`)?.scrollIntoView({ block: 'center', behavior: 'instant' }), i);
        await page.waitForTimeout(150);
        await ev(page, markLayers);
        const box = await (await page.$(`[data-walk-chart="${i}"]`))?.boundingBox();
        if (box == null) return [];
        await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2, { steps: 2 });
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
        await page.waitForTimeout(400);
        return ev(page, newLayers).catch((): string[] => []);
    };
    for (const [i, chart] of charts.entries()) {
        const tip = (await tipAt(i))[0];
        if (tip === undefined) continue;
        await page.mouse.move(1, 1);
        await page.setViewportSize({ width: WIDE.width - 240, height: WIDE.height });
        await page.waitForTimeout(700);
        await page.setViewportSize(WIDE);
        await page.waitForTimeout(900);
        if ((await tipAt(i)).length === 0) out.push({ chart, tip, after: false });
    }
    await page.mouse.move(1, 1);
    return out;
}

/**
 * After a hover: back once a new floating layer is up and still, else after `capMs`. The probe runs only when a node
 * changed: a tooltip behind a show delay changes none until it mounts, and a CSS-only one waits out the cap as before.
 */
async function layerOrCap(page: PwPage, capMs: number): Promise<void> {
    const t0 = Date.now();
    let lastChange = -1;
    while (Date.now() - t0 < capMs) {
        await page.waitForTimeout(Math.min(50, capMs - (Date.now() - t0)));
        const s = await stillOf(page);
        if (s.last === lastChange) continue;
        lastChange = s.last;
        if ((await ev(page, probeFloating, false).catch((): FloatingHit[] => [])).length > 0) {
            await settle(page, 100, Math.max(0, capMs - (Date.now() - t0)));
            return;
        }
    }
}

/** Hovers each host in turn and, for the first eight that open a floating layer, shoots it and records what the probe saw. */
async function hoverEach(page: PwPage, shot: Shot, targets: readonly PwHandle[], hovers: HoverRow[]): Promise<void> {
    for (const el of targets) {
        await el.hover({ timeout: 1000 }).catch(() => {});
        await layerOrCap(page, cfg.hover.delayMs);
        const floating = await ev(page, probeFloating, false);
        const f = floating[0];
        if (f !== undefined) {
            const name = `hover${hovers.length}`;
            const x = Math.max(0, f.box.x - 40);
            const y = Math.max(0, f.box.y - 40);
            const clip = { x, y, width: Math.min(WIDE.width - x, f.box.w + 80), height: Math.min(WIDE.height - y, f.box.h + 80) };
            if (clip.width > 4 && clip.height > 4) await shot(name, { clip });
            const trigger = await el
                .evaluate((t) => [t.innerText, t.getAttribute('aria-label'), t.getAttribute('class')].find((v) => v !== undefined && v !== null && v !== '') ?? '')
                .then((s) => s.trim().slice(0, 60))
                .catch(() => '');
            hovers.push({ name, trigger, ...f });
            await ev(page, probeFloating, true);
        }
        if (hovers.length >= 8) break;
    }
}

/** Cold-loads the route under the film recorder: three shots on the way (0.7, 1.6, 3.5 s), then waits for skeletons to stop changing. */
async function filmRoute(page: PwPage, route: string, shot: Shot): Promise<FilmResult | { error: string }> {
    // From a blank document: a cold goto keeps the previous page painted until the new one paints.
    await page.goto('about:blank');
    await page.goto(ORIGIN + route, { waitUntil: 'commit' });
    const start = Date.now();
    for (const at of [700, 1600, 3500]) {
        await page.waitForTimeout(Math.max(0, at - (Date.now() - start)));
        await shot(`film-${String(at).padStart(4, '0')}`).catch(() => {});
    }
    let last = '';
    // Calm counts only once the page has drawn something (a skeleton or text): an app still booting draws neither,
    // and a film cut there records no skeleton at all.
    for (let calm = 0; calm < 8 && Date.now() - start < 25000; ) {
        await page.waitForTimeout(250);
        const now = await ev(page, () => {
            const f = window.walkFilmData;
            const drawn = (f?.frames ?? []).some((fr) => fr.sk.length > 0 || (fr.txt ?? 0) >= 20);
            return drawn ? (f?.frames.at(-1)?.sk ?? []).map((s) => s[0]).join(',') : '?';
        }).catch(() => '?');
        calm = now === last && now !== '?' ? calm + 1 : 0;
        last = now;
    }
    const data = await ev(page, (): Film | null => {
        const f = window.walkFilmData;
        if (f) f.ended = true;
        return f ?? null;
    }).catch((): Film | null => null);
    return data ? filmVerdict(data, WIDE, { loaderClass: cfg.loaderClass }) : { error: 'walk: the film recorder did not run' };
}

const probeOpts = (pageSel: string): ProbeOptions => ({ pageSelector: pageSel, iconClass: cfg.iconClass, kitClasses: cfg.kit.controlClasses });

async function runCustom(page: PwPage, pageSel: string): Promise<Plain | undefined> {
    if (custom.length === 0) return undefined;
    const out: Plain = {};
    for (const [name, fn] of custom) out[name] = await ev(page, fn, probeOpts(pageSel)).catch((e: unknown) => ({ error: messageOf(e).slice(0, 200) }));
    return out;
}

/**
 * One file stem per route, the same in every run so diff.mts pairs the right shots: a route whose stem could also come
 * from another (an underscore, a capital on a case-blind disk, anything replaced, over 120 characters) gets a hash of itself.
 */
function slugFor(route: string): string {
    const s = slugOf(route);
    return /^\/[a-z0-9/-]*$/u.test(route) && route.length <= 120 ? s : `${s}-${createHash('sha1').update(route).digest('hex').slice(0, 6)}`;
}

const lastAction = new WeakMap<PwPage, string>();

async function walkOne(page: PwPage, route: string, retry = true): Promise<WalkRow> {
    // The last action before a lost session is what ended it, so a failed wait does not overwrite it.
    if (!(await ready(page))) return { route, slug: slugOf(route), shots: [], error: 'walk: the app did not come back signed in', signedOut: true, ms: 0 };
    lastAction.set(page, `open ${route}`);
    const errors: string[] = [];
    const onConsole = (m: { type(): string; text(): string }): void => {
        if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300));
    };
    const onPageError = (e: Error): void => {
        errors.push('pageerror: ' + e.message.slice(0, 300));
    };
    const onResponse = (r: { status(): number; url(): string; request(): PwRequest }): void => {
        if (r.status() >= 400 && !/\/favicon\.ico(\?|$)/u.test(r.url())) errors.push(`http ${r.status()}: ${r.request().method()} ${r.url().slice(0, 200)}`);
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    page.on('response', onResponse);
    const slug = slugFor(route);
    const t0 = Date.now();
    const shots: string[] = [];
    const row: WalkRow = { route, slug, shots };
    const shot: Shot = async (name, opts = {}) => {
        const path = join(outDir, `${slug}.${name}.png`);
        await page.screenshot({ path, animations: 'disabled', ...opts });
        shots.push(path);
    };
    try {
        await page.setViewportSize(WIDE);
        await setTheme(page, false);
        if (film) row.film = await filmRoute(page, route, shot);
        const opened = await open(page, route);
        let landed = opened.landed;
        row.landed = landed;
        row.settled = opened.settled;
        const openMs = Date.now() - t0;
        row.openMs = openMs;
        const origin = await ev(page, () => performance.timeOrigin);
        const pageSel = await ev(page, pickPage, cfg.pageSelector);
        if (new URL(page.url()).origin !== HOST) {
            landed = `${page.url().slice(0, 120)} (another host)`;
            row.landed = landed;
        } else if (await onSignInScreen(page)) {
            landed = `${landed} (sign-in screen)`;
            row.landed = landed;
        }
        if (landed.endsWith(')') || landedElsewhere(route, landed, BASE)) {
            row.error = `walk: landed on ${landed} (redirect, no access, another host or a sign-in screen); no shots taken`;
            if (!landed.endsWith(')')) learn([routeKey(landed, BASE)]);
            if (landed.endsWith('(another host)')) await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
            row.ms = Date.now() - t0;
            return row;
        }
        await setTheme(page, false);
        await shot('light', { fullPage: cfg.fullPage });
        row.probes = await ev(page, probePage, probeOpts(pageSel));
        row.custom = await runCustom(page, pageSel);
        if (impeccable) row.impeccable = await scanHere(page);
        learn(await links(page));
        if (hover) {
            const hovers: HoverRow[] = [];
            row.hover = hovers;
            await ev(page, probeFloating, true);
            // The app chrome (sidebar, header) repeats on every route: hover it on the first route only.
            const chrome = firstRoute;
            firstRoute = false;
            const scope = chrome ? 'body' : pageSel;
            await ev(
                page,
                ({ s, sel, sym }: { s: string; sel: string; sym: string }) => {
                    for (const x of document.querySelectorAll('[data-walk-hint]')) x.removeAttribute('data-walk-hint');
                    for (const el of document.querySelectorAll(`:is(${s}) :is(${sel})`)) el.setAttribute('data-walk-hint', '');
                    if (sym !== '') for (const el of document.querySelectorAll(`:is(${s}) *`)) if (Object.getOwnPropertySymbols(el).some((k) => k.description === sym)) el.setAttribute('data-walk-hint', '');
                },
                { s: scope, sel: cfg.hover.hostSelector, sym: cfg.hover.symbol },
            );
            const targets: PwHandle[] = await page.$$(`:is(${scope}) [data-walk-hint]:visible`);
            row.hintHosts = targets.length;
            await hoverEach(page, shot, targets.slice(0, chrome ? 40 : 15), hovers);
            await page.mouse.move(1, 1);
            await settle(page, 100, 200);
            row.tileHover = await tileHover(page, pageSel);
            await ev(page, saveScroll);
            row.hoverMoves = await controlHover(page, pageSel);
            row.chartTooltip = await chartAfterResize(page, pageSel);
            await ev(page, restoreScroll);
            row.hoverMs = Date.now() - t0 - openMs;
        }
        if (!quick) {
            await setTheme(page, true);
            await settle(page, 150, 350);
            await shot('dark', { fullPage: cfg.fullPage });
            row.probesDark = await ev(page, probePage, probeOpts(pageSel));
            await setTheme(page, false);
            await page.setViewportSize(NARROW);
            // Some layouts re-measure on a poll, not on resize: half a second showed the wide layout in a narrow window.
            // A resize changes no node until that poll fires, so no stillness test can end this wait early.
            await page.waitForTimeout(1500);
            await shot('narrow', { fullPage: cfg.fullPage });
            row.probesNarrow = await ev(page, probePage, probeOpts(pageSel));
            await page.setViewportSize(WIDE);
            await settle(page, 200, 500);
        }
        // A dev-server reload mid-route leaves later shots of a fresh, light, still-loading page under this route's name.
        if ((await ev(page, () => performance.timeOrigin)) !== origin) throw new Error('walk: the page reloaded mid-route');
        let stayed = true;
        if (clicks) {
            const c0 = Date.now();
            // One guard over the whole phase as well: the per-click guards end once the page is still, and a write a
            // click sets off later lands here, on the last click's list.
            const late = await guarded(page, async () => {
                stayed = await safeClicks(page, row, shot, pageSel, origin);
            });
            const last = row.clicks?.at(-1);
            if (late.length > 0 && last !== undefined) last.blocked = [...new Set([...(last.blocked ?? []), ...late])].slice(0, 8);
            row.clickMs = Date.now() - c0;
        }
        if (stayed && patterns.some((p) => !p.filled)) await openFirstRow(page, pageSel);
    } catch (e) {
        row.error = messageOf(e).slice(0, 400);
    } finally {
        page.off('console', onConsole);
        page.off('pageerror', onPageError);
        page.off('response', onResponse);
    }
    row.motion = motionVerdict(
        await ev(page, () => {
            const m = window.walkMotionData ?? [];
            return m.splice(0, m.length);
        }).catch(() => []),
    );
    row.errors = [...new Set(errors)].slice(0, 20);
    row.ms = Date.now() - t0;
    if (retry && /context was destroyed|__vue_app__|navigation|reloaded mid-route/iu.test(row.error ?? '') && !page.isClosed()) {
        // The first attempt's pictures are of a page that reloaded: they go, so the folder holds only what a row lists.
        for (const s of shots) rmSync(s, { force: true });
        return walkOne(page, route, false);
    }
    return row;
}

/** A promise that gives up waiting after `ms`: the result, or undefined once the time is up. */
const within = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> =>
    Promise.race([
        p,
        new Promise<undefined>((r) => {
            setTimeout(r, ms);
        }),
    ]);

/** Opens a route only to read its links (a crawl toward a --filter). */
async function openForLinks(page: PwPage, route: string): Promise<void> {
    await open(page, route);
    learn(await links(page));
}

/** After a window was rebuilt for a lost session: true when the route goes back in the queue to be walked once more. */
async function requeueAfterLostSession(page: PwPage, route: string, what: string): Promise<boolean> {
    if (!(await ready(page))) {
        aborted = `the session ended (last action: ${what}); sign in again and re-walk the rest`;
        return false;
    }
    // Signed in again after a rebuild: the route was lost to the wait, not to the app; walk it once more.
    if (requeued.has(route)) return false;
    requeued.add(route);
    queue.push(route);
    return true;
}

const browser = await launch(false);
let source = '';
try {
    const first = await signIn(browser);
    const h = await harvest(first);
    await first.context().close();
    source = h.source;
    nav = cfg.nav === 'auto' ? (h.source === 'vue-router' ? 'push' : 'goto') : cfg.nav;
    crawling = h.crawl === true;
    if (h.source === 'vue-router') fixedViews = new Set(h.fixed.map((r) => routeKey(r)));
    const badListed = cfg.routes.list.find((r) => !r.startsWith('/') || r.startsWith('//'));
    if (badListed !== undefined && badListed !== '') throw new Error(`walk: routes.list entry "${badListed}" must start with one "/"`);
    if (only.length > 0)
        for (const r of only) {
            seen.add(routeKey(r));
            queue.push(r);
        }
    else {
        for (const r of h.fixed) if (filter === '' || crawling || r.includes(filter)) enqueue(r, h.source === 'vue-router');
        for (const r of cfg.routes.list) if (filter === '' || r.includes(filter)) enqueue(r, true);
    }
    patterns = h.params.map((path) => ({ path, re: runtimeRegex('^' + path.replace(/:(\w+)(\([^)]*\))?\??/gu, '(?<$1>[^/]+)') + '/?$', ''), filled: false }));
    console.log(`walk: ${queue.length} routes from ${h.source}${crawling ? ' (more as links are found)' : ''}, ${patterns.length} record patterns, ${workers} windows, nav ${nav}`);
    let done = 0;
    let active = 0;
    const cap = limit === 0 ? Infinity : limit;
    // A route that wedges (an evaluate that never returns) is cut off so its window can be rebuilt.
    const routeMs = (film ? 120 : 75) * 1000 + (clicks ? 45000 : 0) + (hover ? 30000 : 0);
    const newPage = async (): Promise<PwPage> => {
        const ctx = await context(browser, { storageState: STATE });
        await ctx.addInitScript(motionRecorder);
        await ctx.addInitScript(quietRecorder);
        if (film) await ctx.addInitScript(filmRecorder, { sk: cfg.skeletonSelector, page: (cfg.pageSelector.split(/,(?![^(]*\))/u)[0] ?? '').trim(), loader: cfg.loaderClass });
        const page = await ctx.newPage();
        watchNet(page);
        await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
        return page;
    };
    const worker = async (): Promise<void> => {
        let page = await newPage();
        // A busy worker may still queue routes it learns, so an empty queue is final only when every worker is idle.
        while (aborted === '' && done < cap && (queue.length > 0 || active > 0)) {
            const route = queue.shift();
            if (route === undefined) {
                await new Promise<void>((r) => {
                    setTimeout(r, 500);
                });
                continue;
            }
            const n = ++done;
            active++;
            try {
                // Crawling toward a --filter: pages that do not match are opened for their links only.
                if (crawling && filter !== '' && !route.includes(filter)) {
                    done--;
                    await within(openForLinks(page, route), 45000).catch(() => {});
                    continue;
                }
                let timer: ReturnType<typeof setTimeout> | undefined;
                const row = await Promise.race([
                    walkOne(page, route).catch((e: unknown): WalkRow => ({ route, slug: slugOf(route), shots: [], error: messageOf(e).slice(0, 400) })),
                    new Promise<WalkRow>((r) => {
                        timer = setTimeout(() => {
                            r({ route, slug: slugOf(route), shots: [], error: `walk: the route took over ${routeMs / 1000} s and was cut off`, wedged: true });
                        }, routeMs);
                    }),
                ]);
                clearTimeout(timer);
                // A crashed, closed or wedged window is rebuilt from the shared sign-in; a lost session ends the walk.
                const alive = !page.isClosed() && (await within(ev(page, () => 1).catch(() => 0), 5000)) === 1;
                if (row.wedged === true || !alive || row.signedOut === true) {
                    const what = lastAction.get(page) ?? route;
                    await within(page.context().close().catch(() => {}), 10000);
                    page = await newPage();
                    if (row.signedOut === true && (await requeueAfterLostSession(page, route, what))) {
                        done--;
                        row.skipRow = true;
                    }
                }
                if (row.skipRow !== true) {
                    appendFileSync(JSONL, JSON.stringify(row) + '\n');
                    console.log(`${String(n).padStart(3)} ${row.ms ?? 0}ms ${route}${failed(row) ? ' ERROR ' + row.error : ''}`);
                }
            } finally {
                active--;
            }
        }
        await page.context().close().catch(() => {});
    };
    const results = await Promise.allSettled(Array.from({ length: workers }, () => worker()));
    const workerErrors = results.flatMap((r) => {
        if (r.status !== 'rejected') return [];
        const message = get(r.reason, 'message');
        return [String(typeof message === 'string' && message !== '' ? message : r.reason).slice(0, 200)];
    });
    const unfilled = patterns.filter((p) => !p.filled).map((p) => p.path);
    const wallMs = Date.now() - started;
    const s = finish(outDir, { source, workers, wallMs, unfilled, ...(aborted === '' ? {} : { aborted }), ...(workerErrors.length > 0 ? { workerErrors } : {}) });
    console.log(`walk: ${s.routes} routes (${s.shot} shot, ${s.errors} with an error), ${Math.round(wallMs / 1000)} s; ${s.batches} judge batches; ${unfilled.length} record routes had no link to fill them${s.impeccableNotScanned === undefined ? '' : `; impeccable did not scan ${s.impeccableNotScanned} of the ${s.routes} routes`} (summary.json).`);
    if (aborted !== '') console.error(`walk: stopped early: ${aborted}.`);
    if (workerErrors.length > 0) console.error(`walk: ${workerErrors.length} window(s) failed: ${workerErrors[0]}`);
    process.exitCode = aborted !== '' || workerErrors.length > 0 || s.shot === 0 ? 1 : 0;
} finally {
    // The saved session (cookies, tokens) of the owner's app is read only while the windows open: no run keeps it (2026-12-01).
    rmSync(STATE, { force: true });
    await browser.close();
}
