// The formula as the rows a model reads (S44 R21): the folded lines in words, the nearest to the number first. The data keeps every step.
import { numberText } from '../answers/value.ts';
import { after as behind } from '../commands/words.ts';
import type { RowNumber } from '../measure/row.ts';
import { figureText } from './difference.ts';
import type { ExplainedStep, ExplainedTerm, Explanation } from './explanation.ts';
import { capOf, foldedLines, isCut, isHeld } from './folded.ts';
import type { FoldedLine, Part } from './folded.ts';
import { FORMULA_LINES_PRINTED } from './limits.ts';
import { block, percentText } from './text-sources.ts';

const JOINS = {
  sum: ' + ',
  product: ' x ',
  quotient: ' / ',
  lowest: ', ',
  highest: ', ',
} as const satisfies Readonly<Record<ExplainedStep['joined'], string>>;

/** The words the least and the most have in common. */
const bothLabel = (least: string, most: string): string => {
  const words = new Set(most.split(' '));
  const shared = least
    .split(' ')
    .filter((word) => words.has(word))
    .join(' ');
  return shared === '' ? `${least} to ${most}` : shared;
};

const figuresText = ({ term, most }: Part): string =>
  most === null ? figureText(term.value) : `${figureText(term.value)} to ${figureText(most.value)}`;
const labelOf = ({ term, most }: Part): string =>
  most === null ? term.label : bothLabel(term.label, most.label);

const shareText = (kind: 'increased' | 'more', { value }: ExplainedTerm): string =>
  typeof value === 'number' ? percentText(kind, (value - 1) * 100) : kind;

/** `lines` names the steps with a line of their own: nobody has to ask for those. */
const partText = (part: Part, lines: ReadonlySet<string>): string => {
  const { term, most } = part;
  const [figures, label] = [figuresText(part), labelOf(part)];
  switch (term.kind) {
    case 'flat':
      return `${figures} flat ${label}`;
    case 'increased':
    case 'more': {
      const shares = [term, ...(most === null ? [] : [most])].map((each) =>
        shareText(term.kind === 'more' ? 'more' : 'increased', each),
      );
      return `${figures} (${shares.join(' to ')} ${label})`;
    }
    case 'fixed':
    case 'cap':
    case 'number': {
      const isTold = most !== null || (term.from === 'lines' && lines.has(term.label));
      const next = term.ask === null || isTold ? '' : `\`${term.ask}\`]`;
      return `${figures} ${label}${behind(' [ask ', next)}`;
    }
  }
};

const shareOf = (value: RowNumber, whole: RowNumber): string => {
  if (typeof value !== 'number' || typeof whole !== 'number') {
    return '';
  }
  const share = Math.round((value / whole) * 100);
  return share === 0 ? 'under 1%' : `${numberText(share)}%`;
};

/** Each part of a sum of amounts with its share of the whole. */
const withShares = (
  { step, most, joined, parts }: FoldedLine,
  lines: ReadonlySet<string>,
): readonly string[] => {
  const values = parts.map(({ term }) => term.value);
  const isShared =
    joined === 'sum' &&
    most === null &&
    parts.length > 1 &&
    parts.every(({ term }) => term.kind === 'number') &&
    values.every((value) => typeof value === 'number' && value > 0);
  return parts.map((part) => {
    const { factors, term } = part;
    const made = factors.map((factor) => partText(factor, lines)).join(JOINS.product);
    const share = isShared ? shareOf(term.value, step.before) : '';
    const beside = [share, made].filter((said) => said !== '').join(', ');
    // What it is made of stands beside it, so nobody has to ask for it.
    const told = made === '' ? lines : new Set([term.label]);
    return [partText(part, told), ...(beside === '' ? [] : [`(${beside})`])].join(' ');
  });
};

const madeText = (line: FoldedLine, lines: ReadonlySet<string>): string => {
  const { joined, alike, most } = line;
  const own = withShares(line, lines);
  if (alike === null) {
    const isPicked = (joined === 'lowest' || joined === 'highest') && own.length > 1;
    const isMiddle = most === null && line.parts.some((part) => part.most !== null);
    return [
      ...(isPicked ? [`the ${joined} of `] : []),
      ...(isMiddle ? ['the middle of '] : []),
      own.join(JOINS[joined]),
    ].join('');
  }
  const { factors, swaps } = alike;
  const listed = (some: readonly Part[]): string =>
    some.map((part) => partText(part, lines)).join(JOINS.product);
  const times = factors.length === 0 ? '' : `${JOINS.product}${listed(factors)}`;
  const { step } = alike.line;
  if (swaps.length === 0) {
    return `${figureText(step.value)} ${step.label}${times}`;
  }
  const said = swaps.map(({ of, now, then }) => {
    const [own, gone] = [listed(now), listed(then)];
    const what = own === '' ? `without ${gone}` : `${own}${behind(' in place of ', gone)}`;
    return [...(of === '' ? [] : [`for ${of}`]), what].join(' ');
  });
  return `made as "${step.label}"${times}, but ${said.join('; ')}`;
};

const lineText = (line: FoldedLine, lines: ReadonlySet<string>): string => {
  const { step, most } = line;
  const { value, before, terms } = step;
  const made = madeText(line, lines);
  if (most !== null) {
    return `- ${bothLabel(step.label, most.label)}: ${figureText(value)} to ${figureText(most.value)} = ${made}`;
  }
  const fixed = terms.find(({ kind }) => kind === 'fixed');
  if (fixed !== undefined) {
    return `- ${step.label}: ${figureText(value)}, fixed by ${fixed.label}. Its lines alone: ${made} = ${figureText(before)}`;
  }
  const cap = capOf(step);
  // With a factor of its own it is made in the same way, but the figures of that line do not make it.
  const isEqual = (line.alike?.swaps.length ?? 0) === 0;
  const isRounded = !isCut(step) && figureText(before) !== figureText(value);
  return [
    `- ${step.label}: ${figureText(value)}${isEqual ? ' =' : ','} ${made}`,
    ...(isRounded ? [`${figureText(before)} before rounding and limits`] : []),
    ...(cap === undefined
      ? []
      : [
          `${isCut(step) ? 'cut at' : 'under'} the cap ${partText({ term: cap, most: null }, lines)}`,
        ]),
  ].join(', ');
};

/** The first ones, and each that a cap or a rule holds: what changes nothing can be folded, what decides cannot. */
const printed = (all: readonly FoldedLine[]): readonly FoldedLine[] => {
  const held = all.filter(({ step }) => isHeld(step)).slice(0, FORMULA_LINES_PRINTED);
  const free = all.filter(({ step }) => !isHeld(step));
  const kept = new Set([...held, ...free.slice(0, FORMULA_LINES_PRINTED - held.length)]);
  return all.filter((line) => kept.has(line));
};

type FormulaText = {
  readonly rows: readonly string[];
  /** The labels that stand in the rows. */
  readonly labels: ReadonlySet<string>;
};

export const formulaText = ({ steps, proof, label }: Explanation): FormulaText => {
  // The first one is the asked number, under the name the answer has for it.
  const named = steps.map((step, at) => (at === 0 ? { ...step, label } : step));
  const lines = printed(foldedLines(named));
  const own = new Set(lines.map(({ step }) => step.label));
  const left = steps.length - lines.length;
  const told = lines.flatMap(({ step, parts, alike }) => [
    ...parts.flatMap(({ term, most, factors }) => [
      ...[term, ...(most === null ? [] : [most])],
      ...factors.map((factor) => factor.term),
    ]),
    ...(alike?.factors ?? []).map(({ term }) => term),
    ...step.terms.filter(({ kind }) => kind === 'cap'),
  ]);
  return {
    rows: block(
      proof.kind === 'rebuilt'
        ? 'The formula, from the number down'
        : 'What the known parts make, which is not proven to be the number',
      [
        ...lines.map((line) => lineText(line, own)),
        ...(left > 0
          ? [
              `- ${String(left)} of ${String(steps.length)} steps are folded: they pass a number on, repeat a line above or lie deeper. The data (\`--json\`) holds them all`,
            ]
          : []),
      ],
    ),
    labels: new Set(told.map((term) => term.label)),
  };
};
