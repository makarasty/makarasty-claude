import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { turnOpen } from './turn-open.mts'

// Run by push-wave.ts with the fresh transcripts as arguments: prints how many have an open turn. A hook cannot read a
// file's end ($.fs.read reads whole files and refuses over 4 MiB), so this runs in its own node.
const TAIL_BYTES = 256 * 1024
let n = 0
for (const f of process.argv.slice(2)) {
  try {
    const fd = openSync(f, 'r')
    const size = fstatSync(fd).size, len = Math.min(size, TAIL_BYTES)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    closeSync(fd)
    if (turnOpen(buf.toString('utf8'))) n++
  } catch { n++ } // unreadable: counted as working (turn-open.mts)
}
console.log(n)
