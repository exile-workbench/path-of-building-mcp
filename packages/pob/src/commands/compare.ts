// The command `compare` (S43 R33 to R40, R51, R52a): two held builds on one ground, and what each thing the other has is worth on the first. A held run: the two columns come first, then the pieces.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import { headlineOf } from '../answers/headline.ts';
import { valueOf } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import { problemsOf } from '../compare/answer.ts';
import type { Compared } from '../compare/answer.ts';
import { configDifferences, groundOf, rewardsApart } from '../compare/basis.ts';
import type { ConfigDifferences, FlaskSwitch } from '../compare/basis.ts';
import { treeCandidate } from '../compare/pieces.ts';
import type { Piece, Pieces } from '../compare/piece.ts';
import type { Change, ConfigOption, Measured, Measurement } from '../engine/protocol.ts';
import type { Candidate } from '../measure/measure.ts';
import type { Row } from '../measure/row.ts';
import { BySchema, rulerOf } from '../measure/score.ts';
import type { By } from '../measure/score.ts';
import type { Runs } from '../runs/runs.ts';
import { differencesOf } from '../same/same.ts';
import { configOptions, measure } from './ask-engine.ts';
import { basisChanges } from './basis-changes.ts';
import { itemIdsOf, resolveCandidates } from './candidates.ts';
import { askedPieces } from './asked-pieces.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { asSavedRows, compareText } from './compare-text.ts';
import type { CompareEnd, CompareHead } from './compare-text.ts';
import { heldBuild, readNow } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answerOfRun, waitArgument } from './held-run.ts';
import { rowRefusal } from './measured-answer.ts';
import { headlineFigures, movedFigures } from './moved.ts';
import { changesOf } from './rank-text.ts';
import { resolveStage } from './stages.ts';

const LIMIT_MS = 900_000; // S43, Timers

type Asked = {
  readonly first: PobBuild;
  readonly other: PobBuild;
  readonly stage: string | undefined;
  readonly ground: 'mine' | 'theirs';
  readonly by: By | undefined;
  readonly withPieces: 'yes' | 'no';
};

type Context = Parameters<Parameters<Runs['start']>[0]['work']>[0];
type Options = readonly ConfigOption[];

/** One column: a state of a build, and what the record of the build had to say. */
type Side = { readonly state: Measured; readonly notes: readonly string[] };

type Ready = {
  /** What the pieces are put on: the first build, on the ground of both. */
  readonly base: PobBuild;
  readonly mine: Measured;
  readonly theirs: Measured;
  readonly options: Options;
  readonly head: CompareHead;
};

/** The state of a build after whole changes, measured as every row is: beside a control row, on a base held to the record. */
const sideOf = async (
  build: PobBuild,
  { changes, options }: { readonly changes: readonly Change[]; readonly options: Options },
  call: Call,
): Promise<Result<Side, Refusal>> => {
  const candidate = { name: `the column of ${build.id}`, changes, marks: [] };
  const done = await call.measure({
    ...{ build, options, candidates: [candidate], signal: call.signal },
    ...(call.runId === undefined ? {} : { runId: call.runId }),
  });
  if (!done.ok) {
    return done;
  }
  call.signal.throwIfAborted();
  const [row] = done.value.rows;
  if (row === undefined) {
    throw new Error('a column of the comparison gave no row');
  }
  if (row.reason !== null) {
    return { ok: false, error: rowRefusal(row) };
  }
  // A row holds what moved. The column needs the whole state, and the text as PoB saves it (R38).
  const state = await measure(build, row.changes, call);
  return state.ok
    ? { ok: true, value: { state: state.value, notes: done.value.recordNotes } }
    : state;
};

type Staged = { readonly state: Measurement; readonly changes: readonly Change[] };

/** The other build at the stage that was asked, on its own config. */
const stagedOf = async (
  { build, measured }: Read,
  stage: string | undefined,
  call: Call,
): Promise<Result<Staged, Refusal>> => {
  if (stage === undefined) {
    return { ok: true, value: { state: measured, changes: [] } };
  }
  const found = resolveStage(measured.facts.sets, stage);
  if (!found.ok) {
    return found;
  }
  const changes = [{ kind: 'stage', ...found.value.ids }] as const;
  const state = await measure(build, changes, call);
  return state.ok ? { ok: true, value: { state: state.value, changes } } : state;
};

type Measurements = {
  readonly reads: { readonly mine: Read; readonly theirs: Read };
  readonly staged: Measurement;
  readonly mine: Side;
  readonly theirs: Side;
  readonly switched: readonly FlaskSwitch[];
  readonly options: Options;
  readonly config: ConfigDifferences;
  readonly pieces: Pieces | null;
};

const squiresSet = ({ measured }: Read): number | null => measured.facts.squire?.itemSetId ?? null;

const comparedOf = (
  { stage, ground, first, other }: Asked,
  { staged, switched, config, pieces, reads, ...sides }: Measurements,
): Omit<Compared, 'standsOn' | 'typedMods'> => {
  const { game } = first;
  const [mine, theirs] = [sides.mine.state, sides.theirs.state];
  const sideIn = ({ outputs, facts }: Measurement): Parameters<typeof headlineFigures>[0] => ({
    ...{ headline: headlineOf(game, outputs, facts), outputs },
    skill: facts.mainSkill?.name ?? 'No main skill',
  });
  const figures = headlineFigures(sideIn(mine), sideIn(theirs), (outputs, name) =>
    valueOf(outputs.get(name)),
  );
  const titleOf = ({ id, label }: PobBuild): string => `${id} "${label}"`;
  const atStage = stage === undefined ? '' : ` at stage "${stage}"`;
  return {
    mine: { title: titleOf(first), problems: problemsOf(game, mine) },
    theirs: { title: `${titleOf(other)}${atStage}`, problems: problemsOf(game, theirs) },
    ...{ ground, switched, config, figures, moved: movedFigures(figures) },
    questRewards: rewardsApart(reads.mine.measured.facts, staged.facts),
    weaponSets: {
      mine: mine.facts.mainSkill?.weaponSet ?? null,
      theirs: theirs.facts.mainSkill?.weaponSet ?? null,
    },
    asSaved: asSavedRows(other, staged),
    differences: differencesOf(first.xml, other.xml, {
      mine: squiresSet(reads.mine),
      theirs: squiresSet(reads.theirs),
    }),
    pieces,
    estimatedLevel: stage === undefined ? null : staged.facts.identity.level,
  };
};

const headOf = (asked: Asked, measured: Measurements, { versions }: Call): CompareHead => {
  const { first, other } = asked;
  const { reads, mine, theirs, options } = measured;
  const basis = basisOf(first, mine.state.facts, versions[first.game]);
  const theirBasis = basisOf(other, theirs.state.facts, versions[other.game]);
  return {
    compared: {
      ...comparedOf(asked, measured),
      // The config is one ground now, whichever build holds a value in its text: no option is told again.
      standsOn: basisChanges(
        { basis, config: mine.state.facts.config },
        { basis: theirBasis, config: theirs.state.facts.config },
        new Set(options.map(({ name }) => name)),
      ),
      typedMods: { mine: basis.typedMods, theirs: theirBasis.typedMods },
    },
    ...{ basis, theirBasis, files: [reads.mine.file, reads.theirs.file] },
    notes: [...mine.notes, ...theirs.notes],
  };
};

/** The first build on the ground of the comparison. */
const baseOf = (
  { ground, first, other }: Asked,
  { xml, outputs }: Measured,
  { versions }: Call,
): PobBuild =>
  // On the ground of the other one it is no held build: under its own id it would be held to a record of other numbers.
  ground === 'mine'
    ? first
    : {
        ...{ ...first, id: `${first.id} on the ground of ${other.id}`, xml },
        measured: { pin: versions[first.game].commit, outputs },
      };

/** Both columns on one ground, and what differs. */
const prepared = async (asked: Asked, call: Call): Promise<Result<Ready, Refusal>> => {
  const { first, other, by, stage } = asked;
  const own = await readNow(first, call);
  if (!own.ok) {
    return own;
  }
  const its = await readNow(other, call);
  if (!its.ok) {
    return its;
  }
  const held = await configOptions(first, call);
  if (!held.ok) {
    return held;
  }
  const options = held.value;
  const ruler = rulerOf(first.game, own.value.measured, by);
  if (!ruler.ok) {
    return ruler;
  }
  const staged = await stagedOf(its.value, stage, call);
  if (!staged.ok) {
    return staged;
  }
  const [myFacts, theirFacts] = [own.value.measured.facts, staged.value.state.facts];
  const basis = asked.ground === 'mine' ? myFacts : theirFacts;
  // The build that gives the ground gets its own enemy level as a number, and nothing else of it moves.
  const myGround = groundOf(myFacts, basis, options);
  const theirGround = groundOf(theirFacts, basis, options);
  const mine = await sideOf(first, { changes: myGround.changes, options }, call);
  if (!mine.ok) {
    return mine;
  }
  const changes = [...staged.value.changes, ...theirGround.changes];
  const theirs = await sideOf(other, { changes, options }, call);
  if (!theirs.ok) {
    return theirs;
  }
  const { state } = mine.value;
  const base = baseOf(asked, state, call);
  const config = configDifferences(myFacts, theirFacts, options);
  const pieces = await askedPieces(
    { ...asked, read: { build: base, measured: state }, myFacts, theirFacts, config },
    call,
  );
  if (!pieces.ok) {
    return pieces;
  }
  const measured = {
    ...{ config, pieces: pieces.value },
    reads: { mine: own.value, theirs: its.value },
    ...{ staged: staged.value.state, mine: mine.value, theirs: theirs.value, options },
    switched: [...myGround.switched, ...theirGround.switched],
  };
  return {
    ok: true,
    value: {
      ...{ base, options, mine: state, theirs: theirs.value.state },
      head: headOf(asked, measured, call),
    },
  };
};

/** The tree is put on once more for its text: what is not there after it is no row (R38). */
const checkedTree = async (
  candidate: Candidate,
  { base, mine, theirs }: Ready,
  call: Call,
): Promise<Candidate> => {
  if ('refused' in candidate) {
    return candidate;
  }
  const after = await measure(base, candidate.changes, call);
  // A refusal is met again by its own row, which says why.
  return after.ok
    ? treeCandidate(candidate, {
        ...{ asked: theirs.xml, after: after.value },
        ...{ level: mine.facts.identity.level, game: base.game },
      })
    : candidate;
};

const candidatesOf = async (
  pieces: readonly Piece[],
  ready: Ready,
  call: Call,
): Promise<Result<readonly Candidate[], Refusal>> => {
  const asked = pieces.flatMap((piece) =>
    'changes' in piece ? [{ name: piece.name, changes: piece.changes }] : [],
  );
  const made = await resolveCandidates({ build: ready.base, measured: ready.mine }, asked, call);
  if (!made.ok) {
    return made;
  }
  const whole = made.value[Symbol.iterator]();
  const candidates: Candidate[] = [];
  for (const piece of pieces) {
    if ('refused' in piece) {
      candidates.push({ name: piece.name, refused: piece.refused });
      continue;
    }
    const { value } = whole.next();
    if (value === undefined) {
      throw new Error('fewer candidates than pieces');
    }
    const isTree = piece.changes.some(({ kind }) => kind === 'tree');
    candidates.push(isTree ? await checkedTree(value, ready, call) : value);
  }
  return { ok: true, value: candidates };
};

const measuredPieces = async (
  ready: Ready,
  { by }: Asked,
  { call, report }: { readonly call: Call } & Pick<Context, 'report'>,
): Promise<Result<CompareEnd, Refusal>> => {
  const pieces = ready.head.compared.pieces?.pieces ?? [];
  if (pieces.length === 0) {
    return { ok: true, value: { rest: [], notes: [] } };
  }
  const changes = pieces.flatMap((piece) => ('changes' in piece ? piece.changes : []));
  const release = call.items.pin(itemIdsOf(changes, call.items));
  try {
    const candidates = await candidatesOf(pieces, ready, call);
    if (!candidates.ok) {
      return candidates;
    }
    const told = new Set<Row>();
    const done = await call.measure({
      ...{ build: ready.base, options: ready.options, candidates: candidates.value },
      ...(call.runId === undefined ? {} : { runId: call.runId }),
      ...(by === undefined ? {} : { by }),
      signal: call.signal,
      onRow: (row) => {
        told.add(row);
        report(row);
      },
    });
    if (!done.ok) {
      return done;
    }
    const { rows, recordNotes: notes } = done.value;
    return { ok: true, value: { rest: rows.filter((row) => !told.has(row)), notes } };
  } finally {
    release();
  }
};

const compared = async (
  asked: Asked,
  call: Call,
  { report, open, step, expectRows }: Context,
): Promise<Result<CompareEnd, Refusal>> => {
  const ready = await prepared(asked, call);
  if (!ready.ok) {
    return ready;
  }
  const { head } = ready.value;
  open(head);
  step('the two columns');
  expectRows(head.compared.pieces?.pieces.length ?? 0);
  return measuredPieces(ready.value, asked, { call, report });
};

const sameAnswer = ({ id, label }: PobBuild): Result<Answered, Refusal> =>
  answer(
    [`The same build: both ids are ${id} "${label}". Nothing was measured`],
    '`stats` with that id gives its numbers',
    { same: true, build_id: id },
  );

const GAMES = { poe1: 'Path of Exile 1', poe2: 'Path of Exile 2' } as const;

export const twoGames = (a: PobBuild, b: PobBuild): ReturnType<typeof refuse> =>
  refuse(
    'bad-arguments',
    `The two builds are of two games, nothing was measured: ${a.id} "${a.label}" is of ${GAMES[a.game]}, ${b.id} "${b.label}" is of ${GAMES[b.game]}.`,
    '`builds` lists the held builds with their games',
  );

export const compareCommand: Command = command({
  name: 'compare',
  purpose:
    'Compares two held builds on one config, one enemy and the same flasks: use it to see where a build is behind a guide or another version of itself, and which single item, skill, tree or config value of the other is worth most on it. It returns both columns, what is worse first, then each piece measured alone on yours, the biggest first. The pieces do not add up. After `wait_s` it answers what is ready with a `run_id` for `run`. It does not say which build is good, nor for what content.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    other_build_id: buildIdArgument(),
    stage: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'The stage of the other build, by the title `show` prints. Without it: as it stands',
      ),
    basis: z
      .enum(['mine', 'theirs'])
      .default('mine')
      .describe('Whose config, enemy and flasks both are measured on: of `build_id`, or the other'),
    by: BySchema.optional(),
    pieces: z
      .enum(['yes', 'no'])
      .default('yes')
      .describe('no = only the two columns and what differs, for two saves of one build'),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, other_build_id: otherId, stage, basis: ground, by, pieces } = args;
    const first = await heldBuild(id, call);
    if (!first.ok) {
      return first;
    }
    const other = await heldBuild(otherId, call);
    if (!other.ok) {
      return other;
    }
    const [a, b] = [first.value, other.value];
    if (a.game !== b.game) {
      return twoGames(a, b);
    }
    // A stage of the build itself is another state of it.
    if (a.id === b.id && stage === undefined) {
      return sameAnswer(a);
    }
    const asked: Asked = { first: a, other: b, stage, ground, by, withPieces: pieces };
    return answerOfRun(
      {
        ...{ command: 'compare', args, limit: { ms: LIMIT_MS, from: 'start' } },
        work: async (context) =>
          compared(asked, { ...call, signal: context.signal, runId: context.runId }, context),
      },
      {
        ...{ waitS: args.wait_s, rows: Infinity, text: compareText },
        ...{ build: a, measuredOf: changesOf },
      },
      call,
    );
  },
});
