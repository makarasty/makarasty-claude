#!/usr/bin/env node
import type { Server } from 'node:http';
type Raw = Record<string, unknown>;
export declare function cacheDir(): string;
export declare function getLib(want?: string, url?: string): Promise<Buffer>;
export declare function decodePng(body: Buffer): {
    buf: Buffer;
    w: number;
    h: number;
};
interface ServerOpts {
    libSha?: string;
    libUrl?: string;
    maxFiles?: number;
    maxBytes?: number;
    idleMs?: number;
}
interface Receiver {
    port: number;
    token: string;
    close: () => void;
    server: Server;
}
export declare function startServer(dirArg: string, port?: number, { libSha, libUrl, maxFiles, maxBytes, idleMs }?: ServerOpts): Promise<Receiver>;
export declare const readPortFile: (dir: string) => {
    port: number;
    token: string;
};
export declare function snippet(port: number, name: string, selector?: string | null, token?: string): string;
type Block = Raw & {
    id: number;
};
export declare function readBlocks(dir: string): Block[];
export declare function parseBox(s: string): string;
export declare function parseDim(s: string): string;
interface BlockOpts {
    id?: number | string | undefined;
    title?: string | undefined;
    what?: string | undefined;
    files?: string | undefined;
    before?: string | undefined;
    after?: string | undefined;
    viewport?: string | undefined;
    theme?: string | undefined;
    note?: string | undefined;
    box?: string | undefined;
    dim?: string | undefined;
}
export declare function upsertBlock(dir: string, o: BlockOpts): Block;
interface ReportOpts {
    title?: string | undefined;
    out?: string | undefined;
    chat?: string | undefined;
    account?: string | undefined;
    lang?: string | undefined;
    maxInline?: number;
}
export declare function buildReport(dirArg: string, { title, out: outArg, chat, account, lang, maxInline }?: ReportOpts): {
    out: string;
    bytes: number;
    blocks: number;
    warn: string[];
};
type Flags = Record<string, string | true>;
export declare function parseArgs(argv: string[]): {
    pos: string[];
    flags: Flags;
};
export {};
