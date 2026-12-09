#!/usr/bin/env node
// Fits clips of one change to one clock before they go on a page (owner, 2026-12-09: «чтобы оно автоматически подгоняло
// гифки по таймингам»): the moment that matters (a click, an answer) lands at the same second in every clip, and every
// clip lasts as long as the longest, its first and last frames held. The page then plays them on one clock (compare.js),
// so a loop never shows one side restarting while the other is mid-action.
// Usage: node clipfit.mts <out-dir> <clip>[@<event seconds>] <clip>[@<event seconds>]... [--gif] [--format mp4|webm]
// Prints one markdown line per clip for an `ask` view. ffmpeg as record.mts finds it (FFMPEG, D:\tools\ffmpeg-*, PATH).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeArgs, findFfmpeg, gifArgs, type Format } from './record.mts';

export interface Clip { readonly path: string; readonly event: number; readonly duration: number }
export interface Fit { readonly path: string; readonly head: number; readonly tail: number; readonly total: number }

/** Holds per clip so every event lands at the latest event's second and every clip ends at one length. */
export function plan(clips: readonly Clip[]): Fit[] {
  const lead = Math.max(0, ...clips.map((c) => c.event));
  const total = Math.max(0, ...clips.map((c) => lead - c.event + c.duration));
  return clips.map((c) => {
    const head = lead - c.event;
    return { path: c.path, head, tail: total - head - c.duration, total };
  });
}

/** `clip.mp4@3.2` → the path and the event second (0 when none is given). */
export function parseClip(arg: string): { path: string; event: number } | string {
  const m = /^(.+?)(?:@(\d+(?:\.\d+)?))?$/u.exec(arg);
  if (m === null || m[1] === undefined) return `not a clip: ${arg}`;
  return { path: m[1], event: m[2] === undefined ? 0 : Number(m[2]) };
}

const fail = (what: string, r: ReturnType<typeof spawnSync>): string => `${what}: ${String(r.stderr ?? r.error ?? '').split('\n').find((l) => l.trim() !== '') ?? 'failed'}`;

function main(argv: string[]): number {
  const gif = argv.includes('--gif');
  const fi = argv.indexOf('--format');
  const format: Format = fi >= 0 && argv[fi + 1] === 'webm' ? 'webm' : 'mp4';
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1] === '--format'));
  const [out, ...args] = pos;
  if (out === undefined || args.length < 2) {
    console.error('usage: node clipfit.mts <out-dir> <clip>[@<event s>] <clip>[@<event s>]... [--gif] [--format mp4|webm]');
    return 2;
  }
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfmpeg('ffprobe');
  if (ffmpeg === null || ffprobe === null) {
    console.error('clipfit: ffmpeg or ffprobe not found (set FFMPEG, or put ffmpeg in D:\\tools\\ffmpeg-*\\bin or on PATH)');
    return 1;
  }
  const clips: Clip[] = [];
  for (const a of args) {
    const p = parseClip(a);
    if (typeof p === 'string') {
      console.error(p);
      return 2;
    }
    const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p.path], { encoding: 'utf8' });
    const duration = Number(r.stdout.trim());
    if (r.status !== 0 || !(duration > 0)) {
      console.error(fail(`clipfit: cannot read ${p.path}`, r));
      return 1;
    }
    if (p.event > duration) {
      console.error(`clipfit: ${p.path} lasts ${duration.toFixed(2)} s, its event at ${p.event} s is past its end`);
      return 2;
    }
    clips.push({ path: p.path, event: p.event, duration });
  }
  mkdirSync(out, { recursive: true });
  for (const f of plan(clips)) {
    const name = basename(f.path, extname(f.path));
    const dest = resolve(join(out, `${name}.fit.${format}`));
    // The head hold first (tpad start), then record.mts's encode, which holds the last frame up to the total.
    const held = resolve(join(out, `${name}.head.${format}`));
    const pre = f.head > 0.001 ? spawnSync(ffmpeg, ['-y', '-v', 'error', '-i', f.path, '-vf', `tpad=start_mode=clone:start_duration=${f.head.toFixed(3)}`, '-an', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', held]) : null;
    if (pre !== null && pre.status !== 0) {
      console.error(fail(`clipfit: head hold of ${f.path}`, pre));
      return 1;
    }
    const enc = spawnSync(ffmpeg, encodeArgs(pre === null ? f.path : held, dest, 0, Number(f.total.toFixed(3)), format));
    if (enc.status !== 0) {
      console.error(fail(`clipfit: encode of ${f.path}`, enc));
      return 1;
    }
    let line = `![${name}](${dest.replace(/\\/gu, '/')})`;
    if (gif) {
      const g = resolve(join(out, `${name}.fit.gif`));
      const gr = spawnSync(ffmpeg, gifArgs(dest, g));
      if (gr.status !== 0) {
        console.error(fail(`clipfit: gif of ${f.path}`, gr));
        return 1;
      }
      line += ` (gif: ${g.replace(/\\/gu, '/')})`;
    }
    console.log(`${line}  held ${f.head.toFixed(2)} s before, ${f.tail.toFixed(2)} s after, ${f.total.toFixed(2)} s in all`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
