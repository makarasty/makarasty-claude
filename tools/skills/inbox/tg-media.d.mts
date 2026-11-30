import type { Inbound, MediaRef } from './tg-types.mjs';
export type Bot = {
    token: string;
    chat: string;
};
export declare function botOf(): Bot | undefined;
/** A test Bot API counts only on this machine: an environment variable can never send the token elsewhere. */
export declare function apiBase(): string;
export type Ran = {
    code: number | undefined;
    stdout: string;
    stderr: string;
    timedOut: boolean;
    failed: boolean;
};
/** One command with a time limit, no window; its output (capped), never an exception. `file` is run through node when it is a .mjs. */
export declare function exec(file: string, args: readonly string[], opts: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    stdin?: string;
    timeoutMs: number;
}): Promise<Ran>;
export declare const mediaDir: (messageId: number) => string;
/** Saves one file; sets `path`, or `note` with the reason. Returns true when the failure is one a later try may fix. */
export declare function download(bot: Bot, media: MediaRef, messageId: number): Promise<boolean>;
type Voice = {
    exe: string;
    model: string;
    lang: string;
};
/** The owner's speech recognition: TG_VOICE_EXE / voice.json, else where the installer puts it; undefined when absent. */
export declare function voiceOf(): Voice | undefined;
/** Text of an audio file, or the reason there is none. Never throws. */
export declare function transcribe(path: string): Promise<{
    text: string;
} | {
    note: string;
}>;
/** Downloads every file of a message and of the one it replies to, and transcribes what is spoken. A download is kept on disk and a
 *  transcript beside it (<file>.txt), so a retry starts where the last try stopped. `transient`: something failed in a way worth another
 *  try (the network); `late`: the time for media ran out before everything was done. */
export declare function fetchAll(inbound: Inbound, bot: Bot | undefined, deadline: number): Promise<{
    transient: boolean;
    late: boolean;
}>;
export {};
