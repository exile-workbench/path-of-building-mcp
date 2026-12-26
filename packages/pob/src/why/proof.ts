// Whether a formula makes PoB's number (S44 R7 to R9, R11): the lines against PoB's totals, every divided term against PoB's text, every step against PoB's output.
import { numberText, valueOf, valueText } from '../answers/value.ts';
import type { ModifierType, ReadGroup } from '../engine/explain-request.ts';
import type { PobValue } from '../engine/protocol.ts';
import { sameOutputs } from '../engine/reference.ts';
import type { RowNumber } from '../measure/row.ts';
import type {
  ExplainedGroup,
  ExplainedStep,
  ExplainedTerm,
  LineKind,
  Proof,
  Settled,
} from './explanation.ts';
import { evaluate, groupsOf, shownOf, totalOf } from './formula.ts';
import type { Calculated, Calculation, Formula, Question, Term } from './formula.ts';

/** What a formula says of one number. Without `rebuilt` the steps show what the parts make, not how PoB got its number. */
export type Proven = {
  readonly proof: Proof;
  /** Null unless the number is rebuilt. */
  readonly settled: Settled | null;
  /** Empty when something a step needs is not there. */
  readonly steps: readonly ExplainedStep[];
  readonly groups: readonly ExplainedGroup[];
};

type Why = Extract<Proof, { readonly kind: 'listed' }>['why'];

/** PoB's types of a modifier in the words of S44. */
export const KINDS: Readonly<Record<ModifierType, LineKind>> = {
  BASE: 'flat',
  INC: 'increased',
  MORE: 'more',
  OVERRIDE: 'fixed',
  FLAG: 'fixed',
} as const;

/** C4's "equal" for two numbers. */
const isSame = (a: number, b: number): boolean =>
  sameOutputs(new Map([['number', a]]), new Map([['number', b]]));

/** A number as the data holds it. */
export const toRowNumber = (figure: number): RowNumber => {
  const word = figure > 0 ? 'infinite' : 'minus infinite';
  const told: RowNumber = Number.isFinite(figure) ? figure : word;
  return told;
};

/** Two numbers that differ never read the same. */
const bothTexts = (a: number, b: number): readonly [string, string] => {
  const [left, right] = [valueText(valueOf(a)), valueText(valueOf(b))];
  return left === right ? [String(a), String(b)] : [left, right];
};

type Ask = Formula['asks']['groups'][number];

/** The groups the number stands on and those that feed it, in the order of the asks. */
const asksOf = ({ formula }: Question, { steps }: Calculation): readonly Ask[] => {
  const used = new Set([
    ...[...steps.values()].flatMap(({ step }) => groupsOf(step)),
    ...formula.feeds.map(({ group }) => group),
  ]);
  return formula.asks.groups.filter(({ id }) => used.has(id));
};

const missing = (text: string): Why => ({ code: 'lines-missing', text });
const unequal = (text: string): Why => ({ code: 'does-not-add-up', text });

const linesText = (made: string, total: string, label: string): string =>
  `the lines of "${label}" make ${made}, Path of Building says ${total}`;

/** Why the lines of a group are not all it is made of (R7). */
const groupFault = (ask: Ask, { end }: Question): Why | null => {
  const group = end.read.groups.find(({ id }) => id === ask.id);
  if (group === undefined) {
    return missing(`"${ask.label}" was not read`);
  }
  if (group.failed !== null) {
    return missing(
      `"${ask.label}" was not read, Path of Building raised an error: ${group.failed}`,
    );
  }
  const made = totalOf(ask, group.lines);
  const { total } = group;
  if (typeof made === 'number' && typeof total === 'number') {
    return isSame(made, total) ? null : missing(linesText(...bothTexts(made, total), ask.label));
  }
  const word = (value: typeof total): string => (value === null ? 'nothing' : String(value));
  return made === total ? null : missing(linesText(word(made), word(total), ask.label));
};

const isOpen = (term: Term): boolean => term.from === 'group' || term.from === 'step';

/** A figure the formula needs and PoB does not hold. */
const holeFault = ({ steps }: Calculation): Why | null => {
  for (const { step, terms, cap, least } of steps.values()) {
    const at = terms.findIndex(
      (figure, place) => Number.isNaN(figure) && step.terms[place]?.from !== 'step',
    );
    const edge = [cap, least].some((figure) => Number.isNaN(figure));
    const label = step.terms[at]?.label ?? (edge ? `the limits of ${step.label}` : null);
    if (label !== null) {
      return unequal(
        `the formula needs "${label}" for "${step.label}", and Path of Building holds no number for it here`,
      );
    }
  }
  return null;
};

type Divided = Extract<Term, { readonly from: 'divided' }>;

/** The figure as PoB printed it, '' when it printed the rest of that breakdown and no such line, null without a breakdown. */
const printedOf = ({ printed }: Divided, { end }: Question): string | null => {
  const text = end.read.breakdowns.find(({ name }) => name === printed.breakdown)?.text ?? [];
  if (text.length === 0) {
    return null;
  }
  return text.map((line) => printed.line.exec(line)?.[1]).find((each) => each !== undefined) ?? '';
};

/** Equal to the decimals that are printed, and to C4 where PoB's silence says the figure. */
const isPrinted = (quotient: number, text: string | null, silent: number | null): boolean => {
  if (text === null || (text === '' && silent === null)) {
    return false;
  }
  if (text === '') {
    return silent !== null && isSame(quotient, silent);
  }
  const unit = 10 ** -(text.split('.')[1] ?? '').length;
  return Math.abs(quotient - Number(text)) <= unit / 2 + Math.abs(quotient) * 1e-9;
};

/** A quotient makes every formula right, so PoB's own text has to show the same figure (R9). */
const dividedFault = (question: Question, { steps, quotients }: Calculation): Why | null => {
  const all = [...steps.values()].flatMap(({ step }) =>
    step.terms.flatMap((term) => (term.from === 'divided' ? [{ step, term }] : [])),
  );
  for (const { step, term } of all) {
    const quotient = quotients.get(step.id);
    const text = printedOf(term, question);
    if (quotient !== undefined && !isPrinted(quotient, text, term.printed.silent)) {
      const says = text === null || text === '' ? 'no figure for it' : text;
      return unequal(
        `"${term.label}" of "${step.label}" would have to be ${String(quotient)}, Path of Building's text shows ${says}`,
      );
    }
  }
  return null;
};

/** The asked output first, then each step PoB shows a number for (R8). */
const stepFault = ({ end }: Question, { steps }: Calculation): Why | null => {
  for (const { step, value } of steps.values()) {
    const held = shownOf(end, step);
    if (typeof held === 'number' && !isSame(value, held)) {
      const [made, shown] = bothTexts(value, held);
      return unequal(
        `the parts of "${step.label}" make ${made}, Path of Building shows ${shown}, a difference of ${numberText(held - value)}`,
      );
    }
  }
  return null;
};

const FROM = {
  group: 'lines',
  step: 'lines',
  divided: 'divided',
  value: 'pob',
  output: 'pob',
  number: 'pob',
} as const satisfies Readonly<Record<Term['from'], ExplainedTerm['from']>>;

const termKind = (term: Term, { formula }: Question): ExplainedTerm['kind'] => {
  if (term.from !== 'group') {
    return 'number';
  }
  const type = formula.asks.groups.find(({ id }) => id === term.group)?.type ?? 'BASE';
  // A flat one that is no amount, for example the share that is converted, is a factor and reads as one.
  return type === 'BASE' && term.use !== 'amount' ? 'number' : KINDS[type];
};

const askOf = (term: Term, { formula }: Question): string | null => {
  switch (term.from) {
    case 'output':
      return term.output;
    case 'value':
      return term.ask ?? null;
    case 'step':
      return formula.steps.find(({ id }) => id === term.step)?.output ?? null;
    case 'group':
    case 'number':
    case 'divided':
      return null;
  }
};

const explainedTerm = (question: Question, term: Term, figure: number): ExplainedTerm => ({
  label:
    // What a step leaves over is not the step.
    term.from === 'step' && term.use !== 'rest'
      ? (question.formula.steps.find(({ id }) => id === term.step)?.label ?? term.label)
      : term.label,
  kind: termKind(term, question),
  value: toRowNumber(figure),
  group: term.from === 'group' ? term.group : null,
  ask: askOf(term, question),
  from: FROM[term.from],
});

const fixedTerm = (
  { label, group }: NonNullable<Calculated['fixed']>,
  value: number,
): ExplainedTerm => ({
  ...{ label, kind: 'fixed', value: toRowNumber(value) },
  ...{ group, ask: null, from: 'lines' },
});

/** A term with its figure. */
type Figured = { readonly term: Term; readonly figure: number };

/** What a step is told by: a sum without the terms that add nothing to it, unless that leaves none. */
const toldTerms = ({ step: { terms, joined }, terms: figures }: Calculated): readonly Figured[] => {
  const all = terms.map((term, at) => ({ term, figure: figures[at] ?? Number.NaN }));
  const isAdded = joined === 'sum' || joined === 'highest';
  const told = isAdded ? all.filter(({ figure }) => figure !== 0) : all;
  return told.length === 0 ? all : told;
};

/** The asked step and those its told terms lead to, in the order of the formula. */
const toldSteps = ({ asked, steps }: Calculation): readonly Calculated[] => {
  const told = new Set([asked.step.id]);
  for (const id of told) {
    const each = steps.get(id);
    const own = each === undefined ? [] : toldTerms(each).map(({ term }) => term);
    for (const term of [...own, each?.step.cap, each?.step.least]) {
      if (term?.from === 'step') {
        told.add(term.step);
      }
    }
  }
  return [...steps.values()].filter(({ step }) => told.has(step.id));
};

const explainedStep = (question: Question, calculated: Calculated): ExplainedStep => {
  const { step, cap, least, fixed, joined, rounded, value } = calculated;
  const edge = (term: Term | undefined, figure: number | null): readonly ExplainedTerm[] =>
    term === undefined || figure === null ? [] : [explainedTerm(question, term, figure)];
  // The floor is told only where it holds the number up.
  const held =
    least !== null && Math.min(rounded, cap ?? Infinity) < least ? step.least : undefined;
  return {
    ...{ output: step.output, label: step.label, joined: step.joined },
    ...{ value: toRowNumber(value), before: toRowNumber(joined) },
    terms: [
      ...toldTerms(calculated).map(({ term, figure }) => explainedTerm(question, term, figure)),
      ...edge(step.cap, cap).map((term) => ({ ...term, kind: 'cap' as const })),
      ...edge(held, least),
      ...(fixed === null ? [] : [fixedTerm(fixed, value)]),
    ],
  };
};

/** The steps that lead to nothing but a 0 of a sum. No text prints them, and a line that came can stand in one (R20). */
export const silentSteps = (question: Question): readonly ExplainedStep[] => {
  const calculation = evaluate(question);
  const told = new Set(toldSteps(calculation));
  return [...calculation.steps.values()]
    .filter((each) => !told.has(each))
    .map((each) => explainedStep(question, each));
};

const settledOf = ({ fixed, value, rounded, cap }: Calculated): Settled | null => {
  if (fixed !== null) {
    return { kind: 'fixed', by: fixed.group, value: toRowNumber(value) };
  }
  if (cap === null || rounded < cap) {
    return null;
  }
  return {
    ...{ kind: 'cap', before: toRowNumber(rounded), cap: toRowNumber(cap) },
    above: toRowNumber(rounded - cap),
  };
};

/** `group` as it was read, undefined when it was not. */
export const explainedGroup = (
  { id, type, label }: Pick<Ask, 'id' | 'type' | 'label'>,
  group: ReadGroup | undefined,
): ExplainedGroup => {
  const total = group === undefined || group.failed !== null ? null : group.total;
  return {
    ...{ id, kind: KINDS[type], label },
    total: typeof total === 'number' ? toRowNumber(total) : total,
  };
};

/** The labels of what is taken from PoB without being opened, each once. */
const takenAsIs = (told: readonly Calculated[]): readonly string[] => [
  ...new Set(
    told.flatMap((each) =>
      toldTerms(each).flatMap(({ term }) =>
        isOpen(term) || term.from === 'number' ? [] : [term.label],
      ),
    ),
  ),
];

/** What is said of a value no formula can make, null for a plain number. */
export const unproven = (shown: PobValue | undefined): Proof | null => {
  if (typeof shown !== 'number') {
    const why =
      shown === undefined
        ? 'Path of Building does not compute it here'
        : 'it is a word or a yes or no, not a number';
    return { kind: 'nothing', why };
  }
  if (!Number.isFinite(shown)) {
    const text = `its value is ${valueText(valueOf(shown))}, so no formula can be held against it`;
    return { kind: 'listed', why: { code: 'no-number', text }, made: null };
  }
  return null;
};

/** Holds the formula against PoB. Any doubt is `listed`, and partsOf then gives no source a part. */
export const proofOf = (question: Question): Proven => {
  const shown = question.end.outputs.get(question.output);
  const calculation = evaluate(question);
  const asks = asksOf(question, calculation);
  const groups = asks.map((ask) =>
    explainedGroup(
      ask,
      question.end.read.groups.find(({ id }) => id === ask.id),
    ),
  );
  const none = unproven(shown);
  if (none !== null) {
    return { proof: none, settled: null, steps: [], groups };
  }
  const hole = holeFault(calculation);
  const why =
    asks.map((ask) => groupFault(ask, question)).find((fault) => fault !== null) ??
    hole ??
    dividedFault(question, calculation) ??
    stepFault(question, calculation);
  const { asked, steps } = calculation;
  const told = toldSteps(calculation);
  const isWhole = [...steps.values()].every(({ value }) => !Number.isNaN(value));
  return {
    proof:
      why === null
        ? { kind: 'rebuilt', takenAsIs: takenAsIs(told) }
        : { kind: 'listed', why, made: isWhole ? toRowNumber(asked.value) : null },
    settled: why === null ? settledOf(asked) : null,
    steps: isWhole ? told.map((each) => explainedStep(question, each)) : [],
    groups,
  };
};
