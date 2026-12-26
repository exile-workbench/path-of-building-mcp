// How the formulas of PoE1 are written: a term carries what has to be read for it, so no formula can name a group it does not ask for.
import type { ConditionSet, GroupAsk, ValueAsk } from '../../engine/explain-request.ts';
import type { Step, Term } from '../formula.ts';
import type { TableFormula } from '../table.ts';

/** Whose numbers: the same formulas serve the character and the minion of its main skill. */
export type Actor = 'character' | 'minion';

export const outputOf = (actor: Actor, name: string): string =>
  actor === 'minion' ? `Minion.${name}` : name;

type LabeledGroup = TableFormula['asks']['groups'][number];

/** A term with what the engine reads for it. */
export type Part = {
  readonly term: Term;
  readonly groups: readonly LabeledGroup[];
  readonly values: readonly ValueAsk[];
  readonly breakdowns: readonly string[];
};

type Use = Extract<Term, { readonly from: 'group' }>['use'];

const part = (term: Term, reads: Partial<Omit<Part, 'term'>> = {}): Part => ({
  ...{ term, groups: [], values: [], breakdowns: [] },
  ...reads,
});

/** Where the modifiers stand and what PoB holds true while it sums them. */
export type Scope = {
  readonly store: GroupAsk['store'];
  readonly under: ConditionSet;
};

/** What PoB sums with no skill and no condition handed over (`modDB:Sum(type, nil, ...)`). */
export const ownOf = (actor: Actor): Scope => ({ store: actor, under: { set: 'none' } });

const underText = (under: ConditionSet): string => {
  switch (under.set) {
    case 'none':
      return '';
    case 'slot':
      return ` in ${under.slot}`;
    case 'skill':
    case 'main-hand':
    case 'off-hand':
      return ` of the ${under.set}, hit ${under.hit}`;
  }
};

/** The id is the ask itself, so two formulas that ask the same share one reading. */
export const group = (
  { store, under }: Scope,
  label: string,
  { type, names }: Pick<GroupAsk, 'type' | 'names'>,
): LabeledGroup => ({
  id: `${store} ${type} ${names.join('+')}${underText(under)}`,
  ...{ label, store, under, type, names },
});

const USES = {
  ...{ BASE: 'amount', INC: 'percent', MORE: 'amount', OVERRIDE: 'amount', FLAG: 'amount' },
} as const satisfies Readonly<Record<GroupAsk['type'], Use>>;

export const lines = (read: LabeledGroup, use: Use = USES[read.type]): Part =>
  part({ label: read.label, from: 'group', group: read.id, use }, { groups: [read] });

/** What the lines leave of the whole, named as that: 'share that stays life'. */
export const left = (label: string, read: LabeledGroup): Part =>
  part({ label, from: 'group', group: read.id, use: 'rest' }, { groups: [read] });

/** `calcLib.mod` (`vendor/pob1/src/Modules/CalcTools.lua`): increased, then more. */
export const modOf = (
  scope: Scope,
  label: string,
  names: readonly string[],
): readonly [Part, Part] => [
  lines(group(scope, label, { type: 'INC', names })),
  lines(group(scope, label, { type: 'MORE', names })),
];

/** A value PoB holds outside its plain outputs. */
export const held = (
  label: string,
  { actor, of, path }: Omit<ValueAsk, 'id'>,
  {
    use = 'amount',
    ...more
  }: { readonly use?: Use; readonly absent?: number; readonly ask?: string } = {},
): Part => {
  const id = `${actor} ${of} ${path.join(' ')}`;
  return part(
    { label, from: 'value', value: id, use, ...more },
    { values: [{ id, actor, of, path }] },
  );
};

export const output = (
  label: string,
  name: string,
  { use = 'amount', ...more }: { readonly use?: Use; readonly absent?: number } = {},
): Part => part({ label, from: 'output', output: name, use, ...more });

export const step = (label: string, id: string, use: Use = 'amount'): Part =>
  part({ label, from: 'step', step: id, use });

export const constant = (label: string, number: number): Part =>
  part({ label, from: 'number', number });

/** PoB's number of the step over the other terms of it, with the line of PoB's text that shows the same figure. */
export const divided = (
  label: string,
  printed: Extract<Term, { readonly from: 'divided' }>['printed'],
): Part => part({ label, from: 'divided', printed }, { breakdowns: [printed.breakdown] });

type Fixed = {
  readonly label: string;
  readonly group: LabeledGroup;
  /** Null = the total of the group. */
  readonly to: number | null;
};

export const override = (scope: Scope, label: string, name: string): Fixed => ({
  ...{ label, to: null },
  group: group(scope, label, { type: 'OVERRIDE', names: [name] }),
});

export const rule = (
  scope: Scope,
  label: string,
  set: { readonly flag: string; readonly to: number },
): Fixed => ({
  ...{ label, to: set.to },
  group: group(scope, label, { type: 'FLAG', names: [set.flag] }),
});

/** A step of a formula with what it reads. */
export type DraftStep = Omit<Step, 'terms' | 'cap' | 'least' | 'fixed' | 'heldAs' | 'instead'> & {
  /** PoB's other way while the rule `flag` is on. */
  readonly instead?: {
    readonly flag: LabeledGroup;
    readonly joined: Step['joined'];
    readonly terms: readonly Part[];
  };
  /** PoB's number of the step as it stands among the outputs of the skill or of a hand. */
  readonly heldIn?: Part;
  readonly terms: readonly Part[];
  readonly cap?: Part;
  readonly least?: Part;
  readonly fixed?: readonly Fixed[];
};

const partsOfStep = ({ terms, cap, least, heldIn, instead }: DraftStep): readonly Part[] =>
  [...terms, ...(instead?.terms ?? []), cap, least, heldIn].filter((each) => each !== undefined);

const shownIn = (held: Part | undefined): Pick<Step, 'output' | 'heldAs'> | object => {
  const term = held?.term;
  if (term?.from === 'output') {
    return { output: term.output };
  }
  return term?.from === 'value' ? { heldAs: term.value } : {};
};

const stepOf = ({ terms, cap, least, fixed, heldIn, instead, ...rest }: DraftStep): Step => ({
  ...rest,
  ...shownIn(heldIn),
  terms: terms.map(({ term }) => term),
  ...(instead === undefined
    ? {}
    : {
        instead: {
          ...{ group: instead.flag.id, joined: instead.joined },
          terms: instead.terms.map(({ term }) => term),
        },
      }),
  ...(cap === undefined ? {} : { cap: cap.term }),
  ...(least === undefined ? {} : { least: least.term }),
  ...(fixed === undefined
    ? {}
    : { fixed: fixed.map((by) => ({ label: by.label, group: by.group.id, to: by.to })) }),
});

const onceById = <T extends { readonly id: string }>(all: readonly T[]): readonly T[] => [
  ...new Map(all.map((each) => [each.id, each])).values(),
];

/** A branch of PoB's code: the formula stands where PoB holds each of `when`, or holds it not. */
export type Case = { readonly held: Part; readonly holds: boolean };

const whenOf = ({ held: { values }, holds }: Case): NonNullable<TableFormula['when']> =>
  values.map(({ id }) => ({ value: id, holds }));

export type DraftFeed = { readonly group: LabeledGroup; readonly output: string };

/** Steps with all they read. */
export type MadeSteps = Pick<TableFormula, 'steps' | 'asks'>;

/** Made once where many formulas stand on the same steps: those of a damage are hundreds. */
export const madeOf = (steps: readonly DraftStep[]): MadeSteps => {
  const parts = steps.flatMap(partsOfStep);
  const rules = steps.flatMap(({ fixed = [], instead }) => [
    ...fixed.map((by) => by.group),
    ...(instead === undefined ? [] : [instead.flag]),
  ]);
  return {
    steps: steps.map(stepOf),
    asks: {
      groups: onceById([...parts.flatMap(({ groups }) => groups), ...rules]),
      values: onceById(parts.flatMap(({ values }) => values)),
      breakdowns: [...new Set(parts.flatMap(({ breakdowns }) => breakdowns))],
    },
  };
};

/** The formula of `outputs` from its steps and those they stand on (`on`), with all they read. */
export const formula = (
  outputs: readonly string[],
  steps: readonly DraftStep[],
  {
    cases = [],
    feeds = [],
    on = [],
  }: {
    readonly cases?: readonly Case[];
    readonly feeds?: readonly DraftFeed[];
    readonly on?: readonly MadeSteps[];
  } = {},
): TableFormula => {
  const made = [madeOf(steps), ...on];
  return {
    ...{ outputs, steps: made.flatMap((each) => each.steps) },
    feeds: feeds.map((each) => ({ group: each.group.id, output: each.output })),
    asks: {
      groups: onceById([
        ...made.flatMap(({ asks }) => asks.groups),
        ...feeds.map((each) => each.group),
      ]),
      values: onceById([
        ...made.flatMap(({ asks }) => asks.values),
        ...cases.flatMap(({ held: { values } }) => values),
      ]),
      breakdowns: [...new Set(made.flatMap(({ asks }) => asks.breakdowns))],
    },
    ...(cases.length === 0 ? {} : { when: cases.flatMap(whenOf) }),
  };
};
