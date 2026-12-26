// Trade2DataAnswer (S1 X35): the loose answer of GET /api/trade2/data/stats and data/items, and parseTrade2Data with the error body first.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

/** Only `result` is held: an array of objects. Every other member, and every member of an entry, passes through. */
export type Trade2DataAnswer = {
  readonly result: readonly Readonly<Record<string, unknown>>[];
  readonly [member: string]: unknown;
};

const trade2DataAnswerRaw = z.looseObject({
  result: z.array(z.looseObject({})),
});
export const Trade2DataAnswerSchema: z.ZodType<Trade2DataAnswer> =
  trade2DataAnswerRaw satisfies SameType<Trade2DataAnswer, typeof trade2DataAnswerRaw>;

/** Parses a data answer: a trade error body, the answer, or a violation of `Trade2DataAnswer`. */
export const parseTrade2Data = (
  raw: unknown,
): Result<Trade2DataAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2DataAnswerSchema, 'Trade2DataAnswer', raw);
