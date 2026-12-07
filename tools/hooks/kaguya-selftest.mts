// kaguya-selftest.mts - the Kaguya runner without a model: transcript parsing, the judged span, the material, the
// verdict parser, and one whole run against a fake CLI that writes the ledger. Run: node tools/hooks/kaguya-selftest.mts
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'kaguya-'))
process.env['CLAUDE_CONFIG_DIR'] = join(tmp, 'cfg')
const { KAGUYA, entries, judge, mask, material, parseVerdict, span } = await import('./kaguya.mts')
const runner = join(import.meta.dirname, 'kaguya.mts')
// The hook's own doubt words are tested in kaguya.test.ts; here any cut pattern will do.
const DOUBT = /вс[её]\s+ок/iu
let n = 0
const ok = (name: string, f: () => void): void => { f(); n++; console.log(`ok ${name}`) }

const user = (text: string, uuid: string, extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'user', uuid, timestamp: `2026-12-07T10:00:0${uuid}Z`, message: { content: text }, ...extra })
const said = (text: string, uuid: string) => JSON.stringify({ type: 'assistant', uuid, timestamp: '2026-12-07T10:01:00Z', message: { content: [{ type: 'text', text }] } })
const call = (name: string, input: unknown, uuid: string) => JSON.stringify({ type: 'assistant', uuid, message: { content: [{ type: 'tool_use', name, input }] } })
const out = (text: string, uuid: string) => JSON.stringify({ type: 'user', uuid, message: { content: [{ type: 'tool_result', content: text }] } })
const lines = [
  user('исправь находки и запушь', '1'),
  call('Edit', { file_path: 'a.ts' }, '2'), out('ok', '3'),
  said('Исправил 3 из 7, остальные записал в findings. Запушено.', '4'),
  user('<task-notification>agent done</task-notification>', '5'),
  said('Агент закончил.', '6'),
  JSON.stringify({ type: 'assistant', uuid: '7', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent noise' }] } }),
  user('все ок?', '8'),
  said('Да.', '9'),
]

ok('entries: his words, machine starts, calls and output; sidechain dropped', () => {
  const e = entries(lines)
  assert.deepEqual(e.map((x) => x.kind), ['owner', 'tool', 'result', 'text', 'start', 'text', 'owner', 'text'])
  assert.ok(!e.some((x) => x.text.includes('subagent noise')))
  // the app's own turn starters are never his words
  assert.equal(entries([user('<side-sessions-event>None of the sessions is working</side-sessions-event>', '1')])[0]?.kind, 'start')
})

ok('span: from his last message; a doubt cuts before itself, so the turn before it is judged', () => {
  const e = entries(lines)
  assert.deepEqual(span(e), { start: 6, end: 8 })
  assert.deepEqual(span(e, DOUBT), { start: 0, end: 6 })
  // the slash command with no words is found by its command name
  const cmd = entries([...lines.slice(0, 4), user('<command-name>/makarasty-tools:kaguya</command-name>', '8')])
  assert.deepEqual(span(cmd, KAGUYA), { start: 0, end: 4 })
})

ok('material: his words, the turn with its tool output, the report', () => {
  const e = entries(lines)
  const m = material(e, span(e, DOUBT), '# head')
  assert.match(m, /исправь находки и запушь/u)
  assert.match(m, /\[CALL\] Edit/u)
  assert.match(m, /## The report it ends with\n\n[\s\S]*Агент закончил/u)
  assert.doesNotMatch(m, /все ок\?/u)
})

ok('parseVerdict: the block from VERDICT on; no verdict is an ERROR', () => {
  assert.equal(parseVerdict('thinking...\nVERDICT: SEND_BACK\nWHY: x').verdict, 'SEND_BACK')
  assert.equal(parseVerdict('**VERDICT:** PASS\nWHY: y').verdict, 'PASS')
  assert.equal(parseVerdict('VERDICT: SEND_BACK\nWHY: x').body.startsWith('VERDICT'), true)
  assert.equal(parseVerdict('rate limited').verdict, 'ERROR')
})

ok('judge: one run against a fake CLI writes the verdict and the ledger, once per turn', () => {
  const tp = join(tmp, 's.jsonl')
  writeFileSync(tp, lines.join('\n'))
  const fake = join(tmp, 'fake-claude.mts')
  // The fake checks it was given the flags that keep the child read-only and plugin-free, then answers.
  writeFileSync(fake, "const a = process.argv.join(' '); const ok = a.includes('--safe-mode') && a.includes('Bash(git:*)') && !/\\bEdit\\b/.test(a);\n" +
    "process.stdout.write(JSON.stringify({ result: ok ? 'VERDICT: SEND_BACK\\nWHY: 4 of 7 parked\\nDEMANDS:\\n1. fix them | EVIDENCE: \"записал в findings\" | CHECK: tests' : 'VERDICT: ERROR flags', num_turns: 3, total_cost_usd: 0.5 }))\n")
  process.env['KAGUYA_CLAUDE'] = fake
  const cwd = join(tmp, 'proj')
  mkdirSync(cwd)
  const job = { session_id: 'abcdef12-0000', transcript_path: tp, cwd, trigger: 'doubt', cutoff: DOUBT.source }
  const r = judge(job)
  assert.match(r, /SEND_BACK/u)
  const ledger = readFileSync(join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'makarasty', 'kaguya', 'proj', 'ledger.md'), 'utf8')
  assert.match(ledger, /## \d{4}-\d\d-\d\d \d\d:\d\d · SEND_BACK · session abcdef12 · doubt/u)
  assert.match(ledger, /EVIDENCE: "записал в findings"/u)
  assert.match(judge(job), /judged already/u)
  assert.equal(readdirSync(join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'makarasty', 'kaguya', 'slots')).length, 0)
})

ok('span: the hook\'s doubt cut is his exact words, in any language', () => {
  const e = entries([...lines.slice(0, 4), user('ти впевнений?', '8'), said('Так.', '9')])
  assert.deepEqual(span(e, 'ти впевнений?'), { start: 0, end: 4 })
})

ok('mask: keys and personal-data shapes go; dates, hashes and plain numbers stay', () => {
  const m = mask('key sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345 token=hunter2hunter2 mail a.b@example.com ssn 123-45-6789 mbi 1EG4-TE5-MK73 phone +1 (555) 123-4567 or 555-123-4567; on 2026-12-07 commit 2d304e7c, 782 tests')
  for (const gone of ['sk-ant', 'hunter2', 'a.b@example.com', '123-45-6789', '1EG4-TE5-MK73', '555']) assert.ok(!m.includes(gone), `${gone} left in: ${m}`)
  for (const kept of ['2026-12-07', '2d304e7c', '782 tests']) assert.ok(m.includes(kept), `${kept} masked: ${m}`)
})

const tp2 = join(tmp, 's2.jsonl')
writeFileSync(tp2, lines.join('\n'))
const proj2 = join(tmp, 'proj2')
mkdirSync(proj2)
const ledger2 = (): string => readFileSync(join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'makarasty', 'kaguya', 'proj2', 'ledger.md'), 'utf8')
const fakeCli = (name: string, body: string): string => { const f = join(tmp, name); writeFileSync(f, body); return f }

ok('a failed model call (offline, signed out) is an ERROR line, never a crash; secrets in its output are masked', () => {
  process.env['KAGUYA_CLAUDE'] = fakeCli('down.mts', "process.stderr.write('API Error: connection refused, key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123'); process.exit(1)\n")
  const r = judge({ session_id: 'feed0001-0000', transcript_path: tp2, cwd: proj2, trigger: 'stop', cutoff: DOUBT.source })
  assert.match(r, /connection refused/u)
  assert.match(ledger2(), /· ERROR · session feed0001/u)
  assert.doesNotMatch(ledger2(), /sk-ant/u)
})

ok('the ledger says whether the turn was a real done, and the trigger signals', () => {
  process.env['KAGUYA_CLAUDE'] = fakeCli('pass.mts', "process.stdout.write(JSON.stringify({ result: 'VERDICT: PASS\\nTURN CLAIMS DONE: NO\\nWHY: a question\\nDEMANDS: none', num_turns: 2 }))\n")
  judge({ session_id: 'feed0002-0000', transcript_path: tp2, cwd: proj2, trigger: 'stop', signals: 'edited, wrapped' })
  assert.match(ledger2(), /· PASS · session feed0002 · stop · claims done: no/u)
  assert.match(ledger2(), /Signals: edited, wrapped/u)
})

ok('every slot busy past the wait: the turn is skipped with a ledger line, no model run', () => {
  const slots = join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'makarasty', 'kaguya', 'slots')
  mkdirSync(slots, { recursive: true })
  for (let i = 0; i < 3; i++) writeFileSync(join(slots, `slot-${i}`), 'held')
  const never = fakeCli('never.mts', `process.getBuiltinModule('fs').writeFileSync(${JSON.stringify(join(tmp, 'never.ran'))}, '1')\n`)
  const f = join(tmp, 'busy.json')
  writeFileSync(f, JSON.stringify({ session_id: 'feed0003-0000', transcript_path: tp2, cwd: proj2, trigger: 'stop' }))
  spawnSync(process.execPath, [runner, 'run', f], { env: { ...process.env, KAGUYA_WAIT_MS: '300', KAGUYA_CLAUDE: never }, encoding: 'utf8' })
  assert.match(ledger2(), /· ERROR · session feed0003[\s\S]*SKIPPED: 3 runs were busy/u)
  assert.ok(!existsSync(join(tmp, 'never.ran')))
  for (let i = 0; i < 3; i++) rmSync(join(slots, `slot-${i}`))
})

{
  const log = join(tmp, 'concurrency.log')
  // the fake CLI notes its start and end; overlap is counted from the log
  process.env['KAGUYA_CLAUDE'] = fakeCli('slow.mts', `const fs = process.getBuiltinModule('fs'); fs.appendFileSync(${JSON.stringify(log)}, 'S ' + Date.now() + '\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500); fs.appendFileSync(${JSON.stringify(log)}, 'E ' + Date.now() + '\\n'); process.stdout.write(JSON.stringify({ result: 'VERDICT: PASS\\nTURN CLAIMS DONE: YES\\nWHY: ok' }))\n`)
  const jobsDir = join(tmp, 'jobs5')
  mkdirSync(jobsDir)
  const kids = Array.from({ length: 5 }, (_, i) => {
    const t = join(tmp, `c${i}.jsonl`)
    writeFileSync(t, lines.join('\n'))
    const f = join(jobsDir, `${i}.json`)
    writeFileSync(f, JSON.stringify({ session_id: `c0ffee0${i}-0000`, transcript_path: t, cwd: proj2, trigger: 'stop' }))
    return spawn(process.execPath, [runner, 'run', f], { env: { ...process.env, KAGUYA_WAIT_MS: '60000' }, stdio: 'ignore' })
  })
  await Promise.race([Promise.all(kids.map((k) => new Promise((r) => { k.on('exit', r) }))), new Promise((r) => { setTimeout(r, 90e3).unref() })])
  ok('five turns at once: at most three model runs at a time, all five judged', () => {
    const events = readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' ')).map(([k, t]) => ({ k, t: Number(t) })).sort((a, b) => a.t - b.t)
    let live = 0, peak = 0
    for (const e of events) { live += e.k === 'S' ? 1 : -1; peak = Math.max(peak, live) }
    assert.equal(events.filter((e) => e.k === 'S').length, 5)
    assert.ok(peak <= 3 && peak >= 2, `peak ${peak}`)
    assert.equal((ledger2().match(/session c0ffee0/gu) ?? []).length, 5)
  })
}

rmSync(tmp, { recursive: true, force: true })
console.log(`${n} passed, 0 failed`)
