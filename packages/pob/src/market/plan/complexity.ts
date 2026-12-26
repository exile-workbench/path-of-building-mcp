// What a query costs against the trade site's limit, counted as PoB counts it (`vendor/pob2/src/Classes/TradeQueryGenerator.lua:1024-1149`).
import type { TradeQuery } from '../types.ts';

/** PoB's number for the site's limit. Not tried live. */
export const MAX_COMPLEXITY = 200;

const WEIGHT_GROUP = 54;
const OTHER_GROUP = 4;
/** One line in any group. */
export const LINE = 4;
/** Category and rarity together. */
const TYPE_FILTERS = 4;
const OTHER_FILTER = 3;
/** A unique's name, and its base. */
const NAME_AND_TYPE = 2 * 2;

export const complexityOf = ({ query }: TradeQuery): number => {
  const others = Object.entries(query.filters)
    .filter(([name]) => name !== 'type_filters')
    .flatMap(([, { filters }]) => Object.keys(filters));
  const filters = TYPE_FILTERS + OTHER_FILTER * others.length;
  if (!('stats' in query)) {
    return filters + NAME_AND_TYPE;
  }
  const groups = query.stats.map(
    (group) => (group.type === 'weight' ? WEIGHT_GROUP : OTHER_GROUP) + LINE * group.filters.length,
  );
  return groups.reduce((sum, cost) => sum + cost, filters);
};
