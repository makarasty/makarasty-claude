#!/usr/bin/env node
// impeccable-selftest.mts - checks impeccable.mts: exit codes and the [] of a timeout (#1713), the sha256 pin, and,
// when IMPECCABLE_SELFTEST_EXE names a downloaded release asset, one live scan of a local page with a low-contrast line.
//   node tools/skills/antislop/impeccable-selftest.mts
// Exit 0 = every check passed. Exit 1 = at least one failed; the failing line names what it wanted.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sort } from './impeccable.mts';

const tool = join(import.meta.dirname, 'impeccable.mts');
const tmp = join(tmpdir(), `impeccable-selftest-${process.pid}`);
mkdirSync(tmp, { recursive: true });
let bad = 0;
const check = (ok: boolean, what: string): void => { if (ok) console.log(`ok   ${what}`); else { bad++; console.log(`FAIL ${what}`); } };
const run = (args: string[], cfg = 'cfg'): { code: number; out: string } => {
    const r = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: join(tmp, cfg) }, timeout: 180_000 });
    return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
};

try {
    const one = JSON.stringify([{ antipattern: 'low-contrast', selector: 'p', snippet: '2.1:1' }, { antipattern: 'ai-color-palette', selector: 'em', snippet: 'cyan' }]);
    const s = sort(one, 2, 5);
    check(s.scanned && s.flagged.length === 1 && s.advice['ai-color-palette']?.length === 1, 'exit 2: a flagged rule is flagged, any other is advice');
    check(!sort('[]', 1, 5).scanned, 'exit 1 with [] is "not scanned", never clean (impeccable#1713)');
    check(!sort('', null, 5).scanned, 'a timeout is "not scanned"');
    check(sort('[]', 0, 5).scanned && sort('[]', 0, 5).flagged.length === 0, 'exit 0 with [] is a clean scan');
    check(!sort('not json', 2, 5).scanned, 'output that is not JSON is "not scanned"');
    check(!sort('', 0, 5).scanned && !sort('', 2, 5).scanned, 'empty output is "not scanned" whatever the exit code');
    check(!sort('[]', 2, 5).scanned, 'exit 2 (findings) with an empty list is "not scanned"');
    check(!sort(JSON.stringify([{ rule: 'low-contrast' }]), 2, 5).scanned, 'a finding with no rule id (format changed) is "not scanned", not advice');
    check(run(['scan', '--cdp', '9222']).code === 1 && run(['scan', '--cdp', 'evil.host', '--target', 'x']).code === 1, '--cdp needs a port number and --target');

    const missing = run(['scan', 'http://127.0.0.1:9/']);
    check(missing.code === 1 && /not installed/u.test(missing.out), 'scan without the binary exits 1 and says how to fetch it');
    writeFileSync(join(tmp, 'fake.exe'), 'not the release');
    const fake = run(['install', join(tmp, 'fake.exe')]);
    check(fake.code === 1 && /not the pinned/u.test(fake.out), 'install refuses a file whose sha256 is not the pin');

    // With the impeccable skill installed its launcher runs, with detect's arguments, and the pinned binary is not needed.
    const skillScripts = join(tmp, 'cfg-skill', 'skills', 'impeccable', 'scripts');
    mkdirSync(skillScripts, { recursive: true });
    writeFileSync(join(skillScripts, 'VERSION'), '9.9.9\n');
    writeFileSync(join(skillScripts, 'impeccable'), '#!/bin/sh\ncase "$*" in "detect --json --no-config --no-design-system --viewport 390x844 http://127.0.0.1:9/") ;; *) echo "bad args: $*" >&2; exit 1 ;; esac\necho \'[{"antipattern":"tiny-text","selector":"p","snippet":"9px","severity":"warning"},{"antipattern":"gradient-text","selector":"h1","snippet":"x","severity":"warning"}]\'\nexit 2\n');
    const viaSkill = run(['scan', 'http://127.0.0.1:9/', '--viewport', '390x844', '--json'], 'cfg-skill');
    const sk: unknown = JSON.parse(viaSkill.out.trim().split('\n').at(-1) ?? '{}');
    const skFlagged: unknown = typeof sk === 'object' && sk !== null ? Reflect.get(sk, 'flagged') : undefined;
    check(viaSkill.code === 2 && typeof sk === 'object' && sk !== null && Reflect.get(sk, 'scanned') === true && Array.isArray(skFlagged) && skFlagged.length === 1, 'skill installed: scan runs its launcher with detect arguments and keeps the flagged/advice split');
    check(/impeccable skill 9\.9\.9/u.test(run(['scan', 'http://127.0.0.1:9/'], 'cfg-skill').out) && /^ok .*impeccable$/mu.test(run(['where'], 'cfg-skill').out), 'skill installed: the report names the skill version and `where` names the launcher');

    const exe = process.env['IMPECCABLE_SELFTEST_EXE'] ?? '';
    if (exe === '') console.log('skip live scan: IMPECCABLE_SELFTEST_EXE is not set');
    else {
        check(run(['install', exe]).code === 0, 'install accepts the pinned release asset');
        const page = join(tmp, 'page.html');
        writeFileSync(page, '<!doctype html><html><body style="background:#fff;font:16px sans-serif"><p style="color:#bbb">Grey words on white that nobody can read well.</p></body></html>');
        const live = run(['scan', pathToFileURL(page).href, '--json']);
        const got: unknown = JSON.parse(live.out.trim().split('\n').at(-1) ?? '{}');
        const flagged: unknown = typeof got === 'object' && got !== null ? Reflect.get(got, 'flagged') : undefined;
        const lowContrast = Array.isArray(flagged) && flagged.some((f: unknown) => typeof f === 'object' && f !== null && Reflect.get(f, 'rule') === 'low-contrast');
        check(live.code === 2 && lowContrast, `live scan flags the low-contrast line (exit ${live.code})`);
    }
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
