// The answer of `why` as the rows a model reads (S44 R21, R22): the number, what decides it, how far that is proven, then the formula and what feeds it.
import { basisRows } from '../answers/basis.ts';
import type { WithBasis } from '../answers/basis.ts';
import { rowText } from '../answers/value.ts';
import { after as behind } from '../commands/words.ts';
import { handledLines } from '../compare/no-model.ts';
import { figureText, isSameFigure } from './difference.ts';
import type { Explanation, Proof } from './explanation.ts';
import { sourceText } from './sources.ts';
import { formulaText } from './text-formula.ts';
import { movedHead, movedRows } from './text-moved.ts';
import { block, sourceRows, worthRows } from './text-sources.ts';

/** In the form `pageOf` takes: `head` and `foot` stand on every page, so no number is without its basis (T2.1). */
export type WhyText = {
  readonly head: readonly string[];
  readonly rows: readonly string[];
  /** The sources over the limit of R21. They start on a page of their own behind `rows`. */
  readonly rest: readonly string[];
  readonly foot: readonly string[];
};

const fixersOf = ({ sources }: Explanation, group: string): string => {
  const by = sources.filter(({ lines }) => lines.some((line) => line.group === group));
  return by.length === 0 ? 'a rule' : by.map(sourceText).join(' and ');
};

/** R11: what decides the number in place of its lines. Only a proven formula can say it. */
const settledText = (explanation: Explanation): string | null => {
  const { settled, unit, proof } = explanation;
  if (settled === null || proof.kind !== 'rebuilt') {
    return null;
  }
  if (settled.kind === 'fixed') {
    const by = fixersOf(explanation, settled.by);
    return `Fixed at ${figureText(settled.value)}${unit} by ${by}: while that stands, no other line of it gives anything`;
  }
  const [before, cap, above] = [settled.before, settled.cap, settled.above].map(figureText);
  const over = isSameFigure(settled.above, 0)
    ? 'nothing lies above it, and more would give nothing'
    : `${above ?? ''}${unit.replace('%', ' points')} lie above the cap and give nothing`;
  return `At its cap of ${cap ?? ''}${unit}: the lines make ${before ?? ''}${unit}, ${over}`;
};

/** The first line after the number: why it stands still, else what fixes or caps it. */
const decidedBy = (explanation: Explanation): readonly string[] => {
  const still = explanation.moved?.still ?? null;
  const settled = settledText(explanation);
  const isSaid = still?.code === 'fixed' || still?.code === 'at-cap';
  return [
    ...(still === null ? [] : [`Why it stands still: ${still.text}`]),
    ...(settled === null || isSaid ? [] : [settled]),
  ];
};

/** `labels` are those the printed formula names: what it folds away is in the data alone. */
const proofText = (proof: Proof, labels: ReadonlySet<string>): string => {
  switch (proof.kind) {
    case 'rebuilt':
      return `Proven: the formula below makes the number of Path of Building${behind('. Taken as they are, their own makings not opened: ', proof.takenAsIs.filter((label) => labels.has(label)).join(', '))}`;
    case 'listed':
      return `Not proven: ${proof.why.text}. Path of Building's text and lines are below, these lines are not proven to make the number`;
    case 'nothing':
      return `Nothing to show: ${proof.why}`;
  }
};

const proofRows = (
  { proof, moved }: Explanation,
  labels: ReadonlySet<string>,
): readonly string[] => {
  if (moved === null) {
    return [proofText(proof, labels)];
  }
  const { before, after } = moved.proofs;
  if (before.kind === 'rebuilt' && after.kind === 'rebuilt') {
    return ['Proven at both ends: the formula makes both numbers of Path of Building'];
  }
  const [was, is] = [proofText(before, labels), proofText(after, labels)];
  return was === is ? [`Before and after. ${is}`] : [`Before. ${was}`, `After. ${is}`];
};

const offRows = ({ off }: Explanation): readonly string[] =>
  block(
    'There and not counted now',
    off.map(({ of, line, reason }) => `- "${line}" of ${of}: ${reason}`),
  );

/** A line that says nothing of any number, for example "Historic", is named apart: nobody has to look for it. */
const notReadRows = ({
  basis,
  numbers: { notRead },
}: WithBasis<Explanation>): readonly string[] => {
  const handled = handledLines(basis.game);
  const isHarmless = (line: string): boolean => handled.some(({ pattern }) => pattern.test(line));
  const harmless = [...new Set(notRead.map(({ line }) => line).filter(isHarmless))];
  return block(
    'What Path of Building did not read whole. Nobody knows which number it would move',
    [
      ...notRead
        .filter(({ line }) => !isHarmless(line))
        .map(
          ({ of, line, rest }) =>
            `- "${line}" of ${of}, left out: ${rest === line ? 'all of it' : JSON.stringify(rest)}`,
        ),
      ...(harmless.length === 0
        ? []
        : [
            `- no number is wrong without these: ${harmless.map((line) => JSON.stringify(line)).join(', ')}`,
          ]),
    ],
  );
};

// SC11.2: an answer about a move lists what moved, not some 60 lines twice.
const ALL_SOURCES =
  'All that feeds the number, moved or not: the same `why` without `changes` and `against_id`';

/** `notes` stand under what was measured: why there is nothing, or that rows still run. */
export const whyLines = (
  answer: WithBasis<Explanation>,
  { notes = [] }: { readonly notes?: readonly string[] } = {},
): WhyText => {
  const { basis, numbers } = answer;
  const { output, label, value, unit, moved, pobText } = numbers;
  const sources = sourceRows(numbers);
  const formula = formulaText(numbers);
  return {
    head: [
      moved === null
        ? rowText({
            name: output,
            label,
            value,
            unit,
            notes: [`Path of Building calls it ${output}`],
          })
        : movedHead(numbers, moved),
      ...decidedBy(numbers),
      ...proofRows(numbers, formula.labels),
    ],
    rows: [
      ...formula.rows,
      ...(moved === null ? [] : movedRows(numbers, moved, formula.labels)),
      ...worthRows(numbers, notes),
      ...(moved === null ? sources.rows : ['', ALL_SOURCES]),
      ...block(
        "Path of Building's own text of it",
        pobText.map((line) => `- ${line}`),
      ),
      ...(moved === null ? offRows(numbers) : []),
      ...notReadRows(answer),
    ],
    rest: moved === null ? sources.rest : [],
    foot: ['', ...basisRows(basis)],
  };
};
