// The words of `check-config` (S40 R20, S41 R24, AC57): the assumptions that are measured, what holds each of them up, and the names of those that are not measured, at any moment of its run.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { withAssumptions } from '../answers/basis.ts';
import type { UnsourcedAssumptions } from '../answers/basis.ts';
import { headlineRows } from '../answers/headline.ts';
import type { AssumptionState } from '../config/sources.ts';
import type { HeldRun } from '../runs/runs.ts';
import { assumptionRows, toldAs } from './assumption-rows.ts';
import type { CheckedAssumption } from './assumption-rows.ts';
import { answer } from './command.ts';
import type { Answered } from './command.ts';
import { fileNoteRows } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answeredOf, emptyAnswer, isOwn, progressText } from './held-run.ts';
import type { RunText } from './held-run.ts';

const NOT_YET = 'not measured yet';

/** What every answer of one check needs beside the rows that are done. */
export type CheckHead = {
  readonly buildId: string;
  readonly read: Pick<Read, 'basis' | 'headline' | 'file'>;
  readonly unsourced: UnsourcedAssumptions;
  /** 'all' = the caller named them, so none is summed up. */
  readonly show: 'all' | 'first';
  /** Every assumption that is asked for, as it reads while nothing is measured of it. The reason of a trial that only waits is null. */
  readonly asked: readonly Waiting[];
};

export type Waiting = Pick<CheckedAssumption, 'name' | 'assumption'> & {
  readonly attempts: readonly {
    readonly at: CheckedAssumption['trials'][number]['at'];
    readonly never: string | null;
  }[];
};

export type CheckEnd = Result<null, Refusal>;

const rowOf = (held: unknown): CheckedAssumption => z.custom<CheckedAssumption>(isOwn).parse(held);
/** For the log of the run: what a row measured. */
export const trialsIn = (held: unknown): unknown => {
  const { name, trials } = rowOf(held);
  const at = trials.flatMap((trial) => (trial.kind === 'measured' ? [trial.at] : []));
  return at.length === 0 ? null : [name, at];
};
const headOf = (held: unknown): CheckHead => z.custom<CheckHead>(isOwn).parse(held);
const endOf = (held: unknown): CheckEnd => z.custom<CheckEnd>(isOwn).parse(held);

const END_WORDS = {
  'out-of-time': 'out of time',
  cancelled: 'cancelled',
  off: 'the program is stopping',
} as const satisfies Readonly<Record<NonNullable<HeldRun['endedBy']>, string>>;

const waitingRow = ({ attempts, ...assumption }: Waiting, why: string): CheckedAssumption => ({
  ...assumption,
  trials: attempts.map(({ at, never }) => ({ at, kind: 'not measured', reason: never ?? why })),
});

const leftRows = (left: readonly string[]): readonly string[] =>
  left.length === 0
    ? []
    : [
        `WARNING: the run ended early, not measured: ${left.join(', ')}. \`check-config\` with these names in \`only\` measures them`,
      ];

const typedRows = (lines: readonly string[]): readonly string[] =>
  lines.length === 0
    ? []
    : [
        '',
        'Modifiers typed in by hand, not checked against the character and not measured, though they count in every number:',
        ...lines.map((line) => `- ${line}`),
      ];

const countText = (
  rows: readonly CheckedAssumption[],
  { show, asked }: Pick<CheckHead, 'show' | 'asked'>,
): string => {
  const measured = rows.filter(({ trials }) => trials.every(({ kind }) => kind === 'measured'));
  const whose = show === 'all' ? 'asked for' : 'of this build';
  const count = (state: AssumptionState): string =>
    String(asked.filter(({ assumption }) => toldAs(assumption) === state).length);
  return asked.length === 0
    ? 'The build has no config assumption, no flask and no charm: nothing holds the numbers up but the character'
    : `Measured ${String(measured.length)} of the ${String(asked.length)} assumptions ${whose}: ${count('no-source')} on with no source, ${count('switched-off')} on with a switched-off source, ${count('not-checked')} on and not checked, ${count('play')} for play to decide, ${count('source')} on with a source, ${count('under-credited')} off with a source`;
};

const checkedAnswer = (
  run: HeldRun,
  head: CheckHead,
): { readonly ok: true; readonly value: Answered } => {
  const { endedBy } = run;
  const { read, show, asked } = head;
  const done = new Map(run.rows.map(rowOf).map((row) => [row.name, row]));
  const waiting = asked.filter(({ name }) => !done.has(name));
  const left = waiting.map(({ name }) => name);
  const progress = progressText(run, 'assumptions');
  const why = endedBy === null ? NOT_YET : END_WORDS[endedBy];
  // One that can never be measured says so itself; one that only waits stands in the line of names.
  const rows = asked.flatMap(
    (each) => done.get(each.name) ?? (endedBy === null ? [] : [waitingRow(each, why)]),
  );
  const basis = withAssumptions(read.basis, head.unsourced);
  return answer(
    [
      countText(rows, head),
      ...(progress === null ? [] : [progress]),
      ...leftRows(endedBy === null ? [] : left),
      ...(progress !== null && endedBy === null && left.length > 0
        ? [`Not measured yet: ${left.join(', ')}`]
        : []),
      ...fileNoteRows(read.file),
      '',
      ...headlineRows({ basis, numbers: { ...read.headline, sections: [] } }),
      ...typedRows(basis.typedMods),
      ...assumptionRows(rows, show),
    ],
    '`only` with the names you want',
    {
      ...{ build_id: head.buildId, run_id: run.runId, state: run.state },
      ...{ file: read.file, basis, ...read.headline, not_measured: left },
      typed_by_hand: basis.typedMods,
      assumptions: rows.map(({ name, assumption, trials }) => ({ name, ...assumption, trials })),
    },
  );
};

/** A run of `check-config` at any moment of it. */
export const checkConfigText: RunText = (run) => {
  const end = answeredOf(run, endOf);
  if (end !== null && !end.ok) {
    return end;
  }
  return run.head === null ? emptyAnswer(run, 'assumptions') : checkedAnswer(run, headOf(run.head));
};
