// @layer unit. The comparison every e2e test of this folder stands on (the corpus spec C4): the margin, and the three numbers that have none.
import { describe, expect, it } from 'vitest';
import type { PobValue } from '../src/engine/protocol.ts';
import { outputDifferences } from './corpus.testkit.ts';

const compared = (want: PobValue, got: PobValue): readonly string[] =>
  outputDifferences(new Map([['Hit', want]]), new Map([['Hit', got]]));

describe('outputDifferences', () => {
  it.each([
    [28_215, Infinity],
    [Infinity, 28_215],
    [Infinity, -Infinity],
    [-Infinity, 0],
    [NaN, 0],
    [0, NaN],
    [NaN, Infinity],
  ])('names %d against %d', (want, got) => {
    expect(compared(want, got)).toEqual([`Hit: expected ${String(want)}, got ${String(got)}`]);
  });

  it.each([Infinity, -Infinity, NaN])('takes %d as equal to itself', (value) => {
    expect(compared(value, value)).toEqual([]);
  });

  it('takes a number within 1e-9 of the larger one, and tells a missing output from a 0', () => {
    expect(compared(1_000_000_000, 1_000_000_000.5)).toEqual([]);
    expect(compared(1_000_000_000, 1_000_000_002)).toHaveLength(1);
    expect(outputDifferences(new Map([['Hit', 0]]), new Map())).toEqual([
      'Hit: expected 0, got undefined',
    ]);
  });
});
