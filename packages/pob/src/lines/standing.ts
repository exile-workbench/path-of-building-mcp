// What a build holds of a state in words, for the one that is set as the standing state of a character.
import { plainText, valueOf, valueText } from '../answers/value.ts';
import { allSkillsTo } from '../changes/build-words.ts';
import { firstOf } from '../commands/words.ts';
import { setInUse } from './carry-skills.ts';
import type { CarrySide } from './gem-texts.ts';

const SHOWN = 40;

const namesText = (names: readonly string[]): string =>
  names.length === 0 ? 'none' : firstOf(names.map(plainText), SHOWN);

/** Skills moved one by one leave the set in use as it was: a skill the character gets later runs there, not with the main one. */
const oneByOne = (side: CarrySide): readonly string[] => {
  const used = setInUse(side);
  const other = side.facts.mainSkill?.weaponSet ?? null;
  if (used === null || other === used || (other !== 1 && other !== 2)) {
    return [];
  }
  return [
    `Weapon set ${String(used)} is in use and the main skill was put on set ${String(other)} by itself, so a new skill of the character does not follow it there. To have it follow, make this \`change\` of the build and set the state of the new one: ${allSkillsTo(other)}`,
  ];
};

export const heldRows = (side: CarrySide): readonly string[] => {
  const { mainSkill, config, flasks, squire } = side.facts;
  const his = squire?.skill ?? null;
  const set = mainSkill?.weaponSet ?? null;
  const options = [...config.input]
    .filter(([name]) => !config.defaults.includes(name))
    .map(([name, value]) => `${name} = ${valueText(valueOf(value))}`);
  const mods = config.customMods.filter(({ enabled }) => enabled).map(({ text }) => text);
  const on = flasks.filter((flask) => flask.on).map(({ name }) => name);
  const where = set === null ? '' : `, on weapon set ${String(set)}`;
  return [
    `Main skill: ${mainSkill?.name ?? 'none'}${where}`,
    ...(his === null ? [] : [`The Squire's skill: ${his}`]),
    `Config: ${namesText(options)}`,
    `Custom modifiers: ${namesText(mods)}`,
    `Flasks and charms on: ${namesText(on)}`,
    ...oneByOne(side),
  ];
};
