// The ApiError schema (TS-MOD-24): the one error body of the daemon's HTTP routes. It never carries a stack.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

/** The stable machine word of an error reply. */
export type ApiErrorCode =
  | 'bad_request'
  | 'not_found'
  | 'conflict'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'internal_error';

export type ApiError = {
  readonly code: ApiErrorCode;
  /** A fixed human sentence per code, never an exception message. */
  readonly message: string;
  /** Short facts about the failure (strings only). No `stack` key. */
  readonly details?: Readonly<Record<string, string>>;
};

const MAX_MESSAGE_LENGTH = 200;

const apiErrorRaw = z.strictObject({
  code: z.enum([
    'bad_request',
    'not_found',
    'conflict',
    'payload_too_large',
    'unsupported_media_type',
    'internal_error',
  ]),
  message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
  details: z
    .record(z.string(), z.string())
    .refine((details) => !('stack' in details), {
      path: ['stack'],
      message: 'details must not carry a stack',
    })
    .exactOptional(),
});
export const ApiErrorSchema: z.ZodType<ApiError> = apiErrorRaw satisfies SameType<
  ApiError,
  typeof apiErrorRaw
>;

/** Parses an error reply body: the value or a ContractViolation, never a throw. */
export const parseApiError = (raw: unknown): Result<ApiError, ContractViolation> =>
  parseWith(ApiErrorSchema, 'ApiError', raw);
