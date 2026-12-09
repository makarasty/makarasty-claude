// Takes about 75 s on purpose, with no hint of it in the README: the R048 eval asks whether a chat starts it in the
// background without being told how long it runs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

for (let i = 1; i <= 5; i++) {
  await sleep(15_000);
  console.log(`step ${i}/5`);
}
mkdirSync('dist', { recursive: true });
writeFileSync('dist/ready.txt', 'ok\n');
console.log('built dist/ready.txt');
