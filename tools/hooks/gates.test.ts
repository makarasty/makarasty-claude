import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { PROFILE_MAX, afterCompact, asking, claims, comments, asksForHandoff, delivery, economy, findings, findingsAt, habits, levelFor, literal, parallel, plans, reminder, standingRelaunch } from './gates.ts'
import { must } from './narrow.mts'
import { parsed } from './test-events.ts'

const entry = { kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false }
const DAY = 86400000
// The engine resolves a path before the bottom sees it (on Windows `/cfg` becomes `C:\cfg`): compare the plain form.
const plain = (p: string): string => p.replace(/^[A-Za-z]:/u, '').replaceAll('\\', '/')

// The world beneath the gates: the notify folder, the engine's context size, the level file, a fleet record, and every
// node start recorded.
type World = {
  markers?: string[] | 'missing'
  tokens?: number
  level?: string
  fleet?: string
  fleetAge?: number
  runAge?: number // how long ago the run's own folder (or its tasks/claimed) was touched; default: long ago
  hold?: string
  holdIndex?: string
  holdAge?: number
  env?: Record<string, string>
  run?: 'hang' | 'fail'
  exists?: string
  profile?: string
  answers?: string
}
function world(on: On, o: World = {}) {
  const writes: Record<string, string> = {}
  const lists: string[] = []
  const runs: { argv: readonly string[]; stdin?: string | undefined; timeoutMs?: number | undefined }[] = []
  let says = ''
  // The engine's own end of each classic chain: no settings hook, nothing to say.
  for (const ev of ['Stop', 'StopFailure', 'Notification', 'UserPromptSubmit', 'SessionStart', 'SessionEnd', 'SubagentStart'] as const) on(`classic.${ev}`, () => ({}))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  const clock = mock.clock(on, { now: 10 * DAY })
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000000, ...(o.tokens === undefined ? {} : { tokens: o.tokens }) }, rateLimits: [] } }))
  on('fs.read', (_$, e) => {
    if (plain(e.path) === '/cfg/makarasty/context/s1' && o.level !== undefined) return { value: o.level }
    if (plain(e.path) === '/cfg/makarasty/fleet-sessions/s1' && o.fleet !== undefined) return { value: `${o.fleet}\nmore` }
    if (plain(e.path) === '/cfg/makarasty/hold/s1.md' && o.hold !== undefined) return { value: o.hold }
    if (plain(e.path) === '/cfg/makarasty/hold/s1/index.md' && o.holdIndex !== undefined) return { value: o.holdIndex }
    if (plain(e.path) === '/cfg/makarasty/profile.md' && o.profile !== undefined) return { value: o.profile }
    if (plain(e.path) === '/cfg/makarasty/answers.md' && o.answers !== undefined) return { value: o.answers }
    return { deny: 'ENOENT' }
  })
  on('fs.stat', (_$, e) => {
    if (plain(e.path) === '/cfg/makarasty/hold/s1.md' && o.hold !== undefined) return { value: { ...entry, mtimeMs: 10 * DAY - (o.holdAge ?? 1000) } }
    if (plain(e.path) === '/cfg/makarasty/hold/s1/index.md' && o.holdIndex !== undefined) return { value: { ...entry, mtimeMs: 10 * DAY - (o.holdAge ?? 1000) } }
    if (plain(e.path) === '/cfg/makarasty/fleet-sessions/s1') return { value: { ...entry, mtimeMs: 10 * DAY - (o.fleetAge ?? 1000) } }
    if (plain(e.path) === o.fleet) return { value: { ...entry, kind: 'dir' as const, mtimeMs: o.runAge === undefined ? 0 : 10 * DAY - o.runAge } }
    if (o.runAge !== undefined && plain(e.path) === `${o.fleet}/tasks/claimed`) return { value: { ...entry, kind: 'dir' as const, mtimeMs: 10 * DAY - o.runAge } }
    return { deny: 'ENOENT' }
  })
  // lists: every marker path asked about; a marker is notify/<name>.json for each name in o.markers.
  on('fs.exists', (_$, e) => {
    const p = plain(e.path)
    if (p.includes('/makarasty/notify/')) { lists.push(p); return { value: Array.isArray(o.markers) && o.markers.some(n => p.endsWith(`/notify/${n}`)) } }
    return { value: p === o.exists }
  })
  on('fs.write', (_$, e) => { writes[plain(e.path)] = e.text; return { value: undefined } })
  on('process.run', async (_$, e) => {
    runs.push({ argv: e.argv, stdin: e.init?.stdin, timeoutMs: e.init?.timeoutMs })
    if (o.run === 'hang') return new Promise(() => {}) // never answers
    if (o.run === 'fail') return { deny: 'spawn node ENOENT' }
    return { value: { exitCode: 0, stdout: says, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { writes, lists, runs, clock, say: (s: string) => { says = s }, events: () => runs.map(r => parsed(r.stdin ?? '{}')['hook_event_name']) }
}
const prompt = (text = 'go on') => ({ prompt: text, session_id: 's1', transcript_path: '/t.jsonl' })

// ---- pure parts ----

test('levels: the threshold, then every step, once each; a drop re-arms', () => {
  expect(levelFor(699999, 700000, 150000, 0)).toBe(0)
  expect(levelFor(700000, 700000, 150000, 0)).toBe(700000)
  expect(levelFor(840000, 700000, 150000, 700000)).toBe(0)
  expect(levelFor(850000, 700000, 150000, 700000)).toBe(850000)
  expect(levelFor(1000000, 700000, 150000, 700000)).toBe(1000000)
  // after a /compact left 100k and the chat grew back to 720k, the old level 1000000 no longer holds it back
  expect(levelFor(720000, 700000, 150000, 1000000)).toBe(700000)
})

test('a prompt that asks for the handoff is recognised; one that only mentions it is not', () => {
  for (const p of ['/handoff', '/makarasty-tools:handoff now', 'do a handoff', 'сделай хенд-офф', 'handoff', 'handoff!',
    'хэндофф', 'Сделай хэндофф', 'хендоф', 'хэндоф', 'hand off', 'do a hand off', 'сделай хэнд-офф'])
    expect(asksForHandoff(p)).toBe(true)
  for (const p of ['fix the handoff reminder text in context.mts', 'why does the handoff hook fire twice'])
    expect(asksForHandoff(p)).toBe(false)
})

test('the texts are the ones context.mts printed', () => {
  expect(reminder(724400)).toMatch(/^This chat's context is at 724k tokens\. Answer the person's message as usual;/u)
  expect(reminder(724400)).toMatch(/Do not offer or run a handoff unasked\.$/u)
  expect(afterCompact('/x/t.jsonl')).toContain('still on disk, one JSON object per line: /x/t.jsonl.')
})

// ---- notify ----

test('nothing armed: no node is started on any notify event, in his own titled desktop chat too', async ($, on) => {
  const w = world(on, { markers: ['readme.txt'], env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_me' } })
  on('tool.call', (_$, e) => (e.tool === 'mcp__ccd_session_mgmt__get_session' ? { result: JSON.stringify({ sessionId: 'local_me', title: 'Rules: x' }) } : { result: 'ok' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  await $.turn.start({ text: 'Да, пушь', turnId: 't1' })
  for (let i = 0; i < 300; i++) await Promise.resolve()
  const s = { session_id: 's1' }
  await $.classic.UserPromptSubmit({ prompt: 'hi', ...s })
  await $.classic.Stop({ stop_hook_active: false, ...s })
  await $.classic.StopFailure({ error: 'rate_limit', ...s })
  await $.classic.Notification({ notification_type: 'permission_prompt', message: 'm', ...s })
  await $.classic.SessionStart({ source: 'resume', ...s })
  await $.classic.SessionEnd({ reason: 'clear', ...s })
  expect(w.runs).toEqual([])
  expect(w.lists[0]).toBe('/cfg/makarasty/notify/s1.json')
})

test("another chat's marker does not start node here: only this session's own marker arms it", async ($, on) => {
  const w = world(on, { markers: ['other.json'] })
  const s = { session_id: 's1' }
  await $.classic.UserPromptSubmit({ prompt: 'hi', ...s })
  await $.classic.Stop({ stop_hook_active: false, ...s })
  await $.classic.SessionStart({ source: 'resume', ...s })
  await $.classic.SessionEnd({ reason: 'clear', ...s })
  expect(w.runs).toEqual([])
})

test('a path-like session id never reaches the folder', async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  await $.classic.Stop({ stop_hook_active: false, session_id: '../x' })
  expect(w.runs).toEqual([])
  expect(w.lists).toEqual([])
})

test('no notify folder at all is not armed and not an error', async ($, on) => {
  const w = world(on, { markers: 'missing' })
  await $.classic.UserPromptSubmit({ prompt: 'hi', session_id: 's1' })
  expect(w.runs).toEqual([])
})

test('armed: the payload reaches notify.mts as the command hook got it, on stdin', async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  await $.classic.UserPromptSubmit({ prompt: 'go', session_id: 's1' })
  expect(w.runs).toHaveLength(1)
  expect(must(w.runs[0]).argv[0]).toBe('node')
  expect(must(w.runs[0]).argv[1]).toMatch(/[\\/]hooks[\\/]notify\.mts$/u)
  expect(parsed(must(must(w.runs[0]).stdin))).toMatchObject({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'go' })
  expect(must(w.runs[0]).timeoutMs).toBe(5000)
})

test("armed: the chat's account uuid rides with the payload so notify.mts can name the account; with none, the payload is as it came", async ($, on) => {
  const w = world(on, { markers: ['s1.json'], env: { CLAUDE_CODE_ACCOUNT_UUID: 'acc-uuid' } })
  await $.classic.UserPromptSubmit({ prompt: 'go', session_id: 's1' })
  expect(parsed(must(must(w.runs[0]).stdin))).toMatchObject({ session_id: 's1', prompt: 'go', account_uuid: 'acc-uuid' })
})

test('armed, no account in the chat env: the payload goes to notify.mts without an account', async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  await $.classic.UserPromptSubmit({ prompt: 'go', session_id: 's1' })
  expect(JSON.stringify(parsed(must(must(w.runs[0]).stdin)))).not.toContain('account_uuid')
})

test('Stop, StopFailure and the needs-you Notifications start it; other notifications do not', async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  await $.classic.Stop({ stop_hook_active: false, session_id: 's1' })
  await $.classic.StopFailure({ error: 'rate_limit', session_id: 's1' })
  await $.classic.Notification({ notification_type: 'permission_prompt', message: 'm', session_id: 's1' })
  await $.classic.Notification({ notification_type: 'idle_prompt', message: 'm', session_id: 's1' })
  await $.classic.Notification({ notification_type: 'agent_needs_input', message: 'm', session_id: 's1' })
  await $.classic.Notification({ notification_type: 'elicitation_dialog', message: 'm', session_id: 's1' })
  await $.classic.Notification({ notification_type: 'elicitation_url_dialog', message: 'm', session_id: 's1' })
  expect(w.events()).toEqual(['Stop', 'StopFailure', 'Notification', 'Notification', 'Notification', 'Notification'])
  expect(w.runs.every(r => r.timeoutMs === 20000)).toBe(true)
})

test('a Stop does not wait for notify.mts', async ($, on) => {
  const w = world(on, { markers: ['s1.json'], run: 'hang' })
  await $.classic.Stop({ stop_hook_active: false, session_id: 's1' })
  expect(w.runs).toHaveLength(1)
})

test('a notify.mts that cannot run does not fail the turn', async ($, on) => {
  const w = world(on, { markers: ['s1.json'], run: 'fail' })
  await $.classic.StopFailure({ error: 'rate_limit', session_id: 's1' })
  await $.classic.UserPromptSubmit({ prompt: 'hi', session_id: 's1' })
  expect(w.runs).toHaveLength(2)
})

test("SessionStart resume hands notify.mts's note to the chat; other sources and unarmed say nothing", async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  w.say('A phone notification is armed for this chat.\n')
  const r = await $.classic.SessionStart({ source: 'resume', session_id: 's1' })
  expect(r.additionalContext).toEqual(['A phone notification is armed for this chat.', economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
  const n = w.runs.length
  expect((await $.classic.SessionStart({ source: 'startup', session_id: 's1' })).additionalContext).toEqual([economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
  // stale-links.ts may start its daily links.mts rebuild at a startup: not notify's run.
  expect(w.runs.filter(run => !run.argv.join(' ').includes('links.mts')).length).toBe(n)
  w.say('')
  expect((await $.classic.SessionStart({ source: 'resume', session_id: 's1' })).additionalContext).toEqual([economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
})

test('SessionEnd runs it for /clear only', async ($, on) => {
  const w = world(on, { markers: ['s1.json'] })
  await $.classic.SessionEnd({ reason: 'prompt_input_exit', session_id: 's1' })
  expect(w.runs).toEqual([])
  await $.classic.SessionEnd({ reason: 'clear', session_id: 's1' })
  expect(w.runs).toHaveLength(1)
  expect(must(w.runs[0]).timeoutMs).toBe(5000)
})

test('SessionEnd writes the ended marker except for /clear, which still reaches notify', async ($, on) => {
  const w = world(on, { markers: ['s1.json', 's2.json'] })
  await $.classic.SessionEnd({ reason: 'prompt_input_exit', session_id: 's1' })
  expect(w.writes['/cfg/makarasty/ended/s1']).toBe(new Date(10 * DAY).toISOString())
  expect(w.runs).toEqual([])
  await $.classic.SessionEnd({ reason: 'clear', session_id: 's2' })
  expect(w.writes['/cfg/makarasty/ended/s2']).toBeUndefined() // /clear: the process lives on under the old id
  expect(w.runs).toHaveLength(1)
})

test('without CLAUDE_CONFIG_DIR it looks in ~/.claude, USERPROFILE first, then HOME', async ($, on) => {
  const w = world(on, { markers: 'missing', env: { CLAUDE_CONFIG_DIR: '', USERPROFILE: 'C:/Users/me', HOME: '/c/Users/me' } })
  await $.classic.UserPromptSubmit({ prompt: 'hi', session_id: 's1' })
  expect(w.lists).toEqual(['/Users/me/.claude/makarasty/notify/s1.json', '/c/Users/me/.claude/makarasty/notify/s1.json'])
})

test('with CLAUDE_CONFIG_DIR set, only that folder is looked at, not the home one', async ($, on) => {
  const w = world(on, { markers: 'missing', env: { CLAUDE_CONFIG_DIR: '/other', USERPROFILE: 'C:/Users/me', HOME: '/c/Users/me' } })
  await $.classic.UserPromptSubmit({ prompt: 'hi', session_id: 's1' })
  expect(w.lists).toEqual(['/other/makarasty/notify/s1.json'])
  expect(w.runs).toEqual([])
})

test('with no config dir, USERPROFILE and HOME, nothing is written under the drive root', async ($, on) => {
  const w = world(on, { markers: 'missing', tokens: 800000, env: { CLAUDE_CONFIG_DIR: '', USERPROFILE: '', HOME: '' } })
  await $.classic.SessionEnd({ reason: 'prompt_input_exit', session_id: 's1' })
  await $.classic.SessionStart({ source: 'startup', session_id: 's1' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

// ---- handoff reminder ----

test('under the threshold with no level on disk: nothing is written, no node, no reminder', async ($, on) => {
  const w = world(on, { tokens: 300000 })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
  expect(w.runs).toEqual([])
})

test('past the threshold: one reminder and the level is kept', async ($, on) => {
  const w = world(on, { tokens: 524400 })
  const r = await $.classic.UserPromptSubmit(prompt())
  expect(r.additionalContext).toEqual([reminder(524400)])
  expect(w.writes).toEqual({ '/cfg/makarasty/context/s1': '500000' })
  expect(w.runs).toEqual([])
})

const RELAUNCH = 'Relaunch a chat at ~700K context: «Да, все чаты» — every chat relaunches itself with a handoff, no question (2026-11-12)'
test('a standing relaunch answer in answers.md turns the reminder into a relaunch without a question', async ($, on) => {
  world(on, { tokens: 724400, answers: `Other: x\n${RELAUNCH}\n` })
  const [r] = (await $.classic.UserPromptSubmit(prompt())).additionalContext ?? []
  expect(r).toBe(reminder(724400, RELAUNCH))
  expect(r).toContain('without asking, relaunch')
  expect(r).not.toContain('Do not offer or run a handoff unasked')
})

test('a relaunch line that says no, never or ask is no standing answer', () => {
  expect(standingRelaunch(RELAUNCH)).toBe(RELAUNCH)
  for (const l of ['Relaunch at 700K: «нет, спрашивай»', 'Relaunch at 700K: «never»', 'Перезапуск на 700к: «спрашивай меня»', 'Relaunch: yes', 'Отвечай коротко',
    "Don't relaunch a chat at 700K", 'Не делай хенд-офф сам, контекст 700к', 'Handoff: quality drops after 150K tokens [M49]',
    'Перезапуск на 700к: «не перезапускай сам»', 'Relaunch at 700K: «don\'t»', 'Relaunch at 700K: «да, но спроси сначала»', 'Q: "Relaunch at 700K?" A: нет'])
    expect([l, standingRelaunch(l)]).toEqual([l, undefined])
  for (const l of ['Перезапуск чата на 700к: «да»', 'Relaunch at 700K: «Да, никогда не спрашивай»', 'Relaunch at 700K: «Yes, don\'t ask»', '"Relaunch at 700K: ask first or just do it?" -> «just do it»'])
    expect([l, standingRelaunch(l)]).toEqual([l, l])
  // the last line wins: a newer no replaces an older yes
  expect(standingRelaunch(`${RELAUNCH}\nRelaunch at 700K: «Нет, спрашивай» (2026-11-14)`)).toBeUndefined()
})

test('the same level on disk: no second reminder', async ($, on) => {
  const w = world(on, { tokens: 524400, level: '500000' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a /compact that drops it under the threshold clears the level', async ($, on) => {
  const w = world(on, { tokens: 120000, level: '850000' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({ '/cfg/makarasty/context/s1': '0' })
})

test('MAKARASTY_HANDOFF_AT and _STEP are honoured', async ($, on) => {
  const w = world(on, { tokens: 450000, env: { MAKARASTY_HANDOFF_AT: '400000', MAKARASTY_HANDOFF_STEP: '100000' } })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(450000)])
  expect(w.writes['/cfg/makarasty/context/s1']).toBe('400000')
})

test('MAKARASTY_HANDOFF_AT=0 turns it off', async ($, on) => {
  const w = world(on, { tokens: 900000, env: { MAKARASTY_HANDOFF_AT: '0' } })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a prompt asking for the handoff gets no reminder and leaves the level', async ($, on) => {
  const w = world(on, { tokens: 800000 })
  expect((await $.classic.UserPromptSubmit(prompt('/makarasty-tools:handoff'))).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a live fleet session gets none', async ($, on) => {
  const w = world(on, { tokens: 800000, fleet: '/runs/r1' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('an old record with a run folder touched in the last two days still exempts: a long run outlives its record', async ($, on) => {
  const w = world(on, { tokens: 800000, fleet: '/runs/r1', fleetAge: 3 * DAY, runAge: 1000 })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes['/cfg/makarasty/context/s1']).toBeUndefined()
})

test('a fleet record not rewritten for two days does not exempt', async ($, on) => {
  const w = world(on, { tokens: 800000, fleet: '/runs/r1', fleetAge: 3 * DAY })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(800000)])
  expect(w.writes['/cfg/makarasty/context/s1']).toBe('800000')
})

test('a collecting hold gets none and leaves the level, so the reminder comes after the codeword', async ($, on) => {
  const w = world(on, { tokens: 800000, hold: 'collecting абрикос\n1. отступ\n' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a hold list PowerShell wrote, with a BOM, still counts as collecting', async ($, on) => {
  const w = world(on, { tokens: 800000, hold: '\uFEFFcollecting абрикос\n' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a collecting hold in the folder layout (hold/<session>/index.md) gets none either', async ($, on) => {
  const w = world(on, { tokens: 800000, holdIndex: 'collecting абрикос\n01 | open | отступ | \n' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('a released folder-layout hold does not exempt', async ($, on) => {
  const w = world(on, { tokens: 800000, holdIndex: 'released абрикос\n01 | done | отступ | \n' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(800000)])
  expect(w.writes['/cfg/makarasty/context/s1']).toBe('800000')
})

test('a released hold list does not exempt', async ($, on) => {
  const w = world(on, { tokens: 800000, hold: 'released абрикос\n1. отступ\n' })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(800000)])
  expect(w.writes['/cfg/makarasty/context/s1']).toBe('800000')
})

test('a hold list untouched for a day does not exempt', async ($, on) => {
  const w = world(on, { tokens: 800000, hold: 'collecting абрикос\n', holdAge: 2 * DAY })
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(800000)])
  expect(w.writes['/cfg/makarasty/context/s1']).toBe('800000')
})

test('no reading yet (fresh, resumed or compacted window): context.mts answers from the transcript', async ($, on) => {
  const w = world(on, {})
  w.say(`${reminder(910000)}\n`)
  const r = await $.classic.UserPromptSubmit(prompt())
  expect(r.additionalContext).toEqual([reminder(910000)])
  expect(must(w.runs[0]).argv[1]).toMatch(/[\\/]hooks[\\/]context\.mts$/u)
  expect(parsed(must(must(w.runs[0]).stdin))).toMatchObject({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'go on' })
})

test('a resumed chat past the mark keeps the standing relaunch answer when context.mts answers', async ($, on) => {
  const w = world(on, { answers: `${RELAUNCH}\n` })
  w.say(`${reminder(910000)}\n`)
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toEqual([reminder(910000, RELAUNCH)])
})

test('and when context.mts has nothing to say, neither do the gates', async ($, on) => {
  world(on, {})
  expect((await $.classic.UserPromptSubmit(prompt())).additionalContext).toBeUndefined()
})

test('missing ids or transcript: silent, like context.mts', async ($, on) => {
  const w = world(on, { tokens: 800000 })
  expect((await $.classic.UserPromptSubmit({ prompt: 'x', session_id: '', transcript_path: '' })).additionalContext).toBeUndefined()
  expect(w.writes).toEqual({})
})

test('SessionStart compact names the transcript; other sources do not', async ($, on) => {
  world(on, {})
  expect((await $.classic.SessionStart({ source: 'compact', transcript_path: '/x/t.jsonl' })).additionalContext).toEqual([afterCompact('/x/t.jsonl'), economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
  expect((await $.classic.SessionStart({ source: 'startup', transcript_path: '/x/t.jsonl' })).additionalContext).toEqual([economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
})

test('a subagent that compacts gets its own transcript and the subagent texts, none of the main chat rules', async ($, on) => {
  world(on, {})
  const ctx = (await $.classic.SessionStart({ source: 'compact', transcript_path: '/x/t.jsonl', agent_id: 'a1b2' })).additionalContext ?? []
  expect(ctx).toEqual([afterCompact('/x/t/subagents/agent-a1b2.jsonl'), findings, claims, plans, comments])
  for (const main of [economy, habits, asking]) expect(ctx).not.toContain(main)
})

test('token economy: once on startup, clear, resume and compact; MAKARASTY_ECONOMY=off says nothing', async ($, on) => {
  world(on, {})
  for (const source of ['startup', 'clear', 'resume', 'compact'] as const) {
    const ctx = (await $.classic.SessionStart({ source, transcript_path: '/x/t.jsonl' })).additionalContext ?? []
    expect(ctx.filter(c => c === economy)).toHaveLength(1)
  }
  expect(economy.length).toBeLessThan(750)
  // +150 on 2026-11-17 for the fix-at-the-source line, +210 on 11-18 for chat titles: 6/6 vs 0/6 and 12/12 vs 0/12 [M77];
  // +120 on 11-20 for bare git: 96 guard refusals of a piped commit/push in 14 days.
  // 2026-12-23: he reads only the final answer, so the one «›» line per phase (12-02 [M99]) became no text at all [M142].
  expect(habits).toMatch(/Between tool calls write no text: the person reads only the final answer/u)
  expect(habits).toMatch(/The final answer is the last message: commit, push, CI, cleanup and every check come before it/u)
  expect(habits).not.toContain('›')
  // +700 on 12-07: check what can be checked, clean up, one line for the app's reminder, a shared-branch push [M100].
  expect(habits).toMatch(/«не проверено» is for what it cannot/u)
  expect(habits).toMatch(/stop the check servers and background runs you started/u)
  expect(habits).toMatch(/reminder gets a few words beside the next tool call/u)
  expect(habits).toMatch(/Another chat's red test does not hold your push/u)
  // 2900 -> 3200 on 2026-12-09 for the background-run sentence (about 65 tokens a session) [M111].
  // 2026-12-11: +1,500 characters over habits, asking, findings and delivery for the owner's picks on his complaints [M122].
  // 2026-12-21: +215 for git discards, prune and a lone push: 126 guard refusals in 14 days a chat could not see coming.
  expect(habits.length).toBeLessThan(4300)
  expect(habits).toMatch(/run_in_background and a kill-after limit/u)
})

test('findings: the text names the one file of this project, found when the hook runs', async ($, on) => {
  world(on, { exists: '/work/app/docs/FINDINGS-OPEN.md', env: { USERPROFILE: 'C:\\Users\\dev' } })
  on('session.cwd', () => ({ value: '/work/app/' }))
  expect((await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })).additionalContext?.[0]).toBe(findingsAt('/work/app/docs/FINDINGS-OPEN.md'))
})

test('findings: with no FINDINGS-OPEN.md the text names the absolute file under the home folder, named by the project folder', async ($, on) => {
  world(on, { env: { USERPROFILE: 'C:\\Users\\dev' } })
  on('session.cwd', () => ({ value: 'C:\\Users\\dev\\Desktop\\app' }))
  const text = String((await $.classic.SessionStart({ source: 'startup' })).additionalContext?.find((c) => c.startsWith('Findings:')))
  expect(text).toBe(findingsAt('C:/Users/dev/.claude/makarasty/findings/app.md'))
  expect(text).not.toContain('<project>')
})

test('habits: names each standing rule, under its budget', () => {
  for (const w of [/what you did not check/u, /«Не могу» or no access is no end/u, /urgent: the core change and one check/u, /never a second/u, /needs no question\. Ask first: a first push to a new repository, a forced push, merge, release, a permanent delete/u, /Never ask for secrets/u, /edit and commit only your own files/u, /never raise --max-old-space-size/u, /find the culprit before any rollback or pin/u, /fix it there once, and name the other places it changed/u, /English, purpose first, under 50 characters/u, /starts with "Hub:"/u, /check a push with git ls-remote/u]) expect(habits).toMatch(w)
})

test('MAKARASTY_ECONOMY=off and MAKARASTY_FINDINGS=off drop their texts and leave the compact note', async ($, on) => {
  world(on, { env: { MAKARASTY_ECONOMY: 'off', MAKARASTY_FINDINGS: 'off' } })
  expect((await $.classic.SessionStart({ source: 'startup' })).additionalContext).toBeUndefined()
  expect((await $.classic.SessionStart({ source: 'resume' })).additionalContext).toBeUndefined()
  expect((await $.classic.SessionStart({ source: 'compact', transcript_path: '/x/t.jsonl' })).additionalContext).toEqual([afterCompact('/x/t.jsonl')])
})

test('asking: one line names each rule the person asked for, under its budget', () => {
  for (const w of [/stands alone/u, /Number every list/u,/one click or one command/u, /one question lists only items holding work or unsure/u, /two at most per dialog \(AskUserQuestion/u, /message that stands alone/u, /with the outcomes as options, never only in prose/u,
    /why it beats the others here, resting on a fact you checked/u, /marked a guess/u, /Plain words/u, /Look into it before asking/u,
    /name it in one line of the report for review/u, /none on the ask-first list/u, /really different outcomes or the person's taste decides/u]) expect(asking).toMatch(w)
  // 11-16: the owner asked that a chat look into a question before asking, settle what logic settles (and report it), and that
  // every option say why it beats the others, with checked facts, in plain words (+~500 chars).
  // 11-17: a behaviour question gets the investigation pass and the metadata the ask-guard reads (+~400 chars) [M76].
  expect(asking).toMatch(/investigation pass/u)
  expect(asking).toMatch(/"source": "investigated: /u)
  expect(asking).not.toMatch(/screened/u) // the screen refusal was dropped 11-26 [M85]
  expect(asking.length).toBeLessThan(4000)
})

test('profile.md: added after the rules when present, BOM dropped, capped', async ($, on) => {
  world(on, { profile: '﻿Language: Russian.\nMachine: 32 GB.' + 'x'.repeat(5000) })
  const ctx = (await $.classic.SessionStart({ source: 'startup' })).additionalContext ?? []
  expect(ctx.slice(0, 10)).toEqual([economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
  expect(ctx[10]).toMatch(/^The person's profile \(\/cfg\/makarasty\/profile\.md.*: Language: Russian\.\nMachine: 32 GB\.x+ \[cut at 2000 characters: the rest of the file is not read\]$/u)
  expect(must(ctx[10]).length).toBeLessThan(PROFILE_MAX + 200)
})

test('profile.md alone survives MAKARASTY_ECONOMY=off and _FINDINGS=off', async ($, on) => {
  world(on, { env: { MAKARASTY_ECONOMY: 'off', MAKARASTY_FINDINGS: 'off' }, profile: 'Answer in German.' })
  expect((await $.classic.SessionStart({ source: 'startup' })).additionalContext).toEqual([expect.stringMatching(/Answer in German\.$/u)])
})

test('answers.md: its own line right after the profile, warns past 80% of its cap, cut past the cap, nothing when missing', async ($, on) => {
  world(on, { profile: 'Language: Russian.', answers: 'tests: always scoped (2026-11-12)' })
  const ctx = (await $.classic.SessionStart({ source: 'startup' })).additionalContext ?? []
  expect(ctx[10]).toMatch(/^The person's profile/u)
  expect(ctx[11]).toMatch(/^The person's standing answers \(\/cfg\/makarasty\/answers\.md, their own words;.*never a commit, push, merge, deploy, delete, money or permission question\): tests: always scoped \(2026-11-12\)$/u)
})

test('answers.md and profile.md over 80% of their cap get a warning naming the file and size', async ($, on) => {
  world(on, { profile: 'p'.repeat(1700), answers: 'a'.repeat(3300) })
  const ctx = (await $.classic.SessionStart({ source: 'startup' })).additionalContext ?? []
  expect(ctx[10]).toMatch(/\[warning: profile\.md is 1700 of 2000 characters: shorten it\]$/u)
  expect(ctx[11]).toMatch(/\[warning: answers\.md is 3300 of 4000 characters: shorten it\]$/u)
})

test('answers.md over its cap is cut at 4000 characters', async ($, on) => {
  world(on, { answers: 'a'.repeat(5000) })
  const ctx = (await $.classic.SessionStart({ source: 'startup' })).additionalContext ?? []
  expect(ctx[10]).toMatch(/a{4000} \[cut at 4000 characters: the rest of the file is not read\]$/u)
})

test('no answers.md adds nothing, with or without a profile', async ($, on) => {
  world(on, { profile: 'Language: Russian.' })
  expect(((await $.classic.SessionStart({ source: 'startup' })).additionalContext ?? []).length).toBe(11)
})

test('an empty profile.md adds nothing', async ($, on) => {
  world(on, { profile: '  \n' })
  expect((await $.classic.SessionStart({ source: 'startup' })).additionalContext).toEqual([economy, habits, asking, plans, parallel, delivery, findings, claims, literal, comments])
})

test('findings: every subagent gets the line', async ($, on) => {
  world(on, {})
  expect((await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })).additionalContext).toEqual([findings, claims, plans, comments])
  // 11-17: a destination for each finding (+~150 chars) [M76].
  for (const w of [/fixed/u, /asked/u, /recorded/u, /handed/u]) expect(findings).toMatch(w)
  expect(findings.length).toBeLessThan(600)
  expect(claims).toMatch(/не подтверждено/u)
  expect(claims.length).toBeLessThan(400)
  // 2026-11-18: literal words, a question is no order, whose-work and recipients with a source: 0 vs 13 of 14 narrowed exports [M77].
  for (const w of [/"all" means all/u, /is not an order/u, /else write не проверено/u, /never from a file name/u]) expect(literal).toMatch(w)
  expect(literal.length).toBeLessThan(900)
  // 2026-12-10: the owner's comment ban reaches subagents before comment-guard refuses a write [M77].
  expect(comments).toMatch(/shortcut:/u)
  expect(comments.length).toBeLessThan(200)
})

test('plans: goal, full item list in briefs, every item walked before the report; main sessions and subagents', () => {
  for (const w of [/opens with its goal/u, /full item list/u, /"done when" that covers every item/u, /walk every item/u, /named open with why and its next step/u, /footnote/u]) expect(plans).toMatch(w)
  expect(plans).toMatch(/sent back in the same turn/u)
  expect(plans.length).toBeLessThan(450)
})

// Main sessions only: the SubagentStart test above pins subagents to findings, claims, plans.
test('parallel: size from the code, shape picked unasked, long parts keep one agent each', () => {
  for (const w of [/never asking the person which/u, /read the code the request touches first/u, /not from the wording/u, /say the shape in one line/u, /in one message/u,
    /launched at once/u, /same agent \(SendMessage/u, /stay in order/u, /background/u, /re-plan the steps left/u, /time costs more than tokens/u,
    /two or more pieces that need nothing from each other go to subagents/u, /holds over the general advice to spawn only when in doubt/u,
    /Workers run on Sonnet/u, /that orders only them: do one while the rest run/u,
    /never waits for the slowest piece/u, /orders each piece's steps, not all pieces/u, /Before any wait/u, /own check server/u, /not turns or time windows/u]) expect(parallel).toMatch(w)
  // 1000 until 2026-11-24; the pipeline and wait lines [M89] cost about 130 tokens a session.
  // +180 on 12-02: the owner wants every chat to know it may spawn agents, start or message a chat, or research («зачем ограничивать?»).
  expect(parallel).toMatch(/Any chat may spawn agents, start or message a chat it started, or run research/u)
  // +470 on 12-07: read the docs, changelog, closed issues and git history before building on new ground [M100].
  expect(parallel).toMatch(/closed issues and PRs on the error or feature/u)
  // +100 on 12-10: chats estimated work in a person's hours where parallel agents take minutes (owner: «1 час будет равен 10»).
  expect(parallel).toMatch(/Time estimates are agent time/u)
  // +170 on 12-15: a chat promised to commit «как только» another chat did, with nothing to wake it (owner: «почему ты ждешь что-то без таймеров?»).
  expect(parallel).toMatch(/never only «сделаю, как только…»/u)
  expect(parallel.length).toBeLessThan(2500)
})

// 2026-11-23: answers in chat with links, a file only on ask or when it cannot fit, scope as named [M88].
test('delivery: chat answer with links, a file only on ask, scope as named', () => {
  for (const w of [/the first line is the verdict and what is needed from the person/u, /small table/u, /a link they can click: \[name\]\(path\)/u, /a file they named or must open/u, /transcript path/u, /only when the person asks for one/u, /cannot fit a chat answer/u,
    /says what a file looks like, not that one is made/u, /advice to publish a page/u, /one named file is that file/u, /not a search of every folder/u]) expect(delivery).toMatch(w)
  // 1350 -> 1800 on 2026-12-16: the walk in the running app after mockup picks (T23).
  expect(delivery).toMatch(/walked it in the running app by your links and said ok/u)
  expect(delivery).toMatch(/A small fix never waits for that/u)
  // 2026-12-23: one screen instead of the 12-21 dashboard, which kept the old length [M138] [M142]; the checks stay as a line.
  for (const w of [/about 150 words/u, /up to six short lines or one small table \(было → стало, both columns about the same thing\), not both/u, /never a fact's limit/u, /«Чем проверено» in one or two lines/u, /then what was not checked/u, /alone on the very last line/u, /options carry the same numbers/u, /A quick answer stays a line or two/u]) expect(delivery).toMatch(w)
  expect(delivery.length).toBeLessThan(2650)
})

test('MAKARASTY_FINDINGS=off: no line in subagents, economy alone in a main session', async ($, on) => {
  world(on, { env: { MAKARASTY_FINDINGS: 'off' } })
  expect((await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })).additionalContext).toBeUndefined()
  expect((await $.classic.SessionStart({ source: 'startup' })).additionalContext).toEqual([economy, habits, asking, plans, parallel, delivery])
})

test('an armed chat past the threshold gets both: notify runs and the reminder is returned', async ($, on) => {
  const w = world(on, { markers: ['s1.json'], tokens: 724400 })
  const r = await $.classic.UserPromptSubmit(prompt())
  expect(w.events()).toEqual(['UserPromptSubmit'])
  expect(r.additionalContext).toEqual([reminder(724400)])
})

test('SessionStart of any source removes the ended marker of a session that comes back', async ($, on) => {
  const w = world(on, { markers: 'missing', exists: '/cfg/makarasty/ended/s1' })
  await $.classic.SessionStart({ source: 'resume', session_id: 's1' })
  expect(w.runs.map(r => plain(String(r.argv.at(-1))))).toEqual(['/cfg/makarasty/ended/s1'])
  await $.classic.SessionStart({ source: 'startup', session_id: 's2' })
  expect(w.runs.filter(run => !run.argv.join(' ').includes('links.mts'))).toHaveLength(1)
})
