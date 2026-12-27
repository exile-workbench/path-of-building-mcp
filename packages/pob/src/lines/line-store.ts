// The lines of builds on disk (Repository): one JSON file per line with the builds that joined it and the texts of its earlier state and its guide, written by a temp file and a rename, at most 200 kept.
import { win32 } from 'node:path';
import { GameSchema, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobBuild } from '../builds/build.ts';
import type { BuildFiles } from '../builds/build-store.ts';
import type { Chains } from '../files/chains.ts';
import { readJsonFile, reasonOf, removeIfPossible, type JsonFile } from '../files/json-file.ts';
import { earlierOf, isBare, JOINED_BY, type Joined, type JoinedBy } from './earlier.ts';
import { lineIdOf } from './line-id.ts';

/** How many line files are kept. */
export const MAX_LINES = 200;
/** How many joinings a line remembers: as many as builds are held. */
const MAX_JOINED = 200;

export type LineBuild = Pick<PobBuild, 'id' | 'game' | 'label' | 'xml'> & {
  /** The real path of the file it was loaded from, null for every other build. */
  readonly file: string | null;
};

/** A build a line holds itself, so it outlives the held one. */
export type KeptBuild = {
  readonly id: string;
  readonly label: string;
  readonly atMs: number;
  readonly xml: string;
};
type EarlierState = KeptBuild & { readonly how: JoinedBy };
type LineGuide = KeptBuild & { readonly stage: string | null };

/** `what-if` = a change that chose nothing of the state: it counts as the build it was made of. */
type JoinWay = JoinedBy | 'what-if';

type BadFile = { readonly file: string; readonly reason: string };
/** What a line has of one kind. A file that cannot be read is never "none". */
export type OfLine<T> =
  | { readonly kind: 'held'; readonly value: T }
  | { readonly kind: 'none' }
  | ({ readonly kind: 'broken' | 'unreadable' } & BadFile);

export type TooManyLines = { readonly code: 'too-many'; readonly message: string };

export type LineStore = {
  /** A build joins the line of `from`, the build it was asked for, or the line its own text and file say. Answers the line's id. */
  readonly join: (
    build: LineBuild,
    how: JoinWay,
    from?: string,
  ) => Promise<Result<string, TooManyLines>>;
  /** A command named this build: it counts as used, and a proposal as taken. Answers the line it joined last, null when it is in none: then it has to join. */
  readonly named: (build: LineBuild) => Promise<string | null>;
  /** The line this build joined last. Nothing counts as used. */
  readonly lineOf: (buildId: string) => Promise<string | null>;
  readonly earlier: (line: string) => Promise<OfLine<EarlierState>>;
  readonly guide: (line: string) => Promise<OfLine<LineGuide>>;
  /** Also writes a new file over a broken one. */
  readonly setGuide: (
    line: string,
    guide: Omit<LineGuide, 'atMs'>,
  ) => Promise<Result<true, TooManyLines>>;
  readonly clearGuide: (line: string) => Promise<void>;
  readonly counts: () => Promise<{ readonly files: number; readonly bytes: number }>;
  readonly broken: () => Promise<readonly BadFile[]>;
};

export type LineStoreDeps = {
  readonly files: BuildFiles;
  readonly dir: string;
  readonly clock: { readonly nowMs: () => number };
  readonly inTurn: Chains['inTurn'];
};

type Line = {
  readonly id: string;
  readonly game: PobBuild['game'];
  /** Of the last use, in the count of `Joined.order`. */
  readonly used: number;
  readonly builds: readonly Joined[];
  readonly earlier: EarlierState | null;
  readonly guide: LineGuide | null;
};

/** A line without its texts: what is kept in memory. */
type Known = Pick<Line, 'id' | 'game' | 'used' | 'builds'> & {
  readonly guideLabel: string | null;
  /** Null when the line has no file: a code, a link or a ladder build nothing was done with yet. */
  readonly bytes: number | null;
};

const how = z.enum(JOINED_BY);
const kept = { id: z.string(), label: z.string(), atMs: z.number(), xml: z.string() } as const;
const LineSchema: z.ZodType<Line> = z.strictObject({
  id: z.string().regex(/^l[0-9a-f]{12}$/u),
  game: GameSchema,
  used: z.number(),
  builds: z.array(
    z.strictObject({
      id: z.string(),
      label: z.string(),
      how,
      atMs: z.number(),
      order: z.number(),
      isNamed: z.boolean(),
    }),
  ),
  earlier: z.strictObject({ ...kept, how }).nullable(),
  guide: z.strictObject({ ...kept, stage: z.string().nullable() }).nullable(),
});

const JSON_END = '.json';
const TEMP_END = '.json.tmp';
const fileOf = (line: string): string => `${line}${JSON_END}`;
/** These get a file only with a guide or a second build. */
const LOOSE: readonly JoinedBy[] = ['code', 'link', 'ladder'] as const;

const isLoose = ({ builds, guide }: Line): boolean =>
  guide === null &&
  builds.every((one) => LOOSE.includes(one.how)) &&
  new Set(builds.map(({ id }) => id)).size < 2;

const withJoined = (line: Line, joined: Joined, xml: string): Line => {
  const { id, label, atMs } = joined;
  const isSame = (one: Joined): boolean => one.id === id && one.how === joined.how;
  const isNamed = line.builds.some((one) => isSame(one) && one.isNamed);
  const others = line.builds.filter((one) => !isSame(one));
  const builds = [...others, { ...joined, isNamed }].slice(-MAX_JOINED);
  return {
    ...line,
    used: joined.order,
    builds,
    earlier:
      earlierOf(builds)?.order === joined.order
        ? { id, label, atMs, how: joined.how, xml }
        : line.earlier,
  };
};

// A proposal that a command named is the earlier state from now on, unless a chosen build joined after it.
const withNamed = (line: Line, { id, xml }: LineBuild, used: number): Line => {
  const builds = line.builds.map((one) =>
    one.id === id && one.how === 'proposal' ? { ...one, isNamed: true } : one,
  );
  const now = earlierOf(builds);
  const isTaken = now !== null && earlierOf(line.builds)?.order !== now.order;
  const taken = isTaken ? { id, label: now.label, atMs: now.atMs, how: now.how, xml } : null;
  return { ...line, used, builds, earlier: taken ?? line.earlier };
};

const oldestFirst = (a: Known, b: Known): number => a.used - b.used;

class FolderLineStore implements LineStore {
  readonly #deps: LineStoreDeps;
  readonly #known = new Map<string, Known>();
  readonly #broken = new Map<string, string>();
  /** The last number given out. A use that wrote nothing is forgotten at a restart, as in the builds folder. */
  #order = 0;
  #isOpen = false;

  constructor(deps: LineStoreDeps) {
    this.#deps = deps;
  }

  readonly join: LineStore['join'] = async (build, way, from) =>
    this.#inTurn(async () => {
      const id = this.#lineFor(build, from);
      const atMs = this.#deps.clock.nowMs();
      const { id: buildId, label, game, xml } = build;
      const line = await this.#lineOrNew(id, game);
      const tried = isBare(line.builds, from ?? buildId) ? 'import' : 'change';
      const how = way === 'what-if' ? tried : way;
      const joined = { id: buildId, label, how, atMs, order: this.#next(), isNamed: false };
      const end = await this.#put(withJoined(line, joined, xml));
      return end.ok ? { ok: true, value: id } : end;
    });

  readonly named: LineStore['named'] = async (build) =>
    this.#inTurn(async () => {
      const id = this.#lastLineOf(build.id);
      const known = id === null ? undefined : this.#known.get(id);
      if (known === undefined) {
        return null;
      }
      const used = this.#next();
      const isNews = known.builds.some(
        (one) => one.id === build.id && one.how === 'proposal' && !one.isNamed,
      );
      if (isNews) {
        await this.#put(withNamed(await this.#lineOrNew(known.id, known.game), build, used));
      } else {
        this.#known.set(known.id, { ...known, used });
      }
      return known.id;
    });

  readonly lineOf: LineStore['lineOf'] = async (buildId) =>
    this.#inTurn(async () => Promise.resolve(this.#lastLineOf(buildId)));

  readonly earlier: LineStore['earlier'] = async (line) =>
    this.#inTurn(async () => this.#partOf(line, ({ earlier }) => earlier));

  readonly guide: LineStore['guide'] = async (line) =>
    this.#inTurn(async () => this.#partOf(line, ({ guide }) => guide));

  readonly setGuide: LineStore['setGuide'] = async (line, guide) =>
    this.#inTurn(async () => {
      const known = this.#known.get(line);
      if (known === undefined) {
        throw new Error(`there is no line ${line}`);
      }
      const { id, label, stage, xml } = guide;
      const atMs = this.#deps.clock.nowMs();
      const now = await this.#lineOrNew(line, known.game);
      const isBroken = this.#broken.delete(fileOf(line));
      try {
        return await this.#put({
          ...now,
          used: this.#next(),
          guide: { id, label, stage, xml, atMs },
        });
      } finally {
        if (isBroken) {
          await this.#read(line);
        }
      }
    });

  readonly clearGuide: LineStore['clearGuide'] = async (line) =>
    this.#inTurn(async () => {
      const read = await this.#read(line);
      if (read.kind === 'value' && read.value.guide !== null) {
        await this.#write({ ...read.value, guide: null });
      }
    });

  readonly counts: LineStore['counts'] = async () =>
    this.#inTurn(async () => {
      const sizes = [...this.#known.values()].flatMap(({ bytes }) =>
        bytes === null ? [] : [bytes],
      );
      return Promise.resolve({ files: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0) });
    });

  readonly broken: LineStore['broken'] = async () =>
    this.#inTurn(async () =>
      Promise.resolve([...this.#broken].map(([file, reason]) => ({ file, reason }))),
    );

  // One chain for all lines: the limit of 200 and "the line it joined last" are facts of the whole folder.
  async #inTurn<T>(work: () => Promise<T>): Promise<T> {
    return this.#deps.inTurn(this.#deps.dir, async () => {
      await this.#open();
      return work();
    });
  }

  // Behind every number given out before, whatever the clock says now.
  #next(): number {
    this.#order = Math.max(this.#order + 1, this.#deps.clock.nowMs());
    return this.#order;
  }

  #lineFor(build: LineBuild, from: string | undefined): string {
    const asked = from === undefined ? null : this.#lastLineOf(from);
    return asked ?? lineIdOf({ ...build, buildId: from ?? build.id });
  }

  #lastLineOf(buildId: string): string | null {
    const joinings = [...this.#known.values()].flatMap(({ id, builds }) =>
      builds.filter((one) => one.id === buildId).map(({ order }) => ({ id, order })),
    );
    return joinings.toSorted((a, b) => b.order - a.order).at(0)?.id ?? null;
  }

  async #open(): Promise<void> {
    if (this.#isOpen) {
      return;
    }
    const { files, dir } = this.#deps;
    let names: readonly string[];
    try {
      await files.makeDir(dir);
      names = await files.listNames(dir);
    } catch (error) {
      throw new Error(`the lines folder cannot be read: ${reasonOf(error)}`, { cause: error });
    }
    for (const temp of names.filter((name) => name.endsWith(TEMP_END))) {
      await this.#remove(temp);
    }
    for (const file of names.filter((name) => name.endsWith(JSON_END))) {
      await this.#read(file.slice(0, -JSON_END.length));
    }
    this.#isOpen = true;
  }

  // Every read keeps what is known of the line in step with its file.
  async #read(line: string): Promise<JsonFile<Line>> {
    const { files, dir } = this.#deps;
    const file = fileOf(line);
    let bytes = 0;
    const measured = {
      readBytes: async (path: string): Promise<Uint8Array> => {
        const all = await files.readBytes(path);
        bytes = all.length;
        return all;
      },
    };
    const asked = { path: win32.join(dir, file), schema: LineSchema, what: 'line' } as const;
    const found = await readJsonFile(measured, asked);
    const read: JsonFile<Line> =
      found.kind === 'value' && found.value.id !== line
        ? { kind: 'broken', reason: 'it holds the line of another file name' }
        : found;
    if (read.kind === 'value') {
      this.#broken.delete(file);
      this.#keep(read.value, bytes);
    } else if (read.kind !== 'absent') {
      this.#broken.set(file, read.reason);
    }
    return read;
  }

  #keep({ id, game, used, builds, guide }: Line, bytes: number | null): void {
    const last = this.#known.get(id)?.used ?? 0;
    this.#order = Math.max(this.#order, used, ...builds.map(({ order }) => order));
    this.#known.set(id, {
      ...{ id, game, builds, bytes, used: Math.max(used, last) },
      guideLabel: guide?.label ?? null,
    });
  }

  // The line as its file has it, else as far as it is known: a broken file gives nothing of its own. One that cannot be
  // read now may be whole, so nothing is built in its place.
  async #lineOrNew(id: string, game: Line['game']): Promise<Line> {
    const read = await this.#read(id);
    if (read.kind === 'value') {
      return read.value;
    }
    if (read.kind === 'unreadable') {
      throw new Error(`the file of the line ${id} cannot be read: ${read.reason}`);
    }
    const { builds, used } = this.#known.get(id) ?? { builds: [], used: 0 };
    return { id, game, used, builds, earlier: null, guide: null };
  }

  async #partOf<T>(line: string, part: (line: Line) => T | null): Promise<OfLine<T>> {
    const read = await this.#read(line);
    if (read.kind === 'absent') {
      return { kind: 'none' };
    }
    if (read.kind !== 'value') {
      return { ...read, file: fileOf(line) };
    }
    const value = part(read.value);
    return value === null ? { kind: 'none' } : { kind: 'held', value };
  }

  // A broken file keeps its bytes: the line goes on in memory.
  async #put(line: Line): Promise<Result<true, TooManyLines>> {
    if (isLoose(line) || this.#broken.has(fileOf(line.id))) {
      this.#keep(line, null);
      this.#dropLoose();
      return { ok: true, value: true };
    }
    const stored = [...this.#known.values()].filter(({ bytes }) => bytes !== null);
    const over = stored.some(({ id }) => id === line.id) ? [] : stored.toSorted(oldestFirst);
    const unused = over.filter(({ guideLabel }) => guideLabel === null);
    const [oldest] = over;
    if (oldest !== undefined && over.length >= MAX_LINES && unused.length === 0) {
      return { ok: false, error: tooMany(oldest) };
    }
    await this.#write(line);
    for (const { id } of unused.slice(0, Math.max(0, over.length + 1 - MAX_LINES))) {
      if (await this.#remove(fileOf(id))) {
        this.#known.delete(id);
      }
    }
    return { ok: true, value: true };
  }

  async #write(line: Line): Promise<void> {
    const { files, dir } = this.#deps;
    const bytes = new TextEncoder().encode(JSON.stringify(line));
    const temp = win32.join(dir, `${line.id}${TEMP_END}`);
    await files.writeBytes(temp, bytes);
    await files.replaceFile(temp, win32.join(dir, fileOf(line.id)));
    this.#keep(line, bytes.length);
  }

  #dropLoose(): void {
    const loose = [...this.#known.values()].filter(({ bytes }) => bytes === null);
    for (const { id } of loose.toSorted(oldestFirst).slice(0, -MAX_LINES)) {
      this.#known.delete(id);
    }
  }

  // A file that does not go fails nothing: it is named, and the next write tries again.
  async #remove(file: string): Promise<boolean> {
    const stays = await removeIfPossible(this.#deps.files, win32.join(this.#deps.dir, file));
    if (stays === null) {
      this.#broken.delete(file);
    } else {
      this.#broken.set(file, `it cannot be removed: ${stays}`);
    }
    return stays === null;
  }
}

const tooMany = ({ id, guideLabel, builds }: Known): TooManyLines => ({
  code: 'too-many',
  message: `There are ${String(MAX_LINES)} lines of builds and each has a guide. The longest unused is ${id} (${builds.at(-1)?.label ?? 'no build'}) with the guide "${guideLabel ?? ''}": clear a guide first.`,
});

export const createLineStore = (deps: LineStoreDeps): LineStore => new FolderLineStore(deps);
