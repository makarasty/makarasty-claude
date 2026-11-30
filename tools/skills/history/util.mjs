// Small typed helpers: JSON narrowing, line scanning over a file or a buffer, time and path formatting.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
export const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const str = (v) => (typeof v === 'string' ? v : undefined);
export const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
export function parseJson(b) {
    try {
        return JSON.parse(typeof b === 'string' ? b : b.toString('utf8'));
    }
    catch {
        return undefined;
    }
}
export function bufferSource(buf) {
    return { size: buf.length, read: (pos, len) => buf.subarray(pos, pos + len) };
}
/** Runs `use` with a file as a Source and closes it afterwards. */
export function withFile(path, use) {
    const fd = openSync(path, 'r');
    try {
        const size = fstatSync(fd).size;
        return use({
            size,
            read: (pos, len) => { const b = Buffer.allocUnsafe(len); const n = readSync(fd, b, 0, len, pos); return b.subarray(0, n); },
        });
    }
    finally {
        closeSync(fd);
    }
}
const CHUNK = 4 << 20;
/**
 * Calls `onLine` for every complete line from `from`, stopping at the end, `deadlineMs` or about `maxBytes`.
 * Returns the offset after the last line consumed. A last line with no newline (`complete` false) counts only when
 * `onLine` returns true for it (it parsed), so a line still being written is read again next time.
 */
export function scanLines(src, from, deadlineMs, maxBytes, onLine) {
    let pos = from;
    let consumed = from;
    let carry = Buffer.alloc(0);
    while (pos < src.size && Date.now() < deadlineMs && pos - from < maxBytes) {
        const chunk = src.read(pos, Math.min(CHUNK, src.size - pos));
        if (!chunk.length)
            break;
        pos += chunk.length;
        const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
        let s = 0;
        for (;;) {
            const nl = buf.indexOf(10, s);
            if (nl < 0)
                break;
            onLine(buf.subarray(s, nl), true);
            s = nl + 1;
        }
        consumed += s;
        carry = buf.subarray(s);
    }
    if (carry.length && pos >= src.size && onLine(carry, false))
        consumed += carry.length;
    return consumed;
}
/** The first `n` bytes of a line as text, enough to tell what kind of record it is without parsing it. */
export const head = (line, n = 400) => line.toString('utf8', 0, Math.min(line.length, n));
const p2 = (n) => String(n).padStart(2, '0');
/** Local time, `2026-11-28 14:03`. */
export function stamp(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
/** `30d`, `12h`, `2w`, `all` -> the earliest epoch ms (0 = all). */
export function parseSince(v, now = Date.now()) {
    if (v === 'all')
        return 0;
    const m = /^(\d+)([hdw])$/u.exec(v);
    if (!m)
        return undefined;
    const units = { h: 3600e3, d: 864e5, w: 6048e5 };
    return now - Number(m[1]) * (units[m[2] ?? ''] ?? 0);
}
/** A chat's folder with a worktree path folded back to its main project, so one project reads as one name. */
export const projectOf = (cwd) => cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/ui, '');
export const tail2 = (p) => p.split(/[\\/]/u).filter(Boolean).slice(-2).join('/');
export const oneLine = (s) => s.replace(/\s+/ug, ' ').trim();
export const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The first of these environment variables that is set and not empty, else `fallback`. */
export function envFirst(names, fallback) {
    for (const n of names) {
        const v = process.env[n];
        if (v !== undefined && v !== '')
            return v;
    }
    return fallback;
}
/** `s` unless it is missing or empty, then `fallback`. */
export const orElse = (s, fallback) => (s === undefined || s === '' ? fallback : s);
/** `text` parsed as one JSON object; undefined when it is not JSON or not an object. */
export function jsonObj(text) {
    const v = parseJson(text);
    return isObj(v) ? v : undefined;
}
/** An environment switch: set to anything but the empty string. */
export const envFlag = (name) => envFirst([name], '') !== '';
