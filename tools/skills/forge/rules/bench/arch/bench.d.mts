declare const SONNET = "claude-sonnet-5-5";
declare const EDIT_TOOLS: readonly string[];
interface Call {
    readonly model: string;
    readonly prompt: string;
    readonly tools: readonly string[];
}
export declare const ARMS: Readonly<Record<string, readonly Call[]>>;
declare const cleanEnv: () => NodeJS.ProcessEnv;
export interface RunResult {
    out: string;
    err: string;
    code: number | null;
    killed: boolean;
}
declare function run(cmd: string, args: readonly string[], { cwd, env, input, timeout }: {
    cwd: string;
    env?: NodeJS.ProcessEnv | undefined;
    input?: string | undefined;
    timeout?: number;
}): Promise<RunResult>;
declare const git: (cwd: string, ...a: string[]) => Promise<RunResult>;
export declare function parseStream(text: string): {
    model: string | undefined;
    tools: number;
    turns: number | undefined;
    cost: number;
    reply: unknown;
    error: string | undefined;
};
export declare function tap(out: string): {
    pass: number;
    fail: number;
    failed: string[];
};
declare function pool<T, R>(jobs: readonly T[], n: number, fn: (job: T) => Promise<R>): Promise<R[]>;
declare const mean: (xs: readonly number[]) => number;
declare const f1: (x: number) => string;
export { run, git, cleanEnv, pool, EDIT_TOOLS, SONNET, mean, f1 };
