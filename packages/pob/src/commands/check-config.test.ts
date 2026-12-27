// @layer unit. Every assumption with its source and its worth, one request each, the time of one call, a caller that is gone, an engine that fails on one.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { mainSkill } from '../answers/answers.testkit.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, EngineRequest, PobValue } from '../engine/protocol.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { bench, twoSetsWorld, untilGone } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

const facts = (): Partial<BuildFacts> => ({
  config: {
    input: new Map<string, PobValue>([
      ['conditionEnemyShocked', true],
      ['conditionMadeUpByTheTest', true],
      ['usePowerCharges', true],
      ['enemyIsBoss', 'Uber'],
    ]),
    defaults: [],
    placeholder: new Map(),
    customMods: [{ title: '', enabled: true, text: '620% more ignite magnitude' }],
    read: [],
  },
  flasks: [
    { slot: 'Flask 1', kind: 'flask', name: 'Life Flask', on: true },
    { slot: 'Charm 1', kind: 'charm', name: 'Thawing Charm', on: false },
  ],
});

const world = (): World => ({
  ...twoSetsWorld(facts()),
  moved: ({ config, flasks }) => ({
    ...(config.input.get('usePowerCharges') === false ? { ColdResist: 10 } : {}),
    ...(config.input.get('conditionEnemyShocked') === false ? { CombinedDPS: 900 } : {}),
    ...(config.input.get('enemyIsBoss') === 'Pinnacle' ? { TotalEHP: 99_000 } : {}),
    ...(flasks[1]?.on === true ? { ColdResist: 70 } : {}),
    ...(flasks[0]?.on === false ? { Life: 1000 } : {}),
  }),
});

const probesOf = (requests: readonly EngineRequest[]) =>
  requests.flatMap((each) => (each.op === 'probe' ? [each.probes] : []));

/** An engine that hangs on the probe number `at`, from 1. */
const hanging = (at: number): Bench => {
  let seen = 0;
  return bench({
    world: world(),
    before: async (request, signal) => {
      seen += request.op === 'probe' ? 1 : 0;
      return request.op === 'probe' && seen === at ? untilGone(signal) : null;
    },
  });
};

describe('check-config', () => {
  it('counts both weapons at both ends of an assumption', async () => {
    const skill = mainSkill('Sunder', { showsAverage: true });
    const t = bench({
      world: {
        ...twoSetsWorld({ ...facts(), mainSkill: skill }),
        moved: ({ config }) => ({
          ...{ HitsWithBothWeapons: true, TotalDotDPS: 0 },
          CombinedDPS: config.input.get('conditionEnemyShocked') === false ? 80 : 100,
        }),
      },
    });
    expect(await t.text('check-config', { build_id: await t.load() })).toMatch(
      /\[conditionEnemyShocked\].*\n {2}- without it:\n {4}- Sunder, damage of one use: from 200 to 160, -40 \(-20%\)/u,
    );
  });

  it('measures the Rage of the Squire nobody set at the most he can have', async () => {
    const name = 'multiplierMinionRage';
    const squire = { ...HIS_FACTS, rage: { now: 0, most: 30 }, read: [name] };
    const items = [itemWithLines('Squire Gloves', ['Gain 1 Rage on Melee Hit'])];
    const t = bench({
      world: {
        ...twoSetsWorld({ squire, items }),
        options: [
          {
            ...{ name, label: 'Minion Rage', section: 'Combat', type: 'count', choices: [] },
            ...{ defaultValue: null, defaultPlaceholder: null },
          },
        ],
        moved: ({ config }) => (config.input.get(name) === 30 ? { Life: 1000 } : {}),
      },
    });
    expect(await t.text('check-config', { build_id: await t.load() })).toMatch(
      /Off, though the character has a source: .*\n- Minion Rage \[multiplierMinionRage\]; found: .*\(Squire Gloves\): "Gain 1 Rage on Melee Hit"\n {2}- at 30:\n {4}- Life: from .* to 1,000/u,
    );
  });

  it('turns each assumption off alone and prints what moved with both ends', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const text = await t.text('check-config', { build_id: id });
    expect(text).toMatch(
      /- Is the enemy Shocked\? \[conditionEnemyShocked\].*\n {2}- without it:\n {4}- Lightning Arrow, everything the skill does per second: from 1,217 to 900, /u,
    );
    expect(text).toMatch(
      /- Life Flask \[Flask 1\].*\n {2}- without it:\n {4}- Life: from .* to 1,000/u,
    );
    expect(text).toContain(
      '- each alone turned off moves none of the main numbers: An option no table knows [conditionMadeUpByTheTest]',
    );
    expect(text).toMatch(
      /On, source not checked: .*Ask the player whether the character does this/u,
    );
    expect(text).toMatch(
      /- Thawing Charm \[Charm 1\].*\n {2}- with it:\n {4}- Cold resistance: from .* to 70%/u,
    );
    // Nothing proves how long a flask is up: it stands with what play decides, never as verified.
    expect(text.indexOf('- Life Flask [Flask 1]')).toBeLessThan(
      text.indexOf('On, with a source on the character:'),
    );
    expect(text).not.toContain('found: Life Flask (Flask 1)');
    expect(text).toContain('typed in by hand, not checked against the character');
    expect(text).toContain('- 620% more ignite magnitude');
    const probes = probesOf(t.requests);
    expect(probes.every((each) => each.every((changes) => changes.length === 1))).toBe(true);
    expect(probes.flat(2)).toEqual(
      expect.arrayContaining([
        { kind: 'config', option: 'conditionEnemyShocked', value: false },
        { kind: 'config', option: 'enemyIsBoss', value: 'Pinnacle' },
        { kind: 'flask', slot: 'Flask 1', on: 'off' },
      ]),
    );
  });

  it('puts what it found into the basis', async () => {
    const t = bench({ world: world() });
    const text = await t.text('check-config', { build_id: await t.load() });
    expect(text).toContain(
      'Config assumptions with no source found on the character: usePowerCharges',
    );
    expect(text).toMatch(
      /Config assumptions whose source was not checked: .*conditionMadeUpByTheTest/u,
    );
    expect(text).not.toContain('not checked, `check-config` does it');
  });

  it('names in one line of each section what moves none of the main numbers', async () => {
    const t = bench({ world: { ...world(), moved: () => ({}) } });
    const id = await t.load();
    const text = await t.text('check-config', { build_id: id });
    expect(text).toMatch(
      /Off, though .*\n- each alone turned on moves none of the main numbers: Thawing Charm \[Charm 1\]$/u,
    );
    expect(text).toContain(
      '- whichever way each of them stands, none of the main numbers moves: Is the enemy a Boss? Uber [enemyIsBoss]; Life Flask [Flask 1]',
    );
    expect(text).not.toContain('- without it');
    expect(await t.text('check-config', { build_id: id, only: ['Charm 1'] })).toMatch(
      /- Thawing Charm \[Charm 1\].*\n {2}- with it: none of the main numbers moves$/u,
    );
  });

  it('measures only the named ones, in one order however they are named', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const only = ['Flask 1', 'conditionEnemyShocked'];
    const text = await t.text('check-config', { build_id: id, only });
    expect(probesOf(t.requests)).toHaveLength(2);
    expect(text).not.toContain('[conditionMadeUpByTheTest]');
    expect(text).toMatch(/^Measured 2 of the 2 assumptions asked for: /u);
    expect(await t.text('check-config', { build_id: id, only: only.toReversed() })).toBe(text);
    expect(await t.text('check-config', { build_id: id, only: ['EnemyShocked'] })).toMatch(
      /^unknown-option: "EnemyShocked" is no assumption of this build.*\n.*conditionEnemyShocked/u,
    );
  });

  it('answers the others when the engine fails on one', async () => {
    let seen = 0;
    const t = bench({
      world: world(),
      before: async (request) => {
        await Promise.resolve();
        seen += request.op === 'probe' ? 1 : 0;
        return request.op === 'probe' && seen === 1
          ? { ok: false, code: 'engine-died', message: 'died twice', printed: [] }
          : null;
      },
    });
    const text = await t.text('check-config', { build_id: await t.load() });
    expect(text.match(/without it: not measured: Build b.* died twice/gu)?.length).toBe(1);
    expect(text).toMatch(/- Life: from .* to 1,000/u);
    expect(text).not.toContain('WARNING: the time');
  });

  it('goes on when its caller is gone, and an equal call joins it', async () => {
    const t = hanging(2);
    const id = await t.load();
    const caller = new AbortController();
    const running = t.run('check-config', { build_id: id }, caller.signal);
    await flush(200);
    caller.abort(new Error('the caller left'));
    await expect(running).rejects.toThrow('the caller left');
    expect(await t.text('check-config', { build_id: id, wait_s: 0 })).toContain('`run_id` r1');
    expect(probesOf(t.requests)).toHaveLength(2);
    expect(await t.text('stats', { build_id: id })).toContain('Life: ');
  });
});

describe('a wait that passes', () => {
  it('answers the assumptions it has and the run gives the others', async () => {
    const { promise: gate, resolve: free } = Promise.withResolvers<undefined>();
    let seen = 0;
    const t = bench({
      world: world(),
      before: async (request) => {
        seen += request.op === 'probe' ? 1 : 0;
        await (request.op === 'probe' && seen === 2 ? gate : Promise.resolve());
        return null;
      },
    });
    const id = await t.load();
    const asked = t.text('check-config', { build_id: id, wait_s: 45 });
    await flush(200);
    await t.advance(45_000);
    const early = await asked;

    expect(early).toMatch(
      /^Measured 1 of the 6 assumptions of this build: .*\nNOT FINISHED: 1 of 6 assumptions done, 5 left\..*`run` with `run_id` r1/u,
    );
    expect(early).toMatch(/\nNot measured yet: conditionMadeUpByTheTest, enemyIsBoss, Flask 1, /u);
    expect(early).toMatch(/- Cold resistance: from .* to 10%/u);

    free(undefined);
    const rest = await t.text('run', { run_id: 'r1' });
    expect(rest).toMatch(/^Measured 6 of the 6 assumptions of this build: /u);
    expect(rest).not.toContain('NOT FINISHED');
    expect(rest).toBe(await t.text('check-config', { build_id: id }));
  });
});

describe('out of time', () => {
  it('answers what it measured and names the rest', async () => {
    const t = hanging(2);
    const id = await t.load();
    await t.text('check-config', { build_id: id, wait_s: 0 });
    await flush(200);
    await t.advance(179_000);
    expect(await t.text('run', { run_id: 'r1', wait_s: 0 })).toContain('NOT FINISHED');
    await t.advance(1000);
    const text = await t.text('run', { run_id: 'r1' });
    const left = /not measured: ([^\n]*)\. `check-config` with these names in `only`/u.exec(
      text,
    )?.[1];
    expect(text).toMatch(/^Measured 1 of the 6 assumptions of this build: /u);
    expect(text).toMatch(/- Cold resistance: from .* to 10%/u);
    expect(left).toBe(
      'conditionMadeUpByTheTest, enemyIsBoss, Flask 1, conditionEnemyShocked, Charm 1',
    );
    expect(probesOf(t.requests)).toHaveLength(2);
    const rest = await t.text('check-config', { build_id: id, only: left?.split(', ') });
    expect(rest).not.toContain('out of time');
  });
});
