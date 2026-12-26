// What the build would lose with the slot blank and the worn item gives today (S42 R8): the minimums of a query.
import type { Outputs } from '../../engine/protocol.ts';
import type { Need } from '../types.ts';

/** The worn item and the build with it. */
export type WornSide = {
  /** PoB's slot name, for example 'Weapon 1 Swap'. */
  readonly slot: string;
  /** The build as it is. */
  readonly outputs: Outputs;
  /** The weapon's own damage per second, null when it is no weapon. */
  readonly weaponDps: number | null;
};

export type MainSkillSide = {
  /** The slots of the weapons the main skill hits with, of its own weapon set only. Empty for a spell. */
  readonly hitsWith: readonly string[];
  /** PoE1: the linked sockets its group takes in the worn item. Null in PoE2, and when the group sits elsewhere. */
  readonly links: number | null;
};

const ELEMENTS = ['fire', 'cold', 'lightning', 'chaos'] as const;
const POB_NAME = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' } as const;

// PoB always computes these, so a name that is absent is a fault of ours, and 0 in its place would drop the need unsaid.
const numberOf = (outputs: Outputs, name: string): number => {
  const value = outputs.get(name);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`the outputs hold no number for ${name}`);
  }
  return value;
};

const resistanceNeeds = (blank: Outputs, worn: Outputs): readonly Need[] => {
  const immune = blank.get('ChaosInoculation') === true;
  return ELEMENTS.filter((element) => !(element === 'chaos' && immune)).flatMap((element) => {
    const name = POB_NAME[element];
    const gap = numberOf(blank, `Missing${name}Resist`);
    // The totals stand past the cap too: the capped value hides what the item gives.
    const total = `${name}ResistTotal`;
    const min = Math.min(gap, numberOf(worn, total) - numberOf(blank, total));
    return min > 0 ? [{ kind: 'resistance', element, min }] : [];
  });
};

/**
 * The needs of a slot. `blank` is the build measured with the blank item in it, `worn` null for an empty slot, which
 * gives nothing today.
 */
export const needsOf = (
  blank: Outputs,
  worn: WornSide | null,
  main: MainSkillSide,
): readonly Need[] => {
  if (worn === null) {
    return [];
  }
  const dps = main.hitsWith.includes(worn.slot) ? (worn.weaponDps ?? 0) : 0;
  const links = main.links ?? 0;
  return [
    ...resistanceNeeds(blank, worn.outputs),
    ...(dps > 0 ? [{ kind: 'weapon-dps', min: dps } as const] : []),
    // One socket has no link to ask for.
    ...(links > 1 ? [{ kind: 'links', min: links } as const] : []),
  ];
};
