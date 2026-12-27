// The words of `why` at any moment of it: the explanation is there from the start, what was measured comes under it as the run goes on.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { WithBasis } from '../answers/basis.ts';
import type { FileNote } from '../builds/build.ts';
import type { Row } from '../measure/row.ts';
import type { HeldRun } from '../runs/runs.ts';
import type { Explanation, Worth } from '../why/explanation.ts';
import { whyLines } from '../why/text.ts';
import { worthOrder } from '../why/worth.ts';
import type { Answered } from './command.ts';
import { fileNoteRows } from './held-build.ts';
import { emptyAnswer, isOwn, progressText, throwDefect } from './held-run.ts';
import type { RunText } from './held-run.ts';
import { pageOf } from './pages.ts';

const NOUN = 'measurements';

/** What every answer of one `why` needs beside what was measured. */
export type WhyHead = {
  readonly buildId: string;
  /** Its `worth` is empty. */
  readonly answer: WithBasis<Explanation>;
  readonly file: FileNote;
  /** What has to be known of what is measured. */
  readonly notes: readonly string[];
};

/** What only the end of the work knows. A refusal is about the measuring alone. */
export type WorthEnd = Result<
  { readonly worth: readonly Worth[]; readonly recordNotes: readonly string[] },
  Refusal
>;

type Told = {
  readonly page: number | undefined;
  readonly run?: HeldRun;
  readonly worth?: readonly Worth[];
  /** Why worths are missing. */
  readonly notes?: readonly string[];
};

const runData = (run: HeldRun | undefined): object =>
  run === undefined
    ? { run_id: null, state: null, done: 0, left: 0 }
    : { run_id: run.runId, state: run.state, done: run.rows.length, left: run.left };

export const whyAnswer = (
  { buildId, answer, file, notes: known }: WhyHead,
  { page, run, worth = [], notes: more = [] }: Told,
): Result<Answered, Refusal> => {
  const { basis } = answer;
  const numbers = { ...answer.numbers, worth };
  const notes = [...known, ...more];
  const { head, rows, rest, foot } = whyLines({ basis, numbers }, { notes });
  const shown = pageOf(rows, page, {
    ...{ name: 'why', head: [...head, ...fileNoteRows(file)] },
    ...{ rest, foot },
  });
  return shown.ok
    ? {
        ok: true,
        value: {
          text: shown.value.join('\n'),
          data: { build_id: buildId, ...runData(run), ...numbers, notes, file, basis },
        },
      }
    : shown;
};

export const notMeasured = ({ message, hint }: Refusal): string =>
  ['Not measured:', message, ...(hint === undefined ? [] : [`(${hint})`])].join(' ');

const headOf = (held: unknown): WhyHead => z.custom<WhyHead>(isOwn).parse(held);
const endOf = (held: unknown): WorthEnd => z.custom<WorthEnd>(isOwn).parse(held);
const rowOf = (held: unknown): Row => z.custom<Row>(isOwn).parse(held);

const endNotes = (end: WorthEnd | null): readonly string[] => {
  if (end === null) {
    return [];
  }
  return end.ok ? end.value.recordNotes : [notMeasured(end.error)];
};

/** A run of `why`, also for `run`, which names the page as it reads. */
export const whyRunText =
  (own?: number): RunText =>
  (run, { page = own }) => {
    throwDefect(run);
    if (run.head === null) {
      return emptyAnswer(run, NOUN);
    }
    const end = run.result?.ok === true ? endOf(run.result.value) : null;
    const progress = progressText(run, NOUN);
    return whyAnswer(headOf(run.head), {
      ...{ page, run },
      worth: end?.ok === true ? end.value.worth : worthOrder(run.rows.map(rowOf)),
      notes: [...(progress === null ? [] : [progress]), ...endNotes(end)],
    });
  };
