// @layer unit
// S44 "The answer as data", `lines[].text`: the line behind a modifier is told when exactly one fits.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { ReadSource } from '../engine/explain-request.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { madeBy, modifierWords } from './item-line.ts';
import { fromPassive, readLine } from './why.testkit.ts';

const ring = (...lines: readonly string[]): ReadSource => ({
  ...{ kind: 'item', name: 'Doom Loop', slots: ['Ring 1'], lines },
});

const { facts } = corpusState('p2-flameblast');
const withPassive = (...lines: readonly string[]): BuildFacts => ({
  ...facts,
  passives: {
    ...{ asked: [4], unknown: [], questRewards: null },
    allocated: [
      {
        ...{
          id: 4,
          name: 'Deep Well',
          type: 'Notable',
          ascendancy: null,
          isQuestReward: false,
          choice: null,
          weaponSet: 0,
        },
        lines,
      },
    ],
  },
});

describe('the line behind a modifier', () => {
  it('of an item is the one the engine left, or the one that prints its size', () => {
    const life = (value: number, source: ReadSource, follows: readonly string[] = []) =>
      madeBy(readLine(value, 'Life', { source, follows }), facts);
    expect(life(60, ring('+60 to maximum Life'))).toBe('+60 to maximum Life');
    expect(life(60, ring('+60 to maximum Life', '+70 to maximum Life'))).toBe(
      '+60 to maximum Life',
    );
    expect(life(60, ring('+60 to maximum Life', '+60 to maximum Life'))).toBeNull();
    expect(life(60, ring())).toBeNull();
    // 60 = twice 30 here: that another line prints it says nothing.
    const multiple = ring('+30 to maximum Life per Power Charge', '+60 to maximum Life');
    expect(life(60, multiple, ['per Power Charge'])).toBeNull();
  });

  it('of a passive is the one that speaks of the modifier, and none when two do', () => {
    const fire = (...lines: readonly string[]) =>
      madeBy(
        readLine(10, 'FireDamage', { source: fromPassive(4, 'Deep Well') }),
        withPassive(...lines),
      );
    expect(fire('10% increased Cold Damage', '10% increased Fire Damage')).toBe(
      '10% increased Fire Damage',
    );
    expect(fire('10% increased Fire Damage', '10% increased Fire Damage while Shocked')).toBeNull();
    expect(fire('10% increased Cold Damage', '10% increased Life')).toBeNull();
    expect(madeBy(readLine(10, 'Life', { source: fromPassive(9, 'Elsewhere') }), facts)).toBeNull();
  });

  it('reads a name of PoB as words', () => {
    expect(['FireDamage', 'DPSMultiplier', 'Life'].map(modifierWords)).toEqual([
      'Fire Damage',
      'DPS Multiplier',
      'Life',
    ]);
  });
});
