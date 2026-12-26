// PriceRefusal: every refusal of POST /price (S1 R17) with its reason and HTTP status, one-sender kept for a transport that was not ready.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { SpendSchema, type Spend } from './shared.ts';

export type PriceRefusalReason =
  | 'bad-request'
  | 'not-advanced'
  | 'not-ported'
  | 'not-tradeable'
  | 'line-not-read'
  | 'unmapped-lines'
  | 'no-trade-id'
  | 'unidentified-rare'
  | 'no-searchable-stat'
  | 'budget'
  | 'rate-limited'
  | 'trade-error'
  | 'upstream'
  | 'no-league'
  | 'no-rates'
  | 'no-exchange-prices'
  | 'session-refused'
  | 'store-unavailable'
  | 'no-game-data'
  | 'stopping'
  | 'one-sender';

export const PRICE_REFUSAL_STATUS: Readonly<Record<PriceRefusalReason, 400 | 429 | 502 | 503>> = {
  'bad-request': 400,
  'not-advanced': 400,
  'not-ported': 400,
  'not-tradeable': 400,
  'line-not-read': 400,
  'unmapped-lines': 400,
  'no-trade-id': 400,
  'unidentified-rare': 400,
  'no-searchable-stat': 400,
  budget: 429,
  'rate-limited': 429,
  'trade-error': 502,
  upstream: 502,
  'no-league': 503,
  'no-rates': 503,
  'no-exchange-prices': 503,
  'session-refused': 503,
  'store-unavailable': 503,
  'no-game-data': 503,
  stopping: 503,
  'one-sender': 503,
} as const;

const priceRefusalReasonRaw = z.enum([
  'bad-request',
  'not-advanced',
  'not-ported',
  'not-tradeable',
  'line-not-read',
  'unmapped-lines',
  'no-trade-id',
  'unidentified-rare',
  'no-searchable-stat',
  'budget',
  'rate-limited',
  'trade-error',
  'upstream',
  'no-league',
  'no-rates',
  'no-exchange-prices',
  'session-refused',
  'store-unavailable',
  'no-game-data',
  'stopping',
  'one-sender',
]);
export const PriceRefusalReasonSchema: z.ZodType<PriceRefusalReason> =
  priceRefusalReasonRaw satisfies SameType<PriceRefusalReason, typeof priceRefusalReasonRaw>;

export type PriceRefusal = {
  readonly ok: false;
  readonly error: string;
  readonly reason: PriceRefusalReason;
  readonly retryAfterSec?: number;
  readonly spend?: Spend;
};

const priceRefusalRaw = z
  .strictObject({
    ok: z.literal(false),
    error: z.string(),
    reason: PriceRefusalReasonSchema,
    retryAfterSec: z.int().min(1).exactOptional(),
    spend: SpendSchema.exactOptional(),
  })
  .superRefine((refusal, ctx) => {
    if (PRICE_REFUSAL_STATUS[refusal.reason] === 429 && refusal.retryAfterSec === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['retryAfterSec'],
        message: `a ${refusal.reason} refusal (429) carries retryAfterSec`,
      });
    }
  });
export const PriceRefusalSchema: z.ZodType<PriceRefusal> = priceRefusalRaw satisfies SameType<
  PriceRefusal,
  typeof priceRefusalRaw
>;

/**
 * The rate-limited refusal: retryAfterSec is the bank's gate in whole seconds, at least 1, spend only when the run paid.
 * A non-finite retryAfterMs is a caller bug, not a refusal: it throws.
 */
export const rateLimitedRefusal = (retryAfterMs: number, spend?: Spend): PriceRefusal => {
  if (!Number.isFinite(retryAfterMs)) {
    throw new Error(`rateLimitedRefusal: retryAfterMs is ${String(retryAfterMs)}, not finite`);
  }
  return {
    ok: false,
    error: 'rate limited',
    reason: 'rate-limited',
    retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    ...(spend === undefined ? {} : { spend }),
  };
};
