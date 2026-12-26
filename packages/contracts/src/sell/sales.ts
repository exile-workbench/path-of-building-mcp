// SalesRow and SalesAnswer (S15b R1, D-S15b-1): the answer of S12c's GET /sales, moved here from the sales-watch module so the Hub reads it through a contracts type.
import { z } from 'zod';
import { LeagueIdSchema, ListingIdSchema, type LeagueId, type ListingId } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';

/** The newest own ask of a sold listing shop-watch knew, its members as S12a's OwnAsk holds them. */
type SalesAsk = {
  readonly amount: number | null;
  readonly currency: string | null;
  readonly priceType: string | null;
  readonly indexedAtMs: number | null;
};

/** One merchant ledger row: the sale's price before the last-seen ask (S12c R18). */
export type SalesRow = {
  readonly listingId: ListingId;
  readonly soldAt: number;
  readonly price: { readonly amount: number; readonly currency: string };
  readonly chaosValue: number | null;
  readonly rates: { readonly divine: number | null; readonly exalted: number | null };
  /** The history record's item object, loose: the Hub reads it through itemSummaryOf. */
  readonly item: Readonly<Record<string, unknown>>;
  readonly stamped: boolean;
  readonly ask: SalesAsk | null;
};

export type SalesAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly rows: readonly SalesRow[];
  /** The cursor `<soldAt>:<listingId>` of the last row, null on the last page (D-S12cP-5). */
  readonly next: string | null;
};

const salesAskRaw = z.strictObject({
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  priceType: z.string().nullable(),
  indexedAtMs: z.int().nullable(),
});

const salesRowRaw = z.strictObject({
  listingId: ListingIdSchema,
  soldAt: z.int(),
  price: z.strictObject({ amount: z.number(), currency: z.string() }),
  chaosValue: z.number().nullable(),
  rates: z.strictObject({ divine: z.number().nullable(), exalted: z.number().nullable() }),
  item: z.looseObject({}),
  stamped: z.boolean(),
  ask: salesAskRaw.nullable(),
});
export const SalesRowSchema: z.ZodType<SalesRow> = salesRowRaw satisfies SameType<
  SalesRow,
  typeof salesRowRaw
>;

const salesAnswerRaw = z.strictObject({
  ok: z.literal(true),
  league: LeagueIdSchema,
  rows: z.array(SalesRowSchema),
  next: z.string().nullable(),
});
export const SalesAnswerSchema: z.ZodType<SalesAnswer> = salesAnswerRaw satisfies SameType<
  SalesAnswer,
  typeof salesAnswerRaw
>;
