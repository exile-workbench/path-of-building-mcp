// The price of a whole build: names first at no search, then one search after another, and three lines that cover every item and gem it holds.
import type { Game, Spend } from '@exile-workbench/contracts';
import { firstOf } from '../../commands/words.ts';
import { numberText } from '../../answers/value.ts';
import type { EquippedItem, SkillGroup } from '../../engine/protocol.ts';
import {
  SPEND_LIMITS,
  type CorruptedCopies,
  type ItemPrice,
  type KnownPrice,
  type NotPriced,
} from '../types.ts';
import { CORRUPTED_RULE, priceText } from './answer.ts';
import {
  buildGems,
  gemAsks,
  gemPrice,
  itemAsks,
  namedItemPrice,
  wornItems,
  type BuildGem,
  type WornItem,
} from './build-items.ts';
import type { NamedAsk } from './by-name.ts';
import { withCorrupted } from './corrupted-copies.ts';

type BuildPriceAsk = {
  readonly game: Game;
  /** The items of the active item set. */
  readonly items: readonly EquippedItem[];
  /** The groups of the active skill set. */
  readonly gems: readonly SkillGroup[];
  /** The words of an anoint's recipe by its notable. One that is not in it has no known recipe. */
  readonly recipes: ReadonlyMap<string, readonly string[]>;
  readonly byName: (
    asks: readonly NamedAsk[],
    signal: AbortSignal,
  ) => Promise<ReadonlyMap<string, ItemPrice>>;
  readonly one: (item: EquippedItem, signal: AbortSignal) => Promise<ItemPrice>;
  /** What corrupted copies of a unique ask, for one search. */
  readonly corrupted: (item: EquippedItem, signal: AbortSignal) => Promise<CorruptedCopies>;
  readonly anoint: (recipe: readonly string[] | null, signal: AbortSignal) => Promise<ItemPrice>;
  /** What the command paid so far. */
  readonly spend: () => Spend;
  /** Told the step the run stands at. */
  readonly report: (step: string) => void;
  /** Told after the names and after each search: what is priced by then. */
  readonly ready: (soFar: BuildPrice) => void;
  /** Aborted = the run ends with what it has. It never rejects for it. */
  readonly signal: AbortSignal;
};

export type BuildPart = {
  readonly name: string;
  readonly copies: number;
  /** Of one copy. */
  readonly price: ItemPrice;
  /** False = shown only: the searched price of its item holds it already. */
  readonly counted: boolean;
};

export type BuildPrice = {
  readonly parts: readonly BuildPart[];
  readonly spend: Spend;
  /** `ended` = the signal came first: what was not reached says so. `running` = more is priced now. */
  readonly run: 'whole' | 'ended' | 'running';
};

const notReached = (why: string): NotPriced => ({
  kind: 'not-priced',
  code: 'not-reached',
  text: `not reached, ${why}: ask again`,
});

const RAN_OUT = 'the searches ran out before it';
const ENDED = 'the run ended before it';
const NOT_YET = 'the run is not there yet';

const isOver = ({ aborted }: AbortSignal): boolean => aborted;

/** Null when the signal ended it. Any other failure is the caller's to see. */
const unlessEnded = async <T>(work: () => Promise<T>, signal: AbortSignal): Promise<T | null> => {
  if (!isOver(signal)) {
    try {
      return await work();
    } catch (error) {
      if (!isOver(signal)) {
        throw error;
      }
    }
  }
  return null;
};

type Named = ReadonlyMap<string, ItemPrice>;

const namedPrices = async (
  asks: readonly NamedAsk[],
  { byName, report, signal }: BuildPriceAsk,
): Promise<Named> => {
  const distinct = [...new Map(asks.map((ask) => [ask.key, ask])).values()];
  if (distinct.length === 0) {
    return new Map();
  }
  report(`pricing ${String(distinct.length)} names, no search is sent for them`);
  return (await unlessEnded(async () => byName(distinct, signal), signal)) ?? new Map();
};

const anointPrices = async (
  worn: readonly WornItem[],
  { anoint, recipes, signal }: BuildPriceAsk,
): Promise<Named> => {
  const prices = new Map<string, ItemPrice>();
  for (const notable of new Set(worn.flatMap(({ anoints }) => anoints))) {
    const recipe = recipes.get(notable) ?? null;
    const price = await unlessEnded(async () => anoint(recipe, signal), signal);
    prices.set(notable, price ?? notReached(ENDED));
  }
  return prices;
};

/** A PoE2 unique's price that is not of corrupted copies. */
const isOfOthers = (price: ItemPrice | null | undefined): boolean =>
  price?.kind === 'priced' && price.copies !== undefined && price.copies.of !== 'corrupted';

/** The price of an item by its name. Null for one that has to be searched: a rare, a unique poe.ninja does not list, or one it lists by other copies. */
const priceByItsName = (entry: WornItem, named: Named): ItemPrice | null => {
  const ask = itemAsks(entry).find(({ kind }) => kind === 'unique');
  if (ask === undefined) {
    return null;
  }
  const price = named.get(ask.key) ?? notReached(ENDED);
  const isUnlisted = price.kind === 'not-priced' && price.code === 'not-listed';
  return isUnlisted || (isOfOthers(price) && entry.item.states.includes('corrupted'))
    ? null
    : namedItemPrice(entry, price);
};

type Searched = ReadonlyMap<WornItem, ItemPrice>;

/** One item at a time, and none is started that the limit could not pay. */
const searchedPrices = async (
  entries: readonly WornItem[],
  { one, spend, report, signal }: BuildPriceAsk,
  priced: (soFar: Searched) => void,
): Promise<Searched> => {
  const prices = new Map<WornItem, ItemPrice>();
  for (const [at, entry] of entries.entries()) {
    const left = SPEND_LIMITS.price.searches - spend().searches;
    if (left < SPEND_LIMITS.item.searches) {
      prices.set(entry, notReached(RAN_OUT));
    } else if (!isOver(signal)) {
      report(`searching item ${String(at + 1)} of ${String(entries.length)}: ${entry.name}`);
      const price = await unlessEnded(async () => one(entry.item, signal), signal);
      prices.set(entry, price ?? notReached(ENDED));
      priced(prices);
    }
  }
  return prices;
};

/** What corrupted copies of the uniques poe.ninja lists ask, after every search for an item itself. One it does not list has them from its own search. */
const corruptedBeside = async (
  entries: readonly WornItem[],
  { corrupted, report, signal }: BuildPriceAsk,
  told: (soFar: Beside) => void,
): Promise<Beside> => {
  const beside = new Map<WornItem, CorruptedCopies>();
  for (const entry of entries) {
    if (!isOver(signal)) {
      report(`asking for corrupted copies: ${entry.name}`);
      const copies = await unlessEnded(async () => corrupted(entry.item, signal), signal);
      if (copies !== null) {
        beside.set(entry, copies);
        told(beside);
      }
    }
  }
  return beside;
};

type Beside = ReadonlyMap<WornItem, CorruptedCopies>;

const isSearched = (price: ItemPrice): boolean =>
  price.kind === 'priced' && price.source.kind !== 'poe.ninja';

type Prices = { readonly named: Named; readonly anoints: Named };

const itemParts = (
  { item, name, copies, runes, anoints }: WornItem,
  price: ItemPrice,
  prices: Prices,
): readonly BuildPart[] => {
  const counted = !isSearched(price);
  return [
    { name, copies, price, counted: true },
    ...runes.map((rune) => ({
      name: `${rune.name} in ${item.slot}`,
      copies: rune.copies * copies,
      price: prices.named.get(`rune ${rune.name}`) ?? notReached(ENDED),
      counted,
    })),
    ...anoints.map((notable) => ({
      name: `anoint ${notable} on ${item.slot}`,
      copies,
      price: prices.anoints.get(notable) ?? notReached(ENDED),
      counted,
    })),
  ];
};

const gemPart = (gem: BuildGem, named: Named, game: Game): BuildPart => {
  const prices = gemAsks(gem, game).map(({ key }) => named.get(key) ?? notReached(ENDED));
  return { name: gem.name, copies: 1, price: gemPrice(gem, prices, game), counted: true };
};

/** Every item, rune, anoint and gem of the active sets, each with a price or the reason it has none. */
export const priceBuild = async (ask: BuildPriceAsk): Promise<BuildPrice> => {
  const { game, spend, signal } = ask;
  const worn = wornItems(ask.items);
  const gems = buildGems(ask.gems);
  const asks = [...worn.flatMap(itemAsks), ...gems.flatMap((gem) => gemAsks(gem, game))];
  const named = await namedPrices(asks, ask);
  const anoints = await anointPrices(worn, ask);
  const byItsName = new Map(worn.map((entry) => [entry, priceByItsName(entry, named)]));
  const priceOf = (
    entry: WornItem,
    { searched, beside, run }: { searched: Searched; beside: Beside; run: BuildPrice['run'] },
  ): ItemPrice => {
    const price =
      byItsName.get(entry) ??
      searched.get(entry) ??
      notReached(run === 'running' ? NOT_YET : ENDED);
    const copies = beside.get(entry);
    return copies === undefined ? price : withCorrupted(price, copies);
  };
  const priceWith = (searched: Searched, beside: Beside, run: BuildPrice['run']): BuildPrice => ({
    parts: [
      ...worn.flatMap((entry) =>
        itemParts(entry, priceOf(entry, { searched, beside, run }), { named, anoints }),
      ),
      ...gems.map((gem) => gemPart(gem, named, game)),
    ],
    spend: spend(),
    run,
  });
  ask.ready(priceWith(new Map(), new Map(), 'running'));
  const searched = await searchedPrices(
    worn.filter((entry) => byItsName.get(entry) === null),
    ask,
    (soFar) => {
      ask.ready(priceWith(soFar, new Map(), 'running'));
    },
  );
  const beside = await corruptedBeside(
    worn.filter((entry) => isOfOthers(byItsName.get(entry))),
    ask,
    (soFar) => {
      ask.ready(priceWith(searched, soFar, 'running'));
    },
  );
  return priceWith(searched, beside, signal.aborted ? 'ended' : 'whole');
};

type PricedPart = BuildPart & { readonly price: KnownPrice };
type LeftOutPart = BuildPart & { readonly price: NotPriced };

/** The three parts of the total, which have no thing in common, and what is shown beside them. */
export type BuildTotal = {
  readonly sure: readonly PricedPart[];
  /** Guesses and calculated prices. */
  readonly guessed: readonly PricedPart[];
  readonly leftOut: readonly LeftOutPart[];
  readonly shown: readonly BuildPart[];
};

export const totalOf = (parts: readonly BuildPart[]): BuildTotal => {
  const counted = parts.filter((part) => part.counted);
  const priced = counted.flatMap((part): readonly PricedPart[] =>
    part.price.kind === 'priced' ? [{ ...part, price: part.price }] : [],
  );
  const isSure = ({ price }: PricedPart): boolean => price.certainty.kind === 'sure';
  return {
    sure: priced.filter(isSure),
    guessed: priced.filter((part) => !isSure(part)),
    leftOut: counted.flatMap((part): readonly LeftOutPart[] =>
      part.price.kind === 'not-priced' ? [{ ...part, price: part.price }] : [],
    ),
    shown: parts.filter((part) => !part.counted),
  };
};

const thingsText = (parts: readonly BuildPart[]): string => {
  const things = parts.reduce((sum, { copies }) => sum + copies, 0);
  return `${String(things)} ${things === 1 ? 'thing' : 'things'}`;
};

/** A part with nothing in it is no sum of 0. */
const sumText = (parts: readonly PricedPart[]): string => {
  const [first] = parts;
  if (first === undefined) {
    return 'nothing';
  }
  const divine = parts.reduce((sum, { price, copies }) => sum + price.divine * copies, 0);
  const small = parts.reduce((sum, { price, copies }) => sum + price.small.amount * copies, 0);
  const partly = parts.filter(
    ({ price: { notSearched } }) => notSearched === null || notSearched.length > 0,
  );
  const lines =
    partly.length === 0 ? '' : `, ${thingsText(partly)} of it with lines the price does not count`;
  return `${numberText(divine)} divine (${numberText(small)} ${first.price.small.currency}) for ${thingsText(parts)}${lines}`;
};

const nameText = ({ name, copies }: BuildPart): string =>
  copies === 1 ? name : `${name}, x${String(copies)}`;

const partRow = (part: BuildPart, nowMs: number): string =>
  `- ${nameText(part)}${part.copies === 1 ? '' : ', each'}: ${priceText(part.price, nowMs)}`;

const leftOutRows = (parts: readonly LeftOutPart[], nowMs: number): readonly string[] =>
  [...Map.groupBy(parts, ({ price }) => priceText(price, nowMs))].map(
    ([why, same]) => `- ${why}: ${same.map(nameText).join('; ')}`,
  );

const section = (title: string, rows: readonly string[]): readonly string[] =>
  rows.length === 0 ? [] : ['', title, ...rows];

const NAMES_IN_TOTAL = 10;

const leftOutText = (parts: readonly LeftOutPart[]): string =>
  parts.length === 0
    ? 'nothing'
    : `${thingsText(parts)}, in no sum: ${firstOf(parts.map(nameText), NAMES_IN_TOTAL, '; ')}`;

const spendText = ({ spend, run }: BuildPrice): string => {
  const spent = `Searches spent: ${String(spend.searches)} of at most ${String(SPEND_LIMITS.price.searches)}`;
  return run !== 'ended'
    ? spent
    : `${spent}. The run was ended early: a search that was under way then is not in this count`;
};

const AGAIN =
  'The same call again goes on with what was not reached: a search of the last 60 minutes is answered from the archive and is not paid twice';

/** Its own price or the one of its corrupted copies was not reached. */
const isCut = ({ price }: BuildPart): boolean => {
  if (price.kind === 'not-priced') {
    return price.code === 'not-reached';
  }
  const { copies } = price;
  return (
    copies !== undefined &&
    copies.of !== 'corrupted' &&
    (copies.corrupted === null || copies.corrupted.kind === 'not-reached')
  );
};

/** The rows of the answer, the total first. */
export const buildPriceRows = (price: BuildPrice, nowMs: number): readonly string[] => {
  const { sure, guessed, leftOut, shown } = totalOf(price.parts);
  if (price.parts.length === 0) {
    return ['The active sets hold no item and no gem: there is nothing to price'];
  }
  return [
    `Price of the build, ${thingsText([...sure, ...guessed, ...leftOut])} in three parts that share none:`,
    `1. Sure: ${sumText(sure)}`,
    `2. Guessed or calculated: ${sumText(guessed)}`,
    `3. Left out: ${leftOutText(leftOut)}`,
    spendText(price),
    ...([...sure, ...guessed, ...leftOut].some(isCut) ? [AGAIN] : []),
    ...(price.parts.some(({ price: each }) => each.kind === 'priced' && each.copies !== undefined)
      ? [CORRUPTED_RULE]
      : []),
    ...section(
      'Sure:',
      sure.map((part) => partRow(part, nowMs)),
    ),
    ...section(
      'Guessed or calculated:',
      guessed.map((part) => partRow(part, nowMs)),
    ),
    ...section(
      'Shown and not added, the asks for their item are for items with runes and anoints too:',
      shown.map((part) => partRow(part, nowMs)),
    ),
    ...section('Left out:', leftOutRows(leftOut, nowMs)),
  ];
};
