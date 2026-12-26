// @layer unit
// The basis block: mixed stages, assumptions with no source, and no numbers without it.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { BuildFacts } from '../engine/protocol.ts';
import { buildOf, corpusState, mainSkill, sets } from './answers.testkit.ts';
import { basisOf, basisRows, basisText, mixesStages, withAssumptions } from './basis.ts';
import type { Basis } from './basis.ts';
import { goldenStates, spectreSets } from './golden.testkit.ts';
import { headlineOf, headlineText } from './headline.ts';

const basisWith = (over: Partial<BuildFacts>, id = 'p2-made-two-sets'): Basis => {
  const { game, facts, versions } = corpusState(id);
  return basisOf(buildOf(game), { ...facts, ...over }, versions);
};

const one = sets(1, '');

describe('the basis', () => {
  it('every part of T2 is printed and no answer type holds a number without it', () => {
    const { game, outputs, facts, versions } = corpusState('p2-made-two-sets');
    const build = buildOf(game, { label: 'my bow', source: { kind: 'file', path: 'C:\\b.xml' } });
    const basis = withAssumptions(
      basisOf(
        build,
        {
          ...facts,
          sets: {
            trees: sets(2, 'Early', 'Late'),
            items: sets(2, 'Early', 'Late'),
            skills: one,
            config: one,
          },
          mainSkill: mainSkill('Lightning Arrow', { part: 'Arrow', stages: 3, weaponSet: 2 }),
          config: { ...facts.config, input: new Map([['conditionEnemyShocked', true]]) },
          flasks: [
            { slot: 'Flask 1', kind: 'flask', name: 'Life Flask', on: true },
            { slot: 'Charm 1', kind: 'charm', name: 'Thawing Charm', on: false },
          ],
        },
        versions,
      ),
      { noSource: [{ option: 'conditionFullLife', value: true }], notChecked: [] },
    );
    const text = headlineText({ basis, numbers: headlineOf(game, outputs, facts) });

    expect(basisRows(basis)).toEqual([
      'What these numbers stand on:',
      'Config assumptions with no source found on the character: conditionFullLife',
      'Build: b0123456789ab "my bow", loaded from the file C:\\b.xml',
      'Game: Path of Exile 2',
      'Path of Building: 0.28.1, commit df582e3d0f',
      'Passive tree version: 1_0',
      'Character: level 88 Ranger, Deadeye',
      'Tree: "Late", one of 2',
      'Item set: "Late", one of 2',
      'Skill set: "Default", the only one',
      'Config set: "Default", the only one',
      'Main skill: Lightning Arrow, part "Arrow", counted at 3 stages, on weapon set 2',
      'Flasks and charms counted as on: Life Flask (Flask 1)',
      'Flasks and charms that are off and give nothing: Thawing Charm (Charm 1)',
      'Enemy: level 84, boss preset "Pinnacle"',
      'Enemy states set in the config: conditionEnemyShocked',
    ]);
    expect(text.startsWith(basisText(basis))).toBe(true);
    expectTypeOf(headlineText).parameter(0).toHaveProperty('basis').toEqualTypeOf<Basis>();
  });

  it.each([
    [{ taken: 19, of: 19 }, 'Quest rewards: 19 of the 19 on the tree are taken'],
    [
      { taken: 9, of: 19 },
      'Quest rewards: 9 of the 19 on the tree are taken, the others give nothing here though the character may have them',
    ],
    [
      { taken: 0, of: 0 },
      'Quest rewards: none is counted, this Path of Building has none on the tree 1_0: life, mana, resistances, spirit and charm slots can be too low',
    ],
  ])('says what of the quests the numbers count: %o', (questRewards, told) => {
    const passives = { allocated: [], asked: [], unknown: [], questRewards };
    expect(basisRows(basisWith({ passives }))).toContain(told);
    expect(basisText(basisWith({}))).not.toContain('Quest rewards');
  });

  it('says that the assumptions were not checked until someone did', () => {
    expect(basisText(basisWith({}))).toContain(
      'Config assumptions with no source on the character: not checked, `check-config` does it',
    );
  });

  it('keeps "no source found" and "source not checked" apart, with the values', () => {
    const basis = withAssumptions(basisWith({}), {
      noSource: [],
      notChecked: [
        { option: 'multiplierRage', value: 30 },
        { option: 'useFrenzyCharges', value: true },
      ],
    });

    expect(basisRows(basis).slice(1, 3)).toEqual([
      'Config assumptions with no source found on the character: none',
      'Config assumptions whose source was not checked: multiplierRage = 30; useFrenzyCharges',
    ]);
  });

  it('names the modifiers typed into the config, which no item gives', () => {
    const { config } = corpusState('p2-flameblast').facts;
    const typed = Array.from({ length: 12 }, (_, at) => `+${String(at)} to maximum Life`);
    const customMods = [
      { title: 'a', enabled: true, text: `^1${typed.join('\n\n')}` },
      { title: 'b', enabled: false, text: 'never counted' },
    ];
    const row = basisRows(basisWith({ config: { ...config, customMods } }))[2];

    expect(row).toBe(
      `Modifiers typed into the config by hand, not on the character: ${typed.slice(0, 10).join('; ')}; and 2 more, see \`show\` with part config`,
    );
  });

  it('counts what the enemy is set to, not what the player did to one lately', () => {
    const { config } = corpusState('p2-flameblast').facts;
    const input = new Map<string, string | number | boolean>([
      ['multiplierPoisonOnEnemy', 5],
      ['enemyFireResist', 0],
      ['enemyIsBoss', 'Uber'],
      ['enemyLevel', 85],
      ['conditionEnemyChilled', false],
      ['conditionShockedEnemyRecently', true],
    ]);

    expect(basisRows(basisWith({ config: { ...config, input } })).at(-1)).toBe(
      'Enemy states set in the config: enemyFireResist = 0; multiplierPoisonOnEnemy = 5',
    );
  });

  it('calls an enemy state set only when the build holds it, the default of PoB is named as that', () => {
    const { config } = corpusState('p2-flameblast').facts;
    const input = new Map<string, string | number | boolean>([
      ['enemySizePreset', 'Medium'],
      ['conditionEnemyShocked', true],
    ]);
    const own = { ...config, input, defaults: ['enemySizePreset'] };

    expect(basisRows(basisWith({ config: own })).slice(-2)).toEqual([
      'Enemy states set in the config: conditionEnemyShocked',
      'Enemy states at the default of Path of Building, not set in the build: enemySizePreset = Medium',
    ]);
  });

  it.each([
    [
      {
        by: 'Cast On Critical Strike',
        counted: 'triggered',
        note: "Cast On Critical Strike's Trigger: Cyclone",
      },
      'Main skill: Ice Spear, triggered by Cast On Critical Strike, not cast by hand ("Cast On Critical Strike\'s Trigger: Cyclone")\n',
    ],
    [
      {
        by: 'Cast on Critical',
        counted: 'self-cast',
        note: 'No Cast on Critical Triggering Skill Found',
      },
      'Main skill: Ice Spear, triggered by Cast on Critical, but Path of Building counts it as cast by hand ("No Cast on Critical Triggering Skill Found")\n',
    ],
    [
      { by: null, counted: 'not said', note: null },
      'Main skill: Ice Spear, triggered by something Path of Building does not name, and it does not say how it counts the rate\n',
    ],
  ] as const)('names the trigger of the main skill: %j', (trigger, row) => {
    expect(
      basisText(basisWith({ mainSkill: mainSkill('Ice Spear', { trigger }) }, 'p1-vortex')),
    ).toContain(row);
  });

  it('says that no skill is set and that the build holds no flask', () => {
    const text = basisText(basisWith({ mainSkill: null, flasks: [] }));

    expect(text).toContain('Main skill: none is set in this build');
    expect(text).toContain('Flasks and charms: the build holds none');
  });

  it('names the skills that stand on the other weapon set, with the change that puts them together, and is silent when none does', () => {
    const skill = mainSkill('Summon Squire', { weaponSet: 2 });
    const rows = (over: Partial<BuildFacts>): readonly string[] =>
      basisRows(basisWith({ mainSkill: skill, ...over })).filter((row) =>
        row.startsWith('Skills on the other weapon set'),
      );

    expect(rows({ otherSetSkills: ['Despair', 'Dread Banner'] })).toEqual([
      'Skills on the other weapon set, counted without what set 2 gives them, and what they reserve is not counted unless they reserve on every set: Despair, Dread Banner. {"kind":"weapon-sets","skill":"all","sets":[2]} puts every skill that can run there on set 2',
    ]);
    expect(rows({})).toEqual([]);
    // `change` takes sets 1 and 2 alone.
    const third = mainSkill('Summon Squire', { weaponSet: 3 });
    expect(rows({ mainSkill: third, otherSetSkills: ['Despair'] })).toEqual([
      expect.stringMatching(/ on every set: Despair$/u),
    ]);
  });

  it('names no weapon set on a PoE1 build', () => {
    expect(basisText(basisWith({}, 'p1-vortex'))).toContain('Main skill: Vortex\n');
  });
});

describe('mixed stages', () => {
  const titles = ['Early', 'Late'] as const;

  it('are told first', () => {
    const items = sets(1, ...titles);
    const trees = sets(2, ...titles);
    const basis = basisWith({ sets: { trees, items, skills: one, config: one } });

    expect(basisRows(basis)[1]).toBe(
      'WARNING: the active tree, items, skills and config are not one stage, the numbers mix stages',
    );
  });

  it.each<[string, BuildFacts['sets'], boolean]>([
    ['one set in each list', { trees: one, items: one, skills: one, config: one }, false],
    ['the same link mark under other titles', spectreSets(2), false],
    ['another link mark', spectreSets(1), true],
    [
      'the same title, one list with a single set',
      { trees: sets(2, ...titles), items: sets(2, ...titles), skills: one, config: one },
      false,
    ],
    [
      'two links that no single mark joins',
      {
        trees: sets(1, 'T {1,2}'),
        items: sets(1, 'I {1}', 'x'),
        skills: sets(1, 'S {2}', 'x'),
        config: one,
      },
      true,
    ],
  ])('%s', (_, given, mixes) => {
    expect(mixesStages(given)).toBe(mixes);
  });

  it('is said of none of the golden builds', () => {
    const states = Object.values(goldenStates());

    expect(states.map(({ facts }) => mixesStages(facts.sets))).toEqual(states.map(() => false));
  });
});
