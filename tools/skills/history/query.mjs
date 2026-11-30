// Reading the index: ranked search over every agent, one chat's messages, and the chats of one project.
import { toSession } from './store.mjs';
import { cut, num, oneLine, projectOf, str, tail2 } from './util.mjs';
const HALF_LIFE_DAYS = 14;
const CANDIDATES = 300;
/** Words and "quoted phrases" -> FTS5 terms. Every term is quoted, so the user's punctuation is never FTS syntax. */
export function terms(q) {
    const out = [];
    for (const m of q.matchAll(/"([^"]+)"|(\S+)/ug)) {
        const t = (m[1] ?? m[2] ?? '').replace(/"/ug, ' ').trim();
        if (/[\p{L}\p{N}]/u.test(t))
            out.push(`"${t}"`);
    }
    return out;
}
/** Better (more negative) bm25 first; an older message counts for less, down to half its weight. */
export const blend = (bm25, ageDays) => bm25 * (0.5 + 0.5 * 0.5 ** (Math.max(0, ageDays) / HALF_LIFE_DAYS));
function filters(o) {
    const sql = ['m.ts >= ?'];
    const params = [o.sinceMs];
    if (o.agents.length) {
        sql.push(`m.agent in (${o.agents.map(() => '?').join(',')})`);
        params.push(...o.agents);
    }
    if (o.account !== undefined) {
        sql.push('lower(s.account) = ?');
        params.push(o.account.toLowerCase());
    }
    if (o.project !== undefined) {
        sql.push("lower(s.cwd) like ? escape '\\'");
        params.push(`%${o.project.toLowerCase().replace(/[\\%_]/ug, '\\$&')}%`);
    }
    if (!o.sub)
        sql.push('m.sub = 0');
    return { sql: sql.join(' and '), params };
}
export function search(store, o, now = Date.now()) {
    const ts = terms(o.q);
    if (!ts.length)
        return { hits: [], mode: 'none', terms: [] };
    const f = filters(o);
    const run = (match) => store.all(`select m.agent, m.sid, m.ts, m.sub, bm25(msgs_fts) bm, snippet(msgs_fts, 0, '[', ']', '…', 24) sn, s.account, s.cwd, s.title
     from msgs_fts join msgs m on m.id = msgs_fts.rowid left join sessions s on s.agent = m.agent and s.sid = m.sid
     where msgs_fts match ? and ${f.sql} order by bm25(msgs_fts) limit ${CANDIDATES}`, match, ...f.params);
    let mode = 'all';
    let rows = run(ts.join(' AND '));
    if (!rows.length && ts.length > 1) {
        mode = 'any';
        rows = run(ts.join(' OR '));
    }
    const best = new Map();
    for (const r of rows) {
        const agent = str(r['agent']) ?? '';
        const sid = str(r['sid']) ?? '';
        const at = num(r['ts']) ?? 0;
        const score = blend(num(r['bm']) ?? 0, (now - at) / 864e5);
        const key = `${agent}/${sid}`;
        const prev = best.get(key);
        const matches = (prev?.matches ?? 0) + 1;
        if (prev && score >= prev.score) {
            prev.matches = matches;
            continue;
        }
        const cwd = str(r['cwd']);
        const hit = {
            agent, sid, ts: at, sub: num(r['sub']) === 1, score, matches,
            account: str(r['account']) ?? '', project: cwd === undefined ? '' : tail2(projectOf(cwd)), title: str(r['title']) ?? '', snippet: oneLine(str(r['sn']) ?? ''),
        };
        best.set(key, hit);
    }
    const hits = [...best.values()].sort((a, b) => a.score - b.score).slice(0, o.limit);
    for (const h of hits)
        if (!h.title)
            h.title = firstPrompt(store, h.agent, h.sid);
    return { hits, mode, terms: ts.map((t) => t.slice(1, -1)) };
}
/** A chat with no title of its own is named by what it was first asked. */
export function firstPrompt(store, agent, sid) {
    const r = store.one("select text from msgs where agent=? and sid=? and role='user' and sub=0 order by ts limit 1", agent, sid);
    return cut(oneLine(str(r?.['text']) ?? ''), 60);
}
/** Chats whose id (CLI or app), or the start of it, is `id`. */
export function findSessions(store, id) {
    const like = `${id.replace(/[\\%_]/ug, '\\$&')}%`;
    const seen = new Map();
    for (const r of store.all("select agent, sid from msgs where sid like ? escape '\\' group by agent, sid", like)) {
        const agent = str(r['agent']) ?? '';
        const sid = str(r['sid']) ?? '';
        const s = store.one('select * from sessions where agent=? and sid=?', agent, sid);
        seen.set(`${agent}/${sid}`, s ? toSession(s) : { agent, sid, desktopId: '', account: '', cwd: '', title: '', createdMs: 0, lastMs: 0, archived: false });
    }
    for (const r of store.all("select * from sessions where desktop_id like ? escape '\\'", like)) {
        const s = toSession(r);
        seen.set(`${s.agent}/${s.sid}`, s);
    }
    return [...seen.values()];
}
export function sessionView(store, s, o) {
    const rows = store.all(`select ts, role, sub, text from msgs where agent=? and sid=? ${o.sub ? '' : 'and sub=0'} order by ts, id`, s.agent, s.sid);
    const all = rows.map((r) => ({ ts: num(r['ts']) ?? 0, role: str(r['role']) ?? '', sub: num(r['sub']) === 1, text: str(r['text']) ?? '' }));
    const words = o.grep.map((w) => w.toLowerCase());
    const kept = words.length ? all.filter((m) => words.every((w) => m.text.toLowerCase().includes(w))) : all;
    return { session: s, total: all.length, shown: o.tail > 0 ? kept.slice(-o.tail) : kept, first: all[0]?.ts ?? 0, last: all.at(-1)?.ts ?? 0 };
}
/** The last thing a person asked and the last thing the agent answered in a chat (top level only). */
export function lastExchange(store, agent, sid) {
    const rows = store.all("select role, text from msgs where agent=? and sid=? and sub=0 order by ts desc limit 8", agent, sid);
    const pick = (role) => str(rows.find((r) => r['role'] === role)?.['text']) ?? '';
    return { ask: pick('user'), reply: pick('assistant') };
}
/** Chats of one project (worktrees folded in), newest first, for any agent. */
export function projectSessions(store, cwd, sinceMs) {
    const root = projectOf(cwd).toLowerCase();
    const rows = store.all(`select s.*, (select max(ts) from msgs m where m.agent=s.agent and m.sid=s.sid) lastmsg from sessions s
     where s.cwd is not null and (lower(s.cwd) = ? or lower(s.cwd) like ? escape '\\' or lower(s.cwd) like ? escape '\\')`, root, `${root.replace(/[\\%_]/ug, '\\$&')}\\.claude\\worktrees\\%`, `${root.replace(/[\\%_]/ug, '\\$&')}/.claude/worktrees/%`);
    return rows.map((r) => ({ ...toSession(r), lastMs: Math.max(num(r['last_ms']) ?? 0, num(r['lastmsg']) ?? 0) }))
        .filter((s) => s.lastMs >= sinceMs).sort((a, b) => b.lastMs - a.lastMs);
}
