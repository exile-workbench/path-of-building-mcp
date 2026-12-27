// The price of one item in their order: by its name at no search, else by a search through the asker; a handle's own price apart from what others ask.
import type { EquippedItem } from '../../engine/protocol.ts';
import { listingPriceOf } from '../cap.ts';
import type { MarketCaller, MarketPort, MarketRefusal, PriceForm, RatesAnswer } from '../port.ts';
import {
  PRICE_MAX_AGE_MINUTES,
  type HandlePrice,
  type ItemPrice,
  type NotPriced,
  type PriceCertainty,
  type SearchEnd,
  type StoredListing,
} from '../types.ts';
import type { Asker } from '../waits.ts';
import { itemPriceOf, type AskedItem } from './answer.ts';
import { priceByName, refusedPrice } from './by-name.ts';
import {
  corruptedCopies,
  corruptedPrice,
  cutShort,
  uniqueInText,
  uniqueOfItem,
  uniqueOfListing,
  withCorrupted,
  type AskedUnique,
} from './corrupted-copies.ts';
import { calledBy } from './names.ts';
import { isUnique, rarityOf, readLines, type LinesRead } from './read-lines.ts';

export type PriceDesk = {
  readonly port: Pick<MarketPort, 'ninja' | 'itemFilters' | 'itemCopy' | 'names'>;
  readonly asker: Pick<Asker, 'price' | 'search'>;
  readonly caller: MarketCaller;
  /** Read once for the whole run, null when there are none. */
  readonly rates: RatesAnswer | null;
  /** The wall clock. */
  readonly nowMs: () => number;
};

export type PricedItem =
  /** An item of a build. */
  | { readonly kind: 'item'; readonly item: EquippedItem }
  /** A good of the currency exchange. It has a price by name or none, never a search. */
  | { readonly kind: 'good'; readonly name: string; readonly level?: number }
  /** A copy the caller gave. */
  | { readonly kind: 'text'; readonly itemText: string };

const SURE: PriceCertainty = { kind: 'sure' } as const;
const TIERS_UNKNOWN = 'tiers unknown: Path of Building keeps none, so the rolls weigh without them';

const endPrice = (end: SearchEnd): ItemPrice =>
  end.kind === 'refused'
    ? refusedPrice(end.refusal)
    : {
        kind: 'not-priced',
        code: 'not-reached',
        text: 'not reached, the searches ran out before it: ask again',
      };

const searched = async (
  { form, asked }: { readonly form: PriceForm; readonly asked: AskedItem },
  { asker, caller, rates, nowMs }: PriceDesk,
  signal: AbortSignal,
): Promise<ItemPrice> => {
  const ask = { ...caller, form, maxAgeMinutes: PRICE_MAX_AGE_MINUTES };
  const answer = await asker.price(ask, signal);
  return 'kind' in answer
    ? endPrice(answer)
    : itemPriceOf(answer, asked, { rates, nowMs: nowMs() });
};

const nothingToSearch = (text: string): ItemPrice => ({
  kind: 'not-priced',
  code: 'nothing-to-search',
  text,
});

const quoted = (lines: readonly string[]): string => lines.map((line) => `"${line}"`).join('; ');

const notModifiers = (lines: readonly string[]): string =>
  `${quoted(lines)} ${lines.length === 1 ? 'is no modifier' : 'are no modifiers'}`;

/** Why a search cannot name the item. Null = it can. */
const whyUnsearchable = (item: EquippedItem, read: LinesRead): ItemPrice | null => {
  if (!isUnique(item) && !read.searchable) {
    const lines = [...read.unmapped, ...read.unsent].map(({ line }) => line);
    return nothingToSearch(`no line of it can be searched: ${quoted(lines)}`);
  }
  if (read.hasModifier || rarityOf(item) === 'normal') {
    return null;
  }
  const lines = item.lines.map(({ text }) => text).filter((text) => text.trim() !== '');
  const why = lines.length === 0 ? 'Path of Building holds no modifier of it' : notModifiers(lines);
  return nothingToSearch(`${why}, and the price check knows an item by its modifiers`);
};

/** The door's refusal of a unique no table holds, with its likely cause. One it knows by other rules (`Foulborn ...`) is read. */
const withItsName = ({ name }: EquippedItem, refusal: MarketRefusal): MarketRefusal =>
  refusal.kind === 'other'
    ? {
        ...refusal,
        text: `the item tables hold no unique "${name}": it was renamed in Path of Building, or is newer than they are (${refusal.text})`,
      }
    : refusal;

/** The item's own copy, without the lines no filter holds. */
const searchedItem = async (
  item: EquippedItem,
  desk: PriceDesk,
  signal: AbortSignal,
): Promise<ItemPrice> => {
  const { port, caller } = desk;
  const names = await port.names({ game: caller.game }, signal);
  if (!names.ok) {
    return refusedPrice(names);
  }
  const called = calledBy(caller.game, names.names);
  const base = called(item.base, ['item']);
  // A rare's name is its own, and a word of it can be the name of something else.
  const name = isUnique(item)
    ? called(item.name, ['unique'])
    : { name: item.name, refName: item.name, shared: [], known: true };
  const read = await readLines({ item, name, base }, desk, signal);
  if (!read.ok) {
    return refusedPrice(name.known ? read : withItsName(item, read));
  }
  const unsearchable = whyUnsearchable(item, read);
  if (unsearchable !== null) {
    return unsearchable;
  }
  const notSearched = [...read.unmapped, ...read.unsent];
  const leaveOut = [...new Set(read.unmapped.map(({ line }) => line))];
  const copy = await port.itemCopy(
    { game: caller.game, item, name: name.name, base: base.name, leaveOut },
    signal,
  );
  if (!copy.ok) {
    return refusedPrice(copy);
  }
  const shared = [...name.shared, ...base.shared];
  const certainty: PriceCertainty =
    shared.length === 0
      ? SURE
      : { kind: 'guess', match: 'shared-name', matched: shared.join(' or ') };
  return searched(
    {
      form: { kind: 'text', itemText: copy.text },
      asked: { notSearched, certainty, warnings: [TIERS_UNKNOWN] },
    },
    desk,
    signal,
  );
};

const KEY = 'item';

/** By its name or by its own copy. A unique of PoE2 is priced by copies that are not corrupted here. */
const plainPrice = async (
  priced: PricedItem,
  desk: PriceDesk,
  signal: AbortSignal,
): Promise<ItemPrice> => {
  if (priced.kind === 'text') {
    const { itemText } = priced;
    // The door reads the lines itself and refuses a copy with one it does not know.
    const asked = { notSearched: null, certainty: SURE, warnings: [] };
    return searched({ form: { kind: 'text', itemText }, asked }, desk, signal);
  }
  if (priced.kind === 'item' && !isUnique(priced.item)) {
    return searchedItem(priced.item, desk, signal);
  }
  const ask =
    priced.kind === 'good'
      ? ({ ...priced, key: KEY } as const)
      : ({ kind: 'unique', item: priced.item, key: KEY } as const);
  const named = (await priceByName([ask], desk, signal)).get(KEY);
  if (named === undefined) {
    throw new Error('a price by name lost its ask');
  }
  // A unique poe.ninja does not list is searched, a good of the exchange never is.
  return priced.kind === 'item' && named.kind === 'not-priced' && named.code === 'not-listed'
    ? searchedItem(priced.item, desk, signal)
    : named;
};

/** The search found no price for its own lines: then what its kind asks by name says more than nothing. */
const foundNone = ({ code }: Pick<NotPriced, 'code'>): boolean =>
  code === 'no-market' || code === 'too-few-asks';

/** What corrupted copies ask says more beside every answer about asks, never in place of the item's own two groups. */
const isToldBeside = (price: NotPriced): boolean =>
  foundNone(price) || price.code === 'identical-asks';

/** A corrupted item's price. The price check holds it against corrupted copies alone. */
const ofCorrupted = async (
  own: ItemPrice,
  { unique, ...from }: { readonly unique: AskedUnique } & Parameters<typeof corruptedPrice>[1],
  signal: AbortSignal,
): Promise<ItemPrice> => {
  if (own.kind === 'priced') {
    return { ...own, copies: { of: 'corrupted' } };
  }
  if (!foundNone(own) && own.code !== 'nothing-to-search') {
    return own;
  }
  const found = await corruptedPrice(unique, from, signal);
  return found.kind === 'refused' || found.kind === 'limit' ? cutShort(own, found) : found;
};

/** The price with what corrupted copies ask beside it, where that says more: not of a refusal, nor beside a price that is of them. */
const besideCorrupted = async (
  price: ItemPrice,
  { unique, desk }: { readonly unique: AskedUnique | null; readonly desk: PriceDesk },
  signal: AbortSignal,
): Promise<ItemPrice> => {
  const wanted = price.kind === 'priced' ? price.copies?.of !== 'corrupted' : isToldBeside(price);
  return unique === null || !wanted
    ? price
    : withCorrupted(price, await corruptedCopies(unique, desk, signal));
};

/** Of corrupted copies: poe.ninja's where its line is of them, else what the site lists. No price of the others stands in for it. */
const priceOfCorrupted = async (
  unique: AskedUnique,
  { priced, desk }: { readonly priced: PricedItem; readonly desk: PriceDesk },
  signal: AbortSignal,
): Promise<ItemPrice> => {
  if (priced.kind !== 'item') {
    return ofCorrupted(await plainPrice(priced, desk, signal), { unique, desk }, signal);
  }
  const { item } = priced;
  const ask = { kind: 'unique', item, key: KEY } as const;
  const named = (await priceByName([ask], desk, signal)).get(KEY);
  return named?.kind === 'priced' && named.copies?.of === 'corrupted'
    ? named
    : ofCorrupted(await searchedItem(item, desk, signal), { unique, desk }, signal);
};

const uniqueOf = (priced: PricedItem, { caller: { game } }: PriceDesk): AskedUnique | null => {
  switch (priced.kind) {
    case 'item':
      return uniqueOfItem(priced.item, game);
    case 'text':
      return uniqueInText(priced.itemText, game);
    case 'good':
      return null;
  }
};

/** Known with its source, or not priced with the reason. It throws only the signal's reason. */
export const priceOne = async (
  priced: PricedItem,
  desk: PriceDesk,
  signal: AbortSignal,
): Promise<ItemPrice> => {
  const unique = uniqueOf(priced, desk);
  return unique?.corrupted === true
    ? priceOfCorrupted(unique, { priced, desk }, signal)
    : besideCorrupted(await plainPrice(priced, desk, signal), { unique, desk }, signal);
};

/** A listing by its handle: what its seller asked when it was seen, and what others ask without it. */
export const priceHandle = async (
  stored: StoredListing,
  desk: PriceDesk,
  signal: AbortSignal,
): Promise<HandlePrice> => {
  const { listingId, item, price, seenAtMs } = stored;
  const form = { kind: 'listing', listingId, item, asked: price } as const;
  const asked = { notSearched: null, certainty: SURE, warnings: [] };
  const unique = uniqueOfListing(stored);
  const own = await searched({ form, asked }, desk, signal);
  return {
    seller: { price: listingPriceOf(price, null, desk.rates), seenAtMs },
    others:
      unique?.corrupted === true
        ? await ofCorrupted(own, { unique, desk, leaveOut: listingId }, signal)
        : await besideCorrupted(own, { unique, desk }, signal),
  };
};
