// The steps of a formula as a reader needs them (S44 R21): one line for what the data holds in many. All of it goes by the form of the steps, never by their names: a factor of 1, a step that only passes a number on, the half of a least and a most, a step made like an earlier one.
import type { RowNumber } from '../measure/row.ts';
import { isSameFigure } from './difference.ts';
import type { ExplainedStep, ExplainedTerm } from './explanation.ts';

/** A term, or the least and the most of one thing. */
export type Part = { readonly term: ExplainedTerm; readonly most: ExplainedTerm | null };

/** What differs from the earlier line in one of its parts. */
type Swap = {
  readonly of: string;
  readonly now: readonly Part[];
  readonly then: readonly Part[];
};

/** A line that is made as an earlier one is. */
type Alike = {
  readonly line: FoldedLine;
  /** The factors all its parts have beside those of the earlier line. */
  readonly factors: readonly Part[];
  readonly swaps: readonly Swap[];
};

export type FoldedLine = {
  readonly step: ExplainedStep;
  /** The step of the most, where `step` is the one of the least. */
  readonly most: ExplainedStep | null;
  readonly joined: ExplainedStep['joined'];
  /** A part of a sum stands with what it is a product of, where that is short enough. */
  readonly parts: readonly (Part & { readonly factors: readonly Part[] })[];
  readonly alike: Alike | null;
};

const isEdge = ({ kind }: ExplainedTerm): boolean => kind === 'fixed' || kind === 'cap';
export const capOf = ({ terms }: ExplainedStep): ExplainedTerm | undefined =>
  terms.find(({ kind }) => kind === 'cap');
export const isCut = (step: ExplainedStep): boolean => {
  const cap = capOf(step);
  return cap !== undefined && isSameFigure(cap.value, step.value);
};
/** A fixed value or a cap that bites: the reader has to see the step. */
export const isHeld = (step: ExplainedStep): boolean =>
  isCut(step) || step.terms.some(({ kind }) => kind === 'fixed');

const single = (term: ExplainedTerm): Part => ({ term, most: null });
/** A multiplication by 1. A flat 1 is an amount. */
const isIdle = ({ term, most }: Part): boolean =>
  [term, most ?? term].every(({ kind, value }) => kind !== 'flat' && isSameFigure(value, 1));
/** Without the factors of 1, unless there is nothing else. */
const told = (factors: readonly Part[]): readonly Part[] => {
  const kept = factors.filter((factor) => !isIdle(factor));
  return kept.length === 0 ? factors.slice(0, 1) : kept;
};

const isSameTerm = (a: ExplainedTerm, b: ExplainedTerm): boolean =>
  a.kind === b.kind && a.label === b.label && isSameFigure(a.value, b.value);
const isSamePart = (a: Part, b: Part): boolean =>
  isSameTerm(a.term, b.term) && isSameTerm(a.most ?? a.term, b.most ?? b.term);
const without = (parts: readonly Part[], others: readonly Part[]): readonly Part[] =>
  parts.filter((part) => !others.some((other) => isSamePart(part, other)));

/** The values a term can have that stands for a step: itself, a share in per cent, and what either leaves. */
const standsFor = (value: RowNumber): readonly RowNumber[] =>
  typeof value === 'number' ? [value, value / 100, 1 - value, 1 - value / 100] : [value];

type Steps = readonly ExplainedStep[];

/** The step a term stands for, whatever it takes of it. Two steps can have one label. */
const stepOf = (
  steps: Steps,
  { group, label, value, from }: ExplainedTerm,
): ExplainedStep | undefined =>
  group === null && from === 'lines'
    ? steps.find(
        (step) =>
          step.label === label && standsFor(step.value).some((each) => isSameFigure(each, value)),
      )
    : undefined;

/** The step a term can be opened into: it has the same value, and nothing holds it. */
const openOf = (steps: Steps, term: ExplainedTerm): ExplainedStep | undefined => {
  const step = stepOf(steps, term);
  return step !== undefined && isSameFigure(step.value, term.value) && !isHeld(step)
    ? step
    : undefined;
};

/** Without what holds the step, and a sum without its zeros. */
const ownOf = ({ terms, joined }: ExplainedStep): readonly ExplainedTerm[] => {
  const own = terms.filter((term) => !isEdge(term));
  const some = joined === 'sum' ? own.filter(({ value }) => !isSameFigure(value, 0)) : own;
  return some.length === 0 ? own : some;
};

/** The step behind one that only passes its number on. */
const coreOf = (steps: Steps, step: ExplainedStep): ExplainedStep => {
  const own = ownOf(step).map(single);
  const [only, ...others] = step.joined === 'product' ? told(own) : own;
  const next = only === undefined || others.length > 0 ? undefined : openOf(steps, only.term);
  return next === undefined || isHeld(step) || capOf(step) !== undefined
    ? step
    : coreOf(steps, next);
};

/** The least and the most as one list, null when they are not made alike. */
const paired = (least: readonly Part[], most: readonly Part[]): readonly Part[] | null => {
  const pairs = least.flatMap((a, at) => {
    const b = most[at];
    return b === undefined || a.term.kind !== b.term.kind || a.most !== null || b.most !== null
      ? []
      : [{ a, b, isSame: isSameTerm(a.term, b.term) }];
  });
  const isWhole = pairs.length === least.length && least.length === most.length;
  return isWhole && pairs.some(({ isSame }) => isSame)
    ? pairs.map(({ a, b, isSame }) => (isSame ? a : { term: a.term, most: b.term }))
    : null;
};

/** The terms of the step behind a term, not opened further: the base of a least and a most has a line of its own. */
const listOf = (steps: Steps, term: ExplainedTerm): readonly Part[] => {
  const step = openOf(steps, term);
  const core = step === undefined ? undefined : coreOf(steps, step);
  return core?.joined === 'product' ? ownOf(core).map(single) : [single(term)];
};

/** The half of a least and a most in one step, and the two terms it stands in place of. */
const middleOf = (
  steps: Steps,
  own: readonly ExplainedTerm[],
): {
  readonly parts: readonly Part[];
  readonly whole: ExplainedTerm;
  readonly half: ExplainedTerm;
} | null => {
  const half = own.find(({ kind, value }) => kind === 'number' && isSameFigure(value, 0.5));
  for (const whole of half === undefined ? [] : own) {
    const step = openOf(steps, whole);
    const [least, most, ...others] = step?.joined === 'sum' ? ownOf(step) : [];
    if (half !== undefined && least !== undefined && most !== undefined && others.length === 0) {
      const parts = paired(listOf(steps, least), listOf(steps, most));
      if (parts !== null) {
        return { parts, whole, half };
      }
    }
  }
  return null;
};

/** What a product is made of when each product in it is opened too. The factors of 1 are still there. */
const productOf = (steps: Steps, step: ExplainedStep): readonly Part[] => {
  const own = ownOf(step);
  const middle = middleOf(steps, own);
  return own.flatMap((term) => {
    if (term === middle?.half) {
      return [];
    }
    return term === middle?.whole ? middle.parts : factorsOf(steps, term);
  });
};

/** The factors of one term, itself when it is no product. */
function factorsOf(steps: Steps, term: ExplainedTerm): readonly Part[] {
  const step = openOf(steps, term);
  if (step?.joined === 'product') {
    return productOf(steps, step);
  }
  const [only, ...others] = step === undefined || step.joined === 'quotient' ? [] : ownOf(step);
  return only !== undefined && others.length === 0 ? factorsOf(steps, only) : [single(term)];
}

const partsOf = (steps: Steps, step: ExplainedStep): readonly Part[] => {
  const core = coreOf(steps, step);
  return core.joined === 'product' ? productOf(steps, core) : ownOf(core).map(single);
};

/** The factors of each part of a sum, of anything else the one list. */
const listsOf = (
  steps: Steps,
  step: ExplainedStep,
): readonly { readonly of: string; readonly factors: readonly Part[] }[] =>
  coreOf(steps, step).joined === 'sum'
    ? partsOf(steps, step).map(({ term }) => ({
        of: term.label,
        factors: told(factorsOf(steps, term)),
      }))
    : [{ of: '', factors: told(partsOf(steps, step)) }];

/** Null when the two are not made alike: each part has its base in common, and that is a least and a most or has another factor beside it. */
const alikeOf = (steps: Steps, step: ExplainedStep, line: FoldedLine): Alike | null => {
  const [now, then] = [listsOf(steps, step), listsOf(steps, line.step)];
  const pairs = now.flatMap(({ of, factors }, at) => {
    const earlier = then[at]?.factors ?? [];
    const shared = factors.filter((part) => earlier.some((each) => isSamePart(part, each)));
    const [base] = factors;
    const isBased = base !== undefined && shared.includes(base);
    return isBased && (shared.length > 1 || base.most !== null)
      ? [{ of, now: without(factors, earlier), then: without(earlier, factors) }]
      : [];
  });
  const isAlike =
    line.most === null &&
    coreOf(steps, step).joined === line.joined &&
    pairs.length === now.length &&
    now.length === then.length;
  if (!isAlike) {
    return null;
  }
  const factors = (pairs[0]?.now ?? []).filter((part) =>
    pairs.every((each) => each.now.some((other) => isSamePart(part, other))),
  );
  const swaps = pairs
    .map((each) => ({ ...each, now: without(each.now, factors) }))
    .filter((each) => each.now.length + each.then.length > 0);
  return { line, factors, swaps };
};

const isPair = (factors: readonly Part[]): boolean =>
  factors.length === 2 && factors.every(({ most }) => most === null);

/** A part of a sum that is a product of two is told in the line of the sum. A 0 has its own line, for what makes it 0. */
const shortOf = (steps: Steps, term: ExplainedTerm): readonly Part[] => {
  const [open, near] = [told(factorsOf(steps, term)), told(listOf(steps, term))];
  if (isPair(open)) {
    return open;
  }
  // A sum of one part is the place where other builds have more, so it keeps its line.
  const isOfSum = near.some((part) => {
    const step = openOf(steps, part.term);
    return step?.joined === 'sum' && ownOf(step).length === 1;
  });
  return isPair(near) && isOfSum && !isSameFigure(term.value, 0) ? near : [];
};

const lineOf = (steps: Steps, step: ExplainedStep, earlier: readonly FoldedLine[]): FoldedLine => {
  const { joined } = coreOf(steps, step);
  const own = partsOf(steps, step);
  const parts = (joined === 'product' ? told(own) : own).map((part) => ({
    ...part,
    factors: joined === 'sum' ? shortOf(steps, part.term) : [],
  }));
  const alike = earlier.map((line) => alikeOf(steps, step, line)).find((each) => each !== null);
  return { ...{ step, most: null, joined, parts }, alike: alike ?? null };
};

type Open = Pick<FoldedLine, 'step' | 'most'>;

/** One line for the steps of a least and a most, null when they are made in two ways. */
const rangeLineOf = (steps: Steps, step: ExplainedStep, most: ExplainedStep): FoldedLine | null => {
  const [low, high] = [partsOf(steps, step), partsOf(steps, most)];
  const { joined } = coreOf(steps, step);
  if (joined !== coreOf(steps, most).joined || low.length !== high.length) {
    return null;
  }
  const both = low.flatMap(({ term }, at) => {
    const other = high[at]?.term;
    return other === undefined
      ? []
      : [{ term, most: isSameTerm(term, other) ? null : other, factors: [] }];
  });
  const parts = joined === 'product' ? both.filter((part) => !isIdle(part)) : both;
  return parts.length < 2 ? null : { ...{ step, most, joined, parts }, alike: null };
};

/** What the line names and can be told next. */
const nextOf = (steps: Steps, { parts, alike }: FoldedLine): readonly Open[] =>
  (alike === null
    ? parts.flatMap((part) => (part.factors.length === 0 ? [part] : part.factors))
    : alike.factors
  ).flatMap(({ term, most }) => {
    const step = stepOf(steps, term);
    const high = most === null ? null : stepOf(steps, most);
    return step === undefined || high === undefined ? [] : [{ step, most: high }];
  });

/** From the asked step down, the nearest to it first. */
export const foldedLines = (steps: Steps): readonly FoldedLine[] => {
  const [asked] = steps;
  const open: Open[] = asked === undefined ? [] : [{ step: asked, most: null }];
  const seen = new Set<ExplainedStep>();
  const lines: FoldedLine[] = [];
  for (const { step, most } of open) {
    const core = coreOf(steps, step);
    const line = most === null ? lineOf(steps, step, lines) : rangeLineOf(steps, step, most);
    if (line !== null && !seen.has(core)) {
      seen.add(core);
      lines.push(line);
      open.push(...nextOf(steps, line));
    }
  }
  return lines;
};
