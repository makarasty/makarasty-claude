#!/usr/bin/env node
// The Telegram watcher's stable entry: `inbox.mts scheduler on` copies it to <config>/makarasty/bin/ and Task Scheduler
// starts it. It finds makarasty-tools where Claude Code loads it now, so a plugin update moves nothing the task points at.
//   node tg-watch.mts [--config <claude config dir>]
import { existsSync, readFileSync } from 'node:fs'
import { enableCompileCache } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const at = process.argv.indexOf('--config')
const given = process.argv[at + 1]
if (at > 0 && given !== undefined && given !== '') process.env['CLAUDE_CONFIG_DIR'] = given
const cfg = process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude')

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const json = (p: string): unknown => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/u, ''))
    return parsed
  } catch { return undefined }
}
const field = (value: unknown, key: string): unknown => (isObj(value) ? value[key] : undefined)
const has = (r: string): boolean => existsSync(join(r, 'skills', 'inbox', 'watcher.mts'))

// A folder marketplace loads the plugin in place; any other install runs from its cache folder. Disabled: none.
export function pluginRoot(): string | undefined {
  if (field(field(json(join(cfg, 'settings.json')), 'enabledPlugins'), 'makarasty-tools@makarasty') === false) return undefined
  const m = field(json(join(cfg, 'plugins', 'known_marketplaces.json')), 'makarasty')
  const source = field(m, 'source')
  const path = field(source, 'path')
  if (field(source, 'source') === 'directory' && typeof path === 'string' && path !== '') {
    const plugins = field(json(join(path, '.claude-plugin', 'marketplace.json')), 'plugins')
    const list: unknown[] = Array.isArray(plugins) ? plugins : []
    const entry = list.find((p) => field(p, 'name') === 'makarasty-tools')
    const rel = field(entry, 'source')
    if (typeof rel === 'string' && has(join(path, rel))) return join(path, rel)
  }
  const inst = json(join(cfg, 'plugins', 'installed_plugins.json'))
  const rows = field(field(inst, 'plugins') ?? inst, 'makarasty-tools@makarasty')
  const rowList: unknown[] = Array.isArray(rows) ? rows : []
  const r = field(rowList[0], 'installPath')
  return typeof r === 'string' && has(r) ? r : undefined
}

const root = pluginRoot()
if (root !== undefined) {
  // The task starts this every minute: without the cache node strips the watcher's types again each time [M97].
  enableCompileCache(join(root, '.cache', 'node-compile'))
  const mod: unknown = await import(pathToFileURL(join(root, 'skills', 'inbox', 'watcher.mts')).href)
  const run: unknown = field(mod, 'runWatcher')
  if (typeof run === 'function') {
    const result: unknown = await Reflect.apply(run, undefined, [{ root, pluginRoot }])
    process.exitCode = typeof result === 'number' ? result : 1
  }
}
