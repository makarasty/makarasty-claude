#!/usr/bin/env node
// links.mts - does every file, command and path that the texts every chat loads name still exist?
//
//   node links.mts                      list the dead ones, grouped by source file with line numbers (exit 1 when any)
//   node links.mts --json               the same as JSON
//   node links.mts --write <file>       also write the JSON there (the SessionStart hook stale-links.ts reads it)
//   node links.mts --selftest
//
// The owner, 2026-12-11: chats obey stale rules «хотя все уже 200 раз поменялось». His pick: once a day at the first chat start and
// at every plugin release, check that every path the loaded texts name exists; the chat fixes the dead ones. Release.mts runs
// this at each release; the hook runs it detached once the snapshot is a day old.
//
// Loaded texts: the global CLAUDE.md, profile.md and answers.md, every project's MEMORY.md and the memory files it links, the
// session texts of tools/hooks/gates.ts, and this repo's CLAUDE.md. A project's memory counts only while its folder exists:
// a chat never starts in a folder that is gone, so its memory is never loaded.
// Not caught, by nature: a text that still names real files but describes a mechanism that was removed (2026-12-11: the
// kaguya memory describing the in-hook judge removed in 5afe5817). That needs a reader, not a path check.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export interface Ref { readonly line: number; readonly ref: string; readonly kind: 'abs' | 'rel' | 'bare' }
// `project`: the folder of the project whose memory names it; unset for the global texts. The SessionStart hook tells a chat only
// the global ones and those of its own project.
export interface Dead { readonly file: string; readonly line: number; readonly ref: string; readonly hint?: string; readonly project?: string }
export interface Source {
    readonly file: string;
    readonly text: string;
    readonly bases: readonly string[];
    readonly project?: string;
    // Folders searched by tail when a relative path is not found from a base: a project's memory writes `lib/format.ts`
    // for `frontend/src/lib/format.ts`. Unset for texts that name exact paths.
    readonly roots?: readonly string[];
    // The first folders a relative path may start with. The session texts go into chats of every project, so `docs/X.md` there means
    // "in the current project" and exists in some projects only: only the plugin's own folders are checked (2026-12-11).
    readonly relRoots?: readonly string[];
    // The line a reference sits on in the file, for a text that is a constant inside a source file.
    readonly locate?: (ref: string) => number | undefined;
}
// What the check asks of the disk: injected, so the selftest runs on fixtures.
export interface Disk {
    readonly home: string;
    exists(path: string): boolean;
    // Files and folders under the source's roots by lower-case name, and files by lower-case name without extension.
    named(name: string): readonly string[];
    stemmed(stem: string): readonly string[];
}

const filled = (v: string | undefined): v is string => v !== undefined && v !== '';
const KNOWN_EXT = /\.(?:md|mts|mjs|cjs|ts|js|json|jsonl|ps1|sh|bat|txt|yml|yaml)$/iu;
const SCRIPT_EXT = /\.(?:mts|mjs|cjs|ts|js|ps1|sh|bat)$/iu;
const PLACEHOLDER = /[<>*{}$%]|\.\.\.|\u2026/u;
const OFFERED = /^[`'")\s,]*(?:if [^,;]{0,40})?[,;]?\s*else\b/iu;
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/\S+/giu;
const ABS_SEG = /(?:Program Files(?: \(x86\))?|ProgramData|[^\s`'"()|,;\]\\/]+)/u;
const ABS_RE = new RegExp(String.raw`(?<![\w])(?:[A-Za-z]:[\\/]|~[\\/])(?:${ABS_SEG.source}[\\/]?)*`, 'gu');
const REL_RE = /(?<![\w.~/\\-])[\w.@-]+(?:[\\/][\w.@*<>${}%-]+)+/gu;
const BARE_RE = /(?<![\w./\\-])[\w-]{2,}\.(?:mts|mjs|ps1|sh)\b/gu;

// A line that says the thing lives on another machine: its paths are not this machine's to check (2026-12-11).
const REMOTE = /\b(?:server|remote|vps|ssh)\b|docker container|на сервере/iu;
// Build output comes and goes; a note that names it is not stale when it is not there.
const ARTEFACT = /(?:^|[\\/])(?:\.vite|coverage|node_modules|dist)(?:[\\/]|$)/u;

function clean(raw: string): string | undefined {
    const r = raw.replace(/[.,:;)*_'"`!?]+$/u, '').replace(/:\d+(?:-\d+)?$/u, '').replace(/#[\w-]*$/u, '');
    if (r === '' || PLACEHOLDER.test(r) || ARTEFACT.test(r)) return undefined;
    return r;
}

// Every path-like thing on every line. Longer forms are taken first and blanked, so `~/a/b.md` is not read again as `a/b.md`.
export function refsIn(text: string): Ref[] {
    const out: Ref[] = [];
    text.split('\n').forEach((raw, i) => {
        if (REMOTE.test(raw)) return;
        let s = raw.replace(URL_RE, (m) => ' '.repeat(m.length));
        const take = (re: RegExp, kind: Ref['kind']): void => {
            s = s.replace(re, (m, offset: number) => {
                const r = clean(m);
                // "`docs/X.md` if the repo has one, else ...": a path that is offered, not required.
                const offered = kind === 'rel' && OFFERED.test(raw.slice(offset + m.length));
                if (r !== undefined && !offered) out.push({ line: i + 1, ref: r, kind });
                return ' '.repeat(m.length);
            });
        };
        take(ABS_RE, 'abs');
        take(REL_RE, 'rel');
        take(BARE_RE, 'bare');
    });
    return out;
}

const norm = (p: string): string => p.replaceAll('\\', '/');

// Whether a relative form is a path at all: `and/or`, `notify/inbox` and `2026/11` are not. It is when it ends like a file, or is a
// folder form of three or more parts that starts at a folder which exists.
function pathLike(segs: readonly string[], ref: string, bases: readonly string[], disk: Disk): boolean {
    const first = segs[0] ?? '';
    if (first === '.' || first === '..' || KNOWN_EXT.test(first) || /^[A-Z_]{4,}$/u.test(first)) return false;
    if (KNOWN_EXT.test(ref)) return true;
    return segs.length >= 3 && bases.some((b) => disk.exists(join(b, first)));
}

export function check(r: Ref, src: Pick<Source, 'bases' | 'roots' | 'relRoots'>, disk: Disk): { dead: boolean; hint?: string } {
    // A hint only when the same name lives on under another extension: `compact-old.mjs` is now `compact-old.mts`.
    const hintFor = (p: string, anywhere: boolean): { dead: true; hint?: string } => {
        const stem = basename(p, extname(p)).toLowerCase();
        const dir = norm(dirname(p)).toLowerCase();
        const same = disk.stemmed(stem).filter((x) => SCRIPT_EXT.test(x) && basename(x).toLowerCase() !== basename(p).toLowerCase() && (anywhere || src.bases.some((b) => norm(dirname(x)).toLowerCase() === norm(join(b, dir)).toLowerCase() || norm(dirname(x)).toLowerCase() === dir)));
        return same.length > 0 ? { dead: true, hint: `exists: ${same.slice(0, 2).map(norm).join(', ')}` } : { dead: true };
    };
    if (r.kind === 'abs') {
        const p = r.ref.startsWith('~') ? join(disk.home, r.ref.slice(2)) : r.ref;
        return disk.exists(p) ? { dead: false } : hintFor(p, false);
    }
    if (r.kind === 'bare') return disk.named(r.ref.toLowerCase()).length > 0 ? { dead: false } : hintFor(r.ref, true);
    const segs = norm(r.ref).split('/');
    if (src.relRoots !== undefined && !src.relRoots.includes(segs[0] ?? '')) return { dead: false };
    if (!pathLike(segs, r.ref, src.bases, disk)) return { dead: false };
    if (src.bases.some((b) => disk.exists(join(b, ...segs)))) return { dead: false };
    if (src.roots !== undefined) {
        const tail = `/${norm(r.ref).toLowerCase().replace(/\/$/u, '')}`;
        if (disk.named((segs[segs.length - 1] ?? '').toLowerCase()).some((p) => `/${norm(p).toLowerCase()}`.endsWith(tail))) return { dead: false };
    }
    return hintFor(r.ref, false);
}

export function findDead(sources: readonly Source[], diskFor: (s: Source) => Disk): { dead: Dead[]; refs: number } {
    const dead: Dead[] = [];
    let refs = 0;
    for (const src of sources) {
        const disk = diskFor(src);
        const seen = new Set<string>();
        for (const r of refsIn(src.text)) {
            if (seen.has(r.ref)) continue;
            seen.add(r.ref);
            refs++;
            const c = check(r, src, disk);
            if (c.dead) dead.push({ file: src.file, line: src.locate?.(r.ref) ?? r.line, ref: r.ref, ...(c.hint === undefined ? {} : { hint: c.hint }), ...(src.project === undefined ? {} : { project: src.project }) });
        }
    }
    return { dead, refs };
}

// ---- the real disk

const SKIP_DIRS = new Set(['node_modules', '.git', '.cache', 'dist', 'build', '.next', 'target', '__pycache__', '.venv', 'venv', 'worktrees', '.claude', 'coverage']);
interface Index { readonly names: Map<string, string[]>; readonly stems: Map<string, string[]> }
const indexes = new Map<string, Index>();

function indexOf(root: string): Index {
    const cached = indexes.get(root);
    if (cached !== undefined) return cached;
    const idx: Index = { names: new Map(), stems: new Map() };
    const add = (m: Map<string, string[]>, k: string, v: string): void => { const l = m.get(k); if (l === undefined) m.set(k, [v]); else l.push(v); };
    let count = 0;
    const walk = (dir: string, depth: number): void => {
        if (depth < 0 || count > 60000) return;
        let entries: Dirent[];
        try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const p = join(dir, e.name);
            count++;
            add(idx.names, e.name.toLowerCase(), p);
            if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p, depth - 1); } else add(idx.stems, basename(e.name, extname(e.name)).toLowerCase(), p);
        }
    };
    walk(root, 10);
    indexes.set(root, idx);
    return idx;
}

export function realDisk(roots: readonly string[], home: string): Disk {
    const all = (pick: (i: Index) => Map<string, string[]>, k: string): string[] => roots.flatMap((r) => pick(indexOf(r)).get(k) ?? []);
    return { home, exists: existsSync, named: (n) => all((i) => i.names, n), stemmed: (s) => all((i) => i.stems, s) };
}

// `C--Users-mky-Desktop-X` back to the folder: every non-alphanumeric character became `-`, so the name is read against the
// folders that really exist, the longest name first (`makarasty-claude` before `makarasty`).
export function decodeProject(name: string, list: (dir: string) => string[] = (d) => { try { return readdirSync(d); } catch { return []; } }): string | undefined {
    const m = /^([A-Za-z])--(.*)$/u.exec(name);
    if (m === null) return undefined;
    const step = (dir: string, rest: string): string | undefined => {
        if (rest === '') return dir;
        for (const e of list(dir).sort((a, b) => b.length - a.length)) {
            const enc = e.replace(/[^A-Za-z0-9]/gu, '-');
            if (rest === enc) return join(dir, e);
            if (rest.startsWith(`${enc}-`)) { const r = step(join(dir, e), rest.slice(enc.length + 1)); if (r !== undefined) return r; }
        }
        return undefined;
    };
    return step(`${m[1] ?? ''}:\\`, m[2] ?? '');
}

const read = (p: string): string | undefined => { try { return readFileSync(p, 'utf8'); } catch { return undefined; } };

const PLUGIN_DIRS = ['tools', 'hooks', 'scripts', 'commands', 'agents'];
const GATES_TEXTS = ['economy', 'habits', 'asking', 'plans', 'parallel', 'delivery', 'findings', 'claims', 'literal', 'comments'] as const;
const LINK_RE = /\]\(([^)\s#]+)\)/gu;
const isMemoryFile = (t: string): boolean => !/^[a-z][a-z0-9+.-]*:/iu.test(t) && t.endsWith('.md');

async function gatherSources(repo: string, config: string, home: string): Promise<{ sources: Source[]; skippedProjects: number }> {
    const sources: Source[] = [];
    const add = (file: string, bases: readonly string[], roots: readonly string[] | undefined, project?: string): void => {
        const text = read(file);
        if (text !== undefined) sources.push({ file, text, bases, ...(roots === undefined ? {} : { roots }), ...(project === undefined ? {} : { project }) });
    };
    const ownerBases = [config, home, repo, join(config, 'makarasty')];
    const owner = [repo, join(config, 'makarasty', 'bin')];
    add(join(config, 'CLAUDE.md'), ownerBases, owner);
    add(join(config, 'makarasty', 'profile.md'), ownerBases, owner);
    add(join(config, 'makarasty', 'answers.md'), ownerBases, owner);
    add(join(repo, 'CLAUDE.md'), [repo, join(repo, 'tools')], owner);

    const gatesFile = join(repo, 'tools', 'hooks', 'gates.ts');
    const gatesSrc = (read(gatesFile) ?? '').split('\n');
    // gates.ts pulls in every guard: another chat's half-saved edit of one of them must not blind this check, so a failed
    // import falls back to the constant's own source lines.
    const gates: unknown = await import(pathToFileURL(gatesFile).href).catch(() => undefined);
    for (const name of GATES_TEXTS) {
        const decl = gatesSrc.findIndex((l) => l.startsWith(`export const ${name}`)) + 1;
        const imported: unknown = typeof gates === 'object' && gates !== null ? Reflect.get(gates, name) : undefined;
        let t: string | undefined = typeof imported === 'string' ? imported : undefined;
        if (t === undefined && decl > 0) {
            const block = gatesSrc.slice(decl - 1).filter((_, i, all) => all.slice(1, i + 1).every((l) => l !== '' && !/^(?:export|const|function|\/\/)/u.test(l)));
            t = block.join('\n').replace(/\\[n'"]/gu, ' ');
        }
        if (t === undefined) continue;
        sources.push({
            file: gatesFile,
            text: t,
            bases: [repo, join(repo, 'tools')],
            roots: owner,
            relRoots: PLUGIN_DIRS,
            locate: (ref) => { const i = gatesSrc.findIndex((l) => l.includes(ref)); return i >= 0 ? i + 1 : decl > 0 ? decl : undefined; },
        });
    }

    let skippedProjects = 0;
    const projects = join(config, 'projects');
    let dirs: string[] = [];
    // No projects folder: no memory to check.
    try { dirs = readdirSync(projects); } catch { dirs = []; }
    for (const d of dirs) {
        const memDir = join(projects, d, 'memory');
        const index = read(join(memDir, 'MEMORY.md'));
        if (index === undefined) continue;
        const project = decodeProject(d);
        if (project === undefined || !existsSync(project)) { skippedProjects++; continue; }
        // Its parent too: a note in one project names a sibling as `makarasty-claude/tools/...`.
        const bases = [project, dirname(project), config, home];
        add(join(memDir, 'MEMORY.md'), bases, [project, repo], project);
        for (const m of index.matchAll(LINK_RE)) {
            const target = m[1] ?? '';
            if (isMemoryFile(target)) add(join(memDir, target), bases, [project, repo], project);
        }
    }
    return { sources, skippedProjects };
}

// A MEMORY.md link to a file that is gone is itself a dead reference (only the files that exist are loaded above).
function deadMemoryLinks(sources: readonly Source[]): Dead[] {
    const out: Dead[] = [];
    for (const s of sources.filter((x) => basename(x.file) === 'MEMORY.md')) {
        s.text.split('\n').forEach((line, i) => {
            for (const m of line.matchAll(LINK_RE)) {
                const t = m[1] ?? '';
                if (isMemoryFile(t) && !existsSync(join(dirname(s.file), t))) out.push({ file: s.file, line: i + 1, ref: t, ...(s.project === undefined ? {} : { project: s.project }) });
            }
        });
    }
    return out;
}

export interface Report { readonly at: number; readonly sources: number; readonly refs: number; readonly skippedProjects: number; readonly dead: readonly Dead[] }

export async function run(repo: string, config: string, home: string, now: number): Promise<Report> {
    const { sources, skippedProjects } = await gatherSources(repo, config, home);
    const { dead, refs } = findDead(sources, (s) => realDisk(s.roots ?? [], home));
    return { at: now, sources: sources.length, refs, skippedProjects, dead: [...dead, ...deadMemoryLinks(sources)] };
}

export function format(r: Report): string {
    const tail = `${r.refs} checked in ${r.sources} texts, ${r.skippedProjects} projects with no folder left out`;
    if (r.dead.length === 0) return `no dead references (${tail})`;
    const byFile = new Map<string, Dead[]>();
    for (const d of r.dead) { const l = byFile.get(d.file); if (l === undefined) byFile.set(d.file, [d]); else l.push(d); }
    const lines = [`${r.dead.length} dead references in ${byFile.size} files (${tail})`];
    for (const [file, list] of byFile) {
        lines.push(file);
        for (const d of list.sort((a, b) => a.line - b.line)) lines.push(`  ${d.line}: ${d.ref}${d.hint === undefined ? '' : `  (${d.hint})`}`);
    }
    return lines.join('\n');
}

// ---- selftest: the three real cases of 2026-12-11 as fixtures

function selftest(): void {
    const present = new Set(['/repo/docs/PROTOCOL.md', '/repo/tools/skills/handoff/compact-old.mts', '/repo/tools/hooks', '/repo/docs', '/home/.claude/makarasty/stack.md'].map(norm));
    const scripts = ['/repo/tools/skills/handoff/compact-old.mts', '/repo/scripts/fleet.sh', '/repo/frontend/src/lib/format.ts'];
    const disk: Disk = {
        home: '/home',
        exists: (p) => present.has(norm(p)),
        named: (n) => scripts.filter((s) => basename(s).toLowerCase() === n),
        stemmed: (s) => scripts.filter((x) => basename(x, extname(x)).toLowerCase() === s),
    };
    const diskFor = (): Disk => disk;
    const owner = { bases: ['/home/.claude', '/home', '/repo'] };
    const plugin = { bases: ['/repo', '/repo/tools'] };
    const answers = 'After a handoff, the new chat archives the old chat, compacts it (compact-old.mjs) and unarchives it, no question';
    const findings = 'recorded (docs/FINDINGS-OPEN.md, else ~/.claude/makarasty/findings/<project>.md) or handed; see docs/PROTOCOL.md and `tools/skills/handoff/compact-old.mts`';
    const drift = 'Kaguya: the in-hook judge decides at the end of a turn; her tool lives in `docs/PROTOCOL.md` and ~/.claude/makarasty/stack.md';
    const { dead } = findDead([
        { file: 'answers.md', text: answers, ...owner },
        { file: 'gates.ts', text: findings, ...plugin, relRoots: ['tools', 'hooks'] },
        { file: 'gates2.ts', text: 'write it to `docs/FINDINGS-OPEN.md` if the repo has one, else ~/.claude/makarasty/stack.md; also tools/skills/gone/x.mts', ...plugin },
        { file: 'CLAUDE.md', text: 'read docs/GONE.md', ...plugin },
        { file: 'kaguya-vision-advisor.md', text: drift, ...owner },
    ], diskFor);
    assert.deepEqual(dead.map((d) => `${d.file}:${d.line}:${d.ref}`), ['answers.md:1:compact-old.mjs', 'gates2.ts:1:tools/skills/gone/x.mts', 'CLAUDE.md:1:docs/GONE.md'], 'a dead script name and a dead plugin path are caught; a project-relative path in a session text, or one offered with "else", is not');
    assert.match(dead[0]?.hint ?? '', /compact-old\.mts/u, 'a renamed script shows what exists now');
    assert.equal(dead.some((d) => d.file === 'kaguya-vision-advisor.md'), false, 'a mechanics drift with live paths is not a path error: not caught');

    const noise = 'https://example.com/a/b.md and/or yes/no 2026/11 notify/inbox USERPROFILE/.x/y.json .mjs/.js `src/<id>/x.md` ${HOME}/x.md hooks/*.mts D:\\nowhere\\x C:\\Program Files (x86)\\Nope\\a.exe';
    assert.deepEqual(findDead([{ file: 'n.md', text: noise, ...plugin }], diskFor).dead.map((d) => d.ref), ['D:\\nowhere\\x', 'C:\\Program Files (x86)\\Nope\\a.exe'], 'URLs, words with a slash, placeholders and wildcards are no references');
    assert.deepEqual(refsIn('see ~/.claude/a.md:12, and `scripts/fleet.sh`.').map((r) => r.ref), ['~/.claude/a.md', 'scripts/fleet.sh'], 'a line number and trailing punctuation are cut');
    const memory = { bases: ['/proj'], roots: ['/repo'] };
    assert.deepEqual(findDead([{ file: 'm.md', text: '`lib/format.ts` and `lib/gone.ts`', ...memory }], diskFor).dead.map((d) => d.ref), ['lib/gone.ts'], 'a project note may write the tail of a path');
    const away = 'the key is ~/.ssh/deploy_key on the server\nна сервере лежит /root/a.sh и D:\\gone\\x\nVPS: C:\\wt\\y\ndocker container keeps D:\\gone\\z\nand D:\\gone\\real';
    assert.deepEqual(findDead([{ file: 'r.md', text: away, ...plugin }], diskFor).dead.map((d) => d.ref), ['D:\\gone\\real'], 'a path on a line that says server, remote, VPS, ssh or docker container lives on another machine');
    const built = '`frontend/dist/app.js` `coverage/index.html` D:\\x\\node_modules\\a `.vite/deps/vue.js` D:\\x\\distant';
    assert.deepEqual(findDead([{ file: 'b.md', text: built, ...plugin }], diskFor).dead.map((d) => d.ref), ['D:\\x\\distant'], 'build output is no stale reference');
    assert.equal(findDead([{ file: 'p.md', text: 'x D:\\gone\\q', ...plugin, project: 'C:\\p' }], diskFor).dead[0]?.project, 'C:\\p', 'a dead reference of a project memory carries its project');
    assert.equal(decodeProject('C--Users-mky--claude-x', (d) => ({ 'C:\\': ['Users'], 'C:\\Users': ['mky'], 'C:\\Users\\mky': ['.claude', 'mky-b'], 'C:\\Users\\mky\\.claude': ['x'] })[d] ?? []), 'C:\\Users\\mky\\.claude\\x', 'a project folder name decodes through the real folders');
    console.log('links.mts selftest done');
}

async function main(argv: readonly string[]): Promise<void> {
    if (argv.includes('--selftest')) { selftest(); return; }
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const cfg = process.env['CLAUDE_CONFIG_DIR'];
    const home = homedir();
    const config = filled(cfg) ? cfg : join(home, '.claude');
    const report = await run(repo, config, home, Date.now());
    const w = argv.indexOf('--write');
    const target = w >= 0 ? argv[w + 1] : undefined;
    if (filled(target)) { mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, JSON.stringify(report)); }
    console.log(argv.includes('--json') ? JSON.stringify(report) : format(report));
    if (report.dead.length > 0) process.exitCode = 1;
}

const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) await main(process.argv.slice(2));
