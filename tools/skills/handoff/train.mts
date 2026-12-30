// A merge train for cloud work (train.md): prints the cloud sessions that prove one joined commit, and waits for their verdicts.
// Usage: node train.mts bodies <config.json> <sha> <branch> <joined branch>...   prints [{ job, body }], each body for RemoteTrigger create
//        node train.mts wait <config.json> <sha>   exit 0 everything green, 1 something red (named), 2 the time is over
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asRec, isRec } from '../lib/json.mts';

interface Run { readonly name: string; readonly parts: number; readonly command: string }
export interface Config {
  readonly repo: string;
  readonly url: string;
  readonly main: string;
  readonly environment: string;
  readonly coAuthor: string;
  readonly judge: string;
  readonly runner: string;
  /** Commands that publish their own result; {k} and {n} are the part. */
  readonly runs: readonly Run[];
  readonly install: string;
  readonly checks: readonly string[];
  /** Prints JSON with one { result } per run name; {sha} is the commit. */
  readonly result: string;
  readonly minutes: number;
}
export type Verdict = 'green' | 'red' | 'waiting';

const short = (sha: string): string => sha.slice(0, 10);
export const jobsOf = (sha: string): { review: string; checks: string } => ({ review: `review-${short(sha)}`, checks: `checks-${short(sha)}` });

/** A verdict counts only for this exact commit: one written for its predecessor says nothing about it. */
export function verdictOf(report: string, sha: string): Verdict {
  const line = /^VERDICT: (GREEN|APPROVED|RED|BLOCKED) ([0-9a-f]{40})$/mu.exec(report);
  if (!line || line[2] !== sha) return 'waiting';
  return line[1] === 'GREEN' || line[1] === 'APPROVED' ? 'green' : 'red';
}

/** The script a checks session runs: it publishes by itself, so nobody waits for the model to notice that it ended. */
export function checksScript(c: Config, sha: string): string {
  const job = jobsOf(sha).checks;
  return `#!/bin/bash
[ -d /opt/node24/bin ] && export PATH=/opt/node24/bin:$PATH
P=
pub(){ { printf '# ${job}\\n\\nVERDICT: %s ${sha}\\n\\n~~~\\n' "$1"; tail -c 12000 /tmp/out.txt; echo '~~~'; } > /tmp/RESULT.md
  T=$(printf '100644 blob %s\\tRESULT.md\\n' "$(git hash-object -w /tmp/RESULT.md)" | git mktree)
  P=$(printf 'Report: ${job} %s\\n\\nCo-authored-by: ${c.coAuthor}\\n' "$1" | git commit-tree "$T" \${P:+-p $P})
  for i in 1 2 3 4; do git push --quiet origin "$P:refs/heads/cloud-result/${job}" && break; sleep 5; done; }
date -u > /tmp/out.txt; pub RUNNING
BAD=0; : > /tmp/out.txt
step(){ if bash -c "$1" > /tmp/step.log 2>&1; then echo "ok   $1" >> /tmp/out.txt; else BAD=1; { echo "RED  $1"; tail -40 /tmp/step.log; } >> /tmp/out.txt; fi; }
${[c.install, ...c.checks].map((cmd) => `step '${cmd.replaceAll("'", String.raw`'\''`)}'`).join('\n')}
[ $BAD = 0 ] && pub GREEN || pub RED`;
}

const checksPrompt = (c: Config, sha: string, branch: string): string => `Run one check job and stop. Do exactly this, nothing else.
1. From the repository root: git fetch origin ${branch} && git checkout --detach ${sha}
2. Write this file to /tmp/job.sh exactly as it stands, with a quoted heredoc:
${checksScript(c, sha)}
3. Run it from the repository root as: bash /tmp/job.sh > /tmp/job.log 2>&1   with the Bash tool's run_in_background: true, and look every 2 minutes until it has ended. It publishes its own result.
Rules: change no file of the repository, commit nothing, do not fix, retry or investigate a failure. When it has ended, stop.`;

const runPrompt = (sha: string, branch: string, command: string): string => `Run ONLY these commands, in this order, from the repository root:
  git fetch origin ${branch}
  git checkout --detach ${sha}
  ${command} > /tmp/run.log 2>&1
Run the last one with the Bash tool's run_in_background: true, then \`tail -3 /tmp/run.log\` every two minutes until it has ended. It publishes its result itself.
Rules: change no file, commit nothing, push nothing, do not fix, retry or investigate a failure. When it has ended, report its last line and stop.`;

const reviewPrompt = (c: Config, sha: string, branch: string, joined: readonly string[]): string => `You are the strict reviewer of one joined commit. Read CLAUDE.md first. Change no file of the repository, push nothing but your report.
git fetch origin ${c.main} ${branch} && git checkout --detach ${sha}
Joined here: ${joined.join(', ')}. Read git log --oneline origin/${c.main}..${sha}, then git diff origin/${c.main}...${sha} file by file with the code around it.
Look for what tests do not catch: somebody sees or changes what they may not; data lost or overwritten; two works that contradict where they meet; a merge that kept only one side; a forgotten caller; a number that does not match its list; text that says something false. Prove each finding with file:line and the input that breaks it; no style remarks.
Report within 12 minutes: RESULT.md alone on branch cloud-result/${jobsOf(sha).review} (git switch --orphan in a second worktree). Its line 3 is exactly one of
VERDICT: APPROVED ${sha}
VERDICT: BLOCKED ${sha}
BLOCKED only for a fault that harms a person, data, permissions or a number. Below it: Blocking (proof and the smallest fix), Not blocking, What you did not read. End the commit message with: Co-authored-by: ${c.coAuthor}`;

const body = (c: Config, name: string, model: string, prompt: string): object => ({
  // without clear_mcp_connections every connector of the account is attached, the ones that write too
  name, enabled: true, clear_mcp_connections: true, run_once_at: new Date(Date.now() + 60_000).toISOString().replace(/\.\d+Z/u, 'Z'),
  job_config: { ccr: { environment_id: c.environment, product_surface: 'PRODUCT_SURFACE_CODE_REMOTE',
    session_context: { model, sources: [{ git_repository: { url: c.url } }], allowed_tools: ['preset:default', 'Bash', 'BashOutput', 'Read', 'Write', 'Edit', 'Glob', 'Grep'] },
    events: [{ data: { uuid: randomUUID(), session_id: '', type: 'user', parent_tool_use_id: null, message: { role: 'user', content: prompt } } }] } },
});

/** Review and checks first: they turn red soonest, and only about ten sessions start in a minute. */
export function bodies(c: Config, sha: string, branch: string, joined: readonly string[]): { job: string; body: object }[] {
  const { review, checks } = jobsOf(sha);
  return [
    { job: review, body: body(c, review, c.judge, reviewPrompt(c, sha, branch, joined)) },
    { job: checks, body: body(c, checks, c.runner, checksPrompt(c, sha, branch)) },
    ...c.runs.flatMap((r) => Array.from({ length: r.parts }, (_, i) => {
      const job = `${r.name}-${short(sha)}-${i + 1}of${r.parts}`;
      return { job, body: body(c, job, c.runner, runPrompt(sha, branch, r.command.replaceAll('{k}', String(i + 1)).replaceAll('{n}', String(r.parts)))) };
    })),
  ];
}

/** What the project's result command says about each run; no answer is a wait, never a pass. */
export function runVerdicts(c: Config, json: string): Map<string, Verdict> {
  let said: unknown;
  // Before the first result is published the command prints no JSON.
  try { said = JSON.parse(json); } catch { said = {}; }
  return new Map(c.runs.map((r) => { const v = asRec(asRec(said)[r.name])['result']; return [r.name, v === 'green' || v === 'red' ? v : 'waiting']; }));
}

const isConfig = (x: unknown): x is Config => isRec(x) && Array.isArray(x['runs']) && Array.isArray(x['checks']) && typeof x['minutes'] === 'number'
  && ['repo', 'url', 'main', 'environment', 'coAuthor', 'judge', 'runner', 'install', 'result'].every((k) => typeof x[k] === 'string');

async function wait(c: Config, sha: string): Promise<number> {
  const git = (args: string[]): string => spawnSync('git', args, { cwd: c.repo, encoding: 'utf8' }).stdout;
  const end = Date.now() + c.minutes * 60_000;
  let last = '';
  let mute = false;
  while (Date.now() < end) {
    git(['fetch', '-q', 'origin', '+refs/heads/cloud-result/*:refs/remotes/origin/cloud-result/*']);
    const all = new Map<string, Verdict>(Object.values(jobsOf(sha)).map((j) => [j, verdictOf(git(['show', `origin/cloud-result/${j}:RESULT.md`]), sha)]));
    const [cmd = '', ...args] = c.result.replaceAll('{sha}', sha).split(' ');
    const said = spawnSync(cmd, args, { cwd: c.repo, encoding: 'utf8' });
    // A result command of an older checkout printed text instead of JSON, and the wait looked like slow tests for 25 minutes (2026-12-29).
    if (!mute && !said.stdout.trimStart().startsWith('{')) { mute = true; console.log(`${c.result} prints no JSON: ${(said.stdout + said.stderr).trim().split('\n')[0] ?? ''}`); }
    for (const [k, v] of runVerdicts(c, said.stdout)) all.set(k, v);
    const is = (v: Verdict): string[] => [...all].filter(([, x]) => x === v).map(([k]) => k);
    if (is('red').length > 0) { console.log(`RED ${sha}: ${is('red').join(' ')}`); return 1; }
    if (is('waiting').length === 0) { console.log(`ALL GREEN ${sha}`); return 0; }
    const now = is('waiting').join(' ');
    if (now !== last) console.log(`${new Date().toLocaleTimeString('en-GB')} waiting: ${now}`);
    last = now;
    await new Promise<void>((done) => { setTimeout(done, 15_000); });
  }
  console.log(`TIME OVER ${sha}: ${last}`);
  return 2;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what = '', file = '', sha = '', branch = '', ...joined] = process.argv.slice(2);
  if (file === '' || !/^[0-9a-f]{40}$/u.test(sha) || (what !== 'wait' && (what !== 'bodies' || branch === ''))) { console.error('train.mts bodies <config.json> <40-digit sha> <branch> <joined>... | wait <config.json> <sha>'); process.exit(4); }
  const c: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isConfig(c)) { console.error(`${file}: a field is missing (train.md names them)`); process.exit(4); }
  if (what === 'wait') process.exit(await wait(c, sha));
  const there = execFileSync('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd: c.repo, encoding: 'utf8' }).slice(0, 40);
  if (there !== sha) { console.error(`${branch} on origin is ${there === '' ? 'missing' : there}, not ${sha}: push it first`); process.exit(4); }
  console.log(JSON.stringify(bodies(c, sha, branch, joined)));
}
