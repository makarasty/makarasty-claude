#!/usr/bin/env node
// Turns an explanation written in Markdown into one self-contained, readable HTML page (an article, not a dashboard).
// Usage: node report.mts <explain.md> <out.html>
// Supported: # to ####, paragraphs, - * and 1. lists (nested by indent), > note boxes, ``` or ~~~ code (copy button),
// ```flow, ```bars and ```svg pictures, ```html live content (sandboxed), ![caption](image.png or .mp4/.webm) on its own line
// (embedded), | tables |, **bold**, *italic*,
// `code`, [text](url), ---. An ERROR writes no file. Whether the page explains anything is judged by the blind reader
// in SKILL.md, not here. After changing a check: node selftest.mts
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, realpathSync } from 'node:fs';
import { dirname, resolve, extname, basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeRaw, type Raw8 } from './crop.mts';
import { ASK, mergeDay, onDesktop, projectOf } from './day.mts';
import { jsonIn, pageHtml } from './shell.mts';
import { hasOxi, startVoice } from './voice.mts';
import type { Voice } from './voice.mts';
import { STATUS_MARKS } from '../../hooks/status-marks.mts';

export interface BuildOptions {
  readonly chat?: string | undefined;
  readonly account?: string | undefined;
  readonly accountOf?: ((title: string) => string) | undefined;
  readonly titles?: readonly string[] | undefined;
  /** How the page reaches the voice helper (voice.mts); without it the comment fields get no microphone. */
  readonly voice?: Voice | null | undefined;
}

export interface BuildResult {
  readonly html: string;
  readonly errors: string[];
  readonly notes: string[];
  readonly words: number;
  readonly title: string;
  readonly questions: number;
  readonly chats: string[];
  readonly kind: 'text' | 'report' | 'decide';
}

/** A picture, clip or scene named in an ask block: its caption, the file as written, and what follows its "#". */
interface Ref {
  readonly cap: string;
  readonly file: string;
  readonly frag: string;
}

interface AskOpt {
  readonly rec: boolean;
  readonly label: string;
  readonly what: string;
  readonly sure: boolean;
  readonly level: string;
  readonly why: string;
  /** The "= name: value" lines under the option. */
  readonly facts: string[];
  /** Facts and own screens: what the card shows of this option without a click. */
  shown: number;
  /** "> " detail lines: folded under Details. */
  folded: number;
}

/** One "? " question of an ask block, as far as the build checks it (page.ts reads the same text in the browser). */
interface AskQuestion {
  readonly n: number;
  readonly type: 'one' | 'multi' | 'rank';
  readonly text: string;
  readonly ctx: string[];
  readonly said: string[];
  readonly opts: AskOpt[];
  readonly refs: Ref[];
}

interface AskBlock {
  readonly to: string;
  acct: string;
  readonly lines: string[];
}

interface Step {
  readonly t: string;
  readonly st?: string | undefined;
  readonly note?: string | undefined;
}

interface BarRow {
  readonly hot: boolean;
  readonly label: string;
  readonly v: number;
  readonly shown: string;
}

// The page's own words are English whatever language the text is in (owner, 2026-12-10); the chats' text keeps its own.
const UI = { copy: 'Copy', un: 'not proven', proofTitle: 'How it was checked', proven: 'Proven', notProven: 'Not proven' };

const at = (a: readonly string[], i: number): string => a[i] ?? '';
const grp = (m: RegExpExecArray, i: number): string => m[i] ?? '';
const words = (s: string): number => s.split(/\s+/u).filter((w) => /\p{L}/u.test(w)).length;

// A decoder that throws on a stray "%" leaves the text as written.
const tryDecode = (decode: (s: string) => string, s: string): string => {
  try {
    return decode(s);
  } catch {
    return s;
  }
};

// The placeholder of a code span: a NUL the text cannot hold.
const NUL = String.fromCharCode(0);
const PLACEHOLDER = new RegExp(`${NUL}(\\d+)${NUL}`, 'gu');

// A path may hold spaces and one level of parentheses ("a (1).png"); a trailing "title" is dropped.
const IMG = /!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+?)(?:\s+"[^"]*")?\)/gu;
// "level" or "level: why": the third part of an option says how sure the chat is.
const SURE = /^(высокая|средняя|низкая|вкус|high|medium|low|taste)(?!\p{L})\s*(?::\s*(.*))?$/iu;
const TASTE = /^(?:вкус|taste)$/iu;
const tokens = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t !== '');
const setOf = (s: string): ReadonlySet<string> => new Set(s.split(' '));
/* Words that name no source. Owner, 2026-12-21, of a page where only the recommendation was rated: «мне не нравится что
   оценка дана не всему, это выглядит как лёгкий способ откосить от работы, нужно максимально убрать все такие лёгкие
   способы». Every check below that cites this date closes one such way. */
const EMPTY_WHY = setOf('уверен уверена уверены точно очевидно думаю кажется наверное вроде просто так ясно да ок ok yes sure obviously probably think guess clear высокая средняя низкая вкус high medium low taste');
// What an option changes, made only of these and the label's own words, says nothing («Нет | как сейчас»).
const EMPTY_WHAT = setOf('ничего не меняется меняет изменится изменений изменения без всё все остаётся остается останется как есть было сейчас так же то самое nothing no changes change stays remains as is it now same the');
// A card for a step only the reader can do has its outcomes as options (SKILL.md section 2): no level to give there.
const OUTCOME = /^(?:сделал[аи]?|сделано|готово|не вышло|не получилось|done|did it|failed|didn'?t work)$/iu;
// Words that say a thing moves; a still cannot show it (owner, 2026-12-03: «Ты не записываешь видео и гифки»).
const MOTION = /(?<![\p{L}])(?:прыга|прыжок|прыгн|дёрга|дерга|мига|мерца|анимаци|плавн|jump|flicker|animat)\p{L}*/iu;
// A proof line made only of these is a verdict with nothing to check it by («проверено», «тест прошёл»).
const VERDICT = setOf('проверено проверил проверила проверили проверен всё все работает работают работало ок ok да тест тесты прошёл прошли прошло сам сама лично вручную глазом checked verified works worked tested test tests passed pass by me myself manually all good done готово');
// What a reader can re-run or open: a command or name in code, a link, a number, a file name.
const CHECKABLE = /<code>|<a href=|\d|[\p{L}\w-]{2,}\.[a-z]{1,5}\b/u;

/* A level is earned from the kind of evidence its why names, never set by feel (owner, 2026-12-21, after every option
   carried a level: «увереность считаеться ужастно»; the page said «средняя: прогноз, не измерено»). A kind that can carry
   высокая: a measurement with its sample, code read in a named file, a run (a test, a server, shots, a recording, a log),
   today's screen. Someone's words or a forecast carry at most средняя; anything not measured or not checked, низкая. */
const RANK: Readonly<Record<string, number>> = { высокая: 3, high: 3, средняя: 2, medium: 2, низкая: 1, low: 1 };
const RANK_NAME = ['', 'низкая', 'средняя', 'высокая'];
const UNSEEN = /не\s+(?:измер|замер|провер|оцен|запуск)\p{L}*|unmeasured|not (?:measured|checked|run|rated)|unverified/giu;
const MEASURED = /(?<!\p{L})(?:замер|измер|посчита|measur|timed|benchmark|counted)/iu;
const IN_CODE = /[\p{L}\w-]{2,}\.[a-z]{1,5}\b|`[^`]+`/u;
const RAN = /(?<!\p{L})(?:запуск|запусти|прогна|прогон|тест|снимк|снимок|снимки|скриншот|запис|клип|открыл|журнал|лог|ran|run|test|shot|screenshot|record|opened|log|clip)/iu;
const TODAY = /(?<!\p{L})(?:так сейчас|сейчас|today|current)/iu;
const HEARSAY = /(?<!\p{L})(?:со слов|по словам|according to|docs?|документац)|https?:/iu;
const GUESS = /(?<!\p{L})(?:прогноз|догадк|предполож|на глаз|глазом|по опыту|оценк|guess|estimat|expect|assum|by eye)/iu;
const KINDS_HINT = 'measured (how and on how many: «замер 20 загрузок»), read in code (the file: «page.ts:40»), ran (a test, a server, shots, a recording, a log), today\'s screen («так сейчас») carry up to высокая; someone\'s words («со слов …») or a forecast («прогноз») up to средняя; not measured or not checked, низкая';
// What is wrong with a level for the evidence its why names, or '' when it is earned; a taste call is no level of sureness.
export const levelProblem = (level: string, why: string): string => {
  const rank = RANK[level.toLowerCase()];
  if (rank === undefined) return '';
  const caveat = new RegExp(UNSEEN.source, 'iu').test(why);
  const pos = why.replace(UNSEEN, ' ');
  const measured = MEASURED.test(pos);
  const strong = (measured && /\d/u.test(pos)) || IN_CODE.test(pos) || RAN.test(pos) || TODAY.test(pos);
  const weak = HEARSAY.test(pos) || GUESS.test(pos);
  if (!strong && measured) return `a measurement says how and on how many (a number: «замер 20 загрузок»)`;
  // A guess beside real evidence still caps it: «на глаз по снимкам» is a guess.
  const cap = Math.min(strong ? (caveat ? 2 : 3) : weak ? (caveat ? 1 : 2) : caveat ? 1 : 0, GUESS.test(pos) ? 2 : 3);
  if (cap === 0) return `the why «${why}» names no evidence: ${KINDS_HINT}`;
  return rank > cap ? `«${level}: ${why}» claims more than its evidence: at most ${RANK_NAME[cap] ?? ''} (${KINDS_HINT})` : '';
};
const MIME: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const KINDS = 'png, jpg, gif, webp, svg, mp4 or webm';
const SVG_TAG = /^(?:svg|g|path|rect|circle|ellipse|line|polyline|polygon|text|tspan|textpath|title|desc|defs|symbol|use|marker|lineargradient|radialgradient|stop|clippath|mask|pattern|filter|fe[a-z]+|animate|animatetransform|animatemotion|set|mpath)$/iu;
const video = (src: string): string => `<video controls muted loop playsinline preload="metadata" src="${src}"></video>`;
// A file path in the text a question shows: the owner reads what changed, never where (owner, 2026-12-02).
const PATH = /(?:^|[\s`(])(?:[\w.-]+\/)+[\w.-]+\.[a-z]{1,5}(?=$|[\s`),.;:])/iu;
const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)/u;
const MARK = /^(\s*)([-*+]|\d{1,3}[.)]) (.*)$/u;
const PROOF = /^##\s+(чем проверено|как доказано|как проверено|how it was checked|how it was proven)(?!\p{L})/iu;
const UN = /не доказано|не проверено|не подтверждено|not proven|not checked|unverified/iu;
// Common live-key shapes, code included; a report is read by others and kept on the Desktop.
const SECRET = /\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|[sr]k_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|\d{8,10}:AA[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[a-z][a-z0-9+]*:\/\/[^\s:/@]+:(?!\*+@)[^\s@/]{3,}@|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|\b(?:password|passwd|pwd)\s*[=:]\s*['"]?(?=[^\s'"]*[\d!@#$%^&_])[\x21-\x7e]{6,}/iu;

const esc = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/* A chart from data the chat passes as a .chart.json shot (owner, 2026-12-03: «что-то может быть графиком»), drawn as an
   inline SVG in the page's own ink: {"kind":"line","x":"мс","y":"запросов","invert":false,"series":[{"name":"Было","points":[[0,120],
   [16,null],…]}]} (null is a gap; invert puts small values on top, as a screen's y runs) or {"kind":"bars","unit":"мс",
   "series":["Было","Стало"],"rows":[{"label":"Первый кадр","values":[1200,800]}]}. Returns the SVG or what is wrong. */
export function chartSvg(spec: unknown): { svg: string } | { error: string } {
  const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!rec(spec)) return { error: 'a chart is a JSON object with "kind": "line" or "bars"' };
  const n = (v: number): string => (Math.round(v * 10) / 10).toLocaleString('ru-RU').replace(/\s/gu, ' ');
  const word = (v: unknown): string => (typeof v === 'string' ? esc(v) : '');
  const nice = (lo: number, hi: number, want: number): number[] => {
    const raw = (hi - lo || Math.abs(hi) || 1) / want;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
    const out: number[] = [];
    for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
    if ((out.at(-1) ?? hi) < hi) out.push((out.at(-1) ?? hi) + step);
    return out;
  };
  const W = 720;
  const text = (x: number, y: number, s: string, anchor = 'start', cls = 'rp-ax'): string => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" class="${cls}">${s}</text>`;
  const legend = (names: string[]): string => names.map((nm, i) => `<rect x="${56 + i * 170}" y="6" width="22" height="4" rx="2" class="rp-f${i % 4}"/>${text(84 + i * 170, 12, esc(nm), 'start', 'rp-lg')}`).join('');
  if (spec['kind'] === 'line') {
    const series = (Array.isArray(spec['series']) ? spec['series'] : []).filter(rec);
    const pts = series.map((s) => (Array.isArray(s['points']) ? s['points'] : []).flatMap((p): [number, number | null][] => (Array.isArray(p) && fin(p[0]) && (fin(p[1]) || p[1] === null) ? [[p[0], p[1]]] : [])));
    if (series.length === 0 || pts.some((p) => p.length === 0)) return { error: 'a line chart needs "series": [{"name": "...", "points": [[x, y], ...]}], every series with points' };
    const xs = pts.flat().map((p) => p[0]);
    const ys = pts.flat().flatMap((p) => (p[1] === null ? [] : [p[1]]));
    if (ys.length === 0) return { error: 'a line chart has no y value that is a number' };
    const H = 300;
    const [L, R, T, B] = [56, 24, 34, 34];
    const yt = nice(Math.min(...ys), Math.max(...ys), 4);
    const xt = nice(Math.min(...xs), Math.max(...xs), 6);
    const [y0, y1, x0, x1] = [yt[0] ?? 0, yt.at(-1) ?? 1, xt[0] ?? 0, xt.at(-1) ?? 1];
    const inv = spec['invert'] === true;
    const sx = (v: number): number => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
    const sy = (v: number): number => (inv ? T + ((v - y0) / (y1 - y0 || 1)) * (H - T - B) : H - B - ((v - y0) / (y1 - y0 || 1)) * (H - T - B));
    const grid = yt.map((v) => `<path d="M${L} ${sy(v).toFixed(1)}H${W - R}" class="rp-gr"/>${text(L - 8, sy(v) + 4, n(v), 'end')}`).join('');
    const xl = xt.map((v) => text(sx(v), H - B + 18, n(v), 'middle')).join('');
    const lines = pts.map((p, i) => {
      let d = '';
      let pen = false;
      for (const [x, y] of p) {
        if (y === null) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`;
        pen = true;
      }
      return `<path d="${d}" class="rp-s rp-s${i % 4}"/>`;
    }).join('');
    const units = `${text(L - 8, T - 12, word(spec['y']), 'end')}${text(W - R, H - 4, word(spec['x']), 'end')}`;
    const names = series.map((s) => (typeof s['name'] === 'string' ? s['name'] : ''));
    return { svg: `<svg class="rp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${word(spec['title'])}">${grid}${xl}${units}${lines}${legend(names)}</svg>` };
  }
  if (spec['kind'] === 'bars') {
    const names = (Array.isArray(spec['series']) ? spec['series'] : []).map((s) => (typeof s === 'string' ? s : ''));
    const rows = (Array.isArray(spec['rows']) ? spec['rows'] : []).filter(rec).map((r) => ({ label: typeof r['label'] === 'string' ? r['label'] : '', values: (Array.isArray(r['values']) ? r['values'] : []).map((v) => (fin(v) ? v : -1)) }));
    if (names.length === 0 || rows.length === 0 || rows.some((r) => r.values.length !== names.length || r.values.some((v) => v < 0))) return { error: 'a bars chart needs "series": [names] and "rows": [{"label": "...", "values": [one number of 0 or more per series]}]' };
    const max = Math.max(1e-9, ...rows.flatMap((r) => r.values));
    const [L, R, T, bh, gap] = [180, 110, 26, 18, 14];
    const H = T + rows.length * (names.length * (bh + 4) + gap);
    const unit = word(spec['unit']);
    const body = rows.map((r, ri) => {
      const top = T + ri * (names.length * (bh + 4) + gap);
      const bars = r.values.map((v, si) => {
        const y = top + si * (bh + 4);
        const w = Math.max(2, (v / max) * (W - L - R));
        return `<rect x="${L}" y="${y}" width="${w.toFixed(1)}" height="${bh}" rx="3" class="rp-f${si % 4}"/>${text(L + w + 8, y + bh - 4, `${n(v)}${unit === '' ? '' : ` ${unit}`}`, 'start', 'rp-v')}`;
      }).join('');
      return `${text(L - 10, top + (names.length * (bh + 4)) / 2 + 2, esc(r.label), 'end', 'rp-lb')}${bars}`;
    }).join('');
    return { svg: `<svg class="rp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${word(spec['title'])}">${legend(names)}${body}</svg>` };
  }
  return { error: 'a chart says "kind": "line" or "bars"' };
}

// Split on a separator outside parentheses and backticks, so "(bad: a -> b)" and `a | b` stay whole.
const splitOutside = (s: string, sep: string, parens = true): string[] => {
  const out: string[] = [];
  let depth = 0;
  let code = false;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (c === '`') code = !code;
    else if (parens && !code && c === '(') depth++;
    else if (parens && !code && c === ')') depth = Math.max(0, depth - 1);
    if (!code && depth === 0 && s.startsWith(sep, i) && s.charAt(i - 1) !== '\\') {
      out.push(cur);
      cur = '';
      i += sep.length - 1;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
};

const caption = (lines: readonly string[]): string | undefined => lines.find((l) => /^=\s/u.test(l.trim()));


// The density a shot was taken at: the #dpr= hint, else "@2x" in the file name, else the PNG's pHYs chunk (2835 pixels
// per metre is 72 dpi, 1x). A 2x shot shows at half its pixels, its size in the app (owner's pages, 2026-12-02).
const densityOf = (buf: Buffer, name: string, hint: number): number => {
  if (hint > 0) return hint;
  const named = /@(\d(?:\.\d+)?)x\.\w+$/iu.exec(name);
  if (named !== null) return Number(named[1]);
  const i = buf.indexOf('pHYs');
  const idat = buf.indexOf('IDAT');
  if (i > 0 && (idat < 0 || i < idat) && i + 13 <= buf.length && buf[i + 12] === 1) {
    const r = Math.round((buf.readUInt32BE(i + 4) / 2835) * 2) / 2;
    if (r >= 1 && r <= 4) return r;
  }
  return 1;
};
// A PNG's size in CSS pixels, or null for a picture that is not a PNG.
const cssSize = (buf: Buffer, name: string, hint: number): [number, number] | null => {
  if (buf.length < 24 || buf.toString('latin1', 1, 4) !== 'PNG') return null;
  const d = densityOf(buf, name, hint);
  return [Math.round(buf.readUInt32BE(16) / d), Math.round(buf.readUInt32BE(20) / d)];
};

/* A before/after pair whose changed pixels are under this share reads as two same pictures. Measured 2026-12-10 on the
   LifeLines pairs: a row-click change shown as two still viewports differed in 0.22 % and the owner saw "two same
   variants"; a new header field (1.1 %) and a claim row change (7 %) were seen. A crop to the spot clears it. */
const SAME_SHARE = 0.01;
// Share of pixels where a colour channel moved by more than 8, or null when the two cannot be compared.
const changedShare = (a: Raw8, b: Raw8): number | null => {
  if (a.w !== b.w || a.h !== b.h || a.ch !== b.ch) return null;
  const n = a.w * a.h;
  const cc = Math.min(3, a.ch);
  let moved = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < cc; c++) {
      if (Math.abs((a.pix[i * a.ch + c] ?? 0) - (b.pix[i * b.ch + c] ?? 0)) > 8) { moved++; break; }
    }
  }
  return moved / n;
};

// The length of the whitespace a line starts with.
const lead = (s: string): number => /^\s*/u.exec(s)?.[0].length ?? 0;

// chat: the sidebar title of the chat that made the page; account: its Desktop account; accountOf(title): the account of
// another chat a block names, '' when unknown (several devices can feed one machine, so the owner needs both to paste).
// titles: every sidebar title on this machine; when given, a chat name that is none of them is refused. On 2026-12-15 a
// chat wrote its topic («Insurance: mockups and fixes») as its name and the owner could not tell where to paste the answers.
export function build(md: string, baseDir = '.', options: BuildOptions = {}): BuildResult {
  // The colour mark is the chat's state, not its name: on 2026-12-14 every section of the day page read «🟡 <chat>».
  const unmark = (s: string): string => s.replace(STATUS_MARKS, '').trim();
  const chat = unmark(options.chat ?? '');
  const account = options.account ?? '';
  const accountOf = options.accountOf ?? ((): string => '');
  const titles = new Set((options.titles ?? []).map(unmark));
  const errors: string[] = [];
  const unknownChat = (name: string, mine: boolean): void => {
    if (titles.size === 0 || name === '' || titles.has(name)) return;
    errors.push(`no chat in the sidebar is called «${name}»: ${mine ? 'pass --chat-id <this session\'s id> instead of a --chat you made up' : 'for this chat write a bare ```ask; for another chat copy its title as the sidebar shows it'}`);
  };
  const notes: string[] = [];
  const asks: AskBlock[] = [];
  let qn = 0;
  let askWords = 0;
  /* Done work (keep it or go back) and open choices are two documents (owner, 2026-12-09: «Суть того, что было сделано,
     и то, что почитать — отдельными документами»): the questions of each kind, to refuse a page that mixes them. */
  const kinds = { done: [] as number[], open: [] as number[] };

  const lines = md.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split('\n');
  // Checks look at the prose only: code may legitimately hold "# comment", {{ x }}, TODO or <style>.
  const inFence: boolean[] = lines.map(() => false);
  let open: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(at(lines, i));
    if (open !== null) {
      inFence[i] = true;
      if (m !== null && grp(m, 2).charAt(0) === open.charAt(0) && grp(m, 2).length >= open.length && grp(m, 3) === '') open = null;
    } else if (m !== null) {
      inFence[i] = true;
      open = grp(m, 2);
    }
  }
  const outside = (i: number): boolean => inFence[i] !== true;
  const prose = lines.filter((_l, i) => outside(i)).join('\n').replace(/`[^`]*`/gu, '');


  // Code spans become placeholders first, so bold and links may wrap them and nothing inside them is touched.
  const inline = (s: string): string => {
    const codes: string[] = [];
    let t = esc(s.replace(/`([^`]+)`/gu, (_m, c: string) => `${NUL}${codes.push(c) - 1}${NUL}`));
    t = t.replace(/&lt;br\s*\/?&gt;/giu, '<br>').replace(/\*\*(.+?)\*\*/gu, '<strong>$1</strong>')
      .replace(/(^|[\s(«])\*(?=\S)([^*]*?\S)\*(?=[\s).,;:!?»]|$)/gu, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/gu, (m, txt: string, u: string) => (/^(https?:|file:|mailto:)/iu.test(u) ? `<a href="${u}">${txt}</a>` : m));
    return t.replace(PLACEHOLDER, (_m, n: string) => `<code>${esc(codes[Number(n)] ?? '')}</code>`);
  };

  const svgSafe = (svg: string): string => {
    if (!/^\s*<svg[\s>]/iu.test(svg) || !/<\/svg>\s*$/iu.test(svg)) {
      errors.push('an ```svg block must start with <svg and end with </svg>');
      return '';
    }
    if (/<(script|style|foreignObject|iframe|object|embed)|[\s/"']on\w+\s*=|javascript:|&#|&(?!(?:amp|lt|gt|quot);)[a-z]+;|(?:href|src)\s*=\s*(?!["']?#)/iu.test(svg)) {
      errors.push('an svg picture holds a script, a style, an event handler, an encoded character or an outside link: draw it with shapes and text only');
      return '';
    }
    // The page is read as HTML: <p> or <meta> leaves the svg and acts as page HTML, and <a> or <form> can carry a
    // "java<TAB>script:" URL the word check above misses. So only drawing elements pass, by name.
    const other = /<[!?]|<\/(?![a-z])/iu.exec(svg)?.[0] ?? [...svg.matchAll(/<\/?([a-z][^\s/>]*)/giu)].find((m) => !SVG_TAG.test(grp(m, 1)))?.[0];
    if (other !== undefined) {
      errors.push(`an svg picture holds "${other}": draw it with shapes and text only`);
      return '';
    }
    if (!/<svg[^>]*\sviewBox=/iu.test(svg)) {
      errors.push('an svg picture needs a viewBox, or it will not shrink to a phone');
      return '';
    }
    return svg.trim();
  };

  // A .chart.json shot: the chart (chartSvg) in a figure of class cls, its caption above it.
  const isChart = (ref: string): boolean => /.chart.json$/iu.test(ref.split('#')[0] ?? '');
  const chart = (alt: string, ref: string, cls: string): string => {
    const path = tryDecode(decodeURI, (ref.split('#')[0] ?? '').trim());
    const file = resolve(baseDir, path);
    if (!existsSync(file)) {
      errors.push(`chart "${path}" not found (paths are relative to the .md file)`);
      return '';
    }
    let spec: unknown;
    try {
      spec = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      errors.push(`chart "${path}": not JSON (${e instanceof Error ? e.message : String(e)})`);
      return '';
    }
    /* A move on the screen is shown, not charted (owner, 2026-12-09: «зачем показывать разницу в пикселях графиком? Это
       вообще непонятно и ничего не даёт. Лучше показать на примере гифкой»). Charts stay for data the decision is about. */
    if (typeof spec === 'object' && spec !== null && 'y' in spec && typeof spec.y === 'string' && /^(?:px|пикс)/iu.test(spec.y.trim())) {
      errors.push(`chart "${path}": its y axis is screen pixels; a move is shown as a clip or GIF of before and after on the real screen, not as a pixel chart (record.mts, clipfit.mts); a chart is for data the decision is about (money, counts, durations)`);
      return '';
    }
    const made = chartSvg(spec);
    if ('error' in made) {
      errors.push(`chart "${path}": ${made.error}`);
      return '';
    }
    return `<figure class="${cls}">${alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`}${made.svg}</figure>`;
  };


  const image = (alt: string, ref: string): string => {
    if (isChart(ref)) return chart(alt, ref, 'rp-chartfig');
    const cap = alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`;
    const fig = (src: string, size = ''): string => `<figure><img src="${src}"${size} alt="${esc(alt)}">${cap}</figure>`;
    if (/^https?:\/\//iu.test(ref)) return fig(esc(ref));
    const [path = '', frag = ''] = ref.split('#');
    const file = resolve(baseDir, path);
    const mime = MIME[extname(file).toLowerCase()];
    if (mime === undefined) {
      errors.push(`image "${path}": use ${KINDS}`);
      return '';
    }
    if (!existsSync(file)) {
      errors.push(`image "${path}" not found (paths are relative to the .md file)`);
      return '';
    }
    const buf = readFileSync(file);
    const src = `data:${mime};base64,${buf.toString('base64')}`;
    if (mime.startsWith('video/')) return `<figure class="rp-video">${video(src)}${cap}</figure>`;
    const css = cssSize(buf, path, Number(/(?:^|&)dpr=([\d.]+)/u.exec(frag)?.[1] ?? 0));
    return fig(src, css === null ? '' : ` width="${css[0]}" height="${css[1]}"`);
  };

  /* The ask blocks go to the page as they are written (page.ts reads them in the browser); the build checks them and inlines
     what they name. A scene (an .html file) becomes a data: page in a frame that runs scripts but has no origin (it cannot
     reach the page, its storage or the answers) and no network (its CSP allows only what is inline or a data: URL);
     #w=640&h=360 is its CSS size (default 1280x800). */
  const media = new Map<string, string>();
  const density = new Map<string, number>();
  const raws = new Map<string, Raw8 | null>();
  const rawOf = (file: string): Raw8 | null => {
    let r = raws.get(file);
    if (r === undefined) {
      try {
        r = existsSync(file) ? decodeRaw(readFileSync(file)) : null;
      } catch {
        // a broken PNG is reported by the shot check, not here
        r = null;
      }
      raws.set(file, r);
    }
    return r;
  };
  const sceneUrl = (buf: Buffer): string => {
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; font-src data:">';
    const head = `<!doctype html><meta charset="utf-8">${csp}<meta name="color-scheme" content="dark"><style>html{color-scheme:dark;background:#0a0e13;color:#e9eef3;font:16px/1.5 system-ui,sans-serif}body{margin:0;overflow:hidden}</style>`;
    return `data:text/html;base64,${Buffer.from(head + buf.toString('utf8'), 'utf8').toString('base64')}`;
  };

  // A shot in a question: ![caption](a.png#box=x1,y1,x2,y2:label;…&dpr=2) in image pixels of a PNG (its size is in the header).
  // box frames a changed spot and its label is the legend line; dpr=2 says the shot was taken at 2x.
  const useRef = (n: number, r: Ref): void => {
    const path = r.file;
    if (path.trim() === '-') return;
    if (isChart(path)) {
      errors.push(`question ${n}: "${path}" is a chart: a chart goes in the text under the questions (![caption](x.chart.json) on its own line), not in an ask block`);
      return;
    }
    const rel = tryDecode(decodeURI, path.trim());
    const file = resolve(baseDir, rel);
    const mime = /\.html?$/iu.test(rel) ? 'text/html' : MIME[extname(file).toLowerCase()];
    if (mime === undefined || !existsSync(file)) {
      errors.push(`shot "${path}": ${mime === undefined ? `use ${KINDS} (a live scene is an .html file)` : 'not found (paths are relative to the .md file)'}`);
      return;
    }
    const buf = readFileSync(file);
    const png = mime === 'image/png' && buf.length >= 24;
    // A PNG says its size in its header, so a mark can be checked against it.
    const w = png ? buf.readUInt32BE(16) : 0;
    const h = png ? buf.readUInt32BE(20) : 0;
    const boxes: number[][] = [];
    for (const part of r.frag.split('&').filter(Boolean)) {
      const eq = part.indexOf('=');
      const key = eq < 0 ? part : part.slice(0, eq);
      const val = eq < 0 ? '' : part.slice(eq + 1);
      if (key === 'dpr') {
        const d = Number(val);
        if (!(d >= 1 && d <= 4)) errors.push(`shot "${path}": dpr=${val}: the shot's device pixel ratio, 1 to 4`);
      } else if ((key === 'w' || key === 'h') && mime === 'text/html') {
        if (!(Number(val) > 0)) errors.push(`shot "${path}": ${key}=${val}: a scene's size in CSS pixels`);
      } else if (key === 'box') {
        for (const it of val.split(';').filter((x) => x.trim() !== '')) {
          const c = it.indexOf(':');
          boxes.push((c < 0 ? it : it.slice(0, c)).split(',').map(Number));
        }
      } else if (key === 'dim' || key === 'pad' || key === 'gap') {
        errors.push(`shot "${path}": #${key}= is not drawn on the page any more; mark the spot with #box=x1,y1,x2,y2:what it shows`);
      } else {
        errors.push(`shot "${path}": unknown mark "${part.slice(0, 20)}", write #box=x1,y1,x2,y2:label;…&dpr=2 (a scene: #w=640&h=360)`);
      }
    }
    if (boxes.length > 0) {
      if (!png) errors.push(`shot "${path}": a #box mark needs a PNG`);
      else if (boxes.some((b) => b.length !== 4 || !b.every((v) => Number.isFinite(v) && v >= 0) || (b[2] ?? 0) > w || (b[3] ?? 0) > h || (b[0] ?? 0) >= (b[2] ?? 0) || (b[1] ?? 0) >= (b[3] ?? 0))) {
        errors.push(`shot "${path}": #box=x1,y1,x2,y2 in pixels inside ${w}x${h}`);
      }
    }
    if (!media.has(path)) {
      media.set(path, mime === 'text/html' ? sceneUrl(buf) : `data:${mime};base64,${buf.toString('base64')}`);
      const d = png ? densityOf(buf, rel, 0) : 1;
      if (d !== 1) density.set(path, d);
    }
  };

  // "* label | what changes | level: why" or "- label | what changes | level: why"; the * marks the recommended one.
  const optionOf = (n: number, m: RegExpExecArray): AskOpt => {
    const f = splitOutside(grp(m, 2), '|', false).map((s) => s.trim().replace(/\\\|/gu, '|'));
    if (f.length > 3) errors.push(`question ${n}, option "${f[0]}": write "label | what changes | level: why", a | inside text goes in \`code\``);
    const third = f[2] ?? '';
    const lv = SURE.exec(third);
    const sure = third !== '' && lv !== null;
    if (third !== '' && !sure) errors.push(`question ${n}, option "${f[0]}": the third part says how sure: высокая / средняя / низкая (вкус when it is a taste call; high / medium / low / taste), then ": why"`);
    return { rec: grp(m, 1) === '*', label: at(f, 0), what: f[1] ?? '', sure, level: lv === null ? '' : grp(lv, 1), why: lv === null ? '' : (lv[2] ?? '').trim(), facts: [], shown: 0, folded: 0 };
  };

  const norm = (s: string): string => s.replace(/[`*«»"]/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();

  // The lines of an ask block, sorted the way page.ts sorts them: questions, their one line and folded lines, cases, shots,
  // options with their facts, details and own shots. What page.ts would drop silently is an ERROR here.
  const questionsOf = (blockLines: readonly string[]): AskQuestion[] => {
    const qs: AskQuestion[] = [];
    let q: AskQuestion | null = null;
    let o = false;
    for (const raw of blockLines) {
      if (raw.trim() === '') continue;
      const ind = /^\s/u.test(raw);
      const l = raw.trim();
      let m = /^\?([+=]?)\s+(.+)$/u.exec(raw);
      if (m !== null) {
        q = { n: ++qn, type: grp(m, 1) === '+' ? 'multi' : grp(m, 1) === '=' ? 'rank' : 'one', text: grp(m, 2).trim(), ctx: [], said: [], opts: [], refs: [] };
        qs.push(q);
        o = false;
        continue;
      }
      if (q === null) {
        errors.push(`the line "${l}" stands before the first "? " question of its ask block and is not shown: put it in the text above the block`);
        continue;
      }
      if (/^~\s*(.+)$/u.test(raw)) continue;
      m = /^([*-])\s+(.+)$/u.exec(raw);
      if (m !== null) {
        q.opts.push(optionOf(q.n, m));
        o = true;
        continue;
      }
      const last = q.opts.at(-1);
      if (o && /^\s+=/u.test(raw)) {
        if (!/^\s+=\s*[^:]+:/u.test(raw)) errors.push(`question ${q.n}: the fact "${l}" needs "= name: value"`);
        if (last !== undefined) {
          last.shown++;
          last.facts.push(l.replace(/^=\s*/u, ''));
        }
        continue;
      }
      if (o && /^\s+>/u.test(raw)) {
        if (last !== undefined) last.folded++;
        continue;
      }
      if (/^\s*!\[/u.test(raw)) {
        if (o && ind && last !== undefined) last.shown++;
        for (const x of raw.matchAll(IMG)) {
          const [file = '', ...frag] = grp(x, 2).split('#');
          q.refs.push({ cap: grp(x, 1), file, frag: frag.join('#') });
        }
        continue;
      }
      if (!ind && raw.startsWith('>') && !o) {
        q.said.push(raw.replace(/^>\s?/u, ''));
        continue;
      }
      if (!o && q.ctx.length === 0) {
        q.ctx.push(l);
        continue;
      }
      errors.push(`question ${q.n}: the line "${l}" is not shown: under the question one line, then "> " lines that fold; under an option "= name: value", "> detail" or a picture`);
    }
    return qs;
  };

  // ```ask <chat name as in the sidebar> | <its account>: the chat's questions. "? q" takes one answer, "?+ q" several, "?= q"
  // puts the options in order; "~ case" starts a state of the screens; options are "* label | what | level: why" and
  // "- label | what". Two blocks of one chat become one.
  const ask = (info: string, blockLines: readonly string[]): void => {
    const [named = '', acctNamed = ''] = splitOutside(info, '|', false).map(unmark);
    const to = named === '' ? chat : named;
    if (named !== chat) unknownChat(named, false);
    const acct = [acctNamed, to === chat ? account : accountOf(to)].find((x) => x !== '') ?? '';
    if (to === '') errors.push('an ```ask block needs the chat its answers go to: ```ask <title as in the sidebar>, or pass --chat');
    askWords += words(blockLines.join(' '));
    const qs = questionsOf(blockLines);
    if (qs.length === 0) errors.push('an ```ask block has no "? " question');
    for (const x of qs) {
      const keepOrRevert = x.opts.some((y) => /^(?:вернуть|откатить|revert|roll back)/iu.test(norm(y.label)));
      (keepOrRevert ? kinds.done : kinds.open).push(x.n);
      /* A look the chat decided is 2-3 variants, today's one of them, each its own file; keep-or-revert is for a pure fix
         (owner, 2026-12-09: «в чём проблема была именно создать несколько вариантов интерфейса, чтобы я выбрал лучший?»).
         Told apart by the words: a question about a look whose lines name nothing broken. */
      const said = [x.text, ...x.ctx, ...x.said].join(' ');
      const look = /(?<![\p{L}])(?:внешн\p{L}* вид|как выгляд|выглядит|дизайн|цвет|шрифт|оформлени|стил[ьяеи]|расклад|макет|look|layout|design|colou?r|font)/iu;
      const broken = /(?<![\p{L}])(?:ошибк|баг|исправ|почин|сломан|не работа|прыга|прыжок|скач|съезжа|обреза|налеза|наезжа|перекрыва|мига|дёрга|дерга|пустая полоса|не влеза|не видно|пропада|криво|bug|fix|broken|jump|overlap|cut off)/iu;
      if (keepOrRevert && look.test(said) && !broken.test(said)) errors.push(`question ${x.n} "${x.text}": a look this chat decided is shown as one version with keep-or-revert; build 2-3 variants on the live screen, today's look one of them, each its own file, and ask which file (FORMS.md). A pure fix says in its context what was broken.`);
      if (x.opts.length < 2) errors.push(`question ${x.n} "${x.text}": give at least two options to press`);
      if (x.opts.filter((y) => y.rec).length > 1) errors.push(`question ${x.n}: mark one recommended option (*), not several`);
      if (x.type !== 'one' && x.opts.some((y) => y.rec)) notes.push(`question ${x.n}: a * on a several-answers or ordering question recommends nothing; the page ignores it`);
      const shown = x.refs.filter((r) => r.file.trim() !== '-');
      if (look.test(said) && shown.length === 0) errors.push(`question ${x.n} "${x.text}": it is about a look and shows no screen: put a shot of the real screen (or a live .html scene) for today and for each variant, never a description in words (FORMS.md)`);
      const moving = MOTION.exec(said);
      if (moving !== null && !shown.some((r) => /\.(?:mp4|webm|gif|html?)$/iu.test(tryDecode(decodeURI, r.file.trim())))) errors.push(`question ${x.n} "${x.text}": its words say something moves («${moving[0]}») and it shows no clip: record before and after with record.mts and fit them with clipfit.mts, a still cannot show motion`);
      // Every option is rated, today's state too (owner, 2026-12-21, see EMPTY_WHY); a step card's outcomes have nothing to rate.
      const step = x.opts.length > 0 && x.opts.every((y) => OUTCOME.test(norm(y.label)));
      if (x.type === 'one' && !step) {
        for (const y of x.opts) {
          if (!y.sure) errors.push(`question ${x.n}, option "${y.label}": say how sure you are on every option, today's state and the one you advise against included ("| высокая: what it rests on"; a taste call "| вкус: why"); a level on the recommendation alone is refused`);
          else if (tokens(y.why).filter((t) => !EMPTY_WHY.has(t)).join('').length < 3) errors.push(`question ${x.n}, option "${y.label}": the level "${y.level}" needs its why after a colon, naming what it rests on (a measurement, the code read, a test run; for today's state a few words do)${y.why === '' ? '' : `; "${y.why}" names nothing`}`);
          else if (levelProblem(y.level, y.why) !== '') errors.push(`question ${x.n}, option "${y.label}": ${levelProblem(y.level, y.why)}`);
        }
        if (!x.opts.some((y) => y.rec) && !x.opts.every((y) => TASTE.test(y.level))) errors.push(`question ${x.n} "${x.text}": recommend one option (*) with its why; leave it out only when the pick is the reader's taste, and then every option says вкус with why`);
      }
      for (const y of x.opts) {
        if (x.type !== 'one' && y.sure && levelProblem(y.level, y.why) !== '') errors.push(`question ${x.n}, option "${y.label}": ${levelProblem(y.level, y.why)}`);
        const fact = y.facts.find((v) => /\d/u.test(v));
        if (TASTE.test(y.level) && fact !== undefined) errors.push(`question ${x.n}, option "${y.label}": marked вкус while it states a measured fact («${fact}»): say how sure you are of the fact (высокая / средняя / низкая: how it was measured) and put the taste in the why`);
      }
      for (const y of x.opts) {
        const own = new Set(tokens(norm(y.label)));
        if (y.what === '') errors.push(`question ${x.n}, option "${y.label}": say what changes if it is picked ("label | what changes | level: why")`);
        else if (tokens(norm(y.what)).every((t) => own.has(t) || EMPTY_WHAT.has(t))) errors.push(`question ${x.n}, option "${y.label}": "${y.what}" only repeats the label: say what changes for the reader if it is picked, or for today's state what stays (the strip stays, the error goes on)`);
      }
      /* Options whose visible words differ only by their names show nothing to choose between: the 2026-12-11 Kaguya cards
         had «Первый | Засчитаю первый совет лучшим» and «Второй | Засчитаю второй совет лучшим», both texts folded under
         Details (owner: «я там не вижу примеров ... Там просто вопросы, и я не вижу, с чего мне выбирать»). */
      if (!keepOrRevert) {
        const toks = (s: string): string[] => norm(s).split(/[^\p{L}\p{N}]+/u).filter((t) => t !== '');
        const bare = new Map<string, string[]>();
        for (const y of x.opts) {
          if (y.shown > 0 || x.refs.some((r) => r.cap.trim() === y.label)) continue;
          const own = new Set(toks(y.label));
          const k = toks(y.what).filter((t) => !own.has(t)).join(' ');
          if (k !== '') bare.set(k, [...(bare.get(k) ?? []), y.label]);
        }
        for (const [k, labels] of bare) if (labels.length > 1) {
          const hidden = x.opts.some((y) => labels.includes(y.label) && y.folded > 0);
          errors.push(`question ${x.n}: options ${labels.map((s) => `"${s}"`).join(' and ')} differ only by their names ("${k}"), so the reader sees nothing to choose between${hidden ? ' (their text is folded under Details)' : ''}: show each option's example on the card, its own screen (an .html scene for a text) or a fact, not only "> " lines`);
        }
      }
      const qWords = x.text.split(/\s+/u).length;
      if (qWords > 22) notes.push(`question ${x.n} is ${qWords} words: keep the question short, the rest goes in the line under it`);
      if ([...x.ctx, ...x.opts.map((y) => y.what)].some((t) => PATH.test(t))) notes.push(`question ${x.n} names a file path: the owner reads what changed, not where; drop the path`);
      for (const r of x.refs) useRef(x.n, r);
      // A today shot (Было, Сейчас, Before, Now) and the shot after it are a pair, on one line or the question's and an option's.
      for (let i = 1; i < x.refs.length; i++) {
        const before = x.refs[i - 1];
        const after = x.refs[i];
        if (before === undefined || after === undefined || !/^(?:сейчас|было|now|before)$/iu.test(before.cap.trim())) continue;
        const a = tryDecode(decodeURI, before.file.trim());
        const b = tryDecode(decodeURI, after.file.trim());
        if (!/\.png$/iu.test(a) || !/\.png$/iu.test(b)) continue;
        const ra = rawOf(resolve(baseDir, a));
        const rb = rawOf(resolve(baseDir, b));
        const s = ra === null || rb === null ? null : changedShare(ra, rb);
        if (s !== null && s < SAME_SHARE) errors.push(`question ${x.n}: shots "${a}" and "${b}" differ in ${(s * 100).toFixed(2)} % of their pixels and read as two same pictures: crop both to the changed spot (#box, crop.mts), and a change in what a click does shows the screen after the click`);
      }
    }
    const same = asks.find((a) => a.to === to);
    if (same === undefined) {
      asks.push({ to, acct, lines: [...blockLines] });
    } else {
      same.lines.push(...blockLines);
      if (same.acct === '') same.acct = acct;
    }
  };

  // ```flow: one row per line, "label | step -> step (ok: note) -> step (bad: note)"; a last line "= caption".
  // Boxes are HTML, not SVG, so long words wrap instead of overflowing.
  const flowStep = (s: string): Step => {
    const m = /^(.*?)\s*\((ok|bad|wait)(?::\s*(.*))?\)$/iu.exec(s.trim());
    if (m !== null) return { t: grp(m, 1), st: grp(m, 2).toLowerCase(), note: m[3] };
    // A plain "(frontend)" is text; only a near-miss of a status is a mistake worth stopping for.
    if (/\((fail(ed)?|error|warn(ing)?|done|good|success|pending)(:[^)]*)?\)$/iu.test(s.trim())) errors.push(`flow step "${s.trim()}": the status is ok, bad or wait`);
    return { t: s.trim() };
  };
  const flow = (flowLines: readonly string[]): string => {
    const cap = caption(flowLines);
    const rows = flowLines.filter((l) => l.trim() !== '' && l !== cap).map((l) => {
      const parts = splitOutside(l, '|');
      const label = parts.length > 1 ? at(parts, 0).trim() : '';
      const chain = (parts.length > 1 ? parts.slice(1).join('|') : at(parts, 0)).trim();
      const steps = splitOutside(chain.replace(/-->|→/gu, '->'), '->').map(flowStep);
      if (steps.some((s) => s.t === '')) errors.push(`flow row "${l.trim()}": an empty step around "->"`);
      const stepHtml = steps.map((s) => `<div class="step${s.st === undefined ? '' : ` ${s.st}`}"><b>${inline(s.t)}</b>${s.note === undefined || s.note === '' ? '' : `<em class="vh">: </em><span>${inline(s.note)}</span>`}</div>`).join(' <i aria-hidden="true">→</i> ');
      return `<div class="flow-row">${label === '' ? '' : `<div class="flow-label">${inline(label)}</div>`}<div class="flow-steps">${stepHtml}</div></div>`;
    });
    if (rows.length === 0) errors.push('an empty ```flow block');
    return `<figure class="flow">${rows.join('')}${cap === undefined ? '' : `<figcaption>${inline(cap.trim().replace(/^=\s*/u, ''))}</figcaption>`}</figure>`;
  };

  // ```bars: "label: 62 %" per line (the number is the last colon's value; thousands with a space, decimals with a
  // comma or dot), "*" before a label marks the one that matters, a last line "= caption" says what they count.
  const barRow = (raw: string): BarRow | null => {
    const l = raw.replace(/\*\*/gu, '');
    // The label ends at the first colon followed by a space and a number, so "В 12:30: 5 мин" and "Run: 5 at 10:30" both read right.
    const m = /^\s*(?:[-+]\s+)?(\*?)\s*(.+?):\s+([$€£₽]?)\s*([−-]?\d{1,3}(?:[ ]\d{3})+(?![\d.,])(?:[.,]\d+)?|[−-]?\d+(?:[.,]\d+)?)\s*(.*)$/u.exec(l);
    if (m === null) {
      errors.push(`bars line "${l.trim()}": write "label: number unit"`);
      return null;
    }
    const v = Number(grp(m, 4).replace(/[ ]/gu, '').replace(',', '.').replace('−', '-'));
    if (v < 0) {
      errors.push(`bars line "${l.trim()}": bars show sizes; put signed numbers in a table`);
      return null;
    }
    return { hot: grp(m, 1) !== '', label: grp(m, 2).replace(/\*\*/gu, '').trim(), v, shown: `${grp(m, 3)}${grp(m, 4)}${grp(m, 5) === '' ? '' : ` ${grp(m, 5)}`}` };
  };
  const bars = (barLines: readonly string[]): string => {
    const cap = caption(barLines);
    const rows: BarRow[] = [];
    for (const raw of barLines.filter((l) => l.trim() !== '' && l !== cap)) {
      const row = barRow(raw);
      if (row !== null) rows.push(row);
    }
    if (cap === undefined) errors.push('a ```bars block needs a last line "= what the bars count"');
    const top = Math.max(...rows.map((r) => r.v), 0);
    const max = Number.isNaN(top) || top === 0 ? 1 : top;
    return `<figure class="bars">${rows.map((r) => `<div class="brow${r.hot ? ' hot' : ''}"><span>${inline(r.label)}</span><div><i style="width:${Math.max(1, Math.round((r.v / max) * 100))}%"></i><b>${esc(r.shown)}</b></div></div>`).join('')}${cap === undefined ? '' : `<figcaption>${inline(cap.trim().replace(/^=\s*/u, ''))}</figcaption>`}</figure>`;
  };

  // ```html [height=420]: any live content (a chart, an animation, a three.js scene) in a sandboxed frame: scripts run, but
  // the frame cannot reach the page, its storage or the answers. With no height it reports its own once it has drawn.
  const frame = (info: string, body: readonly string[]): string => {
    const doc = body.join('\n').trim();
    if (doc === '') {
      errors.push('an empty ```html block');
      return '';
    }
    const h = /\bheight=(\d+)/u.exec(info)?.[1];
    const fit = '<script>(()=>{const s=()=>parent.postMessage({rpH:document.body.scrollHeight},"*");addEventListener("load",s);new ResizeObserver(s).observe(document.body)})()</script>';
    const head = '<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><style>html{color-scheme:dark;background:transparent;color:#e9eef3;font:16px/1.5 system-ui,sans-serif}body{margin:0}</style>';
    return `<figure class="rp-html"><iframe sandbox="allow-scripts" title="html" ${h === undefined ? 'data-auto style="height:9.375rem"' : `style="height:${Number(h) / 16}rem"`} srcdoc="${esc(head + doc + (h === undefined ? fit : ''))}"></iframe></figure>`;
  };

  const isBreak = (l: string): boolean => /^\s*$/u.test(l) || FENCE.test(l) || /^(#{1,4} |> ?|\s*(?:[-*+]|\d{1,3}[.)]) |\|.*\||---\s*$|!\[)/u.test(l);

  // A fenced block: the info after the fence picks the picture or the code box. Returns the HTML and the next line.
  const fenced = (all: readonly string[], start: number, m: RegExpExecArray): [string, number] => {
    const fence = grp(m, 2);
    const lang = grp(m, 3).toLowerCase();
    const close = new RegExp(`^\\s*${fence.startsWith('`') ? '`' : '~'}{${fence.length},}\\s*$`, 'u');
    const body: string[] = [];
    let i = start + 1;
    while (i < all.length && !close.test(at(all, i))) body.push(at(all, i++));
    if (i >= all.length) errors.push('a code block is never closed');
    i++;
    const info = at(all, start).slice(grp(m, 0).length);
    if (lang === 'ask') {
      ask(info, body);
      return ['', i];
    }
    if (lang === 'svg') {
      const s = svgSafe(body.join('\n'));
      return [s === '' ? '' : `<figure>${s}</figure>`, i];
    }
    if (lang === 'html') return [frame(info, body), i];
    if (lang === 'flow') return [flow(body), i];
    if (lang === 'bars') return [bars(body), i];
    return [`<pre><button type="button">${UI.copy}</button><code>${esc(body.join('\n'))}</code></pre>`, i];
  };

  // The lines an item owns past its marker, and the blank lines between them. Returns them and the next line.
  const itemBody = (all: readonly string[], start: number, indent: number, markerLen: number): [string[], number] => {
    const body: string[] = [];
    let i = start;
    while (i < all.length) {
      const nx = at(all, i);
      if (/^\s*$/u.test(nx)) {
        let j = i;
        while (j < all.length && /^\s*$/u.test(at(all, j))) j++;
        if (j >= all.length || lead(at(all, j)) <= indent) break;
        while (i < j) {
          body.push('');
          i++;
        }
        continue;
      }
      const ld = lead(nx);
      if (ld > indent) {
        body.push(nx.slice(Math.min(ld, indent + markerLen + 1)));
        i++;
      } else if (ld === indent && !isBreak(nx)) {
        body.push(nx.trim());
        i++;
      } else {
        break;
      }
    }
    return [body, i];
  };

  // A list: the items of one marker kind at one indent. Returns the HTML and the next line.
  const listBlock = (all: readonly string[], start: number, m: RegExpExecArray): [string, number] => {
    const indent = grp(m, 1).length;
    const ordered = /\d/u.test(grp(m, 2));
    const first = ordered ? parseInt(grp(m, 2), 10) : 1;
    const items: string[] = [];
    let i = start;
    while (i < all.length) {
      const im = MARK.exec(at(all, i));
      if (im === null || grp(im, 1).length !== indent || /\d/u.test(grp(im, 2)) !== ordered) break;
      i++;
      const [body, next] = itemBody(all, i, indent, grp(im, 2).length);
      i = next;
      const inner = blocks([grp(im, 3), ...body]);
      items.push(`<li>${inner.replace(/^<p>([\s\S]*?)<\/p>(?=\n|$)/u, '$1')}</li>`);
      // A blank line between two items of the same list keeps the list going ("loose" list).
      let j = i;
      while (j < all.length && /^\s*$/u.test(at(all, j))) j++;
      const nx = j < all.length ? MARK.exec(at(all, j)) : null;
      if (j > i && nx !== null && grp(nx, 1).length === indent && /\d/u.test(grp(nx, 2)) === ordered) i = j;
    }
    return [ordered ? `<ol${first === 1 ? '' : ` start="${first}"`}>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`, i];
  };

  const tableBlock = (all: readonly string[], start: number): [string, number] => {
    const rows: string[] = [];
    let i = start;
    while (i < all.length && /^\|.*\|\s*$/u.test(at(all, i))) rows.push(at(all, i++));
    const cells = (r: string): string[] => splitOutside(r.trim().slice(1, -1), '|', false).map((c) => c.trim().replace(/\\\|/gu, '|'));
    const underline = rows[1];
    if (underline === undefined || !/^\|[\s:|-]+\|\s*$/u.test(underline)) {
      errors.push('a table needs a | --- | line under its header');
      return ['', i];
    }
    const head = cells(at(rows, 0));
    const row = (r: string): string[] => {
      const c = cells(r);
      while (c.length < head.length) c.push('');
      return c;
    };
    return [`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(2).map((r) => `<tr>${row(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`, i];
  };

  function blocks(src: readonly string[]): string {
    const out: string[] = [];
    let i = 0;
    while (i < src.length) {
      const l = at(src, i);
      if (/^\s*$/u.test(l)) {
        i++;
        continue;
      }
      const heading = /^(#{1,4}) (.+)$/u.exec(l);
      if (heading !== null) {
        const n = Math.min(grp(heading, 1).length, 3);
        out.push(`<h${n}>${inline(grp(heading, 2).trim())}</h${n}>`);
        i++;
        continue;
      }
      const fence = FENCE.exec(l);
      if (fence !== null) {
        const [html, next] = fenced(src, i, fence);
        if (html !== '') out.push(html);
        i = next;
        continue;
      }
      if (/^> ?/u.test(l)) {
        const body: string[] = [];
        while (i < src.length && /^> ?/u.test(at(src, i))) body.push(at(src, i++).replace(/^> ?/u, ''));
        out.push(`<blockquote>${blocks(body)}</blockquote>`);
        continue;
      }
      const img = /^!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)\s*$/u.exec(l);
      if (img !== null) {
        out.push(image(grp(img, 1), grp(img, 2)));
        i++;
        continue;
      }
      if (/^---\s*$/u.test(l)) {
        out.push('<hr>');
        i++;
        continue;
      }
      if (/^\|.*\|\s*$/u.test(l)) {
        const [html, next] = tableBlock(src, i);
        if (html !== '') out.push(html);
        i = next;
        continue;
      }
      const mark = MARK.exec(l);
      if (mark !== null) {
        const [html, next] = listBlock(src, i, mark);
        out.push(html);
        i = next;
        continue;
      }
      const para: string[] = [];
      while (i < src.length && !isBreak(at(src, i))) para.push(at(src, i++).trim());
      if (para.length === 0) {
        para.push(l.trim());
        i++;
      }
      out.push(`<p>${para.map(inline).join('<br>\n')}</p>`);
    }
    return out.join('\n');
  }

  const h1 = lines.map((l, i) => (outside(i) && /^# /u.test(l) ? i : -1)).filter((i) => i >= 0);
  if (h1.length !== 1) errors.push(`${h1.length} "# " titles: write exactly one, the main news in one plain sentence`);
  const firstH1 = h1[0];
  const title = firstH1 === undefined ? '' : at(lines, firstH1).slice(2).trim();
  const firstText = lines.slice((firstH1 ?? 0) + 1).find((l) => l.trim() !== '');
  if (h1.length === 1 && (firstText === undefined || /^(#|```|~~~|\||!\[|>|\s*(?:[-*+]|\d+[.)]) )/u.test(firstText))) errors.push('the title must be followed by a plain paragraph: the whole story in a few sentences for someone who knows nothing');
  if (SECRET.test(md)) errors.push('the text holds what looks like a key, token or password: remove it, the page must never carry a secret');
  if (/\[\[|\{\{|\bTODO\b|\bTBD\b|<placeholder>/u.test(prose)) errors.push('a template leftover ([[, {{, TODO, TBD) in the text: finish or remove it');
  if (/<(script|style|iframe|object|embed)\b/iu.test(prose)) errors.push('raw HTML in the text: write Markdown, pictures go in ```svg blocks');
  if (chat === '') errors.push('the page must name the chat that made it: pass --chat "<this chat\'s title as in the sidebar>" or --chat-id <session id>');
  unknownChat(chat, true);

  // The fixed skeleton: chat bar, title, lead, the questions, the rest, then "Чем проверено" last whatever its place in the text.
  const h2s = lines.map((l, i) => (outside(i) && /^## /u.test(l) ? i : -1)).filter((i) => i >= 0);
  const pis = h2s.filter((i) => PROOF.test(at(lines, i)));
  const pi = pis[0];
  if (pis.length > 1) errors.push('two "## Чем проверено" sections: keep one, every check as a line of its list');
  if (pi === undefined) errors.push('no "## Чем проверено" section: every page ends with how each claim was checked, and says "не доказано" where it was not');
  const pEnd = pi === undefined ? undefined : (h2s.find((i) => i > pi) ?? lines.length);
  const keep = (i: number): boolean => i !== firstH1 && (pi === undefined || pEnd === undefined || i < pi || i >= pEnd);
  // The lead ends at the first other heading or the first question block, so text after the questions never rises above them.
  const firstAsk = lines.findIndex((l, i) => (FENCE.exec(l)?.[3] ?? '').toLowerCase() === 'ask' && !(i > 0 && inFence[i - 1] === true && !FENCE.test(at(lines, i - 1))));
  const firstH2 = Math.min(h2s.find((i) => i !== pi) ?? lines.length, firstAsk < 0 ? lines.length : firstAsk);
  const leadHtml = blocks(lines.filter((_l, i) => keep(i) && i < firstH2));
  const rest = blocks(lines.filter((_l, i) => keep(i) && i >= firstH2));
  let proofHtml = '';
  if (pi !== undefined && pEnd !== undefined) {
    let good = 0;
    let bad = 0;
    let checkable = 0;
    // Each item is judged by its own text only, up to its nested list, so a child line marks the child.
    const list = blocks(lines.slice(pi + 1, pEnd)).replace(/<li>((?:(?!<\/?li>|<[uo]l[ >])[\s\S])*)/gu, (m, own: string) => {
      if (UN.test(own)) {
        bad++;
        return `<li class="un" data-un="${UI.un}">${own}`;
      }
      good++;
      const plain = own.replace(/<[^>]+>/gu, ' ');
      if (CHECKABLE.test(own)) checkable++;
      // Owner, 2026-12-21 (see EMPTY_WHY): a bare «проверено» is the same dodge as a level with no why.
      if (tokens(plain).every((t) => VERDICT.has(t))) errors.push(`"## Чем проверено": the line «${plain.trim()}» says only that it was checked: name the command and its result, the file read, the page and width looked at, or the count`);
      return m;
    });
    if (good === 0 && bad === 0) errors.push('"## Чем проверено" has no list: one item per claim, how it was checked, «не доказано» where it was not');
    if (good > 0 && checkable === 0) errors.push('"## Чем проверено": no line names anything the reader could re-run or open: give at least one command in `code`, a file, a link or a number (a count, a width, a date)');
    // Folded at the bottom; its line still says how much is unproven, in red (red team, round 4: only that count is red).
    proofHtml = `<details class="proof"><summary>${UI.proofTitle} · ${UI.proven}: ${good} · <span${bad > 0 ? ' class="un-n"' : ''}>${UI.notProven}: ${bad}</span></summary>${list}</details>`;
  }
  const body = leadHtml + rest + proofHtml;
  const leadWords = words(leadHtml.replace(/<[^>]+>/gu, ' '));
  if (leadWords > 50) notes.push(`the part above the questions is ${leadWords} words: the owner reads the top in a minute, move the rest below`);
  const total = words(prose) + askWords;
  if (total > 1500) notes.push(`${total} words: long. Fine if it explains; cut whatever the reader would skip`);
  for (const p of body.match(/<p>[\s\S]*?<\/p>/gu) ?? []) {
    const n = p.split(/\s+/u).length;
    if (n > 130) notes.push(`a paragraph of ${n} words: split it where the thought turns`);
  }

  // Done work (every question keep-or-revert) and open choices are two kinds of page (kinds, above); no questions is a text.
  const kind = qn === 0 ? 'text' : kinds.open.length === 0 ? 'report' : 'decide';
  const label = kind === 'decide' ? 'Decide' : kind === 'report' ? 'Done' : 'Report';
  const doc = title.replace(/`/gu, '');
  const meta = { kind, title: label, doc, lead: leadHtml, notes: {}, poster: {}, dpr: Object.fromEntries(density), media: Object.fromEntries(media), ...(qn > 0 && options.voice ? { voice: options.voice } : {}) };
  // Inside a <script> the text must not hold "</" or "<!--": the page reads "<\/" and "<\!" back as the two characters.
  const inScript = (s: string): string => s.replace(/<([/!])/gu, '<\\$1');
  const html = pageHtml({
    lang: /[а-яё]/iu.test(doc) ? 'ru' : 'en',
    tab: `${esc(label)}: ${esc(doc)}`,
    kind,
    chat: esc(chat),
    account: esc(account),
    meta: jsonIn(meta),
    asks: asks.map((a) => inScript([`${TICKS}ask ${a.to}${a.acct === '' ? '' : ` | ${a.acct}`}`, ...a.lines, TICKS].join('\n'))),
    rest: `${rest}${proofHtml}`,
  });
  if (kinds.done.length > 0 && kinds.open.length > 0) errors.push(`questions ${kinds.done.join(', ')} report done work (keep or go back) and ${kinds.open.join(', ')} ask an open choice: two documents, a report «что сделано» and a decision page «что решить», each built on its own (FORMS.md)`);
  return { html, errors, notes, words: total, title, questions: qn, chats: asks.map((a) => a.to), kind };
}

const TICKS = '```';

// Windows refuses <>:"/\|?* in a file name, and a ":" silently makes an empty file with a hidden stream instead.
const BAD_NAME = new RegExp(`[<>:"/\\\\|?*${NUL}-${String.fromCharCode(31)}]+`, 'gu');
export const safeName = (name: string): string => {
  const clean = name.replace(BAD_NAME, ' - ').replace(/\s+/gu, ' ').replace(/^[\s.-]+|[\s.-]+$/gu, '').slice(0, 120);
  return clean === '' ? 'report' : clean;
};

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

interface Session {
  readonly id: string;
  readonly title: string;
  readonly account: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

// The Desktop app's session records, or none on a machine that has no Desktop app.
async function desktopSessions(): Promise<Session[]> {
  const spec = '../unfinished/chats.mts';
  try {
    const mod: unknown = await import(spec);
    const fn = isRecord(mod) ? mod['desktopSessions'] : undefined;
    if (typeof fn !== 'function') return [];
    const rows: unknown = Reflect.apply(fn, mod, []);
    return (Array.isArray(rows) ? rows as unknown[] : []).flatMap((r) => (isRecord(r) ? [{ id: text(r['id']), title: text(r['title']), account: text(r['account']) }] : []));
  } catch {
    return [];
  }
}

const entry = process.argv[1];
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(real(entry)).href) {
  const args = process.argv.slice(2);
  const flag = (k: string): string | undefined => {
    const i = args.indexOf(k);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  let chat = flag('--chat');
  let account = flag('--account');
  const chatId = flag('--chat-id');
  const [src, out] = args;
  if (src === undefined || src === '' || out === undefined || out === '') {
    console.error('usage: node report.mts <explain.md> <out.html> --chat "<this chat\'s sidebar title>" | --chat-id <session id> [--account <name>]');
    process.exit(2);
  }
  // The Desktop app's session records give each chat's sidebar title and account; a block's chat gets its account when its title is unique.
  const sessions = await desktopSessions();
  const me = chatId === undefined || chatId === '' ? undefined : sessions.find((s) => s.id === chatId);
  if (chat === undefined || chat === '') chat = me?.title ?? '';
  chat = chat.replace(STATUS_MARKS, '').trim();
  if (account === undefined || account === '') account = me?.account ?? '';
  if (chatId !== undefined && chatId !== '' && me === undefined) console.error(`NOTE no Desktop record for session ${chatId}: pass --chat "<title as in the sidebar>" and --account`);
  const accountOf = (title: string): string => {
    const found = [...new Set(sessions.filter((s) => s.title === title).map((s) => s.account))];
    return found.length === 1 ? found[0] ?? '' : '';
  };
  const source = readFileSync(src, 'utf8');
  if (/\.json$/iu.test(src) || /^\s*\{\s*"/u.test(source)) {
    console.error('ERROR the report skill changed: it now takes a Markdown explanation, not JSON. Re-read the skill\'s SKILL.md and write the text again from the facts.');
    process.exit(1);
  }
  const voice = await startVoice();
  const r = build(source, dirname(resolve(src)), { chat, account, accountOf, titles: sessions.map((s) => s.title), voice });
  for (const n of r.notes) console.error(`NOTE ${n}`);
  if (r.errors.length > 0) {
    for (const e of r.errors) console.error(`ERROR ${e}`);
    process.exit(1);
  }
  if (r.kind === 'decide' && voice === null && process.env['REPORT_VOICE'] !== 'off' && hasOxi()) {
    console.error('ERROR this page would have no microphone: OxiYapper is set up here, but its program was not found. Set OXIYAPPER_EXE to OxiYapper.exe and build again (REPORT_VOICE=off builds without it).');
    process.exit(1);
  }
  const dir = dirname(resolve(out));
  const ext = extname(out) === '' ? '.html' : extname(out);
  // On the Desktop a page that waits on a choice is «❓ <topic>»; finished work joins the chat's section of the day page (day.mts).
  const desk = onDesktop(out);
  if (desk && r.kind !== 'decide') {
    const day = await mergeDay(dir, chat, r.title, r.html, new Date(), projectOf(process.cwd()), voice);
    console.log(`wrote ${day} (section of ${chat}; ${r.words} words, about ${Math.max(1, Math.round(r.words / 180))} min to read)`);
    process.exit(0);
  }
  const topic = safeName(basename(out, extname(out)).replace(/^[✅❓]\s*/u, ''));
  const file = join(dir, `${desk ? ASK : ''}${topic}${ext}`);
  mkdirSync(dir, { recursive: true });
  // Write beside and rename, so a reader never opens a half-written page.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, r.html);
  renameSync(tmp, file);
  console.log(`wrote ${file} (${r.words} words, about ${Math.max(1, Math.round(r.words / 180))} min to read)`);
}
