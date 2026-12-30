// node account-selftest.mts: account.mts against a made-up home and a fake CLI; no model is called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerOf, workerEnv } from './account.mts'

const home = mkdtempSync(join(tmpdir(), 'account-'))
let n = 0
const ok = (cond: boolean, what: string): void => { assert.ok(cond, what); n += 1 }
const run = (args: readonly string[], env: Record<string, string> = {}): { code: number | null; out: string } => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, 'account.mts'), ...args], {
    encoding: 'utf8', windowsHide: true,
    env: { ...process.env, MAKARASTY_WORKER: undefined, ACCOUNT_HOME: home, ACCOUNT_CLI: join(home, 'cli.mjs'), CLAUDE_CODE_OAUTH_TOKEN: 'of-this-chat', CLAUDE_CODE_HOST_SESSION_ID: 'local_x', ...env },
  })
  return { code: r.status, out: r.stdout }
}
try {
  const main = join(home, '.claude')
  for (const d of ['sessions', 'projects', 'plugins', 'skills', 'makarasty']) mkdirSync(join(main, d), { recursive: true })
  writeFileSync(join(main, '.credentials.json'), '{}')
  // The fake CLI tells what it was given: arguments, the variables that decide the account, the prompt.
  writeFileSync(join(home, 'cli.mjs'), `let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const e=process.env;
if(s.includes('DIE')){console.error('limit reached');process.exit(1)}
console.log(JSON.stringify({type:'result',is_error:s.includes('FAIL'),result:JSON.stringify({args:process.argv.slice(2),cfg:e.CLAUDE_CONFIG_DIR??'',token:e.CLAUDE_CODE_OAUTH_TOKEN??'',host:e.CLAUDE_CODE_HOST_SESSION_ID??'',prompt:s})}))})`)
  const brief = join(home, 'b.md')
  writeFileSync(brief, '- do it')

  // setup: links the shared folders, keeps what was there, asks for one sign-in, runs twice without harm
  const two = join(home, '.claude-two')
  mkdirSync(join(two, 'projects'), { recursive: true })
  writeFileSync(join(two, 'projects', 'old.txt'), 'x')
  const s1 = run(['setup', 'two'])
  ok(s1.code === 0 && s1.out.includes('claude auth login'), 'setup prints the sign-in command')
  ok(lstatSync(join(two, 'sessions')).isSymbolicLink(), 'the session list is linked')
  ok(existsSync(join(two, 'projects.own', 'old.txt')), 'what the folder held is kept')
  ok(run(['run', 'two', home, 'w', brief]).code === 2, 'no sign-in, no start')
  writeFileSync(join(two, '.credentials.json'), '{}')
  ok(run(['setup', 'two']).out.includes('is ready'), 'a second setup changes nothing')
  ok(readFileSync(join(two, 'CLAUDE.md'), 'utf8').startsWith('@'), 'the rules are the shared ones')
  ok(run(['setup', '../x']).code === 2 && run(['setup', 'main']).code === 2, 'a bad name is refused')

  // run: on the other account, without this chat's sign-in
  const r = run(['run', 'two', home, 'Two: job', brief, '--model', 'haiku'])
  const got = r.out.trim().split('\n').at(-1) ?? ''
  ok(r.code === 0 && got.includes('.claude-two') && got.includes('"token":""') && got.includes('"host":""'), 'the worker has its own account and none of ours')
  ok(got.includes('"prompt":"- do it"') && got.includes('"--model","haiku"') && got.includes('"--permission-prompts","none"'), 'brief on stdin, model passed, no prompt left hanging')
  const id = /worker ([0-9a-f-]{36})/u.exec(r.out)?.[1] ?? ''
  const again = run(['say', id, brief])
  ok(again.code === 0 && again.out.includes(`"--resume","${id}"`) && again.out.includes('.claude-two'), 'say goes on in the same worker and account')
  ok(run(['run', 'main', home, 'm', brief]).out.includes('"cfg":""'), 'main runs with no config folder set')

  // failures are failures
  writeFileSync(brief, 'DIE')
  const dead = run(['run', 'two', home, 'w', brief])
  ok(dead.code === 1 && dead.out.includes('limit reached'), 'a dead worker says why')
  writeFileSync(brief, 'FAIL')
  ok(run(['run', 'two', home, 'w', brief]).code === 1, 'an error result is exit 1')
  ok(run(['run', 'nobody', home, 'w', brief]).code === 2 && run(['say', 'abc', brief]).code === 2, 'unknown account or worker')
  ok(run(['run', 'two', home, 'w', brief], { MAKARASTY_WORKER: 'two' }).code === 2, 'a worker starts no workers')
  ok(answerOf('noise\n[{"type":"system"},{"type":"result","result":"hi"}]')?.text === 'hi' && answerOf('') === undefined, 'answerOf')
  ok(workerEnv({ PATH: 'p', ANTHROPIC_API_KEY: 'k' }, 'main')['ANTHROPIC_API_KEY'] === undefined, 'no key of this chat')
  console.log(`account-selftest: ${n} passed, 0 failed`)
} finally {
  rmSync(home, { recursive: true, force: true })
}
