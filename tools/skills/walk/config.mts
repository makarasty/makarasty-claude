// Project config for walk.mts: where the app runs, how to sign in, where routes come from and the few class names
// that differ per project. Looked up in order: --config <file>, <project>/.claude/walk.json,
// <config dir>/makarasty/walk/<project folder name>.json (a project the person may not edit). Every key is optional.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { Playwright } from './pw.mts';
import { isPlaywright } from './pw.mts';

const configDir = process.env['CLAUDE_CONFIG_DIR'];
export const CONFIG_HOME = join(configDir === undefined || configDir === '' ? join(homedir(), '.claude') : configDir, 'makarasty');

// Anything that dials, sends, writes, deletes, moves money or devices, or ends the session. Matched as a substring
// of the visible label, case-insensitive: a false "unsafe" only skips a click, a missed one can send something.
export const UNSAFE_WORDS = [
    'call', 'dial', 'text', 'sms', 'send', 'email', 'mail', 'delete', 'remove', 'archive', 'restore', 'submit', 'save',
    'apply', 'approve', 'deny', 'reject', 'sign', 'log out', 'logout', 'publish', 'post', 'start', 'resume', 'retry',
    'resend', 'pay', 'charge', 'refund', 'buy', 'purchase', 'checkout', 'ship', 'order', 'import', 'export', 'upload',
    'download', 'sync', 'run', 'merge', 'cancel', 'activate', 'enable', 'disable', 'revoke', 'reset', 'clear', 'confirm',
    'transfer', 'invite', 'share', 'reply', 'book', 'deploy', 'unsubscribe', 'subscribe', 'leave', 'close account', 'drop',
    'purge', 'cart', 'bag', 'wishlist', 'favorite', 'favourite', 'follow', 'friend', 'draft', 'backup', 'token', 'api key',
    'impersonate',
];

// Crawled and listed URLs are plain GETs a server may act on: a segment naming an action is never loaded.
export const ACTION_SEGMENT =
    /(^|[/_-])(log[-_]?out|log[-_]?off|sign[-_]?out|sign[-_]?off|exit|unsubscribe|delete|remove|destroy|cancel|pay|checkout|impersonate|export|download|disconnect|accept|confirm|revoke|activate|deactivate|archive|send|invite|approve|reject|reset|verify|callback|oauth)([/_.?#-]|$)/iu;
// Sign-in plumbing, not screens of the app (a router view or a crawled URL alike).
export const VIEW_SKIP = /(^|[/_-])(log[-_]?in|log[-_]?out|sign[-_]?in|sign[-_]?up|sign[-_]?out|register|reset|verify|auth|oauth|callback|404)([/_.?#-]|$)|:pathMatch/iu;

/** A pattern built at run time (walk.json, the app's routes): compiled without the `u` flag, as it always was, since `u` rejects escapes such patterns may hold. */
export const runtimeRegex = (source: string, flags: string): RegExp => new RegExp(source, flags);

export interface WalkConfig {
    origin: string;
    routes: { source: string; list: string[]; start: string[]; skip: string; maxRoutes: number; perShape: number };
    nav: string;
    signIn: { visit: string[]; state: string; check: string; screen: string };
    pageSelector: string;
    barSelector: string;
    busySelector: string;
    skeletonSelector: string;
    loaderClass: string;
    iconClass: string;
    dark: { media: boolean; htmlClass: string; attr: string };
    guard: { allow: string };
    viewports: { wide: [number, number]; narrow: [number, number] };
    hover: { hostSelector: string; symbol: string; delayMs: number };
    fullPage: boolean;
    tileSelector: string;
    unsafe: string[];
    kit: { controlClasses: string[] };
    probes: string[];
    file: string;
    project: string;
}

/** The config before a file or the command line changes anything. `file` and `project` are set by loadConfig. */
export const DEFAULTS: Omit<WalkConfig, 'file' | 'project'> = {
    origin: '',
    routes: { source: 'auto', list: [], start: ['/'], skip: '', maxRoutes: 400, perShape: 1 },
    nav: 'auto',
    signIn: { visit: [], state: '', check: '', screen: '' },
    pageSelector: 'main, [role="main"], #app, #root, body',
    barSelector: '',
    busySelector: '[class*="skeleton"], [aria-busy="true"], [class*="spinner"], [data-testid*="loader" i], [data-loader]',
    skeletonSelector: '[class*="skeleton"], [aria-busy="true"], [class*="spinner"], [class*="loader"]',
    loaderClass: 'loader|spinner',
    // A whole `icon` class token only: `\b` also matched BEM names (`chip--icon`, `icon-button`) and read a button's
    // own text as a glyph (LifeLines walk, 2026-12-07).
    iconClass: 'material-(symbols|icons)|(?:^|\\s)icon(?:\\s|$)',
    dark: { media: true, htmlClass: 'dark', attr: '' },
    guard: { allow: '' },
    viewports: { wide: [1440, 900], narrow: [1024, 768] },
    hover: { hostSelector: '[data-tooltip], [data-tip], [data-tippy-content], [aria-describedby]', symbol: '', delayMs: 550 },
    fullPage: false,
    tileSelector: '[class*="card"], [class*="tile"]',
    unsafe: [],
    kit: { controlClasses: [] },
    probes: [],
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

// Deep merge of plain objects; an array or a scalar in `over` replaces what `base` had.
const merge = (base: unknown, over: unknown): unknown => {
    if (!isPlain(over)) return over ?? base;
    const out: Plain = { ...(isPlain(base) ? base : {}) };
    for (const [k, v] of Object.entries(over)) {
        const was = isPlain(base) ? base[k] : undefined;
        out[k] = typeof was === 'object' && !Array.isArray(was) ? merge(was, v) : v;
    }
    return out;
};

const plain = (v: unknown): Plain => (isPlain(v) ? v : {});
const text = (v: unknown, dflt: string): string => (typeof v === 'string' ? v : dflt);
const flagOf = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);
const numOf = (v: unknown, dflt: number): number => (typeof v === 'number' ? v : dflt);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const list = (v: unknown, dflt: string[]): string[] => (isStrings(v) ? v : dflt);
const pair = (v: unknown, dflt: [number, number]): [number, number] => (Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : dflt);

/**
 * The merged JSON as a WalkConfig. A key the file does not set keeps its default; a key of the wrong type (a string where
 * a list belongs) is ignored the same way, and keys this code does not know stay in the object, so `config` prints them.
 */
function toConfig(m: unknown): Omit<WalkConfig, 'file' | 'project'> {
    const c = plain(m);
    const d = DEFAULTS;
    const routes = plain(c['routes']);
    const signIn = plain(c['signIn']);
    const dark = plain(c['dark']);
    const guard = plain(c['guard']);
    const viewports = plain(c['viewports']);
    const hover = plain(c['hover']);
    const kit = plain(c['kit']);
    return {
        ...c,
        origin: text(c['origin'], d.origin),
        routes: {
            ...routes,
            source: text(routes['source'], d.routes.source),
            list: list(routes['list'], d.routes.list),
            start: list(routes['start'], d.routes.start),
            skip: text(routes['skip'], d.routes.skip),
            maxRoutes: numOf(routes['maxRoutes'], d.routes.maxRoutes),
            perShape: numOf(routes['perShape'], d.routes.perShape),
        },
        nav: text(c['nav'], d.nav),
        signIn: {
            ...signIn,
            visit: list(signIn['visit'], d.signIn.visit),
            state: text(signIn['state'], d.signIn.state),
            check: text(signIn['check'], d.signIn.check),
            screen: text(signIn['screen'], d.signIn.screen),
        },
        pageSelector: text(c['pageSelector'], d.pageSelector),
        barSelector: text(c['barSelector'], d.barSelector),
        busySelector: text(c['busySelector'], d.busySelector),
        skeletonSelector: text(c['skeletonSelector'], d.skeletonSelector),
        loaderClass: text(c['loaderClass'], d.loaderClass),
        iconClass: text(c['iconClass'], d.iconClass),
        dark: { ...dark, media: flagOf(dark['media'], d.dark.media), htmlClass: text(dark['htmlClass'], d.dark.htmlClass), attr: text(dark['attr'], d.dark.attr) },
        guard: { ...guard, allow: text(guard['allow'], d.guard.allow) },
        viewports: { ...viewports, wide: pair(viewports['wide'], d.viewports.wide), narrow: pair(viewports['narrow'], d.viewports.narrow) },
        hover: { ...hover, hostSelector: text(hover['hostSelector'], d.hover.hostSelector), symbol: text(hover['symbol'], d.hover.symbol), delayMs: numOf(hover['delayMs'], d.hover.delayMs) },
        fullPage: flagOf(c['fullPage'], d.fullPage),
        tileSelector: text(c['tileSelector'], d.tileSelector),
        unsafe: list(c['unsafe'], d.unsafe),
        kit: { ...kit, controlClasses: list(kit['controlClasses'], d.kit.controlClasses) },
        probes: list(c['probes'], d.probes),
    };
}

/** The app origin fleet-init wrote: `- App origin: <url>`, else the first URL of the `- Services:` line. */
export function originFromFleet(fleetText: string): string {
    const app = /^\s*-\s*\**App origin:?\**:?\s*`?(https?:\/\/[^\s`;,)]+)/imu.exec(fleetText);
    if (app?.[1] !== undefined) return app[1].replace(/\/$/u, '');
    const svc = /^\s*-\s*Services:\s*(https?:\/\/[^\s;,)]+)/imu.exec(fleetText);
    return svc?.[1] === undefined ? '' : svc[1].replace(/\/$/u, '');
}

export function findConfigFile(project: string, explicit?: string): string {
    if (explicit !== undefined && explicit !== '') return resolve(explicit);
    const local = join(project, '.claude', 'walk.json');
    if (existsSync(local)) return local;
    const personal = join(CONFIG_HOME, 'walk', `${basename(resolve(project))}.json`);
    return existsSync(personal) ? personal : '';
}

export function loadConfig(project: string, explicit?: string, overrides: Plain = {}): WalkConfig {
    const file = findConfigFile(project, explicit);
    const raw: unknown = file === '' ? {} : JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    const cfg = toConfig(merge(merge(DEFAULTS, raw), overrides));
    const fleet = join(project, 'FLEET.md');
    const origin = cfg.origin === '' && existsSync(fleet) ? originFromFleet(readFileSync(fleet, 'utf8')) : cfg.origin;
    return {
        ...cfg,
        origin: origin.replace(/\/$/u, ''),
        file,
        project: resolve(project),
        probes: cfg.probes.map((p) => (isAbsolute(p) ? p : resolve(project, p))),
    };
}

export const unsafeRegex = (extra: readonly string[] = []): RegExp =>
    runtimeRegex([...UNSAFE_WORDS, ...extra].map((w) => w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|'), 'i');

/** A walk signs in and clicks: only a dev or test host qualifies unless the person passes --allow-remote. */
export function isLocalOrigin(origin: string): boolean {
    try {
        const h = new URL(origin).hostname;
        return /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/u.test(h) || /\.(localhost|test)$/u.test(h);
    } catch {
        return false;
    }
}

/**
 * One spelling per page: the app's base path dropped, a hash route (`/#/x`) read as `/x`, the query and a trailing slash
 * or `index.html` removed. `base` is the origin's own path, for an app served under `/app/`.
 */
export function routeKey(s: string | null | undefined, base = ''): string {
    let p = s ?? '';
    const hash = p.indexOf('#/');
    if (hash >= 0) p = p.slice(hash + 1);
    p = p.split(/[?#]/u)[0] ?? '';
    if (base !== '' && (p === base || p.startsWith(base + '/'))) p = p.slice(base.length);
    p = p.replace(/\/index\.html?$/iu, '/').replace(/\/+$/u, '');
    return p || '/';
}

/** A refused push (no access) or a redirect leaves another page on screen: its shots would be mislabelled. */
export const landedElsewhere = (route: string, landed: string, base = ''): boolean => {
    const [r, l] = [routeKey(route, base), routeKey(landed, base)];
    // The root is a prefix of every path: a home route that redirected must still count.
    return l !== r && (r === '/' || !l.startsWith(r + '/'));
};

/** Collapses record ids so a crawl walks one page per shape, not every row of a list. */
export function shapeOf(path: string): string {
    return (path.split(/[?#]/u)[0] ?? '')
        .split('/')
        // Digits, hex with a digit, a UUID, or a long token with digits and no hyphen: a record id. "oauth2-setup" is a page.
        .map((s) => (/^\d+$|^(?=.*\d)[0-9a-f]{8,}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^(?=.*\d)(?=.*[a-z])[a-z0-9_]{16,}$/iu.test(s) ? ':id' : s))
        .join('/');
}

/** Playwright from the project (root or one folder down), WALK_PLAYWRIGHT, or the person's walk-deps folder. */
export function findPlaywright(project: string): Playwright | null {
    const roots = [project];
    try {
        for (const d of readdirSync(project, { withFileTypes: true }))
            if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && existsSync(join(project, d.name, 'package.json'))) roots.push(join(project, d.name));
    } catch {
        /* unreadable project folder: fall through to the other places */
    }
    const extra = process.env['WALK_PLAYWRIGHT'];
    if (extra !== undefined && extra !== '') roots.push(extra);
    roots.push(join(CONFIG_HOME, 'walk-deps'));
    for (const root of roots)
        for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
            try {
                const found: unknown = createRequire(join(root, 'package.json'))(name);
                if (isPlaywright(found)) return found;
            } catch {
                /* not installed here */
            }
        }
    return null;
}

/** WALK_CHROMIUM, else the agents' browser (AGENT_BROWSER_EXECUTABLE_PATH, when it exists), else ''. Wins over Playwright's own build. */
export function chosenChromium(): string {
    const chromium = process.env['WALK_CHROMIUM'];
    if (chromium !== undefined && chromium !== '') return chromium;
    // The one browser every agent on the owner's machine uses (owner, 2026-12-14), so no Playwright download is needed.
    const agents = process.env['AGENT_BROWSER_EXECUTABLE_PATH'];
    return agents !== undefined && agents !== '' && existsSync(agents) ? agents : '';
}

/** After a Playwright bump its own browser build is often not downloaded yet; an older installed one renders the same. */
export function installedChromium(): string {
    const chosen = chosenChromium();
    if (chosen !== '') return chosen;
    const browsers = process.env['PLAYWRIGHT_BROWSERS_PATH'];
    const cache =
        browsers !== undefined && browsers !== ''
            ? browsers
            : process.platform === 'win32'
              ? join(process.env['LOCALAPPDATA'] ?? '', 'ms-playwright')
              : process.platform === 'darwin'
                ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
                : join(homedir(), '.cache', 'ms-playwright');
    if (!existsSync(cache)) return '';
    const dirs = readdirSync(cache)
        .filter((d) => /^chromium(_headless_shell)?-\d+$/u.test(d))
        .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
    const known: Record<string, string[]> = {
        win32: ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-win64/chrome.exe', 'chrome-win/chrome.exe'],
        darwin: ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'],
        linux: ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux64/chrome', 'chrome-linux/chrome'],
    };
    const exes = known[process.platform] ?? [];
    for (const d of dirs) for (const e of exes) if (existsSync(join(cache, d, e))) return join(cache, d, e);
    return '';
}
