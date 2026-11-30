#!/usr/bin/env node
import { type Obj } from '../history/util.mts';
export declare const mask: (s: string | null | undefined) => string;
export declare const clip: (s: string | null | undefined, n: number) => string;
export declare const safe: (s: string | null | undefined, n?: number) => string;
type Kind = 'h' | 'm' | 'p';
export interface Prompt {
    text: string;
    cmd: string | undefined;
    kind: Kind;
}
export declare function promptOf(o: Obj): Prompt | null;
export interface Ev {
    ts: string;
    key: string;
    kind: Kind;
    strict: boolean;
    broad: boolean;
    plain: boolean;
    text: string;
}
export interface Scan {
    id: string;
    file: string;
    maxCtx: number;
    agents: number;
    calls: Record<string, number>;
    cmds: Record<string, number>;
    events: Ev[];
}
export declare function scanFile(file: string, headOnly?: boolean): Promise<Scan>;
export declare function installedSkills(cfg: string): string[];
type Metrics = Record<string, number>;
export declare function repeated(hp: {
    sid: string;
    text: string;
}[], { n, minChats, top }?: {
    minChats?: number | undefined;
    n?: number | undefined;
    top?: number | undefined;
}): {
    phrase: string;
    chats: number;
}[];
export interface Report {
    generated: string;
    since: string;
    until: string;
    prevSince: string;
    prevUntil: string;
    window: Metrics;
    previous: Metrics;
    topSkills: {
        name: string;
        uses: number;
        chats: number | undefined;
        cat: string;
    }[];
    unusedSkills: string[];
    installedSkills: number;
    accounts: Record<string, number>;
    repeated: {
        phrase: string;
        chats: number;
    }[];
    scanned: {
        files: number;
        full: number;
        head: number;
        sessions: number;
    };
}
export interface CollectOpts {
    cfg: string;
    since: string;
    until: string;
    log?: (m: string) => void;
    prompts?: string | null | undefined;
}
export declare function collect({ cfg, since, until, log, prompts }: CollectOpts): Promise<Report>;
export declare function render(r: Report, saved?: Saved | null): string;
/** The two fields of an earlier saved report that render compares against. */
export interface Saved {
    until: string;
    window: Metrics;
}
export declare function run(argv: string[], cfg: string): Promise<string>;
export {};
