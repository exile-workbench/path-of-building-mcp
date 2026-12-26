// The fake market: the port over the recorded answers of the doors. A test reads what was asked, plays its own answers, refuses, or holds a door until it lets go. Test code only.
import { isDeepStrictEqual } from 'node:util';
import { readFixture } from '@exile-workbench/config/testing';
import {
  AgentItemFiltersAnswerSchema,
  AgentItemFiltersRequestSchema,
  AgentNinjaPricesAnswerSchema,
  AgentNinjaPricesPoe2AnswerSchema,
  AgentNinjaPricesRequestSchema,
  AgentPriceItemAnswerPoe1Schema,
  AgentPriceItemAnswerSchema,
  AgentRatesAnswerSchema,
  AgentRatesPoe1AnswerSchema,
  AgentRefusalSchema,
  AgentSearchAnswerSchema,
  parseJsonText,
  parseWith,
  withoutComment,
  type AgentItemFiltersAnswer,
  type AgentNinjaItem,
  type AgentSearchAnswer,
  type Game,
  type Spend,
} from '@exile-workbench/contracts';
import { z } from 'zod';
import type {
  ItemCopyAnswer,
  ItemCopyAsk,
  ItemFiltersAsk,
  MarketAnswer,
  MarketCall,
  MarketCaller,
  MarketPort,
  MarketRefusal,
  NamesAnswer,
  NinjaAnswer,
  NinjaAsk,
  PriceAsk,
  PriceDoorAnswer,
  RatesAnswer,
  SearchAsk,
} from './port.ts';

const FIXTURES = 'packages/contracts/fixtures';
const SEARCH = `${FIXTURES}/agent/agent-trade-search.json`;
const PRICE_POE1 = `${FIXTURES}/agent/agent-price-item.json`;
/** The agent folder pins only some members of a PoE2 price: the whole answers stand in the page's file. */
const PRICE_POE2 = `${FIXTURES}/price/page-price-item-poe2.json`;
const RATES_POE2 = `${FIXTURES}/agent/agent-rates-poe2.json`;
const NINJA = {
  poe1: `${FIXTURES}/agent/agent-ninja-prices.json`,
  poe2: `${FIXTURES}/agent/agent-ninja-prices-poe2.json`,
} as const;
const FILTERS = {
  poe1: `${FIXTURES}/agent/agent-item-filters.json`,
  poe2: `${FIXTURES}/agent/agent-item-filters-poe2.json`,
} as const;

const MembersSchema = z.record(z.string(), z.unknown());
const FREE = { searches: 0, fetches: 0 } as const satisfies Spend;

const fail = (what: string): never => {
  throw new Error(`the fake market: ${what}`);
};

const parsed = <T>(schema: z.ZodType<T>, raw: unknown, what: string): T => {
  const read = parseWith(schema, what, raw);
  return read.ok ? read.value : fail(`${what} does not parse: ${JSON.stringify(read.error)}`);
};

/** The member of a recorded file at `path`, its comment dropped. */
const recordedAt = (file: string, path: readonly string[]): unknown => {
  const json = parseJsonText(readFixture(file));
  const root: unknown = json.ok ? json.value : fail(`${file} is no JSON`);
  const found = path.reduce<unknown>(
    (node, key) => parsed(MembersSchema, node, `${file} at ${key}`)[key],
    root,
  );
  return withoutComment(found ?? fail(`${file} holds no ${path.join('.')}`));
};

/** A recorded search answer by its member, for example 'partialResponse' or 'poe2Response'. */
export const recordedSearch = (name: string): AgentSearchAnswer =>
  parsed(AgentSearchAnswerSchema, recordedAt(SEARCH, [name]), name);

/** A recorded answer of the filters door by its case, for example 'mustLines'. */
export const recordedFilters = (game: Game, name: string): AgentItemFiltersAnswer =>
  parsed(
    AgentItemFiltersAnswerSchema,
    recordedAt(FILTERS[game], ['cases', name, 'response']),
    name,
  );

/** A recorded price by its case: PoE1 'itemText', 'replay', 'floor', 'noMarket', 'noMods'; PoE2 'ringExalted', 'replayed', 'noMarket', 'uncutGemExchange'. */
export const recordedPrice = (game: Game, name: string): PriceDoorAnswer => {
  if (game === 'poe1') {
    const answer = recordedAt(PRICE_POE1, ['cases', name, 'response']);
    return parsed(AgentPriceItemAnswerPoe1Schema, answer, name);
  }
  const page = recordedAt(PRICE_POE2, ['cases', name, 'response']);
  const agent = Object.entries(parsed(MembersSchema, page, name)).filter(([k]) => k !== 'shown');
  return parsed(AgentPriceItemAnswerSchema, Object.fromEntries(agent), name);
};

/** PoE1 has no recorded rates answer: its one rate, the league and the time are those of the recorded poe.ninja pass. */
export const recordedRates = (game: Game): RatesAnswer => {
  if (game === 'poe2') {
    return parsed(AgentRatesAnswerSchema, recordedAt(RATES_POE2, ['response']), 'rates');
  }
  const pass = parsed(AgentNinjaPricesAnswerSchema, recordedNinja('poe1').answer, 'ninja');
  return parsed(
    AgentRatesPoe1AnswerSchema,
    {
      ok: true,
      league: pass.league,
      fetchedAt: pass.fetchedAt,
      rates: { chaos: 1, divine: recordedAt(NINJA.poe1, ['divineChaos']) },
    },
    'PoE1 rates',
  );
};

type NinjaRecording<A> = { readonly items: readonly AgentNinjaItem[]; readonly answer: A };

const recordedNinja = (game: Game) => {
  const { items } = parsed(
    AgentNinjaPricesRequestSchema,
    recordedAt(NINJA[game], ['request']),
    'ninja',
  );
  return { items, answer: recordedAt(NINJA[game], ['response']) };
};

/** The recorded price of each item asked, under its own key. One that was not recorded gets the recorded `none`. */
const pricesOf = <P extends { readonly key: string; readonly match: string }>(
  asked: readonly AgentNinjaItem[],
  { items, answer }: NinjaRecording<readonly P[]>,
): readonly P[] =>
  asked.map((item) => {
    const at = items.findIndex((known) => isDeepStrictEqual({ ...known, key: item.key }, item));
    const price = answer[at] ?? answer.find((p) => p.match === 'none');
    return { ...(price ?? fail('no recorded price that is none')), key: item.key };
  });

const ninjaAnswer = ({ game, items: asked }: NinjaAsk): NinjaAnswer => {
  const { items, answer } = recordedNinja(game);
  if (game === 'poe1') {
    const pass = parsed(AgentNinjaPricesAnswerSchema, answer, 'ninja');
    return { ...pass, prices: pricesOf(asked, { items, answer: pass.prices }) };
  }
  const pass = parsed(AgentNinjaPricesPoe2AnswerSchema, answer, 'ninja');
  return { ...pass, prices: pricesOf(asked, { items, answer: pass.prices }) };
};

const searchAnswer = ({ game, offset = 0 }: SearchAsk): AgentSearchAnswer => {
  const first = recordedSearch(game === 'poe1' ? 'response' : 'poe2Response');
  if (offset === 0) {
    return first;
  }
  if (game === 'poe1' && offset === 1) {
    return recordedSearch('pageResponse');
  }
  return offset >= first.idsAvailable
    ? { ...recordedSearch('emptyPage'), league: first.league, queryId: first.queryId, offset }
    : fail(`no ${game} page is recorded at offset ${String(offset)}: play one with next()`);
};

const filtersAnswer = (ask: ItemFiltersAsk): AgentItemFiltersAnswer => {
  const cases = Object.values(
    parsed(MembersSchema, recordedAt(FILTERS[ask.game], ['cases']), 'filters'),
  ).map((c) => parsed(z.object({ request: z.unknown(), response: z.unknown() }), c, 'a case'));
  const same = cases.find(({ request }) => {
    const { mods, rarity } = parsed(AgentItemFiltersRequestSchema, request, 'a request');
    return rarity === ask.rarity && isDeepStrictEqual(mods, ask.mods);
  });
  return same === undefined
    ? fail('no recorded item has these lines: play an answer with next()')
    : parsed(AgentItemFiltersAnswerSchema, same.response, 'filters');
};

/** No copy a game writes: the names asked for and the lines kept, one a line. The real writer is the daemon's. */
const copyAnswer = ({ item, name, base, leaveOut }: ItemCopyAsk): ItemCopyAnswer => ({
  ok: true,
  text: [name, base, ...item.lines.map((l) => l.text).filter((t) => !leaveOut.includes(t))].join(
    '\n',
  ),
});

/** Records of the vendored item tables, in their words. */
const NAMES = {
  poe1: [
    { name: 'Mjölner', refName: 'Mjölner', kind: 'unique', bases: ['Gavel'] },
    { name: 'Maelström Staff', refName: 'Maelström Staff', kind: 'item', bases: [] },
  ],
  poe2: [
    { name: 'Headhunter', refName: 'Headhunter', kind: 'unique', bases: ['Heavy Belt'] },
    { name: 'Heavy Belt', refName: 'Heavy Belt', kind: 'item', bases: [] },
  ],
} as const satisfies Readonly<Record<Game, NamesAnswer['names']>>;

type RefusalFields = { readonly retryAfterS?: number; readonly spend?: Spend };

/** A refusal of the kind in the words. A bank with no wait named takes the recorded one, 120 s. */
export const refusal = (
  kind: MarketRefusal['kind'],
  { retryAfterS, spend = FREE }: RefusalFields = {},
): MarketRefusal => {
  switch (kind) {
    case 'bank': {
      const body = recordedAt(SEARCH, ['errors', 'budget', 'body']);
      const wait =
        retryAfterS ??
        parsed(AgentRefusalSchema, body, 'budget').retryAfterSec ??
        fail('the recorded bank names no wait');
      const text = `the bank says wait ${String(wait)} seconds`;
      return { ok: false, kind, text, retryAfterS: wait, spend };
    }
    case 'part-off':
      return { ok: false, kind, text: "the daemon's part trade is off", retryAfterS: null, spend };
    case 'no-league':
      return { ok: false, kind, text: 'no league is set', retryAfterS: null, spend };
    case 'ggg':
      return { ok: false, kind, text: 'GGG refused', retryAfterS: retryAfterS ?? null, spend };
    case 'other':
      return {
        ok: false,
        kind,
        text: 'archive unreachable',
        retryAfterS: retryAfterS ?? null,
        spend,
      };
  }
};

type MadeListing = {
  /** Letters and digits. Two looks that give one id found one listing. */
  readonly id: string;
  readonly amount: number;
  readonly currency: string;
  /** What the door converts itself, null for a currency it has no rate for. */
  readonly divine: number | null;
};

type MadeSearch = {
  readonly game: Game;
  readonly queryId: string;
  /** What the site counts. */
  readonly total: number;
  /** 0 by default. A later page comes from the archive and costs its fetch only. */
  readonly offset?: number;
  /** 0 by default. Above it the whole answer is the archive's and costs nothing. */
  readonly ageMinutes?: number;
  readonly listings: readonly MadeListing[];
};

/** A search answer of the test's own pages and prices, each with the item of a recorded listing. */
export const madeSearch = (o: MadeSearch): AgentSearchAnswer => {
  const { game, queryId, total, offset = 0, ageMinutes = 0 } = o;
  const recorded = recordedSearch(game === 'poe1' ? 'response' : 'poe2Response');
  const [like] = recorded.listings;
  const cached = offset > 0 || ageMinutes > 0;
  return parsed(
    AgentSearchAnswerSchema,
    {
      ...recorded,
      queryId,
      total,
      offset,
      idsAvailable: Math.min(total, 100),
      cached,
      ageMinutes,
      ...(cached ? { match: 'exact', replayOf: 1 } : {}),
      spend: {
        searches: cached ? 0 : 1,
        fetches: ageMinutes > 0 || o.listings.length === 0 ? 0 : 1,
      },
      listings: o.listings.map(({ id, amount, currency, divine }) => ({
        ...like,
        id,
        price: { amount, currency },
        divine,
        item: { ...like?.item, id },
      })),
    },
    `the made search ${queryId}`,
  );
};

/** A door that answers nobody until the test lets go. */
type HeldDoor = {
  /** The calls that wait now. An aborted one left. */
  readonly waiting: () => number;
  /** Lets the one that waits longest have its answer. */
  readonly letGo: () => void;
  /** Lets all have theirs, and the door is held no more. */
  readonly open: () => void;
};

type FakeDoor<Ask, Answer extends { readonly ok: true }> = {
  /** Every call so far in its order, the refused and the aborted ones included. */
  readonly asked: () => readonly Ask[];
  /** Plays these once each, in order, before the standing answer. */
  readonly next: (...answers: readonly MarketAnswer<Answer>[]) => void;
  /** Replaces the standing answer, which is the recorded one at first. */
  readonly standing: (answer: (ask: Ask) => MarketAnswer<Answer>) => void;
  readonly hold: () => HeldDoor;
};

const turnstile = () => {
  let held = false;
  let queue: readonly (() => void)[] = [];
  const letGo = (): void => {
    const [first, ...rest] = queue;
    queue = rest;
    first?.();
  };
  return {
    /** Resolves when the test lets go, or when the signal is aborted. */
    pass: async (signal: AbortSignal): Promise<void> => {
      if (!held) {
        return;
      }
      await new Promise<void>((resolve) => {
        const go = (): void => {
          signal.removeEventListener('abort', go);
          queue = queue.filter((waits) => waits !== go);
          resolve();
        };
        signal.addEventListener('abort', go);
        queue = [...queue, go];
      });
    },
    hold: (): HeldDoor => {
      held = true;
      return {
        waiting: () => queue.length,
        letGo,
        open: () => {
          held = false;
          while (queue.length > 0) {
            letGo();
          }
        },
      };
    },
  };
};

const fakeDoor = <Ask, Answer extends { readonly ok: true }>(
  recorded: (ask: Ask) => MarketAnswer<Answer>,
): { readonly call: MarketCall<Ask, Answer>; readonly door: FakeDoor<Ask, Answer> } => {
  const asked: Ask[] = [];
  const script: MarketAnswer<Answer>[] = [];
  const gate = turnstile();
  let standing = recorded;
  return {
    call: async (ask, signal) => {
      asked.push(ask);
      signal.throwIfAborted();
      // Taken before the wait: two held calls keep their own answers whichever goes first.
      const answer = script.shift() ?? standing(ask);
      await gate.pass(signal);
      signal.throwIfAborted();
      return answer;
    },
    door: {
      asked: () => [...asked],
      next: (...answers) => {
        script.push(...answers);
      },
      standing: (answer) => {
        standing = answer;
      },
      hold: gate.hold,
    },
  };
};

export type FakeMarket = {
  readonly port: MarketPort;
  readonly search: FakeDoor<SearchAsk, AgentSearchAnswer>;
  readonly price: FakeDoor<PriceAsk, PriceDoorAnswer>;
  readonly rates: FakeDoor<MarketCaller, RatesAnswer>;
  readonly ninja: FakeDoor<NinjaAsk, NinjaAnswer>;
  readonly itemFilters: FakeDoor<ItemFiltersAsk, AgentItemFiltersAnswer>;
  readonly itemCopy: FakeDoor<ItemCopyAsk, ItemCopyAnswer>;
  readonly names: FakeDoor<{ readonly game: Game }, NamesAnswer>;
  /** The calls of each door so far. */
  readonly calls: () => Readonly<Record<keyof MarketPort, number>>;
};

/** A market of its own for one test. */
export const fakeMarket = (): FakeMarket => {
  const search = fakeDoor<SearchAsk, AgentSearchAnswer>(searchAnswer);
  const price = fakeDoor<PriceAsk, PriceDoorAnswer>(({ game }) =>
    recordedPrice(game, game === 'poe1' ? 'itemText' : 'ringExalted'),
  );
  const rates = fakeDoor<MarketCaller, RatesAnswer>(({ game }) => recordedRates(game));
  const ninja = fakeDoor<NinjaAsk, NinjaAnswer>(ninjaAnswer);
  const itemFilters = fakeDoor<ItemFiltersAsk, AgentItemFiltersAnswer>(filtersAnswer);
  const itemCopy = fakeDoor<ItemCopyAsk, ItemCopyAnswer>(copyAnswer);
  const names = fakeDoor<{ readonly game: Game }, NamesAnswer>(({ game }) => ({
    ok: true,
    names: NAMES[game],
  }));
  return {
    port: {
      search: search.call,
      price: price.call,
      rates: rates.call,
      ninja: ninja.call,
      itemFilters: itemFilters.call,
      itemCopy: itemCopy.call,
      names: names.call,
    },
    search: search.door,
    price: price.door,
    rates: rates.door,
    ninja: ninja.door,
    itemFilters: itemFilters.door,
    itemCopy: itemCopy.door,
    names: names.door,
    calls: () => ({
      search: search.door.asked().length,
      price: price.door.asked().length,
      rates: rates.door.asked().length,
      ninja: ninja.door.asked().length,
      itemFilters: itemFilters.door.asked().length,
      itemCopy: itemCopy.door.asked().length,
      names: names.door.asked().length,
    }),
  };
};
