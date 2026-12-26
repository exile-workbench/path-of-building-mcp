// POST /v1/agent/trade/search (S1 "Later: M3"): the strict AgentSearchRequest and AgentSearchAnswer with its listing rows.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { MoneySchema, type Money } from '../common/amounts.ts';
import {
  GameSchema,
  holdsNoControlCharacter,
  LeagueIdSchema,
  ListingIdSchema,
  QueryIdSchema,
  type Game,
  type LeagueId,
  type ListingId,
  type QueryId,
} from '../common/ids.ts';
import { parseJson, parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import { SpendSchema, type Spend } from '../price/shared.ts';
import type { Result } from '../result.ts';
import type { PartialView } from './partial.ts';

export const MAX_AGENT_SEARCH_REQUEST_BYTES = 65536;

/** `purpose`: 1..500 characters, no control character, not whitespace only. Shared with the price door. */
const agentPurposeRaw = z
  .string()
  .max(500)
  .refine((s) => s.trim() !== '', 'purpose is required')
  .refine(holdsNoControlCharacter, 'purpose holds no control character');
export const AgentPurposeSchema: z.ZodType<string> = agentPurposeRaw satisfies SameType<
  string,
  typeof agentPurposeRaw
>;

/**
 * A caller's label (an account, a name, a filter word): at most `max` characters, no control character. With
 * `requiredText`, an absent or empty label is refused in those words (S35 AC1, fixture errors.badRequest).
 */
export const agentLabel = (max: number, requiredText?: string): z.ZodString => {
  const base =
    requiredText === undefined
      ? z.string()
      : z
          .string({ error: (issue) => (issue.input === undefined ? requiredText : undefined) })
          .min(1, requiredText);
  return base.max(max).refine(holdsNoControlCharacter, 'a label holds no control character');
};

/** `build`: 0..500 characters, no control character, or null. Shared with the price door. */
const agentBuildRaw = z
  .string()
  .max(500)
  .refine(holdsNoControlCharacter, 'build holds no control character')
  .nullable();
export const AgentBuildSchema: z.ZodType<string | null> = agentBuildRaw satisfies SameType<
  string | null,
  typeof agentBuildRaw
>;

/**
 * Parses a door body of at most `maxBytes` UTF-8 bytes: a larger one is refused before any JSON parse,
 * as `request body larger than <n> bytes`.
 */
export const parseCappedJson = <T>(
  body: string,
  door: { readonly maxBytes: number; readonly schema: z.ZodType<T>; readonly schemaName: string },
): Result<T, ContractViolation> => {
  const { maxBytes, schema, schemaName } = door;
  if (new TextEncoder().encode(body).byteLength > maxBytes) {
    return {
      ok: false,
      error: {
        kind: 'contract',
        schema: schemaName,
        issues: [{ path: [], message: `request body larger than ${String(maxBytes)} bytes` }],
      },
    };
  }
  return parseJson(body, schema, schemaName);
};

/** A GGG search body: an object holding an object `query`, every other member passed through. */
type AgentSearchQuery = {
  readonly query: Readonly<Record<string, unknown>>;
  readonly [member: string]: unknown;
};

export type AgentSearchRequest = {
  readonly query: AgentSearchQuery;
  readonly top?: number;
  readonly offset?: number;
  readonly maxAgeMinutes?: number;
  readonly purpose: string;
  readonly build?: string | null;
  readonly game?: Game;
};

const agentSearchRequestShape = {
  query: z.looseObject({ query: z.record(z.string(), z.unknown()) }),
  top: z.int().min(1).max(10).exactOptional(),
  offset: z.int().min(0).max(99).exactOptional(),
  maxAgeMinutes: z.int().min(0).exactOptional(),
  purpose: AgentPurposeSchema,
  build: AgentBuildSchema.exactOptional(),
  game: GameSchema.exactOptional(),
} as const;

const agentSearchRequestRaw = z.strictObject(agentSearchRequestShape);
export const AgentSearchRequestSchema: z.ZodType<AgentSearchRequest> =
  agentSearchRequestRaw satisfies SameType<AgentSearchRequest, typeof agentSearchRequestRaw>;

export type AgentSearchRequestPartial = PartialView<AgentSearchRequest>;

const agentSearchRequestPartialRaw = z.strictObject(agentSearchRequestShape).partial();
export const AgentSearchRequestPartialSchema: z.ZodType<AgentSearchRequestPartial> =
  agentSearchRequestPartialRaw satisfies SameType<
    AgentSearchRequestPartial,
    typeof agentSearchRequestPartialRaw
  >;

/** Parses a POST /v1/agent/trade/search body, at most 65536 bytes. */
export const parseAgentSearchRequestText = (
  body: string,
): Result<AgentSearchRequest, ContractViolation> =>
  parseCappedJson(body, {
    maxBytes: MAX_AGENT_SEARCH_REQUEST_BYTES,
    schema: AgentSearchRequestSchema,
    schemaName: 'AgentSearchRequest',
  });

/** One listing row: `online` null when no account, `item` the fetched item verbatim. */
export type AgentSearchListing = {
  readonly id: ListingId;
  readonly price: Money | null;
  readonly divine: number | null;
  readonly age: string | null;
  readonly seller: string | null;
  readonly online: boolean | null;
  readonly item: Readonly<Record<string, unknown>>;
};

const agentSearchListingShape = {
  id: ListingIdSchema,
  price: MoneySchema.nullable(),
  divine: z.number().min(0).nullable(),
  age: z.string().nullable(),
  seller: z.string().nullable(),
  online: z.boolean().nullable(),
  item: z.record(z.string(), z.unknown()),
} as const;

const agentSearchListingRaw = z.strictObject(agentSearchListingShape);
export const AgentSearchListingSchema: z.ZodType<AgentSearchListing> =
  agentSearchListingRaw satisfies SameType<AgentSearchListing, typeof agentSearchListingRaw>;

export type AgentSearchListingPartial = PartialView<AgentSearchListing>;

const agentSearchListingPartialRaw = z.strictObject(agentSearchListingShape).partial();
export const AgentSearchListingPartialSchema: z.ZodType<AgentSearchListingPartial> =
  agentSearchListingPartialRaw satisfies SameType<
    AgentSearchListingPartial,
    typeof agentSearchListingPartialRaw
  >;

export type AgentSearchAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly queryId: QueryId;
  readonly total: number | null;
  readonly offset: number;
  readonly idsAvailable: number;
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly spend: Spend;
  readonly partial: boolean;
  readonly fetchError?: string;
  readonly match?: 'exact' | 'near';
  readonly replayOf?: number;
  readonly listings: readonly AgentSearchListing[];
};

const agentSearchAnswerShape = {
  ok: z.literal(true),
  league: LeagueIdSchema,
  queryId: QueryIdSchema,
  total: z.int().min(0).nullable(),
  offset: z.int().min(0),
  idsAvailable: z.int().min(0),
  cached: z.boolean(),
  ageMinutes: z.int().min(0),
  spend: SpendSchema,
  partial: z.boolean(),
  fetchError: z.string().exactOptional(),
  match: z.enum(['exact', 'near']).exactOptional(),
  replayOf: z.int().min(0).exactOptional(),
  listings: z.array(AgentSearchListingSchema).max(10),
} as const;

type Ctx = z.core.$RefinementCtx;

/** `match` and `replayOf` come together, on a cached answer only. */
const checkReplay = (answer: AgentSearchAnswer, ctx: Ctx): void => {
  for (const [key, other] of [
    ['match', 'replayOf'],
    ['replayOf', 'match'],
  ] as const) {
    if (answer[key] === undefined) {
      continue;
    }
    if (answer[other] === undefined) {
      ctx.addIssue({ code: 'custom', path: [other], message: `${other} comes with ${key}` });
    }
    if (!answer.cached) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} is set on a cached answer only`,
      });
    }
  }
};

const agentSearchAnswerRaw = z.strictObject(agentSearchAnswerShape).superRefine(checkReplay);
export const AgentSearchAnswerSchema: z.ZodType<AgentSearchAnswer> =
  agentSearchAnswerRaw satisfies SameType<AgentSearchAnswer, typeof agentSearchAnswerRaw>;

export type AgentSearchAnswerPartial = PartialView<AgentSearchAnswer>;

const agentSearchAnswerPartialRaw = z.strictObject(agentSearchAnswerShape).partial();
export const AgentSearchAnswerPartialSchema: z.ZodType<AgentSearchAnswerPartial> =
  agentSearchAnswerPartialRaw satisfies SameType<
    AgentSearchAnswerPartial,
    typeof agentSearchAnswerPartialRaw
  >;

export const parseAgentSearchAnswer = (
  raw: unknown,
): Result<AgentSearchAnswer, ContractViolation> =>
  parseWith(AgentSearchAnswerSchema, 'AgentSearchAnswer', raw);
