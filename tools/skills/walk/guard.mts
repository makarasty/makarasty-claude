// The one write guard of walk.mts and replay.mts: a walk or a replay must never write to the owner's real app.
// It sits on the browser context, not a page, so a tab a click opens (target=_blank, window.open) is guarded as well.
// Before 2026-12-01 each tool had its own copy: walk's was per page and knew GraphQL reads, replay's was per context and
// knew the sign-in and live-read POSTs, and a popup walked past walk's.
import { isLocalOrigin } from './config.mts';
import type { PwContext, PwPage, PwRequest, PwRoute, PwWebSocket } from './pw.mts';

// Reads that travel by POST and keep a signed-in app alive: a hosted database's live-read channel, the sign-in token
// refresh and account lookup. Blocking them left a real app on "couldn't confirm your role" (2026-11-30, M98); its
// write channel and every other POST stay blocked.
const READ_POSTS = /^https:\/\/(firestore\.googleapis\.com\/google\.firestore\.v1\.Firestore\/Listen\/|securetoken\.googleapis\.com\/v1\/token|identitytoolkit\.googleapis\.com\/v1\/accounts:lookup)/u;

// What a GraphQL document starts with when it is not a mutation; a mutation is caught by its word anywhere, below.
const GRAPH_DOC = /^\s*(\{|query\b|fragment\b|subscription\b|#)/u;

/**
 * A GraphQL read travels by POST too. It is a read only when the request is a POST whose every document looks like
 * GraphQL (the url names graphql, or the text opens like a document) and holds no mutation: a fragment or a comment ahead
 * of `mutation` hid it from a check of the first word (2026-12-01), so any `mutation` word blocks, even inside a string.
 * A PUT or DELETE is never a read, an empty batch is not one, and `{"query":"status:open"}` posted to a REST route is a
 * saved search being created, not a GraphQL read.
 */
function graphRead(req: PwRequest): boolean {
    if (req.method() !== 'POST') return false;
    try {
        const post = req.postData();
        const body: unknown = JSON.parse(post === null || post === '' ? 'null' : post);
        const docs = [body].flat();
        const named = /graphql/iu.test(new URL(req.url()).pathname);
        return (
            docs.length > 0 &&
            docs.every((b) => {
                const query: unknown = typeof b === 'object' && b !== null ? Reflect.get(b, 'query') : undefined;
                return typeof query === 'string' && (named || GRAPH_DOC.test(query)) && !/\bmutation\b/u.test(query);
            })
        );
    } catch {
        return false;
    }
}

/** The part of a page the guard touches. */
export type GuardPage = Pick<PwPage, 'on' | 'off' | 'close'>;
export type GuardContext = Pick<PwContext, 'route' | 'unroute'> & {
    pages(): GuardPage[];
    on(event: 'page', handler: (page: GuardPage) => unknown): unknown;
    off(event: 'page', handler: (page: GuardPage) => unknown): unknown;
};

export interface GuardOptions {
    /** The config's guard.allow: a URL it matches is let through. */
    allow: RegExp | null;
    /** Let every write through (replay --allow-writes); a page load on a non-local host is still judged by `localOnly`. */
    allowWrites?: boolean;
    /** Stop a page load on a host that is not a local dev host. */
    localOnly?: boolean;
    /** Called with a line for each request stopped and each websocket frame seen. */
    onBlock(line: string): void;
}

/**
 * Puts the guard on the context; the returned function takes it off again, and closes the tabs opened while it was on:
 * a popup left open would autosave on a timer or beacon at pagehide with nothing guarding it (2026-12-01).
 */
export async function installGuard(context: GuardContext, o: GuardOptions): Promise<() => Promise<void>> {
    const handler = (r: PwRoute): Promise<void> => {
        const req = r.request();
        const to = /^https?:/u.test(req.url()) ? new URL(req.url()).origin : '';
        if (o.localOnly === true && req.isNavigationRequest() && to !== '' && !isLocalOrigin(to)) {
            o.onBlock(`navigation to ${to} (not a local dev host; --allow-remote lets it)`);
            return r.abort('blockedbyclient');
        }
        if (o.allowWrites === true || /^(GET|HEAD|OPTIONS)$/u.test(req.method()) || o.allow?.test(req.url()) === true || READ_POSTS.test(req.url()) || graphRead(req)) return r.fallback();
        o.onBlock(`${req.method()} ${req.url().slice(0, 160)}`);
        return r.abort('blockedbyclient');
    };
    // A socket frame cannot be stopped by a route: it is counted so a judge sees that a click spoke to a live channel.
    const onSocket = (ws: PwWebSocket): void => {
        ws.on('framesent', () => {
            o.onBlock(`websocket frame sent on ${ws.url().slice(0, 120)} (not blocked)`);
        });
    };
    const watched = new Set<GuardPage>();
    const opened: GuardPage[] = [];
    const watch = (p: GuardPage): void => {
        watched.add(p);
        p.on('websocket', onSocket);
    };
    const onPage = (p: GuardPage): void => {
        opened.push(p);
        watch(p);
    };
    if (o.allowWrites !== true) {
        for (const p of context.pages()) watch(p);
        context.on('page', onPage);
    }
    await context.route('**/*', handler);
    return async () => {
        context.off('page', onPage);
        for (const p of watched) p.off('websocket', onSocket);
        await Promise.all(opened.map((p) => p.close().catch(() => {})));
        await context.unroute('**/*', handler).catch(() => {});
    };
}
