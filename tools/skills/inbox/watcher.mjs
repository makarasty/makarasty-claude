var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
// The Telegram poll with no chat open (owner, 2026-11-19): a resident node process, started by Task Scheduler through
// tg-watch.mjs, runs tools/hooks/telegram.ts unchanged with a node stand-in for the hook engine's `$`. It polls as
// session "watcher" under the same lease as the chats, whose own timers take over 30 s after it stops (at once when it
// exits cleanly). Design, task settings and edge cases: docs/TELEGRAM.md "The watcher".
//   node inbox.mjs scheduler on | off | status
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mainCli } from './cli.mjs';
const here = dirname(fileURLToPath(import.meta.url));
export const TASK = 'makarasty Telegram watcher';
export const SESSION = 'watcher';
const FETCH_MS = 30000;
const LOCK_STALE_MS = 60000;
const HUNG_MS = 180000;
const MAX_FAILS = 120;
const LOG_MAX = 256 * 1024;
const env = (name) => process.env[name] ?? '';
const configDir = () => {
    const own = env('CLAUDE_CONFIG_DIR');
    return own === '' ? join(homedir(), '.claude') : own;
};
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const isObj = (value) => typeof value === 'object' && value !== null;
const codeOf = (e) => (isObj(e) ? e['code'] : undefined);
/** Kills a process and everything it started; Windows has no process groups to signal. */
function killTree(pid) {
    if (pid === undefined)
        return;
    if (process.platform === 'win32')
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else
        try {
            process.kill(pid, 'SIGKILL');
        }
        catch {
            // Gone.
        }
}
/** One command, the whole output, killed at the time limit: `$.process.run`. It inherits this process's hidden console. */
export function run(argv, init = {}) {
    return new Promise((resolve, reject) => {
        const exe = argv[0] === 'node' ? process.execPath : (argv[0] ?? '');
        const cap = 4 << 20;
        let out = '';
        let err = '';
        let settled = false;
        const child = spawn(exe, argv.slice(1), { ...(init.cwd === undefined ? {} : { cwd: init.cwd }), env: { ...process.env, ...init.env }, windowsHide: true, stdio: 'pipe' });
        child.stdout.on('data', (d) => { if (out.length <= cap)
            out += d.toString(); });
        child.stderr.on('data', (d) => { if (err.length <= cap)
            err += d.toString(); });
        const ms = init.timeoutMs ?? 30000;
        const kill = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            killTree(child.pid);
            reject(new Error(`still running after ${ms} ms`));
        }, ms);
        child.on('error', (e) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(kill);
            reject(e);
        });
        child.on('close', (code) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(kill);
            resolve({ exitCode: code ?? 1, stdout: out.slice(0, cap), stderr: err.slice(0, cap), isStdoutTruncated: out.length > cap, isStderrTruncated: err.length > cap });
        });
        child.stdin.on('error', () => undefined);
        child.stdin.end(init.stdin ?? '');
    });
}
/** Writes through a temp file and a rename; a reader holding the file (20-30 chats read `polled` each second) makes the
 *  rename fail on Windows, so it retries, then writes in place as the engine does. Creates the folders, as `$.fs.write`. */
export async function writeText(p, text) {
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    await writeFile(tmp, text);
    for (let i = 0; i < 5; i++) {
        try {
            await rename(tmp, p);
            return;
        }
        catch (e) {
            if (!['EPERM', 'EACCES', 'EBUSY'].includes(String(codeOf(e))))
                break;
            await sleep(25);
        }
    }
    await writeFile(p, text);
    await unlink(tmp).catch(() => undefined);
}
/** `$.model.complete` with no tools, plugins, MCP, hooks or saved session, in an empty folder: the engine's call has none of
 *  them, and the prompt is another chat's text that must not reach a file or a tool. The CLI's login pays for it. */
export async function complete(req) {
    const prompt = typeof req.prompt === 'string' ? req.prompt : Array.isArray(req.prompt) ? req.prompt.map((p) => (typeof p === 'string' ? p : isObj(p) && typeof p['text'] === 'string' ? p['text'] : '')).join('\n') : '';
    const cwd = mkdtempSync(join(tmpdir(), 'tg-explain-'));
    try {
        const argv = [mainCli(), '-p', '--model', req.model ?? 'haiku', '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--output-format', 'json', ...(req.system === undefined ? [] : ['--system-prompt', req.system])];
        const r = await run(argv, { cwd, stdin: prompt, timeoutMs: req.timeoutMs ?? 60000 });
        let parsed = undefined;
        try {
            parsed = JSON.parse(r.stdout);
        }
        catch {
            return { isAnswered: false, reason: 'api-error', status: 0, error: (r.stderr === '' ? r.stdout : r.stderr).slice(0, 300) };
        }
        const text = isObj(parsed) && typeof parsed['result'] === 'string' ? parsed['result'].trim() : '';
        if (isObj(parsed) && parsed['is_error'] === true)
            return { isAnswered: false, reason: 'api-error', status: 0, error: text.slice(0, 300) };
        return text === '' ? { isAnswered: false, reason: 'empty-reply' } : { isAnswered: true, text };
    }
    catch (e) {
        return { isAnswered: false, reason: 'api-error', status: 0, error: e instanceof Error ? e.message : 'failed' };
    }
    finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}
/** A test Bot API is honoured only on this machine: an environment variable can never redirect the token elsewhere. */
export const localApi = (a) => (a !== undefined && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/u.test(a) ? a : undefined);
/** The node stand-in for the parts of the hook engine's `$` that telegram.ts uses. `api` (tests): a localhost Bot API. */
export function engine(o) {
    const api = localApi(o.api);
    return {
        env: { get: (n) => Promise.resolve(env(n) === '' ? undefined : env(n)) },
        fs: {
            read: (p) => readFile(p, 'utf8'),
            write: writeText,
            exists: (p) => Promise.resolve(existsSync(p)),
            list: (p) => readdir(p).then((names) => Promise.all(names.map(async (name) => {
                const s = await lstat(join(p, name)).catch(() => undefined);
                return { name, kind: s?.isFile() === true ? 'file' : s?.isDirectory() === true ? 'directory' : 'other', size: s?.isFile() === true ? s.size : 0, mtimeMs: s?.isFile() === true ? s.mtimeMs : 0, isLink: s?.isSymbolicLink() === true };
            }))),
        },
        http: {
            // A time limit the engine has and fetch has not: after sleep or a dropped network a request waited 300 s for headers.
            fetch: async (url, init = {}) => {
                const r = await fetch(api === undefined ? url : url.replace('https://api.telegram.org', api), { method: init.method ?? 'GET', ...(init.headers === undefined ? {} : { headers: init.headers }), ...(init.body === undefined ? {} : { body: init.body }), signal: AbortSignal.timeout(FETCH_MS) });
                return { status: r.status, ok: r.ok, headers: Object.fromEntries(r.headers), text: await r.text() };
            },
        },
        process: { run },
        plugin: { root: o.root },
        session: { id: () => Promise.resolve(o.session ?? SESSION) },
        clock: {
            now: () => Promise.resolve(Date.now()),
            sleep,
            every: (ms, f) => { const h = setInterval(f, ms); return { cancel: () => { clearInterval(h); } }; },
        },
        model: { complete },
    };
}
// ---- the resident loop ----
const alive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (e) {
        return codeOf(e) === 'EPERM';
    }
};
/** One watcher per config dir: `watcher.lock` = "<pid> <start ms>", touched every 10 s; a lock untouched for a minute
 *  is a dead one's even if its pid was reused. */
export function takeLock(tg) {
    const f = join(tg, 'watcher.lock');
    for (let i = 0; i < 2; i++) {
        try {
            const fd = openSync(f, 'wx');
            writeSync(fd, `${process.pid} ${Date.now()}`);
            closeSync(fd);
            return true;
        }
        catch (e) {
            if (codeOf(e) !== 'EEXIST')
                throw e;
            const pid = Number(readFileSync(f, 'utf8').split(' ')[0]) || 0;
            let fresh = false;
            try {
                fresh = Date.now() - statSync(f).mtimeMs < LOCK_STALE_MS;
            }
            catch {
                // Gone meanwhile.
            }
            if (pid !== 0 && pid !== process.pid && fresh && alive(pid))
                return false;
            rmSync(f, { force: true });
        }
    }
    return false;
}
export const lockOwner = (tg) => {
    try {
        const f = join(tg, 'watcher.lock');
        const pid = Number(readFileSync(f, 'utf8').split(' ')[0]) || 0;
        return pid !== 0 && Date.now() - statSync(f).mtimeMs < LOCK_STALE_MS && alive(pid) ? pid : 0;
    }
    catch {
        return 0;
    }
};
// The token travels in every Bot API URL; a log line never carries it.
const scrub = (s) => s.replace(/bot\d{5,}:[\w-]{20,}/gu, 'bot<token>').replace(/\b\d{5,}:[\w-]{20,}/gu, '<token>');
function logger(tg) {
    const f = join(tg, 'watcher.log');
    return (line) => {
        try {
            if (existsSync(f) && statSync(f).size > LOG_MAX)
                renameSync(f, `${f}.1`);
            appendFileSync(f, `${new Date().toISOString()} ${scrub(line)}\n`);
        }
        catch {
            // A log that cannot be written never stops the poll.
        }
    };
}
/** What the loop does after a tick: keep going, or exit so the task's 1-minute trigger starts a fresh process. */
export function verdict(s) {
    if (s.inflightMs > HUNG_MS)
        return 'exit-hung';
    if (s.fails >= MAX_FAILS)
        return 'exit-failing';
    return 'ok';
}
/** The resident poll. Returns the exit code: 0 a clean stop (plugin moved, signal), 1 hung or failing. */
export async function runWatcher(o) {
    const cfg = configDir();
    const tg = join(cfg, 'makarasty', 'telegram');
    mkdirSync(tg, { recursive: true });
    if (!takeLock(tg))
        return 0;
    const log = logger(tg);
    const mod = await import(__rewriteRelativeImportExtension(pathToFileURL(join(here, '..', '..', 'hooks', 'telegram.ts')).href));
    const tick = isObj(mod) ? mod['telegramTick'] : undefined;
    if (typeof tick !== 'function') {
        log('telegram.ts has no telegramTick: exit');
        return 1;
    }
    const $ = engine({ root: o.root, api: o.api ?? process.env['WATCHER_TELEGRAM_API'] });
    log(`start pid ${process.pid}, node ${process.version}, plugin ${o.root}`);
    let fails = 0;
    let inflight = 0;
    let stop = () => undefined;
    const done = new Promise((resolve) => { stop = resolve; });
    const timer = setInterval(() => {
        if (inflight !== 0)
            return;
        if (!existsSync(join(cfg, 'makarasty', 'inbox.on'))) {
            fails = 0;
            return;
        }
        inflight = Date.now();
        const ran = Reflect.apply(tick, undefined, [$]);
        Promise.resolve(ran).then(() => { fails = 0; }, (e) => {
            fails++;
            if (fails === 1 || fails % 30 === 0)
                log(`tick failed (${fails} in a row): ${e instanceof Error ? e.message : String(e)}`);
        }).finally(() => { inflight = 0; });
    }, 1000);
    const beat = setInterval(() => {
        try {
            const now = new Date();
            utimesSync(join(tg, 'watcher.lock'), now, now);
        }
        catch {
            // Recreated below if lost.
        }
        const v = verdict({ fails, inflightMs: inflight === 0 ? 0 : Date.now() - inflight });
        if (v !== 'ok') {
            log(v === 'exit-hung' ? 'a tick has run 3 min: exit for a fresh start' : `${fails} failed ticks in a row: exit for a fresh start`);
            stop(1);
            return;
        }
        const now = o.pluginRoot?.();
        if (o.pluginRoot !== undefined && now !== o.root) {
            log(`plugin moved to ${now ?? '(none)'}: exit for a fresh start`);
            stop(0);
        }
    }, 10000);
    const onSignal = () => { stop(0); };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'])
        process.on(sig, onSignal);
    const code = await done;
    clearInterval(timer);
    clearInterval(beat);
    // Hand the lease to the chats now rather than in 30 s.
    try {
        if (readFileSync(join(tg, 'polled'), 'utf8').split(' ')[1] === SESSION)
            writeFileSync(join(tg, 'polled'), `0 ${SESSION}`);
    }
    catch {
        // No lease.
    }
    rmSync(join(tg, 'watcher.lock'), { force: true });
    log(`stop, code ${code}`);
    return code;
}
// ---- Task Scheduler ----
const xmlEsc = (s) => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
/** The task: at log on and every minute (IgnoreNew makes a running watcher skip it), in his session so screenshots work,
 *  no 72 h limit, normal priority (the default 7 is below normal and its children inherit it), no battery or idle stops. */
export function taskXml(o) {
    const q = (s) => `"${s}"`;
    const args = `--headless ${q(o.node)} ${q(o.launcher)} --config ${q(o.config)}`;
    const systemRoot = env('SystemRoot') === '' ? 'C:\\Windows' : env('SystemRoot');
    return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>makarasty-tools</Author><Description>Answers the owner's Telegram bot while no Claude chat is open. inbox.mjs scheduler off removes it.</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger><Enabled>true</Enabled><UserId>${xmlEsc(o.user)}</UserId></LogonTrigger>
    <TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>${o.start}</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>${xmlEsc(o.user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEsc(join(systemRoot, 'System32', 'conhost.exe'))}</Command><Arguments>${xmlEsc(args)}</Arguments></Exec></Actions>
</Task>
`;
}
const schtasks = (a) => spawnSync('schtasks', a, { encoding: 'utf8', windowsHide: true });
const ago = (ms) => (ms < 120e3 ? `${Math.round(ms / 1000)} s` : ms < 7200e3 ? `${Math.round(ms / 60e3)} min` : `${Math.round(ms / 3600e3)} h`);
const readOr = (p, otherwise) => { try {
    return readFileSync(p, 'utf8');
}
catch {
    return otherwise;
} };
/** `inbox.mjs scheduler on|off|status`. */
export function schedulerCmd(sub, say = (s) => process.stdout.write(`${s}\n`)) {
    const cfg = configDir();
    const base = join(cfg, 'makarasty');
    const tg = join(base, 'telegram');
    if (process.platform !== 'win32') {
        say('inbox: the scheduled watcher is Windows only; elsewhere the chats poll as before');
        return 1;
    }
    if (sub === 'on') {
        const launcher = join(base, 'bin', 'tg-watch.mjs');
        mkdirSync(dirname(launcher), { recursive: true });
        copyFileSync(join(here, 'tg-watch.mjs'), launcher);
        const user = `${env('USERDOMAIN')}${env('USERDOMAIN') === '' ? '' : '\\'}${env('USERNAME')}`;
        // The task reads the start as local time.
        const local = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19);
        const xml = taskXml({ user, node: process.execPath, launcher, config: cfg, start: local });
        const f = join(tmpdir(), `tg-watch-task-${process.pid}.xml`);
        // schtasks reads the XML as UTF-16.
        writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]));
        const c = schtasks(['/Create', '/TN', TASK, '/XML', f, '/F']);
        rmSync(f, { force: true });
        if (c.status !== 0) {
            say(`inbox: the task was not created: ${(c.stderr === '' ? c.stdout : c.stderr).trim()}`);
            return 1;
        }
        const r = schtasks(['/Run', '/TN', TASK]);
        say(`inbox: scheduled task "${TASK}" created (at log on and every minute, hidden); ${r.status === 0 ? 'started now' : `not started now: ${(r.stderr === '' ? r.stdout : r.stderr).trim()}`}`);
        return 0;
    }
    if (sub === 'off') {
        const had = schtasks(['/Query', '/TN', TASK]).status === 0;
        if (had) {
            schtasks(['/End', '/TN', TASK]);
            schtasks(['/Delete', '/TN', TASK, '/F']);
        }
        // Only the watcher itself, by the pid in its lock: a reply it started finishes and is sent.
        const pid = lockOwner(tg);
        if (pid !== 0) {
            try {
                process.kill(pid);
            }
            catch {
                // Gone.
            }
        }
        try {
            if (readFileSync(join(tg, 'polled'), 'utf8').split(' ')[1] === SESSION)
                writeFileSync(join(tg, 'polled'), `0 ${SESSION}`);
        }
        catch {
            // No lease.
        }
        rmSync(join(tg, 'watcher.lock'), { force: true });
        rmSync(join(base, 'bin', 'tg-watch.mjs'), { force: true });
        say(`inbox: ${had ? `scheduled task "${TASK}" removed` : 'no scheduled task'}${pid === 0 ? '' : `, watcher ${pid} stopped`}; the chats poll Telegram as before`);
        return 0;
    }
    if (sub === 'status' || sub === undefined) {
        const q = schtasks(['/Query', '/TN', TASK, '/FO', 'LIST', '/V']);
        const field = (k) => new RegExp(`^${k}:\\s*(.*)$`, 'imu').exec(q.stdout)?.[1]?.trim();
        const pid = lockOwner(tg);
        const [at = '0', who = ''] = readOr(join(tg, 'polled'), '0').split(' ');
        const lastok = Number(readOr(join(tg, 'lastok'), '0')) || 0;
        say(q.status === 0 ? `task: ${field('Status') ?? '?'}, last run ${field('Last Run Time') ?? '?'}, last result ${field('Last Result') ?? '?'}` : 'task: none (`inbox.mjs scheduler on` creates it)');
        say(`watcher: ${pid === 0 ? 'not running' : `running, pid ${pid}`}; inbox ${existsSync(join(base, 'inbox.on')) ? 'on' : 'off (nothing polls)'}`);
        say(`poll: lease ${who === '' ? '(none)' : who} ${Number(at) === 0 ? '' : `${ago(Date.now() - Number(at))} ago`}; last good poll ${lastok === 0 ? 'never' : `${ago(Date.now() - lastok)} ago`}`);
        const tail = readOr(join(tg, 'watcher.log'), '').trim().split('\n').slice(-3);
        if ((tail[0] ?? '') !== '')
            say(`log:\n  ${tail.join('\n  ')}`);
        return 0;
    }
    say('inbox: scheduler on | off | status');
    return 2;
}
