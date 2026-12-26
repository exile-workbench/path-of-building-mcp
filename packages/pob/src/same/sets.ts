// The sets of one kind of two builds, trees included: which belong together, which one build lacks, which is in use (S43 R34).
import type { XmlElement } from '../builds/build-id.ts';
import {
  inOtherOrder,
  isBoth,
  pairedBy,
  withLeftPaired,
  type At,
  type Both,
  type Either,
  type Finding,
  type InSet,
} from './difference.ts';
import { attribute, bare, childNamed, childrenNamed } from './elements.ts';

/** Marks the item set the Squire of PoE2 wears: gear, no stage of the build (S40 R16a). `differencesOf` puts it there, PoB writes none. */
export const SQUIRES = 'squires';
/** The `place` of a difference of that set as a whole. */
export const SQUIRE_PLACE = 'squire';

type SetView = {
  /** PoB's id, a tree's place in the list. */
  readonly id: string;
  readonly title: string;
  readonly active: boolean;
  readonly isSquires: boolean;
  readonly element: XmlElement;
};

type SetKind = {
  readonly kind: InSet['kind'];
  /** The element under the root that holds them. */
  readonly section: string;
  readonly element: string;
  readonly activeAttribute: string;
  /** What stood in the section itself before PoB had sets: it loads them as set 1. */
  readonly loose: readonly string[];
};

export const SET_KINDS: Readonly<Record<InSet['kind'], SetKind>> = {
  skills: {
    kind: 'skills',
    section: 'Skills',
    element: 'SkillSet',
    activeAttribute: 'activeSkillSet',
    loose: ['Skill'],
  },
  items: {
    kind: 'items',
    section: 'Items',
    element: 'ItemSet',
    activeAttribute: 'activeItemSet',
    loose: ['Slot'],
  },
  config: {
    kind: 'config',
    section: 'Config',
    element: 'ConfigSet',
    activeAttribute: 'activeConfigSet',
    loose: ['Input', 'Placeholder', 'CustomModifierBlock'],
  },
  tree: {
    kind: 'tree',
    section: 'Tree',
    element: 'Spec',
    activeAttribute: 'activeSpec',
    loose: [],
  },
} as const;

const setsOf = (root: XmlElement, kind: SetKind): readonly SetView[] => {
  const section = childNamed(root, kind.section);
  const active = section.attributes.get(kind.activeAttribute) ?? '1';
  const sets = childrenNamed(section, kind.element);
  const loose = kind.loose.flatMap((name) => childrenNamed(section, name));
  return (sets.length > 0 || loose.length === 0 ? sets : [bare(kind.element, loose)]).map(
    (element, index) => {
      const id = element.attributes.get('id') ?? String(index + 1);
      const isSquires = element.attributes.has(SQUIRES);
      return { id, title: attribute(element, 'title'), active: id === active, isSquires, element };
    },
  );
};

const nameOf = ({ title, id }: SetView): string => (title === '' ? `set ${id}` : title);

export type SetPair = Either<XmlElement> & {
  readonly set: InSet;
  readonly isSquires: boolean;
};

type PairedSets = {
  readonly views: readonly Either<SetView>[];
  readonly isMoved: boolean;
};

// Two saves of one build hold the same sets: each is compared with itself, whichever is in use. Else the sets in use belong together.
const pairStages = ({ mine, theirs }: Both<readonly SetView[]>, kind: SetKind): PairedSets => {
  // A tree has no id: one put before the others would move each place.
  const keyOf = ({ id, title }: SetView): string =>
    kind.kind === 'tree' ? title : `${id} ${title}`;
  const whole = pairedBy(mine, theirs, keyOf);
  if (whole.pairs.every(isBoth)) {
    return { views: whole.pairs, isMoved: whole.isMoved };
  }
  const isPairOfIdle = (set: SetView): boolean => !set.active || inUse === null;
  const [own, other] = [mine.find(({ active }) => active), theirs.find(({ active }) => active)];
  const inUse = own === undefined || other === undefined ? null : { mine: own, theirs: other };
  const { pairs, isMoved } = pairedBy(
    mine.filter(isPairOfIdle),
    theirs.filter(isPairOfIdle),
    keyOf,
  );
  // As many on both sides are one build's sets with a new title or id.
  const views = mine.length === theirs.length ? withLeftPaired(pairs) : pairs;
  return { views: inUse === null ? views : [inUse, ...views], isMoved };
};

// The Squire's set has the other build's Squire for its partner, never a stage.
const pairViews = (roots: Both<XmlElement>, kind: SetKind): PairedSets => {
  const [mine, theirs] = [setsOf(roots.mine, kind), setsOf(roots.theirs, kind)];
  const isStage = ({ isSquires }: SetView): boolean => !isSquires;
  const his = {
    mine: mine.find(({ isSquires }) => isSquires) ?? null,
    theirs: theirs.find(({ isSquires }) => isSquires) ?? null,
  };
  const stages = { mine: mine.filter(isStage), theirs: theirs.filter(isStage) };
  const { views, isMoved } = pairStages(stages, kind);
  return { views: his.mine === null && his.theirs === null ? views : [...views, his], isMoved };
};

/** Each set with its partner. Null = the other build has none. */
export const pairedSets = (roots: Both<XmlElement>, kind: SetKind): readonly SetPair[] =>
  pairViews(roots, kind).views.flatMap(({ mine, theirs }) => {
    const named = mine ?? theirs;
    return named === null
      ? []
      : [
          {
            mine: mine?.element ?? null,
            theirs: theirs?.element ?? null,
            set: {
              kind: kind.kind,
              title: nameOf(named),
              active: [mine, theirs].some(
                (view) => view?.active === true || view?.isSquires === true,
              )
                ? 'yes'
                : 'no',
            },
            isSquires: named.isSquires,
          },
        ];
  });

const differing = ({ mine, theirs }: Both<SetView>, name: string): boolean =>
  mine.element.attributes.get(name) !== theirs.element.attributes.get(name);

/** The sets one build lacks, the titles, and which is in use. What the sets hold is compared by its own rules. */
export const setFindings = (roots: Both<XmlElement>, kind: SetKind): readonly Finding[] => {
  const { views, isMoved } = pairViews(roots, kind);
  const path = `${kind.section}/${kind.element}`;
  const stage = { set: null, place: kind.kind } as const;
  const [a, b] = [roots.mine, roots.theirs].map(
    (root) => childNamed(root, kind.section).attributes.get(kind.activeAttribute) ?? null,
  );
  const own = views.flatMap((pair): readonly Finding[] => {
    const isSquires = (pair.mine ?? pair.theirs)?.isSquires === true;
    const as = isSquires ? { ...stage, place: SQUIRE_PLACE } : stage;
    if (!isBoth(pair)) {
      const [mine, theirs] = [pair.mine, pair.theirs].map((set) =>
        set === null ? null : nameOf(set),
      );
      return [{ part: 'set', ...as, what: 'set', mine: mine ?? null, theirs: theirs ?? null }];
    }
    const { mine, theirs } = pair;
    return [
      ...(differing(pair, 'title')
        ? [{ part: 'set', ...as, what: 'title', mine: mine.title, theirs: theirs.title } as const]
        : []),
      // The sets in use: that they have two ids is told by which is in use.
      ...(kind.kind === 'tree' ||
      isSquires ||
      !differing(pair, 'id') ||
      (mine.active && theirs.active && a !== b)
        ? []
        : [{ element: `${path}@id`, where: nameOf(mine) }]),
    ];
  });
  const inUse = (id: string | null | undefined, root: XmlElement): string | null => {
    const set = setsOf(root, kind).find((one) => one.id === id);
    return set === undefined ? (id ?? null) : `${nameOf(set)} (${set.id})`;
  };
  return [
    ...(a === b
      ? []
      : [
          {
            part: 'active-set',
            ...stage,
            what: 'in use',
            mine: inUse(a, roots.mine),
            theirs: inUse(b, roots.theirs),
          } as const,
        ]),
    ...own,
    ...(isMoved ? [inOtherOrder(path, '')] : []),
  ];
};

/** The children of the section the rules of its sets compare. Loose ones beside real sets are read by nobody. */
export const handledIn = (
  { mine, theirs }: Pick<At, 'mine' | 'theirs'>,
  kind: SetKind,
): readonly string[] => {
  const hasBoth = [mine, theirs].some(
    (section) =>
      childrenNamed(section, kind.element).length > 0 &&
      kind.loose.some((name) => childrenNamed(section, name).length > 0),
  );
  return hasBoth ? [kind.element] : [kind.element, ...kind.loose];
};
