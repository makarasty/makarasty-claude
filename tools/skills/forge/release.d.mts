#!/usr/bin/env node
interface PluginState {
    readonly name: string;
    readonly repo: string | undefined;
    readonly installed?: string | undefined;
    readonly inPlace?: boolean | undefined;
}
export declare const waiting: <T extends PluginState>(s: readonly T[]) => T[];
export {};
