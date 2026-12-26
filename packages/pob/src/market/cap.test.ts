// @layer unit. S42 R12, R13, AC1, AC3, AC52: the cap in divine and for the site, no row above it, a currency with no rate apart, no rates and no cap.
import {
  AgentRatesPoe1AnswerSchema,
  DivineSchema,
  ListingIdSchema,
  MoneySchema,
  type Divine,
} from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { capOf, divineOf, heldToCap, listingPriceOf } from './cap.ts';
import { fakeMarket, recordedRates, refusal } from './market.testkit.ts';
import type { FoundListing } from './types.ts';

const divines = (amount: number): Divine => DivineSchema.parse(amount);
const money = (amount: number, currency: string) => MoneySchema.parse({ amount, currency });

type Asked = {
  readonly id: string;
  readonly amount: number;
  readonly currency: string;
  /** What the door says. Absent: it does not know the currency. */
  readonly door?: number;
};

const found = ({ id, amount, currency, door }: Asked): FoundListing => ({
  id: ListingIdSchema.parse(id),
  price: listingPriceOf(money(amount, currency), door ?? null, recordedRates('poe2')),
  listedAt: null,
  item: {},
});

const ratesPoe1 = (rates: Readonly<Record<string, number>>) =>
  AgentRatesPoe1AnswerSchema.parse({
    ok: true,
    league: 'Allflame',
    fetchedAt: '2026-08-06T07:06:40.000Z',
    rates,
  });

describe('the cap', () => {
  it('lets no row above it through, a currency the door does not know included', () => {
    // One divine is 10.67 chaos and one of these orbs 0.1486331 chaos: 72 of them are 1.003 divine, 71 are 0.989.
    const rows = [
      { id: 'under', amount: 10, currency: 'chaos', door: 10 / 10.67 },
      { id: 'above', amount: 11, currency: 'chaos', door: 11 / 10.67 },
      { id: 'atIt', amount: 1, currency: 'divine', door: 1 },
      { id: 'aboveByTable', amount: 72, currency: 'yuguls-orb-of-sacrifice' },
      { id: 'underByTable', amount: 71, currency: 'yuguls-orb-of-sacrifice' },
    ].map(found);

    const held = heldToCap(rows, { divine: divines(1) });

    expect(held.within.map((row) => row.id)).toEqual(['under', 'atIt', 'underByTable']);
    expect(held.aboveCap).toBe(2);
    expect(held.notComparable).toEqual([]);
  });

  it('is none when no budget was given: every comparable row stays', () => {
    const rows = [found({ id: 'dear', amount: 900, currency: 'divine', door: 900 })];

    expect(heldToCap(rows, null)).toMatchObject({ within: rows, aboveCap: 0 });
  });

  it("asks the site for 10 % more in the game's own small currency", () => {
    const poe2 = capOf(divines(2), recordedRates('poe2'), 'poe2');
    const poe1 = capOf(divines(2), recordedRates('poe1'), 'poe1');

    expect(poe2).toEqual({
      ok: true,
      value: { divine: 2, site: { amount: 2 * 761.1 * 1.1, currency: 'exalted' } },
    });
    expect(poe1).toEqual({
      ok: true,
      value: { divine: 2, site: { amount: 2 * 200 * 1.1, currency: 'chaos' } },
    });
  });
});

describe('a currency with no rate', () => {
  it('is not comparable and stands apart', () => {
    const unknown = found({ id: 'unknown', amount: 1, currency: 'vaal' });
    const known = found({ id: 'known', amount: 1, currency: 'divine', door: 1 });

    const held = heldToCap([unknown, known], { divine: divines(1) });

    expect(unknown.price).toEqual({ kind: 'not-comparable', asked: money(1, 'vaal') });
    expect(held).toEqual({ within: [known], aboveCap: 0, notComparable: [unknown] });
  });

  it('is what a rate of 0 is too: no listing is worth nothing, which any cap would let through', () => {
    const rates = ratesPoe1({ chaos: 1, divine: 200, vaal: 0 });

    expect(divineOf(money(5, 'vaal'), rates)).toBeNull();
    expect(listingPriceOf(money(5, 'vaal'), 0, rates).kind).toBe('not-comparable');
    expect(divineOf(money(50, 'chaos'), rates)).toBe(0.25);
  });
});

describe('no rates', () => {
  it('refuse a cap before any search', async () => {
    const market = fakeMarket();
    market.rates.next(refusal('other'));
    const caller = { purpose: 'pob upgrades Ring 1', build: null, game: 'poe2' } as const;

    const answer = await market.port.rates(caller, new AbortController().signal);
    const cap = capOf(divines(5), answer.ok ? answer : null, 'poe2');

    expect(cap).toEqual({
      ok: false,
      error: { code: 'no-rates', text: 'no rates, so a cap cannot be held' },
    });
    expect(market.calls().search).toBe(0);
  });

  it('are the rates of the other game too, and a PoE1 table with no divine', () => {
    const caps = [
      capOf(divines(5), recordedRates('poe1'), 'poe2'),
      capOf(divines(5), recordedRates('poe2'), 'poe1'),
      capOf(divines(5), ratesPoe1({ chaos: 1 }), 'poe1'),
    ];

    expect(caps.map((cap) => cap.ok)).toEqual([false, false, false]);
  });

  it('leave a row the price the door knows, and one in divine its own', () => {
    expect(listingPriceOf(money(50, 'chaos'), 4.7, null)).toMatchObject({ divine: 4.7 });
    expect(listingPriceOf(money(3, 'divine'), null, null)).toMatchObject({ divine: 3 });
    expect(listingPriceOf(money(50, 'chaos'), null, null).kind).toBe('not-comparable');
  });
});
