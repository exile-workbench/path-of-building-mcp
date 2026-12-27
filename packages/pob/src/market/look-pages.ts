// One look of a slot with the pages it was read to, and those pages as one result.
import type { ListingId } from '@exile-workbench/contracts';
import { orderRows } from '../measure/order.ts';
import type { MeasuredListing } from './slot-looks.ts';
import type { FoundListing, KeptOut, LookId, LookResult, MustCount } from './types.ts';
import type { LookAsk } from './waits.ts';

export const PAGE_SIZE = 10;

export type Look = {
  readonly ask: LookAsk;
  readonly pages: readonly [LookResult, ...LookResult[]];
  /** How many of the pages were measured. */
  readonly measured: number;
  /** Its last measured page put nothing among the best, or a page was refused. */
  readonly over: boolean;
};

export const foundBy = ({ total, idsAvailable }: LookResult): number => total ?? idsAvailable;

const addKept = (a: KeptOut, b: KeptOut): KeptOut => ({
  noPrice: a.noPrice + b.noPrice,
  noAccount: a.noAccount + b.noAccount,
  gone: a.gone + b.gone,
});

export const asOne = ({ pages: [first, ...more] }: Pick<Look, 'pages'>): LookResult => ({
  ...first,
  listings: [first, ...more].flatMap(({ listings }) => listings),
  keptOut: more.reduce((sum, { keptOut }) => addKept(sum, keptOut), first.keptOut),
});

/** Whether every listing the look found was fetched. */
export const hasAll = (look: Look | undefined): boolean =>
  look !== undefined &&
  look.pages.length * PAGE_SIZE >= Math.max(foundBy(look.pages[0]), look.pages[0].idsAvailable);

/** Whether one of `listings` is among the `top` best measured rows. */
export const isAmongBest = (
  rows: readonly MeasuredListing[],
  listings: readonly FoundListing[],
  top: number,
): boolean => {
  const best = new Set(
    orderRows(rows.map(({ row }) => row))
      .filter(({ rank }) => rank !== null)
      .slice(0, top)
      .map(({ row }) => row),
  );
  return rows.some(
    ({ row, listing }) => best.has(row) && listings.some(({ id }) => id === listing.id),
  );
};

/** After a raise: the other pages of look 1 are open again where the looks above a higher floor brought fewer than `instead` pages of new listings. */
export const reopenFirst = (looks: Map<LookId, Look>, instead: number): void => {
  const first = looks.get('best-sum');
  const idsOf = (look: Look | undefined): readonly ListingId[] =>
    look?.pages.flatMap(({ listings }) => listings.map(({ id }) => id)) ?? [];
  const known = new Set(idsOf(first));
  const above = [looks.get('raised-floor'), looks.get('raised-again')].flatMap(idsOf);
  const brought = new Set(above.filter((id) => !known.has(id))).size;
  if (first !== undefined) {
    looks.set('best-sum', { ...first, over: brought >= instead * PAGE_SIZE });
  }
};

/** What the looks under the budget found of rares and of uniques with the must lines. Null = not answered. */
export const foundUnder = (looks: ReadonlyMap<LookId, Look>): Omit<MustCount, 'any'> => {
  const most = (ids: readonly LookId[]): number | null => {
    const found = ids.flatMap((id) => looks.get(id)?.pages[0] ?? []).map(foundBy);
    return found.length === 0 ? null : Math.max(...found);
  };
  return {
    rares: most(['best-sum', 'cheapest', 'without-needs']),
    uniques: most(['must-unique']),
  };
};
