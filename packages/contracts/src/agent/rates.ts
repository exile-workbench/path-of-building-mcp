// AgentRatesAnswer (S1 "Later: M3"): the strict answer of GET /v1/agent/rates?game=poe2, chaos per unit of each trade2 id.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { ChaosSchema, type Chaos } from '../common/amounts.ts';
import { CurrencyIdSchema, LeagueIdSchema, type CurrencyId, type LeagueId } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import { RatesFromSchema, type RatesFrom } from '../price/shared.ts';
import type { Result } from '../result.ts';
import type { PartialView } from './partial.ts';

/** The Currency overview's own two numbers: units of each per one divine. */
export type PerDivine = {
  readonly chaos: number;
  readonly exalted: number;
};

export type AgentRatesAnswer = {
  readonly ok: true;
  readonly game: 'poe2';
  readonly league: LeagueId;
  readonly fetchedAt: string;
  readonly unit: 'chaos';
  readonly perDivine: PerDivine;
  readonly rates: Readonly<Record<CurrencyId, Chaos>>;
  readonly ratesFrom: RatesFrom;
};

const agentRatesAnswerShape = {
  ok: z.literal(true),
  game: z.literal('poe2'),
  league: LeagueIdSchema,
  fetchedAt: z.iso.datetime(),
  unit: z.literal('chaos'),
  perDivine: z.strictObject({ chaos: z.number().positive(), exalted: z.number().positive() }),
  rates: z.record(CurrencyIdSchema, ChaosSchema),
  ratesFrom: RatesFromSchema,
} as const;

const agentRatesAnswerRaw = z.strictObject(agentRatesAnswerShape);
export const AgentRatesAnswerSchema: z.ZodType<AgentRatesAnswer> =
  agentRatesAnswerRaw satisfies SameType<AgentRatesAnswer, typeof agentRatesAnswerRaw>;

export type AgentRatesAnswerPartial = PartialView<AgentRatesAnswer>;

const agentRatesAnswerPartialRaw = z.strictObject(agentRatesAnswerShape).partial();
export const AgentRatesAnswerPartialSchema: z.ZodType<AgentRatesAnswerPartial> =
  agentRatesAnswerPartialRaw satisfies SameType<
    AgentRatesAnswerPartial,
    typeof agentRatesAnswerPartialRaw
  >;

/** GET /v1/agent/rates with no game or poe1 (S34 R22): chaos per unit by trade id, `chaos` 1, no game member. */
export type AgentRatesPoe1Answer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly fetchedAt: string;
  readonly rates: Readonly<Record<CurrencyId, Chaos>>;
};

const agentRatesPoe1AnswerShape = {
  ok: z.literal(true),
  league: LeagueIdSchema,
  fetchedAt: z.iso.datetime(),
  rates: z.record(CurrencyIdSchema, ChaosSchema),
} as const;

const agentRatesPoe1AnswerRaw = z.strictObject(agentRatesPoe1AnswerShape);
export const AgentRatesPoe1AnswerSchema: z.ZodType<AgentRatesPoe1Answer> =
  agentRatesPoe1AnswerRaw satisfies SameType<AgentRatesPoe1Answer, typeof agentRatesPoe1AnswerRaw>;

export type AgentRatesPoe1AnswerPartial = PartialView<AgentRatesPoe1Answer>;

const agentRatesPoe1AnswerPartialRaw = z.strictObject(agentRatesPoe1AnswerShape).partial();
export const AgentRatesPoe1AnswerPartialSchema: z.ZodType<AgentRatesPoe1AnswerPartial> =
  agentRatesPoe1AnswerPartialRaw satisfies SameType<
    AgentRatesPoe1AnswerPartial,
    typeof agentRatesPoe1AnswerPartialRaw
  >;

export const parseAgentRatesAnswer = (raw: unknown): Result<AgentRatesAnswer, ContractViolation> =>
  parseWith(AgentRatesAnswerSchema, 'AgentRatesAnswer', raw);
