// @layer unit. The search over sets on made-up worlds where every combination can be counted: how near its answer is to the best one, and what a set may never be.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { ordinal } from '../../builds/build-id.ts';
import { chosenSets } from './choose.ts';
import { searchSets } from './search.ts';
import { priceOf, setKey, type ItemSet, type MeasuredSet } from './sets.ts';
import {
  allSets,
  floorWorld,
  item,
  madeWorld,
  randomWorld,
  type MadeWorld,
} from './sets.testkit.ts';

const BUDGET = DivineSchema.parse(3);
const LIMIT = 144;

const searched = async (
  world: MadeWorld,
  { limit = LIMIT, budget = BUDGET } = {},
): Promise<readonly MeasuredSet[]> =>
  searchSets({
    ...{
      slots: world.slots,
      margins: world.margins,
      caps: world.caps,
      budget,
      limit,
      measure: world.measure,
    },
    known: [[], ...world.slots.flat().map((one): ItemSet => [one])].map(world.valueOf),
  });

const bestOf = (sets: readonly MeasuredSet[]): MeasuredSet | undefined =>
  chosenSets(sets, { budget: BUDGET, top: 1 })[0]?.set;

const namesOf = (set: MeasuredSet | undefined): readonly string[] =>
  (set?.items ?? []).map(({ id }) => id).toSorted(ordinal);

describe('the search over sets', () => {
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))(
    'comes to the best of all 625 combinations in the random world %i',
    async (seed) => {
      const world = randomWorld(seed);
      const best = bestOf(allSets(world).map(world.valueOf))?.score;

      expect(bestOf(await searched(world))?.score).toBe(best);
      expect(world.asked().length).toBeLessThanOrEqual(LIMIT);
    },
  );

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))(
    'comes to the best of 15,625 sets that keep the damage where the greatest pools cost it, world %i',
    async (seed) => {
      const world = floorWorld(seed);
      const best = bestOf(allSets(world).map(world.valueOf));

      const found = bestOf(await searched(world));

      expect(found?.score).toBe(best?.score);
      expect(found?.margins[0]).toBeGreaterThanOrEqual(0);
      // It aims at sets that keep the damage: few of those it asked for do not.
      const lost = world.asked().filter((items) => world.valueOf(items).broken.length > 0);
      expect(lost.length).toBeLessThan(world.asked().length / 4);
    },
  );

  it('leaves the worn item in a slot of which every item breaks something', async () => {
    const world = madeWorld([
      [1, 2, 3].map((n) =>
        item('Gloves', `glove${String(n)}`, { score: 0.1 * n, effects: [-1], breaks: true }),
      ),
      ...['Boots', 'Belt', 'Helmet', 'Amulet', 'Ring 1'].map((slot) => [
        item(slot, slot, { divine: 0.5, score: 0.08 }),
      ]),
    ]);

    expect(namesOf(bestOf(await searched(world)))).toEqual([
      ...['Amulet', 'Belt', 'Boots', 'Helmet', 'Ring 1'],
    ]);
  });

  it('fills 16 slots where 2 of the 7 items of each break something', async () => {
    // The two that break gain most, so a search that does not see it takes one of them in nearly every slot.
    const slots = Array.from({ length: 16 }, (_, s) =>
      [0, 1, 2, 3, 4, 5, 6].map((i) =>
        item(`Slot ${String(s)}`, `s${String(s)}i${String(i)}`, {
          ...{ divine: 0.03 * (i + 1), score: 0.02 * (i + 1) },
          ...(i < 5 ? {} : { effects: [-1], breaks: true }),
        }),
      ),
    );

    const best = bestOf(await searched(madeWorld(slots), { limit: 24 }));

    expect((best?.score ?? 0) / (1.1 ** 16 - 1)).toBeGreaterThan(0.95);
  });

  it('repairs with one item what another one loses', async () => {
    const world = madeWorld([
      [item('Gloves', 'strong', { score: 0.5, effects: [-20], breaks: true })],
      [item('Boots', 'resistant', { score: -0.05, effects: [20] })],
    ]);

    expect(namesOf(bestOf(await searched(world)))).toEqual(['resistant', 'strong']);
  });

  it('finds two items that gain only together', async () => {
    const world = madeWorld(
      [
        [item('Gloves', 'one', { score: 0 }), item('Gloves', 'plain', { score: 0.1 })],
        [item('Boots', 'two', { score: 0 }), item('Boots', 'simple', { score: 0.1 })],
      ],
      { pairs: [{ ids: ['one', 'two'], more: 1 }] },
    );

    expect(namesOf(bestOf(await searched(world)))).toEqual(['one', 'two']);
  });

  it('asks for no set over the budget and for none with one listing twice', async () => {
    const twice = (slot: string) => item(slot, 'same', { divine: 1, score: 0.4 });
    const world = madeWorld([
      [twice('Ring 1'), item('Ring 1', 'a', { divine: 2, score: 0.35 })],
      [twice('Ring 2'), item('Ring 2', 'b', { divine: 2, score: 0.3 })],
      [item('Belt', 'c', { divine: 2, score: 0.3 })],
    ]);

    const sets = await searched(world);

    expect(world.asked().length).toBeGreaterThan(0);
    for (const items of world.asked()) {
      expect(priceOf(items)).toBeLessThanOrEqual(BUDGET);
      expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
    }
    expect(namesOf(bestOf(sets))).toEqual(['a', 'same']);
  });

  it('measures no set twice and none over the limit, and ends when the run is cut', async () => {
    const world = randomWorld(7);
    const few = await searched(world, { limit: 30 });
    expect(world.asked()).toHaveLength(30);
    expect(new Set(world.asked().map(setKey)).size).toBe(30);

    const cut = await searchSets({
      ...{ slots: world.slots, margins: world.margins, caps: [], budget: BUDGET, limit: LIMIT },
      known: [world.valueOf([])],
      measure: async (sets) => Promise.resolve(sets.slice(0, 2).map(world.valueOf)),
    });
    expect(few.length).toBeGreaterThan(cut.length);
    expect(cut).toHaveLength(3);
  });
});
