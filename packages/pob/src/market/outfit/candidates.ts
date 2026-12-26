// The few items of a slot that go into sets: the best for each price, those that break something alone among them, and those that give what a set must not lose.
import type { SetItem } from './sets.ts';

/** How many of a slot are kept: with 18 slots of 7 a round of the search weighs every one of them. */
const KEPT = 7;
const PARTS = { clean: 3, all: 2, repairing: 2 } as const;

/** The best by `worth` for each price, the cheapest first. */
const frontBy = (
  items: readonly SetItem[],
  worth: (item: SetItem) => number,
): readonly SetItem[] => {
  let best = -Infinity;
  return items
    .toSorted((a, b) => (a.divine === b.divine ? worth(b) - worth(a) : a.divine - b.divine))
    .filter((item) => {
      const isBetter = worth(item) > best;
      best = Math.max(best, worth(item));
      return isBetter;
    });
};

/** `count` of them over the whole range, both ends among them. */
const spread = (items: readonly SetItem[], count: number): readonly SetItem[] =>
  items.length <= count
    ? items
    : Array.from(
        { length: count },
        (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))],
      ).filter((item) => item !== undefined);

/** What an item gives of the margins, each as a share of the most that one of the slot gives. */
const givesOf = (items: readonly SetItem[]): ((item: SetItem) => number) => {
  const most = (items[0]?.effects ?? []).map((_, i) =>
    Math.max(0, ...items.map(({ effects }) => effects[i] ?? 0)),
  );
  return ({ effects }) =>
    effects.reduce((sum, effect, i) => {
      const biggest = most[i] ?? 0;
      return biggest > 0 && Number.isFinite(effect) ? sum + Math.max(0, effect) / biggest : sum;
    }, 0);
};

export const fewOf = (items: readonly SetItem[]): readonly SetItem[] => {
  const byId = [...new Map(items.map((item) => [item.id, item])).values()];
  const score = ({ score: own }: SetItem): number => own;
  const gives = givesOf(byId);
  const front = spread(
    frontBy(
      byId.filter(({ breaks }) => !breaks),
      score,
    ),
    PARTS.clean,
  );
  const chosen = new Set([
    ...front,
    ...spread(frontBy(byId, score), PARTS.all),
    ...spread(
      frontBy(
        byId.filter((item) => gives(item) > 0),
        gives,
      ),
      PARTS.repairing,
    ),
  ]);
  const others = byId.filter((item) => !chosen.has(item)).toSorted((a, b) => b.score - a.score);
  return [...chosen, ...others].slice(0, KEPT);
};
