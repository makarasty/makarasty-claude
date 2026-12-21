import type { Register } from 'claude-code'
import { register as router } from './router.ts'
import { register as gitGuard } from './git-guard.ts'
import { register as killGuard } from './kill-guard.ts'
import { register as pathGuard } from './path-guard.ts'
import { register as systemGuard } from './system-guard.ts'
import { register as reads } from './reads.ts'
import { register as searchGuard } from './search-guard.ts'
import { register as deleteGuard } from './delete-guard.ts'
import { register as snapshot } from './snapshot.ts'
import { register as loopGuard } from './loop-guard.ts'
import { register as budgetGuard } from './budget-guard.ts'
import { register as secretGuard } from './secret-guard.ts'
import { register as generatedGuard } from './generated-guard.ts'
import { register as commentGuard } from './comment-guard.ts'
import { register as gates } from './gates.ts'
import { register as inbox } from './inbox.ts'
import { register as askGuard, ledger as askLedger } from './ask-guard.ts'
import { register as pushGuard } from './push-guard.ts'
import { register as pushWave } from './push-wave.ts'
import { register as verifyGuard } from './verify-guard.ts'
import { register as skillRouter } from './skill-router.ts'
import { register as detach } from './detach.ts'
import { register as cards } from './cards.ts'
import { register as modes } from './modes.ts'
import { register as reviewLoop } from './review-loop.ts'
import { register as pace } from './pace.ts'
import { register as readBeforeEdit } from './read-before-edit.ts'
import { register as paneGuard } from './pane-guard.ts'
import { register as chatFacts } from './chat-facts.ts'

// The engine loads one hooks module per plugin: this is it.
export const register: Register = (on, options) => {
  // First: a hook sees another hook's refusal only when it is registered before it.
  loopGuard(on, options)
  // Before the ledger and the title: a commit or push question it holds while other chats work is no dropped question and no wait.
  pushWave(on, options)
  // Right after it: notes every guard's refusal of a question, so the Stop hook can send back one the chat dropped.
  askLedger(on, options)
  // Before the guards too: a refused ask or wrap_up must not mark the chat as waiting on the person.
  chatFacts(on, options)
  // Before the guards: a call it sends back with a skill hint never reaches them.
  skillRouter(on, options)
  router(on, options)
  gitGuard(on, options)
  killGuard(on, options)
  systemGuard(on, options)
  reads(on, options)
  searchGuard(on, options)
  deleteGuard(on, options)
  // After the git, kill and delete guards: a line they refuse is never saved for.
  snapshot(on, options)
  budgetGuard(on, options)
  secretGuard(on, options)
  generatedGuard(on, options)
  commentGuard(on, options)
  // Before ask-guard and the inbox: it reads the answer the dialog (or the inbox) returns.
  pushGuard(on, options)
  verifyGuard(on, options)
  // Also registers routes, leftovers, stale-links and answer-guard, the hooks that ride with its rule texts (after verify-guard:
  // the leftover list comes only once the check refusal has passed).
  gates(on, options)
  detach(on, options)
  cards(on, options)
  modes(on, options)
  reviewLoop(on, options)
  pace(on, options)
  // Also registers neighbours.ts first (after the write guards, so an edit they refuse gets no neighbour note).
  readBeforeEdit(on, options)
  paneGuard(on, options)
  // After the guards that name a real danger: a command both refuse is told its worse problem first.
  pathGuard(on, options)
  // Before the inbox: a refused question never becomes an inbox item.
  askGuard(on, options)
  // Last: it waits on the dialog beneath, so every guard above has already let the call through.
  inbox(on, options)
}
