// Which Claude chats are live. Pid alone lies: the desktop app keeps a finished chat's claude.exe alive, and a pid can
// be reused. A chat is live when its pid runs with the recorded start time, it has not ended (the SessionEnd hook
// writes <cfg>/makarasty/ended/<sessionId>) and its last transcript EVENT is under MAKARASTY_LIVE_IDLE_MIN (30)
// minutes old. The event time is the `timestamp` of the last JSONL record, never the file mtime (a copy resets mtimes) [M55].
// Self-check: node live.mjs --selftest
import assert from 'node:assert/strict';
import type { Stats } from 'node:fs';
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asList, asRec, errCode, num, parse, str } from './json.mjs';

export type ChatState = 'live' | 'idle' | 'ended' | 'dead';
/** A Claude Code chat found under <config>/sessions. unknown: its file is torn, so id and folder are not known. */
export interface Chat {
    id: string;
    pid: number;
    cwd: string;
    root: string;
    state: ChatState;
    idleMin: number | null;
    title: string;
    unknown?: true;
}
/** The part of a process-list row the liveness rule reads: the pid and the start time as a text of a number. */
export interface ProcRow {
    readonly pid: number | string;
    readonly start?: string | undefined;
}

const ls = (d: string): string[] => {
    try {
        return readdirSync(d);
    } catch {
        return [];
    }
};
const lst = (p: string): Stats | null => {
    try {
        return statSync(p);
    } catch {
        return null;
    }
};
const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return errCode(e) === 'EPERM';
    }
};

function readTail(file: string, bytes: number, fromEnd: boolean): string {
    let fd: number | undefined = undefined;
    try {
        fd = openSync(file, 'r');
        const size = fstatSync(fd).size;
        const len = Math.min(size, bytes);
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, fromEnd ? size - len : 0);
        return buf.toString('utf8');
    } catch {
        return '';
    } finally {
        if (fd !== undefined) {
            closeSync(fd);
        }
    }
}

/** ms of the last record that carries a `timestamp`, or null. */
export function lastEvent(file: string): number | null {
    const lines = readTail(file, 65536, true).split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
        // a cut first line or a record without a timestamp reads as NaN
        const t = Date.parse(str(asRec(parse(lines[i] ?? ''))['timestamp']));
        if (t > 0) {
            return t;
        }
    }
    return null;
}

function titleOf(file: string): string {
    // 256 KB: hooks, attachments and skill listings come before the first prompt
    for (const l of readTail(file, 262144, false).split('\n')) {
        // a cut last line does not parse and reads as an empty record
        const r = asRec(parse(l));
        const c = asRec(r['message'])['content'];
        if (r['type'] !== 'user' || r['isMeta'] === true) {
            continue;
        }
        const s = typeof c === 'string' ? c : asList(c).map(asRec).filter((x) => x['type'] === 'text').map((x) => str(x['text'])).join(' ');
        if (s.trim() !== '' && !s.trimStart().startsWith('<')) {
            return s.replace(/\s+/gu, ' ').trim().slice(0, 50);
        }
    }
    return '';
}

function readSessionFile(f: string): Record<string, unknown> | null {
    for (let i = 0; i < 3; i++) {
        try {
            const j: unknown = JSON.parse(readFileSync(f, 'utf8'));
            return asRec(j);
        } catch (e) {
            if (errCode(e) === 'ENOENT') {
                break;
            }
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
    return null;
}

export function chats({ procs, now = Date.now() }: { procs?: readonly ProcRow[] | undefined; now?: number } = {}): Chat[] {
    const cfgDir = process.env['CLAUDE_CONFIG_DIR'];
    const cfgs = [...new Set([cfgDir, join(homedir(), '.claude')].filter((d): d is string => d !== undefined && d !== '').map((d) => resolve(d)))];
    const byPid = new Map((procs ?? []).map((p) => [Number(p.pid), p]));
    const idleEnv = process.env['MAKARASTY_LIVE_IDLE_MIN'] ?? '';
    const limit = idleEnv === '' ? 30 : Number(idleEnv);
    const out: Chat[] = [];
    for (const cfg of cfgs) {
        const dir = join(cfg, 'sessions');
        // sessionId -> path, read once per config dir
        let transcripts: Map<string, string> | null = null;
        const transcript = (id: string): string | undefined => {
            if (transcripts === null) {
                transcripts = new Map();
                for (const p of ls(join(cfg, 'projects'))) {
                    for (const n of ls(join(cfg, 'projects', p))) {
                        if (n.endsWith('.jsonl')) {
                            transcripts.set(n.slice(0, -6), join(cfg, 'projects', p, n));
                        }
                    }
                }
            }
            return transcripts.get(id);
        };
        for (const n of ls(dir)) {
            if (!n.endsWith('.json')) {
                continue;
            }
            const f = join(dir, n);
            const j = readSessionFile(f);
            if (j === null) {
                // torn: a chat rewriting it holds everything; a file broken for 10 minutes is a crash's leftover
                const pid = parseInt(n, 10);
                if (pid > 0 && alive(pid) && now - (lst(f)?.mtimeMs ?? 0) < 600e3) {
                    out.push({ id: '', pid, cwd: '', root: '', state: 'live', idleMin: null, title: '', unknown: true });
                }
                continue;
            }
            const pid = num(j['pid'], Number(j['pid']) || 0);
            if (pid === 0) {
                continue;
            }
            const p = byPid.get(pid);
            const id = str(j['sessionId']);
            const cwd = str(j['cwd']);
            let root = cwd;
            for (let d = root; d !== '' && dirname(d) !== d; d = dirname(d)) {
                if (lst(join(d, '.git')) !== null) {
                    root = d;
                    break;
                }
            }
            // Start times are compared only when both parse to a positive number: a snapshot's '' (no CreationDate) is no time.
            const ps = Number(p?.start);
            const js = Number(j['procStart']);
            const run = ps > 0 && js > 0 ? Math.abs(ps - js) < 2e7 : alive(pid);
            const c: Chat = { id, pid, cwd, root, state: 'dead', idleMin: null, title: '' };
            out.push(c);
            if (!run) {
                continue;
            }
            const t = id === '' ? undefined : transcript(id);
            let e: number | null = null;
            if (t !== undefined) {
                c.title = titleOf(t);
                e = lastEvent(t);
                if (e !== null) {
                    c.idleMin = (now - e) / 60000;
                }
            }
            // An ended marker older than the transcript's last event is stale: the chat was resumed under the same id.
            const mk = id === '' ? '' : join(cfg, 'makarasty', 'ended', id);
            let ended = mk !== '' && existsSync(mk);
            if (ended && e !== null) {
                let at = NaN;
                try {
                    at = Date.parse(readFileSync(mk, 'utf8').trim());
                } catch {
                    // not a file
                }
                if (!(at > 0)) {
                    at = lst(mk)?.mtimeMs ?? 0;
                }
                if (at < e) {
                    ended = false;
                }
            }
            c.state = ended ? 'ended' : c.idleMin !== null && c.idleMin >= limit ? 'idle' : 'live';
        }
    }
    return out;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--selftest')) {
    const cfg = mkdtempSync(join(tmpdir(), 'live-selftest-'));
    const prev = process.env['CLAUDE_CONFIG_DIR'];
    process.env['CLAUDE_CONFIG_DIR'] = cfg;
    // hermetic: the home config is the same temp folder
    process.env['USERPROFILE'] = cfg;
    process.env['HOME'] = cfg;
    try {
        const now = Date.now();
        const iso = (m: number): string => new Date(now - m * 60000).toISOString();
        mkdirSync(join(cfg, 'sessions'), { recursive: true });
        mkdirSync(join(cfg, 'projects', 'p'), { recursive: true });
        mkdirSync(join(cfg, 'makarasty', 'ended'), { recursive: true });
        const sess = (pid: number, sessionId: string, extra: Record<string, unknown> = {}): void => {
            writeFileSync(join(cfg, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, cwd: cfg, ...extra }));
        };
        const tr = (id: string, recs: readonly Record<string, unknown>[]): void => {
            writeFileSync(join(cfg, 'projects', 'p', `${id}.jsonl`), `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`);
        };
        const user = (text: string, m: number): Record<string, unknown> => ({ type: 'user', message: { content: text }, timestamp: iso(m) });
        const P = process.pid;
        const DEAD = 2147483000;
        sess(P, 'live1');
        tr('live1', [{ type: 'user', message: { content: '<ide>x' }, timestamp: iso(500) }, user('hello\nworld title', 400), { type: 'assistant', timestamp: iso(2) }, { type: 'summary' }]);
        sess(P + 1e6, 'idle1');
        // pid P+1e6 is not running: so give idle its own live pid below
        tr('idle1', [user('old', 300)]);
        sess(DEAD, 'dead1');
        tr('dead1', [user('x', 1)]);
        sess(P + 2e6, 'end1');
        tr('end1', [user('x', 1)]);
        sess(P + 3e6, 'none1');
        writeFileSync(join(cfg, 'makarasty', 'ended', 'end1'), 'x');
        writeFileSync(join(cfg, 'sessions', `${P + 4e6}.json`), '{ torn');
        // a snapshot makes the fake pids "run" with a matching start; one entry disagrees on the start time
        const procs: ProcRow[] = [P + 1e6, P + 2e6, P + 3e6].map((pid) => ({ pid, start: '1000' })).concat([{ pid: P, start: '5' }]);
        sess(P + 1e6, 'idle1', { procStart: '1000' });
        sess(P + 2e6, 'end1', { procStart: '1000' });
        sess(P + 3e6, 'none1', { procStart: '1000' });
        sess(P, 'live1', { procStart: '5' });
        sess(P + 5e6, 'reuse1', { procStart: '999999999' });
        procs.push({ pid: P + 5e6, start: '1000' });
        tr('reuse1', [user('x', 1)]);
        // mtime is ignored: a fresh file whose last timestamp is old is idle
        const by = Object.fromEntries(chats({ procs, now }).map((c) => [c.id === '' ? `unknown${c.pid}` : c.id, c]));
        const get = (k: string): Chat => {
            const c = by[k];
            assert.ok(c, `chat ${k}`);
            return c;
        };
        assert.equal(get('live1').state, 'live');
        assert.ok((get('live1').idleMin ?? 0) >= 1.9 && (get('live1').idleMin ?? 9) < 3);
        assert.equal(get('live1').title, 'hello world title');
        assert.equal(get('idle1').state, 'idle');
        assert.ok((get('idle1').idleMin ?? 0) >= 299);
        assert.equal(get('dead1').state, 'dead');
        assert.equal(get('end1').state, 'ended');
        assert.equal(get('none1').state, 'live');
        assert.equal(get('none1').idleMin, null);
        assert.equal(get('reuse1').state, 'dead');
        // torn file, pid not running: skipped
        assert.equal(by[`unknown${P + 4e6}`], undefined);
        // torn file of a running pid: unknown and live
        rmSync(join(cfg, 'sessions', `${P + 4e6}.json`));
        writeFileSync(join(cfg, 'sessions', `${P}.json`), '{ torn');
        const u = chats({ now }).find((c) => c.unknown === true);
        assert.ok(u !== undefined && u.state === 'live' && u.id === '' && u.pid === P);
        // an old mtime on a file with a new timestamp stays live
        sess(P, 'live1');
        const old = new Date(now - 9e8);
        utimesSync(join(cfg, 'projects', 'p', 'live1.jsonl'), old, old);
        const stateOf = (procList?: ProcRow[]): ChatState | undefined => chats({ procs: procList, now }).find((c) => c.id === 'live1')?.state;
        assert.equal(stateOf(), 'live');
        assert.ok(Math.abs((lastEvent(join(cfg, 'projects', 'p', 'idle1.jsonl')) ?? 0) - (now - 300 * 60000)) < 1000);
        assert.equal(lastEvent(join(cfg, 'nothing.jsonl')), null);
        // a snapshot start of '' (no CreationDate) is no time: fall back to the pid, never read a running chat as dead
        sess(P, 'live1', { procStart: '5' });
        assert.equal(stateOf([{ pid: P, start: '' }]), 'live');
        assert.equal(stateOf([{ pid: P, start: '999999999' }]), 'dead', 'a real mismatch is still dead');
        // an ended marker older than the last transcript event is stale (resumed chat); a newer one stands. ISO content, else mtime
        const mk = join(cfg, 'makarasty', 'ended', 'live1');
        sess(P, 'live1');
        writeFileSync(mk, iso(10));
        assert.equal(stateOf(), 'live', 'marker older than the last event');
        writeFileSync(mk, new Date(now + 60000).toISOString());
        assert.equal(stateOf(), 'ended', 'marker newer than the last event');
        writeFileSync(mk, 'x');
        assert.equal(stateOf(), 'ended', 'no time inside: mtime (now) is newer');
        const past = new Date(now - 60 * 60000);
        utimesSync(mk, past, past);
        assert.equal(stateOf(), 'live', 'no time inside, old mtime');
        rmSync(mk);
        console.log('live.mjs selftest: ok');
    } finally {
        if (prev === undefined) {
            delete process.env['CLAUDE_CONFIG_DIR'];
        } else {
            process.env['CLAUDE_CONFIG_DIR'] = prev;
        }
        rmSync(cfg, { recursive: true, force: true });
    }
}
