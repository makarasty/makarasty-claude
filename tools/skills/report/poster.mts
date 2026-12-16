// The frame a pair of clips opens on: where before and after differ most. On the last frame the two are often the same
// (2026-12-16: the five loading changes of that day's page opened on two equal pictures), and the first one is often blank.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findFfmpeg } from './record.mts';
import { jsonIn, metaTag, partsOf } from './shell.mts';

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const SIDE = 96;
const FPS = 10;

const diff = (a: Buffer, i: number, b: Buffer, j: number, size: number): number => {
  let sum = 0;
  for (let k = 0; k < size; k++) sum += Math.abs((a[i * size + k] ?? 0) - (b[j * size + k] ?? 0));
  return sum;
};

/**
 * The second where two clips differ most, 0 when they never do or cannot be read. Frames are small grey squares. A frame is
 * held against its neighbours in the other clip too: one side loading a few frames later is not the change.
 */
export function mostDifferent(a: Buffer, b: Buffer, size = SIDE * SIDE): number {
  const n = Math.floor(Math.min(a.length, b.length) / size);
  const near = (x: Buffer, i: number, y: Buffer): number => {
    let least = Infinity;
    for (let j = Math.max(0, i - FPS / 2); j <= Math.min(n - 1, i + FPS / 2); j++) least = Math.min(least, diff(x, i, y, j, size));
    return least;
  };
  let best = 0;
  let at = 0;
  // The first tenth is the page coming up: one side still blank says nothing about the change.
  for (let i = Math.ceil(n / 10); i < n; i++) {
    const score = near(a, i, b) + near(b, i, a);
    if (score > best) {
      best = score;
      at = i;
    }
  }
  // Under half a grey level a pixel is the encoder's noise.
  return best < size / 2 ? 0 : (at + 0.5) / FPS;
}

function frames(ffmpeg: string, uri: string, dir: string): Buffer {
  const file = join(dir, 'clip');
  writeFileSync(file, Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64'));
  return spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 256 * 1024 * 1024, timeout: 30000 }).stdout;
}

/** A finished page with its opening frames written into its meta; the page as it was when it has no clips or no ffmpeg is found. */
export function withPosters(page: string): string {
  const p = partsOf(page);
  const ffmpeg = findFfmpeg();
  if (p === null || ffmpeg === null) return page;
  const meta: unknown = JSON.parse(p.meta);
  if (!isRec(meta)) return page;
  const media = isRec(meta['media']) ? meta['media'] : {};
  const uri = (f: string | undefined): string => { const v = media[f ?? '']; return typeof v === 'string' && v.startsWith('data:video/') ? v : ''; };
  const pairs = p.asks.join('\n').split(/^[?~]/mu).flatMap((q) => {
    const clips = [...q.matchAll(/!\[[^\]]*\]\(([^)#]+\.(?:mp4|webm))/giu)].map((m) => m[1] ?? '').filter((f) => uri(f) !== '');
    return clips.length === 2 ? [clips] : [];
  });
  if (pairs.length === 0) return page;
  const dir = mkdtempSync(join(tmpdir(), 'poster-'));
  const poster: Record<string, unknown> = isRec(meta['poster']) ? { ...meta['poster'] } : {};
  try {
    for (const pair of pairs) {
      const [a, b] = pair.map((f) => frames(ffmpeg, uri(f), dir));
      const t = a === undefined || b === undefined ? 0 : mostDifferent(a, b);
      if (t > 0) for (const f of pair) poster[f] = t;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return page.replace(metaTag(p.meta), () => metaTag(jsonIn({ ...meta, poster })));
}
