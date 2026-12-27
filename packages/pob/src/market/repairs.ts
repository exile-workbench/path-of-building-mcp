// What a slot is searched for once more: a higher floor when the site sorted only a part, a looser query when it found too few.
import type { Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import { withFloor, withoutCap, withoutNeeds } from './plan/query.ts';
import type { FoundListing, LookId, LookResult, SearchEnd, SlotPlan } from './types.ts';

/**
 * Where the site stops to count a search with weights. From there on it sorted a part of what it has, so the best can be missing.
 * PoE1 by `vendor/pob2/src/Classes/TradeQueryRequests.lua:102-112`; PoE2 seen on 27.12.2026: the same query with a higher floor had better ones.
 */
export const COUNT_END: Readonly<Record<Game, number>> = { poe1: 10_000, poe2: 2000 } as const;

/** Of a search with weights only: one without them counts further. */
export const isCountedOut = (game: Game, found: number): boolean => found >= COUNT_END[game];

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

export type Raise =
  | { readonly kind: 'search'; readonly plan: SlotPlan }
  /** The site wrote no sum on page 1, so there is nothing to put a higher floor by. */
  | { readonly kind: 'no-sum' };

/**
 * The same query with the smallest sum of `page` as its floor, `page` being page 1 of a search by the biggest sum. All of the page
 * is above it, so it finds no fewer than those, and as they are the top 10 of the 2,000 the site sorted, about a 200th of all is left.
 * Null when the site counted them all, or when the page has nothing higher to ask for.
 */
const raiseOf = (plan: SlotPlan, found: number, page: readonly FoundListing[]): Raise | null => {
  if (!isCountedOut(plan.row.game, found)) {
    return null;
  }
  const sums = page.flatMap(sumOf);
  if (sums.length === 0) {
    return { kind: 'no-sum' };
  }
  const floor = Math.min(...sums);
  return floor > (plan.floor ?? 0) ? { kind: 'search', plan: withFloor(plan, floor) } : null;
};

/** Which search is sent again with a higher floor, and by what name. */
export const RAISES: readonly {
  readonly from: 'best-sum' | 'raised-floor';
  readonly look: 'raised-floor' | 'raised-again';
}[] = [
  { from: 'best-sum', look: 'raised-floor' },
  { from: 'raised-floor', look: 'raised-again' },
] as const;

/** The pages of a look that was sent. */
type Sent = { readonly pages: readonly [LookResult, ...LookResult[]] };

/** A plan with what the site found by it. */
export type Counted = { readonly plan: SlotPlan; readonly found: number };

/** The higher floor for a look that was sent, `last` being its plan and count. */
export const raiseAfter = (last: Counted | null, look: Sent | undefined): Raise | null =>
  last === null || look === undefined
    ? null
    : raiseOf(last.plan, last.found, look.pages[0].listings);

/** Whether the look above a higher floor is read in place of the look's other pages: those are of the part the site sorted. */
export const isToRaise = (look: LookId, last: Counted | null, sent: Sent): boolean =>
  RAISES.some(({ from }) => from === look) && raiseAfter(last, sent)?.kind === 'search';

/** The same query without what the slot must keep. Null when there are enough, or nothing to take off. */
export const firstRepairOf = (last: Counted | null): SlotPlan | null =>
  last !== null && tooFew(last.found) && last.plan.needs.length > 0
    ? withoutNeeds(last.plan)
    : null;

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
