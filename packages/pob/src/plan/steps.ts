// The greedy steps of a plan (S45 R1, R2, D-S45-2): each step is S41's list `passives` within the points left, measured by S41's `measure` on the build with the steps before it; the best score per point that breaks nothing is taken. Exports the states a plan stands on and the one measurement of a whole plan.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { AskedList } from '../changes/change.ts';
import { configOptions, measure } from '../commands/ask-engine.ts';
import { listCandidates } from '../commands/candidates.ts';
import type { Call } from '../commands/command.ts';
import { firstOf } from '../commands/words.ts';
import type { Change, Measured } from '../engine/protocol.ts';
import type { Candidate } from '../measure/measure.ts';
import { orderRows } from '../measure/order.ts';
import type { RankedRow } from '../measure/order.ts';
import type { MeasuredRow, Row, RowNumber } from '../measure/row.ts';
import type { By, RulerWords } from '../measure/score.ts';

/** S41's list `passives` reaches no farther. */
const MOST_WITHIN = 15;
const REASONS_SHOWN = 3;

/** A state a plan stands on: the held build, or that build after changes. */
export type State = { readonly build: PobBuild; readonly measured: Measured };

type Measuring = { readonly candidates: readonly Candidate[]; readonly by: By | undefined };
type MeasuredOn = Extract<Awaited<ReturnType<Call['measure']>>, { readonly ok: true }>['value'];

/** The plan, or a part of it, measured as one state against the build as it was (R2). */
export type Whole = {
  readonly row: Row;
  readonly ruler: RulerWords;
  /** What the record of the held build had to say, in words. */
  readonly notes: readonly string[];
};

export type Step = {
  /** As measured at its step, on the build with the steps before it: its score is its own, never part of a sum. */
  readonly row: MeasuredRow;
  readonly points: number;
  readonly perPoint: RowNumber;
  /** A row with a better score per point that breaks something: it stands under the one taken. */
  readonly broken: MeasuredRow | null;
  /** How many rows the step measured. */
  readonly measured: number;
};

export type StepsEnd =
  | { readonly kind: 'spent' }
  /** No passive within the points left raises the score. */
  | { readonly kind: 'no-gain'; readonly left: number }
  /** Every row of the step failed: the plan ends there. */
  | { readonly kind: 'rows-failed'; readonly left: number; readonly reasons: string }
  /** A later step could not be listed or measured. */
  | { readonly kind: 'refused'; readonly left: number; readonly refusal: Refusal };

export type Steps = { readonly steps: readonly Step[]; readonly end: StepsEnd };

/** The choices of the build for S41's list `passives` (R1). */
export type ListWords = Omit<Extract<AskedList, { readonly list: 'passives' }>, 'list' | 'within'>;

type Stepping = {
  readonly from: State;
  /** The points the steps may spend. */
  readonly budget: number;
  readonly words: ListWords;
  readonly by: By | undefined;
  /** Each step as it is taken, for the held run. */
  readonly told?: (step: Step, at: number) => void;
  /** Passives the respec gave back: no step takes them again (R8). */
  readonly kept?: readonly number[];
};

/** The held build as it stands. */
export const stateNow = async (build: PobBuild, call: Call): Promise<Result<State, Refusal>> => {
  const now = await measure(build, [], call);
  return now.ok ? { ok: true, value: { build, measured: now.value } } : now;
};

/**
 * The state after `changes`, as PoB saves it. Its id is `label`, which no store holds, so no record of a held build is
 * written for it (S41 R3); its own numbers are its record.
 */
export const stateAfter = async (
  from: State,
  { changes, label }: { readonly changes: readonly Change[]; readonly label: string },
  call: Call,
): Promise<Result<State, Refusal>> => {
  const after = await measure(from.build, changes, call);
  if (!after.ok) {
    return after;
  }
  const { xml, outputs } = after.value;
  const measured = { pin: call.versions[from.build.game].commit, outputs };
  return {
    ok: true,
    value: { build: { ...from.build, id: label, xml, measured }, measured: after.value },
  };
};

/** Candidates measured on one state by S41's `measure`: a control row, then one `try` each. */
export const rowsOn = async (
  state: State,
  { candidates, by }: Measuring,
  call: Call,
): Promise<Result<MeasuredOn, Refusal>> => {
  const options = await configOptions(state.build, call);
  if (!options.ok) {
    return options;
  }
  return call.measure({
    ...{ build: state.build, options: options.value, candidates, signal: call.signal },
    ...(call.runId === undefined ? {} : { runId: call.runId }),
    ...(by === undefined ? {} : { by }),
  });
};

/** `changes` measured as one state on `state`, under `name`. */
export const wholeOf = async (
  state: State,
  {
    name,
    changes,
    by,
  }: { readonly name: string; readonly changes: readonly Change[] } & Pick<Measuring, 'by'>,
  call: Call,
): Promise<Result<Whole, Refusal>> => {
  const done = await rowsOn(state, { candidates: [{ name, changes, marks: [] }], by }, call);
  if (!done.ok) {
    return done;
  }
  const [row] = done.value.rows;
  if (row === undefined) {
    throw new Error('the whole plan gave no row');
  }
  return { ok: true, value: { row, ruler: done.value.ruler, notes: done.value.recordNotes } };
};

/** A passive taken with its path. */
export type Added = Extract<Change, { readonly kind: 'passive'; readonly act: 'add' }>;

/** The first passive a list of changes takes, null when it takes none. */
export const addedOf = (changes: readonly Change[]): Added | null =>
  changes.find((change): change is Added => change.kind === 'passive' && change.act === 'add') ??
  null;

/** The passive a row takes: the last of its path. */
export const targetOf = ({ changes }: Pick<Row, 'changes'>): number =>
  addedOf(changes)?.path.at(-1)?.id ?? Infinity;

const sizeOf = (figure: RowNumber): number => {
  if (typeof figure === 'number') {
    return figure;
  }
  return figure === 'infinite' ? Infinity : -Infinity;
};

type Picked =
  | { readonly kind: 'taken'; readonly step: Step }
  | { readonly kind: 'end'; readonly end: StepsEnd };

const endOf = (rows: readonly Row[], left: number): StepsEnd => {
  const failed = rows.flatMap((row) => (row.reason === null ? [] : [row.reason.message]));
  return rows.length > 0 && failed.length === rows.length
    ? { kind: 'rows-failed', left, reasons: firstOf([...new Set(failed)], REASONS_SHOWN, '; ') }
    : { kind: 'no-gain', left };
};

/** The best score per point among the rows that break nothing and fit the points left, ties to the lower passive id. */
const picked = (rows: readonly Row[], left: number): Picked => {
  const fits = ({ row, figure }: RankedRow): boolean =>
    row.points !== null && row.points <= left && figure !== null && sizeOf(figure) > 0;
  const ranked = orderRows(rows, { per: 'point' }).filter(fits);
  const clean = ranked.filter(({ part }) => part === 'clean');
  const [top] = clean;
  if (top === undefined) {
    return { kind: 'end', end: endOf(rows, left) };
  }
  const [best = top] = clean
    .filter(({ figure }) => figure === top.figure)
    .toSorted((a, b) => targetOf(a.row) - targetOf(b.row));
  const { row, figure } = best;
  if (row.status !== 'measured' || row.points === null || figure === null) {
    throw new Error('a clean row of a step has no points or no score');
  }
  const broken = ranked.find(
    (each) =>
      each.part === 'breaks' && each.figure !== null && sizeOf(each.figure) > sizeOf(figure),
  )?.row;
  return {
    kind: 'taken',
    step: {
      ...{ row, points: row.points, perPoint: figure, measured: rows.length },
      broken: broken?.status === 'measured' ? broken : null,
    },
  };
};

const stepOn = async (
  state: State,
  {
    left,
    words,
    by,
    kept = [],
  }: { readonly left: number } & Pick<Stepping, 'words' | 'by' | 'kept'>,
  call: Call,
): Promise<Result<Picked, Refusal>> => {
  const within = Math.min(MOST_WITHIN, left);
  const listed = await listCandidates(state, { list: 'passives', within, ...words }, call);
  if (!listed.ok) {
    return listed;
  }
  const candidates = listed.value.candidates.filter(
    (row) =>
      !(
        'changes' in row &&
        (addedOf(row.changes)?.path.some(({ id }) => kept.includes(id)) ?? false)
      ),
  );
  const done = await rowsOn(state, { candidates, by }, call);
  return done.ok ? { ok: true, value: picked(done.value.rows, left) } : done;
};

/** Steps until the points are spent or nothing raises the score (R1). A refusal before the first step refuses all. */
export const stepsOf = async (
  { from, budget, words, by, told, kept }: Stepping,
  call: Call,
): Promise<Result<Steps, Refusal>> => {
  const steps: Step[] = [];
  let state = from;
  let left = budget;
  const ended = (refusal: Refusal): Result<Steps, Refusal> =>
    steps.length === 0
      ? { ok: false, error: refusal }
      : { ok: true, value: { steps, end: { kind: 'refused', left, refusal } } };
  while (left > 0) {
    const next = await stepOn(state, { left, words, by, kept: kept ?? [] }, call);
    if (!next.ok) {
      return ended(next.error);
    }
    if (next.value.kind === 'end') {
      return { ok: true, value: { steps, end: next.value.end } };
    }
    const { step } = next.value;
    steps.push(step);
    left -= step.points;
    told?.(step, steps.length);
    if (left > 0) {
      const label = `${from.build.id} after step ${String(steps.length)} of the plan`;
      const after = await stateAfter(state, { changes: step.row.changes, label }, call);
      if (!after.ok) {
        return ended(after.error);
      }
      state = after.value;
    }
  }
  return { ok: true, value: { steps, end: { kind: 'spent' } } };
};
