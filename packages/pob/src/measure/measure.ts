// The one way a candidate is measured: a control row, then one `try` a row, each held to the base of the control. It knows no pool and no command: both come in as functions.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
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
import { RunEnd } from '../runs/runs.ts';
import { namesText, reasonOf, refusedAs, stateRefusal, without } from './no-numbers.ts';
import type { RefusedChange, Unanswered, Unread, Whole } from './no-numbers.ts';
import { placedHere, placedIn } from './place.ts';
import type { AskedState, ChangesThere, StateMeasured } from './place.ts';
import type { MeasuredRow, PathParts, Row, RowParts, StateRow, UnmeasuredRow } from './row.ts';
import { rulerOf, squireRulers } from './score.ts';
import type { By, Ruler, RulerWords } from './score.ts';

/** The first `stateChanges` of its changes make a state of the build the others are made in. It is told against the build as it is given all the same. */
type OfState = Whole & { readonly stateChanges?: number };

/** A row of `list`, or one that was refused before any engine saw it, so it has codes `list` does not. */
export type Candidate =
  | OfState
  | ListRow
  | {
      readonly name: string;
      readonly refused: RefusedChange;
    };

type EngineValue = EngineValues[EngineRequest['op']];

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
  /** Other states of the build: every candidate, but none of the guide's, is measured in each of them too, against the build there. */
  readonly alsoIn?: readonly AskedState[];
  readonly signal: AbortSignal;
  readonly runId?: string;
  /** Once, before any row: what every row is told against, and the ruler that weighs them. */
  readonly onBase?: (
    base: Measurement,
    ruler: RulerWords,
    states: readonly StateMeasured[],
  ) => void;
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
  /** Those of `alsoIn`. */
  readonly states: readonly StateMeasured[];
};

/** Rejects with the signal's reason when it falls before the control row and the other states ended: there is no base to show then. */
export type Measure = (ask: MeasureAsk) => Promise<Result<MeasuredList, Refusal>>;

const refused = (error: Refusal): { readonly ok: false; readonly error: Refusal } => ({
  ok: false,
  error,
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

/** The build in one state: what makes it of the build as it is given, and what a row there is told against and weighed by. */
type Place = {
  readonly changes: readonly Change[];
  /** What the state itself is measured with: said of it once, and of no row. */
  readonly assumed: readonly string[];
  readonly base: Measurement;
  /** The ruler of a candidate, by its own changes. */
  readonly rulerFor: (changes: readonly Change[]) => Ruler;
  readonly placed: (candidate: OfState) => ChangesThere;
};

type StatePlace = Place & Pick<AskedState, 'name'>;

/** What every row of one call is measured with. */
type Bench = {
  readonly deps: MeasureDeps;
  readonly ask: MeasureAsk;
  /** The build as it is given. */
  readonly given: Place;
  readonly others: readonly StatePlace[];
};

/** The given build after `changes`, or why there are no numbers of it. The first `stateChanges` of them make the state the others are made in. */
const triedWith = async (
  changes: readonly Change[],
  { deps, ask: { build, signal, runId }, given: { base } }: Omit<Bench, 'others'>,
  stateChanges = 0,
): Promise<TriedState | Unread> => {
  let other: readonly string[] = [];
  const { xml, pointsAtLeast } = build;
  const reply = await deps.ask(
    build.game,
    {
      ...{ op: 'try', xml, changes },
      ...(stateChanges === 0 ? {} : { stateChanges }),
      ...(pointsAtLeast === undefined ? {} : { pointsAtLeast }),
    },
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
    return { status, reason: reasonOf(reply, other) };
  }
  const tried = triedOf(reply.value);
  return 'refused' in tried ? refusedAs(tried.refused) : tried;
};

const measureOne = async (candidate: OfState, bench: Bench, place: Place): Promise<Row> => {
  const { deps, ask } = bench;
  const { build, options } = ask;
  const { base } = place;
  const placed = place.placed(candidate);
  if ('why' in placed) {
    const reason = { code: 'does-not-fit', message: placed.why };
    return without(candidate, { status: 'refused', reason });
  }
  const { changes, assumed } = deps.prepare(
    { game: build.game, facts: base.facts, options },
    placed.changes,
  );
  const whole = { ...candidate, changes };
  const stateChanges = place.changes.length + (candidate.stateChanges ?? 0);
  const tried = await triedWith([...place.changes, ...changes], bench, stateChanges);
  if ('status' in tried) {
    return without(whole, tried);
  }
  // Every row is told against the one base the answer prints, in another state against the build there.
  const told = { ...tried, base, changes };
  const parts = deps.describe(build.game, told);
  return measuredRow(whole, told, {
    ruler: place.rulerFor(candidate.changes),
    parts: {
      ...parts,
      assumed: [...assumed, ...parts.assumed].filter((line) => !place.assumed.includes(line)),
    },
  });
};

/** Without the outputs that moved: a run of a thousand rows would hold their names once more for every state. */
const stateRow = (state: string, row: Row): StateRow => {
  const { status, reason, score, columns, losses, gains, wearable, notRead, zero, assumed } = row;
  return {
    ...{ state, status, reason, score, columns, losses, gains, wearable, notRead, zero, assumed },
  };
};

const measureInAll = async (candidate: Whole, bench: Bench): Promise<Row> => {
  const [row, inStates] = await Promise.all([
    measureOne(candidate, bench, bench.given),
    Promise.all(
      bench.others.map(async (place) =>
        stateRow(place.name, await measureOne(candidate, bench, place)),
      ),
    ),
  ]);
  return row.reason !== null ? row : { ...row, inStates };
};

const rowsOf = async (
  candidates: readonly Candidate[],
  bench: Bench,
  onRow: (row: Row) => void,
): Promise<readonly Row[]> =>
  Promise.all(
    candidates.map(async (candidate) => {
      if ('refused' in candidate) {
        const row = without({ name: candidate.name }, refusedAs(candidate.refused));
        onRow(row);
        return row;
      }
      let row: Row;
      try {
        row = await (bench.others.length === 0
          ? measureOne(candidate, bench, bench.given)
          : measureInAll(candidate, bench));
      } catch (e) {
        const { signal } = bench.ask;
        // A bug that surfaces while the run ends is still a bug.
        if (!signal.aborted || !isReasonOf(signal, e)) {
          throw e;
        }
        return without(candidate, { status: 'not-measured', reason: endOf(signal) });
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
  rulerFor: Place['rulerFor'],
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

type Rulers = { readonly own: Ruler; readonly rulerFor: Place['rulerFor'] };

const rulersOn = (game: Game, base: Measurement, by: By | undefined): Result<Rulers, Refusal> => {
  const ruler = rulerOf(game, base, by);
  if (!ruler.ok) {
    return ruler;
  }
  const own = ruler.value;
  const squires = by === undefined ? squireRulers(game, base) : () => null;
  return { ok: true, value: { own, rulerFor: (changes) => squires(changes) ?? own } };
};

const placeOf = async (
  { name, changes: asked, groups }: AskedState,
  bench: Omit<Bench, 'others'>,
  by: By | undefined,
): Promise<Result<StatePlace, Refusal>> => {
  const { build, options } = bench.ask;
  const { given, deps } = bench;
  const { facts } = given.base;
  const { changes, assumed } = deps.prepare({ game: build.game, facts, options }, asked);
  const tried = await triedWith(changes, bench);
  if ('status' in tried) {
    return refused(stateRefusal(name, tried.reason.message));
  }
  const { after: base } = tried;
  const own = deps.describe(build.game, { ...tried, base: given.base, changes });
  const rulers = rulersOn(build.game, base, by);
  return rulers.ok
    ? {
        ok: true,
        value: {
          ...{ name, changes, base, rulerFor: rulers.value.rulerFor },
          assumed: [...assumed, ...own.assumed],
          placed: placedIn(
            { given: facts, there: base.facts },
            { changes, ...(groups === undefined ? {} : { groups }) },
          ),
        },
      }
    : refused(stateRefusal(name, rulers.error.message));
};

/** The build in each of the asked states. One without numbers refuses the call: no row could be told against it. */
const placesOf = async (
  states: readonly AskedState[],
  bench: Omit<Bench, 'others'>,
  by: By | undefined,
): Promise<Result<readonly StatePlace[], Refusal>> => {
  const made = await Promise.all(states.map(async (state) => placeOf(state, bench, by)));
  const places: StatePlace[] = [];
  for (const place of made) {
    if (!place.ok) {
      return place;
    }
    places.push(place.value);
  }
  return { ok: true, value: places };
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
    const rulers = rulersOn(ask.build.game, base, by);
    if (!rulers.ok) {
      return rulers;
    }
    const { own, rulerFor } = rulers.value;
    const given = {
      changes: [],
      assumed: [],
      base,
      rulerFor,
      placed: placedHere,
    };
    const { alsoIn = [] } = ask;
    const others: Awaited<ReturnType<typeof placesOf>> =
      alsoIn.length === 0
        ? { ok: true, value: [] }
        : await placesOf(alsoIn, { deps, ask, given }, by);
    if (!others.ok) {
      return others;
    }
    const states = others.value.map(({ name, assumed }) => ({ state: name, assumed }));
    const words = runWords(ask.candidates, own, rulerFor);
    ask.onBase?.(base, words, states);
    const bench = { deps, ask, given, others: others.value };
    const [guide, rows] = await Promise.all([
      rowsOf(ask.guide ?? [], { ...bench, others: [] }, () => undefined),
      rowsOf(ask.candidates, bench, ask.onRow ?? (() => undefined)),
    ]);
    return {
      ok: true,
      value: {
        ...{ base, rows, guide, states, ruler: words },
        control: controlRow(control.value, own),
      },
    };
  };
