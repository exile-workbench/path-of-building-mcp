// Trade2ExchangeAnswer (S1 R9): the loose answer of POST /api/trade2/exchange, and parseTrade2Exchange with the error body first.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { CurrencyIdSchema, QueryIdSchema, type CurrencyId, type QueryId } from '../common/ids.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

export type Trade2ExchangeOffer = {
  readonly exchange: {
    readonly currency: CurrencyId;
    readonly amount: number;
    readonly [member: string]: unknown;
  };
  readonly item: {
    readonly currency: CurrencyId;
    readonly amount: number;
    readonly stock: number;
    readonly id: string;
    readonly [member: string]: unknown;
  };
  readonly [member: string]: unknown;
};

export type Trade2ExchangeEntry = {
  readonly id: string;
  readonly item: Readonly<Record<string, unknown>> | null;
  readonly listing: {
    readonly indexed?: string;
    readonly account?: Readonly<Record<string, unknown>>;
    readonly offers: readonly Trade2ExchangeOffer[];
    readonly [member: string]: unknown;
  };
  readonly [member: string]: unknown;
};

/** `result` is keyed by GGG's entry key (GGG's empty `[]` parses as `{}`). `total` and `complexity` null = unknown. */
export type Trade2ExchangeAnswer = {
  readonly id: QueryId;
  readonly result: Readonly<Record<string, Trade2ExchangeEntry>>;
  readonly total?: number | null;
  readonly complexity?: number | null;
  readonly [member: string]: unknown;
};

const OfferSchema = z.looseObject({
  exchange: z.looseObject({ currency: CurrencyIdSchema, amount: z.number() }),
  item: z.looseObject({
    currency: CurrencyIdSchema,
    amount: z.number(),
    stock: z.int(),
    id: z.string(),
  }),
});

const EntrySchema = z.looseObject({
  id: z.string(),
  item: z.looseObject({}).nullable(),
  listing: z.looseObject({
    indexed: z.iso.datetime({ offset: true }).exactOptional(),
    account: z.looseObject({}).exactOptional(),
    offers: z.array(OfferSchema),
  }),
});

const ResultRecordSchema = z.record(z.string().min(1).max(128), EntrySchema);

/**
 * GGG writes an empty `result` as `[]` (PHP's empty array): the live answer for a pair nobody lists, recorded
 * 11.12.2026 on a one-hour-old league (`{"id":…,"complexity":null,"result":[],"total":0}`). It is the empty record; a
 * non-empty array still fails at `result`. A preprocess, not a union: a union would hide an entry's issue path.
 */
const emptyArrayAsRecord = (value: unknown): unknown =>
  Array.isArray(value) && value.length === 0 ? {} : value;

const trade2ExchangeAnswerRaw = z.looseObject({
  id: QueryIdSchema,
  result: z.preprocess(emptyArrayAsRecord, ResultRecordSchema),
  total: z.int().nullable().exactOptional(),
  complexity: z.number().nullable().exactOptional(),
});
export const Trade2ExchangeAnswerSchema: z.ZodType<Trade2ExchangeAnswer> =
  trade2ExchangeAnswerRaw satisfies SameType<Trade2ExchangeAnswer, typeof trade2ExchangeAnswerRaw>;

/** Parses an exchange answer: a trade error body, the answer, or a violation of `Trade2ExchangeAnswer`. */
export const parseTrade2Exchange = (
  raw: unknown,
): Result<Trade2ExchangeAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2ExchangeAnswerSchema, 'Trade2ExchangeAnswer', raw);
