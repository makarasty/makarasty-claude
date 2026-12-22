#!/usr/bin/env node
// Self-check of record.mts: the pure parts, then a real recording of two local pages when Playwright and ffmpeg are found.
// Usage: node record-selftest.mts   (exit 1 when any case behaves wrong; set REPORT_PLAYWRIGHT to a folder with playwright)
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Sample } from './record.mts';
import { dedupePoints, encodeArgs, findFfmpeg, findPlaywright, gifArgs, parseOpts } from './record.mts';

let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const base = ['--before', 'a', '--after', 'b', '--out', 'o'];
const def = parseOpts(base);
check('args: defaults', typeof def !== 'string' && def.seconds === 4 && def.viewport[0] === 1280 && def.viewport[1] === 800 && def.format === 'mp4' && !def.gif && def.setup === null && def.labelBefore === 'Было' && def.labelAfter === 'Стало' && def.axis === 'top', JSON.stringify(def));
const full = parseOpts([...base, '--viewport', '800x600', '--seconds', '2.5', '--setup', '/?devLogin', '--wait-ms', '300', '--track', '#x', '--label-before', 'Old', '--label-after', 'New', '--gif', '--format', 'webm', '--axis', 'left']);
check('args: every flag', typeof full !== 'string' && full.viewport[0] === 800 && full.seconds === 2.5 && full.setup === '/?devLogin' && full.waitMs === 300 && full.track === '#x' && full.labelBefore === 'Old' && full.gif && full.format === 'webm' && full.axis === 'left', JSON.stringify(full));
check('args: --setup-until is kept as written', (() => { const r = parseOpts([...base, '--setup', '/?devLogin', '--setup-until', 'window.ok === 1']); return typeof r !== 'string' && r.setupUntil === 'window.ok === 1' && typeof def !== 'string' && def.setupUntil === null; })());
check('args: bad axis', typeof parseOpts([...base, '--axis', 'bottom']) === 'string');
check('args: missing url is one line', typeof parseOpts(['--before', 'a']) === 'string');
check('args: bad viewport', typeof parseOpts([...base, '--viewport', '800']) === 'string');
check('args: bad seconds', typeof parseOpts([...base, '--seconds', '0']) === 'string');
check('args: bad format', typeof parseOpts([...base, '--format', 'avi']) === 'string');
check('args: unknown flag', typeof parseOpts([...base, '--nope']) === 'string');

const mp4 = encodeArgs('in.webm', 'out.mp4', 1.25, 4, 'mp4');
check('encode mp4: the asked flags, -ss after -i', ['libx264', 'yuv420p', '28', 'veryfast', '12', '+faststart', '-an'].every((a) => mp4.includes(a)) && mp4.indexOf('-ss') > mp4.indexOf('-i') && mp4[mp4.indexOf('-ss') + 1] === '1.250' && mp4[mp4.indexOf('-t') + 1] === '4' && mp4.at(-1) === 'out.mp4', mp4.join(' '));
const webm = encodeArgs('in.webm', 'out.webm', 0, 4, 'webm');
check('encode webm: vp9 flags', ['libvpx-vp9', '40', '-b:v', '0', '-row-mt', '1', '-an'].every((a) => webm.includes(a)) && !webm.includes('libx264'), webm.join(' '));
check('encode: a short source is padded', (mp4[mp4.indexOf('-vf') + 1] ?? '').includes('tpad=stop_mode=clone'));
const gif = gifArgs('a.mp4', 'a.gif').join(' ');
check('gif: 12 fps, width at most 800, palette', gif.includes('fps=12') && gif.includes('min(800') && gif.includes('palettegen') && gif.includes('paletteuse'), gif);

const raw: Sample[] = [[0.4, 120.04], [16.9, 120.0], [33.2, 120.01], [50, 120], [66.6, 430.26], [83, 430.3], [100, null], [116, null], [133, null], [150, 430.3]];
const pts = dedupePoints(raw);
check('dedupe: rounds t to ms and y to 0.1', pts[0]?.[0] === 0 && pts[0]?.[1] === 120 && pts.some((p) => p[0] === 67 && p[1] === 430.3), JSON.stringify(pts));
check('dedupe: a run keeps its first and last', JSON.stringify(pts.map((p) => p[0])) === '[0,50,67,83,100,133,150]', JSON.stringify(pts));
check('dedupe: nulls stay as gaps', pts.filter((p) => p[1] === null).length === 2);
check('dedupe: short input is untouched', JSON.stringify(dedupePoints([[1, 5], [2, 5]])) === '[[1,5],[2,5]]');

const pw = findPlaywright();
const ffmpeg = findFfmpeg();
const ffprobe = findFfmpeg('ffprobe');
if (pw === null || ffmpeg === null || ffprobe === null) {
  console.log(`skip real run: ${pw === null ? 'Playwright not found (set REPORT_PLAYWRIGHT)' : 'ffmpeg or ffprobe not found'}`);
} else {
  const dir = mkdtempSync(join(tmpdir(), 'record-selftest-'));
  try {
    const page = (top: number, jump: boolean): string => `<!doctype html><body style="margin:0"><div id="box" style="position:absolute;left:100px;top:${top}px;width:200px;height:100px;background:#c00"></div>${jump ? '<script>setTimeout(() => { document.getElementById("box").style.top = "430px"; }, 600);</script>' : ''}`;
    writeFileSync(join(dir, 'before.html'), page(120, true));
    writeFileSync(join(dir, 'after.html'), page(430, false));
    const url = (n: string): string => pathToFileURL(join(dir, n)).href;
    const cli = fileURLToPath(new URL('record.mts', import.meta.url));
    const rec = (out: string, track: string): { status: number | null; stdout: string; stderr: string } => {
      const r = spawnSync(process.execPath, [cli, '--before', url('before.html'), '--after', url('after.html'), '--out', out, '--seconds', '2', '--track', track], { encoding: 'utf8', timeout: 180000 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    };
    const out = join(dir, 'out');
    const r = rec(out, '#box');
    check('real run: exits 0', r.status === 0, r.stderr);
    const clips = ['before.mp4', 'after.mp4'].map((f) => join(out, f));
    check('real run: both clips exist', clips.every((c) => existsSync(c)));
    if (clips.every((c) => existsSync(c))) {
      const probe = clips.map((c) => {
        const p = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', c], { encoding: 'utf8' });
        const j: unknown = JSON.parse(p.stdout);
        const streams = isRec(j) && Array.isArray(j['streams']) ? j['streams'] : [];
        const s: unknown = streams[0];
        const f = isRec(j) ? j['format'] : null;
        return { w: isRec(s) ? Number(s['width']) : 0, h: isRec(s) ? Number(s['height']) : 0, d: isRec(f) ? Number(f['duration']) : 0 };
      });
      check('real run: same pixel size, 1280x800', probe.every((p) => p.w === 1280 && p.h === 800), JSON.stringify(probe));
      check('real run: durations within 0.1 s of 2 s', probe.every((p) => Math.abs(p.d - 2) <= 0.1), JSON.stringify(probe));
    }
    const chartPath = join(out, 'track.chart.json');
    check('real run: chart file exists', existsSync(chartPath));
    if (existsSync(chartPath)) {
      const chart: unknown = JSON.parse(readFileSync(chartPath, 'utf8'));
      const series: unknown[] = isRec(chart) && Array.isArray(chart['series']) ? chart['series'] : [];
      const ys = (name: string): number[] => {
        const s = series.find((x: unknown) => isRec(x) && x['name'] === name);
        const points: unknown = isRec(s) ? s['points'] : [];
        const found: number[] = [];
        if (Array.isArray(points)) {
          const arr: unknown[] = points;
          for (const p of arr) if (Array.isArray(p) && typeof p[1] === 'number') found.push(p[1]);
        }
        return found;
      };
      const near = (a: number[], v: number): boolean => a.some((y) => Math.abs(y - v) < 1);
      const b = ys('Было');
      const a = ys('Стало');
      check('real run: chart shape', isRec(chart) && chart['kind'] === 'line' && chart['title'] === '#box top, px' && chart['x'] === 'мс' && chart['y'] === 'px' && series.length === 2);
      check('real run: before has ~120 and ~430, after only ~430', near(b, 120) && near(b, 430) && a.length > 0 && a.every((y) => Math.abs(y - 430) < 1), `${JSON.stringify(b)} ${JSON.stringify(a)}`);
    }
    const last = r.stdout.trim().split('\n').at(-1) ?? '';
    const j: unknown = (() => {
      try {
        const parsed: unknown = JSON.parse(last);
        return parsed;
      } catch {
        return null;
      }
    })();
    check('real run: last stdout line is the JSON result', isRec(j) && typeof j['before'] === 'string' && typeof j['after'] === 'string' && Array.isArray(j['gif']) && typeof j['chart'] === 'string' && j['seconds'] === 2 && isRec(j['bytes']), last);
    check('real run: the markdown snippet names both clips and no pixel chart (report.mts refuses one)', r.stdout.includes('![Было](before.mp4)') && r.stdout.includes('![Стало](after.mp4)') && !r.stdout.includes('(track.chart.json)'));

    const out2 = join(dir, 'out2');
    const miss = rec(out2, '#nothing-here');
    check('real run: a selector that matches nothing exits 1, says so, still writes the clips', miss.status === 1 && /track is empty/u.test(miss.stderr) && existsSync(join(out2, 'before.mp4')) && existsSync(join(out2, 'after.mp4')), `${String(miss.status)} ${miss.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The tools spawn "git" and "ffmpeg" by bare name inside a project: an exe lying there must not be what runs.
if (process.platform === 'win32') {
  const dir = mkdtempSync(join(tmpdir(), 'record-cwd-'));
  try {
    copyFileSync(join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'whoami.exe'), join(dir, 'planted-tool.exe'));
    const env = { ...process.env };
    delete env['NoDefaultCurrentDirectoryInExePath'];
    for (const module of ['record.mts', 'baseline.mts']) {
      const code = `await import(${JSON.stringify(new URL(module, import.meta.url).href)}); const { spawnSync } = await import('node:child_process'); process.chdir(process.argv[1]); console.log(spawnSync('planted-tool').error?.code ?? 'ran');`;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, dir], { encoding: 'utf8', env });
      check(`${module}: an exe in the current folder is not run for a bare name`, r.stdout.trim() === 'ENOENT', `${r.stdout} ${r.stderr}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed > 0) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('all ok');
