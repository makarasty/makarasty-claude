#!/usr/bin/env node
// The voice helper of the choice pages (owner, 2026-12-22: «чтоб я вводил голосом а транскриптил например OxiYapper»). A page's
// microphone button records in the browser and sends a 16 kHz WAV here; OxiYapper (his dictation app: whisper.cpp on the
// GPU, model on disk) turns it into text on this machine, with the model, language and dictionary of his OxiYapper settings.
// Usage: node voice.mts start    starts the helper in the background, or finds it running (report.mts does it for each page
//                                with questions; voice.cmd is the same by a double click)
//        node voice.mts serve    runs it in this window
// What it may do is one thing: WAV in, text out. It listens on 127.0.0.1 only, answers a page opened from a file (its Origin
// is "null"; a site's is its address) that carries the key, checks Host against DNS rebinding, takes at most MAX_BYTES, runs
// one job at a time, never logs a word, deletes the WAV after each job and ends after IDLE_MS without a request.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** What a page carries to reach the helper; `start` is what to double-click when it sleeps. */
export interface Voice { readonly port: number; readonly key: string; readonly start: string }
/** Text of a WAV file; '' when nothing was heard. Rejects with a line the page can show. */
export type Transcribe = (wav: string, stop: AbortSignal) => Promise<string>;

// A page is built once and opened for days, so the port is fixed.
const PORT = 47821;
/** Ten minutes of 16 kHz mono 16-bit sound are 19.2 MB; the page stops recording there. */
export const MAX_BYTES = 20 * 1024 * 1024;
/** He comes back to a page after hours; an idle helper is one small node process. */
const IDLE_MS = 8 * 3600 * 1000;
// A busy machine reads a 3 GB model slowly: a dictation of 77 words took 126 s on 2026-12-22 with the memory full.
const JOB_MS = 300000;
const MAX_WAITING = 3;

const env = (k: string): string => process.env[k] ?? '';
const readOr = (file: string): string => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

// ---- OxiYapper on this machine ----
/** A file of this plugin in the person's Claude folder, the same one for every chat. */
const kept = (name: string): string => join(env('CLAUDE_CONFIG_DIR') === '' ? join(homedir(), '.claude') : env('CLAUDE_CONFIG_DIR'), 'makarasty', name);

/** OxiYapper is set up here, so a page with questions without a microphone is a defect and not a choice. */
export const hasOxi = (): boolean => env('APPDATA') !== '' && existsSync(join(env('APPDATA'), 'OxiYapper'));

/** OxiYapper.exe: OXIYAPPER_EXE, else the program its own "start with Windows" entry names, else where a chat last found it;
 * '' when there is none. The Claude app gives some chats a private copy of the registry without that entry, and their pages came
 * out with no microphone (2026-12-24), so a chat that sees the entry keeps the path for the others. */
export function findOxi(): string {
  const set = env('OXIYAPPER_EXE');
  if (set !== '') return existsSync(set) ? set : '';
  if (process.platform !== 'win32') return '';
  const reg = join(env('SystemRoot'), 'System32', 'reg.exe');
  const r = spawnSync(reg, ['query', String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, '/v', 'OxiYapper'], { encoding: 'utf8', windowsHide: true });
  const exe = /REG_SZ\s+"?([^"\r\n]+\.exe)/iu.exec(r.stdout)?.[1] ?? '';
  const file = kept('voice-app');
  const last = readOr(file).trim();
  if (exe === '' || !existsSync(exe)) return last !== '' && existsSync(last) ? last : '';
  if (exe !== last) {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, exe);
    } catch {
      // The next chat that sees the entry keeps it.
    }
  }
  return exe;
}

/** One value of config.toml, quotes off; '' when it is not there. */
export function setting(toml: string, section: string, key: string): string {
  const body = new RegExp(`^\\[${section}\\][^\\n]*\\n((?:(?!\\[).*(?:\\n|$))*)`, 'mu').exec(toml)?.[1] ?? '';
  const v = new RegExp(`^${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s#]+))`, 'mu').exec(body);
  return v?.[1] ?? v?.[2] ?? v?.[3] ?? '';
}

// The ids of OxiYapper's model list (crates/oxi-core/src/models.rs) and the file each one is.
const MODELS: Readonly<Record<string, string>> = {
  turbo: 'ggml-large-v3-turbo.bin',
  'large-v3': 'ggml-large-v3.bin',
  podlodka: 'ggml-large-v3-russian-ties-podlodka-v1.2-f16.bin',
  'turbo-compact': 'ggml-large-v3-turbo-q5_0.bin',
  'large-v3-compact': 'ggml-large-v3-q5_0.bin',
  'podlodka-compact': 'ggml-large-v3-russian-ties-podlodka-v1.2-q8_0.bin',
  'distil-en': 'ggml-distil-large-v3.bin',
  small: 'ggml-small.bin',
  base: 'ggml-base.bin',
  tiny: 'ggml-tiny.bin',
};

/** The arguments of OxiYapper's `bench` that repeat his own settings; null when his model's file is not on disk. */
export function benchArgs(dir: string, toml: string, models: string, dictionary: string): string[] | null {
  const id = setting(toml, 'model', 'id');
  const file = MODELS[id];
  const model = id === 'custom' ? setting(toml, 'model', 'custom_path') : file === undefined ? '' : join(models, file);
  if (model === '' || !existsSync(model)) return null;
  const lang = setting(toml, 'model', 'language');
  return ['bench', dir, '--model', model, '--lang', lang === '' ? 'auto' : lang,
    ...(existsSync(dictionary) ? ['--prompt-file', dictionary] : []),
    ...(setting(toml, 'audio', 'normalize') === 'false' ? ['--no-normalize'] : []),
    ...(setting(toml, 'audio', 'trim') === 'false' ? ['--no-trim'] : []),
    ...(setting(toml, 'audio', 'denoise') === 'true' ? ['--denoise'] : [])];
}

/** The text in what `bench` printed for one file; null when it printed no result for it. */
export function heard(out: string): string | null {
  const text = /^[^\t\n]+\.wav\t(.*)\tload \d+ ms\ttranscribe \d+ ms\r?$/mu.exec(out)?.[1];
  if (text !== undefined) return text === '(nothing heard)' ? '' : text.trim();
  return /^[^\t\n]+\.wav\tskipped: /mu.test(out) ? '' : null;
}

// Read for every job: he may change the model while the helper runs.
const argsFor = (dir: string): string[] | null => {
  const config = join(env('APPDATA'), 'OxiYapper', 'config');
  return benchArgs(dir, readOr(join(config, 'config.toml')), join(env('LOCALAPPDATA'), 'OxiYapper', 'data', 'models'), join(config, 'dictionary.txt'));
};

let warming = false;
/** Reads the model file once while he speaks, so that OxiYapper finds it in memory and not on the disk: on 2026-12-22 one clip
 * took 12.4 s with the 3 GB file cold and 5.7-7.2 s with it warm. */
export function warmUp(): void {
  const args = argsFor('') ?? [];
  const model = args[args.indexOf('--model') + 1];
  if (warming || model === undefined) return;
  warming = true;
  createReadStream(model, { highWaterMark: 4 * 1024 * 1024 }).on('error', () => undefined).on('close', () => { warming = false; }).resume();
}

export const oxi = (exe: string): Transcribe => (wav, stop) => {
  const args = argsFor(dirname(wav));
  if (args === null) return Promise.reject(new Error('OxiYapper has no model on disk: open its settings and pick one'));
  return new Promise((ok, no) => {
    execFile(exe, args, { windowsHide: true, timeout: JOB_MS, signal: stop, maxBuffer: 16 * 1024 * 1024 }, (_e, stdout) => {
      // A silent clip ends bench with an error code too, so what it printed decides.
      const text = heard(stdout);
      if (text === null) no(new Error('OxiYapper could not write this down'));
      else ok(text);
    });
  });
};

// ---- the helper ----
const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The request's body; null when it is longer than MAX_BYTES. */
async function bodyOf(req: IncomingMessage): Promise<Buffer | null> {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BYTES) return null;
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    if (!Buffer.isBuffer(part)) continue;
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** `ahead` runs when a page says that a recording is about to start. */
export function helper(key: string, transcribe: Transcribe, idleMs = IDLE_MS, ahead = (): void => undefined): Server {
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  const server = createServer((req, res) => { void answer(req, res).catch(() => { res.destroy(); }); });
  const idle = setTimeout(() => { server.close(); server.closeAllConnections(); }, idleMs);
  server.on('close', () => { clearTimeout(idle); });

  const say = (res: ServerResponse, status: number, text: string): void => {
    res.writeHead(status, { 'Access-Control-Allow-Origin': 'null', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...(status === 413 ? { Connection: 'close' } : {}) });
    res.end(text);
  };
  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const at = server.address();
    const port = typeof at === 'object' && at !== null ? at.port : 0;
    if (req.headers.host !== `127.0.0.1:${port}` || req.headers.origin !== 'null') {
      res.writeHead(403).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'x-voice-key, content-type', 'Access-Control-Allow-Private-Network': 'true' }).end();
      return;
    }
    const given = req.headers['x-voice-key'];
    if (typeof given !== 'string' || !same(given, key)) { say(res, 403, 'wrong key'); return; }
    idle.refresh();
    if (req.method === 'GET' && (req.url === '/' || req.url === '/ahead')) {
      say(res, 200, 'voice');
      if (req.url === '/ahead') ahead();
      return;
    }
    if (req.method !== 'POST' || req.url !== '/') { say(res, 404, 'nothing here'); return; }
    if (waiting >= MAX_WAITING) { say(res, 429, 'OxiYapper is still busy with earlier recordings'); return; }
    waiting++;
    try {
      const wav = await bodyOf(req);
      if (wav === null) { say(res, 413, 'the recording is too long'); return; }
      if (wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') { say(res, 415, 'not a WAV recording'); return; }
      const gone = new AbortController();
      res.on('close', () => { gone.abort(); });
      const job = last.then(() => run(wav, gone.signal));
      last = job.catch(() => undefined);
      say(res, 200, await job);
    } catch (e) {
      say(res, 502, e instanceof Error ? e.message : 'OxiYapper could not write this down');
    } finally {
      waiting--;
      idle.refresh();
    }
  }
  async function run(wav: Buffer, stop: AbortSignal): Promise<string> {
    if (stop.aborted) return '';
    const dir = mkdtempSync(join(tmpdir(), 'report-voice-'));
    try {
      const file = join(dir, 'a.wav');
      writeFileSync(file, wav);
      return await transcribe(file, stop);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  return server;
}

// ---- starting it ----
/** The key every page of this machine carries: made once, so a page built last week still works. */
function keyOf(): string {
  const file = kept('voice.key');
  const old = readOr(file).trim();
  if (/^[\da-f]{64}$/u.test(old)) return old;
  const key = randomBytes(32).toString('hex');
  mkdirSync(dirname(file), { recursive: true });
  try {
    // Two chats may build their first page at once: the first key written wins. A damaged file is replaced.
    writeFileSync(file, key, { flag: old === '' && !existsSync(file) ? 'wx' : 'w', mode: 0o600 });
    return key;
  } catch {
    return readOr(file).trim();
  }
}

const awake = async (key: string): Promise<boolean> => {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/`, { headers: { origin: 'null', 'x-voice-key': key }, signal: AbortSignal.timeout(1000) });
    return r.ok && (await r.text()) === 'voice';
  } catch {
    return false;
  }
};

/** Starts the helper unless it runs, and says what a page needs to reach it; null without OxiYapper or with REPORT_VOICE=off. */
export async function startVoice(): Promise<Voice | null> {
  if (env('REPORT_VOICE') === 'off' || findOxi() === '') return null;
  const key = keyOf();
  if (!(await awake(key))) spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: homedir() }).unref();
  return { port: PORT, key, start: fileURLToPath(new URL('voice.cmd', import.meta.url)) };
}

const entry = process.argv[1];
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  if (process.argv[2] === 'serve') {
    const server = helper(keyOf(), oxi(findOxi()), IDLE_MS, warmUp);
    // The port is taken when another chat started the helper a moment ago: that one serves this page too.
    server.on('error', (e) => { console.error(e.message); process.exit(1); });
    server.listen(PORT, '127.0.0.1');
  } else if (process.argv[2] === 'start') {
    const v = await startVoice();
    if (v === null) {
      console.error('OxiYapper not found: turn on its "start with Windows", or set OXIYAPPER_EXE');
      process.exit(1);
    }
    for (let i = 0; i < 20 && !(await awake(v.key)); i++) await new Promise((ok) => { setTimeout(ok, 150); });
    const up = await awake(v.key);
    console.log(up ? 'voice is on' : `voice did not start: port ${PORT} is taken by another program`);
    process.exit(up ? 0 : 1);
  } else {
    console.error('usage: node voice.mts start | serve');
    process.exit(2);
  }
}
