// CxDigest (S37 R2-R4): the loose body of GGG's hourly currency-exchange digest, unknown members kept (S1 R2).
// GGG's snake_case wire names are kept as they arrive; SameType holds the written type to the schema.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** GGG's snake_case wire members, named as string keys so the written type keeps the wire names. */
type MarketWire = Readonly<Record<'market_pair', readonly string[]>> &
  Readonly<Record<'volume_traded', Readonly<Record<string, number>>>>;

/** One market of one league: the pair of base type ids and how much of each traded in the hour. */
export type CxDigestMarket = MarketWire & {
  readonly league: string;
  readonly [member: string]: unknown;
};

/** `next_change_id` and any other member pass through unread (loose). */
export type CxDigest = {
  readonly markets: readonly CxDigestMarket[];
  readonly [member: string]: unknown;
};
const cxDigestRaw = z.looseObject({
  markets: z.array(
    z.looseObject({
      league: z.string(),
      market_pair: z.array(z.string()),
      volume_traded: z.record(z.string(), z.number()),
    }),
  ),
});

export const CxDigestSchema: z.ZodType<CxDigest> = cxDigestRaw satisfies SameType<
  CxDigest,
  typeof cxDigestRaw
>;
