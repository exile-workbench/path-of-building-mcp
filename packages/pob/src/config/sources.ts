// Says for every assumption of a build what on the character can produce it, by the source table of its game.
import type { Game } from '@exile-workbench/contracts';
import { HIS_RAGE, isHisSlot, isRead as isReadBy } from '../answers/squire.ts';
import { listOf } from '../commands/words.ts';
import type {
  BuildFacts,
  ConfigOption,
  EquippedItem,
  Gem,
  Passive,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';
import { SOURCES_POE1 } from './sources-poe1.ts';
import type { LinePattern, SourceRule, SourceTable } from './source-rule.ts';
import { SOURCES_POE2 } from './sources-poe2.ts';

/** Why a thing on the character gives nothing now. */
export type SourceOff =
  /** A flask, charm or tincture that is not switched on. */
  | 'switched-off'
  /** A gem or its whole group is disabled, or another item or a passive forbids the item's slot: `offCause` names it. */
  | 'disabled'
  /** It belongs to the weapon set the main skill does not run on. */
  | 'other-weapon-set'
  /** More of the item's kind are worn than PoB counts: `offCause` names the kind and the limit. */
  | 'over-limit'
  /** A jewel whose socket is not allocated, or a slot the character does not have. */
  | 'no-slot'
  /** A support in a group with no skill it could support. */
  | 'nothing-to-support';

export type FoundSource = {
  readonly kind: 'skill' | 'support' | 'item' | 'flask' | 'passive';
  readonly name: string;
  /** The item slot, the skills of the group, or 'passive tree'. */
  readonly where: string;
  /** The line that gives it, null for a gem. */
  readonly line: string | null;
  /** Null = it counts now. */
  readonly off: SourceOff | null;
  /** What turns an item off, for example "Thief's Torment". Null when `off` says it all. */
  readonly offCause: string | null;
  /** 'maybe' = the table or PoB's facts leave open whether it gives the state. */
  readonly certainty: 'gives' | 'maybe';
};

/** A flask or charm is switched by its slot, every other assumption by its option. */
export type AssumptionSubject =
  | { readonly kind: 'config'; readonly option: string }
  | { readonly kind: 'flask'; readonly slot: string };

export type AssumptionState =
  /** On, and something on the character gives it. */
  | 'source'
  /** On, and the table knows the option, but nothing on the character gives it, or `forbiddenBy` takes it away. */
  | 'no-source'
  /** On, and the table does not know the option, or `sources` holds only things that may give it. Never read as "no source". */
  | 'not-checked'
  /** On, and everything that gives it is off now: each of `sources` says why. */
  | 'switched-off'
  /** Off, while something on the character gives it. */
  | 'under-credited'
  /** On, and only play can judge it: print the numbers at each value of `forecastAt`. */
  | 'play';

export type Assumption = {
  readonly subject: AssumptionSubject;
  /** PoB's label of the option, or the flask's name. */
  readonly label: string;
  readonly state: AssumptionState;
  /** The value the calculation uses, null when the option is off. */
  readonly value: PobValue | null;
  /** 'pob' = a default or a placeholder of PoB, which nobody chose. Null when off. */
  readonly setBy: 'player' | 'pob' | null;
  /** What was found, also what is off or only may give it. */
  readonly sources: readonly FoundSource[];
  /** The line that takes the state away from the character. */
  readonly forbiddenBy: FoundSource | null;
  /** Its numbers are a forecast and belong at each of these values. Empty when the build itself decides. */
  readonly forecastAt: readonly PobValue[];
  /** The most the character can have of a count, where PoB knows it. */
  readonly most?: number;
};

const TABLES = { poe1: SOURCES_POE1, poe2: SOURCES_POE2 } as const satisfies Record<
  Game,
  SourceTable
>;

const SUPPORTED_BY = /^socketed gems are supported by level \d+ (.+)$/i;

const lists = (names: string | undefined, name: string): boolean =>
  names !== undefined && names.split(', ').includes(name);

/** The slots of the weapon set not in use: a group bound to one of them gives nothing either. */
const otherSetSlots = (facts: BuildFacts): ReadonlySet<string> =>
  new Set(facts.items.filter((item) => item.use === 'other-weapon-set').map((item) => item.slot));

const groupOff = (facts: BuildFacts, group: SkillGroup): SourceOff | null => {
  const set = facts.mainSkill?.weaponSet ?? null;
  const otherSet = set !== null && group.weaponSets !== null && !group.weaponSets.includes(set);
  if (!group.enabled) {
    return 'disabled';
  }
  return otherSet || (group.slot !== null && otherSetSlots(facts).has(group.slot))
    ? 'other-weapon-set'
    : null;
};

// By its skills, never by its position: that one moves.
const groupName = ({ skills, label }: SkillGroup): string => {
  if (skills.length > 0) {
    return listOf(skills);
  }
  return label === '' ? 'a group with no skill in use' : label;
};

const certaintyOf = (
  rule: SourceRule,
  group: SkillGroup,
  gem: Gem,
): FoundSource['certainty'] | null => {
  if (gem.support) {
    return lists(rule.supports, gem.name) ? 'maybe' : null;
  }
  if (lists(rule.maybeGems, gem.name)) {
    return 'maybe';
  }
  if (!lists(rule.gems, gem.name)) {
    return null;
  }
  const stopped = group.gems.some(
    (other) => other.support && other.enabled && lists(rule.stoppedBy, other.name),
  );
  // PoB lists the skills it made of a group that counts: a gem it made nothing of proves nothing.
  const made = group.skills.length === 0 || group.skills.includes(gem.name);
  return stopped || !made ? 'maybe' : 'gives';
};

/** The skill that summons the Squire: the gems of its group are his. */
const HIS_EFFECT = 'SquireCompanionPlayer';

const gemSources = (rule: SourceRule, facts: BuildFacts): readonly FoundSource[] =>
  facts.skillGroups.flatMap((group) => {
    if (rule.of === 'squire' && !group.effects.includes(HIS_EFFECT)) {
      return [];
    }
    const off = groupOff(facts, group);
    const hasSkill = group.gems.some((gem) => !gem.support && gem.enabled);
    return group.gems.flatMap((gem): readonly FoundSource[] => {
      const certainty = certaintyOf(rule, group, gem);
      if (certainty === null) {
        return [];
      }
      const useless = gem.support && !hasSkill ? 'nothing-to-support' : null;
      return [
        {
          kind: gem.support ? 'support' : 'skill',
          name: gem.name,
          where: groupName(group),
          line: null,
          off: gem.enabled ? (off ?? useless) : 'disabled',
          offCause: null,
          certainty,
        },
      ];
    });
  });

type Line = Omit<FoundSource, 'line' | 'certainty'> & { readonly text: string };

const itemLines = (facts: BuildFacts, whose: 'player' | 'squire'): readonly Line[] => {
  const flasks = new Set(facts.flasks.map((flask) => flask.slot));
  const nameOf = (item: EquippedItem): string =>
    item.name === '' ? item.base : `${item.name}, ${item.base}`;
  return facts.items
    .filter(({ slot }) => isHisSlot(slot) === (whose === 'squire'))
    .flatMap((item) =>
      item.lines.map((line) => ({
        kind: flasks.has(item.slot) ? ('flask' as const) : ('item' as const),
        name: nameOf(item),
        where: item.slot,
        off: item.use === 'on' ? null : item.use,
        offCause: item.useCause,
        // Not only the lines PoB understands: an option exists because PoB cannot tell the state by itself.
        text: line.text,
      })),
    );
};

const passiveLines = (facts: BuildFacts): readonly Line[] => {
  const set = facts.mainSkill?.weaponSet ?? null;
  const offOf = ({ weaponSet }: Passive): SourceOff | null =>
    set === null || weaponSet === null || weaponSet === 0 || weaponSet === set
      ? null
      : 'other-weapon-set';
  return facts.passives.allocated.flatMap((passive) =>
    passive.lines.map((text) => ({
      kind: 'passive' as const,
      name: passive.name,
      where: 'passive tree',
      off: offOf(passive),
      offCause: null,
      text,
    })),
  );
};

const says = (patterns: readonly LinePattern[] | undefined, { text }: Line): boolean =>
  patterns?.some(({ pattern }) => pattern.test(text)) ?? false;

const matching = (
  lines: readonly Line[],
  patterns: readonly LinePattern[] | undefined,
  certainty: FoundSource['certainty'],
): readonly FoundSource[] =>
  lines
    .filter((line) => says(patterns, line))
    .map(({ text, ...found }) => ({ ...found, line: text, certainty }));

/** A support an item gives to the gems in it stands in no group: only the item's line names it. */
const socketedSupports = (rule: SourceRule, lines: readonly Line[]): readonly FoundSource[] =>
  lines
    .filter(({ text }) => lists(rule.supports, SUPPORTED_BY.exec(text)?.[1] ?? ''))
    .map(({ text, ...found }) => ({ ...found, line: text, certainty: 'maybe' }));

type Held = Pick<Assumption, 'value' | 'setBy'>;

const NOT_HELD = { value: null, setBy: null } as const satisfies Held;

// A 0 in a list is a choice like any other: only the first choice of a list with no default means "nothing".
const isOff = ({ type, defaultValue, choices }: ConfigOption, value: PobValue): boolean =>
  type === 'list'
    ? defaultValue === null && value === choices[0]?.value
    : value === false || value === 0 || value === '';

/** What an option holds: the set value, else the one PoB assumes. A value that switches nothing on reads as not held. */
const heldOf = (option: ConfigOption, { config }: BuildFacts): Held => {
  const input = config.input.get(option.name);
  const value = input ?? config.placeholder.get(option.name);
  if (value === undefined || isOff(option, value)) {
    return NOT_HELD;
  }
  return { value, setBy: input === undefined || input === option.defaultValue ? 'pob' : 'player' };
};

type Evidence = Pick<Assumption, 'sources' | 'forbiddenBy'> & {
  /** PoB itself found something that gives the state. */
  readonly isProven: boolean;
};

const evidenceOf = (
  rule: SourceRule,
  facts: BuildFacts,
  { lines, option }: { readonly lines: readonly Line[]; readonly option: string },
): Evidence => ({
  isProven: rule.provenByRead === true && isReadBy(facts, option),
  sources: [
    ...gemSources(rule, facts),
    ...matching(lines, rule.lines, 'gives'),
    ...matching(
      lines.filter((line) => !says(rule.lines, line) && !says(rule.forbids, line)),
      rule.maybeLines,
      'maybe',
    ),
    ...socketedSupports(rule, lines),
  ],
  forbiddenBy: matching(lines, rule.forbids, 'gives').find(({ off }) => off === null) ?? null,
});

const stateWhenOn = (
  rule: SourceRule,
  { sources, forbiddenBy, isProven }: Evidence,
): AssumptionState => {
  const onNow = sources.filter(({ off }) => off === null);
  const looksForSources =
    rule.gems !== undefined || rule.maybeGems !== undefined || rule.lines !== undefined;
  if (forbiddenBy !== null) {
    return 'no-source';
  }
  if (onNow.some(({ certainty }) => isProven || certainty === 'gives')) {
    return rule.play === undefined ? 'source' : 'play';
  }
  if (onNow.length > 0) {
    return 'not-checked';
  }
  if (sources.some(({ off }) => off !== 'nothing-to-support')) {
    return 'switched-off';
  }
  return looksForSources ? 'no-source' : 'play';
};

/** The sources a switched-off option gives away: those that count now and that PoB does not turn on by itself. */
const uncredited = (rule: SourceRule, { sources, forbiddenBy, isProven }: Evidence): boolean => {
  const onNow = sources.filter(
    ({ off, certainty }) => off === null && (isProven || certainty === 'gives'),
  );
  return (
    forbiddenBy === null &&
    rule.pobCounts !== 'all' &&
    !onNow.some(({ name, line }) => line === null && lists(rule.pobCountsGems, name)) &&
    onNow.some(({ line }) => line === null || rule.pobCounts !== 'lines')
  );
};

const forecastAt = (rule: SourceRule, option: ConfigOption): readonly PobValue[] =>
  rule.play === 'choices' ? option.choices.map(({ value }) => value) : (rule.play ?? []);

const flaskAssumptions = (facts: BuildFacts): readonly Assumption[] =>
  facts.flasks.map(({ slot, name, on }) => ({
    subject: { kind: 'flask', slot },
    label: name,
    state: on ? 'source' : 'under-credited',
    value: on ? true : null,
    setBy: on ? 'player' : null,
    sources: [
      {
        kind: 'flask',
        name,
        where: slot,
        line: null,
        off: on ? null : 'switched-off',
        offCause: null,
        certainty: 'gives',
      },
    ],
    forbiddenBy: null,
    forecastAt: [],
  }));

/**
 * Every assumption the numbers rest on, and every one that could be on and is not: the options in PoB's order, then the flasks
 * and charms. What the player switched on is always here. What PoB holds by itself, a list at its default for example, is here
 * only when the table has a row for it. An option PoB does not read, because the one it belongs to is off, is left out.
 */
export const assumptionsOf = (
  game: Game,
  facts: BuildFacts,
  options: readonly ConfigOption[],
): readonly Assumption[] => {
  const lines = {
    player: [...itemLines(facts, 'player'), ...passiveLines(facts)],
    squire: itemLines(facts, 'squire'),
  } as const;
  const mostRage = facts.squire?.rage?.most;
  const byName = new Map(options.map((option) => [option.name, option]));
  const isRead = (rule: SourceRule): boolean => {
    const parent = rule.needs === undefined ? undefined : byName.get(rule.needs);
    return parent === undefined || heldOf(parent, facts).value !== null;
  };
  const ofOption = (option: ConfigOption): readonly Assumption[] => {
    const subject = { kind: 'config', option: option.name } as const;
    const held = heldOf(option, facts);
    const base = { subject, label: option.label, ...held };
    const rule = TABLES[game][option.name];
    if (rule === undefined) {
      return held.setBy === 'player'
        ? [{ ...base, state: 'not-checked', sources: [], forbiddenBy: null, forecastAt: [] }]
        : [];
    }
    if (!isRead(rule)) {
      return [];
    }
    const evidence = evidenceOf(rule, facts, {
      ...{ lines: lines[rule.of ?? 'player'], option: option.name },
    });
    const { sources, forbiddenBy } = evidence;
    const known = {
      ...{ ...base, sources, forbiddenBy, forecastAt: forecastAt(rule, option) },
      ...(option.name === HIS_RAGE && mostRage !== undefined ? { most: mostRage } : {}),
    };
    if (held.value !== null) {
      return [{ ...known, state: stateWhenOn(rule, evidence) }];
    }
    // An unset count beside its switched-on option means "the most": nothing is missing there.
    return rule.needs === undefined && uncredited(rule, evidence)
      ? [{ ...known, state: 'under-credited' }]
      : [];
  };
  return [...byName.values()].flatMap(ofOption).concat(flaskAssumptions(facts));
};
