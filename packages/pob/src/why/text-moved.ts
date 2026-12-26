// What moved between the two ends as the rows a model reads (S44 R19 to R21): both numbers first, then the lines and the terms with both values.
import { rowText } from '../answers/value.ts';
import { movedText } from '../commands/moved.ts';
import { rowLines } from '../compare/row-text.ts';
import { figureText, isSameValue } from './difference.ts';
import type { Explanation, Moved, MovedLine, MovedTerm, SourceLine } from './explanation.ts';
import { FORMULA_LINES_PRINTED } from './limits.ts';
import { sourceText } from './sources.ts';
import { block, lineNote, lineText } from './text-sources.ts';

/** Both ends of the number. Two labels are two figures, which no difference joins. */
export const movedHead = ({ unit }: Explanation, { labels, before, after }: Moved): string =>
  labels.before === labels.after && isSameValue(before, after)
    ? rowText({
        ...{ name: '', label: labels.after, value: after, unit },
        notes: ['the same before and after'],
      })
    : movedText({
        ...{ name: '', unit, direction: 'worse' },
        before: { label: labels.before, value: before },
        after: { label: labels.after, value: after },
      });

type Groups = Explanation['groups'];

const withValue = ({ line }: MovedLine, value: SourceLine['value']): SourceLine => ({
  ...line,
  value,
});

const movedRow = (groups: Groups, moved: MovedLine): string => {
  const { source, line, before, after } = moved;
  const of = `- ${sourceText(source)}: `;
  if (before === null || after === null) {
    const value = before ?? after;
    return value === null ? of : `${of}${lineText(groups, withValue(moved, value))}`;
  }
  const bare = { ...line, text: null, condition: null, follows: [] };
  const end = (value: SourceLine['value']): string => lineText(groups, { ...bare, value });
  return `${of}from ${end(before)} to ${end(after)}${lineNote(line)}`;
};

const endText = (figure: MovedTerm['before']): string =>
  figure === null ? 'no such term' : figureText(figure);

const termRow = ({ label, ask, before, after }: MovedTerm): string => {
  const next = ask === null ? '' : `, ask \`${ask}\` next`;
  return `- ${label}: from ${endText(before)} to ${endText(after)}${next}`;
};

const NO_LINE =
  'No line of this number came, went or changed size. The terms below carry the whole difference, each comes from somewhere else';
const NOTHING =
  'No line and no term that was read here moved, so where the difference comes from is not known';

/** What a reader would else miss in the lists below. */
const leadRows = (moved: Moved): readonly string[] => {
  const { came, gone, changed, terms, proofs, still, before, after } = moved;
  if (
    isSameValue(before, after) ||
    still !== null ||
    came.length + gone.length + changed.length > 0
  ) {
    return [];
  }
  const isProven = [proofs.before, proofs.after].every(({ kind }) => kind === 'rebuilt');
  return ['', terms.length > 0 && isProven ? NO_LINE : NOTHING];
};

/** The terms the printed formula names first, so many in all: one line moves every step above it. */
const termRows = (terms: readonly MovedTerm[], labels: ReadonlySet<string>): readonly string[] => {
  const [named, others] = [true, false].map((isNamed) =>
    terms.filter(({ label }) => labels.has(label) === isNamed),
  );
  const all = [...(named ?? []), ...(others ?? [])];
  const left = all.length - FORMULA_LINES_PRINTED;
  return [
    ...all.slice(0, FORMULA_LINES_PRINTED).map(termRow),
    ...(left > 0
      ? [`- and ${String(left)} more terms that lie deeper, the data (\`--json\`) holds them`]
      : []),
  ];
};

/** `labels` are those the printed formula names. */
export const movedRows = (
  { groups }: Explanation,
  moved: Moved,
  labels: ReadonlySet<string>,
): readonly string[] => {
  const { came, gone, changed, terms, row } = moved;
  const rowsOf = (lines: readonly MovedLine[]): readonly string[] =>
    lines.map((line) => movedRow(groups, line));
  return [
    ...leadRows(moved),
    ...block('Lines that came', rowsOf(came)),
    ...block('Lines that went', rowsOf(gone)),
    ...block('Lines that changed size', rowsOf(changed)),
    ...block('Terms of the formula that moved', termRows(terms, labels)),
    ...(row === null ? [] : block('What the changes do to the whole build', rowLines(row))),
  ];
};
