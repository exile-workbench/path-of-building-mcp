// The lines of an item's text after PoB's own cleaning, each at its roll, and which of them differ between two texts (S43 R26, R39, E12).
import type { Game } from '@exile-workbench/contracts';
import { cleanedByPob } from '../market/price/names.ts';

export type TextLine = {
  /** The cleaned line as it stands in the text, its tags and its range included. */
  readonly written: string;
  /** What the line says at its roll, without tags. */
  readonly shown: string;
  /** Two lines of one shape are the same line with other values. */
  readonly shape: string;
  /** 'name' = rarity, name and base. 'property' = what PoB keeps beside the lines, for example 'LevelReq: 50'. 'mark' = for example 'Corrupted'. */
  readonly kind: 'name' | 'property' | 'line' | 'mark';
};

/** One line with both texts. Null = that item has no such line. */
export type LineDifference = { readonly mine: string | null; readonly theirs: string | null };

/** The same, with what is known of the lines. */
export type LinePair = { readonly mine: TextLine | null; readonly theirs: TextLine | null };

// `escapeGGGString`: `[Fire|Fire Damage]` is a link in the game's own text.
const unlinked = (line: string): string => line.replaceAll(/\[(?:[^[\]|]+\|)?([^[\]|]+)\]/gu, '$1');

const cleaned = (game: Game, text: string): readonly string[] =>
  cleanedByPob(game, text)
    .split('\n')
    .map((line) => unlinked(line.trim()))
    .filter((line) => line !== '');

const OPPOSITE = [
  ['increased', 'reduced'],
  ['reduced', 'increased'],
  ['more', 'less'],
  ['less', 'more'],
] as const;

const decimalsOf = (number: string): number => number.split('.')[1]?.length ?? 0;

const rounded = (value: number, decimals: number): number => {
  const power = 10 ** decimals;
  // The inner rounding takes off what the binary form adds to a half.
  const size = Math.round(Number((Math.abs(value) * power).toFixed(6))) / power;
  return value < 0 ? -size : size;
};

type Range = { readonly sign: string; readonly min: string; readonly max: string };

const rolled = ({ sign, min, max }: Range, roll: number): string => {
  const size = Number(min) + roll * (Number(max) - Number(min));
  const decimals = Math.max(decimalsOf(min), decimalsOf(max));
  const value = rounded(sign === '-' ? -size : size, decimals);
  return sign === '+' && value > 0 ? `+${String(value)}` : String(value);
};

const RANGE = /([+-]?)\((-?[\d.]+)-(-?[\d.]+)\)/gu;

// `itemLib.applyRange`: one roll counts for each range of the line, a list gives each its own, and none is 0.5 (E12).
const atRoll = (line: string, rolls: readonly number[]): string =>
  [...line.matchAll(RANGE)]
    .reduce(
      (text, [range, sign = '', min = '', max = ''], place) =>
        text.replace(range, () =>
          rolled({ sign, min, max }, rolls[rolls.length === 1 ? 0 : place] ?? 0.5),
        ),
      line,
    )
    .replaceAll(
      /-(\d+(?:\.\d+)?%) (increased|reduced|more|less)\b/gu,
      (_, number: string, word: string) =>
        `${number} ${OPPOSITE.find(([from]) => from === word)?.[1] ?? word}`,
    );

const tagsOf = (written: string): string => /^(?:\{[^{}]*\})+/u.exec(written)?.[0] ?? '';

const shownOf = (written: string): string => {
  const tags = tagsOf(written);
  const line = written
    .slice(tags.length)
    .trim()
    .replace(/ - Unscalable Value$/u, '')
    .replace(/ \([a-z]+\)$/u, '')
    // The game's own text has the value before its range or its base: `15(10-20)`, `47(40)`.
    .replaceAll(/(\d)\(-?[\d.]+(?:--?[\d.]+)?\)/gu, '$1');
  const rolls =
    /\{range:([\d.,-]+)\}/u
      .exec(tags)?.[1]
      ?.split(',')
      .map((roll) => Number(roll)) ?? [];
  return `${tags.includes('{disabled}') ? 'disabled: ' : ''}${atRoll(line, rolls)}`;
};

const MARK =
  /^(?:Twice Corrupted|Corrupted|Mirrored|Split|Sanctified|Unmodifiable|Foil Unique.*|[A-Z]\w+ Item)$/u;

/** Whether a line of an item text names a state of the item, for example 'Corrupted'. */
export const isMark = (line: string): boolean => MARK.test(line);

const PROPERTY = /^(?:[A-Z][\w ()]*: |-{8}$|Requires )/u;

// PoB's own text has every modifier behind `Implicits:`. A text out of the game has no such line.
const kindOf = (line: string, at: number, implicits: number): TextLine['kind'] => {
  if (isMark(line)) {
    return 'mark';
  }
  const isProperty = implicits === -1 ? PROPERTY.test(line) : at <= implicits;
  return isProperty ? 'property' : 'line';
};

// How many lines at the top say the rarity and the name. A plain or magic item has its base inside its one name.
const namesIn = (lines: readonly string[]): number => {
  const rarity = lines.findIndex((line) => line.startsWith('Rarity: '));
  return rarity + (/: (?:NORMAL|MAGIC)$/iu.test(lines[rarity] ?? '') ? 2 : 3);
};

/** The lines of an item's text, one for each that is not blank, after PoB's cleaning. */
export const itemLines = (game: Game, text: string): readonly TextLine[] => {
  const lines = cleaned(game, text);
  const names = namesIn(lines);
  const implicits = lines.findIndex((line) => line.startsWith('Implicits:'));
  return lines.map((written, at) => {
    if (at < names) {
      return { written, shown: written, shape: `name ${String(at)}`, kind: 'name' };
    }
    const kind = kindOf(written, at, implicits);
    if (kind === 'property') {
      return { written, shown: written, shape: `${written.split(':')[0] ?? ''}:`, kind };
    }
    const shown = shownOf(written);
    return { written, shown, shape: shown.replaceAll(/[+-]?\d+(?:\.\d+)?/gu, '#'), kind };
  });
};

/** The item's name and its base, as one text. */
export const itemNameOf = (game: Game, text: string): string =>
  itemLines(game, text)
    .filter(({ kind, written }) => kind === 'name' && !/^(?:Rarity|Item Class): /u.test(written))
    .map(({ written }) => written)
    .join(', ');

// The properties that are part of what the item is. The others tell of one copy or follow from the rest.
const OWN_PROPERTIES = [
  'Quality',
  'Catalyst',
  'CatalystQuality',
  'Rune',
  'Sockets',
  'Intangibility',
  'Memory Strands',
  'Talisman Tier',
] as const;
// What PoB writes of its own when a text does not say it: two values are a difference, a missing one is none.
const DERIVED_PROPERTIES = [
  'ArmourBasePercentile',
  'EvasionBasePercentile',
  'EnergyShieldBasePercentile',
  'WardBasePercentile',
  'Radius',
  'Limited to',
  'Cluster Jewel Skill',
  'Cluster Jewel Node Count',
] as const;
const isOneOf = (names: readonly string[], { shape, kind }: TextLine): boolean =>
  kind === 'property' && names.some((name) => shape === `${name}:`);

const numbersIn = (list: string): readonly number[] =>
  (list.match(/\d+/gu) ?? []).map((digits) => Number(digits));

// The variants and the version that count: the chosen ones, else the last of the list, as PoB does.
const chosenIn = (
  lines: readonly TextLine[],
): { readonly variants: readonly number[]; readonly version: number } => {
  const valuesOf = (name: RegExp): readonly string[] =>
    lines.filter(({ shape }) => name.test(shape)).map(({ written }) => written);
  const chosen = valuesOf(/^Selected (?:Alt )?Variant/u).flatMap(
    (line) => numbersIn(line).at(-1) ?? [],
  );
  const version = valuesOf(/^Selected Version:/u).flatMap(numbersIn)[0];
  return {
    variants: chosen.length > 0 ? chosen : [valuesOf(/^Variant:/u).length],
    version: version ?? valuesOf(/^Version:/u).length,
  };
};

const listedIn = (written: string, tag: RegExp): readonly number[] | null => {
  const list = tag.exec(tagsOf(written))?.[1];
  return list === undefined ? null : numbersIn(list);
};

/** The lines that say what the item does: those of its chosen variant, its marks and its own properties. */
export const effectiveLines = (game: Game, text: string): readonly TextLine[] => {
  const lines = itemLines(game, text);
  const { variants, version } = chosenIn(lines);
  return lines.filter((line) => {
    const { kind, written } = line;
    const isSaid = kind === 'line' || kind === 'mark';
    const says = isSaid || isOneOf([...OWN_PROPERTIES, ...DERIVED_PROPERTIES], line);
    const inVariant = listedIn(written, /\{variant:([\d,]+)\}/u);
    const inVersion = listedIn(written, /\{version:([\d,]+)\}/u);
    return (
      says &&
      (inVariant === null || inVariant.some((id) => variants.includes(id))) &&
      (inVersion === null || inVersion.includes(version))
    );
  });
};

// What is left of `lines` when each of `others` takes its equal away.
const without = (
  lines: readonly TextLine[],
  others: readonly TextLine[],
  by: 'shown' | 'written',
): readonly TextLine[] => {
  const left = others.map((line) => line[by]);
  return lines.filter((line) => {
    const at = left.indexOf(line[by]);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
};

/** The lines of two texts that differ, in the order of the first. Two lines of one shape are one line with two values. Another order of lines is no difference here. */
export const linePairs = (
  mine: readonly TextLine[],
  theirs: readonly TextLine[],
  by: 'shown' | 'written',
): readonly LinePair[] => {
  const left = [...without(theirs, mine, by)];
  const pairs = without(mine, theirs, by).map((line): LinePair => {
    const at = left.findIndex(({ shape, kind }) => shape === line.shape && kind === line.kind);
    return { mine: line, theirs: at === -1 ? null : (left.splice(at, 1)[0] ?? null) };
  });
  return [...pairs, ...left.map((line): LinePair => ({ mine: null, theirs: line }))];
};

/** The lines that say something else in the two texts, at their rolls. Empty = the same lines. */
export const effectiveDifferences = (
  game: Game,
  mine: string,
  theirs: string,
): readonly LineDifference[] =>
  linePairs(effectiveLines(game, mine), effectiveLines(game, theirs), 'shown')
    .filter((pair) => {
      const isBoth = pair.mine !== null && pair.theirs !== null;
      const line = pair.mine ?? pair.theirs;
      return isBoth || line === null || !isOneOf(DERIVED_PROPERTIES, line);
    })
    .map((pair) => ({ mine: pair.mine?.shown ?? null, theirs: pair.theirs?.shown ?? null }));
