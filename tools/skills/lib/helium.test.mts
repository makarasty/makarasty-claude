// node --test tools/skills/lib/helium.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { heliumLauncher, launchOptions } from './helium.mts';

test('a browser that is not Helium launches as before', async () => {
  assert.equal(heliumLauncher('C:/pw/chromium-1255/chrome-win64/chrome.exe'), '');
  assert.deepEqual(await launchOptions('', true), { headless: true });
  assert.deepEqual(await launchOptions('C:/x/chrome.exe', false, ['--a']), { headless: false, executablePath: 'C:/x/chrome.exe', args: ['--a'] });
});

test('Helium with its automation launcher beside it takes the launcher args', async () => {
  const root = mkdtempSync(join(tmpdir(), 'helium-lib-test-'));
  try {
    const exe = join(root, 'app', 'helium_1', 'chrome.exe');
    assert.deepEqual(await launchOptions(exe, true), { headless: true, executablePath: exe }, 'no launcher: plain');
    mkdirSync(join(root, 'automation'), { recursive: true });
    writeFileSync(join(root, 'automation', 'launch.mts'), 'export const heliumLaunchOptions = (o: { args: string[] }) => ({ args: ["--user-data-dir=copy", ...o.args] });\n');
    assert.equal(heliumLauncher(exe), join(root, 'automation', 'launch.mts'));
    assert.deepEqual(await launchOptions(exe, true, ['--x']), { headless: true, executablePath: exe, ignoreDefaultArgs: true, args: ['--user-data-dir=copy', '--x'] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
