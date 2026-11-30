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
/** `all`: every word in one message. `soft`: some words were left out (see `dropped`). `any`: at least one word. */
export type Mode = 'all' | 'soft' | 'any' | 'none';
export interface SearchResult {
    hits: Hit[];
    mode: Mode;
    terms: string[];
    dropped: string[];
}
/** The stem of a Cyrillic word of 5+ letters (4+ letters must be left after the ending is cut); any other word comes back as is. */
export declare function stem(word: string): string;
export interface Term {
    /** As the person wrote it, for the heading. */
    word: string;
    /** FTS5 expression for the word as written. */
    exact: string;
    /** FTS5 expression that also matches other forms of a Cyrillic word; the same as `exact` for any other word. */
    stemmed: string;
}
/** Words and "quoted phrases" -> terms. Every term is quoted, so the user's punctuation is never FTS syntax. */
export declare function terms(q: string): Term[];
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
