// Test kit of the hands of `compare`: two builds that differ in their weapons, each put on the other.
// Test code only: nothing in the package imports it.
import { changed, compared, loaded, wrongList, wrongPiece } from './compare.testkit.ts';
import type { Opened } from './pob.testkit.ts';

type Put = { readonly kind: 'item'; readonly slot: string; readonly text: string };

export const rare = (slot: string, base: string, line: string): Put => ({
  ...{ kind: 'item', slot, text: `Rarity: RARE\nMade ${base}\n${base}\n${line}` },
});
export const bowAndQuiver = (bow: string, quiver: string): readonly Put[] => [
  rare('Weapon 1', bow, 'Adds 100 to 200 Physical Damage'),
  rare('Weapon 2', quiver, '+80 to maximum Life'),
];
export const noOffHand = [{ kind: 'empty', slot: 'Weapon 2' }] as const;

type WeaponPair = {
  readonly corpus: string;
  /** The other weapons, a step a build: nothing here leans on the order inside one list. */
  readonly byHand: readonly (readonly object[])[];
};

type Way = {
  /** Each piece by the words before its colon, with why it was refused. */
  readonly told: Readonly<Record<string, string | null>>;
  /** What of both hands is not the other build, by `compare` and by the piece's own list in one call. */
  readonly wrong: readonly string[];
};

const wayFrom = async (
  pob: Opened,
  ends: { readonly id: string; readonly other: string; readonly corpus: string },
): Promise<Way> => {
  const { pieces } = await compared(pob, [ends.id, ends.other], {});
  const told: Record<string, string | null> = {};
  for (const { name, reason } of pieces) {
    told[name.slice(0, name.indexOf(':'))] = reason?.message ?? null;
  }
  const both = pieces.find(({ name }) => name.startsWith('Both hands'));
  return {
    told,
    wrong:
      both === undefined
        ? ['no piece of both hands']
        : [...(await wrongPiece(pob, ends, both)), ...(await wrongList(pob, ends, both))],
  };
};

/** The other weapons put on the corpus build, and the way back. */
export const bothWays = async (
  pob: Opened,
  { corpus, byHand }: WeaponPair,
): Promise<{ readonly there: Way; readonly back: Way }> => {
  const own = await loaded(pob, corpus);
  let other = own;
  for (const step of byHand) {
    other = await changed(pob, other, step);
  }
  return {
    there: await wayFrom(pob, { id: own, other, corpus }),
    back: await wayFrom(pob, { id: other, other: own, corpus }),
  };
};
