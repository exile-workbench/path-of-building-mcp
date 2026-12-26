// The My market loader of the Hub's screen and the overlay's widget (S15b R14-R18, R27, D-S15b-2): /status, /my-market, then the items of new listing ids once, no vue (D-S15bP-1).
import type { z } from 'zod';
import { LeagueIdSchema, type LeagueId, type ListingId } from '../common/ids.ts';
import type { ApiError } from '../error/api-error.ts';
import type { HubGame } from '../hub/screen.ts';
import { MyMarketItemsAnswerSchema, type ItemSummary } from '../sell/index.ts';
import { leagueOfGame } from '../settings/header-league.ts';
import { GAME_LABEL } from '../settings/league-notice.ts';
import { StatusSchema, type Status } from '../status/status.ts';
import { MyMarketAnswerSchema, type MyMarketAnswer } from './my-market.ts';

/** One read of the daemon as a page sees it: the Hub's `HubRead`, and the overlay's over main's `/ew/` routes. */
export type MarketRead<T> =
  | { readonly kind: 'ok'; readonly status: number; readonly value: T }
  | { readonly kind: 'refused'; readonly status: number; readonly error: ApiError | null }
  | { readonly kind: 'down'; readonly cause: string }
  | { readonly kind: 'unparsed'; readonly detail: string };

type Ready = {
  readonly kind: 'ready';
  readonly league: LeagueId;
  readonly answer: MyMarketAnswer;
  readonly items: ReadonlyMap<ListingId, ItemSummary | null>;
  readonly off: readonly string[];
  readonly nowMs: number;
};

export type MyMarketState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no-league' }
  | { readonly kind: 'error'; readonly text: string; readonly off: readonly string[] }
  | Ready;

export type MyMarketLoaderDeps = {
  readonly read: <T>(path: string, schema: z.ZodType<T>) => Promise<MarketRead<T>>;
  readonly readErrorText: (r: MarketRead<unknown>) => string;
  readonly nowMs: () => number;
  /** S31 R3: the screen's game, sent on every data path. Absent: PoE2, its paths without `game` (D-S31P-1). */
  readonly game?: HubGame;
};

export type MyMarketLoader = {
  readonly start: () => void;
  readonly poll: () => void;
  readonly resync: () => void;
  readonly dispose: () => void;
  readonly state: () => MyMarketState;
  readonly onChange: (listener: () => void) => () => void;
};

// One loader's memory: no module-level state (the spec's runtime lifecycle).
type Mem = {
  readonly current: MyMarketState;
  readonly league: LeagueId | null;
  readonly off: readonly string[];
  /** Every id answered once: an answered null stays null until a resync (R14). */
  readonly items: ReadonlyMap<ListingId, ItemSummary | null>;
  readonly seq: number;
  readonly disposed: boolean;
};

type Box = {
  readonly deps: MyMarketLoaderDeps;
  readonly listeners: Set<() => void>;
  readonly get: () => Mem;
  readonly set: (patch: Partial<Mem>) => void;
};

const WORKERS = ['shop-watch', 'market-watch'] as const;

/** The worker Badges, in head order: each of the game's workers absent from /status or disabled (D-S15b-11). */
const offOf = (status: Status, game: HubGame): readonly string[] =>
  WORKERS.filter(
    (worker) => !status.workers.some((w) => w.name === `${worker}-${game}` && w.enabled),
  );

const gameOf = (deps: MyMarketLoaderDeps): HubGame => deps.game ?? 'poe2';

/** The query of both data paths, `game` first when the loader holds one. */
const queryOf = (deps: MyMarketLoaderDeps, league: LeagueId): string => {
  const game = deps.game === undefined ? '' : `game=${deps.game}&`;
  return `${game}league=${encodeURIComponent(league)}`;
};

// Only the newest request of a live loader writes state (R15, R16).
const live = (box: Box, mine: number): boolean => {
  const { disposed, seq } = box.get();
  return !disposed && mine === seq;
};

const paint = (box: Box, mine: number, next: MyMarketState): void => {
  if (!live(box, mine)) {
    return;
  }
  box.set({ current: next });
  for (const listener of box.listeners) {
    listener();
  }
};

const fail = (box: Box, mine: number, text: string): void => {
  paint(box, mine, { kind: 'error', text, off: box.get().off });
};

// The items of the answer's ids the map lacks, one request; a failed read leaves them out, so the next poll asks again (R14, B-W3).
const withItems = async (
  box: Box,
  league: LeagueId,
  answer: MyMarketAnswer,
): Promise<ReadonlyMap<ListingId, ItemSummary | null>> => {
  const known = box.get().items;
  const fresh = answer.rows.map((row) => row.listingId).filter((id) => !known.has(id));
  if (fresh.length === 0) {
    return known;
  }
  const path = `/hub/data/my-market/items?${queryOf(box.deps, league)}`;
  const r = await box.deps.read(path, MyMarketItemsAnswerSchema);
  if (r.kind !== 'ok') {
    return known;
  }
  const next = new Map(known);
  const found = new Map(r.value.items.map((e) => [e.listingId, e.item]));
  for (const id of fresh) {
    next.set(id, found.get(id) ?? null);
  }
  return next;
};

// /my-market then the new ids' items, one paint.
const marketRead = async (box: Box, mine: number, league: LeagueId): Promise<void> => {
  const path = `/my-market?${queryOf(box.deps, league)}`;
  const r = await box.deps.read(path, MyMarketAnswerSchema);
  if (!live(box, mine)) {
    return;
  }
  if (r.kind !== 'ok') {
    fail(box, mine, box.deps.readErrorText(r));
    return;
  }
  const items = await withItems(box, league, r.value);
  if (!live(box, mine)) {
    return;
  }
  box.set({ items });
  const { off } = box.get();
  paint(box, mine, { kind: 'ready', league, answer: r.value, items, off, nowMs: box.deps.nowMs() });
};

// /status, then the market: mount, resync (the item map re-asked whole), and a poll while no league is held.
const fullRead = async (box: Box, mine: number): Promise<void> => {
  const r = await box.deps.read('/status', StatusSchema);
  if (!live(box, mine)) {
    return;
  }
  if (r.kind !== 'ok') {
    fail(box, mine, box.deps.readErrorText(r));
    return;
  }
  const game = gameOf(box.deps);
  box.set({ off: offOf(r.value, game), items: new Map() });
  const name = leagueOfGame(game, r.value.config);
  if (name === '') {
    box.set({ league: null });
    paint(box, mine, { kind: 'no-league' });
    return;
  }
  const parsed = LeagueIdSchema.safeParse(name);
  if (!parsed.success) {
    fail(box, mine, `the ${GAME_LABEL[game]} league "${name}" is not a league name`);
    return;
  }
  box.set({ league: parsed.data });
  await marketRead(box, mine, parsed.data);
};

// A new request: it alone may paint until the next one starts.
const run = (box: Box, task: (mine: number) => Promise<void>): void => {
  const mine = box.get().seq + 1;
  box.set({ seq: mine });
  task(mine).catch((cause: unknown) => {
    fail(box, mine, `the My market read failed: ${String(cause)}`);
  });
};

export const createMyMarketLoader = (deps: MyMarketLoaderDeps): MyMarketLoader => {
  let mem: Mem = {
    current: { kind: 'loading' },
    league: null,
    off: [],
    items: new Map(),
    seq: 0,
    disposed: false,
  };
  const box: Box = {
    deps,
    listeners: new Set(),
    get: () => mem,
    set: (patch) => {
      mem = { ...mem, ...patch };
    },
  };
  const full = async (mine: number): Promise<void> => fullRead(box, mine);
  return {
    start: () => {
      run(box, full);
    },
    poll: () => {
      const { league } = box.get();
      run(box, async (mine) => (league === null ? full(mine) : marketRead(box, mine, league)));
    },
    resync: () => {
      run(box, full);
    },
    dispose: () => {
      box.set({ disposed: true });
      box.listeners.clear();
    },
    state: () => box.get().current,
    onChange: (listener) => {
      box.listeners.add(listener);
      return () => {
        box.listeners.delete(listener);
      };
    },
  };
};
