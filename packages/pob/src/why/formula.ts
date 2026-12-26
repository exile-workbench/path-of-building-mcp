// A formula as data and its calculation from what was read off PoB (S44 R6): it knows no game and proves nothing, proof.ts holds the number against PoB's.
import type {
  GroupAsk,
  ModifierType,
  ReadAsk,
  ReadGroup,
  ReadLine,
  ReadValues,
} from '../engine/explain-request.ts';
import type { Outputs } from '../engine/protocol.ts';
import type { ExplainedStep } from './explanation.ts';

/** How a figure enters the formula. 40 is 40, 1.4, 0.6 or 0.4. The total of a `MORE` group is a factor already: 'amount'. */
type Use = 'amount' | 'percent' | 'rest' | 'share';

/** `absent` = the figure where PoB holds none. Without it the formula has a hole there and proves nothing. */
export type Term = { readonly label: string } & (
  | { readonly from: 'group'; readonly group: string; readonly use: Use }
  /** The id of a `ValueAsk`. `ask` = the output that says more of it. */
  | {
      readonly from: 'value';
      readonly value: string;
      readonly use: Use;
      readonly absent?: number;
      readonly ask?: string;
    }
  /** Another output of PoB, taken as it is. */
  | {
      readonly from: 'output';
      readonly output: string;
      readonly use: Use;
      readonly absent?: number;
    }
  | { readonly from: 'step'; readonly step: string; readonly use: Use }
  /** A constant of PoB's own formula. */
  | { readonly from: 'number'; readonly number: number }
  /**
   * PoB's number of the step over our product of its other terms (R9), so it stands only in a product with an `output`.
   * `printed` is where PoB's text shows the same figure: the first group of `line`. `silent` = what it is when PoB
   * prints the breakdown and no such line, null = that proves nothing.
   */
  | {
      readonly from: 'divided';
      readonly printed: {
        readonly breakdown: string;
        readonly line: RegExp;
        readonly silent: number | null;
      };
    }
);

/** PoB's `round`, `m_floor` and `m_modf`, at so many decimals. */
type Rounding = { readonly how: 'nearest' | 'down' | 'cut'; readonly digits: number };

/** What sets the number whatever the terms are: an `OVERRIDE` that stands, or a `FLAG` that is on, with the value PoB gives it. */
type FixedBy = {
  readonly label: string;
  readonly group: string;
  /** Null = the total of the group. */
  readonly to: number | null;
};

/** One line of the formula. After the terms are joined: the rounding, the cap, the floor, as PoB does it. */
export type Step = {
  readonly id: string;
  /** PoB's output with this number. It has to be equal there too. Null = PoB shows it nowhere. */
  readonly output: string | null;
  /** The id of the value with PoB's number of it, where that stands outside the plain outputs, for example a hand's. */
  readonly heldAs?: string;
  readonly label: string;
  readonly joined: ExplainedStep['joined'];
  /** In the order PoB takes them. */
  readonly terms: readonly Term[];
  /** PoB's other way while a rule is on: these terms, joined so, instead of the ones above. */
  readonly instead?: {
    readonly group: string;
    readonly joined: ExplainedStep['joined'];
    readonly terms: readonly Term[];
  };
  readonly round?: Rounding;
  /** The first that stands wins, and nothing is rounded or capped then. */
  readonly fixed?: readonly FixedBy[];
  readonly cap?: Term;
  readonly least?: Term;
};

export type Formula = {
  /** Each has a step with this `output`. */
  readonly outputs: readonly string[];
  /** What the engine has to read for it. */
  readonly asks: Omit<ReadAsk, 'groups'> & {
    readonly groups: readonly (GroupAsk & { readonly label: string })[];
  };
  readonly steps: readonly Step[];
  /** Groups that stand in no step and change an output that does, for example the levels of the gem (R14). */
  readonly feeds: readonly { readonly group: string; readonly output: string }[];
};

/** One end as the engine read it, or as much of it as a formula needs. */
export type End = { readonly outputs: Outputs; readonly read: ReadValues };

/** Which output of a formula, at which end. */
export type Question = {
  readonly formula: Formula;
  readonly end: End;
  readonly output: string;
};

/** What a group comes to: a number, on or off for a flag, null = no fixed value stands. */
type GroupTotal = number | boolean | null;

/** A step with its numbers. One that is not a number = something it needs is not there. */
export type Calculated = {
  readonly step: Step;
  /** One a term, in their order. */
  readonly terms: readonly number[];
  readonly joined: number;
  readonly rounded: number;
  /** Null = the step has none. */
  readonly cap: number | null;
  readonly least: number | null;
  readonly fixed: FixedBy | null;
  readonly value: number;
};

/** The steps the asked output stands on by their id, from it down, and the quotients of those with a divided term. */
export type Calculation = {
  readonly asked: Calculated;
  readonly steps: ReadonlyMap<string, Calculated>;
  readonly quotients: ReadonlyMap<string, number>;
};

/** What is left out, and the quotients that stay as they were (R10). */
export type Without = {
  readonly lines: ReadonlySet<ReadLine>;
  readonly quotients: ReadonlyMap<string, number>;
};

const USED = {
  amount: (figure: number) => figure,
  percent: (figure: number) => 1 + figure / 100,
  rest: (figure: number) => 1 - figure / 100,
  share: (figure: number) => figure / 100,
} as const satisfies Readonly<Record<Use, (figure: number) => number>>;

const JOINED = {
  sum: (figures: readonly number[]) => figures.reduce((sum, figure) => sum + figure, 0),
  product: (figures: readonly number[]) => figures.reduce((all, figure) => all * figure, 1),
  // Nothing of nothing is nothing: what the enemy lets through of a damage type the skill does not deal.
  quotient: ([first = Number.NaN, ...rest]: readonly number[]) =>
    first === 0 ? 0 : rest.reduce((left, figure) => left / figure, first),
  lowest: (figures: readonly number[]) => Math.min(...figures),
  highest: (figures: readonly number[]) => Math.max(...figures),
} as const satisfies Readonly<Record<Step['joined'], (figures: readonly number[]) => number>>;

/** As `round` and `m_floor` of PoB count, to the last bit. */
const rounded = (figure: number, { how, digits }: Rounding): number => {
  const power = 10 ** digits;
  switch (how) {
    case 'nearest':
      return Math.floor(figure * power + 0.5) / power;
    case 'down':
      return Math.floor(figure * power) / power;
    case 'cut':
      return Math.trunc(figure * power) / power;
  }
};

const PERCENT = { how: 'nearest', digits: 2 } as const satisfies Rounding;

/**
 * The product of one list of modifiers: rounded to 2 decimals a name, and from the first name of PoB's exceptions on cut
 * to its decimals (`MoreInternalMulti`, `P2:Classes/ModDB.lua:251-295`, `P1:` `:164-200`). An exception counts for the
 * names after it too, those with no line included.
 */
const moreOf = (names: readonly string[], lines: readonly ReadLine[]): number => {
  let product = 1;
  let digits: number | null = null;
  for (const name of names) {
    const own = lines.filter(({ modifier }) => modifier === name);
    const factor = JOINED.product(own.map(({ value }) => 1 + Number(value) / 100));
    for (const line of own) {
      digits = line.digits === null ? digits : Math.max(digits ?? line.digits, line.digits);
    }
    product =
      digits === null
        ? product * rounded(factor, PERCENT)
        : rounded(product * factor, { how: 'down', digits });
  }
  return product;
};

/** The lines of each list, the asked one first. */
const listsOf = (lines: readonly ReadLine[]): readonly (readonly ReadLine[])[] =>
  Array.from({ length: Math.max(0, ...lines.map(({ depth }) => depth)) + 1 }, (_, at) =>
    lines.filter(({ depth }) => depth === at),
  );

const sumOf = (lines: readonly ReadLine[]): number =>
  listsOf(lines)
    .map((list) => JOINED.sum(list.map(({ value }) => Number(value))))
    .reduceRight((above, own) => own + above, 0);

const productOf = (lines: readonly ReadLine[], names: readonly string[]): number =>
  listsOf(lines)
    .map((list) => moreOf(names, list))
    .reduceRight((above, own) => own * above, 1);

const firstOf = ([first]: readonly ReadLine[]): GroupTotal => first?.value ?? null;

// On as Lua counts it: a rule of PoB may hold a number.
const isOn = (lines: readonly ReadLine[]): boolean => lines.some(({ value }) => value !== false);

// PoB takes each list by itself, then that of the list above it.
const TOTALS = {
  ...{ BASE: sumOf, INC: sumOf, MORE: productOf, OVERRIDE: firstOf, FLAG: isOn },
} as const satisfies Readonly<
  Record<ModifierType, (lines: readonly ReadLine[], names: readonly string[]) => GroupTotal>
>;

/** What the lines of a group make, as PoB adds and multiplies. */
export const totalOf = (
  { type, names }: Pick<GroupAsk, 'type' | 'names'>,
  lines: readonly ReadLine[],
): GroupTotal => TOTALS[type](lines, names);

/** A term and what a step holds beside its terms. */
export const termsOf = ({ terms, cap, least }: Step): readonly Term[] => [
  ...terms,
  ...(cap === undefined ? [] : [cap]),
  ...(least === undefined ? [] : [least]),
];

/** The groups a step takes itself. */
export const groupsOf = (step: Step): readonly string[] => [
  ...termsOf(step).flatMap((term) => (term.from === 'group' ? [term.group] : [])),
  ...(step.fixed ?? []).map(({ group }) => group),
  ...(step.instead === undefined ? [] : [step.instead.group]),
];

const stepWith = ({ formula, output }: Question): Step => {
  const step = formula.steps.find((each) => each.output === output);
  if (step === undefined) {
    throw new Error(`the formula of ${formula.outputs.join(', ')} has no step for ${output}`);
  }
  return step;
};

/** One calculation: each step once. A damage has hundreds of steps and groups, so they are found by their id. */
type Bench = {
  readonly question: Question;
  readonly drafts: ReadonlyMap<string, Step>;
  readonly asks: ReadonlyMap<string, GroupAsk>;
  readonly groups: ReadonlyMap<string, ReadGroup>;
  readonly without: Without | null;
  readonly steps: Map<string, Calculated>;
  readonly quotients: Map<string, number>;
};

const groupTotal = ({ asks, groups, without }: Bench, id: string): GroupTotal => {
  const [ask, group] = [asks.get(id), groups.get(id)];
  const total: GroupTotal =
    ask === undefined || group === undefined || group.failed !== null
      ? Number.NaN
      : totalOf(
          ask,
          group.lines.filter((line) => without?.lines.has(line) !== true),
        );
  return total;
};

const numberIn = (figure: unknown, absent = Number.NaN): number => {
  const held = figure ?? absent;
  return typeof held === 'number' ? held : Number.NaN;
};

const figureOf = (bench: Bench, term: Exclude<Term, { readonly from: 'divided' }>): number => {
  const { read, outputs } = bench.question.end;
  switch (term.from) {
    case 'number':
      return term.number;
    case 'group':
      return USED[term.use](numberIn(groupTotal(bench, term.group)));
    case 'value':
      return USED[term.use](numberIn(read.values.get(term.value), term.absent));
    case 'output':
      return USED[term.use](numberIn(outputs.get(term.output), term.absent));
    case 'step':
      return USED[term.use](calculated(bench, term.step).value);
  }
};

/** PoB's number of a step, undefined where it holds none. */
export const shownOf = ({ outputs, read }: End, { output, heldAs }: Step): unknown =>
  (output === null ? undefined : outputs.get(output)) ??
  (heldAs === undefined ? undefined : read.values.get(heldAs));

const quotientOf = (bench: Bench, step: Step, ours: number): number => {
  const shown = numberIn(shownOf(bench.question.end, step));
  const known = bench.without?.quotients.get(step.id);
  if (known === undefined && shown === 0 && ours === 0) {
    // Nothing of nothing: no figure follows from it, so none is kept for the proof.
    return 1;
  }
  const quotient = known ?? shown / ours;
  bench.quotients.set(step.id, quotient);
  return quotient;
};

const fixedIn = (
  bench: Bench,
  { fixed = [] }: Step,
): { readonly by: FixedBy; readonly value: number } | undefined =>
  fixed
    .map((by) => ({ by, total: groupTotal(bench, by.group) }))
    .filter(({ total }) => total !== null && total !== false)
    .map(({ by, total }) => ({ by, value: by.to ?? numberIn(total) }))[0];

/** The step with the terms that hold: its own, or those of the rule that is on. */
const inForce = (bench: Bench, step: Step): Step => {
  const { instead } = step;
  return instead === undefined || groupTotal(bench, instead.group) !== true
    ? step
    : { ...step, joined: instead.joined, terms: instead.terms };
};

const calculate = (bench: Bench, asked: Step): Calculated => {
  const step = inForce(bench, asked);
  const own = step.terms.map((term) => (term.from === 'divided' ? null : figureOf(bench, term)));
  const ours = own.filter((figure) => figure !== null);
  const terms = own.map((figure) => figure ?? quotientOf(bench, step, JOINED[step.joined](ours)));
  const joined = JOINED[step.joined](terms);
  const whole = step.round === undefined ? joined : rounded(joined, step.round);
  const edge = (term: Term | undefined): number | null =>
    term === undefined || term.from === 'divided' ? null : figureOf(bench, term);
  const [cap, least] = [edge(step.cap), edge(step.least)];
  const fixed = fixedIn(bench, step);
  return {
    ...{ step, terms, joined, cap, least },
    rounded: whole,
    fixed: fixed?.by ?? null,
    value: fixed?.value ?? Math.max(Math.min(whole, cap ?? Infinity), least ?? -Infinity),
  };
};

const calculated = (bench: Bench, id: string): Calculated => {
  const known = bench.steps.get(id);
  if (known !== undefined) {
    return known;
  }
  const step = bench.drafts.get(id);
  if (step === undefined) {
    throw new Error(`the formula of ${bench.question.output} has no step ${id}`);
  }
  const result = calculate(bench, step);
  bench.steps.set(id, result);
  return result;
};

/** The formula with its numbers, all lines in or `without` some of them. */
export const evaluate = (question: Question, without: Without | null = null): Calculation => {
  const { formula, end } = question;
  const bench: Bench = {
    ...{ question, without, steps: new Map(), quotients: new Map() },
    drafts: new Map(formula.steps.map((step) => [step.id, step])),
    asks: new Map(formula.asks.groups.map((ask) => [ask.id, ask])),
    groups: new Map(end.read.groups.map((group) => [group.id, group])),
  };
  const asked = calculated(bench, stepWith(question).id);
  const inOrder = question.formula.steps.flatMap(({ id }) => {
    const found = bench.steps.get(id);
    return found === undefined || found === asked ? [] : [[id, found] as const];
  });
  return {
    asked,
    steps: new Map([[asked.step.id, asked], ...inOrder]),
    quotients: bench.quotients,
  };
};
