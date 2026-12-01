#!/usr/bin/env node
interface LinkRec {
    path: string;
    target: string;
}
type Raw = Record<string, unknown>;
type Verdict = 'trash' | 'ask' | 'keep';
interface WtItem {
    id: string;
    kind: 'worktree';
    name: string | undefined;
    path: string;
    branch: string | undefined;
    sha: string | undefined;
    ignored?: string[] | undefined;
    verdict: Verdict;
    reason: string;
    n?: number;
}
interface BrItem {
    id: string;
    kind: 'branch';
    name: string;
    sha: string;
    verdict: Verdict;
    reason: string;
    n?: number;
}
type Item = WtItem | BrItem;
interface Scan {
    repo: string;
    default: string;
    inTrash: number;
    items: Item[];
}
export declare function cmdScan(repo: string, strict?: boolean, bases?: string[]): Scan;
type Kind = 'branch' | 'worktree' | 'worktree-meta';
export declare const globalIndex: () => string;
interface NewRec {
    id: string;
    kind: Kind;
    name: string;
    sha: string | null;
    from: string;
    to: string;
    ref: string | null;
    branch?: string | undefined;
    meta?: {
        gitdir: string | null;
        HEAD: string | null;
    } | undefined;
    ignored?: string[] | undefined;
    bin?: boolean | undefined;
    links?: LinkRec[] | undefined;
    warn?: string | undefined;
}
type Stored = NewRec & {
    at: string;
};
type TrashGate = (ids: string[]) => boolean;
interface Failure {
    id: string;
    why: string;
}
interface Trashed {
    done: Stored[];
    failed: Failure[];
}
export declare function cmdTrash(repo: string, ids: string[], safe: boolean, gate: TrashGate, bases?: string[]): Trashed | null;
export declare function cmdTrash(repo: string, ids: string[], safe: boolean, gate?: null, bases?: string[]): Trashed;
export declare function cmdList(repo: string, all: boolean): Raw[];
export declare function cmdRestore(repo: string, id: string, as?: string): {
    restored: string[];
    notes: string[];
};
export declare function cmdToBin(repo: string, ids: string[]): {
    moved: string[];
    failed: Failure[];
};
interface Emptied {
    gone: string[];
    failed: Failure[];
    notes: string[];
}
export declare function cmdEmpty(repo: string, ids: string[], olderMs: number | undefined, all: boolean, gate: TrashGate): Emptied | null;
export declare function cmdEmpty(repo: string, ids: string[], olderMs?: number, all?: boolean, gate?: null): Emptied;
export {};
