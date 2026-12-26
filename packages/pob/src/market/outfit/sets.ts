// What the search over sets works with: an item for one slot, a set of them, and a set that was measured whole.
import { DivineSchema, type Divine } from '@exile-workbench/contracts';
import { ordinal } from '../../builds/build-id.ts';

/** A found item with what it does alone. The search only guesses by it, the numbers of a set are measured. */
export type SetItem = {
  /** The listing's id. */
  readonly id: string;
  readonly slot: string;
  readonly divine: Divine;
  readonly score: number;
  /** What each figure whose gain counts only up to a limit would add to the score without the limit. */
  readonly pools: readonly number[];
  /** What it moves of each margin (`rules.ts`), in their order. */
  readonly effects: readonly number[];
  /** It breaks something when nothing else changes. */
  readonly breaks: boolean;
};

/** At most one item a slot. A slot that has none keeps the worn item. */
export type ItemSet = readonly SetItem[];

/** Something a set takes away that the build has now, or a floor it does not reach. */
export type Broken = {
  /** The same for every set that breaks it, in words a count of them can be told with. */
  readonly what: string;
  readonly text: string;
  /** The other state of the build it breaks in. Absent = in the build as given. */
  readonly state?: string;
};

export type MeasuredSet = {
  readonly items: ItemSet;
  /** Null = Path of Building gives it no number that can be compared, or did not take it. */
  readonly score: number | null;
  /** As those of an item. */
  readonly pools: readonly number[];
  readonly margins: readonly number[];
  readonly broken: readonly Broken[];
};

/** Each set measured whole, in their order. Fewer than asked = the run ended before the rest. */
export type MeasureSets = (sets: readonly ItemSet[]) => Promise<readonly MeasuredSet[]>;

/** The same for the same items, whatever their order. */
export const setKey = (items: ItemSet): string =>
  JSON.stringify(items.map(({ slot, id }) => [slot, id].join(' ')).toSorted(ordinal));

export const priceOf = (items: ItemSet): Divine =>
  DivineSchema.parse(items.reduce((sum, { divine }) => sum + divine, 0));

/** A part of a price. */
export const shareOf = (price: Divine, share: number): Divine => DivineSchema.parse(price * share);

// The last digits of a sum are no price.
const NOISE = 1e-9;

export const isWithin = (price: Divine, budget: Divine): boolean => price <= budget * (1 + NOISE);
