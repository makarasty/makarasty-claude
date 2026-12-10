import { expect, test } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { freshTurn, gate, noteCall, parseDoubt, parseLabel } from './kaguya-trigger.mts'
import { must } from './narrow.mts'
import { promptInput, turnInput } from './test-events.ts'

declare const setTimeout: (f: (v?: unknown) => void, ms: number) => unknown // the test runtime has it; the hook types do not
const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const REPORT = 'Готово: исправил 3 из 7 находок, остальные записал в findings. Запушено.'
type World = { rows?: SessionMessage[] | 'denied'; live?: boolean; label?: string; doubt?: string; verdicts?: string[]; fail?: boolean; hang?: boolean; env?: Record<string, string>; cwd?: string; top?: string; files?: Record<string, string>; exists?: string[]; old?: string[]; tick?: number; slotsHeld?: boolean; tracked?: string; workflows?: string; bashOut?: string; fullSha?: string; hold?: Promise<void>; judgeModel?: string; appendFail?: boolean; grepOut?: string }
const fieldsOfJson = (v: string): Record<string, unknown> => { const x: unknown = JSON.parse(v); return typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x)) : {} }

// The engine beneath the plugin: a repository, an in-memory disk, the small model's label, the judge's answers in order,
// every process start kept, every other guard switched off.
function world(on: On, o: World = {}) {
  for (const ev of ['Stop', 'UserPromptSubmit'] as const) on(`classic.${ev}`, () => ({}))
  // automatic judging is off unless MAKARASTY_KAGUYA=live (2026-12-09): the tests that read the turn-end judgement turn it on
  const vars: Record<string, string> = { CLAUDE_CONFIG_DIR: '/cfg', ...(o.live === false ? {} : { MAKARASTY_KAGUYA: 'live' }), MAKARASTY_KAGUYA_READINGS: '1', MAKARASTY_SCREEN: 'off', MAKARASTY_VERIFY_GUARD: 'off', MAKARASTY_ROUTES: 'off', MAKARASTY_ASK_GUARD: 'off', MAKARASTY_PUSH_WAVE: 'off', MAKARASTY_PUSH_GUARD: 'off', ...o.env }
  on('env.get', (_$, e) => ({ value: vars[e.name] }))
  let t = 1_800_000_000_000
  on('clock.now', () => ({ value: (t += o.tick ?? 1) }))
  // the slot wait naps on the engine clock: the nap moves this clock on and returns at once
  on('clock.sleep', (_$, e) => { t += e.ms; return { value: undefined } })
  const cwd = o.cwd ?? '/work'
  on('session.id', () => ({ value: 'sess0001' }))
  on('session.cwd', () => ({ value: cwd }))
  on('session.messages', () => (o.rows === 'denied' ? { deny: 'no transcript' } : { value: o.rows ?? [] }))
  on('tool.call', (_$, e) => ({ result: e.tool === 'Bash' ? (o.bashOut ?? 'ok') : 'ok' }))
  const submitted: string[] = []
  // what the person is shown (system notices) and what the model reads as a row of its own (type user)
  const notices: string[] = [], userRows: string[] = []
  // what the person reads, in order: a system notice, or a prompt the plugin submits that opens with her text (the app draws the prompt, not the notice)
  const shown: string[] = []
  on('session.append', (_$, e, next) => {
    if (o.appendFail === true) return { deny: 'a plugin above refused it' }
    const text = e.message.content.map((b) => ('text' in b ? String(b['text']) : '')).join('')
    if (e.message.type === 'system') { notices.push(text); shown.push(text) } else userRows.push(text)
    return next(e)
  })
  on('prompt.submit', (_$, e) => { submitted.push(e.text); if (e.text.startsWith('Кагуя:')) shown.push(e.text); return { text: e.text, ...(e.context ? { context: e.context } : {}) } })
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('command.run', () => ({ text: '' }))
  const disk = new Map<string, string>(Object.entries(o.files ?? {}))
  const plain = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/u, '')
  on('fs.exists', (_$, e) => ({ value: disk.has(plain(e.path)) || (o.exists ?? []).includes(plain(e.path)) }))
  const entry = (f: string, mtimeMs: number) => ({ name: f.split('/').at(-1) ?? '', kind: 'file' as const, size: 1, mtimeMs, isLink: false })
  // files on the in-memory disk look written just now; folders are the ones their paths go through
  on('fs.stat', (_$, e) => (disk.has(plain(e.path)) ? { value: { kind: 'file' as const, size: 1, mtimeMs: t, isLink: false } } : { deny: 'ENOENT' }))
  on('fs.list', (_$, e) => {
    const dir = `${plain(e.path)}/`, direct = (f: string) => f.startsWith(dir) && !f.slice(dir.length).includes('/')
    const subdirs = [...new Set([...disk.keys()].filter((f) => f.startsWith(dir) && f.slice(dir.length).includes('/')).map((f) => f.slice(dir.length).split('/')[0] ?? ''))]
    return { value: [...(o.old ?? []).filter(direct).map((f) => entry(f, 0)), ...[...disk.keys()].filter(direct).map((f) => entry(f, t)), ...subdirs.map((d) => ({ name: d, kind: 'dir' as const, size: 0, mtimeMs: t, isLink: false }))] }
  })
  const writes: string[] = []
  on('fs.write', (_$, e) => { writes.push(plain(e.path)); disk.set(plain(e.path), e.text); return { value: undefined } })
  const reads: string[] = []
  on('fs.read', (_$, e) => {
    const p = plain(e.path)
    reads.push(p)
    if (p.endsWith('hooks/kaguya/prompt.md')) return { value: 'KAGUYA PROMPT' }
    if (p.endsWith('hooks/kaguya/consult.md')) return { value: 'KAGUYA CONSULT' }
    const v = disk.get(p)
    return v === undefined ? { deny: 'ENOENT' } : { value: v }
  })
  const runs: string[][] = []
  on('process.run', (_$, e) => {
    runs.push([...e.argv])
    const [, , , op, dir, me, n] = e.argv
    let out = e.argv.includes('--git-common-dir') ? '/work/.git\n' : e.argv.includes('--show-toplevel') ? `${o.top ?? cwd}\n` : ''
    if (e.argv.includes('grep') && e.argv.includes('-n') && o.grepOut !== undefined) out = o.grepOut
    if (e.argv.includes('ls-files')) out = e.argv.includes('.github/workflows') ? o.workflows ?? '' : o.tracked ?? ''
    if (e.argv.includes('rev-parse') && e.argv.includes('--verify')) out = o.fullSha === undefined ? '' : `${o.fullSha}\n`
    // push-wave's turn-tail.mts: how many of the fresh transcripts have a turn still open (here: all of them)
    if ((e.argv[1] ?? '').endsWith('turn-tail.mts')) out = String(e.argv.length - 2)
    // the slot script: an exclusive create of lookup-<i>.lock holding the claimer's token, a release only of its own
    if (e.argv[1] === '-e' && op === 'claim') {
      const free = o.slotsHeld === true ? undefined : [0, 1].find((i) => !disk.has(`${plain(dir ?? '')}/lookup-${i}.lock`))
      if (free !== undefined) disk.set(`${plain(dir ?? '')}/lookup-${free}.lock`, me ?? '')
      out = String(free ?? -1)
    }
    if (e.argv[1] === '-e' && op === 'release' && disk.get(`${plain(dir ?? '')}/lookup-${n ?? ''}.lock`) === me) disk.delete(`${plain(dir ?? '')}/lookup-${n ?? ''}.lock`)
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const calls: { model: string; prompt: string }[] = []
  const systems: string[] = []
  const queue = [...(o.verdicts ?? [])]
  on('model.complete', async (_$, e) => {
    calls.push({ model: e.model, prompt: e.prompt })
    systems.push(JSON.stringify(e.system ?? ''))
    if (o.hang === true) return new Promise(() => {})
    if (o.fail === true) return { deny: 'offline' }
    const judging = e.model === 'opus' || e.model === o.judgeModel
    if (judging && o.hold !== undefined) await o.hold
    if (!judging) return { value: { isAnswered: true as const, text: /Facts:/u.test(e.prompt) ? (o.label ?? 'HANDOVER') : (o.doubt ?? 'OTHER'), usage } }
    return { value: { isAnswered: true as const, text: queue.shift() ?? '{"verdict":"PASS","why":"fine"}', usage } }
  })
  const logs = (project: string, kind: string, root = '/cfg/makarasty/kaguya') => [...disk].filter(([p]) => p.startsWith(`${root}/${project}/${kind}/`)).map(([, v]) => fieldsOfJson(v))
  return { disk, reads, writes, runs, calls, logs, systems, submitted, notices, userRows, shown, backs: () => submitted.filter((s) => s.includes('Кагуя вернула')), opus: () => calls.filter((c) => c.model === 'opus' || c.model === o.judgeModel) }
}
const settle = () => new Promise((r) => { setTimeout(r, 120) })
// His prompt, one edit, a push (class A: the only class judged at a turn's end), the end-of-turn box (with its question
// when given), and the turn's answer.
async function turn($: Engine, answer = REPORT, o: { typed?: boolean; agentId?: string; edit?: string; ask?: string; push?: boolean } = {}) {
  if (o.typed !== false) await $.prompt.submit(promptInput({ text: 'исправь находки и запушь', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'исправь находки и запушь', turnId: 't1' })
  await $.tool.call({ tool: 'Edit', file_path: o.edit ?? '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  if (o.push !== false) await $.tool.call({ tool: 'Bash', command: 'git push origin feature' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.', ...(o.ask === undefined ? {} : { ask: o.ask }) })
  const out = await $.turn.complete({ ...turnInput(answer), ...(o.agentId === undefined ? {} : { agentId: o.agentId }) })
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
  const push = freshTurn(); noteCall(push, 'Bash', { command: 'git -C /work push origin feature' }); noteCall(push, 'AskUserQuestion', {})
  expect(gate(push)).toEqual({ eligible: true, cls: 'A', why: '' })
  const desk = freshTurn(); noteCall(desk, 'Write', { file_path: 'C:/Users/x/Desktop/report.html' })
  expect(gate(desk).cls).toBe('A')
})

test('the small model\'s word: a label, any case; anything else is none', () => {
  expect(parseLabel(' outward\n')).toBe('OUTWARD')
  expect(parseLabel('maybe')).toBe(undefined)
  expect(parseDoubt('DOUBT')).toBe('DOUBT')
})

const TABLE = ['| Было в письме | Что не так | Стало |', '|---|---|---|', ...Array.from({ length: 9 }, (_, i) => `| пункт ${i + 1} | не сходится ${i + 1} | исправлено ${i + 1} |`)].join('\n')
const CLOSING = 'Готово, остальное в таблице выше.'
const MID_NOTE = (body: string) => `<system-reminder>\nThe user sent a new message while you were working:\n\n\n${body}\n\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>`
const rowsOf = (mid: string): SessionMessage[] => [
  { role: 'user', text: 'исправь находки и запушь', toolUses: [] },
  { role: 'assistant', text: TABLE, toolUses: [{ tool_use_id: 'u1', tool: 'Edit', input: { file_path: '/work/src/a.ts' } }] },
  { role: 'user', text: mid, toolUses: [], toolResults: [{ tool_use_id: 'u1', text: 'ok', isError: false }] },
  { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'u2', tool: 'mcp__ccd_turn__wrap_up', input: { recap: 'Done.' } }] },
  { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'u2', text: 'Nothing is pending', isError: false }] },
  { role: 'assistant', text: CLOSING, toolUses: [] },
]


// ---- Kaguya is not read in the hook any more (owner, 2026-12-11): advice is her own chat or her agent, a check is her agent on a
// dossier file, the automatic check refuses the end once. The hook submits nothing and calls no Opus.
const context = (r: object): string => JSON.stringify('context' in r ? r.context ?? [] : [])
const typed = (args: string) => `<command-message>makarasty-tools:kaguya</command-message>\n<command-name>/makarasty-tools:kaguya</command-name>\n<command-args>${args}</command-args>`
const Q = 'сколько требовать за Eligibility?'
const STATE = '/cfg/makarasty/kaguya/state/sess0001.json'
const submit = ($: Engine, text: string, kind: 'composer' | 'sdk' = 'composer') => $.prompt.submit(promptInput({ text, origin: { kind } }))
const dossiers = (w: { disk: Map<string, string> }) => [...w.disk].filter(([p]) => p.startsWith('/cfg/makarasty/kaguya/dossiers/'))
const stop = ($: Engine, answer = REPORT, active = false) => $.classic.Stop({ stop_hook_active: active, last_assistant_message: answer })
const blocked = (r: unknown): string => { const x: unknown = JSON.parse(JSON.stringify(r)); return typeof x === 'object' && x !== null && 'block' in x ? String(x.block) : '' }

test('1: advice is her own chat or her agent: the prompt goes through with the instruction, nothing is submitted, nothing is read in the hook', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK' })
  await turn($)
  const before = w.submitted.length, calls = w.calls.length
  const c = context(await submit($, `спроси кагую ${Q}`))
  expect(c).toContain(Q)
  expect(c).toContain('mcp__ccd_session__start_session')
  expect(c).toContain('initiation \\"user_asked\\", context \\"fresh\\", title «Кагуя:')
  expect(c).toContain('use_worktree false')
  expect(c).toContain('agents/kaguya.md')
  expect(c).toContain('spawn the agent makarasty-tools:kaguya (model opus)')
  // the prompt itself is the only one; no model call, no row appended, no dossier written
  expect(w.submitted.length - before).toBe(1)
  expect(w.calls.length).toBe(calls)
  expect([w.notices, w.userRows]).toEqual([[], []])
  expect(dossiers(w)).toEqual([])
})

test('1: every way to ask is advice: plain words in three languages, /kaguya <question>, a claude -p turn; a keyword alone is not', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK' })
  for (const [text, kind] of [[`Кагуя, как думаешь, ${Q}`, 'composer'], [`мнение кагуи: ${Q}`, 'composer'], [`Спитай Кагую — ${Q}`, 'composer'], [`ask Kaguya ${Q}`, 'composer'], [`Kaguya's opinion on ${Q}`, 'composer'], [`/kaguya ${Q}`, 'composer'], [`спроси кагую, ${Q}`, 'sdk']] as const) {
    expect(context(await submit($, text, kind))).toContain(Q)
  }
  // «спроси кагую off» is a question about "off", not the switch
  expect(context(await submit($, 'спроси кагую off'))).toContain('mcp__ccd_session__start_session')
  expect(w.disk.has(STATE)).toBe(false)
  expect(w.calls).toHaveLength(0)
})

test('1: the same question passed again through the Skill, in the chat\'s own spelling, adds nothing: one chat for her, not two', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK' })
  expect(context(await submit($, `спроси кагую ${Q}`))).toContain('start_session')
  const skill = JSON.stringify(await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: Q.toUpperCase().replace('?', ' ?!') }))
  expect(skill).toContain('already being asked')
  expect(skill).not.toContain('start_session')
  // a different question is a new one
  expect(JSON.stringify(await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: 'совсем другой вопрос' }))).toContain('start_session')
  expect(w.calls).toHaveLength(0)
})

test('2: a check by hand writes a dossier file from the last turn\'s records and tells the chat to spawn her agent on it', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK' })
  await turn($)
  const before = w.submitted.length
  const c = context(await submit($, typed('check')))
  const [path = '', text = ''] = dossiers(w)[0] ?? []
  expect(path).toMatch(/^\/cfg\/makarasty\/kaguya\/dossiers\/sess0001-[a-z0-9]+\.md$/u)
  expect(text).toContain('KAGUYA DOSSIER')
  expect(text).toContain(`[R] ${REPORT}`)
  expect(text).toContain('/cfg/CLAUDE.md')
  expect(text).not.toContain('lookups_left')
  expect(c).toContain(path)
  expect(c).toContain('Spawn the agent makarasty-tools:kaguya (model opus)')
  expect(c).toContain('per demand say in one line: done now (with the check) or disputed (with the fact)')
  expect(w.submitted.length - before).toBe(1)
  expect(w.opus()).toHaveLength(0)
})

test('2: «кагуя, проверь …» as plain words is a check, his words are the request; a chat with no finished turn is told so', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK' })
  await submit($, 'Кагуя, проверь отчёт')
  expect(w.shown.at(-1)).toContain('ещё нет законченного хода')
  await turn($)
  const c = context(await submit($, 'Кагуя, проверь отчёт, особенно пуш'))
  expect(c).toContain('«Кагуя, проверь отчёт, особенно пуш»')
  expect(dossiers(w)).toHaveLength(1)
})

test('2: the dossier carries the report, every block of the turn, his mid-turn words and the checks the repo has', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', rows: [...rowsOf(MID_NOTE('делай вариант B, не A'))], files: { '/work/package.json': JSON.stringify({ scripts: { test: 'node --test' } }) } })
  await turn($, CLOSING)
  await submit($, '/kaguya check')
  const text = dossiers(w)[0]?.[1] ?? ''
  expect(text).toContain('| пункт 9 | не сходится 9 | исправлено 9 |')
  expect(text).toContain(CLOSING)
  expect(text).toMatch(/\[O\d+\] делай вариант B, не A/u)
  expect(text).toContain('package.json scripts: test = node --test')
})

test('3: the automatic check refuses the end of a class A hand-over once, naming her agent and the dossier file; nothing is submitted', async ($, on) => {
  const w = world(on)
  await turn($)
  const r = await stop($)
  const b = blocked(r)
  const path = dossiers(w)[0]?.[0] ?? ''
  expect(b).toContain('Кагуя')
  expect(b).toContain('spawn the agent makarasty-tools:kaguya (model opus)')
  expect(b).toContain(path)
  expect(b).toContain('кагуя выкл')
  expect(w.opus()).toHaveLength(0)
  expect(w.submitted.filter((s) => s.includes('Кагуя'))).toEqual([])
  // once per message of his: the chat's next Stop (it spawned her, it ends again) passes, even with another report
  expect(blocked(await stop($))).toBe('')
  expect(blocked(await stop($, 'Готово: второй отчёт.'))).toBe('')
  expect(w.logs('work', 'verdicts')[0]?.['verdict']).toBe('REFUSED_END')
  // his next message opens it again
  await turn($, 'Готово: третий отчёт, другой.')
  expect(blocked(await stop($, 'Готово: третий отчёт, другой.'))).toContain(path.slice(0, 40))
})

test('3: Stop that comes before turn.complete of the same turn is judged on the live turn', async ($, on) => {
  const w = world(on)
  await submit($, 'исправь находки и запушь')
  await $.turn.start({ text: 'x', turnId: 't1' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Bash', command: 'git push origin feature' })
  const b = blocked(await stop($))
  expect(b).toContain('makarasty-tools:kaguya')
  expect(dossiers(w)[0]?.[1]).toContain('исправь находки и запушь')
})

test('3: with the global live alone only class A is checked: edits with no push are not', async ($, on) => {
  const live = world(on)
  await turn($, REPORT, { push: false })
  expect(blocked(await stop($))).toBe('')
  expect(dossiers(live)).toEqual([])
})

test('3: «кагуя вкл» makes the check automatic for class B in that chat', async ($, on) => {
  const w = world(on, { live: false, files: { [STATE]: '{"chat":"on"}' } })
  await turn($, REPORT, { push: false })
  expect(blocked(await stop($))).toContain('makarasty-tools:kaguya')
  expect(dossiers(w)).toHaveLength(1)
})

test('3: by default (no MAKARASTY_KAGUYA, the chat not switched on) nothing is refused and no dossier is written', async ($, on) => {
  const dflt = world(on, { live: false })
  await turn($)
  expect(blocked(await stop($))).toBe('')
  expect(dossiers(dflt)).toEqual([])
})

test('3: a chat switched off in the ledger is not refused even with MAKARASTY_KAGUYA=live', async ($, on) => {
  const w = world(on, { files: { [STATE]: '{"chat":"off"}' } })
  await turn($)
  expect(blocked(await stop($))).toBe('')
  expect(w.calls).toHaveLength(0)
})

test('3: MAKARASTY_KAGUYA=off beats a chat that is on', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' }, files: { [STATE]: '{"chat":"on"}' } })
  await turn($)
  expect(blocked(await stop($))).toBe('')
  expect(w.calls).toHaveLength(0)
})

test('3: a Stop another guard already sent back (stop_hook_active) is not refused again', async ($, on) => {
  const w = world(on)
  await turn($)
  expect(blocked(await stop($, REPORT, true))).toBe('')
  expect(w.calls).toHaveLength(0)
})

test('3: a turn that only talks is not refused: the label says so, and the trigger is logged', async ($, on) => {
  const w = world(on, { label: 'TALK' })
  await turn($, 'Вот что я думаю про это.')
  expect(blocked(await stop($, 'Вот что я думаю про это.'))).toBe('')
  expect(w.logs('work', 'triggers')[0]?.['judged']).toBe(false)
})

test('3: the same report is refused once; a failed label is still checked for a push (fail open)', async ($, on) => {
  const w = world(on, { fail: true })
  await turn($)
  expect(blocked(await stop($))).toContain('makarasty-tools:kaguya')
  expect(w.logs('work', 'triggers')[0]?.['label']).toBe('clf_fail')
})

test('«кагуя вкл» and «кагуя выкл» are kept in the ledger; the chat is told in one line what to say; env off beats «вкл»', async ($, on) => {
  const w = world(on, { live: false })
  expect(context(await submit($, 'Кагуя вкл'))).toContain('«Кагуя включена в этом чате: проверяет каждый отчёт о сдаче работы»')
  expect(w.disk.get(STATE)).toBe('{"chat":"on"}')
  expect(context(await submit($, 'кагуя выкл'))).toContain('«Кагуя выключена в этом чате»')
  expect(w.disk.get(STATE)).toBe('{"chat":"off"}')
})

test('«кагуя вкл» under MAKARASTY_KAGUYA=off is refused and writes nothing', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' } })
  expect(context(await submit($, 'кагуя вкл'))).toContain('MAKARASTY_KAGUYA=off')
  expect(w.disk.has(STATE)).toBe(false)
})

test('the ledger folder holds the log, the budget, the slots and the dossiers; nothing goes under the config folder', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA_DIR: '/ledger' } })
  await turn($)
  await stop($)
  expect(w.logs('work', 'triggers', '/ledger')).toHaveLength(1)
  expect([...w.disk.keys()].some((p) => p.startsWith('/ledger/dossiers/'))).toBe(true)
  expect([...w.disk.keys(), ...w.writes].filter((p) => p.startsWith('/cfg/makarasty/kaguya'))).toEqual([])
})

test('log files older than 30 days are removed once a day, 150 to a process', async ($, on) => {
  const old = Array.from({ length: 400 }, (_, i) => `/cfg/makarasty/kaguya/work/verdicts/old-${i}.json`)
  const w = world(on, { old })
  await turn($)
  await stop($)
  const rm = w.runs.filter((a) => (a[2] ?? '').startsWith('for (const f of process.argv'))
  expect(rm.map((a) => a.length - 3)).toEqual([150, 150, 100])
})

test('a worktree chat: the dossier is measured in its own checkout; a built .js beside its .ts is left out of the diff', async ($, on) => {
  const wt = '/work/.claude/worktrees/wt1'
  const w = world(on, { live: false, label: 'TALK', cwd: wt, exists: ['/work/.claude/worktrees/wt1/src/gen.ts'] })
  await submit($, 'go')
  for (const f of [`${wt}/src/gen.js`, `${wt}/lib/hand.js`]) await $.tool.call({ tool: 'Edit', file_path: f, old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Bash', command: 'git push origin feature' })
  await $.turn.complete(turnInput(REPORT))
  await settle()
  await submit($, '/kaguya check')
  const diff = must(w.runs.find((a) => a.includes('diff') && a.includes('HEAD')))
  expect(diff.includes(wt)).toBe(true)
  expect([diff.includes('lib/hand.js'), diff.includes('src/gen.js')]).toEqual([true, false])
})

test('the CI fact asks gh about the full sha of a push line, not the abbreviated one', async ($, on) => {
  const full = '57564c9a1b2c3d4e5f60718293a4b5c6d7e8f901'
  const w = world(on, { live: false, label: 'TALK', bashOut: 'To https://github.com/x/y.git\n   1a2b3c4..57564c9  master -> master', fullSha: full })
  await turn($)
  await submit($, '/kaguya check')
  const gh = w.runs.filter((a) => a[0] === 'gh')
  expect(gh.length).toBeGreaterThan(0)
  expect(gh.every((a) => a.includes(full) && !a.includes('57564c9'))).toBe(true)
})
