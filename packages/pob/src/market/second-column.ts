// The second column of `upgrades`: a shown listing with the worn runes and anoint on it, where it has a place for them, and what these cost. It moves no row.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { EquippedItem } from '../engine/protocol.ts';
import type { ItemPart } from '../engine/try-notes.ts';
import type { Candidate } from '../measure/measure.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import { anointPrice } from './price/anoint.ts';
import { wornItems } from './price/build-items.ts';
import { priceByName, type NameDeps } from './price/by-name.ts';
import type { ItemPrice } from './types.ts';
import type { PartPrice, SecondColumn } from './upgrade-types.ts';

/** A shown row with what is worn in its slot now. */
export type ShownRow = {
  /** Its place in the answer. */
  readonly key: string;
  readonly row: MeasuredRow;
  readonly worn: EquippedItem | null;
};

type ItemCandidate = Pick<MeasuredRow, 'name' | 'changes' | 'marks'>;

/** What goes over from the worn item, or stays with it. */
type Parts = {
  readonly lines: readonly ItemPart[];
  readonly runes: readonly { readonly name: string; readonly copies: number }[];
};

type PartPrices = (worn: EquippedItem, moved: Parts) => Promise<readonly PartPrice[]>;

type SecondAsk = {
  readonly shown: readonly ShownRow[];
  /** One row for each candidate, in their order. */
  readonly measure: (
    candidates: readonly Candidate[],
  ) => Promise<Result<{ readonly rows: readonly Row[] }, Refusal>>;
  readonly prices: PartPrices;
};

const runesOf = (worn: EquippedItem): Parts['runes'] =>
  wornItems([worn]).flatMap(({ runes }) => runes);

/** Whether a worn item has a rune or an anoint to hand over. */
export const carriesParts = (worn: EquippedItem | null): boolean =>
  worn !== null &&
  wornItems([worn]).some(({ runes, anoints }) => runes.length > 0 || anoints.length > 0);

/** An implicit stays with its item: nobody moves it. A rune goes by its name, its line is the sum of the equal ones. */
const anointsIn = (parts: readonly ItemPart[]): readonly ItemPart[] =>
  parts.filter(({ kind }) => kind === 'anoint');

/** What of the worn item went over to the one with `carry`, and what it had no place for. */
const partsOf = (
  worn: EquippedItem,
  { carried, leftBehind }: MeasuredRow,
): { readonly moved: Parts; readonly stayed: Parts } => {
  const wentOver = (name: string): number =>
    carried.filter(({ kind, text }) => kind === 'rune' && text === name).length;
  const runes = runesOf(worn).map(({ name, copies }) => {
    const went = wentOver(name);
    return { name, went, stays: copies - went };
  });
  return {
    moved: {
      lines: anointsIn(carried),
      runes: runes.flatMap(({ name, went }) => (went > 0 ? [{ name, copies: went }] : [])),
    },
    stayed: {
      lines: anointsIn(leftBehind),
      runes: runes.flatMap(({ name, stays }) => (stays > 0 ? [{ name, copies: stays }] : [])),
    },
  };
};

/** The parts in words, a rune with how many of the worn ones it is. */
const toldParts = (worn: EquippedItem, { lines, runes }: Parts): readonly ItemPart[] => {
  const all = new Map(runesOf(worn).map(({ name, copies }) => [name, copies]));
  return [
    ...lines,
    ...runes.map(({ name, copies }): ItemPart => {
      const of = all.get(name) ?? copies;
      return { kind: 'rune', text: of === 1 ? name : `${String(copies)} of ${String(of)} ${name}` };
    }),
  ];
};

/** The same with the runes and the anoint of what is worn now on each of its items. */
export const withParts = ({ name, changes, marks }: ItemCandidate): Candidate => ({
  name,
  changes: changes.map((change) =>
    change.kind === 'item' ? { ...change, carry: ['anoint', 'runes'] } : change,
  ),
  marks,
});

const secondOf = async (
  { worn }: ShownRow,
  second: Row | undefined,
  prices: PartPrices,
): Promise<SecondColumn> => {
  if (second === undefined || second.reason !== null) {
    return { kind: 'not-measured', why: second?.reason.message ?? 'no row came back' };
  }
  if (worn === null || second.carried.every(({ kind }) => kind === 'implicit')) {
    return { kind: 'nothing-moves' };
  }
  const { moved, stayed } = partsOf(worn, second);
  return {
    ...{ kind: 'measured', row: second },
    ...{ moved: toldParts(worn, moved), stayed: toldParts(worn, stayed) },
    prices: await prices(worn, moved),
  };
};

/** The second column of each shown row, by its key. */
export const secondColumn = async ({
  shown,
  measure,
  prices,
}: SecondAsk): Promise<ReadonlyMap<string, SecondColumn>> => {
  const bare = shown.filter(({ worn }) => carriesParts(worn));
  const answer: Awaited<ReturnType<SecondAsk['measure']>> =
    bare.length === 0
      ? { ok: true, value: { rows: [] } }
      : await measure(bare.map(({ key, row }) => withParts({ ...row, name: key })));
  const columns = new Map<string, SecondColumn>(
    shown.map(({ key }) => [key, { kind: 'nothing-moves' }]),
  );
  for (const [i, each] of bare.entries()) {
    columns.set(
      each.key,
      answer.ok
        ? await secondOf(each, answer.value.rows[i], prices)
        : { kind: 'not-measured', why: answer.error.message },
    );
  }
  return columns;
};

type PriceParts = {
  readonly desk: NameDeps;
  readonly recipeOf: (worn: EquippedItem) => Promise<Result<readonly string[] | null, Refusal>>;
  readonly signal: AbortSignal;
};

const priceOfAnoint = async (
  worn: EquippedItem,
  { desk, recipeOf, signal }: PriceParts,
): Promise<ItemPrice> => {
  const recipe = await recipeOf(worn);
  return recipe.ok
    ? await anointPrice(recipe.value, desk, signal)
    : {
        kind: 'not-priced',
        code: 'recipe-unknown',
        text: `price of the anoint unknown: ${recipe.error.message}`,
      };
};

/** The poe.ninja prices of the runes and the anoint that went over. No search is sent. */
export const partPrices =
  (parts: PriceParts): PartPrices =>
  async (worn, { lines, runes }) => {
    const { desk, signal } = parts;
    const asks = runes.map(({ name }) => ({ key: name, kind: 'good', name }) as const);
    const found = await priceByName(asks, desk, signal);
    return [
      ...runes.flatMap(({ name, copies }): readonly PartPrice[] => {
        const price = found.get(name);
        const what = copies === 1 ? name : `${name}, each of ${String(copies)}`;
        return price === undefined ? [] : [{ what, price }];
      }),
      ...(lines.length > 0
        ? [{ what: 'the anoint', price: await priceOfAnoint(worn, parts) }]
        : []),
    ];
  };
