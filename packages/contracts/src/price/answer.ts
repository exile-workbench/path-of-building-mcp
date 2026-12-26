// PriceAnswer (S1 R13): the strict wire answer of POST /price 200, with the shared R15 and R16 rules and the answer-only ones.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import {
  ChaosSchema,
  DivineSchema,
  type Chaos,
  type Divine,
  type Money,
} from '../common/amounts.ts';
import {
  CurrencyIdSchema,
  GameSchema,
  LeagueIdSchema,
  QueryIdSchema,
  type Game,
  type LeagueId,
  type QueryId,
} from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import { checkOrderedRange, checkSharedPriceRules, issue } from './rules.ts';
import { PriceStepSchema, type PriceStep } from './run.ts';
import {
  BandSchema,
  ChaosPriceSchema,
  LowerRollsSchema,
  PriceBasisSchema,
  PriceStatusSchema,
  RatesFromSchema,
  RatesSchema,
  ShownSchema,
  SpendSchema,
  StackSchema,
  UniqueCandidatesSchema,
  type Band,
  type ChaosPrice,
  type LowerRoll,
  type PriceBasis,
  type PriceStatus,
  type Rates,
  type RatesFrom,
  type Shown,
  type ShownAlt,
  type Spend,
  type Stack,
} from './shared.ts';

/** The members of `page-price-item-poe2.json`'s `shape`, plus R13's optional `unidentified` and `uniqueCandidates`. */
export type PriceAnswer = {
  readonly ok: true;
  readonly league: LeagueId;
  readonly game: Game;
  readonly status: PriceStatus;
  readonly price: ChaosPrice | null;
  readonly divine: Divine | null;
  readonly rates: Rates;
  readonly ratesFrom: RatesFrom;
  readonly basis: PriceBasis | null;
  readonly band: Band | null;
  readonly floor: Band | null;
  readonly comparables: number;
  readonly queryId: QueryId | null;
  readonly rung: number | null;
  readonly spend: Spend;
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly form: 'itemText';
  readonly warnings: readonly string[];
  readonly shown: Shown;
  readonly stack?: Stack;
  readonly thin?: true;
  readonly unidentified?: true;
  readonly uniqueCandidates?: readonly string[];
  /** S4 R13: the price stands on copies with lower rolls of these lines. */
  readonly lowerRolls?: readonly LowerRoll[];
  /** S21 R5: the run's structured facts the panel's chips read. */
  readonly facts?: PriceFacts;
  /** S20 R33: `shown.market.asks` in chaos, for the card to draw in its own unit; absent when the run has none. */
  readonly marketAsks?: Chaos;
  /** S21 R5: the run's ladder steps. */
  readonly steps?: readonly PriceStep[];
  /** S21 R5: the origin of the stored check a cached answer repeats; never on an uncached answer. */
  readonly cachedFrom?: string;
  /**
   * The price ignores modifier lines the game data maps to no stat (each named in
   * warnings); never on a cached answer, since such an answer is never stored as a run.
   */
  readonly partial?: true;
  /** S24 R29: the market clears the item at or under its game's trash ceiling, not worth the time to list. */
  readonly trash?: true;
  /** S6 R49: poe.ninja's stored prices of `uniqueCandidates`, dearest first; a candidate it has no line of is left out. */
  readonly candidatePrices?: readonly CandidatePrice[];
  /** S4 R50: what the sellers of too few similar items ask, cheapest first, never a price; absent under two. */
  readonly fewAsks?: readonly FewAsk[];
};

/** S4 R50: one ask in its seller's currency; `name`: the currency's item name, absent when the game data has none. */
type FewAsk = Money & { readonly name?: string };

/** S6 R49: what poe.ninja says a unique sells for identified, never the copy's price; `from`: the lowest of its other bases; `linesVary`: one price for copies whose lines differ. */
type CandidatePrice = ShownAlt & {
  readonly name: string;
  readonly from?: true;
  readonly linesVary?: true;
};

/** S21 R5: the run members the chips read; `soften` without its step, `populationSwap` with its swap-refused step's total. */
export type PriceFacts = {
  readonly droppedMods: readonly string[];
  readonly loweredMins: boolean;
  readonly soften: { readonly path: string; readonly factor: number } | null;
  readonly relaxedIdentity: readonly string[];
  readonly medianAgeDays: number | null;
  readonly freshCount: number;
  readonly stale: boolean;
  readonly priceFixing: boolean;
  readonly populationSwap: {
    readonly droppedText: string;
    readonly ratio: number;
    readonly total: number | null;
  } | null;
};

type Ctx = z.core.$RefinementCtx;

/** R16 over cached, ageMinutes and spend: a cached answer spent nothing, an uncached one is 0 minutes old. */
export const checkCachedAnswer = (
  answer: Pick<PriceAnswer, 'cached' | 'ageMinutes' | 'spend'>,
  ctx: Ctx,
): void => {
  if (answer.cached) {
    for (const key of ['searches', 'fetches'] as const) {
      if (answer.spend[key] !== 0) {
        issue(ctx, ['spend', key], `a cached answer spends 0 ${key}`);
      }
    }
  } else if (answer.ageMinutes !== 0) {
    issue(ctx, ['ageMinutes'], 'an uncached answer is 0 minutes old');
  }
};

/** R16: each priced name is one of `uniqueCandidates`, once. */
const checkCandidatePrices = (answer: PriceAnswer, ctx: Ctx): void => {
  const unpriced = new Set(answer.uniqueCandidates);
  for (const [index, { name }] of (answer.candidatePrices ?? []).entries()) {
    if (!unpriced.delete(name)) {
      issue(ctx, ['candidatePrices', index, 'name'], 'a priced name is a candidate, once');
    }
  }
};

/** R16 and R15 over the members only the answer holds: cached, ageMinutes, shown, candidatePrices, fewAsks. */
const checkAnswerOnly = (answer: PriceAnswer, ctx: Ctx): void => {
  checkCachedAnswer(answer, ctx);
  checkCandidatePrices(answer, ctx);
  if ((answer.shown.price === null) !== (answer.price === null)) {
    issue(ctx, ['shown', 'price'], 'shown.price is null exactly when price is null');
  }
  if (answer.status === 'no-market' && answer.shown.info !== null) {
    issue(ctx, ['shown', 'info'], 'shown.info is null on no-market');
  }
  checkOrderedRange(answer.shown.band, ['shown', 'band'], ctx);
  checkOrderedRange(answer.shown.info, ['shown', 'info'], ctx);
  const info = answer.shown.info;
  if (answer.fewAsks !== undefined && (answer.status !== 'insufficient_data' || info !== null)) {
    issue(ctx, ['fewAsks'], 'fewAsks comes with insufficient_data and no shown.info only');
  }
  if (info !== null && (info.unit === undefined) !== (info.asks === undefined)) {
    issue(
      ctx,
      ['shown', 'info', 'unit'],
      'shown.info.unit comes with shown.info.asks, and only with them',
    );
  }
};

/** PriceAnswer's member schemas by name (isolatedDeclarations wants the type spelled out). */
export type PriceAnswerShape = {
  readonly ok: z.ZodLiteral<true>;
  readonly league: typeof LeagueIdSchema;
  readonly game: typeof GameSchema;
  readonly status: typeof PriceStatusSchema;
  readonly price: z.ZodNullable<typeof ChaosPriceSchema>;
  readonly divine: z.ZodNullable<typeof DivineSchema>;
  readonly rates: typeof RatesSchema;
  readonly ratesFrom: typeof RatesFromSchema;
  readonly basis: z.ZodNullable<typeof PriceBasisSchema>;
  readonly band: z.ZodNullable<typeof BandSchema>;
  readonly floor: z.ZodNullable<typeof BandSchema>;
  readonly comparables: z.ZodInt;
  readonly queryId: z.ZodNullable<typeof QueryIdSchema>;
  readonly rung: z.ZodNullable<z.ZodInt>;
  readonly spend: typeof SpendSchema;
  readonly cached: z.ZodBoolean;
  readonly ageMinutes: z.ZodInt;
  readonly form: z.ZodLiteral<'itemText'>;
  readonly warnings: z.ZodArray<z.ZodString>;
  readonly shown: typeof ShownSchema;
  readonly stack: z.ZodExactOptional<typeof StackSchema>;
  readonly thin: z.ZodExactOptional<z.ZodLiteral<true>>;
  readonly unidentified: z.ZodExactOptional<z.ZodLiteral<true>>;
  readonly uniqueCandidates: z.ZodExactOptional<typeof UniqueCandidatesSchema>;
  readonly lowerRolls: z.ZodExactOptional<typeof LowerRollsSchema>;
};

/** The member schemas of PriceAnswer, the refinements aside. AgentPriceItemAnswer builds on them. */
export const priceAnswerShape: PriceAnswerShape = {
  ok: z.literal(true),
  league: LeagueIdSchema,
  game: GameSchema,
  status: PriceStatusSchema,
  price: ChaosPriceSchema.nullable(),
  divine: DivineSchema.nullable(),
  rates: RatesSchema,
  ratesFrom: RatesFromSchema,
  basis: PriceBasisSchema.nullable(),
  band: BandSchema.nullable(),
  floor: BandSchema.nullable(),
  comparables: z.int().min(0),
  queryId: QueryIdSchema.nullable(),
  rung: z.int().min(0).nullable(),
  spend: SpendSchema,
  cached: z.boolean(),
  ageMinutes: z.int().min(0),
  form: z.literal('itemText'),
  warnings: z.array(z.string()),
  shown: ShownSchema,
  stack: StackSchema.exactOptional(),
  thin: z.literal(true).exactOptional(),
  unidentified: z.literal(true).exactOptional(),
  uniqueCandidates: UniqueCandidatesSchema.exactOptional(),
  lowerRolls: LowerRollsSchema.exactOptional(),
} as const;

const priceFactsRaw = z.strictObject({
  droppedMods: z.array(z.string()),
  loweredMins: z.boolean(),
  soften: z.strictObject({ path: z.string(), factor: z.number().min(0) }).nullable(),
  relaxedIdentity: z.array(z.string()),
  medianAgeDays: z.number().min(0).nullable(),
  freshCount: z.int().min(0),
  stale: z.boolean(),
  priceFixing: z.boolean(),
  populationSwap: z
    .strictObject({
      droppedText: z.string(),
      ratio: z.number().min(0),
      total: z.int().min(0).nullable(),
    })
    .nullable(),
});
const PriceFactsSchema: z.ZodType<PriceFacts> = priceFactsRaw satisfies SameType<
  PriceFacts,
  typeof priceFactsRaw
>;

const candidatePriceRaw = z.strictObject({
  name: z.string(),
  amount: z.number().min(0),
  unit: z.enum(['exalted', 'chaos', 'divine']),
  from: z.literal(true).exactOptional(),
  linesVary: z.literal(true).exactOptional(),
});

const fewAskRaw = z.strictObject({
  amount: z.number(),
  currency: CurrencyIdSchema,
  name: z.string().exactOptional(),
});

// S21 R5, S20 R33: these members sit beside priceAnswerShape, never in it, so AgentPriceItemAnswer keeps its shape.
const priceAnswerRaw = z
  .strictObject({
    ...priceAnswerShape,
    facts: PriceFactsSchema.exactOptional(),
    marketAsks: ChaosSchema.exactOptional(),
    steps: z.array(PriceStepSchema).exactOptional(),
    cachedFrom: z
      .string()
      .regex(/^[\x20-\x7e]{1,64}$/u)
      .exactOptional(),
    partial: z.literal(true).exactOptional(),
    trash: z.literal(true).exactOptional(),
    candidatePrices: z.array(candidatePriceRaw).min(1).max(20).exactOptional(),
    fewAsks: z.array(fewAskRaw).min(2).exactOptional(),
  })
  .superRefine((answer, ctx) => {
    checkSharedPriceRules(answer, ctx);
    checkAnswerOnly(answer, ctx);
    if (!answer.cached && answer.cachedFrom !== undefined) {
      issue(ctx, ['cachedFrom'], 'cachedFrom comes with a cached answer only');
    }
    if (answer.cached && answer.partial !== undefined) {
      issue(ctx, ['partial'], 'a partial answer is never cached');
    }
    // A partial price can be far too low, so it calls no item trash (S24 R29).
    if (answer.partial !== undefined && answer.trash !== undefined) {
      issue(ctx, ['trash'], 'a partial answer never carries trash');
    }
  });
export const PriceAnswerSchema: z.ZodType<PriceAnswer> = priceAnswerRaw satisfies SameType<
  PriceAnswer,
  typeof priceAnswerRaw
>;

/** Parses a wire answer: the answer, or a ContractViolation naming `PriceAnswer`. */
export const parsePriceAnswer = (raw: unknown): Result<PriceAnswer, ContractViolation> =>
  parseWith(PriceAnswerSchema, 'PriceAnswer', raw);
