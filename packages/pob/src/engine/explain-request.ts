// What the engine request `explain` takes and what it reads off PoB's main pass (S44 R1 to R3): groups of modifiers with their sources, single values, breakdowns.
import type { ChangeRefusal, TouchedLine, TryNotes } from './try-notes.ts';

/** PoB's types of a modifier that hold a number, and 'FLAG', a rule that is on or off. */
export type ModifierType = 'BASE' | 'INC' | 'MORE' | 'OVERRIDE' | 'FLAG';

/**
 * Whose modifiers. 'skill' and 'minion-skill' = the list of the main skill with that actor's own behind it.
 * 'enemy' stands under the conditions of the character's main skill, 'minion-enemy' is the one the minion hits, under those of the minion's.
 */
export type ModifierStore =
  'character' | 'skill' | 'enemy' | 'minion' | 'minion-skill' | 'minion-enemy';

/**
 * What PoB holds true while it sums. 'none' = nothing is handed over. 'slot' = a piece of armour. A hand is the main
 * skill's with that weapon. `hit` sets whether the hit is a critical one, 'any' leaves it as the skill has it.
 */
export type ConditionSet =
  | { readonly set: 'none' }
  | { readonly set: 'slot'; readonly slot: string }
  | {
      readonly set: 'skill' | 'main-hand' | 'off-hand';
      readonly hit: 'any' | 'critical' | 'not-critical';
    };

/** One sum or product of PoB: what `Sum`, `More`, `Override` or `Flag` of that store gives for all the names together. */
export type GroupAsk = {
  /** The caller's name of the group, one of a kind in a request. */
  readonly id: string;
  readonly store: ModifierStore;
  readonly under: ConditionSet;
  readonly type: ModifierType;
  /** PoB's names of the modifiers, at most 8, in the order PoB hands them over: the rounding of `MORE` follows it. */
  readonly names: readonly string[];
};

/** One value PoB holds outside its plain outputs. */
export type ValueAsk = {
  /** The caller's name of the value, one of a kind in a request. */
  readonly id: string;
  readonly actor: 'character' | 'minion';
  /**
   * The table it stands in. 'outputs' = the nested ones, for example `MainHand`. 'armour' = PoB's own reading of a worn
   * piece, the path is the slot and the defence. 'conversion' and 'gain' = the main skill's two tables. A hand's 'conversion' is the one
   * PoB takes for its hits: PoE1 makes one a hand. 'constants' = `data.misc`.
   */
  readonly of:
    | 'outputs'
    | 'skill-data'
    | 'skill-flags'
    | 'skill-effect'
    | 'weapon-1'
    | 'weapon-2'
    | 'armour'
    | 'conversion'
    | 'conversion-main-hand'
    | 'conversion-off-hand'
    | 'gain'
    | 'constants';
  readonly path: readonly string[];
};

/** A breakdown is named as PoB names it, a minion's as `Minion.<name>`, a hand's as `MainHand.<name>`. */
export type ReadAsk = {
  readonly groups: readonly GroupAsk[];
  readonly values: readonly ValueAsk[];
  readonly breakdowns: readonly string[];
};

/** Measures the build, reads what was asked, then does both again with `changes`. Saves nothing. */
export type ExplainRequest<Change> = {
  readonly op: 'explain';
  readonly xml: string;
  /** Empty = there is no second end. */
  readonly changes: readonly Change[];
  readonly read: ReadAsk;
};

/** Where a modifier comes from: PoB's source text taken apart. No number of PoB that a reload changes is in it. */
export type ReadSource =
  | {
      readonly kind: 'item';
      readonly name: string;
      /** The slots that hold it, in PoB's order. Empty = it is in none of the active set. */
      readonly slots: readonly string[];
      /** The lines of it that can have made the modifier, as `ItemLine.text`. One = it did. */
      readonly lines: readonly string[];
    }
  | {
      readonly kind: 'passive';
      readonly id: number;
      readonly name: string;
      readonly allocated: boolean;
      /** The item that gives it. `anoint` = which anoint of it, from 1, null when another line does. */
      readonly givenBy: { readonly slot: string; readonly anoint: number | null } | null;
    }
  | {
      readonly kind: 'gem';
      /** PoB's id of the granted effect. */
      readonly effect: string;
      readonly name: string;
      /** The gem as a change names it, null when no gem of the build grants the effect. */
      readonly placed: {
        readonly group: number;
        readonly place: number;
        readonly gem: string;
      } | null;
    }
  /** `option` is PoB's variable name, null when PoB made the modifier outside of every option. */
  | { readonly kind: 'option'; readonly option: string | null }
  /** A block of modifiers typed into the config. */
  | { readonly kind: 'typed'; readonly title: string }
  | { readonly kind: 'quest'; readonly place: string }
  /** PoB's word: 'Base' or an attribute. */
  | { readonly kind: 'character'; readonly of: string }
  /** Every other text, without colour codes: a buff, an ailment. */
  | { readonly kind: 'effect'; readonly name: string }
  | { readonly kind: 'unnamed' };

/** One modifier that counts. */
export type ReadLine = {
  /** As PoB counts it now, its own multiples and limits in. True for a flag. */
  readonly value: number | boolean;
  /** PoB's name of it, one of the `names`. */
  readonly modifier: string;
  /** How many lists above the asked one it stands in, 0 = in it. PoB rounds the product of each list by itself. */
  readonly depth: number;
  /** The decimals of PoB's list of exceptions (`data.highPrecisionMods`) for this name and type, null when it has none. */
  readonly digits: number | null;
  readonly source: ReadSource;
  /** The condition it hangs on, in words, null when there is none. It is met, or the line would not count. */
  readonly condition: string | null;
  /** What its value is a multiple of, in words, for example 'per 10 Strength'. */
  readonly follows: readonly string[];
};

/** A modifier of the same names and type that gives nothing now. */
export type OffLine = {
  readonly modifier: string;
  readonly source: ReadSource;
  readonly reason:
    /** The first condition that is not met, in words. */
    | { readonly code: 'condition-off'; readonly condition: string }
    /** PoB's names of the skill types or hits it counts for. */
    | { readonly code: 'other-skills'; readonly types: readonly string[] };
};

/** The modifiers of a group, or PoB's error where it raised one. `total` is PoB's own, null = no `OVERRIDE` stands. */
export type ReadGroup = { readonly id: string; readonly type: ModifierType } & (
  | {
      readonly failed: null;
      readonly total: number | boolean | null;
      /** In the order PoB walks them, the asked list first. */
      readonly lines: readonly ReadLine[];
      readonly off: readonly OffLine[];
    }
  | { readonly failed: string }
);

/** What PoB's own window shows for one number. */
type ReadBreakdown = {
  readonly name: string;
  /** PoB's lines without colour codes, empty when it has none. */
  readonly text: readonly string[];
  /** The lists of modifiers under them, one group a list and type. `label` is PoB's heading, '' without one. */
  readonly groups: readonly (ReadGroup & { readonly label: string })[];
  /** The lines of a type that is none of `ModifierType`: they stand in no group. */
  readonly otherTypes: number;
};

/** A line of a thing in use that PoB did not understand whole. `rest` is the part it left out. */
export type LineReadInPart = TouchedLine & { readonly rest: string };

/** What was asked, in its order, read at one end. */
export type ReadValues = {
  readonly groups: readonly ReadGroup[];
  /** By the id of the ask. One PoB does not hold is absent. */
  readonly values: ReadonlyMap<string, number | boolean>;
  readonly breakdowns: readonly ReadBreakdown[];
  /** Of every worn item, allocated passive and gem in use, whatever was asked. */
  readonly notRead: readonly LineReadInPart[];
};

/** The answer of `explain`. */
export type Explained<Measurement> =
  | {
      readonly base: Measurement & { readonly read: ReadValues };
      readonly after: null;
    }
  | {
      readonly base: Measurement & { readonly read: ReadValues };
      readonly after: Measurement & { readonly read: ReadValues };
      readonly notes: TryNotes;
    }
  | { readonly refused: ChangeRefusal };
