// @layer unit
// The five kinds of a value and their words, the rounding of a text, one row of an answer.
import { parseJsonText } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { corpusState } from './answers.testkit.ts';
import { numberText, rowText, valueOf, valueText } from './value.ts';

describe('a value', () => {
  it('infinity and not-a-number keep their meaning', () => {
    const { outputs } = corpusState('p2-flameblast');
    const words = [outputs.get('ChaosMaximumHitTaken'), -Infinity, Number.NaN, undefined].map(
      (raw) => valueText(valueOf(raw)),
    );

    expect(words).toEqual(['infinite', 'minus infinite', 'not computed here', 'not computed here']);
  });

  it('crosses JSON as its word, with no null', () => {
    const values = [Infinity, -Infinity, Number.NaN, undefined, 0].map(valueOf);

    expect(parseJsonText(JSON.stringify(values))).toEqual({
      ok: true,
      value: [
        { kind: 'infinite' },
        { kind: 'minus infinite' },
        { kind: 'not computed here' },
        { kind: 'not computed here' },
        { kind: 'computed', value: 0 },
      ],
    });
  });

  it('computed as 0, missing and not measured read differently', () => {
    expect(valueText(valueOf(0))).toBe('0');
    expect(valueText(valueOf(undefined))).toBe('not computed here');
    expect(valueText({ kind: 'not measured', reason: 'out of time' })).toBe(
      'not measured: out of time',
    );
  });

  it('yes, no and a text of PoB are words, its colour codes are none of them', () => {
    const texts = [true, false, '^xDD0022144', 'two\nlines', ''].map((raw) =>
      valueText(valueOf(raw)),
    );

    expect(texts).toEqual(['yes', 'no', '144', 'two lines', 'an empty text']);
  });
});

describe('a number in a text', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [0.039_608_6, '0.04'],
    [0.000_123_4, '0.00012'],
    [-0.000_123_4, '-0.00012'],
    [31.524, '31.52'],
    [712.987, '712.99'],
    [2_159_056.796, '2,159,057'],
    [-363, '-363'],
  ])('%d reads %s', (value, text) => {
    expect(numberText(value)).toBe(text);
  });
});

describe('a row', () => {
  it('puts the unit on a number only, and every note after it', () => {
    const row = {
      name: 'FireResist',
      label: 'Fire resistance',
      unit: '%',
      notes: ['a note'],
    } as const;

    expect(rowText({ ...row, value: valueOf(75) })).toBe('Fire resistance: 75%, a note');
    expect(rowText({ ...row, value: valueOf(undefined) })).toBe(
      'Fire resistance: not computed here, a note',
    );
  });
});
