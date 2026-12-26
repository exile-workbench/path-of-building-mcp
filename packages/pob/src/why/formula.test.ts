// @layer unit. S44 R6: a formula is calculated from the lines as PoB adds, multiplies and rounds. The formulas here are made by hand and know no game.
import { describe, expect, it } from 'vitest';
import type { GroupAsk, ReadLine } from '../engine/explain-request.ts';
import { evaluate, totalOf } from './formula.ts';
import type { Formula, Step, Term } from './formula.ts';
import { readGroup, readLine, readValues } from './why.testkit.ts';

const more = (names: readonly string[]): Pick<GroupAsk, 'type' | 'names'> => ({
  ...{ type: 'MORE', names },
});

describe('what the lines of a group make', () => {
  it('is the sum of flat and increased ones', () => {
    const lines = [readLine(40, 'Life'), readLine(-12.5, 'Life', { depth: 1 })];

    expect(totalOf({ type: 'BASE', names: ['Life'] }, lines)).toBe(27.5);
    expect(totalOf({ type: 'INC', names: ['Life'] }, lines)).toBe(27.5);
  });

  it('rounds the product of each name to 2 decimals', () => {
    // 1.15 x 1.15 = 1.3225, so 1.32 by one name and 1.3225 by two.
    const [one, two] = [readLine(15, 'A'), readLine(15, 'B')];

    expect(totalOf(more(['A']), [one, readLine(15, 'A')])).toBeCloseTo(1.32, 12);
    expect(totalOf(more(['A', 'B']), [one, two])).toBeCloseTo(1.3225, 12);
  });

  it('rounds the same name of the list above by itself', () => {
    const lines = [readLine(15, 'A'), readLine(15, 'A', { depth: 1 })];

    expect(totalOf(more(['A']), lines)).toBeCloseTo(1.3225, 12);
  });

  it('cuts from a name of the exceptions on to its decimals, the names after it included', () => {
    // 1.15555 is cut to 1.1555, and 1.1555 x 1.15 = 1.328825 to 1.3288.
    const lines = [readLine(15.555, 'A', { digits: 4 }), readLine(15, 'B')];

    expect(totalOf(more(['A', 'B']), lines)).toBeCloseTo(1.3288, 12);
    expect(totalOf(more(['B', 'A']), lines)).toBeCloseTo(1.3288, 12);
    expect(totalOf(more(['A']), lines.slice(0, 1))).toBeCloseTo(1.1555, 12);
  });

  it('is the first fixed value that stands, and on or off for a flag', () => {
    const lines = [readLine(7, 'Life'), readLine(9, 'Life')];

    expect(totalOf({ type: 'OVERRIDE', names: ['Life'] }, lines)).toBe(7);
    expect(totalOf({ type: 'OVERRIDE', names: ['Life'] }, [])).toBeNull();
    expect(totalOf({ type: 'FLAG', names: ['Rule'] }, [readLine(true, 'Rule')])).toBe(true);
    // PoB's data sets some rules to a number.
    expect(totalOf({ type: 'FLAG', names: ['Rule'] }, [readLine(1, 'Rule')])).toBe(true);
    expect(totalOf({ type: 'FLAG', names: ['Rule'] }, [])).toBe(false);
  });
});

const number = (value: number): Term => ({
  ...{ label: String(value), from: 'number' },
  number: value,
});

const valueOfStep = (step: Partial<Step> & Pick<Step, 'joined' | 'terms'>): number => {
  const formula: Formula = {
    ...{ outputs: ['Asked'], asks: { groups: [], values: [], breakdowns: [] }, feeds: [] },
    steps: [{ id: 'asked', output: 'Asked', label: 'Asked', ...step }],
  };
  const end = { outputs: new Map([['Half', 50]]), read: readValues() };
  return evaluate({ formula, end, output: 'Asked' }).asked.value;
};

describe('a step', () => {
  it.each([
    ['sum', 17],
    ['product', 60],
    ['quotient', 2.4],
    ['lowest', 5],
    ['highest', 12],
  ] as const)('joins 12 and 5 as a %s to %d', (joined, value) => {
    expect(valueOfStep({ joined, terms: [number(12), number(5)] })).toBe(value);
  });

  it.each([
    ['amount', 50],
    ['percent', 1.5],
    ['rest', 0.5],
    ['share', 0.5],
  ] as const)('takes 50 as %s for %d', (use, value) => {
    const term: Term = { label: 'Half', from: 'output', output: 'Half', use };

    expect(valueOfStep({ joined: 'sum', terms: [term] })).toBe(value);
  });

  it.each([
    ['nearest', 0, 2.5, 3],
    ['nearest', 2, 1.005, 1],
    ['nearest', 0, -2.5, -2],
    ['down', 1, -1.25, -1.3],
    ['cut', 0, -75.9, -75],
  ] as const)('rounds %s to %d decimals: %d is %d', (...[how, digits, from, to]) => {
    const step = { joined: 'sum', terms: [number(from)], round: { how, digits } } as const;

    expect(valueOfStep(step)).toBe(to);
  });

  it('is held by its cap after the rounding and by its floor after the cap', () => {
    const limits = { joined: 'sum', cap: number(75), least: number(1) } as const;

    expect(valueOfStep({ ...limits, terms: [number(83.2)] })).toBe(75);
    expect(valueOfStep({ ...limits, terms: [number(40.5)] })).toBe(40.5);
    expect(valueOfStep({ ...limits, terms: [number(-3)] })).toBe(1);
  });

  it('is no number when PoB holds none for a term, unless the term says what it is then', () => {
    const term: Term = { label: 'Gone', from: 'output', output: 'Gone', use: 'amount' };

    expect(valueOfStep({ joined: 'sum', terms: [term] })).toBeNaN();
    expect(valueOfStep({ joined: 'sum', terms: [{ ...term, absent: 1 }] })).toBe(1);
  });
});

describe('a formula', () => {
  const line: ReadLine = readLine(40, 'Life');
  const formula: Formula = {
    outputs: ['Top', 'Half'],
    asks: {
      groups: [
        {
          id: 'flat',
          label: 'flat',
          store: 'character',
          under: { set: 'none' },
          type: 'BASE',
          names: ['Life'],
        },
      ],
      ...{ values: [], breakdowns: [] },
    },
    steps: [
      {
        ...{ id: 'half', output: 'Half', label: 'Half', joined: 'product' },
        terms: [{ label: 'flat', from: 'group', group: 'flat', use: 'amount' }, number(0.5)],
      },
      {
        ...{ id: 'top', output: 'Top', label: 'Top', joined: 'sum' },
        terms: [{ label: 'Half', from: 'step', step: 'half', use: 'amount' }, number(1)],
      },
    ],
    feeds: [],
  };
  const end = {
    outputs: new Map(),
    read: readValues({ groups: [readGroup('flat', 'BASE', { total: 40, lines: [line] })] }),
  };

  it('is calculated from the asked output down, through the steps it stands on alone', () => {
    const top = evaluate({ formula, end, output: 'Top' });
    const half = evaluate({ formula, end, output: 'Half' });

    expect([...top.steps].map(([id, { value }]) => [id, value])).toEqual([
      ['top', 21],
      ['half', 20],
    ]);
    expect([...half.steps.keys()]).toEqual(['half']);
  });

  it('is calculated without the lines that are left out', () => {
    const without = { lines: new Set([line]), quotients: new Map() };

    expect(evaluate({ formula, end, output: 'Top' }, without).asked.value).toBe(1);
  });

  it('has a step for every output it is asked for', () => {
    expect(() => evaluate({ formula, end, output: 'Other' })).toThrow('no step for Other');
  });
});
