// Which of the measured sets are answered: the best for the budget, a clearly cheaper one that keeps most of its gain, then others that are cheaper or better than every set beside them.
import type { Divine } from '@exile-workbench/contracts';
import { isWithin, priceOf, shareOf, type MeasuredSet } from './sets.ts';

/** Of the best set's price: at most this much is clearly cheaper. */
export const CHEAPER_PRICE = 0.6;
/** Of the best set's gain: more than this is most of it. */
export const MOST_OF_GAIN = 0.5;

export type ChosenSet = {
  readonly role: 'best' | 'cheaper' | 'other';
  readonly set: MeasuredSet;
};

type Valued = { readonly set: MeasuredSet; readonly price: Divine; readonly score: number };

const bestFirst = (a: Valued, b: Valued): number =>
  a.score === b.score ? a.price - b.price : b.score - a.score;

/** The best for each price: no set of it costs as much as a better one. */
const frontOf = (sets: readonly Valued[]): readonly Valued[] => {
  let least = Infinity;
  return sets.toSorted(bestFirst).filter(({ price }) => {
    const isCheaper = price < least;
    least = Math.min(least, price);
    return isCheaper;
  });
};

/** The best first. Empty when no measured set gains and breaks nothing. */
export const chosenSets = (
  measured: readonly MeasuredSet[],
  { budget, top }: { readonly budget: Divine; readonly top: number },
): readonly ChosenSet[] => {
  const front = frontOf(
    measured.flatMap((set) => {
      const price = priceOf(set.items);
      const { score, broken } = set;
      return score !== null && score > 0 && broken.length === 0 && isWithin(price, budget)
        ? [{ set, price, score }]
        : [];
    }),
  );
  const [best, ...rest] = front;
  if (best === undefined) {
    return [];
  }
  const kept = ({ score, price }: Valued): number => score / best.score - price / best.price;
  const [cheaper] = rest
    .filter(
      ({ score, price }) =>
        isWithin(price, shareOf(best.price, CHEAPER_PRICE)) && score > best.score * MOST_OF_GAIN,
    )
    .toSorted((a, b) => kept(b) - kept(a));
  const others = rest.filter((each) => each !== cheaper);
  return [
    { role: 'best' as const, set: best.set },
    ...(cheaper === undefined ? [] : [{ role: 'cheaper' as const, set: cheaper.set }]),
    ...others.map(({ set }) => ({ role: 'other' as const, set })),
  ].slice(0, top);
};
