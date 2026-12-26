// What a worn line of PoE2 does in the game and no number of PoB holds, though PoB reads the line (S40 R13): one text a kind of line.
import type { EquippedItem } from '../engine/protocol.ts';
import { plainText } from './value.ts';

/** Overkill damage reaches the enemies beside the killed one. `compare` names it too, where the line is changed. */
export const OVERKILL: {
  readonly pattern: RegExp;
  readonly example: string;
  readonly what: string;
} = {
  pattern: /^deal \d+% of overkill damage to enemies\b/i,
  example: 'Deal 30% of Overkill damage to enemies within 2 metres of the enemy killed',
  what: 'overkill damage goes to the enemies beside a killed one: it helps to clear and adds nothing against one enemy',
} as const;

const LINES = [
  {
    pattern: /^possessed by spirit of the boar$/i,
    what: 'the exploding boars. Counted are its 20% of damage as extra physical, 50% increased magnitude of bleeding and 8% reduced damage taken',
  },
  OVERKILL,
] as const;

/** A row a line of what is worn and in use, the Squire's gear among it. */
export const notCountedOf = (items: readonly EquippedItem[]): readonly string[] =>
  items
    .filter(({ use }) => use === 'on')
    .flatMap(({ slot, lines }) =>
      lines.flatMap(({ text }) =>
        LINES.filter(({ pattern }) => pattern.test(plainText(text))).map(
          ({ what }) => `"${plainText(text)}" (${slot}): ${what}`,
        ),
      ),
    );
