// Tests for the sitemap route source of walk.mts. walk.mts is a script that runs on import, so the function is cut out of
// its source and run against a local http server; the fake page runs the in-page function in Node, where fetch behaves the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

type Ev = (page: object, fn: (arg: string) => unknown, arg: string) => Promise<unknown>;
type Sitemap = (page: object) => Promise<string[]>;
const isSitemap = (f: unknown): f is Sitemap => typeof f === 'function';

const source = readFileSync(fileURLToPath(new URL('./walk.mts', import.meta.url)), 'utf8');
const body = /async function sitemap\(page: PwPage\): Promise<string\[\]> \{[\s\S]*?\n\}\n/u.exec(source)?.[0];
if (body === undefined) throw new Error('async function sitemap(page: PwPage) not found in walk.mts');
// The cut-out function closes over ev, ORIGIN, HOST and BASE, which the test supplies. It is TypeScript, so its types are
// stripped first, as node strips walk.mts itself (the call prints one ExperimentalWarning on Node 26).
const compiled = compileFunction(`${stripTypeScriptTypes(body)}\nreturn sitemap;`, ['ev', 'ORIGIN', 'HOST', 'BASE']);
const build = (evFn: Ev, origin: string, host: string, base: string): Sitemap => {
    const made: unknown = Reflect.apply(compiled, undefined, [evFn, origin, host, base]);
    assert.ok(isSitemap(made), 'the cut-out source did not return sitemap');
    return made;
};
const fakePage = {};
const ev: Ev = (_page, fn, arg) => Promise.resolve().then(() => fn(arg));

const urlset = (...locs: string[]): string => `<?xml version="1.0"?><urlset>${locs.map((l) => `<url><loc>${l}</loc></url>`).join('')}</urlset>`;
const xml = { 'content-type': 'application/xml' };

interface Answer {
    text: string;
    headers?: Record<string, string>;
}
type Routes = (url: string, origin: () => string) => Answer | null;

const serve = async (routes: (url: string) => Answer | null): Promise<{ server: Server; origin: string }> => {
    const server = createServer((req, res) => {
        const r = routes(req.url ?? '');
        if (!r) {
            res.writeHead(404, { 'content-type': 'text/html' });
            res.end('not found');
            return;
        }
        res.writeHead(200, r.headers ?? xml);
        res.end(r.text);
    });
    await new Promise<void>((ok) => {
        server.listen(0, '127.0.0.1', ok);
    });
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object', 'the test server has no port');
    const origin = `http://127.0.0.1:${address.port}`;
    return { server, origin };
};

const servers: Server[] = [];
after(() => {
    servers.forEach((s) => {
        s.close();
    });
});
const walkSitemap = async (routes: Routes, base = ''): Promise<string[]> => {
    const s = await serve((u) => routes(u, () => s.origin));
    servers.push(s.server);
    return build(ev, s.origin + base, s.origin, base)(fakePage);
};

describe('walk sitemap route source', () => {
    it('reads a plain sitemap: same-origin paths with their query, other hosts and malformed locs skipped', async () => {
        const routes = await walkSitemap((url, origin) =>
            url === '/sitemap.xml' ? { text: urlset(`${origin()}/`, `${origin()}/a`, `${origin()}/b/1?tab=x`, 'http://elsewhere.test/c', 'not a url') } : null,
        );
        assert.deepEqual(routes, ['/', '/a', '/b/1?tab=x']);
    });

    it('follows a sitemap index into its sitemaps and merges them', async () => {
        const routes = await walkSitemap((url, origin) => {
            if (url === '/sitemap.xml') return { text: `<sitemapindex><sitemap><loc>${origin()}/s1.xml</loc></sitemap><sitemap><loc>${origin()}/s2.xml</loc></sitemap></sitemapindex>` };
            if (url === '/s1.xml') return { text: urlset(`${origin()}/one`) };
            if (url === '/s2.xml') return { text: urlset(`${origin()}/two`, `${origin()}/three`) };
            return null;
        });
        assert.deepEqual(routes, ['/one', '/two', '/three']);
    });

    it('keeps only locs under the base path and strips it', async () => {
        const routes = await walkSitemap(
            (url, origin) => (url === '/app/sitemap.xml' ? { text: urlset(`${origin()}/app/x`, `${origin()}/application`, `${origin()}/other`) } : null),
            '/app',
        );
        assert.deepEqual(routes, ['/x']);
    });

    it('returns no routes, without throwing, for an absent sitemap, a non-xml answer, text with no loc and a dead server', async () => {
        assert.deepEqual(await walkSitemap(() => null), []);
        assert.deepEqual(await walkSitemap(() => ({ text: '<html>spa shell</html>', headers: { 'content-type': 'text/html' } })), []);
        assert.deepEqual(await walkSitemap(() => ({ text: '<urlset><url><loc>http://' })), []);
        const dead = await serve(() => null);
        dead.server.close();
        assert.deepEqual(await build(ev, dead.origin, dead.origin, '')(fakePage), []);
    });

    it('skips an index entry that is missing and still returns the others', async () => {
        const routes = await walkSitemap((url, origin) => {
            if (url === '/sitemap.xml') return { text: `<sitemapindex><sitemap><loc>${origin()}/gone.xml</loc></sitemap><sitemap><loc>${origin()}/ok.xml</loc></sitemap></sitemapindex>` };
            return url === '/ok.xml' ? { text: urlset(`${origin()}/fine`) } : null;
        });
        assert.deepEqual(routes, ['/fine']);
    });
});
