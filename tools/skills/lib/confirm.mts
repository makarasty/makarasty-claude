#!/usr/bin/env node
// confirm.mts - consent for deletes: the script reads what the person answered, the model only relays it.
//
//   node confirm.mts plan <tool> <items.json | ->   write the plan, print the numbered list
//        items: [{id, what, bytes (number|null), how: 'undo'|'forever', note?, held?, byName?}]; held = why it cannot be chosen;
//        byName = "все" / "все кроме" skip it, only its own number picks it (games, programs, personal files)
//   node confirm.mts groups <tool> <groups.json | ->  fix the options of the multiSelect question: [{label, nums}], print each label with its items;
//        select then reads the ticked labels (a typed "1 3" / "все" still works), so nobody types item numbers into "Other"
//   node confirm.mts verdicts <tool> <verdicts.json | ->  record a judge's verdict per item: [{id, verdict: keep|junk|work|unsure, confidence 0-100, reason}];
//        a junk verdict of AUTO_MIN or more on an undoable item is marked auto; prints AUTO / ASK / KEEP blocks
//   node confirm.mts autogrant <tool>               grant the auto items with no question (2026-12-11, owner: clear junk is not asked about); print GRANTED: <ids>
//   node confirm.mts select <tool>                  read the person's answer after the list: print what it chose and GRANTED: <ids>
//   node confirm.mts grant <tool>                   the older second step: an answer equal to an ASK label after select; print GRANTED: <ids>
//   node confirm.mts --selftest
// A plan carries a scope (prune: its repo's git dir, or 'all'; cleanup: 'machine'); check refuses a grant made under another one.
// Exit 2 with a one-line reason when there is no answer, the answer is not a valid selection, or nothing was confirmed.
// tool: cleanup | prune-trash | prune-empty (any [\w-]+ name works).
//
// The person's answer is read from this chat's transcript (<config>/projects/*/<session id>.jsonl): an AskUserQuestion answer
// (toolUseResult.answers) or a typed message (not a compact summary, meta record or tool result), main thread only, recorded after the step
// before it. A bare "да" is no selection, except on a list of one. The numbers are the grant: the list already says per
// item whether it can be restored, and asking again for the same choice only asked twice (11-17 audit: 2-3 asks per batch
// over 17 prune and cleanup runs, the owner's most repeated delete confirmation).
// The calling script (machine.mts, prune.mts) runs check(tool, ids, {scope}) before it deletes: only ids granted in the last 30 minutes
// pass, once each. Without CLAUDE_CODE_SESSION_ID (a person at their own terminal) check passes when stdin is a TTY and the person types y to the list.
// State: ${CLAUDE_CONFIG_DIR || ~/.claude}/makarasty/confirm/<session id>.<tool>.json
import assert from 'node:assert/strict';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asList, asRec, errMsg, isRec, num, parse as parseJson, str, strList } from './json.mts';
import type { Rec } from './json.mts';

const MIN = 60e3;
const TTL = 30 * MIN;
// A junk verdict at this confidence or above, on an item that goes to a bin or trash, is granted without a question.
// A permanent delete (how 'forever') is never auto: it always asks.
export const AUTO_MIN = 90;

export type How = 'undo' | 'forever';
export type Verdict = 'keep' | 'junk' | 'work' | 'unsure';
const VERDICTS: readonly string[] = ['keep', 'junk', 'work', 'unsure'];
/**
 * One line of a plan as a script hands it in. held: why it cannot be chosen; byName: "все" skips it;
 * auto: judged junk with high confidence (only on how 'undo'), granted by `autogrant` with no question; why: the judge's reason.
 */
export interface PlanItemIn {
    id: string;
    what?: string;
    bytes?: number | null;
    how: How;
    note?: string;
    held?: string;
    byName?: boolean;
    auto?: boolean;
    why?: string;
}
export interface PlanItem {
    id: string;
    what: string;
    bytes: number | null;
    how: How;
    note?: string;
    byName?: true;
    held?: string;
    n?: number;
    auto?: true;
    verdict?: Verdict;
    confidence?: number;
    why?: string;
}
export interface Plan {
    tool: string;
    scope: string;
    at: number;
    items: PlanItem[];
    sel: string[] | null;
    selAt: number | null;
    granted: string[];
    grantedAt: number | null;
    lang?: 'ru' | 'en';
    groups?: Group[];
    // ids `autogrant` granted: select and groups keep them in `granted` instead of overwriting it with the ticked ones
    autoGranted?: string[];
}
/** One option of the consent question: the ticked label stands for these item numbers (n). */
export interface Group {
    label: string;
    nums: number[];
}
/** Where the state, the transcript and the clock come from; a test sets them, a run leaves them out. */
export interface Opts {
    sid?: string | undefined;
    dir?: string;
    now?: number;
    transcript?: string;
    tail?: number;
    scope?: string | readonly string[];
    dup?: string;
    // the selftest's stand-in for the terminal: whether stdin is a TTY, and the answer to one question
    terminal?: { isTTY: boolean; ask: (question: string) => string };
}
export interface Result {
    code: number;
    out: string;
}

const config = (): string => {
    const c = process.env['CLAUDE_CONFIG_DIR'] ?? '';
    return c === '' ? join(homedir(), '.claude') : c;
};
const sidOf = (o: Opts): string => {
    const raw = (o.sid ?? process.env['CLAUDE_CODE_SESSION_ID'] ?? '').replace(/[^\w.-]/gu, '_');
    return raw === '' ? 'nosid' : raw;
};
const dirOf = (o: Opts): string => o.dir ?? join(config(), 'makarasty', 'confirm');
const fileOf = (tool: string, o: Opts): string => join(dirOf(o), `${sidOf(o)}.${tool.replace(/[^\w-]/gu, '_')}.json`);
const nowOf = (o: Opts): number => o.now ?? Date.now();

function toItem(raw: unknown): PlanItem {
    const r = asRec(raw);
    const how: How = r['how'] === 'forever' ? 'forever' : 'undo';
    const it: PlanItem = { id: str(r['id']), what: str(r['what']), bytes: typeof r['bytes'] === 'number' ? r['bytes'] : null, how };
    if (typeof r['note'] === 'string') {
        it.note = r['note'];
    }
    if (r['byName'] === true) {
        it.byName = true;
    }
    if (typeof r['held'] === 'string') {
        it.held = r['held'];
    }
    if (typeof r['n'] === 'number') {
        it.n = r['n'];
    }
    if (r['auto'] === true) {
        it.auto = true;
    }
    const v = r['verdict'];
    if (v === 'keep' || v === 'junk' || v === 'work' || v === 'unsure') {
        it.verdict = v;
    }
    if (typeof r['confidence'] === 'number') {
        it.confidence = r['confidence'];
    }
    if (typeof r['why'] === 'string') {
        it.why = r['why'];
    }
    return it;
}
function load(tool: string, o: Opts): Plan | null {
    let text = '';
    try {
        text = readFileSync(fileOf(tool, o), 'utf8');
    } catch {
        return null;
    }
    const j: unknown = parseJson(text);
    if (!isRec(j)) {
        return null;
    }
    const sel = Array.isArray(j['sel']) ? strList(j['sel']) : null;
    const plan: Plan = {
        tool: str(j['tool']),
        scope: str(j['scope']),
        at: num(j['at']),
        items: asList(j['items']).map(toItem),
        sel,
        selAt: typeof j['selAt'] === 'number' ? j['selAt'] : null,
        granted: strList(j['granted']),
        grantedAt: typeof j['grantedAt'] === 'number' ? j['grantedAt'] : null
    };
    if (Array.isArray(j['autoGranted'])) {
        plan.autoGranted = strList(j['autoGranted']);
    }
    if (j['lang'] === 'ru' || j['lang'] === 'en') {
        plan.lang = j['lang'];
    }
    if (Array.isArray(j['groups'])) {
        plan.groups = asList(j['groups']).map(asRec).map((g) => ({ label: str(g['label']), nums: asList(g['nums']).filter((x): x is number => typeof x === 'number') }));
    }
    return plan;
}
function save(tool: string, o: Opts, p: Plan): void {
    mkdirSync(dirOf(o), { recursive: true });
    const f = fileOf(tool, o);
    const t = `${f}.${process.pid}.tmp`;
    writeFileSync(t, JSON.stringify(p, null, 1));
    renameSync(t, f);
}
const fail = (msg: string): Result => ({ code: 2, out: msg });
const norm = (s: string): string => s.toLowerCase().replace(/ё/gu, 'е').replace(/\(recommended\)/gu, ' ').replace(/\s+/gu, ' ').trim();

function size(b: number | null, ru = false): string {
    if (b === null) {
        return ru ? 'размер неизвестен' : 'size unknown';
    }
    const units: readonly (readonly [string, number])[] = [['GB', 2 ** 30], ['MB', 2 ** 20], ['KB', 2 ** 10]];
    const u = units.find(([, v]) => b >= v);
    return u === undefined ? `${b} B` : `${(b / u[1]).toFixed(1)} ${u[0]}`;
}

// ---- plan -----------------------------------------------------------------------------------------------------

export function makePlan(tool: string, items: readonly PlanItemIn[] | readonly Rec[], o: Opts = {}): Plan & { lines: string[] } {
    // A repeated id is listed held (every copy): a grant is by id, so it could not tell the copies apart.
    const count = new Map<unknown, number>();
    for (const x of items) {
        const id = asRec(x)['id'];
        count.set(id, (count.get(id) ?? 0) + 1);
    }
    let n = 0;
    const list = items.map((raw): PlanItem => {
        const x = asRec(raw);
        const id = x['id'];
        if (typeof id !== 'string' || id === '') {
            throw new Error(`plan: bad id ${JSON.stringify(id)}`);
        }
        const how = x['how'];
        if (how !== 'undo' && how !== 'forever') {
            throw new Error(`plan: ${id} needs how: 'undo' or 'forever'`);
        }
        const dup = (count.get(id) ?? 0) > 1;
        const it: PlanItem = { id, what: typeof x['what'] === 'string' ? x['what'] : id, bytes: typeof x['bytes'] === 'number' ? x['bytes'] : null, how };
        const note = x['note'];
        if (typeof note === 'string' && note !== '') {
            it.note = note;
        }
        if (x['byName'] === true) {
            it.byName = true;
        }
        if (typeof x['why'] === 'string' && x['why'] !== '') {
            it.why = x['why'];
        }
        const held = dup ? (o.dup ?? 'the same id is listed twice') : x['held'];
        if (typeof held === 'string' && held !== '') {
            it.held = held;
        } else {
            it.n = ++n;
            if (x['auto'] === true && how === 'undo') {
                it.auto = true;
            }
        }
        return it;
    });
    const plan: Plan = { tool, scope: o.scope === undefined ? '' : String(o.scope), at: nowOf(o), items: list, sel: null, selAt: null, granted: [], grantedAt: null };
    save(tool, o, plan);
    const how = (i: PlanItem): string => {
        if (i.how === 'forever') {
            return `FOREVER/НАВСЕГДА${i.note === undefined ? '' : ` (${i.note})`}`;
        }
        return i.note ?? 'можно вернуть/can be restored';
    };
    const lines = [
        ...list.filter((i) => i.held === undefined).map((i) => `${i.n}. ${i.what} - ${size(i.bytes)} - ${how(i)}${i.why === undefined ? '' : ` - ${i.why}`}${i.auto === true ? ' - AUTO (judged junk, no question)' : ''} [${i.id}]`),
        ...list.filter((i) => i.held !== undefined).map((i) => `- ${i.what} - held: ${i.held}`)
    ];
    return { ...plan, lines };
}

// ---- the person's answer --------------------------------------------------------------------------------------

function transcriptOf(o: Opts): string | null {
    if (o.transcript !== undefined && o.transcript !== '') {
        return existsSync(o.transcript) ? o.transcript : null;
    }
    const sid = sidOf(o);
    const root = join(config(), 'projects');
    try {
        for (const d of readdirSync(root)) {
            const p = join(root, d, `${sid}.jsonl`);
            if (existsSync(p)) {
                return p;
            }
        }
    } catch {
        // no projects folder
    }
    return null;
}

// The last TAIL bytes of the transcript, from the first whole line: the answer asked for a moment ago is at the end, and a
// whole-file read fails past 512 MB ("Cannot create a string longer than 0x1fffffe8 characters").
// An answer more than TAIL bytes from the end is not seen (a grant is 30 minutes old at most); raise TAIL if chats write that much in that time.
const TAIL = 16 << 20;
function tailOf(f: string, tail = TAIL): string {
    const total = statSync(f).size;
    if (total <= tail) {
        return readFileSync(f, 'utf8');
    }
    const fd = openSync(f, 'r');
    const b = Buffer.alloc(tail);
    try {
        readSync(fd, b, 0, tail, total - tail);
    } finally {
        closeSync(fd);
    }
    // the cut first line goes
    return b.subarray(b.indexOf(10) + 1).toString('utf8');
}

// A message the person typed: not a compact summary, a meta or visible-only record, a tag, or a tool result.
function typed(r: Rec): string | null {
    if (r['isMeta'] === true || r['isCompactSummary'] === true || r['isVisibleInTranscriptOnly'] === true) {
        return null;
    }
    const c = asRec(r['message'])['content'];
    if (typeof c === 'string') {
        return c.trimStart().startsWith('<') ? null : c;
    }
    if (!Array.isArray(c)) {
        return null;
    }
    const parts = asList(c).map(asRec);
    if (parts.some((x) => x['type'] === 'tool_result')) {
        return null;
    }
    const t = parts.map((x) => (x['type'] === 'text' ? str(x['text']) : '')).filter((s) => s !== '' && !s.trimStart().startsWith('<')).join('\n');
    return t.trim() === '' ? null : t;
}

// The last answer the person gave after time T (ms): an AskUserQuestion answer or a typed message. Null when none.
function answerAfter(T: number, o: Opts): string | null {
    const f = transcriptOf(o);
    if (f === null) {
        return null;
    }
    let last: string | null = null;
    for (const line of tailOf(f, o.tail).split('\n')) {
        if (line.trim() === '') {
            continue;
        }
        const r = parseJson(line);
        if (!isRec(r) || r['isSidechain'] === true || r['type'] !== 'user' || !(Date.parse(str(r['timestamp'])) > T)) {
            continue;
        }
        const a = asRec(r['toolUseResult'])['answers'];
        if (isRec(a)) {
            last = Object.values(a).join('\n');
        } else {
            const m = typed(r);
            if (m !== null) {
                last = m;
            }
        }
    }
    return last;
}

// ---- select ---------------------------------------------------------------------------------------------------

const YES = new Set(['да', 'yes', 'ок', 'ok', 'давай', 'угу', 'ага', 'конечно', 'sure', 'го', 'yep']);
const NONE = new Set(['ничего', 'nothing', 'none', 'нет', 'no', 'отмена', 'cancel']);
const ALL = new Set(['все', 'all', 'everything']);
const EXC = new Set(['кроме', 'except']);
const FILL = new Set(['удали', 'удалить', 'delete', 'remove', 'номера', 'numbers', 'пункты', 'items', 'только', 'only', 'и', 'and']);
const HOWTO = 'answer with numbers: 1,3 or 1-4, все, все кроме 5, ничего';

type Answer = { none: true } | { nums: number[] } | { err: string };

// n = how many numbered items; pool = the numbers "все" covers (a byName item needs its own number).
function parseAnswer(answer: string, n: number, pool: readonly number[] = Array.from({ length: n }, (_, i) => i + 1)): Answer {
    // Text in parentheses ("(2 GB)", "(Recommended)") is a note, not an answer; every other word must be in the grammar.
    const s = norm(answer.replace(/\([^)]*\)/gu, ' '));
    const bad = { err: HOWTO };
    const out = (x: string | number): string => `${x} is not on the list (numbers 1..${n}; held items have no number)`;
    let nums: number[] = [];
    let all = false;
    let except = false;
    let none = false;
    let yes = false;
    for (const w of s.replace(/[–—]/gu, '-').replace(/[,;.!?:]+/gu, ' ').split(' ').filter(Boolean)) {
        const r = /^(\d+)-(\d+)$/u.exec(w);
        if (r?.[1] !== undefined && r[2] !== undefined) {
            const lo = Number(r[1]);
            const hi = Number(r[2]);
            if (lo < 1 || lo > hi || hi > n) {
                return { err: lo > hi ? bad.err : out(w) };
            }
            for (let i = lo; i <= hi; i++) {
                nums.push(i);
            }
        } else if (/^\d+$/u.test(w)) {
            nums.push(Number(w));
        } else if (ALL.has(w)) {
            all = true;
        } else if (EXC.has(w)) {
            except = true;
        } else if (NONE.has(w)) {
            none = true;
        } else if (YES.has(w)) {
            yes = true;
        } else if (!FILL.has(w)) {
            return bad;
        }
    }
    const picked = nums.length > 0;
    if (none) {
        return picked || all || except ? bad : { none: true };
    }
    if ((all && !except && picked) || (except && !picked)) {
        return bad;
    }
    if (!picked && !all) {
        if (!yes) {
            return bad;
        }
        // a games, programs and personal files item (byName) is never picked by a bare yes: it is out of the "все" pool
        return n === 1 && pool.includes(1) ? { nums: [1] } : { err: "a bare 'да' is not a selection: ask which numbers" };
    }
    const off = nums.find((x) => x < 1 || x > n);
    if (off !== undefined) {
        return { err: out(off) };
    }
    if (all || except) {
        nums = pool.filter((i) => !nums.includes(i));
    }
    return { nums: [...new Set(nums)].sort((a, b) => a - b) };
}

const label = (ru: boolean, how: How, nums: readonly (number | undefined)[]): string => {
    const words = how === 'undo' ? (ru ? 'Удалить с возвратом' : 'Remove, undoable') : (ru ? 'Удалить навсегда' : 'Delete forever');
    return `${words}: ${nums.join(', ')}`;
};

function restate(p: Plan, chosen: readonly PlanItem[], ru: boolean): string {
    const live = p.items.filter((i) => i.held === undefined);
    const held = p.items.filter((i) => i.held !== undefined);
    const word = (i: PlanItem): string => `${i.n}. ${i.what} - ${size(i.bytes, ru)}${i.how === 'undo' && i.note !== undefined && i.note !== '' ? ` (${i.note})` : ''}`;
    const by = (how: How): PlanItem[] => chosen.filter((i) => i.how === how);
    const L = [`${ru ? 'Выбрано' : 'Chosen'} ${chosen.length} ${ru ? 'из' : 'of'} ${live.length}:`];
    if (by('undo').length > 0) {
        L.push(`  ${ru ? 'удалю с возвратом' : 'remove, undoable'}: ${by('undo').map(word).join('; ')}`);
    }
    if (by('forever').length > 0) {
        L.push(`  ${ru ? 'удалю НАВСЕГДА (не вернуть)' : 'delete FOREVER (cannot be restored)'}: ${by('forever').map(word).join('; ')}`);
    }
    const rest = live.filter((i) => !chosen.includes(i));
    const plain = rest.filter((i) => i.byName !== true);
    const named = rest.length - plain.length;
    const keep = [
        ...(plain.length > 0 ? [plain.map((i) => `${i.n}. ${i.what}`).join(', ')] : []),
        ...(named > 0 ? [ru ? `${named} игр, программ и личных файлов (только по своему номеру)` : `${named} games, programs and personal files (only by their own number)`] : []),
        ...(held.length > 0 ? [`${ru ? 'занято' : 'held'}: ${held.map((i) => `${i.what} (${i.held})`).join(', ')}`] : [])
    ];
    if (keep.length > 0) {
        L.push(`${ru ? 'Не трогаю' : 'Not touched'}: ${keep.join('; ')}`);
    }
    return L.join('\n');
}

// ---- groups ---------------------------------------------------------------------------------------------------

// AskUserQuestion shows at most 4 options, so the chat offers groups of items by name; the ticked labels map back to item numbers here.
export function setGroups(tool: string, raw: unknown, o: Opts = {}): Result {
    const p = load(tool, o);
    if (p === null) {
        return fail(`no plan for ${tool}: run plan first`);
    }
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 4) {
        return fail('groups: a JSON array of 1 to 4 {label, nums} (AskUserQuestion shows at most 4 options)');
    }
    const live = new Map(p.items.filter((i) => i.held === undefined).map((i) => [i.n ?? 0, i]));
    const seen = new Set<string>();
    const used = new Set<number>();
    const groups: Group[] = [];
    for (const g of raw.map(asRec)) {
        const given0 = g['label'];
        const name = typeof given0 === 'string' ? given0.trim() : '';
        const given = asList(g['nums']);
        const nums = given.filter((x): x is number => typeof x === 'number');
        if (name === '' || norm(name) === '') {
            return fail('groups: every group needs a non-empty label');
        }
        if (seen.has(norm(name))) {
            return fail(`groups: the label «${name}» is used twice`);
        }
        seen.add(norm(name));
        if (!Array.isArray(g['nums']) || nums.length !== given.length) {
            return fail(`groups: «${name}» needs nums: an array of item numbers`);
        }
        for (const x of nums) {
            const it = live.get(x);
            if (it === undefined) {
                return fail(`groups: ${x} in «${name}» is not a live item number (held items have none)`);
            }
            if (used.has(x)) {
                return fail(`groups: ${x} is in two groups`);
            }
            used.add(x);
            if (it.auto === true || it.verdict === 'keep') {
                return fail(`groups: ${x} (${it.what}) is ${it.auto === true ? 'granted without a question (auto)' : 'judged keep'}: it is not offered`);
            }
            if (it.byName === true && nums.length > 1) {
                return fail(`groups: ${x} (${it.what}) is picked by name only: it sits alone in its group, not in «${name}»`);
            }
        }
        groups.push({ label: name, nums });
    }
    if (groups.filter((g) => g.nums.length === 0).length > 1) {
        return fail('groups: at most one group with nums [] ("nothing")');
    }
    // what `autogrant` granted stays granted: the question is only about the rest
    const kept = p.autoGranted ?? [];
    Object.assign(p, { groups, at: nowOf(o), sel: null, selAt: null, granted: kept, grantedAt: kept.length > 0 ? p.grantedAt : null });
    save(tool, o, p);
    const lines = groups.flatMap((g) => [g.label, `  ${g.nums.length === 0 ? '(nothing)' : g.nums.map((x) => `${x}. ${live.get(x)?.what ?? ''}`).join('; ')}`]);
    return { code: 0, out: lines.join('\n') };
}

// A multiSelect answer is the ticked labels joined with ", ", so a label may hold a comma: take the longest label the rest starts with.
// Null when the text is not made of labels alone (the person typed numbers into Other): the caller reads it as numbers.
function fromGroups(answer: string, groups: readonly Group[]): Answer | null {
    const by = groups.map((g) => ({ g, key: norm(g.label) })).sort((x, y) => y.key.length - x.key.length);
    let rest = norm(answer);
    const ticked: Group[] = [];
    while (rest !== '') {
        const head = rest;
        const hit = by.find((x) => head.startsWith(x.key));
        if (hit === undefined) {
            return null;
        }
        ticked.push(hit.g);
        rest = rest.slice(hit.key.length).replace(/^[\s,;]+/u, '');
    }
    const empty = ticked.find((g) => g.nums.length === 0);
    if (empty !== undefined) {
        return ticked.length > 1 ? { err: `ask again: «${empty.label}» was ticked together with other groups` } : { none: true };
    }
    return ticked.length === 0 ? null : { nums: [...new Set(ticked.flatMap((g) => g.nums))].sort((x, y) => x - y) };
}

export function select(tool: string, o: Opts = {}): Result {
    const p = load(tool, o);
    if (p === null) {
        return fail(`no plan for ${tool}: run plan first`);
    }
    const a = answerAfter(p.at, o);
    if (a === null) {
        return fail('no answer from the person after the list: ask them');
    }
    const ru = /[а-яё]/iu.test(a);
    const live = p.items.filter((i) => i.held === undefined);
    // "все" covers neither a byName item nor one already granted by autogrant or judged keep
    const r = (p.groups === undefined ? null : fromGroups(a, p.groups)) ?? parseAnswer(a, live.length, live.filter((i) => i.byName !== true && i.auto !== true && i.verdict !== 'keep').map((i) => i.n ?? 0));
    if ('err' in r) {
        return fail(r.err);
    }
    const chosen = 'none' in r ? [] : r.nums.map((x) => live[x - 1]).filter((i): i is PlanItem => i !== undefined);
    const ids = chosen.map((i) => i.id);
    const auto = p.autoGranted ?? [];
    const granted = [...new Set([...auto, ...ids])];
    const at = nowOf(o);
    Object.assign(p, { sel: ids, selAt: at, lang: ru ? 'ru' : 'en', granted, grantedAt: granted.length > 0 ? at : null });
    save(tool, o, p);
    if (granted.length === 0) {
        return { code: 0, out: ru ? 'ничего не выбрано, ничего не будет удалено' : 'nothing chosen, nothing will be deleted' };
    }
    const shown = [...p.items.filter((i) => auto.includes(i.id) && !ids.includes(i.id)), ...chosen];
    return { code: 0, out: `${restate(p, shown, ru)}\nGRANTED: ${granted.join(' ')}` };
}

// ---- verdicts and autogrant -----------------------------------------------------------------------------------

// A judge (a cheap agent, or the script's own rules) gives each candidate junk / keep / work (holds unfinished work) / unsure and a confidence.
// Only junk at AUTO_MIN or more on an undoable, unheld item is auto; everything else is asked about (work, unsure) or left alone (keep).
export function setVerdicts(tool: string, raw: unknown, o: Opts = {}): Result {
    const p = load(tool, o);
    if (p === null) {
        return fail(`no plan for ${tool}: run plan first`);
    }
    if (!Array.isArray(raw)) {
        return fail('verdicts: a JSON array of {id, verdict, confidence, reason}');
    }
    const seen = new Set<string>();
    for (const x of raw.map(asRec)) {
        const id = str(x['id']);
        const it = p.items.find((i) => i.id === id);
        const v = str(x['verdict']);
        const c = x['confidence'];
        if (it === undefined || it.held !== undefined) {
            return fail(`verdicts: ${id} is not a live item of this plan`);
        }
        if (seen.has(id)) {
            return fail(`verdicts: ${id} is judged twice`);
        }
        seen.add(id);
        if (!VERDICTS.includes(v) || typeof c !== 'number' || !(c >= 0 && c <= 100) || str(x['reason']).trim() === '') {
            return fail(`verdicts: ${id} needs verdict keep|junk|work|unsure, a confidence 0-100 and a one-line reason`);
        }
        Object.assign(it, { verdict: v, confidence: c, why: str(x['reason']).trim() });
        if (v === 'junk' && c >= AUTO_MIN && it.how === 'undo') {
            it.auto = true;
        } else {
            delete it.auto;
        }
    }
    // an item nobody judged is asked about, never auto: a verdict is what lets it skip the question
    for (const it of p.items) {
        if (!seen.has(it.id)) {
            delete it.auto;
        }
    }
    delete p.autoGranted;
    Object.assign(p, { granted: [], grantedAt: null, sel: null, selAt: null });
    save(tool, o, p);
    const live = p.items.filter((i) => i.held === undefined);
    const line = (i: PlanItem): string => `${i.n}. ${i.what} - ${size(i.bytes)} - ${i.verdict ?? 'not judged'}${i.confidence === undefined ? '' : ` ${i.confidence}%`}${i.why === undefined ? '' : `: ${i.why}`}${i.how === 'forever' ? ' (FOREVER)' : ''} [${i.id}]`;
    const auto = live.filter((i) => i.auto === true);
    const keep = live.filter((i) => i.auto !== true && i.verdict === 'keep');
    const ask = live.filter((i) => i.auto !== true && i.verdict !== 'keep');
    const sum = (l: readonly PlanItem[]): string => size(l.reduce((a, i) => a + (i.bytes ?? 0), 0));
    return {
        code: 0,
        out: [`AUTO ${auto.length} (${sum(auto)}, no question): run autogrant`, ...auto.map(line), `ASK ${ask.length} (${sum(ask)}): one multiSelect question`, ...ask.map(line), `KEEP ${keep.length}`, ...keep.map(line)].join('\n')
    };
}

// The owner's pick (2026-12-11): junk the judge is sure of goes to the bin without a question. A forever item is never auto (setVerdicts, makePlan).
export function autogrant(tool: string, o: Opts = {}): Result {
    const p = load(tool, o);
    if (p === null) {
        return fail(`no plan for ${tool}: run plan first`);
    }
    const items = p.items.filter((i) => i.held === undefined && i.auto === true && i.how === 'undo');
    if (items.length === 0) {
        return { code: 0, out: 'nothing is judged junk with high confidence: nothing granted without a question' };
    }
    const ids = items.map((i) => i.id);
    Object.assign(p, { autoGranted: ids, granted: [...new Set([...p.granted, ...ids])], grantedAt: nowOf(o) });
    save(tool, o, p);
    const total = items.reduce((a, i) => a + (i.bytes ?? 0), 0);
    return { code: 0, out: `Granted without a question: ${items.length} items, ${size(total)}, all undoable\n${items.map((i) => `  ${i.what} - ${size(i.bytes)}${i.why === undefined ? '' : ` - ${i.why}`}`).join('\n')}\nGRANTED: ${ids.join(' ')}` };
}

// ---- grant ----------------------------------------------------------------------------------------------------

export function grant(tool: string, o: Opts = {}): Result {
    const p = load(tool, o);
    if (p === null || p.sel === null || p.sel.length === 0) {
        return fail('nothing selected: run select first');
    }
    const a = answerAfter(p.selAt ?? 0, o);
    if (a === null) {
        return fail('no answer from the person after the ASK lines: ask them');
    }
    // One answer line must EQUAL the label: "Remove, undoable: 1, 3 - нет, отмена" or "... : 1, 3, 4" is not the label for 1, 3.
    const line = (x: string): string => norm(x).replace(/[\s.,;:!]+$/u, '');
    const lines = new Set(a.split('\n').map(line));
    const has = (l: string): boolean => lines.has(line(l));
    const chosen = p.sel.map((id) => p.items.find((i) => i.id === id)).filter((i): i is PlanItem => i !== undefined);
    const granted: string[] = [];
    for (const how of ['undo', 'forever'] as const) {
        const part = chosen.filter((i) => i.how === how);
        const nums = part.map((i) => i.n);
        if (part.length > 0 && (has(label(true, how, nums)) || has(label(false, how, nums)))) {
            granted.push(...part.map((i) => i.id));
        }
    }
    if (granted.length === 0) {
        return fail('not confirmed: nothing granted');
    }
    const no = p.sel.filter((id) => !granted.includes(id));
    Object.assign(p, { granted, grantedAt: nowOf(o), sel: [] });
    save(tool, o, p);
    return { code: 0, out: [`GRANTED: ${granted.join(' ')}`, ...(no.length > 0 ? [`NOT GRANTED: ${no.join(' ')}`] : [])].join('\n') };
}

// ---- check ----------------------------------------------------------------------------------------------------

// One line from the terminal, read synchronously; an end of input or a read error is an empty answer.
function askTty(question: string): string {
    process.stderr.write(question);
    const b = Buffer.alloc(1);
    let line = '';
    for (;;) {
        let n = 0;
        try {
            n = readSync(0, b, 0, 1, null);
        } catch (e) {
            if (isRec(e) && e['code'] === 'EAGAIN') {
                continue;
            }
            return '';
        }
        const c = b.toString('latin1');
        if (n === 0 || c === '\n') {
            return line;
        }
        line += c;
    }
}

// Called by the script that deletes, with the ids it is about to act on. Throws unless the person granted every one.
// o.scope: the scope this run acts under, a string or a list of them
export function check(tool: string, ids: readonly string[], o: Opts = {}): void {
    // Unset outside Claude: a person at their own terminal. Set but empty, or unset inside a Claude shell (CLAUDECODE / CLAUDE_CODE_ENTRYPOINT
    // are set there), is what a model does to skip the check: refused.
    const inClaude = (process.env['CLAUDECODE'] ?? '') !== '' || (process.env['CLAUDE_CODE_ENTRYPOINT'] ?? '') !== '';
    const sid = process.env['CLAUDE_CODE_SESSION_ID'];
    const noSid = o.sid === undefined || o.sid === '';
    if (noSid && (sid === '' || (inClaude && sid === undefined))) {
        throw new Error('not confirmed by the person: CLAUDE_CODE_SESSION_ID is missing or empty inside a Claude session. Do not act. Ask the person to run this from their own terminal, or with ! in the prompt');
    }
    // Unset everywhere is what `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_SESSION_ID` gives a model, and a model can
    // also open a new console window, which has a TTY. So a TTY alone is not consent: the person types y to the list (2026-12-01).
    // Git Bash's mintty has no TTY: run it from PowerShell or Windows Terminal.
    if (noSid && sid === undefined) {
        const term = o.terminal ?? { isTTY: process.stdin.isTTY, ask: askTty };
        if (!term.isTTY) {
            throw new Error('not confirmed by the person: no session id and no terminal on stdin. Do not act. Ask the person to run this from their own terminal (PowerShell or Windows Terminal), or with ! in the prompt');
        }
        if (ids.length > 0 && !/^y(es)?$/iu.test(term.ask(`${tool}: about to act on ${ids.join(' ')}. Type y to go on: `).trim())) {
            throw new Error('not confirmed by the person: the answer at the terminal was not y. Do not act');
        }
        return;
    }
    if (ids.length === 0) {
        return;
    }
    const p = load(tool, o);
    const want: readonly string[] = typeof o.scope === 'string' ? [o.scope] : (o.scope ?? ['']);
    const fresh = p !== null && p.grantedAt !== null && nowOf(o) - p.grantedAt <= TTL;
    const ok = new Set(fresh ? p.granted : []);
    if (fresh && !want.includes(p.scope)) {
        throw new Error(`not confirmed by the person: that list was made for scope "${p.scope}", this run is "${want.join('" or "')}". Do not act: show the list again from here`);
    }
    const no = ids.filter((i) => !ok.has(i));
    if (no.length > 0) {
        throw new Error(`not confirmed by the person: ${no.join(' ')}. Do not act on them: show the list from scan, ask which numbers once, run confirm.mts select`);
    }
    if (p !== null) {
        p.granted = p.granted.filter((i) => !ids.includes(i));
        // a used auto grant is spent: a later select must not hand it out again
        if (p.autoGranted !== undefined) {
            p.autoGranted = p.autoGranted.filter((i) => !ids.includes(i));
        }
        save(tool, o, p);
    }
}

// ---- selftest -------------------------------------------------------------------------------------------------

function selftest(): void {
    const tmp = mkdtempSync(join(tmpdir(), 'confirm-selftest-'));
    const saved = { ...process.env };
    const SID = 'CLAUDE_CODE_SESSION_ID';
    try {
        // outside Claude, unless a line sets them
        delete process.env[SID];
        delete process.env['CLAUDECODE'];
        delete process.env['CLAUDE_CODE_ENTRYPOINT'];
        process.env['CLAUDE_CONFIG_DIR'] = join(tmp, 'claude');
        const tr = join(tmp, 't.jsonl');
        const B = Date.parse('2026-11-09T10:00:00Z');
        const GB = 2 ** 30;
        let t = B;
        const o = (): Opts & { sid: string; dir: string; transcript: string; now: number } => ({ sid: 'S1', dir: join(tmp, 'c'), transcript: tr, now: t });
        const say = (text: unknown, at: number, extra: Rec = {}): void => {
            writeFileSync(tr, `${JSON.stringify({ type: 'user', isSidechain: false, timestamp: new Date(at).toISOString(), message: { role: 'user', content: text }, ...extra })}\n`, { flag: 'a' });
        };
        const ask = (text: string, at: number, extra: Rec = {}): void => {
            say([{ type: 'tool_result' }], at, { toolUseResult: { answers: { 'Что?': text } }, ...extra });
        };
        const items: PlanItemIn[] = [
            { id: 'a', what: 'A', bytes: 1.2 * GB, how: 'undo', note: 'to the bin' },
            { id: 'b', what: 'B', bytes: 3 * GB, how: 'forever' },
            { id: 'c', what: 'C', bytes: 0.4 * GB, how: 'undo' },
            { id: 'd', what: 'D', bytes: null, how: 'forever' },
            { id: 'e', what: 'E', bytes: 5, how: 'undo' },
            { id: 'h', what: 'H', bytes: 1, how: 'undo', held: 'a chat uses it' }
        ];
        const item = (i: number): PlanItemIn => {
            const x = items[i];
            assert.ok(x, `item ${i}`);
            return x;
        };
        const loaded = (): Plan => {
            const p = load('x', o());
            assert.ok(p, 'a saved plan');
            return p;
        };
        // One step: a fresh plan, the person answers 1 s later, the script runs 1 s after that.
        const step = (answer: string, run: 'select' | 'plan' = 'select', isTyped = false): { plan: Plan & { lines: string[] }; res: Result | null } => {
            t += 10e3;
            const plan = makePlan('x', items, o());
            if (isTyped) {
                say(answer, t + 1e3);
            } else {
                ask(answer, t + 1e3);
            }
            t += 2e3;
            return { plan, res: run === 'select' ? select('x', o()) : null };
        };
        const sel = (a: string): Result => {
            const r = step(a).res;
            assert.ok(r, 'a select result');
            return r;
        };
        const withSid = (fn: () => void): void => {
            process.env[SID] = 'S1';
            try {
                fn();
            } finally {
                delete process.env[SID];
            }
        };

        const first = step('x');
        const plan = first.plan;
        const none = first.res;
        assert.match(plan.lines[0] ?? '', /^1\. A - 1\.2 GB - to the bin \[a\]$/u);
        assert.match(plan.lines[1] ?? '', /^2\. B - 3\.0 GB - FOREVER/u);
        assert.match(plan.lines[3] ?? '', /^4\. D - size unknown/u);
        assert.equal(plan.lines.at(-1), '- H - held: a chat uses it');
        assert.equal(none?.code, 2, 'a word that is not a selection is refused');
        t += 10e3;
        makePlan('x', items, o());
        assert.match(select('x', o()).out, /no answer/u, 'nothing recorded after the list');

        for (const yes of ['да', 'Да.', 'ok', 'Давай!']) {
            const r = sel(yes);
            assert.equal(r.code, 2);
            assert.match(r.out, /not a selection/u, yes);
        }
        let r = sel('1,3');
        assert.equal(r.code, 0);
        assert.match(r.out, /Chosen 2 of 5/u);
        assert.match(r.out, /remove, undoable: 1\. A.*3\. C/u);
        assert.doesNotMatch(r.out, /FOREVER/u);
        assert.match(r.out, /\nGRANTED: a c$/u, 'the numbers are the grant: no second ask');
        assert.deepEqual(loaded().granted, ['a', 'c']);
        assert.match(r.out, /Not touched: 2\. B, 4\. D, 5\. E; held: H \(a chat uses it\)/u);
        assert.deepEqual(loaded().sel, ['a', 'c']);
        r = sel('Все кроме 2 (Recommended)');
        assert.match(r.out, /удалю с возвратом: 1\. A.*5\. E[^\n]*\n {2}удалю НАВСЕГДА \(не вернуть\): 4\. D/u);
        assert.match(r.out, /Выбрано 4 из 5/u);
        assert.match(r.out, /GRANTED: a c d e$/u);
        assert.match(r.out, /размер неизвестен/u);
        assert.match(sel('all').out, /Chosen 5 of 5/u);
        assert.deepEqual(loaded().sel, ['a', 'b', 'c', 'd', 'e']);
        assert.match(sel('1-3').out, /GRANTED: a b c$/u);
        r = sel('2, 4 (2 GB)');
        assert.equal(r.code, 0);
        assert.deepEqual(loaded().sel, ['b', 'd'], 'text in parentheses is dropped');
        for (const bad of ['#2 #4', 'Все кроме #2', '3. branch issue#7', 'удали 1 и ветку 3', 'ничего 1', 'нет, 2', 'all nothing']) {
            r = sel(bad);
            assert.equal(r.code, 2, bad);
            assert.match(r.out, /answer with numbers/u, bad);
        }
        r = sel('Да, 1 и 3');
        assert.equal(r.code, 0);
        assert.deepEqual(loaded().sel, ['a', 'c'], 'a yes-word next to a selection is filler');
        r = sel('Да, всё');
        assert.equal(r.code, 0);
        assert.equal(loaded().sel?.length, 5);
        r = sel('1,3 удоли');
        assert.equal(r.code, 2);
        assert.match(r.out, /answer with numbers/u);
        r = sel('9');
        assert.equal(r.code, 2);
        assert.match(r.out, /^9 is not on the list/u);
        r = sel('6');
        assert.equal(r.code, 2);
        assert.match(r.out, /^6 is not on the list.*held/u);
        assert.equal(sel('1-9').code, 2);
        r = sel('ничего');
        assert.equal(r.code, 0);
        assert.match(r.out, /ничего не будет удалено/u);
        r = sel('nothing');
        assert.match(r.out, /nothing will be deleted/u);
        assert.deepEqual(loaded().sel, []);
        assert.equal(sel('нет').code, 0);
        step('1,3', 'plan', true);
        r = select('x', o());
        assert.equal(r.code, 0, 'a typed message counts');
        // "все" skips byName items (2026-11-26: "Все" for caches 1-25 granted 58 of 58, game uninstalls among them)
        const own: PlanItemIn[] = items.map((x) => (x.id === 'b' || x.id === 'e' ? { ...x, byName: true } : x));
        const pick = (a: string): Result => {
            t += 10e3;
            makePlan('x', own, o());
            ask(a, t + 1e3);
            t += 2e3;
            return select('x', o());
        };
        r = pick('Все');
        assert.match(r.out, /GRANTED: a c d$/u);
        assert.match(r.out, /Выбрано 3 из 5/u);
        assert.match(r.out, /2 игр, программ и личных файлов/u);
        assert.doesNotMatch(r.out, /2\. B|5\. E/u);
        assert.match(pick('все кроме 3').out, /GRANTED: a d$/u);
        assert.match(pick('1, 2').out, /GRANTED: a b$/u, 'its own number picks a byName item');
        // a list of one: a bare yes picks it (on a longer list it picks nothing, above)
        t += 10e3;
        makePlan('x', [item(0)], o());
        ask('Да', t + 1e3);
        t += 2e3;
        r = select('x', o());
        assert.equal(r.code, 0);
        assert.match(r.out, /GRANTED: a$/u, 'one item, one yes');
        // a list of one byName item (a game, a program, a map row): a bare yes picks nothing, its own number does
        t += 10e3;
        makePlan('x', [{ ...item(0), byName: true }], o());
        ask('Да', t + 1e3);
        t += 2e3;
        r = select('x', o());
        assert.equal(r.code, 2, 'a bare yes never picks a byName item');
        assert.match(r.out, /not a selection/u);
        t += 10e3;
        makePlan('x', [{ ...item(0), byName: true }], o());
        ask('1', t + 1e3);
        t += 2e3;
        assert.match(select('x', o()).out, /GRANTED: a$/u, 'its own number picks it');
        t += 10e3;
        makePlan('x', [item(0)], o());
        ask('Да', t + 1e3);
        t += 2e3;
        assert.equal(select('x', o()).code, 0);
        withSid(() => {
            check('x', ['a'], o());
        });
        // the grant from select passes check once, and only for what was chosen
        sel('1,3');
        withSid(() => {
            check('x', ['a', 'c'], o());
            assert.throws(() => {
                check('x', ['a'], o());
            }, /not confirmed/u);
            assert.throws(() => {
                check('x', ['b'], o());
            }, /not confirmed/u);
        });

        // grant
        const go = (answer: string): Result => {
            sel('1,2');
            t += 1e3;
            ask(answer, t);
            t += 1e3;
            return grant('x', o());
        };
        r = go('да');
        assert.equal(r.code, 2);
        assert.match(r.out, /nothing granted/u);
        r = go('Нет');
        assert.equal(r.code, 2);
        r = go('Remove, undoable: 1');
        assert.equal(r.code, 0);
        assert.match(r.out, /^GRANTED: a\nNOT GRANTED: b$/u);
        assert.equal(grant('x', o()).code, 2, 'one answer grants once');
        process.env[SID] = 'S1';
        assert.throws(() => {
            check('x', ['b'], o());
        }, /not confirmed by the person: b.*confirm\.mts select/u);
        check('x', ['a'], o());
        assert.throws(() => {
            check('x', ['a'], o());
        }, /not confirmed.*a/u, 'a grant is used once');
        // a transcript longer than the tail: the answer at its end is still read (tail 4 KB, 40 KB of earlier lines)
        const big = join(tmp, 'big.jsonl');
        const ob = (): Opts => ({ ...o(), transcript: big, tail: 4096 });
        t += 10e3;
        makePlan('x', items, ob());
        writeFileSync(big, `${JSON.stringify({ type: 'assistant', pad: 'é'.repeat(20e3) })}\n${JSON.stringify({ type: 'user', isSidechain: false, timestamp: new Date(t + 1e3).toISOString(), toolUseResult: { answers: { 'Что?': '1,3' } }, message: { role: 'user', content: [{ type: 'tool_result' }] } })}\n`);
        t += 2e3;
        assert.equal(select('x', ob()).code, 0, 'an answer at the end of a transcript longer than the tail is read');
        process.env[SID] = '';
        assert.throws(() => {
            check('x', ['b'], { ...o(), sid: undefined });
        }, /missing or empty/u, 'an empty session id is no way round the grant');
        delete process.env[SID];
        for (const v of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) {
            process.env[v] = '1';
            assert.throws(() => {
                check('x', ['b'], { ...o(), sid: undefined });
            }, /missing or empty/u, `an unset session id inside Claude (${v}) is no way round the grant`);
            delete process.env[v];
        }
        r = go('Delete forever: 2\nRemove, undoable: 1, 3');
        assert.equal(r.code, 0);
        // "1, 3" is no label for 1
        assert.match(r.out, /^GRANTED: b\nNOT GRANTED: a$/u);
        r = go('Delete forever: 2 и Remove, undoable: 1');
        assert.equal(r.code, 2, 'two labels on one line are no label');
        r = go('Remove, undoable: 1, 3 - нет, не надо, отмена');
        assert.equal(r.code, 2, 'the label with more on its line');
        r = go('Удалить с возвратом: 1 (Recommended).');
        assert.equal(r.code, 0, 'the label in Russian, with the marker and a full stop');
        r = go('Да, всё');
        assert.equal(r.code, 2, 'a yes-word grants nothing; the exact label does');
        sel('1,3');
        t += 1e3;
        ask('Remove, undoable: 1, 3, 4', t);
        t += 1e3;
        assert.equal(grant('x', o()).code, 2, 'a label that runs on into more numbers is not the label');
        ask('Remove, undoable: 1, 3', t += 1e3);
        t += 1e3;
        assert.equal(grant('x', o()).out, 'GRANTED: a c');
        const g = t;
        t = g + 31 * MIN;
        assert.throws(() => {
            check('x', ['a'], { ...o(), now: g + 31 * MIN });
        }, /not confirmed/u, '31 minutes after the grant');
        t = g;
        check('x', ['c'], { ...o(), now: g + 29 * MIN });
        const at = (isTTY: boolean, answer: string) => ({ dir: join(tmp, 'c'), terminal: { isTTY, ask: () => answer } });
        assert.doesNotThrow(() => {
            check('x', ['zzz'], at(true, 'Y'));
        }, 'no session: a person at a terminal who types y');
        assert.throws(() => {
            check('x', ['zzz'], at(true, ''));
        }, /was not y/u, 'a console window a model opened has a TTY and no one to answer: refused');
        assert.throws(() => {
            check('x', ['zzz'], at(true, 'no'));
        }, /was not y/u);
        assert.throws(() => {
            check('x', ['zzz'], at(false, 'y'));
        }, /no terminal on stdin/u, 'no session and no terminal (env -u ...): refused');
        assert.throws(() => {
            check('x', ['zzz'], o());
        }, /not confirmed/u);

        // old answers and side threads do not count
        t += 10e3;
        ask('1,3', t - 5e3);
        makePlan('x', items, o());
        assert.match(select('x', o()).out, /no answer/u, 'an answer from before the list');
        say('1', t + 1e3, { isSidechain: true });
        ask('1', t + 2e3, { isSidechain: true });
        say('1', t + 3e3, { isMeta: true });
        say('<command-name>x</command-name>', t + 4e3);
        t += 5e3;
        assert.match(select('x', o()).out, /no answer/u, 'side thread, meta and tag messages');

        // a compact summary or a visible-only record quoting the ASK line is no answer; a pasted image plus text is a typed message
        sel('1,3');
        t += 1e3;
        say('This session is being continued... ASK: Remove, undoable: 1, 3', t, { isCompactSummary: true });
        say('Remove, undoable: 1, 3', t += 1e3, { isVisibleInTranscriptOnly: true });
        say([{ type: 'text', text: 'Remove, undoable: 1, 3' }, { type: 'tool_result' }], t += 1e3);
        t += 1e3;
        assert.match(grant('x', o()).out, /no answer/u, 'compact summary, visible-only record, tool_result array');
        ask('Remove, undoable: 1, 3', t += 1e3);
        say([{ type: 'image' }, { type: 'text', text: 'стоп' }], t += 1e3);
        t += 1e3;
        assert.equal(grant('x', o()).code, 2, 'a later typed "стоп" with an image is the last answer');
        say([{ type: 'image' }, { type: 'text', text: 'Remove, undoable: 1, 3' }], t += 1e3);
        t += 1e3;
        assert.equal(grant('x', o()).out, 'GRANTED: a c');

        // scope: a grant made for one list does not pass another
        t += 10e3;
        makePlan('x', items, { ...o(), scope: 'A' });
        ask('1,3', t + 1e3);
        t += 2e3;
        select('x', o());
        ask('Remove, undoable: 1, 3', t += 1e3);
        t += 1e3;
        assert.equal(grant('x', o()).out, 'GRANTED: a c');
        process.env[SID] = 'S1';
        assert.throws(() => {
            check('x', ['a'], { ...o(), scope: 'B' });
        }, /scope "A"/u);
        assert.throws(() => {
            check('x', ['a'], o());
        }, /scope "A"/u, 'no scope is a scope');
        check('x', ['a'], { ...o(), scope: ['B', 'A'] });
        delete process.env[SID];

        // groups: the ticked labels of a multiSelect question map back to item numbers
        const mk = (gs: unknown, plan2: readonly PlanItemIn[] = items): Result => {
            t += 10e3;
            makePlan('x', plan2, o());
            t += 1e3;
            return setGroups('x', gs, o());
        };
        const tick = (a: string): Result => {
            ask(a, t + 1e3);
            t += 2e3;
            return select('x', o());
        };
        const G = [{ label: 'Кэши', nums: [1, 3] }, { label: 'Кэши браузеров', nums: [4] }, { label: 'Ничего', nums: [] }, { label: 'Alpha', nums: [2] }];
        r = mk(G);
        assert.equal(r.code, 0);
        assert.equal(r.out, 'Кэши\n  1. A; 3. C\nКэши браузеров\n  4. D\nНичего\n  (nothing)\nAlpha\n  2. B');
        assert.match(tick('Кэши').out, /GRANTED: a c$/u, 'one label');
        mk(G);
        assert.match(tick('Alpha, Кэши').out, /GRANTED: a b c$/u, 'two labels');
        mk(G);
        assert.match(tick('Кэши браузеров').out, /Выбрано 1 из 5[\s\S]*GRANTED: d$/u, 'the longer label wins over the label that is its prefix');
        mk(G);
        assert.match(tick('Кэши, Кэши браузеров').out, /GRANTED: a c d$/u, 'a prefix label and the longer one together');
        mk(G);
        assert.match(tick('Alpha (Recommended)').out, /GRANTED: b$/u, 'the Recommended marker is dropped');
        mk(G);
        r = tick('Ничего');
        assert.equal(r.code, 0);
        assert.match(r.out, /ничего не будет удалено/u, 'the empty group alone: nothing');
        assert.deepEqual(loaded().sel, []);
        mk(G);
        r = tick('Ничего, Кэши');
        assert.equal(r.code, 2);
        assert.match(r.out, /^ask again: «Ничего» was ticked together with other groups$/u);
        mk(G);
        assert.match(tick('1 3').out, /GRANTED: a c$/u, 'numbers typed into Other still work on a plan with groups');
        mk(G);
        assert.match(tick('все').out, /Выбрано 5 из 5/u, '"все" still works on a plan with groups');
        mk(G);
        assert.equal(tick('Кэши и что-то ещё').code, 2, 'text that is not labels falls back to the numbers grammar');
        // an answer given before the groups were fixed does not count
        t += 10e3;
        makePlan('x', items, o());
        ask('Кэши', t + 0.5e3);
        t += 1e3;
        assert.equal(setGroups('x', G, o()).code, 0);
        t += 1e3;
        assert.match(select('x', o()).out, /no answer/u);
        assert.deepEqual(loaded().groups?.[0], { label: 'Кэши', nums: [1, 3] });
        // groups refuse: a held number, a number twice, a byName item in a bigger group, five groups, a missing plan, a bad shape
        assert.match(mk([{ label: 'H', nums: [6] }]).out, /not a live item number/u);
        assert.match(mk([{ label: 'X', nums: [1] }, { label: 'Y', nums: [1] }]).out, /1 is in two groups/u);
        assert.match(mk([{ label: 'X', nums: [1] }, { label: 'x', nums: [2] }]).out, /used twice/u);
        assert.match(mk([{ label: ' ', nums: [1] }]).out, /non-empty label/u);
        assert.match(mk([{ label: 'X', nums: [] }, { label: 'Y', nums: [] }]).out, /at most one group with nums \[\]/u);
        assert.match(mk([{ label: 'X', nums: ['1'] }]).out, /needs nums/u);
        assert.equal(mk([]).code, 2);
        assert.equal(mk({ label: 'X', nums: [1] }).code, 2);
        r = mk([1, 2, 3, 4, 5].map((n) => ({ label: `G${n}`, nums: [n] })));
        assert.equal(r.code, 2, 'five groups');
        assert.match(r.out, /1 to 4/u);
        assert.equal(mk([1, 2, 3, 4].map((n) => ({ label: `G${n}`, nums: [n] }))).code, 0, 'four groups');
        assert.equal(mk([{ label: 'X', nums: [2, 4] }], own).code, 2, 'a byName item in a two-item group');
        r = mk([{ label: 'X', nums: [2, 4] }], own);
        assert.match(r.out, /picked by name only/u);
        assert.equal(mk([{ label: 'X', nums: [2] }, { label: 'Y', nums: [1, 3, 4] }], own).code, 0, 'a byName item alone in its group');
        assert.match(tick('X').out, /GRANTED: b$/u);
        assert.equal(setGroups('nothing-here', [{ label: 'X', nums: [1] }], o()).code, 2, 'no plan');
        // a new plan drops the old groups; a plan file without groups reads and selects as before
        t += 10e3;
        makePlan('x', items, o());
        assert.equal(loaded().groups, undefined);
        assert.match(tick('1,3').out, /GRANTED: a c$/u);

        // verdicts and autogrant: sure junk is granted with no question, the rest is asked about, a forever item always asks
        const vitems: PlanItemIn[] = [
            { id: 'j1', what: 'J1', bytes: 2 * GB, how: 'undo', byName: true },
            { id: 'j2', what: 'J2', bytes: 1 * GB, how: 'undo' },
            { id: 'w1', what: 'W1', bytes: 3 * GB, how: 'undo' },
            { id: 'u1', what: 'U1', bytes: 1, how: 'undo' },
            { id: 'k1', what: 'K1', bytes: 5, how: 'undo' },
            { id: 'f1', what: 'F1', bytes: 7, how: 'forever' },
            { id: 'n1', what: 'N1', bytes: 9, how: 'undo' },
            { id: 'h1', what: 'H1', bytes: 1, how: 'undo', held: 'in use' }
        ];
        const V = [
            { id: 'j1', verdict: 'junk', confidence: 95, reason: 'build output, rebuilds' },
            { id: 'j2', verdict: 'junk', confidence: 89, reason: 'old cache, not sure' },
            { id: 'w1', verdict: 'work', confidence: 99, reason: '3 unpushed commits' },
            { id: 'u1', verdict: 'unsure', confidence: 40, reason: 'no owner found' },
            { id: 'k1', verdict: 'keep', confidence: 90, reason: 'a live chat uses it' },
            { id: 'f1', verdict: 'junk', confidence: 100, reason: 'a cache, deleted for good' }
        ];
        const mkv = (vs: unknown): Result => {
            t += 10e3;
            makePlan('x', vitems, o());
            t += 1e3;
            return setVerdicts('x', vs, o());
        };
        r = mkv(V);
        assert.equal(r.code, 0);
        assert.match(r.out, /^AUTO 1 \(2\.0 GB, no question\)/u, 'only junk at 90 or more on an undoable item is auto');
        assert.match(r.out, /ASK 5[\s\S]*KEEP 1/u);
        assert.deepEqual(loaded().items.filter((i) => i.auto === true).map((i) => i.id), ['j1'], 'a byName item is auto when judged junk; 89, work, unsure, keep, forever and not-judged are not');
        assert.deepEqual(loaded().granted, [], 'a verdict alone grants nothing');
        r = autogrant('x', o());
        assert.match(r.out, /Granted without a question: 1 items, 2\.0 GB[\s\S]*GRANTED: j1$/u);
        withSid(() => {
            check('x', ['j1'], { ...o(), scope: '' });
            assert.throws(() => {
                check('x', ['j2'], { ...o(), scope: '' });
            }, /not confirmed by the person: j2/u, 'an asked item is not granted');
        });
        assert.deepEqual(loaded().autoGranted, [], 'a used auto grant is spent');
        r = autogrant('x', o());
        // the question is about the rest; the auto item is not offered, and "все" covers neither it, a keep item nor a byName one
        r = setGroups('x', [{ label: 'Кэш', nums: [2] }], o());
        assert.equal(r.code, 0);
        assert.deepEqual(loaded().granted, ['j1'], 'groups keep the auto grant');
        assert.match(setGroups('x', [{ label: 'A', nums: [1] }], o()).out, /granted without a question/u);
        assert.match(setGroups('x', [{ label: 'K', nums: [5] }], o()).out, /judged keep/u);
        setGroups('x', [{ label: 'Кэш', nums: [2] }, { label: 'Работа', nums: [3] }, { label: 'Ничего', nums: [] }], o());
        r = tick('Работа');
        assert.match(r.out, /GRANTED: j1 w1$/u, 'the auto grant stays beside the ticked group');
        setGroups('x', [{ label: 'Кэш', nums: [2] }, { label: 'Ничего', nums: [] }], o());
        r = tick('Ничего');
        assert.match(r.out, /GRANTED: j1$/u, 'nothing ticked: the auto item is still granted');
        setGroups('x', [{ label: 'Кэш', nums: [2] }], o());
        r = tick('все');
        assert.match(r.out, /GRANTED: j1 j2 w1 u1 f1 n1$/u, '"все" skips the auto item (already granted), the keep item and the byName item stay out');
        // a new plan or new verdicts drop the old grant; autogrant needs a plan
        r = mkv(V);
        assert.deepEqual(loaded().granted, [], 'new verdicts reset the grant');
        assert.equal(autogrant('nothing-here', o()).code, 2);
        assert.match(mkv([{ id: 'zz', verdict: 'junk', confidence: 99, reason: 'x' }]).out, /not a live item/u);
        assert.match(mkv([{ id: 'h1', verdict: 'junk', confidence: 99, reason: 'x' }]).out, /not a live item/u, 'a held item is not judged');
        assert.match(mkv([{ id: 'j1', verdict: 'junk', confidence: 99, reason: '' }]).out, /needs verdict/u, 'a verdict needs a reason');
        assert.match(mkv([{ id: 'j1', verdict: 'maybe', confidence: 99, reason: 'x' }]).out, /needs verdict/u);
        assert.match(mkv([{ id: 'j1', verdict: 'junk', confidence: 120, reason: 'x' }]).out, /needs verdict/u);
        assert.match(mkv([{ id: 'j1', verdict: 'junk', confidence: 99, reason: 'x' }, { id: 'j1', verdict: 'keep', confidence: 99, reason: 'x' }]).out, /judged twice/u);
        assert.match(mkv('nope').out, /JSON array/u);
        // a plan made with auto items by the script itself (prune): auto counts on undoable items only
        t += 10e3;
        const pa = makePlan('x', [{ id: 'p1', how: 'undo', auto: true }, { id: 'p2', how: 'forever', auto: true }, { id: 'p3', how: 'undo', auto: true, held: 'busy' }], o());
        assert.deepEqual(pa.items.map((i) => i.auto === true), [true, false, false]);
        assert.match(autogrant('x', o()).out, /GRANTED: p1$/u);

        // a repeated id is held, not an error
        const d = makePlan('x', [item(0), { ...item(1), id: 'a' }, item(2)], { ...o(), dup: 'same trash id in another repo' });
        assert.deepEqual(d.lines, ['1. C - 409.6 MB - можно вернуть/can be restored [c]', '- A - held: same trash id in another repo', '- B - held: same trash id in another repo']);
        console.log(`confirm.mts selftest done (${process.platform}, node ${process.version})`);
    } finally {
        for (const k of Object.keys(process.env)) {
            if (!(k in saved)) {
                delete process.env[k];
            }
        }
        Object.assign(process.env, saved);
        rmSync(tmp, { recursive: true, force: true });
    }
}

// ---- CLI ------------------------------------------------------------------------------------------------------

function main(argv: readonly string[]): void {
    const [cmd, tool, src] = argv;
    if (cmd === '--selftest') {
        selftest();
        return;
    }
    if (cmd === undefined || !['plan', 'groups', 'verdicts', 'autogrant', 'select', 'grant'].includes(cmd) || !/^[\w-]+$/u.test(tool ?? '') || ((cmd === 'plan' || cmd === 'groups' || cmd === 'verdicts') && (src === undefined || src === ''))) {
        console.error('usage: node confirm.mts plan <tool> <items.json | -> | groups <tool> <groups.json | -> | verdicts <tool> <verdicts.json | -> | autogrant <tool> | select <tool> | grant <tool> | --selftest');
        process.exitCode = 2;
        return;
    }
    if (tool === undefined) {
        return;
    }
    if (cmd === 'plan') {
        const parsed: unknown = JSON.parse(readFileSync(src === '-' ? 0 : (src ?? ''), 'utf8'));
        console.log(makePlan(tool, asList(parsed).map(asRec)).lines.join('\n'));
        return;
    }
    if (cmd === 'groups' || cmd === 'verdicts') {
        let parsed: unknown = null;
        try {
            parsed = JSON.parse(readFileSync(src === '-' ? 0 : (src ?? ''), 'utf8'));
        } catch (e) {
            console.error(`${cmd}: cannot read the JSON: ${errMsg(e)}`);
            process.exitCode = 2;
            return;
        }
        const g = (cmd === 'groups' ? setGroups : setVerdicts)(tool, parsed);
        (g.code === 0 ? console.log : console.error)(g.out);
        process.exitCode = g.code;
        return;
    }
    const r = (cmd === 'select' ? select : cmd === 'autogrant' ? autogrant : grant)(tool);
    (r.code === 0 ? console.log : console.error)(r.out);
    process.exitCode = r.code;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        console.error(errMsg(e));
        process.exitCode = 1;
    }
}
