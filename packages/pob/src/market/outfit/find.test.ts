// @layer unit. The rounds of searches: each listing once over all of them, and what is told of a round that was not sent.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { madeSearch } from '../market.testkit.ts';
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
