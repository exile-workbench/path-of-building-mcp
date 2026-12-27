// An item of a build and a desk over the fake market for the price tests. Test code only.
import { fakeClock } from '@exile-workbench/config/testing';
import {
  AgentNinjaPricesAnswerSchema,
  AgentNinjaPricesPoe2AnswerSchema,
  LeagueIdSchema,
  ListingIdSchema,
  MoneySchema,
  QueryIdSchema,
  type AgentSearchAnswer,
  type Game,
} from '@exile-workbench/contracts';
import { equippedItem } from '../../engine/equipped-item.testkit.ts';
import type { EquippedItem } from '../../engine/protocol.ts';
import {
  fakeMarket,
  madeSearch,
  recordedPrice,
  recordedRates,
  type FakeMarket,
} from '../market.testkit.ts';
import type { NinjaAsk, PriceDoorAnswer } from '../port.ts';
import { SPEND_LIMITS, type StoredListing } from '../types.ts';
import { createAsker, type Asker } from '../waits.ts';
import type { PriceDesk } from './one-item.ts';

/** 2026-08-06 12:00 UTC, some five hours after the recorded poe.ninja pass of PoE2. */
export const NOW_MS = 1_786_017_600_000;

type Part = NonNullable<Parameters<typeof equippedItem>[0]>;

/** The one place a price test builds an item: a rare ring with these lines. */
export const itemOf = (texts: readonly string[], more: Part = {}): EquippedItem =>
  equippedItem({
    slot: 'Ring 1',
    name: 'Rune Loop',
    base: 'Gold Ring',
    lines: texts.map((text) => ({ text, section: 'explicit', understood: true })),
    ...more,
  });

/** A Gold Ring one look found 16 minutes ago. */
export const stored = (): StoredListing => ({
  handle: 'L0123456789',
  game: 'poe2',
  league: LeagueIdSchema.parse('Forbidden Rites'),
  listingId: ListingIdSchema.parse('abc123'),
  item: { typeLine: 'Gold Ring' },
  price: MoneySchema.parse({ amount: 1522.2, currency: 'exalted' }),
  seenAtMs: NOW_MS - 16 * 60_000,
  listedAt: null,
  queryId: QueryIdSchema.parse('q1'),
});

/** The recorded belt, its lines as the filters door was asked for them. */
export const headhunter = (): EquippedItem =>
  itemOf([], {
    slot: 'Belt',
    name: 'Headhunter',
    base: 'Heavy Belt',
    rarity: 'UNIQUE',
    lines: [
      ['implicit', '24% increased Stun Threshold'],
      ['implicit', 'Has 2 Charm Slots'],
      ['explicit', '+59 to maximum Life'],
      ['explicit', '+39 to Strength'],
      ['explicit', '+37 to Dexterity'],
      ['explicit', 'When you kill a Rare monster, you gain its Modifiers for 60 seconds'],
    ].map(([section = '', text = '']) => ({ section, text, understood: true })),
  });

/** A pass that lists these names at these divines, and no other. A name with a level stands as `Name (Level 20)`. */
export const list = (
  market: FakeMarket,
  divines: Readonly<Record<string, number>>,
  /** Those whose line is of corrupted copies. */
  corrupted: readonly string[] = [],
): void => {
  const known = new Map(Object.entries(divines));
  market.ninja.standing(({ items }: NinjaAsk) =>
    AgentNinjaPricesPoe2AnswerSchema.parse({
      ok: true,
      game: 'poe2',
      league: 'Forbidden Rites',
      fetchedAt: '2026-08-06T07:06:40.000Z',
      unit: 'divine',
      perDivine: { chaos: 10, exalted: 800 },
      prices: items.map(({ key, name = '', level }) => {
        const divine = known.get(`${name} (Level ${String(level)})`) ?? known.get(name);
        return {
          key,
          divine: divine ?? null,
          chaos: divine === undefined ? null : divine * 10,
          exalted: divine === undefined ? null : divine * 800,
          variant: null,
          listingCount: null,
          match: divine === undefined ? 'none' : 'exact',
          candidates: [],
          ...(corrupted.includes(name) ? { corrupted: true } : { corrupted: false }),
        };
      }),
    }),
  );
};

/** A pass of PoE1 that has one line of the unique, of this variant. */
export const listVariant = (market: FakeMarket, variant: string): void => {
  market.ninja.standing(({ items }: NinjaAsk) =>
    AgentNinjaPricesAnswerSchema.parse({
      ok: true,
      league: 'Allflame',
      fetchedAt: '2026-08-06T07:06:40.000Z',
      prices: items.map(({ key }) => ({
        key,
        divine: 2,
        chaos: 400,
        variant,
        listingCount: null,
        match: 'exact',
        candidates: [],
      })),
    }),
  );
};

/** What the site lists of a unique's corrupted copies: these asks in chaos, 10 to a divine, the cheapest first. */
export const corruptedFrom = (
  chaos: readonly number[],
  total: number = chaos.length,
): AgentSearchAnswer => {
  const answer = madeSearch({
    ...{ game: 'poe2', queryId: 'corrupted', total },
    listings: chaos.map((amount, at) => ({
      ...{ id: `c${String(at)}`, amount, currency: 'chaos', divine: amount / 10 },
    })),
  });
  return {
    ...answer,
    listings: answer.listings.map((listing) => ({
      ...listing,
      item: { ...listing.item, corrupted: true },
    })),
  };
};

type Desk = {
  readonly market: FakeMarket;
  readonly asker: Asker;
  readonly desk: PriceDesk;
  readonly signal: AbortSignal;
};

export const priceDesk = (
  game: Game = 'poe2',
  searches: number = SPEND_LIMITS.item.searches,
  market: FakeMarket = fakeMarket(),
): Desk => {
  const { clock } = fakeClock();
  const rates = recordedRates(game);
  const asker = createAsker({
    port: market.port,
    clock: { monoMs: clock.now, setTimer: clock.setTimer },
    limits: { searches, fetches: null },
    rates,
    report: () => undefined,
  });
  const caller = { purpose: 'pob price Ring 1', build: 'b0123456789ab', game };
  return {
    market,
    asker,
    desk: { port: market.port, asker, caller, rates, nowMs: () => NOW_MS },
    signal: new AbortController().signal,
  };
};

export const DEAR_REASON =
  'other players list 3 with every modifier of yours, but ask at least twice what similar items cost';

/** The door's answer where identical copies stand far over the similar items. */
export const dearCopies = (): PriceDoorAnswer => ({
  ...recordedPrice('poe2', 'noMarket'),
  ...{ status: 'insufficient_data', warnings: [DEAR_REASON] },
  identical: { asks: [4, 5, 10], unit: 'divine', similar: { low: 26, high: 152, unit: 'exalted' } },
});
