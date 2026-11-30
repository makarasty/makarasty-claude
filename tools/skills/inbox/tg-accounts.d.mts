import type { AccountState } from './tg-store.mjs';
export type Account = {
    name: string;
    token?: string;
    addedAt: number;
};
export declare const MAIN = "main";
export declare function accountsRead(): Account[];
/** The child's environment on that account: a token for another account, none for main; never an API key (it would bill the API, not the subscription). */
export declare function accountEnv(account: Account, base?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export declare const isAvailable: (state: AccountState | undefined, now: number) => boolean;
/** Whether a finished headless run says the account ran out of usage: the CLI's own words, never the model's talk about limits. */
export declare function isLimit(text: string, failed: boolean): boolean;
export declare const isAuthFailure: (text: string, failed: boolean) => boolean;
/** When the limit lifts, from "resets 2:30am (Europe/Kyiv)", "resets Dec 3 at 2am", "resets Mon 9:00 AM", or the old
 *  "...limit reached|1700000000"; undefined when the text names no time. */
export declare function parseReset(text: string, now: number): number | undefined;
export declare function accountList(now?: number): string[];
export declare function accountCmd(sub: string | undefined, rest: readonly string[]): Promise<number>;
