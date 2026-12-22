#!/usr/bin/env node
// Turns a browser scenario an agent walked once (in the Claude desktop browser pane, or with the agent-browser CLI from
// the Bash tool) into a script a headless Chromium replays: a model turn per step costs 7-10 s, the same step in
// Playwright about half a second.
//   node replay.mts record <transcript.jsonl> <scenario.ts>
//   node replay.mts run <scenario.ts> <outDir> [--project <dir>] [--state <storageState.json>] [--allow-writes] [--allow-remote] [--headed]
// `record` reads the Claude Code transcript and writes one step per browser tool call (each action of a browser_batch
// and each agent-browser command of a Bash call too); a call that cannot be translated becomes a step that throws
// "not replayable: <why>", never a silent skip.
// `run` imports that module, replays the steps in a fresh context and writes <outDir>/result.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findPlaywright, installedChromium, isLocalOrigin, loadConfig, runtimeRegex } from './config.mts';
import { installGuard } from './guard.mts';
import type { PwBrowser, PwPage, PwRequest } from './pw.mts';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const get = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const oneLine = (s: string, max = 140): string => s.replace(/\s+/gu, ' ').trim().slice(0, max);

const TOOL_PREFIX = 'mcp__Claude_Browser__';
const DEFAULT_VIEWPORT = { width: 1440, height: 900 };
const PRESETS: Record<string, { width: number; height: number }> = { mobile: { width: 375, height: 812 }, tablet: { width: 768, height: 1024 } };
// One wheel tick of the pane's scroll action, in CSS pixels (Chromium's own tick).
const WHEEL_TICK = 100;
// read_page and find cut an element's name at about 100 characters: a longer one is matched as a substring.
const NAME_CUT = 95;
const STEP_TIMEOUT_MS = 10000;
const SIGN_IN_CAP_MS = 30000;

interface Size {
    width: number;
    height: number;
}

// ---- record: transcript -> scenario ----

interface Call {
    id: string;
    name: string;
    input: Rec;
    resultMs: number | null;
    result: string;
    failed: boolean;
}

/** The text of a tool_result's content: a string, or a list of {type:'text'} items next to images. */
function textOf(content: unknown): string {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content
        .map((c: unknown) => str(get(c, 'text')) ?? '')
        .filter((t) => t !== '')
        .join('\n');
}

/** The browser tool calls of a transcript in order (pane tools, and Bash calls that mention agent-browser), each with the result that came back for it, and the first line's time. */
export function readCalls(jsonl: string): { calls: Call[]; firstMs: number | null } {
    const calls = new Map<string, Call>();
    const results = new Map<string, { ms: number | null; text: string; failed: boolean }>();
    let firstMs: number | null = null;
    for (const line of jsonl.split('\n')) {
        if (line.trim() === '') continue;
        let o: unknown;
        try {
            o = JSON.parse(line);
        } catch {
            continue;
        }
        const t = Date.parse(str(get(o, 'timestamp')) ?? '');
        const ms = Number.isNaN(t) ? null : t;
        firstMs ??= ms;
        const content = get(get(o, 'message'), 'content');
        if (!Array.isArray(content)) continue;
        const items: unknown[] = content;
        for (const item of items) {
            const type = get(item, 'type');
            const id = str(get(item, 'id')) ?? '';
            const name = str(get(item, 'name')) ?? '';
            const input = get(item, 'input');
            const pane = name.startsWith(TOOL_PREFIX);
            const bash = name === 'Bash' && str(get(input, 'command'))?.includes('agent-browser') === true;
            if (type === 'tool_use' && (pane || bash) && isRec(input) && !calls.has(id)) calls.set(id, { id, name: pane ? name.slice(TOOL_PREFIX.length) : name, input, resultMs: null, result: '', failed: false });
            const useId = str(get(item, 'tool_use_id'));
            // A line can be written twice (a sidechain wrapper): the first copy that carries a time is the one kept.
            if (type === 'tool_result' && useId !== undefined && results.get(useId)?.ms == null)
                results.set(useId, { ms, text: textOf(get(item, 'content')), failed: get(item, 'is_error') === true });
        }
    }
    for (const c of calls.values()) {
        const r = results.get(c.id);
        if (r) Object.assign(c, { resultMs: r.ms, result: r.text, failed: r.failed });
    }
    return { calls: [...calls.values()], firstMs };
}

interface El {
    role: string;
    name: string;
    placeholder: string;
    /** Which of the elements with this role, name and placeholder in the same listing it is: `.nth(n)`, not always the first. */
    nth: number;
}

// `button "Save" [ref_5] type="button"`, `textbox [ref_13] placeholder=" "`, and find's `- generic "Name" [ref_9]`.
const EL_LINE = /^[\s-]*([A-Za-z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))? \[(ref_\d+)\](.*)$/u;
const unquote = (q: string): string => {
    try {
        const v: unknown = JSON.parse(q);
        return typeof v === 'string' ? v : q.slice(1, -1);
    } catch {
        return q.slice(1, -1);
    }
};

/** The elements of one listing by ref; `nth` counts the earlier ones with the same role, name and placeholder. */
function indexElements(items: Iterable<{ ref: string; role: string; name: string; placeholder: string }>): Map<string, El> {
    const out = new Map<string, El>();
    const seen = new Map<string, number>();
    for (const { ref, role, name, placeholder } of items) {
        const key = JSON.stringify([role, name, placeholder]);
        const nth = seen.get(key) ?? 0;
        seen.set(key, nth + 1);
        out.set(ref, { role, name, placeholder, nth });
    }
    return out;
}

/** Every element line of a read_page or find result, by ref. */
export function parseElements(text: string): Map<string, El> {
    const items: { ref: string; role: string; name: string; placeholder: string }[] = [];
    for (const line of text.split('\n')) {
        const m = EL_LINE.exec(line);
        if (!m) continue;
        const ph = /placeholder=("(?:[^"\\]|\\.)*")/u.exec(m[4] ?? '');
        items.push({ ref: m[3] ?? '', role: m[1] ?? '', name: m[2] === undefined ? '' : unquote(m[2]), placeholder: ph?.[1] === undefined ? '' : unquote(ph[1]) });
    }
    return indexElements(items);
}

// agent-browser's snapshot: `- button "Features" [expanded=false, ref=e13]`, `- link "Blog" [ref=e17]:`.
const SNAP_LINE = /^\s*- ([A-Za-z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)/u;

/** Every element line of an agent-browser snapshot, by ref (`e13`); `snapshot --json` prints the tree inside data.snapshot. */
export function parseSnapshot(text: string): Map<string, El> {
    let tree = text;
    try {
        const whole: unknown = JSON.parse(text.trim());
        const inner = get(get(whole, 'data'), 'snapshot');
        if (typeof inner === 'string') tree = inner;
    } catch {
        /* plain text, the usual case */
    }
    const items: { ref: string; role: string; name: string; placeholder: string }[] = [];
    for (const line of tree.split('\n')) {
        const m = SNAP_LINE.exec(line);
        const ref = /ref=(e\d+)/u.exec(m?.[3] ?? '')?.[1];
        if (!m || ref === undefined) continue;
        items.push({ ref, role: m[1] ?? '', name: m[2] === undefined ? '' : unquote(m[2]), placeholder: '' });
    }
    return indexElements(items);
}

// The ARIA roles read_page prints that Playwright's getByRole knows; `image` is its `img`. Anything else (generic, label)
// is found by its text.
const ARIA = new Set([
    'alert', 'article', 'banner', 'button', 'cell', 'checkbox', 'combobox', 'complementary', 'contentinfo', 'dialog', 'form', 'grid', 'gridcell', 'heading', 'img', 'link', 'list', 'listbox', 'listitem',
    'main', 'menu', 'menubar', 'menuitem', 'navigation', 'option', 'progressbar', 'radio', 'region', 'row', 'search', 'searchbox', 'slider', 'spinbutton', 'status', 'switch', 'tab', 'table', 'tablist',
    'tabpanel', 'textbox', 'toolbar', 'tooltip', 'tree', 'treeitem',
]);

class NotReplayable extends Error {}
const refuse = (why: string): never => {
    throw new NotReplayable(why);
};

interface State {
    els: Map<string, El>;
    /** The latest agent-browser snapshot: its refs (`e13`) are renumbered by every snapshot, so it replaces the one before. */
    snap: Map<string, El>;
    /** The output of the Bash call being translated, where a `snapshot` command in it printed its tree. */
    callResult: string;
    viewport: Size;
    defaultViewport: Size;
    frame: Size | null;
}

// U+2028 and U+2029 pass JSON.stringify as they are and end a line inside a comment: escaped, so no transcript text runs as code.
const lit = (v: unknown): string => JSON.stringify(v).replace(/\u2028/gu, '\\u2028').replace(/\u2029/gu, '\\u2029');

/** The Playwright expression for an element the agent named by ref; the ref means the latest listing that held it (`from` names the tool for the error). */
function locatorOf(ref: string, els: Map<string, El>, from: string): { code: string; role: string } {
    const el = els.get(ref);
    if (!el) return refuse(`${ref} is in no earlier ${from} result, so its role and name are unknown`);
    const role = el.role === 'image' ? 'img' : el.role;
    const cut = el.name.length >= NAME_CUT;
    const exact = cut ? '' : ', exact: true';
    if (el.name === '') {
        if (el.placeholder.trim() !== '') return { code: `page.getByPlaceholder(${lit(el.placeholder)}, { exact: true }).nth(${el.nth})`, role };
        if (ARIA.has(role)) return { code: `page.getByRole(${lit(role)}).nth(${el.nth})`, role };
        return refuse(`${ref} is a nameless ${el.role}; nothing to find it by`);
    }
    if (ARIA.has(role)) return { code: `page.getByRole(${lit(role)}, { name: ${lit(el.name)}${exact} }).nth(${el.nth})`, role };
    return { code: `page.getByText(${lit(el.name)}${cut ? '' : ', { exact: true }'}).nth(${el.nth})`, role };
}

const KEYS: Record<string, string> = {
    return: 'Enter', enter: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', space: 'Space', backspace: 'Backspace', delete: 'Delete', del: 'Delete', home: 'Home', end: 'End',
    pageup: 'PageUp', pagedown: 'PageDown', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ctrl: 'Control', control: 'Control', cmd: 'Meta', command: 'Meta',
    meta: 'Meta', super: 'Meta', win: 'Meta', alt: 'Alt', option: 'Alt', shift: 'Shift',
};
const keyName = (k: string): string =>
    k
        .split('+')
        .map((p) => KEYS[p.toLowerCase()] ?? (/^arrow(up|down|left|right)$/iu.test(p) ? `Arrow${p.slice(5, 6).toUpperCase()}${p.slice(6).toLowerCase()}` : /^f\d+$/iu.test(p) ? p.toUpperCase() : p))
        .join('+');

const point = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : null);

/** A coordinate the pane gave in its (possibly scaled-down) screenshot frame, in the viewport's pixels. */
function scaled(p: [number, number], st: State): { x: number; y: number; note: string } {
    const f = st.frame;
    const k = f !== null && f.width > 0 && f.width !== st.viewport.width ? st.viewport.width / f.width : 1;
    return { x: Math.round(p[0] * k), y: Math.round(p[1] * k), note: k === 1 ? '' : `// recorded (${p[0]}, ${p[1]}) in a ${f?.width}x${f?.height} frame, ${st.viewport.width}x${st.viewport.height} viewport` };
}

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

/** The keys the pane held for a click ("ctrl+shift"), as Playwright key names; a name that is no modifier is refused. */
function heldKeys(input: Rec): string[] {
    const raw = input['modifiers'];
    if (raw === undefined || raw === '') return [];
    const keys = (typeof raw === 'string' ? keyName(raw) : '').split('+').filter(Boolean);
    if (keys.length === 0 || !keys.every((k) => MODIFIERS.has(k))) return refuse(`modifiers ${JSON.stringify(raw)} is not a combination of ctrl, shift, alt and cmd`);
    return keys;
}

// A held key reaches the mouse events of the click: Playwright's mouse has no modifiers option, its keyboard state is what the click reads.
const holding = (held: string[], lines: string[]): string[] =>
    held.length === 0 ? lines : [...held.map((k) => `await page.keyboard.down(${lit(k)});`), ...lines, ...[...held].reverse().map((k) => `await page.keyboard.up(${lit(k)});`)];

function click(action: string, input: Rec, st: State): string[] {
    const held = heldKeys(input);
    const around = (lines: string[]): string[] => holding(held, lines);
    const ref = str(input['ref']);
    const kind = action.replace('left_click', 'click');
    const opts = kind === 'right_click' ? '{ button: \'right\' }' : kind === 'triple_click' ? '{ clickCount: 3 }' : '';
    if (ref !== undefined) {
        const { code } = locatorOf(ref, st.els, 'read_page or find');
        if (kind === 'hover') return around([`await ${code}.hover();`]);
        if (kind === 'double_click') return around([`await ${code}.dblclick();`]);
        return around([`await ${code}.click(${opts});`]);
    }
    const p = point(input['coordinate']);
    if (p === null) return refuse(`${action} has neither a ref nor a coordinate`);
    const { x, y, note } = scaled(p, st);
    const call =
        kind === 'hover' ? `await page.mouse.move(${x}, ${y});` : kind === 'double_click' ? `await page.mouse.dblclick(${x}, ${y});` : `await page.mouse.click(${x}, ${y}${opts === '' ? '' : `, ${opts}`});`;
    return note === '' ? around([call]) : [note, ...around([call])];
}

function computer(input: Rec, st: State): string[] {
    const action = str(input['action']) ?? '';
    switch (action) {
        case 'left_click':
        case 'right_click':
        case 'double_click':
        case 'triple_click':
        case 'hover':
            return click(action, input, st);
        case 'type':
            return [`await page.keyboard.type(${lit(str(input['text']) ?? '')});`];
        case 'key': {
            const keys = (str(input['text']) ?? '').split(/\s+/u).filter(Boolean).map(keyName);
            if (keys.length === 0) return refuse('key without text');
            const repeat = typeof input['repeat'] === 'number' && Number.isInteger(input['repeat']) && input['repeat'] > 1 ? Math.min(input['repeat'], 100) : 1;
            const presses = keys.map((k) => `await page.keyboard.press(${lit(k)});`);
            return repeat === 1 ? presses : [`for (let n = 0; n < ${repeat}; n++) {`, ...presses.map((l) => `    ${l}`), '}'];
        }
        case 'scroll': {
            const amount = typeof input['scroll_amount'] === 'number' ? input['scroll_amount'] : 3;
            const dir = str(input['scroll_direction']) ?? 'down';
            const dx = dir === 'right' ? amount * WHEEL_TICK : dir === 'left' ? -amount * WHEEL_TICK : 0;
            const dy = dir === 'down' ? amount * WHEEL_TICK : dir === 'up' ? -amount * WHEEL_TICK : 0;
            const p = point(input['coordinate']);
            const at = p === null ? null : scaled(p, st);
            return [...(at === null ? [] : [`await page.mouse.move(${at.x}, ${at.y});`]), `await page.mouse.wheel(${dx}, ${dy});`];
        }
        case 'wait':
            return [`await page.waitForTimeout(${Math.round((typeof input['duration'] === 'number' ? input['duration'] : 1) * 1000)});`];
        case 'screenshot':
            return ['await ctx.shot(\'screenshot\');'];
        case 'zoom': {
            const region = Array.isArray(input['region']) ? lit(input['region']) : '';
            return [...(region === '' ? [] : [`// zoom into region ${region} of the frame; the full screenshot is saved`]), 'await ctx.shot(\'zoom\');'];
        }
        case 'left_click_drag': {
            const from = point(input['start_coordinate']);
            const to = point(input['coordinate']);
            if (from === null || to === null) return refuse('left_click_drag needs start_coordinate and coordinate');
            const [a, b] = [scaled(from, st), scaled(to, st)];
            return [`await page.mouse.move(${a.x}, ${a.y});`, 'await page.mouse.down();', `await page.mouse.move(${b.x}, ${b.y});`, 'await page.mouse.up();'];
        }
        default:
            return refuse(`computer action "${action}" has no Playwright equivalent here`);
    }
}

function formInput(input: Rec, st: State): string[] {
    const ref = str(input['ref']);
    if (ref === undefined) return refuse('form_input without a ref');
    const { code, role } = locatorOf(ref, st.els, 'read_page or find');
    const value = input['value'];
    if (role === 'checkbox' || role === 'switch' || role === 'radio') {
        const on = value === true || (typeof value === 'string' && /^(true|1|yes|on|checked)$/iu.test(value));
        return [`await ${code}.${on ? 'check' : 'uncheck'}();`];
    }
    if (role === 'combobox' || role === 'listbox') return [`await ${code}.selectOption(${lit(Array.isArray(value) ? value : String(value))});`];
    if (role === 'textbox' || role === 'searchbox' || role === 'spinbutton') return [`await ${code}.fill(${lit(String(value))});`];
    return refuse(`form_input on a ${role} (${ref}) is not translated`);
}

function resize(input: Rec, result: string, st: State): string[] {
    const preset = str(input['preset']);
    const w = input['width'];
    const h = input['height'];
    const said = /Viewport set to (\d+)x(\d+)/u.exec(result);
    let size: Size | undefined;
    if (typeof w === 'number' && typeof h === 'number') size = { width: w, height: h };
    else if (preset === 'desktop') size = st.defaultViewport;
    else if (preset !== undefined) size = PRESETS[preset] ?? (said ? { width: Number(said[1]), height: Number(said[2]) } : undefined);
    if (size === undefined) return refuse(`resize_window preset "${preset ?? ''}" has no known size`);
    st.viewport = size;
    return [`await page.setViewportSize({ width: ${size.width}, height: ${size.height} });`];
}

/** The body of one step; throws NotReplayable when the call has no faithful translation. */
function translate(name: string, input: Rec, result: string, st: State): string[] {
    switch (name) {
        case 'navigate':
        case 'preview_start': {
            const url = str(input['url']) ?? '';
            if (url === 'back') return ['await page.goBack();'];
            if (url === 'forward') return ['await page.goForward();'];
            return url === '' ? refuse(`${name} without a url`) : [`await page.goto(${lit(url)});`];
        }
        case 'resize_window':
            return resize(input, result, st);
        case 'computer':
            return computer(input, st);
        case 'form_input':
            return formInput(input, st);
        case 'javascript_tool': {
            const text = str(input['text']);
            const action = str(input['action']) ?? 'javascript_exec';
            return text === undefined || action !== 'javascript_exec' ? refuse(`javascript_tool action "${action}" is not a script`) : [`await ctx.js(page, ${lit(text)});`];
        }
        case 'get_page_text':
            return ['await ctx.saveText(await page.evaluate(\'document.body.innerText\'));'];
        case 'read_page':
        case 'find':
        case 'read_console_messages':
        case 'read_network_requests':
        case 'tabs_context':
        case 'preview_stop':
            return [`// ${name} reads the page or the pane for the agent; there is nothing to do in the browser`];
        default:
            return refuse(`the browser tool "${name}" has no replay`);
    }
}

// ---- record: agent-browser commands in a Bash call ----

interface Word {
    v: string;
    /** Made by a variable, `$(...)` or a backtick: the value is not in the transcript. */
    dyn: boolean;
    quoted: boolean;
    /** A redirection operator (`<`, `<<`, `<<-`, `<<<`, `>`): the next word is its target. */
    op?: string;
}
interface Stdin {
    text: string;
    dyn: boolean;
}
interface Stmt {
    args: Word[];
    /** The previous statement's output is this one's input. */
    fromPipe: boolean;
    stdin: Stdin | null;
    stdinFile: Word | null;
}

const isFlag = (v: string): boolean => /^-[A-Za-z-]/u.test(v);
const EXPANDS = /[A-Za-z_{(0-9@*#?!$]/u;

/** The end of the `$( ... )` that opens at `from`; nesting is counted, quotes inside are not read. */
function groupEnd(src: string, from: number): number {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
        const c = src.charAt(i);
        if (c === '(') depth++;
        else if (c === ')' && --depth === 0) return i;
    }
    return src.length - 1;
}

/** `$NAME` or `${NAME}` at `at` when NAME was assigned a literal earlier in the same command line: its value, and where the reference ends. */
function variable(src: string, at: number, vars: Map<string, string>): { value: string; end: number } | undefined {
    const m = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/u.exec(src.slice(at, at + 80));
    const value = vars.get(m?.[1] ?? m?.[2] ?? '');
    return m === null || value === undefined ? undefined : { value, end: at + m[0].length - 1 };
}

/** The inside of the double quotes that open before `from`: the text, whether a shell expansion is in it, and where the closing quote is. */
function doubleQuoted(src: string, from: number, vars: Map<string, string>): { text: string; dyn: boolean; end: number } {
    let text = '';
    let dyn = false;
    let i = from;
    for (; i < src.length && src.charAt(i) !== '"'; i++) {
        const d = src.charAt(i);
        const e = src.charAt(i + 1);
        if (d === '\\' && e !== '' && '"\\$`\n'.includes(e)) {
            if (e !== '\n') text += e;
            i++;
        } else if (d === '$' && e === '(') {
            const end = groupEnd(src, i + 1);
            text += src.slice(i, end + 1);
            dyn = true;
            i = end;
        } else if (d === '$' && variable(src, i, vars) !== undefined) {
            const v = variable(src, i, vars);
            text += v?.value ?? '';
            i = v?.end ?? i;
        } else {
            dyn ||= d === '`' || (d === '$' && EXPANDS.test(e));
            text += d;
        }
    }
    return { text, dyn, end: i };
}

/** The lines of a heredoc that starts at `from`, up to its delimiter line (tabs before it are ignored with `<<-`), and where the next line starts. */
function heredocBody(src: string, from: number, delim: string, strip: boolean): { text: string; next: number } {
    const lines: string[] = [];
    let p = from;
    while (p < src.length) {
        let e = src.indexOf('\n', p);
        if (e < 0) e = src.length;
        const raw = src.slice(p, e).replace(/\r$/u, '');
        const line = strip ? raw.replace(/^\t+/u, '') : raw;
        p = e + 1;
        if (line === delim) break;
        lines.push(line);
    }
    return { text: lines.join('\n'), next: p };
}

/** A Bash command line as statements: words with quotes resolved, redirections apart, heredoc bodies read. Not a full shell; a word it cannot know is marked `dyn`. */
function shellStatements(src: string): Stmt[] {
    const out: Stmt[] = [];
    const heredocs: { stmt: Stmt; delim: Word; strip: boolean }[] = [];
    // `NAME=value` statements of this command line: a later `$NAME` is the value. A value that is itself an expansion is not stored, so its uses stay dyn.
    const vars = new Map<string, string>();
    let words: Word[] = [];
    let cur = '';
    let has = false;
    let dyn = false;
    let quoted = false;
    let pipe = false;
    const reset = (): void => {
        cur = '';
        has = false;
        dyn = false;
        quoted = false;
    };
    const endWord = (): void => {
        if (has) words.push({ v: cur, dyn, quoted });
        reset();
    };
    // `2>&1` and `2>file`: the number before the operator is a file descriptor, not an argument.
    const op = (v: string): void => {
        if (has && !quoted && /^\d+$/u.test(cur)) reset();
        endWord();
        words.push({ v, dyn: false, quoted: false, op: v });
    };
    const endStmt = (toPipe: boolean): void => {
        endWord();
        if (words.length > 0 && words.every((w) => w.op === undefined && !w.dyn && /^[A-Za-z_]\w*=/u.test(w.v))) {
            for (const w of words) vars.set(w.v.slice(0, w.v.indexOf('=')), w.v.slice(w.v.indexOf('=') + 1));
        }
        if (words.length > 0) {
            const stmt: Stmt = { args: [], fromPipe: pipe, stdin: null, stdinFile: null };
            let redirect: string | undefined;
            for (const w of words) {
                if (w.op !== undefined) redirect = w.op;
                else if (redirect === undefined) stmt.args.push(w);
                else {
                    if (redirect === '<') stmt.stdinFile = w;
                    else if (redirect === '<<<') stmt.stdin = { text: `${w.v}\n`, dyn: w.dyn };
                    else if (redirect === '<<' || redirect === '<<-') heredocs.push({ stmt, delim: w, strip: redirect === '<<-' });
                    redirect = undefined;
                }
            }
            out.push(stmt);
        }
        words = [];
        pipe = toPipe;
    };
    for (let i = 0; i < src.length; i++) {
        const c = src.charAt(i);
        const next = src.charAt(i + 1);
        if (c === '\\') {
            i++;
            if (next !== '\n' && next !== '') {
                cur += next;
                has = true;
            }
        } else if (c === "'") {
            const end = src.indexOf("'", i + 1);
            const stop = end < 0 ? src.length : end;
            cur += src.slice(i + 1, stop);
            has = quoted = true;
            i = stop;
        } else if (c === '"') {
            has = quoted = true;
            const inner = doubleQuoted(src, i + 1, vars);
            cur += inner.text;
            dyn ||= inner.dyn;
            i = inner.end;
        } else if (c === '$' && next === '(') {
            const end = groupEnd(src, i + 1);
            cur += src.slice(i, end + 1);
            has = dyn = true;
            i = end;
        } else if (c === '$' && variable(src, i, vars) !== undefined) {
            const v = variable(src, i, vars);
            cur += v?.value ?? '';
            has = true;
            i = v?.end ?? i;
        } else if (c === '$' || c === '`') {
            if (c === '`' || EXPANDS.test(next) || next === "'" || next === '"') dyn = true;
            cur += c;
            has = true;
        } else if (c === '\n') {
            endStmt(false);
            // A heredoc's body starts on the line after the one that names it, and ends at its delimiter line.
            let p = i + 1;
            for (const h of heredocs) {
                const body = heredocBody(src, p, h.delim.v, h.strip);
                p = body.next;
                h.stmt.stdin = { text: body.text, dyn: !h.delim.quoted && /[$`]/u.test(body.text) };
            }
            if (heredocs.length > 0) i = p - 1;
            heredocs.length = 0;
        } else if (c === ';' || c === '(' || c === ')') endStmt(false);
        else if (c === '&' && next === '>') {
            i += src.charAt(i + 2) === '>' ? 2 : 1;
            op('>');
        } else if (c === '&') {
            if (next === '&') i++;
            endStmt(false);
        } else if (c === '|') {
            const or = next === '|';
            if (or || next === '&') i++;
            endStmt(!or);
        } else if (c === '>') {
            if (next === '&') {
                // 2>&1: the descriptor before it and the one after it are not arguments.
                if (has && !quoted && /^\d+$/u.test(cur)) reset();
                endWord();
                i++;
                while (/[\d-]/u.test(src.charAt(i + 1))) i++;
            } else {
                if (next === '>') i++;
                op('>');
            }
        } else if (c === '<') {
            if (src.startsWith('<<<', i)) {
                i += 2;
                op('<<<');
            } else if (next === '<') {
                const strip = src.charAt(i + 2) === '-';
                i += strip ? 2 : 1;
                op(strip ? '<<-' : '<<');
            } else op('<');
        } else if (c === '#' && !has) {
            while (i + 1 < src.length && src.charAt(i + 1) !== '\n') i++;
        } else if (c === ' ' || c === '\t' || c === '\r') endWord();
        else {
            cur += c;
            has = true;
        }
    }
    endStmt(false);
    return out;
}

// agent-browser, agent-browser-local, with a path, .bat/.cmd/.exe, behind a `cmd //c` or `NAME=value` prefix.
const AB_PROGRAM = /(?:^|[\\/])agent-browser(?:-local)?(?:\.(?:bat|cmd|exe))?$/iu;

interface AbRun {
    words: Word[];
    stdin: Stdin | null;
    stdinFile: Word | null;
}

/** The agent-browser invocations of one Bash command line, each with the input the shell gave it. */
function abRuns(command: string): AbRun[] {
    const stmts = shellStatements(command);
    const runs: AbRun[] = [];
    stmts.forEach((s, i) => {
        let w = s.args;
        // A loop or condition keyword before the command (`do $A open ...`): the loop's own variable stays unresolved, so the command is refused, not missed.
        while (w[0] !== undefined && /^(?:do|then|else|elif|if|while|until|!|time)$/u.test(w[0].v)) w = w.slice(1);
        while (w[0] !== undefined && !w[0].quoted && /^[A-Za-z_]\w*=/u.test(w[0].v)) w = w.slice(1);
        if (/^cmd(?:\.exe)?$/iu.test(w[0]?.v ?? '') && /^\/{1,2}c$/iu.test(w[1]?.v ?? '')) w = w.slice(2);
        const prog = w[0];
        if (prog === undefined || !AB_PROGRAM.test(prog.v)) return;
        // `cat <<'EOF' | agent-browser eval --stdin` and `echo '[...]' | agent-browser batch`: the input is the earlier statement's.
        const prev = s.fromPipe ? stmts[i - 1] : undefined;
        const piped: Stdin | null = prev === undefined ? null : (prev.stdin ?? (prev.args[0]?.v === 'echo' ? { text: prev.args.slice(1).map((a) => a.v).join(' '), dyn: prev.args.some((a) => a.dyn) } : null));
        runs.push({ words: w.slice(1), stdin: s.stdin ?? piped, stdinFile: s.stdinFile });
    });
    return runs;
}

// Options that go before or after any command. Ignored ones do not change what the page does; noted ones do, and the step says they were dropped.
const GLOBAL_BOOL = new Set([
    '--json', '--headed', '--annotate', '--ignore-https-errors', '--allow-file-access', '--webgpu', '--no-webmcp', '--auto-connect', '--no-auto-connect', '--pin-tab', '--no-pin-tab', '--content-boundaries',
    '--confirm-interactive', '--relaunch', '--no-ca-cert', '--use-system-ca', '--restore',
]);
const GLOBAL_VALUE = new Set([
    '--session', '--namespace', '--executable-path', '--args', '--screenshot-dir', '--screenshot-quality', '--screenshot-format', '--hide-scrollbars', '--input-mode', '--max-output', '--timeout', '--idle-timeout',
    '--cdp', '--cdp-headers', '--allowed-domains', '--capture', '--action-policy', '--confirm-actions', '--download-path', '--engine', '-p', '--provider', '--device', '--restore-save', '--restore-check-url',
    '--restore-check-text', '--restore-check-fn', '--session-name', '--ca-cert',
]);
const GLOBAL_NOTED = new Set(['--headers', '--user-agent', '--init-script', '--enable', '--color-scheme', '--profile', '--state', '--proxy', '--proxy-bypass', '--extension']);

interface Spec {
    bool?: string[];
    val?: string[];
}
interface Parsed {
    pos: string[];
    flag: Map<string, string>;
}

const splitFlag = (v: string): [string, string | undefined] => {
    const eq = v.indexOf('=');
    return eq > 0 ? [v.slice(0, eq), v.slice(eq + 1)] : [v, undefined];
};

/** True when `name` is a global option; `skipValue` says its value is the next word. */
function globalFlag(name: string, noted: string[]): { skipValue: boolean } | undefined {
    if (GLOBAL_BOOL.has(name)) return { skipValue: false };
    if (GLOBAL_VALUE.has(name)) return { skipValue: true };
    if (GLOBAL_NOTED.has(name)) {
        noted.push(name);
        return { skipValue: true };
    }
    return undefined;
}

/** The command and the words after it, once the leading global options are dropped. */
function splitCommand(words: Word[], noted: string[]): { cmd: string; rest: Word[] } {
    for (let i = 0; i < words.length; i++) {
        const v = words[i]?.v ?? '';
        if (!isFlag(v)) return { cmd: v.toLowerCase(), rest: words.slice(i + 1) };
        const [name, inline] = splitFlag(v);
        const g = globalFlag(name, noted);
        if (g === undefined) return refuse(`the option ${name} before the command is not known`);
        if (g.skipValue && inline === undefined) i++;
    }
    return { cmd: '', rest: [] };
}

/** Positional words and the command's own options; a global option is dropped, any other option is refused. */
function parseArgs(words: Word[], spec: Spec, noted: string[]): Parsed {
    const pos: string[] = [];
    const flag = new Map<string, string>();
    for (let i = 0; i < words.length; i++) {
        const v = words[i]?.v ?? '';
        if (v === '--') {
            pos.push(...words.slice(i + 1).map((w) => w.v));
            break;
        }
        if (!isFlag(v)) {
            pos.push(v);
            continue;
        }
        const [name, inline] = splitFlag(v);
        if (spec.val?.includes(name) === true) {
            flag.set(name, inline ?? words[i + 1]?.v ?? '');
            if (inline === undefined) i++;
        } else if (spec.bool?.includes(name) === true) flag.set(name, '');
        else {
            const g = globalFlag(name, noted);
            if (g === undefined) return refuse(`the option ${name} is not translated`);
            if (g.skipValue && inline === undefined) i++;
        }
    }
    return { pos, flag };
}

const need = (pos: string[], n: number, what: string): void => {
    if (pos.length !== n) refuse(`${what} takes ${n} argument${n === 1 ? '' : 's'} here, not ${pos.length}`);
};

/** agent-browser prepends https:// to a bare host; a local one is http (Playwright's goto takes no bare host). */
function openUrl(raw: string): string {
    if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) || /^(?:about|data|blob|file|javascript|chrome):/iu.test(raw)) return raw;
    return `${/^(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/iu.test(raw) ? 'http' : 'https'}://${raw}`;
}

/** The Playwright expression for a command's target: an `@e13` snapshot ref, or a selector. */
function locate(raw: string, st: State): string {
    if (raw === '') return refuse('a command without a target');
    if (/^@e\d+$/u.test(raw)) return locatorOf(raw.slice(1), st.snap, 'snapshot').code;
    if (raw.startsWith('@')) return refuse(`${raw} is not a snapshot ref`);
    return `page.locator(${lit(raw)})`;
}

// The `find <locator> <value> [action] [text]` locators, as Playwright's.
function findLocator(pos: string[], name: string | undefined, exact: boolean): { code: string; after: string[] } {
    const [kind = '', first, ...more] = pos;
    const opts = (extra: string[]): string => (extra.length === 0 ? '' : `, { ${extra.join(', ')} }`);
    const exactOpt = exact ? ['exact: true'] : [];
    if (first === undefined) return refuse(`find ${kind} needs a value`);
    switch (kind) {
        case 'role':
            return { code: `page.getByRole(${lit(first)}${opts(name === undefined ? [] : [`name: ${lit(name)}`, ...exactOpt])})`, after: more };
        case 'text':
            return { code: `page.getByText(${lit(first)}${opts(exactOpt)})`, after: more };
        case 'label':
            return { code: `page.getByLabel(${lit(first)}${opts(exactOpt)})`, after: more };
        case 'placeholder':
            return { code: `page.getByPlaceholder(${lit(first)}${opts(exactOpt)})`, after: more };
        case 'alt':
            return { code: `page.getByAltText(${lit(first)}${opts(exactOpt)})`, after: more };
        case 'title':
            return { code: `page.getByTitle(${lit(first)}${opts(exactOpt)})`, after: more };
        case 'testid':
            return { code: `page.getByTestId(${lit(first)})`, after: more };
        case 'first':
        case 'last':
            return { code: `page.locator(${lit(first)}).${kind}()`, after: more };
        case 'nth': {
            const [sel, ...rest] = more;
            return /^\d+$/u.test(first) && sel !== undefined ? { code: `page.locator(${lit(sel)}).nth(${first})`, after: rest } : refuse('find nth needs an index and a selector');
        }
        default:
            return refuse(`find ${kind} is not a locator replay knows`);
    }
}

// Commands that only read the page, the session or the agent-browser setup: no step does anything, like read_page.
const READ_ONLY = new Set([
    'get', 'is', 'console', 'errors', 'vitals', 'skills', 'session', 'read', 'highlight', 'inspect', 'close', 'quit', 'exit', 'connect', 'a11y', 'trace', 'profiler', 'record', 'stream', 'help',
]);

interface AbStep {
    tool: string;
    body: string[];
    url?: string | undefined;
    /** Set when the command has no faithful translation. */
    why?: string;
}
const nothing = (cmd: string): string[] => [`// ${cmd} reads the page or the session for the agent; there is nothing to do in the browser`];

const windowsPath = (p: string): string => (process.platform === 'win32' ? p.replace(/^\/([a-z])\//iu, '$1:/') : p);

/** The text a command reads from stdin: its heredoc, a file named at record time, or the piped line. */
function stdinText(io: AbRun, what: string): string {
    if (io.stdinFile !== null) {
        if (io.stdinFile.dyn) return refuse(`${what} reads a file named by a shell expansion`);
        try {
            return readFileSync(windowsPath(io.stdinFile.v), 'utf8');
        } catch {
            return refuse(`${what} reads ${io.stdinFile.v}, which cannot be read now`);
        }
    }
    if (io.stdin === null) return refuse(`${what} reads stdin and its command has no heredoc, file or pipe for it`);
    if (io.stdin.dyn) return refuse(`the input of ${what} holds a shell expansion`);
    return io.stdin.text;
}

/** One agent-browser command as steps; a refusal is a step of its own, so a batch loses only the item it cannot translate. */
function abSteps(words: Word[], io: AbRun, st: State): AbStep[] {
    const noted: string[] = [];
    let cmd = '';
    try {
        const head = splitCommand(words, noted);
        cmd = head.cmd;
        if (words.some((w) => w.dyn)) return refuse('an argument holds a shell variable or substitution, whose value is not in the transcript');
        const steps = abCommand(head.cmd, head.rest, io, st, noted);
        const [first, ...more] = steps;
        const dropped = [...new Set(noted)];
        return first === undefined || dropped.length === 0 ? steps : [{ ...first, body: [`// not applied in the replay: ${dropped.join(', ')}`, ...first.body] }, ...more];
    } catch (e) {
        if (!(e instanceof NotReplayable)) throw e;
        return [{ tool: cmd === '' ? 'agent-browser' : `agent-browser:${cmd}`, body: [], why: e.message }];
    }
}

function abCommand(cmd: string, rest: Word[], io: AbRun, st: State, noted: string[]): AbStep[] {
    const tool = cmd === '' ? 'agent-browser' : `agent-browser:${cmd}`;
    const one = (body: string[], url?: string): AbStep[] => [{ tool, body, url }];
    const args = (spec: Spec = {}): Parsed => parseArgs(rest, spec, noted);
    const sub = rest.find((w) => !isFlag(w.v))?.v;
    switch (cmd) {
        case 'open':
        case 'goto':
        case 'navigate': {
            const { pos } = args();
            const raw = pos[0];
            if (raw === undefined) return one(['// open without a url only starts the browser; there is nothing to do in the page']);
            need(pos, 1, cmd);
            const url = openUrl(raw);
            return one([`await page.goto(${lit(url)});`], url);
        }
        case 'reload':
        case 'back':
        case 'forward': {
            need(args().pos, 0, cmd);
            return one([`await page.${cmd === 'reload' ? 'reload' : cmd === 'back' ? 'goBack' : 'goForward'}();`]);
        }
        case 'click':
        case 'dblclick':
        case 'hover':
        case 'focus':
        case 'check':
        case 'uncheck': {
            const { pos, flag } = args({ val: ['--button', '--modifiers'], bool: ['--new-tab', '--human'] });
            need(pos, 1, cmd);
            if (flag.has('--new-tab')) return refuse(`${cmd} --new-tab opens a second tab`);
            const button = flag.get('--button') ?? 'left';
            if (!['left', 'right', 'middle'].includes(button)) return refuse(`${cmd} --button ${button} has no Playwright equivalent`);
            const held = heldKeys({ modifiers: (flag.get('--modifiers') ?? '').replace(/,/gu, '+') });
            const opts = button !== 'left' && (cmd === 'click' || cmd === 'dblclick') ? `{ button: ${lit(button)} }` : '';
            return one(holding(held, [`await ${locate(pos[0] ?? '', st)}.${cmd}(${opts});`]));
        }
        case 'fill': {
            const { pos } = args();
            need(pos, 2, cmd);
            return one([`await ${locate(pos[0] ?? '', st)}.fill(${lit(pos[1] ?? '')});`]);
        }
        case 'type': {
            const { pos, flag } = args({ bool: ['--clear'], val: ['--delay'] });
            need(pos, 2, cmd);
            const delay = flag.get('--delay');
            if (delay !== undefined && !/^\d+$/u.test(delay)) return refuse(`type --delay ${delay} is not a number of ms`);
            const target = locate(pos[0] ?? '', st);
            return one([...(flag.has('--clear') ? [`await ${target}.clear();`] : []), `await ${target}.pressSequentially(${lit(pos[1] ?? '')}${delay === undefined ? '' : `, { delay: ${delay} }`});`]);
        }
        case 'press':
        case 'key': {
            const { pos } = args();
            need(pos, 1, cmd);
            return one([`await page.keyboard.press(${lit(keyName(pos[0] ?? ''))});`]);
        }
        case 'keyboard': {
            const { pos } = args();
            const what = pos[0];
            if (pos.length !== 2 || (what !== 'type' && what !== 'inserttext')) return refuse(`keyboard ${what ?? ''} has no replay`);
            return one([`await page.keyboard.${what === 'type' ? 'type' : 'insertText'}(${lit(pos[1] ?? '')});`]);
        }
        case 'select': {
            const { pos, flag } = args({ val: ['--by'] });
            const [target = '', ...values] = pos;
            const by = flag.get('--by');
            if (values.length === 0 || (by !== undefined && by !== 'value' && by !== 'label')) return refuse('select needs a value, and --by is value or label');
            const items = values.map((v) => (by === undefined ? v : { [by]: v }));
            return one([`await ${locate(target, st)}.selectOption(${lit(items.length === 1 ? items[0] : items)});`]);
        }
        case 'scroll': {
            const { pos, flag } = args({ val: ['-s', '--selector'] });
            const [dir = 'down', raw] = pos;
            if (pos.length > 2 || !['up', 'down', 'left', 'right'].includes(dir) || (raw !== undefined && !/^\d+(?:\.\d+)?$/u.test(raw))) return refuse('scroll takes a direction and a number of pixels');
            const amount = raw === undefined ? 300 : Number(raw);
            const dx = dir === 'right' ? amount : dir === 'left' ? -amount : 0;
            const dy = dir === 'down' ? amount : dir === 'up' ? -amount : 0;
            const sel = flag.get('-s') ?? flag.get('--selector');
            if (sel !== undefined) return one([`await ${locate(sel, st)}.evaluate((el) => { el.scrollBy(${dx}, ${dy}); });`]);
            // The wheel acts where the pointer is, and a fresh page's pointer is at (0, 0), on the page's corner: the middle is where a page scroll reaches the page.
            return one([`await page.mouse.move(${Math.round(st.viewport.width / 2)}, ${Math.round(st.viewport.height / 2)});`, `await page.mouse.wheel(${dx}, ${dy});`]);
        }
        case 'scrollintoview':
        case 'scrollinto': {
            const { pos } = args();
            need(pos, 1, cmd);
            return one([`await ${locate(pos[0] ?? '', st)}.scrollIntoViewIfNeeded();`]);
        }
        case 'eval': {
            const { pos, flag } = args({ bool: ['-b', '--base64', '--stdin'] });
            let script: string;
            if (flag.has('--stdin')) script = stdinText(io, 'eval --stdin');
            else if (flag.has('-b') || flag.has('--base64')) {
                const b64 = pos.join('').trim();
                if (!/^[A-Za-z0-9+/_-]+={0,2}$/u.test(b64)) return refuse('eval -b is not base64');
                script = Buffer.from(b64, 'base64').toString('utf8');
            } else script = pos.join(' ');
            return script.trim() === '' ? refuse('eval without a script') : one([`await ctx.js(page, ${lit(script)});`]);
        }
        case 'set': {
            const { pos } = args();
            const [what = '', ...vals] = pos;
            if (what === 'viewport') {
                const [w, h, scale] = vals;
                if (vals.length < 2 || vals.length > 3 || !/^\d+$/u.test(w ?? '') || !/^\d+$/u.test(h ?? '')) return refuse('set viewport needs a width and a height');
                st.viewport = { width: Number(w), height: Number(h) };
                const note = scale !== undefined && Number(scale) !== 1 ? [`// recorded with device scale factor ${scale}: a window cannot change it after it opens`] : [];
                return one([...note, `await page.setViewportSize({ width: ${w}, height: ${h} });`]);
            }
            const media: Record<string, string> = { dark: "colorScheme: 'dark'", light: "colorScheme: 'light'", 'reduced-motion': "reducedMotion: 'reduce'" };
            if (what === 'media' && vals.length > 0 && vals.every((v) => media[v] !== undefined)) return one([`await page.emulateMedia({ ${vals.map((v) => media[v]).join(', ')} });`]);
            return refuse(`set ${what} has no replay`);
        }
        case 'wait': {
            const { pos, flag } = args({ val: ['--url', '--load', '--fn', '--text', '--state'], bool: ['--download'] });
            if (flag.has('--download')) return refuse('wait --download waits for a file');
            const [text, url, load, fn] = [flag.get('--text'), flag.get('--url'), flag.get('--load'), flag.get('--fn')];
            if (text !== undefined) return one([`await page.getByText(${lit(text)}).first().waitFor();`]);
            if (url !== undefined) return one([`await page.waitForURL(${lit(url)});`]);
            if (load !== undefined) return ['load', 'domcontentloaded', 'networkidle'].includes(load) ? one([`await page.waitForLoadState(${lit(load)});`]) : refuse(`wait --load ${load} is not a load state`);
            if (fn !== undefined) return one([`await page.waitForFunction(${lit(fn)});`]);
            need(pos, 1, 'wait');
            const target = pos[0] ?? '';
            if (/^\d+$/u.test(target)) return one([`await page.waitForTimeout(${target});`]);
            return one([`await ${locate(target, st)}.waitFor({ state: ${lit(flag.get('--state') ?? 'visible')} });`]);
        }
        case 'screenshot': {
            const { pos, flag } = args({ bool: ['--full', '-f', '--if-changed'], val: ['--threshold'] });
            const first = pos[0];
            const selector = pos.length >= 2 || (first !== undefined && !/\.(?:png|jpe?g|webp)$/iu.test(first)) ? first : undefined;
            const notes = [
                ...(selector === undefined ? [] : [`// recorded for ${lit(selector)}; the replay saves the whole window`]),
                ...(flag.has('--full') || flag.has('-f') ? ['// recorded with --full; the replay saves the window, not the whole page'] : []),
            ];
            return one([...notes, "await ctx.shot('screenshot');"]);
        }
        case 'find': {
            const { pos, flag } = args({ val: ['--name'], bool: ['--exact'] });
            const { code, after } = findLocator(pos, flag.get('--name'), flag.has('--exact'));
            const [action = 'click', text] = after;
            if (action === 'text') return one(nothing('find text'));
            if (action === 'fill') return text === undefined ? refuse('find fill needs the text') : one([`await ${code}.fill(${lit(text)});`]);
            if (action === 'click' || action === 'hover' || action === 'check') return one([`await ${code}.${action}();`]);
            return refuse(`find ... ${action} has no replay`);
        }
        case 'batch': {
            const { pos } = args({ bool: ['--bail', '--omit-command'] });
            let items: Word[][];
            if (pos.length > 0) items = pos.map((item) => shellStatements(`agent-browser ${item}`)[0]?.args.slice(1) ?? []);
            else {
                let parsed: unknown;
                try {
                    parsed = JSON.parse(stdinText(io, 'batch'));
                } catch (e) {
                    return e instanceof NotReplayable ? refuse(e.message) : refuse('the batch input is not a JSON list of commands');
                }
                const rows: unknown[] = Array.isArray(parsed) ? parsed : [];
                items = rows.map((r) => (Array.isArray(r) ? r : []).map((w: unknown): Word => ({ v: String(w), dyn: false, quoted: true })));
            }
            if (items.length === 0) return refuse('batch without commands');
            return items.flatMap((w) => abSteps(w, { words: [], stdin: null, stdinFile: null }, st));
        }
        case 'snapshot': {
            const snap = parseSnapshot(st.callResult);
            if (snap.size > 0) st.snap = snap;
            return one(nothing(cmd));
        }
        case 'tab':
            return sub === undefined || sub === 'list' ? one(nothing('tab list')) : refuse(`tab ${sub} changes the tabs`);
        case 'state':
            return sub === 'load' ? refuse('state load replaces the cookies and storage; give run --state a file instead') : one(nothing('state'));
        case 'network':
            return sub === 'requests' ? one(nothing('network requests')) : refuse(`network ${sub ?? ''} changes what the page can reach`);
        case 'diff':
            return sub === 'url' ? refuse('diff url opens the two pages') : one(nothing('diff'));
        default:
            return cmd === '' || READ_ONLY.has(cmd) ? one(nothing(cmd === '' ? 'agent-browser' : cmd)) : refuse(`the agent-browser command "${cmd}" has no replay`);
    }
}

// run: translated; refused: no faithful translation, the step throws; failed: the call failed when the agent made it, the step does nothing.
interface Built {
    tool: string;
    recordedMs: number;
    body: string[];
    kind: 'run' | 'refused' | 'failed';
}

const FRAME = /(?:Screenshot size: |coordinate frame: )(\d+)x(\d+)/gu;

/** The pane's own size is never printed: its screenshot frame (scaled to 800 wide) gives the aspect, and a 1440 px width is assumed. */
function paneViewport(calls: Call[]): Size {
    let emulating = false;
    for (const c of calls) {
        const frame = [...c.result.matchAll(FRAME)].pop();
        if (frame && !emulating) return { width: DEFAULT_VIEWPORT.width, height: Math.round((DEFAULT_VIEWPORT.width * Number(frame[2])) / Number(frame[1])) };
        if (c.name === 'resize_window' && !c.failed) emulating = c.input['preset'] !== 'desktop';
    }
    return DEFAULT_VIEWPORT;
}

/** The recorded steps of a transcript: what to run and what the agent spent on each. */
export function buildSteps(jsonl: string): { steps: Built[]; viewport: Size; origins: string[] } {
    const { calls, firstMs } = readCalls(jsonl);
    const pane = paneViewport(calls);
    const st: State = { els: new Map(), snap: new Map(), callResult: '', viewport: pane, defaultViewport: pane, frame: null };
    const steps: Built[] = [];
    const origins: string[] = [];
    const seeOrigin = (url: string): void => {
        try {
            const o = new URL(url).origin;
            if (o !== 'null' && !origins.includes(o)) origins.push(o);
        } catch {
            /* a relative or odd url: no origin to note */
        }
    };
    let prev = firstMs;
    const failedBody = (call: Call): string[] => [`// the agent's call failed when it was recorded (${oneLine(call.result, 100)}): nothing to replay`];
    /** What the agent spent on a call since the one before it. */
    const tick = (call: Call): number => {
        const end = call.resultMs ?? prev;
        const ms = end !== null && prev !== null ? Math.max(0, end - prev) : 0;
        if (call.resultMs !== null) prev = call.resultMs;
        return ms;
    };
    const add = (tool: string, name: string, input: Rec, call: Call, ms: number): void => {
        let body: string[];
        let kind: Built['kind'] = 'run';
        if (call.failed) {
            body = failedBody(call);
            kind = 'failed';
        } else {
            try {
                body = translate(name, input, call.result, st);
            } catch (e) {
                if (!(e instanceof NotReplayable)) throw e;
                body = [`throw new Error(${lit(`not replayable: ${tool}: ${e.message}`)});`];
                kind = 'refused';
            }
        }
        const url = str(input['url']);
        if (kind === 'run' && url !== undefined && (name === 'navigate' || name === 'preview_start')) seeOrigin(url);
        steps.push({ tool, recordedMs: ms, body, kind });
    };
    /** The steps of a Bash call's agent-browser commands; a Bash call with none of them is no browser call and adds no step and none of its time. */
    const addBash = (call: Call): void => {
        const runs = abRuns(str(call.input['command']) ?? '');
        if (runs.length === 0) return;
        const ms = tick(call);
        st.callResult = call.result;
        // A failed call translates only to count its steps: what it would have changed (the viewport, the refs) did not happen.
        const into: State = call.failed ? { ...st } : st;
        const made = runs.flatMap((r) => abSteps(r.words, r, into));
        made.forEach((s, i) => {
            let body = s.body;
            let kind: Built['kind'] = 'run';
            if (call.failed) {
                body = failedBody(call);
                kind = 'failed';
            } else if (s.why !== undefined) {
                body = [`throw new Error(${lit(`not replayable: ${s.tool}: ${s.why}`)});`];
                kind = 'refused';
            } else if (s.url !== undefined) seeOrigin(s.url);
            steps.push({ tool: s.tool, recordedMs: i === 0 ? ms : 0, body, kind });
        });
        const snap = parseSnapshot(call.result);
        if (snap.size > 0) st.snap = snap;
    };
    for (const call of calls) {
        if (call.name === 'Bash') {
            addBash(call);
            continue;
        }
        const ms = tick(call);
        const label = (name: string, input: Rec): string => (name === 'computer' ? `computer:${str(input['action']) ?? '?'}` : name);
        if (call.name === 'browser_batch') {
            const listed = call.input['actions'];
            const actions: unknown[] = Array.isArray(listed) ? listed : [];
            if (actions.length === 0) add('browser_batch', 'browser_batch', call.input, { ...call, failed: false }, ms);
            actions.forEach((a, i) => {
                const inner = str(get(a, 'name'))?.replace(TOOL_PREFIX, '') ?? '';
                const innerInput = get(a, 'input');
                const input = isRec(innerInput) ? innerInput : {};
                add(label(inner, input), inner, input, call, i === 0 ? ms : 0);
            });
        } else add(label(call.name, call.input), call.name, call.input, call, ms);
        // What this call showed the next ones: refs, the screenshot frame, the viewport.
        for (const [k, v] of parseElements(call.result)) st.els.set(k, v);
        const frame = [...call.result.matchAll(FRAME)].pop();
        if (frame) st.frame = { width: Number(frame[1]), height: Number(frame[2]) };
        const url = /\("?(https?:\/\/[^")\s]+)/u.exec(call.result);
        if (url?.[1] !== undefined) seeOrigin(url[1]);
    }
    return { steps, viewport: st.defaultViewport, origins };
}

/** The scenario module for a transcript, as TypeScript source. */
export function toScenario(jsonl: string, source: string): string {
    const { steps, viewport, origins } = buildSteps(jsonl);
    const meta = { source, viewport, origin: origins[0] ?? '', origins };
    const out = [
        `// Generated by replay.mts record from ${oneLine(basename(source))}. Replay it with: node replay.mts run <this file> <outDir>`,
        `export const meta = ${JSON.stringify(meta, null, 4)};`,
        '',
        'export const steps = [',
    ];
    for (const s of steps) {
        out.push('    {', `        tool: ${lit(s.tool)},`, `        recordedMs: ${s.recordedMs},`, `        run: async (page, ctx) => {`);
        // A comment line carries words of the recorded command: a line break in them would end it and run the rest as code.
        for (const l of s.body) out.push(`            ${l.startsWith('//') ? l.replace(/[\r\n\u2028\u2029]+/gu, ' ') : l}`);
        out.push('        },', '    },');
    }
    out.push('];', '');
    return out.join('\n');
}

// ---- run: scenario -> result.json ----

export interface Ctx {
    outDir: string;
    shot(label: string): Promise<string>;
    saveText(text: unknown): Promise<string>;
    js(page: PwPage, source: string): Promise<unknown>;
}

interface ReplayStep {
    tool: string;
    recordedMs: number;
    run(page: PwPage, ctx: Ctx): Promise<unknown>;
}
const isStep = (s: unknown): s is ReplayStep => typeof get(s, 'tool') === 'string' && typeof get(s, 'recordedMs') === 'number' && typeof get(s, 'run') === 'function';
const isSize = (v: unknown): v is Size => typeof get(v, 'width') === 'number' && typeof get(v, 'height') === 'number';

interface StepResult {
    i: number;
    tool: string;
    recordedMs: number;
    ms: number;
    ok: boolean;
    error?: string;
    shot?: string;
    text?: string;
    blocked?: string[];
}

const USAGE =
    'usage: node replay.mts record <transcript.jsonl> <scenario.ts>\n       node replay.mts run <scenario.ts> <outDir> [--project <dir>] [--state <storageState.json>] [--allow-writes] [--allow-remote] [--headed]';

function takeOpt(args: string[], name: string): string {
    const i = args.indexOf(name);
    return i >= 0 ? (args.splice(i, 2)[1] ?? '') : '';
}
function takeFlag(args: string[], name: string): boolean {
    const i = args.indexOf(name);
    if (i >= 0) args.splice(i, 1);
    return i >= 0;
}

function record(file: string, outFile: string): number {
    if (!existsSync(file)) {
        console.error(`replay: no transcript at ${file}`);
        return 2;
    }
    const jsonl = readFileSync(file, 'utf8');
    // A background agent's task output file can be empty while its transcript sits under subagents/: say so, write nothing.
    if (buildSteps(jsonl).steps.length === 0) {
        console.error(`replay: no browser calls in ${file}; an agent's transcript is <config dir>/projects/<project>/<session>/subagents/agent-<id>.jsonl`);
        return 1;
    }
    const text = toScenario(jsonl, resolve(file));
    mkdirSync(dirname(resolve(outFile)), { recursive: true });
    writeFileSync(outFile, text);
    const { steps } = buildSteps(jsonl);
    const refused = steps.filter((s) => s.kind === 'refused');
    const failed = steps.filter((s) => s.kind === 'failed').length;
    console.log(
        `replay: ${steps.length} steps written to ${outFile}${refused.length > 0 ? `; ${refused.length} not replayable (${[...new Set(refused.map((s) => s.tool))].join(', ')})` : ''}${failed > 0 ? `; ${failed} failed when recorded and do nothing` : ''}`,
    );
    return 0;
}

function launch(pwProject: string, headed: boolean): Promise<PwBrowser> | null {
    const pw = findPlaywright(pwProject);
    if (pw === null) return null;
    // Playwright's own build first, unlike walk: on the agents' Helium 159, 2 of 24 cases of replay.test.mts failed
    // (2026-12-14: a sign-in visit then an aborted navigation, a popup's write counted twice); on chromium-1255 all pass.
    let exe = '';
    try {
        if (!existsSync(pw.chromium.executablePath())) exe = installedChromium();
    } catch {
        exe = installedChromium();
    }
    return pw.chromium.launch({ headless: !headed, ...(exe === '' ? {} : { executablePath: exe }) });
}

async function run(args: string[]): Promise<number> {
    const project = resolve(takeOpt(args, '--project') || process.cwd());
    const state = takeOpt(args, '--state');
    const allowWrites = takeFlag(args, '--allow-writes');
    const allowRemote = takeFlag(args, '--allow-remote');
    const headed = takeFlag(args, '--headed');
    const [file, outArg] = args;
    if (file === undefined || outArg === undefined || outArg === '') {
        console.error(USAGE);
        return 2;
    }
    if (!existsSync(file)) {
        console.error(`replay: no scenario at ${file}`);
        return 2;
    }
    const outDir = resolve(outArg);
    mkdirSync(outDir, { recursive: true });
    if (readdirSync(outDir).length > 0) {
        console.error(`replay: ${outDir} is not empty. Give each run a new folder.`);
        return 2;
    }
    if (state !== '' && !existsSync(state)) {
        console.error(`replay: no storage state at ${state}`);
        return 2;
    }
    const mod: unknown = await import(pathToFileURL(resolve(file)).href);
    const meta = get(mod, 'meta');
    const steps: unknown = get(mod, 'steps');
    const viewport = get(meta, 'viewport');
    if (!Array.isArray(steps) || !steps.every(isStep) || !isSize(viewport)) {
        console.error('replay: the scenario must export `meta` with a viewport and `steps` (a list of { tool, recordedMs, run }).');
        return 2;
    }
    const listedOrigins: unknown = get(meta, 'origins');
    const origins = [str(get(meta, 'origin')) ?? '', ...(Array.isArray(listedOrigins) ? listedOrigins.map((o: unknown) => str(o) ?? '') : [])].filter((o) => o !== '');
    const remote = origins.find((o) => !isLocalOrigin(o));
    if (remote !== undefined && !allowRemote) {
        console.error(`replay: ${remote} is not a local dev host. A replay clicks and types for real; pass --allow-remote only for a test environment the person named.`);
        return 2;
    }
    const cfg = loadConfig(project);
    const browser = launch(project, headed);
    if (browser === null) {
        console.error(`replay: Playwright not found in ${project} or one folder down (WALK_PLAYWRIGHT names another place).`);
        return 1;
    }
    return replaySteps(await browser, steps, { meta, viewport, origins, outDir, state, allowWrites, allowRemote, cfg, file });
}

interface RunOptions {
    meta: unknown;
    viewport: Size;
    origins: string[];
    outDir: string;
    state: string;
    allowWrites: boolean;
    allowRemote: boolean;
    cfg: ReturnType<typeof loadConfig>;
    file: string;
}

async function replaySteps(browser: PwBrowser, steps: ReplayStep[], o: RunOptions): Promise<number> {
    const results: StepResult[] = [];
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    const everBlocked = new Set<string>();
    let blocked: string[] = [];
    let signInError = '';
    let wallMs = 0;
    try {
        const context = await browser.newContext({ viewport: o.viewport, ignoreHTTPSErrors: true, serviceWorkers: 'block', ...(o.state === '' ? {} : { storageState: resolve(o.state) }) });
        const page = await context.newPage();
        page.setDefaultTimeout(STEP_TIMEOUT_MS);
        const host = o.origins[0] ?? '';
        // The sign-in visit is the project's own and may post a form: the write guard goes up after it.
        if (o.cfg.signIn.visit.length > 0 && host !== '') {
            for (const v of o.cfg.signIn.visit) await page.goto(host + v);
            const check = o.cfg.signIn.check;
            const signedIn = async (): Promise<boolean> => Boolean(await page.evaluate(`(async () => { try { return !!(${check}); } catch { return false; } })()`).catch(() => false));
            const until = Date.now() + SIGN_IN_CAP_MS;
            let signed = check === '';
            while (!signed && Date.now() < until) {
                signed = await signedIn();
                if (!signed) await page.waitForTimeout(250);
            }
            if (!signed) signInError = `signIn.check was not true within ${SIGN_IN_CAP_MS / 1000} s`;
        }
        const allow = o.cfg.guard.allow === '' ? null : runtimeRegex(o.cfg.guard.allow, 'i');
        page.on('console', (m) => {
            if (m.type() === 'error' && consoleErrors.length < 50) consoleErrors.push(oneLine(m.text(), 200));
        });
        page.on('pageerror', (e) => {
            if (consoleErrors.length < 50) consoleErrors.push(oneLine(e.message, 200));
        });
        page.on('requestfailed', (r: PwRequest) => {
            const key = `${r.method()} ${r.url().slice(0, 160)}`;
            if (!everBlocked.has(key) && failedRequests.length < 50) failedRequests.push(key);
        });
        // The guard stays up until the browser closes: a debounced save or a pagehide beacon after the last step is stopped too.
        await installGuard(context, {
            allow,
            allowWrites: o.allowWrites,
            localOnly: !o.allowRemote,
            onBlock: (line) => {
                blocked.push(line);
                everBlocked.add(line);
            },
        });
        if (signInError === '') {
            const began = Date.now();
            for (const [n, step] of steps.entries()) {
                const i = n + 1;
                const pad = String(i).padStart(3, '0');
                const made: { shot?: string; text?: string } = {};
                const ctx: Ctx = {
                    outDir: o.outDir,
                    async shot(label) {
                        const rel = join('shots', `${pad}-${label}.png`);
                        mkdirSync(join(o.outDir, 'shots'), { recursive: true });
                        await page.screenshot({ path: join(o.outDir, rel) });
                        made.shot = rel.replace(/\\/gu, '/');
                        return made.shot;
                    },
                    saveText(text) {
                        const rel = join('text', `${pad}.txt`);
                        mkdirSync(join(o.outDir, 'text'), { recursive: true });
                        writeFileSync(join(o.outDir, rel), typeof text === 'string' ? text : JSON.stringify(text));
                        made.text = rel.replace(/\\/gu, '/');
                        return Promise.resolve(made.text);
                    },
                    // Indirect eval runs statements and returns the last expression, as the pane's javascript tool does.
                    js: (p, source) => p.evaluate(`(0, eval)(${JSON.stringify(source)})`),
                };
                blocked = [];
                const t0 = Date.now();
                let error: string | undefined;
                try {
                    await step.run(page, ctx);
                } catch (e) {
                    error = messageOf(e);
                }
                const r: StepResult = { i, tool: step.tool, recordedMs: step.recordedMs, ms: Date.now() - t0, ok: error === undefined, ...made };
                if (error !== undefined) r.error = error;
                if (blocked.length > 0) r.blocked = blocked;
                results.push(r);
                console.log(`replay: ${i}/${steps.length} ${step.tool} ${r.ok ? 'ok' : `FAILED ${oneLine(error ?? '', 160)}`} ${r.ms} ms (recorded ${step.recordedMs} ms)${r.blocked ? `, blocked ${r.blocked.length} write(s)` : ''}`);
                // Later steps lean on this one: going on would only click around a page in the wrong state.
                if (error !== undefined) break;
            }
            wallMs = Date.now() - began;
        }
    } finally {
        await browser.close();
    }
    const ok = signInError === '' && results.length === steps.length && results.every((r) => r.ok);
    const totals = { steps: steps.length, ran: results.length, ok: results.filter((r) => r.ok).length, wallMs, sumStepMs: results.reduce((a, r) => a + r.ms, 0), recordedMs: steps.reduce((a, s) => a + s.recordedMs, 0) };
    const report = { scenario: resolve(o.file), meta: o.meta, writesAllowed: o.allowWrites, ok, ...(signInError === '' ? {} : { signInError }), totals, steps: results, consoleErrors, failedRequests, blockedTotal: [...everBlocked] };
    writeFileSync(join(o.outDir, 'result.json'), JSON.stringify(report, null, 2));
    console.log(`replay: ${ok ? 'ok' : 'FAILED'}: ${totals.ok}/${totals.steps} steps, ${totals.wallMs} ms replayed vs ${totals.recordedMs} ms recorded (${o.outDir}/result.json)`);
    return ok ? 0 : 1;
}

function main(argv: string[]): Promise<number> {
    const [cmd, ...rest] = argv;
    if (cmd === 'record' && rest.length === 2 && rest[0] !== undefined && rest[1] !== undefined) return Promise.resolve(record(rest[0], rest[1]));
    if (cmd === 'run') return run(rest);
    console.error(USAGE);
    return Promise.resolve(2);
}

// The tests import the helpers above; only a direct `node replay.mts` runs the commands.
const entry = process.argv[1];
if (entry !== undefined && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
