// Saves a held build into a file (S43 R24 to R26, R28, R31): whose file stands there and whether it may go, whether the text still gives the numbers of the build, the write itself, and the build's new name.
import { win32 } from 'node:path';
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { valueOf, valueText } from '../answers/value.ts';
import type { FileState, PobBuild } from '../builds/build.ts';
import { elementsOf, parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import type { BuildStore } from '../builds/build-store.ts';
import { refuse } from '../commands/command.ts';
import type { Outputs, PobValue } from '../engine/protocol.ts';
import { differingOutputs } from '../engine/reference.ts';
import { reasonOf } from '../files/json-file.ts';
import type { LineStore } from '../lines/line-store.ts';
import { textOf } from '../same/elements.ts';
import { type SaveFolders, type SaveRules, targetOf } from './name.ts';
import type { SaveDeps } from './pending.ts';
import { createRecords, type SaveRecords, sha256Of } from './records.ts';
import { createSaver, type Saver, type SaveOutcome } from './replace.ts';
import { rewrittenLines } from './rewritten.ts';
import type { BuildSaves, OldFile, RewrittenCheck, SaveAsk, SavedBuild } from './types.ts';

export type BuildSavesDeps = SaveDeps & {
  /** The setting `pob.buildsFolder` of each game, null when it is empty. */
  readonly buildsFolders: SaveFolders['builds'];
  readonly saveRules: SaveRules;
  readonly builds: Pick<BuildStore, 'get' | 'put'>;
  readonly lines: Pick<LineStore, 'join'>;
};

const notCompared = (why: string): RewrittenCheck => ({ kind: 'not compared', why });

// The first build of the chain holds the text as it came. With one between them gone, what was changed is not known either.
const comparedWithOrigin = async (
  build: PobBuild,
  builds: Pick<BuildStore, 'get'>,
): Promise<RewrittenCheck> => {
  const seen = new Set<string>();
  const touched: string[] = [];
  let at = build;
  while (at.source.kind === 'change') {
    const { parent, changes } = at.source;
    seen.add(at.id);
    touched.push(...changes.flatMap((change) => ('slot' in change ? [change.slot] : [])));
    const next = seen.has(parent) ? null : await builds.get(parent);
    if (next === null) {
      return notCompared(`the build ${parent} it was made of is held no more`);
    }
    at = next;
  }
  return { kind: 'compared', lines: rewrittenLines(at.xml, build.xml, touched) };
};

/** R26: the lines PoB rewrote in the items no change touched. A build that is no change holds its text as it came. */
export const rewrittenOf = async (
  build: PobBuild,
  builds: Pick<BuildStore, 'get'>,
): Promise<RewrittenCheck> => {
  try {
    return await comparedWithOrigin(build, builds);
  } catch (error) {
    return notCompared(reasonOf(error));
  }
};

const lineText = (line: string | null, none: string): string =>
  line === null ? none : `"${line}"`;

export const rewrittenRows = (check: RewrittenCheck): readonly string[] => {
  if (check.kind === 'not compared') {
    return [
      `Whether Path of Building rewrote a line of an item nobody changed is not known: ${check.why}`,
    ];
  }
  return check.lines.length === 0
    ? []
    : [
        `WARNING: Path of Building rewrote ${String(check.lines.length)} lines of items nobody changed when it saved the change, and this text holds them so:`,
        ...check.lines.map(
          ({ item, places, mine, theirs }) =>
            `- ${places === '' ? 'in no slot' : places}, ${item}: was ${lineText(mine, 'not there')}, is ${lineText(theirs, 'gone')}`,
        ),
      ];
};

const DIFFERENCES_SHOWN = 10;

// Not rounded: two values can differ past the digits an answer shows.
const exactText = (value: PobValue | undefined): string =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : valueText(valueOf(value));

type Refused = { readonly ok: false; readonly error: Refusal };

const numbersRefusal = (measured: Outputs, now: Outputs): Refused | null => {
  const names = differingOutputs(measured, now);
  if (names.length === 0) {
    return null;
  }
  const shown = names
    .slice(0, DIFFERENCES_SHOWN)
    .map(
      (name) =>
        `${name}: the build ${exactText(measured.get(name))}, the text ${exactText(now.get(name))}`,
    );
  const left = names.length - shown.length;
  const more = left === 0 ? '' : `; and ${String(left)} more outputs`;
  return refuse(
    'save-failed',
    `Nothing was written: the saved text gives other numbers than the build. ${shown.join('; ')}${more}.`,
  );
};

const whyNotCompared = ({ measured }: PobBuild, commit: string): string | null => {
  if (measured === null) {
    return 'no earlier measurement of this build is kept';
  }
  return measured.pin === commit
    ? null
    : 'the build was measured on another commit of Path of Building';
};

// The notes of the build, and in PoE2 those of each tree.
const notesIn = (element: XmlElement): readonly string[] =>
  elementsOf(element).flatMap((child) =>
    child.name === 'Notes' ? [textOf(child)].filter((text) => text !== '') : notesIn(child),
  );

const notesOf = (bytes: Uint8Array): readonly string[] | null => {
  const root = parseBuildXml(new TextDecoder().decode(bytes));
  return root.ok ? notesIn(root.value) : null;
};

const ROOTS: readonly string[] = ['PathOfBuilding', 'PathOfBuilding2'] as const;

/** Of either game, whatever versions it names. */
const isBuild = (bytes: Uint8Array): boolean => {
  const root = parseBuildXml(new TextDecoder().decode(bytes));
  return root.ok && ROOTS.includes(root.value.name);
};

type Replaced = Extract<OldFile, { readonly kind: 'replaced' }>;

const notesLeft = (old: Uint8Array, text: Uint8Array): Replaced['notes'] => {
  const [before, now] = [notesOf(old), notesOf(text)];
  if (before === null || now === null) {
    return 'not known';
  }
  return before.every((note) => now.includes(note)) ? 'all there' : 'left out';
};

type OldBytes = Pick<
  Extract<SaveOutcome, { readonly kind: 'saved' | 'changed' | 'failed' }>,
  'copy' | 'beside'
>;

const placesOf = ({ copy, beside }: OldBytes): readonly string[] =>
  [copy, beside].filter((path) => path !== null);

const oldBytesText = (old: OldBytes): string =>
  [
    ...(old.beside === null
      ? []
      : [
          ' The old file could not get its name back: the next save of it or the next start tries again.',
        ]),
    ...(placesOf(old).length === 0
      ? []
      : [` The bytes it had before are in ${placesOf(old).join(' and in ')}.`]),
  ].join('');

type Put = {
  readonly isWritten: boolean;
  readonly heldIn: readonly string[];
  readonly unfinished: readonly string[];
};

const putOf = (path: string, outcome: SaveOutcome): Result<Put, Refusal> => {
  switch (outcome.kind) {
    case 'same':
      return { ok: true, value: { isWritten: false, heldIn: [], unfinished: [] } };
    case 'saved': {
      const unfinished = outcome.unfinished === null ? [] : [outcome.unfinished];
      return { ok: true, value: { isWritten: true, heldIn: placesOf(outcome), unfinished } };
    }
    case 'exists':
      return refuse(
        'file-exists',
        `Nothing was written: a file came to ${path} while this build was measured, and it stays as it is.`,
        'the same call again says whose file it is',
      );
    case 'changed':
      return refuse(
        'file-changed',
        `The build was not saved: another program wrote ${path} meanwhile, and what it wrote stays.${oldBytesText(outcome)}`,
        'ask the user whether Path of Building has this file open, then give the same call again',
      );
    case 'failed':
      return refuse(
        'save-failed',
        `The build was not saved to ${path}, it ended at "${outcome.step}": ${outcome.reason}.${oldBytesText(outcome)}`,
      );
  }
};

const stateUnknown = (path: string, error: unknown): FileState => ({
  state: 'unreadable',
  path,
  reason: reasonOf(error),
});

/** The bytes the decision of R28 was made on, null when there was no file. */
type Seen = Uint8Array | null;

class FolderBuildSaves implements BuildSaves {
  readonly #deps: BuildSavesDeps;
  readonly #saver: Saver;
  readonly #records: SaveRecords;
  /** The build each saved file was written for, by its real path. */
  readonly #savedFor = new Map<string, string>();
  #broken: readonly string[] = [];

  constructor(deps: BuildSavesDeps) {
    const { files, dataDir, wait } = deps;
    this.#deps = deps;
    this.#saver = createSaver(deps);
    this.#records = createRecords({ files, dir: win32.join(dataDir, 'pob', 'saves'), wait });
  }

  readonly save: BuildSaves['save'] = async (ask) => {
    const { build, to, measure } = ask;
    const { files, builds, dataDir, buildsFolders, saveRules } = this.#deps;
    const folders = { dataDir, builds: buildsFolders, rules: saveRules };
    const target = await targetOf({ ...to, game: build.game, folders, files });
    if (!target.ok) {
      return target;
    }
    const { path, exists } = target.value;
    const rewritten = await rewrittenOf(build, builds);
    const seen: Result<Seen, Refusal> = exists
      ? await this.#mayGo(path, ask, rewritten)
      : { ok: true, value: null };
    if (!seen.ok) {
      return seen;
    }
    const read = await measure();
    if (!read.ok) {
      return read;
    }
    const why = whyNotCompared(build, read.value.basis.commit);
    const differs =
      why !== null || build.measured === null
        ? null
        : numbersRefusal(build.measured.outputs, read.value.measured.outputs);
    const done = differs ?? (await this.#write(path, ask, seen.value));
    return done.ok
      ? {
          ok: true,
          value: {
            ...{ path, read: read.value, notCompared: why, rewritten, ...done.value },
            isListedByPob: 'file' in to || buildsFolders[build.game] !== null,
          },
        }
      : done;
  };

  readonly isOwnWrite: BuildSaves['isOwnWrite'] = async (path) =>
    (await this.#stateOf(path)).state === 'same';

  readonly savesOf: BuildSaves['savesOf'] = async (buildId) =>
    Promise.all(
      [...this.#savedFor]
        .filter(([, savedFor]) => savedFor === buildId)
        .map(async ([path]) => this.#stateOf(path)),
    );

  readonly held: BuildSaves['held'] = async () => {
    const { files, dataDir } = this.#deps;
    const dir = win32.join(dataDir, 'pob', 'copies');
    const names = await files.listNames(dir);
    const stamps = await Promise.all(
      names.map(async (name) => files.fileStamp(win32.join(dir, name))),
    );
    return {
      records: this.#savedFor.size,
      copies: {
        files: stamps.length,
        bytes: stamps.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0),
      },
      broken: this.#broken,
    };
  };

  readonly start: BuildSaves['start'] = async () => {
    const finished = await this.#saver.finishPending();
    const { records, broken } = await this.#records.all();
    this.#broken = broken.map(({ file }) => file);
    for (const { path, saved } of records) {
      if (saved !== null) {
        this.#savedFor.set(path, saved.buildId);
      }
    }
    return finished;
  };

  async #stateOf(path: string): Promise<FileState> {
    const { files } = this.#deps;
    try {
      const real = files.realPath(path);
      const owner = await this.#saver.ownerOf(real, await files.readBytes(real));
      return owner === 'module' ? { state: 'same' } : { state: 'changed', path };
    } catch (error) {
      return stateUnknown(path, error);
    }
  }

  // R28. The bytes it is decided on are the ones the replace has to find.
  async #mayGo(
    path: string,
    { build, replace, ownerWords }: SaveAsk,
    rewritten: RewrittenCheck,
  ): Promise<Result<Seen, Refusal>> {
    let bytes: Uint8Array;
    try {
      bytes = await this.#deps.files.readBytes(path);
    } catch (error) {
      return refuse(
        'file-unreadable',
        `Nothing was written: there is a file at ${path} and it cannot be read: ${reasonOf(error)}.`,
      );
    }
    if (!isBuild(bytes)) {
      return refuse(
        'own-file',
        `Nothing was written: the file ${path} is no build of Path of Building, or not a whole one. Such a file is never replaced.`,
        'another `name`',
      );
    }
    const owner = await this.#saver.ownerOf(path, bytes);
    if (ownerWords !== null || (owner === 'module' && replace === 'module-file')) {
      return { ok: true, value: bytes };
    }
    if (owner === 'module') {
      return refuse(
        'file-exists',
        `Nothing was written: there is a file at ${path} already. This module wrote it, and nobody changed it since.`,
        'another `name`, or `replace` with the word module-file: a copy of the old one is kept',
      );
    }
    return refuse(
      'own-file',
      [
        `Nothing was written: the file ${path} is the user's, the module did not write what is in it. They have to be asked whether build ${build.id} may replace it. A copy of their file is made first.`,
        ...rewrittenRows(rewritten),
      ].join('\n'),
      'another `name`; or, when they agree, the same call with `owner_words`: their own words, quoted',
    );
  }

  async #write(
    path: string,
    { build, ownerWords }: SaveAsk,
    seen: Seen,
  ): Promise<Result<Pick<SavedBuild, 'build' | 'old' | 'unfinished'>, Refusal>> {
    const bytes = new TextEncoder().encode(build.xml);
    const text = {
      bytes,
      for: { buildId: build.id, ownerWords: seen === null ? null : ownerWords },
    };
    const put = putOf(
      path,
      seen === null
        ? await this.#saver.putNew(path, text)
        : await this.#saver.replace(path, { ...text, seenHash: sha256Of(seen) }),
    );
    if (!put.ok) {
      return put;
    }
    const { isWritten, heldIn, unfinished } = put.value;
    let old: OldFile = { kind: 'same' };
    if (isWritten) {
      this.#savedFor.set(path, build.id);
      old =
        seen === null
          ? { kind: 'none' }
          : { kind: 'replaced', heldIn, notes: notesLeft(seen, bytes) };
    }
    const named = await this.#named(build, path);
    return {
      ok: true,
      value: { build: named.build, old, unfinished: [...unfinished, ...named.unfinished] },
    };
  }

  // The file is written: what fails here is told and takes nothing back.
  async #named(build: PobBuild, path: string): Promise<Pick<SavedBuild, 'build' | 'unfinished'>> {
    const { builds, lines, files } = this.#deps;
    const unfinished: string[] = [];
    let named = build;
    try {
      named = await builds.put({ ...build, label: win32.parse(path).name });
    } catch (error) {
      unfinished.push(`the build keeps the name "${build.label}": ${reasonOf(error)}`);
    }
    try {
      const { id, game, label, xml, source } = named;
      const file = source.kind === 'file' ? files.realPath(source.path) : null;
      const joined = await lines.join({ id, game, label, xml, file }, 'save', id);
      unfinished.push(...(joined.ok ? [] : [joined.error.message]));
    } catch (error) {
      unfinished.push(`this save is not in the history of the build: ${reasonOf(error)}`);
    }
    return { build: named, unfinished };
  }
}

export const createBuildSaves = (deps: BuildSavesDeps): BuildSaves => new FolderBuildSaves(deps);
