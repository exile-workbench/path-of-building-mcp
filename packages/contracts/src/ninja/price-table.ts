// NinjaPriceTable: the strict price table derived once at write, stored in
// `ninja_passes.prices`. v1 and v2 (the unique lines and the core-rate guard) parse, every reader gets v2.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { CurrencyIdSchema, type CurrencyId } from '../common/ids.ts';
import { NinjaExchangeTypeSchema, type NinjaExchangeType } from './exchange-type.ts';
import {
  NinjaTypeSchema,
  NinjaUniqueTypeSchema,
  type NinjaType,
  type NinjaUniqueType,
} from './unique-type.ts';

/** A spike-guarded line: stored at `dearest`, `raw` the downloaded price, both in divines. */
type NinjaSpike = {
  readonly raw: number;
  readonly dearest: number;
};

type NinjaPriceLine = {
  readonly type: NinjaExchangeType;
  readonly divines: number;
  readonly chaos: number;
  readonly thin: boolean;
  readonly spike?: NinjaSpike;
};

/** `byTradeId` is chaos per unit, keys ordinal-sorted, `chaos` 1, `divine` and `exalted` included. `lines` is keyed by item name. */
export type NinjaPriceTableV1 = {
  readonly v: 1;
  readonly divineChaos: number;
  readonly exaltedPerDivine: number;
  readonly exaltedChaos: number;
  readonly byTradeId: Readonly<Record<CurrencyId, number>>;
  readonly lines: Readonly<Record<string, NinjaPriceLine>>;
  readonly readTypes: readonly NinjaExchangeType[];
  readonly currencySha256: string;
};

/** One unique line: the identified item's price, `variant` its base (null for UniqueFlasks). */
export type NinjaUniqueLine = {
  readonly type: NinjaUniqueType;
  readonly variant: string | null;
  readonly divines: number;
  readonly chaos: number;
  readonly listingCount: number | null;
  readonly thin: boolean;
  /** True = the price of corrupted copies, false = of the others. Absent = poe.ninja did not say, or a pass stored before it was kept. */
  readonly corrupted?: boolean;
};

/** A guarded core rate: `raw` as downloaded, `bound` as stored, both > 0. */
export type CoreGuard = {
  readonly raw: number;
  readonly bound: number;
};

/** The pass's types poe.ninja quoted in exalted, in table order, read in divines at the pass's own rate. */
type NinjaRebase = {
  readonly exaltedPerDivine: number;
  readonly types: readonly NinjaType[];
};

/**
 * `uniques` is keyed by unique name, each array non-empty. `core` is present only when a rate was guarded, `rebased`
 * only when an overview of the pass was quoted in exalted: every number is in divines either way.
 */
export type NinjaPriceTableV2 = Omit<NinjaPriceTableV1, 'v' | 'readTypes'> & {
  readonly v: 2;
  readonly readTypes: readonly NinjaType[];
  readonly uniques: Readonly<Record<string, readonly NinjaUniqueLine[]>>;
  readonly core?: { readonly chaos?: CoreGuard; readonly exalted?: CoreGuard };
  readonly rebased?: NinjaRebase;
  /** The exalted-quoted types left out of the pass at a raw rate the core guard clamps (never re-based). */
  readonly rebaseRefused?: NinjaRebase;
  /** A new league's pass stored with no independent rate to check its exalted per divine. */
  readonly unconfirmed?: { readonly earlierPasses: number };
};

/** Every reader's table: a stored v1 is upgraded on parse. */
// lift-verified 2026-10-31 sonarjs/redundant-type-aliases fires without it
// eslint-disable-next-line sonarjs/redundant-type-aliases -- the readers' stable name: a v3 moves this one line
export type NinjaPriceTable = NinjaPriceTableV2;

const positive = z.number().positive();

const ordinalSorted = (keys: readonly string[]): boolean =>
  keys.every((k, i) => i === 0 || (keys[i - 1] ?? '') < k);

const byTradeIdRaw = z
  .record(CurrencyIdSchema, positive)
  .refine((rates) => ordinalSorted(Object.keys(rates)), 'byTradeId keys are ordinal-sorted');

const linesRaw = z.record(
  z.string(),
  z.strictObject({
    type: NinjaExchangeTypeSchema,
    divines: positive,
    chaos: positive,
    thin: z.boolean(),
    spike: z.strictObject({ raw: positive, dearest: positive }).exactOptional(),
  }),
);

type CoreRates = {
  readonly divineChaos: number;
  readonly exaltedChaos: number;
  readonly byTradeId: Readonly<Record<string, number>>;
};

const CORE_IDS = 'byTradeId holds chaos 1, divine at divineChaos and exalted at exaltedChaos';

const holdsCoreIds = (t: CoreRates): boolean => {
  const rates = new Map<string, number>(Object.entries(t.byTradeId));
  return (
    rates.get('chaos') === 1 &&
    rates.get('divine') === t.divineChaos &&
    rates.get('exalted') === t.exaltedChaos
  );
};

const ninjaPriceTableV1Raw = z
  .strictObject({
    v: z.literal(1),
    divineChaos: positive,
    exaltedPerDivine: positive,
    exaltedChaos: positive,
    byTradeId: byTradeIdRaw,
    lines: linesRaw,
    readTypes: z.array(NinjaExchangeTypeSchema),
    currencySha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .refine(holdsCoreIds, CORE_IDS);
const ninjaPriceTableV1Checked = ninjaPriceTableV1Raw satisfies SameType<
  NinjaPriceTableV1,
  typeof ninjaPriceTableV1Raw
>;

const coreGuardRaw = z.strictObject({ raw: positive, bound: positive });

const rebaseRaw = z.strictObject({
  exaltedPerDivine: positive,
  types: z.array(NinjaTypeSchema).min(1),
});

const ninjaPriceTableV2Raw = z
  .strictObject({
    v: z.literal(2),
    divineChaos: positive,
    exaltedPerDivine: positive,
    exaltedChaos: positive,
    byTradeId: byTradeIdRaw,
    lines: linesRaw,
    readTypes: z.array(NinjaTypeSchema),
    currencySha256: z.string().regex(/^[0-9a-f]{64}$/),
    uniques: z.record(
      z.string(),
      z
        .array(
          z.strictObject({
            type: NinjaUniqueTypeSchema,
            variant: z.string().nullable(),
            divines: positive,
            chaos: positive,
            listingCount: z.int().nonnegative().nullable(),
            thin: z.boolean(),
            corrupted: z.boolean().exactOptional(),
          }),
        )
        .min(1),
    ),
    core: z
      .strictObject({
        chaos: coreGuardRaw.exactOptional(),
        exalted: coreGuardRaw.exactOptional(),
      })
      .exactOptional(),
    rebased: rebaseRaw.exactOptional(),
    rebaseRefused: rebaseRaw.exactOptional(),
    unconfirmed: z.strictObject({ earlierPasses: z.int().min(0).max(2) }).exactOptional(),
  })
  .refine(holdsCoreIds, CORE_IDS);
const ninjaPriceTableV2Checked = ninjaPriceTableV2Raw satisfies SameType<
  NinjaPriceTableV2,
  typeof ninjaPriceTableV2Raw
>;

/** A v1 table as v2: no unique lines, no guarded rate, the same read types. */
export const upgradeTable = (t: NinjaPriceTableV1): NinjaPriceTableV2 => ({
  v: 2,
  divineChaos: t.divineChaos,
  exaltedPerDivine: t.exaltedPerDivine,
  exaltedChaos: t.exaltedChaos,
  byTradeId: t.byTradeId,
  lines: t.lines,
  readTypes: t.readTypes,
  currencySha256: t.currencySha256,
  uniques: {},
});

const ninjaPriceTableRaw = z
  .discriminatedUnion('v', [ninjaPriceTableV1Checked, ninjaPriceTableV2Checked])
  .transform((t): NinjaPriceTableV2 => (t.v === 1 ? upgradeTable(t) : t));
export const NinjaPriceTableSchema: z.ZodType<NinjaPriceTable> =
  ninjaPriceTableRaw satisfies SameType<NinjaPriceTable, typeof ninjaPriceTableRaw>;
