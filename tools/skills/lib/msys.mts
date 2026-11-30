// Git Bash rewrites an argument that starts with / into a path under its install folder, quoted or not
// (`/settings` -> `C:/Program Files/Git/settings`). unmsys undoes it for free text, selectors and routes, never for file paths.
// Only when MSYSTEM is set; the root comes from EXEPATH or SHELL. Self-check: node msys.mts --selftest
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Env = Readonly<Record<string, string | undefined>>;

const rootOf = (env: Env): string => {
    const msystem = env['MSYSTEM'] ?? '';
    const exe = env['EXEPATH'] ?? '';
    const e = msystem === '' ? '' : exe === '' ? (env['SHELL'] ?? '') : exe;
    if (e === '') {
        return '';
    }
    const p = e.replaceAll('\\', '/').replace(/\/(usr\/)?bin(\/[^/]*\.exe)?$/iu, '');
    return p === '' ? '' : `${p}/`;
};

export function unmsys<T>(s: T, env: Env = process.env): T | string {
    const root = rootOf(env);
    return root !== '' && typeof s === 'string' && s.toLowerCase().startsWith(root.toLowerCase()) ? `/${s.slice(root.length)}` : s;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--selftest')) {
    const git = { MSYSTEM: 'MINGW64', EXEPATH: 'C:\\Program Files\\Git\\bin' };
    assert.equal(unmsys('C:/Program Files/Git/settings/x', git), '/settings/x');
    assert.equal(unmsys('c:/program files/git/html/body', git), '/html/body', 'prefix is case-insensitive');
    assert.equal(unmsys('C:/Program Files/Git/x', { EXEPATH: git.EXEPATH }), 'C:/Program Files/Git/x', 'no MSYSTEM: untouched');
    assert.equal(unmsys('#app', git), '#app');
    assert.equal(unmsys('C:/other/x', git), 'C:/other/x');
    assert.equal(unmsys('C:/Program Files/Git/usr/x', { MSYSTEM: 'MSYS', SHELL: 'C:\\Program Files\\Git\\usr\\bin\\bash.exe' }), '/usr/x', 'root from SHELL');
    assert.equal(unmsys(undefined, git), undefined);
    console.log('msys.mts selftest: ok');
}
