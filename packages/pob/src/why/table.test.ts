// @layer unit. S44 R12, AC13: the case of PoB's code is picked by what PoB holds, and an output with no formula is listed or is nothing.
import { describe, expect, it } from 'vitest';
import type { ReadValues } from '../engine/explain-request.ts';
import type { PobValue } from '../engine/protocol.ts';
import type { End } from './formula.ts';
import { asksFor, questionFor, withoutFormula, type TableFormula } from './table.ts';
import { readGroup, readLine, readValues } from './why.testkit.ts';

const formula = (hand: 'main-hand' | 'off-hand'): TableFormula => ({
  outputs: ['Speed'],
  when: [{ value: 'both', holds: hand === 'off-hand' }],
  asks: {
    groups: [
      {
        ...{ id: hand, label: hand, store: 'skill', under: { set: hand, hit: 'any' } },
        ...{ type: 'INC', names: ['Speed'] },
      },
    ],
    values: [{ id: 'both', actor: 'character', of: 'skill-flags', path: ['bothWeaponAttack'] }],
    breakdowns: ['MainHand.Speed'],
  },
  ...{ steps: [], feeds: [] },
});

const endWith = (read: Partial<ReadValues>, speed?: PobValue): End => ({
  outputs: new Map(speed === undefined ? [] : [['Speed', speed]]),
  read: readValues(read),
});

describe('the table of formulas', () => {
  it('reads for every case of an output once, and its own text', () => {
    const table = [formula('off-hand'), formula('main-hand')];
    const { groups, values, breakdowns } = asksFor(table, 'Speed');

    expect(groups.map(({ id }) => id)).toEqual(['off-hand', 'main-hand']);
    expect(values.map(({ id }) => id)).toEqual(['both']);
    expect(breakdowns).toEqual(['Speed', 'MainHand.Speed']);
    expect(asksFor(table, 'Life')).toEqual({ groups: [], values: [], breakdowns: ['Life'] });
  });

  it('refuses one id for two asks', () => {
    const one = formula('main-hand');
    const values = one.asks.values.map((ask) => ({ ...ask, of: 'skill-data' as const }));

    expect(() => asksFor([one, { ...one, asks: { ...one.asks, values } }], 'Speed')).toThrow(
      'the id both',
    );
  });

  it('takes the case that holds, a value PoB lacks counts as false', () => {
    const [two, one] = [formula('off-hand'), formula('main-hand')] as const;
    const picked = (table: readonly TableFormula[], values: ReadValues['values']): unknown =>
      questionFor(table, { output: 'Speed', end: endWith({ values }) })?.formula;

    expect(picked([two, one], new Map([['both', true]]))).toBe(two);
    expect(picked([two, one], new Map([['both', false]]))).toBe(one);
    expect(picked([two, one], new Map())).toBe(one);
    expect(picked([two], new Map())).toBeUndefined();
  });

  it('counts a 0 as held, and takes the case of one number', () => {
    const held = { ...formula('main-hand'), when: [{ value: 'time', holds: true }] };
    const instant = { ...formula('main-hand'), when: [{ value: 'time', equals: 0 }] };
    const picked = (time: number): unknown =>
      questionFor([instant, held], {
        output: 'Speed',
        end: endWith({ values: new Map([['time', time]]) }),
      })?.formula;

    expect(picked(0)).toBe(instant);
    expect(picked(0.8)).toBe(held);
    expect(
      questionFor([held], { output: 'Speed', end: endWith({ values: new Map([['time', 0]]) }) }),
    ).not.toBeNull();
  });

  it('takes the case of a rule that is on or of a sum that is not 0', () => {
    const lucky = { ...formula('main-hand'), when: [{ group: 'rule', holds: true }] };
    const isPicked = (total: number | boolean | null): boolean => {
      const end = endWith({ groups: [readGroup('rule', 'FLAG', { total })] });
      return questionFor([lucky], { output: 'Speed', end }) !== null;
    };

    expect([true, 25].map(isPicked)).toEqual([true, true]);
    expect([false, 0, null].map(isPicked)).toEqual([false, false, false]);
  });
});

describe('an output with no formula', () => {
  const shown = { name: 'Speed', text: ['2.00 (base)'], groups: [], otherTypes: 0 } as const;

  it("is listed with PoB's text and the groups of its window", () => {
    const group = {
      ...readGroup('Speed 1 INC', 'INC', { total: 40, lines: [readLine(40, 'Speed')] }),
      label: 'Cast speed',
    };
    const end = endWith({ breakdowns: [{ ...shown, groups: [group] }] }, 2);

    expect(withoutFormula({ output: 'Speed', end })).toEqual({
      proof: {
        kind: 'listed',
        why: { code: 'no-formula', text: 'there is no formula for Speed here' },
        made: null,
      },
      ...{ settled: null, steps: [], pobText: ['2.00 (base)'] },
      groups: [{ id: 'Speed 1 INC', kind: 'increased', label: 'Cast speed', total: 40 }],
    });
  });

  it('is nothing when PoB has no text and no lines, and when it is no number', () => {
    const empty = { ...shown, text: [] };
    const kindOf = (breakdowns: ReadValues['breakdowns'], value: PobValue): string =>
      withoutFormula({ output: 'Speed', end: endWith({ breakdowns }, value) }).proof.kind;

    expect(kindOf([empty], 2)).toBe('nothing');
    expect(kindOf([shown], true)).toBe('nothing');
    expect(kindOf([{ ...empty, otherTypes: 1 }], 2)).toBe('listed');
    expect(kindOf([shown], Infinity)).toBe('listed');
  });
});
