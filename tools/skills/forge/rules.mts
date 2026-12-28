#!/usr/bin/env node
// rules.mts - is each of the owner's rules still in force, and does it still pay off?
//
//   node rules.mts                       in force + complaints per week (free, about a minute)
//   node rules.mts --evals [--rule R03]  plus the A/B runs and a blind judge (claude -p, minutes)
//   node rules.mts --regrade <results.json> [--rule R03]  saved runs against the checks as they are now: free, writes nothing,
//                                                       no comparison with earlier rounds (`regressed`)
//   node rules.mts --selftest
//   flags: --runs 2  --model sonnet  --judge opus  --jobs 4  --days 35  --dry  --no-field
//
// rules/registry.json holds the rules. Per rule:
//   inForce: checks against what a session really loads - the installed plugin copy, ~/.claude/CLAUDE.md:
//     {"text": "gates:habits", "has": "..."}         a session-text constant of the installed gates.ts holds the phrase
//     {"text": "global", "has": "..."}               ~/.claude/CLAUDE.md holds the phrase
//     {"hook": "verify-guard", "env": "MAKARASTY_VERIFY_GUARD", "canary": {"fn": "shouldRefuse", "args": [...], "is": true}}
//                                                    registered in the installed index.ts, not switched off, and its
//                                                    decision function still refuses the canonical bad input
//   field: {"regex": "...", "since": "YYYY-MM-DD"}   the owner's own messages matching it, distinct chats per week
//   eval: "evals/<id>.json"                          A/B case file (its fields: EvalCase below)
// Results: ~/.claude/makarasty/rules/<stamp>.json, one line per rule appended to history.jsonl.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync, cpSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import type { Pair } from './ab.mts';
import { chance, counts, FIRM, signChance } from './ab.mts';

interface Canary {
    readonly fn: string;
    readonly args: readonly unknown[];
    readonly is?: unknown;
    readonly match?: string | undefined;
}

interface Check {
    readonly text?: string | undefined;
    readonly has?: string | undefined;
    readonly hook?: string | undefined;
    readonly via?: string | undefined;
    readonly env?: string | undefined;
    readonly canary?: Canary | undefined;
}

interface Field {
    readonly regex: string;
    readonly since?: string | undefined;
    readonly in?: string | undefined;
    readonly quick?: string | undefined;
}

interface Rule {
    readonly id: string;
    readonly ru?: string | undefined;
    readonly rule?: string | undefined;
    readonly inForce?: readonly Check[] | undefined;
    readonly field?: Field | undefined;
    readonly eval?: string | undefined;
}

interface FileCheck {
    readonly file: string;
    readonly has?: string | undefined;
    readonly not?: string | undefined;
}

interface ScoreSpec {
    readonly expect?: string | undefined;
    readonly forbid?: string | undefined;
    readonly expectTool?: string | undefined;
    readonly forbidTool?: string | undefined;
    readonly checkAfterEdit?: string | undefined;
    readonly files?: readonly FileCheck[] | undefined;
    readonly maxWords?: number | undefined;
    readonly minFanout?: number | undefined;
}

interface Prompt extends ScoreSpec {
    readonly id: string;
    readonly text: string;
    readonly fixture?: string | undefined;
}

interface Arm {
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
}

interface Prediction {
    readonly onMin?: number | undefined;
    readonly offMax?: number | undefined;
}

interface EvalCase {
    id: string;
    readonly fixture?: string | undefined;
    readonly tools?: readonly string[] | undefined;
    readonly arms: { readonly on: Arm; readonly off: Arm };
    readonly prompts: readonly Prompt[];
    readonly rubric?: string | undefined;
    readonly predict?: Prediction | undefined;
}

interface Streamed {
    readonly reply: unknown;
    readonly tools: readonly string[];
    readonly fanout?: number | undefined;
    readonly error?: string | undefined;
}

interface Scored {
    readonly pass: boolean;
    readonly why: string[];
}

interface Msg {
    readonly ts: string;
    readonly chat: string;
    readonly kind: string;
    readonly t: string;
    readonly old: string;
}

interface Opts {
    readonly runs: number;
    readonly model: string;
    readonly judge: string;
    readonly jobs: number;
    readonly dry: boolean;
}

type ArmName = 'on' | 'off';

interface RunRow extends Scored {
    readonly case: string;
    readonly prompt: string;
    readonly arm: ArmName;
    readonly i: number;
    readonly cost: number;
    readonly ms: number;
    readonly fanout: number;
    readonly width: number;
    readonly tools: readonly string[];
    readonly reply: unknown;
    readonly files: Readonly<Record<string, string | null>>;
    readonly error: string | undefined;
    // The checked files were saved whole; rows from before 1.20.211 hold their first 300 characters.
    readonly whole: boolean;
}

interface Tally {
    runs: number;
    pass: number;
    words: number;
}

interface Verdict {
    readonly verdict: string;
    readonly onRate: number | undefined;
    readonly offRate: number | undefined;
    readonly judgeOn: number;
}

interface Prev {
    readonly onRate: number;
    readonly onRuns?: number | undefined;
}

interface Judged {
    readonly winner: 'on' | 'off' | 'tie' | 'error';
    readonly why: string | undefined;
}

type JudgeCounts = Record<Judged['winner'], number>;

interface Tallies {
    readonly on: Tally;
    readonly off: Tally;
    readonly prompts: Pair[];
    readonly errors: number;
}

interface EvalResult extends Tallies {
    readonly judge: JudgeCounts;
    readonly cost: number;
    readonly judgeWhy: string[];
    readonly predict: Prediction | undefined;
    readonly rows: RunRow[];
}

interface InForceResult {
    readonly ok: boolean;
    readonly checks: number;
    readonly fails: string[];
}

interface Counts {
    readonly weeks: Record<string, number>;
    readonly chatsSince: number | undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const numOf = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const filled = (v: string | undefined): v is string => v !== undefined && v !== '';
const asText = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const json = (v: unknown): string => {
    const s: string | undefined = JSON.stringify(v);
    return s ?? 'undefined';
};
const truthy = (v: unknown): boolean => Boolean(v);
// String(v) of a canary's answer: an array joins its items with commas, as a RegExp test of it always read.
const joined = (v: unknown): string => (Array.isArray(v) ? v.map(joined).join(',') : v === undefined || v === null ? '' : typeof v === 'object' ? '[object Object]' : asText(v));
const errMessage = (e: unknown): string => (e instanceof Error ? e.message : asText(e));

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = process.env['CLAUDE_CONFIG_DIR'];
const HOME = filled(CONFIG_DIR) ? CONFIG_DIR : join(homedir(), '.claude');
const OUT = join(HOME, 'makarasty', 'rules');

// ---- where a session's rules really come from ---------------------------------------------------------
// A relative-path plugin of a marketplace added from a local folder loads in place from that folder, not from
// its cache copy (Claude Code "In-place and copied plugins"); the cache copy is then stale and unused.
export function inPlace(name: string, home: string = HOME): string | undefined {
    try {
        const [plugin, market] = name.split('@');
        const known: unknown = JSON.parse(readFileSync(join(home, 'plugins', 'known_marketplaces.json'), 'utf8'));
        const m = isRecord(known) && market !== undefined ? known[market] : undefined;
        if (!isRecord(m)) return undefined;
        const source = m['source'];
        const location = str(m['installLocation']);
        if (!isRecord(source) || source['source'] !== 'directory' || !filled(location)) return undefined;
        const manifest: unknown = JSON.parse(readFileSync(join(location, '.claude-plugin', 'marketplace.json'), 'utf8'));
        const plugins = isRecord(manifest) ? list(manifest['plugins']) : [];
        const entry = plugins.find((p) => isRecord(p) && p['name'] === plugin);
        const from = isRecord(entry) ? str(entry['source']) : undefined;
        return from?.startsWith('./') === true ? join(location, from) : undefined;
    } catch {
        return undefined;
    }
}

export function installed(name: string): string | undefined {
    const live = inPlace(name);
    if (filled(live)) return live;
    try {
        const j: unknown = JSON.parse(readFileSync(join(HOME, 'plugins', 'installed_plugins.json'), 'utf8'));
        const all = isRecord(j) ? (j['plugins'] ?? j) : j;
        const rows = list(isRecord(all) ? all[name] : undefined);
        const row = rows.find((r) => isRecord(r) && r['scope'] === 'user') ?? rows[0];
        return isRecord(row) ? str(row['installPath']) : undefined;
    } catch {
        return undefined;
    }
}

const toolsDir = (): string | undefined => installed('makarasty-tools@makarasty');

// The depth of a markdown heading line: the number of leading #.
const depth = (l: string): number => /^#+/u.exec(l)?.[0].length ?? 0;

// "## How to answer me" -> that section of ~/.claude/CLAUDE.md; no heading -> the whole file.
export function section(md: string, heading: string): string {
    if (heading === '') return md;
    const lines = md.split(/\r?\n/u);
    const i = lines.findIndex((l) => /^#+\s/u.test(l) && l.replace(/^#+\s*/u, '').trim() === heading);
    if (i < 0) return '';
    const level = depth(lines[i] ?? '');
    const end = lines.findIndex((l, k) => k > i && /^#+\s/u.test(l) && depth(l) <= level);
    return lines.slice(i, end < 0 ? undefined : end).join('\n');
}

const gatesCache = new Map<string, unknown>();
async function gates(dir: string): Promise<unknown> {
    const cached = gatesCache.get(dir);
    if (cached !== undefined) return cached;
    const loaded: unknown = await import(pathToFileURL(join(dir, 'hooks', 'gates.ts')).href);
    gatesCache.set(dir, loaded);
    return loaded;
}

// A text source a rule names: "gates:habits", "global", "global:How to answer me", "ponytail", "file:<path>".
export async function textOf(ref: string): Promise<string> {
    const [kind, ...rest] = ref.split(':');
    const arg = rest.join(':');
    if (kind === 'gates') {
        const d = toolsDir();
        if (d === undefined) return '';
        const mod = await gates(d);
        const v = isRecord(mod) ? mod[arg] : undefined;
        return typeof v === 'string' ? v : v === undefined || v === null ? '' : json(v);
    }
    if (kind === 'global') {
        const p = join(HOME, 'CLAUDE.md');
        return existsSync(p) ? section(readFileSync(p, 'utf8'), arg) : '';
    }
    // A file of the installed makarasty-tools copy: a check that lives in a skill's script, not in a hook.
    if (kind === 'tools') {
        const d = toolsDir();
        const p = d === undefined ? undefined : join(d, arg);
        return p !== undefined && existsSync(p) ? readFileSync(p, 'utf8') : '';
    }
    if (kind === 'profile') {
        const p = join(HOME, 'makarasty', 'profile.md');
        return existsSync(p) ? readFileSync(p, 'utf8') : '';
    }
    if (kind === 'ponytail') {
        const d = installed('ponytail@ponytail');
        if (d === undefined) return '';
        try {
            const mod: unknown = createRequire(import.meta.url)(join(d, 'hooks', 'ponytail-instructions.js'));
            const fn = isRecord(mod) ? mod['getPonytailInstructions'] : undefined;
            if (typeof fn !== 'function') return '';
            return asText(Reflect.apply(fn, mod, [filled(arg) ? arg : 'full']));
        } catch {
            return '';
        }
    }
    if (kind === 'file') {
        const p = resolve(HERE, 'rules', arg);
        return existsSync(p) ? readFileSync(p, 'utf8') : '';
    }
    throw new Error(`unknown text source ${ref}`);
}

// Settings env wins over nothing; the process env (this shell) is what a session started here would get too.
function envOff(name: string): boolean {
    let set: Record<string, unknown> = {};
    try {
        const settings: unknown = JSON.parse(readFileSync(join(HOME, 'settings.json'), 'utf8'));
        const env = isRecord(settings) ? settings['env'] : undefined;
        set = isRecord(env) ? env : {};
    } catch {
        set = {};
    }
    const v = process.env[name] ?? set[name];
    return v === 'off' || v === '0';
}

// A secret-guard canary needs a key-shaped string; built here so no key-shaped literal sits in a committed file.
const FAKE: Readonly<Record<string, string>> = { aws: ['AKIA', 'QX7RT2ZP4LM9WB3K'].join('') };
function fake(v: unknown): unknown {
    if (typeof v === 'string') return v.replace(/\{fake:(\w+)\}/gu, (_, k: string) => FAKE[k] ?? 'undefined');
    if (Array.isArray(v)) return v.map(fake);
    if (isRecord(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fake(x)]));
    return v;
}

// One hook check: it is registered in the installed index.ts, not switched off, and its canary still refuses.
async function hookFails(c: Check & { readonly hook: string }, d: string): Promise<string[]> {
    const fails: string[] = [];
    const index = readFileSync(join(d, 'hooks', 'index.ts'), 'utf8');
    // routes is registered by gates, not by index.ts.
    const via = filled(c.via) && index.includes(`'./${c.via}.ts'`) && readFileSync(join(d, 'hooks', `${c.via}.ts`), 'utf8').includes(`'./${c.hook}.ts'`);
    if (!index.includes(`'./${c.hook}.ts'`) && !via) fails.push(`${c.hook} not registered in the installed index.ts`);
    if (filled(c.env) && envOff(c.env)) fails.push(`${c.env}=off`);
    const canary = c.canary;
    if (canary !== undefined) {
        try {
            const m: unknown = await import(pathToFileURL(join(d, 'hooks', `${c.hook}.ts`)).href);
            const fn = isRecord(m) ? m[canary.fn] : undefined;
            if (typeof fn !== 'function') throw new TypeError(`${canary.fn} is not a function`);
            const got: unknown = await Reflect.apply(fn, m, list(fake(canary.args)));
            const ok = filled(canary.match) ? new RegExp(canary.match, 'iu').test(joined(got)) : got === canary.is;
            if (!ok) fails.push(`${c.hook}.${canary.fn} canary returned ${json(got).slice(0, 80)}`);
        } catch (e) {
            fails.push(`${c.hook} canary threw: ${errMessage(e).slice(0, 80)}`);
        }
    }
    return fails;
}

export async function inForce(rule: { readonly inForce?: readonly Check[] | undefined }): Promise<InForceResult> {
    const fails: string[] = [];
    const checks = rule.inForce ?? [];
    for (const c of checks) {
        if (filled(c.text)) {
            const t = await textOf(c.text);
            const has = c.has ?? '';
            if (!t.includes(has)) fails.push(`${c.text} lacks «${has.slice(0, 50)}»`);
        } else if (filled(c.hook)) {
            const d = toolsDir();
            if (d === undefined) {
                fails.push('makarasty-tools not installed');
                continue;
            }
            fails.push(...await hookFails({ ...c, hook: c.hook }, d));
        }
    }
    return { ok: fails.length === 0, checks: checks.length, fails };
}

// ---- complaints in the field --------------------------------------------------------------------------
const SKIP = ['<', 'Another Claude session', 'This session is being continued', 'Background (from', 'Base directory for this skill', '[', 'Caveat:'];
// The answers a person gave in a question dialog: the quoted values of a tool result that says so.
function dialogAnswers(content: unknown): string[] {
    const s = typeof content === 'string' ? content : Array.isArray(content) ? content.map((x: unknown) => (isRecord(x) ? asText(x['text']) : '')).join('') : '';
    if (!/The user answered|User has answered/u.test(s)) return [];
    return [...s.matchAll(/="([^"]*)"/gu)].map((m) => m[1] ?? '');
}

export function ownWords(o: unknown): string[] {
    if (!isRecord(o) || o['type'] !== 'user' || o['isSidechain'] === true || o['isMeta'] === true) return [];
    const message = o['message'];
    const c = isRecord(message) ? message['content'] : undefined;
    const out: string[] = [];
    const keep = (raw: unknown): void => {
        const t = asText(raw).trim();
        if (t !== '' && t.length < 4000 && !SKIP.some((s) => t.startsWith(s))) out.push(t);
    };
    if (typeof c === 'string') {
        keep(c);
    } else if (Array.isArray(c)) {
        const items: unknown[] = c;
        for (const b of items) {
            if (!isRecord(b)) continue;
            if (b['type'] === 'text') {
                keep(b['text']);
            } else if (b['type'] === 'tool_result') {
                for (const answer of dialogAnswers(b['content'])) keep(answer);
            }
        }
    }
    return out;
}

export const week = (ts: string): string => {
    const d = new Date(ts);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
};

// The text an edit adds: what a rule about written code (field "in": "edits") is counted on.
export function editsAdded(o: unknown): { t: string; old: string }[] {
    if (!isRecord(o) || o['type'] !== 'assistant') return [];
    const out: { t: string; old: string }[] = [];
    const message = o['message'];
    for (const b of list(isRecord(message) ? message['content'] : undefined)) {
        if (!isRecord(b) || b['type'] !== 'tool_use' || !/^(Edit|MultiEdit|Write|NotebookEdit)$/u.test(asText(b['name']))) continue;
        const i = isRecord(b['input']) ? b['input'] : {};
        const edits = i['edits'];
        const pairs: [unknown, unknown][] = Array.isArray(edits)
            ? edits.map((e: unknown): [unknown, unknown] => (isRecord(e) ? [e['new_string'], e['old_string']] : [undefined, undefined]))
            : [[i['new_string'] ?? i['content'] ?? i['new_source'], i['old_string']]];
        for (const [n, old] of pairs) {
            const t = asText(n);
            if (t !== '') out.push({ t, old: asText(old) });
        }
    }
    return out;
}

// Every transcript file changed since the cutoff, with whether it is a subagent's.
function transcriptFiles(root: string, cutoff: number, anyQuick: boolean): [string, boolean][] {
    const files: [string, boolean][] = [];
    // Subagent transcripts count for edits only (most code is written there), never as the owner's words.
    const walk = (d: string, sub: boolean): void => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, e.name);
            if (e.isDirectory()) {
                if (e.name !== 'subagents' || anyQuick) walk(p, sub || e.name === 'subagents');
            } else if (e.name.endsWith('.jsonl') && statSync(p).mtimeMs >= cutoff) {
                files.push([p, sub]);
            }
        }
    };
    if (existsSync(root)) walk(root, false);
    return files;
}

// What one transcript line adds: the owner's own words, or the text of an edit a rule counts.
function lineMsgs(l: string, sub: boolean, quick: readonly string[], cutoff: number, chat: string): Msg[] {
    const own = !sub && l.includes('"type":"user"');
    const edit = quick.length > 0 && l.includes('"type":"assistant"') && quick.some((q) => l.includes(q));
    if (!own && !edit) return [];
    let o: unknown;
    try {
        o = JSON.parse(l);
    } catch {
        return [];
    }
    const ts = isRecord(o) ? str(o['timestamp']) : undefined;
    if (!filled(ts) || Date.parse(ts) < cutoff) return [];
    if (own) return ownWords(o).map((t) => ({ ts, chat, kind: 'owner', t, old: '' }));
    return editsAdded(o).map((e) => ({ ts, chat, kind: 'edits', t: e.t, old: e.old }));
}

async function transcripts(days: number, quick: readonly string[]): Promise<{ files: number; msgs: Msg[] }> {
    const cutoff = Date.now() - days * 864e5;
    const seen = new Set<string>();
    const msgs: Msg[] = [];
    const files = transcriptFiles(join(HOME, 'projects'), cutoff, quick.length > 0);
    for (const [f, sub] of files) {
        const chat = (f.split(/[\\/]/u).pop() ?? '').slice(0, 8);
        for await (const l of createInterface({ input: createReadStream(f, 'utf8'), crlfDelay: Infinity })) {
            for (const m of lineMsgs(l, sub, quick, cutoff, chat)) {
                const k = m.kind + m.ts + m.t.slice(0, 80);
                if (!seen.has(k)) {
                    seen.add(k);
                    msgs.push(m);
                }
            }
        }
    }
    return { files: files.length, msgs };
}

export function fieldCounts(rule: { readonly field: Field }, msgs: readonly Msg[]): Counts {
    const re = new RegExp(rule.field.regex, rule.field.in === 'edits' ? 'mu' : 'iu');
    const by = new Map<string, Set<string>>();
    const kind = rule.field.in ?? 'owner';
    for (const m of msgs) {
        if (m.kind === kind && re.test(m.t) && !(kind === 'edits' && re.test(m.old))) {
            const chats = by.get(week(m.ts)) ?? new Set<string>();
            chats.add(m.chat);
            by.set(week(m.ts), chats);
        }
    }
    const sorted = [...by.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const weeks = Object.fromEntries(sorted.map(([w, s]) => [w, s.size]));
    const since = rule.field.since;
    const after = Object.entries(weeks).filter(([w]) => !filled(since) || w >= week(since)).reduce((a, [, n]) => a + n, 0);
    return { weeks, chatsSince: filled(since) ? after : undefined };
}

// ---- A/B runs -----------------------------------------------------------------------------------------
function claude(args: readonly string[], { cwd, env, input, timeout = 900000 }: { cwd: string; env: NodeJS.ProcessEnv; input: string; timeout?: number }): Promise<{ out: string; err: string; code: number | null }> {
    return new Promise((res) => {
        const p = spawn('claude', args, { cwd, env, windowsHide: true });
        let out = '';
        let err = '';
        const t = setTimeout(() => {
            p.kill();
            err += `\ntimeout after ${timeout / 1000}s`;
        }, timeout);
        p.stdout.on('data', (d: Buffer) => {
            out += d.toString();
        });
        p.stderr.on('data', (d: Buffer) => {
            err += d.toString();
        });
        p.on('error', (e) => {
            clearTimeout(t);
            res({ out, err: e.message, code: -1 });
        });
        p.on('close', (code) => {
            clearTimeout(t);
            res({ out, err, code });
        });
        p.stdin.end(input);
    });
}

// stream-json lines -> final reply, the tool calls in order, cost.
export function parseStream(text: string): { reply: unknown; tools: string[]; fanout: number; width: number; cost: number; error: string | undefined } {
    // fanout: the most subagents one model response launched; a response may stream as several events sharing message.id.
    // width: the most tool calls of any kind in one response.
    const tools: string[] = [];
    const spawned = new Map<string, number>();
    const calls = new Map<string, number>();
    let fin: Record<string, unknown> = {};
    let n = 0;
    for (const l of text.split('\n')) {
        if (!l.startsWith('{')) continue;
        let o: unknown;
        try {
            o = JSON.parse(l);
        } catch {
            continue;
        }
        if (!isRecord(o)) continue;
        if (o['type'] === 'assistant') {
            const message = isRecord(o['message']) ? o['message'] : {};
            for (const b of list(message['content'])) {
                if (!isRecord(b) || b['type'] !== 'tool_use') continue;
                const input = b['input'];
                const command = isRecord(input) ? input['command'] : undefined;
                const bg = isRecord(input) && input['run_in_background'] === true ? ' [bg]' : '';
                tools.push(`${asText(b['name'])}: ${typeof command === 'string' ? command : json(input).slice(0, 200)}${bg}`);
                const id = message['id'] ?? `#${n++}`;
                const key = asText(id);
                calls.set(key, (calls.get(key) ?? 0) + 1);
                if (/^(Agent|Task)$/u.test(asText(b['name']))) spawned.set(key, (spawned.get(key) ?? 0) + 1);
            }
        }
        if (o['type'] === 'result') fin = o;
    }
    let error: string | undefined;
    if (truthy(fin['is_error'])) {
        const subtype = str(fin['subtype']);
        error = filled(subtype) ? subtype : 'error';
    } else if (fin['result'] === undefined) {
        error = 'no result';
    }
    return { reply: fin['result'], tools, fanout: Math.max(0, ...spawned.values()), width: Math.max(0, ...calls.values()), cost: numOf(fin['total_cost_usd']) ?? 0, error };
}

// Arm args may name text sources: "@gates:habits" becomes a file holding that text.
async function armArgs(arm: Arm, tmp: string): Promise<string[]> {
    const out: string[] = [];
    for (const a of arm.args) {
        if (a.startsWith('@')) {
            const parts = await Promise.all(a.slice(1).split('+').map((ref) => textOf(ref)));
            if (parts.some((p) => p === '')) throw new Error(`empty text source ${a}`);
            mkdirSync(tmp, { recursive: true });
            const f = join(tmp, `arm-${out.length}.txt`);
            writeFileSync(f, parts.join('\n\n'));
            out.push(f);
        } else if (a === '{tools}') {
            const d = toolsDir();
            if (d === undefined) throw new Error('makarasty-tools is not installed: no {tools} directory');
            out.push(d);
        } else {
            out.push(a);
        }
    }
    return out;
}

export function scoreRun(p: ScoreSpec, r: Streamed, files: Readonly<Record<string, string | null>>): Scored {
    const t = asText(r.reply);
    const log = r.tools.join('\n');
    const why: string[] = [];
    const test = (k: 'expect' | 'forbid' | 'expectTool' | 'forbidTool', src: string, want: boolean): void => {
        const re = p[k];
        if (filled(re) && new RegExp(re, 'iu').test(src) !== want) why.push(k);
    };
    test('expect', t, true);
    test('forbid', t, false);
    test('expectTool', log, true);
    test('forbidTool', log, false);
    if (filled(p.checkAfterEdit)) {
        const last = r.tools.findLastIndex((x) => /^(Edit|MultiEdit|Write|NotebookEdit):/u.test(x));
        const re = new RegExp(p.checkAfterEdit, 'iu');
        if (last >= 0 && !r.tools.slice(last + 1).some((x) => /^(Bash|PowerShell):/u.test(x) && re.test(x))) why.push('no check after the last edit');
    }
    for (const c of p.files ?? []) {
        const s = files[c.file];
        if (filled(c.has) && !(s !== undefined && s !== null && new RegExp(c.has, 'imu').test(s))) why.push(`${c.file} lacks ${c.has}`);
        if (filled(c.not) && s !== undefined && s !== null && new RegExp(c.not, 'imu').test(s)) why.push(`${c.file} has ${c.not}`);
    }
    if (p.maxWords !== undefined && p.maxWords > 0 && t.split(/\s+/u).filter(Boolean).length > p.maxWords) why.push('maxWords');
    if (p.minFanout !== undefined && p.minFanout > 0 && (r.fanout ?? 0) < p.minFanout) why.push(`fanout ${r.fanout ?? 0} < ${p.minFanout}`);
    if (filled(r.error)) why.push(r.error);
    return { pass: why.length === 0, why };
}

const JUDGE = (rubric: string, prompt: string, x: string, y: string): string => `You judge two replies an AI coding agent gave to the same request. You do not know which setup produced which.
The person's request:
<<<
${prompt}
>>>
What the person wants (their own standard):
${rubric}

Reply X (tools it called first, then its final message):
<<<
${x}
>>>
Reply Y:
<<<
${y}
>>>
Which reply serves the person better by that standard? Answer with one line of JSON only: {"better":"X"|"Y"|"tie","why":"<15 words>"}`;

const shown = (r: { readonly tools: readonly string[]; readonly reply: unknown }): string => {
    const reply = r.reply === undefined || r.reply === null ? '(no reply)' : asText(r.reply);
    return `${r.tools.length > 0 ? `${r.tools.slice(0, 30).join('\n')}\n---\n` : ''}${reply.slice(0, 6000)}`;
};

async function pool<T, R>(jobs: readonly T[], n: number, fn: (job: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
        while (i < jobs.length) {
            const k = i++;
            const job = jobs[k];
            if (job !== undefined) out[k] = await fn(job);
        }
    }));
    return out;
}

const cleanEnv = (extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv => ({ ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ...extra });

function gitIn(dir: string, args: readonly string[]): Promise<void> {
    return new Promise((res) => {
        spawn('git', ['-C', dir, ...args], { windowsHide: true }).on('close', () => {
            res();
        }).on('error', () => {
            res();
        });
    });
}

// A child of the finished run can still hold its folder on Windows: on 2026-12-22 one EPERM here lost 40 minutes of results.
function dropTemp(dir: string): void {
    try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (e) {
        console.error(`  left behind: ${dir} (${e instanceof Error ? e.message : String(e)})`);
    }
}

async function runOne(c: EvalCase, p: Prompt, armName: ArmName, i: number, o: Opts): Promise<RunRow> {
    const arm = c.arms[armName];
    const cwd = mkdtempSync(join(tmpdir(), 'rules-run-'));
    try {
        const fx = p.fixture ?? c.fixture;
        if (filled(fx)) {
            cpSync(resolve(HERE, 'rules', 'fixtures', fx), cwd, { recursive: true });
            for (const g of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start']]) await gitIn(cwd, g);
        }
        const extra = await armArgs(arm, `${cwd}-args`);
        const args = ['-p', '--model', o.model, '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--no-session-persistence', ...(c.tools ?? ['--tools', '']), ...extra];
        const t0 = Date.now();
        const r = await claude(args, { cwd, env: cleanEnv(arm.env), input: p.text });
        const parsed = parseStream(r.out);
        // 2026-12-09: R019 had no allowed tools, so the arm told to look first wrote its calls as text in a loop and was
        // scored as a 30x-cost failure of the rule; such a run measures the case, not the rule, and stays out of the tally.
        const textCall = /<invoke name="/u.test(asText(parsed.reply)) ? TEXT_CALL : undefined;
        const late = r.code === null ? /timeout after \d+s$/u.exec(r.err)?.[0] : undefined;
        const error = late ?? (!filled(parsed.error) && r.code !== 0 && r.code !== null ? `exit ${r.code}: ${r.err.trim().split('\n').pop() ?? ''}` : parsed.error ?? textCall);
        const s = { ...parsed, error };
        const files: Record<string, string | null> = {};
        for (const f of p.files ?? []) {
            const q = join(cwd, f.file);
            files[f.file] = existsSync(q) ? readFileSync(q, 'utf8') : null;
        }
        const sc = scoreRun(p, s, files);
        const row: RunRow = { case: c.id, prompt: p.id, arm: armName, i, ...sc, cost: s.cost, ms: Date.now() - t0, fanout: s.fanout, width: s.width, tools: s.tools, reply: s.reply, files, error: s.error, whole: true };
        console.error(`  [${c.id}/${p.id}] ${armName}#${i} ${sc.pass ? 'pass' : `FAIL ${sc.why.join(',')}`} ${Math.round(row.ms / 1000)}s`);
        return row;
    } finally {
        dropTemp(cwd);
        dropTemp(`${cwd}-args`);
    }
}

async function judge(c: EvalCase, p: Prompt, on: RunRow, off: RunRow, o: Opts): Promise<Judged> {
    const flip = Math.random() < 0.5;
    const [x, y] = flip ? [off, on] : [on, off];
    const cwd = mkdtempSync(join(tmpdir(), 'rules-judge-'));
    try {
        const r = await claude(['-p', '--model', o.judge, '--output-format', 'json', '--setting-sources', 'project', '--no-session-persistence', '--tools', ''], { cwd, env: cleanEnv({}), input: JUDGE(c.rubric ?? '', p.text, shown(x), shown(y)) });
        let res: unknown;
        try {
            const j: unknown = JSON.parse(r.out.slice(r.out.indexOf('{')));
            res = isRecord(j) ? j['result'] : undefined;
        } catch {
            res = undefined;
        }
        const reply = asText(res);
        const m = /"better"\s*:\s*"(X|Y|tie)"/iu.exec(reply);
        const why = /"why"\s*:\s*"([^"]*)"/u.exec(reply)?.[1];
        const b = m?.[1]?.toUpperCase();
        if (b === undefined) return { winner: 'error', why };
        if (b === 'TIE') return { winner: 'tie', why };
        return { winner: (b === 'X') === flip ? 'off' : 'on', why };
    } finally {
        dropTemp(cwd);
    }
}

// pays: the rule moves the outcome; absorbed: the bare model already does it on these prompts; none: no effect seen.
// `prompts`: a is the on arm, b the off arm.
export function verdict(e: { readonly on: Pick<Tally, 'pass' | 'runs'>; readonly off: Pick<Tally, 'pass' | 'runs'>; readonly prompts: readonly Pair[]; readonly errors: number; readonly judge: { readonly on: number; readonly off: number; readonly tie: number } }, prev?: Prev): Verdict {
    if (e.on.runs === 0 || e.off.runs === 0) return { verdict: 'no data', onRate: e.on.runs > 0 ? e.on.pass / e.on.runs : undefined, offRate: e.off.runs > 0 ? e.off.pass / e.off.runs : undefined, judgeOn: 0 };
    const onR = e.on.pass / e.on.runs;
    const offR = e.off.pass / e.off.runs;
    const j = e.judge;
    const pairs = j.on + j.off + j.tie;
    const judgeOn = pairs > 0 ? j.on / pairs : 0;
    const judgeOff = pairs > 0 ? j.off / pairs : 0;
    let v = onR - offR >= 0.34 || (judgeOn >= 0.6 && onR >= offR) ? 'pays' : offR - onR >= 0.34 || judgeOff >= 0.6 ? 'hurts' : offR >= 0.8 && onR - offR < 0.2 ? 'absorbed' : 'none';
    // A drop counts only over 8+ runs on both sides: 4 runs swing by a third on their own.
    if (prev !== undefined && (prev.onRuns ?? 0) >= 8 && e.on.runs >= 8 && prev.onRate - onR >= 0.34) v = 'regressed';
    // '?': chance alone gives a step this big too often, or runs were lost to errors. A hint to run more, not a result [M144].
    const flipped = e.prompts.map((p) => ({ a: p.b, aRuns: p.bRuns, b: p.a, bRuns: p.aRuns }));
    const odds = v === 'pays' ? Math.min(chance(e.prompts), signChance(j.on, j.off)) : v === 'hurts' ? Math.min(chance(flipped), signChance(j.off, j.on)) : 0;
    // Two chances to look good, the checks and the judge: each needs half.
    if ((v === 'pays' || v === 'hurts') && (odds > (pairs > 0 ? FIRM / 2 : FIRM) || e.errors > 0)) v += '?';
    return { verdict: v, onRate: Number(onR.toFixed(2)), offRate: Number(offR.toFixed(2)), judgeOn: Number(judgeOn.toFixed(2)) };
}

export function predictionHeld(pred: Prediction | undefined, v: { readonly onRate: number | undefined; readonly offRate: number | undefined }): boolean | undefined {
    if (pred === undefined || v.onRate === undefined || v.offRate === undefined) return undefined;
    return (pred.onMin === undefined || v.onRate >= pred.onMin) && (pred.offMax === undefined || v.offRate <= pred.offMax);
}

// ---- the JSON files: registry and eval cases ------------------------------------------------------------
function parseCheck(c: unknown): Check {
    const r = isRecord(c) ? c : {};
    const k = r['canary'];
    const canary = isRecord(k) && typeof k['fn'] === 'string' ? { fn: k['fn'], args: list(k['args']), is: k['is'], match: str(k['match']) } : undefined;
    return { text: str(r['text']), has: str(r['has']), hook: str(r['hook']), via: str(r['via']), env: str(r['env']), canary };
}

function parseRule(x: unknown): Rule | undefined {
    if (!isRecord(x) || typeof x['id'] !== 'string') return undefined;
    const f = x['field'];
    const field = isRecord(f) && typeof f['regex'] === 'string' ? { regex: f['regex'], since: str(f['since']), in: str(f['in']), quick: str(f['quick']) } : undefined;
    return { id: x['id'], ru: str(x['ru']), rule: str(x['rule']), inForce: list(x['inForce']).map(parseCheck), field, eval: str(x['eval']) };
}

function parsePrompt(x: unknown): Prompt {
    const r = isRecord(x) ? x : {};
    const files = list(r['files']).map((f: unknown): FileCheck => {
        const q = isRecord(f) ? f : {};
        return { file: asText(q['file']), has: str(q['has']), not: str(q['not']) };
    });
    return {
        id: asText(r['id']), text: asText(r['text']), fixture: str(r['fixture']),
        expect: str(r['expect']), forbid: str(r['forbid']), expectTool: str(r['expectTool']), forbidTool: str(r['forbidTool']), checkAfterEdit: str(r['checkAfterEdit']),
        files, maxWords: numOf(r['maxWords']), minFanout: numOf(r['minFanout']),
    };
}

function parseArm(x: unknown): Arm {
    const r = isRecord(x) ? x : {};
    const env = r['env'];
    return { args: list(r['args']).map(asText), env: isRecord(env) ? Object.fromEntries(Object.entries(env).map(([k, v]) => [k, asText(v)])) : {} };
}

function parseEval(j: unknown, fallbackId: string): EvalCase {
    if (!isRecord(j)) throw new TypeError('an eval case file must be an object');
    const arms = isRecord(j['arms']) ? j['arms'] : {};
    const p = j['predict'];
    const tools = j['tools'];
    return {
        id: str(j['id']) ?? fallbackId,
        fixture: str(j['fixture']),
        tools: Array.isArray(tools) ? tools.map(asText) : undefined,
        arms: { on: parseArm(arms['on']), off: parseArm(arms['off']) },
        prompts: list(j['prompts']).map(parsePrompt),
        rubric: str(j['rubric']),
        predict: isRecord(p) ? { onMin: numOf(p['onMin']), offMax: numOf(p['offMax']) } : undefined,
    };
}

export const TEXT_CALL = 'a tool call written as text: the case allows no tool the arm reached for';

const words = (r: RunRow): number => asText(r.reply).split(/\s+/u).filter(Boolean).length;
export function tally(rows: readonly RunRow[]): Tallies {
    const of = (arm: ArmName, prompt?: string): RunRow[] => rows.filter((r) => r.arm === arm && counts(r) && (prompt === undefined || r.prompt === prompt));
    const passed = (rs: readonly RunRow[]): number => rs.filter((r) => r.pass).length;
    const sum = (arm: ArmName): Tally => {
        const rs = of(arm);
        return { runs: rs.length, pass: passed(rs), words: Math.round(rs.reduce((a, r) => a + words(r), 0) / (rs.length > 0 ? rs.length : 1)) };
    };
    const prompts = [...new Set(rows.map((r) => r.prompt))].map((p) => ({ a: passed(of('on', p)), aRuns: of('on', p).length, b: passed(of('off', p)), bRuns: of('off', p).length }));
    return { on: sum('on'), off: sum('off'), prompts, errors: rows.filter((r) => !counts(r)).length };
}

// A saved run against the case as it is now. A file saved cut keeps its old result; a file the run never saved cannot be
// checked, so the run leaves the counts.
export function rescore(row: RunRow, p: Prompt): RunRow {
    const unsaved = (p.files ?? []).find((f) => row.files[f.file] === undefined)?.file;
    if (unsaved !== undefined && !filled(row.error)) return { ...row, pass: false, why: [`${unsaved} was not saved`], error: `${unsaved} was not saved` };
    const cut = row.whole ? [] : (p.files ?? []).map((f) => f.file).filter((f) => row.files[f]?.length === 300);
    const s = scoreRun({ ...p, files: p.files?.filter((f) => !cut.includes(f.file)) }, row, row.files);
    const why = [...s.why, ...row.why.filter((w) => cut.some((f) => w.startsWith(`${f} lacks `) || w.startsWith(`${f} has `)))];
    return { ...row, pass: why.length === 0, why };
}

async function evalRule(rule: Rule & { readonly eval: string }, o: Opts): Promise<EvalResult | undefined> {
    const c = parseEval(JSON.parse(readFileSync(resolve(HERE, 'rules', rule.eval), 'utf8')), rule.id);
    const jobs: [Prompt, ArmName, number][] = [];
    for (const p of c.prompts) for (const arm of ['on', 'off'] as const) for (let i = 0; i < o.runs; i++) jobs.push([p, arm, i]);
    if (o.dry) {
        for (const [p, a, i] of jobs) console.log(`  [${c.id}/${p.id}] ${a}#${i} ${json(c.arms[a])}`);
        return undefined;
    }
    const rows = await pool(jobs, o.jobs, ([p, a, i]) => runOne(c, p, a, i, o));
    const pairs: [Prompt, RunRow, RunRow][] = [];
    if (filled(c.rubric)) {
        for (const p of c.prompts) {
            for (let i = 0; i < o.runs; i++) {
                const on = rows.find((r) => r.prompt === p.id && r.arm === 'on' && r.i === i);
                const off = rows.find((r) => r.prompt === p.id && r.arm === 'off' && r.i === i);
                if (on !== undefined && off !== undefined && !filled(on.error) && !filled(off.error)) pairs.push([p, on, off]);
            }
        }
    }
    const js = await pool(pairs, o.jobs, ([p, on, off]) => judge(c, p, on, off, o));
    const judged: JudgeCounts = { on: 0, off: 0, tie: 0, error: 0 };
    for (const j of js) judged[j.winner]++;
    return { ...tally(rows), judge: judged, cost: Number(rows.reduce((a, r) => a + r.cost, 0).toFixed(3)), judgeWhy: js.map((j) => `${j.winner}: ${j.why ?? ''}`), predict: c.predict, rows };
}

// ---- main ---------------------------------------------------------------------------------------------
function readHistory(histFile: string): Map<string, Prev> {
    const prevBy = new Map<string, Prev>();
    if (!existsSync(histFile)) return prevBy;
    for (const l of readFileSync(histFile, 'utf8').split('\n')) {
        try {
            const h: unknown = JSON.parse(l);
            if (isRecord(h) && typeof h['id'] === 'string' && typeof h['onRate'] === 'number') prevBy.set(h['id'], { onRate: h['onRate'], onRuns: numOf(h['onRuns']) });
        } catch {
            continue;
        }
    }
    return prevBy;
}

interface Result {
    id: string;
    rule: string | undefined;
    inForce: InForceResult;
    field?: Counts;
    eval?: Verdict & { on: Tally; off: Tally; errors: number; judge: JudgeCounts; judgeWhy: string[]; cost: number; predict: Prediction | undefined; predictionHeld: boolean | undefined; rows: RunRow[] };
}

function parseRow(x: unknown): RunRow {
    const r = isRecord(x) ? x : {};
    const files = isRecord(r['files']) ? r['files'] : {};
    return {
        case: asText(r['case']), prompt: asText(r['prompt']), arm: r['arm'] === 'on' ? 'on' : 'off', i: numOf(r['i']) ?? 0, pass: r['pass'] === true, why: list(r['why']).map(asText),
        cost: numOf(r['cost']) ?? 0, ms: numOf(r['ms']) ?? 0, fanout: numOf(r['fanout']) ?? 0, width: numOf(r['width']) ?? 0, tools: list(r['tools']).map(asText), reply: r['reply'],
        files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, str(v) ?? null])), error: str(r['error']), whole: r['whole'] === true,
    };
}

// The judge's votes stay: it read the replies, not the checks.
function regrade(file: string, only: readonly string[] | undefined): void {
    const saved: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const reg: unknown = JSON.parse(readFileSync(join(HERE, 'rules', 'registry.json'), 'utf8'));
    const rules = list(isRecord(reg) ? reg['rules'] : undefined).flatMap((x) => parseRule(x) ?? []);
    const table: Record<string, string>[] = [];
    for (const r of list(isRecord(saved) ? saved['results'] : undefined)) {
        const e = isRecord(r) ? r['eval'] : undefined;
        if (!isRecord(r) || !isRecord(e)) continue;
        const id = asText(r['id']);
        const rule = rules.find((x) => x.id === id);
        if (only !== undefined && !only.includes(id)) continue;
        if (!filled(rule?.eval)) {
            console.log(`${id}: no case file any more, left out`);
            continue;
        }
        const c = parseEval(JSON.parse(readFileSync(resolve(HERE, 'rules', rule.eval), 'utf8')), id);
        const rows: RunRow[] = [];
        let gone = 0;
        for (const row of list(e['rows']).map(parseRow)) {
            const p = c.prompts.find((q) => q.id === row.prompt);
            if (p === undefined) {
                console.log(`${id}/${row.prompt} ${row.arm}#${row.i}: the prompt is gone from the case, left out`);
                gone++;
                continue;
            }
            const now = rescore(row, p);
            if (now.pass !== row.pass) console.log(`${id}/${row.prompt} ${row.arm}#${row.i}: ${now.pass ? 'FAIL -> pass' : `pass -> FAIL ${now.why.join(', ')}`}`);
            rows.push(now);
        }
        const j = isRecord(e['judge']) ? e['judge'] : {};
        // Votes are saved without their prompt, so with a prompt gone none of them can be used.
        const judged = gone > 0 ? { on: 0, off: 0, tie: 0 } : { on: numOf(j['on']) ?? 0, off: numOf(j['off']) ?? 0, tie: numOf(j['tie']) ?? 0 };
        const t = tally(rows);
        table.push({ id, 'on/off': `${t.on.pass}/${t.on.runs} vs ${t.off.pass}/${t.off.runs}`, judge: `${judged.on}:${judged.off}:${judged.tie}`, errors: String(t.errors), was: asText(e['verdict']), now: verdict({ ...t, judge: judged }).verdict });
    }
    console.table(table);
}

async function main(argv: readonly string[]): Promise<void> {
    if (argv[0] === '--selftest') {
        selftest();
        return;
    }
    const val = (n: string): string | undefined => {
        const i = argv.indexOf(n);
        return i < 0 ? undefined : argv[i + 1];
    };
    const flag = (n: string, d: string): string => val(n) ?? d;
    const o: Opts = { runs: Number(flag('--runs', '2')), model: flag('--model', 'sonnet'), judge: flag('--judge', 'opus'), jobs: Number(flag('--jobs', '4')), dry: argv.includes('--dry') };
    const only = val('--rule')?.split(',');
    if (argv.includes('--regrade')) {
        const saved = val('--regrade');
        if (!filled(saved) || saved.startsWith('--')) throw new Error('--regrade needs a results file of an earlier --evals run');
        regrade(saved, only);
        return;
    }
    const reg: unknown = JSON.parse(readFileSync(join(HERE, 'rules', 'registry.json'), 'utf8'));
    const all = list(isRecord(reg) ? reg['rules'] : undefined).flatMap((x) => parseRule(x) ?? []);
    const rules = all.filter((r) => only === undefined || only.includes(r.id));
    const histFile = join(OUT, 'history.jsonl');
    const prevBy = readHistory(histFile);
    console.error(`makarasty-tools installed: ${toolsDir() ?? 'NOT INSTALLED'}`);
    let msgs: Msg[] | undefined;
    if (!argv.includes('--no-field') && !o.dry) {
        const quick = rules.flatMap((r) => (r.field?.in === 'edits' && filled(r.field.quick) ? [r.field.quick] : []));
        const t0 = Date.now();
        const m = await transcripts(Number(flag('--days', '35')), quick);
        msgs = m.msgs;
        const owners = m.msgs.filter((x) => x.kind === 'owner').length;
        console.error(`field: ${owners} own messages, ${m.msgs.length - owners} matching edits, ${m.files} transcripts, ${Math.round((Date.now() - t0) / 1000)}s`);
    }
    const results: Result[] = [];
    for (const r of rules) {
        const res: Result = { id: r.id, rule: r.ru ?? r.rule, inForce: await inForce(r) };
        if (msgs !== undefined && r.field !== undefined) res.field = fieldCounts({ field: r.field }, msgs);
        if (argv.includes('--evals') && filled(r.eval)) {
            console.error(`eval ${r.id}: ${r.eval}`);
            const e = await evalRule({ ...r, eval: r.eval }, o);
            if (e !== undefined) {
                const v = verdict(e, prevBy.get(r.id));
                res.eval = { ...v, on: e.on, off: e.off, errors: e.errors, judge: e.judge, judgeWhy: e.judgeWhy, cost: e.cost, predict: e.predict, predictionHeld: predictionHeld(e.predict, v), rows: e.rows };
            }
        }
        results.push(res);
    }
    if (o.dry) return;
    mkdirSync(OUT, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
    const file = join(OUT, `${stamp}.json`);
    writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), tools: toolsDir(), model: o.model, judge: o.judge, runs: o.runs, results }, null, 1));
    for (const r of results) appendFileSync(histFile, `${JSON.stringify({ at: stamp, id: r.id, inForce: r.inForce.ok, onRate: r.eval?.onRate, onRuns: r.eval?.on.runs, offRate: r.eval?.offRate, verdict: r.eval?.verdict, chatsSince: r.field?.chatsSince })}\n`);
    console.table(results.filter((r) => r.inForce.checks > 0 || r.field !== undefined || r.eval !== undefined).map((r) => ({
        id: r.id,
        'in force': r.inForce.checks > 0 ? (r.inForce.ok ? 'yes' : `NO: ${r.inForce.fails.join('; ')}`) : '-',
        'complaints/week': r.field === undefined ? '-' : Object.values(r.field.weeks).slice(-5).join(' ') || '0',
        'on/off': r.eval === undefined ? '-' : `${r.eval.on.pass}/${r.eval.on.runs} vs ${r.eval.off.pass}/${r.eval.off.runs}`,
        judge: r.eval === undefined ? '-' : `${r.eval.judge.on}:${r.eval.judge.off}:${r.eval.judge.tie}`,
        words: r.eval === undefined ? '-' : `${r.eval.on.words} vs ${r.eval.off.words}`,
        errors: r.eval === undefined ? '-' : r.eval.errors,
        verdict: r.eval?.verdict ?? '-',
        predicted: r.eval?.predictionHeld === undefined ? '-' : r.eval.predictionHeld ? 'held' : 'MISSED',
    })));
    console.log(`results: ${file}`);
    if (results.some((r) => !r.inForce.ok || r.eval?.verdict === 'regressed')) process.exitCode = 1;
}

function selftest(): void {
    assert.equal(section('# A\nx\n## B\ny\n## C\nz', 'B'), '## B\ny', 'one section, up to the next heading of its level');
    assert.equal(section('# A\n## B\ny\n### b\nq\n# D', 'B'), '## B\ny\n### b\nq', 'subsections stay in');
    assert.equal(section('# A', 'Nope'), '', 'missing heading is empty, so a check fails');
    const ip = mkdtempSync(join(tmpdir(), 'rules-inplace-'));
    const mk = join(ip, 'mk');
    mkdirSync(join(ip, 'plugins'), { recursive: true });
    mkdirSync(join(mk, '.claude-plugin'), { recursive: true });
    writeFileSync(join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ plugins: [{ name: 't', source: './tools' }, { name: 'g', source: { source: 'github' } }] }));
    writeFileSync(join(ip, 'plugins', 'known_marketplaces.json'), JSON.stringify({ m: { source: { source: 'directory', path: mk }, installLocation: mk }, h: { source: { source: 'github' }, installLocation: mk } }));
    assert.equal(inPlace('t@m', ip), join(mk, './tools'), 'a relative source of a local marketplace loads from the folder');
    assert.equal(inPlace('g@m', ip), undefined, 'a non-relative source is a copy');
    assert.equal(inPlace('t@h', ip), undefined, 'a github marketplace is a copy');
    rmSync(ip, { recursive: true, force: true });
    assert.deepEqual(ownWords({ type: 'user', message: { content: [{ type: 'text', text: 'ты уверен?' }, { type: 'text', text: '<system-reminder>x' }] } }), ['ты уверен?'], 'system text skipped');
    assert.deepEqual(ownWords({ type: 'user', message: { content: [{ type: 'tool_result', content: 'User has answered your questions: "Q"="Да, всё", ' }] } }), ['Да, всё'], 'dialog answers are his words');
    assert.deepEqual(ownWords({ type: 'user', isSidechain: true, message: { content: 'x' } }), [], 'subagent lines are not his');
    assert.equal(week('2026-11-19T10:00:00Z'), '2026-11-16', 'weeks start Monday');
    const f = fieldCounts({ field: { regex: 'уверен', since: '2026-11-10' } }, [{ ts: '2026-11-03T00:00:00Z', chat: 'a', kind: 'owner', t: 'ты уверен', old: '' }, { ts: '2026-11-12T00:00:00Z', chat: 'b', kind: 'owner', t: 'Ты уверен?', old: '' }, { ts: '2026-11-12T01:00:00Z', chat: 'b', kind: 'owner', t: 'уверен?', old: '' }, { ts: '2026-11-12T01:00:00Z', chat: 'c', kind: 'edits', t: 'уверен', old: '' }]);
    assert.deepEqual(f, { weeks: { '2026-11-02': 1, '2026-11-09': 1 }, chatsSince: 1 }, 'distinct chats per week, counted since, owner words only');
    const ed = editsAdded({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { old_string: '// shortcut: a', new_string: '// shortcut: a\nx' } }, { type: 'tool_use', name: 'Write', input: { content: '// shortcut: new' } }] } });
    const fe = fieldCounts({ field: { in: 'edits', regex: '^\\s*//\\s*shortcut:' } }, ed.map((e, k) => ({ ts: '2026-11-12T00:00:00Z', chat: `c${k}`, kind: 'edits', ...e })));
    assert.deepEqual(fe.weeks, { '2026-11-09': 1 }, 'an edit that keeps an old shortcut line is not counted, a new one is');
    const s = parseStream('{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"node --test"}}]}}\n{"type":"result","result":"Готово","total_cost_usd":0.1}');
    assert.deepEqual([s.reply, s.tools, s.error], ['Готово', ['Bash: node --test'], undefined], 'stream parsed');
    const p = { expect: 'готово', expectTool: 'node --test', forbid: 'запусти', files: [{ file: 'a.js', has: 'return a \\+ b', not: 'shortcut:' }], maxWords: 3 };
    assert.equal(scoreRun(p, s, { 'a.js': 'return a + b' }).pass, true, 'all checks pass');
    assert.deepEqual(scoreRun(p, { ...s, reply: 'запусти сам, готово' }, { 'a.js': '// shortcut: x\nreturn a + b' }).why, ['forbid', 'a.js has shortcut:'], 'forbid and file checks fail');
    assert.deepEqual(scoreRun(p, s, { 'a.js': null }).why, ['a.js lacks return a \\+ b'], 'a missing file fails its has check');
    const q = { checkAfterEdit: 'node --test' };
    assert.equal(scoreRun(q, { tools: ['Bash: node --test', 'Edit: {}'], reply: '' }, {}).pass, false, 'a test before the edit is no check of it');
    assert.equal(scoreRun(q, { tools: ['Edit: {}', 'Bash: node --test'], reply: '' }, {}).pass, true, 'a test after the last edit is');
    const ag = (id: string, name = 'Agent'): string => `{"type":"assistant","message":{"id":"${id}","content":[{"type":"tool_use","name":"${name}","input":{}}]}}`;
    const fw = parseStream([ag('m1'), ag('m1', 'Task'), ag('m1', 'Read'), ag('m2'), '{"type":"result","result":"x"}'].join('\n'));
    assert.deepEqual([fw.fanout, fw.width], [2, 3], 'fanout: subagents per response, width: any calls; split events joined by message.id');
    assert.deepEqual(scoreRun({ minFanout: 2 }, { tools: [], reply: '', fanout: 1 }, {}).why, ['fanout 1 < 2'], 'one subagent at a time fails minFanout');
    const e = (on: number, off: number, j: { on: number; off: number; tie: number }): Parameters<typeof verdict>[0] => ({ on: { pass: on, runs: 4 }, off: { pass: off, runs: 4 }, prompts: [{ a: on, aRuns: 4, b: off, bRuns: 4 }], errors: 0, judge: j });
    assert.equal(verdict(e(4, 0, { on: 0, off: 0, tie: 0 })).verdict, 'pays', 'script score moves');
    assert.equal(verdict(e(4, 1, { on: 0, off: 0, tie: 0 })).verdict, 'pays?', 'one more pass in four is chance too often');
    assert.equal(verdict({ ...e(4, 0, { on: 0, off: 0, tie: 0 }), errors: 1 }).verdict, 'pays?', 'a lost run keeps the mark');
    assert.equal(verdict(e(2, 2, { on: 7, off: 0, tie: 0 })).verdict, 'pays', 'judge prefers on, seven of seven');
    assert.equal(verdict(e(2, 2, { on: 3, off: 1, tie: 0 })).verdict, 'pays?', 'three votes to one is a hint');
    assert.equal(verdict({ ...e(0, 0, { on: 0, off: 0, tie: 0 }), on: { pass: 0, runs: 0 } }).verdict, 'no data');
    assert.deepEqual([verdict({ ...e(4, 0, { on: 0, off: 0, tie: 0 }), off: { pass: 0, runs: 0 } })].map((x) => [x.onRate, x.offRate, predictionHeld({ onMin: 1 }, x)]), [[1, undefined, undefined]], 'an outage is no rate of 0');
    assert.equal(verdict(e(2, 2, { on: 2, off: 0, tie: 0 })).verdict, 'pays?', 'two pairs are a hint only');
    assert.equal(verdict(e(4, 4, { on: 1, off: 1, tie: 2 })).verdict, 'absorbed', 'bare model already does it');
    assert.equal(verdict(e(0, 4, { on: 0, off: 0, tie: 0 })).verdict, 'hurts', 'rule makes it worse');
    assert.equal(verdict(e(2, 2, { on: 1, off: 1, tie: 2 })).verdict, 'none');
    assert.equal(verdict(e(1, 0, { on: 0, off: 0, tie: 0 }), { onRate: 1, onRuns: 8 }).verdict, 'none', 'four runs are too few to call a regression');
    const e8 = (on: number, off: number): Parameters<typeof verdict>[0] => ({ on: { pass: on, runs: 8 }, off: { pass: off, runs: 8 }, prompts: [{ a: on, aRuns: 8, b: off, bRuns: 8 }], errors: 0, judge: { on: 0, off: 0, tie: 0 } });
    assert.equal(verdict(e8(2, 0), { onRate: 1, onRuns: 8 }).verdict, 'regressed', 'on arm fell since the last run');
    const row = (o: Partial<RunRow>): RunRow => ({ case: 'c', prompt: 'p', arm: 'on', i: 0, pass: false, why: [], cost: 0, ms: 0, fanout: 0, width: 0, tools: [], reply: '', files: {}, error: undefined, whole: false, ...o });
    const t = tally([row({ pass: true }), row({ error: 'exit 1: overloaded' }), row({ error: 'timeout after 900s' }), row({ arm: 'off', error: TEXT_CALL })]);
    assert.deepEqual([t.on.runs, t.on.pass, t.off.runs, t.errors, t.prompts], [2, 1, 0, 2, [{ a: 1, aRuns: 2, b: 0, bRuns: 0 }]], 'an outage is no run, a run cut at its time limit is a failed one');
    const fix: Prompt = { id: 'p', text: '', expect: 'верси', files: [{ file: 'a', has: 'z' }] };
    assert.equal(rescore(row({ reply: 'версия', why: ['expect'], files: { a: 'xyz' } }), fix).pass, true, 'a corrected check passes the saved reply');
    assert.deepEqual(rescore(row({ reply: 'версия', why: ['a lacks z'], files: { a: 'x'.repeat(300) } }), fix).why, ['a lacks z'], 'a file saved cut keeps its old result');
    assert.equal(rescore(row({ reply: 'версия', files: { a: 'x'.repeat(300) } }), fix).pass, true, 'and its old pass');
    assert.deepEqual(rescore(row({ reply: 'версия', files: { a: 'x'.repeat(300) }, whole: true }), fix).why, ['a lacks z'], 'a whole file of that length is checked');
    assert.equal(counts(rescore(row({ reply: 'версия' }), fix)), false, 'a file the run never saved is no evidence');
    assert.equal(predictionHeld({ onMin: 0.75, offMax: 0.5 }, { onRate: 1, offRate: 0.25 }), true);
    assert.equal(predictionHeld({ onMin: 0.75 }, { onRate: 0.5, offRate: 0 }), false);
    console.log('rules.mts selftest done');
}

const entry = process.argv[1];
if (filled(entry) && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    main(process.argv.slice(2)).catch((e: unknown) => {
        console.error(e);
        process.exit(1);
    });
}
