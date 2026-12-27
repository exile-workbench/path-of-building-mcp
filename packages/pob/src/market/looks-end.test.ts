// @layer unit. What ends the looks of a slot early (a long wait, an engine that fails, a plan with no query, a cancel at each call), and their halves as a whole build takes them.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { RunEnd } from '../runs/runs.ts';
import { createSlotSearch } from './looks.ts';
import { refusal } from './market.testkit.ts';
import {
  lookAtSlot,
  callsOf,
  capAt,
  looked,
  page,
  partsOf,
  ringPlan,
  rising,
  slotWorld,
  twoUniques,
} from './slot.testkit.ts';
import type { SlotPlan } from './types.ts';

describe('a wait over 60 s', () => {
  it('ends the searching: the rows so far stay and each look not sent is named once', async () => {
    const world = slotWorld();
    const long = refusal('bank', { retryAfterS: 120 });
    world.market.search.next(page('q1'), long);

    const result = await looked(
      partsOf(world, { uniques: async () => ({ ok: true, value: await twoUniques(world) }) }),
    );

    expect(result.rows).toHaveLength(10);
    const why = { kind: 'refused', refusal: long } as const;
    expect(result.leftOut).toEqual([
      { look: 'best-sum', page: 2, why },
      { look: 'cheapest', page: 1, why },
      { look: 'unique-1', page: 1, why },
      { look: 'unique-2', page: 1, why },
    ]);
    expect(world.market.calls().search).toBe(2);
  });
});

describe('an engine that gives no numbers', () => {
  it('ends the searching with its refusal, and what was measured stays', async () => {
    const world = slotWorld();
    world.market.search.standing(({ offset = 0 }) => page('q1', { total: 60, offset }));
    const died = { code: 'engine-died', message: 'PoB died' } as const;
    let nth = 0;

    const result = await looked(
      partsOf(world, {
        measure: async (...ask) => {
          nth += 1;
          return nth === 2 ? { ok: false, error: died } : world.engine.measure(...ask);
        },
      }),
    );

    expect(result.rows).toHaveLength(10);
    expect(result.leftOut).toEqual([
      { look: 'best-sum', page: 2, why: { kind: 'not-measured', refusal: died } },
    ]);
    expect(world.market.calls().search).toBe(3);
  });
});

describe('a plan with no query', () => {
  it('is refused before any search', async () => {
    const world = slotWorld();
    const none = { lines: [], unweighed: [], ids: [] } as const;
    const weights = { complete: true, base: 'Gold Ring', ...none } as const;

    const answer = await lookAtSlot(partsOf(world, { plan: ringPlan({ weights }) }));

    expect(answer).toMatchObject({ ok: false, error: { code: 'slot-not-searchable' } });
    expect(world.market.calls().search).toBe(0);
  });

  it('is not one with a single weight', async () => {
    const world = slotWorld();
    world.market.search.standing(() => page('q1', { total: 10 }));
    const plan: SlotPlan = ringPlan({ cap: capAt(3), floor: null });

    const result = await looked(partsOf(world, { plan }));

    expect(result.rows).toHaveLength(10);
  });
});

describe('a query the site calls too complex', () => {
  const refused = {
    ...refusal('ggg', { spend: { searches: 1, fetches: 0 } }),
    text: 'egress: search refused by the trade API: Query is too complex',
  };
  const ids = [1, 2, 3, 4].map((n) => `explicit.stat_${String(n)}`);
  const plan = ringPlan({
    floor: 100,
    weights: {
      ...{ complete: true, base: 'Gold Ring', unweighed: [], ids },
      lines: ids.map((id, i) => ({
        ...{ id, text: id, value: 1, understood: true },
        ...{ gain: 10 - i, weight: 10 - i },
      })),
    },
  });
  // Under all four lines the worn item has 10 + 7 = 17 a point, under the better two 10.
  const worn = [ids[0], ids[3]].map((id) => ({ ids: [id ?? ''], value: 2 }));

  it('is sent once more with the better half of its lines and the floor of those, and counts', async () => {
    const world = slotWorld();
    world.market.search.next(refused);
    world.market.search.standing(({ offset = 0 }) => page('q1', { total: 100, offset }));

    const result = await looked(partsOf(world, { plan, worn }));

    const [first, second, third] = world.market.search
      .asked()
      .map(({ query }) => JSON.stringify(query));
    expect(ids.map((id) => first?.includes(id))).toEqual([true, true, true, true]);
    expect(ids.map((id) => second?.includes(id))).toEqual([true, true, false, false]);
    expect(callsOf(world)[1]).toBe('sum floor 20 needs cap at 0');
    // What is sent after it has the same half.
    expect(ids.map((id) => third?.includes(id))).toEqual([true, true, false, false]);
    expect(result.lines).toEqual({ sent: 2, halved: true });
    expect(result.leftOut).toEqual([]);
    expect(result.spend.searches).toBe(3);
  });

  it('for the second time ends the looks with the reason', async () => {
    const world = slotWorld();
    world.market.search.standing(() => refused);

    const result = await looked(partsOf(world, { plan, worn }));

    const why = { kind: 'refused', refusal: refused } as const;
    expect(result.leftOut).toEqual([
      { look: 'best-sum', page: 1, why },
      { look: 'cheapest', page: 1, why },
    ]);
    expect(result.spend).toEqual({ searches: 2, fetches: 0 });
  });

  it('for want of a login is not sent again', async () => {
    const world = slotWorld();
    world.market.search.standing(() => ({
      ...refused,
      text: 'GGG refused: Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.',
    }));

    const result = await looked(partsOf(world, { plan, worn }));

    expect(result.spend.searches).toBe(1);
    expect(result.lines).toEqual({ sent: 4, halved: false });
  });

  it('with one line is not sent again', async () => {
    const world = slotWorld();
    world.market.search.standing(() => refused);

    const result = await looked(partsOf(world));

    expect(result.spend.searches).toBe(1);
    expect(result.lines).toEqual({ sent: 1, halved: false });
  });
});

describe('a cancel', () => {
  const end = new RunEnd('cancelled');
  const cancelled = { kind: 'cancelled', text: 'cancelled' } as const;

  // The nine calls of a slot whose raise finds few: a page, the raise, 2 more pages of look 1, 2 pages, two uniques and the count.
  const LOOKS = [
    ...(['best-sum', 'raised-floor', 'best-sum', 'best-sum'] as const),
    ...(['cheapest', 'cheapest', 'unique-1', 'unique-2', 'without-cap'] as const),
  ] as const;

  it.each(LOOKS.map((look, i) => [i + 1, look] as const))(
    'while call %i is in flight (%s) sends nothing more and answers the finished rows',
    async (nth, look) => {
      const world = rising();
      world.market.search.standing(({ offset = 0 }) => {
        const calls = world.market.calls().search;
        if (calls === nth) {
          world.run.abort(end);
        }
        const total = calls === 2 ? 8 : 2000;
        return page(`q${String(calls)}`, { total, offset, sums: [50] });
      });

      const result = await looked(
        partsOf(world, { uniques: async () => ({ ok: true, value: await twoUniques(world) }) }),
      );

      expect(world.market.calls().search).toBe(nth);
      expect(result.leftOut).toMatchObject([{ look, why: cancelled }]);
      expect(result.looks).toHaveLength(new Set(LOOKS.slice(0, nth - 1)).size);
      const measured = result.rows.filter(({ row }) => row.status === 'measured');
      // A page counts as finished once the call after it was sent for its own look or a later one.
      expect(measured.length).toBeLessThanOrEqual((nth - 1) * 10);
      expect(nth < 3 || measured.length >= 10).toBe(true);
    },
  );

  it('while a page is measured keeps the finished page and marks the rest', async () => {
    const world = slotWorld();
    world.market.search.standing(({ offset = 0 }) => page('q1', { total: 20, offset }));
    let nth = 0;

    const result = await looked(
      partsOf(world, {
        measure: async (candidates, signal) => {
          nth += 1;
          if (nth === 2) {
            world.engine.hold();
            const answer = world.engine.measure(candidates, signal);
            await flush(50);
            world.run.abort(end);
            return answer;
          }
          return world.engine.measure(candidates, signal);
        },
      }),
    );

    expect(result.rows.map(({ row }) => row.status)).toEqual([
      ...Array.from({ length: 10 }, () => 'measured'),
      ...Array.from({ length: 10 }, () => 'not-measured'),
    ]);
    expect(result.leftOut).toMatchObject([{ why: cancelled }]);
  });

  it('before the first call sends nothing', async () => {
    const world = slotWorld();
    world.run.abort(end);

    const result = await looked(partsOf(world));

    expect(result.leftOut).toEqual([{ look: 'best-sum', page: 1, why: cancelled }]);
    expect(world.market.calls().search).toBe(0);
  });
});

describe('a whole build', () => {
  it('takes page 1 alone, and goes on from page 2 later', async () => {
    const world = rising();
    world.market.search.standing(({ offset = 0, query }) =>
      page(JSON.stringify(query['sort']).includes('price') ? 'q2' : 'q1', { offset }),
    );
    const told: number[] = [];
    const search = createSlotSearch(
      partsOf(world, {
        report: ({ rows }) => {
          told.push(rows.length);
        },
      }),
    );
    if (search.ok) {
      await search.value.firstLook(1);
      expect(world.asker.spend()).toEqual({ searches: 1, fetches: 1 });
      await search.value.deeper({ bestSum: 2, cheapest: 1 });
    }

    expect(callsOf(world)).toEqual([
      ...['sum floor 10 needs cap at 0', 'sum floor 10 needs cap at 10'],
      'price floor 10 needs cap at 0',
    ]);
    expect(new Set(told)).toEqual(new Set([10, 20, 30]));
  });
});
