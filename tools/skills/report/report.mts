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

export interface BuildOptions {
  readonly chat?: string | undefined;
  readonly account?: string | undefined;
  readonly accountOf?: ((title: string) => string) | undefined;
}

export interface BuildResult {
  readonly html: string;
  readonly errors: string[];
  readonly notes: string[];
  readonly words: number;
  readonly title: string;
  readonly questions: number;
  readonly chats: string[];
}

interface Mark {
  readonly n: number[];
  readonly t: string;
}

interface Marks {
  readonly box: Mark[];
  readonly dim: Mark[];
  readonly pad: Mark[];
  readonly gap: Mark[];
  dpr: number;
}

type Img = [string, string];

interface Sure {
  readonly lv: string;
  readonly word: string;
  readonly why: string;
}

interface Opt {
  readonly rec: boolean;
  readonly label: string;
  readonly what: string;
  readonly sure: Sure | null;
  readonly extra: string[];
  readonly shots: Img[];
}

/** One state of a question's change ("~ title"): its own pair or screen, with its lines. */
interface View {
  readonly title: string;
  readonly ctx: string[];
  readonly shots: Img[];
}

interface Question {
  readonly text: string;
  readonly ctx: string[];
  readonly shots: Img[];
  readonly opts: Opt[];
  readonly views: View[];
}

interface AskBlock {
  readonly to: string;
  acct: string;
  readonly intro: string[];
  readonly cards: string[];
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

interface Ui {
  readonly lang: string;
  readonly copy: string;
  readonly done: string;
  readonly sel: string;
  readonly from: string;
  readonly to: string;
  readonly acct: string;
  readonly rec: string;
  readonly sure: string;
  readonly taste: string;
  readonly proof: string;
  readonly proofTitle: string;
  readonly un: string;
  readonly none: string;
  readonly was: string;
  readonly became: string;
  readonly noBefore: string;
  readonly sum:(q: number, c: number) => string;
  readonly proofSum: (a: number, b: number) => [string, string];
}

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
const SURE = /^(высокая|средняя|низкая|вкус|high|medium|low|taste)(?!\p{L})[\s:—–-]*(.*)$/iu;
const LEVEL: Readonly<Record<string, string>> = { высокая: 'hi', high: 'hi', средняя: 'mid', medium: 'mid', низкая: 'lo', low: 'lo', вкус: 'taste', taste: 'taste' };
const MIME: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const KINDS = 'png, jpg, gif, webp, svg, mp4 or webm';
const video = (src: string): string => `<video controls muted loop playsinline preload="metadata" src="${src}"></video>`;
// A file path in the text a question shows: the owner reads what changed, never where (owner, 2026-12-02).
const PATH = /(?:^|[\s`(])(?:[\w.-]+\/)+[\w.-]+\.[a-z]{1,5}(?=$|[\s`),.;:])/iu;
const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)/u;
const MARK = /^(\s*)([-*+]|\d{1,3}[.)]) (.*)$/u;
const PROOF = /^##\s+(чем проверено|как доказано|как проверено|how it was checked|how it was proven)(?!\p{L})/iu;
const UN = /не доказано|не проверено|не подтверждено|not proven|not checked|unverified/iu;
// Common live-key shapes, code included; a report is read by others and kept on the Desktop.
const SECRET = /\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|[sr]k_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|\d{8,10}:AA[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[a-z][a-z0-9+]*:\/\/[^\s:/@]+:(?!\*+@)[^\s@/]{3,}@|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|\b(?:password|passwd|pwd)\s*[=:]\s*['"]?(?=[^\s'"]*[\d!@#$%^&_])[\x21-\x7e]{6,}/iu;

const plural = (n: number, one: string, few: string, many: string): string => {
  let form = many;
  if (n % 10 === 1 && n % 100 !== 11) form = one;
  else if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) form = few;
  return `${n} ${form}`;
};

const UI_RU: Ui = {
  lang: 'ru', copy: 'Копировать', done: 'Скопировано', sel: 'Выделено, нажми Ctrl+C', from: 'Страницу сделал чат', to: 'Ответ в чат', acct: 'аккаунт',
  rec: 'рекомендую', sure: 'Уверенность:', taste: 'Дело вкуса, решаешь ты', proof: 'Чем проверено и как доказано', proofTitle: 'Чем проверено', un: 'не доказано', none: 'От тебя ничего не нужно: вопросов на этой странице нет.',
  was: 'Было', became: 'Стало', noBefore: 'Снимка «как было» нет',
  sum: (q, c) => `<b>Нужно от тебя: ${plural(q, 'ответ', 'ответа', 'ответов')}${c > 1 ? ` в ${c} чат${c % 10 === 1 && c % 100 !== 11 ? 'е' : 'ах'}` : ''}.</b> Нажми вариант в каждой карточке; выбор сохраняется сам. ${c > 1 ? 'У каждого чата своя кнопка «Скопировать ответы» в конце его блока: вставь текст в этот чат, он продолжит работу сам.' : 'Затем «Скопировать ответы» в конце блока: вставь текст в этот чат, он продолжит работу сам.'}`,
  proofSum: (a, b) => [`Доказано: ${a}.`, `Не доказано: ${b}.`],
};

const UI_EN: Ui = {
  lang: 'en', copy: 'Copy', done: 'Copied', sel: 'Selected, press Ctrl+C', from: 'Page made by the chat', to: 'Answers go to the chat', acct: 'account',
  rec: 'recommended', sure: 'Confidence:', taste: 'A taste call, yours to make', proof: 'How it was checked and proven', proofTitle: 'How it was checked', un: 'not proven', none: 'Nothing needed from you: this page asks no questions.',
  was: 'Before', became: 'After', noBefore: 'No "before" shot',
  sum: (q, c) => `<b>Needed from you: ${q} answer${q === 1 ? '' : 's'}${c > 1 ? ` for ${c} chats` : ''}.</b> Press an option on each card; picks save themselves. ${c > 1 ? 'Each chat has its own "Copy answers" at the end of its block: paste the text into that chat and it carries on.' : 'Then "Copy answers" at the end of the block: paste the text into that chat and it carries on.'}`,
  proofSum: (a, b) => [`Proven: ${a}.`, `Not proven: ${b}.`],
};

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

// A rounded rectangle path, the corner radius never past half a side.
const rr = (a: number, b: number, c: number, d: number, radius: number): string => {
  const r = Math.max(0, Math.min(radius, (c - a) / 2, (d - b) / 2));
  return `M${a + r} ${b}H${c - r}Q${c} ${b} ${c} ${b + r}V${d - r}Q${c} ${d} ${c - r} ${d}H${a + r}Q${a} ${d} ${a} ${d - r}V${b + r}Q${a} ${b} ${a + r} ${b}Z`;
};
const pct = (v: number, total: number): string => `${((v / total) * 100).toFixed(2)}%`;
const corners = (m: Mark): [number, number, number, number] => [m.n[0] ?? 0, m.n[1] ?? 0, m.n[2] ?? 0, m.n[3] ?? 0];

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

// The length of the whitespace a line starts with.
const lead = (s: string): number => /^\s*/u.exec(s)?.[0].length ?? 0;

// chat: the sidebar title of the chat that made the page; account: its Desktop account; accountOf(title): the account of
// another chat a block names, '' when unknown (several devices can feed one machine, so the owner needs both to paste).
export function build(md: string, baseDir = '.', options: BuildOptions = {}): BuildResult {
  const chat = options.chat ?? '';
  const account = options.account ?? '';
  const accountOf = options.accountOf ?? ((): string => '');
  const errors: string[] = [];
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

  // The page speaks the text's language: Russian when Cyrillic letters outnumber Latin ones.
  const cyr = (prose.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const lat = (prose.match(/[A-Za-z]/gu) ?? []).length;
  const ui = cyr >= lat ? UI_RU : UI_EN;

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

  /* A small live scene as a screen (a 3D model, an animation): its own HTML file, inlined into a frame that runs scripts
     but has no origin (it cannot reach the page, its storage or the answers) and no network (its CSP allows only what is
     inline or a data: URL). #w=640&h=360 is its CSS size (default 640x360); the shell scales it like a live frame. */
  const scene = (alt: string, ref: string): string => {
    const [path = '', frag = ''] = ref.split('#');
    const file = resolve(baseDir, tryDecode(decodeURI, path.trim()));
    if (!existsSync(file)) {
      errors.push(`scene "${path}" not found (paths are relative to the .md file)`);
      return '';
    }
    const w = Number(/(?:^|&)w=(\d+)/u.exec(frag)?.[1] ?? 640);
    const h = Number(/(?:^|&)h=(\d+)/u.exec(frag)?.[1] ?? 360);
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; font-src data:">';
    const head = `<!doctype html><meta charset="utf-8">${csp}<meta name="color-scheme" content="dark"><style>html{color-scheme:dark;background:#0a0e13;color:#e9eef3;font:16px/1.5 system-ui,sans-serif}body{margin:0;overflow:hidden}</style>`;
    const cap = alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`;
    return `<figure class="ak-shot">${cap}<div class="ak-frame ak-scene" style="width:${w}px"><iframe sandbox="allow-scripts" title="${esc(alt)}" width="${w}" height="${h}" srcdoc="${esc(head + readFileSync(file, 'utf8'))}"></iframe><span class="ak-scene-hit"></span></div></figure>`;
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

  // A shot inside a question: ![caption](a.png#box=x1,y1,x2,y2:label;…&dim=x1,y1,x2,y2:16 px;…) in image pixels of a PNG
  // (its size is in the header). box frames a changed spot; dim is a ruler with its size written on it (vertical when
  // x1=x2, horizontal when y1=y2), with dashed level lines back to the first box. dpr=2 says the shot was taken at 2x.
  const marksOf = (path: string, frag: string): Marks => {
    const out: Marks = { box: [], dim: [], pad: [], gap: [], dpr: 0 };
    for (const part of frag.split('&').filter(Boolean)) {
      const eq = part.indexOf('=');
      const key = part.slice(0, eq);
      const val = part.slice(eq + 1);
      if (key === 'dpr') {
        out.dpr = Number(val);
        if (!(out.dpr >= 1 && out.dpr <= 4)) errors.push(`shot "${path}": dpr=${val}: the shot's device pixel ratio, 1 to 4`);
        continue;
      }
      if (key !== 'box' && key !== 'dim' && key !== 'pad' && key !== 'gap') {
        errors.push(`shot "${path}": unknown mark "${part.slice(0, 20)}", write #box=…&dim=…&pad=…&gap=…&dpr=2`);
        continue;
      }
      for (const it of val.split(';').filter((x) => x.trim() !== '')) {
        const c = it.indexOf(':');
        const t = c < 0 ? '' : tryDecode(decodeURIComponent, it.slice(c + 1).trim());
        out[key].push({ n: (c < 0 ? it : it.slice(0, c)).split(',').map(Number), t });
      }
    }
    return out;
  };

  // The overlay of a shot: a dashed box on each changed spot, a numbered pin on the corner of each box that says
  // something (its words become chip n under the shot, as on the mockup pages), and the rulers with their sizes.
  // pad and gap: Figma-style hatched areas (a padding, the space between two elements) with their size written inside:
  // the label, or the area's thickness in CSS pixels (the PNG's pixels over its density).
  const areas = (list: readonly Mark[], cls: string, w: number, h: number, d: number): string => list.map((m) => {
    const [a, b, c, e] = corners(m);
    const thick = Math.min(c - a, e - b) / d;
    const t = m.t === '' ? `${Math.round(thick)} px` : m.t;
    // A band too small for its label carries the label outside, beside it (compare.js picks the side), never over what it measures.
    return `<i class="${cls}${(c - a) / d < 40 || (e - b) / d < 18 ? ' mk-out' : ''}" style="left:${pct(a, w)};top:${pct(b, h)};width:${pct(c - a, w)};height:${pct(e - b, h)}"><b>${inline(t)}</b></i>`;
  }).join('');
  // grow: how far a box is drawn outside its spot, in the picture's pixels, so its line never sits on the content.
  const overlay = (boxes: readonly Mark[], dims: readonly Mark[], w: number, h: number, extra = '', grow = 0): { html: string; notes: string[] } => {
    // Geometry is in image pixels; s keeps the corners and ticks the same on screen for a 2x shot.
    const s = Math.max(1, w / 1000);
    const two = (p: string, cls = ''): string => `<path class="h${cls}" d="${p}"/><path${cls === '' ? '' : ` class="${cls.trim()}"`} d="${p}"/>`;
    let svg = '';
    let labs = '';
    const said: string[] = [];
    boxes.forEach((box, i) => {
      const [a0, b0, c0, d0] = corners(box);
      const [a, b, c, d] = [Math.max(0, a0 - grow), Math.max(0, b0 - grow), Math.min(w, c0 + grow), Math.min(h, d0 + grow)];
      const p = rr(a, b, c, d, 8 * s);
      // The halo path says its box, so compare.js can give it the picture's own lightness there.
      svg += `<path class="h bx" data-box="${a},${b},${c},${d}" d="${p}"/><path class="bx" d="${p}"/>`;
      if (box.t !== '') {
        // A label that opens with its own pin number («1 фото профиля») would read «1» «1 фото профиля» on the chip.
        const own = /^(\d+)[\s.):—–-]+(?=\S)/u.exec(box.t);
        said.push(own !== null && own[1] === String(said.length + 1) ? box.t.slice(own[0].length) : box.t);
        labs += `<span class="mk-pin" data-b="${i}" style="left:${pct(c, w)};top:${pct(b, h)}">${said.length}</span>`;
      }
    });
    const first = boxes[0];
    const bx = first === undefined ? undefined : corners(first);
    for (const dim of dims) {
      const [a, b, c, d] = corners(dim);
      const v = a === c;
      const tick = 6 * s;
      if (bx !== undefined) {
        let level: string;
        if (v) level = a > bx[0] ? `M${bx[0]} ${b}H${a}M${bx[0]} ${d}H${a}` : `M${a} ${b}H${bx[2]}M${a} ${d}H${bx[2]}`;
        else level = b > bx[1] ? `M${a} ${bx[1]}V${b}M${c} ${bx[1]}V${d}` : `M${a} ${b}V${bx[3]}M${c} ${d}V${bx[3]}`;
        svg += `<path class="lv" d="${level}"/>`;
      }
      svg += two(v ? `M${a} ${b}V${d}M${a - tick} ${b}H${a + tick}M${a - tick} ${d}H${a + tick}` : `M${a} ${b}H${c}M${a} ${b - tick}V${b + tick}M${c} ${d - tick}V${d + tick}`);
      labs += `<span class="ak-lab ${v ? 'ak-lab-v' : 'ak-lab-h'}" style="left:${pct(v ? a : (a + c) / 2, w)};top:${pct(v ? (b + d) / 2 : b, h)}">${inline(dim.t)}</span>`;
    }
    return { html: `<div class="ak-mk">${extra}<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>${labs}</div>`, notes: said };
  };

  interface Shot {
    readonly html: string;
    readonly notes: string[];
  }
  const NONE: Shot = { html: '', notes: [] };
  // A shot in a question: the picture (or video) with its marks; notes are the box labels, the chips under it.
  const shot = (alt: string, ref: string): Shot => {
    if (isChart(ref)) return { html: chart(alt, ref, 'ak-shot rp-chartfig'), notes: [] };
    if (/\.html?$/iu.test(ref.split('#')[0] ?? '')) return { html: scene(alt, ref), notes: [] };
    const parts = ref.split('#');
    const path = at(parts, 0);
    const { box: boxes, dim: dims, pad: pads, gap: gaps, dpr } = marksOf(path, parts.slice(1).join('#'));
    const rel = tryDecode(decodeURI, path.trim());
    const file = resolve(baseDir, rel);
    const mime = MIME[extname(file).toLowerCase()];
    if (mime === undefined || !existsSync(file)) {
      errors.push(`shot "${path}": ${mime === undefined ? `use ${KINDS}` : 'not found (paths are relative to the .md file)'}`);
      return NONE;
    }
    const buf = readFileSync(file);
    const src = `data:${mime};base64,${buf.toString('base64')}`;
    const cap = alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`;
    if (mime.startsWith('video/')) {
      if (boxes.length + dims.length + pads.length + gaps.length > 0) errors.push(`shot "${path}": a #box or #dim mark needs a PNG`);
      return { html: `<figure class="ak-shot">${cap}<div class="ak-frame ak-vid">${video(src)}</div></figure>`, notes: [] };
    }
    const png = mime === 'image/png' && buf.length >= 24;
    // A PNG says its size in its header: the page knows each picture's box before it loads, so nothing jumps.
    const w = png ? buf.readUInt32BE(16) : 0;
    const h = png ? buf.readUInt32BE(20) : 0;
    let mk: Shot = NONE;
    if (boxes.length + dims.length + pads.length + gaps.length > 0) {
      if (!png) {
        errors.push(`shot "${path}": a #box or #dim mark needs a PNG`);
        return NONE;
      }
      const inside = (m: Mark): boolean => m.n.length === 4 && m.n.every((v) => Number.isFinite(v) && v >= 0) && corners(m)[2] <= w && corners(m)[3] <= h;
      const flat = (b: Mark): boolean => !inside(b) || corners(b)[0] >= corners(b)[2] || corners(b)[1] >= corners(b)[3];
      if (boxes.some(flat)) {
        errors.push(`shot "${path}": #box=x1,y1,x2,y2 in pixels inside ${w}x${h}`);
        return NONE;
      }
      if ([...pads, ...gaps].some(flat)) {
        errors.push(`shot "${path}": #pad= and #gap= take x1,y1,x2,y2 in pixels inside ${w}x${h}`);
        return NONE;
      }
      if (dims.some((x) => !inside(x) || (corners(x)[0] === corners(x)[2]) === (corners(x)[1] === corners(x)[3]))) {
        errors.push(`shot "${path}": #dim=x1,y1,x2,y2 inside ${w}x${h}, either x1=x2 (vertical) or y1=y2 (horizontal)`);
        return NONE;
      }
      if (dims.some((x) => x.t === '')) {
        errors.push(`shot "${path}": a #dim ruler says its size after a colon, e.g. dim=432,154,432,170:16 px`);
        return NONE;
      }
      const d = densityOf(buf, rel, dpr);
      mk = overlay(boxes, dims, w, h, areas(pads, 'ak-pad', w, h, d) + areas(gaps, 'ak-gap', w, h, d), Math.round(5 * d));
    }
    // The picture's box is its CSS size (half its pixels for a 2x shot); the marks stay in its pixels.
    const css = png ? cssSize(buf, rel, dpr) : null;
    const size = css === null ? '' : ` width="${css[0]}" height="${css[1]}"`;
    const width = css === null ? '' : ` style="width:${css[0]}px"`;
    return { html: `<figure class="ak-shot">${cap}<div class="ak-frame"${width}><img src="${src}"${size} alt="${esc(alt)}">${mk.html}</div></figure>`, notes: mk.notes };
  };
  const chips = (said: readonly string[]): string => (said.length > 0 ? `<ol class="dv-notes">${said.map((t, i) => `<li title="${esc(t)}"><b>${i + 1}</b>${esc(t)}</li>`).join('')}</ol>` : '');
  const shots = (list: readonly Img[]): string => (list.length > 0 ? `<div class="ak-shots">${list.map(([a, p]) => {
    const s = shot(a, p);
    return s.html + chips(s.notes);
  }).join('')}</div>` : '');

  // The options of one question block: "* label | what changes | level: why" or "- label ...", the * marks the recommended one.
  const optionOf = (m: RegExpExecArray): Opt => {
    const f = splitOutside(grp(m, 2), '|', false).map((s) => s.trim().replace(/\\\|/gu, '|'));
    if (f.length > 3) errors.push(`option "${f[0]}": write "label | what changes | level: why", a | inside text goes in \`code\``);
    const third = f[2] ?? '';
    const s = third === '' ? null : SURE.exec(third);
    if (third !== '' && s === null) errors.push(`option "${f[0]}": the third part says how sure: высокая / средняя / низкая (вкус when it is a taste call; high / medium / low / taste), then why`);
    const word = s === null ? '' : grp(s, 1).toLowerCase();
    const lv = LEVEL[word] ?? '';
    // A reason the printed line already says («вкус: решаешь ты» under «Дело вкуса, решаешь ты») is dropped, not said twice.
    const fold = (t: string): string => t.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
    const why = s === null ? '' : grp(s, 2);
    const said = fold(lv === 'taste' ? ui.taste : `${ui.sure} ${word}`);
    return { rec: grp(m, 1) === '*', label: at(f, 0), what: f[1] ?? '', sure: s === null ? null : { lv, word, why: ` ${said} `.includes(` ${fold(why)} `) ? '' : why }, extra: [], shots: [] };
  };

  // The lines of an ask block, sorted into the intro, questions, their context, shots and options.
  const questionsOf = (blockLines: readonly string[]): { intro: string[]; qs: Question[] } => {
    const intro: string[] = [];
    const qs: Question[] = [];
    let q: Question | null = null;
    let o: Opt | null = null;
    let v: View | null = null;
    for (const raw of blockLines) {
      if (raw.trim() === '') continue;
      const ind = /^\s/u.test(raw);
      const l = raw.trim();
      if (!ind && l.startsWith('? ')) {
        q = { text: l.slice(2).trim(), ctx: [], shots: [], opts: [], views: [] };
        qs.push(q);
        o = null;
        v = null;
        continue;
      }
      if (q === null) {
        intro.push(l);
        continue;
      }
      if (!ind && o === null && l.startsWith('~ ')) {
        v = { title: l.slice(2).trim(), ctx: [], shots: [] };
        q.views.push(v);
        continue;
      }
      const m = ind ? null : /^([*-])\s+(.+)$/u.exec(l);
      if (m !== null) {
        o = optionOf(m);
        q.opts.push(o);
        continue;
      }
      const imgs = [...l.matchAll(IMG)].map((x): Img => [x[1] ?? '', x[2] ?? '']);
      const rest = l.replace(IMG, '').trim();
      if (ind && o !== null) {
        o.shots.push(...imgs);
        if (rest !== '') o.extra.push(rest);
        continue;
      }
      if (o === null) {
        (v ?? q).shots.push(...imgs);
        if (rest !== '') (v ?? q).ctx.push(rest);
        continue;
      }
      errors.push(`question "${q.text}": the line "${l}" comes after its options; indent it under an option or start a new "? " question`);
    }
    return { intro, qs };
  };

  const sureOf = (y: Opt): string => {
    if (y.sure === null) return '';
    const why = y.sure.why === '' ? '' : `${y.sure.why.startsWith('(') ? ' ' : ': '}${inline(y.sure.why)}`;
    return `<span>${y.sure.lv === 'taste' ? ui.taste : `${ui.sure} ${esc(y.sure.word)}`}</span>${why}`;
  };
  const optionCard = (y: Opt): string => {
    const recTag = y.rec ? `<span class="ak-rec">${ui.rec}</span>` : '';
    const what = y.what === '' ? '' : `<p>${inline(y.what)}</p>`;
    const extra = y.extra.map((e) => `<p>${inline(e)}</p>`).join('');
    const sure = y.sure === null ? '' : `<p class="ak-sure ${y.sure.lv}">${sureOf(y)}</p>`;
    return `<div class="ak-opt" data-v="${esc(y.label)}"${y.rec ? ' data-rec' : ''}><div class="ak-opt-h"><b>${inline(y.label)}</b>${recTag}</div>${what}${extra}${sure}${shots(y.shots.filter(isShot))}</div>`;
  };

  // A question with pictures to compare becomes the halves of compare.js: the question's own shot is "now" (kept by the
  // first option without a shot), each option's shot is its own screen; two question shots and no option shots are
  // before and after, the first option keeping the after. One screen alone says the "before" is missing, and why when a
  // "![why](-)" stands for it. Returns '' for a question that has nothing to compare.
  const isShot = (i: Img): boolean => i[1].trim() !== '-';
  const compare = (x: Question, n: number): string => {
    // A chart is no screen: it goes under the halves of the block (compare.js puts it above the picks).
    const charts = x.shots.filter((i) => isChart(i[1]));
    const own = x.shots.filter((i) => isShot(i) && !isChart(i[1]));
    const gap = x.shots.find((i) => !isShot(i));
    const shown = x.opts.filter((o) => o.shots.some(isShot));
    if (shown.length === 0 && own.length < 2) return '';
    const bare = x.opts.filter((o) => !o.shots.some(isShot));
    const panes: { key: string; img: Img; opt: Opt | undefined }[] = [];
    let letter = 0;
    const next = (): string => String.fromCharCode(65 + letter++);
    const [first, second] = own;
    // Two question shots of a two-option question: the before half picks the other option (owner, 2026-12-04: it was
    // «Для сравнения», a 14 px caption with no button).
    if (first !== undefined) panes.push({ key: 'now', img: first, opt: shown.length > 0 ? bare[0] : second !== undefined && x.opts.length === 2 ? x.opts[1] : undefined });
    if (shown.length === 0 && second !== undefined) panes.push({ key: next(), img: second, opt: x.opts[0] });
    for (const o of shown) panes.push({ key: next(), img: o.shots.find(isShot) ?? ['', ''], opt: o });
    const left = [...own.slice(shown.length === 0 ? 2 : 1), ...shown.flatMap((o) => o.shots.filter(isShot).slice(1))];
    if (left.length > 0) notes.push(`question ${n}: ${left.map((i) => `"${i[1]}"`).join(', ')} not shown: a question compares its own shot and one shot per option`);
    // A pair whose two shots carry the same labels shows the chips once, under the second (owner, round 2: nothing twice).
    const drawn = panes.map((p) => shot(p.img[0], p.img[1]));
    const once = drawn.length === 2 && drawn[0]?.notes.length !== 0 && drawn[0]?.notes.join('\n') === drawn[1]?.notes.join('\n');
    // Two question shots of a question with more than two options: the before half picks nothing (data-ak=""), the
    // options it does not show stand as buttons under the halves, so no «Для сравнения» caption either.
    const pickless = shown.length === 0 && second !== undefined && x.opts.length !== 2;
    const pane = (p: { key: string; img: Img; opt: Opt | undefined }, i: number): string => {
      const made = drawn[i] ?? NONE;
      const s = once ? { html: made.html, notes: [] } : made;
      const o = p.opt;
      // An option's screen captioned with its letter alone («A») is headed by the option's name: the switch read «A A», «B B»
      // (owner, 2026-12-09: the round-2 mockups were harder to pick from than the approved ones).
      const title = p.img[0] === '' || (o !== undefined && p.img[0].trim().length <= 2) ? (o?.label ?? (p.key === 'now' ? ui.was : ui.became)) : p.img[0];
      const attrs = `data-dv-opt="${p.key}" data-title="${esc(title.replace(/[`*]/gu, ''))}"${o === undefined ? (p.key === 'now' && pickless ? ' data-ak=""' : '') : ` data-ak="${esc(o.label)}" data-pick="${esc(o.label.replace(/[`*]/gu, ''))}"`}`;
      // A before/after pair says nothing but the screens: what each button does and how sure the chat is go on the
      // button's hover; «рекомендую» shows only when the chat recommends going back (red team: on every block it was noise).
      const pair = panes.length <= 2;
      const line = o === undefined || o.what === '' || pair ? '' : `<p class="dv-line">${inline(o.what)}</p>`;
      let sure = '';
      if (o !== undefined && !pair && (o.sure !== null || o.rec)) sure = `<p class="dv-sure ak-sure ${o.sure?.lv ?? ''}">${o.rec ? `<b class="ak-rec">${ui.rec}</b> ` : ''}${sureOf(o)}</p>`;
      const sureText = o === undefined || o.sure === null ? '' : `${o.sure.lv === 'taste' ? ui.taste : `${ui.sure} ${o.sure.word}`}${o.sure.why === '' ? '' : `: ${o.sure.why}`}`;
      const hint = o === undefined ? '' : [o.what, sureText].filter((t) => t !== '').join(' · ').replace(/[`*]/gu, '');
      const notesHtml = s.notes.length > 0 ? `<ol class="dv-notes">${s.notes.map((t) => `<li data-short="${esc(t)}">${esc(t)}</li>`).join('')}</ol>` : '';
      // data-keep: the screen of a before/after pair that keeps the change (ask.js: «Оставить всё как стало»).
      return `<section class="dv-opt" ${attrs}${pair && p.key !== 'now' ? ' data-keep' : ''}${pair && hint !== '' ? ` data-hint="${esc(hint)}"` : ''}${pair && o?.rec === true && p.key === 'now' ? ` data-rec="${ui.rec}"` : ''}>${line}${s.html}${notesHtml}${sure}</section>`;
    };
    const lone = panes.length === 1 ? `<p class="dv-nobefore">${ui.noBefore}${gap === undefined || gap[0] === '' ? '' : `: ${inline(gap[0])}`}</p>` : '';
    // The same labels on both shots: one row of chips under both halves (compare.js keeps it in swipe too).
    const shared = once ? `<ol class="dv-notes dv-shared">${(drawn[1]?.notes ?? []).map((t) => `<li data-short="${esc(t)}">${esc(t)}</li>`).join('')}</ol>` : '';
    const under = charts.map(([a, p]) => chart(a, p, 'dv-chart rp-chartfig')).join('');
    return `${lone}<div class="dv" data-dv>${panes.map(pane).join('')}${shared}${under}</div>`;
  };

  /* Which option a view's screen shows, by its caption: an option's label (or its start before «:», or a phrase only that
     label holds), 'now' for today («Сейчас», «Как сейчас», «Было»), null for a state that names no option («Сверху»). */
  const NOW = /^(?:как сейчас|сейчас|было|today|now|before)(?![\p{L}\d])/iu;
  const norm = (s: string): string => s.replace(/[`*«»"]/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
  const showsOf = (cap: string, opts: readonly Opt[]): Opt | 'now' | null => {
    const c = norm(cap);
    if (c === '') return null;
    const exact = opts.find((o) => norm(o.label) === c);
    if (exact !== undefined) return exact;
    if (NOW.test(c)) return 'now';
    const near = opts.filter((o) => norm(o.label).startsWith(`${c}:`) || (c.length >= 4 && norm(o.label).includes(c)));
    return near.length === 1 ? (near[0] ?? null) : null;
  };
  const namesOpt = (cap: string, opts: readonly Opt[]): boolean => { const s = showsOf(cap, opts); return s !== null && s !== 'now'; };
  // The option that keeps today («Оставить как сейчас», «Вернуть как было»): today's screen picks it.
  const keepOf = (opts: readonly Opt[]): Opt | undefined => opts.find((o) => /как сейчас|как было|как есть|вернуть/iu.test(o.label));
  /* One question compares one pair (owner, 2026-12-09, on two «~» views that each paired other options over one row of four
     picks: «Тут получается 2 вопроса и варианты ответа, где можно выбрать только один вариант ответа. Нелогично»). Views
     whose screens pair different options are one comparison of all of them: when every screen names an option once, the
     screens go onto their options (each half gets the switch over all of them, the pick under it); otherwise an ERROR. */
  const oneComparison = (x: Question, n: number): Question => {
    const idOf = (sh: Img): string => {
      const s = showsOf(sh[0], x.opts);
      return s === 'now' ? 'now' : s === null ? `«${norm(sh[0])}»` : s.label;
    };
    // A view is a comparison of options when one of its screens names an option; «Было | Стало» or «Снимок | Сцена» are
    // states of one change.
    const pairs = new Set<string>();
    for (const vw of x.views) {
      const media = vw.shots.filter((sh) => isShot(sh) && !isChart(sh[1]));
      const ids = new Set(media.map(idOf));
      if (ids.size > 1 && media.some((sh) => namesOpt(sh[0], x.opts))) pairs.add([...ids].sort().join(' | '));
    }
    if (pairs.size < 2) return x;
    const media = x.views.flatMap((vw) => vw.shots.filter((sh) => isShot(sh) && !isChart(sh[1])));
    const shows = media.map((sh) => showsOf(sh[0], x.opts));
    const nows = media.filter((_sh, i) => shows[i] === 'now');
    const optsShown = shows.filter((s): s is Opt => s !== null && s !== 'now');
    if (shows.includes(null) || nows.length > 1 || new Set(optsShown).size !== optsShown.length) {
      errors.push(`question ${n}: its "~" views compare ${pairs.size} different pairs (${[...pairs].join('; ')}); one question compares one pair: give every view the same screens (three or more in a view get a switch over each half), or caption each screen with its option's name once so the halves switch between them`);
      return x;
    }
    const charts = x.views.flatMap((vw) => vw.shots.filter((sh) => isChart(sh[1])));
    return {
      text: x.text,
      ctx: [...x.ctx, ...x.views.flatMap((vw) => vw.ctx)],
      shots: [...nows, ...charts],
      opts: x.opts.map((o) => ({ ...o, shots: media.filter((_sh, i) => shows[i] === o) })),
      views: [],
    };
  };

  /* "~ title" views (owner, 2026-12-03: «это выглядит как 2 разных тейка, а по факту должно быть одним тейком»): every state of
     one change lives in its question's block, one after another with its step caption: a pair (shots, clips, GIFs, scenes),
     or one screen (a clip, a chart, a scene), charts under their view. The picks stand once, under the last view. */
  const viewsOf = (x: Question, n: number): string => {
    if (x.shots.some(isShot) || x.opts.some((y) => y.shots.some(isShot))) errors.push(`question ${n}: with "~" views every shot goes under a view, none on the question or an option`);
    const keep = keepOf(x.opts);
    // When any view names an option, a last view that names none shows states, not options: no pick under its screens.
    const anyNamed = x.views.some((vw) => vw.shots.some((sh) => namesOpt(sh[0], x.opts)));
    const hintOf = (o: Opt): string => [o.what, o.sure === null ? '' : `${o.sure.lv === 'taste' ? ui.taste : `${ui.sure} ${o.sure.word}`}${o.sure.why === '' ? '' : `: ${o.sure.why}`}`].filter((t) => t !== '').join(' · ').replace(/[`*]/gu, '');
    const many = x.views.length > 1;
    const items = x.views.map((vw, i) => {
      const last = i === x.views.length - 1;
      const media = vw.shots.filter((sh) => isShot(sh) && !isChart(sh[1]));
      const charts = vw.shots.filter((sh) => isChart(sh[1]));
      const screens = media.length > 0 ? media : charts.slice(0, 1);
      const under = (media.length > 0 ? charts : charts.slice(1)).map(([a, p]) => chart(a, p, 'dv-chart rp-chartfig')).join('');
      if (screens.length === 0) errors.push(`question ${n}, view "${vw.title}": nothing to show; give it a shot, a clip, a chart or a scene`);
      const pair = screens.length === 2;
      // A screen whose caption names an option is that option's: its pick stands under it, whatever its place in the
      // view; a view that names none keeps the before/after mapping (the first screen today, the second the change).
      const shows = screens.map((sh) => showsOf(sh[0], x.opts));
      const named = shows.map((s) => (s === 'now' ? keep : (s ?? undefined)));
      const allNamed = named.every((o) => o !== undefined) && new Set(named).size === named.length;
      const sections = screens.map((sh, j) => {
        const key = j === 0 ? 'now' : String.fromCharCode(64 + j);
        const title = sh[0] === '' ? (pair ? (j === 0 ? ui.was : ui.became) : vw.title) : sh[0];
        const o = last ? (allNamed ? named[j] : pair && !anyNamed ? (j === 0 ? (x.opts.length === 2 ? x.opts[1] : undefined) : x.opts[0]) : undefined) : undefined;
        const ak = o === undefined ? (last ? ' data-ak=""' : '') : ` data-ak="${esc(o.label)}" data-pick="${esc(o.label.replace(/[`*]/gu, ''))}"`;
        const hint = o === undefined ? '' : hintOf(o);
        const s = shows[j];
        // data-shows: which option this screen is (check.mts counts the comparisons of a block by it); '' for a state.
        const showsAttr = ` data-shows="${s === 'now' ? 'now' : esc(s?.label.replace(/[`*]/gu, '') ?? '')}"`;
        const d = isChart(sh[1]) ? { html: chart(sh[0], sh[1], 'ak-shot rp-chartfig'), notes: [] } : shot(sh[0], sh[1]);
        const chipList = d.notes.length > 0 ? `<ol class="dv-notes">${d.notes.map((t) => `<li data-short="${esc(t)}">${esc(t)}</li>`).join('')}</ol>` : '';
        return `<section class="dv-opt" data-dv-opt="${key}" data-title="${esc(title.replace(/[`*]/gu, ''))}"${showsAttr}${ak}${last && pair && key !== 'now' ? ' data-keep' : ''}${hint === '' ? '' : ` data-hint="${esc(hint)}"`}>${d.html}${chipList}</section>`;
      }).join('');
      const head = `<h4 class="dv-vt">${many ? `<span class="dv-vn">${i + 1}/${x.views.length}</span>` : ''}<span>${inline(vw.title)}</span></h4>${vw.ctx.map((c) => `<p class="dv-vc">${inline(c)}</p>`).join('')}`;
      return `<section class="dv-view">${head}<div class="dv" data-dv${last ? '' : ' data-dv-nopick'}>${sections}${under}</div></section>`;
    });
    return `<div class="dv-views">${items.join('')}</div>`;
  };

  // ```ask <chat name as in the sidebar>: the chat's questions as cards. Lines before the first "? " are the block's intro;
  // "? question", then context lines and its shots; "* label | what changes | level: why" (the * marks the recommended one)
  // or "- label | what changes | level: why"; lines indented under an option add text or shots to it.
  const ask = (info: string, blockLines: readonly string[]): void => {
    const [named = '', acctNamed = ''] = splitOutside(info, '|', false).map((s) => s.trim());
    const to = named === '' ? chat : named;
    const acct = [acctNamed, to === chat ? account : accountOf(to)].find((x) => x !== '') ?? '';
    if (to === '') errors.push('an ```ask block needs the chat its answers go to: ```ask <title as in the sidebar>, or pass --chat');
    askWords += words(blockLines.join(' '));
    const { intro, qs } = questionsOf(blockLines);
    if (qs.length === 0) errors.push('an ```ask block has no "? " question');
    const cards = qs.map((x0) => {
      const n = ++qn;
      const x = x0.views.length > 1 ? oneComparison(x0, n) : x0;
      const keepOrRevert = x.opts.some((y) => /^(?:вернуть|откатить|revert|roll back)/iu.test(norm(y.label)));
      (keepOrRevert ? kinds.done : kinds.open).push(n);
      /* A look the chat decided is 2-3 variants, today's one of them, each its own file; keep-or-revert is for a pure fix
         (owner, 2026-12-09: «в чём проблема была именно создать несколько вариантов интерфейса, чтобы я выбрал лучший?»).
         Told apart by the words: a question about a look whose lines name nothing broken. */
      const said = [x.text, ...x.ctx, ...x.views.flatMap((vw) => [vw.title, ...vw.ctx])].join(' ');
      const look = /(?<![\p{L}])(?:внешн\p{L}* вид|как выгляд|выглядит|дизайн|цвет|шрифт|оформлени|стил[ьяеи]|расклад|макет|look|layout|design|colou?r|font)/iu;
      const broken = /(?<![\p{L}])(?:ошибк|баг|исправ|почин|сломан|не работа|прыга|прыжок|скач|съезжа|обреза|налеза|наезжа|перекрыва|мига|дёрга|дерга|пустая полоса|не влеза|не видно|пропада|криво|bug|fix|broken|jump|overlap|cut off)/iu;
      if (keepOrRevert && look.test(said) && !broken.test(said)) errors.push(`question ${n} "${x.text}": a look this chat decided is shown as one version with keep-or-revert; build 2-3 variants on the live screen, today's look one of them, each its own file, and ask which file (FORMS.md). A pure fix says in its context what was broken.`);
      if (x.opts.length < 2) errors.push(`question ${n} "${x.text}": give at least two options to press`);
      if (x.opts.filter((y) => y.rec).length > 1) errors.push(`question ${n}: mark one recommended option (*), not several`);
      if (!x.opts.some((y) => y.sure !== null)) errors.push(`question ${n}: say how sure you are on at least one option (| высокая: why), a taste call says so`);
      for (const y of x.opts) if (y.what === '') errors.push(`question ${n}, option "${y.label}": say what changes if it is picked ("label | what changes | level: why")`);
      const qWords = x.text.split(/\s+/u).length;
      if (qWords > 22) notes.push(`question ${n} is ${qWords} words: keep the question short, the rest goes in the line under it`);
      if ([...x.ctx, ...x.opts.map((y) => y.what)].some((t) => PATH.test(t))) notes.push(`question ${n} names a file path: the owner reads what changed, not where; drop the path`);
      const halves = x.views.length > 0 ? viewsOf(x, n) : compare(x, n);
      const opts = halves === '' ? x.opts.map(optionCard).join('') : x.opts.map((y) => optionCard({ ...y, shots: [] })).join('');
      const lone = halves === '' ? shots(x.shots.filter(isShot)) : halves;
      // A lone shot and its option cards share one width, the shot's own (report.css --rp-w), so the cards start at its
      // left edge (owner, 2026-12-04: they started 340 px right of it); the width is read back from the frame shot() drew.
      const w = halves === '' ? Math.max(0, ...[...lone.matchAll(/class="ak-frame" style="width:(\d+)px"/gu)].map((m) => Number(m[1]))) : 0;
      return `<article class="ak-q" data-n="${n}" data-q="${esc(x.text.replace(/`/gu, ''))}"${w > 0 ? ` style="--rp-w:${w}px"` : ''}><h3><span class="ak-n">${n}</span><span>${inline(x.text)}</span></h3>${x.ctx.map((c) => `<p class="ak-ctx">${inline(c)}</p>`).join('')}${lone}<div class="ak-opts">${opts}</div></article>`;
    });
    // Two blocks for one chat become one section: one copy button must carry all of that chat's answers.
    const same = asks.find((a) => a.to === to);
    if (same === undefined) {
      asks.push({ to, acct, intro, cards });
    } else {
      same.intro.push(...intro);
      same.cards.push(...cards);
      if (same.acct === '') same.acct = acct;
    }
  };
  const acctTag = (a: string): string => (a === '' ? '' : `<span class="ak-acct">${ui.acct} <b>${esc(a)}</b></span>`);
  // A chat's name is its own copy button (ask.js): no separate «Скопировать название» (owner, 2026-12-02).
  const nameOf = (n: string): string => `<b class="ak-name" data-ak-name="${esc(n)}">«${esc(n)}»</b>`;
  // One block on the page needs no header and no intro above the cards: its chat line and intro are at the bottom
  // (owner, 2026-12-02). Several blocks keep a slim header each, so every answer finds its chat.
  const askSection = (a: AskBlock): string => `<section class="ak-chat" data-chat="${esc(a.to)}" data-account="${esc(a.acct)}"><header class="ak-chat-h${asks.length === 1 ? ' ak-quiet' : ''}"><span>${ui.to}</span>${nameOf(a.to)}${acctTag(a.acct)}</header>${a.intro.length > 0 && asks.length > 1 ? `<p class="ak-intro">${a.intro.map(inline).join('<br>')}</p>` : ''}${a.cards.join('')}</section>`;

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
      const stepHtml = steps.map((s) => `<div class="step${s.st === undefined ? '' : ` ${s.st}`}"><b>${inline(s.t)}</b>${s.note === undefined || s.note === '' ? '' : `<em class="sr">: </em><span>${inline(s.note)}</span>`}</div>`).join(' <i aria-hidden="true">→</i> ');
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
    return `<figure class="bars">${rows.map((r) => `<div class="bar${r.hot ? ' hot' : ''}"><span>${inline(r.label)}</span><div><i style="width:${Math.max(1, Math.round((r.v / max) * 100))}%"></i><b>${esc(r.shown)}</b></div></div>`).join('')}${cap === undefined ? '' : `<figcaption>${inline(cap.trim().replace(/^=\s*/u, ''))}</figcaption>`}</figure>`;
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
    return [`<pre><button type="button">${ui.copy}</button><code>${esc(body.join('\n'))}</code></pre>`, i];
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

  // The fixed skeleton: chat bar, title, lead, the questions, the rest, then "Чем проверено" last whatever its place in the text.
  const h2s = lines.map((l, i) => (outside(i) && /^## /u.test(l) ? i : -1)).filter((i) => i >= 0);
  const pis = h2s.filter((i) => PROOF.test(at(lines, i)));
  const pi = pis[0];
  if (pis.length > 1) errors.push('two "## Чем проверено" sections: keep one, every check as a line of its list');
  if (pi === undefined) errors.push('no "## Чем проверено" section: every page ends with how each claim was checked, and says "не доказано" where it was not');
  const pEnd = pi === undefined ? undefined : (h2s.find((i) => i > pi) ?? lines.length);
  const keep = (i: number): boolean => i !== firstH1 && (pi === undefined || pEnd === undefined || i < pi || i >= pEnd);
  // The lead ends at the first other heading or the first question block, so text after the cards never rises above them.
  const firstAsk = lines.findIndex((l, i) => (FENCE.exec(l)?.[3] ?? '').toLowerCase() === 'ask' && !(i > 0 && inFence[i - 1] === true && !FENCE.test(at(lines, i - 1))));
  const firstH2 = Math.min(h2s.find((i) => i !== pi) ?? lines.length, firstAsk < 0 ? lines.length : firstAsk);
  const leadHtml = blocks(lines.filter((_l, i) => keep(i) && i < firstH2));
  const rest = blocks(lines.filter((_l, i) => keep(i) && i >= firstH2));
  let proofHtml = '';
  if (pi !== undefined && pEnd !== undefined) {
    let good = 0;
    let bad = 0;
    // Each item is judged by its own text only, up to its nested list, so a child line marks the child.
    const list = blocks(lines.slice(pi + 1, pEnd)).replace(/<li>((?:(?!<\/?li>|<[uo]l[ >])[\s\S])*)/gu, (m, own: string) => {
      if (UN.test(own)) {
        bad++;
        return `<li class="ak-un" data-un="${ui.un}">${own}`;
      }
      good++;
      return m;
    });
    if (good === 0 && bad === 0) errors.push('"## Чем проверено" has no list: one item per claim, how it was checked, «не доказано» where it was not');
    // Folded at the bottom; its line still says how much is unproven, in red.
    // Only the unproven count is red (red team, round 4: the whole line was).
    const [okSum, unSum] = ui.proofSum(good, bad);
    const count = good + bad > 0 ? ` · <span>${okSum}</span> <span class="${bad > 0 ? 'ak-un-n' : ''}">${unSum}</span>` : '';
    proofHtml = `<details class="dv-proof"><summary>${ui.proofTitle}${count}</summary><section class="ak-proof"><h2>${ui.proof}</h2>${list}</section></details>`;
  }
  const body = leadHtml + rest + proofHtml;
  const leadWords = words(leadHtml.replace(/<[^>]+>/gu, ' '));
  if (leadWords > 50) notes.push(`the part above the questions is ${leadWords} words: the owner reads the top in a minute, move the rest below`);
  const firstAskBlock = asks[0];
  const askHtml = firstAskBlock === undefined
    ? `<p class="ak-none">${ui.none}</p>`
    : `<section class="ak-asks${asks.length > 1 ? ' ak-multi' : ''}">${asks.length > 1 ? `<p class="ak-sum">${ui.sum(qn, asks.length)}</p>` : ''}${asks.map(askSection).join('')}</section>`;
  // The line at the bottom names the chat the answers go to: the one block's chat, else the chat that made the page.
  const only = asks.length === 1 ? firstAskBlock : undefined;
  const foot = only === undefined
    ? `${ui.from} ${nameOf(chat)}${acctTag(account)}`
    : `${ui.to} ${nameOf(only.to)}${acctTag(only.acct)}`;
  const footIntro = only === undefined || only.intro.length === 0 ? '' : `<p class="rp-intro">${only.intro.map(inline).join('<br>')}</p>`;
  const total = words(prose) + askWords;
  if (total > 1500) notes.push(`${total} words: long. Fine if it explains; cut whatever the reader would skip`);
  for (const p of body.match(/<p>[\s\S]*?<\/p>/gu) ?? []) {
    const n = p.split(/\s+/u).length;
    if (n > 130) notes.push(`a paragraph of ${n} words: split it where the thought turns`);
  }

  const own = (f: string): string => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
  const css = own('report.css') + own('ask.css') + own('compare.css');
  const script = (js: string): string => `<script>${js.replace(/<\/script/giu, '<\\/script')}</script>`;
  // Code blocks copy through ask.js's one copy routine (clipboard, then execCommand, then a box to copy by hand); an
  // ```html frame without a height reports its own.
  const copy = `document.addEventListener('click',e=>{const b=e.target.closest('pre button');if(!b)return;const c=b.nextElementSibling;window.akCopy(c.textContent,()=>{b.textContent=${JSON.stringify(ui.done)};setTimeout(()=>b.textContent=${JSON.stringify(ui.copy)},2000)})});addEventListener('message',e=>{const h=e.data&&e.data.rpH;if(typeof h!=='number')return;for(const f of document.querySelectorAll('iframe[data-auto]'))if(f.contentWindow===e.source)f.style.height=Math.ceil(h)+'px'})`;
  // The shell is compare.js's (top bar, halves, foot), dark only; ask.js, inlined last on every page, owns the answers.
  const html = `<!doctype html>
<html lang="${ui.lang}" class="dark dv-on rp"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>${esc(title.replace(/`/gu, ''))}</title><style>${css}</style></head>
<body data-chat="${esc(chat)}" data-account="${esc(account)}" data-page="${esc(title.replace(/`/gu, ''))}"><main class="mk-wrap">
<header class="mk-top"></header>
<h1 class="mk-h1">${inline(title)}</h1>
<div class="rp-lead">${leadHtml}</div>
${askHtml}
${rest === '' ? '' : `<div class="rp-text">${rest}</div>`}
${proofHtml}
${footIntro}<div class="ak-chatbar">${foot}</div>
</main><script>${copy}</script>${script(own('compare.js'))}${script(own('ask.js'))}</body></html>
`;
  if (kinds.done.length > 0 && kinds.open.length > 0) errors.push(`questions ${kinds.done.join(', ')} report done work (keep or go back) and ${kinds.open.join(', ')} ask an open choice: two documents, a report «что сделано» and a decision page «что решить», each built on its own (FORMS.md)`);
  return { html, errors, notes, words: total, title, questions: qn, chats: asks.map((a) => a.to) };
}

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
  const r = build(source, dirname(resolve(src)), { chat, account, accountOf });
  for (const n of r.notes) console.error(`NOTE ${n}`);
  if (r.errors.length > 0) {
    for (const e of r.errors) console.error(`ERROR ${e}`);
    process.exit(1);
  }
  const dir = dirname(resolve(out));
  const ext = extname(out) === '' ? '.html' : extname(out);
  const file = join(dir, `${safeName(basename(out, extname(out)))}${ext}`);
  mkdirSync(dir, { recursive: true });
  // Write beside and rename, so a reader never opens a half-written page.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, r.html);
  renameSync(tmp, file);
  console.log(`wrote ${file} (${r.words} words, about ${Math.max(1, Math.round(r.words / 180))} min to read)`);
}
