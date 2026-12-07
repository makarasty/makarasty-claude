// kaguya-selftest.mts - the Kaguya runner without a model: transcript parsing, the judged span, the material, the
// verdict parser, and one whole run against a fake CLI that writes the ledger. Run: node tools/hooks/kaguya-selftest.mts
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'kaguya-'))
process.env['CLAUDE_CONFIG_DIR'] = join(tmp, 'cfg')
const { KAGUYA, entries, judge, material, parseVerdict, span } = await import('./kaguya.mts')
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

rmSync(tmp, { recursive: true, force: true })
console.log(`${n} passed, 0 failed`)
