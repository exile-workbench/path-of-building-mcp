// Every disk call Path of Building's commands make, on the real file system (Adapter of `PobFiles`). A host that needs more disk calls puts them beside these.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { PobFiles } from '../commands/stores.ts';
import { codeOf } from '../files/json-file.ts';

export type Disk = PobFiles & {
  /** `readBytes` in one go, for what a program reads at its start. */
  readonly readNow: (path: string) => Uint8Array;
  /** The volume serial and file id of an existing path (links followed), else null: two spellings of one folder match. */
  readonly identity: (path: string) => string | null;
};

const kind: Disk['kind'] = async (path) => {
  try {
    const stats = await lstat(path);
    if (stats.isFile()) {
      return 'file';
    }
    return stats.isDirectory() ? 'dir' : 'other';
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return 'absent';
    }
    throw error;
  }
};

const makeDir = async (path: string): Promise<void> => {
  await mkdir(path, { recursive: true });
  if ((await kind(path)) !== 'dir') {
    throw new Error(`${path} is not a folder`);
  }
};

const identity = (path: string): string | null => {
  const stats = statSync(path, { bigint: true, throwIfNoEntry: false });
  return stats === undefined ? null : `${String(stats.dev)}:${String(stats.ino)}`;
};

// A read error other than absent (a denied folder) throws: the start fails closed with its stack.
const realPath = (path: string): string => {
  const rest: string[] = [];
  let dir = path;
  while (identity(dir) === null) {
    if (dirname(dir) === dir) {
      return path;
    }
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return join(realpathSync.native(dir), ...rest);
};

// An absent folder lists nothing, any other error (a file in the way, a denied folder) throws.
const listNames = async (path: string): Promise<readonly string[]> => {
  try {
    return await readdir(path);
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return [];
    }
    throw error;
  }
};

// One open, one read into a buffer of `length` at `start`, the handle closed whatever the read did.
const readRange = async (path: string, start: number, length: number): Promise<Uint8Array> => {
  const handle = await open(path, 'r');
  try {
    const buffer = new Uint8Array(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

const fileStamp: Disk['fileStamp'] = async (path) => {
  const { size, mtimeMs } = await stat(path);
  return { sizeBytes: size, modifiedAtMs: mtimeMs };
};

export const createDisk = (): Disk => ({
  kind,
  makeDir,
  readBytes: async (path) => readFile(path),
  readNow: (path) => readFileSync(path),
  writeBytes: async (path, bytes) => writeFile(path, bytes),
  writeFlushed: async (path, bytes) => writeFile(path, bytes, { flush: true }),
  linkNoReplace: async (from, to) => link(from, to),
  removeFile: async (path) => rm(path, { force: true }),
  replaceFile: async (from, to) => rename(from, to),
  identity,
  realPath,
  listNames,
  readRange,
  fileStamp,
});
