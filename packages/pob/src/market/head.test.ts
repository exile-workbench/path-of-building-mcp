// @layer unit. What the head of a whole build says of the searches the site did not count to their end.
import { describe, expect, it } from 'vitest';
import { headLines } from './head.ts';
import { START_MS } from './listings/listings.testkit.ts';
import { page } from './slot.testkit.ts';
import { createUpgrades } from './upgrades.ts';
import { searchedFor, upgradeWorld, worn } from './upgrades.testkit.ts';

const PARTS = { site: 'https://trade.example', nowMs: START_MS } as const;
const CATEGORIES = ['armour.gloves', 'armour.boots'] as const;

const headOf = async (total: number): Promise<readonly string[]> => {
  const world = upgradeWorld(['Gloves', 'Boots', 'Belt'].map((slot) => worn(slot)));
  world.market.search.standing((ask) =>
    page('q', { total: CATEGORIES.some((each) => each === searchedFor(ask)) ? total : 5 }),
  );
  const { ask, parts, upgradeRun } = world;
  const answer = await createUpgrades(parts).all(ask, upgradeRun);
  return answer.ok ? headLines(answer.value, PARTS) : [];
};

describe('the slots of a whole build the site did not count to its end', () => {
  it('are named in one line, and those it counted are not', async () => {
    const said = 'better ones can be missing';

    expect((await headOf(2000)).filter((line) => line.includes(said))).toEqual([
      `The site counts no further than 2,000, and what it showed is not the best of all it has: ${said}. So for Gloves, Boots`,
    ]);
    expect((await headOf(1999)).join('\n')).not.toContain(said);
  });
});
