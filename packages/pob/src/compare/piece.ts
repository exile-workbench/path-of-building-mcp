// The shape of what is measured of the other build on the first one (S43 R37): one difference, and what cannot be one.
import type { AskedChange } from '../changes/change.ts';
import type { ChangeRefusal } from '../engine/try-notes.ts';

/** One difference that can be measured by itself, or that cannot and says why. */
export type Piece = {
  readonly name: string;
  /** What has to be read with it, for example the lines in which two copies of one unique differ. */
  readonly about: readonly string[];
  /** 'config' = their config or their typed lines say so: nothing on the character gives it. */
  readonly from: 'build' | 'config';
  /** Both hands of the set, for a weapon that may not go into its hand alone. Gone once PoB was asked. */
  readonly bothHands?: Piece;
} & ({ readonly changes: readonly AskedChange[] } | { readonly refused: ChangeRefusal });

export type Pieces = {
  readonly pieces: readonly Piece[];
  /** What has no partner and is no piece: each with its place. */
  readonly onlyMine: readonly string[];
  readonly onlyTheirs: readonly string[];
  /** Skills and uniques of the other build the first one lacks, by name (R51). */
  readonly lacks: readonly string[];
  /** What differs and no kind of a change can carry over. */
  readonly notCarried: readonly string[];
};

/** What one kind of difference adds to them. */
export type Part = { readonly [K in keyof Pieces]?: Pieces[K] };
