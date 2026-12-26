// The price of one item in the order of S42 R32: by its name at no search, else by a search through the asker; a handle's own price apart from what others ask (R35, R36).
import type { EquippedItem } from '../../engine/protocol.ts';
import { listingPriceOf } from '../cap.ts';
import type { MarketCaller, MarketPort, MarketRefusal, PriceForm, RatesAnswer } from '../port.ts';
import type { HandlePrice, ItemPrice, PriceCertainty, SearchEnd, StoredListing } from '../types.ts';
import type { Asker } from '../waits.ts';
import { itemPriceOf, type AskedItem } from './answer.ts';
import { priceByName, refusedPrice } from './by-name.ts';
import { calledBy } from './names.ts';
import { isUnique, rarityOf, readLines, type LinesRead } from './read-lines.ts';

export type PriceDesk = {
  readonly port: Pick<MarketPort, 'ninja' | 'itemFilters' | 'itemCopy' | 'names'>;
  readonly asker: Pick<Asker, 'price'>;
  readonly caller: MarketCaller;
  /** Read once for the whole run, null when there are none. */
  readonly rates: RatesAnswer | null;
  /** The wall clock. */
  readonly nowMs: () => number;
};

export type PricedItem =
  /** An item of a build. */
  | { readonly kind: 'item'; readonly item: EquippedItem }
  /** A good of the currency exchange. It has a price by name or none, never a search (R40). */
  | { readonly kind: 'good'; readonly name: string; readonly level?: number }
  /** A copy the caller gave. */
  | { readonly kind: 'text'; readonly itemText: string };

/** A repeat within this time is answered from the daemon's archive at no search (R38). */
const PRICE_MAX_AGE_MINUTES = 60;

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

/** R34, R35: the item's own copy, without the lines no filter holds. */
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

/** Known with its source, or not priced with the reason. It throws only the signal's reason. */
export const priceOne = async (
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
  // R33: a unique poe.ninja does not list is searched, a good of the exchange never is.
  return priced.kind === 'item' && named.kind === 'not-priced' && named.code === 'not-listed'
    ? searchedItem(priced.item, desk, signal)
    : named;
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
  return {
    seller: { price: listingPriceOf(price, null, desk.rates), seenAtMs },
    others: await searched({ form, asked }, desk, signal),
  };
};
