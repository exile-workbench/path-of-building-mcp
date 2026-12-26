// The answer's warning lines two sides must spell alike: pricing writes them, the card knows which of them it already
// draws, and nobody reads their words (S1 R17). Exports REASON_JOIN, stackWarning, candidatesTail.

/** Joins the causes of a withheld band in `info.reason`; each cause is a warning line of its own too (S4 R34). */
export const REASON_JOIN = '; ' as const;

/** The line beside a stack's price (S8 R25). */
export const stackWarning = (size: number): string =>
  `the price is for one; this stack holds ${String(size)}`;

/** How the line of an unidentified unique ends: the uniques it can be (S4 X47). */
export const candidatesTail = (names: readonly string[]): string => `: ${names.join(', ')}`;
