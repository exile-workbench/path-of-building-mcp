// GET /v1/agent/characters and GET /v1/agent/character (S35 R1, R6): the strict queries and the PoE1 and PoE2 answers.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, LeagueIdSchema, type Game, type LeagueId } from '../common/ids.ts';
import type { PartialView } from './partial.ts';
import { agentLabel } from './search.ts';

const LABEL = 500;
const MAX_AGE_MINUTES = 1440;

// A querystring arrives as strings: maxAgeMinutes is coerced, an unknown key is refused.
const characterQueryShape = {
  account: agentLabel(LABEL).exactOptional(),
  maxAgeMinutes: z.coerce.number().int().min(0).max(MAX_AGE_MINUTES).exactOptional(),
  game: GameSchema.exactOptional(),
} as const;

/** The list door's query; an absent `maxAgeMinutes` is the door's default (5). */
export type AgentCharactersQuery = {
  readonly account?: string;
  readonly maxAgeMinutes?: number;
  readonly game?: Game;
};

const agentCharactersQueryRaw = z.strictObject(characterQueryShape);
export const AgentCharactersQuerySchema: z.ZodType<AgentCharactersQuery> =
  agentCharactersQueryRaw satisfies SameType<AgentCharactersQuery, typeof agentCharactersQueryRaw>;

/** The character door's query: `name` is required. */
export type AgentCharacterQuery = {
  readonly account?: string;
  readonly name: string;
  readonly maxAgeMinutes?: number;
  readonly game?: Game;
};

const agentCharacterQueryRaw = z.strictObject({
  ...characterQueryShape,
  // S35 AC1: an absent or empty name reads `name is required`. A name of dots only would be a path segment (`.`,
  // `..`) under /character/poe2, never a character: refused before any grant (review C1).
  name: agentLabel(LABEL, 'name is required').refine(
    (s) => !/^\.+$/u.test(s),
    'name is not a character name',
  ),
});
export const AgentCharacterQuerySchema: z.ZodType<AgentCharacterQuery> =
  agentCharacterQueryRaw satisfies SameType<AgentCharacterQuery, typeof agentCharacterQueryRaw>;

/** One character as a list row names it. */
type AgentCharacterSummary = {
  readonly name: string;
  readonly league: LeagueId;
  readonly class: string;
  readonly level: number;
};

/** `current` = the one GGG marks as played last, over all leagues. No row has it when GGG marks none. */
type AgentCharacterListed = AgentCharacterSummary & { readonly current?: true };

const summaryRaw = z.strictObject({
  name: z.string().min(1),
  league: LeagueIdSchema,
  class: z.string(),
  level: z.int().min(1).max(100),
});

const listedRaw = summaryRaw.extend({ current: z.literal(true).exactOptional() });

/** GGG's body verbatim: an object whose members the daemon relays and never reads for the caller. */
const gggBody = z.record(z.string(), z.unknown());

const replayShape = {
  ok: z.literal(true),
  account: z.string().min(1),
  cached: z.boolean(),
  ageMinutes: z.int().min(0),
  fetchedAt: z.iso.datetime(),
} as const;

/** The list answer; a PoE2 one may name its game. */
export type AgentCharactersAnswer = {
  readonly ok: true;
  readonly game?: 'poe2';
  readonly account: string;
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly fetchedAt: string;
  readonly characters: readonly AgentCharacterListed[];
};

const agentCharactersAnswerShape = {
  ...replayShape,
  game: z.literal('poe2').exactOptional(),
  characters: z.array(listedRaw),
} as const;

const agentCharactersAnswerRaw = z.strictObject(agentCharactersAnswerShape);
export const AgentCharactersAnswerSchema: z.ZodType<AgentCharactersAnswer> =
  agentCharactersAnswerRaw satisfies SameType<
    AgentCharactersAnswer,
    typeof agentCharactersAnswerRaw
  >;

export type AgentCharactersAnswerPartial = PartialView<AgentCharactersAnswer>;

const agentCharactersAnswerPartialRaw = z.strictObject(agentCharactersAnswerShape).partial();
export const AgentCharactersAnswerPartialSchema: z.ZodType<AgentCharactersAnswerPartial> =
  agentCharactersAnswerPartialRaw satisfies SameType<
    AgentCharactersAnswerPartial,
    typeof agentCharactersAnswerPartialRaw
  >;

/** The PoE1 character: `items` and `passives` are GGG's get-items and get-passive-skills bodies verbatim. */
export type AgentCharacterAnswer = {
  readonly ok: true;
  readonly account: string;
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly fetchedAt: string;
  readonly character: AgentCharacterSummary;
  readonly items: Readonly<Record<string, unknown>>;
  readonly passives: Readonly<Record<string, unknown>>;
};

const agentCharacterAnswerShape = {
  ...replayShape,
  character: summaryRaw,
  items: gggBody,
  passives: gggBody,
} as const;

const agentCharacterAnswerRaw = z.strictObject(agentCharacterAnswerShape);
export const AgentCharacterAnswerSchema: z.ZodType<AgentCharacterAnswer> =
  agentCharacterAnswerRaw satisfies SameType<AgentCharacterAnswer, typeof agentCharacterAnswerRaw>;

export type AgentCharacterAnswerPartial = PartialView<AgentCharacterAnswer>;

const agentCharacterAnswerPartialRaw = z.strictObject(agentCharacterAnswerShape).partial();
export const AgentCharacterAnswerPartialSchema: z.ZodType<AgentCharacterAnswerPartial> =
  agentCharacterAnswerPartialRaw satisfies SameType<
    AgentCharacterAnswerPartial,
    typeof agentCharacterAnswerPartialRaw
  >;

/** The PoE2 character: `body` GGG's answer verbatim, `items` and `passives` its character's `equipment` and `passives`. */
export type AgentCharacterPoe2Answer = {
  readonly ok: true;
  readonly game: 'poe2';
  readonly account: string;
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly fetchedAt: string;
  readonly character: AgentCharacterSummary;
  readonly items: readonly Readonly<Record<string, unknown>>[] | null;
  readonly passives: Readonly<Record<string, unknown>> | null;
  readonly body: Readonly<Record<string, unknown>>;
};

const agentCharacterPoe2AnswerShape = {
  ...replayShape,
  game: z.literal('poe2'),
  character: summaryRaw,
  items: z.array(gggBody).nullable(),
  passives: gggBody.nullable(),
  body: gggBody,
} as const;

const agentCharacterPoe2AnswerRaw = z.strictObject(agentCharacterPoe2AnswerShape);
export const AgentCharacterPoe2AnswerSchema: z.ZodType<AgentCharacterPoe2Answer> =
  agentCharacterPoe2AnswerRaw satisfies SameType<
    AgentCharacterPoe2Answer,
    typeof agentCharacterPoe2AnswerRaw
  >;

export type AgentCharacterPoe2AnswerPartial = PartialView<AgentCharacterPoe2Answer>;

const agentCharacterPoe2AnswerPartialRaw = z.strictObject(agentCharacterPoe2AnswerShape).partial();
export const AgentCharacterPoe2AnswerPartialSchema: z.ZodType<AgentCharacterPoe2AnswerPartial> =
  agentCharacterPoe2AnswerPartialRaw satisfies SameType<
    AgentCharacterPoe2AnswerPartial,
    typeof agentCharacterPoe2AnswerPartialRaw
  >;
