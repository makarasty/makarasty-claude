// The shapes machine.mts, map.mts and the selftests pass around.
import type { Chat } from '../lib/live.mts';

export type Tier = 'safe' | 'close-app' | 'admin' | 'owner';
export type Method = 'delete' | 'vendor' | 'recycle' | 'uninstall' | 'none';
export const TIERS: readonly Tier[] = ['safe', 'close-app', 'admin', 'owner'];
export const METHODS: readonly Method[] = ['delete', 'vendor', 'recycle', 'uninstall', 'none'];

/** One entry of rules.json or of the person's cleanup-rules.json after loadRules checked it. */
export interface Rule {
    id: string;
    title: string;
    tier: Tier;
    method: Method;
    type?: string;
    os?: string;
    off?: boolean;
    /** from the shipped rules.json: only these may put commands in the elevated .bat */
    shipped?: boolean;
    paths?: string[];
    parents?: string[];
    match?: string;
    keepIn?: string;
    keep?: number;
    requires?: string;
    children?: boolean;
    each?: boolean;
    exclude?: string[];
    heldByApp?: boolean;
    within?: string;
    minMB?: number;
    minAgeHours?: number;
    ageBy?: string;
    running?: string[];
    vendor?: string;
    lose?: string;
    explain?: string;
    recover?: boolean;
    regenerable?: boolean;
    keepRepos?: boolean;
    bat?: string[];
    names?: string[];
}

/** A process as the process list gives it (a field may be missing). */
export interface RawProc {
    pid: number;
    ppid?: number;
    name?: string;
    exe?: string;
    cmd?: string;
    start?: string;
    /** this run or a shell that launched it: it holds no path by naming it, only by running from it */
    self?: boolean | undefined;
}
/** After prep(): k = the executable's normalised path, c = the command line lowercased with backslashes. */
export interface PProc {
    pid: number;
    ppid: number | undefined;
    name: string;
    exe: string;
    cmd: string;
    start: string;
    self: boolean;
    k: string;
    c: string;
}
export interface Volume {
    drive: string;
    maxMB: number;
    nuke: number;
    local: boolean;
}
export interface UninstallEntry {
    key: string;
    name: string;
    kb: number;
    loc: string;
    date: string;
    un: string;
}
export type Session = Chat & { live: boolean };
export interface Ctx {
    now: number;
    procs: PProc[];
    uninstall: UninstallEntry[];
    volumes: Volume[];
    sid: string;
    steam: string;
    sessions: Session[];
    /** the selftest's own process list: apply does not look again */
    fixed?: boolean;
}
export interface Env {
    roots: string[];
    repos: string[];
}

/** What a rule type finds: candidate groups of paths, before sizes and holds. */
export interface Group {
    slug?: string;
    title?: string;
    paths: string[];
    app?: string | undefined;
    perPathAge?: boolean;
    nonEmpty?: boolean;
    evidence?: string[];
    bytes?: number | null;
    newest?: number;
    preset?: boolean;
    method?: Method;
    minMB?: number;
    minAgeHours?: number;
    uninstall?: string;
    lose?: string;
    atomic?: boolean;
}

/** One measured path of an item. held: why the path may not be acted on, from the scan. */
export interface Part {
    path: string;
    bytes: number;
    newest: number;
    links: number;
    files?: number;
    denied?: number;
    partial?: boolean;
    maxPath?: number;
    held?: string | null | undefined;
}
export interface Held {
    path: string;
    why: string;
}
/** A line of the scan: what the person can pick. */
export interface Item {
    id: string;
    rule: string;
    title: string;
    tier: Tier;
    method: Method;
    vendor?: string | undefined;
    paths: string[];
    parts: Part[];
    bytes: number | null;
    newest?: number;
    held: Held[];
    blockers: string[];
    evidence: string[];
    lose?: string | undefined;
    explain?: string | undefined;
    uninstall?: string | undefined;
    atomic?: boolean;
    running?: string[] | undefined;
    app?: string | undefined;
    scratch?: boolean;
    type?: string | undefined;
    recover?: boolean;
    regenerable?: boolean;
    keepRepos?: boolean;
    bat?: string[] | undefined;
    birth?: boolean;
    minAgeHours?: number;
    /** the number the person picks it by, from the plan */
    n?: number | undefined;
}
export interface Summary {
    items: Item[];
    heldOnly: { rule: string; title: string; paths: number; bytes: number; why: string }[];
    omitted: { small: number; young: number };
    roots: string[];
    repos: number;
    live: number;
    hidden: number;
}
