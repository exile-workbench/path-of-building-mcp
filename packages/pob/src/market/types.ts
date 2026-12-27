// What the parts of the market hand each other: the plan of a slot, its query, the looks, the spend limits, a stored listing, a price.
import type {
  AgentItemFilter,
  AgentItemFiltersAnswer,
  AgentNinjaMatch,
  Divine,
  Game,
  LeagueId,
  ListingId,
  Money,
  QueryId,
  Spend,
  Trade2SearchBody,
} from '@exile-workbench/contracts';
import type { LineGain } from '../engine/weights-request.ts';
import type { MarketRefusal } from './port.ts';

// The slot and its weights.

export type AtLeastOne<T> = readonly [T, ...T[]];

/** How one slot is searched. */
export type SlotRow = {
  readonly game: Game;
  /** PoB's slot name, for example 'Ring 1'. */
  readonly slot: string;
  /** PoB's base types this row searches for, for example 'Body Armour'. */
  readonly types: AtLeastOne<string>;
  /** The site's category, for example 'armour.chest'. */
  readonly category: string;
  /** The category's key in PoB's `QueryMods.lua`. */
  readonly queryModsKey: string;
};

/** Why a slot has no row. */
export type SlotRefusal =
  | { readonly code: 'slot-not-searchable'; readonly reason: string }
  /** An empty slot that takes several types was asked for without one. */
  | { readonly code: 'bad-arguments'; readonly reason: string; readonly types: AtLeastOne<string> };

export type SlotLookup =
  | { readonly ok: true; readonly row: SlotRow }
  | { readonly ok: false; readonly refusal: SlotRefusal };

/** `weight` is `gain / value` at 3 significant digits. A line with no gain is none. */
export type WeightedLine = LineGain & { readonly weight: number };

/** A line whose worth is not known: PoB does not read it whole, the score is no number with it, or its middle roll is 0. It is named. One that is read in part and gains is sent too. */
export type UnweighedLine = Pick<LineGain, 'id' | 'text'>;

export type CompleteWeights = {
  readonly complete: true;
  /** The base the lines were put on. */
  readonly base: string;
  readonly lines: readonly WeightedLine[];
  readonly unweighed: readonly UnweighedLine[];
  /** The trade id of every line PoB lists for this kind of item, with a gain or not. */
  readonly ids: readonly string[];
};

/** A list the run ended before. It makes no query: a `SlotPlan` takes `CompleteWeights` only. */
export type UnfinishedWeights = {
  readonly complete: false;
  /** Null when no line was measured yet. */
  readonly base: string | null;
  readonly lines: readonly WeightedLine[];
  readonly unweighed: readonly UnweighedLine[];
  /** Those walked so far. */
  readonly ids: readonly string[];
  /** The last trade id measured, with a gain or not: the repeat goes on after it. Null = from the start. */
  readonly after: string | null;
};

export type Weights = CompleteWeights | UnfinishedWeights;

// The plan of a slot.

/** A minimum the build must not lose. A need of 0 is none. */
export type Need =
  | {
      readonly kind: 'resistance';
      readonly element: 'fire' | 'cold' | 'lightning' | 'chaos';
      readonly min: number;
    }
  | { readonly kind: 'weapon-dps'; readonly min: number }
  /** PoE1: the links of the main skill's group. */
  | { readonly kind: 'links'; readonly min: number };

/** A must-have line the door mapped. One with no filter refuses the command, so it cannot stand here. */
export type MustLine = { readonly text: string; readonly filters: AtLeastOne<AgentItemFilter> };

/** What the character can wear. */
export type WearLimits =
  /** `later: true`: no limit is sent. */
  | { readonly kind: 'later' }
  /** PoE1. */
  | { readonly kind: 'level'; readonly level: number }
  /** PoE2: what the character has with the slot blank, on the weapon set that uses the slot. */
  | {
      readonly kind: 'level-and-attributes';
      readonly level: number;
      readonly str: number;
      readonly dex: number;
      readonly int: number;
    };

/** An amount in the game's small currency: exalted in PoE2, chaos in PoE1. */
export type SmallMoney = { readonly amount: number; readonly currency: 'exalted' | 'chaos' };

/** A cap at the rates of this run. Without rates none can be made. */
export type Cap = {
  /** The caller's own number. What a row's price is held against. */
  readonly divine: Divine;
  /** The query's `price.max`, 10 % above `divine`. The query names no currency: the site takes the game's own. */
  readonly site: SmallMoney;
};

/** Everything a query of one slot is built from. A repair is the same plan with one part changed. */
export type SlotPlan = {
  readonly row: SlotRow;
  readonly weights: CompleteWeights;
  /** The least weighted sum, the worn item's own at first. Null for an empty slot. */
  readonly floor: number | null;
  readonly needs: readonly Need[];
  readonly must: readonly MustLine[];
  readonly limits: WearLimits;
  /** Null when no budget was given, or a repair took it off. */
  readonly cap: Cap | null;
  /** The most weighted lines a query may send, set once the site refused a query as too complex. Absent = as many as fit. */
  readonly maxLines?: number;
};

// The query.

type Range = { readonly min?: number; readonly max?: number };
type Block<Filters> = { readonly filters: Filters };

/** An id and a weight only, or the door's archive cannot tell that two queries ask one question. */
export type WeightFilter = { readonly id: string; readonly value: { readonly weight: number } };

type WeightGroup = {
  readonly type: 'weight';
  /** The floor. */
  readonly value?: { readonly min: number };
  readonly filters: readonly WeightFilter[];
};

export type FilterGroup =
  | { readonly type: 'and'; readonly filters: readonly AgentItemFilter[] }
  /** Any `min` of the filters, for a line the site knows under several ids. */
  | {
      readonly type: 'count';
      readonly value: { readonly min: number };
      readonly filters: readonly AgentItemFilter[];
    };

/** The filter blocks under the site's own names. */
export type QueryFilters = Readonly<
  Record<
    'type_filters',
    Block<{
      readonly category?: { readonly option: string };
      /** Absent = any. */
      readonly rarity?: { readonly option: 'nonunique' | 'unique' };
    }>
  > &
    Record<
      'misc_filters',
      Block<{
        readonly mirrored: { readonly option: 'false' };
        /** Absent = corrupted or not. */
        readonly corrupted?: { readonly option: 'true' };
      }>
    > &
    Partial<
      Record<
        'req_filters',
        Block<{
          readonly lvl: Range;
          readonly str?: Range;
          readonly dex?: Range;
          readonly int?: Range;
        }>
      > &
        Record<'trade_filters', Block<{ readonly price: { readonly max: number } }>> &
        /** A weapon's damage per second: PoE2 in the first, PoE1 in the second. */
        Record<'equipment_filters' | 'weapon_filters', Block<{ readonly dps: Range }>> &
        /** PoE1. */
        Record<'socket_filters', Block<{ readonly links: Range }>>
    >
>;
type QueryHead = {
  /** Instant buyout, the one status the door takes. */
  readonly status: Trade2SearchBody['query']['status'];
  readonly filters: QueryFilters;
};

/**
 * The `query` of a search call. `statgroup.0` is the first group of `stats`, so only a query that opens with the
 * weighted sum can be sorted by it.
 */
export type TradeQuery =
  | {
      readonly query: QueryHead & { readonly stats: readonly [WeightGroup, ...FilterGroup[]] };
      readonly sort: Readonly<Record<'statgroup.0', 'desc'>> | { readonly price: 'asc' };
    }
  /** The uniques of the slot's kind that have the must lines, or for a count every item that has them. */
  | {
      readonly query: QueryHead & { readonly stats: readonly FilterGroup[] };
      readonly sort: { readonly price: 'asc' };
    }
  /** A unique by name and base. */
  | {
      readonly query: QueryHead & { readonly name: string; readonly type: string };
      readonly sort: { readonly price: 'asc' };
    };

// The looks and their limits.

/** The searches of a slot. Also the name of a step that was left out at a limit. */
export type LookId =
  /** Look 1: the biggest weighted sum. */
  | 'best-sum'
  /** Look 2: the lowest price. */
  | 'cheapest'
  /** Look 1 with a higher floor, sent when the site did not count them all, and once more when it still did not. */
  | 'raised-floor'
  | 'raised-again'
  /** The first repair. */
  | 'without-needs'
  /** The uniques that have the must lines. */
  | 'must-unique'
  | 'unique-1'
  | 'unique-2'
  /** The corrupted copies of a unique that is priced by name. */
  | 'corrupted'
  /** The second repair, for its count. */
  | 'without-cap'
  /** The caller's own query. */
  | 'own';

/** A search for uniques: it has no weighted sum. */
export type UniqueLook = Extract<LookId, 'must-unique' | 'unique-1' | 'unique-2' | 'corrupted'>;

/** What a seller asks, held against the rates of this run. */
export type ListingPrice =
  | { readonly kind: 'comparable'; readonly asked: Money; readonly divine: Divine }
  /** No rate for its currency, so it is never called under or above a cap. */
  | { readonly kind: 'not-comparable'; readonly asked: Money };

/** A fetched listing that has a price. It names no seller. */
export type FoundListing = {
  readonly id: ListingId;
  readonly price: ListingPrice;
  /** When it was listed, ISO 8601. Null when the site does not say. */
  readonly listedAt: string | null;
  /** As it was fetched. */
  readonly item: Readonly<Record<string, unknown>>;
};

/** Asked for, yet no `FoundListing`, by the reason. */
export type KeptOut = {
  readonly noPrice: number;
  readonly noAccount: number;
  /** Gone between the search and the fetch. */
  readonly gone: number;
};

export type LookResult = {
  readonly look: LookId;
  readonly queryId: QueryId;
  /** The league it was searched in: the link needs it, and it can change between two looks. */
  readonly league: LeagueId;
  /** What the site counts. Null when it did not say. */
  readonly total: number | null;
  /** The ids the door holds, at most 100: no page lies past them. */
  readonly idsAvailable: number;
  /** The age of the archive answer, 0 when it was searched now. */
  readonly ageMinutes: number;
  /** In the site's order, the rows above the cap included. */
  readonly listings: readonly FoundListing[];
  readonly keptOut: KeptOut;
};

/** The archive age a look takes, in minutes. */
export const LOOK_MAX_AGE_MINUTES = 15;
/** The same of a price: a repeat within this time is answered from the daemon's archive at no search. */
export const PRICE_MAX_AGE_MINUTES = 60;

/** Why the searching ended before it was done. */
export type SearchEnd =
  { readonly kind: 'refused'; readonly refusal: MarketRefusal } | { readonly kind: 'limit' };

/** A filter that was taken off, with what the site counted with it and without it. */
export type Loosened = {
  readonly filter: 'needs' | 'cap';
  /** Both counts are of the items above a raised floor: few are left there by our own doing, so the filter was in nobody's way. */
  readonly aboveRaisedFloor: boolean;
  readonly withIt: number;
  readonly withoutIt: number;
};

/**
 * All items with the must lines, counted once without the budget where a unique can have them. What the searches
 * under the budget found stands beside it, null where the site did not answer.
 */
export type MustCount = {
  readonly any: number;
  readonly rares: number | null;
  readonly uniques: number | null;
};

/** A limit of a `Spend`. `fetches` null = not limited. */
export type SpendLimit = { readonly searches: number; readonly fetches: number | null };

/** The one search a price sends beside its limit, a small whole roll asked again at the game's own rounding. */
export const HELD_RETRY = 1;

export const SPEND_LIMITS: Readonly<
  Record<'slot' | 'build' | 'outfit' | 'own', Spend> & Record<'item' | 'price', SpendLimit>
> = {
  /** `upgrades` for one slot. */
  slot: { searches: 6, fetches: 9 },
  /** `upgrades` for a whole build: 12 slots, then for three of them a higher floor and the lowest price, and one more. Of those three also page 2, and two fetches more. */
  build: { searches: 19, fetches: 23 },
  /** `outfit`: two or three prices of up to 18 slots. */
  outfit: { searches: 36, fetches: 36 },
  /** `search`: one query and its five pages, with room for what is asked again. */
  own: { searches: 2, fetches: 10 },
  /** `price`, one item: the 5 the walk counts and `HELD_RETRY`. */
  item: { searches: 5 + HELD_RETRY, fetches: null },
  /** `price`, the whole command. */
  price: { searches: 60, fetches: null },
} as const;

// A stored listing.

/** `L` and the first 10 hex digits of the SHA-256 over the listing id and the item as fetched. */
export type ListingHandle = `L${string}`;

/** One file of the listings folder. Plain JSON, with no seller's name. */
export type StoredListing = {
  readonly handle: ListingHandle;
  readonly game: Game;
  readonly league: LeagueId;
  /** Kept out of the asks when the handle is priced. */
  readonly listingId: ListingId;
  readonly item: Readonly<Record<string, unknown>>;
  /** As asked. No divine is stored: it holds at the rates of its day only. */
  readonly price: Money;
  /** UTC epoch milliseconds of the last look that held it. */
  readonly seenAtMs: number;
  /** ISO 8601, null when the site does not say. */
  readonly listedAt: string | null;
  /** The search that found it. */
  readonly queryId: QueryId;
};

// A price.

/** A line the price does not count, with the door's reason where it gives one. */
export type NotSearchedLine = AgentItemFiltersAnswer['unmapped'][number];

/** Where a price comes from. */
export type PriceSource =
  /** A searched price. `archive` = a run answered from the daemon's archive. */
  | {
      readonly kind: 'trade' | 'archive';
      /** The asks it rests on. */
      readonly asks: number;
      readonly band: { readonly low: Divine; readonly high: Divine } | null;
    }
  | {
      readonly kind: 'poe.ninja';
      /** Null where poe.ninja counts none. */
      readonly listings: number | null;
      /** `currency-exchange`: the in-game exchange, the trade site does not sell it. */
      readonly soldOn: 'trade-site' | 'currency-exchange';
    };

/** How far a price can be trusted. */
export type PriceCertainty =
  | { readonly kind: 'sure' }
  /** `matched` names what was priced in its place. */
  | {
      readonly kind: 'guess';
      readonly match: Exclude<AgentNinjaMatch, 'exact' | 'none'> | 'shared-name' | 'any-roll';
      readonly matched: string;
    }
  /** Made from another price, for example a skill gem from the uncut gem of its level. `from` names it. */
  | { readonly kind: 'calculated'; readonly from: string };

/** What corrupted copies of a PoE2 unique ask for an instant buyout. */
export type CorruptedCopies =
  | {
      readonly kind: 'listed';
      readonly cheapest: ListingPrice;
      /** The highest ask of those that were read: one low ask can be a bait. */
      readonly dearest: ListingPrice;
      /** How many the two span. */
      readonly read: number;
      /** What the site counts, null where the search was not for them alone. */
      readonly listed: number | null;
    }
  /** `among`: the cheapest listings of either kind that were read. Null = the site has none at all. */
  | { readonly kind: 'none'; readonly among: number | null }
  | { readonly kind: 'not-known'; readonly why: string }
  /** The search for them was cut: the same call again goes on with it. */
  | { readonly kind: 'not-reached'; readonly why: string };

/** Which copies of a PoE2 unique a price is of. `not-said`: poe.ninja's line does not tell. */
export type PricedCopies =
  | { readonly of: 'corrupted' }
  | {
      readonly of: 'not-corrupted' | 'not-said';
      /** Null = not asked yet. */
      readonly corrupted: CorruptedCopies | null;
    };

export type KnownPrice = {
  readonly kind: 'priced';
  readonly divine: Divine;
  /** The same amount in the game's small currency. */
  readonly small: SmallMoney;
  readonly source: PriceSource;
  readonly certainty: PriceCertainty;
  /** Of a PoE2 unique only. */
  readonly copies?: PricedCopies;
  readonly league: LeagueId;
  /** UTC epoch milliseconds of the price itself, never of the answer. */
  readonly atMs: number;
  /** Null = the lines could not be checked. Empty = every line was searched, or it has none. */
  readonly notSearched: readonly NotSearchedLine[] | null;
  /** The door's own. */
  readonly warnings: readonly string[];
};

/** Why there is no price. `text` is for the reader. */
export type NotPriced = { readonly kind: 'not-priced'; readonly text: string } & (
  | {
      readonly code:
        /** Nothing comparable is listed. */
        | 'no-market'
        /** Too few asks for a price. */
        | 'too-few-asks'
        /** Its identical copies are asked for far over what similar items cost: the text names both. */
        | 'identical-asks'
        /** No line of it can be searched. */
        | 'nothing-to-search'
        /** poe.ninja lists no such name. */
        | 'not-listed'
        /** It has no market price by nature: an ordinary support, a quest jewel. */
        | 'never-priced'
        /** An anoint whose recipe, or a good of it, is unknown. */
        | 'recipe-unknown'
        /** The searches or the time ran out before it: ask again. */
        | 'not-reached';
    }
  | { readonly code: 'refused'; readonly refusal: MarketRefusal }
);

/** The price of one item: known with its source, or not priced with the reason and no number. */
export type ItemPrice = KnownPrice | NotPriced;

/** A handle priced: what its seller asks, and apart from it what others ask for such items. */
export type HandlePrice = {
  readonly seller: { readonly price: ListingPrice; readonly seenAtMs: number };
  readonly others: ItemPrice;
};
