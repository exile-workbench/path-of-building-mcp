// What an answer says of the Squire, PoE2's companion with gear of his own: whose slot is his, the conditions his numbers take from the config, and what they leave out.
import type {
  BuildFacts,
  Change,
  ConfigFacts,
  EquippedItem,
  PobValue,
} from '../engine/protocol.ts';
import type { HisSkill, SquireFacts, SquireUnmet } from '../engine/squire-facts.ts';
import { numberText, valueOf, valueText } from './value.ts';

/** Before PoB's name of a slot he wears an item in, and before each of his outputs with a point. */
export const HIS_SLOT = 'Squire ';
export const HIS_OUTPUT = 'Squire.';

export const isHisSlot = (slot: string): boolean => slot.startsWith(HIS_SLOT);

/** Whether a change is of what he wears. */
export const isOnHim = (change: Change): boolean => 'slot' in change && isHisSlot(change.slot);

export const HIS_SLOT_NAMES = [
  'Squire Weapon 1',
  'Squire Weapon 2',
  'Squire Helmet',
  'Squire Body Armour',
  'Squire Gloves',
  'Squire Boots',
] as const;

export const hisSlotsText = (): string => HIS_SLOT_NAMES.map((slot) => `\`${slot}\``).join(', ');

export const NO_GEAR = 'the build gives the Squire no gear of his own';

/** PoB's option for how many different skills he used. Not set, or 0, PoB counts those of his own group. */
export const SKILLS_USED = 'squireSkillsUsed';

/** Our fork's option for the hits of one use. Not set, or 0, it counts them by the time of the use. */
const WHIRLING_HITS = 'whirlingAssaultHits';

/** PoB's option for the Rage he has. */
export const HIS_RAGE = 'multiplierMinionRage';

/** Our fork's options for what it cannot tell by itself: with none set it counts nothing. */
const SPIRIT_HITS = 'ancestralSpiritHits';
const SOUL_EATER = 'squireSoulEater';
const PARRIED = 'parryActive';

/** What his numbers hang on, by PoB's option. The player's config is his too, he has none of his own. */
const CONDITIONS = [
  { option: 'linkedToMinion', words: 'a link of the player is on him' },
  { option: 'bannerPlanted', words: 'the banner is planted' },
  { option: PARRIED, words: 'the enemy is Parried' },
  { option: HIS_RAGE, words: 'rage' },
  { option: SPIRIT_HITS, words: 'ancestral spirits of Ancestral Call that hit the main target' },
  { option: SOUL_EATER, words: 'stacks of his Soul Eater' },
  { option: 'minionsConditionFullLife', words: 'he is on full life' },
  { option: 'minionsConditionLowLife', words: 'he is on low life' },
  {
    option: 'squireLowMana',
    words:
      'he is on low mana, though he has none: that he is not is likely, not proven in the game',
  },
  {
    option: 'playerInSquirePresence',
    words:
      "the player stands in his Presence, where the 'Allies in your Presence' lines of his gear count for the player, likely, not proven in the game",
  },
  {
    option: 'squireNotDamagedRecently',
    words:
      'no damage taken for 8 seconds, without which he does not regenerate his 20% of life a second, likely, not proven in the game',
  },
  { option: WHIRLING_HITS, words: 'hits of one Whirling Assault on one target' },
  { option: SKILLS_USED, words: 'different skills used in the past 8 seconds' },
] as const;

/** The options that hold a count: one that is not set is never off. */
const COUNTS: readonly string[] = [SKILLS_USED, WHIRLING_HITS] as const;

/** Those that say it when nothing is counted of them. */
const UNCOUNTED: readonly string[] = [SPIRIT_HITS, SOUL_EATER] as const;

type SquireCondition = {
  readonly option: string;
  readonly words: string;
  readonly value: PobValue;
  /** PoB assumes the value: the build does not set it, or sets a count of 0. */
  readonly isAssumed: boolean;
  /** The most of it he can have, where PoB knows it. */
  readonly of?: number;
};

/** What an item asks for, in words. */
export const NEED_WORDS = {
  level: 'level',
  str: 'Strength',
  dex: 'Dexterity',
  int: 'Intelligence',
} as const;

type HisLack = Omit<SquireUnmet, 'slot'> & { readonly item: EquippedItem };

/** What he wears without the level or the attribute for it, by his own and never the character's. */
export const hisLacks = ({
  squire,
  items,
}: Pick<BuildFacts, 'squire' | 'items'>): readonly HisLack[] =>
  (squire?.unmet ?? []).flatMap(({ slot, ...lack }) => {
    const item = items.find((each) => each.slot === slot);
    return item === undefined ? [] : [{ ...lack, item }];
  });

export type SquireBasis = Omit<SquireFacts, 'read' | 'unmet' | 'rage'> & {
  readonly unmet: readonly (SquireUnmet & { readonly base: string })[];
  /** Those the build or his own pass reads, with the value counted. */
  readonly conditions: readonly SquireCondition[];
};

const isNothing = (value: PobValue | undefined): boolean =>
  value === undefined || value === false || value === 0;

// PoB takes a count of 0 in the config as one that is not set (`vendor/pob2/src/Classes/ConfigTab.lua`, BuildModList).
const counted = (
  option: string,
  { input, placeholder }: ConfigFacts,
): Pick<SquireCondition, 'value' | 'isAssumed'> => {
  const [set, assumed] = [input.get(option), placeholder.get(option)];
  return isNothing(set) && assumed !== undefined
    ? { value: assumed, isAssumed: true }
    : { value: set ?? false, isAssumed: false };
};

/** Whether a number of the build hangs on the option, one of the Squire's too. */
export const isRead = (
  { config, squire }: Pick<BuildFacts, 'config' | 'squire'>,
  option: string,
): boolean => config.read.includes(option) || squire?.read.includes(option) === true;

/** The part of the basis that is his, empty without him. */
export const squireBasis = (facts: BuildFacts): { readonly squire?: SquireBasis } => {
  const { squire, config } = facts;
  if (squire === undefined) {
    return {};
  }
  const { itemSetId, itemSet, skill, disabled, stronger, level, attributes, rage } = squire;
  const unmet = hisLacks(facts).map(({ item, ...lack }) => ({
    ...{ slot: item.slot, base: item.base, ...lack },
  }));
  const conditions = CONDITIONS.filter(({ option }) => isRead(facts, option)).map((each) => ({
    ...each,
    ...counted(each.option, config),
    ...(each.option === HIS_RAGE && rage !== null ? { value: rage.now, of: rage.most } : {}),
  }));
  return {
    squire: {
      ...{ itemSetId, itemSet, skill, disabled, stronger, level, attributes, unmet, conditions },
    },
  };
};

/** `unless` = the option that counts it in a build that reads the option: his conditions tell of it then. `when` = the option such a build reads, which counts only the rest of it. */
const NOT_COUNTED: readonly {
  readonly what: string;
  readonly unless?: string;
  readonly when?: string;
}[] = [
  { what: "charges his gear shares ('Share Charges with Allies in your Presence')" },
  { what: 'powers taken from killed rare monsters' },
  { what: "conditions of his own: he takes the player's config" },
  { what: 'the 2% less damage monsters take for each Soul of his Soul Eater', when: SOUL_EATER },
  { what: 'extra or boosted Tempest Bells of Ancestral Call', when: SPIRIT_HITS },
  { what: 'Parry of Greentusk', unless: PARRIED },
  { what: 'Molten Shower' },
] as const;

export const SUMMON = 'Summon Squire';

/** The change that measures him with another of his skills, as a caller writes it. */
const skillChange = (skill: string): string =>
  JSON.stringify({ kind: 'skill-choices', skill: SUMMON, minion_skill: skill });

/** What a load says of the skill it chose for him, no row when the build names one. */
export const hisSkillRows = (chosen: HisSkill | undefined): readonly string[] => {
  if (chosen === undefined) {
    return [];
  }
  const { skill, damage, others } = chosen;
  const rest = others.map((each) => `${each.skill} (${numberText(each.damage)})`);
  return [
    `The Squire's skill: this load does not say which of his skills is the main one, so the one with the most damage per second is measured, ${skill} (${numberText(damage)}). The others: ${rest.join(', ')}. \`change\` with ${skillChange(others[0]?.skill ?? skill)} measures him with another`,
  ];
};

const ESTIMATES: Readonly<Record<string, string>> = {
  'Whirling Assault':
    'one Whirling Assault is counted at 9 hits on a target that stays in reach, at 8 when the use takes less than 1.7 seconds. The two counts are read out of the game, the limit of 1.7 seconds is likely, and a target that starts out of reach takes fewer: whirlingAssaultHits sets them',
} as const;

const notCounted = (conditions: readonly SquireCondition[]): string =>
  NOT_COUNTED.filter(
    ({ unless, when }) =>
      !conditions.some(({ option }) => option === unless) &&
      (when === undefined || conditions.some(({ option }) => option === when)),
  )
    .map(({ what }) => what)
    .join('; ');

const assumedText = ({ option, words, value }: SquireCondition): string => {
  const which =
    value === 0
      ? 'it takes no skill for him'
      : 'every different skill it takes for him, also one his weapon cannot use';
  return `${words} = ${valueText(valueOf(value))}, ${which} (${option} is not set, or 0)`;
};

const PART_WORDS = [
  ['gem', 'gem'],
  ['socketed', 'gems in it'],
  ['gear', 'gear'],
  ['rest', 'else'],
] as const;

const wearRows = ({ level, attributes, unmet }: SquireBasis): readonly string[] => {
  if (level === null || attributes === null) {
    return [
      'Not known: whether the Squire meets what his items ask for, Path of Building gave no level and no attributes of his',
    ];
  }
  const all = (['str', 'dex', 'int'] as const).map((what) => {
    const { total, from } = attributes[what];
    const parts = PART_WORDS.flatMap(([part, words]) =>
      from[part] === 0 ? [] : [`${words} ${numberText(from[part])}`],
    );
    const words = `${NEED_WORDS[what]} ${numberText(total)}`;
    return parts.length === 0 ? words : `${words} (${parts.join(', ')})`;
  });
  const lacks = unmet.map(
    ({ slot, base, what, need, have }) =>
      `${base} (${slot}) asks for ${NEED_WORDS[what]} ${numberText(need)}, he has ${numberText(have)}`,
  );
  return [
    `The Squire is level ${String(level)} and has ${all.join(', ')}. His items are judged by these, never by the character's own. gem = the level and quality of Summon Squire, else = increases, and what a passive of the character shares with him`,
    ...(lacks.length === 0
      ? []
      : [`The Squire cannot wear now, though the numbers count it: ${lacks.join('; ')}`]),
  ];
};

/** His rows of the basis: no row at all in a build without him. */
export const squireBasisRows = (squire: SquireBasis | undefined): readonly string[] => {
  if (squire === undefined) {
    return [];
  }
  const { itemSet, skill, disabled, stronger, conditions } = squire;
  if (itemSet === null) {
    return [
      `Squire: not measured, ${NO_GEAR}. A \`change\` of the kind \`item\` puts it on him: ${hisSlotsText()}`,
    ];
  }
  const textOf = ({ option, words, value, of }: SquireCondition): string => {
    if (of !== undefined) {
      return `${words} ${numberText(Number(value))} of ${numberText(of)} (${option})`;
    }
    if (isNothing(value) && UNCOUNTED.includes(option)) {
      return `${words}: not counted (${option})`;
    }
    const amount = typeof value === 'number' ? ` = ${numberText(value)}` : '';
    return `${words} (${option}${amount})`;
  };
  const listed = (all: readonly SquireCondition[]): string =>
    all.length === 0 ? 'none' : all.map(textOf).join('; ');
  const assumed = conditions.filter(({ isAssumed }) => isAssumed);
  const set = conditions.filter(({ isAssumed }) => !isAssumed);
  const off = set.filter(({ option, value }) => isNothing(value) && !COUNTS.includes(option));
  const hasOwnHits = set.some(({ option, value }) => option === WHIRLING_HITS && !isNothing(value));
  const unusable = disabled === null ? '' : `, which he cannot use: ${disabled}`;
  const estimate = hasOwnHits ? undefined : ESTIMATES[skill ?? ''];
  return [
    `Squire: his own item set "${itemSet}", measured with ${skill ?? 'no skill'}${unusable}. Path of Building counts him in no release yet, only in an open change (pull request 3009), here with our own corrections read out of the game`,
    ...(stronger === null
      ? []
      : [
          `WARNING: the Squire deals no damage with ${skill ?? 'the measured skill'} as Path of Building counts it, and ${numberText(stronger.damage)} per second with his ${stronger.skill}. \`change\` with ${skillChange(stronger.skill)} measures him with that one`,
        ]),
    ...wearRows(squire),
    `Conditions assumed for the Squire by the config: ${listed(set.filter(({ value }) => !isNothing(value)))}`,
    ...assumed.map((each) => `Assumed for the Squire by Path of Building: ${assumedText(each)}`),
    ...(off.length === 0
      ? []
      : [`Off for the Squire, what hangs on them gives nothing: ${listed(off)}`]),
    `Not counted for the Squire: ${notCounted(conditions)}`,
    ...(estimate === undefined ? [] : [`Rough for the Squire: ${estimate}`]),
  ];
};
