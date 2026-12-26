// The trade site with books of its own (S42 D-S42-5, R20): it answers, refuses and fails by a random plan, archives what it searched and never shows its books to the asker. With the plans and the queries they ask. Test code only.
import type { FakeClock } from '@exile-workbench/config/testing';
import {
  MoneySchema,
  type AgentSearchAnswer,
  type AgentSearchListing,
  type Spend,
} from '@exile-workbench/contracts';
import fc from 'fast-check';
import { fakeMarket, madeSearch, recordedPrice, refusal } from './market.testkit.ts';
import type {
  MarketAnswer,
  MarketPort,
  MarketRefusal,
  PriceAsk,
  PriceDoorAnswer,
  SearchAsk,
} from './port.ts';
import { SPEND_LIMITS, type SpendLimit, type TradeQuery } from './types.ts';

export const MINUTE = 60_000;

/** `floor` makes one query another. */
export const weightQuery = (floor: number): TradeQuery => ({
  query: {
    status: { option: 'securable' },
    filters: {
      type_filters: { filters: { rarity: { option: 'nonunique' } } },
      misc_filters: { filters: { mirrored: { option: 'false' } } },
    },
    stats: [
      {
        type: 'weight',
        value: { min: floor },
        filters: [{ id: 'explicit.stat_3299347043', value: { weight: 1.5 } }],
      },
    ],
  },
  sort: { 'statgroup.0': 'desc' },
});

type Price = { readonly amount: number; readonly currency: string };

/** Divine of one unit by the recorded rates. `vaal` has none. */
const DIVINES = {
  divine: 1,
  chaos: 1 / 10.67,
  exalted: 1 / 761.1,
  alch: 0.05514256 / 10.67,
} as const satisfies Readonly<Record<string, number>>;

/** What a price is worth by the site's own table, infinite when nobody can say. */
export const worthOf = ({ amount, currency }: Price): number =>
  amount * (new Map<string, number>(Object.entries(DIVINES)).get(currency) ?? Infinity);

/** What the site and the bank do with one call. */
type Mood =
  | { readonly kind: 'answers'; readonly rows: readonly Price[] }
  | { readonly kind: 'refuses'; readonly retryAfterS: number | null }
  /** The search is paid, its fetch is not answered. A null wait is a fetch that failed for another reason. */
  | { readonly kind: 'fetch-fails'; readonly retryAfterS: number | null };

export type Step = {
  readonly what: 'search' | 'count' | 'more' | 'price';
  /** Starts with the one before it instead of after it. */
  readonly atOnce: boolean;
  readonly restMs: number;
};

export type Plan = {
  readonly steps: readonly Step[];
  readonly moods: readonly Mood[];
  readonly latencyMs: number;
  readonly cancelAtMs: number | null;
  readonly limits: SpendLimit;
};

const priceArbitrary = (): fc.Arbitrary<Price> =>
  fc.record({
    amount: fc.double({ min: 0.01, max: 2000, noNaN: true }),
    currency: fc.constantFrom('divine', 'chaos', 'exalted', 'alch', 'vaal'),
  });

/** Mostly a wait the asker takes, seldom one that ends the searching. */
const retryArbitrary = (): fc.Arbitrary<number | null> =>
  fc.oneof(
    { weight: 12, arbitrary: fc.integer({ min: 1, max: 60 }) },
    { weight: 2, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.integer({ min: 61, max: 300 }) },
  );

const moodArbitrary = (): fc.Arbitrary<Mood> =>
  fc.oneof(
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constant('answers' as const),
        rows: fc.array(priceArbitrary(), { maxLength: 10 }),
      }),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constantFrom('refuses' as const, 'fetch-fails' as const),
        retryAfterS: retryArbitrary(),
      }),
    },
  );

export const planArbitrary = (): fc.Arbitrary<Plan> =>
  fc.record({
    steps: fc.array(
      fc.record({
        what: fc.constantFrom('search', 'search', 'count', 'more', 'price'),
        atOnce: fc.boolean(),
        restMs: fc.constantFrom(1, 1000, MINUTE),
      }),
      { minLength: 4, maxLength: 24, size: 'max' },
    ),
    moods: fc.array(moodArbitrary(), { minLength: 8, maxLength: 60, size: 'max' }),
    latencyMs: fc.integer({ min: 1, max: 5000 }),
    cancelAtMs: fc.option(fc.integer({ min: 0, max: 300_000 }), { freq: 2 }),
    limits: fc.constantFrom<SpendLimit[]>(
      SPEND_LIMITS.slot,
      SPEND_LIMITS.build,
      SPEND_LIMITS.item,
      SPEND_LIMITS.price,
      { searches: 7, fetches: 4 },
    ),
  });

/** One answer of each kind, read once for all the runs. */
export type Likeness = {
  readonly search: AgentSearchAnswer;
  readonly price: PriceDoorAnswer;
  readonly refused: MarketRefusal;
};

export const likeness = (): Likeness => ({
  search: madeSearch({
    game: 'poe2',
    queryId: 'q',
    total: 200,
    listings: [{ id: 'a', amount: 1, currency: 'divine', divine: 1 }],
  }),
  price: recordedPrice('poe2', 'ringExalted'),
  refused: refusal('other'),
});

export class RandomSite {
  readonly port: Pick<MarketPort, 'search' | 'price'>;
  spend: Spend = { searches: 0, fetches: 0 };
  /** Every call that came, the refused and the withdrawn ones included. */
  calls = 0;
  /** The calls that came before a refusal's time was over, or after one that ended the searching. */
  early = 0;
  /** How often each query was searched, the paid ones only. */
  readonly searched: Map<string, number> = new Map();
  /** The searches each item took, its repeats included. */
  readonly priced: Map<string, number> = new Map();
  readonly #plan: Plan;
  readonly #time: FakeClock;
  readonly #like: Likeness;
  readonly #archivedAt = new Map<string, number>();
  #closedUntil = 0;
  #turn = 0;

  constructor(plan: Plan, time: FakeClock, like: Likeness) {
    this.#plan = plan;
    this.#time = time;
    this.#like = like;
    const market = fakeMarket();
    market.search.standing((ask) => this.search(ask));
    market.price.standing((ask) => this.price(ask));
    this.port = {
      search: async (ask, signal) => {
        await this.onItsWay(signal);
        return market.port.search(ask, signal);
      },
      price: async (ask, signal) => {
        await this.onItsWay(signal);
        return market.port.price(ask, signal);
      },
    };
  }

  private search({ query, offset = 0, maxAgeMinutes }: SearchAsk): MarketAnswer<AgentSearchAnswer> {
    const does = this.nextMood();
    if (does.kind === 'refuses') {
      return this.refuse(does.retryAfterS, this.pay(0, 0));
    }
    const searches = this.searchesFor(JSON.stringify(query), maxAgeMinutes);
    const like = { ...this.#like.search, offset };
    if (does.kind === 'answers') {
      const listings = does.rows.flatMap((row) => this.listings(row));
      return { ...like, listings, spend: this.pay(searches, 1) };
    }
    const { retryAfterS: wait } = does;
    this.close(wait);
    const fetchError = wait === null ? 'egress: 502' : `Retry after ${String(wait)} seconds`;
    return { ...like, listings: [], partial: true, fetchError, spend: this.pay(searches, 0) };
  }

  /**
   * The dearest item there is: it takes all it may and the retry beside them (S4 R13), and a refusal comes
   * when a part is paid.
   */
  private price({ maxSearches, form }: PriceAsk): MarketAnswer<PriceDoorAnswer> {
    const does = this.nextMood();
    const takes = does.kind === 'refuses' ? Math.min(2, maxSearches) : maxSearches + 1;
    const item = JSON.stringify(form);
    this.priced.set(item, (this.priced.get(item) ?? 0) + takes);
    const spend = this.pay(takes, 1);
    return does.kind === 'refuses'
      ? this.refuse(does.retryAfterS, spend)
      : { ...this.#like.price, spend };
  }

  /** On its way for the plan's latency, and withdrawn unsent when it is cancelled there. */
  private async onItsWay(signal: AbortSignal): Promise<void> {
    this.calls += 1;
    this.early += this.#time.clock.now() < this.#closedUntil ? 1 : 0;
    await new Promise<void>((resolve) => {
      const cancel = this.#time.clock.setTimer(this.#plan.latencyMs, resolve);
      signal.addEventListener('abort', () => {
        cancel();
        resolve();
      });
    });
    signal.throwIfAborted();
  }

  private nextMood(): Mood {
    const { moods } = this.#plan;
    const next = moods[this.#turn % moods.length];
    this.#turn += 1;
    // Past the plan the site only answers, or a plan of refusals would never end.
    return next === undefined || this.#turn > moods.length * 3
      ? { kind: 'answers', rows: [] }
      : next;
  }

  private pay(searches: number, fetches: number): Spend {
    this.spend = {
      searches: this.spend.searches + searches,
      fetches: this.spend.fetches + fetches,
    };
    return { searches, fetches };
  }

  private close(seconds: number | null): void {
    if (seconds !== null) {
      this.#closedUntil = seconds > 60 ? Infinity : this.#time.clock.now() + seconds * 1000;
    }
  }

  private refuse(seconds: number | null, spend: Spend): MarketRefusal {
    this.close(seconds);
    return { ...this.#like.refused, kind: 'ggg', retryAfterS: seconds, spend };
  }

  /** 1 when the search has to be paid, 0 when the archive still holds it. */
  private searchesFor(query: string, maxAgeMinutes: number): number {
    const now = this.#time.clock.now();
    const at = this.#archivedAt.get(query);
    if (at !== undefined && now - at <= maxAgeMinutes * MINUTE) {
      return 0;
    }
    this.#archivedAt.set(query, now);
    this.searched.set(query, (this.searched.get(query) ?? 0) + 1);
    return 1;
  }

  /** The door names the divines of its three currencies only. */
  private listings({ amount, currency }: Price): readonly AgentSearchListing[] {
    const unknown = currency === 'vaal' || currency === 'alch';
    return this.#like.search.listings.map((row) => ({
      ...row,
      price: MoneySchema.parse({ amount, currency }),
      divine: unknown ? null : worthOf({ amount, currency }),
    }));
  }
}
