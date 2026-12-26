// The Economy route's contracts (S15c R1, R2): the querystring of GET /hub/data/economy/lines and its answer.
import { z } from 'zod';
import { GameSchema, LeagueIdSchema, type Game, type LeagueId } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';

export type EconomySort = 'name' | 'category' | 'chaos' | 'last7';

/** The parsed querystring: `category` absent or `all` = every block. */
export type EconomyQuery = {
  /** Absent = `poe2` (S31 R9). */
  readonly game?: Game;
  readonly category?: string;
  readonly q?: string;
  readonly sort: EconomySort;
  readonly dir: 'asc' | 'desc';
  readonly limit: number;
  readonly offset: number;
  readonly minChaos: number;
};

export type EconomyRow = {
  readonly category: string;
  readonly name: string;
  readonly variant: string | null;
  readonly chaos: number;
  readonly last7Pct: number | null;
  readonly series: readonly (number | null)[];
  readonly thin: boolean;
  /** A unique whose lines differ from copy to copy: one price for them all. Absent = it is none, or it is not known. */
  readonly linesVary?: true;
};

export type EconomyCategory = {
  readonly category: string;
  readonly lines: number;
  readonly thin: number;
};

export type EconomyAnswer = {
  readonly ok: true;
  readonly league: LeagueId | null;
  readonly state: 'no-league' | 'no-pass' | 'unreadable' | 'ready';
  /** Null exactly when `state` is not `ready`. */
  readonly pass: { readonly id: number; readonly ts: number; readonly downloadedMs: number } | null;
  /** Null exactly when `state` is not `ready`. */
  readonly divineChaos: number | null;
  /** Null while not `ready`, and always for PoE1, whose pass holds no exalted rate (S31 D-S31P-6). */
  readonly exaltedChaos: number | null;
  readonly categories: readonly EconomyCategory[];
  readonly matched: number;
  readonly rows: readonly EconomyRow[];
};

const sortRaw = z.enum(['name', 'category', 'chaos', 'last7']);
// A querystring arrives as strings: the three numbers are coerced, an unknown key is refused.
const economyQueryRaw = z.strictObject({
  game: GameSchema.exactOptional(),
  category: z.string().min(1).max(64).exactOptional(),
  q: z.string().max(100).exactOptional(),
  sort: sortRaw.default('chaos'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(5000).default(500),
  offset: z.coerce.number().int().min(0).default(0),
  minChaos: z.coerce.number().min(0).default(0),
});
export const EconomyQuerySchema: z.ZodType<EconomyQuery> = economyQueryRaw satisfies SameType<
  EconomyQuery,
  typeof economyQueryRaw
>;

const economyCategoryRaw = z
  .strictObject({
    category: z.string(),
    lines: z.int().min(0),
    thin: z.int().min(0),
  })
  .refine((c) => c.thin <= c.lines, { error: 'thin is at most lines', path: ['thin'] });

const economyRowRaw = z.strictObject({
  category: z.string(),
  name: z.string(),
  variant: z.string().nullable(),
  chaos: z.number().positive(),
  last7Pct: z.number().nullable(),
  series: z.array(z.number().nullable()).max(200),
  thin: z.boolean(),
  linesVary: z.literal(true).exactOptional(),
});

const positiveRate = z.number().positive().nullable();

const economyAnswerRaw = z
  .strictObject({
    ok: z.literal(true),
    league: LeagueIdSchema.nullable(),
    state: z.enum(['no-league', 'no-pass', 'unreadable', 'ready']),
    pass: z.strictObject({ id: z.int(), ts: z.int(), downloadedMs: z.int() }).nullable(),
    divineChaos: positiveRate,
    exaltedChaos: positiveRate,
    categories: z.array(economyCategoryRaw),
    matched: z.int().min(0),
    rows: z.array(economyRowRaw),
  })
  .refine((a) => (a.state === 'ready') === (a.pass !== null), {
    error: 'pass is present exactly when state is ready',
    path: ['pass'],
  })
  .refine(
    (a) =>
      (a.state === 'ready') === (a.divineChaos !== null) &&
      (a.state === 'ready' || a.exaltedChaos === null),
    {
      error: 'divineChaos is present exactly when state is ready, exaltedChaos only when ready',
      path: ['divineChaos'],
    },
  );
export const EconomyAnswerSchema: z.ZodType<EconomyAnswer> = economyAnswerRaw satisfies SameType<
  EconomyAnswer,
  typeof economyAnswerRaw
>;
