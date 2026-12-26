// The stored listings (Repository, S42 R27, R28): one JSON file per handle, written by a temp file and a rename, 7 days after it was last seen and at most 2,000 of them.
import { join } from 'node:path';
import {
  GameSchema,
  LeagueIdSchema,
  ListingIdSchema,
  MoneySchema,
  QueryIdSchema,
  type Result,
} from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../../answers/answer.ts';
import { ordinal } from '../../builds/build-id.ts';
import type { BrokenBuildFile, BuildFiles } from '../../builds/build-store.ts';
import { createChains } from '../../files/chains.ts';
import { readJsonFile, reasonOf, removeIfPossible, type JsonFile } from '../../files/json-file.ts';
import type { ItemSource } from '../../items/items.ts';
import { whenText } from '../price/answer.ts';
import type { ListingHandle, StoredListing } from '../types.ts';
import { handleOf, isHandle } from './handle.ts';

/** R27: how many listings are kept. */
export const MAX_LISTINGS = 2000;
const KEPT_DAYS = 7;
const KEPT_MS = KEPT_DAYS * 24 * 60 * 60 * 1000;

const StoredListingSchema: z.ZodType<StoredListing> = z.strictObject({
  handle: z.custom<ListingHandle>((value) => typeof value === 'string' && isHandle(value)),
  game: GameSchema,
  league: LeagueIdSchema,
  listingId: ListingIdSchema,
  item: z.record(z.string(), z.unknown()),
  price: MoneySchema,
  seenAtMs: z.number(),
  listedAt: z.string().nullable(),
  queryId: QueryIdSchema,
});

/** What a handle stands for, or which way it gives nothing. */
export type ListingLookup =
  | { readonly kind: 'listing'; readonly listing: StoredListing }
  /** Never stored, or removed since. */
  | { readonly kind: 'unknown' }
  | { readonly kind: 'expired'; readonly seenAtMs: number }
  | { readonly kind: 'broken'; readonly reason: string }
  /** The disk does not give the file now, which says nothing about the listing. */
  | { readonly kind: 'unreadable'; readonly reason: string };

export type ListingStore = {
  /**
   * Stores a listing as a look saw it and answers its handle. One stored by a newer look keeps that price and time.
   * The error says why it is not stored: its row is then printed without a handle.
   */
  readonly put: (seen: Omit<StoredListing, 'handle'>) => Promise<Result<ListingHandle, string>>;
  readonly get: (handle: string) => Promise<ListingLookup>;
  /** The files of the folder that give no listing, or that could not be removed. */
  readonly broken: () => Promise<readonly BrokenBuildFile[]>;
};

type ListingStoreDeps = {
  readonly files: BuildFiles;
  readonly dir: string;
  readonly clock: { readonly nowMs: () => number };
};

const FILE = /^(?<handle>L[0-9a-f]{10})\.json$/u;
const TEMP_FILE = /^L[0-9a-f]{10}\.json\.tmp$/u;
const fileOf = (handle: ListingHandle): string => `${handle}.json`;

/** The one chain of this folder: one writer at a time. */
const FOLDER = 'listings';

const notStored = (error: unknown): Result<never, string> => ({
  ok: false,
  error: `the listing cannot be stored now: ${reasonOf(error)}`,
});

class FolderListingStore implements ListingStore {
  readonly #deps: ListingStoreDeps;
  readonly #chains = createChains();
  /** When each stored listing was last seen. */
  readonly #seen = new Map<ListingHandle, number>();
  readonly #broken = new Map<string, string>();
  #opened = false;

  constructor(deps: ListingStoreDeps) {
    this.#deps = deps;
  }

  readonly put: ListingStore['put'] = async (seen) => {
    const handle = handleOf(seen.listingId, seen.item);
    try {
      await this.#inTurn(async () => {
        if ((this.#seen.get(handle) ?? -Infinity) <= seen.seenAtMs) {
          await this.#write({ handle, ...seen });
          await this.#dropOld(handle);
        }
      });
      return { ok: true, value: handle };
    } catch (error) {
      return notStored(error);
    }
  };

  // Reads its one file alone: the folder is not walked for it.
  readonly get: ListingStore['get'] = async (handle) => {
    if (!isHandle(handle)) {
      return { kind: 'unknown' };
    }
    const read = await this.#chains.inTurn(FOLDER, async () => this.#read(handle));
    switch (read.kind) {
      case 'value':
        return this.#isOld(read.value.seenAtMs)
          ? { kind: 'expired', seenAtMs: read.value.seenAtMs }
          : { kind: 'listing', listing: read.value };
      case 'absent':
        return { kind: 'unknown' };
      case 'broken':
      case 'unreadable':
        return read;
    }
  };

  readonly broken: ListingStore['broken'] = async () =>
    this.#inTurn(() => [...this.#broken].map(([file, reason]) => ({ file, reason })));

  async #inTurn<T>(work: () => T | Promise<T>): Promise<T> {
    return this.#chains.inTurn(FOLDER, async () => {
      if (!this.#opened) {
        await this.#open();
      }
      return work();
    });
  }

  // Once, at the first write. A folder that cannot be read fails that call, the next one tries again.
  async #open(): Promise<void> {
    const { files, dir } = this.#deps;
    await files.makeDir(dir);
    const names = await files.listNames(dir);
    for (const temp of names.filter((name) => TEMP_FILE.test(name))) {
      await this.#remove(temp);
    }
    const handles = names.flatMap((name) => {
      const handle = FILE.exec(name)?.groups?.['handle'] ?? '';
      return isHandle(handle) ? [handle] : [];
    });
    await Promise.all(
      handles.map(async (handle) => {
        const read = await this.#read(handle);
        if (read.kind === 'value') {
          this.#seen.set(handle, read.value.seenAtMs);
        } else if (read.kind !== 'absent') {
          this.#broken.set(fileOf(handle), read.reason);
        }
      }),
    );
    this.#opened = true;
  }

  async #read(handle: ListingHandle): Promise<JsonFile<StoredListing>> {
    const { files, dir } = this.#deps;
    const path = join(dir, fileOf(handle));
    const what = 'stored listing';
    const read = await readJsonFile(files, { path, schema: StoredListingSchema, what });
    return read.kind === 'value' && read.value.handle !== handle
      ? { kind: 'broken', reason: 'it holds the listing of another file name' }
      : read;
  }

  async #write(listing: StoredListing): Promise<void> {
    const { files, dir } = this.#deps;
    const file = fileOf(listing.handle);
    const path = join(dir, file);
    await files.writeBytes(`${path}.tmp`, new TextEncoder().encode(JSON.stringify(listing)));
    await files.replaceFile(`${path}.tmp`, path);
    this.#broken.delete(file);
    this.#seen.set(listing.handle, listing.seenAtMs);
  }

  #isOld(seenAtMs: number): boolean {
    return this.#deps.clock.nowMs() - seenAtMs > KEPT_MS;
  }

  // The one that was just written stays: its caller was told that it is held.
  async #dropOld(written: ListingHandle): Promise<void> {
    const over = this.#seen.size - MAX_LISTINGS;
    const others = [...this.#seen].filter(([handle]) => handle !== written);
    const gone =
      over > 0
        ? others
            .toSorted(([a, seenA], [b, seenB]) => (seenA === seenB ? ordinal(a, b) : seenA - seenB))
            .filter(([, seenAtMs], at) => at < over || this.#isOld(seenAtMs))
        : others.filter(([, seenAtMs]) => this.#isOld(seenAtMs));
    for (const [handle] of gone) {
      if (await this.#remove(fileOf(handle))) {
        this.#seen.delete(handle);
      }
    }
  }

  // A file that does not go fails no call: it is named, and the next write tries again.
  async #remove(file: string): Promise<boolean> {
    const { files, dir } = this.#deps;
    const stays = await removeIfPossible(files, join(dir, file));
    if (stays === null) {
      this.#broken.delete(file);
    } else {
      this.#broken.set(file, `it cannot be removed: ${stays}`);
    }
    return stays === null;
  }
}

export const createListingStore = (deps: ListingStoreDeps): ListingStore =>
  new FolderListingStore(deps);

const KEPT = 'a listing is kept 7 days after it was last seen, at most 2,000 of them';
const AGAIN = 'a new search of the same slot gives its listings new handles';

/** Why a handle gives no listing, and which of the ways it is (R28). */
export const lookupRefusal = (
  handle: string,
  lookup: Exclude<ListingLookup, { readonly kind: 'listing' }>,
  nowMs: number,
): Refusal => {
  switch (lookup.kind) {
    case 'unknown':
      return {
        code: 'unknown-handle',
        message: `No listing "${handle}" is held: ${KEPT}.`,
        hint: `a handle is L and 10 hex digits as the answers print it, its case counts. Otherwise ${AGAIN}`,
      };
    case 'expired': {
      const message = `The listing "${handle}" expired, it was last seen ${whenText(lookup.seenAtMs, nowMs)}: ${KEPT}.`;
      return { code: 'unknown-handle', message, hint: AGAIN };
    }
    case 'broken': {
      const message = `The file of the listing "${handle}" is broken: ${lookup.reason}.`;
      return { code: 'unknown-handle', message, hint: AGAIN };
    }
    case 'unreadable':
      return {
        code: 'file-unreadable',
        message: `The listing "${handle}" cannot be read now: ${lookup.reason}. Whether it is held is not known.`,
        hint: String.raw`try the same call again: the listings are files under pob\listings in the data folder`,
      };
  }
};

/** The source of the item ids that begin with `L` (R27, S41 R5a). `textOf` gives PoB's own text of the item, or why it reads none. */
export const listingSource =
  (
    {
      listings,
      nowMs,
    }: { readonly listings: Pick<ListingStore, 'get'>; readonly nowMs: () => number },
    textOf: (listing: StoredListing) => Promise<Result<string, string>>,
  ): ItemSource =>
  async (id) => {
    const found = await listings.get(id);
    if (found.kind === 'listing') {
      const text = await textOf(found.listing);
      return text.ok
        ? { ok: true, game: found.listing.game, text: text.value }
        : {
            ok: false,
            code: 'unknown-handle',
            message: `The listing "${id}" is held, and Path of Building gives no text of its item: ${text.error}`,
          };
    }
    const { message } = lookupRefusal(id, found, nowMs());
    return { ok: false, code: 'unknown-handle', message };
  };
