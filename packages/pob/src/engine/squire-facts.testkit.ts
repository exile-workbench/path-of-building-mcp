// Test kit of what the engine reads of a Squire: one with gear of his own who meets every need. Test code only: nothing in the package imports it.
import type { SquireFacts } from './squire-facts.ts';

export const HIS_FACTS: SquireFacts = {
  ...{ itemSetId: 2, itemSet: 'sq', skill: 'Sunder', disabled: null, read: [] },
  ...{ stronger: null, rage: null },
  level: 67,
  attributes: {
    str: { total: 610, from: { gem: 96, socketed: 50, gear: 17, rest: 447 } },
    dex: { total: 88, from: { gem: 48, socketed: 25, gear: 15, rest: 0 } },
    int: { total: 96, from: { gem: 96, socketed: 0, gear: 0, rest: 0 } },
  },
  unmet: [],
} as const;

/** The build gives him nothing: he has no set, or the one his gem names is the player's. */
export const NO_GEAR_FACTS: SquireFacts = {
  ...{ itemSetId: null, itemSet: null, skill: null, disabled: null, read: [] },
  ...{ stronger: null, rage: null },
  ...{ level: null, attributes: null, unmet: [] },
} as const;
