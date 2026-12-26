// PoeLeaguesAnswer (S22 R6): GGG's PoE1 `GET /api/leagues?type=main&realm=pc` list, strict on what APT reads, every other member kept.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from '../trade2/error-body.ts';
import { parseTrade2Answer } from '../trade2/error-first.ts';

/** One league as APT reads it (`apt: renderer/src/web/background/Leagues.ts:55-63`): `id`, `rules[].id`, `event`. */
export type PoeLeague = {
  readonly id: string;
  readonly rules: readonly { readonly id: string; readonly [member: string]: unknown }[];
  readonly event?: boolean;
  readonly [member: string]: unknown;
};

/** GGG's order is load-bearing (`wiki: endpoints.md:144-146`): never sorted. */
export type PoeLeaguesAnswer = readonly PoeLeague[];

const poeLeaguesAnswerRaw = z.array(
  z.looseObject({
    id: z.string(),
    rules: z.array(z.looseObject({ id: z.string() })),
    event: z.boolean().exactOptional(),
  }),
);
export const PoeLeaguesAnswerSchema: z.ZodType<PoeLeaguesAnswer> =
  poeLeaguesAnswerRaw satisfies SameType<PoeLeaguesAnswer, typeof poeLeaguesAnswerRaw>;

/** Parses a PoE1 leagues answer: a trade error body, the list, or a violation of `PoeLeaguesAnswer`. */
export const parsePoeLeagues = (
  raw: unknown,
): Result<PoeLeaguesAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(PoeLeaguesAnswerSchema, 'PoeLeaguesAnswer', raw);
