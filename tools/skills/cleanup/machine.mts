#!/usr/bin/env node
// machine.mts - the whole-machine scan behind /makarasty-tools:cleanup. A catalog of places where junk collects
// (rules.json beside this file, then ~/.claude/makarasty/cleanup-rules.json on top: a rule with the same id
// replaces the shipped one, {"id": ..., "off": true} switches it off) is measured read only; only the ids the person
// picked are acted on, after a fresh look. The size map (map.mts) finds what the catalog does not know of.
//
//   node machine.mts scan [--json] [--rules <file>] [--map <file>]
//   node machine.mts map [--drives C,D] [--depth 4] [--min 1GB] [--json [out]] [--timeout 180] [--engine auto|cs|node] [--plan]
//                                                               every folder of the drive, by size on disk; read only
//   node machine.mts apply <id ...> [--json] [--rules <file>]   delete, recycle, vendor clean, or open an uninstaller
//   node machine.mts admin <id ...> [--rules <file>]            writes a .bat for the person to run elevated; runs nothing
//   node machine.mts offer <path ...>                           a hand-found file: the numbered list the person answers
//   node machine.mts trash <path ...>                           the offered files: the local trash on its own drive, else the Recycle Bin when it surely fits, else kept
//   node machine.mts restore [<stamp|id|path>]                  puts back what went to the local trash (no argument: lists it)
//   node machine.mts --selftest
//
// --rules <file> is read in place of ~/.claude/makarasty/cleanup-rules.json (the shipped rules.json always loads).
//
// Safety, per path, at the moment of acting (the scan may be an hour old): a process running from the path or naming
// it in its command line holds it, and so do the rule's own apps; a live Claude session (pid alive and, where the
// process list has it, start time equal to the session's procStart, since pids get reused) holds its cwd and its
// scratch folder; the newest touch inside (modified or created, files and folders) must still be older than the
// rule's minAgeHours, and a date in the future counts as new. One apply runs at a time (a lock file). Links are never followed: sizes skip them, deletes unlink them. A drive root, the home folder
// or anything above it, and the known top folders themselves are refused. "recycle" goes to the Recycle Bin only when
// the item holds no link and fits the bin's free room, and is reported as recycled only when the bin grew by it.
// Personal things (owner tier, loose files, a rule with "recover": true, every row of the map, every hand-found file)
// are never deleted for good: the Recycle Bin, else a rename into ~/.claude/makarasty/trash/cleanup/<stamp>/ with a
// manifest line; a move that fails leaves the item. Nothing is moved without the person's numbers: apply and trash
// both run confirm.mts check first (a hand-found file goes through `offer`, its own plan "cleanup-hand").
// Caches (safe, close-app) stay permanent. Trash older than 30 days is offered as one ordinary safe item.
// Every outcome is measured after the act and appended to ~/.claude/makarasty/cleanup-log.jsonl.
import type { Dirent } from 'node:fs';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asList, asRec, errCode, errMsg, isRec, num, parse, str, strList, toList } from '../lib/json.mts';
import type { Rec } from '../lib/json.mts';
import { check, makePlan } from '../lib/confirm.mts';
import type { PlanItemIn } from '../lib/confirm.mts';
import { chats } from '../lib/live.mts';
import { LIMITS as RESIDENT_LIMITS, scan as scanResidents } from './residents.mts';
import type { Row as ResidentRow } from './residents.mts';
import { DAY, HOUR, KNOWN, MB, VOLS, WIN, ago, canon, day, expand, forbidden, forms, gb, glob, hash, inside, ls, lst, measure, norm, read, state, wipe } from './paths.mts';
import type { Meas } from './paths.mts';
import { DEFAULT_TIMEOUT_SEC, format, loadRows, mapFile, parseSize, rowId, runMap, saveMap } from './map.mts';
import type { MapRow } from './map.mts';
import { METHODS, TIERS } from './types.mts';
import type { Ctx, Env, Group, Held, Item, Method, Part, PProc, RawProc, Rule, Session, Summary, Tier } from './types.mts';

export { canon, expand, forbidden, measure, wipe } from './paths.mts';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---- the machine ----------------------------------------------------------------------------------------------

const PS_VOLUMES = String.raw`$norecycle = [int](Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer' | ? { $_.NoRecycleFiles -eq 1 } | Select -First 1 | % { 1 })
$v = Get-CimInstance Win32_Volume | ? DriveLetter | % { $g = $_.DeviceID -replace '^.*Volume(\{[^}]+\}).*$', '$1'; $k = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$g"; [pscustomobject]@{ drive = $_.DriveLetter; maxMB = $k.MaxCapacity; nuke = $(if ($norecycle) { 1 } else { $k.NukeOnDelete }); local = $_.DriveType -in 2, 3 } }`;
const PS = String.raw`
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { 'CONSTRAINED'; exit }
$ErrorActionPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
${PS_VOLUMES}
$p =Get-CimInstance Win32_Process | % { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = $_.Name; exe = $_.ExecutablePath; cmd = $_.CommandLine; start = $(if ($_.CreationDate) { [string]$_.CreationDate.ToFileTimeUtc() } else { '' }) } }
$u = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  ? { $_.DisplayName -and ($_.EstimatedSize -or $_.InstallLocation) -and -not $_.SystemComponent -and $_.UninstallString } |
  % { [pscustomobject]@{ key = ($_.PSPath -replace '^.*::', ''); name = $_.DisplayName; kb = [long]$_.EstimatedSize; loc = $_.InstallLocation; date = $_.InstallDate; un = $_.UninstallString } }
$kf = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders').PSObject.Properties | ? { $_.Name -notlike 'PS*' -and $_.Value -match '^[A-Za-z]:\\' } | % { $_.Value }
[pscustomobject]@{ procs = @($p); known = @($kf); uninstall = @($u); volumes = @($v); sid = ([Security.Principal.WindowsIdentity]::GetCurrent()).User.Value; steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam').SteamPath } | ConvertTo-Json -Depth 4 -Compress`;

// Command lines lowercased with backslashes; a Git Bash path (/c/Users/...) is read as C:\Users\... so a bash loop
// that names a folder holds it too.
export const prep = (procs: readonly RawProc[]): PProc[] => procs.map((q) => {
    const exe = q.exe ?? '';
    const cmd = q.cmd ?? '';
    return {
        pid: q.pid,
        ppid: q.ppid,
        name: q.name ?? '',
        exe,
        cmd,
        start: q.start ?? '',
        self: q.self === true,
        k: exe === '' ? '' : norm(exe),
        c: WIN ? cmd.replace(/(^|[\s"'=:;,(])\/([a-z])\//giu, '$1$2:/').toLowerCase().replaceAll('/', '\\') : cmd
    };
});

// This run and the shells that launched it name the paths of `trash <path>` in their command lines: they are marked
// `self`, and a marked process holds nothing by naming a path. It still holds a folder it runs from (a node.exe or
// bash.exe inside the folder being trashed). The climb takes this process, then each parent that is a shell or a node
// running this script; it stops at anything else, so an npm-installed Claude CLI (`node cli.js`) and the terminal,
// explorer or service above it keep their holds. A parent counts only if it started before its child (pids are reused).
const SHELL = /^(?:bash|sh|zsh|dash|fish|pwsh|powershell|cmd)(?:\.exe)?$/iu;
const isLauncher = (q: RawProc): boolean => SHELL.test(q.name ?? '') || (/^node(?:\.exe)?$/iu.test(q.name ?? '') && /machine\.mts/iu.test(q.cmd ?? ''));
export function markSelf<T extends RawProc>(procs: readonly T[], self = process.pid): T[] {
    const by = new Map(procs.map((q) => [q.pid, q]));
    const mine = new Set<number>();
    for (let q = by.get(self); q !== undefined && !mine.has(q.pid);) {
        mine.add(q.pid);
        const up = q.ppid === undefined ? undefined : by.get(q.ppid);
        const ok = up !== undefined && isLauncher(up) && ((up.start ?? '') === '' || (q.start ?? '') === '' || BigInt(up.start ?? '0') <= BigInt(q.start ?? '0'));
        q = ok ? up : undefined;
    }
    return procs.map((q) => (mine.has(q.pid) ? { ...q, self: true } : q));
}

// Whether the command line c names the path k as a whole path: k ends the text or the next character cannot continue a
// folder name (a separator, quote, space, `&`, `|`, `>`, `:` ...), so a process naming folder app2 does not hold its sibling app.
export function namesPath(c: string, k: string): boolean {
    for (let i = c.indexOf(k); i !== -1; i = c.indexOf(k, i + 1)) {
        const n = c[i + k.length];
        if (n === undefined || k.endsWith(sep) || !/[A-Za-z0-9._-]/u.test(n)) {
            return true;
        }
    }
    return false;
}

// `ps -axo pid=,ppid=,comm=,args=` lines. ppid lets markSelf find the launching shells here as on Windows; a comm
// holding spaces (macOS app paths) is cut at the first space, so its exe is not matched.
export function parsePs(out: string): RawProc[] {
    return out.split(/\r?\n/u).map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/u.exec(l)).flatMap((m): RawProc[] => {
        const comm = m?.[3];
        return m === null || comm === undefined ? [] : [{ pid: Number(m[1]), ppid: Number(m[2]), name: basename(comm), exe: comm.startsWith('/') ? comm : '', cmd: m[4] ?? '' }];
    });
}

const rawProc = (x: unknown): RawProc => {
    const r = asRec(x);
    return { pid: num(r['pid']), ppid: num(r['ppid']), name: str(r['name']), exe: str(r['exe']), cmd: str(r['cmd']), start: str(r['start']) };
};

const volumeOf = (x: unknown): Ctx['volumes'][number] => {
    const v = asRec(x);
    return { drive: str(v['drive']), maxMB: num(v['maxMB']), nuke: num(v['nuke']), local: v['local'] === true };
};
// Only what recycleOne needs, without the process scan gather() makes (prune sends worktrees to the bin with it).
export function binCtx(): Pick<Ctx, 'volumes' | 'sid'> {
    if (!WIN) {
        return { volumes: [], sid: '' };
    }
    const ps = `$ErrorActionPreference = 'SilentlyContinue'\n${PS_VOLUMES}\n[pscustomobject]@{ volumes = @($v); sid = ([Security.Principal.WindowsIdentity]::GetCurrent()).User.Value } | ConvertTo-Json -Depth 3 -Compress`;
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 60e3 });
    const j = asRec(parse(r.stdout));
    return { volumes: toList(j['volumes']).map(volumeOf), sid: str(j['sid']) };
}

export function gather(): Ctx {
    const ctx: Ctx = { now: Date.now(), procs: [], uninstall: [], volumes: [], sid: '', steam: '', sessions: [] };
    let raw: RawProc[] = [];
    if (WIN) {
        const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')],
            { encoding: 'utf8', maxBuffer: 256 << 20, timeout: 180e3 });
        // Constrained Language Mode (AppLocker, WDAC) garbles non-ASCII paths and blocks the SID: holds would go blind.
        if (r.stdout.trim() === 'CONSTRAINED') {
            throw new Error('PowerShell runs in Constrained Language Mode here, so running programs cannot be read reliably; nothing was scanned');
        }
        const j = parse(r.stdout);
        if (!isRec(j)) {
            throw new Error(`the process list could not be read (powershell exit ${r.status}${r.error === undefined ? '' : `, ${errCode(r.error)}`}); nothing was scanned`);
        }
        raw = toList(j['procs']).map(rawProc);
        ctx.uninstall = toList(j['uninstall']).map((x) => {
            const u = asRec(x);
            return { key: str(u['key']), name: str(u['name']), kb: num(u['kb']), loc: str(u['loc']), date: str(u['date']), un: str(u['un']) };
        });
        ctx.volumes = toList(j['volumes']).map(volumeOf);
        ctx.sid = str(j['sid']);
        ctx.steam = str(j['steam']);
        KNOWN.splice(0, KNOWN.length, ...toList(j['known']).map((x) => str(x)).filter((x) => x !== ''));
        VOLS.splice(0, VOLS.length, ...ctx.volumes.filter((v) => v.local).map((v) => v.drive));
    } else {
        raw = parsePs(spawnSync('ps', ['-axo', 'pid=,ppid=,comm=,args='], { encoding: 'utf8', maxBuffer: 64 << 20 }).stdout);
    }
    if (raw.length === 0) {
        throw new Error('the process list came back empty; nothing was scanned');
    }
    ctx.procs = prep(markSelf(raw));
    ctx.sessions = sessions(ctx);
    return ctx;
}

// Claude Code sessions, by the one liveness rule in ../lib/live.mts: the pid runs with its recorded start, the chat
// has not ended, and its last transcript event says how long it has been idle. An idle chat still holds (the desktop
// app keeps a finished chat's process alive, and only the owner knows it is done); its hold says so, with the hours.
// A file that will not read is a live chat of unknown id and folder, so the rules that need ids hold everything.
export function sessions(ctx: Pick<Ctx, 'procs'>): Session[] {
    return chats({ procs: ctx.procs }).filter((s) => s.state !== 'dead').map((s) => ({ ...s, live: s.state === 'live' || s.state === 'idle' }));
}

const who = (s: Session): string => `${s.id.slice(0, 8)}${s.title === '' ? '' : ` "${s.title}"`}${s.state === 'idle' ? `, idle ${((s.idleMin ?? 0) / 60).toFixed(1)} h${(s.idleMin ?? 0) >= 120 ? ': ask the owner to close it if it is done' : ''}` : ''}`;

// Why p must not be touched now, or null.
export function holdOf(p: string, ctx: Pick<Ctx, 'sessions' | 'procs'>): string | null {
    const c = canon(p);
    const raw = holdOf1(p, ctx);
    // the path as given, then as it really is
    return raw ?? (c === null ? 'its real path cannot be resolved' : norm(c) === norm(p) ? null : holdOf1(c, ctx));
}
function holdOf1(p: string, ctx: Pick<Ctx, 'sessions' | 'procs'>): string | null {
    for (const s of ctx.sessions) {
        if (!s.live) {
            continue;
        }
        // its scratch, also when resumed mid-apply
        if (s.id !== '' && norm(p).includes(s.id.toLowerCase())) {
            return `chat ${who(s)} owns it`;
        }
        const r = s.root === '' ? s.cwd : s.root;
        // a chat started in home or a drive root holds no folder
        if (r === '' || inside(homedir(), r)) {
            continue;
        }
        if (forms(r).some((x) => inside(p, x) || inside(x, p))) {
            return `chat ${who(s)} works in ${r}`;
        }
    }
    const k = norm(p);
    for (const q of ctx.procs) {
        if (q.k !== '' && (q.k === k || q.k.startsWith(k + sep))) {
            return `${q.name} (pid ${q.pid}) runs from it`;
        }
        if (!q.self && namesPath(q.c, k)) {
            return `${q.name} (pid ${q.pid}) names it in its command line`;
        }
    }
    return null;
}

// Folders holding the repos the sessions work in (the parent of each session's repo), and the repos one or two
// levels below them.
function projects(ctx: Pick<Ctx, 'sessions'>): Env {
    const roots = new Map<string, string>();
    for (const s of ctx.sessions) {
        if (s.cwd === '') {
            continue;
        }
        let top: string | null = null;
        for (let d = s.cwd; ; d = dirname(d)) {
            if (lst(join(d, '.git')) !== null) {
                top = d;
                break;
            }
            if (dirname(d) === d) {
                break;
            }
        }
        const r = top === null ? null : dirname(top);
        // never Desktop, Documents or a drive root, nor a repo itself (a session in a submodule or nested repo)
        if (r === null || /[\\/](\.claude|worktrees)([\\/]|$)/iu.test(r) || inside(homedir(), r) || forbidden(r) || lst(join(r, '.git')) !== null) {
            continue;
        }
        roots.set(norm(r), r);
    }
    const repos: string[] = [];
    for (const r of roots.values()) {
        for (const a of ls(r)) {
            const p = join(r, a);
            if (lst(p)?.isDirectory() !== true) {
                continue;
            }
            repos.push(...(lst(join(p, '.git')) === null ? ls(p).filter((b) => lst(join(p, b, '.git'))?.isDirectory() === true).map((b) => join(p, b)) : [p]));
        }
    }
    return { roots: [...roots.values()], repos };
}

// A git checkout: a .git file (worktree) or folder at the top, or within three levels below. Its uncommitted work is not junk.
export const holdsGit = (p: string, depth = 3): boolean => lst(join(p, '.git')) !== null || (depth > 0 && ls(p).some((n) => lst(join(p, n))?.isDirectory() === true && holdsGit(join(p, n), depth - 1)));
const REPO = 'a git checkout: use /makarasty-tools:prune';
const git = (cwd: string, args: readonly string[]): SpawnSyncReturns<string> => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 60e3, maxBuffer: 64 << 20, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });

// ---- rule types: each returns candidate groups {slug?, title?, paths, ...} ---------------------------------------

type TypeFn = (r: Rule, ctx: Ctx, env: Env) => Group[];

const TYPES = {
    paths(r: Rule): Group[] {
        // within: the rule only holds where the place is where Windows puts it (a TEMP moved to D:\ or a RAM disk is not)
        const within = r.within;
        const ps = (r.paths ?? []).flatMap(expand).filter((p) => within === undefined || expand(within).some((w) => inside(p, w)));
        const appOf = (p: string): string | undefined => (r.heldByApp === true ? basename(p) : undefined);
        if (r.children === true) {
            const skip = (r.exclude ?? []).map(glob);
            const kids = ps.flatMap((p) => ls(p).filter((n) => !skip.some((re) => re.test(n))).map((n) => join(p, n)));
            return r.each === true ? kids.map((k) => ({ slug: basename(k), title: `${r.title}: ${basename(k)}`, paths: [k], app: appOf(k) })) : [{ paths: kids, perPathAge: true }];
        }
        if (r.each === true) {
            return ps.map((p) => ({ slug: basename(p), title: `${r.title}: ${basename(p)}`, paths: [p], app: appOf(p) }));
        }
        return ps.length > 0 ? [{ paths: ps }] : [];
    },
    // Versioned siblings: keeps the newest `keep` (or the ones named in `keepIn`) and any a process runs from.
    versions(r: Rule, ctx: Ctx): Group[] {
        const re = userRegex(r.match ?? '');
        const num1 = (v: string): number[] => v.split(/\D+/u).filter(Boolean).map(Number);
        const cmp = (a: { v: string }, b: { v: string }): number => {
            const x = num1(a.v);
            const y = num1(b.v);
            for (let i = 0; i < Math.max(x.length, y.length); i++) {
                const d = (x[i] ?? -1) - (y[i] ?? -1);
                if (d !== 0) {
                    return d;
                }
            }
            return 0;
        };
        return (r.parents ?? []).flatMap(expand).flatMap((parent): Group[] => {
            // e.g. Squirrel's Update.exe: only then is the newest app-x the one that runs
            if (r.requires !== undefined && lst(join(parent, r.requires)) === null) {
                return [];
            }
            const all = ls(parent).map((n) => ({ n, m: re.exec(n) })).flatMap(({ n, m }) => (m === null ? [] : [{ n, p: join(parent, n), v: m[1] ?? n }]));
            if (all.length < 2) {
                return [];
            }
            const keepText = r.keepIn === undefined ? '' : read(join(parent, r.keepIn));
            // no number to sort by: no guess
            const newest = all.some((x) => num1(x.v).length === 0) ? [] : [...all].sort(cmp).slice(-(r.keep ?? 1));
            const keep = r.keepIn === undefined ? newest : all.filter((x) => keepText.includes(x.n));
            if (keep.length === 0) {
                return [];
            }
            // a live chat's hold shows as held later
            const used = all.filter((x) => !keep.includes(x) && /runs from it|names it/u.test(holdOf(x.p, ctx) ?? ''));
            const old = all.filter((x) => !keep.includes(x) && !used.includes(x));
            return old.length > 0
                ? [{ slug: basename(parent), title: `${r.title} (${basename(parent)})`, paths: old.map((x) => x.p),
                    evidence: [`keeps ${keep.map((x) => x.n).join(', ')}${r.keepIn === undefined ? ' (newest)' : ` (named in ${r.keepIn})`}${used.length > 0 ? `, ${used.map((x) => x.n).join(', ')} (in use)` : ''}`] }]
                : [];
        });
    },
    // Claude Code scratch of chats that are not live.
    scratch(r: Rule, ctx: Ctx): Group[] {
        const live = ctx.sessions.filter((s) => s.live).map((s) => s.id.toLowerCase());
        // a live session without an id could own any folder
        if (live.some((id) => id === '')) {
            return [];
        }
        const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
        // A handoff or hold note that names a chat's folder (a pasted screenshot it cites) keeps that folder.
        const notes = ['handoff', 'hold'].flatMap((d) => ls(join(state(), d)).filter((n) => n.endsWith('.md')).map((n) => read(join(state(), d, n)))).join('\n').toLowerCase();
        const cited = (d: string): boolean => notes.includes(basename(d).toLowerCase());
        const all = (r.paths ?? []).flatMap(expand).filter((d) => UUID.test(basename(d)) && !live.some((id) => norm(d).includes(id)));
        const dirs = all.filter((d) => !cited(d));
        return [{ paths: dirs, perPathAge: true, nonEmpty: true, evidence: [`${live.length} live sessions skipped`, ...(all.length > dirs.length ? [`${all.length - dirs.length} kept: a handoff or hold note cites them`] : [])] }];
    },
    // Gitignored build output in the session repos, one group per repo whose last commit is older than minAgeHours.
    builds(r: Rule, ctx: Ctx, env: Env): Group[] {
        // case kept: tools write build/, dist/; a Dist/ is usually something a person made
        const names = new Set(r.names ?? []);
        return env.repos.flatMap((repo): Group[] => {
            const last = Number(git(repo, ['log', '-1', '--format=%ct']).stdout) * 1000;
            if (!(last > 0) || last > ctx.now - (r.minAgeHours ?? 0) * HOUR) {
                return [];
            }
            const g = git(repo, ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']);
            if (g.status !== 0) {
                return [];
            }
            // git on Windows walks into a junction, so a listed folder can lie in another project: only what really is in the repo
            const real = canon(repo);
            const dirs = g.stdout.split('\0').filter((x) => x.endsWith('/') && names.has(basename(x.slice(0, -1)))).map((x) => join(repo, x.slice(0, -1)))
                .filter((d) => {
                    const c = canon(d);
                    return real !== null && c !== null && inside(c, real);
                });
            return dirs.length > 0 ? [{ slug: basename(repo), title: `${r.title}: ${basename(repo)}`, paths: dirs, evidence: [`gitignored; last commit ${day(last)}`] }] : [];
        });
    },
    // Gradle wrapper versions nothing in the session repos pins, submodules included (a walk, not git ls-files).
    gradle(r: Rule, ctx: Ctx, env: Env): Group[] {
        // a chat whose folder is unknown may pin any version
        if (env.repos.length === 0 || ctx.sessions.some((s) => s.live && s.cwd === '')) {
            return [];
        }
        const g = join(homedir(), '.gradle');
        const pins = new Set<string>();
        const SKIP = new Set(['node_modules', '.git', 'build', '.gradle', 'dist', 'target']);
        const dirents = (d: string): Dirent[] => {
            try {
                return readdirSync(d, { withFileTypes: true });
            } catch {
                return [];
            }
        };
        const walk = (d: string, depth: number): void => {
            for (const e of dirents(d)) {
                if (e.isDirectory() && depth < 5 && !SKIP.has(e.name)) {
                    walk(join(d, e.name), depth + 1);
                } else if (e.name === 'gradle-wrapper.properties') {
                    const m = /gradle-([^-/\\]+(?:-[a-z]+-?\d*)?)-(?:bin|all)\.zip/iu.exec(read(join(d, e.name)));
                    if (m?.[1] !== undefined) {
                        pins.add(m[1]);
                    }
                }
            }
        };
        for (const repo of env.repos) {
            walk(repo, 0);
        }
        // gradle-X-bin and gradle-X-all share caches/X and daemon/X: one group per version
        const byVer = new Map<string, string[]>();
        for (const n of ls(join(g, 'wrapper', 'dists'))) {
            // a version starts with a digit: "gradle-..-bin" would make caches\.. , the whole ~/.gradle
            const v = /^gradle-(\d.*)-(?:bin|all)$/u.exec(n)?.[1];
            if (v !== undefined && !pins.has(v)) {
                byVer.set(v, [...(byVer.get(v) ?? []), join(g, 'wrapper', 'dists', n)]);
            }
        }
        return [...byVer].map(([v, dists]): Group => ({
            slug: v, title: `${r.title} ${v}`, paths: [...dists, join(g, 'caches', v), join(g, 'daemon', v)], atomic: true,
            evidence: [`no gradle-wrapper.properties in ${env.repos.length} session repos pins it (pinned: ${pins.size > 0 ? [...pins].join(', ') : 'none'})`]
        }));
    },
    steam(r: Rule, ctx: Ctx): Group[] {
        if (ctx.steam === '') {
            return [];
        }
        const libs = new Map([[norm(ctx.steam), ctx.steam]]);
        for (const m of read(join(ctx.steam, 'steamapps', 'libraryfolders.vdf')).matchAll(/"path"\s+"([^"]+)"/gu)) {
            const p = (m[1] ?? '').replace(/\\\\/gu, '\\');
            libs.set(norm(p), p);
        }
        return [...libs.values()].flatMap((lib): Group[] => {
            const dirs = new Set<string>();
            let torn = false;
            const games = ls(join(lib, 'steamapps')).filter((n) => /^appmanifest_\d+\.acf$/u.test(n)).flatMap((n): Group[] => {
                const t = read(join(lib, 'steamapps', n));
                const f = (k: string): string | undefined => new RegExp(`"${k}"\\s+"([^"]*)"`, 'iu').exec(t)?.[1];
                const played = Number(f('LastPlayed') ?? 0) * 1000;
                const dir = f('installdir');
                if (dir === undefined || dir === '') {
                    torn = true;
                } else {
                    dirs.add(dir.toLowerCase());
                }
                const size = Number(f('SizeOnDisk') ?? 0);
                // the appid goes into a `cmd /c start` line, where anything but digits could be a second command
                const appid = f('appid') ?? '';
                if (dir === undefined || dir === '' || !/^\d+$/u.test(appid) || /redistributable/iu.test(f('name') ?? '') || size < (r.minMB ?? 1024) * MB) {
                    return [];
                }
                return [{
                    slug: f('name') ?? n, title: `${f('name')} (Steam)`, paths: [join(lib, 'steamapps', 'common', dir)], preset: true,
                    bytes: size, newest: played, evidence: [played > 0 ? `last played ${day(played)}` : 'never played'], uninstall: `steam://uninstall/${appid}`
                }];
            });
            // A folder in common/ that no manifest names, untouched for a week, is what an uninstall left behind. A manifest
            // that did not read could be its owner: then none is offered.
            const ghosts: Group[] = torn ? [] : ls(join(lib, 'steamapps', 'common')).filter((d) => !dirs.has(d.toLowerCase()) && lst(join(lib, 'steamapps', 'common', d))?.isDirectory() === true)
                .map((d): Group => ({ slug: `left-${d}`, title: `${d} (Steam folder no installed game owns)`, paths: [join(lib, 'steamapps', 'common', d)], method: 'recycle', minMB: 0, minAgeHours: 168,
                    evidence: ['no appmanifest names it'], lose: 'a game copied in by hand, or saves some games keep there; it goes to the Recycle Bin' }));
            return [...games, ...ghosts];
        });
    },
    // Installed programs from the uninstall keys. No size there: the install folder is measured. A key whose folder
    // or uninstaller is gone is a ghost: shown with what the registry claims, and never uninstalled.
    uninstall(r: Rule, ctx: Ctx): Group[] {
        const min = (r.minMB ?? 1024) * MB;
        const groups = new Map<string, { name: string; key: string; kb: number; loc: string; date: string; un: string }>();
        // Word, Excel and PowerPoint are one install that each key reports in full: one item
        for (const u of ctx.uninstall) {
            if (/[\\/]Steam App \d+$/iu.test(u.key)) {
                continue;
            }
            const loc = u.loc.replace(/^"|"$/gu, '').replace(/[\\/]+$/u, '');
            const k = `${loc === '' ? u.name : norm(loc)}|${u.kb}`;
            const g = groups.get(k);
            if (g === undefined) {
                groups.set(k, { ...u, loc });
            } else if (!g.name.includes(u.name)) {
                g.name += ` + ${u.name}`;
            }
        }
        return [...groups.values()].flatMap((u): Group[] => {
            const loc = u.loc;
            const exe = (/^"([^"]+)"/u.exec(u.un) ?? /^(\S+?\.exe)\b/iu.exec(u.un))?.[1];
            // rundll32.exe or cmd.exe is found on PATH, not gone
            const ghost = loc === '' ? exe !== undefined && isAbsolute(exe) && lst(exe) === null : lst(loc) === null;
            const claim = u.kb * 1024;
            const bytes: number | null = ghost ? null : claim > 0 ? claim : loc !== '' && !forbidden(loc) ? measure(loc, ctx.now).bytes : 0;
            if (ghost ? claim < min : (bytes ?? 0) < min) {
                return [];
            }
            const base = { slug: u.name, title: u.name, paths: !ghost && loc !== '' && !forbidden(loc) ? [loc] : [], preset: true, bytes, newest: 0 };
            if (ghost) {
                return [{ ...base, method: 'none', evidence: [`ghost: ${loc === '' ? exe : loc} is gone, only the uninstall entry is left (it claims ${gb(claim)})`], lose: `export the key first (reg export "${u.key}"), then remove the entry; nothing is on disk` }];
            }
            return [{ ...base, evidence: [u.date === '' ? 'install date unknown' : `installed ${u.date}`, ...(u.kb > 0 ? [] : ['size measured from its folder']), 'last use not readable without admin'],
                uninstall: u.un.replace(/^msiexec(\.exe)?\s*\/I/iu, 'MsiExec.exe /X') }];
        });
    },
    // Epic Games launcher installs; it has no uninstaller of its own per game.
    epic(r: Rule): Group[] {
        return expand('%ProgramData%\\Epic\\EpicGamesLauncher\\Data\\Manifests\\*.item').flatMap((f): Group[] => {
            const parsed = parse(read(f));
            if (!isRec(parsed)) {
                return [];
            }
            const loc = str(parsed['InstallLocation']).replace(/\//gu, sep);
            const size = Number(parsed['InstallSize']);
            const name = str(parsed['DisplayName']);
            return loc !== '' && lst(loc) !== null && size >= (r.minMB ?? 1024) * MB
                ? [{ slug: name === '' ? str(parsed['AppName']) : name, title: `${name} (Epic)`, paths: [loc], preset: true, bytes: size, newest: 0, evidence: ['last use not readable without admin'] }] : [];
        });
    },
    // Loose files in the folders holding the repos: logs, drafts and bundles that chats leave beside the repos.
    loose(r: Rule, _ctx: Ctx, env: Env): Group[] {
        return env.roots.flatMap((root): Group[] => {
            const files = ls(root).filter((n) => !n.startsWith('.')).map((n) => join(root, n)).filter((p) => lst(p)?.isFile() === true && !/\.(lnk|ini)$/iu.test(p));
            return files.length > 0 ? [{ slug: basename(root), title: `${r.title}: ${root}`, paths: files, perPathAge: true }] : [];
        });
    },
    // An empty file with no extension in a PATH folder, named like a program there (System32\powershell beside
    // powershell.exe): PowerShell resolves the bare name to it first and Windows asks "How do you want to open this file?".
    // Only empty ones: a real extensionless file on PATH (nodejs\npm, a shell script for Git Bash) is somebody's tool.
    shadows(r: Rule): Group[] {
        if (!WIN) {
            return [];
        }
        const dirs = [...new Set((process.env['PATH'] ?? '').split(';').map((d) => d.trim().replace(/^"(.*)"$/u, '$1')).filter(Boolean))];
        const pathext = process.env['PATHEXT'] ?? '';
        const exts = (pathext === '' ? '.COM;.EXE;.BAT;.CMD' : pathext).toLowerCase().split(';').filter(Boolean);
        const names = dirs.map((d) => ls(d));
        const progsIn = names.map((ns) => new Set(ns.map((n) => n.toLowerCase()).filter((n) => exts.some((e) => n.endsWith(e))).map((n) => n.slice(0, n.lastIndexOf('.')))));
        // flagged only if no folder before this one has the program (System32\where.exe wins over the empty file) and this one or a later one does
        return dirs.flatMap((d, i) => (names[i] ?? []).filter((n) => !n.includes('.') && !progsIn.slice(0, i).some((p) => p.has(n.toLowerCase())) && progsIn.slice(i).some((p) => p.has(n.toLowerCase())) && lst(join(d, n))?.isFile() === true && lst(join(d, n))?.size === 0)
            .map((n): Group => ({ slug: n, title: `${r.title}: ${join(d, n)}`, paths: [join(d, n)], evidence: [`empty, no extension: PowerShell runs it instead of the real ${n} and Windows asks how to open it`] })));
    },
    bins(r: Rule, ctx: Ctx): Group[] {
        return ctx.sid === '' ? [] : ctx.volumes.map((v) => ({ slug: v.drive, title: `${r.title} ${v.drive}`, paths: [join(v.drive + sep, '$Recycle.Bin', ctx.sid)] }));
    },
    command(): Group[] {
        return [{ paths: [], preset: true, bytes: null }];
    },
    // Local trash folders older than 30 days (named by their stamp): offered, never deleted on their own.
    trash(_r: Rule, ctx: Ctx): Group[] {
        const cut = ctx.now - 30 * DAY;
        const old = ls(TRASH()).filter((n) => /^\d{8}T\d{6}Z$/u.test(n) && Date.parse(n.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/u, '$1-$2-$3T$4:$5:$6Z')) < cut);
        return old.length > 0 ? [{ slug: 'old', paths: old.map((n) => join(TRASH(), n)), evidence: [`${old.length} trash folder(s) from before ${day(cut)}`] }] : [];
    },
    // Watchers, dev servers and automation browsers whose chat is done, or that nobody owns: residents.mts reads and judges
    // (a terminal's or an unknown owner is asked, a live chat, CPU use or a connection keeps it). Listed only, method none:
    // ending one is the operator's yes and a taskkill by pid from the chat, never this script.
    residents(r: Rule): Group[] {
        if (!WIN) {
            return [];
        }
        const ownerText = (x: ResidentRow): string => {
            const o = x.owner;
            if (o.kind === 'chat') {
                return `chat ${o.id.slice(0, 8)} "${o.title}" (${o.state}${o.idleMin === null ? '' : `, idle ${o.idleMin} min`})`;
            }
            if (o.kind === 'terminal') {
                return `terminal ${o.name} pid ${o.pid}`;
            }
            return o.kind === 'chatapp' ? 'a Claude chat or the desktop app (chat not identified)' : 'not found';
        };
        return scanResidents().filter((x) => x.verdict !== 'KEEP' && x.mb >= (r.minMB ?? RESIDENT_LIMITS.minMb)).map((x): Group => ({
            slug: `${x.kind}-${x.pid}`, title: `${x.verdict === 'CANDIDATE' ? 'Left running by an ended or idle chat' : 'Running, owner to confirm'}: ${x.kind}${x.has.length > 0 ? ` + ${x.has.join(', ')}` : ''} (pid ${x.pid})`,
            paths: [], preset: true, bytes: x.mb * MB, newest: 0,
            evidence: [`${x.mb} MB private working set, ${x.commitMb} MB commit, ${x.ageMin ?? '?'} min old, ${x.cpuMs} ms CPU in the sample, ${x.ports.length > 0 ? `port ${x.ports.join(',')} with ${x.conns} connection(s)` : 'no port'}`,
                `owner: ${ownerText(x)}`, ...x.why, `command: ${x.cmd}`, `pids, leaves first: ${x.pids.join(' ')}`]
        }));
    }
} satisfies Record<string, TypeFn>;
export { TYPES };
const TYPE_FNS: ReadonlyMap<string, TypeFn> = new Map(Object.entries(TYPES));

// A pattern a person or rules.json wrote: matched without case, as a Unicode pattern; an old-style pattern that is not
// valid there (a needless \- or \_ escape) still matches the way it always did.
function userRegex(src: string): RegExp {
    try {
        return new RegExp(src, 'iu');
    } catch {
        // oxlint-disable-next-line eslint/require-unicode-regexp
        return new RegExp(src, 'i');
    }
}

const isTier = (x: unknown): x is Tier => TIERS.some((t) => t === x);
const isMethod = (x: unknown): x is Method => METHODS.some((m) => m === x);
const strOpt = (r: Rec, k: string): string | undefined => (typeof r[k] === 'string' ? r[k] : undefined);
const boolOpt = (r: Rec, k: string): boolean | undefined => (typeof r[k] === 'boolean' ? r[k] : undefined);
const numOpt = (r: Rec, k: string): number | undefined => (typeof r[k] === 'number' ? r[k] : undefined);
const listOpt = (r: Rec, k: string): string[] | undefined => (Array.isArray(r[k]) ? strList(r[k]) : undefined);

// What is wrong with one rule of a rules file, or ''.
function ruleProblem(r: Rec): string {
    const id = str(r['id']);
    const type = str(r['type'], 'paths');
    if (!/^[a-z0-9-]+$/u.test(id)) {
        return 'id must be lowercase letters, digits and dashes';
    }
    if (str(r['title']) === '') {
        return 'no title';
    }
    if (!isTier(r['tier'])) {
        return `tier must be one of ${TIERS.join(',')}`;
    }
    if (!isMethod(r['method'])) {
        return `method must be one of ${METHODS.join(',')}`;
    }
    if (!TYPE_FNS.has(type)) {
        return `unknown type ${str(r['type'])}`;
    }
    if (type === 'paths' && !Array.isArray(r['paths'])) {
        return 'paths missing';
    }
    if (r['type'] === 'versions' && !(Array.isArray(r['parents']) && str(r['match']) !== '')) {
        return 'versions needs parents and match';
    }
    return '';
}

function toRule(r: Rec, shipped: boolean): Rule {
    const tier = r['tier'];
    const method = r['method'];
    const rule: Rule = { id: str(r['id']), title: str(r['title']), tier: isTier(tier) ? tier : 'owner', method: isMethod(method) ? method : 'none', shipped };
    const set = <K extends keyof Rule>(k: K, v: Rule[K] | undefined): void => {
        if (v !== undefined) {
            rule[k] = v;
        }
    };
    set('type', strOpt(r, 'type'));
    set('os', strOpt(r, 'os'));
    set('paths', listOpt(r, 'paths'));
    set('parents', listOpt(r, 'parents'));
    set('match', strOpt(r, 'match'));
    set('keepIn', strOpt(r, 'keepIn'));
    set('keep', numOpt(r, 'keep'));
    set('requires', strOpt(r, 'requires'));
    set('children', boolOpt(r, 'children'));
    set('each', boolOpt(r, 'each'));
    set('exclude', listOpt(r, 'exclude'));
    set('heldByApp', boolOpt(r, 'heldByApp'));
    set('within', strOpt(r, 'within'));
    set('minMB', numOpt(r, 'minMB'));
    set('minAgeHours', numOpt(r, 'minAgeHours'));
    set('ageBy', strOpt(r, 'ageBy'));
    set('running', listOpt(r, 'running'));
    set('vendor', strOpt(r, 'vendor'));
    set('lose', strOpt(r, 'lose'));
    set('explain', strOpt(r, 'explain'));
    set('recover', boolOpt(r, 'recover'));
    set('regenerable', boolOpt(r, 'regenerable'));
    set('keepRepos', boolOpt(r, 'keepRepos'));
    set('bat', listOpt(r, 'bat'));
    set('names', listOpt(r, 'names'));
    return rule;
}

export function loadRules(extra?: string): Rule[] {
    // --rules stands in for the machine's own file: the way round a broken one while it is being fixed
    if (extra !== undefined && !existsSync(extra)) {
        throw new Error(`--rules ${extra}: no such file`);
    }
    const shippedFile = join(HERE, 'rules.json');
    const files = [shippedFile, extra ?? join(state(), 'cleanup-rules.json')].filter((f) => existsSync(f));
    const byId = new Map<string, Rule>();
    for (const f of files) {
        let list: unknown[];
        try {
            // PowerShell 5.1 writes a BOM
            const j: unknown = JSON.parse(read(f).replace(/^\uFEFF/u, ''));
            list = asList(asRec(j)['rules']);
        } catch (e) {
            throw new Error(`${f}: not JSON (${errMsg(e)})`, { cause: e });
        }
        for (const x of list) {
            const r = asRec(x);
            const id = str(r['id']);
            if (r['off'] === true || r['off'] === 1 || (typeof r['off'] === 'string' && r['off'] !== '')) {
                const was = byId.get(id);
                if (was !== undefined) {
                    byId.set(id, { ...was, off: true });
                }
                continue;
            }
            const bad = ruleProblem(r);
            if (bad !== '') {
                throw new Error(`${f}: rule ${id === '' ? '?' : id}: ${bad}`);
            }
            // only shipped rules may put commands in the elevated .bat
            byId.set(id, toRule(r, f === files[0] && f === shippedFile));
        }
    }
    return [...byId.values()];
}

export const slug = (s: string): string => {
    const v = s.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 32);
    return v === '' ? hash(s) : v;
};

// The rule's own apps that are running: `running` regexes on the process name (or `cmd:` on its command line), and
// for a heldByApp folder the app it is named after (open-whispr-updater belongs to OpenWhispr.exe).
export function running(r: { running?: string[] | undefined; app?: string | undefined }, procs: readonly PProc[]): string[] {
    const out = (r.running ?? []).flatMap((rx) => {
        const onCmd = rx.startsWith('cmd:');
        const re = userRegex(onCmd ? rx.slice(4) : rx);
        // not this script, nor the shell that started it with `apply pnpm-store` on its command line
        const q = procs.find((x) => x.pid !== process.pid && !x.self && !/machine\.mts/iu.test(x.cmd) && re.test(onCmd ? x.cmd : x.name));
        return q === undefined ? [] : [`${q.name} (pid ${q.pid}) is running`];
    });
    const a = r.app === undefined || r.app === '' ? '' : r.app.replace(/-updater$/iu, '').replace(/[^a-z0-9]/giu, '').toLowerCase();
    const q = a === '' ? undefined : procs.find((x) => !x.self && x.name.replace(/[^a-z0-9]/giu, '').toLowerCase().startsWith(a));
    return q === undefined ? out : [...out, `${q.name} (pid ${q.pid}) is running`];
}

// Whether a vendor tool is on PATH, looked up from the Windows folder: cmd and `where` search the current folder
// first, and a repo may hold an npm.cmd.
const TOOLS = new Map<string, boolean>();
const toolCwd = (): string => (WIN ? (process.env['SystemRoot'] ?? '') || homedir() : homedir());
const hasTool = (t: string): boolean => {
    let has = TOOLS.get(t);
    if (has === undefined) {
        has = spawnSync(WIN ? 'where' : 'which', [t], { stdio: 'ignore', cwd: toolCwd() }).status === 0;
        TOOLS.set(t, has);
    }
    return has;
};

// Measures every rule and returns the items, ranked within each tier by size.
export function evaluate(rules: readonly Rule[], ctx: Ctx): Summary {
    const items: Item[] = [];
    const claimed: string[] = [];
    const omitted = { small: 0, young: 0 };
    const env = projects(ctx);
    const ids = new Set<string>();
    const heldOnly: Summary['heldOnly'] = [];
    for (const rule of rules) {
        if (rule.off === true || (rule.os !== undefined && rule.os !== process.platform)) {
            continue;
        }
        let groups: Group[];
        try {
            const fn = TYPE_FNS.get(rule.type ?? 'paths');
            if (fn === undefined) {
                throw new Error(`unknown type ${rule.type}`);
            }
            groups = fn(rule, ctx, env);
        } catch (e) {
            items.push({ id: rule.id, rule: rule.id, title: rule.title, tier: rule.tier, method: 'none', paths: [], parts: [], bytes: null, blockers: [`rule failed: ${errMsg(e)}`], held: [], evidence: [] });
            continue;
        }
        for (const c of groups) {
            const minAge = (c.minAgeHours ?? rule.minAgeHours ?? 0) * HOUR;
            const minBytes = (c.minMB ?? rule.minMB ?? 20) * MB;
            const method = c.method ?? rule.method;
            const acts = ['delete', 'recycle', 'vendor'].includes(method);
            const held: Held[] = [];
            const parts: Part[] = [];
            for (const p of c.paths.filter((x) => lst(x) !== null)) {
                if (c.preset !== true && claimed.some((k) => inside(p, k))) {
                    continue;
                }
                const why = (acts && forbidden(p) ? 'a top folder: never acted on' : holdOf(p, ctx)) ?? (acts && rule.keepRepos === true && holdsGit(p) ? REPO : null);
                if (why !== null && c.preset !== true) {
                    held.push({ path: p, why });
                    continue;
                }
                if (c.preset === true) {
                    parts.push({ path: p, bytes: 0, newest: 0, links: 0, held: why });
                    continue;
                }
                const m = measure(p, ctx.now, rule.ageBy !== 'modified');
                if (c.nonEmpty === true && m.files === 0) {
                    continue;
                }
                // too big to walk whole: its newest date is unknown
                if (m.partial) {
                    omitted.young++;
                    continue;
                }
                if (c.perPathAge === true && minAge > 0 && m.newest > ctx.now - minAge) {
                    omitted.young++;
                    continue;
                }
                parts.push({ path: p, ...m });
            }
            const bytes = c.preset === true ? (c.bytes ?? null) : parts.reduce((s, x) => s + x.bytes, 0);
            const newest = c.preset === true ? (c.newest ?? 0) : Math.max(0, ...parts.map((x) => x.newest));
            const denied = parts.some((x) => (x.denied ?? 0) > 0) && bytes === 0;
            // gradle: its dists, caches and daemon go together or not at all
            if (c.atomic === true && held.length > 0) {
                parts.length = 0;
            }
            if (parts.length === 0 && c.preset !== true) {
                // only what would have been worth listing
                const hb = held.reduce((s, h) => s + measure(h.path, ctx.now).bytes, 0);
                if (held.length > 0 && hb >= minBytes) {
                    heldOnly.push({ rule: rule.id, title: c.title ?? rule.title, paths: held.length, bytes: hb, why: held[0]?.why ?? '' });
                }
                continue;
            }
            if (parts.length > 0 && c.preset !== true && c.perPathAge !== true && minAge > 0 && newest > ctx.now - minAge) {
                omitted.young++;
                continue;
            }
            const sized = c.preset === true ? bytes !== null : parts.length > 0 && !denied;
            if (sized && (bytes ?? 0) < minBytes) {
                omitted.small++;
                continue;
            }
            const blockers = [...running({ running: rule.running, app: c.app }, ctx.procs), ...parts.flatMap((x) => (x.held === undefined || x.held === null ? [] : [x.held]))];
            const tool = rule.vendor?.split(' ')[0];
            if (method === 'vendor' && tool !== undefined && !hasTool(tool)) {
                blockers.push(`${tool} is not installed, so apply would do nothing`);
            }
            // Same name twice (three Claude profiles, "Setup (1).exe" and "setup-1.exe"): every one of them gets a hash of
            // its path, so an id never moves to another path between scan and apply; it can only stop being found.
            let id = c.slug === undefined ? rule.id : `${rule.id}:${slug(c.slug)}`;
            // a one-path item: its id names that path, never another file of the same slug that turns up before apply
            const byPath = rule.each === true || method === 'recycle';
            const dupSlug = c.slug !== undefined && groups.filter((g) => g.slug !== undefined && slug(g.slug) === slug(c.slug ?? '')).length > 1;
            if ((c.slug !== undefined && (byPath || dupSlug)) || ids.has(id)) {
                id = `${id}-${hash(norm(c.paths[0] ?? c.title ?? ''))}`;
            }
            ids.add(id);
            items.push({
                id, rule: rule.id, title: c.title ?? rule.title, tier: rule.tier, method, vendor: rule.vendor,
                paths: parts.map((x) => x.path), parts, bytes: denied ? null : bytes, newest, held, blockers: [...new Set(blockers)],
                evidence: [...(c.evidence ?? []), ...(denied ? ['size not readable without admin'] : [])], lose: c.lose ?? rule.lose, explain: rule.explain,
                uninstall: c.uninstall, atomic: c.atomic === true, running: rule.running, app: c.app, scratch: rule.type === 'scratch', type: rule.type, recover: rule.recover === true,
                regenerable: rule.regenerable === true, keepRepos: rule.keepRepos === true, bat: rule.shipped === true ? rule.bat : undefined, birth: rule.ageBy !== 'modified', minAgeHours: c.minAgeHours ?? rule.minAgeHours ?? 0
            });
            if (c.preset !== true) {
                claimed.push(...parts.map((x) => x.path));
            }
        }
    }
    items.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || (b.bytes ?? 0) - (a.bytes ?? 0));
    return { items, heldOnly, omitted, roots: env.roots, repos: env.repos.length, live: ctx.sessions.filter((s) => s.live).length,
        hidden: WIN ? ctx.procs.filter((q) => !q.self && q.exe === '' && q.cmd === '' && q.pid > 4).length : 0 };
}

// ---- the map's rows as items ---------------------------------------------------------------------------------------

// Windows' own files and folders: the map shows them (they take space) but nothing here offers them.
// Every folder that can be a Claude config dir on this machine: CLAUDE_CONFIG_DIR, ~/.claude and any other ~/.claude* folder.
export function configDirs(): string[] {
    const out = new Set<string>();
    const env = process.env['CLAUDE_CONFIG_DIR'] ?? '';
    if (env !== '') {
        out.add(resolve(env));
    }
    out.add(join(homedir(), '.claude'));
    for (const n of ls(homedir())) {
        if (/^\.claude/iu.test(n) && lst(join(homedir(), n))?.isDirectory() === true) {
            out.add(join(homedir(), n));
        }
    }
    return [...out];
}

// What Claude Code and this skill keep in a config dir: chat transcripts (resume, memory and confirm's answer reading need them), the
// session files, the installed plugins, and makarasty's state with the consent grants and the trash restore reads (trash older than
// 30 days is offered by its own catalog item). The folder holding any of them is held too.
function ownDataReason(p: string): string | null {
    for (const cfg of configDirs()) {
        for (const sub of ['projects', 'sessions', 'plugins', 'makarasty']) {
            const d = join(cfg, sub);
            if (inside(p, d) || inside(d, p)) {
                return `Claude Code's own data (${sub} of ${cfg}): chats, plugins and this skill's state and trash are never offered here`;
            }
        }
    }
    return null;
}

// Inside a git checkout, or one of its .git folders: that is /makarasty-tools:prune's, not a size row.
function gitReason(p: string): string | null {
    if (p.split(/[\\/]/u).includes('.git')) {
        return 'part of a git checkout (a .git folder): use /makarasty-tools:prune';
    }
    for (let d = dirname(p); dirname(d) !== d; d = dirname(d)) {
        if (lst(join(d, '.git')) !== null) {
            return `inside the git checkout ${d}: use /makarasty-tools:prune`;
        }
    }
    return holdsGit(p) ? REPO : null;
}

/** Why a path found by size or by hand is not offered or moved, or null: Windows and Claude's own data, a top folder, a hold of a
 * live chat or program, a git checkout. One rule for the list (map, offer) and for the act (apply, trash). */
export function refusal(p: string, ctx: Pick<Ctx, 'sessions' | 'procs'>): string | null {
    return systemReason(p) ?? (forbidden(p) ? 'a top folder: never acted on' : (holdOf(p, ctx) ?? gitReason(p)));
}

function systemReason(p: string): string | null {
    const sys = process.env['SystemRoot'] ?? '';
    if (sys !== '' && inside(p, sys)) {
        return 'part of Windows: never offered';
    }
    const own = ownDataReason(p);
    if (own !== null) {
        return own;
    }
    const name = basename(p).toLowerCase();
    if (dirname(p) === p.slice(0, 3) || dirname(p) === p.slice(0, 2)) {
        if (['pagefile.sys', 'hiberfil.sys', 'swapfile.sys', 'dumpstack.log.tmp', '$recycle.bin', 'system volume information', '$winreagent', 'recovery'].includes(name)) {
            return 'a Windows system file or folder: never offered (virtual memory and hibernation are changed in Windows settings)';
        }
    }
    return null;
}

/** Map rows as items: tier owner, picked by their own number only, always recoverable (the local trash or the Recycle Bin), never
 * a delete for good. The holds and the top-folder refusal are looked at here, when the item is made: at scan for the list, at apply for the act. */
export function mapItems(rows: readonly MapRow[], ctx: Ctx, o: { measureParts: boolean }): Item[] {
    return rows.flatMap((row): Item[] => {
        if (row.kind === 'rest' || lst(row.path) === null) {
            return [];
        }
        const path = canon(row.path) ?? row.path;
        // the id is the person's consent: it must belong to the path acted on
        if (row.id !== rowId(path, row.kind)) {
            return [];
        }
        const why = refusal(path, ctx);
        const m: Meas = o.measureParts ? measure(path, ctx.now) : { bytes: row.alloc, newest: row.newest, files: row.files, links: 0, denied: 0, partial: false, maxPath: path.length };
        return [{
            id: row.id, rule: 'map', title: path, tier: 'owner', method: 'recycle', paths: [path], parts: [{ path, ...m, held: why }], bytes: o.measureParts ? m.bytes : row.alloc, newest: row.newest,
            held: [], blockers: why === null ? [] : [why], evidence: [`${row.kind === 'file' ? 'a file' : `${row.files} files`}, newest write ${row.newest > 0 ? day(row.newest) : 'unknown'}, found by the size map`],
            lose: 'the files themselves; they go to the local trash (restore brings them back) or the Recycle Bin, never deleted for good', keepRepos: true, recover: true, birth: true, minAgeHours: 0
        }];
    });
}

/** The map rows worth offering next to a catalog scan: none that a catalog item already lists (the catalog's own flow decides those). */
const notInCatalog = (rows: readonly MapRow[], catalog: readonly Item[]): MapRow[] => {
    const paths = catalog.flatMap((i) => i.paths);
    return rows.filter((r) => r.kind !== 'rest' && !paths.some((p) => inside(r.path, p) || inside(p, r.path)));
};

/** The catalog rule that names a path (the path is a rule's own, or inside one), for the map's "covered" mark. */
export function coverOf(rules: readonly Rule[]): (path: string) => string | undefined {
    const live = rules.filter((r) => r.off !== true && (r.os === undefined || r.os === process.platform));
    // a rule of versions names the folder holding the versions, but only its old ones go
    const roots = live.flatMap((r) => [
        ...(r.paths ?? []).flatMap(expand).map((p) => ({ id: r.id, p })),
        ...(r.parents ?? []).flatMap(expand).map((p) => ({ id: `${r.id} (its old versions only)`, p }))
    ]);
    return (path) => roots.find((x) => inside(path, x.p))?.id;
}

// ---- acting ---------------------------------------------------------------------------------------------------

const PS_RECYCLE = String.raw`$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; $p = $env:CLEANUP_PATH
if ([IO.Directory]::Exists($p)) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }`;

/** What one act on one part came to: why not, or what was done. */
export interface Moved {
    why?: string;
    done?: 'recycled' | 'deleted' | 'trashed';
    to?: string;
    warn?: string;
    // set with `why` when the part holds a path of 260 characters or more: prune moves such a tree to a short name and retries
    long?: boolean;
}

// The bin's used bytes: one walk per bin per process (72 s on a 1.26 M-file bin, 2026-12-01), then what this process moved is added.
const usedCache = new Map<string, number>();
export function binUsed(bin: string, walk: (p: string) => number = (p) => measure(p).bytes): number {
    const k = norm(bin);
    const known = usedCache.get(k);
    if (known !== undefined) {
        return known;
    }
    const w = walk(bin);
    usedCache.set(k, w);
    return w;
}
// The names in the bin's folder now; undefined when it cannot be read. A drive's first recycle has no folder for this user yet:
// Windows makes it for that move, so an absent folder is an empty one.
export function binNames(bin: string): Set<string> | undefined {
    try {
        return new Set(readdirSync(bin));
    } catch (e) {
        return errCode(e) === 'ENOENT' ? new Set() : undefined;
    }
}
// An item that went to the bin leaves a new $I record there that names its path: version 2 has the name at byte 28, version 1 at 24, NUL-ended.
export function arrived(bin: string, path: string, before: ReadonlySet<string>): boolean {
    try {
        return readdirSync(bin).some((n) => {
            if (before.has(n) || !/^\$I/iu.test(n)) {
                return false;
            }
            const b = readFileSync(join(bin, n));
            return (b.subarray(b.length >= 4 ? (b.readUInt32LE(0) === 2 ? 28 : 24) : 0).toString('utf16le').split('\0')[0] ?? '').toLowerCase() === path.toLowerCase();
        });
    } catch {
        return false;
    }
}

// Moves one measured part to the Recycle Bin, or says why not. The call has no confirmation flag: what the bin cannot
// take Windows deletes for good, so it is made only when the part was measured whole and every path in it is short.
export function recycleOne(part: Pick<Part, 'path' | 'bytes' | 'links' | 'denied' | 'partial' | 'maxPath'>, ctx: Pick<Ctx, 'volumes' | 'sid'>): Moved {
    if (!WIN) {
        return { why: 'the Recycle Bin is Windows-only in this version' };
    }
    const drive = part.path.slice(0, 2).toUpperCase();
    const v = ctx.volumes.find((x) => x.drive.toUpperCase() === drive);
    if (v === undefined || v.maxMB === 0 || v.nuke === 1) {
        return { why: `the Recycle Bin of ${drive} is off or unknown` };
    }
    if (part.links > 0) {
        return { why: 'it holds a link (junction or symlink)' };
    }
    // A synced folder deletes in the cloud too, and an online-only file is not in the local bin to restore.
    const cloud = ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial'].map((n) => process.env[n]).find((d) => d !== undefined && d !== '' && inside(part.path, d));
    if (cloud !== undefined) {
        return { why: `it is inside OneDrive (${cloud}); delete it there, where OneDrive keeps its own recycle bin` };
    }
    if ((part.denied ?? 0) > 0 || part.partial === true) {
        return { why: 'kept: its size was not measured whole (folders it could not read, or too many entries), so the Recycle Bin could not be checked to hold it' };
    }
    if ((part.maxPath ?? 0) >= 260) {
        return { why: 'kept: it holds a path of 260 characters or more, which the Recycle Bin would delete for good', long: true };
    }
    const bin = join(drive + sep, '$Recycle.Bin', ctx.sid);
    const used = binUsed(bin);
    const before = binNames(bin);
    const room = v.maxMB * MB * 0.9 - used;
    if (part.bytes > room) {
        return { why: `kept: it does not fit the Recycle Bin (${gb(Math.max(0, room))} free there), and Windows would delete it for good` };
    }
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_RECYCLE, 'utf16le').toString('base64')],
        { encoding: 'utf8', timeout: 600e3, env: { ...process.env, CLEANUP_PATH: part.path } });
    if (lst(part.path) !== null) {
        const first = r.stderr.trim().split('\n')[0] ?? '';
        return { why: `still there: ${first === '' ? 'unknown' : first}` };
    }
    if (before !== undefined && arrived(bin, part.path, before)) {
        usedCache.set(norm(bin), used + part.bytes);
        return { done: 'recycled' };
    }
    return { done: 'deleted', warn: 'gone, but no record of it appeared in the Recycle Bin: it may not be restorable' };
}

// ---- the local trash: where a personal item goes when the Recycle Bin cannot take it -----------------------------------

export const TRASH = (): string => join(state(), 'trash', 'cleanup');
// 20261116T101500Z
export const stampNow = (): string => new Date().toISOString().replace(/[-:]/gu, '').replace(/\..*/u, 'Z');
// What the person owns, so what must stay recoverable: never a cache (safe, close-app), nor an owner item the next build or
// download makes again (`regenerable`: build outputs, driver unpacks), where a trash would free no disk.
export const soft = (i: Pick<Item, 'method' | 'tier'> & { regenerable?: boolean | undefined; type?: string | undefined; recover?: boolean | undefined }): boolean =>
    i.method === 'recycle' || (i.method === 'delete' && ((i.tier === 'owner' && i.regenerable !== true) || i.type === 'loose' || i.recover === true));

// Renames p into <trash>/<stamp>/<its path without the colon> and writes a manifest line. A rename never copies and
// never deletes: a failure (locked file, another volume) leaves p where it is and says so.
export function trashOne(part: Pick<Part, 'path' | 'bytes'>, stamp: string, id: string): Moved {
    // the manifest records the real long path, so a restore lands where the item was
    const from = canon(part.path);
    if (from === null) {
        return { why: 'its real path cannot be resolved; left where it is' };
    }
    const rel = from.replace(/^([A-Za-z]):/u, '$1').replace(/^[\\/]+/u, '');
    const dir = join(TRASH(), stamp);
    const to = join(dir, rel);
    try {
        mkdirSync(dirname(to), { recursive: true });
        if (lst(to) !== null) {
            return { why: `${to} is already in the trash; left where it is` };
        }
        renameSync(from, to);
    } catch (e) {
        return { why: `not moved to the trash (${errCode(e) === '' ? errMsg(e) : errCode(e)}); left where it is` };
    }
    try {
        appendFileSync(join(dir, 'manifest.jsonl'), `${JSON.stringify({ id, from, to: rel, bytes: part.bytes, at: new Date().toISOString() })}\n`);
    } catch (e) {
        return { done: 'trashed', to, warn: `moved to ${to}, but its manifest line was not written (${errCode(e) === '' ? errMsg(e) : errCode(e)}): restore it by moving it back by hand` };
    }
    return { done: 'trashed', to };
}

// On the trash's own volume: a rename into the local trash (instant, always restorable). On another volume: the Recycle
// Bin, only when recycleOne can vouch for it; else the item stays and the reason is reported. Never a delete for good.
function recoverable(part: Part, ctx: Ctx, stamp: string, id: string): Moved {
    const c = canon(part.path);
    if (c === null) {
        return { why: 'its real path cannot be resolved; left where it is' };
    }
    const t = (canon(state()) ?? resolve(state())).slice(0, 2).toUpperCase();
    // The bin's checks (whole measure, paths under 260) must see the long path it acts on, not a short or junction form.
    return !WIN || c.slice(0, 2).toUpperCase() === t
        ? trashOne({ ...part, path: c }, stamp, id)
        : recycleOne(norm(c) === norm(part.path) ? part : { ...part, ...measure(c), path: c }, ctx);
}

export interface TrashRow extends Moved {
    path: string;
}

// `trash <path ...>`: files found by hand. Refuses a top folder, a held path and a git checkout.
export function trashPaths(paths: readonly string[], ctx: Ctx, stamp: string): TrashRow[] {
    return paths.map((p, n): TrashRow => {
        const path = resolve(p);
        const part: Part | null = lst(path) === null ? null : { path, ...measure(path) };
        // judged by its real long form, like a row of the map
        const why = part === null ? 'not found' : refusal(canon(path) ?? path, ctx);
        if (why !== null || part === null) {
            return { path, why: why ?? 'not found' };
        }
        return { path, ...recoverable(part, ctx, stamp, `hand-${stamp}-${process.pid}-${n + 1}`) };
    });
}

/** The id the person's consent for a hand-found path is recorded under: its name, and a hash of its real path. */
export const handId = (path: string): string => {
    const real = canon(resolve(path)) ?? resolve(path);
    const name = basename(real).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 24);
    return `hand:${name === '' ? 'path' : name}-${hash(norm(real))}`;
};

export interface RestoreRow {
    stamp: string;
    id: string;
    from: string;
    bytes: number;
    at: string;
    held: string;
    why?: string;
    restored?: boolean;
}

// key: a stamp (a whole apply), an item id, or the original path. No key lists what the trash holds.
export function restore(key?: string): RestoreRow[] {
    const root = TRASH();
    const rows: RestoreRow[] = [];
    for (const stamp of ls(root).sort()) {
        for (const line of read(join(root, stamp, 'manifest.jsonl')).split('\n')) {
            const m = asRec(parse(line));
            const dir = join(root, stamp);
            const to = m['to'];
            const from = m['from'];
            const at = typeof to === 'string' ? join(dir, to) : '';
            // manifest.jsonl is a file anyone can edit: only what lies strictly inside this stamp's folder (not "", ".", "..\x"),
            // back to an absolute drive path (not a share)
            if (at === '' || norm(at) === norm(dir) || !inside(at, dir) || typeof from !== 'string' || !(WIN ? /^[A-Za-z]:[\\/]/u : /^\//u).test(from) || lst(at) === null) {
                // not in the trash any more: restored or emptied
                continue;
            }
            rows.push({ stamp, id: str(m['id']), from, bytes: num(m['bytes']), at: str(m['at']), held: at });
        }
    }
    if (key === undefined) {
        return rows;
    }
    const out: RestoreRow[] = [];
    for (const r of rows.filter((x) => [x.stamp, x.id, x.from].includes(key))) {
        if (lst(r.from) !== null) {
            out.push({ ...r, why: 'something is already at the original path; left in the trash' });
            continue;
        }
        let link: string | undefined;
        // mkdir and rename would follow it
        for (let d = dirname(r.from); link === undefined && dirname(d) !== d; d = dirname(d)) {
            if (lst(d)?.isSymbolicLink() === true) {
                link = d;
            }
        }
        if (link !== undefined) {
            out.push({ ...r, why: `${link} is a junction or symlink now, so the item would land elsewhere; left in the trash` });
            continue;
        }
        try {
            mkdirSync(dirname(r.from), { recursive: true });
            renameSync(r.held, r.from);
            out.push({ ...r, restored: true });
        } catch (e) {
            out.push({ ...r, why: `not restored (${errCode(e) === '' ? errMsg(e) : errCode(e)}); still in ${r.held}` });
        }
    }
    return out;
}

export const SILENT = /(^|\s)[/-]{1,2}(s|silent|verysilent|quiet|q|qn|qb|qr|passive)([!+=-]|\s|$)|--mode[= ](silent|unattended)/iu;

// One apply at a time on this machine: two would credit each other's Recycle Bin growth and both pass its room check.
function lock(): () => void {
    const f = join(state(), 'cleanup-apply.lock');
    mkdirSync(state(), { recursive: true });
    for (let i = 0; i < 2; i++) {
        try {
            writeFileSync(f, String(process.pid), { flag: 'wx' });
            return () => {
                if (Number(read(f)) === process.pid) {
                    rmSync(f, { force: true });
                }
            };
        } catch (e) {
            if (errCode(e) !== 'EEXIST') {
                throw e;
            }
        }
        const pid = Number(read(f));
        const young = Date.now() - (lst(f)?.mtimeMs ?? 0) < 60e3;
        // A stale lock is renamed away, not deleted: of two runs that rename it at once, only one succeeds.
        // A slow run can still rename a lock another run wrote just after; fine for a person-started command.
        const drop = (): void => {
            try {
                renameSync(f, `${f}.${process.pid}.stale`);
                rmSync(`${f}.${process.pid}.stale`, { force: true });
            } catch (e) {
                if (errCode(e) !== 'ENOENT') {
                    throw e;
                }
            }
        };
        // empty: a crash mid-write
        if (!(pid > 0)) {
            if (young) {
                throw new Error(`another cleanup apply is starting (${f}); wait a minute`);
            }
            drop();
            continue;
        }
        let running1 = true;
        try {
            process.kill(pid, 0);
        } catch (e) {
            if (errCode(e) !== 'ESRCH') {
                throw e;
            }
            running1 = false;
        }
        if (running1) {
            throw new Error(`another cleanup apply runs (pid ${pid}); wait for it, or delete ${f} if none does`);
        }
        drop();
    }
    throw new Error(`could not take ${f}`);
}

export interface ApplyRow {
    at: string;
    id: string;
    rule?: string | undefined;
    method?: Method | undefined;
    before: number;
    after: number;
    toBin: number;
    toTrash: number;
    outcome: string;
    notes: string[];
}
export interface ApplyResult {
    rows: ApplyRow[];
    freed: number;
    toBin: number;
    toTrash: number;
    trash: string | undefined;
    free: [Record<string, number>, Record<string, number>];
}

export function apply(ids: readonly string[], rules: readonly Rule[], ctx: Ctx = gather()): ApplyResult {
    const unlock = lock();
    try {
        return applyLocked(ids, rules, ctx);
    } finally {
        unlock();
    }
}

// lost: parts that went for good (the Recycle Bin did not take them). A part gone for good is never called trashed.
export const outcomeOf = (r: { unchanged?: boolean; left?: number; lost?: number; trashed?: number; toBin?: number; soft?: boolean }): string => {
    if (r.unchanged === true) {
        return 'unchanged';
    }
    if ((r.left ?? 0) > 0) {
        return 'partly left';
    }
    const lost = (r.lost ?? 0) > 0;
    const trashed = (r.trashed ?? 0) > 0;
    if (lost && (trashed || (r.toBin ?? 0) > 0)) {
        return 'partly deleted';
    }
    if (lost) {
        return 'deleted';
    }
    if (trashed) {
        return 'trashed';
    }
    return r.soft === true ? 'recycled' : 'deleted';
};

// What apply says about one part it moved, or kept.
function noteOf(part: Part, r: Moved): string[] {
    if (r.why !== undefined) {
        return [`kept ${part.path}: ${r.why}`];
    }
    if (r.done === 'trashed') {
        return [`${part.path} -> ${r.to}${r.warn === undefined ? '' : `; ${r.warn}`}`];
    }
    return r.warn === undefined ? [] : [`${part.path}: ${r.warn}`];
}

function applyLocked(ids: readonly string[], rules: readonly Rule[], ctx: Ctx): ApplyResult {
    // Every rule, not only the picked ones: an earlier rule's claim on a path must hold here as it did in the scan.
    const { items } = evaluate(rules, ctx);
    // the map's rows the person picked: made from the saved map, their holds read now
    const wanted = new Set(ids.filter((i) => i.startsWith('map:')));
    if (wanted.size > 0) {
        items.push(...mapItems(loadRows().filter((r) => wanted.has(r.id)), ctx, { measureParts: true }));
    }
    const look = (): void => {
        // ctx.fixed: the selftest's own process list
        if (ctx.fixed !== true) {
            ctx.procs = gather().procs;
        }
    };
    // the walk took a minute or more: look at the programs again before the first item
    look();
    const out: ApplyRow[] = [];
    const free0 = driveFree();
    const stamp = stampNow();
    const logf = join(state(), 'cleanup-log.jsonl');
    let seen = Date.now();
    // a program started during a long apply
    const fresh = (): void => {
        if (Date.now() - seen > 60e3) {
            seen = Date.now();
            look();
        }
    };
    mkdirSync(state(), { recursive: true });
    for (const id of new Set(ids)) {
        const prev = out.at(-1);
        // logged as it goes: a crash later keeps what was done
        if (prev !== undefined) {
            appendFileSync(logf, `${JSON.stringify(prev)}\n`);
        }
        const it = items.find((i) => i.id === id);
        // after starts equal to before: an item skipped or held frees nothing, whichever `continue` it leaves by
        const row: ApplyRow = { at: new Date().toISOString(), id, rule: it?.rule, method: it?.method, before: it?.bytes ?? 0, after: it?.bytes ?? 0, toBin: 0, toTrash: 0, outcome: 'skipped', notes: [] };
        out.push(row);
        try {
            if (it === undefined) {
                row.notes.push('not found on a fresh scan: gone, now in use, too young or too small');
                continue;
            }
            fresh();
            const busy = [...running(it, ctx.procs), ...it.blockers];
            if (busy.length > 0) {
                row.notes.push(...new Set(busy));
                continue;
            }
            if (it.tier === 'admin') {
                row.notes.push('admin item: use `admin` to write the .bat');
                continue;
            }
            if (it.method === 'none') {
                row.notes.push(`yours to do: ${it.lose ?? it.title}`);
                continue;
            }
            if (it.method === 'uninstall') {
                row.after = row.before;
                const un = it.uninstall ?? '';
                if (!WIN) {
                    row.notes.push(`run: ${un}`);
                    continue;
                }
                if (un.startsWith('steam://')) {
                    spawn('cmd', ['/d', '/c', 'start', '""', un], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
                } else if (SILENT.test(un)) {
                    row.notes.push(`its uninstaller runs silently, so it was not started; run it yourself: ${un}`);
                    continue;
                } else {
                    spawn(un, { shell: true, detached: true, stdio: 'ignore' }).unref();
                }
                row.outcome = 'opened';
                row.notes.push('confirm in its own window, then scan again');
                continue;
            }
            // a chat opened or resumed since the scan
            ctx.sessions = sessions(ctx);
            const why = (p: Part): string | null => (forbidden(p.path) ? 'a top folder' : null)
                ?? holdOf(p.path, ctx)
                ?? (it.scratch === true && ctx.sessions.some((s) => s.live && s.id === '') ? 'a session file did not read, so every scratch folder is held' : null)
                ?? (it.keepRepos === true && holdsGit(p.path) ? REPO : null)
                ?? ((it.minAgeHours ?? 0) > 0 && measure(p.path, Date.now(), it.birth).newest > Date.now() - (it.minAgeHours ?? 0) * HOUR ? 'written to since the scan' : null);
            if ((it.method === 'vendor' && it.vendor !== undefined) || it.atomic === true) {
                const w = it.parts.map(why).find((x) => x !== null);
                if (w !== undefined && w !== null && it.atomic === true) {
                    row.notes.push(`kept all: ${w}`);
                    row.after = row.before;
                    continue;
                }
            }
            if (it.method === 'vendor' && it.vendor !== undefined) {
                const w = it.parts.map(why).find((x) => x !== null);
                if (w !== undefined && w !== null) {
                    row.notes.push(`not cleaned: ${w}`);
                    row.after = row.before;
                    continue;
                }
                // Run from the Windows folder, like the lookup (hasTool).
                const cwd = toolCwd();
                const tool = it.vendor.split(' ')[0] ?? '';
                if (hasTool(tool)) {
                    // The tool decides what goes (pnpm store prune keeps what projects link to): its result is measured, never
                    // followed by a delete of its own folder; a failed run deletes nothing either.
                    const r = spawnSync(it.vendor, { shell: true, encoding: 'utf8', timeout: 600e3, cwd });
                    const said = (r.stdout.trim() === '' ? r.stderr : r.stdout).trim();
                    row.notes.push(`${it.vendor}: exit ${r.status}${said === '' ? '' : ` - ${said.split('\n').pop()}`}`);
                    row.after = it.parts.reduce((s, p) => s + measure(p.path).bytes, 0);
                    row.outcome = r.status === 0 ? (row.after < row.before ? 'deleted' : 'unchanged') : 'unchanged';
                    continue;
                }
                // The label promised the tool's own clean (pnpm store prune keeps what projects link to): without the tool
                // nothing is done rather than a whole-folder delete nobody picked.
                row.notes.push(`${tool} is not installed here, so nothing was done; delete ${it.paths[0]} by hand if ${tool} is no longer used`);
                row.outcome = 'unchanged';
                continue;
            }
            let lost = 0;
            let trashed = 0;
            row.after = 0;
            for (const part of it.parts) {
                ctx.sessions = sessions(ctx);
                fresh();
                const w = why(part) ?? (running(it, ctx.procs)[0] ?? null);
                if (w !== null) {
                    row.notes.push(`kept ${part.path}: ${w}`);
                    row.after += part.bytes;
                    continue;
                }
                const isSoft = soft(it);
                const r: Moved = isSoft ? recoverable(part, ctx, stamp, id) : {};
                row.notes.push(...noteOf(part, r));
                if (r.why !== undefined) {
                    row.after += part.bytes;
                    continue;
                }
                if (r.done === 'trashed') {
                    row.toTrash += part.bytes;
                    trashed++;
                } else if (isSoft && r.warn === undefined) {
                    row.toBin += part.bytes;
                } else if (isSoft) {
                    lost++;
                } else if (lst(part.path) !== null) {
                    wipe(part.path);
                }
                row.after += measure(part.path).bytes;
            }
            const left = it.parts.filter((p) => lst(p.path) !== null).length;
            row.outcome = outcomeOf({ unchanged: row.after === row.before && left === it.parts.length, left, lost, trashed, toBin: row.toBin, soft: soft(it) });
            if (left > 0 && row.outcome === 'partly left') {
                row.notes.push(`${left} of ${it.parts.length} paths still there (files in use or kept)`);
            }
        } catch (e) {
            // one item's failure stops neither the log nor the rest; what it did is measured, not assumed
            row.outcome = 'error';
            row.notes.push(errMsg(e));
            if (it !== undefined) {
                row.after = it.parts.reduce((s, p) => s + measure(p.path).bytes, 0);
            }
        }
    }
    const last = out.at(-1);
    if (last !== undefined) {
        appendFileSync(logf, `${JSON.stringify(last)}\n`);
    }
    // What went to the Recycle Bin or the local trash still takes disk space until it is emptied: counted apart.
    const sum = (k: 'toBin' | 'toTrash'): number => out.reduce((s, r) => s + r[k], 0);
    return { rows: out, freed: out.reduce((s, r) => s + Math.max(0, r.before - r.after - r.toBin - r.toTrash), 0), toBin: sum('toBin'), toTrash: sum('toTrash'), trash: out.some((r) => r.toTrash > 0) ? stamp : undefined, free: [free0, driveFree()] };
}

const driveRoots = (): string[] => (WIN ? (VOLS.length > 0 ? VOLS : ['C:']).map((d) => `${d}\\`) : ['/']);
const driveFree = (): Record<string, number> => Object.fromEntries(driveRoots().flatMap((d): [string, number][] => {
    try {
        const s = statfsSync(d);
        return [[d.slice(0, 2), s.bavail * s.bsize]];
    } catch {
        return [];
    }
}));
const driveTotals = (): Record<string, { free: number; total: number }> => Object.fromEntries(driveRoots().flatMap((d): [string, { free: number; total: number }][] => {
    try {
        const s = statfsSync(d);
        return [[d.slice(0, 2), { free: s.bavail * s.bsize, total: s.blocks * s.bsize }]];
    } catch {
        return [];
    }
}));

export interface AdminResult {
    file: string;
    ids: string[];
    held: string[];
    missing: string[];
}

// Writes the .bat for admin items; the person runs it elevated. English text: the console shows Cyrillic as ???.
export function admin(ids: readonly string[], rules: readonly Rule[], ctx?: Ctx): AdminResult {
    // The scan takes minutes: an id whose rule is no admin rule cannot match, so with none left there is no scan at all.
    const known = new Set(rules.filter((r) => r.tier === 'admin' && r.off !== true).map((r) => r.id));
    const items = ids.some((id) => known.has(id.split(':')[0] ?? '')) ? evaluate(rules, ctx ?? gather()).items : [];
    // in a .bat a % is doubled, not careted
    const esc = (s: string): string => s.replace(/%/gu, '%%').replace(/[&|<>^()]/gu, '^$&');
    const L = ['@echo off', 'chcp 65001 >nul', 'net session >nul 2>&1 || (echo Right-click this file and choose "Run as administrator". & pause & exit /b 1)'];
    const done: string[] = [];
    const held: string[] = [];
    for (const id of ids) {
        const it = items.find((i) => i.id === id && i.tier === 'admin');
        if (it === undefined) {
            continue;
        }
        if (it.blockers.length > 0) {
            held.push(`${id}: ${it.blockers[0]}`);
            continue;
        }
        done.push(id);
        L.push('echo.', `echo [${esc(id)}] ${esc(it.title)}${(it.bytes ?? 0) > 0 ? ` - ${gb(it.bytes)}` : ''}`, ...(it.explain === undefined ? [] : [`echo     ${esc(it.explain)}`]),
            ...(it.bat ?? it.paths.map((p) => `${lst(p)?.isDirectory() === true ? 'rd /s /q' : 'del /f /q'} "${p.replace(/%/gu, '%%')}"`)));
    }
    L.push('echo.', 'echo Done. You can close this window.', 'pause');
    const f = join(state(), 'cleanup-admin.bat');
    mkdirSync(state(), { recursive: true });
    writeFileSync(f, `${L.join('\r\n')}\r\n`);
    return { file: f, ids: done, held, missing: ids.filter((i) => !done.includes(i) && !held.some((h) => h.startsWith(`${i}:`))) };
}

// ---- output ---------------------------------------------------------------------------------------------------

export function show(s: Summary): string[] {
    const w = Math.max(4, ...s.items.map((i) => i.id.length));
    const L: string[] = [];
    const ok = s.items.filter((i) => i.blockers.length === 0 && i.paths.length + ((i.uninstall ?? '') !== '' || i.method === 'none' || i.bat !== undefined ? 1 : 0) > 0);
    const total = ok.filter((i) => i.tier === 'safe' || i.tier === 'close-app').reduce((a, i) => a + (i.bytes ?? 0), 0);
    const d = driveTotals();
    L.push(`drives: ${Object.entries(d).map(([k, v]) => `${k} ${gb(v.free)} free of ${gb(v.total)} (${Math.round(100 - 100 * v.free / v.total)}% full)`).join(', ')}`);
    L.push(`${s.live} live chats, ${s.repos} repos under ${s.roots.join(', ') === '' ? 'no project folder' : s.roots.join(', ')}; ready in safe and close-app: ${gb(total)}; omitted: ${s.omitted.small} small, ${s.omitted.young} recently used${s.hidden > 0 ? `; ${s.hidden} processes hide their path without admin, so a hold can miss them` : ''}`);
    for (const t of TIERS) {
        const list = s.items.filter((i) => i.tier === t);
        if (list.length === 0) {
            continue;
        }
        L.push('', t);
        for (const i of list) {
            L.push(`  ${(i.n === undefined ? '' : `${i.n}.`).padStart(4)} ${i.id.padEnd(w)} ${gb(i.bytes).padStart(9)} ${ago(i.newest).padStart(5)}  ${i.title}  [${i.method === 'vendor' ? i.vendor : i.method}]`);
            const pad = `       ${''.padEnd(w)}   `;
            if (i.paths.length <= 10) {
                L.push(...i.paths.map((p) => pad + p));
            } else {
                L.push(`${pad}includes ${i.paths.length} paths and deletes all of them, e.g. ${i.paths[0]} (--json lists all)`);
            }
            if (i.uninstall !== undefined && i.uninstall !== '') {
                L.push(`${pad}uninstaller: ${i.uninstall}`);
            }
            for (const e of [...i.evidence, ...(i.lose === undefined || i.lose === '' ? [] : [`lose: ${i.lose}`])]) {
                L.push(`       ${''.padEnd(w)}   ${e}`);
            }
            for (const b of i.blockers) {
                L.push(`       ${''.padEnd(w)}   HELD: ${b}`);
            }
            if (i.held.length > 0) {
                L.push(`       ${''.padEnd(w)}   kept ${i.held.length} path(s): ${i.held[0]?.why}${i.held.length > 1 ? ', ...' : ''}`);
            }
        }
    }
    if (s.heldOnly.length > 0) {
        L.push('', 'held, nothing to do now:', ...s.heldOnly.map((h) => `  ${h.title} - ${gb(h.bytes)} in ${h.paths} path(s): ${h.why}`));
    }
    return L;
}

// ---- the plan the person answers --------------------------------------------------------------------------------------

const UNDO_NOTE = 'to the local trash (restore brings it back); another drive: the Recycle Bin when it fits, else kept';

/** Writes the plan of these items (the numbers the person picks by) and sets each item's n. */
export function planOf(items: Item[], tool = 'cleanup'): void {
    const list = TIERS.flatMap((t) => items.filter((i) => i.tier === t));
    const plan = makePlan(tool, list.map((i): PlanItemIn => {
        const heldWhy = i.blockers.length > 0 ? i.blockers.join('; ') : i.tier === 'admin' ? 'admin item: written to a .bat' : i.method === 'none' ? 'yours to do by hand' : undefined;
        const item: PlanItemIn = { id: i.id, what: i.title, bytes: i.bytes, how: soft(i) || i.method === 'uninstall' ? 'undo' : 'forever', byName: i.tier === 'owner' };
        if (soft(i)) {
            item.note = UNDO_NOTE;
        } else if (i.method === 'uninstall') {
            item.note = 'its uninstaller opens';
        }
        if (heldWhy !== undefined) {
            item.held = heldWhy;
        }
        return item;
    }), { scope: 'machine' });
    for (const p of plan.items) {
        const it = list.find((i) => i.id === p.id);
        if (it !== undefined) {
            it.n = p.n;
        }
    }
}

// How long `scan --map` waits for a map another process is still writing, and how old a map may be.
const MAP_WAIT_SEC = 120;
const MAP_MAX_AGE = 6 * HOUR;
function waitForMap(file: string): MapRow[] | null {
    for (let i = 0; i < MAP_WAIT_SEC * 2; i++) {
        if (existsSync(file)) {
            // the map is written whole and renamed into place, so a file that exists is complete
            return num(asRec(parse(read(file)))['at']) > Date.now() - MAP_MAX_AGE ? loadRows(file) : null;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
    return null;
}

// ---- CLI ------------------------------------------------------------------------------------------------------

const USAGE = 'usage: node machine.mts scan | map | apply <id ...> | admin <id ...> | offer <path ...> | trash <path ...> | restore [<stamp|id|path>] | --selftest   [--json] [--rules <file>]';

async function main(argv: string[]): Promise<void> {
    if (argv[0] === '--selftest') {
        const { selftest } = await import('./machine-selftest.mts');
        selftest();
        return;
    }
    const flag = (n: string): boolean => {
        const i = argv.indexOf(n);
        if (i >= 0) {
            argv.splice(i, 1);
        }
        return i >= 0;
    };
    const opt = (n: string): string | undefined => {
        const i = argv.indexOf(n);
        if (i < 0) {
            return undefined;
        }
        const v = argv[i + 1];
        argv.splice(i, 2);
        return v;
    };
    // `map --json out.json` writes the file; any other --json prints JSON
    let jsonOut: string | undefined;
    const ji = argv.indexOf('--json');
    const jv = argv[ji + 1];
    if (argv[0] === 'map' && ji >= 0 && jv !== undefined && !jv.startsWith('--')) {
        jsonOut = jv;
        argv.splice(ji, 2);
    }
    const json = flag('--json');
    const extra = opt('--rules');
    const mapArg = opt('--map');
    const [cmd, ...ids] = argv;
    const say = (obj: unknown, lines: () => string[]): void => {
        console.log(json ? JSON.stringify(obj, null, 1) : lines().join('\n'));
    };
    if (cmd === 'scan') {
        const rules = loadRules(extra);
        const ctx = gather();
        const s = evaluate(rules, ctx);
        if (mapArg !== undefined) {
            const rows = waitForMap(mapArg);
            if (rows === null) {
                console.error(`scan: no fresh map at ${mapArg} (within ${MAP_WAIT_SEC} s, under ${MAP_MAX_AGE / HOUR} h old): the list has the catalog only`);
            }
            s.items.push(...mapItems(notInCatalog(rows ?? [], s.items), ctx, { measureParts: false }));
            s.items.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || (b.bytes ?? 0) - (a.bytes ?? 0));
        }
        // The person picks by these numbers; confirm.mts reads their answer. Same order as show() prints.
        planOf(s.items);
        say(s, () => show(s));
        return;
    }
    if (cmd === 'map') {
        const driveArg = opt('--drives');
        const depth = Number(opt('--depth') ?? 4);
        const minArg = opt('--min') ?? '1GB';
        const min = parseSize(minArg);
        const timeoutSec = Number(opt('--timeout') ?? DEFAULT_TIMEOUT_SEC);
        const engineArg = opt('--engine') ?? 'auto';
        const plan = flag('--plan');
        const engine = engineArg === 'cs' || engineArg === 'node' ? engineArg : 'auto';
        if (min === null || !(depth >= 1) || !(timeoutSec > 0)) {
            console.error(`map: --min must be a size like 1GB or 500MB, --depth a number from 1, --timeout seconds (got --min ${minArg})`);
            process.exitCode = 2;
            return;
        }
        const rules = loadRules(extra);
        const rep = await runMap({ drives: driveArg === undefined ? (await import('./map.mts')).localDrives() : driveArg.split(',').map((d) => d.trim()).filter(Boolean), depth, min, timeoutSec, engine, cover: coverOf(rules) });
        saveMap(rep, mapFile());
        if (jsonOut !== undefined) {
            saveMap(rep, resolve(jsonOut));
        }
        process.exitCode = rep.drives.some((d) => d.error !== undefined) ? 1 : 0;
        if (!plan) {
            say(rep, () => format(rep));
            return;
        }
        const ctx = gather();
        const items = mapItems(rep.drives.flatMap((d) => [...d.rows, ...d.files]).filter((r) => r.kind !== 'rest'), ctx, { measureParts: false });
        planOf(items);
        const s: Summary = { items, heldOnly: [], omitted: { small: 0, young: 0 }, roots: [], repos: 0, live: ctx.sessions.filter((x) => x.live).length, hidden: 0 };
        say(rep, () => [...format(rep), ...show(s)]);
        return;
    }
    if (cmd === 'apply' && ids.length > 0) {
        try {
            check('cleanup', ids, { scope: 'machine' });
        } catch (e) {
            console.error(errMsg(e));
            process.exitCode = 2;
            return;
        }
        const a = apply(ids, loadRules(extra));
        process.exitCode = a.rows.some((r) => ['skipped', 'unchanged', 'error'].includes(r.outcome)) ? 1 : 0;
        const spaceNow = (d: string): string => `${d} ${gb(a.free[0][d])} -> ${gb(a.free[1][d])}`;
        say(a, () => [...a.rows.map((r) => `${r.outcome.padEnd(11)} ${r.id}  ${gb(Math.max(0, r.before - r.after))}${r.notes.length > 0 ? `  ${r.notes.join('; ')}` : ''}`),
            `freed about ${gb(a.freed)}${a.toBin > 0 ? `, and ${gb(a.toBin)} went to the Recycle Bin (still on disk until it is emptied)` : ''}${a.toTrash > 0 ? `, and ${gb(a.toTrash)} went to the local trash ${join(TRASH(), a.trash ?? '')} (still on disk; undo: node machine.mts restore ${a.trash}, or restore <id>)` : ''}; free space ${Object.keys(a.free[0]).map(spaceNow).join(', ')}; log: ${join(state(), 'cleanup-log.jsonl')}`]);
        return;
    }
    if (cmd === 'offer' && ids.length > 0) {
        const ctx = gather();
        const items = ids.map((p): Item => {
            const path = resolve(p);
            const real = canon(path) ?? path;
            const m = measure(real, ctx.now);
            const why = lst(real) === null ? 'not found' : refusal(real, ctx);
            return { id: handId(path), rule: 'hand', title: real, tier: 'owner', method: 'recycle', paths: [real], parts: [], bytes: m.bytes, newest: m.newest, held: [], blockers: why === null ? [] : [why], evidence: [], keepRepos: true, recover: true };
        });
        planOf(items, 'cleanup-hand');
        const s: Summary = { items, heldOnly: [], omitted: { small: 0, young: 0 }, roots: [], repos: 0, live: ctx.sessions.filter((x) => x.live).length, hidden: 0 };
        say(s, () => show(s));
        return;
    }
    if (cmd === 'trash' && ids.length > 0) {
        // A hand-found path needs the person's numbers, like every item of a scan: `offer` made the list, confirm.mts select read the answer.
        try {
            check('cleanup-hand', ids.map(handId), { scope: 'machine' });
        } catch (e) {
            console.error(errMsg(e));
            process.exitCode = 2;
            return;
        }
        const ctx = gather();
        const stamp = stampNow();
        const unlock = lock();
        try {
            ctx.sessions = sessions(ctx);
            const rows = trashPaths(ids, ctx, stamp);
            process.exitCode = rows.some((r) => r.why !== undefined) ? 1 : 0;
            say({ rows, trash: stamp }, () => [...rows.map((r) => (r.why === undefined ? `${r.done} ${r.path}${r.to === undefined ? '' : ` -> ${r.to}`}${r.warn === undefined ? '' : `; ${r.warn}`}` : `kept ${r.path}: ${r.why}`)),
                ...(rows.some((r) => r.done === 'trashed') ? [`undo: node machine.mts restore ${stamp}`] : [])]);
        } finally {
            unlock();
        }
        return;
    }
    if (cmd === 'restore') {
        const rows = restore(ids[0]);
        process.exitCode = rows.some((r) => r.why !== undefined) ? 1 : 0;
        say(rows, () => (rows.length === 0 ? [ids.length > 0 ? 'nothing in the trash matches' : 'the trash is empty']
            : rows.map((r) => (ids.length > 0 ? (r.restored === true ? `restored ${r.from}` : `kept in the trash: ${r.from}: ${r.why}`) : `${r.stamp}  ${r.id}  ${gb(r.bytes)}  ${r.from}`))));
        return;
    }
    if (cmd === 'admin' && ids.length > 0) {
        const r = admin(ids, loadRules(extra));
        say(r, () => [r.ids.length > 0 ? `wrote ${r.file} for ${r.ids.join(', ')}: right-click it, Run as administrator` : 'no admin item matched',
            ...r.held.map((h) => `left out, held: ${h}`), ...(r.missing.length > 0 ? [`not admin items or not found: ${r.missing.join(', ')}`] : [])]);
        return;
    }
    console.error(USAGE);
    process.exitCode = 2;
}

// Real paths on both sides: a plugin cache reached through a junction or an 8.3 name must still run, not exit 0 silently.
const real = (p: string): string => {
    try {
        return realpathSync.native(p).toLowerCase();
    } catch {
        return resolve(p).toLowerCase();
    }
};
if (process.argv[1] !== undefined && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
    // not awaited at the top level: --selftest imports this module back, which a pending top-level await would deadlock
    main(process.argv.slice(2)).catch((e: unknown) => {
        console.error(errMsg(e));
        process.exitCode = 1;
    });
}
