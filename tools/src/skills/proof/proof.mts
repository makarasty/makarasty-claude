#!/usr/bin/env node
// proof.mjs - before/after screenshots of UI work as a numbered report page (rendered by the report skill), without the images entering
// the model's context. The browser pane renders the page to PNG with html-to-image and POSTs it to a tiny
// local receiver; only a small JSON line comes back to the model.
//
//   node proof.mjs serve <dir> [--port 0]        receiver on 127.0.0.1; prints PORT=<n>, writes <dir>/.port ("<port> <token>")
//   node proof.mjs snippet <dir> <name> [css-selector]   one JS expression for the pane's javascript_tool
//   node proof.mjs block <dir> --title "..." [--what ".."] [--files a,b] [--before n] [--after n]
//                              [--viewport WxH] [--theme light|dark] [--note ".."] [--box x1,y1,x2,y2[:label][;..]] [--dim x1,y1,x2,y2:16 px[;..]] [--id N]
//   node proof.mjs report <dir> (--chat "<sidebar title>" | --chat-id <session id>) [--title ".."] [--out <dir>/report.html]
//                              [--lang en]    (renders <dir>/report.md with the report skill; --inline is a no-op)
//   node proof.mjs stop <dir>
//   node proof.mjs --selftest
//
// Cache of the html-to-image build: %LOCALAPPDATA%\makarasty\cache (Windows), $XDG_CACHE_HOME or
// ~/.cache/makarasty elsewhere; PROOF_CACHE overrides it (used by the selftest).
//
// The file blocks.jsonl is rewritten whole on an update, so two chats editing one dir at once can lose
// a write; use one dir per chat.
import http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, statSync, mkdtempSync, readdirSync, copyFileSync } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { runInNewContext, Script } from 'node:vm';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';

type Raw = Record<string, unknown>;
const isRec = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (s: string | null | undefined): s is string => s !== null && s !== undefined && s !== '';
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ---- the sibling skills this script uses ---------------------------------------------------------------------
// They are loaded by path next to the compiled file and checked for the functions used.

interface MsysMod { unmsys: (s: string | undefined, env?: NodeJS.ProcessEnv) => string | undefined }
interface BuildOut { errors: string[]; notes: string[]; html: string }
interface ReportMod { build: (md: string, baseDir?: string, o?: { chat?: string; account?: string }) => BuildOut }
interface ChatsMod { desktopSessions: () => { id: string; title: string; account: string }[] }
const isMsys = (m: unknown): m is MsysMod => isRec(m) && typeof m['unmsys'] === 'function';
const isReport = (m: unknown): m is ReportMod => isRec(m) && typeof m['build'] === 'function';
const isChats = (m: unknown): m is ChatsMod => isRec(m) && typeof m['desktopSessions'] === 'function';
async function sibling<T>(rel: string, ok: (m: unknown) => m is T): Promise<T> {
    const m: unknown = await import(new URL(rel, import.meta.url).href);
    if (!ok(m)) {
        throw new Error(`${rel} does not export what proof needs`);
    }
    return m;
}
const { unmsys } = await sibling('../lib/msys.mjs', isMsys);
const { build } = await sibling('../report/report.mjs', isReport);

const LIB_VERSION = '1.11.11';
const LIB_URL = `https://cdn.jsdelivr.net/npm/html-to-image@${LIB_VERSION}/dist/html-to-image.js`;
// sha256 of the 1.11.11 UMD build
const LIB_SHA = '0181b9a4ea3351540751b2e72b6baecb5c2297093fcb0bd2af94fc531cb0fbda';
const MAX_BODY = 25 * 1024 * 1024;
const MAX_FILES = 300;
// per <dir>
const MAX_DIR_BYTES = 500 * 1024 * 1024;
const MAX_INLINE = 15 * 1024 * 1024;
const IDLE_MS = 2 * 60 * 60 * 1000;
const NAME_RE = /^[A-Za-z0-9][\w.-]{0,80}$/u;
// Windows device names
const RESERVED_RE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function cacheDir(): string {
    const own = process.env['PROOF_CACHE'];
    if (nonEmpty(own)) {
        return own;
    }
    if (process.platform === 'win32') {
        const local = process.env['LOCALAPPDATA'];
        return join(nonEmpty(local) ? local : join(homedir(), 'AppData', 'Local'), 'makarasty', 'cache');
    }
    const xdg = process.env['XDG_CACHE_HOME'];
    return join(nonEmpty(xdg) ? xdg : join(homedir(), '.cache'), 'makarasty');
}

const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');
let libPromise: Promise<Buffer> | undefined;
export function getLib(want: string = LIB_SHA, url: string = LIB_URL): Promise<Buffer> {
    const file = join(cacheDir(), `html-to-image-${LIB_VERSION}.js`);
    if (existsSync(file)) {
        const b = readFileSync(file);
        if (sha(b) === want) {
            return Promise.resolve(b);
        }
        rmSync(file, { force: true });
        return Promise.reject(new Error('cached html-to-image failed its sha256 check; cache deleted'));
    }
    libPromise ??= (async (): Promise<Buffer> => {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!r.ok) {
            throw new Error(`download ${url}: HTTP ${r.status}`);
        }
        const buf = Buffer.from(await r.arrayBuffer());
        if (sha(buf) !== want) {
            throw new Error('downloaded html-to-image failed its sha256 check; not cached');
        }
        mkdirSync(dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, buf);
        renameSync(tmp, file);
        return buf;
    })().finally(() => {
        libPromise = undefined;
    });
    return libPromise;
}

export function decodePng(body: Buffer): { buf: Buffer; w: number; h: number } {
    let buf = body;
    const s = body.subarray(0, 64).toString('latin1');
    if (s.startsWith('data:')) {
        const m = /^data:image\/png;base64,/u.exec(s);
        if (m === null) {
            throw new Error('only data:image/png;base64 is accepted');
        }
        buf = Buffer.from(body.toString('latin1', m[0].length), 'base64');
    }
    if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
        throw new Error('body is not a PNG');
    }
    return { buf, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const portOf = (server: Server): number | undefined => {
    const a = server.address();
    return typeof a === 'object' && a !== null ? a.port : undefined;
};

interface ServerOpts { libSha?: string; libUrl?: string; maxFiles?: number; maxBytes?: number; idleMs?: number }
interface Receiver { port: number; token: string; close: () => void; server: Server }
export function startServer(dirArg: string, port = 0, { libSha = LIB_SHA, libUrl = LIB_URL, maxFiles = MAX_FILES, maxBytes = MAX_DIR_BYTES, idleMs = IDLE_MS }: ServerOpts = {}): Promise<Receiver> {
    const dir = resolve(dirArg);
    mkdirSync(dir, { recursive: true });
    let last = Date.now();
    const token = randomBytes(16).toString('hex');
    const tokenOk = (t: string | null): boolean => {
        const a = Buffer.from(t ?? '');
        const b = Buffer.from(token);
        return a.length === b.length && timingSafeEqual(a, b);
    };
    // CORS stays * on purpose: any page may reach us, but /shot, /lib.js and /ping need the token that only
    // the snippet (made from <dir>/.port) carries, and the Host check stops DNS rebinding.
    const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        // no custom headers: a web page cannot call /stop
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600',
    };
    const send = (res: ServerResponse, code: number, obj: unknown, type = 'application/json'): void => {
        res.writeHead(code, { ...cors, 'Content-Type': type });
        res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
    };
    const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        try {
            const url = new URL(req.url ?? '', 'http://127.0.0.1');
            const p = portOf(server);
            if (![`127.0.0.1:${String(p)}`, `localhost:${String(p)}`].includes(String(req.headers.host).toLowerCase())) {
                send(res, 403, { ok: false, error: 'bad host' });
                return;
            }
            if (req.method === 'OPTIONS') {
                res.writeHead(204, cors);
                res.end();
                return;
            }
            if (req.method === 'POST' && url.pathname === '/stop') {
                if (req.headers['x-proof'] !== 'stop') {
                    send(res, 403, { ok: false, error: 'forbidden' });
                    return;
                }
                send(res, 200, { ok: true });
                setTimeout(() => {
                    close();
                }, 20);
                return;
            }
            if (!tokenOk(url.searchParams.get('t'))) {
                send(res, 403, { ok: false, error: 'token required' });
                return;
            }
            if (req.method === 'GET' && url.pathname === '/ping') {
                send(res, 200, { ok: true });
                return;
            }
            if (req.method === 'GET' && url.pathname === '/lib.js') {
                try {
                    send(res, 200, await getLib(libSha, libUrl), 'application/javascript');
                } catch (e) {
                    send(res, 502, { ok: false, error: messageOf(e) });
                }
                return;
            }
            if (req.method === 'POST' && url.pathname === '/shot') {
                await shot(req, res, url);
                return;
            }
            send(res, 404, { ok: false, error: 'not found' });
        } catch (e) {
            send(res, 500, { ok: false, error: messageOf(e) });
        }
    };
    const shot = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
        const name = url.searchParams.get('name') ?? '';
        if (!NAME_RE.test(name) || RESERVED_RE.test(name)) {
            send(res, 400, { ok: false, error: 'bad name' });
            return;
        }
        const file = resolve(dir, `${name}.png`);
        if (dirname(file) !== dir) {
            send(res, 400, { ok: false, error: 'bad name' });
            return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const body: AsyncIterable<Buffer> = req;
        for await (const c of body) {
            size += c.length;
            if (size > MAX_BODY) {
                send(res, 413, { ok: false, error: 'body over 25 MB' });
                req.destroy();
                return;
            }
            chunks.push(c);
        }
        let png;
        try {
            png = decodePng(Buffer.concat(chunks));
        } catch (e) {
            send(res, 400, { ok: false, error: messageOf(e) });
            return;
        }
        let n = 0;
        let b = 0;
        for (const f of readdirSync(dir)) {
            if (f.endsWith('.png') && f !== `${name}.png`) {
                n++;
                b += statSync(join(dir, f)).size;
            }
        }
        if (n >= maxFiles || b + png.buf.length > maxBytes) {
            send(res, 413, { ok: false, error: `dir is full (${maxFiles} files / ${maxBytes >> 20} MB)` });
            return;
        }
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, png.buf);
        renameSync(tmp, file);
        // only a valid shot keeps the receiver alive
        last = Date.now();
        send(res, 200, { ok: true, bytes: png.buf.length, w: png.w, h: png.h });
    };
    const server = http.createServer((req, res) => {
        // a rejection here is as fatal as it was when the handler was async: rethrown outside the promise
        handle(req, res).catch((e: unknown) => {
            process.nextTick(() => {
                throw e;
            });
        });
    });
    const portFile = join(dir, '.port');
    const close = (): void => {
        clearInterval(idle);
        rmSync(portFile, { force: true });
        server.close();
        server.closeAllConnections?.();
    };
    const idle = setInterval(() => {
        if (Date.now() - last > idleMs) {
            close();
        }
    }, Math.min(60000, idleMs));
    idle.unref();
    return new Promise<Receiver>((ok, no) => {
        server.once('error', no);
        server.listen(port, '127.0.0.1', () => {
            const p = portOf(server) ?? 0;
            writeFileSync(portFile, `${p} ${token}`);
            ok({ port: p, token, close, server });
        });
    });
}

// .port is "<port> <token>"; the old format was the bare port (token '').
export const readPortFile = (dir: string): { port: number; token: string } => {
    try {
        const [p, t = ''] = readFileSync(join(resolve(dir), '.port'), 'utf8').trim().split(/\s+/u);
        return { port: Number(p) || 0, token: t };
    } catch {
        return { port: 0, token: '' };
    }
};
const readPort = (dir: string): number => readPortFile(dir).port;

async function alive(port: number, token = ''): Promise<boolean> {
    if (port === 0) {
        return false;
    }
    try {
        return (await fetch(`http://127.0.0.1:${port}/ping?t=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(2000) })).ok;
    } catch {
        return false;
    }
}

export function snippet(port: number, name: string, selector?: string | null, token = ''): string {
    if (!NAME_RE.test(name)) {
        throw new Error(`bad name: ${name}`);
    }
    const P = JSON.stringify(`http://127.0.0.1:${port}`);
    const N = JSON.stringify(name);
    const S = JSON.stringify(nonEmpty(selector) ? selector : null);
    const T = JSON.stringify(token);
    // No selector: document.body clipped to the visible viewport (width/height = inner size, style transform
    // undoes the scroll). With a selector: that element whole, however tall it is.
    return `(async()=>{const P=${P},N=${N},S=${S},T=${T};const W=(p,m)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error(m)),20000))]);try{` +
        `if(!window.htmlToImage){await new Promise((ok,no)=>{const s=document.createElement('script');s.src=P+'/lib.js?t='+encodeURIComponent(T);s.onload=ok;s.onerror=()=>no(new Error('lib.js blocked or unreachable (CSP?)'));document.head.appendChild(s);setTimeout(()=>no(new Error('lib.js load timeout 10s')),10000)})}` +
        `const el=S?document.querySelector(S):document.body;if(!el)throw new Error('no element for '+S);` +
        `let bg='#ffffff';for(let e=el;e;e=e.parentElement){const c=getComputedStyle(e).backgroundColor;if(c&&c!=='transparent'&&c!=='rgba(0, 0, 0, 0)'){bg=c;break}}` +
        `const o={pixelRatio:Math.min(devicePixelRatio||1,2),cacheBust:true,backgroundColor:bg};` +
        `if(!S){o.width=innerWidth;o.height=innerHeight;o.style={transform:'translate('+(-scrollX)+'px,'+(-scrollY)+'px)',transformOrigin:'top left'}}` +
        `const d=await W(htmlToImage.toPng(el,o),'toPng timeout 20s');` +
        `const j=await W(fetch(P+'/shot?name='+encodeURIComponent(N)+'&t='+encodeURIComponent(T),{method:'POST',body:d}).then(r=>r.json()),'upload timeout 20s');` +
        `if(!j.ok)throw new Error(j.error||'receiver refused');` +
        `return JSON.stringify({ok:true,name:N,w:j.w,h:j.h,bytes:j.bytes})` +
        `}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e).slice(0,200)})}})()`;
}

// ---- blocks ----
// A block is a JSON object with a numeric id; the other fields are read as strings where they are strings.
type Block = Raw & { id: number };
const blocksFile = (dir: string): string => join(resolve(dir), 'blocks.jsonl');
const skipped = new Set<string>();
const strOf = (b: Raw, k: string): string | undefined => {
    const v = b[k];
    return typeof v === 'string' ? v : undefined;
};
export function readBlocks(dir: string): Block[] {
    const f = blocksFile(dir);
    if (!existsSync(f)) {
        return [];
    }
    const out: Block[] = [];
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (l.trim() === '') {
            return;
        }
        try {
            const b: unknown = JSON.parse(l);
            const id = isRec(b) ? b['id'] : undefined;
            if (!isRec(b) || typeof id !== 'number' || !Number.isFinite(id)) {
                throw new Error('no id');
            }
            out.push({ ...b, id });
        } catch {
            // a torn line must not block every later block/report
            const k = `${f}:${i}`;
            if (!skipped.has(k)) {
                skipped.add(k);
                console.error(`warning: skipped unparsable line ${i + 1} of ${f}`);
            }
        }
    });
    return out.sort((a, b) => a.id - b.id);
}

// image pixels "x1,y1,x2,y2[:label][;…]"; report.mjs checks them against the PNG size when it renders
const MARK_RE = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?::([^;&#()[\]]+))?$/u;
interface Mark { n: [number, number, number, number]; t: string }
const marks = (s: string): (Mark | null)[] => s.split(';').map((x) => x.trim()).filter(Boolean).map((x): Mark | null => {
    const m = MARK_RE.exec(x);
    return m === null ? null : { n: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])], t: (m[5] ?? '').trim() };
});
const markText = (list: Mark[]): string => list.map(({ n, t }) => n.join(',') + (t === '' ? '' : `:${t}`)).join(';');
const real = (list: (Mark | null)[]): Mark[] => list.filter((m): m is Mark => m !== null);
export function parseBox(s: string): string {
    const boxes = marks(s);
    if (boxes.length === 0 || boxes.some((b) => b === null || b.n[0] >= b.n[2] || b.n[1] >= b.n[3])) {
        throw new Error('--box must look like x1,y1,x2,y2[:label][;x1,y1,x2,y2] in image pixels, with x1<x2 and y1<y2');
    }
    return markText(real(boxes));
}
// a ruler "x1,y1,x2,y2:16 px": vertical (x1=x2) or horizontal (y1=y2), its size written after the colon
export function parseDim(s: string): string {
    const dims = marks(s);
    if (dims.length === 0 || dims.some((d) => d === null || d.t === '' || (d.n[0] === d.n[2]) === (d.n[1] === d.n[3]))) {
        throw new Error('--dim must look like x1,y1,x2,y2:16 px[;…] in image pixels, vertical (x1=x2) or horizontal (y1=y2), with its size after the colon');
    }
    return markText(real(dims));
}

interface BlockOpts {
    id?: number | string | undefined; title?: string | undefined; what?: string | undefined; files?: string | undefined; before?: string | undefined;
    after?: string | undefined; viewport?: string | undefined; theme?: string | undefined; note?: string | undefined; box?: string | undefined; dim?: string | undefined;
}
export function upsertBlock(dir: string, o: BlockOpts): Block {
    mkdirSync(resolve(dir), { recursive: true });
    const blocks = readBlocks(dir);
    // Only what was given, in this order; box and dim are parsed here, before any other check.
    const fields: Raw = {};
    if (o.title !== undefined) {
        fields['title'] = o.title;
    }
    if (o.what !== undefined) {
        fields['what'] = o.what;
    }
    if (o.files !== undefined) {
        fields['files'] = o.files.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (o.before !== undefined) {
        fields['before'] = o.before;
    }
    if (o.after !== undefined) {
        fields['after'] = o.after;
    }
    if (o.viewport !== undefined) {
        fields['viewport'] = o.viewport;
    }
    if (o.theme !== undefined) {
        fields['theme'] = o.theme;
    }
    if (o.note !== undefined) {
        fields['note'] = o.note;
    }
    if (o.box !== undefined) {
        fields['box'] = parseBox(o.box);
    }
    if (o.dim !== undefined) {
        fields['dim'] = parseDim(o.dim);
    }
    if (o.viewport !== undefined && !/^\d{2,5}x\d{2,5}$/u.test(o.viewport)) {
        throw new Error('--viewport must look like 1280x720');
    }
    if (o.theme !== undefined && !['light', 'dark'].includes(o.theme)) {
        throw new Error('--theme must be light or dark');
    }
    for (const [k, v] of [['before', o.before], ['after', o.after]] as const) {
        if (v !== undefined && !NAME_RE.test(v)) {
            throw new Error(`--${k} is not a valid image name`);
        }
    }
    let b: Block;
    if (o.id === undefined) {
        if (!nonEmpty(o.title)) {
            throw new Error('--title is required for a new block');
        }
        b = { id: Math.max(0, ...blocks.map((x) => x.id)) + 1, ...fields };
        blocks.push(b);
    } else {
        const found = blocks.find((x) => x.id === Number(o.id));
        if (found === undefined) {
            throw new Error(`no block ${o.id}`);
        }
        b = found;
        Object.assign(b, fields);
    }
    const f = blocksFile(dir);
    const tmp = `${f}.${process.pid}.tmp`;
    writeFileSync(tmp, blocks.map((x) => JSON.stringify(x)).join('\n') + '\n');
    renameSync(tmp, f);
    return b;
}

// ---- report ----
// The report is a Markdown file rendered by the report skill's build(), so it has the same fixed shape as every
// page handed to the person: chat bar, one question card per block, "Чем проверено" last.
interface Words {
    title: string; before: string; after: string; block: string; accept: string; redo: string; files: string;
    lead: (n: number, boxed: boolean) => string; acceptWhat: string; redoWhat: string;
    hi: string; mid: string; lo: string; pair: string; win: (v: string) => string; theme: (t: string) => string;
    noBefore: string; noAfter: string; noShots: string;
    proof: string; shotsBy: (v: string | undefined, t: string | undefined) => string;
    unBefore: string; unAfter: string; unNone: string; pixels: string;
}
const WORDS_RU: Words = {
    title: 'Отчёт по UI', before: 'Как было', after: 'Как стало', block: 'Блок', accept: 'Принять', redo: 'Переделать', files: 'Файлы',
    lead: (n, boxed) => `Сделано и снято блоков: ${n}. У каждого — как было и как стало${boxed ? '; рамкой отмечено, что поменялось' : ''}.`,
    acceptWhat: 'Остаётся как стало.', redoWhat: 'Чат переделает этот блок по твоему комментарию.',
    hi: 'высокая', mid: 'средняя', lo: 'низкая', pair: 'снимки до и после правки', win: (v) => ` в одном окне ${v}`, theme: (t) => `тема ${t}`,
    noBefore: 'снимка «до» нет', noAfter: 'снимка «после» нет', noShots: 'снимков нет',
    proof: 'Чем проверено', shotsBy: (v, t) => `снимки сделаны через html-to-image${nonEmpty(v) ? `, окно ${v}` : ''}${nonEmpty(t) ? `, тема ${t}` : ''}`,
    unBefore: 'снимок «до» не сделан, сравнение с прежним видом не доказано', unAfter: 'снимок «после» не сделан, результат не доказан снимком',
    unNone: 'снимков нет, на экране это не доказано',
    pixels: 'Пиксельная точность снимков: не доказано — это перерисовка страницы html-to-image, не снимок экрана',
};
const WORDS_EN: Words = {
    title: 'UI report', before: 'Before', after: 'After', block: 'Block', accept: 'Accept', redo: 'Redo', files: 'Files',
    lead: (n, boxed) => `Blocks done and shot: ${n}. Each shows before and after${boxed ? '; a box marks what changed' : ''}.`,
    acceptWhat: 'Stays as it is now.', redoWhat: 'The chat redoes this block from your comment.',
    hi: 'high', mid: 'medium', lo: 'low', pair: 'before and after shots', win: (v) => ` in one window ${v}`, theme: (t) => `theme ${t}`,
    noBefore: 'no "before" shot', noAfter: 'no "after" shot', noShots: 'no shots',
    proof: 'How it was checked', shotsBy: (v, t) => `shots made with html-to-image${nonEmpty(v) ? `, window ${v}` : ''}${nonEmpty(t) ? `, theme ${t}` : ''}`,
    unBefore: 'no "before" shot, the comparison with the old look is not proven', unAfter: 'no "after" shot, the result is not proven by a shot',
    unNone: 'no shots, not proven on screen',
    pixels: 'Pixel accuracy of the shots: not proven. They are a re-render of the page by html-to-image, not a screen capture',
};

// User text sits on one line of the ask grammar: a line start or "![" would read as a question, an option or an image.
const oneLine = (s: string | undefined): string => (s ?? '').replace(/\s+/gu, ' ').trim().replace(/!\[/gu, '! [');
const ctxText = (s: string | undefined): string => oneLine(s).replace(/^(?=[?*+\-`~])/u, '\u200b');
// "|" splits the fields of an option line
const optText = (s: string | undefined): string => oneLine(s).replace(/\|/gu, '¦');
// The title is page prose, which the renderer checks for raw HTML and template leftovers: code-span those words.
const titleText = (s: string | undefined): string => oneLine(s).replace(/`/gu, "'").replace(/<[^>]*>|\{\{|\}\}|\[\[|\bTODO\b|\bTBD\b/gu, (m) => `\`${m}\``);

function atomicWrite(file: string, data: string): void {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, file);
}

interface ReportOpts { title?: string | undefined; out?: string | undefined; chat?: string | undefined; account?: string | undefined; lang?: string | undefined; maxInline?: number }
export function buildReport(dirArg: string, { title, out: outArg, chat, account = '', lang = 'ru', maxInline = MAX_INLINE }: ReportOpts = {}): { out: string; bytes: number; blocks: number; warn: string[] } {
    if (!nonEmpty(chat)) {
        throw new Error('the report must name the chat that made it: pass --chat "<title as in the sidebar>" or --chat-id <session id>');
    }
    const W = lang === 'en' ? WORDS_EN : WORDS_RU;
    const dir = resolve(dirArg);
    const out = resolve(nonEmpty(outArg) ? outArg : join(dir, 'report.html'));
    const warn: string[] = [];
    const blocks = readBlocks(dir);
    if (blocks.length === 0) {
        throw new Error(`no blocks in ${dir}: add one with proof.mjs block first`);
    }
    const hasShot = (name: string | undefined): name is string => {
        if (!nonEmpty(name)) {
            return false;
        }
        if (existsSync(join(dir, `${name}.png`))) {
            return true;
        }
        warn.push(`image missing: ${name}.png`);
        return false;
    };
    const ask: string[] = [];
    const proof: string[] = [];
    for (const b of blocks) {
        const before = strOf(b, 'before');
        const after = strOf(b, 'after');
        const box = strOf(b, 'box');
        const dim = strOf(b, 'dim');
        const what = strOf(b, 'what');
        const note0 = strOf(b, 'note');
        const viewport = strOf(b, 'viewport');
        const theme = strOf(b, 'theme');
        const hasB = hasShot(before);
        const hasA = hasShot(after);
        // A shot taken by selector can grow after the edit: a box goes only on the shots it fits inside.
        const mark = (name: string): string => {
            if (!nonEmpty(box) && !nonEmpty(dim)) {
                return '';
            }
            const png = readFileSync(join(dir, `${name}.png`));
            const w = png.readUInt32BE(16);
            const h = png.readUInt32BE(20);
            const cand: [string, string | undefined][] = [['box', box], ['dim', dim]];
            const parts = cand.filter((x): x is [string, string] => nonEmpty(x[1])).filter(([k, v]) => {
                const fits = v.split(';').every((r) => {
                    const nums = (r.split(':')[0] ?? '').split(',').map(Number);
                    return (nums[2] ?? NaN) <= w && (nums[3] ?? NaN) <= h;
                });
                if (fits) {
                    return true;
                }
                warn.push(`block ${b.id}: --${k} does not fit ${name}.png (${w}x${h}), left off that shot`);
                return false;
            });
            return parts.length > 0 ? `#${parts.map(([k, v]) => `${k}=${v}`).join('&')}` : '';
        };
        const shotList: string[] = [];
        if (hasB && before !== undefined) {
            shotList.push(`![${W.before}](${before}.png${mark(before)})`);
        }
        if (hasA && after !== undefined) {
            shotList.push(`![${W.after}](${after}.png${mark(after)})`);
        }
        const shots = shotList.join(' ');
        const filesRaw = b['files'];
        const fileNames = Array.isArray(filesRaw) ? filesRaw.filter((f): f is string => typeof f === 'string') : [];
        const files = fileNames.map((f) => `\`${f.replace(/`/gu, "'")}\``).join(', ');
        const ctxParts: string[] = [];
        if (nonEmpty(what)) {
            ctxParts.push(oneLine(what).replace(/[.!?]?$/u, '.'));
        }
        if (files !== '') {
            ctxParts.push(`${W.files}: ${files}.`);
        }
        const ctx = ctxParts.filter(Boolean).join(' ');
        const note = nonEmpty(note0) ? optText(note0) : '';
        const noteInOption = hasA && !hasB;
        ask.push(`? ${W.block} ${b.id}. ${oneLine(strOf(b, 'title'))}`);
        if (ctx !== '') {
            ask.push(ctxText(ctx));
        }
        if (note !== '' && !noteInOption) {
            ask.push(ctxText(note0));
        }
        if (shots !== '') {
            ask.push(shots);
        }
        let sure: string;
        let bad: string | undefined;
        let shotsBy: string | undefined;
        if (hasB && hasA) {
            sure = `${W.hi}: ${W.pair}${nonEmpty(viewport) ? W.win(viewport) : ''}${nonEmpty(theme) ? `, ${W.theme(theme)}` : ''}`;
            shotsBy = W.shotsBy(viewport, theme);
        } else if (hasA) {
            sure = `${W.mid}: ${W.noBefore}${note === '' ? '' : `, ${note}`}`;
            bad = W.unBefore;
            shotsBy = W.shotsBy(viewport, theme);
        } else if (hasB) {
            sure = `${W.lo}: ${W.noAfter}`;
            bad = W.unAfter;
            shotsBy = W.shotsBy(viewport, theme);
        } else {
            sure = `${W.lo}: ${W.noShots}`;
            bad = W.unNone;
        }
        ask.push(`* ${W.accept} | ${W.acceptWhat} | ${sure}`, `- ${W.redo} | ${W.redoWhat}`, '');
        proof.push(`- ${W.block} ${b.id}: ${[shotsBy, bad].filter(nonEmpty).join('; ')}.`);
    }
    const md = `# ${titleText(title) || W.title}\n\n${W.lead(blocks.length, blocks.some((b) => nonEmpty(strOf(b, 'box'))))}\n\n\`\`\`ask\n${ask.join('\n')}\`\`\`\n\n## ${W.proof}\n\n${proof.join('\n')}\n- ${W.pixels}.\n`;
    atomicWrite(join(dir, 'report.md'), md);
    const r = build(md, dir, { chat, account });
    if (r.errors.length > 0) {
        throw new Error(`report.md does not render:\n${r.errors.join('\n')}`);
    }
    warn.push(...r.notes);
    const bytes = Buffer.byteLength(r.html);
    if (bytes > maxInline) {
        warn.push(`the page is ${(bytes / 1048576).toFixed(1)} MB, over ${maxInline / 1048576} MB: too big for an Artifact, hand over the local file`);
    }
    atomicWrite(out, r.html);
    return { out, bytes, blocks: blocks.length, warn };
}

// ---- cli ----
type Flags = Record<string, string | true>;
export function parseArgs(argv: string[]): { pos: string[]; flags: Flags } {
    const pos: string[] = [];
    const flags: Flags = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i] ?? '';
        if (a === '--inline') {
            flags['inline'] = true;
        } else if (a.startsWith('--')) {
            if (i + 1 >= argv.length) {
                throw new Error(`${a} needs a value`);
            }
            i++;
            flags[a.slice(2)] = argv[i] ?? '';
        } else {
            pos.push(a);
        }
    }
    return { pos, flags };
}
// A flag that carries a text (all but --inline).
const flagText = (flags: Flags, k: string): string | undefined => {
    const v = flags[k];
    return typeof v === 'string' ? v : undefined;
};

async function stopServer(dir: string): Promise<boolean> {
    const { port, token } = readPortFile(dir);
    if (port === 0) {
        return false;
    }
    try {
        await fetch(`http://127.0.0.1:${port}/stop`, { method: 'POST', headers: { 'X-Proof': 'stop' }, signal: AbortSignal.timeout(3000) });
    } catch {
        // already gone
    }
    for (let i = 0; i < 20 && await alive(port, token); i++) {
        await new Promise<void>((r) => {
            setTimeout(r, 100);
        });
    }
    rmSync(join(resolve(dir), '.port'), { force: true });
    return true;
}

// a promise executor that never calls resolve or reject
const neverSettles = (): void => undefined;
const sleep = (ms: number): Promise<void> => new Promise<void>((r) => {
    setTimeout(r, ms);
});
async function jsonOf(r: Response): Promise<Raw> {
    const j: unknown = await r.json();
    if (!isRec(j)) {
        throw new Error('selftest: the answer is not a JSON object');
    }
    return j;
}
// The one element a test expects to be there.
function must<T>(v: T | undefined, what: string): T {
    if (v === undefined) {
        throw new Error(`selftest: ${what} is missing`);
    }
    return v;
}

async function selftest(): Promise<void> {
    const root = mkdtempSync(join(tmpdir(), 'proof-selftest-'));
    const dir = join(root, 'out');
    const cache = join(root, 'cache');
    process.env['PROOF_CACHE'] = cache;
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, `html-to-image-${LIB_VERSION}.js`), 'window.htmlToImage={};');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const FAKE = 'window.htmlToImage={};';
    const srv = await startServer(dir, 0, { libSha: sha(FAKE) });
    const T = srv.token;
    try {
        const base = `http://127.0.0.1:${srv.port}`;
        assert.equal(readPort(dir), srv.port, '.port written');
        assert.deepEqual(readPortFile(dir), { port: srv.port, token: T }, '.port is "<port> <token>"');
        assert.match(T, /^[0-9a-f]{32}$/u, 'token is 16 random bytes in hex');
        assert.deepEqual(readPortFile(join(root, 'nothing')), { port: 0, token: '' }, 'missing .port reads as none');
        mkdirSync(join(root, 'oldfmt'));
        writeFileSync(join(root, 'oldfmt', '.port'), '4242\n');
        assert.deepEqual(readPortFile(join(root, 'oldfmt')), { port: 4242, token: '' }, 'old bare-port format still read');
        const post = (name: string, body: string | Buffer): Promise<Response> => fetch(`${base}/shot?name=${encodeURIComponent(name)}&t=${T}`, { method: 'POST', body });
        let r = await post('01-before', 'data:image/png;base64,' + png.toString('base64'));
        let j = await jsonOf(r);
        assert.deepEqual([r.status, j['ok'], j['bytes'], j['w'], j['h']], [200, true, png.length, 1, 1], 'data url saved');
        assert.ok(readFileSync(join(dir, '01-before.png')).equals(png), 'file bytes match');
        r = await post('01-after', png);
        assert.equal(r.status, 200, 'raw PNG accepted');
        assert.equal((await post('../x', png)).status, 400, 'traversal name rejected');
        assert.equal((await post('a/b', png)).status, 400, 'slash name rejected');
        assert.equal((await post('nul', png)).status, 400, 'device name rejected');
        assert.equal((await post('notpng', 'hello')).status, 400, 'non-PNG rejected');
        assert.equal(existsSync(join(root, 'x.png')), false, 'nothing written outside dir');
        const big = Buffer.concat([png, Buffer.alloc(MAX_BODY)]);
        let bigStatus: number;
        try {
            bigStatus = (await post('big', big)).status;
        } catch {
            // the server may reset the socket mid-upload
            bigStatus = 413;
        }
        assert.equal(bigStatus, 413, 'oversize body rejected');
        assert.equal(existsSync(join(dir, 'big.png')), false, 'oversize not written');
        const pre = await fetch(`${base}/shot?name=a`, { method: 'OPTIONS' });
        assert.equal(pre.status, 204, 'preflight answered');
        assert.equal(pre.headers.get('access-control-allow-private-network'), 'true', 'PNA header');
        assert.equal(pre.headers.get('access-control-allow-origin'), '*', 'CORS header');
        assert.equal(await (await fetch(`${base}/lib.js?t=${T}`)).text(), FAKE, 'lib.js from cache');
        assert.equal((await fetch(`${base}/stop`, { method: 'POST' })).status, 403, 'stop needs the header');
        assert.equal(await alive(srv.port, T), true, 'still alive after refused stop');

        // P1: token, Host, caps, atomic write, idle
        const rawGet = (path: string, host?: string): Promise<number | undefined> => new Promise<number | undefined>((ok, no) => {
            const q = http.request({ host: '127.0.0.1', port: srv.port, path, method: 'GET', headers: nonEmpty(host) ? { Host: host } : {} }, (res) => {
                res.resume();
                ok(res.statusCode);
            });
            q.on('error', no);
            q.end();
        });
        assert.equal((await fetch(`${base}/shot?name=nt`, { method: 'POST', body: png })).status, 403, '/shot without token refused');
        assert.equal((await fetch(`${base}/shot?name=nt&t=${'0'.repeat(32)}`, { method: 'POST', body: png })).status, 403, '/shot with wrong token refused');
        assert.equal((await fetch(`${base}/shot?name=nt&t=x`, { method: 'POST', body: png })).status, 403, '/shot with short token refused');
        assert.equal(existsSync(join(dir, 'nt.png')), false, 'refused shot not written');
        assert.equal((await fetch(`${base}/lib.js`)).status, 403, '/lib.js without token refused');
        assert.equal((await fetch(`${base}/ping`)).status, 403, '/ping without token reveals nothing');
        assert.equal((await fetch(`${base}/ping?t=${T}`)).status, 200, '/ping with token ok');
        assert.equal(await rawGet(`/ping?t=${T}`, `localhost:${srv.port}`), 200, 'Host localhost:<port> accepted');
        assert.equal(await rawGet(`/ping?t=${T}`, 'evil.example:' + srv.port), 403, 'foreign Host refused (DNS rebinding)');
        assert.equal(await rawGet(`/ping?t=${T}`, '127.0.0.1'), 403, 'Host without the port refused');
        assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'no temp file left after writes');
        const shotTo = (s: Receiver, name: string): Promise<number> => fetch(`http://127.0.0.1:${s.port}/shot?name=${name}&t=${s.token}`, { method: 'POST', body: png }).then((res) => res.status);
        const s2 = await startServer(join(root, 'caps'), 0, { maxFiles: 2 });
        try {
            assert.deepEqual([await shotTo(s2, 'a'), await shotTo(s2, 'b')], [200, 200], 'under the file cap');
            assert.equal(await shotTo(s2, 'c'), 413, 'file cap refuses a third image');
            assert.equal(await shotTo(s2, 'a'), 200, 'overwriting an existing name is not counted twice');
        } finally {
            s2.close();
        }
        const s3 = await startServer(join(root, 'bytes'), 0, { maxBytes: png.length * 2 - 1 });
        try {
            assert.deepEqual([await shotTo(s3, 'a'), await shotTo(s3, 'b')], [200, 413], 'byte cap refuses the image that would pass it');
        } finally {
            s3.close();
        }
        const s4 = await startServer(join(root, 'idle'), 0, { idleMs: 400 });
        let st4: number | string = 0;
        // unauthenticated pings must not keep it alive
        for (let i = 0; i < 25 && st4 !== 'down'; i++) {
            await sleep(100);
            st4 = await fetch(`http://127.0.0.1:${s4.port}/ping`).then((res) => res.status, () => 'down');
        }
        assert.equal(st4, 'down', 'only a valid shot refreshes the idle timer');
        s4.close();

        // P2: pinned library hash
        const cacheFile = join(cache, `html-to-image-${LIB_VERSION}.js`);
        writeFileSync(cacheFile, 'window.evil=1');
        r = await fetch(`${base}/lib.js?t=${T}`);
        assert.equal(r.status, 502, 'tampered cache answered 502');
        assert.equal(existsSync(cacheFile), false, 'tampered cache deleted');
        const evil = http.createServer((_q, a) => {
            a.end('window.evil=2');
        }).listen(0, '127.0.0.1');
        await new Promise<void>((ok) => {
            evil.once('listening', () => {
                ok();
            });
        });
        const s5 = await startServer(join(root, 'dl'), 0, { libSha: sha(FAKE), libUrl: `http://127.0.0.1:${portOf(evil) ?? 0}/x.js` });
        try {
            r = await fetch(`http://127.0.0.1:${s5.port}/lib.js?t=${s5.token}`);
            assert.equal(r.status, 502, 'download with the wrong hash answered 502');
            assert.equal(existsSync(cacheFile), false, 'bad download not cached');
        } finally {
            s5.close();
            evil.close();
            evil.closeAllConnections?.();
        }
        writeFileSync(cacheFile, FAKE);
        assert.equal(LIB_SHA, '0181b9a4ea3351540751b2e72b6baecb5c2297093fcb0bd2af94fc531cb0fbda', 'pinned hash constant');

        const sn = snippet(srv.port, '01-before', '#app', T);
        // parses as one expression
        assert.doesNotThrow(() => new Script(sn));
        assert.ok(sn.includes(`127.0.0.1:${srv.port}`) && sn.includes('"#app"'), 'snippet carries port and selector');
        assert.ok(sn.includes(`"${T}"`) && sn.includes("'&t='") && sn.includes("'/lib.js?t='"), 'snippet carries the token');
        // P4: a toPng that never settles still yields JSON (the 20 s timer is shortened to 10 ms here)
        const stub = (f: () => void, ms: number): NodeJS.Timeout => setTimeout(f, ms === 20000 ? 10 : ms);
        const sandbox = {
            setTimeout: stub, window: { htmlToImage: true }, document: { body: { parentElement: null } },
            htmlToImage: { toPng: (): Promise<never> => new Promise<never>(neverSettles) }, getComputedStyle: (): { backgroundColor: string } => ({ backgroundColor: 'transparent' }),
            devicePixelRatio: 1, innerWidth: 100, innerHeight: 100, scrollX: 0, scrollY: 0,
        };
        const pending: unknown = runInNewContext(snippet(srv.port, 'h', null, T), sandbox);
        const out: unknown = await Promise.race([pending, new Promise<string>((res) => {
            setTimeout(() => {
                res('HUNG');
            }, 3000);
        })]);
        assert.ok(String(out).includes('"ok":false') && String(out).includes('toPng timeout'), 'hung toPng gives a JSON error, got ' + String(out));
        assert.throws(() => snippet(1, '../x'), /bad name/u, 'snippet rejects bad name');

        const b1 = upsertBlock(dir, { title: 'Кнопка <script>alert(1)</script>', what: 'padding', files: 'a.vue, b.css', before: '01-before', after: '01-after', viewport: '1280x720', theme: 'dark' });
        const b2 = upsertBlock(dir, { title: 'Второй', note: 'CSP blocked the script' });
        assert.deepEqual([b1.id, b2.id], [1, 2], 'ids count up');
        const b2u = upsertBlock(dir, { id: 2, title: 'Второй (переделан)' });
        assert.equal(b2u['note'], 'CSP blocked the script', 'update keeps fields it was not given');
        assert.equal(readBlocks(dir).length, 2, 'update does not add a block');
        assert.throws(() => upsertBlock(dir, { id: 9, title: 'x' }), /no block 9/u, 'unknown id');

        // a torn line is skipped, not fatal; an update is written via temp + rename
        writeFileSync(join(dir, 'blocks.jsonl'), readFileSync(join(dir, 'blocks.jsonl'), 'utf8') + '{"id":3,"title":"cut\n');
        assert.equal(readBlocks(dir).length, 2, 'torn line skipped');
        assert.equal(upsertBlock(dir, { title: 'Третий' }).id, 3, 'block after a torn line works');
        assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'no temp left by upsert');
        const gb = { MSYSTEM: 'MINGW64', EXEPATH: 'C:/Program Files/Git/bin' };
        assert.equal(unmsys('C:/Program Files/Git/html/body', gb), '/html/body', 'msys undo used for selectors');
        const cli = (...a: string[]): SpawnSyncReturns<string> => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...a], { encoding: 'utf8', env: { ...process.env, ...gb } });
        cli('block', dir, '--title', 'T4', '--what', 'C:/Program Files/Git/settings кнопка');
        assert.equal(strOf(must(readBlocks(dir).find((b) => b['title'] === 'T4'), 'block T4'), 'what'), '/settings кнопка', 'block --what undone under Git Bash');

        assert.equal(upsertBlock(dir, { id: 1, box: ' 0,0,1,1 ; 0,0,1,1' })['box'], '0,0,1,1;0,0,1,1', '--box stored normalised');
        for (const bad of ['1,2,3', '5,5,1,9', 'a,b,c,d', '', '0,0,1,1;x']) {
            assert.throws(() => upsertBlock(dir, { id: 1, box: bad }), /--box must look like/u, `bad --box "${bad}" refused`);
        }
        upsertBlock(dir, { title: 'После без до', after: '01-after', what: '- как стало', note: '?: правка | до неё снимка нет' });
        const SIDE = 'Мой чат';
        assert.throws(() => buildReport(dir, {}), /--chat.*--chat-id/u, 'no chat named: error naming both flags');
        const noChat = cli('report', dir);
        assert.ok(noChat.status === 1 && /--chat/u.test(noChat.stderr) && /--chat-id/u.test(noChat.stderr), 'CLI without --chat: exit 1, both flags named');
        const plain = buildReport(dir, { title: 'T <b>x</b>', chat: SIDE });
        let html = readFileSync(plain.out, 'utf8');
        assert.equal(plain.out, join(dir, 'report.html'), 'default out is <dir>/report.html');
        assert.ok(html.includes(`Страницу сделал чат <b>«${SIDE}»</b>`), 'chat bar names the chat');
        assert.ok(html.includes('Блок 1. Кнопка') && html.includes('Блок 2. Второй') && html.includes('Блок 5. После без до'), 'a question per block');
        assert.ok(html.includes('src="data:image/png;base64,'), 'shots embedded');
        assert.ok(!/<img src="[^d]/u.test(html), 'no linked image');
        assert.ok(html.includes('class="ak-mk"') && html.includes('Как было') && html.includes('Как стало'), 'box mark and both captions');
        assert.ok(!html.includes('<script>alert(1)') && html.includes('&lt;script&gt;alert(1)') && html.includes('T <code>&lt;b&gt;</code>x<code>&lt;/b&gt;</code>'), 'title escaped, its tags code-spanned');
        assert.ok(html.includes('Принять') && html.includes('Переделать') && html.includes('высокая') && html.includes('средняя') && html.includes('низкая'), 'options and confidence levels');
        assert.ok(html.includes('средняя</span>: снимка «до» нет, ?: правка ¦ до неё снимка нет'), 'block 5: note in the option, | and leading ? made safe');
        assert.ok(html.includes('CSP blocked the script'), 'block without shots keeps its note');
        assert.ok(html.includes('Чем проверено') && html.includes('Пиксельная точность снимков: не доказано'), 'proof section with the fixed unproven line');
        assert.equal((html.match(/<article class="ak-q"/gu) ?? []).length, 5, 'exactly one question per block');
        assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').startsWith('# T `<b>`x`</b>`\n'), 'report.md written beside the shots');
        assert.ok(readFileSync(buildReport(dir, { title: 'T', chat: SIDE, account: 'dev2', out: join(root, 'acc.html') }).out, 'utf8').includes('аккаунт <b>dev2</b>'), 'chat bar names the account');
        assert.doesNotThrow(() => buildReport(dir, { title: 'Убрал <style> из письма, TODO {{name}}', chat: SIDE }), 'a title with <style>, TODO or {{ }} still builds');
        assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'no temp left by the report');
        const out2 = join(root, 'Desk', 'Тема.html');
        const viaCli = cli('report', dir, '--chat', SIDE, '--out', out2, '--inline');
        assert.ok(viaCli.status === 0 && existsSync(out2), `CLI report to --out, --inline accepted: ${viaCli.stderr}`);
        upsertBlock(dir, { id: 1, box: '0,0,2,2' });
        const off = buildReport(dir, { chat: SIDE });
        assert.ok(off.warn.some((w) => /does not fit 01-before\.png \(1x1\)/u.test(w)) && !readFileSync(join(dir, 'report.md'), 'utf8').includes('#box=0,0,2,2'), 'a box a shot cannot hold is left off it, with a warning');
        upsertBlock(dir, { id: 1, box: '0,0,1,1' });
        assert.equal(upsertBlock(dir, { id: 1, box: '0,0,1,1: текст 16 px ' })['box'], '0,0,1,1:текст 16 px', '--box keeps its label');
        assert.equal(upsertBlock(dir, { id: 1, dim: '1,0,1,1:1 px' })['dim'], '1,0,1,1:1 px', '--dim stored');
        for (const bad of ['1,0,1,1', '0,0,1,1:1 px', 'a', '1,0,1,1:x;y,']) {
            assert.throws(() => upsertBlock(dir, { id: 1, dim: bad }), /--dim must look like/u, `bad --dim "${bad}" refused`);
        }
        const ruled = buildReport(dir, { chat: SIDE });
        assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').includes('#box=0,0,1,1:текст 16 px&dim=1,0,1,1:1 px') && readFileSync(ruled.out, 'utf8').includes('ak-lab ak-lab-v'), 'box label and ruler reach the page');
        const tiny = buildReport(dir, { chat: SIDE, maxInline: 100 });
        assert.ok(tiny.warn.some((w) => w.includes('over')), 'a page past the size limit warns');
        const en = join(root, 'en');
        upsertBlock(en, { title: 'Button', what: 'padding', files: 'a.vue', before: '01-before', after: '01-after', viewport: '1280x720', theme: 'light' });
        copyFileSync(join(dir, '01-before.png'), join(en, '01-before.png'));
        copyFileSync(join(dir, '01-before.png'), join(en, '01-after.png'));
        html = readFileSync(buildReport(en, { chat: 'My chat', lang: 'en' }).out, 'utf8');
        assert.ok(html.includes('<html lang="en">') && html.includes('Block 1. Button') && html.includes('Accept') && html.includes('Redo') && html.includes('UI report') && html.includes('not proven'), 'lang en: fixed words in English');
        assert.ok(!/[а-яё]/iu.test(html.replace(/<(style|script)>[\s\S]*?<\/\1>/gu, '')), 'lang en: no Russian left outside style and script');
    } finally {
        assert.equal(await stopServer(dir), true, 'stop finds the port');
        assert.equal(await alive(srv.port, T), false, 'server is down');
        assert.equal(existsSync(join(dir, '.port')), false, '.port removed');
        rmSync(root, { recursive: true, force: true });
    }
    console.log('proof.mjs selftest done');
}

async function main(argv: string[]): Promise<string | undefined> {
    if (argv[0] === '--selftest') {
        await selftest();
        return undefined;
    }
    const [cmd, ...rest] = argv;
    const { pos, flags } = parseArgs(rest);
    const need = (n: number, what: string): string => {
        const v = pos[n];
        if (!nonEmpty(v)) {
            throw new Error(`usage: proof.mjs ${String(cmd)} ${what}`);
        }
        return v;
    };
    switch (cmd ?? '') {
        case 'serve': {
            const dir = need(0, '<dir> [--port 0]');
            const { port: old, token } = readPortFile(dir);
            if (await alive(old, token)) {
                console.log(`PORT=${old}`);
                return undefined;
            }
            const { port } = await startServer(dir, Number(flags['port'] ?? 0));
            console.log(`PORT=${port}`);
            return 'stay';
        }
        case 'snippet': {
            const dir = need(0, '<dir> <name> [css-selector]');
            const name = need(1, '<dir> <name> [css-selector]');
            const { port, token } = readPortFile(dir);
            if (!await alive(port, token)) {
                throw new Error(`no receiver running for ${dir}; run: proof.mjs serve ${dir}`);
            }
            console.log(snippet(port, name, unmsys(pos[2]), token));
            return undefined;
        }
        case 'block': {
            const text = (k: string): string | undefined => {
                const v = flagText(flags, k);
                return v === undefined ? undefined : unmsys(v);
            };
            const b = upsertBlock(need(0, '<dir> --title "..." [...]'), {
                id: flagText(flags, 'id'), title: text('title'), what: text('what'), files: flagText(flags, 'files'), before: flagText(flags, 'before'), after: flagText(flags, 'after'),
                viewport: flagText(flags, 'viewport'), theme: flagText(flags, 'theme'), note: text('note'), box: flagText(flags, 'box'), dim: flagText(flags, 'dim'),
            });
            console.log(JSON.stringify(b));
            return undefined;
        }
        case 'report': {
            let chat = flagText(flags, 'chat');
            let account = flagText(flags, 'account');
            const chatId = flagText(flags, 'chat-id');
            if (nonEmpty(chatId)) {
                const { desktopSessions } = await sibling('../unfinished/chats.mjs', isChats);
                const me = desktopSessions().find((s) => s.id === chatId);
                if (!nonEmpty(chat)) {
                    chat = me?.title ?? '';
                }
                if (!nonEmpty(account)) {
                    account = me?.account ?? '';
                }
                if (chat === '') {
                    throw new Error(`no Desktop title found for session ${chatId}: pass --chat "<title as in the sidebar>"`);
                }
            }
            const r = buildReport(need(0, '<dir> (--chat "<sidebar title>" | --chat-id <session id>) [--account <name>] [--title ..] [--out file] [--lang en]'), { title: flagText(flags, 'title'), out: flagText(flags, 'out'), chat, account, lang: flagText(flags, 'lang') });
            for (const w of r.warn) {
                console.error(`warning: ${w}`);
            }
            console.log(`${r.out} (${r.blocks} blocks, ${(r.bytes / 1024).toFixed(0)} KB)`);
            return undefined;
        }
        case 'stop': {
            console.log(await stopServer(need(0, '<dir>')) ? 'stopped' : 'nothing running');
            return undefined;
        }
        default:
            console.error('usage: node proof.mjs serve|snippet|block|report|stop <dir> ... | --selftest');
            return process.exit(2);
    }
}

if (nonEmpty(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).then((stay) => {
        if (stay !== 'stay') {
            process.exit(0);
        }
    }, (e: unknown) => {
        console.error(e instanceof Error && e.stack?.includes('AssertionError') === true ? e.stack : `error: ${messageOf(e)}`);
        process.exit(1);
    });
}
