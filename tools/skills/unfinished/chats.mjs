#!/usr/bin/env node
// chats.mjs - what do the other chats of this project still leave open? Reads the Claude Code transcripts
// of one project (and its worktrees) and prints, per chat, what the model needs to judge it: the first and
// last human prompts, the last assistant text, files edited, open todos, commit/push counts, and which of the
// edited files are still uncommitted. It judges nothing. Chats of the same project in other agents (Codex) come from
// the history index and are listed after the Claude chats.
//
//   node chats.mjs [--cwd <dir>] [--days 7] [--limit 40] [--self <session-id>] [--json] [--all]
//
// Ledger: ${config dir}/makarasty/unfinished/<basename of the main project path>.md, lines `- <id8> | <verdict> | <YYYY-MM-DD> | <why>`.
// A chat with a line there is hidden until it has a message newer than that day (`later:<date>`: until that date); --all shows them.
//   node chats.mjs --selftest
//
// Transcripts: ${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<cwd with every non-alphanumeric as ->/*.jsonl, all accounts share them.
// Desktop titles and accounts come from the history skill's profile join when the Desktop app's session folders exist.
//
// Task* todo ids are assumed sequential from 1 per chat; upgrade if a transcript breaks that.
// An assistant line over 2 MB is not parsed; its timestamp, last text tail and edit paths come from regexes over its
// first and last 64 KB, so an edit in the middle of it can be missed. Such chats are counted and marked as partly read.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { allAdapters } from '../history/adapters/index.mjs';
import { openFresh } from '../history/lib.mjs';
import { desktopChats } from '../history/profiles.mjs';
import { lastExchange, projectSessions } from '../history/query.mjs';
import { envFirst, isObj, jsonObj, orElse, parseJson, str } from '../history/util.mjs';
const BIG = 2 * 1024 * 1024;
const LIVE_MS = 5 * 60 * 1000;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
const WIN = process.platform === 'win32';
const WINDOW = 64 * 1024;
const NOISE = /<(system-reminder|command-[a-z]+|local-command-[a-z]+|task-notification)>[\s\S]*?<\/\1>/ug;
export const slugOf = (cwd) => resolve(cwd).replace(/[^A-Za-z0-9]/ug, '-');
const clip = (s, n) => { const t = (s ?? '').replace(/\s+/ug, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// Hides pasted credentials in anything that gets printed. Over-masking is fine; leaking is not.
const MASKED = '‹masked›';
const SECRETS = [
    [/\bBearer\s+\S+/ugi, `Bearer ${MASKED}`],
    // the scheme starts a word: unanchored this was quadratic (40k chars 2.4 s; 1 MB never returned)
    [/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/ugi, `$1${MASKED}@`],
    [/(password|passwd|пароль|token|secret|api[_-]?key|x-api-key)(["']?\s*[:=]\s*)["']?[^\s"']+/ugi, `$1$2${MASKED}`],
    [/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/ug, MASKED],
    [/(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/ug, MASKED],
    [/(?<![A-Za-z0-9])xox[abp]-[A-Za-z0-9-]{10,}/ug, MASKED],
    [/(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/ug, MASKED],
    [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/ug, MASKED],
    [/(?<![A-Za-z0-9])[0-9a-f]{32,}(?![A-Za-z0-9])/ugi, MASKED],
    // runs are found first and judged after: lookaheads inside the pattern are quadratic on a long run
    [/[A-Za-z0-9+/]{32,}={0,2}/ug, (m) => (/\d/u.test(m) && /[A-Z]/u.test(m) && /[a-z]/u.test(m) ? MASKED : m)],
];
export const mask = (s) => SECRETS.reduce((t, [re, to]) => (typeof to === 'string' ? t.replace(re, to) : t.replace(re, to)), s ?? '');
// head and tail of a long text: a closing question lives at the end
const cut = (s, n = 600) => { const t = (s ?? '').replace(/\s+/ug, ' ').trim(); return t.length > n ? t.slice(0, 150) + ' … ' + t.slice(-(n - 150)) : t; };
const norm = (p) => p.replace(/\\/ug, '/').replace(/\/+$/u, '');
const key = (p) => (WIN || process.platform === 'darwin' ? norm(p).toLowerCase() : norm(p));
// Human text of a user line, or null when the line is a tool result, meta, a compaction summary or only noise.
export function humanText(o) {
    if (o['isMeta'] === true || o['isCompactSummary'] === true || o['isSidechain'] === true)
        return null;
    const c = isObj(o['message']) ? o['message']['content'] : undefined;
    let raw;
    if (typeof c === 'string')
        raw = c;
    else if (Array.isArray(c)) {
        if (c.some((b) => isObj(b) && b['type'] === 'tool_result'))
            return null;
        raw = c.filter((b) => isObj(b) && b['type'] === 'text').map((b) => String(b['text'])).join('\n');
    }
    else
        return null;
    const cmd = /<command-name>\s*([^<]+?)\s*<\/command-name>/u.exec(raw)?.[1];
    const text = raw.replace(NOISE, '').trim();
    if (/^\[Request interrupted/u.test(text))
        return null;
    const out = orElse(text, cmd ?? '');
    return out ? { text: out, cmd } : null;
}
export const endsWithQuestion = (t) => /[?？][\s)"'»*_`]*$/u.test((t ?? '').trim());
// True the first time a tool_use id is seen: a transcript can repeat a line, and one id is one call.
function firstSight(seen, b) {
    const id = str(b['id']);
    if (id === undefined)
        return true;
    if (seen.has(id))
        return false;
    seen.add(id);
    return true;
}
// Streams one transcript; returns the facts about its main chain, or null when it has no human prompt.
export async function scanFile(file) {
    const s = {
        id: file.replace(/^.*[\\/]/u, '').replace(/\.jsonl$/u, ''), file, title: null, first: null, firstTs: null, start: null, last: null,
        prompts: [], sig: [], partial: 0, lastText: null, edited: new Set(), commits: 0, pushes: 0, handoff: false, todos: null,
    };
    const tasks = new Map();
    const seen = new Set();
    const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
        const isUser = line.includes('"type":"user"');
        const isAsst = !isUser && line.includes('"type":"assistant"');
        if (!isUser && !isAsst) {
            if (line.includes('"type":"custom-title"')) {
                const t = orElse(str(jsonObj(line)?.['customTitle']), s.title ?? '');
                s.title = t === '' ? null : t;
            }
            continue;
        }
        if (line.includes('"isSidechain":true'))
            continue;
        if (line.length > BIG && !isUser) {
            bigLine(s, tasks, line);
            continue;
        }
        let o;
        try {
            o = JSON.parse(line);
        }
        catch {
            continue;
        }
        if (!isObj(o) || o['isSidechain'] === true)
            continue;
        const ts = str(o['timestamp']);
        if (ts !== undefined) {
            s.start ??= ts;
            s.last = ts;
        }
        if (o['type'] === 'user') {
            const h = humanText(o);
            if (!h)
                continue;
            if (h.cmd !== undefined && h.cmd.includes('makarasty-tools:handoff'))
                s.handoff = true;
            const safe = mask(h.text);
            s.first ??= safe;
            s.firstTs ??= ts ?? null;
            s.sig.push(clip(safe, 120));
            s.prompts.push(clip(safe, 300));
            if (s.prompts.length > 3)
                s.prompts.shift();
        }
        else if (o['type'] === 'assistant' && isObj(o['message']) && Array.isArray(o['message']['content'])) {
            for (const b of o['message']['content']) {
                if (!isObj(b))
                    continue;
                if (b['type'] === 'text' && typeof b['text'] === 'string' && b['text'].trim())
                    s.lastText = b['text'];
                else if (b['type'] === 'tool_use' && firstSight(seen, b))
                    toolUse(s, tasks, b);
            }
        }
    }
    if (s.first == null)
        return null;
    s.title = s.title === null ? null : mask(s.title);
    s.lastText = s.lastText === null ? null : mask(s.lastText);
    if (!s.todos && tasks.size)
        s.todos = [...tasks.values()];
    return { ...s, edited: [...s.edited] };
}
// An assistant line over BIG: read what matters from its first and last 64 KB without parsing it.
function bigLine(s, tasks, line) {
    s.partial++;
    const head = line.slice(0, WINDOW);
    const tail = line.slice(-WINDOW);
    const unesc = (t) => str(parseJson(`"${t}"`)) ?? t;
    const ts = /"timestamp":"([^"]+)"/u.exec(head)?.[1] ?? /"timestamp":"([^"]+)"/u.exec(tail)?.[1];
    if (ts !== undefined) {
        s.start ??= ts;
        s.last = ts;
    }
    for (const w of [head, tail]) {
        for (const m of w.matchAll(/"name":"(Edit|Write|NotebookEdit|MultiEdit)"[^]*?"(?:file_path|notebook_path)":"((?:[^"\\]|\\.)*)"/ug)) {
            toolUse(s, tasks, { type: 'tool_use', name: m[1], input: { file_path: unesc(m[2] ?? '') } });
        }
    }
    let t;
    const mt = tail.lastIndexOf('"type":"text"');
    if (mt >= 0)
        t = /^"type":"text","text":"((?:[^"\\]|\\.)*)/u.exec(tail.slice(mt))?.[1];
    // the text block runs into the tail
    else if (head.lastIndexOf('"type":"text"') > head.lastIndexOf('"type":"tool_use"')) {
        const q = /^(?:[^"\\]|\\.)*/u.exec(tail)?.[0] ?? '';
        const tu = tail.indexOf('"type":"tool_use"');
        if (tu < 0 || q.length < tu)
            t = q;
    }
    if (t !== undefined && t.trim())
        s.lastText = unesc(t);
}
// The desktop app keeps a chat's plan in update_plan calls: `items` replaces the list, `done` and `start` (1-based) mark
// steps, `advance` completes the running step and starts the next pending one. wrap_up that asks nothing (no `ask`,
// no `actions`) closes the plan: models set `items` at the start and end the turn without advancing every step. A wrap_up
// with an ask keeps the steps open, and so does one whose recap says work is left. A TodoWrite list is not touched.
const planLists = new WeakSet();
const LEFT = /не\s+(?:сделан|доделан|проверен|готов|закончен|заверш)|остал(?:ось|ся|ись)|остаётся|остаются|позже|not\s+(?:done|verified|finished|checked)|\b(?:remaining|left|todo|open|still)\b/iu;
function wrapUp(s, i) {
    if (!s.todos || !planLists.has(s.todos))
        return;
    if ((str(i['ask']) ?? '').trim() !== '' || (Array.isArray(i['actions']) && i['actions'].length > 0))
        return;
    if (LEFT.test(str(i['recap']) ?? ''))
        return;
    for (const t of s.todos)
        t.status = 'completed';
}
function updatePlan(s, i) {
    if (Array.isArray(i['items'])) {
        s.todos = i['items'].filter(isObj).map((t) => ({ content: str(t['content']), status: str(t['status']) ?? 'pending' }));
        planLists.add(s.todos);
        return;
    }
    const todos = s.todos ?? [];
    const at = (n) => typeof n === 'number' ? todos[n - 1] : undefined;
    if (i['advance'] === true) {
        for (const t of todos)
            if (t.status === 'in_progress')
                t.status = 'completed';
        const next = todos.find((t) => t.status === 'pending');
        if (next)
            next.status = 'in_progress';
    }
    if (Array.isArray(i['done']))
        for (const n of i['done']) {
            const t = at(n);
            if (t)
                t.status = 'completed';
        }
    const st = at(i['start']);
    if (st)
        st.status = 'in_progress';
}
function toolUse(s, tasks, b) {
    const i = isObj(b['input']) ? b['input'] : {};
    const name = str(b['name']) ?? '';
    if (EDIT_TOOLS.has(name)) {
        const p = str(i['file_path']) ?? str(i['notebook_path']);
        if (p !== undefined) {
            s.edited.add(p);
            if (/[\\/]handoff[\\/]/u.test(p))
                s.handoff = true;
        }
    }
    else if (name === 'Bash' || name === 'PowerShell') {
        const c = str(i['command']) ?? '';
        if (/\bgit\s+(?:-C\s+\S+\s+)?commit\b/u.test(c))
            s.commits++;
        if (/\bgit\s+(?:-C\s+\S+\s+)?push\b/u.test(c))
            s.pushes++;
    }
    else if (name === 'TodoWrite' && Array.isArray(i['todos']))
        s.todos = i['todos'].filter(isObj).map((t) => ({ content: str(t['content']), subject: str(t['subject']), activeForm: str(t['activeForm']), status: str(t['status']) }));
    else if (name === 'mcp__ccd_turn__update_plan')
        updatePlan(s, i);
    else if (name === 'mcp__ccd_turn__wrap_up')
        wrapUp(s, i);
    else if (name === 'TaskCreate')
        tasks.set(String(tasks.size + 1), { content: str(i['subject']) ?? str(i['title']) ?? '', status: 'pending' });
    else if (name === 'TaskUpdate') {
        const t = tasks.get(String(i['taskId']));
        const st = str(i['status']);
        if (t && st !== undefined)
            t.status = st;
    }
    else if (name === 'Skill' && (str(i['skill']) ?? '').includes('handoff'))
        s.handoff = true;
}
// The sidebar title of one Desktop session, by its CLI session id; null when the Desktop app has no record of it.
export const desktopTitle = (id) => desktopChats().get(id)?.title ?? null;
// Title and Desktop account (the Claude-Profiles folder, or 'default') of every Desktop session, for pages that name chats.
export const desktopSessions = () => [...desktopChats()].map(([id, v]) => ({ id, title: v.title, account: v.account }));
function projectFiles(cfg, cwd, sinceMs) {
    const root = join(cfg, 'projects');
    const slug = slugOf(cwd);
    const out = [];
    let dirs = [];
    try {
        dirs = readdirSync(root);
    }
    catch {
        // no projects folder
    }
    for (const d of dirs) {
        // Windows paths ignore case
        const dd = WIN ? d.toLowerCase() : d;
        const ss = WIN ? slug.toLowerCase() : slug;
        if (dd !== ss && !dd.startsWith(ss + '--claude-worktrees-'))
            continue;
        let ents;
        try {
            ents = readdirSync(join(root, d), { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const e of ents) {
            if (!e.isFile() || !e.name.endsWith('.jsonl'))
                continue;
            const p = join(root, d, e.name);
            try {
                const st = statSync(p);
                if (st.mtimeMs >= sinceMs)
                    out.push({ p, mtime: st.mtimeMs });
            }
            catch {
                // gone meanwhile
            }
        }
    }
    return out;
}
// GIT_OPTIONAL_LOCKS=0: a read-only git status otherwise takes index.lock and can fail while another chat works in the same checkout.
const git = (dir, a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
// Uncommitted paths of one toplevel as a list of {p, dir}, or null when status fails.
function statusItems(top) {
    const st = git(top, ['status', '--porcelain=v1', '-z']);
    if (st.status !== 0)
        return null;
    const parts = st.stdout.split('\0');
    const items = [];
    for (let k = 0; k < parts.length; k++) {
        const e = parts[k] ?? '';
        if (e.length < 4)
            continue;
        // rename/copy: next field is the old path
        if (/[RC]/u.test(e.slice(0, 2)))
            k++;
        const rel = e.slice(3);
        items.push({ p: key(join(top, rel)), dir: rel.endsWith('/') });
    }
    return items;
}
// A file belongs to the repo that owns its directory, not to cwd: a worktree under .claude/worktrees is gitignored
// in the main checkout. Returns 'dirty', 'clean' or 'unchecked' (directory gone, not a repo, status failed).
function repoCheck() {
    const tops = new Map();
    const status = new Map();
    return (f) => {
        const dir = dirname(f);
        if (!tops.has(dir)) {
            const r = existsSync(dir) ? git(dir, ['rev-parse', '--show-toplevel']) : null;
            tops.set(dir, r && r.status === 0 ? r.stdout.trim() : null);
        }
        const top = tops.get(dir);
        if (top === undefined || top === null)
            return 'unchecked';
        if (!status.has(top))
            status.set(top, statusItems(top));
        const items = status.get(top);
        return items ? uncommitted([f], items).length ? 'dirty' : 'clean' : 'unchecked';
    };
}
export function uncommitted(edited, dirty) {
    if (!dirty)
        return [];
    return edited.filter((f) => { const k = key(f); return dirty.some((d) => (d.dir ? k.startsWith(d.p + '/') || k === d.p : k === d.p)); });
}
// Ledger of settled chats: id8 -> {verdict, date}; the last line of an id wins. A missing or unreadable file is an empty ledger.
export function readLedger(cfg, cwd) {
    const mainPath = resolve(cwd).replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/u, '');
    const m = new Map();
    let text;
    try {
        text = readFileSync(join(cfg, 'makarasty', 'unfinished', basename(mainPath) + '.md'), 'utf8');
    }
    catch {
        return m;
    }
    for (const line of text.split(/\r?\n/u)) {
        const x = /^- ([\w-]+)\s*\|\s*([^|]+?)\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|/ui.exec(line);
        if (x?.[1] !== undefined && x[2] !== undefined && x[3] !== undefined)
            m.set(x[1].toLowerCase(), { verdict: x[2], date: x[3] });
    }
    return m;
}
const dayStart = (d) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getTime();
// null when the chat has no ledger line; else {hidden, mark}
export function settledOf(ids, act, ledger, now = Date.now()) {
    const k = [...ledger.keys()].find((x) => ids.some((i) => i.startsWith(x)));
    const v = k === undefined ? undefined : ledger.get(k);
    if (!v)
        return null;
    const later = /^later:(\d{4}-\d{2}-\d{2})$/u.exec(v.verdict);
    if (later?.[1] !== undefined)
        return { hidden: now < dayStart(later[1]), mark: `settled: ${v.verdict}` };
    if (act > dayStart(v.date) + 864e5 - 1)
        return { hidden: false, mark: `settled earlier: ${v.verdict} ${v.date}` };
    return { hidden: true, mark: `settled: ${v.verdict} ${v.date}` };
}
function otherAgents(cwd, since, limit) {
    const agents = allAdapters().map((a) => a.agent).filter((a) => a !== 'claude');
    if (!agents.length)
        return [];
    try {
        const { store } = openFresh(since, 3000, agents);
        try {
            return projectSessions(store, cwd, since).filter((s) => agents.includes(s.agent)).slice(0, limit).map((s) => {
                const x = lastExchange(store, s.agent, s.sid);
                return { agent: s.agent, id: s.sid, title: mask(s.title), last: s.lastMs, ask: clip(mask(x.ask), 300), reply: cut(mask(x.reply)) };
            });
        }
        finally {
            store.close();
        }
        // the index is an extra: a broken one never costs the Claude chats
    }
    catch {
        return [];
    }
}
export async function collect({ cwd, days = 7, limit = 40, self = null, cfg, showAll = false }) {
    const since = Date.now() - days * 864e5;
    const files = projectFiles(cfg, cwd, since);
    const titles = desktopChats(since);
    const sessions = [];
    let next = 0;
    let skipped = 0;
    const worker = async () => {
        while (next < files.length) {
            const f = files[next++];
            if (!f)
                break;
            const id = f.p.replace(/^.*[\\/]/u, '').replace(/\.jsonl$/u, '');
            if (self !== undefined && id === self)
                continue;
            let s;
            try {
                s = await scanFile(f.p);
            }
            catch {
                s = null;
            }
            if (!s) {
                skipped++;
                continue;
            }
            // mtime is also bumped by a title write or a resume, so the last message decides the age
            const act = s.last === null ? f.mtime : Date.parse(s.last);
            if (act < since)
                continue;
            sessions.push({ ...s, act, mtime: f.mtime, clones: [], forkOf: null, settled: null });
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    // clones: the same first prompt and one chat's prompts a prefix of the other's are one chat; the latest activity stays.
    // The same start with diverging prompts is a fork: both stay.
    const related = (a, b) => { const n = Math.min(a.length, b.length); return a.slice(0, n).every((x, i) => x === b[i]); };
    const groups = new Map();
    const all = [];
    for (const s of sessions.sort((a, b) => b.act - a.act || b.mtime - a.mtime)) {
        const k = s.firstTs + '\0' + s.first;
        const g = groups.get(k) ?? [];
        groups.set(k, g);
        const m = g.find((x) => related(s.sig, x.sig));
        if (m) {
            m.clones.push(s.id);
            for (const f of s.edited)
                if (!m.edited.includes(f))
                    m.edited.push(f);
            m.commits = Math.max(m.commits, s.commits);
            m.pushes = Math.max(m.pushes, s.pushes);
            m.handoff ||= s.handoff;
            m.partial = Math.max(m.partial, s.partial);
        }
        else {
            s.forkOf = g[0]?.id ?? null;
            g.push(s);
            all.push(s);
        }
    }
    const ledger = readLedger(cfg, cwd);
    let hidden = 0;
    for (const s of all) {
        s.settled = settledOf([s.id, ...s.clones], s.act, ledger);
        if (s.settled?.hidden === true && !showAll) {
            s.drop = true;
            hidden++;
        }
    }
    const kept = all.filter((s) => s.drop !== true);
    const check = repoCheck();
    const gitRepo = git(cwd, ['rev-parse', '--show-toplevel']).status === 0;
    const rel = (f) => { const r = relative(cwd, f); return r && !r.startsWith('..') && !isAbsolute(r) ? r.split(sep).join('/') : null; };
    const chats = kept.sort((a, b) => b.act - a.act || b.mtime - a.mtime).slice(0, limit).map((s) => {
        const d = titles.get(s.id);
        const open = (s.todos ?? []).filter((t) => t.status !== 'completed').map((t) => clip(mask(t.content ?? t.subject ?? t.activeForm), 120));
        // files outside the project (scratchpads, temp) are not its open work
        const mine = s.edited.filter((f) => rel(f) !== null);
        const state = new Map(mine.map((f) => [f, check(f)]));
        const pick = (v) => mine.filter((f) => state.get(f) === v).map((f) => rel(f) ?? f);
        return {
            id: s.id, title: mask(s.title ?? d?.title ?? '') || null, account: d?.account ?? null, archived: d?.archived === true,
            start: s.start, last: s.last, live: Date.now() - s.mtime < LIVE_MS && Date.now() - s.act < 6 * LIVE_MS,
            first: clip(s.first, 300), prompts: s.prompts, lastText: cut(s.lastText), asks: endsWithQuestion(s.lastText),
            edited: mine.map((f) => rel(f) ?? f), editedOutside: s.edited.length - mine.length, uncommitted: pick('dirty'), unchecked: pick('unchecked'),
            settled: s.settled?.mark ?? null, partial: s.partial, openTodos: open, commits: s.commits, pushes: s.pushes, handoff: s.handoff, clones: s.clones, forkOf: s.forkOf,
        };
    });
    return { cwd, days, skipped, hidden, gitRepo, total: kept.length, chats, other: otherAgents(cwd, since, 10) };
}
const ago = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
export function render(r) {
    const bigs = r.chats.reduce((n, c) => n + c.partial, 0);
    const L = [`# ${r.total > r.chats.length ? `showing ${r.chats.length} of ${r.total}` : r.chats.length} chats in ${r.cwd} (last ${r.days}d)${bigs ? `, ${bigs} line(s) over 2 MB read only partly` : ''}${r.skipped ? `, ${r.skipped} without a human prompt skipped` : ''}${r.hidden ? `, ${r.hidden} settled earlier hidden` : ''}${r.gitRepo ? '' : ', not a git repo'}`];
    r.chats.forEach((c, i) => {
        const age = c.last === null ? '?' : ago(Date.now() - Date.parse(c.last)) + ' ago';
        const head = c.title ?? clip(c.first, 60);
        L.push('', `## ${i + 1}. ${head} (${c.id.slice(0, 8)}, ${c.live ? 'LIVE, ' : ''}last msg ${age}${c.account === null ? '' : ', ' + c.account}${c.archived ? ', archived' : ''}${c.forkOf === null ? '' : ', fork of ' + c.forkOf.slice(0, 8)})`);
        if (c.settled !== null)
            L.push(`- ${c.settled}`);
        if (!c.prompts.includes(c.first))
            L.push(`- first: ${c.first}`);
        c.prompts.forEach((p, k) => { L.push(`- ${k === c.prompts.length - 1 ? 'last' : 'prev'} ask: ${p}`); });
        L.push(`- reply${c.asks ? ' (ends with a question)' : ''}: ${c.lastText || '-'}`);
        if (c.edited.length)
            L.push(`- edited ${c.edited.length}: ${c.edited.slice(0, 6).join(', ')}${c.edited.length > 6 ? ', …' : ''}${c.editedOutside ? ` (+${c.editedOutside} outside the project)` : ''}${c.uncommitted.length ? `; uncommitted ${c.uncommitted.length}: ${c.uncommitted.slice(0, 6).join(', ')}${c.uncommitted.length > 6 ? ', …' : ''}` : c.unchecked.length ? '' : '; none uncommitted'}${c.unchecked.length ? `; NOT CHECKED ${c.unchecked.length} (worktree gone or not a repo): ${c.unchecked.slice(0, 4).join(', ')}${c.unchecked.length > 4 ? ', …' : ''}` : ''}`);
        if (c.partial)
            L.push(`- partly read: ${c.partial} assistant line(s) over 2 MB, edits and todos in them can be missing`);
        if (c.openTodos.length)
            L.push(`- open todos: ${c.openTodos.slice(0, 5).join(' | ')}${c.openTodos.length > 5 ? ' | …' : ''}`);
        L.push(`- git: ${c.commits} commit, ${c.pushes} push; handoff ${c.handoff ? 'yes' : 'no'}${c.clones.length ? `; clones: ${c.clones.map((x) => x.slice(0, 8)).join(', ')}` : ''}`);
    });
    if (r.other.length) {
        L.push('', `# ${r.other.length} chats of this project in other agents (read one: node history.mjs session <id>)`);
        for (const o of r.other)
            L.push(`- ${o.agent} ${o.id.slice(0, 13)} "${clip(o.title || o.ask, 60)}" last ${ago(Date.now() - o.last)} ago; ask: ${o.ask || '-'}; reply: ${o.reply || '-'}`);
    }
    return L.join('\n');
}
const must = (v, what = 'value') => { if (v === undefined || v === null)
    throw new Error(`missing ${what}`); return v; };
async function selftest() {
    const root = mkdtempSync(join(tmpdir(), 'chats-st-'));
    try {
        const cwd = join(root, 'proj');
        mkdirSync(cwd);
        const cfg = join(root, 'cfg');
        const dir = join(cfg, 'projects', slugOf(cwd));
        mkdirSync(dir, { recursive: true });
        // The history index and the other agents' folders stay inside the temp dir.
        process.env['CLAUDE_CONFIG_DIR'] = cfg;
        process.env['CODEX_HOME'] = join(root, 'codex');
        process.env['HISTORY_PROFILES_DIR'] = join(root, 'profiles');
        process.env['HISTORY_NO_BG'] = '1';
        spawnSync('git', ['-C', cwd, 'init', '-q']);
        writeFileSync(join(cwd, 'a.txt'), 'x');
        const U = (text, ts, extra = {}) => JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: text }, ...extra });
        const A = (content, ts, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content }, ...extra });
        const T = (n, i) => ({ type: 'tool_use', name: n, input: i });
        const clone = [U('fix the thing', '2026-01-01T10:00:00Z'), A([{ type: 'text', text: 'done' }], '2026-01-01T10:01:00Z')].join('\n');
        writeFileSync(join(dir, 'clone1.jsonl'), clone);
        writeFileSync(join(dir, 'clone2.jsonl'), clone + '\n' + U('and more', '2026-01-01T10:02:00Z'));
        writeFileSync(join(dir, 'work.jsonl'), [
            U('<system-reminder>noise</system-reminder>build X', '2026-01-02T10:00:00Z'),
            JSON.stringify({ type: 'custom-title', customTitle: 'Build X' }),
            A([T('Write', { file_path: join(cwd, 'a.txt') }), T('Bash', { command: 'git commit -m x' }),
                T('TodoWrite', { todos: [{ content: 'step one', status: 'completed' }, { content: 'step two', status: 'pending' }] })], '2026-01-02T10:01:00Z'),
            U('', '2026-01-02T10:01:30Z', { message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } }),
            A([{ type: 'text', text: 'Shall I go on?' }], '2026-01-02T10:02:00Z'),
        ].join('\n'));
        writeFileSync(join(dir, 'side.jsonl'), U('sub task', '2026-01-03T10:00:00Z', { isSidechain: true }));
        writeFileSync(join(dir, 'me.jsonl'), U('this chat', '2026-01-04T10:00:00Z'));
        // desktop-app plans: update_plan replayed in order, wrap_up closes a finished plan
        const plan = (n, calls, twice = false) => {
            writeFileSync(join(dir, n + '.jsonl'), [U('plan ' + n, '2026-01-05T10:00:00Z'), ...calls.map(([nm, inp], k) => A([{ ...T(nm, inp), id: `${n}-${k}` }], `2026-01-05T10:0${k + 1}:00Z`)), A([{ type: 'text', text: 'ok' }], '2026-01-05T10:09:00Z')].flatMap((l) => twice && l.includes('tool_use') ? [l, l] : [l]).join('\n'));
        };
        const P = 'mcp__ccd_turn__update_plan';
        const W = 'mcp__ccd_turn__wrap_up';
        const four = { items: ['a', 'b', 'c', 'd'].map((content, k) => ({ content, status: k ? 'pending' : 'in_progress' })) };
        plan('plan-adv', [[P, four], [P, { advance: true }], [P, { advance: true }]]);
        plan('plan-done', [[P, four], [P, { done: [1, 2], start: 3 }]]);
        plan('plan-repl', [[P, four], [P, { advance: true }], [P, { items: [{ content: 'x', status: 'in_progress' }, { content: 'y', status: 'pending' }] }]]);
        plan('plan-wrap', [[P, four], [W, { recap: 'r' }]]);
        plan('plan-wrap-open', [[P, four], [P, { advance: true }], [W, { recap: 'r', ask: 'q' }]]);
        plan('plan-wrap-actions', [[P, four], [W, { recap: 'r', ask: '', actions: [{ label: 'go' }] }]]);
        plan('plan-wrap-left', [[P, four], [W, { recap: 'done 1 of 4, the rest is not done' }]]);
        plan('plan-wrap-left-ru', [[P, four], [W, { recap: 'Сделан один шаг, остальное не доделано' }]]);
        plan('plan-wrap-blank', [[P, four], [W, { recap: 'r', ask: '  \n' }]]);
        plan('plan-wrap-todowrite', [['TodoWrite', { todos: [{ content: 't1', status: 'completed' }, { content: 't2', status: 'pending' }] }], [W, { recap: 'r' }]]);
        plan('plan-dup', [[P, four], [P, { advance: true }]], true);
        const rp = await collect({ cwd, days: 1e5, cfg, self: 'me' });
        const open = (id) => rp.chats.find((x) => x.id === id)?.openTodos;
        assert.deepEqual(open('plan-adv'), ['c', 'd'], 'two advances leave step 3 running and step 4 pending');
        assert.deepEqual(open('plan-done'), ['c', 'd'], 'done and start');
        assert.deepEqual(open('plan-repl'), ['x', 'y'], 'items replace the list mid-way');
        assert.deepEqual(open('plan-wrap'), [], 'wrap_up without an ask closes a plan whose steps were never advanced');
        assert.deepEqual(open('plan-wrap-open'), ['b', 'c', 'd'], 'wrap_up with an ask leaves the steps open');
        assert.deepEqual(open('plan-wrap-actions'), ['a', 'b', 'c', 'd'], 'wrap_up with actions leaves the steps open');
        assert.deepEqual(open('plan-wrap-left'), ['a', 'b', 'c', 'd'], 'a recap that says work is left keeps the steps open');
        assert.deepEqual(open('plan-wrap-left-ru'), ['a', 'b', 'c', 'd'], 'same in Russian');
        assert.deepEqual(open('plan-wrap-blank'), [], 'a whitespace-only ask is no ask');
        assert.deepEqual(open('plan-wrap-todowrite'), ['t2'], 'wrap_up does not close TodoWrite todos');
        assert.deepEqual(open('plan-dup'), ['b', 'c', 'd'], 'a repeated tool_use id applies once');
        for (const n of ['plan-adv', 'plan-done', 'plan-repl', 'plan-wrap', 'plan-wrap-open', 'plan-wrap-actions', 'plan-wrap-left', 'plan-wrap-left-ru', 'plan-wrap-blank', 'plan-wrap-todowrite', 'plan-dup'])
            rmSync(join(dir, n + '.jsonl'));
        const r = await collect({ cwd, days: 1e5, cfg, self: 'me' });
        assert.equal(r.chats.length, 2, 'clone pair is one, sidechain-only and self are gone');
        assert.equal(r.skipped, 1, 'sidechain-only counted as skipped');
        const c = must(r.chats.find((x) => x.id === 'work'));
        const k = must(r.chats.find((x) => x.id !== 'work'));
        assert.equal(c.title, 'Build X');
        assert.equal(c.first, 'build X', 'noise stripped');
        assert.equal(c.asks, true);
        assert.equal(c.commits, 1);
        assert.deepEqual(c.openTodos, ['step two']);
        assert.deepEqual(c.edited, ['a.txt']);
        assert.deepEqual(c.uncommitted, ['a.txt'], 'untracked file is uncommitted');
        assert.equal(k.id, 'clone2', 'clone with the later activity is kept');
        assert.deepEqual(k.clones, ['clone1']);
        assert.equal(k.prompts.length, 2);
        assert.ok(render(r).includes('## ') && render(r).includes('Build X'), 'markdown renders');
        assert.equal(slugOf('C:\\Users\\mky\\Desktop\\x-y'), resolve('C:\\Users\\mky\\Desktop\\x-y').replace(/[^A-Za-z0-9]/ug, '-'));
        // a Codex chat of the same project comes from the history index, and the app's account shows on a Claude chat
        const cxDir = join(root, 'codex', 'sessions', '2026', '11', '28');
        mkdirSync(cxDir, { recursive: true });
        const cxId = '01a22451-0324-7821-b35f-6df618dc8fb3';
        const now = Date.now();
        const line = (o) => JSON.stringify(o) + '\n';
        writeFileSync(join(cxDir, `rollout-2026-11-28T10-00-00-${cxId}.jsonl`), line({ timestamp: new Date(now - 6e4).toISOString(), type: 'session_meta', payload: { id: cxId, cwd } }) +
            line({ timestamp: new Date(now - 5e4).toISOString(), type: 'response_item', payload: { type: 'message', id: 'm1', role: 'user', content: [{ type: 'input_text', text: 'codex please add the widget' }] } }) +
            line({ timestamp: new Date(now - 4e4).toISOString(), type: 'response_item', payload: { type: 'message', id: 'm2', role: 'assistant', content: [{ type: 'output_text', text: 'widget added in codex' }] } }));
        const pdir = join(root, 'profiles', 'dev', 'claude-code-sessions', 'a', 'o');
        mkdirSync(pdir, { recursive: true });
        writeFileSync(join(pdir, 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'), JSON.stringify({ sessionId: 'local_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cliSessionId: 'work', title: 'Desktop X' }));
        const rx = await collect({ cwd, days: 1e5, cfg, self: 'me' });
        assert.equal(rx.other.length, 1, JSON.stringify(rx.other));
        assert.equal(rx.other[0]?.agent, 'codex');
        assert.match(render(rx), /codex 01a22451-0324 "codex please add the widget".*reply: widget added in codex/u);
        assert.equal(rx.chats.find((x) => x.id === 'work')?.account, 'dev', 'the app account joins the chat');
        // second project: a worktree under .claude/worktrees, secrets, forks, huge assistant lines
        const cwd2 = join(root, 'proj2');
        mkdirSync(cwd2);
        const dir2 = join(cfg, 'projects', slugOf(cwd2));
        mkdirSync(dir2, { recursive: true });
        const g2 = (...a) => spawnSync('git', ['-C', cwd2, '-c', 'user.email=a@b', '-c', 'user.name=a', ...a], { encoding: 'utf8' });
        g2('init', '-q');
        writeFileSync(join(cwd2, 'a.txt'), '1');
        writeFileSync(join(cwd2, '.gitignore'), '.claude/worktrees/\n');
        g2('add', '.');
        g2('commit', '-qm', 'i');
        const wt = join(cwd2, '.claude', 'worktrees', 'wt1');
        g2('worktree', 'add', '-q', wt, '-b', 'wt1');
        writeFileSync(join(wt, 'new.txt'), 'work');
        const w2 = (n, lines) => { writeFileSync(join(dir2, n + '.jsonl'), lines.join('\n')); };
        const X = 'X'.repeat((2.2 * 1024 * 1024) | 0);
        w2('wtchat', [U('in worktree', '2026-10-25T10:00:00Z'), A([T('Write', { file_path: join(wt, 'new.txt') }), T('Write', { file_path: join(cwd2, '.claude', 'worktrees', 'gone1', 'x.txt') })], '2026-10-25T10:01:00Z')]);
        w2('sec', [U('use password: Hunter2Secret! and key sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV and postgres://admin:p4ss@db.prod:5432/x', '2026-10-25T11:00:00Z'),
            JSON.stringify({ type: 'custom-title', customTitle: ['ghp_', 'a1B2c3D4e5F6g7H8i9J0k1L2'].join('') }),
            A([{ type: 'text', text: 'lorem ipsum '.repeat(75) + ' Shall I drop the production table users? ' }], '2026-10-25T11:01:00Z')]);
        const fork = ['refactor X', '2026-10-24T10:00:00Z'];
        w2('f1', [U(...fork), U('go left', '2026-10-24T10:01:00Z'), A([T('Write', { file_path: join(cwd2, 'f1.txt') })], '2026-10-24T10:05:00Z')]);
        w2('f2', [U(...fork), U('go right', '2026-10-24T10:02:00Z'), A([T('Write', { file_path: join(cwd2, 'f2.txt') })], '2026-10-24T10:06:00Z')]);
        w2('c1', [U('same chat', '2026-10-23T10:00:00Z'), A([T('Write', { file_path: join(cwd2, 'c1.txt') })], '2026-10-23T10:01:00Z')]);
        w2('c2', [U('same chat', '2026-10-23T10:00:00Z'), U('more', '2026-10-23T10:02:00Z'), A([T('Write', { file_path: join(cwd2, 'c2.txt') })], '2026-10-23T10:03:00Z')]);
        w2('big1', [U('big one', '2026-10-22T10:00:00Z'), A([T('Write', { file_path: join(cwd2, 'b1.txt') }), { type: 'text', text: X + ' Shall I drop users?' }], '2026-10-22T10:01:00Z')]);
        w2('big2', [U('big two', '2026-10-21T10:00:00Z'), A([{ type: 'text', text: X }, T('Write', { file_path: join(cwd2, 'b2.txt') })], '2026-10-21T10:01:00Z')]);
        const r2 = await collect({ cwd: cwd2, days: 1e5, cfg });
        const by = (id) => r2.chats.find((x) => x.id === id);
        assert.deepEqual(by('wtchat')?.uncommitted, ['.claude/worktrees/wt1/new.txt'], 'worktree edit is uncommitted although the main checkout ignores it');
        assert.deepEqual(by('wtchat')?.unchecked, ['.claude/worktrees/gone1/x.txt'], 'gone worktree is unchecked, not clean');
        assert.match(render(r2), /NOT CHECKED 1 \(worktree gone/u);
        const out = JSON.stringify(r2) + render(r2);
        for (const leak of ['Hunter2Secret', 'sk-ant-api03', 'p4ss', 'ghp_a1B2'])
            assert.ok(!out.includes(leak), 'leaked ' + leak);
        assert.ok(out.includes('postgres://‹masked›@db.prod'), 'scheme and host kept');
        assert.ok(by('sec')?.asks === true && by('sec')?.lastText.includes('drop the production table users?') === true, 'trailing question survives the cut');
        assert.ok(must(by('sec')).lastText.length < 620 && must(by('sec')).lastText.startsWith('lorem'), 'head and tail kept');
        assert.ok(by('f1') && by('f2') && (by('f1')?.forkOf === 'f2' || by('f2')?.forkOf === 'f1'), 'diverging prompts are a fork, both stay');
        assert.match(render(r2), /fork of f[12]/u);
        assert.ok(!by('c1') && by('c2')?.clones.includes('c1') === true, 'prefix clone merges');
        assert.deepEqual(by('c2')?.edited.sort(), ['c1.txt', 'c2.txt'], 'merge unions edited files');
        assert.deepEqual(by('big1')?.edited, ['b1.txt'], 'edit in a 2 MB assistant line');
        assert.equal(by('big1')?.last, '2026-10-22T10:01:00Z');
        assert.equal(by('big1')?.partial, 1);
        assert.ok(by('big1')?.asks === true && by('big1')?.lastText.endsWith('Shall I drop users?') === true, 'question at the end of a huge text');
        assert.deepEqual(by('big2')?.edited, ['b2.txt'], 'edit in the tail of a 2 MB line');
        assert.equal(by('big2')?.last, '2026-10-21T10:01:00Z');
        assert.match(render(r2), /2 line\(s\) over 2 MB read only partly/u);
        const r3 = await collect({ cwd: cwd2, days: 1e5, cfg, limit: 2 });
        assert.equal(r3.chats.length, 2);
        assert.match(render(r3), /^# showing 2 of \d+ chats/u);
        if (WIN)
            assert.equal((await collect({ cwd: cwd2.replace(/^./u, (ch) => ch.toLowerCase()), days: 1e5, cfg })).chats.length, r2.chats.length, 'lowercase drive');
        for (const bad of ['0', '-3', 'abc', ''])
            assert.equal(spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--cwd', cwd2, '--days', bad]).status, 2, '--days ' + bad);
        // every kind of secret, and plain text left alone
        for (const s of ['sk-abcdefghijklmnopqrstuv', 'ghp_' + 'a'.repeat(24), 'github_pat_' + 'a'.repeat(24), 'xoxb-1234567890-abc', 'AKIAABCDEFGHIJKLMNOP', 'eyJhbGciOi.eyJzdWIiOiIx.SflKxwRJSMeKKF2QT4', 'Bearer abc.def',
            'api_key=zzz', 'x-api-key: zzz', 'token: zzz', 'пароль: zzz', 'secret=zzz', 'passwd: zzz', 'a'.repeat(32), 'aB3'.repeat(12)])
            assert.ok(mask(`x ${s} y`).includes('‹masked›') && !mask(s).includes('zzz'), 'not masked: ' + s);
        assert.equal(mask('risk-assessment-framework src/components/features/authentication/x.ts'), 'risk-assessment-framework src/components/features/authentication/x.ts');
        {
            const t = Date.now();
            mask('x'.repeat(200000));
            mask('a.b+'.repeat(50000));
            assert.ok(Date.now() - t < 1000, `mask is linear: 400k chars took ${Date.now() - t} ms`);
        }
        // ledger: hidden, shown because newer, later before and after its date, --all
        const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
        const tomorrow = ymd(new Date(Date.now() + 864e5));
        const yesterday = ymd(new Date(Date.now() - 864e5));
        const ldir = join(cfg, 'makarasty', 'unfinished');
        mkdirSync(ldir, { recursive: true });
        writeFileSync(join(ldir, 'proj2.md'), ['# Settled chats', 'garbage line', '- wtchat | skip | 2026-11-01 | not ours',
            '- sec | closed | 2026-10-20 | was checked', `- f1 | later:${tomorrow} | 2026-10-01 | wait`, `- f2 | later:${yesterday} | 2026-10-01 | wait`].join('\n'));
        const r4 = await collect({ cwd: cwd2, days: 1e5, cfg });
        const by4 = (id) => r4.chats.find((x) => x.id === id);
        assert.ok(!by4('wtchat'), 'settled and not newer: hidden');
        assert.ok(!by4('f1'), 'later:<tomorrow> is hidden');
        assert.equal(r4.hidden, 2);
        assert.match(render(r4), /, 2 settled earlier hidden/u);
        assert.equal(by4('sec')?.settled, 'settled earlier: closed 2026-10-20', 'newer message: shown with the old verdict');
        assert.equal(by4('f2')?.settled, `settled: later:${yesterday}`, 'later:<yesterday> is shown again');
        assert.match(render(r4), /- settled earlier: closed 2026-10-20/u);
        const r5 = await collect({ cwd: cwd2, days: 1e5, cfg, showAll: true });
        const by5 = (id) => r5.chats.find((x) => x.id === id);
        assert.equal(by5('wtchat')?.settled, 'settled: skip 2026-11-01');
        assert.equal(by5('f1')?.settled, `settled: later:${tomorrow}`);
        assert.equal(r5.chats.length, r4.chats.length + 2);
        assert.equal(r5.hidden, 0);
        const wtLedger = readLedger(cfg, join(cwd2, '.claude', 'worktrees', 'wt1'));
        assert.equal(wtLedger.size, 4, 'a worktree path reads the main project ledger');
        assert.equal(readLedger(cfg, join(root, 'nothing')).size, 0, 'no file: empty ledger');
        console.log('chats.mjs selftest done');
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
}
async function main(argv) {
    if (argv[0] === '--selftest')
        return selftest();
    const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; };
    const cwd = resolve(flag('--cwd') ?? process.cwd());
    const cfg = envFirst(['CLAUDE_CONFIG_DIR'], join(homedir(), '.claude'));
    const num = (n, d) => {
        const i = argv.indexOf(n);
        if (i < 0)
            return d;
        const x = Number(argv[i + 1]);
        if (!(x > 0) || !Number.isFinite(x)) {
            console.error(`${n} needs a positive number, got "${argv[i + 1] ?? ''}"`);
            process.exit(2);
        }
        return x;
    };
    const r = await collect({ cwd, cfg, days: num('--days', 7), limit: num('--limit', 40), self: flag('--self') ?? null, showAll: argv.includes('--all') });
    console.log(argv.includes('--json') ? JSON.stringify(r, null, 1) : render(r));
}
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exit(1); });
}
