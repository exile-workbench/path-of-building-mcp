// The worth of a source (S44 R17, D-S44-4): which ones are really taken off, and their measured rows in the order of what they move. Never called a part: that one is calculated.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { isMainSquire } from '../answers/damage.ts';
import { HIS_OUTPUT, isHisSlot } from '../answers/squire.ts';
import { ordinal } from '../builds/build-id.ts';
import { itemTitle } from '../compare/breaks.ts';
import type { BuildFacts, Change } from '../engine/protocol.ts';
import type { Measure, MeasureAsk } from '../measure/measure.ts';
import { orderRows } from '../measure/order.ts';
import type { Row, RowNumber } from '../measure/row.ts';
import type { By } from '../measure/score.ts';
import type { Source, Worth } from './explanation.ts';

/** A thing that can be taken off, with the whole change that does it. */
export type Removable = { readonly name: string; readonly change: readonly Change[] };

type Ranked = Pick<Source, 'name' | 'change' | 'part' | 'feeds'>;

// What lifts the number and what holds it down count alike: both answer "why is it what it is".
const sizeOf = (figure: RowNumber): number =>
  typeof figure === 'number' ? Math.abs(figure) : Infinity;

const biggestFirst = <T extends { readonly name: string }>(
  all: readonly T[],
  size: (each: T) => number,
): readonly T[] =>
  all.toSorted((a, b) =>
    size(a) === size(b) ? ordinal(a.name, b.name) : Number(size(a) < size(b)) * 2 - 1,
  );

/**
 * The sources to measure: in turn the biggest part and the one that feeds most, for example the most gem levels. One
 * that does both stands in both lists and is taken once. Where no source has either, the worn items in their order.
 */
export const pickWorth = (
  { sources, worn }: { readonly sources: readonly Ranked[]; readonly worn: readonly Removable[] },
  count: number,
): readonly Removable[] => {
  const parts = biggestFirst(
    sources.filter(({ part }) => part !== null),
    ({ part }) => (part === null ? 0 : sizeOf(part.amount)),
  );
  const feeding = biggestFirst(
    sources.filter(({ feeds }) => feeds.length > 0),
    ({ feeds }) => Math.max(...feeds.map(({ amount }) => Math.abs(amount))),
  );
  if (parts.length === 0 && feeding.length === 0) {
    return worn.slice(0, count);
  }
  const canGo = (each: Ranked): boolean => each.change !== null;
  const [first, second] = [parts.filter(canGo), feeding.filter(canGo)];
  const turns = Array.from({ length: Math.max(first.length, second.length) }, (_, at) => [
    ...first.slice(at, at + 1),
    ...second.slice(at, at + 1),
  ]);
  return [...new Set(turns.flat())]
    .slice(0, count)
    .flatMap(({ name, change }) => (change === null ? [] : [{ name, change }]));
};

/** What the Squire wears counts for his own numbers, and beside the character's while he is the main skill. */
const countedItems = (facts: BuildFacts, output: string): BuildFacts['items'] => {
  const used = facts.items.filter(({ use }) => use === 'on');
  const own = used.filter(({ slot }) => !isHisSlot(slot));
  const his = used.filter(({ slot }) => isHisSlot(slot));
  const isMain = isMainSquire(facts);
  if (output.startsWith(HIS_OUTPUT) || (isMain && output.startsWith('Minion.'))) {
    return [...his, ...own];
  }
  return isMain ? [...own, ...his] : own;
};

/** The worn items that count for `output`, in the order of their slots. One item in several slots is one thing with several changes. */
export const wornItems = (facts: BuildFacts, output: string): readonly Removable[] => {
  const { flasks } = facts;
  const used = countedItems(facts, output);
  return [...new Set(used.map(({ id }) => id))].flatMap((id) => {
    const same = used.filter((item) => item.id === id);
    return same.slice(0, 1).map((item) => ({
      name: itemTitle(item),
      change: same.map(({ slot }): Change =>
        flasks.some((flask) => flask.slot === slot)
          ? { kind: 'flask', slot, on: 'off' }
          : { kind: 'empty', slot },
      ),
    }));
  });
};

/** How far a row moved the asked number, below 0 where it has no such figure. */
const movedBy = (row: Row): number => {
  const asked = row.columns.find(({ weight }) => weight !== 0);
  const relative = asked?.relative ?? null;
  return relative === null ? -1 : sizeOf(relative);
};

/** The biggest difference first, whichever way it goes. What was not measured stands last. Any order of the rows gives one answer. */
export const worthOrder = (rows: readonly Row[]): readonly Worth[] =>
  orderRows(rows)
    .map(({ row }) => row)
    .toSorted((a, b) => {
      const [left, right] = [movedBy(a), movedBy(b)];
      return left === right ? 0 : Number(left < right) * 2 - 1;
    })
    .map((row) => ({ source: row.name, row }));

/** Takes each of `picked` off and measures by the asked output. `ask.onRow` hears the rows as they end. */
export const worthOf = async (
  picked: readonly Removable[],
  measure: Measure,
  ask: Omit<MeasureAsk, 'candidates' | 'guide' | 'by'> & { readonly by: Extract<By, string> },
): Promise<Result<readonly Worth[], Refusal>> => {
  const candidates = picked.map(({ name, change }) => ({ name, changes: change, marks: [] }));
  const measured = await measure({ ...ask, candidates });
  return measured.ok ? { ok: true, value: worthOrder(measured.value.rows) } : measured;
};
