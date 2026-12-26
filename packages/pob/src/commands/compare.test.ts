// @layer unit. S43 AC51, R33 to R40, R52a: which two builds are compared, on what ground, and that the columns stand before the pieces.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { corpusState } from '../answers/answers.testkit.ts';
import type { CommandAnswer } from '../answers/answer.ts';
import { worn } from '../compare/compare.testkit.ts';
import { lossesOf } from '../compare/difference.ts';
import { followSources } from '../compare/sources-follow.ts';
import { whyOf } from '../compare/why-zero.ts';
import type { Change } from '../engine/protocol.ts';
import { createGuide } from '../measure/guide.ts';
import { createMeasureOnRecord } from '../measure/on-record.ts';
import { createRuns } from '../runs/runs.ts';
import type { Call } from './command.ts';
import { bench, stagedFacts, twoSetsWorld, xmlOf } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';
import { compareCommand } from './compare.ts';
import { createRunLog } from './run-log.ts';

const RING = 'Rarity: RARE\nDoom Loop\nGold Ring\n+50 to maximum Life';
const BELT = 'Rarity: RARE\nStorm Belt\nHeavy Belt\n+5 to maximum Life';

const { config } = corpusState('p2-made-two-sets').facts;

const world = (over: Partial<World> = {}): World => ({
  ...twoSetsWorld({ config: { ...config, read: ['conditionEnemyShocked'] } }),
  moved: ({ items, config: { input } }) => {
    const wears = (name: string): boolean => items.some((item) => item.name === name);
    const isShocked = input.get('conditionEnemyShocked') === true;
    return {
      CombinedDPS: 1000 + (wears('Doom Loop') ? 500 : 0) + (isShocked ? 200 : 0),
      TotalEHP: 2000 + (wears('Storm Belt') ? 100 : 0),
    };
  },
  ...over,
});

type Before = NonNullable<NonNullable<Parameters<typeof bench>[0]>['before']>;

/** The bench with `compare`, which is in no list before its own wiring. */
const compareBench = (
  over: Partial<World> = {},
  before: Before = async () => Promise.resolve(null),
) => {
  const t = bench({ world: world(over), before });
  const { deps } = t;
  const inCommon: Omit<Call, 'signal'> = {
    ...{ ...deps, optionsHeld: new Map(), namesHeld: new Map(), guide: createGuide() },
    runs: createRuns({ clock: deps.clock, newId: deps.newRunId }),
    weightsOf: async () => Promise.reject(new Error('no command here weighs a line')),
    logRun: createRunLog(deps),
    measure: createMeasureOnRecord({
      ...{ ask: deps.engines.ask, builds: deps.builds, versions: deps.versions },
      prepare: followSources,
      describe: (game, tried) => ({ ...lossesOf(game, tried), ...whyOf(game, tried) }),
    }),
  };
  const compare = async (args: unknown): Promise<CommandAnswer> =>
    PobRunAnswerSchema.parse(
      await compareCommand.run(args, { ...inCommon, signal: new AbortController().signal }),
    );
  return { ...t, compare };
};

const textOf = (answer: CommandAnswer): string =>
  answer.ok ? answer.text : `${answer.code}: ${answer.message}`;

const idIn = (text: string): string => {
  const id = /b[0-9a-f]{12}/u.exec(text)?.[0];
  if (id === undefined) {
    throw new Error(`no build in: ${text}`);
  }
  return id;
};

/** Another build: the one of `tag` after a list of changes, as `change` holds it. */
const otherOf = async (t: Bench, tag: string, changes: readonly unknown[]): Promise<string> => {
  const from = await t.load(tag);
  const text = await t.text('change', { build_id: from, changes });
  return idIn(text.replaceAll(from, ''));
};

const changesOf = (t: Bench, op: 'measure' | 'try'): readonly (readonly Change[])[] =>
  t.requests.flatMap((request) => (request.op === op ? [request.changes] : []));

const THEIRS = [
  { kind: 'item', slot: 'Ring 1', text: RING },
  { kind: 'item', slot: 'Belt', text: BELT },
  { kind: 'config', option: 'conditionEnemyShocked', value: true },
] as const;

describe('two games', () => {
  it('are refused and both are named', async () => {
    const t = compareBench();
    const mine = await t.load();
    const loaded = await t.run('load', { xml: xmlOf('poe1') });
    const theirs = idIn(loaded.ok ? loaded.text : '');
    const before = t.requests.length;
    const answer = await t.compare({ build_id: mine, other_build_id: theirs });

    expect(answer).toMatchObject({ ok: false, code: 'bad-arguments' });
    expect(textOf(answer)).toContain(mine);
    expect(textOf(answer)).toContain(theirs);
    expect(textOf(answer)).toMatch(/is of Path of Exile 2, .* is of Path of Exile 1\./u);
    expect(t.requests).toHaveLength(before);
  });
});

describe('one build', () => {
  it('against itself is said to be the same, and nothing is measured', async () => {
    const t = compareBench();
    const id = await t.load();
    const before = t.requests.length;
    const answer = await t.compare({ build_id: id, other_build_id: id });

    expect(textOf(answer)).toMatch(/^The same build: /u);
    expect(t.requests).toHaveLength(before);
  });

  it('against a stage of itself is compared, with the level PoB estimates', async () => {
    const t = compareBench(twoSetsWorld(stagedFacts()));
    const id = await t.load();
    const answer = await t.compare({ build_id: id, other_build_id: id, stage: 'Late' });

    expect(textOf(answer)).toContain(`${id} "`);
    expect(textOf(answer)).toContain(' at stage "Late"');
    expect(textOf(answer)).toMatch(/The level of theirs is \d+: PoB estimated it/u);
    const refused = await t.compare({ build_id: id, other_build_id: id, stage: 'None such' });
    expect(refused.ok).toBe(false);
  });
});

describe('two builds', () => {
  it('stand on the config of the first one, and each piece is put on the first one alone', async () => {
    const t = compareBench();
    const mine = await t.load('mine');
    const theirs = await otherOf(t, 'theirs', THEIRS);
    const answer = await t.compare({ build_id: mine, other_build_id: theirs, wait_s: 50 });
    const text = textOf(answer);

    // Theirs was saved with a shocked enemy: 1,700. On the ground of mine it is not.
    expect(text).toContain('THE TWO BUILDS STOOD ON DIFFERENT GROUND');
    expect(text).toContain('1 config values that yours reads, each with its worth below');
    expect(text).toContain('yours 1,000, theirs 1,500, 500 higher');
    const order = [
      'Two different builds',
      'THE TWO BUILDS STOOD ON DIFFERENT GROUND',
      '1. Does it function?',
      '2. What content is it for?',
      '3. How far apart are they?',
      'What you can take from theirs, 2 of 2 done',
      'Ring 1: Doom Loop, Gold Ring for nothing: ',
      'Belt: Storm Belt, Heavy Belt for nothing: ',
      'What their config assumes, yours does not, 1 of 1 done',
      '%: Is the enemy Shocked?',
      'as its author saved it, another basis',
    ].map((words) => text.indexOf(words, text.indexOf('Two different builds')));
    expect(text).toMatch(/^Worth most to take from theirs, each alone: Ring 1: Doom Loop/u);
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    const tried = changesOf(t, 'try');
    for (const slot of ['Ring 1', 'Belt']) {
      const item = { kind: 'item', slot, text: slot === 'Belt' ? BELT : RING };
      expect(tried, slot).toContainEqual([expect.objectContaining(item)]);
    }
  });

  it('stand on the config of the other one when that is asked, and the record of mine stays', async () => {
    // PoB reads another belt out of its own save: the first build on that ground has numbers of its own.
    const t = compareBench({ reread: { items: [worn('Belt', [], { name: 'Storm Belt' })] } });
    const mine = await t.load('mine');
    const theirs = await otherOf(t, 'theirs', THEIRS);
    await t.compare({ build_id: mine, other_build_id: theirs, wait_s: 50 });
    const held = (await t.deps.builds.get(mine))?.measured;
    const answer = await t.compare({
      ...{ build_id: mine, other_build_id: theirs, basis: 'theirs', wait_s: 50 },
    });

    expect(textOf(answer)).toContain('yours 1,200, theirs 1,700, 500 higher');
    expect(textOf(answer)).toContain('the enemy and the flasks of theirs');
    expect(held?.outputs.get('CombinedDPS')).toBe(1000);
    expect((await t.deps.builds.get(mine))?.measured).toEqual(held);
  });

  it('are measured with no piece at all when none is asked for', async () => {
    const t = compareBench();
    const mine = await t.load('mine');
    const theirs = await otherOf(t, 'theirs', THEIRS);
    const before = changesOf(t, 'try').length;
    const answer = await t.compare({
      ...{ build_id: mine, other_build_id: theirs, pieces: 'no', wait_s: 50 },
    });

    expect(textOf(answer)).toContain('3. How far apart are they?');
    expect(textOf(answer)).not.toContain('What you can take');
    expect(changesOf(t, 'try').slice(before).flat()).toEqual([
      { kind: 'config', option: 'enemyLevel', value: 84 },
      { kind: 'config', option: 'conditionEnemyShocked', value: false },
      { kind: 'config', option: 'enemyLevel', value: 84 },
    ]);
  });

  it('answer both columns while a piece is still measured, and say how many are left', async () => {
    let isStuck = false;
    const t = compareBench({}, async ({ op, ...request }) =>
      isStuck &&
      op === 'try' &&
      'changes' in request &&
      JSON.stringify(request.changes).includes('Storm Belt')
        ? new Promise(() => undefined)
        : Promise.resolve(null),
    );
    const mine = await t.load('mine');
    const theirs = await otherOf(t, 'theirs', THEIRS);
    // The column of theirs holds the belt in its text, the piece as a change.
    isStuck = true;
    const early = t.compare({ build_id: mine, other_build_id: theirs, wait_s: 10 });
    await flush(600);
    await t.advance(10_000);
    const text = textOf(await early);

    expect(text).toMatch(/NOT FINISHED: 2 of 3 pieces done, 1 left\..*`run` with `run_id` r1/u);
    expect(text).toContain('yours 1,000, theirs 1,500, 500 higher');
    expect(text).toContain('Ring 1: Doom Loop, Gold Ring for nothing: ');
    expect(text).not.toContain('Storm Belt, Heavy Belt for nothing: ');
  });
});
