import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { kaguyaPrompt } from './kaguya.ts'
import { decide, fresh, noteCall, weighty, yes } from './kaguya-trigger.mts'
import { must } from './narrow.mts'
import { parsed, promptInput } from './test-events.ts'

const stop = { session_id: 's1', transcript_path: '/t.jsonl', cwd: '/work' }
const edit = { tool: 'Edit' as const, file_path: '/work/a.ts', old_string: 'a', new_string: 'b' }
const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

// The engine beneath the plugin, for the Stop path (the turn's weight lives in the module the engine loaded): the small
// model's reply (or a failure), every node start recorded (none is real), the other guards switched off.
function engine(on: On, reply: string | 'fail', vars: Record<string, string> = {}) {
  for (const ev of ['Stop', 'UserPromptSubmit'] as const) on(`classic.${ev}`, () => ({}))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', MAKARASTY_VERIFY_GUARD: 'off', MAKARASTY_ROUTES: 'off', MAKARASTY_ASK_GUARD: 'off', MAKARASTY_PUSH_WAVE: 'off', ...vars })
  on('tool.call', () => ({ result: 'ok' }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('session.messages', () => ({ value: [] }))
  const read: string[] = []
  on('model.complete', (_$, e) => {
    read.push(e.prompt)
    return reply === 'fail' ? { deny: 'offline' } : { value: { isAnswered: true as const, text: reply, usage } }
  })
  const runs: { argv: readonly string[]; stdin: string }[] = []
  on('process.run', (_$, e) => {
    runs.push({ argv: e.argv, stdin: e.init?.stdin ?? '' })
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const kaguya = () => runs.filter((r) => r.argv.some((a) => a.endsWith('hooks/kaguya.mts')))
  return { read, kaguya }
}
// His own chat: he typed a prompt in it; then one edit and the turn's end with its last message.
async function turn($: Engine, last: string, typed = true) {
  if (typed) await $.prompt.submit(promptInput({ text: 'fix the findings and push', origin: { kind: 'composer' } }))
  await $.tool.call(edit)
  const out = await $.classic.Stop({ stop_hook_active: false, ...stop, last_assistant_message: last })
  await new Promise((r) => setTimeout(r, 50)) // the run is fired, not awaited
  return out
}

test('weight needs no words: work that matters asks the small model, no work skips; hand-over acts are signals only', () => {
  const w = fresh()
  noteCall(w, 'Edit', { file_path: 'C:/Users/x/AppData/Local/Temp/claude/s/scratchpad/a.ts' })
  noteCall(w, 'Bash', { command: 'git status; git log -3' })
  noteCall(w, 'Agent', { subagent_type: 'Explore' })
  noteCall(w, 'Read', { file_path: '/work/a.ts' })
  noteCall(w, 'mcp__ccd_turn__wrap_up', { recap: 'вопрос' })
  expect(weighty(w)).toBe(false)
  expect(decide(w)).toBe('skip')
  expect(w.wrapped).toBe(true)
  for (const [tool, input] of [['Write', { file_path: '/work/a.ts' }], ['Bash', { command: 'git commit -m x -- a.ts' }], ['Agent', { subagent_type: 'makarasty:fleet-coder' }], ['mcp__slack__send_message', {}], ['SendUserFile', {}]] as const) {
    const v = fresh()
    noteCall(v, tool, input)
    expect(decide(v)).toBe('ask')
  }
  const p = fresh()
  noteCall(p, 'Bash', { command: 'git push origin main' })
  expect([p.git, p.pushed]).toEqual([true, true])
})

test('the small model\'s word: YES or NO in any case and spacing; anything else is no answer', () => {
  expect(yes('YES')).toBe(true)
  expect(yes(' no.')).toBe(false)
  expect(yes('Yes')).toBe(true)
  expect(yes('maybe')).toBe(undefined)
})

test('his chat, an edit, a report the small model reads as done: the real Stop hook starts one detached run and still ends the turn', async ($, on) => {
  const w = engine(on, 'YES')
  const out = await turn($, 'Готово, перевірив: тести зелені.')
  expect(JSON.stringify(out)).not.toContain('block')
  expect(w.read).toEqual(['Готово, перевірив: тести зелені.'])
  expect(w.kaguya()).toHaveLength(1)
  expect(must(w.kaguya()[0]).argv.at(-1)).toBe('start')
  const job = parsed(must(w.kaguya()[0]).stdin)
  expect([job['trigger'], job['session_id'], job['cwd']]).toEqual(['stop', 's1', '/work'])
  expect(String(job['signals'])).toContain('edited')
  // the weight is per turn: the next turn end with no work is not judged, and the model is not asked
  await $.classic.Stop({ stop_hook_active: false, ...stop, last_assistant_message: 'Done.' })
  await new Promise((r) => setTimeout(r, 50))
  expect([w.kaguya().length, w.read.length]).toEqual([1, 1])
})

test('a progress note, in any language: the small model says no, nothing starts', async ($, on) => {
  const w = engine(on, 'NO')
  await turn($, 'Still running the suite, back in 5 min.')
  expect(w.read).toHaveLength(1)
  expect(w.kaguya()).toHaveLength(0)
})

test('fail open: an offline or failed small model starts nothing and the turn still ends', async ($, on) => {
  const w = engine(on, 'fail')
  const out = await turn($, 'Done.')
  expect(JSON.stringify(out)).not.toContain('block')
  expect(w.kaguya()).toHaveLength(0)
})

test('not his chat (no prompt typed in it), or MAKARASTY_KAGUYA=off: the model is never asked', async ($, on) => {
  const w = engine(on, 'YES')
  await turn($, 'Done.', false)
  expect([w.read.length, w.kaguya().length]).toEqual([0, 0])
})

test('MAKARASTY_KAGUYA=off', async ($, on) => {
  const w = engine(on, 'YES', { MAKARASTY_KAGUYA: 'off' })
  await turn($, 'Done.')
  expect([w.read.length, w.kaguya().length]).toEqual([0, 0])
})

// The prompt path holds no turn state, so a stand-in for the engine is enough.
function standIn(reply: string) {
  const runs: { stdin: string }[] = []
  const asked: string[] = []
  const d = {
    env: { get: async (_k: string) => undefined },
    plugin: { root: '/plug' },
    process: { run: async (_argv: [string, ...string[]], init: { stdin: string }) => { runs.push({ stdin: init.stdin }); return { exitCode: 0 } } },
    model: { complete: async (r: { prompt: string }) => { asked.push(r.prompt); return { isAnswered: true, text: reply } } },
  }
  return { d, runs, asked }
}

test('his doubt in any language starts a run on the turn before it, cut at his exact words; a long prompt is never asked about', async () => {
  const s = standIn('YES')
  expect(await kaguyaPrompt(s.d, { ...stop, prompt: 'ти впевнений?' }, true)).toBe(true)
  const job = parsed(must(s.runs[0]).stdin)
  expect(job['trigger']).toBe('doubt')
  expect(job['cutoffText']).toBe('ти впевнений?')
  const no = standIn('NO')
  expect(await kaguyaPrompt(no.d, { ...stop, prompt: 'check the staging logs' }, true)).toBe(false)
  expect(no.runs).toHaveLength(0)
  const long = standIn('YES')
  expect(await kaguyaPrompt(long.d, { ...stop, prompt: `${'context '.repeat(40)} are you sure?` }, true)).toBe(false)
  expect(long.asked).toHaveLength(0)
  const machine = standIn('YES')
  expect(await kaguyaPrompt(machine.d, { ...stop, prompt: '<task-notification>are you sure</task-notification>' }, true)).toBe(false)
  expect(machine.asked).toHaveLength(0)
})
