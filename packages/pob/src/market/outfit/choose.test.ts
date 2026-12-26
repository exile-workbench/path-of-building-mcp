// @layer unit. Which measured sets are answered, and which items of a slot go into sets at all.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { fewOf } from './candidates.ts';
import { chosenSets } from './choose.ts';
import type { MeasuredSet } from './sets.ts';
import { item } from './sets.testkit.ts';

const set = (id: string, divine: number, score: number | null): MeasuredSet => ({
  ...{ items: [item('Belt', id, { divine })], score, margins: [], pools: [], broken: [] },
});

const chosen = (sets: readonly MeasuredSet[], top = 3): readonly string[] =>
  chosenSets(sets, { budget: DivineSchema.parse(3), top }).map(
    ({ role, set: { items } }) => `${role} ${items[0]?.id ?? ''}`,
  );

describe('the answered sets', () => {
  it('are the best, a clearly cheaper one that keeps most of the gain, then others on the front', () => {
    const sets = [
      set('dear', 2.9, 1),
      set('near', 2.5, 0.95),
      set('cheap', 1, 0.8),
      set('little', 0.1, 0.4),
      set('worse than cheap', 1.2, 0.7),
    ];

    expect(chosen(sets)).toEqual(['best dear', 'cheaper cheap', 'other near']);
    expect(chosen(sets, 5)).toEqual([
      ...['best dear', 'cheaper cheap', 'other near', 'other little'],
    ]);
  });

  it('are none that breaks something, costs too much, has no number or gains nothing', () => {
    expect(
      chosen([
        { ...set('breaks', 1, 2), broken: [{ what: 'fire', text: 'fire' }] },
        set('too dear', 3.1, 2),
        set('no number', 1, null),
        set('nothing', 1, 0),
      ]),
    ).toEqual([]);
  });

  it('name no cheaper one when none keeps most of the gain', () => {
    expect(chosen([set('dear', 3, 1), set('cheap', 1, 0.5)])).toEqual(['best dear', 'other cheap']);
  });
});

describe('the candidates of a slot', () => {
  it('stand over the range of prices, with those that break something alone and those that repair', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item('Belt', `n${String(i)}`, { divine: 0.1 * (i + 1), score: 0.01 * (i + 1) }),
    );
    const few = fewOf([
      ...many,
      item('Belt', 'breaks', { divine: 0.05, score: 0.05, breaks: true }),
      item('Belt', 'repairs', { divine: 0.5, score: -0.1, effects: [40] }),
    ]).map(({ id }) => id);

    expect(few).toHaveLength(7);
    expect(few).toEqual(expect.arrayContaining(['n0', 'n29', 'breaks', 'repairs']));
  });

  it('are each listing once', () => {
    const one = item('Belt', 'same');
    expect(fewOf([one, { ...one }])).toHaveLength(1);
  });
});
