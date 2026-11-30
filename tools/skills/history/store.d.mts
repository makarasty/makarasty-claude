import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Row, SessionMeta } from './types.mts';
export declare const historyDir: () => string;
export declare const dbPath: () => string;
/**
 * What the index holds is only right for the adapters that wrote it. Raise this when an adapter starts keeping what it used
 * to skip (2: Claude model replies, which 1 never read): an index with another number is read again from the start of every
 * Claude file, in the background, while searches go on using the old rows.
 */
export declare const INDEX_VERSION = "2";
/** Agents whose files are read again when the version changes; the rows of the others are unchanged by it. */
export declare const REREAD_AGENTS: string[];
export interface FileState {
    id: number;
    path: string;
    agent: string;
    sizeDone: number;
    mtimeMs: number;
    offset: number;
    head: string;
}
export interface SessionRow {
    agent: string;
    sid: string;
    desktopId: string;
    account: string;
    cwd: string;
    title: string;
    createdMs: number;
    lastMs: number;
    archived: boolean;
}
type Params = SQLInputValue[];
export declare class Store {
    readonly db: DatabaseSync;
    constructor(path?: string);
    close(): void;
    all(sql: string, ...p: Params): Record<string, unknown>[];
    one(sql: string, ...p: Params): Record<string, unknown> | undefined;
    run(sql: string, ...p: Params): void;
    tx<T>(f: () => T): T;
    hasFiles(): boolean;
    /**
     * Makes every file of `agent` look unread, so the next update parses it from the first line (rows already stored are
     * skipped by their message id). Rows with no id would be stored twice, so they go first. Returns the oldest file time
     * among them, the window the re-read has to cover; undefined when there is none.
     */
    requeue(agent: string): number | undefined;
    getMeta(k: string): string | undefined;
    setMeta(k: string, v: string): void;
    file(path: string): FileState | undefined;
    files(agent?: string): FileState[];
    upsertFile(agent: string, path: string, f: {
        sizeDone: number;
        mtimeMs: number;
        offset: number;
        head: string;
    }): number;
    dropFileRows(fid: number): void;
    dropFile(fid: number): void;
    /** Rows already in the index (same agent and message id) are skipped, so a resumed chat's copy adds nothing. */
    addRows(fid: number, agent: string, rows: Row[]): number;
    /** `strong` metadata (the app's chat records) replaces what is stored; weak (read from a transcript) only fills gaps. */
    addSessions(agent: string, metas: SessionMeta[], strong: boolean): void;
}
export declare function toSession(r: Record<string, unknown>): SessionRow;
export {};
