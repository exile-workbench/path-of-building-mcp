// The level of the main skill of PoE1: `output.GemLevel` of `calcs.perform` (`vendor/pob1/src/Modules/CalcPerform.lua`) from the lines `calcs.buildActiveSkillModList` writes for it (`vendor/pob1/src/Modules/CalcActiveSkill.lua`).
import type { FormulaTable } from '../table.ts';
import { ofSkill } from './passes.ts';
import { constant, formula, group, lines } from './terms.ts';
import type { DraftFeed } from './terms.ts';

const LEVELS = [
  { name: 'GemLevel', label: 'level of the gem' },
  { name: 'GemItemLevel', label: 'levels from the item it is socketed in' },
  { name: 'GemGlobalLevel', label: 'levels from items and passives' },
  { name: 'GemSupportLevel', label: 'levels from its supports' },
] as const;

const levelGroups = (): readonly DraftFeed['group'][] =>
  LEVELS.map(({ name, label }) =>
    group(ofSkill('character'), label, { type: 'BASE', names: [name] }),
  );

/** The level stands in no term of a damage: it makes the skill's own one. A minion grows with it too. */
export const levelFeeds = (): readonly DraftFeed[] =>
  levelGroups().map((each) => ({ group: each, output: 'GemLevel' }));

// A level above the last one PoB knows is another case (`calcLib.validateGemLevel`): the number differs there and is listed.
export const gemLevelFormulas = (): FormulaTable => [
  formula(
    ['GemLevel'],
    [
      {
        ...{ id: 'level', output: 'GemLevel', label: 'Level of the main skill', joined: 'sum' },
        terms: levelGroups().map((each) => lines(each)),
        least: constant('the least level', 1),
      },
    ],
  ),
];
