#!/usr/bin/env node
// fleet-check.mts - the static checks of every TypeScript tree in the plugin, with the pinned compiler and
// linter from src/node_modules (`npm install --prefix src`):
//
//   node scripts/fleet-check.mjs            types, then lint
//   node scripts/fleet-check.mjs types      the seven typechecks only (no output written)
//   node scripts/fleet-check.mjs lint       the seven lint runs only
//
// Exit 0 = no type error and no lint error (there is no warning baseline: a rule is an error or off in .oxlintrc.json;
// a warning, if one ever shows, is only counted). Exit 1 = at least one error, printed. Exit 2 = the tools are not installed.
//
// The function hooks (tools/hooks/*.ts, hooks/*.ts) are typed by declaration files the host writes into
// .claude-plugin/types (git-ignored); where those are absent their two checks are skipped, not failed.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { nonEmpty } from '../hooks/safe.mjs';

const up = resolve(import.meta.dirname, '..');
// Run by node from src/scripts/ or compiled in scripts/: the plugin root is above either one.
const ROOT = basename(up) === 'src' ? dirname(up) : up;
const NM = `${ROOT}/src/node_modules`;
const TSC = `${NM}/typescript/bin/tsc`;
const OXLINT = `${NM}/oxlint/bin/oxlint`;
const TSGOLINT = `${NM}/@oxlint-tsgolint/${process.platform}-${process.arch}/tsgolint${process.platform === 'win32' ? '.exe' : ''}`;

interface Target { name: string; tsconfig: string; paths: string[]; needs?: string; ignore?: string[]; env?: NodeJS.ProcessEnv }
// tsgolint runs one type checker per Go thread, and in the two function-hook trees each checker spends about 3 GB and 13 s
// expanding the host's generic on() for no-misused-promises and strict-void-return (16 threads: 13.5 GB for tools/hooks).
// One checker there keeps a run near 4 GB; the lint runs start side by side, so the whole lint is no slower.
// no-misused-promises is fixed in tsgolint 7.0.2007 (oxc-project/tsgolint#1291); strict-void-return is not as of 7.0.2009.
const ONE_CHECKER = { GOMAXPROCS: '1' };
// Each tree with the tsconfig that types it. The two function-hook trees need the host's declaration files.
const TARGETS: Target[] = [
  { name: 'src (fleet scripts, hooks, selftests)', tsconfig: 'src/tsconfig.json', paths: ['src/hooks', 'src/scripts'] },
  { name: 'src/probes (browser scripts)', tsconfig: 'src/probes/tsconfig.json', paths: ['src/probes'] },
  { name: 'tools/src (tools hooks and skills)', tsconfig: 'tools/src/tsconfig.json', paths: ['tools/src'], ignore: ['tools/src/skills/walk/**', 'tools/src/skills/**/*.ts'] },
  { name: 'tools/src/skills/walk (skill that drives a browser page: DOM types)', tsconfig: 'tools/src/skills/walk/tsconfig.json', paths: ['tools/src/skills/walk'] },
  { name: 'tools/src/skills page scripts (report ask.ts, video example: plain browser scripts)', tsconfig: 'tools/src/skills/tsconfig.page.json', paths: ['tools/src/skills/report/ask.ts', 'tools/src/skills/video/example'] },
  { name: 'hooks (function hooks of the fleet plugin)', tsconfig: 'src/tsconfig.hooks-root.json', paths: ['hooks'], needs: '.claude-plugin/types/claude-code', env: ONE_CHECKER },
  { name: 'tools/hooks (function hooks of the tools plugin)', tsconfig: 'src/tsconfig.hooks-tools.json', paths: ['tools/hooks'], needs: 'tools/.claude-plugin/types/claude-code', env: ONE_CHECKER },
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

if (!existsSync(TSC) || !existsSync(OXLINT) || !existsSync(TSGOLINT)) {
  process.stderr.write(`fleet-check: no compiler or linter in src/node_modules (run npm install --prefix src)\n`);
  process.exit(2);
}

const mode = process.argv[2] ?? 'all';
if (!['all', 'types', 'lint'].includes(mode)) {
  process.stderr.write('usage: node fleet-check.mjs [types|lint]\n');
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
  const runs = await Promise.all(live.map(async (t) => ({ t, r: await runAsync([OXLINT, '-c', '.oxlintrc.json', '--type-aware', '--tsconfig', t.tsconfig, '--format', 'unix', ...(t.ignore ?? []).map((g) => `--ignore-pattern=${g}`), ...t.paths], { ...process.env, OXLINT_TSGOLINT_PATH: TSGOLINT, ...t.env }) })));
  for (const { t, r } of runs) {
    const lines = r.out.split('\n');
    const count = (level: string): number => lines.filter((l) => l.includes(`[${level}/`)).length;
    process.stdout.write(`${r.code === 0 ? 'ok   ' : 'FAIL '} lint   ${t.name}: ${count('Error')} errors, ${count('Warning')} warnings\n`);
    if (r.code !== 0) { failed++; process.stdout.write(lines.filter((l) => l.includes('[Error/') || !l.includes('[Warning/')).join('\n')); }
  }
}
process.exit(failed ? 1 : 0);
