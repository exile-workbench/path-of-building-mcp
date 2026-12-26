// One look of a slot with the pages it was read to (S42 R15), and those pages as one result.
import type { KeptOut, LookId, LookResult, MustCount } from './types.ts';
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

export const asOne = ({ pages: [first, ...more] }: Look): LookResult => ({
  ...first,
  listings: [first, ...more].flatMap(({ listings }) => listings),
  keptOut: more.reduce((sum, { keptOut }) => addKept(sum, keptOut), first.keptOut),
});

/** Whether every listing the look found was fetched. */
export const hasAll = (look: Look | undefined): boolean =>
  look !== undefined &&
  look.pages.length * PAGE_SIZE >= Math.max(foundBy(look.pages[0]), look.pages[0].idsAvailable);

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
