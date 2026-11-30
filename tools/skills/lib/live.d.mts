export type ChatState = 'live' | 'idle' | 'ended' | 'dead';
/** A Claude Code chat found under <config>/sessions. unknown: its file is torn, so id and folder are not known. */
export interface Chat {
    id: string;
    pid: number;
    cwd: string;
    root: string;
    state: ChatState;
    idleMin: number | null;
    title: string;
    unknown?: true;
}
/** The part of a process-list row the liveness rule reads: the pid and the start time as a text of a number. */
export interface ProcRow {
    readonly pid: number | string;
    readonly start?: string | undefined;
}
/** ms of the last record that carries a `timestamp`, or null. */
export declare function lastEvent(file: string): number | null;
export declare function chats({ procs, now }?: {
    procs?: readonly ProcRow[] | undefined;
    now?: number;
}): Chat[];
