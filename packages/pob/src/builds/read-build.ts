// What is checked before PoB sees a build: the file it stands in, its text, its root element and the versions it names. No refusal quotes the content.
import { win32 } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { FileStamp, PobBuild, PobVersions } from './build.ts';
import { elementsOf, idOf, parseBuildXml, type XmlElement } from './build-id.ts';
import { decodeExportCode } from './export-code.ts';

/** The most a file or a decoded text may hold. */
export const MAX_BUILD_BYTES = 10_485_760;

export type BuildText = { readonly kind: 'code' | 'xml'; readonly text: string };

/** A checked text with the id of its content, made from the one parse. */
export type ReadBuild = Pick<PobBuild, 'id' | 'game' | 'xml'>;

export type ServedVersions = Readonly<Record<Game, PobVersions>>;

/** The disk calls a build file needs. The daemon's fs adapter has `kind` and `readRange`, `fileStamp` is new to it. */
export type BuildFileReader = {
  /** Links are not followed. */
  readonly kind: (path: string) => Promise<'file' | 'dir' | 'other' | 'absent'>;
  readonly fileStamp: (path: string) => Promise<FileStamp>;
  /** At most `length` bytes from `start`, fewer at the file's end. */
  readonly readRange: (path: string, start: number, length: number) => Promise<Uint8Array>;
};

type Refused = { readonly ok: false; readonly error: Refusal };

const badBuild = (reason: string, hint?: string): Refused => ({
  ok: false,
  error: {
    code: 'bad-build',
    message: `This is no build Path of Building can load: ${reason}.`,
    ...(hint === undefined ? {} : { hint }),
  },
});

const badFile = (reason: string): Refused => ({
  ok: false,
  error: { code: 'file-unreadable', message: `The file cannot be read: ${reason}.` },
});

const TOO_LARGE = 'it is over 10 MB';
const BYTE_ORDER_MARK = '\u{FEFF}';

// The decoder drops a byte order mark.
const utf8TextOf = (bytes: Uint8Array): Result<string, Refusal> => {
  try {
    return { ok: true, value: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return badBuild('it holds bytes that are not UTF-8');
  }
};

const textOfCode = (code: string): Result<string, Refusal> => {
  const bytes = decodeExportCode(code, MAX_BUILD_BYTES);
  return bytes.ok ? utf8TextOf(bytes.value) : badBuild(bytes.error);
};

const gameOf = (root: string): Game | null => {
  if (root === 'PathOfBuilding') {
    return 'poe1';
  }
  return root === 'PathOfBuilding2' ? 'poe2' : null;
};

// The version is a text of the file: it is repeated only when it looks like one.
const named = (version: string): string =>
  /^\w{1,40}$/u.test(version) ? version : 'that is no version number';

const treeVersionsOf = (element: XmlElement): readonly string[] => {
  const own = element.attributes.get('treeVersion');
  return [...(own === undefined ? [] : [own]), ...elementsOf(element).flatMap(treeVersionsOf)];
};

// PoB takes the first `Build` element (`Modules/Build.lua`, LoadDB). A `Spec` with no tree version gets PoB's default one.
const versionRefusal = (root: XmlElement, served: PobVersions): Refused | null => {
  const target = elementsOf(root)
    .find(({ name }) => name === 'Build')
    ?.attributes.get('targetVersion');
  const serves = `a ${served.game} build has the target version ${served.targetVersion}`;
  if (target === undefined) {
    return badBuild('it has no targetVersion, which PoB reads as an old game version', serves);
  }
  if (target !== served.targetVersion) {
    return badBuild(`PoB does not serve the target version ${named(target)}`, serves);
  }
  const unknown = treeVersionsOf(root).find((tree) => !served.treeVersions.includes(tree));
  return unknown === undefined
    ? null
    : badBuild(
        `PoB ${served.pobVersion} has no passive tree of the version ${named(unknown)}`,
        `its newest tree is ${served.treeVersions.at(-1) ?? 'none'}`,
      );
};

const xmlOf = ({ kind, text }: BuildText): Result<string, Refusal> => {
  if (Buffer.byteLength(text) > MAX_BUILD_BYTES) {
    return badBuild(TOO_LARGE);
  }
  if (!text.isWellFormed()) {
    return badBuild('it holds half of a Unicode character');
  }
  return kind === 'code'
    ? textOfCode(text)
    : { ok: true, value: text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text };
};

type Opened = { readonly game: Game; readonly xml: string; readonly root: XmlElement };

// A text down to its root element, whatever versions it names.
const openedOf = (input: BuildText): Result<Opened, Refusal> => {
  const xml = xmlOf(input);
  if (!xml.ok) {
    return xml;
  }
  const root = parseBuildXml(xml.value);
  if (!root.ok) {
    return badBuild(root.error);
  }
  const game = gameOf(root.value.name);
  return game === null
    ? badBuild('its root element is neither PathOfBuilding nor PathOfBuilding2')
    : { ok: true, value: { game, xml: xml.value, root: root.value } };
};

/** The id, the game and the XML of a text, PoB's own save after a change included, or why PoB must not see it. */
export const readBuild = (
  input: BuildText,
  versions: ServedVersions,
): Result<ReadBuild, Refusal> => {
  const opened = openedOf(input);
  if (!opened.ok) {
    return opened;
  }
  const { game, xml, root } = opened.value;
  return versionRefusal(root, versions[game]) ?? { ok: true, value: { id: idOf(root), game, xml } };
};

/**
 * The game of a code or an XML by its root element, null when the text is no build. It judges no version the
 * build names: `readBuild` does at the load, and says which.
 */
export const opens = (text: string): { readonly game: Game } | null => {
  const opened = openedOf({ kind: text.startsWith('<') ? 'xml' : 'code', text });
  return opened.ok ? { game: opened.value.game } : null;
};

const DRIVE = /^[a-z]:[\\/]/iu;
// A colon past the drive opens another stream of the file, the others stand in no Windows name.
const NO_NAME = /[<>:"|?*\p{Cc}]/u;
// Windows opens the device for these names in any folder and behind any extension.
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³]) *(?:\.|$)/iu;

/** Why a path is refused by its form alone. Asks no disk. */
export const pathRefusal = (path: string): Refused | null => {
  if (!DRIVE.test(path)) {
    return badFile(
      'its path must be absolute and start with a drive letter, so no network path and no device prefix',
    );
  }
  const rest = path.slice(2);
  if (NO_NAME.test(rest)) {
    return badFile('its path holds a character that stands in no file name');
  }
  return rest.split(/[\\/]/u).some((part) => DEVICE.test(part))
    ? badFile('its path names a device')
    : null;
};

/** A build itself, or what `load` finds one in: a character or a saved web page. */
type FileKind = BuildText['kind'] | 'json' | 'page';

const textKindOf = (path: string): FileKind | null => {
  switch (win32.extname(path).toLowerCase()) {
    case '.xml':
      return 'xml';
    case '.txt':
      return 'code';
    case '.json':
      return 'json';
    case '.html':
    case '.htm':
      return 'page';
    default:
      return null;
  }
};

type FileBytes = {
  readonly kind: FileKind;
  readonly bytes: Uint8Array;
  readonly fileStamp: FileStamp;
};

const fileBytes = async (
  path: string,
  files: BuildFileReader,
): Promise<Result<FileBytes, Refusal>> => {
  if ((await files.kind(path)) !== 'file') {
    return badFile('there is no plain file at this path');
  }
  const kind = textKindOf(path);
  if (kind === null) {
    return badFile(
      'a build file ends in .xml, an export code in .txt, a character of GGG in .json, a saved page of mobalytics.gg in .html',
    );
  }
  const fileStamp = await files.fileStamp(path);
  if (fileStamp.sizeBytes > MAX_BUILD_BYTES) {
    return badFile(TOO_LARGE);
  }
  // One byte more than the size: a file that grew since is seen and never read whole.
  const bytes = await files.readRange(path, 0, fileStamp.sizeBytes + 1);
  return bytes.length === fileStamp.sizeBytes
    ? { ok: true, value: { kind, bytes, fileStamp } }
    : badFile('it changed while it was read');
};

const diskReason = (error: unknown): string =>
  error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? `the disk answered ${error.code}`
    : 'the disk call failed';

const diskBytes = async (
  path: string,
  files: BuildFileReader,
): Promise<Result<FileBytes, Refusal>> => {
  try {
    return await fileBytes(path, files);
  } catch (error) {
    return badFile(diskReason(error));
  }
};

/** The text of a file, by the rules of a build file. */
export const readFileText = async (
  path: string,
  files: BuildFileReader,
): Promise<Result<{ readonly text: string; readonly fileStamp: FileStamp }, Refusal>> => {
  const read = pathRefusal(path) ?? (await diskBytes(path, files));
  if (!read.ok) {
    return read;
  }
  const { bytes, fileStamp } = read.value;
  const text = utf8TextOf(bytes);
  return text.ok ? { ok: true, value: { text: text.value, fileStamp } } : text;
};

export type ReadBuildFile = ReadBuild & { readonly fileStamp: FileStamp };

/** A build from a file, with the stamp it had at the read. A path refused by its form never reaches the disk. */
export const readBuildFile = async (
  path: string,
  files: BuildFileReader,
  versions: ServedVersions,
): Promise<Result<ReadBuildFile, Refusal>> => {
  const read = pathRefusal(path) ?? (await diskBytes(path, files));
  if (!read.ok) {
    return read;
  }
  const { kind, bytes, fileStamp } = read.value;
  if (kind === 'json' || kind === 'page') {
    return badFile(
      'a .json and a web page are no build themselves: `load` takes the build out of them',
    );
  }
  const text = utf8TextOf(bytes);
  const build = text.ok ? readBuild({ kind, text: text.value }, versions) : text;
  return build.ok ? { ok: true, value: { ...build.value, fileStamp } } : build;
};

/** Whether the file a build came from is still the one that was read. */
export type SourceState =
  | { readonly kind: 'no-file' | 'same' | 'changed' }
  | { readonly kind: 'unreadable'; readonly reason: string };

const unreadable = (error: unknown): SourceState => ({
  kind: 'unreadable',
  reason: diskReason(error),
});

export const sourceState = async (
  { source, fileStamp }: Pick<PobBuild, 'source' | 'fileStamp'>,
  files: Pick<BuildFileReader, 'fileStamp'>,
): Promise<SourceState> => {
  if (source.kind !== 'file' || fileStamp === null) {
    return { kind: 'no-file' };
  }
  try {
    const now = await files.fileStamp(source.path);
    const same =
      now.sizeBytes === fileStamp.sizeBytes && now.modifiedAtMs === fileStamp.modifiedAtMs;
    return { kind: same ? 'same' : 'changed' };
  } catch (error) {
    return unreadable(error);
  }
};
