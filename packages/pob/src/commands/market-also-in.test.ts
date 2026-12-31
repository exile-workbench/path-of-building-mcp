// @layer unit. `search` and `upgrades` with `also_in`: each found listing is measured in other states of the build too.
import { describe, expect, it } from 'vitest';
import type { World } from './commands.testkit.ts';
import { marketCommands, stateCounts } from './upgrades.testkit.ts';

const SHOCKED = [[{ kind: 'config', option: 'conditionEnemyShocked', value: true }]] as const;
const QUERY = {
  stats: [{ type: 'and', filters: [{ id: 'explicit.stat_3299347043', value: { min: 60 } }] }],
} as const;
const COMMANDS = [
  ['search', { query: QUERY }],
  ['upgrades', {}],
] as const;

/** The first ring found gains most and costs the cold resistance where the enemy is shocked, the second gains `second`. */
const worthOf =
  (second: number): World['moved'] =>
  ({ items, config }) => {
    const wears = (end: string): boolean => items.some(({ name }) => name.endsWith(end));
    const isShocked = config.input.get('conditionEnemyShocked') === true;
    return {
      CombinedDPS: 1000 + (wears('x0') ? 500 : 0) + (wears('x1') ? second : 0),
      ...(wears('x0') && isShocked ? { ColdResist: -60, MissingColdResist: 65 } : {}),
    };
  };

const asked = async (command: string, args: object, second = 300) => {
  const t = marketCommands({ moved: worthOf(second) });
  const text = await t.text(command, { build_id: await t.load(), slot: 'Ring 1', ...args });
  return { t, text, lead: text.split('\n').find((line) => line.startsWith('Ring 1: ')) ?? text };
};

describe('upgrades in other states', () => {
  it('asks the site for what the slot must keep in each of them', async () => {
    const t = marketCommands({
      moved: ({ items, config }) =>
        config.input.get('conditionEnemyShocked') === true &&
        !items.some(({ name }) => name.startsWith('Old'))
          ? { ColdResistTotal: 55, MissingColdResist: 20 }
          : { ColdResistTotal: 75, MissingColdResist: 0 },
    });
    const id = await t.load();
    const told = async (more: object) =>
      t.text('upgrades', { build_id: id, slot: 'Ring 1', ...more });

    expect(await told({})).not.toContain('cold resistance');
    expect(await told({ also_in: SHOCKED })).toContain(
      'the slot must keep 20% cold resistance, in every state the most of what the worn item gives',
    );
    expect(stateCounts(t, 'conditionEnemyShocked')).toEqual(new Set([1]));
  });

  it('names the best of all the slots among those that hold in each of them', async () => {
    const t = marketCommands({
      moved: ({ items, config }) => {
        const found = (of: string): boolean =>
          items.some(({ slot, name }) => slot.startsWith(of) && name.endsWith('x0'));
        const isShocked = config.input.get('conditionEnemyShocked') === true;
        return {
          CombinedDPS: 1000 + (found('Ring') ? 500 : 0) + (found('Helmet') ? 300 : 0),
          ...(found('Ring') && isShocked ? { ColdResist: -60, MissingColdResist: 65 } : {}),
        };
      },
    });
    const text = await t.text('upgrades', {
      ...{ build_id: await t.load(), all: true, also_in: SHOCKED },
    });

    expect(text).toMatch(/^Helmet: the best measured listing is .*\+30%.*breaks nothing/mu);
    expect(text).toMatch(/"conditionEnemyShocked = true": BREAKS Cold/u);
  });
});

/** The first ring found gains most and has no numbers where the enemy is shocked, the second gains less and breaks there. */
const lateBench = async (args: object) => {
  const t = marketCommands({
    moved: ({ items, config }) => {
      const wears = (end: string): boolean => items.some(({ name }) => name.endsWith(end));
      const isShocked = config.input.get('conditionEnemyShocked') === true;
      return {
        CombinedDPS: 1000 + (wears('x0') ? 500 : 0) + (wears('x1') ? 300 : 0),
        ...(wears('x1') && isShocked ? { ColdResist: -60, MissingColdResist: 65 } : {}),
      };
    },
    told: (changes) =>
      changes.some((each) => each.kind === 'config') &&
      changes.some((each) => each.kind === 'item' && /x0$/mu.test(each.text))
        ? { refused: { code: 'does-not-fit', message: 'PoB says no' } }
        : {},
  });
  const asked = { build_id: await t.load(), slot: 'Ring 1', also_in: SHOCKED, ...args };
  return { t, args: asked };
};

describe.each(COMMANDS)('%s in other states', (command, args) => {
  it('sets back a listing that breaks in one of them, and names the state', async () => {
    const [plain, { text, lead }] = await Promise.all([
      asked(command, args),
      asked(command, { ...args, also_in: SHOCKED }),
    ]);

    expect(plain.lead).toContain('the best measured listing is');
    expect(plain.lead).toContain('+50% by the score');
    expect(plain.text).not.toContain('In the state');
    expect(lead).toMatch(/the best measured listing is .*\+30% by the score .*breaks nothing/u);
    const [, held = '', notHeld = ''] = text.split(
      /\nBetter (?:as they read|by the score), .*:\n/u,
    );
    expect(held).toMatch(/score \+30%/u);
    expect(held).toContain('In the state "conditionEnemyShocked = true": breaks nothing');
    expect(notHeld).toMatch(
      /score \+50%.*\n(?: {3}.*\n)* {3}In the state "conditionEnemyShocked = true": BREAKS Cold resistance .* to -60/u,
    );
  });

  it('names none as the best when what gains breaks in a state', async () => {
    const { lead } = await asked(command, { ...args, also_in: SHOCKED }, 0);

    expect(lead).toMatch(
      /^Ring 1: no measured listing that gains holds both as the build is given and in every other state asked for\. The highest by the score is .*\+50%.*in the state "conditionEnemyShocked = true" it BREAKS Cold/u,
    );
  });

  it('names the highest by the score where a listing without numbers in a state gains more than one that breaks there', async () => {
    const { t, args: asked } = await lateBench(args);
    const text = await t.text(command, asked);

    expect(text).toMatch(
      /^Ring 1: no measured listing that gains holds .* The highest by the score is .*\+50%/mu,
    );
    expect(text.indexOf('score +50%')).toBeLessThan(text.indexOf('score +30%'));
  });

  it('searches nothing for a state that cannot be made', async () => {
    const wrong = [[{ kind: 'config', option: 'conditionEnemyShoked', value: true }]];
    const { t, text } = await asked(command, { ...args, also_in: wrong });

    expect(text).toMatch(/^bad-arguments: The state "conditionEnemyShoked = true" of `also_in` /u);
    expect(t.market.market.calls().search).toBe(0);
  });
});
