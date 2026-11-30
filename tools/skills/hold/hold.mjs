#!/usr/bin/env node
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
// hold.mjs - the list a hold keeps on disk: <dir>/index.md plus one NN.md per item and img/NN-k.ext copies.
// No dependencies. An item's text is stored verbatim in a quote block, never reworded.
//
// The folder is hold/<session id>/ under $CLAUDE_CONFIG_DIR/makarasty (default ~/.claude): the id comes from
// --sid, else $CLAUDE_CODE_SESSION_ID, else $CLAUDE_SESSION_ID. --dir <path> names a folder outright. Both
// refuse an empty id and the hold root itself.
//
//   init [codeword]                      make the folder, print its path; index.md starts `collecting <codeword>`.
//                                        A folder that reads `released` is first renamed <sid>-<YYYYMMDD-HHMM>: a second hold starts fresh
//   dir                                  print the folder
//   add [--from FILE]                    FILE (else stdin): optional header lines `where:` `reading:` `flag:` `img:`,
//                                        a `---` line, then the person's text. Prints `NN chars=.. img=ok/seen ..`
//   status NN <st> <evidence...>         st = open done partial not-done unseen dropped merged->NN (evidence after `--` may start with --).
//                                        An item with `img:` or `visual: yes` is `done` only when the evidence names its img/NN-after.<ext> and `judge: <agent> seen-fixed|not-fixed` (not-fixed is refused); else `unseen`
//   means NN <text> [--visual]           add a `means:` line (what done means, one per sub-ask); every non-dropped item needs one before check passes. --visual marks a screen item
//   scope NN <n> <of>                    a breadth item ("all", "everywhere") touched n of `of`; `done` is refused while n < of
//   table                                the closing table: non-done rows in full, done rows as one line, `ask:` lists every unfinished item
//   cover <run dir>                      exit 1 and list the items no task under <run dir>/tasks names with a `hold: NN` line
//   edit NN --from FILE                  replace the text, keep the old one in the file as `previous`
//   drop NN <reason>                     the person removed the item (status dropped)
//   check                                exit 1 and list every item or stray file that is not final
//   release [--drop REASON]              first line becomes `released <codeword>`; --drop marks every unfinished item not-done
//   carry <old-sid|old-dir> [--all]      copy unfinished items (not-done, partial, open) into this folder, print old->new; the source gets a `carried-to` marker (a repeat into the same folder is refused, `last` skips it)
//   last                                 print the newest earlier folder of this project with a not-done/partial/unseen/open item not yet carried
//   clean                                remove folders/files older than a day holding only a `collecting` line
//
// Exit 0 = ok, 1 = refused or check failed. Flags --reading --where --flag --img on add are a fallback to the header.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
// tools/skills/lib/*.mjs is plain JavaScript beside this script. It is loaded by its path at run time, so this file
// type-checks whether or not that folder has been ported to TypeScript yet; each function is checked when loaded.
async function libFn(spec, name) {
    const mod = await import(__rewriteRelativeImportExtension(spec));
    const fn = typeof mod === 'object' && mod !== null ? Reflect.get(mod, name) : undefined;
    if (typeof fn !== 'function')
        throw new TypeError(`${spec} has no function ${name}`);
    return (...args) => Reflect.apply(fn, mod, args);
}
const unmsysFn = await libFn('../lib/msys.mjs', 'unmsys');
const chatsFn = await libFn('../lib/live.mjs', 'chats');
// lib/msys.mjs: the text of an argument with the Git Bash install path taken off the front again.
const unmsys = (s) => {
    const v = unmsysFn(s);
    return typeof v === 'string' ? v : s;
};
// The open chats on this machine: the session id and state of each one (lib/live.mjs).
const liveChats = () => {
    const rows = chatsFn();
    const rowList = Array.isArray(rows) ? rows : [];
    return rowList.flatMap((c) => (isRecord(c) && typeof c['id'] === 'string' && typeof c['state'] === 'string' ? [{ id: c['id'], state: c['state'] }] : []));
};
const argv = process.argv.slice(2);
function die(m) {
    console.error(`hold: ${m}`);
    process.exit(1);
}
const filled = (v) => v !== undefined && v !== '';
const grp = (m, i) => m[i] ?? '';
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const errCode = (e) => (isRecord(e) ? e['code'] : undefined);
const pad = (n) => String(n).padStart(2, '0');
const read = (p) => readFileSync(p, 'utf8').replace(/^\uFEFF/u, '');
const lines = (s) => s.split('\n').filter((l) => l !== '');
// a backslash path breaks in a Git Bash command line
const fwd = (p) => p.replaceAll('\\', '/');
const one = (s) => s.replace(/\s+/gu, ' ').trim();
const orDash = (a) => (a.length > 0 ? a.join(' ') : '-');
const DAY = 86400000;
const FINAL = /^(done|partial|not-done|unseen|dropped|merged→\d+)$/u;
const CONFIG_DIR = process.env['CLAUDE_CONFIG_DIR'];
const root = join(filled(CONFIG_DIR) ? CONFIG_DIR : join(homedir(), '.claude'), 'makarasty', 'hold');
// Git Bash rewrites an argument that starts with / (see lib/msys.mjs). Undone for text; --from, --dir and --sid stay as given.
// Positionals and --key value pairs; --all is a switch, --flag and --img repeat, a bare -- ends the options.
function parse(args) {
    const pos = [];
    const opt = { flag: [], img: [], all: false, visual: false };
    let raw = false;
    for (let i = 0; i < args.length; i++) {
        const a = unmsys(args[i] ?? '');
        if (raw) {
            pos.push(a);
        }
        else if (a === '--') {
            raw = true;
        }
        else if (a === '--all') {
            opt.all = true;
        }
        else if (a === '--visual') {
            opt.visual = true;
        }
        else if (a.startsWith('--')) {
            const k = a.slice(2);
            i++;
            const v = ['from', 'dir', 'sid'].includes(k) ? args[i] : (args[i] === undefined ? undefined : unmsys(args[i] ?? ''));
            if (v === undefined)
                die(`${a} needs a value`);
            if (k === 'flag')
                opt.flag.push(v);
            else if (k === 'img')
                opt.img.push(v);
            else if (k === 'sid' || k === 'dir' || k === 'from' || k === 'where' || k === 'reading' || k === 'drop')
                opt[k] = v;
        }
        else {
            pos.push(a);
        }
    }
    return { pos, opt };
}
const validSid = (s) => s !== undefined && /^[\w.-]+$/u.test(s) && s !== '.' && s !== '..';
const sidOf = (opt) => [opt.sid, process.env['CLAUDE_CODE_SESSION_ID'], process.env['CLAUDE_SESSION_ID']].find(validSid);
function dirFor(opt, lenient = false) {
    const sid = sidOf(opt);
    let dir = '';
    if (filled(opt.dir))
        dir = resolve(opt.dir);
    else if (sid !== undefined)
        dir = join(root, sid);
    if (dir === '' || resolve(dir) === resolve(root)) {
        if (lenient)
            return '';
        die('no session id (use --sid or set CLAUDE_CODE_SESSION_ID); refusing to touch the hold root');
    }
    return dir;
}
const indexOf = (dir) => join(dir, 'index.md');
const fmt = (i) => `${i.nn} | ${i.status} | ${i.title} | ${i.flags}`.replace(/ $/u, '');
const ensureIndex = (dir, word = 'абрикос') => {
    mkdirSync(join(dir, 'img'), { recursive: true });
    if (!existsSync(indexOf(dir)))
        writeFileSync(indexOf(dir), `collecting ${word}\n`);
};
function items(dir) {
    if (!existsSync(indexOf(dir)))
        die(`no ${indexOf(dir)}`);
    return lines(read(indexOf(dir))).slice(1).flatMap((l) => {
        const m = /^(\d+) \| ([^|]*?) \| (.*?) \|(.*)$/u.exec(l);
        return m === null ? [] : [{ nn: grp(m, 1), status: grp(m, 2), title: grp(m, 3), flags: grp(m, 4).trim() }];
    });
}
const firstLine = (dir) => read(indexOf(dir)).split('\n')[0] ?? '';
// Temp file plus rename: a kill mid-write leaves the old index, never a torn one.
const writeIndex = (dir, first, its) => {
    const t = `${indexOf(dir)}.${process.pid}.tmp`;
    writeFileSync(t, `${[first, ...its.map(fmt)].join('\n')}\n`);
    renameSync(t, indexOf(dir));
};
// An empty NN.md older than a minute is a number add reserved and never filled (killed in between): not an item.
const reservedDead = (dir, n) => {
    try {
        const s = statSync(join(dir, `${n}.md`));
        return s.size === 0 && Date.now() - s.mtimeMs > 60000;
    }
    catch {
        return false;
    }
};
const files = (dir) => readdirSync(dir).flatMap((f) => (/^\d+\.md$/u.test(f) && !reservedDead(dir, f.slice(0, -3)) ? [f.slice(0, -3)] : []));
const nextNn = (dir) => Math.max(0, ...items(dir).map((i) => Number(i.nn)), ...files(dir).map(Number)) + 1;
const stdin = () => {
    try {
        return readFileSync(0, 'utf8');
    }
    catch {
        return '';
    }
};
const quote = (t) => t.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
const unquote = (l) => l.replace(/^> ?/u, '');
// The short title: cut on a word boundary, a bar cannot break the index line. Code points: an emoji is never cut in half.
const title = (s) => {
    const c = Array.from(one(s).replaceAll('|', '/'));
    if (c.length <= 60)
        return c.join('');
    const k = c.lastIndexOf(' ', 60);
    return `${c.slice(0, k > 20 ? k : 60).join('')}…`;
};
// The person's text of an item file: the first quote block, up to a `previous` section.
function textOf(file) {
    const L = read(file).split('\n');
    const q = L.findIndex((l) => /^>( |$)/u.test(l));
    if (q < 0)
        return '';
    const e = L.findIndex((l, i) => i > q && /^previous \(replaced/u.test(l));
    return L.slice(q, e < 0 ? L.length : e).join('\n').replace(/\n+$/u, '').split('\n').map(unquote).join('\n');
}
// Header lines, a `---` line, then the text. Without a clean header the whole input is the text.
function draft(raw) {
    const L = raw.replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n').replace(/\n+$/u, '').split('\n');
    const h = { flag: [], img: [] };
    const cut = L.indexOf('---');
    if (cut < 0 || !L.slice(0, cut).every((l) => /^(where|reading|flag|img):/u.test(l)))
        return { h, text: L.join('\n') };
    for (const l of L.slice(0, cut)) {
        const m = /^(\w+):\s*(.*)$/u.exec(l);
        if (m === null)
            continue;
        const k = grp(m, 1);
        const v = grp(m, 2);
        if (k === 'flag')
            h.flag.push(v);
        else if (k === 'img')
            h.img.push(v);
        else if (k === 'where')
            h.where = v;
        else if (k === 'reading')
            h.reading = v;
    }
    return { h, text: L.slice(cut + 1).join('\n') };
}
function readInput(opt) {
    let raw;
    if (filled(opt.from)) {
        if (!existsSync(opt.from))
            die(`no such file: ${opt.from}`);
        raw = read(opt.from);
    }
    else {
        raw = stdin();
    }
    const { h, text } = draft(raw);
    if (text.trim() === '')
        die('empty text, nothing to record');
    return { text, where: opt.where ?? h.where, reading: opt.reading ?? h.reading, flag: [...h.flag, ...opt.flag], img: [...h.img, ...opt.img] };
}
// ---- screenshots: a Temp file can be cleaned, so every image the text names is copied at once ----
const EXT = /\.(?:png|jpe?g|gif|webp|heic|bmp)(?![\w])/giu;
const START = /(?<![^\s"'([=<])(?:[A-Za-z]:[\\/]|\/)/gu;
const isFile = (p) => {
    try {
        return statSync(p).isFile();
    }
    catch {
        return false;
    }
};
// A Git Bash path (/c/Users/..) is tried as C:/Users/.. when it does not exist as written.
const found = (p) => [p, p.replace(/^\/([A-Za-z])\//u, '$1:/')].find(isFile);
// Paths in the text: from each start, the growing prefixes up to an image extension (spaces and parentheses
// belong to a path); the first that exists wins, else the shortest is a miss.
// A budget of file checks per text: 2000 `/a.png` in one paste made 170k stats and took 11 s; a real report
// names a handful of screenshots.
function imagesIn(text) {
    const seen = [];
    let budget = 400;
    for (const line of text.split('\n')) {
        const ends = [...line.matchAll(EXT)].map((m) => m.index + m[0].length);
        let from = 0;
        for (const m of line.matchAll(START)) {
            if (m.index < from)
                continue;
            const cands = ends.filter((e) => e > m.index && e - m.index < 300).slice(0, 12);
            const first = cands[0];
            if (first === undefined)
                continue;
            let hit = first;
            for (const c of cands) {
                if (budget-- > 0 && found(line.slice(m.index, c)) !== undefined) {
                    hit = c;
                    break;
                }
            }
            const e = hit;
            seen.push(line.slice(m.index, e));
            from = e;
        }
    }
    return seen;
}
function copyImgs(dir, nn, text, extra, k0 = 0) {
    mkdirSync(join(dir, 'img'), { recursive: true });
    const all = [...new Set([...imagesIn(text), ...extra])];
    const got = new Map();
    const missed = [];
    const out = [];
    for (const p of all) {
        const f = found(p);
        if (f === undefined) {
            missed.push(p);
            continue;
        }
        if (got.has(resolve(f)))
            continue;
        const rel = `img/${nn}-${k0 + got.size + 1}${extname(f).toLowerCase()}`;
        copyFileSync(f, join(dir, rel));
        got.set(resolve(f), rel);
        out.push(`img: ${rel} (from ${p})`);
    }
    return { out, seen: all.length, copied: got.size, missed };
}
// An earlier done item of this project with the same `where:` is a repeat: flagged, never merged.
function backOf(dir, where) {
    const pj = join(dir, 'project.txt');
    if (!filled(where) || !existsSync(pj) || !existsSync(root))
        return undefined;
    const proj = read(pj).trim();
    const w = one(where).toLowerCase();
    for (const e of readdirSync(root)) {
        const p = join(root, e);
        if (resolve(p) === resolve(dir) || !existsSync(indexOf(p)) || !existsSync(join(p, 'project.txt')) || read(join(p, 'project.txt')).trim() !== proj)
            continue;
        for (const i of items(p)) {
            if (i.status !== 'done' || !existsSync(join(p, `${i.nn}.md`)))
                continue;
            const m = /^where: (.*)$/mu.exec(read(join(p, `${i.nn}.md`)));
            if (m !== null && one(grp(m, 1)).toLowerCase() === w)
                return `${e}/${i.nn}`;
        }
    }
    return undefined;
}
// Reserve the next item number: wx, so two adds at once cannot take one number.
function reserve(dir) {
    for (let n = nextNn(dir);; n++) {
        try {
            writeFileSync(join(dir, `${pad(n)}.md`), '', { flag: 'wx' });
            return pad(n);
        }
        catch (e) {
            if (errCode(e) !== 'EEXIST')
                throw e;
        }
    }
}
function add(dir, opt) {
    const x = readInput(opt);
    ensureIndex(dir);
    const norm = (s) => one(s).toLowerCase();
    const dup = items(dir).find((i) => existsSync(join(dir, `${i.nn}.md`)) && norm(textOf(join(dir, `${i.nn}.md`))) === norm(x.text));
    const nn = reserve(dir);
    const im = copyImgs(dir, nn, x.text, x.img);
    const head = [`# ${nn}`, `time: ${new Date().toISOString()}`, 'status: open'];
    if (filled(x.where))
        head.push(`where: ${one(x.where)}`);
    const back = backOf(dir, x.where);
    if (back !== undefined)
        head.push(`back: ${back}`);
    head.push(...im.out);
    if (filled(x.reading))
        head.push(`reading (the chat's, not the person's): ${one(x.reading)}`);
    writeFileSync(join(dir, `${nn}.md`), `${head.join('\n')}\n\n${quote(x.text)}\n`);
    appendFileSync(indexOf(dir), `${fmt({ nn, status: 'open', title: title(x.reading ?? x.text.split('\n').find((l) => l.trim() !== '') ?? ''), flags: x.flag.join(', ').replaceAll('|', '/') })}\n`);
    if (filled(opt.from) && resolve(opt.from).startsWith(resolve(dir, 'inbox')))
        rmSync(opt.from, { force: true });
    console.log(`${nn} chars=${x.text.length} img=${im.copied}/${im.seen}${im.missed.length > 0 ? ` missed: ${im.missed.join(', ')}` : ''} where=${filled(x.where) ? one(x.where) : '-'}${dup === undefined ? '' : ` dup=${dup.nn}`}${back === undefined ? '' : ` back=${back}`}`);
}
// ---- status and its evidence ----
// What an item file says about itself: its `means:` lines, whether it is a screen item, its breadth count.
// New rules (means, after-shot, scope) apply only to holds made after they shipped: init drops this marker.
const strict = (dir) => existsSync(join(dir, 'rules2'));
function meta(dir, nn) {
    const f = join(dir, `${nn}.md`);
    const b = existsSync(f) ? read(f) : '';
    const sc = /^scope: (\d+) of (\d+)$/mu.exec(b);
    return { means: [...b.matchAll(/^means: (.*\S.*)$/gmu)].map((m) => m[1] ?? ''), visual: /^visual: yes$/mu.test(b) || /^img: /mu.test(b), scope: sc === null ? null : [Number(sc[1]), Number(sc[2])] };
}
// `done` of a screen item needs a look: its after-shot exists and a judge other than the worker is named.
const bare = (t) => t.replace(/^["'(]|["'),.;]$/gu, '');
// The shot may be written img/NN-after.png, with the hold dir in front, or with backslashes.
// A copy of a before-shot proves nothing: the after-shot must differ in bytes from every other image of the item.
const copyOfBefore = (dir, nn, rel) => {
    const a = readFileSync(join(dir, rel));
    return readdirSync(join(dir, 'img')).some((f) => f.startsWith(`${nn}-`) && `img/${f}`.toLowerCase() !== rel.toLowerCase() && readFileSync(join(dir, 'img', f)).equals(a));
};
// format: judge: <agent> seen-fixed|not-fixed
const afterOk = (dir, nn, ev) => {
    const named = ev.split(' ').map((t) => bare(t).replaceAll('\\', '/')).some((t) => {
        const m = new RegExp(`(?:^|/)(img/${nn}-after\\.\\w+)$`, 'u').exec(t);
        return m !== null && existsSync(join(dir, grp(m, 1))) && !copyOfBefore(dir, nn, grp(m, 1));
    });
    return named && /judge:\s*(?!(?:none|no|n\/a|self|-)(?:\s|$))\S/iu.test(ev) && !/judge:.*\bnot-fixed\b/iu.test(ev);
};
function evidenceOk(st, evidence, c) {
    const ev = one(evidence);
    if (st === 'dropped')
        return ev !== '';
    if (st === 'done' && c !== undefined && strict(c.dir)) {
        if (c.scope !== null && c.scope[0] < c.scope[1])
            return false;
        if (c.visual && !afterOk(c.dir, c.nn, ev))
            return false;
    }
    if (st === 'partial' && !/(left|осталось):\s*\S/iu.test(ev))
        return false;
    const path = ev.split(' ').some((t) => {
        const p = t.replace(/:\d+(?:[-,]\d+)*$/u, '').replace(/^["'(]|["'),.;]$/gu, '');
        return /[\\/.]/u.test(p) && existsSync(p);
    });
    return path || ev.split(' ').length >= 3;
}
const WHY = { partial: 'partial needs "<what is done>; left: <what is not>"', dropped: 'dropped needs the reason', done: 'a screen item (img: or visual: yes) is done only with its img/NN-after.<ext> in the evidence plus "judge: <other agent>", else unseen; a breadth item (scope: n of N) only when n = N' };
const whyOf = (st) => (filled(WHY[st]) ? `; ${WHY[st]}` : '');
function status(dir, nnRaw, stRaw, ev, force = false) {
    const nn = pad(Number(nnRaw));
    let st = stRaw.replace('->', '→').replace(/^merged-(\d+)$/u, 'merged→$1');
    const m = /^merged→(\d+)$/u.exec(st);
    if (m !== null)
        st = `merged→${pad(Number(grp(m, 1)))}`;
    if (st !== 'open' && !FINAL.test(st))
        die(`"${st}" is not open, done, partial, not-done, unseen, dropped or merged→NN`);
    if (m !== null && !existsSync(join(dir, `${pad(Number(grp(m, 1)))}.md`)))
        die(`merged target ${pad(Number(grp(m, 1)))} does not exist`);
    if (m !== null && pad(Number(grp(m, 1))) === nn)
        die('an item cannot merge into itself');
    if (m !== null && strict(dir) && meta(dir, nn).visual && !meta(dir, pad(Number(grp(m, 1)))).visual)
        die('a screen item cannot merge into a text item: nobody looks at it; give it its own status');
    if (!force && st !== 'open' && m === null && !evidenceOk(st, ev, { dir, nn, ...meta(dir, nn) }))
        die(`${st} needs evidence: an existing path (file:line) or at least three words${whyOf(st)}`);
    const its = items(dir);
    const it = its.find((i) => i.nn === nn);
    if (it === undefined)
        die(`no item ${nn}`);
    it.status = st;
    writeIndex(dir, firstLine(dir), its);
    const f = join(dir, `${nn}.md`);
    const line = `status: ${st}${one(ev) === '' ? '' : ` | ${one(ev)}`}`;
    const body = read(f);
    writeFileSync(f, /^status:.*$/mu.test(body) ? body.replace(/^status:.*$/mu, () => line) : body.replace('\n', () => `\n${line}\n`));
}
// What stops a report: items not final (or final without proof), then stray files, then an unreleased index.
function itemProblem(dir, i, by) {
    const f = join(dir, `${i.nn}.md`);
    const tag = `${i.nn} ${i.status}: ${i.title}`;
    if (!existsSync(f))
        return `${i.nn} has no ${i.nn}.md: ${i.title}`;
    const m = /^status: (\S+)(?: \| (.*))?$/mu.exec(read(f));
    if (!FINAL.test(i.status))
        return tag;
    if (m === null || m[1] !== i.status)
        return `${i.nn} index says ${i.status}, ${i.nn}.md says ${m?.[1] ?? 'nothing'}: ${i.title}`;
    if (i.status.startsWith('merged')) {
        const t = by.get(i.status.split('→')[1] ?? '');
        if (t === undefined)
            return `${i.nn} merges into a missing item: ${i.title}`;
        if (strict(dir) && meta(dir, i.nn).visual && !meta(dir, t.nn).visual)
            return `${i.nn} is a screen item merged into the text item ${t.nn}: nobody looks at it`;
        if (!FINAL.test(t.status) || t.status.startsWith('merged'))
            return `${i.nn} merges into ${t.nn}, which is ${t.status} (a merge needs a final, unmerged target): ${i.title}`;
        return undefined;
    }
    if (!evidenceOk(i.status, m[2] ?? '', { dir, nn: i.nn, ...meta(dir, i.nn) }))
        return `${tag} (evidence missing or too thin${whyOf(i.status)})`;
    if (strict(dir) && /^(done|partial|unseen)$/u.test(i.status) && meta(dir, i.nn).means.length === 0)
        return `${tag} (no means: line; say what done means: hold.mjs means ${i.nn} '<text>')`;
    return undefined;
}
function problems(dir) {
    const its = items(dir);
    const by = new Map(its.map((i) => [i.nn, i]));
    const bad = its.flatMap((i) => itemProblem(dir, i, by) ?? []);
    const strays = files(dir).filter((n) => !by.has(n)).map((n) => `${n}.md is not in index.md`);
    const open = firstLine(dir).startsWith('released') ? [] : [`index.md still reads "${firstLine(dir)}": run release`];
    return { its, bad, strays, open };
}
function check(dir) {
    const { its, bad, strays, open } = problems(dir);
    const all = [...(its.length > 0 ? [] : ['no items: nothing was recorded']), ...bad];
    if (all.length > 0)
        console.log(all.join('\n'));
    if (strays.length > 0)
        console.log(`strays:\n${strays.join('\n')}`);
    if (open.length > 0)
        console.log(open.join('\n'));
    if (all.length > 0 || strays.length > 0 || open.length > 0) {
        console.log(`${bad.length} of ${its.length} items not final`);
        process.exit(1);
    }
    console.log(`ok, ${its.length} items final`);
}
function means(dir, nnRaw, text, visual) {
    const nn = pad(Number(nnRaw));
    const f = join(dir, `${nn}.md`);
    if (!existsSync(f))
        die(`no item ${nn}`);
    if (one(text) === '')
        die('means needs the text');
    const added = [`means: ${one(text)}`, ...(visual && !meta(dir, nn).visual ? ['visual: yes'] : [])].join('\n');
    const b = read(f);
    if (!/^status:/mu.test(b))
        die(`${nn}.md has no status line`);
    writeFileSync(f, b.replace(/^status:.*$/mu, (m) => `${m}\n${added}`));
}
function scope(dir, nnRaw, n, of) {
    const nn = pad(Number(nnRaw));
    const f = join(dir, `${nn}.md`);
    if (!existsSync(f))
        die(`no item ${nn}`);
    if (!/^\d+$/u.test(n) || !/^[1-9]\d*$/u.test(of) || Number(n) > Number(of))
        die('scope needs <n> <of> with n <= of, both counted, not guessed');
    const b = read(f);
    const line = `scope: ${Number(n)} of ${Number(of)}`;
    if (!/^status:/mu.test(b))
        die(`${nn}.md has no status line`);
    writeFileSync(f, /^scope:.*$/mu.test(b) ? b.replace(/^scope:.*$/mu, line) : b.replace(/^status:.*$/mu, (m) => `${m}\n${line}`));
}
// The closing table, by the person's numbers: non-done rows and repeats in full, done rows as one line.
function table(dir) {
    const done = [];
    const rows = [];
    const ask = [];
    for (const i of items(dir)) {
        const f = join(dir, `${i.nn}.md`);
        const b = existsSync(f) ? read(f) : '';
        const m = /^status: (\S+)(?: \| (.*))?$/mu.exec(b);
        const st = m?.[1] ?? i.status;
        const back = /^back: (.*)$/mu.exec(b)?.[1];
        const q = existsSync(f) ? title(textOf(f)) : i.title;
        if (st === 'done' && !filled(back)) {
            done.push(i.nn);
            continue;
        }
        rows.push(`${i.nn} | ${st} | ${q} | ${m?.[2] ?? '-'}${filled(back) ? ` | came back: ${back}` : ''}`);
        if (!/^(done|dropped|merged)/u.test(st))
            ask.push(i.nn);
    }
    console.log([...rows, `done: ${orDash(done)}`, `ask: ${orDash(ask)}`].join('\n'));
}
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory())
        return walk(join(d, e.name));
    return e.name.endsWith('.md') ? [join(d, e.name)] : [];
});
// Every live item must be named by a `hold: NN[, NN]` line of some task file; the fleet does not start otherwise.
function cover(dir, run) {
    const t = join(resolve(run), 'tasks');
    if (!existsSync(t))
        die(`no ${t}`);
    const named = new Set();
    for (const f of walk(t)) {
        for (const m of read(f).matchAll(/^hold:[ \t]*([^#\n]*)/gmu)) {
            for (const n of (m[1] ?? '').match(/\d+/gu) ?? [])
                named.add(pad(Number(n)));
        }
    }
    const miss = items(dir).filter((i) => !/^(dropped|merged)/u.test(i.status) && !named.has(i.nn));
    if (miss.length > 0) {
        console.log(`no task names these items (add a hold: line, or ask to drop them):\n${miss.map((i) => `${i.nn} ${i.title}`).join('\n')}`);
        process.exit(1);
    }
    console.log(`ok, ${items(dir).length} items covered`);
}
function release(dir, opt) {
    if (opt.drop !== undefined) {
        for (const i of items(dir))
            if (!FINAL.test(i.status))
                status(dir, i.nn, 'not-done', opt.drop, true);
    }
    const [, word = ''] = /^\S+ ?(.*)$/u.exec(firstLine(dir)) ?? [];
    writeIndex(dir, `released${word === '' ? '' : ` ${word}`}`, items(dir));
}
function edit(dir, nnRaw, opt) {
    const nn = pad(Number(nnRaw));
    const f = join(dir, `${nn}.md`);
    if (!existsSync(f))
        die(`no item ${nn}`);
    if (!filled(opt.from))
        die('edit needs --from FILE with the new text');
    const x = readInput(opt);
    const L = read(f).split('\n');
    const q = L.findIndex((l) => /^>( |$)/u.test(l));
    if (q < 0)
        die(`${nn}.md has no quote block`);
    const head = L.slice(0, q);
    while (head.at(-1) === '')
        head.pop();
    const set = (re, line) => {
        const k = head.findIndex((l) => re.test(l));
        if (k < 0)
            head.push(line);
        else
            head[k] = line;
    };
    set(/^status:/u, 'status: open');
    if (filled(x.where))
        set(/^where:/u, `where: ${one(x.where)}`);
    if (filled(x.reading))
        set(/^reading \(/u, `reading (the chat's, not the person's): ${one(x.reading)}`);
    head.push(...copyImgs(dir, nn, x.text, x.img, head.filter((l) => l.startsWith('img:')).length).out);
    const old = L.slice(q).join('\n').replace(/\n+$/u, '');
    writeFileSync(f, `${head.join('\n')}\n\n${quote(x.text)}\n\nprevious (replaced ${new Date().toISOString()}):\n${old}\n`);
    const its = items(dir);
    const it = its.find((i) => i.nn === nn);
    if (it !== undefined) {
        it.status = 'open';
        if (filled(x.reading))
            it.title = title(x.reading);
        if (x.flag.length > 0)
            it.flags = x.flag.join(', ').replaceAll('|', '/');
        writeIndex(dir, firstLine(dir), its);
    }
    if (resolve(opt.from).startsWith(resolve(dir, 'inbox')))
        rmSync(opt.from, { force: true });
    console.log(`${nn} edited chars=${x.text.length}`);
}
// One item of an older hold, rewritten under its new number: status back to open, images copied over.
function carriedBody(from, dir, i, nn, tag) {
    return read(join(from, `${i.nn}.md`)).split('\n').flatMap((l) => {
        if (l.startsWith('# '))
            return [`# ${nn}`];
        if (/^status:/u.test(l))
            return ['status: open', `carried: ${tag}/${i.nn}`, `previous-status: ${l.slice(8)}`];
        const im = /^img: img\/\d+-(\d+)(\.\w+)/u.exec(l);
        if (im === null)
            return [l];
        const s = readdirSync(join(from, 'img')).find((f) => f.startsWith(`${i.nn}-${grp(im, 1)}.`));
        mkdirSync(join(dir, 'img'), { recursive: true });
        if (s !== undefined)
            copyFileSync(join(from, 'img', s), join(dir, 'img', `${nn}-${grp(im, 1)}${grp(im, 2)}`));
        return [l.replace(/^img: img\/\d+-/u, `img: img/${nn}-`)];
    }).join('\n');
}
function carry(dir, src, all) {
    const from = /[\\/]/u.test(src) ? resolve(src) : join(root, src);
    if (!existsSync(indexOf(from)))
        die(`no hold at ${from}`);
    if (resolve(from) === resolve(dir))
        die('a hold cannot carry itself');
    ensureIndex(dir, firstLine(from).split(' ')[1] ?? 'абрикос');
    const empty = items(dir).length === 0;
    const tag = basename(from);
    // the marker lives in the source, so a rename of either folder cannot lose it
    const mark = join(from, 'carried-to');
    if (existsSync(mark) && lines(read(mark)).includes(basename(dir)))
        die(`already carried from ${tag}`);
    const rank = new Map([['not-done', 0], ['partial', 1], ['unseen', 1], ['open', 2]]);
    const old = items(from).filter((i) => all || rank.has(i.status));
    old.sort((a, b) => (rank.get(a.status) ?? 3) - (rank.get(b.status) ?? 3) || Number(a.nn) - Number(b.nn));
    const map = [];
    for (const i of old) {
        const nn = pad(nextNn(dir));
        writeFileSync(join(dir, `${nn}.md`), carriedBody(from, dir, i, nn, tag));
        appendFileSync(indexOf(dir), `${fmt({ nn, status: 'open', title: i.title, flags: i.flags })}\n`);
        map.push(`${tag}/${i.nn}→${nn}`);
    }
    if (old.length > 0)
        appendFileSync(mark, `${basename(dir)}\n`);
    if (existsSync(join(from, 'rules2')) || empty)
        writeFileSync(join(dir, 'rules2'), '');
    if (!existsSync(join(dir, 'project.txt')))
        writeFileSync(join(dir, 'project.txt'), `${process.cwd()}\n`);
    console.log(`carried ${old.length} of ${items(from).length}${map.length > 0 ? `\n${map.join('\n')}` : ''}`);
}
// The newest earlier folder of this project with an item still not-done, partial, unseen or open that no other
// folder has carried: what "carry over" refers to. A properly closed hold qualifies; only a still-collecting folder of a live chat is skipped.
function last(opt) {
    const cur = dirFor(opt, true);
    const proj = existsSync(join(cur, 'project.txt')) ? read(join(cur, 'project.txt')).trim() : process.cwd();
    if (!existsSync(root))
        return;
    const all = readdirSync(root).map((e) => join(root, e)).filter((p) => existsSync(indexOf(p)));
    const carried = (p) => existsSync(join(p, 'carried-to'));
    const unfinished = (p) => items(p).filter((i) => /^(not-done|partial|unseen|open)$/u.test(i.status));
    // another open chat's collecting hold (live, or idle with its process up) is not "earlier"
    const liveIds = new Set(liveChats().filter((x) => (x.state === 'live' || x.state === 'idle') && x.id !== '').map((x) => x.id));
    const collectingNow = (p) => liveIds.has(basename(p)) && (firstLine(p).startsWith('collecting') || items(p).some((i) => i.status === 'open'));
    const c = all.filter((p) => resolve(p) !== resolve(cur) && !collectingNow(p) && existsSync(join(p, 'project.txt')) && read(join(p, 'project.txt')).trim() === proj)
        .filter((p) => unfinished(p).length > 0 && !carried(p)).sort((a, b) => statSync(indexOf(b)).mtimeMs - statSync(indexOf(a)).mtimeMs)[0];
    if (c !== undefined)
        console.log(`${fwd(c)} (${unfinished(c).length} items unfinished)`);
}
// A lone `collecting` line is what a forked session leaves behind. Younger than a day may be live (the hooks use the same day).
function clean() {
    if (!existsSync(root)) {
        console.log('nothing to clean');
        return;
    }
    const lone = (f) => {
        const l = lines(read(f));
        return l.length === 1 && /^collecting(\s|$)/u.test(l[0] ?? '');
    };
    let n = 0;
    for (const e of readdirSync(root)) {
        const p = join(root, e);
        const st = statSync(p);
        let dead = false;
        let at = p;
        if (st.isFile()) {
            dead = e.endsWith('.md') && lone(p);
        }
        else {
            const names = readdirSync(p).filter((x) => !(['img', 'inbox'].includes(x) && readdirSync(join(p, x)).length === 0) && x !== 'project.txt' && x !== 'rules2');
            dead = names.length === 1 && names[0] === 'index.md' && lone(join(p, 'index.md'));
            at = join(p, 'index.md');
        }
        if (dead && Date.now() - statSync(at).mtimeMs > DAY) {
            rmSync(p, { recursive: true, force: true });
            console.log(`removed ${p}`);
            n++;
        }
    }
    if (n === 0)
        console.log('nothing to clean');
}
// The archive name has minute resolution: a second archive in the same minute gets a -2 suffix, a third would collide.
function init(d, codeword) {
    if (existsSync(indexOf(d)) && firstLine(d).startsWith('released')) {
        const t = new Date();
        const s = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}`;
        renameSync(d, existsSync(`${d}-${s}`) ? `${d}-${s}-2` : `${d}-${s}`);
    }
    ensureIndex(d, codeword);
    mkdirSync(join(d, 'inbox'), { recursive: true });
    if (!existsSync(join(d, 'rules2')) && items(d).length === 0)
        writeFileSync(join(d, 'rules2'), '');
    if (!existsSync(join(d, 'project.txt')))
        writeFileSync(join(d, 'project.txt'), `${process.cwd()}\n`);
    console.log(fwd(d));
}
const { pos, opt } = parse(argv);
const verb = pos.shift();
const need = (k) => {
    if (pos.length < k)
        die(`${verb ?? ''} needs ${k} argument(s); see the header of hold.mjs`);
};
const arg = (k) => pos[k] ?? '';
switch (verb) {
    case 'init':
        init(dirFor(opt), pos[0]);
        break;
    case 'dir':
        console.log(fwd(dirFor(opt)));
        break;
    case 'add':
        add(dirFor(opt), opt);
        break;
    case 'status':
        need(2);
        status(dirFor(opt), arg(0), arg(1), pos.slice(2).join(' '));
        break;
    case 'edit':
        need(1);
        edit(dirFor(opt), arg(0), opt);
        break;
    case 'drop':
        need(2);
        status(dirFor(opt), arg(0), 'dropped', pos.slice(1).join(' '));
        break;
    case 'check':
        check(dirFor(opt));
        break;
    case 'means':
        need(2);
        means(dirFor(opt), arg(0), pos.slice(1).join(' '), opt.visual);
        break;
    case 'scope':
        need(3);
        scope(dirFor(opt), arg(0), arg(1), arg(2));
        break;
    case 'table':
        table(dirFor(opt));
        break;
    case 'cover':
        need(1);
        cover(dirFor(opt), arg(0));
        break;
    case 'release':
        release(dirFor(opt), opt);
        break;
    case 'carry':
        need(1);
        carry(dirFor(opt), arg(0), opt.all);
        break;
    case 'last':
        last(opt);
        break;
    case 'clean':
        clean();
        break;
    case undefined:
    default:
        die('verbs: init dir add status edit drop means scope table cover check release carry last clean');
}
