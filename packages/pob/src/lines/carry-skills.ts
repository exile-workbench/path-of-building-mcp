// What was chosen for the skills of an earlier build goes over to a newer one of the line: the main skill, weapon sets, part, stages, minion, the Squire's skill, second effect, what is switched off. A group is found by its active skill, never by its place.
import type { Game } from '@exile-workbench/contracts';
import { SUMMON } from '../answers/squire.ts';
import { parseBuildXml } from '../builds/build-id.ts';
import { ALL_SKILLS, allSkillsTo } from '../changes/build-words.ts';
import type { AskedChange } from '../changes/change.ts';
import { skillId } from '../commands/skills.ts';
import { listOf } from '../commands/words.ts';
import type { SkillWeaponSets } from '../engine/build-kinds.ts';
import type { Gem, MainSkill, SkillGroup } from '../engine/protocol.ts';
import { attribute, childNamed } from '../same/elements.ts';
import { pairSkills, type PairedGroup } from '../same/pair.ts';
import { joinCarries, type CarriedItem, type Carry } from './carry-config.ts';
import { gemTexts, secondEffect, type CarrySide, type GemTexts, textOfGem } from './gem-texts.ts';

type SkillPart = 'main-skill' | 'weapon-sets' | 'skill-choices';

type SkillsAsk = {
  readonly game: Game;
  readonly earlier: CarrySide;
  readonly now: CarrySide;
  /** The weapon set the earlier build has every skill on that can run there, and which is not in use here. Null = none. */
  readonly setOfAll: 1 | 2 | null;
};

type View = PairedGroup & { readonly group: SkillGroup };
type Pair = {
  readonly mine: SkillGroup;
  readonly theirs: SkillGroup;
  readonly keys: readonly string[];
};
type Pairs = readonly Pair[];

const NOTHING = { changes: [], leftOut: [] } as const satisfies Carry;

const activeGems = ({ gems }: SkillGroup): readonly Gem[] => gems.filter(({ support }) => !support);
const gemKey = (name: string): string => `gem ${name}`;

// PoB lists no skill of a group or a gem that is switched off: its gems still say which one it is.
const viewOf = (group: SkillGroup): View => ({
  place: group.position,
  effects: [...group.effects, ...activeGems(group).map(({ name }) => gemKey(name))],
  supports: group.gems.filter(({ support }) => support).map(({ name }) => name),
  group,
});

const pairsOf = ({ earlier, now }: SkillsAsk): Pairs =>
  pairSkills(now.facts.skillGroups.map(viewOf), earlier.facts.skillGroups.map(viewOf)).pairs.map(
    ({ mine, theirs, effects }) => ({ mine: mine.group, theirs: theirs.group, keys: effects }),
  );

const namesOf = (group: SkillGroup): readonly string[] => {
  const gems = activeGems(group).map(({ name }) => name);
  return gems.length === 0 ? group.skills : gems;
};
const groupName = (group: SkillGroup): string => listOf(namesOf(group));

/** How a change names a skill of the newer build: by its id, since two can share a name. A group that is off has no ids. */
const address = (group: SkillGroup, name: string): string => {
  const at = Math.max(0, group.skills.indexOf(name));
  return group.enabled && group.skills.length > 0 ? skillId(group.position, at + 1) : name;
};

const onOff = (state: { readonly on: boolean }): string => (state.on ? 'on' : 'off');

type Main = {
  readonly skill: MainSkill;
  readonly pair: Pair;
  /** Its place in the group of the newer build, from 1. */
  readonly place: number;
  /** The newer build measures it already. */
  readonly isNow: boolean;
};
/** The earlier main skill in the newer build, or why it is not there. */
type MainFound =
  | ({ readonly kind: 'held' } & Main)
  | { readonly kind: 'gone'; readonly why: string }
  | { readonly kind: 'none' };

const mainOf = ({ earlier, now }: SkillsAsk, pairs: Pairs): MainFound => {
  const skill = earlier.facts.mainSkill;
  if (skill === null) {
    return { kind: 'none' };
  }
  const theirs = earlier.facts.skillGroups.find(({ position }) => position === skill.group);
  const effect = theirs?.effects[theirs.mainActiveSkill - 1];
  const key = effect ?? gemKey(skill.name);
  const pair = pairs.find((each) => each.theirs === theirs && each.keys.includes(key));
  if (pair === undefined) {
    return { kind: 'gone', why: `${skill.name} was the main skill, the character has it no more` };
  }
  const place = effect === undefined ? 0 : pair.mine.effects.indexOf(effect) + 1;
  if (place === 0) {
    const why = `${skill.name} was the main skill, Path of Building makes no active skill of it on the character`;
    return { kind: 'gone', why };
  }
  const isMainGroup = now.facts.mainSkill?.group === pair.mine.position;
  const isNow = isMainGroup && pair.mine.mainActiveSkill === place;
  return { kind: 'held', skill, pair, place, isNow };
};

const carryMain = ({ now }: SkillsAsk, main: MainFound): Carry => {
  if (main.kind !== 'held') {
    return { changes: [], leftOut: main.kind === 'gone' ? [main.why] : [] };
  }
  const { skill, pair, place, isNow } = main;
  const item: CarriedItem = {
    change: { kind: 'main-skill', skill: skillId(pair.mine.position, place) },
    name: 'Main skill',
    now: now.facts.mainSkill?.name ?? 'none',
    then: skill.name,
    mark: null,
  };
  return { changes: isNow ? [] : [item], leftOut: [] };
};

// A third set, which a rare passive gives, goes with the choice of both.
const setsOf = ({ weaponSets }: SkillGroup): SkillWeaponSets | null => {
  const first = weaponSets?.includes(1) === true;
  const second = weaponSets?.includes(2) === true;
  if (first && second) {
    return [1, 2];
  }
  if (first) {
    return [1];
  }
  return second ? [2] : null;
};

const setsText = (sets: SkillWeaponSets | null): string =>
  sets === null ? 'none' : sets.map(String).join(' and ');

/** The weapon set in use, which the facts do not name. PoB reads an absent one as the first (`loadWeaponSet` in vendor/pob2/src/Classes/ItemsTab.lua). */
export const setInUse = ({ xml }: Pick<CarrySide, 'xml'>): 1 | 2 | null => {
  const root = parseBuildXml(xml);
  const items = root.ok ? childNamed(root.value, 'Items') : undefined;
  if (items === undefined) {
    return null;
  }
  const older = attribute(items, 'useSecondWeaponSet') === 'true' ? '2' : '1';
  const written = attribute(items, 'weaponSet');
  const set = written === '' ? older : written;
  return [1 as const, 2 as const].find((each) => String(each) === set) ?? null;
};
/** A skill open to both sets runs on the one in use, and no change moves that one alone. */
const stayedInUse = ({ earlier, now }: SkillsAsk, pairs: Pairs): readonly string[] => {
  const open = pairs.filter(
    ({ mine, theirs }) => mine.enabled && theirs.enabled && setsOf(theirs)?.length === 2,
  );
  const [was, is] = open.length === 0 ? [null, null] : [setInUse(earlier), setInUse(now)];
  if (was === null || is === null || was === is) {
    return [];
  }
  const names = listOf([...new Set(open.map(({ mine }) => groupName(mine)))]);
  return [
    `The weapon set in use, ${String(was)} in the earlier build and ${String(is)} here: a skill open to both runs on set ${String(is)} here, ${names}. ${allSkillsTo(was)}`,
  ];
};

/**
 * The set the earlier build may have every skill on that can run there: it is in use there and not here, and a skill
 * stands on it alone. Whether all do is PoB's to say: a skill on the other set can be one that runs nowhere else.
 */
export const maybeSetOfAll = ({
  earlier,
  now,
}: Pick<SkillsAsk, 'earlier' | 'now'>): 1 | 2 | null => {
  const [was, is] = [setInUse(earlier), setInUse(now)];
  const isOnIt = (group: SkillGroup): boolean =>
    group.enabled && setsText(setsOf(group)) === String(was);
  return was !== is && is !== null && earlier.facts.skillGroups.some(isOnIt) ? was : null;
};

const carryAllSkills = ({ now }: SkillsAsk, set: 1 | 2): Carry => {
  const item: CarriedItem = {
    change: { kind: 'weapon-sets', skill: ALL_SKILLS, sets: [set] },
    name: 'Weapon set of every skill that can run there',
    now: `set ${String(setInUse(now))} in use`,
    then: `set ${String(set)}`,
    mark: null,
  };
  return { changes: [item], leftOut: [] };
};

const carryWeaponSets = (ask: SkillsAsk, pairs: Pairs): Carry => {
  const ofGroup = ({ mine, theirs }: Pair): readonly CarriedItem[] => {
    const [before, after] = [setsOf(theirs), setsOf(mine)];
    const name = groupName(mine);
    if (before === null || setsText(before) === setsText(after)) {
      return [];
    }
    const change = { kind: 'weapon-sets', skill: address(mine, name), sets: before } as const;
    const ends = { now: setsText(after), then: setsText(before) };
    return [{ change, name: `Weapon sets of ${name}`, ...ends, mark: null }];
  };
  if (ask.game === 'poe1') {
    return NOTHING;
  }
  const { setOfAll } = ask;
  return setOfAll === null
    ? { changes: pairs.flatMap(ofGroup), leftOut: stayedInUse(ask, pairs) }
    : carryAllSkills(ask, setOfAll);
};

type Choice = Omit<Extract<AskedChange, { readonly kind: 'skill-choices' }>, 'kind'>;
const choice = (
  asked: Choice,
  { name, now, then }: Pick<CarriedItem, 'name' | 'now' | 'then'>,
): CarriedItem => ({ change: { kind: 'skill-choices', ...asked }, name, now, then, mark: null });

const NOT_READ = "Path of Building's own choice, not read";

/** Part, stages and minion of the main skill: PoB names them of no other one. */
const carryMainChoices = ({ now }: SkillsAsk, main: MainFound): Carry => {
  if (main.kind !== 'held') {
    return NOTHING;
  }
  const { skill: was, pair, place, isNow } = main;
  const held = isNow ? now.facts.mainSkill : null;
  const skill = skillId(pair.mine.position, place);
  const rows = [
    { what: 'Part', then: was.part, is: held?.part, asked: { part: was.part ?? '' } },
    { what: 'Stages', then: was.stages, is: held?.stages, asked: { stages: was.stages ?? 1 } },
    { what: 'Minion', then: was.minion, is: held?.minion, asked: { minion: was.minion ?? '' } },
  ];
  return {
    changes: rows.flatMap(({ what, then, is, asked }) =>
      then === null || then === is
        ? []
        : [
            choice(
              { skill, ...asked },
              { name: `${what} of ${was.name}`, now: String(is ?? NOT_READ), then: String(then) },
            ),
          ],
    ),
    leftOut: [],
  };
};

type OfGem = { readonly pair: Pair; readonly gem: Gem; readonly texts: GemTexts };

const carryStages = ({ pair, gem, texts }: OfGem): readonly CarriedItem[] => {
  const { was, is } = textOfGem(texts, 'skillStageCount');
  const stages = Number(was);
  if (was === '' || was === is || !Number.isSafeInteger(stages) || stages < 1) {
    return [];
  }
  const ends = { now: is === '' ? NOT_READ : is, then: String(stages) };
  const skill = address(pair.mine, gem.name);
  return [choice({ skill, stages }, { name: `Stages of ${gem.name}`, ...ends })];
};

const carrySecondEffect = ({ pair, gem, texts }: OfGem): readonly CarriedItem[] => {
  const second = secondEffect(pair, gem, texts);
  if (second === null) {
    return [];
  }
  const on = pair.theirs.skills.includes(second);
  const asked = { skill: address(pair.mine, gem.name), secondEffect: on };
  const name = `${second}, the second effect of ${gem.name}`;
  return [choice(asked, { name, now: onOff({ on: !on }), then: onOff({ on }) })];
};

/** PoB holds the skill a minion uses by its place, the first where it says none. Of the Squire alone the facts name it. */
const unnamedMinionSkill = (
  { gem: { name }, texts }: OfGem,
  { facts: { squire } }: CarrySide,
): readonly string[] => {
  const { was, is } = textOfGem(texts, 'skillMinionSkill');
  const now = is === '' ? '1' : is;
  const isNamed = name === SUMMON && (squire?.skill ?? null) !== null;
  return isNamed || was === '' || was === now
    ? []
    : [
        `The skill the minion of ${name} uses: another one was chosen, and Path of Building names that of the Squire alone: pick it with \`change\`, kind \`skill-choices\`, \`minion_skill\``,
      ];
};

/** The Squire's skill stands by its place among his: it goes after the gems in him are switched. */
const carryHisSkill = ({ earlier, now }: SkillsAsk, pairs: Pairs): Carry => {
  const was = earlier.facts.squire?.skill ?? null;
  const is = now.facts.squire?.skill ?? null;
  const pair = pairs.find(({ keys }) => keys.includes(gemKey(SUMMON)));
  if (was === null || was === is || pair === undefined) {
    return NOTHING;
  }
  const asked = { skill: address(pair.mine, SUMMON), minionSkill: was };
  const ends = { now: is ?? NOT_READ, then: was };
  return { changes: [choice(asked, { name: "The Squire's skill", ...ends })], leftOut: [] };
};

const unnamedChoices = ({ gem: { name }, texts }: OfGem): readonly string[] => {
  const { was, is } = textOfGem(texts, 'skillMinion');
  const why =
    'and Path of Building names that of the main skill alone: pick it with `change`, kind `skill-choices`';
  return [
    ...(texts.isSamePart ? [] : [`The part of ${name}: another one was chosen, ${why}`]),
    ...(was === '' || was === is ? [] : [`The minion of ${name}: another one was chosen, ${why}`]),
  ];
};

/** What the facts do not say of a skill that is not the main one stands in the texts of the builds. */
const carryTextChoices = ({ earlier, now }: SkillsAsk, pairs: Pairs, main: MainFound): Carry => {
  const textsOf = gemTexts(earlier, now);
  const isMain = ({ theirs }: Pair, gem: Gem): boolean =>
    main.kind === 'held' &&
    main.pair.theirs === theirs &&
    (gem.name === main.skill.name || activeGems(theirs).length === 1);
  const found = pairs.flatMap((pair) =>
    activeGems(pair.theirs).flatMap((gem): readonly OfGem[] => {
      const texts = textsOf(pair, gem);
      return texts === null ? [] : [{ pair, gem, texts }];
    }),
  );
  return joinCarries(
    found.map((ofGem) => {
      const second = carrySecondEffect(ofGem);
      const ofMinion = unnamedMinionSkill(ofGem, earlier);
      return isMain(ofGem.pair, ofGem.gem)
        ? { changes: second, leftOut: ofMinion }
        : {
            changes: [...carryStages(ofGem), ...second],
            leftOut: [...unnamedChoices(ofGem), ...ofMinion],
          };
    }),
  );
};

const gemSwitches = ({ mine, theirs }: Pair): readonly CarriedItem[] => {
  const name = groupName(mine);
  return theirs.gems.flatMap((gem) => {
    const held = mine.gems.find((one) => one.name === gem.name && one.support === gem.support);
    if (held === undefined || held.enabled === gem.enabled) {
      return [];
    }
    const ends = { now: onOff({ on: held.enabled }), then: onOff({ on: gem.enabled }) };
    const asked = { skill: address(mine, name), gem: gem.name, on: gem.enabled };
    return [choice(asked, { name: `${gem.name} in the group of ${name}`, ...ends })];
  });
};

const groupSwitch = ({ mine, theirs }: Pair): readonly CarriedItem[] => {
  const name = groupName(mine);
  const ends = { now: onOff({ on: mine.enabled }), then: onOff({ on: theirs.enabled }) };
  return mine.enabled === theirs.enabled
    ? []
    : [
        choice(
          { skill: address(mine, name), on: theirs.enabled },
          { name: `The whole group of ${name}`, ...ends },
        ),
      ];
};

/** The skills whose choices found no place. The main one has a sentence of its own. */
const goneSkills = ({ earlier, now }: SkillsAsk, main: MainFound): Carry => {
  const held = new Set(now.facts.skillGroups.flatMap(namesOf));
  const told = main.kind === 'gone' ? earlier.facts.mainSkill?.name : undefined;
  const gone = [...new Set(earlier.facts.skillGroups.flatMap(namesOf))].filter(
    (name) => !held.has(name) && name !== told,
  );
  const sentence = `Skills the character has no more, so nothing chosen for them went over: ${listOf(gone)}`;
  return { changes: [], leftOut: gone.length === 0 ? [] : [sentence] };
};

// One group of the newer build can stand for two of the earlier one that stood otherwise: the first counts.
const oncePerName = ({ changes, leftOut }: Carry): Carry => {
  const first = new Map<string, CarriedItem>();
  const twice: string[] = [];
  for (const item of changes) {
    // Two groups can share a name, the id of the skill tells them apart.
    const key = `${item.name} ${'skill' in item.change ? item.change.skill : ''}`;
    const other = first.get(key);
    if (other === undefined) {
      first.set(key, item);
    } else if (other.then !== item.then) {
      twice.push(
        `${item.name}: the earlier build has it twice, ${other.then} goes over and ${item.then} does not`,
      );
    }
  }
  return { changes: [...first.values()], leftOut: [...leftOut, ...twice] };
};

export const carrySkills = (ask: SkillsAsk, parts: readonly SkillPart[]): Carry => {
  const pairs = pairsOf(ask);
  const main = mainOf(ask, pairs);
  const hasChoices = parts.includes('skill-choices');
  const hasSets = parts.includes('weapon-sets');
  // Switches last, gems before groups: PoB numbers the skills of a group anew once one of them is off.
  const choices = hasChoices
    ? [
        carryMainChoices(ask, main),
        carryTextChoices(ask, pairs, main),
        { changes: pairs.flatMap(gemSwitches), leftOut: [] },
        carryHisSkill(ask, pairs),
        { changes: pairs.flatMap(groupSwitch), leftOut: [] },
      ]
    : [];
  return oncePerName(
    joinCarries([
      parts.includes('main-skill') ? carryMain(ask, main) : NOTHING,
      hasSets ? carryWeaponSets(ask, pairs) : NOTHING,
      ...choices,
      hasChoices || hasSets ? goneSkills(ask, main) : NOTHING,
    ]),
  );
};
