#!/usr/bin/env node
// Turns a browser scenario an agent walked once in the Claude desktop browser pane into a script a headless Chromium
// replays: a model turn per step costs 7-10 s, the same step in Playwright about half a second.
//   node replay.mts record <transcript.jsonl> <scenario.ts>
//   node replay.mts run <scenario.ts> <outDir> [--project <dir>] [--state <storageState.json>] [--allow-writes] [--allow-remote] [--headed]
// `record` reads the Claude Code transcript and writes one step per browser tool call (each action of a browser_batch
// too); a call that cannot be translated becomes a step that throws "not replayable: <why>", never a silent skip.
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

/** The browser tool calls of a transcript in order, each with the result that came back for it, and the first line's time. */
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
            if (type === 'tool_use' && name.startsWith(TOOL_PREFIX) && isRec(input) && !calls.has(id)) calls.set(id, { id, name: name.slice(TOOL_PREFIX.length), input, resultMs: null, result: '', failed: false });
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

/** Every element line of a read_page or find result, by ref. */
export function parseElements(text: string): Map<string, El> {
    const out = new Map<string, El>();
    const seen = new Map<string, number>();
    for (const line of text.split('\n')) {
        const m = EL_LINE.exec(line);
        if (!m) continue;
        const ph = /placeholder=("(?:[^"\\]|\\.)*")/u.exec(m[4] ?? '');
        const role = m[1] ?? '';
        const name = m[2] === undefined ? '' : unquote(m[2]);
        const placeholder = ph?.[1] === undefined ? '' : unquote(ph[1]);
        const key = JSON.stringify([role, name, placeholder]);
        const nth = seen.get(key) ?? 0;
        seen.set(key, nth + 1);
        out.set(m[3] ?? '', { role, name, placeholder, nth });
    }
    return out;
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
    viewport: Size;
    defaultViewport: Size;
    frame: Size | null;
}

// U+2028 and U+2029 pass JSON.stringify as they are and end a line inside a comment: escaped, so no transcript text runs as code.
const lit = (v: unknown): string => JSON.stringify(v).replace(/\u2028/gu, '\\u2028').replace(/\u2029/gu, '\\u2029');

/** The Playwright expression for an element the agent named by ref; the ref means the latest read_page or find that listed it. */
function locatorOf(ref: string, st: State): { code: string; role: string } {
    const el = st.els.get(ref);
    if (!el) return refuse(`${ref} is in no earlier read_page or find result, so its role and name are unknown`);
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

function click(action: string, input: Rec, st: State): string[] {
    const held = heldKeys(input);
    // A held key reaches the mouse events of the click: Playwright's mouse has no modifiers option, its keyboard state is what the click reads.
    const around = (lines: string[]): string[] => (held.length === 0 ? lines : [...held.map((k) => `await page.keyboard.down(${lit(k)});`), ...lines, ...[...held].reverse().map((k) => `await page.keyboard.up(${lit(k)});`)]);
    const ref = str(input['ref']);
    const kind = action.replace('left_click', 'click');
    const opts = kind === 'right_click' ? '{ button: \'right\' }' : kind === 'triple_click' ? '{ clickCount: 3 }' : '';
    if (ref !== undefined) {
        const { code } = locatorOf(ref, st);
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
    const { code, role } = locatorOf(ref, st);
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
    const st: State = { els: new Map(), viewport: pane, defaultViewport: pane, frame: null };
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
    const add = (tool: string, name: string, input: Rec, call: Call, ms: number): void => {
        let body: string[];
        let kind: Built['kind'] = 'run';
        if (call.failed) {
            body = [`// the agent's call failed when it was recorded (${oneLine(call.result, 100)}): nothing to replay`];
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
    for (const call of calls) {
        const end = call.resultMs ?? prev;
        const ms = end !== null && prev !== null ? Math.max(0, end - prev) : 0;
        if (call.resultMs !== null) prev = call.resultMs;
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
        for (const l of s.body) out.push(`            ${l}`);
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
