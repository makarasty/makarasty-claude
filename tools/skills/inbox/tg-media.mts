// tg-media.mts - what he sent, onto disk and into words: files through getFile (a bot gets up to 20 MB), voice and video
// notes through ffmpeg and the owner's own speech recognition (OxiYapper `bench`). Nothing here may fail a turn: a file that
// cannot be had is recorded with the reason, and the model is told.
//   telegram/media/<message id>/<file>        the downloads
//   telegram/voice.json                       {"exe": "...OxiYapper.exe", "model": "...ggml-....bin", "lang": "ru"} when it is not found by itself
// Test seams: NOTIFY_TELEGRAM_API (a localhost Bot API, as notify.mts), TG_VOICE_EXE, TG_VOICE_MODEL, FFMPEG.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_DOWNLOAD } from './tg-normalize.mts'
import { baseDir, isObj, readJson, readText, str, tgDir } from './tg-store.mts'
import type { Inbound, MediaRef, Replied } from './tg-types.mts'

const TOKEN = /^\d+:[\w-]{20,}$/u

export type Bot = { token: string; chat: string }
export function botOf(): Bot | undefined {
  const cfg = readJson(join(baseDir(), 'notify.json'))
  const tg = isObj(cfg) ? cfg['telegram'] : undefined
  if (!isObj(tg)) return undefined
  const token = str(tg['token'])
  const chat = tg['chat_id']
  const chatId = typeof chat === 'number' ? String(chat) : str(chat)
  return token !== undefined && TOKEN.test(token) && chatId !== undefined && chatId !== '' ? { token, chat: chatId } : undefined
}
/** A test Bot API counts only on this machine: an environment variable can never send the token elsewhere. */
export function apiBase(): string {
  const set = process.env['NOTIFY_TELEGRAM_API']
  return set !== undefined && /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/u.test(set) ? set.replace(/\/+$/u, '') : 'https://api.telegram.org'
}
const scrub = (text: string): string => text.replace(/\d{5,}:[\w-]{20,}/gu, '<token>')

// ---- processes ----

export type Ran = { code: number | undefined; stdout: string; stderr: string; timedOut: boolean; failed: boolean }
/** One command with a time limit, no window; its output (capped), never an exception. `file` is run through node when it is a .mjs or .mts. */
export function exec(file: string, args: readonly string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; stdin?: string; timeoutMs: number }): Promise<Ran> {
  return new Promise((resolve) => {
    const [bin, argv] = /\.m[jt]s$/u.test(file) ? [process.execPath, [file, ...args]] : [file, [...args]]
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let done = false
    const finish = (code: number | undefined, failed: boolean): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut, failed })
    }
    const child = spawn(bin ?? file, argv, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }), ...(opts.env === undefined ? {} : { env: opts.env }) })
    const timer = setTimeout(() => {
      timedOut = true
      if (process.platform === 'win32' && child.pid !== undefined) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined)
      else child.kill('SIGKILL')
    }, opts.timeoutMs)
    const cap = 16 << 20
    child.stdout.on('data', (d: Buffer) => { if (stdout.length < cap) stdout += d.toString('utf8') })
    child.stderr.on('data', (d: Buffer) => { if (stderr.length < cap) stderr += d.toString('utf8') })
    child.stdin.on('error', () => undefined)
    child.on('error', () => { finish(undefined, true) })
    child.on('close', (code) => { finish(code ?? undefined, false) })
    child.stdin.end(opts.stdin ?? '')
  })
}

// ---- downloads ----

export const mediaDir = (messageId: number): string => join(tgDir(), 'media', String(messageId))

async function getFilePath(bot: Bot, fileId: string): Promise<{ path: string; size?: number } | { error: string; transient: boolean }> {
  let response: Response
  try {
    response = await fetch(`${apiBase()}/bot${bot.token}/getFile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file_id: fileId }), signal: AbortSignal.timeout(20000) })
  } catch (e) { return { error: scrub(e instanceof Error ? e.message : 'network'), transient: true } }
  const body: unknown = await response.json().catch(() => undefined)
  const result = isObj(body) ? body['result'] : undefined
  const path = isObj(result) ? str(result['file_path']) : undefined
  if (path !== undefined) {
    const size = isObj(result) && typeof result['file_size'] === 'number' ? result['file_size'] : undefined
    return size === undefined ? { path } : { path, size }
  }
  const why = isObj(body) ? (str(body['description']) ?? `HTTP ${response.status}`) : `HTTP ${response.status}`
  return { error: why, transient: response.status >= 500 || response.status === 429 }
}

/** Saves one file; sets `path`, or `note` with the reason. Returns true when the failure is one a later try may fix. */
export async function download(bot: Bot, media: MediaRef, messageId: number): Promise<boolean> {
  const dir = mediaDir(messageId)
  const target = join(dir, media.name)
  // Another size under the same name is another file (he replaced it, or a quoted message of another chat shares the id).
  try { const have = statSync(target).size; if (have > 0 && (media.size === undefined || have === media.size)) { media.path = target; return false } } catch {
    // Not downloaded yet.
  }
  if (media.size !== undefined && media.size > MAX_DOWNLOAD) {
    media.note = `too big for a bot to download (${Math.round(media.size / 1048576)} MB, the limit is 20 MB); ask him to send a smaller one or a link`
    return false
  }
  const found = await getFilePath(bot, media.fileId)
  if ('error' in found) {
    media.note = /too big/iu.test(found.error) ? 'too big for a bot to download (over 20 MB); ask him to send a smaller one or a link' : `could not be downloaded: ${found.error}`
    return found.transient
  }
  if (found.size !== undefined && found.size > MAX_DOWNLOAD) { media.note = `too big for a bot to download (${Math.round(found.size / 1048576)} MB)`; return false }
  try {
    const response = await fetch(`${apiBase()}/file/bot${bot.token}/${found.path}`, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) { media.note = `could not be downloaded: HTTP ${response.status}`; return response.status >= 500 }
    mkdirSync(dir, { recursive: true })
    writeFileSync(target, Buffer.from(await response.arrayBuffer()))
    // the old file's transcript
    rmSync(`${target}.txt`, { force: true })
    media.path = target
    return false
  } catch (e) {
    media.note = `could not be downloaded: ${scrub(e instanceof Error ? e.message : 'network')}`
    return true
  }
}

// ---- speech ----

type Voice = { exe: string; model: string; lang: string }
function modelIn(dir: string): string | undefined {
  try {
    const bins = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.bin'))
    const pick = bins.find((f) => /russian|ru-/iu.test(f)) ?? bins[0]
    return pick === undefined ? undefined : join(dir, pick)
  } catch { return undefined }
}
/** The owner's speech recognition: TG_VOICE_EXE / voice.json, else where the installer puts it; undefined when absent. */
export function voiceOf(): Voice | undefined {
  const own = readJson(join(tgDir(), 'voice.json'))
  const local = process.env['LOCALAPPDATA'] ?? ''
  const exe = process.env['TG_VOICE_EXE'] ?? (isObj(own) ? str(own['exe']) : undefined) ?? [join(local, 'Programs', 'OxiYapper', 'OxiYapper.exe'), join(local, 'OxiYapper', 'OxiYapper.exe'), join(process.env['ProgramFiles'] ?? '', 'OxiYapper', 'OxiYapper.exe')].find((p) => existsSync(p))
  const model = process.env['TG_VOICE_MODEL'] ?? (isObj(own) ? str(own['model']) : undefined) ?? modelIn(join(local, 'OxiYapper', 'data', 'models'))
  if (exe === undefined || model === undefined || !existsSync(exe) || !existsSync(model)) return undefined
  return { exe, model, lang: (isObj(own) ? str(own['lang']) : undefined) ?? 'ru' }
}

/** Text of an audio file, or the reason there is none. Never throws. */
export async function transcribe(path: string): Promise<{ text: string } | { note: string }> {
  const voice = voiceOf()
  if (voice === undefined) return { note: 'not transcribed: no speech recognition (OxiYapper) found on this computer; the file is kept' }
  const work = mkdtempSync(join(tmpdir(), 'tg-voice-'))
  try {
    const wav = join(work, 'clip.wav')
    const cut = await exec(process.env['FFMPEG'] ?? 'ffmpeg', ['-y', '-v', 'error', '-i', path, '-ar', '16000', '-ac', '1', '-f', 'wav', wav], { timeoutMs: 60000 })
    if (cut.failed || cut.code !== 0 || !existsSync(wav)) return { note: 'not transcribed: ffmpeg could not read the audio; the file is kept' }
    const ran = await exec(voice.exe, ['bench', work, '--model', voice.model, '--gpu', 'auto', '--lang', voice.lang], { timeoutMs: 90000 })
    if (ran.failed || ran.timedOut) return { note: 'not transcribed: the speech recognition did not run in time; the file is kept' }
    for (const row of ran.stdout.split(/\r?\n/u)) {
      const cells = row.split('\t')
      if (cells[0] !== 'clip.wav' || cells[1] === undefined) continue
      if (/^(?:error|skipped):/u.test(cells[1])) return { note: `not transcribed: ${cells[1]}; the file is kept` }
      const text = cells[1].trim()
      return text === '' ? { note: 'no speech heard in it' } : { text }
    }
    return { note: 'not transcribed: the speech recognition printed no text; the file is kept' }
  } catch { return { note: 'not transcribed; the file is kept' } } finally { rmSync(work, { recursive: true, force: true }) }
}

const SPOKEN = new Set(['voice', 'audio', 'video_note', 'video'])

/** Downloads every file of a message and of the one it replies to, and transcribes what is spoken. A download is kept on disk and a
 *  transcript beside it (<file>.txt), so a retry starts where the last try stopped. `transient`: something failed in a way worth another
 *  try (the network); `late`: the time for media ran out before everything was done. */
export async function fetchAll(inbound: Inbound, bot: Bot | undefined, deadline: number): Promise<{ transient: boolean; late: boolean }> {
  let transient = false
  let late = false
  const parts: { id: number; media: MediaRef[] }[] = [{ id: inbound.messageId, media: inbound.media }]
  const replied: Replied | undefined = inbound.reply
  if (replied !== undefined) parts.push({ id: replied.messageId, media: replied.media })
  for (const part of parts) {
    for (const m of part.media) {
      if (bot === undefined) { m.note = 'not downloaded: the bot is not set up on this computer'; continue }
      if (Date.now() > deadline) { late = true; m.note = 'not processed: ran out of time'; continue }
      if (await download(bot, m, part.id)) transient = true
      if (m.path === undefined || !SPOKEN.has(m.kind) || m.transcript !== undefined) continue
      const kept = `${m.path}.txt`
      const before = readText(kept)
      if (before !== '') { m.transcript = before; continue }
      if (Date.now() > deadline) { late = true; m.note = 'not transcribed: ran out of time; the file is kept'; continue }
      const said = await transcribe(m.path)
      if ('text' in said) {
        m.transcript = said.text
        try { writeFileSync(kept, said.text) } catch {
          // Not cached: the next try transcribes again.
        }
      } else m.note = said.note
    }
  }
  return { transient, late }
}
