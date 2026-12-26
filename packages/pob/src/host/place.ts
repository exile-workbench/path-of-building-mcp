// Where this copy's Path of Building checkouts stand: pob-place.json beside the running program, written by its build: POB_PLACE_FILE, PobPlaceFile, readPobPlace, whyMoved.
import { join, resolve } from 'node:path';
import { parseJson, type Game, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobVersions } from '../builds/build.ts';
import { readPobVersions } from '../builds/pob-versions.ts';
import type { Disk } from './disk.ts';

/**
 * Written beside the program by a build of the repository, which names its checkouts, and by the user's own copy,
 * whose folders are named from the program's. The installer writes none (D-S40-6).
 */
export const POB_PLACE_FILE = 'pob-place.json';

const COMMIT = /^[0-9a-f]{40}$/u;
/** As many digits as an answer's basis shows. */
const COMMIT_SHOWN = 10;

type GamePlace = { readonly dir: string; readonly commit: string };

/** What the file holds. */
export type PobPlaceFile = Readonly<Record<Game, GamePlace>>;

const gamePlace = z.strictObject({
  dir: z.string().min(1),
  commit: z.string().regex(COMMIT),
});
const PobPlaceFileSchema: z.ZodType<PobPlaceFile> = z.strictObject({
  poe1: gamePlace,
  poe2: gamePlace,
});

/** Both checkouts, each proven to be there, and the versions each one serves. */
export type PobPlace = {
  readonly dirs: Readonly<Record<Game, string>>;
  readonly versions: Readonly<Record<Game, PobVersions>>;
};

type PlaceFiles = Pick<Disk, 'kind' | 'readBytes'>;

const refused = (error: string): Result<never, string> => ({ ok: false, error });

const textOf = async (files: PlaceFiles, path: string): Promise<string | null> =>
  (await files.kind(path)) === 'file'
    ? new TextDecoder().decode(await files.readBytes(path))
    : null;

const versionsOf = async (
  game: Game,
  { dir, commit }: GamePlace,
  files: PlaceFiles,
): Promise<Result<PobVersions, string>> => {
  const missing = (file: string): Result<never, string> =>
    refused(`the Path of Building that ${POB_PLACE_FILE} names for ${game} has no ${file}`);
  if ((await files.kind(join(dir, 'runtime', 'lua51.dll'))) !== 'file') {
    return missing('runtime\\lua51.dll');
  }
  const gameVersions = await textOf(files, join(dir, 'src', 'GameVersions.lua'));
  if (gameVersions === null) {
    return missing('src\\GameVersions.lua');
  }
  const manifest = await textOf(files, join(dir, 'manifest.xml'));
  return manifest === null
    ? missing('manifest.xml')
    : readPobVersions({ game, commit, gameVersions, manifest });
};

/** The place, or why the module is off. /status shows the reason with no token, so it names no folder. */
export const readPobPlace = async (
  binDir: string,
  files: PlaceFiles,
): Promise<Result<PobPlace, string>> => {
  const text = await textOf(files, join(binDir, POB_PLACE_FILE));
  if (text === null) {
    return refused(`this copy has no Path of Building: ${POB_PLACE_FILE} is missing`);
  }
  const place = parseJson(text, PobPlaceFileSchema, POB_PLACE_FILE);
  if (!place.ok) {
    return refused(`${POB_PLACE_FILE} does not name a folder and a commit for each game`);
  }
  const standing = (at: GamePlace): GamePlace => ({ ...at, dir: resolve(binDir, at.dir) });
  const [poe1, poe2] = [standing(place.value.poe1), standing(place.value.poe2)];
  const served1 = await versionsOf('poe1', poe1, files);
  if (!served1.ok) {
    return served1;
  }
  const served2 = await versionsOf('poe2', poe2, files);
  return served2.ok
    ? {
        ok: true,
        value: {
          dirs: { poe1: poe1.dir, poe2: poe2.dir },
          versions: { poe1: served1.value, poe2: served2.value },
        },
      }
    : served2;
};

/** The commit a branch is at, from its own file or the packed list. */
const branchCommit = async (
  gitDir: string,
  ref: string,
  files: PlaceFiles,
): Promise<string | undefined> => {
  const loose = await textOf(files, join(gitDir, ref));
  const packed = loose === null ? await textOf(files, join(gitDir, 'packed-refs')) : null;
  return loose ?? packed?.split('\n').find((line) => line.trimEnd().endsWith(` ${ref}`));
};

/** The commit a checkout stands on, read from git's own files: no process is started. Null = it cannot be told. */
export const commitAt = async (dir: string, files: PlaceFiles): Promise<string | null> => {
  const dotGit = join(dir, '.git');
  // The `.git` of a submodule is a file that names the folder.
  const link = await textOf(files, dotGit);
  const gitDir = link === null ? dotGit : resolve(dir, link.replace(/^gitdir: /u, '').trim());
  const head = (await textOf(files, join(gitDir, 'HEAD')))?.trim() ?? '';
  const commit = head.startsWith('ref: ')
    ? ((await branchCommit(gitDir, head.slice('ref: '.length), files)) ?? '').trim().slice(0, 40)
    : head;
  return COMMIT.test(commit) ? commit : null;
};

/**
 * Why a game's checkout is not the one the build was made with, or null. An answer names that commit, so over other
 * code it would be false. The words name no folder, as the place's.
 */
export const whyMoved = async (
  game: Game,
  { dirs, versions }: PobPlace,
  { files, program }: { readonly files: PlaceFiles; readonly program: string },
): Promise<string | null> => {
  const built = versions[game].commit;
  const now = await commitAt(dirs[game], files);
  if (now === built) {
    return null;
  }
  const stands =
    now === null ? 'its commit cannot be read' : `it is at ${now.slice(0, COMMIT_SHOWN)} now`;
  return `the Path of Building of ${game} is not the one this copy was built with, commit ${built.slice(0, COMMIT_SHOWN)}: ${stands}. Build ${program} again and restart it`;
};
