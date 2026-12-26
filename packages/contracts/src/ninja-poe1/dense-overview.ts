// NinjaPoe1Dense (S23 R26, data): the loose body of poe.ninja's PoE1 dense overview, the members APT reads
// (`apt: renderer/src/web/background/Prices.ts:6-11`, `:163-225`), unknown members kept (S1 R2).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** One priced line: `variant` names a gem level, a base's item level and influence, a card stack. */
export type NinjaPoe1Line = {
  readonly name: string;
  readonly chaos: number;
  readonly graph?: readonly (number | null)[];
  readonly variant?: string;
  readonly [member: string]: unknown;
};

/** One block; APT splits the body at each `{"type":"` and keeps the types of its namespace map. */
type NinjaPoe1Block = {
  readonly type: string;
  readonly lines: readonly NinjaPoe1Line[];
  readonly [member: string]: unknown;
};

export type NinjaPoe1Dense = {
  readonly itemOverviews: readonly NinjaPoe1Block[];
  readonly [member: string]: unknown;
};

const lineRaw = z.looseObject({
  name: z.string(),
  chaos: z.number(),
  graph: z.array(z.number().nullable()).exactOptional(),
  variant: z.string().exactOptional(),
});
const denseRaw = z.looseObject({
  itemOverviews: z.array(z.looseObject({ type: z.string(), lines: z.array(lineRaw) })),
});
export const NinjaPoe1DenseSchema: z.ZodType<NinjaPoe1Dense> = denseRaw satisfies SameType<
  NinjaPoe1Dense,
  typeof denseRaw
>;
