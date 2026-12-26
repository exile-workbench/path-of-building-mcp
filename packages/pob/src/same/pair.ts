// Which skill groups of two builds belong together: by the active skill, never by position (S43 R36, SC9.2).

/** What pairing needs of a group. */
export type PairedGroup = {
  /** Its place in PoB's list, from 1. */
  readonly place: number;
  /** The granted effect id of each active skill of the group, from a gem or an item alike. */
  readonly effects: readonly string[];
  /** The granted effect id of each support of the group. */
  readonly supports: readonly string[];
};

type SkillPair<Group> = {
  readonly mine: Group;
  readonly theirs: Group;
  /** The active skills this pair stands on. */
  readonly effects: readonly string[];
};

export type SkillPairs<Group> = {
  /** In the order of `mine`. A group with two active skills stands in two pairs when the other build holds them apart. */
  readonly pairs: readonly SkillPair<Group>[];
  readonly onlyMine: readonly Group[];
  readonly onlyTheirs: readonly Group[];
};

const common = (a: readonly string[], b: readonly string[]): readonly string[] =>
  [...new Set(a)].filter((value) => b.includes(value));

type Candidate<Group> = SkillPair<Group> & { readonly supports: number };

// The first that is not 0 decides.
const firstOf = (...differences: readonly number[]): number =>
  differences.find((difference) => difference !== 0) ?? 0;

const byPlace = <Group extends PairedGroup>(a: SkillPair<Group>, b: SkillPair<Group>): number =>
  firstOf(a.mine.place - b.mine.place, a.theirs.place - b.theirs.place);

const closestFirst = <Group extends PairedGroup>(
  a: Candidate<Group>,
  b: Candidate<Group>,
): number => firstOf(b.supports - a.supports, b.effects.length - a.effects.length, byPlace(a, b));

const candidatesOf = <Group extends PairedGroup>(
  mine: readonly Group[],
  theirs: readonly Group[],
): readonly Candidate<Group>[] =>
  mine
    .flatMap((a) =>
      theirs.map((b) => ({
        mine: a,
        theirs: b,
        effects: common(a.effects, b.effects),
        supports: common(a.supports, b.supports).length,
      })),
    )
    .filter(({ effects }) => effects.length > 0)
    .toSorted(closestFirst);

/** Pairs the groups. The most supports in common win, then the place. Each skill of a group is paired once. */
export const pairSkills = <Group extends PairedGroup>(
  mine: readonly Group[],
  theirs: readonly Group[],
): SkillPairs<Group> => {
  const taken = new Set<string>();
  const pairs: SkillPair<Group>[] = [];
  for (const { mine: a, theirs: b, effects } of candidatesOf(mine, theirs)) {
    const keysOf = (effect: string): readonly string[] => [
      `mine ${String(a.place)} ${effect}`,
      `theirs ${String(b.place)} ${effect}`,
    ];
    const free = effects.filter((effect) => keysOf(effect).every((key) => !taken.has(key)));
    if (free.length > 0) {
      free.flatMap(keysOf).forEach((key) => taken.add(key));
      pairs.push({ mine: a, theirs: b, effects: free });
    }
  }
  return {
    pairs: pairs.toSorted((a, b) => byPlace(a, b)),
    onlyMine: mine.filter((group) => pairs.every((pair) => pair.mine !== group)),
    onlyTheirs: theirs.filter((group) => pairs.every((pair) => pair.theirs !== group)),
  };
};
