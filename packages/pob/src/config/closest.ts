// The names nearest to a misspelt one (S40 R18, T5.1): what a refusal offers.

// Case, spaces and signs are no difference to a reader: 'enemy shocked' is meant for 'conditionEnemyShocked'.
const plain = (text: string): readonly string[] =>
  Array.from(text.toLowerCase().replaceAll(/[^a-z0-9]/g, ''));

/** How many letters have to be put in, taken out or replaced to make `a` into `b`. */
const edits = (a: readonly string[], b: readonly string[]): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of a.entries()) {
    const next = [i + 1];
    for (const [j, other] of b.entries()) {
      const replaced = (row[j] ?? 0) + (letter === other ? 0 : 1);
      next.push(Math.min(replaced, (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
};

/** A name that holds the whole asked text stands before every one that is only spelt like it. */
const distance = (asked: readonly string[], name: string): number => {
  const known = plain(name);
  return asked.length > 0 && known.join('').includes(asked.join(''))
    ? (known.length - asked.length) / (known.length + 1)
    : edits(asked, known);
};

const ordinal = (a: string, b: string): number => (a < b ? -1 : 1);

/** The `count` names nearest to `name`, the nearest first and equal ones by their letters (T7.4). Each name once. */
export const closest = (
  name: string,
  names: readonly string[],
  count: number,
): readonly string[] => {
  const asked = plain(name);
  return [...new Set(names)]
    .map((known) => ({ known, far: distance(asked, known) }))
    .sort((a, b) => (a.far === b.far ? ordinal(a.known, b.known) : a.far - b.far))
    .slice(0, count)
    .map(({ known }) => known);
};
