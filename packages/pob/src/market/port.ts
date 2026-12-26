// The market's one way to the daemon (a port, its adapter is the daemon's pob module): five doors, the copy writer and the item names.
import type {
  AgentItemFiltersAnswer,
  AgentItemFiltersRequest,
  AgentNinjaPricesAnswer,
  AgentNinjaPricesPoe2Answer,
  AgentNinjaPricesRequest,
  AgentPriceItemAnswer,
  AgentPriceItemAnswerPoe1,
  AgentRatesAnswer,
  AgentRatesPoe1Answer,
  AgentSearchAnswer,
  AgentSearchRequest,
  Game,
  ListingId,
  Money,
  Spend,
} from '@exile-workbench/contracts';
import type { EquippedItem } from '../engine/protocol.ts';

/** What every door call carries. The wire lets `build` and `game` out, and an absent game is PoE1 there: here all three are said. */
export type MarketCaller = {
  /** For example `pob upgrades Ring 1`. */
  readonly purpose: string;
  /** The build's id, never its label: a label can hold a character's name. Null when no build is asked about (`price` of a text or a handle). */
  readonly build: string | null;
  readonly game: Game;
};

/** A door's own request with the caller's three members required. */
type AskOf<Request> = Omit<Request, keyof MarketCaller> & MarketCaller;

/** An archive answer up to this age is taken. Said each time: the doors' own default is 60 minutes, a look takes 15. */
type TakesAge = { readonly maxAgeMinutes: number };

export type SearchAsk = Omit<AskOf<AgentSearchRequest>, keyof TakesAge> &
  TakesAge & {
    /** The port leaves the user's own listings out, as the price door does. Whose they are stays with it. */
    readonly leaveOutOwn?: true;
  };
export type NinjaAsk = AskOf<AgentNinjaPricesRequest>;
export type ItemFiltersAsk = AskOf<AgentItemFiltersRequest>;

/** What is priced: an item's advanced copy, or a fetched listing of either game. */
export type PriceForm =
  | { readonly kind: 'text'; readonly itemText: string }
  | {
      readonly kind: 'listing';
      /** The port always leaves this listing out of the asks it counts, so no caller can forget it. */
      readonly listingId: ListingId;
      /** As it was fetched. */
      readonly item: Readonly<Record<string, unknown>>;
      readonly asked: Money;
    };

export type PriceAsk = MarketCaller &
  TakesAge & {
    readonly form: PriceForm;
    /** The most searches this ask may spend, the currency sweep included, `HELD_RETRY` beside them. */
    readonly maxSearches: number;
  };

/** An item of a build and what its copy must not take over from PoB. */
export type ItemCopyAsk = {
  readonly game: Game;
  /** As PoB holds it. */
  readonly item: EquippedItem;
  /** The daemon's own words for PoB's `name` and `base`. */
  readonly name: string;
  readonly base: string;
  /** The `text` of each line with no filter: the copy leaves it out, the answer names it. */
  readonly leaveOut: readonly string[];
};

/** Why the daemon gave no answer. `bank` always names the wait, `part-off` and `no-league` end by no wait. */
export type MarketRefusal = {
  readonly ok: false;
  /** For the reader as it is. A `part-off` names the part. */
  readonly text: string;
  /** What this call paid before it was refused. */
  readonly spend: Spend;
} & (
  | { readonly kind: 'bank'; readonly retryAfterS: number }
  | { readonly kind: 'part-off' | 'no-league'; readonly retryAfterS: null }
  /** `ggg`: the site refused, its session included. `other`: a bad request, a deadline, a missing store or table. */
  | { readonly kind: 'ggg' | 'other'; readonly retryAfterS: number | null }
);

/** A door's own answer, which holds `ok: true`, or the refusal. */
export type MarketAnswer<Answer extends { readonly ok: true }> = Answer | MarketRefusal;

/** PoE2 has `game` and `rates` in it, PoE1 has neither: `'game' in answer` tells them apart. */
export type PriceDoorAnswer = AgentPriceItemAnswer | AgentPriceItemAnswerPoe1;
/** Chaos per unit by trade id in both games. PoE2 has `game` and `perDivine` in it. */
export type RatesAnswer = AgentRatesAnswer | AgentRatesPoe1Answer;
/** One price an item, in the order asked. PoE2 has `game` in it, and its prices hold `exalted`. */
export type NinjaAnswer = AgentNinjaPricesAnswer | AgentNinjaPricesPoe2Answer;

export type ItemCopyAnswer = { readonly ok: true; readonly text: string };

/** One name of the daemon's item table. */
export type ItemName = {
  /** As the game writes it, `Mjölner`. */
  readonly name: string;
  /** The one prices are keyed by. */
  readonly refName: string;
  readonly kind: 'item' | 'unique' | 'gem' | 'card';
  /** A unique's bases, empty for the other kinds. */
  readonly bases: readonly string[];
  /** A unique whose lines differ from copy to copy. */
  readonly linesVary?: true;
};

export type NamesAnswer = { readonly ok: true; readonly names: readonly ItemName[] };

/**
 * A function of the port. An expected failure is a `MarketRefusal`. Once the signal is aborted a request still queued
 * is withdrawn unsent, and the call answers when the door knows what it paid, else it rejects with the signal's reason.
 */
export type MarketCall<Ask, Answer extends { readonly ok: true }> = (
  ask: Ask,
  signal: AbortSignal,
) => Promise<MarketAnswer<Answer>>;

export type MarketPort = {
  readonly search: MarketCall<SearchAsk, AgentSearchAnswer>;
  readonly price: MarketCall<PriceAsk, PriceDoorAnswer>;
  readonly rates: MarketCall<MarketCaller, RatesAnswer>;
  readonly ninja: MarketCall<NinjaAsk, NinjaAnswer>;
  readonly itemFilters: MarketCall<ItemFiltersAsk, AgentItemFiltersAnswer>;
  readonly itemCopy: MarketCall<ItemCopyAsk, ItemCopyAnswer>;
  readonly names: MarketCall<{ readonly game: Game }, NamesAnswer>;
};
