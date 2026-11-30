// planner.mts - the planner's queue work: file, cleared, answer, broadcast, stranded, width, chips. Part of fleet.mjs; see src/scripts/fleet.mts.
import { appendFileSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, posix, resolve } from 'node:path';
import { isatty } from 'node:tty';
import { need, out, err, isDir, isFile, read, names, field, NEEDS, operatorOwed, now, slashes, configDir, cal, calint, loadScript, laneGaps, recordFleetSession, mtimeMs, nativePath, sub, HERE, afterIds, frontmatter, yamlValue, taskKind, installPath } from './lib.mjs';
import { errCode, filled, isObj, nonEmpty, parseJson } from '../../hooks/safe.mjs';
// ---- shared pieces ---------------------------------------------------------------------------------------
// sed's `.` takes a \r, JS's does not, so lib's AFTER misses `after:` on a CRLF line; this one does not.
// `$(...)`: trailing newlines cut, and Git Bash's bash takes the CR before each of them too.
// `head -1 <file>`: the first line with its newline, if it has one.
function headOne(p) { const t = read(p); const i = t.indexOf('\n'); return i < 0 ? t : t.slice(0, i + 1); }
// `cat` of stdin, as bytes. A closed or absent stdin reads as nothing.
function stdin() {
    try {
        return readFileSync(0);
    }
    catch {
        return Buffer.alloc(0);
    }
}
// The frontmatter value of `<key>:` as awk reads it: the first line from line 2 on that starts with the key,
// before a line starting `---`, with the key and the blanks after it cut. undefined when there is none.
function fmValue(text, key) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i] ?? '';
        if (i > 0 && l.startsWith('---'))
            return undefined;
        if (l.startsWith(`${key}:`))
            return l.slice(key.length + 1).replace(/^[ \t]*/u, '');
    }
    return undefined;
}
// `absdir`: the directory in git's own spelling, or the argument as given when it cannot be entered.
function absdir(d) { return isDir(d) ? slashes(resolve(d)) : d; }
// `beside <rel> <pkg> <path in the plugin>`: a file beside fleet.sh, else under the copy the host says it
// installed, else the newest cached copy.
function beside(_c, rel, pkg, inPkg) {
    const here = `${HERE}/${rel}`; // where fleet.mjs is, however fleet.sh was spelled
    if (existsSync(here))
        return here;
    let root = '';
    try {
        root = (installPath(pkg) ?? '').split('\\').join('/');
    }
    catch {
        root = '';
    }
    if (root && existsSync(`${root}/${inPkg}`))
        return `${root}/${inPkg}`;
    // `ls -t ~/.claude/plugins/cache/*/<pkg>/*/<path> | head -1`
    const cache = `${configDir()}/plugins/cache`;
    const hits = [];
    for (const m of names(cache))
        for (const v of names(`${cache}/${m}/${pkg}`)) {
            if (existsSync(`${cache}/${m}/${pkg}/${v}/${inPkg}`))
                hits.push(`${cache}/${m}/${pkg}/${v}/${inPkg}`);
        }
    hits.sort((a, b) => (mtimeMs(b) - mtimeMs(a)) || (a < b ? -1 : 1));
    return hits[0] ?? '';
}
// ---- file ------------------------------------------------------------------------------------------------
// The coordinator files a task: the file on stdin (or a path), checked before it reaches the queue.
// Measured 2026-10-05: a hand-made filing script ran its heredoc after a failed `&&` chain, so two tasks
// were never filed and nothing said so, and a cp1252 character broke another task file. One call per
// task, refused loudly, and `FILED` only when the file is in place.
// A task id names files in the run and the worker's branch fleet/<chip>/<id>: `../x` reached outside the run,
// and `a..b`, `c.` or `x.lock` filed a task whose branch git refuses to make.
function badTaskId(id) {
    return /[^A-Za-z0-9._-]/u.test(id) || id.startsWith('.') || id.endsWith('.') || id.includes('..') || id.endsWith('.lock');
}
// The paths of a task's `owns:` as written: inline (`a, b` or `[a, b]`) or a YAML list under the key. Only an
// unindented `owns:` counts: an indented one sits inside some other key's block (`notes: |`). A quoted path
// may hold blanks (`["q1/a b.ts", q2/x]`); an unquoted one ends at a blank or comma.
export function ownsOf(text) {
    const ps = [];
    const words = (v) => {
        for (const m of v.trim().replace(/^\[(.*)\]$/u, '$1').matchAll(/"([^"]*)"|'([^']*)'|([^\s,"']+)/gu)) {
            if (m[3]?.startsWith('#') === true)
                return; // a trailing comment
            ps.push(m[1] ?? m[2] ?? m[3] ?? '');
        }
    };
    let inList = false;
    for (const l of frontmatter(text) ?? []) {
        const k = /^([A-Za-z_-]+)[ \t]*:[ \t]*(.*?)[ \t\r]*$/u.exec(l);
        const item = /^[ \t]*-[ \t]+(.*?)[ \t\r]*$/u.exec(l);
        if (k) {
            inList = (k[1] ?? '').toLowerCase() === 'owns';
            if (inList)
                words(k[2] ?? '');
        }
        else if (item) {
            if (inList)
                words(item[1] ?? '');
        }
        else if (l.trim())
            inList = false;
    }
    return ps.filter(Boolean);
}
// An owns path as the directory it reaches: backslashes swapped, the project root (the folder holding .fleet)
// cut off an absolute one, a glob cut back to the directory before its first `*?[{`, then normalised
// (`./`, `//`, `x/../`). '' is the whole tree. Lower case on Windows, where the filesystem is.
function ownsDir(p, root) {
    let q = p.split('\\').join('/');
    const win = process.platform === 'win32', lc = (s) => (win ? s.toLowerCase() : s);
    if (root && lc(q).startsWith(`${lc(root)}/`))
        q = q.slice(root.length + 1);
    const g = q.search(/[*?[{]/u);
    if (g >= 0)
        q = q.slice(0, q.slice(0, g).lastIndexOf('/') + 1);
    q = posix.normalize(q || '.').replace(/\/$/u, '');
    return lc(q === '.' ? '' : q);
}
// Two owns directories overlap when they are the same or one holds the other: `src/lib` holds `src/lib/a.ts`, not `src/lib2`.
const holds = (x, y) => !x || !y || x === y || y.startsWith(`${x}/`) || x.startsWith(`${y}/`);
// The open tasks (filed, not done) whose owns: overlaps the new task's with no after: chain either way,
// each with the first path of theirs that does. Every ready file is read once.
function ownsClashes(run, id, text, root) {
    const key = (d) => (process.platform === 'win32' ? d.toLowerCase() : d);
    const info = new Map();
    for (const n of names(`${run}/tasks/ready`)) {
        if (!n.endsWith('.md'))
            continue;
        const o = n.slice(0, -3), t = read(`${run}/tasks/ready/${n}`);
        info.set(key(o), { id: o, open: !existsSync(`${run}/tasks/done/${o}`), owns: ownsOf(t), after: afterIds(t) });
    }
    const reaches = (from, to) => {
        const seen = new Set(), todo = [...from];
        while (todo.length) {
            const d = key(todo.pop() ?? '');
            if (d === key(to))
                return true;
            if (!seen.has(d)) {
                seen.add(d);
                todo.push(...(info.get(d)?.after ?? []));
            }
        }
        return false;
    };
    const mine = ownsOf(text).map((m) => ownsDir(m, root)), myAfter = afterIds(text);
    const hits = [];
    for (const [k, o] of info) {
        if (k === key(id) || !o.open)
            continue;
        const p = o.owns.find((q) => mine.some((m) => holds(m, ownsDir(q, root))));
        if (p !== undefined && !reaches(myAfter, o.id) && !reaches(o.after, id))
            hits.push([o.id, p]);
    }
    return hits;
}
function file(c, args) {
    const run = c.run;
    const id = need(c, args[0], 3, 'task id required');
    const src = nativePath(filled(args[1]) ?? '-');
    if (badTaskId(id)) {
        err(`REFUSED: task id '${id}' may hold only letters, digits, dot, dash and underscore, and must make a git branch name (no '..', no '.' at either end, no '.lock' at the end)\n`);
        return 2;
    }
    // `.dead-` and `.released-` name a closed claim: a task called that would be claimed and then hidden from
    // sweep, recover, drained and landed, and the run would land over it.
    if (/\.(dead|released)-/u.test(id)) {
        err(`REFUSED: task id '${id}' holds '.dead-' or '.released-', which name closed claims; choose another id\n`);
        return 2;
    }
    for (const p of [`${run}/tasks/ready/${id}.md`, `${run}/tasks/claimed/${id}`, `${run}/tasks/done/${id}`, `${run}/tasks/released/${id}.md`, `${run}/tasks/handed-back/${id}.md`]) {
        if (existsSync(p)) {
            err(`REFUSED: ${id} already exists (${p}); a re-filed task takes a new id\n`);
            return 2;
        }
    }
    mkdirSync(`${run}/tasks/ready`, { recursive: true });
    if (src === '-' && (process.env['FLEET_STDIN_TTY'] === '1' || isatty(0))) {
        err(`REFUSED: ${id} NOT filed: nothing on stdin; pipe the task file in, or name its path\n`);
        return 2;
    }
    const tmp = `${run}/tasks/.filing-${id}-${process.pid}`;
    if (src === '-') {
        writeFileSync(tmp, stdin());
    }
    else {
        try {
            copyFileSync(src, tmp);
        }
        catch (e) {
            const code = errCode(e);
            err(code === 'EISDIR' || isDir(src) ? `cp: -r not specified; omitting directory '${src}'\n` : `cp: cannot stat '${src}': No such file or directory\n`);
            rmSync(tmp, { force: true });
            return 2;
        }
    }
    let why = '';
    let lane = '';
    // UTF-8 or refused; a UTF-8 byte order mark (what Windows PowerShell writes by default) is dropped, since
    // everything that reads a task matches `---` and `needs:` at the start of a line.
    let b = readFileSync(tmp);
    let text = '';
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(b);
    }
    catch {
        why = 'it is not valid UTF-8 (a cp1252 or UTF-16 write?): write the file as UTF-8 and file it again';
    }
    if (!why) {
        if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
            b = b.subarray(3);
            writeFileSync(tmp, b);
            text = b.toString('utf8');
        }
        const lines = text.split('\n');
        if ((lines[0] ?? '').split('\r').join('') !== '---') {
            why = 'it does not start with a --- frontmatter line';
        }
        else if (lines.slice(1).some((l) => l.startsWith('---'))) {
            // One spelling for the keys the queue acts on. `next` reads `After:` or `kind : fix` too now, but a key
            // written another way is a typo the planner should see at filing, not a rule that silently holds or not.
            // First, so a `Needs:` line is named as miscased rather than as missing.
            let last = '';
            for (const l of frontmatter(text) ?? []) {
                if (why)
                    break;
                const k = /^([ \t]*)([A-Za-z_-]+)([ \t]*):/u.exec(l);
                if (!k) {
                    if (/^[ \t]*-[ \t]/u.test(l) && ['after', 'operator', 'needs', 'kind'].includes(last)) {
                        why = `its ${last}: value is a list ('${l.trim()}'): write it on the ${last}: line itself, ids separated by commas`;
                    }
                    continue;
                }
                const key = (k[2] ?? '').toLowerCase();
                last = key;
                if (['after', 'operator', 'needs', 'kind', 'budget', 'task-id'].includes(key) && (nonEmpty(k[1]) || nonEmpty(k[3]) || k[2] !== key)) {
                    why = `its '${l.trim()}' line: write the key as '${key}:' at the start of the line, in lower case`;
                }
            }
            // The lane as `next` reads it: the first word of the needs: line.
            const nv = fmValue(text, 'needs');
            lane = /^[a-z]+/u.exec(nv ?? '')?.[0] ?? '';
            if (!why && !['pane', 'repo', 'verify'].includes(lane)) {
                why = `its needs: line reads '${(nv ?? '').replace(/[ \t\r]+$/u, '')}', and a lane is pane, repo or verify, in lower case`;
            }
            // The clock arms from it: 0 elapses at once, and a number past the shell's integers never fires.
            const bvRaw = fmValue(text, 'budget'), bv = bvRaw === undefined ? undefined : yamlValue(bvRaw);
            if (!why && bv !== undefined && !/^0*[1-9][0-9]{0,5}$/u.test(bv.replace(/[ \t\r]+$/u, ''))) {
                why = `its budget: line reads '${bv.replace(/[ \t\r]+$/u, '')}': minutes, a whole number from 1 to 999999`;
            }
            const tid = (fmValue(text, 'task-id') ?? '').replace(/[ \t\r]+$/u, '').replace(/^(["'])(.*)\1$/u, '$2');
            if (!why && tid && tid !== id)
                why = `its task-id: line says '${tid}', not '${id}'`;
            // An after: id no task can have (`[a`, `"b"`, `#`, `.`, which `next` finds done at once) or the task's
            // own holds it for ever. Ids compare as the filesystem does: one id in any case on Windows.
            const key = (d) => (process.platform === 'win32' ? d.toLowerCase() : d);
            const bad = afterIds(text).find((d) => /[^A-Za-z0-9._-]/u.test(d) || d.startsWith('.') || key(d) === key(id));
            if (!why && bad !== undefined) {
                why = key(bad) === key(id) ? `its after: names the task itself, so it would wait for ever`
                    : `its after: names '${bad}', which no task id can be: write ids only, separated by commas or blanks`;
            }
            // A chain through filed tasks that comes back here is a cycle: every task on it waits for ever.
            const seen = new Set(), todo = afterIds(text);
            while (!why && todo.length) {
                const d = todo.pop() ?? '';
                if (key(d) === key(id))
                    why = 'its after: chain leads back to the task itself, a cycle: every task on it would wait for ever';
                else if (!seen.has(key(d))) {
                    seen.add(key(d));
                    todo.push(...afterIds(read(`${run}/tasks/ready/${d}.md`)));
                }
            }
            // On Windows `T-A` finds t-a's files, so `next` releases on it, but handback and sweep rename only the
            // exact id and left it waiting for ever. One spelling, the filed one.
            if (!why && process.platform === 'win32') {
                const known = [...names(`${run}/tasks/ready`).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3)), ...names(`${run}/tasks/done`)];
                for (const d of afterIds(text)) {
                    const same = known.find((k) => k.toLowerCase() === d.toLowerCase());
                    if (nonEmpty(same) && same !== d) {
                        why = `its after: names '${d}', and the task is filed as '${same}': write it that way`;
                        break;
                    }
                }
            }
        }
        else {
            why = 'its frontmatter has no closing --- line';
        }
    }
    if (why) {
        rmSync(tmp, { force: true });
        err(`REFUSED: ${id} NOT filed: ${why}\n`);
        return 2;
    }
    const dest = `${run}/tasks/ready/${id}.md`;
    // Exclusive, not a rename: two `file` calls for one id at once both passed the check above, and the
    // second rename replaced the first task without a word.
    try {
        linkSync(tmp, dest);
    }
    catch (e) {
        const code = errCode(e);
        try {
            if (code === 'EEXIST') {
                throw e;
            }
            else {
                copyFileSync(tmp, dest, constants.COPYFILE_EXCL);
            }
        }
        catch {
            rmSync(tmp, { force: true });
            err(`REFUSED: ${id} already exists (${dest}); a re-filed task takes a new id\n`);
            return 2;
        }
    }
    rmSync(tmp, { force: true });
    const filed = read(dest);
    const after = afterIds(filed);
    const miss = after.filter((d) => !existsSync(`${run}/tasks/ready/${d}.md`));
    out(`FILED ${id} lane ${lane}${after.length ? ` after ${after.join(' ')}` : ''}\n`);
    // Not refused: a queue filed whole can name a task filed a moment later. Said, because a typo here holds
    // this task for ever.
    if (miss.length)
        out(`  NOTE: after: names a task not filed yet:${miss.map((d) => ` ${d}`).join('')} - file it, or this task waits for ever\n`);
    // Not refused either: tasks are filed one by one, and the after: may come with the next one. In one checkout
    // two tasks on the same files at once overwrite each other.
    // The project root is the folder holding .fleet: owns: paths are relative to it, and an absolute one under it is cut back.
    const root = /^(.*?)\/\.fleet(\/|$)/iu.exec(c.absrun)?.[1] ?? '';
    const clash = ownsClashes(run, id, filed, root);
    for (const [o, p] of clash.slice(0, 5))
        out(`  NOTE: owns: overlaps ${o} (${p}) with no after: between them - add after: ${o}, or the two run at once on the same files\n`);
    if (clash.length > 5)
        out(`  NOTE: owns: and ${clash.length - 5} more tasks overlap with no after: between them - order them with after: too\n`);
    const kind = taskKind(filed);
    if (['fix', 'root', 'implement', 'design'].includes(kind) && !ownsOf(filed).length)
        out(`  NOTE: ${/^[aeiou]/u.test(kind) ? 'an' : 'a'} ${kind} task has no owns: - its edit is missing from the end commit and from review; add owns: with the files or directories it may touch\n`);
    if (operatorOwed(filed))
        out(`  waits on the operator: ask them now; next holds it until: fleet.sh cleared ${c.absrun} ${id}\n`);
    return 0;
}
// ---- cleared ---------------------------------------------------------------------------------------------
// The operator did what a task's `operator:` line asked: the line goes, and `next` hands the task out.
function cleared(c, args) {
    const id = need(c, args[0], 3, 'task id required');
    if (badTaskId(id)) {
        err(`REFUSED: '${id}' is not a task id; nothing was cleared\n`);
        return 2;
    }
    const f = `${c.run}/tasks/ready/${id}.md`;
    if (!isFile(f)) {
        err(`no such task: ${id}\n`);
        return 2;
    }
    // Bytes in, bytes out, as awk passes them; every record ends in a newline on the way out. Git Bash's awk
    // reads a CR before a newline, or before the end of the file, as part of the line ending and drops it.
    const text = readFileSync(f, 'latin1').replace(/\r(?=\n|$)/gu, '');
    const lines = text.split('\n');
    if (text.endsWith('\n') || !text)
        lines.pop();
    let fm = false;
    const kept = [];
    lines.forEach((l, i) => {
        // A UTF-8 byte order mark reads as three latin1 characters here.
        if (i === 0 && /^(\xEF\xBB\xBF)?---/u.test(l)) {
            fm = true;
            kept.push(l);
            return;
        }
        if (fm && l.startsWith('---'))
            fm = false;
        // Every line `next` holds the task on (operatorOwed: top level, any case), or the task waits for ever.
        if (fm && /^operator[ \t]*:/iu.test(l))
            return;
        kept.push(l);
    });
    const t = `${f}.tmp-${process.pid}`;
    writeFileSync(t, kept.map((l) => `${l}\n`).join(''), 'latin1');
    renameSync(t, f);
    // A worker waiting on exit 7 wakes when the ready, done or cleared listing changes (fleet-run's wake
    // loop); rewriting the task in place changes none of them.
    mkdirSync(`${c.run}/tasks/cleared`, { recursive: true });
    writeFileSync(`${c.run}/tasks/cleared/${id}`, `${now()}\n`);
    out(`CLEARED ${id}: the operator's part is done; next hands it out\n`);
    return 0;
}
// ---- answer and broadcast --------------------------------------------------------------------------------
// One answer, addressed to every question it settles. The planner kept combining answers into one file with
// a name of its own - `05-1-2-3.md` - and then nothing found it: the worker looks for `answers/05-1.md`.
// Measured 2026-08-31: four questions answered, all four still listed as unanswered an hour later.
function answer(c, ids) {
    if (!ids.length) {
        err('usage: fleet.sh answer <run-dir> <question-id> [question-id...]\n');
        return 2;
    }
    const body = stdin();
    if (!body.length) {
        err('refusing to write an empty answer\n');
        return 2;
    }
    // Every id names a question that exists, or nothing is written: an answer filed ahead of its question
    // (a typo, or one meant for a replacement) was read by the next `ask` that took that number.
    ids = ids.map((i) => (i.endsWith('.md') ? i.slice(0, -3) : i));
    // `../ask/05-1` exists as a question too, and the answer was written over it.
    const bad = ids.filter((i) => !/^[0-9A-Za-z._-]+-[0-9]+$/u.test(i));
    if (bad.length) {
        err(`REFUSED: ${bad.join(', ')} is not a question id (<chip>-<n>, the name in ask/ without .md); nothing was answered\n`);
        return 2;
    }
    const missing = ids.filter((i) => !existsSync(`${c.run}/ask/${i}.md`));
    if (missing.length) {
        err(`REFUSED: no question ${missing.map((m) => `${m}.md`).join(', ')} in ask/; nothing was answered\n`);
        return 2;
    }
    mkdirSync(`${c.run}/answers`, { recursive: true });
    for (const id of ids) {
        const dest = `${c.run}/answers/${id}.md`;
        try {
            writeFileSync(dest, body);
        }
        catch {
            err(`cp: cannot create regular file '${dest}': No such file or directory\n`);
            return 1;
        }
        out(`ANSWERED ${id}\n`);
    }
    return 0;
}
// A reversible question with a recommendation does not block the coordinator [M59]: the question is on stdin, the
// recommended answer the rest of the arguments. It defaults at its deadline (watch.mts, operatorAsks).
function askOperator(c, a) {
    const [id = '', ...rec] = a;
    const recommended = rec.join(' ').trim();
    if (!/^[0-9A-Za-z._-]+$/u.test(id) || !recommended) {
        err('usage: fleet.sh ask-operator <run-dir> <id> <recommended answer...>   (the question on stdin)\n');
        return 2;
    }
    const question = stdin().toString('utf8').trim();
    if (!question) {
        err('REFUSED: no question on stdin\n');
        return 2;
    }
    const f = `${c.run}/ask/operator/${id}.md`;
    if (existsSync(f)) {
        err(`REFUSED: ${id} is filed already; pick a new id\n`);
        return 2;
    }
    const min = calint(c, 'ask_default_min', 10);
    const dl = Math.floor(Date.now() / 1000) + min * 60;
    mkdirSync(`${c.run}/ask/operator`, { recursive: true });
    writeFileSync(f, `recommended: ${recommended.replace(/\r?\n/gu, ' ')}\ndeadline: ${dl}\nasked: ${now()}\n\n${question}\n`);
    out(`ASKED ${id}: defaults to "${recommended.replace(/\r?\n/gu, ' ')}" in ${min} min unless fleet.sh answer-operator records an answer; notify the operator now and keep working\n`);
    return 0;
}
// The operator's answer to one of those, before or after the deadline.
function answerOperator(c, a) {
    const [id = '', ...txt] = a;
    const body = (txt.join(' ') || stdin().toString('utf8')).trim();
    if (!/^[0-9A-Za-z._-]+$/u.test(id) || !body) {
        err('usage: fleet.sh answer-operator <run-dir> <id> <text...>\n');
        return 2;
    }
    if (!existsSync(`${c.run}/ask/operator/${id}.md`)) {
        err(`REFUSED: no question ${id}.md in ask/operator/; nothing was answered\n`);
        return 2;
    }
    mkdirSync(`${c.run}/answers/operator`, { recursive: true });
    writeFileSync(`${c.run}/answers/operator/${id}.md`, `${body}\n`);
    const df = `${c.run}/ask/operator/${id}.defaulted`;
    if (!existsSync(df)) {
        out(`ANSWERED ${id}\n`);
        return 0;
    }
    // Every task filed on the default carries `depends-on-ask: <id>` (fleet-wait): they are the ones to refile or keep.
    const built = names(`${c.run}/tasks/ready`).filter((n) => n.endsWith('.md') &&
        (/^depends-on-ask:[ \t]*(.*)$/mu.exec(read(`${c.run}/tasks/ready/${n}`))?.[1] ?? '').split(/[ ,\t\r]+/u).includes(id)).map((n) => n.slice(0, -3));
    const rec = (read(df).split('\n')[1] ?? '').replace(/\r$/u, '');
    out(`ANSWERED ${id} after its default was assumed: undo what you did on the recommendation if it differs\n`);
    out(built.length ? `${built.join(' ')}: these were built on the default "${rec}"; refile or keep\n` : `no task carries depends-on-ask: ${id}\n`);
    return 0;
}
// A mockup subject's requirements file: every operator message on it, verbatim, numbered R1..Rn (docs/DESIGN.md, "Mockup
// rounds"). The text is on stdin. `supersedes Rn` keeps Rn in the file and marks it dropped; a message that contradicts
// an earlier one with no `supersedes` is the operator's to settle, not the file's [M59].
function reqAdd(c, a) {
    const [subject = '', ...rest] = a;
    const tag = rest[0] === 'must' || rest[0] === 'nice' ? rest.shift() : 'must';
    const sup = rest[0] === 'supersedes' ? (rest[1] ?? '') : '';
    if (!/^[0-9A-Za-z._-]+$/u.test(subject) || (rest.length && !/^R[0-9]+$/u.test(sup)) || rest.length !== (sup ? 2 : 0)) {
        err('usage: fleet.sh req-add <run-dir> <subject> [must|nice] [supersedes Rn]   (the operator words on stdin, verbatim)\n');
        return 2;
    }
    const text = stdin().toString('utf8').replace(/\r\n/gu, '\n').replace(/\s+$/u, '');
    if (!text.trim()) {
        err('REFUSED: no text on stdin\n');
        return 2;
    }
    const f = `${c.run}/reports/${subject}.req.md`;
    let cur = read(f);
    const hdr = (r) => new RegExp(`^${r} \\d{4}-\\d\\d-\\d\\dT.*$`, 'mu'); // a header, not operator text that starts "R3 "
    if (sup) {
        const h = hdr(sup).exec(cur);
        if (!h) {
            err(`REFUSED: ${f} has no ${sup} to supersede\n`);
            return 2;
        }
        if (/ DROPPED by R[0-9]+$/u.test(h[0])) {
            err(`REFUSED: ${sup} is dropped already\n`);
            return 2;
        }
    }
    const n = (cur.match(/^R[0-9]+ \d{4}-\d\d-\d\dT/gmu) ?? []).length + 1;
    if (sup)
        cur = cur.replace(hdr(sup), (h) => `${h} DROPPED by R${n}`);
    mkdirSync(`${c.run}/reports`, { recursive: true });
    writeFileSync(f, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${cur ? '\n' : ''}R${n} ${now()} ${tag}${sup ? ` supersedes ${sup}` : ''}\n${text}\n`);
    out(`R${n} appended to ${f}\n`);
    return 0;
}
// Something every worker must read, rather than an answer to one of them, read at each task boundary.
// Every worker reads the whole file, including one that starts a day later, so each entry carries its time,
// and an order meant for named chips does not belong here: 2026-10-06, worker 20 retired at 420K on a
// "workers 01-05 retire" entry written eighteen hours before it started.
function broadcast(c) {
    mkdirSync(`${c.run}/answers`, { recursive: true });
    const b = sub(stdin().toString('latin1'));
    if (/[Rr][Ee][Tt][Ii][Rr][Ee]/u.test(b)) {
        err('NOTE: a retire order in the broadcast is read by every worker, later ones too; retire chips with fleet.sh relaunch instead\n');
    }
    appendFileSync(`${c.run}/answers/00-broadcast.md`, `\n## ${now()}\n${b}\n`, 'latin1');
    out(`BROADCAST appended to ${c.run}/answers/00-broadcast.md\n`);
    return 0;
}
// ---- stranded --------------------------------------------------------------------------------------------
// Done tasks whose branch holds commits the integration branch does not. "partly merged" is the stranded
// kind: a commit made after the merge, which nothing would ever pick up (2026-10-05: three, found by hand).
// "not merged" is either a merge still to come or a task the review turned down; the coordinator knows
// which. Run it after each merge and before landing.
function git(args, showErr = false) {
    const r = spawnSync('git', args, { encoding: 'utf8', stdio: ['inherit', 'pipe', showErr ? 'inherit' : 'ignore'] });
    return { ok: r.status === 0, out: r.stdout || '' };
}
function stranded(c, args) {
    const run = c.run;
    // The integration branch: the integration checkout's current branch, or the argument.
    let ib = args[0] ?? '';
    const ip = sub(`${field(read(`${run}/worktrees/integration`), /^path ([\s\S]*)$/u)}\n`);
    if (!ib && ip) {
        const r = git(['-C', nativePath(ip), 'rev-parse', '--abbrev-ref', 'HEAD']);
        ib = r.ok ? r.out.replace(/\n+$/u, '') : '';
    }
    if (!ib) {
        err('no integration branch: register the integration checkout (fleet.sh worktree <run> integration --create <branch>) or name it: fleet.sh stranded <run> <branch>\n');
        return 2;
    }
    const g = ip ? nativePath(ip) : '.';
    if (!git(['-C', g, 'rev-parse', '--verify', '-q', ib], true).ok) {
        err(`integration branch '${ib}' does not resolve in ${ip || '.'}\n`);
        return 2;
    }
    // Two git calls up front instead of several per task: a 200-task run took about a minute the other way.
    const heads = ` ${git(['-C', g, 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads']).out.split('\n').join(' ')}`;
    const unm = ` ${git(['-C', g, 'for-each-ref', '--no-merged', ib, '--format=%(refname:lstrip=2)', 'refs/heads']).out.split('\n').join(' ')}`;
    const headList = heads.split(/[ \t\n]+/u).filter(Boolean);
    let gone = 0, n = 0;
    let subj;
    for (const id of names(`${run}/tasks/done`)) {
        const m = `${run}/tasks/done/${id}`;
        if (!isFile(m))
            continue;
        let bs = '', tip = '';
        // Every line, the last one too when it has no newline (the sh's `while read` dropped it, and with it a
        // marker's only `branch` line); blanks trimmed at both ends, one \r cut.
        const lines = read(m).split('\n');
        if (lines[lines.length - 1] === '')
            lines.pop();
        for (const line of lines) {
            const t = line.replace(/^ +| +$/gu, '');
            const sp = t.indexOf(' ');
            const k = sp < 0 ? t : t.slice(0, sp);
            let v = sp < 0 ? '' : t.slice(sp).replace(/^ +/u, '');
            if (v.endsWith('\r'))
                v = v.slice(0, -1);
            if (k === 'branch') {
                if (!bs)
                    bs = v;
            }
            else if (k === 'tip')
                tip = v;
        }
        // A marker with no branch line (a worker older than the branch line, or a task with no code) is looked
        // up by its id among the branches: `rm/<id>`, `fleet/<chip>/<id>`. Known limit: an id reused by an older
        // run's branch matches too; branch names carry no run id to tell them apart.
        if (!bs) {
            for (const h of headList)
                if (h.endsWith(`/${id}`))
                    bs += ` ${h}`;
            if (!bs)
                continue;
        }
        for (const b of bs.split(/[ \t\n]+/u).filter(Boolean)) {
            // A branch that no longer exists was deleted, almost always after its merge: counted, not listed.
            if (!heads.includes(` ${b} `)) {
                gone++;
                continue;
            }
            if (!unm.includes(` ${b} `))
                continue;
            const r = git(['-C', g, 'rev-list', '--count', `${ib}..${b}`]);
            const miss = r.ok ? r.out.replace(/\n+$/u, '') : '0';
            if (!(Number(miss || '0') > 0))
                continue;
            n++;
            // Merged once? Certain when `finish` recorded the tip and integration holds it. Without a tip (an
            // older marker), a merge commit on integration naming the branch says so; a squash or fast-forward
            // merge names nothing and reads as "not merged". The count is right either way.
            let merged = false;
            if (tip) {
                merged = git(['-C', g, 'merge-base', '--is-ancestor', tip, ib]).ok;
            }
            else {
                if (subj === undefined) {
                    const s = git(['-C', g, 'log', '--first-parent', '--merges', '--format=%s', ib]);
                    subj = s.ok ? s.out : '';
                }
                const log = subj;
                merged = [`'${b}'`, `Merge ${b}:`, `Merge ${b} `].some((p) => log.includes(p));
            }
            out(merged
                ? `  STRANDED ${id}: branch ${b} was merged, then got ${miss} more commit(s) that ${ib} lacks\n`
                : `  not merged ${id}: branch ${b}, ${miss} commit(s) not in ${ib}\n`);
        }
    }
    if (gone > 0)
        out(`  (${gone} done task branch(es) no longer exist: deleted, most likely after their merge)\n`);
    if (n === 0)
        out(`every done task's branch that still exists is in ${ib}\n`);
    return 0;
}
// ---- width -----------------------------------------------------------------------------------------------
// The repo lane's width, computed rather than retyped: how many repo tasks are ready, and what the machine
// has free. A formula in prose drifts every time somebody restates it; this one has a single spelling.
function width(c) {
    let ready = 0;
    for (const n of names(`${c.run}/tasks/ready`)) {
        if (!n.endsWith('.md'))
            continue;
        if (existsSync(`${c.run}/tasks/done/${n.slice(0, -3)}`))
            continue;
        if ((field(read(`${c.run}/tasks/ready/${n}`), NEEDS) || 'repo') === 'repo')
            ready++;
    }
    const per = calint(c, 'repo_tasks_per_worker', 3);
    const want = Math.max(1, Math.floor((ready + per - 1) / per));
    // The machine's cap: free memory less what the operator keeps (0 is a real answer; the sh's `|| 2` made
    // it 2), at most the ceiling. A census that answers no number gives the default of 6, and says so.
    let cap = 6;
    const reserve = Number(cal(c, 'operator_reserve_gb', '2'));
    const ceil = calint(c, 'repo_worker_ceiling', 12);
    let why = `free memory less the ${reserve} GB the operator keeps, ceiling ${ceil}`;
    const loader = loadScript();
    if (loader) {
        const j = spawnSync(process.execPath, [loader, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).stdout || '';
        let free = NaN;
        try {
            const census = parseJson(j);
            free = Number(isObj(census) ? census['freeGB'] : undefined);
        }
        catch { /* no reading */ }
        if (Number.isFinite(free))
            cap = Math.max(1, Math.min(Math.floor(free - reserve), ceil));
        else
            why = 'the memory census gave no free-memory figure, so the default';
    }
    else {
        why = 'no memory census beside this script, so the default';
    }
    const n = Math.min(want, cap);
    out(`REPO_WORKERS ${n}\n`);
    out(`  ready repo tasks ${ready}, one worker per ${per} -> ${want}\n`);
    out(`  machine cap ${cap} (${why})\n`);
    // One chat (slots/) has one browser pane, the coordinator's, so its pane lane is one subagent wide.
    out(isDir(`${c.run}/slots`) ? '  the pane lane is 1 in one chat: browser subagents share its one pane, one at a time [M42]; the verify lane is 1\n'
        : `  pane lane: 1 in one chat (browser subagents share its one pane [M42]); with separate chats it starts at ${cal(c, 'pane_workers_default', '2')} and is bound by memory, not by the display [M33]; the verify lane is 1\n`);
    out('  every constant above comes from calibration.json\n');
    return 0;
}
// ---- chips -----------------------------------------------------------------------------------------------
// The worker chips, printed rather than described. Measured 2026-10-05: a coordinator that reached its run
// through a handoff never loaded fleet-plan, so the chip rules were not in its context - five paste lines
// instead of chips, then four chips titled "Fleet worker 02: ..." that no `fleet <run-id> NN` lookup finds.
// Every path that offers workers goes through here, so the title, the absolute run path and the command
// path have one spelling.
function chips(c, args) {
    const run = c.run;
    const range = args[0] ?? '';
    let agents = false, lane = '', weffort = '', wmodel = '';
    const rest = args.slice(1);
    while (rest.length) {
        const a = rest.shift() ?? '';
        if (a === '--agents')
            agents = true;
        else if (a === '--model' || a === '--effort') {
            const v = rest[0] ?? '';
            if (!v) {
                err(`${a} needs a value\n`);
                return 2;
            }
            if (a === '--model')
                wmodel = v;
            else
                weffort = v;
            rest.shift();
        }
        else
            lane = a;
    }
    if (!range) {
        err('worker range required, e.g. 02 or 02-05\n');
        return 2;
    }
    // The id the app's model menu uses, as `get_session` prints it. A tier alias never equals what a worker
    // reports, so every `whoami` would stop on it.
    if (wmodel && wmodel !== 'none' && !wmodel.startsWith('claude-')) {
        err(`--model '${wmodel}' is not a model id: pass it as get_session prints it (claude-opus-5-5), or none to drop the wish\n`);
        return 2;
    }
    // Only medium or high: the operator's rule of 2026-11-12 (docs/MODELS.md, Reasoning effort).
    if (weffort === 'any')
        weffort = '';
    else if (!['', 'medium', 'high'].includes(weffort)) {
        err(`effort '${weffort}' is not allowed for workers: use medium or high (docs/MODELS.md, Reasoning effort)\n`);
        return 2;
    }
    if (weffort && !wmodel) {
        err('--effort needs --model beside it\n');
        return 2;
    }
    // A slot's subagent gets its model on its own Agent call: no session reads want/ for it.
    if (agents && wmodel) {
        err('--model is for chips: a subagent slot takes its model on the Agent call (docs/ONECHAT.md)\n');
        return 2;
    }
    const dash = range.lastIndexOf('-');
    const first = dash < 0 ? range : range.slice(0, dash); // ${range%-*}
    const last = range.includes('-') ? range.slice(range.indexOf('-') + 1) : range; // ${range#*-}
    // Numbers only, and a range that runs forwards: a reversed range printed no chip at all, only the trailer,
    // and the coordinator offered nothing believing it had.
    if (/[^0-9]/u.test(first + last)) {
        err(`range '${range}' is not numeric: use 02 or 02-05\n`);
        return 2;
    }
    if (!first || !last) {
        err(`range '${range}' is empty at one end: use 02 or 02-05\n`);
        return 2;
    }
    let i = Number(first.replace(/^0*/u, '') || '0');
    const end = Number(last.replace(/^0*/u, '') || '0');
    // Worker numbers start at 1: every number elsewhere is a worker that exists.
    if (i < 1) {
        err(`range '${range}' starts below 1: worker numbers start at 01\n`);
        return 2;
    }
    if (i > end) {
        err(`range '${range}' runs backwards: no worker would be offered\n`);
        return 2;
    }
    // A lane is where a task can be done, never which model does it: a model name as a lane (`opus`, measured
    // 2026-10-05) made a queue of its own that four idle workers on the very same model could not touch.
    if (!['', 'pane', 'repo', 'verify'].includes(lane)) {
        err(`lane '${lane}' is not a lane: use pane, repo or verify. A lane says where a task can be done; the\n`);
        err('model goes in --model <id> [--effort <level>], and the coordinator switches each worker to it.\n');
        return 2;
    }
    const runid = basename(c.absrun);
    const runmd = `${absdir(dirname(beside(c, '../commands/fleet-run.md', 'makarasty', 'commands/fleet-run.md')))}/fleet-run.md`;
    const nnOf = (k) => String(k).padStart(2, '0');
    // Every number is checked before any chip is printed or recorded, so a refusal leaves nothing half
    // offered. A number already offered with another lane was a worker the operator may have opened.
    for (let j = i; j <= end; j++) {
        const nn = nnOf(j);
        let want;
        if (agents && existsSync(`${run}/brief-${nn}.md`)) {
            err(`worker ${nn} has a brief: a brief is a chat worker's, so offer it as a chip, not a slot\n`);
            return 2;
        }
        else if (existsSync(`${run}/brief-${nn}.md`)) {
            want = 'brief';
            // A brief is one turn, and a switch lands on the next one.
            if (wmodel) {
                err(`worker ${nn} has a brief: a brief is one turn, which no switch reaches. Have the operator pick its model in the app's menu before the click (docs/MODELS.md, Switching a worker)\n`);
                return 2;
            }
        }
        else {
            if (!lane) {
                err(`no brief-${nn}.md in ${c.absrun}, so this is a queue worker and needs a lane: pane, repo or verify\n`);
                return 2;
            }
            want = lane;
        }
        const had = `${run}/offered/${nn}`;
        const lane0 = sub(headOne(had));
        if (existsSync(had) && lane0 !== want) {
            err(`worker ${nn} was already offered for lane ${lane0}, and this asks for ${want}. Use a number\n`);
            err('no chip has used: lanes take disjoint ranges (pane 01-02, repo 03-08), never the same number twice.\n');
            return 2;
        }
    }
    mkdirSync(`${run}/offered`, { recursive: true });
    if (wmodel)
        mkdirSync(`${run}/want`, { recursive: true });
    // The session that asks for chips is the coordinator. `status` and the watch read its transcript for its
    // context size, which is the one number that says when the run needs a fresh coordinator.
    const sid = process.env['CLAUDE_CODE_SESSION_ID'] ?? '';
    if (sid) {
        writeFileSync(`${run}/coordinator`, `${sid}\n`);
        recordFleetSession(c.absrun, sid);
    }
    // One chat: the coordinator claims and finishes for slot NN itself and hands each task to a subagent.
    if (agents) {
        // slots/NN: the coordinator acts for this number (paused acks it); a chat chip is never in it.
        mkdirSync(`${run}/slots`, { recursive: true });
        for (; i <= end; i++) {
            const nn = nnOf(i);
            writeFileSync(`${run}/offered/${nn}`, `${lane}\n`);
            writeFileSync(`${run}/slots/${nn}`, '');
            out(`SLOT ${nn} lane ${lane}\n`);
        }
        out('spawn one background subagent per claimed task; see docs/ONECHAT.md\n');
    }
    for (; i <= end; i++) {
        const nn = nnOf(i);
        let prompt, seepane = '', what;
        rmSync(`${run}/slots/${nn}`, { force: true }); // a chat worker now, which the coordinator never acks for
        // What this worker should run on; `whoami` checks it. A re-offer without --model keeps the wish a
        // respawn would otherwise lose; `none` drops it.
        if (wmodel === 'none')
            rmSync(`${run}/want/${nn}`, { force: true });
        else if (wmodel)
            writeFileSync(`${run}/want/${nn}`, `${wmodel} ${weffort || 'any'}\n`);
        if (existsSync(`${run}/brief-${nn}.md`)) {
            prompt = `Run the brief at ${c.absrun}/brief-${nn}.md by following the makarasty fleet-run command. Invoke it as /makarasty:fleet-run ${c.absrun}/brief-${nn}.md, and if that name does not resolve in this session, read the command file directly, at ${runmd}`;
            what = `brief ${nn}`;
            // A brief worker is not a queue worker: recording a lane made `lane_gaps` count it as covering it.
            writeFileSync(`${run}/offered/${nn}`, 'brief\n');
        }
        else {
            prompt = `You are worker ${nn} of run ${runid}, lane ${lane}. Work the queue by following the makarasty fleet-run command. Invoke it as /makarasty:fleet-run ${c.absrun}/, and if that name does not resolve in this session, read the command file directly, at ${runmd}`;
            what = `lane ${lane}`;
            writeFileSync(`${run}/offered/${nn}`, `${lane}\n`);
            if (lane === 'pane')
                seepane = ' Keep its browser pane on screen if it asks for one.';
        }
        out(`CHIP ${nn}\ntitle: fleet ${runid} ${nn}\nbackground: Worker ${nn} of fleet run ${runid}, ${what}. Run dir: ${c.absrun}. It works by itself from the queue there and reports to the coordinator chat.${seepane}\nprompt: ${prompt}\n\n`);
    }
    if (!agents) {
        out('Start every CHIP above now, each as its own mcp__ccd_session__start_session with exactly that title, background and prompt, context "fresh", use_worktree false. initiation "user_asked" only when the operator\'s own message began this turn; otherwise (a watch line, an AskUserQuestion answer in a watch-started turn) "own_initiative", which shows a card (the app refuses a start on a turn a watch event or another session started), then PushNotification the operator to start it.\n');
        out('The title is the worker\'s address: fleet-wait and fleet-resume find it by that title. mcp__ccd_session_mgmt__list_sessions {linked:true} gives each started session\'s name and startedBy; send_message takes the name.\n');
        out('A card is an offer the operator can decline with one click, so start every one of them. If a project or memory rule seems to forbid chips for fleet workers, quote that rule to the operator in this same turn, with the chips already started; never replace chips with paste lines.\n');
    }
    // Every lane the queue already holds work for needs a worker from the first minute: tasks filed at 18:34
    // waited 19 minutes on 2026-10-05 for chips that were promised "for wave 3". A `needs:` that is not a
    // lane is fixed in the task file; no chip can cover it.
    const gap = laneGaps(c);
    const lanes = gap.filter((l) => !l.includes('is not a lane'));
    const bad = gap.filter((l) => l.includes('is not a lane'));
    if (lanes.length)
        out(`STILL WITHOUT A WORKER:\n${lanes.join('\n')}\n${agents ? 'Register slots (chips <run> <NN> <lane> --agents)' : 'Offer chips'} for those lanes in this same turn.\n`);
    if (bad.length)
        out(`FIX THE TASK, not the chips:\n${bad.join('\n')}\n`);
    return 0;
}
export const commands = {
    file,
    cleared,
    answer: (c, a) => answer(c, a),
    'ask-operator': (c, a) => askOperator(c, a),
    'answer-operator': (c, a) => answerOperator(c, a),
    'req-add': (c, a) => reqAdd(c, a),
    broadcast: (c) => broadcast(c),
    stranded,
    width: (c) => width(c),
    chips,
};
