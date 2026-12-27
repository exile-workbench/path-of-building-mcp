// A read list with the prices its rows have by now: the daemon makes it at the read, the overlay again with each gem's price from the trade site: rowWith, listAnswerOf.
import { ChaosSchema } from '../common/amounts.ts';
import type { VisionAnswer, VisionNamed, VisionRow } from './vision.ts';

export type VisionList = Extract<VisionAnswer, { readonly kind: 'list' }>;

/** The row with its item: the price of a counted row carries the worth of all of it. */
export const rowWith = (row: VisionRow, item: VisionNamed): VisionRow => {
  const { count: size } = row;
  const { price } = item;
  if (price === null || size === null || size <= 1) {
    return { ...row, item };
  }
  const stack = { size, total: ChaosSchema.parse(price.chaos * size) };
  return { ...row, item: { ...item, price: { ...price, stack } } };
};

/** A row's whole worth in chaos, null with no price. */
const worthOf = ({ item }: VisionRow): number | null => {
  const price = item?.price ?? null;
  return price === null ? null : (price.stack?.total ?? price.chaos);
};

/** The dearest row among those with a price, the first of equals; a row still waited for may be dearer, so the mark says it. */
export const listAnswerOf = (
  read: Pick<VisionList, 'game' | 'rows' | 'isWhole' | 'missing'>,
): VisionList => {
  const { game, rows, missing = 0 } = read;
  const isWhole = read.isWhole === true && missing === 0;
  const worths = rows.map(worthOf);
  const row = worths.indexOf(Math.max(...worths.filter((worth) => worth !== null)));
  // A count nobody read may make its row the dearest.
  const isAllRead = rows.every(
    ({ item, count, noItem }) =>
      noItem === true || (item !== null && item.ask === undefined && count !== null),
  );
  const mark = isWhole && isAllRead ? 'best' : 'best of the rows read';
  return {
    kind: 'list',
    game,
    rows,
    isWhole,
    ...(missing === 0 ? {} : { missing }),
    best: row === -1 ? null : { row, mark },
    unpriced: worths.filter((worth) => worth === null).length,
  };
};
