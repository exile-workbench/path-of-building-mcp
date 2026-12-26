// What moved between two ends of one number: the lines that came, went or changed, by source, and the terms of the formula. A line that stayed is never told.
import { numberText, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import type { ReadSource, ReadValues } from '../engine/explain-request.ts';
import { sameOutputs } from '../engine/reference.ts';
import type { Measurement, PobValue } from '../engine/protocol.ts';
import type { RowNumber } from '../measure/row.ts';
import { isBoth, pairedBy } from '../same/difference.ts';
import type { Either } from '../same/difference.ts';
import type {
  ExplainedStep,
  ExplainedTerm,
  Explanation,
  Moved,
  MovedLine,
  MovedTerm,
  SourceLine,
  SourceWithLines,
} from './explanation.ts';
import type { IdleLine } from './no-effect.ts';

/** One end of the question: its measurement, what was read of it and what the formula made of that. */
export type WhyEnd = Pick<Explanation, 'label' | 'value' | 'proof' | 'settled' | 'steps'> &
  Measurement & {
    readonly read: Pick<ReadValues, 'groups' | 'notRead'>;
    /** The steps behind a 0 that `steps` leaves out, none when nothing is proven. */
    readonly silent: readonly ExplainedStep[];
    readonly sources: readonly SourceWithLines[];
    readonly off: readonly IdleLine[];
  };

export type Difference = Pick<Moved, 'came' | 'gone' | 'changed' | 'terms'>;

/** Equal within the margin. Null = it is not there. */
export const isSameFigure = (a: PobValue | null, b: PobValue | null): boolean => {
  const held = (figure: PobValue | null): Measurement['outputs'] =>
    new Map(figure === null ? [] : [['figure', figure]]);
  return sameOutputs(held(a), held(b));
};

export const figureText = (figure: RowNumber): string =>
  typeof figure === 'number' ? numberText(figure) : figure;

/** The last digits of a sum are no move. */
export const isSameValue = (a: AnswerValue, b: AnswerValue): boolean =>
  a.kind === 'computed' && b.kind === 'computed'
    ? isSameFigure(a.value, b.value)
    : valueText(a) === valueText(b);

/** A thing by what a reload keeps of it: PoB's own numbers and the place of a gem group are not in it. */
const thingOf = ({ source, read }: SourceWithLines): string => {
  const from = read[0]?.source;
  if (from?.kind === 'passive') {
    return JSON.stringify([from.kind, from.id]);
  }
  return from?.kind === 'option' && from.option !== null
    ? JSON.stringify([from.kind, from.option])
    : JSON.stringify([source.kind, source.name, source.where]);
};

const slotsOf = (from: ReadSource | undefined): readonly string[] =>
  from?.kind === 'item' ? from.slots : [];

/**
 * An item is the same one while its name and one of its slots are: with another rune or anoint, and with one copy of a
 * jewel less, the lines that stay have not moved.
 */
const isSameThing = (a: SourceWithLines, b: SourceWithLines): boolean => {
  const [mine, theirs] = [slotsOf(a.read[0]?.source), slotsOf(b.read[0]?.source)];
  return mine.length > 0 && theirs.length > 0
    ? a.source.name === b.source.name && mine.some((slot) => theirs.includes(slot))
    : thingOf(a) === thingOf(b);
};

type Ends = Either<SourceLine>;

const lineKey = ({ group, modifier, text }: SourceLine): string =>
  JSON.stringify([group, modifier, text]);

/** Lines of one size stand for each other first, so that of two equal ones the one that stayed is not told. */
const movedOf = (mine: readonly SourceLine[], theirs: readonly SourceLine[]): readonly Ends[] => {
  const left = pairedBy(mine, theirs, (line) =>
    JSON.stringify([lineKey(line), line.value]),
  ).pairs.filter((pair) => !isBoth(pair));
  return pairedBy(
    left.flatMap((pair) => pair.mine ?? []),
    left.flatMap((pair) => pair.theirs ?? []),
    lineKey,
  ).pairs.filter((pair) => !isBoth(pair) || !isSameFigure(pair.mine.value, pair.theirs.value));
};

const movedLine = (
  { source: { kind, name, where } }: SourceWithLines,
  { mine, theirs }: Ends,
): readonly MovedLine[] => {
  const held = theirs ?? mine;
  if (held === null) {
    return [];
  }
  const { group, kind: lineKind, text, modifier, condition, follows } = held;
  return [
    {
      source: { kind, name, where },
      line: { group, kind: lineKind, text, modifier, condition, follows },
      ...{ before: mine?.value ?? null, after: theirs?.value ?? null },
    },
  ];
};

/** A group PoB raised an error in at one end is no group whose lines all went: the proof of that end names it. */
const readAtBoth = (before: WhyEnd, after: WhyEnd): ((line: SourceLine) => boolean) => {
  const idsOf = ({ read }: WhyEnd): ReadonlySet<string> =>
    new Set(read.groups.filter(({ failed }) => failed === null).map(({ id }) => id));
  const [was, is] = [idsOf(before), idsOf(after)];
  return ({ group }) => was.has(group) && is.has(group);
};

const linesMoved = (before: WhyEnd, after: WhyEnd): readonly MovedLine[] => {
  const isRead = readAtBoth(before, after);
  const linesOf = (found: SourceWithLines | undefined): readonly SourceLine[] =>
    found?.source.lines.filter(isRead) ?? [];
  const pairs = before.sources.map((was) => ({
    was,
    is: after.sources.find((each) => isSameThing(was, each)),
  }));
  const fresh = after.sources.filter((each) => !pairs.some(({ is }) => is === each));
  return [
    ...pairs.flatMap(({ was, is }) =>
      movedOf(linesOf(was), linesOf(is)).flatMap((ends) => movedLine(is ?? was, ends)),
    ),
    ...fresh.flatMap((is) => movedOf([], linesOf(is)).flatMap((ends) => movedLine(is, ends))),
  ];
};

/** A term's label does not say its kind: flat and increased life are both "maximum life". */
const termName = ({ kind, label }: Pick<ExplainedTerm, 'kind' | 'label'>): string =>
  kind === 'number' ? label : `${kind} ${label}`;

type PlacedTerm = { readonly term: ExplainedTerm; readonly step: string };

const termsIn = (steps: readonly ExplainedStep[]): readonly PlacedTerm[] =>
  steps.flatMap(({ label, terms }) => terms.map((term) => ({ term, step: label })));

/** Only a proven formula has terms to hold against each other. */
const termsMoved = (before: WhyEnd, after: WhyEnd): readonly MovedTerm[] => {
  if (before.proof.kind !== 'rebuilt' || after.proof.kind !== 'rebuilt') {
    return [];
  }
  const moved = pairedBy(termsIn(before.steps), termsIn(after.steps), ({ term, step }) =>
    JSON.stringify([step, termName(term)]),
  ).pairs.flatMap(({ mine, theirs }) => {
    const held = theirs ?? mine;
    const ends = { before: mine?.term.value ?? null, after: theirs?.term.value ?? null };
    return held === null || isSameFigure(ends.before, ends.after)
      ? []
      : [{ step: held.step, label: termName(held.term), ask: held.term.ask, ...ends }];
  });
  // One term can stand in two steps. With one number it is told once, with two each names its step.
  const numbers = ({ label, before: was, after: is }: MovedTerm): string =>
    JSON.stringify([label, was, is]);
  return moved
    .filter((each, at) => moved.findIndex((other) => numbers(other) === numbers(each)) === at)
    .map(({ step, label, ...ends }, _, all) => ({
      label:
        all.filter((other) => other.label === label).length > 1 ? `${label} of ${step}` : label,
      ...ends,
    }));
};

export const differenceOf = (before: WhyEnd, after: WhyEnd): Difference => {
  const lines = linesMoved(before, after);
  return {
    came: lines.filter((line) => line.before === null),
    gone: lines.filter((line) => line.after === null),
    changed: lines.filter((line) => line.before !== null && line.after !== null),
    terms: termsMoved(before, after),
  };
};
