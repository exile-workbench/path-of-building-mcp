// The held builds on disk (Repository, S40 R10): one JSON file per build, written by a temp file and a rename, at most 200 of his kept, and beside them the few the daemon imported by itself (S40 R31). One call at a time, so two writes never meet.
import { join } from 'node:path';
import { AGENT_BUILD_SITES, GameSchema, parseJson } from '@exile-workbench/contracts';
import { z } from 'zod';
import { EngineChangeSchema } from '../engine/change-schema.ts';
import type { MeasuredOutputs, PobBuild } from './build.ts';
import { ordinal } from './build-id.ts';

/** R10: how many builds are kept. */
export const MAX_BUILDS = 200;
/** S40 R31: how many of the daemon's own imports are kept, two a character. */
export const MAX_AUTO = 20;

/** The disk calls of the builds folder: those the daemon's fs adapter has, and `replaceFile`, which is new to it. */
export type BuildFiles = {
  /** mkdir -p. */
  readonly makeDir: (path: string) => Promise<void>;
  readonly listNames: (path: string) => Promise<readonly string[]>;
  readonly readBytes: (path: string) => Promise<Uint8Array>;
  readonly writeBytes: (path: string, bytes: Uint8Array) => Promise<void>;
  /** Renames `from` to `to` in one step, an existing `to` replaced. */
  readonly replaceFile: (from: string, to: string) => Promise<void>;
  /** An absent file is fine. */
  readonly removeFile: (path: string) => Promise<void>;
};

/** A build as a list shows it, without its XML, its outputs and what it lost. */
export type HeldBuild = Omit<PobBuild, 'xml' | 'measured' | 'lost'>;

/** A file of the folder that gives no build, or that could not be removed. */
export type BrokenBuildFile = { readonly file: string; readonly reason: string };

type NewBuild = Omit<PobBuild, 'loadedAtMs' | 'measured'>;

export type BuildStore = {
  /** Holds a build under the id `readBuild` gave its text and answers it as held: a known id keeps its text and what was measured, and takes the new label and time, the source and stamp only of a load from a file, or of his own character over one given as JSON. A build is `auto` only while every put of it was: his own load makes it his, and his change of one makes that one his too. */
  readonly put: (build: NewBuild) => Promise<PobBuild>;
  /**
   * Holds the builds of one import as `auto` in one turn, a parent before what was made of it. A child's file is written
   * first: a stop between two leaves a child with no parent, which stands for nothing, never a parent alone.
   */
  readonly putAuto: (made: readonly NewBuild[]) => Promise<void>;
  /** Writes what the first measurement gave, or the right one over a wrong one (S41 R3). False = the build is not held any more. */
  readonly setMeasured: (id: string, measured: MeasuredOutputs) => Promise<boolean>;
  /** The build, null when it is not held. It counts as used now. */
  readonly get: (id: string) => Promise<PobBuild | null>;
  /** Removes those of the ids that are `auto`. A build of his stays. */
  readonly dropAuto: (ids: readonly string[]) => Promise<void>;
  /** Newest first. */
  readonly list: () => Promise<readonly HeldBuild[]>;
  readonly broken: () => Promise<readonly BrokenBuildFile[]>;
};

export type BuildStoreDeps = {
  readonly files: BuildFiles;
  readonly dir: string;
  readonly clock: { readonly nowMs: () => number };
};

/** JSON holds no Infinity and no NaN: an output that is one stands in `words`, by S40 R14's word for it. */
const WORDS = {
  infinite: Infinity,
  'minus infinite': -Infinity,
  'not computed here': Number.NaN,
} as const;
const wordOf = (value: number): keyof typeof WORDS => {
  if (Number.isNaN(value)) {
    return 'not computed here';
  }
  return value > 0 ? 'infinite' : 'minus infinite';
};

const MeasuredSchema = z
  .strictObject({
    pin: z.string(),
    outputs: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
    words: z.record(z.string(), z.enum(['infinite', 'minus infinite', 'not computed here'])),
  })
  .transform(({ pin, outputs, words }): MeasuredOutputs => {
    const read = Object.entries(words).map(([name, word]) => [name, WORDS[word]] as const);
    return { pin, outputs: new Map([...Object.entries(outputs), ...read]) };
  });

const StoredBuildSchema: z.ZodType<PobBuild> = z.strictObject({
  id: z.string().regex(/^b[0-9a-f]{12}$/u),
  game: GameSchema,
  label: z.string(),
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('file'), path: z.string() }),
    z.strictObject({ kind: z.literal('code') }),
    z.strictObject({ kind: z.literal('xml') }),
    z.strictObject({
      kind: z.literal('change'),
      parent: z.string(),
      changes: z.array(EngineChangeSchema),
    }),
    z.strictObject({ kind: z.literal('import'), given: z.literal('json').exactOptional() }),
    // One part of an id, no slash: what stands before it can name its author.
    z.strictObject({
      kind: z.literal('link'),
      site: z.enum(AGENT_BUILD_SITES),
      id: z.string().regex(/^[\w-]{1,100}$/u),
    }),
    z.strictObject({ kind: z.literal('ladder'), asOf: z.iso.datetime() }),
  ]),
  xml: z.string(),
  loadedAtMs: z.number(),
  fileStamp: z.strictObject({ sizeBytes: z.number(), modifiedAtMs: z.number() }).nullable(),
  // A file of S40 has none.
  measured: MeasuredSchema.nullable().default(null),
  // An import made before 25.12.2026 has none until it is measured by another checkout.
  importedWith: z.string().exactOptional(),
  lost: z
    .array(
      z.strictObject({
        ...{ slot: z.string(), name: z.string(), why: z.enum(['unread', 'not worn']) },
        ...{ set: z.number(), since: z.string() },
      }),
    )
    .exactOptional(),
  auto: z.literal(true).exactOptional(),
  // A file made before S45 has none, as a build of any source but a character.
  pointsAtLeast: z
    .strictObject({
      tree: z.int().nonnegative(),
      weaponSets: z.tuple([z.int().nonnegative(), z.int().nonnegative()]).exactOptional(),
    })
    .exactOptional(),
});

type StoredMeasured = z.input<typeof MeasuredSchema>;
const storedMeasured = ({ pin, outputs }: MeasuredOutputs): StoredMeasured => {
  const stored: StoredMeasured = { pin, outputs: {}, words: {} };
  for (const [name, value] of outputs) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      stored.words[name] = wordOf(value);
    } else {
      stored.outputs[name] = value;
    }
  }
  return stored;
};

const JSON_END = '.json';
const TEMP_END = '.json.tmp';
const fileOf = (id: string): string => `${id}${JSON_END}`;

/** His account gave the character, and the held one was brought as JSON. */
const isProvenOwn = (source: PobBuild['source'], before: HeldBuild | undefined): boolean =>
  source.kind === 'import' &&
  source.given === undefined &&
  before?.source.kind === 'import' &&
  before.source.given === 'json';

const heldOf = (build: PobBuild): HeldBuild => {
  const { id, game, label, source, loadedAtMs, fileStamp, auto } = build;
  return {
    ...{ id, game, label, source, loadedAtMs, fileStamp },
    ...(auto === undefined ? {} : { auto }),
  };
};

const oldestFirst = (a: HeldBuild, b: HeldBuild): number =>
  a.loadedAtMs === b.loadedAtMs ? ordinal(a.id, b.id) : a.loadedAtMs - b.loadedAtMs;

const reasonOf = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }
  return 'code' in error && typeof error.code === 'string' ? error.code : error.message;
};

type Stored =
  | { readonly kind: 'build'; readonly build: PobBuild }
  | { readonly kind: 'broken'; readonly reason: string }
  | { readonly kind: 'unreadable'; readonly reason: string };

const broken = (reason: string): Stored => ({ kind: 'broken', reason });
const unreadable = (error: unknown): Stored => ({ kind: 'unreadable', reason: reasonOf(error) });

const storedOf = (bytes: Uint8Array, file: string): Stored => {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return broken('it is not UTF-8');
  }
  const read = parseJson(text, StoredBuildSchema, 'stored build');
  if (!read.ok) {
    return broken('it holds no stored build');
  }
  return fileOf(read.value.id) === file
    ? { kind: 'build', build: read.value }
    : broken('it holds the build of another file name');
};

class FolderBuildStore implements BuildStore {
  readonly #deps: BuildStoreDeps;
  /** By id, the longest unused first: a use moves a build to the end. After a start the order is that of the loads. */
  readonly #held = new Map<string, HeldBuild>();
  readonly #broken = new Map<string, string>();
  #opened = false;
  #last: Promise<unknown> = Promise.resolve();

  constructor(deps: BuildStoreDeps) {
    this.#deps = deps;
  }

  readonly put: BuildStore['put'] = async (input) =>
    this.#inTurn(async () => {
      const build = await this.#put(input, this.#deps.clock.nowMs());
      await this.#dropUnused();
      return build;
    });

  readonly putAuto: BuildStore['putAuto'] = async (made) =>
    this.#inTurn(async () => {
      const nowMs = this.#deps.clock.nowMs();
      for (const [at, build] of [...made.entries()].toReversed()) {
        await this.#put({ ...build, auto: true }, nowMs + at);
      }
      await this.#dropUnused();
    });

  readonly setMeasured: BuildStore['setMeasured'] = async (id, measured) =>
    this.#inTurn(async () => {
      const build = await this.#find(id);
      if (build === null) {
        return false;
      }
      const importedWith = build.importedWith ?? build.measured?.pin;
      const isMarked = build.source.kind === 'import' && importedWith !== undefined;
      await this.#write({ ...build, measured, ...(isMarked ? { importedWith } : {}) });
      return true;
    });

  readonly dropAuto: BuildStore['dropAuto'] = async (ids) =>
    this.#inTurn(async () => {
      await this.#drop(ids.filter((id) => this.#held.get(id)?.auto === true));
    });

  readonly get: BuildStore['get'] = async (id) => this.#inTurn(async () => this.#find(id));

  readonly list: BuildStore['list'] = async () =>
    this.#inTurn(() => [...this.#held.values()].toSorted((a, b) => oldestFirst(b, a)));

  readonly broken: BuildStore['broken'] = async () =>
    this.#inTurn(() => [...this.#broken].map(([file, reason]) => ({ file, reason })));

  async #put(input: NewBuild, loadedAtMs: number): Promise<PobBuild> {
    const { id } = input;
    const before = this.#held.get(id);
    const stored = before === undefined ? null : await this.#read(fileOf(id));
    const isNewer = input.source.kind === 'file' || isProvenOwn(input.source, before);
    const { source, fileStamp } = isNewer ? input : (before ?? input);
    const lost = input.lost ?? (stored?.kind === 'build' ? stored.build.lost : undefined);
    const pointsAtLeast =
      input.pointsAtLeast ?? (stored?.kind === 'build' ? stored.build.pointsAtLeast : undefined);
    const importedWith =
      input.importedWith ?? (stored?.kind === 'build' ? stored.build.importedWith : undefined);
    const isAuto = input.auto === true && (before === undefined || before.auto === true);
    const build: PobBuild = {
      id,
      game: input.game,
      label: input.label,
      source,
      xml: stored?.kind === 'build' ? stored.build.xml : input.xml,
      loadedAtMs,
      fileStamp,
      measured: stored?.kind === 'build' ? stored.build.measured : null,
      ...(lost === undefined ? {} : { lost }),
      ...(importedWith === undefined ? {} : { importedWith }),
      ...(pointsAtLeast === undefined ? {} : { pointsAtLeast }),
      ...(isAuto ? { auto: true } : {}),
    };
    await this.#write(build);
    this.#use(build);
    if (!isAuto && source.kind === 'change') {
      await this.#makeHis(source.parent);
    }
    return build;
  }

  async #inTurn<T>(work: () => T | Promise<T>): Promise<T> {
    const run = this.#last.then(async () => {
      await this.#open();
      return work();
    });
    this.#last = run.catch(() => undefined);
    return run;
  }

  // The folder is read once, at the first call. A folder that cannot be read fails that call by name, the next call tries again.
  async #open(): Promise<void> {
    if (this.#opened) {
      return;
    }
    const names = await this.#names();
    for (const temp of names.filter((name) => name.endsWith(TEMP_END))) {
      await this.#remove(temp);
    }
    const builds: HeldBuild[] = [];
    for (const file of names.filter((name) => name.endsWith(JSON_END))) {
      const stored = await this.#read(file);
      if (stored.kind === 'build') {
        builds.push(heldOf(stored.build));
      } else {
        this.#broken.set(file, stored.reason);
      }
    }
    for (const build of builds.toSorted(oldestFirst)) {
      this.#held.set(build.id, build);
    }
    this.#opened = true;
  }

  async #find(id: string): Promise<PobBuild | null> {
    if (!this.#held.has(id)) {
      return null;
    }
    const stored = await this.#read(fileOf(id));
    if (stored.kind === 'unreadable') {
      throw new Error(`the stored build ${id} cannot be read: ${stored.reason}`);
    }
    if (stored.kind === 'broken') {
      this.#held.delete(id);
      this.#broken.set(fileOf(id), stored.reason);
      return null;
    }
    this.#use(stored.build);
    return stored.build;
  }

  async #names(): Promise<readonly string[]> {
    const { files, dir } = this.#deps;
    try {
      await files.makeDir(dir);
      return await files.listNames(dir);
    } catch (error) {
      throw new Error(`the builds folder cannot be read: ${reasonOf(error)}`, { cause: error });
    }
  }

  async #read(file: string): Promise<Stored> {
    const { files, dir } = this.#deps;
    try {
      return storedOf(await files.readBytes(join(dir, file)), file);
    } catch (error) {
      return unreadable(error);
    }
  }

  // Checked before the write: JSON has no Infinity, and what cannot be read back is never written.
  async #write(build: PobBuild): Promise<void> {
    const { files, dir } = this.#deps;
    const { measured } = build;
    const form = { ...build, measured: measured === null ? null : storedMeasured(measured) };
    const checked = StoredBuildSchema.safeParse(form);
    if (!checked.success) {
      throw new Error(`the build ${build.id} cannot be stored`, { cause: checked.error });
    }
    const file = fileOf(build.id);
    const temp = join(dir, `${build.id}${TEMP_END}`);
    await files.writeBytes(temp, new TextEncoder().encode(JSON.stringify(form)));
    await files.replaceFile(temp, join(dir, file));
    this.#broken.delete(file);
  }

  #use(build: PobBuild): void {
    this.#held.delete(build.id);
    this.#held.set(build.id, heldOf(build));
  }

  // What he changed stands on its parents: the next import must not take them away.
  async #makeHis(parent: string): Promise<void> {
    let id: string | null = parent;
    while (id !== null) {
      const stored: Stored | null =
        this.#held.get(id)?.auto === true ? await this.#read(fileOf(id)) : null;
      if (stored?.kind !== 'build') {
        return;
      }
      const { auto, ...build }: PobBuild = stored.build;
      if (auto === true) {
        await this.#write(build);
        this.#held.set(id, heldOf(build));
      }
      id = build.source.kind === 'change' ? build.source.parent : null;
    }
  }

  async #dropUnused(): Promise<void> {
    const all = [...this.#held.values()];
    const over = (group: readonly HeldBuild[], most: number): readonly string[] =>
      group.slice(0, Math.max(0, group.length - most)).map(({ id }) => id);
    await this.#drop([
      ...over(
        all.filter(({ auto }) => auto !== true),
        MAX_BUILDS,
      ),
      ...over(
        all.filter(({ auto }) => auto === true),
        MAX_AUTO,
      ),
    ]);
  }

  async #drop(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      if (await this.#remove(fileOf(id))) {
        this.#held.delete(id);
      }
    }
  }

  // A file that does not go fails no load: it is named, and the next load tries again.
  async #remove(file: string): Promise<boolean> {
    let stays: string | null = null;
    try {
      await this.#deps.files.removeFile(join(this.#deps.dir, file));
    } catch (error) {
      stays = `it cannot be removed: ${reasonOf(error)}`;
    }
    if (stays === null) {
      this.#broken.delete(file);
    } else {
      this.#broken.set(file, stays);
    }
    return stays === null;
  }
}

export const createBuildStore = (deps: BuildStoreDeps): BuildStore => new FolderBuildStore(deps);
