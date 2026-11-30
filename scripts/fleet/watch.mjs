// watch.mts - the coordinator's views: status, ctx, contexts. Part of fleet.mjs; see src/scripts/fleet.mts.
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { tmpdir } from 'node:os';
import { lf, sub, out, isDir, read, firstLine, names, now, slashes, cal, calint, pluginVersion, live, claimsOf, laneGaps, cat, noCr, mtimeMs, newer, olderThanMin, chipFinished, started, recordedVersion, versionReadable, versionOlder, installedVersion, claimHolders, openClaims, draining, workerSessions, sessionCtx, coordinatorSid, recordFleetSession, coordCtx, gt, afterIds, operatorOwed, isFile, diskMin } from './lib.mjs';
import { nonEmpty } from '../../hooks/safe.mjs';
// ---- ctx and contexts ------------------------------------------------------------------------------------
// A ready task nobody has claimed or finished: a fresh coordinator still has work to hand out.
const unstarted = (run) => names(`${run}/tasks/ready`).some((n) => n.endsWith('.md') && !existsSync(`${run}/tasks/done/${n.slice(0, -3)}`) && !isDir(`${run}/tasks/claimed/${n.slice(0, -3)}`));
const LAND = 'queue empty and nothing in flight: land the run (fleet-collect), no relaunch needed';
// One line per session whose context crosses its next mark, nothing otherwise; the watch calls this every
// minute. At the first mark the run drains (no new task, `.draining`); the coordinator asks the operator once
// when nothing is in flight, or at the next step (fleet-plan, 8b).
export function ctx(c) {
    const run = c.run, absrun = c.absrun;
    const at = calint(c, 'coordinator_handoff_k', 700), step = calint(c, 'coordinator_handoff_step_k', 100);
    const wat = calint(c, 'worker_relaunch_k', 700);
    const k = coordCtx(c);
    if (k) {
        if (Number(k) >= at) {
            const level = at + Math.floor((Number(k) - at) / step) * step;
            const open = openClaims(c), ids = open.join(' ');
            const asking = `bring ${absrun}/STATE.md up to date, then ask the operator once whether to relaunch the run with a fresh coordinator (fleet-plan, 8b). Do not hand off by chip and do not relaunch unasked.`;
            // Nothing in flight: no agent is stopped, so the click on the coordinator card is the consent [M56] (fleet-plan, 8b).
            const card = `bring ${absrun}/STATE.md up to date, then relaunch it yourself, no question: relaunch call 1 and 2, offer the coordinator card (own_initiative) and notify once; the click is the consent. Not started in 30 min: notify once more (docs/RELAUNCH.md, One chat). Do not hand off by chip.`;
            const dr = `${run}/.draining`;
            // draining() drops a marker of another session (a resumed coordinator); it is armed again just below.
            const on = draining(c);
            // The drain is armed by its own marker, not by `.ctx-warned`; `undrain` holds it off until the next step.
            const arm = !on && gt(level, cat(`${run}/.undrained`, '0'));
            // A crash between `.draining` and `.ctx-warned` leaves the marker without the mark (absent, or below the first
            // level): the next tick still prints the DRAIN line, not the "ran out" one.
            const first = arm || (on && Number(cat(`${run}/.ctx-warned`, '0')) < at);
            if (arm || (on && gt(level, cat(`${run}/.ctx-warned`, '0')))) {
                // Order: the drain, then the mark, then the line. A crash between them repeats the line, never skips the drain.
                if (arm) {
                    rmSync(`${run}/.drained-said`, { force: true });
                    rmSync(`${run}/.drain-timeout-said`, { force: true });
                    writeFileSync(dr, `${coordinatorSid(c)}\n`);
                }
                writeFileSync(`${run}/.ctx-warned`, `${level}\n`);
                if (first && open.length) {
                    out(`COORDINATOR CONTEXT ${k}K (mark ${at}K): DRAIN. Start no new task: fleet.sh next now hands out nothing. Let the ${open.length} agent(s) in flight finish (${ids}) and review their reports. When no claim is open, ${asking}\n`);
                }
                else if (open.length) {
                    out(`COORDINATOR CONTEXT ${k}K (mark ${at}K, step ${step}K): the drain ran out, ${open.length} agent(s) are still in flight (${ids}). Ask the operator now, not later (fleet-plan, 8b): a relaunch stops those agents and their work in progress is lost. ${asking}\n`);
                }
                else {
                    // Said here, so the next tick does not print DRAINED and ask a second time.
                    writeFileSync(`${run}/.drained-said`, '');
                    out(unstarted(run) ? `COORDINATOR CONTEXT ${k}K (mark ${at}K): no task in flight, so there is nothing to wait for: ${card}\n` : `COORDINATOR CONTEXT ${k}K (mark ${at}K): ${LAND}\n`);
                }
            }
            else if (on && !existsSync(`${run}/.drained-said`) && !open.length) {
                writeFileSync(`${run}/.drained-said`, '');
                out(unstarted(run) ? `DRAINED: no task in flight, relaunch by card now, no question: update ${absrun}/STATE.md, run relaunch call 1 and 2, offer the coordinator card (own_initiative), notify once; the click is the consent, and not started in 30 min notify once more (fleet-plan, 8b)\n` : `DRAINED: ${LAND}\n`);
            }
            // The cap [M57]: a claim that never closes (a hung or dead agent) must not hold the run draining for ever.
            // Open claims are counted without liveness (sweep reads heartbeats, ops.mts), the cap bounds it.
            const tm = `${run}/.drain-timeout-said`;
            // Paused time does not count: resume touches `.draining`, so the cap restarts there.
            if (open.length && existsSync(dr) && !existsSync(`${run}/PAUSED`) && olderThanMin(dr, calint(c, 'drain_cap_min', 60)) && !existsSync(tm)) {
                writeFileSync(tm, '');
                out(`DRAIN TIMED OUT after ${Math.floor((Date.now() - mtimeMs(dr)) / 60000)} min, claims ${ids} still open (a hung or dead agent?): ask the operator now; on yes the relaunch stops them; on no run fleet.sh undrain ${absrun}\n`);
            }
        }
        else {
            for (const m of ['.ctx-warned', '.draining', '.drained-said', '.undrained', '.drain-timeout-said'])
                rmSync(`${run}/${m}`, { force: true });
        }
    }
    // Workers: one state file per session, so a worker is named once per mark and a reopened chip starts over.
    for (const [chip, sid] of workerSessions(c)) {
        if (chipFinished(c, chip))
            continue;
        const wk = sessionCtx(sid);
        if (!wk)
            continue;
        const st = `${run}/chips/${sid}.ctx-warned`;
        if (Number(wk) < wat) {
            rmSync(st, { force: true });
            continue;
        }
        const lv = wat + Math.floor((Number(wk) - wat) / step) * step;
        if (!gt(lv, cat(st, '0')))
            continue;
        writeFileSync(st, `${lv}\n`);
        const h = claimsOf(c, chip).join(' ');
        const held = h ? `holds ${h}` : 'no claim';
        const relaunch = `put it in the ONE relaunch ask to the operator (fleet-plan, 8b; the option 'Replace workers ${chip} only' is fleet.sh relaunch ${absrun} --keep-coordinator ${chip}).`;
        if (existsSync(`${run}/${chip}.retiring`) || existsSync(`${run}/${chip}.retired`))
            continue;
        if (noCr(firstLine(`${run}/offered/${chip}`)) === 'brief') {
            out(`WORKER CONTEXT ${chip} ${wk}K (mark ${wat}K, ${held}): a brief worker; ${relaunch}\n`);
            continue;
        }
        const cv = recordedVersion(c, chip);
        if (cv && versionReadable(cv) && !versionOlder(cv, '1.5.14')) {
            out(`WORKER CONTEXT ${chip} ${wk}K (mark ${wat}K, ${held}): run fleet.sh retire ${absrun} ${chip} now, unasked, and do what it prints. The worker finishes the task it holds and leaves at its next claim; the run does not pause.\n`);
        }
        else {
            out(`WORKER CONTEXT ${chip} ${wk}K (mark ${wat}K, ${held}): runs makarasty ${cv || 'unknown'}, which does not leave on its own; ${relaunch}\n`);
        }
    }
    // The watch runs this in the coordinator's session: that keeps its fleet-sessions record fresh.
    const sid = process.env['CLAUDE_CODE_SESSION_ID'] ?? '';
    if (sid && coordinatorSid(c) === sid)
        recordFleetSession(absrun, sid);
    runawayLogs(c);
    // Every tick, whatever the coordinator is doing: a status the operator or a scheduled check reads without a turn.
    try {
        writeStatusFile(c);
        operatorAsks(c);
        diskLow(c);
    }
    catch { /* advice only: an unreadable file ends it */ }
    const iv = installedVersion();
    const runid = basename(absrun);
    for (const chip of names(`${run}/offered`)) {
        // A replacement nobody clicked leaves its lane short. Checked before the finished test: the old worker
        // is usually retired by the time this matters.
        const rp = noCr(cat(`${run}/replaced/${chip}`));
        if (rp && rp !== 'none' && existsSync(`${run}/offered/${rp}`) && !started(c, rp) &&
            olderThanMin(`${run}/replaced/${chip}`, 10) && !existsSync(`${run}/replaced/${chip}.nagged`)) {
            writeFileSync(`${run}/replaced/${chip}.nagged`, '');
            out(`REPLACEMENT ${rp} for worker ${chip} was offered over ten minutes ago and has not started: PushNotification the operator to start the card titled 'fleet ${runid} ${rp}'.\n`);
        }
        if (chipFinished(c, chip))
            continue;
        // A worker that stopped itself at `whoami` waits for one act of the coordinator's; said again every
        // ten minutes, since a compaction loses a line printed once.
        const sw = `${run}/chips/${chip}.switch`, sww = `${run}/chips/${chip}.switch-warned`;
        if (existsSync(sw) && (cat(sw) !== cat(sww) || olderThanMin(sww, 10))) {
            let body;
            try {
                body = readFileSync(sw, 'utf8');
                writeFileSync(sww, body);
            }
            catch {
                continue;
            }
            // `read -r hm he _a wm we`: four words, and the rest of the line in the last.
            const words = (body.split('\n')[0] ?? '').replace(/^[ \t]+|[ \t]+$/gu, '').split(/[ \t]+/u);
            const [hm = '', he = '', , wm = ''] = words;
            const we = noCr(words.slice(4).join(' '));
            const calls = [];
            if (hm.split('[')[0] !== wm.split('[')[0])
                calls.push(`set_session_model ${wm}`);
            if (we !== 'any' && he !== we)
                calls.push(`set_session_effort ${we}`);
            out(`WORKER MODEL ${chip}: runs ${hm} at ${he}, wants ${wm} at ${we}, and waits for you. On the session titled 'fleet ${runid} ${chip}': ${calls.join(', ')}, then send_message it: "switched: run fleet.sh whoami again with switched as its last argument" (docs/MODELS.md, Switching a worker).\n`);
        }
        const sf = `${run}/chips/${chip}.switch-failed`;
        if (existsSync(sf) && !existsSync(`${sf}-warned`)) {
            writeFileSync(`${sf}-warned`, '');
            out(`WORKER MODEL ${chip} DID NOT TAKE: ${noCr(read(sf)).replace(/\n+$/u, '')}. It works on what it has. Switch it again and message it, or accept it: rm ${absrun}/want/${chip}.\n`);
        }
        if (!started(c, chip))
            continue;
        // A brief worker never runs whoami: no record says its version.
        if (noCr(firstLine(`${run}/offered/${chip}`)) === 'brief')
            continue;
        let wv = recordedVersion(c, chip);
        if (!wv)
            wv = existsSync(`${run}/chips/${chip}.model`) ? '1.5.8-or-1.5.9' : 'older-than-1.5.8';
        const old = wv === '1.5.8-or-1.5.9' || wv === 'older-than-1.5.8' ||
            (versionReadable(wv) && versionReadable(iv) && versionOlder(wv, iv));
        if (!old)
            continue;
        const pw = `${run}/chips/${chip}.plugin-warned`, msg = `${run}/chips/${chip}.plugin-messaged`, esc = `${run}/chips/${chip}.plugin-escalated`;
        if (cat(pw) === `${wv} ${iv}`) {
            // Told once already: a claim made after the coordinator messaged it, with the record still old, means
            // the worker kept its old fleet.sh, and only a relaunch moves it.
            if (existsSync(esc) || !existsSync(msg))
                continue;
            for (const d of names(`${run}/tasks/claimed`, '/')) {
                const ow = `${run}/tasks/claimed/${d}/owner`;
                if (existsSync(ow) && newer(ow, msg) && lf(read(ow)).split('\n').includes(`chip ${chip}`)) {
                    writeFileSync(esc, '');
                    out(`WORKER PLUGIN ${chip} STILL ON ${wv} after a claim made since the last line: it keeps its old fleet.sh. Put it in the ONE relaunch ask (option 'Replace workers ${chip} only': fleet.sh relaunch ${absrun} --keep-coordinator ${chip}).\n`);
                    break;
                }
            }
            continue;
        }
        writeFileSync(pw, `${wv} ${iv}\n`);
        rmSync(msg, { force: true });
        rmSync(esc, { force: true });
        out(`WORKER PLUGIN ${chip} runs makarasty ${wv}, ${iv} is installed. A worker keeps the fleet.sh path it resolved at its start, so a restart alone does not move it: after the operator restarts Claude Code, message the session titled 'fleet ${runid} ${chip}' to invoke /makarasty:fleet-run ${absrun}/ again, which resolves the installed plugin, and then run: touch ${absrun}/chips/${chip}.plugin-messaged. Its next claim records ${iv}; a claim after that mark that still records ${wv} brings a STILL ON line for the relaunch ask.\n`);
    }
    return 0;
}
// ---- status.txt, ask defaults, disk -----------------------------------------------------------------------
// What tasks took, for budgets() and the ETA: minutes of work per done task and the budget each carried.
function measured(run) {
    const work = [], bud = [];
    for (const id of names(`${run}/tasks/done`)) {
        try {
            const o = readFileSync(`${run}/tasks/claimed/${id}/owner`, 'utf8').match(/claimed (\S+)/u);
            const t = readFileSync(`${run}/tasks/ready/${id}.md`, 'utf8').match(/^budget:\s*(\d+)/mu);
            if (!o)
                continue;
            work.push((statSync(`${run}/tasks/done/${id}`).mtimeMs - Date.parse(o[1] ?? '')) / 60000);
            bud.push(t ? Number(t[1]) : 25);
        }
        catch { /* a task without its files is not measured */ }
    }
    return { work, bud };
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
// "N of M done, K in flight, R left, ETA ~X min"; empty for a run with no queue. ETA is ceil(R / width) x the
// median minutes a done task took, and is left out under three measured tasks or with nothing left.
export function statusLine(c) {
    const run = c.run;
    const ids = names(`${run}/tasks/ready`).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3));
    if (!ids.length)
        return '';
    const done = ids.filter((i) => existsSync(`${run}/tasks/done/${i}`)).length;
    const flight = openClaims(c).length;
    const left = Math.max(0, ids.length - done - flight);
    let s = `${done} of ${ids.length} done, ${flight} in flight, ${left} left`;
    const { work } = measured(run);
    if (left > 0 && work.length >= 3) {
        // one chat: the registered slots; separate chats: the chips not finished
        const width = Math.max(1, isDir(`${run}/slots`) ? names(`${run}/slots`).length : names(`${run}/offered`).filter((n) => !chipFinished(c, n)).length);
        s += `, ETA ~${Math.ceil(left / width) * Math.max(1, Math.round(median(work)))} min`;
    }
    return s;
}
// Written on EVERY tick, tasks or none: its age is the "is the watch alive" test of the pick-up scheduled task, and its
// second line carries a state the counts hide, a pause or a coordinator card nobody has started [M59].
function writeStatusFile(c) {
    const lines = [statusLine(c) || 'no tasks yet'];
    const stamp = (f) => { const m = mtimeMs(f); if (Number.isNaN(m))
        return 'unknown'; const d = new Date(m), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    if (existsSync(`${c.run}/PAUSED`))
        lines.push(`PAUSED since ${firstLine(`${c.run}/PAUSED`).split(' ')[0]}`);
    if (existsSync(`${c.run}/coordinator-pending`))
        lines.push(`waiting for the coordinator card since ${stamp(`${c.run}/coordinator-pending`)}`);
    writeFileSync(`${c.run}/status.txt`, lines.join('\n') + '\n');
}
// A question the coordinator filed with a recommendation (fleet.sh ask-operator) and nobody answered by its
// deadline: said once, kept in <id>.defaulted for fleet-collect, and appended under `assumed:` in STATE.md [M59].
function operatorAsks(c) {
    const dir = `${c.run}/ask/operator`;
    for (const f of names(dir)) {
        if (!f.endsWith('.md'))
            continue;
        const id = f.slice(0, -3);
        if (existsSync(`${c.run}/answers/operator/${f}`) || existsSync(`${dir}/${id}.defaulted`))
            continue;
        const text = read(`${dir}/${f}`);
        const dl = Number(/^deadline:[ \t]*(\d+)/mu.exec(text)?.[1] ?? NaN);
        if (!(dl <= Math.floor(Date.now() / 1000)))
            continue;
        const rec = noCr(/^recommended:[ \t]*(.*)$/mu.exec(text)?.[1] ?? '').trim();
        writeFileSync(`${dir}/${id}.defaulted`, `${now()}\n${rec}\n`);
        const st = `${c.run}/STATE.md`;
        if (existsSync(st))
            appendFileSync(st, `${read(st).endsWith('\n') ? '' : '\n'}assumed: ${id} (${now()}): ${rec}\n`);
        out(`ASK DEFAULTED ${id}: ${rec}\n`);
    }
}
// Free disk under the floor: said once per crossing, and again only after it was back above the clear mark.
function diskLow(c) {
    const low = diskMin(c.absrun);
    if (!low)
        return;
    const free = low.gb;
    const mark = `${c.run}/.disk-low-said`;
    if (existsSync(mark)) {
        if (free > Number(cal(c, 'disk_clear_gb', '30')))
            rmSync(mark, { force: true });
        return;
    }
    const floor = Number(cal(c, 'disk_floor_gb', '20'));
    if (free >= floor)
        return;
    writeFileSync(mark, '');
    out(`DISK LOW ${free.toFixed(1)} GB on ${low.vol}: next hands out no task until it is above ${cal(c, 'disk_clear_gb', '30')} GB. Tell the operator in one line (notify). List the biggest folders named in <run>/scratch.list with their sizes and ask the operator (AskUserQuestion) before deleting any; never delete a folder that is not listed [M59].\n`);
}
// A background command's output that has grown past runaway_log_gb, named once per file. 2026-10-08:
// interactive python loops in closed chats had written 5 GB of tasks/*.output, which nothing reported.
// Claude Code keeps a session's background output under <tmp>/claude/<project>/<session>/tasks/.
// That layout is the Windows host's as observed; elsewhere the folder is not found and nothing prints.
function runawayLogs(c) {
    const gb = Number(cal(c, 'runaway_log_gb', '1')) || 1;
    const root = `${slashes(tmpdir())}/claude`;
    const sids = new Set([coordinatorSid(c), ...names(`${c.run}/chips`).filter((n) => !n.includes('.'))]);
    sids.delete('');
    const marks = `${c.run}/.log-warned`;
    const warned = new Set(read(marks).split('\n'));
    for (const p of names(root)) {
        for (const sid of sids) {
            const dir = `${root}/${p}/${sid}/tasks`;
            for (const f of isDir(dir) ? names(dir) : []) {
                if (!f.endsWith('.output'))
                    continue;
                const path = `${dir}/${f}`;
                let size = 0;
                try {
                    size = statSync(path).size;
                }
                catch {
                    continue;
                }
                if (size < gb * 1024 ** 3 || warned.has(path))
                    continue;
                appendFileSync(marks, `${path}\n`);
                const who = sid === coordinatorSid(c) ? 'your own session' : `the session registered as worker ${noCr(firstLine(`${c.run}/chips/${sid}`))} (${sid.slice(0, 8)})`;
                out(`RUNAWAY LOG: ${path} is ${(size / 1024 ** 3).toFixed(1)} GB, a background command of ${who} that keeps writing. TaskStop it in that session (send_message the worker if it is not you); deleting the file is the operator's call.\n`);
            }
        }
    }
}
// Every session the run knows and how full each one is: one line each, OVER past its mark.
export function contexts(c) {
    const at = calint(c, 'coordinator_handoff_k', 700), wat = calint(c, 'worker_relaunch_k', 700);
    if (existsSync(`${c.run}/coordinator`)) {
        const sid = coordinatorSid(c);
        const k = sessionCtx(sid);
        out(`coordinator  ${sid.slice(0, 8)}  ${k || '?'}K${k && Number(k) >= at ? `  OVER (mark ${at}K)` : ''}\n`);
    }
    else {
        out('coordinator  not recorded yet (the session that offers chips or arms the watch is it)\n');
    }
    for (const [chip, sid] of workerSessions(c).sort((a, b) => { const x = `${a[0]} ${a[1]}`, y = `${b[0]} ${b[1]}`; return x < y ? -1 : x > y ? 1 : 0; })) {
        const k = sessionCtx(sid);
        const h = claimsOf(c, chip).join(' ');
        let state = '';
        if (existsSync(`${c.run}/${chip}.retired`))
            state = '  retired';
        else if (chipFinished(c, chip))
            state = '  finished';
        else if (k && Number(k) >= wat)
            state = `  OVER (mark ${wat}K)`;
        out(`worker ${chip}  ${sid.slice(0, 8)}  ${k || '?'}K  ${h ? `holds ${h}` : 'no claim'}${state}\n`);
    }
    return 0;
}
// ---- status ----------------------------------------------------------------------------------------------
// `date '+%Y-%m-%d %H:%M %z'`
function clock() {
    const t = now();
    return `${t.slice(0, 10)} ${t.slice(11, 16)} ${t.slice(19).replace(':', '')}`;
}
// The planner's view: claims, ages, markers, questions, lane gaps, workers, budgets, coordinator context.
export function status(c) {
    const run = c.run;
    out(`== now ${clock()}\n`);
    // How long this run has been going, against the ceiling: a fleet cannot stop itself.
    const maxmin = calint(c, 'max_run_minutes', 480);
    const firsts = [`${run}/RUN_FORMAT`, ...names(`${run}/tasks/ready`).filter((n) => n.endsWith('.md')).map((n) => `${run}/tasks/ready/${n}`)];
    const first = firsts.map(mtimeMs).find((m) => !Number.isNaN(m));
    if (first !== undefined) {
        const runmin = Math.trunc((Math.floor(Date.now() / 1000) - Math.floor(first / 1000)) / 60);
        out(`== run age ${runmin}m of a ${maxmin}m ceiling\n`);
        if (runmin > maxmin)
            out('  PAST THE CEILING: continuing is a decision now. Land what exists or raise it in calibration.json.\n');
    }
    const eta = statusLine(c);
    if (eta)
        out(`eta: ${eta}\n`);
    // A pause first: nothing below moves while it stands.
    if (existsSync(`${run}/PAUSED`)) {
        const hold = claimHolders(c);
        const slow = hold.filter((h) => !existsSync(`${run}/stopped/${h}`));
        out(`== PAUSED since ${firstLine(`${run}/PAUSED`).split(' ')[0]}: ${hold.length - slow.length} of ${hold.length} workers holding claims have stopped\n`);
        const pm = mtimeMs(`${run}/PAUSED`);
        const age = Number.isNaN(pm) ? 0 : Math.floor(Date.now() / 1000) - Math.floor(pm / 1000);
        const still = calint(c, 'pause_still_working_seconds', 150);
        for (const s of slow) {
            out(age >= still
                ? `  worker ${s}: still working ${age}s after the pause (message it by its title: fleet ${basename(c.absrun)} ${s})\n`
                : `  worker ${s}: no ack yet (${age}s after the pause; named still working past ${still}s)\n`);
        }
    }
    out('== claims\n');
    for (const id of names(`${run}/tasks/claimed`, '/')) {
        const d = `${run}/tasks/claimed/${id}`;
        if (!isDir(d) || !live(id) || existsSync(`${run}/tasks/done/${id}`))
            continue;
        const owner = existsSync(`${d}/owner`) ? read(`${d}/owner`) : undefined;
        const o = owner === undefined ? 'NO OWNER' : firstLine(`${d}/owner`);
        const hb = cat(`${d}/heartbeat`, 'none');
        const cl = owner === undefined ? '?' : sub(lf(owner).split('\n').filter((l) => l.startsWith('claimed ')).map((l) => `${l.slice(8)}\n`).join(''));
        out(`  ${id}  ${o}  claimed ${cl}  beat ${hb}${hb === cl ? ' NEVER-BEAT' : ''}\n`);
    }
    // Workers held on memory or disk hold no claim, so nothing else here would show them; the marker's second word says why.
    const tight = isDir(`${run}/tight`) ? names(`${run}/tight`) : [];
    for (const why of ['memory', 'disk']) {
        const held = tight.filter((t) => (firstLine(`${run}/tight/${t}`).split(' ')[1] ?? 'memory') === why);
        if (held.length)
            out(`== held on ${why}: ${held.map((t) => `${t} `).join('')}\n`);
    }
    out('== markers\n');
    const mk = names(run).filter((n) => /\.(done|blocked|retired|waiting)$/u.test(n));
    out(mk.length ? mk.map((m) => `  ${m}\n`).join('') : '  none\n');
    out('== questions without answers\n');
    const bc = `${run}/answers/00-broadcast.md`;
    for (const b of names(`${run}/ask`)) {
        if (!b.endsWith('.md') || existsSync(`${run}/answers/${b}`))
            continue;
        // A broadcast written after the question may already have settled it.
        out(existsSync(bc) && newer(bc, `${run}/ask/${b}`)
            ? `  ${b}  (a broadcast landed after it - answer it by name with 'fleet.sh answer' if it is settled)\n`
            : `  ${b}\n`);
    }
    const gap = laneGaps(c);
    if (gap.length)
        out(`== lanes with work and no worker\n${gap.join('\n')}\n`);
    try {
        queueShape(run);
    }
    catch { /* the shape is advice; an unreadable file ends it, as before */ }
    out('== workers\n');
    const pv = pluginVersion();
    for (const nn of names(`${run}/offered`)) {
        const o = `${run}/offered/${nn}`;
        const model = `${run}/chips/${nn}.model`;
        const m = cat(model, 'model not recorded yet');
        let st = started(c, nn) ? 'yes' : 'no';
        if (existsSync(`${run}/${nn}.retired`))
            st += ', RETIRED';
        out(`  ${nn}  lane ${cat(o)}  started ${st}  ${m}\n`);
        if (existsSync(`${run}/want/${nn}`) && !chipFinished(c, nn)) {
            const w = noCr(read(`${run}/want/${nn}`)).split('\n')[0] ?? '';
            out(`    wants ${w}\n`);
            const rm = existsSync(model) ? read(model).split('\n').map((l) => l.split(' ')[0]).join('\n').replace(/\n+$/u, '') : '';
            if (existsSync(`${run}/chips/${nn}.switch`))
                out(`    WAITS FOR A MODEL SWITCH: ${noCr(read(`${run}/chips/${nn}.switch`)).replace(/\n+$/u, '')}\n`);
            else if (existsSync(`${run}/chips/${nn}.switch-failed`))
                out(`    SWITCH DID NOT TAKE: ${noCr(read(`${run}/chips/${nn}.switch-failed`)).replace(/\n+$/u, '')}\n`);
            // A worker on 1.5.12 or older never compares; neither does one that skipped whoami.
            else if (rm && rm.split('[')[0] !== (w.split(' ')[0] ?? '').split('\n').map((l) => l.replace(/\[.*/u, '')).join('\n'))
                out(`    RUNS OFF ITS WISH: records ${rm}\n`);
        }
        // A worker on another plugin version follows another protocol: say so while it still runs.
        const wv = recordedVersion(c, nn);
        if (existsSync(`${run}/${nn}.retired`) || existsSync(`${run}/${nn}.done`)) { /* finished */ }
        else if (wv && wv !== pv && !(versionReadable(wv) && versionReadable(pv))) {
            out(`    OTHER PLUGIN: worker ${nn} recorded makarasty '${wv}', which cannot be compared with this fleet.sh (${pv})\n`);
        }
        else if (wv && wv !== pv) {
            out(`    OTHER PLUGIN: worker ${nn} runs makarasty ${wv}, ${versionOlder(wv, pv) ? 'older' : 'newer'} than this fleet.sh (${pv}); its markers and acks follow that version's protocol\n`);
        }
        else if (!wv && existsSync(model)) {
            out(`    OTHER PLUGIN: worker ${nn} runs makarasty 1.5.8 or 1.5.9 (whoami recorded no version), older than this fleet.sh (${pv})\n`);
        }
        else if (st === 'yes' && !existsSync(model) && noCr(firstLine(o)) === 'brief') {
            out('    a brief worker: it runs no whoami, so its version is not recorded\n');
        }
        else if (st === 'yes' && !existsSync(model)) {
            out('    never ran whoami: a plugin older than 1.5.8, or it skipped the step; check its markers carry a branch line\n');
        }
    }
    try {
        budgets(run);
    }
    catch { /* fewer than three readable tasks say nothing */ }
    const k = coordCtx(c);
    if (k) {
        out(`== coordinator context: ${k}K\n`);
        if (Number(k) >= calint(c, 'coordinator_handoff_k', 700)) {
            out(`  past the mark: ${existsSync(`${run}/.draining`) ? 'DRAINING, no task is handed out; ' : ''}update STATE.md and, when no claim is open, relaunch by card without asking (fleet-plan, 8b); with claims still open at the next step ask once; fleet.sh contexts lists every session\n`);
        }
    }
    return 0;
}
// What the queue is waiting on: a task holding three or more open tasks behind it decides the run's
// speed, and a task carrying `operator: <what>` waits on a person. Measured 2026-10-06: every remaining
// task sat behind one permissions task for two hours and nothing printed that chain.
// Directory order as readdir gives it, as the inline node this replaces read it.
function queueShape(run) {
    const T = `${run}/tasks`;
    const ls = (d) => { try {
        return readdirSync(d);
    }
    catch {
        return [];
    } };
    const done = new Set(ls(`${T}/done`)), filed = new Set(), bad = [];
    const t = {};
    for (const f of ls(`${T}/ready`))
        if (f.endsWith('.md') && isFile(`${T}/ready/${f}`))
            filed.add(f.slice(0, -3));
    for (const id of filed) {
        const b = readFileSync(`${T}/ready/${id}.md`);
        // A file that went in by hand rather than through `fleet.sh file` is checked the same way here.
        let s;
        try {
            s = new TextDecoder('utf-8', { fatal: true }).decode(b);
        }
        catch {
            bad.push(`${id}: not valid UTF-8`);
            continue;
        }
        const fm = (s.replace(/^﻿/u, '').match(/^---\r?\n([\s\S]*?)\r?\n---/u) ?? [])[1];
        if (fm === undefined) {
            bad.push(`${id}: no --- frontmatter`);
            continue;
        }
        const g = (k) => ((fm.match(new RegExp(`^${k}:[ \t]*(.*)$`, 'mu')) ?? [])[1] ?? '').trim();
        if (!/^(pane|repo|verify)\b/u.test(g('needs')))
            bad.push(`${id}: needs: "${g('needs')}" is not pane, repo or verify, so no worker claims it`);
        if (done.has(id))
            continue;
        let who = '';
        try {
            who = (readFileSync(`${T}/claimed/${id}/owner`, 'utf8').match(/^chip (\S+)/mu) ?? [])[1] ?? '';
        }
        catch { /* unclaimed */ }
        // What `next` holds the task on, read the way `next` reads it.
        t[id] = { after: afterIds(s), op: operatorOwed(s), who };
    }
    const behind = (id) => {
        const seen = new Set(), q = [id];
        while (q.length) {
            const x = q.pop() ?? '';
            for (const [k, v] of Object.entries(t))
                if (!seen.has(k) && v.after.includes(x)) {
                    seen.add(k);
                    q.push(k);
                }
        }
        return seen.size;
    };
    const st = (id) => nonEmpty(t[id]?.who) ? `claimed by ${t[id]?.who}` : 'ready, unclaimed';
    // `next` releases a task only on a done marker for every after: id, so one naming an id nothing filed
    // and nothing finished waits for ever.
    const dangling = Object.keys(t).flatMap((id) => (t[id]?.after ?? []).filter((a) => !done.has(a) && !filed.has(a)).map((a) => [id, a]));
    // So does one whose after: chain through open tasks comes back to it.
    const cyclic = Object.keys(t).filter((id) => {
        const seen = new Set(), q = [...(t[id]?.after ?? [])];
        while (q.length) {
            const x = q.pop() ?? '';
            if (x === id)
                return true;
            if (!seen.has(x) && t[x]) {
                seen.add(x);
                q.push(...(t[x]?.after ?? []));
            }
        }
        return false;
    });
    if (dangling.length || cyclic.length)
        out('== waits for ever\n');
    for (const [id, a] of dangling)
        out(`  ${id}: after: ${a}, which is neither filed nor done (${behind(id)} behind it)\n`);
    for (const id of cyclic)
        out(`  ${id}: its after: chain comes back to it, a cycle (${behind(id)} behind it)\n`);
    const roots = Object.keys(t).filter((id) => (t[id]?.after ?? []).every((a) => done.has(a))).map((id) => [id, behind(id)])
        .filter((x) => x[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (roots.length) {
        out('== bottlenecks\n');
        for (const [id, n] of roots)
            out(`  ${id}: ${n} open task(s) wait behind it, ${st(id)}${nonEmpty(t[id]?.op) ? ', WAITS ON THE OPERATOR' : ''}\n`);
    }
    const ops = Object.keys(t).filter((id) => nonEmpty(t[id]?.op));
    if (ops.length) {
        out('== waiting on the operator (next holds these until fleet.sh cleared <run> <id>)\n');
        for (const id of ops)
            out(`  ${id}: ${t[id]?.op} (${behind(id)} behind it, ${st(id)})\n`);
    }
    if (bad.length) {
        out('== task files fleet.sh file would refuse\n');
        for (const x of bad)
            out(`  ${x}\n`);
    }
}
// Budgets against what tasks actually took: the 2026-10-05 build ran a median of four minutes against
// budgets of 45 to 150, so no abort clock could ever fire.
function budgets(run) {
    const { work, bud } = measured(run);
    if (work.length < 3)
        return;
    const w = median(work), b = median(bud);
    out('== budgets\n');
    out(`  ${work.length} tasks done: median ${Math.round(w)} min of work against a median budget of ${b} min\n`);
    if (w * 4 < b)
        out('  BUDGETS TOO LOOSE: no abort clock can fire. Budget the next tasks at about three times the measured median.\n');
}
// The operator said no to the relaunch: the drain ends, and `ctx` drains again at the next step, not at the
// level it already warned for.
function undrain(c) {
    const run = c.run;
    const at = calint(c, 'coordinator_handoff_k', 700), step = calint(c, 'coordinator_handoff_step_k', 100);
    const k = Number(coordCtx(c));
    // Context unknown (no transcript yet): the mark itself, or the next ctx would arm the drain at once.
    const level = k >= at ? at + Math.floor((k - at) / step) * step : Math.max(Number(cat(`${run}/.ctx-warned`, '0')) || 0, at);
    for (const m of ['.draining', '.drained-said', '.drain-timeout-said'])
        rmSync(`${run}/${m}`, { force: true });
    writeFileSync(`${run}/.undrained`, `${level}\n`);
    out(`UNDRAINED ${basename(c.absrun)}: next hands out tasks again; the drain starts again at ${level + step}K\n`);
    return 0;
}
export const commands = {
    status: (c) => status(c),
    ctx: (c) => ctx(c),
    undrain: (c) => undrain(c),
    contexts: (c) => contexts(c),
};
