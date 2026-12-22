// Tests for replay.mts: the transcript -> scenario translation always runs; the live case (a real headless Chromium
// against a local page) runs when WALK_PLAYWRIGHT names a folder whose node_modules hold Playwright.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'replay-test-'));
const configDir = join(root, 'claude');
mkdirSync(configDir, { recursive: true });
process.env['CLAUDE_CONFIG_DIR'] = configDir;
const { buildSteps, parseElements, parseSnapshot, toScenario } = await import('./replay.mts');
const REPLAY = fileURLToPath(new URL('./replay.mts', import.meta.url));
after(() => {
    rmSync(root, { recursive: true, force: true });
});
const fresh = (name: string): string => mkdtempSync(join(root, `${name}-`));
const prop = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? Reflect.get(o, key) : undefined);
const arr = (v: unknown): unknown[] => {
    const out: unknown[] = [];
    if (Array.isArray(v)) for (const x of v) out.push(x);
    return out;
};
const isAsyncFn = (v: unknown): v is () => Promise<unknown> => typeof v === 'function';

const exec = (args: string[]): Promise<{ code: number | null; out: string }> =>
    new Promise((done) => {
        const child = spawn(process.execPath, [REPLAY, ...args], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        const take = (d: Buffer): void => {
            out += d.toString();
        };
        child.stdout.on('data', take);
        child.stderr.on('data', take);
        child.on('close', (code) => {
            done({ code, out });
        });
    });

// ---- a transcript written the way Claude Code writes one: assistant lines with tool_use, user lines with tool_result ----

const T0 = Date.parse('2026-11-30T10:00:00.000Z');
const at = (ms: number): string => new Date(T0 + ms).toISOString();
const PREFIX = 'mcp__Claude_Browser__';
const use = (ms: number, id: string, name: string, input: Record<string, unknown>): string =>
    JSON.stringify({ type: 'assistant', timestamp: at(ms), message: { role: 'assistant', content: [{ type: 'tool_use', id, name: `${PREFIX}${name}`, input }] } });
const result = (ms: number, id: string, text: string, isError = false): string =>
    JSON.stringify({ type: 'user', timestamp: at(ms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, ...(isError ? { is_error: true } : {}), content: [{ type: 'text', text }, { type: 'image', source: { type: 'base64', data: 'AAAA' } }] }] } });
const prompt = JSON.stringify({ type: 'user', timestamp: at(0), message: { role: 'user', content: 'walk the page' } });
const tab = '\n\nTab Context:\n- Executed on tabId: seed\n- Available tabs:\n  • tabId seed: "Demo" ("http://localhost:4100/")';

/** One call and its result: the result arrives `at` ms after the start of the transcript. */
const call = (id: string, name: string, input: Record<string, unknown>, resultAt: number, text: string, isError = false): string[] => [
    use(resultAt - 500, id, name, input),
    result(resultAt, id, text + tab, isError),
];

const FIND = 'Found 3 match(es) for "x":\n- button "Save" [ref_3]\n- textbox [ref_5] type="text" placeholder="Your name"\n- generic "Total: 3" [ref_7]\n- combobox "Plan" [ref_8]\n- checkbox "Agree" [ref_9] type="checkbox"';
const synthetic = [
    prompt,
    ...call('t01', 'navigate', { url: 'http://localhost:4100/start', tabId: 'seed' }, 7000, 'navigated to http://localhost:4100/start'),
    ...call('t02', 'find', { query: 'x' }, 10000, FIND),
    ...call('t03', 'computer', { action: 'left_click', ref: 'ref_3' }, 15000, 'left_click at (10, 10) [ref_3]'),
    ...call('t04', 'computer', { action: 'screenshot' }, 16000, 'Screenshot size: 800x450'),
    ...call('t05', 'computer', { action: 'left_click', coordinate: [400, 225] }, 17000, 'left_click at (400, 225)'),
    ...call('t06', 'computer', { action: 'type', text: 'hello "q"' }, 18000, 'typed 9 chars'),
    ...call('t07', 'computer', { action: 'key', text: 'ctrl+a Return', repeat: 2 }, 19000, 'pressed'),
    ...call('t08', 'form_input', { ref: 'ref_5', value: 'Ann' }, 20000, 'filled ref_5 with value'),
    ...call('t09', 'javascript_tool', { action: 'javascript_exec', text: 'const a = 1; a + 1' }, 21000, '2'),
    ...call(
        't10',
        'browser_batch',
        {
            actions: [
                { name: 'computer', input: { action: 'scroll', coordinate: [400, 225], scroll_direction: 'down', scroll_amount: 5 } },
                { name: 'computer', input: { action: 'screenshot' } },
                { name: 'computer', input: { action: 'hover', ref: 'ref_7' } },
            ],
        },
        26000,
        '[computer:scroll] scrolled\n[computer:screenshot] Screenshot size: 800x450\n[computer:hover] hovered',
    ),
    ...call('t11', 'resize_window', { width: 1024, height: 768 }, 27000, 'Viewport set to 1024x768 on this tab'),
    ...call('t12', 'resize_window', { preset: 'mobile' }, 28000, 'Viewport set to 375x812 on this tab'),
    ...call('t13', 'computer', { action: 'scroll_to', ref: 'ref_3' }, 29000, 'scrolled'),
    ...call('t14', 'tabs_create', {}, 30000, 'created'),
    ...call('t15', 'computer', { action: 'left_click', ref: 'ref_404' }, 31000, 'no such ref', true),
    ...call('t16', 'computer', { action: 'left_click', ref: 'ref_999' }, 32000, 'left_click at (1, 1) [ref_999]'),
    ...call('t17', 'get_page_text', { max_chars: 4000 }, 33000, 'Title: Demo\n---\nbody'),
    ...call('t18', 'form_input', { ref: 'ref_8', value: 'Pro' }, 34000, 'selected'),
    ...call('t19', 'form_input', { ref: 'ref_9', value: true }, 35000, 'checked'),
    ...call('t20', 'computer', { action: 'wait', duration: 2 }, 36000, 'waited 2s'),
    ...call('t21', 'read_console_messages', {}, 37000, '[log] hi'),
].join('\n');

describe('record: transcript to scenario', () => {
    const built = buildSteps(synthetic);
    const by = (n: number): { tool: string; recordedMs: number; kind: string; code: string } => {
        const s = built.steps[n - 1];
        assert.ok(s, `no step ${n}`);
        return { tool: s.tool, recordedMs: s.recordedMs, kind: s.kind, code: s.body.join('\n') };
    };

    it('keeps one step per browser call, a batch spread over its actions, in order', () => {
        assert.deepEqual(
            built.steps.map((s) => s.tool),
            [
                'navigate', 'find', 'computer:left_click', 'computer:screenshot', 'computer:left_click', 'computer:type', 'computer:key', 'form_input', 'javascript_tool',
                'computer:scroll', 'computer:screenshot', 'computer:hover', 'resize_window', 'resize_window', 'computer:scroll_to', 'tabs_create', 'computer:left_click', 'computer:left_click',
                'get_page_text', 'form_input', 'form_input', 'computer:wait', 'read_console_messages',
            ],
        );
    });

    it('measures recordedMs from the previous result, and gives a batch to its first action', () => {
        assert.deepEqual(
            built.steps.map((s) => s.recordedMs),
            [7000, 3000, 5000, 1000, 1000, 1000, 1000, 1000, 1000, 5000, 0, 0, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
        );
    });

    it('reads the first origin and the viewport from the transcript', () => {
        assert.deepEqual(built.origins, ['http://localhost:4100']);
        assert.deepEqual(built.viewport, { width: 1440, height: 810 });
    });

    it('navigate goes to the url; a ref click finds the element by role and name from the find result', () => {
        assert.equal(by(1).code, 'await page.goto("http://localhost:4100/start");');
        assert.equal(by(3).code, 'await page.getByRole("button", { name: "Save", exact: true }).nth(0).click();');
    });

    it('a coordinate click is scaled from the screenshot frame to the viewport', () => {
        assert.match(by(5).code, /await page\.mouse\.click\(720, 405\);/u);
        assert.match(by(5).code, /recorded \(400, 225\) in a 800x450 frame/u);
    });

    it('type, key (with repeat), form_input, javascript_tool, scroll, resize and wait become Playwright calls', () => {
        assert.equal(by(6).code, 'await page.keyboard.type("hello \\"q\\"");');
        assert.equal(by(7).code, ['for (let n = 0; n < 2; n++) {', '    await page.keyboard.press("Control+a");', '    await page.keyboard.press("Enter");', '}'].join('\n'));
        assert.equal(by(8).code, 'await page.getByPlaceholder("Your name", { exact: true }).nth(0).fill("Ann");');
        assert.equal(by(9).code, 'await ctx.js(page, "const a = 1; a + 1");');
        assert.equal(by(10).code, 'await page.mouse.move(720, 405);\nawait page.mouse.wheel(0, 500);');
        assert.equal(by(11).code, 'await ctx.shot(\'screenshot\');');
        assert.equal(by(12).code, 'await page.getByText("Total: 3", { exact: true }).nth(0).hover();');
        assert.equal(by(13).code, 'await page.setViewportSize({ width: 1024, height: 768 });');
        assert.equal(by(14).code, 'await page.setViewportSize({ width: 375, height: 812 });');
        assert.equal(by(19).code, 'await ctx.saveText(await page.evaluate(\'document.body.innerText\'));');
        assert.equal(by(20).code, 'await page.getByRole("combobox", { name: "Plan", exact: true }).nth(0).selectOption("Pro");');
        assert.equal(by(21).code, 'await page.getByRole("checkbox", { name: "Agree", exact: true }).nth(0).check();');
        assert.equal(by(22).code, 'await page.waitForTimeout(2000);');
        assert.equal(by(2).kind, 'run');
        assert.match(by(23).code, /nothing to do in the browser/u);
    });

    it('a call it cannot translate throws "not replayable" instead of being skipped', () => {
        assert.equal(by(15).kind, 'refused');
        assert.match(by(15).code, /not replayable: computer:scroll_to/u);
        assert.equal(by(16).kind, 'refused');
        assert.match(by(16).code, /not replayable: tabs_create: the browser tool .*tabs_create.* has no replay/u);
        assert.equal(by(18).kind, 'refused');
        assert.match(by(18).code, /not replayable: computer:left_click: ref_999 is in no earlier read_page or find result/u);
    });

    it('a call that failed when the agent made it does nothing', () => {
        assert.equal(by(17).kind, 'failed');
        assert.match(by(17).code, /failed when it was recorded/u);
        assert.doesNotMatch(by(17).code, /await/u);
    });

    it('the scenario module imports, lists the same steps, and a refused step rejects when run', async () => {
        const file = join(fresh('scenario'), 'scenario.ts');
        writeFileSync(file, toScenario(synthetic, 'transcript.jsonl'));
        const mod: unknown = await import(pathToFileURL(file).href);
        const steps = arr(prop(mod, 'steps'));
        assert.equal(steps.length, built.steps.length);
        assert.deepEqual(prop(prop(mod, 'meta'), 'viewport'), { width: 1440, height: 810 });
        assert.equal(prop(prop(mod, 'meta'), 'origin'), 'http://localhost:4100');
        const refused = steps[15];
        const run = prop(refused, 'run');
        assert.ok(isAsyncFn(run));
        await assert.rejects(run, /not replayable: tabs_create/u);
        assert.match(String(prop(steps[2], 'run')), /getByRole\("button", \{ name: "Save", exact: true \}\)\.nth\(0\)\.click\(\)/u);
    });

    it('parseElements reads a name, no name, a placeholder and an escaped quote', () => {
        const els = parseElements('button "Say \\"hi\\"" [ref_1] type="button"\n textbox [ref_2] placeholder="Find"\n- link "Home" [ref_3] href="/"');
        assert.deepEqual(els.get('ref_1'), { role: 'button', name: 'Say "hi"', placeholder: '', nth: 0 });
        assert.deepEqual(els.get('ref_2'), { role: 'textbox', name: '', placeholder: 'Find', nth: 0 });
        assert.deepEqual(els.get('ref_3'), { role: 'link', name: 'Home', placeholder: '', nth: 0 });
    });

    it('a ref to the second of two same-named buttons clicks the second, not the first', () => {
        const t = [prompt, ...call('d1', 'find', { query: 'Delete' }, 2000, '- button "Delete" [ref_1]\n- button "Delete" [ref_2]'), ...call('d2', 'computer', { action: 'left_click', ref: 'ref_2' }, 4000, 'clicked')].join('\n');
        assert.equal(buildSteps(t).steps[1]?.body.join('\n'), 'await page.getByRole("button", { name: "Delete", exact: true }).nth(1).click();');
    });

    it('a click that held modifiers presses them around the click, and a modifier it does not know is refused', () => {
        const els = '- button "Open" [ref_1]';
        const t = (extra: Record<string, unknown>): string =>
            [prompt, ...call('m1', 'find', { query: 'Open' }, 2000, els), ...call('m2', 'computer', { action: 'left_click', ref: 'ref_1', ...extra }, 4000, 'clicked')].join('\n');
        const body = (extra: Record<string, unknown>): string[] => buildSteps(t(extra)).steps[1]?.body ?? [];
        assert.deepEqual(body({ modifiers: 'ctrl+shift' }), [
            'await page.keyboard.down("Control");',
            'await page.keyboard.down("Shift");',
            'await page.getByRole("button", { name: "Open", exact: true }).nth(0).click();',
            'await page.keyboard.up("Shift");',
            'await page.keyboard.up("Control");',
        ]);
        assert.equal(body({ modifiers: 'cmd' })[0], 'await page.keyboard.down("Meta");');
        assert.equal(body({ modifiers: 'x' }).join('\n').includes('not replayable: computer:left_click: modifiers'), true);
        assert.equal(buildSteps(t({ modifiers: 'x' })).steps[1]?.kind, 'refused');
        assert.equal(body({}).length, 1);
    });

    it('a line break in a recorded command word cannot end a comment and run as code', () => {
        const command = 'agent-browser set viewport 800 600 "2\nglobalThis.walkReplayPwned = 1;//"';
        const line = JSON.stringify({ timestamp: '2026-12-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: 'v1', name: 'Bash', input: { command } }] } });
        const hit = toScenario(line, 't.jsonl').split('\n').filter((l) => l.includes('walkReplayPwned'));
        assert.equal(hit.length, 1);
        assert.match(hit[0] ?? '', /^\s*\/\/ recorded with device scale factor/u);
    });

    it('a line separator in transcript text cannot end a comment and run as code', async () => {
        const t = [prompt, ...call('z1', 'computer', { action: 'zoom', region: ['x\u2028globalThis.walkReplayPwned = 7;//'] }, 2000, 'zoomed')].join('\n');
        const text = toScenario(t, 'transcript.jsonl');
        assert.equal(/[\u2028\u2029]/u.test(text), false);
        const file = join(fresh('sep'), 'scenario.ts');
        writeFileSync(file, text);
        const mod: unknown = await import(pathToFileURL(file).href);
        const run = prop(arr(prop(mod, 'steps'))[0], 'run');
        assert.ok(typeof run === 'function');
        await Promise.resolve(Reflect.apply(run, undefined, [{}, { shot: () => Promise.resolve('') }])).catch(() => {});
        assert.equal(Reflect.get(globalThis, 'walkReplayPwned'), undefined);
    });
});

// ---- agent-browser commands in Bash tool calls ----

const bashUse = (ms: number, id: string, command: string): string =>
    JSON.stringify({ type: 'assistant', timestamp: at(ms), message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const bashResult = (ms: number, id: string, text: string, isError = false): string =>
    JSON.stringify({ type: 'user', timestamp: at(ms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, ...(isError ? { is_error: true } : {}), content: text }] } });
/** One Bash call and its output: the result arrives `resultAt` ms after the start of the transcript. */
const sh = (id: string, command: string, resultAt: number, text: string, isError = false): string[] => [bashUse(resultAt - 500, id, command), bashResult(resultAt, id, text, isError)];

const SNAP = [
    '- heading "Demo" [level=1, ref=e1]',
    '- button "Features" [expanded=false, ref=e13]',
    '- link "Blog" [ref=e17]:',
    '  - /url: /blog',
    '- textbox "Name" [ref=e20]',
    '- button "Delete" [ref=e21]',
    '- button "Delete" [ref=e22]',
].join('\n');
const AB = 'agent-browser-local --session fl';
const web = [
    prompt,
    ...sh('b01', `${AB} open http://localhost:4100/start && ${AB} snapshot -i`, 7000, `✓ Demo\n  http://localhost:4100/start\n${SNAP}`),
    // Not a browser call: no step, and its 2 s stay in the next step's time.
    ...sh('b02', 'ls -la && grep agent-browser notes.md; echo agent-browser', 9000, 'notes.md'),
    ...sh(
        'b03',
        [
            `${AB} click @e13 && ${AB} fill @e20 "Ann \\"Q\\""; agent-browser --session fl press Control+a`,
            `C:/tools/agent-browser-local.bat --session fl click @e22 --button right 2>&1 | tail -3`,
            `HEADLESS=1 ${AB} click @e99`,
        ].join('\n'),
        12000,
        'ok',
    ),
    ...sh(
        'b04',
        [
            `${AB} eval --stdin <<'EOF'`,
            'const a = 1;',
            'a + `${a}`',
            'EOF',
            `cat <<'EOF' | agent-browser --session fl eval --stdin`,
            'document.title',
            'EOF',
            'agent-browser eval -b ZG9jdW1lbnQudGl0bGU=',
            'echo "$HOME" | agent-browser eval --stdin',
            'agent-browser eval --stdin < /no/such/file.js',
        ].join('\n'),
        15000,
        '2',
    ),
    ...sh('b05', `${AB} set viewport 1024 768 2 && ${AB} scroll down 500`, 17000, 'ok'),
    ...sh('b06', `${AB} set device "iPhone 12"`, 18000, 'ok'),
    ...sh('b07', `${AB} batch "click @e17" "fill @e20 'a b'" "wait 250" "tab new"`, 20000, 'ok'),
    ...sh(
        'b08',
        [
            `${AB} find role button click --name "Features" --exact; ${AB} find text "Sign in" click`,
            `${AB} wait --text Done; ${AB} wait --url "**/done"; ${AB} wait "#spinner" --state hidden`,
            `${AB} screenshot ./a.png; ${AB} open localhost:3000/x; ${AB} reload`,
            `${AB} snapshot; ${AB} get text @e1; ${AB} console; ${AB} tab; ${AB} close`,
        ].join('\n'),
        24000,
        'ok',
    ),
].join('\n');

describe('record: agent-browser commands in Bash calls', () => {
    const built = buildSteps(web);
    const tools = built.steps.map((s) => s.tool);
    const code = (n: number): string => built.steps[n - 1]?.body.join('\n') ?? '';
    const kind = (n: number): string | undefined => built.steps[n - 1]?.kind;

    it('takes each agent-browser command of a Bash call as a step, and nothing from other Bash calls', () => {
        assert.deepEqual(tools, [
            'agent-browser:open', 'agent-browser:snapshot',
            'agent-browser:click', 'agent-browser:fill', 'agent-browser:press', 'agent-browser:click', 'agent-browser:click',
            'agent-browser:eval', 'agent-browser:eval', 'agent-browser:eval', 'agent-browser:eval', 'agent-browser:eval',
            'agent-browser:set', 'agent-browser:scroll', 'agent-browser:set',
            'agent-browser:click', 'agent-browser:fill', 'agent-browser:wait', 'agent-browser:tab',
            'agent-browser:find', 'agent-browser:find', 'agent-browser:wait', 'agent-browser:wait', 'agent-browser:wait', 'agent-browser:screenshot', 'agent-browser:open', 'agent-browser:reload',
            'agent-browser:snapshot', 'agent-browser:get', 'agent-browser:console', 'agent-browser:tab', 'agent-browser:close',
        ]);
    });

    it('times a call from the one before it; a Bash call with no browser command adds no time of its own', () => {
        assert.deepEqual(built.steps.slice(0, 8).map((s) => s.recordedMs), [7000, 0, 5000, 0, 0, 0, 0, 3000]);
    });

    it('open goes to the url (a bare local host gets http) and the origins are read from it', () => {
        assert.equal(code(1), 'await page.goto("http://localhost:4100/start");');
        assert.equal(code(26), 'await page.goto("http://localhost:3000/x");');
        assert.deepEqual(built.origins, ['http://localhost:4100', 'http://localhost:3000']);
    });

    it('a snapshot prints nothing to replay, and its refs resolve to role and name', () => {
        assert.match(code(2), /nothing to do in the browser/u);
        assert.equal(code(3), 'await page.getByRole("button", { name: "Features", exact: true }).nth(0).click();');
        assert.equal(code(4), 'await page.getByRole("textbox", { name: "Name", exact: true }).nth(0).fill("Ann \\"Q\\"");');
        assert.equal(code(5), 'await page.keyboard.press("Control+a");');
    });

    it('the second of two same-named buttons is nth(1), and a button option reaches the click', () => {
        assert.equal(code(6), 'await page.getByRole("button", { name: "Delete", exact: true }).nth(1).click({ button: "right" });');
    });

    it('a ref in no earlier snapshot is refused, not skipped', () => {
        assert.equal(kind(7), 'refused');
        assert.match(code(7), /not replayable: agent-browser:click: e99 is in no earlier snapshot result/u);
    });

    it('eval reads a heredoc, a heredoc piped from cat, and base64; a shell variable or an unreadable file is refused', () => {
        assert.equal(code(8), `await ctx.js(page, ${JSON.stringify('const a = 1;\na + `${a}`')});`);
        assert.equal(code(9), 'await ctx.js(page, "document.title");');
        assert.equal(code(10), 'await ctx.js(page, "document.title");');
        assert.equal(kind(11), 'refused');
        assert.match(code(11), /shell expansion/u);
        assert.equal(kind(12), 'refused');
        assert.match(code(12), /reads \/no\/such\/file\.js, which cannot be read now/u);
    });

    it('set viewport sets the window (and is what a later scroll centres on); set device is refused', () => {
        assert.match(code(13), /device scale factor 2/u);
        assert.match(code(13), /await page\.setViewportSize\(\{ width: 1024, height: 768 \}\);/u);
        assert.equal(code(14), 'await page.mouse.move(512, 384);\nawait page.mouse.wheel(0, 500);');
        assert.equal(kind(15), 'refused');
        assert.match(code(15), /not replayable: agent-browser:set: set device has no replay/u);
    });

    it('a batch is one step per item, and only the item it cannot translate is refused', () => {
        assert.equal(code(16), 'await page.getByRole("link", { name: "Blog", exact: true }).nth(0).click();');
        assert.equal(code(17), 'await page.getByRole("textbox", { name: "Name", exact: true }).nth(0).fill("a b");');
        assert.equal(code(18), 'await page.waitForTimeout(250);');
        assert.equal(kind(19), 'refused');
        assert.match(code(19), /tab new/u);
        assert.deepEqual([16, 17, 18].map(kind), ['run', 'run', 'run']);
    });

    it('find, wait, screenshot and reload become their Playwright calls; reads of the page do nothing', () => {
        assert.equal(code(20), 'await page.getByRole("button", { name: "Features", exact: true }).click();');
        assert.equal(code(21), 'await page.getByText("Sign in").click();');
        assert.equal(code(22), 'await page.getByText("Done").first().waitFor();');
        assert.equal(code(23), 'await page.waitForURL("**/done");');
        assert.equal(code(24), 'await page.locator("#spinner").waitFor({ state: "hidden" });');
        assert.equal(code(25), 'await ctx.shot(\'screenshot\');');
        assert.equal(code(27), 'await page.reload();');
        for (const n of [28, 29, 30, 31, 32]) assert.match(code(n), /nothing to do in the browser/u, tools[n - 1]);
    });

    it('an unknown option or command is refused with its name', () => {
        const t = [prompt, ...sh('u1', `${AB} click "#a" --new-tab; ${AB} drag "#a" "#b"; ${AB} click "#a" --wat`, 3000, 'ok')].join('\n');
        const steps = buildSteps(t).steps;
        assert.deepEqual(steps.map((s) => s.kind), ['refused', 'refused', 'refused']);
        assert.match(steps[0]?.body.join('') ?? '', /--new-tab opens a second tab/u);
        assert.match(steps[1]?.body.join('') ?? '', /command \\"drag\\" has no replay/u);
        assert.match(steps[2]?.body.join('') ?? '', /option --wat is not translated/u);
    });

    it('a snapshot taken in the same call gives the refs of the commands after it, and the next snapshot replaces the refs', () => {
        const t = [
            prompt,
            ...sh('r1', `${AB} snapshot && ${AB} click @e5`, 3000, '- button "One" [ref=e5]'),
            ...sh('r2', `${AB} snapshot`, 5000, '- button "Two" [ref=e5]\n- link "Three" [ref=e6]'),
            ...sh('r3', `${AB} click @e5; ${AB} click @e6`, 7000, 'ok'),
        ].join('\n');
        const bodies = buildSteps(t).steps.map((s) => s.body.join('\n'));
        assert.equal(bodies[1], 'await page.getByRole("button", { name: "One", exact: true }).nth(0).click();');
        assert.equal(bodies[3], 'await page.getByRole("button", { name: "Two", exact: true }).nth(0).click();');
        assert.equal(bodies[4], 'await page.getByRole("link", { name: "Three", exact: true }).nth(0).click();');
    });

    it('--json snapshot output is read, and a piped batch reads its JSON list', () => {
        const json = JSON.stringify({ success: true, data: { snapshot: '- button "Go" [ref=e2]' } });
        assert.equal(parseSnapshot(json).get('e2')?.name, 'Go');
        const t = [prompt, ...sh('j1', `${AB} --json snapshot`, 3000, json), ...sh('j2', `echo '[["click", "@e2"], ["press", "Enter"]]' | ${AB} batch`, 5000, 'ok')].join('\n');
        assert.deepEqual(buildSteps(t).steps.slice(1).map((s) => s.body.join('')), ['await page.getByRole("button", { name: "Go", exact: true }).nth(0).click();', 'await page.keyboard.press("Enter");']);
    });

    it('a failed Bash call is recorded as failed for each of its commands, and changes nothing the later calls read', () => {
        const t = [
            prompt,
            ...sh('x1', `${AB} set viewport 800 600 && ${AB} click "#a"`, 3000, 'boom', true),
            ...sh('x2', `${AB} scroll down 100`, 5000, 'ok'),
        ].join('\n');
        const steps = buildSteps(t).steps;
        assert.deepEqual(steps.map((s) => s.kind), ['failed', 'failed', 'run']);
        assert.match(steps[0]?.body.join('') ?? '', /failed when it was recorded \(boom\)/u);
        assert.equal(steps[2]?.body.join('\n'), 'await page.mouse.move(720, 450);\nawait page.mouse.wheel(0, 100);');
    });

    it('NAME=value assignments of the same call resolve $NAME, ${NAME} and "$NAME"; a value that is an expansion, or a loop variable, stays refused', () => {
        const dir = fresh('vars');
        writeFileSync(join(dir, 'menu.js'), 'document.title');
        const file = join(dir, 'menu.js').replace(/\\/gu, '/');
        const cmd = [
            `S=scn-01; A=agent-browser-local; P="${file}"; Q=$(date); U=http://127.0.0.1:5392/`,
            '$A --session $S open ${U}build/ && "$A" --session "$S" find role link click --name "Connections" --exact 2>&1 | tail -2',
            `$A --session $S eval --stdin < $P > /tmp/before.txt; $A --session $Q open $U`,
            'for u in "" build/; do $A --session $S open ${U}$u; done',
        ].join('\n');
        const steps = buildSteps([prompt, ...sh('v1', cmd, 3000, 'ok')].join('\n')).steps;
        assert.deepEqual(steps.map((s) => s.kind), ['run', 'run', 'run', 'refused', 'refused']);
        assert.equal(steps[0]?.body.join(''), 'await page.goto("http://127.0.0.1:5392/build/");');
        assert.equal(steps[1]?.body.join(''), 'await page.getByRole("link", { name: "Connections", exact: true }).click();');
        assert.equal(steps[2]?.body.join(''), 'await ctx.js(page, "document.title");');
        assert.match(steps[3]?.body.join('') ?? '', /shell variable or substitution/u);
        assert.match(steps[4]?.body.join('') ?? '', /shell variable or substitution/u);
    });

    it('a global option that changes the page is named in the step, without its value', () => {
        const t = [prompt, ...sh('g1', `${AB} --headers '{"Authorization":"Bearer s3cret"}' open http://localhost:4100/`, 3000, 'ok')].join('\n');
        const body = buildSteps(t).steps[0]?.body.join('\n') ?? '';
        assert.match(body, /not applied in the replay: --headers/u);
        assert.doesNotMatch(body, /s3cret/u);
    });

    it('record writes the scenario of a Bash-only transcript, and its steps import', async () => {
        const dir = fresh('ab');
        writeFileSync(join(dir, 't.jsonl'), web);
        const r = await exec(['record', join(dir, 't.jsonl'), join(dir, 'scenario.ts')]);
        assert.equal(r.code, 0, r.out);
        assert.match(r.out, /32 steps written/u);
        const mod: unknown = await import(pathToFileURL(join(dir, 'scenario.ts')).href);
        assert.equal(arr(prop(mod, 'steps')).length, 32);
        assert.deepEqual(prop(prop(mod, 'meta'), 'origins'), ['http://localhost:4100', 'http://localhost:3000']);
    });
});

describe('run refuses before it opens a browser', () => {
    it('a non-local origin needs --allow-remote', async () => {
        const file = join(fresh('remote'), 'scenario.ts');
        writeFileSync(file, 'export const meta = { viewport: { width: 800, height: 600 }, origin: "https://example.com", origins: ["https://example.com"] };\nexport const steps = [];\n');
        const r = await exec(['run', file, join(fresh('out'), 'new')]);
        assert.equal(r.code, 2);
        assert.match(r.out, /not a local dev host/u);
    });

    it('an output folder that holds files is refused', async () => {
        const file = join(fresh('busy'), 'scenario.ts');
        writeFileSync(file, 'export const meta = { viewport: { width: 800, height: 600 }, origin: "http://localhost:1" };\nexport const steps = [];\n');
        const out = fresh('out');
        writeFileSync(join(out, 'old.txt'), 'x');
        const r = await exec(['run', file, out]);
        assert.equal(r.code, 2);
        assert.match(r.out, /is not empty/u);
    });

    it('record of a transcript with no browser calls (an empty task output file) exits 1 and writes nothing', async () => {
        const dir = fresh('empty');
        writeFileSync(join(dir, 'empty.jsonl'), '');
        const r = await exec(['record', join(dir, 'empty.jsonl'), join(dir, 'scenario.ts')]);
        assert.equal(r.code, 1);
        assert.match(r.out, /no browser calls/u);
        assert.equal(existsSync(join(dir, 'scenario.ts')), false);
    });
});

// ---- live: record a transcript against a local page, replay it in Chromium ----

interface LiveBrowser {
    close(): Promise<void>;
}
interface LivePlaywright {
    chromium: { executablePath(): string; launch(options: { headless: boolean }): Promise<LiveBrowser> };
}
const isLive = (m: unknown): m is LivePlaywright => typeof prop(prop(m, 'chromium'), 'launch') === 'function';
const loadPlaywright = (): LivePlaywright | null => {
    const where = process.env['WALK_PLAYWRIGHT'];
    if (where === undefined || where === '') return null;
    try {
        const loaded: unknown = createRequire(join(where, 'package.json'))('playwright');
        return isLive(loaded) ? loaded : null;
    } catch {
        return null;
    }
};
const skipLive = loadPlaywright() ? false : 'Playwright not loadable: set WALK_PLAYWRIGHT to a folder whose node_modules hold it';

const PAGE = `<!doctype html><title>Demo</title><body>
<button onclick="document.getElementById('o').textContent='clicked'">Add</button>
<input aria-label="Name">
<button onclick="fetch('/save',{method:'POST',body:'x'}).then(()=>{document.getElementById('o').textContent='saved'},()=>{document.getElementById('o').textContent='blocked'})">Save</button>
<p id="o"></p><a href="/popup" target="_blank">Popup</a> <a href="https://example.invalid/">Away</a>
<button onclick="document.getElementById('m').textContent = ['shift', 'ctrl'].filter((k) => event[k + 'Key']).join('+') || 'none'">Mod</button><p id="m"></p></body>`;
// A tab the scenario opens writes as it loads: the context-wide guard must stop it.
const POPUP = '<!doctype html><title>Pop</title><body><script>fetch("/popup-save", { method: "POST", body: "x" });</script></body>';
// The sign-in page flips a flag a moment after it loads, as a real one does once its session answers.
const LOGIN = '<!doctype html><title>In</title><body><script>setTimeout(() => { document.body.dataset.in = "1"; }, 300);</script></body>';

describe('replay in a real page', { skip: skipLive }, () => {
    let server: Server | undefined;
    let base = '';
    const hits = { post: 0, login: 0, popup: 0, late: 0 };
    const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

    it('serves the page', async () => {
        const srv = createServer((req, res) => {
            if (req.method === 'POST') {
                if (req.url === '/popup-save') hits.popup++;
                else if (req.url === '/late-save') hits.late++;
                else hits.post++;
                res.end('ok');
                return;
            }
            if (req.url === '/login') hits.login++;
            res.setHeader('content-type', 'text/html');
            res.end(req.url === '/login' ? LOGIN : req.url === '/popup' ? POPUP : PAGE);
        });
        server = srv;
        await new Promise<void>((done) => {
            srv.listen(0, '127.0.0.1', () => {
                done();
            });
        });
        const addr = srv.address();
        assert.ok(addr !== null && typeof addr === 'object');
        base = `http://127.0.0.1:${addr.port}`;
    });
    after(() => {
        server?.close();
    });

    const transcript = (): string =>
        [
            prompt,
            ...call('l01', 'navigate', { url: `${base}/` }, 6000, `navigated to ${base}/`),
            ...call('l02', 'read_page', { filter: 'interactive' }, 9000, 'button "Add" [ref_1] type="button"\ntextbox "Name" [ref_2] type="text"\nbutton "Save" [ref_3] type="button"'),
            ...call('l03', 'computer', { action: 'left_click', ref: 'ref_1' }, 12000, 'left_click at (10, 10) [ref_1]'),
            ...call('l04', 'form_input', { ref: 'ref_2', value: 'hello' }, 15000, 'filled ref_2 with value'),
            ...call('l05', 'computer', { action: 'left_click', ref: 'ref_2' }, 17000, 'left_click at (50, 10) [ref_2]'),
            ...call('l06', 'computer', { action: 'type', text: 'ab' }, 19000, 'typed 2 chars'),
            ...call('l07', 'computer', { action: 'left_click', ref: 'ref_3' }, 24000, 'left_click at (90, 10) [ref_3]'),
            ...call(
                'l08',
                'javascript_tool',
                { action: 'javascript_exec', text: "new Promise((r) => { const t = setInterval(() => { const o = document.getElementById('o').textContent; if (o !== 'clicked') { clearInterval(t); r(o); } }, 20); })" },
                27000,
                'blocked',
            ),
            ...call('l09', 'javascript_tool', { action: 'javascript_exec', text: "const i = document.querySelector('input'); document.getElementById('o').textContent = i.value + '!'; 1" }, 30000, '1'),
            ...call('l10', 'get_page_text', {}, 32000, 'x'),
            ...call('l11', 'computer', { action: 'screenshot' }, 34000, 'Screenshot size: 800x450'),
            ...call('l12', 'computer', { action: 'key', text: 'Tab' }, 36000, 'pressed Tab x1'),
        ].join('\n');

    const record = async (name: string, text: string): Promise<string> => {
        const dir = fresh(name);
        const transcriptFile = join(dir, 't.jsonl');
        const scenario = join(dir, 'scenario.ts');
        writeFileSync(transcriptFile, text);
        const r = await exec(['record', transcriptFile, scenario]);
        assert.equal(r.code, 0, r.out);
        return scenario;
    };

    it('replays every step, blocks the write, and reports timings', { timeout: 120000 }, async () => {
        const scenario = await record('live', transcript());
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', scenario, out, '--project', fresh('proj')]);
        assert.equal(r.code, 0, r.out);
        const res = readJson(join(out, 'result.json'));
        assert.equal(prop(res, 'ok'), true);
        const steps = arr(prop(res, 'steps'));
        assert.equal(steps.length, 12);
        for (const s of steps) {
            assert.equal(prop(s, 'ok'), true, JSON.stringify(s));
            assert.equal(typeof prop(s, 'ms'), 'number');
            assert.equal(typeof prop(s, 'recordedMs'), 'number');
        }
        assert.deepEqual(steps.map((s) => prop(s, 'recordedMs')), [6000, 3000, 3000, 3000, 2000, 2000, 5000, 3000, 3000, 2000, 2000, 2000]);
        const totals = prop(res, 'totals');
        assert.equal(prop(totals, 'recordedMs'), 36000);
        assert.equal(typeof prop(totals, 'wallMs'), 'number');
        assert.equal(prop(totals, 'ok'), 12);
        // The text of the page after the typed value: fill "hello", then "ab" typed into the focused input.
        const textFile = steps.map((s) => prop(s, 'text')).find((t) => typeof t === 'string');
        assert.ok(typeof textFile === 'string');
        assert.match(readFileSync(join(out, textFile), 'utf8'), /Add\s+Save\s+helloab!/u);
        const shot = steps.map((s) => prop(s, 'shot')).find((t) => typeof t === 'string');
        assert.ok(typeof shot === 'string' && existsSync(join(out, shot)), 'the screenshot step saved a file');
        const blocked = steps.flatMap((s) => arr(prop(s, 'blocked')));
        assert.deepEqual(blocked, [`POST ${base}/save`]);
        assert.equal(hits.post, 0, 'the server never saw the write');
    });

    it('guards a tab the scenario opens and stops a page load on another host', { timeout: 120000 }, async () => {
        const t = [
            prompt,
            ...call('p01', 'navigate', { url: `${base}/` }, 3000, `navigated to ${base}/`),
            ...call('p02', 'find', { query: 'links' }, 5000, '- link "Popup" [ref_1] href="/popup"\n- link "Away" [ref_2] href="https://example.invalid/"'),
            ...call('p03', 'computer', { action: 'left_click', ref: 'ref_1' }, 7000, 'clicked'),
            ...call('p04', 'computer', { action: 'wait', duration: 1 }, 9000, 'waited'),
            ...call('p05', 'computer', { action: 'left_click', ref: 'ref_2' }, 11000, 'clicked'),
            ...call('p06', 'computer', { action: 'wait', duration: 1 }, 13000, 'waited'),
        ].join('\n');
        const scenario = await record('live-popup', t);
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', scenario, out, '--project', fresh('proj')]);
        assert.equal(r.code, 0, r.out);
        assert.equal(hits.popup, 0, 'the popup tab wrote past the guard');
        const blocked = arr(prop(readJson(join(out, 'result.json')), 'steps')).flatMap((s) => arr(prop(s, 'blocked')));
        assert.ok(blocked.some((b) => String(b) === `POST ${base}/popup-save`), JSON.stringify(blocked));
        assert.ok(blocked.some((b) => String(b).startsWith('navigation to https://example.invalid')), JSON.stringify(blocked));
    });

    it('presses the modifiers of a recorded click', { timeout: 120000 }, async () => {
        const t = [
            prompt,
            ...call('k01', 'navigate', { url: `${base}/` }, 3000, `navigated to ${base}/`),
            ...call('k02', 'find', { query: 'Mod' }, 5000, '- button "Mod" [ref_1]'),
            ...call('k03', 'computer', { action: 'left_click', ref: 'ref_1', modifiers: 'shift+ctrl' }, 7000, 'clicked'),
            ...call('k04', 'get_page_text', {}, 9000, 'x'),
        ].join('\n');
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', await record('live-mod', t), out, '--project', fresh('proj')]);
        assert.equal(r.code, 0, r.out);
        const textFile = arr(prop(readJson(join(out, 'result.json')), 'steps')).map((s) => prop(s, 'text')).find((x) => typeof x === 'string');
        assert.ok(typeof textFile === 'string');
        assert.match(readFileSync(join(out, textFile), 'utf8'), /shift\+ctrl/u);
    });

    it('stops a write made after the last step and lists it in blockedTotal', { timeout: 120000 }, async () => {
        const dir = fresh('late');
        const scenario = join(dir, 'scenario.ts');
        writeFileSync(
            scenario,
            [
                `export const meta = { viewport: { width: 800, height: 600 }, origin: ${JSON.stringify(base)}, origins: [${JSON.stringify(base)}] };`,
                'export const steps = [',
                `    { tool: 'go', recordedMs: 0, run: async (page) => { await page.goto(${JSON.stringify(base + '/')}); } },`,
                // The step ends as the request is made, before the guard has judged it: a debounced save fires after the last step's snapshot.
                "    { tool: 'late', recordedMs: 0, run: async (page) => { const made = page.waitForRequest('**/late-save'); await page.evaluate(\"setTimeout(() => fetch('/late-save', { method: 'POST', body: 'x' }), 0); 1\"); await made; } },",
                '];',
                '',
            ].join('\n'),
        );
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', scenario, out, '--project', fresh('proj')]);
        assert.equal(r.code, 0, r.out);
        assert.equal(hits.late, 0, 'the late write reached the server');
        assert.deepEqual(arr(prop(readJson(join(out, 'result.json')), 'blockedTotal')), [`POST ${base}/late-save`]);
    });

    it('--allow-writes lets the write through', { timeout: 120000 }, async () => {
        const scenario = await record('live-writes', transcript());
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', scenario, out, '--project', fresh('proj'), '--allow-writes']);
        // The page reports "saved" instead of "blocked", so the poll step still ends; only the server count differs.
        assert.equal(r.code, 0, r.out);
        assert.equal(hits.post, 1);
        assert.equal(prop(readJson(join(out, 'result.json')), 'writesAllowed'), true);
    });

    it('stops at the first failed step and exits 1', { timeout: 120000 }, async () => {
        const text = [
            prompt,
            ...call('f1', 'navigate', { url: `${base}/` }, 3000, 'navigated'),
            ...call('f2', 'tabs_create', {}, 6000, 'created'),
            ...call('f3', 'computer', { action: 'screenshot' }, 9000, 'Screenshot size: 800x450'),
        ].join('\n');
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', await record('live-fail', text), out, '--project', fresh('proj')]);
        assert.equal(r.code, 1, r.out);
        const steps = arr(prop(readJson(join(out, 'result.json')), 'steps'));
        assert.equal(steps.length, 2);
        assert.equal(prop(steps[1], 'ok'), false);
        assert.match(String(prop(steps[1], 'error')), /not replayable: tabs_create/u);
    });

    it('visits the config sign-in pages first and waits for signIn.check', { timeout: 120000 }, async () => {
        const project = fresh('proj-signin');
        mkdirSync(join(project, '.claude'));
        writeFileSync(join(project, '.claude', 'walk.json'), JSON.stringify({ signIn: { visit: ['/login'], check: 'document.body.dataset.in === "1"' } }));
        const text = [prompt, ...call('s1', 'navigate', { url: `${base}/` }, 3000, 'navigated')].join('\n');
        const before = hits.login;
        const out = join(fresh('run'), 'out');
        const r = await exec(['run', await record('live-signin', text), out, '--project', project]);
        assert.equal(r.code, 0, r.out);
        assert.equal(hits.login - before, 1);
        assert.equal(prop(readJson(join(out, 'result.json')), 'ok'), true);
    });
});
