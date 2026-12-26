// S16 R24: the answer of GET /trade2/account, the session's account as name#NNNN or null.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

export type TradeAccountAnswer = {
  readonly ok: true;
  readonly account: string | null;
};

/** A PoE account name with its discriminator, as `Name#1234`. */
const TRADE_ACCOUNT_PATTERN = /^[^\s#/]{1,32}#\d{4}$/u;

const tradeAccountAnswerRaw = z.strictObject({
  ok: z.literal(true),
  account: z.string().regex(TRADE_ACCOUNT_PATTERN).nullable(),
});
export const TradeAccountAnswerSchema: z.ZodType<TradeAccountAnswer> =
  tradeAccountAnswerRaw satisfies SameType<TradeAccountAnswer, typeof tradeAccountAnswerRaw>;
