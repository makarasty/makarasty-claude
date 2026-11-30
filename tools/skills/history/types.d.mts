export type Role = 'user' | 'assistant';
/** One message worth searching: the text a person or the model wrote, never a tool result. */
export interface Row {
    /** The agent's own message id, used to drop the copies a resumed or cloned chat carries; null when it has none. */
    uid: string | null;
    sid: string;
    ts: number;
    role: Role;
    /** Written by a subagent, not by the main chat. */
    sub: boolean;
    text: string;
}
/** What is known about a chat besides its messages. Every field but `sid` may be missing. */
export interface SessionMeta {
    sid: string;
    /** The app's own id for the chat (`local_<uuid>`), when the agent has one. */
    desktopId?: string | undefined;
    account?: string | undefined;
    cwd?: string | undefined;
    title?: string | undefined;
    createdMs?: number | undefined;
    lastMs?: number | undefined;
    archived?: boolean | undefined;
}
/** One transcript file on disk. */
export interface SourceFile {
    agent: string;
    path: string;
    size: number;
    mtimeMs: number;
    sid: string;
    sub: boolean;
}
export interface ParseResult {
    rows: Row[];
    /** Metadata seen while reading (a cwd, a title the chat set itself). */
    metas: SessionMeta[];
    /** Byte offset just after the last complete line read; the next call starts here. */
    nextOffset: number;
}
/** One agent. A new agent is one file under adapters/ and one line in adapters/index.mts. */
export interface Adapter {
    readonly agent: string;
    /** Transcript files modified at or after `sinceMs` (0 = all), in any order. */
    discover(sinceMs: number): SourceFile[];
    /** Reads from `fromOffset` until the end, `deadlineMs` (epoch ms) or about `maxBytes`, whichever is first. */
    parse(file: SourceFile, fromOffset: number, deadlineMs: number, maxBytes: number): ParseResult;
    /** Titles, accounts and folders the agent keeps outside the transcripts; `sinceMs` limits it to records changed since (0 = all). */
    sessions(sinceMs: number): SessionMeta[];
    /** Files this adapter had to skip, by reason (for `stats`). */
    skipped(): Record<string, number>;
}
export interface Hit {
    agent: string;
    account: string;
    project: string;
    title: string;
    sid: string;
    ts: number;
    sub: boolean;
    snippet: string;
    matches: number;
    score: number;
}
