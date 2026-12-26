// The pages' numbers, units and missing value (S15a R4, S15b R11, S15c R25; moved from the Hub's shared/text.ts 23.12.2026, S15b R27): digits grouped by `,` and one mark for a value there is none of. Pure.

/** The one mark of a missing value. */
export const MISSING = '—';

/** The minus sign of every painted number. */
export const MINUS = '−';

/** A number with at most `places` decimals, trailing zeros dropped. */
export const numberText = (v: number, places: number): string => {
  const format = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: places,
    minimumFractionDigits: 0,
  });
  return `${v < 0 ? MINUS : ''}${format.format(Math.abs(v))}`;
};

/** S15c R25: one decimal at 10 or more and at 0, three significant digits under 10, whole at 100 or more. */
export const placesOf = (v: number): number => {
  if (v >= 100) {
    return 0;
  }
  return v >= 10 || v === 0 ? 1 : Math.min(8, 2 - Math.floor(Math.log10(v)));
};

/** S15c R25's number. */
export const groupedAmount = (v: number): string => numberText(v, placesOf(Math.abs(v)));

/** An asked or paid price as its owner typed it: hundredths kept, a smaller one by its first digits. */
export const priceAmount = (v: number): string =>
  Math.abs(v) >= 0.01 ? numberText(v, 2) : groupedAmount(v);

/** A whole count. */
export const countText = (n: number): string => numberText(n, 0);

/** The table's own word for `key`, undefined when it has none. */
export const wordOf = (table: Readonly<Record<string, string>>, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const SHORT = { divine: 'div', exalted: 'ex', chaos: 'c' } as const;

/** The short unit a dense table prints a currency in; any other currency as it is named. */
export const shortUnit = (currency: string): string => wordOf(SHORT, currency) ?? currency;
