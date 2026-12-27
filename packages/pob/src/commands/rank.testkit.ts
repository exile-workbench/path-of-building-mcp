// Test kit of `rank` over the bench of the commands: a world of three passives and one in which a candidate hangs.
// Test code only: nothing in the package imports it.
import type { Change } from '../engine/protocol.ts';
import type { Told } from './candidates.testkit.ts';
import { addedIdsOf, bench, twoSetsWorld, untilGone } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

type Taken = { readonly changes: readonly [{ readonly kind: 'passive'; readonly add: string }] };

export const take = (passive: string): Taken => ({ changes: [{ kind: 'passive', add: passive }] });

/** Heavy Buffer is best and breaks, Blood Rush is good, Constricting Command is refused by PoB. */
const told = (changes: readonly Change[]): Told => {
  const ids = addedIdsOf(changes);
  if (ids.includes(12)) {
    return { refused: { code: 'does-not-fit', message: 'no way leads to it' } };
  }
  return ids.includes(10)
    ? { outputs: { CombinedDPS: 3000, ColdResist: -60, MissingColdResist: 65 } }
    : { outputs: ids.includes(11) ? { CombinedDPS: 1300 } : {} };
};

export const world = (over: Partial<World> = {}): World => ({ ...twoSetsWorld(), told, ...over });

/** Every candidate after the first `free` hangs until its run ends. */
export const hanging = (free: number): Bench => {
  let seen = 0;
  return bench({
    world: world(),
    before: async (request, signal) => {
      await Promise.resolve();
      if (request.op !== 'try' || request.changes.length === 0) {
        return null;
      }
      seen += 1;
      return seen > free ? untilGone(signal) : null;
    },
  });
};
