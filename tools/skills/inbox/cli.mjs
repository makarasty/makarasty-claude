// Where the Claude CLI that runs the inbox's own sessions lives: shared by inbox.mjs and the Telegram watcher. Not in
// core.mts, which the hook engine imports and which must stay free of node:fs.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const env = (name) => process.env[name] ?? '';
// Several accounts run side by side as separate app windows, one profile folder each (launched with --user-data-dir).
export const profilesDir = () => {
    const own = env('INBOX_PROFILES_DIR');
    return own === '' ? join(env('LOCALAPPDATA'), 'Claude-Profiles') : own;
};
const versionOf = (v) => v.split('.').map((n) => Number(n) || 0);
/** Newest first. */
function byVersionDesc(a, b) {
    const x = versionOf(a);
    const y = versionOf(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++)
        if ((x[i] ?? 0) !== (y[i] ?? 0))
            return (y[i] ?? 0) - (x[i] ?? 0);
    return 0;
}
export function bundledCli(prof) {
    const own = env('INBOX_CLAUDE');
    if (own !== '')
        return own;
    const top = join(prof.dir, 'claude-code');
    try {
        for (const v of readdirSync(top).sort(byVersionDesc)) {
            for (const h of readdirSync(join(top, v))) {
                const exe = join(top, v, h, 'claude.exe');
                if (existsSync(exe))
                    return exe;
            }
        }
    }
    catch {
        // No bundled CLI: the one on PATH.
    }
    return 'claude';
}
// The profile whose CLI runs the inbox's own sessions: main, else the first real profile (one with claude-code or claude-code-sessions
// inside; a folder like apps, holding app copies, is not one). Undefined: no app profiles, the CLI on PATH.
export function mainProf() {
    let p = [];
    try {
        p = readdirSync(profilesDir());
    }
    catch {
        // No app profiles.
    }
    if (p.includes('main'))
        return 'main';
    return p.find((n) => existsSync(join(profilesDir(), n, 'claude-code')) || existsSync(join(profilesDir(), n, 'claude-code-sessions')));
}
export const mainCli = () => {
    const name = mainProf() ?? '';
    return bundledCli({ name, dir: join(profilesDir(), name) });
};
