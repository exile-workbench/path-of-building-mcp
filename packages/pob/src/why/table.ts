// The table of one game's formulas (S44 R6, R12): what the engine has to read for an output, the case of PoB that holds at one end, and the answer where there is no formula.
import type { GroupAsk, ReadAsk, ValueAsk } from '../engine/explain-request.ts';
import type { End, Formula, Question } from './formula.ts';
import { explainedGroup, unproven, type Proven } from './proof.ts';

/**
 * What PoB's code branches on, by the id of a `ValueAsk` or a `GroupAsk` of the formula. A value holds as Lua counts it:
 * it is there and not false, a 0 too. A group holds when it gives anything: a flag that is on, a sum that is not 0.
 */
export type When =
  | { readonly value: string; readonly holds: boolean }
  | { readonly value: string; readonly equals: number }
  | { readonly group: string; readonly holds: boolean };

/** A formula for one case of PoB's code: all of `when` is met. Without it the formula is for every case. */
export type TableFormula = Formula & { readonly when?: readonly When[] };

/** The cases of one output in their order, the most special first. */
export type FormulaTable = readonly TableFormula[];

/** An output at one end. */
type Asked = { readonly output: string; readonly end: End };

const casesOf = (table: FormulaTable, output: string): FormulaTable =>
  table.filter(({ outputs }) => outputs.includes(output));

/** Each ask once. An id that names two asks would read the one and calculate the other. */
const onceEach = <Ask extends GroupAsk | ValueAsk>(asks: readonly Ask[]): readonly Ask[] => {
  const known = new Map<string, Ask>();
  for (const ask of asks) {
    const other = known.get(ask.id);
    if (other !== undefined && JSON.stringify(other) !== JSON.stringify(ask)) {
      throw new Error(`two asks of a formula have the id ${ask.id}`);
    }
    known.set(ask.id, ask);
  }
  return [...known.values()];
};

/** What to read for an output, whichever case holds, with PoB's own text of it. */
export const asksFor = (table: FormulaTable, output: string): ReadAsk => {
  const asks = casesOf(table, output).map((formula) => formula.asks);
  return {
    groups: onceEach(asks.flatMap(({ groups }) => groups)),
    values: onceEach(asks.flatMap(({ values }) => values)),
    breakdowns: [...new Set([output, ...asks.flatMap(({ breakdowns }) => breakdowns)])],
  };
};

/** The first of each id stands, the last one's content. */
export const byId = <Ask extends { readonly id: string }>(asks: readonly Ask[]): readonly Ask[] => [
  ...new Map(asks.map((ask) => [ask.id, ask])).values(),
];

/** What to read for all of `outputs`, each ask once, whichever formula of each holds. */
export const asksForAll = (table: FormulaTable, outputs: readonly string[]): ReadAsk => {
  const asks = outputs.map((output) => asksFor(table, output));
  return {
    groups: byId(asks.flatMap(({ groups }) => groups)),
    values: byId(asks.flatMap(({ values }) => values)),
    breakdowns: [...new Set(asks.flatMap(({ breakdowns }) => breakdowns))],
  };
};

/** The formula of the case that holds at this end, null when the table has none. */
export const questionFor = (table: FormulaTable, { output, end }: Asked): Question | null => {
  const isMet = (when: When): boolean => {
    if ('value' in when) {
      const held = end.read.values.get(when.value) ?? false;
      return 'equals' in when ? held === when.equals : (held !== false) === when.holds;
    }
    const group = end.read.groups.find(({ id }) => id === when.group);
    const total = group === undefined || group.failed !== null ? null : group.total;
    return (total !== null && total !== false && total !== 0) === when.holds;
  };
  const formula = casesOf(table, output).find(({ when = [] }) => when.every(isMet));
  return formula === undefined ? null : { formula, end, output };
};

/** What PoB's own window says of an output with no formula (R12). Nothing in it is proven to make the number. */
export const withoutFormula = ({
  output,
  end,
}: Asked): Proven & { readonly pobText: readonly string[] } => {
  const shown = end.read.breakdowns.find(({ name }) => name === output);
  const groups = (shown?.groups ?? []).map((group) => explainedGroup(group, group));
  const pobText = shown?.text ?? [];
  const isEmpty = groups.length === 0 && pobText.length === 0 && (shown?.otherTypes ?? 0) === 0;
  const proof =
    unproven(end.outputs.get(output)) ??
    (isEmpty
      ? ({ kind: 'nothing', why: 'Path of Building has no text and no lines for it' } as const)
      : ({
          kind: 'listed',
          why: { code: 'no-formula', text: `there is no formula for ${output} here` },
          made: null,
        } as const));
  return { proof, settled: null, steps: [], groups, pobText };
};
