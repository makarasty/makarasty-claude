// fleet-manifest.mts - proof that the shipped browser scripts (.js) are what their TypeScript sources beside them
// compile to, checkable without the compiler.
//
// Node runs every other .mts as it is (type stripping), so only the scripts a page runs are built: the two probes in
// scripts/ (pasted into a page) and the skills' page scripts (report's ask.ts and compare.ts, the video example). A .ts edited
// without a rebuild, or a .js edited by hand, would ship the old script unnoticed, so the build records a SHA-256 of
// every source and every output in src/build.sha256, and `check` recomputes them with node alone.
//
//   node scripts/fleet-manifest.mts write    after tsc (`npm run build --prefix src` does it)
//   node scripts/fleet-manifest.mts check    exit 0 when every file matches, 1 with the paths that do not

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..').split('\\').join('/');
const MANIFEST = `${ROOT}/src/build.sha256`;
// The folders holding browser scripts (src/tsconfig.probes.json and src/tsconfig.page.json `include`), each .ts with its
// .js beside it. A .js there with no .ts is stale too.
const DIRS = ['scripts', 'tools/skills/report', 'tools/skills/video/example'];
const list = (d: string, ext: string): string[] => readdirSync(`${ROOT}/${d}`).filter((n) => n.endsWith(ext) && !n.endsWith('.d.ts')).map((n) => `${d}/${n}`);

// Every source and the output it compiles to, as repo-relative paths, sorted.
function files(): string[] {
  return DIRS.flatMap((d) => list(d, '.ts').flatMap((s) => [s, `${s.slice(0, -3)}.js`])).sort();
}

// Hashed with LF line ends: git checks .ts and .js out as LF (.gitattributes), so a file built from a
// CRLF copy on one machine is the same file on every clone.
const sha = (p: string): string => existsSync(`${ROOT}/${p}`)
  ? createHash('sha256').update(readFileSync(`${ROOT}/${p}`, 'utf8').split('\r\n').join('\n')).digest('hex') : 'missing';

function main(mode: string | undefined): number {
  if (mode === 'write') {
    const all = files();
    const missing = all.filter((f) => sha(f) === 'missing');
    // A source tsc did not compile (outside the tsconfig `include`) would otherwise be recorded as fine.
    if (missing.length) { process.stderr.write(`fleet-manifest: not built: ${missing.join(' ')}\n`); return 1; }
    writeFileSync(MANIFEST, all.map((f) => `${sha(f)}  ${f}\n`).join(''));
    return 0;
  }
  if (mode === 'check') {
    if (!existsSync(MANIFEST)) { process.stdout.write('STALE: src/build.sha256 is missing: run npm run build --prefix src\n'); return 1; }
    const want = new Map<string, string>();
    for (const l of readFileSync(MANIFEST, 'utf8').split('\n')) {
      const m = /^([0-9a-f]{64}|missing) {2}(.+)$/u.exec(l.replace(/\r$/u, ''));
      if (m) want.set(m[2] ?? '', m[1] ?? '');
    }
    const bad: string[] = [];
    const now = files();
    for (const f of now) if (want.get(f) !== sha(f)) bad.push(f);
    for (const f of want.keys()) if (!now.includes(f)) bad.push(`${f} (gone)`);
    for (const f of DIRS.flatMap((d) => list(d, '.js'))) if (!now.includes(f)) bad.push(`${f} (no source)`);
    if (bad.length) {
      process.stdout.write(`STALE: changed since the last build, or never built: ${bad.join(' ')}\n  run npm run build --prefix src\n`);
      return 1;
    }
    process.stdout.write(`BUILD CURRENT: ${now.length} files match src/build.sha256\n`);
    return 0;
  }
  process.stderr.write('usage: node fleet-manifest.mts write|check\n');
  return 2;
}

process.exitCode = main(process.argv[2]);
