// @layer unit. S42 R17, AC35: PoB's uniques of a slot, priced by the recorded poe.ninja pass or by hand, measured, and the two best looked up on the fake market.
import { DivineSchema, LeagueIdSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { ListRow } from '../engine/protocol.ts';
import { madeSearch, refusal } from './market.testkit.ts';
import { CALLER, capAt, ringPlan, slotWorld } from './slot.testkit.ts';
import type { ItemPrice } from './types.ts';
import { bestUniques, uniqueLookAsk, uniquePrices, type UniquePrices } from './uniques.ts';

const entry = (name: string): ListRow => ({
  name: `${name}, Gold Ring`,
  changes: [{ kind: 'item', slot: 'Ring 1', text: name, carry: [] }],
  marks: [],
});

const priced = (divine: number, listings: number): ItemPrice => ({
  ...{ kind: 'priced', divine: DivineSchema.parse(divine) },
  small: { amount: divine * 100, currency: 'exalted' },
  source: { kind: 'poe.ninja', listings, soldOn: 'trade-site' },
  ...{ certainty: { kind: 'sure' }, league: LeagueIdSchema.parse('Standard'), atMs: 0 },
  ...{ notSearched: [], warnings: [] },
});
const notListed = {
  ...{ kind: 'not-priced', code: 'not-listed', text: 'poe.ninja lists no such ring' },
} as const satisfies ItemPrice;

/** poe.ninja by the unique's name. One it does not hold has no price. */
const pricesOf =
  (known: Readonly<Record<string, ItemPrice>>): UniquePrices =>
  async (entries) =>
    Promise.resolve(
      new Map(
        entries.map(({ name }) => {
          const [own = ''] = name.split(', ');
          const price = known[own] ?? notListed;
          return [name, { name: own, base: 'Gold Ring', price, linesVary: false }];
        }),
      ),
    );

const GAINS = { Dear: 0.9, Best: 0.3, Good: 0.2, Fair: 0.1, Worse: -0.1 } as const;
const worth = (text: string) => ({
  gain: Object.entries(GAINS).find(([name]) => name === text)?.[1] ?? 0,
});

const value = <T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false }): T => {
  if (!result.ok) {
    throw new Error(`refused: ${JSON.stringify(result)}`);
  }
  return result.value;
};

describe('two uniques that beat the worn item', () => {
  it('are looked up and no third, with both counts', async () => {
    const { market, asker, engine, run } = slotWorld(worth);
    const plan = ringPlan();
    const found = value(
      await bestUniques(
        {
          entries: ['Dear', 'Fair', 'Best', 'Worse', 'Unlisted', 'Good'].map(entry),
          prices: pricesOf({
            ...{ Dear: priced(5.1, 2), Fair: priced(1, 40), Best: priced(5, 7) },
            ...{ Worse: priced(1, 9), Good: priced(2, 31) },
          }),
          measure: engine.measure,
          plan,
          must: [],
        },
        run.signal,
      ),
    );
    market.search.next(
      madeSearch({ game: 'poe2', queryId: 'q1', total: 3, listings: [] }),
      madeSearch({ game: 'poe2', queryId: 'q2', total: 0, listings: [] }),
    );
    const looks = ['unique-1', 'unique-2'] as const;
    const counts: unknown[] = [];
    for (const [i, unique] of found.best.entries()) {
      const ask = uniqueLookAsk(unique, looks[i] ?? 'unique-2', { plan, caller: CALLER });
      const answer = await asker.search(ask, run.signal);
      const { source } = unique.price;
      counts.push([
        unique.name,
        'total' in answer ? answer.total : answer,
        'listings' in source ? source.listings : null,
      ]);
    }

    expect(counts).toEqual([
      ['Best', 3, 7],
      ['Good', 0, 31],
    ]);
    expect(market.search.asked().map(({ query }) => query)).toMatchObject([
      { query: { name: 'Best', type: 'Gold Ring' }, sort: { price: 'asc' } },
      { query: { name: 'Good', type: 'Gold Ring' }, sort: { price: 'asc' } },
    ]);
    // The one above the cap and the one with no price never reached an engine.
    expect(engine.asked()).toEqual(['Fair', 'Best', 'Worse', 'Good']);
    expect(found.measured.map(({ name }) => name)).toEqual(['Best', 'Good', 'Fair', 'Worse']);
    expect(found.counts).toEqual({
      ...{ offered: 6, refused: 0, noPrice: 1, aboveCap: 1, beatWorn: 3 },
    });
  });
});

describe('a unique', () => {
  it('the character cannot wear is measured and not looked up, unless the caller said later', async () => {
    const missing = [{ what: 'level', need: 90, have: 80 }] as const;
    const { engine, run } = slotWorld(() => ({
      gain: 0.5,
      parts: { wearable: { ok: false, missing } },
    }));
    const ask = {
      entries: [entry('Best')],
      prices: pricesOf({ Best: priced(1, 7) }),
      measure: engine.measure,
      must: [],
    };

    const now = value(await bestUniques({ ...ask, plan: ringPlan() }, run.signal));
    const plan = ringPlan({ limits: { kind: 'later' } });
    const later = value(await bestUniques({ ...ask, plan }, run.signal));

    expect([now.best.length, now.measured.length]).toEqual([0, 1]);
    expect(later.best.map(({ name }) => name)).toEqual(['Best']);
  });

  it('of any price is measured when no cap is given', async () => {
    const { engine, run } = slotWorld(worth);
    const found = value(
      await bestUniques(
        {
          entries: [entry('Best')],
          prices: pricesOf({ Best: priced(900, 1) }),
          measure: engine.measure,
          plan: ringPlan({ cap: null }),
          must: [],
        },
        run.signal,
      ),
    );

    expect(found.best.map(({ name }) => name)).toEqual(['Best']);
  });

  it('PoB refused is counted, and with none left no engine is asked', async () => {
    const { engine, run } = slotWorld();
    const refused = { code: 'does-not-fit', message: 'it goes elsewhere' } as const;
    const found = value(
      await bestUniques(
        {
          entries: [{ name: 'Odd, Gold Ring', refused }, entry('Dear')],
          prices: pricesOf({ Dear: priced(6, 1) }),
          measure: engine.measure,
          plan: ringPlan({ cap: capAt(5) }),
          must: [],
        },
        run.signal,
      ),
    );

    expect(found).toMatchObject({ best: [], counts: { offered: 2, refused: 1, aboveCap: 1 } });
    expect(engine.asked()).toEqual([]);
  });
});

describe('the prices by name', () => {
  const belt = entry('x');
  const flask = { ...belt, name: "Olroth's Resolve, Ultimate Life Flask" };
  const accented = { ...belt, name: 'Odd, Mjolner, Gavel' };

  it('come from one poe.ninja call, under the names the game has, at no search', async () => {
    const { market, run } = slotWorld();
    market.names.standing(() => ({
      ok: true,
      names: [{ name: 'Odd, Mjölner', refName: 'Odd, Mjölner', kind: 'unique', bases: ['Gavel'] }],
    }));
    const entries = [flask, accented].flatMap((e) => ('refused' in e ? [] : [e]));

    const prices = await uniquePrices({ port: market.port, caller: CALLER })(entries, run.signal);

    expect(prices.get(flask.name)).toMatchObject({
      ...{ name: "Olroth's Resolve", base: 'Ultimate Life Flask' },
      price: { divine: 5, source: { listings: 472 } },
    });
    expect(prices.get(accented.name)).toMatchObject({
      ...{ name: 'Odd, Mjölner', base: 'Gavel', price: { code: 'not-listed' } },
    });
    expect(market.calls()).toMatchObject({ ninja: 1, search: 0, itemFilters: 0 });
  });

  it('say of a PoE2 unique alone that its lines vary: PoE1 has its price by its own text', async () => {
    const varies = async (game: 'poe1' | 'poe2') => {
      const { market, run } = slotWorld();
      const names = [
        { ...{ name: 'Mageblood', refName: 'Mageblood', bases: ['Belt'] }, linesVary: true },
      ] as const;
      market.names.standing(() => ({
        ok: true,
        names: names.map((each) => ({ ...each, kind: 'unique' })),
      }));
      const mageblood = { ...belt, name: 'Mageblood, Belt' };
      const entries = 'refused' in mageblood ? [] : [mageblood];
      const caller = { ...CALLER, game };
      const prices = await uniquePrices({ port: market.port, caller })(entries, run.signal);
      return prices.get('Mageblood, Belt')?.linesVary;
    };

    expect([await varies('poe1'), await varies('poe2')]).toEqual([false, true]);
  });

  it('that a door refused are named with its refusal', async () => {
    const { market, engine, run } = slotWorld();
    market.ninja.next(refusal('other'));

    const found = value(
      await bestUniques(
        {
          entries: [flask],
          prices: uniquePrices({ port: market.port, caller: CALLER }),
          measure: engine.measure,
          plan: ringPlan(),
          must: [],
        },
        run.signal,
      ),
    );

    expect(found).toMatchObject({
      ...{ best: [], counts: { noPrice: 1 }, pricesRefused: { text: 'archive unreachable' } },
    });
  });
});
