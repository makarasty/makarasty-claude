// fleet.mts - the commands of fleet.sh that moved to TypeScript.
//
// fleet.sh forks a process for nearly every line, and on Git Bash a fork costs about 25 ms: measured
// 2026-10-08 on a 62-task queue, `next` took 6-11 s and fleet.sh's preamble alone 0.4-0.6 s before any
// command ran. Here node starts once and reads the run directory itself.
//
// fleet.sh stays the interface: it hands a ported command to `node fleet.mts <fleet.sh path> <cmd> <run>
// [args]` before anything else. Where node is absent fleet.sh exits 2 with a message: the old shell branch
// is gone, so there is no degraded mode. The self-test pins every printed line and exit code.
//
// Run as .mts since 2026-11-30, no longer compiled to .mjs: node strips the types on every start, which cost
// `status` 39 -> 97 ms (230 on a loaded box); fleet.sh sets NODE_COMPILE_CACHE, and with it the start is 44 ms [M97].

import type { Command } from './fleet/lib.mts';
import { context, err, registerChip, chipTakenBy, pipeClosed } from './fleet/lib.mts';
import { commands as queue } from './fleet/queue.mts';
import { commands as watch } from './fleet/watch.mts';
import { commands as planner } from './fleet/planner.mts';
import { commands as pause } from './fleet/pause.mts';
import { commands as ops } from './fleet/ops.mts';
import { commands as pane } from './fleet/pane.mts';
import { commands as trees } from './fleet/trees.mts';
import { commands as dispatch } from './fleet/dispatch.mts';
import { waitWatch } from './fleet/waitwatch.mts';
import { nonEmpty } from '../hooks/safe.mts';

const commands: Record<string, Command> = { ...queue, ...watch, ...planner, ...pause, ...ops, ...pane, ...trees, ...dispatch };

// ---- entry -----------------------------------------------------------------------------------------------

// fleet.sh switched Git Bash's argument conversion off for its exec of node; what node runs (git, hooks,
// `sh fleet.sh <other>`) gets the setting the caller had.
function restoreArgConversion(): void {
  const prev = process.env['FLEET_ARG_CONV_PREV'];
  if (prev === undefined) return;
  if (prev === '__unset__') delete process.env['MSYS2_ARG_CONV_EXCL']; else process.env['MSYS2_ARG_CONV_EXCL'] = prev;
  delete process.env['FLEET_ARG_CONV_PREV'];
}

// Commands whose first argument is the caller's own chip.
const CHIP_CMDS = ['whoami', 'find', 'beat', 'finish', 'clock', 'ask', 'pane-ask', 'worktree', 'next', 'drained', 'dispatch', 'coded', 'rearm'];

function main(argv: string[]): number {
  restoreArgConversion();
  const [sh = 'fleet.sh', cmd = '', run = '', ...rest] = argv;
  if (!cmd || !run) { err('usage: fleet.sh <command> <run-dir> [args]\n'); return 2; }
  // Its run may be a bare run id, and a missing one prints NO RUN DIR: it finds its own run.
  if (cmd === 'wait-watch') return waitWatch(sh, run, rest);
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
  if (!handler) { err(`unknown command: ${cmd}\n`); return 2; }
  const rc = handler(c, rest);
  return pipeClosed() ? 141 : rc;
}

process.exit(main(process.argv.slice(2)));
