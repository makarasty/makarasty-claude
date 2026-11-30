// Aligns the script words to whisper word timestamps, writes data.js (timing + caption chunks),
// subtitles.<lang>.srt, and stamps the duration into index.html. Run in the work folder.
// Usage: node build.mts <take.words.json> <lang>  (env PROJ = the composition folder, NARR = the narration file)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

interface Seg {
  text: string;
  beats?: Record<string, string>;
}
interface Heard {
  w: string;
  s: number;
  e: number;
}
/** A script word; `s` and `e` are set by the alignment, or interpolated for a word the voice did not give. */
interface Tok {
  si: number;
  raw: string;
  n: string;
  brk: boolean;
  s: number | undefined;
  e: number | undefined;
}
interface TimedTok {
  si: number;
  raw: string;
  n: string;
  brk: boolean;
  s: number;
  e: number;
}
interface ChunkWord {
  t: string;
  raw: string;
  s: number;
  e: number;
}
interface Chunk {
  si: number;
  words: ChunkWord[];
  start: number;
  end: number;
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isSeg = (v: unknown): v is Seg => isPlain(v) && typeof v['text'] === 'string' && (v['beats'] === undefined || (isPlain(v['beats']) && Object.values(v['beats']).every((b) => typeof b === 'string')));
const isHeard = (v: unknown): v is Heard => isPlain(v) && typeof v['w'] === 'string' && typeof v['s'] === 'number' && typeof v['e'] === 'number';
/** A JSON file as a list of `ok` entries; anything else stops the run with the file named. */
function readList<T>(file: string, ok: (v: unknown) => v is T, what: string): T[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  if (!Array.isArray(parsed) || !parsed.every(ok)) throw new Error(`${file} is not a list of ${what}`);
  return parsed;
}
const envOr = (name: string, dflt: string): string => {
  const v = process.env[name];
  return v === undefined || v === '' ? dflt : v;
};

const proj = path.resolve(envOr('PROJ', 'hf'));
const out = process.cwd();
const norm = (w: string): string => w.toLowerCase().replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]/gu, '');

const lang = process.argv[3] === undefined || process.argv[3] === '' ? 'ru' : process.argv[3];
const segs = readList(path.resolve(envOr('NARR', `narration.${lang}.json`)), isSeg, '{text, beats} segments');
const heardFile = process.argv[2];
assert.ok(heardFile !== undefined, 'usage: node build.mts <take.words.json> <lang>');
const heard = readList(path.resolve(heardFile), isHeard, '{w, s, e} words').filter((w) => norm(w.w) !== '');

// script tokens; a pure-punctuation token ("—") only marks a break on the previous word
const toks: Tok[] = [];
segs.forEach((s, si) => {
  s.text.split(/\s+/u).forEach((raw) => {
    if (!norm(raw)) {
      const prev = toks.at(-1);
      if (prev !== undefined) prev.brk = true;
      return;
    }
    toks.push({ si, raw, n: norm(raw), brk: /[,.:;?!]$/u.test(raw), s: undefined, e: undefined });
  });
});
const tokAt = (i: number): Tok => {
  const t = toks[i];
  if (t === undefined) throw new RangeError(`no script word at ${i}`);
  return t;
};
const heardAt = (j: number): Heard => {
  const h = heard[j];
  if (h === undefined) throw new RangeError(`no heard word at ${j}`);
  return h;
};

// global alignment (edit distance over tokens), fuzzy match on a shared 4-letter stem
const same = (a: string, b: string): boolean => a === b || (a.length > 3 && b.length > 3 && a.slice(0, 4) === b.slice(0, 4));
const A = toks.length;
const B = heard.length;
const dp = new Int32Array((A + 1) * (B + 1));
const cell = (i: number, j: number): number => dp[i * (B + 1) + j] ?? 0;
const put = (i: number, j: number, v: number): void => {
  dp[i * (B + 1) + j] = v;
};
for (let i = 0; i <= A; i++) put(i, 0, i);
for (let j = 0; j <= B; j++) put(0, j, j);
for (let i = 1; i <= A; i++)
  for (let j = 1; j <= B; j++) put(i, j, Math.min(cell(i - 1, j) + 1, cell(i, j - 1) + 1, (cell(i - 1, j - 1) + (same(tokAt(i - 1).n, norm(heardAt(j - 1).w)) ? 0 : 1.5)) | 0));
for (let i = A, j = B; i > 0 && j > 0; ) {
  const m = same(tokAt(i - 1).n, norm(heardAt(j - 1).w));
  if (m && cell(i, j) === cell(i - 1, j - 1)) {
    const t = tokAt(i - 1);
    t.s = heardAt(j - 1).s;
    t.e = heardAt(j - 1).e;
    i--;
    j--;
  } else if (cell(i, j) === cell(i - 1, j) + 1) i--;
  else if (cell(i, j) === cell(i, j - 1) + 1) j--;
  else {
    i--;
    j--;
  }
}
// unmatched words (numbers read as digits, misheard words) are interpolated between matched neighbours
const matched = toks.filter((t) => t.s !== undefined).length;
for (let i = 0; i < A; i++) {
  const here = tokAt(i);
  if (here.s !== undefined) continue;
  let a = i - 1;
  while (a >= 0 && tokAt(a).s === undefined) a--;
  let b = i + 1;
  while (b < A && tokAt(b).s === undefined) b++;
  const t0 = a >= 0 ? (tokAt(a).e ?? Number.NaN) : 0;
  const t1 = b < A ? (tokAt(b).s ?? Number.NaN) : t0 + 0.4 * (b - a);
  const k = (i - a) / (b - a);
  const len = (t1 - t0) / (b - a - 1 || 1);
  const start = Number((t0 + (t1 - t0) * k - len / 2).toFixed(3));
  here.s = start;
  here.e = Number((start + len).toFixed(3));
}
const timed: TimedTok[] = toks.map((t) => {
  assert.ok(t.s !== undefined && t.e !== undefined, `the word "${t.raw}" got no time`);
  return { si: t.si, raw: t.raw, n: t.n, brk: t.brk, s: t.s, e: t.e };
});
const timedAt = (i: number): TimedTok => {
  const t = timed[i];
  if (t === undefined) throw new RangeError(`no script word at ${i}`);
  return t;
};
for (let i = 1; i < A; i++) assert.ok(timedAt(i).s >= timedAt(i - 1).s - 0.01, `time goes back at ${timedAt(i).raw}`);

const show = (raw: string): string => raw.replace(/[,.:;]+$/u, '').replace(/^[«"]|[»"]$/gu, '');
// beats: named key words per segment ("num": "восемьдесят") -> spoken time, so one composition serves every language
const segments = segs.map((seg, si) => {
  const w = timed.filter((t) => t.si === si);
  const beats = Object.fromEntries(
    Object.entries(seg.beats ?? {}).map(([name, stem]) => {
      const hit = w.find((t) => t.n.startsWith(norm(stem)));
      assert.ok(hit, `beat "${name}" (${stem}) not found in segment ${si + 1}`);
      return [name, hit.s];
    }),
  );
  const first = w[0];
  const last = w.at(-1);
  if (first === undefined || last === undefined) throw new TypeError(`segment ${si + 1} has no words`);
  return { start: first.s, end: last.e, beats, words: w.map((t) => ({ t: show(t.raw), s: t.s })) };
});

// caption groups for a calm voice: up to 4 words / 17 letters, break at punctuation and at audible pauses
const MAX_WORDS = 4;
// 17 letters = one line at 62px in the 552px caption box.
const MAX_CHARS = 17;
const PAUSE = 0.35;
const chunks: Chunk[] = [];
segs.forEach((_, si) => {
  let cur: ChunkWord[] = [];
  const flush = (): void => {
    if (cur.length > 0) chunks.push({ si, words: cur, start: 0, end: 0 });
    cur = [];
  };
  timed
    .filter((t) => t.si === si)
    .forEach((t) => {
      const len = cur.reduce((n, w) => n + w.t.length + 1, 0) + show(t.raw).length;
      const prev = cur.at(-1);
      if (prev !== undefined && (cur.length >= MAX_WORDS || len > MAX_CHARS || t.s - prev.e > PAUSE)) flush();
      cur.push({ t: show(t.raw), raw: t.raw, s: t.s, e: t.e });
      if (t.brk) flush();
    });
  flush();
});
// a one-word tail after a split reads as a flicker: fold it back when it fits
for (let i = chunks.length - 1; i > 0; i--) {
  const c = chunks[i];
  const p = chunks[i - 1];
  if (c === undefined || p === undefined) continue;
  const txt = [...p.words, ...c.words].map((w) => w.t).join(' ');
  // Never glue the start of a sentence to the end of the last one.
  const sentenceEnd = /[.?!:…]$/u.test(p.words.at(-1)?.raw ?? '');
  if (c.words.length === 1 && p.si === c.si && !sentenceEnd && txt.length <= MAX_CHARS + 2) {
    p.words.push(...c.words);
    chunks.splice(i, 1);
  }
}
chunks.forEach((c, i) => {
  const n = chunks[i + 1];
  const firstWord = c.words[0];
  const last = c.words.at(-1)?.e ?? Number.NaN;
  c.start = Math.max(0, (firstWord?.s ?? Number.NaN) - 0.08);
  c.end = n ? Math.min((n.words[0]?.s ?? Number.NaN) - 0.1, last + 0.6) : last + 0.5;
});
for (let i = 1; i < chunks.length; i++) assert.ok((chunks[i]?.start ?? Number.NaN) >= (chunks[i - 1]?.end ?? Number.NaN), `caption groups overlap at ${chunks[i]?.start}`);

const lastTok = timedAt(A - 1);
const endCard = Number((lastTok.e + 0.7).toFixed(2));
const dur = Number((endCard + 3.4).toFixed(2));
fs.writeFileSync(path.join(out, 'segments.json'), JSON.stringify(segments.map(({ start, end }) => ({ start, end }))));
fs.writeFileSync(path.join(out, 'timeline.json'), JSON.stringify({ starts: segments.map((s) => s.start), endCard, dur }));
fs.writeFileSync(path.join(proj, 'data.js'), `window.DATA = ${JSON.stringify({ lang, dur, endCard, segments, chunks })};\n`);

const ts = (x: number): string => {
  const ms = Math.round(x * 1000);
  const h = Math.floor(ms / 3.6e6);
  const m = Math.floor(ms / 6e4) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};
fs.writeFileSync(path.join(out, `subtitles.${lang}.srt`), chunks.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.words.map((w) => w.t).join(' ')}\n`).join('\n'));

const html = path.join(proj, 'index.html');
fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/data-duration="[^"]*"/gu, `data-duration="${dur}"`));
console.log(`words ${A}, matched ${matched} (${Math.round((100 * matched) / A)}%), chunks ${chunks.length}, voice ends ${lastTok.e}s, video ${dur}s`);
