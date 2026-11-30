/** Text for Telegram's HTML mode: only &, < and > are special there. Cut fields as plain text first, then escape. */
export declare const esc: (s: string) => string;
/** A chat's plain words as Telegram HTML: escaped, code-like parts as <code>; with md, also **bold** and *italic* (never
 *  inside code). */
export declare function rich(s: string, md?: boolean): string;
/**
 * The phone message of an inbox item, the owner's pick B3 (2026-11-17): the question first and bold, so a lock screen shows
 * it; "project · kind · age" small under it, and a note under that when the phone cannot answer it whole.
 */
export declare function phoneHtml(m: {
    question: string;
    meta: string;
    note?: string | undefined;
}): string;
/**
 * The inline keyboard: options in one row when short (up to 3, 34 characters together), else one per row; "Details" last.
 * `multi`: a multi-select question, one option per row, a tap ticks it (`sel` holds the ticked indexes) and "Done" sends
 * them. `later`: one question of several, "Later" answers it so the others need not wait for it.
 */
export declare function phoneKeyboard(options: readonly string[], more?: boolean, lang?: string, o?: {
    multi?: boolean | undefined;
    sel?: readonly number[] | undefined;
    later?: boolean | undefined;
}): {
    inline_keyboard: {
        text: string;
        callback_data: string;
    }[][];
};
/** What an answered message becomes: one grey line, no emoji, easy to scroll past and to read back later; it starts with
 *  the chat's account when known ("dev2 · question — answer"). */
export declare const collapsed: (short: string, outcome: string, account?: string) => string;
/** One small grey line: a note, an acknowledgement, a hint. */
export declare const note: (text: string) => string;
/** The bot's /help: a bold title, one bullet per line, a grey note at the end. */
export declare function helpHtml(lang: string | undefined): string;
/** /status: the count in bold, a line per waiting question (already cut as plain text), the inbox's state in grey. */
export declare function statusHtml(lang: string | undefined, count: number, items: readonly {
    question: string;
    where: string;
    age: string;
}[], alive: boolean): string;
/** The explanation under a question: the model's text in a quote, and the hint; or the "no explanation" line. */
export declare function explainHtml(lang: string | undefined, question: string, text: string | undefined): string;
/**
 * A model's Markdown answer as Telegram HTML: **bold**, `code`, ``` blocks, # headings as bold, - lists as •. Short: the first
 * paragraphs up to about `head` characters are shown, the rest folds into an expandable quote; the whole is kept under 3800.
 * Converted paragraph by paragraph, so a cut never lands inside a tag.
 */
export declare function mdToTg(md: string, head?: number): string;
