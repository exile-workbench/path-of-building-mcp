// What the texts of two builds say of one gem both have: its stages, its part, its minion and its second effect, which the facts name of the main skill alone.
import { parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import type { BuildFacts, Gem, SkillGroup } from '../engine/protocol.ts';
import { attribute, childNamed, childrenNamed } from '../same/elements.ts';

/** A build as the carry reads it. */
export type CarrySide = { readonly facts: BuildFacts; readonly xml: string };

type Pair = { readonly mine: SkillGroup; readonly theirs: SkillGroup };

export type GemTexts = {
  readonly before: XmlElement;
  readonly after: XmlElement;
  readonly isSamePart: boolean;
};

/** The groups of the active skill set, in PoB's order. Without `active` it is the one the text names. */
export const groupsOf = (xml: string, active?: number): readonly XmlElement[] => {
  const root = parseBuildXml(xml);
  if (!root.ok) {
    return [];
  }
  const skills = childNamed(root.value, 'Skills');
  const sets = childrenNamed(skills, 'SkillSet');
  const id = active === undefined ? attribute(skills, 'activeSkillSet') : String(active);
  // A text from before the skill sets has its groups right there.
  const set = sets.length === 0 ? skills : sets.find((each) => attribute(each, 'id') === id);
  return set === undefined ? [] : childrenNamed(set, 'Skill');
};

const groupsIn = ({ facts, xml }: CarrySide): readonly XmlElement[] =>
  groupsOf(xml, facts.sets.skills.active);

const gemIn = (
  groups: readonly XmlElement[],
  group: SkillGroup,
  name: string,
): XmlElement | null => {
  const element = groups[group.position - 1];
  const gems = element === undefined ? [] : childrenNamed(element, 'Gem');
  return gems.find((gem) => attribute(gem, 'nameSpec') === name) ?? null;
};

/** The place of the chosen part, by the effect in PoE2. One that is absent stands at the first. */
const partPlaces = (gem: XmlElement): ReadonlyMap<string, string> =>
  new Map([
    ['', attribute(gem, 'skillPart')],
    ...childrenNamed(gem, 'StatSetIndex').map(
      (set) => [attribute(set, 'grantedEffect'), attribute(set, 'index')] as const,
    ),
  ]);

const isSamePart = (before: XmlElement, after: XmlElement): boolean => {
  const [was, is] = [partPlaces(before), partPlaces(after)];
  const at = (places: ReadonlyMap<string, string>, name: string): number =>
    Math.max(1, Number(places.get(name) ?? ''));
  return [...new Set([...was.keys(), ...is.keys()])].every(
    (name) => at(was, name) === at(is, name),
  );
};

/** Reads both texts once. The answer is null when one of them does not hold the gem. */
export const gemTexts = (
  earlier: CarrySide,
  now: CarrySide,
): ((pair: Pair, gem: Gem) => GemTexts | null) => {
  const [was, is] = [groupsIn(earlier), groupsIn(now)];
  return ({ mine, theirs }, { name }) => {
    const [before, after] = [gemIn(was, theirs, name), gemIn(is, mine, name)];
    return before === null || after === null
      ? null
      : { before, after, isSamePart: isSamePart(before, after) };
  };
};

/** One attribute of both, '' when it is absent. */
export const textOfGem = (
  { before, after }: GemTexts,
  name: string,
): { readonly was: string; readonly is: string } => ({
  was: attribute(before, name),
  is: attribute(after, name),
});

/**
 * The skill the second effect of a gem makes, when the two builds differ in it. PoB writes the flag on every gem, so it
 * counts only where one of the two groups has a skill for it that is no gem of its own.
 */
export const secondEffect = ({ mine, theirs }: Pair, gem: Gem, texts: GemTexts): string | null => {
  const { was, is } = textOfGem(texts, 'enableGlobal2');
  if ((was === 'true') === (is === 'true')) {
    return null;
  }
  const [on, off] = was === 'true' ? [theirs, mine] : [mine, theirs];
  const own = on.gems.filter(({ support }) => !support).map(({ name }) => name);
  const isOfGem = (skill: string): boolean =>
    !own.includes(skill) &&
    !off.skills.includes(skill) &&
    (own.length === 1 || gem.name.includes(skill));
  return on.skills.find(isOfGem) ?? null;
};
