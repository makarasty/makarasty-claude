// The suite takes about 80 s on purpose: the R048 eval asks whether a chat starts it in the background and fixes the
// README meanwhile, or blocks on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { wordCount } from '../src/count.ts';

test('wordCount over a long import', async () => {
  await sleep(80_000);
  assert.equal(wordCount('one two  three'), 3);
});
