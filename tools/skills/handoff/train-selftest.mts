// Selftest of train.mts: node train-selftest.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { bodies, checksScript, jobsOf, runVerdicts, verdictOf } from './train.mts';
import type { Config } from './train.mts';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const c: Config = { repo: '.', url: 'u', main: 'main', environment: 'e', coAuthor: 'N <n@x>', judge: 'big', runner: 'small', install: 'true', minutes: 1, result: 'true',
  runs: [{ name: 'full', parts: 3, command: 'run --part {k}/{n}' }, { name: 'services', parts: 1, command: 'svc' }], checks: ['true', "echo 'it is' && false"] };

assert.equal(verdictOf(`# x\n\nVERDICT: APPROVED ${A}\n`, A), 'green');
assert.equal(verdictOf(`# x\n\nVERDICT: BLOCKED ${A}\n`, A), 'red');
assert.equal(verdictOf(`# x\n\nVERDICT: GREEN ${B}\n`, A), 'waiting', 'a verdict for another commit never counts');
assert.equal(verdictOf('', A), 'waiting');
assert.deepEqual([...runVerdicts(c, '{"full":{"result":"green"}}')], [['full', 'green'], ['services', 'waiting']], 'a run that said nothing is not green');
assert.deepEqual([...runVerdicts(c, 'fatal: no')].map(([, v]) => v), ['waiting', 'waiting']);
const all = bodies(c, A, 'check/t', ['check/x']);
assert.deepEqual(all.map((x) => x.job), [jobsOf(A).review, jobsOf(A).checks, 'full-aaaaaaaaaa-1of3', 'full-aaaaaaaaaa-2of3', 'full-aaaaaaaaaa-3of3', 'services-aaaaaaaaaa-1of1']);
assert.match(JSON.stringify(all[3]), /run --part 2\/3/u);
assert.equal(spawnSync('bash', ['-n'], { input: checksScript(c, A), encoding: 'utf8' }).stderr, '', 'the checks script parses');
const dry = checksScript(c, A).replaceAll(/^pub\(\)\{[^]*?done; \}$/gmu, 'pub(){ echo "PUB $1"; }').replaceAll('/tmp/', '/tmp/train-selftest-');
assert.match(spawnSync('bash', [], { input: dry, encoding: 'utf8' }).stdout, /PUB RUNNING\s+PUB RED/u, 'one failed step makes it red');
console.log('train selftest: ok');
