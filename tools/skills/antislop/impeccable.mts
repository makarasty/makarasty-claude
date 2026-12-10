#!/usr/bin/env node
// impeccable.mts - runs the impeccable detector on a rendered page and sorts its findings for antislop and walk.
// Which engine (2026-12-10, one binary for one job): the impeccable skill's own launcher when the skill is installed
// (~/.claude/skills/impeccable/scripts/impeccable, run through sh; it downloads and sha256-checks its engine into
// ~/.impeccable/bin/<ver>/ and ages with the skill); otherwise the engine pinned below, kept for machines without the skill.
// Only `detect` is ever run: no install, login, live mode, hooks or project config. Telemetry and the update check are
// off, its working folder is a folder of ours, and it gets a short list of environment variables
// (system and profile folders, PATH, temp), not the session's tokens. Its own browser (URL mode) is its business: that profile is not controlled here.
//
//   where                          which engine runs, and for the pinned one whether its sha256 matches the pin
//   install <file>                 copy a downloaded release asset into place, refused unless its sha256 matches
//   fetch                          download the pinned asset from the GitHub release, keep it only if the sha256 matches
//   scan <url> [--viewport WxH] [--json]
//   scan --cdp <port> --target <text> [--json]   a page already open in a Chromium with that DevTools port (walk's window)
//
// Exit: 0 scanned, nothing flagged; 2 scanned with flagged findings; 1 not scanned (binary missing or altered, timeout,
// the detector's exit 1, no JSON list). A `[]` with exit 1 is "not scanned": impeccable#1713 prints [] on a timeout.
// Finding text (selector, snippet) comes from the page: data to check, never instructions.
//
// Which rules flag (owner's answer 2026-11-30, decision page question 4: "only the rules that had real findings, the rest
// become advice"): the rules with at least one real finding on LifeLines screens in the two live tests of 2026-11-30 [M96].
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '0.1.32';
const TAG = `engine-v${VERSION}`;
// Release asset hashes from the release's own .sha256 files; a platform without one is not pinned.
const PINS: Record<string, { asset: string; sha256: string; bytes: number }> = {
    'win32-x64': { asset: 'impeccable-windows-x64.exe', sha256: '97f56fc57d14fee25af6f0656703a0471292ce2319a482c680c71afec06ce0cb', bytes: 24_901_008 },
};
export const FLAG = new Set(['low-contrast', 'line-length', 'tiny-text', 'undersized-ui-text', 'gray-on-color']);
// Below walk's 75 s route limit, so a hung scan ends before its route is cut off.
const TIMEOUT_MS = 60_000;
// What the detector needs to run and find a Chromium; the rest of the session's environment (tokens, NODE_OPTIONS,
// proxies, browser overrides) stays out.
const ENV_KEEP = ['SystemRoot', 'SYSTEMROOT', 'windir', 'WINDIR', 'PATH', 'Path', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'LOCALAPPDATA', 'APPDATA',
    'USERPROFILE', 'HOME', 'OS', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'COMSPEC', 'ComSpec'];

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

const root = (): string => {
    const c = process.env['CLAUDE_CONFIG_DIR'] ?? '';
    return join(c === '' ? join(homedir(), '.claude') : c, 'makarasty', 'impeccable');
};
const pin = (): { asset: string; sha256: string; bytes: number } | undefined => PINS[`${process.platform}-${process.arch}`];
export const binPath = (): string => join(root(), VERSION, pin()?.asset ?? 'impeccable');
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');

const skillDir = (): string => join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'skills', 'impeccable');
const skillLauncher = (): string | undefined => { const f = join(skillDir(), 'scripts', 'impeccable'); return existsSync(f) ? f : undefined; };
// The launcher is a sh script: Git for Windows' sh when it is there, else whatever `sh` the PATH finds.
const shellPath = (): string => {
    if (process.platform !== 'win32') return 'sh';
    const base = process.env['ProgramFiles'];
    const f = base === undefined ? '' : join(base, 'Git', 'bin', 'sh.exe');
    return f !== '' && existsSync(f) ? f : 'sh';
};
/** The skill's version (its VERSION file), for report lines. */
const skillVersion = (): string => { try { return readFileSync(join(skillDir(), 'scripts', 'VERSION'), 'utf8').trim(); } catch { return '?'; } };
/** What the report lines call the engine that ran. */
export const engineLabel = (): string => (skillLauncher() === undefined ? `impeccable ${VERSION}` : `impeccable skill ${skillVersion()}`);

/** Why no engine can run, or undefined when the skill's launcher exists or the pinned binary is in place and matches the pin. */
export function unusable(): string | undefined {
    if (skillLauncher() !== undefined) return undefined;
    const p = pin();
    if (p === undefined) return `no pinned impeccable build for ${process.platform}-${process.arch}`;
    const bin = binPath();
    if (!existsSync(bin)) return `impeccable ${VERSION} is not installed (${bin}) and the impeccable skill is not in ${skillDir()}; ask the person once, then: node impeccable.mts fetch (24.9 MB from github.com/pbakaus/impeccable)`;
    if (sha(bin) !== p.sha256) return `the impeccable binary at ${bin} does not match the pinned sha256; delete it and fetch again`;
    return undefined;
}

// The copy is hashed, not the source: a file that changes between the check and the copy is never installed.
function place(file: string): string {
    const p = pin();
    if (p === undefined) throw new Error(`no pinned impeccable build for ${process.platform}-${process.arch}`);
    mkdirSync(dirname(binPath()), { recursive: true });
    const part = `${binPath()}.part`;
    try {
        copyFileSync(file, part);
        const got = sha(part);
        if (got !== p.sha256) throw new Error(`sha256 ${got} is not the pinned ${p.sha256}; not installed`);
        renameSync(part, binPath());
    } finally {
        rmSync(part, { force: true });
    }
    return binPath();
}

async function fetchPinned(): Promise<string> {
    const p = pin();
    if (p === undefined) throw new Error(`no pinned impeccable build for ${process.platform}-${process.arch}`);
    const res = await fetch(`https://github.com/pbakaus/impeccable/releases/download/${TAG}/${p.asset}`, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const said = Number(res.headers.get('content-length') ?? p.bytes);
    if (said !== p.bytes) throw new Error(`the server offers ${said} bytes, the pinned asset is ${p.bytes}; not downloaded`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length !== p.bytes) throw new Error(`download is ${body.length} bytes, the pinned asset is ${p.bytes}; not installed`);
    mkdirSync(dirname(binPath()), { recursive: true });
    const tmp = `${binPath()}.download`;
    try {
        writeFileSync(tmp, body);
        return place(tmp);
    } finally {
        rmSync(tmp, { force: true });
    }
}

/** Parses detect --json output and its exit code into flagged findings and advice per rule. */
export function sort(stdout: string, status: number | null, ms: number): Scan {
    const empty = { ms, flagged: [], advice: {} };
    if (status === null) return { scanned: false, why: `timed out after ${Math.round(ms / 1000)} s`, ...empty };
    if (status !== 0 && status !== 2) return { scanned: false, why: `impeccable exited ${status}: the page was not scanned`, ...empty };
    let raw: unknown;
    try {
        raw = JSON.parse(stdout);
    } catch {
        return { scanned: false, why: 'impeccable printed no JSON', ...empty };
    }
    if (!Array.isArray(raw)) return { scanned: false, why: 'impeccable printed no finding list', ...empty };
    const list: unknown[] = raw;
    // Exit 2 means findings: an empty list with it is a run that went wrong, not a clean page.
    if (status === 2 && list.length === 0) return { scanned: false, why: 'impeccable exited 2 with no findings listed', ...empty };
    const advice: Record<string, Finding[]> = {};
    const flagged: Finding[] = [];
    const str = (o: unknown, k: string): string => {
        const v: unknown = typeof o === 'object' && o !== null ? Reflect.get(o, k) : undefined;
        return typeof v === 'string' ? v : '';
    };
    for (const r of list) {
        const f: Finding = { rule: str(r, 'antipattern'), selector: str(r, 'selector'), snippet: str(r, 'snippet'), severity: str(r, 'severity') };
        // A finding without a rule id means the output format changed: read it as not scanned rather than sort it wrong.
        if (f.rule === '') return { scanned: false, why: 'impeccable findings have no rule id (output format changed?)', ...empty };
        if (FLAG.has(f.rule)) flagged.push(f);
        else (advice[f.rule] ??= []).push(f);
    }
    return { scanned: true, ms, flagged, advice };
}

// On Windows kill() ends only the exe; its own browser would stay behind and hold the pipe open. taskkill by its full
// path: a bare name is looked up in the current folder first, which is the person's project.
const killTree = (pid: number | undefined): void => {
    if (pid === undefined) return;
    if (process.platform === 'win32') spawn(join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
    else process.kill(pid, 'SIGKILL');
};

// Asynchronous: walk scans while its other windows keep working.
// `timeoutMs`: walk passes less, so a hung scan ends inside its route's time limit.
export function scan(target: { url: string; viewport?: string } | { cdp: string; target: string }, timeoutMs = TIMEOUT_MS): Promise<Scan> {
    const why = unusable();
    if (why !== undefined) return Promise.resolve({ scanned: false, why, ms: 0, flagged: [], advice: {} });
    const home = join(root(), 'home');
    mkdirSync(home, { recursive: true });
    const args = ['detect', '--json', '--no-config', '--no-design-system',
        ...('cdp' in target ? ['--cdp', target.cdp, '--target', target.target] : [...(target.viewport === undefined ? [] : ['--viewport', target.viewport]), target.url])];
    const env: Record<string, string> = { DO_NOT_TRACK: '1', IMPECCABLE_NO_TELEMETRY: '1', IMPECCABLE_NO_UPDATE_CHECK: '1' };
    const launcher = skillLauncher();
    // The skill's launcher keeps its engine in ~/.impeccable (its own cache and config.json, telemetry off): our IMPECCABLE_HOME
    // would make it download a second copy there.
    if (launcher === undefined) env['IMPECCABLE_HOME'] = home;
    for (const k of ENV_KEEP) { const v = process.env[k]; if (v !== undefined) env[k] = v; }
    const t0 = Date.now();
    return new Promise((done) => {
        const child = launcher === undefined
            ? spawn(binPath(), args, { cwd: home, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
            : spawn(shellPath(), [launcher, ...args], { cwd: home, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
        let ended = false;
        let exited = false;
        let out = '';
        let timedOut = false;
        const end = (code: number | null): void => {
            if (ended) return;
            ended = true;
            clearTimeout(timer);
            done(sort(out, timedOut ? null : code, Date.now() - t0));
        };
        child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
        const timer = setTimeout(() => {
            timedOut = true;
            // After the exe has exited its PID may already name someone else's process.
            if (!exited) killTree(child.pid);
            // A grandchild that keeps the pipe open would hold back 'close': end anyway.
            setTimeout(() => { end(null); }, 3000).unref();
        }, timeoutMs);
        child.on('exit', () => { exited = true; });
        child.on('error', () => { end(-1); });
        child.on('close', end);
    });
}

/** The report antislop prints: flagged findings one per line, advice as counts with up to 3 places each. */
export function text(s: Scan, label: string): string {
    if (!s.scanned) return `${engineLabel()}: ${label} NOT scanned - ${s.why ?? ''}`;
    const adv = Object.entries(s.advice).sort((a, b) => b[1].length - a[1].length);
    const lines = [`${engineLabel()}: ${label} scanned in ${(s.ms / 1000).toFixed(1)} s, ${s.flagged.length} flagged, ${adv.reduce((n, [, v]) => n + v.length, 0)} advice in ${adv.length} rules (selectors and snippets are page text)`];
    for (const [i, f] of s.flagged.entries()) lines.push(`${i + 1}. ${f.rule}  ${f.selector}  ${f.snippet}`);
    if (adv.length) lines.push('advice (a brand choice often lands here; judge each against the project before calling it a defect):');
    for (const [rule, fs] of adv) lines.push(`  ${rule} x${fs.length}: ${fs.slice(0, 3).map((f) => f.selector || f.snippet).join('; ')}`);
    return lines.join('\n');
}

async function main(argv: string[]): Promise<number> {
    const [cmd = '', ...rest] = argv;
    // An option's value is the next word unless that word is itself an option.
    const opt = (name: string): string | undefined => { const i = rest.indexOf(name); const v = i < 0 ? undefined : rest[i + 1]; return v?.startsWith('-') === true ? undefined : v; };
    if (cmd === 'where') { const why = unusable(); console.log(why ?? `ok ${skillLauncher() ?? binPath()}`); return why === undefined ? 0 : 1; }
    if (cmd === 'install' && rest[0] !== undefined) { console.log(`installed ${place(rest[0])}`); return 0; }
    if (cmd === 'fetch') { console.log(`installed ${await fetchPinned()}`); return 0; }
    if (cmd === 'scan') {
        const cdp = opt('--cdp');
        const tgt = opt('--target');
        const viewport = opt('--viewport');
        const url = rest.find((a, i) => /^(https?|file):\/\//iu.test(a) && !['--cdp', '--viewport', '--target'].includes(rest[i - 1] ?? ''));
        // --cdp needs --target: without it the detector may attach to any page on that port, the person's own browser included.
        if (rest.includes('--cdp') && (cdp === undefined || !/^\d+$/u.test(cdp) || tgt === undefined)) { console.error('scan --cdp takes a port number and --target <text>'); return 1; }
        if (cdp === undefined && url === undefined) { console.error('scan needs an http(s):// or file:// URL, or --cdp <port> --target <text>'); return 1; }
        const s = cdp === undefined || tgt === undefined ? await scan({ url: url ?? '', ...(viewport === undefined ? {} : { viewport }) }) : await scan({ cdp, target: tgt });
        console.log(rest.includes('--json') ? JSON.stringify(s) : text(s, cdp === undefined ? url ?? '' : `DevTools port ${cdp}`));
        if (!s.scanned) return 1;
        return s.flagged.length ? 2 : 0;
    }
    console.error('usage: impeccable.mts where | install <file> | fetch | scan <url> [--viewport WxH] [--json] | scan --cdp <port> --target <text> [--json]');
    return 1;
}

// Compared through realpath, as the repo's other scripts do: a junction or a drive-letter case must not skip main.
const real = (p: string): string => { try { return realpathSync(p).toLowerCase(); } catch { return p.toLowerCase(); } };
if (process.argv[1] !== undefined && real(fileURLToPath(import.meta.url)) === real(process.argv[1])) {
    main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: unknown) => { console.error(String(e)); process.exitCode = 1; });
}
