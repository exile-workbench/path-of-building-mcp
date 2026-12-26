// POST /v1/agent/ninja/prices: the strict ask and the PoE1 and PoE2 answers, one price per item in request order.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, LeagueIdSchema, type Game, type LeagueId } from '../common/ids.ts';
import type { PartialView } from './partial.ts';
import { AgentBuildSchema, AgentPurposeSchema, agentLabel } from './search.ts';

type Ctx = z.core.$RefinementCtx;

export const MAX_AGENT_NINJA_ITEMS = 200;

type AgentNinjaKind = 'unique' | 'relic' | 'gem' | 'cluster';

/** One item to price: `key` is the caller's own label, echoed on its price. */
export type AgentNinjaItem = {
  readonly key: string;
  readonly kind: AgentNinjaKind;
  readonly name?: string;
  readonly baseType?: string;
  readonly links?: number;
  readonly level?: number;
  readonly quality?: number;
  readonly corrupted?: boolean;
  readonly passives?: number;
  readonly itemLevel?: number;
  readonly enchant?: string;
  readonly text?: string;
  readonly mutated?: readonly string[];
};

const LABEL = 500;

const agentNinjaItemRaw = z.strictObject({
  key: agentLabel(LABEL),
  kind: z.enum(['unique', 'relic', 'gem', 'cluster']),
  name: agentLabel(LABEL).exactOptional(),
  baseType: agentLabel(LABEL).exactOptional(),
  links: z.int().min(0).max(6).exactOptional(),
  level: z.int().min(0).exactOptional(),
  quality: z.int().min(0).exactOptional(),
  corrupted: z.boolean().exactOptional(),
  passives: z.int().min(0).exactOptional(),
  itemLevel: z.int().min(0).exactOptional(),
  enchant: agentLabel(LABEL).exactOptional(),
  text: z.string().exactOptional(),
  mutated: z.array(agentLabel(LABEL)).exactOptional(),
});

export type AgentNinjaPricesRequest = {
  readonly items: readonly AgentNinjaItem[];
  readonly purpose: string;
  readonly build?: string | null;
  readonly game?: Game;
};

const agentNinjaPricesRequestShape = {
  items: z.array(agentNinjaItemRaw).min(1).max(MAX_AGENT_NINJA_ITEMS),
  purpose: AgentPurposeSchema,
  build: AgentBuildSchema.exactOptional(),
  game: GameSchema.exactOptional(),
} as const;

/** PoE2 prices no cluster jewel: such an ask is refused at the item. */
const checkNoPoe2Cluster = (request: AgentNinjaPricesRequest, ctx: Ctx): void => {
  if (request.game !== 'poe2') {
    return;
  }
  request.items.forEach((item, i) => {
    if (item.kind === 'cluster') {
      ctx.addIssue({
        code: 'custom',
        path: ['items', i, 'kind'],
        message: 'kind cluster is not priced with game poe2',
      });
    }
  });
};

const agentNinjaPricesRequestRaw = z
  .strictObject(agentNinjaPricesRequestShape)
  .superRefine(checkNoPoe2Cluster);
export const AgentNinjaPricesRequestSchema: z.ZodType<AgentNinjaPricesRequest> =
  agentNinjaPricesRequestRaw satisfies SameType<
    AgentNinjaPricesRequest,
    typeof agentNinjaPricesRequestRaw
  >;

export type AgentNinjaPricesRequestPartial = PartialView<AgentNinjaPricesRequest>;

const agentNinjaPricesRequestPartialRaw = z.strictObject(agentNinjaPricesRequestShape).partial();
export const AgentNinjaPricesRequestPartialSchema: z.ZodType<AgentNinjaPricesRequestPartial> =
  agentNinjaPricesRequestPartialRaw satisfies SameType<
    AgentNinjaPricesRequestPartial,
    typeof agentNinjaPricesRequestPartialRaw
  >;

export type AgentNinjaMatch =
  'exact' | 'nearest-lower' | 'name-only' | 'approx' | 'variant-guessed' | 'none';

const matchRaw = z.enum([
  'exact',
  'nearest-lower',
  'name-only',
  'approx',
  'variant-guessed',
  'none',
]);
const amount = z.number().min(0).nullable();

/** One PoE1 price: chaos and divine of the matched line, null with `match` none. */
export type AgentNinjaPrice = {
  readonly key: string;
  readonly chaos: number | null;
  readonly divine: number | null;
  readonly variant: string | null;
  readonly listingCount: null;
  readonly match: AgentNinjaMatch;
  readonly candidates: readonly {
    readonly variant: string | null;
    readonly chaos: number | null;
    readonly divine: number | null;
  }[];
};

const agentNinjaPriceRaw = z.strictObject({
  key: z.string(),
  chaos: amount,
  divine: amount,
  variant: z.string().nullable(),
  listingCount: z.null(),
  match: matchRaw,
  candidates: z.array(
    z.strictObject({ variant: z.string().nullable(), chaos: amount, divine: amount }),
  ),
});

export type AgentNinjaPricesAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly fetchedAt: string;
  readonly prices: readonly AgentNinjaPrice[];
};

const agentNinjaPricesAnswerShape = {
  ok: z.literal(true),
  league: LeagueIdSchema,
  fetchedAt: z.iso.datetime(),
  prices: z.array(agentNinjaPriceRaw),
} as const;

const agentNinjaPricesAnswerRaw = z.strictObject(agentNinjaPricesAnswerShape);
export const AgentNinjaPricesAnswerSchema: z.ZodType<AgentNinjaPricesAnswer> =
  agentNinjaPricesAnswerRaw satisfies SameType<
    AgentNinjaPricesAnswer,
    typeof agentNinjaPricesAnswerRaw
  >;

export type AgentNinjaPricesAnswerPartial = PartialView<AgentNinjaPricesAnswer>;

const agentNinjaPricesAnswerPartialRaw = z.strictObject(agentNinjaPricesAnswerShape).partial();
export const AgentNinjaPricesAnswerPartialSchema: z.ZodType<AgentNinjaPricesAnswerPartial> =
  agentNinjaPricesAnswerPartialRaw satisfies SameType<
    AgentNinjaPricesAnswerPartial,
    typeof agentNinjaPricesAnswerPartialRaw
  >;

/** One PoE2 price: divine first, its chaos and exalted at the pass's rates, `thin` and `warning` where the pass says so. */
export type AgentNinjaPricePoe2 = {
  readonly key: string;
  readonly divine: number | null;
  readonly chaos: number | null;
  readonly exalted: number | null;
  readonly variant: string | null;
  readonly listingCount: number | null;
  readonly match: AgentNinjaMatch;
  readonly candidates: readonly {
    readonly variant: string | null;
    readonly divine: number | null;
    readonly chaos: number | null;
    readonly exalted: number | null;
    readonly listingCount: number | null;
  }[];
  readonly thin?: true;
  /** A unique: whether the price is of corrupted copies. Absent = not known. */
  readonly corrupted?: boolean;
  readonly warning?: string;
};

const count = z.int().min(0).nullable();

const agentNinjaPricePoe2Raw = z.strictObject({
  key: z.string(),
  divine: amount,
  chaos: amount,
  exalted: amount,
  variant: z.string().nullable(),
  listingCount: count,
  match: matchRaw,
  candidates: z.array(
    z.strictObject({
      variant: z.string().nullable(),
      divine: amount,
      chaos: amount,
      exalted: amount,
      listingCount: count,
    }),
  ),
  thin: z.literal(true).exactOptional(),
  corrupted: z.boolean().exactOptional(),
  warning: z.string().exactOptional(),
});

export type AgentNinjaPricesPoe2Answer = {
  readonly ok: true;
  readonly game: 'poe2';
  readonly league: LeagueId;
  readonly fetchedAt: string;
  readonly unit: 'divine';
  readonly perDivine: { readonly chaos: number; readonly exalted: number };
  readonly prices: readonly AgentNinjaPricePoe2[];
};

const agentNinjaPricesPoe2AnswerShape = {
  ok: z.literal(true),
  game: z.literal('poe2'),
  league: LeagueIdSchema,
  fetchedAt: z.iso.datetime(),
  unit: z.literal('divine'),
  perDivine: z.strictObject({ chaos: z.number().positive(), exalted: z.number().positive() }),
  prices: z.array(agentNinjaPricePoe2Raw),
} as const;

const agentNinjaPricesPoe2AnswerRaw = z.strictObject(agentNinjaPricesPoe2AnswerShape);
export const AgentNinjaPricesPoe2AnswerSchema: z.ZodType<AgentNinjaPricesPoe2Answer> =
  agentNinjaPricesPoe2AnswerRaw satisfies SameType<
    AgentNinjaPricesPoe2Answer,
    typeof agentNinjaPricesPoe2AnswerRaw
  >;

export type AgentNinjaPricesPoe2AnswerPartial = PartialView<AgentNinjaPricesPoe2Answer>;

const agentNinjaPricesPoe2AnswerPartialRaw = z
  .strictObject(agentNinjaPricesPoe2AnswerShape)
  .partial();
export const AgentNinjaPricesPoe2AnswerPartialSchema: z.ZodType<AgentNinjaPricesPoe2AnswerPartial> =
  agentNinjaPricesPoe2AnswerPartialRaw satisfies SameType<
    AgentNinjaPricesPoe2AnswerPartial,
    typeof agentNinjaPricesPoe2AnswerPartialRaw
  >;
