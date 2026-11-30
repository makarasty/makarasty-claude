import { expect, test } from 'claude-code/testing'
import { MESSAGE, check } from './generated-guard.ts'

const H = '0'.repeat(64)
const MANIFEST = [`${H}  scripts/design-probe.js`, `${H}  scripts/design-probe.ts`, `${H}  tools/skills/report/ask.js`, `${H}  tools/skills/report/ask.ts`, ''].join('\n')
const CWD = 'C:\\Users\\dev\\proj'

test('a listed compiled file is refused, whatever the spelling of its path', () => {
  for (const p of [`${CWD}\\scripts\\design-probe.js`, `${CWD}/scripts/design-probe.js`, 'scripts/design-probe.js', './scripts/design-probe.js',
    `${CWD}\\tools\\skills\\report\\ask.js`, `${CWD.toUpperCase()}\\SCRIPTS\\Design-Probe.JS`, '/c/Users/dev/proj/scripts/design-probe.js', `${CWD}\\src\\..\\scripts\\design-probe.js`]) {
    expect([p, check(p, CWD, MANIFEST)]).toEqual([p, MESSAGE])
  }
  expect(MESSAGE).toBe('compiled browser script (listed in src/build.sha256): edit the .ts beside it, then npm run build --prefix src')
})

test('an unlisted file, a listed source, a file outside the folder and a sibling folder pass', () => {
  for (const p of [`${CWD}\\scripts\\other.js`, `${CWD}\\scripts\\design-probe.ts`, `${CWD}\\scripts\\fleet.mts`, `${CWD}\\README.md`, 'C:\\Users\\dev\\elsewhere\\scripts\\design-probe.js',
    'C:\\Users\\dev\\proj2\\scripts\\design-probe.js', `${CWD}\\x\\scripts\\design-probe.js`]) {
    expect([p, check(p, CWD, MANIFEST)]).toEqual([p, null])
  }
})

test('no manifest or an empty one: allowed', () => {
  expect(check(`${CWD}\\scripts\\design-probe.js`, CWD, null)).toBeNull()
  expect(check(`${CWD}\\scripts\\design-probe.js`, CWD, '')).toBeNull()
})
