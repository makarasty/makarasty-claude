// paths.mjs - what machine.mjs and map.mjs share: the one real form of a path (canon), a pattern's matches (expand), size
// and newest touch without following links (measure), a delete that unlinks links (wipe), and the folders never acted on
// (forbidden). Nothing here deletes anything but wipe, and wipe is called only by apply on a path the person granted.
import type { Stats } from 'node:fs';
import { chmodSync, lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { errCode } from '../lib/json.mjs';

export const WIN = process.platform === 'win32';
export const HOUR = 3600e3;
export const DAY = 24 * HOUR;
export const MB = 1 << 20;
export const GB = 1 << 30;

export const state = (): string => {
    const c = process.env['CLAUDE_CONFIG_DIR'] ?? '';
    return join(c === '' ? join(homedir(), '.claude') : c, 'makarasty');
};
export const norm = (p: string): string => {
    const r = resolve(p);
    return WIN ? r.toLowerCase() : r;
};
export const inside = (p: string, root: string): boolean => {
    const a = norm(p);
    const b = norm(root);
    return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
};
export const lst = (p: string): Stats | null => {
    try {
        return lstatSync(p);
    } catch {
        return null;
    }
};
export const ls = (d: string): string[] => {
    try {
        return readdirSync(d);
    } catch {
        return [];
    }
};
export const read = (f: string): string => {
    try {
        return readFileSync(f, 'utf8');
    } catch {
        return '';
    }
};
// 3 MB, not 0.00 GB
export const gb = (b: number | null | undefined): string => (b === null || b === undefined ? '? GB' : b >= GB / 10 ? `${(b / GB).toFixed(2)} GB` : `${Math.round(b / MB)} MB`);
export const ago = (t: number | null | undefined, now = Date.now()): string => {
    if (t === null || t === undefined || t === 0) {
        return '-';
    }
    return now - t < DAY ? `${Math.max(0, Math.round((now - t) / HOUR))}h` : `${Math.round((now - t) / DAY)}d`;
};
export const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const hash = (s: string): string => {
    let h = 7;
    for (const c of s) {
        h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
    }
    return h.toString(36);
};

// ---- paths ----------------------------------------------------------------------------------------------------

// The long form of the longest existing prefix of p. Realpath also resolves a junction on that prefix, so
// such a path comes back as its target; only 8.3 paths take this route, upgrade if one runs through a junction.
const longName = (p: string): string => {
    for (let d = p; dirname(d) !== d; d = dirname(d)) {
        if (lst(d) === null) {
            continue;
        }
        try {
            const r = realpathSync.native(d);
            return r.toLowerCase() === d.toLowerCase() ? p : r + p.slice(d.length);
        } catch {
            return p;
        }
    }
    return p;
};
// The one real form of an existing path, or null (refused): 8.3 names long, \\?\ and \\localhost\C$ as C:\, a junction or
// symlink in any parent followed. A leaf that is itself a link stays that link (the act is on it, not on its target).
// A leaf link under an 8.3 name keeps that name; no API gives a link's own long name, upgrade if it matters.
export function canon(p: string): string | null {
    if (!isAbsolute(p)) {
        return null;
    }
    try {
        let r = lst(p)?.isSymbolicLink() === true ? join(realpathSync.native(dirname(p)), basename(p)) : realpathSync.native(p);
        r = r.replace(/^\\\\\?\\UNC\\/iu, '\\\\').replace(/^\\\\\?\\/u, '');
        // \\localhost\C$\x is C:\x
        const m = /^\\\\([^\\]+)\\([A-Za-z])\$(?=\\|$)/u.exec(r);
        if (m?.[1] !== undefined && m[2] !== undefined && ['localhost', '127.0.0.1', '[::1]', hostname().toLowerCase()].includes(m[1].toLowerCase())) {
            r = `${m[2]}:${r.slice(m[0].length)}`;
        }
        // a share is not a drive path
        return WIN && !/^[A-Za-z]:\\/u.test(r) ? null : r;
    } catch {
        return null;
    }
}
// for the fixed lists (top folders, session roots) that every check compares against
const canonMemo = new Map<string, string>();
const canonOf = (p: string): string | null => {
    let c = canonMemo.get(p);
    if (c === undefined) {
        const r = canon(p);
        if (r === null) {
            return null;
        }
        c = r;
        canonMemo.set(p, c);
    }
    return c;
};
export const forms = (p: string): string[] => {
    const c = canonOf(p);
    return [...new Set([norm(p), ...(c === null ? [] : [norm(c)])])];
};
export const glob = (s: string): RegExp => new RegExp(`^${s.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replace(/\*/gu, '.*')}$`, 'iu');

// %VAR%, a leading ~, and * inside one path segment. An unknown or empty %VAR% makes the pattern match nothing, so
// does a pattern that is not absolute. A * never enters a link: `Local\Application Data` is a junction back to Local.
export function expand(pattern: string): string[] {
    const p = pattern.replace(/^~(?=[\\/]|$)/u, homedir()).replace(/%([^%\\/]+)%/gu, (m: string, k: string) => {
        const v = process.env[k];
        return v === undefined || v === '' ? m : v;
    });
    if (/%[^%\\/]+%/u.test(p) || !/^([A-Za-z]:[\\/]|\/)/u.test(p)) {
        return [];
    }
    // An 8.3 name (C:\Users\JOHNSM~1, often in %TEMP%) would never match a process's long path: take the long form.
    const segs = (/~\d/u.test(p) ? longName(p) : p).split(/[\\/]+/u);
    let out = [(segs[0] ?? '') + sep];
    for (const s of segs.slice(1)) {
        if (s === '') {
            continue;
        }
        if (!s.includes('*')) {
            out = out.map((b) => join(b, s));
            continue;
        }
        const re = glob(s);
        out = out.flatMap((b) => ls(b).filter((n) => re.test(n)).map((n) => join(b, n)).filter((f) => lst(f)?.isSymbolicLink() !== true));
    }
    return out.filter((f) => lst(f) !== null);
}

export interface Meas {
    bytes: number;
    newest: number;
    files: number;
    links: number;
    denied: number;
    partial: boolean;
    maxPath: number;
}

// Size, newest touch and links of a path, without following links. "Newest" takes every file's and folder's
// modified and created time: an unzip or a copy keeps old modified dates but is created now, and an empty
// folder a tool just made has no file to date it. A rule over files a tool rewrites in place keeping their
// modified date (scrub does, on transcripts and handoffs) sets ageBy: "modified".
export function measure(p: string, now = Date.now(), birth = true): Meas {
    const r: Meas = { bytes: 0, newest: 0, files: 0, links: 0, denied: 0, partial: false, maxPath: p.length };
    // modified and created time; a future date reads as now: young. A folder moved in keeps both, so it
    // reads as old (ctime would catch it, but any attribute change resets ctime and no test can set it back).
    const seen = (st: Stats): void => {
        r.newest = Math.max(r.newest, Math.min(Math.max(st.mtimeMs, birth ? st.birthtimeMs : 0), now));
    };
    const s = lst(p);
    if (s === null) {
        return r;
    }
    if (s.isSymbolicLink()) {
        r.links = 1;
        return r;
    }
    seen(s);
    if (!s.isDirectory()) {
        r.bytes = s.size;
        r.files = 1;
        return r;
    }
    const stack = [p];
    let n = 0;
    for (let d = stack.pop(); d !== undefined; d = stack.pop()) {
        let ents;
        try {
            ents = readdirSync(d, { withFileTypes: true });
        } catch {
            r.denied++;
            continue;
        }
        for (const e of ents) {
            if (++n > 3e6) {
                r.partial = true;
                return r;
            }
            const f = join(d, e.name);
            r.maxPath = Math.max(r.maxPath, f.length);
            if (e.isSymbolicLink()) {
                r.links++;
                continue;
            }
            try {
                const st = lstatSync(f);
                seen(st);
                if (e.isDirectory()) {
                    stack.push(f);
                } else {
                    r.bytes += st.size;
                    r.files++;
                }
            } catch {
                r.denied++;
            }
        }
    }
    return r;
}

// Deletes p for good, unlinking links instead of entering them and carrying on past files in use (rd /s does the
// same; a Node rmSync stops at the first locked file). Returns how many entries it could not remove.
export function wipe(p: string): number {
    let left = 0;
    const rm = (f: string, isDir: boolean, isLink: boolean): void => {
        try {
            if (isLink) {
                try {
                    unlinkSync(f);
                } catch {
                    rmdirSync(f);
                }
                return;
            }
            if (isDir) {
                for (const e of readdirSync(f, { withFileTypes: true })) {
                    rm(join(f, e.name), e.isDirectory(), e.isSymbolicLink());
                }
                rmdirSync(f);
                return;
            }
            try {
                unlinkSync(f);
            } catch (e) {
                if (errCode(e) !== 'EPERM') {
                    throw e;
                }
                chmodSync(f, 0o666);
                unlinkSync(f);
            }
        } catch {
            left++;
        }
    };
    const s = lst(p);
    if (s !== null) {
        rm(p, s.isDirectory(), s.isSymbolicLink());
    }
    return left;
}

// The person's known folders where Windows keeps them (OneDrive\Desktop, a Documents moved to D:), from gather().
export const KNOWN: string[] = [];
// Local fixed and removable drive letters from gather(): a dead mapped network drive can hang statfs for minutes.
export const VOLS: string[] = [];

// A drive root, the home folder or above it, and the known top folders themselves are never acted on, nor
// anything inside the key and system folders.
export function forbidden(p: string): boolean {
    const c = canon(p);
    // cannot be resolved to one real path: not acted on
    if (c === null) {
        return true;
    }
    const ks = [norm(p), norm(c)];
    const hs = forms(homedir());
    if (ks.some((k) => dirname(k) === k || hs.some((h) => h === k || h.startsWith(k + sep)))) {
        return true;
    }
    const top = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music', 'OneDrive', '.claude', 'AppData',
        join('AppData', 'Local'), join('AppData', 'Roaming'), join('AppData', 'Local', 'Temp')].map((n) => join(homedir(), n));
    const env = ['LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'SystemRoot'].map((v) => process.env[v]);
    const prot = [...top, ...env, ...KNOWN].filter((x): x is string => x !== undefined && x !== '').flatMap(forms);
    if (ks.some((k) => prot.includes(k))) {
        return true;
    }
    const sys = process.env['SystemRoot'];
    const deep = [join(homedir(), '.ssh'), join(homedir(), '.gnupg'), ...(sys === undefined || sys === '' ? [] : [join(sys, 'System32')])];
    return deep.flatMap(forms).some((t) => ks.some((k) => inside(k, t)));
}
