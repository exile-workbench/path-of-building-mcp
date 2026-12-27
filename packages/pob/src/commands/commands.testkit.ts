// The commands over a disk in memory, the real store and an engine that plays a corpus build: it keeps the changes inside the XML, so a stored build reads the same when it is asked again. Test code only.
import { fakeClock } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';
import { PobRunAnswerSchema, type LoadedCharacter } from '@exile-workbench/contracts/pob';
import { corpusState, group, gem, mainSkill, sets } from '../answers/answers.testkit.ts';
import type { CorpusState } from '../answers/answers.testkit.ts';
import type { CommandAnswer } from '../answers/answer.ts';
import type { ServedVersions } from '../builds/read-build.ts';
import { fakeDoors } from '../doors/doors.testkit.ts';
import type { DoorsPort } from '../doors/port.ts';
import type { MarketPort } from '../market/port.ts';
import type { EngineReply as Reply, Submitted } from '../engine/ask.ts';
import type { ReadLine, ReadValues } from '../engine/explain-request.ts';
import type { Pool } from '../engine/pool.ts';
import type {
  BuildFacts,
  Change,
  ConfigOption,
  EngineRequest,
  EngineValues,
  Listed,
  Measured,
  Measurement,
  NamedList,
  OpenCandidate,
  Outputs,
  PobValue,
  Tried,
} from '../engine/protocol.ts';
import { playedReading } from '../why/why.testkit.ts';
import { filesOf, type Disk } from './disk.testkit.ts';
import { applyNew, notesOf, pobNames, wholeRow } from './candidates.testkit.ts';
import type { Told } from './candidates.testkit.ts';
import { marketBench, marketReply, type MarketBench } from './market.testkit.ts';
import { fakePool } from './pool.testkit.ts';
import { createPob } from './run.ts';
import type { Pob } from './run.ts';
import { createStores } from './stores.ts';
import type { PobDeps } from './command.ts';

const DATA_DIR = 'D:\\data';

const option = (name: string, over: Partial<ConfigOption> = {}): ConfigOption => ({
  name,
  label: `Label of ${name}`,
  ...{ section: 'Combat', type: 'check', choices: [] },
  defaultValue: null,
  defaultPlaceholder: null,
  ...over,
});

const OPTIONS: readonly ConfigOption[] = [
  option('enemyIsBoss', {
    label: 'Is the enemy a Boss?',
    type: 'list',
    choices: ['None', 'Boss', 'Pinnacle', 'Uber'].map((value) => ({ value, label: value })),
    defaultValue: 'Pinnacle',
  }),
  option('conditionEnemyShocked', { label: 'Is the enemy Shocked?' }),
  option('conditionEnemyChilled', { label: 'Is the enemy Chilled?' }),
  option('conditionMadeUpByTheTest', { label: 'An option no table knows' }),
  option('multiplierMadeUp', { label: 'Made up stacks:', type: 'count' }),
  option('usePowerCharges', { label: 'Do you use Power Charges?' }),
  option('enemyLevel', { label: 'Enemy Level', type: 'count', defaultPlaceholder: 84 }),
] as const;

/** What the engine plays: a state, and how its numbers follow from its facts. */
export type World = {
  readonly state: CorpusState;
  /** Outputs that read another value under these facts. */
  readonly moved: (facts: BuildFacts) => Readonly<Record<string, PobValue>>;
  readonly options?: readonly ConfigOption[];
  /** What a measurement with no change tells of the Squire beside the outputs. */
  readonly his?: Pick<Measured, 'hisOutputs' | 'hisSkill'>;
  /** What PoB makes of the facts by itself once the changes are in, as another level after another tree. */
  readonly after?: (facts: BuildFacts) => Partial<BuildFacts>;
  /** What a `try` of these changes says beside its facts. */
  readonly told?: (changes: readonly Change[]) => Told;
  /** The lines `explain` reads, by the id of the group that asks for them. Absent = PoB has none. */
  readonly lines?: (facts: BuildFacts) => Readonly<Record<string, readonly ReadLine[]>>;
  /** The lists by name. */
  readonly named?: (ask: NamedList) => Listed;
  /** What PoB reads out of its own save that it did not read out of the text it was given. */
  readonly reread?: Partial<BuildFacts>;
};

const apply = (facts: BuildFacts, change: Change): BuildFacts => {
  switch (change.kind) {
    case 'config': {
      const input = new Map(facts.config.input).set(change.option, change.value);
      return { ...facts, config: { ...facts.config, input } };
    }
    case 'flask':
      return {
        ...facts,
        flasks: facts.flasks.map((flask) =>
          flask.slot === change.slot ? { ...flask, on: change.on === 'on' } : flask,
        ),
      };
    case 'main-skill': {
      const found = facts.skillGroups.find(({ position }) => position === change.group);
      const name = found?.skills[change.skill - 1] ?? 'none';
      return {
        ...facts,
        mainSkill: mainSkill(name, { group: change.group }),
        skillGroups: facts.skillGroups.map((each) =>
          each.position === change.group ? { ...each, mainActiveSkill: change.skill } : each,
        ),
      };
    }
    case 'stage':
    case 'sets': {
      const { trees, items, skills, config } = facts.sets;
      return {
        ...facts,
        // As in PoB: another config set has values of its own.
        config:
          config.active === (change.config ?? config.active)
            ? facts.config
            : { ...facts.config, input: new Map([['enemyIsBoss', 'Boss']]) },
        sets: {
          trees: { ...trees, active: change.tree ?? trees.active },
          items: { ...items, active: change.items ?? items.active },
          skills: { ...skills, active: change.skills ?? skills.active },
          config: { ...config, active: change.config ?? config.active },
        },
      };
    }
    case 'item':
    case 'empty':
    case 'anoint':
    case 'rune':
    case 'passive':
    case 'gem':
    case 'skill-choices':
      return applyNew(facts, change);
    case 'tree':
    case 'quest-rewards':
    case 'weapon-sets':
    case 'skill-group':
    case 'custom-mods':
      throw new Error(`the bench plays no change of the kind ${change.kind}`);
  }
};

const ROOTS = { poe1: 'PathOfBuilding', poe2: 'PathOfBuilding2' } as const;
const TARGETS = { poe1: '3_0', poe2: '0_1' } as const;

/** The XML of a build: `tag` tells two builds apart, `changes` is what the engine made of it. */
export const xmlOf = (
  game: CorpusState['game'],
  tag = 'one',
  changes: readonly Change[] = [],
): string =>
  `<${ROOTS[game]}><Build targetVersion="${TARGETS[game]}" tag="${tag}"/><Played changes="${encodeURIComponent(JSON.stringify(changes))}"/></${ROOTS[game]}>`;

/** What the engine made of each XML it saved. */
type Saved = Map<string, readonly Change[]>;

const measuredOf = (
  {
    state,
    moved,
    saved,
    after: byItself = () => ({}),
    reread = {},
    his = {},
  }: World & { readonly saved: Saved },
  xml: string,
  more: readonly Change[],
): Measured => {
  const before = saved.get(xml) ?? [];
  const changes = [...before, ...more];
  const start = before.length === 0 ? state.facts : { ...state.facts, ...reread };
  const applied = changes.reduce(apply, start);
  const facts = { ...applied, ...byItself(applied) };
  const tag = / tag="([^"]*)"/u.exec(xml)?.[1] ?? '';
  // As in PoB: the name of the character stays in the text.
  const character = /<Import [^>]*>/u.exec(xml)?.[0] ?? '';
  const saves = xmlOf(state.game, tag, changes).replace(/(?=<\/[^>]*>$)/u, character);
  const after = more.length === 0 ? xml : saves;
  saved.set(after, changes);
  return {
    xml: after,
    outputs: new Map([...state.outputs, ...Object.entries(moved(facts))]),
    facts,
    writesRefused: 0,
    ...(more.length === 0 ? his : {}),
  };
};

const triedOf = (
  world: World & { readonly saved: Saved },
  xml: string,
  changes: readonly Change[],
): Tried => {
  const { refused, notes = {}, outputs = {} } = world.told?.(changes) ?? {};
  if (refused !== undefined) {
    return { refused };
  }
  const [base, after] = [measuredOf(world, xml, []), measuredOf(world, xml, changes)];
  return {
    base: { outputs: base.outputs, facts: base.facts },
    after: {
      outputs: new Map([...after.outputs, ...Object.entries(outputs)]),
      facts: after.facts,
    },
    notes: { ...notesOf(changes), ...notes },
  };
};

const listedOf = (
  { named }: World,
  ask: NamedList | { readonly candidates: readonly OpenCandidate[] },
): Listed => {
  if ('candidates' in ask) {
    return { rows: ask.candidates.map(wholeRow), note: null };
  }
  if (named === undefined) {
    throw new Error(`the bench has no list ${ask.list}`);
  }
  return named(ask);
};

const explainedOf = (
  world: World & { readonly saved: Saved },
  { xml, changes, read }: Extract<EngineRequest, { readonly op: 'explain' }>,
): EngineValues['explain'] => {
  const endWith = (made: readonly Change[]): Measurement & { readonly read: ReadValues } => {
    const { outputs, facts } = measuredOf(world, xml, made);
    return { outputs, facts, read: playedReading(read, world.lines?.(facts)) };
  };
  const base = endWith([]);
  if (changes.length === 0) {
    return { base, after: null };
  }
  const refused = world.told?.(changes).refused;
  return refused === undefined
    ? { base, after: endWith(changes), notes: notesOf(changes) }
    : { refused };
};

const only = (outputs: Outputs, names: readonly string[]): Outputs =>
  new Map([...outputs].filter(([name]) => names.includes(name)));

const played = (world: World & { readonly saved: Saved }, request: EngineRequest): Reply => {
  switch (request.op) {
    case 'options':
      return { ok: true, value: world.options ?? OPTIONS };
    case 'measure':
      return { ok: true, value: measuredOf(world, request.xml, request.changes) };
    case 'probe':
      return {
        ok: true,
        value: {
          base: only(measuredOf(world, request.xml, []).outputs, request.names),
          rows: request.probes.map((changes) => ({
            ok: true as const,
            outputs: only(measuredOf(world, request.xml, changes).outputs, request.names),
          })),
        },
      };
    case 'try':
      return { ok: true, value: triedOf(world, request.xml, request.changes) };
    case 'list':
      return { ok: true, value: listedOf(world, request.ask) };
    case 'names':
      return { ok: true, value: pobNames() };
    case 'weights':
    case 'read-listing':
      return marketReply(request);
    case 'explain':
      return { ok: true, value: explainedOf(world, request) };
    case 'import':
      throw new Error(`the bench plays no ${request.op}`);
  }
};

type Loaded = LoadedCharacter & { readonly game: Game };

export type Bench = {
  readonly pob: Pob;
  /** What the pob stands on, for a command that is run without it. */
  readonly deps: PobDeps;
  readonly disk: Disk;
  readonly market: MarketBench;
  readonly advance: (ms: number) => Promise<void>;
  /** The requests the engine got, in order. */
  readonly requests: readonly EngineRequest[];
  readonly logged: readonly object[];
  /** The characters `load` handed on, in order. */
  readonly loaded: readonly Loaded[];
  /** The run each of them belongs to, undefined = a single one. */
  readonly runIds: readonly (string | undefined)[];
  /** Runs a command and checks that its answer fits the wire. */
  readonly run: (command: string, args: unknown, signal?: AbortSignal) => Promise<CommandAnswer>;
  /** The text of an answer, or the code, the sentence and the hint of a refusal. */
  readonly text: (command: string, args: unknown) => Promise<string>;
  /** Loads the build `tag` as an XML text and gives its id. */
  readonly load: (tag?: string) => Promise<string>;
};

export type BenchFields = {
  readonly world?: World;
  /** Stands before the engine: null = the engine plays on. */
  readonly before?: (request: EngineRequest, signal: AbortSignal) => Promise<Reply | null>;
  readonly engines?: Pool;
  /** Absent = the recorded answers. */
  readonly doors?: DoorsPort;
  /** The market's. Absent = the recorded answers. */
  readonly port?: MarketPort;
};

export const twoSetsWorld = (facts: Partial<BuildFacts> = {}): World => {
  const state = corpusState('p2-made-two-sets');
  return { state: { ...state, facts: { ...state.facts, ...facts } }, moved: () => ({}) };
};

/** A build of three stages, the second one active, its trees of an older game version. */
const STAGES = ['Early', 'Middle', 'Late'] as const;
export const stagedFacts = (): Partial<BuildFacts> => ({
  identity: { ...corpusState('p2-made-two-sets').facts.identity, treeVersion: '0_4' },
  sets: {
    trees: sets(2, ...STAGES),
    items: sets(2, ...STAGES),
    skills: sets(2, ...STAGES),
    config: sets(1, 'Default'),
  },
});

export const twoGroups = (): Partial<BuildFacts> => ({
  mainSkill: mainSkill('Lightning Arrow', { weaponSet: 1 }),
  skillGroups: [
    { ...group([gem('Lightning Arrow'), gem('Lightning Rod')]), position: 1 },
    { ...group([gem('Barrage')]), position: 2, slot: 'Gloves' },
    { ...group([gem('Barrage')]), position: 3 },
  ],
});

const versionsOf = ({ versions, game }: CorpusState): ServedVersions => {
  const other = corpusState(game === 'poe1' ? 'p2-made-two-sets' : 'p1-vortex').versions;
  return game === 'poe1' ? { poe1: versions, poe2: other } : { poe1: other, poe2: versions };
};

const benchDeps = (
  disk: Disk,
  { state }: World,
  {
    info,
    clock,
    market,
  }: PobDeps['log'] & Pick<PobDeps, 'market'> & { readonly clock: Omit<PobDeps['clock'], 'nowMs'> },
): Omit<PobDeps, 'engines' | 'doors' | 'characterLoading'> => {
  let lastRun = 0;
  const nowMs = (): number => 1_765_692_000_000 + disk.files.size * 60_000;
  return {
    ...createStores({
      files: filesOf(disk),
      ...{ dataDir: DATA_DIR, clock: { nowMs }, log: { info } },
      wait: async () => Promise.resolve(),
      buildsFolders: { poe1: null, poe2: null },
    }),
    versions: versionsOf(state),
    clock: { ...clock, nowMs },
    log: { info },
    market,
    newRunId: () => {
      lastRun += 1;
      return `r${String(lastRun)}`;
    },
  };
};

export const bench = ({
  world = twoSetsWorld(),
  before = async () => Promise.resolve(null),
  engines,
  doors = fakeDoors().port,
  port,
}: BenchFields = {}): Bench => {
  const time = fakeClock();
  const disk: Disk = { files: new Map(), broken: null };
  const requests: EngineRequest[] = [];
  const saved: Saved = new Map();
  const runIds: (string | undefined)[] = [];
  const answerTo = async (request: EngineRequest, o: Submitted): Promise<Reply> => {
    requests.push(request);
    runIds.push(o.runId);
    await Promise.resolve();
    o.signal.throwIfAborted();
    return (await before(request, o.signal)) ?? played({ ...world, saved }, request);
  };
  const fake = fakePool(answerTo);
  const market = marketBench();
  const logged: object[] = [];
  const loaded: Loaded[] = [];
  const deps: PobDeps = {
    engines: engines ?? fake,
    doors,
    characterLoading: (game) => (character) => {
      loaded.push({ game, ...character });
    },
    ...benchDeps(disk, world, {
      clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
      market: { ...market.deps, ...(port === undefined ? {} : { port }) },
      info: (fields) => {
        logged.push(fields);
      },
    }),
  };
  const pob = createPob(deps);
  const run: Bench['run'] = async (command, args, signal = new AbortController().signal) =>
    PobRunAnswerSchema.parse(await pob.run(command, args, signal));
  return {
    ...{ pob, deps, disk, market, requests, runIds, logged, loaded },
    advance: time.advance,
    run,
    text: async (command, args) => {
      const answer = await run(command, args);
      return answer.ok
        ? answer.text
        : `${answer.code}: ${answer.message}\nhint: ${answer.hint ?? 'none'}`;
    },
    load: async (tag = 'one') => {
      const answer = await run('load', { xml: xmlOf(world.state.game, tag) });
      const id = answer.ok ? /b[0-9a-f]{12}/u.exec(answer.text)?.[0] : undefined;
      if (id === undefined) {
        throw new Error(`the build was not loaded: ${JSON.stringify(answer)}`);
      }
      return id;
    },
  };
};

/** An engine that never answers: it ends as its caller does. */
export const untilGone = async (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
  });

/** The passive ids a list of changes adds, its paths in order. */
export const addedIdsOf = (changes: readonly Change[]): readonly number[] =>
  changes.flatMap((change) =>
    change.kind === 'passive' && change.act === 'add' ? change.path.map(({ id }) => id) : [],
  );
