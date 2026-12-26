// The one way a candidate is measured: a control row, then one `try` a row, each held to the base of the control. It knows no pool and no command: both come in as functions.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal, RefusalCode } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import { listOf } from '../commands/words.ts';
import type { Tried as Compared } from '../compare/breaks.ts';
import type {
  BuildFacts,
  Change,
  ConfigOption,
  EngineAnswer,
  EngineRequest,
  EngineValues,
  ListRow,
  Measurement,
  Outputs,
  Tried,
} from '../engine/protocol.ts';
import type { ChangeRefusal } from '../engine/try-notes.ts';
import { RunEnd } from '../runs/runs.ts';
import type { MeasuredRow, PathParts, Row, RowParts, UnmeasuredRow } from './row.ts';
import { rulerOf, squireRulers } from './score.ts';
import type { By, Ruler, RulerWords } from './score.ts';

/** A row of `list`, or one that was refused before any engine saw it, so it has codes `list` does not. */
export type Candidate =
  | ListRow
  | {
      readonly name: string;
      readonly refused: Omit<ChangeRefusal, 'code'> & { readonly code: RefusalCode };
    };

type EngineValue = EngineValues[EngineRequest['op']];

/** Two engines in a row gave an answer `accept` did not take: 'not-accepted'. */
type Unanswered = {
  readonly ok: false;
  readonly code: 'engine-died' | 'engine-timeout' | 'off' | 'busy' | 'not-accepted';
  readonly message: string;
  readonly printed: readonly string[];
};

type AskOptions = {
  readonly signal: AbortSignal;
  /** The run the row belongs to. Absent = a single request. */
  readonly runId?: string;
  /** False = the engine is not to be trusted: it ends, and another one is asked once. */
  readonly accept: (value: EngineValue) => boolean;
};

type TriedState = Extract<Tried, { readonly after: unknown }>;

export type MeasureDeps = {
  /** The pool's. */
  readonly ask: (
    game: Game,
    request: Extract<EngineRequest, { readonly op: 'try' }>,
    options: AskOptions,
  ) => Promise<EngineAnswer | Unanswered>;
  /** The names of the outputs that differ beyond the margin. */
  readonly differing: (a: Outputs, b: Outputs) => readonly string[];
  /** What has to change with the candidate, and that it did, in words. */
  readonly prepare: (
    base: {
      readonly game: Game;
      readonly facts: BuildFacts;
      readonly options: readonly ConfigOption[];
    },
    changes: readonly Change[],
  ) => { readonly changes: readonly Change[]; readonly assumed: readonly string[] };
  readonly describe: (game: Game, tried: Compared) => RowParts;
};

export type MeasureAsk = {
  readonly build: Pick<PobBuild, 'id' | 'game' | 'xml' | 'pointsAtLeast'>;
  /** PoB's config options of the build's game. */
  readonly options: readonly ConfigOption[];
  readonly candidates: readonly Candidate[];
  /** The guide's, measured on the same base and told apart from the others. */
  readonly guide?: readonly Candidate[];
  /** A function chooses it on the base, undefined = the ruler of a call without one. */
  readonly by?: By | ((base: Measurement) => By | undefined);
  readonly signal: AbortSignal;
  readonly runId?: string;
  /** Once, before any row: what every row is told against, and the ruler that weighs them. */
  readonly onBase?: (base: Measurement, ruler: RulerWords) => void;
  /** As each row of `candidates` ends. One the signal cut off is not told: it is left, not done. */
  readonly onRow?: (row: Row) => void;
};

/** Plain data, so it can be the value of a held run. */
export type MeasuredList = {
  readonly base: Measurement;
  readonly control: MeasuredRow;
  /** One a candidate, in their order. */
  readonly rows: readonly Row[];
  readonly guide: readonly Row[];
  readonly ruler: RulerWords;
};

/** Rejects with the signal's reason when it falls before the control row ended: there is no base to show then. */
export type Measure = (ask: MeasureAsk) => Promise<Result<MeasuredList, Refusal>>;

const NAMES_SHOWN = 10;

const namesText = (names: readonly string[]): string => {
  const more = names.length - NAMES_SHOWN;
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  return more > 0 ? `${shown} and ${String(more)} more` : shown;
};

type Reason = UnmeasuredRow['reason'] & { readonly code: RefusalCode };

const refused = (error: Refusal): { readonly ok: false; readonly error: Refusal } => ({
  ok: false,
  error,
});

const lastLine = (printed: readonly string[]): string => {
  const line = printed.at(-1);
  return line === undefined
    ? 'PoB printed nothing before that'
    : `the last line it printed: ${line}`;
};

/** Why a request gave no numbers, in the words. `other` = the outputs of a base that read otherwise. */
const reasonOf = (
  { code, message, printed }: Extract<EngineAnswer | Unanswered, { readonly ok: false }>,
  other: readonly string[] = [],
): Reason => {
  switch (code) {
    case 'engine-timeout':
      return { code, message: 'over 60 s' };
    case 'engine-died':
      return { code, message: 'PoB died', hint: lastLine(printed) };
    case 'bug':
      return {
        code: 'engine-died',
        message: `this module failed on it, which says nothing about the candidate: ${message}`,
        hint: lastLine(printed),
      };
    case 'off':
    case 'busy':
      return { code, message };
    case 'not-accepted':
      return {
        code: 'base-differs',
        message: `two engines read the build itself otherwise than the control row, in ${namesText(other)}`,
      };
    case 'refused-by-pob':
      return { code: 'bad-arguments', message: `Path of Building did not take it: ${message}` };
  }
};

/** The members of a row that was not measured. */
export const NO_NUMBERS = {
  score: null,
  columns: [],
  losses: [],
  gains: [],
  moved: [],
  wearable: null,
  carried: [],
  leftBehind: [],
  notRead: [],
  zero: null,
  assumed: [],
  path: null,
  points: null,
  pointsSpare: null,
} as const;

/** A candidate that is whole. */
type Whole = Extract<ListRow, { readonly changes: unknown }>;

const without = (
  { name, changes = [], marks = [] }: Pick<Whole, 'name'> & Partial<Whole>,
  status: UnmeasuredRow['status'],
  reason: UnmeasuredRow['reason'],
): UnmeasuredRow => ({ ...NO_NUMBERS, name, changes, marks, status, reason });

// What failed beside the change: nothing was measured, and nothing was wrong with its words.
const NO_FAULT_OF_ITS_OWN: readonly RefusalCode[] = [
  'not-applied',
  'engine-died',
  'engine-timeout',
  'off',
  'file-unreadable',
] as const;

const refusedRow = (
  candidate: Pick<Whole, 'name'> & Partial<Whole>,
  { code, message, names = [] }: Extract<Candidate, { readonly refused: unknown }>['refused'],
): UnmeasuredRow =>
  without(candidate, NO_FAULT_OF_ITS_OWN.includes(code) ? 'not-measured' : 'refused', {
    ...{ code, message },
    ...(names.length === 0 ? {} : { hint: listOf(names) }),
  });

const pathParts = ({ notes: { path } }: TriedState): PathParts =>
  path === null
    ? { path: null, points: null, pointsSpare: null }
    : { path: path.passives, points: path.points, pointsSpare: path.pointsSpare };

// `describe` has sorted out the lines that look unread and leave no number wrong, so the raw notes are not asked.
const isNotModelled = ({ notRead, zero }: RowParts): boolean =>
  notRead.length > 0 || zero?.code === 'not-read' || zero?.code === 'no-model';

/** A row of a `try` that is there already: `parts` is what `describe` says of it. */
export const measuredRow = (
  candidate: Whole,
  tried: TriedState,
  { parts, ruler }: { readonly parts: RowParts; readonly ruler: Ruler },
): MeasuredRow => {
  const { columns, score } = ruler.weigh(tried.after);
  const { name, changes, marks } = candidate;
  const row = { ...{ name, changes, marks, columns }, ...parts, ...pathParts(tried), reason: null };
  return isNotModelled(parts)
    ? { ...row, status: 'not-modelled', score: null }
    : { ...row, status: 'measured', score };
};

const controlRow = (tried: TriedState, ruler: Ruler): MeasuredRow =>
  measuredRow({ name: 'control', changes: [], marks: [] }, tried, {
    ruler,
    parts: {
      ...{
        losses: [],
        moved: [],
        wearable: null,
        carried: [],
        leftBehind: [],
        gains: [],
        notRead: [],
      },
      zero: { code: 'same-as-now', text: 'the build as it is: nothing was changed' },
      assumed: [],
    },
  });

// The run's own signal says why it fell. Any other one is a caller that went.
const endOf = ({ reason }: AbortSignal): UnmeasuredRow['reason'] =>
  reason instanceof RunEnd
    ? { code: reason.code, message: reason.message }
    : { code: 'cancelled', message: 'cancelled' };

/** Whether `e` is what the signal fell with. A reason that is no Error comes wrapped, as its cause. */
export const isReasonOf = ({ reason }: AbortSignal, e: unknown): boolean =>
  e === reason || (e instanceof Error && e.cause === reason);

/** The answer to a `try`. */
const triedOf = (value: EngineValue): Tried => {
  if ('notes' in value || 'refused' in value) {
    return value;
  }
  throw new Error('the engine answered "try" with another shape');
};

/** What every row of one call is measured with. */
type Bench = {
  readonly deps: MeasureDeps;
  readonly ask: MeasureAsk;
  readonly base: Measurement;
  /** The ruler of a candidate, by its own changes. */
  readonly rulerFor: (changes: readonly Change[]) => Ruler;
};

const measureOne = async (
  candidate: Whole,
  { deps, ask: { build, options, signal, runId }, base, rulerFor }: Bench,
): Promise<Row> => {
  const { changes, assumed } = deps.prepare(
    { game: build.game, facts: base.facts, options },
    candidate.changes,
  );
  const whole = { ...candidate, changes };
  let other: readonly string[] = [];
  const { xml, pointsAtLeast } = build;
  const reply = await deps.ask(
    build.game,
    { op: 'try', xml, changes, ...(pointsAtLeast === undefined ? {} : { pointsAtLeast }) },
    {
      ...{ signal, ...(runId === undefined ? {} : { runId }) },
      accept: (value) => {
        const tried = triedOf(value);
        other = 'refused' in tried ? [] : deps.differing(base.outputs, tried.base.outputs);
        return other.length === 0;
      },
    },
  );
  if (!reply.ok) {
    const status = reply.code === 'refused-by-pob' ? 'refused' : 'not-measured';
    return without(whole, status, reasonOf(reply, other));
  }
  const tried = triedOf(reply.value);
  if ('refused' in tried) {
    return refusedRow(whole, tried.refused);
  }
  // Every row is told against the one base the answer prints.
  const told = { ...tried, base, changes };
  const parts = deps.describe(build.game, told);
  return measuredRow(whole, told, {
    ruler: rulerFor(candidate.changes),
    parts: { ...parts, assumed: [...assumed, ...parts.assumed] },
  });
};

const rowsOf = async (
  candidates: readonly Candidate[],
  bench: Bench,
  onRow: (row: Row) => void,
): Promise<readonly Row[]> =>
  Promise.all(
    candidates.map(async (candidate) => {
      if ('refused' in candidate) {
        const row = refusedRow({ name: candidate.name }, candidate.refused);
        onRow(row);
        return row;
      }
      let row: Row;
      try {
        row = await measureOne(candidate, bench);
      } catch (e) {
        const { signal } = bench.ask;
        // A bug that surfaces while the run ends is still a bug.
        if (!signal.aborted || !isReasonOf(signal, e)) {
          throw e;
        }
        return without(candidate, 'not-measured', endOf(signal));
      }
      onRow(row);
      return row;
    }),
  );

const measureControl = async (
  deps: MeasureDeps,
  { build, signal, runId }: MeasureAsk,
): Promise<Result<TriedState, Refusal>> => {
  const reply = await deps.ask(
    build.game,
    { op: 'try', xml: build.xml, changes: [] },
    { ...{ signal, ...(runId === undefined ? {} : { runId }) }, accept: () => true },
  );
  if (!reply.ok) {
    const { code, message, hint } = reasonOf(reply);
    return refused({
      code: reply.code === 'refused-by-pob' ? 'bad-build' : code,
      message: `Build ${build.id} itself was not measured, so nothing was: ${message}.`,
      ...(hint === undefined ? {} : { hint }),
    });
  }
  const tried = triedOf(reply.value);
  if ('refused' in tried) {
    const { code, message } = tried.refused;
    return refused({ code, message: `Build ${build.id} itself was not measured: ${message}.` });
  }
  const moved = deps.differing(tried.base.outputs, tried.after.outputs);
  if (moved.length > 0) {
    return refused({
      code: 'control-moved',
      message: `The control row changes nothing and still moved ${namesText(moved)}: no number of this call can be trusted, none is shown.`,
      hint: 'a defect of this module or of Path of Building on this build, never a property of the candidates',
    });
  }
  return { ok: true, value: tried };
};

const wordsOf = ({ stats, leftOut }: Ruler): RulerWords => ({ stats, leftOut });

/** What the head of the run says: one ruler where every candidate has the same, else that of the Squire's gear beside it. */
const runWords = (
  candidates: readonly Candidate[],
  own: Ruler,
  rulerFor: Bench['rulerFor'],
): RulerWords => {
  const rulers = new Set(
    candidates.flatMap((each) => ('changes' in each ? [rulerFor(each.changes)] : [])),
  );
  const his = [...rulers].find((ruler) => ruler !== own);
  if (his === undefined) {
    return wordsOf(own);
  }
  return rulers.size === 1 ? wordsOf(his) : { ...wordsOf(own), squire: wordsOf(his) };
};

/** All candidates are asked at once: the pool gives them their turns and starts engines by how many wait. */
export const createMeasure =
  (deps: MeasureDeps): Measure =>
  async (ask) => {
    ask.signal.throwIfAborted();
    const control = await measureControl(deps, ask);
    if (!control.ok) {
      return control;
    }
    const { base } = control.value;
    const by = typeof ask.by === 'function' ? ask.by(base) : ask.by;
    const ruler = rulerOf(ask.build.game, base, by);
    if (!ruler.ok) {
      return ruler;
    }
    const own = ruler.value;
    const squires = by === undefined ? squireRulers(ask.build.game, base) : () => null;
    const rulerFor = (changes: readonly Change[]): Ruler => squires(changes) ?? own;
    const words = runWords(ask.candidates, own, rulerFor);
    ask.onBase?.(base, words);
    const bench = { deps, ask, base, rulerFor };
    const [guide, rows] = await Promise.all([
      rowsOf(ask.guide ?? [], bench, () => undefined),
      rowsOf(ask.candidates, bench, ask.onRow ?? (() => undefined)),
    ]);
    return {
      ok: true,
      value: {
        ...{ base, rows, guide, ruler: words },
        control: controlRow(control.value, own),
      },
    };
  };
