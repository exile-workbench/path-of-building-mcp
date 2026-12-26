// GET /v1/status (S34 R10): the same Status as GET /status plus config.league (PoE1's, '' when unset) and the agent counters required.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { statusAgentRaw, statusShape, type Status, type StatusAgent } from '../status/status.ts';
import type { PartialView } from './partial.ts';

export type AgentStatusV1 = Omit<Status, 'config' | 'agent'> & {
  readonly config: Status['config'] & { readonly league: string };
  readonly agent: StatusAgent;
};

const agentStatusV1Shape = {
  ...statusShape,
  config: statusShape.config.extend({ league: z.string() }),
  agent: statusAgentRaw,
} as const;

const agentStatusV1Raw = z.strictObject(agentStatusV1Shape);
export const AgentStatusV1Schema: z.ZodType<AgentStatusV1> = agentStatusV1Raw satisfies SameType<
  AgentStatusV1,
  typeof agentStatusV1Raw
>;

export type AgentStatusV1Partial = PartialView<AgentStatusV1>;

const agentStatusV1PartialRaw = z.strictObject(agentStatusV1Shape).partial();
export const AgentStatusV1PartialSchema: z.ZodType<AgentStatusV1Partial> =
  agentStatusV1PartialRaw satisfies SameType<AgentStatusV1Partial, typeof agentStatusV1PartialRaw>;
