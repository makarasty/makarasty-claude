#!/usr/bin/env node
import { type Obj } from '../history/util.mts';
export declare const slugOf: (cwd: string) => string;
export declare const mask: (s: string | null | undefined) => string;
export declare function humanText(o: Obj): {
    text: string;
    cmd: string | undefined;
} | null;
export declare const endsWithQuestion: (t: string | null | undefined) => boolean;
interface Todo {
    content?: string | undefined;
    subject?: string | undefined;
    activeForm?: string | undefined;
    status?: string | undefined;
}
/** What one transcript says about its main chain. */
export interface Scan {
    id: string;
    file: string;
    title: string | null;
    first: string | null;
    firstTs: string | null;
    start: string | null;
    last: string | null;
    prompts: string[];
    sig: string[];
    partial: number;
    lastText: string | null;
    edited: string[];
    commits: number;
    pushes: number;
    handoff: boolean;
    todos: Todo[] | null;
}
export declare function scanFile(file: string): Promise<Scan | null>;
export declare const desktopTitle: (id: string) => string | null;
export declare const desktopSessions: () => {
    id: string;
    title: string | null;
    account: string;
}[];
interface Dirty {
    p: string;
    dir: boolean;
}
export declare function uncommitted(edited: string[], dirty: Dirty[] | null): string[];
interface Verdict {
    verdict: string;
    date: string;
}
export declare function readLedger(cfg: string, cwd: string): Map<string, Verdict>;
export declare function settledOf(ids: string[], act: number, ledger: Map<string, Verdict>, now?: number): {
    hidden: boolean;
    mark: string;
} | null;
export interface Chat {
    id: string;
    title: string | null;
    account: string | null;
    archived: boolean;
    start: string | null;
    last: string | null;
    live: boolean;
    first: string;
    prompts: string[];
    lastText: string;
    asks: boolean;
    edited: string[];
    editedOutside: number;
    uncommitted: string[];
    unchecked: string[];
    settled: string | null;
    partial: number;
    openTodos: string[];
    commits: number;
    pushes: number;
    handoff: boolean;
    clones: string[];
    forkOf: string | null;
}
/** A chat of the same project in another agent, read from the history index. */
export interface OtherChat {
    agent: string;
    id: string;
    title: string;
    last: number;
    ask: string;
    reply: string;
}
export interface Result {
    cwd: string;
    days: number;
    skipped: number;
    hidden: number;
    gitRepo: boolean;
    total: number;
    chats: Chat[];
    other: OtherChat[];
}
export interface CollectOpts {
    cwd: string;
    days?: number;
    limit?: number;
    self?: string | null;
    cfg: string;
    showAll?: boolean;
}
export declare function collect({ cwd, days, limit, self, cfg, showAll }: CollectOpts): Promise<Result>;
export declare function render(r: Result): string;
export {};
