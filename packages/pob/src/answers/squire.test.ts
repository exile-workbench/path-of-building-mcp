// @layer unit. The Squire's rows of the basis: which conditions are assumed, which are off, what an estimate and a missing set say.
import { describe, expect, it } from 'vitest';
import { assumptionsOf } from '../config/sources.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import { HIS_FACTS as geared } from '../engine/squire-facts.testkit.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { corpusState } from './answers.testkit.ts';
import { hisSkillRows, squireBasis, squireBasisRows } from './squire.ts';

const READ = ['linkedToMinion', 'squireSkillsUsed'] as const;

const factsWith = (
  squire: SquireFacts,
  input: readonly (readonly [string, PobValue])[],
  skillsInHim?: number,
): BuildFacts => {
  const { facts } = corpusState('p2-made-two-sets');
  const placeholder = new Map(
    skillsInHim === undefined ? [] : [['squireSkillsUsed', skillsInHim] as const],
  );
  const config = { ...facts.config, input: new Map(input), placeholder, read: READ };
  return { ...facts, squire, config };
};

const rowsOf = (facts: BuildFacts): readonly string[] => squireBasisRows(squireBasis(facts).squire);

// PoB counts a skill his weapon cannot use, and leaves out a gem that is off or that he does not take.
const EVERY = 'every different skill it takes for him, also one his weapon cannot use';

describe('the conditions of the Squire', () => {
  it('names one that is off, with what it costs, and never one the build does not read', () => {
    const rows = rowsOf(
      factsWith(geared, [
        ['squireSkillsUsed', 3],
        ['bannerPlanted', true],
      ]),
    );
    expect(rows).toContain(
      'Conditions assumed for the Squire by the config: different skills used in the past 8 seconds (squireSkillsUsed = 3)',
    );
    expect(rows).toContain(
      'Off for the Squire, what hangs on them gives nothing: a link of the player is on him (linkedToMinion)',
    );
    expect(rows.join('\n')).not.toContain('banner');
  });

  // PoB takes a count of 0 in the config as one that is not set.
  it.each([
    { given: 'not set, three in him', input: [], inHim: 3, words: `= 3, ${EVERY}` },
    {
      given: 'set to 0, one in him',
      input: [['squireSkillsUsed', 0]],
      inHim: 1,
      words: `= 1, ${EVERY}`,
    },
    {
      given: 'not set, none in him',
      input: [],
      inHim: 0,
      words: '= 0, it takes no skill for him',
    },
  ] as const)('says what PoB assumes of the skills he used: $given', ({ input, inHim, words }) => {
    const rows = rowsOf(factsWith(geared, input, inHim));
    expect(rows).toContain(
      `Assumed for the Squire by Path of Building: different skills used in the past 8 seconds ${words} (squireSkillsUsed is not set, or 0)`,
    );
    expect(rows).toContain('Conditions assumed for the Squire by the config: none');
    expect(rows).toContain(
      'Off for the Squire, what hangs on them gives nothing: a link of the player is on him (linkedToMinion)',
    );
  });

  it('names the set number of used skills and not the one PoB would assume', () => {
    const rows = rowsOf(factsWith(geared, [['squireSkillsUsed', 1]], 3));
    expect(rows).toContain(
      'Conditions assumed for the Squire by the config: different skills used in the past 8 seconds (squireSkillsUsed = 1)',
    );
    expect(rows.join('\n')).not.toContain('Assumed for the Squire by Path of Building');
  });

  // His numbers hang on options the build's main skill does not read.
  it('names what only his own pass reads: on by default, off, and a count that is not set never off', () => {
    const read = [
      ...['minionsConditionFullLife', 'playerInSquirePresence'],
      ...['squireNotDamagedRecently', 'whirlingAssaultHits'],
      ...['squireLowMana', 'minionsConditionLowLife'],
    ];
    const rows = rowsOf(factsWith({ ...geared, read }, [['playerInSquirePresence', true]]));
    expect(rows).toContain(
      "Conditions assumed for the Squire by the config: the player stands in his Presence, where the 'Allies in your Presence' lines of his gear count for the player, likely, not proven in the game (playerInSquirePresence)",
    );
    expect(rows).toContain(
      'Off for the Squire, what hangs on them gives nothing: a link of the player is on him (linkedToMinion); he is on full life (minionsConditionFullLife); he is on low life (minionsConditionLowLife); he is on low mana, though he has none: that he is not is likely, not proven in the game (squireLowMana); no damage taken for 8 seconds, without which he does not regenerate his 20% of life a second, likely, not proven in the game (squireNotDamagedRecently)',
    );
    expect(rows.join('\n')).not.toContain('whirlingAssaultHits');
  });

  it('gives no estimate of the hits the config sets', () => {
    const his = { ...geared, skill: 'Whirling Assault', read: ['whirlingAssaultHits'] };
    const rows = rowsOf(factsWith(his, [['whirlingAssaultHits', 5]]));
    expect(rows).toContain(
      'Conditions assumed for the Squire by the config: hits of one Whirling Assault on one target (whirlingAssaultHits = 5)',
    );
    expect(rows.join('\n')).not.toContain('Rough for the Squire');
  });

  it('calls nothing rough but the estimate of the one skill it is of', () => {
    const estimate = '9 hits on a target';
    const plain = rowsOf(factsWith(geared, [])).join('\n');
    expect(plain).not.toContain(estimate);
    expect(plain).not.toContain('Rough for the Squire');
    const whirling = factsWith({ ...geared, skill: 'Whirling Assault' }, []);
    expect(rowsOf(whirling)).toContain(
      'Rough for the Squire: one Whirling Assault is counted at 9 hits on a target that stays in reach, at 8 when the use takes less than 1.7 seconds. The two counts are read out of the game, the limit of 1.7 seconds is likely, and a target that starts out of reach takes fewer: whirlingAssaultHits sets them',
    );
  });

  it('tells the Rage he can have, and that the enemy is not Parried', () => {
    const his = {
      ...geared,
      rage: { now: 0, most: 30 },
      read: ['parryActive', 'multiplierMinionRage'],
    };
    const off = rowsOf(factsWith(his, []));
    expect(off).toContain(
      'Off for the Squire, what hangs on them gives nothing: a link of the player is on him (linkedToMinion); the enemy is Parried (parryActive); rage 0 of 30 (multiplierMinionRage)',
    );
    expect(off.join('\n')).not.toContain('Parry of Greentusk');
    const input = [
      ['parryActive', true],
      ['multiplierMinionRage', 50],
    ] as const;
    expect(rowsOf(factsWith({ ...his, rage: { now: 30, most: 30 } }, input))).toContain(
      'Conditions assumed for the Squire by the config: the enemy is Parried (parryActive); rage 30 of 30 (multiplierMinionRage)',
    );
  });

  it('says of the spirits and of Soul Eater that they are not counted until the config sets them', () => {
    const his = { ...geared, read: ['ancestralSpiritHits', 'squireSoulEater'] };
    expect(rowsOf(factsWith(geared, []))).toContain(
      "Not counted for the Squire: charges his gear shares ('Share Charges with Allies in your Presence'); powers taken from killed rare monsters; conditions of his own: he takes the player's config; Parry of Greentusk; Molten Shower",
    );
    const silent = rowsOf(factsWith(his, [['squireSoulEater', 0]]));
    expect(silent).toContain(
      'Off for the Squire, what hangs on them gives nothing: a link of the player is on him (linkedToMinion); ancestral spirits of Ancestral Call that hit the main target: not counted (ancestralSpiritHits); stacks of his Soul Eater: not counted (squireSoulEater)',
    );
    expect(silent).toContain(
      "Not counted for the Squire: charges his gear shares ('Share Charges with Allies in your Presence'); powers taken from killed rare monsters; conditions of his own: he takes the player's config; the 2% less damage monsters take for each Soul of his Soul Eater; extra or boosted Tempest Bells of Ancestral Call; Parry of Greentusk; Molten Shower",
    );
    const input = [
      ['ancestralSpiritHits', 2],
      ['squireSoulEater', 20],
    ] as const;
    expect(rowsOf(factsWith(his, input))).toContain(
      'Conditions assumed for the Squire by the config: ancestral spirits of Ancestral Call that hit the main target (ancestralSpiritHits = 2); stacks of his Soul Eater (squireSoulEater = 20)',
    );
  });

  it('warns of a skill with no damage beside one that has some, with the change that takes that one', () => {
    const his = {
      ...{ ...geared, skill: 'Tempest Bell' },
      stronger: { skill: 'Whirling Assault', damage: 89_336.87 },
    };
    expect(rowsOf(factsWith(his, []))).toContain(
      'WARNING: the Squire deals no damage with Tempest Bell as Path of Building counts it, and 89,337 per second with his Whirling Assault. `change` with {"kind":"skill-choices","skill":"Summon Squire","minion_skill":"Whirling Assault"} measures him with that one',
    );
    expect(rowsOf(factsWith(geared, [])).join('\n')).not.toContain('WARNING');
  });

  it('says why he cannot use the skill', () => {
    const [first] = rowsOf(
      factsWith({ ...geared, disabled: 'Main Hand weapon is not usable' }, []),
    );
    expect(first).toContain('Sunder, which he cannot use: Main Hand weapon is not usable');
  });
});

describe('what his items ask for', () => {
  const LEVEL_AND_ATTRIBUTES =
    "The Squire is level 67 and has Strength 610 (gem 96, gems in it 50, gear 17, else 447), Dexterity 88 (gem 48, gems in it 25, gear 15), Intelligence 96 (gem 96). His items are judged by these, never by the character's own. gem = the level and quality of Summon Squire, else = increases, and what a passive of the character shares with him";

  it('stands beside his own level and attributes, each with where it comes from', () => {
    const rows = rowsOf(factsWith(geared, []));
    expect(rows).toContain(LEVEL_AND_ATTRIBUTES);
    expect(rows.join('\n')).not.toContain('what his items ask for');
    expect(rows.join('\n')).not.toContain('cannot wear');
  });

  it('is named with what he has where he does not meet it', () => {
    const unmet = [
      { slot: 'Squire Weapon 1', what: 'level', need: 78, have: 67 },
      { slot: 'Squire Weapon 1', what: 'dex', need: 127, have: 88 },
    ] as const;
    const staff = itemWithLines('Squire Weapon 1', []);
    const facts = { ...factsWith({ ...geared, unmet }, []), items: [staff] };
    expect(rowsOf(facts)).toContain(
      `The Squire cannot wear now, though the numbers count it: ${staff.base} (Squire Weapon 1) asks for level 78, he has 67; ${staff.base} (Squire Weapon 1) asks for Dexterity 127, he has 88`,
    );
  });

  it('is not known where Path of Building gave no attributes of his', () => {
    const rows = rowsOf(factsWith({ ...geared, level: null, attributes: null }, []));
    expect(rows).toContain(
      'Not known: whether the Squire meets what his items ask for, Path of Building gave no level and no attributes of his',
    );
  });
});

it('a load that chose his skill says which, what the others deal and how to take another', () => {
  const others = [{ skill: 'Tempest Bell', damage: 0 }];
  expect(hisSkillRows({ skill: 'Whirling Assault', damage: 89_336.87, others })).toEqual([
    'The Squire\'s skill: this load does not say which of his skills is the main one, so the one with the most damage per second is measured, Whirling Assault (89,337). The others: Tempest Bell (0). `change` with {"kind":"skill-choices","skill":"Summon Squire","minion_skill":"Tempest Bell"} measures him with another',
  ]);
  expect(hisSkillRows(undefined)).toEqual([]);
});

it('a build without him has no row and no key of his', () => {
  expect(squireBasis(corpusState('p2-made-two-sets').facts)).toEqual({});
  expect(squireBasisRows(undefined)).toEqual([]);
});

it.each([
  ['Ring 1', 1],
  ['Squire Gloves', 0],
])("a line in %s is the source of %i of the character's assumptions", (slot, count) => {
  const facts = factsWith(geared, [['usePowerCharges', true]]);
  const items = [itemWithLines(slot, ['Gain a Power Charge on Critical Hit'])];
  const option = {
    ...{ name: 'usePowerCharges', label: 'Power', section: 'Combat' },
    type: 'check',
    choices: [],
    ...{ defaultValue: null, defaultPlaceholder: null },
  } as const;
  const found = assumptionsOf(
    'poe2',
    { ...facts, passives: { ...facts.passives, allocated: [] }, skillGroups: [], items },
    [option],
  );
  const power = found.find(
    ({ subject }) => subject.kind === 'config' && subject.option === 'usePowerCharges',
  );
  expect(power?.sources).toHaveLength(count);
});
