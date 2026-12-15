// The live-looking secret patterns shared by the secret-guard hook (a write into a project file) and the codex skill (a
// prompt about to leave for another vendor). Plain module, no host API, so a script and a function hook can both load it.
// Why each pattern and fake marker is shaped as it is: the header of secret-guard.ts.

export type Kind = { kind: string; re: RegExp; ok?: (body: string, whole: string) => boolean }
// The first group of each pattern is the token body, the part the fake markers are judged on.
const NL = String.raw`(?:\r?\n|(?:\\r)?\\n)` // a real line break, or one escaped inside a notebook's JSON
export const KINDS: Kind[] = [
  { kind: 'Anthropic API key', re: /(?<![A-Za-z0-9])sk-ant-([A-Za-z0-9_-]{20,})/gu },
  { kind: 'OpenAI-style API key', re: /(?<![A-Za-z0-9])sk-(?:proj-)?([A-Za-z0-9_-]{20,})/gu, ok: (b, w) => b.length >= 32 && /\d/u.test(b) && /[A-Z]/u.test(b) && (w.startsWith('sk-proj-') || !b.slice(8).includes('-')) },
  { kind: 'GitHub token', re: /(?<![A-Za-z0-9])gh[pousr]_([A-Za-z0-9]{36,})/gu },
  { kind: 'GitHub fine-grained token', re: /(?<![A-Za-z0-9])github_pat_([A-Za-z0-9_]{22,})/gu },
  { kind: 'AWS access key id', re: /(?<![0-9A-Z])(?:AKIA|ASIA)([0-9A-Z]{16})(?![0-9A-Z])/gu },
  { kind: 'Slack token', re: /(?<![A-Za-z0-9])xox[abposr]-([A-Za-z0-9-]{10,})/gu },
  { kind: 'Stripe key', re: /(?<![A-Za-z0-9])sk_(?:live|test)_([A-Za-z0-9]{16,})/gu },
  { kind: 'npm token', re: /(?<![A-Za-z0-9])npm_([A-Za-z0-9]{36})(?![A-Za-z0-9])/gu },
  { kind: 'GitLab token', re: /(?<![A-Za-z0-9])glpat-([A-Za-z0-9_-]{20,})/gu },
  { kind: 'SendGrid API key', re: /(?<![A-Za-z0-9])SG\.([A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})/gu },
  { kind: 'Telegram bot token', re: /(?<!\w)\d{8,10}:([A-Za-z0-9_-]{35})(?![A-Za-z0-9_-])/gu },
  { kind: 'Discord webhook URL', re: /https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/([A-Za-z0-9_-]{30,})/gu },
  // The header, then (after optional `Proc-Type: ...` lines) a first base64 line.
  { kind: 'private key (PEM)', re: new RegExp(String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[ \t]*${NL})+(?:[A-Za-z-]+: [^\r\n\\]*${NL})*([A-Za-z0-9+/=]{32,})`, 'gu') },
]

const FAKE = /xxxx|your_|example|dummy|fake|decoy|test|123456789|abcdefghij/iu
const FAKE_IN_TESTS = /mock|sample|demo|placeholder|abcdef|123456|987654|9f8e7d|4eC39HqLyjWDarjtT1zdp7dc/iu
// Six or more ascending or descending characters in a row (abcdef, 654321).
function stepped(body: string): boolean {
  const b = body.toLowerCase()
  for (let dn = 1, i = 1, up = 1; i < b.length; i++) {
    const d = b.charCodeAt(i) - b.charCodeAt(i - 1)
    up = d === 1 ? up + 1 : 1
    dn = d === -1 ? dn + 1 : 1
    if (up >= 6 || dn >= 6) return true
  }
  return false
}
const RUN = /(.)\1{9}/u

// The first live-looking secret in `text`, or null. `inTests`: the file is a test or fixture. `old`: text the
// change replaces or overwrites; a token it already holds is not new.
export type Hit = { kind: string; mask: string }
export function find(text: string, inTests = false, old = ''): Hit | null {
  for (const { kind, re, ok } of KINDS) {
    for (const m of text.matchAll(re)) {
      const body = m[1] ?? ''
      if (FAKE.test(body) || RUN.test(body) || (inTests && (FAKE_IN_TESTS.test(body) || stepped(body))) || (ok && !ok(body, m[0])) || (old && old.includes(m[0]))) continue
      return { kind, mask: `${m[0].slice(0, 4)}...` }
    }
  }
  return null
}
