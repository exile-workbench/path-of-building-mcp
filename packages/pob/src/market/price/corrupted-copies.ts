// What corrupted copies of a PoE2 unique ask. poe.ninja's line of a unique is of the others, and the site sells the corrupted ones apart and often far cheaper: one search by name and base, the cheapest first.
import type { Divine, Game } from '@exile-workbench/contracts';
import type { EquippedItem } from '../../engine/protocol.ts';
import { MINUTE_MS } from '../../answers/age.ts';
import { positiveDivine, smallPerDivine } from '../cap.ts';
import { corruptedQueryOf } from '../plan/query.ts';
import type { MarketCaller, MarketPort, RatesAnswer } from '../port.ts';
import type {
  CorruptedCopies,
  FoundListing,
  ItemPrice,
  ListingPrice,
  LookResult,
  NotPriced,
  SearchEnd,
  StoredListing,
} from '../types.ts';
import type { Asker } from '../waits.ts';
import { corruptedText } from './answer.ts';
import { namesRead } from './names.ts';
import { isUnique } from './read-lines.ts';

/** A unique of PoE2 by its name and base, in the words of whoever wrote it. */
export type AskedUnique = {
  readonly name: string;
  readonly base: string;
  readonly corrupted: boolean;
};

export const uniqueOfItem = (item: EquippedItem, game: Game): AskedUnique | null =>
  game === 'poe2' && isUnique(item)
    ? { name: item.name, base: item.base, corrupted: item.states.includes('corrupted') }
    : null;

/** The game writes the name and the base under the rarity. An unidentified copy has no name there. */
const HEAD = /^Rarity: Unique\r?\n(?<name>[^\r\n]+)\r?\n(?!-{8})(?<base>[^\r\n]+)/mu;
const CORRUPTED = /^(?:Twice )?Corrupted\r?$/mu;

export const uniqueInText = (text: string, game: Game): AskedUnique | null => {
  const { name, base } = HEAD.exec(text)?.groups ?? {};
  return game === 'poe2' && name !== undefined && base !== undefined
    ? { name, base, corrupted: CORRUPTED.test(text) }
    : null;
};

export const uniqueOfListing = ({ game, item }: StoredListing): AskedUnique | null => {
  const { rarity, name, typeLine: base, corrupted } = item;
  return game === 'poe2' &&
    rarity === 'Unique' &&
    typeof name === 'string' &&
    name !== '' &&
    typeof base === 'string'
    ? { name, base, corrupted: corrupted === true }
    : null;
};

type Comparable = Extract<ListingPrice, { readonly kind: 'comparable' }>;

const comparableOf = (listings: readonly FoundListing[]): readonly Comparable[] =>
  listings
    .flatMap(({ price }) => (price.kind === 'comparable' ? [price] : []))
    .toSorted((a, b) => a.divine - b.divine);

/** From the cheapest to the dearest that can be compared, or the first ask as it stands. Null = none is there. */
const listedOf = (
  listings: readonly FoundListing[],
  listed: number | null,
): CorruptedCopies | null => {
  const asks = comparableOf(listings);
  const cheapest = asks[0] ?? listings[0]?.price;
  return cheapest === undefined
    ? null
    : {
        ...{ kind: 'listed', cheapest, dearest: asks.at(-1) ?? cheapest },
        ...{ read: Math.max(1, asks.length), listed },
      };
};

/** The corrupted ones of a search that took both kinds, the cheapest first. */
export const corruptedAmong = ({ listings }: Pick<LookResult, 'listings'>): CorruptedCopies =>
  listedOf(
    listings.filter(({ item }) => item['corrupted'] === true),
    null,
  ) ?? { kind: 'none', among: listings.length };

const endText = (end: SearchEnd): string =>
  end.kind === 'refused' ? end.refusal.text : 'the searches ran out before them';

type LookDesk = {
  readonly port: Pick<MarketPort, 'names'>;
  readonly asker: Pick<Asker, 'search'>;
  readonly caller: MarketCaller;
};

type PricingDesk = LookDesk & {
  readonly rates: RatesAnswer | null;
  readonly nowMs: () => number;
};

const lookFor = async (
  { name, base }: Pick<AskedUnique, 'name' | 'base'>,
  { asker, caller, port }: LookDesk,
  signal: AbortSignal,
): Promise<LookResult | SearchEnd> => {
  const { called } = await namesRead(port, caller.game, signal);
  const query = corruptedQueryOf({
    name: called(name, ['unique']).name,
    base: called(base, ['item']).name,
  });
  return asker.search({ ...caller, look: 'corrupted', query }, signal);
};

const NO_PRICE_NAMED = 'the first of them name no price';

/** What they ask, for one search. */
export const corruptedCopies = async (
  unique: Pick<AskedUnique, 'name' | 'base'>,
  desk: LookDesk,
  signal: AbortSignal,
): Promise<CorruptedCopies> => {
  const found = await lookFor(unique, desk, signal);
  if ('kind' in found) {
    return { kind: 'not-reached', why: endText(found) };
  }
  const none: CorruptedCopies =
    found.idsAvailable === 0
      ? { kind: 'none', among: null }
      : { kind: 'not-known', why: NO_PRICE_NAMED };
  return listedOf(found.listings, found.total) ?? none;
};

const notReached = (text: string): ItemPrice => ({
  kind: 'not-priced',
  code: 'not-reached',
  text,
});

/** A price of the other copies with what the corrupted ones ask beside it. No price of theirs is no reason to hide these. */
export const withCorrupted = (price: ItemPrice, corrupted: CorruptedCopies): ItemPrice => {
  if (price.kind === 'priced') {
    // The price check asks for copies that are not corrupted when the asked one is not.
    const { of } = price.copies ?? { of: 'not-corrupted' };
    return of === 'corrupted' ? price : { ...price, copies: { of, corrupted } };
  }
  const text = `${price.text}, of copies that are not corrupted; ${corruptedText(corrupted)}`;
  return corrupted.kind === 'not-reached' ? notReached(text) : { ...price, text };
};

/** A corrupted item its own search found nothing for, when the search by its name was cut: asked again it goes on. */
export const cutShort = ({ text }: NotPriced, end: SearchEnd): ItemPrice =>
  notReached(`${text}; ${corruptedText({ kind: 'not-reached', why: endText(end) })}`);

const noPrice = (text: string): ItemPrice => ({ kind: 'not-priced', code: 'no-market', text });

/** The middle of asks from the cheapest up, between the two middle ones of an even count. */
const middleOf = (asks: readonly Comparable[]): Divine | null => {
  const upper = asks[Math.floor(asks.length / 2)];
  const lower = asks[Math.ceil(asks.length / 2) - 1];
  return upper === undefined || lower === undefined
    ? null
    : positiveDivine((lower.divine + upper.divine) / 2);
};

/** The price of a corrupted copy nothing comparable is listed for: the middle ask of the cheapest of its name and base, for the first can be a bait. */
export const corruptedPrice = async (
  unique: AskedUnique,
  { desk, leaveOut }: { readonly desk: PricingDesk; readonly leaveOut?: string },
  signal: AbortSignal,
): Promise<ItemPrice | SearchEnd> => {
  const found = await lookFor(unique, desk, signal);
  if ('kind' in found) {
    return found;
  }
  const others = found.listings.filter(({ id }) => id !== leaveOut);
  if (found.idsAvailable - (found.listings.length - others.length) === 0) {
    return noPrice('no other corrupted copy is listed for an instant buyout');
  }
  const per = desk.rates === null ? null : smallPerDivine(desk.rates, 'poe2');
  if (per === null) {
    return noPrice('other corrupted copies are listed, and there are no rates to price them at');
  }
  const asks = comparableOf(others);
  const [cheapest] = asks;
  const divine = middleOf(asks);
  if (cheapest === undefined || divine === null) {
    return noPrice('other corrupted copies are listed, and their prices cannot be compared');
  }
  const { ageMinutes, league } = found;
  return {
    ...{ kind: 'priced', divine, copies: { of: 'corrupted' } },
    small: { amount: divine * per.amount, currency: per.currency },
    source: {
      kind: ageMinutes > 0 ? 'archive' : 'trade',
      asks: asks.length,
      band: { low: cheapest.divine, high: (asks.at(-1) ?? cheapest).divine },
    },
    certainty: {
      ...{ kind: 'guess', match: 'any-roll' },
      matched:
        'the middle ask of the cheapest corrupted copies, their rolls, sockets and corruption not compared',
    },
    ...{ league, atMs: desk.nowMs() - ageMinutes * MINUTE_MS, notSearched: null, warnings: [] },
  };
};
