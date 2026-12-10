#!/usr/bin/env node
// fleet-check.mts - the static checks of every TypeScript tree in the plugin, with the pinned compiler and
// linter from src/node_modules (`npm install --prefix src`):
//
//   node scripts/fleet-check.mts            types, then lint
//   node scripts/fleet-check.mts types      the seven typechecks only (no output written)
//   node scripts/fleet-check.mts lint       the seven lint runs only
//
// Exit 0 = no type error and no lint error (there is no warning baseline: a rule is an error or off in .oxlintrc.json;
// a warning, if one ever shows, is only counted). Exit 1 = at least one error, printed. Exit 2 = the tools are not installed.
//
// The function hooks (tools/hooks/*.ts, hooks/*.ts) are typed by declaration files the host writes into
// .claude-plugin/types (git-ignored); where those are absent their two checks are skipped, not failed.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { nonEmpty } from '../hooks/safe.mts';

const ROOT = resolve(import.meta.dirname, '..');
const NM = `${ROOT}/src/node_modules`;
const TSC = `${NM}/typescript/bin/tsc`;
const OXLINT = `${NM}/oxlint/bin/oxlint`;
// The typed rules run in tsrs-lint (oxc-project/tsrs, a Rust port of tsgolint's rules), oxlint's backend from 1.92 on.
// On the two function-hook trees it gave tsgolint 7.0.2009's findings in about 3 s and 1.3-4.7 GB instead of 13-19 s and
// 3.3-13.4 GB (2026-12-01; tsgolint expanded the host's generic on(), oxc-project/tsgolint#1545). One thread keeps
// tools/hooks at 1.4 GB in the same time, so those two targets get one; the lint runs start side by side.
const TYPED_LINT = `${NM}/.bin/tsrs-lint${process.platform === 'win32' ? '.cmd' : ''}`;

interface Target { name: string; tsconfig: string; paths: string[]; needs?: string; ignore?: string[]; env?: NodeJS.ProcessEnv }
const ONE_THREAD = { RAYON_NUM_THREADS: '1' };
// Each tree with the tsconfig that types it (all in src/). Node runs the .mts as they are; only the browser scripts are
// built to .js, which no lint reads. The forge fixtures (tools/skills/**/*.ts) are test data. The two function-hook trees
// need the host's declaration files. The typed lint ignores --tsconfig for types: it takes the nearest tsconfig.json
// of each file, so scripts/, hooks/, tools/hooks/, tools/skills/ and tools/skills/walk/ each hold one that extends these.
const BUILT = ['**/*.js'];
const TARGETS: Target[] = [
  { name: 'fleet scripts, hooks, selftests', tsconfig: 'src/tsconfig.json', paths: ['hooks', 'scripts'], ignore: ['hooks/*.ts', 'scripts/*.ts', 'scripts/fixtures/**', ...BUILT] },
  { name: 'browser probes (scripts/*.ts)', tsconfig: 'src/tsconfig.probes.json', paths: ['scripts/design-probe.ts', 'scripts/visual-probe.ts'] },
  { name: 'tools hooks and skills', tsconfig: 'src/tsconfig.tools.json', paths: ['tools/hooks', 'tools/skills'], ignore: ['tools/hooks/*.ts', 'tools/skills/walk/**', 'tools/skills/**/*.ts', ...BUILT] },
  { name: 'tools/skills/walk (skill that drives a browser page: DOM types)', tsconfig: 'src/tsconfig.walk.json', paths: ['tools/skills/walk'] },
  { name: 'tools page scripts (report ask.ts, compare.ts, page.ts and player.ts, video example: plain browser scripts)', tsconfig: 'src/tsconfig.page.json', paths: ['tools/skills/report/ask.ts', 'tools/skills/report/compare.ts', 'tools/skills/report/page.ts', 'tools/skills/report/player.ts', 'tools/skills/video/example'], ignore: BUILT },
  { name: 'hooks (function hooks of the fleet plugin)', tsconfig: 'src/tsconfig.hooks-root.json', paths: ['hooks'], ignore: ['hooks/*.mts'], needs: '.claude-plugin/types/claude-code', env: ONE_THREAD },
  { name: 'tools/hooks (function hooks of the tools plugin)', tsconfig: 'src/tsconfig.hooks-tools.json', paths: ['tools/hooks'], ignore: ['tools/hooks/*.mts'], needs: 'tools/.claude-plugin/types/claude-code', env: ONE_THREAD },
];

function run(args: string[], env: NodeJS.ProcessEnv = process.env): { code: number; out: string } {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
}

function runAsync(args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    const p = spawn(process.execPath, args, { cwd: ROOT, env });
    let stdout = '', stderr = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { stdout += d; });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { stderr += d; });
    p.on('error', (e) => { done({ code: 1, out: String(e) }); });
    p.on('close', (c) => { done({ code: c ?? 1, out: `${stdout}${stderr}` }); });
  });
}

if (!existsSync(TSC) || !existsSync(OXLINT) || !existsSync(TYPED_LINT)) {
  process.stderr.write(`fleet-check: no compiler or linter in src/node_modules (run npm install --prefix src)\n`);
  process.exit(2);
}

const mode = process.argv[2] ?? 'all';
if (!['all', 'types', 'lint'].includes(mode)) {
  process.stderr.write('usage: node fleet-check.mts [types|lint]\n');
  process.exit(2);
}

let failed = 0;
const live = TARGETS.filter((t) => {
  if (!nonEmpty(t.needs) || existsSync(`${ROOT}/${t.needs}`)) return true;
  process.stdout.write(`SKIP  ${t.name}: no ${t.needs} (the host writes it)\n`);
  return false;
});
if (mode !== 'lint') {
  for (const t of live) {
    const r = run([TSC, '-p', `${ROOT}/${t.tsconfig}`, '--noEmit']);
    const errors = r.out.split('\n').filter((l) => l.includes('error TS')).length;
    process.stdout.write(`${r.code === 0 ? 'ok   ' : 'FAIL '} types  ${t.name}: ${errors} errors\n`);
    if (r.code !== 0) { failed++; process.stdout.write(r.out); }
  }
}
if (mode !== 'types') {
  const runs = await Promise.all(live.map(async (t) => ({ t, r: await runAsync([OXLINT, '-c', '.oxlintrc.json', '--type-aware', '--tsconfig', t.tsconfig, '--format', 'unix', ...(t.ignore ?? []).map((g) => `--ignore-pattern=${g}`), ...t.paths], { ...process.env, OXLINT_TSGOLINT_PATH: TYPED_LINT, ...t.env }) })));
  for (const { t, r } of runs) {
    const lines = r.out.split('\n');
    const count = (level: string): number => lines.filter((l) => l.includes(`[${level}/`)).length;
    process.stdout.write(`${r.code === 0 ? 'ok   ' : 'FAIL '} lint   ${t.name}: ${count('Error')} errors, ${count('Warning')} warnings\n`);
    if (r.code !== 0) { failed++; process.stdout.write(lines.filter((l) => l.includes('[Error/') || !l.includes('[Warning/')).join('\n')); }
  }
}
process.exit(failed ? 1 : 0);
