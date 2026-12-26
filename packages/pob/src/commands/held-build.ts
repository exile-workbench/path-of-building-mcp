// What every command about a held build starts with: the build by its id, its numbers, and whether its file is still the one that was read (S40 R10, R12, R13, R22).
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import { headlineOf } from '../answers/headline.ts';
import type { Headline } from '../answers/headline.ts';
import type { FileNote, FileState, PobBuild } from '../builds/build.ts';
import type { BuildStore, HeldBuild } from '../builds/build-store.ts';
import { sourceState } from '../builds/read-build.ts';
import type { BuildFacts, Measured } from '../engine/protocol.ts';
import { differingOutputs } from '../engine/reference.ts';
import { measure } from './ask-engine.ts';
import { refuse } from './command.ts';
import type { Call } from './command.ts';
import { lostSinceWarnings } from './lost-since.ts';
import { firstOf } from './words.ts';

const HELD_SHOWN = 20;

const reasonOf = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }
  return 'code' in error && typeof error.code === 'string' ? error.code : error.message;
};

/** A call of the store. It rejects when the disk does, which says nothing about any build. */
export const stored = async <T>(work: () => Promise<T>): Promise<Result<T, Refusal>> => {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return refuse(
      'file-unreadable',
      `The held builds cannot be read or written now: ${reasonOf(error)}. Whether the build is held is not known, nothing was changed.`,
      String.raw`try the same call again: the builds are files under pob\builds in the data folder`,
    );
  }
};

const heldHint = (held: readonly HeldBuild[]): string => {
  if (held.length === 0) {
    return 'no build is held: `load` with `file`, `code` or `xml` answers an id';
  }
  const named = held.map(({ id, label }) => `${id} "${label}"`);
  return `the held builds, newest first: ${firstOf(named, HELD_SHOWN)}. \`builds\` lists them all`;
};

type Refused = { readonly ok: false; readonly error: Refusal };

/** Why `id` gives no build, with the ids that do. `id` is null when the caller named none. */
export const unknownBuild = async (
  id: string | null,
  { builds }: Pick<Call, 'builds'>,
): Promise<Refused> => {
  const known = await stored(async () => ({
    held: await builds.list(),
    broken: await builds.broken(),
  }));
  if (!known.ok) {
    return known;
  }
  const { held, broken } = known.value;
  const why = broken.find(({ file }) => id !== null && file === `${id}.json`)?.reason;
  const message =
    id === null
      ? 'No build was named: the argument `build_id` is missing or is no text.'
      : `No build "${id}" is held.`;
  return refuse(
    'unknown-build',
    why === undefined ? message : `${message} Its stored file is broken: ${why}. Load it again.`,
    heldHint(held),
  );
};

type NewBuild = Parameters<BuildStore['put']>[0];

/**
 * Holds a build and writes the numbers it was measured with into its record. A record of the same checkout stands: it
 * is the first measurement, and a later base is held against it (S41 R3).
 */
export const heldWith = async (
  input: NewBuild,
  { outputs }: Measured,
  { builds, versions }: Call,
): Promise<Result<PobBuild, Refusal>> =>
  stored(async () => {
    const build = await builds.put(input);
    const { commit: pin } = versions[build.game];
    if (build.measured?.pin === pin) {
      return build;
    }
    const measured = { pin, outputs };
    await builds.setMeasured(build.id, measured);
    return { ...build, measured };
  });

const NAMES_SHOWN = 10;

/**
 * The same for a text PoB saved after a change: it is loaded again first, as PoB can give a roll to another line on its
 * own save, and no build is held whose numbers are not the measured ones (S41 R35).
 */
export const heldSaved = async (
  input: NewBuild,
  measured: Measured,
  call: Call,
): Promise<Result<PobBuild, Refusal>> => {
  const again = await measure(input, [], call);
  if (!again.ok) {
    return again;
  }
  const names = differingOutputs(measured.outputs, again.value.outputs);
  return names.length === 0
    ? heldWith(input, measured, call)
    : refuse(
        'not-applied',
        `The changed build reads other numbers once Path of Building has saved and loaded it, so no build was made. ${String(names.length)} outputs differ: ${firstOf(names, NAMES_SHOWN)}.`,
        '`try` measures changes without a save, so its numbers hold',
      );
};

/** A name for a build that has none: the character and its main skill. */
export const characterLabel = ({ identity, mainSkill }: BuildFacts): string =>
  [
    `level ${String(identity.level)} ${identity.ascendancy === '' ? identity.className : identity.ascendancy}`,
    ...(mainSkill === null ? [] : [mainSkill.name]),
  ].join(', ');

/** The build by its id, or the refusal that names the held ones. */
export const foundBuild = async (id: string, call: Call): Promise<Result<PobBuild, Refusal>> => {
  const found = await stored(async () => call.builds.get(id));
  if (!found.ok) {
    return found;
  }
  return found.value === null ? unknownBuild(id, call) : { ok: true, value: found.value };
};

export const heldBuild = async (id: string, call: Call): Promise<Result<PobBuild, Refusal>> => {
  const found = await foundBuild(id, call);
  if (found.ok) {
    await call.history.named(found.value);
  }
  return found;
};

// A chain can close on itself: a build that was removed and made again by a change back.
const originOf = (
  build: HeldBuild,
  held: ReadonlyMap<string, HeldBuild>,
): Result<HeldBuild, string> => {
  const seen = new Set<string>();
  let at = build;
  while (at.source.kind === 'change') {
    const { parent } = at.source;
    const next = held.get(parent);
    if (next === undefined || seen.has(parent)) {
      return { ok: false, error: parent };
    }
    seen.add(parent);
    at = next;
  }
  return { ok: true, value: at };
};

const sourceFileState = async (
  build: HeldBuild,
  held: readonly HeldBuild[],
  { files, saves }: Pick<Call, 'files' | 'saves'>,
): Promise<FileState> => {
  const origin = originOf(build, new Map(held.map((each) => [each.id, each])));
  if (!origin.ok) {
    return { state: 'parent-gone', parent: origin.error };
  }
  const { source } = origin.value;
  const now = await sourceState(origin.value, files);
  const path = source.kind === 'file' ? source.path : '';
  switch (now.kind) {
    case 'changed':
      // What the module wrote there itself is no change somebody else made (S43 R31).
      return (await saves.isOwnWrite(path)) ? { state: 'same' } : { state: 'changed', path };
    case 'unreadable':
      return { state: 'unreadable', path, reason: now.reason };
    case 'no-file':
    case 'same':
      return { state: now.kind };
  }
};

const isGone = (
  state: FileState,
): state is Extract<FileState, { readonly state: 'changed' | 'unreadable' }> =>
  state.state === 'changed' || state.state === 'unreadable';

/** `held` is the whole list: a changed build finds the file of its first parent there. */
export const fileNoteOf = async (
  build: HeldBuild,
  held: readonly HeldBuild[],
  call: Pick<Call, 'files' | 'saves'>,
): Promise<FileNote> => {
  const source = await sourceFileState(build, held, call);
  const told = isGone(source) ? source.path.toLowerCase() : null;
  const saved = (await call.saves.savesOf(build.id))
    .filter(isGone)
    .filter(({ path }) => path.toLowerCase() !== told);
  return saved.length === 0 ? source : { ...source, saved };
};

const savedFileRows = ({ saved = [] }: FileNote): readonly string[] =>
  saved.map((file) =>
    file.state === 'changed'
      ? `WARNING: the file ${file.path} this build was saved to holds something else now: another program wrote it after the save. This answer is about the build as it was saved`
      : `WARNING: whether the file ${file.path} this build was saved to is still the same is not known, ${file.reason}: it may be moved or deleted. This answer is about the build as it was saved`,
  );

const sourceFileRows = (note: FileState): readonly string[] => {
  switch (note.state) {
    case 'changed':
      return [
        `WARNING: the file ${note.path} changed on disk after this build was read, this answer is about the older content. \`load\` with that \`file\` reads the new one`,
      ];
    case 'unreadable':
      return [
        `WARNING: whether the file ${note.path} changed after this build was read is not known, ${note.reason}: it may be moved or deleted. This answer is about the content that was read`,
      ];
    case 'parent-gone':
      return [
        `Whether the file behind this build changed is not known: its parent build ${note.parent} is held no more`,
      ];
    case 'no-file':
    case 'same':
      return [];
  }
};

export const fileNoteRows = (note: FileNote): readonly string[] => [
  ...sourceFileRows(note),
  ...savedFileRows(note),
];

export const fileNote = async (
  build: HeldBuild,
  call: Call,
): Promise<Result<FileNote, Refusal>> => {
  if (build.source.kind !== 'change') {
    return { ok: true, value: await fileNoteOf(build, [], call) };
  }
  const held = await stored(call.builds.list);
  return held.ok ? { ok: true, value: await fileNoteOf(build, held.value, call) } : held;
};

/** A measured build with everything an answer about it carries. */
export type Read = {
  readonly build: PobBuild;
  readonly measured: Measured;
  readonly basis: Basis;
  readonly headline: Headline;
  readonly file: FileNote;
};

export const readOf = async (
  build: PobBuild,
  measured: Measured,
  call: Call,
): Promise<Result<Read, Refusal>> => {
  const file = await fileNote(build, call);
  if (!file.ok) {
    return file;
  }
  const { outputs, facts } = measured;
  const headline = headlineOf(build.game, outputs, facts);
  return {
    ok: true,
    value: {
      build,
      measured,
      basis: basisOf(build, facts, call.versions[build.game]),
      headline: {
        ...headline,
        warnings: [...headline.warnings, ...lostSinceWarnings(build, facts)],
      },
      file: file.value,
    },
  };
};

/** A held build, measured as it stands. */
export const readNow = async (build: PobBuild, call: Call): Promise<Result<Read, Refusal>> => {
  const measured = await measure(build, [], call);
  return measured.ok ? readOf(build, measured.value, call) : measured;
};

/** The build by its id, measured as it stands. */
export const readHeld = async (id: string, call: Call): Promise<Result<Read, Refusal>> => {
  const build = await heldBuild(id, call);
  return build.ok ? readNow(build.value, call) : build;
};
