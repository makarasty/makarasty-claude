export declare const TASK = "makarasty Telegram watcher";
export declare const SESSION = "watcher";
export type RunResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    isStdoutTruncated: boolean;
    isStderrTruncated: boolean;
};
/** One command, the whole output, killed at the time limit: `$.process.run`. It inherits this process's hidden console. */
export declare function run(argv: readonly string[], init?: {
    cwd?: string;
    env?: Record<string, string>;
    stdin?: string;
    timeoutMs?: number;
}): Promise<RunResult>;
/** Writes through a temp file and a rename; a reader holding the file (20-30 chats read `polled` each second) makes the
 *  rename fail on Windows, so it retries, then writes in place as the engine does. Creates the folders, as `$.fs.write`. */
export declare function writeText(p: string, text: string): Promise<void>;
type Completion = {
    isAnswered: true;
    text: string;
} | {
    isAnswered: false;
    reason: string;
    status?: number;
    error?: string;
};
/** `$.model.complete` with no tools, plugins, MCP, hooks or saved session, in an empty folder: the engine's call has none of
 *  them, and the prompt is another chat's text that must not reach a file or a tool. The CLI's login pays for it. */
export declare function complete(req: {
    model?: string;
    prompt?: unknown;
    system?: string;
    timeoutMs?: number;
}): Promise<Completion>;
/** A test Bot API is honoured only on this machine: an environment variable can never redirect the token elsewhere. */
export declare const localApi: (a: string | undefined) => string | undefined;
/** The node stand-in for the parts of the hook engine's `$` that telegram.ts uses. `api` (tests): a localhost Bot API. */
export declare function engine(o: {
    root: string;
    session?: string;
    api?: string | undefined;
}): Record<string, unknown>;
/** One watcher per config dir: `watcher.lock` = "<pid> <start ms>", touched every 10 s; a lock untouched for a minute
 *  is a dead one's even if its pid was reused. */
export declare function takeLock(tg: string): boolean;
export declare const lockOwner: (tg: string) => number;
/** What the loop does after a tick: keep going, or exit so the task's 1-minute trigger starts a fresh process. */
export declare function verdict(s: {
    fails: number;
    inflightMs: number;
}): 'exit-hung' | 'exit-failing' | 'ok';
/** The resident poll. Returns the exit code: 0 a clean stop (plugin moved, signal), 1 hung or failing. */
export declare function runWatcher(o: {
    root: string;
    pluginRoot?: () => string | undefined;
    api?: string;
}): Promise<number>;
/** The task: at log on and every minute (IgnoreNew makes a running watcher skip it), in his session so screenshots work,
 *  no 72 h limit, normal priority (the default 7 is below normal and its children inherit it), no battery or idle stops. */
export declare function taskXml(o: {
    user: string;
    node: string;
    launcher: string;
    config: string;
    start: string;
}): string;
/** `inbox.mjs scheduler on|off|status`. */
export declare function schedulerCmd(sub: string | undefined, say?: (s: string) => void): number;
export {};
