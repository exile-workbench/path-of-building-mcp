// GET /v1/agent/builds and GET /v1/agent/builds/summary (S35 R13, R14): the strict query and both answers over the exported build archive.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, LeagueIdSchema, type Game, type LeagueId } from '../common/ids.ts';
import type { PartialView } from './partial.ts';
import { agentLabel } from './search.ts';

type Ctx = z.core.$RefinementCtx;

const LABEL = 128;
/** A coerced query integer refused in the old wire's words (`limit must be an integer 1..500`, the fixture's `errors`). */
const queryInt = (lo: number, hi: number) => {
  const error = `must be an integer ${String(lo)}..${String(hi)}`;
  return z.coerce.number({ error }).int({ error }).min(lo, { error }).max(hi, { error });
};

/** The list door's query: `game` required, the defaults filled (`limit` 50, `offset` 0, `includePob` false). */
export type AgentBuildsQuery = {
  readonly game: Game;
  readonly account?: string;
  readonly name?: string;
  readonly class?: string;
  readonly skill?: string;
  readonly uses?: string;
  readonly minLevel?: number;
  readonly maxLevel?: number;
  readonly limit: number;
  readonly offset: number;
  readonly includePob: boolean;
};

// A querystring arrives as strings: the numbers are coerced, includePob is `true` or `false`, an unknown key is refused.
const agentBuildsQueryRaw = z.strictObject({
  game: GameSchema,
  account: agentLabel(LABEL).exactOptional(),
  name: agentLabel(LABEL).exactOptional(),
  class: agentLabel(LABEL).exactOptional(),
  skill: agentLabel(LABEL).exactOptional(),
  uses: agentLabel(LABEL).exactOptional(),
  minLevel: queryInt(1, 100).exactOptional(),
  maxLevel: queryInt(1, 100).exactOptional(),
  limit: queryInt(1, 500).default(50),
  offset: queryInt(0, 100000).default(0),
  includePob: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export const AgentBuildsQuerySchema: z.ZodType<AgentBuildsQuery> =
  agentBuildsQueryRaw satisfies SameType<AgentBuildsQuery, typeof agentBuildsQueryRaw>;

/** One character at its newest row; `pob` present exactly when the ask said includePob. */
export type AgentBuildsRow = {
  readonly account: string;
  readonly name: string;
  readonly class: string | null;
  readonly mainSkill: string | null;
  readonly level: number | null;
  readonly asOf: string;
  readonly lastSeen: string;
  readonly snapshotId: number;
  readonly pob?: string | null;
};

const agentBuildsRowRaw = z.strictObject({
  account: z.string().min(1),
  name: z.string().min(1),
  class: z.string().nullable(),
  mainSkill: z.string().nullable(),
  level: z.int().min(1).max(100).nullable(),
  asOf: z.iso.datetime(),
  lastSeen: z.iso.datetime(),
  snapshotId: z.int().min(0),
  pob: z.string().nullable().exactOptional(),
});

export type AgentBuildsAnswer = {
  readonly ok: true;
  readonly game: Game;
  readonly league: LeagueId;
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
  readonly includePob: boolean;
  readonly rows: readonly AgentBuildsRow[];
};

const agentBuildsAnswerShape = {
  ok: z.literal(true),
  game: GameSchema,
  league: LeagueIdSchema,
  total: z.int().min(0),
  offset: z.int().min(0),
  limit: z.int().min(1).max(500),
  includePob: z.boolean(),
  rows: z.array(agentBuildsRowRaw).max(500),
} as const;

/** Every row carries `pob` when the ask said includePob, and none does otherwise. */
const checkPob = (answer: AgentBuildsAnswer, ctx: Ctx): void => {
  answer.rows.forEach((row, i) => {
    if ('pob' in row !== answer.includePob) {
      ctx.addIssue({
        code: 'custom',
        path: ['rows', i, 'pob'],
        message: `pob comes with includePob ${String(answer.includePob)} ${answer.includePob ? 'on every row' : 'on no row'}`,
      });
    }
  });
};

const agentBuildsAnswerRaw = z.strictObject(agentBuildsAnswerShape).superRefine(checkPob);
export const AgentBuildsAnswerSchema: z.ZodType<AgentBuildsAnswer> =
  agentBuildsAnswerRaw satisfies SameType<AgentBuildsAnswer, typeof agentBuildsAnswerRaw>;

export type AgentBuildsAnswerPartial = PartialView<AgentBuildsAnswer>;

const agentBuildsAnswerPartialRaw = z.strictObject(agentBuildsAnswerShape).partial();
export const AgentBuildsAnswerPartialSchema: z.ZodType<AgentBuildsAnswerPartial> =
  agentBuildsAnswerPartialRaw satisfies SameType<
    AgentBuildsAnswerPartial,
    typeof agentBuildsAnswerPartialRaw
  >;

/** One run; `ok` null while it runs, `league` naming it when it is not the asked league's (S35 R14). */
export type AgentBuildsRun = {
  readonly id: number;
  readonly version: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly ok: boolean | null;
  readonly league?: LeagueId;
};

const runRaw = z.strictObject({
  id: z.int().min(0),
  version: z.string(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  ok: z.boolean().nullable(),
  league: LeagueIdSchema.exactOptional(),
});

const countRow = z.strictObject({ name: z.string(), characters: z.int().min(0) });

export type AgentBuildsSummaryAnswer = {
  readonly ok: true;
  readonly game: Game;
  readonly league: LeagueId;
  readonly snapshot: AgentBuildsRun | null;
  readonly latestRun: AgentBuildsRun | null;
  readonly characters: number;
  readonly classes: readonly { readonly name: string; readonly characters: number }[];
  readonly skills: readonly { readonly name: string; readonly characters: number }[];
};

const agentBuildsSummaryAnswerShape = {
  ok: z.literal(true),
  game: GameSchema,
  league: LeagueIdSchema,
  snapshot: runRaw.nullable(),
  latestRun: runRaw.nullable(),
  characters: z.int().min(0),
  classes: z.array(countRow),
  skills: z.array(countRow),
} as const;

const agentBuildsSummaryAnswerRaw = z.strictObject(agentBuildsSummaryAnswerShape);
export const AgentBuildsSummaryAnswerSchema: z.ZodType<AgentBuildsSummaryAnswer> =
  agentBuildsSummaryAnswerRaw satisfies SameType<
    AgentBuildsSummaryAnswer,
    typeof agentBuildsSummaryAnswerRaw
  >;

export type AgentBuildsSummaryAnswerPartial = PartialView<AgentBuildsSummaryAnswer>;

const agentBuildsSummaryAnswerPartialRaw = z.strictObject(agentBuildsSummaryAnswerShape).partial();
export const AgentBuildsSummaryAnswerPartialSchema: z.ZodType<AgentBuildsSummaryAnswerPartial> =
  agentBuildsSummaryAnswerPartialRaw satisfies SameType<
    AgentBuildsSummaryAnswerPartial,
    typeof agentBuildsSummaryAnswerPartialRaw
  >;
