// @layer unit. The looks of one slot over the fake market, the real asker and the real measuring.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { createSlotSearch } from './looks.ts';
import type { ReadItem, SlotSearchParts } from './slot-looks.ts';
import { madeSearch, refusal } from './market.testkit.ts';
import {
  callsOf,
  idsOf,
  looked,
  page,
  partsOf,
  ringPlan,
  rising,
  rowIds,
  slotWorld,
  twoUniques,
  type SlotWorld,
} from './slot.testkit.ts';
import { addSpend, NOTHING_SPENT } from './spend.ts';

describe('a first page above the cap', () => {
  it('is answered from the cheapest look', async () => {
    const world = slotWorld(() => ({ gain: 0.1 }));
    world.market.search.next(
      ...[0, 10, 20].map((offset) => page('dear', { total: 100, offset, divine: 5.4 })),
      page('cheap', { divine: 2 }),
      page('cheap', { offset: 10, divine: 3 }),
    );

    const result = await looked(partsOf(world, { top: 10 }));

    // Look 1 reads its 3 pages: a page all above the cap ends it not.
    expect(callsOf(world)).toEqual([
      ...['sum floor 10 needs cap at 0', 'sum floor 10 needs cap at 10'],
      ...['sum floor 10 needs cap at 20', 'price floor 10 needs cap at 0'],
      'price floor 10 needs cap at 10',
    ]);
    expect(rowIds(result)).toEqual(idsOf('cheap', 0, 20));
    expect(new Set(result.rows.map(({ look }) => look))).toEqual(new Set(['cheapest']));
    expect(result.aboveCap).toBe(30);
    expect(result.looks[0]?.listings).toHaveLength(30);
  });
});

describe('fewer than 10 listings', () => {
  it('loosen in order and name the filter with both counts', async () => {
    const world = slotWorld();
    world.market.search.next(
      page('q1', { total: 2 }),
      page('q2', { total: 4 }),
      page('q3', { total: 250, ids: [] }),
    );

    const result = await looked(partsOf(world));

    // Look 1 fetched all it found, so look 2 is not sent.
    expect(callsOf(world)).toEqual([
      'sum floor 10 needs cap at 0',
      'sum floor 10 cap at 0',
      'sum floor 10 at 99',
    ]);
    expect(result.loosened).toEqual([
      { filter: 'needs', aboveRaisedFloor: false, withIt: 2, withoutIt: 4 },
      { filter: 'cap', aboveRaisedFloor: false, withIt: 4, withoutIt: 250 },
    ]);
    expect(result.untried).toEqual(['level', 'attributes']);
    expect(rowIds(result)).toEqual([...idsOf('q1', 0, 2), ...idsOf('q2', 0, 4)]);
  });

  it('that become enough without the needs leave the cap alone and name nothing untried', async () => {
    const world = slotWorld();
    world.market.search.next(page('q1', { total: 0 }), page('q2', { total: 12 }));

    const result = await looked(partsOf(world));

    expect(result.loosened).toEqual([
      { filter: 'needs', aboveRaisedFloor: false, withIt: 0, withoutIt: 12 },
    ]);
    expect(result.untried).toEqual([]);
    expect(callsOf(world)).not.toContain('sum floor 10 at 99');
  });

  it('with no need to loosen go to the cap, with neither to nothing', async () => {
    const capOnly = slotWorld();
    capOnly.market.search.standing(() => page('q1', { total: 3 }));
    const neither = slotWorld();
    neither.market.search.standing(() => page('q1', { total: 3 }));

    const first = await looked(partsOf(capOnly, { plan: ringPlan({ needs: [] }) }));
    const must = [
      { text: 'life', filters: [{ id: 'explicit.stat_1', value: { min: 1 } }] },
    ] as const;
    const plan = ringPlan({ needs: [], cap: null, must });
    const second = await looked(partsOf(neither, { plan }));

    expect(callsOf(capOnly)).toEqual(['sum floor 10 cap at 0', 'sum floor 10 at 99']);
    expect(first.loosened).toEqual([
      { filter: 'cap', aboveRaisedFloor: false, withIt: 3, withoutIt: 3 },
    ]);
    expect(callsOf(neither)).toEqual(['sum floor 10 at 0']);
    expect([second.loosened, second.untried]).toEqual([[], ['must', 'level', 'attributes']]);
  });
});

describe('a search the site does not count to its end', () => {
  const clipped = { total: 2000 } as const;

  it('is sent again with the smallest sum of its first page, and both pages are measured', async () => {
    const world = rising();
    world.market.search.next(
      page('q1', { ...clipped, sums: [90, 70, 50] }),
      page('q2', { total: 11, sums: [120, 95] }),
    );

    const result = await looked(partsOf(world));

    expect(callsOf(world).slice(0, 3)).toEqual([
      ...['sum floor 10 needs cap at 0', 'sum floor 50 needs cap at 0'],
      'sum floor 50 needs cap at 10',
    ]);
    expect(rowIds(result).slice(0, 20)).toEqual([...idsOf('q1'), ...idsOf('q2')]);
    expect(result).toMatchObject({ raisedFloor: 50, countedOut: false, leftOut: [] });
  });

  it('is sent once more and no more when the site still does not', async () => {
    const world = slotWorld();
    world.market.search.next(
      page('q1', { ...clipped, sums: [50] }),
      page('q2', { ...clipped, sums: [80] }),
      page('q3', { ...clipped, sums: [90] }),
    );

    const result = await looked(partsOf(world));

    const floors = callsOf(world).filter((call) => /^sum .* at 0$/u.test(call));
    expect(floors).toEqual(
      [10, 50, 80].map((floor) => `sum floor ${String(floor)} needs cap at 0`),
    );
    expect(result).toMatchObject({ raisedFloor: 80, countedOut: true });
  });

  // Without a raise look 1 has 30 listings and look 2 adds 20.
  const threePages = [0, 10, 20].map((offset) => page('q1', { ...clipped, offset, sums: [50] }));
  const [one, ...others] = threePages;
  const cheap = [0, 10].map((offset) => page('p1', { ...clipped, offset }));

  it('is read to its third page after all when the raise finds nothing new', async () => {
    const world = rising();
    world.market.search.next(
      ...(one === undefined ? [] : [one]),
      page('q2', { total: 10, ids: idsOf('q1') }),
      ...others,
      ...cheap,
    );

    const result = await looked(partsOf(world));

    expect(rowIds(result)).toEqual([...idsOf('q1', 0, 30), ...idsOf('p1', 0, 20)]);
    expect(result.spend).toEqual({ searches: 3, fetches: 6 });
    expect(result.leftOut).toEqual([]);
  });

  it('is read to its third page after all when the raise is refused, and the raise is named', async () => {
    const world = rising();
    const refused = refusal('ggg');
    world.market.search.next(...(one === undefined ? [] : [one]), refused, ...others, ...cheap);

    const result = await looked(partsOf(world));

    expect(rowIds(result)).toEqual([...idsOf('q1', 0, 30), ...idsOf('p1', 0, 20)]);
    expect(result.leftOut).toEqual([
      { look: 'raised-floor', page: 1, why: { kind: 'refused', refusal: refused } },
    ]);
    expect(result).toMatchObject({ raisedFloor: null, countedOut: true });
  });

  it('is raised by a sum PoE2 writes as a mod line with its description', async () => {
    const world = slotWorld();
    world.market.search.next(page('q1', { ...clipped, sums: [50], sumAs: 'line' }));

    await looked(partsOf(world));

    expect(callsOf(world)).toContain('sum floor 50 needs cap at 0');
  });

  it('with no sum on the page is said, and nothing is sent for it', async () => {
    const world = slotWorld();
    world.market.search.next(page('q1', clipped), page('q1', { ...clipped, offset: 10 }));

    const result = await looked(partsOf(world));

    expect(result.leftOut).toEqual([{ look: 'raised-floor', page: 1, why: { kind: 'no-sum' } }]);
    expect(result).toMatchObject({ raisedFloor: null, countedOut: true });
    expect(callsOf(world).filter((call) => call.endsWith('at 0'))).toHaveLength(2);
  });

  it('with no sum above its floor is left as it is, and told', async () => {
    const world = slotWorld();
    world.market.search.next(page('q1', { ...clipped, sums: [10] }));

    const result = await looked(partsOf(world));

    expect(result).toMatchObject({ raisedFloor: null, countedOut: true });
  });

  it.each([
    ['poe2', 1999, false],
    ['poe2', 2000, true],
    ['poe1', 9999, false],
    ['poe1', 10_000, true],
  ] as const)('is one of %s with %i found: %s', async (game, total, isSo) => {
    const world = slotWorld();
    world.market.search.next(page('q1', { total, sums: [50] }));
    const { row } = ringPlan();

    const result = await looked(partsOf(world, { plan: ringPlan({ row: { ...row, game } }) }));

    expect(result.raisedFloor !== null).toBe(isSo);
  });
});

describe('the next page', () => {
  it('is asked for while one is measured and a paid page is kept', async () => {
    // Page 1 fills the best five, page 2 puts nothing among them.
    const world = slotWorld((text) => ({ gain: /x\d$/.test(text) ? 0.2 : 0.1 }));
    world.market.search.standing(({ offset = 0 }) => page('q1', { total: 60, offset }));
    const held = world.engine.hold();
    const search = createSlotSearch(partsOf(world));
    const first = search.ok ? search.value.firstLook(3) : Promise.resolve();
    await flush(200);

    expect(world.engine.asked()).toEqual(idsOf('q1'));
    expect(callsOf(world)).toEqual(['sum floor 10 needs cap at 0', 'sum floor 10 needs cap at 10']);

    held.letGo();
    await first;

    const result = search.ok ? search.value.result() : null;
    // Page 3 was asked for while page 2 was measured: paid, so measured too, and no fourth.
    expect(result?.rows.map(({ listing }) => listing.id)).toEqual(idsOf('q1', 0, 30));
    expect(result?.looks[0]?.listings).toHaveLength(30);
  });

  it('is measured after the stop rule fell on the page before it', async () => {
    const world = slotWorld((text) => ({ gain: text.startsWith('q1') ? 0.2 : 0.1 }));
    world.market.search.next(...[0, 10, 20].map((offset) => page('q1', { total: 100, offset })));
    world.market.search.standing(({ offset = 0 }) => page('q2', { total: 100, offset }));

    const result = await looked(partsOf(world));

    // Page 1 of look 2 put nothing among the best five, and its page 2 was paid by then.
    expect(rowIds(result).filter((id) => id.startsWith('q2'))).toEqual(idsOf('q2', 0, 20));
  });

  it('of look 1 is asked for after a page with nothing within the cap, up to its 3 pages', async () => {
    // A page all above the cap measured nothing, so it ends no look 1.
    const world = slotWorld();
    world.market.search.standing(({ offset = 0 }) =>
      page('dear', { total: 100, offset, divine: offset < 20 ? 9 : 1 }),
    );

    const result = await looked(partsOf(world));

    expect(result.looks[0]?.listings).toHaveLength(30);
    expect(rowIds(result).filter((id) => id.startsWith('dear'))).toEqual(idsOf('dear', 20, 10));
    expect(result.aboveCap).toBe(20);
  });

  it('of look 2 is not asked for when its page has nothing to measure', async () => {
    const world = slotWorld();
    world.market.search.standing(({ offset = 0 }) =>
      page('dear', { total: 100, offset, divine: 9 }),
    );

    const result = await looked(partsOf(world));

    // Look 1: a search and its 3 pages; look 2: a search, and its page 1 ends it.
    expect(world.asker.spend()).toEqual({ searches: 2, fetches: 4 });
    expect(result).toMatchObject({ rows: [], aboveCap: 30 });
    expect(world.engine.asked()).toEqual([]);
  });
});

describe('both looks, both repairs and two uniques', () => {
  /** The site sorted a part, and above the raised floor it finds `raised`. */
  const full = (raised: number): SlotWorld => {
    const world = rising();
    const big = { total: 2000 };
    // Few above the floor: the other pages of look 1 are read after all.
    const reopened = raised < 20 ? [10, 20] : [];
    world.market.search.next(
      page('q1', { ...big, sums: [30] }),
      page('q2', { ...big, sums: [60] }),
      ...[0, 10, 20]
        .slice(0, Math.ceil(raised / 10))
        .map((offset) => page('q3', { total: raised, offset })),
      ...reopened.map((offset) => page('q1', { ...big, offset })),
      page('p1', big),
      page('p1', { ...big, offset: 10 }),
      page('q4', { total: 3 }),
      page('q5', { total: 1 }),
      page('q6', { total: 8000, ids: ['last'] }),
    );
    return world;
  };
  const withUniques = (world: SlotWorld, carriers = 0): SlotSearchParts =>
    partsOf(world, {
      uniques: async () => {
        const found = await twoUniques(world);
        // With must lines nothing is looked up by its name.
        return { ok: true, value: { ...found, carriers, best: carriers > 0 ? [] : found.best } };
      },
    });

  it('go in order and stop at 6 and 9', async () => {
    const world = full(40);
    const result = await looked(withUniques(world));

    expect(callsOf(world)).toEqual([
      ...['sum floor 10 needs cap at 0', 'sum floor 30 needs cap at 0'],
      ...['sum floor 60 needs cap at 0', 'sum floor 60 needs cap at 10'],
      ...['sum floor 60 needs cap at 20', 'price floor 10 needs cap at 0'],
      ...['price floor 10 needs cap at 10', 'First cap at 0', 'Second cap at 0'],
    ]);
    expect(result.spend).toEqual({ searches: 6, fetches: 9 });
    expect(result.leftOut).toEqual([]);
    expect(result.looks.map(({ look }) => look)).toEqual([
      ...['best-sum', 'raised-floor', 'raised-again', 'cheapest', 'unique-1', 'unique-2'],
    ]);

    // With few above the floor a count is wanted, and no search is left for it.
    const few = await looked(withUniques(full(8)));
    expect(few.spend).toEqual({ searches: 6, fetches: 9 });
    expect(few.leftOut).toEqual([{ look: 'without-cap', page: 1, why: { kind: 'limit' } }]);
  });

  it('ask for the uniques with the must lines in place of the two by name, inside 6 and 9', async () => {
    const world = full(8);
    const result = await looked(withUniques(world, 1));

    expect(callsOf(world).slice(7)).toEqual(['uniques cap at 0', 'price at 99']);
    expect(result.spend).toEqual({ searches: 6, fetches: 9 });
    expect(result.leftOut).toEqual([]);
  });

  it('say which step was left when the limit is smaller', async () => {
    const world = slotWorld(undefined, { searches: 2, fetches: 2 });
    world.market.search.next(page('q1', { total: 6 }), page('q2', { total: 7 }));

    const result = await looked(withUniques(world));

    const limit = { page: 1, why: { kind: 'limit' } } as const;
    expect(result.leftOut).toEqual([
      { look: 'unique-1', ...limit },
      { look: 'unique-2', ...limit },
      { look: 'without-cap', ...limit },
    ]);
    expect(result.spend).toEqual({ searches: 2, fetches: 2 });
    expect(result.rows).toHaveLength(13);
  });
});

describe('the spend', () => {
  it("equals the doors' own and stays inside the limits", async () => {
    const world = rising();
    let paid = NOTHING_SPENT;
    let nth = 0;
    world.market.search.standing(({ offset = 0 }) => {
      nth += 1;
      const answer = page(`q${String(nth)}`, { total: 2000, offset, sums: [50 * nth] });
      paid = addSpend(paid, answer.spend);
      return answer;
    });

    const { spend } = await looked(
      partsOf(world, { uniques: async () => ({ ok: true, value: await twoUniques(world) }) }),
    );

    expect(spend).toEqual(paid);
    expect(spend).toEqual({ searches: 6, fetches: 9 });
  });
});

describe('a listing', () => {
  it('found by two looks is measured once and belongs to the first', async () => {
    const world = slotWorld();
    const shared = idsOf('q1', 0, 10);
    world.market.search.next(page('q1', { total: 11 }));
    world.market.search.standing(() => page('q2', { ids: [...shared.slice(0, 9), 'own'] }));
    const plan = ringPlan({ needs: [] });
    const search = createSlotSearch(partsOf(world, { plan }));
    if (search.ok) {
      await search.value.firstLook(1);
      await search.value.deeper({ bestSum: 1, cheapest: 1 });
    }

    const result = search.ok ? search.value.result() : null;

    expect(result?.rows.filter(({ listing }) => listing.id === 'q1x0')).toMatchObject([
      { look: 'best-sum' },
    ]);
    expect(result?.rows.at(-1)).toMatchObject({ look: 'cheapest', listing: { id: 'own' } });
    expect(world.engine.asked()).toEqual([...shared, 'own']);
  });

  it('PoB cannot read or does not let in has a row that says why', async () => {
    const world = slotWorld();
    world.market.search.standing(() => page('q1', { ids: ['a', 'b', 'c'], total: 10 }));
    const unread = { code: 'unknown-item', message: 'PoB has no base Odd Ring' } as const;
    const read = async ({ id }: { readonly id: string }): Promise<ReadItem> =>
      Promise.resolve(id === 'a' ? { refused: unread } : { text: id, fits: id !== 'b' });

    const { rows } = await looked(partsOf(world, { read }));

    expect(rows.map(({ row }) => [row.name, row.status, row.reason?.message ?? null])).toEqual([
      ['a', 'refused', 'PoB has no base Odd Ring'],
      ['b', 'refused', 'Path of Building does not let this item into Ring 1'],
      ['c', 'measured', null],
    ]);
    expect(world.engine.asked()).toEqual(['c']);
  });

  it('gone between the look and the page is counted', async () => {
    const world = slotWorld();
    world.market.search.standing(() => page('q1', { total: 10, ids: ['a', 'b'] }));

    const { looks, rows } = await looked(partsOf(world));

    expect(looks[0]?.keptOut).toEqual({ noPrice: 0, noAccount: 0, gone: 8 });
    expect(rows).toHaveLength(2);
  });

  it('with no rate for its currency stands apart, not measured', async () => {
    const world = slotWorld();
    const listings = [{ id: 'odd', amount: 1, currency: 'vaal-odd', divine: null }];
    world.market.search.standing(() =>
      madeSearch({ game: 'poe2', queryId: 'q1', total: 10, listings }),
    );

    const result = await looked(partsOf(world));

    expect(result.notComparable).toMatchObject([{ look: 'best-sum', listing: { id: 'odd' } }]);
    expect(result).toMatchObject({ rows: [], aboveCap: 0 });
  });
});
