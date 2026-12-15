#!/usr/bin/env node
// title-status-label-eval.mts - runs the status label (title-status-label.mts) on real turn-end messages and
// compares each answer with the colour the owner should see.
//
//   node tools/hooks/title-status-label-eval.mts [cases.jsonl] [--runs N]
//
// A case is one JSON line: {"id": "...", "asked": "<the prompt that began the turn>", "final": "<the last message>",
// "want": "DONE|ANSWER|ACTION|STUCK|RUNNING", optional "page": true and "running": true for the notes the hook adds
// when a page waits on him or its own background work runs}. The default file is <repo>/.cache/title-status/label-cases.jsonl,
// git-ignored: real chat texts stay off the public repo. Each case runs N times (default 2) through `claude -p` on the
// hook's model; exit 1 when any run names another label. "want" may name two labels ("DONE|ANSWER") for a final that
// reads either way. A case that wants STUCK takes RUNNING too when nothing runs, as the hook turns it (title-status.test.ts).
// Why (2026-12-10): a finished chat whose commits waited for the last chat to push showed 🟠, and only a model call
// can say which label a message gets.

import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { field } from './narrow.mts'
import { STATUS_MODEL, STATUS_SYSTEM, statusPrompt } from './title-status-label.mts'

type Case = { id: string; asked: string; final: string; want: string; page: boolean; running: boolean }
const args = process.argv.slice(2)
const runsAt = args.indexOf('--runs')
const runs = runsAt >= 0 ? Number(args[runsAt + 1] ?? '2') : 2
const file = args.find((a, i) => !a.startsWith('--') && i !== runsAt + 1) ?? resolve(import.meta.dirname, '../../.cache/title-status/label-cases.jsonl')
const toCase = (v: unknown, n: number): Case => {
  const s = (k: string): string => {
    const x = field(v, k)
    if (typeof x !== 'string') throw new Error(`case ${n}: "${k}" is not a string`)
    return x
  }
  return { id: s('id'), asked: s('asked'), final: s('final'), want: s('want'), page: field(v, 'page') === true, running: field(v, 'running') === true }
}
// PowerShell 5.1's Out-File writes a BOM, which JSON.parse rejects on the first line.
const cases: Case[] = readFileSync(file, 'utf8').replace(/^﻿/u, '').split('\n').filter((l) => l.trim() !== '').map((l, n): Case => toCase(JSON.parse(l), n + 1))
const tmp = mkdtempSync(join(tmpdir(), 'ts-label-'))
const sys = join(tmp, 'system.txt')
writeFileSync(sys, STATUS_SYSTEM)

function label(c: Case): Promise<string> {
  return new Promise((done) => {
    // --safe-mode: no plugin hooks in these one-off calls, the same flag compact-old.mts uses.
    const p = spawn('claude', ['-p', '--model', STATUS_MODEL, '--effort', 'low', '--system-prompt-file', sys, '--safe-mode', '--output-format', 'json'], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d: Buffer) => { out += d.toString() })
    const kill = setTimeout(() => { p.kill() }, 120_000)
    p.on('close', () => {
      clearTimeout(kill)
      let text = ''
      // An API error (2026-12-11: the weekly limit) comes back as a result text too; read as a label it gave "YOUR".
      let error = false
      try { const j: unknown = JSON.parse(out); text = typeof j === 'object' && j !== null && 'result' in j ? String(j.result) : ''; error = typeof j === 'object' && j !== null && 'is_error' in j && j.is_error === true } catch { text = out }
      done(error ? `!${text.slice(0, 60)}` : /[A-Z]{4,}/u.exec(text.toUpperCase())?.[0] ?? `?${text.slice(0, 40)}`)
    })
    p.stdin.end(statusPrompt(c.asked, c.final, c.page, c.running))
  })
}

const jobs = cases.flatMap((c) => Array.from({ length: runs }, () => c))
const got: string[] = []
const width = 6
let next = 0
await Promise.all(Array.from({ length: width }, async () => {
  while (next < jobs.length) {
    const i = next++
    const c = jobs[i]
    if (c !== undefined) got[i] = await label(c)
  }
}))
rmSync(tmp, { recursive: true, force: true })

let bad = 0
cases.forEach((c, k) => {
  const answers = got.slice(k * runs, (k + 1) * runs)
  const want = c.want.split('|')
  const ok = answers.every((a) => want.includes(a) || (a === 'RUNNING' && !c.running && want.includes('STUCK')))
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.id}: want ${c.want}, got ${answers.join(' ')}`)
})
console.log(`${cases.length - bad} of ${cases.length} cases, ${runs} runs each`)
process.exit(bad === 0 ? 0 : 1)
