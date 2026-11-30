#!/usr/bin/env node
export declare const VERSION = "0.1.32";
export declare const FLAG: Set<string>;
export interface Finding {
    rule: string;
    selector: string;
    snippet: string;
    severity: string;
}
export interface Scan {
    scanned: boolean;
    why?: string;
    ms: number;
    flagged: Finding[];
    advice: Record<string, Finding[]>;
}
export declare const binPath: () => string;
/** Why the binary cannot run, or undefined when it is in place and matches the pin. */
export declare function unusable(): string | undefined;
/** Parses detect --json output and its exit code into flagged findings and advice per rule. */
export declare function sort(stdout: string, status: number | null, ms: number): Scan;
export declare function scan(target: {
    url: string;
    viewport?: string;
} | {
    cdp: string;
    target: string;
}, timeoutMs?: number): Promise<Scan>;
/** The report antislop prints: flagged findings one per line, advice as counts with up to 3 places each. */
export declare function text(s: Scan, label: string): string;
