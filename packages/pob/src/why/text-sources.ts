// The sources of a number as the rows a model reads (S44 R21, D-S44-4): what the formula gives them and what was measured without them stand in two blocks, never in one line.
import { numberText, rowText } from '../answers/value.ts';
import { ordinal } from '../builds/build-id.ts';
import { movedText } from '../commands/moved.ts';
import { after as behind, firstOf } from '../commands/words.ts';
import { rowLines } from '../compare/row-text.ts';
import type { RowNumber } from '../measure/row.ts';
import { figureText, isSameValue } from './difference.ts';
import type {
  ExplainedGroup,
  Explanation,
  FoundSource,
  LineKind,
  Source,
  SourceLine,
  Worth,
} from './explanation.ts';
import { modifierWords } from './item-line.ts';
import { LINES_PRINTED, SOURCES_PRINTED } from './limits.ts';
import { sourceText } from './sources.ts';

/** A block with an empty line before it, nothing when it has no row. */
export const block = (title: string, rows: readonly string[]): readonly string[] =>
  rows.length === 0 ? [] : ['', `${title}:`, ...rows];

const isBelow = (value: RowNumber, limit: number): boolean =>
  typeof value === 'number' ? value < limit : value === 'minus infinite';

const size = (value: RowNumber): string => figureText(value).replace(/^-/u, '');

/** A share in PoB's words: below 0 it is reduced or less. */
export const percentText = (kind: 'increased' | 'more', value: RowNumber): string => {
  const word = kind === 'increased' ? 'reduced' : 'less';
  return `${size(value)}% ${isBelow(value, 0) ? word : kind}`;
};

const valueWords = (kind: LineKind, value: RowNumber | boolean, of: string): string => {
  if (typeof value === 'boolean') {
    return `the rule "${of}"${value ? '' : ', off'}`;
  }
  switch (kind) {
    case 'flat':
      return `${isBelow(value, 0) ? '-' : '+'}${size(value)} flat ${of}`;
    case 'increased':
    case 'more':
      return `${percentText(kind, value)} ${of}`;
    case 'fixed':
      return `fixes ${of} at ${figureText(value)}`;
  }
};

type Groups = Explanation['groups'];

const labelOf = (groups: Groups, { group, modifier }: Pick<SourceLine, 'group' | 'modifier'>) =>
  groups.find(({ id }) => id === group)?.label ?? modifierWords(modifier);

/** The line without its size, for one whose two sizes stand beside it. */
export const lineNote = ({
  text,
  condition,
  follows,
}: Pick<SourceLine, 'text' | 'condition' | 'follows'>): string =>
  [
    behind(': ', text === null ? '' : `"${text}"`),
    behind(', ', follows.join(' and ')),
    behind(', it counts while this holds: ', condition ?? ''),
  ].join('');

export const lineText = (groups: Groups, line: SourceLine): string =>
  `${valueWords(line.kind, line.value, labelOf(groups, line))}${lineNote(line)}`;

const offText = ({ asked, noChange }: FoundSource): string =>
  asked === null
    ? `it cannot be taken off: ${noChange}`
    : `to take it off: ${JSON.stringify(asked)}`;

const linesUnder = (groups: Groups, lines: readonly SourceLine[]): readonly string[] => {
  const left = lines.length - LINES_PRINTED;
  return [
    ...lines.slice(0, LINES_PRINTED).map((line) => `  - ${lineText(groups, line)}`),
    ...(left > 0 ? [`  - and ${String(left)} more lines, the data holds them`] : []),
  ];
};

const sourceRow = (
  head: string,
  source: Source,
  { groups, lines }: { readonly groups: Groups; readonly lines: readonly SourceLine[] },
): string =>
  [
    `- ${sourceText(source)}${behind(': ', head)}`,
    ...linesUnder(groups, lines),
    `  - ${offText(source)}`,
  ].join('\n');

const totalText = ({ kind, label }: ExplainedGroup, lines: readonly SourceLine[]): string => {
  const values = lines.map(({ value }) => value);
  const numbers = values.filter((value) => typeof value === 'number');
  if (kind === 'fixed' || numbers.length < values.length) {
    return `${String(values.length)} of ${kind} ${label}`;
  }
  const total =
    kind === 'more'
      ? (numbers.reduce((all, value) => all * (1 + value / 100), 1) - 1) * 100
      : numbers.reduce((sum, value) => sum + value, 0);
  return valueWords(kind, total, label);
};

type Rows = {
  readonly rows: readonly string[];
  /** The rows the limit keeps out of them, for the pages behind. */
  readonly rest: readonly string[];
};

/** The first ones, then how many are left with the sum of their lines by kind (R21). */
const limited = (
  sources: readonly Source[],
  groups: Groups,
  rowOf: (source: Source) => string,
): Rows => {
  const [shown, left] = [sources.slice(0, SOURCES_PRINTED), sources.slice(SOURCES_PRINTED)];
  const lines = left.flatMap((source) => source.lines);
  const sums = groups.flatMap((group) => {
    const own = lines.filter((line) => line.group === group.id);
    return own.length === 0 ? [] : [totalText(group, own)];
  });
  return {
    rows: [
      ...shown.map(rowOf),
      ...(left.length === 0
        ? []
        : [
            `- left out here, ${String(left.length)} of ${String(sources.length)} sources, on the last pages. Together: ${sums.join('; ')}`,
          ]),
    ],
    rest: left.map(rowOf),
  };
};

const sizeOf = ({ part }: Source): number => {
  const amount = part?.amount ?? 0;
  return typeof amount === 'number' ? Math.abs(amount) : Infinity;
};

const partText = ({ part, noPart }: Source): string => {
  const share =
    typeof part?.relative === 'number'
      ? ` (${numberText(part.relative * 100)}% of the number)`
      : '';
  const amount = part === null ? 'no amount' : `${figureText(part.amount)}${share}`;
  return `${amount} in the formula${behind(', ', noPart ?? '')}`;
};

const byPart = (a: Source, b: Source): number =>
  sizeOf(a) === sizeOf(b) ? ordinal(sourceText(a), sourceText(b)) : sizeOf(b) - sizeOf(a);

const IN_THE_FORMULA =
  'In the formula (calculated: how much less the formula makes without the lines of the thing while all else stays. These amounts overlap and do not add up to the number)';

const feedsText = ({ feeds }: FoundSource): string =>
  feeds
    .map(
      ({ output, amount }) => `${amount < 0 ? '-' : '+'}${numberText(Math.abs(amount))} ${output}`,
    )
    .join(', ');

/** The sources of a proven number: those with lines in the formula, then those that change an output it stands on. */
const provenRows = ({ sources, groups }: Explanation): Rows => {
  const inside = sources.filter(({ part, feeds }) => part !== null || feeds.length === 0);
  const feeding = sources.filter(({ feeds }) => feeds.length > 0);
  const own = limited(inside.toSorted(byPart), groups, (source) =>
    sourceRow(partText(source), source, { groups, lines: source.lines }),
  );
  const other = limited(
    feeding.toSorted((a, b) => ordinal(sourceText(a), sourceText(b))),
    groups,
    (source) => sourceRow(feedsText(source), source, { groups, lines: [] }),
  );
  return {
    rows: [
      ...block(IN_THE_FORMULA, own.rows),
      ...block(
        'Feeds it by another way (how much of the number comes of it, this formula does not say)',
        other.rows,
      ),
    ],
    rest: [
      ...block('The other sources with lines in the formula', own.rest),
      ...block('The other sources that feed it by another way', other.rest),
    ],
  };
};

const groupTitle = ({ kind, label, total }: ExplainedGroup): string => {
  const said =
    total === null || typeof total === 'boolean'
      ? ''
      : `, Path of Building's total is ${figureText(total)}`;
  return `Lines of ${kind} ${label}${said}`;
};

/** The lines of a number no formula makes, by group (R8): no amount is told of any source. */
const listedRows = ({ sources, groups }: Explanation): Rows => {
  const all = groups.map((group) => {
    const held = sources.flatMap((source) => {
      const lines = source.lines.filter((line) => line.group === group.id);
      return lines.length === 0 ? [] : [{ ...source, lines }];
    });
    return {
      title: groupTitle(group),
      ...limited(held, groups, (source) => sourceRow('', source, { groups, lines: source.lines })),
    };
  });
  return {
    rows: all.flatMap(({ title, rows }) => block(title, rows)),
    rest: all.flatMap(({ title, rest }) => block(`${title}, the other sources`, rest)),
  };
};

export const sourceRows = (explanation: Explanation): Rows =>
  explanation.proof.kind === 'rebuilt' ? provenRows(explanation) : listedRows(explanation);

const worthRow = ({ output, unit }: Explanation, { source, row }: Worth): string => {
  const column = row.columns.find(({ stat }) => stat === output) ?? row.columns[0];
  if (column === undefined || row.reason !== null) {
    return `- ${source}: ${rowLines(row).join('. ')}`;
  }
  const { label, from, to } = column;
  const stays = { name: '', label, value: to, unit, notes: ['the same without it'] };
  const figure = { name: '', unit, before: { label, value: from }, after: { label, value: to } };
  const breaks = row.losses.filter((loss) => loss.breaks).map(({ what }) => what);
  return [
    `- ${source}: ${isSameValue(from, to) ? rowText(stays) : movedText({ ...figure, direction: 'worse' })}`,
    ...(breaks.length === 0 ? [] : [`  - taking it off breaks: ${breaks.join('; ')}`]),
    ...(row.notRead.length === 0
      ? []
      : [`  - Path of Building counts this without: ${firstOf(row.notRead, LINES_PRINTED, '; ')}`]),
    ...(row.zero === null ? [] : [`  - no output moved. ${row.zero.text}`]),
  ].join('\n');
};

/** `notes` say why worths are missing, for example that rows still run. */
export const worthRows = (explanation: Explanation, notes: readonly string[]): readonly string[] =>
  block('Measured without it (the thing taken off and the whole build calculated again)', [
    ...explanation.worth.map((worth) => worthRow(explanation, worth)),
    ...notes.map((note) => `- ${note}`),
  ]);
