// An explanation put together from what the engine read: the figure that was asked, what its formula or PoB's window says of it, and what moved it between two ends.
import type { Game } from '@exile-workbench/contracts';
import { damageRows } from '../answers/damage.ts';
import { headlineOf } from '../answers/headline.ts';
import { isMeanOfBoth, valueOf, type AnswerRow } from '../answers/value.ts';
import { bareLabel } from '../commands/moved.ts';
import { askedOutput } from '../commands/stats.ts';
import type { ReadAsk, ReadGroup, ReadValues } from '../engine/explain-request.ts';
import type { Measurement } from '../engine/protocol.ts';
import type { Row } from '../measure/row.ts';
import { differenceOf } from './difference.ts';
import type { WhyEnd } from './difference.ts';
import type { Explanation, Moved, SourcePart, SourceWithLines } from './explanation.ts';
import type { Formula, Question } from './formula.ts';
import { offLines } from './no-effect.ts';
import { partsOf } from './parts.ts';
import { proofOf, silentSteps } from './proof.ts';
import type { Proven } from './proof.ts';
import { sourcesOf } from './sources.ts';
import { stillOf } from './still.ts';
import type { Made } from './still.ts';
import { asksForAll, byId, questionFor, withoutFormula } from './table.ts';
import type { FormulaTable } from './table.ts';
import type { SourceFacts } from './taken-off.ts';

/** The word for the figure `stats` prints first. */
export const DAMAGE = 'damage';
/** Where `damageRows` finds that figure. Which of the two it is only the read build knows, so both are read at once. */
const DAMAGE_OUTPUTS = ['Minion.CombinedDPS', 'CombinedDPS'] as const;

/** What the engine has to read for the asked output, whichever formula holds. */
export const readAskOf = (table: FormulaTable, asked: string): ReadAsk =>
  asksForAll(table, asked === DAMAGE ? DAMAGE_OUTPUTS : [asked]);

export type Figure = Pick<AnswerRow, 'name' | 'label' | 'value' | 'unit'>;

const shownFigure = (asked: string, game: Game, { outputs, facts }: Measurement): Figure | null => {
  if (asked === DAMAGE) {
    const [row] = damageRows(outputs, facts);
    return facts.mainSkill === null ? null : (row ?? null);
  }
  const measured = { outputs, facts };
  const shown = { measured, headline: headlineOf(game, outputs, facts) };
  const found = askedOutput(asked, shown, () => null);
  if ('closest' in found) {
    return null;
  }
  const { row } = found;
  const label = bareLabel(row.label);
  if (label === '') {
    return { ...row, label: asked };
  }
  return { ...row, label: label.startsWith('of ') ? `${asked} ${label}` : label };
};

/** The asked figure with the value and the label of `stats`, one weapon's where both hit: that is what PoB's own parts make. Null = PoB computes none in this state. */
export const figureOf = (asked: string, game: Game, state: Measurement): Figure | null => {
  const figure = shownFigure(asked, game, state);
  return figure !== null &&
    isMeanOfBoth(state.outputs, figure.name) &&
    figure.name.endsWith('CombinedDPS')
    ? {
        ...figure,
        label: `${figure.label} by one weapon, the mean of the two: one use deals both`,
        value: valueOf(state.outputs.get(figure.name)),
      }
    : figure;
};

/** One end with all that an explanation of it holds. */
export type ExplainedEnd = WhyEnd &
  Pick<Explanation, 'output' | 'unit' | 'groups' | 'pobText'> & {
    /** One a source, in their order. */
    readonly parts: readonly SourcePart[];
  };

/** A state as the engine read it. */
export type Reading = Measurement & { readonly read: ReadValues };

export type About = Pick<SourceFacts, 'options'> & { readonly table: FormulaTable };

type Told = Proven &
  Pick<Explanation, 'pobText'> &
  Pick<WhyEnd, 'silent'> & {
    readonly read: readonly ReadGroup[];
    readonly feeding: Formula['feeds'];
    readonly partsFor: (sources: readonly SourceWithLines[]) => readonly SourcePart[];
  };

const shownBy = ({ read }: Reading, output: string): ReadValues['breakdowns'][number] | undefined =>
  read.breakdowns.find(({ name }) => name === output);

const byFormula = (question: Question, reading: Reading): Told => {
  const proven = proofOf(question);
  const own = new Set(proven.groups.map(({ id }) => id));
  return {
    ...proven,
    pobText: proven.proof.kind === 'rebuilt' ? [] : (shownBy(reading, question.output)?.text ?? []),
    // The other groups belong to a case of PoB that does not hold here.
    read: reading.read.groups.filter(({ id }) => own.has(id)),
    silent: proven.proof.kind === 'rebuilt' ? silentSteps(question) : [],
    feeding: question.formula.feeds,
    partsFor: (sources) => partsOf(question, sources),
  };
};

const toldOf = (output: string, reading: Reading, table: FormulaTable): Told => {
  const question = questionFor(table, { output, end: reading });
  return question === null
    ? {
        ...withoutFormula({ output, end: reading }),
        read: shownBy(reading, output)?.groups ?? [],
        ...{ feeding: [], silent: [] },
        partsFor: (sources) =>
          sources.map(() => ({ part: null, noPart: 'there is no formula for this number here' })),
      }
    : byFormula(question, reading);
};

export const endOf = (
  { name: output, label, value, unit }: Figure,
  reading: Reading,
  { table, options }: About,
): ExplainedEnd => {
  const { outputs, facts } = reading;
  const told = toldOf(output, reading, table);
  const { proof, settled, steps, groups, pobText, feeding, silent } = told;
  const read = { groups: told.read, notRead: reading.read.notRead };
  const about = { facts, options };
  const sources = sourcesOf(read, { ...about, feeding });
  return {
    ...{ output, label, value, unit, outputs, facts, read },
    ...{ proof, settled, steps, silent, groups, pobText, sources },
    parts: told.partsFor(sources),
    off: offLines(read, about),
  };
};

export type ExplainedEnds = { readonly before: ExplainedEnd; readonly after: ExplainedEnd };

/** `made` = the changes that lead from one end to the other, null = the other end is another build. */
const movedBetween = (
  game: Game,
  ends: ExplainedEnds,
  made: (Made & { readonly row: Row | null }) | null,
): Moved => {
  const { before, after } = ends;
  return {
    labels: { before: before.label, after: after.label },
    proofs: { before: before.proof, after: after.proof },
    ...{ before: before.value, after: after.value },
    ...differenceOf(before, after),
    still: stillOf(game, ends, made),
    row: made?.row ?? null,
  };
};

/** The explanation of one end as plain data, with no worth yet. */
export const explanationOf = (end: ExplainedEnd): Explanation => {
  const { output, label, unit, value, proof, settled, steps, groups, pobText, read } = end;
  return {
    ...{ output, label, unit, value, proof, settled, steps, groups, pobText },
    sources: end.sources.map(({ source }, at) => {
      const part = end.parts[at];
      if (part === undefined) {
        throw new Error(`no part was told of ${source.name}`);
      }
      return { ...source, ...part };
    }),
    off: end.off.map(({ of, line, reason }) => ({ of, line, reason })),
    ...{ notRead: read.notRead, worth: [], moved: null },
  };
};

/** The explanation of the later end with what moved it. */
export const movedExplanation = (
  game: Game,
  ends: ExplainedEnds,
  made: Parameters<typeof movedBetween>[2],
): Explanation => ({
  ...explanationOf(ends.after),
  // A line that went can stand in a group only the first end has.
  groups: byId([...ends.before.groups, ...ends.after.groups]),
  moved: movedBetween(game, ends, made),
});
