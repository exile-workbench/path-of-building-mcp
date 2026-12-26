// A passive tree as one piece: its parts, which of them are missing after it was put on another build, and the points it needs beyond a level.
import type { Game } from '@exile-workbench/contracts';
import { ordinal, parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import type { BuildFacts, Outputs } from '../engine/protocol.ts';
import { attribute, childNamed, childrenNamed, textOf } from './elements.ts';
import { itemNameOf } from './item-lines.ts';
import {
  attributePicks,
  itemsById,
  masteryPicks,
  numbersOf,
  socketsOf,
  tattoos,
  variantPicks,
  weaponSetPassives,
} from './spec.ts';

export type TreePart =
  | 'tree version'
  | 'class'
  | 'ascendancy'
  | 'passives'
  | 'cluster jewel passives'
  | 'weapon-set passives'
  | 'attribute picks'
  | 'variant picks'
  | 'mastery picks'
  | 'tattoos'
  | 'jewels';

type Picks = ReadonlyMap<string, string>;

/** The active tree of a build, by passive id. */
export type TreeParts = {
  readonly version: string;
  /** `internal` is PoB 2's own id, null in PoE1 and in a file older than it. */
  readonly class: { readonly id: string; readonly internal: string | null };
  readonly ascendancy: { readonly id: string; readonly internal: string | null };
  readonly secondAscendancy: string;
  readonly passives: ReadonlySet<string>;
  readonly weaponSets: Picks;
  readonly attributes: Picks;
  readonly variants: Picks;
  readonly masteries: Picks;
  readonly tattoos: Picks;
  /** The name of the jewel in each socket: its id is the build's own and changes. */
  readonly jewels: Picks;
  /** The file keeps the passives of cluster jewels under ids PoB gives anew at the load (`vendor/pob1/src/Classes/PassiveSpec.lua`, `clusterHashFormatVersion`). */
  readonly oldClusterIds: 'yes' | 'no';
};

// The ids from here on are those of a cluster jewel's passives (`vendor/pob1/src/Classes/PassiveSpec.lua:574`).
const FIRST_CLUSTER_ID = 65_536;

// PoB 2 numbered the classes anew after these trees: the place is the old id (`vendor/pob2/src/Classes/PassiveSpec.lua:19-23`).
const NEW_CLASS_IDS = {
  '0_1': ['2', '6', '9', '1', '7', '10'],
  '0_2': ['2', '8', '6', '9', '1', '7', '10'],
  '0_3': ['2', '8', '6', '9', '1', '7', '10'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

const isOldTree = (version: string): version is keyof typeof NEW_CLASS_IDS =>
  version in NEW_CLASS_IDS;

const classOf = (spec: XmlElement, game: Game): TreeParts['class'] => {
  const id = attribute(spec, 'classId');
  const internal = spec.attributes.get('classInternalId') ?? null;
  const version = attribute(spec, 'treeVersion');
  return internal === null && game === 'poe2' && isOldTree(version)
    ? { id: NEW_CLASS_IDS[version][Number(id)] ?? id, internal }
    : { id, internal };
};

const activeSpec = (root: XmlElement): XmlElement => {
  const tree = childNamed(root, 'Tree');
  const specs = childrenNamed(tree, 'Spec');
  const active = specs[Number(tree.attributes.get('activeSpec') ?? '1') - 1] ?? specs[0];
  if (active === undefined) {
    throw new Error('a build with no passive tree');
  }
  return active;
};

const jewelsOf = (game: Game, root: XmlElement, spec: XmlElement): Picks => {
  const items = itemsById(root);
  return new Map(
    [...socketsOf(spec)].flatMap(([passive, id]) => {
      const item = items.get(id);
      return item === undefined ? [] : [[passive, itemNameOf(game, textOf(item))] as const];
    }),
  );
};

/** The parts of the active tree of a build's whole XML: the jewels stand outside the tree. A text that is no build is a bug and throws. */
export const treeParts = (buildXml: string): TreeParts => {
  const root = parseBuildXml(buildXml);
  if (!root.ok) {
    throw new Error(`no tree in this text: ${root.error}`);
  }
  const game: Game = root.value.name === 'PathOfBuilding2' ? 'poe2' : 'poe1';
  const spec = activeSpec(root.value);
  // PoB writes the text nil for none.
  const second = attribute(spec, 'secondaryAscendClassId');
  return {
    version: attribute(spec, 'treeVersion'),
    class: classOf(spec, game),
    ascendancy: {
      id: attribute(spec, 'ascendClassId'),
      internal: spec.attributes.get('ascendancyInternalId') ?? null,
    },
    secondAscendancy: second === '' || second === 'nil' ? '0' : second,
    passives: new Set(numbersOf(attribute(spec, 'nodes'))),
    weaponSets: weaponSetPassives(spec),
    attributes: attributePicks(spec),
    variants: variantPicks(spec),
    masteries: masteryPicks(spec),
    tattoos: tattoos(spec),
    jewels: jewelsOf(game, root.value, spec),
    oldClusterIds:
      game === 'poe1' && attribute(spec, 'clusterHashFormatVersion') !== '2' ? 'yes' : 'no',
  };
};

const isSameId = (a: TreeParts['class'], b: TreeParts['class']): boolean =>
  a.internal !== null && b.internal !== null ? a.internal === b.internal : a.id === b.id;

const isCluster = (passive: string): boolean => Number(passive) >= FIRST_CLUSTER_ID;

const lacksPassives = (asked: TreeParts, readBack: TreeParts): readonly TreePart[] => {
  const gone = [...asked.passives].filter((id) => !readBack.passives.has(id));
  if (asked.oldClusterIds === 'yes') {
    // PoB gave them new ids: as many must be there, which ones is not known.
    const added = [...readBack.passives].filter(
      (id) => isCluster(id) && !asked.passives.has(id),
    ).length;
    return gone.length > added
      ? [gone.some(isCluster) ? 'cluster jewel passives' : 'passives']
      : [];
  }
  return [
    ...(gone.some((id) => !isCluster(id)) ? (['passives'] as const) : []),
    ...(gone.some(isCluster) ? (['cluster jewel passives'] as const) : []),
  ];
};

const sameJewels = (asked: TreeParts, readBack: TreeParts): boolean => {
  // A socket inside a cluster jewel is one of the passives with a new id.
  const listOf = ({ jewels }: TreeParts): string =>
    [...jewels]
      .map(([passive, name]) => (asked.oldClusterIds === 'yes' ? name : `${passive} ${name}`))
      .toSorted(ordinal)
      .join('\n');
  return listOf(asked) === listOf(readBack);
};

/** The parts of the asked tree the state read back does not hold. `asked` is the other build as PoB saved it: a raw file can name passives PoB drops from that build too (3 of p1-cospri-coc, 12 of p1-toxic-rain), and they would be missing here. A pick on a passive that is not taken gives nothing and is not asked for. A jewel left in a socket the asked tree has empty counts as missing jewels. */
export const missingParts = (asked: TreeParts, readBack: TreeParts): readonly TreePart[] => {
  const holds = (a: Picks, b: Picks): boolean =>
    [...a].every(([passive, pick]) => !asked.passives.has(passive) || b.get(passive) === pick);
  const picks = [
    ['weapon-set passives', holds(asked.weaponSets, readBack.weaponSets)],
    ['attribute picks', holds(asked.attributes, readBack.attributes)],
    ['variant picks', holds(asked.variants, readBack.variants)],
    ['mastery picks', holds(asked.masteries, readBack.masteries)],
    ['tattoos', holds(asked.tattoos, readBack.tattoos)],
    ['jewels', sameJewels(asked, readBack)],
  ] as const;
  const whole = [
    ['tree version', asked.version === readBack.version],
    ['class', isSameId(asked.class, readBack.class)],
    [
      'ascendancy',
      isSameId(asked.ascendancy, readBack.ascendancy) &&
        asked.secondAscendancy === readBack.secondAscendancy,
    ],
  ] as const;
  return [
    ...whole.filter(([, held]) => !held).map(([part]) => part),
    ...lacksPassives(asked, readBack),
    ...picks.filter(([, held]) => !held).map(([part]) => part),
  ];
};

// The points quests have given by a level (`vendor/pob1/src/Modules/Build.lua`, `acts`; `vendor/pob2/src/Modules/Build.lua:83`).
const QUEST_POINTS = {
  poe1: [
    [1, 0],
    [12, 2],
    [22, 4],
    [32, 6],
    [40, 7],
    [44, 9],
    [50, 12],
    [54, 15],
    [60, 18],
    [64, 20],
    [67, 23],
  ],
  poe2: [
    [1, 0],
    [16, 4],
    [33, 8],
    [45, 12],
    [54, 16],
    [60, 20],
    [65, 24],
  ],
} as const satisfies Readonly<Record<Game, readonly (readonly [level: number, points: number])[]>>;

const ASCENDANCY_POINTS = 8;

export type PointsOver = {
  readonly of:
    'passives' | 'ascendancy passives' | 'weapon set 1' | 'weapon set 2' | 'weapon set 3';
  readonly over: number;
};

/** A measured tree: the points are counted by PoB, and its outputs hold the points that items and bandits give. */
export type SpentPoints = {
  readonly facts: Pick<BuildFacts, 'passives'> & {
    readonly identity: Pick<BuildFacts['identity'], 'passives' | 'ascendancyPassives'>;
  };
  readonly outputs: Outputs;
};

/** How many points the tree needs beyond what this level gives, by kind. Empty = it fits. */
export const pointsOver = (
  { facts, outputs }: SpentPoints,
  level: number,
  game: Game,
): readonly PointsOver[] => {
  const given = (name: string): number => Number(outputs.get(name) ?? 0);
  const quests = Math.max(
    ...QUEST_POINTS[game].filter(([from]) => from <= level).map(([, points]) => points),
  );
  const usedIn = (set: number): number =>
    facts.passives.allocated.filter(({ weaponSet }) => weaponSet === set).length;
  const sets = [usedIn(1), usedIn(2), usedIn(3)] as const;
  const ofSet = quests + given('PassivePointsToWeaponSetPoints');
  // A point of a weapon set is spent once in every set, so only the fullest set costs points (`vendor/pob2/src/Modules/Build.lua`, EstimatePlayerProgress).
  const shared = sets[0] + sets[1] + sets[2] - Math.max(...sets);
  const spent: readonly PointsOver[] = [
    {
      of: 'passives',
      over: facts.identity.passives - shared - (level - 1 + quests + given('ExtraPoints')),
    },
    { of: 'ascendancy passives', over: facts.identity.ascendancyPassives - ASCENDANCY_POINTS },
    { of: 'weapon set 1', over: sets[0] - ofSet },
    { of: 'weapon set 2', over: sets[1] - ofSet },
    { of: 'weapon set 3', over: sets[2] - ofSet },
  ];
  return spent.filter(({ over }) => over > 0);
};
