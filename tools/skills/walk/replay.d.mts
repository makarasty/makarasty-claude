#!/usr/bin/env node
import type { PwPage } from './pw.mjs';
type Rec = Record<string, unknown>;
interface Size {
    width: number;
    height: number;
}
interface Call {
    id: string;
    name: string;
    input: Rec;
    resultMs: number | null;
    result: string;
    failed: boolean;
}
/** The browser tool calls of a transcript in order, each with the result that came back for it, and the first line's time. */
export declare function readCalls(jsonl: string): {
    calls: Call[];
    firstMs: number | null;
};
interface El {
    role: string;
    name: string;
    placeholder: string;
    /** Which of the elements with this role, name and placeholder in the same listing it is: `.nth(n)`, not always the first. */
    nth: number;
}
/** Every element line of a read_page or find result, by ref. */
export declare function parseElements(text: string): Map<string, El>;
interface Built {
    tool: string;
    recordedMs: number;
    body: string[];
    kind: 'run' | 'refused' | 'failed';
}
/** The recorded steps of a transcript: what to run and what the agent spent on each. */
export declare function buildSteps(jsonl: string): {
    steps: Built[];
    viewport: Size;
    origins: string[];
};
/** The scenario module for a transcript, as TypeScript source. */
export declare function toScenario(jsonl: string, source: string): string;
export interface Ctx {
    outDir: string;
    shot(label: string): Promise<string>;
    saveText(text: unknown): Promise<string>;
    js(page: PwPage, source: string): Promise<unknown>;
}
export {};
