#!/usr/bin/env node
// residents.mjs - long-running dev processes (tsc --watch, tsc --lsp, vite and other dev servers, headless browsers of
// automation, heavy.mjs wrappers) and whose they are. READ ONLY: it lists and judges, it never ends anything. Ending
// one is the operator's yes, then `taskkill /PID <n> /F` leaves first (cleanup SKILL.md step 4).
//
//   node residents.mjs [--all] [--json] [--idle <min>] [--sample <sec>]    list CANDIDATE and ASK (--all adds KEEP)
//   node residents.mjs --selftest
//
// The census in fleet-load.mjs --leftovers lists only orphans (parent gone). The desktop app keeps a finished chat's
// processes alive, so a watcher with a LIVE parent is the usual leak, and nothing named its owner. Here: the owner
// is found by the parent chain up to a `claude` chat pid (sessions/<pid>.json, state from ../lib/live.mjs) or to a
// terminal/IDE (the operator's). A process is a CANDIDATE only when all of these hold: it is old enough, its chat
// ended (or idle at least IDLE_MIN), its whole tree used no CPU in the sample window, and nothing is connected to
// its port. A terminal's or an unknown owner is ASK; a live chat, CPU use, a connection or a live chat in the same
// repo is KEEP. The thresholds are a decision, not a fit: [M69] has the first real numbers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asRec, errMsg, num, parse, str, toList } from '../lib/json.mjs';
import { chats } from '../lib/live.mjs';
import type { Chat } from '../lib/live.mjs';

const MB = 1 << 20;
const EPOCH = 11644473600000;
const idleEnv = process.env['MAKARASTY_RESIDENT_IDLE_MIN'] ?? '';
export const LIMITS = {
    // same 120 min as machine.mjs "ask the owner to close it if it is done"
    idleMin: idleEnv === '' ? 120 : Number(idleEnv),
    // SKILL.md: nothing under ten minutes is a leftover
    ageMin: 10,
    // tree CPU over the sample window; an idle watcher and a Node heap tick sit far below it [M69]
    cpuMs: 50,
    sampleSec: 3,
    // as machine.mjs: a 0-14 MB leftover (a Brave storage stub, a 13 MB node) is noise next to what it costs to read
    minMb: 20
};
export type Limits = typeof LIMITS;

/** One process of the snapshot. created: ms since the epoch (0 when unknown); cpu: 100 ns units; priv/ws/commit: bytes. */
export interface Proc {
    pid: number;
    ppid: number;
    name?: string;
    cmd?: string;
    start?: string;
    created?: number;
    cpu: number;
    priv?: number;
    ws?: number;
    commit?: number;
}
export interface Tcp {
    pid: number;
    state: string;
    lp: number;
}
export interface Snap {
    procs: Proc[];
    tcp: Tcp[];
}
export type Owner =
    | { kind: 'chat'; id: string; title: string; state: string; idleMin: number | null; root: string }
    | { kind: 'chatapp' }
    | { kind: 'terminal'; name: string; pid: number }
    | { kind: 'unknown' };
export type Verdict = 'CANDIDATE' | 'ASK' | 'KEEP';
export interface Row {
    pid: number;
    kind: string;
    mb: number;
    commitMb: number;
    has: string[];
    ageMin: number | null;
    ports: number[];
    conns: number;
    cpuMs: number;
    owner: Owner;
    cmd: string;
    /** leaves first */
    pids: number[];
    created: number | null;
    /** ms since epoch: pid reuse check before taskkill */
    pidCreated: Record<number, number | null>;
    verdict: Verdict;
    why: string[];
}
type OwnerFound = { kind: 'chat'; chat: Chat } | { kind: 'chatapp' } | { kind: 'terminal'; name: string; pid: number } | { kind: 'unknown' };

// ---- classes: what counts as a resident. First match wins; browsers and wrappers are matched by name and flags. ----
const PROG = (n: string): RegExp => new RegExp(`(^|[\\\\/\\s"'])(${n})(\\.exe|\\.js|\\.mjs|\\.cmd)?(?=["'\\s]|$)`, 'iu');
const TSC = PROG('tsc|tsgo|vue-tsc');
const VITE = PROG('vite');
const WATCH = /(^|\s)(--watch|-w)(\s|$)/u;
const DEVCMD = /nodemon|tsx\s+watch|webpack-dev-server|\b(next|astro|nuxt|remix)\s+dev\b|react-scripts\s+start|\b(npm|pnpm|yarn|bun)(\.cmd)?\b.*\brun\s+(dev|start|serve|preview|watch)\b|dev-server|node(\.exe)?["']?\s+--watch\b/iu;
const BROWSER = /^(brave|chrome|chromium|msedge|headless_shell)(\.exe)?$/iu;
const AUTOMATION = /playwright|puppeteer_dev_chrome_profile|--headless|--remote-debugging-pipe/iu;

export function classOf(p: { cmd?: string; name?: string }, listens = false): string | null {
    const cmd = p.cmd ?? '';
    const name = p.name ?? '';
    // a chat's own process is never a candidate
    if (/^claude(.exe)?$/iu.test(name)) {
        return null;
    }
    // the operator's own Brave is never listed
    if (BROWSER.test(name)) {
        return AUTOMATION.test(cmd) ? 'automation browser' : null;
    }
    // names the test run it wraps, so before the one-shot test below
    if (/[\\/]heavy\.mjs/iu.test(cmd)) {
        return 'heavy.mjs wrapper';
    }
    // a one-shot run is the census's
    if (/vitest|jest/iu.test(cmd) && !WATCH.test(cmd)) {
        return null;
    }
    if (TSC.test(cmd) && /(^|\s)--lsp(\s|$)/u.test(cmd)) {
        return 'tsc --lsp';
    }
    if (TSC.test(cmd) && WATCH.test(cmd)) {
        return 'tsc --watch';
    }
    if (VITE.test(cmd) || DEVCMD.test(cmd)) {
        return 'dev server';
    }
    if (listens && /^(node|bun)(\.exe)?$/iu.test(name)) {
        return 'dev server';
    }
    return null;
}

// ---- owners ---------------------------------------------------------------------------------------------------
const TERMINAL = /^(cmd|powershell|pwsh|bash|sh|zsh|windowsterminal|openconsole|wt|code|cursor|explorer|conhost|mintty|alacritty|wezterm)(\.exe)?$/iu;
const CHATSHELL = /[\\/]\.claude[\\/]shell-snapshots[\\/]snapshot-|[\\/]Temp[\\/]claude[\\/][^\\/]+[\\/][0-9a-f]{8}-[0-9a-f-]{27}[\\/]/iu;
// a parent created after its child is no parent: both times must be known
const younger = (parent: Proc, child: Proc): boolean => (parent.created ?? 0) > 0 && (child.created ?? 0) > 0 && (parent.created ?? 0) > (child.created ?? 0);

// The nearest ancestor that is a chat's claude process, else a terminal/IDE, else unknown. A parent counts only if it
// was created before its child (pids are reused), the same test the census makes. A session id in a command line is a chat's too.
export function ownerOf(p: Proc, byPid: ReadonlyMap<number, Proc>, chatByPid: ReadonlyMap<number, Chat>, chatList: readonly Chat[]): OwnerFound {
    let q = p;
    for (let i = 0; i < 40; i++) {
        const par = byPid.get(q.ppid);
        if (par === undefined || par === q || younger(par, q)) {
            break;
        }
        const c = chatByPid.get(par.pid);
        if (c !== undefined) {
            return { kind: 'chat', chat: c };
        }
        q = par;
    }
    const withId = chatList.filter((c) => c.id !== '' && (p.cmd ?? '').includes(c.id));
    // a chat resumed after a crash is listed dead and live: the live one owns it
    const byId = withId.find((c) => c.state !== 'dead') ?? withId[0];
    if (byId !== undefined) {
        return { kind: 'chat', chat: byId };
    }
    // a Claude chat's shell (or any claude ancestor) is the chat's or the app's, never the operator's terminal
    let term: Proc | null = null;
    const first = byPid.get(p.ppid);
    let a: Proc | undefined = first !== undefined && younger(first, p) ? undefined : first;
    for (let i = 0; a !== undefined && i < 40; i++) {
        if (/^claude(.exe)?$/iu.test(a.name ?? '')) {
            return { kind: 'chatapp' };
        }
        if (term === null && TERMINAL.test(a.name ?? '')) {
            if (CHATSHELL.test(a.cmd ?? '')) {
                return { kind: 'chatapp' };
            }
            term = a;
        }
        const next = byPid.get(a.ppid);
        if (next === undefined || younger(next, a)) {
            break;
        }
        a = next;
    }
    return term === null ? { kind: 'unknown' } : { kind: 'terminal', name: term.name ?? '', pid: term.pid };
}

// ---- the pure part: a snapshot in, rows out ---------------------------------------------------------------------
// snap: { procs: [{pid, ppid, name, cmd, created (ms), cpu (100 ns), priv, ws}], tcp: [{pid, state, lp}] }
// later: Map pid -> cpu (100 ns) from the second sample. chatList: live.mjs chats().
export function analyse(snap: Snap, later: ReadonlyMap<number, number>, chatList: readonly Chat[], now = Date.now(), lim: Limits = LIMITS): Row[] {
    const procs = snap.procs;
    const byPid = new Map(procs.map((p) => [p.pid, p]));
    // live and idle chat CLIs; a dead chat's pid is reused by anything (claude.exe is excluded by name)
    const chatPids = new Set(chatList.filter((c) => c.pid > 0 && c.state !== 'dead').map((c) => c.pid));
    const chatByPid = new Map(chatList.filter((c) => c.state !== 'dead' && c.pid > 0).map((c) => [c.pid, c]));
    // pid -> ports ; local port -> established count
    const listen = new Map<number, number[]>();
    const est = new Map<string, number>();
    for (const t of snap.tcp) {
        if (t.state === 'Listen') {
            listen.set(t.pid, [...(listen.get(t.pid) ?? []), t.lp]);
        } else if (t.state === 'Established') {
            est.set(`${t.pid}:${t.lp}`, (est.get(`${t.pid}:${t.lp}`) ?? 0) + 1);
        }
    }
    const kids = new Map<number, Proc[]>();
    for (const p of procs) {
        if (p.ppid !== p.pid) {
            kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
        }
    }
    const tree = (p: Proc, seen = new Set<number>()): Proc[] => {
        if (seen.has(p.pid)) {
            return [];
        }
        seen.add(p.pid);
        return [p, ...(kids.get(p.pid) ?? []).filter((k) => !chatPids.has(k.pid) && !younger(p, k)).flatMap((k) => tree(k, seen))];
    };
    const kindOf = new Map(procs.map((p) => [p.pid, chatPids.has(p.pid) ? null : classOf(p, listen.has(p.pid))]));
    const rows: Row[] = [];
    for (const p of procs) {
        const kind = kindOf.get(p.pid);
        if (kind === null || kind === undefined) {
            continue;
        }
        const par = byPid.get(p.ppid);
        // not the root of its kind
        if (par !== undefined && kindOf.get(par.pid) === kind && !younger(par, p)) {
            continue;
        }
        const all = tree(p);
        const ports = [...new Set(all.flatMap((x) => listen.get(x.pid) ?? []))];
        const conns = all.reduce((s, x) => s + (listen.get(x.pid) ?? []).reduce((n, lp) => n + (est.get(`${x.pid}:${lp}`) ?? 0), 0), 0);
        // a pid gone in the window adds nothing
        const cpuMs = all.reduce((s, x) => s + Math.max(0, ((later.get(x.pid) ?? x.cpu) - x.cpu) / 1e4), 0);
        const found = ownerOf(p, byPid, chatByPid, chatList);
        const ageMin = (p.created ?? 0) > 0 ? (now - (p.created ?? 0)) / 60000 : null;
        const owner: Owner = found.kind === 'chat'
            ? { kind: 'chat', id: found.chat.id, title: found.chat.title, state: found.chat.state, idleMin: found.chat.idleMin === null ? null : Math.round(found.chat.idleMin), root: found.chat.root }
            : found;
        const row: Row = {
            pid: p.pid,
            kind,
            mb: Math.round(all.reduce((s, x) => s + (x.priv ?? x.ws ?? 0), 0) / MB),
            commitMb: Math.round(all.reduce((s, x) => s + (x.commit ?? 0), 0) / MB),
            has: [...new Set(all.map((x) => kindOf.get(x.pid)).filter((k): k is string => k !== null && k !== undefined && k !== kind))],
            ageMin: ageMin === null ? null : Math.round(ageMin),
            ports,
            conns,
            cpuMs: Math.round(cpuMs),
            owner,
            cmd: (p.cmd ?? p.name ?? '').slice(0, 140),
            pids: all.map((x) => x.pid).reverse(),
            created: (p.created ?? 0) > 0 ? (p.created ?? null) : null,
            pidCreated: Object.fromEntries(all.map((x) => [x.pid, (x.created ?? 0) > 0 ? (x.created ?? null) : null])),
            verdict: 'KEEP',
            why: []
        };
        const w = row.why;
        if (ageMin !== null && ageMin < lim.ageMin) {
            w.push(`started ${Math.round(ageMin)} min ago, under ${lim.ageMin}`);
        }
        if (row.cpuMs > lim.cpuMs) {
            w.push(`working: ${row.cpuMs} ms of CPU in the ${lim.sampleSec} s sample`);
        }
        if (conns > 0) {
            w.push(`${conns} connection(s) on its port ${ports.join(',')}: somebody is using it`);
        }
        if (owner.kind === 'chat') {
            const idle = owner.idleMin ?? 0;
            const done = owner.state === 'ended' || owner.state === 'dead' || (owner.state === 'idle' && idle >= lim.idleMin);
            if (done) {
                // another chat working in the same repo may use it
                const mate = chatList.find((c) => c.id !== owner.id && c.root !== '' && c.root === owner.root && (c.state === 'live' || (c.state === 'idle' && (c.idleMin ?? 0) < lim.idleMin)));
                if (mate !== undefined) {
                    row.verdict = w.length > 0 ? 'KEEP' : 'ASK';
                    w.push(`chat ${mate.id.slice(0, 8)} works in the same repo`);
                } else if (w.length === 0) {
                    row.verdict = 'CANDIDATE';
                }
                if (row.verdict === 'CANDIDATE') {
                    w.push(`owner chat ${owner.state === 'ended' || owner.state === 'dead' ? 'ended' : `idle ${owner.idleMin} min`}; no CPU, ${ports.length > 0 ? `port ${ports.join(',')} has no connection` : 'no port'}`);
                }
            } else {
                w.push(owner.state === 'idle' ? `owner chat idle ${owner.idleMin} min, under ${lim.idleMin}` : 'owner chat is live');
            }
        } else if (w.length === 0) {
            row.verdict = 'ASK';
            if (owner.kind === 'chatapp') {
                w.push('owner is a Claude chat or the desktop app (chat not identified)');
            } else if (owner.kind === 'terminal') {
                w.push(`started from a terminal or IDE (${owner.name} pid ${owner.pid}): the operator's`);
            } else {
                w.push('owner not found (parent gone or link broken)');
            }
        }
        rows.push(row);
    }
    // a resident inside another resident's tree (a `bun run dev` that runs tsc --watch) is that row's, not a second one
    const inner = new Set(rows.filter((r) => rows.some((o) => o !== r && o.pids.includes(r.pid) && o.pids.length > r.pids.length)).map((r) => r.pid));
    const order: readonly Verdict[] = ['CANDIDATE', 'ASK', 'KEEP'];
    return rows.filter((r) => !inner.has(r.pid)).sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict) || b.mb - a.mb);
}

// ---- the machine ------------------------------------------------------------------------------------------------
const PS = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$pf = @{}; Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | % { $pf[[int]$_.IDProcess] = [long]$_.WorkingSetPrivate }
$p = Get-CimInstance Win32_Process | % { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = $_.Name; cmd = $_.CommandLine; start = $(if ($_.CreationDate) { [string]$_.CreationDate.ToFileTimeUtc() } else { '' }); cpu = [long]($_.UserModeTime + $_.KernelModeTime); ws = [long]$_.WorkingSetSize; commit = [long]$_.PrivatePageCount; priv = $pf[[int]$_.ProcessId] } }
$t = Get-NetTCPConnection -ErrorAction SilentlyContinue | ? { $_.State -in 'Listen', 'Established' } | % { [pscustomobject]@{ pid = [int]$_.OwningProcess; state = [string]$_.State; lp = [int]$_.LocalPort } }
[pscustomobject]@{ procs = @($p); tcp = @($t) } | ConvertTo-Json -Depth 3 -Compress`;
const PS_CPU = String.raw`Get-CimInstance Win32_Process | % { "$($_.ProcessId) $([long]($_.UserModeTime + $_.KernelModeTime))" }`;
const ps = (s: string): { stdout: string; status: number | null } => {
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(s, 'utf16le').toString('base64')], { encoding: 'utf8', maxBuffer: 256 << 20, timeout: 120e3 });
    return { stdout: r.stdout, status: r.status };
};

function toProc(raw: unknown): Proc {
    const r = asRec(raw);
    const start = str(r['start']);
    const p: Proc = { pid: num(r['pid']), ppid: num(r['ppid']), name: str(r['name']), cmd: str(r['cmd']), start, cpu: num(r['cpu']), created: Number(start) > 0 ? Number(start) / 1e4 - EPOCH : 0 };
    if (typeof r['priv'] === 'number') {
        p.priv = r['priv'];
    }
    if (typeof r['ws'] === 'number') {
        p.ws = r['ws'];
    }
    if (typeof r['commit'] === 'number') {
        p.commit = r['commit'];
    }
    return p;
}

export function snapshot(): Snap {
    if (process.platform !== 'win32') {
        throw new Error('residents.mjs reads the Windows process table only in this version');
    }
    const r = ps(PS);
    const j = parse(r.stdout);
    if (j === undefined) {
        throw new Error(`the process list could not be read (powershell exit ${r.status}); nothing was judged`);
    }
    const rec = asRec(j);
    const procs = toList(rec['procs']).map(toProc);
    if (procs.length === 0) {
        throw new Error('the process list came back empty; nothing was judged');
    }
    const tcp = toList(rec['tcp']).map((x): Tcp => ({ pid: num(asRec(x)['pid']), state: str(asRec(x)['state']), lp: num(asRec(x)['lp']) }));
    return { procs, tcp };
}

export function sample(): Map<number, number> {
    const m = new Map<number, number>();
    for (const l of ps(PS_CPU).stdout.split(/\r?\n/u)) {
        const x = /^(\d+) (\d+)$/u.exec(l.trim());
        if (x?.[1] !== undefined && x[2] !== undefined) {
            m.set(Number(x[1]), Number(x[2]));
        }
    }
    return m;
}

// The whole read: one snapshot, a pause, a second CPU sample, the chats' states. Nothing is ended.
export function scan(lim: Limits = LIMITS): Row[] {
    const snap = snapshot();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, lim.sampleSec * 1000);
    const later = sample();
    const chatList = chats({ procs: snap.procs.map((p) => ({ pid: p.pid, start: p.start })) });
    return analyse(snap, later, chatList, Date.now(), lim);
}

export const line = (r: Row): string => {
    const o = r.owner;
    let who = 'owner unknown';
    if (o.kind === 'chat') {
        who = `chat ${o.id.slice(0, 8)}${o.title === '' ? '' : ` "${o.title}"`} (${o.state}${o.idleMin === null ? '' : `, idle ${o.idleMin} min`})`;
    } else if (o.kind === 'terminal') {
        who = `terminal ${o.name} ${o.pid}`;
    } else if (o.kind === 'chatapp') {
        who = 'a Claude chat or the desktop app (chat not identified)';
    }
    return [`${r.verdict.padEnd(9)} pid ${r.pid}  ${r.kind}  ${r.mb} MB (commit ${r.commitMb} MB)  ${r.ageMin ?? '?'} min  cpu ${r.cpuMs} ms  ${r.ports.length > 0 ? `port ${r.ports.join(',')} conns ${r.conns}` : 'no port'}  owner: ${who}`,
        `          ${r.cmd}${r.has.length > 0 ? `  [runs: ${r.has.join(', ')}]` : ''}`, `          ${r.why.join('; ')}`, ...(r.verdict === 'KEEP' ? [] : [`          pids leaves first: ${r.pids.join(' ')}`])].join('\n');
};

// ---- selftest ---------------------------------------------------------------------------------------------------
function selftest(): void {
    const now = 1e12;
    const min = (m: number): number => now - m * 60000;
    const P = (pid: number, ppid: number, name: string, cmd: string, age: number, priv = 10): Proc => ({ pid, ppid, name, cmd, created: min(age), cpu: 1e7, priv: priv * MB });
    const C = (id: string, pid: number, state: Chat['state'], idleMin: number | null, root: string, title = ''): Chat => ({ id, pid, cwd: root, root, state, idleMin, title });
    const procs = [
        P(1, 0, 'claude.exe', 'claude', 500), P(2, 0, 'claude.exe', 'claude', 500), P(3, 0, 'claude.exe', 'claude', 500), P(4, 0, 'claude.exe', 'claude', 500),
        // ended chat's watcher
        P(10, 1, 'node.exe', 'node tsc.js --watch --noCheck', 90, 5), P(11, 10, 'tsc.exe', 'C:\\x\\@typescript\\typescript-win32-x64\\lib\\tsc.exe --watch --noCheck', 90, 2000),
        // ended chat's lsp
        P(12, 1, 'tsc.exe', 'C:\\x\\tsc.exe --lsp --stdio', 90, 70),
        // chat 2 is live
        P(13, 2, 'node.exe', 'node C:\\r\\node_modules\\vite\\bin\\vite.js', 300, 500),
        // idle 200 min, but a browser is connected
        P(14, 3, 'node.exe', 'node C:\\r\\node_modules\\vite\\bin\\vite.js --port 5180', 300, 450),
        // idle chat, no connection, shares repo with live chat 2? (root differs: see chats)
        P(15, 3, 'node.exe', 'node dev-server.cjs', 300, 220),
        // chat 4 idle 40 min: under the limit
        P(16, 4, 'node.exe', 'node .review/tools/heavy.mjs "bunx vitest run"', 300, 15),
        // a terminal's
        P(20, 0, 'cmd.exe', 'cmd', 600), P(21, 20, 'node.exe', 'node tsc.js --watch', 90, 5), P(22, 21, 'tsc.exe', 'tsc.exe --watch --noCheck', 90, 2000),
        // young
        P(23, 1, 'node.exe', 'node dev-server.cjs', 5, 100),
        // working (cpu moves)
        P(24, 1, 'node.exe', 'node dev-server.cjs', 90, 100),
        // parent gone
        P(25, 999, 'node.exe', 'node vite.js', 90, 100),
        // a one-shot run is not a resident
        P(26, 1, 'node.exe', 'node vitest run', 90, 100),
        P(27, 1, 'brave.exe', 'brave.exe --headless --user-data-dir=C:\\Temp\\playwright_chromiumdev_profile-x', 90, 100), P(28, 27, 'brave.exe', 'brave.exe --headless --type=renderer playwright_chromiumdev_profile-x', 90, 100),
        // the operator's own browser
        P(29, 1, 'brave.exe', 'brave.exe', 90, 900),
        // listens, owner done: still a dev server
        P(30, 3, 'node.exe', 'node other.js', 300, 100),
        // under a chat whose root another live chat shares
        P(31, 5, 'node.exe', 'node vite.js', 300, 100)
    ];
    procs.push(P(5, 0, 'claude.exe', 'claude', 500));
    const chatList = [
        C('aaaaaaaa-1', 1, 'ended', 300, 'C:\\r1', 'ended one'),
        C('bbbbbbbb-2', 2, 'live', 2, 'C:\\r2', 'live one'),
        C('cccccccc-3', 3, 'idle', 200, 'C:\\r3', 'idle old'),
        C('dddddddd-4', 4, 'idle', 40, 'C:\\r4', 'idle recent'),
        C('eeeeeeee-5', 5, 'idle', 200, 'C:\\r2', 'idle, repo shared with the live chat')
    ];
    const tcp: Tcp[] = [{ pid: 14, state: 'Listen', lp: 5180 }, { pid: 14, state: 'Established', lp: 5180 }, { pid: 15, state: 'Listen', lp: 5001 }, { pid: 30, state: 'Listen', lp: 7000 }, { pid: 15, state: 'Established', lp: 55555 }];
    const later = new Map(procs.map((p) => [p.pid, p.cpu]));
    // 500 ms
    later.set(24, (procs.find((p) => p.pid === 24)?.cpu ?? 0) + 5e6);
    const rows = analyse({ procs, tcp }, later, chatList, now);
    const by = new Map(rows.map((r) => [r.pid, r]));
    const v = (pid: number): Verdict | undefined => by.get(pid)?.verdict;
    const R = (pid: number): Row => {
        const r = by.get(pid);
        assert.ok(r, `row ${pid}`);
        return r;
    };
    assert.equal(v(10), 'CANDIDATE', 'the wrapper of an ended chat\'s tsc --watch is the root, and its tree holds the native tsc');
    assert.equal(R(10).mb, 2005, 'the tree is summed: 5 + 2000 MB');
    assert.deepEqual(R(10).pids, [11, 10], 'leaves first');
    assert.equal(by.get(11), undefined, 'the native child is not a second row');
    assert.equal(v(12), 'CANDIDATE');
    assert.equal(R(12).kind, 'tsc --lsp');
    assert.equal(v(13), 'KEEP');
    assert.match(R(13).why[0] ?? '', /live/u);
    assert.equal(v(14), 'KEEP');
    assert.match(R(14).why.join(), /connection/u);
    assert.equal(v(15), 'CANDIDATE', 'a port with no connection on it (55555 is a client socket, not its port) and a done owner');
    assert.equal(v(16), 'KEEP');
    assert.match(R(16).why[0] ?? '', /idle 40 min/u);
    assert.equal(v(21), 'ASK');
    assert.match(R(21).why[0] ?? '', /terminal/u);
    assert.equal(R(21).kind, 'tsc --watch');
    assert.equal(v(23), 'KEEP');
    assert.match(R(23).why[0] ?? '', /started 5 min/u);
    assert.equal(v(24), 'KEEP');
    assert.match(R(24).why.join(), /working/u);
    assert.equal(v(25), 'ASK', 'parent gone: unknown owner is asked, never a candidate');
    assert.equal(by.get(26), undefined, 'a one-shot vitest run is not listed');
    assert.equal(v(27), 'CANDIDATE');
    assert.equal(R(27).kind, 'automation browser');
    assert.equal(by.get(28), undefined, 'renderers are in the root\'s tree');
    assert.equal(by.get(29), undefined, 'the operator\'s own browser is never listed');
    assert.equal(v(30), 'CANDIDATE');
    assert.equal(R(30).kind, 'dev server');
    assert.equal(v(31), 'ASK', 'another live chat works in the same repo');
    // a watcher inside a dev server's tree is that row's, not a second row counting the same memory
    const nest = analyse({ procs: [P(1, 0, 'claude.exe', 'claude', 500), P(50, 1, 'cmd.exe', 'cmd /k "bun run dev"', 90, 1), P(51, 50, 'tsc.exe', 'tsc.exe --watch', 90, 1000)], tcp: [] }, new Map(), chatList.slice(0, 1), now);
    assert.equal(nest.length, 1);
    assert.equal(nest[0]?.pid, 50);
    assert.deepEqual(nest[0]?.has, ['tsc --watch']);
    assert.equal(nest[0]?.mb, 1001);
    // pid reuse: a "parent" created after its child is no parent
    const reuse = analyse({ procs: [P(1, 0, 'claude.exe', 'claude', 10), P(40, 1, 'node.exe', 'node vite.js', 90)], tcp: [] }, new Map(), [C('f-1', 1, 'ended', 1, 'C:\\x')], now);
    assert.equal(reuse[0]?.owner.kind, 'unknown', 'a chat pid created after the process is a reused pid');
    // a session id in the command line names the chat when the parent link broke (Git Bash)
    const viaId = analyse({ procs: [P(41, 999, 'node.exe', 'node C:\\Temp\\claude\\x\\f-1\\vite.js --watch', 90)], tcp: [] }, new Map(), [C('f-1', 7, 'ended', 1, 'C:\\x')], now);
    assert.equal(viaId[0]?.owner.kind, 'chat');
    // a chat's shell or a claude ancestor is the chat's or the app's, never "the operator's terminal"; a chat CLI is no candidate and no tree member
    const app = analyse({ procs: [P(1, 0, 'Claude.exe', 'Claude.exe', 500), P(60, 1, 'bash.exe', 'bash -c source C:/Users/x/.claude/shell-snapshots/snapshot-bash-1.sh', 400), P(61, 60, 'node.exe', 'node vite.js', 300), P(62, 0, 'bash.exe', 'bash -c source C:/Users/x/.claude/shell-snapshots/snapshot-bash-2.sh', 400), P(63, 62, 'node.exe', 'node vite.js', 300)], tcp: [] }, new Map(), [], now);
    assert.deepEqual(app.map((r) => [r.pid, r.verdict, r.owner.kind]), [[61, 'ASK', 'chatapp'], [63, 'ASK', 'chatapp']]);
    assert.match(app[0]?.why[0] ?? '', /Claude chat or the desktop app/u);
    assert.equal(app.some((r) => r.pid === 1), false, 'claude.exe is never a row');
    const cli = analyse({ procs: [P(70, 0, 'node.exe', 'node vite.js', 300, 100), P(71, 70, 'node.exe', 'node claude-cli.js', 300, 900)], tcp: [] }, new Map(), [C('g-1', 71, 'live', 1, 'C:/g')], now);
    assert.deepEqual(cli[0]?.pids, [70], 'the tree does not descend into a chat CLI');
    assert.equal(cli[0]?.mb, 100);
    // a fallback match (session id in the command line) to a dead chat is an ended owner, not "owner chat is live"
    const deadId = analyse({ procs: [P(72, 999, 'node.exe', 'node C:/Temp/claude/x/h-1/vite.js', 90)], tcp: [] }, new Map(), [C('h-1', 7, 'dead', null, 'C:/h')], now);
    assert.equal(deadId[0]?.verdict, 'CANDIDATE');
    assert.doesNotMatch(deadId[0]?.why.join() ?? '', /is live/u);
    // a dead chat's pid reused by a dev server: still listed; a crash-resumed chat (dead + live, same id) is the live one's
    const reused = analyse({ procs: [P(80, 0, 'node.exe', 'node vite.js', 300)], tcp: [] }, new Map(), [C('k-1', 80, 'dead', null, 'C:/k')], now);
    assert.equal(reused.length, 1, 'a dead chat\'s old pid is no chat');
    assert.equal(reused[0]?.created, min(300));
    assert.equal(reused[0]?.pidCreated[80], min(300));
    const resumed = analyse({ procs: [P(81, 999, 'node.exe', 'node C:/Temp/claude/x/m-1/vite.js', 90)], tcp: [] }, new Map(), [C('m-1', 7, 'dead', null, 'C:/m'), C('m-1', 8, 'live', 1, 'C:/m')], now);
    assert.equal(resumed[0]?.verdict, 'KEEP');
    assert.match(resumed[0]?.why.join() ?? '', /is live/u);
    assert.equal(classOf({ name: 'claude.exe', cmd: 'claude --watch vite' }), null);
    assert.equal(classOf({ name: 'node.exe', cmd: 'node vitest.js' }), null);
    assert.equal(classOf({ name: 'node.exe', cmd: 'node C:\\x\\vitest watch --watch' }), null, 'vitest is the census\'s, even watching');
    console.log('residents.mjs selftest: ok');
}

// ---- main -------------------------------------------------------------------------------------------------------
const real = (p: string): string => {
    try {
        return realpathSync.native(p).toLowerCase();
    } catch {
        return resolve(p).toLowerCase();
    }
};
if (process.argv[1] !== undefined && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
    const a = process.argv.slice(2);
    const flag = (n: string, d: number): number => {
        const i = a.indexOf(n);
        return i < 0 ? d : Number(a[i + 1]);
    };
    try {
        if (a.includes('--selftest')) {
            selftest();
        } else {
            const lim = { ...LIMITS, idleMin: flag('--idle', LIMITS.idleMin), sampleSec: flag('--sample', LIMITS.sampleSec) };
            const rows = scan(lim);
            const shown = a.includes('--all') ? rows : rows.filter((r) => r.verdict !== 'KEEP' && r.mb >= lim.minMb);
            const n = (verdict: Verdict): Row[] => rows.filter((r) => r.verdict === verdict);
            const mb = (verdict: Verdict): number => n(verdict).reduce((s, r) => s + r.mb, 0);
            if (a.includes('--json')) {
                console.log(JSON.stringify(shown, null, 1));
            } else {
                console.log(`${rows.length} residents: ${n('CANDIDATE').length} candidate (${mb('CANDIDATE')} MB), ${n('ASK').length} ask (${mb('ASK')} MB), ${n('KEEP').length} keep (${mb('KEEP')} MB); sample ${lim.sampleSec} s, chat idle limit ${lim.idleMin} min. Nothing was ended.`);
                console.log(shown.map((r) => `\n${line(r)}`).join('\n'));
            }
        }
    } catch (e) {
        console.error((process.env['DEBUG_STACK'] ?? '') !== '' && e instanceof Error ? e.stack : errMsg(e));
        process.exitCode = 1;
    }
}
