import type { About, Inbound, LogLine } from './tg-types.mjs';
/** The rules of the Telegram assistant, short on purpose: the whole of it is sent with every turn. */
export declare function systemPrompt(root: string): string;
export declare const SUMMARY_ASK = "Stop the task. Write the memory a fresh assistant needs to carry on this chat with him: who he is to you and how he likes answers (only what he showed), what is open or promised, decisions made, paths and names that will come up again. Plain lines, at most 1500 characters, no greeting, no preamble.";
/** "14:05", or "29.11 14:05" for another day. */
export declare function clock(at: number, now: number): string;
/** His own words of a message: its text, and what he said by voice; nothing when it is a forward (that is someone else's content). */
export declare function wordsOf(inbound: Inbound): string;
export type PromptRec = {
    inbound: Inbound;
    about?: About;
    previous?: string;
};
/** What was said in the chat that the session has not seen (outbound pushes, earlier messages after a new session), newest within the budget. */
export declare function contextLines(log: readonly LogLine[], opts: {
    since: number;
    skip: ReadonlySet<number>;
    now: number;
    budget: number;
}): string[];
/** The prompt of one turn. `seed`: the summary a new session starts from; `context`: lines from contextLines. */
export declare function turnPrompt(recs: readonly PromptRec[], opts: {
    now: number;
    seed?: string;
    context: readonly string[];
    retry?: boolean;
}): string;
/** Every file of a turn, for the log line. */
export declare const pathsOf: (inbound: Inbound) => string[];
