// One ground for two builds (S43 R35, R40, SC9.1): what puts a build on the config, the enemy and the flasks of the other one, and which config values differ in effect.
import { isRead, SKILLS_USED } from '../answers/squire.ts';
import { offValue } from '../config/off-value.ts';
import type { QuestReward } from '../engine/quest-rewards.ts';
import type {
  BuildFacts,
  Change,
  ConfigFacts,
  ConfigOption,
  FlaskSlot,
  PobValue,
} from '../engine/protocol.ts';

/** What of a build its ground is made of. */
export type Standing = Pick<
  BuildFacts,
  'config' | 'flasks' | 'items' | 'enemy' | 'passives' | 'squire'
>;

/** A config option that counts at another value in the two builds. */
export type OptionDifference = {
  readonly option: string;
  readonly label: string;
  readonly mine: PobValue;
  readonly theirs: PobValue;
};

/** The real ones are those the first build reads, also when the other one hides them. */
export type ConfigDifferences = {
  readonly real: readonly OptionDifference[];
  /** Read by the other build alone: on the first one they change nothing. */
  readonly readByTheirs: readonly OptionDifference[];
  /** How many neither reads, those this PoB does not know among them. */
  readonly unread: number;
};

/** A flask, charm or tincture that stands otherwise than its build has it. */
export type FlaskSwitch = Pick<FlaskSlot, 'slot' | 'name' | 'on'>;

export type Ground = {
  /** Never empty, so PoB always saves the build anew after them. */
  readonly changes: readonly Change[];
  readonly switched: readonly FlaskSwitch[];
};

const ENEMY_LEVEL = 'enemyLevel';

// What PoB assumes of the used skills is counted off this build's own Squire, and the other one's has skills of his own.
const assumedFor = ({ placeholder }: ConfigFacts, name: string): PobValue | undefined =>
  name === SKILLS_USED ? undefined : placeholder.get(name);

/** The value set, else the one assumed, else the default. The enemy's level is the one PoB counted with: it takes the character's when none is set. */
const inEffect = ({ config, enemy }: Standing, option: ConfigOption): PobValue =>
  option.name === ENEMY_LEVEL
    ? enemy.level
    : (config.input.get(option.name) ?? assumedFor(config, option.name) ?? offValue(option));

// A value that only PoB assumes follows from the others: it moves with them and is no difference of its own.
const setIn = (a: ConfigFacts, b: ConfigFacts): ReadonlySet<string> =>
  new Set([...a.input.keys(), ...b.input.keys(), ENEMY_LEVEL]);

const optionDifferences = (
  mine: Standing,
  theirs: Standing,
  options: readonly ConfigOption[],
): readonly OptionDifference[] => {
  const names = setIn(mine.config, theirs.config);
  return options
    .filter(({ name }) => names.has(name))
    .map((option) => ({
      ...{ option: option.name, label: option.label },
      ...{ mine: inEffect(mine, option), theirs: inEffect(theirs, option) },
    }))
    .filter((each) => each.mine !== each.theirs);
};

export const configDifferences = (
  mine: Standing,
  theirs: Standing,
  options: readonly ConfigOption[],
): ConfigDifferences => {
  const all = optionDifferences(mine, theirs, options);
  const isReadBy = (build: Standing, name: string): boolean =>
    name === ENEMY_LEVEL || isRead(build, name);
  const rest = all.filter(({ option }) => !isReadBy(mine, option));
  const readByTheirs = rest.filter(({ option }) => isReadBy(theirs, option));
  const known = new Set(options.map(({ name }) => name));
  const unknown = [...setIn(mine.config, theirs.config)].filter(
    (name) =>
      name !== ENEMY_LEVEL &&
      !known.has(name) &&
      mine.config.input.get(name) !== theirs.config.input.get(name),
  );
  return {
    real: all.filter(({ option }) => isReadBy(mine, option)),
    readByTheirs,
    unread: rest.length - readByTheirs.length + unknown.length,
  };
};

const baseOf = ({ items }: Standing, slot: string): string =>
  items.find((item) => item.slot === slot)?.base ?? slot;

// One for one: each that is on in `ground` lights one of its base, the one that burns already before the others.
const flaskSwitches = (build: Standing, ground: Standing): readonly FlaskSwitch[] => {
  const left = ground.flasks.filter(({ on }) => on).map(({ slot }) => baseOf(ground, slot));
  const onFirst = build.flasks.toSorted((a, b) => Number(b.on) - Number(a.on));
  const lit = new Set(
    onFirst.flatMap(({ slot }) => {
      const at = left.indexOf(baseOf(build, slot));
      return at === -1 ? [] : left.splice(at, 1).map(() => slot);
    }),
  );
  return build.flasks
    .filter(({ slot, on }) => lit.has(slot) !== on)
    .map(({ slot, name, on }) => ({ slot, name, on: !on }));
};

/** The quest rewards that give something, as the kind `quest-rewards` takes them. */
const rewardsOf = ({ passives }: Pick<BuildFacts, 'passives'>): readonly QuestReward[] =>
  passives.questRewards?.asLines ??
  passives.allocated.flatMap(({ id, isQuestReward, choice }) =>
    isQuestReward && choice !== 'missing' ? [{ id, ...(choice === null ? {} : { choice }) }] : [],
  );

const haveSameRewards = (a: Standing, b: Standing): boolean =>
  JSON.stringify(rewardsOf(a)) === JSON.stringify(rewardsOf(b));

/** How many of the tree's quest rewards each of two builds has. Null = the same ones. */
export const rewardsApart = (
  mine: Standing,
  theirs: Standing,
): { readonly mine: string; readonly theirs: string } | null => {
  const textOf = ({ passives: { questRewards } }: Standing): string =>
    questRewards === null || questRewards.of === 0
      ? 'none'
      : `${String(questRewards.taken)} of ${String(questRewards.of)}`;
  return haveSameRewards(mine, theirs) ? null : { mine: textOf(mine), theirs: textOf(theirs) };
};

// What a quest gave is a fact of the character, and PoB 2 holds it on the tree.
const rewardChanges = (build: Standing, ground: Standing): readonly Change[] =>
  build.passives.questRewards === null || haveSameRewards(build, ground)
    ? []
    : [{ kind: 'quest-rewards', taken: rewardsOf(ground) }];

/** What puts `build` on the config, the quest rewards, the enemy and the flasks of `ground`. Its modifiers typed by hand stay its own. */
export const groundOf = (
  build: Standing,
  ground: Standing,
  options: readonly ConfigOption[],
): Ground => {
  const switched = flaskSwitches(build, ground);
  return {
    changes: [
      ...rewardChanges(build, ground),
      ...optionDifferences(build, ground, options)
        .filter(({ option }) => option !== ENEMY_LEVEL)
        .map(({ option, theirs: value }): Change => ({ kind: 'config', option, value })),
      // The boss moves the level PoB assumes, so the number stands behind it.
      { kind: 'config', option: ENEMY_LEVEL, value: ground.enemy.level },
      ...switched.map(({ slot, on }): Change => ({ kind: 'flask', slot, on: on ? 'on' : 'off' })),
    ],
    switched,
  };
};
