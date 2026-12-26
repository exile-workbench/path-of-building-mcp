// NinjaExchangeOverview (S8 data, R7): the loose body of one poe.ninja PoE2 exchange overview, unknown members kept (S1 R2).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

type NinjaOverviewCore = {
  readonly primary?: string;
  readonly secondary?: string;
  readonly rates?: Readonly<Record<string, number>>;
  readonly items?: readonly { readonly [member: string]: unknown }[];
  readonly [member: string]: unknown;
};

type NinjaOverviewLine = {
  readonly id: string;
  readonly primaryValue?: number;
  readonly volumePrimaryValue?: number;
  readonly sparkline?: { readonly [member: string]: unknown };
  readonly [member: string]: unknown;
};

type NinjaOverviewItem = {
  readonly id: string;
  readonly name: string;
  readonly detailsId?: string;
  readonly category?: string;
  readonly [member: string]: unknown;
};

export type NinjaExchangeOverview = {
  readonly core?: NinjaOverviewCore;
  readonly lines: readonly NinjaOverviewLine[];
  readonly items?: readonly NinjaOverviewItem[];
  readonly [member: string]: unknown;
};

const ninjaExchangeOverviewRaw = z.looseObject({
  core: z
    .looseObject({
      primary: z.string().exactOptional(),
      secondary: z.string().exactOptional(),
      rates: z.record(z.string(), z.number()).exactOptional(),
      items: z.array(z.looseObject({})).exactOptional(),
    })
    .exactOptional(),
  lines: z.array(
    z.looseObject({
      id: z.string(),
      primaryValue: z.number().exactOptional(),
      volumePrimaryValue: z.number().exactOptional(),
      sparkline: z.looseObject({}).exactOptional(),
    }),
  ),
  items: z
    .array(
      z.looseObject({
        id: z.string(),
        name: z.string(),
        detailsId: z.string().exactOptional(),
        category: z.string().exactOptional(),
      }),
    )
    .exactOptional(),
});
export const NinjaExchangeOverviewSchema: z.ZodType<NinjaExchangeOverview> =
  ninjaExchangeOverviewRaw satisfies SameType<
    NinjaExchangeOverview,
    typeof ninjaExchangeOverviewRaw
  >;
