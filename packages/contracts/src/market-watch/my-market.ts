// The My market answer: one row per listed own listing, its band in the listing's own currency, the
// reprice verdict and the next cut. Verdict and NextCut are wire types with the members of pricing's market-watch types.
import { z } from 'zod';
import { LeagueIdSchema, ListingIdSchema, type LeagueId, type ListingId } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { PriceStatusSchema, type PriceStatus } from '../price/shared.ts';

export type MyMarketVerdict = {
  readonly action: 'silent' | 'thin' | 'overpriced' | 'underpriced' | 'unsold' | 'ok';
  readonly reason: string;
  readonly target: { readonly amount: number; readonly currency: string } | null;
};

export type MyMarketNextCut = {
  readonly listedHours: number;
  readonly dueInHours: number;
  readonly due: boolean;
  readonly target: number;
};

export type MyMarketRow = {
  readonly listingId: ListingId;
  readonly firstSeenMs: number;
  readonly ask: {
    readonly amount: number | null;
    readonly currency: string | null;
    readonly priceType: string | null;
  } | null;
  /** The newest run's price and band, null together: `price` is what the item likely sells at, at or under `low`. */
  readonly band: {
    readonly price: number;
    readonly low: number;
    readonly high: number;
    readonly currency: string;
  } | null;
  readonly status: PriceStatus | null;
  readonly checkTs: number | null;
  readonly comparablesN: number | null;
  readonly verdict: MyMarketVerdict;
  readonly nextCut: MyMarketNextCut | null;
  readonly deferredUntil: number | null;
  readonly priced: 'never' | 'cold-start' | 'replay';
  /** The listing's sale by the one sold rule, null when unsold. */
  readonly sold: { readonly at: number; readonly amount: number; readonly currency: string } | null;
};

export type MyMarketAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly rows: readonly MyMarketRow[];
  /** TS-MOD-25: present only when the limit cut the oldest listings off. */
  readonly truncated?: true;
};

const amount = z.number().min(0);

const verdictRaw = z.strictObject({
  action: z.enum(['silent', 'thin', 'overpriced', 'underpriced', 'unsold', 'ok']),
  reason: z.string(),
  target: z.strictObject({ amount, currency: z.string() }).nullable(),
});

const nextCutRaw = z.strictObject({
  listedHours: z.int().min(0),
  dueInHours: z.int().min(0),
  due: z.boolean(),
  target: amount,
});

const myMarketRowRaw = z.strictObject({
  listingId: ListingIdSchema,
  firstSeenMs: z.int(),
  ask: z
    .strictObject({
      amount: amount.nullable(),
      currency: z.string().nullable(),
      priceType: z.string().nullable(),
    })
    .nullable(),
  band: z
    .strictObject({ price: amount, low: amount, high: amount, currency: z.string() })
    .nullable(),
  status: PriceStatusSchema.nullable(),
  checkTs: z.int().nullable(),
  comparablesN: z.int().min(0).nullable(),
  verdict: verdictRaw,
  nextCut: nextCutRaw.nullable(),
  deferredUntil: z.int().nullable(),
  priced: z.enum(['never', 'cold-start', 'replay']),
  sold: z.strictObject({ at: z.int(), amount, currency: z.string() }).nullable(),
});

const myMarketAnswerRaw = z.strictObject({
  ok: z.literal(true),
  league: LeagueIdSchema,
  rows: z.array(myMarketRowRaw),
  truncated: z.literal(true).exactOptional(),
});
export const MyMarketAnswerSchema: z.ZodType<MyMarketAnswer> = myMarketAnswerRaw satisfies SameType<
  MyMarketAnswer,
  typeof myMarketAnswerRaw
>;
