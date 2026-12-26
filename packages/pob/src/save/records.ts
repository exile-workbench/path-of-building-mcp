// The save records of the module (Repository, S43 R30): one JSON file per saved path, with the bytes the module wrote last and the replace that has not ended. Also the disk calls of a save and the two ways every write of one is made: whole, and patient.
import { createHash } from 'node:crypto';
import { win32 } from 'node:path';
import { z } from 'zod';
import type { FileStamp } from '../builds/build.ts';
import type { BuildFiles } from '../builds/build-store.ts';
import type { BuildFileReader } from '../builds/read-build.ts';
import { codeOf, readJsonFile, reasonOf, type JsonFile } from '../files/json-file.ts';

/** The disk calls of a save: the daemon's fs adapter's, with `replaceFile` of S40 and `writeFlushed`, which is new to it. */
export type SaveFiles = Omit<BuildFiles, 'writeBytes'> &
  Pick<BuildFileReader, 'kind' | 'fileStamp'> & {
    /** Writes the whole file and has the disk hold it before it answers (R29a). */
    readonly writeFlushed: (path: string, bytes: Uint8Array) => Promise<void>;
    /** Gives `to` the file of `from`, and fails with EEXIST when `to` exists. */
    readonly linkNoReplace: (from: string, to: string) => Promise<void>;
    /** The system's final path of the nearest existing ancestor, the rest appended. */
    readonly realPath: (path: string) => string;
  };

/** For whom a file is written: the build, and the user's own words that let their file be replaced. */
export type WrittenFor = { readonly buildId: string; readonly ownerWords: string | null };

/** The bytes the module wrote last: the file is its own only while it holds them (D-S43-4). */
export type SavedFile = WrittenFor & FileStamp & { readonly sha256: string };

/** A replace that began and has not ended (R29). */
export type PendingReplace = {
  /** Where the old file stands from the capture on. */
  readonly capturedAs: string;
  /** Of the old file. */
  readonly sha256: string;
  readonly next: WrittenFor & { readonly sha256: string };
};

export type SaveRecord = {
  /** The real path. */
  readonly path: string;
  readonly saved: SavedFile | null;
  readonly pending: PendingReplace | null;
};

export type BrokenRecord = { readonly file: string; readonly reason: string };

export type SaveRecords = {
  readonly read: (path: string) => Promise<JsonFile<SaveRecord>>;
  /** A record that says nothing any more is removed. */
  readonly write: (record: SaveRecord) => Promise<void>;
  /** Every record, and the files that give none, named with their bytes left alone. */
  readonly all: () => Promise<{
    readonly records: readonly SaveRecord[];
    readonly broken: readonly BrokenRecord[];
  }>;
};

export const sha256Of = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

// The same values as the settings file (`packages/store/src/settings/atomic-write.ts`).
const RETRIES = 3;
const RETRY_MS = 50;
const HELD: readonly (string | null)[] = ['EBUSY', 'EPERM', 'EACCES'] as const;

export type Wait = (ms: number) => Promise<void>;

/** Does a disk call again while another program holds the file (R29b): 3 times more, 50 ms apart. */
export const patiently = async <T>(wait: Wait, call: () => Promise<T>): Promise<T> => {
  for (let retry = 0; ; retry += 1) {
    try {
      return await call();
    } catch (error) {
      if (retry >= RETRIES || !HELD.includes(codeOf(error))) {
        throw error;
      }
    }
    await wait(RETRY_MS);
  }
};

/** Writes a new file and proves that the disk gives the same bytes back (R27). */
export const writeWhole = async (
  files: SaveFiles,
  path: string,
  bytes: Uint8Array,
): Promise<void> => {
  await files.writeFlushed(path, bytes);
  if (sha256Of(await files.readBytes(path)) !== sha256Of(bytes)) {
    throw new Error('the disk gives other bytes back than were written');
  }
};

/** One path in any letter case is one file on Windows. */
export const pathKey = (path: string): string => path.toLowerCase();

const JSON_END = '.json';
const TEMP_END = '.json.tmp';
/** What the captured file is called: the file's name and this, with a counter when the name is taken. */
export const CAPTURED_END = '.ew-old';
const fileOf = (path: string): string => `${sha256Of(Buffer.from(pathKey(path)))}${JSON_END}`;

const hash = z.string().regex(/^[0-9a-f]{64}$/u);
const writtenFor = { buildId: z.string(), ownerWords: z.string().nullable() } as const;
const SaveRecordSchema: z.ZodType<SaveRecord> = z
  .strictObject({
    path: z.string(),
    saved: z
      .strictObject({
        ...writtenFor,
        sha256: hash,
        sizeBytes: z.number(),
        modifiedAtMs: z.number(),
      })
      .nullable(),
    pending: z
      .strictObject({
        capturedAs: z.string(),
        sha256: hash,
        next: z.strictObject({ ...writtenFor, sha256: hash }),
      })
      .nullable(),
  })
  // The start renames and removes what the record names: nothing but this file's own captured one.
  .refine(
    ({ path, pending }) =>
      pending === null ||
      (pending.capturedAs.startsWith(`${path}${CAPTURED_END}`) &&
        win32.dirname(pending.capturedAs) === win32.dirname(path)),
  );

type RecordsDeps = { readonly files: SaveFiles; readonly dir: string; readonly wait: Wait };

class FolderRecords implements SaveRecords {
  readonly #deps: RecordsDeps;

  constructor(deps: RecordsDeps) {
    this.#deps = deps;
  }

  readonly read: SaveRecords['read'] = async (path) => this.#read(fileOf(path));

  readonly write: SaveRecords['write'] = async (record) => {
    const { files, dir, wait } = this.#deps;
    const path = win32.join(dir, fileOf(record.path));
    if (record.saved === null && record.pending === null) {
      await patiently(wait, async () => files.removeFile(path));
      return;
    }
    const temp = `${path}.tmp`;
    await files.makeDir(dir);
    await files.writeFlushed(temp, new TextEncoder().encode(JSON.stringify(record)));
    await patiently(wait, async () => files.replaceFile(temp, path));
  };

  readonly all: SaveRecords['all'] = async () => {
    const { files, dir } = this.#deps;
    await files.makeDir(dir);
    const temps = (await files.listNames(dir)).filter((name) => name.endsWith(TEMP_END));
    const records: SaveRecord[] = [];
    const broken: BrokenRecord[] = [];
    for (const file of temps) {
      try {
        await this.#takeTemp(file);
      } catch (error) {
        broken.push({ file, reason: reasonOf(error) });
      }
    }
    for (const file of (await files.listNames(dir)).filter((name) => name.endsWith(JSON_END))) {
      const read = await this.#read(file);
      if (read.kind === 'value') {
        records.push(read.value);
      } else if (read.kind !== 'absent') {
        broken.push({ file, reason: read.reason });
      }
    }
    return { records, broken };
  };

  // A whole temp file is the newest record: the power can go after its flush and take the rename with it, while the
  // capture that came after it, on another volume, stands. Half of one is a record that was never written.
  async #takeTemp(temp: string): Promise<void> {
    const { files, dir, wait } = this.#deps;
    const file = temp.slice(0, -'.tmp'.length);
    const read = await this.#read(temp, file);
    if (read.kind === 'value') {
      const [from, to] = [win32.join(dir, temp), win32.join(dir, file)] as const;
      await patiently(wait, async () => files.replaceFile(from, to));
    } else if (read.kind === 'broken') {
      await files.removeFile(win32.join(dir, temp));
    }
  }

  async #read(name: string, file = name): Promise<JsonFile<SaveRecord>> {
    const { files, dir } = this.#deps;
    const asked = {
      path: win32.join(dir, name),
      schema: SaveRecordSchema,
      what: 'save record',
    } as const;
    const read = await readJsonFile(files, asked);
    return read.kind === 'value' && fileOf(read.value.path) !== file
      ? { kind: 'broken', reason: 'it holds the record of another file' }
      : read;
  }
}

export const createRecords = (deps: RecordsDeps): SaveRecords => new FolderRecords(deps);
