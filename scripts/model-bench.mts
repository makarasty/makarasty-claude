#!/usr/bin/env node
// model-bench.mts - score and price of each model at each reasoning effort, from a public benchmark, to re-read the map in
// docs/MODELS.md when a new model comes out. It prints; the map is changed by whoever reads it, because a gap can be noise.
//
//   node scripts/model-bench.mts              the newest models, one row per effort
//   node scripts/model-bench.mts --all        every model in the file
//   node scripts/model-bench.mts --selftest
//
// Source: CursorBench (ambiguous multi-file tasks from real coding sessions) as Epoch AI republishes it, CC-BY 4.0, no key.
// Epoch ships its benchmarks only as one zip, so the one file is cut out of it here: Git Bash tar cannot read a zip.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

const URL_ZIP = 'https://epoch.ai/data/benchmark_data.zip'
const FILE = 'cursorbench_external.csv'
const MONTHS = 6

export type Row = { model: string; effort: string; score: number; cost: number | undefined; released: string; maker: string }

/** One file of a zip, found through the central directory: the local header may leave the sizes at 0. */
export function unzipOne(zip: Buffer, name: string): string | undefined {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) return undefined
  let at = zip.readUInt32LE(end + 16)
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLen = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42)
    const file = zip.toString('utf8', at + 46, at + 46 + nameLen)
    if (file === name || file.endsWith(`/${name}`)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const body = zip.subarray(start, start + size)
      return (method === 0 ? body : inflateRawSync(body)).toString('utf8')
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return undefined
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]]
  for (const m of text.replace(/^\uFEFF/u, '').matchAll(/("(?:[^"]|"")*"|[^,\r\n]*)(,|\r?\n|$)/gu)) {
    const [whole, cell = '', sep = ''] = m
    if (whole === '') break
    rows.at(-1)?.push(cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell)
    if (sep !== ',' && sep !== '') rows.push([])
  }
  const [head = [], ...body] = rows
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

export function toRows(csv: string): Row[] {
  return parseCsv(csv).flatMap((r) => {
    const id = r['Model version'] ?? '', score = Number(r['Score'])
    if (id === '' || r['Score'] === '' || !Number.isFinite(score)) return []
    const effort = (r['Reasoning level'] ?? '').toLowerCase().replace('extra high', 'xhigh'), cost = Number(r['Cost per task'])
    const model = effort !== '' && id.toLowerCase().endsWith(`_${effort}`) ? id.slice(0, -effort.length - 1) : id
    return [{ model, effort, score: score <= 1 ? score * 100 : score, cost: r['Cost per task'] === '' || !Number.isFinite(cost) ? undefined : cost, released: r['Release date'] ?? '', maker: r['Organization'] ?? '' }]
  })
}

/** Claude models with numbers that docs/MODELS.md does not name yet. */
export const unlisted = (rows: readonly Row[], roster: string, since: string): string[] =>
  [...new Set(rows.filter((r) => r.maker === 'Anthropic' && r.released >= since && !roster.includes(r.model)).map((r) => r.model))]

function selftest(): void {
  const csv = 'Model version,Score,Reasoning level,Cost per task,Release date,Organization,Note\r\n' +
    'claude-x-9_medium,0.586,Medium,2.56,2030-01-02,Anthropic,"a, ""b"""\r\nclaude-x-9_xhigh,0.61,Extra High,,2030-01-02,Anthropic,\r\nbroken,,Low,1,2030-01-01,OpenAI,\r\n'
  const rows = toRows(csv)
  assert.deepEqual(rows.map((r) => [r.model, r.effort, r.score.toFixed(1), r.cost]), [['claude-x-9', 'medium', '58.6', 2.56], ['claude-x-9', 'xhigh', '61.0', undefined]])
  assert.equal(parseCsv(csv)[0]?.['Note'], 'a, "b"')
  assert.deepEqual(unlisted(rows, 'claude-x-8', '2029-01-01'), ['claude-x-9'])
  assert.deepEqual(unlisted(rows, '`claude-x-9`', '2029-01-01'), [])
  const body = deflateRawSync(Buffer.from(csv)), n = Buffer.from(`data/${FILE}`)
  const local = Buffer.alloc(30); local.writeUInt16LE(n.length, 26)
  const dir = Buffer.alloc(46); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(body.length, 20); dir.writeUInt16LE(n.length, 28)
  const tail = Buffer.alloc(22); tail.set([0x50, 0x4b, 5, 6]); tail.writeUInt16LE(1, 10); tail.writeUInt32LE(local.length + n.length + body.length, 16)
  const zip = Buffer.concat([local, n, body, dir, n, tail])
  assert.equal(unzipOne(zip, FILE), csv)
  assert.equal(unzipOne(zip, 'other.csv'), undefined)
  console.log('model-bench selftest: ok')
}

async function main(): Promise<void> {
  const res = await fetch(URL_ZIP, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${URL_ZIP}: HTTP ${res.status}`)
  const csv = unzipOne(Buffer.from(await res.arrayBuffer()), FILE)
  if (csv === undefined) throw new Error(`${FILE} is no longer in ${URL_ZIP}`)
  const since = process.argv.includes('--all') ? '' : new Date(Date.now() - MONTHS * 30 * 864e5).toISOString().slice(0, 10)
  const all = toRows(csv), rows = all.filter((r) => r.released >= since)
  if (rows.length === 0) throw new Error(`no rows since ${since}: the columns of ${FILE} may have changed`)
  const order = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  const best = new Map<string, number>()
  for (const r of rows) best.set(r.model, Math.max(best.get(r.model) ?? 0, r.score))
  rows.sort((a, b) => (best.get(b.model) ?? 0) - (best.get(a.model) ?? 0) || a.model.localeCompare(b.model) || order.indexOf(a.effort) - order.indexOf(b.effort))
  console.log('CursorBench via Epoch AI (CC-BY 4.0). Score 0-100, API price per task; a gap of 2-3 points may be noise.\n')
  for (const r of rows) console.log(`${r.model.padEnd(30)} ${r.effort.padEnd(8)} ${r.score.toFixed(1).padStart(5)}  ${(r.cost === undefined ? '-' : `$${r.cost.toFixed(2)}`).padStart(7)}  ${r.released}`)
  const missing = unlisted(rows, readFileSync(new URL('../docs/MODELS.md', import.meta.url), 'utf8'), since)
  if (missing.length > 0) console.log(`\nNot in docs/MODELS.md yet: ${missing.join(', ')}. Re-read "Which model for which work" there.`)
}

if (process.argv.includes('--selftest')) selftest()
else if (import.meta.main) await main()
