// The words of a comparison of two builds: what the two columns stand on, the three answers apart, then what each piece is worth, and what differs beside them.
import type { Game } from '@exile-workbench/contracts';
import { lostItemText } from '../answers/headline.ts';
import { hisLacks, isHisSlot, NEED_WORDS } from '../answers/squire.ts';
import { numberOf, numberText, plainText, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import type { BasisChange } from '../commands/basis-changes.ts';
import type { Figure, MovedFigure } from '../commands/moved.ts';
import { firstOf } from '../commands/words.ts';
import type { Measurement } from '../engine/protocol.ts';
import type { Difference } from '../same/difference.ts';
import type { Comparison, Differences } from '../same/same.ts';
import type { ConfigDifferences, FlaskSwitch, OptionDifference } from './basis.ts';
import { poe1Breaks } from './breaks-poe1.ts';
import { poe2Breaks } from './breaks-poe2.ts';
import { isChaosInoculated, itemTitle, wornTitle } from './breaks.ts';
import { optionValueText } from './pieces.ts';
import type { Pieces } from './piece.ts';
import { isOfSets, setRows } from './set-rows.ts';

/** One column of the comparison, as it was measured. */
type Column = {
  /** The id, and the stage where one was asked. */
  readonly title: string;
  /** What PoB or the character's own numbers say does not work in it. */
  readonly problems: readonly string[];
};

/** All that stands before the first piece is measured. Plain data: it is the head of a held run. */
export type Compared = {
  readonly mine: Column;
  readonly theirs: Column;
  /** Whose config, enemy and flasks both columns stand on. */
  readonly ground: 'mine' | 'theirs';
  /** What was switched on the build that was moved to that ground. */
  readonly switched: readonly FlaskSwitch[];
  /** The quest rewards of the two as they were saved. Null = the same ones. */
  readonly questRewards: { readonly mine: string; readonly theirs: string } | null;
  readonly weaponSets: { readonly mine: number | null; readonly theirs: number | null };
  readonly config: ConfigDifferences;
  /** The main numbers, mine before and theirs after. */
  readonly figures: readonly Figure[];
  /** Those that differ. */
  readonly moved: readonly MovedFigure[];
  /** What else the second column stands on otherwise: its tree, its skill, its modifiers by hand. */
  readonly standsOn: readonly BasisChange[];
  /** The other build on its own config, each figure as a line. */
  readonly asSaved: readonly string[];
  readonly typedMods: { readonly mine: readonly string[]; readonly theirs: readonly string[] };
  readonly differences: Comparison;
  /** Null = the caller asked for none. */
  readonly pieces: Pieces | null;
  /** PoB estimates the level after a switch of stages. Null without one. */
  readonly estimatedLevel: number | null;
};

export const breakTable = (game: Game): ReturnType<typeof poe2Breaks> =>
  game === 'poe1' ? poe1Breaks() : poe2Breaks();

// Points that are free, and a figure at the limit of the game: nothing stops working. One the table does not know is told.
const isProblem = (game: Game, warning: string): boolean => {
  const rule = breakTable(game).warnings.find(({ pattern }) => pattern.test(warning));
  return rule === undefined || (rule.meaning !== 'note' && rule.meaning !== 'said elsewhere');
};

const poolAndCapProblems = (game: Game, { outputs }: Measurement): readonly string[] => {
  const { unreserved, resistances } = breakTable(game);
  return [
    ...unreserved.flatMap(({ output, label, least }) => {
      const value = numberOf(outputs, output);
      return value !== null && value < least
        ? [`${label} is ${numberText(value)}, under ${String(least)}`]
        : [];
    }),
    ...resistances.flatMap((type) => {
      const lacks = numberOf(outputs, `Missing${type}Resist`) ?? 0;
      const value = numberText(numberOf(outputs, `${type}Resist`) ?? 0);
      const isUnused = type === 'Chaos' && isChaosInoculated(outputs);
      return isUnused || lacks <= 0
        ? []
        : [`${type} resistance is ${value}%, ${numberText(lacks)} points under its cap`];
    }),
  ];
};

/** What does not work in a build by itself: needs, costs, caps and limits, and what PoB lost of it. */
export const problemsOf = (game: Game, state: Measurement): readonly string[] => {
  const { mainSkill, warnings, items, lost, identity } = state.facts;
  return [
    ...(mainSkill === null ? ['no main skill is set'] : []),
    ...warnings.map(plainText).filter((warning) => isProblem(game, warning)),
    ...poolAndCapProblems(game, state),
    ...items.flatMap((item) => [
      ...(item.requires.level > identity.level && !isHisSlot(item.slot)
        ? [
            `${itemTitle(item)} asks for level ${String(item.requires.level)}, the character has ${String(identity.level)}`,
          ]
        : []),
      ...(item.use === 'disabled' || item.use === 'over-limit'
        ? [`${itemTitle(item)} in ${item.slot} gives nothing: ${item.useCause ?? item.use}`]
        : []),
    ]),
    ...hisLacks(state.facts).map(
      ({ item, what, need, have }) =>
        `${wornTitle(item)} asks for ${NEED_WORDS[what]} ${numberText(need)}, the Squire has ${numberText(have)}`,
    ),
    ...lost.gems.map((gem) => `this PoB does not know the gem ${plainText(gem)}`),
    ...lost.items.map((item) => `this PoB did not take the item ${lostItemText(item)}`),
  ];
};

const section = (title: string, lines: readonly string[]): readonly string[] =>
  lines.length === 0 ? [] : ['', `${title}:`, ...lines.map((line) => `- ${line}`)];

const optionText = ({ option, label, mine, theirs }: OptionDifference): string =>
  `${label} (${option}): yours ${optionValueText(mine)}, theirs ${optionValueText(theirs)}`;

const switchText = ({ name, slot, on }: FlaskSwitch): string =>
  `${plainText(name)} (${slot}) turned ${on ? 'on' : 'off'}`;

const setText = (set: number | null): string => (set === null ? 'not known' : String(set));

type Opening = {
  /** Every config value has a line of its own among the pieces below. */
  readonly isListed: boolean;
};

const OPTIONS_SHOWN = 6;

/** The config values that differ, one line each, or their count where the pieces name them. */
const optionRows = (
  { real, readByTheirs }: ConfigDifferences,
  { isListed }: Opening,
): readonly string[] => {
  if (!isListed) {
    return [
      ...real.map(optionText),
      ...readByTheirs.map(
        (option) => `${optionText(option)}. Only their build reads it, on yours it changes nothing`,
      ),
    ];
  }
  const names = readByTheirs.map(({ option }) => option);
  return [
    ...(real.length === 0
      ? []
      : [`${String(real.length)} config values that yours reads, each with its worth below`]),
    ...(names.length === 0
      ? []
      : [
          `${String(names.length)} more that only their build reads, on yours they change nothing: ${firstOf(names, OPTIONS_SHOWN)}`,
        ]),
  ];
};

/** What the two builds stood on before they were put on one ground: told before any number. */
const groundRows = (compared: Compared, opening: Opening): readonly string[] => {
  const { ground, switched, weaponSets, config, questRewards } = compared;
  const [giver, moved] = ground === 'mine' ? ['yours', 'theirs'] : ['theirs', 'yours'];
  const apart = [
    ...optionRows(config, opening),
    ...(switched.length === 0
      ? []
      : [
          opening.isListed && ground === 'mine'
            ? `${String(switched.length)} flasks and charms, so on ${moved} one for one by their base, those turned off are named below`
            : `flasks and charms, so on ${moved} one for one by their base: ${switched.map(switchText).join('; ')}`,
        ]),
    ...(questRewards === null
      ? []
      : [
          `quest rewards: yours ${questRewards.mine}, theirs ${questRewards.theirs}. They are facts of a character, so both columns and the tree stand on ${giver}`,
        ]),
    ...(weaponSets.mine === weaponSets.theirs
      ? []
      : [
          `the weapon set of the main skill: yours ${setText(weaponSets.mine)}, theirs ${setText(weaponSets.theirs)}, and each stays on its own`,
        ]),
  ];
  const basis = `Both columns stand on the config, the enemy and the flasks of ${giver}`;
  return apart.length === 0
    ? [`${basis}. The two builds stood on the same ones`]
    : [
        `THE TWO BUILDS STOOD ON DIFFERENT GROUND. ${basis}. As they were saved they differ in:`,
        ...apart.map((line) => `- ${line}`),
      ];
};

const worksText = ({ problems }: Column, whose: string): string =>
  problems.length === 0
    ? `- ${whose}: nothing that PoB checks is broken`
    : `- ${whose}, what does not work: ${problems.join('; ')}`;

const withUnit = (value: AnswerValue, unit: string): string =>
  `${valueText(value)}${value.kind === 'computed' ? unit : ''}`;

const numberIn = (value: AnswerValue): number | null =>
  value.kind === 'computed' && typeof value.value === 'number' ? value.value : null;

// Both ends and the distance between them, never one as a share of the other.
const figureText = ({ before, after, unit }: Figure): string => {
  const [mine, theirs] = [withUnit(before.value, unit), withUnit(after.value, unit)];
  if (before.label !== after.label) {
    return `yours ${before.label}: ${mine}; theirs ${after.label}: ${theirs}. Two figures that do not compare`;
  }
  const both = `${after.label}: yours ${mine}, theirs ${theirs}`;
  const [from, to] = [numberIn(before.value), numberIn(after.value)];
  if (from === null || to === null) {
    return both;
  }
  const by = `${numberText(Math.abs(to - from))}${unit === '%' ? ' points' : ''}`;
  return `${both}, ${by} ${to < from ? 'lower' : 'higher'}`;
};

const farRows = ({ figures, moved }: Compared): readonly string[] => {
  const names = new Set(moved.map(({ name }) => name));
  const equal = figures
    .filter(({ name }) => !names.has(name))
    .map(({ after, unit }) => `${after.label} ${withUnit(after.value, unit)}`);
  const of = (direction: MovedFigure['direction'], title: string): readonly string[] => {
    const lines = moved.filter((figure) => figure.direction === direction).map(figureText);
    return lines.length === 0 ? [] : [title, ...lines.map((line) => `- ${line}`)];
  };
  return [
    '3. How far apart are they? Both columns measured by Path of Building now, what theirs is worse in first',
    ...of('worse', 'Worse in theirs:'),
    ...of('not comparable', 'Not to be compared:'),
    ...of('better', 'Better in theirs:'),
    ...(equal.length === 0 ? [] : [`The same in both: ${equal.join('; ')}`]),
  ];
};

/** The three answers to "does this version work", each by itself. */
export const threeAnswers = (compared: Compared): readonly string[] => {
  const { mine, theirs, pieces } = compared;
  const lacks = pieces?.lacks ?? [];
  return [
    '1. Does it function? Needs, costs, caps and limits, as far as PoB checks them:',
    worksText(mine, 'yours'),
    worksText(theirs, 'theirs'),
    ...(lacks.length === 0
      ? []
      : [`- uniques and skills of theirs that yours has not: ${lacks.join('; ')}`]),
    '2. What content is it for? No source says, for either build, so nothing is claimed',
    ...farRows(compared),
  ];
};

const WORDS_SHOWN = 25;

const differenceText = ({ part, place, what, mine, theirs, set }: Difference): string => {
  const where = [part, plainText(place), what].filter((word) => word !== '').join(', ');
  const idle = set?.active === 'no' ? ` (${set.kind} "${plainText(set.title)}", not in use)` : '';
  const end = (value: string | null): string =>
    value === null || value === ''
      ? 'none'
      : firstOf(plainText(value).split(' '), WORDS_SHOWN, ' ');
  return `${where}${idle}: yours ${end(mine)}, theirs ${end(theirs)}`;
};

// With the pieces told, only what they do not say is worth a line: the idle sets, the stage, the character.
const isBesidePieces = ({ part, set }: Difference): boolean =>
  set?.active === 'no' || ['character', 'main-skill'].includes(part);

const ELEMENTS_SHOWN = 12;

const differenceRows = (
  { named, notNamed }: Differences,
  pieces: Pieces | null,
): readonly string[] => {
  const parts = named.filter((each) => !isOfSets(each));
  const elements = notNamed.map(({ element, where }) =>
    where === '' ? element : `${element} at ${plainText(where)}`,
  );
  return [
    ...section(
      pieces === null
        ? 'What differs in the two texts'
        : 'What differs beside the pieces, not measured',
      (pieces === null ? parts : parts.filter(isBesidePieces)).map(differenceText),
    ),
    ...section(
      named.length === 0
        ? 'The two texts are different, in parts this comparison does not name'
        : 'The two texts differ too in parts this comparison does not name',
      elements.length === 0 ? [] : [firstOf(elements, ELEMENTS_SHOWN)],
    ),
  ];
};

/** What has to be read before any number: that they are two builds, and what both stand on. */
export const openingRows = (compared: Compared, opening: Opening): readonly string[] => {
  const { mine, theirs, estimatedLevel, differences } = compared;
  return [
    `Two different builds: yours is ${mine.title}, theirs is ${theirs.title}`,
    ...groundRows(compared, opening),
    ...(differences.kind === 'same' ? [] : setRows(differences.named)),
    ...(estimatedLevel === null
      ? []
      : [
          `The level of theirs is ${String(estimatedLevel)}: PoB estimated it from the passives of that stage`,
        ]),
  ];
};

/** What stands behind the pieces: what has no partner, what is not read, the rest of the texts, the other build as it was saved. */
export const closingRows = (compared: Compared): readonly string[] => {
  const { config, pieces, standsOn, asSaved, typedMods, differences } = compared;
  const { unread } = config;
  return [
    ...section('Only yours', pieces?.onlyMine ?? []),
    ...section('Only theirs and not measured', pieces?.onlyTheirs ?? []),
    ...section('Differs and no change can carry it over, not measured', pieces?.notCarried ?? []),
    ...(unread === 0
      ? []
      : ['', `Config values that differ and that neither build reads: ${String(unread)}`]),
    ...section('Modifiers typed by hand, each counted in its own column alone', [
      ...typedMods.mine.map((line) => `yours: ${line}`),
      ...typedMods.theirs.map((line) => `theirs: ${line}`),
    ]),
    ...(differences.kind === 'same' ? [] : differenceRows(differences, pieces)),
    ...section(
      'Theirs as its author saved it, another basis: on its own config, not to be held against the columns',
      asSaved,
    ),
    ...section(
      'What the column of theirs stands on otherwise than yours, whose basis is below',
      standsOn.map(({ what, before, after }) => `${what}: yours ${before}; theirs ${after}`),
    ),
  ];
};
