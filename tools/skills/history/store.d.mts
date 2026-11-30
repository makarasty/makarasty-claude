import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Row, SessionMeta } from './types.mts';
export declare const historyDir: () => string;
/**
 * The number is part of the file name: an index only fits the adapters that wrote it, so code that keeps something an older
 * one skipped (2: Claude model replies, masked secrets) opens a new file and builds it in the background, and older code
 * (a copied install that has not reloaded) keeps using its own file. Old files are left alone and can be deleted.
 */
export declare const INDEX_VERSION = "2";
export declare const dbPath: () => string;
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
