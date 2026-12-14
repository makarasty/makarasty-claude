// The Desktop naming of report pages and the shared page of the day.
// Owner, 2026-12-11: «Это скорее нужно объединять в один отчет с другими чатами тоже, а не так просто раскидываться.
// Ибо непонятно, что сделано или не сделано, или какой-то значок вначале добавлять»: finished work from every chat is
// one page «✅ Сделано — <date>.html», one section per chat; a page that waits on a choice starts with «❓».
// Each section is the chat's own finished page in an iframe (srcdoc), so its look and its checks stay what report.mts built.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { STATUS_MARKS } from '../../hooks/title-status-label.mts';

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

const BLOCK = /<!--sec ([0-9a-f]+)-->\n([\s\S]*?)\n<!--\/sec-->/gu;

function parse(html: string): Section[] {
  return [...html.matchAll(BLOCK)].map((m) => {
    const block = m[0];
    return { key: m[1] ?? '', chat: unesc(/data-chat="([^"]*)"/u.exec(block)?.[1] ?? ''), title: unesc(/data-title="([^"]*)"/u.exec(block)?.[1] ?? ''), block };
  });
}

const section = (chat: string, title: string, page: string, at: Date): Section => {
  // One section per chat and report: the same chat finishing a second piece the same day adds a section, a rebuild of the same title replaces its own (review, 2026-12-11).
  const key = hex(`${chat}
${title}`);
  const block = `<!--sec ${key}-->\n<section id="s-${key}" data-chat="${esc(chat)}" data-title="${esc(title)}"><h2>${esc(chat)}<small>${esc(title)} · ${two(at.getHours())}:${two(at.getMinutes())}</small></h2><iframe title="${esc(chat)}" srcdoc="${esc(page)}"></iframe></section>\n<!--/sec-->`;
  return { key, chat, title, block };
};

const CSS = `:root{color-scheme:dark;--bg:#0c0d10;--panel:#121419;--line:#23272e;--ink:#eeede9;--mute:#b0b3ba;--lime:#c8f25b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:2320px;margin:0 auto;padding:24px 16px 48px}h1{margin:0 0 12px;font-size:24px}
nav ul{margin:0 0 24px;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:8px}
nav a{display:block;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--lime);text-decoration:none}
nav a small{color:var(--mute);margin-left:8px}
section{margin-top:28px}h2{margin:0 0 8px;font-size:18px}h2 small{margin-left:12px;color:var(--mute);font-size:14px;font-weight:400}
iframe{display:block;width:100%;height:85vh;min-height:480px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}`;

function render(date: string, secs: readonly Section[]): string {
  const nav = secs.map((s) => `<li><a href="#s-${s.key}">${esc(s.chat)}<small>${esc(s.title)}</small></a></li>`).join('');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>Сделано — ${esc(date)}</title><style>${CSS}</style></head>
<body data-day="${esc(date)}"><main><h1>${DONE}Сделано — ${esc(date)}</h1>
<nav><ul>${nav}</ul></nav>
${secs.map((s) => s.block).join('\n')}
</main></body></html>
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
export function mergeDay(dir: string, chat: string, title: string, page: string, now = new Date()): Promise<string> {
  const file = join(dir, dayName(now));
  mkdirSync(dir, { recursive: true });
  return locked(file, async () => {
    const mine = section(chat, title, page, now);
    const old = existsSync(file) ? parse(readFileSync(file, 'utf8')) : [];
    // A section written before 1.20.150 named the chat with its colour mark («🟡 <chat>»): it is the same chat's.
    const ours = (s: Section): boolean => s.key === mine.key || (s.title === mine.title && s.chat.replace(STATUS_MARKS, '').trim() === mine.chat);
    const secs = old.some(ours) ? old.map((s) => (ours(s) ? mine : s)) : [...old, mine];
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, render(dayDate(now), secs));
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
  [...html.matchAll(BLOCK)].map((m) => ({ chat: unesc(/data-chat="([^"]*)"/u.exec(m[0])?.[1] ?? ''), page: unesc(/srcdoc="([^"]*)"/u.exec(m[0])?.[1] ?? '') }));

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
