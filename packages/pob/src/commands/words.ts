// Short texts every command prints the same way (S40 T1.5): a long list with how many are left, and a part that is there or not.

// "Cold Damage, Cold Ailment Duration" is the name of one passive.
const betweenOf = (items: readonly string[]): string =>
  items.some((item) => item.includes(',')) ? '; ' : ', ';

/** The items one after the other, told apart by semicolons where one of them holds a comma. */
export const listOf = (items: readonly string[]): string => items.join(betweenOf(items));

/** The first `shown` items and how many are left. */
export const firstOf = (
  items: readonly string[],
  shown: number,
  between: string = betweenOf(items),
): string => {
  const left = items.length - shown;
  const text = items.slice(0, shown).join(between);
  return left > 0 ? `${text} and ${String(left)} more` : text;
};

/** `before` and the text, nothing when there is no text. */
export const after = (before: string, text: string): string =>
  text === '' ? '' : `${before}${text}`;
