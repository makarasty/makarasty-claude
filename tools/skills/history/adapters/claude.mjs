// Claude Code transcripts: ${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<slug>/<sid>.jsonl and the subagent files in
// <slug>/<sid>/subagents/*.jsonl (70% of the bytes). All accounts of the desktop app write into this one tree;
// the account, title and folder come from the app's chat records (profiles.mts).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { indexable } from '../mask.mjs';
import { profileRecords } from '../profiles.mjs';
import { envFirst, head, isObj, num, parseJson, scanLines, str, withFile } from '../util.mjs';
export const configDir = () => envFirst(['CLAUDE_CONFIG_DIR'], join(homedir(), '.claude'));
const MAX_TEXT = 16000;
/** The main transcript of a CLI session id, wherever its project folder is; undefined when there is none. */
export function transcriptPath(cliSessionId) {
    const root = join(configDir(), 'projects');
    for (const d of ls(root)) {
        const f = join(root, d.name, `${cliSessionId}.jsonl`);
        if (d.isDirectory() && existsSync(f))
            return f;
    }
    return undefined;
}
const ls = (d) => { try {
    return readdirSync(d, { withFileTypes: true });
}
catch {
    return [];
} };
const mtime = (p) => { try {
    return statSync(p).mtimeMs;
}
catch {
    return undefined;
} };
/** The text blocks of a message; tool calls, tool results and thinking are not conversation. */
export function messageText(content) {
    if (typeof content === 'string')
        return content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const b of content)
        if (isObj(b) && b['type'] === 'text' && typeof b['text'] === 'string')
            parts.push(b['text']);
    return parts.join('\n');
}
function rowOf(o, sid, sub) {
    const role = o['type'] === 'user' || o['type'] === 'assistant' ? o['type'] : undefined;
    if (!role || o['isMeta'] === true || !isObj(o['message']))
        return undefined;
    const text = messageText(o['message']['content']).trim();
    // The app's own output of a slash command is not something a person or the model said.
    if (!text || text.startsWith('<local-command-'))
        return undefined;
    const ts = Date.parse(str(o['timestamp']) ?? '');
    if (!Number.isFinite(ts))
        return undefined;
    return { uid: str(o['uuid']) ?? null, sid, ts, role, sub, text: indexable(text, MAX_TEXT) };
}
export function claudeAdapter() {
    const skipped = {};
    return {
        agent: 'claude',
        discover(sinceMs) {
            const root = join(configDir(), 'projects');
            const out = [];
            const add = (path, sid, sub) => {
                let s;
                try {
                    s = statSync(path);
                }
                catch {
                    return false;
                }
                if (s.mtimeMs < sinceMs)
                    return false;
                out.push({ agent: 'claude', path, size: s.size, mtimeMs: s.mtimeMs, sid, sub });
                return true;
            };
            const addSubagents = (pdir, name) => {
                const main = mtime(join(pdir, `${name}.jsonl`));
                const sdir = join(pdir, name, 'subagents');
                const sm = mtime(sdir);
                if (sm === undefined || (main !== undefined && main < sinceMs && sm < sinceMs))
                    return;
                for (const f of ls(sdir))
                    if (f.isFile() && f.name.endsWith('.jsonl'))
                        add(join(sdir, f.name), name, true);
            };
            for (const proj of ls(root)) {
                if (!proj.isDirectory())
                    continue;
                const pdir = join(root, proj.name);
                for (const e of ls(pdir)) {
                    if (e.isFile() && e.name.endsWith('.jsonl'))
                        add(join(pdir, e.name), e.name.slice(0, -6), false);
                    // A running subagent makes its chat append to the main file too, so a chat whose main file is older than
                    // the window has no subagent file inside it either: only the chats the window already reached are opened.
                    else if (e.isDirectory())
                        addSubagents(pdir, e.name);
                }
            }
            return out;
        },
        parse(file, fromOffset, deadlineMs, maxBytes) {
            const rows = [];
            const metas = new Map();
            const nextOffset = withFile(file.path, (src) => scanLines(src, fromOffset, deadlineMs, maxBytes, (line, complete) => {
                const h = head(line);
                const isUser = h.includes('"type":"user"');
                const isTitle = !isUser && h.includes('"type":"custom-title"');
                // A model reply carries its `type` after the whole `message` (thinking, tool calls), far past the head of the line,
                // so only the whole line says what it is; one without a text block has nothing to index and is not parsed.
                const isReply = !isUser && !isTitle && line.includes('"type":"assistant"') && line.includes('"type":"text"');
                if (!isUser && !isTitle && !isReply)
                    return complete;
                if (isUser && line.includes('"type":"tool_result"'))
                    return complete;
                const o = parseJson(line);
                if (!isObj(o))
                    return false;
                if (isTitle) {
                    const t = str(o['customTitle']);
                    if (t !== undefined && !file.sub)
                        metas.set(file.sid, { ...metas.get(file.sid), sid: file.sid, title: t });
                    return true;
                }
                const cwd = str(o['cwd']);
                if (cwd !== undefined && !file.sub && metas.get(file.sid)?.cwd === undefined)
                    metas.set(file.sid, { ...metas.get(file.sid), sid: file.sid, cwd });
                const r = rowOf(o, file.sid, file.sub);
                if (r)
                    rows.push(r);
                return true;
            }));
            return { rows, metas: [...metas.values()], nextOffset };
        },
        sessions(sinceMs) {
            const out = [];
            for (const { prof, rec } of profileRecords(sinceMs)) {
                if (rec.cliSessionId === undefined)
                    continue;
                out.push({
                    sid: rec.cliSessionId, desktopId: rec.sessionId, account: prof.name, cwd: rec.cwd, title: rec.title,
                    createdMs: num(rec.createdAt), lastMs: num(rec.lastActivityAt), archived: rec.isArchived === true,
                });
            }
            return out;
        },
        skipped: () => skipped,
    };
}
