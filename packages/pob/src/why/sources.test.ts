// @layer unit
// S44 R13 to R15, AC11, AC33: each thing once, by a person's name, with the change that takes it off or the reason there is none; and the lines that give nothing now.
import { describe, expect, it } from 'vitest';
import { aPassive } from '../engine/passive.testkit.ts';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import { ChangeSchema } from '../changes/change.ts';
import { groupWith, worn } from '../compare/compare.testkit.ts';
import type { OffLine, ReadLine, ReadSource } from '../engine/explain-request.ts';
import type { BuildFacts, ConfigOption } from '../engine/protocol.ts';
import { offLines } from './no-effect.ts';
import { sourcesOf } from './sources.ts';
import type { SourceFacts } from './taken-off.ts';
import { fromItem, fromPassive, readGroup, readLine } from './why.testkit.ts';

const option = (name: string, over: Partial<ConfigOption>): ConfigOption => ({
  ...{ name, label: name, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
  ...over,
});

const FLAMEBLAST = groupWith(['Flameblast', 'Fire Mastery', 'Herald of Ash'], {
  effects: ['FlameblastPlayer', 'FireMasteryPlayer', 'HeraldPlayer'],
  weaponSets: [1, 2],
});
const GRANTED = groupWith(['Purity of Fire', 'Vitality'], {
  ...{ position: 2, slot: 'Weapon 1', grantedBy: 'Dream, Wand', weaponSets: [1, 2] },
  skills: ['Purity of Fire'],
});

const facts: BuildFacts = {
  ...corpusState('p2-flameblast').facts,
  mainSkill: mainSkill('Flameblast'),
  items: [
    worn('Ring 1', ['+60 to maximum Life']),
    worn('Weapon 1', [], { name: 'Dream', base: 'Wand' }),
    ...['Jewel 1', 'Jewel 2'].map((slot) =>
      worn(slot, ['+5 to all Attributes'], { name: 'Split Personality', base: 'Crimson Jewel' }),
    ),
  ],
  flasks: [{ slot: 'Charm 1', kind: 'charm', name: 'Thawing Charm', on: true }],
  skillGroups: [FLAMEBLAST, GRANTED],
  passives: {
    ...{ asked: [4, 5], unknown: [], questRewards: null },
    allocated: [aPassive(4, 'Deep Well'), aPassive(5, 'WITCH', { type: 'ClassStart' })],
  },
  config: {
    ...{ defaults: [], placeholder: new Map([['enemyIsBoss', 'Pinnacle']]), read: [] },
    input: new Map<string, boolean | number>([
      ['conditionLowLife', true],
      ['multiplierRage', 30],
    ]),
    customMods: [{ title: 'From the guide', enabled: true, text: '+1 to Level of all Skills' }],
  },
} as const;
const about: SourceFacts = {
  facts,
  options: [
    option('conditionLowLife', { label: 'Are you on ^xE05030Low Life?' }),
    option('multiplierRage', { label: 'Rage:', type: 'count' }),
    option('enemyIsBoss', {
      ...{ label: 'Is the enemy a Boss?', type: 'list', defaultPlaceholder: 'Pinnacle' },
      choices: [{ value: 'Pinnacle', label: 'Pinnacle Boss' }],
    }),
  ],
} as const;

const gemAt = (group: number, place: number, effect: string): ReadSource => ({
  ...{ kind: 'gem', effect, name: effect, placed: { group, place, gem: `Gem${effect}` } },
});
const given = (anoint: number | null): ReadSource => ({
  ...{ kind: 'passive', id: 77, name: 'Heatproofing', allocated: false },
  givenBy: { slot: anoint === null ? 'Jewel 1' : 'Amulet', anoint },
});

const sourcesWith = (lines: readonly ReadLine[], level: readonly ReadLine[] = []) =>
  sourcesOf(
    {
      groups: [
        readGroup('damage', 'INC', { total: 0, lines }),
        readGroup('levels', 'BASE', { total: 0, lines: level }),
      ],
    },
    { ...about, feeding: [{ group: 'levels', output: 'GemLevel' }] },
  );

const told = (source: ReadSource) => {
  const [found] = sourcesWith([readLine(10, 'Damage', { source })]);
  const { name, where, change, asked, noChange } = found?.source ?? {};
  return { called: `${name ?? ''} (${where ?? ''})`, change, asked, noChange };
};

type Kind = ReadSource['kind'];
type Case = readonly [
  what: string,
  source: ReadSource,
  called: string,
  change: unknown,
  asked: unknown,
];

const TAKEN: readonly Case[] = [
  [
    'an item in several slots',
    fromItem('Split Personality, Crimson Jewel', 'Jewel 1', 'Jewel 2'),
    'Split Personality, Crimson Jewel (Jewel 1, Jewel 2)',
    ...([
      [
        { kind: 'empty', slot: 'Jewel 1' },
        { kind: 'empty', slot: 'Jewel 2' },
      ],
      [
        { kind: 'empty', slot: 'Jewel 1' },
        { kind: 'empty', slot: 'Jewel 2' },
      ],
    ] as const),
  ],
  [
    'a magic charm, with the words around its base',
    fromItem("Investigator's Thawing Charm of Heat", 'Charm 1'),
    "Investigator's Thawing Charm of Heat (Charm 1)",
    [{ kind: 'flask', slot: 'Charm 1', on: 'off' }],
    [{ kind: 'flask', slot: 'Charm 1', on: false }],
  ],
  [
    'an allocated passive',
    fromPassive(4, 'Deep Well'),
    'Deep Well (passive 4)',
    [{ kind: 'passive', act: 'remove', passive: 4 }],
    [{ kind: 'passive', remove: 4 }],
  ],
  [
    'an anointed passive',
    given(2),
    'Heatproofing (anoint of Amulet, passive 77)',
    [{ kind: 'anoint', slot: 'Amulet', line: 2, notable: 'none' }],
    [{ kind: 'anoint', slot: 'Amulet', line: 2, notable: null }],
  ],
  [
    'a passive a jewel gives',
    given(null),
    'Heatproofing (given by the item in Jewel 1, passive 77)',
    [{ kind: 'empty', slot: 'Jewel 1' }],
    [{ kind: 'empty', slot: 'Jewel 1' }],
  ],
  [
    'a support',
    gemAt(1, 2, 'FireMasteryPlayer'),
    'Fire Mastery (gem group of Flameblast)',
    [{ kind: 'gem', act: 'remove', group: 1, place: 2, gem: 'GemFireMasteryPlayer' }],
    [{ kind: 'gem', skill: 'Flameblast', remove: 'Fire Mastery' }],
  ],
  [
    'a gem an item grants',
    gemAt(2, 1, 'PurityPlayer'),
    'Purity of Fire (gem group of Purity of Fire)',
    [{ kind: 'empty', slot: 'Weapon 1' }],
    [{ kind: 'empty', slot: 'Weapon 1' }],
  ],
  [
    'a config option that is on',
    { kind: 'option', option: 'conditionLowLife' },
    'Are you on Low Life? (config option conditionLowLife)',
    [{ kind: 'config', option: 'conditionLowLife', value: false }],
    [{ kind: 'config', option: 'conditionLowLife', value: false }],
  ],
  [
    'a config option with a number',
    { kind: 'option', option: 'multiplierRage' },
    'Rage = 30 (config option multiplierRage)',
    [{ kind: 'config', option: 'multiplierRage', value: 0 }],
    [{ kind: 'config', option: 'multiplierRage', value: 0 }],
  ],
  [
    'a typed modifier',
    { kind: 'typed', title: 'From the guide' },
    'Typed modifiers "From the guide" (typed into the config by hand)',
    [{ kind: 'custom-mods', act: 'remove', title: 'From the guide' }],
    [{ kind: 'custom-mods', title: 'From the guide', text: null }],
  ],
] as const;

const STAYS: readonly (readonly [string, ReadSource, string, RegExp])[] = [
  ['an item in no slot', fromItem('Old Ring'), 'Old Ring (in no slot)', /no slot/u],
  ['the start of the class', fromPassive(5, 'WITCH'), 'WITCH (passive 5)', /start of the class/u],
  [
    'the main skill',
    gemAt(1, 1, 'FlameblastPlayer'),
    'Flameblast (gem group of Flameblast)',
    /main skill itself/u,
  ],
  [
    'an effect without a gem',
    { kind: 'gem', effect: 'X', name: 'Ice Crash', placed: null },
    'Ice Crash (no gem of this build)',
    /no gem of this build/u,
  ],
  [
    'an option at the default of PoB',
    { kind: 'option', option: 'enemyIsBoss' },
    'Is the enemy a Boss? = Pinnacle (config option enemyIsBoss)',
    /at the default/u,
  ],
  [
    'a modifier of the config alone',
    { kind: 'option', option: null },
    'A modifier of the config (no option holds it)',
    /no option of the config/u,
  ],
  ['a quest', { kind: 'quest', place: 'Act 1' }, 'Act 1 (a quest)', /reward of a quest/u],
  [
    'the base',
    { kind: 'character', of: 'Base' },
    "The character's own base (its level and class)",
    /the character's own/u,
  ],
  [
    'an attribute',
    { kind: 'character', of: 'Strength' },
    'Strength (an attribute of the character)',
    /ask `why` for that/u,
  ],
  [
    'a buff by name',
    { kind: 'effect', name: '^x8080FFOnslaught' },
    'Onslaught (a buff or an ailment)',
    /does not say what gives it/u,
  ],
  [
    'a modifier with no source',
    { kind: 'unnamed' },
    'A modifier with no source (Path of Building names none)',
    /names no source/u,
  ],
] as const;

describe('a source', () => {
  it("has a person's name and its change or the reason there is none, one case per kind", () => {
    for (const [what, source, called, change, asked] of TAKEN) {
      expect(told(source), what).toEqual({ called, change, asked, noChange: null });
    }
    for (const [what, source, called, why] of STAYS) {
      const found = told(source);
      expect(found, what).toMatchObject({ called, change: null, asked: null });
      expect(found.noChange, what).toMatch(why);
    }
    const kinds = [...TAKEN, ...STAYS].map(([, { kind }]): Kind => kind);
    expect(new Set(kinds).size).toBe(9);
  });

  it('names the group of a gem by its id where two groups share a skill', () => {
    const twice = { ...facts, skillGroups: [FLAMEBLAST, { ...FLAMEBLAST, position: 2 }] };
    const lines = [readLine(10, 'Damage', { source: gemAt(2, 2, 'FireMasteryPlayer') })];
    const groups = [readGroup('damage', 'INC', { total: 10, lines })];
    expect(sourcesOf({ groups }, { ...about, facts: twice })[0]?.source).toMatchObject({
      where: 'gem group of Flameblast, group 2',
      asked: [{ kind: 'gem', skill: '#2.1', remove: 'Fire Mastery' }],
    });
  });

  it('carries a change in the form the commands take', () => {
    for (const [what, source] of TAKEN) {
      for (const change of told(source).asked ?? []) {
        // The schema's own words for an input: what it answers is the same change.
        expect(ChangeSchema.safeParse(change), what).toEqual({ success: true, data: change });
      }
    }
  });

  it('is one thing with all its lines, each the object of the reading', () => {
    const source = fromItem('Doom Loop, Gold Ring', 'Ring 1');
    const [small, big] = [readLine(5, 'Damage', { source }), readLine(40, 'Damage', { source })];
    const level = readLine(1, 'GemLevel', { source });
    const other = readLine(20, 'Damage', { source: fromPassive(4, 'Deep Well') });
    const found = sourcesWith([small, other, big], [level, level]);
    expect(found.map(({ source: { name } }) => name)).toEqual([
      'Deep Well',
      'Doom Loop, Gold Ring',
    ]);
    expect(found[1]?.source.lines.map(({ kind, value }) => [kind, value])).toEqual([
      ...[['increased', 40] as const, ['increased', 5] as const],
      ...[['flat', 1] as const, ['flat', 1] as const],
    ]);
    expect(found[1]?.source.feeds).toEqual([{ output: 'GemLevel', amount: 2 }]);
    expect(found[1]?.read[0]).toBe(big);
    expect(found[0]?.source.feeds).toEqual([]);
  });

  it('stands in the same place whatever order PoB walks its lines in', () => {
    const lines = [...TAKEN, ...STAYS].map(([, source]) => readLine(10, 'Damage', { source }));
    const names = (some: readonly ReadLine[]) => sourcesWith(some).map(({ source }) => source);
    expect(names(lines.toReversed())).toEqual(names(lines));
  });
});

const idle = (reason: OffLine['reason'], modifier = 'Damage'): OffLine => ({
  ...{ modifier, reason },
  source: {
    ...{ kind: 'item', name: 'Doom Loop, Gold Ring', slots: ['Ring 1'] },
    lines: ['25% increased Damage while on Low Life'],
  },
});
const offWith = (off: readonly OffLine[], lines: readonly ReadLine[] = []) =>
  offLines(
    {
      groups: [
        { ...readGroup('main', 'INC', { total: 0, lines }), off },
        { ...readGroup('off hand', 'INC', { total: 0 }), off },
      ],
    },
    about,
  );

describe('a line that gives nothing now', () => {
  it('is named with its condition or the skills it counts for', () => {
    expect(
      offWith([
        idle({ code: 'condition-off', condition: 'Low Life' }),
        {
          ...idle({ code: 'other-skills', types: ['Attack', 'RangedAttack'] }, 'AttackDamage'),
          source: fromPassive(77, 'Elsewhere'),
        },
      ]),
    ).toEqual([
      {
        of: 'Doom Loop, Gold Ring (Ring 1)',
        line: '25% increased Damage while on Low Life',
        reason: 'it counts only under a condition that is not met: Low Life',
        code: 'condition-off',
      },
      {
        of: 'Elsewhere (passive 77)',
        line: 'Attack Damage',
        reason: 'it counts for other skills or hits: Attack, Ranged Attack',
        code: 'other-skills',
      },
    ]);
  });

  it('is not told when it counts in another group of the formula', () => {
    const off = idle({ code: 'other-skills', types: ['Critical'] });
    const counted = readLine(25, 'Damage', { source: off.source });
    expect(offWith([off], [counted])).toEqual([]);
    expect(offWith([off])).toHaveLength(1);
  });
});
