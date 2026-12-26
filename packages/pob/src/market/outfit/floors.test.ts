// @layer unit. The floors of a run without `by`: no figure of the default score falls, which the answer says beside the damage of the set.
import { describe, expect, it } from 'vitest';
import { nowIn, outfit, idsIn, textOf, valueIn, type Shop } from './outfit.testkit.ts';

/** In each slot the greatest pool costs damage, one is sound and one is sharp. */
const slotOf = (nth: number, sharp: number): Shop[string] => ({
  [`brave${String(nth)}`]: { divine: 0.5, gain: -0.15, pool: 1.5 },
  [`sound${String(nth)}`]: { divine: 0.6, gain: 0.02 * nth, pool: 0.25 },
  [`sharp${String(nth)}`]: { divine: 0.7, gain: sharp * nth, pool: 0 },
});
const shopOf = (sharp: number): Shop => ({
  'armour.gloves': slotOf(1, sharp),
  'armour.boots': slotOf(2, sharp),
  'accessory.belt': slotOf(3, sharp),
});

/** Every combination by the rule itself: damage once, the pool half and up to its double, the damage at 99% at least. */
const exactBest = (shop: Shop, budget: number): string => {
  const sets = Object.values(shop).reduce<readonly (readonly string[])[]>(
    (all, items) => all.flatMap((set) => [set, ...Object.keys(items).map((id) => [...set, id])]),
    [[]],
  );
  const made = new Map(Object.values(shop).flatMap((items) => Object.entries(items)));
  const worth = sets.map((ids) => {
    const items = ids.flatMap((id) => made.get(id) ?? []);
    const damage = items.reduce((all, { gain }) => all * (1 + gain), 1) - 1;
    const pool = items.reduce((all, { pool: own = 0 }) => all * (1 + own), 1) - 1;
    const price = items.reduce((sum, { divine }) => sum + divine, 0);
    const holds = damage >= -0.01 && pool >= -0.01 && price <= budget;
    return { ids, score: holds ? damage + 0.5 * Math.min(1, pool) : -Infinity };
  });
  return worth.toSorted((a, b) => b.score - a.score)[0]?.ids.join(', ') ?? '';
};

describe('the floors of the default score', () => {
  it.each([
    ['three sound ones', 0.05, 'sound1, sound2, sound3'],
    ['a brave one that two sharp ones pay for', 0.1, 'brave1, sharp2, sharp3'],
  ])(
    'keep the damage in every set, the best of all combinations being %s',
    async (_, sharp, best) => {
      const shop = shopOf(sharp);
      expect(exactBest(shop, 3)).toBe(best);
      const value = valueIn((await outfit({ shop })).answer);

      expect(idsIn(value)[0]).toBe(`best: ${best}`);
      expect(value.floors.map(({ stat }) => stat)).toEqual(['CombinedDPS', 'TotalEHP']);
      const shares = value.sets.flatMap(({ row }) => row.columns.map(({ relative }) => relative));
      expect(shares.length).toBeGreaterThan(0);
      expect(shares.filter((share) => typeof share !== 'number' || share < -0.01)).toEqual([]);
    },
  );

  it('stand in the answer with the two ways to change them, and the damage stands in its first line', async () => {
    const value = valueIn((await outfit({ shop: shopOf(0.05) })).answer);
    const [first = '', second = ''] = textOf(value).split('\n');

    expect(first).toMatch(
      /^The best set measured for .*, \+[\d.]+% by the score, damage \+[\d.]+%, and it breaks/u,
    );
    expect(second).toMatch(
      /^Kept without being asked, at most 1% less of each figure of the score and of each hit pool: CombinedDPS at least [\d,.]+; TotalEHP at least [\d,.]+\. /u,
    );
    expect(second).toContain('`hold` with a lower `least` for the same stat');
    expect(second).toContain('`by`');
  });

  it('let a loss under 1% pass', async () => {
    const shop = {
      'armour.gloves': {
        near: { divine: 1, gain: -0.009, pool: 0.5 },
        over: { divine: 1, gain: -0.011, pool: 0.9 },
      },
    };

    const value = valueIn((await outfit({ shop, ask: { slots: ['Gloves'] } })).answer);

    expect(idsIn(value)).toEqual(['best: near']);
  });

  it('give way to a floor of the caller for the same stat', async () => {
    const hold = [{ stat: 'CombinedDPS', least: 0.8 * nowIn('CombinedDPS') }];

    const value = valueIn(
      (await outfit({ shop: shopOf(0.05), ask: { hold, slots: ['Gloves'] } })).answer,
    );

    expect(idsIn(value)[0]).toBe('best: brave1');
    expect(value.floors.map(({ stat }) => stat)).toEqual(['TotalEHP']);
  });

  it('are none with `by`, and the first line says that the set lowers the damage', async () => {
    const by = [
      { stat: 'damage', weight: 1 },
      { stat: 'TotalEHP', weight: 0.5 },
    ];

    const value = valueIn(
      (await outfit({ shop: shopOf(0.05), ask: { by, slots: ['Gloves'] } })).answer,
    );

    expect(idsIn(value)[0]).toBe('best: brave1');
    expect(value.floors).toEqual([]);
    expect(textOf(value)).toMatch(
      /^The best set .* \+60% by the score, damage -15%, so it lowers the damage, and it breaks/u,
    );
    expect(textOf(value)).not.toContain('at most 1% less');
  });
});

describe('the floors in another state of the build', () => {
  const alsoIn = [
    {
      name: 'bannerPlanted = false',
      changes: [{ kind: 'config', option: 'bannerPlanted', value: false }],
    },
  ] as const;
  const lines = async (there: number, onReport?: (first: string) => void) => {
    // In the state the build has half its damage, and the gloves there are worth `there`.
    const shop = {
      'armour.gloves': {
        one: { divine: 1, gain: 0.3, there },
        two: { divine: 2, gain: 0.4, there },
      },
    };
    const hold = [{ stat: 'CombinedDPS', least: 0.999 * nowIn('CombinedDPS') }];
    const { answer } = await outfit({
      ...{ shop, weaker: 0.5, ask: { slots: ['Gloves'], hold, alsoIn } },
      onReport: (soFar) => {
        onReport?.(textOf(soFar).split('\n')[0] ?? '');
      },
    });
    return { value: valueIn(answer), text: textOf(valueIn(answer)) };
  };

  it('are judged by what the build has there, which the answer says', async () => {
    const { value, text } = await lines(-0.0005);

    expect(idsIn(value)[0]).toBe('best: two');
    expect(text).toMatch(
      /In bannerPlanted = false the build itself is under a floor, so there the set is held to at least 99% of what the build has there: CombinedDPS at least [\d,.]+ \(asked [\d,.]+, the build has [\d,.]+\)/u,
    );
  });

  it('refuse every set in the first line with the most frequent reason, never as not measured yet', async () => {
    const first: string[] = [];
    const { value, text } = await lines(-0.2, (line) => first.push(line));

    expect(value.sets).toEqual([]);
    expect(text).toMatch(
      /^No set for at most 3 divine: 2 of 2 sets break in bannerPlanted = false: CombinedDPS under [\d,.]+\n/u,
    );
    expect(text).toContain(
      'Sets measured in these states too, of which none held: bannerPlanted = false (2 measurements)',
    );
    expect(first.some((line) => line.includes('not measured in the other states yet'))).toBe(true);
  });
});
