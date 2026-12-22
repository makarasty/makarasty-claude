// packet.mts - a diff as one block of text for a reviewer with no tools: the change with wide context, source files only,
// contact details and ids masked. codex.mts sends it for a repo whose files Codex must not read, or with --packet.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { find as findSecret } from '../../hooks/secrets.mts';

export interface Target {
  readonly base?: string | undefined;
  readonly head?: string | undefined;
  readonly commit?: string | undefined;
  readonly paths: readonly string[];
}

export interface Packet {
  readonly text: string;
  readonly files: readonly string[];
  readonly skipped: readonly string[];
  readonly masked: number;
  readonly secret?: string | undefined;
}

// Only file types that hold code. Documents, data, logs and pictures are where a real person's record would sit, so a
// new type is left out until someone adds it here.
const SOURCE = /\.([cm]?[jt]sx?|vue|s?css|py|go|rs|java|kt|cs|rb|php|sql|graphql|rules|sh|ps1)$/iu;
const DATA_DIR = /(^|\/)(fixtures?|seeds?|exports?|dumps?|uploads?|recordings?|__snapshots__|tmp|logs?)\//iu;
const TEST = /(\.|\/|^)(tests?|spec|__tests__)(\.|\/)/iu;
export const sendable = (path: string): boolean => SOURCE.test(path) && !DATA_DIR.test(path);

// A value may follow an escaped line break in a string ("Call:\\n415-555-0134"), where the n is no word before it.
const START = String.raw`(?:(?<=\\[nrt])|(?<![\w.-]))`;
const MASKS: readonly (readonly [RegExp, string])[] = [
  [/(?<=:\/\/)[^\s:/@'"`]+:[^\s/@'"`]+(?=@)/gu, 'login'],
  [/(?<![\w-])AIza[\w-]{35}/gu, 'key'],
  // the local part is capped: unbounded, a long base64 string in a diff is quadratic
  [/[\w.+-]{1,64}@(?!(?:example\.(?:com|org|net)|localhost|test)\b)(?:[\w-]+\.)+(?!test\b|invalid\b)[a-z]{2,}/giu, 'email'],
  [new RegExp(String.raw`${START}\d{3}-\d{2}-\d{4}(?![\w-])`, 'gu'), 'ssn'],
  // A US Medicare id: 11 places, letters and digits in fixed positions.
  [new RegExp(String.raw`${START}[1-9][A-HJ-NP-Z][0-9A-HJ-NP-Z]\d[- ]?[A-HJ-NP-Z][0-9A-HJ-NP-Z]\d[- ]?[A-HJ-NP-Z]{2}\d{2}(?![\w-])`, 'giu'), 'medicare id'],
  [new RegExp(String.raw`${START}(?:\+\d{11,14}|\+1 ?\d{10}|(?:\+?1[-. ]?)?(?:\(\d{3}\) ?|\d{3}[-. ])\d{3}[-. ]\d{4})(?![\w-])`, 'gu'), 'phone'],
  // Ten bare digits are a phone only inside quotes and with a real US area code: elsewhere they are ids and timestamps.
  [/(?<=['"`])1?[2-9]\d{2}[2-9]\d{6}(?=['"`])/gu, 'phone'],
];
// Each distinct value keeps its own number, so a test that two ids differ still reads as two ids. With `diff`, the sign
// that starts a line is left out: the minus of a removed line is no part of the value after it.
export function mask(text: string, diff = false): { text: string; masked: number } {
  const seen = new Map<string, string>();
  let masked = 0;
  const one = (s: string): string =>
    MASKS.reduce((t, [re, as]) => t.replace(re, (hit) => {
      masked++;
      const name = seen.get(hit) ?? `<${as} ${seen.size + 1}>`;
      seen.set(hit, name);
      return name;
    }), s);
  const out = text.split('\n').map((l) => (diff && /^[-+ ]/u.test(l) ? l.charAt(0) + one(l.slice(1)) : one(l))).join('\n');
  return { text: out, masked };
}

// 40 lines around each hunk: usually the whole function, so the reviewer sees the guard above the change.
const CONTEXT = '-U40';
export function buildPacket(repo: string, t: Target): Packet {
  const real = (p: string): string => realpathSync.native(p);
  const at = (dir: string, args: readonly string[]): string => execFileSync('git', ['-C', dir, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 256 << 20, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const root = real(at(repo, ['rev-parse', '--show-toplevel']).trim());
  const git = (args: readonly string[]): string => at(root, args);
  // The names are from the root, and a [slug].ts in them is a name, not a pattern.
  const spec = (f: string): string => `:(top,literal)${f}`;
  const only = t.paths.length > 0 ? ['--', ...t.paths.map((p) => spec(relative(root, resolve(real(repo), p)).split(sep).join('/')))] : [];
  // --no-ext-diff and --no-textconv: a diff driver set in the repo could print what the source filter would drop.
  const flags = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative'];
  let range: string[];
  if (t.commit !== undefined) range = ['show', '--format=', '-m', '--first-parent', ...flags, git(['rev-parse', '--verify', `${t.commit}^{commit}`]).trim()];
  else if (t.base === undefined) range = ['diff', ...flags, 'HEAD'];
  // Without --head the packet is what the branch holds now, uncommitted work included, as the native review reads it.
  else range = ['diff', ...flags, ...(t.head === undefined ? [git(['merge-base', t.base, 'HEAD']).trim()] : [`${t.base}...${t.head}`])];
  const list = (args: readonly string[]): string[] => git(args).split('\0').filter((x) => x !== '');
  const names = list([...range, '--name-only', '-z', ...only]);
  const fresh = t.commit === undefined && t.head === undefined ? list(['ls-files', '--others', '--exclude-standard', '-z', ...only]) : [];
  const changed = names.filter(sendable);
  // An untracked .sql is as likely a dump as a migration, a NUL byte means UTF-16 or binary where no mask works, and a
  // link can lead out of the repo.
  const added = fresh.flatMap((f): { f: string; text: string }[] => {
    if (!sendable(f) || /\.sql$/iu.test(f) || !real(join(root, f)).startsWith(root + sep)) return [];
    const b = readFileSync(join(root, f));
    return b.includes(0) ? [] : [{ f, text: b.toString('utf8') }];
  });
  const sent = [
    ...changed.map((f) => ({ f, text: git([...range, CONTEXT, '--', spec(f)]), diff: true })),
    ...added.map((x) => ({ f: x.f, text: `new file ${x.f}\n${x.text}`, diff: false })),
  ].filter((x) => x.text.trim() !== '');
  let secret: string | undefined;
  const parts = sent.map((x) => {
    // A key in a removed or unchanged line has the line's sign inside it, so the text is also searched without signs.
    const hit = findSecret(x.text, TEST.test(x.f)) ?? findSecret(x.text.replace(/^[-+ ]/gmu, ''), TEST.test(x.f));
    if (hit !== null) secret ??= `${x.f} holds what looks like a ${hit.kind} (${hit.mask})`;
    return x.text;
  });
  // One pass over the whole text keeps one number per value across files; the sign of a diff line is cut in mask().
  const m = mask(parts.join('\n'), true);
  const files = sent.map((x) => x.f);
  return { text: m.text, files, skipped: [...names, ...fresh].filter((f) => !files.includes(f)), masked: m.masked, secret };
}

export const REVIEW_ASK = `You review one finished code change as an independent second reviewer. Below is the diff with wide context. You have no tools and cannot open files: judge from the text. Placeholders like <phone 1> stand for masked values, one number per distinct value.

Look for defects that give a wrong result for a real input or sequence of events: a guard one case walks around, an empty value treated as absent, state written before the work it records, records written before this change that lack a new field, an error swallowed while the work is marked done, a missing permission check, a lost update, what the removed lines used to protect.
Leave out style, naming, missing tests and anything a compiler or linter reports. When a finding depends on code you cannot see, say which code. Finding nothing is a fine answer.

Answer with the findings only, worst first, one per line:
path:line: [high|med]: the problem. breaks on: the input or sequence. fix: the smallest change.
`;
