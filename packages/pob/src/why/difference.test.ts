// @layer unit
// S44 R19, AC17: what moved between two ends is told and what stayed is not.
import { describe, expect, it } from 'vitest';
import type { ReadLine } from '../engine/explain-request.ts';
import { differenceOf } from './difference.ts';
import { endOf, step, term } from './ends.testkit.ts';
import type { MovedLine } from './explanation.ts';
import { fromItem, fromPassive, readLine } from './why.testkit.ts';

const ring = (value: number, text: string, name = 'Doom Loop'): ReadLine =>
  readLine(value, 'Life', {
    source: { ...{ kind: 'item', name, slots: ['Ring 1'] }, lines: [text] },
  });
const well = (value: number): ReadLine =>
  readLine(value, 'Life', { source: fromPassive(4, 'Deep Well'), follows: ['per 10 Strength'] });

const told = (lines: readonly MovedLine[]) =>
  lines.map(({ source, line, before, after }) => [
    ...[source.name, source.where, line.text, before, after],
  ]);

describe('two ends', () => {
  it('give only the lines that came, went or changed and the terms that moved', () => {
    const before = endOf({
      lines: {
        flat: [ring(60, '+60 to maximum Life'), ring(5, '+5 to maximum Life'), well(20)],
        inc: [readLine(10, 'Life')],
      },
      steps: [
        step(1000, [
          term('flat', 85, { group: 'flat' }),
          term('increased', 1.1, { group: 'inc' }),
          term('number', 0.41, { label: 'what the enemy lets through', ask: 'ColdEffMult' }),
        ]),
      ],
    });
    const after = endOf({
      life: 1100,
      lines: {
        flat: [ring(5, '+5 to maximum Life'), ring(90, '+90 to maximum Life'), well(24)],
        inc: [readLine(10, 'Life')],
      },
      steps: [
        step(1100, [
          term('flat', 119, { group: 'flat' }),
          term('increased', 1.1, { group: 'inc' }),
          term('number', 0.45, { label: 'what the enemy lets through', ask: 'ColdEffMult' }),
        ]),
      ],
    });
    const { came, gone, changed, terms } = differenceOf(before, after);
    expect(told(came)).toEqual([['Doom Loop', 'Ring 1', '+90 to maximum Life', null, 90]]);
    expect(told(gone)).toEqual([['Doom Loop', 'Ring 1', '+60 to maximum Life', 60, null]]);
    expect(told(changed)).toEqual([['Deep Well', 'passive 4', null, 20, 24]]);
    expect(terms).toEqual([
      { label: 'flat maximum life', ask: null, before: 85, after: 119 },
      { label: 'what the enemy lets through', ask: 'ColdEffMult', before: 0.41, after: 0.45 },
    ]);
  });

  it('of two lines that read alike tell the one that went, not the one that stayed', () => {
    const { gone, changed } = differenceOf(
      endOf({ lines: { flat: [well(20), well(7)] } }),
      endOf({ lines: { flat: [well(7)] } }),
    );
    expect([told(gone), changed]).toEqual([[['Deep Well', 'passive 4', null, 20, null]], []]);
  });

  it('that are the same give nothing, whatever order PoB walked its lines in', () => {
    const lines = [well(20), ring(60, '+60 to maximum Life'), ring(5, '+5 to maximum Life')];
    const steps = [step(1000, [term('flat', 85)])];
    expect(
      differenceOf(
        endOf({ lines: { flat: lines }, steps }),
        // The last digits of a sum are no change.
        endOf({ lines: { flat: [...lines.slice(1).toReversed(), well(20 + 1e-12)] }, steps }),
      ),
    ).toEqual({ came: [], gone: [], changed: [], terms: [] });
  });

  it('know a thing by its slot and name: one copy of a jewel less is one line less', () => {
    const copies = (...slots: readonly string[]): readonly ReadLine[] =>
      slots.map(() => readLine(5, 'Life', { source: fromItem('Split Personality', ...slots) }));
    const { came, gone, changed } = differenceOf(
      endOf({ lines: { flat: copies('Jewel 1', 'Jewel 2', 'Jewel 3') } }),
      endOf({ lines: { flat: copies('Jewel 1', 'Jewel 3') } }),
    );
    expect([came, changed]).toEqual([[], []]);
    expect(told(gone)).toEqual([['Split Personality', 'Jewel 1, Jewel 3', null, 5, null]]);

    const other = differenceOf(
      endOf({ lines: { flat: [ring(60, '+60 to maximum Life')] } }),
      endOf({ lines: { flat: [ring(60, '+60 to maximum Life', 'Grim Coil')] } }),
    );
    expect([other.came.length, other.gone.length]).toEqual([1, 1]);
  });

  it('say nothing of a group that was not read at one of them, and no term of an unproven formula', () => {
    const lines = { flat: [well(20)] };
    const listed = {
      kind: 'listed',
      why: { code: 'lines-missing', text: 'not read' },
      made: null,
    } as const;
    expect(
      differenceOf(
        endOf({ lines, steps: [step(1000, [term('flat', 20)])] }),
        endOf({ failed: 'flat', proof: listed, steps: [step(1000, [term('flat', 0)])] }),
      ),
    ).toEqual({ came: [], gone: [], changed: [], terms: [] });
  });

  it('name the step of a term whose label two steps share', () => {
    const steps = (physical: number, cold: number) => [
      step(1, [term('flat', physical, { label: 'damage' })], { label: 'Physical hit' }),
      step(1, [term('flat', cold, { label: 'damage' })], { label: 'Cold hit' }),
    ];
    const { terms } = differenceOf(endOf({ steps: steps(1, 2) }), endOf({ steps: steps(3, 4) }));
    expect(terms.map(({ label }) => label)).toEqual([
      'flat damage of Physical hit',
      'flat damage of Cold hit',
    ]);
  });
});
