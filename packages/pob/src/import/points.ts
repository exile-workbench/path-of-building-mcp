// The points a character spends, read from what PoB holds after its import (S45 D-S45-4, R6): the game took every one of them, so it has at least these.
import type { Game } from '@exile-workbench/contracts';

/** What `pointsSpare` in kinds-tree.lua counts the points of a build against when PoB's estimate is lower. */
export type PointsAtLeast = {
  /** Passives of the tree, without the ascendancy ones and the class start; a passive of one weapon set and one of the other are one point. */
  readonly tree: number;
  /** PoE2: the passives that count for weapon set 1 and for set 2. Absent in PoE1. */
  readonly weaponSets?: readonly [number, number];
};

/** Of a build or a request about one: absent for a build that is no character's. */
export type AtLeast = { readonly pointsAtLeast?: PointsAtLeast };

/** The parts of `BuildFacts` (engine/protocol.ts) it reads. Written out: the protocol names `PointsAtLeast`, so this file imports nothing of it. */
type Counted = {
  readonly identity: { readonly passives: number };
  readonly passives: { readonly allocated: readonly { readonly weaponSet: number | null }[] };
};

/** The tree as `PassiveSpec:CountAllocNodes` counts it, a passive of each weapon set paid once, as `pointsSpare` in kinds-tree.lua pays it. */
export const pointsAtLeastOf = (game: Game, { identity, passives }: Counted): PointsAtLeast => {
  if (game === 'poe1') {
    return { tree: identity.passives };
  }
  const inSet = (set: number): number =>
    passives.allocated.filter(({ weaponSet }) => weaponSet === set).length;
  const [one, two, three] = [inSet(1), inSet(2), inSet(3)];
  return {
    tree: identity.passives - (one + two + three) + Math.max(one, two, three),
    weaponSets: [one, two],
  };
};
