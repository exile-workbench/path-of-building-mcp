// A folder tree in memory that acts as NTFS does where a save depends on it: names of files in any letter case, two names of one file, a rename that replaces, a link that does not. One act can be planted before, in the middle of and after every single call.
import { win32 } from 'node:path';
import { createChains } from '../files/chains.ts';
import type { SaveFiles } from './records.ts';
import { createSaver, type Saver } from './replace.ts';

/** A file apart from its names. */
type Inode = { text: string; version: number };
type Entry = { readonly path: string; readonly inode: Inode };

export type Moment = 'before' | 'half' | 'after';

type Act =
  /** The process ends: this call and every later one does nothing more. */
  | { readonly kind: 'stop' }
  /** The call answers an error. Planted `after`, it did its work all the same. */
  | { readonly kind: 'fail'; readonly code: string }
  /** Another program does something. */
  | { readonly kind: 'other'; readonly run: () => void };

/** `call`: the how many-th disk call since the start, from 0. `times`: for how many equal calls on the same file. */
export type Planted = {
  readonly call: number;
  readonly moment: Moment;
  readonly act: Act;
  readonly times?: number;
};

type Handle = { readonly text: () => string; readonly write: (text: string) => void };

const failure = (code: string): Error => Object.assign(new Error(`${code}: planted`), { code });
const keyOf = (path: string): string => path.toLowerCase();

export class MemoryDisk {
  readonly #entries = new Map<string, Entry>();
  readonly #dirs = new Set<string>();
  /** Where a junction leads, by the key of its path. */
  readonly #junctions = new Map<string, string>();
  readonly #calls: string[] = [];
  #planted: readonly Planted[] = [];
  #stopped = false;
  #version = 0;
  #watch: () => void = () => undefined;

  constructor(held: Readonly<Record<string, string>> = {}) {
    for (const [path, text] of Object.entries(held)) {
      this.addDir(win32.dirname(path));
      this.create(path, text);
    }
  }

  /** The calls since the last start, as `<call> <file name>`. */
  get calls(): readonly string[] {
    return this.#calls;
  }

  /** Runs after every single change of the disk. */
  onChange(look: () => void): void {
    this.#watch = look;
  }

  /** The process starts again, over the files as they are. */
  start(planted: readonly Planted[] = []): void {
    this.#planted = planted;
    this.#stopped = false;
    this.#calls.length = 0;
  }

  addDir(path: string): void {
    for (let dir = path; !this.#dirs.has(keyOf(dir)); dir = win32.dirname(dir)) {
      this.#dirs.add(keyOf(dir));
    }
  }

  removeDir(path: string): void {
    this.#dirs.delete(keyOf(path));
  }

  addJunction(path: string, target: string): void {
    this.addDir(target);
    this.#junctions.set(keyOf(path), target);
  }

  text(path: string): string | null {
    return this.#entries.get(keyOf(path))?.inode.text ?? null;
  }

  /** Whether these are two names of one file. */
  isOneFile(a: string, b: string): boolean {
    const inode = this.#entries.get(keyOf(a))?.inode;
    return inode !== undefined && inode === this.#entries.get(keyOf(b))?.inode;
  }

  paths(): readonly string[] {
    return [...this.#entries.values()].map(({ path }) => path);
  }

  /** As a program that opens the file by its name and writes into it. */
  writeInto(path: string, text: string): void {
    const entry = this.#entries.get(keyOf(path));
    if (entry === undefined) {
      this.create(path, text);
    } else {
      this.#write(entry.inode, text);
    }
  }

  /** As a program that writes a new file and renames it over the name. */
  create(path: string, text: string): void {
    const inode: Inode = { text, version: 0 };
    this.#entries.set(keyOf(path), { path, inode });
    this.#write(inode, text);
  }

  remove(path: string): void {
    this.#entries.delete(keyOf(path));
    this.#watch();
  }

  /** As a program that keeps the file open: it writes into this file under whatever name it has by then. */
  openHandle(path: string): Handle {
    const { inode } = this.#entry(path);
    return {
      text: () => inode.text,
      write: (text) => {
        this.#write(inode, text);
      },
    };
  }

  readonly files: SaveFiles = {
    kind: async (path) =>
      this.#call('kind', path, () => {
        if (this.#entries.has(keyOf(path))) {
          return 'file';
        }
        return this.#dirs.has(keyOf(path)) ? 'dir' : 'absent';
      }),
    makeDir: async (path) =>
      this.#call('makeDir', path, () => {
        this.addDir(path);
      }),
    listNames: async (path) =>
      this.#call('listNames', path, () =>
        this.paths()
          .filter((name) => keyOf(win32.dirname(name)) === keyOf(path))
          .map((name) => win32.basename(name)),
      ),
    readBytes: async (path) =>
      this.#call('readBytes', path, () => Buffer.from(this.#entry(path).inode.text)),
    fileStamp: async (path) =>
      this.#call('fileStamp', path, () => {
        const { text, version } = this.#entry(path).inode;
        return { sizeBytes: Buffer.byteLength(text), modifiedAtMs: version };
      }),
    writeFlushed: async (path, bytes) => {
      const text = Buffer.from(bytes).toString();
      const put = (part: string) => (): void => {
        this.#inDir(path);
        this.writeInto(path, part);
      };
      return this.#call('writeFlushed', path, {
        whole: put(text),
        half: put(text.slice(0, text.length / 2)),
      });
    },
    replaceFile: async (from, to) =>
      this.#call('replaceFile', from, () => {
        const { inode } = this.#entry(from);
        this.#inDir(to);
        this.#entries.delete(keyOf(from));
        this.#entries.set(keyOf(to), { path: to, inode });
        this.#watch();
      }),
    linkNoReplace: async (from, to) =>
      this.#call('linkNoReplace', from, () => {
        const { inode } = this.#entry(from);
        this.#inDir(to);
        if (this.#entries.has(keyOf(to)) || this.#dirs.has(keyOf(to))) {
          throw failure('EEXIST');
        }
        this.#entries.set(keyOf(to), { path: to, inode });
        this.#watch();
      }),
    removeFile: async (path) =>
      this.#call('removeFile', path, () => {
        this.remove(path);
      }),
    realPath: (path) => {
      for (let dir = path; win32.dirname(dir) !== dir; dir = win32.dirname(dir)) {
        const target = this.#junctions.get(keyOf(dir));
        if (target !== undefined) {
          return win32.join(target, win32.relative(dir, path));
        }
      }
      return this.#entries.get(keyOf(path))?.path ?? path;
    },
  };

  #write(inode: Inode, text: string): void {
    this.#version += 1;
    Object.assign(inode, { text, version: this.#version });
    this.#watch();
  }

  #entry(path: string): Entry {
    const entry = this.#entries.get(keyOf(path));
    if (entry === undefined) {
      throw failure('ENOENT');
    }
    return entry;
  }

  #inDir(path: string): void {
    if (!this.#dirs.has(keyOf(win32.dirname(path)))) {
      throw failure('ENOENT');
    }
  }

  // Each call gives its turn away once, so two saves that are not kept apart meet in the middle.
  async #call<T>(
    what: string,
    path: string,
    work: (() => T) | { readonly whole: () => T; readonly half: () => void },
  ): Promise<T> {
    await Promise.resolve();
    const { whole, half } = typeof work === 'function' ? { whole: work, half: null } : work;
    const line = `${what} ${win32.basename(path)}`;
    const at = this.#calls.push(line) - 1;
    const planted = this.#planted.filter((one) => this.#isFor(one, line, at));
    this.#act(planted, 'before');
    if (half !== null && planted.some(({ moment }) => moment === 'half')) {
      half();
      this.#act(planted, 'half');
    }
    const answer = whole();
    this.#act(planted, 'after');
    return answer;
  }

  #isFor({ call, times = 1 }: Planted, line: string, at: number): boolean {
    return (
      at >= call &&
      this.#calls[call] === line &&
      this.#calls.slice(call, at).filter((earlier) => earlier === line).length < times
    );
  }

  #act(planted: readonly Planted[], now: Moment): void {
    if (this.#stopped) {
      throw failure('STOPPED');
    }
    for (const { act } of planted.filter(({ moment }) => moment === now)) {
      if (act.kind === 'other') {
        act.run();
      } else {
        this.#stopped = act.kind === 'stop';
        throw failure(act.kind === 'stop' ? 'STOPPED' : act.code);
      }
    }
  }
}

export const DATA = 'C:\\data' as const;
export const COPIES = 'C:\\data\\pob\\copies' as const;
export const RECORDS = 'C:\\data\\pob\\saves' as const;
/** 14.12.2026, 05:22:07 UTC. */
const NOW_MS = 1_797_225_727_000;

/** A saver as a new start of the daemon has it: nothing of the last one but the disk. */
export const saverOver = (
  disk: Pick<MemoryDisk, 'files'>,
  waits: number[] = [],
  nowMs: number = NOW_MS,
): Saver =>
  createSaver({
    files: disk.files,
    dataDir: DATA,
    clock: { nowMs: () => nowMs },
    wait: async (ms) => {
      await Promise.resolve();
      waits.push(ms);
    },
    inTurn: createChains().inTurn,
  });
