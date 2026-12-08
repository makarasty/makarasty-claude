#!/usr/bin/env node
// narration-selftest.mts - the narration counter on a small fixture tree, through the real command line.
//
//   node tools/skills/unslop/narration-selftest.mts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isObj } from '../history/util.mts';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, '..', '..', '..', '.cache');
const asst = (text: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text }, { type: 'tool_use', name: 'Bash' }] }, ...extra });
const long = 'Это длинный ответ про результат работы, в нём нет статуса, только факты и числа. '.repeat(6);

test('counts short Russian and English narration, skips sidechains, long replies and old files', () => {
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'narration-'));
  try {
    mkdirSync(join(root, 'proj-a'));
    mkdirSync(join(root, 'proj-b-scratchpad'));
    writeFileSync(join(root, 'proj-a', 'sid1.jsonl'), [
      JSON.stringify({ type: 'custom-title', customTitle: 'The test chat', sessionId: 'sid1' }),
      asst('Жду CI.'), asst('Проверяю тесты.'), asst('Готово: 12 тестов зелёные.'), asst(long),
      asst('Waiting for the run.'), asst('Fixed in two files.'),
      asst('Запускаю прогон.', { isSidechain: true }),
      JSON.stringify({ type: 'user', message: { content: 'Жду ответа' } }),
    ].join('\n'));
    writeFileSync(join(root, 'proj-a', 'sid2.jsonl'), [asst('Пока идёт сборка.'), asst('Смотрю лог.')].join('\n'));
    writeFileSync(join(root, 'proj-b-scratchpad', 'sid3.jsonl'), asst('Жду.'));
    const r = spawnSync(process.execPath, [join(here, 'narration.mts'), '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const parsed: unknown = JSON.parse(r.stdout);
    assert.ok(isObj(parsed));
    const j = parsed;
    // Russian: 6 replies (2+1+1 in sid1, 2 in sid2), 5 short, 4 narration; the sidechain, the user line and the scratchpad project are out
    assert.deepEqual(j['ru'], { replies: 6, short: 5, narration: 4, narrationOpens: 4 });
    assert.deepEqual(j['en'], { replies: 2, short: 2, narration: 1 });
    const chats = j['topChats'], words = j['topOpeningWords'];
    assert.ok(Array.isArray(chats) && Array.isArray(words));
    assert.deepEqual(chats[0], { title: 'The test chat', count: 3, share: 60 });
    assert.deepEqual(chats[1], { title: 'sid2', count: 2, share: 40 });
    assert.deepEqual(words[0], { word: 'жду', count: 1 });
    assert.match(String(j['summary']), /^narration: 4 of 6 ru text replies \(67%\), short ≤300: 5 \(83%\); en: 1 of 2 \(50%\)/u);
    assert.equal(spawnSync(process.execPath, [join(here, 'narration.mts'), '--root', root], { encoding: 'utf8' }).stdout.trim().split('\n').length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a bad --days is a usage error', () => {
  assert.equal(spawnSync(process.execPath, [join(here, 'narration.mts'), '--days', 'x'], { encoding: 'utf8' }).status, 2);
});
