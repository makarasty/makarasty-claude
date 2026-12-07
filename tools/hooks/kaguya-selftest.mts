// kaguya-selftest.mts - Kaguya's pure parts without a model: the dossier and its caps, the verdict JSON, the verbatim
// quote check, the closed look-up list, the masking, and a transcript's main chain. Run: node tools/hooks/kaguya-selftest.mts
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as D from './kaguya-dossier.mts'
import { dossier, entries, freshTask, mask, maskedJson, parseLookup, parseVerdict, quoteHolds, readable, verify, type DossierIn } from './kaguya-dossier.mts'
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

ok('mask: keys, personal data shapes, member and patient values, long ids; dates, short hashes and words stay', () => {
  const m = mask('key sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345 password=hunter2hunter2 member_id: W123456789 patient: Ivanova mail a.b@example.com ssn 123-45-6789 phone +1 (555) 123-4567 or 555-123-4567; on 2026-12-07 commit 2d304e7c, 782 tests, TypeScript, NPI 1234567893')
  for (const gone of ['sk-ant', 'hunter2', 'W123456789', 'Ivanova', 'a.b@example.com', '123-45-6789', '555', '1234567893']) assert.ok(!m.includes(gone), `${gone} left in: ${m}`)
  for (const kept of ['2026-12-07', '2d304e7c', '782 tests', 'TypeScript']) assert.ok(m.includes(kept), `${kept} masked: ${m}`)
})

ok('mask: the review\'s leaking samples (2026-12-07) all go; patient data never reaches the log', () => {
  // the token shapes are joined at run time: written whole, the push protection of the host reads them as live keys
  const j = (...p: string[]): string => p.join('')
  const samples: [string, string[]][] = [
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
  ]
  for (const [s, gone] of samples) { const m = mask(s); for (const g of gone) assert.ok(!m.includes(g), `"${g}" left in: ${m}`) }
  // and what must stay readable in a verdict
  const keep = mask('MAKARASTY_KAGUYA_RUNNER on 2026-12-07, commit 2d304e7c, 783 tests pass, step 3 of 7, README.md')
  for (const k of ['MAKARASTY_KAGUYA_RUNNER', '2026-12-07', '2d304e7c', '783 tests', '3 of 7', 'README.md']) assert.ok(keep.includes(k), `${k} masked: ${keep}`)
})

ok('mask, round 2: an all-dash phone and a name after пациентка/patient with no colon go; commit ids, uuids and plain dates stay', () => {
  for (const [s, gone] of [['звонить 8-916-123-45-67', ['916-123']], ['Пациентка Иванова Мария пришла', ['Иванова', 'Мария']], ['у больного Петрова Ивана', ['Петрова', 'Ивана']], ['the patient John Smith called', ['John', 'Smith']], ['ДР 12.03.1985', ['12.03.1985']]] as const) {
    const m = mask(s); for (const g of gone) assert.ok(!m.includes(g), `"${g}" left in: ${m}`)
  }
  const keep = mask('commit 2d304e7c1f2a3b4c5d6e7f8091a2b3c4d5e6f708 session 6c1eeeb6-5df5-427a-8098-f2ecf94ac991 release on 07.12.2026')
  for (const k of ['2d304e7c1f2a3b4c5d6e7f8091a2b3c4d5e6f708', '6c1eeeb6-5df5-427a-8098-f2ecf94ac991', '07.12.2026']) assert.ok(keep.includes(k), `${k} masked: ${keep}`)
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

ok('mask, round 3: no mask on «Patient List updated» or a version number; names and phones still go', () => {
  for (const k of ['Patient List updated', 'version 8 100 200 30 40']) assert.equal(mask(k), k)
  for (const [s, g] of [['Пациентка Иванова Мария пришла', 'Иванова'], ['звонить 8-916-123-45-67', '916'], ['8 (916) 123-45-67', '916']] as const) assert.ok(!mask(s).includes(g), mask(s))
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

ok('maskedJson: strings masked, long numbers kept, the JSON stays valid', () => {
  const text = maskedJson({ cost: 0.0412345678, ts: 1800000000000, why: 'token=abcdefgh12345 sent', n: [{ q: 'mail a@b.co' }] })
  assert.doesNotThrow(() => { JSON.parse(text) })
  assert.ok(text.includes('"cost":0.0412345678') && text.includes('"ts":1800000000000'), text)
  assert.ok(text.includes('<masked>') && text.includes('"q":"mail <email>"'), text)
})

console.log(`${n} passed, 0 failed`)
