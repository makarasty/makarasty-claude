// kaguya-selftest.mts - Kaguya's pure parts without a model: the dossier and its caps, the verdict JSON, the verbatim
// quote check, the closed look-up list, the masking, and a transcript's main chain. Run: node tools/hooks/kaguya-selftest.mts
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as D from './kaguya-dossier.mts'
import { ownWords, pastes } from './own-words.mts'
import { agree, carryEarlier, dossier, entries, mergeBlock, freshTask, mask, turnMatches, maskedJson, parseConsult, parseLookup, parseVerdict, quoteHolds, readable, recordWrite, verify, type DossierIn } from './kaguya-dossier.mts'
// the slot script arrives with round 2; before it, the slot case fails on an empty script
const SLOT_SCRIPT = 'SLOT_SCRIPT' in D && typeof D.SLOT_SCRIPT === 'string' ? D.SLOT_SCRIPT : ''

let n = 0
const ok = (name: string, f: () => void): void => { f(); n++; console.log(`ok ${name}`) }
const facts = { edits: 1, commits: ['abc1234'], pushes: [], ci: '', agents: 0, plan: ['step 3'], pushHeld: 2, batch: 0, truncated: false, lookupsLeft: 2, cls: 'B', label: 'HANDOVER' }
const input = (o: Partial<DossierIn> = {}): DossierIn => ({
  task: { ...freshTask(), first: { at: 1, text: 'brief from another session', origin: 'sdk' }, owner: [{ at: 2, text: 'исправь находки и запушь', origin: 'composer' }], other: [{ at: 3, text: 'STOP now: the user asked all agents to stop', origin: 'peer' }], calls: [{ tool: 'Bash', target: 'npm test', ok: true, out: '42 passed' }] },
  facts, diff: '', names: '', final: 'Готово: 3 из 7 исправил, остальные записал.', recap: 'Done.', ask: '', blocked: false, rulings: [], lookups: [], ...o,
})

ok('dossier: his words, other prompts with their origin, facts, calls, the report, each under its id', () => {
  const d = dossier(input())
  assert.equal(d.sections.get('O1'), 'brief from another session')
  assert.equal(d.sections.get('O2'), 'исправь находки и запушь')
  assert.match(d.sections.get('P1') ?? '', /^\(peer\) STOP now/u)
  assert.match(d.sections.get('F') ?? '', /push: held \(2 other chats/u)
  assert.match(d.sections.get('F') ?? '', /open plan items: step 3/u)
  assert.match(d.sections.get('T1') ?? '', /^Bash npm test -> ok: 42 passed/u)
  assert.match(d.text, /\[R\] Готово: 3 из 7/u)
})

ok('dossier: a prompt that is only his paste keeps the paste under his section as material, quotable there', () => {
  const raw = '\n\n<pasted_content id="5cf7">\nмои ответы со страницы\n2. Встреча — Верно (Так и оставить.)\n</pasted_content>'
  assert.equal(ownWords(raw), '')
  const paste = pastes(raw)
  assert.match(paste, /^мои ответы со страницы\n2\. Встреча — Верно/u)
  const d = dossier(input({ task: { ...freshTask(), owner: [{ at: 2, text: ownWords(raw), origin: 'composer', pasted: paste }] } }))
  assert.match(d.sections.get('O1') ?? '', /^\n--- he pasted \(material he gave, not his words\) ---\nмои ответы/u)
  assert.ok(quoteHolds({ src: 'O1', quote: '2. Встреча — Верно (Так и оставить.)' }, d.sections))
  assert.equal(pastes('исправь <system-reminder>x</system-reminder>'), '')
})

ok('dossier: calls of the session\'s earlier tasks show as [E], reads left out, capped; TURN finds them', () => {
  const closed = { ...freshTask(), calls: [{ tool: 'Read', target: '/a.ts', ok: true, out: 'x' }, { tool: 'Bash', target: 'npm run typecheck', ok: true, out: 'exit 0' }] }
  const earlier = carryEarlier(closed)
  assert.deepEqual(earlier.map((c) => c.tool), ['Bash'])
  const d = dossier(input({ task: { ...freshTask(), earlier } }))
  assert.equal(d.sections.get('E1'), 'Bash npm run typecheck -> ok: exit 0')
  const many = Array.from({ length: 400 }, (_, i) => ({ tool: 'Bash', target: `cmd ${i}`, ok: true, out: 'y'.repeat(300) }))
  const big = dossier(input({ task: { ...freshTask(), earlier: carryEarlier({ ...freshTask(), calls: many }) } }))
  const e = [...big.sections].filter(([k]) => /^E\d+$/u.test(k))
  assert.ok(e.reduce((sum, [, v]) => sum + v.length + 8, 0) <= 12000 && (e.at(-1)?.[1] ?? '').startsWith('Bash cmd 399'))
  assert.match(turnMatches([...freshTask().calls, ...earlier.map((c) => ({ ...c, tool: `(earlier task) ${c.tool}` }))], 'typecheck'), /^\(earlier task\) Bash npm run typecheck/u)
})

ok('dossier: over the [T] cap the oldest non-check calls go first, an old typecheck run stays', () => {
  const calls = [{ tool: 'Bash', target: 'npm run typecheck', ok: true, out: 'exit 0' }, ...Array.from({ length: 300 }, (_, i) => ({ tool: 'Edit', target: `/f${i}.ts`, ok: true, out: 'z'.repeat(200) }))]
  const d = dossier(input({ task: { ...freshTask(), calls } }))
  assert.equal(d.sections.get('T1'), 'Bash npm run typecheck -> ok: exit 0')
  assert.ok(!(d.sections.get('T2') ?? '').startsWith('Edit /f0.ts'))
})

ok('dossier: the call list keeps its cap by dropping reads first, the whole stays under 100 KB', () => {
  const calls = [...Array.from({ length: 400 }, (_, i) => ({ tool: 'Read', target: `/f${i}.ts`, ok: true, out: 'x'.repeat(200) })), { tool: 'Bash', target: 'git push', ok: true, out: 'pushed' }]
  const d = dossier(input({ task: { ...freshTask(), owner: [], other: [], calls }, final: 'y'.repeat(50000), diff: 'z'.repeat(40000) }))
  assert.ok(d.text.length <= 100000)
  assert.ok([...d.sections.keys()].some((k) => /^T\d+$/u.test(k) && (d.sections.get(k) ?? '').startsWith('Bash git push')))
  assert.ok(![...d.sections.values()].some((v) => v.startsWith('Read /f')))
})

ok('verdict: the JSON object bare or fenced; unknown kinds and levels never become demands', () => {
  const v = parseVerdict('thinking\n```json\n{"verdict":"SEND_BACK","why":"w","demands":[{"level":"MUST","kind":"fix","do":"a","evidence":[{"src":"R","quote":"q"}]},{"level":"MUST","kind":"delete","do":"rm it"},{"level":"NICE","kind":"fix","do":"b"}]}\n```')
  assert.equal(v?.verdict, 'SEND_BACK')
  assert.equal(v?.demands.length, 1)
  assert.equal(parseVerdict('no json here'), undefined)
  assert.equal(parseVerdict('{"verdict":"MAYBE"}'), undefined)
})

ok('consult: the JSON bare or fenced; a non-string fact and a missing field are handled; an empty ANSWER or an unknown verdict is none', () => {
  const c = parseConsult('thinking\n```json\n{"verdict":"ANSWER","position":"ask for all","facts":[{"src":"O1","quote":"q","shows":"s"},"loose text",{"src":"R","quote":5},{"src":"R","quote":"ok quote","shows":3}],"unknown":["x",1]}\n```')
  assert.equal(c?.position, 'ask for all')
  assert.equal(c?.answer, '')
  assert.deepEqual(c?.facts, [{ src: 'O1', quote: 'q', shows: 's' }, { src: 'R', quote: 'ok quote', shows: '' }])
  assert.deepEqual(c?.unknown, ['x'])
  assert.equal(parseConsult('{"verdict":"LOOKUP","lookups":["GREP x"]}')?.lookups[0], 'GREP x')
  assert.equal(parseConsult('{"verdict":"ANSWER"}'), undefined)
  assert.equal(parseConsult('{"verdict":"PASS","position":"p"}'), undefined)
  assert.equal(parseConsult('no json'), undefined)
})

ok('consult: items, demand and floor parsed; readings agree only on equal demands; the merge block marks each item quote', () => {
  const one = (d: number | null, q = 'вернуть деньги за все'): string => JSON.stringify({ verdict: 'ANSWER', position: 'p', items: [{ what: 'setup fee', amount: 199, src: 'O1', quote: q }, { what: 'bad', amount: 'x' }], demand: d, floor: 100 })
  const a = parseConsult(one(199)), b = parseConsult(one(199.001)), c = parseConsult(one(355, 'a quote that is not there'))
  assert.deepEqual(a?.items, [{ what: 'setup fee', amount: 199, src: 'O1', quote: 'вернуть деньги за все' }])
  assert.equal(a?.floor, 100)
  assert.equal(parseConsult('{"verdict":"ANSWER","position":"p","demand":"lots"}')?.demand, null)
  assert.ok(agree([a, b, a]) && !agree([a, c, a]) && !agree([a, undefined, a]) && agree([parseConsult('{"verdict":"ANSWER","position":"p"}'), parseConsult('{"verdict":"ANSWER","position":"q"}')]))
  const block = mergeBlock([a, undefined, c], new Map([['O1', 'мы хотим вернуть деньги за все, реально']]))
  assert.match(block, /^Reading 1: position: p\ndemand: 199, floor: 100\n- setup fee: 199 \[O1: "вернуть деньги за все"\] holds: yes/u)
  assert.match(block, /Reading 2: no answer/u)
  assert.match(block, /Reading 3:[\s\S]*holds: no$/u)
})

ok('written files: a Write is the last version, Edits add their new text, a secret path keeps none, the cap leaves out the oldest', () => {
  let f = recordWrite([], 'Write', { file_path: 'C:\\Users\\x\\Desktop\\letter.md', content: 'first version' }, 1)
  f = recordWrite(f, 'Write', { file_path: 'C:\\Users\\x\\Desktop\\letter.md', content: 'second version, a client email a@b.co' }, 2)
  f = recordWrite(f, 'Edit', { file_path: 'C:\\Users\\x\\Desktop\\letter.md', old_string: 'x', new_string: 'an edited line' }, 3)
  f = recordWrite(f, 'MultiEdit', { file_path: '/p/.env', edits: [{ new_string: 'KEY=1' }] }, 3)
  f = recordWrite(f, 'Bash', { command: 'ls' }, 3)
  assert.equal(f.length, 2)
  assert.equal(f[0]?.path, 'C:/Users/x/Desktop/letter.md')
  assert.equal(f[0]?.text, 'second version, a client email a@b.co\n…\nan edited line')
  assert.deepEqual([f[1]?.secret, f[1]?.text], [true, ''])
  const d = dossier(input({ task: { ...freshTask(), files: f } }))
  assert.match(d.sections.get('W1') ?? '', /^C:\/Users\/x\/Desktop\/letter\.md, written at turn 3, .* cut: no\nsecond version, a client email <email>/u)
  assert.match(d.sections.get('F') ?? '', /written files: 1 shown, left out as secret-bearing: \/p\/\.env/u)
  assert.ok(d.text.indexOf('[W1]') < d.text.indexOf('[R]'))
  // five 12 KB files: the 40 KB cap keeps the three newest, whole
  let big = recordWrite([], 'Write', { file_path: '/a/old1.md', content: 'o'.repeat(11000) }, 1)
  for (const [i, name] of ['old2', 'mid', 'new1', 'new2'].entries()) big = recordWrite(big, 'Write', { file_path: `/a/${name}.md`, content: `${name} ${'x '.repeat(5500)}` }, i + 2)
  const c = dossier(input({ task: { ...freshTask(), files: big } }))
  assert.deepEqual([...c.sections.keys()].filter((k) => k.startsWith('W')), ['W1', 'W2', 'W3'])
  assert.match(c.sections.get('W1') ?? '', /^\/a\/new2\.md/u)
  assert.match(c.sections.get('F') ?? '', /written files: 3 shown, 2 older left out/u)
  assert.equal(c.wCut, 2)
  const huge = dossier(input({ task: { ...freshTask(), files: recordWrite([], 'Write', { file_path: '/a/h.md', content: 'h'.repeat(30000) }, 1) } }))
  assert.match(huge.sections.get('W1') ?? '', /30000 chars, cut: yes/u)
  assert.ok((huge.sections.get('W1') ?? '').length < 12200)
})

ok('quotes: word for word in the cited section, 12-300 characters, whitespace aside', () => {
  const sections = new Map([['R', 'Готово: 3 из 7   исправил,\nостальные записал.']])
  assert.ok(quoteHolds({ src: 'R', quote: '3 из 7 исправил, остальные' }, sections))
  assert.ok(!quoteHolds({ src: 'R', quote: 'всё исправил и проверил' }, sections))
  assert.ok(!quoteHolds({ src: 'T9', quote: '3 из 7 исправил, остальные' }, sections))
  assert.ok(!quoteHolds({ src: 'R', quote: 'Готово' }, sections))
})

ok('verify: a demand with a false quote or aimed at a ruling goes; a send-back left with no MUST is a pass', () => {
  const sections = new Map([['R', 'Готово: 3 из 7 исправил, остальные записал.']])
  const v = parseVerdict(JSON.stringify({ verdict: 'SEND_BACK', why: 'w', demands: [
    { level: 'MUST', kind: 'finish', do: 'fix them', evidence: [{ src: 'R', quote: 'invented words never said' }] },
    { level: 'MUST', kind: 'fix', do: 'x', evidence: [{ src: 'R', quote: '3 из 7 исправил, остальные' }], against: 'L2' },
    { level: 'SHOULD', kind: 'rewrite', do: 'y', evidence: [{ src: 'R', quote: '3 из 7 исправил, остальные' }] },
  ] }))
  assert.ok(v !== undefined)
  const r = verify(v, sections)
  assert.equal(r.dropped, 1)
  assert.equal(r.against, 1)
  assert.equal(r.verdict.verdict, 'PASS')
  assert.equal(r.verdict.demands.length, 1)
})

ok('look-ups: the closed list only; paths stay inside, secrets refused, no composed command', () => {
  assert.deepEqual(parseLookup('READ src/a.ts 10-400'), { op: 'READ', path: 'src/a.ts', from: 10, to: 209 })
  assert.equal(parseLookup('READ ../../etc/passwd 1-5'), undefined)
  assert.equal(parseLookup('GIT push origin main'), undefined)
  assert.equal(parseLookup('RUN npm test'), undefined)
  assert.deepEqual(parseLookup('GIT show --stat 2d304e7c'), { op: 'GIT', args: ['show', '--stat', '--format=%h %s', '2d304e7c'] })
  assert.deepEqual(parseLookup('CI 2d304e7c'), { op: 'CI', sha: '2d304e7c' })
  assert.equal(parseLookup('CI ; rm -rf /'), undefined)
  assert.equal(parseLookup('FETCH https://www.cms.gov/x FIND "service type"')?.op, 'FETCH')
  assert.ok(!readable('.env.local'))
  assert.ok(!readable('certs/server.key'))
  assert.ok(readable('src/app.ts'))
})

ok('look-up paths: nothing leaves the repository, in any spelling; a normal path is read', () => {
  for (const p of ['../x/.env', '..\\x\\.env', 'C:/Users/x/.aws/credentials', 'C:\\Users\\x\\.aws\\credentials', '/etc/passwd', '~/.ssh/id_rsa', 'src/../../x', ':(top)x']) assert.equal(D.insideRepo(p), undefined, p)
  assert.equal(D.insideRepo('src\\a.ts'), 'src/a.ts')
  assert.equal(D.insideRepo('src/a.ts'), 'src/a.ts')
  assert.ok(!readable('..\\x\\.env') && !readable('sub\\.env.local'))
  // the same refusal for every look-up that takes a path or a glob
  for (const line of ['READ /etc/passwd 1-5', 'READ ~/.ssh/id_rsa 1-5', 'READ C:/Users/x/.aws/credentials 1-5', 'READ ..\\x\\.env 1-5', 'GREP foo /etc', 'GREP foo ..\\..\\x', 'GREP foo C:/Users/x', 'GLOB /etc/*', 'GLOB ..\\x\\*', 'GIT log -15 -- /etc/passwd', 'GIT diff 2d304e7c -- ../x.ts']) assert.equal(parseLookup(line), undefined, line)
  assert.deepEqual(parseLookup('READ src\\a.ts 1-5'), { op: 'READ', path: 'src/a.ts', from: 1, to: 5 })
  assert.deepEqual(parseLookup('GREP foo src/**'), { op: 'GREP', re: 'foo', glob: 'src/**' })
})

ok('checks this repo has: test scripts, tracked test files, CI workflows; none found when there are none', () => {
  const pkg = JSON.stringify({ scripts: { test: 'node --test test/', build: 'tsc', lint: 'oxlint', start: 'node x' } })
  const line = D.checksLine(pkg, ['test/greet.test.js', 'src/greet.js', 'README.md'], ['.github/workflows/ci.yml'])
  assert.equal(line, 'package.json scripts: test = node --test test/; lint = oxlint | 1 tracked test files (test/greet.test.js) | CI workflows: .github/workflows/ci.yml')
  assert.equal(D.checksLine('', ['src/a.ts'], []), 'none found')
  assert.equal(D.checksLine('{not json', [], []), 'none found')
  assert.ok(dossier(input({ facts: { ...input().facts, checks: line } })).sections.get('F')?.includes(`checks this repo has: ${line}`) === true)
})

ok('slots: the claim is an exclusive create; a stale one is taken over; a release frees only its own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaguya-slot-'))
  const run = (args: string[]): string => spawnSync(process.execPath, ['-e', SLOT_SCRIPT, ...args], { encoding: 'utf8' }).stdout.trim()
  assert.equal(run(['claim', dir, 'A', '30000']), '0')
  assert.equal(run(['claim', dir, 'B', '30000']), '1')
  assert.equal(run(['claim', dir, 'C', '30000']), '-1')
  assert.equal(run(['release', dir, 'C', '0']), '') // C holds nothing: A's and B's claims stay
  assert.equal(readFileSync(join(dir, 'lookup-0.lock'), 'utf8'), 'A')
  run(['release', dir, 'A', '0'])
  assert.equal(run(['claim', dir, 'C', '30000']), '0')
  // a claim older than the stale line belongs to a dead run
  utimesSync(join(dir, 'lookup-1.lock'), new Date(Date.now() - 60000), new Date(Date.now() - 60000))
  assert.equal(run(['claim', dir, 'D', '30000']), '1')
  rmSync(dir, { recursive: true, force: true })
})

ok('slots, round 3: a takeover that finds a fresh lock behind the stale check puts it back; a stale one goes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaguya-slot3-'))
  const run = (args: string[]): string => spawnSync(process.execPath, ['-e', SLOT_SCRIPT, ...args], { encoding: 'utf8' }).stdout.trim()
  // chat A has just made a fresh lock; chat B, whose age check ran on the old one a moment earlier, now takes over
  assert.equal(run(['claim', dir, 'A', '30000']), '0')
  assert.equal(run(['takeover', dir, 'B', '30000', '0', '-1']), 'kept')
  assert.equal(readFileSync(join(dir, 'lookup-0.lock'), 'utf8'), 'A')
  utimesSync(join(dir, 'lookup-0.lock'), new Date(Date.now() - 60000), new Date(Date.now() - 60000))
  assert.equal(run(['takeover', dir, 'B', '30000', '0', '-1']), 'removed')
  rmSync(dir, { recursive: true, force: true })
})

ok('entries: his words, the app\'s own turn starters, calls and output; sidechain dropped', () => {
  const u = (text: string, uuid: string): string => JSON.stringify({ type: 'user', uuid, message: { content: text } })
  const e = entries([
    u('исправь', '1'),
    JSON.stringify({ type: 'assistant', uuid: '2', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'a.ts' } }] } }),
    JSON.stringify({ type: 'user', uuid: '3', message: { content: [{ type: 'tool_result', content: 'ok' }] } }),
    u('<side-sessions-event>None working</side-sessions-event>', '4'),
    JSON.stringify({ type: 'assistant', uuid: '5', isSidechain: true, message: { content: [{ type: 'text', text: 'noise' }] } }),
  ])
  assert.deepEqual(e.map((x) => x.kind), ['owner', 'tool', 'result', 'start'])
})

ok('mask table: every review sample (rounds 1-4) is masked, every keep sample stays as it is', () => {
  // the token shapes are joined at run time: written whole, the push protection of the host reads them as live keys
  const j = (...p: string[]): string => p.join('')
  // [text, pieces that must not survive]
  const MASK: [string, string[]][] = [
    [`key ${j('sk-ant-api03-', 'abcdefghijklmnopqrstuvwxyz012345')}`, ['abcdefghijklmn']],
    ['password=hunter2hunter2', ['hunter2']],
    ['member_id: W123456789', ['W123456789']],
    ['patient: Ivanova', ['Ivanova']],
    ['mail a.b@example.com', ['a.b@example.com']],
    ['ssn 123-45-6789', ['123-45-6789']],
    ['phone +1 (555) 123-4567', ['123-4567']],
    ['or 555-123-4567', ['555-123']],
    ['NPI 1234567893', ['1234567893']],
    [`stripe ${j('sk', '_live_', '51HabcDEFghiJKLmnoPQRstuVWX')} end`, ['51Habc', 'PQRstuVWX']],
    [`npm ${j('npm', '_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')} end`, ['AbCdEfGhIjKl', '0123456789']],
    [`client_secret=${j('GOCSPX', '-', 'abcDEF123456ghiJKL')}`, ['GOCSPX', 'abcDEF123456']],
    ['звоните 8 (916) 123-45-67', ['916', '123-45-67']],
    ['тел 067 123 45 67', ['067 123 45 67']],
    ['СНИЛС 123-456-789 01', ['123-456-789']],
    ['пациент: Иванова Мария Петровна, полис 7700 1234 5678 9012, ДР 12.03.1985', ['Иванова', 'Мария', '7700 1234', '12.03.1985']],
    ['Patient Name: John Smith', ['John', 'Smith']],
    ['patient: Ivan Petrov', ['Ivan', 'Petrov']],
    ['MBI 1EG4-TE5-MK73', ['1EG4', 'TE5', 'MK73']],
    ['пароль: qwerty12345', ['qwerty12345']],
    ['звонить 8-916-123-45-67', ['916-123']],
    ['Пациентка Иванова Мария пришла', ['Иванова', 'Мария']],
    ['у больного Петрова Ивана', ['Петрова', 'Ивана']],
    ['the patient John Smith called', ['John', 'Smith']],
    ['ДР 12.03.1985', ['12.03.1985']],
    ['больной Петров', ['Петров']],
    ['Пациентка Иванова пришла', ['Иванова']],
    ['patient Smith was seen', ['Smith']],
    ['call 7 495 123 45 67', ['495 123']],
    ['тел 8 916 123-45-67', ['916 123']],
    ['тел 8 916 123 45 67', ['916 123']],
  ]
  // texts that must come out exactly as they went in
  const KEEP = [
    'Patient List updated',
    'Patient Name column added',
    'version 8 100 200 30 40',
    'build 7 495 123 45 67',
    'commit 2d304e7c1f2a3b4c5d6e7f8091a2b3c4d5e6f708',
    'session 6c1eeeb6-5df5-427a-8098-f2ecf94ac991',
    'релиз 07.12.2026',
    '783 tests pass, 0 fail, step 3 of 7',
    'tools/hooks/kaguya-dossier.mts and README.md',
    'MAKARASTY_KAGUYA_RUNNER and CLAUDE_CODE_DISABLE_BACKGROUND_TASKS',
    'on 2026-12-07 at 2026-12-07T17:28:00Z',
    'commit 2d304e7c, 86a9725',
    'TypeScript',
  ]
  const bad: string[] = []
  for (const [s, gone] of MASK) { const m = mask(s); for (const g of gone) if (m.includes(g)) bad.push(`leaks "${g}": ${m}`) }
  for (const k of KEEP) { const m = mask(k); if (m !== k) bad.push(`changed: ${k} -> ${m}`) }
  assert.deepEqual(bad, [], `${MASK.length} mask / ${KEEP.length} keep samples`)
  console.log(`  table: ${MASK.length} mask, ${KEEP.length} keep`)
})

ok('maskedJson: strings masked, long numbers kept, the JSON stays valid', () => {
  const text = maskedJson({ cost: 0.0412345678, ts: 1800000000000, why: 'token=abcdefgh12345 sent', n: [{ q: 'mail a@b.co' }] })
  assert.doesNotThrow(() => { JSON.parse(text) })
  assert.ok(text.includes('"cost":0.0412345678') && text.includes('"ts":1800000000000'), text)
  assert.ok(text.includes('<masked>') && text.includes('"q":"mail <email>"'), text)
})

console.log(`${n} passed, 0 failed`)
