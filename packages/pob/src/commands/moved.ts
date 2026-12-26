// What differs between two measurements of a build (S40 R15, T2.2, T4, T12.1): losses first, both ends of every figure, differences taken before rounding.
import type { Headline } from '../answers/headline.ts';
import { numberText, valueText } from '../answers/value.ts';
import type { AnswerRow, AnswerValue } from '../answers/value.ts';
import { ordinal } from '../builds/build-id.ts';
import type { Outputs } from '../engine/protocol.ts';

type End = Pick<AnswerRow, 'label' | 'value'>;

/** One figure before and after. The two labels differ when it is another skill or another kind of damage. */
export type Figure = Pick<AnswerRow, 'name' | 'unit'> & {
  readonly before: End;
  readonly after: End;
};

export type MovedFigure = Figure & {
  readonly direction: 'worse' | 'better' | 'not comparable';
};

const NOISE = 1e-9;

// The last digits of a sum are no difference, a not-a-number equals itself.
const sameNumber = (a: number, b: number): boolean =>
  Object.is(a, b) ||
  a === b ||
  // Infinity is within any share of itself: only two finite numbers have last digits.
  (Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(a - b) <= NOISE * Math.max(Math.abs(a), Math.abs(b)));

const finite = ({ value }: End): number | null =>
  value.kind === 'computed' && typeof value.value === 'number' ? value.value : null;

const size = (end: End): number | null => {
  switch (end.value.kind) {
    case 'infinite':
      return Infinity;
    case 'minus infinite':
      return -Infinity;
    case 'computed':
    case 'not computed here':
    case 'not measured':
      return finite(end);
  }
};

const sameEnd = (a: End, b: End): boolean => {
  const [from, to] = [finite(a), finite(b)];
  return (
    a.label === b.label &&
    (from === null || to === null
      ? valueText(a.value) === valueText(b.value)
      : sameNumber(from, to))
  );
};

const directionOf = ({ name, before, after }: Figure): MovedFigure['direction'] => {
  const [from, to] = [size(before), size(after)];
  if (from === null || to === null || before.label !== after.label) {
    return 'not comparable';
  }
  // A cost is the one figure that is better when it is lower.
  return to < from === name.endsWith('Cost') ? 'better' : 'worse';
};

const share = ({ before, after }: Figure): number => {
  const [from, to] = [finite(before), finite(after)];
  return from === null || to === null || from === 0 ? Infinity : Math.abs((to - from) / from);
};

const RANK = { 'not comparable': 0, worse: 1, better: 2 } as const;

/** The figures that moved: what cannot be compared, then the losses, then the gains, the biggest share first. */
export const movedFigures = (figures: readonly Figure[]): readonly MovedFigure[] =>
  figures
    .filter(({ before, after }) => !sameEnd(before, after))
    .map((figure) => ({ ...figure, direction: directionOf(figure) }))
    .sort((a, b) => {
      const [left, right] = [share(a), share(b)];
      if (a.direction !== b.direction) {
        return RANK[a.direction] - RANK[b.direction];
      }
      return left === right ? 0 : right - left;
    });

const signed = (value: number): string => `${value < 0 ? '-' : '+'}${numberText(Math.abs(value))}`;

const differenceText = ({ unit, before, after }: Figure): string => {
  const [from, to] = [finite(before), finite(after)];
  if (from === null || to === null) {
    return '';
  }
  const by = signed(to - from);
  if (unit === '%') {
    return `, ${by} points`;
  }
  return from === 0 ? `, ${by}` : `, ${by} (${signed(((to - from) / Math.abs(from)) * 100)}%)`;
};

const amount = (value: AnswerValue, unit: string): string =>
  `${valueText(value)}${value.kind === 'computed' ? unit : ''}`;

export const movedText = (figure: MovedFigure): string => {
  const { before, after, unit, direction } = figure;
  const [from, to] = [amount(before.value, unit), amount(after.value, unit)];
  if (before.label !== after.label) {
    return `${before.label}: ${from}, now ${after.label}: ${to}, two figures that do not compare`;
  }
  const by = direction === 'not comparable' ? '' : differenceText(figure);
  return `${after.label}: from ${from} to ${to}${by}`;
};

/** The pool's first row opens with what the character lives on: that is no part of the figure's name. */
export const bareLabel = (label: string): string => label.split('. ').at(-1) ?? label;

/** One end of a comparison: a build's headline, its outputs, and the skill its damage rows are named after. */
type Side = {
  readonly headline: Headline;
  readonly outputs: Outputs;
  readonly skill: string;
};

// A label borrowed from the other side names the other skill, alone or "by one <minion>": two skills under one label would read as a loss.
const ownLabel = (label: string, side: Side, other: Side): string => {
  const isOfSkill = [', ', ' by '].some((next) => label.startsWith(`${other.skill}${next}`));
  return side.skill !== other.skill && isOfSkill
    ? `${side.skill}${label.slice(label.indexOf(', ', other.skill.length))}`
    : label;
};

// A cost is of the main skill alone and does not say so in its label, which the headline prints under the skill's name.
const costLabel = (label: string, name: string, skill: string): string =>
  name.endsWith('Cost') ? `${skill}, ${label.slice(0, 1).toLowerCase()}${label.slice(1)}` : label;

/** Every figure of two headlines. One that only one of them shows is read from the outputs of the other. */
export const headlineFigures = (
  before: Side,
  after: Side,
  valueIn: (outputs: Outputs, name: string) => AnswerValue,
): readonly Figure[] => {
  const rowsOf = ({ headline }: Side): readonly AnswerRow[] =>
    headline.sections.flatMap(({ rows }) => rows);
  const [old, now] = [rowsOf(before), rowsOf(after)];
  const names = [...new Set([...now, ...old].map(({ name }) => name))];
  return names.flatMap((name) => {
    const [a, b] = [old.find((row) => row.name === name), now.find((row) => row.name === name)];
    const either = b ?? a;
    if (either === undefined) {
      return [];
    }
    const end = (row: AnswerRow | undefined, side: Side, other: Side): End => {
      const label =
        row === undefined ? ownLabel(bareLabel(either.label), side, other) : bareLabel(row.label);
      return {
        label: side.skill === other.skill ? label : costLabel(label, name, side.skill),
        value: row?.value ?? valueIn(side.outputs, name),
      };
    };
    const unit = either.unit;
    return [{ name, unit, before: end(a, before, after), after: end(b, after, before) }];
  });
};

/** The outputs outside `shown` that read another value, by name in a fixed order (T4.2). */
export const otherMoved = (
  before: Outputs,
  after: Outputs,
  shown: readonly Figure[],
): readonly string[] => {
  const known = new Set(shown.map(({ name }) => name));
  const moved = (name: string): boolean => {
    const [a, b] = [before.get(name), after.get(name)];
    return typeof a === 'number' && typeof b === 'number' ? !sameNumber(a, b) : a !== b;
  };
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((name) => !known.has(name) && moved(name))
    .toSorted(ordinal);
};
