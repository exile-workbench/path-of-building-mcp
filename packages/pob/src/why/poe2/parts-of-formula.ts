// Builder of the PoE2 formulas: a term carries what it has to read, and a formula gathers the asks of all its steps. One group has one id wherever it stands.
import type { GroupAsk, ModifierType, ValueAsk } from '../../engine/explain-request.ts';
import type { Formula, Step, Term } from '../formula.ts';
import type { TableFormula, When } from '../table.ts';

/** Whose lines, and what PoB holds true while it sums them. */
export type From = Pick<GroupAsk, 'store' | 'under'>;
export type Lines = Formula['asks']['groups'][number];

/** A term with what it is read from. */
export type Part = {
  readonly term: Term;
  readonly lines?: Lines;
  readonly value?: ValueAsk;
};

type Use = Extract<Term, { readonly from: 'group' }>['use'];

export const CHARACTER: From = { store: 'character', under: { set: 'none' } } as const;
export const ENEMY: From = { store: 'enemy', under: { set: 'none' } } as const;

/** Slots have names of two words, so the parts of an id are not parted by a space. */
export const linesOf = (
  from: From,
  type: ModifierType,
  { label, names }: Pick<Lines, 'label' | 'names'>,
): Lines => ({
  id: [from.store, ...Object.values(from.under), type, ...names].join('/'),
  ...{ ...from, type, label, names },
});

const USE_OF = {
  ...{ BASE: 'amount', INC: 'percent', MORE: 'amount', OVERRIDE: 'amount', FLAG: 'amount' },
} as const satisfies Readonly<Record<ModifierType, Use>>;

/** A group as it stands in the formula: flat as it is, increased as 1.4. */
export const group = (lines: Lines, use: Use = USE_OF[lines.type]): Part => ({
  term: { label: lines.label, from: 'group', group: lines.id, use },
  lines,
});

/** In the answer it has the label of the step itself. */
export const step = (id: string, use: Exclude<Use, 'rest'> = 'amount'): Part => ({
  term: { label: id, from: 'step', step: id, use },
});

/** What a share leaves over. It is another thing than the step, so it has a label of its own. */
export const restOf = (id: string, label: string): Part => ({
  term: { label, from: 'step', step: id, use: 'rest' },
});

export const number = (label: string, figure: number): Part => ({
  term: { label, from: 'number', number: figure },
});

type Held = { readonly use?: Use; readonly absent?: number; readonly ask?: string };

export const output = (
  name: string,
  label: string,
  { use = 'amount', absent }: Held = {},
): Part => ({
  term: {
    ...{ label, from: 'output', output: name, use },
    ...(absent === undefined ? {} : { absent }),
  },
});

export const valueOf = (of: ValueAsk['of'], ...path: readonly string[]): ValueAsk => ({
  ...{ id: [of, ...path].join('/'), actor: 'character', of, path },
});

export const value = (
  asked: ValueAsk,
  label: string,
  { use = 'amount', absent, ask }: Held = {},
): Part => ({
  term: {
    ...{ label, from: 'value', value: asked.id, use },
    ...(absent === undefined ? {} : { absent }),
    ...(ask === undefined ? {} : { ask }),
  },
  value: asked,
});

type Fixed = { readonly lines: Lines; readonly to: number | null };

/** A step whose terms still carry what they read. `output` is null unless PoB shows it. */
export type StepOf = Pick<Step, 'id' | 'label' | 'joined' | 'round'> & {
  readonly output?: string;
  /** PoB's number of it where that is no plain output, for example a hand's. */
  readonly held?: ValueAsk;
  readonly terms: readonly Part[];
  readonly fixed?: readonly Fixed[];
  readonly cap?: Part;
  readonly least?: Part;
};

export type Case =
  | { readonly lines: Lines; readonly holds: boolean }
  | { readonly value: ValueAsk; readonly holds: boolean }
  | { readonly value: ValueAsk; readonly equals: number };

const whenOf = (each: Case): When => {
  if ('lines' in each) {
    return { group: each.lines.id, holds: each.holds };
  }
  return 'equals' in each
    ? { value: each.value.id, equals: each.equals }
    : { value: each.value.id, holds: each.holds };
};

type Parts = {
  readonly outputs: readonly string[];
  readonly steps: readonly StepOf[];
  readonly when?: readonly Case[];
  readonly feeds?: readonly { readonly lines: Lines; readonly output: string }[];
};

const byId = <Ask extends { readonly id: string }>(
  asks: readonly (Ask | undefined)[],
): readonly Ask[] => [
  ...new Map(asks.flatMap((ask) => (ask === undefined ? [] : [[ask.id, ask] as const]))).values(),
];

const plainStep = ({ output: shown, held, terms, fixed, cap, least, ...rest }: StepOf): Step => ({
  ...rest,
  output: shown ?? null,
  ...(held === undefined ? {} : { heldAs: held.id }),
  terms: terms.map(({ term }) => term),
  ...(fixed === undefined
    ? {}
    : { fixed: fixed.map(({ lines, to }) => ({ label: lines.label, group: lines.id, to })) }),
  ...(cap === undefined ? {} : { cap: cap.term }),
  ...(least === undefined ? {} : { least: least.term }),
});

export const formulaOf = ({ outputs, steps, when = [], feeds = [] }: Parts): TableFormula => {
  const parts = steps.flatMap(({ terms, cap, least }) => [...terms, cap, least]);
  return {
    outputs,
    when: when.map(whenOf),
    asks: {
      groups: byId([
        ...parts.map((part) => part?.lines),
        ...steps.flatMap(({ fixed = [] }) => fixed.map(({ lines }) => lines)),
        ...[...when, ...feeds].map((each) => ('lines' in each ? each.lines : undefined)),
      ]),
      values: byId([
        ...parts.map((part) => part?.value),
        ...steps.map(({ held }) => held),
        ...when.map((each) => ('value' in each ? each.value : undefined)),
      ]),
      breakdowns: [],
    },
    steps: steps.map(plainStep),
    feeds: feeds.map(({ lines, output: fed }) => ({ group: lines.id, output: fed })),
  };
};
