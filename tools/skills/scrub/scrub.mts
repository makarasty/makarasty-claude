#!/usr/bin/env node
// scrub.mts - censors pasted secrets (API keys, tokens, passwords, private keys) in the Claude Code transcripts on
// this machine, in place, with same-length runs of '*'. Default is a dry run that prints counts, never a value.
//
//   node scrub.mts [--apply] [--root <config dir>] [--min-age 10m] [--json]
//   node scrub.mts --selftest
//
// Scope (each when it exists), under --root or ${CLAUDE_CONFIG_DIR:-~/.claude}: projects/**/*.jsonl (subagents too),
// projects/**/tool-results/*, history.jsonl, paste-cache/**, todos/**, makarasty/handoff/**, debug/**, shell-snapshots/**; plus the Desktop app session folders
// (claude-code-sessions/**/*.json, local-agent-mode-sessions/**) of every %LOCALAPPDATA%\Claude-Profiles\* profile
// and of the default Desktop data dir. Reported, never touched: settings*.json*, .claude.json, ~/.codex, ~/.gemini,
// ~/.copilot, ~/.config/github-copilot, and file-history/** (/rewind checkpoints: masking one would write asterisks into the
// person's real file on a rewind). Skill folders under local-agent-mode-sessions are installed docs, not chats: skipped.
// With --root, only that folder is read: no Desktop profiles, no home files.
//
// Files are read as latin1, so one char is one byte: a replacement keeps every byte offset, the file size and any
// invalid UTF-8 exactly, and '*' never needs JSON escaping. Safety for --apply, per file: a .jsonl line is changed only
// when it parses before and after and the parsed values differ only where a char became '*' (a hit that fails this is
// left and counted); the copy goes to <file>.scrub-tmp (exclusive create: an existing one means another run or a
// crash, the file is left), is fsynced, must have the original size and line count, and replaces the original by
// rename only when the original's mtime and size did not change meanwhile. The original mtime is restored. No backup
// is made, since the point is to remove the secrets.
//
// A non-.jsonl file over 64 MB is streamed by line, so a PEM block split over raw lines there is missed; read
// it whole if such files appear.
import { createReadStream, readdirSync, statSync, openSync, readSync, closeSync, writeSync, fsyncSync, fstatSync, renameSync,
    utimesSync, chmodSync, unlinkSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, appendFileSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MAX = 512 * 1024 * 1024;
const WHOLE = 64 * 1024 * 1024;
const WIN = process.platform === 'win32';
// guards the selftest turns off one at a time to see its assertions go red
const BROKEN = new Set<string>();
const on = (g: string): boolean => !BROKEN.has(g);

const SP = String.raw`[ \t]*`;
// a quote, also JSON-escaped once or twice
const Q = String.raw`(?:\\{0,3}["'])?`;
// control chars and every byte from 0x7f up: what a secret value never holds
const NOCTL = String.raw`\x00-\x20\x7f-\xff`;
// printable ASCII without quotes, backslash, comma, semicolon
const VAL = String.raw`[^${NOCTL}"'\\,;]`;
// as read in latin1
const RU = ['пароль', 'Пароль', 'ПАРОЛЬ'].map((w) => Buffer.from(w).toString('latin1')).join('|');

// keep: chars left visible (a known prefix); group: only that group is the secret (0 = the whole match);
// left/right: boundary checks; digit/words/code/pem: which placeholder tests apply.
interface Opts { keep: number; group: number; left: boolean; right: boolean; digit: boolean; pem: boolean; code: boolean; words: boolean }
const opts = (o: Partial<Opts>): Opts => ({ keep: 0, group: 0, left: false, right: false, digit: false, pem: false, code: false, words: false, ...o });
// [kind, regex, options]; earlier rows win an overlap, so the generic ones come last.
const PATTERNS: readonly (readonly [string, RegExp, Opts])[] = [
    ['anthropic', /sk-ant-[A-Za-z0-9_-]{20,}/gu, opts({ keep: 4, left: true })],
    ['openai', /sk-(?:proj-)?[A-Za-z0-9_-]{20,}/gu, opts({ keep: 4, left: true, digit: true })],
    // ghs_ first: since 2026 an installation token is ghs_<app id>_<JWT>, with underscores and dots
    ['github', /ghs_[\w.-]{36,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,}/gu, opts({ keep: 4, left: true })],
    ['slack', /(?:xox[abeposr]|xapp)-[A-Za-z0-9-]{10,}/gu, opts({ keep: 4, left: true, digit: true })],
    ['slack', /hooks\.slack\.com\/services\/(T\w+\/B\w+\/\w{16,})/gdu, opts({ group: 1 })],
    ['discord', /discord(?:app)?\.com\/api\/webhooks\/\d+\/([\w-]{30,})/gdu, opts({ group: 1 })],
    ['npm', /npm_[A-Za-z0-9]{36}/gu, opts({ keep: 4, left: true, right: true })],
    ['gitlab', /glpat-[\w-]{20,}/gu, opts({ keep: 4, left: true })],
    ['sendgrid', /SG\.[\w-]{22}\.[\w-]{43}/gu, opts({ keep: 3, left: true })],
    ['aws', /(?:AKIA|ASIA)[0-9A-Z]{16}/gu, opts({ keep: 4, left: true, right: true })],
    ['aws', new RegExp(String.raw`aws_secret_access_key${SP}${Q}${SP}[=:]${SP}${Q}(${VAL}{8,})`, 'giud'), opts({ group: 1 })],
    ['google', /AIza[0-9A-Za-z_-]{35}/gu, opts({ keep: 4, left: true, right: true })],
    ['google', /GOCSPX-[\w-]{20,}|ya29\.[\w-]{30,}/gu, opts({ keep: 4, left: true })],
    // the left boundary is in the pattern: an API URL writes the token right after "bot"
    ['telegram', /(?:(?<![A-Za-z0-9+/_-])|(?<=bot)|(?<=\\(?:[nrt]|u[0-9A-Fa-f]{4})))\d{8,10}:[A-Za-z0-9_-]{35}/gu, opts({ right: true })],
    ['stripe', /(?:sk_(?:live|test)|rk_live)_\w{16,}/gu, opts({ keep: 4, left: true })],
    ['jwt', /(?:(?<![A-Za-z0-9+/_-])|(?<=\\(?:[nrt]|u[0-9A-Fa-f]{4})))eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/gu, opts({ keep: 4, left: true })],
    ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----((?:(?!-----BEGIN )[\s\S])*?)-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/gdu, opts({ group: 1, pem: true })],
    ['bearer', /\b[Bb]earer[ \t]+([A-Za-z0-9._~+/=-]{20,})/gdu, opts({ group: 1, digit: true })],
    ['url-password', new RegExp(String.raw`(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*://[^\s/@:"'\\]*:([^${NOCTL}/@"'\\]+(?:@[^${NOCTL}/@:"'\\]*(?=@))*)@`, 'giud'), opts({ group: 1, words: true })],
    ['keyword', new RegExp(String.raw`(?:password|passwd|pwd|${RU}|secret[_-]?(?:access[_-]?)?key|secret|api[_-]?key|x-api-key|token)${SP}${Q}${SP}[:=]${SP}${Q}(${VAL}{6,})`, 'giud'), opts({ group: 1, code: true, words: true })],
];
export const KINDS: string[] = [...new Set(PATTERNS.map((p) => p[0]))];
const PLACE = /\*\*\*|\.\.\.|@@|xxx|changeme|example|process\.env|os\.environ|placeholder|redacted|your[_-]/iu;
const WORDS = new Set(['password', 'pass', 'passwd', 'pwd', 'pw', 'secret', 'token', 'apikey', 'api_key']);
// a PEM body: escapes stay, base64 chars go
const ESC = /\\+(?:u[0-9A-Fa-f]{4}|[nrtbf"/])?|[A-Za-z0-9+/=]/gu;
const ESC_ONLY = /\\+(?:u[0-9A-Fa-f]{4}|[nrtbf"/])?/gu;

interface Hit { kind: string; start: number; end: number; keep: number; pem: boolean }

const okLeft = (s: string, i: number): boolean => !on('boundary') || i === 0 || !/[A-Za-z0-9+/_-]/u.test(s.charAt(i - 1))
    // after a JSON escape like \n
    || /\\(?:[nrt]|u[0-9A-Fa-f]{4})$/u.test(s.slice(Math.max(0, i - 6), i));
const okRight = (s: string, i: number): boolean => !on('boundary') || i >= s.length || !/[A-Za-z0-9_-]/u.test(s.charAt(i));

function placeholder(v: string, o: Opts): boolean {
    if (!on('placeholder')) {
        return false;
    }
    if (o.pem) {
        return v.replace(ESC_ONLY, '').replace(/[^A-Za-z0-9+/]/gu, '').length < 32;
    }
    if (PLACE.test(v) || /^[$<{%[*]/u.test(v) || !/[A-Za-z0-9]/u.test(v)) {
        return true;
    }
    if (o.digit && !/\d/u.test(v)) {
        return true;
    }
    if (o.words && WORDS.has(v.toLowerCase())) {
        return true;
    }
    if (o.code) {
        // code, not a value: a type, a call, a generic, a member, a template, a version, a path or a URL
        if (/^(?:[(`^:]|\+\+|--|!+[A-Za-z_$])|^(?:[~.]?\/|[A-Za-z]:|[a-z]+:\/\/)/iu.test(v)) {
            return true;
        }
        const id = /^[A-Za-z_$][\w$-]*/u.exec(v)?.[0];
        if (id !== undefined) {
            const rest = v.slice(id.length);
            if (/^[\])}!?|`.]*$/u.test(rest)) {
                return !/\d/u.test(id);
            }
            if (/^(?:[(<[?:)=]|\.[A-Za-z_$])/u.test(rest)) {
                return true;
            }
        }
    }
    return false;
}

// Secret spans in one latin1 string, sorted, without overlaps.
export function findHits(s: string): Hit[] {
    const hits: Hit[] = [];
    for (const [kind, re, o] of PATTERNS) {
        re.lastIndex = 0;
        for (let m = re.exec(s); m !== null; m = re.exec(s)) {
            const span = o.group > 0 ? m.indices?.[o.group] : [m.index, m.index + m[0].length];
            const st = span?.[0];
            const en = span?.[1];
            if (st === undefined || en === undefined) {
                continue;
            }
            if ((o.left && !okLeft(s, m.index)) || (o.right && !okRight(s, en))) {
                // A rejected match made only of boundary chars: every start inside it follows one of them and is rejected too, so skip it (else a run of such matches is quadratic).
                re.lastIndex = o.left && /^[A-Za-z0-9+/_-]+$/u.test(m[0]) && !okLeft(s, m.index) ? en : m.index + 1;
                continue;
            }
            if (placeholder(s.slice(st, en), o) || hits.some((h) => st < h.end && en > h.start)) {
                continue;
            }
            hits.push({ kind, start: st, end: en, keep: o.keep, pem: o.pem });
        }
    }
    return hits.sort((a, b) => a.start - b.start);
}

export function maskWith(s: string, hits: readonly Hit[]): string {
    let out = '';
    let at = 0;
    for (const h of hits) {
        const v = s.slice(h.start, h.end);
        const k = Math.min(h.keep, v.length);
        out += s.slice(at, h.start) + (h.pem
            ? (on('escapes') ? v.replace(ESC, (m) => (m.length > 1 || m === '\\' ? m : '*')) : v.replace(/\S/gu, '*'))
            : v.slice(0, k) + '*'.repeat(v.length - k));
        at = h.end;
    }
    return out + s.slice(at);
}
export const scrubText = (s: string): string => maskWith(s, findHits(s));

type Parsed = { ok: true; v: unknown } | { ok: false };
const parse = (s: string): Parsed => {
    try {
        return { ok: true, v: JSON.parse(Buffer.from(s, 'latin1').toString('utf8')) };
    } catch {
        return { ok: false };
    }
};
const entriesOf = (o: object): [string, unknown][] => Object.entries(o);
// a and b are the same JSON except strings where b has '*' in place of a char
export function same(a: unknown, b: unknown): boolean {
    if (typeof a === 'string') {
        if (typeof b !== 'string' || a.length !== b.length) {
            return false;
        }
        if (a === b) {
            return true;
        }
        for (let i = 0; i < a.length; i++) {
            if (a.charAt(i) !== b.charAt(i) && b.charAt(i) !== '*') {
                return false;
            }
        }
        return true;
    }
    if (a === null || typeof a !== 'object') {
        return Object.is(a, b);
    }
    if (b === null || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) {
        return false;
    }
    const ea = entriesOf(a);
    const eb = entriesOf(b);
    return ea.length === eb.length && ea.every(([key, val], i) => {
        const other = eb[i];
        return other !== undefined && same(key, other[0]) && same(val, other[1]);
    });
}

interface Fixed { out: string; used: Hit[]; unparsed?: true }
// The masked unit and the hits used. JSON units keep only hits that leave the parsed value intact but for '*'.
function fix(s: string, hits: Hit[], json: boolean): Fixed {
    if (!json) {
        return { out: maskWith(s, hits), used: hits };
    }
    const a = parse(s);
    if (!a.ok) {
        return { out: s, used: [], unparsed: true };
    }
    const ok = (hs: Hit[]): string | null => {
        const o = maskWith(s, hs);
        if (!on('json')) {
            return o;
        }
        const b = parse(o);
        return b.ok && same(a.v, b.v) ? o : null;
    };
    const all = ok(hits);
    if (all !== null) {
        return { out: all, used: hits };
    }
    const used: Hit[] = [];
    for (const h of hits) {
        if (ok([...used, h]) !== null) {
            used.push(h);
        }
    }
    return { out: maskWith(s, used), used };
}

async function eachLine(p: string, fn: (line: string, hadNl: boolean) => void): Promise<void> {
    const rs: AsyncIterable<string> = createReadStream(p, { encoding: 'latin1', highWaterMark: 1 << 20 });
    let parts: string[] = [];
    for await (const chunk of rs) {
        let i = 0;
        for (let j = chunk.indexOf('\n', i); j >= 0; j = chunk.indexOf('\n', i)) {
            let line = chunk.slice(i, j);
            if (parts.length > 0) {
                parts.push(line);
                line = parts.join('');
                parts = [];
            }
            fn(line, true);
            i = j + 1;
        }
        if (i < chunk.length) {
            parts.push(chunk.slice(i));
        }
    }
    if (parts.length > 0) {
        fn(parts.join(''), false);
    }
}

interface FileRec { file: string; loc: string; kinds: Record<string, number>; samples: string[]; left: number; status: string | null }
type Mode = 'whole' | 'lines' | 'text-lines';
type Put = (s: string, hadNl: boolean) => void;

// One pass over a file. With f, counts hits into f; with put, writes every unit, masked where it can be.
async function pass(p: string, mode: Mode, f: FileRec | null, put: Put | null): Promise<{ nl: number; used: number }> {
    let nl = 0;
    let line = 0;
    let used = 0;
    const unit = (s: string, json: boolean, hadNl: boolean, lineAt: (h: Hit) => number): void => {
        const hits = findHits(s);
        let out = s;
        if (hits.length > 0) {
            const r = fix(s, hits, json);
            out = r.out;
            used += r.used.length;
            if (f !== null) {
                for (const h of hits) {
                    f.kinds[h.kind] = (f.kinds[h.kind] ?? 0) + 1;
                }
                f.left += hits.length - r.used.length;
                for (const h of r.used.slice(0, Math.max(0, 3 - f.samples.length))) {
                    f.samples.push(`${h.kind} L${lineAt(h)}${h.keep > 0 ? ' ' + s.slice(h.start, h.start + 4) + '…' : ''}`);
                }
            }
        }
        put?.(out, hadNl);
    };
    if (mode === 'whole') {
        const s = readFileSync(p, 'latin1');
        for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) {
            nl++;
        }
        const parsed = p.endsWith('.json') && parse(s).ok;
        unit(s, parsed, false, (h) => {
            let n = 1;
            for (let i = s.indexOf('\n'); i >= 0 && i < h.start; i = s.indexOf('\n', i + 1)) {
                n++;
            }
            return n;
        });
    } else {
        await eachLine(p, (s, hadNl) => {
            line++;
            if (hadNl) {
                nl++;
            }
            unit(s, mode === 'lines', hadNl, () => line);
        });
    }
    return { nl, used };
}

interface Writer { put: Put; flush: () => void; readonly nl: number }
function writer(fd: number, mangle: ((s: string) => string) | undefined): Writer {
    let buf: string[] = [];
    let len = 0;
    let nl = 0;
    const flush = (): void => {
        if (buf.length === 0) {
            return;
        }
        const s = buf.join('');
        buf = [];
        len = 0;
        for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) {
            nl++;
        }
        let off = 0;
        const b = Buffer.from(s, 'latin1');
        while (off < b.length) {
            off += writeSync(fd, b, off, b.length - off);
        }
    };
    return {
        put(s, hadNl): void {
            const t = mangle === undefined ? s : mangle(s);
            buf.push(t);
            len += t.length;
            if (hadNl) {
                buf.push('\n');
                len++;
            }
            if (len > 1 << 23) {
                flush();
            }
        },
        flush,
        get nl(): number {
            return nl;
        },
    };
}

const isBinary = (p: string): boolean => {
    const b = Buffer.alloc(8192);
    const fd = openSync(p, 'r');
    try {
        return b.subarray(0, readSync(fd, b, 0, 8192, 0)).includes(0);
    } finally {
        closeSync(fd);
    }
};

function* walk(dir: string, test: (name: string) => boolean = () => true): Generator<string> {
    let ents: Dirent[];
    try {
        ents = readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    // symlinks and junctions are not followed
    for (const e of ents) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
            yield* walk(p, test);
        } else if (e.isFile() && test(e.name)) {
            yield p;
        }
    }
}
const has = (s: string | undefined): s is string => s !== undefined && s !== '';
const desktopRoots = (home: string, env: NodeJS.ProcessEnv): string[] => {
    const r: string[] = [];
    const local = env['LOCALAPPDATA'];
    if (has(local)) {
        const base = join(local, 'Claude-Profiles');
        try {
            for (const e of readdirSync(base, { withFileTypes: true })) {
                if (e.isDirectory()) {
                    r.push(join(base, e.name));
                }
            }
        } catch {
            // no profiles folder: nothing to add
        }
    }
    const appData = env['APPDATA'];
    if (has(appData)) {
        r.push(join(appData, 'Claude'));
    }
    r.push(join(home, 'Library', 'Application Support', 'Claude'), join(home, '.config', 'Claude'));
    return r;
};
function* scope(cfg: string, home: string, env: NodeJS.ProcessEnv, only: boolean): Generator<[string, string]> {
    for (const p of walk(join(cfg, 'projects'), (n) => /\.jsonl(\.scrub-tmp)?$/u.test(n))) {
        yield [/[\\/]subagents[\\/]/u.test(p) ? 'subagents' : 'projects', p];
    }
    // Large tool outputs a transcript points at live beside it as text files: an .env cat lands there too.
    for (const p of walk(join(cfg, 'projects'), (n) => /\.(txt|md|json|log)(\.scrub-tmp)?$/u.test(n))) {
        if (/[\\/]tool-results[\\/]/u.test(p)) {
            yield ['tool-results', p];
        }
    }
    for (const n of ['history.jsonl', 'history.jsonl.scrub-tmp']) {
        if (existsSync(join(cfg, n))) {
            yield ['history', join(cfg, n)];
        }
    }
    const places: [string, string][] = [['paste-cache', 'paste-cache'], ['todos', 'todos'], ['handoff', join('makarasty', 'handoff')], ['debug', 'debug'], ['shell-snapshots', 'shell-snapshots']];
    for (const [loc, d] of places) {
        for (const p of walk(join(cfg, d))) {
            yield [loc, p];
        }
    }
    for (const r of only ? [] : desktopRoots(home, env)) {
        for (const p of walk(join(r, 'claude-code-sessions'), (n) => /\.json(\.scrub-tmp)?$/u.test(n))) {
            yield ['desktop', p];
        }
        for (const p of walk(join(r, 'local-agent-mode-sessions'))) {
            if (!/[\\/]skills[\\/]/iu.test(p)) {
                yield ['desktop-agent', p];
            }
        }
    }
}
function* elsewhere(cfg: string, home: string, only: boolean): Generator<[string, string]> {
    // reported, never changed: see the header
    for (const p of walk(join(cfg, 'file-history'))) {
        yield ['file-history', p];
    }
    for (const p of new Set(only ? [join(cfg, '.claude.json')] : [join(home, '.claude.json'), join(cfg, '.claude.json')])) {
        if (existsSync(p)) {
            yield ['.claude.json', p];
        }
    }
    let top: string[] = [];
    try {
        top = readdirSync(cfg);
    } catch {
        // no config folder: nothing at top level
    }
    for (const n of top) {
        if (/^settings.*\.json/u.test(n) && statSync(join(cfg, n)).isFile()) {
            yield ['settings', join(cfg, n)];
        }
    }
    for (const d of only ? [] : ['.codex', '.gemini', '.copilot', join('.config', 'github-copilot')]) {
        for (const p of walk(join(home, d))) {
            yield [d, p];
        }
    }
}

interface Hook { mangle?: (s: string) => string; beforeRename?: (p: string) => void }
interface LocRec { scanned: number; files: number; kinds: Record<string, number> }
type ElseRec = Omit<FileRec, 'samples'>;
interface Report {
    mode: 'apply' | 'dry-run'; cfg: string; minAgeMs: number; scanned: number; bytes: number; totals: Record<string, number>;
    byLoc: Record<string, LocRec>; files: FileRec[]; left: number; scrubbed: number; done: number; live: string[]; big: string[];
    busy: string[]; changed: string[]; failed: string[]; binary: number; tmpLeft: string[]; elsewhere: ElseRec[];
    elsewhereLoc: Record<string, LocRec>; unreadable: string[]; elsewhereScanned: number; elsewhereBytes: number; ms: number; maxRssMB: number;
}
interface FileOpts { apply: boolean; minAgeMs: number; now: number; hook: Hook; report: boolean }

// The code of a failed fs call, else its message.
function errText(e: unknown): string {
    if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string') {
        return e.code;
    }
    return e instanceof Error ? e.message : String(e);
}
const stackOf = (e: unknown): string => (e instanceof Error && has(e.stack) ? e.stack : String(e));

async function processFile(R: Report, loc: string, p: string, { apply, minAgeMs, now, hook, report }: FileOpts): Promise<void> {
    let st;
    try {
        st = statSync(p);
    } catch {
        return;
    }
    if (p.endsWith('.scrub-tmp')) {
        R.tmpLeft.push(p);
        return;
    }
    if (!report && on('live') && now - st.mtimeMs < minAgeMs) {
        R.live.push(p);
        return;
    }
    if (st.size > MAX) {
        R.big.push(p);
        return;
    }
    R.scanned++;
    R.bytes += st.size;
    const locs = report ? R.elsewhereLoc : R.byLoc;
    const L: LocRec = (locs[loc] ??= { scanned: 0, files: 0, kinds: {} });
    L.scanned++;
    if (st.size === 0) {
        return;
    }
    try {
        if (on('binary') && isBinary(p)) {
            R.binary++;
            return;
        }
    } catch (e) {
        (report ? R.unreadable : R.failed).push(`${p}: ${errText(e)}`);
        return;
    }
    const mode: Mode = p.endsWith('.jsonl') ? 'lines' : st.size <= WHOLE ? 'whole' : 'text-lines';
    const f: FileRec = { file: p, loc, kinds: {}, samples: [], left: 0, status: apply && !report ? null : 'would-scrub' };
    let r;
    try {
        r = await pass(p, mode, f, null);
    } catch (e) {
        (report ? R.unreadable : R.failed).push(`${p}: ${errText(e)}`);
        return;
    }
    if (Object.keys(f.kinds).length === 0) {
        return;
    }
    if (report) {
        R.elsewhere.push({ file: f.file, loc: f.loc, kinds: f.kinds, left: f.left, status: f.status });
    } else {
        R.files.push(f);
    }
    L.files++;
    for (const [k, n] of Object.entries(f.kinds)) {
        L.kinds[k] = (L.kinds[k] ?? 0) + n;
        if (!report) {
            R.totals[k] = (R.totals[k] ?? 0) + n;
        }
    }
    if (!report) {
        R.left += f.left;
    }
    if (report) {
        return;
    }
    if (r.used === 0) {
        f.status = 'left';
    }
    if (f.status !== null) {
        return;
    }
    const tmp = p + '.scrub-tmp';
    let fd: number | null = null;
    let ours = false;
    try {
        try {
            fd = openSync(tmp, on('excl') ? 'wx' : 'w');
            ours = true;
        } catch (e) {
            if (errText(e) === 'EEXIST') {
                f.status = 'busy';
                R.busy.push(p);
                return;
            }
            throw e;
        }
        const w = writer(fd, hook.mangle);
        const r2 = await pass(p, mode, null, w.put);
        w.flush();
        fsyncSync(fd);
        const size = fstatSync(fd).size;
        closeSync(fd);
        fd = null;
        if (on('size') && (size !== st.size || w.nl !== r2.nl)) {
            f.status = `failed: copy has ${size} bytes and ${w.nl} newlines, the original ${st.size} and ${r2.nl}`;
            R.failed.push(`${p}: ${f.status}`);
            return;
        }
        hook.beforeRename?.(p);
        const now2 = statSync(p);
        if (on('mtime') && (now2.mtimeMs !== st.mtimeMs || now2.size !== st.size)) {
            f.status = 'changed-during-scrub';
            R.changed.push(p);
            return;
        }
        if (!WIN) {
            chmodSync(tmp, st.mode & 0o7777);
        }
        renameSync(tmp, p);
        ours = false;
        if (on('utimes')) {
            utimesSync(p, st.atime, st.mtime);
        }
        f.status = 'scrubbed';
        R.scrubbed++;
        R.done += r2.used;
    } catch (e) {
        f.status = `failed: ${errText(e)}`;
        R.failed.push(`${p}: ${f.status}`);
    } finally {
        if (fd !== null) {
            try {
                closeSync(fd);
            } catch {
                // already closed or never usable: the copy is removed below
            }
        }
        if (ours) {
            try {
                unlinkSync(tmp);
            } catch {
                // the copy is gone already
            }
        }
    }
}

interface RunOpts { cfg: string; home?: string; env?: NodeJS.ProcessEnv; apply?: boolean; minAgeMs?: number; hook?: Hook; only?: boolean }
export async function run({ cfg, home = homedir(), env = process.env, apply = false, minAgeMs = 600000, hook = {}, only = false }: RunOpts): Promise<Report> {
    const t0 = Date.now();
    const R: Report = { mode: apply ? 'apply' : 'dry-run', cfg, minAgeMs, scanned: 0, bytes: 0, totals: {}, byLoc: {}, files: [], left: 0,
        scrubbed: 0, done: 0, live: [], big: [], busy: [], changed: [], failed: [], binary: 0, tmpLeft: [], elsewhere: [], elsewhereLoc: {}, unreadable: [],
        elsewhereScanned: 0, elsewhereBytes: 0, ms: 0, maxRssMB: 0 };
    const o: FileOpts = { apply, minAgeMs, now: Date.now(), hook, report: false };
    for (const [loc, p] of scope(cfg, home, env, only)) {
        await processFile(R, loc, p, o);
    }
    const before = { scanned: R.scanned, bytes: R.bytes };
    for (const [loc, p] of elsewhere(cfg, home, only)) {
        await processFile(R, loc, p, { ...o, apply: false, report: true });
    }
    R.elsewhereScanned = R.scanned - before.scanned;
    R.elsewhereBytes = R.bytes - before.bytes;
    Object.assign(R, before);
    R.ms = Date.now() - t0;
    R.maxRssMB = Math.round(process.resourceUsage().maxRSS / 1024);
    return R;
}

export function render(R: Report, home: string = homedir()): string {
    const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
    const kinds = (o: Record<string, number>): string => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
    const h = home.replace(/[\\/]+$/u, '');
    const tilde = (p: string): string => (p.toLowerCase().startsWith(h.toLowerCase()) ? '~' + p.slice(h.length) : p);
    const gb = (b: number): string => (b / 2 ** 30).toFixed(2) + ' GB';
    const L = [`# scrub ${R.mode}: ${R.scanned} files (${gb(R.bytes)}) in ${(R.ms / 1000).toFixed(1)} s, peak RSS ${R.maxRssMB} MB, min-age ${Math.round(R.minAgeMs / 1000)} s`];
    L.push(R.mode === 'dry-run' ? `found ${sum(R.totals)} secret(s) in ${R.files.length} file(s); nothing written`
        : `found ${sum(R.totals)} secret(s) in ${R.files.length} file(s); scrubbed ${R.done} in ${R.scrubbed} file(s)`);
    L.push(`by kind: ${kinds(R.totals)}`);
    const locs = Object.entries(R.byLoc);
    L.push(`by location: ${locs.filter(([, v]) => v.files > 0).map(([l, v]) => `${l} ${sum(v.kinds)} in ${v.files} file(s)`).join('; ') || 'none'} (files scanned: ${locs.map(([l, v]) => `${l} ${v.scanned}`).join(', ')})`);
    if (R.left > 0) {
        L.push(`left in place: ${R.left} (a line that is not valid JSON, or a change that would alter JSON beyond the secret)`);
    }
    if (R.files.length > 0) {
        L.push('', '## files');
        for (const f of R.files) {
            L.push(`- ${tilde(f.file)}: ${kinds(f.kinds)}${f.left > 0 ? `; ${f.left} left` : ''} [${f.status}]${f.samples.length > 0 ? ' ' + f.samples.join(', ') : ''}`);
        }
    }
    if (R.live.length > 0) {
        L.push('', `## skipped-live: ${R.live.length} file(s) modified in the last ${Math.round(R.minAgeMs / 60000)} min, not read; the next run covers them`);
        for (const p of R.live) {
            L.push(`- ${tilde(p)}`);
        }
    }
    const other: [string[], string][] = [[R.big, 'over 512 MB, not read'], [R.busy, 'busy: a .scrub-tmp beside it exists (another run, or a crash; delete it when no scrub runs)'],
        [R.changed, 'changed-during-scrub, left as it was'], [R.failed, 'failed'], [R.tmpLeft, 'leftover .scrub-tmp'], [R.unreadable, 'elsewhere, could not be read']];
    for (const [list, what] of other) {
        if (list.length > 0) {
            L.push('', `## ${what}: ${list.length}`);
            for (const p of list) {
                L.push(`- ${tilde(p)}`);
            }
        }
    }
    if (R.binary > 0) {
        L.push('', `binary files skipped: ${R.binary}`);
    }
    const rw = Object.values(R.elsewhereLoc['file-history']?.kinds ?? {}).reduce((a, b) => a + b, 0);
    if (rw > 0) {
        L.push('', `${rw} secret(s) in rewind checkpoints (file-history) left alone: masking them would put asterisks into your real file on a /rewind`);
    }
    L.push('', `## elsewhere, not touched (${R.elsewhereScanned} files, ${gb(R.elsewhereBytes)}): ${R.elsewhere.length > 0 ? '' : 'none found'}`);
    for (const f of R.elsewhere) {
        L.push(`- ${tilde(f.file)}: ${kinds(f.kinds)}`);
    }
    return L.join('\n');
}

const AGE_UNITS: Record<string, number> = { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 };
export function parseAge(s: string | undefined): number | null {
    const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)?$/u.exec(s ?? '');
    return m === null ? null : Number(m[1]) * (AGE_UNITS[m[2] ?? 'm'] ?? 1);
}

// ---------------------------------------------------------------- selftest
const X = (seed: string, n: number): string => seed.repeat(Math.ceil(n / seed.length)).slice(0, n);
// [kind, before, the part that must vanish, after]; every value is split after its prefix so this file never matches itself
type KeyRow = readonly [string, string, string, string];
const KEYS: readonly KeyRow[] = [
    ['anthropic', 'use sk-ant-', 'api03-' + X('Q1w2E3r4T5', 30), ' now'],
    ['openai', 'key=sk-proj-', X('Zx9Yw8Vu7T', 28), ''],
    ['github', 'push ghp_', X('a1B2c3D4e5', 36), ''],
    ['github', 'pat github_pat_', '11' + X('AbCdE0fGhI', 30), ''],
    ['slack', 'slack xoxb-', '1234567890-' + X('abcDEFghiJ', 12), ''],
    ['aws', 'id AKIA', X('Q2W3E4R5T6', 16), ' ok'],
    ['aws', 'aws_secret_access_key = ', X('wJalrXUtnF7', 40), ''],
    ['google', 'maps AIza', X('SyD4f5G6h7', 35), ''],
    ['telegram', 'bot ', '123456789:' + X('AAHd8f7G6h', 35), ' end'],
    ['stripe', 'pay sk_', 'live_' + X('4eC39HqLyj', 24), ''],
    ['jwt', 'jwt eyJ', 'hbGciOiJIUzI1NiJ9.eyJ' + X('zdWIiOiIx', 20) + '.' + X('dozjgNryP4', 30), ''],
    ['bearer', 'Authorization: Bearer ', X('abcDEF1234', 26), ''],
    ['url-password', 'db postgres://admin:', 'S3cr3tPass9', '@db.local:5432/app'],
    ['keyword', 'password: ', 'Hunter2Secret!', ''],
    ['keyword', 'config {"api_key": "', 'Zq8Wm2Lp5Rt7Yx', '"}'],
    ['private-key', '-----BEGIN RSA ' +
        'PRIVATE KEY-----\n', [X('MIIEowIBAA', 64), X('KCAQEAu1Sz', 64), X('t4Lp0Qw9Zx', 20)].join('\n'), '\n-----END RSA ' +
        'PRIVATE KEY-----'],
];
// [before, secret, after]: shapes that once went through unmasked, split like KEYS
const MORE: readonly (readonly [string, string, string])[] = [
    ['curl https://api.telegram.org/bot', '123456789:' + X('AAHd8f7G6h', 35), '/getMe'],
    ['t npm_', X('a1B2c3D4e5', 36), ' ok'],
    ['redis://:', 'S3cr3tPass9', '@db.local:6379/0'],
    ['postgres://u:', 'Pa55@w0rdTail99', '@db.local/app'],
    ['{"SecretAccessKey": "', X('wJalrXUtnF7', 40), '"}'],
    ['SECRET_KEY = "', X('k9Qw8Er7Ty', 40), '"'],
    ['-----BEGIN PGP ' +
        'PRIVATE KEY BLOCK-----\n', X('lQOYBGU1aB3', 64), '\n-----END PGP ' +
        'PRIVATE KEY BLOCK-----'],
    ['t ghs_', '123456_eyJ' + X('hbGciOiJSUzI1', 20) + '.eyJ' + X('zdWIiOiIx', 20) + '.' + X('dozjgNryP4', 30), ' end'],
    ['t xapp-', '1-A0123456789-1234567890123-' + X('a1b2c3d4', 64), ''],
    ['t GOCSPX-', X('a1B2c3D4e5', 28), ''],
    ['t ya29.', X('a0AfB_byC1d2E3', 80), ''],
    ['t glpat-', X('a1B2c3D4e5', 20), ''],
    ['t SG.', X('a1B2c3D4e5', 22) + '.' + X('Z9y8X7w6V5', 43), ''],
    ['https://hooks.slack.com/services/', 'T01234567/B01234567/' + X('a1B2c3D4e5', 24), ''],
    ['https://discord.com/api/webhooks/1234567890/', X('a1B2c3D4e5', 68), ''],
];
function keyRow(kind: string): KeyRow {
    const row = KEYS.find((x) => x[0] === kind);
    if (row === undefined) {
        throw new Error(`no selftest key of kind ${kind}`);
    }
    return row;
}
const txt = (e: KeyRow): string => e[1] + e[2] + e[3];
const U = (content: string): string => JSON.stringify({ type: 'user', message: { role: 'user', content } });

const NAMES = ['s1', 's2', 'crlf', 'sub', 'hist', 'paste', 'fh', 'bin', 'todo', 'handoff', 'desk', 'busy', 'busyTmp', 'live', 'skill', 'agent', 'cj', 'codex'] as const;
type FileName = (typeof NAMES)[number];
interface Fixture { cfg: string; home: string; env: NodeJS.ProcessEnv; F: Record<FileName, string>; neg: Record<'image' | 'places' | 'plain' | 'number' | 'cut', string> }

function build(root: string): Fixture {
    const cfg = join(root, 'cfg');
    const home = join(root, 'home');
    const lad = join(root, 'lad');
    const put = (rel: string, content: string): string => {
        const p = join(root, rel);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, content, 'latin1');
        return p;
    };
    const gl = 'key AIza' + X('SyD4f5G6h7', 35);
    const image = 'iVBORw0KGgoAAAANSUhEUgAAxAIza' + X('SyD4f5G6h7', 35) + 'yAKIA' + X('Q2W3E4R5T6', 16) + 'zghp_' + X('a1B2c3D4e5', 36) + 'qsk-ant-' + X('abc1', 30) + 'AAAA';
    const places = ['password: changeme123', 'api_key=${API_KEY}', 'token: <your-token>', 'Bearer ${TOKEN}', 'postgres://user:password@localhost/db',
        'password: string', 'token: process.env.TOKEN', 'secret = os.environ["SECRET"]', '-----BEGIN ' +
        'PRIVATE KEY-----\n...\n-----END ' +
        'PRIVATE KEY-----',
        'password: ********', 'AKIA' +
        'IOSFODNN7EXAMPLE', 'pwd: /home/me/project', 'sk-' + 'x'.repeat(24), '"max_tokens": 4096',
        'apiKey = Deno.env.get("K")', 'f(token: string): void', 'token = (await getToken())', 'password: z.string().min(8)', 'token = `${a}`',
        'token = ++n', 'token: "^1.2.3"', 'token = getToken(1).value', 'secret = Map<string>()', 'token = @@TOKEN@@', 'token: "--color-primary"', 'password = !isAdmin', 'token = !!user?.token', 'api_key=abc-def-...'].join('\n');
    const neg = {
        image: JSON.stringify({ type: 'user', message: { content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image } }] } }),
        places: U(places), plain: U('risk-assessment-framework-for-teams-and-more and 123456789 words'),
        number: '{"type":"progress","output_token":123456789,"note":"' + gl + '"}', cut: '{"type":"user","message":{"content":"' + gl + ' and',
    };
    const F: Record<FileName, string> = {
        s1: put('cfg/projects/p/s1.jsonl', KEYS.map((e) => U(txt(e))).join('\n') + '\n'),
        s2: put('cfg/projects/p/s2.jsonl', Object.values(neg).join('\n') + '\n'),
        crlf: put('cfg/projects/p/crlf.jsonl', U(txt(keyRow('slack'))) + '\r\n' + U(txt(keyRow('anthropic')))),
        sub: put('cfg/projects/p/s1/subagents/agent-a.jsonl', U(txt(keyRow('anthropic'))) + '\n'),
        hist: put('cfg/history.jsonl', JSON.stringify({ display: txt(keyRow('anthropic')) }) + '\n'),
        paste: put('cfg/paste-cache/abc.txt', 'notes\n' + txt(keyRow('private-key')) + '\nand ' + txt(keyRow('github')) + '\n'),
        fh: put('cfg/file-history/s/abc@v1', 'const k = "' + txt(keyRow('google')) + '";\n'),
        bin: put('cfg/file-history/s/bin@v1', '\0\x01' + txt(keyRow('google'))),
        todo: put('cfg/todos/t.json', JSON.stringify([{ content: 'rotate ' + txt(keyRow('slack')), status: 'pending' }])),
        handoff: put('cfg/makarasty/handoff/h.md', '# handoff\ntoken=ab12cd34ef56\n'),
        desk: put('lad/Claude-Profiles/dev/claude-code-sessions/a/b/local_1.json', JSON.stringify({ title: 't', note: txt(keyRow('google')) }, null, 2)),
        busy: put('cfg/projects/p/busy.jsonl', U(txt(keyRow('github'))) + '\n'),
        busyTmp: put('cfg/projects/p/busy.jsonl.scrub-tmp', 'OTHER'),
        live: put('cfg/projects/p/live.jsonl', U(txt(keyRow('github'))) + '\n'),
        skill: put('lad/Claude-Profiles/dev/local-agent-mode-sessions/x/skills/pdf/REFERENCE.md', 'qpdf --password=' +
            'secret123abcd ' + txt(keyRow('google')) + '\n'),
        agent: put('lad/Claude-Profiles/dev/local-agent-mode-sessions/x/audit.jsonl', U(txt(keyRow('github'))) + '\n'),
        cj: put('home/.claude.json', JSON.stringify({ k: txt(keyRow('anthropic')) })),
        codex: put('home/.codex/history.jsonl', U(txt(keyRow('github'))) + '\n'),
    };
    const old = new Date(Date.now() - 864e5);
    for (const n of NAMES) {
        if (n !== 'live') {
            utimesSync(F[n], old, old);
        }
    }
    return { cfg, home, env: { LOCALAPPDATA: lad }, F, neg };
}

const nls = (s: string): number => s.split('\n').length;
const byKey = (a: [string, number], b: [string, number]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const eq = (a: Record<string, number>, b: Record<string, number>): boolean => JSON.stringify(Object.entries(a).sort(byKey)) === JSON.stringify(Object.entries(b).sort(byKey));
const EXPECT: Record<string, number> = { anthropic: 4, openai: 1, github: 5, slack: 3, aws: 2, google: 4, telegram: 1, stripe: 1, jwt: 1, bearer: 1, 'url-password': 1, keyword: 4, 'private-key': 2 };
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
// the message content of one parsed transcript line, when it is a string
function contentOf(line: string | undefined): string | undefined {
    const p = parse(line ?? '');
    const msg = p.ok && isRec(p.v) ? p.v['message'] : undefined;
    const c = isRec(msg) ? msg['content'] : undefined;
    return typeof c === 'string' ? c : undefined;
}
const kindsOf = (r: Report, loc: string): Record<string, number> | undefined => r.elsewhereLoc[loc]?.kinds;

// Every assertion of the selftest; returns the failed ones instead of throwing, so a broken guard can be shown red.
async function scenario(): Promise<string[]> {
    const bad: string[] = [];
    const ok = (c: boolean, m: string): void => {
        if (!c) {
            bad.push(m);
        }
    };
    const root = mkdtempSync(join(tmpdir(), 'scrub-st-'));
    try {
        for (const [before, value, after] of MORE) {
            const out = scrubText(before + value + after);
            ok(!out.includes(value.slice(-12)) && out.length === (before + value + after).length && out.endsWith(after), 'not masked: ' + before.trim().slice(-24) + value.slice(0, 4));
        }
        const B = build(root);
        const { F } = B;
        const snapMap = new Map<FileName, { s: string; m: number }>(NAMES.map((n) => [n, { s: readFileSync(F[n], 'latin1'), m: statSync(F[n]).mtimeMs }]));
        const snap = (n: FileName): { s: string; m: number } => {
            const v = snapMap.get(n);
            if (v === undefined) {
                throw new Error(`no snapshot of ${n}`);
            }
            return v;
        };
        const dry = await run({ ...B });
        ok(eq(dry.totals, EXPECT), 'dry-run totals ' + JSON.stringify(dry.totals));
        ok(dry.left === 2, 'dry-run left ' + dry.left);
        ok(dry.live.length === 1 && dry.live[0] === F.live, 'live file reported as skipped-live');
        ok(dry.elsewhere.length === 3 && kindsOf(dry, 'file-history')?.['google'] === 1 && kindsOf(dry, '.claude.json')?.['anthropic'] === 1 && kindsOf(dry, '.codex')?.['github'] === 1, 'elsewhere counted');
        ok(dry.binary === 1, 'binary skipped');
        ok(/1 secret\(s\) in rewind checkpoints \(file-history\) left alone/u.test(render(dry, B.home)), 'the dry run says rewind checkpoints are left alone');
        const only = await run({ ...B, only: true });
        ok(!('desktop' in only.byLoc) && !('desktop-agent' in only.byLoc) && only.elsewhereLoc['.codex'] === undefined && only.elsewhereLoc['.claude.json'] === undefined && only.scanned < dry.scanned, 'only: no Desktop profile, no home files');
        ok(!dry.files.some((f) => f.file === F.skill) && dry.files.some((f) => f.file === F.agent), 'a skill doc under local-agent-mode-sessions is not scanned, a chat file there is');
        const shown = JSON.stringify(dry) + render(dry, B.home);
        for (const e of KEYS) {
            ok(!shown.includes(e[2].slice(0, 6)), 'dry run printed a value of ' + e[0]);
        }
        ok(/github L1 ghp_…/u.test(shown) && /keyword L2(?! )/u.test(shown), 'samples: prefix and line, no value');
        for (const n of NAMES) {
            ok(readFileSync(F[n], 'latin1') === snap(n).s, 'dry run changed ' + n);
        }

        const ap = await run({ ...B, apply: true });
        ok(ap.scrubbed === 10 && ap.failed.length === 0, `scrubbed ${ap.scrubbed}, failed ${ap.failed.join('; ')}`);
        ok(ap.busy.length === 1 && readFileSync(F.busyTmp, 'latin1') === 'OTHER' && readFileSync(F.busy, 'latin1') === snap('busy').s, 'busy file and its .scrub-tmp left as they were');
        for (const n of ['live', 'bin', 'cj', 'codex', 'fh', 'skill'] as const) {
            ok(readFileSync(F[n], 'latin1') === snap(n).s, n + ' must not change');
        }
        for (const n of ['s1', 's2', 'crlf', 'sub', 'hist', 'paste', 'todo', 'handoff', 'desk', 'agent'] as const) {
            const s = readFileSync(F[n], 'latin1');
            const o = snap(n).s;
            ok(s !== o, n + ' unchanged');
            ok(s.length === o.length && nls(s) === nls(o), n + ' size or line count changed');
            ok(Math.abs(statSync(F[n]).mtimeMs - snap(n).m) < 2, n + ' mtime not kept');
            if (['s1', 's2', 'crlf', 'sub', 'hist'].includes(n)) {
                o.split('\n').forEach((l, i) => {
                    if (parse(l).ok) {
                        ok(parse(s.split('\n')[i] ?? '').ok, `${n} line ${i + 1} no longer parses`);
                    }
                });
            }
            if (n !== 's2') {
                // s2 holds look-alikes on purpose
                for (const e of KEYS) {
                    ok(!s.includes(e[2].slice(0, 12)), `${n}: ${e[0]} still there`);
                }
            }
        }
        const s1 = readFileSync(F.s1, 'latin1');
        ok(s1.includes('ghp_****') && s1.includes('AIza****') && s1.includes('push ') && s1.includes('@db.local:5432/app') && s1.includes('admin:***********@'), 'prefix and context kept');
        ok(contentOf(s1.split('\n')[KEYS.length - 1])?.split('\n').length === 5, 'private key keeps its line breaks');
        const s2 = readFileSync(F.s2, 'latin1').split('\n');
        ok(s2[0] === B.neg.image, 'base64 look-alike changed');
        ok(s2[1] === B.neg.places, 'placeholder changed');
        ok(s2[2] === B.neg.plain, 'plain text changed');
        ok((s2[3]?.includes(':123456789,') ?? false) && !(s2[3]?.includes('SyD4f5') ?? true), 'number kept, key in the same line scrubbed');
        ok(s2[4] === B.neg.cut, 'unparsed line changed');
        ok(readFileSync(F.crlf, 'latin1').includes('\r\n') && !readFileSync(F.crlf, 'latin1').endsWith('\n'), 'CRLF and missing final newline kept');
        const tmps = [...walk(root, (x) => x.endsWith('.scrub-tmp'))];
        ok(tmps.length === 1 && tmps[0] === F.busyTmp, '.scrub-tmp left: ' + tmps.length);

        const again = await run({ ...B });
        ok(eq(again.totals, { github: 1, google: 1, keyword: 1 }) && again.left === 2, 'rerun finds only busy and left ones: ' + JSON.stringify(again.totals));

        // a writer appends while we scrub; a copy that comes out short
        const histSnap = snap('hist');
        writeFileSync(F.hist, histSnap.s, 'latin1');
        utimesSync(F.hist, new Date(histSnap.m), new Date(histSnap.m));
        const r1 = await run({ ...B, apply: true, hook: { beforeRename: (p) => {
            if (p === F.hist) {
                appendFileSync(p, '{"x":1}\n');
            }
        } } });
        ok(r1.changed.includes(F.hist) && readFileSync(F.hist, 'latin1') === histSnap.s + '{"x":1}\n', 'append during scrub must win');
        const subSnap = snap('sub');
        writeFileSync(F.sub, subSnap.s, 'latin1');
        utimesSync(F.sub, new Date(subSnap.m), new Date(subSnap.m));
        const r2 = await run({ ...B, apply: true, hook: { mangle: (s) => s.slice(0, -1) } });
        ok(r2.failed.some((x) => x.startsWith(F.sub)) && readFileSync(F.sub, 'latin1') === subSnap.s, 'short copy must not replace the file');
        ok([...walk(root, (x) => x.endsWith('.scrub-tmp'))].length === 1, 'no .scrub-tmp after failures');
    } catch (e) {
        bad.push('threw: ' + stackOf(e));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
    return bad;
}

async function selftest(): Promise<void> {
    let fail = 0;
    const green = await scenario();
    if (green.length > 0) {
        fail++;
        console.log('FAIL\n- ' + green.join('\n- '));
    } else {
        console.log('ok: all assertions');
    }
    for (const g of ['boundary', 'placeholder', 'live', 'binary', 'json', 'escapes', 'size', 'mtime', 'utimes', 'excl']) {
        BROKEN.add(g);
        const red = await scenario();
        BROKEN.delete(g);
        if (red.length > 0) {
            console.log(`ok: guard ${g} broken -> red (${(red[0] ?? '').slice(0, 80)})`);
        } else {
            fail++;
            console.log(`FAIL: guard ${g} broken, still green`);
        }
    }
    const badArgs: [string[], number][] = [[['--min-age', 'soon'], 2], [['--bogus'], 2]];
    for (const [a, code] of badArgs) {
        const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...a], { encoding: 'utf8' });
        if (r.status !== code) {
            fail++;
            console.log(`FAIL: ${a.join(' ')} exit ${r.status}`);
        }
    }
    // 400k chars shaped to hit a quadratic regex (found: url-password 22 s on 120 KB): each must finish under 1 s
    const N = 4e5;
    const A = 'a'.repeat(30);
    const nasty: Record<string, string> = { 'a-': 'a-'.repeat(N / 2), eyJ: 'eyJ'.repeat(N / 3), begin: '-----BEGIN PRIVATE KEY-----'.repeat(Math.trunc(N / 27)),
        'x+sk-ant': 'x' + ('sk-ant-' + A).repeat(Math.trunc(N / 37)), 'x+xox': 'x' + ('xoxb-' + A).repeat(Math.trunc(N / 35)), 'x+stripe': 'x' + ('sk_live_' + A).repeat(Math.trunc(N / 38)) };
    for (const [n, str] of Object.entries(nasty)) {
        const t = Date.now();
        findHits(str);
        if (Date.now() - t > 1000) {
            fail++;
            console.log(`FAIL: findHits on 400k of ${n} took ${Date.now() - t} ms`);
        }
    }
    const ages: [string, number | null][] = [['10m', 6e5], ['0', 0], ['30s', 3e4], ['2h', 72e5], ['5', 3e5], ['x', null]];
    for (const [v, ms] of ages) {
        if (parseAge(v) !== ms) {
            fail++;
            console.log('FAIL: parseAge ' + v);
        }
    }
    console.log(fail > 0 ? `scrub.mts selftest FAILED (${fail})` : 'scrub.mts selftest done');
    process.exitCode = fail > 0 ? 1 : 0;
}

async function main(argv: string[]): Promise<void> {
    if (argv[0] === '--selftest') {
        await selftest();
        return;
    }
    const known = new Set(['--apply', '--json', '--root', '--min-age']);
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i] ?? '';
        if (!known.has(a)) {
            console.error(`unknown argument ${a}\nusage: node scrub.mts [--apply] [--root <dir>] [--min-age 10m] [--json] | --selftest`);
            process.exit(2);
        }
        if (a === '--root' || a === '--min-age') {
            i++;
        }
    }
    const flag = (n: string): string | undefined => {
        const i = argv.indexOf(n);
        return i < 0 ? undefined : argv[i + 1];
    };
    const minAgeMs = flag('--min-age') === undefined ? 6e5 : parseAge(flag('--min-age'));
    if (minAgeMs === null) {
        console.error(`--min-age needs a duration like 10m, 30s, 2h; got "${flag('--min-age') ?? ''}"`);
        process.exit(2);
    }
    if (argv.includes('--root') && !has(flag('--root'))) {
        console.error('--root needs a directory');
        process.exit(2);
    }
    const cfg = resolve(flag('--root') ?? process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'));
    const R = await run({ cfg, apply: argv.includes('--apply'), minAgeMs, only: argv.includes('--root') });
    console.log(argv.includes('--json') ? JSON.stringify(R, null, 1) : render(R));
    if (R.failed.length > 0 && R.mode === 'apply') {
        process.exitCode = 1;
    }
}

if (has(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).catch((e: unknown) => {
        console.error(stackOf(e));
        process.exit(1);
    });
}
