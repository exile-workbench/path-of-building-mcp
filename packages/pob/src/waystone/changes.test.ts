// @layer unit. S41 R38, AC60: modifiers of a waystone as one state, relative to what the build's enemy deals now.
import { describe, expect, it } from 'vitest';
import type { ConfigFacts, PobValue } from '../engine/protocol.ts';
import { changesOf } from './changes.ts';
import { readModifiers } from './lines.ts';

/** A boss that deals 1,000 in all and penetrates 3 % of each element, and what the player set over it. */
const configWith = (input: Readonly<Record<string, PobValue>> = {}): ConfigFacts => ({
  input: new Map(Object.entries(input)),
  defaults: [],
  placeholder: new Map<string, PobValue>([
    ['enemyPhysicalDamage', 200],
    ['enemyLightningDamage', 200],
    ['enemyColdDamage', 200],
    ['enemyFireDamage', 200],
    ['enemyChaosDamage', 200],
    ['enemyLightningPen', 3],
    ['enemyColdPen', 3],
    ['enemyFirePen', ''],
  ]),
  customMods: [],
  read: [],
});

const changes = (lines: readonly string[], config = configWith()) =>
  changesOf(
    readModifiers(lines).filter((modifier) => modifier.kind === 'sets'),
    config,
  );

const config = (option: string, value: number | boolean) => ({ kind: 'config', option, value });

describe('the state of waystone modifiers', () => {
  it('adds a part of the whole hit to what the type deals already', () => {
    expect(changes(['Monsters deal 24% of Damage as Extra Chaos'])).toEqual([
      config('enemyChaosDamage', 440),
    ]);
  });

  it('counts from the numbers the player set, where he set some', () => {
    const own = configWith({ enemyChaosDamage: 0, enemyPhysicalDamage: 1400 });

    expect(changes(['Monsters deal 10% of Damage as Extra Chaos'], own)).toEqual([
      config('enemyChaosDamage', 200),
    ]);
  });

  it('adds the penetration to the one the enemy has', () => {
    expect(changes(['Monster Damage Penetrates 16% Elemental Resistances'])).toEqual([
      config('enemyLightningPen', 19),
      config('enemyColdPen', 19),
      config('enemyFirePen', 16),
    ]);
  });

  it('is one state of several: every part of the hit off the same whole, each option once, each line in a block of its own', () => {
    expect(
      changes([
        'Monsters deal 24% of Damage as Extra Cold',
        '-10% maximum Player Resistances',
        'Monsters deal 10% of Damage as Extra Fire',
        'Area has patches of Shocked Ground',
        '20% increased Monster Damage',
      ]),
    ).toEqual([
      {
        ...{ kind: 'custom-mods', act: 'set', on: 'on', title: 'Waystone modifier 2' },
        text: '-10% to all maximum resistances',
      },
      {
        ...{ kind: 'custom-mods', act: 'set', on: 'on', title: 'Waystone modifier 4' },
        text: '5% increased damage taken',
      },
      {
        ...{ kind: 'custom-mods', act: 'set', on: 'on', title: 'Waystone modifier 5' },
        text: 'Nearby enemies deal 20% increased damage',
      },
      config('enemyColdDamage', 440),
      config('enemyFireDamage', 300),
      config('conditionShocked', true),
    ]);
  });

  it('counts a line that stands twice two times, but a curse and a patch of ground once', () => {
    const twice = [
      '20% increased Monster Damage',
      'Monsters deal 10% of Damage as Extra Fire',
      'Players are periodically Cursed with Enfeeble',
      'Area has patches of Shocked Ground',
    ].flatMap((line) => [line, line]);
    const made = changes(twice);

    expect(made.flatMap((change) => (change.kind === 'custom-mods' ? [change] : []))).toMatchObject(
      [
        { title: 'Waystone modifier 1', text: 'Nearby enemies deal 20% increased damage' },
        { title: 'Waystone modifier 2', text: 'Nearby enemies deal 20% increased damage' },
        { title: 'Waystone modifier 5', text: 'You are cursed with Enfeeble' },
        { title: 'Waystone modifier 7', text: '5% increased damage taken' },
      ],
    );
    expect(made.slice(4)).toEqual([
      config('enemyFireDamage', 400),
      config('conditionShocked', true),
    ]);
  });
});
