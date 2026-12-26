// @layer unit. Lists of names in an answer: a name that holds a comma is still one name.
import { describe, expect, it } from 'vitest';
import { firstOf, listOf } from './words.ts';

const PLAIN = ['Blur', 'Heart of Ice', 'Dexterity'] as const;
const WITH_COMMA = ['Judge, Jury, and Executioner', 'Blur', 'Dexterity'] as const;

describe('a list of names', () => {
  it('stands with commas, and with semicolons where a name holds a comma', () => {
    expect(listOf(PLAIN)).toBe('Blur, Heart of Ice, Dexterity');
    expect(listOf(WITH_COMMA)).toBe('Judge, Jury, and Executioner; Blur; Dexterity');
    expect(listOf([])).toBe('');
  });

  it('that is cut stands the same way, and as its caller asks', () => {
    expect(firstOf(PLAIN, 2)).toBe('Blur, Heart of Ice and 1 more');
    expect(firstOf(WITH_COMMA, 2)).toBe('Judge, Jury, and Executioner; Blur and 1 more');
    expect(firstOf(PLAIN, 3, ' / ')).toBe('Blur / Heart of Ice / Dexterity');
  });
});
