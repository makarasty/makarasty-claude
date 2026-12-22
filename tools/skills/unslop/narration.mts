#!/usr/bin/env node
// Counts how many of the assistant's text replies in the owner's chats are short status narration ("Жду…",
// "Проверяю…", "Waiting…"): the replies that say what the model is about to do or is waiting for, and nothing else.
// Reads the main transcripts only (no subagent or sidechain lines), the way the 2026-12-08 review did, so the
// number can be compared with its baseline [M107].
//
//   node narration.mts [--days 7] [--json] [--root <projects dir>]
//
// One summary line; with --json the numbers, the top 10 chats and the top 15 opening words.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../history/adapters/claude.mts';
import { isObj, str } from '../history/util.mts';

const SHORT = 300;
// The review's list, matched anywhere in a short reply, kept as it was so the baseline stays comparable.
const RU_VERBS = 'жду|пока идёт|пока идут|проверяю|запускаю|отправляю|чекаю|смотрю|пушу|открываю|читаю';
const STATUS_RU = new RegExp(`(^|\\s)(${RU_VERBS})`, 'iu');
// The stricter reading: the status word opens the reply (after a marker such as ›), not anywhere in it.
const STATUS_RU_OPENS = new RegExp(`^[^\\p{L}]*(${RU_VERBS})`, 'iu');
// English: the same verbs in the progressive form, or "waiting for", at the start of the reply or of a line.
const STATUS_EN = /(?:^|\n)[\s›>*-]*(?:waiting|running|checking|starting|launching|reading|looking|pushing|opening|sending|while (?:it|the)\b)/iu;
const SKIP_PROJECT = /scratchpad|Temp-claude|worktrees|\.fleet/iu;

type Reply = { text: string; sid: string };
type Chat = { title: string; replies: number; narration: number };

const lettersOf = (t: string, re: RegExp): number => t.match(re)?.length ?? 0;
const isRussian = (t: string): boolean => lettersOf(t, /[а-яё]/giu) > lettersOf(t, /[a-z]/giu);
const isEnglish = (t: string): boolean => lettersOf(t, /[a-z]/giu) > lettersOf(t, /[а-яё]/giu);
const pct = (a: number, b: number): number => (b ? Math.round((a * 100) / b) : 0);

function textBlocks(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const b of content) if (isObj(b) && b['type'] === 'text' && typeof b['text'] === 'string') out.push(b['text']);
  return out;
}

/** One transcript: its assistant text replies since `since`, and the chat title it carries. */
function readTranscript(p: string, sid: string, since: number, replies: Reply[], titles: Map<string, string>): void {
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.includes('"type":"assistant"') && !line.includes('"type":"custom-title"')) continue;
    let o: unknown;
    try { o = JSON.parse(line); } catch { continue; }
    if (!isObj(o)) continue;
    const title = str(o['customTitle']);
    if (o['type'] === 'custom-title' && title !== undefined && title !== '') titles.set(sid, title);
    if (o['type'] !== 'assistant' || o['isSidechain'] === true || o['isMeta'] === true) continue;
    const ts = Date.parse(str(o['timestamp']) ?? '');
    if (Number.isFinite(ts) && ts < since) continue;
    const m = o['message'];
    if (isObj(m)) for (const text of textBlocks(m['content'])) replies.push({ text, sid });
  }
}

/** Assistant text replies of the main transcripts changed since `since`, with the chat title each file carries. */
export function collect(root: string, since: number): { replies: Reply[]; titles: Map<string, string> } {
  const replies: Reply[] = [], titles = new Map<string, string>();
  let dirs: string[];
  try { dirs = readdirSync(root); } catch { return { replies, titles }; }
  for (const d of dirs) {
    if (SKIP_PROJECT.test(d)) continue;
    let files: string[];
    try { files = readdirSync(join(root, d)); } catch { continue; }
    for (const f of files.filter(n => n.endsWith('.jsonl'))) {
      const p = join(root, d, f);
      try { if (statSync(p).mtimeMs < since) continue; } catch { continue; }
      readTranscript(p, f.slice(0, -'.jsonl'.length), since, replies, titles);
    }
  }
  return { replies, titles };
}

interface Measured {
  ru: { replies: number; short: number; narration: number; narrationOpens: number };
  en: { replies: number; short: number; narration: number };
  topChats: { title: string; count: number; share: number }[];
  topOpeningWords: { word: string; count: number }[];
}

export function measure(replies: Reply[], titles: Map<string, string>): Measured {
  const en = replies.filter(r => isEnglish(r.text)), ru = replies.filter(r => isRussian(r.text));
  const shortRu = ru.filter(r => r.text.length <= SHORT);
  const narRu = shortRu.filter(r => STATUS_RU.test(r.text));
  const shortEn = en.filter(r => r.text.length <= SHORT);
  const narEn = shortEn.filter(r => STATUS_EN.test(r.text));
  const nar = [...narRu, ...narEn];
  const chats = new Map<string, Chat>();
  for (const r of [...ru, ...en]) {
    const c = chats.get(r.sid) ?? { title: titles.get(r.sid) ?? r.sid, replies: 0, narration: 0 };
    c.replies++;
    chats.set(r.sid, c);
  }
  for (const r of nar) { const c = chats.get(r.sid); if (c) c.narration++; }
  const words = new Map<string, number>();
  for (const r of nar) {
    const w = /\p{L}+/u.exec(r.text)?.[0]?.toLowerCase();
    if (w !== undefined) words.set(w, (words.get(w) ?? 0) + 1);
  }
  return {
    ru: { replies: ru.length, short: shortRu.length, narration: narRu.length, narrationOpens: narRu.filter(r => STATUS_RU_OPENS.test(r.text)).length },
    en: { replies: en.length, short: shortEn.length, narration: narEn.length },
    topChats: [...chats.values()].filter(c => c.narration).sort((a, b) => b.narration - a.narration).slice(0, 10)
      .map(c => ({ title: c.title, count: c.narration, share: pct(c.narration, nar.length) })),
    topOpeningWords: [...words].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([word, count]) => ({ word, count })),
  };
}

function main(): void {
  const a = process.argv.slice(2);
  const val = (flag: string): string | undefined => { const i = a.indexOf(flag); return i >= 0 ? a[i + 1] : undefined; };
  const days = Number(val('--days') ?? 7);
  if (!Number.isFinite(days) || days <= 0) { console.error('usage: node narration.mts [--days 7] [--json] [--root <projects dir>]'); process.exit(2); }
  const root = val('--root') ?? join(configDir(), 'projects');
  const { replies, titles } = collect(root, Date.now() - days * 864e5);
  const m = measure(replies, titles);
  const line = `narration: ${m.ru.narration} of ${m.ru.replies} ru text replies (${pct(m.ru.narration, m.ru.replies)}%), short ≤${SHORT}: ${m.ru.short} (${pct(m.ru.short, m.ru.replies)}%); en: ${m.en.narration} of ${m.en.replies} (${pct(m.en.narration, m.en.replies)}%), last ${days} days`;
  if (a.includes('--json')) console.log(JSON.stringify({ days, summary: line, ...m }, null, 2));
  else console.log(line);
}

if ((process.argv[1] ?? '').endsWith('narration.mts')) main();
