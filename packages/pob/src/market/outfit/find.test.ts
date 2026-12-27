// @layer unit. The rounds of searches: each listing once over all of them, and what is told of a round that was not sent.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { madeSearch } from '../market.testkit.ts';
import { page } from '../slot.testkit.ts';
import { openedOn, upgradeWorld, worn, type UpgradeWorld } from '../upgrades.testkit.ts';
import { SetMarket } from './find.ts';

const marketOn = async (
  world: UpgradeWorld,
  slots: readonly string[],
  startedMs = 0,
): Promise<SetMarket> =>
  new SetMarket({
    ...{ opened: await openedOn(world), budget: DivineSchema.parse(3), startedMs },
    places: slots.map((slot) => ({ slot, worn: worn(slot) })),
    report: () => undefined,
  });

const SAME = [
  { id: 'good', amount: 1, currency: 'divine', divine: 1 },
  { id: 'dear', amount: 3, currency: 'mirror', divine: null },
] as const;

const twoListings = (): UpgradeWorld => {
  const world = upgradeWorld([worn('Gloves')]);
  world.market.search.standing(() =>
    madeSearch({ game: 'poe2', queryId: 'q', total: 2, listings: SAME }),
  );
  return world;
};

describe('the searches of a set', () => {
  it('count a listing once that three rounds found, one with no comparable price too', async () => {
    const world = twoListings();
    const market = await marketOn(world, ['Gloves']);

    await market.run();

    expect(world.market.calls().search).toBeGreaterThanOrEqual(3);
    const [outcome] = market.outcomes(null);
    const looks = outcome?.kind === 'looked' ? outcome.looks : null;
    expect(looks?.rows.map(({ listing }) => listing.id)).toEqual(['good']);
    expect(looks?.notComparable.map(({ listing }) => listing.id)).toEqual(['dear']);
    expect(market.missed()).toEqual([]);
  });

  it('go above a higher floor where the site did not count to its end, with half of what is left', async () => {
    const slots = [
      ...['Gloves', 'Boots', 'Helmet', 'Belt', 'Amulet', 'Body Armour'],
      ...['Ring 1', 'Ring 2'],
    ];
    const world = upgradeWorld(slots.map((slot) => worn(slot)));
    let nth = 0;
    world.market.search.standing(() => {
      nth += 1;
      return page(`q${String(nth)}`, { total: 2000, sums: [nth] });
    });
    const market = await marketOn(world, slots);

    await market.run();

    // 16 searches for the two rounds before it, and 20 are left: a slot takes up to 4, and none starts once 10 are spent.
    const looks = market
      .outcomes(null)
      .flatMap((slot) => (slot.kind === 'looked' ? [slot.looks] : []));
    expect(looks.filter(({ raisedFloor }) => raisedFloor !== null)).toHaveLength(3);
    expect(looks.every(({ countedOut }) => countedOut)).toBe(true);
    // The searches for cheap items are raised last, and none is left for that.
    expect(world.market.calls().search).toBe(36);
    expect(market.missed().at(-1)).toEqual({
      ...{ what: 'the search above a higher floor', slots },
      why: 'all 36 searches one answer may send were sent',
    });
  });

  it('go above a higher floor at the end for cheap items too, while searches are left', async () => {
    const world = upgradeWorld([worn('Gloves')]);
    let nth = 0;
    world.market.search.standing(() => {
      nth += 1;
      return page(`q${String(nth)}`, { total: nth % 2 === 0 ? 600 : 2000, sums: [nth] });
    });
    const market = await marketOn(world, ['Gloves']);

    await market.run();

    const [outcome] = market.outcomes(null);
    expect(outcome?.kind === 'looked' ? outcome.looks.countedOut : null).toBe(false);
    expect(market.missed()).toEqual([]);
  });

  it('end in time to measure sets, and tell which rounds were not sent', async () => {
    const market = await marketOn(twoListings(), ['Gloves', 'Boots'], -540_001);

    await market.run();

    const why = 'the time that is left was kept to measure sets';
    expect(market.missed()).toEqual([
      { what: 'the search with the whole budget', slots: ['Gloves', 'Boots'], why },
      { what: 'the search for cheap items', slots: ['Gloves', 'Boots'], why },
      { what: 'the search for uniques', slots: ['Gloves', 'Boots'], why },
    ]);
  });

  it('name a slot they did not reach with the end of the run', async () => {
    const market = await marketOn(twoListings(), ['Gloves']);

    expect(JSON.stringify(market.outcomes('out of time'))).toContain('out of time');
  });
});
