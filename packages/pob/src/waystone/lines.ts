// Reads the copied lines of a waystone against the table (S41 R38): each modifier with what it sets in PoB, or why nothing is set.
import { treatmentOf, type OpenEffect } from './table.ts';

/** What a modifier sets, its rolls filled in. */
export type Effect =
  | { readonly kind: 'line'; readonly text: string }
  | Extract<OpenEffect, { readonly kind: 'condition' | 'curse' }>
  | (Extract<OpenEffect, { readonly kind: 'extra' }> & { readonly percent: number })
  | { readonly kind: 'penetration'; readonly percent: number };

/** One modifier of a waystone. */
export type ReadModifier = {
  /** As copied. One over two lines keeps its line break. */
  readonly line: string;
  /** Its words and rolls without the rest of a copy: equal texts are equal modifiers. */
  readonly text: string;
} & (
  | { readonly kind: 'loot' | 'not-measured' }
  | { readonly kind: 'sets'; readonly effects: readonly Effect[] }
);

const NUMBER = /[+-]?\d+(?:\.\d+)?/g;
// The range behind a roll in a copy with the descriptions: `28(26-30)%`, `-4(-4--3)%`.
const RANGE = /(?<=\d)\(-?[\d.]+--?[\d.]+\)/g;
// What the game writes behind a line: `— Unscalable Value`, `(desecrated)`.
const TAIL = / (?:— .*|\([a-z]+\))$/;

const textOf = (line: string): string => line.trim().replace(TAIL, '').replaceAll(RANGE, '');

/** The words of a modifier with each number as #, as the table has them. */
export const wordingOf = (text: string): string => text.replaceAll(NUMBER, '#');

const withRoll = (text: string, roll: number): string =>
  text.replace('+#', roll < 0 ? String(roll) : `+${String(roll)}`).replace('#', String(roll));

const filled = (
  open: OpenEffect,
  [first = 0, second = 1]: readonly number[],
): readonly Effect[] => {
  switch (open.kind) {
    case 'line':
      return [{ kind: 'line', text: withRoll(open.text, first) }];
    case 'condition':
    case 'curse':
      return [open];
    case 'extra':
      return [{ ...open, percent: first }];
    case 'penetration':
      return [{ kind: 'penetration', percent: first }];
    case 'pause': {
      const less = `${String((100 * first) / second)}% less damage`;
      return [
        { kind: 'line', text: less },
        { kind: 'line', text: `Minions deal ${less}` },
      ];
    }
  }
};

const readOne = (line: string, text: string): ReadModifier => {
  // A line the table does not know can be anything, so it is never called safe.
  const treatment = treatmentOf(wordingOf(text)) ?? { kind: 'not-measured' };
  if (treatment.kind !== 'sets') {
    return { line, text, kind: treatment.kind };
  }
  const rolls = Array.from(text.matchAll(NUMBER), ([roll]) => Number(roll));
  return { line, text, kind: 'sets', effects: filled(treatment.sets, rolls) };
};

/** The modifiers in the order of the lines. No line is dropped but an empty one. */
export const readModifiers = (lines: readonly string[]): readonly ReadModifier[] => {
  const left = lines.flatMap((line) => line.split(/\r?\n/)).filter((line) => line.trim() !== '');
  const read: ReadModifier[] = [];
  for (let at = 0; at < left.length; at += 1) {
    const [first = '', second] = left.slice(at, at + 2);
    const both = second === undefined ? null : `${textOf(first)}\n${textOf(second)}`;
    if (both !== null && treatmentOf(wordingOf(both)) !== null) {
      read.push(readOne(`${first}\n${String(second)}`, both));
      at += 1;
    } else {
      read.push(readOne(first, textOf(first)));
    }
  }
  return read;
};
