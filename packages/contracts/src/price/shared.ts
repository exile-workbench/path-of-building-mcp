// The price members PriceRun and PriceAnswer share (S1 R12, R13): status, basis, price, band, floor, spend, rates, listing rows.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { ChaosSchema, type Chaos, type Divine } from '../common/amounts.ts';
import {
  CurrencyIdSchema,
  ListingIdSchema,
  type CurrencyId,
  type Game,
  type ListingId,
  type QueryId,
} from '../common/ids.ts';

export type PriceStatus = 'ok' | 'insufficient_data' | 'no-market';

const priceStatusRaw = z.enum(['ok', 'insufficient_data', 'no-market']);
export const PriceStatusSchema: z.ZodType<PriceStatus> = priceStatusRaw satisfies SameType<
  PriceStatus,
  typeof priceStatusRaw
>;

export type PriceBasis = 'band' | 'anchor' | 'exchange';

const priceBasisRaw = z.enum(['band', 'anchor', 'exchange']);
export const PriceBasisSchema: z.ZodType<PriceBasis> = priceBasisRaw satisfies SameType<
  PriceBasis,
  typeof priceBasisRaw
>;

/** The headline, always in chaos. */
export type ChaosPrice = {
  readonly amount: Chaos;
  readonly currency: 'chaos';
};

const chaosPriceRaw = z.strictObject({
  amount: ChaosSchema,
  currency: z.literal('chaos'),
});
export const ChaosPriceSchema: z.ZodType<ChaosPrice> = chaosPriceRaw satisfies SameType<
  ChaosPrice,
  typeof chaosPriceRaw
>;

/** A chaos range; `low <= high` is checked by `checkOrderedRange` in rules.ts. */
export type Band = {
  readonly low: Chaos;
  readonly high: Chaos;
};

const bandRaw = z.strictObject({
  low: ChaosSchema,
  high: ChaosSchema,
});
export const BandSchema: z.ZodType<Band> = bandRaw satisfies SameType<Band, typeof bandRaw>;

/** One identical stranger ask of a thin anchor (S4 R32, D-173): its own amount and currency, and in chaos. */
export type InfoAsk = {
  readonly chaos: Chaos;
  readonly amount: number;
  readonly currency: CurrencyId;
};

const infoAskRaw = z.strictObject({
  chaos: ChaosSchema,
  amount: z.number().min(0),
  currency: CurrencyIdSchema,
});

/**
 * A band the run holds as information only, with its reason (PriceRun `info`). On a thin anchor (D-173) the band is
 * the similar items' market (R31's relaxed band) and `asks` the identical stranger asks, cheapest first.
 */
export type InfoBand = Band & {
  readonly reason: string;
  readonly asks?: readonly InfoAsk[];
};

const infoBandRaw = z.strictObject({
  low: ChaosSchema,
  high: ChaosSchema,
  reason: z.string(),
  asks: z.array(infoAskRaw).min(1).exactOptional(),
});
export const InfoBandSchema: z.ZodType<InfoBand> = infoBandRaw satisfies SameType<
  InfoBand,
  typeof infoBandRaw
>;

export type FloorSubset = {
  readonly dropped: string;
  readonly total: number;
  readonly comparables: number;
  readonly low: Chaos | null;
  readonly failed?: boolean;
};

const floorSubsetRaw = z.strictObject({
  dropped: z.string(),
  total: z.int().min(0),
  comparables: z.int().min(0),
  low: ChaosSchema.nullable(),
  failed: z.boolean().exactOptional(),
});
export const FloorSubsetSchema: z.ZodType<FloorSubset> = floorSubsetRaw satisfies SameType<
  FloorSubset,
  typeof floorSubsetRaw
>;

export type FloorAsk = {
  readonly chaos: Chaos;
  readonly amount: number;
  readonly currency: CurrencyId;
  readonly indexed: string;
};

const floorAskRaw = z.strictObject({
  chaos: ChaosSchema,
  amount: z.number().min(0),
  currency: CurrencyIdSchema,
  indexed: z.string(),
});
export const FloorAskSchema: z.ZodType<FloorAsk> = floorAskRaw satisfies SameType<
  FloorAsk,
  typeof floorAskRaw
>;

/** The identity floor as PriceRun holds it. PriceAnswer cuts it to a `Band`. */
export type Floor = Band & {
  readonly droppedIdentity: readonly string[];
  readonly presenceOnly?: boolean;
  readonly subsets?: readonly FloorSubset[];
  readonly asks: readonly FloorAsk[];
};

const floorRaw = z.strictObject({
  low: ChaosSchema,
  high: ChaosSchema,
  droppedIdentity: z.array(z.string()),
  presenceOnly: z.boolean().exactOptional(),
  subsets: z.array(FloorSubsetSchema).exactOptional(),
  asks: z.array(FloorAskSchema),
});
export const FloorSchema: z.ZodType<Floor> = floorRaw satisfies SameType<Floor, typeof floorRaw>;

/** What the run paid: at most 14 searches (the identity path's 10, the held rolls' retry, 2 currency sweeps, one asked ahead in vain). */
export type Spend = {
  readonly searches: number;
  readonly fetches: number;
};

const spendRaw = z.strictObject({
  // S4's largest run: 10 identity searches, the held rolls' retry, 2 currency sweeps and one asked ahead in vain (S4 R11, R13, R48, R49).
  searches: z.int().min(0).max(14),
  fetches: z.int().min(0),
});
export const SpendSchema: z.ZodType<Spend> = spendRaw satisfies SameType<Spend, typeof spendRaw>;

/**
 * Chaos per unit of the currencies the run converted through (R13). Member names are S8's. `exalted` is absent on a
 * PoE1 run whose pass has no exalted rate: PoE1 prices read none; a PoE2 run always holds it (rules.ts).
 */
export type Rates = {
  readonly divine: Chaos;
  readonly exalted?: Chaos;
};

const ratesRaw = z.strictObject({
  divine: ChaosSchema.refine((n) => n > 0, 'a rate is above 0'),
  exalted: ChaosSchema.refine((n) => n > 0, 'a rate is above 0').exactOptional(),
});
export const RatesSchema: z.ZodType<Rates> = ratesRaw satisfies SameType<Rates, typeof ratesRaw>;

/**
 * Where the rates came from, as `page-price-item-poe2.json` records it: `archived` (an archived pass, `overviewId` its row)
 * or `held` (a pass still downloading, no `overviewId`). Member names are S8's. S37 R6, R9: `cx-digest` (GGG's hourly
 * exchange digest, `downloadedMs` the hour's end) or `trade-exchange` (live bulk-exchange offers) when poe.ninja has none.
 */
export type RatesFrom = {
  readonly source: 'archived' | 'held' | 'cx-digest' | 'trade-exchange';
  readonly downloadedMs: number;
  readonly bodySha256: string;
  readonly overviewId?: number;
};

const ratesFromRaw = z.strictObject({
  source: z.enum(['archived', 'held', 'cx-digest', 'trade-exchange']),
  downloadedMs: z.int().min(0),
  bodySha256: z.string().regex(/^[0-9a-f]{64}$/),
  overviewId: z.int().min(0).exactOptional(),
});
export const RatesFromSchema: z.ZodType<RatesFrom> = ratesFromRaw satisfies SameType<
  RatesFrom,
  typeof ratesFromRaw
>;

/** A stack priced per unit: its size and total (chaos). */
export type Stack = {
  readonly size: number;
  readonly total: Chaos;
};

const stackRaw = z.strictObject({
  size: z.int().min(1),
  total: ChaosSchema,
});
export const StackSchema: z.ZodType<Stack> = stackRaw satisfies SameType<Stack, typeof stackRaw>;

/** The unidentified-unique candidates: 1..20 names. */
const uniqueCandidatesRaw = z.array(z.string()).min(1).max(20);
export const UniqueCandidatesSchema: z.ZodType<readonly string[]> =
  uniqueCandidatesRaw satisfies SameType<readonly string[], typeof uniqueCandidatesRaw>;

/** S4 R13: a line whose small whole roll the answering search asked for lower than the item has; `min` null = any roll. */
export type LowerRoll = { readonly text: string; readonly min: number | null };

const lowerRollsRaw = z
  .array(z.strictObject({ text: z.string(), min: z.number().nullable() }))
  .min(1);
export const LowerRollsSchema: z.ZodType<readonly LowerRoll[]> = lowerRollsRaw satisfies SameType<
  readonly LowerRoll[],
  typeof lowerRollsRaw
>;

export type ShownUnit = 'exalted' | 'chaos' | 'divine';

export type ShownRange = {
  readonly low: number;
  readonly high: number;
};

/**
 * `asks`: a thin anchor's identical asks in the shown unit, cheapest first (D-173); `unit`, present with them only,
 * the unit of `low` and `high` (the similar items' band), picked by its own low.
 */
export type ShownInfo = ShownRange & {
  readonly unit?: ShownUnit;
  readonly reason: string;
  readonly asks?: readonly number[];
};

/** The answer's numbers in the shown unit (PriceAnswer `shown`, computed by S4's showPrice). */
export type Shown = {
  readonly unit: ShownUnit;
  readonly price: number | null;
  /** S21 R39: `price` is the smallest step shown, the real one lies under it. */
  readonly priceUnder?: true;
  readonly band: ShownRange | null;
  readonly info: ShownInfo | null;
  readonly stack?: { readonly size: number; readonly total: number };
  /** S21 R6: the headline in the other unit, present when `price` is non-null and the value is at least 0.1 (Q8). */
  readonly alt?: ShownAlt;
  /** S21 R6: the market strip, present when the run's comparables are above 0; `asks` in `unit`. */
  readonly market?: ShownMarket;
};

export type ShownAlt = { readonly amount: number; readonly unit: ShownUnit };

export type ShownMarket = {
  readonly asks: number | null;
  readonly comparables: number;
  readonly outliers: number;
  readonly own: number;
};

const shownRaw = z.strictObject({
  unit: z.enum(['exalted', 'chaos', 'divine']),
  price: z.number().min(0).nullable(),
  priceUnder: z.literal(true).exactOptional(),
  band: z.strictObject({ low: z.number().min(0), high: z.number().min(0) }).nullable(),
  info: z
    .strictObject({
      low: z.number().min(0),
      high: z.number().min(0),
      unit: z.enum(['exalted', 'chaos', 'divine']).exactOptional(),
      reason: z.string(),
      asks: z.array(z.number().min(0)).min(1).exactOptional(),
    })
    .nullable(),
  stack: z.strictObject({ size: z.int().min(1), total: z.number().min(0) }).exactOptional(),
  alt: z
    .strictObject({ amount: z.number().min(0), unit: z.enum(['exalted', 'chaos', 'divine']) })
    .exactOptional(),
  market: z
    .strictObject({
      asks: z.number().min(0).nullable(),
      comparables: z.int().min(1),
      outliers: z.int().min(0),
      own: z.int().min(0),
    })
    .exactOptional(),
});
export const ShownSchema: z.ZodType<Shown> = shownRaw satisfies SameType<Shown, typeof shownRaw>;

/** S21 R8: a provisional price is Shown with `info` null, so every member of a progress frame is bounded. */
export type ProvisionalShown = Omit<Shown, 'info'> & {
  readonly info: null;
  /** S20 R33: what `shown` was made from, as an answer carries it, so the card converts both alike. */
  readonly chaos?: ProvisionalChaos;
};
type ProvisionalChaos = {
  readonly price: Chaos;
  readonly band: Band;
  readonly rates: Rates;
  readonly marketAsks?: Chaos;
};

const provisionalShownRaw = shownRaw.extend({
  info: z.null(),
  chaos: z
    .strictObject({
      price: ChaosSchema,
      band: bandRaw,
      rates: ratesRaw,
      marketAsks: ChaosSchema.exactOptional(),
    })
    .exactOptional(),
});
export const ProvisionalShownSchema: z.ZodType<ProvisionalShown> =
  provisionalShownRaw satisfies SameType<ProvisionalShown, typeof provisionalShownRaw>;

/** One kept (or outlier) listing of the run, in its own currency and in chaos. */
export type PriceListing = {
  readonly id: ListingId;
  readonly chaos: Chaos;
  readonly amount: number;
  readonly currency: CurrencyId;
  readonly indexed: string | null;
  readonly online: boolean;
};

const priceListingRaw = z.strictObject({
  id: ListingIdSchema,
  chaos: ChaosSchema,
  amount: z.number().min(0),
  currency: CurrencyIdSchema,
  indexed: z.string().nullable(),
  online: z.boolean(),
});
export const PriceListingSchema: z.ZodType<PriceListing> = priceListingRaw satisfies SameType<
  PriceListing,
  typeof priceListingRaw
>;

/**
 * The members PriceRun and PriceAnswer both hold, the subject of the R15 and R16 rules in rules.ts.
 * `floor` is the answer's cut: a PriceRun floor carries more and still fits.
 */
export type SharedPriceMembers = {
  readonly game: Game;
  readonly rates: Rates;
  readonly status: PriceStatus;
  readonly price: ChaosPrice | null;
  readonly divine: Divine | null;
  readonly basis: PriceBasis | null;
  readonly band: Band | null;
  readonly floor: Band | null;
  readonly comparables: number;
  readonly queryId: QueryId | null;
  readonly rung: number | null;
  readonly spend: Spend;
  readonly warnings: readonly string[];
  readonly thin?: true;
  readonly stack?: Stack;
  readonly uniqueCandidates?: readonly string[];
  readonly unidentified?: true;
};
