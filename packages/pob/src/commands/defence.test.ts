// @layer unit
// The command `defence` (S43 R47, R52a, AC50): the report twice, each source alone, a run that outlives its call or its time. The numbers are those of the corpus, the engine is played.
import { flush } from '@exile-workbench/config/testing';
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group } from '../answers/answers.testkit.ts';
import type { CommandAnswer } from '../answers/answer.ts';
import { notesWith } from '../compare/compare.testkit.ts';
import { lossesOf } from '../compare/difference.ts';
import { followSources } from '../compare/sources-follow.ts';
import { whyOf } from '../compare/why-zero.ts';
import { defenceOf, defenceText } from '../defence/report.ts';
import type { EngineReply } from '../engine/ask.ts';
import type {
  BuildFacts,
  Change,
  ConfigOption,
  EngineRequest,
  PobValue,
} from '../engine/protocol.ts';
import { createGuide } from '../measure/guide.ts';
import { createMeasureOnRecord } from '../measure/on-record.ts';
import { createRuns } from '../runs/runs.ts';
import type { Runs } from '../runs/runs.ts';
import type { Call } from './command.ts';
import { bench as commandBench, untilGone } from './commands.testkit.ts';
import type { Bench as CommandBench } from './commands.testkit.ts';
import { defenceRunText } from './defence-text.ts';
import { defenceCommand } from './defence.ts';
import { createRunLog } from './run-log.ts';

const STATE = corpusState('p2-made-stages');
const CHARM_OFF = corpusState('p2-made-stages', 'Charm 1 off');

const option = (name: string): ConfigOption => ({
  ...{ name, label: `Label of ${name}`, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
});
const OPTIONS = ['usePowerCharges', 'conditionLeeching', 'conditionKilledRecently'].map(option);

const FACTS: BuildFacts = {
  ...STATE.facts,
  config: {
    ...STATE.facts.config,
    input: new Map(OPTIONS.map(({ name }) => [name, true])),
  },
  flasks: [{ slot: 'Charm 1', kind: 'charm', name: 'Ruby Charm', on: true }],
} as const;

/** The outputs under these facts: the charm's are PoB's own, the options move a planted figure each. */
const moved = ({ config, flasks }: BuildFacts): Readonly<Record<string, PobValue>> => ({
  ...(flasks.some(({ on }) => !on) ? Object.fromEntries(CHARM_OFF.outputs) : {}),
  ...(config.input.get('usePowerCharges') === false ? { ColdMaximumHitTaken: 500 } : {}),
  ...(config.input.get('conditionLeeching') === false ? { Evasion: 5 } : {}),
});

/** The control row, all the temporary sources at once, each source alone. */
const TRIES_OF_A_RUN = 6;

type BenchFields = {
  readonly facts?: BuildFacts;
  readonly options?: readonly ConfigOption[];
  /** What never ends: the build itself, or the measurements after so many. The control row is the first. */
  readonly hangs?: 'build' | { readonly after: number };
  /** 'control moves' = an output moves though nothing was changed, 'wrong record' = from the second run on the build itself reads otherwise. */
  readonly flaw?: 'control moves' | 'wrong record';
};

type Bench = Pick<CommandBench, 'advance' | 'logged'> & {
  readonly id: string;
  readonly run: (args?: object) => Promise<CommandAnswer>;
  readonly text: (args?: object) => Promise<string>;
  readonly read: (runId: string, cancel?: 'cancel') => Promise<string>;
  readonly runs: Runs;
  /** The changes of each measurement, in order. */
  readonly tried: () => readonly (readonly Change[])[];
};

const textOf = (answer: CommandAnswer): string =>
  answer.ok ? answer.text : `${answer.code}: ${answer.message}`;

/** The gem of a guard skill, which the shared bench has not: switched off it moves nothing here. */
const guardOf = (request: EngineRequest, facts: BuildFacts): EngineReply | null => {
  if (request.op === 'names') {
    const gems = [{ id: 'jade', name: 'Encase in Jade' }];
    return { ok: true, value: { passives: [], gems, runes: [] } };
  }
  if (request.op !== 'try' || !request.changes.some(({ kind }) => kind === 'skill-choices')) {
    return null;
  }
  const state = { outputs: STATE.outputs, facts };
  return { ok: true, value: { base: state, after: state, notes: notesWith() } };
};

const callOf = ({ deps }: CommandBench): Call => ({
  ...deps,
  signal: new AbortController().signal,
  weightsOf: async () => Promise.reject(new Error('no command here weighs a line')),
  ...{ optionsHeld: new Map(), namesHeld: new Map(), guide: createGuide() },
  measure: createMeasureOnRecord({
    ...{ ask: deps.engines.ask, builds: deps.builds, versions: deps.versions },
    prepare: followSources,
    describe: (game, of) => ({ ...lossesOf(game, of), ...whyOf(game, of) }),
  }),
  runs: createRuns({ clock: deps.clock, newId: deps.newRunId }),
  logRun: createRunLog(deps),
});

const bench = async ({
  facts = FACTS,
  options = OPTIONS,
  hangs = { after: Infinity },
  flaw,
}: BenchFields = {}): Promise<Bench> => {
  let isLoaded = false;
  let tries = 0;
  const shared = commandBench({
    world: {
      ...{ state: { ...STATE, facts }, options },
      moved: (of) => ({
        ...moved(of),
        ...(flaw === 'wrong record' && tries > TRIES_OF_A_RUN ? { Life: 1 } : {}),
      }),
      told: () => (flaw === 'control moves' ? { outputs: { Life: 1 } } : {}),
    },
    before: async (request, signal) => {
      tries += request.op === 'try' ? 1 : 0;
      const isHung =
        hangs === 'build'
          ? isLoaded && request.op === 'measure'
          : request.op === 'try' && tries > hangs.after;
      return isHung ? untilGone(signal) : guardOf(request, facts);
    },
  });
  const id = await shared.load();
  isLoaded = true;
  const call = callOf(shared);
  const { runs } = call;
  const run: Bench['run'] = async (args = {}) =>
    PobRunAnswerSchema.parse(await defenceCommand.run({ build_id: id, ...args }, call));
  return {
    ...{ id, run, runs, logged: shared.logged, advance: shared.advance },
    tried: () => shared.requests.flatMap((each) => (each.op === 'try' ? [each.changes] : [])),
    text: async (args) => textOf(await run(args)),
    read: async (runId, cancel) => {
      const { signal } = new AbortController();
      const found = await runs.read(runId, { waitMs: 0, signal, cancel: cancel !== undefined });
      if (!found.ok) {
        throw new Error(found.error.message);
      }
      const told = defenceRunText(found.value);
      return told.ok ? told.value.text : `${told.error.code}: ${told.error.message}`;
    },
  };
};

const CHARM = 'Ruby Charm [Charm 1]';
const CHARGES = 'Label of usePowerCharges [usePowerCharges] (no source found on the character)';
const KILLED = 'Label of conditionKilledRecently [conditionKilledRecently] (only play decides it)';
const LEECHING = 'Label of conditionLeeching [conditionLeeching] (source not checked)';

describe('the report of a build', () => {
  it('leads with the binding max hit, as it stands and without the temporary sources', async () => {
    const lines = (await (await bench()).text()).split('\n');

    expect(lines.slice(0, 2)).toEqual([
      'Binding max hit: cold and lightning 714 each; without the temporary sources: cold 500',
      'Next: fire 857; without the temporary sources: fire and lightning 714 each',
    ]);
    expect(lines).toContain(
      '- Fire resistance: -25%, 100 points under its cap of 75%; without the temporary sources: -50%, 125 points under its cap of 75%',
    );
    expect(lines).toContain('What these numbers stand on:');
    expect(lines.at(-1)).toMatch(/^Enemy states set in the config: /u);
  });

  it('is without its one source what the build with that source off has', async () => {
    const facts = { ...FACTS, config: STATE.facts.config };
    const answer = await (await bench({ facts })).text();
    const off = defenceOf('poe2', CHARM_OFF.outputs, { facts });
    const now = defenceOf('poe2', STATE.outputs, { facts });

    expect(answer.startsWith(`${defenceText(now, off)}\n`)).toBe(true);
  });

  it('names each source with its worth alone, and what has no proven source', async () => {
    const t = await bench();
    const text = await t.text();

    expect(text).toContain(
      `Temporary sources, each alone turned off:\n- ${CHARGES}:\n  - Binding max hit: from 714`,
    );
    expect(text).toMatch(/\n {2}- Max hit, cold: from 714\S* to 500, /u);
    expect(text).toContain(`\n- ${CHARM}:\n  - `);
    expect(text).toContain('Fire resistance: from -25% to -50%, -25 points');
    expect(text).toContain(`\n- moves no figure of this report: ${KILLED}\n`);
    expect(text).toContain(
      `On in the config and counted above with no proven source, each alone turned off:\n- ${LEECHING}:\n  - Evasion rating: from `,
    );
    expect(text).toContain(
      'Config assumptions with no source found on the character: usePowerCharges\nConfig assumptions whose source was not checked: conditionLeeching',
    );
    // The control, all the temporary ones at once, each alone. An unproven one is not temporary, it stays on in the second.
    expect(t.tried().map((changes) => changes.length)).toEqual([0, 3, 1, 1, 1, 1]);
    expect(t.tried()[1]).not.toContainEqual(
      expect.objectContaining({ option: 'conditionLeeching' }),
    );
  });

  it('says what stays on in the state without the temporary sources', async () => {
    const input = new Map<string, PobValue>([
      ['usePowerCharges', true],
      ['multiplierRage', 10],
    ]);
    const rage = { ...option('multiplierRage'), type: 'count', defaultValue: 10 } as const;
    const facts = { ...FACTS, config: { ...STATE.facts.config, input } };
    const lines = (await (await bench({ facts, options: [...OPTIONS, rage] })).text()).split('\n');
    const name =
      'Label of multiplierRage = 10 [multiplierRage] (no source found on the character, assumed by Path of Building, nobody set it)';

    expect(lines).toContain(`Still counted without the temporary sources: ${name}`);
    expect(lines).toContain(
      `- not measured: it stands at the default of Path of Building, which has no "off": ${name}`,
    );
  });

  it('with nothing temporary says so and measures nothing more', async () => {
    const t = await bench({ facts: STATE.facts });

    expect(await t.text()).toContain('Temporary sources: none is on, ');
    expect(t.tried()).toEqual([]);
  });

  it('switches a guard skill that shares its group by its gem alone', async () => {
    const shared = { ...group([gem('Bonestorm'), gem('Encase in Jade')]), position: 2 };
    const t = await bench({ facts: { ...STATE.facts, skillGroups: [shared] } });
    const text = await t.text();

    expect(text).toContain('moves no figure of this report: Encase in Jade [#2.2, gem 2]');
    expect(t.tried()[1]).toEqual([
      {
        ...{ kind: 'skill-choices', group: 2, skill: 2 },
        gem: { place: 2, gem: 'jade', on: 'off' },
      },
    ]);
  });

  it('sets a hit beside the max hit of its type, and takes its two arguments together', async () => {
    const t = await bench();

    expect(await t.text({ hit_type: 'fire', hit_amount: 800 })).toContain(
      '\nA fire hit of 800: below the fire max hit of 857 by 57, ',
    );
    expect(await t.text({ hit_type: 'fire' })).toContain('bad-arguments: ');
    expect(await t.text({ hit_type: 'fire' })).toContain('`hit_type` and `hit_amount` go together');
  });

  it('of a build that is not held is refused', async () => {
    expect(await (await bench()).text({ build_id: 'b000000000000' })).toBe(
      'unknown-build: No build "b000000000000" is held.',
    );
  });

  it('stands with a warning when the sources cannot be measured', async () => {
    const lines = (await (await bench({ flaw: 'control moves' })).text()).split('\n');

    expect(lines[0]).toMatch(
      /^WARNING: this is the report as it stands, its sources were not measured: The control row/u,
    );
    expect(lines[1]).toBe('Binding max hit: cold and lightning 714 each');
    expect(lines).toContain(`- not measured: see the first line: ${CHARGES}; ${KILLED}; ${CHARM}`);
  });
});

describe('a run that came to its end', () => {
  it('leaves one line in the log, with the sources it measured and no word of the build', async () => {
    const t = await bench();
    await t.run();
    await t.run();

    const line = { msg: 'pob.held-run', command: 'defence', game: 'poe2', engines: 1, rows: 5 };
    expect(t.logged).toEqual([
      { ...line, repeated24h: 0, tookMs: 0 },
      { ...line, repeated24h: 5, tookMs: 0 },
    ]);
  });

  it('says first that the record of the build was wrong', async () => {
    const t = await bench({ flaw: 'wrong record' });
    expect(await t.text()).not.toContain('WARNING: the record');

    expect(await t.text()).toMatch(
      /^WARNING: the record of this build was wrong: .* They differ in Life\nBinding max hit: /u,
    );
  });
});

describe('a run that ends by its limit', () => {
  it('answers the report and names the sources it did not reach', async () => {
    const t = await bench({ hangs: { after: 3 } });
    const first = t.text({ wait_s: 0 });
    await flush();
    await first;
    await flush();
    await t.advance(900_000);
    const lines = (await t.read('r1')).split('\n');

    expect(lines[0]).toBe(
      'OUT OF TIME: 3 of 6 measurements done, 3 left, and those are not measured. Done so far: the report as it stands.',
    );
    expect(lines[1]).toBe(
      'Binding max hit: cold and lightning 714 each; without the temporary sources: cold 500',
    );
    expect(lines).toContain(`- ${CHARGES}:`);
    expect(lines).toContain(`- not measured: out of time: ${KILLED}; ${CHARM}`);
    expect(lines).toContain(`- not measured: out of time: ${LEECHING}`);
  });

  it('before anything was without its sources says that of the whole state too', async () => {
    const t = await bench({ hangs: { after: 0 } });
    await t.run({ wait_s: 0 });
    await flush();
    await t.advance(900_000);
    const lines = (await t.read('r1')).split('\n');

    expect(lines[1]).toBe('Binding max hit: cold and lightning 714 each');
    expect(lines).toContain('Without the temporary sources: not measured: out of time');
    expect(lines).toContain(`- not measured: out of time: ${CHARGES}; ${KILLED}; ${CHARM}`);
  });
});

describe('a run that outlives its call', () => {
  it('answers the report as it stands with its id, the rest later, and joins an equal call', async () => {
    const t = await bench({ hangs: { after: 2 } });
    const first = t.run({ wait_s: 45 });
    await flush();
    const second = t.run({ wait_s: 10 });
    await flush();
    await t.advance(45_000);
    const answer = await first;
    const lines = textOf(answer).split('\n');

    expect(textOf(await second)).toBe(textOf(answer));
    expect(lines[0]).toBe(
      'NOT FINISHED: 2 of 6 measurements done, 4 left. Done so far: the report as it stands. The work goes on: `run` with `run_id` r1 answers the rest, with `cancel` true it ends it',
    );
    expect(lines).toContain(`- not measured: still to come: ${LEECHING}`);
    expect(answer).toMatchObject({
      data: { run_id: 'r1', state: 'running', steps: ['the report as it stands'] },
    });
    await t.read('r1', 'cancel');
    await flush();
    expect(await t.read('r1')).toMatch(/^CANCELLED: 2 of 6 measurements done, /u);
  });

  it('has no report before the build itself was measured', async () => {
    const t = await bench({ hangs: 'build' });

    expect(await t.text({ wait_s: 0 })).toBe(
      'NOT FINISHED: 0 measurements done, how many are left is not known yet. The work goes on: `run` with `run_id` r1 answers the rest, with `cancel` true it ends it\nThe build itself is being read and measured first',
    );
    await t.runs.stop();
    expect(await t.read('r1')).toBe('off: `defence` measured nothing: the program is stopping.');
  });
});
