// fleet.mts - the commands of fleet.sh that moved to TypeScript, compiled to scripts/fleet.mjs.
//
// fleet.sh forks a process for nearly every line, and on Git Bash a fork costs about 25 ms: measured
// 2026-10-08 on a 62-task queue, `next` took 6-11 s and fleet.sh's preamble alone 0.4-0.6 s before any
// command ran. Here node starts once and reads the run directory itself.
//
// fleet.sh stays the interface: it hands a ported command to `node fleet.mjs <fleet.sh path> <cmd> <run>
// [args]` before anything else. Where node is absent fleet.sh exits 2 with a message: the old shell branch
// is gone, so there is no degraded mode. The self-test pins every printed line and exit code.
//
// Compiled rather than run as .ts: node strips types again on every start, measured +14 ms for a small
// file and +82 ms for a 3,400-line one, on a path every worker walks before every task.
// Edit src/scripts/fleet.mts, never scripts/fleet.mjs: `npm run build --prefix src` writes the .mjs, and the
// selftest refuses a stale copy (src/build.sha256 everywhere; a full rebuild where the compiler is installed).
import { context, err, registerChip, chipTakenBy, pipeClosed } from './fleet/lib.mjs';
import { commands as queue } from './fleet/queue.mjs';
import { commands as watch } from './fleet/watch.mjs';
import { commands as planner } from './fleet/planner.mjs';
import { commands as pause } from './fleet/pause.mjs';
import { commands as ops } from './fleet/ops.mjs';
import { commands as pane } from './fleet/pane.mjs';
import { commands as trees } from './fleet/trees.mjs';
import { commands as dispatch } from './fleet/dispatch.mjs';
import { waitWatch } from './fleet/waitwatch.mjs';
import { nonEmpty } from '../hooks/safe.mjs';
const commands = { ...queue, ...watch, ...planner, ...pause, ...ops, ...pane, ...trees, ...dispatch };
// ---- entry -----------------------------------------------------------------------------------------------
// fleet.sh switched Git Bash's argument conversion off for its exec of node; what node runs (git, hooks,
// `sh fleet.sh <other>`) gets the setting the caller had.
function restoreArgConversion() {
    const prev = process.env['FLEET_ARG_CONV_PREV'];
    if (prev === undefined)
        return;
    if (prev === '__unset__')
        delete process.env['MSYS2_ARG_CONV_EXCL'];
    else
        process.env['MSYS2_ARG_CONV_EXCL'] = prev;
    delete process.env['FLEET_ARG_CONV_PREV'];
}
// Commands whose first argument is the caller's own chip.
const CHIP_CMDS = ['whoami', 'find', 'beat', 'finish', 'clock', 'ask', 'pane-ask', 'worktree', 'next', 'drained', 'dispatch', 'coded', 'rearm'];
function main(argv) {
    restoreArgConversion();
    const [sh = 'fleet.sh', cmd = '', run = '', ...rest] = argv;
    if (!cmd || !run) {
        err('usage: fleet.sh <command> <run-dir> [args]\n');
        return 2;
    }
    // Its run may be a bare run id, and a missing one prints NO RUN DIR: it finds its own run.
    if (cmd === 'wait-watch')
        return waitWatch(sh, run, rest);
    const c = context(sh, run);
    // Every worker-side call whose third argument is the worker's own chip registers the session, not only
    // `next`: a worker on an assigned brief never calls `next`. `integration` is the coordinator's own tree.
    // A chip names files in the run: `drained <run> ../esc` wrote esc.done beside the run.
    if (CHIP_CMDS.includes(cmd) && nonEmpty(rest[0]) && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(rest[0])) {
        err(`chip id '${rest[0]}' is not a name (letters, digits, _ and -)\n`);
        return 2;
    }
    if (CHIP_CMDS.includes(cmd) && nonEmpty(rest[0]) && rest[0] !== 'integration') {
        const other = chipTakenBy(c, rest[0]);
        if (other) {
            err(`CHIP TAKEN: chip ${rest[0]} already runs in another live session (${other.slice(0, 8)}), so its chip was clicked twice. Do nothing in this run: end this turn with one line saying so, and close this chat.\n`);
            return 2;
        }
        registerChip(c, rest[0]);
    }
    // Own keys only: `toString` or `__proto__` would otherwise resolve through the prototype.
    const handler = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
    if (!handler) {
        err(`unknown command: ${cmd}\n`);
        return 2;
    }
    const rc = handler(c, rest);
    return pipeClosed() ? 141 : rc;
}
process.exit(main(process.argv.slice(2)));
