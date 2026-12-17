// The HTML shell of every page the report skill writes, and the way back from a written page to its parts. The day page
// (day.mts) keeps each chat's parts, not its whole page: one runtime draws them all, so nothing sits in a frame with its own
// scroll (owner, 2026-12-15: «мне не нравится наш текущий Сделано»; each report was a 916 px window over 1338-20592 px).
import { readFileSync } from 'node:fs';

export interface Parts {
  readonly lang: string;
  /** The browser tab's title, escaped. */
  readonly tab: string;
  readonly kind: string;
  /** Escaped, as they stand in the attributes. */
  readonly chat: string;
  readonly account: string;
  /** The meta JSON and the ask blocks as they stand inside their script tags. */
  readonly meta: string;
  readonly asks: readonly string[];
  readonly rest: string;
}

const own = (f: string): string => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
const script = (js: string): string => `<script>${js.replace(/<\/script/giu, '<\\/script')}</script>`;
/** The runtime is page.js (built from page.ts) over player.js (player.ts): both are plain scripts, player first. */
export const runtime = (): string => `${script(own('player.js'))}${script(own('page.js'))}`;
export const styles = (...more: string[]): string => ['player.css', 'page.css', ...more].map(own).join('');

/** JSON that may stand inside a script tag. */
export const jsonIn = (v: unknown): string => JSON.stringify(v).replace(/</gu, '\\u003c');
export const metaTag = (json: string, attr = 'id="meta"'): string => `<script type="application/json" ${attr}>${json}</script>`;
export const askTag = (src: string): string => `<script type="text/plain" class="ask-src">${src}</script>`;

export const pageHtml = (p: Parts): string => `<!doctype html>
<html lang="${p.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>${p.tab}</title><style>${styles()}</style></head>
<body data-kind="${p.kind}" data-chat="${p.chat}" data-account="${p.account}">
<div id="app"><p class="boot">Loading</p></div>
${metaTag(p.meta)}
${p.asks.map(askTag).join('\n')}
<div id="rest">${p.rest}</div>
${runtime()}</body></html>
`;

/** Every text between `open` and the next `close`. Not a lazy regex: on a page of several MB of inlined media it overflowed the stack (2026-12-17). */
export const allBetween = (text: string, open: string, close: string): string[] => {
  const out: string[] = [];
  for (let at = text.indexOf(open); at >= 0; at = text.indexOf(open, at)) {
    const end = text.indexOf(close, at + open.length);
    if (end < 0) break;
    out.push(text.slice(at + open.length, end));
    at = end + close.length;
  }
  return out;
};

/** The parts of a page pageHtml wrote, or null for any other HTML. */
export function partsOf(html: string): Parts | null {
  const [meta] = allBetween(html, '<script type="application/json" id="meta">', '</script>');
  const from = html.indexOf('<div id="rest">');
  const to = html.indexOf('</div>\n<script>', from);
  if (meta === undefined || from < 0 || to < 0) return null;
  const head = html.slice(0, from);
  return {
    lang: /<html lang="([a-z]+)"/u.exec(head)?.[1] ?? 'ru',
    tab: /<title>([\s\S]*?)<\/title>/u.exec(head)?.[1] ?? '',
    kind: /<body data-kind="([a-z]+)"/u.exec(head)?.[1] ?? 'text',
    chat: /<body [^>]*data-chat="([^"]*)"/u.exec(head)?.[1] ?? '',
    account: /<body [^>]*data-account="([^"]*)"/u.exec(head)?.[1] ?? '',
    meta,
    asks: allBetween(head, '<script type="text/plain" class="ask-src">', '</script>'),
    rest: html.slice(from + '<div id="rest">'.length, to),
  };
}
