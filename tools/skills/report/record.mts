#!/usr/bin/env node
// Records the same flow on a "before" and an "after" app URL and writes matched clips plus chart data for a report page.
// Usage: node record.mts --before <url> --after <url> --out <dir> [--viewport 1280x800] [--seconds 4] [--setup <path-or-url>]
//   [--setup-until '<js expression>']
//   [--wait-ms 0] [--track '<css selector>'] [--axis top|left] [--label-before Было] [--label-after Стало] [--gif] [--format mp4|webm]
// --setup (a path against that side's URL, e.g. /?devLogin, or a full URL) is visited first and its video is dropped; the
// recorded page is a second page of the same context, so cookies and IndexedDB (Firebase sign-in) carry over. --wait-ms is
// an extra wait after the setup page is idle. Playwright is found like report/check.mts does (REPORT_PLAYWRIGHT, cwd, one
// folder down, <config>/makarasty/walk-deps); ffmpeg from FFMPEG, D:\tools\ffmpeg-*, then PATH.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { launchOptions } from '../lib/helium.mts';
import type { LaunchOptions } from '../lib/helium.mts';

// Windows looks for a bare name ("ffmpeg") in the current folder before PATH, and that folder is a project we did not write.
process.env['NoDefaultCurrentDirectoryInExePath'] = '1';

export type Format = 'mp4' | 'webm';
export type Sample = [number, number | null];

export interface Opts {
  before: string;
  after: string;
  out: string;
  viewport: [number, number];
  seconds: number;
  setup: string | null;
  /** A page expression that is truthy once the setup is done (a sign-in that lands seconds later); polled, the setup visited again once. */
  setupUntil: string | null;
  waitMs: number;
  track: string | null;
  /** Which edge of the tracked element the chart follows: a jump down the page moves top, a jump sideways left. */
  axis: 'top' | 'left';
  labelBefore: string;
  labelAfter: string;
  gif: boolean;
  format: Format;
}

/** The options, or one line saying what is wrong. */
export function parseOpts(argv: string[]): Opts | string {
  let v;
  try {
    v = parseArgs({
      args: argv,
      options: {
        before: { type: 'string' }, after: { type: 'string' }, out: { type: 'string' }, viewport: { type: 'string' },
        seconds: { type: 'string' }, setup: { type: 'string' }, 'setup-until': { type: 'string' }, 'wait-ms': { type: 'string' }, track: { type: 'string' }, axis: { type: 'string' },
        'label-before': { type: 'string' }, 'label-after': { type: 'string' }, gif: { type: 'boolean' }, format: { type: 'string' },
      },
      allowPositionals: false,
    }).values;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  if (v.before === undefined || v.after === undefined || v.out === undefined) return 'need --before <url> --after <url> --out <dir>';
  const m = /^(\d+)x(\d+)$/u.exec(v.viewport ?? '1280x800');
  if (m === null || Number(m[1]) < 16 || Number(m[2]) < 16) return `--viewport must look like 1280x800, got ${v.viewport ?? ''}`;
  const seconds = Number(v.seconds ?? '4');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60) return `--seconds must be a number from 0 to 60, got ${v.seconds ?? ''}`;
  const waitMs = Number(v['wait-ms'] ?? '0');
  if (!Number.isFinite(waitMs) || waitMs < 0) return `--wait-ms must be 0 or more, got ${v['wait-ms'] ?? ''}`;
  const axis = v.axis ?? 'top';
  if (axis !== 'top' && axis !== 'left') return `--axis must be top or left, got ${axis}`;
  const format = v.format ?? 'mp4';
  if (format !== 'mp4' && format !== 'webm') return `--format must be mp4 or webm, got ${format}`;
  return {
    before: v.before, after: v.after, out: v.out, viewport: [Number(m[1]), Number(m[2])], seconds,
    setup: v.setup ?? null, setupUntil: v['setup-until'] ?? null, waitMs, track: v.track ?? null, axis, labelBefore: v['label-before'] ?? 'Было', labelAfter: v['label-after'] ?? 'Стало',
    gif: v.gif === true, format,
  };
}

/** Rounds a track to whole ms and 0.1 px; of each run of equal values only the first and last stay, so steps stay sharp. */
export function dedupePoints(samples: Sample[]): Sample[] {
  const pts: Sample[] = samples.map(([t, y]) => [Math.round(t), y === null ? null : Math.round(y * 10) / 10]);
  const out: Sample[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p === undefined) continue;
    const prev = pts[i - 1];
    const next = pts[i + 1];
    if (prev !== undefined && next !== undefined && prev[1] === p[1] && next[1] === p[1]) continue;
    out.push(p);
  }
  return out;
}

/** Playwright records at a constant 25 fps. */
const FPS = 25;

// tpad clones the last frame when a source is short; fps=25 makes both clips the same constant rate; even sides for yuv420p.
const filter = (seconds: number): string => `tpad=stop_mode=clone:stop_duration=${seconds},scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=${FPS}`;

/** ffmpeg arguments that cut `seconds` out of a recording from `start` seconds on and encode it. */
export function encodeArgs(src: string, dest: string, start: number, seconds: number, format: Format): string[] {
  const head = ['-y', '-v', 'error', '-i', src, '-ss', start.toFixed(3), '-t', String(seconds), '-vf', filter(seconds), '-an', '-pix_fmt', 'yuv420p'];
  return format === 'mp4'
    ? [...head, '-c:v', 'libx264', '-crf', '28', '-preset', 'veryfast', '-g', '12', '-movflags', '+faststart', dest]
    : [...head, '-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1', '-g', '12', dest];
}

/** ffmpeg arguments for a 12 fps GIF at most 800 px wide. */
export function gifArgs(src: string, dest: string): string[] {
  return ['-y', '-v', 'error', '-i', src, '-vf', 'fps=12,scale=min(800\\,iw):-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', dest];
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

interface Video { saveAs(path: string): Promise<void> }
interface Pg {
  goto(url: string, o: { waitUntil: 'load'; timeout: number }): Promise<unknown>;
  waitForLoadState(state: 'networkidle', o: { timeout: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate(expression: string): Promise<unknown>;
  addInitScript(script: string): Promise<void>;
  close(): Promise<void>;
  video(): Video | null;
}
interface Ctx { newPage(): Promise<Pg>; close(): Promise<void> }
interface ContextOptions { viewport: { width: number; height: number }; deviceScaleFactor: number; recordVideo: { dir: string; size: { width: number; height: number } } }
interface Br { newContext(options: ContextOptions): Promise<Ctx>; close(): Promise<void> }
interface Pw { chromium: { executablePath(): string; launch(options: LaunchOptions): Promise<Br> } }
const isPw = (m: unknown): m is Pw => isRec(m) && isRec(m['chromium']) && typeof m['chromium']['launch'] === 'function' && typeof m['chromium']['executablePath'] === 'function';

export function findPlaywright(): Pw | null {
  const project = process.cwd();
  const roots = [project];
  try {
    for (const d of readdirSync(project, { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && existsSync(join(project, d.name, 'package.json'))) roots.push(join(project, d.name));
  } catch {
    // an unreadable folder: the other places still count
  }
  const extra = process.env['REPORT_PLAYWRIGHT'];
  if (extra !== undefined && extra !== '') roots.unshift(extra);
  const cfg = process.env['CLAUDE_CONFIG_DIR'];
  roots.push(join(cfg === undefined || cfg === '' ? join(homedir(), '.claude') : cfg, 'makarasty', 'walk-deps'));
  for (const root of roots) {
    for (const n of ['playwright', 'playwright-core']) {
      try {
        const found: unknown = createRequire(join(root, 'package.json'))(n);
        if (isPw(found)) return found;
      } catch {
        // not installed here
      }
    }
  }
  return null;
}

/** '' means Playwright's own Chromium. */
function chromiumPath(pw: Pw): string {
  const given = process.env['REPORT_CHROMIUM'];
  if (given !== undefined && given !== '') return given;
  // The one browser every agent on the owner's machine uses (owner, 2026-12-14), so no Playwright download is needed.
  const agents = process.env['AGENT_BROWSER_EXECUTABLE_PATH'];
  if (agents !== undefined && agents !== '' && existsSync(agents)) return agents;
  if (existsSync(pw.chromium.executablePath())) return '';
  const cache = process.platform === 'win32' ? join(process.env['LOCALAPPDATA'] ?? '', 'ms-playwright') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return '';
  const exes = process.platform === 'win32' ? ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'] : process.platform === 'darwin' ? ['chrome-mac/Chromium.app/Contents/MacOS/Chromium'] : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/u.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const d of dirs) for (const e of exes) if (existsSync(join(cache, d, e))) return join(cache, d, e);
  return '';
}

/** Path of ffmpeg (or ffprobe with name 'ffprobe'): env FFMPEG, the newest D:\tools\ffmpeg-*, then PATH. */
export function findFfmpeg(name: 'ffmpeg' | 'ffprobe' = 'ffmpeg'): string | null {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const given = process.env['FFMPEG'];
  if (given !== undefined && given !== '') {
    const sibling = join(dirname(given), name + ext);
    if (name === 'ffmpeg') return existsSync(given) ? given : null;
    return existsSync(sibling) ? sibling : null;
  }
  try {
    const dirs = readdirSync('D:/tools').filter((d) => d.startsWith('ffmpeg-')).sort().reverse();
    for (const d of dirs) {
      const p = join('D:/tools', d, 'bin', name + ext);
      if (existsSync(p)) return p;
    }
  } catch {
    // no D:\tools here
  }
  return spawnSync(name, ['-version'], { stdio: 'ignore' }).status === 0 ? name : null;
}

const trackScript = (selector: string, ms: number, axis: 'top' | 'left'): string => `(() => {
  const out = [];
  window.__recTrack = out;
  const tick = () => {
    const t = performance.now();
    if (t > ${ms}) return;
    const el = document.querySelector(${JSON.stringify(selector)});
    out.push([t, el ? el.getBoundingClientRect().${axis} : null]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;

function toSamples(v: unknown): Sample[] {
  const out: Sample[] = [];
  if (!Array.isArray(v)) return out;
  const arr: unknown[] = v;
  for (const e of arr) {
    if (!Array.isArray(e)) continue;
    const pair: unknown[] = e;
    const t = pair[0];
    const y = pair[1];
    if (typeof t === 'number' && (y === null || typeof y === 'number')) out.push([t, y]);
  }
  return out;
}

/**
 * Seconds into the recording at which the magenta sync flash ends. Playwright's webm counts from its first frame, which
 * comes a fraction of a second after the page exists and after the navigation could start, so the end of a flash on the
 * blank page (set at a known wall time) is the anchor.
 */
function flashEnd(ffmpeg: string, webm: string): number | null {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', webm, '-vf', 'scale=2:2,format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0) return null;
  const bytes = r.stdout;
  let seen = false;
  for (let i = 0; i + 12 <= bytes.length; i += 12) {
    const magenta = (bytes[i] ?? 0) > 200 && (bytes[i + 1] ?? 255) < 60 && (bytes[i + 2] ?? 0) > 200;
    if (magenta) seen = true;
    else if (seen) return i / 12 / FPS;
  }
  return null;
}

const firstLine = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n').find((l) => l.trim() !== '') ?? 'unknown error';

/** Polls a page expression until it is truthy (30 s), visiting the setup page once more if it is not. */
async function setupDone(page: Pg, expr: string, url: string): Promise<boolean> {
  const done = async (): Promise<boolean> => Boolean(await page.evaluate(`(() => { try { return !!(${expr}); } catch { return false; } })()`).catch(() => false));
  for (let round = 0; round < 2; round++) {
    if (round > 0) await page.goto(url, { waitUntil: 'load', timeout: 30000 }).catch(() => undefined);
    for (let i = 0; i < 20; i++) {
      if (await done()) return true;
      await page.waitForTimeout(1500);
    }
  }
  return false;
}

interface Side {
  /** the raw recording and where in it the navigation starts, in seconds */
  webm: string;
  start: number;
  samples: Sample[];
}

/** Records one side: sign in on page 1 if asked, then page 2 of the same context navigates to the url while the video runs. */
async function recordSide(pw: Pw, exe: string, ffmpeg: string, name: string, url: string, o: Opts, dir: string): Promise<Side> {
  const [width, height] = o.viewport;
  const browser = await pw.chromium.launch(await launchOptions(exe, true));
  try {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, recordVideo: { dir: join(dir, name), size: { width, height } } });
    if (o.setup !== null) {
      const first = await ctx.newPage();
      const setupUrl = new URL(o.setup, url).href;
      try {
        await first.goto(setupUrl, { waitUntil: 'load', timeout: 30000 });
      } catch (e) {
        throw new Error(`${name}: setup ${setupUrl} failed: ${firstLine(e)}`, { cause: e });
      }
      await first.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      if (o.setupUntil !== null && !(await setupDone(first, o.setupUntil, setupUrl))) throw new Error(`${name}: --setup-until stayed false after visiting ${setupUrl} twice (60 s)`);
      if (o.waitMs > 0) await first.waitForTimeout(o.waitMs);
      await first.close();
    }
    const page = await ctx.newPage();
    await page.evaluate('document.documentElement.style.background = "#f0f"');
    await page.waitForTimeout(500);
    const flash = await page.evaluate('(() => { document.documentElement.style.background = "#fff"; return performance.timeOrigin + performance.now(); })()');
    await page.waitForTimeout(250);
    if (o.track !== null) await page.addInitScript(trackScript(o.track, o.seconds * 1000, o.axis));
    const navStart = Date.now();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    } catch (e) {
      throw new Error(`${name}: ${url} failed to load: ${firstLine(e)}`, { cause: e });
    }
    const left = o.seconds * 1000 + 300 - (Date.now() - navStart);
    if (left > 0) await page.waitForTimeout(left);
    const got = await page.evaluate('({ origin: performance.timeOrigin, samples: window.__recTrack || [] })');
    const origin = isRec(got) && typeof got['origin'] === 'number' && Number.isFinite(got['origin']) ? got['origin'] : navStart;
    const samples = isRec(got) ? toSamples(got['samples']) : [];
    const video = page.video();
    await page.close();
    if (video === null) throw new Error(`${name}: no video was recorded`);
    const webm = join(dir, `${name}.webm`);
    await video.saveAs(webm);
    await ctx.close();
    const at = flashEnd(ffmpeg, webm);
    if (at === null || typeof flash !== 'number') console.error(`record: ${name}: the sync flash was not found in the recording; its clip may start a little off`);
    return { webm, start: at === null || typeof flash !== 'number' ? 0 : Math.max(0, at + (origin - flash) / 1000), samples };
  } finally {
    await browser.close();
  }
}

function run(exe: string, args: string[], what: string): void {
  const r = spawnSync(exe, args, { encoding: 'utf8' });
  if (r.error !== undefined || r.status !== 0) throw new Error(`ffmpeg failed on ${what}: ${firstLine(r.error ?? r.stderr)}`);
}

const mb = (n: number): string => (n / 1048576).toFixed(1);

async function main(argv: string[]): Promise<number> {
  const o = parseOpts(argv);
  if (typeof o === 'string') {
    console.error(`record: ${o}`);
    return 1;
  }
  const pw = findPlaywright();
  if (pw === null) {
    console.error('record: Playwright not found (set REPORT_PLAYWRIGHT to a folder whose node_modules has playwright)');
    return 1;
  }
  const ffmpeg = findFfmpeg();
  if (ffmpeg === null) {
    console.error('record: ffmpeg not found (set FFMPEG, or put ffmpeg in D:\\tools\\ffmpeg-*\\bin or on PATH)');
    return 1;
  }
  const out = resolve(o.out);
  mkdirSync(out, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'proof-record-'));
  let code = 0;
  try {
    const exe = chromiumPath(pw);
    const sides: Record<'before' | 'after', Side> = {
      before: await recordSide(pw, exe, ffmpeg, 'before', o.before, o, tmp),
      after: await recordSide(pw, exe, ffmpeg, 'after', o.after, o, tmp),
    };
    const clips: Record<'before' | 'after', string> = { before: join(out, `before.${o.format}`), after: join(out, `after.${o.format}`) };
    for (const k of ['before', 'after'] as const) run(ffmpeg, encodeArgs(sides[k].webm, clips[k], sides[k].start, o.seconds, o.format), `${k} clip`);
    const gifs: string[] = [];
    if (o.gif) {
      for (const k of ['before', 'after'] as const) {
        const g = join(out, `${k}.gif`);
        run(ffmpeg, gifArgs(clips[k], g), `${k} gif`);
        gifs.push(g);
      }
    }
    let chart: string | null = null;
    if (o.track !== null) {
      const hit = (s: Side): boolean => s.samples.some((p) => p[1] !== null);
      if (!hit(sides.before) && !hit(sides.after)) {
        console.error(`record: track is empty: '${o.track}' matched nothing on either page (${sides.before.samples.length} and ${sides.after.samples.length} samples); the clips are written`);
        code = 1;
      } else {
        const data = {
          kind: 'line', title: `${o.track} ${o.axis}, px`, x: 'мс', y: 'px', invert: o.axis === 'top',
          series: [{ name: o.labelBefore, points: dedupePoints(sides.before.samples) }, { name: o.labelAfter, points: dedupePoints(sides.after.samples) }],
        };
        chart = join(out, 'track.chart.json');
        writeFileSync(chart, JSON.stringify(data));
        const lost = (['before', 'after'] as const).filter((k) => !hit(sides[k]));
        if (lost.length > 0) console.error(`record: '${o.track}' was not found on the ${lost.join(' and ')} page: its line is empty`);
      }
    }
    const files = [clips.before, clips.after, ...gifs];
    const bytes: Record<string, number> = {};
    for (const f of files) {
      bytes[basename(f)] = statSync(f).size;
      if (f.endsWith(`.${o.format}`) && statSync(f).size > 3 * 1048576) console.error(`record: ${basename(f)} is ${mb(statSync(f).size)} MB; the report page embeds clips as base64 and must stay under 15 MB`);
    }
    // The report skill's shape of done work: the question's shot is the before, «Оставить так» carries the after. The track
    // is no shot of the page: report.mts refuses a chart in screen pixels (owner, 2026-12-09: a move is shown as its clip);
    // its numbers go in the proof.
    const md = [
      '? <заголовок вопроса>',
      `![${o.labelBefore}](before.${o.format})`,
      '* Оставить так | ... | высокая: ...',
      `  ![${o.labelAfter}](after.${o.format})`,
      '- Вернуть как было | ... | высокая: ...',
    ];
    console.log(md.join('\n'));
    console.log(JSON.stringify({ before: clips.before, after: clips.after, gif: gifs, chart, seconds: o.seconds, size: o.viewport, bytes }));
  } catch (e) {
    console.error(`record: ${firstLine(e)}`);
    code = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return code;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
