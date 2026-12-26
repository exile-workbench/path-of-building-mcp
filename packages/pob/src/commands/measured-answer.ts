// What every answer about measured candidates has in common (S41 R13, R37, S40 R17): the argument that leaves the guide's item out, and a text that keeps what its numbers stand on however long its rows are.
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisRows } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import { cutRows, TEXT_LIMIT } from '../answers/cut.ts';
import { rowLines } from '../compare/row-text.ts';
import type { Row, UnmeasuredRow } from '../measure/row.ts';
import type { Answered } from './command.ts';

export const skipGuideArgument = (): z.ZodOptional<z.ZodString> =>
  z
    .string()
    .min(1)
    .max(300)
    .optional()
    .describe(
      "Leaves the guide's own item out, which is measured beside an item you give by text. Takes the reason in words, the answer prints it first",
    );

/** A row without numbers refuses the whole call (R7). */
export const rowRefusal = ({ name, status, reason }: UnmeasuredRow): Refusal => {
  const what = status === 'refused' ? 'is refused' : 'was not measured';
  const said = PobRunAnswerSchema.parse({
    ...reason,
    ok: false,
    message: `"${name}" ${what}, nothing was changed: ${reason.message}`,
  });
  if (said.ok) {
    throw new Error('a refusal was read as an answer');
  }
  const { code, message, hint } = said;
  return { code, message, ...(hint === undefined ? {} : { hint }) };
};

/** The guide's own items that were measured, under `title`. */
export const guideItemRows = (title: string, guide: readonly Row[]): readonly string[] => {
  const measured = guide.filter(({ reason }) => reason === null);
  return measured.length === 0 ? [] : [title, ...measured.flatMap((row) => rowLines(row)), ''];
};

type OnBasis = {
  readonly basis: Basis;
  /** Which argument shows what was cut. */
  readonly more: string;
  readonly data: unknown;
};

/** The rows, then what they stand on. A text over R17's size loses rows, never a line of the basis (T2.1). */
export const answerOnBasis = (
  rows: readonly string[],
  { basis, more, data }: OnBasis,
): { readonly ok: true; readonly value: Answered } => {
  const under = ['', ...basisRows(basis)].join('\n');
  const text = `${cutRows(rows, TEXT_LIMIT - under.length - 1, more)}\n${under}`;
  return { ok: true, value: { text, data } };
};
