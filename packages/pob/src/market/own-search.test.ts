// @layer unit. The run of a query of the caller's own: how far it reads, what a cut page leaves, and by whose numbers a slot of the Squire is weighed.
import { describe, expect, it } from 'vitest';
import { refusal } from './market.testkit.ts';
import { queryOfJson } from './own-query.ts';
import { createOwnSearch, type OwnSearch } from './own-search.ts';
import { page } from './slot.testkit.ts';
import { upgradeWorld, worn, type UpgradeWorld } from './upgrades.testkit.ts';

const searched = async (
  { parts, ask, upgradeRun }: UpgradeWorld,
  slot: string,
): Promise<OwnSearch> => {
  const own = queryOfJson({ type: 'Gold Ring' }, new Map());
  if (!own.ok) {
    throw new Error(own.error.message);
  }
  const done = await createOwnSearch(parts)(
    { build: ask.build, slot, own: own.value, hold: [] },
    { ...upgradeRun, report: () => undefined },
  );
  if (!done.ok) {
    throw new Error(done.error.message);
  }
  return done.value;
};

const ringWorld = (): UpgradeWorld => {
  const world = upgradeWorld([worn('Ring 1')]);
  world.market.search.standing(({ offset = 0 }) => page('ring', { offset, total: 400 }));
  return world;
};

describe('a search of the caller', () => {
  it('reads and measures the first 50 listings, each with a handle, for one search', async () => {
    const world = ringWorld();
    const { slots, shown } = await searched(world, 'Ring 1');

    expect(slots[0].looks.rows).toHaveLength(50);
    expect(shown.filter(({ handle }) => handle.ok)).toHaveLength(50);
    expect(world.market.search.asked().map(({ offset }) => offset)).toEqual([0, 10, 20, 30, 40]);
  });

  it('keeps what was measured when the bank refuses a later page, and names that page', async () => {
    const world = ringWorld();
    const wait = refusal('bank', { retryAfterS: 600 });
    world.market.search.standing(({ offset = 0 }) =>
      offset === 20 ? wait : page('ring', { offset, total: 400 }),
    );
    const { slots, ended } = await searched(world, 'Ring 1');

    expect(slots[0].looks.rows).toHaveLength(20);
    expect(slots[0].looks.leftOut).toEqual([
      { look: 'own', page: 3, why: { kind: 'refused', refusal: wait } },
    ]);
    expect(ended).toBeNull();
  });

  it('weighs a slot of the Squire by his numbers when no `by` is given', async () => {
    const world = upgradeWorld([worn('Squire Gloves')]);
    world.market.search.standing(() => page('gloves', { total: 1 }));

    expect((await searched(world, 'Squire Gloves')).bySquire).toBe('his-slot');
  });
});
