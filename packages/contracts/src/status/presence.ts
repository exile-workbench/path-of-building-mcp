// GamePresenceReport (S1 R21): the strict body of POST /game/presence, with its strict 200 and 400 answers (R27). The daemon stamps receipt time, atMs only orders reports.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, type Game } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

export type GamePresenceReport = {
  readonly running: boolean;
  readonly atMs: number;
  readonly game?: Game;
};

const gamePresenceReportRaw = z.strictObject({
  running: z.boolean(),
  atMs: z.int(),
  game: GameSchema.exactOptional(),
});
export const GamePresenceReportSchema: z.ZodType<GamePresenceReport> =
  gamePresenceReportRaw satisfies SameType<GamePresenceReport, typeof gamePresenceReportRaw>;

/** The answer of POST /game/presence 200, a dropped late report included. */
export type GamePresenceAnswer = {
  readonly ok: true;
};

const gamePresenceAnswerRaw = z.strictObject({ ok: z.literal(true) });
export const GamePresenceAnswerSchema: z.ZodType<GamePresenceAnswer> =
  gamePresenceAnswerRaw satisfies SameType<GamePresenceAnswer, typeof gamePresenceAnswerRaw>;

/** The answer of POST /game/presence 400: the body is no GamePresenceReport. */
export type GamePresenceRefusal = {
  readonly ok: false;
  readonly error: string;
};

const gamePresenceRefusalRaw = z.strictObject({ ok: z.literal(false), error: z.string() });
export const GamePresenceRefusalSchema: z.ZodType<GamePresenceRefusal> =
  gamePresenceRefusalRaw satisfies SameType<GamePresenceRefusal, typeof gamePresenceRefusalRaw>;

/** Parses a presence report: the value or a ContractViolation, never a throw. */
export const parseGamePresenceReport = (
  raw: unknown,
): Result<GamePresenceReport, ContractViolation> =>
  parseWith(GamePresenceReportSchema, 'GamePresenceReport', raw);
