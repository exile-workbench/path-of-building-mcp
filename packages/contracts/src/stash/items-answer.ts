// StashItemsAnswer (S29 R7, R9): the loose answer of GET /character-window/get-stash-items, the tab list and one tab's items.
// The member names are the old reader's (`old: service-dotnet/src/Stash/StashParser.cs`), a member the schema does not name is kept.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** One listed tab: `n` its name, `i` the index `tabIndex` takes. */
export type StashTab = {
  readonly id: string;
  readonly n: string;
  readonly i: number;
  readonly type: string;
  readonly colour?: {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly [member: string]: unknown;
  };
  readonly [member: string]: unknown;
};

/** One item of the asked tab. The answer does not name its tab. */
export type StashItem = {
  readonly id: string;
  readonly typeLine: string;
  readonly baseType: string;
  readonly name: string;
  readonly frameType: number;
  /** Absent = one item. */
  readonly stackSize?: number;
  readonly ilvl?: number;
  readonly [member: string]: unknown;
};

/** Any tab or item that fails refuses the whole answer, never a partial list. */
export type StashItemsAnswer = {
  readonly numTabs: number;
  /** Present when the call asked `tabs=1`. */
  readonly tabs?: readonly StashTab[];
  readonly items: readonly StashItem[];
  readonly [member: string]: unknown;
};

const tabRaw = z.looseObject({
  id: z.string().min(1),
  n: z.string(),
  i: z.int().min(0),
  type: z.string(),
  colour: z.looseObject({ r: z.number(), g: z.number(), b: z.number() }).exactOptional(),
});

const itemRaw = z.looseObject({
  id: z.string().min(1),
  typeLine: z.string(),
  baseType: z.string(),
  name: z.string(),
  frameType: z.int(),
  stackSize: z.int().exactOptional(),
  ilvl: z.int().exactOptional(),
});

const stashItemsAnswerRaw = z.looseObject({
  numTabs: z.int().min(0),
  tabs: z.array(tabRaw).exactOptional(),
  items: z.array(itemRaw),
});
export const StashItemsAnswerSchema: z.ZodType<StashItemsAnswer> =
  stashItemsAnswerRaw satisfies SameType<StashItemsAnswer, typeof stashItemsAnswerRaw>;
