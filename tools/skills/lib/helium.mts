// Playwright launch options for a chosen Chromium executable. When it is the agents' Helium and Helium's automation
// launcher sits beside it (<helium root>/automation/launch.mts, made 2026-12-15), the launch runs on a fresh copy of a
// profile with Helium's bundled uBlock Origin off. Measured that day on Helium 0.23.1.1: with uBO on, an idle launch
// took 1269-1365 MB with one context and 2915-2960 MB with four (one uBO background page per context), against 354-357
// and 522-531 MB with it off; and uBO's first-launch tab reload aborted darkkitty's vitest browser run in 2 of 2 runs,
// 0 of 2 with it off (imputnet/helium#2891). Any other executable, or no launcher, launches as before.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface LaunchOptions { headless: boolean; executablePath?: string; args?: string[]; ignoreDefaultArgs?: boolean }

/** `<root>/automation/launch.mts` for `<root>/app/<build>/chrome.exe`, when it exists; else ''. */
export function heliumLauncher(exe: string): string {
  if (exe === '' || !/helium/iu.test(exe)) return '';
  const launcher = join(dirname(dirname(dirname(exe))), 'automation', 'launch.mts');
  return existsSync(launcher) ? launcher : '';
}

export async function launchOptions(exe: string, headless: boolean, args: readonly string[] = []): Promise<LaunchOptions> {
  const plain: LaunchOptions = { headless, ...(exe === '' ? {} : { executablePath: exe }), ...(args.length === 0 ? {} : { args: [...args] }) };
  const launcher = heliumLauncher(exe);
  if (launcher === '') return plain;
  const mod: unknown = await import(pathToFileURL(launcher).href);
  const make = typeof mod === 'object' && mod !== null && 'heliumLaunchOptions' in mod ? mod.heliumLaunchOptions : undefined;
  if (typeof make !== 'function') return plain;
  const out: unknown = Reflect.apply(make, undefined, [{ executablePath: exe, headless, args: [...args] }]);
  if (typeof out !== 'object' || out === null || !('args' in out) || !Array.isArray(out.args)) return plain;
  return { headless, executablePath: exe, ignoreDefaultArgs: true, args: out.args.filter((a): a is string => typeof a === 'string') };
}
