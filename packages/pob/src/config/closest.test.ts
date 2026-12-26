// @layer unit. S40 R18: the names a refusal offers for a misspelt one.
import { describe, expect, it } from 'vitest';
import { closest } from './closest.ts';

const NAMES = [
  'useFrenzyCharges',
  'usePowerCharges',
  'overridePowerCharges',
  'conditionEnemyShocked',
  'conditionShockedEnemyRecently',
] as const;

describe('the closest names', () => {
  it.each([
    { asked: 'usePowerCharge', first: 'usePowerCharges', why: 'a letter is missing' },
    { asked: 'usePwoerCharges', first: 'usePowerCharges', why: 'two letters are swapped' },
    { asked: 'USEPOWERCHARGES', first: 'usePowerCharges', why: 'only the case differs' },
    { asked: 'enemy shocked', first: 'conditionEnemyShocked', why: 'it is a part in words' },
  ])('offers $first first when $why', ({ asked, first }) => {
    expect(closest(asked, NAMES, 3)[0]).toBe(first);
  });

  it('answers as many as asked, a name held twice only once, and equal distances by their letters', () => {
    expect(closest('cat', ['hat', 'bat', 'hat', 'dog'], 2)).toEqual(['bat', 'hat']);
    expect(closest('cat', ['dog'], 3)).toEqual(['dog']);
  });

  it('answers names for an empty one too', () => {
    expect(closest('', ['longer', 'abc'], 1)).toEqual(['abc']);
  });
});
