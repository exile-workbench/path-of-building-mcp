// @layer unit. S40 R16a: the Squire's rows of the basis: which conditions are assumed, which are off, what an estimate and a missing set say.
import { describe, expect, it } from 'vitest';
import { assumptionsOf } from '../config/sources.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { corpusState } from './answers.testkit.ts';
import { squireBasis, squireBasisRows } from './squire.ts';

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
const geared = { itemSetId: 2, itemSet: 'sq', skill: 'Sunder', disabled: null, read: [] } as const;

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

  it('says why he cannot use the skill', () => {
    const [first] = rowsOf(
      factsWith({ ...geared, disabled: 'Main Hand weapon is not usable' }, []),
    );
    expect(first).toContain('Sunder, which he cannot use: Main Hand weapon is not usable');
  });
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
