// @layer unit. A set in another state of the build: what the state itself breaks is not held against the set, whatever number it is told with.
import { describe, expect, it } from 'vitest';
import { valueOf } from '../../answers/value.ts';
import type { Measurement } from '../../engine/protocol.ts';
import { NO_NUMBERS } from '../../measure/measure.ts';
import type { Loss, MeasuredRow } from '../../measure/row.ts';
import { wearing } from '../slot.testkit.ts';
import { SetState } from './states.ts';

const cost = (mana: number): Loss => ({
  ...{ breaks: true, kind: 'cost', from: null, to: null },
  what: `not enough unreserved mana to pay for Flameblast (the main skill, which costs ${String(mana)})`,
});

const row = (losses: readonly Loss[], life = 2000): MeasuredRow => ({
  ...{ ...NO_NUMBERS, name: 'a set', changes: [], marks: [], losses },
  ...{ status: 'measured', reason: null, score: 0.1 },
  moved: [{ name: 'Life', from: valueOf(2000), to: valueOf(life) }],
});

/** 2,000 life. */
const base = (): Measurement => {
  const made = wearing([]);
  return { ...made, outputs: new Map([...made.outputs, ['Life', 2000]]) };
};

const stateWith = (own: MeasuredRow, least = 1900): SetState =>
  new SetState({
    ...{ state: { name: 'the banner is down', changes: [] }, row: own, base: base() },
    ...{ hold: [{ stat: 'Life', least }], later: false },
  });

describe('a set in another state', () => {
  it('does not answer for a cost the state itself cannot pay, whatever it is now', () => {
    const { broken } = stateWith(row([cost(40)])).told(row([cost(42)]));

    expect(broken).toEqual([]);
  });

  it('holds a floor the build misses there at 99% of what it has there at least, and says so', () => {
    // 1,900 of the 2,000 as given leave 5%: here that would be a loss of 50 nobody asked for.
    const state = stateWith(row([], 1000));

    expect(state.floors).toEqual([{ stat: 'Life', asked: 1900, has: 1000, least: 990 }]);
    expect(state.told(row([], 991)).broken).toEqual([]);
    expect(state.told(row([], 980)).broken).toMatchObject([
      { text: 'Life is 980, it has to be at least 990' },
    ]);
  });

  it('keeps the smaller room a floor leaves as the build is given', () => {
    expect(stateWith(row([], 1000), 1990).floors).toMatchObject([{ least: 995 }]);
  });

  it('holds an endless figure where the state leaves it endless, and what is left of it where not', () => {
    const endless = (there: number): SetState => {
      const made = { ...base(), outputs: new Map([...base().outputs, ['Life', Infinity]]) };
      const moved = [{ name: 'Life', from: valueOf(Infinity), to: valueOf(there) }];
      return new SetState({
        ...{ state: { name: 'down', changes: [] }, row: { ...row([]), moved }, base: made },
        ...{ hold: [{ stat: 'Life', least: Infinity }], later: false },
      });
    };
    const same = { ...row([]), moved: [] };

    expect(endless(Infinity).floors).toEqual([]);
    expect(endless(1000).floors).toMatchObject([{ has: 1000, least: 990 }]);
    for (const state of [endless(Infinity), endless(1000)]) {
      expect(state.marginsOf(same).every((margin) => margin >= 0)).toBe(true);
    }
  });

  it('holds a floor over what the build has anywhere by what it has there', () => {
    const state = stateWith(row([], 1000), 2500);

    expect(state.floors).toEqual([{ stat: 'Life', asked: 2500, has: 1000, least: 1000 }]);
  });

  it('answers for what it breaks there itself, and for a floor the state still reaches', () => {
    const { broken } = stateWith(row([])).told(row([cost(42)], 1800));

    expect(broken.map(({ text }) => text)).toEqual([
      cost(42).what,
      'Life is 1,800, it has to be at least 1,900',
    ]);
  });
});
