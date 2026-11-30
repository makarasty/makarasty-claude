#!/usr/bin/env node
// history.mjs - search what was said in past chats, across every Claude account and every other agent installed
// here (Codex today), without reading transcripts.
//
//   node history.mjs search <words> [--since 30d|all] [--agent claude,codex] [--account main] [--project <text>]
//                                   [--limit 8] [--no-sub] [--json]
//   node history.mjs session <id> [--tail 40] [--grep <words>] [--chars 400] [--sub] [--json]
//   node history.mjs update [--since 30d|all] [--agent claude,codex] [--quiet]
//   node history.mjs stats
//
// The index is ${CLAUDE_CONFIG_DIR:-~/.claude}/makarasty/history/index-v2.db. search and session first bring it up to date
// for about 3 s (newest files first); past that they use it as it is and say how stale it is.
import { statSync } from 'node:fs';
import { allAdapters } from './adapters/index.mjs';
import { update } from './indexer.mjs';
import { DEFAULT_BUDGET_MS, openFresh } from './lib.mjs';
import { findSessions, MAX_TERMS, search, sessionView } from './query.mjs';
import { dbPath, Store } from './store.mjs';
import { cut, envFlag, num, oneLine, parseSince, projectOf, stamp, str, tail2 } from './util.mjs';
const VALUE = new Set(['since', 'agent', 'account', 'project', 'limit', 'tail', 'grep', 'chars']);
function parseArgs(argv) {
    const [verb = '', ...rest] = argv;
    const words = [];
    const flags = new Map();
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i] ?? '';
        if (!a.startsWith('--')) {
            words.push(a);
            continue;
        }
        const k = a.slice(2);
        flags.set(k, VALUE.has(k) ? (rest[++i] ?? '') : 'true');
    }
    return { verb, words, flags };
}
const shortId = (agent, sid) => sid.slice(0, agent === 'claude' ? 8 : 13);
const label = (s) => (s.account ? `${s.agent}/${s.account}` : s.agent);
const csv = (v) => (v === undefined ? [] : v.split(',').map((x) => x.trim()).filter(Boolean));
const out = (s) => { process.stdout.write(`${s}\n`); };
const fail = (s, code = 2) => { process.stderr.write(`${s}\n`); process.exit(code); };
function sinceOf(a) {
    const v = a.flags.get('since') ?? '30d';
    return parseSince(v) ?? fail(`--since takes 30d, 12h, 2w or all, not "${v}"`);
}
const intFlag = (a, k, d) => {
    const v = a.flags.get(k);
    if (v === undefined)
        return d;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 ? n : fail(`--${k} takes a whole number`);
};
/** Smaller is a better answer: every word found, one word left out, any word, nothing. */
const MODE_RANK = { all: 0, soft: 1, any: 2, none: 3 };
function cmdSearch(a) {
    const q = a.words.join(' ');
    if (!q.trim())
        fail('usage: history.mjs search <words> [--since 30d|all] [--agent claude,codex] [--account main] [--project <text>] [--limit 8] [--json]');
    const sinceMs = sinceOf(a);
    const agents = csv(a.flags.get('agent'));
    const { store, note } = openFresh(sinceMs, DEFAULT_BUDGET_MS, agents);
    try {
        const ask = (since) => search(store, { q, sinceMs: since, agents, account: a.flags.get('account'), project: a.flags.get('project'), limit: intFlag(a, 'limit', 8), sub: !a.flags.has('no-sub') });
        let r = ask(sinceMs);
        // No chat with every word in the window: the rest of what the index already holds is searched too (never read from disk
        // for it). The default window yields to a fuller match; an explicit --since only when it found nothing at all.
        let widened = false;
        const explicit = a.flags.has('since');
        if (sinceMs > 0 && (explicit ? r.mode === 'none' : r.mode !== 'all')) {
            const w = ask(0);
            if (MODE_RANK[w.mode] < MODE_RANK[r.mode]) {
                r = w;
                widened = true;
            }
        }
        const window = a.flags.get('since') ?? '30d';
        const oldest = num(store.one('select min(ts) t from msgs')?.['t']);
        const reach = oldest === undefined ? '' : `the index reaches back to ${stamp(oldest)}; \`update --since all\` reads older chats`;
        if (a.flags.has('json')) {
            out(JSON.stringify({ mode: r.mode, dropped: r.dropped, ignored: r.ignored, widened, hits: r.hits, note, ...(r.mode === 'none' && sinceMs > 0 ? { reach } : {}) }));
            return;
        }
        const how = r.mode === 'any' ? ', no chat had all the words' : r.mode === 'soft' ? `, no chat had all the words: matched without ${r.dropped.map((t) => `"${t}"`).join(', ')}` : '';
        const span = widened ? `no chat with all the words in the last ${window}; nearest across the whole index` : window;
        out(`${r.hits.length} chats match ${r.terms.filter((t) => !r.dropped.includes(t)).map((t) => `"${t}"`).join(r.mode === 'any' ? ' or ' : ' ')} (${span}${how})`);
        if (r.ignored.length)
            out(`only the first ${MAX_TERMS} words were searched; left out: ${r.ignored.join(' ')}`);
        for (const h of r.hits) {
            out(`${label(h)} | ${h.project || '-'} | "${cut(h.title || '(untitled)', 60)}" ${shortId(h.agent, h.sid)} | ${stamp(h.ts)}${h.sub ? ' | subagent' : ''}${h.matches > 1 ? ` | ${h.matches} msgs` : ''} | ${cut(h.snippet, 200)}`);
        }
        if (r.hits.length)
            out('read one: node history.mjs session <id> --grep <word>');
        else if (sinceMs > 0 && reach)
            out(reach);
        if (note)
            out(note);
    }
    finally {
        store.close();
    }
}
function describe(s) {
    return `${label(s)} | ${s.cwd ? tail2(projectOf(s.cwd)) : '-'} | "${cut(s.title || '(untitled)', 60)}" ${shortId(s.agent, s.sid)}`;
}
function cmdSession(a) {
    const id = a.words[0];
    if (id === undefined)
        fail('usage: history.mjs session <id> [--tail 40] [--grep <words>] [--chars 400] [--sub] [--json]');
    const { store, note } = openFresh(parseSince('30d') ?? 0, DEFAULT_BUDGET_MS);
    try {
        let found = findSessions(store, id ?? '');
        // An id from an older chat: widen the window once, newest files first, before giving up.
        if (!found.length && !envFlag('HISTORY_NO_UPDATE')) {
            update(store, allAdapters(), { sinceMs: 0, budgetMs: 8000 });
            found = findSessions(store, id ?? '');
        }
        if (!found.length) {
            out(`no chat with an id starting "${id}" in the index${note ? `\n${note}` : ''}`);
            process.exit(1);
        }
        if (found.length > 1) {
            out(`${found.length} chats start with "${id}", give more of the id:`);
            for (const s of found.slice(0, 10))
                out(describe(s));
            process.exit(2);
        }
        const s = found[0];
        if (!s)
            return;
        const chars = intFlag(a, 'chars', 400);
        const grepWords = (a.flags.get('grep') ?? '').split(/\s+/u).filter(Boolean);
        // A grep looks everywhere the search did, subagent messages included; a plain read shows the main chat only.
        const v = sessionView(store, s, { tail: intFlag(a, 'tail', 40), grep: grepWords, sub: a.flags.has('sub') || grepWords.length > 0 });
        if (a.flags.has('json')) {
            out(JSON.stringify({ session: s, total: v.total, messages: v.shown.map((m) => ({ ...m, text: cut(m.text, chars) })), note }));
            return;
        }
        const grep = a.flags.get('grep');
        out(`${describe(s)} | ${stamp(v.first)} to ${stamp(v.last)} | ${v.total} messages${grep === undefined ? '' : `, ${v.shown.length} with "${grep}"`}${v.shown.length < v.total && grep === undefined ? `, last ${v.shown.length}` : ''}`);
        for (const m of v.shown)
            out(`[${stamp(m.ts)} ${m.role}${m.sub ? ' subagent' : ''}] ${cut(oneLine(m.text), chars)}`);
        if (note)
            out(note);
    }
    finally {
        store.close();
    }
}
function cmdUpdate(a) {
    const sinceMs = sinceOf(a);
    const t0 = Date.now();
    const store = new Store();
    try {
        const r = update(store, allAdapters(), { sinceMs, budgetMs: 10 * 60e3, agents: csv(a.flags.get('agent')) });
        if (a.flags.has('quiet'))
            return;
        out(r.locked ? 'another update is running; nothing done' : `updated: ${r.filesSeen} files in the window, ${r.rowsAdded} new messages, ${r.filesReset} re-read from the start, ${r.filesDropped} dropped, ${r.filesPending} still pending, ${((Date.now() - t0) / 1000).toFixed(1)} s, peak memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
    }
    finally {
        store.close();
    }
}
function cmdStats() {
    const store = new Store();
    try {
        const at = num(Number(store.getMeta('updated_ms'))) ?? 0;
        const windowSince = num(Number(store.getMeta('window_since_ms'))) ?? 0;
        out(`index ${dbPath()}: ${(statSync(dbPath()).size / 1e6).toFixed(1)} MB, updated ${at ? stamp(at) : 'never'}, window since ${windowSince > 0 ? stamp(windowSince) : 'all'}`);
        for (const r of store.all('select agent, count(*) rows, count(distinct sid) chats, min(ts) oldest, max(ts) newest from msgs group by agent')) {
            const agent = str(r['agent']) ?? '';
            const files = store.files(agent).length;
            out(`${agent}: ${files} files, ${num(r['chats'])} chats, ${num(r['rows'])} messages, ${stamp(num(r['oldest']) ?? 0)} to ${stamp(num(r['newest']) ?? 0)}`);
            const sk = store.getMeta(`skipped_${agent}`);
            if (sk !== undefined && sk !== '{}')
                out(`  skipped: ${sk}`);
        }
    }
    finally {
        store.close();
    }
}
const a = parseArgs(process.argv.slice(2));
switch (a.verb) {
    case 'search':
        cmdSearch(a);
        break;
    case 'session':
        cmdSession(a);
        break;
    case 'update':
        cmdUpdate(a);
        break;
    case 'stats':
        cmdStats();
        break;
    default: fail('usage: history.mjs search <words> | session <id> | update | stats');
}
