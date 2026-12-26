// MyMarketItemsAnswer (S15b R3, D-S15b-2): the answer of GET /hub/data/my-market/items, one item summary per own listing, null when its archive line is unreadable.
import { z } from 'zod';
import { LeagueIdSchema, ListingIdSchema, type LeagueId, type ListingId } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { ItemSummarySchema, type ItemSummary } from './item-summary.ts';

type MyMarketItem = {
  readonly listingId: ListingId;
  readonly item: ItemSummary | null;
};

export type MyMarketItemsAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly items: readonly MyMarketItem[];
  /** TS-MOD-25: present only when the limit cut the oldest listings off. */
  readonly truncated?: true;
};

const myMarketItemsAnswerRaw = z.strictObject({
  ok: z.literal(true),
  league: LeagueIdSchema,
  items: z.array(
    z.strictObject({ listingId: ListingIdSchema, item: ItemSummarySchema.nullable() }),
  ),
  truncated: z.literal(true).exactOptional(),
});
export const MyMarketItemsAnswerSchema: z.ZodType<MyMarketItemsAnswer> =
  myMarketItemsAnswerRaw satisfies SameType<MyMarketItemsAnswer, typeof myMarketItemsAnswerRaw>;
