// The command `run`: a held run read again by its id, in the words of the command that started it, or ended for all who read it.
import { z } from 'zod';
import { checkConfigText } from './check-config-text.ts';
import { compareText } from './compare-text.ts';
import { command } from './command.ts';
import type { Call, Command } from './command.ts';
import { defenceRunText } from './defence-text.ts';
import { rowsArgument, waitArgument } from './held-run.ts';
import type { RunText } from './held-run.ts';
import { loadRunText } from './load-forms.ts';
import { outfitRunText } from './outfit.ts';
import { planRunText } from './plan.ts';
import { priceRunText } from './price.ts';
import { rankText } from './rank-text.ts';
import { upgradesRunText } from './upgrades.ts';
import { whyRunText } from './why-text.ts';

/** The words of each command that holds runs. A new one is a new row. */
const textsOf = (call: Call): ReadonlyMap<string, RunText> =>
  new Map([
    ['rank', rankText(call.items.idOf)],
    ['plan', planRunText],
    ['upgrades', upgradesRunText(call)],
    ['outfit', outfitRunText(call)],
    ['price', priceRunText(call)],
    ['check-config', checkConfigText],
    ['compare', compareText],
    ['defence', defenceRunText],
    ['load', loadRunText],
    ['why', whyRunText()],
  ]);

export const runCommand: Command = command({
  name: 'run',
  purpose:
    'Reads a run that did not end within its call: use it with the `run_id` an earlier answer gave. It waits as that call did and returns the same kind of answer, with more rows done. With `cancel` it ends the run for everyone and answers what was done. The newest 20 finished runs are kept, none over a restart.',
  args: z.strictObject({
    run_id: z.string().min(1).max(64).describe('The id of the run as the earlier answer names it'),
    rows: rowsArgument(),
    wait_s: waitArgument(),
    cancel: z
      .boolean()
      .optional()
      .describe('true = the run ends now, what it has not measured stays unmeasured'),
  }),
  run: async ({ run_id: id, rows, wait_s: waitS, cancel }, call) => {
    const found = await call.runs.read(id, {
      waitMs: waitS * 1000,
      signal: call.signal,
      cancel: cancel === true,
    });
    if (!found.ok) {
      return found;
    }
    const text = textsOf(call).get(found.value.command);
    if (text === undefined) {
      throw new Error(`no words for a run of ${found.value.command}`);
    }
    return text(found.value, { rows });
  },
});
