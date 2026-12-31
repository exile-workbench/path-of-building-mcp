// The lines of a caller's own query: words become the trade site's id of the line, or are refused with the nearest lines, and an id becomes words.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { firstOf } from '../commands/words.ts';
import { closest } from '../config/closest.ts';
import type { SiteLines } from './deps.ts';

const NEAREST = 4;
/** How many texts are compared letter by letter: all 14,000 of PoE1 take half a second of the process. */
const COMPARED = 100;
const NAMED = 8;

const NUMBER = /[+-]?(?:#|\d+(?:\.\d+)?)/gu;
/** A range behind its roll, `15(10-20)`, or alone. */
const RANGE = /(\d)?\([\d.-]+\)/gu;
/** The site's own note on a line, for example (Local) or (Jewel): the game prints none. */
const NOTE = / \([^()]*\)$/u;

/** Words as they are compared: one line, no case, a range as its least number. */
const plainOf = (words: string): string =>
  words
    .trim()
    .replaceAll(/\s+/gu, ' ')
    .toLowerCase()
    .replaceAll(RANGE, (range, digit: string | undefined) => {
      const least = Number.parseFloat(range.slice(1));
      return digit ?? (Number.isNaN(least) ? '#' : String(least));
    });

const shapeOf = (plain: string): string => plain.replaceAll(NUMBER, '#');
const signedOf = (plain: string): string => plain.replaceAll(/#|\d+(?:\.\d+)?/gu, '#');
const numbersOf = (plain: string): readonly string[] =>
  Array.from(plain.matchAll(NUMBER), ([number]) => number.replace(/^\+/u, ''));

type SiteLine = { readonly id: string; readonly text: string; readonly plain: string };

/** The class of a line, the first part of its id: explicit, implicit, rune. */
const typeOf = (id: string): string => id.split('.')[0] ?? id;

const quoted = ({ id, text }: Pick<SiteLine, 'id' | 'text'>): string => `${id} "${text}"`;

/** Every line by its shape, and once more by the shape without the site's note. */
const indexOf = (lines: SiteLines): ReadonlyMap<string, readonly SiteLine[]> => {
  const index = new Map<string, SiteLine[]>();
  const put = (plain: string, { id, text }: Pick<SiteLine, 'id' | 'text'>): void => {
    const shape = shapeOf(plain);
    const line = { id, text, plain };
    const known = index.get(shape);
    if (known === undefined) {
      index.set(shape, [line]);
    } else {
      known.push(line);
    }
  };
  for (const [id, texts] of lines) {
    for (const text of texts) {
      const plain = plainOf(text);
      put(plain, { id, text });
      if (NOTE.test(plain)) {
        put(plain.replace(NOTE, ''), { id, text });
      }
    }
  }
  return index;
};

/** A number that belongs to the line, `per 25 Strength`, has to be the same: only its rolls are free. */
const isSame = (asked: string, line: string): boolean => {
  const given = numbersOf(asked);
  return numbersOf(line).every((number, i) => /^-?#$/u.test(number) || number === given[i]);
};

/** The first of the narrower choices that leaves a line. */
const narrowed = (
  lines: readonly SiteLine[],
  ...choices: readonly ((line: SiteLine) => boolean)[]
): readonly SiteLine[] =>
  choices.reduce((left, isChosen) => {
    const chosen = left.filter(isChosen);
    return chosen.length === 0 ? left : chosen;
  }, lines);

export type AskedLine = {
  readonly line: string;
  /** Absent = explicit where the site has the line so. */
  readonly type?: string | undefined;
  /** The limits beside the words, as the site takes them. */
  readonly value?: unknown;
};

export const refused = (
  code: Refusal['code'],
  message: string,
  hint: string,
): { readonly ok: false; readonly error: Refusal } => ({
  ok: false,
  error: { code, message: `${message}. Nothing was searched.`, hint },
});

const LimitSchema = z.coerce.number().optional().catch(undefined);
const LimitsSchema = z.object({ min: LimitSchema, max: LimitSchema }).catch({});

/** The site is asked by `value` alone: a roll or a minus that stands only in the words would be left out without a word. */
const rollRefusal = (
  { line, value }: AskedLine,
  { asked, known }: { readonly asked: string; readonly known: string },
): ReturnType<typeof refused> | null => {
  const given = numbersOf(asked);
  const rolls = numbersOf(known).flatMap((own, i) => {
    const roll = given[i] ?? '';
    const size = Number(roll.replace(/^-/u, ''));
    // A minus of the line itself belongs to it: `-5` is a roll of 5 there.
    const isBelow = own.startsWith('-') !== roll.startsWith('-');
    return /^-?#$/u.test(own) ? [{ isBelow, roll: isBelow ? -size : size }] : [];
  });
  const { min, max } = LimitsSchema.parse(value);
  const limits = [min, max].filter((limit) => limit !== undefined);
  const isBelow = rolls.some((each) => each.isBelow);
  const written = rolls.map(({ roll }) => roll).filter((roll) => !Number.isNaN(roll));
  const isNumberLeft = limits.length === 0 && written.length > 0;
  const isMinusLeft = isBelow && !limits.some((limit) => limit < 0);
  if (!isNumberLeft && !isMinusLeft) {
    return null;
  }
  const what = isNumberLeft ? written.join(' and ') : 'the minus';
  // The site counts a line of several rolls by their average.
  const average = written.reduce((sum, roll) => sum + roll, 0) / written.length;
  const least = written.length === 0 ? -1 : average;
  const limit = isBelow ? `{"max": ${String(least)}}` : `{"min": ${String(least)}}`;
  return refused(
    'bad-arguments',
    `Nothing would ask for ${what} in the words "${line}": the site takes a limit from \`value\` alone`,
    `beside \`line\` write "value": ${limit}, or # in the words for any roll`,
  );
};

const pairsOf = (text: string): ReadonlySet<string> =>
  new Set(Array.from({ length: text.length }, (_, i) => text.slice(i, i + 2)));

/** The texts that share the most letter pairs with the asked one. */
const likeliest = (asked: string, texts: readonly string[]): readonly string[] => {
  const pairs = pairsOf(asked);
  return texts
    .map((text) => {
      const own = [...pairsOf(plainOf(text))];
      const shared = own.filter((pair) => pairs.has(pair)).length;
      return { text, share: shared / (own.length + pairs.size) };
    })
    .sort((a, b) => b.share - a.share)
    .slice(0, COMPARED)
    .map(({ text }) => text);
};

/** The texts nearest to the asked one, each with the classes the site has it in. */
const nearestText = (asked: string, lines: SiteLines): string => {
  const types = new Map<string, Set<string>>();
  for (const [id, texts] of lines) {
    for (const text of texts) {
      types.set(text, (types.get(text) ?? new Set()).add(typeOf(id)));
    }
  }
  const shape = shapeOf(plainOf(asked));
  return closest(shape, likeliest(shape, [...types.keys()]), NEAREST)
    .map((text) => `"${text}" (${[...(types.get(text) ?? [])].join(', ')})`)
    .join('; ');
};

/** Finds the id of a line by its words. The list is put in order at the first line that is asked. */
export const createLineFinder = (
  lines: SiteLines,
): ((asked: AskedLine) => Result<string, Refusal>) => {
  let index: ReturnType<typeof indexOf> | null = null;
  return (asked) => {
    const { line, type } = asked;
    index ??= indexOf(lines);
    const plain = plainOf(line);
    const fits = (index.get(shapeOf(plain)) ?? []).filter(
      (known) => isSame(plain, known.plain) && (type === undefined || typeOf(known.id) === type),
    );
    const chosen = narrowed(
      fits,
      ({ id }) => typeOf(id) === 'explicit',
      // PoE1 has a few pairs told apart by the sign alone.
      (known) => signedOf(known.plain) === signedOf(plain),
    );
    const byId = new Map(chosen.map((known) => [known.id, known]));
    const [first, ...others] = byId.values();
    if (first === undefined) {
      const of = type === undefined ? '' : ` of the type ${type}`;
      return refused(
        'line-not-mapped',
        `The trade site has no line "${line}"${of}`,
        `the nearest lines: ${nearestText(line, lines)}`,
      );
    }
    if (others.length > 0) {
      return refused(
        'line-not-mapped',
        `The words "${line}" fit ${String(byId.size)} lines of the trade site`,
        `ask by the \`id\` of the one that is meant, or for any of them in a group of the type count with \`value.min\` 1: ${firstOf([...byId.values()].map(quoted), NAMED, '; ')}`,
      );
    }
    return (
      rollRefusal(asked, { asked: plain, known: first.plain }) ?? { ok: true, value: first.id }
    );
  };
};

/** What a filter asks for: the site's own words of its id, the class of the line and `notes`. */
export const wordsOfId = (id: string, notes: readonly string[], lines: SiteLines): string => {
  const texts = lines.get(id);
  const [name, known] =
    texts === undefined
      ? [id, "not in Path of Building's list of the site's lines"]
      : [texts.map((text) => `"${text}"`).join(' or '), typeOf(id)];
  return `${name} (${[known, ...notes].join(', ')})`;
};
