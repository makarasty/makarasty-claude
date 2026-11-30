#!/usr/bin/env node
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
// The Telegram watcher's stable entry: `inbox.mjs scheduler on` copies it to <config>/makarasty/bin/ and Task Scheduler
// starts it. It finds makarasty-tools where Claude Code loads it now, so a plugin update moves nothing the task points at.
//   node tg-watch.mjs [--config <claude config dir>]
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const at = process.argv.indexOf('--config');
const given = process.argv[at + 1];
if (at > 0 && given !== undefined && given !== '')
    process.env['CLAUDE_CONFIG_DIR'] = given;
const cfg = process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude');
const isObj = (value) => typeof value === 'object' && value !== null;
const json = (p) => {
    try {
        const parsed = JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/u, ''));
        return parsed;
    }
    catch {
        return undefined;
    }
};
const field = (value, key) => (isObj(value) ? value[key] : undefined);
const has = (r) => existsSync(join(r, 'skills', 'inbox', 'watcher.mjs'));
// A folder marketplace loads the plugin in place; any other install runs from its cache folder. Disabled: none.
export function pluginRoot() {
    if (field(field(json(join(cfg, 'settings.json')), 'enabledPlugins'), 'makarasty-tools@makarasty') === false)
        return undefined;
    const m = field(json(join(cfg, 'plugins', 'known_marketplaces.json')), 'makarasty');
    const source = field(m, 'source');
    const path = field(source, 'path');
    if (field(source, 'source') === 'directory' && typeof path === 'string' && path !== '') {
        const plugins = field(json(join(path, '.claude-plugin', 'marketplace.json')), 'plugins');
        const list = Array.isArray(plugins) ? plugins : [];
        const entry = list.find((p) => field(p, 'name') === 'makarasty-tools');
        const rel = field(entry, 'source');
        if (typeof rel === 'string' && has(join(path, rel)))
            return join(path, rel);
    }
    const inst = json(join(cfg, 'plugins', 'installed_plugins.json'));
    const rows = field(field(inst, 'plugins') ?? inst, 'makarasty-tools@makarasty');
    const rowList = Array.isArray(rows) ? rows : [];
    const r = field(rowList[0], 'installPath');
    return typeof r === 'string' && has(r) ? r : undefined;
}
const root = pluginRoot();
if (root !== undefined) {
    const mod = await import(__rewriteRelativeImportExtension(pathToFileURL(join(root, 'skills', 'inbox', 'watcher.mjs')).href));
    const run = field(mod, 'runWatcher');
    if (typeof run === 'function') {
        const result = await Reflect.apply(run, undefined, [{ root, pluginRoot }]);
        process.exitCode = typeof result === 'number' ? result : 1;
    }
}
