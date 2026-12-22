#!/usr/bin/env node
// fleet-contract.mts - the second thing only the harness can see: a worker about to change a name
// something outside this repository depends on.
//
// Measured on one project's runs: three changes shipped to `main` that were correct inside the repository
// and broke somebody outside it. Two endpoints moved behind session authentication, so every unauthenticated
// caller - including monitoring nobody in the run could see - started getting 401 instead of data. A history
// clear moved onto an event that also fires on a console `load`, so a restart followed by loading an
// autosave began truncating history that had survived it before. A detector was deleted rather than
// repaired, and the config comment rewritten with it forced six servers to rewrite their configuration file
// on next boot, dropping the operator's own comments. All three were reasoned about carefully. None was
// asked about, because asking was a matter of taste - and the same runs asked 86 questions and got 85
// answers, so the operator was there and answering the whole time.
//
// Taste is not the missing piece. A refusal is. This blocks the edit and gives the worker two ways past it,
// both of which take one command: file the question, or record the decision. What it will not allow is the
// third thing, which is the change going in with nobody outside the worker's own context knowing.
//
// Deliberately timid, on the same principle as fleet-guard.mts:
//   - not an edit, no fleet, no chip registered, or no contract surface generated -> exit 0
//   - the worker already asked about this name, or already recorded a decision on it -> exit 0
//   - it blocks a given name once per chat session and once per subagent (the once-marker is keyed by the agent), and records that it did
// Exit 2 with a sentence on stderr is Claude Code's "do not run this tool, here is why".

import fs from 'node:fs';
import path from 'node:path';
import { findRuns, chipOf, rel, pauseGate, parsePayload } from './run-dir.mts';
import type { HookPayload } from './run-dir.mts';
import { filled, isObj, nonEmpty, parseJson } from './safe.mts';

interface EditInput { file_path?: string; content?: string; old_string?: string; new_string?: string; replace_all?: boolean; edits?: EditInput[] }
interface Surface { kind: string; token: string }

const bail: () => never = () => process.exit(0);

let payload: HookPayload = {};
try {
  const raw = fs.readFileSync(0, 'utf8');
  payload = parsePayload(raw);
} catch { bail(); }

const tool = payload.tool_name ?? '';
if (!/^(Edit|Write|MultiEdit|NotebookEdit)$/u.test(tool)) bail();

const session = filled(payload.session_id) ?? process.env['CLAUDE_CODE_SESSION_ID'] ?? '';
if (!session) bail();

// A pause first: it is one readdir when nothing is paused, and an edit is exactly what a paused worker must
// not make once its grace is over.
const held = pauseGate(payload);
if (nonEmpty(held)) { process.stderr.write(held + '\n'); process.exit(2); }

// A notebook edit is held by a pause like any other edit; it names a notebook, not a file on the contract
// surface, so past the pause there is nothing for the rest of this hook to compare.
if (tool === 'NotebookEdit') bail();

const input: EditInput = payload.tool_input ?? {};
const target = input.file_path ?? '';

const { fleetDir, runs } = findRuns(filled(payload.cwd) ?? process.cwd());
if (!nonEmpty(fleetDir)) bail();
const { run, chip } = chipOf(runs, session, payload.agent_id);
// A once-marker per agent: subagents of one chat are separate workers, each told once.
const who = nonEmpty(payload.agent_id) ? `${session}.${payload.agent_id}` : session;
if (!nonEmpty(run) || !nonEmpty(chip)) bail();

// The surface is generated per project and edited by hand. Absent means this project has not opted in, and
// a hook that invents a contract surface would block on names nobody promised anything about.
let surface: Surface[] = [];
try {
  surface = fs.readFileSync(path.join(fleetDir, 'contract-surface.txt'), 'utf8')
    .split(/\r?\n/u) // the file is committed, and a checkout with autocrlf hands it back with CRLF
    .filter((l) => l !== '' && !l.startsWith('#'))
    .flatMap((l): Surface[] => { const [kind = '', token] = l.split('\t'); return nonEmpty(token) ? [{ kind, token }] : []; });
} catch { bail(); }
if (!surface.length) bail();

// A name is at risk when the edit removes it from the text it was in. Present on both sides is a line being
// worked around it; present on neither is an edit that never touched it.
//
// Whole files are compared, not the edit's two fragments: a narrow `old_string` - `/status'` becoming
// `/statistics'` - never holds the whole token, so its fragments say nothing was removed. The fragments are
// only the fallback, for a file this cannot read or one that does not hold the text the edit names.
let existing: string | null = null;
try { existing = fs.readFileSync(path.resolve(filled(payload.cwd) ?? process.cwd(), target), 'utf8'); } catch { /* new, or unreadable */ }

// One replacement the way the Edit tool makes it; null when the text does not hold `old_string`.
const apply = (text: string | null, { old_string: o = '', new_string: n = '', replace_all: all }: EditInput = {}): string | null => {
  if (text === null || !o || !text.includes(o)) return null;
  return all === true ? text.split(o).join(n) : text.replace(o, () => n);
};

// The model writes LF: on a CRLF file its old_string matched nothing, and moving a route inside the file
// read as removing it.
const base = existing?.includes('\r\n') === true ? existing.replace(/\r\n/gu, '\n') : existing;
const sides: [string | null, string][] = [];
if (tool === 'Write') {
  if (base === null) bail(); // a new file promises nothing yet
  sides.push([base, input.content ?? '']);
} else {
  const edits = tool === 'Edit' ? [input] : input.edits ?? [];
  const after = edits.reduce(apply, base);
  if (after === null) {for (const e of edits) sides.push([e.old_string ?? '', e.new_string ?? '']);}
  else {sides.push([base, after]);}
}

// Every kind needs its end guarded, not only identifiers. A plain substring count says `/api/server/status`
// survived an edit that replaced it with `/api/server/statistics`, which is the rename most likely to be
// made and the one this exists to catch.
// The start is guarded too (`/status` -> `/v1/status`, `cache.ttl` -> `app.cache.ttl`), an event's dots and
// colons are part of its name (`order.created` -> `order.created.v2`), and a config key may be followed by
// its `:` (YAML) where a route may not.
const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const tokenRe = ({ kind, token }: Surface): RegExp => {
  const t = escape(token);
  // A `.` or `:` that ends a sentence (`Moving /api/x.`) is punctuation, not more of the name: only when a
  // space, a quote, a closing bracket or the end follows it (`/api/x.{format}`, `/api/x:${verb}` are other
  // names). `$` is a character of a JS name, which `\b` does not see.
  // A route may follow a full URL's host (`https://h.com/api/x`), and an event a namespace (`topic:`).
  const stop = '(?![\\s\'"`)\\]}>,;*.!?”’]|$)';
  if (kind === 'export') return new RegExp(`(?<![\\w$])${t}(?![\\w$])`, 'gu');
  if (kind === 'event') return new RegExp(`(?<![\\w.-])${t}(?![\\w-]|[.:]${stop})`, 'gu');
  if (kind === 'route') return new RegExp(`(?:(?<![\\w./-])|(?<=:\\/\\/[\\w.:-]+))${t}(?![\\w/-]|[.:]${stop})`, 'gu');
  return new RegExp(`(?<![\\w./-])${t}(?![\\w/-]|\\.${stop})`, 'gu');
};
const occurrences = (hay: string | null, s: Surface): number => {
  if (!nonEmpty(hay)) return 0;
  const re = tokenRe(s);
  let n = 0;
  while (re.exec(hay)) n++;
  return n;
};

const atRisk: Surface[] = [];
for (const s of surface) {
  for (const [before, after] of sides) {
    const was = occurrences(before, s);
    if (was && occurrences(after, s) < was) { atRisk.push(s); break; }
  }
}
if (!atRisk.length) bail();

// Already accounted for. Both channels count: a question filed for a person to answer, and a decision the
// worker recorded and carried on from. Either way the name is visible outside this session.
// The very name, not a longer one that contains it: a decision about `/api/users/:id` let `/api/users` go.
const accountedFor = (s: Surface): boolean => {
  const hunt = (p: string): boolean => { try { return occurrences(fs.readFileSync(p, 'utf8'), s) > 0; } catch { return false; } };
  try { for (const f of fs.readdirSync(path.join(run, 'ask'))) if (hunt(path.join(run, 'ask', f))) return true; } catch { /* none filed */ }
  try {
    for (const l of fs.readFileSync(path.join(run, 'decisions.jsonl'), 'utf8').split('\n')) {
      try { const row = parseJson(l); if (isObj(row) && row['token'] === s.token) return true; } catch { /* a torn line decides nothing */ }
    }
  } catch { /* none decided */ }
  return false;
};
const unaccounted = atRisk.filter((s) => !accountedFor(s));
if (!unaccounted.length) bail();

// Once per name per session. A hook that cannot remember what it has already said repeats itself every turn,
// and a worker that cannot get past it stops trusting it and starts working around it.
const first = unaccounted.find((s) => {
  const mark = path.join(run, 'chips', `${who}.contract-${Buffer.from(s.token).toString('hex').slice(0, 40)}`);
  if (fs.existsSync(mark)) return false;
  // One chat registers no chip, so chips/ may not exist yet: a write that threw here let every edit through.
  try { fs.mkdirSync(path.dirname(mark), { recursive: true }); fs.writeFileSync(mark, new Date().toISOString()); } catch { return false; }
  return true;
});
if (!first) bail();

const runPath = rel(run);
// The token is a string from the repository, and the line below is offered as a command to run.
const sq = (s: string): string => s.replaceAll("'", "'\\''");
process.stderr.write(
  `This edit removes \`${first.token}\` from ${path.basename(target) || 'the file'}, and that name is on this project's ` +
  `contract surface as a ${first.kind}: something outside this repository may be reading it. ` +
  `Nothing here says you are wrong - it says nobody outside your context knows yet.\n\n` +
  `Take one of the two, then make the edit again:\n\n` +
  `  Ask, if a person's answer would change what you do:\n` +
  `    write "${runPath}/ask/${chip}-<n>.md" naming ${first.token}, what breaks, and your recommendation, then ${chip.startsWith('agent-') ? 'return and report it' : 'take another task'}\n\n` +
  `  Decide, if it would not:\n` +
  `    echo '${sq(`{"token":${JSON.stringify(first.token)},"why":"<why this is safe, and what would have to be true for it not to be>"}`)}' |\n` +
  `      node <plugin>/scripts/fleet-gate.mts decide "${runPath}" ${chip}\n\n` +
  `Both are one line and both put the change in front of the operator before the run lands. ` +
  `Either one lets this edit through; this name will not be raised again in this session.\n`
);
process.exit(2);
