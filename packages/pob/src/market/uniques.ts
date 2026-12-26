// PoB's own uniques of a slot (S42 R17): priced by name, measured under the cap, and the two best that beat the worn item, which alone are looked up on the market.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { EquippedItem, ListRow } from '../engine/protocol.ts';
import type { Candidate } from '../measure/measure.ts';
import { orderRows } from '../measure/order.ts';
import type { Row } from '../measure/row.ts';
import { itemLines } from '../same/item-lines.ts';
import { mustUniqueQueryOf, uniqueQueryOf } from './plan/query.ts';
import type { MarketCaller, MarketRefusal } from './port.ts';
import { priceByName, type NameDeps } from './price/by-name.ts';
import { namesRead } from './price/names.ts';
import type { ItemPrice, KnownPrice, LookId, SlotPlan } from './types.ts';
import type { LookAsk } from './waits.ts';

/** S41's `measure` with the build, the score and the run filled in: one control row and one row for each candidate. */
export type MeasureRows = (
  candidates: readonly Candidate[],
  signal: AbortSignal,
) => Promise<Result<{ readonly rows: readonly Row[] }, Refusal>>;

/** A row of PoB's list `uniques` that can be measured. Its name is PoB's "name, base". */
type Entry = Extract<ListRow, { readonly changes: unknown }>;

/** A unique in the game's own words, with its poe.ninja price. */
type PricedUnique = {
  readonly name: string;
  readonly base: string;
  readonly price: ItemPrice;
  /** Its lines differ from copy to copy, and its price by name is that of any copy (R33). */
  readonly linesVary: boolean;
};

/** The price of each entry, by the entry's name. */
export type UniquePrices = (
  entries: readonly Entry[],
  signal: AbortSignal,
) => Promise<ReadonlyMap<string, PricedUnique>>;

type MeasuredUnique = Pick<PricedUnique, 'name' | 'base'> & {
  /** Its `source` holds poe.ninja's count of listings. */
  readonly price: KnownPrice;
  readonly row: Row;
};

export type BestUniques = {
  /** At most two, the best first: what is looked up. None with a must line: they need not have it. */
  readonly best: readonly MeasuredUnique[];
  /** Every measured one in the order of S41 R21. */
  readonly measured: readonly MeasuredUnique[];
  /** `offered` is PoB's whole list. The next three are the parts of it that were not measured. */
  readonly counts: Readonly<
    Record<'offered' | 'refused' | 'noPrice' | 'aboveCap' | 'beatWorn', number>
  >;
  /** How many of the list can have every must line, in some variant of theirs. 0 with no must line. */
  readonly carriers: number;
  /** The must lines that none of the list has. */
  readonly onNone: readonly string[];
  /** With no must line: those whose worth is in lines that differ from copy to copy, and that are not better as PoB writes them. */
  readonly byLines: readonly string[];
  /** The door's refusal when there are no prices at all. */
  readonly pricesRefused: MarketRefusal | null;
};

const LOOKED_UP = 2;

const SEPARATOR = ', ';
/** A name can hold a comma, a base holds none. */
const nameAndBase = (entry: string): Pick<PricedUnique, 'name' | 'base'> => {
  const at = entry.lastIndexOf(SEPARATOR);
  return at < 0
    ? { name: entry, base: '' }
    : { name: entry.slice(0, at), base: entry.slice(at + SEPARATOR.length) };
};

/** The item a price by name is asked for. Its lines stay out: the text of PoB's list holds those of every variant. */
const plainUnique = ({ name, changes }: Entry): EquippedItem => {
  const [change] = changes;
  return {
    ...nameAndBase(name),
    ...{ id: name, text: '', rarity: 'UNIQUE', type: '', subType: null, tags: [], lines: [] },
    ...{ itemLevel: null, quality: null, sockets: [], jewelSockets: 0, states: [] },
    ...{ influences: [], requires: { level: 0, str: 0, dex: 0, int: 0 }, weapon: null },
    ...{ slot: change?.kind === 'item' ? change.slot : '', use: 'on', useCause: null },
  };
};

/** The prices by one pass over poe.ninja's table, with the names the trade site knows. No search is sent. */
export const uniquePrices =
  (deps: NameDeps): UniquePrices =>
  async (entries, signal) => {
    const { port, caller } = deps;
    const asks = entries.map(
      (entry) => ({ kind: 'unique', key: entry.name, item: plainUnique(entry) }) as const,
    );
    const prices = await priceByName(asks, deps, signal);
    const { called } = await namesRead(port, caller.game, signal);
    return new Map(
      asks.flatMap(({ key, item }) => {
        const price = prices.get(key);
        const { name, linesVary } = called(item.name, ['unique']);
        const base = called(item.base, ['item']).name;
        // PoE1's door picks the price by the item's own text.
        const varies = caller.game === 'poe2' && linesVary === true;
        return price === undefined
          ? []
          : [[key, { name, base, price, linesVary: varies }] as const];
      }),
    );
  };

/** One wording for a line and its plural: `+1 Charm Slot`, `+2 Charm Slots`. */
const singular = (shape: string): string => shape.toLowerCase().replaceAll(/s\b/gu, '');

/** The lines as shapes: a line of another roll is the same one. PoB's text of a unique holds the lines of all its variants. */
const shapesOf = (text: string, game: Game): readonly string[] =>
  itemLines(game, text).flatMap(({ kind, shape }) => (kind === 'line' ? [singular(shape)] : []));

/** The text at both ends of its ranges: `(-15-15)% reduced` is `increased` at one of them. */
const atBothEnds = (text: string): readonly string[] =>
  ['{range:0}', '{range:1}'].map((roll) =>
    text
      .replaceAll(/\{range:[^{}]*\}/gu, '')
      .replaceAll(/^.*\(-?[\d.]+--?[\d.]+\)/gmu, `${roll}$&`),
  );

/** Which must lines the uniques of the list can have. */
const mustAmong = (
  entries: readonly Entry[],
  must: readonly string[],
  game: Game,
): Pick<BestUniques, 'carriers' | 'onNone'> => {
  if (must.length === 0) {
    return { carriers: 0, onNone: [] };
  }
  const has = entries.map(({ changes: [change] }) => {
    const texts = change?.kind === 'item' ? atBothEnds(change.text) : [];
    const shapes = new Set(texts.flatMap((text) => shapesOf(text, game)));
    return must.filter((line) =>
      shapesOf(`Rarity: UNIQUE\n-\n-\nImplicits: 0\n${line}`, game).every((s) => shapes.has(s)),
    );
  });
  return {
    carriers: has.filter((lines) => lines.length === must.length).length,
    onNone: must.filter((line) => !has.some((lines) => lines.includes(line))),
  };
};

type Known = Omit<MeasuredUnique, 'row'> & { readonly entry: Entry };

const knownOnly = (
  entries: readonly Entry[],
  prices: ReadonlyMap<string, PricedUnique>,
): readonly Known[] =>
  entries.flatMap((entry) => {
    const found = prices.get(entry.name);
    return found?.price.kind === 'priced'
      ? [{ entry, name: found.name, base: found.base, price: found.price }]
      : [];
  });

const refusalIn = (prices: ReadonlyMap<string, PricedUnique>): MarketRefusal | null =>
  [...prices.values()].flatMap(({ price }) => ('refusal' in price ? [price.refusal] : [])).at(0) ??
  null;

/** It gains, and its search can find it: the query asks for what the character can wear, unless the caller said later. */
const beatsWorn = (
  { status, score, wearable }: Row,
  { limits }: Pick<SlotPlan, 'limits'>,
): boolean =>
  status === 'measured' &&
  (score === 'infinite' || (typeof score === 'number' && score > 0)) &&
  (limits.kind === 'later' || wearable?.ok !== false);

type UniquesAsk = {
  /** PoB's list `uniques` of the slot. */
  readonly entries: readonly ListRow[];
  readonly prices: UniquePrices;
  readonly measure: MeasureRows;
  readonly plan: Pick<SlotPlan, 'row' | 'cap' | 'limits'>;
  /** As asked. */
  readonly must: readonly string[];
};

export const bestUniques = async (
  { entries, prices, measure, plan, must }: UniquesAsk,
  signal: AbortSignal,
): Promise<Result<BestUniques, Refusal>> => {
  const whole = entries.flatMap((entry) => ('refused' in entry ? [] : [entry]));
  const priced = await prices(whole, signal);
  const known = knownOnly(whole, priced);
  const { cap } = plan;
  const within = known.filter(({ price }) => cap === null || price.divine <= cap.divine);
  const candidates = within.map(({ entry }) => entry);
  const answer: Awaited<ReturnType<MeasureRows>> =
    within.length === 0 ? { ok: true, value: { rows: [] } } : await measure(candidates, signal);
  if (!answer.ok) {
    return answer;
  }
  const { rows } = answer.value;
  const uniqueOf = new Map(rows.map((row, i) => [row, within[i]]));
  const measured = orderRows(rows).flatMap(({ row }): readonly MeasuredUnique[] => {
    const of = uniqueOf.get(row);
    return of === undefined ? [] : [{ name: of.name, base: of.base, price: of.price, row }];
  });
  const beating = measured.filter(({ row }) => beatsWorn(row, plan));
  const better = new Set(beating.map(({ name }) => name));
  const varying = [...priced.values()].flatMap(({ name, linesVary }) =>
    linesVary && !better.has(name) ? [name] : [],
  );
  return {
    ok: true,
    value: {
      best: must.length === 0 ? beating.slice(0, LOOKED_UP) : [],
      measured,
      ...mustAmong(whole, must, plan.row.game),
      byLines: must.length === 0 ? [...new Set(varying)] : [],
      counts: {
        offered: entries.length,
        refused: entries.length - whole.length,
        noPrice: whole.length - known.length,
        aboveCap: known.length - within.length,
        beatWorn: beating.length,
      },
      pricesRefused: refusalIn(priced),
    },
  };
};

/** The one search for every unique that has the must lines. */
export const mustUniqueLookAsk = ({
  plan,
  caller,
}: {
  readonly plan: Pick<SlotPlan, 'row' | 'must' | 'cap' | 'limits'>;
  readonly caller: MarketCaller;
}): LookAsk => ({ ...caller, look: 'must-unique', query: mustUniqueQueryOf(plan) });

/** The look-up of one of the two: one search by name and base, the cheapest first. */
export const uniqueLookAsk = (
  { name, base }: Pick<PricedUnique, 'name' | 'base'>,
  look: Extract<LookId, 'unique-1' | 'unique-2'>,
  {
    plan,
    caller,
  }: { readonly plan: Pick<SlotPlan, 'cap' | 'limits'>; readonly caller: MarketCaller },
): LookAsk => ({ ...caller, look, query: uniqueQueryOf(plan, { name, base }) });
