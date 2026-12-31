// What a run of `outfit` takes and gives, as plain facts with no words.
import type { Divine, Result } from '@exile-workbench/contracts';
import type { EquippedItem } from '../../engine/protocol.ts';
import type { AskedState } from '../../measure/place.ts';
import type { MeasuredRow } from '../../measure/row.ts';
import type { By } from '../../measure/score.ts';
import type { LookListing } from '../slot-looks.ts';
import type { UpgradeBuild, UpgradeRun, Upgrades } from '../upgrade-types.ts';
import type { ChosenSet } from './choose.ts';
import type { Hold } from './rules.ts';
import type { LowerFloor, StateTold } from './states.ts';

export type OutfitAsk = {
  readonly build: UpgradeBuild;
  readonly by?: By;
  /** For the whole set. */
  readonly budget: Divine;
  /** Null = those of a whole build. */
  readonly slots: readonly string[] | null;
  readonly hold: readonly Hold[];
  readonly later: boolean;
  /** Other states of the build that every answered set has to hold in too. Null = the one with the banner down that the player plants, where it counts one. */
  readonly alsoIn: readonly AskedState[] | null;
  /** How many sets are answered. */
  readonly top: number;
};

export type OutfitRun = Omit<UpgradeRun, 'report'> & {
  /** All that is ready so far, in place of what was told before. */
  readonly report: (soFar: Outfit) => void;
};

export type OutfitItem = LookListing & {
  readonly slot: string;
  readonly divine: Divine;
  readonly worn: EquippedItem | null;
  /** The handle, or why there is none. Null while the run goes on. */
  readonly handle: Result<string, string> | null;
};

/** The set once more with the runes and anoints of the worn items on it. */
export type Dressed =
  | { readonly kind: 'measured'; readonly row: MeasuredRow; readonly broken: readonly string[] }
  | { readonly kind: 'not-measured'; readonly why: string };

export type OutfitSet = Pick<ChosenSet, 'role'> & {
  readonly price: Divine;
  readonly items: readonly OutfitItem[];
  readonly row: MeasuredRow;
  /** Null when no worn item has a rune or an anoint, or it was not reached. */
  readonly dressed: Dressed | null;
  /** What it has in each other state. */
  readonly states: readonly StateTold[];
};

export type OutfitStep = {
  /** More than one = they are changed together. */
  readonly items: readonly OutfitItem[];
  /** With everything before it. */
  readonly spent: Divine;
  readonly row: MeasuredRow;
};

type OutfitOrder = {
  readonly steps: readonly OutfitStep[];
  /** False = not every order was measured, so one with smaller steps can exist. */
  readonly isProven: boolean;
};

/** What came of a slot: how many of its listings were measured, and how many of them went into sets. */
type SlotCount = {
  readonly slot: string;
  readonly measured: number;
  readonly tried: number;
};

/** A round of searches that was not sent for some slots. */
export type Missed = {
  readonly what: string;
  readonly slots: readonly string[];
  readonly why: string;
};

/** What stood against sets in the other states. */
export type RefusedThere = {
  /** How many sets have numbers there, or broke something in one of the states. */
  readonly measured: number;
  /** Those that broke something, with the most frequent reason. */
  readonly broken: {
    readonly sets: number;
    readonly most: { readonly state: string; readonly what: string; readonly sets: number };
  } | null;
  /** Those with no numbers there, and why the first one. */
  readonly blind: { readonly sets: number; readonly state: string; readonly why: string } | null;
};

export type Outfit = {
  readonly budget: Divine;
  readonly hold: readonly Hold[];
  /** Without `by`: the least of each figure of the score, as the build is given. */
  readonly floors: readonly Hold[];
  /** What cannot be worn yet was let in. */
  readonly later: boolean;
  /** The resistances that are at their cap now, so that they are held. */
  readonly capped: readonly string[];
  /** The same of the Squire, by the least that is held. */
  readonly squireHeld: readonly Hold[];
  /** The searches: one outcome a slot. */
  readonly found: Upgrades;
  readonly counts: readonly SlotCount[];
  readonly missed: readonly Missed[];
  /** How many sets of several items were measured, those of the order among them. */
  readonly setsMeasured: number;
  /** The sets one engine gave no numbers for, and why the first one. They stand in no answer. */
  readonly withoutNumbers: { readonly count: number; readonly why: string } | null;
  /** How often a set was measured in another state, and whether that ended before every finalist was. */
  readonly inStates: {
    readonly names: readonly string[];
    readonly measured: number;
    /** Or one that would be answered was not measured there for another reason. */
    readonly isCut: boolean;
    /** None was measured there yet, and one that holds as the build is given waits for it. */
    readonly isWaiting: boolean;
    /** Null = nothing stood against a set there. */
    readonly refused: RefusedThere | null;
    /** The floors the build itself is under in a state, so that a set is held to a lower one there. */
    readonly floors: readonly { readonly state: string; readonly floors: readonly LowerFloor[] }[];
  };
  /**
   * Of a build that counts a banner the player plants: whether its sets were held with it down without being asked. Null = it counts
   * none, or the caller named other states.
   */
  readonly banner: 'held' | 'off' | 'failed' | null;
  /** The movement speed of the build, where the caller gave no floor for it. */
  readonly speed: readonly Hold[];
  /** The best first. */
  readonly sets: readonly OutfitSet[];
  /** Without any set: the best one by the score that breaks something. Null when there is a set, or no such one. */
  readonly broken:
    | (Pick<OutfitSet, 'items' | 'price' | 'row'> & {
        readonly why: readonly string[];
        /** Why it has no numbers in another state. Null = it has, or was not measured there. */
        readonly noNumbers: string | null;
      })
    | null;
  /** Of the best set. Null when there is none, or it was not reached. */
  readonly order: OutfitOrder | null;
  /** Why Path of Building gave no more numbers. Null when it did. */
  readonly stopped: string | null;
};
