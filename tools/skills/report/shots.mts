#!/usr/bin/env node
// shots.mts - before/after screenshots of UI work as a numbered report page (rendered by the report skill), without the images entering
// the model's context. The browser pane renders the page to PNG with html-to-image and POSTs it to a tiny
// local receiver; only a small JSON line comes back to the model.
//
//   node shots.mts serve <dir> [--port 0]        receiver on 127.0.0.1; prints PORT=<n>, writes <dir>/.port ("<port> <token>")
//   node shots.mts snippet <dir> <name> [css-selector]   one JS expression for the pane's javascript_tool
//   node shots.mts block <dir> --title "..." [--what ".."] [--files a,b] [--before n] [--after n]
//                              [--viewport WxH] [--theme light|dark] [--note ".."] [--box x1,y1,x2,y2[:label][;..]] [--scale 2] [--id N]
//   node shots.mts report <dir> (--chat "<sidebar title>" | --chat-id <session id>) [--title ".."] [--lead "one line"] [--out <dir>/report.html]
//                              [--lang en]    (renders <dir>/report.md with the report skill; --inline is a no-op)
//   node shots.mts baseline <dir> --ref <commit> [--repo <path>] [--at <pw-folder>]   git worktree at the commit before the change; --remove deletes it safely
//   node shots.mts stop <dir>
//   node shots.mts --selftest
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
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, statSync, mkdtempSync, readdirSync, copyFileSync, symlinkSync } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { runInNewContext, Script } from 'node:vm';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { unmsys } from '../lib/msys.mts';
import { build } from './report.mts';
import { CROP_MIN_W, crc32 as crc32png, cropPng, cropRect, decodeRaw, encodeRaw, shiftMarks } from './crop.mts';
import { addBaseline, removeBaseline, removeTree } from './baseline.mts';
import { deflateSync } from 'node:zlib';

type Raw = Record<string, unknown>;
const isRec = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (s: string | null | undefined): s is string => s !== null && s !== undefined && s !== '';
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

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
        // The density the pane rendered at (PNG px per CSS px) rides along: the report tells the shell so a 2x shot is not drawn twice as big.
        const dpr = Number(url.searchParams.get('dpr'));
        const dprFile = resolve(dir, `${name}.dpr`);
        if (Number.isFinite(dpr) && dpr > 0 && dpr <= 4) {
            writeFileSync(dprFile, String(dpr));
        } else {
            rmSync(dprFile, { force: true });
        }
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
        `const j=await W(fetch(P+'/shot?name='+encodeURIComponent(N)+'&dpr='+o.pixelRatio+'&t='+encodeURIComponent(T),{method:'POST',body:d}).then(r=>r.json()),'upload timeout 20s');` +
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

// image pixels "x1,y1,x2,y2[:label][;…]"; report.mts checks them against the PNG size when it renders
const MARK_RE = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?::([^;&#()[\]]+))?$/u;
interface Mark { n: [number, number, number, number]; t: string }
const marks = (s: string): (Mark | null)[] => s.split(';').map((x) => x.trim()).filter(Boolean).map((x): Mark | null => {
    const m = MARK_RE.exec(x);
    return m === null ? null : { n: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])], t: (m[5] ?? '').trim() };
});
const markText = (list: Mark[]): string => list.map(({ n, t }) => n.join(',') + (t === '' ? '' : `:${t}`)).join(';');
const real = (list: (Mark | null)[]): Mark[] => list.filter((m): m is Mark => m !== null);
export function parseBox(s: string): string {
    const rects = marks(s);
    if (rects.length === 0 || rects.some((b) => b === null || b.n[0] >= b.n[2] || b.n[1] >= b.n[3])) {
        throw new Error('--box must look like x1,y1,x2,y2[:label][;x1,y1,x2,y2] in image pixels, with x1<x2 and y1<y2');
    }
    return markText(real(rects));
}
// report.mts refuses #dim, #pad and #gap on a shot (2026-12-10): the page draws only boxes
function goneMark(flag: string): Error {
    return new Error(`--${flag} is gone: the page draws only boxes; mark the spot with --box x1,y1,x2,y2[:label]`);
}

interface BlockOpts {
    id?: number | string | undefined; title?: string | undefined; what?: string | undefined; files?: string | undefined; before?: string | undefined;
    after?: string | undefined; viewport?: string | undefined; theme?: string | undefined; note?: string | undefined; box?: string | undefined; dim?: string | undefined; pad?: string | undefined; gap?: string | undefined; scale?: string | undefined;
}
export function upsertBlock(dir: string, o: BlockOpts): Block {
    mkdirSync(resolve(dir), { recursive: true });
    const blocks = readBlocks(dir);
    // Only what was given, in this order; box is parsed here, before any other check; the dropped dim, pad and gap fail first.
    const fields: Raw = {};
    for (const flag of ['dim', 'pad', 'gap'] as const) {
        if (o[flag] !== undefined) {
            throw goneMark(flag);
        }
    }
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
    if (o.scale !== undefined) {
        const n = Number(o.scale);
        if (!Number.isFinite(n) || n <= 0 || n > 4) {
            throw new Error('--scale must be a number above 0 and up to 4 (PNG pixels per CSS pixel)');
        }
        fields['scale'] = n;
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
    title: string; before: string; after: string; block: string; accept: string; redo: string;
    lead: (n: number) => string; acceptWhat: string; redoWhat: string; redoSure: string;
    hi: string; mid: string; lo: string; pair: string; win: (v: string) => string; theme: (t: string) => string;
    noBefore: string; noAfter: string; noShots: string;
    proof: string; shotsBy: (v: string | undefined, t: string | undefined) => string;
    unBefore: string; unAfter: string; unNone: string; pixels: string;
}
const WORDS_RU: Words = {
    title: 'Отчёт по UI', before: 'Было', after: 'Стало', block: 'Блок', accept: 'Оставить так', redo: 'Вернуть как было',
    lead: (n) => `Правок: ${n}. По каждой — оставить как стало или вернуть как было.`,
    acceptWhat: 'Новый вид остаётся.', redoWhat: 'Чат вернёт прежний вид.', redoSure: 'прежний вид на снимке «было»',
    hi: 'высокая', mid: 'средняя', lo: 'низкая', pair: 'снимки до и после правки', win: (v) => ` в одном окне ${v}`, theme: (t) => `тема ${t}`,
    noBefore: 'снимка «до» нет', noAfter: 'снимка «после» нет', noShots: 'снимков нет',
    proof: 'Чем проверено', shotsBy: (v, t) => `снимки сделаны через html-to-image${nonEmpty(v) ? `, окно ${v}` : ''}${nonEmpty(t) ? `, тема ${t}` : ''}`,
    unBefore: 'снимок «до» не сделан, сравнение с прежним видом не доказано', unAfter: 'снимок «после» не сделан, результат не доказан снимком',
    unNone: 'снимков нет, на экране это не доказано',
    pixels: 'Пиксельная точность снимков: не доказано — это перерисовка страницы html-to-image, не снимок экрана',
};
const WORDS_EN: Words = {
    title: 'UI report', before: 'Before', after: 'After', block: 'Block', accept: 'Keep it', redo: 'Revert',
    lead: (n) => `Changes: ${n}. For each, keep it as it is now or revert it.`,
    acceptWhat: 'The new look stays.', redoWhat: 'The chat restores the old look.', redoSure: 'the old look is the before shot',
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
// an image's alt text sits between [ ] and the "no before shot" form is `![alt](-)`
const altText = (s: string | undefined): string => oneLine(s).replace(/[[\]()]/gu, ' ').replace(/\s+/gu, ' ').trim();
const optText = (s: string | undefined): string => oneLine(s).replace(/\|/gu, '¦');
// The title is page prose, which the renderer checks for raw HTML and template leftovers: code-span those words.
const titleText = (s: string | undefined): string => oneLine(s).replace(/`/gu, "'").replace(/<[^>]*>|\{\{|\}\}|\[\[|\bTODO\b|\bTBD\b/gu, (m) => `\`${m}\``);

function atomicWrite(file: string, data: string): void {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, file);
}

interface ReportOpts { lead?: string | undefined; title?: string | undefined; out?: string | undefined; chat?: string | undefined; account?: string | undefined; lang?: string | undefined; maxInline?: number; titles?: readonly string[] | undefined }
export function buildReport(dirArg: string, { title, lead, out: outArg, chat, account = '', lang = 'ru', maxInline = MAX_INLINE, titles }: ReportOpts = {}):{ out: string; bytes: number; blocks: number; warn: string[] } {
    if (!nonEmpty(chat)) {
        throw new Error('the report must name the chat that made it: pass --chat "<title as in the sidebar>" or --chat-id <session id>');
    }
    const W = lang === 'en' ? WORDS_EN : WORDS_RU;
    const dir = resolve(dirArg);
    const out = resolve(nonEmpty(outArg) ? outArg : join(dir, 'report.html'));
    const warn: string[] = [];
    const blocks = readBlocks(dir);
    if (blocks.length === 0) {
        throw new Error(`no blocks in ${dir}: add one with shots.mts block first`);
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
        const markSrc: [string, string | undefined][] = [['box', box]];
        const what = strOf(b, 'what');
        const note0 = strOf(b, 'note');
        const viewport = strOf(b, 'viewport');
        const theme = strOf(b, 'theme');
        const hasB = hasShot(before);
        const hasA = hasShot(after);
        // Both shots are cut to one rectangle around the marks, so the text stays readable at half the page width
        // (a whole 1440-wide viewport shows ~7 px text); the full shots stay in the dir.
        const present: [string, string][] = [];
        if (hasB && before !== undefined) {
            present.push(['before', before]);
        }
        if (hasA && after !== undefined) {
            present.push(['after', after]);
        }
        const sizes = present.map(([, n]) => {
            const png = readFileSync(join(dir, `${n}.png`));
            return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
        });
        const markNums = markSrc.map(([, v]) => v).filter(nonEmpty).flatMap((v) => v.split(';').map((r) => (r.split(':')[0] ?? '').split(',').map(Number)));
        const rect = sizes.length === 0 ? null : cropRect(markNums, Math.min(...sizes.map((z) => z.w)), Math.min(...sizes.map((z) => z.h)));
        // A shot taken by selector can grow after the edit: a box goes only on the shots it fits inside.
        // PNG px per CSS px of a shot: what the snippet recorded, else the block's --scale, else 1
        const scaleOf = (name: string): number => {
            const side = join(dir, `${name}.dpr`);
            const n = existsSync(side) ? Number(readFileSync(side, 'utf8')) : Number(b['scale'] ?? 1);
            return Number.isFinite(n) && n > 0 ? n : 1;
        };
        const shotMd = (role: string, caption: string, name: string): string => {
            let file = `${name}.png`;
            let cand = markSrc;
            let png: Buffer = readFileSync(join(dir, file));
            const cut = rect === null ? null : cropPng(png, rect);
            if (rect !== null && cut !== null) {
                file = `crop-${b.id}-${role}.png`;
                writeFileSync(join(dir, file), cut);
                png = cut;
                cand = markSrc.map(([k, v]): [string, string | undefined] => [k, nonEmpty(v) ? shiftMarks(v, rect) : v]);
            }
            const w = png.readUInt32BE(16);
            const h = png.readUInt32BE(20);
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
            const frag = parts.map(([k, v]) => `${k}=${v}`);
            const dpr = scaleOf(name);
            if (dpr !== 1) {
                frag.push(`dpr=${Number(dpr.toFixed(2))}`);
            }
            return `![${caption}](${file}${frag.length > 0 ? `#${frag.join('&')}` : ''})`;
        };
        const beforeMd = hasB && before !== undefined ? shotMd('before', W.before, before) : '';
        const afterMd = hasA && after !== undefined ? shotMd('after', W.after, after) : '';
        const ctx = nonEmpty(what) ? oneLine(what).replace(/[.!?]?$/u, '.') : '';
        if (hasA && !hasB) {
            warn.push(`block ${b.id}: no "before" shot. Build the old state and shoot it (SKILL.md, "The baseline"); a note is for a state that cannot run at all`);
        }
        const note = nonEmpty(note0) ? optText(note0) : '';
        ask.push(`? ${W.block} ${b.id}. ${oneLine(strOf(b, 'title'))}`);
        if (ctx !== '') {
            ask.push(ctxText(ctx));
        }
        // The old look is the question\'s own shot and the new one sits under the option that keeps it. With no old look the
        // question carries the report shell's "no before shot" form, `![why](-)`, so the page says it out loud.
        const noBefore = hasA && !hasB;
        if (note !== '' && !noBefore) {
            ask.push(ctxText(note0));
        }
        if (hasB) {
            ask.push(beforeMd);
        } else if (noBefore) {
            ask.push(`![${altText(nonEmpty(note0) ? note0 : W.unBefore)}](-)`);
        }
        let sure: string;
        let bad: string | undefined;
        let shotsBy: string | undefined;
        if (hasB && hasA) {
            sure = `${W.hi}: ${W.pair}${nonEmpty(viewport) ? W.win(viewport) : ''}${nonEmpty(theme) ? `, ${W.theme(theme)}` : ''}`;
            shotsBy = W.shotsBy(viewport, theme);
        } else if (hasA) {
            sure = `${W.mid}: ${W.noBefore}`;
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
        ask.push(`* ${W.accept} | ${W.acceptWhat} | ${sure}`);
        if (hasA && afterMd !== '') {
            ask.push(`  ${afterMd}`);
        }
        // Both options are rated: a level on the kept change alone was refused (owner, 2026-12-21, report.mts EMPTY_WHY).
        ask.push(`- ${W.redo} | ${W.redoWhat} | ${hasB ? `${W.hi}: ${W.redoSure}` : `${W.lo}: ${W.noBefore}`}`, '');
        proof.push(`- ${W.block} ${b.id}: ${[shotsBy, bad].filter(nonEmpty).join('; ')}.`);
    }
    const md = `# ${titleText(title) || W.title}\n\n${nonEmpty(lead) ? oneLine(lead) : W.lead(blocks.length)}\n\n\`\`\`ask\n${ask.join('\n')}\`\`\`\n\n## ${W.proof}\n\n${proof.join('\n')}\n- ${W.pixels}.\n`;
    atomicWrite(join(dir, 'report.md'), md);
    const r = build(md, dir, { chat, account, titles });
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
        if (a === '--inline' || a === '--remove') {
            flags[a.slice(2)] = true;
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
// A flag that carries a text (all but the bare --inline and --remove).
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

// A PNG written with every filter type, cropped, must give back exactly the pixels of the source region.
// The page is a runtime (page.js) over a meta blob, the ask blocks as text/plain sources and the folded rest; the cards are drawn in the browser (report.mts build()).
function pageParts(html: string): { meta: Raw; ask: string; chat: string; account: string; rest: string; outside: string } {
    const metaText = must(/<script type="application\/json" id="meta">([\s\S]*?)<\/script>/u.exec(html)?.[1], 'meta blob');
    const meta: unknown = JSON.parse(metaText);
    assert.ok(isRec(meta), 'meta blob is an object');
    // the runtime script after #rest quotes this very markup, so only the head of the page is searched
    const ask = [...html.slice(0, html.indexOf('<div id="rest">')).matchAll(/<script type="text\/plain" class="ask-src">([\s\S]*?)<\/script>/gu)].map((m) => (m[1] ?? '').replace(/<\\([/!])/gu, '<$1')).join('\n');
    const attr = (k: string): string => must(new RegExp(`<body [^>]*data-${k}="([^"]*)"`, 'u').exec(html)?.[1], `body data-${k}`);
    return {
        meta, ask, chat: attr('chat'), account: attr('account'),
        rest: must(/<div id="rest">([\s\S]*?)<\/div>\n<script>/u.exec(html)?.[1], 'rest'),
        outside: html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gu, ''),
    };
}

function cropSelftest(root: string): void {
    const W = 40;
    const H = 30;
    const px = (x: number, y: number, c: number): number => (x * 7 + y * 13 + c * 61 + ((x * y) % 5) * 29) & 0xff;
    const img = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            for (let c = 0; c < 3; c++) {
                img[(y * W + x) * 3 + c] = px(x, y, c);
            }
        }
    }
    // an independent encoder: row filter `type` applied the way the PNG spec writes it
    const filtered = (type: number): Buffer => {
        const stride = W * 3;
        const rows = Buffer.alloc((stride + 1) * H);
        for (let y = 0; y < H; y++) {
            rows[y * (stride + 1)] = type;
            for (let i = 0; i < stride; i++) {
                const x = img[y * stride + i] ?? 0;
                const a = i >= 3 ? img[y * stride + i - 3] ?? 0 : 0;
                const b = y > 0 ? img[(y - 1) * stride + i] ?? 0 : 0;
                const c = i >= 3 && y > 0 ? img[(y - 1) * stride + i - 3] ?? 0 : 0;
                const p = a + b - c;
                const pa = Math.abs(p - a);
                const pb = Math.abs(p - b);
                const pc = Math.abs(p - c);
                const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type] ?? 0;
                rows[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
            }
        }
        return rows;
    };
    for (let type = 0; type < 5; type++) {
        const full = encodeRaw({ w: W, h: H, colorType: 2, ch: 3, pix: img });
        const idatAt = full.indexOf('IDAT', 8, 'latin1') - 4;
        const idat = deflateSync(filtered(type));
        const head = Buffer.alloc(8);
        head.writeUInt32BE(idat.length, 0);
        head.write('IDAT', 4, 'latin1');
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32png(Buffer.concat([head.subarray(4), idat])), 0);
        const png = Buffer.concat([full.subarray(0, idatAt), head, idat, crc, full.subarray(idatAt + 12 + full.readUInt32BE(idatAt))]);
        const back = decodeRaw(cropPng(png, { x: 5, y: 4, w: 20, h: 12 }) ?? Buffer.alloc(0));
        assert.ok(back !== null && back.w === 20 && back.h === 12, `filter ${type}: cropped size`);
        for (let y = 0; y < 12; y++) {
            for (let x = 0; x < 20; x++) {
                for (let c = 0; c < 3; c++) {
                    assert.equal(back?.pix[(y * 20 + x) * 3 + c], px(x + 5, y + 4, c), `filter ${type}: pixel ${x},${y},${c}`);
                }
            }
        }
    }
    assert.equal(cropPng(encodeRaw({ w: 4, h: 4, colorType: 2, ch: 3, pix: Buffer.alloc(48) }), { x: 2, y: 2, w: 4, h: 4 }), null, 'a rect outside the shot: no crop');
    assert.deepEqual(cropRect([[700, 400, 800, 450]], 1440, 900), { x: 510, y: 290, w: CROP_MIN_W, h: 270 }, 'padded, grown to the minimum around the box centre');
    assert.deepEqual(cropRect([[0, 0, 100, 50]], 1440, 900), { x: 0, y: 0, w: CROP_MIN_W, h: 270 }, 'a box at the corner keeps the minimum size inside the shot');
    assert.equal(cropRect([[0, 0, 1400, 880]], 1440, 900), null, 'a box that is most of the shot: no crop');
    assert.equal(cropRect([[0, 0, 2000, 10]], 1440, 900), null, 'a box outside the shot: no crop');
    assert.equal(cropRect([], 1440, 900), null, 'no marks: no crop');
    assert.equal(shiftMarks('460,290,500,300:a: b;470,295,470,310:12 px', { x: 460, y: 290, w: 480, h: 270 }), '0,0,40,10:a: b;10,5,10,20:12 px', 'marks move to the crop origin, labels intact');

    // a block with a box on a big shot: both shots cropped alike, the box shifted, the full shots kept
    const dir = join(root, 'cropblock');
    mkdirSync(dir);
    const big = encodeRaw({ w: 1440, h: 900, colorType: 2, ch: 3, pix: Buffer.alloc(1440 * 900 * 3, 200) });
    writeFileSync(join(dir, '01-before.png'), big);
    // the report refuses a pair under 1 % apart, so the after shot changes a patch: 1.5 % of the whole shot
    const changed = Buffer.alloc(1440 * 900 * 3, 200);
    for (let y = 350; y < 450; y++) changed.fill(60, (y * 1440 + 600) * 3, (y * 1440 + 800) * 3);
    writeFileSync(join(dir, '01-after.png'), encodeRaw({ w: 1440, h: 900, colorType: 2, ch: 3, pix: changed }));
    upsertBlock(dir, { title: 'Кнопка', what: 'отступ 12 px', files: 'a.vue', before: '01-before', after: '01-after', box: '700,400,800,450:отступ' });
    buildReport(dir, { chat: 'Чат' });
    const md = readFileSync(join(dir, 'report.md'), 'utf8');
    assert.ok(md.includes('![Было](crop-1-before.png#box=190,110,290,160:отступ)') && md.includes('  ![Стало](crop-1-after.png#box=190,110,290,160:отступ)'), 'cropped shots, box shifted to the crop');
    const at = (t: string): number => md.indexOf(t);
    assert.ok(!md.includes('a.vue') && at('![Было]') < at('* Оставить так') && at('* Оставить так') < at('![Стало]') && at('![Стало]') < at('- Вернуть как было'), 'files stay out of the page; Было in the question, Стало under the keeping option');
    assert.ok(existsSync(join(dir, '01-before.png')) && decodeRaw(readFileSync(join(dir, 'crop-1-before.png')))?.w === CROP_MIN_W, 'full shot kept, crop is the minimum wide');

    // density: a shot taken at 2x (sidecar from the snippet) or a block --scale gets dpr in its fragment, crop shots too; 1x gets none
    writeFileSync(join(dir, '01-before.dpr'), '2');
    writeFileSync(join(dir, '01-after.dpr'), '2');
    upsertBlock(dir, { title: 'Без рамки', before: '01-before', after: '01-after', scale: '1.5' });
    buildReport(dir, { chat: 'Чат' });
    const md2 = readFileSync(join(dir, 'report.md'), 'utf8');
    assert.ok(md2.includes('![Было](crop-1-before.png#box=190,110,290,160:отступ&dpr=2)') && md2.includes('  ![Стало](crop-1-after.png#box=190,110,290,160:отступ&dpr=2)'), 'dpr from the sidecar after the marks, marks still in PNG pixels');
    assert.ok(md2.includes('![Было](01-before.png#dpr=2)'), 'no marks: the fragment is just dpr (a sidecar beats --scale)');
    rmSync(join(dir, '01-before.dpr'));
    buildReport(dir, { chat: 'Чат' });
    assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').includes('![Было](01-before.png#dpr=1.5)'), 'block --scale is the fallback');
    assert.throws(() => upsertBlock(dir, { id: 2, scale: '0' }), /--scale must be/u, 'bad --scale refused');

    // a box with a size in its label is carried through the crop like any box
    upsertBlock(dir, { title: 'Отступы', before: '01-before', after: '01-after', box: '700,400,724,450:24 px' });
    buildReport(dir, { chat: 'Чат' });
    const md3 = readFileSync(join(dir, 'report.md'), 'utf8');
    assert.ok(md3.includes('![Было](crop-3-before.png#box=228,110,252,160:24 px)') && md3.includes('  ![Стало](crop-3-after.png#box=228,110,252,160:24 px&dpr=2)'), 'box with a size label shifted to the crop and emitted');
    for (const bad of ['1,2,3', '5,5,1,9', '']) {
        assert.throws(() => upsertBlock(dir, { id: 3, box: bad }), /--box must look like/u, `bad --box "${bad}" refused`);
    }
    for (const flag of ['dim', 'pad', 'gap'] as const) {
        assert.throws(() => upsertBlock(dir, { id: 3, [flag]: '700,400,724,450:24 px' }), new RegExp(`--${flag} is gone.*--box`, 'u'), `--${flag} refused, --box named`);
    }
    assert.ok(/^Правок: 3\. /mu.test(md3) && !/слева|справа/iu.test(md3.split('```ask')[0] ?? ''), 'the lead says the count and what is asked, nothing the halves already show');
    assert.ok(readFileSync(buildReport(dir, { chat: 'Чат', lead: 'Карточки:   отступы\nи цвет' }).out, 'utf8').includes('Карточки: отступы и цвет'), '--lead replaces the default lead, on one line');

    // safe removal: a junction inside the tree must not take its target with it
    const keep = join(root, 'keep');
    mkdirSync(keep);
    writeFileSync(join(keep, 'real.txt'), 'x');
    const wt = join(root, 'pw-test');
    mkdirSync(join(wt, 'frontend'), { recursive: true });
    symlinkSync(keep, join(wt, 'frontend', 'node_modules'), 'junction');
    removeTree(wt);
    assert.ok(!existsSync(wt) && existsSync(join(keep, 'real.txt')), 'removeTree unlinks the junction and leaves its target');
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
        const j = await jsonOf(r);
        assert.deepEqual([r.status, j['ok'], j['bytes'], j['w'], j['h']], [200, true, png.length, 1, 1], 'data url saved');
        assert.ok(readFileSync(join(dir, '01-before.png')).equals(png), 'file bytes match');
        assert.equal(existsSync(join(dir, '01-before.dpr')), false, 'no dpr sent: no sidecar');
        await fetch(`${base}/shot?name=dp&dpr=2&t=${T}`, { method: 'POST', body: png });
        assert.equal(readFileSync(join(dir, 'dp.dpr'), 'utf8'), '2', 'dpr=2 recorded beside the shot');
        await fetch(`${base}/shot?name=dp&dpr=9&t=${T}`, { method: 'POST', body: png });
        assert.equal(existsSync(join(dir, 'dp.dpr')), false, 'an out-of-range dpr on a re-shot drops the stale sidecar');
        rmSync(join(dir, 'dp.png'));
        // another colour: the report refuses a before and after that are the same picture
        r = await post('01-after', encodeRaw({ w: 1, h: 1, colorType: 2, ch: 3, pix: Buffer.from([0, 0, 0]) }));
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
        const cli = (...a: string[]): SpawnSyncReturns<string> => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...a], { encoding: 'utf8', env: { ...process.env, ...gb, HISTORY_PROFILES_DIR: join(dir, 'no-profiles') } });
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
        const pg = pageParts(html);
        assert.equal(pg.chat, SIDE, 'chat bar names the chat');
        assert.deepEqual(pg.ask.split('\n').filter((l) => l.startsWith('? ')).map((l) => l.slice(2, 10)), ['Блок 1. ', 'Блок 2. ', 'Блок 3. ', 'Блок 4. ', 'Блок 5. '], 'exactly one question per block');
        assert.ok(pg.ask.includes('? Блок 1. Кнопка') && pg.ask.includes('? Блок 2. Второй') && pg.ask.includes('? Блок 5. После без до'), 'a question per block, titled');
        const media = Object.values(isRec(pg.meta['media']) ? pg.meta['media'] : {});
        assert.ok(media.length > 0 && media.every((v) => typeof v === 'string' && v.startsWith('data:image/png;base64,')), 'shots embedded');
        assert.ok(!/<img\b[^>]*src="(?!data:)/u.test(pg.outside), 'no linked image');
        assert.ok(pg.ask.includes('![Было](01-before.png#box=0,0,1,1;0,0,1,1)') && pg.ask.includes('![Стало](01-after.png'), 'box mark and both captions');
        assert.ok(!html.includes('alert(1)</script>') && pg.ask.includes('alert(1)</script>') && pg.meta['doc'] === 'T <b>x</b>' && pg.outside.includes('&lt;b&gt;x&lt;/b&gt;'), 'title: a </script> inside a question cannot end its source, the page title is escaped, its tags code-spanned in report.md');
        assert.ok(pg.ask.includes('* Оставить так') && pg.ask.includes('- Вернуть как было') && pg.ask.includes('высокая') && pg.ask.includes('средняя') && pg.ask.includes('низкая'), 'options and confidence levels');
        assert.ok(pg.ask.includes('| средняя: снимка «до» нет') && readFileSync(join(dir, 'report.md'), 'utf8').includes('![?: правка | до неё снимка нет](-)\n'), 'block 5: no before shot: the note is the why of the question\'s own ![why](-), its after shot under the option');
        assert.ok(pg.ask.includes('CSP blocked the script'), 'block without shots keeps its note');
        assert.ok(pg.rest.includes('How it was checked') && pg.rest.includes('Пиксельная точность снимков: не доказано') && pg.rest.includes('data-un="not proven"'), 'proof section with the fixed unproven line');
        assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').startsWith('# T `<b>`x`</b>`\n'), 'report.md written beside the shots');
        const withAccount = pageParts(readFileSync(buildReport(dir, { title: 'T', chat: SIDE, account: 'dev2', out: join(root, 'acc.html') }).out, 'utf8'));
        assert.equal(withAccount.account, 'dev2', 'chat bar names the account');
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
        const labelled = buildReport(dir, { chat: SIDE });
        assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').includes('#box=0,0,1,1:текст 16 px') && readFileSync(labelled.out, 'utf8').includes('текст 16 px'), 'box label reaches report.md and the page');
        const tiny = buildReport(dir, { chat: SIDE, maxInline: 100 });
        assert.ok(tiny.warn.some((w) => w.includes('over')), 'a page past the size limit warns');
        const en = join(root, 'en');
        upsertBlock(en, { title: 'Button', what: 'padding', files: 'a.vue', before: '01-before', after: '01-after', viewport: '1280x720', theme: 'light' });
        copyFileSync(join(dir, '01-before.png'), join(en, '01-before.png'));
        copyFileSync(join(dir, '01-after.png'), join(en, '01-after.png'));
        html = readFileSync(buildReport(en, { chat: 'My chat', lang: 'en' }).out, 'utf8');
        const en2 = pageParts(html);
        assert.ok(en2.ask.includes('? Block 1. Button') && en2.ask.includes('* Keep it') && en2.ask.includes('- Revert') && en2.ask.includes('| high: before and after shots') && readFileSync(join(en, 'report.md'), 'utf8').startsWith('# UI report\n') && en2.rest.includes('not proven'), 'lang en: fixed words in English');
        assert.ok(!/[а-яё]/iu.test(en2.outside) && !/[а-яё]/iu.test(en2.ask), 'lang en: no Russian left outside style, script and meta');
        cropSelftest(root);
    } finally {
        assert.equal(await stopServer(dir), true, 'stop finds the port');
        assert.equal(await alive(srv.port, T), false, 'server is down');
        assert.equal(existsSync(join(dir, '.port')), false, '.port removed');
        rmSync(root, { recursive: true, force: true });
    }
    console.log('shots.mts selftest done');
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
            throw new Error(`usage: shots.mts ${String(cmd)} ${what}`);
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
                throw new Error(`no receiver running for ${dir}; run: shots.mts serve ${dir}`);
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
                viewport: flagText(flags, 'viewport'), theme: flagText(flags, 'theme'), note: text('note'), box: flagText(flags, 'box'), dim: flagText(flags, 'dim'), pad: flagText(flags, 'pad'), gap: flagText(flags, 'gap'), scale: flagText(flags, 'scale'),
            });
            console.log(JSON.stringify(b));
            return undefined;
        }
        case 'report': {
            let chat = flagText(flags, 'chat');
            let account = flagText(flags, 'account');
            const chatId = flagText(flags, 'chat-id');
            const { desktopSessions } = await import('../unfinished/chats.mts');
            const sessions = desktopSessions();
            const titles = sessions.flatMap((s) => (s.title === null ? [] : [s.title]));
            if (nonEmpty(chatId)) {
                const me = sessions.find((s) => s.id === chatId);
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
            const r = buildReport(need(0, '<dir> (--chat "<sidebar title>" | --chat-id <session id>) [--account <name>] [--title ..] [--out file] [--lang en]'), { title: flagText(flags, 'title'), lead: flagText(flags, 'lead'), out: flagText(flags, 'out'), chat, account, lang: flagText(flags, 'lang'), titles });
            for (const w of r.warn) {
                console.error(`warning: ${w}`);
            }
            console.log(`${r.out} (${r.blocks} blocks, ${(r.bytes / 1024).toFixed(0)} KB)`);
            return undefined;
        }
        case 'baseline': {
            const dir = need(0, '<dir> --ref <commit> [--repo <path>] [--at <pw-folder>] | <dir> --remove');
            if (flags['remove'] !== undefined) {
                console.log(`removed ${removeBaseline(dir)}`);
                return undefined;
            }
            const ref = flagText(flags, 'ref');
            if (!nonEmpty(ref)) {
                throw new Error('baseline needs --ref <commit> (the commit before the change; HEAD for an uncommitted edit)');
            }
            const rec = addBaseline(dir, ref, flagText(flags, 'repo'), flagText(flags, 'at'));
            console.log(`BASELINE=${rec.path} (${rec.sha.slice(0, 10)})
next: install or link the dependencies there, start the project's dev server from that folder on its own port, shoot with the same viewport, theme and data as the after-shot;
when done: shots.mts baseline ${dir} --remove (it unlinks node_modules junctions first, never rm -rf the folder)`);
            return undefined;
        }
        case 'stop': {
            console.log(await stopServer(need(0, '<dir>')) ? 'stopped' : 'nothing running');
            return undefined;
        }
        default:
            console.error('usage: node shots.mts serve|snippet|block|report|baseline|stop <dir> ... | --selftest');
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
