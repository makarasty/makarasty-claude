#!/usr/bin/env node
// prune.mts - moves local branches and worktrees that nobody needs after a merge into an undoable trash.
// Local only: nothing here pushes, fetches or changes a remote ref, so other developers' branches stay.
//
//   node prune.mts scan                          verdicts: trash | ask | keep, one reason each
//   node prune.mts trash <id ...> | --safe       --safe = every `trash` verdict; ids come from scan (b:<branch>, w:<worktree>)
//   node prune.mts list [--all]                  what is in the trash (--all: every repo with trash on this machine)
//   node prune.mts restore <trash id> [--as <new branch name>]
//   node prune.mts empty <trash id> ... | --older 30d | --all   (never automatic; the person picks what goes)
//   node prune.mts --selftest
// Every command takes --repo <dir> (default: cwd) and --json.
//
// The trash is <git common dir>/makarasty-trash/: the same volume as the repo, so a worktree moves by rename and
// is never copied. index.jsonl there holds one record per entry; a pointer line goes to a global index
// (%LOCALAPPDATA%\makarasty\trash-index.jsonl, else ${XDG_DATA_HOME:-~/.local/share}/makarasty/trash-index.jsonl).
// - branch: a ref refs/makarasty-trash/<id>/<name> keeps the tip, then the branch ref goes.
// - worktree: locked, its directory renamed into the trash, then git's admin dir (lock inside) moved beside it;
//   a trash ref keeps its HEAD. Older entries left the locked admin dir in place; restore and empty take both.
// - worktree-meta (a worktree whose directory is gone): git's admin dir is moved into the trash.
// `empty` deletes only what has a record, and unlinks every symlink and junction before a recursive delete:
// `git worktree remove` and recursive deletes follow a junction and empty its target [docs/MEASUREMENTS.md M32, M45].
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { binCtx, recycleOne } from '../cleanup/machine.mts';
import { measure } from '../cleanup/paths.mts';
import { check, makePlan } from '../lib/confirm.mts';
import type { PlanItem, PlanItemIn } from '../lib/confirm.mts';
import { chats, lastEvent } from '../lib/live.mts';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
// the lock reason on a trashed worktree: `makarasty-trash <id>`
const LOCK = 'makarasty-trash';
// A trashed worktree's admin dir waits beside its tree, so `git worktree list` and the app's worktree picker stop showing
// it (owner, 2026-12-01: trashed trees still filled the picker); the name differs from the tree's own folder name.
const adminStore = (c: { trash: string }, id: string, from: string): string => join(c.trash, id, basename(from) === 'git-admin' ? 'git-admin-1' : 'git-admin');

// ---- the Windows Recycle Bin ----------------------------------------------------------------------------------
// Owner, 2026-12-01: a worktree goes to his own Recycle Bin, which he sees and empties himself, not to a folder inside
// .git. It goes whole, git's admin dir (lock inside) carried in it as ADMIN_IN; junctions are unlinked first (the bin's
// own delete must never reach their targets) and recorded, so restore links them again. What the bin cannot take
// whole (too big, the bin off) stays in <git dir>/makarasty-trash as before, with the reason. A tree whose inner paths
// pass 260 characters goes from a short name at its drive's root (binFrom), since the bin deletes such paths for good.
const ADMIN_IN = '.makarasty-git-admin';
interface LinkRec { path: string; target: string }
interface Bin { recycle: (p: string) => { done?: string; why?: string; warn?: string; long?: boolean }; undelete: (p: string) => string | null }
let binCache: Pick<ReturnType<typeof binCtx>, 'volumes' | 'sid'> | undefined;
const realBin: Bin = {
    recycle: (p) => {
        binCache ??= binCtx();
        return recycleOne({ path: p, ...measure(p) }, binCache);
    },
    // The bin's own Restore puts the folder back where it was; null when it did, else why not.
    undelete: (p) => {
        const ps = `$b = (New-Object -ComObject Shell.Application).Namespace(10); $m = @($b.Items() | ? { $_.Name -eq $env:PRUNE_NAME -and $_.ExtendedProperty('System.Recycle.DeletedFrom') -eq $env:PRUNE_DIR }); if ($m.Count -ne 1) { "the Recycle Bin holds $($m.Count) items named $env:PRUNE_NAME from $env:PRUNE_DIR"; exit 1 }; $m[0].InvokeVerb('undelete')`;
        const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
            { encoding: 'utf8', timeout: 600e3, env: { ...process.env, PRUNE_NAME: basename(p), PRUNE_DIR: dirname(p) } });
        return existsSync(p) ? null : firstLine(`${r.stdout}${r.stderr}`.trim()) || 'the Recycle Bin did not give it back';
    },
};
let bin: Bin = realBin;
// where a long-path tree waits for the bin; the selftest points it into its own folder
let shortDir = (p: string): string => parse(p).root;
function relink(dir: string, links: LinkRec[]): void {
    for (const l of links) {
        if (!there(join(dir, l.path))) {
            symlinkSync(l.target, join(dir, l.path), 'junction');
        }
    }
}
// How toBin moves a folder; the selftest swaps it for one that fails, since a held handle (EBUSY/EPERM) cannot be staged portably.
let moveDir: (from: string, to: string) => void = renameSync;
// The tree to the bin with its admin dir; `why` is why not, and then the tree, its links and the admin dir are as before, except what
// the reason says stays behind. `links` are the junctions found, for a record whose restore must make them again.
// It throws only when the tree itself cannot come home from its short name: the message says where it is.
interface Binned { links: LinkRec[]; warn: string | undefined; binFrom: string | undefined }
interface NotBinned { why: string; links: LinkRec[] }
function toBin(admin: string, path: string): Binned | NotBinned {
    if (process.platform !== 'win32') {
        return { why: 'the Recycle Bin is Windows-only here', links: [] };
    }
    const links = findLinks(path).map((p) => ({ path: relative(path, p), target: readlinkSync(p) }));
    unlinkLinks(path);
    // where the tree is now; back() works there, and never throws: what it could not put back is part of the reason
    let at = path;
    const back = (why: string): NotBinned => {
        const left: string[] = [];
        try {
            if (existsSync(join(at, ADMIN_IN))) {
                moveDir(join(at, ADMIN_IN), admin);
            }
        } catch (e) {
            left.push(`git's admin dir stays at ${join(at, ADMIN_IN)} (${codeOf(e) ?? messageOf(e)})`);
        }
        try {
            relink(at, links);
        } catch (e) {
            left.push(`its junctions were not re-made (${codeOf(e) ?? messageOf(e)})`);
        }
        return { why: left.length === 0 ? why : `${why}; ${left.join('; ')}`, links };
    };
    if (findLinks(path).length > 0) {
        return back('a link inside could not be unlinked');
    }
    try {
        // none: git already forgot it, restore re-attaches the tree
        if (existsSync(admin)) {
            moveDir(admin, join(path, ADMIN_IN));
        }
    } catch (e) {
        return back(`git's admin dir would not move (${String(codeOf(e))})`);
    }
    const r = bin.recycle(path);
    if (!existsSync(path)) {
        return { links, warn: r.warn, binFrom: undefined };
    }
    if (r.long !== true) {
        return back(r.why ?? 'the Recycle Bin did not take it');
    }
    let short = join(shortDir(path), basename(path));
    for (let n = 1; existsSync(short); n++) {
        short = join(shortDir(path), `${basename(path)}-${n}`);
    }
    try {
        moveDir(path, short);
    } catch (e) {
        return back(`it would not move to ${short} (${String(codeOf(e))})`);
    }
    at = short;
    const r2 = bin.recycle(short);
    if (existsSync(short)) {
        try {
            moveDir(short, path);
        } catch (e) {
            // the tree stays at its short name: put git's record back inside it, then say where it is
            throw new Error(back(`the tree could not move home from ${short} (${String(codeOf(e))}) and is still there`).why, { cause: e });
        }
        at = path;
        return back(r2.why ?? 'the Recycle Bin did not take it');
    }
    return { links, warn: r2.warn, binFrom: short };
}
class Refusal extends Error { }

type Raw = Record<string, unknown>;
const isRec = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (s: string | null | undefined): s is string => s !== null && s !== undefined && s !== '';

// ---- small helpers ----------------------------------------------------------------------------------------------

const codeOf = (e: unknown): string | undefined => (isRec(e) && typeof e['code'] === 'string' ? e['code'] : undefined);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const stackOf = (e: unknown): string => (e instanceof Error && has(e.stack) ? e.stack : String(e));

interface Run { code: number | null; out: string; err: string }
function run(args: string[], cwd?: string): Run {
    // GIT_OPTIONAL_LOCKS=0: a read-only `git status` otherwise takes index.lock to refresh the index and fails the
    // commit or checkout another chat runs in the same checkout at that moment. Writes take their locks regardless.
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    if (r.error !== undefined) {
        throw r.error;
    }
    return { code: r.status, out: r.stdout.replace(/\r?\n$/u, ''), err: r.stderr.trim() };
}
// git exited with a code other than 0 (killed by a signal, code null, counts as not failed, as before)
const failed = (r: Run): boolean => r.code !== null && r.code !== 0;
const firstLine = (s: string): string => s.split('\n')[0] ?? '';
function git(args: string[], cwd?: string): string {
    const r = run(args, cwd);
    if (r.code !== 0) {
        const why = firstLine(r.err);
        throw new Error(`git ${args.join(' ')}: ${why === '' ? 'exit ' + r.code : why}`);
    }
    return r.out;
}
const text = (p: string): string | null => {
    try {
        return readFileSync(p, 'utf8').trim();
    } catch {
        return null;
    }
};
// One spelling per directory, so two paths to it compare equal. Linux file names are case-sensitive.
const key = (p: string): string => {
    let r = resolve(p);
    try {
        r = realpathSync.native(r);
    } catch {
        // not on disk: the spelling as given
    }
    return process.platform === 'linux' ? r : r.toLowerCase();
};
const inside = (p: string, dir: string): boolean => key(p).startsWith(key(dir) + sep);
const ago = (ms: number): string => {
    const h = (Date.now() - ms) / HOUR;
    return h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
};
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---- links: copied from scripts/fleet/trees.mts (findLinks, unlinkLinks), native paths for posix ones ----

// `find <d> -type l`: every symlink or junction under d at any depth, in directory order, never entering one.
function findLinks(d: string): string[] {
    const found: string[] = [];
    const walk = (dir: string): void => {
        let ents: string[];
        try {
            ents = readdirSync(dir);
        } catch {
            return;
        }
        for (const n of ents) {
            const p = join(dir, n);
            let s;
            try {
                s = lstatSync(p);
            } catch {
                continue;
            }
            if (s.isSymbolicLink()) {
                found.push(p);
            } else if (s.isDirectory()) {
                walk(p);
            }
        }
    };
    let s;
    try {
        s = lstatSync(d);
    } catch {
        return found;
    }
    if (s.isSymbolicLink()) {
        found.push(d);
    } else if (s.isDirectory()) {
        walk(d);
    }
    return found;
}
const there = (p: string): boolean => {
    try {
        lstatSync(p);
        return true;
    } catch {
        return false;
    }
};

// Unlink every reparse point inside a tree, at any depth, leaving what they point at alone. This is the step that
// makes a later recursive delete safe [M32]. unlinkSync on a junction removes the link only. Callers re-scan.
function unlinkLinks(d: string): number {
    let n = 0;
    for (const e of findLinks(d)) {
        try {
            unlinkSync(e);
        } catch {
            // the rmdir below
        }
        // Windows: should the link survive, `rmdir` (no /S) removes the link, never its target.
        if (there(e) && process.platform === 'win32') {
            spawnSync('cmd', ['/c', `rmdir "${basename(e)}"`], { cwd: dirname(e), stdio: 'ignore', windowsVerbatimArguments: true });
        }
        if (!there(e)) {
            n++;
        }
    }
    return n;
}

// ---- the repo -----------------------------------------------------------------------------------------------

interface Ctx { cwd: string; common: string; top: string | null; trash: string; index: string }
function context(repo: string): Ctx {
    if (!existsSync(repo)) {
        throw new Refusal(`${repo} does not exist`);
    }
    const r = run(['rev-parse', '--git-common-dir'], repo);
    if (failed(r)) {
        throw new Refusal(`${repo} is not a git repository`);
    }
    const common = realpathSync.native(resolve(repo, r.out));
    const t = run(['rev-parse', '--show-toplevel'], repo);
    const trash = join(common, 'makarasty-trash');
    return { cwd: repo, common, top: failed(t) ? null : resolve(t.out), trash, index: join(trash, 'index.jsonl') };
}

interface Defaults { name: string; names: string[]; refs: string[]; label: string }
// origin/HEAD, else main, else master. Merged means reachable from it or from the local branch of that name.
function defaults(cwd: string, bases: string[] = []): Defaults {
    const hasRef = (r: string): boolean => run(['rev-parse', '-q', '--verify', r + '^{commit}'], cwd).code === 0;
    const head = run(['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'], cwd);
    const remote = head.code === 0 && hasRef(head.out) ? head.out : null;
    const name = remote === null ? ['main', 'master'].find((n) => hasRef('refs/heads/' + n)) : remote.replace(/^refs\/remotes\/[^/]+\//u, '');
    if (name === undefined || name === '') {
        throw new Refusal('no default branch: origin/HEAD, main and master are all missing (`git remote set-head origin -a` sets origin/HEAD)');
    }
    const refs: string[] = [];
    if (remote !== null) {
        refs.push(remote);
    }
    if (hasRef('refs/heads/' + name)) {
        refs.push('refs/heads/' + name);
    }
    // --base refs (a work branch the default is not): merged into one of them counts too; their own branch is never a candidate.
    const names = [name];
    for (const b of bases) {
        if (!hasRef(b)) {
            throw new Refusal(`--base ${b}: no such commit or ref`);
        }
        const sym = run(['rev-parse', '--symbolic-full-name', b], cwd).out;
        const full = sym === '' ? b : sym;
        refs.push(full);
        names.push(full.replace(/^refs\/(heads|remotes\/[^/]+)\//u, ''));
    }
    const label = remote === null ? name : remote.slice('refs/remotes/'.length);
    return { name, names, refs, label: [label, ...bases].join(' or ') };
}

interface Worktree { main: boolean; path: string; sha: string | undefined; branch: string | undefined; bare: boolean; inTrash: boolean; item: WtItem | undefined }
// A worktree path holding a newline breaks this split (`list -z` needs git 2.36+), so such a path is not handled.
function worktrees(cwd: string): Worktree[] {
    const out: Worktree[] = [];
    git(['worktree', 'list', '--porcelain'], cwd).split(/\n\n+/u).filter(Boolean).forEach((blk, i) => {
        let path: string | undefined;
        let sha: string | undefined;
        let branch: string | undefined;
        let bare = false;
        for (const l of blk.split('\n')) {
            const [k, ...v] = l.split(' ');
            if (k === 'worktree') {
                path = resolve(v.join(' '));
            } else if (k === 'HEAD') {
                sha = v[0];
            } else if (k === 'branch') {
                branch = v.join(' ').replace(/^refs\/heads\//u, '');
            } else if (k === 'bare') {
                bare = true;
            }
        }
        if (path !== undefined) {
            out.push({ main: i === 0, path, sha, branch, bare, inTrash: false, item: undefined });
        }
    });
    return out;
}

interface Admin { name: string; dir: string; gitdir: string; path: string; locked: string | null }
// git's admin dir per linked worktree: <common>/worktrees/<name>/{gitdir,HEAD,locked}.
function admins(common: string): Admin[] {
    const d = join(common, 'worktrees');
    let names: string[] = [];
    try {
        names = readdirSync(d);
    } catch {
        // no linked worktrees
    }
    const out: Admin[] = [];
    for (const name of names) {
        const dir = join(d, name);
        const gd = text(join(dir, 'gitdir'));
        // worktree.useRelativePaths (git 2.48+) writes gitdir relative to the admin dir.
        if (has(gd)) {
            out.push({ name, dir, gitdir: gd, path: dirname(isAbsolute(gd) ? gd : resolve(dir, gd)), locked: text(join(dir, 'locked')) });
        }
    }
    return out;
}

interface Branch { name: string; sha: string; gone: boolean }
function branches(cwd: string): Branch[] {
    return git(['for-each-ref', '--format=%(refname)%09%(objectname)%09%(upstream)%09%(upstream:track)', 'refs/heads'], cwd)
        .split('\n').filter(Boolean).map((l): Branch => {
            const [ref = '', sha = '', , track = ''] = l.split('\t');
            return { name: ref.slice(11), sha, gone: track === '[gone]' };
        });
}

// Newest mtime of the worktree's tracked files and its .git file.
function touched(wt: string): number {
    let t = 0;
    const st = (p: string): void => {
        try {
            t = Math.max(t, lstatSync(p).mtimeMs);
        } catch {
            // gone since ls-files
        }
    };
    st(join(wt, '.git'));
    for (const f of git(['ls-files', '-z'], wt).split('\0')) {
        if (f !== '') {
            st(join(wt, f));
        }
    }
    return t;
}

// When a Claude chat last did something in the worktree: now while a chat whose folder is inside it is live or idle
// (lib/live.mts), else the last EVENT of its transcripts, projects/<path with non-alphanumerics as '-'>. Never the file
// mtime as the answer: one copy gave 81% of transcripts the same mtime. A write only moves mtime forward, so mtime
// still picks which files to open.
// The `<slug>-` prefix (chats started in a subfolder) also catches a sibling named `<wt>-x`; that costs an extra ask,
// never a wrong trash.
function chatTouched(wt: string, since: number = Date.now() - 2 * HOUR): number {
    const all = chats();
    // A chat whose session file would not read (unknown folder) may be in any worktree: ask about it, as cleanup holds everything.
    if (all.some((s) => s.unknown === true || ((s.state === 'live' || s.state === 'idle') && s.cwd !== '' && (key(s.cwd) === key(wt) || inside(s.cwd, wt))))) {
        return Date.now();
    }
    const cfg = process.env['CLAUDE_CONFIG_DIR'];
    const root = join(has(cfg) ? cfg : join(homedir(), '.claude'), 'projects');
    const fold = (s: string): string => (process.platform === 'linux' ? s : s.toLowerCase());
    const slug = fold(resolve(wt).replace(/[^a-zA-Z0-9]/gu, '-'));
    let t = 0;
    let names: string[] = [];
    try {
        names = readdirSync(root);
    } catch {
        return 0;
    }
    for (const n of names) {
        if (fold(n) === slug || fold(n).startsWith(slug + '-')) {
            t = Math.max(t, newestEvent(join(root, n), since));
        }
    }
    return t;
}
// The last event of the transcripts in one projects/<slug> folder that were written since `since`.
function newestEvent(d: string, since: number): number {
    let t = 0;
    try {
        for (const f of readdirSync(d)) {
            if (f.endsWith('.jsonl') && statSync(join(d, f)).mtimeMs >= since) {
                t = Math.max(t, lastEvent(join(d, f)) ?? 0);
            }
        }
    } catch {
        // a folder that vanished or cannot be read adds nothing
    }
    return t;
}

// Why the worktree is not clean, or null. Plain `git status --porcelain` obeys status.showUntrackedFiles=no,
// submodule ignore=all and assume-unchanged / skip-worktree marks, so a tree with an untracked note or a hidden
// edit would read clean and be trashed; each of those is overridden or checked here.
function changes(wt: string): string | null {
    const fail = (what: string, r: Run): string => {
        const why = firstLine(r.err);
        return `git ${what} failed: ${why === '' ? 'exit ' + r.code : why}`;
    };
    const st = run(['-c', 'status.showUntrackedFiles=all', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none'], wt);
    if (failed(st)) {
        return fail('status', st);
    }
    let n = 0;
    const ents = st.out.split('\0');
    for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        if (e !== undefined && e !== '') {
            n++;
            // a rename or copy carries its source as the next entry
            if (/^[RC]/u.test(e)) {
                i++;
            }
        }
    }
    if (n > 0) {
        return plural(n, 'changed or untracked file');
    }
    const lv = run(['ls-files', '-v', '-z'], wt);
    if (failed(lv)) {
        return fail('ls-files -v', lv);
    }
    // -v tags an assume-unchanged file in lowercase and a skip-worktree one with S: git does not look at either.
    const hid = lv.out.split('\0').filter((l) => /^([a-z]|S) /u.test(l));
    if (hid.length > 0) {
        return `${plural(hid.length, 'file')} marked assume-unchanged or skip-worktree (first: ${(hid[0] ?? '').slice(2)}); an edit there would not show`;
    }
    const o = run(['ls-files', '-o', '--exclude-standard', '-z'], wt);
    if (failed(o)) {
        return fail('ls-files -o', o);
    }
    const un = o.out.split('\0').filter(Boolean);
    return un.length > 0 ? plural(un.length, 'untracked file') : null;
}

// Git-ignored files the tree holds that are not regenerable build output (.env, a local config): neither `status` nor
// ls-files shows them, trash moves them and `empty` deletes them. A link (a node_modules junction) is not data.
// "Regenerable" is a fixed list of folder names, not a judgement: a tree that keeps data in one of them would be missed.
const REGEN = new Set(['node_modules', 'dist', 'build', 'target', '.next', '.nuxt', '__pycache__', '.cache', 'coverage', '.turbo', '.parcel-cache', '.pytest_cache']);
function ignoredFiles(wt: string): string[] {
    const st = run(['status', '--porcelain=v1', '-z', '--ignored', '--untracked-files=normal'], wt);
    if (failed(st)) {
        const why = firstLine(st.err);
        return [`(git status --ignored failed: ${why === '' ? 'exit ' + st.code : why})`];
    }
    return st.out.split('\0').filter((e) => e.startsWith('!! ')).map((e) => e.slice(3))
        .filter((p) => !p.replace(/\/$/u, '').split('/').some((c) => REGEN.has(c)) && lstatSync(join(wt, p), { throwIfNoEntry: false })?.isSymbolicLink() !== true);
}

// A listed worktree (the main one too) inside p: moving p would carry it, its uncommitted work with it.
const heldIn = (p: string, paths: string[]): string | undefined => paths.find((q) => inside(q, p));
const worktreePaths = (c: Ctx): string[] => [...worktrees(c.cwd).map((w) => w.path), ...admins(c.common).map((a) => a.path)];

// Linux and macOS rename a folder that is another process's working directory without a word; Windows refuses.
// Best effort: /proc on Linux, else `lsof -d cwd` when installed, and only processes this user may inspect. A process
// that changes into the folder after this check still loses it; a lock would be needed to close that.
function cwdHolder(dir: string): string | null {
    if (process.platform === 'win32') {
        return null;
    }
    const hit = (p: string): boolean => key(p) === key(dir) || inside(p, dir);
    if (process.platform === 'linux' && existsSync('/proc/self/cwd')) {
        let pids: string[] = [];
        try {
            pids = readdirSync('/proc').filter((n) => /^\d+$/u.test(n) && Number(n) !== process.pid);
        } catch {
            // no /proc listing
        }
        for (const pid of pids) {
            try {
                if (hit(readlinkSync(`/proc/${pid}/cwd`))) {
                    return pid;
                }
            } catch {
                // not ours to inspect
            }
        }
        return null;
    }
    const r = spawnSync('lsof', ['-a', '-d', 'cwd', '-Fpn'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    // no lsof
    if (r.error !== undefined) {
        return null;
    }
    let pid: string | null = null;
    for (const l of r.stdout.split('\n')) {
        if (l.startsWith('p')) {
            pid = l.slice(1);
        } else if (l.startsWith('n') && Number(pid) !== process.pid && hit(l.slice(1))) {
            return pid;
        }
    }
    return null;
}

type Verdict = 'trash' | 'ask' | 'keep';
interface WtItem { id: string; kind: 'worktree'; name: string | undefined; path: string; branch: string | undefined; sha: string | undefined; ignored?: string[] | undefined; verdict: Verdict; reason: string; n?: number }
interface BrItem { id: string; kind: 'branch'; name: string; sha: string; verdict: Verdict; reason: string; n?: number }
type Item = WtItem | BrItem;
const isWt = (i: Item): i is WtItem => i.kind === 'worktree';
const isBr = (i: Item): i is BrItem => i.kind === 'branch';
interface Scan { repo: string; default: string; inTrash: number; items: Item[] }
const onBranch = (branch: string | undefined): string => (has(branch) ? 'branch ' + branch : 'detached HEAD');

// strict: a branch checked out in any live worktree is kept, even one that is a trash candidate itself. `trash`
// rescans this way after moving worktrees, so a branch never goes while a worktree still has it checked out.
export function cmdScan(repo: string, strict = false, bases: string[] = []): Scan {
    const c = context(repo);
    const def = defaults(c.cwd, bases);
    const mergedTips = new Set(def.refs.flatMap((r) => git(['for-each-ref', `--merged=${r}`, '--format=%(objectname)', 'refs/heads'], c.cwd).split('\n')));
    const merged = (sha: string): boolean => mergedTips.has(sha) || def.refs.some((r) => run(['merge-base', '--is-ancestor', sha, r], c.cwd).code === 0);
    const ahead = (sha: string): string => {
        const n = Number(git(['rev-list', '--count', sha, '--not', ...def.refs], c.cwd));
        return `${plural(n, 'commit')} not in ${def.label}, last "${git(['log', '-1', '--format=%s', sha, '--not', ...def.refs], c.cwd)}"`;
    };
    // The merge `git merge-tree` (2.38+) would make adds nothing: the branch's changes are in already.
    const squashed = (sha: string): boolean => {
        const first = def.refs[0] ?? '';
        const r = run(['merge-tree', '--write-tree', first, sha], c.cwd);
        return r.code === 0 && firstLine(r.out) === git(['rev-parse', first + '^{tree}'], c.cwd);
    };
    const ads = admins(c.common);
    const adOf = (p: string): Admin | undefined => ads.find((a) => key(a.path) === key(p));
    const brs = branches(c.cwd);
    const wts = worktrees(c.cwd);
    const here = (c.top === null ? [process.cwd()] : [c.top, process.cwd()]).map(key);
    const items: Item[] = [];
    for (const w of wts) {
        if (w.main || w.bare) {
            continue;
        }
        const a = adOf(w.path);
        if (a?.locked?.startsWith(LOCK) === true) {
            w.inTrash = true;
            continue;
        }
        const it: WtItem = { id: 'w:' + (a?.name ?? basename(w.path)), kind: 'worktree', name: a?.name, path: w.path, branch: w.branch, sha: w.sha, ignored: undefined, verdict: 'keep', reason: '' };
        const v = (verdict: Verdict, reason: string): void => {
            it.verdict = verdict;
            it.reason = reason;
        };
        w.item = it;
        items.push(it);
        const k = key(w.path);
        if (here.some((h) => h === k || h.startsWith(k + sep))) {
            v('keep', 'prune runs inside it');
            continue;
        }
        if (a === undefined) {
            v('keep', 'git lists it but has no admin dir for it');
            continue;
        }
        if (a.locked !== null) {
            v('keep', `locked: ${a.locked === '' ? 'no reason given' : a.locked}`);
            continue;
        }
        const held = heldIn(w.path, [...wts.map((x) => x.path), ...ads.map((x) => x.path)]);
        if (held !== undefined) {
            v('keep', `holds another worktree: ${held}`);
            continue;
        }
        const sha = w.sha;
        if (!existsSync(w.path)) {
            // The trash ref keeps the commit only until `empty`; one found nowhere else is the person's call.
            if (has(sha) && !merged(sha) && git(['for-each-ref', '--count=1', '--contains', sha, 'refs/heads', 'refs/remotes', 'refs/tags'], c.cwd) === '') {
                v('ask', `folder gone, commit ${sha.slice(0, 8)} exists nowhere else; in the trash a trash ref keeps it until empty`);
            } else {
                v('trash', "directory is gone; only git's record of it is left");
            }
            continue;
        }
        const dirt = changes(w.path);
        if (dirt !== null) {
            v('keep', dirt);
            continue;
        }
        if (!has(sha)) {
            v('keep', 'no commit checked out');
            continue;
        }
        if (!merged(sha)) {
            const b = has(w.branch) ? brs.find((x) => x.name === w.branch) : undefined;
            if (b?.gone === true) {
                v('ask', `branch ${w.branch} lost its upstream, ${ahead(sha)}`);
            } else {
                v('keep', `${onBranch(w.branch)} has ${ahead(sha)}`);
            }
            continue;
        }
        const ign = ignoredFiles(w.path);
        if (ign.length > 0) {
            it.ignored = ign.slice(0, 20);
            v('ask', `holds ${plural(ign.length, 'git-ignored file')} no status shows (${ign.slice(0, 3).join(', ')}${ign.length > 3 ? ', ...' : ''}); trash moves them (restore brings them back), empty deletes them for good`);
            continue;
        }
        if (Date.now() - touched(w.path) < DAY) {
            v('ask', 'files changed in the last 24 h: a chat may still use it');
            continue;
        }
        if (Date.now() - chatTouched(w.path) < 2 * HOUR) {
            v('ask', 'a Claude chat in it was active in the last 2 h: a chat may still use it');
            continue;
        }
        v('trash', `clean, ${onBranch(w.branch)} is in ${def.label}`);
    }
    const current = run(['symbolic-ref', '-q', '--short', 'HEAD'], c.cwd).out;
    for (const b of brs) {
        if (def.names.includes(b.name) || b.name === current) {
            continue;
        }
        const it: BrItem = { id: 'b:' + b.name, kind: 'branch', name: b.name, sha: b.sha, verdict: 'keep', reason: '' };
        const v = (verdict: Verdict, reason: string): void => {
            it.verdict = verdict;
            it.reason = reason;
        };
        items.push(it);
        const holder = wts.find((w) => w.branch === b.name && !w.inTrash && (strict || w.item?.verdict !== 'trash'));
        if (holder !== undefined) {
            v('keep', `checked out in ${holder.main ? 'the main checkout' : holder.item?.id ?? holder.path}`);
            continue;
        }
        const withWt = wts.find((w) => w.branch === b.name && w.item?.verdict === 'trash');
        if (merged(b.sha)) {
            // A branch just made from the default has no commits of its own yet and looks merged.
            // The reflog entry's own time (`<name>@{<unix>}`), not the commit's: a new branch points at an old commit.
            const moved = 1000 * Number(/@\{(\d+)\}/u.exec(run(['log', '-g', '-1', '--date=unix', '--format=%gd', 'refs/heads/' + b.name], c.cwd).out)?.[1] ?? 0);
            if (withWt === undefined && Date.now() - moved < DAY) {
                v('ask', `in ${def.label}, but made or moved in the last 24 h: maybe new work`);
            } else {
                v('trash', `merged into ${def.label}${withWt === undefined ? '' : `; goes with ${withWt.item?.id ?? ''}`}`);
            }
            continue;
        }
        if (b.gone) {
            v('ask', `upstream gone, ${ahead(b.sha)}${squashed(b.sha) ? '; its changes are already there (squash-merged)' : ''}`);
            continue;
        }
        const remote = git(['for-each-ref', '--count=1', '--format=%(refname:short)', '--contains', b.sha, 'refs/remotes'], c.cwd);
        v('keep', remote === '' ? `unique work: ${ahead(b.sha)}, on no remote` : `not merged yet; on ${remote}`);
    }
    const order: Record<Verdict, number> = { trash: 0, ask: 1, keep: 2 };
    items.sort((x, y) => order[x.verdict] - order[y.verdict]);
    return { repo: c.top ?? c.common, default: def.label, inTrash: readIdx(c.index).length, items };
}

// ---- the trash index ----------------------------------------------------------------------------------------

// A record's line in index.jsonl, for refusals (a side table, so the record itself stays what is written back).
const lineOf = new WeakMap<Raw, number>();
function readIdx(f: string): Raw[] {
    if (!existsSync(f)) {
        return [];
    }
    const out: Raw[] = [];
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (l.trim() === '') {
            return;
        }
        let r: unknown = null;
        try {
            r = JSON.parse(l);
        } catch {
            // refused below, with the line number
        }
        if (!isRec(r)) {
            throw new Refusal(`${f} line ${i + 1} is not a JSON object; fix it by hand, nothing was changed`);
        }
        lineOf.set(r, i + 1);
        out.push(r);
    });
    return out;
}

type Kind = 'branch' | 'worktree' | 'worktree-meta';
const isKind = (k: unknown): k is Kind => k === 'branch' || k === 'worktree' || k === 'worktree-meta';
interface BranchEntry { kind: 'branch'; id: string; name: string; sha: string; ref: string }
interface TreeEntry { kind: 'worktree' | 'worktree-meta'; id: string; name: string; sha: string | null; ref: string | null; from: string; to: string; branch: string | null; bin: boolean; links: LinkRec[]; binFrom: string | null }
type Entry = BranchEntry | TreeEntry;
const SHA_RE = /^[0-9a-f]{40,64}$/u;

// index.jsonl is a file anyone can edit: restore and empty act only on a record whose every ref and path is this
// trash's own. A line with ref refs/heads/main would otherwise delete main.
function checked(c: Ctx, r: Raw): Entry {
    const bad: (why: string) => never = (why) => {
        throw new Refusal(`${c.index} line ${String(lineOf.get(r))}: ${why}; refused, nothing done for this entry`);
    };
    const id = r['id'];
    if (typeof id !== 'string' || !/^\d{8}-\d{6}-\d+$/u.test(id)) {
        return bad(`id ${JSON.stringify(id)} is not a trash id`);
    }
    const kind = r['kind'];
    if (!isKind(kind)) {
        return bad(`kind ${JSON.stringify(kind)} is unknown`);
    }
    const rawSha = r['sha'];
    if (rawSha !== null && rawSha !== undefined && !(typeof rawSha === 'string' && SHA_RE.test(rawSha))) {
        return bad(`sha ${JSON.stringify(rawSha)} is not a commit id`);
    }
    const sha = typeof rawSha === 'string' ? rawSha : null;
    const name = r['name'];
    if (typeof name !== 'string' || name === '') {
        return bad('no name');
    }
    const want = `refs/makarasty-trash/${id}/${kind === 'branch' ? name : 'worktree'}`;
    const ref = r['ref'];
    if ((kind === 'branch' || (ref !== null && ref !== undefined)) && ref !== want) {
        return bad(`ref ${JSON.stringify(ref)} is not ${want}`);
    }
    if (kind === 'branch') {
        if (sha === null) {
            return bad('no sha');
        }
        if (failed(run(['check-ref-format', 'refs/heads/' + name], c.cwd))) {
            return bad(`branch name ${JSON.stringify(name)} is not valid`);
        }
        return { kind, id, name, sha, ref: want };
    }
    if (/[\\/]/u.test(name) || /^\.\.?$/u.test(name)) {
        return bad(`worktree name ${JSON.stringify(name)} is not a folder name`);
    }
    const own = join(c.trash, id);
    const to = r['to'];
    const inBin = kind === 'worktree' && r['bin'] === true;
    if (typeof to !== 'string' || (inBin ? to !== '' : !inside(to, own))) {
        return bad(`${String(to)} is outside ${own}`);
    }
    // a link is re-made inside the restored tree only, pointing where it pointed before
    const links: LinkRec[] = [];
    const rawLinks = r['links'];
    const linkList: unknown[] = Array.isArray(rawLinks) ? rawLinks : [];
    for (const l of linkList) {
        if (!isRec(l) || typeof l['path'] !== 'string' || typeof l['target'] !== 'string' || l['path'] === '' || isAbsolute(l['path']) || l['path'].split(/[\\/]/u).includes('..')) {
            return bad(`link ${JSON.stringify(l)} is not a path inside the tree`);
        }
        links.push({ path: l['path'], target: l['target'] });
    }
    const from = r['from'];
    if (typeof from !== 'string' || !isAbsolute(from) || key(from) === key(c.common) || inside(from, c.common)) {
        return bad(`${String(from)} is not a folder outside the git dir`);
    }
    const branch = r['branch'];
    if (branch !== null && branch !== undefined && (typeof branch !== 'string' || failed(run(['check-ref-format', 'refs/heads/' + branch], c.cwd)))) {
        return bad(`branch name ${JSON.stringify(branch)} is not valid`);
    }
    // only a short name of this tree at its drive's root: restore renames it back to from
    const binFrom = r['binFrom'];
    if (binFrom !== null && binFrom !== undefined && (!inBin || typeof binFrom !== 'string' || key(dirname(binFrom)) !== key(shortDir(from)) || !basename(binFrom).startsWith(basename(from)))) {
        return bad(`binFrom ${JSON.stringify(binFrom)} is not a short name of ${from}`);
    }
    return { kind, id, name, sha, ref: typeof ref === 'string' ? ref : null, from, to, branch: typeof branch === 'string' ? branch : null, bin: inBin, links, binFrom: typeof binFrom === 'string' ? binFrom : null };
}
// per-pid: two runs never share the tmp file
function writeIdx(f: string, recs: Raw[]): void {
    const t = `${f}.${process.pid}.tmp`;
    writeFileSync(t, recs.map((r) => JSON.stringify(r) + '\n').join(''));
    renameSync(t, f);
}
export const globalIndex = (): string => {
    const base = process.platform === 'win32' ? process.env['LOCALAPPDATA'] : process.env['XDG_DATA_HOME'];
    const fallback = process.platform === 'win32' ? join(homedir(), 'AppData', 'Local') : join(homedir(), '.local', 'share');
    return join(has(base) ? base : fallback, 'makarasty', 'trash-index.jsonl');
};

interface NewRec { id: string; kind: Kind; name: string; sha: string | null; from: string; to: string; ref: string | null; branch?: string | undefined; meta?: { gitdir: string | null; HEAD: string | null } | undefined; ignored?: string[] | undefined; bin?: boolean | undefined; links?: LinkRec[] | undefined; warn?: string | undefined; binFrom?: string | undefined }
type Stored = NewRec & { at: string };
function record(c: Ctx, r: NewRec): Stored {
    const rec: Stored = { id: r.id, at: new Date().toISOString(), kind: r.kind, name: r.name, sha: r.sha, from: r.from, to: r.to, ref: r.ref, branch: r.branch, meta: r.meta, ignored: r.ignored, bin: r.bin, links: r.links, warn: r.warn, binFrom: r.binFrom };
    appendFileSync(c.index, JSON.stringify(rec) + '\n');
    const g = globalIndex();
    mkdirSync(dirname(g), { recursive: true });
    appendFileSync(g, JSON.stringify({ repo: c.common, id: rec.id, at: rec.at }) + '\n');
    return rec;
}

function newId(c: Ctx): string {
    const d = new Date();
    const p = (n: number): string => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    const taken = new Set(readIdx(c.index).map((r) => r['id']));
    let k = 1;
    while (taken.has(`${stamp}-${k}`) || existsSync(join(c.trash, `${stamp}-${k}`))) {
        k++;
    }
    return `${stamp}-${k}`;
}

// Takes the lock file p, judged dead while its text was `raw`. The file is renamed to a name of ours and read: if it is not
// what was judged, another run created its own lock in between, so it goes back (a link never overwrites) and nothing is stolen.
// For that moment the owner's lock is missing and a third run in that instant could take it; acceptable for commands a person starts.
function stealLock(p: string, raw: string): boolean {
    const mine = `${p}.${process.pid}.${Date.now()}.stale`;
    try {
        renameSync(p, mine);
    } catch (e) {
        // gone already: free to take
        if (codeOf(e) === 'ENOENT') {
            return true;
        }
        throw e;
    }
    const same = text(mine) === raw;
    if (!same) {
        try {
            linkSync(mine, p);
        } catch {
            // a third run took it meanwhile: leave that one
        }
    }
    rmSync(mine, { force: true });
    return same;
}
const pidAlive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return codeOf(e) === 'EPERM';
    }
};
// Two chats pruning one repo at once would each rewrite index.jsonl; the second one waits for a retry instead.
// A lock is stolen only when its pid is dead (or it is older than any real run, a reused pid): a slow run is not "stale".
function withLock<T>(c: Ctx, fn: () => T): T {
    mkdirSync(c.trash, { recursive: true });
    const p = join(c.trash, '.lock');
    for (let i = 0; ; i++) {
        try {
            writeFileSync(p, String(process.pid), { flag: 'wx' });
            break;
        } catch (e) {
            if (codeOf(e) !== 'EEXIST') {
                throw e;
            }
        }
        const raw = text(p) ?? '';
        const pid = Number(raw) || 0;
        const age = Date.now() - (lstatSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0);
        if (i > 1 || (pid > 0 ? pidAlive(pid) && age < 6 * HOUR : age < 60e3)) {
            throw new Refusal(`another prune is working on this repo (${p}${pid > 0 ? `, pid ${pid}` : ''}); try again in a minute, or delete that file if none runs`);
        }
        if (!stealLock(p, raw)) {
            throw new Refusal(`another prune is working on this repo (${p}); try again in a minute`);
        }
    }
    try {
        return fn();
    } finally {
        if (text(p) === String(process.pid)) {
            rmSync(p, { force: true });
        }
    }
}
// mkdirSync('C:\', { recursive: true }) throws EPERM on Windows: a worktree at a drive root (C:\wt4) has an existing parent
const parentOf = (p: string): void => {
    if (!existsSync(dirname(p))) {
        mkdirSync(dirname(p), { recursive: true });
    }
};
const rmEmpty = (d: string): void => {
    try {
        rmdirSync(d);
    } catch {
        // not empty, or gone: left as it is
    }
};

// ---- trash ------------------------------------------------------------------------------------------------

function trashBranch(c: Ctx, it: BrItem): Stored {
    const id = newId(c);
    const ref = `refs/makarasty-trash/${id}/${it.name}`;
    // '' = create only
    git(['update-ref', ref, it.sha, ''], c.cwd);
    if (git(['rev-parse', ref], c.cwd) !== it.sha) {
        throw new Error(`trash ref ${ref} did not land; branch left as is`);
    }
    // The old-value form: a branch that moved since the scan is not deleted.
    const d = run(['update-ref', '-d', 'refs/heads/' + it.name, it.sha], c.cwd);
    if (failed(d)) {
        run(['update-ref', '-d', ref, it.sha], c.cwd);
        throw new Error(`branch moved since the scan; left as is (${firstLine(d.err)})`);
    }
    return record(c, { id, kind: 'branch', name: it.name, sha: it.sha, from: 'refs/heads/' + it.name, to: ref, ref });
}

function trashWorktree(c: Ctx, it: WtItem): Stored {
    if (it.name === undefined) {
        throw new Error('git has no admin dir for it; left in place');
    }
    const name = it.name;
    const id = newId(c);
    const admin = join(c.common, 'worktrees', name);
    const sha = it.sha !== undefined && SHA_RE.test(it.sha) && !/^0+$/u.test(it.sha) ? it.sha : null;
    const ref = sha === null ? null : `refs/makarasty-trash/${id}/worktree`;
    mkdirSync(join(c.trash, id), { recursive: true });
    if (!existsSync(it.path)) {
        const to = join(c.trash, id, 'admin');
        const meta = { gitdir: text(join(admin, 'gitdir')), HEAD: text(join(admin, 'HEAD')) };
        if (ref !== null && sha !== null) {
            git(['update-ref', ref, sha, ''], c.cwd);
        }
        try {
            renameSync(admin, to);
        } catch (e) {
            if (ref !== null && sha !== null) {
                run(['update-ref', '-d', ref, sha], c.cwd);
            }
            rmEmpty(join(c.trash, id));
            throw new Error(`could not move git's admin dir (${String(codeOf(e))}); left in place`, { cause: e });
        }
        return record(c, { id, kind: 'worktree-meta', name, sha, from: it.path, to, ref, branch: it.branch, meta });
    }
    // The scan was a moment ago; a chat may have written, added a worktree inside or opened a shell there since.
    const dirt = changes(it.path);
    const held = heldIn(it.path, worktreePaths(c));
    const pid = dirt === null && held === undefined ? cwdHolder(it.path) : null;
    if (dirt !== null || held !== undefined || pid !== null) {
        rmEmpty(join(c.trash, id));
        const why = dirt === null ? (held === undefined ? `a process (pid ${String(pid)}) has its working directory in it` : `holds another worktree: ${held}`) : `has changes now (${dirt})`;
        throw new Error(`${why}; left in place`);
    }
    if (ref !== null && sha !== null) {
        git(['update-ref', ref, sha, ''], c.cwd);
    }
    git(['worktree', 'lock', '--reason', `${LOCK} ${id}`, it.path], c.cwd);
    const binned = toBin(admin, it.path);
    if (!('why' in binned)) {
        rmEmpty(join(c.trash, id));
        return record(c, { id, kind: 'worktree', name, sha, from: it.path, to: '', ref, branch: it.branch, ignored: it.ignored, bin: true, links: binned.links, warn: binned.warn, binFrom: binned.binFrom });
    }
    const to = join(c.trash, id, basename(it.path));
    try {
        renameSync(it.path, to);
    } catch (e) {
        // Never copy and delete instead: a copy crosses volumes slowly and a half-done delete loses files.
        run(['worktree', 'unlock', it.path], c.cwd);
        if (ref !== null && sha !== null) {
            run(['update-ref', '-d', ref, sha], c.cwd);
        }
        rmEmpty(join(c.trash, id));
        const code = codeOf(e) ?? '';
        const why = code === 'EXDEV' ? 'it is on another volume than the repo' : /^(EBUSY|EPERM|EACCES)$/u.test(code) ? 'a process holds a file or the folder open' : messageOf(e);
        throw new Error(`could not move it (${String(codeOf(e))}: ${why}); left in place, nothing deleted`, { cause: e });
    }
    try {
        // toBin may have left the admin dir inside the tree (it says so in its reason); it goes to the store either way
        renameSync(existsSync(admin) ? admin : join(to, ADMIN_IN), adminStore(c, id, it.path));
    } catch {
        // stays locked in <common>/worktrees, the older shape restore and empty still handle; git keeps listing it
    }
    // links: the junctions toBin could not re-make are lost from the tree, so the record carries them for restore (2026-12-01 review)
    return record(c, { id, kind: 'worktree', name, sha, from: it.path, to, ref, branch: it.branch, ignored: it.ignored, links: binned.links, warn: `not in the Recycle Bin: ${binned.why}` });
}

type TrashGate = (ids: string[]) => boolean;
interface Failure { id: string; why: string }
interface Trashed { done: Stored[]; failed: Failure[] }
// gate(ids) runs inside the lock on exactly the ids to act on (the person's grant, see confirm.mts); false acts on nothing and returns null.
export function cmdTrash(repo: string, ids: string[], safe: boolean, gate: TrashGate, bases?: string[]): Trashed | null;
export function cmdTrash(repo: string, ids: string[], safe: boolean, gate?: null, bases?: string[]): Trashed;
export function cmdTrash(repo: string, ids: string[], safe: boolean, gate?: TrashGate | null, bases: string[] = []): Trashed | null {
    const c = context(repo);
    return withLock(c, () => {
        if (gate !== undefined && gate !== null && !gate(safe ? cmdScan(repo, false, bases).items.filter((i) => i.verdict === 'trash').map((i) => i.id) : ids)) {
            return null;
        }
        const done: Stored[] = [];
        const fails: Failure[] = [];
        const seen = new Set<string>();
        const act = <T extends Item>(items: T[], fn: (c: Ctx, it: T) => Stored): void => {
            for (const it of items) {
                seen.add(it.id);
                if (!(safe ? it.verdict === 'trash' : ids.includes(it.id))) {
                    continue;
                }
                if (it.verdict === 'keep') {
                    fails.push({ id: it.id, why: `kept: ${it.reason}` });
                    continue;
                }
                try {
                    done.push(fn(c, it));
                } catch (e) {
                    fails.push({ id: it.id, why: messageOf(e) });
                }
            }
        };
        act(cmdScan(repo, false, bases).items.filter(isWt), trashWorktree);
        // worktrees first, so their branches are free now
        act(cmdScan(repo, true, bases).items.filter(isBr), trashBranch);
        for (const id of ids) {
            if (!seen.has(id)) {
                fails.push({ id, why: 'no such candidate in scan (ids look like b:<branch> or w:<worktree>)' });
            }
        }
        return { done, failed: fails };
    });
}

// ---- list, restore, empty -----------------------------------------------------------------------------------

export function cmdList(repo: string, all: boolean): Raw[] {
    const repos = all ? [...new Set(readIdx(globalIndex()).map((p) => p['repo']).filter((r): r is string => typeof r === 'string'))] : [context(repo).common];
    return repos.flatMap((r) => readIdx(join(r, 'makarasty-trash', 'index.jsonl')).map((x): Raw => ({ repo: r, ...x })));
}

function restoreBranch(c: Ctx, r: BranchEntry, as?: string): string {
    const name = has(as) ? as : r.name;
    if (run(['rev-parse', '-q', '--verify', 'refs/heads/' + name], c.cwd).code === 0) {
        throw new Refusal(`a branch ${name} exists now; nothing restored. Restore it under another name: restore ${r.id} --as <new name>`);
    }
    if (failed(run(['cat-file', '-e', r.sha + '^{commit}'], c.cwd))) {
        throw new Refusal(`commit ${r.sha} is gone from the repo; nothing to restore`);
    }
    git(['update-ref', 'refs/heads/' + name, r.sha, ''], c.cwd);
    run(['update-ref', '-d', r.ref, r.sha], c.cwd);
    return name;
}

function restoreWorktree(c: Ctx, r: TreeEntry, recs: Raw[], notes: string[]): string[] {
    const sha = r.sha;
    if (sha === null) {
        throw new Refusal(`${c.index}: the record of ${r.id} has no commit; refused, nothing done for this entry`);
    }
    const brRaw = r.branch === null ? undefined : recs.find((x) => x['kind'] === 'branch' && x['name'] === r.branch);
    // before anything moves
    const brChecked = brRaw === undefined ? undefined : checked(c, brRaw);
    const br = brChecked?.kind === 'branch' ? brChecked : undefined;
    if (r.bin) {
        // the person may have used the bin's own Restore already: then the tree is back, git's admin dir in it
        if (!existsSync(r.from)) {
            const at = r.binFrom ?? r.from;
            if (!existsSync(join(at, ADMIN_IN))) {
                const why = bin.undelete(at);
                if (why !== null) {
                    throw new Refusal(`${at} is in the Recycle Bin and did not come back (${why}); restore it there (Restore puts it back in ${dirname(at)}), then run restore ${r.id} again`);
                }
            }
            if (at !== r.from) {
                parentOf(r.from);
                renameSync(at, r.from);
            }
        } else if (!existsSync(join(r.from, ADMIN_IN))) {
            throw new Refusal(`${r.from} exists now and is not the tree that went to the Recycle Bin; move it away first, nothing restored`);
        }
    } else {
        if (existsSync(r.from)) {
            throw new Refusal(`${r.from} exists now; move it away first, nothing restored`);
        }
        if (!existsSync(r.to)) {
            throw new Refusal(`the trashed folder ${r.to} is gone; nothing to restore`);
        }
        parentOf(r.from);
        renameSync(r.to, r.from);
        rmEmpty(dirname(r.to));
    }
    relink(r.from, r.links);
    const gone = [r.id];
    let head: string = sha;
    let detach = false;
    if (r.branch !== null) {
        const branch = r.branch;
        const live = worktrees(c.cwd).some((w) => w.branch === branch && key(w.path) !== key(r.from));
        if (failed(run(['rev-parse', '-q', '--verify', 'refs/heads/' + branch], c.cwd))) {
            if (br === undefined) {
                git(['update-ref', 'refs/heads/' + branch, sha, ''], c.cwd);
            } else {
                restoreBranch(c, br);
                gone.push(br.id);
                notes.push(`branch ${branch} came back with it (${br.id})`);
            }
        } else if (git(['rev-parse', 'refs/heads/' + branch], c.cwd) !== sha) {
            notes.push(`branch ${branch} moved while trashed; the tree shows that as changes`);
        }
        if (live) {
            notes.push(`branch ${branch} is checked out elsewhere now; the worktree is detached at ${sha.slice(0, 9)}`);
            detach = true;
        } else {
            head = 'ref: refs/heads/' + branch;
        }
    }
    const admin = join(c.common, 'worktrees', r.name);
    const kept = r.bin ? join(r.from, ADMIN_IN) : adminStore(c, r.id, r.from);
    if (existsSync(kept)) {
        if (existsSync(admin)) {
            notes.push(`git has a worktree named ${r.name} again; the old record stays in ${kept}`);
        } else {
            renameSync(kept, admin);
            if (!r.bin) {
                rmEmpty(dirname(kept));
            }
        }
    }
    const gd = text(join(admin, 'gitdir'));
    if (has(gd) && key(dirname(isAbsolute(gd) ? gd : resolve(admin, gd))) === key(r.from)) {
        git(['worktree', 'repair', r.from], c.cwd);
        run(['worktree', 'unlock', r.from], c.cwd);
        // The admin HEAD still says `ref: refs/heads/<branch>`: both trees would stand on it. Detach for real, files untouched.
        if (detach) {
            git(['update-ref', '--no-deref', 'HEAD', sha], r.from);
        }
    } else {
        // git's metadata was pruned meanwhile (someone unlocked and pruned). `git worktree add` refuses an existing
        // folder, so this writes what `git worktree add --no-checkout` would: <common>/worktrees/<name>/ with gitdir
        // (the tree's .git file), commondir (../..) and HEAD, the tree's .git file pointing back, then a mixed
        // `git reset` builds the index from HEAD and leaves every file in the tree as it is.
        let name = r.name;
        let n = 1;
        while (existsSync(join(c.common, 'worktrees', name))) {
            name = `${r.name}-${n++}`;
        }
        const dir = join(c.common, 'worktrees', name);
        const fwd = (p: string): string => p.replace(/\\/gu, '/');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'gitdir'), fwd(join(r.from, '.git')) + '\n');
        writeFileSync(join(dir, 'commondir'), '../..\n');
        writeFileSync(join(dir, 'HEAD'), head + '\n');
        // Git for Windows hides .git, and Windows refuses to overwrite a hidden file
        rmSync(join(r.from, '.git'), { force: true });
        writeFileSync(join(r.from, '.git'), `gitdir: ${fwd(dir)}\n`);
        git(['reset', '-q'], r.from);
        notes.push(`git had forgotten this worktree; re-attached as ${name}`);
    }
    if (r.ref !== null) {
        run(['update-ref', '-d', r.ref, sha], c.cwd);
    }
    // fails loudly when the tree is not a working worktree again
    git(['status', '--porcelain'], r.from);
    return gone;
}

function restoreMeta(c: Ctx, r: TreeEntry): void {
    const admin = join(c.common, 'worktrees', r.name);
    if (existsSync(admin)) {
        throw new Refusal(`git has a worktree named ${r.name} again; nothing restored`);
    }
    mkdirSync(dirname(admin), { recursive: true });
    renameSync(r.to, admin);
    rmEmpty(dirname(r.to));
    if (r.ref !== null && r.sha !== null) {
        run(['update-ref', '-d', r.ref, r.sha], c.cwd);
    }
}

export function cmdRestore(repo: string, id: string, as?: string): { restored: string[]; notes: string[] } {
    const c = context(repo);
    return withLock(c, () => {
        const recs = readIdx(c.index);
        const raw = recs.find((x) => x['id'] === id);
        const notes: string[] = [];
        if (raw === undefined) {
            throw new Refusal(`no trash entry ${id} in ${c.index} (see: list)`);
        }
        const r = checked(c, raw);
        let gone = [id];
        if (r.kind === 'branch') {
            notes.push(`branch ${restoreBranch(c, r, as)} at ${r.sha.slice(0, 9)}`);
        } else if (r.kind === 'worktree') {
            gone = restoreWorktree(c, r, recs, notes);
            notes.unshift(`worktree ${r.from}`);
        } else {
            restoreMeta(c, r);
            notes.push(`git's record of the worktree ${r.from} (its folder was already gone)`);
        }
        writeIdx(c.index, readIdx(c.index).filter((x) => !gone.includes(String(x['id']))));
        return { restored: gone, notes };
    });
}

// Entries trashed into <git dir>/makarasty-trash go to the Recycle Bin from their old place, so the bin's Restore puts
// them back there; what the bin will not take goes back where it was.
export function cmdToBin(repo: string, ids: string[]): { moved: string[]; failed: Failure[] } {
    const c = context(repo);
    return withLock(c, () => {
        const moved: string[] = [];
        const fails: Failure[] = [];
        const recs = readIdx(c.index);
        for (const raw of recs) {
            if (raw['kind'] !== 'worktree' || raw['bin'] === true || (ids.length > 0 && !ids.includes(String(raw['id'])))) {
                continue;
            }
            const id = String(raw['id']);
            try {
                const r = checked(c, raw);
                if (r.kind !== 'worktree') {
                    throw new Error('not a worktree record');
                }
                if (existsSync(r.from) || !existsSync(r.to)) {
                    throw new Error(existsSync(r.from) ? `${r.from} is taken now` : `${r.to} is gone`);
                }
                const old = join(c.common, 'worktrees', r.name);
                const admin = existsSync(adminStore(c, id, r.from)) ? adminStore(c, id, r.from) : text(join(old, 'locked')) === `${LOCK} ${id}` ? old : join(c.trash, id, 'none');
                parentOf(r.from);
                renameSync(r.to, r.from);
                const b = toBin(admin, r.from);
                if ('why' in b) {
                    try {
                        renameSync(r.from, r.to);
                    } catch (e) {
                        throw new Error(`${b.why}; and it could not go back to ${r.to}, it is at ${r.from} (${String(codeOf(e))})`, { cause: e });
                    }
                    // what toBin left behind: the admin dir inside the tree goes to its store, and the junctions it could not re-make are recorded
                    try {
                        renameSync(join(r.to, ADMIN_IN), adminStore(c, id, r.from));
                    } catch {
                        // none inside: toBin put it back
                    }
                    raw['links'] = [...r.links, ...b.links.filter((l) => !r.links.some((x) => x.path === l.path))];
                    throw new Error(b.why);
                }
                rmEmpty(join(c.trash, id));
                raw['bin'] = true;
                raw['to'] = '';
                raw['links'] = [...r.links, ...b.links];
                raw['warn'] = b.warn;
                raw['binFrom'] = b.binFrom;
                moved.push(id);
            } catch (e) {
                fails.push({ id, why: messageOf(e) });
            }
        }
        writeIdx(c.index, recs);
        return { moved, failed: fails };
    });
}

function emptyOne(c: Ctx, raw: Raw, notes: string[]): void {
    // index.jsonl is a file anyone can edit: delete nothing outside this repo's trash folder.
    const rawTo = raw['to'];
    if (raw['kind'] !== 'branch' && typeof rawTo === 'string' && rawTo !== '' && !inside(rawTo, c.trash)) {
        throw new Error(`${rawTo} is outside ${c.trash}; nothing deleted`);
    }
    // and no ref but this entry's own trash ref
    const r = checked(c, raw);
    if (r.kind === 'worktree' && r.bin) {
        notes.push(`${r.id}: ${r.from} stays in your Recycle Bin; empty it there`);
    }
    if (r.kind !== 'branch' && r.to !== '' && existsSync(r.to)) {
        unlinkLinks(r.to);
        const left = findLinks(r.to);
        if (left.length > 0) {
            throw new Error(`${plural(left.length, 'link')} could not be unlinked (first: ${left[0] ?? ''}); nothing deleted`);
        }
        rmSync(r.to, { recursive: true, force: true, maxRetries: 3 });
    }
    if (r.kind === 'worktree') {
        const admin = join(c.common, 'worktrees', r.name);
        const gd = text(join(admin, 'gitdir'));
        // Only git's record of this very worktree: same path, and that path still empty.
        if (has(gd) && !existsSync(r.from) && key(dirname(isAbsolute(gd) ? gd : resolve(admin, gd))) === key(r.from)) {
            unlinkLinks(admin);
            rmSync(admin, { recursive: true, force: true });
        } else if (has(gd)) {
            notes.push(`${r.id}: git's record ${admin} no longer matches ${r.from}; left`);
        }
        rmSync(adminStore(c, r.id, r.from), { recursive: true, force: true });
    }
    rmEmpty(join(c.trash, r.id));
    if (r.ref !== null && r.sha !== null) {
        run(['update-ref', '-d', r.ref, r.sha], c.cwd);
    }
    // update-ref -d leaves branch.<name>.* (upstream) in the config for a restore; drop it once nothing can come back.
    if (r.kind === 'branch' && failed(run(['rev-parse', '-q', '--verify', 'refs/heads/' + r.name], c.cwd))) {
        run(['config', '--remove-section', 'branch.' + r.name], c.cwd);
    }
}

// The entries `empty` takes: named ids whatever their age unless --older is given too; --older alone takes entries past that age.
function emptyPicks(c: Ctx, ids: string[], olderMs: number | undefined): Raw[] {
    const cut = olderMs === undefined ? Infinity : Date.now() - olderMs;
    return readIdx(c.index).filter((r) => (ids.length === 0 || ids.includes(String(r['id']))) && Date.parse(String(r['at'])) <= cut);
}

interface Emptied { gone: string[]; failed: Failure[]; notes: string[] }
export function cmdEmpty(repo: string, ids: string[], olderMs: number | undefined, all: boolean, gate: TrashGate): Emptied | null;
export function cmdEmpty(repo: string, ids: string[], olderMs?: number, all?: boolean, gate?: null): Emptied;
export function cmdEmpty(repo: string, ids: string[], olderMs?: number, all = false, gate?: TrashGate | null): Emptied | null {
    // Nothing is ever emptied on its own: the trash keeps everything until the person names what goes.
    if (ids.length === 0 && olderMs === undefined && !all) {
        throw new Refusal('empty needs a choice: trash ids, --older <age> (like 30d), or --all; see list');
    }
    const c = context(repo);
    if (!existsSync(c.index)) {
        return { gone: [], failed: [], notes: [] };
    }
    return withLock(c, () => {
        const gone: string[] = [];
        const fails: Failure[] = [];
        const notes: string[] = [];
        // Named ids go whatever their age unless --older is given too; --older alone takes entries past that age; --all takes everything.
        const pick = emptyPicks(c, ids, olderMs);
        // the grant is checked on exactly this pick, under the lock
        if (gate !== undefined && gate !== null && !gate(pick.map((r) => String(r['id'])))) {
            return null;
        }
        for (const r of pick) {
            try {
                emptyOne(c, r, notes);
                gone.push(String(r['id']));
            } catch (e) {
                fails.push({ id: String(r['id']), why: messageOf(e) });
            }
        }
        for (const id of ids) {
            if (!pick.some((r) => r['id'] === id)) {
                fails.push({ id, why: 'no such trash entry, or younger than --older' });
            }
        }
        writeIdx(c.index, readIdx(c.index).filter((r) => !gone.includes(String(r['id']))));
        return { gone, failed: fails, notes };
    });
}

// ---- selftest -------------------------------------------------------------------------------------------------

// The one element a test expects to be there.
function must<T>(v: T | undefined, what: string): T {
    if (v === undefined) {
        throw new Error(`selftest: ${what} is missing`);
    }
    return v;
}
const strField = (r: Raw | undefined, k: string): string => {
    const v = must(r, `record for ${k}`)[k];
    if (typeof v !== 'string') {
        throw new Error(`selftest: ${k} is not a string`);
    }
    return v;
};

function selftest(): void {
    const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'prune-selftest-')));
    const old = Math.floor((Date.now() - 3 * DAY) / 1000);
    const oldDate = `@${old} +0000`;
    // A private git config (no hooks, signing or aliases of this machine), dates three days back, and every
    // index this script writes inside tmp.
    Object.assign(process.env, {
        GIT_CONFIG_GLOBAL: join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
        GIT_AUTHOR_DATE: oldDate, GIT_COMMITTER_DATE: oldDate,
        CLAUDE_CONFIG_DIR: join(tmp, 'claude'), LOCALAPPDATA: join(tmp, 'local'), XDG_DATA_HOME: join(tmp, 'local'),
    });
    writeFileSync(join(tmp, 'gitconfig'), '[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
    const g = (cwd: string, ...a: string[]): string => git(a, cwd);
    const remote = join(tmp, 'remote.git');
    const repo = join(tmp, 'repo');
    const outside = join(tmp, 'outside');
    const wt = (n: string): string => join(tmp, n);
    const commit = (cwd: string, f: string, msg: string): void => {
        writeFileSync(join(cwd, f), msg + '\n');
        g(cwd, 'add', f);
        g(cwd, 'commit', '-q', '-m', msg);
    };
    const backdate = (d: string): void => {
        for (const f of [...g(d, 'ls-files', '-z').split('\0').filter(Boolean), '.git']) {
            utimesSync(join(d, f), old, old);
        }
    };
    const verdictsOf = (r: string, ...bases: string[]): Record<string, Verdict> => Object.fromEntries(cmdScan(r, false, bases).items.map((i): [string, Verdict] => [i.id, i.verdict]));
    const verdicts = (): Record<string, Verdict> => verdictsOf(repo);
    const rec = (kind: string, name: string): Raw => must(cmdList(repo, false).find((r) => r['kind'] === kind && r['name'] === name), `trash record ${kind} ${name}`);
    const remoteRefs = (): string => g(remote, 'for-each-ref', '--format=%(refname) %(objectname)');
    const itemOf = (s: Scan, id: string): Item => must(s.items.find((i) => i.id === id), `scan item ${id}`);
    const kinds = (t: { done: Stored[] }): string[] => t.done.map((r) => `${r.kind}:${r.name}`).sort();
    // The child holds its cwd until it is gone, and Windows refuses to delete that folder: wait for the exit.
    let child: ChildProcess | null = null;
    const alive = (pid: number): boolean => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    };
    const stop = (): void => {
        if (child === null) {
            return;
        }
        child.kill();
        const pid = child.pid;
        if (pid !== undefined) {
            for (const end = Date.now() + 10e3; alive(pid) && Date.now() < end;) {
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
            }
        }
        child = null;
    };
    const noBin: Bin = { recycle: () => ({ why: 'no Recycle Bin in this test' }), undelete: () => 'no Recycle Bin in this test' };
    bin = noBin;
    try {
        g(tmp, 'init', '-q', '--bare', remote);
        g(tmp, 'init', '-q', repo);
        writeFileSync(join(repo, '.gitignore'), 'node_modules\n');
        g(repo, 'add', '.gitignore');
        commit(repo, 'a.txt', 'first');
        g(repo, 'remote', 'add', 'origin', remote);
        g(repo, 'push', '-q', 'origin', 'main');
        g(repo, 'remote', 'set-head', 'origin', 'main');
        for (const b of ['merged', 'wtclean']) {
            g(repo, 'switch', '-q', '-c', b);
            commit(repo, b + '.txt', b + ' work');
            g(repo, 'switch', '-q', 'main');
            g(repo, 'merge', '-q', '--no-ff', '-m', 'merge ' + b, b);
        }
        g(repo, 'switch', '-q', '-c', 'unmerged');
        commit(repo, 'u.txt', 'unique work');
        g(repo, 'switch', '-q', 'main');
        g(repo, 'switch', '-q', '-c', 'gone');
        commit(repo, 'g.txt', 'abandoned work');
        g(repo, 'push', '-q', '-u', 'origin', 'gone');
        g(repo, 'switch', '-q', '-c', 'squashed', 'main');
        commit(repo, 's.txt', 'squash me');
        g(repo, 'push', '-q', '-u', 'origin', 'squashed');
        g(repo, 'switch', '-q', 'main');
        g(repo, 'merge', '-q', '--squash', 'squashed');
        g(repo, 'commit', '-q', '-m', 'squash of squashed');
        g(repo, 'push', '-q', 'origin', 'main');
        // The remote loses both branches, as after a merged PR; a fetch --prune marks the upstreams [gone].
        g(remote, 'update-ref', '-d', 'refs/heads/gone');
        g(remote, 'update-ref', '-d', 'refs/heads/squashed');
        g(repo, 'fetch', '-q', '--prune', 'origin');
        delete process.env['GIT_COMMITTER_DATE'];
        g(repo, 'branch', 'fresh');
        process.env['GIT_COMMITTER_DATE'] = oldDate;
        g(repo, 'worktree', 'add', '-q', wt('wt-clean'), 'wtclean');
        mkdirSync(outside);
        writeFileSync(join(outside, 'keep.txt'), 'must survive\n');
        symlinkSync(outside, join(wt('wt-clean'), 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
        assert.ok(lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink(), 'the junction exists');
        g(repo, 'worktree', 'add', '-q', '-b', 'dirty', wt('wt-dirty'), 'main');
        writeFileSync(join(wt('wt-dirty'), 'a.txt'), 'changed\n');
        g(repo, 'worktree', 'add', '-q', '--detach', wt('wt-recent'), 'main');
        g(repo, 'worktree', 'add', '-q', '--detach', wt('wt-chat'), 'main');
        g(repo, 'worktree', 'add', '-q', '--detach', wt('wt-gone'), 'main');
        rmSync(wt('wt-gone'), { recursive: true, force: true });
        for (const d of ['wt-clean', 'wt-dirty', 'wt-chat']) {
            backdate(wt(d));
        }
        const chat = join(tmp, 'claude', 'projects', wt('wt-chat').replace(/[^a-zA-Z0-9]/gu, '-'));
        mkdirSync(chat, { recursive: true });
        writeFileSync(join(chat, 'session.jsonl'), `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString() })}\n`);
        // a fresh file whose last event is old says nothing: a copy resets mtimes
        const oldChat = join(tmp, 'claude', 'projects', wt('wt-clean').replace(/[^a-zA-Z0-9]/gu, '-'));
        mkdirSync(oldChat, { recursive: true });
        writeFileSync(join(oldChat, 'session.jsonl'), `${JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - 5 * DAY).toISOString() })}\n`);
        const before = remoteRefs();

        const s = cmdScan(repo);
        assert.deepEqual(verdicts(), {
            'b:merged': 'trash', 'b:wtclean': 'trash', 'w:wt-clean': 'trash', 'w:wt-gone': 'trash',
            'b:gone': 'ask', 'b:squashed': 'ask', 'b:fresh': 'ask', 'w:wt-recent': 'ask', 'w:wt-chat': 'ask',
            'b:unmerged': 'keep', 'b:dirty': 'keep', 'w:wt-dirty': 'keep',
        }, 'scan verdicts');
        assert.match(itemOf(s, 'b:squashed').reason, /squash-merged/u);
        assert.doesNotMatch(itemOf(s, 'b:gone').reason, /squash-merged/u);
        assert.match(itemOf(s, 'w:wt-chat').reason, /chat/u);
        assert.equal(s.default, 'origin/main');

        const t1 = cmdTrash(repo, [], true);
        assert.deepEqual(t1.failed, []);
        assert.deepEqual(kinds(t1), ['branch:merged', 'branch:wtclean', 'worktree-meta:wt-gone', 'worktree:wt-clean']);
        assert.ok(existsSync(join(outside, 'keep.txt')), 'outside file after trash');
        assert.ok(!existsSync(wt('wt-clean')) && existsSync(wt('wt-dirty')), 'clean tree moved, dirty tree stays');
        assert.ok(!g(repo, 'worktree', 'list', '--porcelain').includes(wt('wt-clean').replace(/\\/gu, '/')), 'git no longer lists the trashed tree');
        assert.notEqual(g(wt('wt-dirty'), 'status', '--porcelain'), '', 'dirty tree still dirty');
        g(repo, 'rev-parse', '--verify', 'refs/heads/unmerged');
        assert.deepEqual(cmdScan(repo).items.filter((i) => i.verdict === 'trash'), [], 'nothing left to trash');
        assert.ok(cmdList(repo, true).some((r) => r['repo'] === realpathSync.native(join(repo, '.git'))), 'list --all finds the repo');
        assert.match(cmdTrash(repo, ['b:unmerged'], false).failed[0]?.why ?? '', /^kept: unique work/u, 'a keep item is refused');
        let gated: string[] | undefined;
        assert.equal(cmdTrash(repo, ['b:unmerged'], false, (ids) => {
            gated = ids;
            return false;
        }), null, 'a refusing gate acts on nothing');
        assert.deepEqual(gated, ['b:unmerged']);
        assert.ok(!existsSync(join(repo, '.git', 'makarasty-trash', '.lock')), 'the lock is released after a refusal');
        // a chat whose session file will not read may be anywhere: chatTouched answers now (the worktree is asked about)
        const home0 = process.env['USERPROFILE'];
        const sessions = join(tmp, 'claude', 'sessions');
        process.env['USERPROFILE'] = tmp;
        process.env['HOME'] = tmp;
        mkdirSync(sessions, { recursive: true });
        try {
            assert.equal(chatTouched(join(tmp, 'nowhere')), 0, 'no chats: untouched');
            writeFileSync(join(sessions, `${process.pid}.json`), '{ torn');
            assert.ok(Date.now() - chatTouched(join(tmp, 'nowhere')) < 5000, 'an unknown chat: touched now');
        } finally {
            rmSync(join(sessions, `${process.pid}.json`), { force: true });
            if (home0 === undefined) {
                delete process.env['USERPROFILE'];
            } else {
                process.env['USERPROFILE'] = home0;
            }
        }

        // Branch restore: refused while the name is taken, then under another name.
        g(repo, 'branch', 'merged', 'main');
        assert.throws(() => cmdRestore(repo, strField(rec('branch', 'merged'), 'id')), /--as/u);
        const mergedSha = strField(rec('branch', 'merged'), 'sha');
        cmdRestore(repo, strField(rec('branch', 'merged'), 'id'), 'merged-old');
        assert.equal(g(repo, 'rev-parse', 'refs/heads/merged-old'), mergedSha);
        g(repo, 'update-ref', '-d', 'refs/heads/merged');
        // Worktree restore brings its branch back too.
        const r1 = cmdRestore(repo, strField(rec('worktree', 'wt-clean'), 'id'));
        assert.equal(r1.restored.length, 2, 'worktree and its branch');
        assert.equal(g(wt('wt-clean'), 'status', '--porcelain'), '', 'restored tree is clean');
        assert.equal(g(wt('wt-clean'), 'symbolic-ref', '--short', 'HEAD'), 'wtclean');
        assert.ok(lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink(), 'junction came back as a junction');
        cmdRestore(repo, strField(rec('worktree-meta', 'wt-gone'), 'id'));
        assert.ok(existsSync(join(repo, '.git', 'worktrees', 'wt-gone', 'gitdir')), 'admin dir back');
        assert.deepEqual(cmdList(repo, false), [], 'restore removed every record');

        // Second round, then git loses the trashed worktree's metadata: restore re-attaches it.
        backdate(wt('wt-clean'));
        const t2 = cmdTrash(repo, [], true);
        assert.deepEqual(kinds(t2), ['branch:merged-old', 'branch:wtclean', 'worktree-meta:wt-gone', 'worktree:wt-clean']);
        rmSync(join(repo, '.git', 'makarasty-trash', strField(rec('worktree', 'wt-clean'), 'id'), 'git-admin'), { recursive: true, force: true });
        const r2 = cmdRestore(repo, strField(rec('worktree', 'wt-clean'), 'id'));
        assert.match(r2.notes.join(' '), /re-attached/u);
        assert.equal(g(wt('wt-clean'), 'status', '--porcelain'), '', 're-attached tree is clean');
        assert.equal(g(wt('wt-clean'), 'symbolic-ref', '--short', 'HEAD'), 'wtclean');
        assert.ok(g(repo, 'worktree', 'list', '--porcelain').includes(wt('wt-clean').replace(/\\/gu, '/')), 'git lists it again');

        // The Recycle Bin: the tree goes whole, git's record inside it and its junction unlinked; restore takes it back.
        const binned = new Map<string, string>();
        const testBin: Bin = {
            recycle: (p) => {
                const to = join(tmp, `bin-${binned.size}`);
                renameSync(p, to);
                binned.set(key(p), to);
                return { done: 'recycled' };
            },
            undelete: (p) => {
                const from = binned.get(key(p));
                if (from === undefined) {
                    return 'not in the test bin';
                }
                renameSync(from, p);
                binned.delete(key(p));
                return null;
            },
        };
        parentOf(join(parse(tmp).root, 'x'));
        const listed = (): boolean => g(repo, 'worktree', 'list', '--porcelain').includes(wt('wt-clean').replace(/\\/gu, '/'));
        bin = testBin;
        backdate(wt('wt-clean'));
        const b1 = must(cmdTrash(repo, ['w:wt-clean'], false).done[0], 'a bin record');
        assert.equal(b1.bin, true);
        assert.ok(!existsSync(wt('wt-clean')) && !listed(), 'the tree left its place and git list');
        const inBin = must(binned.get(key(wt('wt-clean'))), 'the tree in the bin');
        assert.ok(existsSync(join(inBin, ADMIN_IN, 'gitdir')), "git's record went with the tree");
        assert.deepEqual(findLinks(inBin), [], 'no link went to the bin');
        assert.ok(existsSync(join(outside, 'keep.txt')), 'the junction target is untouched');
        cmdRestore(repo, b1.id);
        assert.equal(g(wt('wt-clean'), 'status', '--porcelain'), '', 'back from the bin, clean');
        assert.equal(g(wt('wt-clean'), 'symbolic-ref', '--short', 'HEAD'), 'wtclean');
        assert.ok(lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink() && listed(), 'junction re-made, git lists it');
        // a bin that refuses: the makarasty trash as before, the reason kept; tobin later takes it from its old place
        bin = noBin;
        backdate(wt('wt-clean'));
        const b2 = must(cmdTrash(repo, ['w:wt-clean'], false).done[0], 'a fallback record');
        assert.ok(b2.bin !== true && existsSync(b2.to) && (b2.warn ?? '').includes('no Recycle Bin'), 'fallback to the trash folder');
        assert.ok(lstatSync(join(b2.to, 'node_modules')).isSymbolicLink(), 'the junction went along');
        bin = testBin;
        assert.deepEqual(cmdToBin(repo, []).moved, [b2.id]);
        assert.ok(!existsSync(join(repo, '.git', 'makarasty-trash', b2.id)) && binned.has(key(wt('wt-clean'))), 'tobin: from the trash folder to the bin');
        cmdRestore(repo, b2.id);
        assert.equal(g(wt('wt-clean'), 'status', '--porcelain'), '', 'tobin entry restores clean');
        assert.ok(lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink(), 'and its junction');
        // inner paths too long where it is: it goes from a short name, and restore brings it back to its place
        const root = join(tmp, 'root');
        mkdirSync(root);
        mkdirSync(join(root, 'wt-clean'));
        shortDir = () => root;
        bin = { ...testBin, recycle: (p) => (key(dirname(p)) === key(root) ? testBin.recycle(p) : { why: 'kept: it holds a path of 260 characters or more', long: true }) };
        backdate(wt('wt-clean'));
        const b3 = must(cmdTrash(repo, ['w:wt-clean'], false).done[0], 'a short-path bin record');
        assert.equal(b3.binFrom, join(root, 'wt-clean-1'), 'the taken short name gets a suffix');
        assert.ok(b3.bin === true && binned.has(key(join(root, 'wt-clean-1'))) && !existsSync(join(root, 'wt-clean-1')), 'in the bin from the short name');
        cmdRestore(repo, b3.id);
        assert.equal(g(wt('wt-clean'), 'status', '--porcelain'), '', 'back at its own place, clean');
        assert.ok(lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink() && listed(), 'junction re-made, git lists it');
        // the person used the bin's Restore: the tree sits at the short name, restore moves it home
        backdate(wt('wt-clean'));
        const b4 = must(cmdTrash(repo, ['w:wt-clean'], false).done[0], 'another short-path record');
        assert.equal(testBin.undelete(must(b4.binFrom, 'its short name')), null);
        cmdRestore(repo, b4.id);
        assert.ok(existsSync(wt('wt-clean')) && !existsSync(join(root, 'wt-clean-1')), 'moved home from the short name');
        // a held handle makes a move throw halfway: the tree ends where it started, with git's admin dir and its links, and the reason says what failed
        const tree = join(tmp, 'tb-tree');
        const adm = join(tmp, 'tb-admin');
        mkdirSync(tree);
        mkdirSync(adm);
        writeFileSync(join(adm, 'gitdir'), 'x');
        writeFileSync(join(tree, 'f.txt'), 'f');
        symlinkSync(outside, join(tree, 'nm'), 'junction');
        const whyOf = (b: Binned | NotBinned): string => ('why' in b ? b.why : '');
        const intact = (at: string): boolean => existsSync(join(adm, 'gitdir')) && !existsSync(join(at, ADMIN_IN)) && lstatSync(join(at, 'nm')).isSymbolicLink() && existsSync(join(at, 'f.txt'));
        const tooLong = { why: 'kept: it holds a path of 260 characters or more', long: true };
        bin = { recycle: () => tooLong, undelete: () => null };
        const failing = (bad: (from: string, to: string) => boolean) => (from: string, to: string): void => {
            if (bad(from, to)) {
                throw Object.assign(new Error('busy'), { code: 'EBUSY' });
            }
            renameSync(from, to);
        };
        moveDir = failing((_from, to) => key(dirname(to)) === key(root));
        const why1 = toBin(adm, tree);
        assert.ok(/EBUSY/u.test(whyOf(why1)) && intact(tree), `a held tree does not go to its short name; all back (${JSON.stringify(why1)})`);
        moveDir = failing((from) => basename(from) === 'tb-admin');
        const why2 = toBin(adm, tree);
        assert.ok(/admin dir would not move/u.test(whyOf(why2)) && intact(tree), `git's admin dir held: tree untouched (${JSON.stringify(why2)})`);
        // a bin that is merely full says "260 MB free": that is not a long path, so the tree never goes to a short name
        const stepped: string[] = [];
        moveDir = (from, to) => {
            stepped.push(to);
            renameSync(from, to);
        };
        const full = 'kept: it does not fit the Recycle Bin (260 MB free there), and Windows would delete it for good';
        bin = { recycle: () => ({ why: full }), undelete: () => null };
        assert.equal(whyOf(toBin(adm, tree)), full, 'a full bin is refused with its own reason');
        assert.ok(!stepped.some((t) => key(dirname(t)) === key(root)) && intact(tree), 'and the tree never tried a short name');
        // the move home fails: the tree is at its short name with its record and links, and the error says where
        moveDir = failing((from, to) => key(from) === key(join(root, 'tb-tree')) && to === tree);
        bin = { recycle: (p) => (key(dirname(p)) === key(root) ? { why: 'refused', long: true } : tooLong), undelete: () => null };
        assert.throws(() => toBin(adm, tree), (e: unknown) => e instanceof Error && e.message.includes(join(root, 'tb-tree')) && /EBUSY/u.test(e.message), 'a tree stranded at its short name is named');
        assert.ok(intact(join(root, 'tb-tree')) && !existsSync(tree), 'stranded tree has its admin dir and links back');
        moveDir = renameSync;
        renameSync(join(root, 'tb-tree'), tree);
        // back() itself never throws: the admin dir that will not come back is named
        moveDir = failing((_from, to) => to === adm);
        const why3 = toBin(adm, tree);
        assert.ok(/stays at/u.test(whyOf(why3)) && existsSync(join(tree, ADMIN_IN)), `a stuck admin dir is reported, not thrown (${JSON.stringify(why3)})`);
        moveDir = renameSync;
        // git's admin dir cannot come back and the bin refuses: the tree goes to the makarasty trash with the admin dir in its store, and restore works
        bin = noBin;
        moveDir = failing((_from, to) => to.includes(`${sep}worktrees${sep}`));
        backdate(wt('wt-clean'));
        const b5 = must(cmdTrash(repo, ['w:wt-clean'], false).done[0], 'a fallback record with a stuck admin dir');
        moveDir = renameSync;
        assert.ok(b5.bin !== true && /stays at/u.test(b5.warn ?? ''), `the reason says the admin dir stayed (${b5.warn})`);
        assert.ok(existsSync(join(repo, '.git', 'makarasty-trash', b5.id, 'git-admin')) && !existsSync(join(b5.to, ADMIN_IN)), "git's admin dir is in its store, not left in the trash tree");
        assert.ok((b5.links ?? []).some((l) => l.path === 'node_modules'), 'the record carries the junction for restore');
        cmdRestore(repo, b5.id);
        assert.ok(!existsSync(join(wt('wt-clean'), ADMIN_IN)) && listed() && lstatSync(join(wt('wt-clean'), 'node_modules')).isSymbolicLink(), 'restored: no stray admin folder, git lists it, junction back');
        shortDir = (p: string): string => parse(p).root;
        bin = noBin;

        backdate(wt('wt-clean'));
        const t3 = cmdTrash(repo, [], true);
        assert.deepEqual(t3.done.map((r) => r.name).sort(), ['wt-clean', 'wtclean']);
        assert.equal(cmdList(repo, false).length, 4);
        assert.throws(() => cmdEmpty(repo, [], undefined), /empty needs a choice/u, 'a bare empty deletes nothing');
        assert.equal(cmdList(repo, false).length, 4, 'and the trash is untouched');
        assert.deepEqual(cmdEmpty(repo, [], 30 * DAY).gone, [], '--older 30d keeps younger entries');
        assert.equal(cmdEmpty(repo, [], 0, false, (ids) => {
            gated = ids;
            return false;
        }), null, 'a refusing gate empties nothing');
        assert.equal(gated?.length, 4, 'the gate sees the final pick');
        assert.equal(cmdList(repo, false).length, 4);
        const e = cmdEmpty(repo, [], 0);
        assert.deepEqual(e.failed, []);
        assert.equal(e.gone.length, 4);
        assert.ok(existsSync(join(outside, 'keep.txt')), 'the junction was not followed');
        assert.deepEqual(cmdList(repo, false), []);
        assert.equal(g(repo, 'for-each-ref', 'refs/makarasty-trash'), '', 'trash refs gone');
        assert.deepEqual(readdirSync(join(repo, '.git', 'makarasty-trash')).filter((n) => n !== 'index.jsonl'), [], 'trash folder empty');
        assert.deepEqual(worktrees(repo).map((w) => basename(w.path)).sort(), ['repo', 'wt-chat', 'wt-dirty', 'wt-recent']);
        g(repo, 'rev-parse', '--verify', 'refs/heads/unmerged');
        assert.equal(remoteRefs(), before, 'the remote is untouched');

        // Data a plain `status --porcelain` misses, a worktree inside a worktree, a gone folder with the only copy of
        // a commit, a process with its cwd in a tree, and a corrupted index line: each one must survive.
        const rp = join(tmp, 'rp');
        g(tmp, 'init', '-q', rp);
        writeFileSync(join(rp, '.gitignore'), '.worktrees/\n');
        g(rp, 'add', '.gitignore');
        commit(rp, 'a.txt', 'first');
        const add = (n: string): string => {
            g(rp, 'worktree', 'add', '-q', '--detach', wt(n), 'main');
            return wt(n);
        };
        const untr = add('r2-untracked');
        writeFileSync(join(untr, 'notes.txt'), 'precious\n');
        const assumed = add('r2-assume');
        g(assumed, 'update-index', '--assume-unchanged', 'a.txt');
        writeFileSync(join(assumed, 'a.txt'), 'edited\n');
        const skipped = add('r2-skip');
        g(skipped, 'update-index', '--skip-worktree', 'a.txt');
        writeFileSync(join(skipped, 'a.txt'), 'edited\n');
        const outer = add('r2-outer');
        const inner = join(outer, '.worktrees', 'inner');
        g(outer, 'worktree', 'add', '-q', '-b', 'innerb', inner, 'main');
        writeFileSync(join(inner, 'a.txt'), 'uncommitted\n');
        const lost = add('r2-gone');
        commit(lost, 'b.txt', 'unique unpushed');
        const uniq = g(lost, 'rev-parse', 'HEAD');
        rmSync(lost, { recursive: true, force: true });
        const late = add('r2-late');
        const busy = add('r2-busy');
        for (const d of [untr, assumed, skipped, outer, inner, late, busy]) {
            backdate(d);
        }
        g(rp, 'config', 'status.showUntrackedFiles', 'no');
        const s2 = cmdScan(rp);
        const why = (id: string): string => itemOf(s2, id).reason;
        assert.deepEqual(Object.fromEntries(s2.items.map((i): [string, Verdict] => [i.id, i.verdict])), {
            'w:r2-late': 'trash', 'w:r2-busy': 'trash', 'w:r2-gone': 'ask',
            'w:r2-untracked': 'keep', 'w:r2-assume': 'keep', 'w:r2-skip': 'keep', 'w:r2-outer': 'keep', 'w:inner': 'keep', 'b:innerb': 'keep',
        }, 'second repo verdicts');
        assert.match(why('w:r2-untracked'), /untracked/u);
        assert.match(why('w:r2-assume'), /assume-unchanged/u);
        assert.match(why('w:r2-outer'), /holds another worktree/u);
        assert.match(why('w:r2-gone'), new RegExp(`commit ${uniq.slice(0, 8)} exists nowhere else`, 'u'));
        // A worktree added inside after the scan: the move re-checks.
        g(rp, 'worktree', 'add', '-q', '--detach', join(late, '.worktrees', 'x'), 'main');
        const lateItem = itemOf(s2, 'w:r2-late');
        assert.throws(() => trashWorktree(context(rp), must(isWt(lateItem) ? lateItem : undefined, 'worktree item w:r2-late')), /holds another worktree/u);
        assert.ok(existsSync(join(late, '.worktrees', 'x', 'a.txt')), 'the inner tree stays');
        // Windows refuses the rename (EBUSY); elsewhere the cwd check must.
        child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: busy, stdio: 'ignore' });
        const t4 = cmdTrash(rp, [], true);
        assert.deepEqual(t4.done, [], 'nothing moves');
        assert.match(t4.failed.find((f) => f.id === 'w:r2-busy')?.why ?? '', /a process/u);
        assert.ok(existsSync(join(busy, 'a.txt')) && existsSync(join(untr, 'notes.txt')) && existsSync(join(inner, 'a.txt')), 'every tree stays');
        stop();
        // The ask item, chosen: its trash ref keeps the commit.
        const t5 = cmdTrash(rp, ['w:r2-gone'], false);
        const t5first = must(t5.done[0], 'the trashed r2-gone');
        assert.equal(t5first.kind, 'worktree-meta');
        g(rp, 'cat-file', '-e', uniq + '^{commit}');
        // A corrupted line: a ref outside the entry's own trash ref, or a folder in the git dir, is never acted on.
        const idx2 = join(rp, '.git', 'makarasty-trash', 'index.jsonl');
        const good = readFileSync(idx2, 'utf8');
        const gid = t5first.id;
        writeFileSync(idx2, good.replace(/"ref":"[^"]*"/u, '"ref":"refs/heads/main"'));
        assert.match(cmdEmpty(rp, [gid], undefined).failed[0]?.why ?? '', /line 1: ref "refs\/heads\/main"/u);
        assert.throws(() => cmdRestore(rp, gid), /line 1/u);
        g(rp, 'rev-parse', '--verify', 'refs/heads/main');
        writeFileSync(idx2, good.replace(/"from":"[^"]*"/u, `"from":${JSON.stringify(join(rp, '.git', 'hooks'))}`));
        assert.throws(() => cmdRestore(rp, gid), /line 1: .* is not a folder outside the git dir/u);
        writeFileSync(idx2, good);
        cmdRestore(rp, gid);
        assert.ok(existsSync(join(rp, '.git', 'worktrees', 'r2-gone', 'gitdir')), 'a good line still restores');
        // 5: a branch name taken by another worktree since: the restored tree really is detached, not on the branch.
        const w5 = join(tmp, 'r5');
        g(rp, 'worktree', 'add', '-q', '-b', 'feat5', w5, 'main');
        backdate(w5);
        const t6 = cmdTrash(rp, ['w:r5'], false);
        const t6first = must(t6.done[0], 'the trashed r5');
        assert.equal(t6first.kind, 'worktree', JSON.stringify(t6.failed));
        // the main checkout takes the branch name
        g(rp, 'switch', '-q', '--ignore-other-worktrees', 'feat5');
        const r6 = cmdRestore(rp, t6first.id);
        assert.match(r6.notes.join(' '), /detached at/u);
        assert.equal(run(['symbolic-ref', '-q', 'HEAD'], w5).code, 1, 'restore: the tree is detached, as the note says');
        g(rp, 'switch', '-q', 'main');
        // 6: a tree holding a git-ignored .env is asked about with the file named, never trashed by --safe; the trash record names it.
        appendFileSync(join(rp, '.git', 'info', 'exclude'), '.env\n');
        const w6 = add('r6-env');
        writeFileSync(join(w6, '.env'), 'SECRET=1\n');
        backdate(w6);
        const s6 = itemOf(cmdScan(rp), 'w:r6-env');
        assert.ok(s6.verdict === 'ask' && /\.env/u.test(s6.reason), `ignored file: ask, named (${s6.verdict}: ${s6.reason})`);
        assert.ok(!cmdTrash(rp, [], true).done.some((r) => r.name === 'r6-env'), '--safe leaves it');
        const t7 = cmdTrash(rp, ['w:r6-env'], false);
        const t7first = must(t7.done[0], 'the trashed r6-env');
        assert.deepEqual(t7first.ignored, ['.env'], 'the trash record names the ignored file');
        assert.deepEqual(must(cmdList(rp, false).find((r) => r['id'] === t7first.id), 'the r6-env record')['ignored'], ['.env']);
        cmdRestore(rp, t7first.id);
        assert.ok(existsSync(join(w6, '.env')), 'restore brings the ignored file back');
        // 7: a lock of a live pid is never stolen, even old; a dead pid's is; the index tmp name is per pid.
        const lockf = join(rp, '.git', 'makarasty-trash', '.lock');
        const longAgo = (Date.now() - 11 * 60e3) / 1000;
        writeFileSync(lockf, String(process.pid));
        utimesSync(lockf, longAgo, longAgo);
        assert.throws(() => cmdEmpty(rp, ['x'], undefined), /another prune/u, 'a live pid holds the lock whatever its age');
        assert.equal(text(lockf), String(process.pid), 'and the lock is left as it was');
        writeFileSync(lockf, String(spawnSync(process.execPath, ['-e', '0']).pid));
        utimesSync(lockf, longAgo, longAgo);
        assert.equal(cmdEmpty(rp, ['x'], undefined).failed.length, 1, "a dead pid's lock is taken over");
        assert.ok(!existsSync(lockf), 'and released');
        // the steal: a lock that changed since it was judged dead is a live run's, and stays
        writeFileSync(lockf, String(process.pid));
        assert.equal(stealLock(lockf, '99999999'), false, 'a lock that is not what was judged dead is not stolen');
        assert.equal(text(lockf), String(process.pid), 'and it is back, unchanged');
        assert.equal(readdirSync(join(rp, '.git', 'makarasty-trash')).filter((n) => n.endsWith('.stale')).length, 0, 'no .stale left');
        assert.equal(stealLock(lockf, String(process.pid)), true, 'the lock that was judged is taken');
        assert.ok(!existsSync(lockf));
        // the old shared name would be this directory
        mkdirSync(join(tmp, 'idx.jsonl.tmp'));
        writeIdx(join(tmp, 'idx.jsonl'), []);
        assert.ok(existsSync(join(tmp, 'idx.jsonl')), 'writeIdx does not use a shared .tmp name');
        // --base: the work branch is not the default. A clean worktree and a branch on a commit that is on origin/Max
        // but not on main are keep without it and trash with it; the work branch itself is never a candidate.
        const rb = join(tmp, 'rbase');
        const rbRemote = join(tmp, 'rbase-remote.git');
        g(tmp, 'init', '-q', '--bare', rbRemote);
        g(tmp, 'init', '-q', rb);
        commit(rb, 'a.txt', 'first');
        g(rb, 'remote', 'add', 'origin', rbRemote);
        g(rb, 'push', '-q', 'origin', 'main');
        g(rb, 'remote', 'set-head', 'origin', 'main');
        g(rb, 'switch', '-q', '-c', 'Max');
        commit(rb, 'm.txt', 'work branch commit');
        g(rb, 'push', '-q', '-u', 'origin', 'Max');
        g(rb, 'branch', 'onmax');
        g(rb, 'worktree', 'add', '-q', '--detach', wt('wt-onmax'), 'Max');
        backdate(wt('wt-onmax'));
        g(rb, 'switch', '-q', 'main');
        assert.deepEqual(verdictsOf(rb), { 'b:Max': 'keep', 'b:onmax': 'keep', 'w:wt-onmax': 'keep' }, 'without --base the work branch counts as unique work');
        assert.deepEqual(verdictsOf(rb, 'origin/Max'), { 'b:onmax': 'trash', 'w:wt-onmax': 'trash' }, 'with --base origin/Max both are trash and Max is not a candidate');
        assert.deepEqual(verdictsOf(rb, 'origin/Max', 'main'), verdictsOf(rb, 'origin/Max'), 'several bases');
        assert.match(itemOf(cmdScan(rb, false, ['origin/Max']), 'w:wt-onmax').reason, /origin\/main or origin\/Max/u);
        assert.throws(() => cmdScan(rb, false, ['origin/nope']), /--base origin\/nope/u);
        assert.deepEqual(kinds(cmdTrash(rb, [], true, null, ['origin/Max'])), ['branch:onmax', 'worktree:wt-onmax']);
        console.log(`prune.mts selftest done (${process.platform}, ${g(tmp, '--version')})`);
    } finally {
        stop();
        bin = realBin;
        unlinkLinks(tmp);
        rmSync(tmp, { recursive: true, force: true });
    }
}

// ---- CLI ------------------------------------------------------------------------------------------------------

function parseAge(s: string | undefined): number {
    const m = /^(\d+)([dhm]?)$/u.exec(s ?? '');
    if (m === null) {
        throw new Refusal(`--older takes a number of days like 30d (or 12h, 90m); got ${String(s)}`);
    }
    const unit: Record<string, number> = { d: DAY, h: HOUR, m: 60e3, '': DAY };
    return Number(m[1]) * (unit[m[2] ?? ''] ?? DAY);
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function main(argv: string[]): void {
    if (argv[0] === '--selftest') {
        selftest();
        return;
    }
    const flag = (n: string): boolean => {
        const i = argv.indexOf(n);
        if (i < 0) {
            return false;
        }
        argv.splice(i, 1);
        return true;
    };
    const opt = (n: string): string | undefined => {
        const i = argv.indexOf(n);
        if (i < 0) {
            return undefined;
        }
        const x = argv[i + 1];
        argv.splice(i, 2);
        return x;
    };
    const json = flag('--json');
    const safe = flag('--safe');
    const all = flag('--all');
    const repo = resolve(opt('--repo') ?? '.');
    const as = opt('--as');
    const olderArg = opt('--older');
    // --base origin/Max,origin/dev: refs a branch counts as merged into besides the default; repeatable.
    const bases: string[] = [];
    for (let b = opt('--base'); b !== undefined; b = opt('--base')) {
        bases.push(...b.split(',').filter(Boolean));
    }
    const [cmd, ...args] = argv;
    const say = (obj: unknown, lines: () => string[]): void => {
        console.log(json ? JSON.stringify(obj, null, 1) : lines().join('\n'));
    };
    const hint = 'node prune.mts';
    // Deleting needs the person's own answer, read by confirm.mts from this chat's transcript (see its header).
    // A grant is for one repo's list (scope = its git dir) or for `list --all` ('all'), see confirm.mts.
    const confirmed = (tool: string, ids: string[], scope: string | string[]): boolean => {
        try {
            check(tool, ids, { scope });
            return true;
        } catch (e) {
            const msg = messageOf(e);
            console.error(msg + (/scope "all"/u.test(msg) ? ' (a `list --all` plan: run `empty --all`)' : ''));
            process.exitCode = 2;
            return false;
        }
    };
    const number = <R extends object>(tool: string, rows: R[], item: (r: R) => PlanItemIn, scope: string | string[], setN: (r: R, n: number) => void): PlanItem[] => {
        const items = makePlan(tool, rows.map(item), { scope, dup: 'same trash id in another repo: empty it from inside that repo' }).items;
        items.forEach((p, i) => {
            const row = rows[i];
            if (p.n !== undefined && p.n > 0 && row !== undefined) {
                setN(row, p.n);
            }
        });
        return items;
    };
    const home = (): string => key(context(repo).common);
    if (cmd === 'scan') {
        const s = cmdScan(repo, false, bases);
        const w = Math.max(4, ...s.items.map((i) => i.id.length));
        number('prune-trash', s.items, (i) => ({ id: i.id, what: `${i.kind} ${isWt(i) ? i.path : i.name}`, bytes: null, how: 'undo',
            note: 'a worktree to your Recycle Bin (else the makarasty trash), a branch to a git ref; `restore <id>` brings it back', why: i.reason, ...(i.verdict === 'trash' ? { auto: true } : {}), ...(i.verdict === 'keep' ? { held: i.reason } : {}) }), home(), (i, n) => {
            i.n = n;
        });
        const n = (v: Verdict): number => s.items.filter((i) => i.verdict === v).length;
        say(s, () => [`${s.repo}  default ${s.default}`,
            ...s.items.map((i) => `${(i.n === undefined ? '' : i.n + '.').padStart(4)} ${i.verdict.padEnd(5)}  ${i.id.padEnd(w)}  ${isWt(i) ? i.path + '  ' : ''}${i.reason}`),
            `trash ${n('trash')}, ask ${n('ask')}, keep ${n('keep')}${s.inTrash > 0 ? `; ${s.inTrash} already in the trash (${hint} list)` : ''}`]);
        return;
    }
    if (cmd === 'trash') {
        if (!safe && args.length === 0) {
            throw new Refusal('trash takes ids from scan, or --safe for every trash verdict');
        }
        // --safe: the ids it would take now; only what the person granted is moved (checked inside the lock, on the final ids).
        const ids = safe ? cmdScan(repo, false, bases).items.filter((i) => i.verdict === 'trash').map((i) => i.id) : args;
        const scope = home();
        const t = cmdTrash(repo, ids, false, (final) => confirmed('prune-trash', final, scope), bases);
        if (t === null) {
            return;
        }
        process.exitCode = t.failed.length > 0 ? 1 : 0;
        say(t, () => [
            t.done.length > 0 ? 'moved (local only; nothing on any remote was touched):' : 'nothing moved',
            ...t.done.map((r) => `  ${r.id}  ${r.kind} ${r.kind === 'branch' ? r.name + '  (a git ref, no files)' : r.from}  @${(r.sha ?? '').slice(0, 9)}${r.bin === true ? `  -> your Recycle Bin${has(r.binFrom) ? ` (as ${r.binFrom}: its paths were too long where it was)` : ''}` : r.kind === 'branch' ? '' : `  -> ${r.to}`}${has(r.warn) ? `  (${r.warn})` : ''}`),
            ...(t.failed.length > 0 ? ['left in place:', ...t.failed.map((f) => `  ${f.id}  ${f.why}`)] : []),
            ...(t.done.length > 0 ? [`undo: ${hint} restore <id>   see: ${hint} list   the trash stays until you empty it: ${hint} empty --all | --older 30d | <id>`] : []),
        ]);
        return;
    }
    if (cmd === 'list') {
        const rows = cmdList(repo, all);
        const plan = number('prune-empty', rows, (r) => ({ id: String(r['id']), what: `${String(r['kind'])} ${String(r['kind'] === 'branch' ? r['name'] : r['from'])}`, bytes: null, how: 'forever' }), all ? 'all' : home(), (r, n) => {
            r['n'] = n;
        });
        say(rows, () => (rows.length > 0 ? rows.map((r, i) => {
            const p = plan[i];
            const ignored = strList(r['ignored']);
            return `${(p?.n === undefined ? '' : p.n + '.').padStart(4)} ${all ? String(r['repo']) + '  ' : ''}${String(r['id'])}  ${ago(Date.parse(String(r['at']))).padStart(3)}  ${String(r['kind']).padEnd(13)} ${String(r['kind'] === 'branch' ? r['name'] : r['from'])}${r['bin'] === true ? `  (in your Recycle Bin${typeof r['binFrom'] === 'string' ? ` as ${r['binFrom']}` : ''})` : ''}${ignored.length > 0 ? `  (git-ignored: ${ignored.slice(0, 3).join(', ')})` : ''}${p?.held === undefined ? '' : `  held: ${p.held}`}`;
        }) : ['the trash is empty']));
        return;
    }
    if (cmd === 'restore') {
        const [id] = args;
        if (args.length !== 1 || id === undefined) {
            throw new Refusal('restore takes one trash id (see: list)');
        }
        const r = cmdRestore(repo, id, as);
        say(r, () => ['restored: ' + r.notes.join('; ')]);
        return;
    }
    if (cmd === 'empty') {
        const older = olderArg === undefined ? undefined : parseAge(olderArg);
        // No choice at all is cmdEmpty's own refusal; otherwise the ids it picks inside the lock must all be granted.
        // A `list --all` plan is for `empty --all` only; a plain `list` plan serves both.
        const scope = all ? [home(), 'all'] : home();
        const e = cmdEmpty(repo, args, older, all, (final) => confirmed('prune-empty', final, scope));
        if (e === null) {
            return;
        }
        process.exitCode = e.failed.length > 0 ? 1 : 0;
        say(e, () => [`deleted for good: ${e.gone.length > 0 ? e.gone.join(' ') : 'nothing'}`, ...e.notes, ...e.failed.map((f) => `kept ${f.id}: ${f.why}`)]);
        return;
    }
    if (cmd === 'tobin') {
        const b = cmdToBin(repo, args);
        process.exitCode = b.failed.length > 0 ? 1 : 0;
        say(b, () => [`to the Recycle Bin: ${b.moved.length > 0 ? b.moved.join(' ') : 'nothing'}`, ...b.failed.map((f) => `kept ${f.id}: ${f.why}`)]);
        return;
    }
    console.error('usage: node prune.mts scan | trash <id ...>|--safe | list [--all] | restore <id> [--as <name>] | tobin [<id> ...] | empty [--older 30d] [<id> ...] | --selftest   [--repo <dir>] [--base <ref>[,<ref>]] [--json]');
    process.exitCode = 2;
}

if (has(process.argv[1]) && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        console.error(e instanceof Refusal ? e.message : stackOf(e));
        process.exitCode = 1;
    }
}
