// What a slot is searched for once more: a higher floor when the site sorted only a part, a looser query when it found too few.
import { z } from 'zod';
import { withFloor, withoutCap, withoutNeeds } from './plan/query.ts';
import type { FoundListing, LookId, SearchEnd, SlotPlan } from './types.ts';

/** From this count on the site sorted a part of what it found, so the best may be missing (`vendor/pob2/src/Classes/TradeQueryRequests.lua:102-112`). */
const CLIPPED = 10_000;
/** Fewer are too few to choose from. */
const ENOUGH = 10;

export const tooFew = (found: number): boolean => found < ENOUGH;

const SUM = /^Sum: (?<sum>\d+(?:\.\d+)?)/u;

/** PoE1 writes a line as text, PoE2 as an object with its text in it (`vendor/pob2/src/Classes/TradeQueryRequests.lua:449-450`). */
const LineSchema = z.union([
  z.string(),
  z.object({ description: z.string() }).transform((line) => line.description),
]);

/** The weighted sum the site writes on each listing of a look sorted by it (`vendor/pob2/src/Classes/TradeQueryRequests.lua:458`). */
const sumOf = ({ item }: FoundListing): readonly number[] => {
  const lines: unknown = item['pseudoMods'];
  return (Array.isArray(lines) ? lines : []).flatMap((line: unknown) => {
    const text = LineSchema.safeParse(line);
    const sum = text.success ? SUM.exec(text.data)?.groups?.['sum'] : undefined;
    return sum === undefined ? [] : [Number(sum)];
  });
};

/** Whether the trade site refused the query for its size. The words are the site's own. */
export const isTooComplex = (
  end: SearchEnd,
): end is Extract<SearchEnd, { readonly kind: 'refused' }> =>
  end.kind === 'refused' && end.refusal.kind === 'ggg' && /too complex/iu.test(end.refusal.text);

/** Whether the site wants a login: then half the lines are refused as well. Its own words, seen live on 14.12.2026. */
export const wantsLogin = (text: string): boolean => /logging in will increase/iu.test(text);

export type FirstRepair =
  | {
      readonly kind: 'search';
      readonly look: Extract<LookId, 'raised-floor' | 'without-needs'>;
      readonly plan: SlotPlan;
    }
  /** The site wrote no sum on page 1, so there is nothing to put a higher floor by. */
  | { readonly kind: 'no-sum' };

/** Null when nothing is to be repaired, or nothing can be loosened. `page` is page 1 of look 1. */
export const firstRepairOf = (
  plan: SlotPlan,
  found: number,
  page: readonly FoundListing[],
): FirstRepair | null => {
  if (found >= CLIPPED) {
    const sums = page.flatMap(sumOf);
    const raised = withFloor(plan, (Math.max(...sums) + (plan.floor ?? 0)) / 2);
    return sums.length === 0
      ? { kind: 'no-sum' }
      : { kind: 'search', look: 'raised-floor', plan: raised };
  }
  return tooFew(found) && plan.needs.length > 0
    ? { kind: 'search', look: 'without-needs', plan: withoutNeeds(plan) }
    : null;
};

/** The same query without its cap, for its count. Null when there are enough, or no cap to take off. */
export const secondRepairOf = (plan: SlotPlan, found: number): SlotPlan | null =>
  tooFew(found) && plan.cap !== null ? withoutCap(plan) : null;

type FoundUnder = {
  /** By the last search for rares, uniques by theirs. Null = not answered. */
  readonly rares: number | null;
  readonly uniques: number | null;
  /** Rares cannot have the must lines. */
  readonly onlyUniques: boolean;
};

/** Whether all that has the must lines is counted without the cap: too few were found of the kind that can have them. */
export const isMustCounted = (
  { cap }: Pick<SlotPlan, 'cap'>,
  { rares, uniques, onlyUniques }: FoundUnder,
): boolean =>
  cap !== null &&
  (onlyUniques ? uniques === null || tooFew(uniques) : rares !== null && tooFew(rares));

/** A filter no repair takes off, so whether it was in the way is not known. */
export type Untried = 'must' | 'level' | 'attributes';

export const untriedOf = ({ must, limits }: SlotPlan): readonly Untried[] => [
  ...(must.length > 0 ? (['must'] as const) : []),
  ...(limits.kind === 'later' ? [] : (['level'] as const)),
  ...(limits.kind === 'level-and-attributes' ? (['attributes'] as const) : []),
];
