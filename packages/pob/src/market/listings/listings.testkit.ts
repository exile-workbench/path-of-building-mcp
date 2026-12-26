// The listings folder in memory, a clock moved by hand and recorded listings to store in it (S42 R27, R28). Test code only.
import { basename } from 'node:path';
import { LeagueIdSchema, type Game } from '@exile-workbench/contracts';
import type { BuildFiles } from '../../builds/build-store.ts';
import { recordedSearch } from '../market.testkit.ts';
import type { StoredListing } from '../types.ts';
import { createListingStore, type ListingStore } from './store.ts';

const MINUTE_MS = 60_000;
export const DAY_MS: number = 24 * 60 * MINUTE_MS;

/** 2026-10-18 07:30 UTC. */
export const START_MS = 1_792_308_600_000;

const failure = (code: string): Error => Object.assign(new Error(`${code}: planted`), { code });

type ListingsFolder = {
  /** Every file by its name. */
  readonly held: Map<string, string>;
  /** The disk calls that fail with EBUSY, by the name of the call. */
  readonly failing: Set<keyof BuildFiles>;
  readonly files: BuildFiles;
  readonly nowMs: () => number;
  readonly advance: (ms: number) => void;
  /** A store that starts now over the same folder. */
  readonly start: () => ListingStore;
};

// Every call gives its turn away once, so two calls that are not kept apart meet in the middle.
export const listingsFolder = (): ListingsFolder => {
  const held = new Map<string, string>();
  const failing = new Set<keyof BuildFiles>();
  const time = { ms: START_MS };
  const call = async (what: keyof BuildFiles): Promise<void> => {
    await Promise.resolve();
    if (failing.has(what)) {
      throw failure('EBUSY');
    }
  };
  const textOf = (path: string): string => {
    const text = held.get(basename(path));
    if (text === undefined) {
      throw failure('ENOENT');
    }
    return text;
  };
  const files: BuildFiles = {
    makeDir: async () => call('makeDir'),
    listNames: async () => {
      await call('listNames');
      return [...held.keys()];
    },
    readBytes: async (path) => {
      await call('readBytes');
      return Buffer.from(textOf(path));
    },
    writeBytes: async (path, bytes) => {
      await call('writeBytes');
      held.set(basename(path), Buffer.from(bytes).toString());
    },
    replaceFile: async (from, to) => {
      await call('replaceFile');
      held.set(basename(to), textOf(from));
      held.delete(basename(from));
    },
    removeFile: async (path) => {
      await call('removeFile');
      held.delete(basename(path));
    },
  };
  const nowMs = (): number => time.ms;
  return {
    held,
    failing,
    files,
    nowMs,
    advance: (ms) => {
      time.ms += ms;
    },
    start: () => createListingStore({ files, dir: 'D:\\data\\pob\\listings', clock: { nowMs } }),
  };
};

type Seen = Omit<StoredListing, 'handle'>;

/** The first recorded listing of the game, seen at the start unless `over` says otherwise. */
export const seenListing = (over: Partial<Seen> = {}, game: Game = 'poe2'): Seen => {
  const { listings, queryId } = recordedSearch(game === 'poe1' ? 'response' : 'poe2Response');
  const [listing] = listings;
  if (listing?.price === undefined || listing.price === null) {
    throw new Error('the recorded search holds no listing with a price');
  }
  return {
    game,
    league: LeagueIdSchema.parse(game === 'poe1' ? 'Allflame' : 'Forbidden Rites'),
    listingId: listing.id,
    item: listing.item,
    price: listing.price,
    seenAtMs: START_MS,
    listedAt: listing.age,
    queryId,
    ...over,
  };
};

/** Stores it and answers the handle. */
export const stored = async (store: ListingStore, seen: Seen): Promise<string> => {
  const put = await store.put(seen);
  if (!put.ok) {
    throw new Error(put.error);
  }
  return put.value;
};
