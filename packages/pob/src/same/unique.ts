// Two copies of one unique, line by line after PoB's own cleaning on both sides (S43 R39, SC9.4, T11.2).
import type { Game } from '@exile-workbench/contracts';
import { effectiveDifferences, itemNameOf, type LineDifference } from './item-lines.ts';

export type CopiesCompared =
  | { readonly kind: 'the-same-lines' }
  /** Each line at its roll, null = that copy has no such line. A corruption is the line 'Corrupted'. */
  | { readonly kind: 'lines-differ'; readonly lines: readonly LineDifference[] }
  /** The two texts are no copies of one item. */
  | { readonly kind: 'other-items'; readonly mine: string; readonly theirs: string };

// A foulborn copy is the same unique with changed lines.
const uniqueName = (game: Game, text: string): string =>
  itemNameOf(game, text)
    .replace(/^foulborn /iu, '')
    .toLowerCase();

/** The lines in which two copies of one unique differ. Only the chosen variant of each counts. */
export const compareCopies = (game: Game, mine: string, theirs: string): CopiesCompared => {
  if (uniqueName(game, mine) !== uniqueName(game, theirs)) {
    return { kind: 'other-items', mine: itemNameOf(game, mine), theirs: itemNameOf(game, theirs) };
  }
  const lines = effectiveDifferences(game, mine, theirs);
  return lines.length === 0 ? { kind: 'the-same-lines' } : { kind: 'lines-differ', lines };
};
