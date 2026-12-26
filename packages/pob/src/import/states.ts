// The states an import cannot carry: what PoB put in their place for this character, one line each, in both games.
import type { Game } from '@exile-workbench/contracts';
import { plainText } from '../answers/value.ts';
import { allSkillsTo } from '../changes/build-words.ts';
import { listOf } from '../commands/words.ts';
import type { BuildFacts, Imported, SkillGroup } from '../engine/protocol.ts';
import type { Prepared } from './prepare.ts';

const listed = (names: readonly string[]): string => listOf([...new Set(names)].map(plainText));

/** GGG's own API names them, its site does not (`vendor/pob1/src/Classes/ImportTab.lua:839-842`). */
const CHOICES = [
  { key: 'bandit_choice', name: 'bandit' },
  { key: 'pantheon_major', name: 'major pantheon' },
  { key: 'pantheon_minor', name: 'minor pantheon' },
] as const;

const choicesText = (passives: Readonly<Record<string, unknown>>): string => {
  const isHeld = ({ key }: (typeof CHOICES)[number]): boolean => typeof passives[key] === 'string';
  const held = CHOICES.filter(isHeld).map(({ name }) => name);
  const unknown = CHOICES.filter((each) => !isHeld(each)).map(({ name }) => name);
  return [
    ...(held.length === 0 ? [] : [`read from the JSON: ${held.join(', ')}`]),
    ...(unknown.length === 0
      ? []
      : [`not known, the JSON does not name them, so PoB counts none: ${unknown.join(', ')}`]),
  ].join('; ');
};

const PENALTY = 'resistancePenalty';
// PoB's own default where the option is not set (`vendor/pob2/src/Modules/CalcSetup.lua:988-990`).
const ENDGAME_PENALTY = -60;

/** 17.12.2026: a level 44 character in act 4 came in at -60, so the value is said, never only that it is a guess. */
const cameText = (game: Game, { input, placeholder }: BuildFacts['config']): string => {
  const penalty = input.get(PENALTY) ?? placeholder.get(PENALTY) ?? ENDGAME_PENALTY;
  const by =
    game === 'poe2'
      ? 'by the level of the area he is in, not by his own, and other in a hideout'
      : 'by the act he is in';
  return `Config: the level came with it, the resistance penalty is an estimate by his level and his points, ${String(penalty)}%: it is 0 to -60 ${by}, \`${PENALTY}\` sets it`;
};

/** All that PoB still reads of `quest_stats` (`vendor/pob2/src/Classes/ImportTab.lua:913-937`). */
const BOSS_FACES = /broken boss faces/iu;

const questText = (stats: readonly string[], { questRewards }: BuildFacts['passives']): string => {
  const taken = questRewards?.taken ?? 0;
  const unread = stats.filter((line) => !BOSS_FACES.test(line));
  return [
    taken === 0
      ? 'no quest reward stands among his passives, so none is counted'
      : `${String(taken)} quest rewards came with his passives`,
    ...(unread.length === 0
      ? []
      : [`rewards the JSON names as text alone, which PoB does not count: ${listed(unread)}`]),
  ].join('; ');
};

const configRow = (
  { game, character }: Prepared,
  { enemy, config, passives }: BuildFacts,
): string => {
  const CAME = cameText(game, config);
  const boss = `all else stands at PoB's default, the enemy at the preset "${plainText(enemy.boss)}" too`;
  if (game === 'poe1') {
    return `${CAME}; ${choicesText(character.passives)}; ${boss}`;
  }
  return `${CAME}; ${questText(character.passives.quest_stats, passives)}; ${boss}`;
};

const flaskRow = ({ flasks }: BuildFacts): string => {
  const off = flasks.filter(({ on }) => !on).map(({ name }) => name);
  return off.length === 0
    ? 'Flasks and charms: none is worn that is off'
    : `Flasks and charms: all off, they give nothing: ${listed(off)}`;
};

const mainSkillRow = ({ mainSkill }: BuildFacts): string =>
  mainSkill === null
    ? 'Main skill: none is set, the character has no skill PoB can use'
    : `Main skill: PoB took the group with the most gems, ${plainText(mainSkill.name)}`;

const runsInBoth = ({ weaponSets, skills }: SkillGroup): boolean =>
  weaponSets !== null && weaponSets.length > 1 && skills.length > 0;

/** What the states are read from. */
type Read = Pick<Imported, 'facts' | 'unusable'>;

/** The main hand of each set: a shield or a quiver alone is no weapon to fight with. */
const HANDS = ['Weapon 1', 'Weapon 1 Swap'] as const;

/** He can fight with either, and the JSON does not say with which. */
const setOfNumbers = ({ mainSkill, items }: BuildFacts): string => {
  const set = mainSkill?.weaponSet ?? null;
  const inBoth = HANDS.every((hand) => items.some(({ slot }) => slot === hand));
  if (set === null || !inBoth) {
    return '';
  }
  const other = set === 1 ? 2 : 1;
  return `. Both sets hold a weapon, and the numbers are of set ${String(set)}: if he fights with the other one, make a \`change\`: ${allSkillsTo(other)}`;
};

const weaponSetRow = ({ game }: Prepared, { facts, unusable }: Read): string => {
  if (game === 'poe1') {
    return 'Weapon set of a skill: Path of Exile 1 has none';
  }
  // PoB leaves both sets to a skill that can run in neither.
  const both = facts.skillGroups.filter(runsInBoth).flatMap(({ position, skills }) =>
    // PoB gives the skill of some effects no name.
    skills.filter(
      (name) => name !== '' && !unusable.some((o) => o.group === position && o.skill === name),
    ),
  );
  const open =
    both.length === 0
      ? 'none was left open, no skill can run in both'
      : `which one he chose is not known. These can run in both: ${listed(both)}`;
  return `Weapon set of a skill: ${open}${setOfNumbers(facts)}`;
};

const partRow = ({ game }: Prepared, { mainSkill, skillGroups }: BuildFacts): string => {
  const { part = null, stages = null, minion = null } = mainSkill ?? {};
  const taken = [
    ...(part === null ? [] : [`part "${plainText(part)}"`]),
    ...(stages === null ? [] : [`${String(stages)} stages`]),
    ...(minion === null ? [] : [`minion ${plainText(minion)}`]),
  ];
  const vaal =
    game === 'poe2'
      ? []
      : skillGroups
          .flatMap(({ gems }) => gems)
          .filter(({ name, support }) => !support && name.startsWith('Vaal '))
          .map(({ name }) => name);
  const forMain = taken.length === 0 ? '' : `, for the main skill ${taken.join(', ')}`;
  return [
    `Part, stage, minion: PoB's first of each${forMain}`,
    ...(vaal.length === 0
      ? []
      : [`of a Vaal aura the ordinary aura is off, the Vaal gems here: ${listed(vaal)}`]),
  ].join('; ');
};

/** The five lines of the game. */
export const statesOf = (prepared: Prepared, { facts, unusable }: Read): readonly string[] => [
  configRow(prepared, facts),
  flaskRow(facts),
  mainSkillRow(facts),
  weaponSetRow(prepared, { facts, unusable }),
  partRow(prepared, facts),
];
