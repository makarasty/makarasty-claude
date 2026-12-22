// baseline.mts - the "before" state of a UI edit that was already made: a git worktree at the commit before the
// change, and its safe removal. A recursive delete (rm -rf, Remove-Item -Recurse, rmdir /S, git worktree remove)
// follows a node_modules junction inside the worktree into the real node_modules and destroys it, so removal
// unlinks every link first and refuses to go on while one is left.
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// Windows looks for a bare name ("git") in the current folder before PATH, and that folder is a project we did not write.
process.env['NoDefaultCurrentDirectoryInExePath'] = '1';

const PREFIX = 'pw-';

function links(dir: string, found: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (lstatSync(p).isSymbolicLink()) {
            found.push(p);
        } else if (lstatSync(p).isDirectory()) {
            links(p, found);
        }
    }
    return found;
}

// Deletes dir for good, never entering a link. Throws before deleting anything if a link cannot be removed.
export function removeTree(dir: string): void {
    const d = resolve(dir);
    for (const l of links(d)) {
        try {
            unlinkSync(l);
        } catch {
            rmdirSync(l);
        }
    }
    const left = links(d);
    if (left.length > 0) {
        throw new Error(`refusing to delete ${d}: link still there: ${left[0]}`);
    }
    rmSync(d, { recursive: true, force: true });
}

const git = (cwd: string, ...args: string[]): string => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (r.status !== 0) {
        throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
    }
    return r.stdout.trim();
};

const recordFile = (dir: string): string => join(resolve(dir), 'baseline.json');
interface BaselineRec { ref: string; sha: string; path: string; repo: string }

// Creates <tmp>/pw-<sha8> (a short path: a long one dies with "Filename too long") at `ref` and records it in <dir>/baseline.json.
export function addBaseline(dir: string, ref: string, repoArg = '.', at?: string): BaselineRec {
    const repo = git(resolve(repoArg), 'rev-parse', '--show-toplevel');
    const sha = git(repo, 'rev-parse', '--verify', `${ref}^{commit}`);
    const path = resolve(at ?? join(tmpdir(), `${PREFIX}${sha.slice(0, 8)}`));
    if (!basename(path).startsWith(PREFIX)) {
        throw new Error(`the worktree folder must be named ${PREFIX}<something>, so removal only ever touches a baseline`);
    }
    git(repo, 'worktree', 'add', '--detach', path, sha);
    const rec: BaselineRec = { ref, sha, path, repo };
    writeFileSync(recordFile(dir), JSON.stringify(rec) + '\n');
    return rec;
}

function recOf(v: unknown): BaselineRec {
    const o = typeof v === 'object' && v !== null ? v : {};
    const get = (k: string): string => {
        const x: unknown = Reflect.get(o, k);
        if (typeof x !== 'string' || x === '') {
            throw new Error(`baseline.json has no ${k}`);
        }
        return x;
    };
    return { ref: get('ref'), sha: get('sha'), path: get('path'), repo: get('repo') };
}

export function removeBaseline(dir: string): string {
    const f = recordFile(dir);
    if (!existsSync(f)) {
        throw new Error(`no ${f}: nothing this skill created`);
    }
    const parsed: unknown = JSON.parse(readFileSync(f, 'utf8'));
    const rec = recOf(parsed);
    if (!basename(rec.path).startsWith(PREFIX)) {
        throw new Error(`${rec.path} is not a ${PREFIX}* folder: not removing it`);
    }
    if (existsSync(rec.path)) {
        removeTree(rec.path);
    }
    git(rec.repo, 'worktree', 'prune');
    rmSync(f);
    return rec.path;
}
