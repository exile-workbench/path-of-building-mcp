// How a replace ends, after its last step, after a failure and after a stop (S43 R29 step 7, R29b): the captured old file gets its name back, or its bytes go into `copies\`, and only then does it go.
import { randomUUID } from 'node:crypto';
import { win32 } from 'node:path';
import { codeOf, reasonOf, removeIfPossible } from '../files/json-file.ts';
import {
  type BrokenRecord,
  patiently,
  pathKey,
  type PendingReplace,
  type SavedFile,
  type SaveFiles,
  type SaveRecord,
  type SaveRecords,
  sha256Of,
  type Wait,
  writeWhole,
} from './records.ts';

/** Runs a work after the earlier ones of its key: `createChains().inTurn`. */
type InTurn = <T>(key: string, work: () => Promise<T>) => Promise<T>;

export type SaveDeps = {
  readonly files: SaveFiles;
  /** The daemon's data folder: records, copies and exports stand in `pob` under it. */
  readonly dataDir: string;
  readonly clock: { readonly nowMs: () => number };
  readonly wait: Wait;
  readonly inTurn: InTurn;
};

/** The old bytes in `copies\`. */
export type KeptCopy = { readonly path: string; readonly sha256: string };

/** A record whose replace has not ended. */
export type OpenRecord = SaveRecord & { readonly pending: PendingReplace };

export type Finished = {
  /** The files whose replace was brought to its end now. */
  readonly finished: readonly string[];
  /** What cannot be ended now: its bytes stand where they stood, and the next start or save tries again. */
  readonly waiting: readonly { readonly path: string; readonly reason: string }[];
  readonly broken: readonly BrokenRecord[];
};

export type PendingWork = {
  /** Puts the bytes of an old file into `copies\` under a name that is free. */
  readonly keepCopy: (target: string, bytes: Uint8Array) => Promise<KeptCopy>;
  /** Removes the captured file once `copies\` holds its bytes as they are now. Answers the copy that does. */
  readonly retire: (record: OpenRecord, kept: KeptCopy | null) => Promise<KeptCopy>;
  /** Gives the captured file its name back, or retires it when the name is taken. Answers the copy, if there is one. */
  readonly settle: (record: OpenRecord, kept: KeptCopy | null) => Promise<KeptCopy | null>;
  /** Ends the record, and answers whether the new file has the name: the bytes there say it. */
  readonly close: (record: OpenRecord) => Promise<'named' | 'not named'>;
  /** The record of a path with no replace open on it. An open one is finished first; when that cannot be done, it throws. */
  readonly settled: (path: string) => Promise<SaveRecord | null>;
  /** At the module's start, before the first save. */
  readonly finishPending: () => Promise<Finished>;
};

const MAX_NAMES = 1000;

// The first free name of `name`, `name.2`, and on: `take` answers false for a taken one.
export const firstFree = async (
  nameOf: (count: string) => string,
  take: (name: string) => Promise<boolean>,
): Promise<string> => {
  for (let count = 1; count <= MAX_NAMES; count += 1) {
    const name = nameOf(count === 1 ? '' : `.${String(count)}`);
    if (await take(name)) {
      return name;
    }
  }
  throw new Error(`there are ${String(MAX_NAMES)} files of this name already`);
};

/** Links, or answers false when the name is taken. */
export const linkIfFree = async (files: SaveFiles, from: string, to: string): Promise<boolean> => {
  try {
    await files.linkNoReplace(from, to);
    return true;
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      return false;
    }
    throw error;
  }
};

/** A name no save used before, for a file that is not whole yet. PoB lists `*.xml` only (R27). */
export const tempName = (): string => `ew-${randomUUID()}.tmp`;

// 20261214T052200Z: a colon stands in no file name.
const utcName = (ms: number): string =>
  new Date(ms).toISOString().replace(/\.\d+/u, '').replaceAll(/[-:]/gu, '');

const isOpen = (record: SaveRecord): record is OpenRecord => record.pending !== null;

/**
 * Puts the bytes of an old file into `<dataDir>\pob\copies` as `<target's name>.<UTC stamp>[.n].xml`, a name that is free.
 * The module's own saves and S46's renewal of PoB2's pass (the daemon hands it in as a port) keep their copies here.
 */
export const keepCopyIn = async (
  deps: Pick<SaveDeps, 'files' | 'dataDir' | 'clock'>,
  target: string,
  bytes: Uint8Array,
): Promise<KeptCopy> => {
  const { files, dataDir, clock } = deps;
  const dir = win32.join(dataDir, 'pob', 'copies');
  const temp = win32.join(dir, tempName());
  const stem = `${win32.parse(target).name}.${utcName(clock.nowMs())}`;
  await files.makeDir(dir);
  try {
    await writeWhole(files, temp, bytes);
    const path = await firstFree(
      (count) => win32.join(dir, `${stem}${count}.xml`),
      async (name) => linkIfFree(files, temp, name),
    );
    return { path, sha256: sha256Of(bytes) };
  } finally {
    await removeIfPossible(files, temp);
  }
};

export type PruneAsk = {
  /** The file whose copies are pruned: only `<its name>.<UTC stamp>[.n].xml` is looked at. */
  readonly target: string;
  /** The copy just written: never removed, and one of the `keep`. */
  readonly spare: string;
  readonly keep: number;
  /** Whether these bytes are a copy of the target: a build that happens to share its name is left alone. */
  readonly isCopy: (bytes: Uint8Array) => boolean;
  /** A file over this size is not read and stays. */
  readonly maxBytes: number;
  /** Ends the prune: what is not done by then stays, and a hung disk call is given up. */
  readonly signal: AbortSignal;
};

/** One disk call, given up when the signal ends: a hung folder never holds the caller. */
const inTime = async <T>(signal: AbortSignal, call: () => Promise<T>): Promise<T> => {
  if (signal.aborted) {
    throw new Error('aborted');
  }
  const ended = Promise.withResolvers<never>();
  const onAbort = (): void => {
    ended.reject(new Error('aborted'));
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    // The race holds a handler on the call, so a late failure of a given-up call is never unhandled.
    return await Promise.race([call(), ended.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
};

export type Pruned = {
  readonly removed: readonly string[];
  /** What could not be listed, read or removed; it stays. */
  readonly failed: readonly { readonly path: string; readonly reason: string }[];
};

// After `<name>.`: the stamp `keepCopyIn` writes, the counter `firstFree` adds, `.xml`.
const COPY_REST = /^(\d{8}T\d{6}Z)(?:\.(\d+))?\.xml$/iu;

/** The copy's place in time by its name (a stamp, then the counter), null when the name is no copy of `stem`. */
const copyOrder = (stem: string, name: string): readonly [string, number] | null => {
  const head = `${stem}.`;
  if (
    name.length <= head.length ||
    name.slice(0, head.length).toLowerCase() !== head.toLowerCase()
  ) {
    return null;
  }
  const match = COPY_REST.exec(name.slice(head.length));
  return match?.[1] === undefined ? null : [match[1].toUpperCase(), Number(match[2] ?? '1')];
};

/**
 * S46 R7: keeps the newest `keep` copies of `target` in `<dataDir>\pob\copies`, by the stamp and counter in their names,
 * the spare always among them, and removes the older ones. Never throws: what fails is answered and stays.
 */
export const pruneCopiesIn = async (
  deps: {
    readonly files: Pick<SaveFiles, 'listNames' | 'fileStamp' | 'readBytes' | 'removeFile'>;
    readonly dataDir: string;
  },
  ask: PruneAsk,
): Promise<Pruned> => {
  const { files } = deps;
  const { signal } = ask;
  const dir = win32.join(deps.dataDir, 'pob', 'copies');
  const stem = win32.parse(ask.target).name;
  const failed: { path: string; reason: string }[] = [];
  const named: { path: string; order: readonly [string, number] }[] = [];
  try {
    for (const name of await inTime(signal, async () => files.listNames(dir))) {
      const order = copyOrder(stem, name);
      const path = win32.join(dir, name);
      if (order !== null && pathKey(path) !== pathKey(ask.spare)) {
        named.push({ path, order });
      }
    }
  } catch (error) {
    // Nothing listed is nothing removed: the folder is named in `failed`.
    failed.push({ path: dir, reason: reasonOf(error) });
  }
  const copies: string[] = [];
  for (const { path } of named.toSorted(({ order: [a, m] }, { order: [b, n] }) =>
    a === b ? n - m : Number(a < b) - Number(a > b),
  )) {
    try {
      const { sizeBytes } = await inTime(signal, async () => files.fileStamp(path));
      if (
        sizeBytes <= ask.maxBytes &&
        ask.isCopy(await inTime(signal, async () => files.readBytes(path)))
      ) {
        copies.push(path);
      }
    } catch (error) {
      failed.push({ path, reason: reasonOf(error) });
    }
  }
  const removed: string[] = [];
  for (const path of copies.slice(Math.max(ask.keep - 1, 0))) {
    try {
      await inTime(signal, async () => files.removeFile(path));
      removed.push(path);
    } catch (error) {
      failed.push({ path, reason: reasonOf(error) });
    }
  }
  return { removed, failed };
};

class FolderPendingWork implements PendingWork {
  readonly #deps: SaveDeps;
  readonly #records: SaveRecords;

  constructor(deps: SaveDeps, records: SaveRecords) {
    this.#deps = deps;
    this.#records = records;
  }

  readonly keepCopy: PendingWork['keepCopy'] = async (target, bytes) =>
    keepCopyIn(this.#deps, target, bytes);

  // Read once more right before it goes: a program that held the file open over the capture can still write into it.
  readonly retire: PendingWork['retire'] = async ({ path, pending }, kept) => {
    const { files, wait } = this.#deps;
    const bytes = await files.readBytes(pending.capturedAs);
    const copy = kept?.sha256 === sha256Of(bytes) ? kept : await this.keepCopy(path, bytes);
    await patiently(wait, async () => files.removeFile(pending.capturedAs));
    return copy;
  };

  readonly settle: PendingWork['settle'] = async (record, kept) => {
    const { files, wait } = this.#deps;
    const { capturedAs } = record.pending;
    if ((await files.kind(capturedAs)) !== 'file') {
      return kept;
    }
    if (!(await patiently(wait, async () => linkIfFree(files, capturedAs, record.path)))) {
      return this.retire(record, kept);
    }
    await patiently(wait, async () => files.removeFile(capturedAs));
    return kept;
  };

  readonly close: PendingWork['close'] = async ({ path, saved, pending }) => {
    const now = await this.#present(path, pending.next);
    await this.#records.write({ path, saved: now ?? saved, pending: null });
    return now === null ? 'not named' : 'named';
  };

  readonly settled: PendingWork['settled'] = async (path) => {
    const read = await this.#records.read(path);
    if (read.kind === 'unreadable') {
      throw new Error(`the record of this file cannot be read: ${read.reason}`);
    }
    if (read.kind !== 'value') {
      return null;
    }
    if (!isOpen(read.value)) {
      return read.value;
    }
    await this.#finish(read.value);
    return this.settled(path);
  };

  readonly finishPending: PendingWork['finishPending'] = async () => {
    const { records, broken } = await this.#records.all();
    const finished: string[] = [];
    const waiting: { path: string; reason: string }[] = [];
    for (const record of records.filter(isOpen)) {
      const { path } = record;
      try {
        await this.#deps.inTurn(pathKey(path), async () => this.#finish(record));
        finished.push(path);
      } catch (error) {
        waiting.push({ path, reason: reasonOf(error) });
      }
    }
    return { finished, waiting, broken };
  };

  // A drive that is not there now would read as "nothing was captured", and the record would go.
  async #finish(record: OpenRecord): Promise<void> {
    if ((await this.#deps.files.kind(win32.dirname(record.path))) !== 'dir') {
      throw new Error('the folder of this file is not there now');
    }
    await this.settle(record, null);
    await this.close(record);
  }

  // The new file as it stands, null when the name holds other bytes or none.
  async #present(path: string, next: PendingReplace['next']): Promise<SavedFile | null> {
    const { files } = this.#deps;
    if ((await files.kind(path)) !== 'file') {
      return null;
    }
    const stamp = await files.fileStamp(path);
    return sha256Of(await files.readBytes(path)) === next.sha256 ? { ...next, ...stamp } : null;
  }
}

export const createPendingWork = (deps: SaveDeps, records: SaveRecords): PendingWork =>
  new FolderPendingWork(deps, records);
