// parseTrade2Answer (S1 R5): the one recogniser of every trade2 answer, the error body first, then the success schema.
import type { z } from 'zod';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import { parseTradeErrorBody, type TradeErrorBody } from './error-body.ts';

/**
 * A top-level `error` that is a non-null object wins at any HTTP status, 200 included: a refused query
 * is never read as an empty market. Else `schema` parses the value, its refusal naming `name`.
 */
export const parseTrade2Answer = <T>(
  schema: z.ZodType<T>,
  name: string,
  raw: unknown,
): Result<T | TradeErrorBody, ContractViolation> => {
  const errorBody = parseTradeErrorBody(raw);
  return errorBody.ok ? errorBody : parseWith(schema, name, raw);
};
