import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { freshTurn, gate, noteCall, parseDoubt, parseLabel } from './kaguya-trigger.mts'
import { promptInput, turnInput } from './test-events.ts'

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const REPORT = 'Готово: исправил 3 из 7 находок, остальные записал в findings. Запушено.'
const SEND_BACK = (quote: string) => JSON.stringify({
  verdict: 'SEND_BACK', why: 'four findings parked',
  demands: [
    { level: 'MUST', kind: 'finish', do: 'fix the four parked findings', evidence: [{ src: 'R', quote }], harm: 'bugs stay', proof: 'tests' },
    { level: 'MUST', kind: 'run-check', do: 'run the suite', evidence: [{ src: 'R', quote: 'a sentence that is nowhere in the report' }], harm: 'x', proof: 'y' },
  ],
})

// The engine beneath the plugin: a repository at /work, the small model's label, the judge's answers in order, every
// file write kept, every other guard switched off.
function world(on: On, o: { label?: string; doubt?: string; verdicts?: string[]; fail?: boolean; budget?: number; env?: Record<string, string> } = {}) {
  for (const ev of ['Stop', 'UserPromptSubmit'] as const) on(`classic.${ev}`, () => ({}))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', MAKARASTY_VERIFY_GUARD: 'off', MAKARASTY_ROUTES: 'off', MAKARASTY_ASK_GUARD: 'off', MAKARASTY_PUSH_WAVE: 'off', ...o.env })
  mock.clock(on, { now: 1_800_000_000_000 })
  on('session.id', () => ({ value: 'sess0001' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.messages', () => ({ value: [] }))
  on('tool.call', () => ({ result: 'ok' }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('fs.exists', () => ({ value: false }))
  on('fs.list', () => ({ value: [] }))
  const writes: { path: string; text: string }[] = []
  on('fs.write', (_$, e) => { writes.push({ path: e.path.replaceAll('\\', '/'), text: e.text }); return { value: undefined } })
  const reads: string[] = []
  on('fs.read', (_$, e) => {
    const p = e.path.replaceAll('\\', '/')
    reads.push(p)
    if (p.endsWith('hooks/kaguya/prompt.md')) return { value: 'KAGUYA PROMPT' }
    if (p.endsWith('/src/a.ts')) return { value: 'line one\nline two\nline three' }
    if (p.includes('/kaguya/budget/') && o.budget !== undefined) return { value: JSON.stringify({ total: o.budget, sessions: {} }) }
    return { deny: 'ENOENT' }
  })
  on('process.run', (_$, e) => {
    const out = e.argv.includes('--git-common-dir') ? '/work/.git\n' : ''
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const calls: { model: string; prompt: string }[] = []
  const queue = [...(o.verdicts ?? [])]
  on('model.complete', (_$, e) => {
    calls.push({ model: e.model, prompt: e.prompt })
    if (o.fail === true) return { deny: 'offline' }
    if (e.model !== 'opus') return { value: { isAnswered: true as const, text: /Facts:/u.test(e.prompt) ? (o.label ?? 'HANDOVER') : (o.doubt ?? 'OTHER'), usage } }
    return { value: { isAnswered: true as const, text: queue.shift() ?? '{"verdict":"PASS","why":"fine"}', usage } }
  })
  const logs = (kind: string) => writes.filter((w) => w.path.includes(`/makarasty/kaguya/work/${kind}/`)).map((w) => JSON.parse(w.text) as Record<string, unknown>)
  return { writes, reads, calls, logs }
}
const settle = () => new Promise((r) => setTimeout(r, 80))
// His prompt, one edit, the end-of-turn box, and the turn's answer.
async function turn($: Engine, answer = REPORT, opts: { typed?: boolean; agentId?: string } = {}) {
  if (opts.typed !== false) await $.prompt.submit(promptInput({ text: 'исправь находки и запушь', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'исправь находки и запушь', turnId: 't1' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.' })
  const out = await $.turn.complete({ ...turnInput(answer), ...(opts.agentId === undefined ? {} : { agentId: opts.agentId }) })
  await settle()
  return out
}

test('stage A needs no words: the never list, then the signal class', () => {
  const q = freshTurn(); noteCall(q, 'Edit', { file_path: '/work/a.ts' }); noteCall(q, 'AskUserQuestion', {})
  expect(gate(q)).toEqual({ eligible: false, cls: '', why: 'a question to the person' })
  const bg = freshTurn(); noteCall(bg, 'Edit', { file_path: '/work/a.ts' }); noteCall(bg, 'Agent', { subagent_type: 'general-purpose', run_in_background: true })
  expect(gate(bg).why).toBe('work still running')
  const wake = freshTurn(); wake.machine = true; noteCall(wake, 'Read', { file_path: '/work/a.ts' })
  expect(gate(wake).why).toBe('a wake relay')
  const talk = freshTurn(); noteCall(talk, 'Edit', { file_path: 'C:/Users/x/AppData/Local/Temp/claude/s/scratchpad/n.md' }); noteCall(talk, 'mcp__ccd_turn__wrap_up', { recap: 'plan' })
  expect(gate(talk).eligible).toBe(false)
  const push = freshTurn(); noteCall(push, 'Bash', { command: 'git -C /work push origin feature' }); noteCall(push, 'AskUserQuestion', {})
  expect(gate(push)).toEqual({ eligible: true, cls: 'A', why: '' }) // pushed, then asked: still a hand-over to judge
  const code = freshTurn(); noteCall(code, 'Bash', { command: 'git commit -m x -- a.ts' })
  expect(gate(code).cls).toBe('B')
  const desk = freshTurn(); noteCall(desk, 'Write', { file_path: 'C:/Users/x/Desktop/report.html' })
  expect(gate(desk).cls).toBe('A')
})

test('the small model\'s word: a label, any case; anything else is none', () => {
  expect(parseLabel('HANDOVER')).toBe('HANDOVER')
  expect(parseLabel(' outward\n')).toBe('OUTWARD')
  expect(parseLabel('maybe')).toBe(undefined)
  expect(parseDoubt('DOUBT')).toBe('DOUBT')
  expect(parseDoubt('ok')).toBe(undefined)
})

test('a hand-over in his chat: label, one in-process judge call, quotes checked, verdict logged; the turn is not held', async ($, on) => {
  const w = world(on, { verdicts: [SEND_BACK('остальные записал в findings')] })
  const out = await turn($)
  expect(out).toEqual({ text: REPORT })
  expect(w.calls.map((c) => c.model)).toEqual(['sonnet', 'opus'])
  expect(w.calls[1]?.prompt).toContain(`[R] ${REPORT}`)
  expect(w.calls[1]?.prompt).toContain('[T1] Edit /work/src/a.ts')
  const [t] = w.logs('triggers'), [v] = w.logs('verdicts')
  expect([t?.['label'], t?.['judged'], t?.['cls']]).toEqual(['HANDOVER', true, 'B'])
  expect(v?.['verdict']).toBe('SEND_BACK')
  // the demand whose quote is not in the report is dropped and counted; the true one stays
  expect(v?.['droppedQuotes']).toBe(1)
  expect((v?.['demands'] as unknown[]).length).toBe(1)
  expect(w.reads.some((p) => p.endsWith('hooks/kaguya/prompt.md'))).toBe(true)
})

test('a turn the label calls talk or a question: no judge call, one trigger line', async ($, on) => {
  const w = world(on, { label: 'QUESTION' })
  await turn($)
  expect(w.calls.map((c) => c.model)).toEqual(['sonnet'])
  expect(w.logs('triggers')[0]?.['judged']).toBe(false)
  expect(w.logs('verdicts')).toHaveLength(0)
})

test('fail open: an offline model holds nothing and throws nothing', async ($, on) => {
  const w = world(on, { fail: true })
  const out = await turn($)
  expect(out).toEqual({ text: REPORT })
  expect(w.logs('triggers')[0]?.['label']).toBe('clf_fail') // class B with no label: a counted skip
  expect(w.logs('verdicts')).toHaveLength(0)
})

test('never judged: not his chat, a subagent\'s turn, MAKARASTY_KAGUYA=off', async ($, on) => {
  const w = world(on)
  await turn($, REPORT, { typed: false })
  await turn($, REPORT, { typed: false, agentId: 'a1' })
  expect(w.calls).toHaveLength(0)
})

test('MAKARASTY_KAGUYA=off', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' } })
  await turn($)
  expect(w.calls).toHaveLength(0)
})

test('the same report again is judged once', async ($, on) => {
  const w = world(on)
  await turn($)
  await turn($)
  expect(w.calls.filter((c) => c.model === 'opus')).toHaveLength(1)
})

test('the worker\'s earlier reports ride in the dossier as [S], so an item reported before is not demanded again', async ($, on) => {
  const w = world(on)
  await turn($, 'Готово: план замера через 14 дней записан, scan.mts в .cache.')
  await turn($, 'Готово: дыра в push-wave закрыта, 783 теста проходят.')
  const second = w.calls.filter((c) => c.model === 'opus')[1]?.prompt ?? ''
  expect(second).toContain('[S1] Готово: план замера через 14 дней записан')
  expect(second).toContain('[R] Готово: дыра в push-wave закрыта')
})

test('a look-up round: the hook reads the file the judge asked for and asks again with it', async ($, on) => {
  const w = world(on, { verdicts: [JSON.stringify({ verdict: 'LOOKUP', lookups: ['READ src/a.ts 1-2', 'RUN rm -rf /'] }), '{"verdict":"PASS","why":"the file shows it"}'] })
  await turn($)
  expect(w.calls.filter((c) => c.model === 'opus')).toHaveLength(2)
  expect(w.calls[2]?.prompt).toContain('1: line one')
  expect(w.calls[2]?.prompt).toContain('refused: not a look-up this program runs')
  expect(w.logs('verdicts')[0]?.['verdict']).toBe('PASS')
})

test('his doubt after a turn re-reads that turn, in any language', async ($, on) => {
  const w = world(on, { doubt: 'DOUBT' })
  await turn($)
  await $.prompt.submit(promptInput({ text: 'ти впевнений?', origin: { kind: 'composer' } }))
  await settle()
  const v = w.logs('verdicts')
  expect(v.map((x) => x['trigger'])).toEqual(['stop', 'doubt'])
  expect(w.calls.filter((c) => c.model === 'sonnet').at(-1)?.prompt).toBe('ти впевнений?')
})

test('the daily budget: past the hard line a judgement is a logged skip', async ($, on) => {
  const w = world(on, { budget: 250 })
  await turn($)
  expect(w.calls.filter((c) => c.model === 'opus')).toHaveLength(0)
  expect(w.logs('verdicts')[0]?.['verdict']).toBe('SKIPPED')
})
