// Trade2LeaguesAnswer (S1 R9): the loose answer of GET /api/trade2/data/leagues, and parseTrade2Leagues with the error body first.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { LeagueIdSchema, type LeagueId } from '../common/ids.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

export type Trade2League = {
  readonly id: LeagueId;
  readonly realm: string;
  readonly text: string;
  readonly [member: string]: unknown;
};

export type Trade2LeaguesAnswer = {
  readonly result: readonly Trade2League[];
  readonly [member: string]: unknown;
};

const trade2LeaguesAnswerRaw = z.looseObject({
  result: z.array(z.looseObject({ id: LeagueIdSchema, realm: z.string(), text: z.string() })),
});
export const Trade2LeaguesAnswerSchema: z.ZodType<Trade2LeaguesAnswer> =
  trade2LeaguesAnswerRaw satisfies SameType<Trade2LeaguesAnswer, typeof trade2LeaguesAnswerRaw>;

/** Parses a leagues answer: a trade error body, the answer, or a violation of `Trade2LeaguesAnswer`. */
export const parseTrade2Leagues = (
  raw: unknown,
): Result<Trade2LeaguesAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2LeaguesAnswerSchema, 'Trade2LeaguesAnswer', raw);
