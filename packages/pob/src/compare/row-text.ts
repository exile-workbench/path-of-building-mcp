// One row as the lines a model reads (S41 R13, R14, AC7): what breaks, what is lost, what is gained, why nothing moved, and what stands outside all of it.
import { valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import { movedText } from '../commands/moved.ts';
import { after as behind, firstOf, listOf } from '../commands/words.ts';
import type { Gain, Loss, MeasuredRow, Row, UnmeasuredRow } from '../measure/row.ts';
import { isShown } from './difference.ts';

type Ends = Pick<Loss, 'what' | 'from' | 'to'>;

/** Both ends and the difference (T2.2). `what` with "(%)" in it is a figure in percent. */
const endsText = ({ what, from, to }: Ends): string => {
  if (from === null) {
    return `${what}${behind(': now ', to === null ? '' : valueText(to))}`;
  }
  if (to === null) {
    return `${what}: ${valueText(from)}, gone`;
  }
  if (valueText(from) === valueText(to)) {
    return `${what}: ${valueText(to)} before and after`;
  }
  const label = what.replace(' (%)', '');
  const direction = what.includes('do not compare') ? 'not comparable' : 'worse';
  return movedText({
    name: '',
    unit: label === what ? '' : '%',
    before: { label, value: from },
    after: { label, value: to },
    direction,
  });
};

const gainText = ({ condition, ...ends }: Gain): string => {
  if (condition === null) {
    return endsText(ends);
  }
  const counted = condition.countsNow
    ? 'the config counts that as true'
    : 'the config does not count that, so it has no part in this number';
  return `${endsText(ends)}. Behind a condition: ${condition.text}; ${counted}`;
};

const section = (title: string, lines: readonly string[]): readonly string[] =>
  lines.length === 0 ? [] : [`${title}:`, ...lines.map((line) => `- ${line}`)];

const WEAR_WORDS = {
  level: 'level',
  str: 'Strength',
  dex: 'Dexterity',
  int: 'Intelligence',
} as const;

const wearLines = ({ wearable }: MeasuredRow): readonly string[] =>
  wearable === null || wearable.ok
    ? []
    : [
        `Cannot be worn now: ${wearable.missing
          .map(
            ({ what, need, have }) =>
              `${WEAR_WORDS[what]} ${String(need)} needed, ${String(have)} there`,
          )
          .join('; ')}`,
      ];

const NAMES_SHOWN = 60;

/** The outputs that moved and stand in no loss and no gain. */
const others = ({ moved, losses, gains }: MeasuredRow): readonly string[] => {
  const said = new Set([...losses, ...gains].map(({ from, to }) => JSON.stringify([from, to])));
  const isSaid = (from: AnswerValue, to: AnswerValue): boolean =>
    said.has(JSON.stringify([from, to]));
  return moved
    .filter(({ name, from, to }) => !(isShown(name) && isSaid(from, to)))
    .map(({ name }) => name);
};

const restLines = (row: MeasuredRow): readonly string[] => {
  const names = others(row);
  if (names.length === 0 || row.zero !== null) {
    return [];
  }
  const count = `${String(names.length)}: ${firstOf(names, NAMES_SHOWN)}`;
  return row.losses.length + row.gains.length === 0
    ? [`No shown figure moved. It is no zero, other outputs moved, ${count}`]
    : [`Other outputs that moved, ${count}`];
};

const pathLines = ({ path, points, pointsSpare }: MeasuredRow): readonly string[] =>
  path === null
    ? []
    : [
        `Passives taken, ${String(points)} points: ${listOf(path.map(({ name }) => name))}. ${
          pointsSpare < 0
            ? `${String(-pointsSpare)} more than the character has`
            : `${String(pointsSpare)} left to spend`
        }`,
      ];

const measuredLines = (row: MeasuredRow): readonly string[] => {
  const { losses, gains, zero, notRead, assumed, marks } = row;
  const of = (wanted: (loss: Loss) => boolean): readonly string[] =>
    losses.filter(wanted).map(endsText);
  const breaks = of((loss) => loss.breaks);
  const isZero = zero !== null;
  return [
    `${row.name}: ${row.status === 'measured' ? 'measured' : 'not modelled, it has no rank'}`,
    ...section('PoB counts this without', notRead),
    ...wearLines(row),
    ...(breaks.length > 0 || isZero
      ? section('Breaks', breaks)
      : ['Breaks: nothing that PoB checks']),
    ...section(
      'Gone with the old item',
      of((loss) => loss.kind === 'carried'),
    ),
    ...section(
      'Worse',
      of((loss) => loss.kind === 'output'),
    ),
    ...section('Better', gains.map(gainText)),
    ...(isZero
      ? [
          `${row.moved.length === 0 ? 'No output moved' : 'No number of the build moved'}. ${zero.text}`,
        ]
      : []),
    ...restLines(row),
    ...section('Measured with', assumed),
    ...pathLines(row),
    ...(marks.length === 0 ? [] : [`Marks: ${marks.join(', ')}`]),
  ];
};

const unmeasuredLines = ({ name, status, reason }: UnmeasuredRow): readonly string[] => [
  `${name}: ${status === 'refused' ? 'refused' : 'not measured'}, ${reason.message} (${reason.code})${behind('. ', reason.hint ?? '')}`,
];

/** A row for the text of `try` and `change`. The caller cuts it to size between lines (T1.5). */
export const rowLines = (row: Row): readonly string[] => {
  switch (row.status) {
    case 'measured':
    case 'not-modelled':
      return measuredLines(row);
    case 'refused':
    case 'not-measured':
      return unmeasuredLines(row);
  }
};
