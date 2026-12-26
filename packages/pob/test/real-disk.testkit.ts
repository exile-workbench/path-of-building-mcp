// Every disk call of the module on the real file system, held to given folders: a write outside of them is refused and kept, so no test can reach a build of the user. Test code only; the daemon's adapter is `apps/daemon/src/adapters/fs.ts`.
import { existsSync, realpathSync } from 'node:fs';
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
import { win32 } from 'node:path';
import type { PobFiles } from '../src/commands/stores.ts';

type RealDisk = {
  readonly files: PobFiles;
  /** Every write outside the folders that was asked for and refused. */
  readonly refused: readonly string[];
};

const realPath = (path: string): string => {
  const rest: string[] = [];
  let dir = path;
  while (!existsSync(dir) && win32.dirname(dir) !== dir) {
    rest.unshift(win32.basename(dir));
    dir = win32.dirname(dir);
  }
  return existsSync(dir) ? win32.join(realpathSync.native(dir), ...rest) : path;
};

const FILES: PobFiles = {
  realPath,
  makeDir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  listNames: readdir,
  readBytes: readFile,
  // Each writer is looked up at its call: closed-doors.testkit.ts puts a watcher in front of node's own.
  writeBytes: async (path, bytes) => {
    await writeFile(path, bytes);
  },
  writeFlushed: async (path, bytes) => {
    await writeFile(path, bytes, { flush: true });
  },
  replaceFile: async (from, to) => {
    await rename(from, to);
  },
  linkNoReplace: async (from, to) => {
    await link(from, to);
  },
  removeFile: async (path) => {
    await rm(path, { force: true });
  },
  kind: async (path) => {
    if (!existsSync(path)) {
      return 'absent';
    }
    const found = await lstat(path);
    if (found.isFile()) {
      return 'file';
    }
    return found.isDirectory() ? 'dir' : 'other';
  },
  fileStamp: async (path) => {
    const { size, mtimeMs } = await stat(path);
    return { sizeBytes: size, modifiedAtMs: mtimeMs };
  },
  readRange: async (path, start, length) => {
    const handle = await open(path, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(new Uint8Array(length), 0, length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
} as const;

type DiskCall<Args extends readonly unknown[], T> = (path: string, ...rest: Args) => Promise<T>;

/** `before` runs before each call a save makes, with `<call> <file name>`. */
export const realDisk = (
  folders: readonly string[],
  before: (call: string) => void = () => undefined,
): RealDisk => {
  const refused: string[] = [];
  const keyOf = (path: string): string => `${realPath(path)}\\`.toLowerCase();
  const tops = folders.map(keyOf);
  const check = (path: string): void => {
    if (!tops.some((top) => keyOf(path).startsWith(top))) {
      refused.push(path);
      throw new Error(`a test may not write to ${path}: it stands outside of ${tops.join(', ')}`);
    }
  };
  const told =
    <Args extends readonly unknown[], T>(
      name: string,
      call: DiskCall<Args, T>,
    ): DiskCall<Args, T> =>
    async (path, ...rest) => {
      before(`${name} ${win32.basename(path)}`);
      return await call(path, ...rest);
    };
  const held =
    <Args extends readonly unknown[], T>(call: DiskCall<Args, T>): DiskCall<Args, T> =>
    async (path, ...rest) => {
      check(path);
      return await call(path, ...rest);
    };
  const heldBoth = (call: DiskCall<[string], void>): DiskCall<[string], void> =>
    held(async (from, to) => {
      check(to);
      await call(from, to);
    });
  return {
    refused,
    files: {
      ...FILES,
      makeDir: told('makeDir', held(FILES.makeDir)),
      listNames: told('listNames', FILES.listNames),
      readBytes: told('readBytes', FILES.readBytes),
      writeBytes: told('writeBytes', held(FILES.writeBytes)),
      writeFlushed: told('writeFlushed', held(FILES.writeFlushed)),
      replaceFile: told('replaceFile', heldBoth(FILES.replaceFile)),
      linkNoReplace: told('linkNoReplace', heldBoth(FILES.linkNoReplace)),
      removeFile: told('removeFile', held(FILES.removeFile)),
      kind: told('kind', FILES.kind),
      fileStamp: told('fileStamp', FILES.fileStamp),
    },
  };
};
