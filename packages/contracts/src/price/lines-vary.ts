// The PoE2 uniques poe.ninja has one price for while their copies differ (S42 R33, S6 R49, R54): game-data marks their names,
// the price window its own poe.ninja row, and the Hub says why. Pure. Exports doLinesVary, LINES_VARY_TIP.

/** Why such a price reads `about`. */
export const LINES_VARY_TIP =
  'poe.ninja has one price for all copies. The lines differ, so a copy can cost less or far more.';

/**
 * Whether a unique's lines differ from copy to copy, where the PoE2 table's `fixedStats` does not say it. True: PoB2 has
 * its lines as `Variant:` choices of one drop, and The Adorned's one line rolls 13 to 127 %. False: every line is fixed.
 * A PoB2 variant that is an old patch (`Pre 0.4.0`) is no choice.
 */
const OWN_WORD: readonly (readonly [string, boolean])[] = [
  ["Atziri's Splendour", true],
  ['Controlled Metamorphosis', true],
  ['Guiding Palm', true],
  ['Mageblood', true],
  ['Sunsplinter', true],
  ['The Adorned', true],
  ['The Vertex', true],
  ["Runeseeker's Call", false],
] as const;

/** Whether the lines of a record of the PoE2 item table differ from copy to copy; false for any that is no unique. */
export const doLinesVary = ({
  refName,
  unique,
}: {
  readonly refName: string;
  readonly unique?: { readonly fixedStats?: readonly string[] | undefined } | undefined;
}): boolean =>
  unique !== undefined &&
  (OWN_WORD.find(([name]) => name === refName)?.[1] ?? unique.fixedStats !== undefined);
