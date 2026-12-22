// Renders README cards (hero, features, compare, flow, terminal, social) from HTML templates to outlined SVG
// and PNG with takumi-js, light and dark, then checks what GitHub and a reader need. Usage: SKILL.md beside it.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SKILL = dirname(fileURLToPath(import.meta.url));
const ALL_CARDS = ['hero', 'features', 'compare', 'flow', 'terminal', 'social'];
const THEMES = ['light', 'dark'] as const;
type ThemeName = (typeof THEMES)[number];
// GitHub's README column is 838 px wide; a card is scaled to it, so its text must stay readable there.
const README_WIDTH = 838;
// line box of the smallest text at README width, about 16 px type
const MIN_TEXT_PX = 17;
const BUDGET = { svg: 100 * 1024, png: 300 * 1024 };
// a card that shows a picture (theme.json "images") carries its bytes: the SVG embeds them as a data URI, the PNG holds the
// painted pixels (a full-bleed painting at 2x is about 1.5 MB as PNG; the README shows the SVG, the PNG is the fallback)
const ART_BUDGET = { embedded: 300 * 1024, png: 2048 * 1024 };
const MIN_CONTRAST = 4.5;
const DEFAULT_PAIRS: [string, string][] = [['fg', 'bg'], ['muted', 'bg'], ['fg', 'surface'], ['muted', 'surface'], ['onAccent', 'accent']];

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };
interface FontFile { family: string; file: string; weight?: number; style?: string }
interface Theme {
  fonts: FontFile[];
  display: string;
  body: string;
  mono?: string;
  vars?: Record<string, string>;
  light: Record<string, string>;
  dark: Record<string, string>;
  contrast?: [string, string][];
  dpr?: number;
  images: Record<string, string>;
}
interface Run { text: string; x: number; y: number; width: number; height: number; box?: number }
interface Measured { width: number; height: number; transform: number[]; children: Measured[]; runs: Run[] }
interface Takumi {
  render(html: string, o: object): Promise<Uint8Array>;
  renderSvg(html: string, o: object): Promise<string>;
  measure(html: string, o: object): Promise<Measured>;
}

// ---------- templates: {{a.b}} escaped, {{{a}}} raw, {{#x}}..{{/x}} list or if, {{^x}}..{{/x}} if not, {{> part}}, {{@n}} 1-based index

const esc = (s: string) => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function lookup(stack: Json[], path: string): Json | undefined {
  if (path === '.') return stack[stack.length - 1];
  const [head = '', ...rest] = path.split('.');
  for (let i = stack.length - 1; i >= 0; i--) {
    const ctx = stack[i];
    if (isObj(ctx) && head in ctx) {
      let v: Json | undefined = ctx[head];
      for (const k of rest) v = isObj(v) ? v[k] : undefined;
      return v;
    }
  }
  return undefined;
}

export function fill(tpl: string, data: Json, partials: (name: string) => string, stack: Json[] = [data], where = 'template'): string {
  let out = '';
  let i = 0;
  const tag = /\{\{(\{?)\s*([#^/>]?)\s*([\w.@-]+)\s*\}?\}\}/gu;
  for (let m = tag.exec(tpl); m; m = tag.exec(tpl)) {
    out += tpl.slice(i, m.index);
    i = tag.lastIndex;
    const [, raw, kind, name = ''] = m;
    if (kind === '>') { out += fill(partials(name), data, partials, stack, `partial ${name}`); continue; }
    if (kind === '/') throw new Error(`${where}: {{/${name}}} without its opening tag`);
    if (kind === '#' || kind === '^') {
      const close = findClose(tpl, name, i);
      if (close < 0) throw new Error(`${where}: {{${kind}${name}}} is never closed`);
      const inner = tpl.slice(i, close);
      i = close + `{{/${name}}}`.length;
      tag.lastIndex = i;
      const v = lookup(stack, name);
      const truthy = Array.isArray(v) ? v.length > 0 : Boolean(v);
      if (kind === '^') { if (!truthy) out += fill(inner, data, partials, stack, where); continue; }
      if (Array.isArray(v)) out += v.map((item, n) => fill(inner, data, partials, [...stack, isObj(item) ? { ...item, '@n': n + 1 } : { '.': item, '@n': n + 1 }, ...(isObj(item) ? [] : [item])], where)).join('');
      else if (truthy) out += fill(inner, data, partials, isObj(v) ? [...stack, v] : stack, where);
      continue;
    }
    const v = lookup(stack, name);
    if (v === undefined || v === null || isObj(v) || Array.isArray(v)) throw new Error(`${where}: {{${name}}} has no text value in the content`);
    out += raw === '{' ? String(v) : esc(String(v));
  }
  return out + tpl.slice(i);
}

function findClose(tpl: string, name: string, from: number): number {
  const re = new RegExp(`\\{\\{\\s*([#^/])\\s*${name.replace(/\./gu, '\\.')}\\s*\\}\\}`, 'gu');
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(tpl); m; m = re.exec(tpl)) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}

// ---------- colour

export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(hex.trim());
  const hx = m?.[1];
  if (hx === undefined) throw new Error(`${hex}: contrast is checked on #rgb or #rrggbb colours only`);
  const h = hx.length === 3 ? hx.replace(/./gu, (c) => c + c) : hx;
  const ch = [0, 2, 4].map((k) => {
    const c = parseInt(h.slice(k, k + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
}
export const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
};

// ---------- SVG safety for a GitHub README (served through camo as an <img>: no scripts, no fonts, no fetches)

export function svgProblems(svg: string): string[] {
  const bad: [RegExp, string][] = [
    [/<text[\s>]/iu, '<text> (needs a font the reader may not have)'],
    [/<foreignObject/iu, '<foreignObject> (GitHub drops it)'],
    [/@font-face/iu, '@font-face'],
    [/<script/iu, '<script>'],
    [/\bon[a-z]+\s*=/iu, 'an event handler attribute'],
    [/(?:href|src)\s*=\s*["'](?:https?:)?\/\//iu, 'an external link or image'],
    [/url\(\s*["']?(?:https?:)?\/\//iu, 'an external url()'],
  ];
  return bad.filter(([re]) => re.test(svg)).map(([, why]) => why);
}

// ---------- text geometry from takumi's layout: size at README width, text off the card, text over text

function runsOf(n: Measured, acc: Run[] = []): Run[] {
  const [, , , , tx = 0, ty = 0] = n.transform;
  // box: how far the run sticks out of its own element (a word too long for its column)
  for (const r of n.runs) if (r.text.trim()) acc.push({ ...r, x: r.x + tx, y: r.y + ty, box: r.x + r.width - n.width });
  for (const c of n.children) runsOf(c, acc);
  return acc;
}

export function textProblems(runs: Run[], w: number, h: number): string[] {
  const scale = Math.min(1, README_WIDTH / w);
  const out: string[] = [];
  for (const r of runs) {
    if (r.height * scale < MIN_TEXT_PX) out.push(`"${r.text.slice(0, 30)}" is ${(r.height * scale).toFixed(1)} px tall at ${README_WIDTH} px wide (min ${MIN_TEXT_PX})`);
    if (r.x < -1 || r.y < -2 || r.x + r.width > w + 1 || r.y + r.height > h + 2) out.push(`"${r.text.slice(0, 30)}" runs off the card`);
    else if ((r.box ?? 0) > 2) out.push(`"${r.text.slice(0, 30)}" sticks ${(r.box ?? 0).toFixed(0)} px out of its column`);
  }
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const a = runs[i], b = runs[j];
    if (!a || !b) continue;
    const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    // a few px of shared line box is normal for tight leading; real overlap covers glyphs
    if (ox > 4 && oy > Math.min(a.height, b.height) * 0.35) out.push(`"${a.text.slice(0, 24)}" overlaps "${b.text.slice(0, 24)}"`);
  }
  return out;
}

// ---------- content shaping: compare cells to flags the templates can test

// only these four words become marks; any other cell ("none", "1 small call") is printed as text
const MARKS: Record<string, string> = { yes: 'yes', half: 'half', no: 'no', '?': 'unknown' };
// "guards" is a second table in the compare look (cards/guards.html) for rivals that meet ours on one axis only
const TABLES = ['compare', 'guards'];
function shape(content: Obj): Obj {
  const out: Obj = { ...content };
  for (const key of TABLES) {
    const cmp = content[key];
    if (!isObj(cmp) || !Array.isArray(cmp['rows'])) continue;
    const axes = Array.isArray(cmp['axes']) ? cmp['axes'].length : 0;
    const rows = cmp['rows'].map((row) => {
      if (!isObj(row) || !Array.isArray(row['cells'])) throw new Error(`${key}.rows[]: each row needs "label" and "cells"`);
      if (row['cells'].length !== axes) throw new Error(`${key} row "${JSON.stringify(row['label'])}": ${row['cells'].length} cells for ${axes} axes`);
      const cells = row['cells'].map((c, n): Json => {
        const s = typeof c === 'string' || typeof c === 'number' ? String(c) : JSON.stringify(c);
        const mark = MARKS[s];
        return mark === undefined ? { text: s, first: n === 0 } : { [mark]: true, mark, first: n === 0 };
      });
      return { ...row, cells };
    });
    out[key] = { ...cmp, rows };
  }
  return out;
}


// ---------- PNG size: takumi writes 24-bit PNG; a flat card at 2x is 200-370 KB. Its few hundred to few thousand colours
// fit a 256-colour palette with no visible change (most are anti-aliased text edges), which halves the file.

export function decodePng(buf: Uint8Array): { w: number; h: number; rgb: Uint8Array } | undefined {
  const b = Buffer.from(buf);
  let p = 8;
  let w = 0;
  let h = 0;
  let ct = 0;
  let depth = 0;
  const idat: Buffer[] = [];
  while (p + 8 <= b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('latin1', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8] ?? 0; ct = data[9] ?? 0; if (data[12] !== 0) return undefined; }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  if (depth !== 8 || (ct !== 2 && ct !== 6)) return undefined;
  const bpp = ct === 6 ? 4 : 3;
  const stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] ?? 0;
    const src = y * (stride + 1) + 1;
    const o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? (px[o + x - bpp] ?? 0) : 0;
      const up = y > 0 ? (px[o - stride + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (px[o - stride + x - bpp] ?? 0) : 0;
      const pa = Math.abs(up - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + up - 2 * c);
      const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? up : c) : 0;
      px[o + x] = ((raw[src + x] ?? 0) + pred) & 255;
    }
  }
  if (bpp === 3) return { w, h, rgb: px };
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    // see-through pixels: leave the file as it is
    if (px[i + 3] !== 255) return undefined;
    rgb[j] = px[i] ?? 0; rgb[j + 1] = px[i + 1] ?? 0; rgb[j + 2] = px[i + 2] ?? 0;
  }
  return { w, h, rgb };
}

/** The 256 most used colours, every other colour mapped to its nearest; returns the PNG and the share of pixels moved by over 32 of 255. */
export function paletted({ w, h, rgb }: { w: number; h: number; rgb: Uint8Array }): { png: Buffer; colours: number; moved: number } {
  const key = (i: number) => ((rgb[i] ?? 0) << 16) | ((rgb[i + 1] ?? 0) << 8) | (rgb[i + 2] ?? 0);
  const count = new Map<number, number>();
  for (let i = 0; i < rgb.length; i += 3) { const k = key(i); count.set(k, (count.get(k) ?? 0) + 1); }
  const pal = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 256).map(([c]) => c);
  const index = new Map<number, number>(pal.map((c, i) => [c, i]));
  const dist = new Map<number, number>();
  const near = (c: number) => {
    let bi = 0;
    let bd = Infinity;
    pal.forEach((q, i) => {
      const d = Math.max(Math.abs(((c >> 16) & 255) - ((q >> 16) & 255)), Math.abs(((c >> 8) & 255) - ((q >> 8) & 255)), Math.abs((c & 255) - (q & 255)));
      if (d < bd) { bd = d; bi = i; }
    });
    dist.set(c, bd);
    return bi;
  };
  const rows = Buffer.alloc(h * (w + 1));
  let far = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = key((y * w + x) * 3);
    let k = index.get(c);
    if (k === undefined) { k = near(c); index.set(c, k); }
    if ((dist.get(c) ?? 0) > 32) far++;
    rows[y * (w + 1) + 1 + x] = k;
  }
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(t.length + 8);
    out.writeUInt32BE(data.length, 0); t.copy(out, 4); out.writeUInt32BE(crc32(t), t.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3;
  const plte = Buffer.alloc(pal.length * 3);
  pal.forEach((c, i) => { plte[i * 3] = (c >> 16) & 255; plte[i * 3 + 1] = (c >> 8) & 255; plte[i * 3 + 2] = c & 255; });
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
  return { png, colours: count.size, moved: far / (w * h) };
}

// ---------- run

function args(argv: string[]) {
  const o: Record<string, string> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a.startsWith('--')) { const k = a.slice(2); const n = argv[i + 1]; if (n === undefined || n.startsWith('--')) o[k] = 'true'; else { o[k] = n; i++; } }
    else pos.push(a);
  }
  return { o, pos };
}

const readJson = (p: string): Obj => {
  const v: unknown = JSON.parse(readFileSync(p, 'utf8'));
  if (!isObj(v)) throw new Error(`${p}: expected a JSON object`);
  return v;
};

function styleDir(name: string, base: string): string {
  for (const d of [isAbsolute(name) ? name : resolve(base, name), join(SKILL, 'styles', name)]) if (existsSync(join(d, 'theme.json'))) return d;
  throw new Error(`style "${name}": no theme.json in ${resolve(base, name)} or ${join(SKILL, 'styles', name)}`);
}

const firstFile = (...paths: string[]) => paths.find((p) => existsSync(p));

/** String entries of a JSON object (a palette override); anything else is dropped. */
const strings = (v: Json | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(isObj(v) ? v : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));

function asTheme(v: Obj, dir: string): Theme {
  const fonts = Array.isArray(v['fonts']) ? v['fonts'] : [];
  const fontFiles = fonts.map((f): FontFile => {
    if (!isObj(f) || typeof f['family'] !== 'string' || typeof f['file'] !== 'string') throw new Error(`${dir}/theme.json: each font needs "family" and "file"`);
    return { family: f['family'], file: f['file'], ...(typeof f['weight'] === 'number' ? { weight: f['weight'] } : {}), ...(typeof f['style'] === 'string' ? { style: f['style'] } : {}) };
  });
  const { display, body, mono, dpr, contrast: pairs } = v;
  if (typeof display !== 'string' || typeof body !== 'string') throw new Error(`${dir}/theme.json: "display" and "body" name font families`);
  const pairList = Array.isArray(pairs) ? pairs.filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') : undefined;
  return {
    fonts: fontFiles, display, body, images: strings(v['images']), vars: strings(v['vars']), light: strings(v['light']), dark: strings(v['dark']),
    ...(typeof mono === 'string' ? { mono } : {}), ...(typeof dpr === 'number' ? { dpr } : {}), ...(pairList ? { contrast: pairList } : {}),
  };
}

const isTakumi = (m: unknown): m is Takumi =>
  typeof m === 'object' && m !== null && ['render', 'renderSvg', 'measure'].every((k) => typeof Reflect.get(m, k) === 'function');

function fontPath(file: string, dir: string): string {
  const p = firstFile(resolve(dir, file), join(SKILL, 'node_modules', file));
  if (p === undefined) throw new Error(`font ${file}: not found beside the theme or in ${join(SKILL, 'node_modules')} (npm install --prefix "${SKILL}")`);
  return p;
}

function sizeOf(tpl: string, card: string): { w: number; h: number | undefined } {
  const m = /<!--\s*card\s+(\d+)x(\d+|auto)\s*-->/u.exec(tpl);
  if (m?.[1] === undefined || m[2] === undefined) throw new Error(`card ${card}: the template's first line must be <!-- card 1200x600 --> (or 1200xauto)`);
  return { w: Number(m[1]), h: m[2] === 'auto' ? undefined : Number(m[2]) };
}

// A card names its template and its output files: a "../" from a repo's content.json would write outside --out.
export function checkCards(cards: string[]): void {
  const bad = cards.find((c) => !/^[\w-]+$/u.test(c));
  if (bad !== undefined) throw new Error(`card "${bad}": a card name is letters, digits, "-" and "_"`);
}

async function main() {
  const { o, pos } = args(process.argv.slice(2));
  if (o['selftest'] !== undefined) { selftest(); return; }
  const contentPath = pos[0];
  if (contentPath === undefined) { console.log('usage: node readme-art.mts <content.json> [--style <name|dir>] [--out <dir>] [--cards hero,compare] [--themes light,dark]\n       node readme-art.mts --selftest'); process.exit(2); }
  const base = dirname(resolve(contentPath));
  const content = shape(readJson(contentPath));
  const styleName = o['style'] ?? (typeof content['style'] === 'string' ? content['style'] : '');
  if (!styleName) throw new Error('no style: give --style or "style" in content.json');
  const sdir = styleDir(styleName, base);
  const theme = asTheme(readJson(join(sdir, 'theme.json')), sdir);
  const palette = isObj(content['palette']) ? content['palette'] : {};
  const out = resolve(o['out'] ?? base);
  mkdirSync(out, { recursive: true });
  const cards = (o['cards'] ?? (Array.isArray(content['cards']) ? content['cards'].map(String).join(',') : [...ALL_CARDS, ...(isObj(content['guards']) ? ['guards'] : [])].join(','))).split(',').filter((c) => c !== '');
  checkCards(cards);
  const themes = (o['themes'] ?? 'light,dark').split(',').filter((t): t is ThemeName => t === 'light' || t === 'dark');

  const req = createRequire(join(SKILL, 'package.json'));
  let tk: Takumi;
  try {
    const mod: unknown = req('takumi-js');
    if (!isTakumi(mod)) throw new Error('takumi-js has no render, renderSvg or measure');
    tk = mod;
  } catch (e) { throw new Error(`takumi-js is not usable (${e instanceof Error ? e.message : String(e)}): npm install --prefix "${SKILL}"`, { cause: e }); }
  // the terminal card needs a monospace face; a theme without its own gets JetBrains Mono
  const monoFonts: FontFile[] = theme.mono === undefined ? [400, 700].map((weight) => ({ family: 'JetBrains Mono', file: `@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${weight}-normal.woff`, weight })) : [];
  const fonts = [...theme.fonts, ...monoFonts].map((f) => ({ name: f.family, data: readFileSync(fontPath(f.file, sdir)), weight: f.weight ?? 400, style: f.style ?? 'normal' }));
  // pictures a template names as <img src="<key>">; a JPEG or WebP sized for the card keeps the SVG small
  const images = Object.entries(theme.images).map(([src, file]) => {
    const p = resolve(sdir, file);
    if (!existsSync(p)) throw new Error(`image ${src}: ${p} not found`);
    return { src, data: readFileSync(p) };
  });
  const css = [readFileSync(join(SKILL, 'cards', 'base.css'), 'utf8'), ...(existsSync(join(sdir, 'style.css')) ? [readFileSync(join(sdir, 'style.css'), 'utf8')] : [])];
  const partial = (name: string) => {
    const p = firstFile(join(sdir, 'cards', 'partials', `${name}.html`), join(SKILL, 'cards', 'partials', `${name}.html`));
    if (p === undefined) throw new Error(`partial ${name}: not in the style or in ${join(SKILL, 'cards', 'partials')}`);
    return readFileSync(p, 'utf8');
  };

  let failed = 0;
  const say = (ok: boolean, line: string) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`); };

  for (const t of themes) {
    const colors = { ...theme[t], ...strings(palette[t]) };
    for (const [a, b] of theme.contrast ?? DEFAULT_PAIRS) {
      const ca = colors[a], cb = colors[b];
      if (ca === undefined || cb === undefined) { say(false, `contrast ${t}: ${a} or ${b} missing from the palette`); continue; }
      const r = contrast(ca, cb);
      say(r >= MIN_CONTRAST, `contrast ${t} ${a} ${ca} on ${b} ${cb}: ${r.toFixed(2)}:1`);
    }
    const bg = colors['bg'] ?? '';
    say(/^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.test(bg), `social ${t}: background ${bg || 'missing'} is opaque`);
  }

  for (const card of cards) {
    const tplPath = firstFile(join(sdir, 'cards', `${card}.html`), join(SKILL, 'cards', `${card}.html`));
    if (tplPath === undefined) { say(false, `${card}: no template`); continue; }
    if (!isObj(content[card])) { say(false, `${card}: content.json has no "${card}" object`); continue; }
    const tpl = readFileSync(tplPath, 'utf8');
    const { w, h } = sizeOf(tpl, card);
    const body = fill(tpl, content, partial);
    for (const t of themes) {
      const colors = { ...theme[t], ...strings(palette[t]) };
      const vars = { ...theme.vars, ...colors, 'font-display': `'${theme.display}'`, 'font-body': `'${theme.body}'`, 'font-mono': `'${theme.mono ?? 'JetBrains Mono'}'` };
      const style = Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(';');
      const wrap = (height: number | undefined) => `<div class="card card-${card} theme-${t}" style="${esc(style)};width:${w}px${height === undefined ? '' : `;height:${height}px`}">${body}</div>`;
      const used = images.filter((i) => body.includes(`src="${i.src}"`));
      const art = used.reduce((n, i) => n + i.data.length, 0);
      const opts = { width: w, ...(h === undefined ? {} : { height: h }), fonts, css, emoji: false, colorScheme: t, ...(used.length ? { images: used } : {}) };
      const m = await tk.measure(wrap(h), opts);
      const H = h ?? Math.ceil(m.height);
      // an auto-height card is pinned to its rounded height, or the last pixel row stays transparent
      const html = wrap(H);
      const probs = textProblems(runsOf(m), w, H);
      say(probs.length === 0, `${card}.${t} text: ${probs.length ? probs.slice(0, 6).join('; ') : `${runsOf(m).length} runs readable at ${README_WIDTH} px, none off the card or overlapping`}`);
      const dpr = card === 'social' ? 1 : (theme.dpr ?? 2);
      // takumi's width and height are output pixels; devicePixelRatio scales the CSS layout into them
      const png = await tk.render(html, { ...opts, width: w * dpr, height: H * dpr, devicePixelRatio: dpr, format: 'png' });
      // a file already light is left as it is: five small shaded circles turned flat at 0.1 % moved pixels (2026-12-16)
      const img = png.length > BUDGET.png / 3 ? decodePng(png) : undefined;
      const pal = img ? paletted(img) : undefined;
      // a palette that visibly moves more than 1 pixel in 1000 (a glow, a gradient, a texture) would band; keep 24-bit then
      const small = pal && pal.png.length < png.length && pal.moved <= 0.001 ? pal.png : png;
      writeFileSync(join(out, `${card}.${t}.png`), small);
      const moved = `${((pal?.moved ?? 0) * 100).toFixed(3)} % of pixels moved by over 32/255`;
      const how = small === png ? `24-bit${pal ? `, palette refused (${pal.colours} colours, ${moved})` : ''}` : `256 colours from ${pal?.colours ?? 0}, ${moved}`;
      const pngBudget = art ? ART_BUDGET.png : BUDGET.png;
      say(small.length < pngBudget, `${card}.${t}.png ${w * dpr}x${H * dpr} ${(small.length / 1024).toFixed(0)} KB (budget ${pngBudget / 1024}${art ? ', card with a picture' : ''}), ${how}`);
      // GitHub's social preview takes PNG or JPG only
      if (card === 'social') continue;
      const svg = await tk.renderSvg(html, { ...opts, height: H });
      writeFileSync(join(out, `${card}.${t}.svg`), svg);
      const bad = svgProblems(svg);
      // base64 grows the embedded bytes by 4/3; the drawing itself keeps the plain budget
      const drawn = svg.length - Math.ceil(art * 4 / 3);
      say(drawn < BUDGET.svg && art < ART_BUDGET.embedded && bad.length === 0, `${card}.${t}.svg ${(svg.length / 1024).toFixed(0)} KB${art ? `, drawing ${(drawn / 1024).toFixed(0)} KB plus picture ${(art / 1024).toFixed(0)} KB (budgets ${BUDGET.svg / 1024} and ${ART_BUDGET.embedded / 1024})` : ` (budget ${BUDGET.svg / 1024})`}${bad.length ? `, has ${bad.join(', ')}` : ', no <text>, fonts, scripts or external URLs'}`);
    }
  }
  console.log(failed ? `${failed} check(s) failed` : `all checks passed (${out})`);
  process.exitCode = failed ? 1 : 0;
}

function selftest() {
  const eq = (a: unknown, b: unknown, what: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`selftest ${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
  const none = () => '';
  eq(fill('{{a.b}}<{{{c}}}', { a: { b: '<x>' }, c: '<i>' }, none), '&lt;x&gt;<<i>', 'escape and raw');
  eq(fill('{{#l}}{{@n}}{{.}},{{/l}}{{^e}}empty{{/e}}', { l: ['p', 'q'], e: [] }, none), '1p,2q,empty', 'list, index, inverted');
  eq(fill('{{#r}}{{#cells}}[{{#yes}}Y{{/yes}}{{text}}{{t}}]{{/cells}}{{/r}}', { t: '!', r: [{ cells: [{ yes: true, text: '' }, { text: 'z' }] }] }, none), '[Y!][z!]', 'nested sections reach outer keys');
  eq(fill('{{> p}}', { v: 1 }, () => '<{{v}}>'), '<1>', 'partial');
  let threw = false;
  try { fill('{{missing}}', {}, none); } catch { threw = true; }
  eq(threw, true, 'a missing key is an error');
  eq(contrast('#000', '#fff').toFixed(1), '21.0', 'contrast black on white');
  eq(contrast('#777777', '#ffffff') < 4.5, true, 'grey #777 on white fails 4.5');
  eq(svgProblems('<svg><path d="M0 0"/><use href="#g1"/></svg>'), [], 'clean svg');
  eq(svgProblems('<svg><text>x</text><image href="https://x/yu.png"/></svg>').length, 2, 'text and external image');
  eq(textProblems([{ text: 'tiny', x: 0, y: 0, width: 50, height: 14 }], 1200, 600).length, 1, 'small text at README width');
  eq(textProblems([{ text: 'a', x: 0, y: 0, width: 100, height: 30 }, { text: 'b', x: 10, y: 5, width: 100, height: 30 }], 1200, 600).length, 1, 'overlap');
  eq(textProblems([{ text: 'a', x: 1150, y: 0, width: 100, height: 30 }], 1200, 600).length, 1, 'off the card');
  eq(textProblems([{ text: 'long_name', x: 0, y: 0, width: 100, height: 30, box: 20 }], 1200, 600).length, 1, 'out of its column');
  const flat = { w: 3, h: 2, rgb: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 0, 0, 0, 255, 0, 1, 1, 254]) };
  const again = decodePng(paletted(flat).png);
  eq(again, undefined, 'a palette PNG is not decoded again (colour type 3)');
  const p = paletted(flat);
  eq([p.colours, p.moved], [4, 0], 'four colours fit the palette exactly');
  let outside = '';
  try { checkCards(['hero', '../evil']); } catch (e) { outside = String(e); }
  eq(outside.includes('../evil'), true, 'a card name with a path is refused');
  console.log('selftest ok');
}

main().catch((e: unknown) => { console.error(`ERROR ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
