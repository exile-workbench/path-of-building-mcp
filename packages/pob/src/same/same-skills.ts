// What differs in the skill groups of two sets: a group only one has, its settings, a gem and its level, quality or state (S43 R34, R36).
import type { XmlElement } from '../builds/build-id.ts';
import { listOf } from '../commands/words.ts';
import {
  inOtherOrder,
  isBoth,
  namedAttributes,
  pairedBy,
  unnamedIn,
  type Both,
  type Either,
  type Finding,
  type InSet,
} from './difference.ts';
import { attribute, childrenNamed, formOf } from './elements.ts';
import { pairSkills, type PairedGroup } from './pair.ts';

export type GroupView = PairedGroup & { readonly name: string; readonly element: XmlElement };

const GROUP_WORDS = {
  enabled: 'on',
  includeInFullDPS: 'counted in Full DPS',
  groupCount: 'count',
  label: 'label',
  slot: 'slot',
  source: 'source',
  set1: 'on weapon set 1',
  set2: 'on weapon set 2',
  set3: 'on weapon set 3',
  mainActiveSkill: 'chosen skill',
  mainActiveSkillCalcs: 'chosen skill of the Calcs tab',
  imbuedSupport: 'imbued support',
  removed: 'removed',
} as const;

const GEM_WORDS = {
  level: 'level',
  quality: 'quality',
  qualityId: 'kind of quality',
  enabled: 'on',
  count: 'count',
  corrupted: 'corrupted',
  corruptLevel: 'level by corruption',
  nameSpec: 'name',
  skillId: 'skill',
  gemId: 'gem id',
  variantId: 'variant',
  enableGlobal1: 'first global effect',
  enableGlobal2: 'second global effect',
  skillPart: 'skill part',
  skillPartCalcs: 'skill part of the Calcs tab',
  skillStageCount: 'stages',
  skillStageCountCalcs: 'stages of the Calcs tab',
  skillMineCount: 'mines',
  skillMineCountCalcs: 'mines of the Calcs tab',
  skillMinion: 'minion',
  skillMinionCalcs: 'minion of the Calcs tab',
  skillMinionItemSet: 'item set of the minion',
  skillMinionItemSetCalcs: 'item set of the minion of the Calcs tab',
  skillMinionSkill: 'skill of the minion',
  skillMinionSkillCalcs: 'skill of the minion of the Calcs tab',
  statSetIndex: 'stat set',
  statSetIndexCalcs: 'stat set of the Calcs tab',
  note: 'note',
} as const;

const gemsOf = (group: XmlElement): readonly XmlElement[] => childrenNamed(group, 'Gem');
const gemName = (gem: XmlElement): string => {
  const name = attribute(gem, 'nameSpec');
  return name === '' ? attribute(gem, 'skillId') : name;
};

// The file does not say which gem is a support, its ids do: enough to find the partner, and a wrong guess only names two groups apart.
const isSupport = (gem: XmlElement): boolean =>
  attribute(gem, 'gemId').includes('/Support') || attribute(gem, 'skillId').startsWith('Support');

const groupName = (group: XmlElement, place: number): string => {
  const actives = gemsOf(group).filter((gem) => !isSupport(gem));
  const named = [listOf(actives.map(gemName)), attribute(group, 'label')];
  return named.find((name) => name !== '') ?? `group ${String(place)}`;
};

/** The groups of a set, with what pairing needs. */
export const groupsOf = (set: XmlElement): readonly GroupView[] =>
  childrenNamed(set, 'Skill').map((element, index) => {
    const idsOf = (gems: readonly XmlElement[]): readonly string[] =>
      gems.map((gem) => attribute(gem, 'skillId')).filter((id) => id !== '');
    return {
      place: index + 1,
      name: groupName(element, index + 1),
      element,
      effects: idsOf(gemsOf(element).filter((gem) => !isSupport(gem))),
      supports: idsOf(gemsOf(element).filter(isSupport)),
    };
  });

const isEither =
  (side: 'mine' | 'theirs') =>
  (pair: Either<GroupView>): readonly GroupView[] => {
    const group = pair[side];
    return isBoth(pair) || group === null ? [] : [group];
  };

// Equal groups first, then by the active skill, then by name and, for what holds no active skill, by place.
const pairGroups = (
  mine: readonly GroupView[],
  theirs: readonly GroupView[],
): readonly Either<GroupView>[] => {
  const equal = pairedBy(mine, theirs, ({ element }) => formOf(element)).pairs;
  const used = new Set<GroupView>();
  const bySkill = pairSkills(
    equal.flatMap(isEither('mine')),
    equal.flatMap(isEither('theirs')),
  ).pairs.filter((pair) => {
    const isFree = !used.has(pair.mine) && !used.has(pair.theirs);
    if (isFree) {
      used.add(pair.mine).add(pair.theirs);
    }
    return isFree;
  });
  const left = pairedBy(
    equal.flatMap(isEither('mine')).filter((group) => !used.has(group)),
    equal.flatMap(isEither('theirs')).filter((group) => !used.has(group)),
    ({ name }) => name,
  ).pairs;
  const isBare = ({ effects }: GroupView): boolean => effects.length === 0;
  // A group that lost its one active skill is known by the gems it kept.
  const rest = { mine: left.flatMap(isEither('mine')), theirs: left.flatMap(isEither('theirs')) };
  const asGems = (group: GroupView): PairedGroup & { readonly group: GroupView } => ({
    group,
    place: group.place,
    effects: [...group.effects, ...group.supports],
    supports: [],
  });
  const byGems = pairSkills(rest.mine.map(asGems), rest.theirs.map(asGems)).pairs.flatMap(
    ({ mine: a, theirs: b }) => {
      const pair = { mine: a.group, theirs: b.group };
      const isFree = !used.has(pair.mine) && !used.has(pair.theirs);
      if (!isFree || !(isBare(pair.mine) || isBare(pair.theirs))) {
        return [];
      }
      used.add(pair.mine).add(pair.theirs);
      return [pair];
    },
  );
  const alone = (groups: readonly GroupView[], isOfKind: (group: GroupView) => boolean) =>
    groups.filter((group) => !used.has(group) && isOfKind(group));
  const hasSkill = (group: GroupView): boolean => !isBare(group);
  return [
    ...equal.filter(isBoth),
    ...bySkill,
    ...left.filter(isBoth),
    ...byGems,
    ...alone(rest.mine, hasSkill).map((mineAlone) => ({ mine: mineAlone, theirs: null })),
    ...alone(rest.theirs, hasSkill).map((theirsAlone) => ({ mine: null, theirs: theirsAlone })),
    ...pairedBy(alone(rest.mine, isBare), alone(rest.theirs, isBare), () => '').pairs,
  ];
};

const gemFindings = (groups: Both<GroupView>, set: InSet): readonly Finding[] => {
  const path = 'Skills/SkillSet/Skill/Gem';
  const [mine, theirs] = [gemsOf(groups.mine.element), gemsOf(groups.theirs.element)];
  const byId = pairedBy(mine, theirs, (gem) => attribute(gem, 'skillId'));
  const one = (side: 'mine' | 'theirs'): readonly XmlElement[] =>
    byId.pairs.flatMap((pair) => (isBoth(pair) ? [] : (pair[side] ?? [])));
  const pairs = [
    ...byId.pairs.filter(isBoth),
    ...pairedBy(one('mine'), one('theirs'), gemName).pairs,
  ];
  const found = pairs.flatMap((pair): readonly Finding[] => {
    if (!isBoth(pair)) {
      const [own, other] = [pair.mine, pair.theirs].map((gem) =>
        gem === null ? null : gemName(gem),
      );
      const place = groups.mine.name;
      return [{ part: 'gem', set, place, what: 'gem', mine: own ?? null, theirs: other ?? null }];
    }
    const place = `${gemName(pair.mine)} in ${groups.mine.name}`;
    return [
      ...namedAttributes(pair, GEM_WORDS, { part: 'gem', set, place }),
      ...unnamedIn({ ...pair, path, where: place }, { attributes: Object.keys(GEM_WORDS) }),
    ];
  });
  return byId.isMoved ? [...found, inOtherOrder(path, groups.mine.name)] : found;
};

const listed = (group: GroupView | null): string | null =>
  group === null ? null : listOf(gemsOf(group.element).map(gemName));

/** What differs between the groups of two skill sets. */
export const skillFindings = (sets: Both<XmlElement>, set: InSet): readonly Finding[] => {
  const path = 'Skills/SkillSet/Skill';
  const pairs = pairGroups(groupsOf(sets.mine), groupsOf(sets.theirs));
  const found = pairs.flatMap((pair): readonly Finding[] => {
    if (!isBoth(pair)) {
      const place = (pair.mine ?? pair.theirs)?.name ?? '';
      const [mine, theirs] = [listed(pair.mine), listed(pair.theirs)];
      return [{ part: 'skill-group', set, place, what: 'group', mine, theirs }];
    }
    const elements = { mine: pair.mine.element, theirs: pair.theirs.element };
    const place = pair.mine.name;
    return [
      ...namedAttributes(elements, GROUP_WORDS, { part: 'skill-group', set, place }),
      ...unnamedIn(
        { ...elements, path, where: place },
        { attributes: Object.keys(GROUP_WORDS), children: ['Gem'] },
      ),
      ...gemFindings(pair, set),
    ];
  });
  const places = pairs
    .filter(isBoth)
    .toSorted((a, b) => a.mine.place - b.mine.place)
    .map((pair) => pair.theirs.place);
  const isMoved = places.some((place, index) => place < (places[index - 1] ?? 0));
  return isMoved ? [...found, inOtherOrder(path, set.title)] : found;
};
