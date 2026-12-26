// The kinds of change a row may take from PoB's quick calculator (S41 R12, D-S41-3, T10.2): none, so every row is a full rebuild.
import type { Game } from '@exile-workbench/contracts';
import type { Change } from './protocol.ts';

type QuickKind = {
  readonly kind: Change['kind'];
  /** The outputs the quick way does not compute: an answer names them. */
  readonly notComputed: readonly string[];
};

/**
 * A kind enters for one game once, on every corpus build of it that can hold the kind, the quick way equals the real
 * one in every output it answers, for the whole named list of that kind. A new PoB pin empties the table again.
 */
export const QUICK_KINDS: Readonly<Record<Game, readonly QuickKind[]>> = {
  poe1: [],
  poe2: [],
} as const;
