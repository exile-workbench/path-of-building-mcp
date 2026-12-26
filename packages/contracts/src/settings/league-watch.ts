// S16 R37-R39 (amendment of 09.12.2026): one game's league watch as /status shows it, and the switch and dismiss bodies.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, type Game } from '../common/ids.ts';

/** R37: a game's configured league against the trade site's held list. */
export type LeagueWatch = {
  /** The configured league, '' with none. */
  readonly configured: string;
  readonly list: 'known' | 'unknown';
  /** Whether `configured` is in the held list; null while the list is unknown or no league is configured. */
  readonly listed: boolean | null;
  /** The list's challenge league when it is not `configured` or its variant (A2, A4), else null. */
  readonly offered: string | null;
  /** `offered` is the game's dismissed name (R39). */
  readonly dismissed: boolean;
  /** Wall ms of the held list's read, null with none. */
  readonly readAtMs: number | null;
  /** Wall ms since which no list is held, null while one is. */
  readonly unknownSinceMs: number | null;
  /** The last failed read's one-line reason, null after a good one. */
  readonly error: string | null;
};

const leagueWatchRaw = z.strictObject({
  configured: z.string(),
  list: z.enum(['known', 'unknown']),
  listed: z.boolean().nullable(),
  offered: z.string().nullable(),
  dismissed: z.boolean(),
  readAtMs: z.int().nullable(),
  unknownSinceMs: z.int().nullable(),
  error: z.string().nullable(),
});
export const LeagueWatchSchema: z.ZodType<LeagueWatch> = leagueWatchRaw satisfies SameType<
  LeagueWatch,
  typeof leagueWatchRaw
>;

/** R37: both games' watches. */
export type LeagueWatches = { readonly poe1: LeagueWatch; readonly poe2: LeagueWatch };

const leagueWatchesRaw = z.strictObject({ poe1: LeagueWatchSchema, poe2: LeagueWatchSchema });
export const LeagueWatchesSchema: z.ZodType<LeagueWatches> = leagueWatchesRaw satisfies SameType<
  LeagueWatches,
  typeof leagueWatchesRaw
>;

/** R38, R39: the body of POST /leagues/switch and POST /leagues/dismiss. */
export type LeagueChoice = { readonly game: Game; readonly league: string };

const leagueChoiceRaw = z.strictObject({ game: GameSchema, league: z.string().min(1).max(64) });
export const LeagueChoiceSchema: z.ZodType<LeagueChoice> = leagueChoiceRaw satisfies SameType<
  LeagueChoice,
  typeof leagueChoiceRaw
>;

/** R38, R39: the Ok answer, naming the game and the league now configured (switch) or dismissed. */
export type LeagueChoiceAnswer = {
  readonly ok: true;
  readonly game: Game;
  readonly league: string;
};

const leagueChoiceAnswerRaw = z.strictObject({
  ok: z.literal(true),
  game: GameSchema,
  league: z.string(),
});
export const LeagueChoiceAnswerSchema: z.ZodType<LeagueChoiceAnswer> =
  leagueChoiceAnswerRaw satisfies SameType<LeagueChoiceAnswer, typeof leagueChoiceAnswerRaw>;
