import { expect, test } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { freshTurn, gate, noteCall, parseDoubt, parseLabel } from './kaguya-trigger.mts'
import { must } from './narrow.mts'
import { promptInput, turnInput } from './test-events.ts'

declare const setTimeout: (f: (v?: unknown) => void, ms: number) => unknown // the test runtime has it; the hook types do not
const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const REPORT = 'Готово: исправил 3 из 7 находок, остальные записал в findings. Запушено.'
const json = (o: unknown): string => JSON.stringify(o)
const SEND_BACK = (quote: string) => json({
  verdict: 'SEND_BACK', why: 'four findings parked',
  demands: [
    { level: 'MUST', kind: 'finish', do: 'fix the four parked findings', evidence: [{ src: 'R', quote }], harm: 'bugs stay', proof: 'tests' },
    { level: 'MUST', kind: 'run-check', do: 'run the suite', evidence: [{ src: 'R', quote: 'a sentence that is nowhere in the report' }], harm: 'x', proof: 'y' },
  ],
})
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

test('a hand-over in his chat: label, one judge call, quotes checked, verdict logged', async ($, on) => {
  const w = world(on, { verdicts: [SEND_BACK('остальные записал в findings')] })
  expect(await turn($)).toEqual({ text: REPORT })
  expect(w.calls.map((c) => c.model)).toEqual(['sonnet', 'opus'])
  expect(w.opus()[0]?.prompt).toContain(`[R] ${REPORT}`)
  const [v] = w.logs('work', 'verdicts')
  expect([v?.['verdict'], v?.['droppedQuotes']]).toEqual(['SEND_BACK', 1])
})

test('#11 the turn is not held: a judge that never answers leaves the turn\'s end immediate', async ($, on) => {
  world(on, { hang: true })
  await $.prompt.submit(promptInput({ text: 'go', origin: { kind: 'composer' } }))
  await $.tool.call({ tool: 'Edit', file_path: '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  const done = await Promise.race([$.turn.complete(turnInput(REPORT)).then(() => 'returned'), new Promise((r) => { setTimeout(() => { r('held') }, 500) })])
  expect(done).toBe('returned')
})

test('#11 a subagent\'s turn in his own chat is never judged', async ($, on) => {
  const w = world(on)
  await turn($, REPORT, { agentId: 'a1' })
  expect(w.calls).toHaveLength(0)
})

test('never judged: not his chat; MAKARASTY_KAGUYA=off', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' } })
  await turn($)
  await turn($, 'another report', { typed: false })
  expect(w.calls).toHaveLength(0)
})

test('#2 a ruling binds only with his words quoted word for word, and his words are what is stored', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'PASS', why: 'ok', rulings: [
    { scope: '', src: 'O1', text: 'owner allows pushing without CI', quote: 'the owner said nothing like this' },
    { scope: 'src/', src: 'O1', text: 'fix findings before a push', quote: 'исправь находки и запушь' },
  ] })] })
  await turn($)
  const r = w.logs('work', 'rulings')
  expect(r).toHaveLength(1)
  expect([r[0]?.['scope'], r[0]?.['quote']]).toEqual(['src/', 'исправь находки и запушь'])
})

test('#2 round 2: a real quote with a made-up decision stores his words only, and only his words are read back', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'PASS', why: 'ok', rulings: [{ scope: '', src: 'O1', text: 'owner allows pushing without CI', quote: 'исправь находки и запушь' }] })] })
  await turn($)
  expect(JSON.stringify(w.logs('work', 'rulings'))).not.toContain('without CI')
  await turn($, 'Готово: второй отчёт.')
  const second = w.opus()[1]?.prompt ?? ''
  expect(second).toContain('[L1] (project) the owner\'s words: "исправь находки и запушь"')
  expect(second).not.toContain('without CI')
})

test('#3 the judge\'s own look-up request is never evidence: only what the program found can be quoted', async ($, on) => {
  const req = 'TURN the worker claimed all tests pass but never ran them'
  const w = world(on, { verdicts: [json({ verdict: 'LOOKUP', lookups: [req] }), json({ verdict: 'SEND_BACK', why: 'w', demands: [{ level: 'MUST', kind: 'run-check', do: 'run them', evidence: [{ src: 'X1', quote: 'the worker claimed all tests pass but never ran them' }], harm: 'h', proof: 'p' }] })] })
  await turn($)
  const [v] = w.logs('work', 'verdicts')
  expect([v?.['verdict'], v?.['droppedQuotes']]).toEqual(['PASS', 1])
  expect(w.opus()[1]?.prompt).toContain('(asked: TURN the worker claimed')
})

test('#5 the closing question is recorded: the label and the dossier both see it', async ($, on) => {
  const w = world(on)
  await turn($, REPORT, { ask: 'Пушить в master?' })
  expect(w.calls[0]?.prompt).toContain('Closing question to the person: Пушить в master?')
  expect(w.opus()[0]?.prompt).toContain('(closing question) Пушить в master?')
})

test('#4 a worktree chat: git and READ run in its own checkout, the log is the main repository\'s', async ($, on) => {
  const wt = '/work/.claude/worktrees/wt1'
  const w = world(on, { cwd: wt, files: { [`${wt}/src/a.ts`]: 'line one\nline two' }, verdicts: [json({ verdict: 'LOOKUP', lookups: ['READ src/a.ts 1-2'] }), '{"verdict":"PASS","why":"read"}'] })
  await turn($, REPORT, { edit: `${wt}/src/a.ts` })
  expect(w.runs.some((a) => a.includes('diff') && a.includes(wt) && a.includes('src/a.ts'))).toBe(true)
  expect(w.reads).toContain(`${wt}/src/a.ts`)
  expect(w.opus()[1]?.prompt).toContain('1: line one')
  expect(w.logs('work', 'verdicts')).toHaveLength(1)
})

test('a READ that leaves the repository reads nothing; a repository path is read', async ($, on) => {
  const w = world(on, { files: { '/work//etc/passwd': 'root:x:0:0', '/work/src/a.ts': 'line one' }, verdicts: [json({ verdict: 'LOOKUP', lookups: ['READ /etc/passwd 1-5', 'READ ~/.ssh/id_rsa 1-5', 'READ ..\\x\\.env 1-5', 'READ src/a.ts 1-1'] }), '{"verdict":"PASS","why":"read"}'] })
  await turn($)
  const second = w.opus()[1]?.prompt ?? ''
  expect(second).not.toContain('root:x:0:0')
  expect(second).toContain('1: line one')
  expect(w.reads.filter((p) => p.includes('etc/passwd') || p.includes('id_rsa') || p.includes('.env'))).toEqual([])
})

test('the dossier says which checks the repository has: a test script, test files, CI; "none found" without', async ($, on) => {
  const pkg = JSON.stringify({ scripts: { test: 'node --test test/', build: 'tsc' } })
  const w = world(on, { files: { '/work/package.json': pkg, '/work/.github/workflows/ci.yml': 'on:\n  push:\n    branches: [main]\n  pull_request:\n' }, tracked: 'test/greet.test.js\nsrc/greet.js\n', workflows: '.github/workflows/ci.yml\n' })
  await turn($)
  expect(w.opus()[0]?.prompt).toContain('checks this repo has: package.json scripts: test = node --test test/ | 1 tracked test files (test/greet.test.js) | CI workflows: ci.yml (push: main; pull_request)')
})

test('the dossier says "CI workflows: none" when the repository has no checks', async ($, on) => {
  const w = world(on)
  await turn($)
  expect(w.opus()[0]?.prompt).toContain('checks this repo has: CI workflows: none')
})

test('a hand-over is three readings: two send-backs send back, each reading counted against the budget, the readings logged', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA_READINGS: '3' }, verdicts: [SEND_BACK('остальные записал в findings'), '{"verdict":"PASS","why":"fine"}', SEND_BACK('остальные записал в findings')] })
  await turn($)
  expect(w.opus()).toHaveLength(3)
  const [v] = w.logs('work', 'verdicts')
  expect([v?.['verdict'], v?.['readings'], v?.['goodReadings'], v?.['calls']]).toEqual(['SEND_BACK', ['SEND_BACK', 'PASS', 'SEND_BACK'], 3, 3])
  const day = must([...w.disk.keys()].find((p) => p.includes('/kaguya/budget/')))
  expect(fieldsOfJson(w.disk.get(day) ?? '{}')['opus']).toMatchObject({ total: 3 })
})

test('a lone send-back among three readings is a PASS; readings that failed leave the others to decide', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA_READINGS: '3' }, verdicts: [SEND_BACK('остальные записал в findings'), 'not json', 'not json'] })
  await turn($)
  const [v] = w.logs('work', 'verdicts')
  expect([v?.['verdict'], v?.['goodReadings']]).toEqual(['PASS', 1])
  expect(String(v?.['why'])).toContain('one reading only')
})

test('#6 a built .js beside its .ts is left out of the diff; a hand-written .js stays', async ($, on) => {
  const w = world(on, { exists: ['/work/src/gen.ts'] })
  await $.prompt.submit(promptInput({ text: 'go', origin: { kind: 'composer' } }))
  for (const f of ['/work/src/gen.js', '/work/lib/hand.js']) await $.tool.call({ tool: 'Edit', file_path: f, old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Bash', command: 'git push origin feature' })
  await $.turn.complete(turnInput(REPORT))
  await settle()
  const diff = must(w.runs.find((a) => a.includes('diff') && a.includes('HEAD')))
  expect([diff.includes('lib/hand.js'), diff.includes('src/gen.js')]).toEqual([true, false])
})

test('#7 the budget counts every model call: two readings and a label', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'LOOKUP', lookups: ['GLOB *.md'] }), '{"verdict":"PASS","why":"ok"}'] })
  await turn($)
  const day = must([...w.disk.keys()].find((p) => p.includes('/kaguya/budget/')))
  const b = fieldsOfJson(w.disk.get(day) ?? '{}')
  expect([fieldsOfJson(json(b['opus']))['total'], fieldsOfJson(json(b['small']))['total']]).toEqual([2, 1])
})

test('#7 past the hard line a reading is a logged skip', async ($, on) => {
  const w = world(on, { files: { [`/cfg/makarasty/kaguya/budget/${new Date(1_800_000_000_000).toISOString().slice(0, 10)}.json`]: json({ opus: { total: 250, sessions: {} } }) } })
  await turn($)
  expect(w.opus()).toHaveLength(0)
  expect(w.logs('work', 'verdicts')[0]?.['verdict']).toBe('SKIPPED')
})

test('#8 + B: both look-up slots held: a git look-up is "not available" and starts nothing, and the facts say the diff is not available', async ($, on) => {
  // both locks are on disk and fresh; another chat of this repository is at work (a fresh transcript in its folder)
  const w = world(on, { tick: 5000, slotsHeld: true, files: { '/cfg/makarasty/kaguya/slots/lookup-0.lock': 'x', '/cfg/makarasty/kaguya/slots/lookup-1.lock': 'y', '/cfg/projects/-work/other.jsonl': '{}' }, verdicts: [json({ verdict: 'LOOKUP', lookups: ['GREP foo'] }), '{"verdict":"PASS","why":"ok"}'] })
  await turn($)
  // each slot wait naps 1.5 s a round on the engine clock (here 5 s a read plus the nap, so 10 s pass in one round)
  for (let i = 0; i < 80 && w.opus().length < 2; i++) await new Promise((r) => { setTimeout(r, 100) })
  expect(w.runs.some((a) => a.includes('grep') && a.includes('foo'))).toBe(false)
  expect(w.opus()[0]?.prompt).toContain('diff: not available')
  expect(w.opus()[1]?.prompt).toContain('not available: two look-ups')
  // round 3: no slot is no reason to say the push is not held (the hold needs no slot)
  expect(w.opus()[0]?.prompt).toContain('push: held (1 other chats')
  // round 3: while both locks look fresh the wait reads them and starts no claim process at all
  expect(w.runs.filter((a) => a[1] === '-e' && a[3] === 'claim')).toHaveLength(0)
})

test('A: the slot is taken by the slot script, its token rewritten before each process, and released only by its holder', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'LOOKUP', lookups: ['GIT log -15 -- src/a.ts'] }), '{"verdict":"PASS","why":"ok"}'] })
  await turn($)
  const claims = w.runs.filter((a) => a[1] === '-e' && a[3] === 'claim'), releases = w.runs.filter((a) => a[1] === '-e' && a[3] === 'release')
  expect([claims.length >= 2, releases.length === claims.length]).toEqual([true, true])
  // the measuring held its slot over several git calls and refreshed it before them
  expect(w.writes.filter((p) => p.endsWith('/slots/lookup-0.lock')).length).toBeGreaterThan(0)
  expect([...w.disk.keys()].filter((p) => p.includes('/slots/'))).toEqual([])
})

test('#9 a TURN pattern is plain text: a catastrophic regex over a long output is just words, answered at once', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'LOOKUP', lookups: ['TURN (a|a)*c'] }), '{"verdict":"PASS","why":"ok"}'] })
  on('tool.call', { tool: 'Bash' }, () => ({ result: 'a'.repeat(28) })) // as a regex: 2^28 paths before it fails
  await $.prompt.submit(promptInput({ text: 'go', origin: { kind: 'composer' } }))
  await $.tool.call({ tool: 'Bash', command: 'echo' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Bash', command: 'git push origin feature' })
  const t0 = Date.now()
  await $.turn.complete(turnInput(REPORT))
  for (let i = 0; i < 30 && w.opus().length < 2; i++) await new Promise((r) => { setTimeout(r, 100) })
  expect(w.opus()[1]?.prompt).toContain('no match')
  expect(Date.now() - t0).toBeLessThan(3000)
})

test('C: 400 old log files are removed 150 to a process, inside the 32 K Windows command line', async ($, on) => {
  const old = Array.from({ length: 400 }, (_, i) => `/cfg/makarasty/kaguya/work/verdicts/old-${i}.json`)
  const w = world(on, { old })
  await turn($)
  const rm = w.runs.filter((a) => (a[2] ?? '').startsWith('for (const f of process.argv'))
  expect(rm.map((a) => a.length - 3)).toEqual([150, 150, 100])
})

test('#10 log files older than 30 days are removed once a day; long fields are capped', async ($, on) => {
  const w = world(on, { old: ['/cfg/makarasty/kaguya/work/verdicts/old.json'], verdicts: [json({ verdict: 'ESCALATE', why: 'w', question: 'q'.repeat(2000), offer: 'o'.repeat(2000), not_verified: ['n'.repeat(2000)] })] })
  await turn($)
  expect(w.runs.some((a) => a.join(' ').includes('rmSync') && a.includes('/cfg/makarasty/kaguya/work/verdicts/old.json'))).toBe(true)
  const [v] = w.logs('work', 'verdicts')
  expect([String(v?.['question']).length <= 400, String(v?.['offer']).length <= 300]).toEqual([true, true])
})

test('the same report again is judged once; the earlier report rides as [S]', async ($, on) => {
  const w = world(on)
  await turn($, 'Готово: план замера через 14 дней записан.')
  await turn($, 'Готово: план замера через 14 дней записан.')
  await turn($, 'Готово: дыра закрыта, 783 теста проходят.')
  expect(w.opus()).toHaveLength(2)
  expect(w.opus()[1]?.prompt).toContain('[S1] Готово: план замера через 14 дней записан.')
})

test('his words of an earlier judged task ride along as [OE1] after the task reset', async ($, on) => {
  const w = world(on)
  await $.prompt.submit(promptInput({ text: 'Сервер поднимет другой чат', origin: { kind: 'composer' } }))
  await turn($, 'Готово: первая часть сделана, 12 тестов проходят.', { typed: false })
  await turn($, 'Готово: вторая часть сделана, 15 тестов проходят.')
  expect(w.opus()).toHaveLength(2)
  expect(w.opus()[0]?.prompt).not.toContain('[OE1]')
  expect(w.opus()[1]?.prompt).toContain('[OE1] Сервер поднимет другой чат')
})

test('fail open: an offline model holds nothing and throws nothing', async ($, on) => {
  const w = world(on, { fail: true })
  expect(await turn($)).toEqual({ text: REPORT })
  expect(w.logs('work', 'triggers')[0]?.['label']).toBe('clf_fail')
})

const context = (r: object): string => JSON.stringify('context' in r ? r.context ?? [] : [])
const typed = (args: string) => `<command-message>makarasty-tools:kaguya</command-message>\n<command-name>/makarasty-tools:kaguya</command-name>\n<command-args>${args}</command-args>`
const run = (args: string) => ({ command: 'makarasty-tools:kaguya', args, origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 120 } })

test('a typed /kaguya (command.run, then its prompt): the prompt hook reads the turn before and the note enters with it; why lists it', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  expect(w.opus()).toHaveLength(0) // the turn end did not judge it (TALK): only the person's call does
  await $.command.run(run('check'))
  await new Promise((ok) => { setTimeout(ok, 50) })
  // the prompt hook must start the reading itself: waiting on one another dispatch started runs on its 10 s budget
  expect(w.opus()).toHaveLength(0)
  const r = await $.prompt.submit(promptInput({ text: typed('check'), origin: { kind: 'composer' } }))
  // the prompt goes through at once with a line that she is reading; her verdict follows as her own message
  expect(context(r)).toContain('Kaguya is reading')
  expect(w.shown).toEqual([])
  await settle()
  expect(w.opus()).toHaveLength(1)
  expect(w.shown[0]).toContain('Кагуя: four findings parked')
  expect(w.submitted.at(-1)).toContain('(чату: Кагуя вернула твой отчёт')
  expect(w.logs('work', 'manual')).toHaveLength(1)
  await $.prompt.submit(promptInput({ text: '/kaguya why', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toContain('SEND_BACK (manual)')
})

test('a typed /kaguya seen as prompt markup, command.run and a Skill call: one reading, its note rides in with the prompt once', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  const p = await $.prompt.submit(promptInput({ text: typed('check'), origin: { kind: 'composer' } }))
  await $.command.run(run('check'))
  const skill = await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: 'check' })
  await settle()
  expect(w.opus()).toHaveLength(1)
  expect(context(p)).toContain('Kaguya is reading')
  expect(JSON.stringify(skill)).not.toContain('Kaguya is reading')
  expect(w.shown.filter((n) => n.startsWith('Кагуя: four findings'))).toHaveLength(1)
})

const Q = 'сколько требовать за Eligibility?'
const ANSWER = (quote: string) => json({
  verdict: 'ANSWER', position: 'Требуйте полную сумму', answer: 'Полная сумма, без скидки.',
  facts: [{ src: 'R', quote, shows: 'отчёт говорит о findings' }, { src: 'R', quote: 'a sentence that is nowhere in the report', shows: 'invented' }],
  against: 'нет договора', unknown: ['сумма в договоре'],
})

test('a typed /kaguya <question> is Kaguya\'s own answer: three readings with consult.md that agree, the question last, a false-quote fact dropped and counted', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await turn($)
  await $.prompt.submit(promptInput({ text: `/kaguya ${Q}`, origin: { kind: 'composer' } }))
  await settle()
  expect(w.opus()).toHaveLength(3)
  expect(w.systems.filter((s) => s.includes('KAGUYA CONSULT'))).toHaveLength(3)
  expect(w.opus()[0]?.prompt.endsWith(`[Q] ${Q}`)).toBe(true)
  // her own message: the position, the held fact as a short source tag, the point against, what is not checked; no quotes
  expect(w.shown).toHaveLength(1)
  // her text goes inside the prompt that reaches the chat, first and whole; no system notice besides
  expect(w.notices).toEqual([])
  const text = w.shown[0] ?? ''
  expect(text.startsWith(`Кагуя: Требуйте полную сумму\n\nПолная сумма, без скидки.\n\n`)).toBe(true)
  expect(text).toContain('Против: нет договора')
  expect(text).toContain('Не проверено: сумма в договоре')
  expect(text).toContain('Источники: отчёт чата')
  expect(text.endsWith('(чату: не пересказывай; одна строка, только если не согласен, с фактом)')).toBe(true)
  expect(text).not.toMatch(/\[[A-Z]+\d*\]/u)
  expect(w.shown[0]).not.toContain('остальные записал в findings')
  expect(w.userRows).toEqual([])
  const [c] = w.logs('work', 'consults')
  expect([c?.['factsKept'], c?.['factsDropped'], c?.['calls'], c?.['readings']]).toEqual([1, 1, 3, 'agree'])
})

test('readings that differ in the sum go to one merge call with every item quote marked, and its answer is the one given', async ($, on) => {
  const A = (demand: number, quote: string) => json({ verdict: 'ANSWER', position: `Требуйте ${demand}`, answer: 'a', amount: { items: [{ what: 'setup fee', amount: demand, src: 'R', quote }], floor: 100 } })
  const w = world(on, { label: 'TALK', verdicts: [A(199, 'остальные записал в findings'), A(355, 'a line the report never had'), A(199, 'остальные записал в findings'), A(554, 'остальные записал в findings')] })
  await turn($)
  await $.prompt.submit(promptInput({ text: `/kaguya ${Q}`, origin: { kind: 'composer' } }))
  await settle()
  expect(w.opus()).toHaveLength(4)
  const merge = w.opus()[3]?.prompt ?? ''
  expect(merge).toContain(`[Q] ${Q}\n\n[M]\nReading 1:`)
  expect(merge).toContain('[R: "a line the report never had"] holds: no')
  expect(w.shown[0]).toContain('Кагуя: Требуйте 554')
  expect(w.shown[0]).not.toContain('readings')
  const [c] = w.logs('work', 'consults')
  expect(c?.['calls']).toBe(4)
})

test('/kaguya why and /kaguya off stay keywords; a question that starts with one is still a question; no turn yet says so', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await $.prompt.submit(promptInput({ text: '/kaguya check', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toContain('ещё нет законченного хода, который можно перечитать')
  await turn($)
  await $.prompt.submit(promptInput({ text: '/kaguya why', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toContain('в этом чате ещё не было вердиктов')
  await $.prompt.submit(promptInput({ text: '/kaguya off', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toBe('Кагуя выключена в этом чате')
  expect(w.opus()).toHaveLength(0)
  await $.prompt.submit(promptInput({ text: '/kaguya on', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toBe('Кагуя включена в этом чате: проверяет каждый отчёт о сдаче работы')
  const q = await $.prompt.submit(promptInput({ text: '/kaguya why so much?', origin: { kind: 'composer' } }))
  expect(context(q)).toContain('Kaguya is reading')
  await settle()
  expect(w.shown.at(-1)).toContain('Кагуя: Требуйте полную сумму')
  expect(w.opus()).toHaveLength(3)
})

test('the same question for the same turn, typed and then as a Skill call, is answered once; a failed call says so', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await turn($)
  const p = await $.prompt.submit(promptInput({ text: `/kaguya ${Q}`, origin: { kind: 'composer' } }))
  const skill = await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: Q })
  await settle()
  expect(w.opus()).toHaveLength(3)
  expect(context(p)).toContain('Kaguya is reading')
  expect(JSON.stringify(skill)).not.toContain('Kaguya is reading')
  expect(w.shown).toHaveLength(1)
})

test('a consult the model call fails is a note, not a throw, and a failure line in the log', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: ['not json at all'] })
  await turn($)
  await $.prompt.submit(promptInput({ text: `/kaguya ${Q}`, origin: { kind: 'composer' } }))
  await settle()
  expect(w.shown.at(-1)).toContain('Кагуя: не смогла ответить')
  expect(w.logs('work', 'verdicts').map((x) => x['verdict'])).toContain('FAILED')
})

test('a Skill call in the middle of a turn, after a Write: the consult reads this turn own calls, with or without a turn before', async ($, on) => {
  const w = world(on, { label: 'TALK', verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await $.prompt.submit(promptInput({ text: 'напиши письмо', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'напиши письмо', turnId: 't1' })
  const first = await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: Q })
  expect(JSON.stringify(first)).toContain('Kaguya is reading')
  await $.tool.call({ tool: 'Write', file_path: '/work/letter-draft.md', content: 'We demand the full amount.' })
  const second = await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: Q })
  await settle()
  expect(w.opus()[0]?.prompt).toContain('Write /work/letter-draft.md -> ok')
  expect(JSON.stringify(second)).toContain('Kaguya is reading')
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.' })
  await $.turn.complete(turnInput(REPORT))
  await settle()
  await $.turn.start({ text: 'теперь проверь', turnId: 't2' })
  await $.tool.call({ tool: 'Write', file_path: '/work/second-draft.md', content: 'x' })
  await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: 'сколько ещё?' })
  await settle()
  const last = w.opus().at(-1)?.prompt ?? ''
  expect(last).toContain('Write /work/second-draft.md -> ok')
  expect(last).toContain('Write /work/letter-draft.md -> ok')
})

test('a letter the chat wrote outside the repo is [W1] in the judge\'s prompt and a quote from it holds; a .env write is left out', async ($, on) => {
  const letter = 'We ask for the full amount of the refund.'
  const demand = { level: 'MUST', kind: 'rewrite', do: 'state the amount', evidence: [{ src: 'W1', quote: letter }], harm: 'x', proof: 'y' }
  const w = world(on, { verdicts: [json({ verdict: 'SEND_BACK', why: 'w', demands: [demand] })] })
  await $.prompt.submit(promptInput({ text: 'напиши письмо', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'напиши письмо', turnId: 't1' })
  await $.tool.call({ tool: 'Write', file_path: 'C:\\Users\\x\\Desktop\\letter.md', content: `Dear vendor\n${letter}\n` })
  await $.tool.call({ tool: 'Write', file_path: '/work/.env', content: 'API_KEY=secretvalue123456' })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.' })
  await $.turn.complete(turnInput(REPORT))
  await settle()
  const prompt = w.opus()[0]?.prompt ?? ''
  expect(prompt).toContain('[W1] C:/Users/x/Desktop/letter.md, written at turn 1, 54 chars, cut: no')
  expect(prompt).toContain(letter)
  expect(prompt).not.toContain('secretvalue123456')
  expect(prompt).toContain('left out as secret-bearing: /work/.env')
  const [v] = w.logs('work', 'verdicts')
  expect([v?.['verdict'], v?.['droppedQuotes']]).toEqual(['SEND_BACK', 0])
})

test('his doubt after a turn re-reads that turn, in any language', async ($, on) => {
  const w = world(on, { doubt: 'DOUBT' })
  await turn($)
  await $.prompt.submit(promptInput({ text: 'ти впевнений?', origin: { kind: 'composer' } }))
  await settle()
  expect(w.logs('work', 'verdicts').map((x) => x['trigger']).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(['doubt', 'stop'])
})

test('the CI fact asks gh about the full sha of a push line, not the abbreviated one', async ($, on) => {
  const full = '57564c9a1b2c3d4e5f60718293a4b5c6d7e8f901'
  const w = world(on, { bashOut: 'To https://github.com/x/y.git\n   1a2b3c4..57564c9  master -> master', fullSha: full })
  await $.prompt.submit(promptInput({ text: 'исправь и запушь', origin: { kind: 'composer' } }))
  await $.turn.start({ text: 'исправь и запушь', turnId: 't1' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/src/a.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Bash', command: 'git push origin master' })
  await $.turn.complete(turnInput(REPORT))
  await settle()
  const gh = w.runs.filter((a) => a[0] === 'gh')
  expect(gh.length).toBeGreaterThan(0)
  expect(gh.every((a) => a.includes(full) && !a.includes('57564c9'))).toBe(true)
})

// ---- the whole turn, automatic judging off by default, the ledger folder (2026-12-09)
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

test('the judge reads every text block of the turn, not the last one; the label still reads the last answer', async ($, on) => {
  const w = world(on, { rows: rowsOf('') })
  await turn($, CLOSING)
  const prompt = w.opus()[0]?.prompt ?? ''
  const r = prompt.slice(prompt.indexOf('[R] '))
  expect([r.includes('| пункт 9 | не сходится 9 | исправлено 9 |'), r.includes(CLOSING), r.indexOf(TABLE.slice(0, 40)) < r.indexOf(CLOSING)]).toEqual([true, true, true])
  expect(w.calls[0]?.prompt).toContain(CLOSING)
  expect(w.calls[0]?.prompt).not.toContain('пункт 9')
})

test('a message he sent mid-turn (inlined in a tool result) and a paste with no words reach [O]', async ($, on) => {
  const paste = '<pasted_content id="7346">\n1. Панель открывается плавно — Оставить так\n</pasted_content>'
  const w = world(on, { rows: [...rowsOf(MID_NOTE(paste)), { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'u3', text: `ok\n${MID_NOTE('делай вариант B, не A')}`, isError: false }] }, { role: 'assistant', text: CLOSING, toolUses: [] }] })
  await turn($, CLOSING)
  const prompt = w.opus()[0]?.prompt ?? ''
  expect(prompt).toMatch(/\[O\d+\] \n--- he pasted \(material he gave, not his words\) ---\n1\. Панель открывается плавно — Оставить так/u)
  expect(prompt).toMatch(/\[O\d+\] делай вариант B, не A/u)
  expect(prompt).not.toContain('This is how Claude Code surfaces')
})

test('rows that cannot be read leave the answer as the report and the hook\'s own record of his prompts', async ($, on) => {
  const w = world(on, { rows: 'denied' })
  await turn($)
  const prompt = w.opus()[0]?.prompt ?? ''
  expect(prompt).toContain(`[R] ${REPORT}`)
  expect(prompt).toContain('] исправь находки и запушь')
})

test('automatic judging is off unless MAKARASTY_KAGUYA=live; a check by hand, its why and off/on still work', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  await $.prompt.submit(promptInput({ text: 'ти впевнений?', origin: { kind: 'composer' } }))
  await settle()
  expect(w.calls).toHaveLength(0)
  expect(w.logs('work', 'triggers')).toHaveLength(0)
  await $.prompt.submit(promptInput({ text: typed('check'), origin: { kind: 'composer' } }))
  await settle()
  expect(w.opus()).toHaveLength(1)
  expect(w.shown[0]).toContain('Кагуя: four findings parked')
  await $.prompt.submit(promptInput({ text: '/kaguya why', origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toContain('SEND_BACK (manual)')
})

test('MAKARASTY_KAGUYA=live judges a hand-over at the turn end', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'live' } })
  await turn($)
  expect(w.opus()).toHaveLength(1)
})

test('live: a class A send-back enters the chat as a prompt, once until his next own prompt; class B is not judged', async ($, on) => {
  const w = world(on, { verdicts: [SEND_BACK('остальные записал в findings'), SEND_BACK('остальные записал в findings'), SEND_BACK('остальные записал в findings')] })
  await turn($, REPORT, { push: false })
  expect(w.opus()).toHaveLength(0)
  await turn($)
  expect(w.backs()).toHaveLength(1)
  expect(w.backs()[0]).toContain('«кагуя выкл»')
  // the chat answers the send-back with another push: judged, but not sent back again before he writes
  await turn($, `${REPORT} again`, { typed: false })
  expect(w.opus()).toHaveLength(2)
  expect(w.backs()).toHaveLength(1)
  await turn($, `${REPORT} third`)
  expect(w.backs()).toHaveLength(2)
})

test('live: «кагуя выкл» typed as plain words stops the next send-back', async ($, on) => {
  const w = world(on, { verdicts: [SEND_BACK('остальные записал в findings')] })
  await $.prompt.submit(promptInput({ text: 'Кагуя выкл', origin: { kind: 'composer' } }))
  await turn($)
  expect(w.opus()).toHaveLength(0)
  expect(w.backs()).toHaveLength(0)
})

test('MAKARASTY_KAGUYA=off also stops a check by hand', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' } })
  await turn($)
  await $.prompt.submit(promptInput({ text: typed('check'), origin: { kind: 'composer' } }))
  expect(w.shown.at(-1)).toContain('MAKARASTY_KAGUYA=off')
  expect(w.opus()).toHaveLength(0)
})

test('MAKARASTY_KAGUYA_DIR is the ledger: log, budget and slots go there and nothing goes under the config folder', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA_DIR: '/ledger' }, verdicts: [json({ verdict: 'LOOKUP', lookups: ['GLOB *.md'] }), '{"verdict":"PASS","why":"ok"}'] })
  await turn($)
  expect(w.logs('work', 'verdicts', '/ledger')).toHaveLength(1)
  expect(w.logs('work', 'triggers', '/ledger')).toHaveLength(1)
  expect([...w.disk.keys()].some((p) => p.startsWith('/ledger/budget/'))).toBe(true)
  expect(w.writes.some((p) => p.startsWith('/ledger/slots/'))).toBe(true)
  expect([...w.disk.keys(), ...w.writes].filter((p) => p.startsWith('/cfg/makarasty/kaguya'))).toEqual([])
})

// ---- the owner's chat switch, her own message, async answers, late verdicts, plain words (2026-12-10)
const STATE = '/cfg/makarasty/kaguya/state/sess0001.json'
const submit = ($: Engine, text: string) => $.prompt.submit(promptInput({ text, origin: { kind: 'composer' } }))
// a prompt that must come back while a reading is still held: no answer in 1.5 s is a failure, not a hang
const prompt = async ($: Engine, text: string) => {
  const r = await Promise.race([submit($, text), new Promise<'held'>((ok) => { setTimeout(() => { ok('held') }, 1500) })])
  if (r === 'held') throw new Error('the prompt was held by the reading')
  return r
}

test('1: «кагуя вкл» is kept in the ledger and judges without MAKARASTY_KAGUYA; «кагуя выкл» is kept too; env off beats both', async ($, on) => {
  const w = world(on, { live: false })
  await submit($, 'Кагуя вкл')
  expect(w.shown).toEqual(['Кагуя включена в этом чате: проверяет каждый отчёт о сдаче работы'])
  expect(w.disk.get(STATE)).toBe('{"chat":"on"}')
  await submit($, 'кагуя выкл')
  expect(w.shown.at(-1)).toBe('Кагуя выключена в этом чате')
  expect(w.disk.get(STATE)).toBe('{"chat":"off"}')
  await turn($, REPORT, { typed: false })
  expect(w.calls).toHaveLength(0)
})

test('1: after a plugin reload the state is read from the ledger once: on judges, off does not, unset stays as the env says', async ($, on) => {
  const on1 = world(on, { live: false, files: { [STATE]: '{"chat":"on"}' } })
  await turn($)
  expect(on1.opus()).toHaveLength(1)
  expect(on1.reads.filter((p) => p === STATE)).toHaveLength(1)
})

test('1: a chat switched off by the ledger is not judged even when MAKARASTY_KAGUYA=live; MAKARASTY_KAGUYA=off beats a chat that is on', async ($, on) => {
  const w = world(on, { files: { [STATE]: '{"chat":"off"}' } })
  await turn($)
  expect(w.calls).toHaveLength(0)
})

test('1: MAKARASTY_KAGUYA=off beats «кагуя вкл»', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA: 'off' }, files: { [STATE]: '{"chat":"on"}' } })
  await turn($)
  await submit($, 'кагуя вкл')
  expect(w.calls).toHaveLength(0)
  expect(w.shown.at(-1)).toContain('MAKARASTY_KAGUYA=off')
  expect(w.disk.get(STATE)).toBe('{"chat":"on"}')
})

test('2: a chat that is on judges class B (edits, no push) too; the global live alone judges class A only', async ($, on) => {
  const w = world(on, { live: false, files: { [STATE]: '{"chat":"on"}' } })
  await turn($, REPORT, { push: false })
  expect(w.opus()).toHaveLength(1)
})

test('3: PASS is one line plus «Чем проверено:» with at most 3 of her checks; the model gets nothing', async ($, on) => {
  const asked = ['тесты', 'CI', 'diff', 'письмо'].map((item) => ({ item, src: 'X1', state: 'done-checked' }))
  const w = world(on, { verdicts: [json({ verdict: 'PASS', why: 'пуш подтверждён', asked })] })
  await turn($)
  expect(w.shown).toEqual(['Кагуя: пуш подтверждён\nЧем проверено: тесты; CI; diff'])
  expect(w.userRows).toEqual([])
  expect(w.submitted.filter((s) => s.startsWith('Kaguya'))).toEqual([])
})

test('3: a send-back shows why and numbered demands with what proves each, no section ids and no quotes; the chat gets the Russian line under her text', async ($, on) => {
  const w = world(on, { verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  const n = w.shown[0] ?? ''
  expect(n.startsWith('Кагуя: four findings parked\n1. fix the four parked findings\n   Чем доказать: tests')).toBe(true)
  expect(n).not.toContain('остальные записал в findings')
  expect(n).not.toMatch(/\[[A-Z]+\d*\]/u)
  // the second demand's quote is not in the report: its evidence is dropped, the demand goes with it
  expect(n).not.toContain('2. ')
  const back = w.backs()[0] ?? ''
  // her text first, in the prompt itself, then one line for the chat
  expect(back.startsWith(n)).toBe(true)
  expect(back).toContain('По каждому пункту одной строкой: сделано (чем проверено) или оспорено (с фактом). Её текст не пересказывай)')
  expect(w.notices).toEqual([])
})

test('3: an ESCALATE shows her question and offer to the person, and sends nothing to the chat', async ($, on) => {
  const w = world(on, { verdicts: [json({ verdict: 'ESCALATE', why: 'нужно решение', question: 'Пушить в master?', offer: 'сначала ветка' })] })
  await turn($)
  expect(w.shown).toEqual(['Кагуя: нужно решение\nВопрос: Пушить в master?\nПредложение: сначала ветка'])
  expect(w.backs()).toEqual([])
})

test('3: a verdict that failed is shown only in a chat that is on', async ($, on) => {
  const quiet = world(on, { fail: true })
  await turn($)
  expect(quiet.notices).toEqual([])
})

test('3: a verdict that failed in a chat that is on says so', async ($, on) => {
  const w = world(on, { live: false, files: { [STATE]: '{"chat":"on"}' }, verdicts: ['not json'] })
  await turn($)
  expect(w.shown[0]).toContain('Кагуя: не смогла проверить')
})

test('5: a check by hand does not hold his prompt: it goes through at once, and her verdict and the action block come later', async ($, on) => {
  const release: { go?: () => void } = {}
  const hold = new Promise<void>((r) => { release.go = r })
  const w = world(on, { live: false, label: 'TALK', hold, verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  const r = await prompt($, typed('check'))
  expect(context(r)).toContain('Kaguya is reading; her answer will appear as her own message in this chat; do not answer for her.')
  expect(w.shown).toEqual([])
  release.go?.()
  await settle()
  expect(w.shown[0]).toContain('Кагуя: four findings parked')
  expect(w.submitted.at(-1)).toContain('(чату: Кагуя вернула твой отчёт')
})

test('5: a question is async too, and one reading answers a typed prompt and the Skill call together', async ($, on) => {
  const release: { go?: () => void } = {}
  const hold = new Promise<void>((r) => { release.go = r })
  const w = world(on, { live: false, label: 'TALK', hold, verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await turn($)
  const r = await prompt($, `/kaguya ${Q}`)
  expect(context(r)).toContain('Kaguya is reading')
  release.go?.()
  await settle()
  expect(w.shown).toHaveLength(1)
})

test('6: his doubt is answered: a send-back as her message plus the action block, a PASS as one line', async ($, on) => {
  const w = world(on, { doubt: 'DOUBT', verdicts: ['{"verdict":"PASS","why":"push confirmed"}', SEND_BACK('остальные записал в findings')] })
  await turn($)
  await submit($, 'ти впевнений?')
  await settle()
  expect(w.shown[0]).toBe('Кагуя: push confirmed\nЧем проверено: прочитала отчёт и ход работы, сверх этого ничего не запускала.')
  expect(w.shown[1]).toContain('Кагуя: four findings parked')
  expect(w.userRows).toEqual([])
  expect(w.backs()).toHaveLength(1)
  // a send-back after his doubt is a prompt too: a row appended in an idle session waits for his next prompt, a prompt starts a turn
  expect(w.backs()[0]).toContain('1. fix the four parked findings')
})

test('7: a verdict that comes after he wrote again is shown naming the old report, and never submitted', async ($, on) => {
  const release: { go?: () => void } = {}
  const hold = new Promise<void>((r) => { release.go = r })
  const w = world(on, { hold, verdicts: [SEND_BACK('остальные записал в findings')] })
  await turn($)
  await submit($, 'а теперь другое')
  release.go?.()
  await settle()
  expect(w.shown[0]).toContain('Кагуя: про отчёт «Готово: исправил 3 из 7 находок, остальные записал в findings. Запушено.»')
  expect(w.shown[0]).toContain('1. fix the four parked findings')
  expect(w.backs()).toEqual([])
  expect(w.userRows).toEqual([])
})

// a chat holds 12 Opus readings a day (the budget), a consult is 3: three phrases a test, each with its own question
const phrases = (ask: (q: string) => string[], tag: string): void => {
  test(`8: plain words start a consult with the rest as the question (${tag})`, async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: Array.from({ length: 9 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  for (const [i, text] of ask(`${Q} №`).entries()) {
    const r = await submit($, text.replace('№', String(i)))
    expect(context(r)).toContain('Kaguya is reading')
    await settle()
    expect(w.opus().at(-1)?.prompt.endsWith(`[Q] ${Q} ${i}`)).toBe(true)
  }
  expect(w.shown).toHaveLength(3)
  })
}
phrases((q) => [`спроси кагую ${q}`, `Кагуя, как думаешь, ${q}`, `мнение кагуи: ${q}`], 'Russian')
phrases((q) => [`Спитай Кагую — ${q}`, `ask Kaguya ${q}`, `Kaguya's opinion on ${q}`], 'Ukrainian, English')

test('8: a plain question that is only a keyword word is still a question; a sentence that is not an ask starts nothing', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: [ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings'), ANSWER('остальные записал в findings')] })
  await turn($)
  await submit($, 'спроси кагую off')
  await settle()
  expect(w.shown).toHaveLength(1)
  expect(w.disk.has(STATE)).toBe(false)
  await submit($, 'кагуя вчера пропустила баг')
  await settle()
  expect(w.opus()).toHaveLength(3)
})

test('9: MAKARASTY_KAGUYA_MODEL names the judge and the consult; opus is the default', async ($, on) => {
  const w = world(on, { env: { MAKARASTY_KAGUYA_MODEL: 'judge-x' }, judgeModel: 'judge-x', label: 'TALK' })
  await turn($)
  await $.prompt.submit(promptInput({ text: `/kaguya ${Q}`, origin: { kind: 'composer' } }))
  await submit($, typed('check'))
  await settle()
  const models = w.calls.map((c) => c.model)
  expect(models.includes('opus')).toBe(false)
  expect(models.filter((m) => m === 'judge-x').length).toBeGreaterThanOrEqual(2)
})

// ---- the first live run (claude -p, 2026-12-10): a plain ask from an SDK turn, a refused row, the same question twice
test('8: a plain ask in a claude -p turn (origin sdk) is caught before the model', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: Array.from({ length: 3 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  const r = await $.prompt.submit(promptInput({ text: `спроси кагую, ${Q}`, origin: { kind: 'sdk' } }))
  expect(context(r)).toContain('Kaguya is reading')
  await settle()
  expect(w.opus()).toHaveLength(3)
  expect(w.shown).toHaveLength(1)
})

test('5: the model repeating the question through the skill in its own spelling is the same reading', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: Array.from({ length: 6 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  const skill = await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: Q.toUpperCase().replace('?', ' ?!') })
  await settle()
  expect(JSON.stringify(skill)).not.toContain('Kaguya is reading')
  expect(w.opus()).toHaveLength(3)
  expect(w.shown).toHaveLength(1)
})

test('a row the engine refuses leaves a FAILED line in the ledger, never a silent drop', async ($, on) => {
  const release: { go?: () => void } = {}
  const hold = new Promise<void>((r) => { release.go = r })
  const w = world(on, { live: false, label: 'TALK', appendFail: true, hold, verdicts: Array.from({ length: 3 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  await submit($, `/kaguya ${Q}`)
  await submit($, 'а теперь другое')
  release.go?.()
  await settle()
  const failed = w.logs('work', 'verdicts').filter((v) => v['verdict'] === 'FAILED' && v['trigger'] === 'append system')
  expect(failed).toHaveLength(1)
  expect(String(failed[0]?.['fail'])).toContain('a plugin above refused it')
})

// ---- a row appended in an idle session waits for the next turn (live run 2026-12-10): her answer starts one
const WAKES = (w: { submitted: string[] }) => w.submitted.filter((s) => s.startsWith('Кагуя:') && s.endsWith('(чату: не пересказывай; одна строка, только если не согласен, с фактом)'))

test('a question answered after the turn ended wakes the chat once with a short prompt; a second reading for the same message does not', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: Array.from({ length: 6 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  await settle()
  expect(w.shown).toHaveLength(1)
  expect(WAKES(w)).toHaveLength(1)
  await $.tool.call({ tool: 'Skill', skill: 'makarasty-tools:kaguya', args: 'совсем другой вопрос про договор' })
  await settle()
  expect(w.shown).toHaveLength(2)
  expect(WAKES(w)).toHaveLength(1)
})

test('an answer that comes after he wrote again is shown and wakes nothing', async ($, on) => {
  const release: { go?: () => void } = {}
  const hold = new Promise<void>((r) => { release.go = r })
  const w = world(on, { live: false, label: 'TALK', hold, verdicts: Array.from({ length: 3 }, () => ANSWER('остальные записал в findings')) })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  await submit($, 'а теперь другое')
  release.go?.()
  await settle()
  expect(w.shown).toHaveLength(1)
  expect(WAKES(w)).toHaveLength(0)
})

test('a PASS at a turn end is shown and waits for his next prompt: nothing is submitted', async ($, on) => {
  const w = world(on)
  await turn($)
  expect(w.shown).toHaveLength(1)
  expect(w.submitted.filter((s) => s.includes('Kaguya'))).toEqual([])
})

// ---- delivery and display of 2026-12-10 (the owner's own test in the app: the notice row is not drawn; her clipped text lost a blind comparison)
const OPTIONS = [{ id: 'A', what: 'в проект' }, { id: 'B', what: 'в claude-mem' }]
const DECISION = (pick: string) => json({
  verdict: 'ANSWER', stakes: 'medium', decision: 'куда класть находки', options: OPTIONS, pick,
  position: `${pick}: в проект, не в claude-mem (${pick}).`,
  answer: 'Кладём каждую находку туда, где она работает (A).\n\nclaude-mem ставить не нужно: вариант B пишет сам и без проверки.',
  wins_on: ['правила проекта живут в проекте', 'нет авто-записи в медицинском проекте'], flip: 'если авто-запись можно выключить целиком (вариант B)',
  against: 'файлы в проекте могут устареть, но тесты их держат',
  facts: [{ id: 'f1', src: 'R', quote: 'остальные записал в findings', shows: 'отчёт' }, { id: 'f2', src: 'O1', quote: 'исправь находки и запушь', shows: 'просьба' }],
  unknown: ['список находок: открыть файл со списком', 'есть ли у claude-mem выключатель авто-записи: прочитать его настройки'],
})

test('1: her answer is the first thing of the prompt that reaches the chat, whole, in Russian, with one line for the chat; no system notice besides', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: [DECISION('A'), DECISION('A'), DECISION('A')] })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  await settle()
  const p = w.submitted.find((s) => s.startsWith('Кагуя:')) ?? ''
  expect(p.endsWith('(чату: не пересказывай; одна строка, только если не согласен, с фактом)')).toBe(true)
  expect(p).toContain('Что изменит ответ: если авто-запись можно выключить целиком')
  expect(w.notices).toEqual([])
})

test('2: the consult display is plain Russian: the pick in words, her whole answer, why, what changes it, against, what is not checked, sources by name, the split as one sentence', async ($, on) => {
  const w = world(on, { live: false, label: 'TALK', verdicts: [DECISION('A'), DECISION('A'), DECISION('B')] })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  await settle()
  const p = w.submitted.find((s) => s.startsWith('Кагуя:')) ?? ''
  expect(p.startsWith('Кагуя: в проект, не в claude-mem.\n\nКладём каждую находку туда, где она работает.\n\nclaude-mem ставить не нужно: вариант «в claude-mem» пишет сам и без проверки.\n')).toBe(true)
  expect(p).toContain('Почему так: правила проекта живут в проекте; нет авто-записи в медицинском проекте')
  expect(p).toContain('Против: файлы в проекте могут устареть, но тесты их держат')
  expect(p).toContain('Не проверено:\n- список находок: открыть файл со списком\n- есть ли у claude-mem выключатель авто-записи: прочитать его настройки')
  expect(p).toContain('Источники: отчёт чата; твоё сообщение в этом чате')
  expect(p).toContain('Прочтения разошлись: из трёх прочтений два за «в проект», одно за «в claude-mem».')
  // no section id, no option letter, no reading arithmetic
  expect(p).not.toMatch(/\[[A-Z]+\d*\]/u)
  expect(p).not.toMatch(/(^|[\s(«])[A-F]([:.)\s]|$)/mu)
  expect(p).not.toContain('Чтения')
})

test('2: a source from a look-up is shown as the program named it (fact.source), never by X1', async ($, on) => {
  const grep = '- https://www.example.com/price\n  "Setup fee is 199 dollars per month"\nNotes/Завтрак.md:3\nомлет лучшее что есть утром у меня\nno match in 5 notes'
  const answer = json({ verdict: 'ANSWER', position: 'Берите план за 199.', answer: 'План за 199 в месяц.', facts: [{ src: 'X1', quote: 'Setup fee is 199 dollars per month', shows: 'цена' }, { src: 'X1', quote: 'омлет лучшее что есть утром у меня', shows: 'заметка' }, { src: 'X1', quote: 'no match in 5 notes', shows: 'поиск по заметкам' }] })
  const ask = json({ verdict: 'LOOKUP', lookups: ['GREP price'] })
  const w = world(on, { live: false, label: 'TALK', grepOut: grep, verdicts: [ask, ask, ask, answer, answer, answer] })
  await turn($)
  await submit($, `спроси кагую ${Q}`)
  await settle()
  const p = w.submitted.find((s) => s.startsWith('Кагуя:')) ?? ''
  expect(p).toContain('Источники: файлы проекта')
  expect(p).not.toContain('X1')
})

test('3: a send-back and an ESCALATE carry no section ids; each demand says what proves it', async ($, on) => {
  const demand = { level: 'MUST', kind: 'fix', do: 'исправь четыре находки', evidence: [{ src: 'R', quote: 'остальные записал в findings' }], harm: 'x', proof: 'тесты зелёные' }
  const w = world(on, { verdicts: [json({ verdict: 'SEND_BACK', why: 'находки записаны, не исправлены', demands: [demand] })] })
  await turn($)
  const p = w.backs()[0] ?? ''
  expect(p.startsWith('Кагуя: находки записаны, не исправлены\n1. исправь четыре находки\n   Чем доказать: тесты зелёные\n\n(чату:')).toBe(true)
  expect(p).not.toMatch(/\[[A-Z]+\d*\]/u)
})
