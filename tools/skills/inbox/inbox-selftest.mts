#!/usr/bin/env node
// inbox-selftest.mts - inbox.mts against a temporary config dir: an item a chat wrote is listed explained, the first
// answer wins and a second is refused, a waiter gets the answer, a push goes out once (notify's dry-run sink), an expired
// item is swept, and the inbox chat never lists its own items. About two seconds, no network.
//   node tools/skills/inbox/inbox-selftest.mts      exit 0 = every check passed

import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONSENT, continueAnswer } from './core.mts'
import type { Item, Question } from './core.mts'
import { mainProf } from './cli.mts'
import { asList, asRec, parse, str, strList } from '../lib/json.mts'
import type { Rec } from '../lib/json.mts'

const cli = join(dirname(fileURLToPath(import.meta.url)), 'inbox.mts')
const tmp = join(tmpdir(), `inbox-selftest-${process.pid}`)
const root = join(tmp, 'makarasty', 'inbox')
const sink = join(tmp, 'sent')
// never the machine's real chats
const env = { ...process.env, CLAUDE_CONFIG_DIR: tmp, NOTIFY_DRY_RUN: sink, CLAUDE_CODE_SESSION_ID: 'inboxChat', CLAUDE_CODE_ACCOUNT_UUID: 'my-account', INBOX_PROFILES_DIR: join(tmp, 'no-profiles'), INBOX_AGENTS: '[]', CLAUDE_CODE_HOST_SESSION_ID: '' }
let fail = 0
let pass = 0
const check = (name: string, ok: boolean, detail = ''): void => { if (ok) pass++; else fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`) }
/** The element of a list, or '' when there is none. */
const nth = (xs: readonly string[], i: number): string => xs[i] ?? ''
const run = (args: string[], input = '') => spawnSync(process.execPath, [cli, ...args], { env, input, encoding: 'utf8' })

const Q = 'Какую базу взять для отчётов?'
/** A JSON file or text as a record ({} when it is not one). */
const readJ = (p: string): Rec => asRec(parse(readFileSync(p, 'utf8')))
const item = (o: Rec): Rec => ({ kind: 'ask', at: Date.now() - 5 * 60e3, session: 'chatA', cwd: 'C:\\work\\reports-app', chat: 'Сделай выгрузку (chatA)', context: 'assistant: в проекте уже есть Postgres', questions: [{ question: Q, options: [{ label: 'Postgres' }, { label: 'SQLite', description: 'файл рядом с отчётом' }] }], ...o })
const put = (it: Rec): void => { mkdirSync(join(root, 'items'), { recursive: true }); writeFileSync(join(root, 'items', `${str(it['id'])}.json`), JSON.stringify(it)) }

try {
  check('on writes the switch', run(['on']).status === 0 && existsSync(join(tmp, 'makarasty', 'inbox.on')))
  const watch = (k: string, mark: string = new Date().toISOString()) => { mkdirSync(join(root, 'reports', 'on'), { recursive: true }); writeFileSync(join(root, 'reports', 'on', k), mark) }
  // the inbox watches only the chats it started or he named
  watch('chatA')
  put(item({ id: 'chatA~t1', host: 'local_aaaa', account: 'other-account', explain: 'Чат делает выгрузку и спрашивает, какую базу взять.' }))
  // the inbox chat's own: never listed there
  put(item({ id: 'inboxChat~t9', session: 'inboxChat' }))
  // asked and answered more than a day ago: swept
  put(item({ id: 'chatB~old', at: Date.now() - 25 * 3600e3 }))
  mkdirSync(join(root, 'answers'), { recursive: true }); writeFileSync(join(root, 'answers', 'chatB~old.json'), JSON.stringify({ id: 'chatB~old', at: Date.now() - 25 * 3600e3, by: 'chat' }))

  const list = run(['list'])
  check('list shows the item explained, with its question and options', list.status === 0 && list.stdout.includes('reports-app — question, waiting 5 min') &&
    list.stdout.includes('Plainly: Чат делает выгрузку') && list.stdout.includes(Q) && list.stdout.includes('- SQLite: файл рядом с отчётом') &&
    list.stdout.includes('Chat on another account: open it with `inbox.mts open chatA~t1`'), list.stdout)
  check('list skips the inbox chat\'s own item and marks it as the inbox', !list.stdout.includes('inboxChat~t9') && readFileSync(join(root, 'self'), 'utf8') === 'inboxChat')
  check('an answered item a day old is swept', !list.stdout.includes('chatB~old') && !existsSync(join(root, 'items', 'chatB~old.json')))

  // A waiter (the asking chat's hook) blocks until the inbox answers.
  const waiter = spawn(process.execPath, [cli, 'wait', 'chatA~t1', '20000'], { env })
  let out = ''
  waiter.stdout.on('data', (d: Buffer) => { out += d.toString() })
  const exited = new Promise<number | null>((r) => { waiter.on('exit', (code) => { r(code) }) })
  const bad = run(['answer', 'chatA~t1', '{"some other question":"x"}'])
  check('an answer missing a question is refused', bad.status === 1 && bad.stderr.includes('no answer for'), bad.stderr)
  const a = run(['answer', 'chatA~t1'], JSON.stringify({ [Q]: 'SQLite' }))
  check('the first answer is written', a.status === 0, a.stderr)
  check('the waiter gets it', (await exited) === 0 && asRec(asRec(parse(out))['answers'])[Q] === 'SQLite' && asRec(parse(out))['by'] === 'inbox', out)
  const second = run(['answer', 'chatA~t1', 'Postgres'])
  check('a second answer is refused and names who answered', second.status === 1 && second.stdout.includes('from the inbox'), second.stdout)
  check('done after an answer changes nothing', run(['done', 'chatA~t1']).stdout.includes('already answered') && readJ(join(root, 'answers', 'chatA~t1.json'))['by'] === 'inbox')
  check('an answered item leaves the list', run(['list']).stdout.includes('nothing pending'))

  put(item({ id: 'chatA~t2', kind: 'choice', ask: 'Запушить ветку fix-login?', actions: ['Да, пушь', 'Не сейчас'], questions: undefined }))
  check('a single-label answer fits a box', run(['answer', 'chatA~t2', 'Да, пушь']).status === 0 && readJ(join(root, 'answers', 'chatA~t2.json'))['choice'] === 'Да, пушь')

  put(item({ id: 'chatA~t3' }))
  const t = Date.now()
  check('wait times out with exit 3', run(['wait', 'chatA~t3', '600']).status === 3 && Date.now() - t < 5000)
  const p1 = run(['push', 'chatA~t3']), p2 = run(['push', 'chatA~t3'])
  const sent = existsSync(sink) ? readFileSync(sink, 'utf8').trim().split('\n') : []
  check('one push, once, naming the project and the question', p1.status === 0 && p2.status === 0 && sent.length === 1 && nth(sent, 0).includes('reports-app') && nth(sent, 0).includes(Q), `${p1.stderr} ${sent.join(' / ')}`)
  check('with no profile the phone message is English', nth(sent, 0).includes('reports-app · question · '), nth(sent, 0))
  // The chat's account is named by the desktop profile that holds its uuid; main is named too, an unknown uuid never printed.
  const acctProf = join(tmp, 'acct-profiles')
  for (const [name, uuid] of [['dev2', 'acc-dev2'], ['main', 'acc-main']] as const) mkdirSync(join(acctProf, name, 'claude-code-sessions', uuid, 'org'), { recursive: true })
  const pushAs = (id: string, account: string): string => {
    put(item({ id, account }))
    spawnSync(process.execPath, [cli, 'push', id], { env: { ...env, INBOX_PROFILES_DIR: acctProf }, encoding: 'utf8' })
    const line = readFileSync(sink, 'utf8').trim().split('\n').at(-1) ?? ''
    rmSync(join(root, 'items', `${id}.json`))
    return line
  }
  check('the phone question names the chat account after the project', pushAs('chatA~dev2', 'acc-dev2').includes('reports-app · dev2 · question · '))
  check('main is named too', pushAs('chatA~main', 'acc-main').includes('reports-app · main · question · '))
  const unknownPush = pushAs('chatA~unk', 'acc-unknown')
  check('an unknown account is left out and its uuid never printed', unknownPush.includes('reports-app · question · ') && !unknownPush.includes('acc-unknown'), unknownPush)
  const profile = join(tmp, 'makarasty', 'profile.md')
  writeFileSync(profile, 'Language: Russian, plain and short.')
  put(item({ id: 'chatA~t3r' })); run(['push', 'chatA~t3r']); run(['answer', 'chatA~t3r', 'Postgres'])
  check('with Language: Russian it is the Russian one', (readFileSync(sink, 'utf8').trim().split('\n').pop() ?? '').includes('reports-app · вопрос · '))
  rmSync(profile)
  const nTwo = existsSync(sink) ? readFileSync(sink, 'utf8').trim().split('\n').length : 0
  put(item({ id: 'chatA~two', questions: [{ question: Q, options: [{ label: 'Postgres' }] }, { question: 'Какой порт?', options: [{ label: '5432' }] }] })); run(['push', 'chatA~two'])
  const two = readFileSync(sink, 'utf8').trim().split('\n').slice(nTwo)
  check('a dialog of two questions goes to the phone as two messages, 1 of 2 and 2 of 2', two.length === 2 && nth(two, 0).includes(Q) && nth(two, 0).includes('· question 1 of 2 ·') && nth(two, 1).includes('Какой порт?') && nth(two, 1).includes('· question 2 of 2 ·'), two.join(' / '))
  check('and the phone\'s gathered answers close it as one', run(['answer', 'chatA~two'], JSON.stringify({ [Q]: 'Postgres', 'Какой порт?': '5432' })).status === 0)
  // A push that fails leaves no marker, so the next tick retries it.
  put(item({ id: 'chatA~t4' }))
  const sentN = () => (existsSync(sink) ? readFileSync(sink, 'utf8').trim().split('\n').length : 0)
  // a folder as the sink: notify cannot write it
  const mark4 = join(root, 'pushed', 'chatA~t4')
  const failedPush = (id: string) => spawnSync(process.execPath, [cli, 'push', id], { env: { ...env, NOTIFY_DRY_RUN: tmp }, encoding: 'utf8' })
  const failed = failedPush('chatA~t4')
  check('a failed push keeps an attempt record, not the pushed mark', failed.status === 1 && readJ(mark4)['fails'] === 1, failed.stderr)
  const n0 = sentN()
  check('no retry within 5 minutes', run(['push', 'chatA~t4']).status === 0 && sentN() === n0 && readJ(mark4)['fails'] === 1)
  writeFileSync(mark4, JSON.stringify({ fails: 1, at: Date.now() - 6 * 60e3 }))
  check('after 5 minutes the push is retried and goes out', run(['push', 'chatA~t4']).status === 0 && sentN() === n0 + 1 && readFileSync(mark4, 'utf8') === '')
  put(item({ id: 'chatA~t5' }))
  writeFileSync(join(root, 'pushed', 'chatA~t5'), JSON.stringify({ fails: 3, at: Date.now() - 3600e3 }))
  check('after 3 failed tries it gives up', run(['push', 'chatA~t5']).status === 0 && sentN() === n0 + 1)
  // Nothing the phone can do nothing with, or that no longer waits (2026-11-17: cards of started sessions came to Telegram).
  put(item({ id: 'chatA~c1', kind: 'card', title: 'Чистка логов', taskId: 'task_ab12cd34', questions: undefined }))
  check('a card is never pushed to the phone', run(['push', 'chatA~c1']).status === 0 && sentN() === n0 + 1)
  put(item({ id: 'chatA~b1', kind: 'choice', ask: 'Удалить старые отчёты?', actions: ['Да'], questions: undefined, at: Date.now() - 13 * 3600e3 }))
  const oldBox = run(['push', 'chatA~b1'])
  check('a box over 12 h old is not pushed, and is marked so no tick tries again', oldBox.status === 0 && sentN() === n0 + 1 && existsSync(join(root, 'pushed', 'chatA~b1')) && oldBox.stdout.includes('no longer waits'), oldBox.stdout)
  run(['done', 'chatA~c1']); run(['done', 'chatA~b1'])
  check('a failed push says "failed", never "pushed"', failed.stderr.includes('push failed') && !(failed.stdout + failed.stderr).includes('pushed'), failed.stderr)
  // Every result has its line in telegram/push.jsonl, with no word of the question.
  const plog = join(tmp, 'makarasty', 'telegram', 'push.jsonl')
  const logged = (id: string): Rec[] => (existsSync(plog) ? readFileSync(plog, 'utf8') : '').split('\n').filter((l) => l !== '').map((l) => asRec(parse(l))).filter((l) => l['id'] === id)
  const events = (id: string): string => logged(id).map((l) => `${str(l['event'])}:${str(l['why'])}`).join('|')
  check('push log: a failed try with its reason, then the one that went out', /^failed:dry-run failed: .+\|sent:$/u.test(events('chatA~t4')) && logged('chatA~t4')[0]?.['attempt'] === 1, events('chatA~t4'))
  check('push log: a stale box says why', events('chatA~b1').startsWith('skipped:the question is 13 h old'), events('chatA~b1'))
  put(item({ id: 'chatA~d1' })); run(['done', 'chatA~d1']); run(['done', 'chatA~d1'])
  check('push log: answered in the chat before the delay, once; an item already pushed gets no such line', events('chatA~d1') === 'skipped:answered before the delay' && (run(['done', 'chatA~t4']), !events('chatA~t4').includes('answered')), events('chatA~d1'))
  run(['skipped', 'chatA', 'the chat is muted'])
  check('push log: a skip the hook names', events('chatA') === 'skipped:the chat is muted' && !readFileSync(plog, 'utf8').includes(Q), events('chatA'))
  // Pictures the chat showed for its question stand inside it, one message; one that is gone never holds the question.
  const pic = (name: string): string => { const p = join(tmp, name); writeFileSync(p, 'x'); return p }
  const since = (n: number): string[] => readFileSync(sink, 'utf8').trim().split('\n').slice(n)
  const looks = [{ question: 'Какой вид карточек взять?', options: [{ label: '2, широкие', description: 'Видно адрес.' }, { label: '1, узкие', description: 'Больше на экране.' }] }]
  const shown = [{ path: pic('1-a.png'), caption: 'карточки' }, { path: join(tmp, 'gone.png'), caption: 'карточки' }, { path: pic('2-c.webp'), caption: 'карточки' }]
  let at0 = sentN()
  put(item({ id: 'chatA~pic', questions: looks, pictures: shown }))
  const pp = run(['push', 'chatA~pic'])
  check('the pictures stand above the question in the same message, in the order of the numbers, then each option with its words', pp.status === 0 && since(at0).length === 1 && /\[photo\] 1-a\.png \| \[photo\] 2-c\.webp \|.*<b>1, узкие<\/b> \| Больше на экране\. .*<b>2, широкие<\/b> \| Видно адрес\./u.test(nth(since(at0), 0)), since(at0).join(' / '))
  check('push log: the missing picture by its number, then the question with the count', logged('chatA~pic').length === 2 && logged('chatA~pic')[0]?.['picture'] === 2 && str(logged('chatA~pic')[0]?.['why']).includes('no such file') && logged('chatA~pic')[1]?.['pictures'] === 2 && logged('chatA~pic')[1]?.['of'] === 3, events('chatA~pic'))
  at0 = sentN()
  put(item({ id: 'chatA~nopic', questions: looks, pictures: shown }))
  spawnSync(process.execPath, [cli, 'push', 'chatA~nopic'], { env: { ...env, MAKARASTY_PHONE_PICTURES: 'off' }, encoding: 'utf8' })
  check('MAKARASTY_PHONE_PICTURES=off: the question without them', since(at0).length === 1 && nth(since(at0), 0).includes('Какой вид карточек') && !nth(since(at0), 0).includes('[photo]'), since(at0).join(' / '))
  at0 = sentN()
  put(item({ id: 'chatA~other', pictures: shown }))
  run(['push', 'chatA~other'])
  check('pictures the question is not about stay on the computer, and the log says how many', since(at0).length === 1 && nth(since(at0), 0).includes(Q) && !nth(since(at0), 0).includes('[photo]') && logged('chatA~other').at(-1)?.['pictures'] === 0 && logged('chatA~other').at(-1)?.['of'] === 3, since(at0).join(' / '))
  at0 = sentN()
  put(item({ id: 'chatA~again', questions: looks, pictures: shown }))
  writeFileSync(join(root, 'pushed', 'chatA~again'), JSON.stringify({ fails: 1, at: Date.now() - 6 * 60e3 }))
  run(['push', 'chatA~again'])
  check('a retry after a failed upload sends the question without its pictures', since(at0).length === 1 && nth(since(at0), 0).includes('Какой вид карточек') && !nth(since(at0), 0).includes('[photo]'), since(at0).join(' / '))
  for (const id of ['t4', 'pic', 'nopic', 'other', 'again']) run(['done', `chatA~${id}`])
  const nLog = sentN()
  // No notify channel (no dry-run sink, empty config dir): no attempt, no record, no "pushed", one "phone pushes off" line.
  const bare = { ...env, NOTIFY_DRY_RUN: '' }, runBare = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { env: bare, encoding: 'utf8' })
  put(item({ id: 'chatA~t6' }))
  const nc = runBare(['push', 'chatA~t6'])
  check('no channel: push makes no attempt, no record, and says nothing went out', nc.status === 0 && !existsSync(join(root, 'pushed', 'chatA~t6')) && sentN() === nLog && !/pushed(?! off)/u.test(nc.stdout) && nc.stdout.includes('no push'), nc.stdout + nc.stderr)
  check('channels says none without a config', runBare(['channels']).stdout.includes('channels: none') && run(['channels']).stdout.includes('channels: yes'))
  check('on and status say "phone pushes off" with no channel, and not with one', runBare(['on']).stdout.includes('phone pushes off: no notify channel') && runBare(['status']).stdout.includes('phone pushes off') && run(['status']).stdout.includes('phone pushes: on'))
  run(['done', 'chatA~t4']); run(['done', 'chatA~t5']); run(['done', 'chatA~t6'])
  check('the chat answering itself closes the item', run(['done', 'chatA~t3']).stdout.includes('done') && readJ(join(root, 'answers', 'chatA~t3.json'))['by'] === 'chat')
  // open: finds the profile that holds the chat and hands the link to that profile's app copy (dry run prints it)
  const host = 'local_9fe89352-d54d-4073-874d-1806f8dacf22'
  const prof = join(tmp, 'profiles')
  mkdirSync(join(prof, 'acct2', 'claude-code-sessions', 'acc', 'org'), { recursive: true })
  writeFileSync(join(prof, 'acct2', 'claude-code-sessions', 'acc', 'org', `${host}.json`), '{}')
  // The running windows as Win32_Process rows: acct2 from its renamed copy (plus a renderer child to skip), main from
  // the installed app; the link goes to that exe with the same --user-data-dir, never to the bare claude:// handler.
  const exe2 = 'C:\\Apps\\acct2\\Claude-acct2.exe'
  const procs = [`${exe2}|"${exe2}" --type=renderer --user-data-dir="${join(prof, 'acct2')}"`, `${exe2}|"${exe2}" --user-data-dir="${join(prof, 'acct2')}"`, 'C:\\WA\\Claude.exe|"C:\\WA\\Claude.exe" --user-data-dir="C:\\other\\main"'].join('\n')
  const runP = (argv: string[], ps: string = procs) => spawnSync(process.execPath, [cli, ...argv], { env: { ...env, INBOX_PROFILES_DIR: prof, INBOX_DRY_OPEN: '1', INBOX_PROCS: ps }, encoding: 'utf8' })
  const o = runP(['open', host])
  check('open hands the unquoted link to the running window of the profile that holds the chat', o.status === 0 && o.stdout.startsWith(exe2) && !o.stdout.includes('--type=') && o.stdout.includes(`--user-data-dir="${join(prof, 'acct2')}"`) && o.stdout.includes(` claude://claude.ai/epitaxy/${host}`) && !o.stdout.includes('"claude://'), o.stdout + o.stderr)
  const o2 = runP(['open', 'local_00000000-0000-0000-0000-000000000000'])
  check('a chat in no profile is refused, not sent to the bare link handler (it opened a fresh signed-out app)', o2.status === 1 && !o2.stdout.includes('cmd'), o2.stdout + o2.stderr)
  const o3 = runP(['open', host], '')
  check('no running window of that profile: refused', o3.status === 1 && o3.stderr.includes('no running app window for profile acct2'), o3.stdout + o3.stderr)
  // mainProf: main wins, else the first folder that is a profile (has claude-code); apps, a folder of app copies, never is.
  const mp = (dirs: string[], prof2: string[] = []) => { const d = join(tmp, `mp-${mpN++}`); for (const n of dirs) mkdirSync(join(d, n), { recursive: true }); for (const n of prof2) mkdirSync(join(d, n, 'claude-code'), { recursive: true }); const was = process.env['INBOX_PROFILES_DIR']; process.env['INBOX_PROFILES_DIR'] = d; try { return mainProf() } finally { if (was === undefined) delete process.env['INBOX_PROFILES_DIR']; else process.env['INBOX_PROFILES_DIR'] = was } }
  let mpN = 0
  check('mainProf: a profiles folder holding only apps has no profile', mp(['apps']) === undefined)
  check('mainProf: apps is skipped, the real profile dev is taken', mp(['apps'], ['dev']) === 'dev')
  check('mainProf: main is preferred over another profile', mp([], ['dev', 'main']) === 'main')
  // Two chats of acct2, the later-shown one is what its window shows now: start sends the window back to it.
  const seen = join(prof, 'acct2', 'claude-code-sessions', 'acc', 'org'), shownNow = 'local_11111111-1111-1111-1111-111111111111'
  writeFileSync(join(seen, `${shownNow}.json`), JSON.stringify({ lastFocusedAt: 2000 })); writeFileSync(join(seen, 'local_22222222-2222-2222-2222-222222222222.json'), JSON.stringify({ lastFocusedAt: 1000 }))
  // start: consent, kill switch, mode, gate, RAM floor, lock, journal, ledger. Nothing launches an app: the gate and the RAM
  // read are overridden by env, and the CLI turn is never reached except through a journal already at cli-done.
  // every prompt gets its own session id: the mark is the prompt (at + session), so equal timestamps must not collide
  let wn = 0
  const wrote = (text: string, ago: number = 1000) => { mkdirSync(root, { recursive: true }); appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now() - ago, session: `chatP${++wn}`, text })}\n`) }
  wrote('Please   start a NEW chat for the Cross-Account work, thanks')
  wrote('an ancient request to start the oldest chat', 25 * 3600e3)
  for (const w of ['second quote words here', 'third quote words here', 'fourth quote words here', 'fifth quote words here', 'sixth quote words here', 'eighth quote words here']) wrote(`запусти чат: ${w}`)
  wrote('please start a chat for me okay')
  // his, but no start verb and no chat name
  wrote('these words ask for nothing in particular')
  // names the chat
  wrote('worker-zz needs the report numbers fixed')
  const LONG = 'this is a deliberately long request to start a chat on the other account, with many many words in it, please'
  wrote(LONG)
  const Q1 = 'start a new chat for the cross-account'
  const S = (argv: string[], x: Record<string, string> = {}) => spawnSync(process.execPath, [cli, ...argv], { env: { ...env, INBOX_PROFILES_DIR: prof, INBOX_PROCS: procs, ...x }, encoding: 'utf8' })
  // The same, async: `file` appears after `delay` ms (the app importing the chat while start waits for it).
  const SA = (argv: string[], x: Record<string, string>, file: string, delay = 1000) => new Promise((res: (r: {status: number | null, out: string}) => void) => {
    const p = spawn(process.execPath, [cli, ...argv], { env: { ...env, INBOX_PROFILES_DIR: prof, INBOX_PROCS: procs, ...x } }); let text = ''
    p.stdout.on('data', (d: Buffer) => { text += d.toString() }); p.stderr.on('data', (d: Buffer) => { text += d.toString() })
    setTimeout(() =>{  writeFileSync(file, '{}'); }, delay)
    p.on('exit', (status) =>{  res({ status, out: text }); })
  })
  // the window wait never runs out here, but in its own check
  const OPEN = { INBOX_FREEMEM: '99999999999', INBOX_FG: 'other', INBOX_START_WAIT_MIN: '99999999' }
  const sha = (s: string) => createHash('sha1').update(s).digest('hex')
  const jfile = (name: string) => join(root, 'starts', `${sha(`acct2|${tmp}|${name}`)}.json`)
  const jget = (name: string): Rec => { try { return asRec(JSON.parse(readFileSync(jfile(name), 'utf8'))) } catch { return {} } }
  const jstate = (name: string): unknown => jget(name)['state']
  const usedN = () => (existsSync(join(root, 'said-used')) ? readdirSync(join(root, 'said-used')).length : 0)
  const ledgerPath = join(tmp, 'makarasty', 'coord', 'dispatch.jsonl')
  const ledger = (): Rec[] => (existsSync(ledgerPath) ? readFileSync(ledgerPath, 'utf8').trim().split('\n').map((l) => asRec(parse(l))) : [])
  const lastRow = (): Rec => ledger().at(-1) ?? {}
  const st = runP(['start', 'acct2', tmp, 'test', '--model', 'opus', 'cross-account', '--switches-window', '--mode', 'plan', '--said', Q1])
  for (const f of [shownNow, 'local_22222222-2222-2222-2222-222222222222']) rmSync(join(seen, `${f}.json`))
  const sid = /--session-id ([0-9a-f-]{36}) -n test cross-account --model opus --permission-mode plan/u.exec(st.stdout)?.[1]
  check('start names a CLI turn in the folder and hands its id to that profile through claude://resume', st.status === 0 && st.stdout.startsWith(`cd ${tmp}`) && sid !== undefined && st.stdout.includes(exe2) && st.stdout.includes(` claude://resume?session=${sid}`) && !st.stdout.includes('"claude://'), st.stdout + st.stderr)
  check('start then sends that window back to the chat it showed (highest lastFocusedAt)', st.stdout.includes(`back: claude://claude.ai/epitaxy/${shownNow}`), st.stdout)
  const st2 = runP(['start', 'acct2', tmp, 'test', 'cross-account', '--said', Q1])
  check('a dry run writes nothing under the root: no journal, no mark, no ledger row, no lock, no folders', st2.status === 0 && !existsSync(jfile('test cross-account')) && usedN() === 0 && ledger().length === 0 && !existsSync(join(root, 'starts')) && !existsSync(join(root, 'said-used')))
  check('--said missing is refused (2)', S(['start', 'acct2', tmp, 'x'], OPEN).status === 2)
  check('words under 15 characters or 3 words are refused even when they match a prompt', S(['start', 'acct2', tmp, 'x', '--said', 'start a chat'], { ...OPEN, INBOX_FG: 'claude' }).status === 2 && S(['start', 'acct2', tmp, 'x', '--said', 'startachatforme-ok'], { ...OPEN, INBOX_FG: 'claude' }).status === 2 && !existsSync(jfile('x')))
  check('a profile that does not exist is refused', S(['start', 'nosuch', tmp, 'x', '--said', Q1], OPEN).status === 2)
  const oldQ = S(['start', 'acct2', tmp, 'old', '--said', 'start the oldest chat'], OPEN)
  check('words older than 24 h are refused', oldQ.status === 2 && oldQ.stderr.includes('no matching words of the person in the last 24 h') && !existsSync(jfile('old')), oldQ.stderr)
  check('words the person never typed are refused', S(['start', 'acct2', tmp, 'nope', '--said', 'deploy it to production'], OPEN).status === 2 && !existsSync(jfile('nope')))
  const noVerb = runP(['start', 'acct2', tmp, 'nv', '--said', 'ask for nothing in particular'])
  check('his words with no start verb and no chat name are refused', noVerb.status === 2 && noVerb.stderr.includes('asks for no start') && !existsSync(jfile('nv')), noVerb.stderr)
  appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now(), session: 'telegram', via: 'telegram', text: 'сделай короткое веселое видео про darkkitty' })}\n`)
  const tgAsk = runP(['start', 'acct2', tmp, 'kitty', '--said', 'короткое веселое видео про darkkitty'])
  check('a message to the bot needs no start verb: it is itself the ask (dry run)', tgAsk.status === 0, tgAsk.stdout + tgAsk.stderr)
  const named = runP(['start', 'acct2', tmp, 'worker-zz', '--said', 'needs the report numbers fixed'])
  check('words in a prompt that names the chat count (dry run: nothing written)', named.status === 0 && !existsSync(jfile('worker-zz')) && usedN() === 0, named.stdout + named.stderr)
  const badMode = S(['start', 'acct2', tmp, 'bm', '--said', Q1, '--mode', 'bypassPermissions'], OPEN)
  check('a mode outside default|plan|auto is refused', badMode.status === 2 && badMode.stderr.includes('--mode') && !existsSync(jfile('bm')), badMode.stderr)
  writeFileSync(join(tmp, 'makarasty', 'dispatch.off'), '')
  const off = S(['start', 'acct2', tmp, 'off', '--said', Q1], OPEN)
  check('dispatch.off refuses every start', off.status === 2 && off.stderr.includes('dispatch is off: offer a card') && !existsSync(jfile('off')), off.stderr)
  check('dispatch.off refuses --drain too', S(['start', '--drain'], OPEN).status === 2)
  rmSync(join(tmp, 'makarasty', 'dispatch.off'))
  const fgc = S(['start', 'acct2', tmp, 'n1', '--said', Q1], { ...OPEN, INBOX_FG: 'claude' })
  check('a Claude window in front: queued (4), journal queued, the prompt marked used, a ledger row', fgc.status === 4 && fgc.stdout.includes('queued: a Claude window is in front') && jstate('n1') === 'queued' && usedN() === 1 && str(lastRow()['result']).startsWith('queued') && lastRow()['gate'] === 'claude', fgc.stdout + fgc.stderr)
  check('the same words start no second chat', S(['start', 'acct2', tmp, 'n2', '--said', Q1], OPEN).status === 2 && !existsSync(jfile('n2')))
  const cut = S(['start', 'acct2', tmp, 'n2', '--said', 'new chat for the cross-account work'], OPEN)
  check('another cut of the same typed prompt is the same prompt: refused, one prompt one start', cut.status === 2 && cut.stderr.includes('already started a chat') && !existsSync(jfile('n2')) && usedN() === 1, cut.stderr)
  check('a start of the same key again continues its journal without new words', S(['start', 'acct2', tmp, 'n1', '--said', Q1], { ...OPEN, INBOX_FG: 'claude' }).status === 4 && usedN() === 1)
  const diff = S(['start', 'acct2', tmp, 'n1', '--said', Q1, '--model', 'opus'], { ...OPEN, INBOX_FG: 'claude' })
  check('the same key with other flags is refused, not silently run with the old ones', diff.status === 2 && diff.stderr.includes('flags passed now differ') && jget('n1')['model'] === '', diff.stderr)
  const unk = S(['start', 'acct2', tmp, 'n3', '--said', 'second quote words'], { ...OPEN, INBOX_FG: 'unknown' })
  check('an unreadable foreground window fails closed: queued', unk.status === 4 && jstate('n3') === 'queued' && unk.stdout.includes('could not be read'), unk.stdout + unk.stderr)
  const ram = S(['start', 'acct2', tmp, 'n4', '--said', 'third quote words'], { ...OPEN, INBOX_FREEMEM: String(1024 ** 3) })
  check('under 2 GiB of free RAM: queued, says why', ram.status === 4 && jstate('n4') === 'queued' && ram.stdout.includes('1024 MiB of RAM free'), ram.stdout + ram.stderr)
  const lockF = join(root, 'starts', 'acct2.lock')
  writeFileSync(lockF, 'other')
  const locked = S(['start', 'acct2', tmp, 'n5', '--said', 'fourth quote words'], OPEN)
  check('a fresh lock of the profile: queued, the lock is left alone', locked.status === 4 && locked.stdout.includes('another start of acct2') && jstate('n5') === 'queued' && readFileSync(lockF, 'utf8') === 'other', locked.stdout + locked.stderr)
  utimesSync(lockF, new Date(Date.now() - 6 * 60e3), new Date(Date.now() - 6 * 60e3))
  const stale = S(['start', 'acct2', tmp, 'n5', '--said', 'x'], { ...OPEN, INBOX_FG: 'claude' })
  check('a lock older than 5 min is retaken (the start reaches the gate) and released', stale.status === 4 && stale.stdout.includes('Claude window is in front') && !existsSync(lockF), stale.stdout + stale.stderr)
  const lng = S(['start', 'acct2', tmp, 'long', '--said', LONG], { ...OPEN, INBOX_FG: 'claude' })
  const lrow = lastRow()
  check('the ledger and the journal keep the prompt id and 60 characters of the words, not all of them', lng.status === 4 && str(lrow['said']).length === 60 && /^\d+\|chatP\d+$/u.test(str(lrow['saidId'])) && str(jget('long')['said']).length === 60, JSON.stringify(lrow))
  const rows = ledger()
  check('every attempt left a ledger row with the fields', rows.length >= 6 && rows.every((x) => x['verb'] === 'start' && x['profile'] === 'acct2' && str(x['key']) !== '' && 'gate' in x && 'freemem' in x && 'ms' in x && x['at'] !== undefined), JSON.stringify(rows.at(-1)))
  const stat = S(['status'], OPEN)
  check('status prints the ledger and the queued starts', stat.stdout.includes('dispatch ledger, last 10:') && stat.stdout.includes('queued starts: 5') && stat.stdout.includes('queued: a Claude window'), stat.stdout)
  check('starts lists them', S(['starts']).stdout.split('\n').filter((l) => l.startsWith('queued\tacct2')).length === 5, S(['starts']).stdout)
  const dr = S(['start', '--drain'], { ...OPEN, INBOX_FG: 'claude' })
  check('--drain handles one start per run, the oldest; a Claude window in front keeps it queued', dr.status === 4 && dr.stdout.includes('5 queued starts; oldest first, this run stops after the first') && ['n1', 'n3', 'n4', 'n5', 'long'].every((n) => jstate(n) === 'queued') && ledger().length === rows.length + 1 && lastRow()['name'] === 'n1', dr.stdout + dr.stderr)
  // done / imported: the same key prints its host, no second chat. cli-done: the CLI turn is skipped, only the import runs.
  const jw = (name: string, extra: Rec) =>{  writeFileSync(jfile(name), JSON.stringify({ key: sha(`acct2|${tmp}|${name}`), profile: 'acct2', folder: tmp, name, said: 'x', model: '', effort: '', mode: '', sid: 'ffffffff-0000-0000-0000-000000000006', state: 'queued', at: new Date().toISOString(), updated: new Date().toISOString(), note: '', ...extra })); }
  const jr = (name: string, state: string, sid2: string) =>{  jw(name, { state, sid: sid2 }); }
  jr('fin', 'done', 'aaaaaaaa-0000-0000-0000-000000000001')
  const nJ = readdirSync(join(root, 'starts')).length
  const nU = usedN()
  const fin = S(['start', 'acct2', tmp, 'fin', '--said', 'anything at all'], { INBOX_FG: 'claude', INBOX_FREEMEM: '1' })
  check('a start whose journal is done prints its host and starts nothing', fin.status === 0 && fin.stdout.includes('local_aaaaaaaa-0000-0000-0000-000000000001') && fin.stdout.includes('next: inbox.mts send local_aaaaaaaa-0000-0000-0000-000000000001') && readdirSync(join(root, 'starts')).length === nJ && usedN() === nU, fin.stdout + fin.stderr)
  jw('stale-done', { state: 'done', sid: 'aaaaaaaa-0000-0000-0000-000000000009', updated: new Date(Date.now() - 25 * 3600e3).toISOString() })
  const again = S(['start', 'acct2', tmp, 'stale-done', '--said', 'eighth quote words'], { ...OPEN, INBOX_FG: 'claude' })
  check('a done journal older than 24 h no longer short-circuits: a new start, a new journal', again.status === 4 && jstate('stale-done') === 'queued' && jget('stale-done')['sid'] !== 'aaaaaaaa-0000-0000-0000-000000000009' && usedN() === nU + 1, again.stdout + again.stderr)
  const backHost = 'local_cccccccc-0000-0000-0000-000000000003'
  const sid3 = 'bbbbbbbb-0000-0000-0000-000000000002'
  const sid4 = 'dddddddd-0000-0000-0000-000000000004'
  const node = process.execPath
  jr('imp', 'cli-done', sid3); jr('imp2', 'cli-done', sid4)
  writeFileSync(join(seen, `${backHost}.json`), JSON.stringify({ lastFocusedAt: 5000 }))
  // the "window" is node itself: the link goes to a process that rejects the unknown flag and exits; the chat shows up in the profile a second later
  const win = { INBOX_PROCS: `${node}|"${node}" --user-data-dir="${join(prof, 'acct2')}"` }
  // The chat must appear after the CLI has looked for it and fired the link, else it takes "imported meanwhile; no
  // flip-back": on a loaded box node needs over 1 s to get there (both checks failed so, 2026-12-22). The CLI waits 30 s.
  const SLOW_START = 15000
  const imp = await SA(['start', 'acct2', tmp, 'imp', '--said', 'anything at all'], { ...OPEN, ...win }, join(seen, `local_${sid3}.json`), SLOW_START)
  check('cli-done: no CLI turn, the import is seen, finish reports switched on, state done, flip-back sent', imp.status === 0 && imp.out.includes(`started local_${sid3}`) && imp.out.includes(`window sent back to ${backHost}`) && imp.out.includes(`next: inbox.mts send local_${sid3}`) && jstate('imp') === 'done' && existsSync(join(root, 'reports', 'on', `local_${sid3}`)) && lastRow()['result'] === 'done', imp.out)
  const imp2 = await SA(['start', 'acct2', tmp, 'imp2', '--said', 'anything at all'], { ...OPEN, ...win, INBOX_FG: 'other,other,claude' }, join(seen, `local_${sid4}.json`), SLOW_START)
  check('the flip-back runs whatever the foreground reads after the import', imp2.status === 0 && imp2.out.includes(`window sent back to ${backHost}`) && jstate('imp2') === 'done', imp2.out)
  // The effort step: printed and kept for `starts` when the start is on the account of the chat running it, not on another one.
  const sid8 = 'eeeeeeee-0000-0000-0000-000000000008', sid9 = 'eeeeeeee-0000-0000-0000-000000000009'
  jw('eff', { state: 'cli-done', sid: sid8, effort: 'high' }); writeFileSync(join(seen, `local_${sid8}.json`), '{}')
  jw('eff2', { state: 'cli-done', sid: sid9, effort: 'high' }); writeFileSync(join(seen, `local_${sid9}.json`), '{}')
  const ef = S(['start', 'acct2', tmp, 'eff', '--said', 'anything at all', '--effort', 'high'], { ...OPEN, INBOX_FG: 'claude', CLAUDE_CODE_HOST_SESSION_ID: backHost })
  const ef2 = S(['start', 'acct2', tmp, 'eff2', '--said', 'anything at all', '--effort', 'high'], { ...OPEN, INBOX_FG: 'claude', CLAUDE_CODE_HOST_SESSION_ID: '' })
  check('a done start on this chat\'s own account prints the effort step and starts keeps it; on another account there is none', ef.status === 0 && ef.stdout.includes(`next: mcp__ccd_session_mgmt__set_session_effort local_${sid8} high`) && S(['starts']).stdout.includes(`next: mcp__ccd_session_mgmt__set_session_effort local_${sid8} high`) && ef2.status === 0 && !ef2.stdout.includes('set_session_effort'), ef.stdout + ef2.stdout)
  const sid5 = 'eeeeeeee-0000-0000-0000-000000000005'
  jr('imp3', 'cli-done', sid5)
  const imp3 = S(['start', 'acct2', tmp, 'imp3', '--said', 'anything at all'], { ...OPEN, ...win, INBOX_FG: 'other,claude' })
  check('a Claude window in front right before the resume link: queued, the journal keeps cli-done', imp3.status === 4 && jstate('imp3') === 'cli-done', imp3.stdout + imp3.stderr)
  // The import not seen in time is an attempt: failed with a note; a retry that finds the chat imported finishes without firing the link again.
  const sid7 = 'eeeeeeee-0000-0000-0000-000000000007'
  jr('imp4', 'cli-done', sid7)
  const imp4 = S(['start', 'acct2', tmp, 'imp4', '--said', 'anything at all'], { ...OPEN, ...win, INBOX_IMPORT_WAIT: '600' })
  check('import not seen in time: failed, one attempt, "not imported in 30 s", the CLI turn is not redone', imp4.status === 1 && jstate('imp4') === 'failed' && jget('imp4')['attempts'] === 1 && jget('imp4')['note'] === 'not imported in 30 s' && jget('imp4')['sid'] === sid7 && lastRow()['result'] === 'failed: import', imp4.stdout + imp4.stderr)
  writeFileSync(join(seen, `local_${sid7}.json`), '{}')
  const imp5 = S(['start', 'acct2', tmp, 'imp4', '--said', 'anything at all'], { ...OPEN, INBOX_FG: 'claude' })
  check('a retry finds it imported meanwhile: done, no flip-back, no link, no gate needed', imp5.status === 0 && imp5.stdout.includes('imported meanwhile') && jstate('imp4') === 'done' && existsSync(join(root, 'reports', 'on', `local_${sid7}`)), imp5.stdout + imp5.stderr)
  // ---- the mailbox: `send`, and `start --brief` ----
  const boxOf = (h: string): string => join(tmp, 'makarasty', 'mail', h)
  const letters = (h: string): string[] => (existsSync(boxOf(h)) ? readdirSync(boxOf(h)).filter((x) => x.endsWith('.json')) : [])
  const mateSid = '99999999-0000-0000-0000-000000000009'
  const mate = `local_${mateSid}`
  writeFileSync(join(seen, `${mate}.json`), JSON.stringify({ cliSessionId: mateSid, cwd: tmp, title: 'Mate: reports' }))
  const MB = { ...OPEN, CLAUDE_CODE_SESSION_ID: 'senderChat', CLAUDE_CODE_HOST_SESSION_ID: backHost }
  const note1 = join(tmp, 'brief.md'); writeFileSync(note1, 'Почини выгрузку отчётов.\n')
  const s1 = S(['send', 'mate: reports', note1, '--wait', '0'], MB)
  const let1 = readJ(join(boxOf(mate), nth(letters(mate), 0)))
  check('send writes one letter for the chat, says it waits and why (4)', s1.status === 4 && letters(mate).length === 1 && let1['text'] === 'Почини выгрузку отчётов.' && let1['session'] === mateSid && asRec(let1['from'])['host'] === backHost && s1.stdout.includes('no process holds that chat'), s1.stdout + s1.stderr)
  // The chat's hook, played: it marks the letter while send waits.
  const answer = (h: string, what: string): Promise<void> => new Promise((done) => {
    const timer = setInterval(() => {
      const f = letters(h).find((x) => !existsSync(join(boxOf(h), x.replace(/json$/u, 'state'))))
      if (f === undefined) return
      clearInterval(timer); writeFileSync(join(boxOf(h), f.replace(/json$/u, 'state')), what); done()
    }, 50)
  })
  writeFileSync(join(boxOf(mate), nth(letters(mate), 0).replace(/json$/u, 'state')), 'delivered 1')
  const [s2] = await Promise.all([SA(['send', mate, note1, '--wait', '20'], MB, join(tmp, 'x1')), answer(mate, 'delivered 5')])
  check('send says delivered once the chat took it (0)', s2.status === 0 && s2.out.includes(`delivered to ${mate}`), s2.out)
  const [s3] = await Promise.all([SA(['send', mateSid, note1, '--wait', '20'], MB, join(tmp, 'x1')), answer(mate, 'skipped the chat is muted')])
  check('send says what the chat refused (1)', s3.status === 1 && s3.out.includes('the chat is muted'), s3.out)
  const before = letters(mate).length
  mkdirSync(join(root, 'muted'), { recursive: true }); writeFileSync(join(root, 'muted', mate), 'x')
  const s4 = S(['send', mate, note1, '--wait', '0'], MB); rmSync(join(root, 'muted', mate))
  const s5 = S(['send', 'no such chat', note1], MB), s6 = S(['send', backHost, note1], MB), s7 = S(['send', mate, join(tmp, 'nofile')], MB)
  check('send refuses a muted chat, an unknown one, itself and a missing file, and writes nothing', s4.status === 1 && s5.status === 1 && s6.status === 1 && s7.status === 2 && letters(mate).length === before, s4.stderr + s5.stderr + s6.stderr + s7.stderr)
  const asInbox = { ...MB, CLAUDE_CODE_SESSION_ID: readFileSync(join(root, 'self'), 'utf8').trim() }
  rmSync(join(root, 'heard'), { force: true })
  const s8 = S(['send', mate, note1, '--wait', '0'], asInbox); const n8 = letters(mate).length
  writeFileSync(join(root, 'heard'), String(Date.now()))
  const s9 = S(['send', mate, note1, '--wait', '0'], asInbox); rmSync(join(root, 'heard'))
  check('the inbox chat sends only in a turn he spoke in', s8.status === 1 && n8 === before && s8.stderr.includes('this chat is the inbox') && s9.status === 4 && letters(mate).length === before + 1, s8.stderr + s9.stdout)
  // A chat parked by the app until its first prompt: another chat of its account that reads its mailbox hands the letter over.
  const viaSid = '88888888-0000-0000-0000-000000000008'
  const via = `local_${viaSid}`
  writeFileSync(join(seen, `${via}.json`), JSON.stringify({ cliSessionId: viaSid, cwd: tmp, title: 'Via' }))
  mkdirSync(join(tmp, 'sessions'), { recursive: true }); mkdirSync(join(tmp, 'makarasty', 'mail-on'), { recursive: true })
  writeFileSync(join(tmp, 'sessions', '1.json'), JSON.stringify({ pid: process.pid, hostSessionId: mate, spare: true, startedAt: 5 }))
  writeFileSync(join(tmp, 'sessions', '2.json'), JSON.stringify({ pid: process.pid, hostSessionId: via, startedAt: 5 }))
  const p0 = S(['send', mate, note1, '--wait', '1'], { ...MB, INBOX_FG: 'claude' })
  check('a parked chat and no chat that can hand over: waits (4) and says why', p0.status === 4 && p0.stdout.includes('never prompted'), p0.stdout + p0.stderr)
  writeFileSync(join(tmp, 'makarasty', 'mail-on', via), '6')
  const [handed] = await Promise.all([SA(['send', mate, note1, '--wait', '30'], { ...MB, INBOX_FG: 'claude' }, join(tmp, 'x1')), answer(via, 'delivered 9')])
  const fwd = readJ(join(boxOf(via), nth(letters(via), 0)))
  check('a parked chat: the letter goes to a chat of its account that reads its mailbox, marked to forward, and the sender hears delivered', handed.status === 0 && fwd['forward'] === mate && fwd['text'] === 'Почини выгрузку отчётов.' && asRec(fwd['from'])['host'] === backHost, handed.out)
  rmSync(join(tmp, 'sessions'), { recursive: true, force: true })
  const sidB = 'eeeeeeee-0000-0000-0000-00000000000b'
  const hostB = `local_${sidB}`
  jw('brf', { state: 'cli-done', sid: sidB, brief: 'Первое задание', from: { title: 'Hub' } }); writeFileSync(join(seen, `${hostB}.json`), JSON.stringify({ cliSessionId: sidB }))
  const [b1] = await Promise.all([SA(['start', 'acct2', tmp, 'brf', '--said', 'x', '--brief', note1], { ...MB, INBOX_FG: 'claude' }, join(tmp, 'x1')), answer(hostB, 'delivered 7')])
  const b2 = S(['start', 'acct2', tmp, 'brf', '--said', 'x', '--brief', note1], MB)
  check('start --brief: the brief kept in the journal is posted once the chat is there, and a repeat posts no second one', b1.status === 0 && b1.out.includes(`delivered to ${hostB}`) && letters(hostB).length === 1 && readJ(join(boxOf(hostB), nth(letters(hostB), 0)))['text'] === 'Первое задание' && jget('brf')['brief'] === undefined && b2.status === 0 && b2.stdout.includes('sent already'), b1.out + b2.stdout + b2.stderr)
  // The one-word CLI turn takes the next account at a limit, as the Telegram turn does (owner, 2026-12-15: «Да, научи»).
  const accFake = join(tmp, 'fake-claude-acc.mjs'), accLog = join(tmp, 'fake-claude-acc.log')
  writeFileSync(accFake, `import { appendFileSync } from 'node:fs'
const tok = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? ''
appendFileSync(${JSON.stringify(accLog)}, tok + '\\n')
if (tok === '') { console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your usage limit · resets 3am (Europe/Kyiv)" })); process.exit(1) }
console.log(JSON.stringify({ type: 'result', is_error: false, result: 'READY' }))`)
  const accTries = (): string[] => (existsSync(accLog) ? readFileSync(accLog, 'utf8').split('\n').slice(0, -1) : [])
  const accDir = join(tmp, 'makarasty', 'accounts'), tgState = join(tmp, 'makarasty', 'telegram', 'state.json')
  jw('acc0', { state: 'queued', sid: 'eeeeeeee-0000-0000-0000-0000000000a0' })
  const acc0 = S(['start', 'acct2', tmp, 'acc0', '--said', 'anything at all'], { ...OPEN, ...win, INBOX_CLAUDE: accFake, INBOX_IMPORT_WAIT: '300' })
  check('start, no account added: main at its limit is one CLI try and a failed attempt, as before', acc0.status === 1 && jstate('acc0') === 'failed' && jget('acc0')['cliDone'] !== true && str(jget('acc0')['note']).startsWith('the CLI turn failed: every account is at its limit') && accTries().length === 1, acc0.stdout + acc0.stderr + JSON.stringify(jget('acc0')))
  mkdirSync(accDir, { recursive: true })
  writeFileSync(join(accDir, 'dev.json'), JSON.stringify({ name: 'dev', token: 'sk-ant-fake-dev-token-0000000000', addedAt: 1 }))
  rmSync(tgState, { force: true })
  jw('acc1', { state: 'queued', sid: 'eeeeeeee-0000-0000-0000-0000000000a1' })
  const acc1 = S(['start', 'acct2', tmp, 'acc1', '--said', 'anything at all'], { ...OPEN, ...win, INBOX_CLAUDE: accFake, INBOX_IMPORT_WAIT: '300' })
  check('start: main at its limit, the added account makes the CLI turn (the import then times out here)', acc1.status === 1 && jget('acc1')['cliDone'] === true && jget('acc1')['note'] === 'not imported in 30 s' && accTries().slice(1).join(',') === ',sk-ant-fake-dev-token-0000000000', acc1.stdout + acc1.stderr + JSON.stringify(accTries()))
  for (const f of [jfile('acc0'), jfile('acc1'), tgState]) rmSync(f, { force: true })
  rmSync(accDir, { recursive: true, force: true })
  // --drain retries a failed start once its last attempt is 10 min old, 3 attempts in all; status lists the failed ones
  const jf = (name: string, attempts: number, ageMin: number) =>{  jw(name, { state: 'failed', attempts, at: '1990-01-01T00:00:00Z', updated: new Date(Date.now() - ageMin * 60e3).toISOString(), note: 'the CLI turn failed: boom' }); }
  jw('badm', { mode: 'bypassPermissions', at: '1980-01-01T00:00:00Z' })
  const dm = S(['start', '--drain'], { ...OPEN, INBOX_FG: 'claude' })
  check('--drain re-checks the mode of the journal: failed with no attempts left, and the next start is tried', dm.status === 4 && dm.stderr.includes('bypassPermissions') && jstate('badm') === 'failed' && jget('badm')['attempts'] === 3 && lastRow()['name'] === 'n1' && ledger().at(-2)?.['result'] === 'refused: mode', dm.stdout + dm.stderr)
  rmSync(jfile('badm'))
  // no running window of that profile: an attempt, failed with the reason; the drain goes on to the next (the first gate read is open, the second closed)
  jw('nw', { at: '1985-01-01T00:00:00Z' })
  const dn = S(['start', '--drain'], { ...OPEN, INBOX_FG: 'other,claude', INBOX_PROCS: '' })
  check('--drain: a start with no window of its profile becomes failed (one attempt, the reason) and does not block the next', dn.status === 4 && jstate('nw') === 'failed' && jget('nw')['attempts'] === 1 && /no running app window/u.test(str(jget('nw')['note'])) && lastRow()['name'] === 'n1', dn.stdout + dn.stderr)
  rmSync(jfile('nw'))
  jf('f-new', 1, 1); jf('f-old', 1, 11); jf('f-last', 3, 60)
  const dr2 = S(['start', '--drain'], { ...OPEN, INBOX_FG: 'claude' })
  check('--drain retries a failed start older than 10 min with attempts left, not a recent one or one at 3 attempts', dr2.stdout.includes('queued start') && jstate('f-old') === 'queued' && jstate('f-new') === 'failed' && jstate('f-last') === 'failed', dr2.stdout + dr2.stderr)
  check('status shows a failed start that is out of attempts', S(['status'], OPEN).stdout.includes('failed (3 attempts)\tacct2\tf-last'), S(['status'], OPEN).stdout)
  // A Claude window in front holds a start 10 min at most (he works in one all day): then it goes past the gate.
  jw('w-young', { at: new Date().toISOString() }); jw('w-due', { at: new Date(Date.now() - 11 * 60e3).toISOString() })
  const capped = (n: string) => S(['start', 'acct2', tmp, n, '--said', 'x'], { ...OPEN, INBOX_FG: 'claude', INBOX_START_WAIT_MIN: '10', INBOX_PROCS: '' })
  const wy = capped('w-young')
  const wd = capped('w-due')
  check('a Claude window in front: a start under 10 min old stays queued, an older one goes past the gate', wy.status === 4 && jstate('w-young') === 'queued' && wy.stdout.includes('in 10 min at the latest') && wd.status === 1 && jstate('w-due') === 'failed' && /no running app window/u.test(str(jget('w-due')['note'])), wy.stdout + wd.stdout + wd.stderr)
  rmSync(jfile('w-young')); rmSync(jfile('w-due'))
  // A closed account window is opened through the launcher with that profile's data dir; one that never comes up still fails with the reason.
  const lmark = join(tmp, 'launched.txt'), lscript = join(tmp, 'fake-launcher.mjs')
  writeFileSync(lscript, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(lmark)}, process.argv.slice(2).join(' '))`)
  jw('closed', { at: '1985-01-01T00:00:00Z' })
  const cl = S(['start', 'acct2', tmp, 'closed', '--said', 'x'], { ...OPEN, INBOX_FG: 'other', INBOX_PROCS: '', INBOX_LAUNCHER: lscript, INBOX_OPEN_WAIT: '2000' })
  check('a closed account window: the launcher is run with its data dir, and a window that never comes up fails with the reason', cl.status === 1 && existsSync(lmark) && readFileSync(lmark, 'utf8') === `-DataDir ${join(prof, 'acct2')}` && jstate('closed') === 'failed' && /no running app window/u.test(str(jget('closed')['note'])), cl.stdout + cl.stderr)
  rmSync(jfile('closed'))
  writeFileSync(ledgerPath, `${Array.from({ length: 2600 }, (_, i) => JSON.stringify({ at: 'x', verb: 'start', n: i })).join('\n')}\n`)
  S(['start', 'acct2', tmp, 'n1', '--said', Q1], { ...OPEN, INBOX_FG: 'claude' })
  check('the ledger is trimmed to its last 2000 rows once it passes 2500', ledger().length === 2000 && lastRow()['name'] === 'n1' && ledger()[0]?.['n'] === 601, String(ledger().length))
  // The standing answer: a relaunch at ~700K context needs no typed prompt, only a line of answers.md and a live old chat of the same profile and folder.
  writeFileSync(join(tmp, 'makarasty', 'answers.md'), ['- Relaunch a chat at ~700K context: «Да, все чаты» — every chat relaunches itself with a handoff, no question (2026-11-12)', '- Deploy to staging: «Да» — about 700 users, no question', '- Relaunch a chat when it is slow: «Да» — every chat relaunches itself, no limit stated'].join('\n'))
  const relChat = (account: string, n: string, cwd: string, archived: boolean = false, extra = {}) => {
    const d = join(prof, account, 'claude-code-sessions', 'acc', 'org'); mkdirSync(d, { recursive: true })
    const hostName = `local_aaaaaaaa-0000-0000-0000-00000000000${n}`; writeFileSync(join(d, `${hostName}.json`), JSON.stringify({ cwd, lastActivityAt: Date.now(), isArchived: archived, ...extra })); return { host: hostName, f: join(d, `${hostName}.json`) }
  }
  const oA = relChat('acct2', '1', tmp)
  const oB = relChat('acct2', '2', tmp)
  const oDev = relChat('dev', '3', tmp)
  const oDir = relChat('acct2', '4', join(tmp, 'elsewhere'))
  const oArc = relChat('acct2', '5', tmp, true)
  const oM = relChat('acct2', '6', tmp, false, { model: 'claude-opus-5-5', effort: 'high' })
  const dryM = S(['start', 'acct2', tmp, 'rl-model', '--standing', 'every chat relaunches itself', '--relaunch-of', oM.host, '--model', 'sonnet'], { ...OPEN, INBOX_DRY_OPEN: '1' })
  check('standing: a relaunch runs on the old chat\'s model and effort, a --model passed is ignored', dryM.status === 0 && dryM.stdout.includes(' --model claude-opus-5-5 --effort high') && !dryM.stdout.includes('-n rl-model --model sonnet') && dryM.stdout.includes('ignored: a relaunch keeps'), dryM.stdout + dryM.stderr)
  rmSync(oM.f)
  const STAND = 'every chat relaunches itself', SW = '--standing'
  const sdir = join(root, 'standing-used'), standN = () => (existsSync(sdir) ? readdirSync(sdir).length : 0)
  const RL = (name: string, rest: string[], x = {}) => S(['start', 'acct2', tmp, name, ...rest], { ...OPEN, INBOX_FG: 'claude', ...x })
  const said0 = usedN()
  const rows0 = ledger().length
  const dryS = S(['start', 'acct2', tmp, 'rl-dry', SW, STAND, '--relaunch-of', oB.host], { ...OPEN, INBOX_DRY_OPEN: '1' })
  check('standing: a dry run prints the plan and writes nothing (no journal, no standing mark, no ledger row)', dryS.status === 0 && dryS.stdout.startsWith(`cd ${tmp}`) && !existsSync(jfile('rl-dry')) && standN() === 0 && ledger().length === rows0, dryS.stdout + dryS.stderr)
  const rl1 = RL('rl1', [SW, STAND, '--relaunch-of', oA.host])
  check('standing: a relaunch line plus a live old chat of the same profile and folder passes consent and stops at the gate: queued, journal keeps the line and relaunchOf', rl1.status === 4 && jstate('rl1') === 'queued' && jget('rl1')['relaunchOf'] === oA.host && /Relaunch a chat at ~700K/u.test(str(jget('rl1')['standing'])) && standN() === 1 && usedN() === said0, rl1.stdout + rl1.stderr)
  check('standing: the ledger row says consent standing and names the old chat', lastRow()['consent'] === 'standing' && lastRow()['relaunchOf'] === oA.host && lastRow()['gate'] === 'claude', JSON.stringify(ledger().at(-1)))
  const rl2 = RL('rl2', [SW, STAND, '--relaunch-of', oA.host])
  check('standing: a second relaunch of the same old chat is refused (exit 2, no journal)', rl2.status === 2 && rl2.stderr.includes('relaunched already') && !existsSync(jfile('rl2')) && standN() === 1, rl2.stderr)
  check('standing: the same start again continues its journal', RL('rl1', [SW, STAND, '--relaunch-of', oA.host]).status === 4)
  jw('rl1', { state: 'failed', attempts: 3, relaunchOf: oA.host, standing: 'x' })
  const rl3 = RL('rl3', [SW, STAND, '--relaunch-of', oA.host])
  check('standing: once the first chain ended failed (3 attempts), the old chat may be relaunched again', rl3.status === 4 && jstate('rl3') === 'queued' && standN() === 1, rl3.stdout + rl3.stderr)
  rmSync(jfile('rl3'))
  const refused = (what: string, rest: string[]) => { const r = RL(`rl-${what}`, rest); check(`standing: ${what} is refused (2), nothing written`, r.status === 2 && !existsSync(jfile(`rl-${what}`)) && standN() === 1, r.stdout + r.stderr) }
  refused('a line that is not in answers.md', [SW, 'every chat obeys the owner', '--relaunch-of', oB.host])
  refused('a substring under 15 characters', [SW, 'relaunches itself', '--relaunch-of', oB.host].map((v) => (v === 'relaunches itself' ? 'relaunches' : v)))
  refused('a line about 700 that is not a relaunch', [SW, 'about 700 users', '--relaunch-of', oB.host])
  refused('a relaunch line without 700', [SW, 'no limit stated', '--relaunch-of', oB.host])
  refused('an old chat of another profile', [SW, STAND, '--relaunch-of', oDev.host])
  refused('an old chat in another folder', [SW, STAND, '--relaunch-of', oDir.host])
  refused('an archived old chat', [SW, STAND, '--relaunch-of', oArc.host])
  refused('an old chat that does not exist', [SW, STAND, '--relaunch-of', 'local_aaaaaaaa-0000-0000-0000-0000000000ff'])
  refused('--said together with --standing', ['--said', Q1, SW, STAND, '--relaunch-of', oB.host])
  refused('--standing without --relaunch-of', [SW, STAND])
  for (const old of [oA, oB, oDev, oDir, oArc]) rmSync(old.f)
  for (const h of [`local_${sid3}`, `local_${sid4}`, `local_${sid7}`, backHost]) rmSync(join(seen, `${h}.json`), { force: true })
  // The coordinator: which account a project's new task goes to, the chats of a project, and the list of handed-out work.
  const sess = (account: string, id: string, cwd: string, ago: number) => {
    const d = join(prof, account, 'claude-code-sessions', 'acc', 'org'); mkdirSync(d, { recursive: true })
    writeFileSync(join(d, `local_${id}.json`), JSON.stringify({ cwd, lastActivityAt: Date.now() - ago, cliSessionId: id }))
  }
  // Windows separators, as the app writes them
  const P = 'C:\\work\\proj-alpha'
  sess('dev', '11111111-1111-1111-1111-111111111111', P, 9 * 3600e3)
  sess('dev', '22222222-2222-2222-2222-222222222222', `${P}\\.claude\\worktrees\\x`, 9 * 3600e3)
  sess('main', '33333333-3333-3333-3333-333333333333', P, 9 * 3600e3)
  const penv = { ...env, INBOX_PROFILES_DIR: prof }
  const r = (argv: string[]) => spawnSync(process.execPath, [cli, ...argv], { env: penv, encoding: 'utf8' })
  check('pick: the account with the most chats of the project when none runs now', r(['pick', 'proj-alpha']).stdout.startsWith('dev: most chats'), r(['pick', 'proj-alpha']).stdout)
  sess('acct2', '44444444-4444-4444-4444-444444444444', `${P}\\.claude\\worktrees\\fleet`, 60e3)
  check('pick: the account where a chat of the project runs now wins over the count', r(['pick', 'proj-alpha']).stdout.startsWith('acct2: a chat of this project runs there now'), r(['pick', 'proj-alpha']).stdout)
  sess('main', '55555555-5555-5555-5555-555555555555', P, 120e3)
  check("pick: live chats on two accounts is the person's call", r(['pick', 'proj-alpha']).stdout.startsWith('ASK'), r(['pick', 'proj-alpha']).stdout)
  check("pick: an unknown project is the person's call", r(['pick', 'nothing-here']).stdout.startsWith('ASK: no chat'))
  const live = r(['chats', 'proj-alpha', '--live']).stdout.trim().split('\n')
  check('chats --live lists only the running chats of the project, newest first', live.length === 2 && nth(live, 0).startsWith('acct2\tlocal_4444') && nth(live, 1).startsWith('main\tlocal_5555'), live.join(' / '))
  const piece = r(['chats', 'proj-alp', '--live']).stdout.trim().split('\n')
  check('chats --live finds a project by a piece of its folder name', piece.length === 2 && nth(piece, 0).startsWith('acct2\tlocal_4444'), piece.join(' / '))
  check('track, note and tasks keep the handed-out work', r(['track', 'local_4444', 'acct2', 'proj-alpha', 'auto', 'Enter']).status === 0 &&
    r(['note', 'local_4444', 'paused', 'stopped', 'at', 'a', 'safe', 'point']).status === 0 && /^paused\tacct2\tlocal_4444\tproj-alpha\tauto Enter\n\t\tlast: .* stopped at a safe point/u.test(r(['tasks']).stdout), r(['tasks']).stdout)
  check('a note for an untracked chat is refused', r(['note', 'local_9999', 'done']).status === 1)
  r(['note', 'local_4444', 'done'])
  check('done work leaves the default list and stays in --all', r(['tasks']).stdout.includes('no tracked work') && r(['tasks', '--all']).stdout.startsWith('done'))
  // Finish reports: the switch per chat, shown once by list, again by reports, swept after 3 days.
  check('report on/off writes and removes the chat\'s switch', run(['report', 'on', 'chatR']).status === 0 && existsSync(join(root, 'reports', 'on', 'chatR')) &&
    run(['report', 'off', 'chatR']).status === 0 && !existsSync(join(root, 'reports', 'on', 'chatR')))
  check('report on with no id switches on the chat running it', run(['report', 'on']).stdout.includes('on for inboxChat') && existsSync(join(root, 'reports', 'on', 'inboxChat')))
  check('track of an app id switches its reports on', r(['track', 'local_66666666-6666-6666-6666-666666666666', 'main', 'p', 'task']).status === 0 && existsSync(join(root, 'reports', 'on', 'local_66666666-6666-6666-6666-666666666666')))
  const rep = (row: Rec) => { mkdirSync(join(root, 'reports'), { recursive: true }); writeFileSync(join(root, 'reports', `${str(row['id'])}.json`), JSON.stringify({ session: str(row['id']).split('~')[0], cwd: 'C:\\work\\vize', chat: 'Обнови зависимости (chatR)', host: 'local_rrrr', account: 'my-account', ...row })) }
  watch('local_rrrr', 'started 1')
  rep({ id: 'chatU~turn-1', host: 'local_uuuu', at: Date.now() - 60e3, recap: 'чат, за которым инбокс не следит' })
  rep({ id: 'chatR~turn-1', at: Date.now() - 20 * 60e3, recap: 'Обновил vite, тесты зелёные.' })
  rep({ id: 'chatR~turn-2', at: Date.now() - 2 * 60e3, recap: 'Обновил sass.', excerpt: 'Готово. Сверх задачи: в `build.ts` мёртвый импорт.' })
  rep({ id: 'chatS~turn-1', at: Date.now() - 8 * 24 * 3600e3, recap: 'старый' })
  const l1 = run(['list'])
  check('list shows reports under Finished, newest of a chat in full, the earlier one as a line', l1.stdout.includes('## Finished: 1 chats, 2 reports') && l1.stdout.includes('vize — finished 2 min ago') &&
    l1.stdout.includes('Сверх задачи: в `build.ts` мёртвый импорт') && l1.stdout.includes('Earlier, 20 min ago: Обновил vite') && l1.stdout.includes('Open the chat: [Обнови зависимости (chatR)](#local_rrrr)'), l1.stdout)
  check('a report of a chat it does not watch is not shown', !l1.stdout.includes('не следит'), l1.stdout)
  // A phone-only ask (inbox off, or a chat it does not watch): the phone's, so list neither shows nor closes it.
  mkdirSync(join(root, 'items'), { recursive: true })
  writeFileSync(join(root, 'items', 'chatP~ph1.json'), JSON.stringify({ id: 'chatP~ph1', kind: 'ask', at: Date.now() - 60e3, session: 'chatP', cwd: 'C:\\work\\own', chat: 'Свой чат (chatP)', questions: [{ question: 'Телефонный вопрос?', options: [{ label: 'Да' }] }], phone: true }))
  const lp = run(['list'])
  check('list neither shows nor closes a phone-only ask', !lp.stdout.includes('Телефонный вопрос') && !existsSync(join(root, 'answers', 'chatP~ph1.json')), lp.stdout)
  rmSync(join(root, 'items', 'chatP~ph1.json'))
  check('a report older than 7 days is swept', !l1.stdout.includes('старый') && !existsSync(join(root, 'reports', 'chatS~turn-1.json')))
  check('a shown report leaves the next list', run(['list']).stdout.includes('nothing pending'))
  check('reports shows them again', run(['reports']).stdout.includes('Обновил sass.'))
  check('status counts the reports not shown yet', run(['status']).stdout.includes('finish reports not shown yet: 0'))
  // A report nobody has seen outlives the 3 days; once shown, it goes at 3.
  rep({ id: 'chatU~turn-1', at: Date.now() - 4 * 24 * 3600e3, recap: 'не показан' })
  check('an unseen report 4 days old is kept and listed', run(['reports']).stdout.includes('не показан') && existsSync(join(root, 'reports', 'chatU~turn-1.json')))
  check('list shows it once', run(['list']).stdout.includes('не показан') && run(['list']).stdout.includes('nothing pending'))
  check('a shown report 4 days old is swept', !run(['reports']).stdout.includes('не показан') && !existsSync(join(root, 'reports', 'chatU~turn-1.json')))
  // follow / mute / followed: a chat of any account named by a piece of its title, its project or its app id.
  const titled = (account: string, id: string, cwd: string, title: string, ago: number) => {
    const d = join(prof, account, 'claude-code-sessions', 'acc', 'org'); mkdirSync(d, { recursive: true })
    writeFileSync(join(d, `local_${id}.json`), JSON.stringify({ cwd, title, lastActivityAt: Date.now() - ago, cliSessionId: `cli-${id.slice(0, 4)}` }))
  }
  titled('acct2', '77777777-7777-7777-7777-777777777777', 'C:\\work\\proj-beta', 'Превью и баги', 5 * 60e3)
  titled('main', '88888888-8888-8888-8888-888888888888', 'C:\\work\\proj-beta', 'Старый деплой', 20 * 3600e3)
  titled('main', '99999999-9999-9999-9999-999999999999', 'C:\\work\\proj-gamma', 'Gamma отчёты', 2 * 3600e3)
  titled('main', 'aaaaaaaa-9999-9999-9999-999999999999', 'C:\\work\\proj-gamma', 'Gamma линтеры', 2 * 3600e3)
  // a piece of the title, any case, another account
  const f1 = r(['follow', 'превью'])
  check('follow by a piece of the title switches that chat on by its app id only (a clone on another account is another chat)', f1.status === 0 && f1.stdout.includes('following Превью и баги (local_77777777-7777-7777-7777-777777777777, acct2)') &&
    existsSync(join(root, 'reports', 'on', 'local_77777777-7777-7777-7777-777777777777')) && !existsSync(join(root, 'reports', 'on', 'cli-7777')), f1.stdout)
  const f2 = r(['follow', 'Gamma'])
  check('an ambiguous name lists the candidates and switches nothing', f2.status === 1 && f2.stdout.includes('2 chats match "Gamma"') && f2.stdout.includes('Gamma линтеры') &&
    !existsSync(join(root, 'reports', 'on', 'local_99999999-9999-9999-9999-999999999999')), f2.stdout)
  check('a project with one chat active now picks that one', r(['mute', 'proj-beta']).stdout.includes('muted Превью и баги') && !existsSync(join(root, 'reports', 'on', 'cli-7777')))
  r(['follow', 'local_99999999-9999-9999-9999-999999999999'])
  const fl = r(['followed']).stdout
  check('followed: only the chats watched now (one he followed by name: 3 h), then one count line; a muted chat not listed', fl.startsWith('watching 1 chat: proj-gamma') && !fl.includes('Gamma линтеры') && /not watched: \d+ active.*, 1 muted/u.test(fl) && !fl.includes('Старый деплой') && !fl.includes('Превью и баги'), fl)
  check('a name nothing matches is refused', r(['follow', 'нет-такого']).status === 1)
  // The watchdog: an item waiting while the inbox chat is inside a turn is no broken wake; the same item while idle is.
  put(item({ id: 'chatW~t1', at: Date.now() - 70e3 }))
  writeFileSync(join(root, 'self'), 'inboxChat')
  writeFileSync(join(root, 'turn'), `busy ${Date.now()}`)
  const wenv = { ...env, INBOX_WATCHDOG_MS: '100' }
  const busy = spawnSync(process.execPath, [cli, 'watchdog'], { env: wenv, encoding: 'utf8', timeout: 1500 })
  check('the watchdog stays quiet while the inbox chat is in a turn', busy.status === null && !busy.stdout.includes('INBOX WATCHDOG'), busy.stdout)
  writeFileSync(join(root, 'turn'), `idle ${Date.now()}`)
  const idle = spawnSync(process.execPath, [cli, 'watchdog'], { env: wenv, encoding: 'utf8', timeout: 5000 })
  check('the watchdog calls the wake broken when the inbox chat is idle', idle.status === 1 && idle.stdout.includes('the wake is broken') && idle.stdout.includes('last tick never'), idle.stdout)
  // A chat on a plugin copy with no turn file: its own transcript written after the item came in means it is at work.
  const tr = join(tmp, 'projects', 'C--work', 'inboxChat.jsonl')
  mkdirSync(dirname(tr), { recursive: true }); writeFileSync(tr, '{}')
  rmSync(join(root, 'turn'), { force: true })
  const old = spawnSync(process.execPath, [cli, 'watchdog'], { env: wenv, encoding: 'utf8', timeout: 1500 })
  check('the watchdog stays quiet when the inbox chat transcript changed after the item (no turn file)', old.status === null && !old.stdout.includes('INBOX WATCHDOG'), old.stdout)
  // idle since before the item
  utimesSync(tr, new Date(Date.now() - 600e3), new Date(Date.now() - 600e3))
  writeFileSync(join(root, 'turn'), `busy ${Date.now() - 3 * 3600e3}`)
  const lost = spawnSync(process.execPath, [cli, 'watchdog'], { env: wenv, encoding: 'utf8', timeout: 5000 })
  check('a busy mark older than 2 h counts as lost: the alarm goes off', lost.status === 1, lost.stdout)
  // An item answered late is kept until delivered; a day after its answer it goes (answered by the chat itself: at once).
  const late = (id: string, by: string) => { put(item({ id, kind: 'choice', ask: 'Q?', actions: ['Да'], questions: undefined, at: Date.now() - 30 * 3600e3 })); writeFileSync(join(root, 'answers', `${id}.json`), JSON.stringify({ id, at: Date.now() - 25 * 3600e3, by, choice: 'Да' })) }
  late('chatL~t1', 'inbox'); late('chatL~t2', 'chat')
  run(['list'])
  check('an inbox answer given a day ago but not delivered keeps its item', existsSync(join(root, 'items', 'chatL~t1.json')) && existsSync(join(root, 'answers', 'chatL~t1.json')))
  check('an item the chat answered itself a day ago is swept', !existsSync(join(root, 'items', 'chatL~t2.json')))
  mkdirSync(join(root, 'delivered'), { recursive: true }); writeFileSync(join(root, 'delivered', 'chatL~t1'), '1')
  run(['list'])
  check('delivered, a day after its answer, it is swept', !existsSync(join(root, 'items', 'chatL~t1.json')) && !existsSync(join(root, 'answers', 'chatL~t1.json')))
  // Answered on day 6.9 and not delivered: kept past day 7; the hard cap is 14 days from the question.
  const aged = (id: string, days: number) => { put(item({ id, kind: 'choice', ask: 'Q?', actions: ['Да'], questions: undefined, at: Date.now() - days * 24 * 3600e3 })); writeFileSync(join(root, 'answers', `${id}.json`), JSON.stringify({ id, at: Date.now() - 3600e3, by: 'inbox', choice: 'Да' })) }
  aged('chatL~t3', 6.9); aged('chatL~t4', 15)
  run(['list'])
  check('an inbox answer an hour old, question 6.9 days old, undelivered: kept', existsSync(join(root, 'items', 'chatL~t3.json')) && existsSync(join(root, 'answers', 'chatL~t3.json')))
  check('a question 15 days old is swept even undelivered', !existsSync(join(root, 'items', 'chatL~t4.json')))
  writeFileSync(join(root, 'items', 'chatL~t3.json'), JSON.stringify(item({ id: 'chatL~t3', kind: 'choice', ask: 'Q?', actions: ['Да'], questions: undefined, at: Date.now() - 7.1 * 24 * 3600e3 })))
  run(['list'])
  check('still kept once the question passes 7 days (answered, undelivered)', existsSync(join(root, 'items', 'chatL~t3.json')))
  rmSync(join(root, 'items', 'chatL~t3.json'), { force: true }); rmSync(join(root, 'answers', 'chatL~t3.json'), { force: true })
  // A day-old question nobody answered stays; the night does not eat it.
  rmSync(join(root, 'turn'), { force: true })
  put(item({ id: 'chatN~t1', at: Date.now() - 25 * 3600e3 }))
  // owner, 2026-11-13: a question over 12 h old is no longer asked; one line says so
  const dayOld = run(['list']).stdout
  check('a live dialog a day old is still asked (it waits in its chat; only boxes and found questions age out)', dayOld.includes('id: chatN~t1'), dayOld)
  put(item({ id: 'chatN~t2', at: Date.now() - 8 * 24 * 3600e3 }))
  run(['list'])
  check('an unanswered item 8 days old is swept', !existsSync(join(root, 'items', 'chatN~t2.json')))
  // list never takes the inbox from another chat, running or not (2026-11-18: the role hopped across five chats); --take does.
  const beat = (ago: number) =>{  writeFileSync(join(root, 'beat'), String(Date.now() - ago)); }
  writeFileSync(join(root, 'self'), 'otherChat'); beat(10e3)
  const ro = run(['list'])
  check('list leaves a live inbox chat alone and says how to take over', ro.status === 0 && ro.stdout.includes('inbox: READ-ONLY, ask and answer nothing here: the inbox chat is otherChat (running)') && ro.stdout.includes('inbox.mts list --take') && readFileSync(join(root, 'self'), 'utf8') === 'otherChat', ro.stdout)
  const dead = (beat(180e3), run(['list']))
  check('a closed inbox chat (no beat for 3 min) is not taken over either: read-only, it says so', dead.status === 0 && dead.stdout.includes('otherChat (not running now)') && readFileSync(join(root, 'self'), 'utf8') === 'otherChat', dead.stdout)
  writeFileSync(join(root, 'self'), 'otherChat'); beat(10e3)
  check('--take moves the inbox here', run(['list', '--take']).status === 0 && readFileSync(join(root, 'self'), 'utf8') === 'inboxChat')
  // A plain terminal (no session id) listing while a live inbox exists does not mark reports as seen.
  writeFileSync(join(root, 'self'), 'otherChat'); beat(10e3)
  rep({ id: 'chatV~turn-1', at: Date.now() - 60e3, recap: 'ещё не видел' })
  const term = spawnSync(process.execPath, [cli, 'list'], { env: { ...env, CLAUDE_CODE_SESSION_ID: '' }, encoding: 'utf8' })
  check('a terminal list leaves reports unseen and the inbox chat alone', term.stdout.includes('the inbox chat is otherChat') && !existsSync(join(root, 'reports', 'seen', 'chatV~turn-1')) && readFileSync(join(root, 'self'), 'utf8') === 'otherChat', term.stdout)
  writeFileSync(join(root, 'self'), 'inboxChat'); run(['list'])
  // The coordinator's task file is written through a unique temp name: a leftover fixed name cannot block it.
  mkdirSync(join(tmp, 'makarasty', 'coord', 'tasks.json.tmp'), { recursive: true })
  check('tasks.json does not use a fixed temp name', run(['track', 'chatT', 'main', 'p', 'task']).status === 0 && existsSync(join(tmp, 'makarasty', 'coord', 'tasks.json')))
  // continueAnswer: only a pure continue question with a yes-like option, and nothing that needs the person's own consent.
  const ask = (q: string, labels: string[]): Item => ({ id: 'a', kind: 'ask', at: 0, session: 's', cwd: '', chat: '', questions: [{ question: q, options: labels.map((label) => ({ label })) }] })
  check('continueAnswer picks the recommended yes-like option', JSON.stringify(continueAnswer((ask('Продолжать?', ['Нет', 'Да (Рекомендую)'])))) === JSON.stringify({ 'Продолжать?': 'Да (Рекомендую)' }))
  check('continueAnswer refuses consent words, no yes option, and a non-continue question', !continueAnswer((ask('Продолжить и закоммитить?', ['Да']))) && !continueAnswer((ask('Continue?', ['Stop', 'Show plan']))) && !continueAnswer((ask('Какую базу?', ['Да'])))  && CONSENT.test('Deploy now') && CONSENT.test('удалить') && !CONSENT.test('Продолжить, довести до конца'))
  const full = (q: Partial<Question>): Item => ({ id: 'a', kind: 'ask', at: 0, session: 's', cwd: '', chat: '', questions: [{ question: 'Продолжать?', options: [{ label: 'Да' }, { label: 'Нет' }], ...q }] })
  const stakes = ['Продолжать и запушить?', 'Продолжить и смержить в master?', 'Продолжать, задеплоить на прод?', 'Продолжить выкатку на прод?', 'Продолжить, стереть старые данные?', 'Продолжить, перезаписав прод-базу?', 'Продолжить и отправить письмо клиенту?', 'Continue and ship it to production?', 'Продолжить и сбросить базу?', 'Продолжить, снести старую ветку?', 'Продолжить и откатить миграцию?', 'Продолжить и залить на сервер?', 'Продолжить и очистить папку dist?', 'Continue and reset the database?', 'Continue with a force rebase?', 'Continue and buy the domain?', 'Continue and close the PR?']
  check('continueAnswer refuses a stake in the question, however prefixed', stakes.every((q) => !continueAnswer(full({ question: q }))) && !!continueAnswer(full({})) && !!continueAnswer(full({ question: 'Продолжить с миграцией схемы?' })) && !continueAnswer(full({ question: 'Продолжить, пока ты не уйдёшь на обед и мы не вернёмся к этому разговору позже?' })))
  check('continueAnswer refuses a stake in the header, a description or a preview', !continueAnswer(full({ header: 'Деплой' })) && !continueAnswer(full({ options: [{ label: 'Да', description: 'выкатит на прод' }, { label: 'Нет' }] })) && !continueAnswer(full({ options: [{ label: 'Да', preview: 'git push origin master' }, { label: 'Нет' }] })))
  check('continueAnswer refuses a choice between approaches and options that are not one yes plus one no', !continueAnswer(full({ question: 'Как продолжим?', options: [{ label: 'Продолжить через REST (Рекомендую)' }, { label: 'Продолжить через GraphQL' }] })) && !continueAnswer(full({ options: [{ label: 'Да' }, { label: 'Нет' }, { label: 'Позже' }] })) && !continueAnswer(full({ options: [{ label: 'Да' }, { label: 'Сначала покажи план' }] })))
  // list shows what a standing rule answered, once, with the undo hint.
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'auto.jsonl'), JSON.stringify({ at: Date.now() - 60e3, id: 'chatZ~t1', chat: 'Чат Z (chatZ)', question: 'Продолжать?', label: 'Да', rule: 'Continue questions: answered yes.' }) + '\n')
  const auto1 = run(['list']), auto2 = run(['list'])
  check('list shows an answer given by a standing rule once, with the undo hint', auto1.stdout.includes('## Answered by a standing rule (last 24 h)') && auto1.stdout.includes('отмени chatZ~t1') && !auto2.stdout.includes('standing rule'), auto1.stdout + auto2.stdout)
  // scan: questions waiting in live chats of any account, read from the shared transcript tree, filed as items.
  const cdir = join(prof, 'dev', 'claude-code-sessions', 'acc7', 'org'); mkdirSync(cdir, { recursive: true })
  const tdir = join(tmp, 'projects', 'C--work-scan'); mkdirSync(tdir, { recursive: true })
  // the question's timestamp (2 h ago): `at` must carry it
  const T = Math.floor(Date.now() / 1000) * 1000 - 2 * 3600e3
  const line = (type: string, content: unknown, x: Record<string, unknown> = {}) => JSON.stringify({ type, timestamp: new Date(x['ts'] === undefined ? T : Number(x['ts'])).toISOString(), message: { role: type, content }, ...x })
  const askTool = (id: string) => ({ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question: `Which DB for ${id}?`, options: [{ label: 'Postgres' }, { label: 'SQLite' }] }] } })
  const wrapTool = (id: string) => ({ type: 'tool_use', id, name: 'mcp__ccd_turn__wrap_up', input: { ask: `Push the branch ${id}?`, recap: 'Fixed login.', actions: [{ label: 'Yes, push' }, { label: 'Not now' }] } })
  /** @param {string} name @param {string[]} lines @param {{ago?: number, archived?: boolean, unwatched?: boolean}} [o] */
  const chat = (name: string, lines: string[], opts: { ago?: number; archived?: boolean; unwatched?: boolean } = {}) => {
    const cliId = randomUUID(), hostId = `local_${randomUUID()}`
    writeFileSync(join(cdir, `${hostId}.json`), JSON.stringify({ cliSessionId: cliId, cwd: `C:\\work\\${name}`, title: `Chat ${name}`, lastActivityAt: Date.now() - (opts.ago ?? 60e3), isArchived: opts.archived === true }))
    writeFileSync(join(tdir, `${cliId}.jsonl`), `${lines.join('\n')}\n`)
    if (opts.unwatched !== true) watch(hostId)
    return { cli: cliId, host: hostId }
  }
  const u = (text: string) => line('user', text)
  const toolRes = (id: string) => line('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }])
  const open1 = chat('open-ask', [u('Сделай выгрузку'), line('assistant', [{ type: 'text', text: 'Нужна база.' }, askTool('toolu_A1')])])
  const answered = chat('answered-ask', [u('x'), line('assistant', [askTool('toolu_A2')]), toolRes('toolu_A2'), line('assistant', [{ type: 'text', text: 'ok' }])])
  const wrapLater = chat('wrap-later', [u('x'), line('assistant', [wrapTool('toolu_W1')]), u('да, пушь')])
  const wrapOpen = chat('wrap-open', [u('Почини логин'), line('assistant', [wrapTool('toolu_W2')])])
  const existing = chat('has-item', [u('x'), line('assistant', [askTool('toolu_A3')])])
  const held = chat('held', [u('x'), line('assistant', [askTool('toolu_A4')])])
  const me = chat('inbox-itself', [u('x'), line('assistant', [askTool('toolu_A5')])])
  const oldChat = chat('stale', [u('x'), line('assistant', [askTool('toolu_A6')])], { ago: 30 * 3600e3 })
  const arch = chat('archived', [u('x'), line('assistant', [askTool('toolu_A7')])], { archived: true })
  const side = chat('sidechain', [u('x'), line('assistant', [askTool('toolu_A8')], { isSidechain: true })])
  const big = chat('big', [...Array.from({ length: 3000 }, (_, i) => line('user', `${'filler '.repeat(150)}${i}`)), line('assistant', [askTool('toolu_A9')])])
  const meta = chat('meta-after', [u('x'), line('assistant', [askTool('toolu_B1')]), line('user', 'hook text', { isMeta: true })])
  // the chat is active now, its question is 8 days old
  const old8 = chat('eight-days', [u('x'), line('assistant', [askTool('toolu_D8')], { ts: Date.now() - 8 * 24 * 3600e3 })])
  const wrapRe = chat('wrap-reask', [u('x'), line('assistant', [wrapTool('toolu_R2')])])
  const own = chat('his-own', [u('x'), line('assistant', [askTool('toolu_O1')])], { unwatched: true })
  const idOf = (c: {cli: string}, tool: string) => `${c.cli}~${tool}`
  mkdirSync(join(root, 'items'), { recursive: true }); mkdirSync(join(tmp, 'makarasty', 'hold', held.cli), { recursive: true })
  writeFileSync(join(root, 'items', `${idOf(existing, 'toolu_A3')}.json`), '{"mine":1}')
  writeFileSync(join(tmp, 'makarasty', 'hold', held.cli, 'index.md'), 'collecting\n- a\n')
  // the inbox chat is whoever runs the scan: its own session id
  // an earlier box of wrap-reask that the inbox answered and the chat has not taken yet
  mkdirSync(join(root, 'answers'), { recursive: true })
  writeFileSync(join(root, 'items', `${wrapRe.cli}~toolu_R1.json`), JSON.stringify({ id: `${wrapRe.cli}~toolu_R1`, kind: 'choice', at: T, session: wrapRe.cli, ask: 'Push?', actions: ['Yes'] }))
  writeFileSync(join(root, 'answers', `${wrapRe.cli}~toolu_R1.json`), JSON.stringify({ id: `${wrapRe.cli}~toolu_R1`, at: T, by: 'inbox', choice: 'Yes' }))
  const meEnv = { ...penv, CLAUDE_CODE_SESSION_ID: me.cli }
  const sc = spawnSync(process.execPath, [cli, 'scan'], { env: meEnv, encoding: 'utf8' })
  const itemOf = (c: { cli: string }, tool: string): Rec | undefined => { try { return asRec(parse(readFileSync(join(root, 'items', `${idOf(c, tool)}.json`), 'utf8'))) } catch { return undefined } }
  const a1 = itemOf(open1, 'toolu_A1'), w2 = itemOf(wrapOpen, 'toolu_W2')
  check('scan files an open AskUserQuestion as an ask item with its questions, chat, folder, app id, account, time', sc.status === 0 && a1?.['kind'] === 'ask' && asRec(asList(a1['questions'])[0])['question'] === 'Which DB for toolu_A1?' && a1['session'] === open1.cli && a1['host'] === open1.host && a1['cwd'] === 'C:\\work\\open-ask' && a1['account'] === 'acc7' && a1['profile'] === 'dev' && a1['at'] === T && a1['found'] === 'scan' && str(a1['chat']).startsWith('Chat open-ask (') && str(a1['context']).includes('assistant: Нужна база.'), sc.stdout + sc.stderr + JSON.stringify(a1))
  check('scan files a wrap_up ask nobody answered as a choice item with its actions and recap', w2?.['kind'] === 'choice' && w2['ask'] === 'Push the branch toolu_W2?' && asList(w2['actions']).join('|') === 'Yes, push|Not now' && w2['recap'] === 'Fixed login.' && w2['found'] === 'scan', JSON.stringify(w2))
  check('scan prints one line per filed item', sc.stdout.split('\n').filter((l) => l.startsWith('inbox: found a waiting question')).length === 4 && sc.stdout.includes('toolu_W2'), sc.stdout)
  check('scan files nothing for an answered AskUserQuestion, nor a wrap_up with a later prompt', !itemOf(answered, 'toolu_A2') && !itemOf(wrapLater, 'toolu_W1'))
  check('scan leaves an existing item alone (no duplicate, no rewrite)', readFileSync(join(root, 'items', `${idOf(existing, 'toolu_A3')}.json`), 'utf8') === '{"mine":1}' && !sc.stdout.includes('toolu_A3'))
  check('scan skips a hold chat, the inbox chat itself, a chat idle over 24 h, an archived one, a subagent turn', !itemOf(held, 'toolu_A4') && !itemOf(me, 'toolu_A5') && !itemOf(oldChat, 'toolu_A6') && !itemOf(arch, 'toolu_A7') && !itemOf(side, 'toolu_A8'))
  check('scan skips a chat the inbox does not watch: one he opened himself', !itemOf(own, 'toolu_O1') && !sc.stdout.includes('toolu_O1'))
  check('a question older than 24 h is not filed even in a chat active now', !itemOf(old8, 'toolu_D8') && !sc.stdout.includes('toolu_D8'))
  check('a wrap_up while the chat\'s earlier box answer is undelivered is not filed', !itemOf(wrapRe, 'toolu_R2') && !sc.stdout.includes('toolu_R2'))
  mkdirSync(join(root, 'delivered'), { recursive: true }); writeFileSync(join(root, 'delivered', `${wrapRe.cli}~toolu_R1`), '1')
  check('once that answer is delivered the wrap_up is filed (found: scan)', spawnSync(process.execPath, [cli, 'scan'], { env: meEnv, encoding: 'utf8' }).stdout.includes('toolu_R2') && itemOf(wrapRe, 'toolu_R2')?.['found'] === 'scan')
  check('scan reads the tail of a transcript far bigger than the tail', !!itemOf(big, 'toolu_A9'))
  check('a hook-injected meta message after the question does not cancel it', !!itemOf(meta, 'toolu_B1'))
  const sc2 = spawnSync(process.execPath, [cli, 'scan'], { env: meEnv, encoding: 'utf8' })
  check('a second scan files nothing again', sc2.stdout.includes('scan found no waiting question') && !sc2.stdout.includes('found a waiting'), sc2.stdout)
  writeFileSync(join(root, 'answers', `${idOf(open1, 'toolu_A1')}.json`), '{}')
  rmSync(join(root, 'items', `${idOf(open1, 'toolu_A1')}.json`))
  check('an answered item is not filed again by a scan', !spawnSync(process.execPath, [cli, 'scan'], { env: meEnv, encoding: 'utf8' }).stdout.includes('toolu_A1'))
  // interrupted: chats the power-off cut mid-work (boot set 1 h after the fixtures' timestamps).
  const asst = (c: unknown[], stop: string, x = {}) => line('assistant', c, { ...x, message: { role: 'assistant', content: c, stop_reason: stop } })
  const midTurn = chat('cut-mid-turn', [u('build it'), asst([{ type: 'tool_use', id: 'toolu_M1', name: 'Bash', input: {} }], 'tool_use')])
  // The launch as a Code Mode chat records it: the message text is empty, the id is in toolUseResult.
  const launch = (toolUseResult: Record<string, unknown>) => line('user', [{ type: 'tool_result', tool_use_id: 'repl_1', content: '' }], { isVirtual: true, toolUseResult })
  const agent = (id: string) => launch({ status: 'async_launched', agentId: id }), cmd = (id: string) => launch({ stdout: '', backgroundTaskId: id })
  const note = (id: string, body: string) => `<task-notification><task-id>${id}</task-id>${body}</task-notification>`
  const DONE = '<status>completed</status>', END = asst([{ type: 'text', text: 'waiting' }], 'end_turn')
  const attached = (text: string) => line('attachment', '', { attachment: { type: 'queued_command', prompt: text } })
  const bgCmd = chat('cut-bg-command', [u('x'), cmd('bcmd1'), END])
  const bgQueued = chat('cut-report-only-queued', [u('x'), cmd('bcmd2'), END, line('queue-operation', '', { content: note('bcmd2', '<status>failed</status>') })])
  const bgAgain = chat('cut-agent-woken-again', [u('x'), agent('awake1'), attached(note('awake1', DONE)), attached(note('awake1', '<summary>Agent "a" is working again: another agent sent it a message</summary>')), END])
  const bgSeen = chat('bg-reported-attachment', [u('x'), agent('aseen1'), attached(note('aseen1', DONE)), END])
  const bgStopped = chat('bg-stopped-by-chat', [u('x'), cmd('bstop1'), launch({ message: 'Successfully stopped task: bstop1 (vite)', task_id: 'bstop1' }), END])
  const byHim = chat('stopped-by-him', [u('build it'), asst([{ type: 'tool_use', id: 'toolu_M3', name: 'Bash', input: {} }], 'tool_use'), line('user', [{ type: 'text', text: '[Request interrupted by user for tool use]' }])])
  const bgOpen = chat('cut-bg-agent', [u('x'), agent('abc123def'), asst([{ type: 'text', text: 'waiting' }], 'end_turn')])
  const bgDone = chat('bg-reported', [u('x'), agent('fed321cba'), line('user', '<task-notification><task-id>fed321cba</task-id><status>completed</status></task-notification>'), asst([{ type: 'text', text: 'done' }], 'end_turn')])
  const quiet = chat('ended-clean', [u('x'), asst([{ type: 'text', text: 'all done' }], 'end_turn')])
  const after = chat('resumed-after-boot', [u('x'), asst([{ type: 'tool_use', id: 'toolu_M2', name: 'Bash', input: {} }], 'tool_use', { ts: T + 2 * 3600e3 })])
  const ir = spawnSync(process.execPath, [cli, 'interrupted'], { env: { ...meEnv, INBOX_BOOT: String(T + 3600e3) }, encoding: 'utf8' })
  const hit = (c: {host: string}) => ir.stdout.split('\n').find((l) => l.includes(c.host)) ?? ''
  check('interrupted lists a chat cut mid-turn and one whose background agent never reported', hit(midTurn).includes('\tmid-turn\t') && hit(bgOpen).includes('1 background task(s) unreported'), ir.stdout + ir.stderr)
  check('interrupted lists an unreported background command, a report that was only queued, an agent woken again', [bgCmd, bgQueued, bgAgain].every((c) => hit(c).includes('1 background task(s) unreported')), ir.stdout + ir.stderr)
  check('interrupted skips a report delivered as an attachment, a task the chat stopped, a turn he stopped himself', !hit(bgSeen) && !hit(bgStopped) && !hit(byHim), ir.stdout)
  check('interrupted skips a reported agent, a turn that ended clean, a chat active after boot, the inbox chat itself', !hit(bgDone) && !hit(quiet) && !hit(after) && !ir.stdout.includes(me.host), ir.stdout)
  // The built-in list (`claude agents --json`): a dialog of a live chat that it shows idle is gone; one it shows waiting is filed.
  const liveIdle = chat('live-idle', [u('x'), line('assistant', [askTool('toolu_L3')])]), liveWait = chat('live-waiting', [u('x'), line('assistant', [askTool('toolu_L4')])])
  const agents = JSON.stringify([{ sessionId: liveIdle.cli, kind: 'interactive', status: 'idle' }, { sessionId: liveWait.cli, kind: 'interactive', status: 'waiting', waitingFor: 'input needed' }])
  const sc3 = spawnSync(process.execPath, [cli, 'scan'], { env: { ...meEnv, INBOX_AGENTS: agents }, encoding: 'utf8' })
  check('scan skips an open AskUserQuestion of a chat the built-in list shows live and not waiting; files one it shows waiting', !itemOf(liveIdle, 'toolu_L3') && !!itemOf(liveWait, 'toolu_L4'), sc3.stdout + sc3.stderr)
  // list: becoming the inbox (first mark, or --take) scans; an ordinary list of the inbox chat does not
  const lateChat = chat('late-ask', [u('x'), line('assistant', [askTool('toolu_L1')])])
  writeFileSync(join(root, 'self'), 'otherChat'); writeFileSync(join(root, 'beat'), String(Date.now() - 10e3))
  const ro2 = spawnSync(process.execPath, [cli, 'list'], { env: meEnv, encoding: 'utf8' })
  check('a read-only list scans nothing', !ro2.stdout.includes('toolu_L1') && !itemOf(lateChat, 'toolu_L1'), ro2.stdout)
  const tk = spawnSync(process.execPath, [cli, 'list', '--take'], { env: meEnv, encoding: 'utf8' })
  check('list --take scans, and the filed item is in the same list', tk.stdout.includes('toolu_L1') && !!itemOf(lateChat, 'toolu_L1') && tk.stdout.includes('Which DB for toolu_L1?'), tk.stdout)
  const lateChat2 = chat('late-ask2', [u('x'), line('assistant', [askTool('toolu_L2')])])
  spawnSync(process.execPath, [cli, 'list'], { env: meEnv, encoding: 'utf8' })
  check('a plain list by the chat that already is the inbox does not scan', !itemOf(lateChat2, 'toolu_L2'))
  writeFileSync(join(root, 'self'), 'inboxChat')

  // ---- the 2026-11-13 concept: source, no send into a chat that stopped waiting, mute is silence, first run, one line per chat
  {
    const profRoot = join(tmp, 'concept-profiles'), reg = join(profRoot, 'main', 'claude-code-sessions', 'my-account', 'org')
    mkdirSync(reg, { recursive: true })
    const H = (n: number) => `local_${String(n).repeat(8)}-0000-0000-0000-000000000000`
    const regChat = (n: number, extra: Rec = {}) =>{  writeFileSync(join(reg, `${H(n)}.json`), JSON.stringify({ cliSessionId: `cs${n}`, cwd: `C:/work/proj${n}`, lastActivityAt: Date.now() - 60e3, title: `Чат номер ${n}`, ...extra })); }
    regChat(1); regChat(2); regChat(3, { isArchived: true }); regChat(4); regChat(5)
    regChat(6, { title: 'FINISHED старый деплой' }); regChat(7, { cliSessionId: 'cs1', lastActivityAt: Date.now() - 5 * 60e3, title: 'Чат номер 1 (копия на dev)' }); regChat(8, { lastActivityAt: Date.now() - 2 * 3600e3 }); regChat(9, { title: 'Инбокс' })
    const C = (argv: string[], input = '') => spawnSync(process.execPath, [cli, ...argv], { env: { ...env, INBOX_PROFILES_DIR: profRoot, CLAUDE_CODE_SESSION_ID: 'conceptInbox' }, input, encoding: 'utf8' })
    const box = (n: number, extra: Rec = {}) =>{  put({ id: `cs${n}~b${n}`, kind: 'choice', at: Date.now() - 5 * 60e3, session: `cs${n}`, host: H(n), cwd: `C:/work/proj${n}`, chat: `Чат номер ${n} (cs${n})`, ask: `Запушить ветку ${n}?`, actions: ['Да', 'Нет'], ...extra }); }
    rmSync(join(root, 'self'), { force: true })

    // 5. it watches only what it started or he named, never asks which, and switches nothing on by itself (owner, 2026-11-18)
    const fl1 = C(['list']), on5 = (n: number) => existsSync(join(root, 'reports', 'on', H(n)))
    check('5. the first list asks nothing and switches no chat on by itself: his own chats are left alone', !fl1.stdout.includes('AskUserQuestion') && !fl1.stdout.includes('inbox: watching') && ![1, 2, 3, 4, 5, 6, 7, 8, 9].some(on5), fl1.stdout)
    for (const n of [1, 2, 3, 4, 5]) watch(H(n))
    // FINISHED is never watched; an old auto mark counts for nothing
    watch(H(6)); watch(H(8), 'auto 2026-11-13T17:01:53.826Z')
    const bd = C(['followed'])
    check('5. followed: one line per watched chat and a count line, nothing more', bd.stdout.startsWith('watching 4 chats') && bd.stdout.includes(`- proj1 · [Чат номер 1](#${H(1)})`) && !bd.stdout.includes('Чат номер 8') && bd.stdout.split(/\r?\n/u).filter(Boolean).length === 6, bd.stdout)

    // 1. every item names its source, as the question must start
    box(1)
    const lst1 = C(['list'])
    check('1. list gives each item the source its question must start with', lst1.stdout.includes('Start each question with: proj1 · Чат номер 1: '), lst1.stderr + lst1.status)
    check('5. a chat waiting for him says so on its line', C(['followed']).stdout.includes('WAITS FOR YOU: Запушить ветку 1?'))
    // A chat started from another session: its first prompt is that session's brief, its name is the app title (2026-11-13).
    box(2, { id: 'cs2~bg', chat: 'Background (from the session that started you): the owner… (cs2)' })
    const lb = C(['list'])
    check('1. the source is the chat title from the app, not its first prompt (a started chat opens with a brief)', lb.stdout.includes('Start each question with: proj2 · Чат номер 2: ') && lb.stdout.includes(`Open the chat: [Чат номер 2 (cs2)](#${H(2)})`) && !lb.stdout.includes('Background (from') && readJ(join(root, 'items', 'cs2~bg.json'))['chat'] === 'Чат номер 2 (cs2)', lb.stdout)
    C(['done', 'cs2~bg'])

    // 2. not sent into a chat that no longer waits
    box(2)
    appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now(), session: 'cs2', text: 'сам запушу' })}\n`)
    const a2 = C(['answer', 'cs2~b2', 'Да'])
    check('2. an answer after he wrote in that chat is kept but not sent, and says so', a2.status === 0 && a2.stdout.includes('NOT SENT') && a2.stdout.includes('you wrote in that chat') && existsSync(join(root, 'skipped', 'cs2~b2')), a2.stdout)
    box(4, { at: Date.now() - 13 * 3600e3 })
    box(3)
    const l2 = C(['list'])
    const answered4 = (): boolean => existsSync(join(root, 'answers', 'cs4~b4.json')) && existsSync(join(root, 'answers', 'cs3~b3.json'))
    check('2. a box 13 h old and one of an archived chat are not asked: one line each, and they close', l2.stdout.includes('## Not asked') && l2.stdout.includes('proj4 · Чат номер 4: the question is over 12 h old') && l2.stdout.includes('the chat is archived') && !l2.stdout.includes('id: cs4~b4') && answered4(), l2.stdout)
    check('2. a card stays a proposal even 13 h old', (put({ id: 'cs5~c5', kind: 'card', at: Date.now() - 13 * 3600e3, session: 'cs5', host: H(5), cwd: 'C:/work/proj5', chat: 'Чат номер 5 (cs5)', title: 'Чистка логов', brief: 'x' }), C(['list']).stdout.includes('id: cs5~c5')))
    C(['done', 'cs5~c5'])
    writeFileSync(join(root, 'skipped', 'cs1~old'), 'you wrote in that chat after the question')
    const l3 = C(['list']), l4 = C(['list'])
    check('7. an unsent answer is told once, then never again', l3.stdout.includes('## Answered but not sent') && l3.stdout.includes('cs1~old') && !l4.stdout.includes('cs1~old') && !l4.stdout.includes('cs2~b2'), `${l3.stdout}\n---\n${l4.stdout}`)

    // 4. mute is silence
    put({ id: 'cs1~r1', kind: 'ask', at: Date.now() - 60e3, session: 'cs1', host: H(1), cwd: 'C:/work/proj1', chat: 'Чат номер 1 (cs1)', questions: [{ question: 'Какую базу?', options: [{ label: 'A' }, { label: 'B' }] }] })
    mkdirSync(join(root, 'reports'), { recursive: true }); writeFileSync(join(root, 'reports', 'cs1~turn-9.json'), JSON.stringify({ id: 'cs1~turn-9', at: Date.now(), session: 'cs1', host: H(1), cwd: 'C:/work/proj1', chat: 'x', recap: 'Сделал миграцию' }))
    const m = C(['mute', H(1)])
    check('4. mute: its open questions leave the inbox, its reports switch off', m.stdout.includes('nothing of it comes here') && existsSync(join(root, 'muted', H(1))) && !existsSync(join(root, 'muted', 'cs1')) && !existsSync(join(root, 'reports', 'on', H(1))) && readJ(join(root, 'answers', 'cs1~r1.json'))['by'] === 'chat', m.stdout)
    const lm = C(['list'])
    check('4. a muted chat shows nothing in list: no question, no report, no "not asked" line', !lm.stdout.includes('proj1') && !lm.stdout.includes('Сделал миграцию'), lm.stdout)
    box(1, { id: 'cs1~b9' })
    check('4. an answer for a muted chat is not sent', C(['answer', 'cs1~b9', 'Да']).stdout.includes('the chat is muted'))
    check('4. mute also names the session id for a send by it, without muting a clone (muted/ holds the app id only)', readFileSync(join(root, 'muted-cli', 'cs1'), 'utf8') === H(1) && !existsSync(join(root, 'muted', 'cs1')))
    writeFileSync(join(root, 'reports', 'on', 'cs2'), 'old switch'); writeFileSync(join(root, 'reports', 'on', H(2)), 'auto')
    spawnSync(process.execPath, [cli, 'report', 'off'], { env: { ...env, INBOX_PROFILES_DIR: profRoot, CLAUDE_CODE_SESSION_ID: 'cs2', CLAUDE_CODE_HOST_SESSION_ID: H(2) }, encoding: 'utf8' })
    check('report off with no id switches off both the app id and an older session-id switch, and sticks', !existsSync(join(root, 'reports', 'on', 'cs2')) && !existsSync(join(root, 'reports', 'on', H(2))) && existsSync(join(root, 'reports', 'off', H(2))))
    check('4. follow lifts the mute', C(['follow', H(1)]).status === 0 && !existsSync(join(root, 'muted', H(1))) && existsSync(join(root, 'reports', 'on', H(1))))

    // Review of 1.19.21..39: the wake's names, the explanation kept on a rename, markers of long-swept items.
    box(2, { id: 'cs2~n1', chat: 'Background (from the session that started this one) (cs2)', explain: 'Чат спрашивает про пуш.' })
    const nm = C(['names', 'cs2~n1', 'no~such'])
    const n1 = readJ(join(root, 'items', 'cs2~n1.json'))
    check('1. names prints each item\'s app title and renames it on disk, keeping its explanation', nm.stdout.trim() === 'cs2~n1\tЧат номер 2 (cs2)' && n1['chat'] === 'Чат номер 2 (cs2)' && n1['explain'] === 'Чат спрашивает про пуш.', nm.stdout + nm.stderr)
    for (const d of ['announced', 'skipped']) { mkdirSync(join(root, d), { recursive: true }); for (const f of ['gone~old', 'gone~new']) writeFileSync(join(root, d, f), '') }
    const oldSecs = (Date.now() - 8 * 24 * 3600e3) / 1000
    for (const d of ['announced', 'skipped']) utimesSync(join(root, d, 'gone~old'), oldSecs, oldSecs)
    C(['list'])
    check('9. list sweeps markers of items gone over 7 days, keeps fresh ones', !existsSync(join(root, 'announced', 'gone~old')) && !existsSync(join(root, 'skipped', 'gone~old')) && existsSync(join(root, 'announced', 'gone~new')))
    writeFileSync(join(root, 'self'), 'inboxChat')
  }

  // ---- 2026-11-18: cards and boxes whose work is done are not asked (weekend cards 40-110 h old were asked again).
  // Shaped like the real records: a card item with its taskId and host; app chats with spawnedFrom, createdAt, latestUserFrameAt.
  {
    const profRoot = join(tmp, 'done-profiles')
    const H = (n: string) => `local_${n.repeat(8)}-0000-0000-0000-000000000000`
    const h = 3600e3
    const now = Date.now()
    const regAt = (acct: string) => { const d = join(profRoot, acct, 'claude-code-sessions', 'my-account', 'org'); mkdirSync(d, { recursive: true }); return d }
    const reg = (n: string, extra: Rec = {}, acct = 'main') =>{  writeFileSync(join(regAt(acct), `${H(n)}.json`), JSON.stringify({ sessionId: H(n), cliSessionId: `ds${n}`, cwd: `C:/work/p${n}`, title: `Чат ${n}`, createdAt: now - 200 * h, lastActivityAt: now - 60e3, latestUserFrameAt: now - 300 * h, ...extra })); }
    for (const n of '123456789') watch(`ds${n}`)
    const card = (n: string, k: string, ago: number, extra: Rec = {}) =>{  put({ id: `ds${n}~${k}`, kind: 'card', at: now - ago, session: `ds${n}`, host: H(n), cwd: `C:/work/p${n}`, chat: `Чат ${n} (ds${n})`, title: `Карточка ${k}`, brief: 'x', taskId: `task_${k}`, ...extra }); }
    const D = (argv: string[]) => spawnSync(process.execPath, [cli, ...argv], { env: { ...env, INBOX_PROFILES_DIR: profRoot, CLAUDE_CODE_SESSION_ID: 'doneInbox' }, encoding: 'utf8' })
    // A repo with an origin: one commit pushed to origin/master, one only local.
    const repo = join(tmp, 'pushrepo')
    const bareRepo = join(tmp, 'pushrepo.git')
    const g = (argv: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...argv], { encoding: 'utf8' }).stdout.trim()
    g(['init', '-q', '--bare', bareRepo]); g(['init', '-q', '-b', 'master', repo]); g(['-C', repo, 'remote', 'add', 'origin', bareRepo])
    g(['-C', repo, 'commit', '-q', '--allow-empty', '-m', 'a']); const pushed = g(['-C', repo, 'rev-parse', '--short', 'HEAD']); g(['-C', repo, 'push', '-q', 'origin', 'master'])
    g(['-C', repo, 'commit', '-q', '--allow-empty', '-m', 'b']); const local = g(['-C', repo, 'rev-parse', '--short', 'HEAD']); g(['-C', repo, 'branch', 'release'])
    const box = (n: string, k: string, askText: string, extra: Rec = {}) =>{  put({ id: `ds${n}~${k}`, kind: 'choice', at: now - 2 * h, session: `ds${n}`, host: H(n), cwd: repo, chat: `Чат ${n} (ds${n})`, ask: askText, actions: ['Да', 'Нет'], ...extra }); }

    // the coordinator chat is busy now; the card's session runs on another account
    reg('1'); card('1', 'started', 110 * h)
    reg('a', { title: 'Карточка started', createdAt: now - 100 * h, spawnedFrom: { sessionId: H('1'), taskId: 'task_started', title: 'Карточка started', sideSession: true } }, 'dev2')
    // started another way, under its title
    card('1', 'byname', 30 * h); reg('b', { title: 'карточка  byname', createdAt: now - 20 * h })
    // a chat by that title from before the card: not its session
    card('1', 'sametitle', 30 * h, { title: 'Чат c' }); reg('c', { title: 'Чат c', createdAt: now - 40 * h })
    // card and chat untouched for days
    reg('2', { lastActivityAt: now - 41 * h }); card('2', 'idle', 49 * h)
    // old, but its chat works on: still a proposal
    reg('3', { lastActivityAt: now - 5 * h }); card('3', 'oldlive', 49 * h)
    reg('4'); card('4', 'typed', 13 * h); appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: now - 12 * h, session: 'ds4', text: 'давай сначала другое' })}\n`)
    // its chat active, nothing since: still asked
    reg('5'); card('5', 'fresh', 30 * h)
    reg('6'); box('6', 'pushed', `Запушить ${pushed} в master?`); box('6', 'unpushed', `Запушить ${local} в master?`)
    // the branch it names does not hold it
    box('6', 'onother', `Запушить ${pushed} в release?`)
    reg('7', { latestUserFrameAt: now - h }); box('7', 'later', 'Создать на sandbox тестовую систему?'); box('7', 'sameturn', 'Сделать ещё?', { at: now - h - 10e3 })
    reg('8', { lastActivityAt: now - 72 * h }); put({ id: 'ds8~dialog', kind: 'ask', at: now - 72 * h, session: 'ds8', host: H('8'), cwd: 'C:/work/p8', chat: 'Чат 8 (ds8)', questions: [{ question: 'Какую базу?', options: [{ label: 'A' }, { label: 'B' }] }] })
    appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: now - 60 * h, session: 'ds8', text: 'потом' })}\n`)
    // this test's inbox chat takes over, not a read-only list
    rmSync(join(root, 'self'), { force: true })

    const l = D(['list'])
    const closedAs = (id: string) => { try { const c = readJ(join(root, 'answers', `${id}.json`))['choice']; return typeof c === 'string' ? c : undefined } catch { return undefined } }
    check('done: a card whose task id a session carries (another account) is not asked, with the session named', l.stdout.includes('card "Карточка started": started already as a session (Карточка started, ' + H('a') + ' on dev2)') && !l.stdout.includes('id: ds1~started') && /started already/u.test(closedAs('ds1~started') ?? ''), l.stdout)
    check('done: a card started under its exact title after it is not asked; a same-titled chat from before is no start', l.stdout.includes('card "Карточка byname": started already') && l.stdout.includes('id: ds1~sametitle'), l.stdout)
    check('done: a card a day old whose chat sat idle a day is not asked, with both ages', l.stdout.includes('card "Карточка idle": the card is from 49 h ago and its chat idle for 41 h') && !l.stdout.includes('id: ds2~idle'), l.stdout)
    check('done: a card he wrote in its chat after is not asked', l.stdout.includes('card "Карточка typed": you wrote in that chat after the card') && !l.stdout.includes('id: ds4~typed'), l.stdout)
    check('done: a push box whose commit is on the branch it names is not asked; unpushed, or on no named branch, it is', l.stdout.includes('the commit is already on origin/master') && !l.stdout.includes('id: ds6~pushed') && l.stdout.includes('id: ds6~unpushed') && l.stdout.includes('id: ds6~onother'), l.stdout)
    check('done: a box whose chat began a new turn since is not asked; one from that same turn is', l.stdout.includes('the chat went on to a new turn since') && !l.stdout.includes('id: ds7~later') && l.stdout.includes('id: ds7~sameturn'), l.stdout)
    // His answer goes to a box whose chat a background task's notice woke meanwhile (five were dropped, 2026-12-23 to 12-28).
    box('7', 'woken', 'Какой вид берём?', { phone: true })
    const wk = D(['answer', 'ds7~woken', '3'])
    check('done: an answer to a box whose chat went on to a new turn by itself is sent', wk.status === 0 && !wk.stdout.includes('NOT SENT') && !existsSync(join(root, 'skipped', 'ds7~woken')), wk.stdout)
    check('done: still asked: a fresh card, an old card of a working chat, a live dialog of an idle chat he wrote in', ['ds5~fresh', 'ds3~oldlive', 'ds8~dialog'].every((i) => l.stdout.includes(`id: ${i}`) && (closedAs(i) ?? '') === ''), l.stdout)
    check('done: the not-asked list is shown once', !D(['list']).stdout.includes('## Not asked'))
    // An inbox answer to a card goes back even once its session runs (the card's chat withdraws the card on it).
    card('1', 'answered', 30 * h, { title: 'Карточка answered' }); reg('d', { title: 'Карточка answered', createdAt: now - 60e3 })
    const an = D(['answer', 'ds1~answered', 'Started from the inbox'])
    check('done: an inbox answer to a started card is still sent to its chat', an.status === 0 && !an.stdout.includes('NOT SENT') && !existsSync(join(root, 'skipped', 'ds1~answered')), an.stdout)
    writeFileSync(join(root, 'self'), 'inboxChat')
  }
  check('off removes the switch', run(['off']).status === 0 && !existsSync(join(tmp, 'makarasty', 'inbox.on')))

  // `telegram` takes no item id: from 1.19.52 to 1.19.62 it was refused with "needs an item id" and no message was answered.
  const inb = join(tmp, 'makarasty', 'telegram', 'inbound')
  mkdirSync(inb, { recursive: true }); writeFileSync(join(inb, '7001.json'), JSON.stringify({ id: 7001, text: 'ты тут?', message_id: 41, at: Date.now() }))
  const tgRun = spawnSync(process.execPath, [cli, 'telegram'], { env: { ...env, INBOX_CLAUDE: process.execPath, INBOX_TG_NO_RELAUNCH: '1' }, encoding: 'utf8', timeout: 60000 })
  const tgMsg = readJ(join(inb, '7001.json'))
  check('telegram runs with no item id; a run that failed (here: node as the CLI) marks nothing done, a retry is set', tgRun.status === 0 && !tgRun.stderr.includes('needs an item id') && tgMsg['done'] === undefined && tgMsg['fails'] === 1, tgRun.stderr)
  // A job: his words, then a background session (here node, which fails on `--bg`): the failure still goes to his Telegram.
  const jenv = { ...env, INBOX_CLAUDE: process.execPath }
  const job = spawnSync(process.execPath, [cli, 'job', tmp, 'kitty video', '--said', 'короткое веселое видео про darkkitty'], { env: jenv, encoding: 'utf8' })
  const jobFile = (): Rec | undefined => { try { const f = readdirSync(join(root, 'jobs'))[0]; return f === undefined ? undefined : asRec(parse(readFileSync(join(root, 'jobs', f), 'utf8'))) } catch { return undefined } }
  for (let i = 0; i < 60 && jobFile()?.['state'] === 'running'; i++) await new Promise((done) => { setTimeout(done, 250) })
  check('job starts on his words, runs detached and its end goes to his Telegram', job.status === 0 && jobFile()?.['state'] === 'failed' && readFileSync(sink, 'utf8').includes('<b>kitty video</b>'), job.stdout + job.stderr + JSON.stringify(jobFile()))
  const jid = str(jobFile()?.['id']), jo = spawnSync(process.execPath, [cli, 'job-open', jid], { env: jenv, encoding: 'utf8' })
  check('job-open of a job that never started a session says so, exit 1', jo.status === 1 && jo.stderr.includes('never started a session'), jo.stdout + jo.stderr)
  writeFileSync(join(root, 'jobs', `${jid}.json`), JSON.stringify({ ...jobFile(), state: 'running' }))
  check('job-open of a running job is refused: two writers would break its session', spawnSync(process.execPath, [cli, 'job-open', jid], { env: jenv, encoding: 'utf8' }).stderr.includes('still runs'))
  check('the same message starts no second job', spawnSync(process.execPath, [cli, 'job', tmp, 'kitty video', '--said', 'короткое веселое видео про darkkitty'], { env: jenv, encoding: 'utf8' }).status === 2)
  // A job as a built-in background session: a fake CLI answers `--bg` (prints its id, writes the transcript), `agents --json --all`
  // (working once, then done) and `stop`; the job reads its final message from the transcript and stops the idle session.
  const fake = join(tmp, 'fake-claude.mjs')
  const fakeLog = join(tmp, 'fake-claude.log')
  const bgSid = 'abcd1234-0000-4000-8000-000000000001'
  writeFileSync(fake, `import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
const a = process.argv.slice(2), log = ${JSON.stringify(fakeLog)}, polls = ${JSON.stringify(join(tmp, 'fake-polls'))}
appendFileSync(log, JSON.stringify(a) + '\\n')
if (a[0] === '--bg') { const d = ${JSON.stringify(join(tmp, 'projects', 'C--fake'))}; mkdirSync(d, { recursive: true })
  writeFileSync(d + '/${bgSid}.jsonl', [{ type: 'assistant', message: { content: [{ type: 'text', text: 'Working on it' }] } }, { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'a subagent' }] } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Video ready: C:/out/kitty.mp4' }] } }].map((e) => JSON.stringify(e)).join('\\n') + '\\n')
  console.error('Starting background service…'); console.log('backgrounded · abcd1234 · ' + a[a.indexOf('--name') + 1]) }
else if (a[0] === 'agents') { const first = !existsSync(polls); writeFileSync(polls, 'x'); console.log(JSON.stringify([{ id: 'abcd1234', sessionId: '${bgSid}', kind: 'background', state: first ? 'working' : (process.env.FAKE_STATE ?? 'done'), status: first ? 'busy' : 'idle' }])) }
`)
  appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now(), session: 'telegram', via: 'telegram', text: 'сделай ролик про рыжего кота для шортс' })}\n`)
  rmSync(join(root, 'jobs'), { recursive: true, force: true })
  const benv = { ...env, INBOX_CLAUDE: fake, INBOX_JOB_POLL_MS: '50' }, bjob = spawnSync(process.execPath, [cli, 'job', tmp, 'cat short', '--said', 'ролик про рыжего кота для шортс', '--effort', 'high'], { env: benv, encoding: 'utf8' })
  for (let i = 0; i < 80 && jobFile()?.['state'] === 'running'; i++) await new Promise((done) => { setTimeout(done, 250) })
  const calls = existsSync(fakeLog) ? readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean).map((l) => strList(parse(l))) : []
  const bgCall = calls.find((c) => c[0] === '--bg') ?? []
  check('a job starts a built-in background session with its name, model, effort and auto mode, his words in the prompt', bjob.status === 0 && bgCall[bgCall.indexOf('--name') + 1] === 'cat short' && bgCall[bgCall.indexOf('--model') + 1] === 'sonnet' && bgCall[bgCall.indexOf('--effort') + 1] === 'high' && bgCall[bgCall.indexOf('--permission-mode') + 1] === 'auto' && (bgCall.at(-1) ?? '').startsWith('ролик про рыжего кота'), bjob.stdout + bjob.stderr + JSON.stringify(calls))
  check('it polls the built-in list until done, then stops the idle session', calls.filter((c) => c[0] === 'agents').length >= 2 && calls.some((c) => c[0] === 'stop' && c[1] === 'abcd1234'), JSON.stringify(calls))
  check('its final message (the last main-thread text of its transcript) goes to his Telegram; the job keeps the session id', jobFile()?.['state'] === 'done' && jobFile()?.['sid'] === bgSid && jobFile()?.['bg'] === 'abcd1234' && readFileSync(sink, 'utf8').includes('<b>cat short</b> | Video ready:') && readFileSync(sink, 'utf8').includes('kitty.mp4') && !readFileSync(sink, 'utf8').includes('a subagent'), JSON.stringify(jobFile()) + readFileSync(sink, 'utf8').slice(-300))
  // A message written as a list starts with "-", which the CLI reads as an option: the prompt argument must not.
  appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now() + 1, session: 'telegram', via: 'telegram', text: '- сделай ролик про серого пса для шортс' })}\n`)
  writeFileSync(fakeLog, '')
  const dash = spawnSync(process.execPath, [cli, 'job', tmp, 'dog short', '--said', '- сделай ролик про серого пса'], { env: benv, encoding: 'utf8' })
  const dashArg = (): string => (readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean).map((l) => strList(parse(l))).find((c) => c[0] === '--bg') ?? []).at(-1) ?? ''
  for (let i = 0; i < 80 && dashArg() === ''; i++) await new Promise((done) => { setTimeout(done, 250) })
  check('a job whose words start with "-" hands the CLI a prompt that does not', dash.status === 0 && dashArg().includes('сделай ролик про серого пса') && !dashArg().startsWith('-'), dash.stderr + dashArg())
  for (let i = 0; i < 80 && readdirSync(join(root, 'jobs')).some((f) => readFileSync(join(root, 'jobs', f), 'utf8').includes('"running"')); i++) await new Promise((done) => { setTimeout(done, 250) })
  const bo = spawnSync(process.execPath, [cli, 'job-open', str(jobFile()?.['id'])], { env: benv, encoding: 'utf8' })
  check('job-open of a finished background job opens its session id (here: no app window, exit 1)', bo.status === 1 && bo.stdout.includes('no running app window'), bo.stdout + bo.stderr)
  for (const [state, name, said] of [['failed', 'fox short', 'ролик про весёлую лису для шортс'], ['stopped', 'owl short', 'ролик про сонную сову для шортс']] as const) {
    appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify({ at: Date.now(), session: 'telegram', via: 'telegram', text: said })}\n`)
    rmSync(join(root, 'jobs'), { recursive: true, force: true })
    const fj = spawnSync(process.execPath, [cli, 'job', tmp, name, '--said', said], { env: { ...benv, FAKE_STATE: state }, encoding: 'utf8' })
    for (let i = 0; i < 80 && jobFile()?.['state'] === 'running'; i++) await new Promise((done) => { setTimeout(done, 250) })
    const got = readFileSync(sink, 'utf8')
    check(`a job whose session ended ${state} is reported as failed, its half-way message not sent as the result`, fj.status === 0 && jobFile()?.['state'] === 'failed' && got.includes(`<b>${name}</b>`) && !got.includes(`<b>${name}</b> | Video ready:`), fj.stdout + fj.stderr + JSON.stringify(jobFile()) + got.slice(-300))
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
console.log(`${pass} passed, ${fail} failed`)
process.exit(fail > 0 ? 1 : 0)
