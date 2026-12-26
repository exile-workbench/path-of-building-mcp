// Trade2SearchAnswer (S1 R6): the loose answer of POST /api/trade2/search, and parseTrade2Search with the error body first.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { ListingIdSchema, QueryIdSchema, type ListingId, type QueryId } from '../common/ids.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

// trade2 answers at most 100 ids per search (recorded in probe 34 `r3.json`, 10.10.2026).
const MAX_SEARCH_IDS = 100;

/**
 * `result` keeps GGG's order and is empty when absent. `id` is required when `result` is not empty.
 * `total` null = unknown (absent or JSON null). `total` 10000 means at least 10000: trade2 caps it
 * (recorded 11.10.2026, probe 34 `f/summary.json`).
 */
export type Trade2SearchAnswer = {
  readonly id?: QueryId;
  readonly result: readonly ListingId[];
  readonly total: number | null;
  readonly complexity?: number | null;
  readonly inexact?: boolean;
  readonly [member: string]: unknown;
};

const trade2SearchAnswerRaw = z
  .looseObject({
    id: QueryIdSchema.exactOptional(),
    result: z.array(ListingIdSchema).max(MAX_SEARCH_IDS).default([]),
    total: z.int().min(0).nullable().default(null),
    complexity: z.number().nullable().exactOptional(),
    inexact: z.boolean().exactOptional(),
  })
  .superRefine((answer, ctx) => {
    if (answer.result.length > 0 && answer.id === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'a non-empty search answer has an id',
        path: ['id'],
      });
    }
  });
export const Trade2SearchAnswerSchema: z.ZodType<Trade2SearchAnswer> =
  trade2SearchAnswerRaw satisfies SameType<Trade2SearchAnswer, typeof trade2SearchAnswerRaw>;

/** Parses a search answer: a trade error body, the answer, or a violation of `Trade2SearchAnswer`. */
export const parseTrade2Search = (
  raw: unknown,
): Result<Trade2SearchAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2SearchAnswerSchema, 'Trade2SearchAnswer', raw);
