// @layer unit. S41 R38, AC59: copied lines of a waystone, each read against the table and none dropped.
import { describe, expect, it } from 'vitest';
import { readModifiers } from './lines.ts';

const effectsOf = (line: string): unknown =>
  readModifiers([line]).map((modifier) =>
    modifier.kind === 'sets' ? modifier.effects : modifier.kind,
  );

describe('a copied line', () => {
  it('gives its roll without the range the game writes behind it, and keeps its own text', () => {
    expect(readModifiers(['28(26-30)% increased Monster Damage'])).toEqual([
      {
        line: '28(26-30)% increased Monster Damage',
        text: '28% increased Monster Damage',
        kind: 'sets',
        effects: [{ kind: 'line', text: 'Nearby enemies deal 28% increased damage' }],
      },
    ]);
  });

  it.each([
    ['-4(-4--3)% maximum Player Resistances', '-4% to all maximum resistances'],
    ['+40% Monster Elemental Resistances', 'Nearby enemies have +40% to all elemental resistances'],
    [
      '+26(26-30)% to Monster Critical Damage Bonus',
      'Nearby enemies have +26% to critical damage bonus',
    ],
    [
      'Players have 29(29-20)% less Recovery Rate of Life and Energy Shield',
      '29% less recovery rate of life and energy shield',
    ],
    [
      'Monsters have 40% increased Accuracy Rating (desecrated)',
      'Nearby enemies have 40% increased accuracy rating',
    ],
  ])('"%s" becomes a line PoB reads', (line, text) => {
    expect(effectsOf(line)).toEqual([[{ kind: 'line', text }]]);
  });

  it('gives an option, a part of the hit and a pause where no line of PoB says it', () => {
    expect(effectsOf('Area has patches of Shocked Ground — Unscalable Value')).toEqual([
      [{ kind: 'condition', option: 'conditionShocked', line: '5% increased damage taken' }],
    ]);
    expect(effectsOf('Monsters deal 7(5-9)% of Damage as Extra Fire')).toEqual([
      [{ kind: 'extra', type: 'Fire', percent: 7 }],
    ]);
    expect(effectsOf('Monster Damage Penetrates 16% Elemental Resistances')).toEqual([
      [{ kind: 'penetration', percent: 16 }],
    ]);
    expect(
      effectsOf('Players and their Minions deal no damage for 3 out of every 10 seconds'),
    ).toEqual([
      [
        { kind: 'line', text: '30% less damage' },
        { kind: 'line', text: 'Minions deal 30% less damage' },
      ],
    ]);
  });

  it('is loot only when the table says so, and never safe when nobody knows it', () => {
    expect(effectsOf('12% increased Pack Size')).toEqual(['loot']);
    expect(effectsOf('Monsters fire 2 additional Projectiles')).toEqual(['not-measured']);
    expect(effectsOf('Monsters juggle 40% purple bananas')).toEqual(['not-measured']);
    expect(effectsOf('constructor')).toEqual(['not-measured']);
  });
});

describe('the lines of a waystone', () => {
  it('keep their order, and a modifier over two lines is one, copied as two lines or as one text', () => {
    const marked = [
      'Players are Marked for Death for 10 seconds',
      'after killing a Rare or Unique monster',
    ] as const;
    const whole = marked.join('\n');

    for (const lines of [marked, [whole]]) {
      const read = readModifiers(['Monsters are Armoured', ...lines, '', '9% increased Pack Size']);
      expect(read.map(({ line, kind }) => [line, kind])).toEqual([
        ['Monsters are Armoured', 'not-measured'],
        [whole, 'not-measured'],
        ['9% increased Pack Size', 'loot'],
      ]);
    }
  });
});
