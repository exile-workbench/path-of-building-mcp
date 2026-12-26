// The agent doors' refusals (S1 "Later: M3"): { ok: false, error, retryAfterSec? }, the price door adding spend?.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import { SpendSchema, type Spend } from '../price/shared.ts';
import type { Result } from '../result.ts';
import type { PartialView } from './partial.ts';

export type AgentRefusal = {
  readonly ok: false;
  readonly error: string;
  readonly retryAfterSec?: number;
};

const agentRefusalShape = {
  ok: z.literal(false),
  error: z.string(),
  retryAfterSec: z.int().min(1).exactOptional(),
} as const;

type Ctx = z.core.$RefinementCtx;

/** The 429 texts carry the Retry-After in whole seconds: the bank's `budget`, GGG's `rate limited`, the character allowance's `agent cap` (S35 R7). */
const isRetryText = (error: string): boolean =>
  error === 'budget' || error === 'rate limited' || error === 'agent cap';

const checkRetry = (refusal: AgentRefusal, ctx: Ctx): void => {
  const is429 = isRetryText(refusal.error);
  if (is429 && refusal.retryAfterSec === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['retryAfterSec'],
      message: `a ${refusal.error} refusal (429) carries retryAfterSec`,
    });
  }
};

const agentRefusalRaw = z.strictObject(agentRefusalShape).superRefine(checkRetry);
export const AgentRefusalSchema: z.ZodType<AgentRefusal> = agentRefusalRaw satisfies SameType<
  AgentRefusal,
  typeof agentRefusalRaw
>;

export type AgentRefusalPartial = PartialView<AgentRefusal>;

const agentRefusalPartialRaw = z.strictObject(agentRefusalShape).partial();
export const AgentRefusalPartialSchema: z.ZodType<AgentRefusalPartial> =
  agentRefusalPartialRaw satisfies SameType<AgentRefusalPartial, typeof agentRefusalPartialRaw>;

export const parseAgentRefusal = (raw: unknown): Result<AgentRefusal, ContractViolation> =>
  parseWith(AgentRefusalSchema, 'AgentRefusal', raw);

/** A refusal of POST /v1/agent/price/item: spend only when the run paid before it refused. */
export type AgentPriceRefusal = AgentRefusal & {
  readonly spend?: Spend;
};

const agentPriceRefusalShape = {
  ...agentRefusalShape,
  spend: SpendSchema.exactOptional(),
} as const;

const agentPriceRefusalRaw = z.strictObject(agentPriceRefusalShape).superRefine(checkRetry);
export const AgentPriceRefusalSchema: z.ZodType<AgentPriceRefusal> =
  agentPriceRefusalRaw satisfies SameType<AgentPriceRefusal, typeof agentPriceRefusalRaw>;

export type AgentPriceRefusalPartial = PartialView<AgentPriceRefusal>;

const agentPriceRefusalPartialRaw = z.strictObject(agentPriceRefusalShape).partial();
export const AgentPriceRefusalPartialSchema: z.ZodType<AgentPriceRefusalPartial> =
  agentPriceRefusalPartialRaw satisfies SameType<
    AgentPriceRefusalPartial,
    typeof agentPriceRefusalPartialRaw
  >;

export const parseAgentPriceRefusal = (
  raw: unknown,
): Result<AgentPriceRefusal, ContractViolation> =>
  parseWith(AgentPriceRefusalSchema, 'AgentPriceRefusal', raw);
