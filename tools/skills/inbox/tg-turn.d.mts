import type { Ran } from './tg-media.mjs';
type Call = {
    kind: 'ok';
    text: string;
    sid: string;
    ctx: number;
} | {
    kind: 'limit';
    until: number | undefined;
} | {
    kind: 'auth';
} | {
    kind: 'timeout';
} | {
    kind: 'crash';
    why: string;
};
/** What a finished `claude -p --output-format json` run means. */
export declare function classify(ran: Ran, sid: string, now: number): Call;
/** "на dev2: ..." names the account for this turn. */
export declare function forcedOf(text: string, names: readonly string[]): {
    name: string;
    rest: string;
} | undefined;
/** `inbox.mjs telegram`. */
export declare function telegramTurn(): Promise<number>;
export {};
