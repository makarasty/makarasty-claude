export type Option = {
    label: string;
    description?: string | undefined;
    preview?: string | undefined;
};
export type Question = {
    question: string;
    header?: string | undefined;
    options?: Option[] | undefined;
    multiSelect?: boolean | undefined;
};
export type Item = {
    id: string;
    kind: 'ask' | 'choice' | 'card';
    at: number;
    session: string;
    cwd: string;
    chat: string;
    questions?: Question[] | undefined;
    ask?: string | undefined;
    actions?: string[] | undefined;
    recap?: string | undefined;
    title?: string | undefined;
    brief?: string | undefined;
    background?: string | undefined;
    taskId?: string | undefined;
    context?: string | undefined;
    explain?: string | undefined;
    host?: string | undefined;
    account?: string | undefined;
    found?: string | undefined;
    phone?: boolean | undefined;
};
export type Answer = {
    id: string;
    at: number;
    by: 'inbox' | 'chat';
    answers?: Record<string, string> | undefined;
    choice?: string | undefined;
    standing?: boolean | undefined;
};
export declare const PUSH_AFTER_MS: number;
export declare const TTL_MS: Record<Item['kind'], number>;
export declare const UNANSWERED_TTL_MS: number;
export declare const safe: (s: string) => string;
/** The item id carries its chat, so a chat finds its own answers by prefix with one listing. */
export declare const itemId: (session: string, toolUseId: string) => string;
export declare const ownedBy: (id: string, session: string) => boolean;
/** A message's own words: the engine's <system-reminder> blocks (session notes, hook text) taken out. */
export declare function clean(text: string): string;
/** Where the chat stands, for the item: the last few messages, newest last, each cut short. */
export declare function contextOf(messages: readonly {
    role: string;
    text: string;
}[], n?: number, each?: number): string;
/** The thing itself, as plain lines: the questions with their options, the box's question, or the card. */
export declare function body(item: Item): string;
/** The prompt a small model gets to explain the item to an operator who sees it cold. */
export declare function explainPrompt(item: Item): string;
/** A one-click way to the chat: a sidebar link when it runs under the inbox's own account, else the app link to try in
 *  that account's window (the sidebar of one account does not list another's chats). */
export declare function link(item: {
    id: string;
    host?: string | undefined;
    chat: string;
    account?: string | undefined;
}, account: string | undefined): string;
/** Where a question comes from, as every inbox question must start: "<project> · <chat title, short>". The hook refuses an
 *  inbox dialog whose question does not start with it (the owner could not tell which chat asked, 2026-11-13). */
export declare function sourceTag(item: {
    cwd: string;
    chat: string;
}): string;
/** Whether a question the inbox chat asks names its source: it starts with the tag (case and spaces aside). */
export declare const namesSource: (question: string, item: {
    cwd: string;
    chat: string;
}) => boolean;
export declare const STALE_MS: number;
export declare const CARD_IDLE_MS: number;
export type Undeliverable = {
    now?: number;
    typedAfter?: boolean | undefined;
    archived?: boolean | undefined;
    muted?: boolean | undefined;
    prompt?: boolean | undefined;
    started?: string | undefined;
    pushed?: string | undefined;
    later?: boolean | undefined;
    idle?: number | undefined;
};
/**
 * Why an answer must not go into the asking chat as a message, or undefined. `typedAfter`: the person wrote in that chat after
 * the question; `archived`: the chat is archived; `muted`: the person muted it. A live dialog (an ask the chat still waits on in
 * its own window) is no message, so `prompt: false` drops the age rule for it. `started`: a session already runs the card's
 * work (named here); `pushed`: the remote branch that holds a push box's commit; `later`: the chat began a new turn since, so
 * its box is gone; `idle`: ms since the chat's last activity.
 */
export declare function undeliverable(item: Item, o?: Undeliverable): string | undefined;
/** One item as the inbox chat shows it: where from, how long it waits, the plain explanation, the thing itself. */
export declare function render(item: Item, now?: number, account?: string): string;
export type PhoneAsk = {
    item: string;
    html: string;
    message: {
        question: string;
        meta: string;
        note: string;
    };
    short: string;
    options: string[];
    reply: boolean;
    account?: string;
    q?: string;
    of?: number;
    later?: boolean;
    multi?: boolean;
};
/**
 * The phone message (notify.mjs ask): which question, which options, whether a tap or a reply is a whole answer. Buttons
 * answer only where one tap is a whole answer: a one-question ask that is not multi-select, or a box's actions. A card is
 * started from the inbox chat (it needs a new session) and a multi-question ask needs every answer at once: those say so,
 * with only the details button. `message` is the channel-neutral text, `html` its Telegram rendering; `short` is the question
 * cut for the one grey line an answered message becomes. `lang` is the person's (strings.mts langOf), en when not given.
 */
export declare function phoneAsk(item: Item, now?: number, lang?: string, account?: string): PhoneAsk;
/** The phone messages for an item: one, or for a dialog of several questions one per question, each with its own
 *  buttons (owner, 2026-11-18: "where are the answer options?"); `q`/`of` let the poller gather the answers into one.
 *  Each of several has "Later" (`later`), so the answers given are not held back by one he cannot answer yet (owner,
 *  2026-11-27: two picked, the third asked him to look at something, and only "looked" was offered). */
export declare function phoneAsks(item: Item, now?: number, lang?: string, account?: string): PhoneAsk[];
/** What an AskUserQuestion hook returns for an inbox answer: the tool's own result shape, so the model reads it as the dialog's. */
export declare function toResult(item: Item, answer: Answer): {
    questions: Question[];
    answers: Record<string, string>;
};
/** The prompt a chat gets for a choice or card answered in the inbox: the whole question and the operator's pick, never a bare "yes". */
export declare function deliveryText(item: Item, answer: Answer): string;
/** An answer for an ask item: a {question: answer} map; a single-question item also takes a bare string. */
export declare function normalizeAnswer(item: Item, raw: unknown): {
    answers: Record<string, string>;
} | {
    choice: string;
};
/** Anything the person must decide himself: a commit, push, merge, deploy, release, tag, a delete or overwrite, money, a send, a permission, a prod step, a new feature or task. Stems, matched anywhere in a word: over-refusing only leaves the question to the person. */
export declare const CONSENT: RegExp;
/**
 * The whitelist: a question that is nothing but "continue" plus at most two words naming the work ("Продолжить с миграцией
 * схемы?"). No second clause, no other verb (Russian infinitives: ть|ти|чь|ться|тись), more than 2 words left means a real question.
 * A banned-word list (CONSENT) can never be complete; this is the shape that decides, CONSENT stays as a second net.
 */
export declare function continueShape(question: string): boolean;
/**
 * The answers map for an ask item whose every question is only "continue?" (work already under way), or undefined.
 * Per question: short (60 chars), matches the continue words, and exactly two options, one yes-like and one no-like
 * ("Продолжить через REST" / "через GraphQL" is a choice between approaches, not this). Undefined when the question, header,
 * any label, description or preview touches CONSENT, or a question is multiSelect.
 * Regex stems over Russian and English, miss other languages; the standing rule gates it, so a miss only leaves the question to the person.
 */
export declare function continueAnswer(item: Item): Record<string, string> | undefined;
export declare const expired: (item: Item, now?: number, answered?: boolean) => boolean;
export type Report = {
    id: string;
    at: number;
    session: string;
    cwd: string;
    chat: string;
    recap?: string | undefined;
    excerpt?: string | undefined;
    error?: boolean | undefined;
    urgent?: boolean | undefined;
    started?: boolean | undefined;
    host?: string | undefined;
    account?: string | undefined;
};
export declare const QUIET_MS: number;
export declare const MAX_MS: number;
export declare const REPORT_TTL_MS: number;
export declare const UNSEEN_REPORT_TTL_MS: number;
/** Whether the waiting reports (not woken about yet) are due for one wake. An urgent one (a chat the inbox started, a turn
 *  that died on an error, a last message that waits on the person) is due at once: only the rest wait for the batch. */
export declare function dueReports(waiting: readonly Report[], now?: number): boolean;
/** The final message, cut to 2000 chars: its start (what was asked and done) and its end (findings, what is left). */
export declare function excerptOf(answer: string): string;
/** Whether most words of the shorter text (4+ letters) are in the other: the same thing said twice. */
export declare function overlaps(a: string, b: string, min?: number): boolean;
/** Whether the text `a` says nothing beyond `b`: most of a's own words (4+ letters) are in b. A recap that adds a finding is not. */
export declare function covered(a: string, b: string, min?: number): boolean;
/** Reports grouped by chat, newest chat first: the newest report in full, up to 4 earlier recaps a line each. `nameOf`: the
 *  account name of a report's uuid (profiles.mts accountName); the heading names it when known. */
export declare function renderReports(reports: readonly Report[], now?: number, account?: string, nameOf?: (uuid: string | undefined) => string | undefined): string;
export declare const TG_PROMPT = "[Telegram]";
/** Whether a prompt is such a prompt: it must START with the head (the app may put its own plugin frame first). Merely
 *  containing "[Telegram]" is not enough: a chat's question quoted in a wake or a delivered answer could carry it. */
export declare const isTelegramPrompt: (text: string) => boolean;
/** His own words in such a prompt: the quoted lines only. */
export declare const telegramWords: (prompt: string) => string;
type Rec = Record<string, unknown>;
export declare const isRec: (x: unknown) => x is Rec;
export declare const isItem: (x: unknown) => x is Item;
export declare const isAnswer: (x: unknown) => x is Answer;
export declare const isReport: (x: unknown) => x is Report;
export declare const questionsOf: (x: unknown) => Question[] | undefined;
/** A typed copy of an item file, or undefined when it is not one (no id, at, cwd or a known kind). */
export declare function toItem(x: unknown): Item | undefined;
/** A typed copy of a report file, or undefined when it has no id or at. */
export declare function toReport(x: unknown): Report | undefined;
export {};
