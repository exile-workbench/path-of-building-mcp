// @layer unit. S42 R1, R3: the fake market plays the recorded answers, counts each door, refuses by every kind, holds an answer, honours the signal; and the states the market's types refuse.
import { flush } from '@exile-workbench/config/testing';
import { AgentSearchRequestSchema } from '@exile-workbench/contracts';
import type { AgentSearchRequest } from '@exile-workbench/contracts';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import {
  fakeMarket,
  madeSearch,
  recordedPrice,
  recordedSearch,
  refusal,
} from './market.testkit.ts';
import type { MarketPort, MarketRefusal, PriceForm, SearchAsk } from './port.ts';
import { weightQuery } from './random-site.testkit.ts';
import { SPEND_LIMITS } from './types.ts';
import type {
  ItemPrice,
  ListingPrice,
  MustLine,
  SlotPlan,
  TradeQuery,
  UnfinishedWeights,
} from './types.ts';

const live = (): AbortSignal => new AbortController().signal;
const CALLER = { purpose: 'pob upgrades Ring 1', build: 'b0123456789ab', game: 'poe2' } as const;
const SEARCH: SearchAsk = { ...CALLER, query: weightQuery(1), maxAgeMinutes: 15 } as const;
const PRICE = {
  ...CALLER,
  maxAgeMinutes: 60,
  maxSearches: 5,
  form: { kind: 'text', itemText: 'a ring' },
} as const;
const RING = equippedItem({
  slot: 'Ring 1',
  name: 'Rune Loop',
  base: 'Opal Ring',
  lines: [
    { text: '+40 to maximum Life', section: 'explicit', understood: true },
    { text: 'a line nobody maps', section: 'explicit', understood: false },
  ],
});

/** One call of every function of the port. */
const askAll = async (port: MarketPort, signal: AbortSignal) =>
  Promise.all([
    port.search(SEARCH, signal),
    port.price(PRICE, signal),
    port.rates(CALLER, signal),
    port.ninja({ ...CALLER, items: [{ key: 'a', kind: 'unique', name: 'No One' }] }, signal),
    port.itemFilters(
      {
        ...CALLER,
        rarity: 'rare',
        mods: {
          explicit: [
            ['+40 to maximum Life'],
            ['Desecrated Prefix'],
            ['Your Spells are cast by a friendly ghost'],
          ],
        },
      },
      signal,
    ),
    port.itemCopy({ game: 'poe2', item: RING, name: 'n', base: 'b', leaveOut: [] }, signal),
    port.names({ game: 'poe2' }, signal),
  ]);

describe('the recorded answers', () => {
  it('stand at every function of the port, and each call is counted at its own door', async () => {
    const market = fakeMarket();

    const answers = await askAll(market.port, live());
    await market.port.search({ ...SEARCH, game: 'poe1' }, live());

    expect(answers.map((a) => a.ok)).toEqual([true, true, true, true, true, true, true]);
    expect(market.calls()).toEqual({
      search: 2,
      price: 1,
      rates: 1,
      ninja: 1,
      itemFilters: 1,
      itemCopy: 1,
      names: 1,
    });
    expect(market.search.asked()).toEqual([SEARCH, { ...SEARCH, game: 'poe1' }]);
  });

  it('are the ones of the game that is asked', async () => {
    const { port } = fakeMarket();

    const leagues = await Promise.all(
      (['poe1', 'poe2'] as const).flatMap((game) => [
        port.search({ ...SEARCH, game }, live()),
        port.price({ ...PRICE, game }, live()),
        port.rates({ ...CALLER, game }, live()),
        port.ninja({ ...CALLER, game, items: [{ key: 'a', kind: 'unique' }] }, live()),
      ]),
    );

    expect(leagues.map((a) => (a.ok ? a.league : a.text))).toEqual([
      ...Array.from({ length: 4 }, () => 'Allflame'),
      ...Array.from({ length: 4 }, () => 'Forbidden Rites'),
    ]);
  });

  it('give a poe.ninja price by the item that was asked, under its key, and none to an unknown one', async () => {
    const { port } = fakeMarket();
    const items = [
      { key: 'mine', kind: 'unique', name: 'No One' },
      { key: 'flask', kind: 'unique', name: "Olroth's Resolve", baseType: 'Ultimate Life Flask' },
    ] as const;

    const answer = await port.ninja({ ...CALLER, items }, live());

    expect(answer.ok && answer.prices.map((p) => [p.key, p.match, p.divine])).toEqual([
      ['mine', 'none', null],
      ['flask', 'exact', 5],
    ]);
  });

  it('end in an empty page past the last id, and a page nobody recorded is an error, never a made one', async () => {
    const { port } = fakeMarket();

    const past = await port.search({ ...SEARCH, offset: 10 }, live());

    expect(past).toMatchObject({ offset: 10, listings: [], spend: { searches: 0, fetches: 0 } });
    await expect(port.search({ ...SEARCH, offset: 1 }, live())).rejects.toThrow(
      'no poe2 page is recorded at offset 1',
    );
  });

  it('leave a copy without the lines that are named, under the names that are given', async () => {
    const { port } = fakeMarket();

    const copy = await port.itemCopy(
      { game: 'poe2', item: RING, name: 'N', base: 'B', leaveOut: ['a line nobody maps'] },
      live(),
    );

    expect(copy).toEqual({ ok: true, text: 'N\nB\n+40 to maximum Life' });
  });
});

describe('the answers of a test', () => {
  it('are played once each in their order, then the standing one, which a test can replace', async () => {
    const { port, search } = fakeMarket();
    const partial = recordedSearch('partialResponse');
    search.next(refusal('bank', { retryAfterS: 20 }), partial);

    const played = [
      await port.search(SEARCH, live()),
      await port.search(SEARCH, live()),
      await port.search(SEARCH, live()),
    ];
    search.standing(({ offset = 0 }) => ({ ...partial, offset }));
    const replaced = await port.search({ ...SEARCH, offset: 7 }, live());

    expect(played).toEqual([
      refusal('bank', { retryAfterS: 20 }),
      partial,
      recordedSearch('poe2Response'),
    ]);
    expect(replaced).toEqual({ ...partial, offset: 7 });
  });

  it('refuse by every kind: the bank with its wait, a part that is off and no league with none', async () => {
    const { port, price } = fakeMarket();
    const kinds = ['part-off', 'bank', 'ggg', 'no-league', 'other'] as const;
    const spend = { searches: 1, fetches: 0 };
    price.next(...kinds.map((kind) => refusal(kind, { spend })));

    const answers = await Promise.all(kinds.map(async () => port.price(PRICE, live())));

    expect(answers.map((a) => !a.ok && [a.kind, a.text, a.retryAfterS, a.spend])).toEqual([
      ['part-off', "the daemon's part trade is off", null, spend],
      ['bank', 'the bank says wait 120 seconds', 120, spend],
      ['ggg', 'GGG refused', null, spend],
      ['no-league', 'no league is set', null, spend],
      ['other', 'archive unreachable', null, spend],
    ]);
  });

  it('can be a made page: its own prices and count, a later page for one fetch, an old one for nothing', () => {
    const page = {
      game: 'poe2',
      queryId: 'q1',
      total: 10_000,
      listings: [{ id: 'a1', amount: 3, currency: 'vaal', divine: null }],
    } as const;

    const [fresh, later, old] = [
      madeSearch(page),
      madeSearch({ ...page, offset: 10 }),
      madeSearch({ ...page, ageMinutes: 12 }),
    ];

    expect(fresh).toMatchObject({ queryId: 'q1', total: 10_000, idsAvailable: 100, cached: false });
    expect(fresh.listings.map((l) => [l.id, l.item['id'], l.price, l.divine])).toEqual([
      ['a1', 'a1', { amount: 3, currency: 'vaal' }, null],
    ]);
    expect([fresh, later, old].map((a) => [a.offset, a.ageMinutes, a.spend])).toEqual([
      [0, 0, { searches: 1, fetches: 1 }],
      [10, 0, { searches: 0, fetches: 1 }],
      [0, 12, { searches: 0, fetches: 0 }],
    ]);
  });

  it('hold the recorded archive price of both games', () => {
    const [poe1, poe2] = [recordedPrice('poe1', 'replay'), recordedPrice('poe2', 'replayed')];

    expect([poe1, poe2].map((a) => [a.cached, a.ageMinutes > 0, 'game' in a])).toEqual([
      [true, true, false],
      [true, true, true],
    ]);
  });
});

describe('a held door', () => {
  it('answers nobody until the test lets go, the longest waiting first, then is open again', async () => {
    const { port, search } = fakeMarket();
    const door = search.hold();
    const done: string[] = [];
    const ask = async (name: string): Promise<void> => {
      await port.search(SEARCH, live());
      done.push(name);
    };
    const asks = [ask('first'), ask('second'), ask('third')];

    await flush();
    expect([door.waiting(), done]).toEqual([3, []]);
    door.letGo();
    await flush();
    expect([door.waiting(), done]).toEqual([2, ['first']]);
    door.open();
    await Promise.all([...asks, ask('fourth')]);
    expect(door.waiting()).toBe(0);
    expect(new Set(done)).toEqual(new Set(['first', 'second', 'third', 'fourth']));
  });

  it('lets an aborted call go with the reason of its signal and keeps the others', async () => {
    const { port, search } = fakeMarket();
    const door = search.hold();
    const caller = new AbortController();
    const cancelled = port.search(SEARCH, caller.signal);
    const kept = port.search(SEARCH, live());

    caller.abort(new Error('cancelled by the caller'));

    await expect(cancelled).rejects.toThrow('cancelled by the caller');
    expect(door.waiting()).toBe(1);
    door.letGo();
    await expect(kept).resolves.toMatchObject({ ok: true });
  });

  it('is not needed for a signal that was aborted before the call: every function rejects and counts it', async () => {
    const market = fakeMarket();
    const gone = AbortSignal.abort(new Error('gone'));

    await expect(askAll(market.port, gone)).rejects.toThrow('gone');
    expect(Object.values(market.calls())).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});

describe('the types of the market', () => {
  it('make a query the search door takes as it is', () => {
    expectTypeOf<SearchAsk>().toExtend<AgentSearchRequest>();

    expect(AgentSearchRequestSchema.safeParse(SEARCH).success).toBe(true);
  });

  it('refuse what must not be built, and hold the limits of spend the spec names', () => {
    // A call with no build said, and a listing to price with no id to leave out.
    expectTypeOf<Omit<SearchAsk, 'build'>>().not.toExtend<SearchAsk>();
    expectTypeOf<{ kind: 'listing'; item: Record<string, unknown> }>().not.toExtend<PriceForm>();
    // A bank that names no wait, and a part that is off with one.
    expectTypeOf<
      Omit<MarketRefusal, 'kind' | 'retryAfterS'> & { kind: 'bank'; retryAfterS: null }
    >().not.toExtend<MarketRefusal>();
    expectTypeOf<
      Omit<MarketRefusal, 'kind' | 'retryAfterS'> & { kind: 'part-off'; retryAfterS: number }
    >().not.toExtend<MarketRefusal>();
    // A plan from half a list of weights, and a must line with no filter.
    expectTypeOf<UnfinishedWeights>().not.toExtend<SlotPlan['weights']>();
    expectTypeOf<{ text: string; filters: [] }>().not.toExtend<MustLine>();
    // A sort by the weighted sum with no sum in the query.
    expectTypeOf<{
      query: Omit<Extract<TradeQuery, { query: { stats: unknown } }>['query'], 'stats'> & {
        name: string;
        type: string;
      };
      sort: Readonly<Record<'statgroup.0', 'desc'>>;
    }>().not.toExtend<TradeQuery>();
    // A price not comparable has no divine to read, and an item not priced no number.
    expectTypeOf<Extract<ListingPrice, { kind: 'not-comparable' }>>().not.toHaveProperty('divine');
    expectTypeOf<Extract<ItemPrice, { kind: 'not-priced' }>>().not.toHaveProperty('divine');
    expectTypeOf<
      Omit<Extract<ItemPrice, { kind: 'priced' }>, 'source'>
    >().not.toExtend<ItemPrice>();

    // D-S42-5, the numbers of the spec.
    const limits = Object.entries(SPEND_LIMITS);
    expect(limits.map(([name, { searches, fetches }]) => [name, searches, fetches])).toEqual([
      ['slot', 6, 9],
      ['build', 16, 20],
      ['item', 6, null],
      ['price', 60, null],
    ]);
  });
});
