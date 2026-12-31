// @layer unit. A row in the other states of the build: its place in the order, the state that is worst for it, and the line of each.
import { describe, expect, it } from 'vitest';
import { valueOf } from '../answers/value.ts';
import { stateLines, statesStandOn, worstState } from './in-states.ts';
import { NO_NUMBERS } from './no-numbers.ts';
import { orderRows } from './order.ts';
import type { Column, Loss, MeasuredRow, StateRow } from './row.ts';

const cap = (type: string, to: number, most = 75): Loss => ({
  ...{ breaks: true, kind: 'cap', what: `${type} resistance (%), its cap is ${String(most)}` },
  ...{ from: valueOf(most), to: valueOf(to) },
});
const column = (stat: string, label: string, to: number): Column => ({
  ...{ stat, label, from: valueOf(100), to: valueOf(to), weight: 1 },
  ...{ relative: (to - 100) / 100, baseIsZero: false },
});
const COLUMNS = [
  column('Squire.CombinedDPS', 'Damage', 120),
  column('Squire.TotalEHP', 'Hit pool', 90),
] as const;

const inState = (state: string, over: Partial<StateRow> = {}): StateRow => ({
  ...{ state, status: 'measured', reason: null, score: 0.1, columns: COLUMNS, losses: [] },
  ...{ gains: [], wearable: null, notRead: [], zero: null, assumed: [], ...over },
});
const LATE = { code: 'engine-timeout', message: 'over 60 s' } as const;
const late = (state: string): StateRow =>
  inState(state, { status: 'not-measured', reason: LATE, score: null, columns: [] });

type Given = Partial<Pick<MeasuredRow, 'score' | 'losses' | 'notRead' | 'inStates'>>;

const row = (name: string, over: Given = {}): MeasuredRow => ({
  ...{ ...NO_NUMBERS, name, changes: [], marks: [], columns: COLUMNS },
  ...{ status: 'measured', reason: null, score: 0.2, ...over },
});

describe('the worst state', () => {
  it('is the one in which most breaks that holds as the build is given', () => {
    const inStates = [
      inState('up', { losses: [cap('Cold', 60)] }),
      inState('down', { losses: [cap('Cold', 40), cap('Fire', 64)] }),
      inState('swapped'),
    ];

    expect(worstState(row('ring', { inStates }))).toEqual({
      state: 'down',
      what: 'Cold resistance (%), its cap is 75 from 75 to 40; Fire resistance (%), its cap is 75 from 75 to 64',
    });
  });

  it('is by the score where as much breaks in two', () => {
    const inStates = [0.1, -0.3].map((score) =>
      inState(`score ${String(score)}`, { score, losses: [cap('Cold', 40)] }),
    );

    expect(worstState(row('ring', { inStates }))?.state).toBe('score -0.3');
  });

  it('is none where the same breaks as the build is given, though the cap is another', () => {
    const inStates = [inState('down', { losses: [cap('Cold', 40, 77)] })];

    expect(worstState(row('ring', { losses: [cap('Cold', 60)], inStates }))).toBeNull();
    expect(worstState(row('ring'))).toBeNull();
  });
});

describe('the line of a state', () => {
  it('tells the hit pool beside the score in a table, and every main number of one change', () => {
    const inStates = [inState('down', { losses: [cap('Cold', 40)] }), inState('swapped')];
    const pool = 'Hit pool from 100 to 90 (-10%)';
    const cold = 'BREAKS Cold resistance (%), its cap is 75 from 75 to 40';

    expect(stateLines(row('ring', { inStates }), 'pools')).toEqual([
      `In the state "down": ${cold}; score +10%; ${pool}`,
      `In the state "swapped": breaks nothing; score +10%; ${pool}`,
    ]);
    expect(stateLines(row('ring', { inStates }), 'all')[1]).toBe(
      `In the state "swapped": breaks nothing; score +10%; Damage from 100 to 120 (+20%); ${pool}`,
    );
  });

  it('says why there are no numbers, and what is counted otherwise only there', () => {
    const notRead = ['a line', 'another'];
    const inStates = [late('down'), inState('swapped', { notRead, columns: [] })];

    expect(stateLines(row('ring', { notRead: ['a line'], inStates }), 'pools')).toEqual([
      'In the state "down": not measured, over 60 s',
      'In the state "swapped": breaks nothing; score +10%; PoB counts this without: another',
    ]);
  });

  it('leaves what the state itself is measured with to one line for all rows', () => {
    const states = [
      { state: 'down', assumed: [] },
      { state: 'swapped', assumed: ['on weapon set 1 now: Arc'] },
    ];

    expect(statesStandOn(states)).toEqual([
      'The state "swapped" is measured with: on weapon set 1 now: Arc',
    ]);
  });
});

describe('the order over the states', () => {
  it('puts a row that breaks in one state among those that break, by its own score, and ranks none that was not measured in one', () => {
    const rows = [
      row('holds', { score: 0.1, inStates: [inState('down')] }),
      row('breaks there', {
        score: 0.5,
        inStates: [inState('down', { losses: [cap('Cold', 40)] })],
      }),
      row('late there', { score: 0.9, inStates: [late('down')] }),
      row('breaks', { score: 0.6, losses: [cap('Cold', 40)], inStates: [inState('down')] }),
    ];

    expect(orderRows(rows).map((each) => [each.row.name, each.part, each.figure])).toEqual([
      ['holds', 'clean', 0.1],
      ['breaks', 'breaks', 0.6],
      ['breaks there', 'breaks', 0.5],
      ['late there', 'not-measured', null],
    ]);
  });
});
