// NinjaStashOverview: the loose body of one poe.ninja PoE2 unique stash item overview, unknown members kept.
// A line's `id` is a number on this feed, so it is not read.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

type NinjaStashCore = {
  readonly primary?: string;
  readonly secondary?: string;
  readonly rates?: Readonly<Record<string, number>>;
  readonly items?: readonly { readonly [member: string]: unknown }[];
  readonly [member: string]: unknown;
};

type NinjaStashLine = {
  readonly name?: string;
  readonly baseType?: string;
  readonly primaryValue?: number;
  readonly listingCount?: number;
  /** Whether the line prices corrupted copies: poe.ninja has one line a name and base, never both kinds. */
  readonly corrupted?: boolean;
  readonly detailsId?: string;
  readonly sparkLine?: { readonly [member: string]: unknown };
  readonly [member: string]: unknown;
};

export type NinjaStashOverview = {
  readonly core?: NinjaStashCore;
  readonly lines: readonly NinjaStashLine[];
  readonly [member: string]: unknown;
};

const ninjaStashOverviewRaw = z.looseObject({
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
      name: z.string().exactOptional(),
      baseType: z.string().exactOptional(),
      primaryValue: z.number().exactOptional(),
      listingCount: z.number().exactOptional(),
      corrupted: z.boolean().exactOptional(),
      detailsId: z.string().exactOptional(),
      sparkLine: z.looseObject({}).exactOptional(),
    }),
  ),
});
export const NinjaStashOverviewSchema: z.ZodType<NinjaStashOverview> =
  ninjaStashOverviewRaw satisfies SameType<NinjaStashOverview, typeof ninjaStashOverviewRaw>;
