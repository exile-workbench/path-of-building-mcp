// PriceRun (S1 R12): S4's whole result and S5's stored row, strict, version 1, with the R15 and R16 rules applied.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { ChaosSchema, DivineSchema, type Chaos, type Divine } from '../common/amounts.ts';
import {
  CurrencyIdSchema,
  GameSchema,
  LeagueIdSchema,
  QueryIdSchema,
  type CurrencyId,
  type Game,
  type LeagueId,
  type QueryId,
} from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import { checkOrderedRange, checkSharedPriceRules } from './rules.ts';
import {
  BandSchema,
  ChaosPriceSchema,
  FloorSchema,
  InfoBandSchema,
  LowerRollsSchema,
  PriceBasisSchema,
  PriceListingSchema,
  PriceStatusSchema,
  RatesFromSchema,
  RatesSchema,
  SpendSchema,
  StackSchema,
  UniqueCandidatesSchema,
  type Band,
  type ChaosPrice,
  type Floor,
  type InfoBand,
  type LowerRoll,
  type PriceBasis,
  type PriceListing,
  type PriceStatus,
  type Rates,
  type RatesFrom,
  type Spend,
  type Stack,
} from './shared.ts';
import { PRICE_RUN_VERSION } from './version.ts';

export type PriceMode = {
  readonly amount: number;
  readonly currency: CurrencyId;
  readonly count: number;
  readonly chaos: Chaos;
};

export type StrictAnchor = {
  readonly rung: number;
  readonly total: number;
  readonly asks: readonly Chaos[];
  readonly ownAsks: readonly Chaos[];
  readonly applied: boolean;
  readonly relaxedLow: Chaos | null;
  readonly separatedBy: readonly string[];
};

export type CountOracle = {
  readonly skipped: string;
  readonly guess?: string;
  readonly spent?: number;
};

/** S13 R35: the count oracle's vote over its fetched page (the spec's `CountOracleObservation` is `CountOracle | CountVote`). */
export type CountVote = {
  readonly guess: string;
  readonly spent: number;
  readonly total: number;
  readonly page: number;
  readonly votes: Readonly<Record<string, number>>;
  readonly basis?: 'exactly-one-missing' | 'any-missing';
  readonly abstained: number;
  readonly named: string | null;
  readonly agreed?: boolean;
};

export type ModVectorEntry = {
  readonly id: string | null;
  readonly text: string;
  readonly min: number | null;
};

export type Soften = {
  readonly path: string;
  readonly factor: number;
  readonly step: number;
};

export type PopulationSwap = {
  readonly droppedText: string;
  readonly ratio: number;
};

export type PriceStep = {
  readonly index: number;
  readonly kind: string;
  readonly mods: number | null;
  readonly total: number | null;
  readonly dropped: readonly string[] | null;
  readonly softened: readonly string[] | null;
  readonly factor: number | null;
  readonly verdict: string | null;
  /** S13 R37: the oracle row's fill count and the stat text it named. */
  readonly oracle?: { readonly fill: number; readonly named: string | null };
  /** S13 R36: the drop the oracle named. */
  readonly byOracle?: true;
  /** S4 R48: the one currency a `currency-sweep` row asked for. */
  readonly currency?: CurrencyId;
};

export type PriceRung = {
  readonly droppedId: string;
  readonly droppedText: string;
  readonly totalBefore: number;
  readonly totalAfter: number;
  readonly droppedKey?: string;
};

export type DropOrderEntry = {
  readonly text: string;
  readonly key: number;
  readonly source: string;
};

export type PriceRun = {
  readonly v: typeof PRICE_RUN_VERSION;
  readonly runId: string;
  readonly game: Game;
  readonly league: LeagueId;
  readonly form: 'itemText';
  readonly status: PriceStatus;
  readonly price: ChaosPrice | null;
  readonly divine: Divine | null;
  readonly basis: PriceBasis | null;
  readonly band: Band | null;
  readonly info: InfoBand | null;
  readonly floor: Floor | null;
  readonly marketAsks: Chaos | null;
  readonly mode: PriceMode | null;
  readonly medianChaos: Chaos | null;
  readonly medianAgeDays: number | null;
  readonly priceFixing: boolean;
  readonly outliersRemoved: number;
  readonly comparables: number;
  readonly freshCount: number;
  readonly stale: boolean;
  readonly totalMatching: number;
  readonly droppedMine: number;
  readonly identified: boolean;
  readonly rates: Rates;
  readonly ratesFrom: RatesFrom;
  readonly strictAnchor: StrictAnchor | null;
  readonly countOracle: CountOracle | CountVote | null;
  readonly queryBody: string | null;
  readonly modVector: readonly ModVectorEntry[];
  readonly droppedMods: readonly string[];
  readonly loweredMins: boolean;
  readonly soften: Soften | null;
  readonly relaxedIdentity: readonly string[];
  readonly unimposedMods: readonly string[];
  readonly populationSwap: PopulationSwap | null;
  readonly steps: readonly PriceStep[];
  readonly rungs: readonly PriceRung[];
  readonly dropOrderPreview: readonly DropOrderEntry[];
  readonly spend: Spend;
  readonly queryId: QueryId | null;
  readonly rung: number | null;
  readonly listings: readonly PriceListing[];
  readonly outliers: readonly PriceListing[];
  readonly warnings: readonly string[];
  readonly stack?: Stack;
  readonly thin?: true;
  readonly unidentified?: true;
  readonly uniqueCandidates?: readonly string[];
  /** Absent when the answering search kept every small whole roll (S4 R13), and on a run stored before 25.12.2026. */
  readonly lowerRolls?: readonly LowerRoll[];
};

// R16: every number finite and >= 0 (zod's number refuses Infinity and NaN), except strictAnchor.rung and modVector.min (a roll can be negative).
const count = z.int().min(0);
const amount = z.number().min(0);

const modeSchema = z.strictObject({
  amount,
  currency: CurrencyIdSchema,
  count: z.int().min(2),
  chaos: ChaosSchema,
});

const strictAnchorSchema = z.strictObject({
  rung: z.int().min(-1),
  total: count,
  asks: z.array(ChaosSchema),
  ownAsks: z.array(ChaosSchema),
  applied: z.boolean(),
  relaxedLow: ChaosSchema.nullable(),
  separatedBy: z.array(z.string()),
});

const countOracleSchema = z.strictObject({
  skipped: z.string(),
  guess: z.string().exactOptional(),
  spent: count.exactOptional(),
});

const countVoteSchema = z.strictObject({
  guess: z.string(),
  spent: count,
  total: count,
  page: count,
  votes: z.record(z.string(), count),
  basis: z.enum(['exactly-one-missing', 'any-missing']).exactOptional(),
  abstained: count,
  named: z.string().nullable(),
  agreed: z.boolean().exactOptional(),
});

const modVectorEntrySchema = z.strictObject({
  id: z.string().nullable(),
  text: z.string(),
  min: z.number().nullable(),
});

const stepSchema = z.strictObject({
  index: z.int().min(1),
  kind: z.string(),
  mods: count.nullable(),
  total: count.nullable(),
  dropped: z.array(z.string()).nullable(),
  softened: z.array(z.string()).nullable(),
  factor: amount.nullable(),
  verdict: z.string().nullable(),
  oracle: z.strictObject({ fill: count, named: z.string().nullable() }).exactOptional(),
  byOracle: z.literal(true).exactOptional(),
  currency: CurrencyIdSchema.exactOptional(),
});

/** S21 R5: one ladder step, as the answer's `steps` carries it. */
export const PriceStepSchema: z.ZodType<PriceStep> = stepSchema satisfies SameType<
  PriceStep,
  typeof stepSchema
>;

const rungSchema = z.strictObject({
  droppedId: z.string(),
  droppedText: z.string(),
  totalBefore: count,
  totalAfter: count,
  droppedKey: z.string().exactOptional(),
});

/** S13 R11: one stored rung, as the learner reads `answer.rungs` alone. */
export const PriceRungSchema: z.ZodType<PriceRung> = rungSchema satisfies SameType<
  PriceRung,
  typeof rungSchema
>;

const dropOrderEntrySchema = z.strictObject({ text: z.string(), key: amount, source: z.string() });

const priceRunRaw = z
  .strictObject({
    v: z.literal(PRICE_RUN_VERSION),
    // 16 bytes of the injected rng as lower-case hex (S4 fills it).
    runId: z.string().regex(/^[0-9a-f]{32}$/),
    game: GameSchema,
    league: LeagueIdSchema,
    form: z.literal('itemText'),
    status: PriceStatusSchema,
    price: ChaosPriceSchema.nullable(),
    divine: DivineSchema.nullable(),
    basis: PriceBasisSchema.nullable(),
    band: BandSchema.nullable(),
    info: InfoBandSchema.nullable(),
    floor: FloorSchema.nullable(),
    marketAsks: ChaosSchema.nullable(),
    mode: modeSchema.nullable(),
    medianChaos: ChaosSchema.nullable(),
    medianAgeDays: amount.nullable(),
    priceFixing: z.boolean(),
    outliersRemoved: count,
    comparables: count,
    freshCount: count,
    stale: z.boolean(),
    totalMatching: count,
    droppedMine: count,
    identified: z.boolean(),
    rates: RatesSchema,
    ratesFrom: RatesFromSchema,
    strictAnchor: strictAnchorSchema.nullable(),
    countOracle: z.union([countOracleSchema, countVoteSchema]).nullable(),
    queryBody: z.string().nullable(),
    modVector: z.array(modVectorEntrySchema),
    droppedMods: z.array(z.string()),
    loweredMins: z.boolean(),
    lowerRolls: LowerRollsSchema.exactOptional(),
    soften: z.strictObject({ path: z.string(), factor: amount, step: count }).nullable(),
    relaxedIdentity: z.array(z.string()),
    unimposedMods: z.array(z.string()),
    populationSwap: z.strictObject({ droppedText: z.string(), ratio: amount }).nullable(),
    steps: z.array(stepSchema),
    rungs: z.array(rungSchema),
    dropOrderPreview: z.array(dropOrderEntrySchema),
    spend: SpendSchema,
    queryId: QueryIdSchema.nullable(),
    rung: count.nullable(),
    listings: z.array(PriceListingSchema),
    outliers: z.array(PriceListingSchema),
    warnings: z.array(z.string()),
    stack: StackSchema.exactOptional(),
    thin: z.literal(true).exactOptional(),
    unidentified: z.literal(true).exactOptional(),
    uniqueCandidates: UniqueCandidatesSchema.exactOptional(),
  })
  .superRefine((run, ctx) => {
    checkSharedPriceRules(run, ctx);
    checkOrderedRange(run.info, ['info'], ctx);
  });
export const PriceRunSchema: z.ZodType<PriceRun> = priceRunRaw satisfies SameType<
  PriceRun,
  typeof priceRunRaw
>;

/** Parses a stored or computed run: the run, or a ContractViolation naming `PriceRun`. */
export const parsePriceRun = (raw: unknown): Result<PriceRun, ContractViolation> =>
  parseWith(PriceRunSchema, 'PriceRun', raw);
