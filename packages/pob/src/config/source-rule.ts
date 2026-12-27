// The shape of the source tables of both games: what can produce a config option's state.
import type { PobValue } from '../engine/protocol.ts';

/** A wording PoB's data uses. `example` is one of its lines: a test finds it in PoB's files and holds it against `pattern`. */
export type LinePattern = { readonly pattern: RegExp; readonly example: string };

/** What can produce one option's state. Names are PoB's, separated by ', '. */
export type SourceRule = {
  /** Skills that give the state on their own, in PoB's words for them. */
  readonly gems?: string;
  /** Skills that may give it: PoB's words leave it open. They make an answer 'not-checked', never 'source'. */
  readonly maybeGems?: string;
  /** Supports that add it to a skill they fit. The facts do not say whether they fit, so they count as `maybeGems` do. */
  readonly supports?: string;
  /** Supports that keep the skills of their own group from giving it. */
  readonly stoppedBy?: string;
  /** Lines of items, flasks, charms and passives that give it. */
  readonly lines?: readonly LinePattern[];
  /** Lines that may give it. A wide pattern among them keeps an unknown wording from reading as "no source". */
  readonly maybeLines?: readonly LinePattern[];
  /** Lines that take it away from the whole character. */
  readonly forbids?: readonly LinePattern[];
  /** Which sources PoB turns on by itself, so a switched-off option credits nothing less. */
  readonly pobCounts?: 'lines' | 'all';
  /** The skills of `gems` PoB turns the state on for by itself. */
  readonly pobCountsGems?: string;
  /** Only play can judge the value: the values to print the numbers at. 'choices' = each choice of the list. */
  readonly play?: readonly PobValue[] | 'choices';
  /** PoB shows this option only where it found something that gives the state: read = the build has a source, and what may give it does. */
  readonly provenByRead?: true;
  /** It is of the Squire: only his items and the gems in him count. */
  readonly of?: 'squire';
  /** PoB reads this option only while that one is on. */
  readonly needs?: string;
  /** It ends by itself in play. Not marked where PoB's name of the option says so, as "Recently" does. */
  readonly temporary?: true;
};

/** By PoB's variable name of the option. */
export type SourceTable = Readonly<Record<string, SourceRule>>;
