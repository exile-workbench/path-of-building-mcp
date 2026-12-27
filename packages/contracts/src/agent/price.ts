// POST /v1/agent/price/item: the strict AgentPriceItemRequest and AgentPriceItemAnswer, PriceAnswer without shown.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, ListingIdSchema, type Game, type ListingId } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import { checkCachedAnswer, priceAnswerShape, type PriceAnswer } from '../price/answer.ts';
import { boundedItemText } from '../price/request.ts';
import { checkOrderedRange, checkSharedPriceRules, issue } from '../price/rules.ts';
import {
  shownUnitShape,
  type PriceStatus,
  type ShownRange,
  type ShownUnit,
} from '../price/shared.ts';
import type { Result } from '../result.ts';
import type { PartialView } from './partial.ts';
import { AgentBuildSchema, AgentPurposeSchema } from './search.ts';

type Ctx = z.core.$RefinementCtx;

/** The JSON item form: a trade2 fetch result row, or a GGG character item. */
export type AgentPriceItemForm =
  | { readonly shape: 'trade2'; readonly listing: Readonly<Record<string, unknown>> }
  | { readonly shape: 'character'; readonly item: Readonly<Record<string, unknown>> };

/** A PoE2 ask: `game` names it, the JSON form is one of AgentPriceItemForm. */
type AgentPriceItemRequestPoe2 = {
  readonly itemText?: string;
  readonly item?: AgentPriceItemForm;
  readonly excludeListingIds?: readonly ListingId[];
  readonly maxAgeMinutes?: number;
  readonly purpose: string;
  readonly build?: string | null;
  readonly game: 'poe2';
};

/** A PoE1 ask: `game` absent or poe1, `item` GGG's item object as the old door took it. */
type AgentPriceItemRequestPoe1 = {
  readonly itemText?: string;
  readonly item?: Readonly<Record<string, unknown>>;
  readonly maxAgeMinutes?: number;
  readonly purpose: string;
  readonly build?: string | null;
  readonly game?: 'poe1';
};

export type AgentPriceItemRequest = AgentPriceItemRequestPoe2 | AgentPriceItemRequestPoe1;

const poe2FormRaw = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('trade2'), listing: z.record(z.string(), z.unknown()) }),
  z.strictObject({ shape: z.literal('character'), item: z.record(z.string(), z.unknown()) }),
]);
// GGG's item object: its members pass through as they are, the ask around it stays strict.
const poe1ItemRaw = z.record(z.string(), z.unknown());

const sharedRequestShape = {
  itemText: boundedItemText.exactOptional(),
  maxAgeMinutes: z.int().min(0).exactOptional(),
  purpose: AgentPurposeSchema,
  build: AgentBuildSchema.exactOptional(),
} as const;

/** Exactly one of `itemText` and `item`. */
const checkOneForm = (request: AgentPriceItemRequest, ctx: Ctx): void => {
  const hasText = request.itemText !== undefined;
  if (hasText === (request.item !== undefined)) {
    // The old wire's text (agent-price-item.json `errors.bothForms`, `neitherForm`): no member path.
    issue(ctx, [], 'exactly one of item and itemText is required');
  }
};

// The game picks the branch (absent = PoE1), so an issue names the member of that game's ask.
const agentPriceItemRequestRaw = z
  .discriminatedUnion('game', [
    z.strictObject({
      ...sharedRequestShape,
      item: poe2FormRaw.exactOptional(),
      excludeListingIds: z.array(ListingIdSchema).max(50).exactOptional(),
      game: z.literal('poe2'),
    }),
    z.strictObject({
      ...sharedRequestShape,
      item: poe1ItemRaw.exactOptional(),
      game: z.literal('poe1').exactOptional(),
    }),
  ])
  .superRefine(checkOneForm);
export const AgentPriceItemRequestSchema: z.ZodType<AgentPriceItemRequest> =
  agentPriceItemRequestRaw satisfies SameType<
    AgentPriceItemRequest,
    typeof agentPriceItemRequestRaw
  >;

/** The partial view of either game's ask: every member optional, `item` either game's form. */
export type AgentPriceItemRequestPartial = {
  readonly itemText?: string | undefined;
  readonly item?: AgentPriceItemForm | Readonly<Record<string, unknown>> | undefined;
  readonly excludeListingIds?: readonly ListingId[] | undefined;
  readonly maxAgeMinutes?: number | undefined;
  readonly purpose?: string | undefined;
  readonly build?: string | null | undefined;
  readonly game?: Game | undefined;
};

const agentPriceItemRequestPartialRaw = z
  .strictObject({
    ...sharedRequestShape,
    item: z.union([poe2FormRaw, poe1ItemRaw]).exactOptional(),
    excludeListingIds: z.array(ListingIdSchema).max(50).exactOptional(),
    game: GameSchema.exactOptional(),
  })
  .partial();
export const AgentPriceItemRequestPartialSchema: z.ZodType<AgentPriceItemRequestPartial> =
  agentPriceItemRequestPartialRaw satisfies SameType<
    AgentPriceItemRequestPartial,
    typeof agentPriceItemRequestPartialRaw
  >;

/** PriceStatus plus `no-mods`, which the door admits and never produces. */
export type AgentPriceStatus = PriceStatus | 'no-mods';

const agentPriceStatusRaw = z.enum(['ok', 'insufficient_data', 'no-market', 'no-mods']);
export const AgentPriceStatusSchema: z.ZodType<AgentPriceStatus> =
  agentPriceStatusRaw satisfies SameType<AgentPriceStatus, typeof agentPriceStatusRaw>;

/**
 * PriceAnswer without `shown` and the panel's own members (`facts`, `marketAsks`, `steps`, `cachedFrom`, `partial`, `trash`, `candidatePrices`, `fewAsks`), `form` widened to `json`
 * (the JSON item form), `status` widened to `no-mods`.
 */
/** Two groups that set no price, each in its own unit; the asks cheapest first. */
type IdenticalAsks = {
  readonly asks: readonly number[];
  readonly unit: ShownUnit;
  readonly similar: ShownRange & { readonly unit: ShownUnit };
};

const identicalAsksRaw = z.strictObject({
  asks: z.array(z.number().min(0)).min(1),
  unit: shownUnitShape,
  similar: z.strictObject({
    low: z.number().min(0),
    high: z.number().min(0),
    unit: shownUnitShape,
  }),
});

export type AgentPriceItemAnswer = Omit<
  PriceAnswer,
  | 'shown'
  | 'status'
  | 'form'
  | 'facts'
  | 'marketAsks'
  | 'steps'
  | 'cachedFrom'
  | 'partial'
  | 'trash'
  | 'candidatePrices'
  | 'fewAsks'
> & {
  readonly status: AgentPriceStatus;
  readonly form: 'itemText' | 'json';
  /** No price: the asks of its identical copies, which stand far over what similar items ask. */
  readonly identical?: IdenticalAsks;
};

/** The members AgentPriceItemAnswer overrides on PriceAnswer's member schemas (`shown` is left out). */
const agentAnswerOverrides = {
  status: AgentPriceStatusSchema,
  form: z.enum(['itemText', 'json']),
} as const;

/**
 * PriceAnswer's shared rules, `shown` aside. A `no-mods` answer has no status meaning (never produced):
 * it keeps the ordered-range and cached rules only.
 */
const checkAgentAnswer = (answer: AgentPriceItemAnswer, ctx: Ctx): void => {
  const { status } = answer;
  if (status === 'no-mods') {
    checkOrderedRange(answer.band, ['band'], ctx);
    checkOrderedRange(answer.floor, ['floor'], ctx);
  } else {
    checkSharedPriceRules({ ...answer, status }, ctx);
  }
  checkCachedAnswer(answer, ctx);
};

const agentPriceItemAnswerRaw = z
  .strictObject(priceAnswerShape)
  .omit({ shown: true })
  .extend(agentAnswerOverrides)
  .extend({ identical: identicalAsksRaw.exactOptional() })
  .superRefine(checkAgentAnswer);
export const AgentPriceItemAnswerSchema: z.ZodType<AgentPriceItemAnswer> =
  agentPriceItemAnswerRaw satisfies SameType<AgentPriceItemAnswer, typeof agentPriceItemAnswerRaw>;

export type AgentPriceItemAnswerPartial = PartialView<AgentPriceItemAnswer>;

const agentPriceItemAnswerPartialRaw = z
  .strictObject(priceAnswerShape)
  .omit({ shown: true })
  .extend(agentAnswerOverrides)
  .extend({ identical: identicalAsksRaw })
  .partial();
export const AgentPriceItemAnswerPartialSchema: z.ZodType<AgentPriceItemAnswerPartial> =
  agentPriceItemAnswerPartialRaw satisfies SameType<
    AgentPriceItemAnswerPartial,
    typeof agentPriceItemAnswerPartialRaw
  >;

/**
 * The PoE1 answer: the PoE2 agent answer without `game`, `rates` and `ratesFrom`, `form` naming the old door's
 * forms (`item` for GGG's item object, `itemText` for text).
 */
export type AgentPriceItemAnswerPoe1 = Omit<
  AgentPriceItemAnswer,
  'game' | 'rates' | 'ratesFrom' | 'form' | 'identical'
> & {
  readonly form: 'item' | 'itemText';
};

const agentPriceItemAnswerPoe1Shape = {
  ...priceAnswerShape,
  ...agentAnswerOverrides,
  form: z.enum(['item', 'itemText']),
} as const;

const poe1Omitted = { shown: true, game: true, rates: true, ratesFrom: true } as const;

/** The ordered-range and cached rules; the status rules read rates, which a PoE1 answer does not carry. */
const checkAgentPoe1Answer = (answer: AgentPriceItemAnswerPoe1, ctx: Ctx): void => {
  checkOrderedRange(answer.band, ['band'], ctx);
  checkOrderedRange(answer.floor, ['floor'], ctx);
  checkCachedAnswer(answer, ctx);
};

const agentPriceItemAnswerPoe1Raw = z
  .strictObject(agentPriceItemAnswerPoe1Shape)
  .omit(poe1Omitted)
  .superRefine(checkAgentPoe1Answer);
export const AgentPriceItemAnswerPoe1Schema: z.ZodType<AgentPriceItemAnswerPoe1> =
  agentPriceItemAnswerPoe1Raw satisfies SameType<
    AgentPriceItemAnswerPoe1,
    typeof agentPriceItemAnswerPoe1Raw
  >;

export type AgentPriceItemAnswerPoe1Partial = PartialView<AgentPriceItemAnswerPoe1>;

const agentPriceItemAnswerPoe1PartialRaw = z
  .strictObject(agentPriceItemAnswerPoe1Shape)
  .omit(poe1Omitted)
  .partial();
export const AgentPriceItemAnswerPoe1PartialSchema: z.ZodType<AgentPriceItemAnswerPoe1Partial> =
  agentPriceItemAnswerPoe1PartialRaw satisfies SameType<
    AgentPriceItemAnswerPoe1Partial,
    typeof agentPriceItemAnswerPoe1PartialRaw
  >;

export const parseAgentPriceItemAnswer = (
  raw: unknown,
): Result<AgentPriceItemAnswer, ContractViolation> =>
  parseWith(AgentPriceItemAnswerSchema, 'AgentPriceItemAnswer', raw);
