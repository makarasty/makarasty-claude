import type { Adapter } from '../types.mts';
export declare const configDir: () => string;
/** The main transcript of a CLI session id, wherever its project folder is; undefined when there is none. */
export declare function transcriptPath(cliSessionId: string): string | undefined;
/** The text blocks of a message; tool calls, tool results and thinking are not conversation. */
export declare function messageText(content: unknown): string;
export declare function claudeAdapter(): Adapter;
