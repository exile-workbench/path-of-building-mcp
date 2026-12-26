// The answer's warning lines two sides must spell alike: pricing writes them, the card knows which of them it already
// draws, and nobody reads their words. Exports REASON_JOIN, stackWarning, candidatesTail.

/** Joins the causes of a withheld band in `info.reason`; each cause is a warning line of its own too. */
export const REASON_JOIN = '; ' as const;

/** The line beside a stack's price. */
export const stackWarning = (size: number): string =>
  `the price is for one; this stack holds ${String(size)}`;

/** How the line of an unidentified unique ends: the uniques it can be. */
export const candidatesTail = (names: readonly string[]): string => `: ${names.join(', ')}`;
