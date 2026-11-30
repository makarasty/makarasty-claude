#!/usr/bin/env node
import type { Chat } from '../lib/live.mjs';
export declare const LIMITS: {
    idleMin: number;
    ageMin: number;
    cpuMs: number;
    sampleSec: number;
    minMb: number;
};
export type Limits = typeof LIMITS;
/** One process of the snapshot. created: ms since the epoch (0 when unknown); cpu: 100 ns units; priv/ws/commit: bytes. */
export interface Proc {
    pid: number;
    ppid: number;
    name?: string;
    cmd?: string;
    start?: string;
    created?: number;
    cpu: number;
    priv?: number;
    ws?: number;
    commit?: number;
}
export interface Tcp {
    pid: number;
    state: string;
    lp: number;
}
export interface Snap {
    procs: Proc[];
    tcp: Tcp[];
}
export type Owner = {
    kind: 'chat';
    id: string;
    title: string;
    state: string;
    idleMin: number | null;
    root: string;
} | {
    kind: 'chatapp';
} | {
    kind: 'terminal';
    name: string;
    pid: number;
} | {
    kind: 'unknown';
};
export type Verdict = 'CANDIDATE' | 'ASK' | 'KEEP';
export interface Row {
    pid: number;
    kind: string;
    mb: number;
    commitMb: number;
    has: string[];
    ageMin: number | null;
    ports: number[];
    conns: number;
    cpuMs: number;
    owner: Owner;
    cmd: string;
    /** leaves first */
    pids: number[];
    created: number | null;
    /** ms since epoch: pid reuse check before taskkill */
    pidCreated: Record<number, number | null>;
    verdict: Verdict;
    why: string[];
}
type OwnerFound = {
    kind: 'chat';
    chat: Chat;
} | {
    kind: 'chatapp';
} | {
    kind: 'terminal';
    name: string;
    pid: number;
} | {
    kind: 'unknown';
};
export declare function classOf(p: {
    cmd?: string;
    name?: string;
}, listens?: boolean): string | null;
export declare function ownerOf(p: Proc, byPid: ReadonlyMap<number, Proc>, chatByPid: ReadonlyMap<number, Chat>, chatList: readonly Chat[]): OwnerFound;
export declare function analyse(snap: Snap, later: ReadonlyMap<number, number>, chatList: readonly Chat[], now?: number, lim?: Limits): Row[];
export declare function snapshot(): Snap;
export declare function sample(): Map<number, number>;
export declare function scan(lim?: Limits): Row[];
export declare const line: (r: Row) => string;
export {};
