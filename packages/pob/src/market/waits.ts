// The one way the market part asks the trade site: one call at a time, a short refusal waited out, a long one the end of the searching, every call held against the spend limit.
import type { AgentSearchAnswer, AgentSearchListing, Spend } from '@exile-workbench/contracts';
import { listingPriceOf } from './cap.ts';
import type {
  MarketAnswer,
  MarketCaller,
  MarketPort,
  MarketRefusal,
  PriceAsk,
  PriceDoorAnswer,
  RatesAnswer,
  SearchAsk,
} from './port.ts';
import { addSpend, NOTHING_SPENT, SpendLedger } from './spend.ts';
import {
  HELD_RETRY,
  LOOK_MAX_AGE_MINUTES,
  PRICE_MAX_AGE_MINUTES,
  SPEND_LIMITS,
  type FoundListing,
  type KeptOut,
  type LookId,
  type LookResult,
  type SearchEnd,
  type SpendLimit,
} from './types.ts';

/** One search of a slot. `look` names it in the result. */
export type LookAsk = MarketCaller & { readonly look: LookId; readonly query: SearchAsk['query'] };

/** The item to price. How many searches it may take is the asker's to say. */
type ItemPriceAsk = Omit<PriceAsk, 'maxSearches'>;

/** A wait for the bank that goes on now. */
export type MarketWait = {
  /** On the monotonic clock. */
  readonly untilMonoMs: number;
};

/**
 * Every call answers its result or the end of the searching, which holds nothing of a result: a caller that did not ask
 * which one it has does not compile, and `fetchMore` takes only a look that was answered. After a long refusal, a part
 * that is off or no league, every later call answers that same end and sends nothing.
 *
 * A call rejects only with its signal's reason, or on a fault of the port.
 */
export type Asker = {
  readonly search: (ask: LookAsk, signal: AbortSignal) => Promise<LookResult | SearchEnd>;
  /** The page at `offset` of a look that was answered. It costs a fetch and no search. */
  readonly fetchMore: (
    ask: LookAsk,
    page: { readonly after: LookResult; readonly offset: number },
    signal: AbortSignal,
  ) => Promise<LookResult | SearchEnd>;
  /** Starts an item only while the command can pay the most one item takes. */
  readonly price: (ask: ItemPriceAsk, signal: AbortSignal) => Promise<PriceDoorAnswer | SearchEnd>;
  /** What the answers so far say was paid. A call that was cancelled in flight says nothing, so it is not in it. */
  readonly spend: () => Spend;
};

export type AskerDeps = {
  readonly port: Pick<MarketPort, 'search' | 'price'>;
  /** The daemon's monotonic clock. */
  readonly clock: {
    readonly monoMs: () => number;
    readonly setTimer: (ms: number, fn: () => void) => () => void;
  };
  readonly limits: SpendLimit;
  /** Read once for the whole run, null when there are none. */
  readonly rates: RatesAnswer | null;
  /** Told when a wait starts, and null when it is over. */
  readonly report: (wait: MarketWait | null) => void;
};

/** A longer wait ends the searching. */
const LONGEST_WAIT_S = 60;
/** The life of a run: the first page of a look can be this much older when a later one is asked for. */
const RUN_MINUTES = 15;
const PAGE_SIZE = 10;
/** Under 100 listings no id stands here, so the search is a count with no fetch. */
const COUNT_OFFSET = 99;
const COUNT_LOOK: LookId = 'without-cap';
const ITEM_SEARCHES = SPEND_LIMITS.item.searches - HELD_RETRY;

const LIMIT: SearchEnd = { kind: 'limit' } as const;

/** What a run says of its state while it waits. */
export const waitText = ({ untilMonoMs }: MarketWait, nowMonoMs: number): string => {
  const left = Math.max(0, Math.ceil((untilMonoMs - nowMonoMs) / 1000));
  return `waiting for the trade bank, ${String(left)} s left`;
};

/** These refuse every later call too. Any other refusal is of one query or one item, and the next has its chance. */
const refusesAll = ({ kind, retryAfterS }: MarketRefusal): boolean =>
  retryAfterS === null ? kind === 'part-off' || kind === 'no-league' : retryAfterS > LONGEST_WAIT_S;

const FETCH_WAIT = /^Retry after (?<seconds>\d+) seconds$/u;

/** A paid search whose fetch failed, as the refusal it is. */
const failedFetch = ({
  fetchError = 'the fetch failed',
  spend,
}: AgentSearchAnswer): MarketRefusal => {
  const seconds = FETCH_WAIT.exec(fetchError)?.groups?.['seconds'];
  return seconds === undefined
    ? { ok: false, kind: 'other', text: fetchError, retryAfterS: null, spend }
    : {
        ok: false,
        kind: 'bank',
        text: `the bank says wait ${seconds} seconds`,
        retryAfterS: Number(seconds),
        spend,
      };
};

const whyKeptOut = ({ price, seller }: AgentSearchListing): keyof KeptOut | null => {
  if (price === null || price.amount <= 0) {
    return 'noPrice';
  }
  return seller === null ? 'noAccount' : null;
};

const foundOf = (
  listing: AgentSearchListing,
  rates: RatesAnswer | null,
): readonly FoundListing[] => {
  const { id, price, divine, age, item } = listing;
  return price === null || whyKeptOut(listing) !== null
    ? []
    : [{ id, price: listingPriceOf(price, divine, rates), listedAt: age, item }];
};

const lookResultOf = (
  look: LookId,
  answer: AgentSearchAnswer,
  rates: RatesAnswer | null,
): LookResult => {
  const { queryId, league, total, idsAvailable, ageMinutes, offset, listings } = answer;
  const keptOut = listings.map(whyKeptOut);
  const asked = Math.min(PAGE_SIZE, Math.max(0, idsAvailable - offset));
  return {
    look,
    queryId,
    league,
    total,
    idsAvailable,
    ageMinutes,
    listings: listings.flatMap((listing) => foundOf(listing, rates)),
    keptOut: {
      noPrice: keptOut.filter((why) => why === 'noPrice').length,
      noAccount: keptOut.filter((why) => why === 'noAccount').length,
      gone: Math.max(0, asked - listings.length),
    },
  };
};
/** One page of one search. `archivedMinutes` is the age of the search in the daemon's archive, null before it is paid. */
type Page = {
  readonly ask: LookAsk;
  readonly offset: number;
  readonly archivedMinutes: number | null;
  /** A fetch that failed with no time to wait was asked for once more. */
  readonly repeated: boolean;
};

/**
 * The oldest archive answer a look takes, where it is not that of the others. What corrupted copies ask is a price, so it is as old
 * as one may be. The caller's own query is always sent: the archive also answers with a query that is only near to it.
 */
const OLDEST: Partial<Readonly<Record<LookId, number>>> = {
  corrupted: PRICE_MAX_AGE_MINUTES,
  own: 0,
} as const;

/** A paid search is asked for at any age it can have by the end of the run, or the door would pay for it again. */
const searchAskOf = ({ ask, offset, archivedMinutes }: Page): SearchAsk => {
  const { look, purpose, build, game, query } = ask;
  const oldest = OLDEST[look] ?? LOOK_MAX_AGE_MINUTES;
  const maxAgeMinutes = archivedMinutes === null ? oldest : archivedMinutes + RUN_MINUTES + 1;
  return {
    ...{ purpose, build, game, query, offset, maxAgeMinutes },
    // A price never rests on the user's own listings.
    ...(look === 'corrupted' ? { leaveOutOwn: true } : {}),
  };
};

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('aborted', { cause: signal.reason });

/** The promise, or the signal's reason as soon as it is aborted. */
const orAborted = async <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
  const gone = Promise.withResolvers<never>();
  const leave = (): void => {
    gone.reject(abortReason(signal));
  };
  if (signal.aborted) {
    leave();
  }
  signal.addEventListener('abort', leave, { once: true });
  try {
    return await Promise.race([gone.promise, promise]);
  } finally {
    signal.removeEventListener('abort', leave);
  }
};

class MarketAsker {
  readonly #deps: AskerDeps;
  readonly #ledger: SpendLedger;
  /** Settles when the last call that was let in is over. */
  #last: Promise<unknown> = Promise.resolve();
  #ended: SearchEnd | null = null;

  constructor(deps: AskerDeps) {
    this.#deps = deps;
    this.#ledger = new SpendLedger(deps.limits);
  }

  spend(): Spend {
    return this.#ledger.spend();
  }

  /** One call at a time: the spend is known before the next one, and a wait of one is a wait of all. */
  async inTurn<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
    const before = this.#last;
    const mine = (async (): Promise<T> => {
      await before;
      signal.throwIfAborted();
      return run();
    })();
    this.#last = Promise.allSettled([mine]);
    return orAborted(mine, signal);
  }

  async page(first: Page, signal: AbortSignal): Promise<LookResult | SearchEnd> {
    let page = first;
    for (;;) {
      const ask = searchAskOf(page);
      const answer = await this.send(
        { searches: page.archivedMinutes === null ? 1 : 0, fetches: 1 },
        async () => this.#deps.port.search(ask, signal),
        signal,
      );
      if ('end' in answer) {
        return answer.end;
      }
      if (answer.ok && !answer.partial) {
        return lookResultOf(page.ask.look, answer, this.#deps.rates);
      }
      const next = answer.ok
        ? await this.afterFailedFetch(page, answer, signal)
        : ((await this.waitedOut(answer, signal)) ?? page);
      if ('kind' in next) {
        return next;
      }
      page = next;
    }
  }

  /** The same page once more, its search paid, or the end. */
  private async afterFailedFetch(
    page: Page,
    answer: AgentSearchAnswer,
    signal: AbortSignal,
  ): Promise<Page | SearchEnd> {
    const refusal = failedFetch(answer);
    if (page.archivedMinutes !== null && answer.spend.searches > 0) {
      // The archive did not keep the search, so each further ask would pay for it anew.
      return { kind: 'refused', refusal };
    }
    const paid = { ...page, archivedMinutes: answer.ageMinutes };
    if (refusal.retryAfterS === null && !page.repeated) {
      return { ...paid, repeated: true };
    }
    return (await this.waitedOut(refusal, signal)) ?? paid;
  }
  async item(ask: ItemPriceAsk, signal: AbortSignal): Promise<PriceDoorAnswer | SearchEnd> {
    let paid = NOTHING_SPENT;
    while (paid.searches < ITEM_SEARCHES) {
      const maxSearches = ITEM_SEARCHES - paid.searches;
      const answer = await this.send(
        { searches: maxSearches + HELD_RETRY, fetches: 0 },
        async () => this.#deps.port.price({ ...ask, maxSearches }, signal),
        signal,
      );
      if ('end' in answer) {
        return answer.end;
      }
      if (answer.ok) {
        return answer;
      }
      paid = addSpend(paid, answer.spend);
      const end = await this.waitedOut(answer, signal);
      if (end !== null) {
        return end;
      }
    }
    return LIMIT;
  }

  /** The door's answer with its spend counted, or the end when nothing may be sent. `most` is the most it can cost. */
  private async send<Answer extends { readonly ok: true; readonly spend: Spend }>(
    most: Spend,
    call: () => Promise<MarketAnswer<Answer>>,
    signal: AbortSignal,
  ): Promise<MarketAnswer<Answer> | { readonly end: SearchEnd }> {
    if (this.#ended !== null) {
      return { end: this.#ended };
    }
    if (!this.#ledger.covers(most)) {
      return { end: LIMIT };
    }
    signal.throwIfAborted();
    return this.#ledger.count(most, call);
  }

  /** Null once the wait the refusal names is over, else the end of this call. */
  private async waitedOut(refusal: MarketRefusal, signal: AbortSignal): Promise<SearchEnd | null> {
    const { retryAfterS } = refusal;
    if (retryAfterS !== null && retryAfterS <= LONGEST_WAIT_S) {
      // A wait of 0 would ask in a busy loop.
      await this.sleep(Math.max(1, retryAfterS) * 1000, signal);
      return null;
    }
    const end: SearchEnd = { kind: 'refused', refusal };
    if (refusesAll(refusal)) {
      this.#ended = end;
    }
    return end;
  }

  private async sleep(ms: number, signal: AbortSignal): Promise<void> {
    const { clock, report } = this.#deps;
    signal.throwIfAborted();
    const over = Promise.withResolvers<undefined>();
    const cancel = clock.setTimer(ms, () => {
      over.resolve(undefined);
    });
    report({ untilMonoMs: clock.monoMs() + ms });
    try {
      await orAborted(over.promise, signal);
    } finally {
      cancel();
      report(null);
    }
  }
}

/** The asker of one command. `limits` is the command's entry of `SPEND_LIMITS`. */
export const createAsker = (deps: AskerDeps): Asker => {
  const asker = new MarketAsker(deps);
  return {
    search: async (ask, signal) => {
      const offset = ask.look === COUNT_LOOK ? COUNT_OFFSET : 0;
      return asker.inTurn(signal, async () =>
        asker.page({ ask, offset, archivedMinutes: null, repeated: false }, signal),
      );
    },
    fetchMore: async (ask, { after, offset }, signal) =>
      asker.inTurn(signal, async () =>
        asker.page({ ask, offset, archivedMinutes: after.ageMinutes, repeated: false }, signal),
      ),
    price: async (ask, signal) => asker.inTurn(signal, async () => asker.item(ask, signal)),
    spend: () => asker.spend(),
  };
};
