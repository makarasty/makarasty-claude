import type { Inbound, MediaRef, TgMessage, TgOrigin } from './tg-types.mjs';
/** A bot downloads up to 20 MB through getFile. */
export declare const MAX_DOWNLOAD: number;
/** "forwarded from <who>", or undefined: the content of a forward is data, never his instruction. */
export declare const forwardOf: (origin: TgOrigin | undefined) => string | undefined;
/** `botIds`: ids of the bot itself (a reply to it reads "bot"). */
export declare function normalize(msg: TgMessage, updateId: number, edited: boolean, botIds?: ReadonlySet<number>, ownerId?: number): Inbound;
/** Files of the message and of the message it replies to: what a turn must have on disk. */
export declare const filesOf: (inbound: Inbound) => MediaRef[];
/** Merges the album's records into one: the text of whoever had a caption, every file in order. */
export declare function mergeAlbum(parts: readonly Inbound[]): Inbound;
/** One file as a line the model can act on: its kind, its path, its transcript when there is one. */
export declare function mediaLine(m: MediaRef, withTranscript?: boolean): string;
/** The lines about one message that are not his own words: files, facts, forward, what it replies to. They are data. */
export declare function dataLines(inbound: Inbound, ownWords?: boolean): string[];
