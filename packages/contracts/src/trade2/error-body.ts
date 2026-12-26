// TradeErrorBody (S1 R5): a trade2 `{"error":{...}}` answer read into code and message, and the TradeError S3 builds from it (X2).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { parseWith } from '../common/parse.ts';
import type { Result } from '../result.ts';
import type { ContractViolation } from '../common/violation.ts';

/** The error answer of any trade2 door. `kind` tells it from a success value. */
export type TradeErrorBody = {
  readonly kind: 'trade-error-body';
  readonly code: number | null;
  readonly message: string;
};

/** The parsed value, not the wire: the wire is read by `parseTradeErrorBody`. */
const tradeErrorBodyRaw = z.strictObject({
  kind: z.literal('trade-error-body'),
  code: z.int().nullable(),
  message: z.string(),
});
export const TradeErrorBodySchema: z.ZodType<TradeErrorBody> = tradeErrorBodyRaw satisfies SameType<
  TradeErrorBody,
  typeof tradeErrorBodyRaw
>;

/** X2: S3 adds the HTTP status and its class to a TradeErrorBody. */
export type TradeError = {
  readonly kind: 'trade-error';
  readonly status: number;
  readonly code: number | null;
  readonly message: string;
  readonly class: 'session' | 'rate-limited' | 'query' | 'other';
};

// An `error` that is an object (an array is not), any other member passing through.
const ErrorEnvelopeSchema = z.looseObject({ error: z.looseObject({}) });

/**
 * Reads a top-level `error` object into a TradeErrorBody, as the old parser did: `code` the integer
 * `code` or null, `message` the string `message` or else the whole `error` as JSON text. No `error`
 * object (absent, null, a string) is a violation at `error`.
 */
export const parseTradeErrorBody = (raw: unknown): Result<TradeErrorBody, ContractViolation> => {
  const envelope = parseWith(ErrorEnvelopeSchema, 'TradeErrorBody', raw);
  if (!envelope.ok) {
    return envelope;
  }
  const { error } = envelope.value;
  const code = error['code'];
  const message = error['message'];
  return {
    ok: true,
    value: {
      kind: 'trade-error-body',
      code: typeof code === 'number' && Number.isInteger(code) ? code : null,
      message: typeof message === 'string' ? message : JSON.stringify(error),
    },
  };
};
