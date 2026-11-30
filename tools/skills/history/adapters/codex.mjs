// Codex CLI rollouts: ${CODEX_HOME:-~/.codex}/sessions/YYYY/MM/DD/rollout-<time>-<uuid>.jsonl and
// archived_sessions/*.jsonl[.zst]. state_5.sqlite (table threads) is the cheap list of titles and folders; the
// rollouts hold the messages. thread_history_1.sqlite repeats the rollouts and is not read.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as zlib from 'node:zlib';
import { indexable } from '../mask.mjs';
import { bufferSource, envFirst, head, isObj, orElse, num, parseJson, scanLines, str, withFile } from '../util.mjs';
export const codexDir = () => envFirst(['CODEX_HOME'], join(homedir(), '.codex'));
const MAX_TEXT = 16000;
const NAME = /^rollout-.*?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(\.zst)?$/u;
// Blocks the CLI injects before the first real prompt.
const INJECTED = ['# AGENTS.md instructions', '<environment_context>', '<user_instructions>', '<INSTRUCTIONS>', '<permissions'];
const ls = (d) => { try {
    return readdirSync(d, { withFileTypes: true });
}
catch {
    return [];
} };
function rowOf(o, sid, ts) {
    const p = o['payload'];
    if (!isObj(p) || p['type'] !== 'message' || (p['role'] !== 'user' && p['role'] !== 'assistant') || !Array.isArray(p['content']))
        return undefined;
    const parts = [];
    for (const b of p['content']) {
        if (!isObj(b) || (b['type'] !== 'input_text' && b['type'] !== 'output_text'))
            continue;
        const t = str(b['text']);
        if (t !== undefined && !INJECTED.some((x) => t.startsWith(x)))
            parts.push(t);
    }
    const text = parts.join('\n').trim();
    return text ? { uid: str(p['id']) ?? null, sid, ts, role: p['role'], sub: false, text: indexable(text, MAX_TEXT) } : undefined;
}
function scan(src, file, from, deadlineMs, maxBytes) {
    const rows = [];
    const metas = [];
    const nextOffset = scanLines(src, from, deadlineMs, maxBytes, (line, complete) => {
        const h = head(line, 320);
        const meta = h.includes('"type":"session_meta"');
        if (!meta && !(h.includes('"type":"response_item"') && h.includes('"payload":{"type":"message"')))
            return complete;
        const o = parseJson(line);
        if (!isObj(o))
            return false;
        if (meta) {
            const cwd = isObj(o['payload']) ? str(o['payload']['cwd']) : undefined;
            if (cwd !== undefined)
                metas.push({ sid: file.sid, cwd });
            return true;
        }
        const ts = Date.parse(str(o['timestamp']) ?? '');
        const r = Number.isFinite(ts) ? rowOf(o, file.sid, ts) : undefined;
        if (r)
            rows.push(r);
        return true;
    });
    return { rows, metas, nextOffset };
}
const zstdOk = 'zstdDecompressSync' in zlib;
export function codexAdapter() {
    const skipped = {};
    const bump = (k) => { skipped[k] = (skipped[k] ?? 0) + 1; };
    return {
        agent: 'codex',
        discover(sinceMs) {
            const base = codexDir();
            const out = [];
            const add = (path, name) => {
                const m = NAME.exec(name);
                if (m?.[1] === undefined)
                    return;
                let s;
                try {
                    s = statSync(path);
                }
                catch {
                    return;
                }
                if (s.mtimeMs >= sinceMs)
                    out.push({ agent: 'codex', path, size: s.size, mtimeMs: s.mtimeMs, sid: m[1], sub: false });
            };
            const addFiles = (dir) => { for (const f of ls(dir))
                if (f.isFile())
                    add(join(dir, f.name), f.name); };
            // The day folders say when a rollout began; one that began before the window can still have grown into it, but a
            // chat resumed after a month has its newest messages in a new rollout of its own.
            const dayFloor = sinceMs ? new Date(sinceMs - 864e5).toISOString().slice(0, 10) : '';
            for (const y of ls(join(base, 'sessions')))
                for (const mo of ls(join(base, 'sessions', y.name)))
                    for (const d of ls(join(base, 'sessions', y.name, mo.name))) {
                        if (!d.isDirectory() || `${y.name}-${mo.name}-${d.name}` < dayFloor)
                            continue;
                        addFiles(join(base, 'sessions', y.name, mo.name, d.name));
                    }
            addFiles(join(base, 'archived_sessions'));
            return out;
        },
        parse(file, fromOffset, deadlineMs, maxBytes) {
            if (file.path.endsWith('.zst')) {
                // An archive never grows: it is decompressed whole and read in one go.
                if (!zstdOk) {
                    bump('zst (no zstd in this node)');
                    return { rows: [], metas: [], nextOffset: file.size };
                }
                try {
                    const buf = zlib.zstdDecompressSync(readFileSync(file.path));
                    const r = scan(bufferSource(buf), file, 0, deadlineMs, Infinity);
                    return { ...r, nextOffset: file.size };
                }
                catch {
                    bump('zst (unreadable)');
                    return { rows: [], metas: [], nextOffset: file.size };
                }
            }
            return withFile(file.path, (src) => scan(src, file, fromOffset, deadlineMs, maxBytes));
        },
        sessions() {
            return threads();
        },
        skipped: () => skipped,
    };
}
/** Titles and folders from the CLI's thread list; unreadable or missing means none. */
function threads() {
    const out = [];
    try {
        const db = new DatabaseSync(join(codexDir(), 'state_5.sqlite'), { readOnly: true });
        try {
            for (const r of db.prepare('select id, cwd, title, first_user_message, created_at_ms, updated_at_ms, archived from threads').all()) {
                const id = str(r['id']);
                if (id === undefined)
                    continue;
                out.push({ sid: id, cwd: str(r['cwd']), title: orElse(str(r['title']), str(r['first_user_message'])?.slice(0, 80) ?? ''), createdMs: num(r['created_at_ms']), lastMs: num(r['updated_at_ms']), archived: num(r['archived']) === 1 });
            }
        }
        finally {
            db.close();
        }
    }
    catch {
        // no thread list
    }
    return out;
}
