#!/usr/bin/env node
export interface BuildOptions {
    readonly chat?: string | undefined;
    readonly account?: string | undefined;
    readonly accountOf?: ((title: string) => string) | undefined;
}
export interface BuildResult {
    readonly html: string;
    readonly errors: string[];
    readonly notes: string[];
    readonly words: number;
    readonly title: string;
    readonly questions: number;
    readonly chats: string[];
}
export declare function build(md: string, baseDir?: string, options?: BuildOptions): BuildResult;
export declare const safeName: (name: string) => string;
