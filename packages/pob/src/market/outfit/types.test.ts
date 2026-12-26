// @layer unit. What the answer of `outfit` cannot say, held by its types: numbers for what was not measured, a broken set with no reason.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { MeasuredRow } from '../../measure/row.ts';
import type { Dressed, Outfit, OutfitSet } from './types.ts';

describe('the answer of `outfit`', () => {
  it('has a row for what was measured and a reason for what was not', () => {
    const late = { kind: 'not-measured', why: 'over 60 s' } as const satisfies Dressed;
    expect(Object.keys(late)).toEqual(['kind', 'why']);
    // The compiler judges the rest.
    expectTypeOf<Extract<Dressed, { kind: 'not-measured' }>>().not.toHaveProperty('row');
    expectTypeOf<Extract<Dressed, { kind: 'measured' }>['row']>().toEqualTypeOf<MeasuredRow>();
    expectTypeOf<OutfitSet>().not.toExtend<NonNullable<Outfit['broken']>>();
    expectTypeOf<{ count: number }>().not.toExtend<NonNullable<Outfit['withoutNumbers']>>();
  });
});
