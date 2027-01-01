import { expect, test } from 'claude-code/testing'
import { asText, field, isList, must } from './narrow.mts'
import { telegramTick } from './telegram.ts'
import { heardYes } from './push-guard.ts'
import { readHeard } from './consent.ts'
import { parsed, type Json } from './test-events.ts'

declare const setTimeout: (f: () => void, ms: number) => unknown // the test runtime has it; the hook types do not
// The Telegram poll, called directly with a hand-made hook-side `$` (`$.fs.read(path)`): a test's own `$` is the engine's
// driver, which has no fs, env or http to mock. The disk is a Map, the clock a number the test moves, every Bot API call goes to a
// fake `http.fetch` and every process the poll starts to a fake `process.run`.
type Call = { method: string; body: Json }
const TOKEN = '123456789:Zq8Lm3Vb7Nx2Wc5Rt9Yh4Js6'
const H = 3600e3
const Q = 'Какую базу взять?'
const TG = '/cfg/makarasty/telegram'
const INBOX = '/cfg/makarasty/inbox'
let worlds = 0
const done = <T>(value: T): Promise<T> => Promise.resolve(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
// The buttons of an inline keyboard, row by row.
const buttons = (markup: unknown): { text: string; callback_data: string }[][] => {
  const rows = field(markup, 'inline_keyboard')
  return isList(rows) ? rows.map((row) => (isList(row) ? row.map((b) => ({ text: str(field(b, 'text')), callback_data: str(field(b, 'callback_data')) })) : [])) : []
}

// o.config: notify.json text (null: none). o.steal: another session overwrites the poll claim at once. o.getUpdates: the
// n-th getUpdates answer (status and body); by default the same `updates` list every time, as Telegram does until the offset moves.
// o.model: the small model's reply to a prompt (default: the explanation text).
function world(o: { refuseRich?: boolean; config?: string | null; profile?: string | null; steal?: boolean; failWrite?: (p: string) => boolean; env?: Record<string, string>; getUpdates?: (n: number) => [number, object]; model?: (prompt: string) => string; slowModel?: Promise<void>; answered?: string; young?: boolean } = {}) {
  const NOW = 1_000_000_000 + ++worlds * 100_000_000 // a module that keeps state between tests never sees a time it has paused until
  let t = NOW
  const disk = new Map<string, string>()
  if (o.config !== null) disk.set('/cfg/makarasty/notify.json', o.config ?? JSON.stringify({ telegram: { token: TOKEN, chat_id: '42' } }))
  // The words follow the profile: Russian by default here (most cases pin the Russian texts), null for no profile (English).
  if (o.profile !== null) disk.set('/cfg/makarasty/profile.md', o.profile ?? 'Language: Russian')
  const calls: Call[] = []
  const log: string[] = [] // every fetch and process.run, in order
  const writes: string[] = [] // every file written, in order
  const runs: { argv: string[]; stdin?: string | undefined }[] = []
  const completions: string[] = []
  let updates: object[] = []
  let gets = 0
  const reply = (status: number, body: object) => ({ status, ok: status < 300, headers: {}, text: JSON.stringify(body) })
  const $ = {
    env: { get: (name: string) => done(name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : o.env?.[name]) },
    fs: {
      read: (p: string) => {
        const text = disk.get(p)
        return text === undefined ? Promise.reject(new Error('ENOENT')) : done(text)
      },
      write: (p: string, text: string) => {
        if (o.failWrite?.(p) === true) return Promise.reject(new Error('EIO'))
        writes.push(p); disk.set(p, text); if (o.steal === true && p === `${TG}/polled`) disk.set(p, '1 someone-else')
        return done(undefined)
      },
      exists: (p: string) => done(disk.has(p)),
      stat: (p: string) => (disk.has(p) ? done({ kind: 'file', size: 0, mtimeMs: o.young === true ? t : 0, isLink: false }) : Promise.reject(new Error('ENOENT'))),
      list: (p: string) => {
        const names = [...disk.keys()].filter((k) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/')).map((k) => k.slice(p.length + 1))
        if (!names.length) return Promise.reject(new Error('ENOENT'))
        return done(names.map((name) => ({ name, kind: 'file', size: 1, mtimeMs: 0, isLink: false })))
      },
    },
    http: {
      fetch: (url: string, init?: { body?: string }) => {
        const method = must(url.split('/').pop())
        expect(url.startsWith(`https://api.telegram.org/bot${TOKEN}/`)).toBe(true)
        calls.push({ method, body: parsed(init?.body ?? '{}') })
        log.push(method)
        if (method === 'getUpdates') { const [status, body] = o.getUpdates ? o.getUpdates(++gets) : [200, { ok: true, result: updates }]; return done(reply(status, body)) }
        if (o.refuseRich === true && 'rich_message' in must(calls.at(-1)).body) return done(reply(400, { ok: false, description: 'Bad Request: rich message is invalid' }))
        if (method === 'sendMessage') return done(reply(200, { ok: true, result: { message_id: 900 + calls.length } }))
        return done(reply(200, { ok: true, result: true }))
      },
    },
    process: {
      run: (argv: string[], init?: { stdin?: string }) => {
        expect(argv[1]).toMatch(/skills\/inbox\/inbox\.mts$/u)
        runs.push({ argv: argv.slice(2), stdin: init?.stdin })
        log.push(`run:${argv[2]}`)
        return done({ exitCode: 0, stdout: `${o.answered ?? `inbox: answered ${argv[3]}`}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
      },
    },
    plugin: { root: '/plugin/tools' },
    session: { id: () => done('chatA') },
    clock: { now: () => done(t), sleep: (ms: number) => { t += ms; return done(undefined) }, every: () => ({ cancel() { /* the 3 s timer after traffic is not run here */ } }) },
    model: { complete: async (r: { prompt: string }) => { completions.push(r.prompt); await o.slowModel; return done({ isAnswered: true as const, text: o.model ? o.model(r.prompt) : 'Чат делает выгрузку и спрашивает, какую базу взять.' }) } },
  }
  // The poll uses a few parts of the engine (fs, env, http, process, clock, model, session), the double has those and no more: the one place a test hands it a narrower object than the engine.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const tick = () => telegramTick($ as never)
  const advance = (ms: number): void => { t += ms }
  const wait = () => new Promise<void>((resolve) => { setTimeout(resolve, 30) })
  const json = (p: string): Json => parsed(disk.get(p) ?? 'null')
  const list = (p: string): readonly unknown[] => {
    const v: unknown = JSON.parse(disk.get(p) ?? 'null')
    return isList(v) ? v : []
  }
  const put = (p: string, v: unknown) => disk.set(p, typeof v === 'string' ? v : JSON.stringify(v))
  const item = (id: string, extra: object = {}) => put(`${INBOX}/items/${id}.json`, { id, kind: 'ask', at: NOW, session: 'chatB', cwd: String.raw`C:\work\reports-app`, chat: 'c', context: '', questions: [{ question: Q, header: 'База', multiSelect: false, options: [{ label: 'Postgres', description: '' }, { label: 'SQLite', description: '' }] }], ...extra })
  const ask = (msg: number, extra: object = {}) => put(`${TG}/asks/${msg}.json`, { item: 'chatB~t1', html: `<b>${Q}</b>\n<i>reports-app · вопрос · 5 мин</i>`, short: Q, options: ['Postgres', 'SQLite'], reply: true, at: NOW, ...extra })
  const inbound = () => [...disk.keys()].filter((k) => k.startsWith(`${TG}/inbound/`))
  const sent = (method: string) => calls.filter((c) => c.method === method)
  // The body of the n-th call of a method (the last one for n = -1).
  const nth = (method: string, n = 0): Json => must(sent(method).at(n)).body
  return { NOW, disk, calls, log, writes, runs, completions, advance, tick, wait, json, list, put, item, ask, inbound, sent, nth, feed: (u: object[]) => { updates = u } }
}

const tap = (id: number, from: number, msg: number, data: string) => ({ update_id: id, callback_query: { id: `cb${id}`, from: { id: from }, data, message: { message_id: msg, chat: { id: 42 } } } })
const say = (id: number, text: string, extra: object = {}) => ({ update_id: id, message: { message_id: 60 + id, chat: { id: 42, type: 'private' }, from: { id: 42 }, text, ...extra } })

for (const [what, config] of [['no notify.json', null], ['a token with no chat bound', JSON.stringify({ telegram: { token: TOKEN } })]] as const) {
  test(`${what}: nothing is asked of Telegram`, async () => {
    const w = world({ config })
    await w.tick()
    expect(w.calls).toEqual([])
  })
}

test('the leader long-polls again at once; another chat waits while the lease is fresh and takes over once it is 30 s old', async () => {
  const w = world()
  await w.tick()
  await w.tick()
  expect(w.sent('getUpdates').length).toBe(2) // its own lease: the next long poll right after the last
  expect(w.nth('getUpdates')).toMatchObject({ offset: 0, timeout: 20, allowed_updates: ['message', 'edited_message', 'callback_query', 'message_reaction'] })
  w.put(`${TG}/polled`, `${w.NOW + 1000} chatZ`) // chat Z leads now
  w.advance(10000)
  await w.tick()
  expect(w.sent('getUpdates').length).toBe(2)
  w.advance(25000)
  await w.tick()
  expect(w.sent('getUpdates').length).toBe(3)
  expect(w.disk.get(`${TG}/polled`)).toMatch(/ chatA$/u)
})

test('a request with no HTTP answer (the engine cannot hold a long one): short polls, 2 s apart', async () => {
  let n = 0
  const w = world({ getUpdates: () => { if (++n === 1) throw new Error('socket hang up'); return [200, { ok: true, result: [] }] } })
  await w.tick()
  w.advance(500)
  await w.tick()
  expect(w.sent('getUpdates').map((c) => c.body['timeout'])).toEqual([20]) // 2 s apart
  w.advance(2000)
  await w.tick()
  w.advance(2000)
  await w.tick()
  expect(w.sent('getUpdates').map((c) => c.body['timeout'])).toEqual([20, 0, 0])
})

test('a tap on a question already answered in the app: "already answered" at once, collapsed, no second answer', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(70)
  w.put(`${INBOX}/answers/chatB~t1.json`, { id: 'chatB~t1', at: 1, by: 'chat' })
  w.feed([tap(1, 42, 70, 'a1')])
  await w.tick()
  expect(w.nth('answerCallbackQuery')['text']).toBe('Уже отвечено в приложении')
  expect(w.runs).toEqual([])
  expect(w.nth('editMessageText')['text']).toContain('отвечено в приложении')
  expect(w.list(`${TG}/log.json`)[0]).toMatchObject({ update: 1, kind: 'tap-answered', poll: 'long' })
})

test('a claim another session overwrote right after this one wrote it: this one does not poll', async () => {
  const w = world({ steal: true })
  await w.tick()
  expect(w.calls).toEqual([])
})

test('a tap of the bound user: acknowledged first, then the item answered with the label, then the message collapsed, and the ask closed', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 'a1')])
  await w.tick()
  expect(w.log).toEqual(['getUpdates', 'answerCallbackQuery', 'run:answer', 'editMessageText'])
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: 'SQLite' }])
  expect(w.nth('answerCallbackQuery')).toMatchObject({ callback_query_id: 'cb7' })
  expect(w.nth('editMessageText')).toMatchObject({ chat_id: '42', message_id: 101, text: `<i>${Q} — SQLite</i>`, parse_mode: 'HTML' })
  expect(typeof w.json(`${TG}/asks/101.json`)['closed']).toBe('number')
  expect(w.disk.get(`${TG}/offset`)).toBe('8')
})

test('a dialog of two questions, one message each: the first tap only collapses its message, the second answers the item with both', async () => {
  const w = world()
  w.item('chatB~t1')
  w.ask(101, { q: Q, of: 2 }); w.ask(102, { q: 'Какой порт?', short: 'Какой порт?', options: ['5432', '5433'] })
  w.feed([tap(7, 42, 101, 'a1')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.nth('editMessageText')['text']).toBe(`<i>${Q} — SQLite</i>`)
  w.put(`${TG}/asks/102.json`, { ...w.json(`${TG}/asks/102.json`), q: 'Какой порт?', of: 2 })
  w.feed([tap(8, 42, 102, 'a0')])
  w.advance(20000)
  await w.tick()
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: JSON.stringify({ [Q]: 'SQLite', 'Какой порт?': '5432' }) }])
})

// 2026-11-27: he answered by writing his next message, not by Telegram's Reply, and the question stayed up.
test('a question with pictures on top reaches the small model as its words, not as an empty line', async () => {
  const w = world({ model: () => 'ANSWER 1' })
  w.item('chatB~t1'); w.ask(101, { html: `<tg-collage><img src="tg://photo?id=p0"><img src="tg://photo?id=p1"></tg-collage>\n<i>По порядку: 1, 2</i>\n<i>спрашивает чат «X»</i>\n<b>${Q}</b>\n<i>meta</i>` })
  w.feed([say(7, 'sqlite')])
  await w.tick()
  expect(w.completions[0]).toContain(`#1 По порядку: 1, 2 · спрашивает чат «X» · ${Q} (options:`)
})

test('a plain message that is one of the options: answered with that option, collapsed, a 👍, no inbox turn', async () => {
  const w = world({ model: () => 'ANSWER 1' })
  w.item('chatB~t1'); w.ask(101)
  w.feed([say(7, 'sqlite')])
  await w.tick()
  expect(w.completions[0]).toContain(`#1 ${Q} · reports-app · вопрос · 5 мин (options: "Postgres" | "SQLite")`)
  expect(w.completions[0]).toContain('<<<\nsqlite\n>>>')
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: 'SQLite' }])
  expect(w.nth('editMessageText')['text']).toBe(`<i>${Q} — SQLite</i>`)
  expect(w.nth('setMessageReaction')['reaction']).toEqual([{ type: 'emoji', emoji: '👍' }])
  // Only the answer's record for the headless turn's memory, no message for a turn.
  expect(w.inbound()).toEqual([`${TG}/inbound/7-101.json`])
  expect(w.json(`${TG}/inbound/7-101.json`)).toMatchObject({ kind: 'answer', text: 'SQLite' })
  expect(w.list(`${TG}/log.json`)[0]).toMatchObject({ kind: 'plain-answer' })
})

// Review 2026-11-27: "Да, но сначала бэкап" must reach the chat whole, never as the bare option "Да".
for (const text of ['возьми ту, что уже в проде', 'Postgres, но сначала бэкап']) {
  test(`a plain message in his own words ("${text}"): the item gets the whole message`, async () => {
    const w = world({ model: () => 'ANSWER 1' })
    w.item('chatB~t1'); w.ask(101)
    w.feed([say(7, text)])
    await w.tick()
    expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: text }])
  })
}

test('a plain message that answers a question and asks for more: answered, and the inbox gets it, told it was passed on', async () => {
  const w = world({ model: () => 'ANSWER 1\nMORE' })
  w.item('chatB~t1'); w.ask(101)
  w.feed([say(7, 'постгрес, и скинь скриншот')])
  await w.tick()
  await w.wait()
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: 'постгрес, и скинь скриншот' }, { argv: ['telegram'], stdin: undefined }])
  expect(w.json(`${TG}/inbound/7.json`)['about']).toEqual({ item: 'chatB~t1', short: Q, answered: true })
})

// Red team 2026-11-27: a bare "да" with yes/no questions of two chats could approve the wrong chat's push.
test('a plain message the model ties to questions of two different chats: none answered, he is asked to reply to the right one', async () => {
  const w = world({ model: () => 'ANSWER 1\nANSWER 2' })
  w.item('chatB~t1'); w.item('chatC~t2', { session: 'chatC' })
  w.ask(101); w.ask(102, { item: 'chatC~t2' })
  w.feed([say(7, 'да')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.nth('sendMessage')['text']).toContain('ответь реплаем на нужный')
  expect(w.list(`${TG}/log.json`)[0]).toMatchObject({ kind: 'plain-ambiguous' })
})

// Review 2026-11-30 (F12): the code compares questions (items), so the text must not promise "chats": two questions of one chat are as ambiguous.
test('a plain message the model ties to two questions of the same chat: none answered, and the words do not say "chats"', async () => {
  const w = world({ model: () => 'ANSWER 1\nANSWER 2' })
  w.item('chatB~t1'); w.item('chatB~t2')
  w.ask(101); w.ask(102, { item: 'chatB~t2' })
  w.feed([say(7, 'да')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(str(w.nth('sendMessage')['text'])).not.toContain('чатов')
  expect(w.list(`${TG}/log.json`)[0]).toMatchObject({ kind: 'plain-ambiguous' })
})

// Review 2026-11-30 (F1, F19): what the hook records as his act decides whether a push may run (push-guard.ts heardYes).
// Only a tap, a Reply to the question's own message, or a text that names the push itself counts as his yes.
const PUSH_Q = 'Пушим 3 коммита в main?'
function pushWorld(options: string[] = ['Да, пушь', 'Нет']) {
  const w = world({ model: () => 'ANSWER 1' })
  w.item('chatB~t1', { questions: [{ question: PUSH_Q, header: 'Пуш', multiSelect: false, options: options.map((label) => ({ label, description: '' })) }] })
  w.ask(101, { short: PUSH_Q, html: `<b>${PUSH_Q}</b>\n<i>reports-app · вопрос · 5 мин</i>`, options })
  // The record the push guard reads, through the hook's own reader on the double's disk.
  const files = { env: { get: () => done('/cfg') }, fs: { read: (p: string) => done(w.disk.get(p) ?? ''), write: () => done(undefined) } }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const heard = () => readHeard(files as never, INBOX, 'chatB~t1')
  return { w, heard }
}
test('a tap on the push question is his yes on record (via phone), and the push guard lets the push run', async () => {
  const { w, heard } = pushWorld()
  w.feed([tap(7, 42, 101, 'a0')])
  await w.tick()
  const h = await heard()
  expect(h?.via).toBe('phone')
  expect(heardYes(PUSH_Q, h)).toBe(true)
})
test('a bare "да" as a Reply to the push question is his yes on record', async () => {
  const { w, heard } = pushWorld()
  w.feed([say(7, 'да', { reply_to_message: { message_id: 101 } })])
  await w.tick()
  const h = await heard()
  expect(h?.via).toBe('phone')
  expect(heardYes(PUSH_Q, h)).toBe(true)
})
// 2026-12-01: a Reply answered question 3 of 4, and the headless turn a minute later said it was unanswered: it never saw it.
test('a tap and a Reply that answer a question are kept for the headless turn, with no turn of their own', async () => {
  const { w } = pushWorld()
  w.feed([say(7, 'да', { reply_to_message: { message_id: 101 } })])
  await w.tick()
  expect(w.json(`${TG}/inbound/7-101.json`)).toMatchObject({ id: 7, kind: 'answer', text: 'да', message_id: 101 })
  expect(w.runs.map((r) => r.argv[0])).toEqual(['answer'])
  const t = pushWorld().w
  t.feed([tap(8, 42, 101, 'a1')])
  await t.tick()
  expect(t.json(`${TG}/inbound/8-101.json`)).toMatchObject({ kind: 'answer', text: 'Нет', message_id: 101 })
})
test('a plain "да" the model ties to the push question is no consent: it may have been meant for another question', async () => {
  const { w, heard } = pushWorld()
  w.feed([say(7, 'да')])
  await w.tick()
  expect(w.runs.map((r) => r.argv[0])).toEqual(['answer']) // the chat still hears it, as a plain answer
  const h = await heard()
  expect(h?.via).toBe('routed')
  expect(heardYes(PUSH_Q, h)).toBe(false)
})
// Red team 2026-11-30: the record's way was one for the whole dialog, so a routed «да» on the push question turned into a tap's
// consent when he tapped the other question afterwards.
test('a routed «да» on the push question stays routed when he then taps another question of the dialog', async () => {
  const w = world({ model: () => 'ANSWER 1' })
  w.item('chatB~t1', { questions: [{ question: PUSH_Q, header: 'Пуш', multiSelect: false, options: [{ label: 'Да, пушь', description: '' }, { label: 'Нет', description: '' }] }, { question: 'Какой порт?', header: 'Порт', multiSelect: false, options: [{ label: '5432', description: '' }] }] })
  w.ask(101, { short: PUSH_Q, html: `<b>${PUSH_Q}</b>\n<i>reports-app · вопрос · 5 мин</i>`, options: ['Да, пушь', 'Нет'], q: PUSH_Q, of: 2 })
  w.ask(102, { short: 'Какой порт?', html: '<b>Какой порт?</b>', options: ['5432', '5433'], q: 'Какой порт?', of: 2 })
  w.feed([say(7, 'да')])
  await w.tick()
  w.feed([tap(8, 42, 102, 'a0')])
  w.advance(20000)
  await w.tick()
  const files = { env: { get: () => done('/cfg') }, fs: { read: (p: string) => done(w.disk.get(p) ?? ''), write: () => done(undefined) } }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const h = await readHeard(files as never, INBOX, 'chatB~t1')
  expect(h?.pairs.map((p) => [p.question, p.via])).toEqual([[PUSH_Q, 'routed'], ['Какой порт?', 'phone']])
  expect(h?.via).toBe('routed')
  expect(heardYes(PUSH_Q, h)).toBe(false)
})
test('a pick with no way on record counts as the weaker one, not as a tap', async () => {
  const w = world()
  w.item('chatB~t1', { questions: [{ question: PUSH_Q, header: 'Пуш', multiSelect: false, options: [{ label: 'Да, пушь', description: '' }] }, { question: 'Какой порт?', header: 'Порт', multiSelect: false, options: [{ label: '5432', description: '' }] }] })
  w.ask(101, { short: PUSH_Q, options: ['Да, пушь', 'Нет'], q: PUSH_Q, of: 2 })
  w.ask(102, { short: 'Какой порт?', html: '<b>Какой порт?</b>', options: ['5432'], q: 'Какой порт?', of: 2 })
  w.put(`${TG}/partial/chatB~t1.json`, { [PUSH_Q]: 'Да' }) // a pick whose way was never written
  w.feed([tap(8, 42, 102, 'a0')])
  await w.tick()
  const files = { env: { get: () => done('/cfg') }, fs: { read: (p: string) => done(w.disk.get(p) ?? ''), write: () => done(undefined) } }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const h = await readHeard(files as never, INBOX, 'chatB~t1')
  expect(h?.pairs.map((p) => [p.question, p.via])).toEqual([[PUSH_Q, 'routed'], ['Какой порт?', 'phone']])
  expect(heardYes(PUSH_Q, h)).toBe(false)
})
test('a plain "да, пушь" the model ties to the push question names the push itself: consent', async () => {
  const { w, heard } = pushWorld(['Да, коммить', 'Нет'])
  w.feed([say(7, 'да, пушь')])
  await w.tick()
  const h = await heard()
  expect(h?.via).toBe('routed')
  expect(heardYes(PUSH_Q, h)).toBe(true)
})

test('a model that echoes the question list answers nothing', async () => {
  const w = world({ model: () => `#1 ${Q}\n1. ${Q}\n1: SQLite\nNONE` })
  w.item('chatB~t1'); w.ask(101)
  w.feed([say(7, 'сделай бэкап базы')])
  await w.tick()
  expect(w.runs.filter((r) => r.argv[0] === 'answer')).toEqual([])
  expect(w.inbound()).toEqual([`${TG}/inbound/7.json`])
})

for (const [what, text, reply] of [['a message the model ties to no question', 'что нового', 'NONE'], ['a message ending in "?"', 'а что с базой?', 'ANSWER 1']] as const) {
  test(`${what}: no answer, the inbox gets it as before`, async () => {
    const w = world({ model: () => reply })
    w.item('chatB~t1'); w.ask(101)
    w.feed([say(7, text)])
    await w.tick()
    expect(w.runs.filter((r) => r.argv[0] === 'answer')).toEqual([])
    expect(w.inbound()).toEqual([`${TG}/inbound/7.json`])
    expect(w.json(`${TG}/asks/101.json`)['closed']).toBeUndefined()
    if (text.endsWith('?')) expect(w.completions).toEqual([]) // a question about it never goes to the model
  })
}

test('a plain message with no question open: no model call at all', async () => {
  const w = world({ model: () => '1: x' })
  w.feed([say(7, 'сделай скриншот')])
  await w.tick()
  expect(w.completions).toEqual([])
})

// 2026-11-27: two of three picked, the third asked him to look at something later, and only "looked" was offered.
test('one question of several: "Later" answers it, so the dialog goes on with the picks he made', async () => {
  const w = world()
  w.item('chatB~t1')
  w.ask(101, { q: Q, of: 2, later: true }); w.ask(102, { q: 'Какой порт?', short: 'Какой порт?', options: ['5432', '5433'], of: 2, later: true })
  w.feed([tap(7, 42, 101, 'a1'), tap(8, 42, 102, 's')])
  await w.tick()
  expect(w.sent('answerCallbackQuery').map((c) => c.body['text'])).toEqual(['Принято, отправляю в чат', 'Позже: остальные ответы идут дальше'])
  const later = 'Позже: посмотрю сам, когда смогу. Продолжай по остальным ответам, этот не жди и сейчас не переспрашивай.'
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: JSON.stringify({ [Q]: 'SQLite', 'Какой порт?': later }) }])
  expect(w.sent('editMessageText').map((c) => c.body['text'])).toEqual([`<i>${Q} — SQLite</i>`, '<i>Какой порт? — позже</i>'])
})

test('"Later" on every question of a dialog: nothing is sent, the dialog waits on the computer', async () => {
  const w = world()
  w.item('chatB~t1')
  w.ask(101, { q: Q, of: 2, later: true }); w.ask(102, { q: 'Какой порт?', short: 'Какой порт?', options: ['5432', '5433'], of: 2, later: true })
  w.feed([tap(7, 42, 101, 's'), tap(8, 42, 102, 's')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.sent('editMessageText').map((c) => c.body['text'])).toEqual([`<i>${Q} — позже</i>`, '<i>Какой порт? — позже</i>'])
})

test('"Later" on an ask that has no such button answers nothing', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 's')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.nth('answerCallbackQuery')['text']).toBe('Уже закрыто')
})

test('a multi-select question: taps tick and untick, Done sends every ticked option', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101, { multi: true, options: ['Postgres', 'SQLite', 'MySQL'] })
  w.feed([tap(7, 42, 101, 'a0'), tap(8, 42, 101, 'a2'), tap(9, 42, 101, 'a0'), tap(10, 42, 101, 'a1')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.json(`${TG}/asks/101.json`)['sel']).toEqual([1, 2])
  const kb = buttons(w.nth('editMessageReplyMarkup', -1)['reply_markup'])
  expect(kb.map((r) => r.map((b) => b.text))).toEqual([['☐ Postgres'], ['☑ SQLite'], ['☑ MySQL'], ['✅ Готово', '❔ Подробнее']])
  w.feed([tap(11, 42, 101, 'd')])
  w.advance(20000)
  await w.tick()
  expect(w.runs).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: 'SQLite, MySQL' }])
})

test('a message while the headless inbox is busy with an earlier one: a silent "in the queue" line at once', async () => {
  const w = world()
  w.put(`${TG}/headless.lock`, String(w.NOW - 60_000))
  w.feed([say(7, 'что нового?')])
  await w.tick()
  const q = w.nth('sendMessage')
  expect(q).toMatchObject({ disable_notification: true, reply_parameters: { message_id: 67 } })
  expect(q['text']).toContain('В очереди')
})

test('a second tap on an answered message does not answer again', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 'a1'), tap(8, 42, 101, 'a0')])
  await w.tick()
  expect(w.runs.filter((r) => r.argv[0] === 'answer').length).toBe(1)
  expect(w.sent('answerCallbackQuery').map((c) => c.body['text'])).toEqual(['Принято, отправляю в чат', 'Уже закрыто'])
})

test('a tap of another user is refused and reaches no inbox', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 99, 101, 'a1')])
  await w.tick()
  expect(w.runs).toEqual([])
  expect(w.sent('editMessageText')).toEqual([])
  expect(w.sent('answerCallbackQuery').length).toBe(1)
  expect(w.json(`${TG}/asks/101.json`)['closed']).toBeUndefined()
})

test('"Подробнее" with no explanation yet: a small model writes it into the item, the buttons stay without that one', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 'm')])
  await w.tick()
  expect(w.completions.length).toBe(1)
  const edit = w.nth('editMessageText')
  expect(edit['text']).toContain('<blockquote>Чат делает выгрузку и спрашивает, какую базу взять.</blockquote>')
  expect(buttons(edit['reply_markup']).flat().map((b) => b.callback_data)).toEqual(['a0', 'a1'])
  expect(w.json(`${INBOX}/items/chatB~t1.json`)['explain']).toBe('Чат делает выгрузку и спрашивает, какую базу взять.')
  expect(w.json(`${TG}/asks/101.json`)).toMatchObject({ more: true })
  expect(w.json(`${TG}/asks/101.json`)['closed']).toBeUndefined()
  expect(w.runs).toEqual([])
})

// The model may take a minute: his next tap is answered meanwhile, and the late explanation does not reopen the question.
test('"Подробнее" does not hold his next tap, and leaves a question he answered meanwhile alone', async () => {
  let finish: (() => void) | undefined
  const w = world({ slowModel: new Promise<void>((resolve) => { finish = resolve }) })
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 'm'), tap(8, 42, 101, 'a1')])
  await w.tick()
  expect(w.runs.filter((r) => r.argv[0] === 'answer').length).toBe(1)
  finish?.()
  await w.wait()
  expect(w.sent('editMessageText').length).toBe(1)
  expect(typeof w.json(`${TG}/asks/101.json`)['closed']).toBe('number')
})

test('an answer that did not go to its chat says why in his language', async () => {
  const w = world({ answered: 'inbox: answered chatB~t1, NOT SENT to the chat: the question is 13 h old' })
  w.item('chatB~t1'); w.ask(101)
  w.feed([tap(7, 42, 101, 'a1')])
  await w.tick()
  expect(w.nth('editMessageText')['text']).toContain('SQLite (не отправлено: вопросу больше 12 часов)')
})

test('"Подробнее" under a question with a table: the edit is a rich message, and lines when Telegram refuses it', async () => {
  const html = `<b>${Q}</b>\n<table bordered striped><tr><th>Проверка</th><th>Итог</th></tr><tr><td>тесты</td><td>242</td></tr></table>\n<i>meta</i>`
  for (const refuseRich of [false, true]) {
    const w = world({ refuseRich })
    w.item('chatB~t1', { explain: 'Уже объяснено.' }); w.ask(101, { html })
    w.feed([tap(7, 42, 101, 'm')])
    await w.tick()
    const edits = w.sent('editMessageText').map((c) => c.body)
    expect(str(field(must(edits[0])['rich_message'], 'html'))).toContain('</table><i>meta</i><blockquote>Уже объяснено.</blockquote>')
    expect(must(edits[0])['text']).toBeUndefined()
    expect(edits.length).toBe(refuseRich ? 2 : 1)
    if (refuseRich) expect(must(edits[1])).toMatchObject({ parse_mode: 'HTML', message_id: 101 })
    if (refuseRich) expect(must(edits[1])['text']).toContain('• <b>тесты</b>: 242')
    for (const e of edits) expect(buttons(e['reply_markup']).flat().map((b) => b.callback_data)).toEqual(['a0', 'a1'])
  }
})

test('"Подробнее" on a question with pictures keeps them: the edit names each again; an answer takes them away', async () => {
  const w = world()
  const html = `<b>${Q}</b>\n\n<img src="tg://photo?id=p0">\n<b>Postgres</b>\n\n<i>meta</i>`
  w.item('chatB~t1', { explain: 'Уже объяснено.' }); w.ask(101, { html, media: ['FILE1'] })
  w.feed([tap(7, 42, 101, 'm')])
  await w.tick()
  const edit = w.nth('editMessageText')
  expect(edit['rich_message']).toMatchObject({ media: [{ id: 'p0', media: { type: 'photo', media: 'FILE1' } }] })
  expect(str(field(edit['rich_message'], 'html'))).toContain('<img src="tg://photo?id=p0"><b>Postgres</b>')
  w.feed([tap(8, 42, 101, 'a0')])
  await w.tick()
  expect(w.nth('editMessageText', -1)).toMatchObject({ text: `<i>${Q} — Postgres</i>`, parse_mode: 'HTML' })
})

test('"Подробнее" on an item that already has its explanation: no model call', async () => {
  const w = world()
  w.item('chatB~t1', { explain: 'Уже объяснено.' }); w.ask(101)
  w.feed([tap(7, 42, 101, 'm')])
  await w.tick()
  expect(w.completions.length).toBe(0)
  expect(w.nth('editMessageText')['text']).toContain('<blockquote>Уже объяснено.</blockquote>')
})

test('a text reply to an ask that takes a free answer answers the item with those words', async () => {
  const w = world()
  w.item('chatB~t1'); w.ask(101)
  w.feed([say(7, 'в пятницу', { reply_to_message: { message_id: 101 } })])
  await w.tick()
  expect(w.runs.filter((r) => r.argv[0] === 'answer')).toEqual([{ argv: ['answer', 'chatB~t1'], stdin: 'в пятницу' }])
  expect(w.nth('editMessageText')['text']).toBe(`<i>${Q} — в пятницу</i>`)
  expect(w.inbound()).toEqual([`${TG}/inbound/7-101.json`])
  expect(typeof w.json(`${TG}/asks/101.json`)['closed']).toBe('number')
})

for (const [what, text, extra] of [['a reply ending in a question mark', 'а почему не MySQL?', {}], ['a reply to an ask that takes no free answer', 'пока не знаю', { reply: false }]] as const) {
  test(`${what} goes to the inbox as a message about the ask, and answers nothing`, async () => {
    const w = world()
    w.item('chatB~t1'); w.ask(101, extra)
    w.feed([say(7, text, { reply_to_message: { message_id: 101 } })])
    await w.tick()
    expect(w.runs.filter((r) => r.argv[0] === 'answer')).toEqual([])
    expect(w.inbound()).toEqual([`${TG}/inbound/7.json`])
    expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ id: 7, text, message_id: 67, about: { item: 'chatB~t1', short: Q } })
    expect(w.json(`${TG}/asks/101.json`)['closed']).toBeUndefined()
  })
}

// No commands but /start (owner, 2026-11-17): "идея …", /idea and /ideas are plain text for the inbox model.
for (const text of ['идея купить молоко', '💡 купить молоко', '/idea купить молоко', '/ideas']) {
  test(`"${text}": a message for the inbox, no ideas.md, no reply from the poller`, async () => {
    const w = world()
    w.feed([say(7, text)])
    await w.tick()
    expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ id: 7, text })
    expect(w.disk.has('/cfg/makarasty/ideas.md')).toBe(false)
    expect(w.sent('sendMessage')).toEqual([])
  })
}

test('/status lists the open items, not the answered or the old ones, and says whether the inbox chat runs', async () => {
  const w = world()
  w.item('chatB~t1', { at: w.NOW - 5 * 60000 })
  w.item('chatC~t2', { at: w.NOW - 5 * 60000 }); w.put(`${INBOX}/answers/chatC~t2.json`, '{}')
  w.item('chatD~t3', { at: w.NOW - 13 * H })
  w.feed([say(7, '/status')])
  await w.tick()
  const text = str(w.nth('sendMessage')['text'])
  expect(text).toContain('<b>Ждут ответа: 1</b>')
  expect(text).toContain(`${Q} <i>reports-app · 5 мин назад</i>`)
  expect(text).toContain('не запущен')
  expect(w.inbound()).toEqual([])
})

test('the account is on the status line and on the collapsed line of a tap; an ask with no account shows none', async () => {
  const w = world()
  w.item('chatB~t1', { at: w.NOW - 5 * 60000 }); w.ask(101, { account: 'dev2' })
  w.feed([say(7, '/status'), tap(8, 42, 101, 'a1')])
  await w.tick()
  expect(str(w.nth('sendMessage')['text'])).toContain(`${Q} <i>reports-app · dev2 · 5 мин назад</i>`)
  expect(w.nth('editMessageText')['text']).toBe(`<i>dev2 · ${Q} — SQLite</i>`)
})

test('a plain message: a file for it and a reaction', async () => {
  const w = world()
  w.feed([say(7, 'сколько вопросов ждёт?')])
  await w.tick()
  expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ id: 7, text: 'сколько вопросов ждёт?', message_id: 67, at: w.NOW, kind: 'message', raw: { message_id: 67, text: 'сколько вопросов ждёт?' } })
  expect(w.nth('setMessageReaction')).toEqual({ chat_id: '42', message_id: 67, reaction: [{ type: 'emoji', emoji: '👀' }] })
})

// Always the headless inbox, the inbox chat running or not (2026-11-18: a working Opus chat paid a turn per message).
for (const [what, beat] of [['the inbox chat running', (n: number) => String(n - 10_000)], ['an inbox beat older than 60 s', (n: number) => String(n - 61_000)], ['no inbox beat at all', () => undefined]] as const) {
  test(`a plain message with ${what}: the headless inbox turn is started`, async () => {
    const w = world()
    const b = beat(w.NOW)
    if (b !== undefined) w.put(`${INBOX}/beat`, b)
    w.feed([say(7, 'что нового?')])
    await w.tick()
    await w.wait()
    expect(w.runs).toEqual([{ argv: ['telegram'], stdin: undefined }])
    expect(w.inbound()).toEqual([`${TG}/inbound/7.json`])
  })
}

for (const [what, u] of [
  ['a message in a group', { update_id: 7, message: { message_id: 67, chat: { id: 42, type: 'group' }, from: { id: 42 }, text: 'привет' } }],
  ['a message from a stranger', { update_id: 7, message: { message_id: 67, chat: { id: 99, type: 'private' }, from: { id: 99 }, text: 'привет' } }],
] as const) {
  test(`${what}: nothing, not even a reply`, async () => {
    const w = world()
    w.feed([u])
    await w.tick()
    await w.wait()
    expect(w.log).toEqual(['getUpdates'])
    expect(w.inbound()).toEqual([])
    expect(w.disk.has('/cfg/makarasty/ideas.md')).toBe(false)
  })
}

test('the same update twice (a second poller, or a batch not yet confirmed) is handled once', async () => {
  const w = world()
  w.feed([say(7, '/start')])
  await w.tick()
  w.advance(20000)
  await w.tick()
  await w.wait()
  expect(w.sent('sendMessage').length).toBe(1)
  expect(w.list(`${TG}/seen.json`)).toEqual([7])
})

test('a 401 pauses the poll for 10 minutes', async () => {
  const w = world({ getUpdates: (n) => (n === 1 ? [401, { ok: false, description: 'Unauthorized' }] : [200, { ok: true, result: [] }]) })
  await w.tick()
  w.advance(5 * 60000)
  await w.tick()
  expect(w.sent('getUpdates').length).toBe(1)
  w.advance(6 * 60000)
  await w.tick()
  expect(w.sent('getUpdates').length).toBe(2)
})

test('the computer was off over 23 h: one silent notice, since Telegram kept nothing older than a day', async () => {
  const w = world()
  w.put(`${TG}/lastok`, String(w.NOW - 24 * H))
  await w.tick()
  const notice = w.sent('sendMessage')
  expect(notice.length).toBe(1)
  expect(must(notice[0]).body['text']).toContain('Компьютер был недоступен 24 ч')
  expect(must(notice[0]).body['disable_notification']).toBe(true)
  expect(w.disk.get(`${TG}/lastok`)).toBe(String(w.NOW))
})

test('a gap under an hour says nothing', async () => {
  const w = world()
  w.put(`${TG}/lastok`, String(w.NOW - 0.5 * H))
  await w.tick()
  expect(w.sent('sendMessage')).toEqual([])
})

test('the sweep collapses an ask past 12 h, one answered on the computer and one whose item is gone, and leaves a fresh one', async () => {
  const w = world()
  for (const id of ['i-old', 'i-ans', 'i-fresh']) w.item(id)
  w.put(`${INBOX}/answers/i-ans.json`, '{}')
  w.ask(201, { item: 'i-old', short: 'S-old', at: w.NOW - 13 * H })
  w.ask(202, { item: 'i-ans', short: 'S-ans' })
  w.ask(203, { item: 'i-gone', short: 'S-gone' })
  w.ask(204, { item: 'i-fresh', short: 'S-fresh' })
  await w.tick()
  const edits = Object.fromEntries(w.sent('editMessageText').map((c) => [asText(c.body['message_id']), c.body['text']]))
  expect(edits).toEqual({ 201: '<i>S-old — устарело</i>', 202: '<i>S-ans — отвечено на компьютере</i>', 203: '<i>S-gone — закрыто</i>' })
  for (const id of [201, 202, 203]) expect(typeof w.json(`${TG}/asks/${id}.json`)['closed']).toBe('number')
  expect(w.json(`${TG}/asks/204.json`)['closed']).toBeUndefined()
})

// The language of every word: no profile is English, "Language: Russian" is the Russian texts above.
test('no profile: a tap is acknowledged and collapsed in English', async () => {
  const w = world({ profile: null })
  w.item('chatB~t1'); w.ask(70)
  w.put(`${INBOX}/answers/chatB~t1.json`, { id: 'chatB~t1', at: 1, by: 'chat' })
  w.feed([tap(1, 42, 70, 'a1'), tap(2, 42, 70, 'a9')])
  await w.tick()
  expect(w.sent('answerCallbackQuery').map((c) => c.body['text'])).toEqual(['Already answered in the app', 'Already closed'])
  expect(w.nth('editMessageText')['text']).toContain('answered in the app')
})

test('no profile: /start and /status are English; Language: Russian gives the Russian ones', async () => {
  const en = world({ profile: null })
  en.item('chatB~t1', { at: en.NOW - 5 * 60000 })
  en.feed([say(7, '/start'), say(8, '/status')])
  await en.tick()
  const [help, status] = en.sent('sendMessage').map((c) => str(c.body['text']))
  expect(help).toContain('<b>What the bot does</b>')
  expect(status).toContain('<b>Waiting for an answer: 1</b>')
  expect(status).toContain(`${Q} <i>reports-app · 5 min ago</i>`)
  expect(status).toContain('the inbox is not running')
  expect(help).not.toMatch(/\/ideas|\/status|idea/u)
  for (const text of [help, status]) expect(text).not.toMatch(/Что умеет|Ждут|Идей|мин|запущен/u) // the question itself (Q) is the chat's own Russian text
  const ru = world()
  ru.feed([say(7, '/start')])
  await ru.tick()
  const [rhelp] = ru.sent('sendMessage').map((c) => str(c.body['text']))
  expect(rhelp).toContain('<b>Что умеет бот</b>')
  expect(rhelp).toContain('• пиши что угодно обычным текстом')
  expect(rhelp).toContain('• «❔ Подробнее» — пояснение к вопросу')
})

test('Язык: русский in the profile counts, and the explanation hint follows the language', async () => {
  for (const [profile, hint] of [['Язык: русский', 'Непонятно — ответь на это сообщение вопросом.'], [null, 'Not clear? Reply to this message with a question.']] as const) {
    const w = world({ profile })
    w.item('chatB~t1', { explain: 'x' }); w.ask(101)
    w.feed([tap(1, 42, 101, 'm')])
    await w.tick()
    const edit = w.nth('editMessageText')
    expect(edit['text']).toContain(hint)
    expect(JSON.stringify(edit['reply_markup'])).not.toContain(profile === null ? 'Подробнее' : 'Details')
  }
})

// ---- every kind of message is saved whole, before anything else (2026-11-30: the bot saw only text) ----

test('a photo with no caption is saved as Telegram sent it, with no "text only" reply, and starts the turn', async () => {
  const w = world()
  const photo = [{ file_id: 'a', file_unique_id: 'ua', width: 90, height: 60 }, { file_id: 'b', file_unique_id: 'ub', width: 1280, height: 720 }]
  w.feed([say(7, '', { text: undefined, photo })])
  await w.tick()
  await w.wait()
  expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ id: 7, message_id: 67, kind: 'message', raw: { photo } })
  expect(w.sent('sendMessage')).toEqual([])
  expect(w.runs).toEqual([{ argv: ['telegram'], stdin: undefined }])
})

test('a voice note, a sticker, a location, a forward and a reply with media are each saved raw', async () => {
  const w = world()
  const kinds = [{ voice: { file_id: 'v', file_unique_id: 'uv', duration: 3 } }, { sticker: { file_id: 's', file_unique_id: 'us', emoji: '👍' } }, { location: { latitude: 1, longitude: 2 } }, { text: 'чужое', forward_origin: { type: 'user', sender_user: { id: 5, first_name: 'Вася' } } }, { text: 'это что?', reply_to_message: { message_id: 3, chat: { id: 42 }, photo: [{ file_id: 'p', file_unique_id: 'up', width: 1, height: 1 }] } }]
  w.feed(kinds.map((k, i) => say(10 + i, '', { text: undefined, ...k })))
  await w.tick()
  for (const [i, k] of kinds.entries()) expect(w.json(`${TG}/inbound/${10 + i}.json`)['raw']).toMatchObject(k)
  expect(w.disk.get(`${TG}/offset`)).toBe('15')
})

test('a forward is never taken for a command or an answer to a question', async () => {
  const w = world()
  w.item('chatB~t1')
  w.ask(70)
  w.feed([say(7, '/status', { forward_origin: { type: 'user' } }), say(8, 'да', { forward_origin: { type: 'user' }, reply_to_message: { message_id: 70 } })])
  await w.tick()
  expect(w.sent('sendMessage')).toEqual([])
  expect(field(w.json(`${TG}/inbound/7.json`)['raw'], 'forward_origin')).toEqual({ type: 'user' })
  expect(w.json(`${TG}/asks/70.json`)['closed']).toBeUndefined()
})

test('an edited message is saved as an edit, and a reaction of his as a reaction with no turn of its own', async () => {
  const w = world()
  w.feed([{ update_id: 7, edited_message: { message_id: 67, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: 'новый текст', edit_date: 1 } }, { update_id: 8, message_reaction: { chat: { id: 42 }, message_id: 900, user: { id: 42 }, new_reaction: [{ type: 'emoji', emoji: '👍' }] } }])
  await w.tick()
  await w.wait()
  expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ kind: 'edit', raw: { text: 'новый текст' } })
  expect(w.json(`${TG}/inbound/8.json`)).toMatchObject({ kind: 'reaction', message_id: 900 })
  expect(w.runs.length).toBe(1)
})

test('a reaction of a stranger is ignored', async () => {
  const w = world()
  w.feed([{ update_id: 8, message_reaction: { chat: { id: 42 }, message_id: 900, user: { id: 99 }, new_reaction: [] } }])
  await w.tick()
  expect(w.inbound()).toEqual([])
})

test('a message that cannot be saved is not let go: the offset stays and the next poll brings it again', async () => {
  let broken = true
  const w = world({ failWrite: (p) => broken && p.endsWith('/inbound/7.json') })
  w.feed([say(7, 'важное')])
  await w.tick()
  expect(w.disk.get(`${TG}/offset`)).toBeUndefined()
  expect(w.inbound()).toEqual([])
  broken = false
  await w.tick()
  expect(w.json(`${TG}/inbound/7.json`)['text']).toBe('важное')
  expect(w.disk.get(`${TG}/offset`)).toBe('8')
})

test('a message is written down as seen only after it is saved; a hook cut off in between brings it again, and the second pass keeps what the turn wrote', async () => {
  let cut = true
  const w = world({ failWrite: (p) => cut && p.endsWith('/seen.json') })
  w.feed([say(7, 'не потеряй')])
  await w.tick().catch(() => undefined)
  expect(w.writes.some((p) => p.endsWith('/inbound/7.json'))).toBe(true)
  expect(w.disk.get(`${TG}/seen.json`)).toBeUndefined()
  expect(w.disk.get(`${TG}/offset`)).toBeUndefined()
  w.put(`${TG}/inbound/7.json`, { ...w.json(`${TG}/inbound/7.json`), taken: 5, done: 6 })
  cut = false
  w.advance(1000)
  await w.tick()
  expect(w.json(`${TG}/inbound/7.json`)).toMatchObject({ text: 'не потеряй', taken: 5, done: 6 })
  expect(w.writes.indexOf(`${TG}/seen.json`)).toBeGreaterThan(w.writes.lastIndexOf(`${TG}/inbound/7.json`))
  expect(w.disk.get(`${TG}/offset`)).toBe('8')
})

test('inside the headless turn (MAKARASTY_TG_TURN) the poll never starts', async () => {
  const w = world({ env: { MAKARASTY_TG_TURN: '1' } })
  w.feed([say(7, 'привет')])
  await w.tick()
  expect(w.calls).toEqual([])
})

test('the computer was off 1 to 23 h: one silent line says so, and the waiting messages are answered as usual', async () => {
  const w = world()
  w.put(`${TG}/lastok`, String(w.NOW - 5 * H))
  w.feed([say(7, 'ты тут?')])
  await w.tick()
  const lines = w.sent('sendMessage').filter((c) => String(c.body['text']).includes('выключен'))
  expect(lines.length).toBe(1)
  expect(must(lines[0]).body['text']).toContain('Компьютер был выключен 5 ч')
  expect(must(lines[0]).body['disable_notification']).toBe(true)
  expect(w.inbound()).toEqual([`${TG}/inbound/7.json`])
})

test('retry-at: before it nothing runs, past it the turn starts again, never beside a running one', async () => {
  const w = world()
  w.put(`${TG}/retry-at`, String(w.NOW + 60_000))
  await w.tick()
  await w.wait()
  expect(w.runs).toEqual([])
  w.advance(61_000)
  w.put(`${TG}/headless.lock`, String(w.NOW - 1000))
  await w.tick()
  await w.wait()
  expect(w.runs).toEqual([])
  w.put(`${TG}/headless.lock`, '0')
  await w.tick()
  await w.wait()
  expect(w.runs).toEqual([{ argv: ['telegram'], stdin: undefined }])
  expect(w.disk.get(`${TG}/retry-at`)).toBe('0')
})

// 2026-12-01: an empty lock is a live run only while it is young; a 0-byte one left by a kill must not stop the poller for good.
test('retry-at: an empty lock younger than 10 s holds the retry, an older one does not', async () => {
  const w = world({ young: true })
  w.put(`${TG}/retry-at`, String(w.NOW - 1000))
  w.put(`${TG}/headless.lock`, '')
  await w.tick()
  await w.wait()
  expect(w.runs).toEqual([])
  const old = world()
  old.put(`${TG}/retry-at`, String(old.NOW - 1000))
  old.put(`${TG}/headless.lock`, '')
  await old.tick()
  await old.wait()
  expect(old.runs).toEqual([{ argv: ['telegram'], stdin: undefined }])
})

