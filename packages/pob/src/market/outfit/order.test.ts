// @layer unit. The order a set is bought in: no step breaks anything where such an order exists, and what holds only together is one step.
import { describe, expect, it } from 'vitest';
import { orderOf, type BuyOrder } from './order.ts';
import type { ItemSet, MeasuredSet } from './sets.ts';
import { item, madeWorld, type MadeWorld } from './sets.testkit.ts';

const orderIn = async (world: MadeWorld, limit = 60): Promise<BuyOrder> =>
  orderOf({
    ...{ set: world.valueOf(world.slots.flat()), measure: world.measure, limit },
    known: world.slots.flat().map((one) => world.valueOf([one])),
    isOk: ({ broken }) => broken.length === 0,
  });

const namesOf = ({ steps }: BuyOrder): readonly (readonly string[])[] =>
  steps.map(({ items }) => items.map(({ id }) => id));

const slots = (...items: ItemSet): readonly ItemSet[] => items.map((one) => [one]);

describe('the order of buying', () => {
  it('buys what repairs before what loses, though the other one gains more', async () => {
    const world = madeWorld(
      slots(
        item('Gloves', 'strong', { score: 0.5, effects: [-20] }),
        item('Boots', 'resistant', { score: 0, effects: [20] }),
        item('Belt', 'fine', { score: 0.2 }),
      ),
    );

    const order = await orderIn(world);

    expect(namesOf(order)).toEqual([['fine'], ['resistant'], ['strong']]);
    expect(order.steps.map(({ after }) => after.broken)).toEqual([[], [], []]);
    expect(order.steps.at(-1)?.after.score).toBeCloseTo(1.2 * 1.5 - 1);
  });

  it('goes back from a step that leads nowhere', async () => {
    // `bait` gains most and uses up the 10 that are spare: after it no single one holds. After `first` all do.
    const world = madeWorld(
      slots(
        item('Gloves', 'bait', { score: 0.9, effects: [-10, 0] }),
        item('Boots', 'first', { score: 0.1, effects: [-10, 10] }),
        item('Belt', 'second', { score: 0.1, effects: [20, -10] }),
      ),
      { margins: [10, 0] },
    );

    const order = await orderIn(world);

    expect(namesOf(order)).toEqual([['first'], ['second'], ['bait']]);
    expect(order.isProven).toBe(true);
  });

  it('names those that have to be changed together when no single step holds', async () => {
    const world = madeWorld(
      slots(
        item('Gloves', 'left', { score: 0.5, effects: [-20, 20] }),
        item('Boots', 'right', { score: 0.4, effects: [20, -20] }),
        item('Belt', 'free', { score: 0.1, effects: [0, 0] }),
      ),
      { margins: [0, 0] },
    );

    const order = await orderIn(world);

    expect(namesOf(order)).toEqual([['free'], ['left', 'right']]);
    expect(order.isProven).toBe(true);
  });

  it('says that not every order was measured when a step came back with no numbers', async () => {
    const world = madeWorld(
      slots(item('Gloves', 'one', { score: 0.3 }), item('Boots', 'two'), item('Belt', 'three')),
    );
    const order = await orderOf({
      ...{ set: world.valueOf(world.slots.flat()), known: [world.valueOf([])], limit: 60 },
      isOk: ({ broken }) => broken.length === 0,
      measure: async (sets) =>
        Promise.resolve(
          sets.map((items) => ({
            ...{ items, score: null, margins: [0], pools: [] },
            broken: [{ what: 'not-measured', text: 'over 60 s' }],
          })),
        ),
    });

    expect(namesOf(order)).toEqual([['one', 'two', 'three']]);
    expect(order.isProven).toBe(false);
  });

  it('says so too when it was the search over sets that got no numbers for a step', async () => {
    const [a, b, c] = [
      item('Gloves', 'a', { score: 0.3 }),
      item('Boots', 'b', { score: 0.2, effects: [-20], breaks: true }),
      item('Belt', 'c', { score: 0.1, effects: [20] }),
    ];
    const world = madeWorld(slots(a, b, c));
    const late: MeasuredSet = {
      ...{ items: [a, c], score: null, margins: [0], pools: [] },
      broken: [{ what: 'not-measured', text: 'over 60 s' }],
    };
    const order = await orderOf({
      ...{ set: world.valueOf([a, b, c]), limit: 60, measure: world.measure },
      known: [...[[], [a], [b]].map(world.valueOf), { ...late, items: [c] }, late],
      isOk: ({ broken }) => broken.length === 0,
    });

    expect(namesOf(order)).toEqual([['a'], ['b', 'c']]);
    expect(order.isProven).toBe(false);
  });

  it('says when its tries were used up before an order was found', async () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      item(`Slot ${String(i)}`, `i${String(i)}`, { score: 0.1, effects: [i === 5 ? 50 : -10] }),
    );

    const order = await orderIn(madeWorld(slots(...many), { margins: [20] }), 3);

    expect(order.isProven).toBe(false);
    expect(namesOf(order).flat()).toHaveLength(6);
  });
});
