// Why the asked number stands still between two ends: the first reason that fits, with its numbers.
import type { Game } from '@exile-workbench/contracts';
import { otherMoved } from '../commands/moved.ts';
import { after as behind, firstOf } from '../commands/words.ts';
import type { Tried } from '../compare/breaks.ts';
import { zeroOf } from '../compare/why-zero.ts';
import type { ReadSource } from '../engine/explain-request.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import type { Touched, TryNotes } from '../engine/try-notes.ts';
import type { RowNumber } from '../measure/row.ts';
import { isBoth, pairedBy } from '../same/difference.ts';
import type { Both } from '../same/difference.ts';
import { differenceOf, figureText, isSameFigure, isSameValue } from './difference.ts';
import type { Difference, WhyEnd } from './difference.ts';
import type { ExplainedStep, MovedLine, Still } from './explanation.ts';
import { madeBy } from './item-line.ts';
import type { IdleLine } from './no-effect.ts';
import { sourceText } from './sources.ts';

const NAMES_SHOWN = 8;
const LINES_SHOWN = 3;

type Asked = {
  readonly before: WhyEnd;
  readonly after: WhyEnd;
  readonly moved: Difference;
  /** The steps both ends have. */
  readonly steps: readonly Both<ExplainedStep>[];
};
type Reason = (asked: Asked) => string | null;

/** The steps two ends have in common. */
const pairedSteps = (
  before: readonly ExplainedStep[],
  after: readonly ExplainedStep[],
): readonly Both<ExplainedStep>[] =>
  pairedBy(before, after, ({ output, label }) => JSON.stringify([output, label])).pairs.filter(
    isBoth,
  );

/** Two figures that differ and round to one text are told whole. */
const fromTo = (from: RowNumber, to: RowNumber): string => {
  const [a, b] = [figureText(from), figureText(to)];
  return a === b ? `from ${String(from)} to ${String(to)}` : `from ${a} to ${b}`;
};

const linesOf = ({ moved: { came, gone, changed } }: Asked): readonly MovedLine[] => [
  ...came,
  ...gone,
  ...changed,
];

const named = (lines: readonly MovedLine[]): string =>
  firstOf(
    lines.map(({ source, line }) => `"${line.text ?? line.modifier}" of ${sourceText(source)}`),
    LINES_SHOWN,
    '; ',
  );

const termOf = (
  { terms }: ExplainedStep,
  kind: 'fixed' | 'cap',
): ExplainedStep['terms'][number] | undefined => terms.find((term) => term.kind === kind);

const fixers = ({ sources }: WhyEnd, group: string | null): string =>
  [
    ...new Set(
      sources
        .filter(({ source }) => source.lines.some((line) => line.group === group))
        .map(({ source }) => sourceText(source)),
    ),
  ].join(' and ');

const bearsOn = ({ terms }: ExplainedStep, lines: readonly MovedLine[]): boolean =>
  terms.some(
    ({ kind, group }) => kind !== 'fixed' && lines.some(({ line }) => line.group === group),
  );

const fixed: Reason = (asked) => {
  const { before, after, steps } = asked;
  const isFixed = before.settled?.kind === 'fixed' && after.settled?.kind === 'fixed';
  const found = steps.find(
    ({ mine, theirs }, at) =>
      termOf(mine, 'fixed') !== undefined &&
      termOf(theirs, 'fixed') !== undefined &&
      ((at === 0 && isFixed) || bearsOn(theirs, linesOf(asked))),
  )?.theirs;
  if (found === undefined) {
    return null;
  }
  const by = fixers(after, termOf(found, 'fixed')?.group ?? null);
  return `${found.label} is fixed at ${figureText(found.value)} at both ends${behind(' by ', by)}. While that stands, no other line of it gives anything`;
};

/** The steps whose number stands while what is under them moved. */
const held = ({ steps }: Asked): readonly Both<ExplainedStep>[] =>
  steps.filter(
    ({ mine, theirs }) =>
      isSameFigure(mine.value, theirs.value) && !isSameFigure(mine.before, theirs.before),
  );

const atCap: Reason = (asked) => {
  const capped = held(asked).find(({ mine, theirs }) =>
    [mine, theirs].some((step) => {
      const cap = termOf(step, 'cap');
      return cap !== undefined && isSameFigure(step.value, cap.value);
    }),
  );
  return capped === undefined
    ? null
    : `What ${capped.theirs.label} adds up to went ${fromTo(capped.mine.before, capped.theirs.before)}, and its cap is ${figureText(capped.theirs.value)} at both ends`;
};

const roundedAway: Reason = (asked) => {
  const found = held(asked).find(({ theirs }) => termOf(theirs, 'fixed') === undefined);
  return found === undefined
    ? null
    : `Before Path of Building's rounding ${found.theirs.label} went ${fromTo(found.mine.before, found.theirs.before)}, and both round to ${figureText(found.theirs.value)}`;
};

const cancelled: Reason = (asked) => {
  const lines = linesOf(asked);
  const totalOf = ({ read }: WhyEnd, id: string): number | boolean | null => {
    const group = read.groups.find((each) => each.id === id);
    return group === undefined || group.failed !== null ? null : group.total;
  };
  const isSameTotal = ({ line: { group } }: MovedLine): boolean =>
    isSameFigure(totalOf(asked.before, group), totalOf(asked.after, group));
  return lines.length > 1 && lines.every(isSameTotal)
    ? `What came and what went make the same together: ${named(lines)}`
    : null;
};

/** The lines of the change that count for nothing: they came or went with it. */
const idleLines = ({ before, after }: Asked, code: IdleLine['code']): readonly IdleLine[] => {
  const pairs = pairedBy(before.off, after.off, (line) => JSON.stringify(line)).pairs;
  return pairs
    .filter((pair) => !isBoth(pair))
    .flatMap(({ mine, theirs }) => theirs ?? mine ?? [])
    .filter((line) => line.code === code);
};

const idleReason =
  (code: IdleLine['code']): Reason =>
  (asked) => {
    const said = idleLines(asked, code).map(
      ({ of, line, reason }) => `"${line}" of ${of}: ${reason}`,
    );
    return said.length === 0 ? null : firstOf(said, LINES_SHOWN, '; ');
  };

/** The step and those under it. A term with the label of another step stands for that step. */
const withUnder = (
  step: ExplainedStep,
  steps: readonly ExplainedStep[],
): readonly ExplainedStep[] => {
  const below = new Set([step]);
  for (const each of below) {
    const labels = each.terms.flatMap(({ group, label }) => (group === null ? [label] : []));
    for (const next of steps.filter(({ label }) => labels.includes(label))) {
      below.add(next);
    }
  }
  return [...below];
};

const onNothing: Reason = (asked) => {
  const { before, after } = asked;
  const isNothing = ({ value }: Pick<ExplainedStep, 'value'>): boolean => value === 0;
  const all = [...after.steps, ...after.silent];
  const zeros = pairedSteps([...before.steps, ...before.silent], all).filter(
    ({ mine, theirs }) => isNothing(mine) && isNothing(theirs),
  );
  // The steps stand from the number down, so the last one is the nearest to the line.
  const found = zeros
    .map(({ theirs }) => {
      const below = withUnder(theirs, all);
      const lines = linesOf(asked).filter((line) => below.some((each) => bearsOn(each, [line])));
      return { step: theirs, lines };
    })
    .findLast(({ lines }) => lines.length > 0);
  if (found === undefined) {
    return null;
  }
  const { step, lines } = found;
  const factor = step.joined === 'product' ? step.terms.find(isNothing) : undefined;
  const of = factor === undefined ? '' : `, because its "${factor.label}" is 0`;
  return `${named(lines)} bears on ${step.label}, which is 0 here${of}: nothing of 0 is 0`;
};

const notInFormula: Reason = ({ before, after, moved }) => {
  const { came, gone, changed, terms } = moved;
  if (came.length + gone.length + changed.length + terms.length > 0) {
    return null;
  }
  const others = otherMoved(before.outputs, after.outputs, []);
  const list = after.proof.kind === 'rebuilt' ? 'this formula' : "Path of Building's list for it";
  const did =
    others.length === 0
      ? 'No other output moved either'
      : `What did move, ${String(others.length)} outputs: ${firstOf(others, NAMES_SHOWN)}`;
  return `No line of the change carries a modifier of ${list}. ${did}`;
};

// The order. A formula that is not proven at both ends can say nothing of how the number is made.
const OF_FORMULA: readonly (readonly [Still['code'], Reason])[] = [
  ['fixed', fixed],
  ['at-cap', atCap],
  ['rounded-away', roundedAway],
  ['cancelled', cancelled],
] as const;
const OF_ANY: readonly (readonly [Still['code'], Reason])[] = [
  ['condition-off', idleReason('condition-off')],
  ['other-skills', idleReason('other-skills')],
] as const;

const reasonsFor = (
  isProven: 'proven' | 'not proven',
): readonly (readonly [Still['code'], Reason])[] => [
  ...(isProven === 'proven' ? OF_FORMULA : []),
  ...OF_ANY,
  ...(isProven === 'proven' ? ([['on-nothing', onNothing]] as const) : []),
  ['not-in-formula', notInFormula],
];

const differing = <T>(
  before: readonly T[],
  after: readonly T[],
  keyOf: (each: T) => string,
): readonly T[] =>
  pairedBy(before, after, keyOf)
    .pairs.filter((pair) => !isBoth(pair))
    .flatMap(({ mine, theirs }) => theirs ?? mine ?? []);

/** What two builds differ in, as far as their facts show it: two held builds have no notes of a change. */
const touchedBetween = (before: BuildFacts, after: BuildFacts): readonly Touched[] => {
  const all: readonly Touched[] = [
    ...differing(before.items, after.items, ({ slot, id, use }) =>
      JSON.stringify([slot, id, use]),
    ).map(({ slot }) => ({ kind: 'slot', slot }) as const),
    ...differing(before.passives.allocated, after.passives.allocated, (each) =>
      JSON.stringify(each),
    ).map(({ id }) => ({ kind: 'passive', id }) as const),
    ...differing(before.skillGroups, after.skillGroups, (each) => JSON.stringify(each)).map(
      ({ position }) => ({ kind: 'group', position }) as const,
    ),
    ...differing([...before.config.input], [...after.config.input], (each) =>
      JSON.stringify(each),
    ).map(([option]) => ({ kind: 'option', option }) as const),
  ];
  return [...new Map(all.map((each) => [JSON.stringify(each), each])).values()];
};

const isOf = (source: ReadSource, touched: Touched): boolean => {
  switch (touched.kind) {
    case 'slot':
      return source.kind === 'item' && source.slots.includes(touched.slot);
    case 'passive':
      return source.kind === 'passive' && source.id === touched.id;
    case 'group':
      return source.kind === 'gem' && source.placed?.group === touched.position;
    case 'option':
    case 'set':
      return false;
  }
};

/** The lines of what came that count only under a condition that is not met, as the engine notes them of a change. */
const conditionsIn = (
  { read, facts }: WhyEnd,
  touched: readonly Touched[],
): TryNotes['conditions'] =>
  read.groups
    .flatMap((group) => (group.failed === null ? group.off : []))
    .flatMap((off) => {
      const { source, modifier, reason } = off;
      const line = madeBy(off, facts);
      return reason.code === 'condition-off' &&
        line !== null &&
        'name' in source &&
        touched.some((each) => isOf(source, each))
        ? [{ of: source.name, line, modifier, condition: reason.condition, countsNow: false }]
        : [];
    });

const notesBetween = (
  before: WhyEnd,
  after: WhyEnd,
  touched = touchedBetween(before.facts, after.facts),
): TryNotes => ({
  notRead: differing([], after.read.notRead, (each) => JSON.stringify(each))
    .filter(
      (each) => !before.read.notRead.some((was) => JSON.stringify(was) === JSON.stringify(each)),
    )
    .map(({ of, line }) => ({ of, line })),
  conditions: conditionsIn(after, touched),
  ...{ noModel: [], carried: [], leftBehind: [], assumed: [], removed: [] },
  ...{ path: null, touched },
});

/** `changes` and what the engine said while it made them. Null = the other end is another build. */
export type Made = Pick<Tried, 'notes' | 'changes'>;

/**
 * Null when the number moved, or when the two ends are two figures that do not compare. The reasons of a row (compare/why-zero.ts) come first when
 * no output moved at all; where they find none, the formula is asked too.
 */
export const stillOf = (
  game: Game,
  { before, after }: { readonly before: WhyEnd; readonly after: WhyEnd },
  made: Made | null,
): Still | null => {
  if (before.label !== after.label || !isSameValue(before.value, after.value)) {
    return null;
  }
  const zero = zeroOf(game, {
    base: before,
    after,
    ...(made ?? { notes: notesBetween(before, after), changes: [] }),
  });
  if (zero !== null && zero.code !== 'no-reason-found') {
    return zero;
  }
  const asked: Asked = {
    ...{ before, after, moved: differenceOf(before, after) },
    steps: pairedSteps(before.steps, after.steps),
  };
  const isProven = [before, after].every(({ proof }) => proof.kind === 'rebuilt');
  for (const [code, reason] of reasonsFor(isProven ? 'proven' : 'not proven')) {
    const text = reason(asked);
    if (text !== null) {
      return { code, text };
    }
  }
  const others = otherMoved(before.outputs, after.outputs, []);
  const did = `Other outputs did move, ${String(others.length)}: ${firstOf(others, NAMES_SHOWN)}`;
  return zero ?? { code: 'no-reason-found', text: `No reason found. ${did}` };
};
