// NinjaPass (S8 data, R10, S17 data, R5): the strict payload of one stored pass, every overview body verbatim, in table
// order. v1 holds the exchange types (S8), v2 the 23 types of NINJA_TYPES (S17).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { LeagueIdSchema, type LeagueId } from '../common/ids.ts';
import {
  NINJA_EXCHANGE_TYPES,
  NinjaExchangeTypeSchema,
  type NinjaExchangeType,
} from './exchange-type.ts';
import { NinjaExchangeOverviewSchema, type NinjaExchangeOverview } from './overview.ts';
import { NinjaStashOverviewSchema, type NinjaStashOverview } from './stash-overview.ts';
import {
  NINJA_TYPES,
  NinjaTypeSchema,
  NinjaUniqueTypeSchema,
  type NinjaType,
  type NinjaUniqueType,
} from './unique-type.ts';

type NinjaPassOverview = {
  readonly type: NinjaExchangeType;
  readonly overview: NinjaExchangeOverview;
};

/** `missing` names the types given up for the pass (R6), non-empty when present. */
type NinjaPassV1 = {
  readonly v: 1;
  readonly source: 'poe.ninja/poe2/api/economy/exchange/current/overview';
  readonly league: LeagueId;
  readonly firstDownloadMs: number;
  readonly overviews: readonly NinjaPassOverview[];
  readonly missing?: readonly NinjaExchangeType[];
};

type NinjaPassOverviewV2 =
  | { readonly type: NinjaExchangeType; readonly overview: NinjaExchangeOverview }
  | { readonly type: NinjaUniqueType; readonly overview: NinjaStashOverview };

/** The 23-type pass (S17 R5): exchange bodies then unique bodies, `missing` over NinjaType. */
type NinjaPassV2 = {
  readonly v: 2;
  readonly source: 'poe.ninja/poe2/api/economy';
  readonly league: LeagueId;
  readonly firstDownloadMs: number;
  readonly overviews: readonly NinjaPassOverviewV2[];
  readonly missing?: readonly NinjaType[];
};

export type NinjaPass = NinjaPassV1 | NinjaPassV2;

/** Each type at most once, in the order of `order`. */
const inOrder =
  (order: readonly NinjaType[]) =>
  (overviews: readonly { readonly type: NinjaType }[]): boolean =>
    overviews.every(
      (o, i) =>
        i === 0 || order.indexOf(o.type) > order.indexOf(overviews[i - 1]?.type ?? 'Currency'),
    );

const ninjaPassV1Raw = z.strictObject({
  v: z.literal(1),
  source: z.literal('poe.ninja/poe2/api/economy/exchange/current/overview'),
  league: LeagueIdSchema,
  firstDownloadMs: z.int(),
  overviews: z
    .array(z.strictObject({ type: NinjaExchangeTypeSchema, overview: NinjaExchangeOverviewSchema }))
    .refine(inOrder(NINJA_EXCHANGE_TYPES), 'overviews are in table order, each type once'),
  missing: z.array(NinjaExchangeTypeSchema).min(1).exactOptional(),
});
const ninjaPassV1Checked = ninjaPassV1Raw satisfies SameType<NinjaPassV1, typeof ninjaPassV1Raw>;

const ninjaPassV2Raw = z.strictObject({
  v: z.literal(2),
  source: z.literal('poe.ninja/poe2/api/economy'),
  league: LeagueIdSchema,
  firstDownloadMs: z.int(),
  overviews: z
    .array(
      z.union([
        z.strictObject({ type: NinjaExchangeTypeSchema, overview: NinjaExchangeOverviewSchema }),
        z.strictObject({ type: NinjaUniqueTypeSchema, overview: NinjaStashOverviewSchema }),
      ]),
    )
    .refine(inOrder(NINJA_TYPES), 'overviews are in NINJA_TYPES order, each type once'),
  missing: z.array(NinjaTypeSchema).min(1).exactOptional(),
});
const ninjaPassV2Checked = ninjaPassV2Raw satisfies SameType<NinjaPassV2, typeof ninjaPassV2Raw>;

const ninjaPassRaw = z.discriminatedUnion('v', [ninjaPassV1Checked, ninjaPassV2Checked]);
export const NinjaPassSchema: z.ZodType<NinjaPass> = ninjaPassRaw satisfies SameType<
  NinjaPass,
  typeof ninjaPassRaw
>;
