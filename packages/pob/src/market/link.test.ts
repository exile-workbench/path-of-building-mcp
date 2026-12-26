// @layer unit. S42 R26, AC13, AC47: which search a listing is linked to, the link itself, and the age of a search from the archive.
import { fakeClock } from '@exile-workbench/config/testing';
import { LeagueIdSchema, QueryIdSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { linkOf, lookLinkText, rowsWithLook } from './link.ts';
import { fakeMarket, madeSearch, recordedRates } from './market.testkit.ts';
import { weightQuery } from './random-site.testkit.ts';
import { SPEND_LIMITS, type LookId, type LookResult } from './types.ts';
import { createAsker } from './waits.ts';

const SITE = 'https://trade.example';

const asking = () => {
  const market = fakeMarket();
  const { clock } = fakeClock();
  const asker = createAsker({
    port: market.port,
    clock: { monoMs: clock.now, setTimer: clock.setTimer },
    limits: SPEND_LIMITS.slot,
    rates: recordedRates('poe2'),
    report: () => undefined,
  });
  const look = async (id: LookId): Promise<LookResult> => {
    const ask = {
      purpose: 'pob upgrades Ring 1',
      build: null,
      game: 'poe2',
      query: weightQuery(1),
    } as const;
    const answer = await asker.search({ ...ask, look: id }, new AbortController().signal);
    if ('kind' in answer) {
      throw new Error(`the look ended: ${answer.kind}`);
    }
    return answer;
  };
  return { market, asker, look };
};

const search = (queryId: string, ids: readonly string[], ageMinutes = 0) =>
  madeSearch({
    game: 'poe2',
    queryId,
    total: ids.length,
    ageMinutes,
    listings: ids.map((id) => ({ id, amount: 1, currency: 'divine', divine: 1 })),
  });

describe('links of three looks', () => {
  it('give each row the id of the look that found it first and none to an empty search', async () => {
    const { market, look } = asking();
    market.search.next(
      search('bestSum', ['a', 'b']),
      search('cheapest', ['b', 'c']),
      search('withoutNeeds', ['c', 'a', 'd']),
      search('unique', []),
    );
    const looks = [
      await look('best-sum'),
      await look('cheapest'),
      await look('without-needs'),
      await look('unique-1'),
    ];

    const rows = rowsWithLook(looks);

    expect(rows.map(({ listing, look: from }) => [listing.id, from.queryId])).toEqual([
      ['a', 'bestSum'],
      ['b', 'bestSum'],
      ['c', 'cheapest'],
      ['d', 'withoutNeeds'],
    ]);
    expect(looks.map((each) => lookLinkText(SITE, 'poe2', each))).toEqual([
      `${SITE}/trade2/search/poe2/Forbidden%20Rites/bestSum, searched just now`,
      `${SITE}/trade2/search/poe2/Forbidden%20Rites/cheapest, searched just now`,
      `${SITE}/trade2/search/poe2/Forbidden%20Rites/withoutNeeds, searched just now`,
      null,
    ]);
  });
});

describe('a look from the archive', () => {
  it('prints its age at 12 minutes and is searched again at 16', async () => {
    const { market, asker, look } = asking();
    const archived = { minutes: 12 };
    market.search.standing(({ maxAgeMinutes }) =>
      archived.minutes <= maxAgeMinutes
        ? search('old', ['a'], archived.minutes)
        : search('new', ['a']),
    );

    const replayed = await look('best-sum');
    expect(lookLinkText(SITE, 'poe2', replayed)).toMatch(/\/old, searched 12 minutes ago$/u);
    expect(asker.spend().searches).toBe(0);

    archived.minutes = 16;
    const fresh = await look('best-sum');
    expect(lookLinkText(SITE, 'poe2', fresh)).toMatch(/\/new, searched just now$/u);
    expect(asker.spend().searches).toBe(1);
  });
});

describe('a link', () => {
  it('of PoE1 has its own path, and a league or an id cannot leave it', () => {
    const league = LeagueIdSchema.parse('Hardcore Settlers #1');
    const queryId = QueryIdSchema.parse('a/../b?x');

    expect(linkOf(SITE, { game: 'poe1', league, queryId })).toBe(
      `${SITE}/trade/search/Hardcore%20Settlers%20%231/a%2F..%2Fb%3Fx`,
    );
  });
});
