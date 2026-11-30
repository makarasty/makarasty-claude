#!/usr/bin/env node
// Catalogue of visual defect kinds: each kind names a detector and, when one exists,
// the walk.jsonl field that implements it. Complaints add to it so the next walk sweeps for them.
import { randomBytes } from 'node:crypto';
import {
    closeSync,
    copyFileSync,
    existsSync,
    fsyncSync,
    mkdirSync,
    openSync,
    readFileSync,
    renameSync,
    statSync,
    unlinkSync,
    writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const DETECTOR_KINDS: string[] = ['COVERED', 'PROBE', 'FILM', 'HOVER', 'CLICK', 'PIXEL', 'JUDGE', 'NO'];

const USAGE = `usage: node catalogue.mjs <command> [--file <catalogue.json>] [--seed <kinds.json>] ...
  init [--from <old.json>]     create the catalogue from the seed, optionally importing an old file
  find <words...>              top 5 kinds matching the words
  add --title <t> --category <c> --kind <${DETECTOR_KINDS.join('|')}> --spec <s>
      [--impl <field>] [--judge <line>] [--quote <q>] [--project <name>]
  hit <id> [--quote <q>] [--project <name>]   one more complaint about a kind
  impl <id> <field|->          set the implementing walk.jsonl field ('-' clears it)
  judge-lines                  kinds a judge must look for by eye, one line each
  stats                        counts per detector kind
  sweep <walkDir> <id|field>   routes of a walk where that detector fires
  show <id>                    one entry as JSON`;

const OPTIONS = {
    file: { type: 'string' },
    seed: { type: 'string' },
    from: { type: 'string' },
    title: { type: 'string' },
    category: { type: 'string' },
    kind: { type: 'string' },
    spec: { type: 'string' },
    impl: { type: 'string' },
    judge: { type: 'string' },
    quote: { type: 'string' },
    project: { type: 'string' },
} as const;

interface Opts {
    file?: string | undefined;
    seed?: string | undefined;
    from?: string | undefined;
    title?: string | undefined;
    category?: string | undefined;
    kind?: string | undefined;
    spec?: string | undefined;
    impl?: string | undefined;
    judge?: string | undefined;
    quote?: string | undefined;
    project?: string | undefined;
}

interface Ctx {
    file: string;
    seed: string;
}

export interface Evidence {
    complaints?: number | undefined;
    // An imported entry counts chats, not complaints.
    chats?: number | undefined;
    projects?: string[] | undefined;
    first?: string | null | undefined;
    last?: string | null | undefined;
}

/** One defect kind. A catalogue file edited by hand or imported from an older shape can lack the optional fields. */
export interface Kind {
    id: string;
    title: string;
    category?: string | undefined;
    evidence?: Evidence | undefined;
    quotes?: string[] | undefined;
    detector?: { kind?: string | undefined; spec?: string | undefined } | undefined;
    impl?: string | null | undefined;
    judge?: string | null | undefined;
}

export interface Catalogue {
    version?: number;
    kinds: Kind[];
}

interface OldCatalogue {
    entries: Kind[];
}

class CliError extends Error {
    code: number;
    constructor(message: string, code: number) {
        super(message);
        this.code = code;
    }
}

const usageError = (message: string): CliError => new CliError(`${message}\n${USAGE}`, 2);

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A property of an object or array; anything else has none. */
const prop = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const isKindList = (v: unknown): v is Kind[] => Array.isArray(v) && v.every(isPlain);

export function defaultCataloguePath(env: NodeJS.ProcessEnv = process.env): string {
    const dir = env['CLAUDE_CONFIG_DIR'];
    return join(dir === undefined || dir === '' ? join(homedir(), '.claude') : dir, 'makarasty', 'visual-catalogue.json');
}

export function today(now = new Date()): string {
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function tokenize(text: string | null | undefined): string[] {
    return (text ?? '')
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter((w) => w.length >= 3);
}

// Title words weigh 3x; every other field counts once per query word it contains.
export function rank(kinds: readonly Kind[], words: readonly string[]): Kind[] {
    const query = new Set(words.flatMap(tokenize));
    const scored = kinds.map((k) => {
        const titleWords = new Set(tokenize(k.title));
        const otherWords = new Set([k.category, k.detector?.spec, k.judge, ...(k.quotes ?? [])].flatMap(tokenize));
        let score = 0;
        for (const w of query) {
            if (titleWords.has(w)) score += 3;
            if (otherWords.has(w)) score += 1;
        }
        return { kind: k, score };
    });
    return scored
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((s) => s.kind);
}

export function nextId(kinds: readonly Kind[]): string {
    const max = kinds.reduce((m, k) => {
        const n = /^V(\d+)$/u.exec(k.id);
        return n ? Math.max(m, Number(n[1])) : m;
    }, 0);
    return `V${String(max + 1).padStart(2, '0')}`;
}

export function freshEvidence(): Evidence {
    return { complaints: 0, projects: [], first: null, last: null };
}

function readJson(path: string, what: string): unknown {
    let text: string;
    try {
        text = readFileSync(path, 'utf8');
    } catch {
        throw new CliError(`cannot read ${what}: ${path}`, 1);
    }
    try {
        const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/u, ''));
        return parsed;
    } catch {
        throw new CliError(`${what} is not valid JSON: ${path}`, 1);
    }
}

// The tmp name is unique per writer and the previous file is kept as .bak, so a crash or a bad write loses nothing.
export function writeAtomic(path: string, data: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
        const fd = openSync(tmp, 'w');
        try {
            writeSync(fd, `${JSON.stringify(data, null, 2)}\n`);
            fsyncSync(fd);
        } finally {
            closeSync(fd);
        }
        if (existsSync(path)) copyFileSync(path, `${path}.bak`);
        renameSync(tmp, path);
    } catch (e) {
        try {
            unlinkSync(tmp);
        } catch {
            // the tmp file was never created or is already gone
        }
        throw e;
    }
}

const LOCK_TRIES = 100;
const LOCK_WAIT_MS = 50;
const LOCK_STALE_MS = 30_000;

const sleep = (ms: number): 'ok' | 'not-equal' | 'timed-out' => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function takeOverStale(lock: string): void {
    try {
        if (Date.now() - statSync(lock).mtimeMs <= LOCK_STALE_MS) return;
        // Rename is atomic: of several waiters that find the same stale lock, one wins and the rest see ENOENT.
        const gone = `${lock}.stale.${process.pid}.${randomBytes(4).toString('hex')}`;
        renameSync(lock, gone);
        unlinkSync(gone);
    } catch {
        // another waiter already took it over or the holder released it
    }
}

/** Runs fn while holding <file>.lock, so load-modify-write cycles from parallel chats do not interleave. */
export function withLock<T>(file: string, fn: () => T): T {
    const lock = `${file}.lock`;
    mkdirSync(dirname(file), { recursive: true });
    let fd: number | null = null;
    for (let i = 0; fd === null; i++) {
        try {
            fd = openSync(lock, 'wx');
        } catch (e) {
            if (!(e instanceof Error && 'code' in e && e.code === 'EEXIST')) throw e;
            if (i >= LOCK_TRIES) {
                throw new CliError(`catalogue is locked by another run: ${lock}\nif no run is active, delete that file`, 1);
            }
            takeOverStale(lock);
            sleep(LOCK_WAIT_MS);
        }
    }
    try {
        return fn();
    } finally {
        closeSync(fd);
        try {
            unlinkSync(lock);
        } catch {
            // taken over as stale while this run was still going
        }
    }
}

/** Re-reads the catalogue inside the lock, lets fn change it and return the output, then writes it back. */
function mutate<T>(ctx: Ctx, fn: (cat: Catalogue) => T): T {
    return withLock(ctx.file, () => {
        const cat = load(ctx.file);
        const out = fn(cat);
        writeAtomic(ctx.file, cat);
        return out;
    });
}

function loadSeedKinds(seedPath: string): Kind[] {
    const seed = readJson(seedPath, 'seed');
    const kinds = prop(seed, 'kinds');
    if (!isKindList(kinds)) throw new CliError(`seed has no kinds array: ${seedPath}`, 1);
    return kinds;
}

export function buildFromSeed(seedKinds: readonly Kind[]): Catalogue {
    return {
        version: 1,
        kinds: seedKinds.map((s) => ({
            id: s.id,
            title: s.title,
            category: s.category,
            evidence: freshEvidence(),
            quotes: [],
            detector: s.detector,
            impl: s.impl ?? null,
            judge: s.judge ?? null,
        })),
    };
}

// The old entry's own fields win; the seed only fills impl and judge when it lacks them.
export function mergeOld(old: OldCatalogue, seedKinds: readonly Kind[]): Catalogue {
    const seedById = new Map(seedKinds.map((s) => [s.id, s]));
    const kinds = old.entries.map((e) => {
        const s = seedById.get(e.id);
        const merged: Kind = { ...e };
        if (!('impl' in e)) merged.impl = s?.impl ?? null;
        if (!('judge' in e)) merged.judge = s?.judge ?? null;
        return merged;
    });
    const have = new Set(kinds.map((k) => k.id));
    const added = buildFromSeed(seedKinds.filter((s) => !have.has(s.id))).kinds;
    return { version: 1, kinds: [...kinds, ...added] };
}

function scriptPath(): string {
    return fileURLToPath(import.meta.url);
}

function load(path: string): Catalogue {
    if (!existsSync(path)) {
        throw new CliError(`no catalogue at ${path}\nrun: node ${scriptPath()} init`, 1);
    }
    const cat = readJson(path, 'catalogue');
    const kinds = prop(cat, 'kinds');
    if (!isKindList(kinds)) throw new CliError(`catalogue has no kinds array: ${path}`, 1);

    return { ...(isPlain(cat) ? cat : {}), kinds };
}

function findKind(cat: Catalogue, id: string): Kind {
    const kind = cat.kinds.find((k) => k.id === id);
    if (!kind) throw new CliError(`no kind ${id}`, 1);
    return kind;
}

const implCell = (k: Kind): string => k.impl ?? '-';

function cmdInit(opts: Opts, ctx: Ctx): string {
    return withLock(ctx.file, () => initLocked(opts, ctx));
}

function initLocked(opts: Opts, ctx: Ctx): string {
    if (existsSync(ctx.file)) return `catalogue already exists, unchanged: ${ctx.file}`;
    const seedKinds = loadSeedKinds(ctx.seed);
    let cat: Catalogue;
    if (opts.from !== undefined && opts.from !== '') {
        const old = readJson(opts.from, 'old catalogue');
        const entries = prop(old, 'entries');
        if (!isKindList(entries)) throw new CliError(`old catalogue has no entries array: ${opts.from}`, 1);
        cat = mergeOld({ entries }, seedKinds);
    } else {
        cat = buildFromSeed(seedKinds);
    }
    writeAtomic(ctx.file, cat);
    return `${cat.kinds.length} kinds, ${cat.kinds.filter((k) => k.impl !== undefined && k.impl !== null && k.impl !== '').length} with a working detector`;
}

function cmdFind(words: readonly string[], ctx: Ctx): string {
    if (words.length === 0) throw usageError('find needs at least one word');
    const hits = rank(load(ctx.file).kinds, words).slice(0, 5);
    if (hits.length === 0) return 'no match';
    return hits.map((k) => `${k.id}  ${k.detector?.kind}  ${implCell(k)}  ${k.title}`).join('\n');
}

function cmdAdd(opts: Opts, ctx: Ctx): string {
    const { title, category, kind, spec } = opts;
    if (title === undefined || title === '') throw usageError('add needs --title');
    if (category === undefined || category === '') throw usageError('add needs --category');
    if (kind === undefined || kind === '') throw usageError('add needs --kind');
    if (spec === undefined || spec === '') throw usageError('add needs --spec');
    if (!DETECTOR_KINDS.includes(kind)) {
        throw usageError(`--kind must be one of ${DETECTOR_KINDS.join(', ')}`);
    }
    return mutate(ctx, (cat) => {
        const id = nextId(cat.kinds);
        const day = today();
        cat.kinds.push({
            id,
            title,
            category,
            evidence: { complaints: 1, projects: opts.project !== undefined && opts.project !== '' ? [opts.project] : [], first: day, last: day },
            quotes: opts.quote !== undefined && opts.quote !== '' ? [opts.quote] : [],
            detector: { kind, spec },
            impl: opts.impl !== undefined && opts.impl !== '' && opts.impl !== '-' ? opts.impl : null,
            judge: opts.judge ?? null,
        });
        return id;
    });
}

function cmdHit(id: string | undefined, opts: Opts, ctx: Ctx): string {
    if (id === undefined || id === '') throw usageError('hit needs an id');
    return mutate(ctx, (cat) => {
        const kind = findKind(cat, id);
        const ev = (kind.evidence ??= freshEvidence());
        // An imported entry counts chats, not complaints: start from that so its history is not reset.
        ev.complaints = (ev.complaints ?? ev.chats ?? 0) + 1;
        ev.first ??= today();
        ev.last = today();
        const projects = (ev.projects ??= []);
        if (opts.project !== undefined && opts.project !== '' && !projects.includes(opts.project)) projects.push(opts.project);
        const quotes = (kind.quotes ??= []);
        if (opts.quote !== undefined && opts.quote !== '' && !quotes.includes(opts.quote)) quotes.push(opts.quote);
        return `${id}: ${ev.complaints} complaints`;
    });
}

function cmdImpl(id: string | undefined, field: string | undefined, ctx: Ctx): string {
    if (id === undefined || id === '' || field === undefined || field === '') throw usageError('impl needs an id and a field');
    return mutate(ctx, (cat) => {
        const kind = findKind(cat, id);
        kind.impl = field === '-' ? null : field;
        return `${id}  ${implCell(kind)}`;
    });
}

// A judge sees stills: the wide, dark and narrow shots, click shots and, in a --film run, three load frames. A FILM kind
// with no detector is judged on those frames only; data (NO) kinds are not theirs.
const STILL_ALWAYS = new Set(['JUDGE', 'PIXEL']);
const STILL_WITHOUT_IMPL = new Set(['PROBE', 'CLICK', 'HOVER', 'FILM']);

function cmdJudgeLines(ctx: Ctx): string {
    let kinds: Kind[];
    if (existsSync(ctx.file)) {
        kinds = load(ctx.file).kinds;
    } else {
        // A first walk has no personal catalogue yet; the shipped seed is enough for the judge brief.
        kinds = loadSeedKinds(ctx.seed);
        process.stderr.write(`no personal catalogue yet, using the shipped kinds; run: node ${scriptPath()} init\n`);
    }
    const has = (s: string | null | undefined): s is string => s !== undefined && s !== null && s !== '';
    return kinds
        .filter((k) => {
            const dk = k.detector?.kind;
            return (dk !== undefined && STILL_ALWAYS.has(dk)) || (!has(k.impl) && dk !== undefined && STILL_WITHOUT_IMPL.has(dk));
        })
        .map((k) => `${k.id}${k.detector?.kind === 'FILM' ? ' (film frames only)' : ''} ${k.title}: ${(has(k.judge) ? k.judge : (k.detector?.spec ?? '')).slice(0, 240)}`)
        .join('\n');
}

function cmdStats(ctx: Ctx): string {
    const kinds = load(ctx.file).kinds;
    const hasImpl = (k: Kind): boolean => k.impl !== undefined && k.impl !== null && k.impl !== '';
    const rows: Array<Array<string | number>> = [['kind', 'total', 'with impl', 'without impl']];
    for (const name of DETECTOR_KINDS) {
        const of = kinds.filter((k) => k.detector?.kind === name);
        if (of.length === 0) continue;
        const withImpl = of.filter(hasImpl).length;
        rows.push([name, of.length, withImpl, of.length - withImpl]);
    }
    const withImpl = kinds.filter(hasImpl).length;
    rows.push(['all', kinds.length, withImpl, kinds.length - withImpl]);
    const width = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)));
    return rows.map((r) => r.map((c, i) => String(c).padEnd(width[i] ?? 0)).join('  ').trimEnd()).join('\n');
}

// A field "fires" when it holds a candidate; these need a threshold or a flag rather than plain non-emptiness.
const atLeast = (v: unknown, min: number): boolean => typeof v === 'number' && v >= min;
const FIRES: Record<string, (v: unknown) => boolean> = {
    'clicks.opening': (v) => prop(v, 'animated') === false,
    'clicks.moved': (v) => {
        const moved = prop(v, 'moved');
        const widthChange = prop(v, 'widthChange');
        return isPlain(v) && ((Array.isArray(moved) && moved.length > 0) || (typeof widthChange === 'number' && Math.abs(widthChange) > 1));
    },
    'clicks.dialog': (v) => isPlain(v) && ['cut', 'closeOutside', 'textClose', 'noClose', 'blackScrim'].some((k) => Boolean(v[k])),
    'clicks.layers': (v) => Array.isArray(v) && v.some((l: unknown) => Boolean(prop(l, 'cut')) || Boolean(prop(l, 'covered'))),
    'clicks.dead': (v) => v === true,
    'film.cls': (v) => atLeast(v, 0.1),
    'film.blankMs': (v) => atLeast(v, 300),
    'film.waves': (v) => typeof v === 'number' && v > 2,
};
const nonEmpty = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : isPlain(v) ? Object.values(v).some(nonEmpty) : typeof v === 'number' ? v > 0 : Boolean(v));

export interface SweepHit {
    route: string;
    where: unknown[];
    evidence: string;
}

/** Routes of a walk where the field fires, with the evidence: the whole-app check for one defect kind. */
export function sweepRows(rows: ReadonlyArray<Record<string, unknown>>, field: string): SweepHit[] {
    const [head = '', ...rest] = field.split('.');
    const fires = FIRES[field] ?? nonEmpty;
    const pick = (obj: unknown): unknown => rest.reduce<unknown>((o, k) => (o == null ? o : prop(o, k)), obj);
    const hits: SweepHit[] = [];
    for (const r of rows) {
        let found: Array<[unknown, unknown]> = [];
        if (head === 'probes')
            found = [['wide', r['probes']], ['dark', r['probesDark']], ['narrow', r['probesNarrow']]]
                .filter(([, p]) => Boolean(p) && fires(pick(p)))
                .map(([w, p]): [unknown, unknown] => [w, pick(p)]);
        else if (head === 'clicks' || head === 'hover') {
            const list: unknown = r[head];
            found = (Array.isArray(list) ? list : []).filter((c: unknown) => fires(pick(c))).map((c: unknown): [unknown, unknown] => [prop(c, 'name'), rest.length > 0 ? pick(c) : c]);
        } else if (fires(rest.length > 0 ? pick(r[head]) : r[head])) found = [[head, rest.length > 0 ? pick(r[head]) : r[head]]];
        const first = found[0];
        if (first !== undefined) hits.push({ route: String(r['route']), where: found.map(([w]) => w), evidence: JSON.stringify(first[1]).slice(0, 200) });
    }
    return hits;
}

function cmdSweep(dir: string | undefined, what: string | undefined, ctx: Ctx): string {
    if (dir === undefined || dir === '' || what === undefined || what === '') throw usageError('sweep needs a walk folder and a kind id or field');
    const field = /^V\d+$/iu.test(what) ? findKind(load(ctx.file), what.toUpperCase()).impl : what;
    if (field === undefined || field === null || field === '') throw new CliError(`${what} has no detector yet (impl is empty): write one first, then set it with impl.`, 1);
    const jsonl = join(resolve(dir), 'walk.jsonl');
    if (!existsSync(jsonl)) throw new CliError(`no walk.jsonl in ${dir}`, 1);
    const rows = readFileSync(jsonl, 'utf8')
        .replace(/^\uFEFF/u, '')
        .split('\n')
        .filter(Boolean)
        .map((l): Plain => {
            const row: unknown = JSON.parse(l);
            return isPlain(row) ? row : {};
        });
    const hits = sweepRows(rows, field);
    return [`${what} ${field}: ${hits.length} of ${rows.length} routes`, ...hits.map((h) => `${h.route}  [${h.where.join(',')}]  ${h.evidence}`)].join('\n');
}

export function run(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): string {
    const [command, ...rest] = argv;
    if (command === undefined || command === '') throw usageError('missing command');
    let parsed;
    try {
        parsed = parseArgs({ args: rest, options: OPTIONS, allowPositionals: true, strict: true });
    } catch (e) {
        throw usageError(e instanceof Error ? e.message : String(e));
    }
    const { values: opts, positionals } = parsed;
    const ctx: Ctx = {
        file: resolve(opts.file ?? defaultCataloguePath(env)),
        seed: resolve(opts.seed ?? join(dirname(scriptPath()), 'kinds.json')),
    };
    switch (command) {
        case 'init':
            return cmdInit(opts, ctx);
        case 'find':
            return cmdFind(positionals, ctx);
        case 'add':
            return cmdAdd(opts, ctx);
        case 'hit':
            return cmdHit(positionals[0], opts, ctx);
        case 'impl':
            return cmdImpl(positionals[0], positionals[1], ctx);
        case 'judge-lines':
            return cmdJudgeLines(ctx);
        case 'stats':
            return cmdStats(ctx);
        case 'sweep':
            return cmdSweep(positionals[0], positionals[1], ctx);
        case 'show': {
            const id = positionals[0];
            if (id === undefined || id === '') throw usageError('show needs an id');
            return JSON.stringify(findKind(load(ctx.file), id), null, 2);
        }
        default:
            throw usageError(`unknown command: ${command}`);
    }
}

const argv1 = process.argv[1];
if (argv1 !== undefined && argv1 !== '' && import.meta.url === pathToFileURL(resolve(argv1)).href) {
    try {
        const out = run(process.argv.slice(2));
        if (out) process.stdout.write(`${out}\n`);
    } catch (e) {
        if (!(e instanceof CliError)) throw e;
        process.stderr.write(`${e.message}\n`);
        process.exit(e.code);
    }
}
