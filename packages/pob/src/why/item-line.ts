// The line of an item or a passive that made a modifier of PoB (S44 "The answer as data"): told when exactly one fits, never guessed.
import { plainText } from '../answers/value.ts';
import type { OffLine, ReadLine } from '../engine/explain-request.ts';
import type { BuildFacts } from '../engine/protocol.ts';

/** PoB's name of a modifier as words: 'FireDamage' reads "Fire Damage". */
export const modifierWords = (modifier: string): string =>
  modifier
    .replaceAll(/([a-z\d])([A-Z])/gu, '$1 $2')
    .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1 $2')
    .trim();

/** A line that does not count now has no value. */
type Made = Pick<OffLine, 'modifier' | 'source'> & Partial<Pick<ReadLine, 'value' | 'follows'>>;

const only = (lines: readonly string[]): string | null =>
  lines.length === 1 ? (lines[0] ?? null) : null;

const speaksOf = (line: string, modifier: string): boolean =>
  modifierWords(modifier)
    .toLowerCase()
    .split(' ')
    .every((word) => line.toLowerCase().includes(word));

/** The lines that print the size of the modifier. One that is a multiple of a stat prints another number. */
const ofSize = (lines: readonly string[], { value, follows = [] }: Made): readonly string[] =>
  typeof value === 'number' && follows.length === 0
    ? lines.filter((line) =>
        (line.match(/\d+(?:\.\d+)?/gu) ?? []).some((figure) => Number(figure) === Math.abs(value)),
      )
    : lines;

/** Null when none or several can have made it. */
export const madeBy = (made: Made, { passives }: BuildFacts): string | null => {
  const { source, modifier } = made;
  if (source.kind === 'item') {
    // The engine has left out every line that cannot have made it.
    const lines = source.lines.map(plainText);
    return only(lines) ?? only(ofSize(lines, made));
  }
  if (source.kind !== 'passive') {
    return null;
  }
  const lines = passives.allocated.find(({ id }) => id === source.id)?.lines.map(plainText) ?? [];
  const spoken = lines.filter((line) => speaksOf(line, modifier));
  return only(lines) ?? only(ofSize(spoken, made));
};
