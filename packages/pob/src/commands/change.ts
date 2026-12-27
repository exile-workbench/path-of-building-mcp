// The command `change`: a list of changes on a held build, all or none, as a new build beside the old one, with what moved.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import { figureValue } from '../answers/value.ts';
import { readBuild } from '../builds/read-build.ts';
import { AnyChangesSchema } from '../changes/change.ts';
import type { AskedChange } from '../changes/change.ts';
import type { BuildFacts, Change } from '../engine/protocol.ts';
import { configOptions, measure } from './ask-engine.ts';
import { namedTwice, ownOf, resolveChange, switchesSets } from './change-kinds.ts';
import type { ResolvedChange } from './change-kinds.ts';
import { itemIdsOf, resolveCandidates } from './candidates.ts';
import { candidateName, changeText as wordsOf } from './change-words.ts';
import { basisChanges } from './basis-changes.ts';
import type { BasisChange } from './basis-changes.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { rowRefusal } from './measured-answer.ts';
import { characterLabel, fileNoteRows, heldSaved, readHeld, readOf } from './held-build.ts';
import type { Read } from './held-build.ts';
import type { MakeChange } from '../lines/proposal.ts';
import { lostAfter } from './lost-since.ts';
import { unreadOptionsText } from '../config/minion-twins.ts';
import { headlineFigures, movedFigures, movedText, otherMoved } from './moved.ts';
import { firstOf } from './words.ts';

/** One change of the list. The engine's own ones are made whole together, so theirs stand in the plan alone. */
type Step = {
  readonly asked: AskedChange;
  readonly to: Pick<ResolvedChange, 'label' | 'was' | 'missing'>;
  readonly change: Change | 'the engine makes it' | null;
};

type Plan = {
  /** In the order of the list. */
  readonly steps: readonly Step[];
  /** What the engine is asked, none = the build stands so already. */
  readonly changes: readonly Change[];
  /** What the engine chose or saw while it made them. */
  readonly told: readonly string[];
};

const ownChanges = (steps: readonly Step[]): readonly Change[] =>
  steps.flatMap(({ change }) =>
    change === null || change === 'the engine makes it' ? [] : [change],
  );

// After a switch of sets the next change is about another tree, other items and another config: PoB reads them first.
const factsAfter = async (
  { build, measured }: Read,
  steps: readonly Step[],
  call: Call,
): Promise<Result<BuildFacts, Refusal>> => {
  const changes = ownChanges(steps);
  const switched = steps.some(({ asked, change }) => switchesSets(asked) && change !== null);
  if (!switched) {
    return { ok: true, value: measured.facts };
  }
  const next = await measure(build, changes, call);
  return next.ok ? { ok: true, value: next.value.facts } : next;
};

const stepsOf = async (
  read: Read,
  changes: readonly AskedChange[],
  call: Call,
): Promise<Result<readonly Step[], Refusal>> => {
  const options = await configOptions(read.build, call);
  if (!options.ok) {
    return options;
  }
  let facts = read.measured.facts;
  const steps: Step[] = [];
  for (const asked of changes) {
    const before = steps.at(-1);
    if (before !== undefined && switchesSets(before.asked)) {
      const after = await factsAfter(read, steps, call);
      if (!after.ok) {
        return after;
      }
      facts = after.value;
    }
    const own = ownOf(asked);
    if (own === null) {
      const to = { label: wordsOf(asked, facts), was: null, missing: () => null };
      steps.push({ asked, to, change: 'the engine makes it' });
      continue;
    }
    const idsMoved = steps.some((each) => switchesSets(each.asked) && each.change !== null);
    const to = resolveChange(own, { facts, options: options.value, idsMoved });
    if (!to.ok) {
      return to;
    }
    steps.push({ asked, to: to.value, change: to.value.change });
  }
  return { ok: true, value: steps };
};

/** The whole list made whole by the engine and tried once: it refuses in PoB's words what PoB does not take or does not hold. */
const madeWhole = async (
  read: Read,
  asked: readonly AskedChange[],
  call: Call,
): Promise<Result<Pick<Plan, 'changes' | 'told'>, Refusal>> => {
  const { build, measured } = read;
  const name = candidateName({ changes: asked }, measured.facts);
  const candidates = await resolveCandidates(read, [{ name, changes: asked }], call);
  if (!candidates.ok) {
    return candidates;
  }
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const tried = await call.measure({
    ...{ build, options: options.value, candidates: candidates.value, signal: call.signal },
  });
  if (!tried.ok) {
    return tried;
  }
  call.signal.throwIfAborted();
  const [row] = tried.value.rows;
  if (row === undefined) {
    throw new Error('a change gave no row');
  }
  return row.reason === null
    ? { ok: true, value: { changes: row.changes, told: row.assumed } }
    : { ok: false, error: rowRefusal(row) };
};

const planOf = async (
  read: Read,
  asked: readonly AskedChange[],
  call: Call,
): Promise<Result<Plan, Refusal>> => {
  const steps = await stepsOf(read, asked, call);
  if (!steps.ok) {
    return steps;
  }
  if (steps.value.every(({ change }) => change !== 'the engine makes it')) {
    return { ok: true, value: { steps: steps.value, changes: ownChanges(steps.value), told: [] } };
  }
  const whole = await madeWhole(read, asked, call);
  return whole.ok ? { ok: true, value: { steps: steps.value, ...whole.value } } : whole;
};

/** The first change the measured build does not hold. A switch of sets that a later one replaces is not asked. */
const notHeld = ({ steps }: Plan, facts: BuildFacts): string | null => {
  const lastSwitch = steps.findLastIndex(({ asked }) => switchesSets(asked));
  for (const [at, { asked, to }] of steps.entries()) {
    const missing = switchesSets(asked) && at < lastSwitch ? null : to.missing(facts);
    if (missing !== null) {
      return `${to.label}: ${missing}`;
    }
  }
  return null;
};

const LABEL_LENGTH = 200;

/**
 * What was done, then the old label, which loses its end where the whole is too long. The character stands before both,
 * made anew: its facts may not hold any more.
 */
const labelOf = ({ build, measured }: Read, { steps }: Plan, facts: BuildFacts): string => {
  const own = characterLabel(measured.facts);
  const isOwn = build.label.startsWith(own);
  const before = isOwn ? build.label.slice(own.length).replace(/^, /u, '') : build.label;
  const whole = [
    ...(isOwn ? [characterLabel(facts)] : []),
    ...steps.flatMap(({ to, change }) => (change === null ? [] : [to.label])),
    ...(before === '' ? [] : [before]),
  ].join(', ');
  return whole.length <= LABEL_LENGTH ? whole : `${whole.slice(0, LABEL_LENGTH - 4)} ...`;
};

/** The build after the plan, measured and read back, and held once it is wanted. */
const planned = async (before: Read, plan: Plan, call: Call): ReturnType<MakeChange> => {
  const { build } = before;
  const { changes } = plan;
  const measured = await measure(build, changes, call);
  if (!measured.ok) {
    return measured;
  }
  const missing = notHeld(plan, measured.value.facts);
  if (missing !== null) {
    return refuse(
      'bad-arguments',
      `Path of Building did not keep every change of the list, so none was made. ${missing}.`,
      'a switch of sets takes back what stands before it in the list: put `stage` and `sets` first',
    );
  }
  const read = readBuild({ kind: 'xml', text: measured.value.xml }, call.versions);
  if (!read.ok) {
    return read;
  }
  const source = { kind: 'change', parent: build.id, changes } as const;
  const label = labelOf(before, plan, measured.value.facts);
  const lost = lostAfter(build, measured.value.facts, changes);
  // A passive tried on a character takes none of the points it has.
  const { pointsAtLeast } = build;
  const kept = pointsAtLeast === undefined ? {} : { pointsAtLeast };
  const saved = { ...read.value, label, source, fileStamp: null, lost, ...kept };
  const hold = async (): Promise<Result<Read, Refusal>> => {
    const held = await heldSaved(saved, measured.value, call);
    return held.ok ? readOf(held.value, measured.value, call) : held;
  };
  return { ok: true, value: { facts: measured.value.facts, told: plan.told, hold } };
};

/** For `carry` and the proposal of an import: they join the line in their own way. */
export const makeChange: MakeChange = async (before, asked, call) => {
  const plan = await planOf(before, asked, call);
  return plan.ok ? planned(before, plan.value, call) : plan;
};

/** The build after the plan, held, in the line of the one it was made of. */
const changed = async (before: Read, plan: Plan, call: Call): Promise<Result<Read, Refusal>> => {
  const made = await planned(before, plan, call);
  if (!made.ok) {
    return made;
  }
  const after = await made.value.hold();
  if (after.ok) {
    const source = { kind: 'change', parent: before.build.id, changes: plan.changes } as const;
    await call.history.joined(after.value.build, source);
  }
  return after;
};

const changeText = ({ label, was }: Step['to']): string =>
  was === null ? label : `${label}, it was ${was}`;

const OTHERS_SHOWN = 12;

const otherRows = (others: readonly string[]): readonly string[] =>
  others.length === 0
    ? []
    : [
        `Outputs outside the main numbers that moved too, ${String(others.length)}: ${firstOf(others, OTHERS_SHOWN)}. \`stats\` with \`names\` reads them`,
      ];

type Moves = {
  readonly figures: ReturnType<typeof movedFigures>;
  readonly others: readonly string[];
};

const movesOf = (before: Read, after: Read): Moves => {
  const side = ({ headline, measured: { outputs, facts } }: Read) => ({
    ...{ headline, outputs, skill: facts.mainSkill?.name ?? 'No main skill' },
  });
  const [from, to] = [side(before), side(after)];
  const figures = headlineFigures(from, to, figureValue);
  return {
    figures: movedFigures(figures),
    others: otherMoved(from.outputs, to.outputs, figures),
  };
};

/** The options of the plan, when it changes nothing else. */
const onlyOptions = ({ steps }: Plan): readonly string[] => {
  const changes = steps.flatMap(({ asked, change }) => (change === null ? [] : [asked]));
  const options = changes.flatMap((each) => (each.kind === 'config' ? [each.option] : []));
  return options.length === changes.length ? options : [];
};

const movedRows = ({ figures, others }: Moves, unread: string | null): readonly string[] => {
  if (figures.length > 0) {
    return [
      'What moved, both measured by Path of Building, losses first:',
      ...figures.map((figure) => `- ${movedText(figure)}`),
      ...otherRows(others),
    ];
  }
  return others.length > 0
    ? ['None of the main numbers moved', ...otherRows(others)]
    : [
        unread === null
          ? 'No output of Path of Building moved at all. No reason was looked for: the change may depend on something the build does not use, so do not read this as "worth nothing"'
          : `No output of Path of Building moved at all. ${unread}`,
      ];
};

const newWarnings = (before: Read, after: Read): readonly string[] =>
  after.headline.warnings.filter((warning) => !before.headline.warnings.includes(warning));

const warningRows = (warnings: readonly string[]): readonly string[] =>
  warnings.length === 0
    ? []
    : ['Warnings the build did not have before:', ...warnings.map((warning) => `- ${warning}`)];

const soAlready = ({ steps }: Plan): readonly string[] =>
  steps.flatMap(({ to, change }) => (change === null ? [to.label] : []));

const made = ({ steps }: Plan): readonly string[] =>
  steps.flatMap(({ to, change }) => (change === null ? [] : [changeText(to)]));

type Done = { readonly ok: true; readonly value: Answered };

/** The id of the build that holds the state, in one form whether it is a new one or not: callers read it off the first line. */
const goOnWith = (id: string): string => `Give ${id} as \`build_id\` to go on with it`;

const unchangedAnswer = (read: Read, plan: Plan): Done => {
  const { build, basis, headline, file } = read;
  const why = plan.steps.length === 0 ? 'no change was asked' : 'it holds every change of the list';
  return answer(
    [
      `Already so: build ${build.id} "${build.label}", ${why}, no new build was made. ${goOnWith(build.id)}`,
      ...soAlready(plan).map((label) => `- ${label}`),
      ...fileNoteRows(file),
      '',
      ...headlineRows({ basis, numbers: headline }),
    ],
    `\`stats\` with \`build_id\` ${build.id}, its \`names\` take single numbers`,
    {
      ...{ build_id: build.id, parent_id: null, made: [], already_so: soAlready(plan), file },
      ...{ told: [], moved: [], other_outputs_moved: [], new_warnings: [], basis, ...headline },
    },
  );
};

const standingOf = ({ basis, measured }: Read) => ({ basis, config: measured.facts.config });

const askedOptions = ({ changes }: Plan): ReadonlySet<string> =>
  new Set(changes.flatMap((each) => (each.kind === 'config' ? [each.option] : [])));

const differsRows = (differs: readonly BasisChange[], plan: Plan): readonly string[] => {
  if (differs.length === 0) {
    return [];
  }
  const switched = plan.steps.some(({ asked, change }) => switchesSets(asked) && change !== null);
  return [
    '',
    `What the numbers stand on differs too${switched ? ', so a loss below does not say that these sets are weaker' : ''}:`,
    ...differs.map(({ what, before, after }) => `- ${what}: was ${before}; now ${after}`),
  ];
};

const changedAnswer = (before: Read, after: Read, plan: Plan): Done => {
  const { build, basis, headline, file } = after;
  const moves = movesOf(before, after);
  const warnings = newWarnings(before, after);
  const already = soAlready(plan);
  const unread = unreadOptionsText(onlyOptions(plan), [
    after.measured.facts,
    before.measured.facts,
  ]);
  const differs = basisChanges(standingOf(before), standingOf(after), askedOptions(plan));
  const { level } = after.measured.facts.identity;
  const estimated = plan.changes.some(
    (each) => each.kind === 'stage' || (each.kind === 'sets' && each.tree !== undefined),
  );
  return answer(
    [
      `New build ${build.id} "${build.label}", made of ${before.build.id}, which stays as it was. ${goOnWith(build.id)}`,
      ...made(plan).map((words) => `- made: ${words}`),
      ...already.map((label) => `- already so: ${label}`),
      ...plan.told.map((words) => `- measured with: ${words}`),
      ...(estimated
        ? [`The level is ${String(level)}: PoB estimated it from the passives of this tree`]
        : []),
      ...fileNoteRows(file),
      ...warningRows(warnings),
      ...differsRows(differs, plan),
      '',
      ...movedRows(moves, unread),
      '',
      `The numbers of ${build.id} now. Those of ${before.build.id} stood on the same but for the changes${differs.length === 0 ? '' : ' and the differences'} above`,
      ...headlineRows({ basis, numbers: headline }),
    ],
    `\`stats\` with \`build_id\` ${build.id}, its \`names\` take single numbers`,
    {
      ...{ build_id: build.id, parent_id: before.build.id, made: made(plan), already_so: already },
      ...{
        told: plan.told,
        file,
        moved: moves.figures,
        other_outputs_moved: moves.others,
        new_warnings: warnings,
      },
      ...{ basis, ...headline },
      basis_differences: differs,
      before: { basis: before.basis, ...before.headline },
    },
  );
};

const changeHeld = async (
  { id, changes }: { readonly id: string; readonly changes: readonly AskedChange[] },
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const twice = namedTwice(changes);
  if (twice !== null) {
    return refuse(
      'bad-arguments',
      `The list changes ${twice} twice, nothing was changed.`,
      'name each thing once, or make the second change in a call on the new build',
    );
  }
  const before = await readHeld(id, call);
  if (!before.ok) {
    return before;
  }
  const plan = await planOf(before.value, changes, call);
  if (!plan.ok) {
    return plan;
  }
  if (plan.value.changes.length === 0) {
    return unchangedAnswer(before.value, plan.value);
  }
  const after = await changed(before.value, plan.value, call);
  return after.ok ? changedAnswer(before.value, after.value, plan.value) : after;
};

export const changeCommand: Command = command({
  name: 'change',
  purpose:
    'Changes a held build and holds the result as a new build: use it to keep what `try` measured, as an item, an anoint, a passive or a gem, to set config options, pick the main skill, switch a flask or a charm, or go to another stage of a guide. It makes the whole list or nothing, and its first line gives the id to go on with, the old one when the build holds the whole list already: "Give <id> as `build_id`". It returns what moved with both ends, losses first, and the main numbers after. The old build and every file of the user stay as they are. It does not judge what breaks: `try` the same `changes` first.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    changes: AnyChangesSchema.describe(
      'The changes in their order, each with a `kind`, as `try` takes them. An empty list answers the build as it is. Put stage and sets first, they bring their own config, skills and flasks. For example [{"kind": "config", "option": "enemyIsBoss", "value": "Uber"}]',
    ),
  }),
  run: async ({ build_id: id, changes }, call) => {
    const release = call.items.pin(itemIdsOf(changes, call.items));
    try {
      return await changeHeld({ id, changes }, call);
    } finally {
      release();
    }
  },
});
