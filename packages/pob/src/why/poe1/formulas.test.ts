// @layer unit. S44 R6: a step of a PoE1 formula is told by its label, so no formula has one label on two steps.
import { describe, expect, it } from 'vitest';
import type { TableFormula } from '../table.ts';
import { poe1Formulas } from './formulas.ts';

const labelsTwice = ({ steps }: TableFormula): readonly string[] => {
  const seen = new Set<string>();
  return steps.flatMap(({ label }) => {
    const isTwice = seen.has(label);
    seen.add(label);
    return isTwice ? [label] : [];
  });
};

describe('the PoE1 formulas', () => {
  it('have a label of its own on every step', () => {
    expect([...new Set(poe1Formulas().flatMap(labelsTwice))]).toEqual([]);
  });
});
