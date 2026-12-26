// @layer unit. S43 R35, R40, SC9.1: two builds on one config, one enemy and the same flasks, and the config values that differ in effect.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { ConfigOption, PobValue } from '../engine/protocol.ts';
import { configDifferences, groundOf } from './basis.ts';
import type { Standing } from './basis.ts';
import { worn } from './compare.testkit.ts';

const option = (name: string, over: Partial<ConfigOption> = {}): ConfigOption => ({
  ...{ name, label: `Label of ${name}`, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
  ...over,
});

const OPTIONS = [
  option('enemyLevel', { type: 'count' }),
  option('enemyIsBoss', { type: 'list', defaultValue: 'Pinnacle' }),
  option('conditionEnemyShocked'),
  option('multiplierRage', { type: 'count' }),
  option('enemyFireResist', { type: 'integer' }),
  option('conditionLowLife'),
  option('squireSkillsUsed', { type: 'count' }),
] as const;

type Config = {
  readonly input?: Readonly<Record<string, PobValue>>;
  readonly placeholder?: Readonly<Record<string, PobValue>>;
  readonly read?: readonly string[];
  readonly level?: number;
  /** Each flask by its slot: its base and whether it is on. */
  readonly flasks?: Readonly<Record<string, readonly [base: string, on: 'on' | 'off']>>;
};

const standing = ({
  input = {},
  placeholder = {},
  read = [],
  level = 82,
  flasks = {},
}: Config): Standing => {
  const { facts } = corpusState('p2-made-two-sets');
  const held = Object.entries(flasks);
  return {
    config: {
      ...{ ...facts.config, read },
      input: new Map(Object.entries(input)),
      placeholder: new Map(Object.entries(placeholder)),
    },
    passives: facts.passives,
    enemy: { ...facts.enemy, level },
    items: held.map(([slot, [base]]) => worn(slot, [], { name: `Own ${slot}`, base })),
    flasks: held.map(([slot, [, on]]) => ({
      ...{ slot, kind: 'flask', name: `Own ${slot}`, on: on === 'on' },
    })),
  };
};

describe('the ground of another build', () => {
  it('gives each value in effect: the one set, else the one assumed, else the default', () => {
    const mine = standing({
      input: { conditionEnemyShocked: true, enemyIsBoss: 'Uber' },
      placeholder: { enemyFireResist: 50 },
      level: 85,
    });
    const theirs = standing({
      input: { enemyIsBoss: 'None', multiplierRage: 30, enemyFireResist: 10 },
      level: 78,
    });
    const { changes } = groundOf(theirs, mine, OPTIONS);

    expect(changes.slice(0, -1)).toHaveLength(4);
    expect(changes.slice(0, -1)).toEqual(
      expect.arrayContaining([
        { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
        { kind: 'config', option: 'conditionEnemyShocked', value: true },
        { kind: 'config', option: 'multiplierRage', value: 0 },
        { kind: 'config', option: 'enemyFireResist', value: 50 },
      ]),
    );
    // Last, for a boss moves the level PoB assumes.
    expect(changes.at(-1)).toEqual({ kind: 'config', option: 'enemyLevel', value: 85 });
  });

  it('is the enemy level as a number and nothing else for the build that gives it', () => {
    const mine = standing({ input: { multiplierRage: 5 }, flasks: { 'Flask 1': ['Ruby', 'on'] } });

    expect(groundOf(mine, mine, OPTIONS)).toEqual({
      changes: [{ kind: 'config', option: 'enemyLevel', value: 82 }],
      switched: [],
    });
  });

  it('leaves on as many flasks of a base as the giver has on, and names the others', () => {
    const mine = standing({
      flasks: { 'Flask 1': ['Ruby Charm', 'on'], 'Flask 2': ['Life Flask', 'off'] },
    });
    const theirs = standing({
      flasks: {
        'Flask 1': ['Life Flask', 'on'],
        'Flask 2': ['Ruby Charm', 'on'],
        'Flask 3': ['Ruby Charm', 'on'],
      },
    });

    expect(groundOf(theirs, mine, OPTIONS).switched).toEqual([
      { slot: 'Flask 1', name: 'Own Flask 1', on: false },
      { slot: 'Flask 3', name: 'Own Flask 3', on: false },
    ]);
  });

  it('turns on a flask of theirs that yours has on', () => {
    const mine = standing({ flasks: { 'Flask 1': ['Ruby Charm', 'on'] } });
    const theirs = standing({ flasks: { 'Flask 2': ['Ruby Charm', 'off'] } });
    const { changes, switched } = groundOf(theirs, mine, OPTIONS);

    expect(switched).toEqual([{ slot: 'Flask 2', name: 'Own Flask 2', on: true }]);
    expect(changes).toContainEqual({ kind: 'flask', slot: 'Flask 2', on: 'on' });
  });
});

// PoB shows an option by the pass of the main skill, and a line of his gear is read by his own pass alone.
it('counts an option that only the Squire reads among those that differ for real', () => {
  const name = 'conditionLowLife';
  const his = { itemSetId: 2, itemSet: 'sq', skill: 'Sunder', disabled: null, read: [name] };
  const mine = { ...standing({ input: { [name]: true } }), squire: his };
  const { real, unread } = configDifferences(mine, standing({}), OPTIONS);

  expect(real).toEqual([{ option: name, label: `Label of ${name}`, mine: true, theirs: false }]);
  expect(unread).toBe(0);
});

// Each Squire has skills of his own: what PoB assumes for one is no count for another.
describe('how many skills a Squire used', () => {
  const read = ['squireSkillsUsed'];
  const setTo = (used: number, inHim: number): Standing =>
    standing({ input: { squireSkillsUsed: used }, placeholder: { squireSkillsUsed: inHim }, read });
  const silent = standing({ placeholder: { squireSkillsUsed: 2 }, read });

  it('is taken off a build whose ground leaves it to PoB', () => {
    expect(groundOf(setTo(1, 1), silent, OPTIONS).changes).toContainEqual({
      ...{ kind: 'config', option: 'squireSkillsUsed', value: 0 },
    });
    expect(configDifferences(setTo(1, 1), silent, OPTIONS).real).toEqual([
      { option: 'squireSkillsUsed', label: 'Label of squireSkillsUsed', mine: 1, theirs: 0 },
    ]);
  });

  it('is no difference between a 0 and nothing, which PoB takes for the same', () => {
    expect(configDifferences(setTo(0, 2), silent, OPTIONS).real).toEqual([]);
    expect(groundOf(silent, setTo(0, 2), OPTIONS).changes).toHaveLength(1);
  });
});

describe('the config values that differ', () => {
  const mine = standing({
    input: { conditionEnemyShocked: true, gone: 1 },
    placeholder: { enemyFireResist: 50 },
    read: ['conditionEnemyShocked'],
  });
  const theirs = standing({
    input: { multiplierRage: 30, conditionLowLife: true },
    placeholder: { enemyFireResist: 40 },
    read: ['multiplierRage'],
  });
  const differences = configDifferences(mine, theirs, OPTIONS);

  it('are real when the first build reads them, also when the other one hides them', () => {
    expect(differences.real).toEqual([
      {
        ...{ option: 'conditionEnemyShocked', label: 'Label of conditionEnemyShocked' },
        ...{ mine: true, theirs: false },
      },
    ]);
  });

  it('stand apart when their build alone reads them, and are only counted when none does', () => {
    expect(differences.readByTheirs.map(({ option: name }) => name)).toEqual(['multiplierRage']);
    // conditionLowLife, and one this PoB does not know. What PoB assumes on both sides is none.
    expect(differences.unread).toBe(2);
  });
});
