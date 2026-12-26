// The budget of a search (S42 R12, R13): the cap at the rates of this run, a listing's price in divine, and the rows the cap lets through.
import {
  DivineSchema,
  type Divine,
  type Game,
  type Money,
  type Result,
} from '@exile-workbench/contracts';
import type { RatesAnswer } from './port.ts';
import type { Cap, FoundListing, ListingPrice, SmallMoney } from './types.ts';

/** The site converts at its own rates, so it is asked for a little more than the cap (R12). */
const SITE_MARGIN = 1.1;

export type NoRates = { readonly code: 'no-rates'; readonly text: string };

const NO_RATES: NoRates = { code: 'no-rates', text: 'no rates, so a cap cannot be held' } as const;

/** The table's chaos for one unit. A record read by a currency of the site would answer `constructor` too. */
const rateOf = (rates: RatesAnswer, currency: string): number | undefined =>
  new Map<string, number>(Object.entries(rates.rates)).get(currency);

/** One divine in the game's small currency. Null when these are not the game's rates, or hold none. */
const smallPerDivine = (rates: RatesAnswer, game: Game): SmallMoney | null => {
  if (game === 'poe2') {
    return 'perDivine' in rates ? { amount: rates.perDivine.exalted, currency: 'exalted' } : null;
  }
  const amount = 'perDivine' in rates ? undefined : rateOf(rates, 'divine');
  return amount === undefined || amount <= 0 ? null : { amount, currency: 'chaos' };
};

/** The caller's cap for the query and for the rows. `rates` is null when the door gave none. */
export const capOf = (
  divine: Divine,
  rates: RatesAnswer | null,
  game: Game,
): Result<Cap, NoRates> => {
  const small = rates === null ? null : smallPerDivine(rates, game);
  return small === null
    ? { ok: false, error: NO_RATES }
    : {
        ok: true,
        value: {
          divine,
          site: { amount: divine * small.amount * SITE_MARGIN, currency: small.currency },
        },
      };
};

/** A price of nothing is no price: a rate or an amount of 0 would put any item under any cap. */
export const positiveDivine = (amount: number): Divine | null => {
  const read = DivineSchema.safeParse(amount);
  return read.success && read.data > 0 ? read.data : null;
};

/** An amount by the rates table. Null when the table has no rate for its currency. */
export const divineOf = (price: Money, rates: RatesAnswer | null): Divine | null => {
  if (price.currency === 'divine') {
    return positiveDivine(price.amount);
  }
  if (rates === null) {
    return null;
  }
  const perDivine = 'perDivine' in rates ? rates.perDivine.chaos : rateOf(rates, 'divine');
  const perUnit = rateOf(rates, price.currency);
  return perDivine === undefined || perUnit === undefined
    ? null
    : positiveDivine((price.amount * perUnit) / perDivine);
};

/** What a seller asks: the door's own divine first, else the table's (R13). */
export const listingPriceOf = (
  asked: Money,
  doorDivine: number | null,
  rates: RatesAnswer | null,
): ListingPrice => {
  const divine =
    (doorDivine === null ? null : positiveDivine(doorDivine)) ?? divineOf(asked, rates);
  return divine === null
    ? { kind: 'not-comparable', asked }
    : { kind: 'comparable', asked, divine };
};

type ComparableListing = FoundListing & {
  readonly price: Extract<ListingPrice, { kind: 'comparable' }>;
};

/** A page held against the cap, each part in the site's order. */
export type CappedListings = {
  readonly within: readonly ComparableListing[];
  readonly aboveCap: number;
  /** No rate for their currency: told apart, never called under or above the cap. */
  readonly notComparable: readonly FoundListing[];
};

export const heldToCap = (
  listings: readonly FoundListing[],
  cap: Pick<Cap, 'divine'> | null,
): CappedListings => {
  const comparable = listings.flatMap((listing): readonly ComparableListing[] =>
    listing.price.kind === 'comparable' ? [{ ...listing, price: listing.price }] : [],
  );
  const within = comparable.filter(({ price }) => cap === null || price.divine <= cap.divine);
  return {
    within,
    aboveCap: comparable.length - within.length,
    notComparable: listings.filter(({ price }) => price.kind === 'not-comparable'),
  };
};
