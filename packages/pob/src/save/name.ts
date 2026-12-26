// Which file a save is meant for (S43 R24, R25): a name in the module's own folder or a path, its real place on the disk, and why a name or a place is refused before anything is written.
import { win32 } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { pathRefusal } from '../builds/read-build.ts';
import { reasonOf } from '../files/json-file.ts';
import type { SaveFiles } from './records.ts';

/** What differs between the programs that save. */
export type SaveRules = {
  /** The folder Path of Building lists the program's files in. */
  readonly ownFolder: string;
  /** Whether a file that is there is replaced only inside the folders of builds and the program's own of saved ones. */
  readonly replacesOnlyInFolders: boolean;
  /** How the user sets the folder of builds, for a hint. */
  readonly howToSet: string;
};

export const WORKBENCH_SAVES: SaveRules = {
  ownFolder: 'Exile Workbench',
  replacesOnlyInFolders: false,
  howToSet: 'set buildsFolder',
} as const;

export type SaveFolders = {
  readonly rules: SaveRules;
  readonly dataDir: string;
  /** The setting `buildsFolder` of each game, null when it is empty (R24). */
  readonly builds: Readonly<Record<Game, string | null>>;
};

export type SaveTarget = {
  /** Absolute, with every link followed. */
  readonly path: string;
  readonly exists: boolean;
};

export type TargetRefusal = Omit<Refusal, 'code'> & {
  readonly code: Refusal['code'] | 'outside-folder';
};

type Asked = ({ readonly name: string } | { readonly file: string }) & {
  readonly game: Game;
  readonly folders: SaveFolders;
  readonly files: Pick<SaveFiles, 'kind' | 'realPath'>;
};

type Refused = { readonly ok: false; readonly error: TargetRefusal };

const XML = '.xml';
const MAX_NAME = 100;
const NO_NAME_CHARACTER = /[\\/:*?"<>|\p{Cc}]/u;
const NO_NAME_CHARACTERS = /[\\/:*?"<>|\p{Cc}]+/gu;
const BAD_END = /[. ]$/u;

const refused = (code: TargetRefusal['code'], message: string, hint?: string): Refused => ({
  ok: false,
  error: { code, message, ...(hint === undefined ? {} : { hint }) },
});

// S40's check of a path knows the device names: any folder in front shows it one.
const isDevice = (name: string): boolean => pathRefusal(`C:\\${name}`) !== null;

const FAULTS: readonly { readonly is: (name: string) => boolean; readonly why: string }[] = [
  { is: (name) => name === '', why: 'it is empty' },
  { is: (name) => name.length > MAX_NAME, why: `it is over ${String(MAX_NAME)} characters` },
  { is: (name) => !name.isWellFormed(), why: 'it holds half of a Unicode character' },
  {
    is: (name) => NO_NAME_CHARACTER.test(name),
    why: 'it holds one of \\ / : * ? " < > | or a control character',
  },
  { is: (name) => BAD_END.test(name), why: 'it ends in a dot or a space' },
  { is: isDevice, why: 'Windows keeps this name for a device' },
] as const;

const faultOf = (name: string): string | null => FAULTS.find(({ is }) => is(name))?.why ?? null;

const withoutBadEnd = (name: string): string =>
  BAD_END.test(name) ? withoutBadEnd(name.slice(0, -1)) : name;

/** A name near the given one that a file can have. */
export const cleanName = (name: string): string => {
  const plain = name.toWellFormed().replaceAll(NO_NAME_CHARACTERS, '-').trim();
  const safe = isDevice(plain) ? `build ${plain}` : plain;
  const short = withoutBadEnd(safe.slice(0, MAX_NAME).toWellFormed());
  return short === '' ? 'build' : short;
};

const nameRefusal = (name: string): Refused | null => {
  const fault = faultOf(name);
  return fault === null
    ? null
    : refused(
        'bad-arguments',
        `This is no name for a file: ${fault}.`,
        `"${cleanName(name)}" can be used`,
      );
};

/** The module's folder of saved builds of a game (R24): PoB lists it only when `buildsFolder` is set. */
export const ownFolder = (game: Game, { dataDir, builds, rules }: SaveFolders): string =>
  builds[game] === null
    ? win32.join(dataDir, 'pob', 'saved', game)
    : win32.join(builds[game], rules.ownFolder);

const isInside = (folder: string, path: string): boolean => {
  const rest = win32.relative(folder, path);
  return rest !== '' && rest !== '..' && !rest.startsWith('..\\') && !win32.isAbsolute(rest);
};

// The path as asked for, by its form alone.
const askedPath = (asked: Asked): Result<string, TargetRefusal> => {
  if ('name' in asked) {
    const folder = win32.resolve(ownFolder(asked.game, asked.folders));
    const path = win32.resolve(folder, `${asked.name}${XML}`);
    const bad = nameRefusal(asked.name);
    if (bad !== null) {
      return bad;
    }
    return win32.dirname(path) === folder
      ? { ok: true, value: path }
      : refused('bad-arguments', 'This name leads out of the folder of saved builds.');
  }
  const bad = pathRefusal(asked.file);
  if (bad !== null) {
    return bad;
  }
  if (win32.extname(asked.file).toLowerCase() !== XML) {
    return refused('bad-arguments', 'A build is saved into a file that ends in .xml.');
  }
  const path = win32.resolve(asked.file);
  return nameRefusal(win32.basename(path).slice(0, -XML.length)) ?? { ok: true, value: path };
};

// A part of the way that is not there yet would be made by the save: it has to be a name too.
const newFileRefusal = (
  path: string,
  { game, folders, files, ...asked }: Asked,
): Refused | null => {
  const builds = folders.builds[game];
  if (builds === null && !('name' in asked)) {
    return refused(
      'outside-folder',
      `There is no file at this path, and a new one is made only in the folder of builds of ${game}, which is not set.`,
      `give a name instead of a path, or ${folders.rules.howToSet}`,
    );
  }
  const folder = files.realPath(builds ?? ownFolder(game, folders));
  if (!isInside(folder, path)) {
    return refused(
      'outside-folder',
      `There is no file at this path, and a new one is made only in the folder of builds of ${game}. This one would stand outside of it.`,
      `a path inside ${folder}, or a name instead of a path`,
    );
  }
  const parts = win32.relative(folder, win32.dirname(path)).split('\\');
  return (
    parts
      .filter((part) => part !== '')
      .map(nameRefusal)
      .find((bad) => bad !== null) ?? null
  );
};

const GAMES = ['poe1', 'poe2'] as const;

const outsideRefusal = (path: string, { folders, files }: Asked): Refused | null => {
  const { builds, rules } = folders;
  const own = GAMES.map((game) => builds[game] ?? ownFolder(game, folders));
  return !rules.replacesOnlyInFolders || own.some((dir) => isInside(files.realPath(dir), path))
    ? null
    : refused(
        'outside-folder',
        'There is a file at this path, and one is replaced only inside the folders of builds of Path of Building. This one stands outside of them.',
        `give a name instead of a path, or ${rules.howToSet}`,
      );
};

const realTarget = async (
  wanted: string,
  asked: Asked,
): Promise<Result<SaveTarget, TargetRefusal>> => {
  const { files, folders, game } = asked;
  const path = files.realPath(wanted);
  const badPlace = pathRefusal(path);
  if (badPlace !== null) {
    return badPlace;
  }
  const own = 'name' in asked && isInside(files.realPath(ownFolder(game, folders)), path);
  if (!own && isInside(files.realPath(folders.dataDir), path)) {
    return refused('outside-folder', "This path is in the program's own data folder.");
  }
  const kind = await files.kind(path);
  if (kind === 'absent') {
    return newFileRefusal(path, asked) ?? { ok: true, value: { path, exists: false } };
  }
  if (kind !== 'file') {
    return refused('bad-arguments', 'There is something at this path that is no plain file.');
  }
  return outsideRefusal(path, asked) ?? { ok: true, value: { path, exists: true } };
};

/** The real path a save goes to, or why not. It writes nothing. */
export const targetOf = async (asked: Asked): Promise<Result<SaveTarget, TargetRefusal>> => {
  const wanted = askedPath(asked);
  if (!wanted.ok) {
    return wanted;
  }
  try {
    return await realTarget(wanted.value, asked);
  } catch (error) {
    return refused('file-unreadable', `The place of this file cannot be read: ${reasonOf(error)}.`);
  }
};
