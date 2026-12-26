// What each piece of the other build is worth on the first one, a line each (S43 R37, R37a): what can be got stands first, then what the other config assumes. What else a piece moved is in the data.
import { isOnHim } from '../answers/squire.ts';
import { plainText, valueText } from '../answers/value.ts';
import { firstOf } from '../commands/words.ts';
import { changeText, orderRows } from '../measure/order.ts';
import type { Column, Loss, MeasuredRow, Row, RowNumber, Zero } from '../measure/row.ts';
import type { FlaskSwitch } from './basis.ts';
import type { Piece, Pieces } from './piece.ts';

const sizeOf = (figure: RowNumber | null): number => {
  if (typeof figure === 'number') {
    return figure;
  }
  if (figure === null) {
    return -Infinity;
  }
  // Below every number, yet above what has no score at all.
  return figure === 'infinite' ? Infinity : -Number.MAX_VALUE;
};

/** What the score would be of the figures PoB did count. A piece with a line it does not read has no score, and can still be the best of all. */
const countedSize = ({ columns }: Row): number =>
  columns.reduce(
    (sum, { weight, relative }) => sum + (relative === null ? 0 : weight * sizeOf(relative)),
    0,
  );

type PieceOrder = {
  readonly worn: readonly Row[];
  /** Those the character cannot wear today. */
  readonly notWearable: readonly Row[];
};

/** The pieces that are done, the biggest first by the score alone (R37), those without one by what PoB counts of them. */
export const pieceOrder = (rows: readonly Row[]): PieceOrder => {
  const ordered = orderRows(rows)
    .toSorted((a, b) => {
      const [left, right] = [sizeOf(a.figure), sizeOf(b.figure)];
      if (left !== right) {
        return right - left;
      }
      return a.figure === null ? countedSize(b.row) - countedSize(a.row) : 0;
    })
    .map(({ row }) => row);
  const isApart = ({ wearable }: Row): boolean => wearable?.ok === false;
  return { worn: ordered.filter((row) => !isApart(row)), notWearable: ordered.filter(isApart) };
};

const BREAKS_SHOWN = 4;
const WORDS_SHOWN = 8;
const COPY_WORDS_SHOWN = 20;
const shortText = (text: string, shown = WORDS_SHOWN): string => {
  const words = text.split(' ');
  return words.length <= shown ? text : `${words.slice(0, shown).join(' ')} ...`;
};

const breaksOf = ({ losses }: MeasuredRow): readonly Loss[] => losses.filter((loss) => loss.breaks);

const breakText = ({ what, from, to }: Loss): string =>
  from === null || to === null ? what : `${what} from ${valueText(from)} to ${valueText(to)}`;

const breaksText = (row: MeasuredRow): string =>
  `BREAKS ${firstOf(breaksOf(row).map(breakText), BREAKS_SHOWN, '; ')}`;

const endsText = ({ from, to, relative }: Column): string => {
  const [before, after] = [valueText(from), valueText(to)];
  if (before === after) {
    return 'same';
  }
  const ends = `${before} to ${after}`;
  return relative === null ? ends : `${ends} (${changeText(relative)})`;
};

const WEAR_WORDS = {
  level: 'level',
  str: 'Strength',
  dex: 'Dexterity',
  int: 'Intelligence',
} as const;

const missingText = ({ wearable }: MeasuredRow): readonly string[] =>
  wearable === null || wearable.ok
    ? []
    : [
        `needs ${wearable.missing
          .map(({ what, need, have }) => `${WEAR_WORDS[what]} ${String(need)}, not ${String(have)}`)
          .join(' and ')}`,
      ];

// Why PoB moved nothing, in the words that fit every piece of one reason. The whole text of each is in the data.
const stillText = ({ code, text }: Zero): string => {
  if (code === 'slot-gives-nothing') {
    return 'it counts for nothing where it is: off, in the other weapon set, or not of the main skill';
  }
  return code === 'not-read' ? 'PoB does not read it, so what it is worth is not known' : text;
};

/** The pieces that moved no output, their names alone under each reason: with a guide they are many, and all have to fit one answer. */
const stillRows = (rows: readonly Row[]): readonly string[] =>
  [
    ...Map.groupBy(
      rows.flatMap(({ name, zero }) => (zero === null ? [] : [{ name, why: stillText(zero) }])),
      ({ why }) => why,
    ),
  ].map(([why, same]) => `- no output moved, ${why}: ${same.map(({ name }) => name).join('; ')}`);

const movedText = ({ columns, moved }: MeasuredRow): string => {
  const isStill = columns.every(({ from, to }) => valueText(from) === valueText(to));
  return isStill
    ? `as before, other outputs that moved: ${String(moved.length)}`
    : columns.map(endsText).join('; ');
};

// Without the rest of its words a number would read as more than it is: what it does not count, what it needs, what it is a copy of.
const besideText = (row: MeasuredRow, about: readonly string[]): readonly string[] => [
  ...missingText(row),
  ...row.marks,
  ...(row.notRead.length === 0
    ? []
    : [
        `PoB leaves out: ${firstOf(
          row.notRead.map((line) => shortText(line.slice(line.indexOf(': ') + 1).trim())),
          1,
        )}`,
      ]),
  ...about.map((line) => shortText(line, COPY_WORDS_SHOWN)),
];

const pieceText = (row: Row, piece: Piece | undefined): string => {
  const name = row.name.replace(/^Config /u, '');
  if (row.reason !== null) {
    return `- ${name}: ${row.status === 'refused' ? 'refused' : 'not measured'}: ${row.reason.message}`;
  }
  const score = row.score === null ? 'no score' : changeText(row.score);
  const line = [`- ${score}: ${name}: ${movedText(row)}`, ...besideText(row, piece?.about ?? [])];
  const breaks = breaksOf(row).length === 0 ? [] : [breaksText(row)];
  return piece?.from === 'config'
    ? [...line, ...breaks].join('; ')
    : [line.join('; '), ...breaks.map((text) => `   ${text}`)].join('\n');
};

const ALONE = 'The pieces do not add up: each was put on yours alone';

const labelsText = ({ columns }: Row): string => columns.map(({ label }) => label).join('; ');

const columnsText = (rows: readonly Row[]): readonly string[] => {
  const measured = rows.filter(({ columns }) => columns.length > 0);
  const own = measured.find(({ changes }) => !changes.some(isOnHim));
  const his = measured.find(({ changes }) => changes.some(isOnHim));
  const first = own ?? his;
  return [
    ...(first === undefined
      ? []
      : [
          `Each line: the score, the piece, then ${labelsText(first)}, as yours has it and with the piece`,
        ]),
    ...(his === undefined || own === undefined || labelsText(his) === labelsText(own)
      ? []
      : [`Of a piece the Squire wears: then ${labelsText(his)}`]),
  ];
};

// What every piece of a kind was measured with is said once for all of them.
const assumedText = (rows: readonly Row[]): readonly string[] =>
  [
    ...Map.groupBy(
      rows.flatMap(({ assumed }) => [...new Set(assumed)]),
      (text) => text,
    ),
  ].map(([text, same]) => `Measured with, for ${String(same.length)} of them: ${text}`);

const doneText = (pieces: readonly Piece[], rows: readonly Row[]): string =>
  `${String(rows.length)} of ${String(pieces.length)} done`;

/** What each piece is worth, as far as they are done. */
export const pieceRows = (
  { pieces }: Pieces,
  rows: readonly Row[],
  { show, flasksOn }: { readonly show: number; readonly flasksOn: readonly FlaskSwitch[] },
): readonly string[] => {
  if (pieces.length === 0) {
    return ['', 'No item, skill, tree or config value is a piece to measure: none differs'];
  }
  const byName = new Map(pieces.map((piece) => [piece.name, piece]));
  const of = (from: Piece['from']) => ({
    pieces: pieces.filter((piece) => piece.from === from),
    rows: rows.filter(({ name }) => (byName.get(name)?.from ?? 'build') === from),
  });
  const [got, assumed] = [of('build'), of('config')];
  const order = pieceOrder(got.rows);
  const ticks = pieceOrder(assumed.rows).worn;
  const shown = new Set([...order.worn, ...order.notWearable, ...ticks].slice(0, show));
  const textsOf = (list: readonly Row[]): readonly string[] => {
    const here = list.filter((row) => shown.has(row));
    return [
      ...here
        .filter(({ zero }) => zero === null)
        .map((row) => pieceText(row, byName.get(row.name))),
      ...stillRows(here),
    ];
  };
  const apart = textsOf(order.notWearable);
  const left = rows.length - shown.size;
  return [
    ...(got.pieces.length === 0
      ? ['', 'No item, skill group or tree differs, so there is nothing of theirs to take']
      : [
          '',
          `What you can take from theirs, ${doneText(got.pieces, got.rows)}, the biggest first. ${ALONE}`,
          ...columnsText(got.rows),
          ...textsOf(order.worn),
          ...(apart.length === 0
            ? []
            : ['Cannot be worn now, so apart from the others:', ...apart]),
        ]),
    ...(assumed.pieces.length + flasksOn.length === 0
      ? []
      : [
          '',
          `What their config assumes, yours does not, ${doneText(assumed.pieces, assumed.rows)}. These are ticks and typed lines, nothing to buy`,
          ...(got.rows.length === 0 ? columnsText(assumed.rows) : []),
          ...textsOf(ticks),
          ...flasksOn.map(
            ({ name, slot }) => `- not measured: ${plainText(name)} (${slot}) is on there`,
          ),
        ]),
    ...assumedText(rows),
    ...(left === 0
      ? []
      : [`Not shown: ${String(left)} more pieces, \`rows\` of \`run\` shows them`]),
  ];
};

const BEST_SHOWN = 3;

/** The first line of a finished answer: what of the other build is worth most to take (R37a). */
export const bestRows = ({ pieces }: Pieces, rows: readonly Row[]): readonly string[] => {
  const names = new Set(pieces.filter(({ from }) => from === 'build').map(({ name }) => name));
  const { worn } = pieceOrder(rows.filter(({ name }) => names.has(name)));
  const measured = worn.flatMap((row) => (row.reason === null ? [row] : []));
  const ranked = measured.flatMap((row) => (row.score === null ? [] : [{ row, score: row.score }]));
  const broken = (row: MeasuredRow): string =>
    breaksOf(row).length === 0 ? '' : ', it BREAKS something';
  const textOf = ({ row, score }: (typeof ranked)[number]): string =>
    `${row.name}, ${changeText(score)}${broken(row)}`;
  const better = ranked.filter(({ score }) => sizeOf(score) > 0).slice(0, BEST_SHOWN);
  const [closest] = ranked;
  const unscored = measured.find((row) => row.score === null && countedSize(row) > 0);
  return [
    ...(better.length === 0
      ? []
      : [`Worth most to take from theirs, each alone: ${better.map(textOf).join('; ')}`]),
    ...(better.length > 0 || closest === undefined
      ? []
      : [
          `Nothing of theirs with a score is better on yours alone. The closest: ${textOf(closest)}`,
        ]),
    ...(unscored === undefined
      ? []
      : [
          `Without a score, as PoB does not count all of it, the most by what it counts: ${unscored.name}: ${movedText(unscored)}${broken(unscored)}`,
        ]),
  ];
};
