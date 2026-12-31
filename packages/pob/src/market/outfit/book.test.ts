// @layer unit. What is answered of the measured sets while other states of the build are still to be measured, and after it.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { valueOf } from '../../answers/value.ts';
import { NO_NUMBERS } from '../../measure/no-numbers.ts';
import type { MeasuredRow, Row } from '../../measure/row.ts';
import { wearing } from '../slot.testkit.ts';
import { SetBook } from './book.ts';
import { item } from './sets.testkit.ts';
import { SetState } from './states.ts';

const row = (score: number): MeasuredRow => ({
  ...{ ...NO_NUMBERS, name: 'a set', changes: [], marks: [] },
  ...{ status: 'measured', reason: null, score },
});

const lateRow = (): Row => ({
  ...{ ...NO_NUMBERS, name: 'a set', changes: [], marks: [], status: 'not-measured' },
  reason: { code: 'engine-timeout', message: 'over 60 s' },
});

const DOWN = 'the banner is down';
const bookOf = (
  states: readonly string[],
  stats: ConstructorParameters<typeof SetBook>[0]['ruler']['stats'] = [],
): SetBook => {
  const base = wearing([]);
  return new SetBook({
    ask: { hold: [], later: false, budget: DivineSchema.parse(3), top: 3 },
    ...{ base, control: row(0), ruler: { stats } },
    states: states.map(
      (name) =>
        new SetState({ state: { name, changes: [] }, row: row(0), base, hold: [], later: false }),
    ),
  });
};

describe('the sets of a run', () => {
  const [belt, gloves] = [[item('Belt', 'good')], [item('Gloves', 'fair')]];

  it('wait for the other states, and are answered once they held there', () => {
    const book = bookOf([DOWN]);
    expect(book.isWaiting()).toBe(false);

    const set = book.keep(belt, row(0.5));
    expect(book.chosen()).toEqual([]);
    expect(book.isWaiting()).toBe(true);
    expect(book.unproven()).toEqual([set]);

    book.tell(set, [{ name: DOWN, figures: [], broken: [] }]);
    expect(book.chosen().map(({ set: { items } }) => items)).toEqual([belt]);
    expect([book.isWaiting(), book.unproven(), book.isOpen()]).toEqual([false, [], false]);
  });

  it('give way to the next one when they break something there, which holds back no step of the order', () => {
    const book = bookOf([DOWN]);
    const [best, next] = [book.keep(belt, row(0.5)), book.keep(gloves, row(0.4))];

    book.tell(best, [{ name: DOWN, figures: [], broken: [{ what: 'Life', text: 'Life is 1' }] }]);

    expect(book.unproven()).toEqual([next]);
    const told = book.known().find(({ items }) => items === belt);
    expect(told?.broken.map(({ text }) => text)).toEqual([`Life is 1 with ${DOWN}`]);
    expect(told === undefined ? null : book.isStep(told)).toBe(true);
  });

  it('count those with no numbers there apart from those that break something', () => {
    const book = bookOf([DOWN]);
    const [best, next] = [book.keep(belt, row(0.5)), book.keep(gloves, row(0.4))];
    const late = { name: DOWN, figures: [], broken: [], noNumbers: 'over 60 s' };

    book.tell(best, [late]);
    expect(book.refusedThere()).toEqual({
      ...{ measured: 0, broken: null, blind: { sets: 1, state: DOWN, why: 'over 60 s' } },
    });
    expect([book.chosen(), book.isOpen()]).toEqual([[], true]);

    const what = 'Life under 5';
    book.tell(next, [{ name: DOWN, figures: [], broken: [{ what, text: 'Life is 1' }] }]);
    expect(book.refusedThere()).toMatchObject({
      ...{ measured: 1, broken: { sets: 1, most: { state: DOWN, what, sets: 1 } } },
      blind: { sets: 1 },
    });
  });

  it('are open while a better one that a guess speaks against was not measured there', () => {
    const [name, slot] = ['FireResistTotal', 'Ring 1'];
    const fire = (score: number, to: number): MeasuredRow => ({
      ...row(score),
      moved: [{ name, from: valueOf(110), to: valueOf(to) }],
    });
    const made = wearing([]);
    const more = Object.entries({ [name]: 110, FireResist: 75, MissingFireResist: 0 });
    const base = { ...made, outputs: new Map([...made.outputs, ...more]) };
    const asked = { hold: [], later: false } as const;
    const book = new SetBook({
      ask: { ...asked, budget: DivineSchema.parse(3), top: 3 },
      ...{ base, control: row(0), ruler: { stats: [] } },
      states: [
        new SetState({ state: { name: DOWN, changes: [] }, row: fire(0, 85), base, ...asked }),
      ],
    });
    book.keep([item(slot, 'sure')], row(0.05));
    // Each takes 20 of the 10 to spare there, and 8 of the 12 are measured all the same.
    for (let i = 0; i < 12; i += 1) {
      book.keep([item(slot, `doubted${String(i)}`)], fire(0.5 - i / 100, 90));
    }
    let measured = 0;
    for (let next = book.unproven(); next.length > 0; next = book.unproven()) {
      for (const set of next) {
        const isSure = set.items[0]?.id === 'sure';
        measured += 1;
        const broken = isSure ? [] : [{ what: 'Fire', text: 'Fire' }];
        book.tell(set, [{ name: DOWN, figures: [], broken }]);
      }
    }

    expect([measured, book.chosen()[0]?.set.items[0]?.id]).toEqual([9, 'sure']);
    expect(book.isOpen()).toBe(true);
  });

  it('tell what a hit pool would add without its limit, and the limit', () => {
    const pool = { stat: 'TotalEHP', label: 'Effective hit pool', weight: 0.5 } as const;
    const book = bookOf([], [{ ...pool, lessIsBetter: false, gainAtMost: 1 }]);
    const column = { ...pool, from: valueOf(100), to: valueOf(500), relative: 4 } as const;

    const set = book.keep(belt, { ...row(0.5), columns: [{ ...column, baseIsZero: false }] });

    expect([book.caps, set.pools]).toEqual([[0.5], [2]]);
  });

  it('leave out one that came back with no numbers', () => {
    const book = bookOf([]);

    const late = book.keep(belt, lateRow());

    expect(late).toMatchObject({ score: null, broken: [{ text: 'over 60 s' }] });
    expect(book.isStep(late)).toBe(false);
    expect([book.chosen(), book.isWaiting()]).toEqual([[], false]);
  });
});
