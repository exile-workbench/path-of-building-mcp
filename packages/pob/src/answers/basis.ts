// What the numbers of an answer stand on: one block, the same in every answer that holds a number.
import type { Game } from '@exile-workbench/contracts';
import type { BuildSource, PobBuild, PobVersions } from '../builds/build.ts';
import { allSkillsTo } from '../changes/build-words.ts';
import { firstOf } from '../commands/words.ts';
import type {
  BuildFacts,
  ConfigFacts,
  Enemy,
  MainSkill,
  PobValue,
  SetList,
  Trigger,
} from '../engine/protocol.ts';
import { notCountedOf } from './not-counted.ts';
import { squireBasis, squireBasisRows } from './squire.ts';
import type { SquireBasis } from './squire.ts';
import { numberText, plainText } from './value.ts';

/** A config option and the value PoB counts it at. */
type SetOption = { readonly option: string; readonly value: PobValue };

/** The assumptions of the config whose source the character does not show. */
export type UnsourcedAssumptions = {
  /** Looked for on the character and not found. */
  readonly noSource: readonly SetOption[];
  /** The source table does not know them, so nothing was looked for. */
  readonly notChecked: readonly SetOption[];
};

/** The active set of one list, and how many the list holds. */
type ActiveSet = { readonly title: string; readonly of: number };

export type Basis = {
  readonly game: Game;
  readonly pobVersion: string;
  readonly commit: string;
  readonly treeVersion: string;
  readonly build: { readonly id: string; readonly label: string; readonly source: BuildSource };
  readonly character: {
    readonly className: string;
    readonly ascendancy: string;
    readonly level: number;
  };
  readonly sets: {
    readonly tree: ActiveSet;
    readonly items: ActiveSet;
    readonly skills: ActiveSet;
    readonly config: ActiveSet;
  };
  /** The four active sets are no stage of the build. */
  readonly mixesStages: boolean;
  readonly questRewards: BuildFacts['passives']['questRewards'];
  readonly mainSkill: MainSkill | null;
  /** The skills on another weapon set than the main one that could run on its set. Absent = none. */
  readonly otherSetSkills?: readonly string[];
  readonly flasks: { readonly on: readonly string[]; readonly off: readonly string[] };
  readonly enemy: Enemy & {
    readonly states: readonly SetOption[];
    /** The states PoB assumes: they stand at its own default, the build holds none of them. */
    readonly assumed: readonly SetOption[];
  };
  /** Modifiers the author typed into the config: PoB counts them, the character does not have them. */
  readonly typedMods: readonly string[];
  readonly assumptions: UnsourcedAssumptions | 'not checked';
  /** Absent = no worn line does what no number holds. */
  readonly notCounted?: readonly string[];
  /** Absent = the build has none. */
  readonly squire?: SquireBasis;
};

/** Every answer with a number is one of these: the numbers never travel without what they stand on. */
export type WithBasis<Numbers> = { readonly basis: Basis; readonly numbers: Numbers };

// PoB's own name of a set with no title (`vendor/pob2/src/Modules/Build.lua:904`).
const UNTITLED = 'Default';

const activeTitle = ({ active, all }: SetList): string => {
  const title = all.find((set) => set.id === active)?.title ?? '';
  return title === '' ? UNTITLED : title;
};

const linksOf = (title: string): readonly string[] =>
  /\{([0-9A-Za-z,]+)\}/u.exec(title)?.[1]?.split(',') ?? [];

/**
 * The active sets are one stage when the other lists hold the tree's title or share one `{link}` mark with it. A
 * list of one set belongs to every stage, but the tree has to match, as in PoB's GetLoadoutByName.
 */
export const mixesStages = ({ trees, items, skills, config }: BuildFacts['sets']): boolean => {
  const others = [items, skills, config].filter((list) => list.all.length > 1).map(activeTitle);
  const tree = activeTitle(trees);
  const oneTitle = others.every((title) => title === tree);
  const oneLink = linksOf(tree).some((link) =>
    others.every((title) => linksOf(title).includes(link)),
  );
  return !oneTitle && !oneLink;
};

const activeSet = (list: SetList): ActiveSet => ({
  title: plainText(activeTitle(list)),
  of: list.all.length,
});

// PoB's option names for what the enemy is or suffers. Its level and preset have a line of their own.
const ENEMY_OPTION =
  /^(?:conditionEnemy|multiplierEnemy|enemy(?!Level$|IsBoss$)|multiplier\w+OnEnemy$)/u;

const enemyStates = ({
  input,
  defaults,
}: ConfigFacts): {
  readonly states: readonly SetOption[];
  readonly assumed: readonly SetOption[];
} => {
  const all = [...input]
    .filter(([option, value]) => value !== false && ENEMY_OPTION.test(option))
    .map(([option, value]) => ({ option, value }))
    .sort((a, b) => (a.option < b.option ? -1 : 1));
  return {
    states: all.filter(({ option }) => !defaults.includes(option)),
    assumed: all.filter(({ option }) => defaults.includes(option)),
  };
};

const typedMods = ({ customMods }: ConfigFacts): readonly string[] =>
  customMods
    .filter((mods) => mods.enabled)
    .flatMap((mods) => mods.text.split('\n').map(plainText))
    .filter((line) => line !== '');

const flaskNames = ({ flasks }: BuildFacts, state: 'on' | 'off'): readonly string[] =>
  flasks
    .filter((flask) => flask.on === (state === 'on'))
    .map((flask) => `${plainText(flask.name)} (${flask.slot})`);

/** `assumptions` reads "not checked" until `withAssumptions` says what was found. */
export const basisOf = (build: PobBuild, facts: BuildFacts, versions: PobVersions): Basis => {
  const { className, ascendancy, level, treeVersion } = facts.identity;
  const notCounted = build.game === 'poe2' ? notCountedOf(facts.items) : [];
  return {
    game: build.game,
    pobVersion: versions.pobVersion,
    commit: versions.commit,
    treeVersion,
    build: { id: build.id, label: build.label, source: build.source },
    character: { className, ascendancy, level },
    sets: {
      tree: activeSet(facts.sets.trees),
      items: activeSet(facts.sets.items),
      skills: activeSet(facts.sets.skills),
      config: activeSet(facts.sets.config),
    },
    mixesStages: mixesStages(facts.sets),
    questRewards: facts.passives.questRewards,
    mainSkill: facts.mainSkill,
    ...(facts.otherSetSkills === undefined ? {} : { otherSetSkills: facts.otherSetSkills }),
    flasks: { on: flaskNames(facts, 'on'), off: flaskNames(facts, 'off') },
    enemy: { ...facts.enemy, ...enemyStates(facts.config) },
    typedMods: typedMods(facts.config),
    assumptions: 'not checked',
    ...(notCounted.length === 0 ? {} : { notCounted }),
    ...squireBasis(facts),
  };
};

export const withAssumptions = (basis: Basis, assumptions: UnsourcedAssumptions): Basis => ({
  ...basis,
  assumptions,
});

const GAME_NAMES = { poe1: 'Path of Exile 1', poe2: 'Path of Exile 2' } as const;
const COMMIT_SHOWN = 10;
const TYPED_MODS_SHOWN = 10;

const listText = (items: readonly string[]): string =>
  items.length === 0 ? 'none' : items.join('; ');

const optionText = ({ option, value }: SetOption): string => {
  const shown = typeof value === 'number' ? numberText(value) : plainText(String(value));
  return value === true ? option : `${option} = ${shown}`;
};

const optionsText = (options: readonly SetOption[]): string => listText(options.map(optionText));

const sourceText = (source: BuildSource): string => {
  switch (source.kind) {
    case 'file':
      return `loaded from the file ${source.path}`;
    case 'code':
      return 'loaded from an export code';
    case 'xml':
      return 'loaded from an XML text';
    case 'change':
      return `made by a change of build ${source.parent}`;
    case 'import':
      return 'imported from a character';
    case 'link':
      return `loaded from a link of ${source.site}`;
    case 'ladder':
      return `loaded from the ladder archive, as of ${source.asOf}`;
  }
};

const setText = ({ title, of }: ActiveSet): string =>
  of > 1 ? `"${title}", one of ${String(of)}` : `"${title}", the only one`;

const weaponSetText = ({ weaponSet }: MainSkill): string =>
  weaponSet === null ? 'weapon set not known' : `on weapon set ${String(weaponSet)}`;

const triggerText = ({ by, counted, note }: Trigger): string => {
  const how = {
    triggered: ', not cast by hand',
    'self-cast': ', but Path of Building counts it as cast by hand',
    'not said': ', and it does not say how it counts the rate',
  } as const;
  const name = by ?? 'something Path of Building does not name';
  const said = note === null ? '' : ` ("${note}")`;
  return `triggered by ${name}${how[counted]}${said}`;
};

const skillText = (skill: MainSkill | null, game: Game): string =>
  skill === null
    ? 'none is set in this build'
    : [
        skill.name,
        ...(skill.part === null ? [] : [`part "${skill.part}"`]),
        ...(skill.stages === null ? [] : [`counted at ${String(skill.stages)} stages`]),
        ...(skill.minion === null ? [] : [`minion ${skill.minion}`]),
        ...(game === 'poe2' ? [weaponSetText(skill)] : []),
        ...(skill.trigger === null ? [] : [triggerText(skill.trigger)]),
      ].join(', ');

const SKILLS_SHOWN = 10;

/** PoB counts an aura or a curse with the gear of the set it runs on, so on the other one it reads weaker or stronger than he plays it. */
const otherSetRows = ({ mainSkill, otherSetSkills = [] }: Basis): readonly string[] => {
  const set = mainSkill?.weaponSet ?? null;
  if (set === null || otherSetSkills.length === 0) {
    return [];
  }
  const names = firstOf(otherSetSkills.map(plainText), SKILLS_SHOWN);
  const change = set === 1 || set === 2 ? `. ${allSkillsTo(set)}` : '';
  return [
    `Skills on the other weapon set, counted without what set ${String(set)} gives them, and what they reserve is not counted unless they reserve on every set: ${names}${change}`,
  ];
};

const flaskRows = ({ on, off }: Basis['flasks']): readonly string[] =>
  on.length + off.length === 0
    ? ['Flasks and charms: the build holds none']
    : [
        `Flasks and charms counted as on: ${listText(on)}`,
        `Flasks and charms that are off and give nothing: ${listText(off)}`,
      ];

const typedModsRows = (mods: readonly string[]): readonly string[] => {
  const left = mods.length - TYPED_MODS_SHOWN;
  const shown = [
    ...mods.slice(0, TYPED_MODS_SHOWN),
    ...(left > 0 ? [`and ${String(left)} more, see \`show\` with part config`] : []),
  ];
  return mods.length === 0
    ? []
    : [`Modifiers typed into the config by hand, not on the character: ${listText(shown)}`];
};

const assumptionRows = (assumptions: Basis['assumptions']): readonly string[] =>
  assumptions === 'not checked'
    ? ['Config assumptions with no source on the character: not checked, `check-config` does it']
    : [
        `Config assumptions with no source found on the character: ${optionsText(assumptions.noSource)}`,
        ...(assumptions.notChecked.length === 0
          ? []
          : [
              `Config assumptions whose source was not checked: ${optionsText(assumptions.notChecked)}`,
            ]),
      ];

/** PoB 2 counts a quest reward only as a passive of the tree: one that is missing makes the numbers too low. */
const questRows = ({ questRewards, treeVersion }: Basis): readonly string[] => {
  if (questRewards === null) {
    return [];
  }
  const { taken, of, asLines } = questRewards;
  if (asLines !== undefined) {
    return [
      `Quest rewards: ${String(taken)} of ${String(of)} count as modifiers, the tree ${treeVersion} has no passive for them`,
    ];
  }
  if (of === 0) {
    return [
      `Quest rewards: none is counted, this Path of Building has none on the tree ${treeVersion}: life, mana, resistances, spirit and charm slots can be too low`,
    ];
  }
  const rest =
    taken === of ? '' : ', the others give nothing here though the character may have them';
  return [`Quest rewards: ${String(taken)} of the ${String(of)} on the tree are taken${rest}`];
};

const MIXED =
  'WARNING: the active tree, items, skills and config are not one stage, the numbers mix stages';

/** The block line by line, one fact a line. What weakens the numbers stands first. */
export const basisRows = (basis: Basis): readonly string[] => {
  const { build, character, sets, enemy, game } = basis;
  const ascendancy = character.ascendancy === '' ? 'no ascendancy' : character.ascendancy;
  return [
    'What these numbers stand on:',
    ...(basis.mixesStages ? [MIXED] : []),
    ...assumptionRows(basis.assumptions),
    ...typedModsRows(basis.typedMods),
    `Build: ${build.id} "${plainText(build.label)}", ${sourceText(build.source)}`,
    `Game: ${GAME_NAMES[game]}`,
    `Path of Building: ${basis.pobVersion}, commit ${basis.commit.slice(0, COMMIT_SHOWN)}`,
    `Passive tree version: ${basis.treeVersion}`,
    `Character: level ${String(character.level)} ${character.className}, ${ascendancy}`,
    `Tree: ${setText(sets.tree)}`,
    ...questRows(basis),
    `Item set: ${setText(sets.items)}`,
    `Skill set: ${setText(sets.skills)}`,
    `Config set: ${setText(sets.config)}`,
    `Main skill: ${skillText(basis.mainSkill, game)}`,
    ...otherSetRows(basis),
    ...squireBasisRows(basis.squire),
    ...(basis.notCounted ?? []).map((row) => `Not counted: ${row}`),
    ...flaskRows(basis.flasks),
    `Enemy: level ${String(enemy.level)}, boss preset "${enemy.boss}"`,
    `Enemy states set in the config: ${optionsText(enemy.states)}`,
    ...(enemy.assumed.length === 0
      ? []
      : [
          `Enemy states at the default of Path of Building, not set in the build: ${optionsText(enemy.assumed)}`,
        ]),
  ];
};

export const basisText = (basis: Basis): string => basisRows(basis).join('\n');
