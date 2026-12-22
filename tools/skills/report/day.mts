// The Desktop naming of report pages and the shared page of the day.
// Owner, 2026-12-11: «Это скорее нужно объединять в один отчет с другими чатами тоже, а не так просто раскидываться.
// Ибо непонятно, что сделано или не сделано, или какой-то значок вначале добавлять»: finished work from every chat is
// one page «✅ Сделано — <date>.html», one section per chat; a page that waits on a choice starts with «❓».
// Each section holds the parts of the chat's own finished page (shell.mts); page.ts draws them as one page, a list on the left
// and one change at a time on the right.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { STATUS_MARKS } from '../../hooks/status-marks.mts';
import { allBetween, askTag, jsonIn, metaTag, pageHtml, partsOf, runtime, styles } from './shell.mts';
import type { Parts } from './shell.mts';
import { withPosters } from './poster.mts';
import type { Voice } from './voice.mts';

export const DONE = '✅ ';
export const ASK = '❓ ';

/** Where the owner's pages live; REPORT_DESKTOP moves it (the selftest, a machine with a redirected Desktop). */
export const desktopDir = (): string => resolve(process.env['REPORT_DESKTOP'] ?? join(homedir(), 'Desktop'));

const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
export const onDesktop = (file: string): boolean => same(dirname(resolve(file)), desktopDir());

const two = (n: number): string => String(n).padStart(2, '0');
const dayDate = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const dayName = (d = new Date()): string => `${DONE}Сделано — ${dayDate(d)}.html`;

const esc = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
export const unesc = (s: string): string => s.replace(/&quot;/gu, '"').replace(/&gt;/gu, '>').replace(/&lt;/gu, '<').replace(/&amp;/gu, '&');
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex');

interface Section {
  readonly key: string;
  readonly chat: string;
  readonly title: string;
  readonly block: string;
}

/** Each section block whole, with its key; by index, as a lazy regex over a day page of 10+ MB overflowed the stack (2026-12-17). */
const blocks = (html: string): { block: string; key: string }[] => {
  const out: { block: string; key: string }[] = [];
  for (let at = html.indexOf('<!--sec '); at >= 0; at = html.indexOf('<!--sec ', at + 1)) {
    const head = /<!--sec ([0-9a-f]+)-->\n/uy;
    head.lastIndex = at;
    const key = head.exec(html)?.[1];
    const end = key === undefined ? -1 : html.indexOf('\n<!--/sec-->', at);
    if (key === undefined || end < 0) continue;
    out.push({ block: html.slice(at, end + '\n<!--/sec-->'.length), key });
    at = end;
  }
  return out;
};
const attr = (block: string, name: string): string => unesc(new RegExp(`^[^>]* data-${name}="([^"]*)"`, 'u').exec(block.slice(block.indexOf('<section')))?.[1] ?? '');

/** What a person calls the project a chat works in: the first heading of its CLAUDE.md, else the folder's name. */
export function projectOf(dir: string): string {
  let head = '';
  try {
    head = /^# (.+)$/mu.exec(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'))?.[1]?.trim() ?? '';
  } catch {
    // no CLAUDE.md: the folder's name
  }
  return head !== '' && head.length <= 30 ? head : basename(dir);
}

const textParts = (chat: string, title: string, page: string): Parts => ({ lang: 'ru', tab: esc(title), kind: 'text', chat: esc(chat), account: '', meta: jsonIn({ kind: 'text', title: 'Report', doc: title, lead: '' }), asks: [], rest: page });

/** `at` is "YYYY-MM-DD HH:MM", the moment the chat finished. */
export function section(chat: string, title: string, page: string, at: string, project: string): Section {
  // One section per chat and report: the same chat finishing a second piece the same day adds a section, a rebuild of the same title replaces its own (review, 2026-12-11).
  const key = hex(`${chat}
${title}`);
  const p = partsOf(page) ?? textParts(chat, title, page);
  const block = `<!--sec ${key}-->
<section id="s-${key}" data-chat="${esc(chat)}" data-title="${esc(title)}" data-kind="${p.kind}" data-account="${p.account}" data-project="${esc(project)}" data-at="${esc(at)}" hidden>
${metaTag(p.meta, 'class="sec-meta"')}
${p.asks.map((a) => askTag(a.replace(/^(`{3,}ask )(.*)/u, (_, fence: string, to: string) => fence + to.replace(STATUS_MARKS, '').trim()))).join('\n')}
<div class="sec-rest">${p.rest}</div></section>
<!--/sec-->`;
  return { key, chat, title, block };
}

/** The chat's own page back from its section: what the page check opens. */
function pageOf(block: string): string {
  const old = / srcdoc="([^"]*)"/u.exec(block)?.[1];
  if (old !== undefined && !block.includes('class="sec-meta"')) return unesc(old);
  const from = block.indexOf('<div class="sec-rest">');
  const meta = allBetween(block, '<script type="application/json" class="sec-meta">', '</script>')[0] ?? '{}';
  return pageHtml({
    lang: 'ru',
    tab: `${/"title":"([^"]*)"/u.exec(meta)?.[1] ?? 'Report'}: ${esc(attr(block, 'title'))}`,
    kind: attr(block, 'kind'),
    chat: esc(attr(block, 'chat')),
    account: esc(attr(block, 'account')),
    meta,
    asks: allBetween(block.slice(0, from), '<script type="text/plain" class="ask-src">', '</script>'),
    rest: block.slice(from + '<div class="sec-rest">'.length, block.lastIndexOf('</div></section>')),
  });
}

/** The sections of a day page; one written before 2026-12-16 held each chat's page in a frame and is converted here. */
export function parse(html: string): Section[] {
  const day = /<body [^>]*data-day="([^"]*)"/u.exec(html)?.[1] ?? '';
  return blocks(html).map(({ block, key }) => {
    const chat = attr(block, 'chat');
    const title = attr(block, 'title');
    if (block.includes('class="sec-meta"')) return { key, chat, title, block };
    return section(chat, title, pageOf(block), `${day} ${/ · (\d\d:\d\d)<\/small>/u.exec(block)?.[1] ?? ''}`.trim(), '');
  });
}

export function render(date: string, secs: readonly Section[], voice: Voice | null = null): string {
  const doc = `Сделано — ${date}`;
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>${DONE}${esc(doc)}</title><style>${styles('day.css')}</style></head>
<body data-day="${esc(date)}" data-kind="day">
<div id="app"><p class="boot">Loading</p></div>
${metaTag(jsonIn({ kind: 'day', title: 'Done', doc, ...(voice === null ? {} : { voice }) }))}
${secs.map((s) => s.block).join('\n')}
${runtime()}</body></html>
`;
}

const codeOf = (e: unknown): unknown => (typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined);

// The holder may release the lock, or an earlier run remove it, between our stat and unlink: nothing is left to do then.
const quietly = (fn: () => void): boolean => {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
};

// Windows answers EPERM, EACCES or EBUSY, not EEXIST, while a file is pending delete or held by Defender or the indexer.
export const isBusy = (e: unknown): boolean => ['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(String(codeOf(e)));

const sleep = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });

/** Runs fn again after a short, growing pause while the file system says it is busy; any other error ends it at once. */
export async function retryBusy<T>(fn: () => T, tries = 8): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (!isBusy(e) || i >= tries) throw e;
      await sleep(30 * i);
    }
  }
}

/** A lock file beside the page: made exclusively, retried for 5 s, taken over once it is 30 s old (its writer died). */
async function locked<T>(file: string, work: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  const end = Date.now() + 5000;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (e) {
      if (!isBusy(e)) throw e;
      quietly(() => { if (Date.now() - statSync(lock).mtimeMs > 30000) unlinkSync(lock); });
      if (Date.now() > end) throw new Error(`the day page is locked by another chat (${lock}); try again`, { cause: e });
      await sleep(40 + Math.floor(Math.random() * 40));
    }
  }
  try {
    return await work();
  } finally {
    quietly(() => { unlinkSync(lock); });
  }
}

/** Puts this chat's finished page into the day page, replacing only its own section. A missing page starts a new one. */
export function mergeDay(dir: string, chat: string, title: string, page: string, now = new Date(), project = '', voice: Voice | null = null): Promise<string> {
  const file = join(dir, dayName(now));
  mkdirSync(dir, { recursive: true });
  // Decoding clips takes seconds: done before the lock, which other chats wait on for 5 s.
  const shown = withPosters(page);
  return locked(file, async () => {
    const mine = section(chat, title, shown, `${dayDate(now)} ${two(now.getHours())}:${two(now.getMinutes())}`, project);
    const old = existsSync(file) ? parse(readFileSync(file, 'utf8')) : [];
    // A section written before 1.20.150 named the chat with its colour mark («🟡 <chat>»): it is the same chat's.
    const ours = (s: Section): boolean => s.key === mine.key || (s.title === mine.title && s.chat.replace(STATUS_MARKS, '').trim() === mine.chat);
    const secs = old.some(ours) ? old.map((s) => (ours(s) ? mine : s)) : [...old, mine];
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, render(dayDate(now), secs, voice));
    try {
      await retryBusy(() => { renameSync(tmp, file); });
    } finally {
      quietly(() => { unlinkSync(tmp); });
    }
    return file;
  });
}

/** The chat pages inside a day page, as built (for the page check). */
export const dayPages = (html: string): { chat: string; page: string }[] =>
  blocks(html).map(({ block }) => ({ chat: attr(block, 'chat'), page: pageOf(block) }));

/** Why a page on the Desktop is named wrong, or '' when it is fine (or not one of this skill's pages). */
export function nameProblem(file: string, html: string): string {
  const name = file.replace(/^.*[\\/]/u, '');
  const day = /<body data-day="/u.test(html);
  const kind = /<body data-kind="([a-z]+)"/u.exec(html)?.[1];
  if (!day && kind === undefined) return '';
  if (!name.startsWith(DONE) && !name.startsWith(ASK)) return `"${name}" starts with neither «✅ » nor «❓ »: a page that waits on a choice is «❓ <topic>.html», finished work goes to «${dayName()}» (build it with report.mts into the Desktop folder)`;
  if (day) return name.startsWith(DONE) && /^✅ Сделано — \d{4}-\d{2}-\d{2}\.html$/u.test(name) ? '' : `the page of the day is named «✅ Сделано — <YYYY-MM-DD>.html», not "${name}"`;
  if (kind === 'decide') return name.startsWith(ASK) ? '' : `"${name}" waits on a choice and must start with «❓ »`;
  return `"${name}" holds finished work, which is a section of «${dayName()}», not a file of its own: build it with report.mts into the Desktop folder`;
}
