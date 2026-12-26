// Made-up slots with items that work on each other, for the tests of the search over sets: what a set is worth is a formula, so every combination can be counted. Test code only.
import { DivineSchema } from '@exile-workbench/contracts';
import fc from 'fast-check';
import type { ItemSet, MeasuredSet, MeasureSets, SetItem } from './sets.ts';

export const item = (
  slot: string,
  id: string,
  { divine = 1, ...more }: MadeItem = {},
): SetItem => ({
  ...{ slot, id, divine: DivineSchema.parse(divine) },
  ...{ score: 0.1, effects: [0], pools: [], breaks: false, ...more },
});

type MadeItem = {
  readonly divine?: number;
  readonly score?: number;
  readonly effects?: readonly number[];
  readonly breaks?: boolean;
  readonly pools?: readonly number[];
};

/** Two items that are worth another sum together. */
type Pair = { readonly ids: readonly [string, string]; readonly more: number };

export type MadeWorld = {
  readonly slots: readonly ItemSet[];
  readonly margins: readonly number[];
  /** The most the hit pool adds to a score. None = no figure has a limit. */
  readonly caps: readonly number[];
  /** What a set is by the formula: the items multiply, a pair adds its own, the margins add up. */
  readonly valueOf: (items: ItemSet) => MeasuredSet;
  readonly measure: MeasureSets;
  /** The keys of the sets that were asked for. */
  readonly asked: () => readonly ItemSet[];
};

export const madeWorld = (
  slots: readonly ItemSet[],
  {
    margins = [0],
    pairs = [],
  }: { readonly margins?: readonly number[]; readonly pairs?: readonly Pair[] } = {},
): MadeWorld => {
  const asked: ItemSet[] = [];
  const valueOf = (items: ItemSet): MeasuredSet => {
    const ids = items.map(({ id }) => id);
    const together = pairs
      .filter((pair) => pair.ids.every((id) => ids.includes(id)))
      .reduce((sum, { more }) => sum + more, 0);
    const left = margins.map((margin, i) =>
      items.reduce((sum, { effects }) => sum + (effects[i] ?? 0), margin),
    );
    return {
      items,
      score: items.reduce((all, { score }) => all * (1 + score), 1) - 1 + together,
      ...{ margins: left, pools: [] },
      broken: left.flatMap((margin, i) =>
        margin < 0 ? [{ what: `margin ${String(i)}`, text: `margin ${String(i)} is broken` }] : [],
      ),
    };
  };
  return {
    ...{ slots, margins, valueOf, caps: [] },
    measure: async (sets) => {
      asked.push(...sets);
      return Promise.resolve(sets.map(valueOf));
    },
    asked: () => [...asked],
  };
};

/** What an item does to the damage and to the hit pool, shares of them. */
type Figures = { readonly damage: number; readonly pool: number };

/** The default score, damage once and the pool half up to its double, with the damage held at 99%. */
const floorValue = ({
  damage,
  pool,
}: Figures): Pick<MeasuredSet, 'score' | 'margins' | 'pools'> => ({
  pools: [0.5 * pool],
  score: damage + 0.5 * Math.min(1, pool),
  margins: [0.01 + damage],
});

/** Six slots of four items, 15,625 sets: the item with the greatest pool of a slot costs damage, the others gain less of both. */
export const floorWorld = (seed: number): MadeWorld => {
  const rest = fc.record({
    divine: amount(0.1, 1),
    damage: amount(-0.02, 0.12),
    pool: amount(0, 0.3),
  });
  const brave = fc.record({
    divine: amount(0.1, 1),
    damage: amount(-0.3, -0.05),
    pool: amount(0.6, 2),
  });
  const [made = []] = fc.sample(
    fc.array(fc.tuple(brave, rest, rest, rest), { minLength: 6, maxLength: 6 }),
    { seed, numRuns: 1 },
  );
  const figures = new Map<string, Figures>();
  const slots = made.map((items, s) =>
    items.map(({ divine, ...own }, i) => {
      const id = `s${String(s)}i${String(i)}`;
      figures.set(id, own);
      const { score, margins, pools } = floorValue(own);
      return item(`Slot ${String(s)}`, id, {
        ...{
          divine,
          score: score ?? 0,
          pools,
          effects: [own.damage],
          breaks: (margins[0] ?? 0) < 0,
        },
      });
    }),
  );
  const asked: ItemSet[] = [];
  const valueOf = (items: ItemSet): MeasuredSet => {
    const all = items.flatMap(({ id }) => figures.get(id) ?? []);
    const { score, margins, pools } = floorValue({
      damage: all.reduce((product, { damage }) => product * (1 + damage), 1) - 1,
      pool: all.reduce((product, { pool }) => product * (1 + pool), 1) - 1,
    });
    const isLost = (margins[0] ?? 0) < 0;
    return {
      items,
      score,
      margins,
      pools,
      broken: isLost ? [{ what: 'damage', text: 'damage' }] : [],
    };
  };
  return {
    ...{ slots, margins: [0.01], caps: [0.5], valueOf, asked: () => [...asked] },
    measure: async (sets) => {
      asked.push(...sets);
      return Promise.resolve(sets.map(valueOf));
    },
  };
};

/** Every set of the world. */
export const allSets = ({ slots }: MadeWorld): readonly ItemSet[] =>
  slots.reduce<readonly ItemSet[]>(
    (sets, items) => sets.flatMap((set) => [set, ...items.map((one): ItemSet => [...set, one])]),
    [[]],
  );

const amount = (min: number, max: number): fc.Arbitrary<number> =>
  fc.integer({ min: Math.round(min * 1000), max: Math.round(max * 1000) }).map((n) => n / 1000);

/** Four slots of four items: 625 sets. Dear items gain more, and what gains more often costs a resistance. */
export const randomWorld = (seed: number): MadeWorld => {
  const one = fc.record({
    divine: amount(0.05, 2),
    luck: amount(-0.05, 0.25),
    fire: fc.integer({ min: -30, max: 20 }),
    cold: fc.integer({ min: -30, max: 20 }),
  });
  const world = fc.record({
    slots: fc.array(fc.array(one, { minLength: 4, maxLength: 4 }), { minLength: 4, maxLength: 4 }),
    margins: fc.tuple(fc.integer({ min: 0, max: 10 }), fc.integer({ min: 0, max: 10 })),
    pairs: fc.array(
      fc.record({
        a: fc.integer({ min: 0, max: 15 }),
        b: fc.integer({ min: 0, max: 15 }),
        more: amount(-0.2, 0.2),
      }),
      { minLength: 10, maxLength: 10 },
    ),
  });
  const [made] = fc.sample(world, { seed, numRuns: 1 });
  if (made === undefined) {
    throw new Error(`no world of the seed ${String(seed)}`);
  }
  const nameOf = (nth: number): string => `i${String(nth)}`;
  const slots = made.slots.map((items, s) =>
    items.map(({ divine, luck, fire, cold }, i) =>
      item(`Slot ${String(s)}`, nameOf(4 * s + i), {
        ...{ divine, score: 0.1 * divine + luck, effects: [fire, cold] },
        breaks: made.margins[0] + fire < 0 || made.margins[1] + cold < 0,
      }),
    ),
  );
  const pairs = made.pairs.map(({ a, b, more }) => ({
    ids: [nameOf(a), nameOf(b)] as const,
    more,
  }));
  return madeWorld(slots, { margins: made.margins, pairs });
};
