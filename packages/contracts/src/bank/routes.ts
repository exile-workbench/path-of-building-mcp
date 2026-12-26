// The bank route schemas (S1 R23, S2 R21): strict request bodies with the old record defaults (TS-DATA-3), strict answers and refusal.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { FamilySchema, type Family } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

/** A grant's priority word, lower-cased. `interactive` is the old name of `click` (S2 Q8). */
export type BankGrantPriority = 'click' | 'interactive' | 'background';

export type BankObserveRequest = {
  readonly family: Family;
  readonly origin: string;
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
};

export type BankObserveAnswer = {
  readonly ok: true;
  readonly observed: boolean;
  readonly burned: number;
};

export type BankGrantRequest = {
  readonly family: Family;
  readonly origin: string;
  readonly priority: BankGrantPriority;
};

export type BankGrantAnswer = {
  readonly granted: boolean;
  readonly waitMs?: number;
};

export type BankRouteRefusal = {
  readonly ok: false;
  readonly error:
    | 'unknown family'
    | 'unknown priority'
    | 'headers must be an object'
    | 'body too large'
    /** Review S2: a grant asked under an origin the background reserve keeps (shop-watch's). */
    | 'reserved origin';
};

// An absent origin, status or headers reads as the old record's default. An explicit null is no absence.
const bankObserveRequestRaw = z.strictObject({
  family: FamilySchema,
  origin: z.string().default(''),
  status: z.int().default(0),
  headers: z.record(z.string(), z.string()).default({}),
});
export const BankObserveRequestSchema: z.ZodType<BankObserveRequest> =
  bankObserveRequestRaw satisfies SameType<BankObserveRequest, typeof bankObserveRequestRaw>;

const bankObserveAnswerRaw = z.strictObject({
  ok: z.literal(true),
  observed: z.boolean(),
  burned: z.int().min(0),
});
export const BankObserveAnswerSchema: z.ZodType<BankObserveAnswer> =
  bankObserveAnswerRaw satisfies SameType<BankObserveAnswer, typeof bankObserveAnswerRaw>;

// The word is matched case-insensitively and kept lower-cased. An absent priority reads `click`.
const bankGrantPrioritySchema = z
  .string()
  .transform((word) => word.toLowerCase())
  .pipe(z.enum(['click', 'interactive', 'background']));

const bankGrantRequestRaw = z.strictObject({
  family: FamilySchema,
  origin: z.string().default(''),
  priority: bankGrantPrioritySchema.default('click'),
});
export const BankGrantRequestSchema: z.ZodType<BankGrantRequest> =
  bankGrantRequestRaw satisfies SameType<BankGrantRequest, typeof bankGrantRequestRaw>;

const bankGrantAnswerRaw = z.strictObject({
  granted: z.boolean(),
  waitMs: z.int().min(0).exactOptional(),
});
export const BankGrantAnswerSchema: z.ZodType<BankGrantAnswer> =
  bankGrantAnswerRaw satisfies SameType<BankGrantAnswer, typeof bankGrantAnswerRaw>;

const bankRouteRefusalRaw = z.strictObject({
  ok: z.literal(false),
  error: z.enum([
    'unknown family',
    'unknown priority',
    'headers must be an object',
    'body too large',
    'reserved origin',
  ]),
});
export const BankRouteRefusalSchema: z.ZodType<BankRouteRefusal> =
  bankRouteRefusalRaw satisfies SameType<BankRouteRefusal, typeof bankRouteRefusalRaw>;

/** Parses a POST /bank/observe body: the value with its defaults or a ContractViolation, never a throw. */
export const parseBankObserveRequest = (
  raw: unknown,
): Result<BankObserveRequest, ContractViolation> =>
  parseWith(BankObserveRequestSchema, 'BankObserveRequest', raw);

/** Parses a bank observe answer: the value or a ContractViolation, never a throw. */
export const parseBankObserveAnswer = (
  raw: unknown,
): Result<BankObserveAnswer, ContractViolation> =>
  parseWith(BankObserveAnswerSchema, 'BankObserveAnswer', raw);

/** Parses a POST /bank/grant body: the value with its defaults or a ContractViolation, never a throw. */
export const parseBankGrantRequest = (raw: unknown): Result<BankGrantRequest, ContractViolation> =>
  parseWith(BankGrantRequestSchema, 'BankGrantRequest', raw);

/** Parses a bank grant answer: the value or a ContractViolation, never a throw. */
export const parseBankGrantAnswer = (raw: unknown): Result<BankGrantAnswer, ContractViolation> =>
  parseWith(BankGrantAnswerSchema, 'BankGrantAnswer', raw);

/** Parses a bank route refusal: the value or a ContractViolation, never a throw. */
export const parseBankRouteRefusal = (raw: unknown): Result<BankRouteRefusal, ContractViolation> =>
  parseWith(BankRouteRefusalSchema, 'BankRouteRefusal', raw);
