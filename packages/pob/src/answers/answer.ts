// What every command answers: a text for a model with the same facts as data, or a refusal that names the right value.
import type { PobRefusalCode, PobRunAnswer } from '@exile-workbench/contracts/pob';

/** The whole list, as the wire holds it. */
export type RefusalCode = PobRefusalCode;

export type Refusal = {
  readonly code: RefusalCode;
  /** One sentence: what was refused and why. */
  readonly message: string;
  /** The right value, or the closest ones. Absent when there is none to name. */
  readonly hint?: string;
};

/** The run route's own answer. `data` is plain JSON: an infinite or missing value stands there as a word, never Infinity or null. */
export type CommandAnswer = PobRunAnswer;
