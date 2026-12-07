import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { CLAIM, doubts, kaguyaPrompt, kaguyaStop, noteCall, shouldJudge, weighty } from './kaguya.ts'
import { must } from './narrow.mts'
import { parsed, promptInput } from './test-events.ts'

// The engine answers the tool calls (they feed the turn's weight); the stand-in $ the Stop and prompt entry points get
// holds the turn's messages and records every node start (none is real).
function world(on: On, said: string, vars: Record<string, string> = {}) {
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off' })
  on('tool.call', () => ({ result: 'ok' }))
  const runs: { argv: readonly string[]; stdin: string }[] = []
  const d = {
    env: { get: async (k: string) => vars[k] },
    plugin: { root: '/plug' },
    process: { run: async (argv: [string, ...string[]], init: { stdin: string }) => { runs.push({ argv, stdin: init.stdin }); return { exitCode: 0 } } },
    session: { messages: async () => [{ role: 'user', text: 'исправь находки и запушь' }, { role: 'assistant', text: said }] },
  }
  return { d, runs }
}
const stop = { session_id: 's1', transcript_path: '/t.jsonl', cwd: '/work' }
const edit = { tool: 'Edit' as const, file_path: '/work/a.ts', old_string: 'a', new_string: 'b' }

test('weight: a real edit, a commit or push, a working subagent, text sent out; scratch edits and reads are none', () => {
  const w = { edited: false, git: false, agents: false, sent: false }
  noteCall(w, 'Edit', { file_path: 'C:/Users/x/AppData/Local/Temp/claude/s/scratchpad/a.ts' })
  noteCall(w, 'Bash', { command: 'git status; git log -3' })
  noteCall(w, 'Agent', { subagent_type: 'Explore' })
  noteCall(w, 'Read', { file_path: '/work/a.ts' })
  expect(weighty(w)).toBe(false)
  for (const [tool, input] of [['Write', { file_path: '/work/a.ts' }], ['Bash', { command: 'git commit -m x -- a.ts' }], ['Agent', { subagent_type: 'makarasty:fleet-coder' }], ['mcp__slack__send_message', {}]] as const) {
    const v = { edited: false, git: false, agents: false, sent: false }
    noteCall(v, tool, input)
    expect(weighty(v)).toBe(true)
  }
})

test('claim: done, pushed, ready to send; not "не готово" or a plain answer', () => {
  for (const s of ['Готово, тесты зелёные.', 'Запушено в ветку.', 'Можно отправлять.', 'Fixed and pushed.', 'Всё в порядке.']) expect(CLAIM.test(s)).toBe(true)
  for (const s of ['Ещё не готово: жду CI.', 'Вот таблица с цифрами.', 'not done yet']) expect(CLAIM.test(s)).toBe(false)
  expect(shouldJudge({ edited: true, git: false, agents: false, sent: false }, 'Готово.')).toBe(true)
  expect(shouldJudge({ edited: false, git: false, agents: false, sent: false }, 'Готово.')).toBe(false)
})

test('doubt: his short «все ок?», «ты уверен», «перепроверь»; a long brief quoting them is none', () => {
  for (const s of ['все ок?', 'Ты уверен?', 'перепроверь пожалуйста', 'всё в порядке?']) expect(doubts(s)).toBe(true)
  expect(doubts('сделай отчёт')).toBe(false)
  expect(doubts(`${'контекст '.repeat(60)} перепроверь`)).toBe(false)
  expect(doubts('<task-notification>ты уверен</task-notification>')).toBe(false)
})

test('his chat, an edit, a turn that ends «Запушено»: the Stop hook starts one detached run and still ends the turn', async ($, on) => {
  for (const ev of ['Stop', 'UserPromptSubmit'] as const) on(`classic.${ev}`, () => ({}))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off', MAKARASTY_VERIFY_GUARD: 'off', MAKARASTY_ROUTES: 'off', MAKARASTY_ASK_GUARD: 'off', MAKARASTY_PUSH_WAVE: 'off' })
  on('tool.call', () => ({ result: 'ok' }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('session.messages', () => ({ value: [{ role: 'user' as const, text: 'исправь находки и запушь', toolUses: [] }, { role: 'assistant' as const, text: 'Исправил 5 из 7, остальное записал. Запушено.', toolUses: [] }] }))
  const runs: { argv: readonly string[]; stdin: string }[] = []
  on('process.run', (_$, e) => {
    runs.push({ argv: e.argv, stdin: e.init?.stdin ?? '' })
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.prompt.submit(promptInput({ text: 'исправь находки и запушь', origin: { kind: 'composer' } }))
  await $.tool.call(edit)
  const out = await $.classic.Stop({ stop_hook_active: false, ...stop })
  expect(JSON.stringify(out)).not.toContain('block')
  await new Promise((r) => setTimeout(r, 50)) // the run is fired, not awaited
  const mine = runs.filter((r) => r.argv.some((a) => a.endsWith('hooks/kaguya.mts')))
  expect(mine).toHaveLength(1)
  expect(must(mine[0]).argv.at(-1)).toBe('start')
  expect(parsed(must(mine[0]).stdin)).toEqual({ session_id: 's1', transcript_path: '/t.jsonl', cwd: '/work', trigger: 'stop' })
  // the weight is per turn: the next turn end with no work is not judged
  await $.classic.Stop({ stop_hook_active: false, ...stop })
  await new Promise((r) => setTimeout(r, 50))
  expect(runs.filter((r) => r.argv.some((a) => a.endsWith('hooks/kaguya.mts')))).toHaveLength(1)
})

test('a claim with no work this turn is not judged', async (_$, on) => {
  const w = world(on, 'Готово.')
  expect(await kaguyaStop(w.d, stop, true)).toBe(false) // no work this turn
  expect(w.runs).toHaveLength(0)
})

test('not judged: no claim, or another\'s chat', async ($, on) => {
  const w = world(on, 'Вот что я нашёл.')
  await $.tool.call(edit)
  expect(await kaguyaStop(w.d, stop, true)).toBe(false)
  await $.tool.call(edit)
  expect(await kaguyaStop({ ...w.d, session: { messages: async () => [{ role: 'assistant', text: 'Готово.' }] } }, stop, false)).toBe(false)
  expect(w.runs).toHaveLength(0)
})

test('MAKARASTY_KAGUYA=off drops both entry points', async ($, on) => {
  const w = world(on, 'Готово.', { MAKARASTY_KAGUYA: 'off' })
  await $.tool.call(edit)
  expect(await kaguyaStop(w.d, stop, true)).toBe(false)
  expect(await kaguyaPrompt(w.d, { ...stop, prompt: 'все ок?' }, true)).toBe(false)
  expect(w.runs).toHaveLength(0)
})

test('his doubt starts a run on the turn before it, cut at his prompt', async (_$, on) => {
  const w = world(on, '')
  expect(await kaguyaPrompt(w.d, { ...stop, prompt: 'сделай отчёт' }, true)).toBe(false)
  expect(await kaguyaPrompt(w.d, { ...stop, prompt: 'ты уверен?' }, true)).toBe(true)
  const job = parsed(must(w.runs[0]).stdin)
  expect(job['trigger']).toBe('doubt')
  expect(new RegExp(String(job['cutoff']), 'iu').test('ты уверен?')).toBe(true)
})
