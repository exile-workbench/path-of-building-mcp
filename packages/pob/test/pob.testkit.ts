// Test kit of the command e2e tests: a Pob over the real engines and the real store on a folder of its own, and the corpus's numbers against what a caller reads.
// Test code only: nothing in the package imports it.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock, spawnTracked } from '@exile-workbench/config/testing';
import { parseJson, type Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { AnswerValue } from '../src/answers/value.ts';
import type { PobVersions } from '../src/builds/build.ts';
import { fakeDoors } from '../src/doors/doors.testkit.ts';
import { marketBench, type MarketBench } from '../src/commands/market.testkit.ts';
import type { DoorsPort } from '../src/doors/port.ts';
import type { ForkFn } from '../src/engine/node-process.ts';
import type { StartEngine } from '../src/engine/place.ts';
import type { Pool } from '../src/engine/pool.ts';
import type { Outputs, PobValue } from '../src/engine/protocol.ts';
import {
  createNodeStart,
  createPob,
  createPool,
  createStores,
  readPobVersions,
  readReferences,
  type CommandAnswer,
} from '../src/index.ts';
import { differentNames, expectedOutputs, outputDifferences } from './corpus.testkit.ts';
import { realDisk } from './real-disk.testkit.ts';
import { recordedStart } from './recorded.testkit.ts';
import { watched, type Cut, type Watched } from './watched.testkit.ts';

const inRepo = (path: string): string => join(import.meta.dirname, '../../..', path);
const VENDOR = { poe1: 'pob1', poe2: 'pob2' } as const satisfies Readonly<Record<Game, string>>;
export const pobDir = (game: Game): string => inRepo(join('vendor', VENDOR[game]));

export const versionsOf = (game: Game): PobVersions => {
  const text = (path: string): string => readFileSync(join(pobDir(game), path), 'utf8');
  const read = readPobVersions({
    ...{ game, commit: '0'.repeat(40) },
    gameVersions: text('src/GameVersions.lua'),
    manifest: text('manifest.xml'),
  });
  if (!read.ok) {
    throw new Error(read.error);
  }
  return read.value;
};

/** A value in the data of an answer. */
export const ValueSchema: z.ZodType<AnswerValue> = z.union([
  z.object({
    kind: z.literal('computed'),
    value: z.union([z.number(), z.string(), z.boolean()]),
  }),
  z.object({ kind: z.literal(['infinite', 'minus infinite', 'not computed here']) }),
  z.object({ kind: z.literal('not measured'), reason: z.string() }),
]);

/** PoB's value behind the words of an answer. A figure held back reads as its words, with the reason. */
export const rawOf = (
  name: string,
  value: AnswerValue,
): readonly (readonly [string, PobValue])[] => {
  switch (value.kind) {
    case 'computed':
      return [[name, value.value]];
    case 'infinite':
      return [[name, Infinity]];
    case 'minus infinite':
      return [[name, -Infinity]];
    case 'not computed here':
      return [];
    case 'not measured':
      return [[name, `${value.kind}: ${value.reason}`]];
  }
};

export type Answered = Extract<CommandAnswer, { readonly ok: true }>;
export type Opened = {
  readonly run: (command: string, args: unknown) => Promise<CommandAnswer>;
  /** The answer, or an error with the refusal. */
  readonly answered: (command: string, args: unknown) => Promise<Answered>;
  /** The id of a new build. */
  readonly made: (command: string, args: unknown) => Promise<string>;
  /** The outputs of `names` as `stats` answers them. A not-a-number is absent, as the answer says it is not computed. */
  readonly outputs: (id: string, names: readonly string[]) => Promise<Outputs>;
  readonly state: () => ReturnType<Pool['state']>;
  /** The most writes of PoB an engine refused. */
  readonly writesRefused: () => number;
  /** The fake market behind them: what it answers and what it was asked. */
  readonly market: MarketBench;
  /** Each row whose engine read another base and was thrown away, with the row before it. The pool measures it again and says nothing. */
  readonly enginesRefused: () => readonly string[];
  /** Called once `use` of the commands is over. */
  readonly stop: () => Promise<void>;
};

const NAMES_IN_ONE_CALL = 200;
const StatsSchema = z.object({
  asked: z.array(z.object({ name: z.string(), row: z.object({ value: ValueSchema }).optional() })),
});

type Life = 'test' | 'file';

/** What a test wants otherwise of its engines. */
type Setup = {
  /** Over both games. Absent = one. */
  readonly maxEngines?: number;
  /** Starts an engine's process in place of the kit: a real one each time, no kept answer is read. */
  readonly fork?: ForkFn;
  /** Lua files each engine loads after its own. */
  readonly added?: readonly string[];
};

const startEngines = (life: Life, { maxEngines = 1, fork, added = [] }: Setup = {}): Pool => {
  const { clock } = fakeClock();
  const child = inRepo('packages/pob/src/engine/child.ts');
  const startWith = (files: readonly string[]): StartEngine =>
    createNodeStart(child, (file, args, options) =>
      spawnTracked(process.execPath, [file, ...args, ...files], { ...options, life }),
    );
  return createPool({
    start: fork === undefined ? recordedStart(startWith, added) : createNodeStart(child, fork),
    clock: { monoMs: clock.now, setTimer: clock.setTimer },
    log: { warn: () => undefined },
    dirs: { poe1: pobDir('poe1'), poe2: pobDir('poe2') },
    // One engine a game, as the PC is shared with other runs.
    machine: {
      logicalProcessors: 8,
      freeBytes: () => 64 * 1024 ** 3,
      gameRunning: () => false,
      onGameChange: () => () => undefined,
      maxEngines: () => maxEngines,
    },
    references: readReferences((file) =>
      readFileSync(inRepo(join('packages/pob/src/engine/lua/reference', file)), 'utf8'),
    ),
  });
};

type Commands = Pick<
  Opened,
  'run' | 'state' | 'writesRefused' | 'enginesRefused' | 'market' | 'stop'
> &
  Pick<Watched, 'inOneRead'>;

/** What a daemon is set to. Absent = no folder of builds is set, and the doors and the market give their recorded answers. */
type Settings = Cut & {
  readonly buildsFolders?: Readonly<Record<Game, string | null>>;
  readonly doors?: DoorsPort;
  readonly market?: MarketBench;
};

const pobOver = (dir: string, started: Pool, settings: Settings): Commands => {
  const { buildsFolders = { poe1: null, poe2: null } } = settings;
  const { doors = fakeDoors().port, market = marketBench() } = settings;
  const folders = Object.values(buildsFolders).filter((folder) => folder !== null);
  const disk = realDisk([dir, ...folders]);
  const time = fakeClock();
  const { now: nowMs, setTimer } = time.clock;
  const clock = { nowMs, monoMs: nowMs, setTimer };
  const log = { info: () => undefined };
  const { engines, ...seen } = watched(started, settings);
  let runs = 0;
  const pob = createPob({
    engines,
    ...createStores({
      ...{ files: disk.files, dataDir: dir, clock, log },
      wait: async () => Promise.resolve(),
      buildsFolders,
    }),
    doors,
    characterLoading: () => () => undefined,
    versions: { poe1: versionsOf('poe1'), poe2: versionsOf('poe2') },
    clock,
    log,
    market: market.deps,
    newRunId: () => {
      runs += 1;
      return `r${String(runs)}`;
    },
  });
  return {
    run: async (command, args) => await pob.run(command, args, new AbortController().signal),
    state: engines.state,
    ...seen,
    market,
    stop: async () => {
      await pob.stop();
      if (disk.refused.length > 0) {
        throw new Error(`a test wrote outside its folders: ${disk.refused.join(', ')}`);
      }
    },
  };
};

const openPob = (dir: string, engines: Pool, settings: Settings = {}): Opened => {
  const { inOneRead, ...opened } = pobOver(dir, engines, settings);
  const { run } = opened;
  const answered: Opened['answered'] = async (command, args) => {
    const answer = await run(command, args);
    if (!answer.ok) {
      throw new Error(`${answer.code}: ${answer.message} ${answer.hint ?? ''}`);
    }
    return answer;
  };
  return {
    ...opened,
    answered,
    made: async (command, args) =>
      z.object({ build_id: z.string() }).parse((await answered(command, args)).data).build_id,
    outputs: async (id, names) =>
      await inOneRead(async () => {
        const read = new Map<string, PobValue>();
        for (let at = 0; at < names.length; at += NAMES_IN_ONE_CALL) {
          const part = names.slice(at, at + NAMES_IN_ONE_CALL);
          const { data } = await answered('stats', { build_id: id, names: part });
          for (const { name, row } of StatsSchema.parse(data).asked) {
            for (const [key, value] of row === undefined ? [] : rawOf(name, row.value)) {
              read.set(key, value);
            }
          }
        }
        return read;
      }),
  };
};

const usePob = async <T>(pob: Opened, use: (pob: Opened) => Promise<T>): Promise<T> => {
  try {
    return await use(pob);
  } finally {
    await pob.stop();
  }
};

type Use<T> = (pob: Opened) => Promise<T>;
type Pobs = {
  /** Opens the commands over `dir`, as a daemon does at its start. */
  readonly withPobIn: <T>(dir: string, use: Use<T>, settings?: Settings) => Promise<T>;
  /** The same over a folder of its own, gone after `use`. */
  readonly withPob: <T>(use: Use<T>, settings?: Settings) => Promise<T>;
};

/**
 * Commands on engines the tests of one file share, one a game, called once at the top of the file. The child guard ends
 * them after the last test, so a Pob that stops leaves them.
 */
export const sharedPobs = (): Pobs => {
  let engines: Pool | null = null;
  const withPobIn: Pobs['withPobIn'] = async (dir, use, settings) => {
    // Two over both games, so a file that switches game keeps one of each: with one, each switch ended it and booted another (some 3 s each).
    engines ??= startEngines('file', { maxEngines: 2 });
    const lent = { ...engines, stop: async () => Promise.resolve() };
    return await usePob(openPob(dir, lent, settings), use);
  };
  return {
    withPobIn,
    withPob: async (use, settings) =>
      await withFolder(async (dir) => await withPobIn(dir, use, settings)),
  };
};

/** Opens the commands over `dir` on engines of their own, which have seen no other build and end after `use`. */
export const withPobIn = async <T>(
  dir: string,
  use: Use<T>,
  setup?: Setup & Settings,
): Promise<T> => await usePob(openPob(dir, startEngines('test', setup), setup), use);

/** What `schema` takes of the stored build `id` in the data folder `dir`. */
export const storedIn = <T>(dir: string, id: string, schema: z.ZodType<T>): T => {
  const text = readFileSync(join(dir, 'pob', 'builds', `${id}.json`), 'utf8');
  const read = parseJson(text, schema, 'stored build');
  if (!read.ok) {
    throw new Error(`the stored build ${id} has another shape`);
  }
  return read.value;
};

/** A folder of its own, gone after `use`. */
export const withFolder = async <T>(use: (dir: string) => Promise<T>): Promise<T> => {
  const dir = mkdtempSync(join(tmpdir(), 'ew pob '));
  try {
    return await use(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
};

/**
 * The same over a folder of its own, gone after `use`. Tests that share their engines take `sharedPobs`.
 * @public The tests of the commands start engines of their own.
 */
export const withPob = async <T>(use: Use<T>, setup?: Setup & Settings): Promise<T> =>
  await withFolder(async (dir) => await withPobIn(dir, use, setup));

/** The outputs of a corpus build, or of its case, as an answer tells them: a not-a-number is not computed, and a figure of nothing is held back with the reason. */
export const toldOutputs = (corpus: string, after?: string): Outputs => {
  const computed = [...expectedOutputs(corpus, after)].filter(([, value]) => !Number.isNaN(value));
  const told = new Map(computed);
  // PoB sums to 0 when no skill is marked for it.
  if ((told.get('FullDPS') ?? 0) === 0) {
    told.set('FullDPS', 'not measured: no skill of this build is marked for it');
  }
  // This guide names no main skill: PoB measures a bare attack of its own.
  if (corpus === 'p1-rf-stages') {
    told.set('CombinedDPS', 'not measured: no main skill is set in this build');
  }
  return told;
};

/** The figures an answer tells against the outputs they should be, one line per difference. */
export const wrongAmong = (want: Outputs, told: Outputs): readonly string[] =>
  outputDifferences(new Map([...want].filter(([name]) => told.has(name))), told);

/** Every output of `want` against what `stats` answers for the build, one line per difference. */
export const wrongOutputs = async (
  pob: Opened,
  id: string,
  want: Outputs,
): Promise<readonly string[]> => outputDifferences(want, await pob.outputs(id, [...want.keys()]));

const EndSchema = z.object({ value: ValueSchema });
const ChangedSchema = z.object({
  build_id: z.string(),
  moved: z.array(z.object({ name: z.string(), before: EndSchema, after: EndSchema })),
  other_outputs_moved: z.array(z.string()),
});

type CorpusCase = {
  readonly corpus: string;
  /** The id of the case. Absent = the numbers of the build as it is. */
  readonly after?: string;
  readonly changes: readonly unknown[];
};

/**
 * Makes `changes` on the held build `id` and holds the answer against the corpus case: both ends of every main number
 * that moved, the names of all others that did, and their new values.
 */
export const changeAgainstCorpus = async (
  pob: Opened,
  id: string,
  { corpus, after, changes }: CorpusCase,
): Promise<{ readonly id: string; readonly wrong: readonly string[] }> => {
  const { data } = await pob.answered('change', { build_id: id, changes });
  const { build_id: made, moved, other_outputs_moved: others } = ChangedSchema.parse(data);
  const ends = (end: 'before' | 'after'): Outputs =>
    new Map(moved.flatMap((each) => rawOf(each.name, each[end].value)));
  const [from, to] = [toldOutputs(corpus), toldOutputs(corpus, after)];
  const shown = moved.map(({ name }) => name);
  const only = (outputs: Outputs, names: readonly string[]): Outputs =>
    new Map([...outputs].filter(([name]) => names.includes(name)));
  const want = differentNames(from, to);
  const got = new Set([...differentNames(ends('before'), ends('after')), ...others]);
  return {
    id: made,
    wrong: [
      ...want.filter((name) => !got.has(name)).map((name) => `${name} moved and is not told`),
      ...[...got].filter((name) => !want.includes(name)).map((name) => `${name} did not move`),
      ...outputDifferences(only(from, shown), ends('before')).map((line) => `before, ${line}`),
      ...outputDifferences(only(to, shown), ends('after')).map((line) => `after, ${line}`),
      ...(await wrongOutputs(pob, made, only(to, want))),
    ],
  };
};

/** One assumption of `check-config`, with the main numbers at each value it was measured at. */
export type CheckedRow = {
  readonly name: string;
  readonly state: string;
  readonly trials: readonly {
    /** Null = turned off. */
    readonly at: PobValue | null;
    readonly kind: string;
    readonly numbers?: Readonly<Record<string, AnswerValue>> | undefined;
  }[];
};
const CheckedSchema: z.ZodType<{ readonly assumptions: readonly CheckedRow[] }> = z.object({
  assumptions: z.array(
    z.object({
      name: z.string(),
      state: z.string(),
      trials: z.array(
        z.object({
          at: z.union([z.string(), z.number(), z.boolean()]).nullable(),
          kind: z.string(),
          numbers: z.record(z.string(), ValueSchema).optional(),
        }),
      ),
    }),
  ),
});
/** The rows of `check-config` for these assumptions. */
export const checked = async (
  pob: Opened,
  id: string,
  only: readonly string[],
): Promise<readonly CheckedRow[]> =>
  CheckedSchema.parse((await pob.answered('check-config', { build_id: id, only })).data)
    .assumptions;

/** The main numbers with one assumption off against its corpus case. */
export const wrongTrial = (row: CheckedRow | undefined, want: Outputs): readonly string[] => {
  const off = row?.trials.find(({ at }) => at === null || at === false)?.numbers;
  if (off === undefined) {
    return [`${row?.name ?? 'the assumption'} was not measured off`];
  }
  const got = new Map(Object.entries(off).flatMap(([name, value]) => rawOf(name, value)));
  return [
    ...(got.size > 10 ? [] : [`only ${String(got.size)} main numbers are told`]),
    ...wrongAmong(want, got),
  ];
};

/** The same build as one PoB imported from a character of the game, made up here. */
export const ofCharacter = (xml: string): string =>
  xml.replace(
    /<Import\b(?:\s+lastCharacterHash="[^"]*")?/u,
    `<Import lastCharacterHash="${'0a'.repeat(20)}"`,
  );
