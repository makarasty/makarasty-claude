#!/usr/bin/env node
// ledger.mts - one README row per skill, hook, command and agent: what it does, why it exists, the proof, a status, the last audit.
//
//   node ledger.mts             check (exit 1 on a failure): every tool on disk has one row and every row a tool, every
//                               proof names an entry that exists, a useful or noisy status rests on a measurement, and the
//                               README tables are what docs/LEDGER.json renders to; rows whose tool changed after the row
//                               was last checked are listed to re-judge (a warning, not a failure); a command or SKILL.md
//                               with an unescaped `$` before a digit fails too
//   node ledger.mts --write     rewrite the README tables from docs/LEDGER.json, then check
//   node ledger.mts --selftest
//
// The owner, 2026-12-11: «рядом с каждым тейком должен быть факт, который это проверяет … или бенчмарк … без бенчмарка не
// доказано», and audits «нигде ничего логично не записано». The rows are judged by hand (a status is a judgement); this script
// only keeps them honest against the repo, and release.mts runs it so a stale row is caught on every release.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

type Status = 'useful' | 'noisy' | 'unused' | 'unproven';
interface Proof { readonly ref: string; readonly says: string }
interface Audit { readonly date: string; readonly name: string; readonly source: string }
interface Row {
    readonly id: string;
    readonly what: string;
    readonly why: string;
    readonly whyRefs: readonly string[];
    // A tool id when an earlier addition of this repo made the problem this tool fixes; unset when the problem came from outside.
    readonly causedBy?: string | undefined;
    readonly proof: readonly Proof[];
    readonly status: Status;
    readonly audit?: { readonly id: string; readonly result: string } | undefined;
    readonly checked: string;
}
interface Ledger { readonly audits: Readonly<Record<string, Audit>>; readonly tools: readonly Row[] }
interface Known { readonly m: ReadonlySet<string>; readonly c: ReadonlySet<string>; readonly r: ReadonlySet<string>; readonly exists: (p: string) => boolean }

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LEDGER = 'docs/LEDGER.json';
const BEGIN = '<!-- ledger:begin';
const END = '<!-- ledger:end -->';
const STATUS: Readonly<Record<Status, string>> = { useful: '✅', noisy: '🔇', unused: '💤', unproven: '❔' };
const FAMILIES: readonly (readonly [string, string])[] = [
    ['skill', 'Skills (makarasty-tools, `/makarasty-tools:<name>`)'],
    ['hook', 'Hooks (always on; `fleet-gate` is the fleet plugin\'s, the rest makarasty-tools\')'],
    ['cmd', 'Fleet commands (`/makarasty:<name>`)'],
    ['agent', 'Agents (`tools-` ones ship with makarasty-tools, the rest with the fleet)'],
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const isStatus = (v: string): v is Status => v === 'useful' || v === 'noisy' || v === 'unused' || v === 'unproven';

function parseRow(x: unknown): Row {
    const o = isRecord(x) ? x : {};
    const status = str(o['status']);
    const a = o['audit'];
    const causedBy = str(o['causedBy']);
    return {
        id: str(o['id']), what: str(o['what']), why: str(o['why']), whyRefs: strs(o['whyRefs']),
        causedBy: causedBy === '' ? undefined : causedBy,
        proof: (Array.isArray(o['proof']) ? o['proof'] : []).map((p) => (isRecord(p) ? { ref: str(p['ref']), says: str(p['says']) } : { ref: '', says: '' })),
        status: isStatus(status) ? status : 'unproven',
        audit: isRecord(a) ? { id: str(a['id']), result: str(a['result']) } : undefined,
        checked: str(o['checked']),
    };
}

export function parseLedger(text: string): Ledger {
    const j: unknown = JSON.parse(text);
    const o = isRecord(j) ? j : {};
    const audits: Record<string, Audit> = {};
    const raw = o['audits'];
    if (isRecord(raw)) for (const [k, v] of Object.entries(raw)) if (isRecord(v)) audits[k] = { date: str(v['date']), name: str(v['name']), source: str(v['source']) };
    return { audits, tools: (Array.isArray(o['tools']) ? o['tools'] : []).map(parseRow) };
}

// The hooks a plugin registers: `import { register as x } from './name.ts'` in its hooks module, in either brace order.
export const registered = (src: string): string[] => [...src.matchAll(/import \{[^}]*\bregister as \w+[^}]*\} from '\.\/([\w-]+)\.ts'/gu)].map((m) => m[1] ?? '');

// Every tool on disk, with the paths whose change makes its row stale.
export function inventory(repo: string = REPO): Map<string, string[]> {
    const tools = new Map<string, string[]>();
    const md = (dir: string, prefix: string): void => {
        for (const f of readdirSync(join(repo, dir))) if (f.endsWith('.md')) tools.set(`${prefix}${f.slice(0, -3)}`, [`${dir}/${f}`]);
    };
    for (const d of readdirSync(join(repo, 'tools/skills'), { withFileTypes: true })) {
        if (d.isDirectory() && existsSync(join(repo, 'tools/skills', d.name, 'SKILL.md'))) tools.set(`skill:${d.name}`, [`tools/skills/${d.name}/`]);
    }
    for (const f of ['index.ts', 'gates.ts', 'path-guard.ts']) {
        for (const n of registered(readFileSync(join(repo, 'tools/hooks', f), 'utf8'))) tools.set(`hook:${n}`, [`tools/hooks/${n}.ts`]);
    }
    const root: unknown = JSON.parse(readFileSync(join(repo, 'hooks/hooks.json'), 'utf8'));
    for (const m of strs(isRecord(root) ? root['modules'] : undefined)) {
        const n = m.replace(/^\.\//u, '').replace(/\.ts$/u, '');
        tools.set(`hook:fleet-${n}`, [`hooks/${n}.ts`, 'hooks/']);
    }
    md('commands', 'cmd:');
    md('agents', 'agent:');
    md('tools/agents', 'agent:tools-');
    return tools;
}

export function known(repo: string = REPO): Known {
    const meas = readFileSync(join(repo, 'docs/MEASUREMENTS.md'), 'utf8');
    const compl = readFileSync(join(repo, 'docs/COMPLAINTS.md'), 'utf8');
    const reg: unknown = JSON.parse(readFileSync(join(repo, 'tools/skills/forge/rules/registry.json'), 'utf8'));
    const rules = isRecord(reg) && Array.isArray(reg['rules']) ? reg['rules'] : [];
    return {
        m: new Set([...meas.matchAll(/^## (M\d+)\b/gmu)].map((x) => x[1] ?? '')),
        c: new Set([...compl.matchAll(/^\| ([CTP]\d+) \|/gmu)].map((x) => x[1] ?? '')),
        r: new Set(rules.map((x) => (isRecord(x) ? str(x['id']) : ''))),
        exists: (p) => existsSync(join(repo, p.replace(/[#:].*$/u, ''))),
    };
}

const isMeasure = (ref: string): boolean => /^M\d+$/u.test(ref);
export function refOk(ref: string, k: Known): boolean {
    if (isMeasure(ref)) return k.m.has(ref);
    if (/^[CTP]\d+$/u.test(ref)) return k.c.has(ref);
    if (/^R\d{3}$/u.test(ref)) return k.r.has(ref);
    return /[./]/u.test(ref) && k.exists(ref);
}

export function problems(l: Ledger, tools: ReadonlyMap<string, readonly string[]>, k: Known): string[] {
    const out: string[] = [];
    const ids = new Set<string>();
    for (const r of l.tools) {
        const at = r.id === '' ? 'a row with no id' : r.id;
        if (ids.has(r.id)) out.push(`${at}: two rows`);
        ids.add(r.id);
        if (!tools.has(r.id)) out.push(`${at}: no such tool on disk (removed or renamed? drop or rename the row)`);
        if (r.what === '' || r.why === '') out.push(`${at}: what or why is empty`);
        if (!/^\d{4}-\d\d-\d\d$/u.test(r.checked)) out.push(`${at}: checked is not a YYYY-MM-DD date`);
        for (const ref of [...r.whyRefs, ...r.proof.map((p) => p.ref)]) if (!refOk(ref, k)) out.push(`${at}: ${ref} names no entry (Mnn in MEASUREMENTS, C/T/P in COMPLAINTS, Rnnn in the registry, or a repo path)`);
        if (r.proof.some((p) => p.says === '')) out.push(`${at}: a proof says nothing`);
        if (r.status !== 'unproven' && !r.proof.some((p) => isMeasure(p.ref))) out.push(`${at}: ${r.status} with no measurement (Mnn) in its proof`);
        if (r.causedBy !== undefined && !tools.has(r.causedBy)) out.push(`${at}: causedBy ${r.causedBy} is no tool`);
        if (r.audit !== undefined && l.audits[r.audit.id] === undefined) out.push(`${at}: audit ${r.audit.id} is not in audits`);
    }
    for (const id of tools.keys()) if (!ids.has(id)) out.push(`${id}: a tool with no row (add one to ${LEDGER})`);
    return out;
}

const cell = (s: string): string => s.replace(/\|/gu, '\\|').replace(/\n/gu, ' ');
const ref = (r: string): string => (r.includes('/') ? `[\`${r.replace(/^.*\/(?=[^/])/u, '')}\`](${r})` : r);

export function render(l: Ledger): string {
    const count = (s: Status): number => l.tools.filter((r) => r.status === s).length;
    const lines = [
        `${BEGIN} generated by tools/skills/forge/ledger.mts from ${LEDGER}: edit the JSON, then node tools/skills/forge/ledger.mts --write -->`,
        `**${l.tools.length} tools: ${STATUS.useful} ${count('useful')} useful · ${STATUS.noisy} ${count('noisy')} noisy · ${STATUS.unused} ${count('unused')} unused · ${STATUS.unproven} ${count('unproven')} не доказано.**`,
        '',
        `${STATUS.useful} useful: a measurement shows it does its job. ${STATUS.noisy} noisy: a measurement shows it mostly misfires ` +
        `(for a guard: the blocks that were read saved nothing). ${STATUS.unused} unused: measured at no use in 30 days (a guard that never fires is not counted unused). ` +
        `${STATUS.unproven} не доказано: no measurement of its value, or the measurements disagree; a use count or a unit test in the proof shows it runs, not that it helps.`,
        '',
        'Mnn is an entry in [`docs/MEASUREMENTS.md`](docs/MEASUREMENTS.md); Cnn (held by code) and Tnn (held by text only) are complaints with the ' +
        'owner\'s words in [`docs/COMPLAINTS.md`](docs/COMPLAINTS.md); Rnnn is a rule in [`registry.json`](tools/skills/forge/rules/registry.json). ' +
        'In use counts, S is a call by the model and T a command you typed. "Caused by" marks a problem an earlier tool of this repo made. ' +
        'In the last audit, "(open)" is not fixed yet and "(owner decision)" waits on you; versions like 1.20.144 are makarasty-tools releases ' +
        '([`CHANGELOG.md`](CHANGELOG.md)). Audits are listed under the tables.',
    ];
    for (const [kind, title] of FAMILIES) {
        const rows = l.tools.filter((r) => r.id.startsWith(`${kind}:`));
        if (rows.length === 0) continue;
        lines.push('', `### ${title}`, '', '| | Tool | What it does | Why it exists | Proof | Last audit |', '|---|---|---|---|---|---|');
        for (const r of rows) {
            const why = [r.why, r.whyRefs.join(', '), r.causedBy === undefined ? '' : `caused by \`${r.causedBy.replace(/^\w+:/u, '')}\``].filter((s) => s !== '').join(' · ');
            const proof = r.proof.length === 0 ? 'не доказано' : r.proof.map((p) => `${ref(p.ref)}: ${p.says}`).join('; ');
            const a = r.audit === undefined ? undefined : l.audits[r.audit.id];
            const audit = a === undefined || r.audit === undefined ? 'none' : `${a.date} ${a.name}: ${r.audit.result}`;
            lines.push(`| ${STATUS[r.status]} | \`${r.id.replace(/^\w+:/u, '')}\` | ${cell(r.what)} | ${cell(why)} | ${cell(proof)} | ${cell(audit)} |`);
        }
    }
    lines.push('', '### Audits', '', '| Id | Date | What | Source |', '|---|---|---|---|');
    for (const [id, a] of Object.entries(l.audits).sort((x, y) => y[1].date.localeCompare(x[1].date))) lines.push(`| ${id} | ${a.date} | ${cell(a.name)} | ${cell(a.source)} |`);
    lines.push(END);
    return lines.join('\n');
}

export function splice(readme: string, table: string): string | undefined {
    const b = readme.indexOf(BEGIN);
    const e = readme.indexOf(END);
    return b < 0 || e < b ? undefined : readme.slice(0, b) + table + readme.slice(e + END.length);
}

// Claude Code puts the command's first arguments in place of `$0`, `$1` ... in a command or skill text, `$8.29` included
// (2026-11-13: a handoff's awk got a word of the request for `$1`). One backslash keeps the literal, two do not. An
// argument that is meant stands alone in a code span: `$1`.
export function bareArgs(text: string): number[] {
    return text.split('\n').flatMap((line, i) => (/(?<!(?<!\\)\\)\$\d/u.test(line.replace(/`\$\d`/gu, '')) ? [i + 1] : []));
}

// Rows whose tool has a commit dated after the row's checked date.
function stale(l: Ledger, tools: ReadonlyMap<string, readonly string[]>): string[] {
    const since = l.tools.map((r) => r.checked).filter((d) => d !== '').sort()[0];
    if (since === undefined) return [];
    let log = '';
    try {
        log = execFileSync('git', ['-C', REPO, 'log', `--since=${since}`, '--format=@%cs', '--name-only'], { encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true });
    } catch {
        return ['(git log failed: staleness not checked)'];
    }
    const newest = new Map<string, string>();
    let day = '';
    for (const line of log.split('\n')) {
        if (line.startsWith('@')) day = line.slice(1);
        else if (line !== '' && !newest.has(line)) newest.set(line, day);
    }
    return l.tools.flatMap((r) => {
        const paths = tools.get(r.id) ?? [];
        const changed = [...newest].filter(([f, d]) => d > r.checked && paths.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p))).map(([, d]) => d).sort().at(-1);
        return changed === undefined ? [] : [`${r.id} (checked ${r.checked}, changed ${changed})`];
    });
}

function main(argv: readonly string[]): number {
    const l = parseLedger(readFileSync(join(REPO, LEDGER), 'utf8'));
    const tools = inventory();
    const readmePath = join(REPO, 'README.md');
    const readme = readFileSync(readmePath, 'utf8');
    const table = render(l);
    if (argv.includes('--write')) {
        const next = splice(readme, table);
        if (next === undefined) {
            console.error(`README.md has no ${BEGIN} ... ${END} markers`);
            return 1;
        }
        if (next !== readme) writeFileSync(readmePath, next);
    }
    const bad = problems(l, tools, known());
    const now = readFileSync(readmePath, 'utf8');
    if (splice(now, table) !== now) bad.push(`README.md tables differ from ${LEDGER}: run node tools/skills/forge/ledger.mts --write`);
    for (const [id, [p = '']] of tools) {
        const f = id.startsWith('skill:') ? `${p}SKILL.md` : id.startsWith('cmd:') ? p : '';
        if (f !== '') for (const n of bareArgs(readFileSync(join(REPO, f), 'utf8'))) bad.push(`${f}:${n}: an unescaped $ before a digit is replaced by the command's argument; write \\$`);
    }
    const old = stale(l, tools);
    if (old.length > 0) console.log(`ledger: ${old.length} row(s) whose tool changed after the row was checked; re-judge them and update checked:\n  ${old.join('\n  ')}`);
    if (bad.length > 0) {
        console.error(`ledger: ${bad.length} problem(s):\n  ${bad.join('\n  ')}`);
        return 1;
    }
    console.log(`ledger OK: ${l.tools.length} rows, one per tool on disk, every proof resolves, README current`);
    return 0;
}

function selftest(): void {
    assert.deepEqual(registered("import { register as a } from './a-guard.ts'\nimport { x, register as b } from './b.ts'\nimport { y } from './c.ts'"), ['a-guard', 'b']);
    const k: Known = { m: new Set(['M1']), c: new Set(['C1']), r: new Set(['R001']), exists: (p) => p === 'a/b.ts' };
    const row = (o: Partial<Row>): Row => ({ id: 'skill:x', what: 'w', why: 'y', whyRefs: [], proof: [], status: 'unproven', checked: '2026-12-11', ...o });
    const tools = new Map([['skill:x', ['tools/skills/x/']], ['skill:y', ['tools/skills/y/']]]);
    const p = problems({ audits: {}, tools: [row({ status: 'useful', proof: [{ ref: 'a/b.ts', says: 'unit' }], whyRefs: ['C9'] })] }, tools, k);
    assert.ok(p.some((s) => s.includes('useful with no measurement')), 'useful needs an Mnn');
    assert.ok(p.some((s) => s.includes('C9 names no entry')), 'a missing complaint is caught');
    assert.ok(p.some((s) => s.startsWith('skill:y: a tool with no row')), 'a tool with no row is caught');
    assert.deepEqual(problems({ audits: {}, tools: [row({ status: 'noisy', proof: [{ ref: 'M1', says: 's' }] }), row({ id: 'skill:y' })] }, tools, k), []);
    const t = render({ audits: {}, tools: [row({ what: 'a | b' })] });
    assert.ok(t.includes('a \\| b') && t.includes('| ❔ | `x` |') && t.includes('| не доказано |'), 'pipes escaped, empty proof says не доказано');
    assert.equal(splice(`a\n${BEGIN} x -->\nold\n${END}\nb`, 'T'), 'a\nT\nb');
    assert.equal(splice('no markers', 'T'), undefined);
    assert.deepEqual(bareArgs("ok\nawk '$1>5'\ncost $8.29\ntwo \\\\$1"), [2, 3, 4], 'a bare $ before a digit is caught, a doubled backslash too');
    assert.deepEqual(bareArgs("awk '\\$1>5' costs \\$8.29, $ARGUMENTS and ${X}"), [], 'an escaped one passes');
    assert.deepEqual(bareArgs('Migrate the `$0` component to `$1`.'), [], 'a real argument, alone in a code span, passes');
    console.log('ledger.mts selftest done');
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    if (process.argv.includes('--selftest')) selftest();
    else process.exitCode = main(process.argv.slice(2));
}
