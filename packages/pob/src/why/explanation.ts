// Why a number is what it is, as data (S44 "The answer as data"): plain JSON, every field there in every answer. What the engine reads for it is in engine/explain-request.ts.
import type { AnswerValue } from '../answers/value.ts';
import type { AskedChange } from '../changes/change.ts';
import type { LineReadInPart, ReadLine } from '../engine/explain-request.ts';
import type { Change } from '../engine/protocol.ts';
import type { Row, RowNumber, Zero } from '../measure/row.ts';

/** How a line or a term works on the number. 'fixed' sets it, whatever the others are. */
export type LineKind = 'flat' | 'increased' | 'more' | 'fixed';

/** How far the answer is proven. */
export type Proof =
  /** The formula makes PoB's number. `takenAsIs` names the terms whose own makings are not opened. */
  | { readonly kind: 'rebuilt'; readonly takenAsIs: readonly string[] }
  | {
      readonly kind: 'listed';
      readonly why: {
        readonly code: 'no-formula' | 'does-not-add-up' | 'lines-missing' | 'no-number';
        readonly text: string;
      };
      /** What the parts make, null with no formula or when a term of it is not there. */
      readonly made: RowNumber | null;
    }
  | { readonly kind: 'nothing'; readonly why: string };

export type ExplainedTerm = {
  /** What it is, without the word of its kind, for example 'maximum life'. */
  readonly label: string;
  readonly kind: LineKind | 'cap' | 'number';
  /** As it stands in the formula: a factor is 1.4, not 40. */
  readonly value: RowNumber;
  /** The id of its lines. */
  readonly group: string | null;
  /** The output to ask next. */
  readonly ask: string | null;
  /** 'divided' = PoB's number over ours, held against the figure in PoB's text (R9). */
  readonly from: 'lines' | 'pob' | 'divided';
};

/** One line of the formula. A term with the label of another step stands for that step. */
export type ExplainedStep = {
  /** PoB's output, null for a step between two outputs. */
  readonly output: string | null;
  readonly label: string;
  readonly value: RowNumber;
  /** Before PoB's rounding, the cap and the floor. */
  readonly before: RowNumber;
  /** How the terms that are no 'fixed' and no 'cap' go together. 'quotient' = the first over the rest. */
  readonly joined: 'sum' | 'product' | 'quotient' | 'lowest' | 'highest';
  readonly terms: readonly ExplainedTerm[];
};

/** What decides the number in place of its lines (R11). */
export type Settled =
  /** `by` is the id of the group whose lines fix it. */
  | { readonly kind: 'fixed'; readonly by: string; readonly value: RowNumber }
  | {
      readonly kind: 'cap';
      readonly before: RowNumber;
      readonly cap: RowNumber;
      readonly above: RowNumber;
    };

export type ExplainedGroup = {
  readonly id: string;
  readonly kind: LineKind;
  readonly label: string;
  /** PoB's own, null where it has none. */
  readonly total: RowNumber | boolean | null;
};

export type SourceLine = {
  readonly group: string;
  readonly kind: LineKind;
  readonly value: RowNumber | boolean;
  /** The line of the item or passive, null when not one line fits. */
  readonly text: string | null;
  /** PoB's name of it. */
  readonly modifier: string;
  readonly condition: string | null;
  readonly follows: readonly string[];
};

/** A source before the formula gave it a part: what `sourcesOf` answers. */
export type FoundSource = {
  readonly kind:
    | 'item'
    | 'passive'
    | 'gem'
    | 'option'
    | 'typed'
    | 'quest'
    /** The level, the class and the attributes. */
    | 'character'
    /** A buff or an ailment by its name. */
    | 'effect'
    | 'unnamed';
  readonly name: string;
  /** The slots, the tree, the group: what tells it from another of its name. */
  readonly where: string;
  readonly lines: readonly SourceLine[];
  /** The outputs it changes by another way, with the sum of its lines there, for example 4 of `GemLevel`. */
  readonly feeds: readonly { readonly output: string; readonly amount: number }[];
} &
  /** What takes it off: `change` as it is measured, `asked` the same as `change` and `try` take it. */
  (
    | {
        readonly change: readonly Change[];
        readonly asked: readonly AskedChange[];
        readonly noChange: null;
      }
    | { readonly change: null; readonly asked: null; readonly noChange: string }
  );

/** Calculated: how much the formula falls without all the lines of a source. */
export type SourcePart =
  | {
      readonly part: {
        readonly amount: RowNumber;
        /** Over the size of the shown number, null when that is 0. */
        readonly relative: RowNumber | null;
      };
      /** Why a part of 0 is 0, null else. */
      readonly noPart: string | null;
    }
  | { readonly part: null; readonly noPart: string };

/** One thing a person can take off. */
export type Source = FoundSource & SourcePart;

/** A source with the lines of the reading it was put together from, the same objects: the proof leaves them out by identity. */
export type SourceWithLines = {
  readonly source: FoundSource;
  readonly read: readonly ReadLine[];
};

/** Measured: the number when the thing is really off. `source` is the name, the row's `changes` tell it from a namesake. */
export type Worth = { readonly source: string; readonly row: Row };

/** A line that names a modifier of the formula and does not count now. */
export type LineOff = { readonly of: string; readonly line: string; readonly reason: string };

/** Why the asked number stands still (R20). */
export type Still = {
  readonly code:
    | Zero['code']
    | 'fixed'
    | 'rounded-away'
    | 'cancelled'
    | 'other-skills'
    | 'on-nothing'
    | 'not-in-formula';
  readonly text: string;
};

/** A line that came, went or changed. `before` is null for one that came, `after` for one that went. */
export type MovedLine = {
  readonly source: Pick<FoundSource, 'kind' | 'name' | 'where'>;
  readonly line: Omit<SourceLine, 'value'>;
  readonly before: SourceLine['value'] | null;
  readonly after: SourceLine['value'] | null;
};

export type MovedTerm = Pick<ExplainedTerm, 'label' | 'ask'> & {
  /** Null = the formula of that end has no such term. */
  readonly before: RowNumber | null;
  readonly after: RowNumber | null;
};

export type Moved = {
  /** Two labels mean two numbers that do not compare, for example of two main skills. */
  readonly labels: { readonly before: string; readonly after: string };
  readonly proofs: { readonly before: Proof; readonly after: Proof };
  readonly before: AnswerValue;
  readonly after: AnswerValue;
  readonly came: readonly MovedLine[];
  readonly gone: readonly MovedLine[];
  readonly changed: readonly MovedLine[];
  readonly terms: readonly MovedTerm[];
  /** Null when the number moved. */
  readonly still: Still | null;
  /** S41's row of the changes, null against another build. */
  readonly row: Row | null;
};

export type Explanation = {
  readonly output: string;
  readonly label: string;
  readonly unit: '' | '%';
  readonly value: AnswerValue;
  readonly proof: Proof;
  /** Null = the lines make the number, or there is no formula. */
  readonly settled: Settled | null;
  /** From the asked output down. */
  readonly steps: readonly ExplainedStep[];
  readonly groups: readonly ExplainedGroup[];
  readonly sources: readonly Source[];
  readonly worth: readonly Worth[];
  readonly off: readonly LineOff[];
  readonly notRead: readonly LineReadInPart[];
  /** PoB's own lines of the breakdown, for `listed`. */
  readonly pobText: readonly string[];
  /** Null without a second end. */
  readonly moved: Moved | null;
};
