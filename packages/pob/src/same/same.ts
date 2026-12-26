// Whether two texts are the same build, and what differs when not: each difference by its name, and what has no name here by its element (S43 R34, AC30).
import { idOf, parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import {
  inOtherOrder,
  isBoth,
  namedAttributes,
  pairedBy,
  unnamedIn,
  withLeftPaired,
  type Both,
  type Difference,
  type Either,
  type Finding,
  type InSet,
  type Unnamed,
} from './difference.ts';
import { attribute, bare, childNamed, childrenNamed, textOf } from './elements.ts';
import { wornFindings } from './same-items.ts';
import { groupsOf, skillFindings } from './same-skills.ts';
import { treeFindings } from './same-tree.ts';
import { handledIn, pairedSets, SET_KINDS, setFindings, SQUIRES } from './sets.ts';

/** At least one of the two lists holds something. */
export type Differences = {
  readonly named: readonly Difference[];
  /** "different, in parts this comparison does not name", with the elements. */
  readonly notNamed: readonly Unnamed[];
};

export type Comparison =
  /** The ids are equal. */
  { readonly kind: 'same' } | ({ readonly kind: 'different' } & Differences);

const CHARACTER_WORDS = {
  level: 'level',
  characterLevelAutoMode: 'level estimated by PoB',
  className: 'class',
  ascendClassName: 'ascendancy',
  bandit: 'bandit',
  pantheonMajorGod: 'major god',
  pantheonMinorGod: 'minor god',
  targetVersion: 'game version',
} as const;

const mainGroup = (root: XmlElement, place: string): string => {
  const skills = pairedSets({ mine: root, theirs: root }, SET_KINDS.skills);
  const active = skills.find(({ set }) => set.active === 'yes')?.mine;
  const group =
    active === undefined || active === null ? undefined : groupsOf(active)[Number(place) - 1];
  return group === undefined ? `group ${place}` : `${group.name} (group ${place})`;
};

const characterFindings = (roots: Both<XmlElement>): readonly Finding[] => {
  const build = {
    mine: childNamed(roots.mine, 'Build'),
    theirs: childNamed(roots.theirs, 'Build'),
  };
  const as = { part: 'character', set: null, place: '' } as const;
  const main = namedAttributes(
    build,
    { mainSocketGroup: 'skill' },
    { ...as, part: 'main-skill' },
  ).map((found) => ({
    ...found,
    mine: found.mine === null ? null : mainGroup(roots.mine, found.mine),
    theirs: found.theirs === null ? null : mainGroup(roots.theirs, found.theirs),
  }));
  const spectres = pairedBy(
    childrenNamed(build.mine, 'Spectre'),
    childrenNamed(build.theirs, 'Spectre'),
    (spectre) => attribute(spectre, 'id'),
  );
  const path = 'Build/Spectre';
  return [
    ...namedAttributes(build, CHARACTER_WORDS, as),
    ...main,
    ...spectres.pairs.flatMap((pair): readonly Finding[] => {
      const [mine, theirs] = [pair.mine, pair.theirs].map((one) => one?.attributes.get('id'));
      return isBoth(pair)
        ? unnamedIn({ ...pair, path, where: '' })
        : [{ ...as, what: 'spectre', mine: mine ?? null, theirs: theirs ?? null }];
    }),
    ...(spectres.isMoved ? [inOtherOrder(path, '')] : []),
    ...unnamedIn(
      { ...build, path: 'Build', where: '' },
      {
        attributes: ['mainSocketGroup', ...Object.keys(CHARACTER_WORDS)],
        children: ['Spectre'],
      },
    ),
  ];
};

const VALUES: readonly string[] = ['number', 'string', 'boolean'] as const;

const optionFindings = (
  name: 'Input' | 'Placeholder',
  sets: Both<XmlElement>,
  set: InSet,
): readonly Finding[] => {
  const path = `Config/ConfigSet/${name}`;
  const what = name === 'Input' ? 'value' : 'value PoB assumes';
  const valueOf = (option: XmlElement | null): string | null =>
    VALUES.map((type) => option?.attributes.get(type)).find((value) => value !== undefined) ?? null;
  const { pairs, isMoved } = pairedBy(
    childrenNamed(sets.mine, name),
    childrenNamed(sets.theirs, name),
    (option) => attribute(option, 'name'),
  );
  const found = pairs.flatMap((pair): readonly Finding[] => {
    const place = attribute(pair.mine ?? pair.theirs ?? bare(name), 'name');
    const [mine, theirs] = [valueOf(pair.mine), valueOf(pair.theirs)];
    const isTold = mine !== theirs;
    return [
      ...(isTold ? [{ part: 'config', set, place, what, mine, theirs } as const] : []),
      ...(isBoth(pair)
        ? unnamedIn({ ...pair, path, where: place }, { attributes: isTold ? VALUES : [] })
        : []),
      ...(isTold || isBoth(pair) ? [] : [{ element: path, where: place }]),
    ];
  });
  return isMoved ? [...found, inOtherOrder(path, set.title)] : found;
};

// The lines of a block of custom modifiers, each once for each time it stands there.
const modLineFindings = (
  blocks: Both<XmlElement>,
  as: Pick<Difference, 'set' | 'place'>,
): readonly Finding[] => {
  const [a, b] = [textOf(blocks.mine), textOf(blocks.theirs)];
  const linesOf = (text: string): readonly string[] =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  const lines = pairedBy(linesOf(a), linesOf(b), (line) => line).pairs.filter(
    (pair) => !isBoth(pair),
  );
  return a !== b && lines.length === 0
    ? [{ element: 'Config/ConfigSet/CustomModifierBlock', where: as.place }]
    : lines.map((pair) => ({ part: 'custom-mods', ...as, what: 'line', ...pair }));
};

const blockFindings = (sets: Both<XmlElement>, set: InSet): readonly Finding[] => {
  const path = 'Config/ConfigSet/CustomModifierBlock';
  const words = { title: 'title', enabled: 'on' } as const;
  const { pairs, isMoved } = pairedBy(
    childrenNamed(sets.mine, 'CustomModifierBlock'),
    childrenNamed(sets.theirs, 'CustomModifierBlock'),
    (block) => attribute(block, 'title'),
  );
  const found = withLeftPaired(pairs).flatMap((pair): readonly Finding[] => {
    const place = attribute(pair.mine ?? pair.theirs ?? bare(''), 'title');
    if (!isBoth(pair)) {
      const [mine, theirs] = [pair.mine, pair.theirs].map((one) =>
        one === null ? null : textOf(one),
      );
      return [
        {
          part: 'custom-mods',
          set,
          place,
          what: 'block',
          mine: mine ?? null,
          theirs: theirs ?? null,
        },
      ];
    }
    return [
      ...namedAttributes(pair, words, { part: 'custom-mods', set, place }),
      ...modLineFindings(pair, { set, place }),
      ...unnamedIn(
        { ...pair, path, where: place },
        { attributes: Object.keys(words), text: 'handled' },
      ),
    ];
  });
  return isMoved ? [...found, inOtherOrder(path, set.title)] : found;
};

const configFindings = (sets: Both<XmlElement>, set: InSet): readonly Finding[] => [
  ...optionFindings('Input', sets, set),
  ...optionFindings('Placeholder', sets, set),
  ...blockFindings(sets, set),
  ...unnamedIn(
    { ...sets, path: 'Config/ConfigSet', where: set.title },
    { attributes: ['id', 'title'], children: ['Input', 'Placeholder', 'CustomModifierBlock'] },
  ),
];

type SetRule = (sets: Both<XmlElement>, set: InSet) => readonly Finding[];

const skillSetFindings: SetRule = (sets, set) => [
  ...skillFindings(sets, set),
  ...unnamedIn(
    { ...sets, path: 'Skills/SkillSet', where: set.title },
    { attributes: ['id', 'title'], children: ['Skill'] },
  ),
];

const noFindings: SetRule = () => [];

// The items stand under the rules of their own, which look at the trees' sockets too.
const SET_RULES = {
  skills: skillSetFindings,
  config: configFindings,
  tree: treeFindings,
  items: noFindings,
} as const satisfies Readonly<Record<InSet['kind'], SetRule>>;

const sectionFindings = (roots: Both<XmlElement>): readonly Finding[] =>
  Object.values(SET_KINDS).flatMap((kind) => {
    const { section, activeAttribute } = kind;
    const sections = {
      mine: childNamed(roots.mine, section),
      theirs: childNamed(roots.theirs, section),
    };
    const counts = [roots.mine, roots.theirs].map((root) => childrenNamed(root, section).length);
    return [
      ...setFindings(roots, kind),
      ...pairedSets(roots, kind).flatMap((pair: Either<XmlElement> & { readonly set: InSet }) =>
        isBoth(pair) && pair.mine !== pair.theirs ? SET_RULES[kind.kind](pair, pair.set) : [],
      ),
      ...(counts[0] === counts[1] ? [] : [{ element: section, where: '' }]),
      ...unnamedIn(
        { ...sections, path: section, where: '' },
        {
          attributes: [activeAttribute],
          children: [...handledIn(sections, kind), ...(section === 'Items' ? ['Item'] : [])],
        },
      ),
    ];
  });

const isNamed = (finding: Finding): finding is Difference => 'part' in finding;

const rootOf = (xml: string): XmlElement => {
  const root = parseBuildXml(xml);
  if (!root.ok) {
    throw new Error(`no build to compare: ${root.error}`);
  }
  return root.value;
};

/** What differs between the roots of two builds of one game whose ids differ. */
export const differencesIn = (roots: Both<XmlElement>): Differences => {
  const game = roots.mine.name === 'PathOfBuilding2' ? 'poe2' : 'poe1';
  const path = '';
  const sections = ['Build', ...Object.values(SET_KINDS).map(({ section }) => section)];
  const found = [
    ...characterFindings(roots),
    ...sectionFindings(roots),
    ...wornFindings({ ...roots, game }),
    ...unnamedIn({ ...roots, path, where: '' }, { children: sections }),
  ];
  // The ids differ, so something does: what no rule saw is told by its bare element, and at the very least by the root.
  const seen = found.length > 0 ? found : unnamedIn({ ...roots, path, where: '' });
  const notNamed = seen.filter((finding): finding is Unnamed => 'element' in finding);
  return {
    named: seen.filter(isNamed),
    notNamed:
      seen.length > 0
        ? [...new Map(notNamed.map((one) => [`${one.element} ${one.where}`, one])).values()]
        : [{ element: roots.mine.name, where: '' }],
  };
};

/** The children of this name, each as `change` gives it back. */
const withChildren = (
  element: XmlElement,
  name: string,
  change: (child: XmlElement) => XmlElement,
): XmlElement => ({
  ...element,
  children: element.children.map((child) =>
    typeof child === 'string' || child.name !== name ? child : change(child),
  ),
});

const withSquiresSet = (root: XmlElement, id: number | null): XmlElement => {
  const { section, element } = SET_KINDS.items;
  return withChildren(root, section, (items) =>
    withChildren(items, element, (set) =>
      set.attributes.get('id') === String(id)
        ? { ...set, attributes: new Map([...set.attributes, [SQUIRES, 'yes']]) }
        : set,
    ),
  );
};

/** What differs between two builds of one game. `squires` = the item set each gives its Squire. A text that is no XML is a bug and throws. */
export const differencesOf = (
  mineXml: string,
  theirsXml: string,
  squires: Both<number | null> = { mine: null, theirs: null },
): Comparison => {
  const roots = { mine: rootOf(mineXml), theirs: rootOf(theirsXml) };
  return idOf(roots.mine) === idOf(roots.theirs)
    ? { kind: 'same' }
    : {
        kind: 'different',
        ...differencesIn({
          mine: withSquiresSet(roots.mine, squires.mine),
          theirs: withSquiresSet(roots.theirs, squires.theirs),
        }),
      };
};
