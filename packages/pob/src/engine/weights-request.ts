// What the engine request `weights` takes and answers (S42 R6, R6a). For a trade query alone: no number of it is a row or is printed (D-S42-1).
import type { ChangeRefusal } from './try-notes.ts';

/** What the lines are put on: the worn base, or for an empty slot the best one of a type the character can wear. */
type WeighedOn =
  | { readonly base: string }
  | {
      /** PoB's base types, a subtype after a colon. A type alone stands for its subtypes too. */
      readonly types: readonly string[];
      /** The subtypes another row of the slot table searches for, or none does: a type alone does not stand for them. */
      readonly apart: readonly string[];
    };

/** Asks for the next 20 lines of a category on a blank item. */
export type WeightsRequest = {
  readonly op: 'weights';
  readonly xml: string;
  readonly slot: string;
  /** The category's key in PoB's `QueryMods.lua`. */
  readonly category: string;
  readonly on: WeighedOn;
  /** The stats of the score, a weight below 0 for one that is better when lower. A stat whose base is 0 is refused. */
  readonly by: readonly { readonly output: string; readonly weight: number }[];
  /** The `last` of the answer before. Absent = from the start. */
  readonly after?: string;
};

/** One line on the blank item, as the engine request `weights` answers it. Never printed as a gain (D-S42-1). */
export type LineGain = {
  /** The trade id. */
  readonly id: string;
  /** The line at the middle of its range. */
  readonly text: string;
  readonly value: number;
  /** The score with the line less the score of the blank item. */
  readonly gain: number;
  /** False = PoB does not read the line or a part of it: a gain of 0 then says nothing of its worth. */
  readonly understood: boolean;
};

export type Weighed =
  | {
      /** The base the lines were put on. */
      readonly base: string;
      /** In the order of their trade ids. A `gain` that is not a number = a stat of the score is none with this line. */
      readonly lines: readonly LineGain[];
      /** The trade ids of the lines that grant a skill: an item of the category can have them, and they are not weighed. */
      readonly skipped: readonly string[];
      /** Where to go on, null at the end. */
      readonly last: string | null;
    }
  | { readonly refused: ChangeRefusal };
