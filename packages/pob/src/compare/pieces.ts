// What the other build has and the first one has not, as candidates to measure on the first one (S43 R36 to R39): each item, each skill group, the whole tree, each config value.
import type { Game } from '@exile-workbench/contracts';
import { plainText } from '../answers/value.ts';
import type { AskedChange } from '../changes/change.ts';
import { skillId } from '../commands/skills.ts';
import { listOf } from '../commands/words.ts';
import type { SkillWeaponSets } from '../engine/build-kinds.ts';
import type {
  BuildFacts,
  EquippedItem,
  Gem,
  ListRow,
  Measured,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';
import { isBoth, pairedBy, withLeftPaired } from '../same/difference.ts';
import type { Either } from '../same/difference.ts';
import { pairSkills } from '../same/pair.ts';
import type { SkillPairs } from '../same/pair.ts';
import { missingParts, pointsOver, treeParts } from '../same/tree.ts';
import type { OptionDifference } from './basis.ts';
import { isSameItem, itemParts, TREE_SOCKET } from './item-pieces.ts';
import type { Part, Piece, Pieces } from './piece.ts';

type Other = {
  readonly id: string;
  readonly stage?: string;
  readonly facts: BuildFacts;
};

const stateOf = (
  gem: Gem,
): { readonly level: number; readonly quality: number; readonly on: boolean } => ({
  ...{ level: gem.level, quality: gem.quality, on: gem.enabled },
});

const gemChange = (skill: string, { mine, theirs }: Either<Gem>): readonly AskedChange[] => {
  if (theirs === null) {
    return mine === null ? [] : [{ kind: 'gem', skill, remove: mine.name }];
  }
  if (mine === null) {
    return [{ kind: 'gem', skill, add: theirs.name, ...stateOf(theirs) }];
  }
  if (mine.name !== theirs.name) {
    return [{ kind: 'gem', skill, replace: mine.name, with: theirs.name, ...stateOf(theirs) }];
  }
  const state = {
    ...(mine.level === theirs.level ? {} : { level: theirs.level }),
    ...(mine.quality === theirs.quality ? {} : { quality: theirs.quality }),
    ...(mine.enabled === theirs.enabled ? {} : { on: theirs.enabled }),
  };
  return Object.keys(state).length === 0
    ? []
    : [{ kind: 'gem', skill, set: theirs.name, ...state }];
};

/** A gem is put in the place of one that goes, so a full group stays full and is never over it. */
const gemPairs = (mine: SkillGroup, theirs: SkillGroup): readonly Either<Gem>[] => {
  const paired = (of: (group: SkillGroup) => readonly Gem[]): readonly Either<Gem>[] =>
    withLeftPaired(pairedBy(of(mine), of(theirs), ({ name }) => name).pairs);
  // What an item grants comes with the item.
  const isGranted = mine.grantedBy !== null || theirs.grantedBy !== null;
  return [
    ...(isGranted ? [] : paired(({ gems }) => gems.filter(({ support }) => !support))),
    ...paired(({ gems }) => gems.filter(({ support }) => support)),
  ];
};

const weaponSetsOf = (sets: readonly number[] | null): SkillWeaponSets | null => {
  const [has1, has2] = [sets?.includes(1) === true, sets?.includes(2) === true];
  if (has1 && has2) {
    return [1, 2];
  }
  if (has1) {
    return [1];
  }
  return has2 ? [2] : null;
};

type Pair = SkillPairs<PairedGroup>['pairs'][number];

/** What is chosen for a skill is known of the main one alone. */
const choiceChanges = (
  skill: string,
  { mine, theirs }: Pair,
  { first, other }: { readonly first: BuildFacts; readonly other: BuildFacts },
): readonly AskedChange[] => {
  const [own, its] = [first.mainSkill, other.mainSkill];
  if (
    own === null ||
    its === null ||
    own.name !== its.name ||
    own.group !== mine.position ||
    its.group !== theirs.position
  ) {
    return [];
  }
  const chosen = {
    ...(its.part === null || its.part === own.part ? {} : { part: its.part }),
    ...(its.stages === null || its.stages === own.stages ? {} : { stages: its.stages }),
    ...(its.minion === null || its.minion === own.minion ? {} : { minion: its.minion }),
  };
  return Object.keys(chosen).length === 0 ? [] : [{ kind: 'skill-choices', skill, ...chosen }];
};

/** The weapon sets are a piece of their own: one the first build has no weapon for is refused, and the gems are not. */
const pairPieces = (
  pair: Pair,
  sides: { readonly first: BuildFacts; readonly other: BuildFacts },
): readonly Piece[] => {
  const { mine, theirs, effects } = pair;
  const skill = skillId(mine.position, mine.effects.indexOf(effects[0] ?? '') + 1);
  const [own, its] = [weaponSetsOf(mine.weaponSets), weaponSetsOf(theirs.weaponSets)];
  const skills = effects.map((effect) => mine.skills[mine.effects.indexOf(effect)] ?? effect);
  const name = skills.join(' and ');
  const changes = [
    ...gemPairs(mine, theirs).flatMap((gems) => gemChange(skill, gems)),
    ...choiceChanges(skill, pair, sides),
  ];
  return [
    ...(changes.length === 0
      ? []
      : [
          {
            ...{ name: `${name} as they have it: ${gemNames(theirs)}`, changes },
            ...({ about: unknownText(theirs), from: 'build' } as const),
          },
        ]),
    ...(its === null || String(own) === String(its)
      ? []
      : [
          {
            name: `${name} in the weapon sets they use it in: ${its.join(' and ')}`,
            ...({ about: [], from: 'build' } as const),
            changes: [{ kind: 'weapon-sets', skill, sets: its } as const],
          },
        ]),
  ];
};

/** A gem this PoB does not know counts for nothing in either build, so no change carries it. */
const asPaired = ({ position, effects, gems }: SkillGroup, { lost }: Pick<BuildFacts, 'lost'>) => {
  const known = gems.filter(({ name }) => !lost.gems.includes(name));
  return {
    ...{ place: position, effects, gems: known },
    supports: known.filter(({ support }) => support).map(({ name }) => name),
    unknown: gems.filter((gem) => !known.includes(gem)).map(({ name }) => name),
  };
};

type PairedGroup = SkillGroup & ReturnType<typeof asPaired>;

const unknownText = ({ unknown }: PairedGroup): readonly string[] =>
  unknown.length === 0 ? [] : [`Without what this PoB does not know: ${listOf(unknown)}`];

const groupName = ({ skills, gems, position }: SkillGroup): string => {
  const names = skills.length > 0 ? skills : gems.map(({ name }) => name);
  return names.length === 0 ? `an empty group at ${String(position)}` : names.join(' and ');
};

const gemNames = ({ gems }: SkillGroup): string => listOf(gems.map(({ name }) => name));

const newGroup = (group: PairedGroup): Piece => {
  const sets = weaponSetsOf(group.weaponSets);
  return {
    name: `Skill only they have: ${gemNames(group)}`,
    ...{ about: unknownText(group), from: 'build' },
    changes: [
      {
        kind: 'skill-group',
        gems: group.gems.map((gem) => ({ name: gem.name, ...stateOf(gem) })),
        // Both are what a new group has, and PoB itself takes it off one it cannot run in.
        ...(sets === null || sets.length === 2 ? {} : { weaponSets: sets }),
      },
    ],
  };
};

const isOwnGroup = ({ enabled, grantedBy, gems }: SkillGroup): boolean =>
  enabled && grantedBy === null && gems.length > 0;

const whyNoPiece = (group: SkillGroup): string =>
  group.grantedBy === null
    ? `${groupName(group)}, switched off there`
    : `${groupName(group)}, granted by ${plainText(group.grantedBy)}`;

const skillParts = (first: BuildFacts, other: BuildFacts): Part => {
  const viewsOf = (facts: BuildFacts): readonly PairedGroup[] =>
    facts.skillGroups.map((group) => ({ ...group, ...asPaired(group, facts) }));
  const { pairs, onlyMine, onlyTheirs } = pairSkills(viewsOf(first), viewsOf(other));
  const counts = pairs.flatMap(({ mine, theirs }) =>
    pairedBy(mine.gems, theirs.gems, ({ name }) => name)
      .pairs.filter(isBoth)
      .filter((gem) => gem.mine.count !== gem.theirs.count)
      .map(
        (gem) =>
          `the count of ${gem.mine.name}: yours ${String(gem.mine.count)}, theirs ${String(gem.theirs.count)}`,
      ),
  );
  const own = onlyTheirs.filter(isOwnGroup);
  return {
    pieces: [...pairs.flatMap((pair) => pairPieces(pair, { first, other })), ...own.map(newGroup)],
    onlyMine: onlyMine.map((group) => `Skill: ${groupName(group)}`),
    onlyTheirs: onlyTheirs
      .filter((group) => !own.includes(group) && group.gems.length > 0)
      .map((group) => `Skill: ${whyNoPiece(group)}`),
    lacks: own.map(groupName),
    notCarried: counts,
  };
};

const isSameTree = (game: Game, first: BuildFacts, other: BuildFacts): boolean => {
  const formOf = ({ identity, passives }: BuildFacts): string =>
    JSON.stringify([
      ...[identity.treeVersion, identity.className, identity.ascendancy],
      // Both builds are measured with the quest rewards of one.
      passives.allocated.filter(({ isQuestReward }) => !isQuestReward),
    ]);
  const jewelsOf = ({ items }: BuildFacts): readonly EquippedItem[] =>
    items.filter(({ slot }) => TREE_SOCKET.test(slot));
  const [mine, theirs] = [jewelsOf(first), jewelsOf(other)];
  return (
    formOf(first) === formOf(other) &&
    mine.length === theirs.length &&
    mine.every((jewel) =>
      theirs.some((each) => each.slot === jewel.slot && isSameItem(game, jewel, each)),
    )
  );
};

const treePiece = (game: Game, first: BuildFacts, { id, stage, facts }: Other): Part => {
  if (isSameTree(game, first, facts)) {
    return {};
  }
  const [own, its] = [first.identity, facts.identity];
  const name = `The whole tree: ${String(its.passives)} passives and ${String(its.ascendancyPassives)} of ${its.ascendancy === '' ? 'no ascendancy' : its.ascendancy}, with its jewels`;
  if (own.className !== its.className) {
    const message = `their tree starts at the ${its.className}, yours at the ${own.className}: a tree does not go to another class`;
    return {
      pieces: [{ name, about: [], from: 'build', refused: { code: 'does-not-fit', message } }],
    };
  }
  const about =
    own.treeVersion === its.treeVersion
      ? []
      : [`Two versions of the tree: yours ${own.treeVersion}, theirs ${its.treeVersion}`];
  const from = { kind: 'tree', fromBuildId: id } as const;
  const changes = [stage === undefined ? from : { ...from, stage }];
  return { pieces: [{ name, about, from: 'build', changes }] };
};

export const optionValueText = (value: PobValue): string =>
  value === '' ? 'nothing' : plainText(String(value));

const configParts = (
  first: BuildFacts,
  other: BuildFacts,
  differences: readonly OptionDifference[],
): Part => {
  const titled = pairedBy(
    first.config.customMods,
    other.config.customMods,
    ({ title }) => title,
  ).pairs;
  const blockOf = (title: string): string => `Custom modifiers "${plainText(title)}"`;
  return {
    pieces: [
      ...differences.map(({ option, label, mine, theirs }): Piece => ({
        name: `Config ${label} (${option}): ${optionValueText(theirs)} for ${optionValueText(mine)}`,
        ...{ about: [], from: 'config' },
        changes: [{ kind: 'config', option, value: theirs }],
      })),
      ...titled.flatMap(({ mine, theirs }): readonly Piece[] =>
        theirs === null || (mine?.text === theirs.text && mine.enabled === theirs.enabled)
          ? []
          : [
              {
                name: `${blockOf(theirs.title)}, typed by hand${theirs.enabled ? '' : ' and off'}: ${plainText(theirs.text)}`,
                ...{ about: [], from: 'config' },
                changes: [
                  {
                    ...{ kind: 'custom-mods', title: theirs.title, text: theirs.text },
                    on: theirs.enabled,
                  },
                ],
              },
            ],
      ),
    ],
    onlyMine: titled.flatMap(({ mine, theirs }) =>
      mine !== null && theirs === null ? [blockOf(mine.title)] : [],
    ),
  };
};

const NAME_LENGTH = 200;
const shortName = (name: string): string =>
  name.length <= NAME_LENGTH ? name : `${name.slice(0, NAME_LENGTH - 4)} ...`;

/** `config` holds the values that differ and that the first build reads. */
export const piecesOf = (
  game: Game,
  first: BuildFacts,
  { other, config }: { readonly other: Other; readonly config: readonly OptionDifference[] },
): Pieces => {
  const parts = [
    itemParts(game, first, other.facts),
    skillParts(first, other.facts),
    treePiece(game, first, other),
    configParts(first, other.facts, config),
  ];
  return {
    pieces: parts.flatMap(({ pieces = [] }) =>
      pieces.map((piece) => ({ ...piece, name: shortName(piece.name) })),
    ),
    onlyMine: parts.flatMap(({ onlyMine = [] }) => onlyMine),
    onlyTheirs: parts.flatMap(({ onlyTheirs = [] }) => onlyTheirs),
    lacks: [...new Set(parts.flatMap(({ lacks = [] }) => lacks))],
    notCarried: parts.flatMap(({ notCarried = [] }) => notCarried),
  };
};

type TreePut = {
  /** The other build as PoB saved it: a raw file can name passives PoB drops. */
  readonly asked: string;
  /** The first build with that tree on it. */
  readonly after: Measured;
  readonly level: number;
  readonly game: Game;
};

/** The tree as a candidate once it was put on: refused when a part of it is not there, marked when it takes points the level does not give (R38). */
export const treeCandidate = (
  candidate: Extract<ListRow, { readonly changes: unknown }>,
  { asked, after, level, game }: TreePut,
): ListRow => {
  const missing = missingParts(treeParts(asked), treeParts(after.xml));
  if (missing.length > 0) {
    const message = `Path of Building did not hold the whole tree, so it is not measured. Not there after it was put on: ${missing.join(', ')}`;
    return { name: candidate.name, refused: { code: 'not-applied', message } };
  }
  const marks = pointsOver(after, level, game).map(
    ({ of, over }) => `needs ${String(over)} more ${of} than your level gives`,
  );
  return { ...candidate, marks: [...candidate.marks, ...marks] };
};
