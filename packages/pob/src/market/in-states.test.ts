// @layer unit. What is said of found listings in other states of the build, over plain rows.
import { describe, expect, it } from 'vitest';
import { valueOf } from '../answers/value.ts';
import { NO_NUMBERS } from '../measure/no-numbers.ts';
import type { Loss, MeasuredRow, StateRow } from '../measure/row.ts';
import { leadText, lossNote, notHeldTitle, stateNotes, verdictText } from './in-states.ts';

const COLD: Loss = {
  ...{ breaks: true, kind: 'cap', what: 'Cold resistance (%), its cap is 75' },
  ...{ from: valueOf(75), to: valueOf(40) },
} as const;
const inState = (over: Partial<StateRow> = {}): StateRow => ({
  ...{ state: 'down', status: 'measured', reason: null, score: 0.1, columns: [], losses: [] },
  ...{ gains: [], wearable: null, notRead: [], zero: null, assumed: [], ...over },
});
const row = (losses: readonly Loss[], ...inStates: readonly StateRow[]): MeasuredRow => ({
  ...{ ...NO_NUMBERS, name: 'a ring', changes: [], marks: [], losses },
  ...{ status: 'measured', reason: null, score: 0.2, inStates },
});
const LATE = { code: 'engine-timeout', message: 'over 60 s' } as const;

describe('the first line of found listings', () => {
  const best = 'the best measured listing is';

  it('calls a row the best one only where it holds in every state', () => {
    expect(leadText(row([], inState()))).toBe(best);
    expect(leadText(row([COLD], inState()))).toBe(best);
    for (const there of [
      inState({ losses: [COLD] }),
      inState({ status: 'not-measured', reason: LATE, score: null }),
    ]) {
      expect(leadText(row([], there))).toMatch(/^no measured listing that gains holds both/u);
      expect(leadText(row([COLD], there))).toMatch(/^no measured listing/u);
    }
  });

  it('says where it does not hold', () => {
    const late = inState({ status: 'not-measured', reason: LATE, score: null });

    expect(verdictText(row([], inState()))).toBe('and breaks nothing that Path of Building checks');
    expect(verdictText(row([], inState({ losses: [COLD] })))).toBe(
      'but in the state "down" it BREAKS Cold resistance (%), its cap is 75 from 75 to 40',
    );
    expect(verdictText(row([COLD], inState({ losses: [COLD] })))).toBe(
      'but it breaks something: Cold resistance (%), its cap is 75, and it does not hold in the state "down"',
    );
    expect(verdictText(row([], late))).toBe('but it does not hold in the state "down"');
  });
});

describe('the words around the rows', () => {
  it('are those of an answer without states where none was asked for', () => {
    expect(stateNotes({ states: [], ended: 'out of time' })).toEqual([]);
    expect(notHeldTitle({ states: [] })).toBe('Better by the score, and they break something');
    expect(lossNote(row([COLD]))).toBe(', and it breaks something');
    expect(lossNote(row([]))).toBe('');
  });

  it('say that fewer were measured only when the run was cut short', () => {
    const states = [{ state: 'down', assumed: [] }];

    expect(stateNotes({ states, ended: null }).join('\n')).not.toContain('fewer');
    expect(stateNotes({ states, ended: 'out of time' }).at(-1)).toMatch(
      /^A listing takes one measurement more for each state, so fewer of them were measured/u,
    );
  });
});
