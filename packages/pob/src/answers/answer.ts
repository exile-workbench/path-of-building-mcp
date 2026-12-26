// What every command answers (S40 R22, R23): a text for a model with the same facts as data, or a refusal that names the right value.
import type { PobRefusalCode, PobRunAnswer } from '@exile-workbench/contracts/pob';

/** R22's whole list, as the wire holds it. */
export type RefusalCode = PobRefusalCode;

export type Refusal = {
  readonly code: RefusalCode;
  /** One sentence: what was refused and why. */
  readonly message: string;
  /** The right value, or the closest ones. Absent when there is none to name. */
  readonly hint?: string;
};

/** The run route's own answer. `data` is plain JSON: an infinite or missing value is a word of R14 there, never Infinity or null. */
export type CommandAnswer = PobRunAnswer;
