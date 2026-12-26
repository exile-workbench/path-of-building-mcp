// The kept answers of the real engines, one folder an edition: the PoB checkout's commit, the engine's own files and node. They lie in
// ew-pob-answers beside the repo's history, in no commit, so all work trees share them. Test code only: nothing in the package imports it.
import { once } from 'node:events';
import { createHash, type BinaryLike } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import {
  gateText,
  loadScaledMs,
  POB_ENGINE_ENV,
  spawnTracked,
} from '@exile-workbench/config/testing';
import { z } from 'zod';
import type { EngineAnswer } from '../src/engine/protocol.ts';

/** The run before an install: the engine answers every request, and an answer that is not the kept one fails the test. */
export const isContractRun = (): boolean => gateText(POB_ENGINE_ENV) === 'real';

/** Editions kept for each game, the last used ones: a branch at work has one, and so has each try at a file of the engine. */
const EDITIONS = 8;
/** A larger answer is measured each time. */
const ANSWER_BYTES = 8 * 1024 * 1024;
const engineDir = (): string => join(import.meta.dirname, '../src/engine');

export const hashOf = (parts: readonly BinaryLike[]): string => {
  const hash = createHash('sha256');
  for (const part of parts) {
    // Each part apart: two texts cut at another place are two others.
    hash.update(createHash('sha256').update(part).digest());
  }
  return hash.digest('hex').slice(0, 32);
};
export const hashOfFiles = (files: readonly string[]): string =>
  hashOf(files.map((file) => readFileSync(file)));

/** The file and every file of the package it imports, types too. */
const withImports = (file: string, seen: ReadonlySet<string>): ReadonlySet<string> => {
  if (seen.has(file)) {
    return seen;
  }
  let all: ReadonlySet<string> = new Set([...seen, file]);
  for (const [, path = ''] of readFileSync(file, 'utf8').matchAll(/from '(\.[^']+)'/gu)) {
    all = withImports(join(dirname(file), path), all);
  }
  return all;
};

const engineFiles = (): readonly string[] => {
  const lua = join(engineDir(), 'lua');
  const own = readdirSync(lua).filter((name) => name.endsWith('.lua'));
  return [
    ...withImports(join(engineDir(), 'child.ts'), new Set()),
    ...own.map((name) => join(lua, name)),
    join(import.meta.dirname, 'load-anew.lua'),
  ];
};

const git = async (dir: string, ...args: readonly string[]): Promise<string> => {
  const child = spawnTracked('git', ['--no-optional-locks', '-C', dir, ...args], {
    ...{ life: 'file', stdio: ['ignore', 'pipe', 'inherit'], timeout: loadScaledMs(20_000) },
  });
  const said: Buffer[] = [];
  child.stdout?.on('data', (chunk: Buffer) => said.push(chunk));
  await once(child, 'close');
  if (child.exitCode !== 0) {
    const end = child.signalCode ?? child.exitCode;
    throw new Error(`git ${args.join(' ')} ended with ${String(end)} in ${dir}`);
  }
  return Buffer.concat(said).toString('utf8').trim();
};

/** Another run may hold a kept file, or drop it at the same moment. The answers are a help: without one the engine is asked. */
const orElse = <T>(act: () => T, other: T): T => {
  try {
    return act();
  } catch {
    return other;
  }
};

/** Leaves the last used editions of the game. Another run may read one that goes: it asks the engine then. */
export const dropOldEditions = (shelf: string, game: string): void => {
  const isEdition = new RegExp(String.raw`^${game}-[0-9a-f]{32}$`, 'u');
  const usedAt = (name: string): number => orElse(() => statSync(join(shelf, name)).mtimeMs, 0);
  const old = readdirSync(shelf)
    .filter((name) => isEdition.test(name))
    .toSorted((a, b) => usedAt(b) - usedAt(a))
    .slice(EDITIONS);
  for (const name of old) {
    orElse(() => {
      rmSync(join(shelf, name), { recursive: true, force: true });
    }, undefined);
  }
};

/** The answers of one engine over one PoB checkout. */
export type Book = {
  readonly read: (key: string) => EngineAnswer | null;
  /** This file kept it itself. The engine is asked again, so what a request leaves behind is seen while the engine is new. */
  readonly isNew: (key: string) => boolean;
  readonly keep: (key: string, answer: EngineAnswer) => void;
  readonly drop: (key: string) => void;
};

const NOTHING_KEPT: Book = {
  read: () => null,
  isNew: () => false,
  keep: () => undefined,
  drop: () => undefined,
} as const;

const AnswerSchema = z.custom<EngineAnswer>(
  (value) => typeof value === 'object' && value !== null && 'ok' in value,
  'a kept answer',
);

/** The state of the machine, not of the request. One part of an answer can say it too: v8 writes such a text as it is. */
const isOutOfMemory = (bytes: Buffer): boolean => bytes.includes('not enough memory');

/** The answers kept in one folder. */
export const bookIn = (dir: string): Book => {
  const kept = new Set<string>();
  const pathOf = (key: string): string => join(dir, key);
  const drop = (key: string): void => {
    orElse(() => {
      rmSync(pathOf(key), { force: true });
    }, undefined);
  };
  return {
    drop,
    read: (key) => {
      if (!existsSync(pathOf(key))) {
        return null;
      }
      const kept = orElse<EngineAnswer | null>(
        // v8's own form keeps the maps and the numbers JSON has no word for.
        () => AnswerSchema.parse(deserialize(zstdDecompressSync(readFileSync(pathOf(key))))),
        null,
      );
      if (kept === null) {
        // A power cut leaves a file of zeros or none of its bytes: the next answer takes its place.
        drop(key);
      }
      return kept;
    },
    isNew: (key) => kept.has(key),
    keep: (key, answer) => {
      kept.add(key);
      const bytes = serialize(answer);
      if (bytes.length <= ANSWER_BYTES && !isOutOfMemory(bytes) && !existsSync(pathOf(key))) {
        const draft = `${pathOf(key)}.${String(process.pid)}`;
        mkdirSync(dir, { recursive: true });
        writeFileSync(draft, zstdCompressSync(bytes));
        try {
          renameSync(draft, pathOf(key));
        } catch (error) {
          rmSync(draft, { force: true });
          // Windows refuses it while a run beside this one reads or puts the same answer there.
          if (!existsSync(pathOf(key))) {
            throw error;
          }
        }
      }
    },
  };
};

const openBook = async (pob: string): Promise<Book> => {
  const [changed, commit, common] = await Promise.all([
    git(pob, 'status', '--porcelain', '--untracked-files=no'),
    git(pob, 'rev-parse', 'HEAD'),
    git(import.meta.dirname, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
  ]);
  // A PoB with a file changed by hand has no name to keep its answers under.
  if (changed !== '') {
    return NOTHING_KEPT;
  }
  const edition = hashOf([process.version, commit, hashOfFiles(engineFiles())]);
  const [shelf, game] = [join(common, 'ew-pob-answers'), basename(pob)];
  const dir = join(shelf, `${game}-${edition}`);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    dropOldEditions(shelf, game);
  }
  // A folder's time is that of its last entry: this one tells `dropOldEditions` that the edition is in use.
  const used = join(dir, `used.${String(process.pid)}`);
  writeFileSync(used, '');
  rmSync(used);
  return bookIn(dir);
};

/** Git is asked at the first call, once a test file. */
const heldBook = (): ((pob: string) => Promise<Book>) => {
  let book: Promise<Book> | null = null;
  return async (pob) => {
    book ??= openBook(pob);
    return await book;
  };
};
const BOOKS: Readonly<Record<string, (pob: string) => Promise<Book>>> = {
  pob1: heldBook(),
  pob2: heldBook(),
} as const;

/** `pob` = the checkout of a game, `vendor/pob1` or `vendor/pob2`. */
export const bookOf = async (pob: string): Promise<Book> => {
  const open = BOOKS[basename(pob)];
  if (open === undefined) {
    throw new Error(`no book for ${pob}: it is no PoB checkout of this repo`);
  }
  return await open(pob);
};
