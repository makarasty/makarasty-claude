import type { Playwright } from './pw.mjs';
export declare const CONFIG_HOME: string;
export declare const UNSAFE_WORDS: string[];
export declare const ACTION_SEGMENT: RegExp;
export declare const VIEW_SKIP: RegExp;
/** A pattern built at run time (walk.json, the app's routes): compiled without the `u` flag, as it always was, since `u` rejects escapes such patterns may hold. */
export declare const runtimeRegex: (source: string, flags: string) => RegExp;
export interface WalkConfig {
    origin: string;
    routes: {
        source: string;
        list: string[];
        start: string[];
        skip: string;
        maxRoutes: number;
        perShape: number;
    };
    nav: string;
    signIn: {
        visit: string[];
        state: string;
        check: string;
        screen: string;
    };
    pageSelector: string;
    barSelector: string;
    busySelector: string;
    skeletonSelector: string;
    loaderClass: string;
    iconClass: string;
    dark: {
        media: boolean;
        htmlClass: string;
        attr: string;
    };
    guard: {
        allow: string;
    };
    viewports: {
        wide: [number, number];
        narrow: [number, number];
    };
    hover: {
        hostSelector: string;
        symbol: string;
        delayMs: number;
    };
    fullPage: boolean;
    tileSelector: string;
    unsafe: string[];
    kit: {
        controlClasses: string[];
    };
    probes: string[];
    file: string;
    project: string;
}
/** The config before a file or the command line changes anything. `file` and `project` are set by loadConfig. */
export declare const DEFAULTS: Omit<WalkConfig, 'file' | 'project'>;
type Plain = Record<string, unknown>;
/** The app origin fleet-init wrote: `- App origin: <url>`, else the first URL of the `- Services:` line. */
export declare function originFromFleet(fleetText: string): string;
export declare function findConfigFile(project: string, explicit?: string): string;
export declare function loadConfig(project: string, explicit?: string, overrides?: Plain): WalkConfig;
export declare const unsafeRegex: (extra?: readonly string[]) => RegExp;
/** A walk signs in and clicks: only a dev or test host qualifies unless the person passes --allow-remote. */
export declare function isLocalOrigin(origin: string): boolean;
/**
 * One spelling per page: the app's base path dropped, a hash route (`/#/x`) read as `/x`, the query and a trailing slash
 * or `index.html` removed. `base` is the origin's own path, for an app served under `/app/`.
 */
export declare function routeKey(s: string | null | undefined, base?: string): string;
/** A refused push (no access) or a redirect leaves another page on screen: its shots would be mislabelled. */
export declare const landedElsewhere: (route: string, landed: string, base?: string) => boolean;
/** Collapses record ids so a crawl walks one page per shape, not every row of a list. */
export declare function shapeOf(path: string): string;
/** Playwright from the project (root or one folder down), WALK_PLAYWRIGHT, or the person's walk-deps folder. */
export declare function findPlaywright(project: string): Playwright | null;
/** After a Playwright bump its own browser build is often not downloaded yet; an older installed one renders the same. */
export declare function installedChromium(): string;
export {};
