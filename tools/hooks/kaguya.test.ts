import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { CLAIM, doubts, kaguyaPrompt, kaguyaStop, noteCall, shouldJudge, weighty } from './kaguya.ts'
import { must } from './narrow.mts'
import { parsed } from './test-events.ts'

// The world beneath: the turn's messages, and every node start recorded (none is real).
function world(on: On, said: string, env: Record<string, string> = {}) {
  const runs: { argv: readonly string[]; stdin?: string | undefined }[] = []
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...env })
  on('tool.call', () => ({ result: 'ok' }))
  on('session.messages', () => ({ value: [{ role: 'user' as const, text: 'исправь находки и запушь', toolUses: [] }, { role: 'assistant' as const, text: said, toolUses: [] }] }))
  on('process.run', (_$, e) => {
    runs.push({ argv: e.argv, stdin: e.init?.stdin })
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return runs
}
const stop = { session_id: 's1', transcript_path: '/t.jsonl', cwd: '/work' }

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

test('a weighty turn that claims done starts one detached run; nothing goes back to the chat', async ($, on) => {
  const runs = world(on, 'Исправил 5 из 7, остальное записал. Запушено.')
  await $.tool.call({ tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' })
  expect(await kaguyaStop($, stop, true)).toBe(true)
  expect(runs).toHaveLength(1)
  expect(must(runs[0]).argv.slice(-2)).toEqual([expect.stringMatching(/hooks\/kaguya\.mts$/u), 'start'])
  expect(parsed(must(must(runs[0]).stdin))).toEqual({ session_id: 's1', transcript_path: '/t.jsonl', cwd: '/work', trigger: 'stop' })
  // the weight is per turn: the next turn end with no work is not judged
  expect(await kaguyaStop($, stop, true)).toBe(false)
  expect(runs).toHaveLength(1)
})

test('not judged: no work, no claim, another\'s chat, or MAKARASTY_KAGUYA=off', async ($, on) => {
  const runs = world(on, 'Вот что я нашёл.')
  await $.tool.call({ tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' })
  expect(await kaguyaStop($, stop, true)).toBe(false)
  await $.tool.call({ tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' })
  expect(await kaguyaStop($, stop, false)).toBe(false)
  expect(runs).toHaveLength(0)
})

test('off switch', async ($, on) => {
  const runs = world(on, 'Готово.', { MAKARASTY_KAGUYA: 'off' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' })
  expect(await kaguyaStop($, stop, true)).toBe(false)
  expect(await kaguyaPrompt($, { ...stop, prompt: 'все ок?' }, true)).toBe(false)
  expect(runs).toHaveLength(0)
})

test('his doubt starts a run on the turn before it, cut at his prompt', async ($, on) => {
  const runs = world(on, '')
  expect(await kaguyaPrompt($, { ...stop, prompt: 'сделай отчёт' }, true)).toBe(false)
  expect(await kaguyaPrompt($, { ...stop, prompt: 'ты уверен?' }, true)).toBe(true)
  const job = parsed(must(must(runs[0]).stdin))
  expect(job['trigger']).toBe('doubt')
  expect(new RegExp(String(job['cutoff']), 'iu').test('ты уверен?')).toBe(true)
})
