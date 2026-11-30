#!/usr/bin/env node
import type { Rec } from './json.mjs';
export type How = 'undo' | 'forever';
/** One line of a plan as a script hands it in. held: why it cannot be chosen; byName: "все" skips it. */
export interface PlanItemIn {
    id: string;
    what?: string;
    bytes?: number | null;
    how: How;
    note?: string;
    held?: string;
    byName?: boolean;
}
export interface PlanItem {
    id: string;
    what: string;
    bytes: number | null;
    how: How;
    note?: string;
    byName?: true;
    held?: string;
    n?: number;
}
export interface Plan {
    tool: string;
    scope: string;
    at: number;
    items: PlanItem[];
    sel: string[] | null;
    selAt: number | null;
    granted: string[];
    grantedAt: number | null;
    lang?: 'ru' | 'en';
}
/** Where the state, the transcript and the clock come from; a test sets them, a run leaves them out. */
export interface Opts {
    sid?: string | undefined;
    dir?: string;
    now?: number;
    transcript?: string;
    tail?: number;
    scope?: string | readonly string[];
    dup?: string;
}
export interface Result {
    code: number;
    out: string;
}
export declare function makePlan(tool: string, items: readonly PlanItemIn[] | readonly Rec[], o?: Opts): Plan & {
    lines: string[];
};
export declare function select(tool: string, o?: Opts): Result;
export declare function grant(tool: string, o?: Opts): Result;
export declare function check(tool: string, ids: readonly string[], o?: Opts): void;
