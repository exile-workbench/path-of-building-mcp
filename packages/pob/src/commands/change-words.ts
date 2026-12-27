// What a candidate is called when its caller gave it no name: by what it changes, in the caller's own words.
import { plainText } from '../answers/value.ts';
import { isAllSkills } from '../changes/build-words.ts';
import type { AskedChange, Candidate } from '../changes/change.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { after, listOf } from './words.ts';

const NAME_LENGTH = 200;

// The game and PoB both write the name and the base under the line of the rarity.
const titleOf = (text: string): string => {
  const lines = text.split(/\r?\n/u).map((line) => plainText(line).trim());
  const at = lines.findIndex((line) => /^rarity:/iu.test(line));
  const names = lines.slice(at + 1, at + 3).filter((line) => line !== '' && !/^-+$|:/u.test(line));
  return names.length === 0 ? 'the new item' : names.join(', ');
};

const heldTitle = (id: string, { items, spareItems }: BuildFacts): string => {
  const held = [...items, ...spareItems].find((item) => item.id === id);
  return held === undefined ? `item ${id}` : titleOf(`Rarity:\n${held.name}\n${held.base}`);
};

const stateText = ({
  level,
  quality,
  on,
}: {
  readonly level?: number;
  readonly quality?: number;
  readonly on?: boolean;
}): string =>
  [
    ...(level === undefined ? [] : [`level ${String(level)}`]),
    ...(quality === undefined ? [] : [`quality ${String(quality)}`]),
    ...(on === undefined ? [] : [on ? 'on' : 'off']),
  ].join(', ');

type Asked<K extends AskedChange['kind']> = Extract<AskedChange, { readonly kind: K }>;

const gemText = (change: Asked<'gem'>): string => {
  if ('remove' in change) {
    return `${change.skill} without ${change.remove}`;
  }
  const state = after(' at ', stateText(change));
  if ('add' in change) {
    return `${change.skill} with ${change.add}${state}`;
  }
  return 'set' in change
    ? `${change.set} of ${change.skill}${state}`
    : `${change.skill} with ${change.with}${state} for ${change.replace}`;
};

const passiveText = (change: Asked<'passive'>): string => {
  if ('remove' in change) {
    return `passive ${String(change.remove)} given back`;
  }
  const pick = [
    ...('choice' in change ? [change.choice] : []),
    ...('effect' in change ? [String(change.effect)] : []),
    ...('tattoo' in change ? [change.tattoo] : []),
  ].join('');
  return `passive ${String(change.add)}${after(' as ', pick)}`;
};

const setsText = ({ tree, items, skills, config }: Asked<'sets'>): string =>
  Object.entries({ tree, items, skills, config })
    .flatMap(([list, title]) => (title === undefined ? [] : [`${list} "${title}"`]))
    .join(', ');

const choicesText = (change: Asked<'skill-choices'>): string => {
  const { skill, gem, on, part, stages, minion, minionSkill, secondEffect } = change;
  const state = on === undefined ? [] : [on ? 'on' : 'off'];
  const chosen = [
    ...(gem === undefined ? state : state.map((word) => `${gem} ${word}`)),
    ...(part === undefined ? [] : [`part "${part}"`]),
    ...(stages === undefined ? [] : [`${String(stages)} stages`]),
    ...(minion === undefined ? [] : [`minion ${minion}`]),
    ...(minionSkill === undefined ? [] : [`its minion with ${minionSkill}`]),
    ...(secondEffect === undefined ? [] : [`second effect ${secondEffect ? 'on' : 'off'}`]),
  ];
  return `${skill}: ${chosen.join(', ')}`;
};

const modsText = ({ title, text, on }: Asked<'custom-mods'>): string => {
  if (text === null) {
    return `no custom modifiers "${title}"`;
  }
  return `custom modifiers "${title}"${on === false ? ' off' : ''}`;
};

export const changeText = (change: AskedChange, facts: BuildFacts): string => {
  switch (change.kind) {
    case 'item':
      return `${'text' in change ? titleOf(change.text) : heldTitle(change.id, facts)} in ${change.slot}${after(' with the worn ', (change.carry ?? []).join(' and '))}`;
    case 'empty':
      return `${change.slot} empty`;
    case 'flask':
      return `${change.slot} ${change.on ? 'on' : 'off'}`;
    case 'anoint':
      return change.notable === null ? 'no anoint' : `anoint ${String(change.notable)}`;
    case 'rune':
      return `${change.rune ?? 'no rune'} in socket ${String(change.socket)} of ${change.slot}`;
    case 'passive':
      return passiveText(change);
    case 'gem':
      return gemText(change);
    case 'config':
      return `${change.option} = ${String(change.value)}`;
    case 'main-skill':
      return `main skill ${change.skill}`;
    case 'stage':
      return `stage "${change.title}"`;
    case 'sets':
      return `sets ${setsText(change)}`;
    case 'tree':
      return `the tree of ${change.fromBuildId}${after(' at the stage ', change.stage ?? '')}`;
    case 'weapon-sets':
      return isAllSkills(change.skill)
        ? `every skill that can run there, on weapon set ${change.sets.join(' and ')}`
        : `${change.skill} in the weapon sets ${change.sets.join(' and ')}`;
    case 'skill-choices':
      return choicesText(change);
    case 'skill-group':
      return `a new group ${listOf(change.gems.map(({ name }) => name))}${after(' in the weapon sets ', (change.weaponSets ?? []).join(' and '))}`;
    case 'custom-mods':
      return modsText(change);
  }
};

/** The caller's name of a candidate, else what it changes. */
export const candidateName = ({ name, changes }: Candidate, facts: BuildFacts): string => {
  const whole = name ?? listOf(changes.map((change) => changeText(change, facts)));
  return whole.length <= NAME_LENGTH ? whole : `${whole.slice(0, NAME_LENGTH - 4)} ...`;
};
