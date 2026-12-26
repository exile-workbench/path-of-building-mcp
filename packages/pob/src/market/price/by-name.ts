// Prices by name at no search: uniques, gems and the goods of the currency exchange through the daemon's poe.ninja table.
import { MAX_AGENT_NINJA_ITEMS, type AgentNinjaItem, type Game } from '@exile-workbench/contracts';
import type { EquippedItem } from '../../engine/protocol.ts';
import { positiveDivine } from '../cap.ts';
import type { MarketCaller, MarketPort, MarketRefusal, NinjaAnswer } from '../port.ts';
import type {
  ItemPrice,
  KnownPrice,
  NotPriced,
  NotSearchedLine,
  PriceCertainty,
  PricedCopies,
  SmallMoney,
} from '../types.ts';
import { calledBy, type Called, type CalledBy } from './names.ts';
import { readLines } from './read-lines.ts';

/** `key` is the caller's own, and the answer holds each. */
export type NamedAsk = { readonly key: string } & (
  | { readonly kind: 'unique'; readonly item: EquippedItem }
  | {
      readonly kind: 'gem';
      readonly name: string;
      readonly level: number;
      readonly quality: number;
      readonly corrupted: boolean;
    }
  /** A rune, a soul core, an uncut gem or any other good of the currency exchange. `level` for one sold by level. */
  | { readonly kind: 'good'; readonly name: string; readonly level?: number }
);

export type NameDeps = {
  readonly port: Pick<MarketPort, 'ninja' | 'itemFilters' | 'names'>;
  readonly caller: MarketCaller;
};

export const refusedPrice = (refusal: MarketRefusal): NotPriced => ({
  kind: 'not-priced',
  code: 'refused',
  text: refusal.text,
  refusal,
});

const notListed = (text: string): NotPriced => ({ kind: 'not-priced', code: 'not-listed', text });

/** The door prices uniques, gems and cluster jewels of PoE1, and none of its exchange goods. */
export const NO_POE1_GOODS = "the daemon's poe.ninja door holds no exchange goods of PoE1";

type NinjaPrice = NinjaAnswer['prices'][number];

/** The door's bound on the prose of one item: past it the whole call is refused. */
const MAX_PROSE = 4000;

const nameOf = (ask: NamedAsk, called: CalledBy): Called => {
  switch (ask.kind) {
    case 'unique':
      return called(ask.item.name, ['unique']);
    case 'gem':
      return called(ask.name, ['gem']);
    case 'good':
      return called(ask.name, ['item', 'gem']);
  }
};

/** poe.ninja prices a five or six link of these apart. */
const PRICED_BY_LINKS = /^(?:Body Armour|Weapon)/u;
const MAX_LINKS = 6;

/** The sockets of its biggest linked group, null where poe.ninja knows no links. */
const linksOf = ({ slot, sockets }: EquippedItem, game: Game): number | null => {
  if (game !== 'poe1' || !PRICED_BY_LINKS.test(slot)) {
    return null;
  }
  const sizes = new Map<number, number>();
  for (const socket of sockets) {
    if ('group' in socket) {
      sizes.set(socket.group, (sizes.get(socket.group) ?? 0) + 1);
    }
  }
  return Math.min(MAX_LINKS, Math.max(0, ...sizes.values()));
};

const uniqueItem = ({ item, name, base }: UniqueParts, game: Game): Omit<AgentNinjaItem, 'key'> => {
  const text = item.lines.map((line) => line.text).join('\n');
  const links = linksOf(item, game);
  return {
    kind: item.rarity === 'RELIC' ? 'relic' : 'unique',
    name: name.refName,
    baseType: base.refName,
    ...(links === null ? {} : { links }),
    // PoE1 has uniques of several variants, and the item's own lines pick one.
    ...(game === 'poe1' && text.length <= MAX_PROSE ? { text } : {}),
  };
};

type UniqueParts = { readonly item: EquippedItem; readonly name: Called; readonly base: Called };

const wireItem = (ask: NamedAsk, called: CalledBy, game: Game): Omit<AgentNinjaItem, 'key'> => {
  const name = nameOf(ask, called);
  switch (ask.kind) {
    case 'unique':
      return uniqueItem({ item: ask.item, name, base: called(ask.item.base, ['item']) }, game);
    case 'gem': {
      const { level, quality, corrupted } = ask;
      return { kind: 'gem', name: name.refName, level, quality, corrupted };
    }
    case 'good':
      return {
        kind: 'gem',
        name: name.refName,
        ...(ask.level === undefined ? {} : { level: ask.level }),
      };
  }
};

const isOfCorrupted = (price: NinjaPrice): boolean =>
  'exalted' in price && price.corrupted === true;

const certaintyOf = ({ ask, price, called }: Found, game: Game): PriceCertainty => {
  const { match, variant } = price;
  if (called.shared.length > 0) {
    return { kind: 'guess', match: 'shared-name', matched: called.shared.join(' or ') };
  }
  if (ask.kind === 'unique' && isOfCorrupted(price) && !ask.item.states.includes('corrupted')) {
    const matched = 'a corrupted copy, poe.ninja lists only corrupted copies';
    return { kind: 'guess', match: 'any-roll', matched };
  }
  if (match !== 'exact' && match !== 'none') {
    return { kind: 'guess', match, matched: variant ?? called.refName };
  }
  // PoE2's pass has one line for all copies of a name. PoE1's door picks the line by the item's own text.
  return game === 'poe2' && called.linesVary === true
    ? {
        kind: 'guess',
        match: 'any-roll',
        matched: `${called.refName} of any roll, its worth is in its lines`,
      }
    : { kind: 'sure' };
};

const FIVE_LINKS = 5;

/** The door answers a five or six link poe.ninja has no line for with the line of an unlinked one, as `exact`. */
const linkWarning = (ask: NamedAsk, variant: string | null, game: Game): readonly string[] => {
  const links = ask.kind === 'unique' ? (linksOf(ask.item, game) ?? 0) : 0;
  return links < FIVE_LINKS || variant?.split(', ').includes(`${String(links)}L`) === true
    ? []
    : [`poe.ninja lists none with ${String(links)} links: this is the price of one without them`];
};

const smallOf = (price: NinjaPrice): SmallMoney | null => {
  const [amount, currency] =
    'exalted' in price ? ([price.exalted, 'exalted'] as const) : ([price.chaos, 'chaos'] as const);
  return amount === null ? null : { amount, currency };
};

/** The daemon hands on what poe.ninja says of its line: one line a name and base, of corrupted copies only where no other are sold. */
const copiesOf = (ask: NamedAsk, price: NinjaPrice): PricedCopies | null => {
  if (ask.kind !== 'unique' || !('exalted' in price)) {
    return null;
  }
  if (isOfCorrupted(price)) {
    return { of: 'corrupted' };
  }
  return { of: price.corrupted === false ? 'not-corrupted' : 'not-said', corrupted: null };
};

type Found = {
  readonly ask: NamedAsk;
  readonly price: NinjaPrice;
  readonly called: Called;
  readonly notSearched: KnownPrice['notSearched'];
};

const priceOf = (found: Found, answer: NinjaAnswer): ItemPrice => {
  const { ask, price, called, notSearched } = found;
  const warning = 'warning' in price ? [price.warning] : [];
  const divine = price.divine === null ? null : positiveDivine(price.divine);
  const small = smallOf(price);
  const game = 'game' in answer ? answer.game : 'poe1';
  if (game === 'poe1' && ask.kind === 'good') {
    return notListed(`no price for ${called.refName}: ${NO_POE1_GOODS}`);
  }
  if (price.match === 'none' || divine === null || small === null) {
    const why = price.match === 'none' ? 'lists no' : 'gives no price in divine for';
    return notListed([`poe.ninja ${why} ${called.refName}`, ...warning].join(': '));
  }
  const copies = copiesOf(ask, price);
  const thin =
    'thin' in price ? ['poe.ninja marks this price as thin: few trades are behind it'] : [];
  return {
    kind: 'priced',
    divine,
    small,
    source: {
      kind: 'poe.ninja',
      listings: price.listingCount,
      // In PoE2 the door finds a name of any kind but a unique in the exchange's own table.
      soldOn: game === 'poe2' && ask.kind !== 'unique' ? 'currency-exchange' : 'trade-site',
    },
    certainty: certaintyOf(found, game),
    ...(copies === null ? {} : { copies }),
    league: answer.league,
    atMs: Date.parse(answer.fetchedAt),
    notSearched,
    warnings: [...warning, ...thin, ...linkWarning(ask, price.variant, game)],
  };
};

/** A unique is priced whatever lines it has, and a line nobody maps is named. Null when the door did not read them. */
const linesNobodyMaps = async (
  ask: NamedAsk,
  called: CalledBy,
  { deps, signal }: { readonly deps: NameDeps; readonly signal: AbortSignal },
): Promise<readonly NotSearchedLine[] | null> => {
  if (ask.kind !== 'unique') {
    return [];
  }
  const { item } = ask;
  const name = called(item.name, ['unique']);
  const read = await readLines({ item, name, base: called(item.base, ['item']) }, deps, signal);
  return read.ok ? read.unmapped : null;
};

const pageOf = async (
  asks: readonly NamedAsk[],
  called: CalledBy,
  { deps, signal }: { readonly deps: NameDeps; readonly signal: AbortSignal },
): Promise<readonly ItemPrice[]> => {
  const { port, caller } = deps;
  const items = asks.map((ask, i) => ({ key: String(i), ...wireItem(ask, called, caller.game) }));
  const [answer, lines] = await Promise.all([
    port.ninja({ ...caller, items }, signal),
    Promise.all(asks.map(async (ask) => linesNobodyMaps(ask, called, { deps, signal }))),
  ]);
  if (!answer.ok) {
    return asks.map(() => refusedPrice(answer));
  }
  const byKey = new Map(answer.prices.map((price: NinjaPrice) => [price.key, price]));
  return asks.map((ask, i) => {
    const price = byKey.get(String(i));
    const found = { ask, called: nameOf(ask, called), notSearched: lines[i] ?? null };
    return price === undefined
      ? notListed(`poe.ninja's answer left ${found.called.refName} out`)
      : priceOf({ ...found, price }, answer);
  });
};

/** Every ask under its key, in their order. No search is sent. */
export const priceByName = async (
  asks: readonly NamedAsk[],
  deps: NameDeps,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, ItemPrice>> => {
  const { port, caller } = deps;
  const names = await port.names({ game: caller.game }, signal);
  if (!names.ok) {
    return new Map(asks.map(({ key }) => [key, refusedPrice(names)]));
  }
  const called = calledBy(caller.game, names.names);
  const pages = Array.from({ length: Math.ceil(asks.length / MAX_AGENT_NINJA_ITEMS) }, (_, i) =>
    asks.slice(i * MAX_AGENT_NINJA_ITEMS, (i + 1) * MAX_AGENT_NINJA_ITEMS),
  );
  const priced = await Promise.all(
    pages.map(async (page) => {
      const prices = await pageOf(page, called, { deps, signal });
      return page.flatMap(({ key }, i) => {
        const price = prices[i];
        return price === undefined ? [] : [[key, price] as const];
      });
    }),
  );
  return new Map(priced.flat());
};
