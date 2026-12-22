import type { Register } from 'claude-code'
import { must, asText, field, fieldsOf } from './narrow.mts'

// "Done" with no check behind it: the person's most repeated correction («ты уверен?», «перепроверь», «я не верю, что
// ты всё починил»: about 47 of 181 complaints 2026-06..11 [M73], docs/COMPLAINTS.md C01). The end-of-turn box is
// refused once when this chat edited code since its last passing box, ran nothing that checks it after the last edit,
// and the recap says it is done, fixed or works without saying what was not checked. A second call passes: the guard
// asks for a check, it never traps a turn. Docs (.md, .txt) and scratch or temp files need no run.
// A check is read from the command's words, not its exit code, so a failed test still counts as run.
// MAKARASTY_VERIFY_GUARD=off drops it.

export const MESSAGE =
  'Not wrapped up: this turn edited code and ran no check after the last edit, yet the recap says it is done, fixed or ' +
  'works. Run the cheapest check that would show it false (the scoped test, typecheck or build, the script itself, or ' +
  'open it in the browser: agent-browser-local for a local app), or say in the recap plainly what is not checked. Then call wrap_up again.'

const EDIT = /^(Edit|Write|MultiEdit|NotebookEdit)$/u
const NO_RUN = /\.(md|mdx|txt|rst)$|[\\/](scratchpad|Temp|tmp)[\\/]/iu
// A shell line that edits files in place.
const EDIT_CMD = /\bsed\s+(-[a-z]*i|--in-place)|\bsg\b[^|;&]*\s-U\b|\b(Set-Content|Add-Content|Out-File)\b|writeFileSync|\bgit\s+apply\b|\bperl\s+-[a-z]*i/iu
// A segment that checks: a test, typecheck, build, lint or format check, a script or app run, a request to it.
const CHECK = /\b(agent-browser(-local)?|test|tests|spec|vitest|jest|mocha|pytest|pester|phpunit|rspec|tsc|tsx|typecheck|lint|eslint|ruff|prettier|analyze|build|compile|selftest|verify|check|cargo|go|dotnet|gradle|gradlew|mvn|make|msbuild|xcodebuild|node|deno|bun|py|python3?|pwsh|powershell|npm|npx|pnpm|yarn|curl|wget|Invoke-WebRequest|iwr|claude)\b|\.(ps1|sh|py|mjs|js|ts)\b/iu
// A segment that only reads, installs or records: never a check, whatever words it holds.
const NOT_CHECK = /^\s*(git|cat|type|ls|dir|echo|Get-Content|gc|Get-ChildItem|gci|Select-Object|Select-String|grep|rg|find|head|tail|sed|awk|wc|less|more|stat|tree|cd|mkdir|cp|mv|rm|code|start|npm\s+(i|install|ci)\b|pnpm\s+(i|install|add)\b|yarn\s+(add|install)\b)\b/iu
const isCheck = (cmd: string): boolean => cmd.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/gu, '""').split(/&&|\|\||[;|\n]/u).some((s) => !NOT_CHECK.test(s) && CHECK.test(s))
// A claim of done, not "не готово" / "not done yet".
const DONE = /(?<!(?:не|ещё не|еще не|not|not yet|n't)\s)(готово|готов(?![а-яё])|исправил|исправлен|исправлено|починил|починен|почин(ено|ил)|работает|работают|сделано|сделал|\bdone\b|\bfixed\b|\bworks\b|\bpass(es|ed)\b|\bready\b|\bresolved\b|\bcompleted?\b)/iu
const ADMITS = /(не провер|не делал провер|провер[а-я]* не делал|not yet|не запуска|не гонял|не прогон|не прогнал|без проверки|не тестир|не смотрел|проверка пропущ|not (checked|verified|tested|run)|unverified|untested|no tests? (were |was )?run|did not (check|run|test|verify)|didn['’]?t (check|run|test|verify)|haven['’]?t (run|checked|tested)|wasn['’]?t (run|checked|tested|verified)|skipped)/iu

// The same once-only refusal for research: a reply that states numbers, versions or verdicts its subagents handed back
// with no source check after them. A report of 11-17 (c46c3894) said "такого хука нет" while verify-guard existed and
// "105 из 195 коммитов" for the inbox where 32 of 106 was true; the chat had run nine reads of its own, on other facts.
// So one or two hand-backs are covered by any own read, search, fetch or shell count after the last of them; three or
// more need a pass that checks them (a red team, a review, a subagent sent to verify), or «не проверено» on each line.
// Over 14 days it fires on 0.27% of turn ends, mostly reports built on subagents' numbers [M79].
// A reply with no subagent behind it is never read: the person's question answered from the repo is its own source.
export const RESEARCH =
  'Not finished: these lines state numbers or conclusions from subagents, and no source check ran after them. Check the ' +
  'sources (Read, Grep, a count, WebFetch), run /makarasty-tools:redteam, or write «не проверено» on those lines. Lines:'
// A line that claims: a percentage, money, "N из M", a count with "+", a verdict of existence, a cited study. Not a version
// and not "подтверждено": over 14 days version lines (a release, a dependency bump) and the chat's own "Подтверждено кодом"
// were most of the false fires.
const CLAIM = /(?<!\d)\d+(?:[.,]\d+)?\s?%|[$€£]\s?\d|\d\s?(?:\$|usd\b|долл)|(?<![\w.])\d+\+?\s+(?:из|of|out of)\s+\d+|(?<![\w.])\d{2,}\+(?!\w)|(?<![a-zа-яё])(?:(?:такого|такой|таких|этого)(?:\s+[а-яё]+)?\s+нет|нет такого|не существует|не найден[оа]?|does(?: not|n['’]t) exist|no such|исследовани[ея] показал|research shows|studies show|по данным|according to)(?![a-zа-яё])/iu
// The line says where it stands: unchecked, a guess, or a source named on it.
const SOURCED = /не провер|не подтвержд|не сверял|unverified|not (verified|checked|confirmed)|догадк|предполож|\bguess|проверил|сверил|посчитал|verified|checked|\[M\d+\]|https?:\/\/|\w\.\w+:\d+/iu
// A test result or a run's progress ("773 из 773 проходят", "28 of 54 tasks are done", "Gate reads 3 of 6"): the chat's
// own run says it, and over 14 days these were most of what fired on a fleet coordinator.
// The run word must stand next to the count: "не проходит без проверки" two clauses away is no test result.
const RUN_WORD = String.raw`тест[а-яё]*|tests?|прош(ли|ёл|ло)|проход[а-яё]*|pass[a-z]*|green|зелён[а-яё]*|упал[а-яё]*|fail[a-z]*|задач[а-яё]*|батч[а-яё]*|batch[a-z]*|маркер[а-яё]*|markers?|gate|прогон[а-яё]*|runs?|раунд[а-яё]*|rounds?|круг[а-яё]*|готов[а-яё]*|done|guarded|covered`
const PROGRESS = new RegExp(String.raw`(?<![a-zа-яё])(${RUN_WORD})(?![a-zа-яё])[^.\n]{0,25}\d+\s*(из|of|/)\s*\d+|(?<!\d)\d+\s*(из|of|/)\s*\d+[^.\n]{0,25}(?<![a-zа-яё])(${RUN_WORD})(?![a-zа-яё])`, 'iu')
export function claimLines(text: string): string[] {
  if (typeof text !== 'string' || text.length > 200000) return []
  return text.replace(/```[\s\S]*?```/gu, '').split(/\n/u).map((l) => l.trim()).filter((l) => CLAIM.test(l) && !SOURCED.test(l) && !PROGRESS.test(l))
}
// A pass that checks what came back: by its skill, or a subagent sent to verify, recount or red-team.
const VERIFY_SKILL = /(redteam|review|finish)$/u
const VERIFY_AGENT = /red.?team|verif|fact.?check|recount|пересч|перепровер|провер|ревью|review|audit the (claims|report)/iu
export type Research = { producers: number; own: number; warned: boolean; recap: string }
export const freshResearch = (): Research => ({ producers: 0, own: 0, warned: false, recap: '' })
let research = freshResearch()
// What a tool call does to the research state; `input` is the call's own fields.
export function noteTool(st: Research, tool: string, input: Record<string, unknown>): void {
  if (/^(Agent|Task)$/u.test(tool)) {
    const kind = asText(input['subagent_type'])
    // By its description only: a research brief often says "review" or "проверь" in passing (c46c3894's consults did).
    if (VERIFY_AGENT.test(asText(input['description'])) || /reviewer$/u.test(kind)) { st.producers = 0; st.warned = false }
    // A coder or a fleet lead hands back a change and its test run, not findings to repeat.
    else if (!/(coder|lead)$/u.test(kind)) { st.producers++; st.own = 0 }
  } else if (tool === 'Skill' && VERIFY_SKILL.test(asText(input['skill']))) { st.producers = 0; st.warned = false }
  else if (/^(Read|Grep|Glob|WebFetch|Bash|PowerShell|mcp__terminal__run_in_terminal)$/u.test(tool)) st.own++
}
// The lines that refuse this text, or none. A refusal is once: the next ending passes, and a passing ending with claims
// clears the hand-backs it was about.
export function researchRefusal(text: string, st: Research): string[] {
  if (!st.producers) return []
  const bad = claimLines(text)
  if (bad.length < 3) return []
  const verified = st.producers < 3 && st.own > 0
  if (st.warned || verified) { Object.assign(st, freshResearch()); return [] }
  st.warned = true
  return bad
}
const listed = (l: string[]) => l.slice(0, 4).map((x, i) => `\n${i + 1}. ${x.slice(0, 160)}`).join('')
// What this turn said: every assistant text since the message that started it (a prompt, a hand-back, a notification).
// The report is often not the last message: in c46c3894 a question and a note came after it.
type Msg = { role: string; text: string }
export function turnText(msgs: readonly Msg[]): string {
  let k = msgs.length
  while (k > 0 && !(must(msgs[k - 1]).role === 'user' && must(msgs[k - 1]).text.trim() && !must(msgs[k - 1]).text.trimStart().startsWith('<system-reminder>'))) k--
  return msgs.slice(k).filter((m) => m.role === 'assistant').map((m) => m.text).join('\n')
}
// The end of a main turn: gates.ts owns the one Stop hook and calls this after routes.ts.
export async function researchStop($: { env: { get(k: string): Promise<string | undefined> }; session: { messages(): Promise<readonly Msg[]> } }, e: { stop_hook_active?: boolean; last_assistant_message?: string }): Promise<string | undefined> {
  const recap = research.recap
  research.recap = ''
  if (e.stop_hook_active === true || !research.producers || (await $.env.get('MAKARASTY_VERIFY_GUARD')) === 'off') return undefined
  const said = turnText(await $.session.messages().catch(() => [])) || (e.last_assistant_message ?? '')
  const text = `${recap}\n${said}`
  const bad = researchRefusal(text, research)
  return bad.length ? RESEARCH + listed(bad) : undefined
}

// 2026-12-11, the person: «не запускает тесты … либо запускает слишком много»; 18 of 28 harsh "не доделал" complaints
// followed a report saying «не проверено» about something the chat could have checked [M100]. So "tests not run" no
// longer passes when a code file edited this turn has a test file beside it and no test command ran after that edit:
// the refusal names the narrow command. The full suite stays for a release, a large merge, the person's ask or CI.
// A reason the test cannot run here (a device, a login, a paid API, another OS) still passes.
const SRC = /\.([cm]?[jt]sx?|go|py)$/iu
const TEST_FILE = /\.(test|spec|selftest)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|[\\/])test_[^\\/]*\.py$/iu
const CANNOT_RUN = /нужен\s+(телефон|устройств|девайс|аккаунт|логин|вход|ключ|gpu|доступ)|нужна\s+(видеокарт|оплат|авторизац)|нет\s+(устройств|телефона|доступа|ключа|аккаунта)|требует\s+(устройств|телефон|логин|вход|оплат|платн|авторизац)|платн[а-яё]*\s+api|только\s+(на\s+)?(linux|macos|mac)\b|(linux|macos|mac)[- ]only|needs?\s+(a\s+|an\s+|the\s+)?(phone|device|login|sign-?in|account|paid|api\s+key|credentials|hardware|gpu)|requires?\s+(a\s+|an\s+)?(phone|device|login|sign-?in|account|paid|api\s+key|credentials|hardware|gpu)|paid\s+api|only\s+(runs\s+)?on\s+(linux|mac)/iu
// A segment that runs tests (a runner, `npm test`, a selftest script).
const TEST_RUN = /\b(vitest|jest|mocha|pytest|phpunit|rspec|pester|node\s+--test|bun\s+test|deno\s+test|go\s+test|cargo\s+test|dotnet\s+test|(npm|pnpm|yarn)\s+(run\s+)?test\w*|claude\s+plugin\s+test|[\w-]*selftest\w*)\b/iu
const NAMES_A_TEST = /[\w.-]+\.(test|spec|selftest)\.[cm]?[jt]sx?\b|_test\.(go|py)\b|\btest_\w+\.py\b/iu
const NARROWS = /--(changed|onlyChanged|findRelatedTests|affected)\b|\brelated\b/u
// A subagent counts as a test run only when its brief names one. 2026-12-11: chats spawn subagents for everything
// (search, review), and 32 of 55 refusals were answered by a bare re-send.
const AGENT_RAN = '\0agent '
const TEST_WORDS = /\b(tests?|vitest|jest|pytest|go\s+test|node\s+--test|claude\s+plugin\s+test)\b/iu
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

// Test files that may belong to a code file: the same folder or a __tests__, test, tests folder in it; 16 paths at most.
export function testCandidates(file: string): string[] {
  const i = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
  const base = file.slice(i + 1)
  const dot = base.lastIndexOf('.')
  if (i < 0 || dot < 1 || TEST_FILE.test(file) || !SRC.test(file)) return []
  const dir = file.slice(0, i)
  const sep = file[i] ?? '/'
  const name = base.slice(0, dot)
  const ext = base.slice(dot + 1)
  const names = ext === 'go' ? [`${name}_test.go`] : ext === 'py' ? [`test_${name}.py`, `${name}_test.py`]
    : [`${name}.test.${ext}`, `${name}.spec.${ext}`, `${name}.test.ts`, `${name}.test.mts`, `${name}.selftest.mts`]
  const dirs = ext === 'go' ? [dir] : [dir, ...['__tests__', 'test', 'tests'].map((d) => `${dir}${sep}${d}`)]
  return [...new Set(dirs.flatMap((d) => names.map((n) => `${d}${sep}${n}`)))]
}

// Did this command run that test file: it names the file, its stem or its folder, or it is a run with no path
// argument at all (`npm test`, `vitest run`, `go test ./...`) or a changed/related run. Read per segment, so
// `git commit -m "fix test"` is none.
export function ranTest(cmd: string, testFile: string): boolean {
  const t = testFile.replaceAll('\\', '/')
  const slash = t.lastIndexOf('/')
  const stem = t.slice(slash + 1).replace(/\.(test|spec|selftest)\.[cm]?[jt]sx?$|_test\.\w+$|\.\w+$/u, '').replace(/^test_/u, '')
  const tail = t.slice(0, slash).split('/').slice(-2).join('/')
  const named = new RegExp(`${escapeRe(t.slice(slash + 1))}|(?<![\\w-])${escapeRe(stem)}(?![\\w-])|${escapeRe(tail)}(?![\\w-])`, 'u')
  if (cmd.startsWith(AGENT_RAN)) return named.test(cmd) || TEST_WORDS.test(cmd)
  return cmd.replaceAll('\\', '/').split(/&&|\|\||[;|\n]/u).some((seg) => {
    if (NOT_CHECK.test(seg) || !TEST_RUN.test(seg)) return false
    if (/\bclaude\s+plugin\s+test\b/u.test(seg) && /\.test\.ts$/u.test(t)) return true
    if (named.test(seg) || NARROWS.test(seg)) return true
    return !NAMES_A_TEST.test(seg) && !seg.split(/\s+/u).some((w) => w !== './...' && !w.startsWith('-') && /\/|\.\w{1,4}$/u.test(w))
  })
}

// The narrow command for a test file; this plugin's hook tests run through `claude plugin test`, not a file runner.
async function narrowCommand($: { fs: { exists(p: string): Promise<boolean> } }, t: string): Promise<string> {
  const plug = /^(.*?)[\\/](tools[\\/])?hooks[\\/][^\\/]+\.test\.ts$/u.exec(t)
  if (plug && (await $.fs.exists(`${plug[1] ?? ''}/.claude-plugin/plugin.json`).catch(() => false))) return plug[2] === undefined ? 'claude plugin test .' : 'claude plugin test tools'
  if (/\.test\.mts$/u.test(t)) return `node --test ${t}`
  if (/\.selftest\.mts$/u.test(t)) return `node ${t}`
  if (/_test\.go$/u.test(t)) return `go test ${t.replace(/[\\/][^\\/]*$/u, '')}`
  if (/\.py$/u.test(t)) return `python -m pytest ${t}`
  return `npx vitest run ${t}`
}

export const TESTS_MESSAGE =
  'Not wrapped up: this turn edited code that has a test file beside it, and no test ran after the edit. "Tests not ' +
  'run" is a reason only when they cannot run here (a device, a login, a paid API, another OS). Run the narrow ' +
  'command below, not the whole suite: the full suite is for a release, a large merge, the person\'s ask or CI. ' +
  'Then call wrap_up again.'

type Work = Map<string, string[]> // edited code file -> shell commands since its last edit (AGENT_RAN + the brief: a subagent)
let work: Work = new Map()
const track = (file: string): void => { if (SRC.test(file) && (work.has(file) || work.size < 6)) work.set(file, []) }
// Only test runs and subagent briefs are kept: reads and builds between an edit and its test run must not push the run out.
const ranSince = (cmd: string): void => {
  if (!cmd.startsWith(AGENT_RAN) && !TEST_RUN.test(cmd)) return
  for (const l of work.values()) if (l.length < 200) l.push(cmd)
}

// `file -> command` for each edited file whose test files exist and have not run since the edit.
export async function untestedLines($: { fs: { exists(p: string): Promise<boolean> } }, w: Work = work): Promise<string[]> {
  const out: string[] = []
  for (const [file, cmds] of w) {
    const found = TEST_FILE.test(file) ? [file] : (await Promise.all(testCandidates(file).map((c) => $.fs.exists(c).catch(() => false).then((ok) => ok ? c : '')))).filter(Boolean)
    for (const t of found) if (!cmds.some((c) => ranTest(c, t))) out.push(`${t}: ${await narrowCommand($, t)}`)
  }
  return out.slice(0, 4)
}

let state = { edited: false, checked: true, warned: false }

export function shouldRefuse(recap: string, s = state): boolean {
  return s.edited && !s.checked && !s.warned && DONE.test(recap) && !ADMITS.test(recap)
}
const edited = () => { state.edited = true; state.checked = false; state.warned = false }
export const claimsDone = (text: string): boolean => DONE.test(text)
export function settled(): void { state = { edited: false, checked: true, warned: false }; work = new Map() }

// Why this end of a turn is refused, once: by the box (its recap), or by turn-end.ts in a chat without one (its last message).
export async function verifyRefusal($: { env: { get(k: string): Promise<string | undefined> }; fs: { exists(p: string): Promise<boolean> } }, recap: string): Promise<string | undefined> {
  if ((await $.env.get('MAKARASTY_VERIFY_GUARD')) === 'off') return undefined
  if (shouldRefuse(recap)) { state.warned = true; return MESSAGE }
  if (state.edited && !state.warned && DONE.test(recap) && ADMITS.test(recap) && !CANNOT_RUN.test(recap)) {
    const lines = await untestedLines($)
    if (lines.length) { state.warned = true; return [TESTS_MESSAGE, ...lines].join('\n') }
  }
  return undefined
}

export const register: Register = (on) => {
  state = { edited: false, checked: true, warned: false }
  work = new Map()
  research = freshResearch()

  on('tool.call', { tool: /^(Agent|Task|Skill|Read|Grep|Glob|WebFetch|Bash|PowerShell|mcp__terminal__run_in_terminal)$/u }, async (_$, e, next) => {
    const r = await next(e)
    if (!('deny' in r)) noteTool(research, e.tool, e)
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: EDIT }, async (_$, e, next) => {
    const r = await next(e)
    const i = fieldsOf(e)
    const file = asText(i['file_path'] ?? i['notebook_path'])
    if (!('deny' in r) && !NO_RUN.test(file)) { edited(); track(file) }
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: /^(Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal)$/u }, async (_$, e, next) => {
    const r = await next(e)
    const command = asText(field(e, 'command'))
    if (!('deny' in r)) { if (EDIT_CMD.test(command)) edited(); else { ranSince(command); if (isCheck(command)) state.checked = true } }
    return r
  }).catch((_$, e, next) => next(e))

  // A subagent that may have run the checks (not a read-only search), a skill run (review, ship review), the browser pane.
  on('tool.call', { tool: /^(Agent|Task|SendMessage|Skill|mcp__Claude_Browser__.*)$/u }, async (_$, e, next) => {
    const r = await next(e)
    const kind = asText(field(e, 'subagent_type'))
    if (!('deny' in r) && !/^(Explore|Plan|claude-code-guide)$/u.test(kind)) {
      state.checked = true
      // Skills never count for the test refusal: none is known to run tests.
      if (/^(Agent|Task|SendMessage)$/u.test(e.tool)) ranSince(AGENT_RAN + asText(field(e, 'prompt')) + asText(field(e, 'message')))
    }
    return r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const recap = asText(field(e, 'recap'))
    const deny = await verifyRefusal($, recap)
    if (deny !== undefined) return { deny }
    const r = await next(e)
    if (!('deny' in r)) { settled(); research.recap = recap }
    return r
  }).catch((_$, e, next) => next(e))
}
