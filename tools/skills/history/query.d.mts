import { type SessionRow, type Store } from './store.mts';
import type { Hit } from './types.mts';
export interface SearchOpts {
    q: string;
    sinceMs: number;
    agents: string[];
    account?: string | undefined;
    project?: string | undefined;
    limit: number;
    /** Include the messages subagents wrote. */
    sub: boolean;
}
export interface SearchResult {
    hits: Hit[];
    mode: 'all' | 'any' | 'none';
    terms: string[];
}
/** Words and "quoted phrases" -> FTS5 terms. Every term is quoted, so the user's punctuation is never FTS syntax. */
export declare function terms(q: string): string[];
/** Better (more negative) bm25 first; an older message counts for less, down to half its weight. */
export declare const blend: (bm25: number, ageDays: number) => number;
export declare function search(store: Store, o: SearchOpts, now?: number): SearchResult;
/** A chat with no title of its own is named by what it was first asked. */
export declare function firstPrompt(store: Store, agent: string, sid: string): string;
export interface MsgRow {
    ts: number;
    role: string;
    sub: boolean;
    text: string;
}
export interface SessionView {
    session: SessionRow;
    total: number;
    shown: MsgRow[];
    first: number;
    last: number;
}
/** Chats whose id (CLI or app), or the start of it, is `id`. */
export declare function findSessions(store: Store, id: string): SessionRow[];
export declare function sessionView(store: Store, s: SessionRow, o: {
    tail: number;
    grep: string[];
    sub: boolean;
}): SessionView;
/** The last thing a person asked and the last thing the agent answered in a chat (top level only). */
export declare function lastExchange(store: Store, agent: string, sid: string): {
    ask: string;
    reply: string;
};
/** Chats of one project (worktrees folded in), newest first, for any agent. */
export declare function projectSessions(store: Store, cwd: string, sinceMs: number): SessionRow[];
