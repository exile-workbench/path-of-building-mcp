// The disk in memory under the bench of the commands: a map a test fills and reads. Test code only.
import type { BuildFiles } from '../builds/build-store.ts';
import type { BuildFileReader } from '../builds/read-build.ts';
import type { PobFiles } from './stores.ts';

const failure = (code: string): Error => Object.assign(new Error(`${code}: planted`), { code });

export type Disk = {
  /** Every file by its path. */
  readonly files: Map<string, { readonly text: string; readonly modifiedAtMs: number }>;
  /** Set = every call into the folders of the module fails with this code. */
  broken: string | null;
};

const buildFiles = (disk: Disk): BuildFiles => {
  const guard = async (): Promise<void> => {
    await Promise.resolve();
    if (disk.broken !== null) {
      throw failure(disk.broken);
    }
  };
  const textOf = (path: string): string => {
    const file = disk.files.get(path);
    if (file === undefined) {
      throw failure('ENOENT');
    }
    return file.text;
  };
  return {
    makeDir: guard,
    listNames: async (path) => {
      await guard();
      return [...disk.files.keys()]
        .filter((name) => name.startsWith(`${path}\\`))
        .map((name) => name.slice(path.length + 1));
    },
    readBytes: async (path) => {
      await guard();
      return Buffer.from(textOf(path));
    },
    writeBytes: async (path, bytes) => {
      await guard();
      disk.files.set(path, { text: Buffer.from(bytes).toString(), modifiedAtMs: 0 });
    },
    replaceFile: async (from, to) => {
      await guard();
      disk.files.set(to, { text: textOf(from), modifiedAtMs: 0 });
      disk.files.delete(from);
    },
    removeFile: async (path) => {
      await guard();
      disk.files.delete(path);
    },
  };
};

const fileReader = ({ files }: Disk): BuildFileReader => ({
  kind: async (path) => Promise.resolve(files.has(path) ? 'file' : 'absent'),
  fileStamp: async (path) => {
    await Promise.resolve();
    const file = files.get(path);
    if (file === undefined) {
      throw failure('ENOENT');
    }
    return { sizeBytes: Buffer.byteLength(file.text), modifiedAtMs: file.modifiedAtMs };
  },
  readRange: async (path, start, length) =>
    Promise.resolve(Buffer.from(files.get(path)?.text ?? '').subarray(start, start + length)),
});

/** Every disk call of the module over it. */
export const filesOf = (disk: Disk): PobFiles => {
  const files = buildFiles(disk);
  return {
    ...{ ...files, ...fileReader(disk), writeFlushed: files.writeBytes },
    linkNoReplace: async (from, to) => {
      if (disk.files.has(to)) {
        throw failure('EEXIST');
      }
      await files.writeBytes(to, await files.readBytes(from));
    },
    realPath: (path) => path,
  };
};
