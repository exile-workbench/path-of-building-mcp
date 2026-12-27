// Builds that join lines, over the real stores on a disk in memory and an engine that answers the facts a test gave a text. Test code only.
import { expect } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { PobBuild } from '../builds/build.ts';
import { createBuildStore } from '../builds/build-store.ts';
import { readBuild } from '../builds/read-build.ts';
import { refuse } from '../commands/command.ts';
import type { Call } from '../commands/command.ts';
import { bench, xmlOf } from '../commands/commands.testkit.ts';
import { readNow, type Read } from '../commands/held-build.ts';
import { createHistory } from '../commands/history.ts';
import { inCommonOf } from '../commands/in-common.ts';
import { ofCharacter } from '../commands/importing.testkit.ts';
import { fakePool } from '../commands/pool.testkit.ts';
import type { BuildFacts, ConfigOption } from '../engine/protocol.ts';
import { createChains } from '../files/chains.ts';
import { MemoryDisk } from '../save/disk.testkit.ts';
import type { JoinedBy } from './earlier.ts';
import { createLineStore, type LineStore } from './line-store.ts';
import type { MakeChange } from './proposal.ts';
import { createStateStore, type StateStore } from './state-store.ts';

type Game = PobBuild['game'];
const STATES = { poe1: corpusState('p1-vortex'), poe2: corpusState('p2-flameblast') } as const;

type Told = { readonly game: Game; readonly facts: BuildFacts };

export type Lines = {
  readonly disk: MemoryDisk;
  readonly nowMs: () => number;
  readonly advance: (ms: number) => void;
  readonly lines: LineStore;
  readonly states: StateStore;
  readonly call: Call;
  /** The texts the engine measured, in order. */
  readonly measured: readonly string[];
  /** The lists `make` was asked for, by the kinds of their changes. */
  readonly tried: readonly (readonly string[])[];
  readonly make: MakeChange;
  /** Holds a build with these facts and lets it join its line. */
  readonly add: (tag: string, how: JoinedBy, more?: Added) => Promise<Read>;
};
type Added = {
  readonly facts?: Partial<BuildFacts>;
  readonly game?: Game;
  readonly source?: PobBuild['source'];
  /** The hash of the character's name PoB wrote into its text. Absent = the text names no character. */
  readonly character?: string;
  /** The build it was asked for. */
  readonly from?: string;
};

type Played = {
  readonly options?: readonly ConfigOption[];
  /** PoB refuses a list that holds a change of this kind. */
  readonly refuses?: string;
  readonly after?: Partial<BuildFacts>;
  /** What the engine tells of the changes it made. */
  readonly told?: readonly string[];
};

type Files = Parameters<typeof createBuildStore>[0];
type AnswerTo = Parameters<typeof fakePool>[0];

/** The call of a bench over other lines than its own. */
export const callWith = ({
  call,
  lines,
  states,
}: Pick<Lines, 'call' | 'lines' | 'states'>): Call => ({
  ...{ ...call, lines, states },
  history: createHistory({ files: { realPath: (path) => path }, lines, log: call.log }),
});

const callOver = (files: Omit<Files, 'dir'>, answerTo: AnswerTo): Call => {
  const { deps } = bench({ engines: fakePool(answerTo) });
  return {
    ...inCommonOf({
      ...{ ...deps, clock: { ...deps.clock, ...files.clock } },
      builds: createBuildStore({ ...files, dir: 'C:\\data\\pob\\builds' }),
      versions: { poe1: STATES.poe1.versions, poe2: STATES.poe2.versions },
    }),
    signal: new AbortController().signal,
  };
};

/** The engine: what it was told of a text, and the texts it measured. */
const engineOf = (
  texts: ReadonlyMap<string, Told>,
  options: readonly ConfigOption[],
): { readonly answerTo: AnswerTo; readonly measured: readonly string[] } => {
  const measured: string[] = [];
  const answerTo: AnswerTo = async (request) => {
    await Promise.resolve();
    if (request.op === 'options') {
      return { ok: true, value: options };
    }
    const told = request.op === 'measure' ? texts.get(request.xml) : undefined;
    if (request.op !== 'measure' || told === undefined) {
      throw new Error(`nothing was told of this ${request.op}`);
    }
    measured.push(request.xml);
    const { facts, game } = told;
    const { outputs } = STATES[game];
    return { ok: true, value: { xml: request.xml, outputs, facts, writesRefused: 0 } };
  };
  return { answerTo, measured };
};

const holdIn =
  (call: Call) =>
  async (xml: string, source: PobBuild['source'], label: string): Promise<Read> => {
    const read = readBuild({ kind: 'xml', text: xml }, call.versions);
    if (!read.ok) {
      throw new Error(read.error.message);
    }
    const build = await call.builds.put({ ...read.value, label, source, fileStamp: null });
    // By no id: a build a command names counts as chosen in its line.
    const held = await readNow(build, call);
    if (!held.ok) {
      throw new Error(held.error.message);
    }
    return held.value;
  };

type Maker = Omit<Played, 'options'> & {
  readonly texts: Map<string, Told>;
  readonly hold: ReturnType<typeof holdIn>;
  readonly tried: (readonly string[])[];
};

const makerOf =
  ({ refuses, after = {}, told = [], texts, hold, tried }: Maker): MakeChange =>
  async ({ build, measured: { facts: before } }, changes) => {
    await Promise.resolve();
    tried.push(changes.map(({ kind }) => kind));
    if (changes.some(({ kind }) => kind === refuses)) {
      return refuse('not-applied', `PoB did not keep the ${refuses ?? ''}.`);
    }
    const facts = { ...before, ...after };
    const xml = xmlOf(build.game, `${build.id} made ${String(tried.length)}`);
    texts.set(xml, { game: build.game, facts });
    const source = { kind: 'change', parent: build.id, changes: [] } as const;
    const held = async (): Promise<Read> => hold(xml, source, `${build.label}, carried`);
    return {
      ok: true,
      value: { facts, told, hold: async () => ({ ok: true, value: await held() }) },
    };
  };

export const playedLines = ({ options = [], ...played }: Played = {}): Lines => {
  const disk = new MemoryDisk();
  const clock = { ms: 1_765_692_000_000 };
  const nowMs = (): number => clock.ms;
  const deps = {
    files: { ...disk.files, writeBytes: disk.files.writeFlushed },
    clock: { nowMs },
  };
  const ofLines = { ...deps, dir: 'C:\\data\\pob\\lines', inTurn: createChains().inTurn };
  const [lines, states] = [createLineStore(ofLines), createStateStore(ofLines)];
  const texts = new Map<string, Told>();
  const tried: (readonly string[])[] = [];
  const { answerTo, measured } = engineOf(texts, options);
  const call = callWith({ call: callOver(deps, answerTo), lines, states });
  const hold = holdIn(call);
  const add: Lines['add'] = async (tag, how, more = {}) => {
    const { facts = {}, game = 'poe2', source = { kind: 'xml' }, character, from } = more;
    const xml = character === undefined ? xmlOf(game, tag) : ofCharacter(tag, character);
    texts.set(xml, { game, facts: { ...STATES[game].facts, ...facts } });
    const read = await hold(xml, source, `the ${tag}`);
    const joining = { ...read.build, file: null };
    const joined = await (from === undefined
      ? lines.join(joining, how)
      : lines.join(joining, how, from));
    expect(joined.ok).toBe(true);
    return read;
  };
  const advance = (ms: number): void => {
    clock.ms += ms;
  };
  const make = makerOf({ ...played, texts, hold, tried });
  return { disk, nowMs, advance, lines, states, call, measured, tried, make, add };
};
