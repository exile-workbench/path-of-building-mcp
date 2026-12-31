// The order of measured rows and the table they make: it follows from the rows alone, never from the order they came in.
import { numberText, valueText } from '../answers/value.ts';
import { ordinal } from '../builds/build-id.ts';
import { firstOf } from '../commands/words.ts';
import type { Column, Loss, MeasuredRow, Row, RowNumber, StateRow, UnmeasuredRow } from './row.ts';
import type { RulerWords } from './score.ts';

/** The parts of a table, in its order. */
const PARTS = ['clean', 'breaks', 'not-modelled', 'refused', 'not-measured'] as const;
type Part = (typeof PARTS)[number];

export type RankedRow = {
  readonly row: Row;
  readonly part: Part;
  /** What it stands by: the score, or the score per point. Null = it has no rank. */
  readonly figure: RowNumber | null;
  /** From 1 over the clean rows and then those that break something. Equal rows share one. */
  readonly rank: number | null;
  /** A neighbour prints the same number, so the name alone orders them. */
  readonly equal: boolean;
};

/** Offered = measured + refused + not modelled + not measured. The control row and the guide's stand outside. */
type Counts = Readonly<
  Record<'offered' | 'measured' | 'refused' | 'notModelled' | 'notMeasured' | 'notShown', number>
>;

export const partAlone = ({ status, losses }: Pick<StateRow, 'status' | 'losses'>): Part => {
  if (status !== 'measured') {
    return status;
  }
  return losses.some(({ breaks }) => breaks) ? 'breaks' : 'clean';
};

/** What the row breaks in the build as it is given. */
export const breaksAlone = ({ losses }: Pick<Row, 'losses'>): readonly Loss[] =>
  losses.filter(({ breaks }) => breaks);

/** Whether it breaks nothing where it was measured, in every state of the build. */
export const holdsEverywhere = (row: Row): boolean => partOf(row) === 'clean';

/** The worst part of the row over every state it was measured in: one without numbers in a state is not said to hold there. */
const partOf = (row: Row): Part => {
  const states = row.reason === null ? (row.inStates ?? []) : [];
  const places = [row, ...states].map((each) => PARTS.indexOf(partAlone(each)));
  return PARTS[Math.max(...places)] ?? 'not-measured';
};

const hasRank = (part: Part): boolean => part === 'clean' || part === 'breaks';

/** A figure to compare by. */
export const figureSize = (figure: RowNumber): number => {
  if (typeof figure === 'number') {
    return figure;
  }
  return figure === 'infinite' ? Infinity : -Infinity;
};

const perPoint = ({ score, points }: Row): RowNumber | null => {
  if (score === null || points === null || points <= 0) {
    return null;
  }
  return typeof score === 'number' ? score / points : score;
};

/** A relative change as it is read: `+12.3%`. */
export const changeText = (figure: RowNumber): string => {
  if (typeof figure !== 'number') {
    return figure;
  }
  const sign = figure < 0 ? '-' : '+';
  return figure === 0 ? '0%' : `${sign}${numberText(Math.abs(figure) * 100)}%`;
};

// Two rows of one name are told apart by what they hold, so any order of them gives one table.
const byName = (a: Row, b: Row): number =>
  a.name === b.name ? ordinal(JSON.stringify(a), JSON.stringify(b)) : ordinal(a.name, b.name);

/** `by` = its score, also of a row that has no rank because another state gave it no numbers. */
type Placed = Pick<RankedRow, 'row' | 'part' | 'figure'> & { readonly by: RowNumber | null };

const byPartAndSize = (a: Placed, b: Placed): number => {
  if (a.part !== b.part) {
    return PARTS.indexOf(a.part) - PARTS.indexOf(b.part);
  }
  if (a.by === null || b.by === null) {
    return Number(a.by === null) - Number(b.by === null);
  }
  const [left, right] = [figureSize(a.by), figureSize(b.by)];
  return left === right ? 0 : right - left;
};

// Rounding keeps the order, so rows that print one number are neighbours once they are sorted by size.
const sameNumber = (a: Placed, b: Placed): boolean => {
  if (a.part !== b.part) {
    return false;
  }
  return a.by === null || b.by === null ? a.by === b.by : changeText(a.by) === changeText(b.by);
};

/**
 * The rows in their order: what breaks nothing, what breaks something, each by the score before rounding and by
 * name where two print the same; then what has no rank. `per: 'point'` = by the score per passive point.
 */
export const orderRows = (
  rows: readonly Row[],
  { per = 'row' }: { readonly per?: 'row' | 'point' } = {},
): readonly RankedRow[] => {
  const placed = rows
    .map((row): Placed => {
      const part = partOf(row);
      const score = per === 'point' ? perPoint(row) : row.score;
      return { row, part, by: score, figure: hasRank(part) ? score : null };
    })
    .toSorted(byPartAndSize);
  const groups: Placed[][] = [];
  for (const each of placed) {
    const group = groups.at(-1);
    if (group?.[0] !== undefined && sameNumber(group[0], each)) {
      group.push(each);
    } else {
      groups.push([each]);
    }
  }
  let before = 0;
  return groups.flatMap((group) => {
    const rank = before + 1;
    before += group.length;
    return group
      .toSorted((a, b) => byName(a.row, b.row))
      .map(({ row, part, figure }) => {
        const ranked = figure !== null;
        return { row, part, figure, rank: ranked ? rank : null, equal: ranked && group.length > 1 };
      });
  });
};

export const countsOf = (rows: readonly Row[], shown: number): Counts => {
  const count = (status: Row['status']): number =>
    rows.filter((row) => row.status === status).length;
  return {
    offered: rows.length,
    measured: count('measured'),
    refused: count('refused'),
    notModelled: count('not-modelled'),
    notMeasured: count('not-measured'),
    notShown: Math.max(0, rows.length - shown),
  };
};

const countsText = (counts: Counts): string => {
  const { offered, measured, refused, notModelled, notMeasured } = counts;
  return `Offered ${String(offered)}: measured ${String(measured)}, refused ${String(refused)}, not modelled ${String(notModelled)}, not measured ${String(notMeasured)}`;
};

const sumText = ({ stats, leftOut }: Omit<RulerWords, 'squire'>): string => {
  const sum = stats
    .map(({ label, weight, lessIsBetter, gainAtMost }) =>
      [
        `${numberText(weight)} x ${label}`,
        ...(lessIsBetter ? ['(less is better)'] : []),
        ...(gainAtMost === undefined ? [] : [`(its gain counts up to ${changeText(gainAtMost)})`]),
      ].join(' '),
    )
    .join(' + ');
  const out = leftOut.map(({ label, reason }) => `${label}, ${reason}`).join('; ');
  return [sum, ...(out === '' ? [] : [out])].join('. Left out: ');
};
/** What "better" means in this answer, with what had to be left out of it. */
export const rulerText = ({ squire, ...own }: RulerWords): string => {
  const his = squire === undefined ? '' : `. For a change of the Squire's gear: ${sumText(squire)}`;
  return `The score adds up relative changes: ${sumText(own)}${his}`;
};
export const columnText = ({ label, from, to, relative, baseIsZero }: Column): string => {
  const ends = `${label} from ${valueText(from)} to ${valueText(to)}`;
  if (relative !== null) {
    return `${ends} (${changeText(relative)})`;
  }
  return baseIsZero ? `${ends} (no share of a base of 0)` : ends;
};

/** What breaks, each with both ends. */
export const breaksText = ({ losses }: Pick<Row, 'losses'>): readonly string[] =>
  losses
    .filter(({ breaks }) => breaks)
    .map(({ what, from, to }) =>
      from === null || to === null ? what : `${what} from ${valueText(from)} to ${valueText(to)}`,
    );

const unmeasuredText = ({ name, status, reason: { message, hint } }: UnmeasuredRow): string => {
  const words = status === 'refused' ? 'refused' : 'not measured';
  return [`- ${name}: ${words}: ${message}`, ...(hint === undefined ? [] : [`(${hint})`])].join(
    ' ',
  );
};

// The first line alone, and without the name in front that the row has already: the whole list is in the row's own text.
const uncountedText = ({ name, notRead }: MeasuredRow): readonly string[] => {
  const lines = notRead.map((line) =>
    line.startsWith(`${name}: `) ? line.slice(name.length + 2) : line,
  );
  return lines.length === 0 ? [] : [`PoB counts this without: ${firstOf(lines, 1)}`];
};

const scoreText = ({ row, figure, equal }: RankedRow, unit: string): string => {
  if (figure !== null) {
    return `score ${changeText(figure)}${unit}${equal ? ', equal' : ''}`;
  }
  return row.status === 'not-modelled' ? 'not modelled, no rank' : 'no score, no rank';
};

/** One row of the table on one line. */
export const rowText = (ranked: RankedRow, unit = ''): string => {
  const { row, rank } = ranked;
  if (row.reason !== null) {
    return unmeasuredText(row);
  }
  const place = rank === null ? '-' : `${String(rank)}.`;
  const parts = [
    // Before every number that rose.
    ...breaksText(row).map((what) => `BREAKS ${what}`),
    scoreText(ranked, unit),
    ...uncountedText(row),
    ...row.columns.map(columnText),
  ];
  return `${place} ${row.name}: ${parts.join('; ')}`;
};
/** The table line by line: the counts, the ruler, then the first `show` rows. The details of a row are its own text. */
export const tableRows = (
  rows: readonly Row[],
  {
    ruler,
    show,
    per = 'row',
  }: {
    readonly ruler: RulerWords;
    readonly show: number;
    readonly per?: 'row' | 'point';
  },
): readonly string[] => {
  const shown = orderRows(rows, { per }).slice(0, show);
  return [
    countsText(countsOf(rows, shown.length)),
    rulerText(ruler),
    ...shown.map((each) => rowText(each, per === 'point' ? ' per point' : '')),
  ];
};
