// The change that takes a source off whole, in the engine's form and in the caller's, or why there is none (S44 R13).
import { plainText } from '../answers/value.ts';
import type { AskedChange } from '../changes/change.ts';
import { resolveSkill, skillId } from '../commands/skills.ts';
import { itemTitle } from '../compare/breaks.ts';
import { offValue } from '../config/off-value.ts';
import type { ReadSource } from '../engine/explain-request.ts';
import type { BuildFacts, Change, ConfigOption, SkillGroup } from '../engine/protocol.ts';

/** What the names and the changes of the sources are read from: the build the lines were read off. */
export type SourceFacts = {
  readonly facts: BuildFacts;
  /** PoB's options of the build's game. */
  readonly options: readonly ConfigOption[];
};

type TakenOff =
  | {
      readonly change: readonly Change[];
      readonly asked: readonly AskedChange[];
      readonly noChange: null;
    }
  | { readonly change: null; readonly asked: null; readonly noChange: string };
type Of<Kind extends ReadSource['kind']> = Extract<ReadSource, { readonly kind: Kind }>;

const stays = (noChange: string): TakenOff => ({ change: null, asked: null, noChange });
const off = (change: readonly Change[], asked: readonly AskedChange[]): TakenOff => ({
  ...{ change, asked, noChange: null },
});

const emptied = (slots: readonly string[]): TakenOff => {
  const changes = slots.map((slot) => ({ kind: 'empty', slot }) as const);
  return off(changes, changes);
};

const itemOff = ({ slots }: Of<'item'>, { facts }: SourceFacts): TakenOff => {
  if (slots.length === 0) {
    return stays('no slot of the active item set holds it');
  }
  const isFlask = (slot: string): boolean => facts.flasks.some((flask) => flask.slot === slot);
  return off(
    slots.map((slot) =>
      isFlask(slot) ? { kind: 'flask', slot, on: 'off' } : { kind: 'empty', slot },
    ),
    slots.map((slot) =>
      isFlask(slot) ? { kind: 'flask', slot, on: false } : { kind: 'empty', slot },
    ),
  );
};

const passiveOff = (
  { id, allocated, givenBy }: Of<'passive'>,
  { facts }: SourceFacts,
): TakenOff => {
  if (allocated) {
    const type = facts.passives.allocated.find((passive) => passive.id === id)?.type ?? '';
    return type.endsWith('ClassStart')
      ? stays('it is the start of the class, which nobody gives back')
      : off([{ kind: 'passive', act: 'remove', passive: id }], [{ kind: 'passive', remove: id }]);
  }
  if (givenBy === null) {
    return stays('it is not allocated, and Path of Building does not say what gives it');
  }
  const { slot, anoint } = givenBy;
  return anoint === null
    ? emptied([slot])
    : off(
        [{ kind: 'anoint', slot, line: anoint, notable: 'none' }],
        [{ kind: 'anoint', slot, line: anoint, notable: null }],
      );
};

const isMainSkill = (
  { effect, placed }: Of<'gem'>,
  group: SkillGroup,
  { mainSkill }: BuildFacts,
): boolean => {
  if (mainSkill?.group !== group.position) {
    return false;
  }
  const active = group.gems.filter(({ support, enabled }) => enabled && !support);
  const gem = group.gems[(placed?.place ?? 0) - 1];
  return (
    group.effects[group.mainActiveSkill - 1] === effect ||
    gem?.name === mainSkill.name ||
    // A gem with two effects: its other one goes with the main one.
    (active.length === 1 && active[0] === gem)
  );
};

/** A granted gem goes with what grants it, when that is the item of its slot. */
const grantedOff = ({ slot, grantedBy }: SkillGroup, { items }: BuildFacts): TakenOff => {
  const item = items.find((each) => each.slot === slot && itemTitle(each) === grantedBy);
  return item === undefined
    ? stays(`${grantedBy ?? ''} grants it, it is no gem to take out`)
    : emptied([item.slot]);
};

const gemOff = (source: Of<'gem'>, { facts }: SourceFacts): TakenOff => {
  const { placed } = source;
  const group = facts.skillGroups.find(({ position }) => position === placed?.group);
  const gem = group?.gems[(placed?.place ?? 0) - 1];
  if (placed === null || group === undefined || gem === undefined) {
    return stays('no gem of this build gives it');
  }
  if (isMainSkill(source, group, facts)) {
    return stays('it is the main skill itself: without it there is no number to compare');
  }
  // PoB makes the whole granted group of PoE1 anew, of PoE2 its first gem (`gems.checkTakes` in `engine/lua/kinds-gems.lua`).
  if (group.grantedBy !== null && (group.weaponSets === null || placed.place === 1)) {
    return grantedOff(group, facts);
  }
  const [name = ''] = group.skills;
  const found = resolveSkill(facts, name);
  const isPlain = found.ok && found.value.group.position === group.position;
  return off(
    [{ kind: 'gem', act: 'remove', ...placed }],
    [{ kind: 'gem', skill: isPlain ? name : skillId(group.position, 1), remove: gem.name }],
  );
};

const optionOff = ({ option: name }: Of<'option'>, { facts, options }: SourceFacts): TakenOff => {
  const option = options.find((each) => each.name === name);
  if (option === undefined) {
    return stays('Path of Building sets it by itself, no option of the config holds it');
  }
  const value = offValue(option);
  const held = facts.config.input.get(option.name) ?? facts.config.placeholder.get(option.name);
  const change = { kind: 'config', option: option.name, value } as const;
  return value === held
    ? stays('it stands at the default of Path of Building, which has no "off"')
    : off([change], [change]);
};

const typedOff = ({ title }: Of<'typed'>): TakenOff =>
  title === ''
    ? stays('the block it is typed into has no title to name it by')
    : off(
        [{ kind: 'custom-mods', act: 'remove', title }],
        [{ kind: 'custom-mods', title, text: null }],
      );

export const takenOff = (source: ReadSource, about: SourceFacts): TakenOff => {
  switch (source.kind) {
    case 'item':
      return itemOff(source, about);
    case 'passive':
      return passiveOff(source, about);
    case 'gem':
      return gemOff(source, about);
    case 'option':
      return optionOff(source, about);
    case 'typed':
      return typedOff(source);
    case 'quest':
      return stays('it is the reward of a quest, the character keeps it');
    case 'character':
      return stays(
        source.of === 'Base'
          ? "it is the character's own"
          : `it follows ${plainText(source.of)}, which other things give: ask \`why\` for that`,
      );
    case 'effect':
      return stays(
        'it is a buff or an ailment by its name, Path of Building does not say what gives it',
      );
    case 'unnamed':
      return stays('Path of Building names no source for it');
  }
};
