// @layer unit. S42 R4, R20, D-S42-5, AC11, AC24: the asker on a fake clock over the fake market: its waits, limits and cancels.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import { AgentSearchAnswerSchema } from '@exile-workbench/contracts';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  fakeMarket,
  madeSearch,
  recordedPrice,
  recordedRates,
  recordedSearch,
  refusal,
} from './market.testkit.ts';
import { weightQuery } from './random-site.testkit.ts';
import { SPEND_LIMITS } from './types.ts';
import type { LookId, LookResult, SearchEnd, SpendLimit } from './types.ts';
import { createAsker, waitText, type Asker, type LookAsk, type MarketWait } from './waits.ts';

const CALLER = { purpose: 'pob upgrades Ring 1', build: 'b0123456789ab', game: 'poe2' } as const;
const ITEM = {
  ...CALLER,
  purpose: 'pob price Ring 1',
  maxAgeMinutes: 60,
  form: { kind: 'text', itemText: 'a ring' },
} as const;

const lookAsk = (look: LookId, floor = 1): LookAsk => ({
  ...CALLER,
  look,
  query: weightQuery(floor),
});

const page = (queryId: string, total = 30) =>
  madeSearch({
    game: 'poe2',
    queryId,
    total,
    listings: Array.from({ length: 10 }, (_, i) => ({
      id: `${queryId}x${String(i)}`,
      amount: 1,
      currency: 'divine',
      divine: 1,
    })),
  });

const world = (limits: SpendLimit = SPEND_LIMITS.slot) => {
  const market = fakeMarket();
  const time = fakeClock();
  const waits: (MarketWait | null)[] = [];
  const asker = createAsker({
    port: market.port,
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    limits,
    rates: recordedRates('poe2'),
    report: (wait) => {
      waits.push(wait);
    },
  });
  return { market, time, waits, asker, caller: new AbortController() };
};

const isLook = (answer: LookResult | SearchEnd): answer is LookResult => !('kind' in answer);
const look = (answer: LookResult | SearchEnd): LookResult => {
  if (!isLook(answer)) {
    throw new Error(`no look: ${JSON.stringify(answer)}`);
  }
  return answer;
};

describe('a refusal of the bank', () => {
  it('is waited out on the fake clock up to 60 s and ends the searching past it', async () => {
    const { market, time, waits, asker, caller } = world();
    market.search.next(refusal('bank', { retryAfterS: 20 }), page('q1'));

    const short = asker.search(lookAsk('best-sum'), caller.signal);
    await time.advance(19_999);
    const [wait] = waits;
    expect(market.calls().search).toBe(1);
    expect(wait && waitText(wait, time.clock.now())).toBe('waiting for the trade bank, 1 s left');
    await time.advance(1);
    expect(look(await short).queryId).toBe('q1');
    expect(waits).toEqual([{ untilMonoMs: 20_000 }, null]);

    const long = refusal('bank', { retryAfterS: 120 });
    market.search.next(long);
    const ends = [
      await asker.search(lookAsk('cheapest'), caller.signal),
      await asker.search(lookAsk('unique-1'), caller.signal),
      await asker.price(ITEM, caller.signal),
    ];

    expect(ends).toEqual(Array.from({ length: 3 }, () => ({ kind: 'refused', refusal: long })));
    // The first look twice and the second once: nothing was sent after the long refusal.
    expect(market.calls()).toMatchObject({ search: 3, price: 0 });
    expect(asker.spend()).toEqual({ searches: 1, fetches: 1 });
  });

  it('of exactly 60 s is still waited out, one of 61 s is not', async () => {
    const { market, time, asker, caller } = world();
    market.search.next(refusal('ggg', { retryAfterS: 60 }), refusal('ggg', { retryAfterS: 61 }));

    const answer = asker.search(lookAsk('best-sum'), caller.signal);
    await time.advance(59_999);
    expect(market.calls().search).toBe(1);
    await time.advance(1);

    expect(await answer).toMatchObject({ kind: 'refused', refusal: { retryAfterS: 61 } });
    expect(time.pending()).toBe(0);
  });

  it('stops every other call for as long as it lasts', async () => {
    const { market, time, asker, caller } = world();
    market.search.next(refusal('bank', { retryAfterS: 20 }), page('q1'), page('q2'));

    const both = Promise.all([
      asker.search(lookAsk('best-sum', 1), caller.signal),
      asker.search(lookAsk('cheapest', 2), caller.signal),
    ]);
    await time.advance(19_999);
    expect(market.calls().search).toBe(1);
    await time.advance(1);

    expect((await both).map((answer) => look(answer).look)).toEqual(['best-sum', 'cheapest']);
  });
});

describe('a refusal with no time to wait', () => {
  it.each(['part-off', 'no-league'] as const)(
    'that is %s refuses the later calls',
    async (kind) => {
      const { market, asker, caller } = world();
      market.search.next(refusal(kind));

      const first = await asker.search(lookAsk('best-sum'), caller.signal);
      const second = await asker.search(lookAsk('cheapest'), caller.signal);

      expect(first).toEqual({ kind: 'refused', refusal: refusal(kind) });
      expect(second).toBe(first);
      expect(market.calls().search).toBe(1);
    },
  );

  it('that is of one query or one item leaves the next its chance', async () => {
    const { market, asker, caller } = world();
    market.search.next(refusal('ggg'), page('q1'));

    const first = await asker.search(lookAsk('best-sum'), caller.signal);
    const simpler = await asker.search(lookAsk('best-sum', 2), caller.signal);

    expect(first).toEqual({ kind: 'refused', refusal: refusal('ggg') });
    expect(look(simpler).queryId).toBe('q1');
  });
});

describe('a paid search whose fetch failed', () => {
  const paid = { ...page('q1'), partial: true, listings: [], spend: { searches: 1, fetches: 0 } };
  const answered = { ...page('q1'), spend: { searches: 0, fetches: 1 } };

  it('is asked again and counted once', async () => {
    const { market, time, asker, caller } = world();
    market.search.next({ ...paid, fetchError: 'Retry after 20 seconds' }, answered);

    const answer = asker.search(lookAsk('best-sum'), caller.signal);
    await time.advance(19_999);
    expect(market.calls().search).toBe(1);
    await time.advance(1);

    expect(look(await answer).listings).toHaveLength(10);
    const [first, second] = market.search.asked();
    expect(second).toEqual({ ...first, maxAgeMinutes: 16 });
    expect(asker.spend()).toEqual({ searches: 1, fetches: 1 });
  });

  it('for another reason is asked again at once, once', async () => {
    const { market, time, asker, caller } = world();
    const failed = { ...paid, fetchError: 'egress: 502' };
    market.search.next(failed, { ...failed, spend: { searches: 0, fetches: 1 } });

    const answer = await asker.search(lookAsk('best-sum'), caller.signal);

    expect(answer).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'other', text: 'egress: 502' },
    });
    expect(market.calls().search).toBe(2);
    expect(time.pending()).toBe(0);
  });

  it('is not paid for a third time when the archive did not keep it', async () => {
    const { market, time, asker, caller } = world();
    market.search.standing(() => ({ ...paid, fetchError: 'Retry after 1 seconds' }));

    const answer = asker.search(lookAsk('best-sum'), caller.signal);
    await time.advance(60_000);

    expect(await answer).toMatchObject({ kind: 'refused' });
    expect(asker.spend()).toEqual({ searches: 2, fetches: 0 });
  });
});

describe('a look', () => {
  it('counts what it kept out by its reason, and keeps a price nobody can compare', async () => {
    const { market, asker, caller } = world();
    const recorded = recordedSearch('poe2Response');
    const [row] = recorded.listings;
    const rows = [
      { ...row, id: 'a' },
      { ...row, id: 'b', price: null, divine: null },
      { ...row, id: 'c', seller: null, online: null },
      { ...row, id: 'd', price: { amount: 1, currency: 'vaal' }, divine: null },
      { ...row, id: 'e', price: { amount: 0, currency: 'divine' }, divine: 0 },
    ];
    market.search.next(
      AgentSearchAnswerSchema.parse({ ...recorded, idsAvailable: 7, listings: rows }),
    );

    const answer = look(await asker.search(lookAsk('best-sum'), caller.signal));

    expect(answer.listings.map(({ id, price }) => [id, price.kind])).toEqual([
      ['a', 'comparable'],
      ['d', 'not-comparable'],
    ]);
    expect(answer.keptOut).toEqual({ noPrice: 2, noAccount: 1, gone: 2 });
  });

  it('is fetched on at any age its search can have, and costs no search', async () => {
    const { market, asker, caller } = world();
    market.search.next(
      madeSearch({ game: 'poe2', queryId: 'q1', total: 30, ageMinutes: 12, listings: [] }),
      madeSearch({ game: 'poe2', queryId: 'q1', total: 30, offset: 10, listings: [] }),
    );
    const ask = lookAsk('best-sum');

    const after = look(await asker.search(ask, caller.signal));
    await asker.fetchMore(ask, { after, offset: 10 }, caller.signal);

    const asked = market.search.asked().map(({ offset, maxAgeMinutes }) => [offset, maxAgeMinutes]);
    // 12 minutes old when the run of 15 began: at 15 the door would search anew.
    expect(asked).toEqual([
      [0, 15],
      [10, 28],
    ]);
  });

  it('without the cap is a count: it stands on the last id, so under 100 listings nothing is fetched', async () => {
    const { market, asker, caller } = world();

    await asker.search(lookAsk('without-cap'), caller.signal);

    expect(market.search.asked()[0]).toMatchObject({ offset: 99 });
  });
});

describe('the limits', () => {
  it('end the searching before the call that could pass them, calls at once included', async () => {
    const { market, asker, caller } = world({ searches: 2, fetches: 9 });
    market.search.standing(() => page('q'));

    const answers = await Promise.all(
      [1, 2, 3].map(async (floor) => asker.search(lookAsk('best-sum', floor), caller.signal)),
    );

    expect(answers.map(isLook)).toEqual([true, true, false]);
    expect(answers[2]).toEqual({ kind: 'limit' });
    expect(market.calls().search).toBe(2);
  });

  it('hold for the fetches: a page past them is not asked for', async () => {
    const { market, asker, caller } = world({ searches: 6, fetches: 1 });
    market.search.standing(() => page('q'));
    const ask = lookAsk('best-sum');

    const after = look(await asker.search(ask, caller.signal));
    const more = await asker.fetchMore(ask, { after, offset: 10 }, caller.signal);

    expect(more).toEqual({ kind: 'limit' });
    expect(market.calls().search).toBe(1);
  });

  it('start an item only while its five searches and one retry are left, and give a repeat what is left of the five', async () => {
    const { market, time, asker, caller } = world({ searches: 10, fetches: null });
    market.price.next(refusal('bank', { retryAfterS: 5, spend: { searches: 3, fetches: 2 } }), {
      ...recordedPrice('poe2', 'ringExalted'),
      spend: { searches: 2, fetches: 2 },
    });

    const first = asker.price(ITEM, caller.signal);
    await time.advance(5000);
    const second = await asker.price(ITEM, caller.signal);

    expect(await first).toMatchObject({ ok: true });
    expect(market.price.asked().map((ask) => ask.maxSearches)).toEqual([5, 2]);
    expect(second).toEqual({ kind: 'limit' });
    expect(asker.spend()).toEqual({ searches: 5, fetches: 4 });
  });

  it('hold after a call was cut off in flight, though nobody says what it paid', async () => {
    const { market, asker, caller } = world({ searches: 1, fetches: 9 });
    const door = market.search.hold();
    const cut = asker.search(lookAsk('best-sum'), caller.signal);
    await flush();
    caller.abort(new Error('cancelled'));
    await expect(cut).rejects.toThrow('cancelled');
    door.open();

    const next = await asker.search(lookAsk('cheapest'), new AbortController().signal);

    expect(next).toEqual({ kind: 'limit' });
    expect(asker.spend()).toEqual({ searches: 0, fetches: 0 });
  });
});

describe('a cancel', () => {
  it('while the bank is waited for leaves at once, no wait behind it, and sends nothing more', async () => {
    const { market, time, waits, asker, caller } = world();
    market.search.next(refusal('bank', { retryAfterS: 20 }));
    const cut = asker.search(lookAsk('best-sum'), caller.signal);
    const queued = asker.search(lookAsk('cheapest'), caller.signal);
    await time.advance(5000);

    caller.abort(new Error('cancelled'));

    await expect(cut).rejects.toThrow('cancelled');
    await expect(queued).rejects.toThrow('cancelled');
    expect(time.pending()).toBe(0);
    expect(waits.at(-1)).toBeNull();
    await time.advance(60_000);
    expect(market.calls().search).toBe(1);
  });

  it('of a call that waits its turn does not wait for the one before it', async () => {
    const { market, asker, caller } = world();
    const door = market.search.hold();
    const first = asker.search(lookAsk('best-sum'), new AbortController().signal);
    const queued = asker.search(lookAsk('cheapest'), caller.signal);
    await flush();

    caller.abort(new Error('cancelled'));

    await expect(queued).rejects.toThrow('cancelled');
    expect(door.waiting()).toBe(1);
    door.open();
    expect(look(await first).look).toBe('best-sum');
    expect(market.calls().search).toBe(1);
  });
});

describe('the type of the asker', () => {
  it('gives a caller nothing to go on with after the end of the searching', async () => {
    const { asker, caller } = world({ searches: 0, fetches: 0 });
    type Answer = Awaited<ReturnType<Asker['search']>>;

    expectTypeOf<Answer>().not.toHaveProperty('listings');
    expectTypeOf<SearchEnd>().not.toExtend<Parameters<Asker['fetchMore']>[1]['after']>();
    expectTypeOf<Awaited<ReturnType<Asker['price']>>>().not.toHaveProperty('divine');
    expectTypeOf<Exclude<Answer, SearchEnd>>().toEqualTypeOf<LookResult>();
    expect(await asker.search(lookAsk('best-sum'), caller.signal)).toEqual({ kind: 'limit' });
  });
});
