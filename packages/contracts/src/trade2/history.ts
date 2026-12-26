// Trade2HistoryAnswer (S12c R1): the answer of GET /api/trade2/history/<league>, the merchant's sales, and parseTrade2History with the error body first.
// The PoE1 shape, verified live 2026-09-01 (`old: docs/pricing-mastery/research/sales-ledger/2026-09-01-history-Allflame.json`).
// A record member the schema does not name is dropped, never refused, and `item` passes through whole (GGG's data).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

/** One sale: the listing's `item_id`, the sale `time` (ISO-8601 with an offset), its price and the item object. */
export type Trade2HistoryRecord = {
  // eslint-disable-next-line @typescript-eslint/naming-convention -- GGG's wire member name
  readonly item_id: string;
  readonly time: string;
  readonly price: { readonly amount: number; readonly currency: string };
  readonly item: { readonly [member: string]: unknown };
};

/** Any record that fails refuses the whole answer, never a partial list. */
export type Trade2HistoryAnswer = {
  readonly result: readonly Trade2HistoryRecord[];
};

const RecordSchema = z.object({
  item_id: z.string().min(1),
  time: z.iso.datetime({ offset: true }),
  price: z.object({ amount: z.number(), currency: z.string().min(1) }),
  item: z.looseObject({}),
});

const trade2HistoryAnswerRaw = z.object({ result: z.array(RecordSchema) });
export const Trade2HistoryAnswerSchema: z.ZodType<Trade2HistoryAnswer> =
  trade2HistoryAnswerRaw satisfies SameType<Trade2HistoryAnswer, typeof trade2HistoryAnswerRaw>;

/** Parses a history answer: a trade error body, the answer, or a violation of `Trade2HistoryAnswer`. */
export const parseTrade2History = (
  raw: unknown,
): Result<Trade2HistoryAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2HistoryAnswerSchema, 'Trade2HistoryAnswer', raw);
