// @layer unit. What a state holds in words, and when a new skill would not follow the others to their weapon set.
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { HIS_FACTS, NO_GEAR_FACTS } from '../engine/squire-facts.testkit.ts';
import { heldRows } from './standing.ts';

const factsOf = (mainOn: 1 | 2): BuildFacts => ({
  ...corpusState('p2-flameblast').facts,
  mainSkill: mainSkill('Spark', { weaponSet: mainOn }),
  config: {
    ...{ defaults: ['enemyIsBoss'], placeholder: new Map(), read: [] },
    input: new Map<string, string | number | boolean>([
      ['enemyIsBoss', 'Pinnacle'],
      ['enemyLevel', 79],
      ['bannerPlanted', true],
    ]),
    customMods: [
      { title: 'a', text: '10% more Damage', enabled: true },
      { title: 'b', text: 'nothing', enabled: false },
    ],
  },
  flasks: [
    { slot: 'Charm 1', kind: 'charm', name: 'Stone', on: true },
    { slot: 'Charm 2', kind: 'charm', name: 'Ruby', on: false },
  ],
});

const rows = (used: 1 | 2, mainOn: 1 | 2): readonly string[] =>
  heldRows({
    facts: factsOf(mainOn),
    xml: `<PathOfBuilding2><Items weaponSet="${String(used)}"/></PathOfBuilding2>`,
  });

describe('the rows of a state', () => {
  it('name what was chosen and leave out what stands at its default or is off', () => {
    expect(rows(2, 2)).toEqual([
      'Main skill: Spark, on weapon set 2',
      'Config: enemyLevel = 79, bannerPlanted = yes',
      'Custom modifiers: 10% more Damage',
      'Flasks and charms on: Stone',
    ]);
  });

  it('name the skill the Squire is measured with, where he has one', () => {
    const of = (squire: BuildFacts['squire'] & object): readonly string[] =>
      heldRows({ facts: { ...factsOf(1), squire }, xml: '<PathOfBuilding2/>' });
    expect(of(HIS_FACTS)[1]).toBe("The Squire's skill: Sunder");
    expect(of(NO_GEAR_FACTS)[1]).toMatch(/^Config: /u);
  });

  it('say when the main skill was put on the set that is not in use', () => {
    expect(rows(1, 2).at(-1)).toBe(
      'Weapon set 1 is in use and the main skill was put on set 2 by itself, so a new skill of the character does not follow it there. To have it follow, make this `change` of the build and set the state of the new one: {"kind":"weapon-sets","skill":"all","sets":[2]} puts every skill that can run there on set 2',
    );
    expect(rows(1, 1)).toHaveLength(4);
  });
});
